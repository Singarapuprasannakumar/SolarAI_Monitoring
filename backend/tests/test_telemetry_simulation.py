"""Tests for the coherent synthetic solar telemetry simulation engine & persistence."""

from __future__ import annotations

from datetime import datetime, timezone
from pathlib import Path

from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.database import Database
from app.routes import panels as panel_routes
from app.services.panel_intelligence import (
    DEFAULT_SIM_CONFIG,
    build_panel_profile,
    generate_simulated_telemetry,
    simulate_panel_reading,
)


def test_nighttime_zero_electrical_output():
    for hour in (0, 2, 4, 19, 22):
        ts = datetime(2026, 12, 31, hour, 0, tzinfo=timezone.utc)
        r = simulate_panel_reading("PANEL-001", ts, base_status="healthy", rated_power_w=400.0)
        assert r["irradiance_wm2"] == 0.0
        assert r["current_a"] == 0.0
        assert r["voltage_v"] == 0.0
        assert r["power_w"] == 0.0
        assert r["is_simulated"] is True
        assert 15.0 <= r["ambient_temp_c"] <= 40.0
        assert 20.0 <= r["humidity_pct"] <= 92.0
        assert r["wind_speed_ms"] >= DEFAULT_SIM_CONFIG.wind_min_ms


def test_daytime_curve_and_power_consistency_and_cap():
    end = datetime(2026, 12, 31, 23, 0, tzinfo=timezone.utc)
    series = generate_simulated_telemetry("PANEL-001", "healthy", hours=24, rated_power_w=400.0, end_time=end)
    assert len(series) == 24

    by_hour = {datetime.fromisoformat(p["timestamp"]).hour: p for p in series}
    # Ramps up morning -> midday -> ramps down afternoon
    assert by_hour[8]["irradiance_wm2"] < by_hour[12]["irradiance_wm2"]
    assert by_hour[12]["irradiance_wm2"] > by_hour[16]["irradiance_wm2"]
    assert by_hour[12]["power_w"] > by_hour[8]["power_w"]
    assert by_hour[12]["power_w"] > by_hour[16]["power_w"]

    for p in series:
        assert p["power_w"] <= 400.0
        if p["irradiance_wm2"] > 0:
            expected_raw = p["voltage_v"] * p["current_a"]
            assert abs(p["power_w"] - min(expected_raw, 400.0)) < 0.05
            assert p["panel_temp_c"] >= p["ambient_temp_c"]
        assert 20.0 <= p["humidity_pct"] <= 92.0
        assert 0.4 <= p["wind_speed_ms"] <= 10.0


def test_panel_specific_profiles_and_determinism():
    ts = datetime(2026, 12, 31, 12, 0, tzinfo=timezone.utc)
    r_a1 = simulate_panel_reading("PANEL-001", ts, base_status="healthy", rated_power_w=400.0)
    r_a2 = simulate_panel_reading("PANEL-001", ts, base_status="healthy", rated_power_w=400.0)
    assert r_a1 == r_a2  # strictly deterministic per (panel_id, hour_bucket)

    r_crit = simulate_panel_reading("PANEL-015", ts, base_status="critical", rated_power_w=400.0)
    assert r_crit["power_w"] < r_a1["power_w"]
    assert r_crit["panel_temp_c"] > r_a1["panel_temp_c"]

    prof_1 = build_panel_profile("PANEL-001", "healthy", 400.0)
    prof_2 = build_panel_profile("PANEL-002", "healthy", 400.0)
    assert prof_1 != prof_2


def test_db_unique_constraint_and_telemetry_apis(tmp_path: Path):
    db_path = tmp_path / "sim_test.db"
    db = Database(db_path)

    # All 24 virtual panels seeded with 24 unique hourly rows = 576
    with db.connect() as conn:
        total_before = conn.execute("SELECT COUNT(*) FROM telemetry").fetchone()[0]
        dups = conn.execute(
            "SELECT panel_id, timestamp, COUNT(*) FROM telemetry GROUP BY panel_id, timestamp HAVING COUNT(*) > 1"
        ).fetchall()
    assert total_before == 576
    assert dups == []

    app = FastAPI()
    app.state.db = db
    app.include_router(panel_routes.router)
    client = TestClient(app)

    # Unknown panel -> 404
    assert client.get("/api/v1/panels/PANEL-999/telemetry").status_code == 404
    assert client.post("/api/v1/panels/PANEL-999/telemetry/simulate").status_code == 404

    # Invalid timestamp -> 400
    r_bad = client.post("/api/v1/panels/PANEL-015/telemetry/simulate", json={"timestamp": "not-a-date"})
    assert r_bad.status_code == 400

    # Explicit new future bucket creates 1 row, repeat call deduplicates
    future_iso = "2027-01-10T12:35:00+00:00"
    r1 = client.post("/api/v1/panels/PANEL-015/telemetry/simulate", json={"timestamp": future_iso})
    assert r1.status_code == 200
    j1 = r1.json()
    assert j1["created"] is True
    assert j1["reading"]["timestamp"] == "2027-01-10T12:00:00+00:00"
    assert j1["reading"]["is_simulated"] is True
    assert j1["reading"]["irradiance_wm2"] > 0
    assert j1["simulation_profile"]["panel_id"] == "PANEL-015"

    r2 = client.post("/api/v1/panels/PANEL-015/telemetry/simulate", json={"timestamp": future_iso})
    assert r2.status_code == 200
    assert r2.json()["created"] is False
    assert r2.json()["reading"] == j1["reading"]

    # GET endpoint is read-only and matches persisted record
    rg = client.get("/api/v1/panels/PANEL-015/telemetry?start=2027-01-10T00:00:00+00:00")
    assert rg.status_code == 200
    assert rg.json()["total"] == 1
    assert rg.json()["items"][0]["power_w"] == j1["reading"]["power_w"]

    # Panel detail includes simulation profile and latest record matching GET telemetry
    rd = client.get("/api/v1/panels/PANEL-015")
    assert rd.status_code == 200
    assert rd.json()["simulation_profile"]["panel_id"] == "PANEL-015"
    assert rd.json()["telemetry"][-1]["timestamp"] == "2027-01-10T12:00:00+00:00"

    with db.connect() as conn:
        total_after = conn.execute("SELECT COUNT(*) FROM telemetry").fetchone()[0]
    assert total_after == 577
