"""Regression tests for all P1/P2/P3 findings from the q1 code audit."""
from __future__ import annotations

import asyncio
from contextlib import closing
from datetime import timedelta
import os
import re
from pathlib import Path
import stat
from unittest.mock import AsyncMock, patch

from server import app as app_mod
from server import sarvam_client
from tests.conftest import make_entry

ROOT = Path(__file__).resolve().parent.parent


# ---------------------------------------------------------------------------
# P1 #1: PATCH /api/entries/{id} body-size limit at ASGI ingress
# ---------------------------------------------------------------------------
def test_patch_entry_rejects_oversized_body_at_ingress(client, device_a):
    entry = make_entry(client, device_a, "Short original entry")
    huge = b'{"transcript": "' + (b"a" * (app_mod.MAX_JSON_BODY_BYTES + 1024)) + b'"}'
    r = client.patch(
        f"/api/entries/{entry['id']}",
        content=huge,
        headers={**device_a, "content-type": "application/json"},
    )
    assert r.status_code == 413


# ---------------------------------------------------------------------------
# P1 #2: GET /api/dub/{job_id} kill-switch, feature flag, cache, and quota
# ---------------------------------------------------------------------------
def test_dub_status_enforces_feature_flag_kill_switch_and_cache(client, device_a, monkeypatch):
    monkeypatch.setenv("AAJ_DUB_ENABLED", "1")
    monkeypatch.setenv("SARVAM_API_KEY", "test-key")
    with patch.object(app_mod.sarvam_client, "audio_duration_seconds", new=AsyncMock(return_value=10.0)), \
         patch.object(app_mod.sarvam_client, "dub_create",
                      new=AsyncMock(return_value={"job_id": "job-guard", "upload_url": "https://storage.sarvam.ai/u"})), \
         patch.object(app_mod.sarvam_client, "dub_upload", new=AsyncMock(return_value=True)), \
         patch.object(app_mod.sarvam_client, "dub_start", new=AsyncMock(return_value=True)):
        created = client.post(
            "/api/dub",
            headers=device_a,
            data={"source_lang": "gu-IN", "target_lang": "hi-IN", "consent": "1"},
            files={"audio": ("a.wav", b"RIFFxxxx", "audio/wav")},
        )
    assert created.status_code == 200

    # Kill switch blocks GET /api/dub/{job_id}
    monkeypatch.setenv("DEMO_KILL_SWITCH", "1")
    assert client.get("/api/dub/job-guard", headers=device_a).status_code == 503
    monkeypatch.delenv("DEMO_KILL_SWITCH")

    # Feature flag off blocks GET /api/dub/{job_id}
    monkeypatch.setenv("AAJ_DUB_ENABLED", "0")
    assert client.get("/api/dub/job-guard", headers=device_a).status_code == 503
    monkeypatch.setenv("AAJ_DUB_ENABLED", "1")

    # Rapid polls within 5s hit cache and only call Sarvam once
    with patch.object(app_mod.sarvam_client, "dub_status",
                      new=AsyncMock(return_value={"status": "processing", "progress": 40, "downloads": []})) as mock_st:
        r1 = client.get("/api/dub/job-guard", headers=device_a)
        r2 = client.get("/api/dub/job-guard", headers=device_a)
    assert r1.status_code == 200 and r2.status_code == 200
    assert mock_st.await_count == 1


# ---------------------------------------------------------------------------
# P1 #3: Voice-agent webhook dedup before analyse, non-connected 200, quota
# ---------------------------------------------------------------------------
def test_voice_webhook_non_connected_and_malformed_json_do_not_503(client, monkeypatch):
    monkeypatch.setenv("AAJ_VOICE_AGENT_SECRET", "s3cret-test")
    h = {"x-aaj-webhook-secret": "s3cret-test"}

    # Non-connected event without device_id -> 200 saved: False (not 503)
    r_ring = client.post("/api/voice-agent/webhook", json={"status": "ringing"}, headers=h)
    assert r_ring.status_code == 200
    assert r_ring.json() == {"ok": True, "saved": False}

    # Malformed JSON -> 422 (not 503)
    r_bad = client.post("/api/voice-agent/webhook", content=b"{not-json",
                        headers={**h, "content-type": "application/json"})
    assert r_bad.status_code == 422

    # Connected event with invalid device_id -> 422 (not 503)
    r_dev = client.post("/api/voice-agent/webhook",
                        json={"status": "connected", "webhook_config": {"metadata": {"device_id": "short"}}},
                        headers=h)
    assert r_dev.status_code == 422


