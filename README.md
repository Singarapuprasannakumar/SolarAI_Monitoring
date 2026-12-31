# IMPECCABLE — AI-Based Solar Panel Performance Monitoring & Predictive Maintenance Platform

Full-stack solar panel intelligence platform powered by your **real trained Google Colab checkpoints** (`InceptionV3_best.pth` and `IncepViT_best.pth`), FastAPI, SQLite, React + TypeScript, Recharts, and a React Three Fiber 3D Digital Twin.

## Structure

- `backend/` — FastAPI AI inference, Grad-CAM explainability, SQLite persistence, virtual panel intelligence, and pytest suite.
- `frontend/` — React + Vite + TypeScript + Tailwind CSS + Recharts + Three.js/R3F dashboard.

## Quick Start

### 1. Start the AI Backend (FastAPI)

```powershell
cd backend
python -m uvicorn app.main:app --reload --port 8000
```

Open Swagger docs at: `http://localhost:8000/docs`

### 2. Start the Frontend (React + Vite)

```powershell
cd frontend
npm run dev
```

Open the app at: `http://localhost:5173` 

## Verification

```powershell
cd backend
python -m pytest tests/test_backend.py -v
```

```powershell
cd frontend
npm run build
```

## Transparency Notes

- **Vision AI Predictions**: Real outputs from the original trained `InceptionV3_best.pth` (~83.5 MB) and `IncepViT_best.pth` (~136.2 MB) checkpoints loaded strictly (`strict=True`, `weights_only=True`). Reported independently without unvalidated ensembling.
- **Grad-CAM**: Interpretability aid showing regions influencing classification logits (`Mixed_7c` / `backbone.Mixed_7c`). Does not prove exact crack boundaries or severity.
- **Telemetry & Risk Indices**: Clearly labeled **synthetic academic demonstration data** (`is_simulated: true`), not live IoT sensor readings or field-validated failure probabilities.
