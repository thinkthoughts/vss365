"""Automated browser tests for the /app/ PWA and the existing site (Chromium via Playwright).

Run from the repository root:
    python3 -m unittest discover -s tests/browser -v
Optional: AXE_PATH=/path/to/axe.min.js enables accessibility scans (axe-core).
Skips cleanly when Playwright or its Chromium build is unavailable.
"""
import copy, functools, http.server, io, json, os, pathlib, re, sys, tempfile, threading, unittest

ROOT = pathlib.Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "api"))
from vss_api.app import Api  # noqa: E402
from vss_api.config import Config  # noqa: E402

STATE = tempfile.TemporaryDirectory()
API = {"app": None}


from vss_api.lookup import PubChem  # noqa: E402

FAKE_PUBCHEM = {"testosterone": (6013, "C19H28O2", "288.4"), "water": (962, "H2O", "18.015"), "caffeine": (2519, "C8H10N4O2", "194.19")}


def fake_pubchem(url, timeout):
    name = url.split("/name/")[1].split("/")[0]
    if name in FAKE_PUBCHEM:
        cid, f, w = FAKE_PUBCHEM[name]
        return 200, json.dumps({"PropertyTable": {"Properties": [{"CID": cid, "MolecularFormula": f, "MolecularWeight": w}]}}).encode()
    return 404, b""


def use_api(**settings):
    """Swap the in-process API (mock provider, fake PubChem; no network, no cost)."""
    cfg = dict(mode="mock", state_dir=pathlib.Path(tempfile.mkdtemp(dir=STATE.name)), rate_per_minute=1000,
               client_daily_limit=1000, daily_request_budget=1000, provider_timeout=5.0, pubchem_lookup=False)
    cfg.update(settings)
    API["app"] = Api(Config(**cfg), lookup=PubChem(timeout=1, transport=fake_pubchem))
    return API["app"]
