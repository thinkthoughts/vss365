#!/usr/bin/env python3
"""Publish a research record from a JSON file. Run at repository root.

Collections (collections.json):
  daily  — Daily #vss365 (default when "collection" is absent): one word per date,
           zodiac required, drives the homepage, /feed.xml and dated redirect aliases.
  beyond — Beyond #vss365: independently selected words, several per date allowed,
           own feed /beyond/feed.xml; never changes the daily word, zodiac sequence,
           /feed.xml or the homepage.
Every published word has one page, /research/<word>/, whichever collection it is in.
"""
import argparse, datetime, email.utils, html, json, pathlib, re, xml.etree.ElementTree as ET
ROOT = pathlib.Path(__file__).resolve().parents[1]
CONFIG=json.loads((ROOT/"collections.json").read_text())
SUBJECTS=set(CONFIG["subjects"])
RESERVED={"noun","verb","rlt","literacy","verification","beyond"}
def collection(r): return r.get("collection","daily") if r.get("subject")=="Language" or "collection" in r else None
def is_daily(r): return collection(r)=="daily"
def is_beyond(r): return collection(r)=="beyond"
def validate(r):
    d=datetime.date.fromisoformat(r["date"])
    assert d.isoformat()==r["date"] and re.fullmatch(r"[a-z][a-z-]*",r["word"])
    c=r.get("collection","daily")
    assert c in {x["id"] for x in CONFIG["collections"]}, "unknown collection"
    if "subjects" in r:
        assert isinstance(r["subjects"],list) and r["subjects"] and all(s in SUBJECTS for s in r["subjects"]) and len(set(r["subjects"]))==len(r["subjects"]), "subjects must be configured in collections.json"
    if c=="daily":
        assert r["subject"]=="Language"
        assert not r["id"].startswith("RLT-VSS-B-"), "RLT-VSS-B- ids are reserved for Beyond #vss365"
        keys=("id","title","zodiac","status","description","etymology")
    else:
        assert r["subject"] in SUBJECTS, "subject must be configured in collections.json"
        assert r["id"]==f'RLT-VSS-B-{r["date"]}-{r["word"]}', "beyond id is RLT-VSS-B-<date>-<word>"
        assert "zodiac" not in r or (isinstance(r["zodiac"],str) and r["zodiac"].strip())
        keys=("id","title","status","description","etymology")
    for k in keys:
        assert isinstance(r[k],str) and r[k].strip(), k
    assert len(r["pairs"])==3 and all(isinstance(p,list) and len(p)==2 and all(isinstance(x,str) and x.strip() for x in p) for p in r["pairs"])
    assert isinstance(r["sources"],list) and all(isinstance(u,str) and u.startswith("https://") for u in r["sources"])
    assert r["word"] not in RESERVED, "reserved research address"
    assert r["url"]==f'https://vss365.now/research/{r["word"]}/'
