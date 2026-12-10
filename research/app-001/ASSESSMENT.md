# RLT-VSS-APP-001 — Assessment and verification report

Foundational Language Research Application: the first installable Progressive Web App for vss365.now, at `/app/`.

- Branch: `rlt-vss-app-001`
- Base: `main` at `443a67e4bb8994f71325cc3a5a0532dd2f5fadda` (2026-12-08, "Publish #veil with interactive optical depth model")
- Status: implemented and verified on the branch; unmerged and undeployed.

PiπΠ.

---

## 1. Summary

| Item | Result |
|---|---|
| App views | Today, Explore, Library, Saved — working at `/app/` |
| Research source | Reads `/research.json` directly; holds zero copies of records |
| Existing site | Every existing file byte-identical to `main`; publishing workflow unchanged |
| Model registry | Three versioned declarative specs (`signal-detection`, `geometric-deviation`, `exponential-attenuation`) with trusted kernels and renderers |
| PWA | Manifest, icons, service worker scoped to `/app/`, offline shell, cached research, stale indicators, update without reinstall |
| Word-exploration contract | `vss.word-exploration/1` JSON Schema, validator and two examples; defined, undeployed |
| Automated tests | 76 executed, 76 passed (10 Python, 49 Node, 17 Chromium browser), plus `publish.py --check` |
| New runtime dependencies | None. MathJax continues to load from the same CDN build the site uses |

---

## 2. Repository assessment (001A)

### 2.1 Inventory at the base commit

