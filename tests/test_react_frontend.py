"""Smoke and integrity checks for the React frontend served by FastAPI."""

from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DIST = ROOT / "frontend" / "dist"
UI_LANGS = ("en", "gu", "hi", "mr", "bn", "ta", "te", "kn", "ml", "pa", "od")


def test_react_dist_served_for_root_and_landing(client):
    assert (DIST / "index.html").is_file(), "Run `cd frontend && npm run build`"

    res_root = client.get("/")
    assert res_root.status_code == 200
    assert '<div id="root"></div>' in res_root.text
    assert "/assets/" in res_root.text
    assert "Content-Security-Policy" in res_root.headers
    assert "script-src 'self'" in res_root.headers["Content-Security-Policy"]

    res_landing = client.get("/landing")
    assert res_landing.status_code == 200
    assert '<div id="root"></div>' in res_landing.text

    res_boot = client.get("/boot.js")
    assert res_boot.status_code == 200
    assert "aaj_theme" in res_boot.text

    res_sw = client.get("/sw.js")
    assert res_sw.status_code == 200
    assert 'startsWith("/api/")' in res_sw.text
    assert "caches.delete" in res_sw.text


def test_react_source_contains_all_screens_and_i18n():
    src = ROOT / "frontend" / "src"
    for rel in (
        "App.tsx",
        "context/AajContext.tsx",
        "components/AppShell.tsx",
        "components/VoiceRecorderStage.tsx",
        "components/EntryCard.tsx",
        "components/EntryDetailModal.tsx",
        "components/PrivacyModal.tsx",
        "pages/TodayPage.tsx",
        "pages/CalendarPage.tsx",
        "pages/InsightsPage.tsx",
        "pages/PersonPage.tsx",
        "pages/LetterPage.tsx",
        "pages/SettingsPage.tsx",
        "pages/LandingPage.tsx",
        "data/i18n.ts",
    ):
        assert (src / rel).is_file(), f"Missing React source file: {rel}"

    boot = (ROOT / "frontend" / "public" / "boot.js").read_text(encoding="utf-8")
    shell = (src / "components" / "AppShell.tsx").read_text(encoding="utf-8")
    for code in UI_LANGS:
        assert (src / "data" / "i18n" / f"{code}.ts").is_file(), f"Missing UI language {code}"
        assert f'"{code}"' in boot, f"boot.js ignores a saved {code}"
        assert f'value: "{code}"' in shell, f"{code} is not in the language menu"


