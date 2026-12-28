#!/usr/bin/env python3
"""Generate Aaj PNG icons and README wordmark banner from the master emblem.

Usage:
    python3 tools/make_icons.py
    python3 tools/make_icons.py --source path/to/master-logo.png --banners
"""
from __future__ import annotations

import argparse
from pathlib import Path

from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
WEB = ROOT / "frontend" / "public"
LEGACY_WEB = ROOT / "web"
ASSETS = ROOT / "docs" / "assets"
BRAND_GREEN = (31, 82, 70)  # #1F5246


def _denoise_bg(im: Image.Image, tol: int = 18) -> Image.Image:
    """Snap near-background pixels to exact BRAND_GREEN to prevent compression fringes."""
    rgba = im.convert("RGBA")
    bg = Image.new("RGBA", rgba.size, BRAND_GREEN + (255,))
    out = Image.alpha_composite(bg, rgba).convert("RGB").copy()
    px = out.load()
    w, h = out.size
    r0, g0, b0 = BRAND_GREEN
    for y in range(h):
        for x in range(w):
            r, g, b = px[x, y]
            if max(abs(r - r0), abs(g - g0), abs(b - b0)) <= tol:
                px[x, y] = BRAND_GREEN
    return out


def _art_bbox(im: Image.Image, tol: int = 22) -> tuple[int, int, int, int]:
    """Return bounding box (minx, miny, maxx, maxy) of non-background pixels."""
    px = im.load()
    w, h = im.size
    r0, g0, b0 = BRAND_GREEN
    minx, miny, maxx, maxy = w, h, 0, 0
    for y in range(h):
        for x in range(w):
            r, g, b = px[x, y]
            if max(abs(r - r0), abs(g - g0), abs(b - b0)) > tol:
                minx = min(minx, x)
                miny = min(miny, y)
                maxx = max(maxx, x)
                maxy = max(maxy, y)
    return (minx, miny, maxx, maxy) if maxx >= minx else (0, 0, w - 1, h - 1)


def _rounded_card(im: Image.Image, width: int, radius: int = 36) -> Image.Image:
    """Resize RGB image to target width and clip corners with a 4x AA rounded mask."""
    height = round(im.height * width / im.width)
    resized = im.resize((width, height), Image.Resampling.LANCZOS).convert("RGBA")
    scale = 4
    mask_big = Image.new("L", (width * scale, height * scale), 0)
    ImageDraw.Draw(mask_big).rounded_rectangle(
        [0, 0, width * scale - 1, height * scale - 1],
        radius=radius * scale,
        fill=255,
    )
    mask = mask_big.resize((width, height), Image.Resampling.LANCZOS)
    out = Image.new("RGBA", (width, height), (0, 0, 0, 0))
    out.paste(resized, (0, 0), mask)
    return out


def build_from_master(source: Path, include_banners: bool = False) -> None:
    """Generate web PWA icons (and optional README banner from an uncropped master)."""
    master = _denoise_bg(Image.open(source))
    logo_path = (WEB / "logo.png").resolve()
    from_existing_logo = source.resolve() == logo_path

    if from_existing_logo:
        square = master
    else:
        minx, miny, maxx, maxy = _art_bbox(master)
        art = master.crop((minx, miny, maxx + 1, maxy + 1))
        pad = round(max(art.width, art.height) * 0.12)
        sq_side = max(art.width, art.height) + 2 * pad
        square = Image.new("RGB", (sq_side, sq_side), BRAND_GREEN)
        square.paste(art, ((sq_side - art.width) // 2, (sq_side - art.height) // 2))
        square.resize((512, 512), Image.Resampling.LANCZOS).save(WEB / "logo.png", optimize=True)
        print("wrote", WEB / "logo.png")

    for out_dir in (WEB, LEGACY_WEB):
        out_dir.mkdir(parents=True, exist_ok=True)
        for size, name in ((512, "icon-512.png"), (192, "icon-192.png")):
            square.resize((size, size), Image.Resampling.LANCZOS).save(out_dir / name, optimize=True)
            print("wrote", out_dir / name)

    # Maskable 512px icon keeps outer 12.5% safe zone in uniform brand green
    maskable = Image.new("RGB", (512, 512), BRAND_GREEN)
    inner = square.resize((384, 384), Image.Resampling.LANCZOS)
    maskable.paste(inner, (64, 64))
    for out_dir in (WEB, LEGACY_WEB):
        maskable.save(out_dir / "icon-maskable-512.png", optimize=True)
        print("wrote", out_dir / "icon-maskable-512.png")

    if include_banners:
        minx, miny, maxx, maxy = _art_bbox(master)
        pad_x = round((maxx - minx) * 0.12)
        pad_y = round((maxy - miny) * 0.16)
        banner = master.crop((
            max(0, minx - pad_x),
            max(0, miny - pad_y),
            min(master.width, maxx + 1 + pad_x),
            min(master.height, maxy + 1 + pad_y),
        ))
        ASSETS.mkdir(parents=True, exist_ok=True)
        _rounded_card(banner, width=960, radius=36).save(ASSETS / "aaj-wordmark.png", optimize=True)
        print("wrote", ASSETS / "aaj-wordmark.png")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--source",
        type=Path,
        default=WEB / "logo.png",
        help="Path to square Aaj logo PNG (defaults to frontend/public/logo.png).",
    )
    parser.add_argument("--out", type=Path, default=None, help="Output dir (default frontend/public).")
    parser.add_argument(
        "--banners",
        action="store_true",
        help="Also regenerate docs/assets/aaj-wordmark.png from source.",
    )
    args = parser.parse_args()
    if args.out:
        globals()["WEB"] = args.out
    build_from_master(args.source, include_banners=args.banners)
