"""Separate Grad-CAM and Grad-CAM++ explainability service for InceptionV3 and IncepViT.

IMPORTANT:
- Do NOT use torch.inference_mode() or torch.no_grad() here because gradients are required.
- Target layers (allowlisted per architecture):
  - InceptionV3: Mixed_7c (8x8), Mixed_6e (17x17), Mixed_5d (35x35)
  - IncepViT:    backbone.Mixed_7c (8x8), backbone.Mixed_6e (17x17), backbone.Mixed_5d (35x35)
- Zero artificial hotspot shifting, painting, or manipulation is performed.
- Grad-CAM highlights image regions that influenced the model's classification.
  It does not independently verify the physical location, extent, or severity of a defect.
"""

from __future__ import annotations

import base64
import io
import time
from typing import Dict, List, Optional, Tuple

import cv2
import numpy as np
import torch
import torch.nn as nn
from PIL import Image
from torchvision import transforms

from app.config import Settings
from app.services.image_processing import preprocess_pil_image
from app.services.model_loader import LoadedModelEntry, ModelRegistry, temporary_loaded_model


EXPLANATION_DISCLAIMER = (
    "Grad-CAM highlights image regions that influenced the model's classification. "
    "It does not independently verify the physical location, extent or severity of a defect."
)

ALLOWED_LAYERS: Dict[str, List[str]] = {
    "InceptionV3": ["Mixed_7c", "Mixed_6e", "Mixed_5d"],
    "IncepViT": ["backbone.Mixed_7c", "backbone.Mixed_6e", "backbone.Mixed_5d", "transformer"],
}

ALLOWED_METHODS = {"gradcam", "gradcam++"}


def _encode_png_base64(image: Image.Image) -> str:
    buf = io.BytesIO()
    image.save(buf, format="PNG")
    encoded = base64.b64encode(buf.getvalue()).decode("ascii")
    return f"data:image/png;base64,{encoded}"


def _resolve_target_layer(model: nn.Module, layer_path: str) -> nn.Module:
    module: nn.Module = model
    for attr in layer_path.split("."):
        module = getattr(module, attr)
    return module


def _resolve_layer_for_model(model_name: str, requested_layer: Optional[str]) -> str:
    allowed = ALLOWED_LAYERS.get(model_name, [])
    if not requested_layer or requested_layer == "auto":
        return allowed[0]

    # Accept shorthand like 'Mixed_6e' for IncepViT as 'backbone.Mixed_6e'.
    if requested_layer in allowed:
        return requested_layer
    if model_name == "IncepViT" and f"backbone.{requested_layer}" in allowed:
        return f"backbone.{requested_layer}"
    # If user picked 'transformer' while running both models, gracefully map InceptionV3 to Mixed_7c.
    if model_name == "InceptionV3" and requested_layer == "transformer":
        return "Mixed_7c"
    raise ValueError(
        f"Unsupported target_layer '{requested_layer}' for {model_name}. "
        f"Allowed layers: {allowed}"
    )


def _align_display_image(rgb: Image.Image, settings: Settings, max_side: int = 640) -> Image.Image:
    """Align display image spatially with the exact preprocessing view sent to the model.

    - For 'resize_center_crop': applies the same center-crop geometry so coordinates align 1:1.
    - For 'resize_direct': preserves aspect ratio (relative x%/y% coordinates align linearly).
    """
    if settings.preprocessing_mode == "resize_center_crop":
        resize_size = int(round(settings.image_size * 342 / 299))
        crop_tf = transforms.Compose(
            [
                transforms.Resize(resize_size),
                transforms.CenterCrop(settings.image_size),
            ]
        )
        aligned = crop_tf(rgb)
        if aligned.width < 512:
            aligned = aligned.resize((512, 512), Image.Resampling.LANCZOS)
        return aligned

    display_img = rgb.copy()
    display_img.thumbnail((max_side, max_side), Image.Resampling.LANCZOS)
    return display_img


