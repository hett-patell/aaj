"""Actual built Settings and capture screens; local synthetic diary fixtures only."""
import pytest
from tests.conftest import make_entry


def personal(client, device):
    return client.get("/api/entries?include_sample=0", headers=device).json()["entries"]


def seed_browser(page, device):
    page.goto("https://aaj.test/health")
    page.evaluate("""owner => {
        localStorage.setItem('aaj_device_id', JSON.stringify(owner));
        localStorage.setItem('aaj_privacy_accepted', 'true');
    }""", device["X-Device-Id"])


def open_draft(page):
    if not page.locator("#typedInput").is_visible():
        if not page.get_by_role("button",name="Prefer typing?").is_visible():
            page.locator(".capture-alternate-toggle").click()
        page.get_by_role("button",name="Prefer typing?").click()
    return page.locator("#typedInput")


def fill_draft(page, value):
    open_draft(page).fill(value)


def restore(page, code):
    page.get_by_placeholder("Paste a recovery code").fill(code)
    page.get_by_role("button",name="Restore", exact=True).click()


def test_delete_confirmation_requires_two_fresh_taps_after_switch(app_page,client,device_a,device_b):
    page, expect = app_page
    make_entry(client,device_a,"Diary A synthetic note")
    make_entry(client,device_b,"Diary B synthetic note")
    seed_browser(page,device_a)
    page.goto("https://aaj.test/#/settings")
    delete=page.get_by_role("button",name="Delete all my entries",exact=True)
    confirm=page.get_by_role("button",name="Really? Tap again to delete",exact=True)
    expect(delete).to_be_visible()
    delete.click();expect(confirm).to_be_visible()
    restore(page,device_b["X-Device-Id"])
    expect(page.locator("#deviceRecoveryCode")).to_have_value(device_b["X-Device-Id"])
    expect(delete).to_be_enabled()
    expect(confirm).to_have_count(0)
    delete.click()
    assert len(personal(client,device_b))==1
    confirm.click()
    expect(page.get_by_text("All your entries are deleted.",exact=True)).to_be_visible()
    assert personal(client,device_b)==[]
    assert len(personal(client,device_a))==1


def test_switch_cancel_retains_unfinished_draft(app_page,client,device_a,device_b):
    page, expect=app_page
    seed_browser(page,device_a)
    page.goto("https://aaj.test/#/today")
    fill_draft(page,"A private unfinished synthetic thought.")
    page.get_by_role("button",name="Settings",exact=True).first.click()
    prompts=[]
    def decline(dialog):
        prompts.append(dialog.message)
        dialog.dismiss()
    page.on("dialog",decline)
    restore(page,device_b["X-Device-Id"])
    assert prompts and "draft" in prompts[0].lower()
    expect(page.locator("#deviceRecoveryCode")).to_have_value(device_a["X-Device-Id"])
    page.get_by_role("button",name="Today",exact=True).first.click()
    expect(page.locator("#typedInput")).to_have_value("A private unfinished synthetic thought.")
    page.remove_listener("dialog",decline)
    page.get_by_role("button",name="Settings",exact=True).first.click()
    page.on("dialog",lambda dialog:dialog.accept())
    restore(page,device_b["X-Device-Id"])
    expect(page.locator("#deviceRecoveryCode")).to_have_value(device_b["X-Device-Id"])
    assert personal(client,device_a)==[] and personal(client,device_b)==[]
    restore(page,device_a["X-Device-Id"])
    expect(page.locator("#deviceRecoveryCode")).to_have_value(device_a["X-Device-Id"])
    page.get_by_role("button",name="Today",exact=True).first.click()
    expect(open_draft(page)).to_have_value("")


