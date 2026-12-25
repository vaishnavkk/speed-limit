import json
from pathlib import Path
import sys
import tempfile
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parent))

import fetch_india_all as fa  # noqa: E402


class _FakeResponse:
    def __init__(self, status_code: int, text: str, payload=None):
        self.status_code = status_code
        self.text = text
        self._payload = payload

    def json(self):
        return self._payload


class _FakeSession:
    def __init__(self, handler):
        self._handler = handler
        self.calls: list[tuple[str, str]] = []

    def post(self, url, data=None, headers=None, timeout=None):
        query = (data or {}).get("data", "")
        self.calls.append((url, query))
        return self._handler(url, query)


class FetchIndiaAllTest(unittest.TestCase):
    def test_query_builders(self):
        sh_q = fa.build_overpass_sh_query("IN-MH")
        self.assertIn('area["ISO3166-2"="IN-MH"]["admin_level"="4"]->.st;', sh_q)
        self.assertIn('["highway"~"^(trunk|primary|secondary|tertiary)$"]', sh_q)
        self.assertIn('SH[\\\\s-]*[0-9]+', sh_q)

        ut_q = fa.build_overpass_ut_roads_query("IN-LD")
        self.assertIn('area["ISO3166-2"="IN-LD"]["admin_level"="4"]->.st;', ut_q)
        self.assertIn('["highway"~"^(primary|secondary|tertiary|unclassified|residential)$"]', ut_q)

        urb_q = fa.build_overpass_state_urban_query("IN-OD")
        self.assertIn('area["ISO3166-2"="IN-OD"]["admin_level"="4"]->.st;', urb_q)
        self.assertIn('["admin_level"="8"]', urb_q)
        self.assertIn('["place"~"^(city|town)$"]', urb_q)

    def test_fetch_overpass_with_stats_retries_and_fallback(self):
        responses = [
            _FakeResponse(429, "rate limited"),
            _FakeResponse(200, "<html>gateway timeout</html>"),
            _FakeResponse(200, '{"elements":[{"id":42}]}', {"elements": [{"id": 42}]}),
        ]
        session = _FakeSession(lambda url, q: responses.pop(0))
        slept: list[float] = []
        data, retries, mirror = fa.fetch_overpass_with_stats(
            "[out:json];out;",
            mirrors=["https://m1", "https://m2"],
            max_attempts=2,
            backoff_base=1.5,
            session=session,
            sleep_fn=slept.append,
        )
        self.assertEqual(data["elements"], [{"id": 42}])
        self.assertEqual(retries, 2)
        self.assertEqual(mirror, "https://m1")
        self.assertEqual(slept, [1.5])
        self.assertEqual([u for u, _ in session.calls], ["https://m1", "https://m2", "https://m1"])

    def test_fetch_overpass_with_stats_raises_when_exhausted(self):
        session = _FakeSession(lambda url, q: _FakeResponse(503, "unavailable"))
        slept: list[float] = []
        with self.assertRaises(RuntimeError):
            fa.fetch_overpass_with_stats(
                "[out:json];out;",
                mirrors=["https://m1"],
                max_attempts=2,
                backoff_base=1.0,
                session=session,
                sleep_fn=slept.append,
            )
        self.assertEqual(slept, [1.0])

    def test_incremental_caching_and_lakshadweep_ut_fallback(self):
        states = {
            "IN-KL": ("Kerala", "kerala"),
            "IN-LD": ("Lakshadweep", "lakshadweep"),
            "IN-MH": ("Maharashtra", "maharashtra"),
        }
        major_data = {
            "states": {
                "IN-KL": {"state": "Kerala", "slug": "kerala", "elements": [{"id": 1, "tags": {"ref": "NH 66"}, "geometry": [[9.0, 76.0], [9.1, 76.1]]}]},
                "IN-LD": {"state": "Lakshadweep", "slug": "lakshadweep", "elements": []},
                "IN-MH": {"state": "Maharashtra", "slug": "maharashtra", "elements": [{"id": 2, "tags": {"ref": "NH 48"}, "geometry": [[19.0, 72.8], [19.1, 72.9]]}]},
            }
        }

        def handler(url, query):
            if "IN-LD" in query and "unclassified|residential" in query:
                return _FakeResponse(
                    200,
                    "{}",
                    {
                        "elements": [
                            {
                                "type": "way",
                                "id": 9001,
                                "tags": {"highway": "secondary", "name": "Kavaratti Main Rd"},
                                "geometry": [{"lat": 10.56, "lon": 72.64}, {"lat": 10.57, "lon": 72.65}],
                            }
                        ]
                    },
                )
            if "IN-LD" in query:
                return _FakeResponse(200, "{}", {"elements": []})
            if "IN-MH" in query:
                return _FakeResponse(
                    200,
                    "{}",
                    {
                        "elements": [
                            {
                                "type": "way",
                                "id": 5001,
                                "tags": {"highway": "primary", "ref": "SH 42"},
                                "geometry": [{"lat": 18.5, "lon": 73.8}, {"lat": 18.6, "lon": 73.9}],
                            },
                            {
                                "type": "way",
                                "id": 5001,
                                "tags": {"highway": "primary", "ref": "SH 42"},
                                "geometry": [{"lat": 18.5, "lon": 73.8}, {"lat": 18.6, "lon": 73.9}],
                            },
                        ]
                    },
                )
            raise AssertionError(f"Unexpected query: {query}")

        with tempfile.TemporaryDirectory() as tmp:
            sh_path = Path(tmp) / "india_state_highways.json"
            # Pre-populate IN-KL in cache to verify resume skips cached states
            sh_path.write_text(
                json.dumps(
                    {
                        "states": {
                            "IN-KL": {
                                "state": "Kerala",
                                "slug": "kerala",
                                "query_mode": "state_highways",
                                "retries": 0,
                                "elements": [{"id": 101, "tags": {"highway": "primary", "ref": "SH 1"}, "geometry": [[9.5, 76.5], [9.6, 76.6]]}],
                            }
                        }
                    }
                ),
                encoding="utf-8",
            )
            session = _FakeSession(handler)
            res, report = fa.fetch_india_state_highways(
                sh_path,
                major_roads_data=major_data,
                states=states,
                mirrors=["https://m1"],
                polite_delay=0.0,
                session=session,
                sleep_fn=lambda _: None,
            )

            self.assertEqual(len(session.calls), 3)  # IN-LD SH (0) + IN-LD UT fallback (1) + IN-MH SH (1)
            self.assertTrue(report["IN-KL"]["cached"])
            self.assertEqual(report["IN-KL"]["ways"], 1)
            self.assertEqual(report["IN-LD"]["query_mode"], "ut_main_roads")
            self.assertEqual(report["IN-LD"]["ways"], 1)
            self.assertEqual(report["IN-MH"]["query_mode"], "state_highways")
            self.assertEqual(report["IN-MH"]["ways"], 1)  # deduplicated
            saved = json.loads(sh_path.read_text(encoding="utf-8"))
            self.assertEqual(saved["states"]["IN-LD"]["elements"][0]["id"], 9001)
            self.assertEqual(res["states"]["IN-MH"]["elements"][0]["geometry"], [[18.5, 73.8], [18.6, 73.9]])

    def test_validate_and_supplement_urban_boundaries_and_run_fetch_all(self):
        states = {
            "IN-KL": ("Kerala", "kerala"),
            "IN-LD": ("Lakshadweep", "lakshadweep"),
        }

        def handler(url, query):
            if '"admin_level"="8"' in query and "IN-KL" in query:
                return _FakeResponse(
                    200,
                    "{}",
                    {
                        "elements": [
                            {
                                "type": "way",
                                "id": 10,
                                "tags": {"place": "city", "name": "Kochi"},
                                "geometry": [
                                    {"lat": 9.90, "lon": 76.25},
                                    {"lat": 9.90, "lon": 76.35},
                                    {"lat": 10.00, "lon": 76.35},
                                    {"lat": 10.00, "lon": 76.25},
                                    {"lat": 9.90, "lon": 76.25},
                                ],
                            },
                            {
                                "type": "way",
                                "id": 20,
                                "tags": {"admin_level": "8", "name": "Thrissur"},
                                "geometry": [
                                    {"lat": 10.50, "lon": 76.20},
                                    {"lat": 10.50, "lon": 76.25},
                                    {"lat": 10.55, "lon": 76.25},
                                    {"lat": 10.55, "lon": 76.20},
                                    {"lat": 10.50, "lon": 76.20},
                                ],
                            },
                            {
                                "type": "way",
                                "id": 99,
                                "tags": {"admin_level": "5", "name": "Rural District"},
                                "geometry": [
                                    {"lat": 10.1, "lon": 76.1},
                                    {"lat": 10.1, "lon": 76.2},
                                    {"lat": 10.2, "lon": 76.2},
                                    {"lat": 10.1, "lon": 76.1},
                                ],
                            },
                        ]
                    },
                )
            if '"admin_level"="8"' in query and "IN-LD" in query:
                return _FakeResponse(200, "{}", {"elements": []})
            if "IN-KL" in query and "SH" in query:
                return _FakeResponse(
                    200,
                    "{}",
                    {
                        "elements": [
                            {
                                "type": "way",
                                "id": 3001,
                                "tags": {"highway": "primary", "ref": "SH 1"},
                                "geometry": [{"lat": 9.5, "lon": 76.5}, {"lat": 9.6, "lon": 76.6}],
                            }
                        ]
                    },
                )
            if "IN-LD" in query and "unclassified|residential" in query:
                return _FakeResponse(
                    200,
                    "{}",
                    {
                        "elements": [
                            {
                                "type": "way",
                                "id": 4001,
                                "tags": {"highway": "unclassified", "name": "Island Rd"},
                                "geometry": [{"lat": 10.56, "lon": 72.64}, {"lat": 10.57, "lon": 72.65}],
                            }
                        ]
                    },
                )
            if "IN-LD" in query:
                return _FakeResponse(200, "{}", {"elements": []})
            raise AssertionError(f"Unexpected query: {query}")

        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            major_path = root / "india_major_roads.json"
            sh_path = root / "india_state_highways.json"
            urban_path = root / "india_urban_boundaries.json"
            report_path = root / "india_fetch_report.json"

            major_path.write_text(
                json.dumps(
                    {
                        "states": {
                            "IN-KL": {"state": "Kerala", "slug": "kerala", "elements": [{"id": 100, "tags": {"ref": "NH 66"}, "geometry": [[9.95, 76.30], [9.96, 76.31]]}]},
                            "IN-LD": {"state": "Lakshadweep", "slug": "lakshadweep", "elements": []},
                        }
                    }
                ),
                encoding="utf-8",
            )
            urban_path.write_text(
                json.dumps(
                    {
                        "version": 0.6,
                        "elements": [
                            {
                                "type": "way",
                                "id": 10,
                                "tags": {"place": "city", "name": "Kochi"},
                                "geometry": [
                                    {"lat": 9.90, "lon": 76.25},
                                    {"lat": 9.90, "lon": 76.35},
                                    {"lat": 10.00, "lon": 76.35},
                                    {"lat": 10.00, "lon": 76.25},
                                    {"lat": 9.90, "lon": 76.25},
                                ],
                            }
                        ],
                    }
                ),
                encoding="utf-8",
            )

            session = _FakeSession(handler)
            report = fa.run_fetch_all(
                major_path=major_path,
                sh_path=sh_path,
                urban_path=urban_path,
                report_path=report_path,
                states=states,
                mirrors=["https://m1"],
                polite_delay=0.0,
                session=session,
                sleep_fn=lambda _: None,
            )

            self.assertEqual(report["states_count"], 2)
            self.assertEqual(report["errors"], 0)
            self.assertEqual(report["totals"]["major_ways"], 1)
            self.assertEqual(report["totals"]["sh_or_ut_ways"], 2)
            self.assertEqual(report["totals"]["urban_elements"], 2)
            self.assertEqual(report["totals"]["urban_supplemented"], 1)
            self.assertEqual(report["totals"]["urban_polygons"], 2)
            self.assertEqual(report["by_state"]["IN-LD"]["query_mode"], "ut_main_roads")
            self.assertTrue(report_path.exists())
            table = fa.format_report_table(report)
            self.assertIn("IN-LD", table)
            self.assertIn("ut_main_roads", table)

    def test_urban_rate_limit_fallback_preserves_existing_cache(self):
        states = {"IN-KL": ("Kerala", "kerala")}
        session = _FakeSession(lambda url, q: _FakeResponse(502, "bad gateway"))
        with tempfile.TemporaryDirectory() as tmp:
            urban_path = Path(tmp) / "india_urban_boundaries.json"
            urban_path.write_text(
                json.dumps(
                    {
                        "version": 0.6,
                        "elements": [
                            {
                                "type": "way",
                                "id": 10,
                                "tags": {"place": "city", "name": "Kochi"},
                                "geometry": [
                                    {"lat": 9.90, "lon": 76.25},
                                    {"lat": 9.90, "lon": 76.35},
                                    {"lat": 10.00, "lon": 76.35},
                                    {"lat": 10.00, "lon": 76.25},
                                    {"lat": 9.90, "lon": 76.25},
                                ],
                            }
                        ],
                    }
                ),
                encoding="utf-8",
            )
            data, summary = fa.validate_and_supplement_urban_boundaries(
                urban_path,
                states=states,
                mirrors=["https://m1"],
                polite_delay=0.0,
                session=session,
                sleep_fn=lambda _: None,
            )
            self.assertEqual(len(data["elements"]), 1)
            self.assertEqual(summary["final_elements"], 1)
            self.assertEqual(summary["valid_urban_polygons"], 1)


if __name__ == "__main__":
    unittest.main()