def _compute_cam_weights(
    activations: torch.Tensor, gradients: torch.Tensor, method: str
) -> Tuple[torch.Tensor, float]:
    """Compute channel weights from activations (C, H, W) and gradients (C, H, W).

    Returns:
        (weights_tensor, max_abs_alpha) where max_abs_alpha > 0 for gradcam++.
    """
    if method == "gradcam++":
        grad_sq = gradients.pow(2)
        grad_cu = gradients.pow(3)
        sum_act = activations.sum(dim=(1, 2), keepdim=True)
        denom = 2.0 * grad_sq + sum_act * grad_cu
        denom = torch.where(denom != 0, denom, torch.ones_like(denom))
        alpha = torch.where(gradients != 0, grad_sq / denom, torch.zeros_like(gradients))
        max_alpha = float(alpha.abs().max().detach().cpu().item())
        return (alpha * torch.relu(gradients)).sum(dim=(1, 2), keepdim=True), max_alpha
    return gradients.mean(dim=(1, 2), keepdim=True), 0.0


def _to_spatial_chw(tensor: torch.Tensor) -> torch.Tensor:
    """Convert a single sample activation/gradient tensor to (C, H, W).

    IncepViT has NO CLS token; its transformer outputs (N=64, D=512) spatial tokens
    directly corresponding to the 8x8 grid from backbone.Mixed_7c.
    """
    if tensor.dim() == 3:
        return tensor
    if tensor.dim() == 2:
        num_tokens, dim = tensor.shape
        side = int(round(num_tokens ** 0.5))
        if side * side != num_tokens:
            raise ValueError(
                f"Cannot reshape {num_tokens} tokens into a square spatial map."
            )
        return tensor.transpose(0, 1).reshape(dim, side, side)
    raise ValueError(f"Unsupported activation rank {tensor.dim()} for spatial CAM.")


def _compute_explanation_for_entry(
    entry: LoadedModelEntry,
    input_tensor: torch.Tensor,
    original_rgb: Image.Image,
    class_names: list[str],
    method: str = "gradcam",
    target_layer_name: Optional[str] = None,
    target_class: Optional[str] = None,
) -> Dict[str, object]:
    if not entry.loaded or entry.model is None:
        raise RuntimeError(f"Model '{entry.name}' is not available for Grad-CAM.")

    model = entry.model
    layer_path = _resolve_layer_for_model(entry.name, target_layer_name)
    target_layer = _resolve_target_layer(model, layer_path)

    activations: list[torch.Tensor] = []
    gradients: list[torch.Tensor] = []

    def forward_hook(_module, _inp, output):
        activations.append(output)
        output.register_hook(lambda grad: gradients.append(grad))

    handle = target_layer.register_forward_hook(forward_hook)
    was_training = model.training
    start_model = time.perf_counter()
    try:
        model.eval()
        model.zero_grad(set_to_none=True)

        # Explicitly enable gradients (never torch.inference_mode()).
        with torch.enable_grad():
            x = input_tensor.detach().clone().requires_grad_(True)
            logits = model(x)
            probs = torch.softmax(logits, dim=1)[0]
            pred_idx = int(torch.argmax(probs).item())

            if target_class:
                if target_class not in class_names:
                    raise ValueError(
                        f"Unknown target_class '{target_class}'. Valid classes: {class_names}"
                    )
                cam_idx = class_names.index(target_class)
            else:
                cam_idx = pred_idx

            score = logits[0, cam_idx]
            score.backward()

        if not activations or not gradients:
            raise RuntimeError(f"Hooks did not capture tensors on '{layer_path}'.")

        act = _to_spatial_chw(activations[-1].detach()[0])  # (C, H, W)
        grad = _to_spatial_chw(gradients[-1].detach()[0])   # (C, H, W)
        grid_h, grid_w = int(act.shape[1]), int(act.shape[2])

        weights, max_alpha = _compute_cam_weights(act, grad, method)
        cam = torch.relu((weights * act).sum(dim=0)).cpu().numpy().astype(np.float32)

        numerical_warning: Optional[str] = None
        if method == "gradcam++" and max_alpha > 50.0:
            numerical_warning = (
                f"High Grad-CAM++ denominator sensitivity (max|alpha|={max_alpha:.1e}) on "
                f"{layer_path}; sparse corner spikes may occur. Compare with standard Grad-CAM "
                f"or Mixed_7c (8x8)."
            )

        cam_min, cam_max = float(cam.min()), float(cam.max())
        if cam_max - cam_min > 1e-8:
            cam_norm = (cam - cam_min) / (cam_max - cam_min)
        else:
            cam_norm = np.zeros_like(cam, dtype=np.float32)

        py, px = np.unravel_index(int(np.argmax(cam_norm)), cam_norm.shape)
        peak_x_pct = round((px + 0.5) / grid_w * 100.0, 1)
        peak_y_pct = round((py + 0.5) / grid_h * 100.0, 1)

        orig_np = np.array(original_rgb.convert("RGB"), dtype=np.uint8)
        h, w = orig_np.shape[:2]
        cam_resized = cv2.resize(cam_norm, (w, h), interpolation=cv2.INTER_CUBIC)
        cam_resized = np.clip(cam_resized, 0.0, 1.0)
        cam_u8 = np.uint8(255 * cam_resized)

        # OpenCV applies JET in BGR; convert to RGB for display.
        heatmap_bgr = cv2.applyColorMap(cam_u8, cv2.COLORMAP_JET)
        heatmap_rgb = cv2.cvtColor(heatmap_bgr, cv2.COLOR_BGR2RGB)
        overlay_rgb = np.uint8(np.clip(0.55 * orig_np + 0.45 * heatmap_rgb, 0, 255))

        heatmap_img = Image.fromarray(heatmap_rgb)
        overlay_img = Image.fromarray(overlay_rgb)

        pred_confidence = float(probs[pred_idx].detach().cpu().item())
        target_confidence = float(probs[cam_idx].detach().cpu().item())
        gen_ms = round((time.perf_counter() - start_model) * 1000.0, 2)

        return {
            "model_name": entry.name,
            "explanation_method": method,
            "target_layer": layer_path,
            "spatial_grid": f"{grid_h}x{grid_w}",
            "target_class": class_names[cam_idx],
            "target_class_index": cam_idx,
            "target_class_confidence": round(target_confidence, 6),
            "predicted_class": class_names[pred_idx],
            "confidence": round(pred_confidence, 6),
            "confidence_percent": round(pred_confidence * 100.0, 2),
            "peak_location_pct": {"x": peak_x_pct, "y": peak_y_pct},
            "generation_time_ms": gen_ms,
            "max_alpha": round(max_alpha, 4),
            "numerical_warning": numerical_warning,
            "heatmap_img": heatmap_img,
            "overlay_img": overlay_img,
            "heatmap_base64": _encode_png_base64(heatmap_img),
            "overlay_base64": _encode_png_base64(overlay_img),
        }
    finally:
        handle.remove()
        model.zero_grad(set_to_none=True)
        model.train(was_training)


