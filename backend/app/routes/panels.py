"""Solar farms, virtual panels, simulated telemetry, alerts, and maintenance endpoints."""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Optional

from fastapi import APIRouter, HTTPException, Query, Request, status

from app.database import Database
from app.schemas import (
    MaintenanceTaskCreate,
    MaintenanceTaskUpdate,
    PanelCreate,
    PanelLifecycleUpdate,
    TelemetrySimulateRequest,
)
from app.services.panel_intelligence import (
    analyze_predictive_intelligence,
    build_panel_profile,
)


router = APIRouter(prefix="/api/v1", tags=["Panels, Intelligence & Maintenance"])


def _telemetry_store(request: Request):
    return getattr(request.app.state, "telemetry_store", request.app.state.db)


@router.get("/farms")
def list_farms(request: Request):
    db: Database = request.app.state.db
    return {"items": db.list_farms(), "is_virtual_demo": True}


@router.get("/panels")
def list_panels(request: Request, include_inactive: bool = Query(default=False)):
    store = _telemetry_store(request)
    panels = store.list_panels(include_inactive=include_inactive)
    return {
        "total": len(panels),
        "telemetry_backend": getattr(store, "backend_name", "sqlite"),
        "is_simulated_telemetry": True,
        "items": panels,
    }


@router.post("/panels", status_code=status.HTTP_201_CREATED)
def create_panel(request: Request, payload: PanelCreate):
    store = _telemetry_store(request)
    try:
        panel = store.create_panel(payload.model_dump())
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc
    return panel


@router.patch("/panels/{panel_id}")
def update_panel_lifecycle(request: Request, panel_id: str, payload: PanelLifecycleUpdate):
    store = _telemetry_store(request)
    updated = store.update_panel_lifecycle(
        panel_id=panel_id,
        is_active=payload.is_active,
        status=payload.status,
        rated_power_w=payload.rated_power_w,
    )
    if not updated:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Panel '{panel_id}' not found.",
        )
    return updated


@router.delete("/panels/{panel_id}")
def deactivate_panel(request: Request, panel_id: str):
    """Deactivate a panel (soft delete) while preserving all historical telemetry."""
    store = _telemetry_store(request)
    updated = store.update_panel_lifecycle(panel_id=panel_id, is_active=False)
    if not updated:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Panel '{panel_id}' not found.",
        )
    return {"panel_id": panel_id, "is_active": False, "historical_telemetry_preserved": True}


@router.get("/telemetry/latest")
def get_latest_telemetry_all_active(request: Request):
    """Batch endpoint returning the latest simulated telemetry for every active panel."""
    store = _telemetry_store(request)
    scheduler = getattr(request.app.state, "telemetry_scheduler", None)
    items = store.get_latest_telemetry_all_active()
    sched_status = scheduler.status() if scheduler else {
        "running": False,
        "telemetry_backend": getattr(store, "backend_name", "sqlite"),
        "interval_seconds": 10,
        "cycles_completed": 0,
        "last_run_at": items[0]["timestamp"] if items else None,
        "last_error": None,
        "active_panels": len(items),
        "is_simulated": True,
        "disclaimer": "Synthetic academic demonstration telemetry — not physical sensors.",
    }
    return {
        "total": len(items),
        "telemetry_backend": getattr(store, "backend_name", "sqlite"),
        "is_simulated": True,
        "scheduler": sched_status,
        "items": items,
    }


@router.get("/telemetry/status")
def get_telemetry_status(request: Request):
    scheduler = getattr(request.app.state, "telemetry_scheduler", None)
    if scheduler:
        return scheduler.status()
    store = _telemetry_store(request)
    stats = store.get_telemetry_stats()
    return {
        "running": False,
        "telemetry_backend": getattr(store, "backend_name", "sqlite"),
        "interval_seconds": 10,
        "cycles_completed": 0,
        "last_run_at": stats["latest_timestamp"],
        "last_error": None,
        **stats,
        "is_simulated": True,
        "disclaimer": "Synthetic academic demonstration telemetry — not physical sensors.",
    }


@router.get("/telemetry/{panel_id}/latest")
def get_panel_latest_telemetry(request: Request, panel_id: str):
    store = _telemetry_store(request)
    panel = store.get_panel(panel_id)
    if not panel:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Panel '{panel_id}' not found.",
        )
    items = store.get_panel_telemetry(panel_id, limit=1)
    return {
        "panel_id": panel["panel_id"],
        "telemetry_backend": getattr(store, "backend_name", "sqlite"),
        "is_simulated": True,
        "reading": items[-1] if items else None,
    }


@router.get("/telemetry/{panel_id}/history")
def get_panel_telemetry_history(
    request: Request,
    panel_id: str,
    start: Optional[str] = Query(default=None),
    end: Optional[str] = Query(default=None),
    limit: int = Query(default=100, ge=1, le=2000),
):
    store = _telemetry_store(request)
    panel = store.get_panel(panel_id)
    if not panel:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Panel '{panel_id}' not found.",
        )
    items = store.get_panel_telemetry_range(panel_id=panel_id, start=start, end=end, limit=limit)
    return {
        "panel_id": panel["panel_id"],
        "telemetry_backend": getattr(store, "backend_name", "sqlite"),
        "is_simulated": True,
        "total": len(items),
        "items": items,
    }


