"""Build a lightweight static All-India backbone GeoJSON (< 5 MB) for z4–z8 overview rendering.

Reads database/roads/india_major_roads.geojson, keeps Expressways and major National Highways
(enriched with database/rules/india_expressways.json 2W prohibitions), gently simplifies geometry
to stay well under 5 MB, and writes database/roads/india_backbone.geojson.
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

from shapely.geometry import LineString, mapping

REPO_ROOT = Path(__file__).resolve().parent.parent
SRC_ROADS = REPO_ROOT / "database" / "roads" / "india_major_roads.geojson"
EXP_RULES = REPO_ROOT / "database" / "rules" / "india_expressways.json"
OUT_PATH = REPO_ROOT / "database" / "roads" / "india_backbone.geojson"


def match_expressway(props: dict[str, Any], expressways: list[dict[str, Any]]) -> dict[str, Any] | None:
    hay = f"{props.get('name') or ''} {props.get('ref') or ''}".lower()
    if not hay.strip():
        return None
    for exp in expressways:
        for alias in exp.get("aliases", []):
            if alias.lower() in hay:
                return exp
    return None


def simplify_coords(coords: list[list[float]], tol: float = 0.008) -> list[list[float]]:
    if len(coords) <= 2:
        return [[round(float(c[0]), 4), round(float(c[1]), 4)] for c in coords]
    line = LineString([(float(c[0]), float(c[1])) for c in coords])
    simp = line.simplify(tol, preserve_topology=False)
    pts = list(simp.coords)
    if len(pts) < 2:
        pts = [(coords[0][0], coords[0][1]), (coords[-1][0], coords[-1][1])]
    return [[round(float(x), 4), round(float(y), 4)] for x, y in pts]


def build_backbone() -> dict[str, Any]:
    exp_data = json.loads(EXP_RULES.read_text(encoding="utf-8"))
    expressways: list[dict[str, Any]] = exp_data.get("expressways", [])

    src = json.loads(SRC_ROADS.read_text(encoding="utf-8"))
    out_features: list[dict[str, Any]] = []
    fid = 1

    for feat in src.get("features", []):
        props = feat.get("properties") or {}
        geom = feat.get("geometry") or {}
        if geom.get("type") != "LineString":
            continue
        rtype = props.get("road_type")
        length_km = float(props.get("length_km") or 0.0)
        matched_exp = match_expressway(props, expressways)

        # Keep Expressways >= 1 km (or any named matched expressway corridor), and NH segments >= 6.0 km
        if rtype == "EXPRESSWAY" or matched_exp is not None:
            if length_km < 1.0 and matched_exp is None:
                continue
            tol = 0.008
        elif rtype == "NH" and length_km >= 6.0:
            tol = 0.014
        else:
            continue

        coords = simplify_coords(geom.get("coordinates") or [], tol=tol)
        if len(coords) < 2:
            continue

        out_props = {
            "id": props.get("id") or f"bb-{fid}",
            "state": props.get("state"),
            "state_code": props.get("state_code"),
            "ref": props.get("ref"),
            "name": props.get("name"),
            "road_type": "EXPRESSWAY" if (rtype == "EXPRESSWAY" or matched_exp is not None) else rtype,
            "road_tier": "expressway" if (rtype == "EXPRESSWAY" or matched_exp is not None) else "nh",
            "length_km": round(length_km, 1),
            "divided": props.get("divided"),
            "speed_status": props.get("speed_status") or "not_known",
            "speed_limit_kmh": props.get("speed_limit_kmh"),
            "bike_status": props.get("bike_status") or "not_known",
            "bike_limit_kmh": props.get("bike_limit_kmh"),
            "rule_basis": props.get("rule_basis"),
        }

        if matched_exp is not None:
            if out_props["speed_status"] != "known" and matched_exp.get("m1_kmh") is not None:
                out_props["speed_status"] = "known"
                out_props["speed_limit_kmh"] = int(matched_exp["m1_kmh"])
                out_props["rule_basis"] = "corridor_order"
            if matched_exp.get("two_wheeler_banned"):
                out_props["bike_status"] = "prohibited"
                out_props["bike_limit_kmh"] = None
                out_props["bike_reason"] = f"2W banned on {matched_exp['name']}"

        out_features.append(
            {
                "type": "Feature",
                "id": fid,
                "properties": out_props,
                "geometry": {"type": "LineString", "coordinates": coords},
            }
        )
        fid += 1

    OUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    OUT_PATH.write_text(
        json.dumps({"type": "FeatureCollection", "features": out_features}, ensure_ascii=False, separators=(",", ":")),
        encoding="utf-8",
    )
    size_mb = OUT_PATH.stat().st_size / (1024 * 1024)
    print(f"Built {OUT_PATH.name}: {len(out_features)} features ({size_mb:.2f} MB)")
    return {"features": len(out_features), "size_mb": round(size_mb, 2)}


if __name__ == "__main__":
    build_backbone()
