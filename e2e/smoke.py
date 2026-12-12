"""MotorPrint end-to-end smoke test (Playwright for Python).

Run through e2e/run.sh, which starts a fresh backend + production frontend and sets:
  E2E_WEB_URL  frontend base URL (default http://localhost:3077)
  E2E_API_URL  backend base URL  (default http://localhost:8077)
Optional: E2E_CHROME (browser binary), E2E_HEADED=1, E2E_ARTIFACTS=<dir> (screenshot on failure).

Steps (each prints PASS/FAIL; exit 0 only if all pass):
  home        / renders with the disclaimer
  demo        /demo seeds and lands on /patients/<id> with "Synthetic demo data", the right-hand tap size change
              flag and the dose-matching note; dose-response chart present
  report      "N of N claims verified" (N >= 3, equal), disclaimer, report.pdf is application/pdf starting %PDF,
              FHIR export is a Bundle (both the API URL and the page's "Download FHIR JSON" button)
  validation  /validation shows the synthetic benchmark
  test        /test: camera on (fake device), wait for Start, run a 10 s take, result card with disclaimer + export
  network     no request body > 100 KB, no audio/video/image content type in any upload, nothing but JSON posted
  language    switch to Spanish: the Spanish disclaimer appears (the exact English one stays)
"""
from __future__ import annotations

import json
import os
import re
import sys
import time
import traceback
import urllib.request

from playwright.sync_api import Page, sync_playwright, expect

WEB = os.environ.get("E2E_WEB_URL", "http://localhost:3077").rstrip("/")
API = os.environ.get("E2E_API_URL", "http://localhost:8077").rstrip("/")
DISCLAIMER = "MotorPrint measures movement. It does not diagnose or give medication advice. Share results with your clinician."
DISCLAIMER_ES = "MotorPrint mide el movimiento. No diagnostica ni da consejos sobre medicamentos."
SYNTH = "Synthetic demo data"
MAX_BODY = int(os.environ.get("E2E_MAX_BODY_BYTES", 100 * 1024))  # override only for a negative control
MEDIA = re.compile(r"^(audio|video|image)/|multipart/|application/octet-stream", re.I)

results: list[tuple[str, bool, str]] = []
requests_log: list[dict] = []


def step(name: str):
    def deco(fn):
        def run(*a, **kw):
            t = time.time()
            try:
                detail = fn(*a, **kw) or ""
                results.append((name, True, detail))
                print(f"PASS {name} ({time.time() - t:.1f}s) {detail}", flush=True)
                return True
            except Exception as e:  # noqa: BLE001 - every failure is reported, the run continues
                msg = f"{type(e).__name__}: {str(e).splitlines()[0] if str(e) else ''}"
                results.append((name, False, msg))
                print(f"FAIL {name} ({time.time() - t:.1f}s) {msg}", flush=True)
                if os.environ.get("E2E_VERBOSE"):
                    traceback.print_exc()
                return False
        return run
    return deco


def check(cond: bool, msg: str):
    if not cond:
        raise AssertionError(msg)


def main_text(page: Page) -> str:
    return page.locator("main").inner_text()


def record_request(req):
    body = req.post_data_buffer
    requests_log.append({
        "method": req.method, "url": req.url, "size": len(body) if body else 0,
        "ctype": (req.headers.get("content-type") or ""),
    })


def http_get(url: str):
    with urllib.request.urlopen(url, timeout=30) as r:
        return r.status, r.headers.get("Content-Type", ""), r.read()


# --------------------------------------------------------------------------------------------- steps
@step("home: / renders with the disclaimer")
def home(page: Page):
    page.goto(WEB + "/")
    expect(page.get_by_text(DISCLAIMER, exact=True).first).to_be_visible(timeout=15_000)
    check(page.title() != "", "page has no title")
    return f"title={page.title()!r}"


state: dict = {}


@step("demo: seed -> /patients/<id> with synthetic label, right-hand tap size flag, dose-matching note, dose chart")
def demo(page: Page):
    page.goto(WEB + "/demo")
    page.get_by_role("button", name="Open demo patient").click()
    page.wait_for_url(re.compile(r"/patients/[0-9a-f]{16,}$"), timeout=30_000)
    pid = page.url.rstrip("/").split("/")[-1]
    state["pid"] = pid
    expect(page.get_by_text("What changed", exact=True)).to_be_visible(timeout=30_000)
    # the changes table and the flag sentence are rendered from the summary
    flag = page.get_by_text(re.compile(r"Right hand, tap size.*from the usual level"))
    expect(flag.first).to_be_visible(timeout=20_000)
    row = page.locator("tr", has_text="Tap size").filter(has_text="Right").filter(has_text="Larger than normal")
    expect(row.first).to_be_visible()
    txt = main_text(page)
    check(txt.count(SYNTH) >= 2, "'Synthetic demo data' shown fewer than 2 times on the dashboard")
    check("Changes compare checks taken at a similar time after medication" in txt, "dose-matching note missing")
    check(DISCLAIMER in txt, "disclaimer missing on the dashboard")
    # dose-response chart: its heading, a rendered chart (svg) in the same section, and the not-advice line
    heading = page.get_by_role("heading", name="Movement through the day after medication")
    expect(heading).to_be_visible(timeout=20_000)
    section = page.locator("section", has=heading)
    check(section.count() >= 1, "dose-response section not found")
    check(section.first.locator("svg.recharts-surface").count() >= 1, "dose-response chart has no rendered SVG")
    check("it is not advice about when to take medication" in section.first.inner_text(),
          "dose-response not-advice note missing")
    others = sorted({f for f in re.findall(r"\n(\w[\w ]*?, [\w ()×]+): (?:up|down) [\d.]+ from the usual level", txt)})
    return f"pid={pid[:8]}… flagged={others or 'right-hand tap size'}"


