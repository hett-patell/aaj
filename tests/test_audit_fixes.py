"""Regression tests for security, caching, heuristic, seed, and HTTP-client fixes."""

import asyncio
import json
import re
from pathlib import Path

import httpx

from server import app as app_mod
from server import heuristic, sarvam_client
from tests.conftest import make_entry

ROOT = Path(__file__).resolve().parent.parent


def test_sample_device_cannot_merge_people(client):
    resp = client.post("/api/people/merge",
                       json={"from": "Baa", "to": "Grandma"},
                       headers={"X-Device-Id": "sample"})
    assert resp.status_code == 403


def test_device_id_validation_and_export_header_only(client, device_a):
    for bad in ("abc", "__caps__", "has space!"):
        assert client.get("/api/entries",
                          headers={"X-Device-Id": bad}).status_code == 400
    make_entry(client, device_a, "Calm evening entry.")
    # Query-string device_id fallback removed so secret keys stay out of URLs.
    assert client.get(
        f"/api/export?format=json&device_id={device_a['X-Device-Id']}"
    ).status_code == 400
    assert client.get("/api/export?format=json",
                      headers=device_a).status_code == 200


def test_xff_spoof_ignored_unless_trusted(client, device_a, monkeypatch):
    monkeypatch.setenv("SARVAM_API_KEY", "test-key-not-real")
    monkeypatch.setenv("PER_IP_DAILY_CAP", "1")
    monkeypatch.delenv("TRUST_PROXY", raising=False)

    async def fake_chat(system, user, max_tokens=900):
        return None

    monkeypatch.setattr(sarvam_client, "chat_json", fake_chat)
    r1 = client.post("/api/entries/text", json={"transcript": "First calm.", "delete_generation": 0},
                     headers={**device_a, "X-Forwarded-For": "1.1.1.1"})
    assert r1.status_code == 200 and "warning" not in r1.json()
    # Different spoofed X-Forwarded-For still hits the same per-IP cap.
    r2 = client.post("/api/entries/text", json={"transcript": "Second calm.", "delete_generation": 0},
                     headers={**device_a, "X-Forwarded-For": "2.2.2.2"})
    assert r2.status_code == 200 and "Daily live limit" in r2.json()["warning"]


def test_patch_degrades_at_cap_and_voice_cache_saves_quota(
        client, device_a, monkeypatch):
    # Create entry before enabling fake key so no outbound HTTP call happens.
    e = make_entry(client, device_a, "Calm morning walk.")
    monkeypatch.setenv("SARVAM_API_KEY", "test-key-not-real")
    monkeypatch.setenv("PER_IP_DAILY_CAP", "1")
    sarvam_client.clear_tts_cache()

    async def fake_chat(system, user, max_tokens=900):
        return None

    monkeypatch.setattr(sarvam_client, "chat_json", fake_chat)

    tts_hits = []
    real_speak = sarvam_client.speak_bulbul

    def handler(request: httpx.Request) -> httpx.Response:
        tts_hits.append(request.url.path)
        return httpx.Response(200, json={"audios": ["UklGRg=="]})

    transport = httpx.MockTransport(handler)
    client_http = httpx.AsyncClient(transport=transport)

    async def fake_speak(text, lang="en-IN", speaker="priya"):
        monkeypatch.setattr(sarvam_client, "_shared_client", client_http)
        monkeypatch.setattr(sarvam_client, "_shared_loop",
                            asyncio.get_running_loop())
        return await real_speak(text, lang, speaker=speaker)

    monkeypatch.setattr(sarvam_client, "speak_bulbul", fake_speak)

    # 1st preview burns the 1-call cap and populates _TTS_CACHE.
    p1 = client.post("/api/voice/preview",
                     json={"voice": "priya", "lang": "en-IN"},
                     headers=device_a)
    assert p1.status_code == 200 and len(tts_hits) == 1
    # 2nd identical preview hits _TTS_CACHE and does NOT hit HTTP or 429.
    p2 = client.post("/api/voice/preview",
                     json={"voice": "priya", "lang": "en-IN"},
                     headers=device_a)
    assert p2.status_code == 200 and len(tts_hits) == 1

    # Editing an entry at the cap saves with heuristic analysis + warning.
    patched = client.patch(f"/api/entries/{e['id']}",
                           json={"transcript": "Happy afternoon walk.", "expected_revision": e["revision"]},
                           headers=device_a)
    assert patched.status_code == 200
    assert patched.json()["entry"]["mood_label"] == "happy"
    assert "Daily live limit" in patched.json()["warning"]

    asyncio.run(client_http.aclose())
    monkeypatch.setattr(sarvam_client, "_shared_client", None)
    monkeypatch.setattr(sarvam_client, "_shared_loop", None)
    sarvam_client.clear_tts_cache()


