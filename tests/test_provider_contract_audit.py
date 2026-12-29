"""Provider contract regressions; all HTTP goes through the in-process fixture."""
import asyncio
import json
from datetime import timedelta

import httpx
import pytest

from server import app as app_mod
from server import sarvam_client as provider
from tests.conftest import make_entry
from tests.test_recovery_acceptance import install_fixture, wav_fixture


def test_entry_saves_when_optional_prism_reply_is_incomplete(client, device_a, monkeypatch):
    monkeypatch.setenv("SARVAM_API_KEY", "fixture")
    monkeypatch.setenv("AAJ_PRISM_ENABLED", "1")

    def respond(req):
        if req.url.path == "/v2/systemone":
            return httpx.Response(200, json={"answers": {"mood": {
                "choice": {"name": "happy"}, "probabilities": {"happy": 1}}}})
        assert req.url.path == "/v2/chat/completions"
        return httpx.Response(200, json={"choices": [{"message": {
            "content": '{"title":"Rain","mood_label":"calm"}'}}]})

    install_fixture(monkeypatch, respond)
    saved = make_entry(client, device_a, "The rain sounded calming.")
    assert (saved["title"], saved["mood_label"]) == ("Rain", "calm")
    assert client.get("/api/entries?include_sample=0", headers=device_a).json()["entries"][0]["id"] == saved["id"]


@pytest.mark.parametrize("text", ["What did I do yesterday?", "What happened on {date}?"])
def test_offline_ask_can_answer_a_date_only_question(client, device_a, text):
    day = (app_mod.diary_today() - timedelta(days=1)).isoformat()
    correct = make_entry(client, device_a, "Took my blue notebook to class.", explicit_date=day)
    make_entry(client, device_a, "Went swimming today.")
    result = client.post("/api/ask", headers=device_a, json={"question": text.format(date=day)}).json()
    assert result["degraded"] and not result["no_match"]
    assert [c["id"] for c in result["citations"]] == [correct["id"]]
    assert result["citations"][0]["quote"] in correct["transcript"]
    assert client.post("/api/ask", headers=device_a, json={"question": "What did I say?"}).json()["no_match"]


@pytest.mark.parametrize("last_chunk", [503, 200])
def test_letter_keeps_text_but_does_not_advertise_partial_voice(client, device_a, monkeypatch, last_chunk):
    make_entry(client, device_a, "I drew a tree.")
    monkeypatch.setenv("SARVAM_API_KEY", "fixture")
    letter = ("You drew a tree. " * 65).strip()
    spoken = []

    def respond(req):
        if req.url.path == "/v2/chat/completions":
            return httpx.Response(200, json={"choices": [{"message": {"content": json.dumps({"letter": letter})}}]})
        assert req.url.path == "/text-to-speech"
        spoken.append(json.loads(req.content)["text"])
        if len(spoken) == 1:
            return httpx.Response(200, json={"audios": ["UklGRg=="]})
        return httpx.Response(last_chunk, json={"audios": []})

    install_fixture(monkeypatch, respond)
    res = client.post("/api/letter", headers=device_a, json={"force": True})
    assert res.status_code == 200 and res.json()["letter"] == letter
    assert len(spoken) == 2
    assert res.json()["audio_chunks_b64"] == [] and res.json()["audio_b64"] is None


@pytest.mark.parametrize("byok", [True, False])
def test_out_of_credit_speech_has_actionable_response_without_retries(client, device_a, monkeypatch, byok):
    headers = dict(device_a)
    if byok:
        headers["X-Sarvam-Api-Key"] = "fixture-only-key"
    else:
        monkeypatch.setenv("SARVAM_API_KEY", "fixture")
    calls = []
    wav = wav_fixture()
    async def already_pcm(data, loudnorm=True):
        return wav
    monkeypatch.setattr(provider, "_to_wav16k", already_pcm)

    def respond(req):
        calls.append(req.url.path)
        return httpx.Response(402, json={"error": {"code": "insufficient_quota_error"}})
    install_fixture(monkeypatch, respond)
    for path in ("/api/entries/audio", "/api/ask/audio"):
        res = client.post(path, headers=headers, files={"audio": ("x.wav", wav, "audio/wav")},
                          data={"delete_generation": "0"})
        assert res.status_code == 402
        assert "credit" in res.json()["detail"].lower()
        assert ("your" if byok else "host") in res.json()["detail"].lower()
    assert calls == ["/speech-to-text"] * 2
    assert not client.get("/api/entries?include_sample=0", headers=device_a).json()["entries"]


@pytest.mark.parametrize("src,target", [("od-IN","hi-IN"),("gu-IN","od-IN")])
def test_dubbing_maps_odia_at_provider_boundary(monkeypatch, src, target):
    monkeypatch.setenv("SARVAM_API_KEY","fixture")
    def respond(req):
        body=json.loads(req.content)
        assert body["src_lang"] == ("or-IN" if src == "od-IN" else src)
        assert body["target_langs"] == ["or-IN" if target == "od-IN" else target]
        return httpx.Response(201,json={"data":{"job_id":"job1","upload_url":"https://storage.googleapis.com/fake"}})
    install_fixture(monkeypatch,respond)
    assert asyncio.run(provider.dub_create(src,target))["job_id"] == "job1"


@pytest.mark.parametrize("pipeline, audio_state, expected", [
    ("partial_failure","completed","partially_completed"),
    ("completed","in_progress","completed"),
    ("completed","failed","failed"),
    ("deleted",None,"failed"),
])
def test_dubbing_checks_terminal_pipeline_and_independent_audio_export(monkeypatch,pipeline,audio_state,expected):
    monkeypatch.setenv("SARVAM_API_KEY","fixture")
    url="https://api.sarvam.ai/dubbing/exports/fixture"
    calls=[]
    def respond(req):
        calls.append(req.url.path)
        if req.url.path.endswith("/live-status"):
            return httpx.Response(200,json={"data":{"status":pipeline,"progress":98}})
        return httpx.Response(200,json={"data":{"exports":[
            {"status":"completed","export_type":"srt","target_language":"or-IN","download_url":url+"/srt"},
            {"status":audio_state,"export_type":"audio","target_language":"or-IN","download_url":url if audio_state=="completed" else None}
        ]}})
    install_fixture(monkeypatch,respond)
    result=asyncio.run(provider.dub_status("job1"))
    assert result["status"] == expected
    audio=[item for item in result["downloads"] if item["export_type"]=="audio"]
    assert bool(audio) == (audio_state=="completed")
    if audio:
        assert audio[0]["target_language"]=="od-IN"
    if expected=="failed":
        assert result.get("error")
    assert len(calls)==(1 if pipeline=="deleted" else 2)
