"""8 added languages (mr/bn/ta/te/kn/ml/pa/od): UI i18n parity, prompts,
letter/translation/voice coverage, script detection, labelled samples.

UI dictionaries are drafts pending native-speaker review; these tests guard
completeness and wiring, not translation quality.
"""

import json
import re
import shutil
import subprocess
from pathlib import Path

import pytest

from server import app as app_mod
from server import heuristic
from tests.conftest import make_entry

ROOT = Path(__file__).resolve().parent.parent
APP_JS = (ROOT / "web" / "app.js").read_text(encoding="utf-8")
INDEX = (ROOT / "web" / "index.html").read_text(encoding="utf-8")
CSS = (ROOT / "web" / "styles.css").read_text(encoding="utf-8")
SEED = json.loads((ROOT / "server" / "seed_entries.json").read_text("utf-8"))

NEW = ["mr", "bn", "ta", "te", "kn", "ml", "pa", "od"]
UI_LANGS = ["en", "gu"] + NEW
ALL_CODES = ["en-IN", "gu-IN", "hi-IN"] + [c + "-IN" for c in NEW]


def _i18n_via_node():
    if not shutil.which("node"):
        pytest.skip("node unavailable")
    script = (
        "const fs=require('fs');const s=fs.readFileSync('web/app.js','utf8');"
        "const seg=s.slice(s.indexOf('const I18N ='),s.indexOf('let lang ='));"
        "const I18N=eval('('+seg.replace('const I18N =','')"
        ".replace(/;\\s*$/,'')+')');"
        "const pseg=s.slice(s.indexOf('const PROMPTS_EXTRA ='),"
        "s.indexOf('PROMPTS.forEach'));"
        "const EXTRA=eval('('+pseg.replace('const PROMPTS_EXTRA =','')"
        ".replace(/;\\s*$/,'')+')');"
        "console.log(JSON.stringify({i18n:I18N,extra:EXTRA}))"
    )
    out = subprocess.run(["node", "-e", script], cwd=ROOT,
                         capture_output=True, text=True, timeout=30)
    assert out.returncode == 0, out.stderr
    return json.loads(out.stdout)


def test_ui_i18n_parity_and_placeholders():
    data = _i18n_via_node()
    i18n = data["i18n"]
    assert sorted(i18n) == sorted(UI_LANGS)
    en_keys = set(i18n["en"])
    assert len(en_keys) >= 280
    for code in UI_LANGS:
        assert set(i18n[code]) == en_keys, code
        for key, value in i18n[code].items():
            assert isinstance(value, str) and value.strip(), (code, key)
            assert sorted(re.findall(r"\{\w+\}", value)) == sorted(
                re.findall(r"\{\w+\}", i18n["en"][key])), (code, key)
    # New dictionaries are actually translated, not English copies
    # (brand/loanwords may coincide for a few keys only).
    for code in NEW:
        same = [k for k in en_keys if i18n[code][k] == i18n["en"][k]]
        assert len(same) <= 3, (code, same)
    # Embedded web prompts cover every UI language + Hindi, 16 each.
    for code in NEW + ["hi"]:
        assert len(data["extra"][code]) == 16
        assert all(p.strip() for p in data["extra"][code])


def test_language_picker_and_letter_options_and_fonts():
    assert 'id="langSelect"' in INDEX
    for code in UI_LANGS:
        assert f'<option value="{code}"' in INDEX, code
    for code in ALL_CODES:  # letter picker: all 11 incl. Hindi
        assert f'<option value="{code}">' in INDEX, code
    for family in ["Noto+Sans+Bengali", "Noto+Sans+Tamil", "Noto+Sans+Telugu",
                   "Noto+Sans+Kannada", "Noto+Sans+Malayalam",
                   "Noto+Sans+Gurmukhi", "Noto+Sans+Oriya"]:
        assert family in INDEX, family
    for code in NEW:
        assert f"body.lang-{code}" in CSS, code
    assert 'data-i18n="i18nNote"' in INDEX  # draft-translation label
    assert "translateTarget" in APP_JS and "detectScriptLang" in APP_JS
    # Odia: BCP-47 locale is or-IN, Sarvam API code is od-IN.
    assert 'locale: "or-IN", api: "od-IN"' in APP_JS