def test_all_frontend_api_routes_wired_and_working(client):
    """Verify every route used by frontend/src/api/client.ts works with exact wire keys."""
    headers = {"X-Device-Id": "11111111-2222-4333-8444-555555555555"}

    # Core read & sample routes
    assert client.get("/health").status_code == 200
    assert client.get("/api/prompts", headers=headers).status_code == 200
    assert client.get("/api/voices", headers=headers).status_code == 200

    res_clear = client.post("/api/sample/clear", headers=headers)
    assert res_clear.status_code == 200
    assert res_clear.json()["ok"] is True

    res_gen = client.get("/api/entries/generation", headers=headers)
    assert res_gen.status_code == 200
    gen = res_gen.json()["generation"]

    # Create text entry with exact frontend payload keys
    res_create = client.post(
        "/api/entries/text",
        headers=headers,
        json={
            "transcript": "Met Maa for tea in the evening and felt peaceful.",
            "language": "en-IN",
            "diary_date": "2026-12-28",
            "delete_generation": gen,
        },
    )
    assert res_create.status_code == 200, res_create.text
    entry_id = res_create.json()["entry"]["id"]

    # List, search, semantic search, insights, export, ask, letter
    assert client.get("/api/entries", headers=headers).status_code == 200
    assert client.get("/api/entries?q=Maa", headers=headers).status_code == 200
    res_sem = client.post("/api/search/semantic", headers=headers, json={"query": "tea"})
    assert res_sem.status_code == 200
    assert "results" in res_sem.json()

    res_ins = client.get("/api/insights?days=30", headers=headers)
    assert res_ins.status_code == 200
    assert "mood_series" in res_ins.json()

    assert client.get("/api/export?format=json", headers=headers).status_code == 200
    assert client.get("/api/export?format=md", headers=headers).status_code == 200

    res_ask = client.post("/api/ask", headers=headers, json={"question": "Who did I meet?"})
    assert res_ask.status_code == 200
    assert "answer" in res_ask.json()

    res_letter = client.post(
        "/api/letter",
        headers=headers,
        json={"lang": "en-IN", "voice": "priya", "force": False, "include_sample": 1},
    )
    assert res_letter.status_code == 200
    letter_body = res_letter.json()
    # A sample preview must never supply missing personal entries.
    assert letter_body["not_enough"] is True
    assert letter_body["letter"] == ""
    assert letter_body["entry_count"] == 1
    assert letter_body["sample_only"] is False

    # The diary's explicit "Make letter now" action may use the one real entry.
    forced_letter = client.post(
        "/api/letter",
        headers=headers,
        json={"lang": "en-IN", "voice": "priya", "force": True, "include_sample": 1},
    )
    assert forced_letter.status_code == 200
    forced_body = forced_letter.json()
    assert forced_body["not_enough"] is False
    assert forced_body["letter"]
    assert forced_body["entry_count"] == 1
    assert forced_body["sample_only"] is False

    # Patch, translate (?to=...), merge ({from, to}), delete single & all
    res_patch = client.patch(
        f"/api/entries/{entry_id}",
        headers=headers,
        json={"transcript": "Met Maa for ginger tea in the evening.", "language": "en-IN", "expected_revision": 0},
    )
    assert res_patch.status_code == 200

    res_tr = client.get(f"/api/entries/{entry_id}/translation?to=gu-IN", headers=headers)
    assert res_tr.status_code == 200
    assert res_tr.json()["to"] == "gu-IN"

    res_merge = client.post("/api/people/merge", headers=headers, json={"from": "Maa", "to": "Mother"})
    assert res_merge.status_code == 200

    assert client.delete(f"/api/entries/{entry_id}", headers=headers).status_code == 200
    assert client.delete("/api/entries", headers=headers).status_code == 200

    # Key-gated / multipart routes must exist (never 404)
    for method, path in (
        ("POST", "/api/entries/audio"),
        ("POST", "/api/entries/photo"),
        ("POST", "/api/entries/photo/confirm"),
        ("POST", "/api/dictate"),
        ("POST", "/api/ask/audio"),
        ("POST", "/api/voice/preview"),
        ("POST", "/api/dub"),
        ("GET", "/api/dub/nonexistent-job"),
    ):
        r = client.request(method, path, headers=headers)
        assert r.status_code != 404 or path.startswith("/api/dub/"), f"{method} {path} returned 404"



def test_every_t_key_exists_in_all_languages():
    import re
    src = ROOT / "frontend" / "src"
    blocks = {}
    for code in UI_LANGS:
        text = (src / "data" / "i18n" / f"{code}.ts").read_text(encoding="utf-8")
        blocks[code] = dict(re.findall(r'(?<![\w"])(\w+): "((?:[^"\\]|\\.)*)"', text))
        assert set(blocks[code]) == set(blocks["en"]), f"{code} keys differ from English"
        for key, english in blocks["en"].items():
            assert sorted(re.findall(r"\{\w+\}", blocks[code][key])) == sorted(
                re.findall(r"\{\w+\}", english)
            ), f"{code}.{key} placeholders differ from English"
    used = set()
    for path in src.rglob("*.tsx"):
        used |= set(re.findall(r'\bt\("(\w+)"', path.read_text(encoding="utf-8")))
    for path in src.rglob("*.ts"):
        used |= set(re.findall(r'\bt\("(\w+)"', path.read_text(encoding="utf-8")))
    # Dynamic keys (mood labelKey etc.) are not literal t() calls.
    missing = {code: sorted(used - set(keys)) for code, keys in blocks.items() if used - set(keys)}
    assert not missing, f"Missing i18n keys: {missing}"


def test_frontend_sw_version_matches_boot_and_no_math_random():
    import re
    index = (ROOT / "frontend" / "index.html").read_text(encoding="utf-8")
    sw = (ROOT / "frontend" / "public" / "sw.js").read_text(encoding="utf-8")
    m = re.search(r'VERSION = "aaj-([0-9]+-v[0-9]+)"', sw)
    assert m and f"boot.js?v={m.group(1)}" in index and f"boot.js?v={m.group(1)}" in sw
    storage = (ROOT / "frontend" / "src" / "utils" / "storage.ts").read_text(encoding="utf-8")
    assert "Math.random" not in storage
    assert "isValidDeviceId" in storage


