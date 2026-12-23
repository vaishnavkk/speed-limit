import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from pyproj import Transformer
from shapely.geometry import box

from urban_flag import UrbanBoundaryIndex


class UrbanFlagTest(unittest.TestCase):
    def setUp(self):
        self.to_utm = Transformer.from_crs("EPSG:4326", "EPSG:32643", always_xy=True)
        self.to_wgs = Transformer.from_crs("EPSG:32643", "EPSG:4326", always_xy=True)
        # Synthetic 1000 m x 1000 m square near Kochi in UTM 43N: [0..1000] offset from anchor
        self.ax, self.ay = self.to_utm.transform(76.3, 10.0)
        poly = box(self.ax, self.ay, self.ax + 1000.0, self.ay + 1000.0)
        self.index = UrbanBoundaryIndex([poly], buffer_m=200.0, to_utm=self.to_utm, to_wgs=self.to_wgs)

    def _wgs(self, dx, dy):
        lon, lat = self.to_wgs.transform(self.ax + dx, self.ay + dy)
        return [round(lat, 6), round(lon, 6)]

    def _seg(self, pts_m):
        return {
            "id": 42,
            "ref": "NH 66",
            "type": "NH",
            "total_lanes": 4,
            "divided": True,
            "maxspeed": 80,
            "posted": 100,
            "coords": [self._wgs(dx, dy) for dx, dy in pts_m],
        }

    def test_fully_inside_is_true(self):
        parts = self.index.split_segment(self._seg([(200, 500), (800, 500)]))
        self.assertEqual(len(parts), 1)
        self.assertTrue(parts[0]["in_urban"])
        self.assertEqual(parts[0]["part"], 0)

    def test_more_than_200m_outside_is_false(self):
        parts = self.index.split_segment(self._seg([(1300, 200), (1300, 800)]))
        self.assertEqual(len(parts), 1)
        self.assertFalse(parts[0]["in_urban"])
        self.assertEqual(parts[0]["part"], 0)

    def test_150m_outside_is_true_due_to_200m_buffer(self):
        parts = self.index.split_segment(self._seg([(1150, 200), (1150, 800)]))
        self.assertEqual(len(parts), 1)
        self.assertTrue(parts[0]["in_urban"])
        self.assertEqual(parts[0]["part"], 0)

    def test_crossing_line_splits_with_ordered_parts(self):
        # Starts inside (x=500) -> exits buffered boundary at x=1200 -> ends outside at x=1500
        parts = self.index.split_segment(self._seg([(500, 500), (1500, 500)]))
        self.assertEqual(len(parts), 2)
        self.assertEqual([p["part"] for p in parts], [0, 1])
        self.assertEqual([p["in_urban"] for p in parts], [True, False])
        self.assertEqual(parts[0]["id"], 42)
        self.assertEqual(parts[1]["id"], 42)
        self.assertEqual(parts[0]["maxspeed"], 80)
        self.assertEqual(parts[1]["maxspeed"], 80)
        self.assertEqual(parts[0]["posted"], 100)
        self.assertEqual(parts[1]["posted"], 100)

    def test_bowtie_polygon_repaired_before_buffering(self):
        import json
        import tempfile
        from pathlib import Path
        from urban_flag import load_urban_polygons_utm

        with tempfile.TemporaryDirectory() as d:
            gj_path = Path(d) / "lsg.geojson"
            gj_path.write_text(
                json.dumps({
                    "type": "FeatureCollection",
                    "features": [{
                        "type": "Feature",
                        "properties": {"local_auth": "municipality", "name": "TestBowtie"},
                        "geometry": {
                            "type": "Polygon",
                            "coordinates": [[[76.3, 10.0], [76.31, 10.01], [76.31, 10.0], [76.3, 10.01], [76.3, 10.0]]],
                        },
                    }],
                }),
                encoding="utf-8",
            )
            polys = load_urban_polygons_utm(gj_path)
            self.assertEqual(len(polys), 1)
            self.assertTrue(polys[0].is_valid)
            self.assertGreater(polys[0].area, 1000.0)


if __name__ == "__main__":
    unittest.main()
