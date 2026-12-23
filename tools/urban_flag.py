"""Flag OSM road segments as urban/rural against Kerala corporation & municipality boundaries."""
import json
import shutil
from pathlib import Path

import numpy as np
from pyproj import Transformer
from shapely import STRtree, make_valid, prepare, transform as shapely_transform, unary_union
from shapely.geometry import LineString, Point, shape

UTM_43N = "EPSG:32643"
WGS84 = "EPSG:4326"
BUFFER_METRES = 200.0
MIN_PART_METRES = 1.0
KEPT_LOCAL_AUTH = {"municipal_corporation", "municipality"}

SANITY_INSIDE_UNBUFFERED = [
    ("Thiruvananthapuram", 8.5241, 76.9366),
    ("Kollam", 8.8932, 76.6141),
    ("Kochi", 9.9312, 76.2673),
    ("Thrissur", 10.5276, 76.2144),
    ("Palakkad", 10.7867, 76.6548),
    ("Kozhikode", 11.2588, 75.7804),
    ("Kannur", 11.8745, 75.3704),
]
SANITY_OUTSIDE_BUFFERED = [
    ("Munnar", 10.0889, 77.0595),
]


def _make_transformers():
    to_utm = Transformer.from_crs(WGS84, UTM_43N, always_xy=True)
    to_wgs = Transformer.from_crs(UTM_43N, WGS84, always_xy=True)
    return to_utm, to_wgs


def _extract_lines(geom):
    if geom.is_empty:
        return []
    gtype = geom.geom_type
    if gtype == "LineString":
        return [geom] if len(geom.coords) >= 2 else []
    if gtype in ("MultiLineString", "GeometryCollection"):
        out = []
        for g in geom.geoms:
            out.extend(_extract_lines(g))
        return out
    return []


def _project_geom(geom, transformer):
    """Reproject a Shapely geometry cleanly via Shapely 2.x vectorized coordseq transform."""
    return shapely_transform(geom, lambda coords: np.column_stack(transformer.transform(coords[:, 0], coords[:, 1])))


def load_urban_polygons_utm(geojson_path, to_utm=None):
    """Load municipal_corporation and municipality polygons from GeoJSON, projected to EPSG:32643."""
    if to_utm is None:
        to_utm, _ = _make_transformers()
    gj = json.loads(Path(geojson_path).read_text(encoding="utf-8"))
    polys = []
    for feat in gj.get("features", []):
        props = feat.get("properties") or {}
        if props.get("local_auth") not in KEPT_LOCAL_AUTH:
            continue
        geom = shape(feat["geometry"])
        proj = _project_geom(geom, to_utm)
        if not proj.is_valid:
            proj = make_valid(proj)
        if not proj.is_empty:
            polys.append(proj)
    return polys


