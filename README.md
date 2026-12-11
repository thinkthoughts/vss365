# vss365.now

Static RLT-FRO pilot 005. Deploy at the web root. Light/dark themes, research filters, zodiac/alphabetical library and collections.

## Daily publishing
`research.json` is the source record collection. Copy an existing Language record into a new JSON file outside the public web root; change date, word, title, unique id, URL, zodiac, etymology, sources, status and three pairs. Run:

    python3 scripts/publish.py /path/to/new-record.json --check
    python3 scripts/publish.py /path/to/new-record.json
    python3 scripts/publish.py --check

Review git diff, commit and deploy. Latest word and four most recent entries are selected by date in the browser. Older words are searchable under Language – previous. Literacy and Verification records are retained. Word pages use the same record source; JavaScript is required. Zodiac labels are explicit editorial conventions. Six initial word dates are author-supplied; etymologies and example pairs are editorial drafts pending independent review. Linked dictionary pages are suggested review sources, not verified citations. No poems were invented. Collection membership and future contributor records are separate from word publication. Keep private contributor records outside the public repository and web root.

## Word addresses
Canonical daily word URLs use `https://vss365.now/research/<word>/`. Dated URLs remain HTML redirects and RSS GUIDs remain stable. Publishing creates missing pages and dated aliases, updates the homepage fallback, and preserves existing page files. Repeated words and reserved organizational slugs are rejected until multi-date word pages are implemented. Dates and IDs remain in the records.

## App (RLT-VSS-APP-001)
An installable Progressive Web App lives at `/app/` (Today, Explore, Library, Saved). It reads `research.json` directly, so daily publishing needs no app rebuild. Its service worker is scoped to `/app/` and leaves the website's pages uncontrolled. Interactive models are declared in `app/models/specs/` and computed by trusted kernels. Run all checks with `sh scripts/test_all.sh`. Assessment, verification, deployment and native-readiness notes: `research/app-001/ASSESSMENT.md`.

RLT-VSS-APP-002 adds AI research drafts in Explore (private to the reader's browser, never published automatically), a shared model library at `/assets/models/` used by both word pages and the app, self-hosted MathJax, and a Python generation API under `api/` (disabled by default). Deployment and editorial publishing: `research/app-002/README.md`.

RLT-VSS-APP-004 adds research collections (Daily #vss365 and Beyond #vss365, configured in `collections.json`), public and editorial app modes from one codebase, personal collections with import/export, sharing, and an editorial publishing workflow (`scripts/contract_to_record.py --collection beyond`). Details: `research/app-004/README.md`.