@pytest.mark.parametrize("denied",[False,True],ids=["quota","denied"])
def test_new_identity_storage_failure_blocks_remote_save(app_page,client,denied):
    page, expect=app_page
    # On bootstrap, writes to localStorage fail or the browser denies access entirely.
    page.add_init_script("""(() => {
        window.storageFailure = localStorage.getItem('test-storage-restored') !== 'true';
        const originalSet = Storage.prototype.setItem;
        Storage.prototype.setItem = function(...args) {
            if (window.storageFailure) throw new DOMException('Test blocked storage', 'QuotaExceededError');
            return originalSet.apply(this,args);
        };
        %s
    })()""" % ("""const storage = window.localStorage;
        Object.defineProperty(window,'localStorage',{get(){
            if (window.storageFailure) throw new DOMException('Test denied storage','SecurityError');
            return storage;
        }});""" if denied else ""))
    posted=[]
    page.on("request",lambda r:posted.append(r.headers.get("x-device-id")) if r.method=="POST" and r.url.endswith("/api/entries/text") else None)
    page.goto("https://aaj.test/#/today")
    fill_draft(page,"Synthetic note must not be stranded.")
    page.get_by_role("button",name="Save",exact=True).click()
    page.get_by_role("button",name="Got it, let's start").click()
    expect(page.get_by_role("button",name="Save",exact=True)).to_be_enabled()
    expect(page.get_by_role("alert")).to_contain_text("Temporary diary")
    assert not posted, "Aaj wrote entries under an identity the browser could not retain"
    expect(page.locator("#typedInput")).to_have_value("Synthetic note must not be stranded.")
    page.get_by_role("button",name="Settings",exact=True).first.click()
    code=page.locator("#deviceRecoveryCode").input_value()
    assert personal(client,{"X-Device-Id":code})==[]
    # Re-enable storage without reloading: persist the same code and retain the draft.
    page.evaluate("window.storageFailure=false;localStorage.setItem('test-storage-restored','true')")
    page.get_by_role("button",name="Retry saving recovery code").click()
    expect(page.locator("#deviceRecoveryCode")).to_have_value(code)
    page.get_by_role("button",name="Today",exact=True).first.click()
    expect(page.locator("#typedInput")).to_have_value("Synthetic note must not be stranded.")
    page.get_by_role("button",name="Save",exact=True).click()
    dialog=page.get_by_role("button",name="Got it, let's start")
    if dialog.is_visible(): dialog.click()
    expect(page.locator("#typedInput")).to_have_count(0)
    expect(page.get_by_text("Synthetic note must not be stranded.",exact=False).first).to_be_visible()
    assert len(posted)==1 and posted[0]==code
    assert len(personal(client,{"X-Device-Id":code}))==1
    page.reload()
    assert page.evaluate("JSON.parse(localStorage.aaj_device_id)") == code


def test_quota_full_allows_existing_verified_identity(app_page,client,device_a):
    page,expect=app_page
    seed_browser(page,device_a)
    page.add_init_script("""Storage.prototype.setItem=()=>{throw new DOMException('Full','QuotaExceededError')};""")
    page.goto("https://aaj.test/#/today")
    fill_draft(page,"Note with a recovery code already stored.")
    page.get_by_role("button",name="Save",exact=True).click()
    expect(page.locator("#typedInput")).to_have_count(0)
    expect(page.get_by_text("Note with a recovery code already stored.",exact=False).first).to_be_visible()
    assert len(personal(client,device_a))==1
    page.reload()
    assert page.evaluate("JSON.parse(localStorage.aaj_device_id)")==device_a["X-Device-Id"]

def test_switch_and_wipe_wait_for_current_typed_save(app_page,client,device_a,device_b):
    page,expect=app_page
    seed_browser(page,device_a)
    pending=[]
    page.route("**/api/entries/text",lambda route:pending.append(route))
    page.goto("https://aaj.test/#/today")
    fill_draft(page,"A note in flight belongs to A.")
    page.get_by_role("button",name="Save",exact=True).click()
    expect(page.get_by_role("button",name="Saving…",exact=True)).to_be_visible()
    for _ in range(100):
        if pending: break
        page.wait_for_timeout(30)
    assert len(pending)==1
    page.get_by_role("button",name="Settings",exact=True).first.click()
    restore(page,device_b["X-Device-Id"])
    expect(page.get_by_text("Wait for the current save or diary change to finish.",exact=True)).to_be_visible()
    expect(page.locator("#deviceRecoveryCode")).to_have_value(device_a["X-Device-Id"])
    page.get_by_role("button",name="Delete all my entries",exact=True).click()
    page.get_by_role("button",name="Really? Tap again to delete",exact=True).click()
    expect(page.get_by_text("Wait for the current save or diary change to finish.",exact=True).first).to_be_visible()
    pending[0].fallback()
    # The completed request is acknowledged by the original diary.
    for _ in range(100):
        page.wait_for_timeout(30)
        if personal(client,device_a): break
    assert len(personal(client,device_a))==1 and personal(client,device_b)==[]
    # Its foreground acknowledgement must finish before recovery proceeds.
    page.get_by_role("button",name="Today",exact=True).first.click()
    expect(page.get_by_text("A note in flight belongs to A.",exact=False).first).to_be_visible()
    page.get_by_role("button",name="Settings",exact=True).first.click()
    restore(page,device_b["X-Device-Id"])
    expect(page.locator("#deviceRecoveryCode")).to_have_value(device_b["X-Device-Id"])
    assert len(personal(client,device_a))==1 and personal(client,device_b)==[]
