"""Optional real-browser acceptance: install Playwright + set AAJ_TEST_CHROMIUM to run in CI.
A production build is required. Requests are routed into the local ASGI test app.
No ports, live API calls, diary data, credentials or external services are needed.
"""
import os
from pathlib import Path
from urllib.parse import urlsplit

import pytest

from tests.conftest import make_entry
from server import app as m


def test_actual_letter_screen_refresh_reopen_recovery_and_sample(client,device_a,device_b,monkeypatch):
    playwright=pytest.importorskip("playwright.sync_api")
    generate_path="/api/letter"
    make_entry(client,device_a,"I saw a fictional bird at the quiet pond.")
    make_entry(client,device_a,"I made a sketch of the fictional bird.")
    monkeypatch.setattr(m,"count_if_live",lambda req:True)
    monkeypatch.setattr(m,"live_enabled",lambda:True)
    calls=[]
    async def chat(*a,**kw):
        calls.append("chat");return {"letter":"Dear diarist, your sketch kept a little moment."}
    async def no_audio(*a,**kw):calls.append("tts");return []
    monkeypatch.setattr(m.sarvam_client,"chat_json",chat)
    monkeypatch.setattr(m.sarvam_client,"speak_bulbul",no_audio)
    requests=[]
    with playwright.sync_playwright() as pw:
        path=os.environ.get("AAJ_TEST_CHROMIUM") or pw.chromium.executable_path
        if not Path(path).is_file():pytest.skip("headless Chromium not installed")
        browser=pw.chromium.launch(executable_path=path,args=["--disable-dev-shm-usage","--disable-gpu"])
        def session(owner):
            ctx=browser.new_context(service_workers="block")
            ctx.add_init_script("localStorage.aaj_device_id=JSON.stringify('"+owner+"');localStorage.aaj_privacy_accepted='true';")
            def route(r):
                req=r.request; parsed=urlsplit(req.url)
                if parsed.hostname!="aaj.test":return r.abort()
                target=parsed.path+("?"+parsed.query if parsed.query else "")
                if parsed.path in (generate_path,"/api/letters"):requests.append((req.method,parsed.path))
                res=client.request(req.method,target,headers=req.headers,content=req.post_data_buffer)
                r.fulfill(status=res.status_code,body=res.content,content_type=res.headers.get("content-type","text/plain"))
            ctx.route("**/*",route)
            page=ctx.new_page()
            page.goto("https://aaj.test/#/letter",wait_until="networkidle")
            return ctx,page
        own=device_a["X-Device-Id"];other=device_b["X-Device-Id"]
        ctx,page=session(own)
        page.get_by_role("button",name="Write my letter").click()
        text=page.get_by_text("Dear diarist, your sketch kept a little moment.",exact=True)
        text.wait_for()
        assert "Saved to your diary." in page.locator(".letter-stationery").inner_text()
        page.reload(wait_until="networkidle");text.wait_for()
        page.evaluate("location.hash='#/calendar'");page.locator("h1").filter(has_text="Day by day").wait_for()
        page.evaluate("location.hash='#/letter'");text.wait_for()
        assert "Dear diarist" not in page.evaluate("JSON.stringify(localStorage)")
        page.locator("#letterLangSelect").select_option("hi-IN");page.get_by_role("button",name="Write my letter").wait_for()
        assert not text.is_visible()
        page.locator("#letterLangSelect").select_option("auto");text.wait_for()
        page.get_by_text("Saved letters",exact=True).click()
        page.locator("details li button").first.click();page.get_by_role("button",name="Back to this week").wait_for()
        page.get_by_role("button",name="Back to this week").click();text.wait_for()
        ctx.close()
        fresh,p2=session(own)
        p2.get_by_text("Dear diarist, your sketch kept a little moment.",exact=True).wait_for()
        fresh.close()
        sample,p3=session(other)
        assert not p3.get_by_text("Dear diarist, your sketch kept a little moment.",exact=True).is_visible()
        p3.get_by_role("button",name="Write my letter").click()
        p3.get_by_text("Local preview",exact=False).first.wait_for()
        snap=p3.locator(".letter-stationery .whitespace-pre-wrap").all_text_contents()
        assert snap
        p3.reload(wait_until="networkidle");p3.get_by_text("Local preview",exact=False).first.wait_for()
        assert snap==p3.locator(".letter-stationery .whitespace-pre-wrap").all_text_contents()
        assert snap[0] not in p3.evaluate("JSON.stringify(localStorage)")
        assert not client.get("/api/letters",headers=device_b).json()["letters"]
        assert requests.count(("POST",generate_path))==1
        assert requests.count(("GET","/api/letters"))>=3 and calls==["chat","tts"]
        sample.close();browser.close()
