"""Word-generation API tests (standard library only; no network, no paid calls).

Run from the repository root:  python3 -m unittest discover -s tests/api -v
"""
import copy, io, json, logging, pathlib, sys, tempfile, threading, time, unittest

ROOT = pathlib.Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "api"))

from vss_api import app as app_mod  # noqa: E402
from vss_api.config import Config  # noqa: E402
from vss_api.contract import Registry, load_schema, validate  # noqa: E402
from vss_api.providers import (AnthropicProvider, MockProvider, OpenAIProvider, ProviderError,  # noqa: E402
                               ProviderInvalidOutput, ProviderTimeout, Result)

SECRET = "FAKE-PROVIDER-SECRET-should-never-appear"
CODE = "reader-code-123"
REPRESENTATIVE = {"ripple": "oscillation", "decay": "exponential-change", "bloom": "exponential-change", "mirror": "reflection",
                  "slope": "linear-relationship", "orbit": "rotation", "chance": "normal-distribution", "lantern": "inverse-square",
                  "recipe": "ratio-scaling", "glimmer": "signal-detection"}
NO_MATH = ["kindness", "hope", "chair", "whisper"]


class Clock:
    def __init__(self, t=1_765_300_000.0):
        self.t = t

    def __call__(self):
        return self.t


class CountingProvider:
    """Wraps the mock provider and counts calls; optional delay."""
    def __init__(self, delay=0.0, raw=None):
        self.calls, self.delay, self.raw, self.lock = 0, delay, raw, threading.Lock()

    def generate(self, word, language, ctx):
        with self.lock:
            self.calls += 1
        if self.delay:
            time.sleep(self.delay)
        if self.raw is not None:
            return Result(copy.deepcopy(self.raw), "fake:model", 1000)
        return MockProvider().generate(word, language, ctx)


