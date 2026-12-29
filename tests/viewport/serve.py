#!/usr/bin/env python3
"""Read-only viewport lab; run separately from Aaj. No diary DB, keys or upstream.
Build frontend first, then run "python tests/viewport/serve.py". Visit the printed
loopback URL in a real browser to inspect actual Aaj at 320, 390 or 1280 CSS pixels.
"""
import json
import mimetypes
from datetime import datetime, timezone, timedelta
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit

HERE = Path(__file__).resolve().parent
DIST = HERE.parents[1] / "frontend" / "dist"
CSP = ("default-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self'; "
       "connect-src 'self'; img-src 'self' data:; frame-src 'self'; worker-src 'none'; "
       "object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'self'")
DATE = datetime.now(timezone(timedelta(hours=5, minutes=30))).date().isoformat()
ENTRY = dict(id="qa-public-fixture", transcript="દાદી સાથે ચા પીધી. पापा के साथ चाय पी। একসঙ্গে চা খেলাম। சேர்ந்து தேநீர் குடித்தோம்.",
             title="ચા · चाय · চা · தேநீர்", entry_date=DATE, created_at=DATE + "T09:00:00Z",
             language="gu-IN", mood="calm", is_sample=True, source="text",
             people=[dict(name="દાદી", quote="દાદી સાથે ચા પીધી.")],
             themes=[dict(name="ચા", quote="ચા પીધી.")])
READS = {"/health": dict(status="ok", sarvam_configured=False),
         "/api/entries": dict(entries=[ENTRY], generation=0, total=1),
         "/api/entries/generation": dict(generation=0), "/api/prompts": dict(prompts=[]),
         "/api/insights": dict(entry_count=1, mood_series=[dict(date=DATE, mood="calm", mood_score=1, count=1)])}


class Fixture(BaseHTTPRequestHandler):
    def send_bytes(self, data, kind, code=200):
        value = data.encode() if isinstance(data, str) else data
        self.send_response(code)
        self.send_header("Content-Type", kind)
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Security-Policy", CSP)
        self.send_header("Permissions-Policy", "microphone=(), camera=(), geolocation=()")
        self.send_header("Content-Length", str(len(value)))
        self.end_headers()
        self.wfile.write(value)

    def do_GET(self):
        path = urlsplit(self.path).path
        if path in {"/qa", "/qa.js"}:
            name = "index.html" if path == "/qa" else "runner.js"
            return self.send_bytes((HERE / name).read_bytes(),
                                   "text/html; charset=utf-8" if path == "/qa" else "text/javascript")
        if path in READS:
            return self.send_bytes(json.dumps(READS[path]), "application/json")
        if path in {"/", "/landing", "/landing.html"}:
            return self.send_bytes((DIST / "index.html").read_bytes(), "text/html; charset=utf-8")
        if not (path.startswith("/assets/") or path in {"/boot.js", "/icon.svg", "/manifest.webmanifest",
            "/logo-nav-dark.svg", "/logo-nav-light.svg", "/logo-mark-light.svg", "/logo-mark-dark.svg",
            "/logo-nav.png", "/logo.png", "/icon-192.png", "/icon-512.png", "/icon-maskable-512.png"}):
            return self.send_bytes("Not part of the read-only fixture.", "text/plain", 404)
        candidate = (DIST / path.lstrip("/")).resolve()
        if not candidate.is_relative_to(DIST.resolve()) or not candidate.is_file():
            return self.send_bytes("Missing asset", "text/plain", 404)
        return self.send_bytes(candidate.read_bytes(), mimetypes.guess_type(candidate.name)[0] or "application/octet-stream")

    def log_message(self, *_):
        pass  # never log simulated storage or request headers


if __name__ == "__main__":
    if not (DIST / "index.html").exists():
        raise SystemExit("Build frontend first: npm ci && npm run build")
    server = ThreadingHTTPServer(("127.0.0.1", 0), Fixture)
    print(f"http://127.0.0.1:{server.server_port}/qa", flush=True)
    server.serve_forever()
