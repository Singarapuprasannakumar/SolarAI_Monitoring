"""Tests for production and local CORS configuration."""

from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

from app.main import app


VERCEL_ORIGIN = "https://solaraimonitoring.vercel.app"
VERCEL_HYPHEN_ORIGIN = "https://solarai-monitoring.vercel.app"
LOCAL_ORIGIN = "http://localhost:5173"


@pytest.mark.parametrize("origin", [VERCEL_ORIGIN, VERCEL_HYPHEN_ORIGIN, LOCAL_ORIGIN])
def test_cors_preflight_and_get_responses(origin: str):
    with TestClient(app) as client:
        pre = client.options(
            "/api/v1/panels",
            headers={
                "Origin": origin,
                "Access-Control-Request-Method": "GET",
                "Access-Control-Request-Headers": "Content-Type, Authorization",
            },
        )
        assert pre.status_code == 200
        assert pre.headers.get("access-control-allow-origin") == origin
        allow_methods = pre.headers.get("access-control-allow-methods", "")
        for method in ("GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"):
            assert method in allow_methods

        for path in ("/health", "/api/v1/panels", "/api/v1/telemetry/latest"):
            res = client.get(path, headers={"Origin": origin})
            assert res.status_code == 200
            assert res.headers.get("access-control-allow-origin") == origin