class Base(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.clock = Clock()

    def make(self, provider=None, **overrides):
        settings = dict(mode="mock", state_dir=pathlib.Path(self.tmp.name), rate_per_minute=1000, client_daily_limit=1000,
                        daily_request_budget=1000, provider_timeout=2.0, pubchem_lookup=False)
        lookup = overrides.pop("lookup", None)
        settings.update(overrides)
        self.api = app_mod.Api(Config(**settings), provider=provider, clock=self.clock, lookup=lookup)
        return self.api

    def call(self, method="POST", path="/api/generate", body=None, auth=None, ip="203.0.113.5", ctype="application/json", raw=None):
        data = raw if raw is not None else (json.dumps(body).encode() if body is not None else b"")
        env = {"REQUEST_METHOD": method, "PATH_INFO": path, "CONTENT_TYPE": ctype, "CONTENT_LENGTH": str(len(data)),
               "wsgi.input": io.BytesIO(data), "REMOTE_ADDR": "127.0.0.1", "HTTP_X_REAL_IP": ip}
        if auth:
            env["HTTP_AUTHORIZATION"] = "Bearer " + auth
        captured = {}
        out = b"".join(self.api(env, lambda s, h: captured.update(status=int(s.split()[0]), headers=dict(h))))
        return captured["status"], json.loads(out), captured["headers"]

    def gen(self, word, **kw):
        return self.call(body={"word": word}, **kw)


class Modes(Base):
    def test_disabled_by_default(self):
        self.api = app_mod.Api(Config(state_dir=pathlib.Path(self.tmp.name), pubchem_lookup=False))
        s, b, _ = self.call("GET", "/api/health")
        self.assertEqual((s, b["generation"], b["provider"]), (200, "disabled", None))
        s, b, _ = self.gen("ripple")
        self.assertEqual((s, b["error"]["code"]), (503, "generation_disabled"))

    def test_live_provider_requires_credentials_model_and_access_control(self):
        base = dict(mode="openai", state_dir=pathlib.Path(self.tmp.name), pubchem_lookup=False)
        for cfg, reason in [(dict(), "missing_credentials"), (dict(api_key=SECRET), "missing_model"),
                            (dict(api_key=SECRET, model="m"), "access_control_required")]:
            c = Config(**base, **cfg)
            self.assertEqual(c.readiness(), (False, reason))
            self.api = app_mod.Api(c, provider=CountingProvider())
            s, b, _ = self.gen("ripple", auth=CODE)
            self.assertEqual((s, b["error"]["code"]), (503, "generation_unavailable"))
            self.assertEqual(self.call("GET", "/api/health")[1]["generation"], "unavailable")
        c = Config(**base, api_key=SECRET, model="m", access_codes=(CODE,))
        self.assertEqual(c.readiness(), (True, "ready"))
        self.assertTrue(c.access_required)

    def test_config_from_env(self):
        codes = pathlib.Path(self.tmp.name, "codes.txt")
        codes.write_text("# comment\nalpha\n\nbeta\n")
        c = Config.from_env({"VSS_GENERATION": "OpenAI", "OPENAI_API_KEY": SECRET, "VSS_MODEL": "gpt-x", "VSS_ACCESS_CODES": "gamma",
                             "VSS_ACCESS_CODES_FILE": str(codes), "VSS_RATE_PER_MINUTE": "nonsense", "VSS_DAILY_REQUEST_BUDGET": "7"})
        self.assertEqual((c.mode, c.model, c.access_codes, c.rate_per_minute, c.daily_request_budget), ("openai", "gpt-x", ("gamma", "alpha", "beta"), 3, 7))
        self.assertEqual(c.base_url, "https://api.openai.com/v1")
        self.assertNotIn(SECRET, repr(c))
        self.assertNotIn("gamma", repr(c))
        self.assertEqual(Config.from_env({}).mode, "disabled")


class Access(Base):
    def test_access_codes(self):
        self.make(provider=CountingProvider(), mode="openai", api_key=SECRET, model="m", access_codes=(CODE,))
        self.assertTrue(self.call("GET", "/api/health")[1]["accessRequired"])
        self.assertEqual(self.gen("ripple")[1]["error"]["code"], "access_required")
        s, b, _ = self.gen("ripple", auth="wrong")
        self.assertEqual((s, b["error"]["code"]), (401, "access_denied"))
        s, b, _ = self.gen("ripple", auth=CODE)
        self.assertEqual(s, 200)
        self.assertEqual(self.api.provider.calls, 1)

    def test_mock_mode_can_require_codes_too(self):
        self.make(access_codes=(CODE,))
        self.assertEqual(self.gen("ripple")[0], 401)
        self.assertEqual(self.gen("ripple", auth=CODE)[0], 200)


class Validation(Base):
    def test_input_validation(self):
        self.make()
        for word in ["", "   ", "1abc", "two words", "<script>", "a" * 41, None, 5, ["x"], "naïve"]:
            s, b, _ = self.call(body={"word": word})
            self.assertEqual((s, b["error"]["code"]), (400, "invalid_word"), word)
        self.assertEqual(self.call(body={"word": "#Ripple "})[0], 200)  # normalised
        self.assertEqual(self.call(body={"word": "ripple", "language": "fr"})[1]["error"]["code"], "unsupported_language")
        self.assertEqual(self.call(raw=b"[1,2]")[1]["error"]["code"], "invalid_request")
        self.assertEqual(self.call(raw=b"{nope")[1]["error"]["code"], "invalid_request")
        self.assertEqual(self.call(body={"word": "x"}, ctype="text/plain")[0], 415)
        self.assertEqual(self.call(raw=b'{"word":"' + b"a" * 5000 + b'"}')[0], 413)
        s, _, h = self.call("GET", "/api/generate")
        self.assertEqual((s, h.get("Allow")), (405, "POST"))
        self.assertEqual(self.call("GET", "/api/secrets")[0], 404)

    def test_response_headers(self):
        self.make()
        _, _, h = self.gen("ripple")
        self.assertEqual(h["Cache-Control"], "no-store")
        self.assertEqual(h["X-Content-Type-Options"], "nosniff")


class Generation(Base):
    def setUp(self):
        super().setUp()
        self.schema = load_schema(ROOT)
        self.registry = Registry(ROOT)

    def test_representative_words_get_matching_models(self):
        self.make()
        for word, model in REPRESENTATIVE.items():
            s, b, _ = self.gen(word)
            self.assertEqual(s, 200, word)
            d = b["document"]
            self.assertEqual(validate(d, self.schema, self.registry), [], word)
            self.assertEqual(d["mathematics"][0]["model"]["id"], model, word)
            self.assertEqual(d["mathematics"][0]["claimKind"], "written-expression")
            self.assertEqual(d["mathematics"][0]["verification"], {"status": "unverified", "evidence": []})
            self.assertTrue(d["measurements"], word)

    def test_words_without_meaningful_mathematics(self):
        self.make()
        for word in NO_MATH:
            d = self.gen(word)[1]["document"]
            self.assertEqual(d["mathematics"], [], word)
            self.assertTrue(d["mathematicsNote"])
            self.assertEqual(validate(d, self.schema, self.registry), [])

    def test_draft_is_unpublished_unreviewed_and_honest(self):
        self.make()
        d = self.gen("ripple")[1]["document"]
        self.assertEqual(d["publication"], {"state": "unpublished", "recordId": None, "url": None})
        self.assertEqual(d["review"]["status"], "draft")
        self.assertEqual(d["generation"]["method"], "ai-generated")
        self.assertEqual(d["observations"], [])
        urls = [r["url"] for r in d["etymology"]["references"]]
        self.assertNotIn("https://example.com/made-up", urls)
        self.assertTrue(all(r["reviewStatus"] == "suggested" for r in d["etymology"]["references"]))
        self.assertTrue(any("allow-list" in l for l in d["generationNotes"]))
        self.assertTrue(any("physical records require" in l for l in d["generationNotes"]))

    def test_unsupported_model_is_omitted_with_a_note(self):
        self.make()
        d = self.gen("mock-unsupported")[1]["document"]
        self.assertIsNone(d["mathematics"][0]["model"])
        self.assertTrue(any("mind-reader" in l for l in d["generationNotes"]))

    def test_invalid_model_parameters_fall_back_to_defaults(self):
        raw = MockProvider().generate("ripple", "en", {}).raw
        raw["mathematics"][0]["model"]["parameters"] = {"frequency": 999, "amplitude": "big", "t": 0.2, "evil": 1}
        raw["mathematics"][0]["model"]["version"] = "9.9.9"
        self.make(provider=CountingProvider(raw=raw))
        m = self.gen("ripple")[1]["document"]["mathematics"][0]["model"]
        self.assertEqual(m, {"id": "oscillation", "version": "1.0.0", "parameters": {"t": 0.2}})

    def test_hostile_provider_output_is_rebuilt_from_known_fields(self):
        raw = {"summary": "x" * 5000, "script": "<script>alert(1)</script>", "etymology": {"text": 42, "references": "nope"},
               "definitions": [{"text": "A meaning", "partOfSpeech": "spell", "references": [{"title": "t", "url": "javascript:alert(1)"}], "onload": "x"}],
               "mathematics": [{"title": "T", "tex": "x" * 3000, "description": "d"}, "garbage",
                               {"title": "Ok", "tex": "y=x", "description": "d", "verification": {"status": "formally-verified", "evidence": [{"kind": "formal-proof", "reference": "https://x"}]}}],
               "observations": [{"text": "measured 5 m", "claimKind": "physical-record", "evidence": [{"title": "t", "url": "https://x", "reviewStatus": "checked"}]}],
               "pronunciation": {"ipa": "/rɪpəl/", "status": "checked"}}
        self.make(provider=CountingProvider(raw=raw))
        s, b, _ = self.gen("ripple")
        self.assertEqual(s, 200)
        d = b["document"]
        self.assertNotIn("script", d)
        self.assertEqual(len(d["summary"]), 300)
        self.assertEqual([m["title"] for m in d["mathematics"]], ["Ok"])
        self.assertEqual(d["mathematics"][0]["verification"]["status"], "unverified")
        self.assertEqual(d["observations"], [])
        self.assertEqual(d["pronunciation"]["status"], "unverified")
        self.assertEqual(d["definitions"][0]["partOfSpeech"], "other")
        self.assertEqual(d["definitions"][0]["references"], [])
        self.assertTrue(d["etymology"]["references"])  # deterministic lookup links
        self.assertEqual(validate(d, load_schema(ROOT), Registry(ROOT)), [])

    def test_validation_failure_after_sanitizing_is_reported_not_returned(self):
        self.make()
        original = app_mod.build_draft

        def broken(*a, **k):
            d = original(*a, **k)
            d["mathematics"] = [{"title": "x"}]
            return d
        app_mod.build_draft = broken
        try:
            s, b, _ = self.gen("ripple")
        finally:
            app_mod.build_draft = original
        self.assertEqual((s, b["error"]["code"]), (502, "invalid_response"))
        self.assertNotIn("document", b)


class Failures(Base):
    def test_provider_failures_map_to_safe_errors(self):
        self.make()
        for word, status, code in [("mock-timeout", 504, "upstream_timeout"), ("mock-error", 502, "upstream_error"), ("mock-garbage", 502, "invalid_response")]:
            s, b, _ = self.gen(word)
            self.assertEqual((s, b["error"]["code"]), (status, code))
            self.assertEqual(set(b), {"error"})

    def test_slow_provider_hits_the_request_timeout(self):
        self.make(provider=CountingProvider(delay=1.5), provider_timeout=0.3)
        t = time.time()
        s, b, _ = self.gen("ripple")
        self.assertEqual((s, b["error"]["code"]), (504, "upstream_timeout"))
        self.assertLess(time.time() - t, 1.2)

    def test_unexpected_exception_is_generic(self):
        class Boom:
            def generate(self, *a):
                raise RuntimeError(SECRET)
        self.make(provider=Boom())
        with self.assertLogs("vss_api", level="ERROR"):
            s, b, _ = self.gen("ripple")
        self.assertEqual((s, b["error"]["code"]), (500, "internal_error"))
        self.assertNotIn(SECRET, json.dumps(b))

    def test_secrets_never_appear_in_responses_or_logs(self):
        self.make(provider=CountingProvider(), mode="openai", api_key=SECRET, model="m", access_codes=(CODE,))
        with self.assertLogs("vss_api", level="INFO") as logs:
            bodies = [self.gen("ripple", auth=CODE), self.gen("ripple", auth="bad"), self.gen("mock-error", auth=CODE), self.call("GET", "/api/health")]
        text = json.dumps([b for _, b, _ in bodies]) + "\n".join(logs.output)
        for secret in (SECRET, CODE, "203.0.113.5"):
            self.assertNotIn(secret, text)


class Limits(Base):
    def test_rate_limit_per_client(self):
        self.make(rate_per_minute=2)
        self.assertEqual(self.gen("ripple")[0], 200)
        self.assertEqual(self.gen("decay")[0], 200)
        s, b, h = self.gen("mirror")
        self.assertEqual((s, b["error"]["code"]), (429, "rate_limited"))
        self.assertTrue(1 <= int(h["Retry-After"]) <= 61)
        self.assertEqual(self.gen("mirror", ip="198.51.100.7")[0], 200)  # another client
        self.clock.t += 61
        self.assertEqual(self.gen("mirror")[0], 200)

    def test_client_daily_limit_and_global_budget(self):
        self.make(client_daily_limit=2, daily_request_budget=3)
        self.assertEqual(self.gen("ripple")[0], 200)
        self.assertEqual(self.gen("decay")[0], 200)
        s, b, h = self.gen("mirror")
        self.assertEqual((s, b["error"]["code"]), (429, "daily_limit"))
        self.assertIn("Retry-After", h)
        self.assertEqual(self.gen("mirror", ip="198.51.100.7")[0], 200)
        s, b, _ = self.gen("slope", ip="198.51.100.8")
        self.assertEqual((s, b["error"]["code"]), (429, "budget_exhausted"))
        self.assertEqual(self.gen("ripple", ip="198.51.100.9")[0], 200)  # cached drafts stay free
        self.clock.t += 86400
        self.assertEqual(self.gen("slope", ip="198.51.100.8")[0], 200)

    def test_token_budget(self):
        self.make(provider=CountingProvider(raw=MockProvider().generate("ripple", "en", {}).raw), daily_token_budget=1500)
        self.assertEqual(self.gen("ripple")[0], 200)  # 1000 tokens
        self.assertEqual(self.gen("decay")[0], 200)  # 2000 ≥ 1500 afterwards
        self.assertEqual(self.gen("mirror")[1]["error"]["code"], "budget_exhausted")

    def test_budget_survives_restart(self):
        self.make(daily_request_budget=1)
        self.assertEqual(self.gen("ripple")[0], 200)
        self.make(daily_request_budget=1)
        self.assertEqual(self.gen("decay")[1]["error"]["code"], "budget_exhausted")
        self.assertTrue(self.gen("ripple")[1]["cached"])  # cache persisted too

    def test_failed_calls_count_toward_budget(self):
        self.make(daily_request_budget=1)
        self.assertEqual(self.gen("mock-error")[0], 502)
        self.assertEqual(self.gen("ripple")[1]["error"]["code"], "budget_exhausted")


class Duplicates(Base):
    def test_repeat_requests_use_the_cache(self):
        p = CountingProvider()
        self.make(provider=p)
        a = self.gen("ripple")[1]
        b = self.gen("ripple")[1]
        self.assertEqual((a["cached"], b["cached"], p.calls), (False, True, 1))
        self.assertEqual(a["requestId"], b["requestId"])
        c = self.call(body={"word": "ripple", "fresh": True})[1]
        self.assertEqual((c["cached"], p.calls), (False, 2))
        self.assertNotEqual(c["requestId"], a["requestId"])
        self.clock.t += 721 * 3600
        self.assertFalse(self.gen("ripple")[1]["cached"])

    def test_concurrent_identical_requests_share_one_call(self):
        p = CountingProvider(delay=0.4)
        self.make(provider=p)
        results = []
        threads = [threading.Thread(target=lambda: results.append(self.gen("ripple"))) for _ in range(4)]
        for t in threads:
            t.start()
        for t in threads:
            t.join()
        self.assertEqual(p.calls, 1)
        self.assertTrue(all(s == 200 for s, _, _ in results))
        self.assertEqual(len({b["requestId"] for _, b, _ in results}), 1)
        self.assertEqual(sorted(b["cached"] for _, b, _ in results), [False, True, True, True])

    def test_failures_are_not_cached(self):
        self.make()
        self.assertEqual(self.gen("mock-error")[0], 502)
        self.assertEqual(self.gen("mock-error")[0], 502)


class Adapters(unittest.TestCase):
    cfg = Config(mode="openai", api_key=SECRET, model="gpt-test", base_url="https://api.example.test/v1", provider_timeout=9, max_output_tokens=777)
    ctx = {"models": [{"id": "oscillation"}], "domains": ("etymonline.com",)}

    def transport(self, status, payload):
        calls = []

        def t(url, headers, body, timeout):
            calls.append((url, headers, json.loads(body), timeout))
            if isinstance(payload, Exception):
                raise payload
            return status, payload if isinstance(payload, bytes) else json.dumps(payload).encode()
        return t, calls

    def test_openai_request_and_response(self):
        t, calls = self.transport(200, {"choices": [{"message": {"content": '{"summary": "s"}'}}], "usage": {"total_tokens": 321}})
        r = OpenAIProvider(self.cfg, transport=t).generate("ripple", "en", self.ctx)
        self.assertEqual((r.raw, r.tokens, r.generator), ({"summary": "s"}, 321, "openai:gpt-test"))
        url, headers, body, timeout = calls[0]
        self.assertEqual(url, "https://api.example.test/v1/chat/completions")
        self.assertEqual(headers["Authorization"], "Bearer " + SECRET)
        self.assertEqual((body["model"], body["response_format"], body["max_completion_tokens"], timeout), ("gpt-test", {"type": "json_object"}, 777, 9))
        self.assertIn("oscillation", body["messages"][0]["content"])
        self.assertIn("Word: ripple", body["messages"][1]["content"])

    def test_anthropic_request_and_fenced_json(self):
        cfg = Config(mode="anthropic", api_key=SECRET, model="claude-test", base_url="https://api.anthropic.test")
        t, calls = self.transport(200, {"content": [{"type": "text", "text": '```json\n{"summary": "s"}\n```'}], "usage": {"input_tokens": 10, "output_tokens": 5}})
        r = AnthropicProvider(cfg, transport=t).generate("ripple", "en", self.ctx)
        self.assertEqual((r.raw, r.tokens), ({"summary": "s"}, 15))
        self.assertEqual(calls[0][0], "https://api.anthropic.test/v1/messages")
        self.assertEqual(calls[0][1]["x-api-key"], SECRET)

    def test_adapter_errors(self):
        for provider in (OpenAIProvider, AnthropicProvider):
            for status, payload, exc in [(500, b"", ProviderError), (429, b"", ProviderError), (200, b"not json", ProviderInvalidOutput),
                                         (200, {"choices": [], "content": "x"}, ProviderInvalidOutput), (0, ProviderTimeout(), ProviderTimeout)]:
                t, _ = self.transport(status, payload)
                with self.assertRaises(exc):
                    provider(self.cfg, transport=t).generate("ripple", "en", self.ctx)
        t, _ = self.transport(200, {"choices": [{"message": {"content": "[1, 2]"}}]})
        with self.assertRaises(ProviderInvalidOutput):
            OpenAIProvider(self.cfg, transport=t).generate("ripple", "en", self.ctx)
        try:
            t, _ = self.transport(503, b"")
            OpenAIProvider(self.cfg, transport=t).generate("ripple", "en", self.ctx)
        except ProviderError as e:
            self.assertNotIn(SECRET, str(e))


class ContractParity(unittest.TestCase):
    def test_python_validator_accepts_examples_and_rejects_violations(self):
        schema, registry = load_schema(ROOT), Registry(ROOT)
        for p in (ROOT / "app/examples").glob("word-exploration.*.json"):
            self.assertEqual(validate(json.loads(p.read_text()), schema, registry), [], p.name)
        veil = json.loads((ROOT / "app/examples/word-exploration.veil.json").read_text())
        cases = [lambda d: d["mathematics"][0]["verification"].update(status="formally-verified"),
                 lambda d: d.update(script="x"),
                 lambda d: d["mathematics"][0]["model"].update(id="mind-reader"),
                 lambda d: d["mathematics"][0]["model"]["parameters"].update(tau=50),
                 lambda d: d.update(observations=[{"text": "x", "claimKind": "physical-record", "evidence": []}]),
                 lambda d: d["publication"].update(state="unpublished"),
                 lambda d: d["generation"].update(method="ai-generated")]
        for fn in cases:
            d = copy.deepcopy(veil)
            fn(d)
            self.assertTrue(validate(d, schema, registry))


# ---------- RLT-VSS-APP-003: chemistry, lookups, references ----------
from vss_api.chemistry import Elements, molar_mass, parse_formula  # noqa: E402
from vss_api.lookup import FOUND, INVALID, NOT_FOUND, UNAVAILABLE, PubChem, pubchem_url  # noqa: E402
from vss_api.state import Store  # noqa: E402

PUBCHEM = {"testosterone": (6013, "C19H28O2", "288.4"), "water": (962, "H2O", "18.015"), "caffeine": (2519, "C8H10N4O2", "194.19"),
           "glucose": (5793, "C6H12O6", "180.16"), "testosterone hydrochloride": (1, "C19H28O2.ClH", "324.9")}


class FakePubChem:
    def __init__(self, fail=None):
        self.urls, self.fail = [], fail

    def __call__(self, url, timeout):
        self.urls.append(url)
        if self.fail:
            raise self.fail
        name = __import__("urllib.parse").parse.unquote(url.split("/name/")[1].split("/")[0])
        if name in PUBCHEM:
            cid, f, w = PUBCHEM[name]
            return 200, json.dumps({"PropertyTable": {"Properties": [{"CID": cid, "MolecularFormula": f, "MolecularWeight": w}]}}).encode()
        return 404, b""


class Chemistry(Base):
    def test_formula_parity_with_the_browser_fixture(self):
        els = Elements(ROOT)
        for c in json.loads((ROOT / "tests/fixtures/formulas.json").read_text()):
            r = parse_formula(c["input"], els)
            self.assertEqual(r["ok"], c["ok"], c["input"])
            if c["ok"]:
                self.assertEqual((r["formula"], r["total"]), (c["formula"], c["total"]))
                m, _ = molar_mass(r, els)
                if c["molarMass"] is None:
                    self.assertIsNone(m)
                else:
                    self.assertAlmostEqual(m, c["molarMass"], places=5)
            else:
                self.assertEqual(r["error"], c["error"])

    def test_testosterone_has_two_relationships_with_retrieved_formula_and_computed_molar_mass(self):
        fake = FakePubChem()
        self.make(lookup=PubChem(timeout=1, transport=fake))
        s, b, _ = self.gen("testosterone")
        self.assertEqual(s, 200)
        d = b["document"]
        self.assertEqual(validate(d, load_schema(ROOT), Registry(ROOT)), [])
        comp, conv = d["mathematics"]
        self.assertEqual(comp["model"]["inputs"], {"formula": "C19H28O2", "substance": "testosterone"})
        self.assertEqual((comp["relationshipType"], conv["relationshipType"]), ("composition", "unit-conversion"))
        self.assertTrue(comp["correspondence"])
        self.assertEqual(conv["model"]["parameters"]["molarMass"], 288.43)  # computed, replacing the generator's 300
        formula = [x for x in d["retrievedData"] if x["kind"] == "molecular-formula"][0]
        self.assertEqual((formula["value"], formula["reference"]["reviewStatus"], formula["reference"]["identifier"]), ("C19H28O2", "retrieved", "PubChem CID 6013"))
        self.assertEqual(formula["reference"]["url"], "https://pubchem.ncbi.nlm.nih.gov/compound/6013")
        self.assertTrue(any("computed from C19H28O2" in n for n in d["generationNotes"]))
        self.assertEqual(fake.urls, [pubchem_url("testosterone")])
        self.assertTrue(fake.urls[0].startswith("https://pubchem.ncbi.nlm.nih.gov/rest/pug/compound/name/testosterone/"))

    def test_other_composition_examples(self):
        self.make(lookup=PubChem(timeout=1, transport=FakePubChem()))
        for word, formula in [("water", "H2O"), ("caffeine", "C8H10N4O2"), ("glucose", "C6H12O6")]:
            d = self.gen(word)[1]["document"]
            self.assertEqual(d["mathematics"][0]["model"]["inputs"]["formula"], formula)
            self.assertEqual(d["retrievedData"][0]["value"], formula)

    def test_database_formula_overrides_a_mismatched_proposal(self):
        self.make(lookup=PubChem(timeout=1, transport=FakePubChem()))
        d = self.gen("mock-formula-mismatch")[1]["document"]
        self.assertEqual(d["mathematics"][0]["model"]["inputs"]["formula"], "C19H28O2")
        self.assertTrue(any("proposed C19H30O2" in n and "PubChem lists C19H28O2" in n for n in d["generationNotes"]))

    def test_lookup_unavailable_or_disabled_keeps_unverified_label(self):
        for lookup, phrase in [(PubChem(timeout=1, transport=FakePubChem(fail=ProviderTimeout())), "unavailable"),
                               (PubChem(timeout=1, transport=FakePubChem(fail=OSError("down"))), "unavailable"),
                               (None, "no database lookup")]:
            self.make(lookup=lookup)
            s, b, _ = self.gen("testosterone")
            self.assertEqual(s, 200)
            d = b["document"]
            self.assertEqual(d["retrievedData"], [])
            self.assertEqual(d["mathematics"][0]["model"]["inputs"]["formula"], "C19H28O2")
            self.assertTrue(any("remains unverified" in n and phrase in n for n in d["generationNotes"]), d["generationNotes"])
            self.assertEqual(d["mathematics"][1]["model"]["parameters"]["molarMass"], 288.43)  # still computed deterministically
            self.setUp()

    def test_pubchem_adapter_statuses_validation_and_cache(self):
        fake = FakePubChem()
        store = Store(pathlib.Path(self.tmp.name) / "s.sqlite3")
        pc = PubChem(store=store, timeout=1, transport=fake)
        self.assertEqual(pc.compound("Testosterone")[0], FOUND)
        self.assertEqual(pc.compound("testosterone")[1]["cid"], 6013)
        self.assertEqual(len(fake.urls), 1)  # second answer from cache
        self.assertEqual(pc.compound("unobtainium")[0], NOT_FOUND)
        for bad in ["", "../../etc/passwd", "x" * 81, "http://evil.test", "name?q=1", None, 5]:
            self.assertEqual(pc.compound(bad)[0], INVALID, bad)
        self.assertEqual(len(fake.urls), 2)
        self.assertEqual(PubChem(timeout=1, transport=lambda u, t: (503, b"")).compound("water")[0], UNAVAILABLE)
        self.assertEqual(PubChem(timeout=1, transport=lambda u, t: (200, b"{}")).compound("water")[0], UNAVAILABLE)
        self.assertIn("%20", pubchem_url("testosterone hydrochloride"))

    def test_database_formula_outside_supported_notation_omits_the_model(self):
        raw = MockProvider().generate("testosterone", "en", {}).raw
        raw["mathematics"][0]["model"]["inputs"]["substance"] = "testosterone hydrochloride"
        self.make(provider=CountingProvider(raw=raw), lookup=PubChem(timeout=1, transport=FakePubChem()))
        d = self.gen("testosterone")[1]["document"]
        self.assertIsNone(d["mathematics"][0]["model"])
        self.assertTrue(any("outside the supported formula subset" in n for n in d["generationNotes"]))

    def test_malformed_formula_from_generator_is_rejected(self):
        raw = MockProvider().generate("testosterone", "en", {}).raw
        raw["mathematics"][0]["model"]["inputs"]["formula"] = "(C19H28O2)n"
        self.make(provider=CountingProvider(raw=raw))
        d = self.gen("testosterone")[1]["document"]
        self.assertIsNone(d["mathematics"][0]["model"])
        self.assertTrue(any("was rejected" in n for n in d["generationNotes"]))

    def test_generator_cannot_supply_retrieved_data_or_checked_references(self):
        raw = MockProvider().generate("water", "en", {}).raw
        raw["retrievedData"] = [{"kind": "molecular-formula", "subject": "water", "value": "H3O", "reference": {"title": "t", "url": "https://pubchem.ncbi.nlm.nih.gov/compound/1", "reviewStatus": "retrieved"}}]
        raw["etymology"]["references"] = [
            {"title": "PubChem water", "url": "https://pubchem.ncbi.nlm.nih.gov/compound/962", "reviewStatus": "checked", "claim": "Formula of water"},
            {"title": "A paper", "doi": "10.1515/pac-2019-0603", "claim": "Atomic weights"},
            {"title": "A PubMed record", "pmid": "12345678"},
            {"title": "Bad DOI", "doi": "not-a-doi"},
            {"title": "Bad pubmed URL", "url": "https://pubmed.ncbi.nlm.nih.gov/search?term=x"},
            {"title": "Unlisted host", "url": "https://random.example/water"},
        ]
        self.make(provider=CountingProvider(raw=raw))
        d = self.gen("water")[1]["document"]
        self.assertEqual(d["retrievedData"], [])
        refs = d["etymology"]["references"]
        self.assertEqual([r["url"] for r in refs], ["https://pubchem.ncbi.nlm.nih.gov/compound/962", "https://doi.org/10.1515/pac-2019-0603", "https://pubmed.ncbi.nlm.nih.gov/12345678/"])
        self.assertTrue(all(r["reviewStatus"] == "suggested" for r in refs))
        self.assertEqual([r.get("identifier") for r in refs], [None, "DOI 10.1515/pac-2019-0603", "PMID 12345678"])
        self.assertTrue(any("3 reference(s)" in n for n in d["generationNotes"]))

    def test_mass_molar_model_without_formula_keeps_generator_value_with_note(self):
        raw = MockProvider().generate("testosterone", "en", {}).raw
        raw["mathematics"] = raw["mathematics"][1:]
        self.make(provider=CountingProvider(raw=raw))
        d = self.gen("testosterone")[1]["document"]
        self.assertEqual(d["mathematics"][0]["model"]["parameters"]["molarMass"], 300)
        self.assertTrue(any("supplied by the generator and remains unverified" in n for n in d["generationNotes"]))

    def test_up_to_five_relationships(self):
        raw = MockProvider().generate("testosterone", "en", {}).raw
        raw["mathematics"] = raw["mathematics"] * 4
        self.make(provider=CountingProvider(raw=raw))
        self.assertEqual(len(self.gen("testosterone")[1]["document"]["mathematics"]), 5)

    def test_prompt_encourages_relationships_without_forcing_them(self):
        from vss_api.prompt import build_messages
        system, _ = build_messages("testosterone", "en", Registry(ROOT).summary(), ("pubchem.ncbi.nlm.nih.gov",))
        for phrase in ["Mathematics need not define a word", "molecular composition", "unit conversions", "Never force",
                       "correspondence", "Avoid stereotypes", "molecular-composition", "mass-molar-concentration"]:
            self.assertIn(phrase, system)

    def test_app_002_drafts_remain_valid(self):
        schema, registry = load_schema(ROOT), Registry(ROOT)
        for name in ("word-exploration.generated-ripple.json", "word-exploration.generated-kindness.json"):
            self.assertEqual(validate(json.loads((ROOT / "app/examples" / name).read_text()), schema, registry), [], name)


if __name__ == "__main__":
    logging.disable(logging.NOTSET)
    unittest.main()
