import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from classify import build, classify_way, parse_lanes, parse_refs

FIXTURE = Path(__file__).resolve().parent.parent / "data" / "fixtures" / "overpass_sample.json"


class ClassifyTest(unittest.TestCase):
    def test_refs_normalised(self):
        self.assertEqual(parse_refs("NH66"), {"NH 66"})
        self.assertEqual(parse_refs("nh-544;SH 1; Kochi bypass"), {"NH 544", "SH 1"})
        self.assertEqual(parse_refs("MDR 3"), set())

    def test_lanes_plain_integer_only(self):
        self.assertEqual(parse_lanes("2"), 2)
        self.assertIsNone(parse_lanes("2;3"))
        self.assertIsNone(parse_lanes(None))

    def test_oneway_nh_is_divided_and_doubled(self):
        c = classify_way({"highway": "trunk", "ref": "NH 66", "oneway": "yes", "lanes": "3"})
        self.assertEqual((c["type"], c["total_lanes"], c["divided"]), ("NH", 6, True))

    def test_twoway_nh_two_lanes(self):
        c = classify_way({"highway": "primary", "ref": "NH 544", "lanes": "2"})
        self.assertEqual((c["type"], c["total_lanes"], c["divided"]), ("NH", 2, False))

    def test_missing_lanes_stays_unknown(self):
        c = classify_way({"highway": "primary", "ref": "NH 544"})
        self.assertIsNone(c["total_lanes"])
        self.assertTrue(c["reasons"])

    def test_sh1_is_plain_sh(self):
        self.assertEqual(classify_way({"highway": "secondary", "ref": "SH 1", "lanes": "2"})["type"], "SH")

    def test_other_sh(self):
        self.assertEqual(classify_way({"highway": "secondary", "ref": "SH 22", "lanes": "2"})["type"], "SH")

    def test_nh_and_sh_together_is_unknown(self):
        self.assertEqual(classify_way({"highway": "primary", "ref": "NH 66;SH 12"})["type"], "UNKNOWN")

    def test_link_roundabout_and_no_ref_are_unknown(self):
        self.assertEqual(classify_way({"highway": "trunk_link", "ref": "NH 66"})["type"], "UNKNOWN")
        self.assertEqual(classify_way({"highway": "trunk", "ref": "NH 66", "junction": "roundabout"})["type"], "UNKNOWN")
        self.assertEqual(classify_way({"highway": "primary"})["type"], "UNKNOWN")

    def test_build_writes_files(self):
        with tempfile.TemporaryDirectory() as d:
            report = build(FIXTURE, d)
            self.assertTrue((Path(d) / "segments.jsonl").exists())
            self.assertIn("complete_facts: 2", report)

    def test_oneway_minus_one_reverses_coords(self):
        with tempfile.TemporaryDirectory() as d:
            raw = Path(d) / "raw.json"
            raw.write_text(
                '{"elements":[{"type":"way","id":99,"tags":{"highway":"trunk","ref":"NH 66","oneway":"-1","lanes":"2"},'
                '"geometry":[{"lat":10.0,"lon":76.0},{"lat":10.1,"lon":76.1}]}]}',
                encoding="utf-8",
            )
            out_dir = Path(d) / "out"
            build(raw, out_dir)
            import json
            rec = json.loads((out_dir / "segments.jsonl").read_text(encoding="utf-8").strip())
            self.assertEqual(rec["coords"], [[10.1, 76.1], [10.0, 76.0]])
            self.assertTrue(rec["divided"])
            self.assertEqual(rec["total_lanes"], 4)


if __name__ == "__main__":
    unittest.main()
