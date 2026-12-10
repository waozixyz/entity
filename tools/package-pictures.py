#!/usr/bin/env python3
"""Repack the preserved December 2026 profile masters with Pillow.

Run from any directory. Original Abstract cells and persisted IDs stay fixed.
Classic uses transparent gutters around the proportional grid: the generated
master's subjects drift across its nominal row boundaries. Each complete subject
is fitted uniformly into a square cell, with room for circular avatar framing.
"""

import hashlib
import json
import math
from pathlib import Path

from PIL import Image


ROOT = Path(__file__).resolve().parents[1]
ASSETS = ROOT / "pictures" / "assets"
CELL = 128
CONTENT = 104
SOURCES = {
    "classic-master-2026-12-10.png":
        "8ac0839ed70ec84d1e4a2c092215a5b07100c42c0522b6f6d685c63f1ee5d2f8",
    "abstract-extra-2026-12-10.png":
        "3a3ef8ba34e5d3ccb830c588c1835f749fdaaf602ad472098b0b7e3ee8b8dd59",
}
ABSTRACT_NAMES = [
    "glass-knot", "amber-fold", "pearl-shell", "violet-crystal",
    "teal-infinity", "coral-sphere", "silver-ribbons", "iridescent-rosette",
]


def master(name):
    path = ASSETS / "source" / name
    assert hashlib.sha256(path.read_bytes()).hexdigest() == SOURCES[name], name
    return Image.open(path)


def write_json(path, value):
    path.write_text(json.dumps(value, indent=2) + "\n")


def gutter(values, nominal, radius):
    """Find the widest transparent separator near a proportional grid line."""
    runs = []
    start = None
    lo, hi = max(0, nominal - radius), min(len(values), nominal + radius)
    for position in range(lo, hi):
        if values[position] == 0 and start is None:
            start = position
        elif values[position] != 0 and start is not None:
            runs.append((start, position))
            start = None
    if start is not None:
        runs.append((start, hi))
    assert runs, f"No transparent gutter near {nominal}"
    left, right = max(runs, key=lambda run: run[1] - run[0])
    return (left + right) // 2


def normalize(subject):
    alpha = subject.getchannel("A")
    bounds = alpha.point(lambda value: 255 if value > 16 else 0).getbbox()
    assert bounds is not None
    left, top, right, bottom = bounds
    pixels = [(x, y, alpha.getpixel((x, y)))
              for y in range(top, bottom) for x in range(left, right)
              if alpha.getpixel((x, y)) > 16]
    weight = sum(value for _, _, value in pixels)
    center_x = (left + right) / 2 * 0.75 + sum(
        (x + 0.5) * value for x, _, value in pixels) / weight * 0.25
    center_y = (top + bottom) / 2 * 0.75 + sum(
        (y + 0.5) * value for _, y, value in pixels) / weight * 0.25
    radius = max(math.hypot(x + 0.5 - center_x, y + 0.5 - center_y)
                 for x, y, _ in pixels)
    scale = min(CONTENT / max(right - left, bottom - top), CONTENT / 2 / radius)
    # Remove only the source's near-invisible background noise. Keep soft edges.
    subject.putalpha(alpha.point(lambda value: 0 if value <= 2 else value))
    crop = (max(0, left - 4), max(0, top - 4),
            min(subject.width, right + 4), min(subject.height, bottom + 4))
    subject = subject.crop(crop)
    size = (round(subject.width * scale), round(subject.height * scale))
    # Premultiplied resampling prevents RGB hidden behind alpha from bleeding.
    subject = subject.convert("RGBa").resize(size, Image.Resampling.LANCZOS).convert("RGBA")
    cell = Image.new("RGBA", (CELL, CELL))
    position = (round(CELL / 2 - (center_x - crop[0]) * size[0] / (crop[2] - crop[0])),
                round(CELL / 2 - (center_y - crop[1]) * size[1] / (crop[3] - crop[1])))
    cell.alpha_composite(subject, position)
    return cell


