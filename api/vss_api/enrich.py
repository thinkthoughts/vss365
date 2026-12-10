"""Enrich a sanitized draft with deterministic data.

* molecular-composition models: the substance's formula is retrieved from
  PubChem (fixed adapter) and replaces the generator's proposal; the match is
  recorded in retrievedData with a reference marked "retrieved". When retrieval
  is unavailable the generator's formula stays, noted as unverified.
* mass-molar-concentration models: the molar mass is computed from the
  formula of the same substance with pinned CIAAW abridged atomic weights,
  replacing any generator-supplied value.
"""
from __future__ import annotations

from .chemistry import molar_mass, parse_formula
from .lookup import FOUND, NOT_FOUND, UNAVAILABLE

MAX_LOOKUPS = 3


def enrich(doc, *, registry, lookup=None, retrieved_at: str):
    notes = doc.setdefault("generationNotes", [])
    data = doc.setdefault("retrievedData", [])
    masses: dict[str, tuple[float, str]] = {}
    lookups = 0
    for m in doc["mathematics"]:
        model = m.get("model")
        if not model or model["id"] != "molecular-composition":
            continue
        inputs = model.setdefault("inputs", {})
        substance = inputs.get("substance", "").strip()
        formula = inputs.get("formula")
        status, record = (None, None)
        if lookup and substance and lookups < MAX_LOOKUPS:
            lookups += 1
            status, record = lookup.compound(substance)
        if status == FOUND:
            parsed = parse_formula(record["formula"], registry.elements)
            if not parsed["ok"]:
                notes.append(f"PubChem lists {substance} as {record['formula']}, which uses notation outside the supported formula subset; the composition model was omitted.")
                m["model"] = None
                continue
            proposed = parse_formula(formula, registry.elements) if formula else {"ok": False}
            if proposed.get("ok") and proposed["formula"] != parsed["formula"]:
                notes.append(f"The generator proposed {proposed['formula']} for {substance}; PubChem lists {parsed['formula']}, which is used.")
            inputs["formula"] = parsed["formula"]
            ref = {"title": f"PubChem — {substance} (CID {record['cid']})", "url": record["url"], "reviewStatus": "retrieved",
                   "claim": f"Molecular formula of {substance}: {parsed['formula']}", "identifier": f"PubChem CID {record['cid']}",
                   "retrievedAt": retrieved_at}
            data.append({"kind": "molecular-formula", "subject": substance, "value": parsed["formula"], "reference": ref})
            if record.get("weight"):
                data.append({"kind": "molecular-weight", "subject": substance, "value": record["weight"][:100], "unit": "g/mol",
                             "reference": {**ref, "claim": f"Molecular weight of {substance} listed by PubChem: {record['weight']} g/mol"}})
            formula = parsed["formula"]
        elif formula:
            reason = {NOT_FOUND: "PubChem found no compound by that name", UNAVAILABLE: "the PubChem lookup was unavailable"}.get(status, "no database lookup was made")
            notes.append(f"The formula {formula} for {substance or 'this substance'} was proposed by the generator and remains unverified ({reason}).")
        if formula:
            parsed = parse_formula(formula, registry.elements)
            value, _ = molar_mass(parsed, registry.elements)
            if value is not None and substance:
                masses[substance.lower()] = (round(value, 2), parsed["formula"])
    for m in doc["mathematics"]:
        model = m.get("model")
        if not model or model["id"] != "mass-molar-concentration":
            continue
        substance = model.get("inputs", {}).get("substance", "").strip()
        if substance.lower() in masses:
            value, formula = masses[substance.lower()]
            model["parameters"]["molarMass"] = value
            notes.append(f"Molar mass of {substance} ({value} g/mol) computed from {formula} with CIAAW abridged standard atomic weights.")
        elif "molarMass" in model["parameters"]:
            notes.append(f"Molar mass for {substance or 'this substance'} was supplied by the generator and remains unverified.")
    return doc
