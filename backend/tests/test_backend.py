"""Real end-to-end pytest suite for the Impeccable FastAPI backend.

No mocks, no fabricated weights, no fabricated predictions.
Tests run directly against the real checkpoints in backend/checkpoints/.
"""

from __future__ import annotations

import io
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from PIL import Image

from app.main import app


CLASSES = [
    "Bird-drop",
    "Clean",
    "Dusty",
    "Electrical-Damage",
    "Physical-Damage",
    "Snow-Covered",
]

SAMPLE_IMAGE_PATH = Path(
    r"C:\Users\prasanna\Downloads\archive (1)\Faulty_solar_panel\Physical-Damage\Physical (1).jpg"
)


def _make_sample_jpeg_bytes() -> tuple[bytes, str]:
    if SAMPLE_IMAGE_PATH.exists():
        return SAMPLE_IMAGE_PATH.read_bytes(), SAMPLE_IMAGE_PATH.name
    img = Image.new("RGB", (320, 320), color=(35, 70, 120))
    buf = io.BytesIO()
    img.save(buf, format="JPEG")
    return buf.getvalue(), "synthetic_test_image.jpg"


@pytest.fixture(scope="module")
def client():
    with TestClient(app) as c:
        yield c


def test_root_and_health(client: TestClient):
    r_root = client.get("/")
    assert r_root.status_code == 200
    assert r_root.json()["project"] == "Impeccable"

    r_health = client.get("/health")
    assert r_health.status_code == 200
    data = r_health.json()
    assert data["status"] == "healthy"
    assert data["models_loaded"] is True


def test_models_status(client: TestClient):
    r = client.get("/models/status")
    assert r.status_code == 200
    data = r.json()
    assert data["all_loaded"] is True
    assert data["classes"] == CLASSES
    assert data["image_size"] == 299
    assert data["models"]["InceptionV3"]["loaded"] is True
    assert data["models"]["InceptionV3"]["state_dict_keys"] == 566
    assert data["models"]["IncepViT"]["loaded"] is True
    assert data["models"]["IncepViT"]["state_dict_keys"] == 621


def test_reject_invalid_extension(client: TestClient):
    r = client.post(
        "/api/v1/inspection/predict",
        files={"file": ("notes.txt", b"not an image", "text/plain")},
    )
    assert r.status_code == 400


def test_reject_empty_upload(client: TestClient):
    r = client.post(
        "/api/v1/inspection/predict",
        files={"file": ("empty.jpg", b"", "image/jpeg")},
    )
    assert r.status_code == 400


def test_reject_corrupted_image(client: TestClient):
    r = client.post(
        "/api/v1/inspection/predict",
        files={"file": ("broken.jpg", b"\xff\xd8\xffcorrupted-bytes", "image/jpeg")},
    )
    assert r.status_code == 400


def test_reject_oversized_upload(client: TestClient):
    payload = b"0" * (10 * 1024 * 1024 + 10)
    r = client.post(
        "/api/v1/inspection/predict",
        files={"file": ("huge.jpg", payload, "image/jpeg")},
    )
    assert r.status_code == 413


def test_predict_and_history_persistence(client: TestClient):
    img_bytes, filename = _make_sample_jpeg_bytes()
    r = client.post(
        "/api/v1/inspection/predict",
        files={"file": (filename, img_bytes, "image/jpeg")},
        data={"panel_id": "PANEL-015"},
    )
    assert r.status_code == 200, r.text
    data = r.json()

    assert data["inspection_id"].startswith("INSP-")
    assert data["panel_id"] == "PANEL-015"
    assert data["filename"] == filename
    assert data["processing_time_ms"] > 0

    for key in ("inception_v3", "incep_vit"):
        pred = data[key]
        assert pred["predicted_class"] in CLASSES
        assert 0.0 <= pred["confidence"] <= 1.0
        assert set(pred["probabilities"].keys()) == set(CLASSES)
        assert abs(sum(pred["probabilities"].values()) - 1.0) < 0.01

    insp_id = data["inspection_id"]
    r_get = client.get(f"/api/v1/inspection/{insp_id}")
    assert r_get.status_code == 200
    assert r_get.json()["inspection_id"] == insp_id

    r_hist = client.get("/api/v1/inspection/history")
    assert r_hist.status_code == 200
    assert any(item["inspection_id"] == insp_id for item in r_hist.json()["items"])

    # Also test top-level /predict compatibility alias
    r_alias = client.post(
        "/predict",
        files={"file": (filename, img_bytes, "image/jpeg")},
    )
    assert r_alias.status_code == 200


def test_gradcam_both_models(client: TestClient):
    img_bytes, filename = _make_sample_jpeg_bytes()
    r = client.post(
        "/api/v1/inspection/gradcam",
        files={"file": (filename, img_bytes, "image/jpeg")},
        data={"model": "both", "method": "gradcam", "panel_id": "PANEL-015"},
    )
    assert r.status_code == 200, r.text
    data = r.json()
    assert data["original_base64"].startswith("data:image/png;base64,")
    for key, layer in (("InceptionV3", "Mixed_7c"), ("IncepViT", "backbone.Mixed_7c")):
        m = data["models"][key]
        assert m["target_layer"] == layer
        assert m["explanation_method"] == "gradcam"
        assert m["predicted_class"] in CLASSES
        assert m["heatmap_base64"].startswith("data:image/png;base64,")
        assert m["overlay_base64"].startswith("data:image/png;base64,")


