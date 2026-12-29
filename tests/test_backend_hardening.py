"""Focused mocked regression tests for backend hardening fixes (#11, #18, #20, #21, #22)."""

from __future__ import annotations

import asyncio
from contextlib import closing
from datetime import date, timedelta
import json
import math
from pathlib import Path
from types import SimpleNamespace

import httpx
import pytest
from fastapi.testclient import TestClient
from starlette.datastructures import Headers as StarletteHeaders

from server import app as app_mod
from server import heuristic, sarvam_client
from tests.conftest import make_entry


REAL_SEED_PATH = Path(__file__).resolve().parent.parent / "server" / "seed_entries.json"


# ---------------------------------------------------------------------------
# #11 Backend half: seed_entries.json date shifting & verbatim quotes
# ---------------------------------------------------------------------------

def test_real_seed_entries_verbatim_and_rolling_week(tmp_path, monkeypatch):
    raw_doc = json.loads(REAL_SEED_PATH.read_text(encoding="utf-8"))
    raw_seeds = raw_doc["entries"]
    assert len(raw_seeds) == 15
    for idx, seed in enumerate(raw_seeds):
        tx = seed["transcript"]
        assert seed["win"] in tx, f"seed[{idx}] win not verbatim in transcript"
        assert seed["intention"] in tx, f"seed[{idx}] intention not verbatim in transcript"
        validated = heuristic.validate_analysis(seed, tx)
        assert validated["win"] == seed["win"], f"seed[{idx}] win altered by validate_analysis"
        assert validated["intention"] == seed["intention"], f"seed[{idx}] intention altered"

    monday = date(2026, 12, 28)
    assert monday.weekday() == 0
    monkeypatch.setattr(app_mod, "diary_today", lambda: monday)
    monkeypatch.setenv("AAJ_DB_PATH", str(tmp_path / "seed-test.db"))
    monkeypatch.setenv("AAJ_SEED_PATH", str(REAL_SEED_PATH))
    monkeypatch.delenv("SARVAM_API_KEY", raising=False)
    monkeypatch.delenv("DEMO_KILL_SWITCH", raising=False)

    app_mod.storage.provision_new(app_mod._db_path(), app_mod._ensure_schema, app_mod._restrict_sqlite_permissions)
    with TestClient(app_mod.app) as c:
        headers = {"X-Device-Id": "device-seed-test-1111-2222-3333-4444"}
        resp = c.get("/api/entries?include_sample=1", headers=headers)
        assert resp.status_code == 200
        entries = resp.json()["entries"]
        assert len(entries) == 15
        dates = [date.fromisoformat(e["date"]) for e in entries]
        assert len(set(dates)) == 15, f"duplicate sample dates: {dates}"
        recent = [d for d in dates if monday - timedelta(days=6) <= d <= monday]
        assert len(recent) == 7

        letter_resp = c.post(
            "/api/letter",
            json={"include_sample": 1},
            headers=headers,
        )
        assert letter_resp.status_code == 200
        body = letter_resp.json()
        assert body["not_enough"] is False
        assert body["entry_count"] >= 2


# ---------------------------------------------------------------------------
# #22 Indic NLP: _find_term, Ask tokenizer, _ground_span, normalise_mood, detect_language
# ---------------------------------------------------------------------------

@pytest.mark.parametrize("word,text", [
    ("શાંત", "નિશાંત"),
    ("शांत", "निशांत आया"),
    ("चाय", "पंचायत की बैठक"),
    ("काम", "वो नाकाम हो गया"),
    ("ઘી", "બગીચામાં બેઠા"),
    ("બા", "અંબા મંદિર"),
    ("ba", "Thakkar met Sadiq"),
    ("won", "I won't go today"),
    ("आज", "आजकल काम ज़्यादा है"),
])
def test_indic_find_term_rejects_false_substrings(word, text):
    assert heuristic._find_term(word, text) is None


def test_indic_find_term_accepts_inflected_gujarati():
    assert heuristic._find_term("ઘર", "હું આજે ઘરે ગયો") is not None


def test_ask_tokenizer_preserves_indic_words():
    tokens = app_mod._INDIC_TOKEN_RE.findall("क्या आज चाय और काम का ज़िक्र है?")
    assert "चाय" in tokens
    assert "काम" in tokens


