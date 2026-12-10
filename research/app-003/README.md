# RLT-VSS-APP-003 — Research quality and mathematical correspondence

Branch `rlt-vss-app-001` (continued). Credentials, deployment paths and production are unchanged.

*A good imagination encourages a specific observation of local relationships.*

## What changed

| Item | Result |
|---|---|
| 003A Generation instructions | `api/vss_api/prompt.py` (version `vss-gen-2026-12-b`) asks the generator to investigate composition, counting, ratios, units, geometry, rates, statistics, physical and chemical properties and measurable relationships. Mathematics may support research without defining the word; arbitrary associations are excluded. Each relationship carries a `relationshipType` and a `correspondence` that keeps the written expression distinct from what it describes physically |
| 003B Molecular composition | New registry model `molecular-composition`: strict formula parser (`assets/models/chemistry.js`, Python mirror in `api/vss_api/chemistry.py`, shared fixture `tests/fixtures/formulas.json`), element symbols and names for all 118 elements, atom counts, total (C₁₉H₂₈O₂: 19 + 28 + 2 = 49), atom and mass proportions, proportion bar, one-mark-per-atom diagram and table, labelled as composition (not geometry). Molar mass uses IUPAC/CIAAW abridged standard atomic weights (Atomic Weights 2021), pinned for 35 common elements in `assets/models/data/elements.json` with source, convention and uncertainty; other elements report molar mass as unavailable |
| 003C Unit conversion | `unit-conversion` (named quantities and units, factor and its source, forward and inverse, 4 significant figures) and `mass-molar-concentration` (general c = ρ/M with the substance-specific M; ng/dL → nmol/L factor 10/M, 0.0347 for testosterone). Number fields replace sliders for wide-ranging values; values are labelled illustrative; no medical interpretation |
| 003D Multiple relationships | Up to five relationships and models per draft (#testosterone: composition + concentration). Contract changes are optional fields only; APP-001/002 records and saved drafts validate unchanged (tested) |
| 003E Scientific references | Allow-list extended to PubChem, PubMed/NLM, MedlinePlus, NIH, NIST, IUPAC, CIAAW, doi.org and government science agencies; DOI and PMID identifiers validated. Three statuses: **suggested · unverified**, **retrieved · matched** (deterministic adapter, with claim, identifier and timestamp), **checked** (editor only). PubChem adapter (`api/vss_api/lookup.py`): fixed host and path, validated compound name, 5 s timeout, SQLite cache; its formula replaces the generator's, mismatches are recorded, and the molar mass for concentration models is computed from that formula. When retrieval is unavailable, the formula stays labelled unverified |
| 003F Reading points | Prompt asks for varied, imaginative fiction without stereotypes and for checkable non-fiction (quantities, conditions, documented facts); the table header reads "Specific observation (non-fiction, to check)". Server notes moved from limitations to a collapsed **Checks applied** list |
| 003G Presentation | Numbered relationship sections with colour by type, separate **Expression (written)** and **Correspondence** blocks, compact reference lists grouped by status, collapsible assumptions and limitations, a **Retrieved data** table, several interactive models on one page. Published records can carry `modelParameters`/`modelInputs`, so converted words render their own formula on the website too |

## Contract additions (all optional, backward compatible)

`reference.reviewStatus` adds `retrieved`; references may carry `claim`, `identifier`, `retrievedAt`. Mathematics entries may carry `relationshipType` and `correspondence`; model references may carry `inputs` (strings, validated by the registry). Documents may carry `retrievedData` (adapter output only) and `generationNotes`. Policy: AI drafts may hold suggested or retrieved references, never checked; retrieved references need claim, identifier and timestamp. The editorial converter now requires retrieved data to be marked checked before publication.

## Deployment notes

- `git pull` and `sudo systemctl restart vss365-api` deliver the update; static files update through the service-worker version `app-003-v1`.
- **PubChem lookups are on by default** (outbound HTTPS to `pubchem.ncbi.nlm.nih.gov` only). Set `VSS_PUBCHEM_LOOKUP=0` in `/etc/vss365-api/env` to turn them off.
- The prompt version changed, so repeat requests for previously generated words make a new provider call once (then cache as before).

## Tests

`sh scripts/test_all.sh` — 167 automated tests, no paid calls and no network (PubChem is faked):

| Suite | Tests |
|---|---|
| Python: publishing, editorial converter (incl. testosterone with model inputs), static checks | 18 |
| Python: API (APP-002 suite + formula parity, testosterone two-model draft, retrieved vs unavailable vs disabled lookups, adapter statuses, name validation and cache, formula mismatch, unsupported PubChem notation, malformed generator formulas, DOI/PMID references, generator unable to create retrieved data, five-relationship limit, prompt content, APP-002 drafts valid) | 43 |
| Node: kernels incl. composition (testosterone, water, CO₂, O₂, glucose, caffeine), conversions, element data, formula fixture, input validation, contract | 73 |
| Chromium: APP-002 suite + testosterone page (two models, formula and number validation, retrieved badges, collapsed notes), unretrievable formula, website rendering a registry model with inputs, 320 px layout and axe in light and dark | 33 |

## Limitations

- Atomic weights cover 35 common elements; extending the table means adding rows from the same CIAAW page (and running `scripts/build_elements_js.py`).
- The formula subset excludes parentheses, hydrates, charges and repeated symbols by design; such formulas are rejected with a reason.
- PubChem name matching returns the first compound for a name; ambiguous names (common names shared by mixtures or salts) need editorial review, which is why retrieval is labelled "matched", not "checked".
- The live prompt is untested against `gpt-5.4-mini` in this environment; a few regenerated words (#testosterone, #resonance, #water) will show whether relationships and correspondence read well.