def _decode_data_url_size(data_url: str) -> tuple[int, int]:
    import base64
    raw = base64.b64decode(data_url.split(",", 1)[1])
    with Image.open(io.BytesIO(raw)) as im:
        return im.size


def test_gradcam_plus_plus_layers_class_alignment_and_localization_status(client: TestClient):
    # Localization module must honestly report unavailable without annotated dataset
    r_loc = client.get("/api/v1/inspection/localization/status")
    assert r_loc.status_code == 200
    loc = r_loc.json()
    assert loc["available"] is False
    assert loc["dataset_has_annotations"] is False

    # Invalid method rejected cleanly
    img_bytes, filename = _make_sample_jpeg_bytes()
    r_bad = client.post(
        "/api/v1/inspection/gradcam",
        files={"file": (filename, img_bytes, "image/jpeg")},
        data={"model": "InceptionV3", "method": "invalid_cam"},
    )
    assert r_bad.status_code == 400

    # Bird-drop target class index must be 0 and align original/heatmap/overlay dimensions
    bird_img_path = Path(
        r"p:\PANDU\final year project\solarAI\backend\storage\assets\INSP-A9315B5938_original.png"
    )
    if bird_img_path.exists():
        b_bytes, b_name, b_mime = bird_img_path.read_bytes(), bird_img_path.name, "image/png"
    else:
        b_bytes, b_name, b_mime = img_bytes, filename, "image/jpeg"

    r_bird = client.post(
        "/api/v1/inspection/gradcam",
        files={"file": (b_name, b_bytes, b_mime)},
        data={
            "model": "both",
            "method": "gradcam++",
            "target_layer": "Mixed_6e",
            "target_class": "Bird-drop",
        },
    )
    assert r_bird.status_code == 200, r_bird.text
    bird = r_bird.json()
    assert bird["explanation_method"] == "gradcam++"
    orig_size = _decode_data_url_size(bird["original_base64"])

    for key, expected_layer in (("InceptionV3", "Mixed_6e"), ("IncepViT", "backbone.Mixed_6e")):
        m = bird["models"][key]
        assert m["target_class"] == "Bird-drop"
        assert m["target_class_index"] == 0
        assert m["target_layer"] == expected_layer
        assert m["spatial_grid"] == "17x17"
        assert m["generation_time_ms"] > 0
        assert _decode_data_url_size(m["heatmap_base64"]) == orig_size
        assert _decode_data_url_size(m["overlay_base64"]) == orig_size

    # Clean class gradients must differ from Bird-drop gradients
    r_clean = client.post(
        "/api/v1/inspection/gradcam",
        files={"file": (b_name, b_bytes, b_mime)},
        data={
            "model": "IncepViT",
            "method": "gradcam++",
            "target_layer": "backbone.Mixed_6e",
            "target_class": "Clean",
        },
    )
    assert r_clean.status_code == 200
    assert r_clean.json()["models"]["IncepViT"]["heatmap_base64"] != bird["models"]["IncepViT"]["heatmap_base64"]

    # Post-Transformer token CAM (no CLS token, 64 spatial tokens -> 8x8)
    r_tok = client.post(
        "/api/v1/inspection/gradcam",
        files={"file": (b_name, b_bytes, b_mime)},
        data={
            "model": "IncepViT",
            "method": "gradcam",
            "target_layer": "transformer",
            "target_class": "Bird-drop",
        },
    )
    assert r_tok.status_code == 200, r_tok.text
    tok = r_tok.json()["models"]["IncepViT"]
    assert tok["target_layer"] == "transformer"
    assert tok["spatial_grid"] == "8x8"
    assert tok["target_class_index"] == 0
    assert _decode_data_url_size(tok["heatmap_base64"]) == orig_size


def test_panels_predictive_and_maintenance(client: TestClient):
    r_panels = client.get("/api/v1/panels")
    assert r_panels.status_code == 200
    assert r_panels.json()["total"] == 24
    assert r_panels.json()["is_simulated_telemetry"] is True

    r_detail = client.get("/api/v1/panels/PANEL-015")
    assert r_detail.status_code == 200
    detail = r_detail.json()
    assert detail["panel"]["panel_id"] == "PANEL-015"
    assert len(detail["telemetry"]) == 24
    assert detail["predictive"]["is_simulated"] is True

    r_task = client.post(
        "/api/v1/maintenance",
        json={
            "panel_id": "PANEL-015",
            "title": "Test inspection follow-up",
            "description": "Created by automated pytest suite",
            "priority": "high",
            "source": "ai_inspection",
        },
    )
    assert r_task.status_code == 201
    task_id = r_task.json()["task_id"]

    r_patch = client.patch(
        f"/api/v1/maintenance/{task_id}",
        json={"status": "scheduled"},
    )
    assert r_patch.status_code == 200
    assert r_patch.json()["status"] == "scheduled"
