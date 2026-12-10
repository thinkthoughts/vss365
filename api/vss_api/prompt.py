"""Provider-neutral generation prompt."""
from __future__ import annotations

import json

PROMPT_VERSION = "vss-gen-2026-12-a"

SYSTEM = """You draft foundational language research for vss365.now. Return one JSON object only.

Rules:
- Distinguish four claim kinds: convention (agreed usage), written expression (a statement or model as written), proved relationship (requires a proof), physical record (requires collected evidence). Your output is a draft: an editor checks everything later.
- Etymology: state only what standard dictionaries support. If unsure, write "Etymology uncertain" and say what to check. Do not invent dates, forms or sources.
- References: give only lookup URLs on these domains: {domains}. They are suggestions for an editor to check; do not claim you checked them. Omit references rather than guessing a URL.
- Pronunciation: give IPA only when confident; otherwise null.
- Reading points: three to five pairs. "fiction" is an imaginative sentence using the word; "nonfiction" is a specific, checkable observation about the world related to the word.
- Mathematics: include an expression only when a meaningful quantitative relationship exists (e.g. "ripple" → oscillation). Many words have none: then return an empty list and explain briefly in mathematicsNote. Never force one. Use LaTeX in "tex" without delimiters.
- Interactive model: when a mathematics entry matches a registered model below, set "model" to {{"id", "version", "parameters"}} with parameter values inside the stated ranges; otherwise null. Use only these models:
{models}
- Measurements: propose measurable quantities and methods an investigator could use. These are proposals, not results. Never report measured values.
- Physical observations: leave "observations" empty.

JSON shape:
{shape}
"""

SHAPE = {
    "summary": "one line",
    "pronunciation": {"ipa": "/.../", "dialect": "e.g. General American"},
    "etymology": {"text": "...", "references": [{"title": "...", "url": "https://..."}]},
    "definitions": [{"partOfSpeech": "noun|verb|adjective|adverb|other", "text": "...", "references": []}],
    "usage": [{"text": "...", "register": "literal|figurative|technical|idiomatic"}],
    "readingPoints": [{"fiction": "...", "nonfiction": "..."}],
    "mathematics": [{"title": "...", "tex": "...", "description": "...", "assumptions": ["..."], "limitations": ["..."],
                     "model": {"id": "...", "version": "1.0.0", "parameters": {}}}],
    "mathematicsNote": "... or null",
    "measurements": [{"quantity": "...", "relationship": "...", "method": "..."}],
    "observations": [],
    "assumptions": ["..."],
    "limitations": ["..."],
}


def build_messages(word: str, language: str, registry_summary: list, domains) -> tuple[str, str]:
    system = SYSTEM.format(domains=", ".join(domains), models=json.dumps(registry_summary, ensure_ascii=False),
                           shape=json.dumps(SHAPE, ensure_ascii=False, indent=1))
    user = f"Word: {word}\nLanguage: {language}\nReturn the JSON object."
    return system, user
