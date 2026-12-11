# RLT-VSS-APP-004 — Research collections and distribution

Branch `rlt-vss-app-001` (continued). Main, production, VPS credentials and billing are unchanged.

*A good imagination encourages a specific observation of local relationships.*

## What changed

| Area | Result |
|---|---|
| 004A Collections | `/collections.json` defines **Daily #vss365** (`daily`, the default) and **Beyond #vss365** (`beyond`), nine configurable subjects and an optional `curated` list. Records gain optional `collection` and `subjects`; existing records are unchanged and remain daily. Every published word keeps one URL, `/research/<word>/`; a word can appear in several collections (subjects, curated lists, personal collections) without duplication |
| 004B Modes | One codebase, two configurations (`app/lib/config.js`). **Public**: Today, Explore, Library, Saved, interactive mathematics, offline reading, sharing, personal collections; the generation API is never contacted. **Editorial**: everything above plus generation, access codes, draft history, JSON export and publishing preparation. The mode is UI configuration only; the API still authorizes every request (access codes, budgets, rate limits) |
| 004C Editorial workflow | Draft view → **Editorial publishing**: review checklist, JSON edit with validation, explicit approval (reviewer, per-reference "checked"), destination (collection, date, zodiac for daily, subjects), preview of the published record, and a publication package (approved document, record, exact commands). `scripts/contract_to_record.py` now requires `--collection` and accepts `--subjects`; `scripts/publish.py` publishes Beyond records. The browser preview and the Python converter produce identical records (tested) |
| 004D Library | Collection (all / Daily / Beyond / Literacy and Verification), subject, order and word filters; origin and subject badges on every card; curated collections from `collections.json`. Website: homepage filter "Beyond #vss365", a Beyond section on `/library/`, word pages labelled "Beyond #vss365 · subjects · date" |
| 004E Personal collections | Create, rename, delete; add published words or private drafts from any page; remove entries. IndexedDB v2 adds a `collections` store and keeps existing drafts (upgrade tested); saved words stay where they were. Export and import of all personal research (`vss365.personal/1`), validated entry by entry |
| 004F Sharing | Share button on published research: native share sheet, else copy link, else a selectable link. Links use the canonical `https://vss365.now/research/<word>/`. Drafts have no share button or public URL |
| 004G Costs | Public browsing makes no API requests (tested). Editorial generation, access codes, budgets and limits are unchanged |
| 004H Presentation | Today stays on the latest daily word, with a "Recent from Beyond #vss365" section when there are Beyond words; editorial deployments show an "Editorial mode" line under the header |

## Publishing rules for Beyond #vss365

`scripts/publish.py` with a record whose `collection` is `beyond`:

- writes the record to `research.json` and creates `/research/<word>/`;
- writes `/beyond/feed.xml` (separate RSS; `guid` is the record id);
- leaves the daily word, homepage, zodiac sequence, `/feed.xml` and dated aliases unchanged (byte-identical, tested);
- allows several Beyond words on one date; refuses a word that already has a page, unknown subjects, malformed ids (`RLT-VSS-B-<date>-<word>`) and reserved words;
- publishes only the record given; other drafts stay private.

```sh
# After approving in the app (Editorial publishing → Download approved-<word>.json):
python3 scripts/contract_to_record.py approved-testosterone.json --collection beyond --date 2026-12-11 \
  --subjects Chemistry,Biology -o record-testosterone.json            # writes and checks only
python3 scripts/contract_to_record.py approved-testosterone.json --collection beyond --date 2026-12-11 \
  --subjects Chemistry,Biology -o record-testosterone.json --publish  # publishes
git add -A && git commit -m "Publish #testosterone (Beyond #vss365)" && git push
```

## Deployment

**Development (`dev.vss365.now`, editorial):** `cd /var/www/vss365-dev && git pull`. No API restart is needed (API code is unchanged). The dev host defaults to editorial mode, so nothing else is required. To make the mode explicit: `cp deploy/app-config.editorial.json app/config.json`.

**A public deployment (later, from main):** serve the static files without the API. Public mode is the default on any host other than `dev.*`/localhost; to be explicit, `cp deploy/app-config.public.json app/config.json`. `app/config.json` is ignored by git, so each host keeps its own.

**Switching dev to public for a test:** `cp deploy/app-config.public.json app/config.json`; remove the file to return to editorial. Installed apps pick up the change on next launch.

Service-worker version: `app-004-v2`.

## Tests

`sh scripts/test_all.sh` — **192 automated tests**, no paid calls, no network:

| Suite | Tests | New coverage |
|---|---|---|
| Python: publishing, collections, converter, static | 24 | Beyond publication in an isolated copy (daily feed and homepage byte-identical, latest daily unchanged, two words on one date, no dated alias, Beyond feed), refusals (existing word, unknown subject or collection, bad id, reserved word, second daily word on a date), converter destinations, converter fixture, Short untouched |
| Python: API | 43 | unchanged (access codes, limits, mock provider) |
| Node | 83 | origin and daily selection with newer Beyond words (including Language-subject ones), library filters and search, record validation, modes and config overrides, personal collections, export/import round trip and rejection of invalid entries, browser converter equals the Python fixture |
| Chromium | 42 | public mode with zero `/api/` requests (including offline), editorial indicator, Beyond in app and website with the daily word unchanged, personal collections across reloads, export/import between two browser profiles, IndexedDB v1→v2 upgrade keeping drafts, native share / copy / manual link, full editorial workflow matching `contract_to_record.py`, 320 px layout and axe (light and dark) on the new views |

## Native iOS and Android (Capacitor) recommendations

1. **Build public mode.** Package `app/`, `assets/` (models, MathJax, styles) and `collections.json` into Capacitor's `www/`, with `app/config.json` = `{"mode": "public", "researchUrl": "https://vss365.now/research.json", "collectionsUrl": "https://vss365.now/collections.json"}`. Daily and Beyond research then arrive as data, with no App Store release per word.
2. **Serve data for the native shell.** Add `Access-Control-Allow-Origin` for `research.json`, `collections.json`, `feed.xml` and `beyond/feed.xml` on production, so the native WebView can fetch them.
3. **Bundle a fallback** copy of `research.json` in `www/` for first launch offline; the existing local snapshot keeps later launches offline-capable (service workers are limited inside native WebViews).
4. **Storage.** IndexedDB works in both WebViews; personal export/import already provides backup. Consider `@capacitor/preferences` only for small settings.
5. **Sharing.** Map the Share button to `@capacitor/share` (the web share API code path already exists); links remain canonical `vss365.now` URLs, which also suit universal/app links later.
6. **Keep editorial out of store builds.** Editorial work stays on the web (dev host); store builds ship public mode only, so no API keys, access codes or generation costs are involved.
7. **Store requirements** from APP-001 §9 still apply (accounts, privacy labels — no personal data leaves the device, signing). Native value beyond the website: offline library, personal collections, share sheet, optional daily-word notification.

## Notes

- Existing daily words have no `subjects` yet; adding them (e.g. #veil → Physics) is an editorial choice and makes them appear under subject filters.
- `collections.json` `curated` is empty; entries look like `{"id": "light", "name": "Light", "description": "...", "words": ["glimmer", "veil", "flicker"]}`.
- When this branch reaches main, the website changes (Beyond filter and library section, collection-aware daily selection) arrive with it; production stays as it is until then.
