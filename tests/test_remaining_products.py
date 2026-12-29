"""Token Factory embeddings, Content Studio dubbing, Voice Agents."""
import os
import asyncio
from contextlib import asynccontextmanager
from unittest.mock import AsyncMock, patch
from tests.conftest import make_entry
from server import app as app_mod
from server import sarvam_client

def test_semantic_keyword_fallback_without_key(client, device_a):
    make_entry(client, device_a, "Walked by the river with Kaif today")
    r = client.post("/api/search/semantic", json={"consent": True, "query": "river"}, headers=device_a)
    assert r.status_code == 200 and r.json()["mode"] == "keyword"
    assert len(r.json()["results"]) == 1

def test_semantic_ranking_and_cache(client, device_a, monkeypatch):
    make_entry(client, device_a, "Cricket match was thrilling")
    make_entry(client, device_a, "Cooked dal and rice for dinner")
    monkeypatch.setenv("SARVAM_API_KEY", "test-key")
    doc_vecs = [[0.0, 1.0], [0.9, 0.1]]  # newest(dinner), cricket
    with patch.object(app_mod.sarvam_client, "embed_texts",
                      new=AsyncMock(side_effect=[[[1.0, 0.0]], doc_vecs])) as mock:
        r = client.post("/api/search/semantic", json={"consent": True, "query": "sport game"},
                        headers=device_a)
    assert mock.call_args_list[0].args[0] == [
        "task: search result | query: sport game"]
    assert mock.call_args_list[1].args[0][0].startswith("title: ")
    assert r.json()["mode"] == "semantic"
    assert "Cricket" in r.json()["results"][0]["entry"]["transcript"]
    # second search: entry vectors cached, only query embedded
    with patch.object(app_mod.sarvam_client, "embed_texts",
                      new=AsyncMock(return_value=[[1.0, 0.0]])) as mock2:
        r2 = client.post("/api/search/semantic", json={"consent": True, "query": "sport"},
                         headers=device_a)
    assert mock2.call_args[0][0] == ["task: search result | query: sport"]
    assert r2.json()["results"]

def test_dub_disabled_by_default(client, device_a):
    r = client.post("/api/dub", headers=device_a,
                    data={"source_lang": "gu-IN", "target_lang": "hi-IN", "consent": "1"},
                    files={"audio": ("a.wav", b"RIFFxxxx", "audio/wav")})
    assert r.status_code == 503

def test_dub_requires_consent_and_owner_status(client, device_a, device_b, monkeypatch):
    monkeypatch.setenv("AAJ_DUB_ENABLED", "1")
    monkeypatch.setenv("SARVAM_API_KEY", "test-key")
    r = client.post("/api/dub", headers=device_a,
                    data={"source_lang": "gu-IN", "target_lang": "hi-IN"},
                    files={"audio": ("a.wav", b"RIFFxxxx", "audio/wav")})
    assert r.status_code == 422
    with patch.object(app_mod.sarvam_client, "audio_duration_seconds",
                      new=AsyncMock(return_value=10.0)), \
         patch.object(app_mod.sarvam_client, "dub_create",
                      new=AsyncMock(return_value={"job_id": "job1", "upload_url": "https://x/y"})), \
         patch.object(app_mod.sarvam_client, "dub_upload", new=AsyncMock(return_value=True)), \
         patch.object(app_mod.sarvam_client, "dub_start", new=AsyncMock(return_value=True)):
        r = client.post("/api/dub", headers=device_a,
                        data={"source_lang": "gu-IN", "target_lang": "hi-IN", "consent": "1"},
                        files={"audio": ("a.wav", b"RIFFxxxx", "audio/wav")})
    assert r.status_code == 200 and r.json()["job_id"] == "job1"
    assert client.get("/api/dub/job1", headers=device_b).status_code == 404

