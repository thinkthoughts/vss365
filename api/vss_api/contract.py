"""vss.word-exploration/1 validation (Python mirror of app/lib/contract.js).

Structure comes from the JSON Schema file, interpreted by a small subset
validator; policy rules encode editorial requirements. The model registry is
read from the shared spec files in assets/models/specs/.
"""
from __future__ import annotations

import datetime
import json
import math
import pathlib
import re

from .chemistry import Elements, parse_formula

CONTRACT = "vss.word-exploration/1"


def load_schema(repo_root: pathlib.Path) -> dict:
    return json.loads((repo_root / "app/schemas/word-exploration.v1.schema.json").read_text())


class Registry:
    """Read-only view of the shared model specifications (data only)."""

    def __init__(self, repo_root: pathlib.Path):
        self.elements = Elements(repo_root)
        base = repo_root / "assets/models/specs"
        index = json.loads((base / "index.json").read_text())
        self.specs = {}
        for name in index["specs"]:
            spec = json.loads((base / name).read_text())
            self.specs[spec["id"]] = spec

    def input_problems(self, spec, inputs) -> list[str]:
        if not isinstance(inputs, dict):
            return ["inputs must be an object"]
        defs = {d["id"]: d for d in spec.get("inputs", [])}
        problems = [f'unknown input "{k}"' for k in inputs if k not in defs]
        for k, d in defs.items():
            v = inputs.get(k, d["default"])
            p = self.input_problem(d, v)
            if p:
                problems.append(f"{k}: {p}")
        return problems

    def input_problem(self, d, v):
        if not isinstance(v, str):
            return "must be text"
        if re.search(r"[\x00-\x1f\x7f<>]", v):
            return "contains disallowed characters"
        if d["kind"] == "chemical-formula":
            r = parse_formula(v, self.elements)
            return None if r["ok"] else f"formula rejected ({r['error']})"
        if not v.strip():
            return "must not be empty"
        limit = d.get("maxLength", 60 if d["kind"] == "label" else 200)
        return f"must be {limit} characters or fewer" if len(v) > limit else None

    def get(self, model_id):
        return self.specs.get(model_id)

    def param_problems(self, spec, params) -> list[str]:
        problems = []
        known = {p["id"]: p for p in spec["parameters"]}
        if not isinstance(params, dict):
            return ["parameters must be an object"]
        for k, v in params.items():
            p = known.get(k)
            if p is None:
                problems.append(f'unknown parameter "{k}"')
            elif isinstance(v, bool) or not isinstance(v, (int, float)) or not math.isfinite(v):
                problems.append(f"{k} must be a finite number")
            elif v < p["min"] or v > p["max"]:
                problems.append(f'{k}={v} outside [{p["min"]}, {p["max"]}]')
            elif p["integer"] and v != int(v):
                problems.append(f"{k} must be an integer")
        return problems

    def summary(self) -> list[dict]:
        """Compact description for prompts and the health endpoint."""
        out = []
        for s in self.specs.values():
            out.append({
                "id": s["id"], "version": s["version"], "title": s["title"], "expression": s["expression"]["plain"],
                "parameters": {p["id"]: {"label": p["label"], "unit": p["unit"], "min": p["min"], "max": p["max"], "default": p["default"]} for p in s["parameters"]},
                "inputs": {d["id"]: {"kind": d["kind"], "label": d["label"]} for d in s.get("inputs", [])},
            })
        return out


def _type_of(v):
    if v is None:
        return "null"
    if isinstance(v, bool):
        return "boolean"
    if isinstance(v, int):
        return "integer"
    if isinstance(v, float):
        return "number"
    if isinstance(v, str):
        return "string"
    if isinstance(v, list):
        return "array"
    if isinstance(v, dict):
        return "object"
    return "unknown"


def _type_ok(v, t):
    actual = _type_of(v)
    if t == "number":
        return actual in ("number", "integer") and math.isfinite(v)
    return actual == t


