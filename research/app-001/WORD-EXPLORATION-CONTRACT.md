# Word exploration contract — `vss.word-exploration/1`

Status: defined for a future phase (RLT-VSS-APP-001E). No generation service is deployed, and the app displays published records only.

- Schema: [`app/schemas/word-exploration.v1.schema.json`](../../app/schemas/word-exploration.v1.schema.json) (JSON Schema 2020-12)
- Validator: [`app/lib/contract.js`](../../app/lib/contract.js) — `validateWordExploration(doc, schema, { registry })`
- Examples: [`veil`](../../app/examples/word-exploration.veil.json) (mapped from the published record) and an [unpublished template](../../app/examples/word-exploration.unpublished-template.json)
- Tests: `tests/app/contract.test.mjs`, `tests/test_app_static.py` (Python `jsonschema` cross-check)

## Purpose

One document describes one word in one language: its etymology, definitions, usage, fiction and nonfiction reading points, optional mathematics, optional physical observations, assumptions, limitations, and where it stands in generation and editorial review. The same shape serves human-authored and AI-assisted drafts, so review tooling and the app treat both alike.

## Four kinds of claim

Every claim carries a `claimKind`, and the schema fixes which kind each section may hold:

| `claimKind` | Meaning | Where |
|---|---|---|
| `convention` | Agreed usage of language | `definitions`, `usage` |
| `written-expression` | A statement or model as written, including etymological accounts | `etymology`, `mathematics` |
| `proved-relationship` | A mathematical consequence of stated assumptions | `mathematics` |
| `physical-record` | An observation backed by collected evidence | `observations` (evidence required) |

Reading points pair a `fiction` sentence (good imagination) with a `nonfiction` sentence (specific observation), mirroring `pairs` in `research.json`.

## Top-level fields

| Field | Notes |
|---|---|
| `contract` | Always `vss.word-exploration/1` |
| `word`, `language` | Lowercase word (`^[a-z][a-z-]*$`, ≤ 40); BCP 47 tag |
| `publication` | `state` `unpublished` or `published`; `recordId` and `url` link to `research.json` when published |
| `generation` | `method` `human-authored`, `ai-assisted` or `ai-generated`; `generator`, `generatedAt`, `promptVersion` |
| `review` | `status` `draft`, `in-review`, `approved` or `rejected`; `reviewers`, `reviewedAt`, `notes` |
| `etymology` | Text plus at least one reference; each reference has `reviewStatus` `suggested` or `checked` |
| `definitions` | At least one, each with part of speech |
| `usage`, `readingPoints` | May be empty |
| `mathematics` | May be empty — a word needs no mathematical model |
| `observations` | May be empty; each entry requires at least one evidence reference |
| `assumptions`, `limitations` | Document-level |

## Mathematics and verification

Each mathematics entry has `title`, `tex`, `description`, `claimKind`, `assumptions`, `limitations`, `verification` and an optional `model`.

`verification.status` and its evidence:

| Status | Required evidence |
|---|---|
| `unverified` | none (an unverified `proved-relationship` must list its assumptions) |
| `numerically-checked` | at least one `numerical-test` reference |
| `formally-verified` | at least one `formal-proof` reference (e.g. a Lean proof) |

Generated mathematics therefore appears as formally verified only alongside a formal proof reference.

`model` is `null` or `{ id, version, parameters }`. It names a model in the trusted registry (`app/models/specs/`); the validator checks the id exists, the version matches the registry, and every parameter is known and within range. The contract carries data only — unknown properties are rejected everywhere, so a document has no place for scripts, HTML or renderer code.

## Policy rules (enforced by `contract.js`)

1. Published documents carry `recordId` and a `url` equal to `https://vss365.now/research/<word>/`; unpublished documents carry `null` for both.
2. Publication requires review status `in-review` or `approved`.
3. `approved` requires at least one reviewer and `reviewedAt`.
4. `ai-assisted` and `ai-generated` documents record `generator` and `generatedAt`.
5. The verification rules above.
6. Model references resolve in the registry with in-range parameters.

## Relationship to `research.json`

`research.json` remains the single authoritative collection of published research. A contract document is a working draft; publication still goes through `scripts/publish.py`. A recommended next step is a converter from an approved contract document to a `research.json` record (see ASSESSMENT §11).

## Versioning

Breaking changes create `vss.word-exploration/2` with a new schema file; v1 documents stay valid against v1. Additive optional fields may ship as a minor documentation update while keeping the `contract` value.