def test_seed_prompts_and_labelled_samples():
    assert len(SEED["prompts"]) == 16
    for prompt in SEED["prompts"]:
        for code in ["en", "gu", "hi"] + NEW:
            assert prompt.get(code, "").strip(), (code, prompt)
    by_lang = {}
    for entry in SEED["entries"]:
        by_lang.setdefault(entry["language"], []).append(entry)
    for code in NEW:
        samples = by_lang[code + "-IN"]
        assert len(samples) == 1, code
        sample = samples[0]
        assert sample["is_sample"] is True
        # Labelled as a sample in its own language's title.
        assert sample["title"].split(":")[0].strip()
        for tag in sample["people"] + sample["themes"]:
            assert tag["quote"] in sample["transcript"], (code, tag)


def test_script_detection():
    cases = {
        "आज सकाळी आईशी बोलणं झालं": "hi-IN",  # Devanagari defaults Hindi
        "আজ সকালে মায়ের সঙ্গে কথা হলো": "bn-IN",
        "இன்று காலை அம்மாவிடம் பேசினேன்": "ta-IN",
        "ఈరోజు ఉదయం అమ్మతో మాట్లాడాను": "te-IN",
        "ಇಂದು ಬೆಳಿಗ್ಗೆ ಅಮ್ಮನ ಜೊತೆ ಮಾತನಾಡಿದೆ": "kn-IN",
        "ഇന്ന് രാവിലെ അമ്മയോട് സംസാരിച്ചു": "ml-IN",
        "ਅੱਜ ਸਵੇਰੇ ਮੰਮੀ ਨਾਲ ਗੱਲ ਹੋਈ": "pa-IN",
        "ଆଜି ସକାଳେ ମା'ଙ୍କ ସହ କଥା ହେଲା": "od-IN",
        "આજે સવારે બા સાથે વાત થઈ": "gu-IN",
        "Today was a good day": "en-IN",
    }
    for text, expected in cases.items():
        assert heuristic.detect_language(text) == expected, text


def test_letter_resolution_heuristic_and_voice_preview():
    assert set(app_mod.SUPPORTED_LANGS) == set(ALL_CODES)
    for code in ALL_CODES:
        assert app_mod.resolve_letter_lang(code, []) == code
        assert app_mod.resolve_letter_lang(code[:2], []) == code
        assert code in app_mod.VOICE_PREVIEW_TEXT
        assert app_mod.VOICE_PREVIEW_TEXT[code].strip()
    # Unsupported requests never reach Bulbul/Mayura as-is.
    assert app_mod.resolve_letter_lang("as-IN", []) == "en-IN"
    assert app_mod.resolve_letter_lang(
        "auto", [{"language": "as-IN"}]) == "en-IN"
    assert app_mod.resolve_letter_lang(
        "auto", [{"language": "ta-IN"}, {"language": "ta-IN"},
                 {"language": "en-IN"}]) == "ta-IN"
    entries = [{"win": "walked", "people": [{"name": "Amma"}],
                "mood_label": "calm"}]
    for code in NEW:
        letter = app_mod._heuristic_letter(entries, code + "-IN")
        assert "Amma" in letter and "walked" in letter, code
        assert len(letter) <= 850
    # Existing en/gu/hi heuristic letters unchanged in spirit.
    assert "આ અઠવાડિયે" in app_mod._heuristic_letter(entries, "gu-IN")
    assert "हफ़्ते" in app_mod._heuristic_letter(entries, "hi-IN")
    assert "This week" in app_mod._heuristic_letter(entries, "en-IN")


def test_letter_endpoint_new_language(client, device_a):
    from server.app import diary_today
    today = diary_today().isoformat()
    make_entry(client, device_a, "இன்று அம்மாவிடம் பேசினேன், மகிழ்ச்சி.",
               explicit_date=today)
    make_entry(client, device_a, "மாலை நடக்கப் போனேன், அமைதி.",
               explicit_date=today)
    body = client.post("/api/letter", json={"lang": "ta-IN"},
                       headers=device_a).json()
    assert body["lang"] == "ta-IN"
    assert "இந்த வாரம்" in body["letter"]


def test_translation_target_validation(client, device_a):
    entry = make_entry(client, device_a, "Today was calm and good.")
    bad = client.get(f"/api/entries/{entry['id']}/translation?to=as-IN",
                     headers=device_a)
    assert bad.status_code == 422
    ok = client.get(f"/api/entries/{entry['id']}/translation?to=ml-IN",
                    headers=device_a)
    assert ok.status_code == 200
    body = ok.json()
    assert body["to"] == "ml-IN" and body["from"] == "en-IN"
    # No key in tests: honest empty fallback, transcript untouched.
    assert body["translation"] == "" and body["source"] == "fallback"
    same = client.get(f"/api/entries/{entry['id']}/translation?to=en-IN",
                      headers=device_a).json()
    assert same["source"] == "same-language"
    assert same["translation"] == "Today was calm and good."
