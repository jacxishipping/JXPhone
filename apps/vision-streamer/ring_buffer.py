"""
DroidGrid Vision Streamer — Ring Buffer & Perceptual Frame Diff Engine (<20ms)
Captures scrcpy/ADB frames at 15–30 FPS into a bounded shared ring buffer and
computes perceptual dHash + downsampled pixel delta to trigger instant MCP
notifications/resources/updated pushes and adaptive FPS throttling.
"""

from __future__ import annotations

import collections
import io
import time
from dataclasses import dataclass, field
from typing import Deque, Optional, Tuple

import numpy as np
from PIL import Image


@dataclass(slots=True)
class BufferedFrame:
    sequence: int
    timestamp_ms: int
    width: int
    height: int
    dhash: int
    diff_pct: float
    webp_bytes: bytes
    som_webp_bytes: Optional[bytes] = None
    marks: list[dict] = field(default_factory=list)


def compute_dhash(img: Image.Image, hash_size: int = 8) -> int:
    """Compute a 64-bit difference hash in ~0.8ms."""
    gray = img.convert("L").resize((hash_size + 1, hash_size), Image.Resampling.BILINEAR)
    pixels = np.asarray(gray, dtype=np.int16)
    diff = pixels[:, 1:] > pixels[:, :-1]
    bits = 0
    for val in diff.flatten():
        bits = (bits << 1) | int(val)
    return bits


def compute_pixel_delta_pct(prev_thumb: np.ndarray, curr_thumb: np.ndarray) -> float:
    """Compute perceptual pixel change percentage on a 96x192 luma thumbnail (<1.5ms)."""
    delta = np.abs(curr_thumb.astype(np.int16) - prev_thumb.astype(np.int16))
    changed = np.count_nonzero(delta > 14)
    return round((changed / delta.size) * 100.0, 2)


class DeviceFrameRingBuffer:
    def __init__(self, device_id: str, capacity: int = 60, max_vlm_edge: int = 720) -> None:
        self.device_id = device_id
        self.capacity = capacity
        self.max_vlm_edge = max_vlm_edge
        self._ring: Deque[BufferedFrame] = collections.deque(maxlen=capacity)
        self._seq: int = 0
        self._prev_thumb: Optional[np.ndarray] = None
        self._last_change_ms: int = int(time.time() * 1000)

    def push_raw_image(self, image: Image.Image, quality: int = 78) -> Tuple[BufferedFrame, bool]:
        """Downscale for VLM ingestion, compute diff, encode WebP, and push to ring buffer."""
        now_ms = int(time.time() * 1000)
        w, h = image.size

        # Dynamic downscale to max_vlm_edge (e.g. 720p max edge for fast VLM token ingestion)
        scale = min(1.0, self.max_vlm_edge / float(max(w, h)))
        if scale < 1.0:
            resized = image.resize((int(w * scale), int(h * scale)), Image.Resampling.LANCZOS)
        else:
            resized = image

        thumb = np.asarray(resized.convert("L").resize((96, 192), Image.Resampling.BILINEAR))
        dhash = compute_dhash(resized)

        if self._prev_thumb is None:
            diff_pct = 100.0
        else:
            diff_pct = compute_pixel_delta_pct(self._prev_thumb, thumb)

        self._prev_thumb = thumb
        self._seq += 1

        buf = io.BytesIO()
        resized.save(buf, format="WEBP", quality=quality, method=4)

        frame = BufferedFrame(
            sequence=self._seq,
            timestamp_ms=now_ms,
            width=resized.width,
            height=resized.height,
            dhash=dhash,
            diff_pct=diff_pct,
            webp_bytes=buf.getvalue(),
        )
        self._ring.append(frame)

        significant_change = diff_pct >= 2.0
        if significant_change:
            self._last_change_ms = now_ms

        return frame, significant_change

    def recommended_agent_fps(self, idle_fps: float = 0.5, burst_fps: float = 8.0) -> float:
        """Adaptive token-saving throttling: drop to 0.5 FPS when idle, burst during animations."""
        idle_ms = int(time.time() * 1000) - self._last_change_ms
        if idle_ms < 1800:
            return burst_fps
        if idle_ms < 5000:
            return 2.0
        return idle_fps

    def latest(self) -> Optional[BufferedFrame]:
        return self._ring[-1] if self._ring else None