def generate_gradcam_bundle(
    image: Image.Image,
    registry: ModelRegistry,
    settings: Settings,
    selected_model: str = "both",
    target_class: Optional[str] = None,
    method: str = "gradcam",
    target_layer: Optional[str] = None,
) -> Tuple[Image.Image, Dict[str, Dict[str, object]], float]:
    """Generate Grad-CAM or Grad-CAM++ heatmaps & overlays for InceptionV3, IncepViT, or both."""
    norm_method = method.strip().lower()
    if norm_method not in ALLOWED_METHODS:
        raise ValueError(
            f"Unsupported explanation method '{method}'. Supported methods: 'gradcam', 'gradcam++'."
        )

    start = time.perf_counter()
    rgb = image.convert("RGB")
    display_img = _align_display_image(rgb, settings)
    input_tensor = preprocess_pil_image(rgb, settings, registry.device)

    selected = selected_model.lower()
    entries: list[Tuple[str, LoadedModelEntry]] = []
    if selected in {"both", "all"}:
        entries = [
            ("InceptionV3", registry.inception),
            ("IncepViT", registry.incepvit),
        ]
    elif selected in {"inceptionv3", "inception_v3", "inception"}:
        entries = [("InceptionV3", registry.inception)]
    elif selected in {"incepvit", "incep_vit", "vit"}:
        entries = [("IncepViT", registry.incepvit)]
    else:
        raise ValueError(
            f"Unsupported model selection '{selected_model}'. Use 'both', 'InceptionV3', or 'IncepViT'."
        )

    outputs: Dict[str, Dict[str, object]] = {}
    for key, entry in entries:
        with temporary_loaded_model(entry, settings, registry.device) as active_entry:
            outputs[key] = _compute_explanation_for_entry(
                entry=active_entry,
                input_tensor=input_tensor,
                original_rgb=display_img,
                class_names=settings.class_names,
                method=norm_method,
                target_layer_name=target_layer,
                target_class=target_class,
            )

    elapsed_ms = (time.perf_counter() - start) * 1000.0
    return display_img, outputs, round(elapsed_ms, 2)


def image_to_data_url(image: Image.Image) -> str:
    return _encode_png_base64(image)
