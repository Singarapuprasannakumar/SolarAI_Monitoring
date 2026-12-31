"""Image preprocessing pipeline for InceptionV3 and IncepViT."""

from __future__ import annotations

import io
from PIL import Image
import torch
from torchvision import transforms

from app.config import Settings


def build_eval_transform(settings: Settings) -> transforms.Compose:
    """Build deterministic validation/inference transforms matching ImageNet stats.

    Modes:
    - 'resize_direct' (default): Resize((299, 299)) -> ToTensor -> Normalize
    - 'resize_center_crop': Resize(342) -> CenterCrop(299) -> ToTensor -> Normalize
    """
    if settings.preprocessing_mode == "resize_center_crop":
        resize_size = int(round(settings.image_size * 342 / 299))
        spatial_ops = [
            transforms.Resize(resize_size),
            transforms.CenterCrop(settings.image_size),
        ]
    else:
        spatial_ops = [transforms.Resize((settings.image_size, settings.image_size))]

    return transforms.Compose(
        [
            *spatial_ops,
            transforms.ToTensor(),
            transforms.Normalize(mean=settings.norm_mean, std=settings.norm_std),
        ]
    )


def preprocess_pil_image(
    image: Image.Image,
    settings: Settings,
    device: torch.device,
) -> torch.Tensor:
    """Convert PIL image to normalized (1, 3, H, W) tensor on target device."""
    rgb = image.convert("RGB")
    transform = build_eval_transform(settings)
    tensor = transform(rgb).unsqueeze(0).to(device)
    return tensor


def pil_to_png_bytes(image: Image.Image) -> bytes:
    buf = io.BytesIO()
    image.save(buf, format="PNG")
    return buf.getvalue()