def classic():
    image = master("classic-master-2026-12-10.png").convert("RGBA")
    metadata = json.loads((ASSETS / "pfp.json").read_text())
    assert len(metadata["icons"]) == 28
    alpha = image.getchannel("A")
    visible = alpha.point(lambda value: 255 if value > 16 else 0)
    rows = [sum(visible.crop((0, y, image.width, y + 1)).tobytes())
            for y in range(image.height)]
    y_edges = [0] + [gutter(rows, round(row * image.height / 6), 85)
                     for row in range(1, 6)] + [image.height]
    atlas = Image.new("RGBA", (5 * CELL, 6 * CELL))
    for row in range(6):
        columns = [sum(visible.crop((x, y_edges[row], x + 1, y_edges[row + 1])).tobytes())
                   for x in range(image.width)]
        x_edges = [0] + [gutter(columns, round(col * image.width / 5), 30)
                        for col in range(1, 5)] + [image.width]
        for col in range(5):
            index = row * 5 + col
            box = (x_edges[col], y_edges[row], x_edges[col + 1], y_edges[row + 1])
            if index >= 28:
                assert visible.crop(box).getbbox() is None
                continue
            cell = normalize(image.crop(box))
            atlas.alpha_composite(cell, (col * CELL, row * CELL))
            metadata["icons"][index].update(
                x=col * CELL, y=row * CELL, width=CELL, height=CELL)
    atlas.save(ASSETS / "pfp.webp", lossless=True, exact=True, method=6)
    metadata.update(cell_size=CELL, content_size=CONTENT, width=atlas.width, height=atlas.height)
    write_json(ASSETS / "pfp.json", metadata)
    lines = ["export interface ClassicPicture {", "  id: number;", "  name: string;",
             "  x: number;", "  y: number;", "  width: number;", "  height: number;", "}", "",
             "// Original profile picture IDs and source rectangles; unrelated to UI icon IDs.",
             "export const classicPictures: ClassicPicture[] = ["]
    for index, icon in enumerate(metadata["icons"]):
        fields = [f'id: {icon["id"]}', f'name: "{icon["name"]}"']
        fields += [f"{key}: {icon[key]}" for key in ("x", "y", "width", "height")]
        lines.append("  { " + ", ".join(fields) + " }" + ("," if index < 27 else ""))
    (ROOT / "pictures" / "catalog.ts").write_text("\n".join(lines) + "\n];\n")


def abstract():
    image = master("abstract-extra-2026-12-10.png").convert("RGB")
    metadata = json.loads((ASSETS / "abstract.json").read_text())
    original = Image.open(ASSETS / "abstract.webp").convert("RGB").crop((0, 0, 8 * CELL, CELL))
    atlas = Image.new("RGB", (16 * CELL, CELL))
    atlas.paste(original, (0, 0))
    metadata["icons"] = metadata["icons"][:8]
    for index, name in enumerate(ABSTRACT_NAMES):
        row, col = divmod(index, 4)
        # Float boundaries preserve the exact 4x2 proportions of the odd-sized master.
        box = (col * image.width / 4, row * image.height / 2,
               (col + 1) * image.width / 4, (row + 1) * image.height / 2)
        cell = image.resize((CELL, CELL), Image.Resampling.LANCZOS, box=box)
        x = (8 + index) * CELL
        atlas.paste(cell, (x, 0))
        metadata["icons"].append(dict(index=8 + index, name="abstract/" + name,
                                      x=x, y=0, width=CELL, height=CELL))
    atlas.save(ASSETS / "abstract.webp", lossless=True, exact=True, method=6)
    assert Image.open(ASSETS / "abstract.webp").crop((0, 0, 8 * CELL, CELL)).tobytes() == original.tobytes()
    metadata.update(icon_count=16, columns=16, width=atlas.width)
    write_json(ASSETS / "abstract.json", metadata)


if __name__ == "__main__":
    classic()
    abstract()
