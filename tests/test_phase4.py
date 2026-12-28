"""Phase 4: multi-language letter, voice picker, PWA/reminder, PDF print."""

import json
from pathlib import Path

from server import app as app_mod
from server import sarvam_client
from tests.conftest import make_entry

ROOT = Path(__file__).resolve().parent.parent
APP_JS = (ROOT / "web" / "app.js").read_text(encoding="utf-8")
INDEX = (ROOT / "web" / "index.html").read_text(encoding="utf-8")
CSS = (ROOT / "web" / "styles.css").read_text(encoding="utf-8")
SW = (ROOT / "web" / "sw.js").read_text(encoding="utf-8")

KEYS = ["letterLangLabel", "letterLangAuto", "voiceTitle", "voiceBody",
        "voicePreview", "voiceChosen", "voiceFailed", "reminderTitle",
        "reminderBody", "reminderEnable", "reminderDisable", "reminderOn",
        "reminderOff", "reminderDenied", "reminderUnsupported",
        "reminderNotifTitle", "reminderNotifBody", "installBtn",
        "installHint", "exportPdf", "printDiaryTitle", "printLetterTitle"]


def test_phase4_i18n_and_hooks():
    for key in KEYS:
        assert APP_JS.count(key + ":") >= 2, key
    for hook in ["letterLangSelect", "voiceList", "voicePreviewAudio",
                 "reminderTime", "reminderBtn", "installBtn",
                 "exportPdfBtn", "letterPdfBtn", "printArea",
                 "manifest.webmanifest", "icon-192.png"]:
        assert hook in INDEX, hook
    for fn in ["chosenVoice", "renderVoiceList", "previewVoice",
               "toggleReminder", "checkReminder", "printDiary",
               "printLetter", "initPhase4"]:
        assert "function " + fn in APP_JS, fn
    assert "@media print" in CSS and ".print-area" in CSS
    # Reminder is opt-in only: permission requested in toggle handler.
    assert "Notification.requestPermission" in APP_JS
    assert "beforeinstallprompt" in APP_JS


def test_pwa_manifest_and_sw():
    manifest = json.loads((ROOT / "web" / "manifest.webmanifest")
                          .read_text(encoding="utf-8"))
    assert manifest["short_name"] == "Aaj"
    assert manifest["display"] == "standalone"
    sizes = {i["sizes"] for i in manifest["icons"]}
    assert {"192x192", "512x512"} <= sizes
    for icon in ("icon-192.png", "icon-512.png", "icon-maskable-512.png"):
        data = (ROOT / "web" / icon).read_bytes()
        assert data[:8] == b"\x89PNG\r\n\x1a\n" and len(data) > 500
    import re as _re
    m = _re.search(r'VERSION = "aaj-([0-9]+-v[0-9]+)"', SW)
    assert m, "SW VERSION missing"
    ver = m.group(1)
    for asset in (f"boot.js?v={ver}", f"styles.css?v={ver}", f"app.js?v={ver}"):
        assert asset in INDEX and asset in SW
    assert 'startsWith("/api/")' in SW  # API never cached
    assert "caches.delete" in SW  # old shells invalidated


def test_voice_choices_are_bulbul_v3():
    assert sarvam_client.BULBUL_MODEL == "bulbul:v3"
    assert sarvam_client.VOICE_CHOICES[0] == "priya"
    assert set(sarvam_client.VOICE_CHOICES) <= set(
        sarvam_client.BULBUL_V3_SPEAKERS)
    assert {"ratan", "shubh"} <= set(sarvam_client.VOICE_CHOICES)


def test_letter_language_and_voice_resolution():
    entries = [{"language": "gu-IN"}, {"language": "gu-IN"},
               {"language": "en-IN"}]
    assert app_mod.resolve_letter_lang("auto", entries) == "gu-IN"
    assert app_mod.resolve_letter_lang("hi", entries) == "hi-IN"
    assert app_mod.resolve_letter_lang("en-IN", entries) == "en-IN"
    assert app_mod.resolve_letter_lang(None, []) == "en-IN"
    assert app_mod.resolve_voice("ishita") == "ishita"
    assert app_mod.resolve_voice("bogus_v4_persona") == "priya"


def test_letter_hi_and_voice_cache_separation(client, device_a, monkeypatch):
    # Entries this week (explicit dates relative to diary today may vary;
    # use make-now force with today's entries).
    from server.app import diary_today
    today = diary_today().isoformat()
    make_entry(client, device_a, "Aaj Baa ke saath chai pi, bahut khush.",
               explicit_date=today)
    make_entry(client, device_a, "Kaam achha raha, shaam ko walk ki.",
               explicit_date=today)
    calls = []

    async def fake_speak(text, lang, speaker="priya"):
        calls.append((lang, speaker))
        return ["Zm9v"]

    monkeypatch.setattr(sarvam_client, "speak_bulbul", fake_speak)
    monkeypatch.setattr(app_mod.sarvam_client, "speak_bulbul", fake_speak)
    monkeypatch.setattr(app_mod.sarvam_client, "key_configured", lambda: True)
    # No key in tests -> heuristic letter, but lang/voice must round-trip
    # and cache must separate by language+voice.
    r1 = client.post("/api/letter", json={"lang": "hi-IN", "voice": "ratan"},
                     headers=device_a).json()
    assert r1["lang"] == "hi-IN" and r1["voice"] == "ratan"
    assert "हफ़्ते" in r1["letter"]
    r2 = client.post("/api/letter", json={"lang": "hi-IN", "voice": "ratan"},
                     headers=device_a).json()
    assert r2["cached"] is True
    r3 = client.post("/api/letter", json={"lang": "gu-IN", "voice": "priya"},
                     headers=device_a).json()
    assert r3["lang"] == "gu-IN" and r3["cached"] is False
    r4 = client.post("/api/letter", json={"lang": "auto", "voice": "nope"},
                     headers=device_a).json()
    assert r4["voice"] == "priya"


def test_voices_endpoint_and_preview_validation(client, device_a, monkeypatch):
    data = client.get("/api/voices", headers=device_a).json()
    assert data["model"] == "bulbul:v3" and data["default"] == "priya"
    assert "shubh" in data["voices"]
    bad = client.post("/api/voice/preview", json={"voice": "x_v4"},
                      headers=device_a)
    assert bad.status_code == 422

    async def fake_speak(text, lang, speaker="priya"):
        assert speaker in sarvam_client.VOICE_CHOICES
        return ["Zm9v"]

    monkeypatch.setattr(app_mod.sarvam_client, "speak_bulbul", fake_speak)
    monkeypatch.setattr(app_mod.sarvam_client, "key_configured", lambda: True)
    ok = client.post("/api/voice/preview",
                     json={"voice": "kavya", "lang": "gu-IN"},
                     headers=device_a)
    assert ok.status_code == 200, ok.text
    assert ok.json()["voice"] == "kavya" and ok.json()["lang"] == "gu-IN"