def test_voice_webhook_dedups_before_analyse_and_respects_global_quota(client, device_a, monkeypatch):
    monkeypatch.setenv("AAJ_VOICE_AGENT_SECRET", "s3cret-test")
    monkeypatch.setenv("SARVAM_API_KEY", "test-key")
    monkeypatch.setenv("GLOBAL_DAILY_CAP", "1")
    h = {"x-aaj-webhook-secret": "s3cret-test"}
    payload = {
        "status": "connected",
        "attempt_id": "att-dedup-1",
        "webhook_config": {"metadata": {"device_id": device_a["X-Device-Id"]}},
        "interaction_transcript": [{"role": "user", "text": "Had a peaceful evening walk"}],
    }
    calls = []

    async def fake_analyse(text, live):
        calls.append(live)
        return app_mod.heuristic.heuristic_analysis(text)

    with patch.object(app_mod, "analyse", new=fake_analyse):
        r1 = client.post("/api/voice-agent/webhook", json=payload, headers=h)
        r2 = client.post("/api/voice-agent/webhook", json=payload, headers=h)
        # Second distinct call exceeds global daily cap=1 -> degrades to heuristic (live=False)
        payload2 = {**payload, "attempt_id": "att-dedup-2"}
        r3 = client.post("/api/voice-agent/webhook", json=payload2, headers=h)

    assert r1.status_code == 200 and r1.json()["saved"] is True
    assert r2.status_code == 200 and r2.json()["deduped"] is True
    assert r2.json()["entry_id"] == r1.json()["entry_id"]
    assert r3.status_code == 200 and r3.json()["saved"] is True
    # First call ran live=True, duplicate skipped analyse(), third degraded to live=False
    assert calls == [True, False]


# ---------------------------------------------------------------------------
# P1 #4: Sample entry embeddings shared under SAMPLE_DEVICE without thrashing
# ---------------------------------------------------------------------------
def test_semantic_sample_embeddings_do_not_thrash_across_devices(client, device_a, device_b, monkeypatch):
    monkeypatch.setenv("SARVAM_API_KEY", "test-key")

    async def fake_embed(texts):
        return [[1.0, 0.0] for _ in texts]

    with patch.object(app_mod.sarvam_client, "embed_texts", new=AsyncMock(side_effect=fake_embed)) as mock:
        r_a = client.post("/api/search/semantic", json={"consent": True, "query": "chai", "include_sample": 1}, headers=device_a)
        assert r_a.status_code == 200 and r_a.json()["mode"] == "semantic"
        calls_after_a = mock.await_count
        assert calls_after_a == 2  # query + sample batch

        # Device B searches with include_sample=1: sample vectors should already be cached!
        r_b = client.post("/api/search/semantic", json={"consent": True, "query": "chai", "include_sample": 1}, headers=device_b)
        assert r_b.status_code == 200 and r_b.json()["mode"] == "semantic"
        assert mock.await_count == calls_after_a + 1  # only query embedded, 0 doc batches

        # Device B deletes all its entries -> sample embeddings remain intact
        assert client.delete("/api/entries", headers=device_b).status_code == 200
        r_a2 = client.post("/api/search/semantic", json={"consent": True, "query": "chai", "include_sample": 1}, headers=device_a)
        assert r_a2.status_code == 200
        assert mock.await_count == calls_after_a + 2  # still only query embedded


# ---------------------------------------------------------------------------
# P2 #5: PATCH entry preserves Marathi (mr-IN) and clears stale clean_copy
# ---------------------------------------------------------------------------
def test_patch_entry_preserves_marathi_and_clears_clean_copy(client, device_a):
    r = client.post(
        "/api/entries/text",
        headers=device_a,
        json={
            "transcript": "आज मी मित्रांसोबत चहा घेतला.",
            "language": "mr-IN",
            "delete_generation": 0,
            "source": "dictate",
            "clean_copy": "आज मी मित्रांसोबत चहा घेतला!",
            "clean_corrections": [{"heard": "चहा", "wrote": "चहा!", "source": "dictate"}],
        },
    )
    assert r.status_code == 200
    entry = r.json()["entry"]
    assert entry["language"] == "mr-IN"
    assert entry["clean_copy"] == "आज मी मित्रांसोबत चहा घेतला!"

    patched = client.patch(
        f"/api/entries/{entry['id']}",
        headers=device_a,
        json={"transcript": "आज मी मित्रांसोबत कॉफी घेतली.", "expected_revision": entry["revision"]},
    )
    assert patched.status_code == 200
    updated = patched.json()["entry"]
    assert updated["language"] == "mr-IN"
    assert updated["clean_copy"] == ""
    assert updated["clean_corrections"] == []