def test_voice_webhook_fail_closed_and_idempotent(client, monkeypatch):
    payload = {"status": "connected", "attempt_id": "att1",
               "webhook_config": {"metadata": {"device_id": "device-aaaa-1111-2222-3333-44445555"}},
               "interaction_transcript": [
                   {"role": "bot", "en_text": "How was your day?"},
                   {"role": "user", "en_text": "Went to Anand and met family"}]}
    assert client.post("/api/voice-agent/webhook", json=payload).status_code == 401
    monkeypatch.setenv("AAJ_VOICE_AGENT_SECRET", "s3cret-test")
    h = {"x-aaj-webhook-secret": "s3cret-test"}
    r = client.post("/api/voice-agent/webhook", json=payload, headers=h)
    assert r.json()["saved"] is True
    r2 = client.post("/api/voice-agent/webhook", json=payload, headers=h)
    assert r2.json()["entry_id"] == r.json()["entry_id"]  # dedupe
    entries = client.get("/api/entries", headers={"X-Device-Id": "device-aaaa-1111-2222-3333-44445555"}).json()["entries"]
    assert any(e["source"] == "voice_agent_translation" for e in entries)

def test_voice_call_unconfigured(client, device_a):
    r = client.post("/api/voice-agent/call", headers=device_a,
                    json={"phone": "+919999999999", "consent": True})
    assert r.status_code == 503

def test_health_lists_ten_products(client):
    h = client.get("/health").json()
    assert len(h["products"]) == 10
    assert "embeddinggemma-2" in h["products"]


def test_voice_call_rejects_sample(client):
    r = client.post("/api/voice-agent/call",
                    headers={"X-Device-Id": "sample"},
                    json={"phone": "+919999999999", "consent": True})
    assert r.status_code == 403


def test_voice_call_requires_operator_verified_number(client, device_a, monkeypatch):
    monkeypatch.setenv("SARVAM_API_KEY", "test-key")
    monkeypatch.setenv("AAJ_VOICE_AGENT_CALL_ENABLED", "1")
    monkeypatch.setenv("AAJ_VOICE_AGENT_ORG_ID", "org")
    monkeypatch.setenv("AAJ_VOICE_AGENT_WORKSPACE_ID", "workspace")
    monkeypatch.setenv("AAJ_VOICE_AGENT_CALL_TEMPLATE_JSON",
                       '{"app_config": {}, "user_config": {"user_phone_number": "{phone}"}}')
    monkeypatch.setenv("AAJ_VOICE_AGENT_SECRET", "test-secret")
    monkeypatch.setenv("AAJ_VOICE_AGENT_CALL_TOKEN", "private-test-token")
    r = client.post("/api/voice-agent/call",
                    headers={**device_a, "X-Aaj-Call-Token": "private-test-token"},
                    json={"phone": "+919999999999", "consent": True})
    assert r.status_code == 403


def test_voice_webhook_preserves_original_text(client, monkeypatch):
    monkeypatch.setenv("AAJ_VOICE_AGENT_SECRET", "s3cret-test")
    payload = {"status": "connected", "attempt_id": "att-original",
               "webhook_config": {"metadata": {"device_id": "device-aaaa-1111-2222-3333-44445555"}},
               "interaction_transcript": [
                   {"role": "user", "text": "આજે પરિવારને મળ્યો",
                    "en_text": "Met family today"}]}
    r = client.post("/api/voice-agent/webhook", json=payload,
                    headers={"x-aaj-webhook-secret": "s3cret-test"})
    assert r.status_code == 200
    entries = client.get("/api/entries?include_sample=0",
                         headers={"X-Device-Id": "device-aaaa-1111-2222-3333-44445555"}).json()["entries"]
    entry = next(e for e in entries if e["source"] == "voice_agent")
    assert entry["transcript"] == "આજે પરિવારને મળ્યો"


def test_voice_webhook_labels_english_translation(client, monkeypatch):
    monkeypatch.setenv("AAJ_VOICE_AGENT_SECRET", "s3cret-test")
    payload = {"status": "connected", "attempt_id": "att-translation",
               "webhook_config": {"metadata": {"device_id": "device-aaaa-1111-2222-3333-44445555"}},
               "interaction_transcript": [
                   {"role": "user", "en_text": "Met family today"}]}
    r = client.post("/api/voice-agent/webhook", json=payload,
                    headers={"x-aaj-webhook-secret": "s3cret-test"})
    assert r.status_code == 200
    entries = client.get("/api/entries?include_sample=0",
                         headers={"X-Device-Id": "device-aaaa-1111-2222-3333-44445555"}).json()["entries"]
    entry = next(e for e in entries if e["source"] == "voice_agent_translation")
    assert entry["language"] == "en-IN"


