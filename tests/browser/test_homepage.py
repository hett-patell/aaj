"""Public home must not start the diary until the visitor chooses to open it."""


def test_home_shows_landing_then_opens_diary(app_page):
    page, expect = app_page
    requests = []
    page.on("request", lambda request: requests.append(request.url))
    page.goto("https://aaj.test/?source=demo")
    expect(page.locator("#landing-main")).to_be_visible()
    assert "?source=demo" in page.url
    assert not any("/api/" in url or "/health" in url or "/DiaryApp-" in url for url in requests)

    page.locator(".ld-header").get_by_role("link", name="Open Aaj").click()
    expect(page.locator(".capture-alternate-toggle")).to_be_visible()
    expect(page).to_have_url("https://aaj.test/#/today")
    page.go_back()
    expect(page.locator("#landing-main")).to_be_visible()
    page.goto("https://aaj.test/")
    expect(page.locator("#landing-main")).to_be_visible()
