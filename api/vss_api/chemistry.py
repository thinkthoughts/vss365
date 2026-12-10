"""Python mirror of assets/models/chemistry.js (same rules, same pinned data).
Parity is checked against tests/fixtures/formulas.json by both test suites."""
from __future__ import annotations

import json
import pathlib
import re

SUBSCRIPTS = "₀₁₂₃₄₅₆₇₈₉"
MAX_COUNT = 10000


class Elements:
    def __init__(self, repo_root: pathlib.Path):
        data = json.loads((repo_root / "assets/models/data/elements.json").read_text())
        self.source = data["source"]
        self.by_symbol = {e["symbol"]: e for e in data["elements"]}


def parse_formula(text, elements: Elements) -> dict:
    if not isinstance(text, str):
        return {"ok": False, "error": "not_text"}
    t = "".join(str(SUBSCRIPTS.index(c)) if c in SUBSCRIPTS else c for c in text.strip())
    if not t:
        return {"ok": False, "error": "empty"}
    if len(t) > 60:
        return {"ok": False, "error": "too_long"}
    if not re.fullmatch(r"(?:[A-Z][a-z]?\d*)+", t):
        return {"ok": False, "error": "unsupported_notation"}
    out, seen = [], set()
    for symbol, digits in re.findall(r"([A-Z][a-z]?)(\d*)", t):
        el = elements.by_symbol.get(symbol)
        if el is None:
            return {"ok": False, "error": "unknown_element"}
        if symbol in seen:
            return {"ok": False, "error": "repeated_element"}
        seen.add(symbol)
        if digits.startswith("0"):
            return {"ok": False, "error": "invalid_count"}
        count = int(digits) if digits else 1
        if not 1 <= count <= MAX_COUNT:
            return {"ok": False, "error": "invalid_count"}
        out.append({"symbol": symbol, "name": el["name"], "count": count})
    return {"ok": True, "formula": "".join(e["symbol"] + (str(e["count"]) if e["count"] > 1 else "") for e in out),
            "elements": out, "total": sum(e["count"] for e in out)}


def molar_mass(parsed: dict, elements: Elements):
    """(value, uncertainty) in g/mol from pinned abridged weights, or (None, None) when unavailable."""
    value = unc = 0.0
    for e in parsed["elements"]:
        el = elements.by_symbol[e["symbol"]]
        if "atomicWeight" not in el:
            return None, None
        value += e["count"] * el["atomicWeight"]
        unc += e["count"] * el["uncertainty"]
    return value, unc
