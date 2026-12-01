#!/usr/bin/env python3
"""Build the business-card QR and Daniel Durante's vCard.

Square matrix, error correction H. Data modules are equal dots. Finder
patterns stay squares. The Criterion O sits in a circular medallion.
Outputs:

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
# 15 modules clears the version-6 alignment pattern. The disc is about 13% of the symbol.
BADGE = 15
DOT = 0.72  # diameter, as a fraction of one module
SCALE = 48  # 49 * 48 = 2352 px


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


def is_finder(x: int, y: int, n: int) -> bool:
    return (x < 7 and y < 7) or (x >= n - 7 and y < 7) or (x < 7 and y >= n - 7)


def compose_svg(matrix, view_box: str, mark: str, dark: str, light: str) -> str:
    n = len(matrix)
    total = n + BORDER * 2
    origin = BORDER + (n - BADGE) / 2
    center = origin + BADGE / 2
    radius = BADGE / 2
    inner = BADGE * 0.62
    pad = (BADGE - inner) / 2
    colored = mark.replace('fill="#000000"', 'fill="currentColor"', 1)
    finders = []
    dots = []
    dot_r = DOT / 2
    for y, row in enumerate(matrix):
        for x, on in enumerate(row):
            if not on:
                continue
            if is_finder(x, y, n):
                finders.append(f"M{x + BORDER} {y + BORDER}h1v1h-1z")
            else:
                cx = x + BORDER + 0.5
                cy = y + BORDER + 0.5
                dots.append(f'<circle cx="{cx}" cy="{cy}" r="{dot_r}"/>')
    return f"""<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="{total * SCALE}" height="{total * SCALE}" viewBox="0 0 {total} {total}">
  <title>Criterion Real Estate business card</title>
  <rect width="{total}" height="{total}" fill="{light}"/>
  <path fill="{dark}" shape-rendering="crispEdges" d="{''.join(finders)}"/>
  <g fill="{dark}" shape-rendering="geometricPrecision">
    {''.join(dots)}
  </g>
  <circle cx="{center}" cy="{center}" r="{radius + 0.08}" fill="none" stroke="{dark}" stroke-width="0.06"/>
  <circle cx="{center}" cy="{center}" r="{radius}" fill="{light}"/>
  <svg x="{origin + pad}" y="{origin + pad}" width="{inner}" height="{inner}" viewBox="{view_box}" preserveAspectRatio="xMidYMid meet" color="{dark}">
    {colored}
  </svg>