def test_ground_span_ligatures_and_punctuation():
    tx = "I ﬁnished reading the report. Everything felt calm."
    # Must not truncate/corrupt when casefold expands ligature "ﬁ" -> "fi".
    out = heuristic._ground_span("I ﬁnished reading the report.", tx, "fallback")
    assert out == "I ﬁnished reading the report."
    # Punctuation-only / 1-char spans rejected in favor of fallback.
    assert heuristic._ground_span("...", tx, "fallback") == "fallback"
    assert heuristic._ground_span("!", tx, "fallback") == "fallback"
    assert heuristic._ground_span("a", tx, "fallback") == "fallback"


def test_normalise_mood_rejects_bool_and_non_finite():
    for bad_label in ("", "unknown"):
        label, score = heuristic.normalise_mood(bad_label, True)
        assert not isinstance(score, bool) and isinstance(score, int)
        for bad in (float("nan"), float("inf"), float("-inf")):
            lbl, sc = heuristic.normalise_mood(bad_label, bad)
            assert isinstance(lbl, str) and isinstance(sc, int) and math.isfinite(sc)


def test_indic_danda_and_curly_apostrophe_boundaries():
    assert heuristic._find_term("कल", "दिन अच्छा था।कल जल्दी उठना है") is not None
    assert heuristic._find_term("won", "I won\u2019t go today") is None
    assert heuristic._ground_span("।।", "दिन अच्छा था।।", "fb") == "fb"
    filt = app_mod._heuristic_ask_filter("काल बोललो आई।", [{"people": [{"name": "आई"}]}])
    assert filt["person"] == "आई"


def test_detect_language_ignores_stray_indic_and_danda():
    assert heuristic.detect_language("Today was a very good day at work।") == "en-IN"
    assert heuristic.detect_language("Finished my presentation today क felt relieved.") == "en-IN"
    assert heuristic.detect_language("आज सुबह चाय पी और टहलने गया") == "hi-IN"
    assert heuristic.detect_language("आज सकाळी आईशी बोलणं झालं") == "hi-IN"


# ---------------------------------------------------------------------------
# #18 & #22 sarvam_client: translate_mayura chunking, chunk_text, join, docai, dictate
# ---------------------------------------------------------------------------

def test_chunk_text_never_exceeds_limit():
    long_unbroken = "x" * 2500
    chunks = sarvam_client.chunk_text(long_unbroken, limit=950)
    assert len(chunks) == 3
    assert all(0 < len(c) <= 950 for c in chunks)
    assert "".join(chunks) == long_unbroken


def test_translate_mayura_chunks_long_input(monkeypatch):
    seen_inputs: list[str] = []

    class FakeResp:
        status_code = 200

        def __init__(self, text):
            self._text = text

        def raise_for_status(self):
            return None

        def json(self):
            return {"translated_text": f"[TR:{len(self._text)}]"}

    class FakeClient:
        async def __aenter__(self):
            return self

        async def __aexit__(self, *args):
            return False

        async def post(self, url, headers=None, json=None, timeout=None):
            seen_inputs.append(json["input"])
            return FakeResp(json["input"])

    monkeypatch.setattr(sarvam_client, "get_api_key", lambda: "test-key")
    monkeypatch.setattr(sarvam_client, "_http_client", lambda timeout=30.0: FakeClient())

    text = ("This is a long diary sentence. " * 80).strip()
    assert len(text) > 2200
    out, src = asyncio.run(sarvam_client.translate_mayura(text, "en-IN", "hi-IN"))
    assert src == sarvam_client.MAYURA_MODEL
    assert len(seen_inputs) >= 3
    assert all(len(part) <= 950 for part in seen_inputs)
    assert out and len(out.split(" ")) == len(seen_inputs)


def test_join_transcripts_preserves_repeated_word():
    joined = sarvam_client.join_transcripts(["aaj bahut", "bahut khush hun"])
    assert joined == "aaj bahut bahut khush hun"
    overlap2 = sarvam_client.join_transcripts(["kal main ghar gaya", "ghar gaya tha"])
    assert overlap2 == "kal main ghar gaya tha"


def test_extract_docai_text_preserves_angle_brackets():
    payload = {
        "status": "completed",
        "documents": [{
            "language": "en-IN",
            "pages": [{
                "page_num": 1,
                "blocks": [{
                    "layout_tag": "text",
                    "reading_order": 0,
                    "text": "Compare a < b and c > d safely.",
                }],
            }],
        }],
    }
    text, _, _ = sarvam_client.extract_docai_text(payload)
    assert "a < b and c > d" in text