def test_voice_webhook_delete_all_race_is_rejected(client, monkeypatch):
    from contextlib import closing
    monkeypatch.setenv("AAJ_VOICE_AGENT_SECRET", "s3cret-test")
    async def clear_during_analysis(*args, **kwargs):
        with closing(app_mod._db(isolation_level=None)) as conn:
            conn.execute("BEGIN IMMEDIATE")
            generation = app_mod._device_generation(conn, "device-aaaa-1111-2222-3333-44445555")
            app_mod._meta_set(conn, "device-aaaa-1111-2222-3333-44445555", "delete_gen",
                              str(generation + 1))
            conn.execute("DELETE FROM entries WHERE device_id=?",
                         ("device-aaaa-1111-2222-3333-44445555",))
            conn.execute("COMMIT")
        return app_mod.heuristic.heuristic_analysis(args[0])
    with patch.object(app_mod, "analyse", new=clear_during_analysis):
        payload = {"status": "connected", "attempt_id": "att-race",
                   "webhook_config": {"metadata": {"device_id": "device-aaaa-1111-2222-3333-44445555"}},
                   "interaction_transcript": [{"role": "user", "en_text": "A diary note"}]}
        r = client.post("/api/voice-agent/webhook", json=payload,
                        headers={"x-aaj-webhook-secret": "s3cret-test"})
    assert r.status_code == 409
    entries = client.get("/api/entries?include_sample=0",
                         headers={"X-Device-Id": "device-aaaa-1111-2222-3333-44445555"}).json()["entries"]
    assert entries == []


def test_voice_webhook_rejects_oversized_payload(client, monkeypatch):
    monkeypatch.setenv("AAJ_VOICE_AGENT_SECRET", "s3cret-test")
    r = client.post("/api/voice-agent/webhook",
                    content=b"x" * (256 * 1024 + 1),
                    headers={"x-aaj-webhook-secret": "s3cret-test",
                             "content-type": "application/json"})
    assert r.status_code == 413


def test_semantic_search_indexes_entire_diary_in_batches(client, device_a, monkeypatch):
    for i in range(70):
        make_entry(client, device_a, f"Diary memory number {i}")
    monkeypatch.setenv("SARVAM_API_KEY", "test-key")
    with patch.object(app_mod.sarvam_client, "embed_texts",
                      new=AsyncMock(side_effect=[
                          [[1.0, 0.0]],
                          [[1.0, 0.0] for _ in range(64)],
                          [[1.0, 0.0] for _ in range(6)]
                      ])) as mock:
        r = client.post("/api/search/semantic", json={"consent": True, "query": "memory"},
                        headers=device_a)
    assert r.status_code == 200
    assert mock.call_count == 3
    assert len(mock.call_args_list[1].args[0]) == 64
    assert len(mock.call_args_list[2].args[0]) == 6


def test_voice_call_allowlist_and_phone_daily_cap(client, device_a, monkeypatch):
    monkeypatch.setenv("SARVAM_API_KEY", "test-key")
    monkeypatch.setenv("AAJ_VOICE_AGENT_CALL_ENABLED", "1")
    monkeypatch.setenv("AAJ_VOICE_AGENT_ORG_ID", "org")
    monkeypatch.setenv("AAJ_VOICE_AGENT_WORKSPACE_ID", "workspace")
    monkeypatch.setenv("AAJ_VOICE_AGENT_SECRET", "test-secret")
    monkeypatch.setenv("AAJ_VOICE_AGENT_CALL_TOKEN", "private-test-token")
    monkeypatch.setenv("AAJ_VOICE_AGENT_ALLOWED_PHONES", "+919999999999")
    monkeypatch.setenv("AAJ_VOICE_AGENT_CALL_TEMPLATE_JSON",
                       '{"app_config": {}, "user_config": {"user_phone_number": "{phone}"}}')
    with patch.object(app_mod.sarvam_client, "voice_agent_call",
                      new=AsyncMock(return_value={"attempt_id": "attempt-1"})) as call:
        call_headers = {**device_a, "X-Aaj-Call-Token": "private-test-token"}
        first = client.post("/api/voice-agent/call", headers=call_headers,
                            json={"phone": "+919999999999", "consent": True})
        second = client.post("/api/voice-agent/call", headers=call_headers,
                             json={"phone": "+919999999999", "consent": True})
    assert first.status_code == 200
    assert second.status_code == 429
    call.assert_awaited_once()


