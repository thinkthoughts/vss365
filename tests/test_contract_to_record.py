"""Editorial converter: approved contract → research.json record (publish workflow)."""
import copy, json, pathlib, shutil, subprocess, sys, tempfile, unittest

ROOT = pathlib.Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
from contract_to_record import NotApproved, convert  # noqa: E402

DRAFT = json.loads((ROOT / "app/examples/word-exploration.generated-ripple.json").read_text())


def approved():
    d = copy.deepcopy(DRAFT)
    d["review"] = {"status": "approved", "reviewers": ["thinkthoughts"], "reviewedAt": "2026-12-10T09:00:00Z", "notes": "Checked."}
    d["etymology"]["references"][0]["reviewStatus"] = "checked"
    d["summary"] = "Small waves on a surface; investigate oscillation and wave speed."
    return d


class Converter(unittest.TestCase):
    def test_unapproved_drafts_are_refused(self):
        cases = [
            (copy.deepcopy(DRAFT), "approved"),  # unreviewed AI draft
            (lambda d: d["review"].update(status="in-review"), "approved"),
            (lambda d: d["review"].update(reviewers=[]), "approved"),
            (lambda d: d["etymology"]["references"][0].update(reviewStatus="suggested"), "checked"),
            (lambda d: d["readingPoints"].pop(), "three reading points"),
            (lambda d: d.update(script="x"), "invalid"),
        ]
        for case, msg in cases:
            if callable(case):
                d = approved()
                case(d)
            else:
                d = case
            with self.assertRaises(NotApproved, msg=msg) as cm:
                convert(d, date="2026-12-10", collection="daily", zodiac="Sagittarius A (2026)")
            self.assertIn(msg, str(cm.exception))

    def test_record_passes_publish_validation(self):
        r = convert(approved(), date="2026-12-10", collection="daily", zodiac="Sagittarius A (2026)")
        sys.path.insert(0, str(ROOT / "scripts"))
        import publish
        publish.validate(r)
        self.assertEqual(r["sources"], ["https://www.etymonline.com/word/ripple"])
        self.assertEqual(r["math"][0]["model"], "oscillation")
        self.assertEqual(r["provenance"]["generation"], "ai-generated")
        self.assertEqual(len(r["pairs"]), 3)

    def test_publish_runs_existing_workflow_in_isolated_copy(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = pathlib.Path(tmp) / "site"
            shutil.copytree(ROOT, root, ignore=shutil.ignore_patterns(".git", "__pycache__", "vendor"))
            doc = pathlib.Path(tmp) / "draft.json"
            doc.write_text(json.dumps(approved()))
            unapproved = pathlib.Path(tmp) / "unapproved.json"
            unapproved.write_text(json.dumps(DRAFT))
            out = pathlib.Path(tmp) / "record.json"
            cmd = [sys.executable, str(root / "scripts/contract_to_record.py")]
            before = (root / "research.json").read_text()
            r = subprocess.run(cmd + [str(unapproved), "--collection", "daily", "--date", "2099-01-01", "--zodiac", "Capricorn A (2099)", "-o", str(out)], capture_output=True, text=True)
            self.assertEqual(r.returncode, 2)
            self.assertFalse(out.exists())
            subprocess.run(cmd + [str(doc), "--collection", "daily", "--date", "2099-01-01", "--zodiac", "Capricorn A (2099)", "-o", str(out)], check=True, capture_output=True)
            self.assertEqual((root / "research.json").read_text(), before)  # check only: nothing published
            subprocess.run(cmd + [str(doc), "--collection", "daily", "--date", "2099-01-01", "--zodiac", "Capricorn A (2099)", "-o", str(out), "--publish"], check=True, capture_output=True)
            rows = json.loads((root / "research.json").read_text())
            self.assertEqual(rows[0]["word"], "ripple")
            self.assertTrue((root / "research/ripple/index.html").is_file())
            self.assertIn("<title>Ripple</title>", (root / "feed.xml").read_text())


if __name__ == "__main__":
    unittest.main()


class ConverterApp003(unittest.TestCase):
    def test_testosterone_draft_keeps_model_inputs_and_requires_checked_retrieved_data(self):
        d = json.loads((ROOT / "app/examples/word-exploration.generated-testosterone.json").read_text())
        d["review"] = {"status": "approved", "reviewers": ["thinkthoughts"], "reviewedAt": "2026-12-10T09:00:00Z", "notes": None}
        d["etymology"]["references"][0]["reviewStatus"] = "checked"
        with self.assertRaises(NotApproved) as cm:
            convert(d, date="2026-12-10", collection="daily", zodiac="Sagittarius A (2026)")
        self.assertIn("retrievedData", str(cm.exception))
        for x in d["retrievedData"]:
            x["reference"]["reviewStatus"] = "checked"
        r = convert(d, date="2026-12-10", collection="daily", zodiac="Sagittarius A (2026)")
        self.assertEqual([m["model"] for m in r["math"]], ["molecular-composition", "mass-molar-concentration"])
        self.assertEqual(r["math"][0]["modelInputs"], {"formula": "C19H28O2", "substance": "testosterone"})
        self.assertEqual(r["math"][1]["modelParameters"]["molarMass"], 288.43)
        self.assertEqual(r["dataSources"][0]["identifier"], "PubChem CID 6013")
