"""Root, health, and model-status endpoints."""

from __future__ import annotations

from fastapi import APIRouter, Request

from app.config import settings
from app.schemas import ModelDetailStatus, ModelsStatusResponse
from app.services.model_loader import LoadedModelEntry, ModelRegistry


router = APIRouter(tags=["Health & Models"])


def _to_status(entry: LoadedModelEntry) -> ModelDetailStatus:
    return ModelDetailStatus(
        loaded=entry.loaded,
        architecture=entry.architecture,
        stage=entry.stage,
        checkpoint_path=entry.checkpoint_path,
        checkpoint_size_bytes=entry.checkpoint_size_bytes,
        best_val_f1=entry.best_val_f1,
        state_dict_keys=entry.state_dict_keys,
        target_gradcam_layer=entry.target_gradcam_layer,
        error=entry.error,
    )


@router.get("/")
def home():
    return {
        "project": settings.project_name,
        "title": settings.app_title,
        "description": settings.app_description,
        "version": settings.app_version,
        "docs_url": "/docs",
        "status": "Backend running successfully",
        "endpoints": {
            "health": "/health",
            "models_status": "/models/status",
            "predict": "/api/v1/inspection/predict",
            "predict_alias": "/predict",
            "gradcam": "/api/v1/inspection/gradcam",
            "inspection_history": "/api/v1/inspection/history",
            "panels": "/api/v1/panels",
            "maintenance": "/api/v1/maintenance",
            "alerts": "/api/v1/alerts",
        },
    }


@router.get("/health")
def health(request: Request):
    registry: ModelRegistry = request.app.state.models
    return {
        "status": "healthy" if registry.all_loaded else "degraded",
        "models_loaded": registry.all_loaded,
        "device": str(registry.device),
        "cuda_available": registry.cuda_available,
    }


@router.get("/models/status", response_model=ModelsStatusResponse)
def models_status(request: Request):
    registry: ModelRegistry = request.app.state.models
    return ModelsStatusResponse(
        all_loaded=registry.all_loaded,
        device=str(registry.device),
        cuda_available=registry.cuda_available,
        classes=settings.class_names,
        image_size=settings.image_size,
        preprocessing_mode=settings.preprocessing_mode,
        models={
            "InceptionV3": _to_status(registry.inception),
            "IncepViT": _to_status(registry.incepvit),
        },
    )
