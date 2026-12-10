"""vss365 word-generation API (WSGI).

Routes (same origin, proxied by nginx under /api/):
  GET  /api/health    — status, generation mode and readiness
  POST /api/generate  — {"word": "...", "language": "en", "fresh": false}

Run: gunicorn --workers 1 --threads 8 --bind 127.0.0.1:8365 vss_api.wsgi:application
"""
from __future__ import annotations

import concurrent.futures
import hashlib
import hmac
import json
import logging
import re
import uuid

from . import state as st
from .config import Config
from .contract import Registry, load_schema, validate
from .prompt import PROMPT_VERSION
from .providers import ProviderError, ProviderInvalidOutput, ProviderTimeout, make_provider
from .sanitize import build_draft
from .enrich import enrich
from .lookup import PubChem

log = logging.getLogger("vss_api")
WORD = re.compile(r"^[a-z][a-z-]*$")

MESSAGES = {
    "not_found": (404, "Not found."),
    "method_not_allowed": (405, "Method not allowed."),
    "unsupported_media_type": (415, "Send JSON (Content-Type: application/json)."),
    "payload_too_large": (413, "Request body too large."),
    "invalid_request": (400, "Request body must be a JSON object."),
    "invalid_word": (400, "Enter one word: lowercase letters and hyphens, up to 40 characters."),
    "unsupported_language": (400, "This language is not supported yet."),
    "generation_disabled": (503, "Research draft generation is turned off on this server."),
    "generation_unavailable": (503, "Research draft generation is not configured on this server."),
    "access_required": (401, "An access code is required to generate research drafts."),
    "access_denied": (401, "The access code was not accepted."),
    "rate_limited": (429, "Too many requests. Please wait a moment and try again."),
    "daily_limit": (429, "Daily draft limit reached for this access code or connection."),
    "budget_exhausted": (429, "The server's daily generation budget has been reached."),
    "upstream_timeout": (504, "The generator took too long to respond. Nothing was saved."),
    "upstream_error": (502, "The generator is unavailable right now. Nothing was saved."),
    "invalid_response": (502, "The generator returned a draft that failed validation. Nothing was saved."),
    "internal_error": (500, "Unexpected server error."),
}


class ApiError(Exception):
    def __init__(self, code, retry_after=None):
        super().__init__(code)
        self.code, self.retry_after = code, retry_after


