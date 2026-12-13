import csv
import json
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from top_unknown import analyze


class TopUnknownTest(unittest.TestCase):
    def test_filters_groups_and_ranks_rural_nh_sh_without_lanes(self):
        with tempfile.TemporaryDirectory() as d:
            seg_path = Path(d) / "segments.jsonl"
            out_csv = Path(d) / "top_unknown_ways.csv"
            records = [
                # Kept: rural NH, total_lanes=None, split into 2 parts
                {"id": 10, "ref": "NH 66", "type": "NH", "total_lanes": None, "divided": False, "in_urban": False, "part": 0, "coords": [[10.0, 76.0], [10.05, 76.0]]},
                {"id": 10, "ref": "NH 66", "type": "NH", "total_lanes": None, "divided": False, "in_urban": False, "part": 1, "coords": [[10.05, 76.0], [10.1, 76.0]]},
                # Kept: rural SH, shorter
                {"id": 20, "ref": "SH 1", "type": "SH", "total_lanes": None, "divided": False, "in_urban": False, "part": 0, "coords": [[10.0, 76.1], [10.02, 76.1]]},
                # Excluded: urban
                {"id": 30, "ref": "NH 544", "type": "NH", "total_lanes": None, "divided": False, "in_urban": True, "part": 0, "coords": [[10.0, 76.2], [10.5, 76.2]]},
                # Excluded: has lanes
                {"id": 40, "ref": "NH 66", "type": "NH", "total_lanes": 4, "divided": True, "in_urban": False, "part": 0, "coords": [[10.0, 76.3], [10.5, 76.3]]},
            ]
            seg_path.write_text("\n".join(json.dumps(r) for r in records) + "\n", encoding="utf-8")

            total_km, top_refs, top_rows = analyze(seg_path, out_csv)
            self.assertEqual([r["way_id"] for r in top_rows], [10, 20])
            self.assertAlmostEqual(total_km, sum(r["km"] for r in top_rows), places=1)
            self.assertEqual(top_refs[0][0], "NH 66")
            with out_csv.open("r", encoding="utf-8") as f:
                csv_rows = list(csv.DictReader(f))
            self.assertEqual(len(csv_rows), 2)
            self.assertEqual(csv_rows[0]["osm_url"], "https://www.openstreetmap.org/way/10")


if __name__ == "__main__":
    unittest.main()