def test_docai_parse_retries_transient_503_poll(monkeypatch):
    status_polls = {"n": 0}
    results_calls = {"n": 0}
    sleep_calls = []

    class FakeResp:
        def __init__(self, status_code, body):
            self.status_code = status_code
            self._body = body
            self.content = json.dumps(body).encode()

        def json(self):
            return self._body

    class FakeClient:
        async def __aenter__(self):
            return self

        async def __aexit__(self, *args):
            return False

        async def post(self, url, **kwargs):
            return FakeResp(200, {"job_id": "job_abc123"})

        async def get(self, url, **kwargs):
            if url.endswith("/results"):
                results_calls["n"] += 1
                return FakeResp(200, {
                    "status": "completed",
                    "documents": [{"pages": [{"page_num": 1, "blocks": [
                        {"layout_tag": "text", "reading_order": 0, "text": "Hello diary"}
                    ]}]}],
                })
            status_polls["n"] += 1
            if status_polls["n"] == 1:
                return FakeResp(503, {"error": "temporary"})
            return FakeResp(200, {"status": "completed"})

    async def fake_sleep(seconds):
        sleep_calls.append(seconds)

    monkeypatch.setattr(sarvam_client, "get_api_key", lambda: "test-key")
    monkeypatch.setattr(sarvam_client, "_http_client", lambda timeout=30.0: FakeClient())
    monkeypatch.setattr(sarvam_client.asyncio, "sleep", fake_sleep)

    result = asyncio.run(sarvam_client.docai_parse(b"fake-img", "page.jpg"))
    assert status_polls["n"] == 2
    assert results_calls["n"] == 1
    assert result["status"] == "completed"
    assert "Hello diary" in result["text"]


def test_dictate_clean_enforces_post_loudnorm_duration(monkeypatch):
    async def fake_to_wav(audio_bytes, loudnorm=False):
        return b"norm-wav" if loudnorm else b"plain-wav"

    def fake_dur(wav):
        return 35.0 if wav == b"norm-wav" else 30.5

    monkeypatch.setattr(sarvam_client, "get_api_key", lambda: "test-key")
    monkeypatch.setattr(sarvam_client, "_to_wav16k", fake_to_wav)
    monkeypatch.setattr(sarvam_client, "wav_duration_seconds", fake_dur)
    monkeypatch.setattr(sarvam_client, "wav_rms_db", lambda _wav: -12.0)

    out = asyncio.run(sarvam_client.dictate_clean(b"raw-audio"))
    assert out == {"error": "too_long"}


def test_dub_job_id_validation_and_storage_allowlist(monkeypatch):
    monkeypatch.setattr(sarvam_client, "get_api_key", lambda: "test-key")

    async def fail_if_called(*args, **kwargs):
        raise AssertionError("HTTP must not be called for invalid job_id")

    class BoomClient:
        async def __aenter__(self):
            return self

        async def __aexit__(self, *args):
            return False

        post = fail_if_called
        get = fail_if_called

    monkeypatch.setattr(sarvam_client, "_http_client", lambda timeout=30.0: BoomClient())
    assert asyncio.run(sarvam_client.dub_start("../admin")) is False
    assert asyncio.run(sarvam_client.dub_start("job_1\n")) is False
    assert asyncio.run(sarvam_client.dub_status("..")) is None
    assert asyncio.run(sarvam_client.dub_status("job_1\n")) is None

    assert sarvam_client._is_safe_storage_url("https://storage.googleapis.com/bucket/file.wav")
    assert sarvam_client._is_safe_storage_url("https://mybucket.s3.ap-south-1.amazonaws.com/a.wav")
    assert sarvam_client._is_safe_storage_url("https://mybucket.s3-us-west-2.amazonaws.com/a.wav")
    assert sarvam_client._is_safe_storage_url("https://s3.ap-south-1.amazonaws.com/bucket/key")
    assert not sarvam_client._is_safe_storage_url("https://evil.example.com/file.wav")
    assert not sarvam_client._is_safe_storage_url("https://evil.com\\.storage.googleapis.com/a")
    assert not sarvam_client._is_safe_storage_url("https://storage.googleapis.com:99999/a")
    assert not sarvam_client._is_safe_storage_url("https://storage.googleapis.com:abc/a")
    assert not sarvam_client._is_safe_storage_url("https://storage.googleapis.com/a\n")