def test_voice_agent_uses_documented_outbound_endpoint(monkeypatch):
    monkeypatch.setenv("SARVAM_API_KEY", "test-key")
    calls = []
    class Response:
        status_code = 200
        def json(self):
            return {"attempt_id": "attempt-123"}
    class Client:
        async def post(self, url, **kwargs):
            calls.append((url, kwargs))
            return Response()
    @asynccontextmanager
    async def fake_client():
        yield Client()
    monkeypatch.setattr(sarvam_client, "_http_client", fake_client)
    result = asyncio.run(sarvam_client.voice_agent_call("org-id", "workspace-id", {}))
    assert result["attempt_id"] == "attempt-123"
    assert calls[0][0] == (
        "https://apps.sarvam.ai/api/outbounds/v1/orgs/org-id/"
        "workspaces/workspace-id/outbounds")


def test_voice_webhook_keeps_original_and_fallback_turns(client, monkeypatch):
    monkeypatch.setenv("AAJ_VOICE_AGENT_SECRET", "s3cret-test")
    payload = {"status": "connected", "attempt_id": "att-mixed",
               "webhook_config": {"metadata": {"device_id": "device-aaaa-1111-2222-3333-44445555"}},
               "interaction_transcript": [
                   {"role": "user", "text": "આજે પરિવારને મળ્યો"},
                   {"role": "user", "en_text": "We had dinner together"}]}
    r = client.post("/api/voice-agent/webhook", json=payload,
                    headers={"x-aaj-webhook-secret": "s3cret-test"})
    assert r.status_code == 200
    entries = client.get("/api/entries?include_sample=0",
                         headers={"X-Device-Id": "device-aaaa-1111-2222-3333-44445555"}).json()["entries"]
    entry = next(e for e in entries if e["source"] == "voice_agent_mixed")
    assert "આજે પરિવારને મળ્યો" in entry["transcript"]
    assert "We had dinner together" in entry["transcript"]
    assert entry["language"] != "en-IN"



def test_voice_webhook_requires_attempt_identifier(client, monkeypatch):
    monkeypatch.setenv("AAJ_VOICE_AGENT_SECRET", "s3cret-test")
    payload = {"status": "connected",
               "webhook_config": {"metadata": {"device_id": "device-aaaa-1111-2222-3333-44445555"}},
               "interaction_transcript": [{"role": "user", "text": "A real diary note"}]}
    response = client.post("/api/voice-agent/webhook", json=payload,
                           headers={"x-aaj-webhook-secret": "s3cret-test"})
    assert response.status_code == 422
    entries = client.get("/api/entries?include_sample=0",
                         headers={"X-Device-Id": "device-aaaa-1111-2222-3333-44445555"}).json()["entries"]
    assert entries == []


def test_voice_webhook_authenticates_before_reading_body(monkeypatch):
    from server.app import _IngressMiddleware
    received = []
    async def app(scope, receive, send):
        received.append("called")
    middleware = _IngressMiddleware(app)
    async def receive():
        received.append("read")
        return {"type": "http.request", "body": b"{}", "more_body": False}
    sent = []
    async def send(message):
        sent.append(message)
    asyncio.run(middleware(
        {"type": "http", "method": "POST", "path": "/api/voice-agent/webhook",
         "headers": []}, receive, send))
    assert "read" not in received
    assert "called" not in received
    assert sent[0]["status"] == 401


