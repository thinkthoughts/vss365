# RLT-VSS-APP-002 — Interactive word generation

Branch `rlt-vss-app-001` (continued). Development host: https://dev.vss365.now/app/. Production is unchanged.

PiπΠ.

## What changed

| Area | Result |
|---|---|
| Shared model library | `/assets/models/` holds the one implementation of every calculation (`kernels.js`), the registry and the trusted renderer. Published word pages (`assets/research.js`) keep their own markup and figures but compute through the shared kernels; the app renders through the same library |
| Models | 11 registered: signal detection (#glimmer), geometric deviation (#crooked), exponential attenuation (#veil), plus linear relationship, exponential growth/decay, oscillation, normal distribution, reflection, inverse-square, ratio scaling, rotation. Each spec carries expression, parameters, ranges, units, outputs, assumptions and limitations; seven declare a `plot` drawn by a trusted renderer |
| Generation API | `api/vss_api/` (Python standard library; gunicorn on the VPS). `GET /api/health`, `POST /api/generate`. Mock, OpenAI-compatible and Anthropic adapters behind one interface |
| Explore | Look up a word → published research first (if any) → request an AI draft → progress with cancel → draft in the app's style with MathJax and registry models → save, export JSON, delete; drafts listed per word, in Explore and in Saved |
| Storage | Drafts in IndexedDB (private to the browser; unsaved history keeps the latest 30, saved drafts stay until deleted). Saved published words stay in `localStorage` as before |
| Publication | `scripts/contract_to_record.py` converts an approved contract document into an ordinary record and runs `scripts/publish.py`. Nothing reaches `research.json`, RSS or the website automatically |
| Offline mathematics | MathJax 3.2.2 self-hosted under `/assets/vendor/mathjax/3.2.2/` (1.6 MB: `tex-chtml.js`, `ui/safe.js`, fonts, licence); site and app load it first with the CDN as fallback; the service worker precaches it |

## How generated research stays honest

The server rebuilds every provider answer from known fields only (`api/vss_api/sanitize.py`), then validates it against the contract schema and policy (`api/vss_api/contract.py`); the browser validates again (`app/lib/contract.js`) before displaying anything.

- Every draft is `ai-generated`, `unpublished`, review status `draft`.
- References survive only on allow-listed dictionary domains and are marked `suggested · unverified`; when none survive, the draft links to deterministic lookup pages (Etymonline, Wiktionary) instead of citations.
- Mathematics is recorded as an **unverified written expression**; a provider's "proved" label is downgraded with a note. "Formally verified" appears only with formal-proof evidence, which AI drafts cannot carry.
- Physical observations from a provider are removed (they need collected evidence); proposed measurements appear separately, labelled as proposals.
- Models must exist in the registry with in-range parameters; otherwise the model is omitted (or parameters reset) with a note in the draft's limitations.
- Words without a meaningful quantitative relationship get an empty mathematics list and a short note.

Badges distinguish **Published research**, **AI-generated draft**, **Mock (development) draft**, **Unreviewed / In editorial review / Editorially reviewed**, **Saved on this device**, and per expression **Unverified expression / Numerically checked / Formally verified**.

## API behaviour

| Concern | Implementation |
|---|---|
| Modes | `VSS_GENERATION=disabled` (default) · `mock` · `openai` · `anthropic` |
| Access control | Live modes report `unavailable` until credentials, a model **and** at least one access code are configured. Readers enter a code once (stored on their device, sent as `Authorization: Bearer`). Codes can also gate mock mode |
| Input validation | JSON only, ≤ 4 KB, one lowercase word (letters and hyphens, ≤ 40), supported language |
| Output validation | Sanitizer + JSON Schema + policy + registry checks; failures return `502 invalid_response` with no document |
| Timeouts | `VSS_PROVIDER_TIMEOUT` (default 60 s) on the provider call; the browser gives up at 90 s; gunicorn at 120 s |
| Rate limiting | `VSS_RATE_PER_MINUTE` per access code (or per IP behind nginx) |
| Usage limits and budget | `VSS_CLIENT_DAILY_LIMIT` per client; `VSS_DAILY_REQUEST_BUDGET` and `VSS_DAILY_TOKEN_BUDGET` for the whole server per UTC day, stored in SQLite so restarts keep the count. Every provider call counts, including failed ones |
| Duplicate requests | Identical requests reuse the stored draft for `VSS_CACHE_TTL_HOURS` (free); concurrent identical requests share one provider call. "Generate a new draft" sends `fresh: true` |
| Errors | Fixed JSON codes and messages (`access_required`, `rate_limited`, `budget_exhausted`, `upstream_timeout`, `upstream_error`, `invalid_response`, …) with `Retry-After` where useful; provider bodies, keys and codes are never returned or logged; client identifiers in logs are salted hashes |
| Mock provider | Deterministic drafts labelled `[Mock]`: `ripple` oscillation, `decay`/`bloom` exponential change, `mirror` reflection, `slope` linear, `orbit` rotation, `chance` normal distribution, `lantern` inverse-square, `recipe` ratio, `glimmer` signal detection, `mock-unsupported` an unregistered model; any other word gets a draft without mathematics. `mock-timeout`, `mock-error`, `mock-garbage`, `mock-slow` exercise failure and progress states |

## Deployment on the development VPS

Assumes the existing checkout at `/var/www/vss365-dev` on branch `rlt-vss-app-001`, served by nginx for `dev.vss365.now`.

**1. Update the checkout**

```sh
cd /var/www/vss365-dev && git pull
```

**2. Service account, virtual environment, dependencies** (once)

```sh
sudo useradd --system --no-create-home --shell /usr/sbin/nologin vss365-api
sudo python3 -m venv /opt/vss365-api/venv
sudo /opt/vss365-api/venv/bin/pip install -r /var/www/vss365-dev/api/requirements.txt
```

**3. Environment configuration** (once; outside the repository and web root)

```sh
sudo install -d -m 700 /etc/vss365-api
sudo install -m 600 /var/www/vss365-dev/deploy/vss365-api.env.example /etc/vss365-api/env
sudoedit /etc/vss365-api/env        # start with VSS_GENERATION=mock or disabled
```

**4. Systemd service**

```sh
sudo cp /var/www/vss365-dev/deploy/vss365-api.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now vss365-api
systemctl status vss365-api
curl -s http://127.0.0.1:8365/api/health
```

**5. Nginx reverse proxy under `/api/`**

Add the `location` blocks from `deploy/nginx-dev-api.conf` inside the dev server block, then:

```sh
sudo nginx -t && sudo systemctl reload nginx
curl -s https://dev.vss365.now/api/health
```

**Enable live generation**

1. Create access codes: `python3 -c "import secrets; print(secrets.token_urlsafe(18))"`.
2. In `/etc/vss365-api/env` set `VSS_GENERATION=openai`, `VSS_OPENAI_API_KEY=…`, `VSS_MODEL=<model name>`, `VSS_ACCESS_CODES=<code1>,<code2>`, and review the budget values.
3. `sudo systemctl restart vss365-api`; `/api/health` should report `"generation": "enabled", "accessRequired": true`.
4. Share codes privately with readers. Revoke a code by removing it and restarting.

For Anthropic use `VSS_GENERATION=anthropic` and `VSS_ANTHROPIC_API_KEY`. Any OpenAI-compatible endpoint works through `VSS_OPENAI_BASE_URL`.

**Disable live generation:** set `VSS_GENERATION=disabled` (or `mock`) and `sudo systemctl restart vss365-api`. The app then shows "generation is turned off"; saved drafts remain readable.

**Update the development application:** `cd /var/www/vss365-dev && git pull && sudo systemctl restart vss365-api`. Static files need no restart; the new service-worker version (`app-002-v1`) refreshes installed apps on next launch.

**Restart / logs:** `sudo systemctl restart vss365-api` · `journalctl -u vss365-api -f`.

## Local development

```sh
VSS_GENERATION=mock VSS_STATE_DIR=/tmp/vss-state python3 api/dev_server.py --port 8000
# open http://localhost:8000/app/  (static site + API on one origin)
sh scripts/test_all.sh
```

## Publishing an approved draft

```sh
# Editor: export the draft from the app, check references and content, then edit the JSON:
#   review.status "approved", reviewers, reviewedAt; mark checked references "checked"; keep 3 reading points.
python3 scripts/contract_to_record.py draft.json --date 2026-12-10 --zodiac "Sagittarius A (2026)" -o record.json
python3 scripts/contract_to_record.py draft.json --date 2026-12-10 --zodiac "Sagittarius A (2026)" -o record.json --publish
```

## Tests

`sh scripts/test_all.sh` — 142 automated tests, no network or paid API calls:

| Suite | Tests |
|---|---|
| Python: publishing, editorial converter, static checks (worker cache lists, vendored MathJax, credential scan, browser code free of provider credentials) | 17 |
| Python: API (modes, access control, validation, representative and no-math words, sanitizing hostile output, unsupported models, failures and timeouts, rate/daily/budget limits, cache and concurrent duplicates, secret hygiene, OpenAI/Anthropic adapters with fake transports, validator parity) | 30 |
| Node: shared kernels against closed forms for all 11 models, published-page output strings, plot sampling, invalid specs, records, loading, saved words, contract, browser generation client, draft store | 66 |
| Chromium: site regression (all three published models via shared kernels), generation flow, progress and cancel, save/export/delete, previous drafts, published-first, distinct models, no-math words, unsupported model, API failures, invalid 200 response, disabled/unavailable, access codes and rate limits, offline drafts with offline MathJax, layout at 320–1280 px, axe accessibility in light and dark | 29 |

## Limitations and remaining work

- **Live provider untested here.** Adapters are tested with fake transports only; the first live run on the VPS should use a small budget and a few known words. Prompt quality will need tuning against real output.
- **Draft quality depends on the provider.** Sanitizing and validation guarantee structure and labels, not accuracy; every draft is unreviewed by design.
- **Per-process limits.** Rate limiting is in memory (one gunicorn worker, as configured); daily limits, budget and cache are in SQLite.
- **Access codes are shared secrets** stored in the reader's browser; nginx basic auth (commented in the config) can add a second gate.
- **Model parameters from drafts** reach the app's interactive panels; a record converted for the website uses the model's default parameters.
- **Published words saved before this phase** remain in `localStorage`; moving them into IndexedDB with drafts would unify storage.
- **MathJax menu extras** (assistive explorers) load components that are not vendored; core typesetting is fully local.
- **Device validation** (iOS/Android install, VoiceOver/TalkBack) from APP-001 §7.2 remains pending; Capacitor notes in APP-001 §9 still apply.
