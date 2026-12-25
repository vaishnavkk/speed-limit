import json
from pathlib import Path
import sys
import tempfile
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parent))

import fetch_school_zones as fsz


class _FakeResp:
    def __init__(self, status_code, text, payload=None):
        self.status_code = status_code
        self.text = text
        self._payload = payload

    def json(self):
        return self._payload


class _FakeSession:
    def __init__(self, responses):
        self.responses = list(responses)
        self.calls = 0

    def post(self, url, data=None, headers=None, timeout=None):
        idx = self.calls
        self.calls += 1
        return self.responses[idx % len(self.responses)]


class FetchSchoolZonesTest(unittest.TestCase):
    def test_element_to_record_point_and_linestring(self):
        line_el = {
            "type": "way",
            "id": 101,
            "tags": {"hazard": "school_zone", "name": "St. Marys School Zone"},
            "geometry": [{"lat": 9.9312, "lon": 76.2673}, {"lat": 9.9322, "lon": 76.2683}],
        }
        rec = fsz.element_to_school_zone_record(line_el, state_code="IN-KL")
        self.assertEqual(rec["geom_type"], "LineString")
        self.assertEqual(rec["source"], "osm:hazard=school_zone")
        self.assertEqual(rec["state_code"], "IN-KL")

        node_el = {
            "type": "node",
            "id": 202,
            "lat": 23.3441,
            "lon": 85.3096,
            "tags": {"amenity": "school", "name": "DAV Ranchi"},
        }
        nrec = fsz.element_to_school_zone_record(node_el, state_code="IN-JH")
        self.assertEqual(nrec["geom_type"], "Point")
        self.assertEqual(nrec["coords"], [85.3096, 23.3441])
        self.assertEqual(nrec["source"], "osm:amenity=school")

    def test_build_geojson_uses_only_official_numeric_school_zone_limits(self):
        morth = {"schoolZoneNote": "MoRTH default note"}
        state_rules = {
            "kerala": {"schoolZoneLimitKmh": 30, "schoolZoneNote": "Kerala 30 km/h note"},
            "maharashtra": {"schoolZoneLimitKmh": None, "schoolZoneNote": "MH follow posted signs"},
        }
        cache_data = {
            "elements": [
                {"osm_type": "node", "osm_id": 1, "name": "KL School", "state_code": "IN-KL", "source": "osm:amenity=school", "geom_type": "Point", "coords": [76.27, 9.93]},
                {"osm_type": "node", "osm_id": 2, "name": "MH School", "state_code": "IN-MH", "source": "osm:amenity=school", "geom_type": "Point", "coords": [72.87, 19.07]},
            ]
        }
        fc = fsz.build_school_zones_geojson(cache_data, morth, state_rules)
        self.assertEqual(len(fc["features"]), 2)
        kl_p = fc["features"][0]["properties"]
        mh_p = fc["features"][1]["properties"]
        self.assertEqual(kl_p["school_zone_limit_kmh"], 30)
        self.assertEqual(kl_p["school_zone_status"], "verified_limit")
        self.assertIsNone(mh_p["school_zone_limit_kmh"])
        self.assertEqual(mh_p["school_zone_status"], "sign_governed")

    def test_fetch_school_zones_caches_and_dedupes(self):
        payload = {
            "elements": [
                {"type": "node", "id": 55, "lat": 30.73, "lon": 76.78, "tags": {"hazard": "school_zone", "name": "Sector 16 School"}},
            ]
        }
        sess = _FakeSession([_FakeResp(200, json.dumps(payload), payload)])
        with tempfile.TemporaryDirectory() as d:
            cache = Path(d) / "sz.json"
            data = fsz.fetch_school_zones(cache_path=cache, mirrors=["https://m1"], session=sess, polite_delay=0, sleep_fn=lambda _: None)
            self.assertTrue(cache.exists())
            # Deduped by (osm_type, osm_id)
            self.assertEqual(len(data["elements"]), 1)


if __name__ == "__main__":
    unittest.main()
