"""Optional defect localization module (bounding-box / segmentation).

IMPORTANT:
The current Faulty_solar_panel dataset provides image-level class labels only
(no bounding boxes or pixel segmentation masks). Until an annotated dataset is
provided and a separate localization model (e.g., YOLOv8 for bounding boxes or
U-Net for segmentation) is trained and approved, this module truthfully reports
that localization is unavailable and never fabricates defect locations.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Dict, List


@dataclass
class LocalizationStatus:
    available: bool = False
    model_type: str = "none"
    supported_future_architectures: List[str] = None  # type: ignore[assignment]
    dataset_has_annotations: bool = False
    status_message: str = (
        "No trained bounding-box or segmentation localization model is configured. "
        "The current dataset contains image-level labels only; Grad-CAM explanations "
        "do not substitute for verified defect localization."
    )

    def __post_init__(self) -> None:
        if self.supported_future_architectures is None:
            self.supported_future_architectures = ["YOLO (bounding boxes)", "U-Net (segmentation masks)"]

    def to_dict(self) -> Dict[str, object]:
        return {
            "available": self.available,
            "model_type": self.model_type,
            "dataset_has_annotations": self.dataset_has_annotations,
            "supported_future_architectures": self.supported_future_architectures,
            "status_message": self.status_message,
        }


def get_localization_status() -> Dict[str, object]:
    """Return honest availability status of the optional localization pipeline."""
    return LocalizationStatus().to_dict()