@router.get("/panels/{panel_id}")
def get_panel_intelligence(request: Request, panel_id: str):
    """Return Unified Panel Intelligence combining inspections and clearly simulated telemetry."""
    db: Database = request.app.state.db
    store = _telemetry_store(request)
    panel = store.get_panel(panel_id)
    if not panel:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Panel '{panel_id}' not found.",
        )

    telemetry = store.get_panel_telemetry(panel_id, limit=24)
    profile = build_panel_profile(
        panel_id=panel["panel_id"],
        base_status=str(panel["status"]),
        rated_power_w=float(panel["rated_power_w"]),
    )
    inspections = db.list_inspections(limit=10, panel_id=panel["panel_id"])
    latest_insp = inspections[0] if inspections else None
    predictive = analyze_predictive_intelligence(panel["panel_id"], telemetry, latest_insp)
    tasks = db.list_maintenance_tasks(panel_id=panel["panel_id"])
    alerts = [a for a in db.list_alerts() if a["panel_id"] == panel["panel_id"]]

    return {
        "panel": panel,
        "simulation_profile": profile.to_dict(),
        "telemetry": telemetry,
        "telemetry_disclaimer": "Synthetic telemetry for academic demonstration only — not live IoT sensor data.",
        "latest_inspection": latest_insp,
        "inspections": inspections,
        "predictive": predictive,
        "alerts": alerts,
        "maintenance_tasks": tasks,
    }


@router.get("/panels/{panel_id}/telemetry")
def get_panel_telemetry(
    request: Request,
    panel_id: str,
    start: Optional[str] = Query(default=None),
    end: Optional[str] = Query(default=None),
    limit: int = Query(default=24, ge=1, le=168),
):
    """Retrieve persisted synthetic telemetry readings (read-only; never creates duplicates)."""
    store = _telemetry_store(request)
    panel = store.get_panel(panel_id)
    if not panel:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Panel '{panel_id}' not found.",
        )

    items = store.get_panel_telemetry_range(panel_id=panel_id, start=start, end=end, limit=limit)
    profile = build_panel_profile(
        panel_id=panel["panel_id"],
        base_status=str(panel["status"]),
        rated_power_w=float(panel["rated_power_w"]),
    )
    return {
        "panel_id": panel_id,
        "is_simulated": True,
        "total": len(items),
        "simulation_profile": profile.to_dict(),
        "items": items,
    }


@router.post("/panels/{panel_id}/telemetry/simulate")
def simulate_panel_telemetry(
    request: Request,
    panel_id: str,
    payload: Optional[TelemetrySimulateRequest] = None,
):
    """Explicitly generate & persist one deterministic hourly simulated reading (deduplicated)."""
    store = _telemetry_store(request)
    target_ts: Optional[datetime] = None
    if payload and payload.timestamp:
        raw = payload.timestamp.strip()
        try:
            target_ts = datetime.fromisoformat(raw.replace("Z", "+00:00"))
        except ValueError as exc:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Invalid ISO-8601 timestamp '{raw}'.",
            ) from exc
        if target_ts.tzinfo is None:
            target_ts = target_ts.replace(tzinfo=timezone.utc)

    result = store.simulate_and_store_telemetry_bucket(panel_id=panel_id, timestamp=target_ts)
    if result is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Panel '{panel_id}' not found.",
        )
    return {
        "panel_id": panel_id,
        "is_simulated": True,
        "created": result["created"],
        "reading": result["reading"],
        "simulation_profile": result["profile"],
    }


@router.get("/predictive/overview")
def predictive_overview(request: Request):
    db: Database = request.app.state.db
    store = _telemetry_store(request)
    panels = store.list_panels()
    analyses = []
    for p in panels:
        pid = p["panel_id"]
        telemetry = store.get_panel_telemetry(pid, limit=24)
        inspections = db.list_inspections(limit=1, panel_id=pid)
        analyses.append(
            analyze_predictive_intelligence(
                pid, telemetry, inspections[0] if inspections else None
            )
        )
    analyses.sort(key=lambda a: a["maintenance_risk"]["heuristic_index"], reverse=True)
    return {
        "is_simulated": True,
        "disclaimer": (
            "All telemetry, anomaly detections, forecasts, and risk indices are synthetic "
            "academic demonstration outputs — not field-validated failure probabilities."
        ),
        "items": analyses,
    }


@router.get("/alerts")
def list_alerts(request: Request, only_open: bool = Query(default=False)):
    db: Database = request.app.state.db
    return {"items": db.list_alerts(only_open=only_open)}


@router.post("/alerts/{alert_id}/acknowledge")
def acknowledge_alert(request: Request, alert_id: str):
    db: Database = request.app.state.db
    ok = db.acknowledge_alert(alert_id)
    if not ok:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Alert '{alert_id}' not found.",
        )
    return {"alert_id": alert_id, "acknowledged": True}


@router.get("/maintenance")
def list_maintenance_tasks(request: Request, panel_id: Optional[str] = Query(default=None)):
    db: Database = request.app.state.db
    items = db.list_maintenance_tasks(panel_id=panel_id)
    return {"total": len(items), "items": items}


@router.post("/maintenance", status_code=status.HTTP_201_CREATED)
def create_maintenance_task(request: Request, payload: MaintenanceTaskCreate):
    db: Database = request.app.state.db
    task = db.create_maintenance_task(payload.model_dump())
    return task


@router.patch("/maintenance/{task_id}")
def update_maintenance_task(request: Request, task_id: str, payload: MaintenanceTaskUpdate):
    db: Database = request.app.state.db
    updated = db.update_maintenance_task(task_id, payload.model_dump())
    if not updated:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Maintenance task '{task_id}' not found.",
        )
    return updated
