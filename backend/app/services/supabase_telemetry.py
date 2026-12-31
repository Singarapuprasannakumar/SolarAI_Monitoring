"""Supabase PostgreSQL telemetry repository (backend-only service-role client).

Manages `public.panels` and `public.telemetry_readings` via Supabase PostgREST
using `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`. Never exposes credentials
to the frontend or API responses.
"""

from __future__ import annotations

import logging
import re
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional

import httpx

from app.services.panel_intelligence import (
    build_panel_profile,
    normalize_hour_bucket,
    simulate_panel_reading,
)

logger = logging.getLogger("impeccable.supabase_telemetry")


def _infer_grid_position(panel_code: str, fallback_idx: int) -> tuple[int, int]:
    """Derive 4x6 grid coordinates from PANEL-001..PANEL-024 or fallback index."""
    m = re.search(r"(\d+)$", panel_code)
    if m:
        num = max(0, int(m.group(1)) - 1)
        return num // 6, num % 6
    return fallback_idx // 6, fallback_idx % 6


def _infer_status_from_efficiency(eff: float) -> tuple[str, float]:
    if eff < 0.65:
        return "critical", round(40.0 + eff * 30.0, 1)
    if eff < 0.86:
        return "warning", round(65.0 + eff * 20.0, 1)
    return "healthy", round(88.0 + eff * 10.0, 1)


def _reading_row_to_api(row: Dict[str, Any], panel_code: str) -> Dict[str, Any]:
    return {
        "id": row.get("id"),
        "panel_id": panel_code,
        "panel_code": panel_code,
        "supabase_panel_uuid": row.get("panel_id"),
        "timestamp": row["recorded_at"],
        "recorded_at": row["recorded_at"],
        "voltage_v": float(row["voltage"]),
        "current_a": float(row["current"]),
        "power_w": float(row["power"]),
        "irradiance_wm2": float(row["irradiance"]),
        "panel_temp_c": float(row["panel_temperature"]),
        "ambient_temp_c": float(row["ambient_temperature"]),
        "humidity_pct": float(row["humidity"]),
        "wind_speed_ms": float(row["wind_speed"]),
        "is_simulated": bool(row.get("is_simulated", True)),
    }


