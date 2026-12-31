"""Reliable checkpoint loading and model registry for FastAPI lifespan startup."""

from __future__ import annotations

from contextlib import contextmanager
from dataclasses import dataclass, field
import gc
import hashlib
import logging
from pathlib import Path
from typing import Any, Dict, Generator, Optional

import httpx
import torch
import torch.nn as nn
from torchvision import models

from app.config import Settings
from app.models import IncepViT

logger = logging.getLogger("impeccable.model_loader")


def _sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest().lower()


def _ensure_checkpoint_file(
    path: Path,
    download_url: Optional[str],
    expected_sha256: Optional[str] = None,
) -> None:
    """Download checkpoint atomically if missing on disk and verify SHA256 integrity."""
    if path.exists() and path.stat().st_size > 1024:
        logger.info("Checkpoint present at %s (%d bytes).", path, path.stat().st_size)
        return
    if not download_url:
        logger.warning("Checkpoint missing at %s and no download URL configured.", path)
        return
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp_path = path.with_suffix(".pth.tmp")
    logger.info("Downloading checkpoint %s from %s...", path.name, download_url)
    try:
        with httpx.Client(timeout=180.0, follow_redirects=True) as client:
            with client.stream("GET", download_url) as resp:
                resp.raise_for_status()
                with tmp_path.open("wb") as f:
                    for chunk in resp.iter_bytes(chunk_size=1024 * 1024):
                        if chunk:
                            f.write(chunk)
        if tmp_path.stat().st_size <= 0:
            raise ValueError(f"Downloaded checkpoint from {download_url} is empty.")
        if expected_sha256:
            actual = _sha256_file(tmp_path)
            if actual != expected_sha256.lower():
                raise ValueError(
                    f"SHA256 mismatch for {path.name}: expected {expected_sha256}, got {actual}"
                )
            logger.info("Verified SHA256 for %s: %s", path.name, actual)
        tmp_path.replace(path)
        logger.info("Downloaded checkpoint %s (%d bytes).", path.name, path.stat().st_size)
    except Exception:
        if tmp_path.exists():
            tmp_path.unlink(missing_ok=True)
        raise


@dataclass
class LoadedModelEntry:
    name: str
    model: Optional[nn.Module] = None
    loaded: bool = False
    checkpoint_path: str = ""
    checkpoint_size_bytes: int = 0
    architecture: Optional[str] = None
    stage: Optional[str] = None
    best_val_f1: Optional[float] = None
    class_names: Optional[list[str]] = None
    image_size: Optional[int] = None
    state_dict_keys: Optional[int] = None
    target_gradcam_layer: Optional[str] = None
    error: Optional[str] = None


@dataclass
class ModelRegistry:
    device: torch.device = field(default_factory=lambda: torch.device("cpu"))
    cuda_available: bool = False
    inception: LoadedModelEntry = field(
        default_factory=lambda: LoadedModelEntry(name="InceptionV3")
    )
    incepvit: LoadedModelEntry = field(
        default_factory=lambda: LoadedModelEntry(name="IncepViT")
    )

    @property
    def all_loaded(self) -> bool:
        return self.inception.loaded and self.incepvit.loaded


def _build_inception_v3(num_classes: int) -> nn.Module:
    # Weights=None guarantees no downloads during inference.
    # AuxLogits is removed to match the verified checkpoint state_dict (566 keys).
    model = models.inception_v3(weights=None, aux_logits=True, init_weights=False)
    model.AuxLogits = None
    model.aux_logits = False
    model.fc = nn.Linear(model.fc.in_features, num_classes)
    return model


def _build_incep_vit(num_classes: int) -> nn.Module:
    # Verified against IncepViT_best.pth (621 keys, strict=True match).
    return IncepViT(
        num_classes=num_classes,
        pretrained=False,
        embed_dim=512,
        num_heads=8,
        num_layers=4,
    )


def _read_checkpoint(path: Path, device: torch.device) -> Dict[str, Any]:
    if not path.exists():
        raise FileNotFoundError(f"Checkpoint file not found: {path}")
    size = path.stat().st_size
    if size <= 0:
        raise ValueError(f"Checkpoint file is empty (0 bytes): {path}")

    # Use mmap=True when supported to reduce heap memory spikes on constrained CPU hosts.
    try:
        checkpoint = torch.load(path, map_location=device, weights_only=True, mmap=True)
    except TypeError:
        checkpoint = torch.load(path, map_location=device, weights_only=True)
    if not isinstance(checkpoint, dict):
        raise ValueError(f"Unexpected checkpoint format in {path}: expected dict, got {type(checkpoint)}")
    if "model_state_dict" not in checkpoint:
        raise KeyError(
            f"Checkpoint {path} is missing required 'model_state_dict' key. "
            f"Found keys: {list(checkpoint.keys())}"
        )
    return checkpoint


