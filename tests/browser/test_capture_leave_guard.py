"""Leaving an unsubmitted handwritten edit or live clean-copy dictation requires a decision."""
import base64
import re

def diary_rows(client, page):
    device = page.evaluate("JSON.parse(localStorage.aaj_device_id)")
    return client.get("/api/entries?include_sample=0", headers={"X-Device-Id":device}).json()["entries"]


def try_leaving(page, accept, via_nav=False):
    prompts = []
    def decide(dialog):
        prompts.append(dialog.message)
        if accept: dialog.accept()
        else: dialog.dismiss()
    page.on("dialog", decide)
    try:
        if via_nav:
            page.get_by_role("button", name="Calendar", exact=True).click()
        else:
            page.evaluate("location.hash='/calendar'")
        for _ in range(100):
            if prompts or page.get_by_role('searchbox').is_visible(): break
            page.wait_for_timeout(30)
        assert len(prompts)==1, "Aaj left the unsaved capture without asking"
    finally:
        page.remove_listener("dialog", decide)


def test_leaving_unsubmitted_photo_corrections_requires_a_choice(app_page,client,monkeypatch):
    from server import sarvam_client
    page, expect=app_page
    monkeypatch.setenv("SARVAM_API_KEY","synthetic-test-value")
    monkeypatch.setenv("AAJ_DOCAI_ENABLED","1")
    async def ocr(*args,**kwargs):
        return {"text":"My sketched note","language":"en-IN"}
    monkeypatch.setattr(sarvam_client,"docai_parse",ocr)
    page.goto("https://aaj.test/#/today")
    page.locator(".capture-alternate-toggle").click()
    page.get_by_role("button",name=re.compile("Photograph a handwritten")).click()
    tiny_png=base64.b64decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+iqQsAAAAASUVORK5CYII=")
    page.locator("input[accept='image/jpeg,image/png']").set_input_files(
        {"name":"synthetic.png","mimeType":"image/png","buffer":tiny_png})
    page.get_by_role("button",name="Got it, let's start").click()
    box=page.get_by_role("textbox",name=re.compile("What we read"))
    expect(box).to_have_value("My sketched note")
    box.fill("My carefully corrected note.")
    assert page.evaluate("!window.dispatchEvent(new Event('beforeunload',{cancelable:true}))")
    length=page.evaluate("history.length")
    try_leaving(page,False,via_nav=True)
    assert page.evaluate("history.length")==length
    expect(box).to_have_value("My carefully corrected note.")
    assert diary_rows(client,page)==[]
    try_leaving(page,True,via_nav=True)
    expect(page.get_by_role("searchbox")).to_be_visible()
    assert page.evaluate("window.dispatchEvent(new Event('beforeunload',{cancelable:true}))")
    assert diary_rows(client,page)==[]


def test_leaving_live_clean_copy_mic_requires_a_choice(app_page,client,monkeypatch):
    page,expect=app_page
    monkeypatch.setenv("SARVAM_API_KEY","synthetic-test-value")
    monkeypatch.setenv("AAJ_DICTATE_ENABLED","1")
    page.goto("https://aaj.test/#/today")
    page.locator(".capture-alternate-toggle").click()
    # One chip opens the tray; the separate button starts the actual recording.
    page.get_by_role("button",name=re.compile("Dictate a clean copy.*Sarvam")).click()
    page.get_by_role("button",name="Dictate a clean copy (30s)",exact=True).click()
    page.get_by_role("button",name="Got it, let's start").click()
    stop=page.get_by_role("button",name=re.compile(r"^Stop ·"))
    expect(stop).to_be_visible()
    try_leaving(page,False)
    expect(stop).to_be_visible()
    try_leaving(page,True)
    expect(page.get_by_role("searchbox")).to_be_visible()
    assert diary_rows(client,page)==[]
