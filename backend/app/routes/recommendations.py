"""AI Fault Recommendations and Resolution History endpoints."""

from __future__ import annotations

from typing import Optional

from fastapi import APIRouter, HTTPException, Query, Request, status

from app.database import Database
from app.schemas import (
    InspectionRecommendationsResponse,
    RecommendationActionStatusUpdate,
    RecommendationActionUpdateResponse,
    RecommendationHistoryResponse,
)


router = APIRouter(prefix="/api/v1", tags=["AI Fault Recommendations"])


@router.get(
    "/inspection/{inspection_id}/recommendations",
    response_model=InspectionRecommendationsResponse,
)
def get_inspection_recommendations(request: Request, inspection_id: str):
    """Retrieve (or idempotently generate once) fault recommendations for an inspection."""
    db: Database = request.app.state.db
    result = db.get_or_create_recommendations(inspection_id)
    if result is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Inspection '{inspection_id}' not found or missing prediction records.",
        )
    return InspectionRecommendationsResponse(**result)


@router.patch(
    "/recommendations/{recommendation_id}/actions/{action_id}",
    response_model=RecommendationActionUpdateResponse,
)
def update_recommendation_action(
    request: Request,
    recommendation_id: str,
    action_id: str,
    payload: RecommendationActionStatusUpdate,
):
    """Update a recommended action's status and append a Resolution History entry."""
    db: Database = request.app.state.db
    try:
        result = db.update_recommendation_action_status(
            recommendation_id=recommendation_id,
            action_id=action_id,
            new_status=payload.status,
        )
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc

    if result is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=(
                f"Action '{action_id}' for recommendation '{recommendation_id}' not found."
            ),
        )
    return RecommendationActionUpdateResponse(**result)


@router.get(
    "/recommendations/history",
    response_model=RecommendationHistoryResponse,
)
def get_recommendation_history(
    request: Request,
    inspection_id: Optional[str] = Query(default=None),
    panel_id: Optional[str] = Query(default=None),
    recommendation_id: Optional[str] = Query(default=None),
    limit: int = Query(default=100, ge=1, le=500),
):
    """Retrieve persisted Resolution History events, newest first."""
    db: Database = request.app.state.db
    items = db.list_recommendation_history(
        inspection_id=inspection_id,
        panel_id=panel_id,
        recommendation_id=recommendation_id,
        limit=limit,
    )
    return RecommendationHistoryResponse(total=len(items), items=items)
