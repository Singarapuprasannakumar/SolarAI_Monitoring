"""AI solar panel inspection, Grad-CAM, and inspection history endpoints."""

from __future__ import annotations

import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Optional

from fastapi import APIRouter, File, Form, HTTPException, Query, Request, UploadFile, status
from fastapi.responses import FileResponse

from app.config import settings
from app.database import Database
from app.schemas import (
    GradCamModelOutput,
    GradCamResponse,
    InspectionHistoryResponse,
    InspectionSummary,
    PredictionResponse,
)
from app.services.gradcam import (
    ALLOWED_LAYERS,
    EXPLANATION_DISCLAIMER,
    generate_gradcam_bundle,
    image_to_data_url,
)
from app.services.image_processing import pil_to_png_bytes
from app.services.inference import run_dual_inference
from app.services.localization import get_localization_status
from app.services.model_loader import ModelRegistry
from app.services.panel_intelligence import build_recommendation
from app.utils.validation import validate_and_read_image


router = APIRouter(tags=["AI Inspection"])


def _assets_dir() -> Path:
    path = settings.storage_dir / "assets"
    path.mkdir(parents=True, exist_ok=True)
    return path


def _save_asset_png(name: str, data: bytes) -> str:
    target = _assets_dir() / name
    target.write_bytes(data)
    return f"/api/v1/inspection/assets/{name}"


async def _handle_prediction(
    request: Request,
    file: UploadFile,
    panel_id: Optional[str] = None,
) -> PredictionResponse:
    registry: ModelRegistry = request.app.state.models
    db: Database = request.app.state.db

    if not registry.all_loaded:
        issues = []
        if not registry.inception.loaded:
            issues.append(f"InceptionV3 ({registry.inception.error or 'not loaded'})")
        if not registry.incepvit.loaded:
            issues.append(f"IncepViT ({registry.incepvit.error or 'not loaded'})")
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=f"AI model checkpoint(s) unavailable: {'; '.join(issues)}",
        )

    _raw_bytes, rgb_image, filename = await validate_and_read_image(file)

    try:
        inception_pred, incepvit_pred, elapsed_ms = run_dual_inference(
            image=rgb_image,
            registry=registry,
            settings=settings,
        )
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Inference failed: {exc}",
        ) from exc

    inspection_id = f"INSP-{uuid.uuid4().hex[:10].upper()}"
    timestamp = datetime.now(timezone.utc).isoformat()
    clean_panel_id = panel_id.strip() if panel_id and panel_id.strip() else None

    display_copy = rgb_image.copy()
    display_copy.thumbnail((640, 640))
    image_url = _save_asset_png(f"{inspection_id}_original.png", pil_to_png_bytes(display_copy))

    rec = build_recommendation(
        inception_class=inception_pred.predicted_class,
        incepvit_class=incepvit_pred.predicted_class,
        inception_conf=inception_pred.confidence,
        incepvit_conf=incepvit_pred.confidence,
    )

    model_version = f"{inception_pred.model_version or 'InceptionV3'} | {incepvit_pred.model_version or 'IncepViT'}"

    db.save_inspection(
        inspection_id=inspection_id,
        panel_id=clean_panel_id,
        filename=filename,
        image_ref=image_url,
        device=str(registry.device),
        processing_time_ms=elapsed_ms,
        preprocessing_mode=settings.preprocessing_mode,
        inception_pred=inception_pred.model_dump(),
        incepvit_pred=incepvit_pred.model_dump(),
        recommended_action=rec["recommended_action"],
        priority=rec["priority"],
        panel_status=rec["status"],
        models_agree=rec["models_agree"],
        model_version=model_version,
        created_at=timestamp,
    )

    return PredictionResponse(
        inspection_id=inspection_id,
        panel_id=clean_panel_id,
        filename=filename,
        device=str(registry.device),
        processing_time_ms=elapsed_ms,
        preprocessing_mode=settings.preprocessing_mode,
        timestamp=timestamp,
        status="completed",
        models_agree=rec["models_agree"],
        image_url=image_url,
        inception_v3=inception_pred,
        incep_vit=incepvit_pred,
        recommended_action=rec["recommended_action"],
    )


@router.post("/predict", response_model=PredictionResponse)
async def predict_compat(
    request: Request,
    file: UploadFile = File(...),
    panel_id: Optional[str] = Form(default=None),
):
    """Top-level prediction endpoint (alias of /api/v1/inspection/predict)."""
    return await _handle_prediction(request, file, panel_id)


@router.post("/api/v1/inspection/predict", response_model=PredictionResponse)
async def predict_v1(
    request: Request,
    file: UploadFile = File(...),
    panel_id: Optional[str] = Form(default=None),
):
    """Run independent InceptionV3 and IncepViT inference on an uploaded solar panel image."""
    return await _handle_prediction(request, file, panel_id)


@router.get("/api/v1/inspection/localization/status")
def localization_status():
    """Return truthful availability status of the optional defect-localization module."""
    return {
        **get_localization_status(),
        "gradcam_layers": ALLOWED_LAYERS,
        "explanation_methods": ["gradcam", "gradcam++"],
    }


