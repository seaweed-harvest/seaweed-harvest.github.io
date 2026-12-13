"""Validate an official KMFRI Mombasa high/low transcription; never predict tides."""
import argparse
import csv
from datetime import date, timedelta
from decimal import Decimal, InvalidOperation
import hashlib
from html.parser import HTMLParser
import json
from pathlib import Path
import re
from urllib.parse import urljoin, urlparse
from urllib.request import Request, urlopen

INDEX = "https://kmfri.go.ke/tide-predictions"
HOSTS = {"kmfri.go.ke", "www.kmfri.go.ke"}

def official_url(url, pdf=False):
    p = urlparse(url)
    return (p.scheme == "https" and p.netloc.lower() in HOSTS
            and (not pdf or p.path.lower().endswith(".pdf")))

class Links(HTMLParser):
    def __init__(self):
        super().__init__()
        self.links, self.current = [], None
    def handle_starttag(self, tag, attrs):
        if tag == "a":
            self.current = [dict(attrs).get("href", ""), ""]
    def handle_data(self, data):
        if self.current is not None:
            self.current[1] += data
    def handle_endtag(self, tag):
        if tag == "a" and self.current is not None:
            self.links.append(self.current)
            self.current = None

def discover(html, year):
    parser = Links()
    parser.feed(html)
    found = set()
    for href, label in parser.links:
        url = urljoin(INDEX, href)
        description = href + " " + label
        if (official_url(url, pdf=True) and re.search(r"(?<!\d)" + str(year) + r"(?!\d)", description)
                and re.search(r"tide|tidal", description, re.I)):
            found.add(url)
    return sorted(found)

def check_source(year):
    # Only the fixed official index is fetched, never arbitrary file URLs.
    with urlopen(Request(INDEX, headers={"User-Agent":"SeaweedHarvest-TideRenewal/1.0"}), timeout=25) as response:
        if not official_url(response.geturl()):
            raise ValueError("Unexpected publisher redirect")
        body = response.read(2_000_001)
        if len(body) > 2_000_000:
            raise ValueError("Publisher index too large")
    return discover(body.decode("utf-8", "replace"), year)

def validated_rows(path, year):
    start, end = date(year,1,1), date(year+1,1,1)
    events = {}
    with open(path, newline="", encoding="utf-8") as source:
        reader = csv.DictReader(source)
        if reader.fieldnames != ["date","time","type","height_m"]:
            raise ValueError("Expected date,time,type,height_m columns")
        for row in reader:
            if None in row or None in row.values():
                raise ValueError("Malformed row")
            day = date.fromisoformat(row["date"])
            if day.isoformat() != row["date"] or not start <= day < end:
                raise ValueError("Out-of-year or noncanonical date")
            time = row["time"]
            if not re.fullmatch(r"(?:[01]\d|2[0-3]):[0-5]\d",time):
                raise ValueError("Invalid local time")
            kind = row["type"]
            if kind not in ("high","low"):
                raise ValueError("Event must be high or low")
            try:
                height = Decimal(row["height_m"])
            except InvalidOperation as exc:
                raise ValueError("Invalid height") from exc
            if not height.is_finite() or not Decimal("-1") <= height <= Decimal("6"):
                raise ValueError("Height outside sanity range; verify source and datum")
            key=(day,time)
            if key in events:
                raise ValueError("Duplicate date/time")
            events[key]=(kind,height)
    ordered=sorted(events.items())
    if not ordered or any(a[1][0]==b[1][0] for a,b in zip(ordered,ordered[1:])):
        raise ValueError("Missing or nonalternating high/low events")
    by_day={}
    for (day,time),(kind,height) in ordered:
        by_day.setdefault(day,[]).append((time,kind,height))
    rows=[]
    day=start
    while day<end:
        daily=by_day.get(day,[])
        lows=[(height,time) for time,kind,height in daily if kind=="low"]
        highs=[height for _,kind,height in daily if kind=="high"]
        if not 3 <= len(daily) <= 4 or not lows or not highs or min(h for h,_ in lows)>=max(highs):
            raise ValueError(f"Missing or inconsistent tide events on {day}")
        height,time=min(lows)
        rows.append({"date":day.isoformat(),"time":time,"height":float(height)})
        day+=timedelta(days=1)
    return rows

def build_candidate(csv_path, pdf_path, metadata_path, output_path):
    meta=json.loads(Path(metadata_path).read_text(encoding="utf-8"))
    year=meta.get("year")
    if type(year) is not int or not 2027<=year<=2100:
        raise ValueError("Explicit annual year required")
    if (meta.get("station")!="Mombasa" or meta.get("timezone")!="Africa/Nairobi"
        or meta.get("datum")!="LAT" or not official_url(meta.get("source_url",""),pdf=True)
        or not meta.get("reviewer") or not meta.get("pages")):
        raise ValueError("Official station, source, datum, pages and human review required")
    if not re.search(r"(?<!\d)"+str(year)+r"(?!\d)",meta["source_url"]):
        raise ValueError("Publisher PDF URL must identify the requested year")
    pdf=Path(pdf_path).read_bytes()
    if not pdf.startswith(b"%PDF-") or hashlib.sha256(pdf).hexdigest()!=meta.get("pdf_sha256"):
        raise ValueError("PDF provenance hash does not match")
    rows=validated_rows(csv_path,year)
    data={"year":year,"station":"Mombasa","timezone":"Africa/Nairobi","datum":"LAT",
          "source":meta,"csv_sha256":hashlib.sha256(Path(csv_path).read_bytes()).hexdigest(),
          "coverageStart":rows[0]["date"],"coverageEnd":rows[-1]["date"],"rows":rows}
    # Exclusive creation: never overwrite an existing approved artifact.
    with open(output_path,"x",encoding="utf-8") as out:
        json.dump(data,out,indent=2,allow_nan=False)
        out.write("\n")

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    commands=parser.add_subparsers(dest="command",required=True)
    check=commands.add_parser("check-source")
    check.add_argument("--year",type=int,default=None)
    build=commands.add_parser("build-candidate")
    for key in ("csv","pdf","metadata","output"):
        build.add_argument("--"+key,required=True)
    args=parser.parse_args()
    if args.command=="check-source":
        year=args.year or (date.today().year+1 if date.today().month>=7 else date.today().year)
        links=check_source(year)
        print(json.dumps({"year":year,"candidate_urls":links,"status":"human_review_required" if links else "no_candidate_on_official_index"},indent=2))
    else:
        build_candidate(args.csv,args.pdf,args.metadata,args.output)

if __name__=="__main__":
    main()
