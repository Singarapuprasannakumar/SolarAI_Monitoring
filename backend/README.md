# Impeccable — AI Backend

FastAPI backend for **Impeccable** (AI-Based Solar Panel Performance Monitoring and Predictive Maintenance Platform).

## Verified Model Checkpoints

Both checkpoints are loaded strictly (`strict=True`, `weights_only=True`, no pretrained downloads) from `backend/checkpoints/` during FastAPI lifespan startup:

| Model | File | Size | State Dict Keys | Best Val F1 (Checkpoint Metadata) | Grad-CAM Target Layer |
| --- | --- | --- | --- | --- | --- |
| `InceptionV3` (`Stage2`) | `InceptionV3_best.pth` | ~83.5 MB | 566 | `0.8007` | `Mixed_7c` |
| `IncepViT` | `IncepViT_best.pth` | ~136.2 MB | 621 | `0.8266` | `backbone.Mixed_7c` |

Classes (exact checkpoint order):
1. `Bird-drop`
2. `Clean`
3. `Dusty`
4. `Electrical-Damage`
5. `Physical-Damage`
6. `Snow-Covered`

> **Verification Notes:**
> - Both `state_dict`s load with zero missing/unexpected keys and matching tensor shapes into `app/models.py`.
> - Default validation preprocessing is `Resize((299, 299))` + `ToTensor()` + ImageNet normalization (`mean=[0.485, 0.456, 0.406]`, `std=[0.229, 0.224, 0.225]`). Set `IMPECCABLE_PREPROCESSING_MODE=resize_center_crop` if your Colab validation transform used `Resize(342) + CenterCrop(299)`.
> - InceptionV3 and IncepViT predictions are always reported independently (never averaged).
> - Electrical/environmental telemetry and predictive risk indices are **synthetic academic demonstration data**, clearly flagged with `is_simulated: true`.
> - Grad-CAM highlights regions influencing model logits; it is an interpretability aid and does not prove exact crack boundaries or fault severity.

## Running the Backend

Using the system Python 3.14 environment (already has `torch 2.13.0+cpu`, `torchvision 0.28.0+cpu`, `fastapi`, `uvicorn`, `opencv-python-headless`, `pytest`):

```powershell
cd backend
python -m uvicorn app.main:app --reload --port 8000
```

Interactive OpenAPI docs: `http://localhost:8000/docs`

## Running Tests

```powershell
cd backend
python -m pytest tests/test_backend.py -v
```

## Key Endpoints

- `GET /` — Project info & endpoint index
- `GET /health` — Health & model readiness
- `GET /models/status` — Loaded model metadata, device, checkpoint sizes
- `POST /predict` — Compatibility alias for prediction
- `POST /api/v1/inspection/predict` — Dual independent classification (`InceptionV3` + `IncepViT`), persisted to SQLite
- `POST /api/v1/inspection/gradcam` — Separate Grad-CAM generation (`model`: `both` | `InceptionV3` | `IncepViT`)
- `GET /api/v1/inspection/history` — Inspection history (filterable by `panel_id`)
- `GET /api/v1/inspection/{inspection_id}` — Single inspection record
- `GET /api/v1/inspection/assets/{asset_name}` — Saved original/heatmap/overlay PNG assets
- `GET /api/v1/farms` — Virtual solar farms
- `GET /api/v1/panels` — Virtual 24-panel array with latest simulated telemetry
- `GET /api/v1/panels/{panel_id}` — Unified Panel Intelligence view
- `GET /api/v1/predictive/overview` — Threshold alerts, z-score anomalies, trend, forecast, heuristic risk index (simulated)
- `GET /api/v1/alerts` & `POST /api/v1/alerts/{alert_id}/acknowledge`
- `GET /api/v1/maintenance`, `POST /api/v1/maintenance`, `PATCH /api/v1/maintenance/{task_id}`
