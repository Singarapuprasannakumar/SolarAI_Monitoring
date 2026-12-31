"""Image upload validation utilities."""

from __future__ import annotations

import io
from pathlib import Path
from typing import Tuple

from fastapi import HTTPException, UploadFile, status
from PIL import Image, UnidentifiedImageError

from app.config import (
    ALLOWED_CONTENT_TYPES,
    ALLOWED_EXTENSIONS,
    ALLOWED_PIL_FORMATS,
    MAX_UPLOAD_SIZE_BYTES,
)


async def validate_and_read_image(file: UploadFile) -> Tuple[bytes, Image.Image, str]:
    """Validate uploaded image format, emptiness, size, and integrity.

    Returns:
        Tuple of (raw_bytes, decoded_PIL_image_in_RGB, safe_filename).
    """
    filename = Path(file.filename or "upload.jpg").name
    ext = Path(filename).suffix.lower()

    if ext not in ALLOWED_EXTENSIONS:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=(
                f"Unsupported file extension '{ext or '(none)'}'. "
                f"Supported formats: JPG, JPEG, PNG, WEBP."
            ),
        )

    if file.content_type and file.content_type.lower() not in ALLOWED_CONTENT_TYPES:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=(
                f"Unsupported content type '{file.content_type}'. "
                f"Supported formats: JPG, JPEG, PNG, WEBP."
            ),
        )

    raw_bytes = await file.read(MAX_UPLOAD_SIZE_BYTES + 1)

    if not raw_bytes:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Uploaded file is empty.",
        )

    if len(raw_bytes) > MAX_UPLOAD_SIZE_BYTES:
        max_mb = MAX_UPLOAD_SIZE_BYTES // (1024 * 1024)
        raise HTTPException(
            status_code=status.HTTP_413_CONTENT_TOO_LARGE,
            detail=f"Uploaded file exceeds maximum allowed size of {max_mb} MB.",
        )

    try:
        with Image.open(io.BytesIO(raw_bytes)) as probe:
            img_format = (probe.format or "").upper()
            if img_format not in ALLOWED_PIL_FORMATS:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail=(
                        f"Unsupported image format '{img_format or 'unknown'}'. "
                        f"Supported formats: JPG, JPEG, PNG, WEBP."
                    ),
                )
            probe.verify()

        with Image.open(io.BytesIO(raw_bytes)) as decoded:
            rgb_image = decoded.convert("RGB")
            rgb_image.load()
    except HTTPException:
        raise
    except (UnidentifiedImageError, OSError, SyntaxError, ValueError) as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Invalid or corrupted image file: {exc}",
        ) from exc

    return raw_bytes, rgb_image, filename