def _panel_row_to_api(
    row: Dict[str, Any],
    idx: int,
    latest_telemetry: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    code = str(row["panel_code"])
    row_idx, col_idx = _infer_grid_position(code, idx)
    eff = float(row.get("efficiency_factor", 0.95))
    status_str, health_score = _infer_status_from_efficiency(eff)
    return {
        "panel_id": code,
        "supabase_id": row["id"],
        "farm_id": "FARM-001",
        "row_index": row_idx,
        "col_index": col_idx,
        "rated_power_w": float(row["rated_power_w"]),
        "efficiency_factor": eff,
        "thermal_offset_c": float(row.get("thermal_offset_c", 0.0)),
        "status": status_str,
        "health_score": health_score,
        "last_inspection_id": None,
        "is_virtual": True,
        "is_active": bool(row.get("is_active", True)),
        "updated_at": row.get("updated_at") or row.get("created_at") or datetime.now(timezone.utc).isoformat(),
        "latest_telemetry": latest_telemetry,
    }


class SupabaseTelemetryStore:
    """Backend-only Supabase PostgREST repository for panels and synthetic telemetry."""

    backend_name = "supabase"

    def __init__(
        self,
        supabase_url: str,
        service_role_key: str,
        client: Optional[httpx.Client] = None,
    ) -> None:
        self.base_url = supabase_url.rstrip("/")
        self.rest_url = f"{self.base_url}/rest/v1"
        self._headers = {
            "apikey": service_role_key,
            "Authorization": f"Bearer {service_role_key}",
            "Content-Type": "application/json",
        }
        self._client = client or httpx.Client(timeout=15.0)

    def _request(
        self,
        method: str,
        path: str,
        *,
        params: Optional[Dict[str, str]] = None,
        json_body: Any = None,
        extra_headers: Optional[Dict[str, str]] = None,
    ) -> httpx.Response:
        headers = dict(self._headers)
        if extra_headers:
            headers.update(extra_headers)
        resp = self._client.request(
            method,
            f"{self.rest_url}/{path.lstrip('/')}",
            params=params,
            json=json_body,
            headers=headers,
        )
        if resp.status_code >= 400:
            raise RuntimeError(f"Supabase {method} {path} failed ({resp.status_code}): {resp.text}")
        return resp

    def health_check(self) -> bool:
        resp = self._request("GET", "panels", params={"select": "id", "limit": "1"})
        return resp.status_code == 200

    def _fetch_panel_rows(self, include_inactive: bool = False) -> List[Dict[str, Any]]:
        params: Dict[str, str] = {"select": "*", "order": "panel_code.asc"}
        if not include_inactive:
            params["is_active"] = "eq.true"
        return self._request("GET", "panels", params=params).json()

    def _get_panel_row(self, panel_identifier: str) -> Optional[Dict[str, Any]]:
        # Support lookup by either panel_code (e.g. PANEL-015) or UUID
        is_uuid = bool(
            re.fullmatch(
                r"[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}",
                panel_identifier,
            )
        )
        col = "id" if is_uuid else "panel_code"
        rows = self._request(
            "GET",
            "panels",
            params={"select": "*", col: f"eq.{panel_identifier}", "limit": "1"},
        ).json()
        return rows[0] if rows else None

    def list_panels(self, include_inactive: bool = False) -> List[Dict[str, Any]]:
        panel_rows = self._fetch_panel_rows(include_inactive=include_inactive)
        if not panel_rows:
            return []

        latest_by_uuid: Dict[str, Dict[str, Any]] = {}
        uuid_to_code = {r["id"]: r["panel_code"] for r in panel_rows}
        # Fetch recent readings in one bounded batch to avoid N+1 requests
        recent_rows = self._request(
            "GET",
            "telemetry_readings",
            params={
                "select": "*",
                "order": "recorded_at.desc",
                "limit": str(max(100, len(panel_rows) * 3)),
            },
        ).json()
        for tr in recent_rows:
            pid = tr["panel_id"]
            if pid in uuid_to_code and pid not in latest_by_uuid:
                latest_by_uuid[pid] = _reading_row_to_api(tr, uuid_to_code[pid])

        return [
            _panel_row_to_api(r, idx, latest_by_uuid.get(r["id"]))
            for idx, r in enumerate(panel_rows)
        ]

    def get_panel(self, panel_id: str) -> Optional[Dict[str, Any]]:
        row = self._get_panel_row(panel_id)
        if not row:
            return None
        return _panel_row_to_api(row, 0, None)

    def create_panel(self, payload: Dict[str, Any]) -> Dict[str, Any]:
        panel_code = str(payload.get("panel_code") or payload.get("panel_id") or "").strip()
        if not panel_code:
            raise ValueError("Either 'panel_code' or 'panel_id' is required.")
        if self._get_panel_row(panel_code):
            raise ValueError(f"Panel '{panel_code}' already exists.")

        base_status = str(payload.get("status", "healthy"))
        rated_power_w = float(payload.get("rated_power_w", 400.0))
        profile = build_panel_profile(panel_code, base_status=base_status, rated_power_w=rated_power_w)

        now_iso = datetime.now(timezone.utc).isoformat()
        rows = self._request(
            "POST",
            "panels",
            json_body={
                "panel_code": panel_code,
                "rated_power_w": rated_power_w,
                "efficiency_factor": float(payload.get("efficiency_factor") or profile.efficiency_factor),
                "thermal_offset_c": float(payload.get("thermal_offset_c") if payload.get("thermal_offset_c") is not None else profile.thermal_offset_c),
                "is_active": bool(payload.get("is_active", True)),
                "updated_at": now_iso,
            },
            extra_headers={"Prefer": "return=representation"},
        ).json()
        return _panel_row_to_api(rows[0], 0, None)

    def update_panel_lifecycle(
        self,
        panel_id: str,
        is_active: Optional[bool] = None,
        status: Optional[str] = None,
        rated_power_w: Optional[float] = None,
    ) -> Optional[Dict[str, Any]]:
        existing = self._get_panel_row(panel_id)
        if not existing:
            return None

        patch_body: Dict[str, Any] = {"updated_at": datetime.now(timezone.utc).isoformat()}
        if is_active is not None:
            patch_body["is_active"] = bool(is_active)
        if rated_power_w is not None:
            patch_body["rated_power_w"] = float(rated_power_w)
        if status is not None:
            profile = build_panel_profile(
                existing["panel_code"],
                base_status=status,
                rated_power_w=float(patch_body.get("rated_power_w", existing["rated_power_w"])),
            )
            patch_body["efficiency_factor"] = profile.efficiency_factor
            patch_body["thermal_offset_c"] = profile.thermal_offset_c

        rows = self._request(
            "PATCH",
            "panels",
            params={"id": f"eq.{existing['id']}"},
            json_body=patch_body,
            extra_headers={"Prefer": "return=representation"},
        ).json()
        return _panel_row_to_api(rows[0], 0, None) if rows else None

    def get_panel_telemetry(self, panel_id: str, limit: int = 24) -> List[Dict[str, Any]]:
        return self.get_panel_telemetry_range(panel_id=panel_id, limit=limit)

    def get_panel_telemetry_range(
        self,
        panel_id: str,
        start: Optional[str] = None,
        end: Optional[str] = None,
        limit: int = 48,
    ) -> List[Dict[str, Any]]:
        panel_row = self._get_panel_row(panel_id)
        if not panel_row:
            return []
        params: List[tuple[str, str]] = [
            ("select", "*"),
            ("panel_id", f"eq.{panel_row['id']}"),
            ("order", "recorded_at.desc"),
            ("limit", str(limit)),
        ]
        if start:
            params.append(("recorded_at", f"gte.{start}"))
        if end:
            params.append(("recorded_at", f"lte.{end}"))

        headers = dict(self._headers)
        resp = self._client.get(
            f"{self.rest_url}/telemetry_readings",
            params=params,
            headers=headers,
        )
        if resp.status_code >= 400:
            raise RuntimeError(f"Supabase telemetry query failed ({resp.status_code}): {resp.text}")
        rows = resp.json()
        rows.reverse()
        return [_reading_row_to_api(r, panel_row["panel_code"]) for r in rows]

    def get_latest_telemetry_all_active(self) -> List[Dict[str, Any]]:
        panels = self.list_panels(include_inactive=False)
        return [p["latest_telemetry"] for p in panels if p.get("latest_telemetry")]

    def get_telemetry_stats(self) -> Dict[str, Any]:
        all_panels = self._request("GET", "panels", params={"select": "id,is_active"}).json()
        active_cnt = sum(1 for p in all_panels if p.get("is_active"))
        latest_rows = self._request(
            "GET",
            "telemetry_readings",
            params={"select": "recorded_at", "order": "recorded_at.desc", "limit": "1"},
        ).json()
        count_resp = self._request(
            "GET",
            "telemetry_readings",
            params={"select": "id", "limit": "1"},
            extra_headers={"Prefer": "count=exact"},
        )
        total_rows = 0
        cr = count_resp.headers.get("content-range", "")
        if "/" in cr:
            try:
                total_rows = int(cr.split("/")[-1])
            except ValueError:
                total_rows = 0

        return {
            "active_panels": active_cnt,
            "total_panels": len(all_panels),
            "total_telemetry_rows": total_rows,
            "latest_timestamp": latest_rows[0]["recorded_at"] if latest_rows else None,
        }

    def run_telemetry_cycle(self, timestamp: Optional[datetime] = None) -> Dict[str, Any]:
        dt = timestamp if timestamp is not None else datetime.now(timezone.utc)
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        else:
            dt = dt.astimezone(timezone.utc)
        cycle_ts = dt.replace(microsecond=0)
        cycle_iso = cycle_ts.isoformat()

        active_rows = self._fetch_panel_rows(include_inactive=False)
        if not active_rows:
            return {
                "timestamp": cycle_iso,
                "active_panels": 0,
                "records_inserted": 0,
                "items": [],
            }

        batch_payload: List[Dict[str, Any]] = []
        api_items: List[Dict[str, Any]] = []
        for row in active_rows:
            code = str(row["panel_code"])
            eff = float(row.get("efficiency_factor", 0.95))
            base_status, _ = _infer_status_from_efficiency(eff)
            generated = simulate_panel_reading(
                panel_id=code,
                timestamp=cycle_ts,
                base_status=base_status,
                rated_power_w=float(row["rated_power_w"]),
                preserve_subhour=True,
            )
            batch_payload.append(
                {
                    "panel_id": row["id"],
                    "recorded_at": generated["timestamp"],
                    "voltage": generated["voltage_v"],
                    "current": generated["current_a"],
                    "power": generated["power_w"],
                    "irradiance": generated["irradiance_wm2"],
                    "panel_temperature": generated["panel_temp_c"],
                    "ambient_temperature": generated["ambient_temp_c"],
                    "humidity": generated["humidity_pct"],
                    "wind_speed": generated["wind_speed_ms"],
                    "is_simulated": True,
                }
            )
            api_items.append(generated)

        inserted_rows = self._request(
            "POST",
            "telemetry_readings",
            params={"on_conflict": "panel_id,recorded_at"},
            json_body=batch_payload,
            extra_headers={"Prefer": "resolution=ignore-duplicates,return=representation"},
        ).json()

        return {
            "timestamp": cycle_iso,
            "active_panels": len(active_rows),
            "records_inserted": len(inserted_rows),
            "items": api_items,
        }

    def simulate_and_store_telemetry_bucket(
        self,
        panel_id: str,
        timestamp: Optional[datetime] = None,
    ) -> Optional[Dict[str, Any]]:
        panel_row = self._get_panel_row(panel_id)
        if not panel_row:
            return None

        bucket = normalize_hour_bucket(timestamp)
        bucket_iso = bucket.isoformat()
        code = str(panel_row["panel_code"])
        eff = float(panel_row.get("efficiency_factor", 0.95))
        base_status, _ = _infer_status_from_efficiency(eff)
        rated_power_w = float(panel_row["rated_power_w"])
        profile = build_panel_profile(code, base_status=base_status, rated_power_w=rated_power_w)

        existing = self._request(
            "GET",
            "telemetry_readings",
            params={
                "select": "*",
                "panel_id": f"eq.{panel_row['id']}",
                "recorded_at": f"eq.{bucket_iso}",
                "limit": "1",
            },
        ).json()
        if existing:
            return {
                "created": False,
                "reading": _reading_row_to_api(existing[0], code),
                "profile": profile.to_dict(),
            }

        generated = simulate_panel_reading(
            panel_id=code,
            timestamp=bucket,
            base_status=base_status,
            rated_power_w=rated_power_w,
        )
        inserted = self._request(
            "POST",
            "telemetry_readings",
            params={"on_conflict": "panel_id,recorded_at"},
            json_body={
                "panel_id": panel_row["id"],
                "recorded_at": generated["timestamp"],
                "voltage": generated["voltage_v"],
                "current": generated["current_a"],
                "power": generated["power_w"],
                "irradiance": generated["irradiance_wm2"],
                "panel_temperature": generated["panel_temp_c"],
                "ambient_temperature": generated["ambient_temp_c"],
                "humidity": generated["humidity_pct"],
                "wind_speed": generated["wind_speed_ms"],
                "is_simulated": True,
            },
            extra_headers={"Prefer": "resolution=ignore-duplicates,return=representation"},
        ).json()

        stored = inserted[0] if inserted else self._request(
            "GET",
            "telemetry_readings",
            params={
                "select": "*",
                "panel_id": f"eq.{panel_row['id']}",
                "recorded_at": f"eq.{bucket_iso}",
                "limit": "1",
            },
        ).json()[0]
        return {
            "created": len(inserted) > 0,
            "reading": _reading_row_to_api(stored, code),
            "profile": profile.to_dict(),
        }

    def purge_expired_telemetry(self, retention_days: int) -> int:
        """Delete telemetry older than `retention_days` (only when retention is explicitly run)."""
        cutoff = (datetime.now(timezone.utc) - timedelta(days=max(1, retention_days))).isoformat()
        resp = self._request(
            "DELETE",
            "telemetry_readings",
            params={"recorded_at": f"lt.{cutoff}"},
            extra_headers={"Prefer": "return=representation"},
        )
        return len(resp.json())

    def migrate_from_sqlite(self, sqlite_db: Any) -> Dict[str, Any]:
        """One-time idempotent migration of panels & historical telemetry from SQLite to Supabase."""
        sqlite_panels = sqlite_db.list_panels(include_inactive=True)
        code_to_uuid: Dict[str, str] = {}
        panels_migrated = 0

        for p in sqlite_panels:
            code = str(p["panel_id"])
            existing = self._get_panel_row(code)
            if existing:
                code_to_uuid[code] = existing["id"]
                continue
            profile = build_panel_profile(
                panel_id=code,
                base_status=str(p["status"]),
                rated_power_w=float(p["rated_power_w"]),
            )
            created = self._request(
                "POST",
                "panels",
                json_body={
                    "panel_code": code,
                    "rated_power_w": float(p["rated_power_w"]),
                    "efficiency_factor": profile.efficiency_factor,
                    "thermal_offset_c": profile.thermal_offset_c,
                    "is_active": bool(p.get("is_active", True)),
                },
                extra_headers={"Prefer": "return=representation"},
            ).json()
            code_to_uuid[code] = created[0]["id"]
            panels_migrated += 1

        readings_migrated = 0
        for code, supa_uuid in code_to_uuid.items():
            rows = sqlite_db.get_panel_telemetry_range(panel_id=code, limit=5000)
            if not rows:
                continue
            # Batch in chunks of 200
            for i in range(0, len(rows), 200):
                chunk = rows[i : i + 200]
                payload = [
                    {
                        "panel_id": supa_uuid,
                        "recorded_at": r["timestamp"],
                        "voltage": float(r["voltage_v"]),
                        "current": float(r["current_a"]),
                        "power": float(r["power_w"]),
                        "irradiance": float(r["irradiance_wm2"]),
                        "panel_temperature": float(r["panel_temp_c"]),
                        "ambient_temperature": float(r["ambient_temp_c"]),
                        "humidity": float(r["humidity_pct"]),
                        "wind_speed": float(r["wind_speed_ms"]),
                        "is_simulated": True,
                    }
                    for r in chunk
                ]
                inserted = self._request(
                    "POST",
                    "telemetry_readings",
                    params={"on_conflict": "panel_id,recorded_at"},
                    json_body=payload,
                    extra_headers={"Prefer": "resolution=ignore-duplicates,return=representation"},
                ).json()
                readings_migrated += len(inserted)

        return {
            "panels_total": len(sqlite_panels),
            "panels_migrated": panels_migrated,
            "readings_migrated": readings_migrated,
            "panel_uuid_mapping": code_to_uuid,
        }
