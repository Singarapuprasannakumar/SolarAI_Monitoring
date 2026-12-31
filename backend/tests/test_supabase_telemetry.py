"""Unit tests for SupabaseTelemetryStore PostgREST contract & SQLite migration (mocked HTTP transport)."""

from __future__ import annotations

import json
import uuid
from datetime import datetime, timezone
from pathlib import Path

import httpx

from app.database import Database
from app.services.supabase_telemetry import SupabaseTelemetryStore


class _FakeSupabaseTransport(httpx.BaseTransport):
    """In-memory PostgREST mock supporting panels, telemetry_readings, and on_conflict ignore-duplicates."""

    def __init__(self) -> None:
        self.panels: list[dict] = []
        self.readings: list[dict] = []
        self._reading_seq = 1

    def handle_request(self, request: httpx.Request) -> httpx.Response:
        path = request.url.path.split("/rest/v1/")[-1]
        params = dict(request.url.params)
        prefer = request.headers.get("prefer", "")

        if path == "panels" and request.method == "GET":
            rows = list(self.panels)
            if params.get("is_active") == "eq.true":
                rows = [r for r in rows if r["is_active"]]
            if "panel_code" in params and params["panel_code"].startswith("eq."):
                code = params["panel_code"][3:]
                rows = [r for r in rows if r["panel_code"] == code]
            if "id" in params and params["id"].startswith("eq."):
                pid = params["id"][3:]
                rows = [r for r in rows if r["id"] == pid]
            rows.sort(key=lambda r: r["panel_code"])
            return httpx.Response(200, json=rows)

        if path == "panels" and request.method == "POST":
            body = json.loads(request.content.decode("utf-8"))
            items = body if isinstance(body, list) else [body]
            created = []
            now_iso = datetime.now(timezone.utc).isoformat()
            for item in items:
                row = {
                    "id": str(uuid.uuid4()),
                    "panel_code": item["panel_code"],
                    "rated_power_w": item["rated_power_w"],
                    "efficiency_factor": item.get("efficiency_factor", 0.95),
                    "thermal_offset_c": item.get("thermal_offset_c", 0.0),
                    "is_active": item.get("is_active", True),
                    "created_at": now_iso,
                    "updated_at": item.get("updated_at", now_iso),
                }
                self.panels.append(row)
                created.append(row)
            return httpx.Response(201, json=created)

        if path == "panels" and request.method == "PATCH":
            pid = params["id"][3:]
            patch = json.loads(request.content.decode("utf-8"))
            updated = []
            for p in self.panels:
                if p["id"] == pid:
                    p.update(patch)
                    updated.append(p)
            return httpx.Response(200, json=updated)

        if path == "telemetry_readings" and request.method == "POST":
            body = json.loads(request.content.decode("utf-8"))
            items = body if isinstance(body, list) else [body]
            inserted = []
            for item in items:
                exists = any(
                    r["panel_id"] == item["panel_id"] and r["recorded_at"] == item["recorded_at"]
                    for r in self.readings
                )
                if exists and "ignore-duplicates" in prefer:
                    continue
                row = {
                    "id": self._reading_seq,
                    **item,
                    "created_at": datetime.now(timezone.utc).isoformat(),
                }
                self._reading_seq += 1
                self.readings.append(row)
                inserted.append(row)
            return httpx.Response(201, json=inserted)

        if path == "telemetry_readings" and request.method == "GET":
            rows = list(self.readings)
            if "panel_id" in params and params["panel_id"].startswith("eq."):
                pid = params["panel_id"][3:]
                rows = [r for r in rows if r["panel_id"] == pid]
            if "recorded_at" in params and params["recorded_at"].startswith("eq."):
                ts = params["recorded_at"][3:]
                rows = [r for r in rows if r["recorded_at"] == ts]
            if params.get("order") == "recorded_at.desc":
                rows.sort(key=lambda r: r["recorded_at"], reverse=True)
            if "limit" in params:
                rows = rows[: int(params["limit"])]
            headers = {}
            if "count=exact" in prefer:
                headers["content-range"] = f"0-{max(0, len(self.readings)-1)}/{len(self.readings)}"
            return httpx.Response(200, json=rows, headers=headers)

        return httpx.Response(404, json={"error": f"Unhandled {request.method} {path}"})


def test_supabase_migration_and_10s_cycle_with_conflict_prevention(tmp_path: Path):
    sqlite_db = Database(tmp_path / "source.db")
    transport = _FakeSupabaseTransport()
    client = httpx.Client(transport=transport)
    store = SupabaseTelemetryStore(
        supabase_url="https://example.supabase.co",
        service_role_key="test-service-role-key",
        client=client,
    )

    summary = store.migrate_from_sqlite(sqlite_db)
    assert summary["panels_total"] == 24
    assert summary["panels_migrated"] == 24
    assert summary["readings_migrated"] == 576

    # Re-running migration must be idempotent
    summary2 = store.migrate_from_sqlite(sqlite_db)
    assert summary2["panels_migrated"] == 0
    assert summary2["readings_migrated"] == 0

    # Run a 10-second cycle
    ts = datetime(2026, 6, 15, 12, 0, 10, tzinfo=timezone.utc)
    cycle = store.run_telemetry_cycle(timestamp=ts)
    assert cycle["active_panels"] == 24
    assert cycle["records_inserted"] == 24

    # Re-running the same timestamp must insert 0 duplicates
    dup_cycle = store.run_telemetry_cycle(timestamp=ts)
    assert dup_cycle["records_inserted"] == 0

    # Deactivate PANEL-015 -> skipped on next cycle, historical readings preserved
    store.update_panel_lifecycle("PANEL-015", is_active=False)
    cycle2 = store.run_telemetry_cycle(timestamp=datetime(2026, 6, 15, 12, 0, 20, tzinfo=timezone.utc))
    assert cycle2["active_panels"] == 23
    assert cycle2["records_inserted"] == 23
    assert len(store.get_panel_telemetry("PANEL-015", limit=50)) >= 25
