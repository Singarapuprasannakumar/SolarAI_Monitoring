"""Tests for startup checkpoint download fallback when .pth files are absent."""

from __future__ import annotations

from pathlib import Path

import httpx
import pytest

from app.services.model_loader import _ensure_checkpoint_file


def test_ensure_checkpoint_file_skips_when_present(tmp_path: Path):
    ckpt = tmp_path / "InceptionV3_best.pth"
    ckpt.write_bytes(b"existing-weights")
    _ensure_checkpoint_file(ckpt, download_url="https://example.invalid/should-not-fetch")
    assert ckpt.read_bytes() == b"existing-weights"


def test_ensure_checkpoint_file_downloads_atomically(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    payload = b"mock-pytorch-checkpoint-bytes"

    class _MockTransport(httpx.BaseTransport):
        def handle_request(self, request: httpx.Request) -> httpx.Response:
            return httpx.Response(200, content=payload)

    real_client = httpx.Client

    def _patched_client(*args, **kwargs):
        kwargs["transport"] = _MockTransport()
        return real_client(*args, **kwargs)

    monkeypatch.setattr(httpx, "Client", _patched_client)

    ckpt = tmp_path / "checkpoints" / "IncepViT_best.pth"
    _ensure_checkpoint_file(ckpt, download_url="https://example.com/IncepViT_best.pth")
    assert ckpt.exists()
    assert ckpt.read_bytes() == payload
    assert not ckpt.with_suffix(".pth.tmp").exists()
