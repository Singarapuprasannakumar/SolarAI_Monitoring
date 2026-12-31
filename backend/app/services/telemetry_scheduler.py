"""Asynchronous 10-second background synthetic telemetry scheduler.

Runs inside the FastAPI application lifespan, using asyncio.Lock to prevent
overlapping cycles and asyncio.to_thread to keep SQLite writes non-blocking.
"""

from __future__ import annotations

import asyncio
import logging
from datetime import datetime, timezone
from typing import Any, Dict, Optional

from app.database import Database

logger = logging.getLogger("impeccable.telemetry_scheduler")


class TelemetryScheduler:
    """Single-instance async background scheduler for 10-second synthetic telemetry."""

    def __init__(self, db: Database, interval_seconds: int = 10) -> None:
        self.db = db
        self.interval_seconds = max(1, int(interval_seconds))
        self._task: Optional[asyncio.Task[None]] = None
        self._cycle_lock = asyncio.Lock()
        self._stop_event = asyncio.Event()

        self.running: bool = False
        self.cycles_completed: int = 0
        self.last_cycle_started_at: Optional[str] = None
        self.last_successful_cycle_at: Optional[str] = None
        self.last_run_at: Optional[str] = None
        self.last_error: Optional[str] = None
        self.last_active_panels: int = 0
        self.last_records_inserted: int = 0

    async def run_once(self, timestamp: Optional[datetime] = None) -> Optional[Dict[str, Any]]:
        """Execute one non-overlapping telemetry cycle in a worker thread."""
        if self._cycle_lock.locked():
            logger.warning("Skipping telemetry cycle because previous cycle is still running.")
            return None

        async with self._cycle_lock:
            self.last_cycle_started_at = datetime.now(timezone.utc).replace(microsecond=0).isoformat()
            try:
                result = await asyncio.to_thread(self.db.run_telemetry_cycle, timestamp)
                self.cycles_completed += 1
                self.last_successful_cycle_at = result["timestamp"]
                self.last_run_at = result["timestamp"]
                self.last_active_panels = result["active_panels"]
                self.last_records_inserted = result["records_inserted"]
                self.last_error = None
                logger.info(
                    "Telemetry cycle #%s completed (%s): active_panels=%s inserted=%s",
                    self.cycles_completed,
                    getattr(self.db, "backend_name", "sqlite"),
                    result["active_panels"],
                    result["records_inserted"],
                )
                return result
            except Exception as exc:
                self.last_error = str(exc)
                logger.exception("Telemetry simulation cycle failed: %s", exc)
                return None

    async def _loop(self) -> None:
        logger.info(
            "Telemetry scheduler started (interval=%ss, is_simulated=True)",
            self.interval_seconds,
        )
        try:
            while not self._stop_event.is_set():
                await self.run_once()
                try:
                    await asyncio.wait_for(
                        self._stop_event.wait(),
                        timeout=float(self.interval_seconds),
                    )
                except asyncio.TimeoutError:
                    continue
        except asyncio.CancelledError:
            logger.info("Telemetry scheduler loop cancelled.")
            raise
        finally:
            self.running = False
            logger.info("Telemetry scheduler stopped.")

    def start(self) -> None:
        """Start the background loop if not already running."""
        if self._task is not None and not self._task.done():
            return
        self._stop_event.clear()
        self.running = True
        self._task = asyncio.create_task(self._loop(), name="impeccable-telemetry-scheduler")

    async def stop(self) -> None:
        """Gracefully stop and await the background scheduler task."""
        self._stop_event.set()
        if self._task is not None:
            if not self._task.done():
                self._task.cancel()
                try:
                    await self._task
                except asyncio.CancelledError:
                    pass
            self._task = None
        self.running = False

    def _compute_scheduler_status(self) -> str:
        if self.last_error:
            return "error"
        if self._stop_event.is_set() or (not self.running and self.cycles_completed > 0):
            return "stopped"
        if not self.running or self._task is None or self._task.done():
            return "stopped" if self._stop_event.is_set() else "starting"
        if self.last_successful_cycle_at is None:
            return "starting"
        try:
            last_dt = datetime.fromisoformat(self.last_successful_cycle_at.replace("Z", "+00:00"))
            age_sec = (datetime.now(timezone.utc) - last_dt).total_seconds()
            grace_sec = max(15.0, self.interval_seconds * 2.0 + 5.0)
            if age_sec > grace_sec:
                return "stale"
        except Exception:
            return "stale"
        return "running"

    def status(self) -> Dict[str, Any]:
        stats = self.db.get_telemetry_stats()
        sched_status = self._compute_scheduler_status()
        return {
            "running": sched_status == "running",
            "scheduler_status": sched_status,
            "telemetry_backend": getattr(self.db, "backend_name", "sqlite"),
            "interval_seconds": self.interval_seconds,
            "cycles_completed": self.cycles_completed,
            "last_cycle_started_at": self.last_cycle_started_at,
            "last_successful_cycle_at": self.last_successful_cycle_at,
            "last_cycle_inserted_count": self.last_records_inserted,
            "last_run_at": self.last_successful_cycle_at or stats["latest_timestamp"],
            "last_error": self.last_error,
            "active_panel_count": stats["active_panels"],
            "active_panels": stats["active_panels"],
            "total_panels": stats["total_panels"],
            "total_telemetry_rows": stats["total_telemetry_rows"],
            "is_simulated": True,
            "disclaimer": "Synthetic academic demonstration telemetry — not physical sensors.",
        }
