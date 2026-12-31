"""Tests for startup checkpoint download fallback when .pth files are absent."""

from __future__ import annotations

from pathlib import Path

import httpx
import pytest

from app.services.model_loader import _ensure_checkpoint_file


def test_ensure_checkpoint_file_skips_when_present(tmp_path: Path):
    ckpt = tmp_path / "InceptionV3_best.pth"
    ckpt.write_bytes(b"x" * 2048)
    _ensure_checkpoint_file(ckpt, download_url="https://example.invalid/should-not-fetch")
    assert ckpt.read_bytes() == b"x" * 2048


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


def test_ensure_checkpoint_file_rejects_sha256_mismatch(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    class _MockTransport(httpx.BaseTransport):
        def handle_request(self, request: httpx.Request) -> httpx.Response:
            return httpx.Response(200, content=b"corrupted-bytes" * 200)

    real_client = httpx.Client

    def _patched_client(*args, **kwargs):
        kwargs["transport"] = _MockTransport()
        return real_client(*args, **kwargs)

    monkeypatch.setattr(httpx, "Client", _patched_client)

    ckpt = tmp_path / "checkpoints" / "InceptionV3_best.pth"
    with pytest.raises(ValueError, match="SHA256 mismatch"):
        _ensure_checkpoint_file(
            ckpt,
            download_url="https://example.com/InceptionV3_best.pth",
            expected_sha256="0" * 64,
        )
    assert not ckpt.exists()
    assert not ckpt.with_suffix(".pth.tmp").exists()


def test_sequential_low_memory_dual_inference():
    from PIL import Image
    from app.config import load_settings
    from app.services.inference import run_dual_inference
    from app.services.model_loader import load_model_registry

    s = load_settings()
    s.low_memory_sequential = True
    reg = load_model_registry(s)
    assert reg.all_loaded is True
    assert reg.inception.model is None
    assert reg.incepvit.model is None

    img = Image.new("RGB", (299, 299), color=(40, 80, 140))
    inc_pred, vit_pred, elapsed_ms = run_dual_inference(img, reg, s)
    assert inc_pred.predicted_class in s.class_names
    assert vit_pred.predicted_class in s.class_names
    assert elapsed_ms > 0
    assert reg.inception.model is None
    assert reg.incepvit.model is None
