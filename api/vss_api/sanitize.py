"""Turn untrusted provider output into a contract document.

The sanitizer rebuilds the document from known fields only and applies the
AI-draft rules: unpublished, unreviewed, references marked as suggestions,
mathematics as unverified written expressions, no physical records, and model
references limited to the trusted registry. Validation runs afterwards.
"""
from __future__ import annotations

import math
import re
import urllib.parse

from .contract import CONTRACT, Registry

LIMITS = {"definitions": 6, "usage": 6, "readingPoints": 6, "mathematics": 5, "measurements": 5, "references": 5,
          "assumptions": 8, "limitations": 8}
POS = {"noun", "verb", "adjective", "adverb", "pronoun", "preposition", "conjunction", "interjection", "determiner", "other"}
REGISTERS = {"literal", "figurative", "technical", "idiomatic"}
RELATIONSHIPS = {"composition", "counting", "ratio", "unit-conversion", "geometry", "rate-of-change", "statistics",
                 "physical-property", "physical-law", "other"}
DOI = re.compile(r"^10\.\d{4,9}/[^\s<>\"]{1,200}$")
PMID = re.compile(r"^\d{1,9}$")


def _text(v, limit=4000):
    if not isinstance(v, str):
        return None
    v = " ".join(v.split())  # collapse whitespace and control characters
    return v[:limit] if v else None


def _texts(items, limit=4000, count=8):
    out = []
    for i in items if isinstance(items, list) else []:
        t = _text(i, limit)
        if t:
            out.append(t)
    return out[:count]


def lookup_references(word: str) -> list[dict]:
    """Deterministic lookup links (suggested sources to check), never invented citations."""
    q = urllib.parse.quote(word)
    return [
        {"title": f"Online Etymology Dictionary — lookup for “{word}”", "url": f"https://www.etymonline.com/word/{q}", "reviewStatus": "suggested"},
        {"title": f"Wiktionary — lookup for “{word}”", "url": f"https://en.wiktionary.org/wiki/{q}", "reviewStatus": "suggested"},
    ]


def _allowed(url, domains) -> bool:
    try:
        u = urllib.parse.urlsplit(url)
    except ValueError:
        return False
    host = (u.hostname or "").lower()
    if u.scheme != "https" or not any(host == d or host.endswith("." + d) for d in domains):
        return False
    if host == "doi.org":  # identifier URLs must carry a well-formed DOI
        return bool(DOI.match(urllib.parse.unquote(u.path.lstrip("/"))))
    if host == "pubmed.ncbi.nlm.nih.gov":
        return bool(PMID.match(u.path.strip("/")))
    return True


def _references(items, domains, notes):
    out, dropped = [], 0
    for r in items if isinstance(items, list) else []:
        if not isinstance(r, dict):
            continue
        url, title = r.get("url"), _text(r.get("title"), 200)
        identifier = None
        doi, pmid = r.get("doi"), r.get("pmid")
        if isinstance(doi, str) and DOI.match(doi.strip()):
            url, identifier = "https://doi.org/" + doi.strip(), "DOI " + doi.strip()
        elif isinstance(pmid, (str, int)) and PMID.match(str(pmid).strip()):
            url, identifier = f"https://pubmed.ncbi.nlm.nih.gov/{str(pmid).strip()}/", "PMID " + str(pmid).strip()
        if isinstance(url, str) and title and _allowed(url, domains) and len(url) <= 500:
            ref = {"title": title, "url": url, "reviewStatus": "suggested"}
            claim = _text(r.get("claim"), 300)
            if claim:
                ref["claim"] = claim
            if identifier:
                ref["identifier"] = identifier
            out.append(ref)
        else:
            dropped += 1
    if dropped:
        notes.append(f"{dropped} reference(s) outside the reference allow-list were removed.")
    return out[: LIMITS["references"]]


def _model(m, registry: Registry, notes):
    if not isinstance(m, dict) or not isinstance(m.get("id"), str):
        return None
    spec = registry.get(m["id"])
    if spec is None:
        notes.append(f"Proposed model “{m['id'][:60]}” is outside the supported model registry and was omitted.")
        return None
    raw_inputs = m.get("inputs") if isinstance(m.get("inputs"), dict) else {}
    defs = {d["id"]: d for d in spec.get("inputs", [])}
    inputs = {}
    for k, v in raw_inputs.items():
        d = defs.get(k)
        if d is None:
            notes.append(f"Unknown input “{str(k)[:40]}” for {spec['id']} was removed.")
            continue
        v = v.strip() if isinstance(v, str) else v
        problem = registry.input_problem(d, v)
        if problem:
            if d["kind"] == "chemical-formula":
                notes.append(f"Proposed formula “{str(v)[:60]}” for {spec['id']} was rejected ({problem}); the model was omitted.")
                return None
            notes.append(f"Input “{k}” for {spec['id']} was invalid and replaced by the default.")
            continue
        inputs[k] = v
    if any(d["kind"] == "chemical-formula" for d in defs.values()) and "formula" not in inputs:
        notes.append(f"{spec['id']} needs a chemical formula; the model was omitted.")
        return None
    params = m.get("parameters") if isinstance(m.get("parameters"), dict) else {}
    clean = {}
    known = {p["id"]: p for p in spec["parameters"]}
    for k, v in params.items():
        p = known.get(k)
        if p and isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v) and p["min"] <= v <= p["max"] and (not p["integer"] or v == int(v)):
            clean[k] = int(v) if p["integer"] else v
        else:
            notes.append(f"Parameter “{str(k)[:40]}” for {spec['id']} was invalid and replaced by the default.")
    out = {"id": spec["id"], "version": spec["version"], "parameters": clean}
    if inputs:
        out["inputs"] = inputs
    return out


