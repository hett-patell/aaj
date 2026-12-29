"""Capture and navigation acceptance against the built app; see the adjacent fixture."""
import re


def begin_typing(page, text):
    page.goto("https://aaj.test/#/today")
    page.locator(".capture-alternate-toggle").click()
    page.get_by_role("button", name="Prefer typing?").click()
    box = page.locator("#typedInput")
    box.fill(text)
    return box


def diary_rows(client, page):
    device = page.evaluate("JSON.parse(localStorage.aaj_device_id)")
    return client.get("/api/entries?include_sample=0", headers={"X-Device-Id": device}).json()["entries"]


def test_todays_draft_navigation_and_confirmed_write(app_page, client):
    page, expect = app_page
    sentence = "A paper kite for my friend Nila."
    box = begin_typing(page, sentence)
    page.evaluate("location.hash='/calendar'")
    expect(page.get_by_role("searchbox")).to_be_visible()
    assert page.evaluate("!window.dispatchEvent(new Event('beforeunload',{cancelable:true}))")
    assert sentence not in page.evaluate("JSON.stringify(localStorage)")
    page.evaluate("location.hash='/today'")
    expect(box).to_have_value(sentence)
    # A delayed acknowledgement is a realistic interval in which the user can navigate.
    page.evaluate("""() => {const original=window.fetch; window.fetch=async (...args)=>{
      const res=await original(...args); if(String(args[0]).endsWith('/api/entries/text'))
      await new Promise(resolve=>window.releaseDraftSave=resolve); return res;};}""")
    box.press("Control+Enter")
    page.get_by_role("button", name="Got it, let's start").click()
    # wait_for_function may invoke eval under Chromium's strict CSP. Poll with
    # ordinary page.evaluate instead; the production Content-Security-Policy stays on.
    for _ in range(200):
        if page.evaluate("() => typeof window.releaseDraftSave === 'function'"):
            break
        page.wait_for_timeout(30)
    else:
        raise AssertionError("Text save acknowledgement did not reach the browser")
    expect(box).not_to_be_editable()
    page.evaluate("location.hash='/calendar'")
    expect(page.get_by_role("searchbox")).to_be_visible()
    page.evaluate("location.hash='/today'")
    expect(box).not_to_be_editable()
    page.evaluate("window.releaseDraftSave()")
    expect(page.locator("article").filter(has_text="paper kite").first).to_be_visible()
    assert [r["transcript"] for r in diary_rows(client,page)] == [sentence]
    page.reload()
    card = page.locator("article .entry-card-main").filter(has_text="paper kite").first
    expect(card).to_be_visible()
    card.click()
    dialog = page.get_by_role("dialog")
    dialog.get_by_role("button", name="Edit", exact=True).click()
    dialog.get_by_role("textbox", name="Entry text").fill("Nila and I finished the blue kite.")
    dialog.get_by_role("button", name="Save", exact=True).click()
    expect(dialog.get_by_text("Nila and I finished the blue kite.", exact=True).last).to_be_visible()
    dialog.get_by_role("button", name="Close", exact=True).click()
    assert [r["transcript"] for r in diary_rows(client,page)] == ["Nila and I finished the blue kite."]
    page.evaluate("location.hash='/calendar'")
    page.get_by_role("searchbox").fill("blue kite")
    page.get_by_role("button", name="Search", exact=True).click()
    expect(page.locator("article")).to_have_count(1)


def test_refused_save_keeps_draft_and_clear_invalidates_it(app_page, client):
    page, expect = app_page
    text = "An unsubmitted private thought."
    box = begin_typing(page, text)
    page.route("**/api/entries/text",lambda r:r.fulfill(status=422, json={"detail":"Please retry the synthetic note"}))
    box.press("Control+Enter")
    page.get_by_role("button", name="Got it, let's start").click()
    expect(page.get_by_text("Please retry the synthetic note")).to_be_visible()
    expect(box).to_have_value(text)
    expect(box).to_be_editable()
    assert diary_rows(client, page)==[]
    page.evaluate("location.hash='/settings'")
    page.get_by_role("button", name="Delete all my entries", exact=True).click()
    page.get_by_role("button", name="Really? Tap again to delete", exact=True).click()
    expect(page.get_by_text("All your entries are deleted.", exact=True)).to_be_visible()
    page.evaluate("location.hash='/today'")
    expect(page.locator("#micBtn")).to_be_visible()
    expect(box).to_have_count(0)


def test_capture_retry_and_read_source_with_fake_provider(app_page, client, monkeypatch):
    from server import sarvam_client as provider
    page, expect = app_page
    monkeypatch.setenv("SARVAM_API_KEY", "synthetic-test-value")
    monkeypatch.setenv("AAJ_PRISM_ENABLED","0")
    # Exercise the browser recorder, IDB retry and real upload/storage path; no external speech.
    text = "I met Nila at the station with a blue kite."
    calls = []
    async def speech(blob, **kw):
        calls.append(len(blob))
        if len(calls) == 1: return None
        return {"transcript": text, "language": "en-IN"}
    async def unavailable(*args, **kwargs): return None
    monkeypatch.setattr(provider,"transcribe_saaras",speech)
    monkeypatch.setattr(provider,"chat_json",unavailable)
    page.goto("https://aaj.test/#/today")
    mic = page.locator("#micBtn")
    mic.click()
    page.get_by_role("button",name="Got it, let's start").click()
    expect(mic).to_have_attribute("aria-pressed","true")
    page.wait_for_timeout(1400)
    mic.click()
    retry=page.get_by_role("button",name="Retry sending recording",exact=True)
    expect(retry).to_be_visible()
    assert len(calls)==1 and calls[0]>1024 and diary_rows(client,page)==[]
    retry.click()
    expect(retry).to_have_count(0)
    assert len(calls)==2 and calls[1]==calls[0]
    assert [e["transcript"] for e in diary_rows(client,page)]==[text]
    page.goto("https://aaj.test/#/letter")
    ask=page.locator("input[type=text]").first
    ask.fill("Nila")
    ask.press("Enter")
    # Inspect the quoted entry in the actual reader, rather than treating a 200 as success.
    citation=ask.locator("xpath=ancestor::section[1]").locator("button").filter(has_text=re.compile("kite|station|Nila",re.I)).last
    expect(citation).to_be_visible()
    citation.click()
    expect(page.get_by_role("dialog").locator("mark.quote-highlight")).to_be_visible()


def test_mobile_routes_theme_and_language_persist(app_page):
    page, expect = app_page
    page.goto("https://aaj.test/#/today")
    expect(page.locator("#micBtn")).to_be_visible()
    page.get_by_role("button", name=re.compile("^Theme:")).click()
    root = page.locator("html")
    expect(root).to_have_attribute("data-theme", "dark")
    page.locator("#langSelect").select_option("gu")
    expect(root).to_have_attribute("lang", "gu")
    page.reload()
    expect(root).to_have_attribute("data-theme", "dark")
    expect(root).to_have_attribute("lang", "gu")
    page.locator("#langSelect").select_option("en")
    expect(root).to_have_attribute("lang","en")
    for name in ("calendar", "insights", "letter", "person/Nila", "settings"):
        page.evaluate("(name) => location.hash='/'+name", name)
        marker = (page.get_by_role("searchbox") if name=="calendar" else
                  page.locator("main h1").filter(has_text="Nila") if name=="person/Nila" else
                  page.get_by_role("button", name="Delete all my entries") if name=="settings" else
                  page.locator("main h1").first)
        expect(marker).to_be_visible()
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth"), name
