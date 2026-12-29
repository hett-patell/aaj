"""A real built Ask screen renders dated sources instead of contradictory provider prose."""
from tests.conftest import make_entry
from server import app as diary


def test_ask_ui_source_quote_not_unchecked_answer(app_page,client,device_a,monkeypatch):
    page,expect=app_page
    entry=make_entry(client,device_a,"Rohan brought a pencil.")
    monkeypatch.setenv("SARVAM_API_KEY","test-placeholder")
    async def model(system,user,max_tokens=900):
        if system==diary._ASK_FILTER_SYSTEM:
            return {"person":"Rohan"}
        if system==diary._ASK_ANSWER_SYSTEM:
            return {"found":True,"answer":"Rohan bought a car.",
                    "evidence":[{"id":entry["id"],"quote":entry["transcript"]}]}
        return None
    monkeypatch.setattr(diary.sarvam_client,"chat_json",model)
    page.goto("https://aaj.test/health")
    page.evaluate("(owner)=>localStorage.setItem('aaj_device_id',JSON.stringify(owner))",device_a["X-Device-Id"])
    page.goto("https://aaj.test/#/letter")
    ask=page.locator("input[type=text]").first
    ask.fill("What did Rohan bring?")
    ask.press("Enter")
    privacy=page.get_by_role("button",name="Got it, let's start")
    if privacy.is_visible():
        privacy.click()
    label=page.get_by_text("AI-selected excerpts",exact=False)
    expect(label).to_be_visible()
    assert page.get_by_text("Rohan bought a car.",exact=False).count()==0
    cite=ask.locator("xpath=ancestor::section[1]").get_by_role("button",name=entry["transcript"],exact=False)
    expect(cite).to_be_visible()
    cite.click()
    expect(page.get_by_role("dialog").locator("mark.quote-highlight")).to_have_text(entry["transcript"])