| Area | Location | Notes |
|---|---|---|
| Authoritative records | `research.json` | 20 records: 18 `Language` (daily words, 2026-11-22 → 2026-12-09), 1 `Literacy`, 1 `Verification` (both `date: null`) |
| Record schema | implicit; enforced by `scripts/publish.py` `validate()` | Required: `id, title, word, subject, date, zodiac, status, url, description, etymology, sources, pairs[3][2]`. Optional extensions in use: `usage, shortIdeas, researchLinks, math, culture, observationSources` |
| Publishing | `scripts/publish.py` | Validates, merges, writes `research.json`, `feed.xml` (RSS 2.0, GUIDs `/research/<date>-<word>/`), creates `/research/<word>/` from `templates/word.html` and dated redirect aliases, updates homepage fallback link |
| Word page template | `templates/word.html` | Every word page is the template with the word substituted; content renders client-side from `research.json` |
| Client rendering | `assets/research.js` | Homepage daily word and feed, library, word pages; contains the three interactive models inline |
| MathJax | `assets/site.js` | On-demand MathJax 3.2.2 `tex-chtml` from jsDelivr; `\(…\)` and `\[…\]`; `autoload` and `require` removed; TeX stays readable if the CDN fails |
| Interactive models | `assets/research.js` | Keyed by `math[].model`: `independent-mean` (#glimmer), `bent-path` (#crooked), `optical-depth` (#veil) |
| Styles | `assets/style.css` | CSS variables, purple identity (`--green:#7131b6`, `--accent:#c69aff`), pink `PiπΠ` headings, light/dark via `html[data-theme]`, `localStorage` key `vss-theme` |
| Navigation / library | `index.html`, `library/`, `collections/` | Library offers "Zodiac" (date order) and alphabetical; collections deferred |
| Short | `short/`, `assets/short.js`, `short/works.json` (empty) | Separate from daily words |
| Tests | `tests/test_publish.py` | One end-to-end publishing transition test in an isolated copy |
| Dependencies | none declared | Static hosting at web root; Python 3 standard library for publishing |
| Deployment assumptions | README | Deploy at web root; canonical URLs `https://vss365.now/research/<word>/`; JavaScript required on word pages |

Existing test suite before changes: `python3 -m unittest discover -s tests` → **1 test, OK**; `python3 scripts/publish.py --check` → `Validated 18 daily records; latest: veil`.

### 2.2 Reuse decisions

| Component | Decision |
|---|---|
| `research.json` | Reused directly as the app's only research source (fetched at runtime) |
| `assets/style.css` | Reused directly: the app loads it first and layers `app/app.css` on the same variables |
| Theme preference | Shared: the app reads and writes the same `vss-theme` key, so the site and app stay in step |
| MathJax configuration | Same CDN build and delimiters; the app adds MathJax's `ui/safe` extension for future generated TeX |
| Model formulas and figures | Re-expressed as registry kernels and trusted renderers that mirror the published figures; tests pin the registry to the formulas still present in `assets/research.js` |
| `assets/research.js` rendering | Kept unchanged. It is a classic IIFE script tied to page element IDs, so the app has its own ES-module renderer. Migrating the published pages onto the registry is the recommended next step (§10) |
| `publish.py` | Unchanged; the app discovers new publications from its output |

---

## 3. Application (001B)

```
app/
  index.html                 shell, tab navigation, status line
  app.css                    app layer over /assets/style.css
  app.js                     router and views (Today, Explore, Library, Saved, word)
  manifest.webmanifest       PWA manifest (scope /app/)
  sw.js                      service worker (scope /app/)
  icons/                     SVG + 192/512 PNG, maskable 512, apple-touch 180
  lib/records.js             validation, selection, search, ordering of research.json records
  lib/data.js                loading with network → service-worker cache → local snapshot fallbacks
  lib/saved.js               local saved words (no accounts)
  lib/contract.js            word-exploration contract validator (tests and future tooling)
  models/kernels.js          trusted numerical kernels
  models/registry.js         spec validation, registry, parameter resolution
  models/render.js           trusted renderers (sliders, outputs, SVG figures)
  models/specs/*.json        declarative model specifications
  schemas/word-exploration.v1.schema.json
  examples/word-exploration.*.json
```

- **Today** — latest `Language` record by date: etymology with references, usage, reading-point pairs, mathematical expressions (MathJax), registry models, short ideas, cultural and research correspondence, link to the canonical page, and the four next most recent words. A notice lists newly discovered publications.
- **Explore** — ranked search across word, title, description, etymology, pairs, usage, short ideas and math text; a word lookup that opens published words and, for others, states plainly that the word is not yet published.
- **Library** — chronological (newest first) and alphabetical orders, plus Literacy and Verification records.
- **Saved** — words saved on the device in `localStorage` with a snapshot of each record, readable offline; remove controls.
- Routing uses hash routes (`#/today`, `#/word/veil`), which work on any static host without rewrite rules.
- Internal `/research/<word>/` links inside records open the app's word view when that word is published.
- Layout is mobile-first: bottom tab bar on phones, top tab bar from 800 px; 44 px minimum touch targets; safe-area insets.

---

## 4. Mathematical model architecture (001C)

### 4.1 Specification (`vss.model-spec/1`)

| Field | Purpose |
|---|---|
| `specVersion` | Format version, `vss.model-spec/1` |
| `id`, `version` | Registry identifier (kebab-case) and semantic version of the spec |
| `title` | Display title (matches the published math panel title) |
| `kernel` | Trusted kernel identifier, e.g. `exponential-attenuation@1` |
| `renderer` | Trusted renderer: `signal-noise`, `bent-path`, `attenuation` or `generic` |
| `claimKind` | `convention`, `written-expression`, `proved-relationship` or `physical-record` |
| `expression` | `tex` (MathJax) and `plain` text |
| `parameters[]` | `id, symbol, label, unit` (null = dimensionless), `integer, min, max, step, default, interactive` |
| `outputs[]` | `id, label, unit, scale, digits` |
| `assumptions[]`, `limitations[]` | Required, non-empty |
| `correspondence[]` | `recordId, word, path, mathTitle, legacyModelKey` linking to published research |

Validation rejects unknown properties at every level, unknown kernels or renderers, out-of-range defaults, inverted bounds, non-positive steps, duplicate parameters, outputs a kernel leaves unproduced, and missing kernel parameters. Registered specs are deep-frozen.

### 4.2 Registered models

| Registry id | Published key | Word | Kernel | Interactive parameter |
|---|---|---|---|---|
| `signal-detection` | `independent-mean` | #glimmer | σ/√n; relative noise 1/√n; SNR gain √n | n ∈ [1, 100], step 1, default 16 |
| `geometric-deviation` | `bent-path` | #crooked | L(h) = 2√(a² + h²), a = 5 | h ∈ [0, 6], step 0.1, default 3 |
| `exponential-attenuation` | `optical-depth` | #veil | T = e^(−τ) | τ ∈ [0, 5], step 0.1, default 1 |

`registry.resolve()` accepts either the registry id or the legacy key already used in `research.json`, so records need no edits.

### 4.3 Trust boundary

Specifications and future generated content are data. Behaviour comes from three fixed sources in app code: kernels (`KERNELS`, frozen), renderers (`VISUALS`) and the validator. All text is inserted with `textContent`; a static test fails the build if any app file uses `innerHTML`, `outerHTML`, `insertAdjacentHTML`, `document.write`, `eval(` or `new Function`. MathJax runs with `autoload`/`require` removed and `ui/safe` loaded.

### 4.4 Published pages

`assets/research.js` remains untouched, so the published word pages behave exactly as on `main`. Tests confirm the registry reproduces the published output strings at every slider position and that the published formulas are still present in `assets/research.js`, flagging any future divergence.

---

## 5. PWA infrastructure (001D)

| Concern | Implementation |
|---|---|
| Manifest | `app/manifest.webmanifest`: `id`/`scope` `/app/`, `start_url` `/app/#/today`, standalone, theme `#7131b6`, shortcuts |
| Icons | `icon.svg`, 192 and 512 PNG, maskable 512 (safe-zone scaled), Apple touch 180; rendered from the SVG |
| Service worker | `app/sw.js`, registered from `/app/app.js` with `scope: '/app/'` |
| Isolation from the website | The worker controls only `/app/` pages. Its fetch handler answers only same-origin `/app/*`, `/research.json` and `/assets/style.css`; other requests pass through. No other script registers a worker (static test) |
| Offline shell | All runtime modules, specs, icons and the shared stylesheet are precached at install; navigations fall back to the cached `/app/` |
| Cached research | `/research.json` is network-first (4 s timeout); each success is stored in `vss-app-data-v1` with an `X-VSS-Cached-At` header |
| Local fallback | The app also keeps the last valid `research.json` in `localStorage`, used when both network and worker cache are unavailable (e.g. first visit before the worker activates) |
| Saved words | `localStorage` key `vss-app-saved-v1`, versioned, with record snapshots |
| Automatic refresh | On launch, on the `online` event, on returning to the tab after 10 minutes, and via the ↻ button |
| Stale indicators | Status line: "Published research · updated …" (live) or "Offline copy from … — newer research may exist." (cached, pink); `data-stale` flag; count of skipped malformed records |
| New publications | The app remembers the ids it has seen and announces additions on Today |
| Updates without reinstall | Daily research arrives through `research.json` alone. App files are network-first too, so a deploy reaches users on next launch; bumping `VERSION` in `sw.js` replaces the shell cache and removes old ones while the research cache persists |
| Malformed data | Collection-level problems (non-array, invalid JSON, no usable words) fall back to the last good copy; individual bad records are skipped and counted; a bad response never overwrites the good snapshot |

---

## 6. Word-generation interface (001E)

Defined in `app/schemas/word-exploration.v1.schema.json` and documented in [`WORD-EXPLORATION-CONTRACT.md`](WORD-EXPLORATION-CONTRACT.md). Nothing calls a generation service, and the app's Explore view shows published records only: an unpublished word receives a clear "not yet published" state.

---

## 7. Verification (001F)

Environment: Python 3.13.18, Node 22.23.5, Playwright 1.63.0 with Chromium 158.0.8127.107, axe-core 4.14.1, jsonschema 4.26.0. All runs on 2026-12-09 against a local `http://localhost` server serving the repository root.

Command: `sh scripts/test_all.sh`

| Suite | Tests | Result |
|---|---|---|
| `tests/test_publish.py` (existing) | 1 | pass |
| `tests/test_app_static.py` | 9 | pass |
| `tests/app/*.test.mjs` (Node) | 49 | pass |
| `tests/browser/test_app_browser.py` (Chromium) | 17 | pass |
| `scripts/publish.py --check` | — | `Validated 18 daily records; latest: veil` |

Mutation spot checks: altering the attenuation kernel by 0.01 % and reversing date ordering each produced test failures, confirming the suites detect those regressions.

### 7.1 Coverage by requirement

| Requirement | Executed tests | Kind |
|---|---|---|
| Existing site regression | `test_publish.test_transition`; browser `test_existing_site_regression` (homepage daily word and feed, search, library, crooked page model output, dated redirect); `git diff main` shows zero changed existing files | automated |
| Research schema compatibility | `current research.json is fully compatible`; `specification correspondence matches the published records`; `every model key used in research.json resolves` | automated |
| Daily word selection | `daily word selection: latest date wins regardless of file order`; browser `test_today_shows_latest_word_and_models` | automated |
| New publication discovery | `new publication discovery` (Node); browser `test_new_publication_discovered_without_reinstall` | automated |
| Search | `search ranks exact word, then prefix, then text`; browser `test_explore_search_lookup_and_unpublished` | automated |
| Saved-word persistence | `saved words persist, toggle and survive corrupted or blocked storage`; browser `test_saved_words_persist_across_reloads` | automated |
| Model outputs and boundaries | Every slider value for all three models against closed forms and published strings; inclusive bounds; NaN/±∞/string/null/non-integer/unknown parameters rejected; browser slider tests at min, default and max | automated |
| Invalid model specifications | 19 invalid variants rejected; duplicate ids rejected; registered specs immutable | automated |
| Offline behaviour | browser `test_offline_shell_and_cached_research` (worker cache alone, snapshot removed), `test_app_worker_never_controls_the_website` | automated (Chromium) |
| Cache refresh and version changes | browser `test_new_publication_discovered_without_reinstall`, `test_service_worker_version_change_replaces_shell_cache` | automated (Chromium) |
| Mobile layout | browser `test_mobile_layout_has_no_horizontal_overflow`: zero horizontal overflow at 320, 360, 390 and 768 px across five routes; bottom tab bar with targets ≥ 44 px; top tab bar at 1280 px | automated (emulated viewports) |
| Accessibility | browser `test_accessibility_axe` (six routes × light/dark, zero serious or critical violations); `test_keyboard_navigation_and_focus` | automated |
| Malformed or unavailable data | Node loader tests (offline, HTTP 503, invalid JSON, wrong shape, empty storage); browser first-visit 502, invalid JSON, partial bad records, bad response after a good load | automated |
| Installability | browser `test_manifest_installability` (Chrome DevTools Protocol: zero manifest and installability errors) | automated (Chromium) |
| Word-exploration contract | 21 policy violations rejected; examples validate in both the JS validator and Python `jsonschema` | automated |

### 7.2 Manual device validation (pending)

These require physical devices or assistive technology and remain to be done:

1. Install from Safari on iOS (Share → Add to Home Screen); confirm icon, standalone launch, safe-area insets on notched devices.
2. Install prompt and launch on Android Chrome; maskable icon appearance on several launchers.
3. Airplane-mode cycle on both platforms after a first online visit, including relaunch from the home screen.
4. VoiceOver (iOS/macOS) and TalkBack (Android) passes through all four views and model sliders.
5. Firefox and Safari desktop smoke tests (automated runs used Chromium only).
6. Saved-word durability on iOS, where storage eviction rules differ between Safari tabs and home-screen apps.
7. Real-network latency on a slow connection for the 4 s network-first timeout.

---

## 8. Limitations

- Rendering of records exists twice: `assets/research.js` (site) and `app/app.js` (app). Both read the same data; visual drift is possible until the site adopts the shared modules.
- MathJax loads from jsDelivr; offline, expressions appear as readable TeX text. Self-hosting MathJax would give offline typesetting.
- Hash routes give app-internal URLs like `/app/#/word/veil`; canonical sharing links still point to `/research/<word>/`.
- `localStorage` holds saved words and the research snapshot (≈40 KB today). At a few hundred words, IndexedDB becomes the better store.
- Search is client-side over the full collection, appropriate at the current size.
- The model `version` field is informational inside the registry; the contract validator checks it against the registry, while research records reference models by key alone.
- Browser tests ran in Chromium; WebKit and Firefox coverage awaits installing those Playwright browsers.

---

## 9. Native application readiness (001G)

Assessed for Capacitor 8 (current major as of December 2026). No SDKs were installed and no store registration was started.

### 9.1 Shared web assets

The app is already self-contained static files under `/app/` plus `/research.json` and `/assets/style.css`. For packaging, a small build step would copy `app/`, `assets/style.css` and a bundled fallback `research.json` into a `www/` directory (Capacitor's `webDir`). In the native shell, the app should fetch `https://vss365.now/research.json` (absolute URL, CORS enabled on the server) and keep the bundled copy as the first-launch fallback. `RECORDS_URL` in `app/lib/records.js` is the single place to change.

### 9.2 Native project requirements

- `package.json` with `@capacitor/core`, `@capacitor/cli`, `@capacitor/ios`, `@capacitor/android` (8.x).
- `capacitor.config.json`: `appId` (reverse-DNS, e.g. `now.vss365.app`), `appName`, `webDir: "www"`.
- Generated `ios/` and `android/` projects, committed or regenerated in CI.
- Service workers are generally unavailable inside the native WebViews; offline behaviour there would rely on bundled assets plus the existing `localStorage` snapshot logic, which already works without a worker. `@capacitor/preferences` or a SQLite plugin can replace `localStorage` for durability.
- Optional plugins: `@capacitor/app` (back button, lifecycle), `@capacitor/splash-screen`, `@capacitor/status-bar`, `@capacitor/share`, `@capacitor/network` (connectivity events), `@capacitor/local-notifications` (daily word reminder).

### 9.3 Build dependencies

| Platform | Requirements (Capacitor 8) |
|---|---|
| All | Node.js 22 or newer |
| iOS | macOS, Xcode 26.0+, Xcode Command Line Tools; iOS 15 deployment target; Swift Package Manager by default (CocoaPods optional) |
| Android | Android Studio Otter 2025.2.1+ with Android SDK; minSdk 24, compile/target SDK 36; JDK 21 (bundled with Android Studio) |

### 9.4 Platform-specific limitations

- iOS App Store review (guideline 4.2, minimum functionality) can reject apps that mainly wrap a website. Native value to add: offline bundled library, daily notification, share sheet, saved words with durable storage, widgets in a later phase.
- iOS WebView MathJax: works, but loading from a CDN needs network; bundle MathJax for offline typesetting.
- Android back button needs handling with `@capacitor/app` to map to hash-route history.
- External links (dictionary sources, Bandcamp) should open in the system browser (`@capacitor/browser`) rather than inside the WebView.

### 9.5 Remaining application-store requirements

- Apple Developer Program and Google Play Console accounts (paid registration; deferred by this phase).
- Store listings: name, description, screenshots per device class, 1024 px App Store icon, feature graphic for Play.
- Privacy: privacy policy URL; App Store privacy "nutrition label" and Play Data safety form (current app collects no personal data and stores saved words on-device only).
- Age rating questionnaires; content rights statement for third-party links.
- Signing: iOS certificates and provisioning profiles; Android upload key and Play App Signing.
- Accessibility and localisation declarations as the stores require.

### 9.6 Future API integration requirements

- A server-side generation endpoint returning `vss.word-exploration/1` documents; API credentials stay server-side, never in app bundles.
- Validation of every response with `validateWordExploration` (structure + policy + registry check) before display.
- Display of `generation.method` and `review.status` on every generated item; generated content remains visually distinct from published research until editorial approval and publication through `publish.py`.
- Rate limiting, abuse controls, and caching of generated drafts on the server.
- If user accounts arrive later: authentication, data deletion, and updated store privacy disclosures.

---

## 10. Deployment

### 10.1 Local

```sh
git checkout rlt-vss-app-001
python3 -m http.server 8000          # from the repository root
# open http://localhost:8000/app/    (localhost counts as a secure context for service workers)
sh scripts/test_all.sh               # full verification
```

Browser tests: `pip install playwright && python3 -m playwright install chromium`; accessibility scans: `npm install --prefix /tmp/axe axe-core@4` (or set `AXE_PATH`).

### 10.2 VPS (staging first)

1. Deploy the branch to a staging host served over HTTPS at the web root (service workers require HTTPS outside localhost).
2. Ensure MIME type `application/manifest+json` for `.webmanifest` and `text/javascript` for `.js` modules.
3. Prevent long caching of the worker and data, e.g. for nginx:

   ```nginx
   types { application/manifest+json webmanifest; }
   location = /app/sw.js        { add_header Cache-Control "no-cache"; }
   location = /research.json    { add_header Cache-Control "no-cache"; }
   location /app/               { add_header Cache-Control "no-cache"; }
   ```

4. Visit `/app/`, confirm the status line, then run the manual checks in §7.2 on devices.
5. Daily publishing stays the same: `publish.py` updates `research.json`; the app picks it up on next launch or refresh.
6. When releasing an app change, bump `VERSION` in `app/sw.js` (and `APP_VERSION` in `app/app.js`).
7. Rollback: remove `/app/`. Installed clients keep the cached shell; to retire it, deploy an `app/sw.js` that calls `self.registration.unregister()`.

---

## 11. Recommended next phase (RLT-VSS-APP-002)

1. **Shared rendering:** move `assets/research.js` model code onto `app/models/` (load as ES modules on word pages) so site and app render from one implementation; keep the published-output regression tests as the guard.
2. **Device validation:** complete §7.2 on iOS and Android; add WebKit and Firefox to the Playwright run.
3. **Self-hosted MathJax** under `/assets/` for offline typesetting in both site and app.
4. **Model spec references in records:** allow `math[].model` to name `id@version`, add a `publish.py` check that every referenced model exists in the registry.
5. **Contract tooling:** a `publish.py --from-contract` path converting an approved `vss.word-exploration/1` document into a `research.json` record, keeping one authoritative collection.
6. **Capacitor spike** in a separate branch on a macOS machine: `www/` build step, bundled data fallback, Android first (lower store friction), then iOS with native features listed in §9.4.
7. **Generation service design** (server-side, credentials isolated) only after the above, with editorial review states surfaced in the UI.
