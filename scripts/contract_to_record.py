#!/usr/bin/env python3
"""Editorial publishing utility: convert an explicitly approved word-exploration
contract document (vss.word-exploration/1) into an ordinary research.json record.

Publication stays an intentional editorial action:
  * the document must validate and have review.status "approved" with reviewers;
  * etymology must cite at least one reference marked "checked";
  * exactly three reading points (the published page shows three pairs);
  * nothing is written to research.json unless --publish is given, which runs
    the existing scripts/publish.py on the converted record.

Usage (repository root):
  # Beyond #vss365 (independent research; several words per date allowed):
  python3 scripts/contract_to_record.py draft.json --collection beyond --date 2026-12-11 --subjects Chemistry,Biology -o record.json
  # Daily #vss365 (official daily word; zodiac required):
  python3 scripts/contract_to_record.py draft.json --collection daily --date 2026-12-10 --zodiac "Sagittarius A (2026)" -o record.json
  python3 scripts/publish.py record.json --check      # review
  python3 scripts/publish.py record.json              # publish
  # or in one step, after review:
  python3 scripts/contract_to_record.py draft.json --date ... --zodiac ... -o record.json --publish
"""
from __future__ import annotations

import argparse
import datetime
import json
import pathlib
import subprocess
import sys

ROOT = pathlib.Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "api"))
from vss_api.contract import Registry, load_schema, validate  # noqa: E402


class NotApproved(Exception):
    pass


def convert(doc: dict, *, date: str, collection: str, zodiac: str | None = None, subjects=None, status: str | None = None,
            root: pathlib.Path = ROOT) -> dict:
    problems = validate(doc, load_schema(root), Registry(root))
    if problems:
        raise NotApproved("document is invalid: " + "; ".join(problems[:5]))
    review = doc["review"]
    if review["status"] != "approved" or not review["reviewers"] or not review["reviewedAt"]:
        raise NotApproved("review.status must be 'approved' with reviewers and reviewedAt")
    if doc["language"] != "en":
        raise NotApproved("only English records are published at present")
    datetime.date.fromisoformat(date)
    config = json.loads((root / "collections.json").read_text())
    if collection not in {c["id"] for c in config["collections"]}:
        raise NotApproved(f"collection must be one of {', '.join(c['id'] for c in config['collections'])}")
    subjects = list(subjects or [])
    unknown = [x for x in subjects if x not in config["subjects"]]
    if unknown:
        raise NotApproved(f"unknown subject(s) {', '.join(unknown)}; configured: {', '.join(config['subjects'])}")
    if collection == "daily" and not (zodiac or "").strip():
        raise NotApproved("daily records need --zodiac")
    checked = [r["url"] for r in doc["etymology"]["references"] if r["reviewStatus"] == "checked"]
    unchecked_data = [x for x in doc.get("retrievedData", []) if x["reference"]["reviewStatus"] != "checked"]
    if unchecked_data:
        raise NotApproved("retrievedData references must be marked 'checked' by the editor before publication")
    if not checked:
        raise NotApproved("etymology needs at least one reference marked 'checked'")
    if len(doc["readingPoints"]) != 3:
        raise NotApproved("exactly three reading points are required for a published record")
    word = doc["word"]
    if collection == "daily":
        rid, subject = f"RLT-VSS-L-{date}", "Language"
    else:
        rid, subject = f"RLT-VSS-B-{date}-{word}", (subjects[0] if subjects else "Language")
    record = {
        "id": rid,
        "title": word[:1].upper() + word[1:],
        "word": word,
        "subject": subject,
        "date": date,
        "collection": collection,
        "status": status or "Editorially reviewed research",
        "url": f"https://vss365.now/research/{word}/",
        "description": doc.get("summary") or doc["definitions"][0]["text"],
        "etymology": doc["etymology"]["text"],
        "sources": checked,
        "pairs": [[r["fiction"], r["nonfiction"]] for r in doc["readingPoints"]],
        "definitions": [{"partOfSpeech": d["partOfSpeech"], "text": d["text"]} for d in doc["definitions"]],
        "provenance": {
            "contract": doc["contract"],
            "generation": doc["generation"]["method"],
            "generator": doc["generation"]["generator"],
            "reviewers": review["reviewers"],
            "reviewedAt": review["reviewedAt"],
        },
    }
    if zodiac:
        record["zodiac"] = zodiac
    if subjects:
        record["subjects"] = subjects
    if collection == "daily":
        del record["collection"]  # daily stays the implicit default, matching existing records
    if doc.get("pronunciation") and doc["pronunciation"]["status"] == "checked":
        record["pronunciation"] = doc["pronunciation"]["ipa"]
    math = []
    for m in doc["mathematics"]:
        notes = []
        v = m["verification"]
        if v["status"] == "formally-verified":
            notes.append("Formally verified: " + ", ".join(e["reference"] for e in v["evidence"] if e["kind"] == "formal-proof") + ".")
        elif v["status"] == "numerically-checked":
            notes.append("Numerically checked.")
        notes += m["limitations"]
        entry = {"title": m["title"], "description": m["description"], "tex": m["tex"], "note": " ".join(notes) or "Illustrative model."}
        if m["model"]:
            entry["model"] = m["model"]["id"]
            if m["model"]["parameters"]:
                entry["modelParameters"] = m["model"]["parameters"]
            if m["model"].get("inputs"):
                entry["modelInputs"] = m["model"]["inputs"]
        if m.get("correspondence"):
            entry["note"] = (m["correspondence"] + " " + entry["note"]).strip()
        math.append(entry)
    if math:
        record["math"] = math
    if doc.get("retrievedData"):
        record["dataSources"] = [{"kind": x["kind"], "subject": x["subject"], "value": x["value"], "url": x["reference"]["url"],
                                  "identifier": x["reference"].get("identifier")} for x in doc["retrievedData"]]
    return record


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("document")
    ap.add_argument("--date", required=True, help="publication date YYYY-MM-DD")
    ap.add_argument("--collection", required=True, choices=["daily", "beyond"], help="destination collection (collections.json)")
    ap.add_argument("--zodiac", help='daily only, e.g. "Sagittarius A (2026)"')
    ap.add_argument("--subjects", default="", help="comma-separated subjects from collections.json, e.g. Chemistry,Biology")
    ap.add_argument("--status")
    ap.add_argument("-o", "--output", required=True, help="record JSON to write")
    ap.add_argument("--publish", action="store_true", help="run scripts/publish.py on the record")
    a = ap.parse_args(argv)
    doc = json.loads(pathlib.Path(a.document).read_text())
    try:
        record = convert(doc, date=a.date, collection=a.collection, zodiac=a.zodiac,
                         subjects=[x.strip() for x in a.subjects.split(",") if x.strip()], status=a.status)
    except NotApproved as e:
        print(f"Not converted: {e}", file=sys.stderr)
        return 2
    out = pathlib.Path(a.output)
    out.write_text(json.dumps(record, indent=2, ensure_ascii=False) + "\n")
    print(f"Wrote {out} for #{record['word']} ({record['date']}, {a.collection}).")
    subprocess.run([sys.executable, str(ROOT / "scripts/publish.py"), str(out), "--check"], check=True)
    if a.publish:
        subprocess.run([sys.executable, str(ROOT / "scripts/publish.py"), str(out)], check=True)
        print("Published. Review the diff, then commit.")
    else:
        print("Checked only. Re-run with --publish (or run scripts/publish.py on the record) to publish.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
