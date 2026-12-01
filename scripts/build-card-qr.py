#!/usr/bin/env python3
"""Build the business-card QR and Daniel Durante's vCard.

The center mark is the signature O from the Criterion wordmark. Error
correction is H. The badge stays under about 20% of the symbol area, with a
four-module quiet zone. Outputs:

  assets/qr/card-qr.svg
  assets/qr/card-qr.png
  assets/qr/card-qr-on-black.svg
  assets/qr/card-qr-on-black.png
  public/card/daniel-durante.vcf
"""

from __future__ import annotations

import base64
import io
import os
import re
import subprocess
from pathlib import Path

import segno
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[1]
URL = "https://criterion-marketing.github.io/home-value/card/"
# The checked-in QR was traced from the high-resolution wordmark. A rerun uses
# the site logo unless CRITERION_WORDMARK points at a larger export.
FALLBACK = ROOT / "public" / "criterion-logo.png"
OUT = ROOT / "assets" / "qr"
VCF = ROOT / "public" / "card" / "daniel-durante.vcf"
BORDER = 4
# 17 of 41 modules is about 17% of the symbol area. 18 covers an alignment
# pattern and no longer scans at error correction H.
BADGE = 17
SCALE = 50  # 49 * 50 = 2450 px


def top_band(alpha: Image.Image) -> Image.Image:
    crop = alpha.crop(alpha.getbbox())
    width, height = crop.size
    rows = []
    px = crop.load()
    for y in range(height):
        ink = 0
        for x in range(0, width, 4):
            if px[x, y] > 30:
                ink += 1
        rows.append(ink)
    gap_start = None
    for y, ink in enumerate(rows):
        if y > height * 0.4 and ink == 0:
            gap_start = y
            break
    if gap_start:
        crop = crop.crop((0, 0, width, gap_start))
    return crop


def letter_runs(image: Image.Image) -> list[tuple[int, int]]:
    width, height = image.size
    px = image.load()
    cols = [0] * width
    for y in range(0, height, 2):
        for x in range(width):
            if px[x, y] > 30:
                cols[x] += 1
    limit = max(cols) * 0.03
    runs = []
    start = None
    for x, value in enumerate(cols):
        if value > limit and start is None:
            start = x
        elif value <= limit and start is not None:
            runs.append((start, x))
            start = None
    if start is not None:
        runs.append((start, width))
    return runs


def extract_o(path: Path) -> Image.Image:
    alpha = Image.open(path).convert("RGBA").getchannel("A")
    band = top_band(alpha)
    runs = letter_runs(band)
    if len(runs) < 9:
        raise SystemExit(f"{path} did not yield 9 letters in CRITERION ({len(runs)})")
    x0, x1 = runs[7]  # C R I T E R I O N
    glyph = band.crop((x0, 0, x1, band.size[1]))
    box = glyph.getbbox()
    if not box:
        raise SystemExit("O mark was empty")
    return glyph.crop(box)


def trace_o(glyph: Image.Image) -> str:
    white = Image.new("RGB", glyph.size, "white")
    black = Image.new("L", glyph.size, 0)
    white.paste(black, mask=glyph)
    raw = io.BytesIO()
    white.save(raw, "ppm")
    svg = subprocess.check_output(
        ["potrace", "-s", "--flat", "-a", "0", "-O", "1"],
        input=raw.getvalue(),
    ).decode("utf-8")
    group = re.search(r"(<g\b.*</g>)", svg, re.S)
    view = re.search(r'viewBox="([^"]+)"', svg)
    if not group or not view:
        raise SystemExit("potrace did not return a path")
    return view.group(1), group.group(1)


def module_path(matrix, border: int) -> str:
    parts = []
    for y, row in enumerate(matrix):
        x = 0
        width = len(row)
        while x < width:
            if not row[x]:
                x += 1
                continue
            x0 = x
            while x < width and row[x]:
                x += 1
            parts.append(f"M{x0 + border} {y + border}h{x - x0}v1h-{x - x0}z")
    return "".join(parts)


def compose_svg(symbol: str, view_box: str, mark: str, dark: str, light: str) -> str:
    modules = 41
    total = modules + BORDER * 2
    badge = BADGE
    origin = BORDER + (modules - badge) / 2
    pad = 1.7
    inner = badge - pad * 2
    # potrace group is black. Recolor by wrapping it.
    colored = mark.replace('fill="#000000"', 'fill="currentColor"', 1)
    return f"""<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="{total * SCALE}" height="{total * SCALE}" viewBox="0 0 {total} {total}" shape-rendering="crispEdges">
  <title>Criterion Real Estate business card</title>
  <rect width="{total}" height="{total}" fill="{light}"/>
  <path fill="{dark}" d="{symbol}"/>
  <rect x="{origin}" y="{origin}" width="{badge}" height="{badge}" rx="1.4" fill="{light}"/>
  <svg x="{origin + pad}" y="{origin + pad}" width="{inner}" height="{inner}" viewBox="{view_box}" preserveAspectRatio="xMidYMid meet" color="{dark}" shape-rendering="geometricPrecision">
    {colored}
  </svg>
</svg>
"""


