"""Opens every screen at several phone and tablet sizes and fails on sideways overflow."""
import functools
import http.server
import os
import threading

from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SIZES = [(320, 568), (360, 640), (360, 800), (393, 852), (412, 915), (480, 1000), (768, 1024), (740, 360)]

handler = functools.partial(http.server.SimpleHTTPRequestHandler, directory=os.path.join(ROOT, "dist"))
server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler)
threading.Thread(target=server.serve_forever, daemon=True).start()

CHECK = """() => [...document.querySelectorAll('body *')].filter(e => !e.closest('svg,.cam'))
  .filter(e => e.getBoundingClientRect().right > innerWidth + 1).map(e => e.tagName + '.' + e.className).slice(0, 5)"""
problems = []
with sync_playwright() as p:
    browser = p.chromium.launch()
    for w, h in SIZES:
        page = browser.new_page(viewport={"width": w, "height": h})
        page.goto(f"http://127.0.0.1:{server.server_port}/")
        problems += [(w, "login", x) for x in page.evaluate(CHECK)]
        page.screenshot(path=f"/tmp/size-{w}x{h}-login.png")
        page.fill("#uid", "a")
        page.fill("#pwd", "b")
        page.click("button.signin")
        for name in ["dashboard", "alerts", "camera", "reports", "settings"]:
            page.click(f"nav a[href='#{name}']")
            page.wait_for_selector(f"nav a[href='#{name}'][aria-current]")
            problems += [(w, name, x) for x in page.evaluate(CHECK)]
            page.screenshot(path=f"/tmp/size-{w}x{h}-{name}.png")
        page.close()
    browser.close()
server.shutdown()
print(problems or "ALL SIZES PASSED")
