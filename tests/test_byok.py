"""Tests for Bring-Your-Own-Key (BYOK) Sarvam AI support and mood i18n keys."""

from pathlib import Path
import httpx
import pytest

from server import sarvam_client

ROOT = Path(__file__).resolve().parent.parent


def test_health_reports_byok_and_isolates_request_key(client, monkeypatch):
    monkeypatch.delenv("SARVAM_API_KEY", raising=False)

    # Without server key or BYOK header
    r0 = client.get("/health")
    assert r0.status_code == 200
    d0 = r0.json()
    assert d0["key_configured"] is False
    assert d0["server_key_configured"] is False
    assert d0["byok_enabled"] is True
    assert d0["byok_active"] is False

    # With BYOK header -> active for this request only
    r1 = client.get("/health", headers={"X-Sarvam-Api-Key": "demo-byok-test-12345678"})
    assert r1.status_code == 200
    d1 = r1.json()
    assert d1["key_configured"] is True
    assert d1["server_key_configured"] is False
    assert d1["byok_active"] is True

    # Next request without header must NOT see the previous request's key
    r2 = client.get("/health")
    assert r2.status_code == 200
    d2 = r2.json()
    assert d2["key_configured"] is False
    assert d2["byok_active"] is False


def test_malformed_byok_header_rejected(client, monkeypatch):
    monkeypatch.delenv("SARVAM_API_KEY", raising=False)

    # Too short
    assert client.get("/health", headers={"X-Sarvam-Api-Key": "short"}).status_code == 400
    # Contains whitespace
    assert client.get("/health", headers={"X-Sarvam-Api-Key": "bad key with spaces"}).status_code == 400


def test_byok_key_verify_endpoint(client, monkeypatch):
    monkeypatch.delenv("SARVAM_API_KEY", raising=False)
    dev = {"X-Device-Id": "22222222-3333-4444-8555-666666666666"}

    # No key configured
    r_none = client.post("/api/key/verify", headers=dev)
    assert r_none.status_code == 200
    assert r_none.json()["ok"] is False

    # Mock Sarvam /translate to verify the exact BYOK key is forwarded
    seen_keys = []

    class DummyClient:
        async def post(self, url, headers=None, json=None, timeout=None):
            seen_keys.append((headers or {}).get("api-subscription-key"))
            if seen_keys[-1] == "demo-valid-user-9999":
                return httpx.Response(200, json={"translated_text": "नमस्ते"})
            return httpx.Response(401, json={"detail": "unauthorized"})

    from contextlib import asynccontextmanager

    @asynccontextmanager
    async def fake_http_client():
        yield DummyClient()

    monkeypatch.setattr(sarvam_client, "_http_client", fake_http_client)

    r_ok = client.post(
        "/api/key/verify",
        headers={**dev, "X-Sarvam-Api-Key": "demo-valid-user-9999"},
    )
    assert r_ok.status_code == 200
    assert r_ok.json()["ok"] is True
    assert r_ok.json()["byok_active"] is True

    r_bad = client.post(
        "/api/key/verify",
        headers={**dev, "X-Sarvam-Api-Key": "demo-invalid-user-0000"},
    )
    assert r_bad.status_code == 200
    assert r_bad.json()["ok"] is False
    assert seen_keys == ["demo-valid-user-9999", "demo-invalid-user-0000"]


