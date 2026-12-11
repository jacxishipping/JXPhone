"""
DroidGrid Set-of-Mark (SoM) Visual Annotator
Parses uiautomator2 XML accessibility hierarchy, filters clickable/editable nodes,
and overlays high-contrast numbered bounding boxes directly onto live WebP frames.
"""

from __future__ import annotations

import io
import re
import xml.etree.ElementTree as ET
from dataclasses import dataclass
from typing import List, Tuple

from PIL import Image, ImageDraw, ImageFont

BOUNDS_RE = re.compile(r"\[(\d+),(\d+)\]\[(\d+),(\d+)\]")


@dataclass(slots=True)
class InteractiveMark:
    mark_id: int
    role: str
    label: str
    resource_id: str
    bounds: Tuple[int, int, int, int]  # x1, y1, x2, y2 (device px)
    center: Tuple[int, int]
    clickable: bool
    editable: bool

    def to_dict(self) -> dict:
        return {
            "mark_id": self.mark_id,
            "role": self.role,
            "label": self.label,
            "resource_id": self.resource_id,
            "bounds": list(self.bounds),
            "center": {"x": self.center[0], "y": self.center[1]},
            "clickable": self.clickable,
            "editable": self.editable,
        }


def parse_ui_hierarchy(xml_dump: str) -> List[InteractiveMark]:
    """Extract clickable and focusable interactive nodes from uiautomator2 XML dump."""
    root = ET.fromstring(xml_dump)
    marks: List[InteractiveMark] = []
    idx = 1

    for node in root.iter("node"):
        clickable = node.attrib.get("clickable") == "true"
        editable = "EditText" in node.attrib.get("class", "")
        if not (clickable or editable):
            continue

        match = BOUNDS_RE.match(node.attrib.get("bounds", ""))
        if not match:
            continue

        x1, y1, x2, y2 = map(int, match.groups())
        if (x2 - x1) < 12 or (y2 - y1) < 12:
            continue

        label = (
            node.attrib.get("text")
            or node.attrib.get("content-desc")
            or node.attrib.get("resource-id", "").split("/")[-1]
            or node.attrib.get("class", "View").split(".")[-1]
        )
        marks.append(
            InteractiveMark(
                mark_id=idx,
                role="input" if editable else "button",
                label=label[:64],
                resource_id=node.attrib.get("resource-id", ""),
                bounds=(x1, y1, x2, y2),
                center=((x1 + x2) // 2, (y1 + y2) // 2),
                clickable=clickable,
                editable=editable,
            )
        )
        idx += 1

    return marks


def render_som_overlay(
    image: Image.Image,
    marks: List[InteractiveMark],
    device_width: int = 1080,
    device_height: int = 2400,
) -> bytes:
    """Draw numbered Set-of-Mark bounding boxes onto a frame and return WebP bytes."""
    canvas = image.convert("RGBA")
    overlay = Image.new("RGBA", canvas.size, (0, 0, 0, 0))
    draw = ImageDraw.Draw(overlay)
    sx = canvas.width / float(device_width)
    sy = canvas.height / float(device_height)

    for m in marks:
        x1, y1, x2, y2 = m.bounds
        rx1, ry1, rx2, ry2 = int(x1 * sx), int(y1 * sy), int(x2 * sx), int(y2 * sy)
        stroke = (37, 99, 235, 235) if not m.editable else (217, 119, 6, 235)
        fill = (37, 99, 235, 28) if not m.editable else (217, 119, 6, 32)
        draw.rectangle([rx1, ry1, rx2, ry2], outline=stroke, fill=fill, width=2)

        tag = str(m.mark_id)
        tag_w = max(18, len(tag) * 8 + 8)
        tag_h = 16
        draw.rectangle([rx1, max(0, ry1 - tag_h), rx1 + tag_w, ry1], fill=stroke)
        draw.text((rx1 + 4, max(0, ry1 - tag_h + 2)), tag, fill=(255, 255, 255, 255), font=ImageFont.load_default())

    merged = Image.alpha_composite(canvas, overlay).convert("RGB")
    out = io.BytesIO()
    merged.save(out, format="WEBP", quality=82, method=4)
    return out.getvalue()
