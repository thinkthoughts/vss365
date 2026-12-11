"""Collections (RLT-VSS-APP-004): Beyond #vss365 publishing leaves the daily stream untouched."""
import copy, json, pathlib, shutil, subprocess, sys, tempfile, unittest

ROOT = pathlib.Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
from contract_to_record import NotApproved, convert  # noqa: E402

DRAFT = json.loads((ROOT / "app/examples/word-exploration.generated-testosterone.json").read_text())


def approved():
    d = copy.deepcopy(DRAFT)
    d["review"] = {"status": "approved", "reviewers": ["thinkthoughts"], "reviewedAt": "2026-12-11T09:00:00Z", "notes": None}
    for r in d["etymology"]["references"]:
        r["reviewStatus"] = "checked"
    for x in d["retrievedData"]:
        x["reference"]["reviewStatus"] = "checked"
    return d


def resonance(date="2026-12-11"):
    return {"id": f"RLT-VSS-B-{date}-resonance", "title": "Resonance", "word": "resonance", "subject": "Physics", "subjects": ["Physics", "Mathematics"],
            "collection": "beyond", "date": date, "status": "Editorially reviewed research", "url": "https://vss365.now/research/resonance/",
            "description": "Large responses when a driving frequency matches a natural frequency.", "etymology": "From Latin resonare, to resound.",
            "sources": ["https://www.etymonline.com/word/resonance"],
            "pairs": [["A bell kept the evening's last note.", "A driven oscillator's amplitude peaks near its natural frequency."],
                      ["The bridge hummed back at the wind.", "Wind-induced vibration can be measured with an accelerometer."],
                      ["Glass answered the singer.", "A wine glass has a measurable natural frequency when tapped."]]}


class Site:
    def __init__(self, tmp):
        self.root = pathlib.Path(tmp) / "site"
        shutil.copytree(ROOT, self.root, ignore=shutil.ignore_patterns(".git", "__pycache__", "vendor", "node_modules"))

    def publish(self, record, check=False):
        f = self.root.parent / f"{record['id']}.json"
        f.write_text(json.dumps(record))
        cmd = [sys.executable, str(self.root / "scripts/publish.py"), str(f)] + (["--check"] if check else [])
        return subprocess.run(cmd, capture_output=True, text=True)

    def read(self, rel):
        return (self.root / rel).read_bytes()


class Collections(unittest.TestCase):
    def test_config(self):
        c = json.loads((ROOT / "collections.json").read_text())
        self.assertEqual([x["id"] for x in c["collections"]], ["daily", "beyond"])
        self.assertEqual(c["collections"][1]["name"], "Beyond #vss365")
        self.assertEqual(c["subjects"], ["Language", "Mathematics", "Physics", "Chemistry", "Biology", "Computing", "Geometry", "Literacy", "Verification"])

    def test_beyond_publication_preserves_the_daily_stream(self):
        with tempfile.TemporaryDirectory() as tmp:
            site = Site(tmp)
            before = {p: site.read(p) for p in ["feed.xml", "index.html"]}
            daily_before = [r for r in json.loads(site.read("research.json")) if r.get("collection", "daily") == "daily" and r["subject"] == "Language"]
            testosterone = convert(approved(), date="2026-12-11", collection="beyond", subjects=["Chemistry", "Biology"])
            self.assertEqual((testosterone["id"], testosterone["subject"], testosterone["collection"]), ("RLT-VSS-B-2026-12-11-testosterone", "Chemistry", "beyond"))
            self.assertNotIn("zodiac", testosterone)
            for rec in (testosterone, resonance()):  # two publications on the same date
                r = site.publish(rec)
                self.assertEqual(r.returncode, 0, r.stderr)
            for p, data in before.items():
                self.assertEqual(site.read(p), data, f"{p} changed")
            rows = json.loads(site.read("research.json"))
            self.assertEqual([r for r in rows if r.get("collection", "daily") == "daily" and r["subject"] == "Language"], daily_before)
            check = subprocess.run([sys.executable, str(site.root / "scripts/publish.py"), "--check"], capture_output=True, text=True)
            self.assertIn("latest: flicker; 2 Beyond #vss365 records", check.stdout)
            for w in ("testosterone", "resonance"):
                self.assertTrue((site.root / f"research/{w}/index.html").is_file())
                self.assertFalse((site.root / f"research/2026-12-11-{w}").exists(), "dated aliases are daily-only")
            feed = site.read("beyond/feed.xml").decode()
            self.assertIn("<title>Testosterone</title>", feed)
            self.assertIn("<category>Physics</category>", feed)
            self.assertIn("<guid>RLT-VSS-B-2026-12-11-resonance</guid>", feed)

    def test_invalid_or_clashing_beyond_records_are_refused(self):
        with tempfile.TemporaryDirectory() as tmp:
            site = Site(tmp)
            cases = {
                "existing word": dict(word="veil", url="https://vss365.now/research/veil/", id="RLT-VSS-B-2026-12-11-veil"),
                "unknown subject": dict(subject="Alchemy"),
                "unknown subjects entry": dict(subjects=["Physics", "Astrology"]),
                "wrong id": dict(id="RLT-VSS-L-2026-12-11"),
                "unknown collection": dict(collection="weekly"),
                "reserved word": dict(word="beyond", url="https://vss365.now/research/beyond/", id="RLT-VSS-B-2026-12-11-beyond"),
                "two pairs": dict(pairs=resonance()["pairs"][:2]),
            }
            for name, change in cases.items():
                rec = {**resonance(), **change}
                self.assertNotEqual(site.publish(rec, check=True).returncode, 0, name)
            # Daily rules still hold: one daily word per date.
            daily = {**resonance(), "collection": "daily", "subject": "Language", "zodiac": "Sagittarius A (2026)", "id": "RLT-VSS-L-2026-12-10a", "date": "2026-12-10"}
            del daily["subjects"]
            self.assertNotEqual(site.publish(daily, check=True).returncode, 0)
            self.assertNotEqual(site.publish({**daily, "id": "RLT-VSS-B-2026-12-12-resonance", "date": "2026-12-12"}, check=True).returncode, 0)

    def test_converter_destination_rules(self):
        with self.assertRaises(NotApproved):
            convert(approved(), date="2026-12-11", collection="daily")  # daily needs zodiac
        with self.assertRaises(NotApproved):
            convert(approved(), date="2026-12-11", collection="beyond", subjects=["Alchemy"])
        with self.assertRaises(NotApproved):
            convert(approved(), date="2026-12-11", collection="monthly")
        daily = convert(approved(), date="2026-12-11", collection="daily", zodiac="Sagittarius A (2026)")
        self.assertEqual((daily["id"], daily["subject"]), ("RLT-VSS-L-2026-12-11", "Language"))
        self.assertNotIn("collection", daily)

    def test_converter_matches_the_shared_fixture(self):
        # tests/fixtures/record-testosterone-beyond.json is also checked against the browser converter (Node).
        expected = json.loads((ROOT / "tests/fixtures/record-testosterone-beyond.json").read_text())
        self.assertEqual(convert(approved(), date="2026-12-11", collection="beyond", subjects=["Chemistry", "Biology"]), expected)

    def test_short_collections_untouched(self):
        self.assertEqual(json.loads((ROOT / "short/works.json").read_text()), [])
        self.assertTrue((ROOT / "short/library/index.html").is_file())


if __name__ == "__main__":
    unittest.main()