def test_byok_bypasses_host_daily_quota(client, monkeypatch):
    monkeypatch.delenv("SARVAM_API_KEY", raising=False)
    monkeypatch.setenv("PER_IP_DAILY_CAP", "0")
    monkeypatch.setenv("GLOBAL_DAILY_CAP", "0")
    dev = {"X-Device-Id": "33333333-4444-4555-8666-777777777777"}

    # Mock Sarvam chat analysis so text entry runs live path with BYOK key
    async def fake_chat_json(*args, **kwargs):
        assert sarvam_client.get_api_key() == "demo-byok-quota-1234"
        return {
            "title": "Quiet evening",
            "summary": "Peaceful walk after dinner.",
            "mood_label": "calm",
            "mood_score": 0.4,
            "people": [],
            "themes": [],
            "wins": [],
            "intentions": [],
        }

    monkeypatch.setattr(sarvam_client, "chat_json", fake_chat_json)

    gen = client.get("/api/entries/generation", headers=dev).json()["generation"]
    r = client.post(
        "/api/entries/text",
        headers={**dev, "X-Sarvam-Api-Key": "demo-byok-quota-1234"},
        json={
            "transcript": "Took a quiet walk after dinner.",
            "language": "en-IN",
            "delete_generation": gen,
        },
    )
    assert r.status_code == 200, r.text
    assert r.json()["entry"]["title"] == "Quiet evening"


def test_mood_label_keys_present_in_all_ui_languages():
    packs = sorted((ROOT / "frontend" / "src" / "data" / "i18n").glob("*.ts"))
    i18n_text = "".join(p.read_text(encoding="utf-8") for p in packs)
    for key in (
        "moodGood",
        "moodCalm",
        "moodMixed",
        "moodHeavy",
        "byokBannerText",
        "byokBannerBtn",
        "byokTitle",
        "byokStatusOwn",
        "byokStatusServer",
        "byokStatusNeeded",
        "byokBody",
        "byokInputPh",
        "byokInputAria",
        "byokShowAria",
        "byokHideAria",
        "byokSave",
        "byokTest",
        "byokChecking",
        "byokRemove",
        "byokGetKey",
        "byokErrEmpty",
        "byokErrInvalid",
        "byokSavedMsg",
        "byokSavedToast",
        "byokVerifiedMsg",
        "byokRejectedMsg",
        "byokVerifiedToast",
        "byokVerifyErr",
        "byokRemovedMsg",
        "byokRemovedToast",
        "personMergePh",
        "personMergeAria",
        "personMerging",
        "personMergeErr",
    ):
        # All 11 UI languages (en, gu, hi, mr, bn, ta, te, kn, ml, pa, od) must define each key
        assert i18n_text.count(f"{key}:") == 11, f"Expected 11 definitions for {key}"


def test_key_verify_never_burns_server_key(client, monkeypatch):
    monkeypatch.setenv("SARVAM_API_KEY", "server-key-should-not-be-used")
    calls = []

    async def fake_verify(*args, **kwargs):
        calls.append(1)
        return True, "verified"

    monkeypatch.setattr(sarvam_client, "verify_api_key", fake_verify)
    dev = {"X-Device-Id": "44444444-5555-4666-8777-888888888888"}
    r = client.post("/api/key/verify", headers=dev)
    assert r.status_code == 200
    assert r.json()["ok"] is False
    assert r.json()["byok_active"] is False
    assert calls == []


def test_key_verify_kill_switch_and_quota(client, monkeypatch):
    monkeypatch.delenv("SARVAM_API_KEY", raising=False)
    calls = []

    async def fake_verify(*args, **kwargs):
        calls.append(1)
        return True, "verified"

    monkeypatch.setattr(sarvam_client, "verify_api_key", fake_verify)
    dev = {
        "X-Device-Id": "55555555-6666-4777-8888-999999999999",
        "X-Sarvam-Api-Key": "demo-byok-verify-1234",
    }

    monkeypatch.setenv("DEMO_KILL_SWITCH", "1")
    assert client.post("/api/key/verify", headers=dev).status_code == 503
    assert calls == []

    monkeypatch.setenv("DEMO_KILL_SWITCH", "0")
    monkeypatch.setenv("AAJ_KEY_VERIFY_DAILY_CAP", "1")
    assert client.post("/api/key/verify", headers=dev).json()["ok"] is True
    assert client.post("/api/key/verify", headers=dev).status_code == 429
    assert calls == [1]
