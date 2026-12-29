#!/usr/bin/env python3
"""Check a local Aaj release and identify exactly what a host should serve."""
from __future__ import annotations

import argparse
import gzip
import hashlib
import json
import re
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import urlsplit


class Shell(HTMLParser):
    def __init__(self):
        super().__init__()
        self.files = set()

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        url = attrs.get("src") if tag == "script" else attrs.get("href") if tag == "link" else None
        if url and url.startswith("/") and not url.startswith("//"):
            self.files.add(urlsplit(url).path.removeprefix("/"))


def sw_list(sw: str, name: str) -> list[str]:
    match = re.search(rf"const {name} = (\[.*?\]);", sw, re.S)
    if not match:
        raise ValueError(f"service worker missing {name}")
    items = json.loads(re.sub(r",\s*\]$", "]", match[1]))
    if not isinstance(items, list) or not all(isinstance(x, str) for x in items):
        raise ValueError(f"invalid service-worker {name}")
    return items


def receipt(dist: Path) -> dict:
    index = (dist / "index.html").read_bytes()
    sw = (dist / "sw.js").read_text(encoding="utf-8")
    shell = Shell()
    shell.feed(index.decode())
    if not any(p.startswith("assets/") and p.endswith(".js") for p in shell.files):
        raise ValueError("not a compiled React entry")
    version = re.search(r'const VERSION = "(aaj-[^"\n]+-[0-9a-f]{8})";', sw)
    if not version:
        raise ValueError("service worker missing stamped version")
    built = sorted(f"./assets/{p.name}" for p in (dist / "assets").iterdir() if p.is_file())
    if not built or sorted(sw_list(sw, "BUILD_ASSETS")) != built:
        raise ValueError("service-worker asset list differs from the files on disk")
    files = sorted(p.relative_to(dist).as_posix() for p in dist.rglob("*")
                   if not any(x.startswith(".") for x in p.relative_to(dist).parts) and p.is_file())
    if not shell.files.issubset(files):
        raise ValueError("index references a missing asset")
    for item in sw_list(sw, "CORE_SHELL") + sw_list(sw, "OPTIONAL_ICONS"):
        if item != "./" and urlsplit(item).path.removeprefix("./") not in files:
            raise ValueError(f"service worker references a missing public file: {item}")
    digest = hashlib.sha256()
    for name in files:
        digest.update(name.encode() + b"\x00" + hashlib.sha256((dist / name).read_bytes()).digest())
    return {"sw_version": version[1], "index_sha256": hashlib.sha256(index).hexdigest(),
            "bundle_sha256": digest.hexdigest(), "precache_assets": len(built)}


def landing_weight(dist: Path) -> dict[str, int]:
    manifest = json.loads((dist / ".vite/manifest.json").read_text(encoding="utf-8"))
    files, visited = {"boot.js"}, set()

    def visit(key):
        if key not in visited:
            visited.add(key)
            entry = manifest[key]
            files.add(entry["file"])
            for dependency in entry.get("imports", []):
                visit(dependency)

    visit("index.html")
    visit("src/pages/LandingPage.tsx")
    chunks = [(dist / p).read_bytes() for p in sorted(files)]
    return {"landing_js_raw_bytes": sum(map(len, chunks)),
            "landing_js_gzip6_bytes": sum(len(gzip.compress(x, compresslevel=6, mtime=0)) for x in chunks)}


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("dist", nargs="?", type=Path, default=Path(__file__).resolve().parents[1] / "frontend/dist")
    cli.add_argument("--landing-weight", action="store_true", help="requires npm run build -- --manifest")
    args = cli.parse_args()
    try:
        data = receipt(args.dist)
        if args.landing_weight:
            data.update(landing_weight(args.dist))
    except (OSError, ValueError, TypeError, KeyError) as e:
        cli.exit(1, f"Release check failed: {e}\n")
    print(json.dumps(data, indent=2, sort_keys=True))