def test_ask_audio_charges_once_and_short_keywords_match(
        client, device_a, monkeypatch):
    make_entry(client, device_a, "Went to gym early morning, felt great.")
    monkeypatch.setenv("SARVAM_API_KEY", "test-key-not-real")
    monkeypatch.setenv("PER_IP_DAILY_CAP", "1")

    async def fake_stt(*args, **kwargs):
        return {"transcript": "When did I go to gym?", "language": "en-IN",
                "segments": 1}

    async def fake_chat(system, user, max_tokens=900):
        if "search filter" in system:
            return {"person": None, "interaction": "gym",
                    "date_from": None, "date_to": None, "mode": "all"}
        return {"found": True, "answer": "You went to the gym today."}

    monkeypatch.setattr(sarvam_client, "transcribe_saaras", fake_stt)
    monkeypatch.setattr(sarvam_client, "chat_json", fake_chat)
    resp = client.post("/api/ask/audio",
                       files={"audio": ("ask.webm", b"x" * 2048, "audio/webm")},
                       headers=device_a)
    assert resp.status_code == 200, resp.text
    assert resp.json()["no_match"] is False
    assert "gym" in resp.json()["answer"].lower()
    # Second live call hits the 1/day cap, proving ask_audio charged once, not twice.
    resp2 = client.post("/api/ask/audio",
                        files={"audio": ("ask.webm", b"x" * 2048, "audio/webm")},
                        headers=device_a)
    assert resp2.status_code == 429


def test_real_seed_file_valid_and_scores_consistent(client, device_a, monkeypatch):
    monkeypatch.setenv("AAJ_SEED_PATH",
                       str(ROOT / "server" / "seed_entries.json"))
    raw = json.loads((ROOT / "server" / "seed_entries.json")
                     .read_text(encoding="utf-8"))
    assert len(raw["prompts"]) == 16
    for entry in raw["entries"]:
        assert entry["mood_score"] == heuristic.MOOD_SCORES[entry["mood_label"]]
        validated = heuristic.validate_analysis(entry, entry["transcript"])
        assert len(validated["people"]) == len(entry["people"])
        assert len(validated["themes"]) == len(entry["themes"])
    body = client.get("/api/entries", headers=device_a).json()
    assert body["total"] == len(raw["entries"])


def test_heuristic_no_false_positive_people():
    for text in (
        "That was a great moment at work.",
        "Aaj bahut lambi baat hui.",
        "Met my friend on Monday in Mumbai.",
        "બાળપણની વાતો યાદ આવી.",
    ):
        res = heuristic.heuristic_analysis(text)
        assert res["people"] == [], (text, res["people"])


