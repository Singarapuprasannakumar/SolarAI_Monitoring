"""FastAPI application entrypoint for Impeccable AI Backend."""

from __future__ import annotations

import asyncio
import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.config import settings
from app.database import Database
from app.routes import health, inspection, panels, recommendations
from app.services.model_loader import LoadedModelEntry, ModelRegistry, load_model_registry
from app.services.supabase_telemetry import SupabaseTelemetryStore
from app.services.telemetry_scheduler import TelemetryScheduler


logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s | %(levelname)s | %(name)s | %(message)s",
)
logger = logging.getLogger("impeccable")


@asynccontextmanager
async def lifespan(app: FastAPI):
    logger.info("Starting %s v%s", settings.app_title, settings.app_version)
    app.state.db = Database(settings.database_path)

    async def _background_load_models() -> None:
        try:
            loaded = await asyncio.to_thread(load_model_registry, settings)
            app.state.models = loaded
            if loaded.all_loaded:
                logger.info(
                    "Background model loading complete (device=%s, sequential=%s, IncV3=%s keys, IncepViT=%s keys)",
                    loaded.device,
                    settings.low_memory_sequential,
                    loaded.inception.state_dict_keys,
                    loaded.incepvit.state_dict_keys,
                )
            else:
                logger.error(
                    "Background model loading incomplete | InceptionV3=%s | IncepViT=%s",
                    loaded.inception.error or "OK",
                    loaded.incepvit.error or "OK",
                )
        except Exception as exc:
            logger.exception("Background model loading crashed: %s", exc)

    bg_model_task = None
    if settings.low_memory_sequential:
        # Bind HTTP port immediately on Render so 220MB checkpoint downloads do not hit port-bind timeouts.
        app.state.models = ModelRegistry(
            inception=LoadedModelEntry(
                name="InceptionV3",
                checkpoint_path=str(settings.inception_checkpoint),
                target_gradcam_layer="Mixed_7c",
                error="Downloading and verifying checkpoint in background...",
            ),
            incepvit=LoadedModelEntry(
                name="IncepViT",
                checkpoint_path=str(settings.incepvit_checkpoint),
                target_gradcam_layer="backbone.Mixed_7c",
                error="Downloading and verifying checkpoint in background...",
            ),
        )
        bg_model_task = asyncio.create_task(_background_load_models(), name="impeccable-model-loader")
    else:
        registry = load_model_registry(settings)
        app.state.models = registry
        if registry.all_loaded:
            logger.info(
                "Both trained models loaded on device=%s (InceptionV3 keys=%s, IncepViT keys=%s)",
                registry.device,
                registry.inception.state_dict_keys,
                registry.incepvit.state_dict_keys,
            )
        else:
            logger.error(
                "Startup model loading incomplete | InceptionV3=%s | IncepViT=%s",
                registry.inception.error or "OK",
                registry.incepvit.error or "OK",
            )

    if settings.supabase_configured:
        app.state.telemetry_store = SupabaseTelemetryStore(
            supabase_url=settings.supabase_url,
            service_role_key=settings.supabase_service_role_key,
        )
        logger.info("Telemetry backend configured: Supabase PostgreSQL (%s)", settings.supabase_url)
    else:
        app.state.telemetry_store = app.state.db
        logger.warning(
            "SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY not configured; "
            "using SQLite fallback for telemetry until Supabase credentials are provided."
        )

    scheduler = TelemetryScheduler(
        db=app.state.telemetry_store,
        interval_seconds=settings.telemetry_interval_seconds,
    )
    app.state.telemetry_scheduler = scheduler
    if settings.enable_telemetry_scheduler:
        scheduler.start()
    else:
        logger.info("Telemetry scheduler disabled by configuration/test environment.")

    yield
    if bg_model_task is not None and not bg_model_task.done():
        bg_model_task.cancel()
        try:
            await bg_model_task
        except asyncio.CancelledError:
            pass
    await scheduler.stop()
    logger.info("Shutting down %s", settings.app_title)


app = FastAPI(
    title=settings.app_title,
    description=settings.app_description,
    version=settings.app_version,
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Content-Type", "Authorization", "Accept", "Origin", "X-Requested-With"],
)

app.include_router(health.router)
app.include_router(inspection.router)
app.include_router(panels.router)
app.include_router(recommendations.router)
