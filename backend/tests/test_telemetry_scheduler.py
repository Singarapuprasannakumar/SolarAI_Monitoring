"""Tests for the 10-second synthetic telemetry scheduler and dynamic panel lifecycle."""

from __future__ import annotations

import asyncio
from datetime import datetime, timedelta, timezone
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.database import Database
from app.main import app
from app.services.telemetry_scheduler import TelemetryScheduler


def _make_temp_db(tmp_path: Path) -> Database:
    return Database(tmp_path / "test_telemetry_sched.db")


def test_cycle_generates_for_all_24_active_panels_and_prevents_duplicates(tmp_path: Path):
    db = _make_temp_db(tmp_path)
    before_stats = db.get_telemetry_stats()
    assert before_stats["active_panels"] == 24

    ts1 = datetime(2026, 6, 15, 12, 0, 10, tzinfo=timezone.utc)
    res1 = db.run_telemetry_cycle(timestamp=ts1)
    assert res1["active_panels"] == 24
    assert res1["records_inserted"] == 24

    # Re-running the exact same timestamp must not create duplicate rows
    res_dup = db.run_telemetry_cycle(timestamp=ts1)
    assert res_dup["records_inserted"] == 0

    # 10 seconds later inserts 24 new rows
    ts2 = ts1 + timedelta(seconds=10)
    res2 = db.run_telemetry_cycle(timestamp=ts2)
    assert res2["records_inserted"] == 24
    for item in res2["items"]:
        assert item["is_simulated"] is True
        assert item["power_w"] <= 400.0
        assert item["irradiance_wm2"] > 0.0

    # Nighttime check (01:00 UTC)
    night_ts = datetime(2026, 6, 15, 1, 0, 0, tzinfo=timezone.utc)
    night_res = db.run_telemetry_cycle(timestamp=night_ts)
    assert night_res["records_inserted"] == 24
    for item in night_res["items"]:
        assert item["irradiance_wm2"] == 0.0
        assert item["current_a"] == 0.0
        assert item["power_w"] == 0.0


def test_dynamic_panel_lifecycle_add_deactivate_reactivate(tmp_path: Path):
    db = _make_temp_db(tmp_path)
    new_panel = db.create_panel({"panel_id": "PANEL-025", "rated_power_w": 450.0})
    assert new_panel["is_active"] is True

    ts1 = datetime(2026, 6, 15, 12, 1, 0, tzinfo=timezone.utc)
    res1 = db.run_telemetry_cycle(timestamp=ts1)
    assert res1["active_panels"] == 25
    assert res1["records_inserted"] == 25

    # Deactivate PANEL-025: historical rows must remain, but new cycles skip it
    deactivated = db.update_panel_lifecycle("PANEL-025", is_active=False)
    assert deactivated is not None
    assert deactivated["is_active"] is False

    ts2 = ts1 + timedelta(seconds=10)
    res2 = db.run_telemetry_cycle(timestamp=ts2)
    assert res2["active_panels"] == 24
    assert res2["records_inserted"] == 24
    assert len(db.get_panel_telemetry("PANEL-025", limit=10)) == 1

    # Reactivate PANEL-025: resumes in next cycle
    reactivated = db.update_panel_lifecycle("PANEL-025", is_active=True)
    assert reactivated is not None
    assert reactivated["is_active"] is True

    ts3 = ts2 + timedelta(seconds=10)
    res3 = db.run_telemetry_cycle(timestamp=ts3)
    assert res3["active_panels"] == 25
    assert res3["records_inserted"] == 25
    assert len(db.get_panel_telemetry("PANEL-025", limit=10)) == 2


def test_scheduler_non_overlapping_and_lifecycle(tmp_path: Path):
    async def _run():
        db = _make_temp_db(tmp_path)
        scheduler = TelemetryScheduler(db=db, interval_seconds=1)
        scheduler.start()
        assert scheduler.running is True
        await asyncio.sleep(0.15)
        # Concurrent manual run_once while lock is not held should succeed cleanly
        res = await scheduler.run_once(datetime(2026, 6, 15, 12, 5, 0, tzinfo=timezone.utc))
        assert res is not None
        assert scheduler.cycles_completed >= 1
        await scheduler.stop()
        assert scheduler.running is False

    asyncio.run(_run())


def test_api_endpoints_for_batch_telemetry_and_panel_lifecycle():
    with TestClient(app) as client:
        r_latest = client.get("/api/v1/telemetry/latest")
        assert r_latest.status_code == 200
        body = r_latest.json()
        assert body["is_simulated"] is True
        assert body["total"] >= 24
        assert body["scheduler"]["interval_seconds"] >= 1

        r_status = client.get("/api/v1/telemetry/status")
        assert r_status.status_code == 200
        assert r_status.json()["is_simulated"] is True