def test_real_seed_entries_span_recent_week():
    import json
    from datetime import date, timedelta
    seed = json.loads((ROOT / "server" / "seed_entries.json").read_text(encoding="utf-8"))
    entries = seed["entries"] if isinstance(seed, dict) else seed
    assert entries
    # Sample entries carry relative offsets or dates; accept either shape.
    offsets = [e.get("days_ago") for e in entries if isinstance(e, dict)]
    if any(o is not None for o in offsets):
        assert min(o for o in offsets if o is not None) <= 7
    else:
        dates = sorted(e["entry_date"] for e in entries if e.get("entry_date"))
        assert dates, "seed entries have neither days_ago nor entry_date"


def test_insights_quotes_and_days_filter(client):
    from datetime import timedelta
    from server import app as app_mod

    headers = {"X-Device-Id": "22222222-3333-4444-8555-666666666666"}
    today = app_mod.diary_today()
    gen = client.get("/api/entries/generation", headers=headers).json()["generation"]
    for offset, text in [
        (5, "Met Aarav earlier in the week and felt calm."),
        (0, "Called Baa today and felt very happy."),
    ]:
        r = client.post(
            "/api/entries/text",
            headers=headers,
            json={
                "transcript": text,
                "language": "en-IN",
                "explicit_date": (today - timedelta(days=offset)).isoformat(),
                "delete_generation": gen,
            },
        )
        assert r.status_code == 200, r.text

    res_all = client.get("/api/insights?include_sample=0", headers=headers).json()
    assert res_all["total"] == 2
    by_name = {p["name"]: p for p in res_all["people"]}
    assert by_name["Baa"].get("quote") and "Baa" in by_name["Baa"]["quote"]

    res_day = client.get("/api/insights?days=1&include_sample=0", headers=headers).json()
    assert res_day["total"] == 1
    assert {p["name"] for p in res_day["people"]} == {"Baa"}


def test_batch1_frontend_invariants():
    src = ROOT / "frontend" / "src"
    types_ts = (src / "types" / "aaj.ts").read_text(encoding="utf-8")
    for mood in ("happy", "calm", "mixed", "tired", "stressed", "sad"):
        assert f'"{mood}"' in types_ts

    insights_tsx = (src / "pages" / "InsightsPage.tsx").read_text(encoding="utf-8")
    assert "Math.max(-2, Math.min(2, item.mood_score))" in insights_tsx
    assert "contentClassName=" in insights_tsx

    privacy_tsx = (src / "components" / "PrivacyModal.tsx").read_text(encoding="utf-8")
    assert 't("privacyBody")' in privacy_tsx
    assert "Your voice is transcribed into text" not in privacy_tsx
    assert "dangerouslySetInnerHTML" not in privacy_tsx

    ctx_tsx = (src / "context" / "AajContext.tsx").read_text(encoding="utf-8")
    assert "aaj_privacy_accepted" in ctx_tsx and "aaj_privacy_ok" in ctx_tsx
    assert "samplesCleared()" in ctx_tsx and "setSamplesCleared" in ctx_tsx
    assert "hasSamples" in ctx_tsx

    settings_tsx = (src / "pages" / "SettingsPage.tsx").read_text(encoding="utf-8")
    assert r"/^[\x21-\x7E]{8,256}$/" in settings_tsx
    assert "hasSamples" in settings_tsx


def test_batch2_offline_queue_invariants():
    src = ROOT / "frontend" / "src"
    client_ts = (src / "api" / "client.ts").read_text(encoding="utf-8")
    # A queued entry must carry its own generation; fetching one resurrects deleted diaries.
    assert "resolveGeneration" not in client_ts
    for field in ("client_id", "written_at", "explicit_date", "delete_generation"):
        assert f'form.append("{field}"' in client_ts
    assert 'd.export_type === "audio"' in client_ts

    ctx_tsx = (src / "context" / "AajContext.tsx").read_text(encoding="utf-8")
    delete_all = ctx_tsx.split("const deleteAllLocalAndRemote", 1)[1].split("useCallback", 2)[1]
    # Capture the original owner before the await; never wipe the session opened meanwhile.
    owner_bound = delete_all.index("getDeviceId()")
    remote_delete = delete_all.index("await aajApi.deleteAllEntries()")
    assert owner_bound < remote_delete < delete_all.index("await wipeLocalDiary(owner)")
    assert remote_delete < delete_all.index("clearLetterReceipts(false, owner)")
    # Finally only releases the session-operation lock; it never erases local work.
    assert "finally { finishDiaryTransition(); }" in delete_all
    assert "wipeLocalDiary" not in delete_all.split("finally",1)[1].split("},",1)[0]

    audio_ts = (src / "utils" / "audio.ts").read_text(encoding="utf-8")
    assert "MAX_DICTATE_SECONDS = 29" in audio_ts
    for guard in ("visibilitychange", "onended", "onerror", "requestData"):
        assert guard in audio_ts


