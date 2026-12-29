"""Aaj backend tests. Sarvam is always mocked -- no live spend."""

import json
import stat
from datetime import date, datetime, time, timedelta, timezone

import asyncio

from server import app as app_mod
from server import heuristic, sarvam_client
from tests.conftest import make_entry

IST = timezone(timedelta(hours=5, minutes=30))


# ---------------------------------------------------------------- health
def test_health(client):
    response = client.get("/health")
    body = response.json()
    assert response.headers["cache-control"] == "no-store"
    assert body["ok"] is True
    assert body["key_configured"] is False
    assert body["entries_loaded"] == 2  # embedded fallback seed
    assert "saaras:v4" in body["products"]
    assert body["caps"]["per_ip_daily"] == 60
    assert body["caps"]["global_daily"] == 1000
    assert body["caps"]["kill_switch"] is False


def test_sqlite_database_file_is_owner_only(client):
    with app_mod.closing(app_mod._db()):
        pass
    mode = stat.S_IMODE(app_mod._db_path().stat().st_mode)
    assert mode & 0o077 == 0


def test_private_diary_api_responses_are_not_cacheable(client, device_a):
    response = client.get("/api/entries?include_sample=0", headers=device_a)
    assert response.status_code == 200
    assert response.headers["cache-control"] == "no-store"
    generation = client.get("/api/entries/generation", headers=device_a)
    assert generation.status_code == 200
    assert generation.json() == {"generation": 0}
    assert generation.headers["cache-control"] == "no-store"


def test_device_header_required(client):
    assert client.get("/api/entries").status_code == 400
    assert client.post("/api/ask", json={"question": "hi"}).status_code == 400


# ------------------------------------------------------------ diary date
def test_diary_date_before_4am_is_previous_day():
    before = datetime(2026, 12, 25, 2, 30, tzinfo=IST)
    after = datetime(2026, 12, 25, 4, 0, tzinfo=IST)
    assert app_mod.diary_today(before) == date(2026, 12, 24)
    assert app_mod.diary_today(after) == date(2026, 12, 25)


def test_tz_date_ignored_unless_explicit(client, device_a):
    entry = make_entry(client, device_a, "A calm day at home.",
                       tz_date="2020-01-01")
    assert entry["date"] == app_mod.diary_today().isoformat()
    explicit = make_entry(client, device_a, "Backdated entry, calm.",
                          explicit_date="2020-01-02")
    assert explicit["date"] == "2020-01-02"
    assert explicit["diary_date"] == "2020-01-02"


# ------------------------------------------------ delete generation races
def test_stale_text_write_after_delete_all_is_rejected(client, device_a):
    make_entry(client, device_a, "This entry will be deleted.")
    deleted = client.delete("/api/entries", headers=device_a)
    assert deleted.status_code == 200
    assert deleted.json()["generation"] == 1

    stale = client.post("/api/entries/text",
                        json={"transcript": "Stale queued entry.",
                              "delete_generation": 0},
                        headers=device_a)
    assert stale.status_code == 409
    assert client.get("/api/entries?include_sample=0",
                      headers=device_a).json()["total"] == 0


def test_stale_audio_write_after_delete_all_is_rejected(client, device_a):
    client.delete("/api/entries", headers=device_a)
    stale = client.post(
        "/api/entries/audio",
        files={"audio": ("entry.webm", b"audio", "audio/webm")},
        data={"delete_generation": "0"},
        headers=device_a)
    assert stale.status_code == 409
    assert client.get("/api/entries?include_sample=0",
                      headers=device_a).json()["total"] == 0


def test_missing_delete_generation_is_rejected(client, device_a):
    response = client.post("/api/entries/text",
                           json={"transcript": "No generation token."},
                           headers=device_a)
    assert response.status_code == 428


def test_ingress_generation_database_failure_fails_closed(
        client, device_a, monkeypatch):
    def unavailable_db(*args, **kwargs):
        raise RuntimeError("database unavailable")
    monkeypatch.setattr(app_mod, "_db", unavailable_db)
    response = client.post(
        "/api/entries/text",
        json={"transcript": "Must not use a fresh generation.",
              "delete_generation": 0},
        headers=device_a)
    assert response.status_code == 503