def test_voice_agent_call_ignores_byok_and_handles_empty_202(monkeypatch):
    sent_keys: list[str] = []

    class FakeResp:
        status_code = 202
        content = b""
        text = ""

        def json(self):
            raise ValueError("empty body")

    class FakeClient:
        async def __aenter__(self):
            return self

        async def __aexit__(self, *args):
            return False

        async def post(self, url, headers=None, json=None, timeout=None):
            sent_keys.append(headers["X-API-Key"])
            return FakeResp()

    monkeypatch.setenv("SARVAM_API_KEY", "server-only-key")
    monkeypatch.setattr(sarvam_client, "_http_client", lambda timeout=30.0: FakeClient())

    tok = sarvam_client.set_request_api_key("byok-should-not-be-used")
    try:
        res = asyncio.run(sarvam_client.voice_agent_call(
            "org1", "ws1", {"to": "+919876543210"}))
    finally:
        sarvam_client.reset_request_api_key(tok)

    assert sent_keys == ["server-only-key"]
    assert res == {"ok": True}


# ---------------------------------------------------------------------------
# #20 Security: duplicate headers, non-ASCII secrets, malformed JSON, bounds,
#               multi-header XFF + IPv6 /64, BYOK compute cap, token binding
# ---------------------------------------------------------------------------

def test_duplicate_single_value_headers_rejected(client, device_a):
    for hdr, val in (
        ("X-Device-Id", device_a["X-Device-Id"]),
        ("X-Aaj-Webhook-Secret", "s1"),
        ("X-Sarvam-Api-Key", "k1"),
    ):
        resp = client.get("/api/entries", headers=[(hdr, val), (hdr, val)])
        assert resp.status_code == 400, f"expected 400 for duplicate {hdr}, got {resp.status_code}"


def test_non_ascii_secrets_never_500(client, device_a, monkeypatch):
    monkeypatch.setenv("AAJ_VOICE_AGENT_SECRET", "topsecret")
    monkeypatch.setenv("AAJ_VOICE_AGENT_CALL_TOKEN", "callsecret")
    monkeypatch.setenv("SARVAM_API_KEY", "srv-key")
    monkeypatch.setenv("AAJ_VOICE_AGENT_CALL_ENABLED", "1")
    monkeypatch.setenv("AAJ_VOICE_AGENT_ORG_ID", "org")
    monkeypatch.setenv("AAJ_VOICE_AGENT_WORKSPACE_ID", "ws")
    monkeypatch.setenv("AAJ_VOICE_AGENT_CALL_TEMPLATE_JSON", "{}")
    monkeypatch.setenv("AAJ_VOICE_AGENT_ALLOWED_PHONES", "+919876543210")

    # Raw non-ASCII latin-1 bytes in header values must never crash compare_digest (no 500).
    r_wh = client.post(
        "/api/voice-agent/webhook",
        json={},
        headers=[(b"x-aaj-webhook-secret", b"\xe9\xe9\xe9")],
    )
    assert r_wh.status_code in (401, 403)

    r_call = client.post(
        "/api/voice-agent/call",
        json={"phone": "+919876543210", "consent": True},
        headers=[
            (b"x-device-id", device_a["X-Device-Id"].encode("ascii")),
            (b"x-aaj-call-token", b"\xe9\xe9\xe9"),
        ],
    )
    assert r_call.status_code in (401, 403)

    bad_tok = f"{device_a['X-Device-Id']}|0|9999999999|nonce123|0|ééé"
    assert app_mod._verify_preview_token(bad_tok, device_a["X-Device-Id"], 0) is None


def test_malformed_voice_agent_webhook_types_do_not_500(client, monkeypatch):
    monkeypatch.setenv("AAJ_VOICE_AGENT_SECRET", "topsecret")
    payload = {
        "status": "connected",
        "webhook_config": "not-a-dict",
        "metadata": ["not-a-dict"],
        "interaction_transcript": {"not": "a-list"},
        "final_agent_variables": 123,
    }
    resp = client.post(
        "/api/voice-agent/webhook",
        json=payload,
        headers={"X-Aaj-Webhook-Secret": "topsecret"},
    )
    assert resp.status_code == 422, resp.text


def test_year_9999_written_at_and_int64_entry_id(client, device_a):
    parsed = app_mod.parse_written_at("9999-12-31T23:59:59-12:00")
    assert parsed is None or isinstance(parsed, str)

    gen = client.get("/api/entries", headers=device_a).json()["generation"]
    r = client.post(
        "/api/entries/text",
        json={
            "transcript": "Good day today.",
            "written_at": "9999-12-31T23:59:59-12:00",
            "delete_generation": gen,
        },
        headers=device_a,
    )
    assert r.status_code == 200, r.text

    huge = str(2 ** 64)
    assert client.patch(f"/api/entries/{huge}", json={"title": "x"}, headers=device_a).status_code == 422
    assert client.delete(f"/api/entries/{huge}", headers=device_a).status_code == 422
    assert client.get(f"/api/entries/{huge}/translation?to=hi-IN", headers=device_a).status_code == 422