class Api:
    def __init__(self, config: Config, provider=None, clock=st.now, lookup=None):
        self.config = config
        self.clock = clock
        self.schema = load_schema(config.repo_root)
        self.registry = Registry(config.repo_root)
        self.provider = provider if provider is not None else make_provider(config)
        self.store = st.Store(config.state_dir / "state.sqlite3")
        self.limiter = st.RateLimiter(config.rate_per_minute)
        self.inflight = st.InFlight()
        # Deterministic data adapter (fixed host). Pass lookup= to inject one in tests.
        self.lookup = lookup if lookup is not None else (PubChem(self.store, timeout=config.lookup_timeout) if config.pubchem_lookup else None)
        self.pool = concurrent.futures.ThreadPoolExecutor(max_workers=4, thread_name_prefix="provider")
        self._salt = uuid.uuid4().hex  # client hashes are unlinkable across restarts

    # ---------- WSGI ----------
    def __call__(self, environ, start_response):
        status, body, headers = self.handle(environ)
        data = json.dumps(body, ensure_ascii=False).encode()
        hdrs = [("Content-Type", "application/json; charset=utf-8"), ("Cache-Control", "no-store"),
                ("X-Content-Type-Options", "nosniff"), ("Content-Length", str(len(data)))] + headers
        start_response(f"{status} {'OK' if status == 200 else 'Error'}", hdrs)
        return [data]

    def handle(self, environ):
        path = environ.get("PATH_INFO", "")
        method = environ.get("REQUEST_METHOD", "GET")
        try:
            if path in ("/api/health", "/health"):
                if method != "GET":
                    raise ApiError("method_not_allowed")
                return 200, self.health(), []
            if path in ("/api/generate", "/generate"):
                if method != "POST":
                    raise ApiError("method_not_allowed")
                return 200, self.generate(environ), []
            raise ApiError("not_found")
        except ApiError as e:
            status, message = MESSAGES[e.code]
            headers = [("Retry-After", str(e.retry_after))] if e.retry_after else []
            if e.code == "method_not_allowed":
                headers.append(("Allow", "GET" if "health" in path else "POST"))
            return status, {"error": {"code": e.code, "message": message}}, headers
        except Exception:  # never leak internals
            log.exception("unhandled error")
            status, message = MESSAGES["internal_error"]
            return status, {"error": {"code": "internal_error", "message": message}}, []

    # ---------- endpoints ----------
    def health(self):
        ready, reason = self.config.readiness()
        return {
            "status": "ok",
            "generation": "enabled" if ready else ("disabled" if reason == "disabled" else "unavailable"),
            "provider": self.config.mode if ready else None,
            "accessRequired": self.config.access_required,
            "contract": "vss.word-exploration/1",
            "models": sorted(self.registry.specs),
            "lookups": ["pubchem"] if self.lookup else [],
        }

    def client_id(self, environ, code):
        if code:
            basis = "code:" + code
        else:
            ip = environ.get("HTTP_X_REAL_IP") if self.config.trust_proxy else None
            basis = "ip:" + (ip or environ.get("REMOTE_ADDR", "unknown"))
        return hashlib.sha256((self._salt + basis).encode()).hexdigest()[:16]

    def check_access(self, environ):
        header = environ.get("HTTP_AUTHORIZATION", "")
        code = header[7:].strip() if header.lower().startswith("bearer ") else ""
        if not self.config.access_required:
            return None
        if not code:
            raise ApiError("access_required")
        if not any(hmac.compare_digest(code.encode(), c.encode()) for c in self.config.access_codes):
            raise ApiError("access_denied")
        return code

    def read_body(self, environ):
        ctype = environ.get("CONTENT_TYPE", "")
        if not ctype.lower().startswith("application/json"):
            raise ApiError("unsupported_media_type")
        try:
            length = int(environ.get("CONTENT_LENGTH") or 0)
        except ValueError:
            length = 0
        if length > self.config.max_body_bytes:
            raise ApiError("payload_too_large")
        raw = environ["wsgi.input"].read(min(length, self.config.max_body_bytes)) if length else b""
        try:
            body = json.loads(raw or b"null")
        except (ValueError, UnicodeDecodeError):
            raise ApiError("invalid_request")
        if not isinstance(body, dict):
            raise ApiError("invalid_request")
        return body

    def generate(self, environ):
        body = self.read_body(environ)
        word = body.get("word")
        word = word.strip().lstrip("#").lower() if isinstance(word, str) else ""
        if not (WORD.match(word) and len(word) <= 40):
            raise ApiError("invalid_word")
        language = body.get("language", "en")
        if language not in self.config.languages:
            raise ApiError("unsupported_language")
        fresh = body.get("fresh") is True

        ready, reason = self.config.readiness()
        if not ready:
            raise ApiError("generation_disabled" if reason == "disabled" else "generation_unavailable")
        code = self.check_access(environ)
        client = self.client_id(environ, code)
        now = self.clock()
        wait = self.limiter.check(client, now)
        if wait:
            raise ApiError("rate_limited", wait)

        key = hashlib.sha256(f"{word}|{language}|{self.config.mode}|{self.config.model}|{PROMPT_VERSION}".encode()).hexdigest()
        ttl = self.config.cache_ttl_hours * 3600
        if not fresh:
            hit = self.store.cache_get(key, ttl, now)
            if hit:
                self._log("cache_hit", word, client)
                return {"requestId": hit[0], "cached": True, "document": hit[1]}

        slot, owner = self.inflight.begin(key)
        if not owner:
            slot["event"].wait(self.config.provider_timeout + 5)
            result = slot["result"]
            if isinstance(result, dict):
                self._log("dedupe", word, client)
                return {**result, "cached": True}
            raise ApiError(result if isinstance(result, str) else "upstream_error")
        outcome = "upstream_error"
        try:
            response = self._generate_new(word, language, client, key, now)
            outcome = response
            return response
        except ApiError as e:
            outcome = e.code
            raise
        finally:
            self.inflight.finish(key, outcome)

    def _generate_new(self, word, language, client, key, now):
        day = st.utc_day(now)
        cfg = self.config
        refusal = self.store.reserve(day, client, cfg.daily_request_budget, cfg.daily_token_budget, cfg.client_daily_limit)
        if refusal:
            raise ApiError(refusal, st.seconds_to_midnight(now))
        request_id = uuid.uuid4().hex
        ctx = {"models": self.registry.summary(), "domains": cfg.reference_domains}
        started = self.clock()
        future = self.pool.submit(self.provider.generate, word, language, ctx)
        try:
            result = future.result(timeout=cfg.provider_timeout)
        except (ProviderTimeout, concurrent.futures.TimeoutError):
            self._log("timeout", word, client, started)
            raise ApiError("upstream_timeout")
        except ProviderInvalidOutput as e:
            self._log(f"invalid_output ({e})", word, client, started)
            raise ApiError("invalid_response")
        except ProviderError as e:
            self._log(f"provider_error ({e})", word, client, started)
            raise ApiError("upstream_error")
        self.store.add_tokens(day, result.tokens)
        generated_at = st.datetime.datetime.fromtimestamp(self.clock(), st.datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
        doc = build_draft(result.raw, word=word, language=language, generator=result.generator, request_id=request_id,
                          generated_at=generated_at, prompt_version=PROMPT_VERSION, registry=self.registry, domains=cfg.reference_domains)
        enrich(doc, registry=self.registry, lookup=self.lookup, retrieved_at=generated_at)
        problems = validate(doc, self.schema, self.registry)
        if problems:
            self._log(f"invalid_response ({len(problems)} problems: {problems[:3]})", word, client, started)
            raise ApiError("invalid_response")
        self.store.cache_put(key, request_id, doc, self.clock())
        self._log(f"generated tokens={result.tokens}", word, client, started)
        return {"requestId": request_id, "cached": False, "document": doc}

    def _log(self, outcome, word, client, started=None):
        took = f" {self.clock() - started:.2f}s" if started else ""
        log.info("generate word=%s client=%s outcome=%s%s", word, client, outcome, took)


def create_app(config=None, provider=None):
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s %(message)s")
    return Api(config or Config.from_env(), provider=provider)
