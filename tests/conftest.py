"""Shared fixtures: isolated tmp DB, no Sarvam key (no live spend),
deterministic embedded sample seed unless a test overrides the seed path."""

import os
import sys
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
os.environ.pop("SARVAM_API_KEY", None)
os.environ.pop("DEMO_KILL_SWITCH", None)

from server import app as app_mod  # noqa: E402


@pytest.fixture()
def client(tmp_path, monkeypatch):
    monkeypatch.setenv("AAJ_DB_PATH", str(tmp_path / "aaj-test.db"))
    monkeypatch.setenv("AAJ_SEED_PATH", str(tmp_path / "no-seed.json"))
    monkeypatch.delenv("SARVAM_API_KEY", raising=False)
    monkeypatch.delenv("DEMO_KILL_SWITCH", raising=False)
    monkeypatch.delenv("PER_IP_DAILY_CAP", raising=False)
    monkeypatch.delenv("GLOBAL_DAILY_CAP", raising=False)
    monkeypatch.delenv("DAILY_DEMO_CAP", raising=False)
    app_mod._dub_status_cache.clear()
    with TestClient(app_mod.app) as test_client:
        yield test_client


@pytest.fixture()
def device_a():
    return {"X-Device-Id": "device-aaaa-1111-2222-3333-44445555"}


@pytest.fixture()
def device_b():
    return {"X-Device-Id": "device-bbbb-2222-3333-4444-55556666"}


def make_entry(client, headers, transcript, **extra):
    generation = client.get("/api/entries", headers=headers).json()["generation"]
    resp = client.post("/api/entries/text",
                       json={"transcript": transcript, "delete_generation": generation, **extra},
                       headers=headers)
    assert resp.status_code == 200, resp.text
    return resp.json()["entry"]