def test_client_ip_multi_xff_and_ipv6_64_bucketing(monkeypatch):
    monkeypatch.setenv("TRUST_PROXY", "1")
    monkeypatch.setenv("AAJ_TRUST_PROXY_HOPS", "2")
    monkeypatch.delenv("AAJ_TRUSTED_PROXIES", raising=False)

    req1 = SimpleNamespace(
        client=SimpleNamespace(host="10.0.0.1"),
        headers=StarletteHeaders(raw=[
            (b"x-forwarded-for", b"2001:db8:abcd:0012::1"),
            (b"x-forwarded-for", b"198.51.100.7"),
        ]),
    )
    req2 = SimpleNamespace(
        client=SimpleNamespace(host="10.0.0.1"),
        headers=StarletteHeaders(raw=[
            (b"x-forwarded-for", b"2001:db8:abcd:0012:ffff::99"),
            (b"x-forwarded-for", b"198.51.100.7"),
        ]),
    )
    assert app_mod.client_ip(req1) == "2001:db8:abcd:12::"
    assert app_mod.client_ip(req1) == app_mod.client_ip(req2)

    monkeypatch.setenv("AAJ_TRUSTED_PROXIES", "10.0.0.0/8")
    assert app_mod._peer_is_trusted_proxy("::ffff:10.0.0.1") is True


def test_fake_byok_hits_compute_daily_cap_before_ffmpeg(client, device_a, monkeypatch):
    monkeypatch.setenv("AAJ_COMPUTE_DAILY_CAP", "1")
    ffmpeg_calls = {"n": 0}

    async def fake_transcribe(*args, **kwargs):
        ffmpeg_calls["n"] += 1
        return {"ok": True, "transcript": "hello", "language": "en-IN", "duration_ms": 1000}

    async def fake_none(*args, **kwargs):
        return None

    monkeypatch.setattr(app_mod.sarvam_client, "transcribe_saaras", fake_transcribe)
    monkeypatch.setattr(app_mod.sarvam_client, "chat_json", fake_none)
    monkeypatch.setattr(app_mod.sarvam_client, "prism_decide", fake_none)
    byok_headers = {**device_a, "X-Sarvam-Api-Key": "fake-byok-key"}
    gen = client.get("/api/entries", headers=device_a).json()["generation"]

    r1 = client.post(
        "/api/entries/audio",
        data={"delete_generation": str(gen)},
        files={"audio": ("entry.wav", b"RIFF0000WAVEfmt ", "audio/wav")},
        headers=byok_headers,
    )
    assert r1.status_code == 200, r1.text
    assert ffmpeg_calls["n"] == 1

    r2 = client.post(
        "/api/entries/audio",
        data={"delete_generation": str(gen)},
        files={"audio": ("entry.wav", b"RIFF0000WAVEfmt ", "audio/wav")},
        headers=byok_headers,
    )
    assert r2.status_code == 429
    assert ffmpeg_calls["n"] == 1


def test_preview_token_binds_byok_flag(device_a):
    dev = device_a["X-Device-Id"]
    tok_srv = app_mod._make_preview_token(dev, 0)
    assert app_mod._verify_preview_token(tok_srv, dev, 0) is not None

    req_tok = sarvam_client.set_request_api_key("user-byok-key")
    try:
        assert app_mod._verify_preview_token(tok_srv, dev, 0) is None
        tok_byok = app_mod._make_preview_token(dev, 0)
        assert app_mod._verify_preview_token(tok_byok, dev, 0) is not None
    finally:
        sarvam_client.reset_request_api_key(req_tok)

    assert app_mod._verify_preview_token(tok_byok, dev, 0) is None


def test_dub_job_byok_mismatch_returns_404(client, device_a, monkeypatch):
    monkeypatch.setenv("AAJ_DUB_ENABLED", "1")
    monkeypatch.setenv("SARVAM_API_KEY", "srv-key")
    dev = device_a["X-Device-Id"]
    with closing(app_mod._db()) as conn:
        conn.execute(
            "INSERT INTO dub_jobs(job_id, device_id, target_lang, created_at, is_byok) "
            "VALUES(?,?,?,?,?)",
            ("job_srv_1", dev, "hi-IN", app_mod.ist_now().isoformat(), 0),
        )
        conn.commit()
    resp = client.get(
        "/api/dub/job_srv_1",
        headers={**device_a, "X-Sarvam-Api-Key": "other-byok-key"},
    )
    assert resp.status_code == 404