def test_corrupt_delete_generation_fails_closed(client, device_a):
    device = device_a["X-Device-Id"]
    with app_mod.closing(app_mod._db()) as conn:
        app_mod._meta_set(conn, device, "delete_gen", "not-a-number")
        conn.commit()
    response = client.post(
        "/api/entries/text",
        json={"transcript": "Corrupt metadata must block writes.",
              "delete_generation": 0},
        headers=device_a)
    assert response.status_code == 503


def test_letter_cache_invalidation_uses_exact_device_prefix(client, device_a):
    with app_mod.closing(app_mod._db()) as conn:
        conn.execute(
            "INSERT INTO letter_cache(cache_key,payload,created_at) VALUES(?,?,?)",
            ("deviceXa:2026-12-21:1:en-IN:priya:sig", "other", "2026-12-25"))
        conn.execute(
            "INSERT INTO letter_cache(cache_key,payload,created_at) VALUES(?,?,?)",
            ("device_a:2026-12-21:1:en-IN:priya:sig", "own", "2026-12-25"))
        app_mod.invalidate_letter_cache(conn, "device_a")
        remaining = [r["cache_key"] for r in conn.execute(
            "SELECT cache_key FROM letter_cache")]
    assert remaining == ["deviceXa:2026-12-21:1:en-IN:priya:sig"]


# ------------------------------------------------------------------ CRUD
def test_text_entry_crud_and_search(client, device_a):
    entry = make_entry(client, device_a,
                       "Today I finished the report and felt happy. "
                       "Priya helped me a lot.")
    assert entry["is_sample"] is False
    assert entry["mood_label"] in heuristic.MOOD_SCORES
    assert entry["mood_score"] == heuristic.MOOD_SCORES[entry["mood_label"]]
    for person in entry["people"]:
        assert person["quote"] in entry["transcript"]

    listed = client.get("/api/entries?include_sample=0",
                        headers=device_a).json()
    assert listed["total"] == 1 and listed["streak"] >= 1

    found = client.get("/api/entries?include_sample=0&q=Priya",
                       headers=device_a).json()
    assert found["total"] == 1
    missing = client.get("/api/entries?include_sample=0&q=zzzz",
                         headers=device_a).json()
    assert missing["total"] == 0

    patched = client.patch(f"/api/entries/{entry['id']}",
                           json={"title": "Report done", "expected_revision": entry["revision"]},
                           headers=device_a).json()["entry"]
    assert patched["title"] == "Report done"

    assert client.delete(f"/api/entries/{entry['id']}",
                         headers=device_a).status_code == 200
    assert client.get("/api/entries?include_sample=0",
                      headers=device_a).json()["total"] == 0


def test_delete_all_own_only(client, device_a, device_b):
    make_entry(client, device_a, "Device A entry, calm.")
    make_entry(client, device_b, "Device B entry, calm.")
    assert client.delete("/api/entries", headers=device_a).json()["deleted"] == 1
    assert client.get("/api/entries?include_sample=0",
                      headers=device_b).json()["total"] == 1


def test_device_isolation(client, device_a, device_b):
    entry = make_entry(client, device_a, "Private entry, stressed about work.")
    assert client.get("/api/entries?include_sample=0",
                      headers=device_b).json()["total"] == 0
    # Other device cannot patch/delete/translate it (404, no leak).
    assert client.patch(f"/api/entries/{entry['id']}",
                        json={"title": "x"}, headers=device_b).status_code == 404
    assert client.delete(f"/api/entries/{entry['id']}",
                         headers=device_b).status_code == 404
    assert client.get(f"/api/entries/{entry['id']}/translation",
                      headers=device_b).status_code == 404
    # Sample entries are read-only for everyone.
    sample = client.get("/api/entries", headers=device_a).json()["entries"]
    sample = [e for e in sample if e["is_sample"]][0]
    assert client.delete(f"/api/entries/{sample['id']}",
                         headers=device_a).status_code == 403