def validate_schema(value, schema, root=None, path="$", errors=None) -> list[str]:
    root = schema if root is None else root
    errors = [] if errors is None else errors
    if "$ref" in schema:
        target = root
        for k in schema["$ref"].lstrip("#/").split("/"):
            target = target.get(k) if isinstance(target, dict) else None
        if target is None:
            errors.append(f"{path}: unresolved {schema['$ref']}")
            return errors
        return validate_schema(value, target, root, path, errors)
    if "oneOf" in schema:
        passing = sum(1 for s in schema["oneOf"] if not validate_schema(value, s, root, path, []))
        if passing != 1:
            errors.append(f"{path}: must match exactly one allowed form")
        return errors
    if "const" in schema and value != schema["const"]:
        errors.append(f"{path}: must equal {schema['const']!r}")
    if "enum" in schema and value not in schema["enum"]:
        errors.append(f"{path}: must be one of {', '.join(map(str, schema['enum']))}")
    if "type" in schema:
        types = schema["type"] if isinstance(schema["type"], list) else [schema["type"]]
        if not any(_type_ok(value, t) for t in types):
            errors.append(f"{path}: must be {' or '.join(types)}")
            return errors
    if isinstance(value, str):
        if "minLength" in schema and len(value) < schema["minLength"]:
            errors.append(f"{path}: too short")
        if "maxLength" in schema and len(value) > schema["maxLength"]:
            errors.append(f"{path}: too long")
        if "pattern" in schema and not re.search(schema["pattern"], value):
            errors.append(f"{path}: does not match {schema['pattern']}")
        if schema.get("format") == "date-time":
            try:
                datetime.datetime.fromisoformat(value.replace("Z", "+00:00"))
            except ValueError:
                errors.append(f"{path}: invalid date-time")
        if schema.get("format") == "date" and not re.fullmatch(r"\d{4}-\d{2}-\d{2}", value):
            errors.append(f"{path}: invalid date")
    if isinstance(value, list):
        if "minItems" in schema and len(value) < schema["minItems"]:
            errors.append(f"{path}: needs at least {schema['minItems']} item(s)")
        if "items" in schema:
            for i, v in enumerate(value):
                validate_schema(v, schema["items"], root, f"{path}[{i}]", errors)
    if isinstance(value, dict):
        for k in schema.get("required", []):
            if k not in value:
                errors.append(f"{path}: missing {k}")
        props = schema.get("properties", {})
        addl = schema.get("additionalProperties", True)
        for k, v in value.items():
            if k in props:
                validate_schema(v, props[k], root, f"{path}.{k}", errors)
            elif addl is False:
                errors.append(f"{path}: unknown property {k}")
            elif isinstance(addl, dict):
                validate_schema(v, addl, root, f"{path}.{k}", errors)
    return errors


def policy_problems(doc, registry: Registry | None = None) -> list[str]:
    e = []
    pub, gen, review = doc["publication"], doc["generation"], doc["review"]
    if pub["state"] == "published" and not (pub["recordId"] and pub["url"]):
        e.append("published entries require recordId and url")
    if pub["state"] == "unpublished" and (pub["recordId"] is not None or pub["url"] is not None):
        e.append("unpublished entries carry null recordId and url")
    if pub["url"] and pub["url"] != f"https://vss365.now/research/{doc['word']}/":
        e.append("publication url must match the word")
    if pub["state"] == "published" and review["status"] not in ("in-review", "approved"):
        e.append("publication requires editorial review (in-review or approved)")
    if review["status"] == "approved" and (not review["reviewers"] or not review["reviewedAt"]):
        e.append("approved review requires reviewers and reviewedAt")
    if gen["method"] != "human-authored" and (not gen["generator"] or not gen["generatedAt"]):
        e.append("AI-assisted or AI-generated entries record generator and generatedAt")
    if gen["method"] != "human-authored" and review["status"] == "draft":
        refs = list(doc["etymology"]["references"]) + [r for d in doc["definitions"] for r in d["references"]]
        if any(r["reviewStatus"] == "checked" for r in refs):
            e.append("AI draft references can be suggested or retrieved; checked requires an editor")
        if any(m["verification"]["status"] != "unverified" or m["claimKind"] == "proved-relationship" for m in doc["mathematics"]):
            e.append("AI draft mathematics must be an unverified written expression")
        if doc["observations"]:
            e.append("AI drafts carry no physical records; use measurements for proposed measurable relationships")
        if doc.get("pronunciation") and doc["pronunciation"]["status"] != "unverified":
            e.append("AI draft pronunciation must be unverified")
    all_refs = (list(doc["etymology"]["references"]) + [r for d in doc["definitions"] for r in d["references"]]
                + [x["reference"] for x in doc.get("retrievedData", [])] + [r for o in doc["observations"] for r in o["evidence"]])
    for r in all_refs:
        if r["reviewStatus"] == "retrieved" and not (r.get("claim") and r.get("identifier") and r.get("retrievedAt")):
            e.append("retrieved references must state claim, identifier and retrievedAt")
    for x in doc.get("retrievedData", []):
        if x["reference"]["reviewStatus"] == "suggested":
            e.append("retrieved data must cite a retrieved or checked reference")
    for i, m in enumerate(doc["mathematics"]):
        v = m["verification"]
        kinds = {x["kind"] for x in v["evidence"]}
        if v["status"] == "formally-verified" and "formal-proof" not in kinds:
            e.append(f"mathematics[{i}]: formally-verified requires formal-proof evidence")
        if v["status"] == "numerically-checked" and "numerical-test" not in kinds:
            e.append(f"mathematics[{i}]: numerically-checked requires numerical-test evidence")
        if m["claimKind"] == "proved-relationship" and v["status"] == "unverified" and not m["assumptions"]:
            e.append(f"mathematics[{i}]: an unverified proved-relationship claim must state its assumptions")
        if m["model"] and registry is not None:
            spec = registry.get(m["model"]["id"])
            if spec is None:
                e.append(f"mathematics[{i}]: model {m['model']['id']} is not in the trusted registry")
            else:
                if spec["version"] != m["model"]["version"]:
                    e.append(f"mathematics[{i}]: model version differs from registry")
                e += [f"mathematics[{i}]: {p}" for p in registry.param_problems(spec, m["model"]["parameters"])]
                e += [f"mathematics[{i}]: {p}" for p in registry.input_problems(spec, m["model"].get("inputs", {}))]
    return e


def validate(doc, schema, registry=None) -> list[str]:
    problems = validate_schema(doc, schema)
    return problems if problems else policy_problems(doc, registry)
