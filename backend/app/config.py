"""Centralized application configuration loaded from model_config.json and environment."""

from __future__ import annotations

import json
import os
from dataclasses import dataclass, field
from pathlib import Path
from typing import List


BACKEND_DIR = Path(__file__).resolve().parent.parent
CHECKPOINTS_DIR = BACKEND_DIR / "checkpoints"
MODEL_CONFIG_PATH = BACKEND_DIR / "model_config.json"
STORAGE_DIR = BACKEND_DIR / "storage"
DATABASE_PATH = STORAGE_DIR / "impeccable.db"

DEFAULT_CLASS_NAMES: List[str] = [
    "Bird-drop",
    "Clean",
    "Dusty",
    "Electrical-Damage",
    "Physical-Damage",
    "Snow-Covered",
]

ALLOWED_EXTENSIONS = {".jpg", ".jpeg", ".png", ".webp"}
ALLOWED_CONTENT_TYPES = {
    "image/jpeg",
    "image/jpg",
    "image/png",
    "image/webp",
}
ALLOWED_PIL_FORMATS = {"JPEG", "PNG", "WEBP"}
MAX_UPLOAD_SIZE_BYTES = 10 * 1024 * 1024  # 10 MB

DEFAULT_CORS_ORIGINS = [
    "https://solaraimonitoring.vercel.app",
    "https://solarai-monitoring.vercel.app",
    "http://localhost:5173",
    "http://127.0.0.1:5173",
    "http://localhost:3000",
    "http://127.0.0.1:3000",
    "http://localhost:4173",
    "http://127.0.0.1:4173",
]


@dataclass
class Settings:
    project_name: str = "Impeccable"
    app_title: str = "Impeccable AI Backend"
    app_description: str = (
        "AI-Based Solar Panel Performance Monitoring and Predictive Maintenance Platform"
    )
    app_version: str = "1.0.0"
    class_names: List[str] = field(default_factory=lambda: list(DEFAULT_CLASS_NAMES))
    image_size: int = 299
    norm_mean: List[float] = field(default_factory=lambda: [0.485, 0.456, 0.406])
    norm_std: List[float] = field(default_factory=lambda: [0.229, 0.224, 0.225])
    model_names: List[str] = field(default_factory=lambda: ["InceptionV3", "IncepViT"])
    inception_checkpoint: Path = CHECKPOINTS_DIR / "InceptionV3_best.pth"
    incepvit_checkpoint: Path = CHECKPOINTS_DIR / "IncepViT_best.pth"
    inception_checkpoint_url: Optional[str] = (
        "https://github.com/Singarapuprasannakumar/SolarAI_Monitoring/releases/download/v1.0-checkpoints/InceptionV3_best.pth"
    )
    incepvit_checkpoint_url: Optional[str] = (
        "https://github.com/Singarapuprasannakumar/SolarAI_Monitoring/releases/download/v1.0-checkpoints/IncepViT_best.pth"
    )
    inception_checkpoint_sha256: str = "4b843db92ff31a33f1f53f1c37777b1bcab2e66355191b68157fe6f8a134db4b"
    incepvit_checkpoint_sha256: str = "d9ba6b62cbb98c721fd827481f27cc409c43e21020b73d135b8dfa906035804f"
    storage_dir: Path = STORAGE_DIR
    database_path: Path = DATABASE_PATH
    max_upload_size_bytes: int = MAX_UPLOAD_SIZE_BYTES
    cors_origins: List[str] = field(default_factory=lambda: list(DEFAULT_CORS_ORIGINS))
    # Preprocessing note: Resize((image_size, image_size)) is used as the default
    # pending confirmation of any Resize+CenterCrop transform from the Colab notebook.
    preprocessing_mode: str = "resize_direct"
    telemetry_interval_seconds: int = 10
    telemetry_retention_days: int = 30
    enable_telemetry_scheduler: bool = True
    low_memory_sequential: bool = False
    supabase_url: Optional[str] = None
    supabase_service_role_key: Optional[str] = None

    @property
    def supabase_configured(self) -> bool:
        return bool(self.supabase_url and self.supabase_service_role_key)


