"""One-time migration script: SQLite panels & historical telemetry -> Supabase PostgreSQL."""

from __future__ import annotations

import json
import sys
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parent.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.config import load_settings
from app.database import Database
from app.services.supabase_telemetry import SupabaseTelemetryStore


def main() -> int:
    settings = load_settings()
    if not settings.supabase_configured:
        print(
            "ERROR: SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be configured "
            "in backend/.env or environment variables before running migration.",
            file=sys.stderr,
        )
        return 1

    sqlite_db = Database(settings.database_path)
    store = SupabaseTelemetryStore(
        supabase_url=settings.supabase_url,
        service_role_key=settings.supabase_service_role_key,
    )
    if not store.health_check():
        print("ERROR: Could not connect to Supabase REST API.", file=sys.stderr)
        return 1

    summary = store.migrate_from_sqlite(sqlite_db)
    print(json.dumps(summary, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