def test_dub_create_rejects_invalid_job_id_in_create_response(monkeypatch):
    class FakeResp:
        status_code = 200

        def json(self):
            return {"job_id": "../../escape", "upload_url": "https://storage.googleapis.com/b/f"}

    class FakeClient:
        async def __aenter__(self):
            return self

        async def __aexit__(self, *args):
            return False

        async def post(self, *args, **kwargs):
            return FakeResp()

    monkeypatch.setattr(sarvam_client, "get_api_key", lambda: "test-key")
    monkeypatch.setattr(sarvam_client, "_http_client", lambda timeout=30.0: FakeClient())
    assert asyncio.run(sarvam_client.dub_create("en-IN", "hi-IN")) is None


# ---------------------------------------------------------------------------
# #21 & #22 Privacy & reliability
# ---------------------------------------------------------------------------

def test_delete_all_purges_dub_cache_and_photo_nonces(client, device_a):
    dev = device_a["X-Device-Id"]
    with closing(app_mod._db()) as conn:
        conn.execute(
            "INSERT INTO dub_jobs(job_id, device_id, target_lang, created_at, is_byok) "
            "VALUES(?,?,?,?,0)",
            ("job_del_1", dev, "hi-IN", app_mod.ist_now().isoformat()),
        )
        app_mod._meta_set(conn, dev, "photo_nonce:abc", "1")
        conn.commit()
    with app_mod._dub_status_lock:
        app_mod._dub_status_cache["job_del_1"] = (1e12, {"status": "completed"})

    resp = client.delete("/api/entries", headers=device_a)
    assert resp.status_code == 200

    with app_mod._dub_status_lock:
        assert "job_del_1" not in app_mod._dub_status_cache
    with closing(app_mod._db()) as conn:
        nonces = conn.execute(
            "SELECT key FROM meta WHERE device_id=? AND key LIKE 'photo_nonce:%'", (dev,)
        ).fetchall()
        assert nonces == []


def test_patch_entry_deletes_embeddings_and_preserves_hinglish_lang(client, device_a):
    entry = make_entry(client, device_a, "Aaj office mein bahut kaam tha aur shaam ko chai pi.")
    assert entry["language"] == "hi-IN"
    with closing(app_mod._db()) as conn:
        conn.execute(
            "INSERT INTO entry_embeddings(entry_id, device_id, content_hash, vector) "
            "VALUES(?,?,?,?)",
            (entry["id"], device_a["X-Device-Id"], "h1", "[1.0, 0.0]"),
        )
        conn.commit()

    patched = client.patch(
        f"/api/entries/{entry['id']}",
        json={"transcript": "Aaj office mein bahut kaam tha aur shaam ko chai pi!", "expected_revision": entry["revision"]},
        headers=device_a,
    )
    assert patched.status_code == 200
    assert patched.json()["entry"]["language"] == "hi-IN"
    with closing(app_mod._db()) as conn:
        rows = conn.execute(
            "SELECT entry_id FROM entry_embeddings WHERE entry_id=?", (entry["id"],)
        ).fetchall()
        assert rows == []


