"""Build lightweight, evenly spaced speed-limit shield anchor points for India overview/regional maps.

Because OSM road exports split highways into short segments (median ~1.2 km), MapLibre's
`symbol-placement: "line"` drops almost all shields at country/state overview zooms (z4–z10).
This script reads database/roads/states/*.geojson and emits database/roads/speed_shields.geojson
with real on-road Point anchors grouped by (state_code, road_type, ref, M1 limit, 2W status/limit)
and spatially thinned into 3 zoom tiers:
  tier 1 (z3.5–z5.9): Expressways + major NH (>= 35 km corridors), ~135 km spacing
  tier 2 (z6.0–z7.9): Expressways + NH (>= 12 km) + major SH (>= 25 km), ~55 km spacing
  tier 3 (z8.0–z10.9): Expressways + NH + SH (>= 4 km), ~18 km spacing
"""

from __future__ import annotations

from collections import defaultdict
import json
import math
from pathlib import Path
from typing import Any

REPO_ROOT = Path(__file__).resolve().parent.parent
STATES_DIR = REPO_ROOT / "database" / "roads" / "states"
OUT_PATH = REPO_ROOT / "database" / "roads" / "speed_shields.geojson"


def haversine_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    r = 6371.0088
    p1 = math.radians(lat1)
    p2 = math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.asin(math.min(1.0, math.sqrt(a)) if hasattr(math, "min") else min(1.0, math.sqrt(a)))