@step("report: N of N claims verified, disclaimer, report.pdf, FHIR bundle")
def report(page: Page):
    pid = state["pid"]
    page.goto(f"{WEB}/patients/{pid}/report")
    v = page.get_by_text(re.compile(r"\d+ of \d+ claims verified"))
    expect(v.first).to_be_visible(timeout=30_000)
    m = re.search(r"(\d+) of (\d+) claims verified", v.first.inner_text())
    n_ok, n = int(m.group(1)), int(m.group(2))
    check(n >= 3 and n_ok == n, f"claims verified {n_ok} of {n}")
    txt = main_text(page)
    check(DISCLAIMER in txt, "disclaimer missing on the report page")
    check(SYNTH in txt, "synthetic label missing on the report page")
    # PDF: the page's link, fetched as the browser would
    href = page.get_by_role("link", name="Download report.pdf").get_attribute("href")
    check(bool(href) and href.endswith(f"/api/patients/{pid}/report.pdf"), f"unexpected pdf href {href}")
    st, ctype, pdf = http_get(href)
    check(st == 200 and ctype.startswith("application/pdf"), f"pdf status/type {st} {ctype}")
    check(pdf[:4] == b"%PDF", f"pdf starts with {pdf[:8]!r}")
    # FHIR: API URL plus the page's download button
    st, ctype, body = http_get(f"{API}/api/patients/{pid}/fhir")
    bundle = json.loads(body)
    check(st == 200 and bundle.get("resourceType") == "Bundle" and bundle.get("entry"), "FHIR is not a non-empty Bundle")
    with page.expect_download(timeout=20_000) as dl:
        page.get_by_role("button", name="Download FHIR JSON").click()
    path = dl.value.path()
    with open(path, encoding="utf-8") as f:
        check(json.load(f).get("resourceType") == "Bundle", "downloaded FHIR file is not a Bundle")
    return f"{n_ok}/{n} verified, pdf {len(pdf)} B ok, FHIR entries={len(bundle['entry'])}"


@step("validation: /validation shows the benchmark")
def validation(page: Page):
    page.goto(WEB + "/validation")
    expect(page.get_by_text("Synthetic benchmark", exact=True).first).to_be_visible(timeout=20_000)
    expect(page.get_by_text(re.compile(r"Finished \d+ runs")).first).to_be_visible(timeout=60_000)
    table = page.locator("table", has_text="True taps")
    check(table.count() >= 1 and table.first.locator("tbody tr").count() >= 10, "benchmark table has < 10 rows")
    txt = main_text(page)
    check("Average error" in txt and DISCLAIMER in txt, "benchmark summary or disclaimer missing")
    m = re.search(r"Within ±1 tap\s*\n?\s*(\d+)% of (\d+)", txt)
    return f"within±1={m.group(1)}% of {m.group(2)}" if m else ""


