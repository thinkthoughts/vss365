"""Automated browser tests for the /app/ PWA and the existing site (Chromium via Playwright).

Run from the repository root:
    python3 -m unittest discover -s tests/browser -v
Optional: AXE_PATH=/path/to/axe.min.js enables accessibility scans (axe-core).
Skips cleanly when Playwright or its Chromium build is unavailable.
"""
import copy, functools, http.server, json, os, pathlib, re, threading, unittest

ROOT = pathlib.Path(__file__).resolve().parents[2]
RECORDS = json.loads((ROOT / "research.json").read_text())
AXE = os.environ.get("AXE_PATH", "/tmp/axe/node_modules/axe-core/axe.min.js")

try:
    from playwright.sync_api import sync_playwright
except ImportError:  # pragma: no cover
    sync_playwright = None


class Overrides:
    """Mutable responses for selected paths: (status, content-type, bytes)."""
    def __init__(self):
        self.map = {}
        self.lock = threading.Lock()

    def set(self, path, body, status=200, ctype="application/json"):
        with self.lock:
            self.map[path] = (status, ctype, body.encode() if isinstance(body, str) else body)

    def clear(self):
        with self.lock:
            self.map.clear()

    def get(self, path):
        with self.lock:
            return self.map.get(path)


OVERRIDES = Overrides()


class Handler(http.server.SimpleHTTPRequestHandler):
    extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map, ".webmanifest": "application/manifest+json", ".mjs": "text/javascript", ".js": "text/javascript"}

    def log_message(self, *args):
        pass

    def end_headers(self):
        self.send_header("Cache-Control", "no-cache")
        super().end_headers()

    def do_GET(self):
        o = OVERRIDES.get(self.path.split("?")[0])
        if o:
            status, ctype, body = o
            self.send_response(status)
            self.send_header("Content-Type", ctype)
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
            return
        super().do_GET()


def with_lantern():
    data = copy.deepcopy(RECORDS)
    newest = copy.deepcopy(next(r for r in RECORDS if r["subject"] == "Language"))
    newest.update(id="RLT-VSS-L-2099-01-01", word="lantern", title="Lantern", date="2099-01-01", url="https://vss365.now/research/lantern/", math=[])
    return json.dumps([newest] + data)