# ---------------------------------------------------------------- sample
def test_sample_merge_and_clear(client, device_a):
    merged = client.get("/api/entries", headers=device_a).json()
    assert merged["total"] == 2
    assert all(e["is_sample"] for e in merged["entries"])
    dates = sorted(e["date"] for e in merged["entries"])
    today = app_mod.diary_today()
    assert dates == [(today - timedelta(days=1)).isoformat(),
                     today.isoformat()]

    assert client.post("/api/sample/clear", headers=device_a).status_code == 200
    assert client.get("/api/entries", headers=device_a).json()["total"] == 0
    # Explicit include_sample=1 still overrides the flag.
    assert client.get("/api/entries?include_sample=1",
                      headers=device_a).json()["total"] == 2
    # Clearing is per-device.
    assert client.get("/api/entries",
                      headers={"X-Device-Id": "other-device-1111-2222-3333-44455"}).json()["total"] == 2


def test_seed_file_loading_redates_and_validates_quotes(
        client, device_a, tmp_path, monkeypatch):
    seed = {
        "entries": [
            {"transcript": "બા સાથે ચા પીધી, બહુ મજા આવી.",
             "language": "gu-IN", "title": "Chai", "mood_label": "joyful",
             "people": [{"name": "બા", "quote": "બા સાથે ચા"},
                        {"name": "Ghost", "quote": "not in transcript"}],
             "themes": [{"name": "family", "quote": "બા સાથે"}]},
            {"transcript": "Work was stressful today, deadline pressure.",
             "language": "en-IN", "title": "Work", "mood_label": "stressed",
             "people": [], "themes": []},
            {"transcript": "Calm evening walk.", "language": "en-IN",
             "title": "Walk", "mood_label": "calm", "people": [],
             "themes": []},
        ],
        "prompts": [{"gu": "g", "en": "e", "hi": "h"}],
    }
    seed_path = tmp_path / "seed_entries.json"
    seed_path.write_text(json.dumps(seed, ensure_ascii=False), encoding="utf-8")
    monkeypatch.setenv("AAJ_SEED_PATH", str(seed_path))

    body = client.get("/api/entries", headers=device_a).json()
    assert body["total"] == 3
    today = app_mod.diary_today()
    assert sorted(e["date"] for e in body["entries"]) == [
        (today - timedelta(days=d)).isoformat() for d in (2, 1, 0)]
    chai = [e for e in body["entries"] if e["title"] == "Chai"][0]
    assert chai["mood_label"] == "happy" and chai["mood_score"] == 2
    assert [p["name"] for p in chai["people"]] == ["બા"]  # Ghost dropped
    prompts = client.get("/api/prompts", headers=device_a).json()["prompts"]
    assert prompts == seed["prompts"]


# -------------------------------------------------------- streak/insights
def test_streak_and_insights(client, device_a):
    today = app_mod.diary_today()
    for days_ago, text in [
            (2, "Happy day, finished my work with Priya."),
            (1, "Tired day, lots of work."),
            (0, "Calm morning, chai with Priya at home.")]:
        make_entry(client, device_a, text,
                   explicit_date=(today - timedelta(days=days_ago)).isoformat())
    body = client.get("/api/insights?include_sample=0",
                      headers=device_a).json()
    assert body["streak"] == 3
    assert body["total"] == 3
    assert len(body["mood_series"]) == 3
    assert all(m["label"] in heuristic.MOOD_SCORES
               for m in body["mood_series"])
    people = {p["name"]: p["count"] for p in body["people"]}
    assert people.get("Priya") == 2
    assert {lang["code"] for lang in body["languages"]} == {"en-IN"}


