"""Opt-in real Chromium tests. Build frontend and set AAJ_BROWSER_BIN to a Chromium executable.
Install the playwright Python package. Tests use only FastAPI TestClient, a fresh SQLite
database, synthetic microphone input and a fake speech provider. No external requests.
"""
import os
from pathlib import Path
from urllib.parse import urlsplit

import pytest


@pytest.fixture
def app_page(client):
    if not os.environ.get("AAJ_BROWSER_BIN"):
        pytest.skip("set AAJ_BROWSER_BIN to run the Chromium smoke tests")
    pw = pytest.importorskip("playwright.sync_api")
    root = Path(__file__).resolve().parents[2]
    assert (root / "frontend/dist/index.html").exists(), "Build the production frontend first"
    with pw.sync_playwright() as driver:
        browser = driver.chromium.launch(executable_path=os.environ["AAJ_BROWSER_BIN"], args=[
            "--disable-dev-shm-usage", "--disable-gpu", "--disable-background-networking",
            "--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream",
        ])
        ctx = browser.new_context(viewport={"width": 390, "height": 844},
                                  permissions=["microphone"], service_workers="block")
        def serve(route):
            req = route.request
            u = urlsplit(req.url)
            if u.hostname != "aaj.test":
                route.abort()
                return
            result = client.request(req.method, u.path + ("?" + u.query if u.query else ""),
                                    content=req.post_data_buffer,
                                    headers={k: v for k, v in req.headers.items() if k not in ("host", "content-length")})
            route.fulfill(status=result.status_code, body=result.content, headers={
                k: v for k, v in result.headers.items()
                if k.lower() not in ("transfer-encoding", "content-encoding", "content-length")})
        ctx.route("**/*", serve)
        page = ctx.new_page()
        page.set_default_timeout(6500)
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        try:
            yield page, pw.expect
            assert not errors, errors
        finally:
            browser.close()