# ---------------------------------------------------------------------------
# P2 #7: X-Forwarded-For rightmost hop prevents leftmost-IP spoofing
# ---------------------------------------------------------------------------
def test_trusted_proxy_uses_rightmost_forwarded_for(client, device_a, monkeypatch):
    monkeypatch.setenv("TRUST_PROXY", "1")
    monkeypatch.setenv("SARVAM_API_KEY", "test-key")
    monkeypatch.setenv("PER_IP_DAILY_CAP", "1")
    with patch.object(app_mod, "analyse", new=AsyncMock(return_value=app_mod.heuristic.heuristic_analysis("hi"))):
        r1 = client.post(
            "/api/entries/text",
            headers={**device_a, "X-Forwarded-For": "1.1.1.1, 203.0.113.5"},
            json={"transcript": "First note", "delete_generation": 0},
        )
        # Attacker changes leftmost spoofed IP, proxy still appends 203.0.113.5
        r2 = client.post(
            "/api/entries/text",
            headers={**device_a, "X-Forwarded-For": "2.2.2.2, 203.0.113.5"},
            json={"transcript": "Second note", "delete_generation": 0},
        )
    assert r1.status_code == 200 and "warning" not in r1.json()
    assert r2.status_code == 200 and "Daily live limit" in r2.json().get("warning", "")


# ---------------------------------------------------------------------------
# P2 #8: SQLite WAL/SHM sidecar files tightened to 0600
# ---------------------------------------------------------------------------
def test_sqlite_wal_and_shm_permissions_are_owner_only(client, device_a):
    make_entry(client, device_a, "Trigger WAL creation")
    db_path = app_mod._db_path().resolve()
    wal_path = Path(f"{db_path}-wal")
    shm_path = Path(f"{db_path}-shm")
    # Simulate loose permissions on sidecars, then open _db()
    for p in (wal_path, shm_path):
        if p.exists():
            os.chmod(p, 0o644)
    with closing(app_mod._db()):
        pass
    for p in (db_path, wal_path, shm_path):
        if p.exists():
            assert stat.S_IMODE(p.stat().st_mode) == 0o600


# ---------------------------------------------------------------------------
# P2 #9: Whitespace-only semantic search rejected with 422
# ---------------------------------------------------------------------------
def test_semantic_search_rejects_whitespace_only_query(client, device_a, monkeypatch):
    monkeypatch.setenv("SARVAM_API_KEY", "test-key")
    with patch.object(app_mod.sarvam_client, "embed_texts", new=AsyncMock()) as mock:
        r = client.post("/api/search/semantic", json={"consent": True, "query": "   \t\n  "}, headers=device_a)
    assert r.status_code == 422
    mock.assert_not_awaited()


# ---------------------------------------------------------------------------
# P2 #10: dub_upload / dub_status SSRF URL allowlist
# ---------------------------------------------------------------------------
def test_dub_storage_url_validation_blocks_unsafe_hosts():
    assert sarvam_client._is_safe_storage_url("https://sarvamstorage.blob.core.windows.net/c/f?sig=1")
    assert sarvam_client._is_safe_storage_url("https://files.sarvam.ai/dub/out.wav")
    assert not sarvam_client._is_safe_storage_url("http://files.sarvam.ai/dub/out.wav")
    assert not sarvam_client._is_safe_storage_url("https://127.0.0.1/secret")
    assert not sarvam_client._is_safe_storage_url("https://169.254.169.254/latest/meta-data/")
    assert not sarvam_client._is_safe_storage_url("https://localhost/admin")
    assert not sarvam_client._is_safe_storage_url("https://evil.example.com/upload")
    assert not sarvam_client._is_safe_storage_url("https://user:pass@files.sarvam.ai/dub/out.wav")
    assert asyncio.run(sarvam_client.dub_upload("https://127.0.0.1/x", b"abc", "audio/wav")) is False