# ------------------------------------------------------------- ask diary
def test_ask_fallback_grounded_and_no_match(client, device_a):
    today = app_mod.diary_today()
    make_entry(client, device_a, "Chai with Priya at home, very happy.",
               explicit_date=(today - timedelta(days=3)).isoformat())
    make_entry(client, device_a, "Office work with Rahul, tired.",
               explicit_date=(today - timedelta(days=1)).isoformat())

    resp = client.post("/api/ask",
                       json={"question": "When did I last meet Priya?",
                             "include_sample": 0},
                       headers=device_a).json()
    assert resp["no_match"] is False
    assert len(resp["citations"]) == 1
    assert resp["citations"][0]["date"] == (today - timedelta(days=3)).isoformat()
    assert "Priya" in resp["answer"] or "chai" in resp["answer"].lower()

    resp = client.post("/api/ask",
                       json={"question": "When did I meet Zoya?",
                             "include_sample": 0},
                       headers=device_a).json()
    assert resp["no_match"] is True
    assert resp["citations"] == []
    assert "No entry" in resp["answer"]


def test_ask_model_filter_applied_by_code(client, device_a, monkeypatch):
    monkeypatch.setenv("SARVAM_API_KEY", "test-key-not-real")
    today = app_mod.diary_today()
    make_entry(client, device_a, "Chai with Priya at home.",
               explicit_date=(today - timedelta(days=5)).isoformat())
    walk = make_entry(client, device_a, "Walk with Priya in the park.",
               explicit_date=(today - timedelta(days=1)).isoformat())
    calls = []

    async def fake_chat(system, user, max_tokens=900):
        calls.append(system)
        if "search filter" in system:
            return {"person": "Priya", "interaction": None,
                    "date_from": None, "date_to": None, "mode": "latest"}
        return {"found": True, "answer": "You last met Priya yesterday for a walk.",
                "evidence": [{"id": walk["id"], "quote": "Walk with Priya in the park."}]}

    monkeypatch.setattr(sarvam_client, "chat_json", fake_chat)
    resp = client.post("/api/ask",
                       json={"question": "Priya sathe chhelle kyare malyo?",
                             "include_sample": 0},
                       headers=device_a).json()
    assert resp["filter"]["mode"] == "latest"
    assert len(resp["citations"]) == 1
    assert resp["citations"][0]["date"] == (today - timedelta(days=1)).isoformat()
    assert resp["citations"][0]["quote"] == walk["transcript"]
    assert not resp["degraded"]
    assert resp["answer"] == f"{walk['date']}: “{walk['transcript']}”"


# ------------------------------------------------------ analysis fallback
def test_analysis_fallback_when_model_garbage(client, device_a, monkeypatch):
    monkeypatch.setenv("SARVAM_API_KEY", "test-key-not-real")

    async def garbage_chat(system, user, max_tokens=900):
        return {"mood_label": "ecstatic", "people": [
            {"name": "Invented", "quote": "never said this"}],
            "themes": [{"name": "work", "quote": "office"}]}

    monkeypatch.setattr(sarvam_client, "chat_json", garbage_chat)
    entry = make_entry(client, device_a, "Long day at the office, tired.")
    assert entry["mood_label"] == "mixed"  # invalid enum -> mixed/0
    assert entry["people"] == []           # ungrounded quote dropped
    assert entry["themes"] == [{"name": "work", "quote": "office"}]


def test_analysis_model_none_falls_back(client, device_a, monkeypatch):
    monkeypatch.setenv("SARVAM_API_KEY", "test-key-not-real")

    async def none_chat(system, user, max_tokens=900):
        return None

    monkeypatch.setattr(sarvam_client, "chat_json", none_chat)
    entry = make_entry(client, device_a, "આજે બહુ ખુશ છું, મજા આવી.")
    assert entry["language"] == "gu-IN"
    assert entry["mood_label"] == "happy"


# ------------------------------------------------------------------ caps
def test_caps_and_kill_switch(client, device_a, monkeypatch):
    monkeypatch.setenv("SARVAM_API_KEY", "test-key-not-real")
    monkeypatch.setenv("PER_IP_DAILY_CAP", "2")

    async def none_chat(system, user, max_tokens=900):
        return None

    monkeypatch.setattr(sarvam_client, "chat_json", none_chat)
    make_entry(client, device_a, "One calm entry.")
    make_entry(client, device_a, "Two calm entry.")
    resp = client.post("/api/entries/text",
                       json={"transcript": "Three calm entry.", "delete_generation": 0},
                       headers=device_a)
    # Typed entries always save at the cap (heuristic analysis) with a
    # clear warning instead of a hard 429 losing the entry.
    assert resp.status_code == 200
    assert "Daily live limit" in resp.json()["warning"]

    # Kill switch: no live calls counted, typed entries still work,
    # audio is refused with a typed fallback message.
    monkeypatch.setenv("DEMO_KILL_SWITCH", "1")
    make_entry(client, device_a, "Typed during kill switch, calm.")
    resp = client.post("/api/entries/audio",
                       files={"audio": ("entry.webm", b"x" * 2048,
                                        "audio/webm")},
                       data={"delete_generation": "0"}, headers=device_a)
    assert resp.status_code == 503
    assert client.get("/health").json()["caps"]["kill_switch"] is True


