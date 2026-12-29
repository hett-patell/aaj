"""Chromium checks the actual compiled editor against a competing API client."""
def test_stale_edit_preserves_draft_and_requires_explicit_rebase(app_page, client, device_a):
    from tests.conftest import make_entry
    page, expect = app_page
    before = make_entry(client, device_a, "Original blue kite memory.")
    assert before["revision"] == 0
    page.goto("https://aaj.test/health")
    page.evaluate("""owner => {
      localStorage.setItem("aaj_device_id",JSON.stringify(owner));
      localStorage.setItem("aaj_lang",JSON.stringify("en"));
    }""", device_a["X-Device-Id"])
    page.goto("https://aaj.test/#/today")
    card = page.locator("article .entry-card-main").filter(has_text="blue kite").first
    expect(card).to_be_visible()
    card.click()
    dialog = page.get_by_role("dialog")
    dialog.get_by_role("button", name="Edit", exact=True).click()
    textarea = dialog.get_by_role("textbox", name="Entry text")
    textarea.fill("My unsaved green kite memory.")
    # Independent diary client commits a newer transcript in the meantime.
    current = client.patch(f"/api/entries/{before['id']}", headers=device_a, json={
        "expected_revision": 0, "transcript": "Newer saved red kite memory.",
        "title": "Newer remote title",
    })
    assert current.status_code == 200 and current.json()["entry"]["revision"] == 1
    save = dialog.get_by_role("button", name="Save", exact=True)
    save.click()
    consent = page.get_by_role("button", name="Got it, let's start")
    if consent.count():
        consent.click()
    conflict = dialog.get_by_role("alert")
    expect(conflict).to_contain_text("Newer saved red kite memory.")
    expect(textarea).to_have_value("My unsaved green kite memory.")
    expect(save).to_be_disabled()
    assert client.get("/api/entries?include_sample=0", headers=device_a).json()["entries"][0]["transcript"] == "Newer saved red kite memory."
    conflict.get_by_role("button", name="Keep my draft").click()
    expect(textarea).to_have_value("My unsaved green kite memory.")
    # Unchanged title is rebased to the newer remote title.
    expect(dialog.get_by_role("textbox", name="Title")).to_have_value("Newer remote title")
    expect(save).to_be_enabled()
    save.click()
    expect(dialog.get_by_text("My unsaved green kite memory.", exact=True).last).to_be_visible()
    row = client.get("/api/entries?include_sample=0", headers=device_a).json()["entries"][0]
    assert row["revision"] == 2 and row["transcript"] == "My unsaved green kite memory."
    assert row["title"] == "Newer remote title"


def test_legacy_fallback_conflict_preserves_draft_and_can_use_saved_version(app_page, client, device_a, monkeypatch):
    from starlette.routing import Mount
    from tests.conftest import make_entry
    from server import app as m
    page, expect = app_page
    # Exercise the actual FastAPI StaticFiles fallback using the same origin/API,
    # with no renaming or deleting the compiled dist.
    legacy = m.ROOT_DIR / "web"
    mount = next(r for r in m.app.routes if isinstance(r, Mount) and r.name == "web")
    monkeypatch.setattr(m, "_web_dir", legacy)
    monkeypatch.setattr(mount.app, "directory", str(legacy))
    monkeypatch.setattr(mount.app, "all_directories", [str(legacy)])
    before = make_entry(client, device_a, "Original paper boat.")
    page.goto("https://aaj.test/health")
    page.evaluate("""owner => {
      localStorage.setItem("aaj_device_id",JSON.stringify(owner));
      localStorage.setItem("aaj_lang",JSON.stringify("en"));
      localStorage.setItem("aaj_privacy_accepted",JSON.stringify(true));
    }""", device_a["X-Device-Id"])
    page.goto("https://aaj.test/#/today")
    card = page.locator(f'.entry-card-main[data-entry-id="{before["id"]}"]').first
    expect(card).to_be_visible()
    card.click()
    page.locator("#editBtn").click()
    textarea = page.locator("#editText")
    textarea.fill("My unsaved paper boat.")
    newer = client.patch(f"/api/entries/{before['id']}", headers=device_a, json={
        "expected_revision": 0, "transcript": "Newest saved paper boat."
    })
    assert newer.status_code == 200
    save = page.locator("#editForm button[type=submit]")
    save.click()
    conflict = page.locator("#editConflictBox")
    expect(conflict).to_contain_text("Newest saved paper boat.")
    expect(textarea).to_have_value("My unsaved paper boat.")
    expect(save).to_be_disabled()
    page.locator("#editUseSavedBtn").click()
    expect(textarea).to_have_value("Newest saved paper boat.")
    expect(save).to_be_enabled()
    textarea.fill("Reviewed new paper boat.")
    save.click()
    expect(page.locator("#detailTranscript")).to_have_text("Reviewed new paper boat.")
    row = client.get("/api/entries?include_sample=0", headers=device_a).json()["entries"][0]
    assert row["revision"] == 2 and row["transcript"] == "Reviewed new paper boat."