@unittest.skipIf(sync_playwright is None, "playwright not installed")
class AppBrowser(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Handler, directory=str(ROOT)))
        cls.base = f"http://localhost:{cls.server.server_address[1]}"
        threading.Thread(target=cls.server.serve_forever, daemon=True).start()
        cls.pw = sync_playwright().start()
        try:
            cls.browser = cls.pw.chromium.launch()
        except Exception as e:  # pragma: no cover
            cls.pw.stop()
            raise unittest.SkipTest(f"Chromium unavailable: {e}")

    @classmethod
    def tearDownClass(cls):
        cls.browser.close()
        cls.pw.stop()
        cls.server.shutdown()

    def setUp(self):
        OVERRIDES.clear()
        self.errors = []

    def page(self, width=390, height=844, **kw):
        ctx = self.browser.new_context(viewport={"width": width, "height": height}, **kw)
        self.addCleanup(ctx.close)
        pg = ctx.new_page()
        pg.on("pageerror", lambda e: self.errors.append(str(e)))
        return ctx, pg

    def open_app(self, pg, route=""):
        pg.goto(self.base + "/app/" + route)
        pg.wait_for_function("window.vssApp && window.vssApp.state.result")
        pg.wait_for_selector("#view h1")

    def set_range(self, pg, model, param, value):
        pg.eval_on_selector(f'[data-model="{model}"] input[data-param="{param}"]',
                            "(e,v)=>{e.value=String(v);e.dispatchEvent(new Event('input',{bubbles:true}))}", value)

    def output(self, pg, model, out):
        return pg.inner_text(f'[data-model="{model}"] [data-output="{out}"]')

    def wait_controlled(self, pg):
        pg.wait_for_function("navigator.serviceWorker.controller !== null", timeout=15000)

    def tearDown(self):
        self.assertEqual(self.errors, [], "uncaught page errors")

    # ---------- existing site regression ----------
    def test_existing_site_regression(self):
        _, pg = self.page(1280, 900)
        pg.goto(self.base + "/")
        pg.wait_for_function("document.querySelector('#daily-word').textContent === '#veil'")
        pg.wait_for_selector("#research-cards .tile")
        self.assertEqual(pg.locator("#research-cards .tile").count(), 4)
        pg.fill("#search", "glimmer")
        pg.select_option("#subject", "")
        self.assertGreaterEqual(pg.locator("#research-cards .tile").count(), 1)
        pg.goto(self.base + "/library/")
        pg.wait_for_selector("#library-records .tile")
        self.assertEqual(pg.locator("#library-records .tile").count(), sum(r["subject"] == "Language" for r in RECORDS))
        pg.goto(self.base + "/research/crooked/")
        pg.wait_for_selector("#word-record input[type=range]")
        self.assertIn("16.62%", pg.inner_text("#word-record"))
        pg.goto(self.base + "/research/2026-12-09-veil/")
        pg.wait_for_url("**/research/veil/")

    def test_app_worker_never_controls_the_website(self):
        ctx, pg = self.page()
        self.open_app(pg)
        self.wait_controlled(pg)
        scopes = pg.evaluate("navigator.serviceWorker.getRegistrations().then(rs=>rs.map(r=>r.scope))")
        self.assertEqual(scopes, [self.base + "/app/"])
        for path in ["/", "/library/", "/research/veil/"]:
            pg.goto(self.base + path)
            pg.wait_for_load_state("networkidle")
            self.assertFalse(pg.evaluate("!!navigator.serviceWorker.controller"), path)
        # Offline, the website stays uncached (browser default), and the app keeps working.
        ctx.set_offline(True)
        with self.assertRaises(Exception):
            pg.goto(self.base + "/about/")
        pg = ctx.new_page()
        self.open_app(pg)
        self.assertEqual(pg.inner_text("#view h1"), "#veil")
        ctx.set_offline(False)

    # ---------- views ----------
    def test_today_shows_latest_word_and_models(self):
        _, pg = self.page()
        self.open_app(pg)
        latest = max((r for r in RECORDS if r["subject"] == "Language"), key=lambda r: r["date"])
        self.assertEqual(pg.inner_text("#view h1"), "#" + latest["word"])
        self.assertEqual(pg.get_attribute('.tabs a[aria-current="page"]', "data-tab"), "today")
        self.assertEqual(self.output(pg, "exponential-attenuation", "transmission"), "36.79%")
        self.set_range(pg, "exponential-attenuation", "tau", 0)
        self.assertEqual(self.output(pg, "exponential-attenuation", "transmission"), "100.00%")
        self.set_range(pg, "exponential-attenuation", "tau", 5)
        self.assertEqual(self.output(pg, "exponential-attenuation", "transmission"), "0.67%")
        self.assertEqual(self.output(pg, "exponential-attenuation", "removed"), "99.33%")
        # TeX is typeset by MathJax when the CDN is reachable, otherwise it stays readable as text.
        pg.wait_for_timeout(500)
        tex = pg.evaluate("(()=>{const m=document.querySelector('.math-tex');return {text:m.textContent,typeset:!!m.querySelector('mjx-container')}})()")
        self.assertTrue(tex["typeset"] or "e^{-\\tau}" in tex["text"], tex)

    def test_word_routes_render_each_model(self):
        _, pg = self.page()
        self.open_app(pg, "#/word/crooked")
        self.assertEqual(self.output(pg, "geometric-deviation", "length"), "11.66 units")
        self.set_range(pg, "geometric-deviation", "h", 6)
        self.assertEqual(self.output(pg, "geometric-deviation", "length"), "15.62 units")
        self.assertEqual(self.output(pg, "geometric-deviation", "relativeIncrease"), "56.20%")
        self.set_range(pg, "geometric-deviation", "h", 0)
        self.assertEqual(self.output(pg, "geometric-deviation", "additional"), "0.00 units")
        pg.goto(self.base + "/app/#/word/glimmer")
        pg.wait_for_selector('[data-model="signal-detection"]')
        self.assertEqual(self.output(pg, "signal-detection", "relativeNoise"), "25.0%")
        self.set_range(pg, "signal-detection", "n", 100)
        self.assertEqual(self.output(pg, "signal-detection", "snrGain"), "10.00×")
        self.set_range(pg, "signal-detection", "n", 1)
        self.assertEqual(self.output(pg, "signal-detection", "relativeNoise"), "100.0%")

    def test_explore_search_lookup_and_unpublished(self):
        _, pg = self.page()
        self.open_app(pg, "#/explore")
        pg.fill("#search", "latin velum")
        self.assertIn("#veil", pg.inner_text("#view .cards"))
        pg.fill("#search", "zzzzqqq")
        self.assertIn("No published research matches", pg.inner_text("#view"))
        pg.fill("#lookup-word", "1abc")
        pg.press("#lookup-word", "Enter")
        self.assertTrue(pg.is_visible("#lookup-error"))
        self.assertEqual(pg.get_attribute("#lookup-word", "aria-invalid"), "true")
        pg.fill("#lookup-word", "#Lantern")
        pg.press("#lookup-word", "Enter")
        pg.wait_for_selector('[data-state="not-published"]')
        text = pg.inner_text("#view")
        self.assertIn("#lantern is not yet published", text)
        self.assertNotRegex(text.lower(), r"generat(ed|ing)\b(?! word exploration)")
        self.assertEqual(pg.locator(".model").count(), 0)
        pg.goto(self.base + "/app/#/explore")
        pg.fill("#lookup-word", "crooked")
        pg.press("#lookup-word", "Enter")
        pg.wait_for_function("document.querySelector('#view h1').textContent === '#crooked'")

    def test_library_orders(self):
        _, pg = self.page()
        self.open_app(pg, "#/library")
        words = sorted((r for r in RECORDS if r["subject"] == "Language"), key=lambda r: r["date"], reverse=True)
        titles = pg.eval_on_selector_all("#library-list h3", "e=>e.map(x=>x.textContent)")
        self.assertEqual(titles, ["#" + r["word"] for r in words])
        pg.select_option("#library-order", "alphabetical")
        titles = pg.eval_on_selector_all("#library-list h3", "e=>e.map(x=>x.textContent)")
        self.assertEqual(titles, sorted("#" + r["word"] for r in words))
        self.assertIn("Claim correspondence", pg.inner_text("#view"))

    def test_saved_words_persist_across_reloads(self):
        _, pg = self.page()
        self.open_app(pg)
        pg.click("#view .save")
        self.assertEqual(pg.get_attribute("#view .save", "aria-pressed"), "true")
        pg.goto(self.base + "/app/#/word/glimmer")
        pg.wait_for_function("document.querySelector('#view h1').textContent === '#glimmer'")
        pg.click("#view .save")
        pg.reload()
        self.open_app(pg, "#/saved")
        self.assertEqual(pg.eval_on_selector_all("#view h3", "e=>e.map(x=>x.textContent)"), ["#glimmer", "#veil"])
        pg.click('button[aria-label="Remove #glimmer from saved"]')
        self.assertEqual(pg.eval_on_selector_all("#view h3", "e=>e.map(x=>x.textContent)"), ["#veil"])
        pg.reload()
        self.open_app(pg, "#/saved")
        self.assertEqual(pg.eval_on_selector_all("#view h3", "e=>e.map(x=>x.textContent)"), ["#veil"])

    # ---------- offline, refresh, versions ----------
    def test_offline_shell_and_cached_research(self):
        ctx, pg = self.page()
        self.open_app(pg)
        self.wait_controlled(pg)
        pg.wait_for_function("caches.open('vss-app-data-v1').then(c=>c.match('/research.json')).then(Boolean)")
        pg.evaluate("localStorage.removeItem('vss-app-research-snapshot-v1')")  # isolate the service-worker path
        ctx.set_offline(True)
        pg.reload()
        self.open_app(pg)
        self.assertEqual(pg.inner_text("#view h1"), "#veil")
        status = pg.inner_text("#status")
        self.assertIn("Offline copy", status)
        self.assertEqual(pg.get_attribute("#status", "data-stale"), "true")
        pg.goto(self.base + "/app/#/word/crooked")
        pg.wait_for_selector('[data-model="geometric-deviation"]')
        self.assertEqual(self.output(pg, "geometric-deviation", "length"), "11.66 units")
        ctx.set_offline(False)
        pg.click("#refresh")
        pg.wait_for_function("document.querySelector('#status').textContent.includes('updated')")

    def test_new_publication_discovered_without_reinstall(self):
        _, pg = self.page()
        self.open_app(pg)
        self.wait_controlled(pg)
        version_before = pg.evaluate("caches.keys()")
        OVERRIDES.set("/research.json", with_lantern())
        pg.click("#refresh")
        pg.wait_for_function("document.querySelector('#view h1').textContent === '#lantern'")
        self.assertIn("New publication", pg.inner_text("#view .notice"))
        self.assertEqual(pg.evaluate("caches.keys()"), version_before)
        # The new publication is now cached for offline use.
        pg.wait_for_function("caches.open('vss-app-data-v1').then(c=>c.match('/research.json')).then(r=>r.json()).then(d=>d[0].word==='lantern')")

    def test_service_worker_version_change_replaces_shell_cache(self):
        _, pg = self.page()
        self.open_app(pg)
        self.wait_controlled(pg)
        pg.wait_for_function("caches.keys().then(k=>k.includes('vss-app-shell-app-001-v1'))")
        sw = (ROOT / "app/sw.js").read_text().replace("'app-001-v1'", "'app-001-v2'")
        OVERRIDES.set("/app/sw.js", sw, ctype="text/javascript")
        pg.evaluate("navigator.serviceWorker.getRegistration('/app/').then(r=>r.update())")
        pg.wait_for_function("caches.keys().then(k=>k.includes('vss-app-shell-app-001-v2') && !k.includes('vss-app-shell-app-001-v1'))", timeout=15000)
        self.assertIn("vss-app-data-v1", pg.evaluate("caches.keys()"))  # research cache survives app updates

    # ---------- malformed / unavailable data ----------
    def test_unavailable_research_on_first_visit(self):
        _, pg = self.page()
        OVERRIDES.set("/research.json", "<html>gateway error</html>", status=502, ctype="text/html")
        self.open_app(pg)
        self.assertEqual(pg.get_attribute("#status", "data-level"), "error")
        self.assertIn("Published research is unavailable", pg.inner_text("#view"))
        for route in ["#/explore", "#/library", "#/saved"]:
            pg.goto(self.base + "/app/" + route)
            pg.wait_for_selector("#view h1")

    def test_malformed_research_json(self):
        _, pg = self.page()
        OVERRIDES.set("/research.json", "{ this is not json")
        self.open_app(pg)
        self.assertEqual(pg.get_attribute("#status", "data-level"), "error")
        OVERRIDES.set("/research.json", json.dumps(RECORDS + [{"id": "broken"}, None, {"subject": "Language", "id": "x2", "title": "X", "url": "https://vss365.now/research/x/", "word": "x", "date": "nope"}]))
        pg.click("#refresh")
        pg.wait_for_function("document.querySelector('#status').textContent.includes('3 malformed records skipped')")
        self.assertEqual(pg.inner_text("#view h1"), "#veil")

    def test_malformed_after_good_load_keeps_last_good_copy(self):
        _, pg = self.page()
        self.open_app(pg)
        OVERRIDES.set("/research.json", "[]")
        pg.click("#refresh")
        pg.wait_for_function("document.querySelector('#status').dataset.level === 'cached'")
        self.assertEqual(pg.inner_text("#view h1"), "#veil")

    # ---------- layout, accessibility, installability ----------
    def test_mobile_layout_has_no_horizontal_overflow(self):
        for w, h in [(320, 640), (360, 740), (390, 844), (768, 1024)]:
            _, pg = self.page(w, h)
            for route in ["#/today", "#/explore", "#/library", "#/saved", "#/word/crooked"]:
                self.open_app(pg, route)
                overflow = pg.evaluate("document.documentElement.scrollWidth - window.innerWidth")
                self.assertLessEqual(overflow, 0, f"{w}px {route}")
            box = pg.locator(".tabs").bounding_box()
            if w < 800:
                self.assertAlmostEqual(box["y"] + box["height"], h, delta=1)
            for a in pg.locator(".tabs a").all():
                self.assertGreaterEqual(a.bounding_box()["height"], 44)
        _, pg = self.page(1280, 900)
        self.open_app(pg)
        self.assertLess(pg.locator(".tabs").bounding_box()["y"], 100)

    @unittest.skipUnless(os.path.exists(AXE), "axe-core not available (set AXE_PATH)")
    def test_accessibility_axe(self):
        axe = pathlib.Path(AXE).read_text()
        for theme in ["light", "dark"]:
            _, pg = self.page()
            pg.add_init_script(f"localStorage.setItem('vss-theme','{theme}')")
            for route in ["#/today", "#/explore", "#/library", "#/saved", "#/word/crooked", "#/word/lantern"]:
                self.open_app(pg, route)
                pg.add_script_tag(content=axe)
                result = pg.evaluate("axe.run(document,{resultTypes:['violations']}).then(r=>r.violations.map(v=>({id:v.id,impact:v.impact,n:v.nodes.length,t:v.nodes[0].target})))")
                serious = [v for v in result if v["impact"] in ("serious", "critical")]
                self.assertEqual(serious, [], f"{theme} {route}")

    def test_keyboard_navigation_and_focus(self):
        _, pg = self.page()
        self.open_app(pg)
        pg.keyboard.press("Tab")
        self.assertEqual(pg.evaluate("document.activeElement.className"), "skip")
        pg.click('.tabs a[data-tab="library"]')
        pg.wait_for_function("document.activeElement.id === 'view'")
        self.assertEqual(pg.title(), "Library — vss365")

    def test_manifest_installability(self):
        _, pg = self.page()
        self.open_app(pg)
        self.wait_controlled(pg)
        cdp = pg.context.new_cdp_session(pg)
        manifest = cdp.send("Page.getAppManifest")
        self.assertEqual(manifest.get("errors"), [])
        self.assertIn('"scope": "/app/"', manifest["data"])
        errors = cdp.send("Page.getInstallabilityErrors")["installabilityErrors"]
        self.assertEqual(errors, [], errors)


if __name__ == "__main__":
    unittest.main()