def test_audio_without_key_and_oversize(client, device_a):
    resp = client.post("/api/entries/audio",
                       files={"audio": ("entry.m4a", b"x" * 2048, "audio/mp4")},
                       data={"delete_generation": "0"}, headers=device_a)
    assert resp.status_code == 503  # no key -> typed fallback
    resp = client.post("/api/entries/audio",
                       files={"audio": ("entry.webm", b"", "audio/webm")},
                       data={"delete_generation": "0"}, headers=device_a)
    assert resp.status_code == 422
    resp = client.post(
        "/api/entries/audio",
        files={"audio": ("entry.webm", b"x" * (4 * 1024 * 1024 + 1),
                         "audio/webm")},
        data={"delete_generation": "0"}, headers=device_a)
    assert resp.status_code == 413


def test_audio_entry_mocked_stt(client, device_a, monkeypatch):
    monkeypatch.setenv("SARVAM_API_KEY", "test-key-not-real")

    async def fake_stt(audio_bytes, filename="entry.webm",
                       content_type="application/octet-stream", keyterms=None):
        assert filename == "entry.m4a"  # iOS naming preserved
        return {"transcript": "આજે બા સાથે ચા પીધી, બહુ મજા આવી.",
                "language": "gu-IN", "segments": 3}

    async def none_chat(system, user, max_tokens=900):
        return None

    monkeypatch.setattr(sarvam_client, "transcribe_saaras", fake_stt)
    monkeypatch.setattr(sarvam_client, "chat_json", none_chat)
    resp = client.post("/api/entries/audio",
                       files={"audio": ("recording.m4a", b"x" * 4096,
                                        "audio/mp4")},
                       data={"duration_ms": "75000", "delete_generation": "0"},
                       headers=device_a)
    assert resp.status_code == 200, resp.text
    entry = resp.json()["entry"]
    assert entry["language"] == "gu-IN"
    assert entry["duration_ms"] == 75000
    assert entry["mood_label"] == "happy"


# ------------------------------------------------- letter / translation
def test_letter_not_enough_and_current_week(client, device_a):
    today = app_mod.diary_today()
    week_start = today - timedelta(days=today.weekday())
    # One entry this week, one last week -> not enough.
    make_entry(client, device_a, "Calm day this week.",
               explicit_date=week_start.isoformat())
    make_entry(client, device_a, "Happy day last week.",
               explicit_date=(week_start - timedelta(days=2)).isoformat())
    body = client.post("/api/letter", json={"include_sample": 0},
                       headers=device_a).json()
    assert body["not_enough"] is True and body["entry_count"] == 1

    forced = client.post("/api/letter",
                         json={"include_sample": 0, "force": True,
                               "lang": "en-IN"},
                         headers=device_a).json()
    assert forced["not_enough"] is False and forced["entry_count"] == 1

    make_entry(client, device_a, "Finished my work, proud and happy.",
               explicit_date=today.isoformat())
    body = client.post("/api/letter",
                       json={"include_sample": 0, "lang": "en-IN"},
                       headers=device_a).json()
    assert body["not_enough"] is False
    assert body["entry_count"] == 2  # last week's entry excluded
    assert body["letter"] and body["audio_b64"] is None  # no key
    again = client.post("/api/letter",
                        json={"include_sample": 0, "lang": "en-IN"},
                        headers=device_a).json()
    assert again["cached"] is True and again["letter"] == body["letter"]


