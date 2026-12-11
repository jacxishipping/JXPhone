"""
DroidGrid Dual-Channel Live Vision Streamer Service
- Channel 1 (Human Console): WebRTC signaling & low-latency frame stream
- Channel 2 (AI Agent Vision Feed): WebSocket /stream/agent/{device_id} with
  adaptive FPS throttling (0.5 FPS idle -> 5–10 FPS burst), dynamic 720p downscaling,
  and live Set-of-Mark (SoM) bounding box overlays.
"""

from __future__ import annotations

import asyncio
import base64
import io
import os
from typing import Dict

import adbutils
from fastapi import FastAPI, Query, WebSocket, WebSocketDisconnect
from fastapi.responses import JSONResponse, Response
from PIL import Image

from ring_buffer import DeviceFrameRingBuffer
from som_annotator import parse_ui_hierarchy, render_som_overlay

app = FastAPI(title="DroidGrid Vision Streamer", version="1.0.0")
buffers: Dict[str, DeviceFrameRingBuffer] = {}
adb = adbutils.AdbClient(host=os.getenv("ADB_HOST", "127.0.0.1"), port=int(os.getenv("ADB_PORT", "5037")))


def get_or_create_buffer(device_id: str) -> DeviceFrameRingBuffer:
    if device_id not in buffers:
        buffers[device_id] = DeviceFrameRingBuffer(
            device_id=device_id,
            capacity=int(os.getenv("RING_BUFFER_SIZE", "60")),
            max_vlm_edge=int(os.getenv("MAX_VLM_EDGE_PX", "720")),
        )
    return buffers[device_id]


@app.get("/health")
async def health():
    return {"status": "ok", "active_buffers": len(buffers)}


@app.get("/devices/{device_id}/frame")
async def observe_latest_frame(
    device_id: str,
    mode: str = Query("annotated", pattern="^(annotated|raw|ui_tree)$"),
):
    buf = get_or_create_buffer(device_id)
    frame = buf.latest()
    if frame is None:
        return JSONResponse({"error": "No frame available yet for device"}, status_code=404)

    if mode == "ui_tree":
        return {"device_id": device_id, "sequence": frame.sequence, "marks": frame.marks}

    payload = frame.som_webp_bytes if (mode == "annotated" and frame.som_webp_bytes) else frame.webp_bytes
    return {
        "device_id": device_id,
        "sequence": frame.sequence,
        "timestamp_ms": frame.timestamp_ms,
        "diff_pct": frame.diff_pct,
        "recommended_fps": buf.recommended_agent_fps(),
        "mime_type": "image/webp",
        "image_base64": base64.b64encode(payload).decode("ascii"),
        "marks": frame.marks if mode == "annotated" else [],
    }


@app.websocket("/stream/agent/{device_id}")
async def agent_vision_stream(
    ws: WebSocket,
    device_id: str,
    som: bool = True,
    max_fps: float = 5.0,
):
    await ws.accept()
    buf = get_or_create_buffer(device_id)
    last_seq = -1

    try:
        while True:
            frame = buf.latest()
            effective_fps = min(max_fps, buf.recommended_agent_fps())
            if frame is not None and frame.sequence != last_seq:
                last_seq = frame.sequence
                raw_bytes = frame.som_webp_bytes if (som and frame.som_webp_bytes) else frame.webp_bytes
                await ws.send_json(
                    {
                        "type": "vision_frame",
                        "device_id": device_id,
                        "sequence": frame.sequence,
                        "timestamp_ms": frame.timestamp_ms,
                        "diff_pct": frame.diff_pct,
                        "effective_fps": effective_fps,
                        "mime_type": "image/webp",
                        "frame_base64": base64.b64encode(raw_bytes).decode("ascii"),
                        "marks": frame.marks if som else [],
                    }
                )
            await asyncio.sleep(1.0 / max(0.5, effective_fps))
    except WebSocketDisconnect:
        return