def test_delete_all_race_prevents_resurrection_of_derived_rows(client, device_a, monkeypatch):
    dev = device_a["X-Device-Id"]
    today = app_mod.diary_today().isoformat()
    make_entry(client, device_a, "Walked with Aarav in the park today.", explicit_date=today)
    make_entry(client, device_a, "Finished a calm evening reading session.", explicit_date=today)

    monkeypatch.setenv("SARVAM_API_KEY", "srv-key")
    monkeypatch.setenv("AAJ_DUB_ENABLED", "1")

    # 1. semantic_search race
    async def racing_embed(texts):
        app_mod.delete_all_entries(dev)
        return [[1.0, 0.0] for _ in texts]

    monkeypatch.setattr(app_mod.sarvam_client, "embed_texts", racing_embed)
    sr = client.post("/api/search/semantic", json={"consent": True, "query": "park"}, headers=device_a)
    assert sr.status_code == 200
    with closing(app_mod._db()) as conn:
        assert conn.execute("SELECT COUNT(*) FROM entry_embeddings WHERE device_id=?", (dev,)).fetchone()[0] == 0

    # 2. letter race
    make_entry(client, device_a, "Morning tea and quiet journaling.", explicit_date=today)
    make_entry(client, device_a, "Afternoon walk and music.", explicit_date=today)

    async def racing_chat(system, user, max_tokens=900):
        app_mod.delete_all_entries(dev)
        return {"letter": "A warm week."}

    async def fake_speak(text, lang, speaker="priya"):
        return ["Zm9v"]

    monkeypatch.setattr(app_mod.sarvam_client, "chat_json", racing_chat)
    monkeypatch.setattr(app_mod.sarvam_client, "speak_bulbul", fake_speak)
    lr = client.post("/api/letter", json={"lang": "en-IN"}, headers=device_a)
    assert lr.status_code == 409
    assert "A warm week." not in lr.text
    with closing(app_mod._db()) as conn:
        assert conn.execute("SELECT COUNT(*) FROM weekly_letters WHERE device_id=?", (dev,)).fetchone()[0] == 0
        assert conn.execute(
            "SELECT COUNT(*) FROM letter_cache WHERE cache_key LIKE ?", (f"{dev}:%",)
        ).fetchone()[0] == 0

    # 3. create_dub race
    async def fake_dur(_audio):
        return 5.0

    async def fake_dub_create(src, tgt):
        return {"job_id": "job_race_1", "upload_url": "https://storage.googleapis.com/b/f"}

    async def fake_dub_upload(url, audio, ctype):
        return True

    async def racing_dub_start(job_id):
        app_mod.delete_all_entries(dev)
        return True

    monkeypatch.setattr(app_mod.sarvam_client, "audio_duration_seconds", fake_dur)
    monkeypatch.setattr(app_mod.sarvam_client, "dub_create", fake_dub_create)
    monkeypatch.setattr(app_mod.sarvam_client, "dub_upload", fake_dub_upload)
    monkeypatch.setattr(app_mod.sarvam_client, "dub_start", racing_dub_start)
    dr = client.post(
        "/api/dub",
        data={"source_lang": "en-IN", "target_lang": "hi-IN", "consent": "true"},
        files={"audio": ("a.wav", b"RIFF0000WAVEfmt ", "audio/wav")},
        headers=device_a,
    )
    assert dr.status_code == 200
    with closing(app_mod._db()) as conn:
        assert conn.execute("SELECT COUNT(*) FROM dub_jobs WHERE device_id=?", (dev,)).fetchone()[0] == 0


def test_letter_bypasses_tts_cache_and_offline_does_not_poison_live(client, device_a, monkeypatch):
    today = app_mod.diary_today().isoformat()
    make_entry(client, device_a, "Morning tea with family.", explicit_date=today)
    make_entry(client, device_a, "Evening walk in the breeze.", explicit_date=today)

    # Offline call caches with :off: tag
    r_off = client.post("/api/letter", json={"lang": "en-IN"}, headers=device_a)
    assert r_off.status_code == 200 and r_off.json()["cached"] is False

    # Turn on live key; must NOT serve the offline cached letter
    sarvam_client.clear_tts_cache()
    monkeypatch.setenv("SARVAM_API_KEY", "srv-key")
    seen_bypass: list[bool] = []
    seen_digest: list[str] = []

    async def fake_chat(system, user, max_tokens=900):
        seen_digest.append(user)
        return {"letter": "Live letter."}

    async def fake_speak(text, lang, speaker="priya"):
        seen_bypass.append(sarvam_client._TTS_BYPASS_CACHE.get())
        return ["Zm9v"]

    monkeypatch.setattr(app_mod.sarvam_client, "chat_json", fake_chat)
    monkeypatch.setattr(app_mod.sarvam_client, "speak_bulbul", fake_speak)

    r_live = client.post("/api/letter", json={"lang": "en-IN"}, headers=device_a)
    assert r_live.status_code == 200
    body = r_live.json()
    assert body["cached"] is False and body["letter"] == "Live letter."
    assert body["audio_b64"] == "Zm9v" and body["audio_chunks_b64"] == ["Zm9v"]
    assert seen_bypass == [True]
    assert len(sarvam_client._TTS_CACHE) == 0

    # Stored letter_cache row omits duplicate audio_b64; read reconstructs it.
    dev = device_a["X-Device-Id"]
    with closing(app_mod._db()) as conn:
        raw_payload = conn.execute(
            "SELECT payload FROM letter_cache WHERE cache_key LIKE ?", (f"{dev}:%",)
        ).fetchone()[0]
    assert "audio_b64" not in json.loads(raw_payload)
    r_cached = client.post("/api/letter", json={"lang": "en-IN"}, headers=device_a)
    assert r_cached.status_code == 200
    assert r_cached.json()["cached"] is True
    assert r_cached.json()["audio_b64"] == "Zm9v"