def test_letter_bulbul_audio_mocked(client, device_a, monkeypatch):
    monkeypatch.setenv("SARVAM_API_KEY", "test-key-not-real")
    today = app_mod.diary_today()
    make_entry(client, device_a, "Happy day with Priya.",
               explicit_date=today.isoformat())
    make_entry(client, device_a, "Calm evening at home.",
               explicit_date=today.isoformat())

    async def fake_chat(system, user, max_tokens=900):
        return {"letter": "Dear diarist, a good week."}

    async def fake_speak(text, language_code="en-IN",
                         speaker=sarvam_client.BULBUL_SPEAKER):
        assert speaker == "priya"  # Het chose Priya (bulbul:v3)
        return ["ZmFrZS1hdWRpbw=="]

    monkeypatch.setattr(sarvam_client, "chat_json", fake_chat)
    monkeypatch.setattr(sarvam_client, "speak_bulbul", fake_speak)
    body = client.post("/api/letter",
                       json={"include_sample": 0, "lang": "en-IN"},
                       headers=device_a).json()
    assert body["audio_b64"] == "ZmFrZS1hdWRpbw=="
    assert body["letter"].startswith("Dear diarist")


def test_translation_fallback_and_mocked(client, device_a, monkeypatch):
    entry = make_entry(client, device_a, "આજે બહુ મજા આવી.")
    body = client.get(f"/api/entries/{entry['id']}/translation?to=en-IN",
                      headers=device_a).json()
    assert body == {"translation": "", "from": "gu-IN", "to": "en-IN",
                    "source": "fallback"}

    monkeypatch.setenv("SARVAM_API_KEY", "test-key-not-real")

    async def fake_translate(text, source, target):
        assert (source, target) == ("gu-IN", "en-IN")
        return "Had a lot of fun today.", "mayura:v1"

    monkeypatch.setattr(sarvam_client, "translate_mayura", fake_translate)
    body = client.get(f"/api/entries/{entry['id']}/translation?to=en-IN",
                      headers=device_a).json()
    assert body["translation"] == "Had a lot of fun today."
    assert body["source"] == "mayura:v1"


# ------------------------------------------------------- export / merge
def test_export_json_and_md(client, device_a):
    make_entry(client, device_a, "Happy day, finished the report.")
    body = client.get("/api/export?format=json", headers=device_a).json()
    assert len(body["entries"]) == 1  # sample excluded by default
    assert body["entries"][0]["is_sample"] is False
    resp = client.get("/api/export?format=md", headers=device_a)
    assert resp.status_code == 200
    assert "finished the report" in resp.text
    assert "attachment" in resp.headers["content-disposition"]
    assert client.get("/api/export?format=pdf",
                      headers=device_a).status_code == 422


def test_people_merge_nickname(client, device_a):
    make_entry(client, device_a, "Chai with Baa at home, happy.")
    make_entry(client, device_a, "Baa called in the evening, calm.")
    body = client.post("/api/people/merge",
                       json={"from": "Baa", "to": "Grandmother"},
                       headers=device_a).json()
    assert body["updated_entries"] == 2
    insights = client.get("/api/insights?include_sample=0",
                          headers=device_a).json()
    assert {p["name"]: p["count"] for p in insights["people"]} == {
        "Grandmother": 2}
    # Quotes remain exact substrings after rename.
    entries = client.get("/api/entries?include_sample=0",
                         headers=device_a).json()["entries"]
    for e in entries:
        for p in e["people"]:
            assert p["quote"] in e["transcript"]


# --------------------------------------------------------- client units
def test_tts_chunking():
    text = ". ".join(["Sentence number %d is here" % i for i in range(80)])
    chunks = sarvam_client.chunk_text(text)
    assert len(chunks) > 1
    assert all(len(c) <= 900 for c in chunks)


