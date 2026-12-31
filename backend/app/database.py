"""SQLite persistent database layer for Impeccable.

Stores: solar_farms, panels, inspections, predictions, telemetry (simulated),
alerts, and maintenance_tasks. Model checkpoints remain outside the database.
"""

from __future__ import annotations

import json
import sqlite3
import uuid
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, Generator, List, Optional

from app.services.panel_intelligence import (
    build_panel_profile,
    generate_simulated_telemetry,
    normalize_hour_bucket,
    simulate_panel_reading,
)
from app.services.recommendations import (
    RECOMMENDATION_DISCLAIMER,
    VALID_ACTION_STATUSES,
    build_disagreement_warning,
    build_recommendations_from_predictions,
    compute_review_status,
    PRIORITY_RANK,
)


class Database:
    def __init__(self, db_path: Path):
        self.db_path = db_path
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        self._init_schema()
        self._seed_demo_farm_if_empty()

    @contextmanager
    def connect(self) -> Generator[sqlite3.Connection, None, None]:
        conn = sqlite3.connect(str(self.db_path), timeout=10.0)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA foreign_keys = ON;")
        conn.execute("PRAGMA busy_timeout = 5000;")
        try:
            yield conn
            conn.commit()
        finally:
            conn.close()

    def _init_schema(self) -> None:
        with self.connect() as conn:
            conn.executescript(
                """
                CREATE TABLE IF NOT EXISTS solar_farms (
                    farm_id TEXT PRIMARY KEY,
                    name TEXT NOT NULL,
                    location TEXT NOT NULL,
                    capacity_kw REAL NOT NULL,
                    created_at TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS panels (
                    panel_id TEXT PRIMARY KEY,
                    farm_id TEXT NOT NULL,
                    row_index INTEGER NOT NULL,
                    col_index INTEGER NOT NULL,
                    rated_power_w REAL NOT NULL,
                    status TEXT NOT NULL DEFAULT 'healthy',
                    health_score REAL NOT NULL DEFAULT 95.0,
                    last_inspection_id TEXT,
                    is_virtual INTEGER NOT NULL DEFAULT 1,
                    is_active INTEGER NOT NULL DEFAULT 1,
                    updated_at TEXT NOT NULL,
                    FOREIGN KEY (farm_id) REFERENCES solar_farms(farm_id)
                );

                CREATE TABLE IF NOT EXISTS inspections (
                    inspection_id TEXT PRIMARY KEY,
                    panel_id TEXT,
                    filename TEXT NOT NULL,
                    image_ref TEXT,
                    gradcam_refs_json TEXT,
                    device TEXT NOT NULL,
                    processing_time_ms REAL NOT NULL,
                    preprocessing_mode TEXT NOT NULL,
                    models_agree INTEGER NOT NULL,
                    recommended_action TEXT NOT NULL,
                    priority TEXT NOT NULL,
                    model_version TEXT NOT NULL,
                    status TEXT NOT NULL DEFAULT 'completed',
                    created_at TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS predictions (
                    prediction_id TEXT PRIMARY KEY,
                    inspection_id TEXT NOT NULL,
                    model_name TEXT NOT NULL,
                    predicted_class TEXT NOT NULL,
                    confidence REAL NOT NULL,
                    confidence_percent REAL NOT NULL,
                    probabilities_json TEXT NOT NULL,
                    model_version TEXT,
                    checkpoint_val_f1 REAL,
                    FOREIGN KEY (inspection_id) REFERENCES inspections(inspection_id) ON DELETE CASCADE
                );

                CREATE TABLE IF NOT EXISTS telemetry (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    panel_id TEXT NOT NULL,
                    timestamp TEXT NOT NULL,
                    voltage_v REAL NOT NULL,
                    current_a REAL NOT NULL,
                    power_w REAL NOT NULL,
                    irradiance_wm2 REAL NOT NULL,
                    panel_temp_c REAL NOT NULL,
                    ambient_temp_c REAL NOT NULL,
                    humidity_pct REAL NOT NULL,
                    wind_speed_ms REAL NOT NULL,
                    is_simulated INTEGER NOT NULL DEFAULT 1,
                    FOREIGN KEY (panel_id) REFERENCES panels(panel_id)
                );

                CREATE TABLE IF NOT EXISTS alerts (
                    alert_id TEXT PRIMARY KEY,
                    panel_id TEXT NOT NULL,
                    inspection_id TEXT,
                    source TEXT NOT NULL,
                    severity TEXT NOT NULL,
                    title TEXT NOT NULL,
                    message TEXT NOT NULL,
                    acknowledged INTEGER NOT NULL DEFAULT 0,
                    created_at TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS maintenance_tasks (
                    task_id TEXT PRIMARY KEY,
                    panel_id TEXT NOT NULL,
                    inspection_id TEXT,
                    title TEXT NOT NULL,
                    description TEXT NOT NULL,
                    recommended_action TEXT,
                    priority TEXT NOT NULL,
                    status TEXT NOT NULL DEFAULT 'open',
                    source TEXT NOT NULL DEFAULT 'manual',
                    assigned_to TEXT,
                    notes TEXT,
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS fault_recommendations (
                    recommendation_id TEXT PRIMARY KEY,
                    inspection_id TEXT NOT NULL,
                    panel_id TEXT,
                    model_name TEXT NOT NULL,
                    predicted_class TEXT NOT NULL,
                    confidence REAL NOT NULL,
                    confidence_percent REAL NOT NULL,
                    fault_finding TEXT NOT NULL,
                    summary TEXT NOT NULL,
                    priority TEXT NOT NULL,
                    review_status TEXT NOT NULL DEFAULT 'Needs review',
                    created_at TEXT NOT NULL,
                    UNIQUE(inspection_id, model_name),
                    FOREIGN KEY (inspection_id) REFERENCES inspections(inspection_id) ON DELETE CASCADE
                );

                CREATE TABLE IF NOT EXISTS recommendation_actions (
                    action_id TEXT PRIMARY KEY,
                    recommendation_id TEXT NOT NULL,
                    action_name TEXT NOT NULL,
                    status TEXT NOT NULL DEFAULT 'Pending',
                    sort_order INTEGER NOT NULL DEFAULT 0,
                    updated_at TEXT NOT NULL,
                    UNIQUE(recommendation_id, action_name),
                    FOREIGN KEY (recommendation_id) REFERENCES fault_recommendations(recommendation_id) ON DELETE CASCADE
                );

                CREATE TABLE IF NOT EXISTS recommendation_history (
                    history_id TEXT PRIMARY KEY,
                    recommendation_id TEXT NOT NULL,
                    action_id TEXT NOT NULL,
                    inspection_id TEXT NOT NULL,
                    panel_id TEXT,
                    fault_finding TEXT NOT NULL,
                    action_name TEXT NOT NULL,
                    previous_status TEXT NOT NULL,
                    new_status TEXT NOT NULL,
                    updated_at TEXT NOT NULL,
                    FOREIGN KEY (recommendation_id) REFERENCES fault_recommendations(recommendation_id) ON DELETE CASCADE
                );

                CREATE UNIQUE INDEX IF NOT EXISTS idx_telemetry_panel_ts
                ON telemetry(panel_id, timestamp);

                CREATE INDEX IF NOT EXISTS idx_telemetry_ts
                ON telemetry(timestamp DESC);
                """
            )
            conn.execute("PRAGMA journal_mode = WAL;")
            cols = {
                row["name"]
                for row in conn.execute("PRAGMA table_info(panels)").fetchall()
            }
            if "is_active" not in cols:
                conn.execute(
                    "ALTER TABLE panels ADD COLUMN is_active INTEGER NOT NULL DEFAULT 1"
                )
            conn.execute(
                "CREATE INDEX IF NOT EXISTS idx_panels_active ON panels(is_active, panel_id)"
            )

    def _seed_demo_farm_if_empty(self) -> None:
        """Seed one virtual solar array (24 panels) with clearly simulated telemetry."""
        with self.connect() as conn:
            count = conn.execute("SELECT COUNT(*) FROM solar_farms").fetchone()[0]
            if count > 0:
                return

            now = datetime.now(timezone.utc).isoformat()
            farm_id = "FARM-001"
            conn.execute(
                """
                INSERT INTO solar_farms (farm_id, name, location, capacity_kw, created_at)
                VALUES (?, ?, ?, ?, ?)
                """,
                (farm_id, "Impeccable Virtual Array A", "Academic Demo Site", 9.6, now),
            )

            # Mostly healthy panels, a few flagged for demo visualization (clearly virtual/simulated)
            preset_statuses = {
                "PANEL-004": ("warning", 79.0),
                "PANEL-011": ("warning", 74.0),
                "PANEL-015": ("critical", 56.0),
                "PANEL-022": ("warning", 82.0),
            }

            idx = 1
            for row in range(4):
                for col in range(6):
                    panel_id = f"PANEL-{idx:03d}"
                    status, health = preset_statuses.get(panel_id, ("healthy", 94.0 + (idx % 5)))
                    conn.execute(
                """
                        INSERT INTO panels
                        (panel_id, farm_id, row_index, col_index, rated_power_w, status, health_score, is_virtual, updated_at)
                        VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?)
                """,
                        (panel_id, farm_id, row, col, 400.0, status, health, now),
                    )
                    for pt in generate_simulated_telemetry(panel_id, status, hours=24):
                        conn.execute(
                """
                            INSERT INTO telemetry
                            (panel_id, timestamp, voltage_v, current_a, power_w, irradiance_wm2,
                             panel_temp_c, ambient_temp_c, humidity_pct, wind_speed_ms, is_simulated)
                            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
                """,
                            (
                                pt["panel_id"],
                                pt["timestamp"],
                                pt["voltage_v"],
                                pt["current_a"],
                                pt["power_w"],
                                pt["irradiance_wm2"],
                                pt["panel_temp_c"],
                                pt["ambient_temp_c"],
                                pt["humidity_pct"],
                                pt["wind_speed_ms"],
                            ),
                        )
                    idx += 1

            # Seed illustrative alerts clearly labeled as simulated
            demo_alerts = [
                (
                    "ALERT-SIM-001",
                    "PANEL-015",
                    "simulated_telemetry",
                    "critical",
                    "Simulated Low Output Alert",
                    "Simulated daytime output ratio dropped below 62%. Perform visual inspection via AI Image Inspection.",
                ),
                (
                    "ALERT-SIM-002",
                    "PANEL-011",
                    "simulated_telemetry",
                    "warning",
                    "Simulated Elevated Temperature",
                    "Simulated panel temperature exceeded baseline range (+5°C above row average).",
                ),
                (
                    "ALERT-SIM-003",
                    "PANEL-004",
                    "simulated_telemetry",
                    "warning",
                    "Simulated Soiling Check",
                    "Routine simulated efficiency drift detected. Consider visual inspection.",
                ),
            ]
            for aid, pid, src, sev, title, msg in demo_alerts:
                conn.execute(
                """
                    INSERT INTO alerts (alert_id, panel_id, source, severity, title, message, created_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?)
                """,
                    (aid, pid, src, sev, title, msg, now),
                )

    def save_inspection(
        self,
        inspection_id: str,
        panel_id: Optional[str],
        filename: str,
        image_ref: Optional[str],
        device: str,
        processing_time_ms: float,
        preprocessing_mode: str,
        inception_pred: Dict[str, Any],
        incepvit_pred: Dict[str, Any],
        recommended_action: str,
        priority: str,
        panel_status: str,
        models_agree: bool,
        model_version: str,
        created_at: str,
    ) -> None:
        with self.connect() as conn:
            conn.execute(
                """
                INSERT INTO inspections
                (inspection_id, panel_id, filename, image_ref, gradcam_refs_json, device,
                 processing_time_ms, preprocessing_mode, models_agree, recommended_action,
                 priority, model_version, status, created_at)
                VALUES (?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, 'completed', ?)
                """,
                (
                    inspection_id,
                    panel_id,
                    filename,
                    image_ref,
                    device,
                    processing_time_ms,
                    preprocessing_mode,
                    1 if models_agree else 0,
                    recommended_action,
                    priority,
                    model_version,
                    created_at,
                ),
            )

            for pred in (inception_pred, incepvit_pred):
                conn.execute(
                """
                    INSERT INTO predictions
                    (prediction_id, inspection_id, model_name, predicted_class, confidence,
                     confidence_percent, probabilities_json, model_version, checkpoint_val_f1)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                    (
                        f"PRED-{uuid.uuid4().hex[:10].upper()}",
                        inspection_id,
                        pred["model_name"],
                        pred["predicted_class"],
                        pred["confidence"],
                        pred["confidence_percent"],
                        json.dumps(pred["probabilities"]),
                        pred.get("model_version"),
                        pred.get("checkpoint_val_f1"),
                    ),
                )

            if panel_id:
                existing = conn.execute(
                    "SELECT panel_id FROM panels WHERE panel_id = ?", (panel_id,)
                ).fetchone()
                if existing:
                    health_map = {"healthy": 96.0, "warning": 76.0, "critical": 52.0}
                    conn.execute(
                """
                        UPDATE panels
                        SET status = ?, health_score = ?, last_inspection_id = ?, updated_at = ?
                        WHERE panel_id = ?
                """,
                        (panel_status, health_map.get(panel_status, 80.0), inspection_id, created_at, panel_id),
                    )
                if priority in {"high", "critical"}:
                    conn.execute(
                """
                        INSERT INTO alerts
                        (alert_id, panel_id, inspection_id, source, severity, title, message, created_at)
                        VALUES (?, ?, ?, 'ai_inspection', ?, ?, ?, ?)
                """,
                        (
                            f"ALERT-{uuid.uuid4().hex[:8].upper()}",
                            panel_id,
                            inspection_id,
                            "critical" if priority == "critical" else "warning",
                            f"AI Inspection Flag: {incepvit_pred['predicted_class']}",
                            recommended_action,
                            created_at,
                        ),
                    )

    def attach_gradcam_refs(self, inspection_id: str, gradcam_refs: Dict[str, Dict[str, str]]) -> None:
        with self.connect() as conn:
            conn.execute(
                "UPDATE inspections SET gradcam_refs_json = ? WHERE inspection_id = ?",
                (json.dumps(gradcam_refs), inspection_id),
            )

    def _hydrate_inspection(self, conn: sqlite3.Connection, row: sqlite3.Row) -> Dict[str, Any]:
        preds = conn.execute(
            "SELECT * FROM predictions WHERE inspection_id = ?", (row["inspection_id"],)
        ).fetchall()
        pred_map: Dict[str, Dict[str, Any]] = {}
        for p in preds:
            pred_map[p["model_name"]] = {
                "model_name": p["model_name"],
                "predicted_class": p["predicted_class"],
                "confidence": p["confidence"],
                "confidence_percent": p["confidence_percent"],
                "probabilities": json.loads(p["probabilities_json"]),
                "model_version": p["model_version"],
                "checkpoint_val_f1": p["checkpoint_val_f1"],
            }

        gradcam_urls = (
            json.loads(row["gradcam_refs_json"]) if row["gradcam_refs_json"] else None
        )
        return {
            "inspection_id": row["inspection_id"],
            "panel_id": row["panel_id"],
            "filename": row["filename"],
            "timestamp": row["created_at"],
            "status": row["status"],
            "device": row["device"],
            "processing_time_ms": row["processing_time_ms"],
            "models_agree": bool(row["models_agree"]),
            "image_url": row["image_ref"],
            "gradcam_urls": gradcam_urls,
            "recommended_action": row["recommended_action"],
            "priority": row["priority"],
            "model_version": row["model_version"],
            "inception_v3": pred_map.get("InceptionV3"),
            "incep_vit": pred_map.get("IncepViT"),
        }

    def list_inspections(self, limit: int = 50, panel_id: Optional[str] = None) -> List[Dict[str, Any]]:
        with self.connect() as conn:
            if panel_id:
                rows = conn.execute(
                    "SELECT * FROM inspections WHERE panel_id = ? ORDER BY created_at DESC LIMIT ?",
                    (panel_id, limit),
                ).fetchall()
            else:
                rows = conn.execute(
                    "SELECT * FROM inspections ORDER BY created_at DESC LIMIT ?",
                    (limit,),
                ).fetchall()
            return [self._hydrate_inspection(conn, r) for r in rows]

    def get_inspection(self, inspection_id: str) -> Optional[Dict[str, Any]]:
        with self.connect() as conn:
            row = conn.execute(
                "SELECT * FROM inspections WHERE inspection_id = ?", (inspection_id,)
            ).fetchone()
            return self._hydrate_inspection(conn, row) if row else None

    def list_farms(self) -> List[Dict[str, Any]]:
        with self.connect() as conn:
            rows = conn.execute("SELECT * FROM solar_farms ORDER BY farm_id").fetchall()
            return [dict(r) for r in rows]

    def list_panels(self, include_inactive: bool = False) -> List[Dict[str, Any]]:
        with self.connect() as conn:
            sql = (
                "SELECT * FROM panels ORDER BY panel_id"
                if include_inactive
                else "SELECT * FROM panels WHERE is_active = 1 ORDER BY panel_id"
            )
            rows = conn.execute(sql).fetchall()
            result = []
            for r in rows:
                d = dict(r)
                d["is_virtual"] = bool(d["is_virtual"])
                d["is_active"] = bool(d.get("is_active", 1))
                latest_tel = conn.execute(
                    "SELECT * FROM telemetry WHERE panel_id = ? ORDER BY timestamp DESC LIMIT 1",
                    (d["panel_id"],),
                ).fetchone()
                d["latest_telemetry"] = dict(latest_tel) if latest_tel else None
                if d["latest_telemetry"]:
                    d["latest_telemetry"]["is_simulated"] = bool(d["latest_telemetry"]["is_simulated"])
                result.append(d)
            return result

    def get_panel(self, panel_id: str) -> Optional[Dict[str, Any]]:
        with self.connect() as conn:
            row = conn.execute("SELECT * FROM panels WHERE panel_id = ?", (panel_id,)).fetchone()
            if not row:
                return None
            d = dict(row)
            d["is_virtual"] = bool(d["is_virtual"])
            d["is_active"] = bool(d.get("is_active", 1))
            return d

    def create_panel(self, payload: Dict[str, Any]) -> Dict[str, Any]:
        """Create a new active virtual panel (rejects duplicate panel_id)."""
        now_iso = datetime.now(timezone.utc).isoformat()
        with self.connect() as conn:
            existing = conn.execute(
                "SELECT panel_id FROM panels WHERE panel_id = ?",
                (payload["panel_id"],),
            ).fetchone()
            if existing:
                raise ValueError(f"Panel '{payload['panel_id']}' already exists.")

            farm_id = payload.get("farm_id")
            if not farm_id:
                first_farm = conn.execute("SELECT farm_id FROM solar_farms ORDER BY farm_id LIMIT 1").fetchone()
                farm_id = first_farm["farm_id"] if first_farm else "FARM-001"
            farm = conn.execute(
                "SELECT farm_id FROM solar_farms WHERE farm_id = ?", (farm_id,)
            ).fetchone()
            if not farm:
                raise ValueError(f"Solar farm '{farm_id}' not found.")

            count_row = conn.execute("SELECT COUNT(*) AS cnt FROM panels").fetchone()
            idx = int(count_row["cnt"]) if count_row else 0
            row_index = payload.get("row_index") if payload.get("row_index") is not None else idx // 6
            col_index = payload.get("col_index") if payload.get("col_index") is not None else idx % 6

            conn.execute(
                """
                INSERT INTO panels
                (panel_id, farm_id, row_index, col_index, rated_power_w, status,
                 health_score, is_virtual, is_active, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
                """,
                (
                    payload["panel_id"],
                    farm_id,
                    int(row_index),
                    int(col_index),
                    float(payload.get("rated_power_w", 400.0)),
                    payload.get("status", "healthy"),
                    float(payload.get("health_score", 95.0)),
                    1 if payload.get("is_active", True) else 0,
                    now_iso,
                ),
            )
            row = conn.execute(
                "SELECT * FROM panels WHERE panel_id = ?", (payload["panel_id"],)
            ).fetchone()
            d = dict(row)
            d["is_virtual"] = bool(d["is_virtual"])
            d["is_active"] = bool(d["is_active"])
            d["latest_telemetry"] = None
            return d

    def update_panel_lifecycle(
        self,
        panel_id: str,
        is_active: Optional[bool] = None,
        status: Optional[str] = None,
        rated_power_w: Optional[float] = None,
    ) -> Optional[Dict[str, Any]]:
        """Update panel active flag, status, or rated power without deleting telemetry."""
        with self.connect() as conn:
            row = conn.execute("SELECT * FROM panels WHERE panel_id = ?", (panel_id,)).fetchone()
            if not row:
                return None
            sets = ["updated_at = ?"]
            params: List[Any] = [datetime.now(timezone.utc).isoformat()]
            if is_active is not None:
                sets.append("is_active = ?")
                params.append(1 if is_active else 0)
            if status is not None:
                sets.append("status = ?")
                params.append(status)
            if rated_power_w is not None:
                sets.append("rated_power_w = ?")
                params.append(float(rated_power_w))
            params.append(panel_id)
            conn.execute(f"UPDATE panels SET {', '.join(sets)} WHERE panel_id = ?", params)
            updated = conn.execute("SELECT * FROM panels WHERE panel_id = ?", (panel_id,)).fetchone()
            d = dict(updated)
            d["is_virtual"] = bool(d["is_virtual"])
            d["is_active"] = bool(d["is_active"])
            return d

    def get_latest_telemetry_all_active(self) -> List[Dict[str, Any]]:
        """Return the latest stored telemetry record for every currently active panel."""
        with self.connect() as conn:
            rows = conn.execute(
                """
                SELECT t.*
                FROM telemetry t
                INNER JOIN (
                    SELECT t2.panel_id, MAX(t2.timestamp) AS max_ts
                    FROM telemetry t2
                    INNER JOIN panels p ON p.panel_id = t2.panel_id
                    WHERE p.is_active = 1
                    GROUP BY t2.panel_id
                ) latest
                ON t.panel_id = latest.panel_id AND t.timestamp = latest.max_ts
                ORDER BY t.panel_id
                """
            ).fetchall()
            items = []
            for r in rows:
                d = dict(r)
                d["is_simulated"] = bool(d["is_simulated"])
                items.append(d)
            return items

    def get_telemetry_stats(self) -> Dict[str, Any]:
        with self.connect() as conn:
            active_cnt = conn.execute(
                "SELECT COUNT(*) AS cnt FROM panels WHERE is_active = 1"
            ).fetchone()["cnt"]
            total_cnt = conn.execute("SELECT COUNT(*) AS cnt FROM panels").fetchone()["cnt"]
            tel_cnt = conn.execute("SELECT COUNT(*) AS cnt FROM telemetry").fetchone()["cnt"]
            latest_row = conn.execute(
                "SELECT MAX(timestamp) AS latest_ts FROM telemetry"
            ).fetchone()
            return {
                "active_panels": int(active_cnt),
                "total_panels": int(total_cnt),
                "total_telemetry_rows": int(tel_cnt),
                "latest_timestamp": latest_row["latest_ts"] if latest_row else None,
            }

    def run_telemetry_cycle(self, timestamp: Optional[datetime] = None) -> Dict[str, Any]:
        """Generate and persist one coherent reading for every currently active panel."""
        dt = timestamp if timestamp is not None else datetime.now(timezone.utc)
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        else:
            dt = dt.astimezone(timezone.utc)
        cycle_ts = dt.replace(microsecond=0)
        cycle_iso = cycle_ts.isoformat()

        with self.connect() as conn:
            active_panels = conn.execute(
                "SELECT * FROM panels WHERE is_active = 1 ORDER BY panel_id"
            ).fetchall()

            inserted = 0
            readings: List[Dict[str, Any]] = []
            for panel_row in active_panels:
                pid = str(panel_row["panel_id"])
                generated = simulate_panel_reading(
                    panel_id=pid,
                    timestamp=cycle_ts,
                    base_status=str(panel_row["status"]),
                    rated_power_w=float(panel_row["rated_power_w"]),
                    preserve_subhour=True,
                )
                cur = conn.execute(
                    """
                    INSERT OR IGNORE INTO telemetry
                    (panel_id, timestamp, voltage_v, current_a, power_w, irradiance_wm2,
                     panel_temp_c, ambient_temp_c, humidity_pct, wind_speed_ms, is_simulated)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
                    """,
                    (
                        generated["panel_id"],
                        generated["timestamp"],
                        generated["voltage_v"],
                        generated["current_a"],
                        generated["power_w"],
                        generated["irradiance_wm2"],
                        generated["panel_temp_c"],
                        generated["ambient_temp_c"],
                        generated["humidity_pct"],
                        generated["wind_speed_ms"],
                    ),
                )
                if cur.rowcount > 0:
                    inserted += cur.rowcount
                readings.append(generated)

            return {
                "timestamp": cycle_iso,
                "active_panels": len(active_panels),
                "records_inserted": inserted,
                "items": readings,
            }

    def get_panel_telemetry(self, panel_id: str, limit: int = 24) -> List[Dict[str, Any]]:
        with self.connect() as conn:
            rows = conn.execute(
                """
                SELECT * FROM (
                    SELECT * FROM telemetry WHERE panel_id = ? ORDER BY timestamp DESC LIMIT ?
                ) ORDER BY timestamp ASC
                """,
                (panel_id, limit),
            ).fetchall()
            items = []
            for r in rows:
                d = dict(r)
                d["is_simulated"] = bool(d["is_simulated"])
                items.append(d)
            return items

    def get_panel_telemetry_range(
        self,
        panel_id: str,
        start: Optional[str] = None,
        end: Optional[str] = None,
        limit: int = 48,
    ) -> List[Dict[str, Any]]:
        clauses = ["panel_id = ?"]
        params: List[Any] = [panel_id]
        if start:
            clauses.append("timestamp >= ?")
            params.append(start)
        if end:
            clauses.append("timestamp <= ?")
            params.append(end)
        where = " AND ".join(clauses)
        params.append(limit)
        with self.connect() as conn:
            rows = conn.execute(
                f"""
                SELECT * FROM (
                    SELECT * FROM telemetry WHERE {where} ORDER BY timestamp DESC LIMIT ?
                ) ORDER BY timestamp ASC
                """,
                params,
            ).fetchall()
            items = []
            for r in rows:
                d = dict(r)
                d["is_simulated"] = bool(d["is_simulated"])
                items.append(d)
            return items

    def simulate_and_store_telemetry_bucket(
        self,
        panel_id: str,
        timestamp: Optional[datetime] = None,
    ) -> Optional[Dict[str, Any]]:
        """Generate one deterministic hourly reading and store it without duplicates."""
        with self.connect() as conn:
            panel_row = conn.execute(
                "SELECT * FROM panels WHERE panel_id = ?", (panel_id,)
            ).fetchone()
            if not panel_row:
                return None

            bucket = normalize_hour_bucket(timestamp)
            bucket_iso = bucket.isoformat()
            base_status = str(panel_row["status"])
            rated_power_w = float(panel_row["rated_power_w"])
            profile = build_panel_profile(
                panel_id=panel_id,
                base_status=base_status,
                rated_power_w=rated_power_w,
            )

            existing = conn.execute(
                "SELECT * FROM telemetry WHERE panel_id = ? AND timestamp = ?",
                (panel_id, bucket_iso),
            ).fetchone()
            if existing:
                rec = dict(existing)
                rec["is_simulated"] = bool(rec["is_simulated"])
                return {
                    "created": False,
                    "reading": rec,
                    "profile": profile.to_dict(),
                }

            generated = simulate_panel_reading(
                panel_id=panel_id,
                timestamp=bucket,
                base_status=base_status,
                rated_power_w=rated_power_w,
            )
            cur = conn.execute(
                """
                INSERT OR IGNORE INTO telemetry
                (panel_id, timestamp, voltage_v, current_a, power_w, irradiance_wm2,
                 panel_temp_c, ambient_temp_c, humidity_pct, wind_speed_ms, is_simulated)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
                """,
                (
                    generated["panel_id"],
                    generated["timestamp"],
                    generated["voltage_v"],
                    generated["current_a"],
                    generated["power_w"],
                    generated["irradiance_wm2"],
                    generated["panel_temp_c"],
                    generated["ambient_temp_c"],
                    generated["humidity_pct"],
                    generated["wind_speed_ms"],
                ),
            )
            stored = conn.execute(
                "SELECT * FROM telemetry WHERE panel_id = ? AND timestamp = ?",
                (panel_id, bucket_iso),
            ).fetchone()
            rec = dict(stored)
            rec["is_simulated"] = bool(rec["is_simulated"])
            return {
                "created": cur.rowcount > 0,
                "reading": rec,
                "profile": profile.to_dict(),
            }

    def list_alerts(self, only_open: bool = False) -> List[Dict[str, Any]]:
        with self.connect() as conn:
            sql = "SELECT * FROM alerts"
            if only_open:
                sql += " WHERE acknowledged = 0"
            sql += " ORDER BY created_at DESC"
            rows = conn.execute(sql).fetchall()
            out = []
            for r in rows:
                d = dict(r)
                d["acknowledged"] = bool(d["acknowledged"])
                out.append(d)
            return out

    def acknowledge_alert(self, alert_id: str) -> bool:
        with self.connect() as conn:
            cur = conn.execute(
                "UPDATE alerts SET acknowledged = 1 WHERE alert_id = ?", (alert_id,)
            )
            return cur.rowcount > 0

    def create_maintenance_task(self, payload: Dict[str, Any]) -> Dict[str, Any]:
        now = datetime.now(timezone.utc).isoformat()
        task_id = f"WO-{uuid.uuid4().hex[:8].upper()}"
        with self.connect() as conn:
            conn.execute(
                """
                INSERT INTO maintenance_tasks
                (task_id, panel_id, inspection_id, title, description, recommended_action,
                 priority, status, source, assigned_to, notes, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, 'open', ?, ?, NULL, ?, ?)
                """,
                (
                    task_id,
                    payload["panel_id"],
                    payload.get("inspection_id"),
                    payload["title"],
                    payload.get("description", ""),
                    payload.get("recommended_action"),
                    payload.get("priority", "medium"),
                    payload.get("source", "manual"),
                    payload.get("assigned_to", "Maintenance Team A"),
                    now,
                    now,
                ),
            )
            row = conn.execute(
                "SELECT * FROM maintenance_tasks WHERE task_id = ?", (task_id,)
            ).fetchone()
            return dict(row)

    def list_maintenance_tasks(self, panel_id: Optional[str] = None) -> List[Dict[str, Any]]:
        with self.connect() as conn:
            if panel_id:
                rows = conn.execute(
                    "SELECT * FROM maintenance_tasks WHERE panel_id = ? ORDER BY created_at DESC",
                    (panel_id,),
                ).fetchall()
            else:
                rows = conn.execute(
                    "SELECT * FROM maintenance_tasks ORDER BY created_at DESC"
                ).fetchall()
            return [dict(r) for r in rows]

    def update_maintenance_task(self, task_id: str, updates: Dict[str, Any]) -> Optional[Dict[str, Any]]:
        allowed = {"status", "priority", "assigned_to", "notes"}
        fields = {k: v for k, v in updates.items() if k in allowed and v is not None}
        if not fields:
            with self.connect() as conn:
                row = conn.execute(
                    "SELECT * FROM maintenance_tasks WHERE task_id = ?", (task_id,)
                ).fetchone()
                return dict(row) if row else None

        fields["updated_at"] = datetime.now(timezone.utc).isoformat()
        set_clause = ", ".join(f"{k} = ?" for k in fields)
        values = list(fields.values()) + [task_id]
        with self.connect() as conn:
            cur = conn.execute(
                f"UPDATE maintenance_tasks SET {set_clause} WHERE task_id = ?",
                values,
            )
            if cur.rowcount == 0:
                return None
            row = conn.execute(
                "SELECT * FROM maintenance_tasks WHERE task_id = ?", (task_id,)
            ).fetchone()
            return dict(row)

    # ------------------------------------------------------------------
    # AI Fault Recommendations & Resolution History
    # ------------------------------------------------------------------

    def _hydrate_recommendation(
        self, conn: sqlite3.Connection, row: sqlite3.Row
    ) -> Dict[str, Any]:
        action_rows = conn.execute(
            """
            SELECT action_id, recommendation_id, action_name, status, sort_order, updated_at
            FROM recommendation_actions
            WHERE recommendation_id = ?
            ORDER BY sort_order ASC, action_id ASC
            """,
            (row["recommendation_id"],),
        ).fetchall()
        actions = [dict(a) for a in action_rows]
        return {
            "recommendation_id": row["recommendation_id"],
            "inspection_id": row["inspection_id"],
            "panel_id": row["panel_id"],
            "model_name": row["model_name"],
            "predicted_class": row["predicted_class"],
            "confidence": row["confidence"],
            "confidence_percent": row["confidence_percent"],
            "fault_finding": row["fault_finding"],
            "summary": row["summary"],
            "priority": row["priority"],
            "review_status": row["review_status"],
            "created_at": row["created_at"],
            "actions": actions,
        }

    def get_or_create_recommendations(
        self, inspection_id: str
    ) -> Optional[Dict[str, Any]]:
        """Idempotently build and persist fault recommendations from actual inspection predictions."""
        with self.connect() as conn:
            insp_row = conn.execute(
                "SELECT * FROM inspections WHERE inspection_id = ?", (inspection_id,)
            ).fetchone()
            if not insp_row:
                return None

            insp = self._hydrate_inspection(conn, insp_row)
            inc_pred = insp.get("inception_v3")
            vit_pred = insp.get("incep_vit")
            if not inc_pred or not vit_pred:
                return None

            existing_rows = conn.execute(
                "SELECT * FROM fault_recommendations WHERE inspection_id = ?",
                (inspection_id,),
            ).fetchall()

            if not existing_rows:
                drafts, _agree, _warning = build_recommendations_from_predictions(
                    inc_pred, vit_pred
                )
                now = datetime.now(timezone.utc).isoformat()
                for draft in drafts:
                    rec_id = f"REC-{uuid.uuid4().hex[:8].upper()}"
                    conn.execute(
                """
                        INSERT OR IGNORE INTO fault_recommendations
                        (recommendation_id, inspection_id, panel_id, model_name,
                         predicted_class, confidence, confidence_percent, fault_finding,
                         summary, priority, review_status, created_at)
                        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                        (
                            rec_id,
                            inspection_id,
                            insp["panel_id"],
                            draft["model_name"],
                            draft["predicted_class"],
                            draft["confidence"],
                            draft["confidence_percent"],
                            draft["fault_finding"],
                            draft["summary"],
                            draft["priority"],
                            draft["review_status"],
                            now,
                        ),
                    )
                    stored = conn.execute(
                """
                        SELECT recommendation_id FROM fault_recommendations
                        WHERE inspection_id = ? AND model_name = ?
                """,
                        (inspection_id, draft["model_name"]),
                    ).fetchone()
                    actual_rec_id = stored["recommendation_id"]
                    for idx, action_name in enumerate(draft["actions"]):
                        conn.execute(
                """
                            INSERT OR IGNORE INTO recommendation_actions
                            (action_id, recommendation_id, action_name, status, sort_order, updated_at)
                            VALUES (?, ?, ?, 'Pending', ?, ?)
                """,
                            (
                                f"ACT-{uuid.uuid4().hex[:8].upper()}",
                                actual_rec_id,
                                action_name,
                                idx,
                                now,
                            ),
                        )

                existing_rows = conn.execute(
                    "SELECT * FROM fault_recommendations WHERE inspection_id = ?",
                    (inspection_id,),
                ).fetchall()

            recs = [self._hydrate_recommendation(conn, r) for r in existing_rows]
            recs.sort(
                key=lambda r: (
                    PRIORITY_RANK.get(r["priority"], 0),
                    1 if r["model_name"] == "IncepViT" else 0,
                ),
                reverse=True,
            )

            history_rows = conn.execute(
                """
                SELECT history_id, recommendation_id, action_id, inspection_id, panel_id,
                       fault_finding, action_name, previous_status, new_status, updated_at
                FROM recommendation_history
                WHERE inspection_id = ?
                ORDER BY updated_at DESC, rowid DESC
                """,
                (inspection_id,),
            ).fetchall()

            models_agree = inc_pred["predicted_class"] == vit_pred["predicted_class"]
            disagreement_warning = build_disagreement_warning(
                inc_pred["predicted_class"],
                vit_pred["predicted_class"],
                inc_pred["confidence_percent"],
                vit_pred["confidence_percent"],
            )

            return {
                "inspection_id": inspection_id,
                "panel_id": insp["panel_id"],
                "models_agree": models_agree,
                "disagreement_warning": disagreement_warning,
                "recommendations": recs,
                "history": [dict(h) for h in history_rows],
                "disclaimer": RECOMMENDATION_DISCLAIMER,
            }

    def update_recommendation_action_status(
        self,
        recommendation_id: str,
        action_id: str,
        new_status: str,
    ) -> Optional[Dict[str, Any]]:
        """Persist a manual status update and append a Resolution History event."""
        if new_status not in VALID_ACTION_STATUSES:
            raise ValueError(
                f"Invalid status '{new_status}'. Allowed: {list(VALID_ACTION_STATUSES)}"
            )

        with self.connect() as conn:
            rec_row = conn.execute(
                "SELECT * FROM fault_recommendations WHERE recommendation_id = ?",
                (recommendation_id,),
            ).fetchone()
            if not rec_row:
                return None

            action_row = conn.execute(
                """
                SELECT * FROM recommendation_actions
                WHERE action_id = ? AND recommendation_id = ?
                """,
                (action_id, recommendation_id),
            ).fetchone()
            if not action_row:
                return None

            previous_status = str(action_row["status"])
            now = datetime.now(timezone.utc).isoformat()
            history_entry: Optional[Dict[str, Any]] = None

            if previous_status != new_status:
                conn.execute(
                """
                    UPDATE recommendation_actions
                    SET status = ?, updated_at = ?
                    WHERE action_id = ?
                """,
                    (new_status, now, action_id),
                )

                all_statuses = [
                    r["status"]
                    for r in conn.execute(
                        "SELECT status FROM recommendation_actions WHERE recommendation_id = ?",
                        (recommendation_id,),
                    ).fetchall()
                ]
                new_review_status = compute_review_status(rec_row["priority"], all_statuses)
                conn.execute(
                    "UPDATE fault_recommendations SET review_status = ? WHERE recommendation_id = ?",
                    (new_review_status, recommendation_id),
                )

                history_id = f"HIST-{uuid.uuid4().hex[:8].upper()}"
                conn.execute(
                """
                    INSERT INTO recommendation_history
                    (history_id, recommendation_id, action_id, inspection_id, panel_id,
                     fault_finding, action_name, previous_status, new_status, updated_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                    (
                        history_id,
                        recommendation_id,
                        action_id,
                        rec_row["inspection_id"],
                        rec_row["panel_id"],
                        rec_row["fault_finding"],
                        action_row["action_name"],
                        previous_status,
                        new_status,
                        now,
                    ),
                )
                history_row = conn.execute(
                    "SELECT * FROM recommendation_history WHERE history_id = ?",
                    (history_id,),
                ).fetchone()
                history_entry = dict(history_row)

            refreshed_rec = conn.execute(
                "SELECT * FROM fault_recommendations WHERE recommendation_id = ?",
                (recommendation_id,),
            ).fetchone()
            hydrated_rec = self._hydrate_recommendation(conn, refreshed_rec)
            hydrated_action = next(
                (a for a in hydrated_rec["actions"] if a["action_id"] == action_id),
                dict(action_row),
            )

            history_rows = conn.execute(
                """
                SELECT history_id, recommendation_id, action_id, inspection_id, panel_id,
                       fault_finding, action_name, previous_status, new_status, updated_at
                FROM recommendation_history
                WHERE inspection_id = ?
                ORDER BY updated_at DESC, rowid DESC
                """,
                (rec_row["inspection_id"],),
            ).fetchall()

            return {
                "recommendation": hydrated_rec,
                "action": hydrated_action,
                "history_entry": history_entry,
                "history": [dict(h) for h in history_rows],
            }

    def list_recommendation_history(
        self,
        inspection_id: Optional[str] = None,
        panel_id: Optional[str] = None,
        recommendation_id: Optional[str] = None,
        limit: int = 100,
    ) -> List[Dict[str, Any]]:
        clauses: List[str] = []
        params: List[Any] = []
        if inspection_id:
            clauses.append("inspection_id = ?")
            params.append(inspection_id)
        if panel_id:
            clauses.append("panel_id = ?")
            params.append(panel_id)
        if recommendation_id:
            clauses.append("recommendation_id = ?")
            params.append(recommendation_id)

        where = (" WHERE " + " AND ".join(clauses)) if clauses else ""
        sql = f"""
            SELECT history_id, recommendation_id, action_id, inspection_id, panel_id,
                   fault_finding, action_name, previous_status, new_status, updated_at
            FROM recommendation_history
            {where}
            ORDER BY updated_at DESC, rowid DESC
            LIMIT ?
        """
        params.append(limit)
        with self.connect() as conn:
            rows = conn.execute(sql, params).fetchall()
            return [dict(r) for r in rows]