def midpoint_on_linestring(coords: list[list[float]]) -> tuple[float, float]:
    """Return [lon, lat] midpoint along a GeoJSON LineString."""
    if not coords:
        return (0.0, 0.0)
    if len(coords) == 1:
        return (float(coords[0][0]), float(coords[0][1]))
    total = 0.0
    segs: list[float] = []
    for i in range(len(coords) - 1):
        d = haversine_km(coords[i][1], coords[i][0], coords[i + 1][1], coords[i + 1][0])
        segs.append(d)
        total += d
    if total <= 0:
        mid = coords[len(coords) // 2]
        return (float(mid[0]), float(mid[1]))
    target = total / 2.0
    acc = 0.0
    for i, d in enumerate(segs):
        if acc + d >= target:
            t = (target - acc) / d if d > 0 else 0.0
            lon = coords[i][0] + t * (coords[i + 1][0] - coords[i][0])
            lat = coords[i][1] + t * (coords[i + 1][1] - coords[i][1])
            return (round(float(lon), 5), round(float(lat), 5))
        acc += d
    last = coords[-1]
    return (round(float(last[0]), 5), round(float(last[1]), 5))


def _greedy_thin(
    candidates: list[dict[str, Any]],
    min_spacing_km: float,
    existing: list[tuple[float, float]] | None = None,
) -> list[dict[str, Any]]:
    """Keep highest-priority candidates separated by at least min_spacing_km using a fast grid."""
    deg_cell = max(0.1, min_spacing_km / 95.0)
    grid: dict[tuple[int, int], list[tuple[float, float]]] = defaultdict(list)

    def register(lon: float, lat: float) -> None:
        gx = int(math.floor(lon / deg_cell))
        gy = int(math.floor(lat / deg_cell))
        grid[(gx, gy)].append((lon, lat))

    def too_close(lon: float, lat: float) -> bool:
        gx = int(math.floor(lon / deg_cell))
        gy = int(math.floor(lat / deg_cell))
        for dx in (-1, 0, 1):
            for dy in (-1, 0, 1):
                for elon, elat in grid.get((gx + dx, gy + dy), ()):
                    if haversine_km(lat, lon, elat, elon) < min_spacing_km:
                        return True
        return False

    for lon, lat in existing or []:
        register(lon, lat)

    kept: list[dict[str, Any]] = []
    for cand in candidates:
        lon, lat = cand["coord"]
        if too_close(lon, lat):
            continue
        register(lon, lat)
        kept.append(cand)
    return kept


def build_shield_points(states_dir: Path = STATES_DIR, out_path: Path = OUT_PATH) -> dict[str, Any]:
    state_files = sorted(states_dir.glob("*.geojson"))
    # Bucket individual road segments by (state, road_type, ref, M1 status/limit, 2W status/limit)
    groups: dict[tuple[Any, ...], dict[str, Any]] = {}
    all_segments: list[dict[str, Any]] = []

    for sf in state_files:
        data = json.loads(sf.read_text(encoding="utf-8"))
        for feat in data.get("features", []):
            props = feat.get("properties") or {}
            rtype = props.get("road_type")
            if rtype not in ("EXPRESSWAY", "NH", "SH"):
                continue
            status = props.get("speed_status") or "not_known"
            b_status = props.get("bike_status") or "not_known"
            # Only emit shield anchors for corridors with a known M1 or known/prohibited 2W limit
            if status != "known" and b_status not in ("known", "prohibited"):
                continue
            geom = feat.get("geometry") or {}
            coords = geom.get("coordinates") or []
            if geom.get("type") != "LineString" or len(coords) < 2:
                continue
            length_km = float(props.get("length_km") or 0.0)
            if length_km < 0.8:
                continue

            state_code = props.get("state_code") or sf.stem
            ref = (props.get("ref") or "").strip() or None
            limit_m1 = props.get("speed_limit_kmh")
            limit_2w = props.get("bike_limit_kmh")
            lon, lat = midpoint_on_linestring(coords)

            key = (state_code, rtype, ref or props.get("name") or "", status, limit_m1, b_status, limit_2w)
            g = groups.get(key)
            if g is None:
                g = {
                    "state_code": state_code,
                    "state": props.get("state") or state_code,
                    "road_type": rtype,
                    "ref": ref,
                    "name": props.get("name"),
                    "speed_status": status,
                    "speed_limit_kmh": limit_m1,
                    "bike_status": b_status,
                    "bike_limit_kmh": limit_2w,
                    "rule_basis": props.get("rule_basis"),
                    "source_rule": props.get("source_rule"),
                    "bike_rule_basis": props.get("bike_rule_basis"),
                    "bike_reason": props.get("bike_reason"),
                    "total_km": 0.0,
                }
                groups[key] = g
            g["total_km"] += length_km

            all_segments.append(
                {
                    "key": key,
                    "coord": (lon, lat),
                    "length_km": length_km,
                    "group": g,
                }
            )

    # Sort longest individual segments from longest corridors first so anchors sit on major stretches
    def sort_key(item: dict[str, Any]) -> tuple[int, int, float, float]:
        g = item["group"]
        rtype_rank = 0 if g["road_type"] == "EXPRESSWAY" else (1 if g["road_type"] == "NH" else 2)
        known_rank = 0 if g["speed_status"] == "known" else 1
        return (rtype_rank, known_rank, -g["total_km"], -item["length_km"])

    all_segments.sort(key=sort_key)

    # Tier 1: Overview (z3.5–z5.9) — Expressways + NH on corridors >= 30 km (135 km spacing)
    t1_cands = [
        s
        for s in all_segments
        if s["group"]["road_type"] in ("EXPRESSWAY", "NH") and s["group"]["total_km"] >= 30.0
    ]
    tier1 = _greedy_thin(t1_cands, min_spacing_km=135.0)
    t1_coords = [c["coord"] for c in tier1]

    # Tier 2: Corridor (z6.0–z7.9) — Expressways + NH (>= 10 km) + SH (>= 22 km), 58 km spacing
    t2_cands = [
        s
        for s in all_segments
        if (s["group"]["road_type"] in ("EXPRESSWAY", "NH") and s["group"]["total_km"] >= 10.0)
        or (s["group"]["road_type"] == "SH" and s["group"]["total_km"] >= 22.0)
    ]
    tier2_new = _greedy_thin(t2_cands, min_spacing_km=58.0, existing=t1_coords)
    t12_coords = t1_coords + [c["coord"] for c in tier2_new]

    # Tier 3: Regional (z8.0–z10.9) — Expressways + NH + SH (>= 4 km), 19 km spacing
    t3_cands = [s for s in all_segments if s["group"]["total_km"] >= 4.0]
    tier3_new = _greedy_thin(t3_cands, min_spacing_km=19.0, existing=t12_coords)

    features: list[dict[str, Any]] = []
    idx = 1
    for tier_num, bucket in ((1, tier1), (2, tier2_new), (3, tier3_new)):
        for item in bucket:
            g = item["group"]
            lon, lat = item["coord"]
            features.append(
                {
                    "type": "Feature",
                    "id": idx,
                    "properties": {
                        "tier": tier_num,
                        "state_code": g["state_code"],
                        "state": g["state"],
                        "road_type": g["road_type"],
                        "ref": g["ref"],
                        "name": g["name"],
                        "length_km": round(g["total_km"], 1),
                        "speed_status": g["speed_status"],
                        "speed_limit_kmh": g["speed_limit_kmh"],
                        "bike_status": g["bike_status"],
                        "bike_limit_kmh": g["bike_limit_kmh"],
                        "rule_basis": g["rule_basis"],
                        "source_rule": g["source_rule"],
                        "bike_rule_basis": g["bike_rule_basis"],
                        "bike_reason": g["bike_reason"],
                    },
                    "geometry": {"type": "Point", "coordinates": [lon, lat]},
                }
            )
            idx += 1

    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(
        json.dumps({"type": "FeatureCollection", "features": features}, ensure_ascii=False, separators=(",", ":")),
        encoding="utf-8",
    )

    stats = {
        "total": len(features),
        "tier1": len(tier1),
        "tier2_added": len(tier2_new),
        "tier3_added": len(tier3_new),
        "size_kb": round(out_path.stat().st_size / 1024, 1),
    }
    print(
        f"Built {out_path.name}: {stats['total']} shields "
        f"(t1={stats['tier1']}, t2+={stats['tier2_added']}, t3+={stats['tier3_added']}, {stats['size_kb']} KB)"
    )
    return stats


if __name__ == "__main__":
    build_shield_points()
