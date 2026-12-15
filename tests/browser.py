"""Run against a local app in an isolated Chromium context."""

import sys
from datetime import date

from playwright.sync_api import expect, sync_playwright


def smoke(browser, url):
    page = browser.new_page(viewport={"width": 390, "height": 844})
    errors = []
    page.on("pageerror", lambda exc: errors.append(str(exc)))
    page.goto(url)
    rows = page.locator("li")
    expect(page.locator("#empty")).to_be_visible()
    page.fill("#title", "Задача")
    page.fill("#create [name=due]", date.today().isoformat())
    page.select_option("#create select", "3")
    page.press("#title", "Enter")
    expect(rows).to_have_count(1)
    page.click("[data-key=today]")
    expect(rows).to_contain_text("Высокий")
    page.click(".edit")
    page.fill("#edit [name=title]", "Готово")
    page.click("#edit .primary")
    expect(rows).to_contain_text("Готово")
    page.click("li input")
    expect(rows).to_have_count(0)
    page.reload()
    expect(rows.locator("input")).to_be_checked()
    page.click(".delete")
    expect(rows).to_have_count(0)
    page.click("#toast button")
    expect(rows.locator("input")).to_be_checked()
    page.click(".delete")
    expect(rows).to_have_count(0)
    page.reload()
    expect(page.locator("#empty")).to_be_visible()
    assert not errors, errors
    page.context.close()


if __name__ == "__main__":
    with sync_playwright() as playwright:
        with playwright.chromium.launch() as chromium:
            smoke(chromium, sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:8000/")
    print("OK")
