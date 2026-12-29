"""Real built Settings UI, synthetic diaries and real browser storage. Uses shared opt-in Chromium fixture."""
import json
from pathlib import Path


def test_settings_storage_upgrade_switch_restore_and_export(app_page, client, device_a, device_b):
    page, expect = app_page
    a, b = device_a["X-Device-Id"], device_b["X-Device-Id"]
    response = client.post("/api/entries/text", headers=device_a, json={
        "transcript":"Personal server fixture", "client_id":"server-note", "delete_generation":0})
    assert response.is_success
    page.on("dialog", lambda dialog: dialog.accept())
    page.goto("https://aaj.test/health")
    # The original diary is on disk prior to upgrade. Keep the queued note out of
    # automatic network sync so we exercise a mixed server + local offline export.
    page.evaluate("""async owner => {
      localStorage.setItem("aaj_device_id", JSON.stringify(owner));
      localStorage.setItem("aaj_local_entries", JSON.stringify([{id:"local-note", client_id:"queue-note",
        entry_date:"2026-12-29",created_at:"2026-12-29T08:00Z",transcript:"Offline text fixture",
        is_local:true,_syncError:"held for fixture",delete_generation:0}]));
      await new Promise((resolve,reject) => {
        const req=indexedDB.open("aaj-pending",1);
        req.onupgradeneeded=()=>req.result.createObjectStore("audio",{keyPath:"id"});
        req.onerror=()=>reject(req.error);
        req.onsuccess=()=>{const db=req.result,tx=db.transaction("audio","readwrite");
          tx.objectStore("audio").put({id:"legacy-recording",blob:new Blob(["test"]),durationMs:1500,
            createdAt:1,entryDate:"2026-12-29",generation:0});
          tx.oncomplete=()=>{db.close();resolve();};};
      });
    }""",a)
    page.goto("https://aaj.test/#/settings")
    clear=page.get_by_role("button",name="Clear sample entries",exact=True)
    pending=page.get_by_role("button",name="Retry sending recording",exact=True)
    expect(pending).to_be_visible()
    clear.click();expect(clear).to_have_count(0)
    assert client.get("/api/entries",headers=device_a).json()["sample_cleared"]
    page.get_by_role("button",name="Restore sample entries",exact=True).click()
    expect(clear).to_be_visible();page.reload();expect(clear).to_be_visible()

    def export():
        with page.expect_download() as dl:
            page.get_by_role("button",name="Download JSON",exact=True).click()
        return json.loads(Path(dl.value.path()).read_text())["entries"]

    def switch(code):
        page.get_by_placeholder("Paste a recovery code").fill(code)
        page.get_by_role("button",name="Restore",exact=True).click()
        expect(page.locator("#deviceRecoveryCode")).to_have_value(code)

    assert sorted(e["transcript"] for e in export())==["Offline text fixture","Personal server fixture"]
    switch(b);expect(pending).to_have_count(0);assert export()==[]
    page.get_by_role("button",name="Delete all my entries",exact=True).click()
    page.get_by_role("button",name="Really? Tap again to delete",exact=True).click()
    expect(page.get_by_text("All your entries are deleted.",exact=True).first).to_be_visible()
    switch(a);expect(pending).to_be_visible()
    restored=export()
    assert len(restored)==2 and any(e.get("pending_sync") for e in restored)
