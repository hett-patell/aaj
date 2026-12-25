#!/usr/bin/env python3
"""Generate PWA PNG icons (web/icon-*.png) from the Aaj mark.
Binary icons are generated, not committed via snapshot push; run after clone:
    python3 tools/make_icons.py   (needs Pillow)
"""
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

WEB = Path(__file__).resolve().parent.parent / "web"


def _font(size):
    for p in ("/usr/share/fonts/truetype/dejavu/DejaVuSerif-Bold.ttf",
              "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"):
        if Path(p).exists():
            return ImageFont.truetype(p, size)
    return ImageFont.load_default()


def icon(size, path):
    im = Image.new("RGB", (size, size), (30, 77, 59))
    d = ImageDraw.Draw(im)
    cx = cy = size // 2
    r = int(size * 0.23)
    my = cy - int(size * 0.18)
    d.ellipse([cx - r, my - r, cx + r, my + r], fill=(224, 120, 86))
    mw, mh = int(size * 0.07), int(size * 0.14)
    d.rounded_rectangle([cx - mw, my - mh, cx + mw, my + int(mh * 0.5)],
                        radius=mw, fill=(255, 247, 232))
    d.arc([cx - int(size * 0.11), my - int(size * 0.05),
           cx + int(size * 0.11), my + int(size * 0.13)],
          0, 180, fill=(255, 247, 232), width=max(4, int(size * 0.02)))
    d.line([cx, my + int(size * 0.13), cx, my + int(size * 0.20)],
           fill=(255, 247, 232), width=max(4, int(size * 0.02)))
    d.text((cx, size - int(size * 0.16)), "Aaj", font=_font(int(size * 0.15)),
           fill=(242, 212, 146), anchor="mm")
    im.save(path)
    print("wrote", path)


if __name__ == "__main__":
    icon(192, WEB / "icon-192.png")
    icon(512, WEB / "icon-512.png")
    icon(512, WEB / "icon-maskable-512.png")
