"""Clicks through the built app at phone size and saves a screenshot of each screen."""
import functools
import http.server
import os
import threading

from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SHOTS = os.path.join(ROOT, "store/screenshots")
os.makedirs(SHOTS, exist_ok=True)

handler = functools.partial(http.server.SimpleHTTPRequestHandler, directory=os.path.join(ROOT, "dist"))
server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler)
threading.Thread(target=server.serve_forever, daemon=True).start()

errors = []
with sync_playwright() as p:
    browser = p.chromium.launch()
    page = browser.new_page(viewport={"width": 360, "height": 720}, device_scale_factor=3, accept_downloads=True)
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.goto(f"http://127.0.0.1:{server.server_port}/")
    page.screenshot(path=f"{SHOTS}/0-login.png")
    page.click("button.signin")
    assert page.is_visible("[role=alert]"), "empty login was accepted"
    page.fill("#uid", "operator1")
    page.fill("#pwd", "demo-only")
    page.click("button.signin")
    for i, name in enumerate(["dashboard", "alerts", "camera", "reports", "settings"], 1):
        page.click(f"nav a[href='#{name}']")
        page.wait_for_selector(f"nav a[href='#{name}'][aria-current]")
        wide = page.evaluate("document.querySelector('main').scrollWidth > document.querySelector('main').clientWidth")
        assert not wide, f"{name} scrolls sideways"
        page.screenshot(path=f"{SHOTS}/{i}-{name}.png")
    page.click("nav a[href='#camera']")
    page.check("input.switch")
    page.screenshot(path="/tmp/popup.png")
    page.click("button.accept")
    assert page.is_visible("[role=status]")
    page.click("nav a[href='#reports']")
    pass
    with page.expect_download() as info:
        page.click("button.dark")
    info.value.save_as("/tmp/report.pdf")
    page.click("nav a[href='#settings']")
    page.click("button.user-btn")
    page.screenshot(path="/tmp/menu.png")
    page.click(".menu button")
    assert page.is_visible("#uid"), "logout failed"
    browser.close()
server.shutdown()
assert not errors, errors
print("ALL CHECKS PASSED")
