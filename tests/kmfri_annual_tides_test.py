import csv
from datetime import date,timedelta
import hashlib
import importlib.util
import json
from pathlib import Path
import tempfile
import unittest

root=Path(__file__).resolve().parents[1]
spec=importlib.util.spec_from_file_location("kmfri",root/"scripts/kmfri_annual_tides.py")
m=importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)

class AnnualTest(unittest.TestCase):
    def test_discovery_restricts_publisher_pdf_year(self):
        html='''<a href="/images/2026/tide.pdf">2026 Tide Tables</a>
        <a href="/images/2027/tide.pdf">2027 Tide Tables</a>
        <a href="https://evil.invalid/2027/tide.pdf">2027 Tide Tables</a>
        <a href="https://kmfri.go.ke.evil.invalid/2027/tide.pdf">2027 Tide Tables</a>
        <a href="/images/2027/other.pdf">annual report</a>'''
        self.assertEqual(m.discover(html,2027),["https://kmfri.go.ke/images/2027/tide.pdf"])

    def write_csv(self,p,year,mutate=lambda r:r):
        rows=[]
        day=date(year,1,1)
        while day<date(year+1,1,1):
            # Synthetic fixture ONLY, never distributed as tide predictions.
            rows.extend([[day.isoformat(),"01:00","high","3.00"],
                         [day.isoformat(),"07:00","low","0.8"],
                         [day.isoformat(),"13:00","high","2.90"],
                         [day.isoformat(),"19:00","low","0.2"]])
            day+=timedelta(days=1)
        with p.open("w",newline="") as f:
            w=csv.writer(f)
            w.writerow(["date","time","type","height_m"])
            w.writerows(mutate(rows))

    def test_complete_year_and_leap_year(self):
        with tempfile.TemporaryDirectory() as tmp:
            p=Path(tmp)/"events.csv"
            for year,count in [(2027,365),(2028,366)]:
                self.write_csv(p,year)
                rows=m.validated_rows(p,year)
                self.assertEqual(len(rows),count)
                self.assertEqual(rows[0]["time"],"19:00")
                self.assertEqual(rows[0]["height"],0.2)
                self.assertEqual(rows[-1]["date"],f"{year}-12-31")

    def test_bad_rows_fail_closed(self):
        with tempfile.TemporaryDirectory() as tmp:
            p=Path(tmp)/"events.csv"
            for mutate in [lambda r:r[4:],lambda r:r+[r[0]],lambda r:r[:1]+r[2:],
                           lambda r:[r[0][:3]+["NaN"]]+r[1:],
                           lambda r:[[r[0][0],"25:00","high","3"]]+r[1:]]:
                self.write_csv(p,2027,mutate)
                with self.assertRaises(ValueError):
                    m.validated_rows(p,2027)

    def test_candidate_provenance_and_no_overwrite(self):
        with tempfile.TemporaryDirectory() as tmp:
            p=Path(tmp); source=p/"events.csv"; pdf=p/"fixture.pdf"; meta=p/"metadata.json"; output=p/"candidate.json"
            self.write_csv(source,2027)
            pdf.write_bytes(b"%PDF-1.7 synthetic fixture only")
            metadata={"year":2027,"station":"Mombasa","timezone":"Africa/Nairobi","datum":"LAT",
                      "source_url":"https://kmfri.go.ke/images/2027/tide.pdf","reviewer":"synthetic","pages":"1-12",
                      "pdf_sha256":hashlib.sha256(pdf.read_bytes()).hexdigest()}
            meta.write_text(json.dumps(metadata))
            m.build_candidate(source,pdf,meta,output)
            self.assertEqual(json.loads(output.read_text())["coverageEnd"],"2027-12-31")
            with self.assertRaises(FileExistsError):
                m.build_candidate(source,pdf,meta,output)
            metadata["pdf_sha256"]="incorrect"; meta.write_text(json.dumps(metadata))
            with self.assertRaises(ValueError):
                m.build_candidate(source,pdf,meta,p/"other.json")

if __name__=="__main__":
    unittest.main()
