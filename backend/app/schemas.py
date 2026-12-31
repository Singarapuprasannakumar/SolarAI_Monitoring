"""Pydantic schemas for the Impeccable FastAPI backend."""

from __future__ import annotations

from typing import Dict, List, Literal, Optional
from pydantic import BaseModel, Field


class ModelPrediction(BaseModel):
    model_name: str
    predicted_class: str
    confidence: float = Field(..., ge=0.0, le=1.0, description="Top-1 softmax probability (0-1)")
    confidence_percent: float = Field(..., ge=0.0, le=100.0)
    probabilities: Dict[str, float] = Field(..., description="All 6 class probabilities (0-1)")
    model_version: Optional[str] = None
    checkpoint_val_f1: Optional[float] = None


class PredictionResponse(BaseModel):
    inspection_id: str
    panel_id: Optional[str] = None
    filename: str
    device: str
    processing_time_ms: float
    preprocessing_mode: str
    timestamp: str
    status: str
    models_agree: bool
    image_url: Optional[str] = None
    inception_v3: ModelPrediction
    incep_vit: ModelPrediction
    recommended_action: str
    notes: str = (
        "InceptionV3 and IncepViT predictions are reported independently "
        "without averaging or unvalidated ensembling."
    )


class GradCamModelOutput(BaseModel):
    model_name: str
    explanation_method: str = "gradcam"
    target_layer: str
    spatial_grid: str = "8x8"
    target_class: str
    target_class_index: int
    target_class_confidence: float
    predicted_class: str
    confidence: float
    confidence_percent: float
    peak_location_pct: Dict[str, float]
    generation_time_ms: float
    max_alpha: float = 0.0
    numerical_warning: Optional[str] = None
    heatmap_base64: str
    overlay_base64: str
    heatmap_url: Optional[str] = None
    overlay_url: Optional[str] = None


class GradCamResponse(BaseModel):
    inspection_id: str
    panel_id: Optional[str] = None
    filename: str
    device: str
    explanation_method: str = "gradcam"
    preprocessing_mode: str = "resize_direct"
    processing_time_ms: float
    original_base64: str
    original_url: Optional[str] = None
    models: Dict[str, GradCamModelOutput]
    disclaimer: str = (
        "Grad-CAM highlights image regions that influenced the model's classification. "
        "It does not independently verify the physical location, extent or severity of a defect."
    )


class ModelDetailStatus(BaseModel):
    loaded: bool
    architecture: Optional[str] = None
    stage: Optional[str] = None
    checkpoint_path: str
    checkpoint_size_bytes: int
    best_val_f1: Optional[float] = None
    state_dict_keys: Optional[int] = None
    target_gradcam_layer: Optional[str] = None
    error: Optional[str] = None


class ModelsStatusResponse(BaseModel):
    all_loaded: bool
    device: str
    cuda_available: bool
    classes: List[str]
    image_size: int
    preprocessing_mode: str
    models: Dict[str, ModelDetailStatus]


class InspectionSummary(BaseModel):
    inspection_id: str
    panel_id: Optional[str] = None
    filename: str
    timestamp: str
    status: str
    device: str
    processing_time_ms: float
    inception_v3: ModelPrediction
    incep_vit: ModelPrediction
    models_agree: bool
    image_url: Optional[str] = None
    gradcam_urls: Optional[Dict[str, Dict[str, str]]] = None
    recommended_action: str
    model_version: str


class InspectionHistoryResponse(BaseModel):
    total: int
    items: List[InspectionSummary]


class MaintenanceTaskCreate(BaseModel):
    panel_id: str = Field(..., min_length=1, max_length=64)
    title: str = Field(..., min_length=3, max_length=160)
    description: str = Field(default="", max_length=1000)
    priority: Literal["low", "medium", "high", "critical"] = "medium"
    source: Literal["manual", "ai_inspection", "digital_twin", "predictive_alert"] = "manual"
    inspection_id: Optional[str] = None
    recommended_action: Optional[str] = None
    assigned_to: Optional[str] = "Maintenance Team A"


class MaintenanceTaskUpdate(BaseModel):
    status: Optional[Literal["open", "in_progress", "scheduled", "completed", "cancelled"]] = None
    priority: Optional[Literal["low", "medium", "high", "critical"]] = None
    assigned_to: Optional[str] = None
    notes: Optional[str] = None


ActionStatusLiteral = Literal["Pending", "In Progress", "Resolved"]
RecommendationPriorityLiteral = Literal["Critical", "High", "Medium", "Informational"]


class RecommendationActionItem(BaseModel):
    action_id: str
    recommendation_id: str
    action_name: str
    status: ActionStatusLiteral
    sort_order: int = 0
    updated_at: str


class RecommendationItem(BaseModel):
    recommendation_id: str
    inspection_id: str
    panel_id: Optional[str] = None
    model_name: str
    predicted_class: str
    confidence: float = Field(..., ge=0.0, le=1.0)
    confidence_percent: float = Field(..., ge=0.0, le=100.0)
    fault_finding: str
    summary: str
    priority: RecommendationPriorityLiteral
    review_status: str
    created_at: str
    actions: List[RecommendationActionItem]


class RecommendationHistoryItem(BaseModel):
    history_id: str
    recommendation_id: str
    action_id: str
    inspection_id: str
    panel_id: Optional[str] = None
    fault_finding: str
    action_name: str
    previous_status: str
    new_status: str
    updated_at: str


class InspectionRecommendationsResponse(BaseModel):
    inspection_id: str
    panel_id: Optional[str] = None
    models_agree: bool
    disagreement_warning: Optional[str] = None
    recommendations: List[RecommendationItem]
    history: List[RecommendationHistoryItem]
    disclaimer: str


class RecommendationActionStatusUpdate(BaseModel):
    status: ActionStatusLiteral


class RecommendationActionUpdateResponse(BaseModel):
    recommendation: RecommendationItem
    action: RecommendationActionItem
    history_entry: Optional[RecommendationHistoryItem] = None
    history: List[RecommendationHistoryItem]


class RecommendationHistoryResponse(BaseModel):
    total: int
    items: List[RecommendationHistoryItem]


class TelemetrySimulateRequest(BaseModel):
    timestamp: Optional[str] = Field(
        default=None,
        description="Optional ISO-8601 timestamp (rounded to UTC hour bucket). Defaults to current UTC hour.",
    )


class PanelCreate(BaseModel):
    panel_id: Optional[str] = Field(default=None, min_length=2, max_length=64)
    panel_code: Optional[str] = Field(default=None, min_length=2, max_length=64)
    farm_id: str = Field(default="FARM-001", min_length=1, max_length=64)
    row_index: Optional[int] = Field(default=None, ge=0, le=50)
    col_index: Optional[int] = Field(default=None, ge=0, le=50)
    rated_power_w: float = Field(default=400.0, gt=0.0, le=10000.0)
    efficiency_factor: Optional[float] = Field(default=None, gt=0.0, le=1.0)
    thermal_offset_c: Optional[float] = Field(default=None, ge=-50.0, le=50.0)
    status: Literal["healthy", "warning", "critical"] = "healthy"
    health_score: float = Field(default=95.0, ge=0.0, le=100.0)
    is_active: bool = True


class PanelLifecycleUpdate(BaseModel):
    is_active: Optional[bool] = None
    status: Optional[Literal["healthy", "warning", "critical"]] = None
    rated_power_w: Optional[float] = Field(default=None, gt=0.0, le=10000.0)