</svg>
"""


def render_png(matrix, glyph: Image.Image, dark: tuple, light: tuple) -> Image.Image:
    n = len(matrix)
    total = n + BORDER * 2
    size = total * SCALE
    image = Image.new("RGB", (size, size), light)
    draw = ImageDraw.Draw(image)
    dot = DOT * SCALE
    inset = (SCALE - dot) / 2
    for y, row in enumerate(matrix):
        for x, on in enumerate(row):
            if not on:
                continue
            x0 = (x + BORDER) * SCALE
            y0 = (y + BORDER) * SCALE
            if is_finder(x, y, n):
                draw.rectangle((x0, y0, x0 + SCALE, y0 + SCALE), fill=dark)
            else:
                draw.ellipse((x0 + inset, y0 + inset, x0 + inset + dot, y0 + inset + dot), fill=dark)
    origin = (BORDER + (n - BADGE) / 2) * SCALE
    disc = BADGE * SCALE
    center = origin + disc / 2
    ring = 0.08 * SCALE
    draw.ellipse(
        (center - disc / 2 - ring, center - disc / 2 - ring, center + disc / 2 + ring, center + disc / 2 + ring),
        outline=dark,
        width=max(2, round(0.06 * SCALE)),
    )
    draw.ellipse((origin, origin, origin + disc, origin + disc), fill=light)
    inner = int(disc * 0.62)
    gw, gh = glyph.size
    fitted = min(inner / gw, inner / gh)
    nw, nh = max(1, round(gw * fitted)), max(1, round(gh * fitted))
    resized = glyph.resize((nw, nh), Image.Resampling.LANCZOS)
    ink = Image.new("RGB", (nw, nh), dark)
    image.paste(ink, (round(origin + (disc - nw) / 2), round(origin + (disc - nh) / 2)), resized)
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
        "TITLE:Co-Founder / CEO, Licensed Real Estate Broker",
        "ROLE:Licensed Real Estate Broker",
        "TEL;TYPE=CELL,VOICE:+12038982361",
        "EMAIL;TYPE=INTERNET,WORK:Dan@criterion-re.com",
        "ADR;TYPE=WORK:;;700 Canal Street\\, First Floor;Stamford;CT;06902;United States",
        fold(f"PHOTO;ENCODING=b;TYPE=PNG:{encoded}"),
        "END:VCARD",
    ]
    return "\r\n".join(lines) + "\r\n"


def read_zxing(image: Image.Image) -> str:
    import zxingcpp

    hits = zxingcpp.read_barcodes(image.convert("RGB"))
    return hits[0].text if hits else ""


def read_zbar(path: Path) -> str:
    result = subprocess.run(
        ["zbarimg", "--raw", "-q", str(path)],
        capture_output=True,
        text=True,
    )
    return result.stdout.strip()


def expect(label: str, found: str) -> None:
    ok = found == URL
    print(f"{'ok' if ok else 'FAIL'}  {label}: {found or '(none)'}")
    if not ok:
        raise SystemExit(f"{label} decoded {found!r}")


def scan_image(label: str, image: Image.Image, *, zbar: bool) -> None:
    """zxing always. zbar on black-on-white directly, and on an inverted copy of white-on-black."""
    expect(f"zxing {label}", read_zxing(image))
    probe = Path("/tmp") / f"qr-scan-{label.replace(' ', '-')}.png"
    image.save(probe)
    if zbar:
        expect(f"zbar {label}", read_zbar(probe))
    else:
        inverted = Image.eval(image.convert("RGB"), lambda v: 255 - v)
        inverted.save(probe)
        expect(f"zbar inverted {label}", read_zbar(probe))
    probe.unlink(missing_ok=True)


def scan_file(path: Path) -> None:
    from PIL import ImageFilter

    light = "on-black" not in path.name
    if path.suffix == ".svg":
        raster = path.with_suffix(".decode.png")
        subprocess.check_call(["rsvg-convert", "-w", "2352", "-h", "2352", "-o", str(raster), str(path)])
        image = Image.open(raster).convert("RGB")
        raster.unlink(missing_ok=True)
        kind = "svg"
    else:
        image = Image.open(path).convert("RGB")
        kind = "png"
        if image.size[0] < 2200 or image.size[1] < 2200:
            raise SystemExit(f"{path.name} is {image.size}, need at least 2200px")
    scan_image(f"{kind} full {path.name}", image, zbar=light)
    # About 0.85 inch on a business card at 300 dpi.
    card = image.resize((255, 255), Image.Resampling.LANCZOS)
    scan_image(f"card {path.name}", card, zbar=light)
    blurred = card.filter(ImageFilter.GaussianBlur(radius=0.8))
    scan_image(f"blur {path.name}", blurred, zbar=light)


def main() -> None:
    source = Path(os.environ["CRITERION_WORDMARK"]) if os.environ.get("CRITERION_WORDMARK") else FALLBACK
    glyph = extract_o(source)
    view_box, mark = trace_o(glyph)
    qr = segno.make(URL, error="h")
    matrix = [[bool(cell) for cell in row] for row in qr.matrix]
    OUT.mkdir(parents=True, exist_ok=True)
    VCF.parent.mkdir(parents=True, exist_ok=True)
    files = {
        OUT / "card-qr.svg": compose_svg(matrix, view_box, mark, "#000000", "#ffffff"),
        OUT / "card-qr-on-black.svg": compose_svg(matrix, view_box, mark, "#ffffff", "#000000"),
    }
    for path, text in files.items():
        path.write_text(text)
    render_png(matrix, glyph, (0, 0, 0), (255, 255, 255)).save(OUT / "card-qr.png", "PNG")
    render_png(matrix, glyph, (255, 255, 255), (0, 0, 0)).save(OUT / "card-qr-on-black.png", "PNG")
    VCF.write_bytes(vcard(contact_photo(glyph)).encode("utf-8"))
    area = (BADGE ** 2) / (41 * 41)
    print(f"version {qr.version}-{qr.error} medallion area {area:.1%} dot {DOT}")
    for path in (
        OUT / "card-qr.svg",
        OUT / "card-qr.png",
        OUT / "card-qr-on-black.svg",
        OUT / "card-qr-on-black.png",
    ):
        scan_file(path)


if __name__ == "__main__":
    main()
