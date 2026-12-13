import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from classify import (
    apply_override,
    apply_posted_limit,
    build,
    classify_way,
    load_overrides,
    load_posted_limits,
    parse_lanes,
    parse_maxspeed,
    parse_refs,
)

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

    def test_override_sets_lanes_and_divided_and_drops_reason(self):
        with tempfile.TemporaryDirectory() as d:
            raw = Path(d) / "raw.json"
            raw.write_text(
                '{"elements":[{"type":"way","id":123,"tags":{"highway":"primary","ref":"NH 66"},'
                '"geometry":[{"lat":10.0,"lon":76.0},{"lat":10.01,"lon":76.0}]}]}',
                encoding="utf-8",
            )
            ov = Path(d) / "lanes_overrides.csv"
            ov.write_text(
                "way_id,total_lanes,divided,note,checked_date\n"
                "123,4,true,checked aerial,2026-12-13\n",
                encoding="utf-8",
            )
            out_dir = Path(d) / "out"
            report = build(raw, out_dir, overrides_path=ov)
            import json
            rec = json.loads((out_dir / "segments.jsonl").read_text(encoding="utf-8").strip())
            self.assertEqual(rec["type"], "NH")
            self.assertEqual(rec["total_lanes"], 4)
            self.assertTrue(rec["divided"])
            self.assertIn("complete_facts: 1", report)
            self.assertNotIn("lanes missing", report)

    def test_override_never_changes_type(self):
        c = classify_way({"highway": "trunk_link", "ref": "NH 66"})
        updated = apply_override(c, 555, {555: (2, False)})
        self.assertEqual(updated["type"], "UNKNOWN")
        self.assertEqual(updated["total_lanes"], 2)
        self.assertFalse(updated["divided"])

    def test_parse_maxspeed_variants(self):
        self.assertEqual(parse_maxspeed("80"), 80)
        self.assertEqual(parse_maxspeed(" 100 km/h "), 100)
        self.assertIsNone(parse_maxspeed("IN:urban"))
        self.assertIsNone(parse_maxspeed("60 @ (06:00-22:00)"))
        self.assertIsNone(parse_maxspeed("45;80"))
        self.assertIsNone(parse_maxspeed("50 mph"))
        self.assertIsNone(parse_maxspeed(None))

    def test_classify_ignores_maxspeed_hgv_and_conditional(self):
        c = classify_way({
            "highway": "trunk",
            "ref": "NH 66",
            "oneway": "yes",
            "lanes": "2",
            "maxspeed:hgv": "60",
            "maxspeed:conditional": "50 @ wet",
        })
        self.assertIsNone(c["maxspeed"])

    def test_build_outputs_maxspeed_and_posted_separately(self):
        with tempfile.TemporaryDirectory() as d:
            raw = Path(d) / "raw.json"
            raw.write_text(
                '{"elements":['
                '{"type":"way","id":101,"tags":{"highway":"trunk","ref":"NH 66","oneway":"yes","lanes":"2","maxspeed":"80 km/h"},'
                '"geometry":[{"lat":10.0,"lon":76.0},{"lat":10.01,"lon":76.0}]},'
                '{"type":"way","id":102,"tags":{"highway":"trunk","ref":"NH 66","oneway":"yes","lanes":"2"},'
                '"geometry":[{"lat":10.01,"lon":76.0},{"lat":10.02,"lon":76.0}]},'
                '{"type":"way","id":103,"tags":{"highway":"primary","ref":"NH 544","lanes":"2","maxspeed":"IN:urban"},'
                '"geometry":[{"lat":10.02,"lon":76.0},{"lat":10.03,"lon":76.0}]}'
                ']}',
                encoding="utf-8",
            )
            pl = Path(d) / "posted_limits.csv"
            pl.write_text(
                "way_id,limit,note,checked_date\n"
                "101,90,sign says 90 despite OSM 80,2026-12-13\n"
                "102,100,verified sign on NH66,2026-12-13\n",
                encoding="utf-8",
            )
            out_dir = Path(d) / "out"
            build(raw, out_dir, overrides_path=None, posted_limits_path=pl)
            import json
            recs = [json.loads(ln) for ln in (out_dir / "segments.jsonl").read_text(encoding="utf-8").splitlines()]
            by_id = {r["id"]: r for r in recs}
            self.assertEqual(by_id[101]["maxspeed"], 80)
            self.assertEqual(by_id[101]["posted"], 90)
            self.assertIsNone(by_id[102]["maxspeed"])
            self.assertEqual(by_id[102]["posted"], 100)
            self.assertIsNone(by_id[103]["maxspeed"])
            self.assertIsNone(by_id[103]["posted"])


if __name__ == "__main__":
    unittest.main()
