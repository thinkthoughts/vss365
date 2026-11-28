"""Exercise daily publishing in an isolated temporary copy."""
import json, pathlib, shutil, subprocess, sys, tempfile, unittest, xml.etree.ElementTree as ET
ROOT=pathlib.Path(__file__).resolve().parents[1]
class Publishing(unittest.TestCase):
    def test_transition(self):
        with tempfile.TemporaryDirectory() as tmp:
            root=pathlib.Path(tmp)/"site"
            shutil.copytree(ROOT,root,ignore=shutil.ignore_patterns(".git","__pycache__"))
            def run(*args):
                return subprocess.run([sys.executable,str(root/"scripts/publish.py"),*map(str,args)],check=True,capture_output=True,text=True)
            original=json.loads((root/"research.json").read_text())
            words=sorted([r for r in original if r["subject"]=="Language"],key=lambda r:r["date"],reverse=True)
            self.assertGreaterEqual(len(words),6)
            import datetime
            date=(datetime.date.fromisoformat(words[0]["date"])+datetime.timedelta(days=1)).isoformat()
            record=dict(words[0],id="TEST-"+date,word="testword",title="Testword",date=date,url="https://vss365.now/research/"+date+"-testword/")
            path=pathlib.Path(tmp)/"record.json";path.write_text(json.dumps(record))
            run("--check");run(path,"--check")
            self.assertEqual(json.loads((root/"research.json").read_text()),original)
            run(path);run("--check")
            updated=json.loads((root/"research.json").read_text())
            actual=[r for r in updated if r["subject"]=="Language"]
            self.assertEqual(actual[0],record)
            self.assertEqual(actual[1:5],words[:3]+words[3:4])
            self.assertEqual(actual[4:],words[3:])
            self.assertEqual([r for r in updated if r["subject"]!="Language"],[r for r in original if r["subject"]!="Language"])
            for r in actual:
                self.assertTrue((root/r["url"].split("vss365.now/")[1]/"index.html").is_file())
            self.assertEqual(ET.parse(root/"feed.xml").find("./channel/item/title").text,"Testword")
if __name__=="__main__": unittest.main()
