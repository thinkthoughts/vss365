"""Static checks for the /app/ PWA (RLT-VSS-APP-001). Standard library plus optional jsonschema."""
import json, pathlib, re, unittest

ROOT = pathlib.Path(__file__).resolve().parents[1]
APP = ROOT / "app"


class Manifest(unittest.TestCase):
    def test_manifest_scope_and_icons(self):
        m = json.loads((APP / "manifest.webmanifest").read_text())
        self.assertEqual(m["scope"], "/app/")
        self.assertTrue(m["start_url"].startswith("/app/"))
        self.assertEqual(m["display"], "standalone")
        self.assertEqual(m["theme_color"], "#7131b6")
        sizes = {i["sizes"] for i in m["icons"]}
        self.assertTrue({"192x192", "512x512"} <= sizes)
        self.assertTrue(any(i.get("purpose") == "maskable" for i in m["icons"]))
        for i in m["icons"]:
            self.assertTrue((ROOT / i["src"].lstrip("/")).is_file(), i["src"])
        try:
            from PIL import Image
        except ImportError:
            return
        for i in m["icons"]:
            if i["type"] == "image/png":
                w, h = Image.open(ROOT / i["src"].lstrip("/")).size
                self.assertEqual(f"{w}x{h}", i["sizes"])


class ServiceWorker(unittest.TestCase):
    sw = (APP / "sw.js").read_text()

    def shell(self):
        block = re.search(r"const SHELL = \[(.*?)\];", self.sw, re.S).group(1)
        return re.findall(r"'([^']+)'", block)

    def test_shell_files_exist(self):
        for path in self.shell():
            target = ROOT / path.lstrip("/")
            if path.endswith("/"):
                target = target / "index.html"
            self.assertTrue(target.is_file(), path)

    def test_every_runtime_module_and_spec_is_precached(self):
        shell = set(self.shell())
        # Follow static imports from app.js: everything the running app loads.
        runtime, todo = set(), [APP / "app.js"]
        while todo:
            p = todo.pop()
            if p in runtime:
                continue
            runtime.add(p)
            for spec in re.findall(r"""^import .*? from '(\.[^']+)';""", p.read_text(), re.M):
                todo.append((p.parent / spec).resolve())
        runtime |= set((APP / "models/specs").glob("*.json")) | {APP / "app.css", APP / "manifest.webmanifest"}
        self.assertIn(APP / "models/render.js", runtime)
        self.assertNotIn(APP / "lib/contract.js", runtime)
        for p in sorted(runtime):
            self.assertIn("/" + str(p.relative_to(ROOT)), shell, f"{p} missing from SHELL (offline would break)")

    def test_registration_is_scoped_to_app(self):
        app_js = (APP / "app.js").read_text()
        self.assertIn("register('/app/sw.js', { scope: '/app/' })", app_js)
        # The worker only answers same-origin /app/, /research.json and the shared stylesheet.
        self.assertIn("url.origin !== self.location.origin", self.sw)
        self.assertIn("url.pathname.startsWith('/app/')", self.sw)
        for p in ROOT.rglob("*.js"):
            if p.is_relative_to(APP) or ".git" in p.parts:
                continue
            self.assertNotIn("serviceWorker", p.read_text(), f"{p} registers a worker outside /app/")

    def test_versioned_caches_are_cleaned(self):
        self.assertRegex(self.sw, r"const VERSION = 'app-\d{3}-v\d+';")
        self.assertIn("caches.delete(key)", self.sw)


class SingleSource(unittest.TestCase):
    def test_app_holds_no_second_research_collection(self):
        ids = {r["id"] for r in json.loads((ROOT / "research.json").read_text())}
        for p in APP.rglob("*.json"):
            if "examples" in p.parts:
                continue  # contract examples reference records by id; they are not a collection the app reads
            text = p.read_text()
            data = json.loads(text)
            self.assertFalse(isinstance(data, list) and any(isinstance(x, dict) and x.get("subject") == "Language" for x in data), p)
        app_js = "".join(p.read_text() for p in APP.rglob("*.js"))
        self.assertIn("'/research.json'", (APP / "lib/records.js").read_text())
        self.assertNotRegex(app_js, r"RLT-VSS-L-\d{4}", "record ids must come from research.json")

    def test_rendering_avoids_html_injection_sinks(self):
        for p in APP.rglob("*.js"):
            text = p.read_text()
            for sink in ("innerHTML", "outerHTML", "insertAdjacentHTML", "document.write", "eval(", "new Function"):
                self.assertNotIn(sink, text, f"{p.name} uses {sink}")


class Contract(unittest.TestCase):
    def test_examples_validate_against_json_schema(self):
        try:
            import jsonschema
        except ImportError:
            self.skipTest("jsonschema not installed; JS validator covers this in tests/app/contract.test.mjs")
        schema = json.loads((APP / "schemas/word-exploration.v1.schema.json").read_text())
        jsonschema.Draft202012Validator.check_schema(schema)
        v = jsonschema.Draft202012Validator(schema, format_checker=jsonschema.FormatChecker())
        for p in (APP / "examples").glob("word-exploration.*.json"):
            errors = list(v.iter_errors(json.loads(p.read_text())))
            self.assertEqual(errors, [], p.name)
        bad = json.loads((APP / "examples/word-exploration.veil.json").read_text())
        bad["mathematics"][0]["model"]["render"] = "function(){}"
        self.assertTrue(list(v.iter_errors(bad)))
        bad = json.loads((APP / "examples/word-exploration.veil.json").read_text())
        bad["observations"] = [{"text": "x", "claimKind": "physical-record", "evidence": []}]
        self.assertTrue(list(v.iter_errors(bad)))

    def test_model_specs_are_strict_json(self):
        for p in (APP / "models/specs").glob("*.json"):
            json.loads(p.read_text())


if __name__ == "__main__":
    unittest.main()