@router.post("/api/v1/inspection/gradcam", response_model=GradCamResponse)
async def generate_gradcam(
    request: Request,
    file: UploadFile = File(...),
    model: str = Form(default="both"),
    method: str = Form(default="gradcam"),
    target_layer: Optional[str] = Form(default=None),
    target_class: Optional[str] = Form(default=None),
    panel_id: Optional[str] = Form(default=None),
    inspection_id: Optional[str] = Form(default=None),
):
    """Generate Grad-CAM or Grad-CAM++ heatmaps and overlays separately from inference."""
    registry: ModelRegistry = request.app.state.models
    db: Database = request.app.state.db

    if not registry.all_loaded:
        issues = []
        if not registry.inception.loaded:
            issues.append(f"InceptionV3 ({registry.inception.error or 'not loaded'})")
        if not registry.incepvit.loaded:
            issues.append(f"IncepViT ({registry.incepvit.error or 'not loaded'})")
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=f"AI model checkpoint(s) unavailable: {'; '.join(issues)}",
        )

    _raw_bytes, rgb_image, filename = await validate_and_read_image(file)
    chosen_target = target_class.strip() if target_class and target_class.strip() else None
    if chosen_target and chosen_target not in settings.class_names:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Unknown target_class '{chosen_target}'. Valid classes: {settings.class_names}",
        )
    chosen_layer = target_layer.strip() if target_layer and target_layer.strip() else None

    try:
        display_img, outputs, elapsed_ms = generate_gradcam_bundle(
            image=rgb_image,
            registry=registry,
            settings=settings,
            selected_model=model,
            target_class=chosen_target,
            method=method,
            target_layer=chosen_layer,
        )
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Grad-CAM generation failed: {exc}",
        ) from exc

    active_id = (
        inspection_id.strip()
        if inspection_id and inspection_id.strip()
        else f"GCAM-{uuid.uuid4().hex[:10].upper()}"
    )
    original_url = _save_asset_png(f"{active_id}_original.png", pil_to_png_bytes(display_img))

    model_outputs: dict[str, GradCamModelOutput] = {}
    stored_refs: dict[str, dict[str, str]] = {}

    for model_key, data in outputs.items():
        safe_key = model_key.lower()
        safe_method = str(data["explanation_method"]).replace("+", "p")
        safe_layer = str(data["target_layer"]).replace(".", "_")
        heatmap_url = _save_asset_png(
            f"{active_id}_{safe_key}_{safe_method}_{safe_layer}_heatmap.png",
            pil_to_png_bytes(data["heatmap_img"]),
        )
        overlay_url = _save_asset_png(
            f"{active_id}_{safe_key}_{safe_method}_{safe_layer}_overlay.png",
            pil_to_png_bytes(data["overlay_img"]),
        )
        stored_refs[model_key] = {
            "heatmap_url": heatmap_url,
            "overlay_url": overlay_url,
        }
        model_outputs[model_key] = GradCamModelOutput(
            model_name=str(data["model_name"]),
            explanation_method=str(data["explanation_method"]),
            target_layer=str(data["target_layer"]),
            spatial_grid=str(data["spatial_grid"]),
            target_class=str(data["target_class"]),
            target_class_index=int(data["target_class_index"]),
            target_class_confidence=float(data["target_class_confidence"]),
            predicted_class=str(data["predicted_class"]),
            confidence=float(data["confidence"]),
            confidence_percent=float(data["confidence_percent"]),
            peak_location_pct=dict(data["peak_location_pct"]),
            generation_time_ms=float(data["generation_time_ms"]),
            max_alpha=float(data.get("max_alpha", 0.0)),
            numerical_warning=data.get("numerical_warning"),
            heatmap_base64=str(data["heatmap_base64"]),
            overlay_base64=str(data["overlay_base64"]),
            heatmap_url=heatmap_url,
            overlay_url=overlay_url,
        )

    if inspection_id and inspection_id.strip():
        db.attach_gradcam_refs(inspection_id.strip(), stored_refs)

    return GradCamResponse(
        inspection_id=active_id,
        panel_id=panel_id.strip() if panel_id and panel_id.strip() else None,
        filename=filename,
        device=str(registry.device),
        explanation_method=method.strip().lower(),
        preprocessing_mode=settings.preprocessing_mode,
        processing_time_ms=elapsed_ms,
        original_base64=image_to_data_url(display_img),
        original_url=original_url,
        models=model_outputs,
        disclaimer=EXPLANATION_DISCLAIMER,
    )


@router.get("/api/v1/inspection/history", response_model=InspectionHistoryResponse)
def inspection_history(
    request: Request,
    limit: int = Query(default=50, ge=1, le=200),
    panel_id: Optional[str] = Query(default=None),
):
    db: Database = request.app.state.db
    records = db.list_inspections(limit=limit, panel_id=panel_id)
    items = [InspectionSummary(**r) for r in records if r["inception_v3"] and r["incep_vit"]]
    return InspectionHistoryResponse(total=len(items), items=items)


@router.get("/api/v1/inspection/assets/{asset_name}")
def get_inspection_asset(asset_name: str):
    # Prevent path traversal by strictly allowing basename only.
    safe_name = Path(asset_name).name
    if safe_name != asset_name or not safe_name.endswith(".png"):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid asset name.")
    file_path = _assets_dir() / safe_name
    if not file_path.exists():
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Asset not found.")
    return FileResponse(path=file_path, media_type="image/png")


@router.get("/api/v1/inspection/{inspection_id}", response_model=InspectionSummary)
def get_inspection(request: Request, inspection_id: str):
    db: Database = request.app.state.db
    record = db.get_inspection(inspection_id)
    if not record or not record["inception_v3"] or not record["incep_vit"]:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Inspection '{inspection_id}' not found.",
        )
    return InspectionSummary(**record)