RECORDS = json.loads((ROOT / "research.json").read_text())
LATEST = max((r for r in RECORDS if r["subject"] == "Language"), key=lambda r: r["date"])["word"]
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

    def _api(self):
        length = int(self.headers.get("Content-Length") or 0)
        body = self.rfile.read(length) if length else b""
        env = {"REQUEST_METHOD": self.command, "PATH_INFO": self.path.split("?")[0], "CONTENT_TYPE": self.headers.get("Content-Type", ""),
               "CONTENT_LENGTH": str(length), "wsgi.input": io.BytesIO(body), "REMOTE_ADDR": self.client_address[0],
               "HTTP_AUTHORIZATION": self.headers.get("Authorization", "")}
        cap = {}
        data = b"".join(API["app"](env, lambda st, h: cap.update(st=st, h=h)))
        self.send_response(int(cap["st"].split()[0]))
        for k, v in cap["h"]:
            self.send_header(k, v)
        self.end_headers()
        try:
            self.wfile.write(data)
        except (BrokenPipeError, ConnectionResetError):
            pass  # client went away (e.g. cancelled generation)

    def do_POST(self):
        if self.path.startswith("/api/"):
            return self._api()
        self.send_error(405)

    def do_GET(self):
        if self.path.startswith("/api/") and not OVERRIDES.get(self.path.split("?")[0]):
            return self._api()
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
        use_api()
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
        pg.wait_for_function(f"document.querySelector('#daily-word').textContent === '#{LATEST}'")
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
        pg.wait_for_function("document.querySelector('#word-record').textContent.includes('16.62%')")
        # Shared kernels drive all three published models with unchanged output.
        pg.goto(self.base + "/research/glimmer/")
        pg.wait_for_function("document.querySelector('#word-record').textContent.includes('Relative noise: 25.0% · SNR improvement: 4.00×')")
        pg.goto(self.base + "/research/veil/")
        pg.wait_for_function("document.querySelector('#word-record').textContent.includes('Transmitted light: 36.79% · Removed from direct beam: 63.21%')")
        pg.eval_on_selector("#word-record input[type=range]", "e=>{e.value='5';e.dispatchEvent(new Event('input'))}")
        self.assertIn("Transmitted light: 0.67%", pg.inner_text("#word-record"))
        pg.goto(self.base + "/research/flicker/")
        pg.wait_for_function("document.querySelector('#word-record').textContent.includes('0.500 s')")
        rec = pg.inner_text("#word-record")
        for text in ["Sinusoid period", "Mean relative intensity (complete cycles)", "0.40", "1.60", "Purple: instantaneous intensity"]:
            self.assertIn(text, rec)
        pg.eval_on_selector('#word-record input[aria-label="Modulation depth"]', "e=>{e.value='0';e.dispatchEvent(new Event('input'))}")
        self.assertIn("(constant intensity)", pg.inner_text("#word-record"))
        self.assertEqual(pg.locator('#word-record [data-model]').count(), 0)  # published figure, not the app renderer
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
        self.assertEqual(pg.inner_text("#view h1"), "#" + LATEST)
        ctx.set_offline(False)

    # ---------- views ----------
    def test_today_shows_latest_word_and_models(self):
        _, pg = self.page()
        self.open_app(pg)
        latest = max((r for r in RECORDS if r["subject"] == "Language"), key=lambda r: r["date"])
        self.assertEqual(pg.inner_text("#view h1"), "#" + latest["word"])
        self.assertEqual(pg.get_attribute('.tabs a[aria-current="page"]', "data-tab"), "today")
        # Today (#flicker): sinusoidal-intensity model from the registry, static graph.
        self.assertEqual(self.output(pg, "sinusoidal-intensity", "period"), "0.500 s")
        self.assertEqual(self.output(pg, "sinusoidal-intensity", "minRelative"), "0.40")
        self.set_range(pg, "sinusoidal-intensity", "frequency", 0.5)
        self.assertEqual(self.output(pg, "sinusoidal-intensity", "period"), "2.000 s")
        self.set_range(pg, "sinusoidal-intensity", "depth", 1)
        self.assertEqual((self.output(pg, "sinusoidal-intensity", "minRelative"), self.output(pg, "sinusoidal-intensity", "maxRelative")), ("0.00", "2.00"))
        self.set_range(pg, "sinusoidal-intensity", "depth", 0)
        self.assertIn("intensity is constant", pg.inner_text('[data-model="sinusoidal-intensity"]'))
        self.assertEqual(pg.locator('[data-model="sinusoidal-intensity"] animate, [data-model="sinusoidal-intensity"] animateTransform').count(), 0)
        pg.goto(self.base + "/app/#/word/veil")
        pg.wait_for_selector('[data-model="exponential-attenuation"]')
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
        # Nothing is generated until the reader asks: no draft badge, no model, a button to request one.
        self.assertEqual(pg.locator('[data-badge="draft"]').count(), 0)
        self.assertEqual(pg.locator(".model").count(), 0)
        pg.wait_for_selector("#generate-draft")
        pg.goto(self.base + "/app/#/explore")
        pg.fill("#lookup-word", "crooked")
        pg.press("#lookup-word", "Enter")
        pg.wait_for_function("document.querySelector('#view h1').textContent === '#crooked'")

    def test_library_orders(self):
        _, pg = self.page()
        self.open_app(pg, "#/library")
        pg.select_option("#library-collection", "daily")
        words = sorted((r for r in RECORDS if r["subject"] == "Language"), key=lambda r: r["date"], reverse=True)
        titles = pg.eval_on_selector_all("#library-list h3", "e=>e.map(x=>x.textContent)")
        self.assertEqual(titles, ["#" + r["word"] for r in words])
        pg.select_option("#library-order", "alphabetical")
        titles = pg.eval_on_selector_all("#library-list h3", "e=>e.map(x=>x.textContent)")
        self.assertEqual(titles, sorted("#" + r["word"] for r in words))
        pg.select_option("#library-collection", "other")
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
        self.assertEqual(pg.eval_on_selector_all("#view h3", "e=>e.map(x=>x.textContent)"), ["#glimmer", "#" + LATEST])
        pg.click('button[aria-label="Remove #glimmer from saved"]')
        self.assertEqual(pg.eval_on_selector_all("#view h3", "e=>e.map(x=>x.textContent)"), ["#" + LATEST])
        pg.reload()
        self.open_app(pg, "#/saved")
        self.assertEqual(pg.eval_on_selector_all("#view h3", "e=>e.map(x=>x.textContent)"), ["#" + LATEST])

    # ---------- offline, refresh, versions ----------
    def test_offline_shell_and_cached_research(self):
        ctx, pg = self.page()
        self.open_app(pg)
        self.wait_controlled(pg)
        pg.wait_for_function("caches.open('vss-app-data-v1').then(c=>c.match('/research.json')).then(Boolean)")
        pg.wait_for_function("caches.open('vss-app-vendor-mathjax-3.2.2').then(c=>c.match('/assets/vendor/mathjax/3.2.2/tex-chtml.js')).then(Boolean)", timeout=20000)
        pg.evaluate("localStorage.removeItem('vss-app-research-snapshot-v1')")  # isolate the service-worker path
        ctx.set_offline(True)
        pg.reload()
        self.open_app(pg)
        self.assertEqual(pg.inner_text("#view h1"), "#" + LATEST)
        status = pg.inner_text("#status")
        self.assertIn("Offline copy", status)
        self.assertEqual(pg.get_attribute("#status", "data-stale"), "true")
        pg.goto(self.base + "/app/#/word/crooked")
        pg.wait_for_selector('[data-model="geometric-deviation"]')
        self.assertEqual(self.output(pg, "geometric-deviation", "length"), "11.66 units")
        pg.wait_for_selector("#view mjx-container", timeout=15000)  # self-hosted MathJax renders offline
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
        pg.wait_for_function("caches.keys().then(k=>k.includes('vss-app-shell-app-004-v2'))")
        sw = (ROOT / "app/sw.js").read_text().replace("'app-004-v2'", "'app-004-v3'")
        OVERRIDES.set("/app/sw.js", sw, ctype="text/javascript")
        pg.evaluate("navigator.serviceWorker.getRegistration('/app/').then(r=>r.update())")
        pg.wait_for_function("caches.keys().then(k=>k.includes('vss-app-shell-app-004-v3') && !k.includes('vss-app-shell-app-004-v2'))", timeout=15000)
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
        self.assertEqual(pg.inner_text("#view h1"), "#" + LATEST)

    def test_malformed_after_good_load_keeps_last_good_copy(self):
        _, pg = self.page()
        self.open_app(pg)
        OVERRIDES.set("/research.json", "[]")
        pg.click("#refresh")
        pg.wait_for_function("document.querySelector('#status').dataset.level === 'cached'")
        self.assertEqual(pg.inner_text("#view h1"), "#" + LATEST)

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

    # ---------- RLT-VSS-APP-002: generation, drafts, persistence ----------
    def generate(self, pg, word, expect_draft=True):
        pg.goto(self.base + f"/app/#/word/{word}")
        pg.wait_for_selector("#generate-draft")
        pg.click("#generate-draft")
        if expect_draft:
            pg.wait_for_url("**/#/draft/**")
            pg.wait_for_selector("#view h1")
            return pg.url.split("#/draft/")[1]
        pg.wait_for_selector('[data-state="error"]')
        return None

    def draft_count(self, pg):
        return pg.evaluate("window.vssApp.state.drafts.list().then(l=>l.length)")

    def test_generate_save_export_delete_draft(self):
        _, pg = self.page()
        cdn = []
        pg.route("**/cdn.jsdelivr.net/**", lambda r: (cdn.append(r.request.url), r.abort()))
        self.open_app(pg, "#/explore")
        pg.fill("#lookup-word", "Ripple")
        pg.press("#lookup-word", "Enter")
        pg.wait_for_selector('[data-state="not-published"]')
        pg.click("#generate-draft")
        pg.wait_for_url("**/#/draft/**")
        pg.wait_for_selector('[data-model="oscillation"]')
        badges = pg.eval_on_selector_all("#view > .badges [data-badge]", "e=>e.map(x=>x.dataset.badge)")
        self.assertEqual(badges, ["draft", "mock", "unreviewed"])
        self.assertNotIn("published", badges)
        self.assertEqual(pg.inner_text("#view h1"), "#ripple")
        self.assertEqual(self.output(pg, "oscillation", "period"), "0.500 s")  # frequency 2 Hz from the draft
        self.assertEqual(pg.locator('.math [data-badge="unverified"]').count(), 1)
        self.assertEqual(pg.locator('[data-badge="verified"]').count(), 0)
        pg.wait_for_selector(".math mjx-container", timeout=15000)
        self.assertEqual(cdn, [], "MathJax must load from the self-hosted copy")
        self.assertIn("Proposed measurements", pg.inner_text("#view"))
        self.assertNotIn("example.com", pg.inner_text("#view"))
        # Save → listed in Saved, persists across reload (IndexedDB).
        pg.click('button[aria-label^="Save the #ripple draft"]')
        pg.wait_for_selector('#view > .badges [data-badge="saved"]')
        pg.reload()
        self.open_app(pg, "#/saved")
        pg.wait_for_selector('[data-list="drafts"] h3')
        self.assertEqual(pg.inner_text('[data-list="drafts"] h3'), "#ripple")
        pg.click('[data-list="drafts"] h3 a')
        pg.wait_for_selector('[data-model="oscillation"]')
        # Export
        with pg.expect_download() as dl:
            pg.click("text=Export JSON")
        exported = json.loads(pathlib.Path(dl.value.path()).read_text())
        self.assertEqual((exported["contract"], exported["word"], exported["review"]["status"]), ("vss.word-exploration/1", "ripple", "draft"))
        self.assertTrue(dl.value.suggested_filename.startswith("vss365-draft-ripple-"))
        # Delete needs confirmation.
        pg.click("text=Delete")
        self.assertEqual(self.draft_count(pg), 1)
        pg.click("text=Confirm delete")
        pg.wait_for_url("**/#/explore")
        self.assertEqual(self.draft_count(pg), 0)

    def test_progress_is_shown_and_cancel_creates_nothing(self):
        _, pg = self.page()
        self.open_app(pg, "#/word/mock-slow")
        pg.click("#generate-draft")
        pg.wait_for_selector('[data-state="generating"] progress')
        self.assertIn("Generating a research draft for #mock-slow", pg.inner_text('[data-state="generating"]'))
        pg.click('[data-state="generating"] button')
        pg.wait_for_selector('[data-state="error"][data-code="aborted"]')
        self.assertEqual(self.draft_count(pg), 0)
        pg.click("#generate-draft")
        pg.wait_for_url("**/#/draft/**", timeout=15000)

    def test_previous_drafts_are_listed_and_repeat_requests_are_new_drafts(self):
        _, pg = self.page()
        self.open_app(pg)
        first = self.generate(pg, "decay")
        pg.goto(self.base + "/app/#/word/decay")
        pg.wait_for_selector("#generate-draft")
        self.assertEqual(pg.inner_text("#generate-draft"), "Generate a new draft")
        self.assertIn("Your drafts for #decay", pg.inner_text("#generate"))
        second = self.generate(pg, "decay")
        self.assertNotEqual(first, second)  # "fresh" request bypasses the server cache
        pg.goto(self.base + "/app/#/explore")
        pg.wait_for_selector('[data-list="drafts"]')
        self.assertEqual(pg.locator('[data-list="drafts"] h3').count(), 2)

    def test_published_research_is_offered_first(self):
        _, pg = self.page()
        self.open_app(pg, "#/word/veil")
        self.assertEqual(pg.eval_on_selector_all("#view > .badges [data-badge]", "e=>e.map(x=>x.dataset.badge)"), ["published", "daily"])
        pg.wait_for_selector("#generate-draft")
        self.assertIn("AI research draft", pg.inner_text("#generate h2"))
        draft = self.generate(pg, "veil")
        self.assertTrue(draft)
        self.assertIn("Published research exists for this word", pg.inner_text("#view"))

    def test_words_with_distinct_models_and_without_mathematics(self):
        _, pg = self.page()
        self.open_app(pg)
        for word, model in [("mirror", "reflection"), ("lantern", "inverse-square"), ("chance", "normal-distribution"), ("orbit", "rotation")]:
            self.generate(pg, word)
            pg.wait_for_selector(f'[data-model="{model}"]')
        for word in ["kindness", "whisper"]:
            self.generate(pg, word)
            self.assertEqual(pg.locator(".model").count(), 0)
            self.assertIn("No meaningful mathematical relationship", pg.inner_text("#view"))

    def test_unsupported_model_is_shown_without_an_interactive_panel(self):
        _, pg = self.page()
        self.open_app(pg)
        self.generate(pg, "mock-unsupported")
        self.assertEqual(pg.locator(".model").count(), 0)
        text = pg.text_content("#view")
        self.assertIn("No supported interactive model", text)
        self.assertIn("mind-reader", text)
        self.assertIn("Not stated in this draft", text)

    def test_api_failures_never_display_a_draft(self):
        _, pg = self.page()
        self.open_app(pg)
        for word, code in [("mock-timeout", "upstream_timeout"), ("mock-error", "upstream_error"), ("mock-garbage", "invalid_response")]:
            self.generate(pg, word, expect_draft=False)
            self.assertEqual(pg.get_attribute('[data-state="error"]', "data-code"), code)
            self.assertIn("No draft was created", pg.inner_text('[data-state="error"]'))
            self.assertIn(f"#/word/{word}", pg.url)
        self.assertEqual(self.draft_count(pg), 0)

    def test_browser_rejects_an_invalid_document_even_with_http_200(self):
        _, pg = self.page()
        doc = json.loads((ROOT / "app/examples/word-exploration.generated-ripple.json").read_text())
        doc["script"] = "<img src=x onerror=alert(1)>"
        pg.route("**/api/generate", lambda r: r.fulfill(status=200, content_type="application/json", body=json.dumps({"requestId": "evil1", "cached": False, "document": doc})))
        self.open_app(pg)
        self.generate(pg, "ripple", expect_draft=False)
        self.assertEqual(pg.get_attribute('[data-state="error"]', "data-code"), "invalid")
        self.assertEqual(self.draft_count(pg), 0)

    def test_disabled_and_unavailable_service_states(self):
        _, pg = self.page()
        use_api(mode="disabled")
        self.open_app(pg, "#/word/lantern")
        pg.wait_for_selector('[data-state="disabled"]')
        self.assertEqual(pg.locator("#generate-draft").count(), 0)
        OVERRIDES.set("/api/health", "<html>404</html>", status=404, ctype="text/html")
        pg.evaluate("window.vssApp.state.healthAt = 0")
        pg.goto(self.base + "/app/#/word/hope")
        pg.wait_for_selector('[data-state="unavailable"]')

    def test_access_codes_and_rate_limits(self):
        _, pg = self.page()
        use_api(access_codes=("reader-code",), rate_per_minute=2)
        self.open_app(pg, "#/word/slope")
        pg.wait_for_selector("#access-code")
        pg.fill("#access-code", "wrong-code")
        pg.click("text=Use code")
        pg.click("#generate-draft")
        pg.wait_for_selector('[data-state="error"]')
        self.assertEqual(pg.get_attribute('[data-state="error"]', "data-code"), "access_denied")
        pg.wait_for_selector("#access-code")  # wrong code forgotten; form offered again
        pg.fill("#access-code", "reader-code")
        pg.click("text=Use code")
        pg.click("#generate-draft")
        pg.wait_for_url("**/#/draft/**")
        self.generate(pg, "recipe")
        self.generate(pg, "bloom", expect_draft=False)
        self.assertEqual(pg.get_attribute('[data-state="error"]', "data-code"), "rate_limited")
        self.assertIn("Try again in about", pg.inner_text('[data-state="error"]'))

    def test_saved_drafts_are_readable_offline(self):
        ctx, pg = self.page()
        self.open_app(pg)
        self.wait_controlled(pg)
        pg.wait_for_function("caches.open('vss-app-vendor-mathjax-3.2.2').then(c=>c.match('/assets/vendor/mathjax/3.2.2/tex-chtml.js')).then(Boolean)", timeout=20000)
        draft = self.generate(pg, "lantern")
        pg.click('button[aria-label^="Save the #lantern draft"]')
        ctx.set_offline(True)
        pg.reload()
        self.open_app(pg, f"#/draft/{draft}")
        pg.wait_for_selector('[data-model="inverse-square"]')
        pg.wait_for_selector(".math mjx-container", timeout=15000)
        pg.goto(self.base + "/app/#/word/hope")
        pg.wait_for_selector('[data-state="offline"]')
        ctx.set_offline(False)

    def test_draft_view_layout_and_accessibility(self):
        _, pg = self.page(320, 640)
        self.open_app(pg)
        draft = self.generate(pg, "ripple")
        pg.wait_for_selector(".math mjx-container", timeout=15000)
        pg.wait_for_timeout(300)
        self.assertLessEqual(pg.evaluate("document.documentElement.scrollWidth - window.innerWidth"), 0)
        if os.path.exists(AXE):
            axe = pathlib.Path(AXE).read_text()
            for theme in ["light", "dark"]:
                pg.evaluate(f"localStorage.setItem('vss-theme','{theme}')")
                for route in [f"#/draft/{draft}", "#/word/hope", "#/saved", "#/explore"]:
                    pg.goto(self.base + "/app/" + route)
                    pg.reload()
                    pg.wait_for_selector("#view h1")
                    pg.wait_for_timeout(300)
                    pg.add_script_tag(content=axe)
                    result = pg.evaluate("axe.run(document,{resultTypes:['violations']}).then(r=>r.violations.map(v=>({id:v.id,impact:v.impact,t:v.nodes[0].target})))")
                    self.assertEqual([v for v in result if v["impact"] in ("serious", "critical")], [], f"{theme} {route}")

    # ---------- RLT-VSS-APP-003: composition, conversion, presentation ----------
    def test_testosterone_two_models_composition_and_conversion(self):
        _, pg = self.page()
        self.open_app(pg)
        self.generate(pg, "testosterone")
        pg.wait_for_selector('[data-model="molecular-composition"]')
        self.assertEqual(pg.locator(".panel.math").count(), 2)
        self.assertEqual(pg.locator(".model").count(), 2)
        heads = pg.eval_on_selector_all(".panel.math > .eyebrow", "e=>e.map(x=>x.textContent)")
        self.assertEqual(heads, ["Mathematical relationship 1 of 2 · Composition", "Mathematical relationship 2 of 2 · Unit conversion"])
        comp = '[data-model="molecular-composition"]'
        self.assertIn("C₁₉H₂₈O₂", pg.inner_text(f"{comp} .formula"))
        self.assertEqual(pg.inner_text(f"{comp} .arithmetic"), "Atoms: 19 + 28 + 2 = 49")
        self.assertEqual(self.output(pg, "molecular-composition", "totalAtoms"), "49 atoms")
        self.assertEqual(self.output(pg, "molecular-composition", "molarMass"), "288.43 g/mol")
        rows = pg.eval_on_selector_all(f"{comp} tbody tr", "e=>e.map(r=>[...r.cells].map(c=>c.textContent))")
        self.assertEqual(rows[0][:4], ["C", "carbon", "19", "38.78%"])
        self.assertEqual(len(rows), 3)
        self.assertIn("not molecular geometry", pg.inner_text(comp))
        self.assertEqual(pg.locator(f"{comp} .composition-dots span").count(), 49)
        # Conversion: computed molar mass from the retrieved formula; factor ≈ 0.0347.
        conv = "mass-molar-concentration"
        self.assertEqual(self.output(pg, conv, "factor"), "0.0347")
        self.assertEqual(self.output(pg, conv, "molarConcentration"), "17.34 nmol/L")
        pg.fill(f'[data-model="{conv}"] input[data-param="massConcentration"]', "1000")
        self.assertEqual(self.output(pg, conv, "molarConcentration"), "34.67 nmol/L")
        pg.fill(f'[data-model="{conv}"] input[data-param="massConcentration"]', "-5")
        self.assertIn("Enter a number from 0", pg.inner_text(f'[data-model="{conv}"]'))
        self.assertEqual(self.output(pg, conv, "molarConcentration"), "34.67 nmol/L")  # last valid value kept
        # Formula input: strict validation, then a valid alternative.
        f = f'{comp} input[data-input="formula"]'
        pg.fill(f, "(CH3)2CO")
        pg.press(f, "Enter")
        self.assertIn("outside the supported notation", pg.inner_text(f"{comp} .field-error"))
        self.assertEqual(pg.get_attribute(f, "aria-invalid"), "true")
        self.assertEqual(self.output(pg, "molecular-composition", "totalAtoms"), "49 atoms")
        pg.fill(f, "C6H12O6")
        pg.press(f, "Enter")
        self.assertEqual(self.output(pg, "molecular-composition", "totalAtoms"), "24 atoms")
        self.assertEqual(self.output(pg, "molecular-composition", "molarMass"), "180.16 g/mol")
        # Retrieved data and reference statuses; compact, collapsible notes.
        self.assertIn("PubChem CID 6013", pg.inner_text("#view"))
        self.assertGreaterEqual(pg.locator('[data-badge="retrieved"]').count(), 1)
        self.assertFalse(pg.evaluate("document.querySelector('.checks').open"))
        self.assertIn("computed from C19H28O2", pg.text_content(".checks"))
        self.assertIn("Specific observation (non-fiction, to check)", pg.inner_text("#view"))
        self.assertEqual(pg.locator('[data-badge="verified"]').count(), 0)

    def test_unretrievable_formula_stays_unverified(self):
        _, pg = self.page()
        self.open_app(pg)
        self.generate(pg, "glucose")  # not in the fake PubChem
        pg.wait_for_selector('[data-model="molecular-composition"]')
        self.assertEqual(pg.locator('[data-badge="retrieved"]').count(), 0)
        self.assertIn("remains unverified", pg.text_content(".checks"))

    def test_published_page_renders_registry_models_with_inputs(self):
        rows = copy.deepcopy(RECORDS)
        veil = next(r for r in rows if r.get("word") == "veil")
        veil["math"].append({"title": "Composition of water", "description": "d", "tex": "\\\\mathrm{H_2O}", "note": "n",
                             "model": "molecular-composition", "modelInputs": {"formula": "H2O", "substance": "water"}})
        OVERRIDES.set("/research.json", json.dumps(rows))
        _, pg = self.page(1280, 900)
        pg.goto(self.base + "/research/veil/")
        pg.wait_for_selector('#word-record [data-model="molecular-composition"]')
        self.assertIn("Atoms: 2 + 1 = 3", pg.inner_text("#word-record"))
        pg.wait_for_function("document.querySelector('#word-record').textContent.includes('Transmitted light: 36.79%')")
        self.open_app(pg, "#/word/veil")
        pg.wait_for_selector('#view [data-model="molecular-composition"]')

    def test_testosterone_layout_and_accessibility(self):
        _, pg = self.page(320, 640)
        self.open_app(pg)
        draft = self.generate(pg, "testosterone")
        pg.wait_for_selector(".math mjx-container", timeout=15000)
        pg.wait_for_timeout(300)
        self.assertLessEqual(pg.evaluate("document.documentElement.scrollWidth - window.innerWidth"), 0)
        if os.path.exists(AXE):
            axe = pathlib.Path(AXE).read_text()
            for theme in ["light", "dark"]:
                pg.evaluate(f"localStorage.setItem('vss-theme','{theme}')")
                pg.reload()
                pg.wait_for_selector('[data-model="molecular-composition"]')
                pg.wait_for_timeout(300)
                pg.add_script_tag(content=axe)
                result = pg.evaluate("axe.run(document,{resultTypes:['violations']}).then(r=>r.violations.map(v=>({id:v.id,impact:v.impact,t:v.nodes[0].target})))")
                self.assertEqual([v for v in result if v["impact"] in ("serious", "critical")], [], theme)

    # ---------- RLT-VSS-APP-004: collections, modes, personal research, sharing, editorial ----------
    BEYOND = [
        {"id": "RLT-VSS-B-2099-01-01-resonance", "title": "Resonance", "word": "resonance", "subject": "Physics", "subjects": ["Physics", "Mathematics"],
         "collection": "beyond", "date": "2099-01-01", "status": "Editorially reviewed research", "url": "https://vss365.now/research/resonance/",
         "description": "Large responses when a driving frequency matches a natural frequency.", "etymology": "From Latin resonare.",
         "sources": ["https://www.etymonline.com/word/resonance"], "pairs": [["a", "b"], ["c", "d"], ["e", "f"]]},
        {"id": "RLT-VSS-B-2099-01-01-imagination", "title": "Imagination", "word": "imagination", "subject": "Language", "collection": "beyond",
         "date": "2099-01-01", "status": "Editorially reviewed research", "url": "https://vss365.now/research/imagination/",
         "description": "Forming images and ideas.", "etymology": "From Latin imaginatio.", "sources": [], "pairs": [["a", "b"], ["c", "d"], ["e", "f"]]},
        {"id": "RLT-VSS-B-2026-12-11-geometry", "title": "Geometry", "word": "geometry", "subject": "Geometry", "subjects": ["Geometry", "Mathematics"],
         "collection": "beyond", "date": "2026-12-11", "status": "Editorially reviewed research", "url": "https://vss365.now/research/geometry/",
         "description": "Measuring the earth.", "etymology": "From Greek geōmetria.", "sources": [], "pairs": [["a", "b"], ["c", "d"], ["e", "f"]]},
    ]

    def with_beyond(self):
        OVERRIDES.set("/research.json", json.dumps(RECORDS + self.BEYOND))
        template = (ROOT / "templates/word.html").read_text()
        for r in self.BEYOND:
            OVERRIDES.set(f"/research/{r['word']}/", template.replace("{{WORD}}", r["word"]), ctype="text/html")

    def public_mode(self):
        OVERRIDES.set("/app/config.json", json.dumps({"mode": "public"}))

    def test_public_mode_never_calls_the_generation_api(self):
        self.public_mode()
        ctx, pg = self.page()
        api_requests = []
        pg.on("request", lambda r: api_requests.append(r.url) if "/api/" in r.url else None)
        self.open_app(pg)
        self.assertEqual(pg.locator("#app-mode").count(), 0)
        self.assertEqual(pg.inner_text("#view h1"), "#" + LATEST)
        for route in ["#/explore", "#/word/veil", "#/word/lantern", "#/library", "#/saved"]:
            pg.goto(self.base + "/app/" + route)
            pg.wait_for_selector("#view h1")
            pg.wait_for_timeout(200)
            self.assertEqual(pg.locator("#generate, #generate-draft").count(), 0, route)
        pg.goto(self.base + "/app/#/word/lantern")
        pg.wait_for_selector('[data-state="not-published"]')
        self.assertNotIn("AI-generated draft below", pg.inner_text("#view"))
        # Offline public reading.
        self.wait_controlled(pg)
        pg.wait_for_function("caches.open('vss-app-data-v1').then(c=>c.match('/research.json')).then(Boolean)")
        ctx.set_offline(True)
        pg.reload()
        self.open_app(pg, "#/word/veil")
        self.assertEqual(pg.inner_text("#view h1"), "#veil")
        ctx.set_offline(False)
        self.assertEqual(api_requests, [])

    def test_editorial_mode_indicator_and_generation(self):
        _, pg = self.page()
        self.open_app(pg)
        self.assertIn("Editorial mode", pg.inner_text("#app-mode"))  # localhost defaults to editorial
        self.generate(pg, "ripple")
        OVERRIDES.set("/app/config.json", json.dumps({"mode": "public"}))
        pg.reload()
        pg.wait_for_selector("#view h1")
        self.assertEqual(pg.locator("#editorial").count(), 0)  # drafts stay readable; editorial tools hidden

    def test_beyond_words_in_app_and_site_keep_the_daily_word(self):
        self.with_beyond()
        _, pg = self.page()
        self.open_app(pg)
        self.assertEqual(pg.inner_text("#view h1"), "#" + LATEST)  # 2099 Beyond words never replace Today
        pg.wait_for_selector("#today-beyond")
        self.assertEqual(pg.eval_on_selector_all("#today-beyond h3", "e=>e.map(x=>x.textContent)"), ["#imagination", "#resonance", "#geometry"])
        pg.goto(self.base + "/app/#/library")
        pg.wait_for_selector("#library-collection")
        pg.select_option("#library-collection", "beyond")
        pg.select_option("#library-subject", "Mathematics")
        self.assertEqual(pg.eval_on_selector_all("#library-list h3", "e=>e.map(x=>x.textContent)"), ["#resonance", "#geometry"])
        pg.select_option("#library-subject", "")
        pg.select_option("#library-order", "alphabetical")
        self.assertEqual(pg.eval_on_selector_all("#library-list h3", "e=>e.map(x=>x.textContent)"), ["#geometry", "#imagination", "#resonance"])
        pg.fill("#library-query", "natural frequency")
        self.assertEqual(pg.eval_on_selector_all("#library-list h3", "e=>e.map(x=>x.textContent)"), ["#resonance"])
        pg.goto(self.base + "/app/#/word/resonance")
        pg.wait_for_function("document.querySelector('#view h1').textContent === '#resonance'")
        self.assertEqual(pg.eval_on_selector_all("#view > .badges [data-badge]", "e=>e.map(x=>x.textContent)"), ["Published research", "Beyond #vss365", "Physics", "Mathematics"])
        pg.goto(self.base + "/app/#/explore")
        pg.fill("#search", "beyond #vss365")
        self.assertGreaterEqual(pg.locator("#view .cards h3").count(), 3)
        # Website: daily word unchanged, Beyond filter, library section, word page.
        pg.goto(self.base + "/")
        pg.wait_for_function(f"document.querySelector('#daily-word').textContent === '#{LATEST}'")
        pg.select_option("#subject", "Beyond #vss365")
        self.assertEqual(pg.locator("#research-cards .tile").count(), 3)
        pg.goto(self.base + "/library/")
        pg.wait_for_selector("#beyond-records .tile")
        self.assertEqual(pg.locator("#beyond-records .tile").count(), 3)
        self.assertFalse(pg.is_hidden("#beyond-section"))
        pg.goto(self.base + "/research/resonance/")
        pg.wait_for_function("document.querySelector('#word-record').textContent.includes('Beyond #vss365 · Physics, Mathematics · 2099-01-01')")

    def test_personal_collections_persist(self):
        _, pg = self.page()
        self.open_app(pg, "#/saved")
        pg.click("text=Create")
        self.assertIn("Enter a collection name", pg.inner_text("#my-collections"))
        pg.fill("#new-collection", "Light and sound")
        pg.click("text=Create")
        pg.wait_for_selector('[data-list="collections"] h3')
        pg.goto(self.base + "/app/#/word/veil")
        pg.wait_for_function("document.querySelector('#view h1').textContent === '#veil'")
        pg.click('button[aria-label="Add #veil to a personal collection"]')
        pg.click(".add-collection-panel button[type=submit]")
        pg.wait_for_function("document.querySelector('#status').textContent.includes('Added #veil')")
        draft = self.generate(pg, "ripple")
        pg.click('button[aria-label="Add #ripple to a personal collection"]')
        pg.click(".add-collection-panel button[type=submit]")
        pg.wait_for_function("document.querySelector('#status').textContent.includes('Added #ripple')")
        pg.reload()
        self.open_app(pg, "#/saved")
        pg.click('[data-list="collections"] h3 a')
        pg.wait_for_selector('[data-list="collection-items"]')
        self.assertEqual(pg.eval_on_selector_all('[data-list="collection-items"] h3', "e=>e.map(x=>x.textContent)"), ["#veil", "#ripple"])
        pg.click("text=Rename")
        pg.fill("#collection-name", "Waves")
        pg.click("text=Save name")
        pg.wait_for_function("document.querySelector('#view h1').textContent === 'Waves'")
        pg.click('button[aria-label="Remove #veil from Waves"]')
        pg.wait_for_function("document.querySelectorAll('[data-list=\"collection-items\"] h3').length === 1")
        pg.click("text=Delete collection")
        pg.click("text=Confirm delete")
        pg.wait_for_url("**/#/saved")
        pg.wait_for_selector("#my-collections p")
        self.assertEqual(pg.locator('[data-list="collections"]').count(), 0)
        self.assertEqual(self.draft_count(pg), 1)  # deleting a collection keeps its research

    def test_personal_export_and_import_between_devices(self):
        _, a = self.page()
        self.open_app(a, "#/word/veil")
        a.click("#view .save")
        draft = self.generate(a, "lantern")
        a.click('button[aria-label^="Save the #lantern draft"]')
        a.click('button[aria-label="Add #lantern to a personal collection"]')
        a.fill(".add-collection-panel input", "Light")
        a.click(".add-collection-panel button[type=submit]")
        a.wait_for_function("document.querySelector('#status').textContent.includes('Added #lantern')")
        a.goto(self.base + "/app/#/saved")
        a.wait_for_selector("#personal-data")
        with a.expect_download() as dl:
            a.click("text=Export personal research")
        path = dl.value.path()
        exported = json.loads(pathlib.Path(path).read_text())
        self.assertEqual((exported["format"], len(exported["savedWords"]), len(exported["drafts"]), len(exported["collections"])), ("vss365.personal/1", 1, 1, 1))
        _, b = self.page()  # a second device: separate browser profile
        self.open_app(b, "#/saved")
        b.set_input_files("#import-file", path)
        b.wait_for_function("document.querySelector('#import-result').textContent.includes('Imported 1 saved words, 1 drafts and 1 collections')")
        b.wait_for_selector('[data-list="collections"] h3')
        self.assertEqual(b.inner_text('[data-list="collections"] h3'), "Light")
        b.goto(self.base + f"/app/#/draft/{draft}")
        b.wait_for_selector('[data-model="inverse-square"]')
        bad = pathlib.Path(tempfile.mkdtemp(dir=STATE.name)) / "bad.json"
        bad.write_text('{"format":"something-else"}')
        b.goto(self.base + "/app/#/saved")
        b.wait_for_selector("#import-file")
        b.set_input_files("#import-file", str(bad))
        b.wait_for_function("document.querySelector('#import-result').textContent.includes('not a vss365 personal research export')")

    def test_indexeddb_upgrade_keeps_app_002_drafts(self):
        _, pg = self.page()
        doc = json.loads((ROOT / "app/examples/word-exploration.generated-ripple.json").read_text())
        pg.goto(self.base + "/about/")
        pg.evaluate("""doc => new Promise((resolve, reject) => {
            const open = indexedDB.open('vss-app', 1);
            open.onupgradeneeded = () => open.result.createObjectStore('drafts', { keyPath: 'id' }).createIndex('word', 'word');
            open.onsuccess = () => { const db = open.result; const t = db.transaction('drafts', 'readwrite');
              t.objectStore('drafts').put({ id: 'legacy1', word: 'ripple', createdAt: '2026-12-09T12:00:00Z', saved: true, savedAt: '2026-12-09T12:00:00Z', document: doc });
              t.oncomplete = () => { db.close(); resolve(); }; t.onerror = () => reject(t.error); };
            open.onerror = () => reject(open.error); })""", doc)
        self.open_app(pg, "#/saved")
        pg.wait_for_selector('[data-list="drafts"] h3')
        self.assertEqual(pg.inner_text('[data-list="drafts"] h3'), "#ripple")
        pg.fill("#new-collection", "Upgraded")
        pg.click("text=Create")
        pg.wait_for_selector('[data-list="collections"] h3')
        self.assertEqual(pg.evaluate("new Promise(r=>{const o=indexedDB.open('vss-app');o.onsuccess=()=>{r([o.result.version,[...o.result.objectStoreNames]]);o.result.close()}})"), [2, ["collections", "drafts"]])

    def test_sharing_published_research(self):
        _, pg = self.page()
        pg.add_init_script("window.__shared=[];navigator.share=async d=>{window.__shared.push(d)}")
        self.open_app(pg, "#/word/veil")
        pg.click('button[aria-label="Share #veil"]')
        self.assertEqual(pg.evaluate("window.__shared[0].url"), "https://vss365.now/research/veil/")
        _, pg2 = self.page()
        pg2.add_init_script("delete Navigator.prototype.share;window.__copied=[];Object.defineProperty(navigator,'clipboard',{value:{writeText:async t=>{window.__copied.push(t)}}})")
        self.open_app(pg2, "#/word/veil")
        pg2.click('button[aria-label="Share #veil"]')
        pg2.wait_for_function("document.querySelector('#status').textContent.includes('Link copied')")
        self.assertEqual(pg2.evaluate("window.__copied"), ["https://vss365.now/research/veil/"])
        _, pg3 = self.page()
        pg3.add_init_script("delete Navigator.prototype.share;Object.defineProperty(navigator,'clipboard',{value:{writeText:async()=>{throw new Error('denied')}}})")
        self.open_app(pg3, "#/word/veil")
        pg3.click('button[aria-label="Share #veil"]')
        pg3.wait_for_selector('[data-state="share-link"] input')
        self.assertEqual(pg3.input_value('[data-state="share-link"] input'), "https://vss365.now/research/veil/")
        self.generate(pg3, "ripple")
        self.assertEqual(pg3.locator('button[aria-label^="Share"]').count(), 0)  # drafts have no public URL

    def test_editorial_publishing_workflow(self):
        _, pg = self.page()
        self.open_app(pg)
        self.generate(pg, "testosterone")
        pg.wait_for_selector('[data-model="molecular-composition"]')
        pg.click("#editorial summary")
        pg.click("text=Preview published research")
        self.assertIn("approved", pg.inner_text('[data-state="not-ready"]'))
        pg.click("text=Approve this document")
        self.assertIn("Enter the reviewer name", pg.inner_text("#editorial"))
        for box in pg.locator("#editorial .ed-step:nth-of-type(3) input[type=checkbox]").all():
            box.check()
        pg.fill('#editorial input[autocomplete="name"]', "thinkthoughts")
        pg.click("text=Approve this document")
        pg.wait_for_function("document.querySelector('#view').textContent.includes('Approved by thinkthoughts')")
        self.assertIn("Editorially reviewed", pg.inner_text("#view > .badges"))
        if not pg.evaluate("document.getElementById('editorial').open"):
            pg.click("#editorial summary")
        pg.fill('#editorial input[type=date]', "2026-12-11")
        pg.check('#editorial .ed-subjects input[value="Chemistry"]')
        pg.check('#editorial .ed-subjects input[value="Biology"]')
        pg.click("text=Preview published research")
        pg.wait_for_selector(".ed-preview-frame")
        frame = pg.inner_text(".ed-preview-frame")
        self.assertIn("Preview — not published · Beyond #vss365 · /research/testosterone/", frame)
        self.assertIn("Beyond #vss365", frame)
        self.assertEqual(pg.locator(".ed-preview-frame .draft-actions").count(), 0)
        pg.wait_for_selector('.ed-preview-frame [data-model="molecular-composition"]')
        cmd = pg.inner_text("#ed-command")
        self.assertIn("--collection beyond --date 2026-12-11 --subjects 'Chemistry,Biology'", cmd)
        with pg.expect_download() as d1:
            pg.click("text=Download approved-testosterone.json")
        with pg.expect_download() as d2:
            pg.click("text=Download record-testosterone.json")
        approved = json.loads(pathlib.Path(d1.value.path()).read_text())
        record = json.loads(pathlib.Path(d2.value.path()).read_text())
        sys.path.insert(0, str(ROOT / "scripts"))
        from contract_to_record import convert
        self.assertEqual(convert(approved, date="2026-12-11", collection="beyond", subjects=["Chemistry", "Biology"]), record)  # browser preview = repository workflow
        pg.select_option("#editorial select", "daily")
        pg.click("text=Preview published research")
        self.assertIn("zodiac", pg.inner_text('[data-state="not-ready"]'))

    def test_new_views_layout_and_accessibility(self):
        self.with_beyond()
        _, pg = self.page(320, 640)
        self.open_app(pg, "#/saved")
        pg.fill("#new-collection", "Waves")
        pg.click("text=Create")
        pg.wait_for_selector('[data-list="collections"] h3 a')
        coll = pg.get_attribute('[data-list="collections"] h3 a', "href")
        draft = self.generate(pg, "testosterone")
        pg.click("#editorial summary")
        routes = [f"#/draft/{draft}", "#/saved", coll, "#/library", "#/word/resonance", "#/today"]
        axe = pathlib.Path(AXE).read_text() if os.path.exists(AXE) else None
        for theme in ["light", "dark"]:
            pg.evaluate(f"localStorage.setItem('vss-theme','{theme}')")
            for route in routes:
                pg.goto(self.base + "/app/" + route)
                pg.reload()
                pg.wait_for_selector("#view h1")
                if route.startswith("#/draft"):
                    pg.click("#editorial summary")
                    pg.click('button[aria-label="Add #testosterone to a personal collection"]')
                pg.wait_for_timeout(400)
                self.assertLessEqual(pg.evaluate("document.documentElement.scrollWidth - window.innerWidth"), 0, f"{theme} {route}")
                if axe:
                    pg.add_script_tag(content=axe)
                    result = pg.evaluate("axe.run(document,{resultTypes:['violations']}).then(r=>r.violations.map(v=>({id:v.id,impact:v.impact,t:v.nodes[0].target})))")
                    self.assertEqual([v for v in result if v["impact"] in ("serious", "critical")], [], f"{theme} {route}")


if __name__ == "__main__":
    unittest.main()
