"""Regression tests for the four validated findings (2026-12-26):
photo preview token recoverability, Devanagari Hindi/Marathi choice,
supported-language validation, Dictate missing verbatim transcript.
All mocked; no live Sarvam calls."""

import asyncio
from contextlib import asynccontextmanager, closing
from pathlib import Path

import pytest

from server import app as app_mod
from server import sarvam_client
from tests.test_products import JPEG, generation, mock_docai, post_photo

ROOT = Path(__file__).resolve().parent.parent
APP_JS = (ROOT / "web" / "app.js").read_text(encoding="utf-8")
INDEX = (ROOT / "web" / "index.html").read_text(encoding="utf-8")


@pytest.fixture()
def live(monkeypatch):
    monkeypatch.setenv("SARVAM_API_KEY", "test-key-not-real")
    monkeypatch.delenv("DEMO_KILL_SWITCH", raising=False)


def _confirm(client, headers, body, **extra):
    payload = {
        "transcript": "આજે બા સાથે ચા પીધી.",
        "preview_token": body["preview_token"],
        "delete_generation": body["delete_generation"],
        "language": "gu-IN",
    }
    payload.update(extra)
    return client.post("/api/entries/photo/confirm", json=payload,
                       headers=headers)


def test_photo_confirm_failure_releases_preview_for_retry(
        client, device_a, live, monkeypatch):
    mock_docai(monkeypatch)
    body = post_photo(client, device_a).json()

    async def boom(transcript, live=True):
        raise RuntimeError("analysis exploded")

    original_analyse = app_mod.analyse
    monkeypatch.setattr(app_mod, "analyse", boom)
    with pytest.raises(RuntimeError):
        _confirm(client, device_a, body)
    entries = client.get("/api/entries?include_sample=0",
                         headers=device_a).json()["entries"]
    assert entries == []  # nothing persisted

    # Same preview token retries successfully once analysis recovers.
    # Undo only the failing analysis adapter, not shared test fixtures.
    # undo() would restore the real DB path and transport.
    monkeypatch.setattr(app_mod, "analyse", original_analyse)
    resp = _confirm(client, device_a, body)
    assert resp.status_code == 200, resp.text
    assert resp.json()["entry"]["source"] == "photo"
    # And it is still single-use after a successful save.
    assert _confirm(client, device_a, body).status_code == 409


def test_photo_confirm_insert_failure_releases_preview(
        client, device_a, live, monkeypatch):
    mock_docai(monkeypatch)
    body = post_photo(client, device_a).json()
    real_insert = app_mod.insert_entry
    calls = {"n": 0}

    def flaky_insert(*args, **kwargs):
        calls["n"] += 1
        if calls["n"] == 1:
            raise RuntimeError("db exploded")
        return real_insert(*args, **kwargs)

    monkeypatch.setattr(app_mod, "insert_entry", flaky_insert)
    with pytest.raises(RuntimeError):
        _confirm(client, device_a, body)
    resp = _confirm(client, device_a, body)
    assert resp.status_code == 200, resp.text


def test_photo_stale_reservation_reclaimable_done_is_not(
        client, device_a, live, monkeypatch):
    mock_docai(monkeypatch)
    body = post_photo(client, device_a).json()
    nonce = app_mod._verify_preview_token(
        body["preview_token"], "device-aaaa-1111-2222-3333-44445555",
        body["delete_generation"])
    assert nonce
    # Simulate a crash mid-confirm long ago: stale processing reservation.
    with closing(app_mod._db(isolation_level=None)) as conn:
        app_mod._meta_set(conn, "device-aaaa-1111-2222-3333-44445555", f"photo_nonce:{nonce}",
                          "processing:1:deadbeef")
        conn.commit()
    assert _confirm(client, device_a, body).status_code == 200
    # Done marker blocks reuse.
    assert _confirm(client, device_a, body).status_code == 409


def test_unsupported_language_rejected_everywhere(
        client, device_a, live, monkeypatch):
    mock_docai(monkeypatch)
    gen = generation(client, device_a)
    resp = client.post("/api/entries/text", json={
        "transcript": "hello", "language": "xx-IN",
        "delete_generation": gen}, headers=device_a)
    assert resp.status_code == 422
    assert post_photo(client, device_a, language="xx-IN").status_code == 422
    body = post_photo(client, device_a).json()
    assert _confirm(client, device_a, body,
                    language="xx-IN").status_code == 422
    # The invalid confirm did not burn the preview.
    assert _confirm(client, device_a, body).status_code == 200
    entries = client.get("/api/entries?include_sample=0",
                         headers=device_a).json()["entries"]
    assert all(e["language"] in app_mod.SUPPORTED_LANGS for e in entries)


def test_supported_marathi_and_hindi_typed_entries(client, device_a):
    gen = generation(client, device_a)
    for code in ("mr-IN", "hi-IN"):
        resp = client.post("/api/entries/text", json={
            "transcript": "आज सकाळी आईशी बोलणं झालं", "language": code,
            "delete_generation": gen}, headers=device_a)
        assert resp.status_code == 200, resp.text
        assert resp.json()["entry"]["language"] == code


def test_devanagari_selector_in_frontend():
    assert 'id="devanagariLangSelect"' in INDEX
    assert '<option value="hi-IN">हिन्दी</option>' in INDEX
    assert '<option value="mr-IN">मराठी</option>' in INDEX
    # UI language no longer silently decides Devanagari entries.
    assert 'lang === "mr" ? "mr-IN" : "hi-IN"]' not in APP_JS
    assert "typedEntryLanguage(transcript)" in APP_JS
    assert "isDevanagariDominant" in APP_JS


class _FakeResp:
    status_code = 200

    def __init__(self, payload):
        self._payload = payload

    def json(self):
        return self._payload


def _dictate_with_payload(monkeypatch, payload):
    monkeypatch.setenv("SARVAM_API_KEY", "test-key-not-real")

    async def fake_wav(audio, loudnorm=True):
        return b"RIFF" + b"\x00" * 40 + b"\x01\x00" * 16000

    monkeypatch.setattr(sarvam_client, "_to_wav16k", fake_wav)
    monkeypatch.setattr(sarvam_client, "wav_rms_db", lambda wav: -20.0)

    class FakeClient:
        async def post(self, url, **kw):
            return _FakeResp(payload)

    @asynccontextmanager
    async def fake_cm():
        yield FakeClient()

    monkeypatch.setattr(sarvam_client, "_http_client", fake_cm)
    return asyncio.run(sarvam_client.dictate_clean(b"audio"))


def test_dictate_missing_transcript_is_degraded_not_verbatim(monkeypatch):
    result = _dictate_with_payload(monkeypatch, {
        "text": "Edited clean sentence.", "corrections": [
            {"heard": "a", "wrote": "b", "source": "vocabulary"}],
        "language_code": "en-IN"})
    assert result["text"] == "Edited clean sentence."
    assert result["transcript"] == ""  # never labelled verbatim
    assert result["degraded"] and "Exact words unavailable" in result["degraded"]
    assert result["corrections"] == []


def test_dictate_missing_clean_copy_is_degraded(monkeypatch):
    result = _dictate_with_payload(monkeypatch, {
        "transcript": "um exact words", "language_code": "en-IN"})
    assert result["transcript"] == "um exact words"
    assert result["text"] == "um exact words"
    assert result["degraded"] == "clean copy unavailable"