def test_letter_uses_newest_14_entries(client, device_a, monkeypatch):
    today = app_mod.diary_today().isoformat()
    for i in range(16):
        make_entry(client, device_a, f"Diary marker_{i:02d} text.", explicit_date=today)

    captured: list[str] = []
    monkeypatch.setenv("SARVAM_API_KEY", "srv-key")

    async def fake_chat(system, user, max_tokens=900):
        captured.append(user)
        return {"letter": "Warm letter."}

    async def fake_speak(text, lang, speaker="priya"):
        return ["Zm9v"]

    monkeypatch.setattr(app_mod.sarvam_client, "chat_json", fake_chat)
    monkeypatch.setattr(app_mod.sarvam_client, "speak_bulbul", fake_speak)

    r = client.post("/api/letter", json={"lang": "en-IN"}, headers=device_a)
    assert r.status_code == 200
    assert len(captured) == 1
    assert "marker_00" not in captured[0]
    assert "marker_01" not in captured[0]
    assert "marker_15" in captured[0]


def test_voice_preview_checks_kill_switch_before_cache(client, device_a, monkeypatch):
    monkeypatch.setenv("SARVAM_API_KEY", "srv-key")
    sarvam_client.clear_tts_cache()

    async def fake_speak(text, lang, speaker="priya"):
        key = (sarvam_client.chunk_text(text)[0], lang, speaker)
        sarvam_client._TTS_CACHE[key] = "Zm9v"
        return ["Zm9v"]

    monkeypatch.setattr(app_mod.sarvam_client, "speak_bulbul", fake_speak)
    r1 = client.post("/api/voice/preview", json={"voice": "priya", "lang": "en-IN"}, headers=device_a)
    assert r1.status_code == 200

    monkeypatch.setenv("DEMO_KILL_SWITCH", "1")
    r2 = client.post("/api/voice/preview", json={"voice": "priya", "lang": "en-IN"}, headers=device_a)
    assert r2.status_code == 503


def test_semantic_search_saves_batch1_on_batch2_failure_and_degrades_on_429(client, device_a, monkeypatch):
    dev = device_a["X-Device-Id"]
    today = app_mod.diary_today().isoformat()
    for i in range(66):
        make_entry(client, device_a, f"Entry number {i} about gardening.", explicit_date=today)

    monkeypatch.setenv("SARVAM_API_KEY", "srv-key")
    calls = {"n": 0}

    async def partial_embed(texts):
        calls["n"] += 1
        if calls["n"] == 3:  # 1: query, 2: batch 1 (64), 3: batch 2 (2)
            return None
        return [[1.0, 0.0] for _ in texts]

    monkeypatch.setattr(app_mod.sarvam_client, "embed_texts", partial_embed)
    r = client.post("/api/search/semantic", json={"consent": True, "query": "gardening"}, headers=device_a)
    assert r.status_code == 200
    assert r.json()["mode"] == "keyword"
    with closing(app_mod._db()) as conn:
        saved = conn.execute(
            "SELECT COUNT(*) FROM entry_embeddings WHERE device_id=?", (dev,)
        ).fetchone()[0]
    assert saved == 64

    # 429 quota cap degrades cleanly to keyword search
    monkeypatch.setenv("PER_IP_DAILY_CAP", "0")
    r429 = client.post("/api/search/semantic", json={"consent": True, "query": "gardening"}, headers=device_a)
    assert r429.status_code == 200
    assert r429.json()["mode"] == "keyword"


def test_ask_honors_found_false_and_unknown_api_404_json(client, device_a, monkeypatch):
    make_entry(client, device_a, "Went to the library and read history books.")
    monkeypatch.setenv("SARVAM_API_KEY", "srv-key")

    async def fake_chat(system, user, max_tokens=900):
        if "search filter" in system:
            return {"person": None, "interaction": "library", "mode": "all"}
        return {"found": False, "answer": "   "}

    monkeypatch.setattr(app_mod.sarvam_client, "chat_json", fake_chat)
    r = client.post("/api/ask", json={"question": "Did I go to the library?"}, headers=device_a)
    assert r.status_code == 200
    body = r.json()
    assert body["no_match"] is True
    assert body["citations"] == []
    assert body["answer"].strip() != ""

    wrong_method = client.get("/api/ask", headers=device_a)
    assert wrong_method.status_code == 405
    assert "POST" in wrong_method.headers.get("allow", "")
    assert wrong_method.headers["content-type"].startswith("application/json")

    bare = client.get("/api", headers=device_a)
    assert bare.status_code == 404
    assert bare.headers["content-type"].startswith("application/json")

    miss = client.get("/api/definitely-does-not-exist", headers=device_a)
    assert miss.status_code == 404
    assert miss.headers["content-type"].startswith("application/json")