# ---------------------------------------------------------------------------
# P2 #11: Voice Agent call reserves slot before burning 20 quota units
# ---------------------------------------------------------------------------
def test_voice_call_rate_limit_does_not_burn_quota(client, device_a, monkeypatch):
    monkeypatch.setenv("SARVAM_API_KEY", "test-key")
    monkeypatch.setenv("AAJ_VOICE_AGENT_CALL_ENABLED", "1")
    monkeypatch.setenv("AAJ_VOICE_AGENT_ORG_ID", "org")
    monkeypatch.setenv("AAJ_VOICE_AGENT_WORKSPACE_ID", "ws")
    monkeypatch.setenv("AAJ_VOICE_AGENT_SECRET", "sec")
    monkeypatch.setenv("AAJ_VOICE_AGENT_CALL_TOKEN", "tok")
    monkeypatch.setenv("AAJ_VOICE_AGENT_ALLOWED_PHONES", "+919999999999")
    monkeypatch.setenv("AAJ_VOICE_AGENT_CALL_TEMPLATE_JSON", '{"user": "{phone}"}')
    monkeypatch.setenv("PER_IP_DAILY_CAP", "30")
    headers = {**device_a, "X-Aaj-Call-Token": "tok"}
    with patch.object(app_mod.sarvam_client, "voice_agent_call",
                      new=AsyncMock(return_value={"attempt_id": "a1"})):
        r1 = client.post("/api/voice-agent/call", headers=headers,
                         json={"phone": "+919999999999", "consent": True})
        r2 = client.post("/api/voice-agent/call", headers=headers,
                         json={"phone": "+919999999999", "consent": True})
    assert r1.status_code == 200
    assert r2.status_code == 429
    # Only 20 units should be charged, not 40
    with closing(app_mod._db()) as conn:
        row = conn.execute(
            "SELECT count FROM quota_counters WHERE bucket='live:__global__'"
        ).fetchone()
    assert row is not None and row[0] == 20


# ---------------------------------------------------------------------------
# P3 #3 & #5: Metadata pruning & duration_ms bounds
# ---------------------------------------------------------------------------
def test_duration_ms_bounds_and_metadata_pruning(client, device_a):
    r_neg = client.post(
        "/api/entries/text",
        headers=device_a,
        json={"transcript": "hello", "delete_generation": 0, "duration_ms": -5},
    )
    assert r_neg.status_code == 422

    r_huge = client.post(
        "/api/entries/text",
        headers=device_a,
        json={"transcript": "hello", "delete_generation": 0, "duration_ms": 999_999},
    )
    assert r_huge.status_code == 422

    # Insert an expired photo_nonce and verify _reserve_preview_nonce prunes it
    dev = device_a["X-Device-Id"]
    with closing(app_mod._db()) as conn:
        app_mod._meta_set(conn, dev, "photo_nonce:deadbeef000000000000000000000000", "done:100")
        conn.commit()
    res = app_mod._reserve_preview_nonce(dev, "11111111111111111111111111111111")
    assert res is not None
    with closing(app_mod._db()) as conn:
        assert app_mod._meta_get(conn, dev, "photo_nonce:deadbeef000000000000000000000000") is None


# ---------------------------------------------------------------------------
# Frontend hygiene checks (P2 #6, #9, #10 & P3 #1, #2, #4)
# ---------------------------------------------------------------------------
def test_frontend_audit_fixes_present():
    index_html = (ROOT / "web" / "index.html").read_text(encoding="utf-8")
    app_js = (ROOT / "web" / "app.js").read_text(encoding="utf-8")
    assert "arm.kingfisher-typhon.ts.net" not in app_js
    sw = (ROOT / "web" / "sw.js").read_text(encoding="utf-8")
    version = re.search(r'const VERSION = "aaj-([0-9]+-v[0-9]+)";', sw)
    assert version and f"logo.png?v={version[1]}" in app_js and f"logo.png?v={version[1]}" in sw
    assert 'id="dubPanel" hidden' in index_html
    assert "language: local.language" in app_js
    assert "discardPhotoPreview();" in app_js
    assert "loadSearchResults" in app_js
    assert "applyFeatureFlags" in app_js
    # All 11 languages present in photo and dub dropdowns
    for select_id in ("photoLangSelect", "dubSourceLang", "dubTargetLang"):
        start = index_html.index(f'id="{select_id}"')
        end = index_html.index("</select>", start)
        snippet = index_html[start:end]
        for code in app_mod.SUPPORTED_LANGS:
            assert f'value="{code}"' in snippet, f"{code} missing from {select_id}"