def main():
    p=argparse.ArgumentParser();p.add_argument("record",nargs="?");p.add_argument("--check",action="store_true");a=p.parse_args()
    rows=json.loads((ROOT/"research.json").read_text())
    if a.record:
        new=json.loads(pathlib.Path(a.record).read_text());validate(new)
        rows=[r for r in rows if r.get("id")!=new["id"]]+[new]
    words=sorted((r for r in rows if is_daily(r)),key=lambda r:r["date"],reverse=True)
    beyond=sorted((r for r in rows if is_beyond(r)),key=lambda r:(r["date"],r["word"]),reverse=True)
    assert words and len({r["date"] for r in words})==len(words),"one daily word per date"
    assert len({r["id"] for r in rows})==len(rows),"duplicate id"
    published=words+beyond
    assert len({r["word"] for r in published})==len(published),"word already published: each word has one /research/<word>/ page"
    for r in published: validate(r)
    rows=words+[r for r in rows if not is_daily(r)]
    template=(ROOT/"templates/word.html").read_text()
    assert "{{WORD}}" in template
    rss=ET.Element("rss",version="2.0");channel=ET.SubElement(rss,"channel")
    for k,v in [("title","#vss365 — RLT-FRO"),("link","https://vss365.now/"),("description","Foundational language research")]: ET.SubElement(channel,k).text=v
    for r in words:
        item=ET.SubElement(channel,"item")
        for k,v in [("title",r["title"]),("link",r["url"]),("guid",f'https://vss365.now/research/{r["date"]}-{r["word"]}/'),("description",r["description"]),("pubDate",email.utils.format_datetime(datetime.datetime.fromisoformat(r["date"]).replace(tzinfo=datetime.timezone.utc),usegmt=True))]: ET.SubElement(item,k).text=v
    brss=ET.Element("rss",version="2.0");bchannel=ET.SubElement(brss,"channel")
    for k,v in [("title","Beyond #vss365 — RLT-FRO"),("link","https://vss365.now/app/#/library"),("description","Independently selected foundational language research")]: ET.SubElement(bchannel,k).text=v
    for r in beyond:
        item=ET.SubElement(bchannel,"item")
        for k,v in [("title",r["title"]),("link",r["url"]),("guid",r["id"]),("description",r["description"]),("category",r["subject"]),("pubDate",email.utils.format_datetime(datetime.datetime.fromisoformat(r["date"]).replace(tzinfo=datetime.timezone.utc),usegmt=True))]: ET.SubElement(item,k).text=v
    if a.check:
        for r in published: assert (ROOT/"research"/r["word"]/"index.html").is_file() or (a.record and r["id"]==new["id"])
        print("Validated",len(words),"daily records; latest:",words[0]["word"]+(f"; {len(beyond)} Beyond #vss365 records" if beyond else ""));return
    homepage=ROOT/"index.html"
    home=homepage.read_text()
    latest=words[0]["word"]
    home,n=re.subn(r'(id="daily-word"[^>]*href=")research/[^"]+/(">)[^<]+',lambda m:m[1]+"research/"+latest+"/"+m[2]+"#"+latest,home)
    assert n==1,"homepage daily-word link missing"
    home,n=re.subn(r'(<noscript><p>Explore <a href=")research/[^"]+/(">)[^<]+',lambda m:m[1]+"research/"+latest+"/"+m[2]+"#"+latest,home)
    assert n==1,"homepage noscript link missing"
    for r in published:
        w=r["word"]
        dest=ROOT/"research"/w/"index.html"
        if not dest.exists():
            dest.parent.mkdir(parents=True,exist_ok=True)
            dest.write_text(template.replace("{{WORD}}",html.escape(w)),encoding="utf-8")
        if not is_daily(r):
            continue  # dated aliases belong to the daily sequence
        alias=ROOT/"research"/(r["date"]+"-"+w)/"index.html"
        if not alias.exists():
            alias.parent.mkdir(parents=True,exist_ok=True)
            alias.write_text(f'<!doctype html><html lang="en"><head><meta charset="utf-8"><title>{w} — vss365.now</title><link rel="canonical" href="https://vss365.now/research/{w}/"><meta http-equiv="refresh" content="0; url=/research/{w}/"></head><body><p>Continue to <a href="/research/{w}/">#{w}</a>.</p></body></html>',encoding="utf-8")
    homepage.write_text(home,encoding="utf-8")
    (ROOT/"research.json").write_text(json.dumps(rows,ensure_ascii=False,indent=2)+"\n",encoding="utf-8")
    ET.ElementTree(rss).write(ROOT/"feed.xml",encoding="utf-8",xml_declaration=True)
    if beyond:
        (ROOT/"beyond").mkdir(exist_ok=True)
        ET.ElementTree(brss).write(ROOT/"beyond/feed.xml",encoding="utf-8",xml_declaration=True)
    print("Published",len(words),"daily records; latest:",words[0]["word"]+(f"; {len(beyond)} Beyond #vss365 records" if beyond else ""))
if __name__=="__main__": main()