@step("test: camera on, Start ready, 10 s take, result card with disclaimer + export")
def tap_test(page: Page):
    # Stale-record guard (review R2): pretend this device last saved into the synthetic demo patient.
    # The save must go to a new, real record instead (the API refuses writes to the demo patient).
    page.goto(WEB + "/test")
    demo_pid = state.get("pid")
    if demo_pid:
        page.evaluate("id => localStorage.setItem('motorprint.patientId', id)", demo_pid)
        page.reload()
    page.get_by_role("radio", name="Right hand").check()
    page.get_by_role("radio", name="Standard, 10 s").check()
    voice = page.get_by_role("checkbox", name=re.compile("Read the instructions out loud"))
    if voice.count() and voice.is_checked():
        voice.uncheck()  # speech is slow and flaky headless; it doesn't change the measurement
    page.get_by_role("button", name="Turn on camera").click()
    # the hand tracker downloads (CDN) and the camera opens; then the preview shows the Start button
    start = page.get_by_role("button", name=re.compile(r"^Start 10-second test"))
    expect(start).to_be_visible(timeout=90_000)
    # The fake camera shows no hand, so the quality gate keeps Start disabled; the app then offers
    # "Start anyway". Give the quality check a moment, then use whichever is enabled.
    anyway = page.get_by_role("button", name="Start anyway")
    t0 = time.time()
    while time.time() - t0 < 8 and not start.is_enabled():
        page.wait_for_timeout(250)
    used = "Start" if start.is_enabled() else "Start anyway"
    (start if start.is_enabled() else anyway).click()
    expect(page.get_by_role("button", name="Stop")).to_be_visible(timeout=10_000)
    rec_t = time.time()
    title = page.locator("#result-title")
    expect(title).to_be_visible(timeout=45_000)
    took = time.time() - rec_t
    check(took >= 9, f"result appeared after {took:.1f}s: the 10 s take did not run")
    card_txt = main_text(page)
    check(DISCLAIMER in card_txt, "disclaimer missing on the result card")
    expect(page.get_by_role("button", name="Export recording JSON")).to_be_visible()
    check("not a score or a diagnosis" in card_txt, "'not a score or a diagnosis' line missing")
    taps = re.search(r"Taps counted\s*\n?\s*(\d+)", card_txt)
    # save the take (features only) so the upload is part of the network check
    page.get_by_role("button", name="Save to my record").click()
    expect(page.get_by_text("Saved to my record").first).to_be_visible(timeout=20_000)
    saved_pid = page.evaluate("localStorage.getItem('motorprint.patientId')")
    check(bool(saved_pid) and saved_pid != demo_pid, "the take was saved into the synthetic demo patient")
    st, _, body = http_get(f"{API}/api/patients/{saved_pid}/sessions")
    check(st == 200 and len(json.loads(body)) == 1, "saved record does not hold exactly the one new session")
    return f"via {used}; countdown+take {took:.1f}s; taps={taps.group(1) if taps else '?'}; saved to a new real record"


@step("network: no body > 100 KB, no media uploads, only JSON posted")
def network(_page: Page):
    sends = [r for r in requests_log if r["method"] not in ("GET", "HEAD", "OPTIONS")]
    big = [r for r in requests_log if r["size"] > MAX_BODY]
    media = [r for r in requests_log if MEDIA.search(r["ctype"])]
    nonjson = [r for r in sends if r["size"] and "application/json" not in r["ctype"].lower()]
    check(not big, f"bodies > 100 KB: {[(r['method'], r['url'], r['size']) for r in big]}")
    check(not media, f"media content types: {[(r['url'], r['ctype']) for r in media]}")
    check(not nonjson, f"non-JSON uploads: {[(r['url'], r['ctype']) for r in nonjson]}")
    session_posts = [r for r in sends if re.search(r"/api/patients/[^/]+/sessions$", r["url"])]
    check(session_posts, "no session upload was seen (the /test save did not happen)")
    biggest = max((r["size"] for r in requests_log), default=0)
    return (f"{len(requests_log)} requests, {len(sends)} uploads, largest body {biggest} B, "
            f"session upload {session_posts[-1]['size']} B")


@step("language: switch to es, Spanish disclaimer appears")
def language(page: Page):
    page.goto(WEB + "/")
    page.locator("select").filter(has=page.locator("option[value=es]")).first.select_option("es")
    expect(page.get_by_text(DISCLAIMER_ES).first).to_be_visible(timeout=10_000)
    check(page.evaluate("document.documentElement.lang") == "es", "<html lang> is not es")
    en = page.locator("[lang=en]", has_text=DISCLAIMER)
    check(en.count() >= 1, "exact English disclaimer (lang=en) no longer shown in Spanish")
    # and it persists to another page
    page.goto(WEB + "/test")
    expect(page.get_by_text(DISCLAIMER_ES).first).to_be_visible(timeout=10_000)
    page.locator("select").filter(has=page.locator("option[value=en]")).first.select_option("en")
    return "es disclaimer on / and /test"


def main() -> int:
    t0 = time.time()
    chrome = os.environ.get("E2E_CHROME") or ("/usr/bin/google-chrome" if os.path.exists("/usr/bin/google-chrome") else None)
    with sync_playwright() as p:
        browser = p.chromium.launch(
            executable_path=chrome,
            headless=not os.environ.get("E2E_HEADED"),
            args=["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", "--autoplay-policy=no-user-gesture-required"],
        )
        ctx = browser.new_context(viewport={"width": 1280, "height": 900}, accept_downloads=True)
        ctx.grant_permissions(["camera", "microphone"], origin=WEB)
        page = ctx.new_page()
        page.set_default_timeout(20_000)
        page.on("request", record_request)
        errors: list[str] = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        for fn in (home, demo):
            fn(page)
        if "pid" in state:
            report(page)
        else:
            results.append(("report", False, "skipped: demo patient was not created"))
        validation(page)
        tap_test(page)
        network(page)
        language(page)
        if not all(ok for _, ok, _ in results) and os.environ.get("E2E_ARTIFACTS"):
            page.screenshot(path=os.path.join(os.environ["E2E_ARTIFACTS"], "last.png"), full_page=True)
        browser.close()
    if errors:
        print(f"note: {len(errors)} uncaught page error(s): {errors[:3]}")
    failed = [n for n, ok, _ in results if not ok]
    print(f"smoke: {len(results) - len(failed)}/{len(results)} steps passed in {time.time() - t0:.0f}s")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
