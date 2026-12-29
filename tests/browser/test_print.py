"""Exercise the built print views with Chromium's print media and PDF backend."""
from tests.conftest import make_entry


def open_screen(page, device, screen):
    page.add_init_script("""window.print = () => {window.printed = true};
        localStorage.aaj_theme = '"dark"';
        localStorage.aaj_device_id = JSON.stringify('%s');""" % device["X-Device-Id"])
    page.goto("https://aaj.test/#/" + screen, wait_until="networkidle")


def print_view(page):
    page.get_by_role("button", name="PDF / Print").click()
    assert page.evaluate("window.printed")
    page.emulate_media(media="print")
    assert not page.locator("#root").is_visible()
    return page.locator("#printArea")


def test_diary_print_preserves_long_text_and_clears_on_close(app_page, client, device_a):
    page, expect = app_page
    text = "બપોરે ચા. आज बारिश हुई। <b>Two cups</b>\n" + "The park was quiet. " * 420 + "The last line."
    entry = make_entry(client, device_a, text)
    open_screen(page, device_a, "settings")
    title = page.title()
    area = print_view(page)
    expect(area.locator(".print-entry")).to_have_count(1)
    assert area.locator("time").get_attribute("datetime") == entry["date"]
    assert area.locator(".print-transcript").text_content() == text
    assert not area.locator(".print-transcript b").count()
    assert area.locator(".print-entry").evaluate("e => getComputedStyle(e).breakInside") == "auto"
    assert area.evaluate("e => e.scrollWidth <= e.clientWidth")
    assert page.pdf(format="A4").startswith(b"%PDF")
    expect(area).to_be_empty()
    assert page.title() == title


def test_sample_print_is_marked_and_populated(app_page, device_a):
    page, expect = app_page
    open_screen(page, device_a, "settings")
    area = print_view(page)
    expect(area.locator("h1")).to_contain_text("Sample entries")
    assert area.locator(".print-entry").count() > 1
    page.evaluate("window.dispatchEvent(new Event('afterprint'))")
    expect(area).to_be_empty()


def test_weekly_print_keeps_the_displayed_letter_and_dates(app_page, device_a):
    page, expect = app_page
    open_screen(page, device_a, "letter")
    page.get_by_role("button", name="Write my letter").click()
    first = page.locator(".letter-stationery .whitespace-pre-wrap").first
    expect(first).to_be_visible()
    opening = first.text_content()
    area = print_view(page)
    expect(area.locator(".print-letter")).to_contain_text(opening)
    expect(area.locator(".print-meta")).to_contain_text(" – ")
    expect(area.locator(".print-meta")).to_contain_text("Sample")
    assert not area.locator(".print-entry").count()