def test_stt_segmentation_and_language_majority(monkeypatch):
    """Long WAV -> <=25s segments, codemix/unknown, majority language."""
    monkeypatch.setenv("SARVAM_API_KEY", "test-key-not-real")
    # 60s of 16kHz mono 16-bit WAV (header + silence).
    wav = b"RIFF" + b"\x00" * 40 + b"\x00\x40" * 16000 * 60  # loud tone

    async def fake_wav(audio_bytes, loudnorm=True):
        return wav

    async def fake_split(w):
        return [b"s" * 2000, b"s" * 2000, b"s" * 2000]

    seen = []
    replies = iter([("પહેલો ભાગ અહીં છે", "gu-IN"),
                    ("दूसरा हिस्सा यहाँ है लंबा", "hi-IN"),
                    ("ત્રીજો ભાગ", "gu-IN")])

    async def fake_once(key, blob, name, ctype, mode, lang, keyterms=None):
        seen.append((mode, lang))
        return next(replies)

    monkeypatch.setattr(sarvam_client, "_to_wav16k", fake_wav)
    monkeypatch.setattr(sarvam_client, "_split_wav", fake_split)
    monkeypatch.setattr(sarvam_client, "_saaras_once", fake_once)
    result = asyncio.run(sarvam_client.transcribe_saaras(b"x" * 5000))
    assert result["segments"] == 3
    assert seen == [("codemix", "unknown")] * 3
    assert result["language"] == "gu-IN"  # weighted majority
    assert "પહેલો" in result["transcript"] and "दूसरा" in result["transcript"]


def test_heuristic_language_detection():
    assert heuristic.detect_language("આજે મજા આવી") == "gu-IN"
    assert heuristic.detect_language("आज बहुत अच्छा दिन था") == "hi-IN"
    assert heuristic.detect_language("Aaj bahut thak gaya, kaam zyada tha") == "hi-IN"
    assert heuristic.detect_language("Today was a good day at work") == "en-IN"


# ------------------------------------------------- Phase 0/1 robustness
def test_new_year_rollover():
    from datetime import datetime, timezone, timedelta, date
    ist = timezone(timedelta(hours=5, minutes=30))
    # 1 Jan 02:00 IST still counts as 31 Dec diary day.
    assert app_mod.diary_today(datetime(2027, 1, 1, 2, 0, tzinfo=ist)) == date(2026, 12, 31)
    assert app_mod.diary_today(datetime(2027, 1, 1, 4, 0, tzinfo=ist)) == date(2027, 1, 1)
    assert app_mod.diary_today(datetime(2026, 12, 31, 23, 59, tzinfo=ist)) == date(2026, 12, 31)
    entries = [{"date": "2026-12-30"}, {"date": "2026-12-31"},
               {"date": "2027-01-01"}]
    assert app_mod.compute_streak(entries, today=date(2027, 1, 1)) == 3
    start, end = app_mod.week_bounds(date(2027, 1, 1))  # Friday
    assert (start, end) == (date(2026, 12, 28), date(2027, 1, 3))


def test_idempotent_text_and_written_at(client, device_a):
    payload = {"transcript": "Offline entry written at night, calm.",
               "client_id": "local-abc-123",
               "explicit_date": "2026-12-24",
               "written_at": "2026-12-24T23:30:00+05:30",
               "delete_generation": 0}
    first = client.post("/api/entries/text", json=payload,
                        headers=device_a).json()
    second = client.post("/api/entries/text", json=payload,
                         headers=device_a).json()
    assert first["entry"]["id"] == second["entry"]["id"]
    assert second["deduped"] is True
    assert first["entry"]["date"] == "2026-12-24"  # written date kept
    assert first["entry"]["created_at"].startswith("2026-12-24T23:30")
    entries = client.get("/api/entries?include_sample=0",
                         headers=device_a).json()["entries"]
    assert len(entries) == 1  # exactly once


