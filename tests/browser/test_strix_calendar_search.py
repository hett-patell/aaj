"""Production Chromium: explicit search consent, keyboard pagination, full-corpus filtering.
All data and provider responses are fictional; the adjacent fixture blocks external traffic.
"""
from contextlib import closing
from datetime import timedelta
import json
import re

from server import app as m
from tests.conftest import make_entry


def _open_calendar(page, owner):
    page.add_init_script(
        "localStorage.aaj_device_id=" + json.dumps(json.dumps(owner)) +
        ";localStorage.aaj_privacy_accepted='true';")
    page.goto("https://aaj.test/#/calendar")


def test_meaning_requires_fresh_consent_and_keyword_stays_local(app_page, client, device_a, monkeypatch):
    page, expect = app_page
    make_entry(client, device_a, "A fictional moonflower beside the pond.")
    monkeypatch.setenv("SARVAM_API_KEY", "fixture-key")
    calls, requests = [], []

    async def embedding(texts):
        calls.append(texts)
        return [[1., 0.] for _ in texts]

    monkeypatch.setattr(m.sarvam_client, "embed_texts", embedding)
    page.on("request", lambda req: requests.append(req.post_data_json)
            if req.url.endswith("/api/search/semantic") else None)
    _open_calendar(page, device_a["X-Device-Id"])
    expect(page.locator("#calendarEntries article")).to_have_count(1)
    meaning = page.get_by_role("button", name=re.compile("^Meaning"))
    keyword = page.get_by_role("button", name=re.compile("^Keyword"))
    box = page.get_by_role("searchbox", name="Search entries")
    submit = page.get_by_role("button", name="Search", exact=True)
    meaning.click()
    disclosure = page.locator("#meaningSearchDisclosure")
    expect(disclosure).to_contain_text("your whole diary to Sarvam AI")
    expect(disclosure).to_contain_text("numeric vectors on its server")
    check = page.get_by_role("checkbox", name="I agree to send this data for this search.")
    expect(check).not_to_be_checked()
    box.fill("moonflower")
    expect(submit).to_be_disabled()
    box.press("Enter")
    assert requests == [] and calls == []
    check.focus()
    check.press("Space")
    expect(check).to_be_checked()
    # Consent does not survive a changed query.
    box.fill("pond")
    expect(check).not_to_be_checked()
    expect(submit).to_be_disabled()
    check.check()
    submit.click()
    expect(page.get_by_text("Meaning matches from AI search.", exact=True)).to_be_visible()
    expect(check).not_to_be_checked()
    assert requests == [{"query": "pond", "consent": True}]
    assert len(calls) == 2
    expect(submit).to_be_disabled()
    # General diary privacy was already accepted throughout this test; it
    # cannot bypass the meaning-specific checkbox on a later query.
    keyword.click()
    box.fill("moonflower")
    submit.click()
    expect(page.get_by_text("Keyword matches from this device.", exact=True)).to_be_visible()
    expect(page.locator("#calendarEntries article")).to_have_count(1)
    assert len(calls) == 2 and len(requests) == 1


def test_calendar_keeps_dom_bounded_but_searches_all_1000_entries(app_page, client, device_a):
    page, expect = app_page
    owner = device_a["X-Device-Id"]
    today = m.diary_today()
    rows = [
        (owner, (today - timedelta(days=2) if i == 0 else today).isoformat(),
         f"{today.isoformat()}T12:00:00+05:30",
         "Rare moonflower from an older memory." if i == 0 else f"Fictional ordinary note {i:04d}.",
         "Oldest moonflower" if i == 0 else f"Fixture entry {i:04d}",
         "calm" if i == 0 else "mixed")
        for i in range(1000)
    ]
    with closing(m._db()) as conn:
        conn.executemany(
            "INSERT INTO entries(device_id,date,created_at,transcript,title,mood_label) "
            "VALUES(?,?,?,?,?,?)", rows)
        conn.commit()
    _open_calendar(page, owner)
    cards = page.locator("#calendarEntries article")
    expect(cards).to_have_count(24)
    expect(page.get_by_text("Showing 1–24 of 1000 entries", exact=True)).to_be_visible()
    previous = page.get_by_role("button",name="Previous page")
    nxt = page.get_by_role("button",name="Next page")
    expect(previous).to_be_disabled()
    nxt.focus()
    nxt.press("Enter")
    expect(page.get_by_text("Showing 25–48 of 1000 entries", exact=True)).to_be_visible()
    expect(cards).to_have_count(24)
    previous.focus()
    previous.press("Space")
    expect(page.get_by_text("Showing 1–24 of 1000 entries", exact=True)).to_be_visible()
    # Advance through every page; the oldest record remains reachable and
    # the rendered DOM never grows with the full diary.
    for index in range(1,42):
        nxt.press("Enter")
        end = min((index+1)*24,1000)
        expect(page.get_by_text(f"Showing {index*24+1}–{end} of 1000 entries", exact=True)).to_be_visible()
        expect(cards).to_have_count(end-index*24)
    expect(nxt).to_be_disabled()
    expect(cards.filter(has_text="Oldest moonflower")).to_have_count(1)
    # Changing the filter resets page position and scans every entry.
    page.get_by_label("Mood", exact=True).select_option("calm")
    expect(cards).to_have_count(1)
    expect(cards.filter(has_text="Oldest moonflower")).to_be_visible()
    page.get_by_role("button",name="Reset all").click()
    expect(cards).to_have_count(24)
    expect(page.get_by_text("Showing 1–24 of 1000 entries", exact=True)).to_be_visible()
    page.get_by_role("searchbox").fill("Rare moonflower")
    page.get_by_role("button",name="Search",exact=True).click()
    expect(cards).to_have_count(1)
    expect(cards.filter(has_text="Oldest moonflower")).to_be_visible()
    # Backend still returns full history; nothing was truncated by UI pagination.
    api_result = client.get("/api/entries?include_sample=0",headers=device_a)
    assert len(api_result.json()["entries"]) == 1000
