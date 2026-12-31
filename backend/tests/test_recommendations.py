"""Tests for the AI Fault Recommendations engine, persistence, and API routes."""

from __future__ import annotations

from pathlib import Path

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.database import Database
from app.routes import recommendations as rec_routes
from app.services.recommendations import (
    CLASS_RECOMMENDATION_RULES,
    RECOMMENDATION_DISCLAIMER,
    build_recommendation_for_model,
    build_recommendations_from_predictions,
)


def _make_pred(model_name: str, predicted_class: str, top_prob: float) -> dict:
    classes = list(CLASS_RECOMMENDATION_RULES.keys())
    rem = (1.0 - top_prob) / (len(classes) - 1)
    probs = {c: (top_prob if c == predicted_class else rem) for c in classes}
    return {
        "model_name": model_name,
        "predicted_class": predicted_class,
        "confidence": top_prob,
        "confidence_percent": round(top_prob * 100.0, 2),
        "probabilities": probs,
        "model_version": model_name,
        "checkpoint_val_f1": 0.8,
    }


def _seed_inspection(db: Database, insp_id: str, inc_cls: str, inc_p: float, vit_cls: str, vit_p: float, panel_id: str = "PANEL-015") -> None:
    db.save_inspection(
        inspection_id=insp_id,
        panel_id=panel_id,
        filename="sample.jpg",
        image_ref=None,
        device="cpu",
        processing_time_ms=123.4,
        preprocessing_mode="resize_direct",
        inception_pred=_make_pred("InceptionV3", inc_cls, inc_p),
        incepvit_pred=_make_pred("IncepViT", vit_cls, vit_p),
        recommended_action="Test action",
        priority="high",
        panel_status="critical",
        models_agree=(inc_cls == vit_cls),
        model_version="InceptionV3 | IncepViT",
        created_at="2026-12-31T04:00:00+00:00",
    )


def test_all_six_class_mappings_and_probability_extraction():
    expected = {
        "Bird-drop": ("Potential Bird-Dropping Contamination", "Medium"),
        "Dusty": ("Possible Dust Accumulation", "Medium"),
        "Electrical-Damage": ("Possible Electrical Damage", "Critical"),
        "Physical-Damage": ("Potential Physical Damage", "High"),
        "Snow-Covered": ("Snow Coverage Detected", "Medium"),
        "Clean": ("No Visible Fault Detected by the Classifier", "Informational"),
    }
    for idx, (cls_name, (finding, priority)) in enumerate(expected.items()):
        prob = 0.55 + idx * 0.06
        rec = build_recommendation_for_model(_make_pred("IncepViT", cls_name, prob))
        assert rec["predicted_class"] == cls_name
        assert rec["fault_finding"] == finding
        assert rec["priority"] == priority
        assert abs(rec["confidence"] - round(prob, 6)) < 1e-6
        assert abs(rec["confidence_percent"] - round(prob * 100.0, 2)) < 1e-6
        assert len(rec["actions"]) >= 1
        # Verify unsupported claim strings never appear
        blob = (rec["fault_finding"] + " " + rec["summary"] + " " + " ".join(rec["actions"])).lower()
        assert "hotspot" not in blob
        assert "micro-crack" not in blob
        assert "cell degradation" not in blob


def test_unsupported_class_rejected():
    with pytest.raises(ValueError, match="Unsupported classification class"):
        build_recommendation_for_model(
            {"model_name": "InceptionV3", "predicted_class": "Hotspot", "probabilities": {"Hotspot": 0.9}}
        )


def test_model_disagreement_warning_and_no_averaging():
    inc = _make_pred("InceptionV3", "Bird-drop", 0.61)
    vit = _make_pred("IncepViT", "Clean", 0.88)
    recs, agree, warning = build_recommendations_from_predictions(inc, vit)
    assert agree is False
    assert warning is not None
    assert "Model disagreement detected" in warning
    assert len(recs) == 2
    by_model = {r["model_name"]: r for r in recs}
    assert by_model["InceptionV3"]["predicted_class"] == "Bird-drop"
    assert by_model["InceptionV3"]["confidence_percent"] == 61.0
    assert by_model["IncepViT"]["predicted_class"] == "Clean"
    assert by_model["IncepViT"]["confidence_percent"] == 88.0


