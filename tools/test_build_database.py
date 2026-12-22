import json
from pathlib import Path
import sys
import tempfile
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parent))

import build_database as bd


class _FakeResponse:
    def __init__(self, status_code, text, payload=None):
        self.status_code = status_code
        self.text = text
        self._payload = payload

    def json(self):
        return self._payload


class _FakeSession:
    def __init__(self, responses):
        self.responses = list(responses)
        self.calls = []

    def post(self, url, data=None, headers=None, timeout=None):
        self.calls.append(url)
        return self.responses.pop(0)


class BuildDatabaseTest(unittest.TestCase):
    def test_normalize_ref(self):
        self.assertEqual(bd.normalize_ref("NH66"), "NH 66")
        self.assertEqual(bd.normalize_ref("sh-1;NH47"), "SH 1; NH 47")
        self.assertEqual(bd.normalize_ref("NE4"), "NE 4")
        self.assertIsNone(bd.normalize_ref("   "))

    def test_classify_motorway_expressway_rules(self):
        c_oneway = bd.classify_india_way({"highway": "motorway", "oneway": "yes", "lanes": "3", "ref": "NE4"})
        self.assertEqual((c_oneway["type"], c_oneway["total_lanes"], c_oneway["divided"]), ("EXPRESSWAY", 6, True))

        c_div = bd.classify_india_way({"highway": "motorway", "dual_carriageway": "yes", "lanes": "6"})
        self.assertEqual((c_div["type"], c_div["total_lanes"], c_div["divided"]), ("EXPRESSWAY", 6, True))

        # Motorway without oneway/divider confirmation must NOT be guessed as expressway
        c_ambig = bd.classify_india_way({"highway": "motorway", "lanes": "4"})
        self.assertEqual(c_ambig["type"], "UNKNOWN")

        # Link road is never main carriageway
        c_link = bd.classify_india_way({"highway": "motorway_link", "oneway": "yes", "lanes": "2"})
        self.assertEqual(c_link["type"], "UNKNOWN")

    def test_classify_nh_sh_rules(self):
        c_nh = bd.classify_india_way({"highway": "trunk", "ref": "NH 48", "oneway": "yes", "lanes": "2"})
        self.assertEqual((c_nh["type"], c_nh["total_lanes"], c_nh["divided"]), ("NH", 4, True))

        c_twoway = bd.classify_india_way({"highway": "primary", "ref": "NH 183", "lanes": "2"})
        self.assertEqual((c_twoway["type"], c_twoway["total_lanes"], c_twoway["divided"]), ("NH", 2, False))

        c_missing = bd.classify_india_way({"highway": "trunk", "ref": "NH 66"})
        self.assertEqual(c_missing["type"], "NH")
        self.assertIsNone(c_missing["total_lanes"])
        self.assertIn("lanes missing or unparseable", c_missing["reasons"])

    def test_resolve_kerala_rules_strict(self):
        kl_rule = {
            "jurisdiction": "Kerala",
            "verified": True,
            "limits": {"NH_4_PLUS_LANE": 100, "NH_OTHER": 90, "SH_4_LANE": 90, "SH_OTHER": 80, "URBAN": 50},
            "requireSignEvidence": ["NH_4_PLUS_LANE"],
            "osmMaxspeedPolicy": "conflict_unknown",
            "sources": [{"title": "G.O.(P) No.15/2023/Tran"}],
        }
        # Rural 2-lane NH -> 90 known
        r1 = bd.resolve_segment("NH", 2, False, False, None, None, kl_rule, "IN-KL")
        self.assertEqual((r1["speed_status"], r1["speed_limit_kmh"], r1["road_class"], r1["verified"]), ("known", 90, "NH_OTHER", True))

        # Rural 4-lane divided NH without posted sign -> not_known
        r2 = bd.resolve_segment("NH", 4, True, False, 100, None, kl_rule, "IN-KL")
        self.assertEqual((r2["speed_status"], r2["speed_limit_kmh"], r2["reason"]), ("not_known", None, "no verified sign data"))

        # Rural 4-lane divided NH with posted sign -> known 100
        r3 = bd.resolve_segment("NH", 4, True, False, None, 100, kl_rule, "IN-KL")
        self.assertEqual((r3["speed_status"], r3["speed_limit_kmh"]), ("known", 100))

        # Urban NH in Kerala -> not_known
        r4 = bd.resolve_segment("NH", 2, False, True, None, None, kl_rule, "IN-KL")
        self.assertEqual(r4["speed_status"], "not_known")

        # OSM maxspeed disagrees with gazette -> not_known
        r5 = bd.resolve_segment("NH", 2, False, False, 70, None, kl_rule, "IN-KL")
        self.assertEqual((r5["speed_status"], r5["reason"]), ("not_known", "OSM speed tag disagrees with gazette class; unverified"))

    def test_resolve_other_states_never_guesses(self):
        gj_rule = {
            "jurisdiction": "Gujarat",
            "verified": True,
            "limits": {"EXPRESSWAY": 100, "NH_4_PLUS_LANE": 80, "NH_OTHER": 80, "URBAN": 50},
            "requireSignEvidence": [],
            "osmMaxspeedPolicy": "conflict_unknown",
            "sources": [{"notificationNumber": "PT/2019/11/MVD/102014/165/KH", "date": "2019-09-12"}],
        }
        # Expressway in Gujarat resolves cleanly even when in_urban is None
        r_exp = bd.resolve_segment("EXPRESSWAY", 6, True, None, None, None, gj_rule, "IN-GJ")
        self.assertEqual((r_exp["speed_status"], r_exp["speed_limit_kmh"], r_exp["verified"]), ("known", 100, True))

        # NH in Gujarat without urban boundaries stays not_known because URBAN=50 differs from NH=80
        r_nh = bd.resolve_segment("NH", 4, True, None, None, None, gj_rule, "IN-GJ")
        self.assertEqual((r_nh["speed_status"], r_nh["reason"]), ("not_known", "urban status unknown"))

        # Chandigarh UT: entire city jurisdiction -> NH_4_PLUS_LANE=60 resolves
        ch_rule = {
            "jurisdiction": "Chandigarh",
            "verified": True,
            "limits": {"NH_4_PLUS_LANE": 60, "NH_OTHER": 50, "URBAN": 60},
            "requireSignEvidence": [],
            "osmMaxspeedPolicy": "conflict_unknown",
            "sources": [{"notificationNumber": "No. 2/3/57", "date": "2021-04-20"}],
        }
        r_ch = bd.resolve_segment("NH", 4, True, None, None, None, ch_rule, "IN-CH")
        self.assertEqual((r_ch["speed_status"], r_ch["speed_limit_kmh"]), ("known", 60))

        # Unverified state -> never guesses
        rj_rule = {"jurisdiction": "Rajasthan", "verified": False, "status": "not_known", "morthDefaultApplies": True, "limits": {}}
        r_rj = bd.resolve_segment("NH", 4, True, None, None, None, rj_rule, "IN-RJ")
        self.assertEqual((r_rj["speed_status"], r_rj["speed_limit_kmh"], r_rj["verified"]), ("not_known", None, False))

        # Tamil Nadu partial_verified with morthDefaultApplies=False
        tn_rule = {"jurisdiction": "Tamil Nadu", "verified": False, "status": "partial_verified", "morthDefaultApplies": False, "limits": {}}
        r_tn = bd.resolve_segment("NH", 4, True, None, None, None, tn_rule, "IN-TN")
        self.assertIn("Madras HC", r_tn["reason"])

    def test_fetch_overpass_mirror_fallback_and_retry(self):
        session = _FakeSession(
            [
                _FakeResponse(502, "bad gateway"),
                _FakeResponse(200, "<html>error</html>"),
                _FakeResponse(200, '{"elements":[{"id":1}]}', {"elements": [{"id": 1}]}),
            ]
        )
        slept = []
        data = bd.fetch_overpass_with_retries(
            "[out:json];out;",
            mirrors=["https://m1", "https://m2"],
            max_attempts=2,
            backoff_base=1.0,
            session=session,
            sleep_fn=slept.append,
        )
        self.assertEqual(data["elements"], [{"id": 1}])
        self.assertEqual(session.calls, ["https://m1", "https://m2", "https://m1"])
        self.assertEqual(slept, [1.0])

    def test_merge_contiguous_segments_preserves_km(self):
        s1 = {
            "id": "IN-GJ-10-0", "osm_way_id": 10, "part": 0, "state": "Gujarat", "state_code": "IN-GJ",
            "ref": "NE 1", "name": "Ahmedabad-Vadodara", "highway": "motorway", "road_type": "EXPRESSWAY",
            "total_lanes": 4, "divided": True, "in_urban": None, "maxspeed_osm": None, "posted_limit_kmh": None,
            "speed_limit_kmh": 100, "speed_status": "known", "road_class": "EXPRESSWAY", "reason": None,
            "source_rule": "Gujarat", "verified": True,
            "length_km": round(bd.coords_length_km([[22.9, 72.6], [22.95, 72.65]]), 4),
            "coords": [[22.9, 72.6], [22.95, 72.65]],
        }
        s2 = dict(s1, id="IN-GJ-11-0", osm_way_id=11, coords=[[22.95, 72.65], [23.0, 72.7]])
        s2["length_km"] = round(bd.coords_length_km(s2["coords"]), 4)
        merged = bd.merge_contiguous_segments([s1, s2], tolerance=0.0001)
        self.assertEqual(len(merged), 1)
        self.assertAlmostEqual(merged[0]["length_km"], s1["length_km"] + s2["length_km"], places=2)

    def test_end_to_end_build_database_on_fixtures(self):
        with tempfile.TemporaryDirectory() as d:
            root = Path(d)
            rules_dir = root / "rules"
            (rules_dir / "states").mkdir(parents=True)
            (rules_dir / "india_morth.json").write_text('{"verified": true, "limits": {}}', encoding="utf-8")
            (rules_dir / "states" / "kerala.json").write_text(
                json.dumps({
                    "jurisdiction": "Kerala", "slug": "kerala", "verified": True,
                    "limits": {"NH_4_PLUS_LANE": 100, "NH_OTHER": 90, "SH_4_LANE": 90, "SH_OTHER": 80, "URBAN": 50},
                    "requireSignEvidence": ["NH_4_PLUS_LANE"], "osmMaxspeedPolicy": "conflict_unknown",
                    "sources": [{"title": "G.O.(P) No.15/2023/Tran"}],
                }),
                encoding="utf-8",
            )
            (rules_dir / "states" / "gujarat.json").write_text(
                json.dumps({
                    "jurisdiction": "Gujarat", "slug": "gujarat", "verified": True,
                    "limits": {"EXPRESSWAY": 100, "NH_4_PLUS_LANE": 80, "NH_OTHER": 80, "URBAN": 50},
                    "requireSignEvidence": [], "osmMaxspeedPolicy": "conflict_unknown",
                    "sources": [{"notificationNumber": "PT/2019", "date": "2019-09-12"}],
                }),
                encoding="utf-8",
            )

            kl_segs = root / "segments.jsonl"
            kl_segs.write_text(
                json.dumps({
                    "id": 1001, "ref": "SH 1", "type": "SH", "total_lanes": 2, "divided": False,
                    "maxspeed": None, "posted": None, "in_urban": False, "part": 0,
                    "coords": [[9.5, 76.5], [9.52, 76.52]],
                }) + "\n",
                encoding="utf-8",
            )
            kl_raw = root / "kerala_raw.json"
            kl_raw.write_text(
                json.dumps({"elements": [{"type": "way", "id": 1001, "tags": {"highway": "primary", "ref": "SH 1", "name": "MC Road"}}]}),
                encoding="utf-8",
            )
            india_raw = root / "india_raw.json"
            india_raw.write_text(
                json.dumps({
                    "states": {
                        "IN-KL": {"state": "Kerala", "slug": "kerala", "elements": [{"id": 1001, "tags": {"highway": "primary", "ref": "SH 1"}, "geometry": [[9.5, 76.5], [9.52, 76.52]]}]},
                        "IN-GJ": {"state": "Gujarat", "slug": "gujarat", "elements": [{"id": 2001, "tags": {"highway": "motorway", "oneway": "yes", "lanes": "2", "ref": "NE1"}, "geometry": [[22.9, 72.6], [22.95, 72.65]]}]},
                    }
                }),
                encoding="utf-8",
            )
            out_dir = root / "out"
            summary = bd.build_database(
                kerala_segments_path=kl_segs,
                kerala_raw_path=kl_raw,
                india_raw_path=india_raw,
                rules_dir=rules_dir,
                overrides_path=root / "missing_ov.csv",
                posted_limits_path=root / "missing_pl.csv",
                out_dir=out_dir,
            )
            self.assertEqual(summary["totals"]["segments"], 2)
            self.assertEqual(summary["totals"]["known_segments"], 2)
            kl_gj = json.loads((out_dir / "kerala_roads.geojson").read_text(encoding="utf-8"))
            self.assertEqual(len(kl_gj["features"]), 1)
            self.assertEqual(kl_gj["features"][0]["properties"]["speed_limit_kmh"], 80)
            in_gj = json.loads((out_dir / "india_major_roads.geojson").read_text(encoding="utf-8"))
            self.assertEqual(len(in_gj["features"]), 1)
            self.assertEqual(in_gj["features"][0]["properties"]["speed_limit_kmh"], 100)


if __name__ == "__main__":
    unittest.main()