def _load_dotenv_into_env(env_path: Path) -> None:
    """Lightweight .env loader (does not overwrite already-set process env vars)."""
    if not env_path.exists():
        return
    for raw_line in env_path.read_text(encoding="utf-8").splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, val = line.split("=", 1)
        key = key.strip()
        val = val.strip().strip('"').strip("'")
        if key and key not in os.environ and val != "":
            os.environ[key] = val


def load_settings() -> Settings:
    _load_dotenv_into_env(BACKEND_DIR / ".env")
    settings = Settings()

    if MODEL_CONFIG_PATH.exists() and MODEL_CONFIG_PATH.stat().st_size > 0:
        with MODEL_CONFIG_PATH.open("r", encoding="utf-8") as f:
            raw = json.load(f)
        if isinstance(raw.get("project"), str):
            settings.project_name = raw["project"]
        if isinstance(raw.get("classes"), list) and len(raw["classes"]) == 6:
            settings.class_names = [str(c) for c in raw["classes"]]
        if isinstance(raw.get("image_size"), int):
            settings.image_size = raw["image_size"]
        norm = raw.get("normalization") or {}
        if isinstance(norm.get("mean"), list) and len(norm["mean"]) == 3:
            settings.norm_mean = [float(v) for v in norm["mean"]]
        if isinstance(norm.get("std"), list) and len(norm["std"]) == 3:
            settings.norm_std = [float(v) for v in norm["std"]]
        if isinstance(raw.get("models"), list) and raw["models"]:
            settings.model_names = [str(m) for m in raw["models"]]

    env_origins = os.getenv("IMPECCABLE_CORS_ORIGINS")
    if env_origins:
        extra = [o.strip().rstrip("/") for o in env_origins.split(",") if o.strip()]
        merged = list(dict.fromkeys([*settings.cors_origins, *extra]))
        settings.cors_origins = merged

    env_prep = os.getenv("IMPECCABLE_PREPROCESSING_MODE")
    if env_prep in {"resize_direct", "resize_center_crop"}:
        settings.preprocessing_mode = env_prep

    env_interval = os.getenv("TELEMETRY_INTERVAL_SECONDS")
    if env_interval:
        try:
            settings.telemetry_interval_seconds = max(1, int(env_interval))
        except ValueError:
            pass

    env_sched = os.getenv("IMPECCABLE_ENABLE_TELEMETRY_SCHEDULER")
    if env_sched is not None:
        settings.enable_telemetry_scheduler = env_sched.strip().lower() in {"1", "true", "yes", "on"}
    elif os.getenv("PYTEST_CURRENT_TEST"):
        settings.enable_telemetry_scheduler = False

    env_ret = os.getenv("TELEMETRY_RETENTION_DAYS")
    if env_ret:
        try:
            settings.telemetry_retention_days = max(1, int(env_ret))
        except ValueError:
            pass

    supa_url = os.getenv("SUPABASE_URL", "").strip()
    supa_key = os.getenv("SUPABASE_SERVICE_ROLE_KEY", "").strip()
    if supa_url:
        settings.supabase_url = supa_url.rstrip("/")
    if supa_key:
        settings.supabase_service_role_key = supa_key

    inc_url = os.getenv("INCEPTION_CHECKPOINT_URL", "").strip()
    vit_url = os.getenv("INCEPVIT_CHECKPOINT_URL", "").strip()
    if inc_url:
        settings.inception_checkpoint_url = inc_url
    if vit_url:
        settings.incepvit_checkpoint_url = vit_url

    env_seq = os.getenv("IMPECCABLE_LOW_MEMORY_SEQUENTIAL")
    if env_seq is not None:
        settings.low_memory_sequential = env_seq.strip().lower() in {"1", "true", "yes", "on"}
    elif os.getenv("RENDER"):
        # Render free instances have 512 MB RAM; sequential loading keeps peak RSS under limit.
        settings.low_memory_sequential = True

    settings.storage_dir.mkdir(parents=True, exist_ok=True)
    return settings


settings = load_settings()