class UrbanBoundaryIndex:
    """Spatial index over buffered (200 m) and unbuffered urban polygons in EPSG:32643."""

    def __init__(self, polygons_utm, buffer_m=BUFFER_METRES, to_utm=None, to_wgs=None):
        if to_utm is None or to_wgs is None:
            t_utm, t_wgs = _make_transformers()
            to_utm = to_utm or t_utm
            to_wgs = to_wgs or t_wgs
        self.to_utm = to_utm
        self.to_wgs = to_wgs
        self.unbuffered_union = unary_union(polygons_utm) if polygons_utm else Point().buffer(0)
        self.buffered_polys = [p.buffer(buffer_m) for p in polygons_utm]
        self.buffered_union = unary_union(self.buffered_polys) if self.buffered_polys else Point().buffer(0)
        prepare(self.unbuffered_union)
        prepare(self.buffered_union)
        self.tree = STRtree(self.buffered_polys) if self.buffered_polys else None

    @classmethod
    def from_geojson(cls, geojson_path, buffer_m=BUFFER_METRES):
        to_utm, to_wgs = _make_transformers()
        polys = load_urban_polygons_utm(geojson_path, to_utm=to_utm)
        return cls(polys, buffer_m=buffer_m, to_utm=to_utm, to_wgs=to_wgs)

    def split_line_utm(self, line_utm):
        """Split a UTM LineString into [(part_line_utm, in_urban)] ordered along the original line."""
        if line_utm.length < MIN_PART_METRES:
            return []
        if self.tree is None or self.buffered_union.is_empty:
            return [(line_utm, False)]

        hit_indices = self.tree.query(line_utm, predicate="intersects")
        if len(hit_indices) == 0:
            return [(line_utm, False)]

        local_union = unary_union([self.buffered_polys[i] for i in hit_indices])
        if local_union.covers(line_utm):
            return [(line_utm, True)]

        pieces = []
        for sub in _extract_lines(line_utm.intersection(local_union)):
            if sub.length >= MIN_PART_METRES:
                pieces.append((line_utm.project(sub.interpolate(0.5, normalized=True)), sub, True))
        for sub in _extract_lines(line_utm.difference(local_union)):
            if sub.length >= MIN_PART_METRES:
                pieces.append((line_utm.project(sub.interpolate(0.5, normalized=True)), sub, False))
        pieces.sort(key=lambda item: item[0])
        return [(sub, flag) for _, sub, flag in pieces]

    def split_segment(self, seg):
        """Split one segment record (with [lat, lon] coords) into urban-flagged part records."""
        coords = seg.get("coords") or []
        if len(coords) < 2:
            return []
        xy = [self.to_utm.transform(lon, lat) for lat, lon in coords]
        line_utm = LineString(xy)
        parts = self.split_line_utm(line_utm)
        out = []
        for idx, (part_utm, in_urban) in enumerate(parts):
            wgs_line = _project_geom(part_utm, self.to_wgs)
            out_coords = [[round(lat, 6), round(lon, 6)] for lon, lat in wgs_line.coords]
            if len(out_coords) < 2:
                continue
            out.append({
                "id": seg["id"],
                "ref": seg.get("ref"),
                "type": seg["type"],
                "total_lanes": seg.get("total_lanes"),
                "divided": seg.get("divided"),
                "maxspeed": seg.get("maxspeed"),
                "posted": seg.get("posted"),
                "in_urban": in_urban,
                "part": idx,
                "coords": out_coords,
            })
        return out

    def check_sanity(self):
        lines = []
        for name, lat, lon in SANITY_INSIDE_UNBUFFERED:
            x, y = self.to_utm.transform(lon, lat)
            ok = bool(self.unbuffered_union.covers(Point(x, y)))
            lines.append(f"{'PASS' if ok else 'FAIL'} inside_unbuffered: {name} ({lat},{lon})")
        for name, lat, lon in SANITY_OUTSIDE_BUFFERED:
            x, y = self.to_utm.transform(lon, lat)
            ok = not bool(self.buffered_union.covers(Point(x, y)))
            lines.append(f"{'PASS' if ok else 'FAIL'} outside_buffered: {name} ({lat},{lon})")
        return lines


def run(
    segments_path="data/build/segments.jsonl",
    boundaries_path="data/raw/lsg_boundaries.geojson",
    sanity_log_path="logs/urban_sanity.log",
):
    seg_path = Path(segments_path)
    pre_path = seg_path.with_name("segments_pre_urban.jsonl")
    shutil.copy2(seg_path, pre_path)

    idx = UrbanBoundaryIndex.from_geojson(boundaries_path)

    if sanity_log_path:
        sanity_lines = idx.check_sanity()
        Path(sanity_log_path).parent.mkdir(parents=True, exist_ok=True)
        Path(sanity_log_path).write_text("\n".join(sanity_lines) + "\n", encoding="utf-8")

    raw_lines = [ln for ln in pre_path.read_text(encoding="utf-8").splitlines() if ln.strip()]
    out_records = []
    urban_parts = 0
    rural_parts = 0
    for ln in raw_lines:
        seg = json.loads(ln)
        parts = idx.split_segment(seg)
        for p in parts:
            if p["in_urban"]:
                urban_parts += 1
            else:
                rural_parts += 1
            out_records.append(json.dumps(p, separators=(",", ":")))

    seg_path.write_text("\n".join(out_records) + ("\n" if out_records else ""), encoding="utf-8")
    summary = (
        f"input_ways: {len(raw_lines)}, output_parts: {len(out_records)}, "
        f"in_urban_true: {urban_parts}, in_urban_false: {rural_parts}"
    )
    print(summary)
    return summary


if __name__ == "__main__":
    run()
