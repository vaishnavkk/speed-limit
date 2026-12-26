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


MORTH_FIXTURE = {
    "jurisdiction": "India (MoRTH National Baseline)",
    "verified": True,
    "limits": {
        "EXPRESSWAY": 120,
        "NH_4_PLUS_LANE": 100,
        "NH_OTHER": 70,
        "SH_4_LANE": 100,
        "SH_OTHER": 70,
        "MDR": 70,
        "OTHER": 70,
        "URBAN": 70,
    },
    "twoWheelerStatus": "verified",
    "twoWheelerLimits": {
        "EXPRESSWAY": 80,
        "NH_4_PLUS_LANE": 80,
        "NH_OTHER": 60,
        "SH_4_LANE": 80,
        "SH_OTHER": 60,
        "MDR": 60,
        "OTHER": 60,
        "URBAN": 60,
    },
    "osmMaxspeedPolicy": "conflict_unknown",
    "sources": [{"notificationNumber": "S.O. 1522(E)", "date": "2018-04-06"}],
}


class BuildDatabaseTest(unittest.TestCase):
    def test_normalize_ref(self):
        self.assertEqual(bd.normalize_ref("NH66"), "NH 66")
        self.assertEqual(bd.normalize_ref("sh-1;NH47"), "SH 1; NH 47")
        self.assertEqual(bd.normalize_ref("NE4"), "NE 4")
        self.assertIsNone(bd.normalize_ref("   "))

    def test_classify_motorway_expressway_rules(self):
        c_oneway = bd.classify_india_way({"highway": "motorway", "oneway": "yes", "lanes": "3", "ref": "NE4"})
        self.assertEqual((c_oneway["type"], c_oneway["total_lanes"], c_oneway["divided"]), ("EXPRESSWAY", 6, True))

        # Divided motorway without explicit lanes tag is still EXPRESSWAY
        c_nolanes = bd.classify_india_way({"highway": "motorway", "oneway": "yes"})
        self.assertEqual((c_nolanes["type"], c_nolanes["total_lanes"], c_nolanes["divided"], c_nolanes["reasons"]), ("EXPRESSWAY", None, True, []))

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
        r1 = bd.resolve_segment("NH", 2, False, False, None, None, kl_rule, "IN-KL")
        self.assertEqual((r1["speed_status"], r1["speed_limit_kmh"], r1["road_class"], r1["rule_basis"], r1["verified"]), ("known", 90, "NH_OTHER", "state_gazette", True))

        r2 = bd.resolve_segment("NH", 4, True, False, 100, None, kl_rule, "IN-KL")
        self.assertEqual((r2["speed_status"], r2["speed_limit_kmh"], r2["reason"], r2["rule_basis"]), ("not_known", None, "no verified sign data", "not_known"))

        r3 = bd.resolve_segment("NH", 4, True, False, None, 100, kl_rule, "IN-KL")
        self.assertEqual((r3["speed_status"], r3["speed_limit_kmh"], r3["rule_basis"]), ("known", 100, "state_gazette"))

        r4 = bd.resolve_segment("NH", 2, False, True, None, None, kl_rule, "IN-KL")
        self.assertEqual((r4["speed_status"], r4["speed_limit_kmh"]), ("known", 50))

        r5 = bd.resolve_segment("NH", 2, False, False, 70, None, kl_rule, "IN-KL")
        self.assertEqual((r5["speed_status"], r5["speed_limit_kmh"], r5["rule_basis"]), ("known", 70, "signed_osm"))

    def test_resolve_morth_default_and_corridors_and_tn(self):
        rj_rule = {"jurisdiction": "Rajasthan", "verified": False, "status": "not_known", "morthDefaultApplies": True, "limits": {}}
        # Expressways resolve to 120 under MoRTH even when lanes is omitted
        r_exp = bd.resolve_segment("EXPRESSWAY", None, True, None, None, None, rj_rule, "IN-RJ", morth_rule=MORTH_FIXTURE)
        self.assertEqual((r_exp["speed_status"], r_exp["speed_limit_kmh"], r_exp["rule_basis"], r_exp["verified"]), ("known", 120, "morth_national_default", True))

        # <4-lane NH under MoRTH has NH_OTHER == URBAN == 70 -> resolves to 70 even with in_urban=None
        r_nh2 = bd.resolve_segment("NH", 2, False, None, None, None, rj_rule, "IN-RJ", morth_rule=MORTH_FIXTURE)
        self.assertEqual((r_nh2["speed_status"], r_nh2["speed_limit_kmh"], r_nh2["rule_basis"]), ("known", 70, "morth_national_default"))

        # 4-lane NH under MoRTH outside mapped municipal polygons (in_urban=None) resolves to 100 with city-limit disclosure
        r_nh4_unk = bd.resolve_segment("NH", 4, True, None, None, None, rj_rule, "IN-RJ", morth_rule=MORTH_FIXTURE)
        self.assertEqual((r_nh4_unk["speed_status"], r_nh4_unk["speed_limit_kmh"], r_nh4_unk["road_class"], r_nh4_unk["rule_basis"]), ("known", 100, "NH_4_PLUS_LANE", "morth_national_default"))
        self.assertIn("outside mapped municipal limits", r_nh4_unk["source_rule"])

        # Undivided NH with missing lanes cannot be 4-lane+ divided -> resolves to NH_OTHER (70 km/h under MoRTH)
        r_nh_undiv_nolanes = bd.resolve_segment("NH", None, False, None, None, None, rj_rule, "IN-RJ", morth_rule=MORTH_FIXTURE)
        self.assertEqual((r_nh_undiv_nolanes["speed_status"], r_nh_undiv_nolanes["speed_limit_kmh"], r_nh_undiv_nolanes["road_class"], r_nh_undiv_nolanes["rule_basis"]), ("known", 70, "NH_OTHER", "morth_national_default"))

        # Divided NH with missing lanes uses conservative MoRTH baseline ceiling (70 km/h), never guesses 100
        r_nh_div_nolanes = bd.resolve_segment("NH", None, True, None, None, None, rj_rule, "IN-RJ", morth_rule=MORTH_FIXTURE)
        self.assertEqual((r_nh_div_nolanes["speed_status"], r_nh_div_nolanes["speed_limit_kmh"], r_nh_div_nolanes["road_class"], r_nh_div_nolanes["rule_basis"]), ("known", 70, "NH_OTHER", "morth_national_default"))
        self.assertIn("lanes untagged", r_nh_div_nolanes["source_rule"])

        # 2W follows identical MoRTH S.O. 1522(E) logic (80 on 4-lane+ divided outside cities, 60 otherwise)
        b_nh4 = bd.resolve_bike_segment("NH", 4, True, None, "NH_4_PLUS_LANE", rj_rule, "IN-RJ", morth_rule=MORTH_FIXTURE)
        self.assertEqual((b_nh4["bike_status"], b_nh4["bike_limit_kmh"], b_nh4["bike_rule_basis"]), ("known", 80, "morth_default"))
        b_nh_div_nolanes = bd.resolve_bike_segment("NH", None, True, None, None, rj_rule, "IN-RJ", morth_rule=MORTH_FIXTURE)
        self.assertEqual((b_nh_div_nolanes["bike_status"], b_nh_div_nolanes["bike_limit_kmh"], b_nh_div_nolanes["bike_rule_basis"]), ("known", 60, "morth_default"))
        b_nh_undiv_nolanes = bd.resolve_bike_segment("NH", None, False, None, None, rj_rule, "IN-RJ", morth_rule=MORTH_FIXTURE)
        self.assertEqual((b_nh_undiv_nolanes["bike_status"], b_nh_undiv_nolanes["bike_limit_kmh"], b_nh_undiv_nolanes["bike_rule_basis"]), ("known", 60, "morth_default"))

        # 4-lane NH inside OSM urban polygon resolves to URBAN=70 under MoRTH
        r_nh4_urb = bd.resolve_segment("NH", 4, True, True, None, None, rj_rule, "IN-RJ", morth_rule=MORTH_FIXTURE)
        self.assertEqual((r_nh4_urb["speed_status"], r_nh4_urb["speed_limit_kmh"], r_nh4_urb["road_class"], r_nh4_urb["rule_basis"]), ("known", 70, "URBAN", "morth_national_default"))

        # Special corridors
        up_rule = {"jurisdiction": "Uttar Pradesh", "verified": False, "status": "partial_verified", "morthDefaultApplies": True, "limits": {}}
        r_yamuna = bd.resolve_segment(
            "EXPRESSWAY", 6, True, None, 100, None, up_rule, "IN-UP", morth_rule=MORTH_FIXTURE,
            tags={"highway": "motorway", "oneway": "yes"}, name="Yamuna Expressway",
        )
        self.assertEqual((r_yamuna["speed_status"], r_yamuna["speed_limit_kmh"], r_yamuna["rule_basis"]), ("known", 100, "corridor_order"))

        ka_rule = {"jurisdiction": "Karnataka", "verified": False, "status": "partial_verified", "morthDefaultApplies": True, "limits": {}}
        r_ka = bd.resolve_segment(
            "NH", 6, True, None, 100, None, ka_rule, "IN-KA", morth_rule=MORTH_FIXTURE,
            tags={"highway": "trunk", "oneway": "yes"}, name="Bengaluru-Mysuru Expressway", ref="NH 275",
        )
        self.assertEqual((r_ka["speed_status"], r_ka["speed_limit_kmh"], r_ka["rule_basis"]), ("known", 100, "corridor_order"))

        # Tamil Nadu has morthDefaultApplies=False -> stays not_known
        tn_rule = {"jurisdiction": "Tamil Nadu", "verified": False, "status": "partial_verified", "morthDefaultApplies": False, "limits": {}}
        r_tn = bd.resolve_segment("NH", 4, True, None, None, None, tn_rule, "IN-TN", morth_rule=MORTH_FIXTURE)
        self.assertEqual((r_tn["speed_status"], r_tn["rule_basis"]), ("not_known", "not_known"))
        self.assertIn("Madras HC", r_tn["reason"])

        # Delhi stretch-specific NH inside urban polygon stays not_known unless posted sign given
        dl_rule = {
            "jurisdiction": "Delhi", "verified": True, "status": "verified_stretch_specific",
            "morthDefaultApplies": False, "limits": {"NH_4_PLUS_LANE": None, "NH_OTHER": None, "URBAN": 50},
            "requireSignEvidence": ["NH_4_PLUS_LANE", "NH_OTHER"], "osmMaxspeedPolicy": "conflict_unknown",
        }
        r_dl = bd.resolve_segment("NH", 4, True, True, 60, None, dl_rule, "IN-DL", morth_rule=MORTH_FIXTURE)
        self.assertEqual((r_dl["speed_status"], r_dl["speed_limit_kmh"], r_dl["rule_basis"]), ("known", 60, "signed_osm"))

        # Signed 25 km/h school/hospital zone MUST be preserved (lower bound is 20 km/h, not 30 km/h)
        r_25 = bd.resolve_segment("NH", 2, False, True, 25, None, dl_rule, "IN-DL", morth_rule=MORTH_FIXTURE)
        self.assertEqual((r_25["speed_status"], r_25["speed_limit_kmh"], r_25["rule_basis"]), ("known", 25, "signed_osm"))

        # Invalid out-of-range OSM maxspeed (< 20 km/h or > 120 km/h) is ignored and falls back to legal ceiling
        r_bad = bd.resolve_segment("NH", 4, True, True, 10, None, dl_rule, "IN-DL", morth_rule=MORTH_FIXTURE)
        self.assertEqual((r_bad["speed_status"], r_bad["speed_limit_kmh"]), ("known", 50))

    def test_osm_urban_polygon_index_splits_inside_and_unknown_outside(self):
        with tempfile.TemporaryDirectory() as d:
            p = Path(d) / "urban.json"
            p.write_text(
                json.dumps({
                    "elements": [{
                        "type": "way",
                        "id": 1,
                        "tags": {"place": "city", "name": "Bhubaneswar"},
                        "geometry": [
                            {"lat": 20.20, "lon": 85.80},
                            {"lat": 20.20, "lon": 85.85},
                            {"lat": 20.25, "lon": 85.85},
                            {"lat": 20.25, "lon": 85.80},
                            {"lat": 20.20, "lon": 85.80},
                        ],
                    }]
                }),
                encoding="utf-8",
            )
            idx = bd.OsmUrbanPolygonIndex.from_overpass_json(p, buffer_m=0.0)
            parts = idx.split_coords([[20.22, 85.82], [20.22, 85.90]])
            self.assertEqual(len(parts), 2)
            self.assertEqual(parts[0][1], True)
            self.assertIsNone(parts[1][1])

            # Metric 200 m buffer in EPSG:7755: ~150 m east (~0.00144 deg lon at 20.22N) is inside; ~300 m east stays outside
            idx_buf = bd.OsmUrbanPolygonIndex.from_overpass_json(p, buffer_m=200.0)
            near_parts = idx_buf.split_coords([[20.21, 85.8514], [20.24, 85.8514]])
            self.assertEqual(len(near_parts), 1)
            self.assertEqual(near_parts[0][1], True)
            far_parts = idx_buf.split_coords([[20.21, 85.8535], [20.24, 85.8535]])
            self.assertEqual(len(far_parts), 1)
            self.assertIsNone(far_parts[0][1])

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
            "speed_limit_kmh": 120, "speed_status": "known", "road_class": "EXPRESSWAY", "reason": None,
            "source_rule": "MoRTH", "rule_basis": "morth_national_default", "verified": True,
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
            (rules_dir / "india_morth.json").write_text(json.dumps(MORTH_FIXTURE), encoding="utf-8")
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
                    "jurisdiction": "Gujarat", "slug": "gujarat", "verified": False,
                    "status": "not_known", "morthDefaultApplies": True, "limits": {},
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
                        "IN-GJ": {"state": "Gujarat", "slug": "gujarat", "elements": [{"id": 2001, "tags": {"highway": "motorway", "oneway": "yes", "ref": "NE1"}, "geometry": [[22.9, 72.6], [22.95, 72.65]]}]},
                    }
                }),
                encoding="utf-8",
            )
            out_dir = root / "out"
            summary = bd.build_database(
                kerala_segments_path=kl_segs,
                kerala_raw_path=kl_raw,
                india_raw_path=india_raw,
                urban_boundaries_path=root / "missing_urban.json",
                rules_dir=rules_dir,
                overrides_path=root / "missing_ov.csv",
                posted_limits_path=root / "missing_pl.csv",
                out_dir=out_dir,
            )
            self.assertEqual(summary["totals"]["segments"], 2)
            self.assertEqual(summary["totals"]["known_segments"], 2)
            kl_gj = json.loads((out_dir / "kerala_roads.geojson").read_text(encoding="utf-8"))
            self.assertEqual(kl_gj["features"][0]["properties"]["speed_limit_kmh"], 80)
            self.assertEqual(kl_gj["features"][0]["properties"]["rule_basis"], "state_gazette")
            in_gj = json.loads((out_dir / "india_major_roads.geojson").read_text(encoding="utf-8"))
            self.assertEqual(in_gj["features"][0]["properties"]["speed_limit_kmh"], 120)
            self.assertEqual(in_gj["features"][0]["properties"]["rule_basis"], "morth_national_default")
            self.assertEqual(len(summary["state_files"]), len(bd.INDIAN_STATES))
            self.assertTrue((out_dir / "states" / "IN-GJ.geojson").exists())

    def test_maharashtra_jharkhand_assam_telangana_and_lakshadweep_rules(self):
        mh_rule = {
            "jurisdiction": "Maharashtra", "slug": "maharashtra", "verified": True, "morthDefaultApplies": False,
            "limits": {"EXPRESSWAY": 100, "NH_4_PLUS_LANE": 90, "NH_OTHER": 70, "SH_4_LANE": 90, "SH_OTHER": 70, "MDR": 60, "OTHER": 60, "URBAN": 60},
            "requireSignEvidence": [], "osmMaxspeedPolicy": "conflict_unknown",
            "sources": [{"notificationNumber": "ADGP(T)/45/Planning/3105/2019", "date": "2019-10-25"}],
        }
        r_mh_nh = bd.resolve_segment("NH", 4, True, False, None, None, mh_rule, "IN-MH")
        self.assertEqual((r_mh_nh["speed_limit_kmh"], r_mh_nh["rule_basis"]), (90, "state_gazette"))
        r_mh_urb_exp = bd.resolve_segment("EXPRESSWAY", 6, True, True, None, None, mh_rule, "IN-MH")
        self.assertEqual((r_mh_urb_exp["speed_limit_kmh"], r_mh_urb_exp["road_class"]), (60, "URBAN"))
        r_mh_sam = bd.resolve_segment(
            "EXPRESSWAY", 6, True, False, 120, None, mh_rule, "IN-MH",
            tags={"highway": "motorway", "oneway": "yes"}, name="Samruddhi Mahamarg",
        )
        self.assertEqual((r_mh_sam["speed_limit_kmh"], r_mh_sam["rule_basis"]), (120, "corridor_order"))
        r_mh_atal = bd.resolve_segment(
            "EXPRESSWAY", 6, True, True, 100, None, mh_rule, "IN-MH",
            tags={"highway": "motorway", "oneway": "yes"}, name="Atal Setu",
        )
        self.assertEqual((r_mh_atal["speed_limit_kmh"], r_mh_atal["rule_basis"]), (100, "corridor_order"))

        jh_rule = {
            "jurisdiction": "Jharkhand", "slug": "jharkhand", "verified": True, "morthDefaultApplies": False,
            "limits": {"EXPRESSWAY": None, "NH_4_PLUS_LANE": 85, "NH_OTHER": 85, "SH_4_LANE": 80, "SH_OTHER": 80, "MDR": 70, "OTHER": 70, "URBAN": 70},
            "requireSignEvidence": [], "osmMaxspeedPolicy": "conflict_unknown",
            "sources": [{"notificationNumber": "PEE-31/2021-Sa.Su.-24", "date": "2022-01-21"}],
        }
        self.assertEqual(bd.resolve_segment("NH", 4, True, False, None, None, jh_rule, "IN-JH")["speed_limit_kmh"], 85)
        self.assertEqual(bd.resolve_segment("SH", 2, False, False, None, None, jh_rule, "IN-JH")["speed_limit_kmh"], 80)
        self.assertEqual(bd.resolve_segment("NH", 4, True, True, None, None, jh_rule, "IN-JH")["speed_limit_kmh"], 70)
        r_jh_outside = bd.resolve_segment("NH", 4, True, None, None, None, jh_rule, "IN-JH")
        self.assertEqual((r_jh_outside["speed_status"], r_jh_outside["speed_limit_kmh"]), ("known", 85))
        self.assertIn("outside mapped municipal limits", r_jh_outside["source_rule"])

        as_rule = {"jurisdiction": "Assam", "slug": "assam", "verified": False, "status": "not_known", "morthDefaultApplies": True, "limits": {}}
        r_as = bd.resolve_segment("SH", 2, False, None, None, None, as_rule, "IN-AS", morth_rule=MORTH_FIXTURE)
        self.assertEqual((r_as["speed_limit_kmh"], r_as["rule_basis"]), (70, "morth_national_default"))

        ts_rule = {
            "jurisdiction": "Telangana", "slug": "telangana", "verified": False, "status": "partial_verified", "morthDefaultApplies": True, "limits": {},
            "specialCorridors": {"GHMC Municipal Limits (Hyderabad)": {"divided_kmh": 60, "undivided_kmh": 50}},
        }
        r_ghmc_div = bd.resolve_segment(
            "NH", 4, True, True, None, None, ts_rule, "IN-TS", morth_rule=MORTH_FIXTURE,
            urban_zone_names={"Greater Hyderabad Municipal Corporation East Zone"},
        )
        self.assertEqual((r_ghmc_div["speed_limit_kmh"], r_ghmc_div["rule_basis"]), (60, "corridor_order"))
        r_ghmc_undiv = bd.resolve_segment(
            "SH", 2, False, True, None, None, ts_rule, "IN-TS", morth_rule=MORTH_FIXTURE,
            urban_zone_names={"Hyderabad"},
        )
        self.assertEqual((r_ghmc_undiv["speed_limit_kmh"], r_ghmc_undiv["rule_basis"]), (50, "corridor_order"))
        # Unverified ORR corridor override must NOT apply; resolves under MoRTH default
        r_orr = bd.resolve_segment(
            "EXPRESSWAY", 8, True, None, 120, None, ts_rule, "IN-TS", morth_rule=MORTH_FIXTURE,
            tags={"highway": "motorway", "oneway": "yes"}, name="Outer Ring Road",
        )
        self.assertEqual((r_orr["speed_limit_kmh"], r_orr["rule_basis"]), (120, "morth_national_default"))

        # Lakshadweep UT roads without NH/SH ref classify as OTHER
        c_ld_main = bd.classify_india_way({"highway": "tertiary"}, state_code="IN-LD")
        self.assertEqual((c_ld_main["type"], c_ld_main["reasons"]), ("OTHER", []))
        c_ld_res = bd.classify_india_way({"highway": "residential"}, state_code="IN-LD")
        self.assertEqual(c_ld_res["type"], "UNKNOWN")
        c_rj_tert = bd.classify_india_way({"highway": "tertiary"}, state_code="IN-RJ")
        self.assertEqual(c_rj_tert["type"], "UNKNOWN")

    def test_sh_ingestion_dedup_per_state_geojson_and_size_limit(self):
        self.assertEqual(bd.MAX_FILE_BYTES, 38 * 1024 * 1024)
        with self.assertRaises(ValueError):
            bd.to_geojson_feature({
                "id": "X", "osm_way_id": 1, "part": 0, "state": "X", "state_code": "IN-LD",
                "ref": None, "name": None, "highway": "tertiary", "road_type": "OTHER",
                "total_lanes": None, "divided": False, "in_urban": None, "maxspeed_osm": None,
                "posted_limit_kmh": None, "speed_limit_kmh": 70, "speed_status": "known",
                "road_class": "OTHER", "reason": None, "source_rule": "MoRTH",
                "rule_basis": "morth_national_default", "verified": True, "length_km": 0.1,
                "coords": [[10.5, float("nan")], [10.6, 72.6]],
            })

        with tempfile.TemporaryDirectory() as d:
            root = Path(d)
            rules_dir = root / "rules"
            (rules_dir / "states").mkdir(parents=True)
            (rules_dir / "india_morth.json").write_text(json.dumps(MORTH_FIXTURE), encoding="utf-8")
            (rules_dir / "states" / "kerala.json").write_text(
                json.dumps({"jurisdiction": "Kerala", "slug": "kerala", "verified": True, "limits": {"SH_OTHER": 80, "URBAN": 50}}),
                encoding="utf-8",
            )
            (rules_dir / "states" / "jharkhand.json").write_text(
                json.dumps({
                    "jurisdiction": "Jharkhand", "slug": "jharkhand", "verified": True, "morthDefaultApplies": False,
                    "limits": {"NH_4_PLUS_LANE": 85, "NH_OTHER": 85, "SH_4_LANE": 80, "SH_OTHER": 80, "MDR": 70, "OTHER": 70, "URBAN": 70},
                }),
                encoding="utf-8",
            )
            (rules_dir / "states" / "lakshadweep.json").write_text(
                json.dumps({"jurisdiction": "Lakshadweep", "slug": "lakshadweep", "verified": False, "status": "not_known", "morthDefaultApplies": True, "limits": {}}),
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
            kl_raw.write_text(json.dumps({"elements": []}), encoding="utf-8")

            india_raw = root / "india_raw.json"
            india_raw.write_text(
                json.dumps({
                    "states": {
                        "IN-JH": {
                            "state": "Jharkhand", "slug": "jharkhand",
                            "elements": [
                                {"id": 3001, "tags": {"highway": "trunk", "ref": "NH 33", "lanes": "2"}, "geometry": [[23.3, 85.3], [23.31, 85.31]]},
                            ],
                        },
                    }
                }),
                encoding="utf-8",
            )
            india_sh = root / "india_sh.json"
            india_sh.write_text(
                json.dumps({
                    "states": {
                        "IN-JH": {
                            "state": "Jharkhand", "slug": "jharkhand",
                            "elements": [
                                # Duplicate NH way 3001 must be deduplicated, SH 3002 ingested
                                {"id": 3001, "tags": {"highway": "trunk", "ref": "NH 33", "lanes": "2"}, "geometry": [[23.3, 85.3], [23.31, 85.31]]},
                                {"id": 3002, "tags": {"highway": "primary", "ref": "SH 2", "lanes": "2"}, "geometry": [[23.4, 85.4], [23.42, 85.42]]},
                            ],
                        },
                        "IN-LD": {
                            "state": "Lakshadweep", "slug": "lakshadweep",
                            "elements": [
                                {"id": 4001, "tags": {"highway": "unclassified"}, "geometry": [[10.56, 72.64], [10.57, 72.65]]},
                            ],
                        },
                    }
                }),
                encoding="utf-8",
            )
            out_dir = root / "out"
            summary = bd.build_database(
                kerala_segments_path=kl_segs,
                kerala_raw_path=kl_raw,
                india_raw_path=india_raw,
                india_sh_path=india_sh,
                urban_boundaries_path=root / "missing_urban.json",
                rules_dir=rules_dir,
                overrides_path=root / "missing_ov.csv",
                posted_limits_path=root / "missing_pl.csv",
                out_dir=out_dir,
            )
            # 1 KL + 2 JH (deduped) + 1 LD = 4 segments
            self.assertEqual(summary["totals"]["segments"], 4)
            jh_gj = json.loads((out_dir / "states" / "IN-JH.geojson").read_text(encoding="utf-8"))
            self.assertEqual(len(jh_gj["features"]), 2)
            ld_gj = json.loads((out_dir / "states" / "IN-LD.geojson").read_text(encoding="utf-8"))
            self.assertEqual(ld_gj["features"][0]["properties"]["road_type"], "OTHER")
            self.assertEqual(ld_gj["features"][0]["properties"]["speed_limit_kmh"], 70)
            # india_major_roads.geojson includes Expressways + NH + SH (so JH NH 3001, JH SH 3002, KL SH 1001)
            major_gj = json.loads((out_dir / "india_major_roads.geojson").read_text(encoding="utf-8"))
            self.assertEqual([f["properties"]["osm_way_id"] for f in major_gj["features"]], [3001, 3002, 1001])
            self.assertEqual(major_gj["features"][0]["properties"]["road_tier"], "nh")
            self.assertEqual(major_gj["features"][1]["properties"]["road_tier"], "sh")
            self.assertEqual(major_gj["features"][2]["properties"]["road_tier"], "sh")

    def test_road_tier_mapping(self):
        self.assertEqual(bd.road_tier_for_type("EXPRESSWAY"), "expressway")
        self.assertEqual(bd.road_tier_for_type("NH"), "nh")
        self.assertEqual(bd.road_tier_for_type("SH"), "sh")
        self.assertEqual(bd.road_tier_for_type("MDR"), "small")
        self.assertEqual(bd.road_tier_for_type("OTHER"), "small")

    def test_resolve_bike_segment_strict_rules(self):
        # Kerala: verified 2W 60 highway / 50 urban, NH/SH urban ambiguous -> not_known
        kl_rule = {
            "jurisdiction": "Kerala", "verified": True, "morthDefaultApplies": False,
            "twoWheelerStatus": "verified",
            "twoWheelerLimits": {"EXPRESSWAY": None, "NH_4_PLUS_LANE": 60, "NH_OTHER": 60, "SH_4_LANE": 60, "SH_OTHER": 60, "MDR": 60, "OTHER": 60, "URBAN": 50},
        }
        b_kl = bd.resolve_bike_segment("NH", 2, False, False, "NH_OTHER", kl_rule, "IN-KL", morth_rule=MORTH_FIXTURE)
        self.assertEqual((b_kl["bike_status"], b_kl["bike_limit_kmh"], b_kl["bike_rule_basis"]), ("known", 60, "state_gazette"))
        b_kl_urb = bd.resolve_bike_segment("NH", 2, False, True, None, kl_rule, "IN-KL", morth_rule=MORTH_FIXTURE)
        self.assertEqual(b_kl_urb["bike_status"], "not_known")

        # Maharashtra: prohibited on Samruddhi, Mumbai-Pune Eway, Atal Setu; non-prohibited MH stays not_known
        mh_rule = {
            "jurisdiction": "Maharashtra", "verified": True, "morthDefaultApplies": False,
            "twoWheelerStatus": "partial_verified",
            "twoWheelerLimits": {"EXPRESSWAY": None, "NH_4_PLUS_LANE": None, "NH_OTHER": None},
        }
        b_sam = bd.resolve_bike_segment(
            "EXPRESSWAY", 6, True, False, "EXPRESSWAY", mh_rule, "IN-MH",
            morth_rule=MORTH_FIXTURE, tags={"highway": "motorway", "oneway": "yes"}, name="Samruddhi Mahamarg",
        )
        self.assertEqual((b_sam["bike_status"], b_sam["bike_limit_kmh"], b_sam["bike_rule_basis"]), ("prohibited", None, "state_corridor"))
        b_atal = bd.resolve_bike_segment(
            "EXPRESSWAY", 6, True, True, "EXPRESSWAY", mh_rule, "IN-MH",
            morth_rule=MORTH_FIXTURE, tags={"highway": "motorway", "oneway": "yes"}, name="Atal Setu",
        )
        self.assertEqual(b_atal["bike_status"], "prohibited")
        b_mh_nh = bd.resolve_bike_segment("NH", 4, True, False, "NH_4_PLUS_LANE", mh_rule, "IN-MH", morth_rule=MORTH_FIXTURE)
        # Outside prohibited expressways, MH falls back to MoRTH S.O. 1522(E) 2W limit (80 on 4L+ divided)
        self.assertEqual((b_mh_nh["bike_status"], b_mh_nh["bike_limit_kmh"], b_mh_nh["bike_rule_basis"]), ("known", 80, "morth_default"))

        # Karnataka NH-275 Bengaluru-Mysuru Expressway prohibited
        ka_rule = {"jurisdiction": "Karnataka", "verified": False, "status": "partial_verified", "morthDefaultApplies": True, "twoWheelerStatus": "partial_verified", "twoWheelerLimits": {}}
        b_ka = bd.resolve_bike_segment(
            "NH", 6, True, False, "NH_4_PLUS_LANE", ka_rule, "IN-KA",
            morth_rule=MORTH_FIXTURE, tags={"highway": "trunk", "oneway": "yes"}, name="Bengaluru-Mysuru Expressway", ref="NH 275",
        )
        self.assertEqual((b_ka["bike_status"], b_ka["bike_rule_basis"]), ("prohibited", "state_corridor"))

        # Telangana GHMC Hyderabad corridor 50/40
        ts_rule = {
            "jurisdiction": "Telangana", "verified": False, "status": "partial_verified", "morthDefaultApplies": True,
            "twoWheelerStatus": "partial_verified",
            "specialCorridors": {"GHMC Municipal Limits (Hyderabad)": {"two_wheeler_divided_kmh": 50, "two_wheeler_undivided_kmh": 40}},
        }
        b_ts = bd.resolve_bike_segment(
            "NH", 4, True, True, "URBAN", ts_rule, "IN-TS",
            morth_rule=MORTH_FIXTURE, urban_zone_names={"Hyderabad"},
        )
        self.assertEqual((b_ts["bike_status"], b_ts["bike_limit_kmh"], b_ts["bike_rule_basis"]), ("known", 50, "state_corridor"))

        # Ladakh Leh Municipal Limits uniform 30 km/h
        la_rule = {
            "jurisdiction": "Ladakh", "verified": False, "status": "partial_verified", "morthDefaultApplies": True,
            "twoWheelerStatus": "partial_verified",
            "specialCorridors": {"Leh Municipal Limits": {"all_motor_vehicles_kmh": 30}},
        }
        b_la = bd.resolve_bike_segment(
            "OTHER", 2, False, True, "URBAN", la_rule, "IN-LA",
            morth_rule=MORTH_FIXTURE, urban_zone_names={"Leh"},
        )
        self.assertEqual((b_la["bike_status"], b_la["bike_limit_kmh"], b_la["bike_rule_basis"]), ("known", 30, "state_corridor"))

        # Unverified state with morthDefaultApplies=True -> MoRTH 2W default (80/60)
        rj_rule = {"jurisdiction": "Rajasthan", "verified": False, "morthDefaultApplies": True, "twoWheelerStatus": "not_known", "twoWheelerLimits": {}}
        b_rj = bd.resolve_bike_segment("NH", 4, True, False, "NH_4_PLUS_LANE", rj_rule, "IN-RJ", morth_rule=MORTH_FIXTURE)
        self.assertEqual((b_rj["bike_status"], b_rj["bike_limit_kmh"], b_rj["bike_rule_basis"]), ("known", 80, "morth_default"))

        # Tamil Nadu (morthDefaultApplies=False) -> stays not_known
        tn_rule = {"jurisdiction": "Tamil Nadu", "verified": False, "morthDefaultApplies": False, "twoWheelerStatus": "not_known", "twoWheelerLimits": {}}
        b_tn = bd.resolve_bike_segment("NH", 4, True, False, "NH_4_PLUS_LANE", tn_rule, "IN-TN", morth_rule=MORTH_FIXTURE)
        self.assertEqual((b_tn["bike_status"], b_tn["bike_limit_kmh"]), ("not_known", None))

    def test_school_zone_index_tags_within_100m(self):
        with tempfile.TemporaryDirectory() as d:
            p = Path(d) / "sz.geojson"
            p.write_text(
                json.dumps({
                    "type": "FeatureCollection",
                    "features": [{
                        "type": "Feature",
                        "geometry": {"type": "Point", "coordinates": [76.2673, 9.9312]},
                        "properties": {"name": "Ernakulam Public School"},
                    }],
                }),
                encoding="utf-8",
            )
            idx = bd.SchoolZoneIndex.from_geojson(p, buffer_m=100.0)
            hit, nm = idx.match_coords([[9.9315, 76.2670], [9.9315, 76.2678]])
            self.assertEqual((hit, nm), (True, "Ernakulam Public School"))
            miss, nm2 = idx.match_coords([[9.9400, 76.2800], [9.9410, 76.2810]])
            self.assertEqual((miss, nm2), (False, None))

            seg = {"coords": [[9.9315, 76.2670], [9.9315, 76.2678]]}
            bd._apply_school_zone_fields(seg, idx, {"schoolZoneLimitKmh": 30})
            self.assertEqual((seg["school_zone"], seg["school_name"], seg["school_zone_limit_kmh"]), (True, "Ernakulam Public School", 30))


if __name__ == "__main__":
    unittest.main()
