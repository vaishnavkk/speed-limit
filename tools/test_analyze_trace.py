import csv
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from analyze_trace import analyze


class AnalyzeTraceTest(unittest.TestCase):
    def test_joins_sign_to_nearest_fix_and_writes_outputs(self):
        with tempfile.TemporaryDirectory() as d:
            trace_dir = Path(d) / "traces"
            trace_dir.mkdir()
            trace_file = trace_dir / "trace-20261213-130000.csv"
            trace_file.write_text(
                "time,lat,lon,speedMps,accuracyM,bearing,segmentId,output,way_id,class_limit,osm_maxspeed,posted,reason,type,value\n"
                "2026-12-13T13:00:00.000+0530,10.000000,76.300000,18.0,5.0,0.0,101,no verified sign data,101,100,70,,,FIX,\n"
                "2026-12-13T13:00:02.000+0530,10.000200,76.300000,18.0,5.0,0.0,101,no verified sign data,101,100,70,,,SIGN,80\n"
                "2026-12-13T13:00:10.000+0530,10.001000,76.300000,18.0,5.0,0.0,102,90,102,90,90,,,FIX,\n"
                "2026-12-13T13:00:11.000+0530,10.001100,76.300000,18.0,5.0,0.0,,,102,,,,,SIGN,90\n"
                "2026-12-13T13:00:20.000+0530,10.002000,76.300000,18.0,5.0,0.0,103,80,103,80,45,,,FIX,\n"
                "2026-12-13T13:00:21.000+0530,10.002100,76.300000,18.0,5.0,0.0,,,103,,,,,SIGN,90\n"
                "2026-12-13T13:00:30.000+0530,10.003000,76.300000,18.0,5.0,0.0,104,no verified sign data,104,100,,,,FIX,\n"
                "2026-12-13T13:00:31.000+0530,10.003100,76.300000,18.0,5.0,0.0,,,104,,,,,SIGN,NO SIGN\n",
                encoding="utf-8",
            )
            out_csv = Path(d) / "sign_vs_data.csv"
            cand_csv = Path(d) / "posted_limits_candidates.csv"
            counts, joined = analyze(trace_dir, out_csv=out_csv, candidates_csv=cand_csv)

            self.assertEqual(len(joined), 4)
            self.assertEqual(counts["sign==class_limit"], 1)
            self.assertEqual(counts["sign<class_limit"], 1)
            self.assertEqual(counts["sign>class_limit"], 1)
            self.assertEqual(counts["sign==osm_maxspeed"], 1)
            self.assertEqual(counts["sign!=osm_maxspeed"], 2)

            with out_csv.open("r", encoding="utf-8", newline="") as f:
                rows = list(csv.DictReader(f))
            self.assertEqual(len(rows), 4)
            self.assertEqual(rows[0]["way_id"], "101")
            self.assertEqual(rows[0]["class_limit"], "100")
            self.assertEqual(rows[0]["osm_maxspeed"], "70")

            with cand_csv.open("r", encoding="utf-8", newline="") as f:
                cands = list(csv.DictReader(f))
            self.assertEqual([(c["way_id"], c["limit"]) for c in cands], [("101", "80"), ("102", "90"), ("103", "90")])


if __name__ == "__main__":
    unittest.main()