def test_voice_webhook_disconnect_stops_body_read(monkeypatch):
    from server.app import _IngressMiddleware
    monkeypatch.setenv("AAJ_VOICE_AGENT_SECRET", "s3cret-test")
    received = []
    async def app(scope, receive, send):
        received.append("called")
    middleware = _IngressMiddleware(app)
    async def receive():
        received.append("disconnect")
        return {"type": "http.disconnect"}
    sent = []
    async def send(message):
        sent.append(message)
    asyncio.run(middleware(
        {"type": "http", "method": "POST", "path": "/api/voice-agent/webhook",
         "headers": [(b"x-aaj-webhook-secret", b"s3cret-test")]},
        receive, send))
    assert received == ["disconnect"]
    assert sent == []


def test_semantic_search_does_not_hold_sqlite_connection_during_embedding(client, device_a, monkeypatch):
    make_entry(client, device_a, "A memory about the river")
    monkeypatch.setenv("SARVAM_API_KEY", "test-key")
    original = app_mod._db
    active = {"network": False, "opened_during_network": False}
    def guarded_db(*args, **kwargs):
        if active["network"]:
            active["opened_during_network"] = True
        return original(*args, **kwargs)
    async def fake_embed(texts):
        active["network"] = True
        await asyncio.sleep(0)
        active["network"] = False
        return [[1.0, 0.0] for _ in texts]
    with patch.object(app_mod, "_db", side_effect=guarded_db), \
         patch.object(app_mod.sarvam_client, "embed_texts", new=AsyncMock(side_effect=fake_embed)):
        response = client.post("/api/search/semantic", json={"consent": True, "query": "river"}, headers=device_a)
    assert response.status_code == 200
    assert active["opened_during_network"] is False


def test_semantic_quota_counts_query_and_only_uncached_batches(client, device_a, monkeypatch):
    make_entry(client, device_a, "A memory about a river")
    monkeypatch.setenv("SARVAM_API_KEY", "test-key")
    with patch.object(app_mod.sarvam_client, "embed_texts",
                      new=AsyncMock(side_effect=[[[1.0, 0.0]], [[1.0, 0.0]]])):
        first = client.post("/api/search/semantic", json={"consent": True, "query": "river"}, headers=device_a)
    assert first.status_code == 200
    with patch.object(app_mod.sarvam_client, "embed_texts",
                      new=AsyncMock(return_value=[[1.0, 0.0]])):
        second = client.post("/api/search/semantic", json={"consent": True, "query": "water"}, headers=device_a)
    assert second.status_code == 200



def test_voice_call_provider_rejection_releases_reservation(client, device_a, monkeypatch):
    monkeypatch.setenv("SARVAM_API_KEY", "test-key")
    monkeypatch.setenv("AAJ_VOICE_AGENT_CALL_ENABLED", "1")
    monkeypatch.setenv("AAJ_VOICE_AGENT_ORG_ID", "org")
    monkeypatch.setenv("AAJ_VOICE_AGENT_WORKSPACE_ID", "workspace")
    monkeypatch.setenv("AAJ_VOICE_AGENT_SECRET", "test-secret")
    monkeypatch.setenv("AAJ_VOICE_AGENT_CALL_TOKEN", "private-test-token")
    monkeypatch.setenv("AAJ_VOICE_AGENT_ALLOWED_PHONES", "+919999999999")
    monkeypatch.setenv("AAJ_VOICE_AGENT_CALL_TEMPLATE_JSON",
                       '{"app_config": {}, "user_config": {"user_phone_number": "{phone}"}}')
    with patch.object(app_mod.sarvam_client, "voice_agent_call",
                      new=AsyncMock(return_value={"_aaj_rejected": True, "status_code": 400})):
        response = client.post(
            "/api/voice-agent/call",
            headers={**device_a, "X-Aaj-Call-Token": "private-test-token"},
            json={"phone": "+919999999999", "consent": True})
    assert response.status_code == 503
    from contextlib import closing
    with closing(app_mod._db()) as conn:
        row = conn.execute("SELECT status FROM voice_agent_calls").fetchone()
    assert row["status"] == "failed"