def render_png(matrix, glyph: Image.Image, dark: tuple, light: tuple) -> Image.Image:
    modules = len(matrix)
    total = modules + BORDER * 2
    size = total * SCALE
    image = Image.new("RGB", (size, size), light)
    draw = ImageDraw.Draw(image)
    for y, row in enumerate(matrix):
        for x, on in enumerate(row):
            if not on:
                continue
            x0 = (x + BORDER) * SCALE
            y0 = (y + BORDER) * SCALE
            draw.rectangle((x0, y0, x0 + SCALE, y0 + SCALE), fill=dark)
    badge_px = BADGE * SCALE
    origin = (BORDER + (modules - BADGE) / 2) * SCALE
    radius = int(1.4 * SCALE)
    draw.rounded_rectangle(
        (origin, origin, origin + badge_px, origin + badge_px),
        radius=radius,
        fill=light,
    )
    pad = 1.7 * SCALE
    inner = int(badge_px - pad * 2)
    fitted = Image.new("L", (inner, inner), 0)
    gw, gh = glyph.size
    scale = min(inner / gw, inner / gh)
    nw, nh = max(1, round(gw * scale)), max(1, round(gh * scale))
    resized = glyph.resize((nw, nh), Image.Resampling.LANCZOS)
    fitted.paste(resized, ((inner - nw) // 2, (inner - nh) // 2))
    ink = Image.new("RGB", (inner, inner), dark)
    image.paste(ink, (round(origin + pad), round(origin + pad)), fitted)
    return image


def contact_photo(glyph: Image.Image) -> bytes:
    side = 512
    canvas = Image.new("RGB", (side, side), "white")
    inner = 400
    gw, gh = glyph.size
    scale = min(inner / gw, inner / gh)
    nw, nh = max(1, round(gw * scale)), max(1, round(gh * scale))
    resized = glyph.resize((nw, nh), Image.Resampling.LANCZOS)
    mask = Image.new("L", (side, side), 0)
    mask.paste(resized, ((side - nw) // 2, (side - nh) // 2))
    ink = Image.new("RGB", (side, side), "black")
    canvas.paste(ink, mask=mask)
    raw = io.BytesIO()
    canvas.save(raw, "PNG", optimize=True)
    return raw.getvalue()


def fold(line: str) -> str:
    chunks = [line[:75]]
    rest = line[75:]
    while rest:
        chunks.append(" " + rest[:74])
        rest = rest[74:]
    return "\r\n".join(chunks)


def vcard(photo: bytes) -> str:
    encoded = base64.b64encode(photo).decode("ascii")
    lines = [
        "BEGIN:VCARD",
        "VERSION:3.0",
        "N:Durante;Daniel;;;",
        "FN:Daniel Durante",
        "ORG:Criterion Real Estate",
        "TITLE:Co-Founder / CEO",
        "ROLE:Licensed Real Estate Broker",
        "TEL;TYPE=CELL,VOICE:+12038982361",
        "EMAIL;TYPE=INTERNET,WORK:Dan@criterion-re.com",
        "ADR;TYPE=WORK:;;700 Canal Street\\, First Floor;Stamford;CT;06902;United States",
        fold(f"PHOTO;ENCODING=b;TYPE=PNG:{encoded}"),
        "END:VCARD",
    ]
    return "\r\n".join(lines) + "\r\n"


def decode(path: Path) -> str:
    """zbar reads the black-on-white marks. zxing also reads white-on-black."""
    cleanup = None
    target = path
    if path.suffix == ".svg":
        target = path.with_suffix(".decode.png")
        cleanup = target
        subprocess.check_call(
            ["rsvg-convert", "-w", "1960", "-h", "1960", "-o", str(target), str(path)]
        )
    try:
        zbar = subprocess.run(
            ["zbarimg", "--raw", "-q", str(target)],
            capture_output=True,
            text=True,
        )
        text = zbar.stdout.strip()
        if text == URL:
            return text
        import zxingcpp
        from PIL import Image

        hits = zxingcpp.read_barcodes(Image.open(target).convert("RGB"))
        return hits[0].text if hits else ""
    finally:
        if cleanup:
            cleanup.unlink(missing_ok=True)


def main() -> None:
    source = Path(os.environ["CRITERION_WORDMARK"]) if os.environ.get("CRITERION_WORDMARK") else FALLBACK
    glyph = extract_o(source)
    view_box, mark = trace_o(glyph)
    qr = segno.make(URL, error="h")
    matrix = [[bool(cell) for cell in row] for row in qr.matrix]
    symbol = module_path(matrix, BORDER)
    OUT.mkdir(parents=True, exist_ok=True)
    VCF.parent.mkdir(parents=True, exist_ok=True)
    files = {
        OUT / "card-qr.svg": compose_svg(symbol, view_box, mark, "#000000", "#ffffff"),
        OUT / "card-qr-on-black.svg": compose_svg(symbol, view_box, mark, "#ffffff", "#000000"),
    }
    for path, text in files.items():
        path.write_text(text)
    render_png(matrix, glyph, (0, 0, 0), (255, 255, 255)).save(OUT / "card-qr.png", "PNG")
    render_png(matrix, glyph, (255, 255, 255), (0, 0, 0)).save(OUT / "card-qr-on-black.png", "PNG")
    VCF.write_bytes(vcard(contact_photo(glyph)).encode("utf-8"))
    area = BADGE * BADGE / (41 * 41)
    print(f"version {qr.version}-{qr.error} badge area {area:.1%}")
    for path in (
        OUT / "card-qr.svg",
        OUT / "card-qr.png",
        OUT / "card-qr-on-black.svg",
        OUT / "card-qr-on-black.png",
    ):
        found = decode(path)
        print(path.name, found)
        if found != URL:
            raise SystemExit(f"{path.name} decoded {found!r}")


if __name__ == "__main__":
    main()
