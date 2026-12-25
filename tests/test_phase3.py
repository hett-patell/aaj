"""Phase 3: people pages, share letter card, on this day, weekly insight.

Frontend features are guarded by static contract tests (hooks + i18n parity)
plus API tests for the data the people timeline is built from.
"""

from pathlib import Path

from tests.conftest import make_entry

ROOT = Path(__file__).resolve().parent.parent
APP_JS = (ROOT / "web" / "app.js").read_text(encoding="utf-8")
INDEX = (ROOT / "web" / "index.html").read_text(encoding="utf-8")
CSS = (ROOT / "web" / "styles.css").read_text(encoding="utf-8")

PHASE3_KEYS = [
    "personBack", "personMentions", "personMentionOne", "personFirst",
    "personLast", "personTimeline", "personSampleNote", "personOwnNote",
    "personSampleSection", "personEmpty", "personEmptyBody", "personOpen",
    "personView", "onThisDayTitle", "onThisDayYear", "onThisDayMonth",
    "onThisDayWeek", "onThisDayFallback", "onThisDayFallbackBody",
    "shareBtn", "shareTitle", "sharePickLine", "shareHideNames",
    "sharePreviewNote", "shareDownload", "shareShare", "shareCardKicker",
    "shareCardFooter", "shareDone", "shareFailed", "weeklyInsightTitle",
    "weeklyInsightBody", "weeklyInsightPerson", "weeklyInsightLightest",
    "weeklyInsightSample",
]


def test_phase3_i18n_keys_in_both_languages():
    for key in PHASE3_KEYS:
        assert APP_JS.count(key + ":") >= 2, key


def test_phase3_hooks_present():
    for hook in ["screen-person", "personBody", "sharePanel", "shareCanvas",
                 "shareLineSelect", "shareHideNames", "shareDownloadBtn",
                 "shareGoBtn", "shareCardBtn"]:
        assert hook in INDEX, hook
    for fn in ["personMentions", "openPerson", "renderPerson",
               "personTimelineHTML", "onThisDayPick", "renderOnThisDay",
               "letterSentences", "hideNamesIn", "drawShareCard",
               "shareCardBlob", "weeklyInsightHTML"]:
        assert "function " + fn in APP_JS, fn
    # Names hidden by default; no auto-post anywhere in share flow.
    assert "shareHideNames: true" in APP_JS
    assert 'id="shareHideNames" checked' in INDEX
    # People chips are real buttons (tap targets), not nested in entry button.
    assert 'class="person-chip" data-person=' in APP_JS
    assert "entry-card-main" in APP_JS and ".person-chip" in CSS
    assert "prefers-reduced-motion" in CSS


def test_people_timeline_data_quotes_and_separation(client, device_a):
    make_entry(client, device_a, "Chai with Baa at home, happy.",
               explicit_date="2026-12-20")
    make_entry(client, device_a, "Baa called in the evening, calm.",
               explicit_date="2026-12-24")
    make_entry(client, device_a, "Walked alone by the lake, calm.",
               explicit_date="2026-12-24")
    entries = client.get("/api/entries?include_sample=0",
                         headers=device_a).json()["entries"]
    mentions = [e for e in entries
                if any(p["name"] == "Baa" for p in e["people"])]
    assert len(mentions) == 2
    assert {e["date"] for e in mentions} == {"2026-12-20", "2026-12-24"}
    for e in mentions:
        for p in e["people"]:
            assert p["quote"] and p["quote"] in e["transcript"]
            assert e["mood_label"]
    insights = client.get("/api/insights?include_sample=0",
                          headers=device_a).json()
    assert {p["name"]: p["count"] for p in insights["people"]}["Baa"] == 2
    # Sample people never leak into own insights.
    assert all(not e["is_sample"] for e in entries)


def test_on_this_day_source_dates(client, device_a):
    make_entry(client, device_a, "A week ago I felt calm at home.",
               explicit_date="2026-12-18")
    entries = client.get("/api/entries?include_sample=0",
                         headers=device_a).json()["entries"]
    assert [e["date"] for e in entries] == ["2026-12-18"]