def _load_single_model(
    name: str,
    path: Path,
    builder,
    target_gradcam_layer: str,
    device: torch.device,
    expected_classes: list[str],
    download_url: Optional[str] = None,
    expected_sha256: Optional[str] = None,
    keep_in_memory: bool = True,
) -> LoadedModelEntry:
    entry = LoadedModelEntry(
        name=name,
        checkpoint_path=str(path),
        checkpoint_size_bytes=path.stat().st_size if path.exists() else 0,
        target_gradcam_layer=target_gradcam_layer,
    )
    try:
        _ensure_checkpoint_file(path, download_url, expected_sha256=expected_sha256)
        entry.checkpoint_size_bytes = path.stat().st_size if path.exists() else 0
        checkpoint = _read_checkpoint(path, device)
        state_dict = checkpoint["model_state_dict"]
        ckpt_classes = checkpoint.get("class_names")
        if ckpt_classes is not None and list(ckpt_classes) != list(expected_classes):
            raise ValueError(
                f"Class order mismatch for {name}: checkpoint has {ckpt_classes}, "
                f"config expects {expected_classes}."
            )

        model = builder(len(expected_classes))
        # Strict loading guarantees exact key and tensor-shape compatibility.
        model.load_state_dict(state_dict, strict=True)
        model.to(device)
        model.eval()

        entry.model = model if keep_in_memory else None
        entry.loaded = True
        entry.architecture = checkpoint.get("architecture", name)
        entry.stage = checkpoint.get("stage")
        raw_f1 = checkpoint.get("best_val_f1")
        entry.best_val_f1 = float(raw_f1) if raw_f1 is not None else None
        entry.class_names = list(ckpt_classes) if ckpt_classes is not None else list(expected_classes)
        entry.image_size = int(checkpoint["image_size"]) if "image_size" in checkpoint else None
        entry.state_dict_keys = len(state_dict)
        if not keep_in_memory:
            del model
        del state_dict
        del checkpoint
        gc.collect()
    except Exception as exc:
        entry.loaded = False
        entry.error = f"{type(exc).__name__}: {exc}"
        gc.collect()
    return entry


@contextmanager
def temporary_loaded_model(
    entry: LoadedModelEntry,
    settings: Settings,
    device: torch.device,
) -> Generator[LoadedModelEntry, None, None]:
    """Yield a ready model, loading on-demand in low-memory sequential mode."""
    if entry.model is not None:
        yield entry
        return
    if not entry.loaded:
        raise RuntimeError(f"Model '{entry.name}' is not loaded: {entry.error or 'unknown error'}")

    is_inc = entry.name == "InceptionV3"
    builder = _build_inception_v3 if is_inc else _build_incep_vit
    path = settings.inception_checkpoint if is_inc else settings.incepvit_checkpoint
    checkpoint = _read_checkpoint(path, device)
    state_dict = checkpoint["model_state_dict"]
    model = builder(len(settings.class_names))
    model.load_state_dict(state_dict, strict=True)
    model.to(device)
    model.eval()
    del state_dict
    del checkpoint
    entry.model = model
    try:
        yield entry
    finally:
        entry.model = None
        del model
        gc.collect()


def load_model_registry(settings: Settings) -> ModelRegistry:
    cuda_available = torch.cuda.is_available()
    device = torch.device("cuda" if cuda_available else "cpu")
    keep_in_memory = not settings.low_memory_sequential

    inception_entry = _load_single_model(
        name="InceptionV3",
        path=settings.inception_checkpoint,
        builder=_build_inception_v3,
        target_gradcam_layer="Mixed_7c",
        device=device,
        expected_classes=settings.class_names,
        download_url=settings.inception_checkpoint_url,
        expected_sha256=settings.inception_checkpoint_sha256,
        keep_in_memory=keep_in_memory,
    )

    incepvit_entry = _load_single_model(
        name="IncepViT",
        path=settings.incepvit_checkpoint,
        builder=_build_incep_vit,
        target_gradcam_layer="backbone.Mixed_7c",
        device=device,
        expected_classes=settings.class_names,
        download_url=settings.incepvit_checkpoint_url,
        expected_sha256=settings.incepvit_checkpoint_sha256,
        keep_in_memory=keep_in_memory,
    )

    return ModelRegistry(
        device=device,
        cuda_available=cuda_available,
        inception=inception_entry,
        incepvit=incepvit_entry,
    )