def build_draft(raw, *, word, language, generator, request_id, generated_at, prompt_version, registry: Registry, domains) -> dict:
    raw = raw if isinstance(raw, dict) else {}
    notes: list[str] = []

    pron = raw.get("pronunciation")
    pronunciation = None
    if isinstance(pron, dict) and _text(pron.get("ipa"), 80):
        pronunciation = {"ipa": _text(pron.get("ipa"), 80), "status": "unverified"}
        if _text(pron.get("dialect"), 40):
            pronunciation["dialect"] = _text(pron.get("dialect"), 40)

    ety = raw.get("etymology") if isinstance(raw.get("etymology"), dict) else {}
    ety_refs = _references(ety.get("references"), domains, notes) or lookup_references(word)

    definitions = []
    for d in raw.get("definitions") if isinstance(raw.get("definitions"), list) else []:
        if isinstance(d, dict) and _text(d.get("text")):
            pos = d.get("partOfSpeech") if d.get("partOfSpeech") in POS else "other"
            definitions.append({"partOfSpeech": pos, "text": _text(d["text"]), "claimKind": "convention",
                                "references": _references(d.get("references"), domains, notes)})

    usage = []
    for u in raw.get("usage") if isinstance(raw.get("usage"), list) else []:
        if isinstance(u, dict) and _text(u.get("text")):
            item = {"text": _text(u["text"]), "claimKind": "convention"}
            if u.get("register") in REGISTERS:
                item["register"] = u["register"]
            usage.append(item)

    reading = []
    for r in raw.get("readingPoints") if isinstance(raw.get("readingPoints"), list) else []:
        if isinstance(r, dict) and _text(r.get("fiction")) and _text(r.get("nonfiction")):
            reading.append({"fiction": _text(r["fiction"]), "nonfiction": _text(r["nonfiction"])})

    mathematics = []
    for m in raw.get("mathematics") if isinstance(raw.get("mathematics"), list) else []:
        if not isinstance(m, dict):
            continue
        tex, title, desc = m.get("tex"), _text(m.get("title"), 300), _text(m.get("description"))
        if not (isinstance(tex, str) and 0 < len(tex.strip()) <= 2000 and title and desc):
            notes.append("An incomplete mathematical entry was removed.")
            continue
        if m.get("claimKind") == "proved-relationship":
            notes.append("A generated expression labelled as proved was recorded as an unverified written expression.")
        mathematics.append({
            "title": title, "tex": tex.strip(), "description": desc, "claimKind": "written-expression",
            "relationshipType": m.get("relationshipType") if m.get("relationshipType") in RELATIONSHIPS else "other",
            "verification": {"status": "unverified", "evidence": []},
            "assumptions": _texts(m.get("assumptions"), count=LIMITS["assumptions"]),
            "limitations": _texts(m.get("limitations"), count=LIMITS["limitations"]),
            "model": _model(m.get("model"), registry, notes),
        })
        if "correspondence" in m:  # absent (unstated) differs from null (stays within notation)
            mathematics[-1]["correspondence"] = _text(m.get("correspondence"), 1000)

    measurements = []
    for x in raw.get("measurements") if isinstance(raw.get("measurements"), list) else []:
        if isinstance(x, dict) and all(_text(x.get(k)) for k in ("quantity", "relationship", "method")):
            measurements.append({"quantity": _text(x["quantity"], 300), "relationship": _text(x["relationship"]),
                                 "method": _text(x["method"]), "claimKind": "written-expression"})
    if isinstance(raw.get("observations"), list) and raw["observations"]:
        notes.append("Generated physical observations were removed: physical records require collected evidence.")

    if not definitions:
        definitions = [{"partOfSpeech": "other", "text": "[Definition unavailable in this draft.]", "claimKind": "convention", "references": []}]

    math_note = _text(raw.get("mathematicsNote"), 1000)
    if not mathematics and not math_note:
        math_note = "No meaningful mathematical relationship was proposed for this word."

    limitations = _texts(raw.get("limitations"), count=LIMITS["limitations"])

    doc = {
        "contract": CONTRACT,
        "word": word,
        "language": language,
        "summary": _text(raw.get("summary"), 300) or f"AI-generated research draft for “{word}”.",
        "pronunciation": pronunciation,
        "publication": {"state": "unpublished", "recordId": None, "url": None},
        "generation": {"method": "ai-generated", "generator": generator, "generatedAt": generated_at,
                       "promptVersion": prompt_version, "requestId": request_id},
        "review": {"status": "draft", "reviewers": [], "reviewedAt": None, "notes": "Unreviewed AI-generated draft."},
        "etymology": {"text": _text(ety.get("text")) or "Etymology uncertain; consult the suggested references.",
                      "claimKind": "written-expression", "references": ety_refs},
        "definitions": definitions[: LIMITS["definitions"]],
        "usage": usage[: LIMITS["usage"]],
        "readingPoints": reading[: LIMITS["readingPoints"]],
        "mathematics": mathematics[: LIMITS["mathematics"]],
        "mathematicsNote": math_note,
        "measurements": measurements[: LIMITS["measurements"]],
        "observations": [],
        "assumptions": _texts(raw.get("assumptions"), count=LIMITS["assumptions"]),
        "limitations": limitations,
        "retrievedData": [],
        "generationNotes": notes[:20],
    }
    return doc
