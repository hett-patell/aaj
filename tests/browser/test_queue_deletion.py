"""Race regressions through the production bundle and real localStorage."""
import json
from pathlib import Path

from tests.conftest import make_entry

TEXT="A disposable queued paper note"
QUEUED_ID="queued-client-note"
PENDING="Entry removed here. Server deletion is pending; reconnect to finish it."


def seed(page, expect, owner):
    page.goto("https://aaj.test/health")
    page.evaluate("""({owner,text,key})=>{
      localStorage.setItem("aaj_device_id",JSON.stringify(owner));
      localStorage.setItem("aaj_local_entries:"+owner,JSON.stringify([{
        id:"local-"+key,client_id:key,is_local:true,_syncError:"Held fixture",
        transcript:text,title:text, summary:text,language:"en-IN",entry_date:"2026-12-29",
        created_at:"2026-12-29T08:00Z",delete_generation:0
      }]));
    }""",{"owner":owner,"text":TEXT,"key":QUEUED_ID})
    page.goto("https://aaj.test/#/calendar")
    card=page.locator("article .entry-card-main").filter(has_text=TEXT).first
    expect(card).to_be_visible();card.click()
    dialog=page.get_by_role("dialog")
    expect(dialog.get_by_role("button",name="Retry sync",exact=True)).to_be_visible()
    return dialog


def rows(client,device):
    return client.get("/api/entries?include_sample=0",headers=device).json()["entries"]


def remove(dialog):
    dialog.get_by_role("button",name="Delete",exact=True).click()
    dialog.get_by_role("button",name="Really delete? Tap again",exact=True).click()


def wait_flag(page,name):
    for _ in range(200):
        if page.evaluate("name=>Boolean(window[name])",name): return
        page.wait_for_timeout(30)
    raise AssertionError("Expected browser fixture flag "+name)


def export_json(page):
    with page.expect_download() as dl:
        page.get_by_role("button",name="Download JSON",exact=True).click()
    return json.loads(Path(dl.value.path()).read_text())


def test_remove_before_delayed_create_dispatch(app_page,client,device_a):
    page,expect=app_page
    dialog=seed(page,expect,device_a["X-Device-Id"])
    page.evaluate("""()=>{
      const orig=window.fetch;
      window.fetch=async (...args)=>{
        if(String(args[0]).endsWith("/api/entries/text")){
          await new Promise(resolve=>window.releaseCreate=resolve);
          const result=await orig(...args);window.createStatus=result.status;return result;
        }
        return orig(...args);
      };
    }""")
    dialog.get_by_role("button",name="Retry sync",exact=True).click()
    wait_flag(page,"releaseCreate")
    remove(dialog)
    expect(page.get_by_text("Entry deleted.",exact=True)).to_be_visible()
    page.evaluate("window.releaseCreate()")
    wait_flag(page,"createStatus")
    assert page.evaluate("window.createStatus")==410
    assert rows(client,device_a)==[]
    page.reload()
    expect(page.get_by_role("searchbox")).to_be_visible()
    expect(page.locator("article .entry-card-main").filter(has_text=TEXT)).to_have_count(0)
    page.goto("https://aaj.test/#/settings")
    assert export_json(page)["entries"]==[]


def test_lost_create_and_delete_responses_reconcile_on_reload_in_own_diary(app_page,client,device_a,device_b):
    page,expect=app_page
    make_entry(client,device_b,"Unrelated diary",client_id=QUEUED_ID)
    dialog=seed(page,expect,device_a["X-Device-Id"])
    # Create succeeds on server. Client never receives its acknowledgement.
    page.evaluate("""()=>{
      const orig=window.fetch;
      window.fetch=async (...args)=>{
        const result=await orig(...args);
        if(String(args[0]).endsWith("/api/entries/text")){
          window.committed=result.ok;
          throw new TypeError("Synthetic lost response");
        }
        return result;
      };
    }""")
    dialog.get_by_role("button",name="Retry sync",exact=True).click()
    wait_flag(page,"committed")
    assert len(rows(client,device_a))==1
    expect(dialog.get_by_role("button",name="Retry sync",exact=True)).to_be_visible()
    # The server is temporarily unreachable for deletes. Never report complete.
    def unavailable(route):
        route.abort()
    pattern="**/api/entries/by-client?*"
    page.route(pattern,unavailable)
    remove(dialog)
    expect(page.get_by_text(PENDING,exact=True)).to_be_visible()
    page.reload()
    expect(page.get_by_role("searchbox")).to_be_visible()
    expect(page.locator("article .entry-card-main").filter(has_text=TEXT)).to_have_count(0)
    page.goto("https://aaj.test/#/settings")
    expect(page.get_by_role("button",name="Retry pending deletions")).to_be_visible()
    page.get_by_role("button",name="Download JSON",exact=True).click()
    expect(page.get_by_text("Finish pending deletions before downloading a diary export.",exact=True)).to_be_visible()

    def switch(device):
        code=device["X-Device-Id"]
        page.get_by_placeholder("Paste a recovery code").fill(code)
        page.get_by_role("button",name="Restore",exact=True).click()
        expect(page.locator("#deviceRecoveryCode")).to_have_value(code)
    page.on("dialog",lambda dialog:dialog.accept())
    switch(device_b)
    expect(page.get_by_role("button",name="Retry pending deletions")).to_have_count(0)
    assert [e["transcript"] for e in export_json(page)["entries"]]==["Unrelated diary"]
    switch(device_a)
    expect(page.get_by_role("button",name="Retry pending deletions")).to_be_visible()
    # Lose the acknowledgement of a successful delete; marker must remain pending.
    page.unroute(pattern,unavailable)
    def lose_ack(route):
        result=client.delete("/api/entries/by-client",params={"client_id":QUEUED_ID},headers=device_a)
        assert result.status_code==200
        route.abort()
    page.route(pattern,lose_ack)
    page.get_by_role("button",name="Retry pending deletions").click()
    for _ in range(100):
        if rows(client,device_a)==[]:break
        page.wait_for_timeout(30)
    assert rows(client,device_a)==[]
    expect(page.get_by_role("button",name="Retry pending deletions")).to_be_visible()
    page.unroute(pattern,lose_ack)
    page.reload()
    expect(page.get_by_role("button",name="Retry pending deletions")).to_have_count(0)
    assert export_json(page)["entries"]==[]
    assert rows(client,device_b)[0]["transcript"]=="Unrelated diary"