def test_api_persistence_history_ordering_and_validation(tmp_path: Path):
    db_path = tmp_path / "test_recs.db"
    db = Database(db_path)
    _seed_inspection(db, "INSP-TEST-001", "Physical-Damage", 0.706, "Physical-Damage", 0.949)
    _seed_inspection(db, "INSP-TEST-002", "Electrical-Damage", 0.82, "Clean", 0.64)

    test_app = FastAPI()
    test_app.state.db = db
    test_app.include_router(rec_routes.router)
    client = TestClient(test_app)

    # Missing inspection -> 404
    assert client.get("/api/v1/inspection/INSP-MISSING/recommendations").status_code == 404

    # First fetch creates recommendations with EMPTY resolution history (no fake events)
    r1 = client.get("/api/v1/inspection/INSP-TEST-001/recommendations")
    assert r1.status_code == 200
    body1 = r1.json()
    assert body1["models_agree"] is True
    assert body1["disagreement_warning"] is None
    assert body1["disclaimer"] == RECOMMENDATION_DISCLAIMER
    assert body1["history"] == []
    assert len(body1["recommendations"]) == 2
    ids_first = {r["recommendation_id"] for r in body1["recommendations"]}

    # Second fetch is idempotent (no duplicates)
    r2 = client.get("/api/v1/inspection/INSP-TEST-001/recommendations")
    assert r2.status_code == 200
    ids_second = {r["recommendation_id"] for r in r2.json()["recommendations"]}
    assert ids_first == ids_second

    # Disagreement inspection exposes warning and keeps both models separate
    rd = client.get("/api/v1/inspection/INSP-TEST-002/recommendations")
    assert rd.status_code == 200
    dis = rd.json()
    assert dis["models_agree"] is False
    assert "disagreement" in dis["disagreement_warning"].lower()
    assert dis["recommendations"][0]["priority"] == "Critical"
    assert dis["recommendations"][1]["priority"] == "Informational"

    # Update action status -> persists and appends history
    target_rec = body1["recommendations"][0]
    target_action = target_rec["actions"][0]

    # Invalid status -> 422
    r_bad = client.patch(
        f"/api/v1/recommendations/{target_rec['recommendation_id']}/actions/{target_action['action_id']}",
        json={"status": "Dismissed"},
    )
    assert r_bad.status_code == 422

    # Missing action -> 404
    r_missing = client.patch(
        f"/api/v1/recommendations/{target_rec['recommendation_id']}/actions/ACT-NOPE",
        json={"status": "In Progress"},
    )
    assert r_missing.status_code == 404

    # Pending -> In Progress
    u1 = client.patch(
        f"/api/v1/recommendations/{target_rec['recommendation_id']}/actions/{target_action['action_id']}",
        json={"status": "In Progress"},
    )
    assert u1.status_code == 200
    assert u1.json()["action"]["status"] == "In Progress"
    assert u1.json()["history_entry"]["previous_status"] == "Pending"
    assert u1.json()["history_entry"]["new_status"] == "In Progress"

    # No-op In Progress -> In Progress does NOT create duplicate history entry
    u_noop = client.patch(
        f"/api/v1/recommendations/{target_rec['recommendation_id']}/actions/{target_action['action_id']}",
        json={"status": "In Progress"},
    )
    assert u_noop.status_code == 200
    assert u_noop.json()["history_entry"] is None
    assert len(u_noop.json()["history"]) == 1

    # In Progress -> Resolved
    u2 = client.patch(
        f"/api/v1/recommendations/{target_rec['recommendation_id']}/actions/{target_action['action_id']}",
        json={"status": "Resolved"},
    )
    assert u2.status_code == 200
    hist = u2.json()["history"]
    assert len(hist) == 2
    # Newest first
    assert hist[0]["previous_status"] == "In Progress"
    assert hist[0]["new_status"] == "Resolved"
    assert hist[1]["previous_status"] == "Pending"
    assert hist[1]["new_status"] == "In Progress"

    # Verify fresh Database instance (simulating server restart / page refresh) retains everything
    reloaded_db = Database(db_path)
    test_app.state.db = reloaded_db
    r_hist = client.get("/api/v1/recommendations/history?inspection_id=INSP-TEST-001")
    assert r_hist.status_code == 200
    assert r_hist.json()["total"] == 2
    assert r_hist.json()["items"][0]["new_status"] == "Resolved"
    assert r_hist.json()["items"][0]["panel_id"] == "PANEL-015"

    # Verify empty history for untouched inspection
    r_empty = client.get("/api/v1/recommendations/history?inspection_id=INSP-TEST-002")
    assert r_empty.status_code == 200
    assert r_empty.json()["total"] == 0
    assert r_empty.json()["items"] == []