def test_sarvam_client_http_fallback_lru_and_parallel_stt(monkeypatch):
    monkeypatch.setenv("SARVAM_API_KEY", "test-key-not-real")
    sarvam_client.clear_tts_cache()

    seen_models = []
    stt_idx = 0
    stt_replies = ["first segment", "second segment", "third segment"]

    def handler(request: httpx.Request) -> httpx.Response:
        nonlocal stt_idx
        if request.url.path == "/v2/chat/completions":
            body = json.loads(request.content.decode())
            seen_models.append(body["model"])
            if body["model"] == sarvam_client.CHAT_MODEL:
                return httpx.Response(503, text="busy")
            return httpx.Response(200, json={
                "choices": [{"message": {
                    "content": 'Here you go: {"ok": true} (note {extra})'
                }}]
            })
        if request.url.path == "/text-to-speech":
            return httpx.Response(200, json={"audios": ["UklGRg=="]})
        if request.url.path == "/translate":
            return httpx.Response(200, json={"translated_text": "Hello"})
        if request.url.path == "/speech-to-text":
            text = stt_replies[stt_idx % len(stt_replies)]
            stt_idx += 1
            return httpx.Response(200, json={
                "transcript": text, "language_code": "en-IN"
            })
        return httpx.Response(404)

    transport = httpx.MockTransport(handler)

    async def run_http_tests():
        client = httpx.AsyncClient(transport=transport)
        monkeypatch.setattr(sarvam_client, "_shared_client", client)
        monkeypatch.setattr(sarvam_client, "_shared_loop",
                            asyncio.get_running_loop())
        try:
            got = await sarvam_client.chat_json("sys", "usr")
            assert got == {"ok": True}
            assert seen_models == [sarvam_client.CHAT_MODEL,
                                   sarvam_client.CHAT_FALLBACK_MODEL]

            tr, src = await sarvam_client.translate_mayura(
                "નમસ્તે", "gu-IN", "en-IN")
            assert tr == "Hello" and src == sarvam_client.MAYURA_MODEL

            # LRU cap check
            monkeypatch.setattr(sarvam_client, "_TTS_CACHE_MAX", 2)
            for i in range(3):
                res = await sarvam_client.speak_bulbul(f"Line {i}", "en-IN")
                assert res == ["UklGRg=="]
            assert len(sarvam_client._TTS_CACHE) == 2

            # Parallel multi-segment STT
            wav = b"RIFF" + b"\x00" * 40 + b"\x00\x40" * 16000 * 60

            async def fake_wav(b, loudnorm=True):
                return wav

            async def fake_split(w):
                return [b"a" * 2000, b"b" * 2000, b"c" * 2000]

            monkeypatch.setattr(sarvam_client, "_to_wav16k", fake_wav)
            monkeypatch.setattr(sarvam_client, "_split_wav", fake_split)
            stt = await sarvam_client.transcribe_saaras(b"x" * 3000)
            assert stt["segments"] == 3 and stt["language"] == "en-IN"
            assert stt["transcript"] == "first segment second segment third segment"
        finally:
            await client.aclose()
            monkeypatch.setattr(sarvam_client, "_shared_client", None)
            monkeypatch.setattr(sarvam_client, "_shared_loop", None)

    asyncio.run(run_http_tests())
    sarvam_client.clear_tts_cache()


def test_security_headers_and_i18n_parity(client):
    res = client.get("/")
    assert res.status_code == 200
    assert res.headers["x-content-type-options"] == "nosniff"
    assert res.headers["x-frame-options"] == "DENY"
    assert "script-src 'self'" in res.headers["content-security-policy"]
    assert "access-control-allow-origin" not in res.headers

    js = (ROOT / "web" / "app.js").read_text(encoding="utf-8")
    html = (ROOT / "web" / "index.html").read_text(encoding="utf-8")
    m = re.search(
        r"const I18N = \{\s*gu:\s*\{(.*?)\n  \},\s*en:\s*\{(.*?)\n  \},\s*\};",
        js, re.S)
    assert m is not None

    def extract_keys(block: str) -> set[str]:
        out = set()
        for line in block.splitlines():
            for hit in re.finditer(r'(?:^|,)\s*([A-Za-z0-9_]+)\s*:\s*"', line):
                out.add(hit.group(1))
        return out

    gu_keys = extract_keys(m.group(1))
    en_keys = extract_keys(m.group(2))
    assert gu_keys == en_keys
    html_keys = set(re.findall(r'data-i18n(?:-[a-z]+)?="([A-Za-z0-9_]+)"', html))
    assert html_keys <= gu_keys


def test_weak_device_id_rejected(client):
    r = client.get("/api/entries", headers={"X-Device-Id": "12345678"})
    assert r.status_code == 400


def test_oversized_json_body_rejected(client, device_a):
    r = client.post("/api/entries/text", headers=device_a,
                    content=b'{"transcript":"x","pad":"' + b"y" * 70000 + b'"}')
    assert r.status_code == 413