def test_letter_cache_invalidated_on_edit_and_delete(client, device_a):
    today = app_mod.diary_today()
    e1 = make_entry(client, device_a, "Happy day with Mummy.",
                    explicit_date=today.isoformat())
    make_entry(client, device_a, "Calm evening at home.",
               explicit_date=today.isoformat())
    body = client.post("/api/letter", json={"include_sample": 0,
                       "lang": "en-IN"}, headers=device_a).json()
    assert body["cached"] is False
    again = client.post("/api/letter", json={"include_sample": 0,
                        "lang": "en-IN"}, headers=device_a).json()
    assert again["cached"] is True
    client.patch(f"/api/entries/{e1['id']}",
                 json={"transcript": "Sad day, argued with Mummy.", "expected_revision": e1["revision"]},
                 headers=device_a)
    after = client.post("/api/letter", json={"include_sample": 0,
                        "lang": "en-IN"}, headers=device_a).json()
    assert after["cached"] is False  # stale letter cleared
    client.delete(f"/api/entries/{e1['id']}", headers=device_a)
    after2 = client.post("/api/letter", json={"include_sample": 0,
                         "lang": "en-IN", "force": True},
                         headers=device_a).json()
    assert after2["cached"] is False and after2["entry_count"] == 1


def test_ask_excludes_samples_by_default(client, device_a):
    # Sample entries mention people; own diary is empty -> no match,
    # never answer from samples unless explicitly requested.
    body = client.post("/api/ask", json={"question": "When did I talk to Mummy?"},
                       headers=device_a).json()
    assert body["no_match"] is True and body["citations"] == []


def test_silence_guard_and_join_and_keyterms():
    assert sarvam_client.wav_rms_db(b"RIFF" + b"\x00" * 40 +
                                    b"\x00\x00" * 16000) < -45
    assert sarvam_client.wav_rms_db(b"RIFF" + b"\x00" * 40 +
                                    b"\x00\x40" * 16000) > -45
    assert sarvam_client.join_transcripts(
        ["I talked to Mummy today", "Mummy today about chai"]) == \
        "I talked to Mummy today about chai"
    assert sarvam_client.plan_segments(29) == 2
    assert sarvam_client.plan_segments(25) == 1
    assert sarvam_client.plan_segments(31) == 2
    assert sarvam_client.plan_segments(180) == 8
    terms = sarvam_client.sanitize_keyterms(
        ["Mummy", "mummy", "  Baa  ", "x" * 100] + [f"p{i}" for i in range(60)])
    assert terms[:2] == ["Mummy", "Baa"] and len(terms) == 50
    assert all(len(t) <= 64 for t in terms)


def test_audio_silence_creates_no_entry(client, device_a, monkeypatch):
    monkeypatch.setenv("SARVAM_API_KEY", "test-key-not-real")

    async def fake_stt(audio_bytes, filename="entry.webm",
                       content_type="application/octet-stream", keyterms=None):
        return {"transcript": "", "language": None, "segments": 0,
                "silence": True}

    monkeypatch.setattr(sarvam_client, "transcribe_saaras", fake_stt)
    resp = client.post("/api/entries/audio",
                       files={"audio": ("entry.m4a", b"x" * 4096, "audio/mp4")},
                       data={"delete_generation": "0"}, headers=device_a)
    assert resp.status_code == 422
    assert client.get("/api/entries?include_sample=0",
                      headers=device_a).json()["entries"] == []


def test_ask_gives_the_model_a_spelled_out_day_for_each_entry(client, device_a, monkeypatch):
    monkeypatch.setenv("SARVAM_API_KEY", "test-key-not-real")
    today = app_mod.diary_today()
    for days in (0, 1, 4):
        make_entry(client, device_a, "Chai with Priya this morning.",
                   explicit_date=(today - timedelta(days=days)).isoformat())
    prompts = []

    async def fake_chat(system, user, max_tokens=900):
        if "search filter" in system:
            return {"person": "Priya", "interaction": None,
                    "date_from": None, "date_to": None, "mode": "all"}
        prompts.append(user)
        return {"found": True, "answer": "You had chai with Priya."}

    monkeypatch.setattr(sarvam_client, "chat_json", fake_chat)
    client.post("/api/ask", json={"question": "Priya?", "include_sample": 0},
                headers=device_a)
    older = today - timedelta(days=4)
    assert f"[{today.day} {today:%B} {today.year}, today]" in prompts[0]
    assert ", yesterday]" in prompts[0]
    assert f"[{older.day} {older:%B} {older.year}, 4 days ago]" in prompts[0]
    assert today.isoformat() not in prompts[0]
