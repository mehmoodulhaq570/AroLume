"""Drive the running AroLume dev app over CDP (Chrome DevTools Protocol).

usage: python qa.py <command> [arg]
  wait                 wait until the app is reachable and loaded
  open FOLDER          open FOLDER as the only project (reloads the page)
  send TEXT            type TEXT in the visible composer and press Enter
  idle [SECONDS]       wait until Claude stops working (default 300 s)
  click SELECTOR       real mouse click (chip menus react to mousedown)
  text SELECTOR        print the inner text of visible matches
  js EXPRESSION        run JavaScript in the page and print the result
  shot PATH            save a screenshot

Port: env QA_PORT (default 9222). Tries 127.0.0.1, then [::1].
"""
import json
import os
import sys
import time
import urllib.request

from playwright.sync_api import sync_playwright

PORT = os.environ.get("QA_PORT", "9222")
HOSTS = [f"http://127.0.0.1:{PORT}", f"http://[::1]:{PORT}"]


def endpoint(timeout: float = 600) -> str:
    end = time.time() + timeout
    while time.time() < end:
        for host in HOSTS:
            try:
                urllib.request.urlopen(host + "/json", timeout=2)
                return host
            except OSError:
                pass
        time.sleep(2)
    sys.exit(f"no CDP endpoint on port {PORT}; start the app with WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port={PORT}")


def main() -> None:
    if len(sys.argv) < 2:
        sys.exit(__doc__)
    cmd, arg = sys.argv[1], " ".join(sys.argv[2:])
    with sync_playwright() as p:
        page = p.chromium.connect_over_cdp(endpoint()).contexts[0].pages[0]
        page.wait_for_load_state()
        if cmd == "wait":
            print("ready:", page.title())
        elif cmd == "open":
            page.evaluate(
                "f => { localStorage.setItem('projects', JSON.stringify([{id:'qa', folder:f}]));"
                " localStorage.setItem('activeProject', 'qa') }", arg)
            page.reload()
            page.locator("textarea.prompt:visible").wait_for(timeout=60000)
            print("opened", arg)
        elif cmd == "send":
            box = page.locator("textarea.prompt:visible")
            box.fill(arg)
            box.press("Enter")
            print("sent")
        elif cmd == "idle":
            limit = float(arg or 300)
            time.sleep(1)  # let the turn start before checking
            page.locator("button[aria-label='Stop']:visible").wait_for(state="hidden", timeout=limit * 1000)
            print("idle")
        elif cmd == "click":
            page.locator(arg).locator("visible=true").first.click()
            print("clicked", arg)
        elif cmd == "text":
            print(json.dumps(page.locator(arg).locator("visible=true").all_inner_texts(), indent=1))
        elif cmd == "js":
            print(json.dumps(page.evaluate(arg), indent=1, default=str))
        elif cmd == "shot":
            page.screenshot(path=arg)
            print("saved", arg)
        else:
            sys.exit(__doc__)


if __name__ == "__main__":
    main()
