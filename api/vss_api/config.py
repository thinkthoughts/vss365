"""Configuration from environment variables. Credentials are read here only and
never returned in responses or written to logs."""
from __future__ import annotations

import dataclasses
import os
import pathlib

REPO_ROOT = pathlib.Path(__file__).resolve().parents[2]
MODES = ("disabled", "mock", "openai", "anthropic")
LIVE = ("openai", "anthropic")
DEFAULT_REFERENCE_DOMAINS = (
    # Dictionaries
    "etymonline.com", "en.wiktionary.org", "merriam-webster.com", "dictionary.cambridge.org",
    "oed.com", "britannica.com", "collinsdictionary.com",
    # Scientific data and literature (RLT-VSS-APP-003)
    "pubchem.ncbi.nlm.nih.gov", "pubmed.ncbi.nlm.nih.gov", "ncbi.nlm.nih.gov", "nlm.nih.gov", "medlineplus.gov", "nih.gov",
    "nist.gov", "iupac.org", "ciaaw.org", "doi.org", "usgs.gov", "noaa.gov", "nasa.gov", "epa.gov", "cdc.gov", "who.int",
)


def _int(env, key, default, minimum=0):
    try:
        v = int(env.get(key, default))
    except (TypeError, ValueError):
        v = default
    return max(minimum, v)


def _float(env, key, default, minimum=0.0):
    try:
        v = float(env.get(key, default))
    except (TypeError, ValueError):
        v = default
    return max(minimum, v)


@dataclasses.dataclass(frozen=True)
class Config:
    mode: str = "disabled"
    model: str = ""
    api_key: str = dataclasses.field(default="", repr=False)
    base_url: str = ""
    access_codes: tuple = dataclasses.field(default=(), repr=False)
    provider_timeout: float = 60.0
    max_output_tokens: int = 4000
    rate_per_minute: int = 3
    client_daily_limit: int = 20
    daily_request_budget: int = 50
    daily_token_budget: int = 400_000
    cache_ttl_hours: float = 720.0
    state_dir: pathlib.Path = pathlib.Path("/var/lib/vss365-api")
    trust_proxy: bool = True
    languages: tuple = ("en",)
    reference_domains: tuple = DEFAULT_REFERENCE_DOMAINS
    repo_root: pathlib.Path = REPO_ROOT
    max_body_bytes: int = 4096
    pubchem_lookup: bool = True
    lookup_timeout: float = 5.0

    @property
    def live(self) -> bool:
        return self.mode in LIVE

    def readiness(self) -> tuple[bool, str]:
        """(ready, reason). Live generation requires credentials, a model and access control."""
        if self.mode == "disabled":
            return False, "disabled"
        if self.mode not in MODES:
            return False, "unknown_mode"
        if self.live:
            if not self.api_key:
                return False, "missing_credentials"
            if not self.model:
                return False, "missing_model"
            if not self.access_codes:
                return False, "access_control_required"
        return True, "ready"

    @property
    def access_required(self) -> bool:
        return self.live or bool(self.access_codes)

    @classmethod
    def from_env(cls, env=None) -> "Config":
        env = os.environ if env is None else env
        mode = env.get("VSS_GENERATION", "disabled").strip().lower()
        codes = [c.strip() for c in env.get("VSS_ACCESS_CODES", "").split(",") if c.strip()]
        codes_file = env.get("VSS_ACCESS_CODES_FILE")
        if codes_file and pathlib.Path(codes_file).is_file():
            codes += [l.strip() for l in pathlib.Path(codes_file).read_text().splitlines() if l.strip() and not l.startswith("#")]
        if mode == "openai":
            key = env.get("VSS_OPENAI_API_KEY") or env.get("OPENAI_API_KEY", "")
            base = env.get("VSS_OPENAI_BASE_URL", "https://api.openai.com/v1")
        elif mode == "anthropic":
            key = env.get("VSS_ANTHROPIC_API_KEY") or env.get("ANTHROPIC_API_KEY", "")
            base = env.get("VSS_ANTHROPIC_BASE_URL", "https://api.anthropic.com")
        else:
            key, base = "", ""
        domains = tuple(d.strip().lower() for d in env.get("VSS_REFERENCE_DOMAINS", "").split(",") if d.strip()) or DEFAULT_REFERENCE_DOMAINS
        return cls(
            mode=mode,
            model=env.get("VSS_MODEL", "").strip(),
            api_key=key.strip(),
            base_url=base.rstrip("/"),
            access_codes=tuple(codes),
            provider_timeout=_float(env, "VSS_PROVIDER_TIMEOUT", 60.0, 1.0),
            max_output_tokens=_int(env, "VSS_MAX_OUTPUT_TOKENS", 4000, 256),
            rate_per_minute=_int(env, "VSS_RATE_PER_MINUTE", 3, 1),
            client_daily_limit=_int(env, "VSS_CLIENT_DAILY_LIMIT", 20, 1),
            daily_request_budget=_int(env, "VSS_DAILY_REQUEST_BUDGET", 50, 0),
            daily_token_budget=_int(env, "VSS_DAILY_TOKEN_BUDGET", 400_000, 0),
            cache_ttl_hours=_float(env, "VSS_CACHE_TTL_HOURS", 720.0, 0.0),
            state_dir=pathlib.Path(env.get("VSS_STATE_DIR", "/var/lib/vss365-api")),
            trust_proxy=env.get("VSS_TRUST_PROXY", "1") not in ("0", "false", "no"),
            languages=tuple(l.strip() for l in env.get("VSS_LANGUAGES", "en").split(",") if l.strip()),
            reference_domains=domains,
            repo_root=pathlib.Path(env.get("VSS_REPO_ROOT", str(REPO_ROOT))),
            pubchem_lookup=env.get("VSS_PUBCHEM_LOOKUP", "1") not in ("0", "false", "no"),
            lookup_timeout=_float(env, "VSS_LOOKUP_TIMEOUT", 5.0, 0.5),
        )
