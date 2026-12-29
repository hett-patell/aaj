"""Shared fixtures: isolated tmp DB, no Sarvam key (no live spend),
deterministic embedded sample seed unless a test overrides the seed path."""

import os
import sys
from pathlib import Path

import pytest
import httpx
from fastapi.testclient import TestClient

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
os.environ.pop("SARVAM_API_KEY", None)
os.environ.pop("DEMO_KILL_SWITCH", None)

from server import app as app_mod  # noqa: E402


def install_mock_http(monkeypatch):
    """No default HTTP transport, proxy, hostname resolution or real provider in tests."""
    monkeypatch.setattr(app_mod.sarvam_client,"BASE_URL","https://fixture.invalid")
    def deny(self, request):
        raise httpx.ConnectError("External network disabled for tests",request=request)
    async def deny_async(self,request):
        raise httpx.ConnectError("External network disabled for tests",request=request)
    monkeypatch.setattr(httpx.HTTPTransport,"handle_request",deny)
    monkeypatch.setattr(httpx.AsyncHTTPTransport,"handle_async_request",deny_async)
    original=httpx.AsyncClient.__init__
    def local_only(self,*args,**kwargs):
        if kwargs.get("transport") is None: kwargs["transport"]=httpx.MockTransport(lambda r:httpx.Response(503))
        kwargs["trust_env"]=False
        original(self,*args,**kwargs)
    monkeypatch.setattr(httpx.AsyncClient,"__init__",local_only)


@pytest.fixture(autouse=True)
def only_mock_http(monkeypatch):
    monkeypatch.delenv("AAJ_DB_EXPECTED_ID", raising=False)
    install_mock_http(monkeypatch)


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
    app_mod.storage.provision_new(app_mod._db_path(), app_mod._ensure_schema, app_mod._restrict_sqlite_permissions)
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
