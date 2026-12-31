"""Independent inference service for InceptionV3 and IncepViT."""

from __future__ import annotations

import time
from typing import Dict, Tuple

import torch
from PIL import Image

from app.config import Settings
from app.schemas import ModelPrediction
from app.services.image_processing import preprocess_pil_image
from app.services.model_loader import LoadedModelEntry, ModelRegistry, temporary_loaded_model


def _run_single_model(
    entry: LoadedModelEntry,
    input_tensor: torch.Tensor,
    class_names: list[str],
) -> ModelPrediction:
    if not entry.loaded or entry.model is None:
        raise RuntimeError(f"Model '{entry.name}' is not loaded: {entry.error or 'unknown error'}")

    with torch.inference_mode():
        logits = entry.model(input_tensor)
        probs = torch.softmax(logits, dim=1)[0].detach().cpu().tolist()

    prob_map: Dict[str, float] = {
        class_name: round(float(prob), 6)
        for class_name, prob in zip(class_names, probs)
    }
    top_idx = int(max(range(len(probs)), key=lambda idx: probs[idx]))
    confidence = float(probs[top_idx])

    return ModelPrediction(
        model_name=entry.name,
        predicted_class=class_names[top_idx],
        confidence=round(confidence, 6),
        confidence_percent=round(confidence * 100.0, 2),
        probabilities=prob_map,
        model_version=f"{entry.architecture or entry.name}"
        + (f"-{entry.stage}" if entry.stage else ""),
        checkpoint_val_f1=(
            round(entry.best_val_f1, 4) if entry.best_val_f1 is not None else None
        ),
    )


def run_dual_inference(
    image: Image.Image,
    registry: ModelRegistry,
    settings: Settings,
) -> Tuple[ModelPrediction, ModelPrediction, float]:
    """Run InceptionV3 and IncepViT independently on the same preprocessed image.

    Returns:
        (inception_prediction, incepvit_prediction, processing_time_ms)
    """
    if not registry.all_loaded:
        errors = []
        if not registry.inception.loaded:
            errors.append(f"InceptionV3: {registry.inception.error}")
        if not registry.incepvit.loaded:
            errors.append(f"IncepViT: {registry.incepvit.error}")
        raise RuntimeError("One or more models failed to load. " + " | ".join(errors))

    start = time.perf_counter()
    input_tensor = preprocess_pil_image(image, settings, registry.device)

    with temporary_loaded_model(registry.inception, settings, registry.device) as inc_entry:
        inception_pred = _run_single_model(inc_entry, input_tensor, settings.class_names)
    with temporary_loaded_model(registry.incepvit, settings, registry.device) as vit_entry:
        incepvit_pred = _run_single_model(vit_entry, input_tensor, settings.class_names)

    elapsed_ms = (time.perf_counter() - start) * 1000.0
    return inception_pred, incepvit_pred, round(elapsed_ms, 2)
