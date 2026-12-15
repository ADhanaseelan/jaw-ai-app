"""Browser test of the LIVE app against a real backend running the simulator."""
import functools
import http.server
import os
import subprocess
import sys
import tempfile
import threading
import time
import urllib.request

from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
API, WEB = "http://127.0.0.1:8765", 8766
out = tempfile.mkdtemp()

subprocess.run(["npx", "vite", "build", "--outDir", out], cwd=ROOT, check=True,
               env={**os.environ, "VITE_API_URL": API}, stdout=subprocess.DEVNULL)
server_env = {**os.environ, "SECRET_KEY": "s" * 40, "INGEST_KEY": "i" * 20, "ADMIN_USER": "admin",
              "ADMIN_PASSWORD": "admin-pass-1", "SOURCE": "sim", "DB_PATH": os.path.join(out, "t.db"),
              "SHIFT_START_HOUR": "0", "SHIFT_END_HOUR": "24", "CORS_ORIGINS": f"http://127.0.0.1:{WEB}"}
api = subprocess.Popen([sys.executable, "-m", "uvicorn", "app:app", "--port", "8765", "--log-level", "warning"],
                       cwd=os.path.join(ROOT, "backend"), env=server_env)
handler = functools.partial(http.server.SimpleHTTPRequestHandler, directory=out)
web = http.server.ThreadingHTTPServer(("127.0.0.1", WEB), handler)
threading.Thread(target=web.serve_forever, daemon=True).start()

errors = []
try:
    for _ in range(50):
        try:
            urllib.request.urlopen(f"{API}/openapi.json")
            break
        except OSError:
            time.sleep(0.2)
    with sync_playwright() as p:
        browser = p.chromium.launch()
        page = browser.new_page(viewport={"width": 393, "height": 852}, accept_downloads=True)
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.goto(f"http://127.0.0.1:{WEB}/")
        assert not page.is_visible("text=Demo version")
        page.fill("#uid", "admin")
        page.fill("#pwd", "wrong-password")
        page.click("button.signin")
        page.wait_for_selector("text=Wrong username or password")
        page.fill("#pwd", "admin-pass-1")
        page.click("button.signin")
        page.wait_for_selector(".status:has-text('RUNNING'), .status:has-text('STOPPED')")
        page.wait_for_selector(".cam img[src^='blob:']")
        first = page.inner_text(".today .card >> nth=0")
        for _ in range(45):  # the simulator may be in a short stop
            time.sleep(1)
            if page.inner_text(".today .card >> nth=0") != first:
                break
        else:
            raise AssertionError("production does not change")
        page.screenshot(path="/tmp/live-dashboard.png")
        page.click("nav a[href='#settings']")
        page.fill("form.limits input >> nth=0", "120")  # below the simulated current
        page.click("text=Save limits")
        page.wait_for_selector("text=Saved.")
        page.screenshot(path="/tmp/live-settings.png")
        page.click("nav a[href='#alerts']")
        page.wait_for_selector("td:has-text('Motor current high')", timeout=60000)
        page.screenshot(path="/tmp/live-alerts.png")
        page.click("nav a[href='#camera']")
        page.wait_for_selector("main .cam img[src^='blob:']")
        page.click("nav a[href='#reports']")
        page.wait_for_selector("svg.linechart")
        page.screenshot(path="/tmp/live-reports.png")
        page.screenshot(path="/tmp/live-reports.png")
        with page.expect_download() as info:
            page.click("button.dark")
        info.value.save_as("/tmp/live-report.pdf")
        api.terminate()
        api.wait()
        page.click("nav a[href='#dashboard']")
        page.wait_for_selector(".offline", timeout=15000)
        page.wait_for_selector(".status:has-text('NO DATA')")
        page.screenshot(path="/tmp/live-offline.png")
        browser.close()
finally:
    api.terminate()
    web.shutdown()
assert not errors, errors
print("LIVE CHECKS PASSED")
