"""Token Factory embeddings, Content Studio dubbing, Voice Agents."""
import os
from unittest.mock import AsyncMock, patch
from tests.conftest import make_entry
from server import app as app_mod

def test_semantic_keyword_fallback_without_key(client, device_a):
    make_entry(client, device_a, "Walked by the river with Kaif today")
    r = client.post("/api/search/semantic", json={"query": "river"}, headers=device_a)
    assert r.status_code == 200 and r.json()["mode"] == "keyword"
    assert len(r.json()["results"]) == 1

def test_semantic_ranking_and_cache(client, device_a, monkeypatch):
    make_entry(client, device_a, "Cricket match was thrilling")
    make_entry(client, device_a, "Cooked dal and rice for dinner")
    monkeypatch.setenv("SARVAM_API_KEY", "test-key")
    vecs = [[1.0, 0.0], [0.0, 1.0], [0.9, 0.1]]  # query, newest(dinner), cricket
    with patch.object(app_mod.sarvam_client, "embed_texts",
                      new=AsyncMock(return_value=vecs)) as mock:
        r = client.post("/api/search/semantic", json={"query": "sport game"},
                        headers=device_a)
    assert r.json()["mode"] == "semantic"
    assert "Cricket" in r.json()["results"][0]["entry"]["transcript"]
    # second search: entry vectors cached, only query embedded
    with patch.object(app_mod.sarvam_client, "embed_texts",
                      new=AsyncMock(return_value=[[1.0, 0.0]])) as mock2:
        r2 = client.post("/api/search/semantic", json={"query": "sport"},
                         headers=device_a)
    assert mock2.call_args[0][0] == ["sport"]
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
               "webhook_config": {"metadata": {"device_id": "device-aaaa-1111"}},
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
    entries = client.get("/api/entries", headers={"X-Device-Id": "device-aaaa-1111"}).json()["entries"]
    assert any(e["source"] == "voice_agent" for e in entries)

def test_voice_call_unconfigured(client, device_a):
    r = client.post("/api/voice-agent/call", headers=device_a,
                    json={"phone": "+919999999999", "consent": True})
    assert r.status_code == 503

def test_health_lists_ten_products(client):
    h = client.get("/health").json()
    assert len(h["products"]) == 10
    assert "embeddinggemma-2" in h["products"]