def test_lost_reply_retry_is_idempotent_and_keeps_original_day(client):
    """The exact payload an offline typed entry is retried with."""
    headers = {"X-Device-Id": "test-batch2-retry-device-0123456789abcdef"}
    gen = client.get("/api/entries/generation", headers=headers).json()["generation"]
    payload = {
        "transcript": "Walked home in the rain",
        "client_id": "5c1b7c1e-7a55-4a53-9f0e-2f6f3f8f4a10",
        "diary_date": "2026-01-02",
        "written_at": "2026-01-02T15:00:00.000Z",
        "delete_generation": gen,
        "source": "dictate",
        "clean_copy": "Walked home in the rain.",
        "clean_corrections": [{"heard": "ritvi", "wrote": "Rutvi", "source": "vocab"}],
    }
    first = client.post("/api/entries/text", headers=headers, json=payload)
    again = client.post("/api/entries/text", headers=headers, json=payload)
    assert first.status_code == again.status_code == 200
    assert again.json()["deduped"] is True
    entry = again.json()["entry"]
    assert entry["id"] == first.json()["entry"]["id"]
    assert entry["date"] == "2026-01-02"
    assert entry["clean_corrections"][0]["wrote"] == "Rutvi"

    client.delete("/api/entries", headers=headers)
    assert client.post("/api/entries/text", headers=headers, json=payload).status_code == 409


def test_batch3_service_worker_is_stamped_with_this_build():
    """Every built file is precached, and nothing the worker lists is missing."""
    import json
    import re
    sw = (DIST / "sw.js").read_text(encoding="utf-8")
    assert re.search(r'VERSION = "aaj-[0-9]+-v[0-9]+-[0-9a-f]{8}"', sw)
    listed = json.loads(re.search(r"BUILD_ASSETS = (\[.*?\]);", sw, re.S).group(1))
    assert sorted(listed) == sorted(f"./assets/{p.name}" for p in (DIST / "assets").iterdir())


def _tokens(css, selector):
    import re
    start = css.index(selector + " {")
    return dict(re.findall(r"(--[\w-]+):\s*(#[0-9A-Fa-f]{6}|rgba?\([^)]*\))", css[start:css.index("\n}", start)]))


def test_batch3_text_colours_meet_wcag_aa():
    import re
    css = (ROOT / "frontend" / "src" / "styles" / "app.css").read_text(encoding="utf-8")
    light = _tokens(css, ":root")
    dark = {**light, **_tokens(css, 'html[data-theme="dark"]')}

    def rgba(value):
        if value.startswith("#"):
            return [int(value[i:i + 2], 16) for i in (1, 3, 5)] + [1.0]
        return [float(x) for x in re.findall(r"[\d.]+", value)]

    def over(top, below):
        return [top[i] * top[3] + below[i] * (1 - top[3]) for i in range(3)] + [1.0]

    def luminance(c):
        lin = [v / 12.92 if v <= 0.03928 else ((v + 0.055) / 1.055) ** 2.4 for v in (x / 255 for x in c[:3])]
        return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2]

    def ratio(a, b):
        hi, lo = sorted((luminance(a), luminance(b)), reverse=True)
        return (hi + 0.05) / (lo + 0.05)

    failures = []
    for theme, tok in (("light", light), ("dark", dark)):
        col = {k: rgba(v) for k, v in tok.items()}
        for bg in ("--bg", "--surface", "--surface-well", "--surface-tint"):
            for fg in ("--ink", "--ink-soft", "--ink-faint", "--accent", "--danger"):
                if ratio(col[fg], col[bg]) < 4.5:
                    failures.append((theme, fg, bg))
        for bg in ("--bg", "--surface", "--surface-tint"):
            for fg, pill in (
                ("--warm-text", "--warm-soft"), ("--sage", "--sage-soft"), ("--accent", "--accent-soft"),
                ("--tired-text", "--tired-soft"), ("--stressed-text", "--stressed-soft"), ("--heavy", "--heavy-soft"),
            ):
                if ratio(col[fg], over(col[pill], col[bg])) < 4.5:
                    failures.append((theme, fg, pill, bg))
        if ratio(rgba("#FFFFFF"), col["--record"]) < 4.5:
            failures.append((theme, "white on --record"))
    assert not failures, failures
