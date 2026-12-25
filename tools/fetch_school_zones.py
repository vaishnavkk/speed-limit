"""Fetch and cache OSM school-zone features across India and emit school_zones.geojson."""
from __future__ import annotations

import argparse
from datetime import datetime, timezone
import json
from pathlib import Path
import sys
import time
from typing import Any

TOOLS_DIR = Path(__file__).resolve().parent
if str(TOOLS_DIR) not in sys.path:
    sys.path.insert(0, str(TOOLS_DIR))

from build_database import (  # noqa: E402
    INDIAN_STATES,
    OVERPASS_MIRRORS,
    fetch_overpass_with_retries,
    load_rules_catalog,
)

REPO_ROOT = TOOLS_DIR.parent
DEFAULT_CACHE_PATH = Path(r"D:\Antigravity\speed-limit\data\raw\india_school_zones.json")
MAX_SCHOOL_ZONES_BYTES = 10 * 1024 * 1024

# Priority urban/state bounding boxes (south, west, north, east) for representative
# amenity=school fallback coverage when full-India school queries exceed Overpass limits.
REPRESENTATIVE_SCHOOL_BBOXES: list[tuple[str, str, tuple[float, float, float, float]]] = [
    ("IN-KL", "Kerala (Kochi/Thiruvananthapuram)", (8.40, 76.15, 10.10, 77.05)),
    ("IN-CH", "Chandigarh", (30.67, 76.70, 30.80, 76.85)),
    ("IN-JH", "Jharkhand (Ranchi)", (23.28, 85.24, 23.44, 85.42)),
    ("IN-SK", "Sikkim (Gangtok)", (27.28, 88.56, 27.38, 88.66)),
    ("IN-MH", "Maharashtra (Mumbai/Pune)", (18.45, 72.75, 19.30, 73.95)),
    ("IN-DL", "Delhi NCR", (28.45, 77.05, 28.80, 77.35)),
    ("IN-KA", "Karnataka (Bengaluru)", (12.85, 77.48, 13.12, 77.72)),
    ("IN-TN", "Tamil Nadu (Chennai)", (12.90, 80.12, 13.18, 80.32)),
    ("IN-UP", "Uttar Pradesh (Lucknow/Noida)", (26.75, 77.28, 28.65, 81.02)),
    ("IN-TS", "Telangana (Hyderabad)", (17.28, 78.32, 17.55, 78.60)),
    ("IN-OD", "Odisha (Bhubaneswar)", (20.20, 85.75, 20.38, 85.92)),
]


def build_india_tagged_school_zone_query(timeout: int = 90) -> str:
    """Overpass QL for explicit school-zone / maxspeed:school / hazard=school_zone tags in India."""
    return (
        f"[out:json][timeout:{timeout}];\n"
        'area["ISO3166-1"="IN"]->.in;\n'
        "(\n"
        '  way(area.in)["hazard"="school_zone"];\n'
        '  node(area.in)["hazard"="school_zone"];\n'
        '  way(area.in)["school_zone"];\n'
        '  way(area.in)["maxspeed:school"];\n'
        '  node(area.in)["traffic_sign"~"school",i];\n'
        '  way(area.in)["traffic_sign"~"school",i];\n'
        '  way(area.in)["zone:maxspeed"]["zone:maxspeed"~"school",i];\n'
        ");\n"
        "out tags geom;"
    )


def build_bbox_schools_query(bbox: tuple[float, float, float, float], timeout: int = 60, limit: int = 250) -> str:
    """Overpass QL for amenity=school nodes/ways in a representative bounding box."""
    s, w, n, e = bbox
    return (
        f"[out:json][timeout:{timeout}];\n"
        "(\n"
        f'  node["amenity"="school"]({s},{w},{n},{e});\n'
        f'  way["amenity"="school"]({s},{w},{n},{e});\n'
        ");\n"
        f"out center tags {limit};"
    )


def _classify_source(tags: dict[str, Any]) -> str:
    if tags.get("hazard") == "school_zone":
        return "osm:hazard=school_zone"
    if tags.get("school_zone"):
        return "osm:school_zone"
    if tags.get("maxspeed:school"):
        return "osm:maxspeed:school"
    if "school" in str(tags.get("traffic_sign") or "").lower():
        return "osm:traffic_sign=school"
    if "school" in str(tags.get("zone:maxspeed") or "").lower():
        return "osm:zone:maxspeed=school"
    if tags.get("amenity") == "school":
        return "osm:amenity=school"
    return "osm:school_tag"


def element_to_school_zone_record(el: dict[str, Any], state_code: str | None = None) -> dict[str, Any] | None:
    """Convert an Overpass node/way element into a compact internal record."""
    tags = el.get("tags") or {}
    name = (tags.get("name:en") or tags.get("name") or "").strip() or None
    source = _classify_source(tags)
    etype = el.get("type")
    eid = int(el["id"])

    if etype == "way" and el.get("geometry"):
        pts = [[round(float(p["lon"]), 5), round(float(p["lat"]), 5)] for p in el["geometry"]]
        if len(pts) >= 2 and source != "osm:amenity=school":
            return {
                "osm_type": "way",
                "osm_id": eid,
                "name": name,
                "state_code": state_code,
                "source": source,
                "geom_type": "LineString",
                "coords": pts,
            }
        # Polygon school ways use centroid point
        if pts:
            lon = round(sum(p[0] for p in pts) / len(pts), 5)
            lat = round(sum(p[1] for p in pts) / len(pts), 5)
            return {
                "osm_type": "way",
                "osm_id": eid,
                "name": name,
                "state_code": state_code,
                "source": source,
                "geom_type": "Point",
                "coords": [lon, lat],
            }

    if etype == "node" and "lat" in el and "lon" in el:
        return {
            "osm_type": "node",
            "osm_id": eid,
            "name": name,
            "state_code": state_code,
            "source": source,
            "geom_type": "Point",
            "coords": [round(float(el["lon"]), 5), round(float(el["lat"]), 5)],
        }

    center = el.get("center")
    if isinstance(center, dict) and "lat" in center and "lon" in center:
        return {
            "osm_type": etype or "way",
            "osm_id": eid,
            "name": name,
            "state_code": state_code,
            "source": source,
            "geom_type": "Point",
            "coords": [round(float(center["lon"]), 5), round(float(center["lat"]), 5)],
        }
    return None


def fetch_school_zones(
    cache_path: Path = DEFAULT_CACHE_PATH,
    mirrors: list[str] | None = None,
    force: bool = False,
    polite_delay: float = 1.0,
    session: Any = None,
    sleep_fn=time.sleep,
) -> dict[str, Any]:
    """Fetch India explicit school-zone tags + representative state school points and cache JSON."""
    cache_path = Path(cache_path)
    if cache_path.exists() and not force:
        return json.loads(cache_path.read_text(encoding="utf-8"))

    cache_path.parent.mkdir(parents=True, exist_ok=True)
    endpoints = mirrors or OVERPASS_MIRRORS
    records: list[dict[str, Any]] = []
    seen: set[tuple[str, int]] = set()
    coverage_notes: list[str] = []
    failed_queries: list[str] = []

    def _add(el: dict[str, Any], st_code: str | None) -> None:
        rec = element_to_school_zone_record(el, state_code=st_code)
        if not rec:
            return
        key = (rec["osm_type"], rec["osm_id"])
        if key in seen:
            return
        seen.add(key)
        records.append(rec)

    # 1) All-India explicit highway school-zone tags
    print("[1] Fetching all-India explicit OSM school-zone tags...", flush=True)
    try:
        data = fetch_overpass_with_retries(
            build_india_tagged_school_zone_query(),
            mirrors=endpoints,
            timeout=(10, 95),
            max_attempts=2,
            session=session,
            sleep_fn=sleep_fn,
        )
        before = len(records)
        for el in data.get("elements", []):
            _add(el, None)
        added = len(records) - before
        coverage_notes.append(f"all_india_explicit_school_zone_tags: {added} features")
        print(f"  saved {added} explicit school-zone features", flush=True)
    except Exception as exc:  # noqa: BLE001
        failed_queries.append(f"all_india_explicit_school_zone_tags: {exc}")
        coverage_notes.append("all_india_explicit_school_zone_tags: failed (Overpass timeout/error)")
        print(f"  explicit tag query failed: {exc}", flush=True)

    # 2) Representative urban/state school points (fallback for all-India amenity=school)
    for idx, (st_code, label, bbox) in enumerate(REPRESENTATIVE_SCHOOL_BBOXES):
        if polite_delay > 0:
            sleep_fn(polite_delay)
        print(f"[2.{idx + 1}/{len(REPRESENTATIVE_SCHOOL_BBOXES)}] Fetching representative schools in {label}...", flush=True)
        try:
            data = fetch_overpass_with_retries(
                build_bbox_schools_query(bbox),
                mirrors=endpoints,
                timeout=(10, 65),
                max_attempts=2,
                session=session,
                sleep_fn=sleep_fn,
            )
            before = len(records)
            for el in data.get("elements", []):
                _add(el, st_code)
            added = len(records) - before
            coverage_notes.append(f"{st_code} ({label}): {added} school points")
            print(f"  saved {added} school points for {st_code}", flush=True)
        except Exception as exc:  # noqa: BLE001
            failed_queries.append(f"{st_code} ({label}): {exc}")
            coverage_notes.append(f"{st_code} ({label}): failed ({type(exc).__name__})")
            print(f"  failed for {st_code}: {exc}", flush=True)

    payload = {
        "fetched_at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "strategy": "all_india_explicit_tags_plus_representative_urban_schools",
        "coverage_notes": coverage_notes,
        "failed_queries": failed_queries,
        "elements": records,
    }
    cache_path.write_text(json.dumps(payload, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    return payload


def _rule_for_state(state_code: str | None, state_rules: dict[str, dict[str, Any]]) -> dict[str, Any] | None:
    if not state_code or state_code not in INDIAN_STATES:
        return None
    _, slug = INDIAN_STATES[state_code]
    return state_rules.get(slug)


def build_school_zones_geojson(
    cache_data: dict[str, Any],
    morth_rule: dict[str, Any],
    state_rules: dict[str, dict[str, Any]],
) -> dict[str, Any]:
    """Convert cached school-zone records into an RFC 7946 FeatureCollection."""
    default_note = morth_rule.get("schoolZoneNote")
    features: list[dict[str, Any]] = []
    for rec in cache_data.get("elements", []):
        st_code = rec.get("state_code")
        rule = _rule_for_state(st_code, state_rules)
        sz_limit = rule.get("schoolZoneLimitKmh") if rule else None
        sz_note = (rule.get("schoolZoneNote") if rule else None) or default_note
        sz_status = "verified_limit" if sz_limit is not None else "sign_governed"
        features.append(
            {
                "type": "Feature",
                "id": f"sz-{rec['osm_type']}-{rec['osm_id']}",
                "geometry": {
                    "type": rec["geom_type"],
                    "coordinates": rec["coords"],
                },
                "properties": {
                    "name": rec.get("name"),
                    "state_code": st_code,
                    "source": rec.get("source"),
                    "school_zone_limit_kmh": int(sz_limit) if sz_limit is not None else None,
                    "school_zone_note": sz_note,
                    "school_zone_status": sz_status,
                },
            }
        )
    return {"type": "FeatureCollection", "features": features}


def write_school_zones_geojson(
    out_path: Path,
    cache_data: dict[str, Any],
    rules_dir: Path | None = None,
) -> tuple[int, int]:
    """Write school_zones.geojson (< 10 MB) and return (feature_count, byte_size)."""
    morth_rule, state_rules = load_rules_catalog(rules_dir)
    fc = build_school_zones_geojson(cache_data, morth_rule, state_rules)
    data = json.dumps(fc, ensure_ascii=False, separators=(",", ":"), allow_nan=False).encode("utf-8")
    if len(data) >= MAX_SCHOOL_ZONES_BYTES:
        raise ValueError(f"{out_path} exceeds 10 MB ({len(data):,} bytes)")
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_bytes(data)
    return len(fc["features"]), len(data)


def main() -> None:
    parser = argparse.ArgumentParser(description="Fetch OSM school zones and write database/roads/school_zones.geojson.")
    parser.add_argument("--cache", type=Path, default=DEFAULT_CACHE_PATH)
    parser.add_argument("--out", type=Path, default=REPO_ROOT / "database" / "roads" / "school_zones.geojson")
    parser.add_argument("--force", action="store_true")
    args = parser.parse_args()

    cache_data = fetch_school_zones(cache_path=args.cache, force=args.force)
    count, size = write_school_zones_geojson(args.out, cache_data)
    print(f"Wrote {args.out}: {count} features ({size / (1024 * 1024):.2f} MB)")


if __name__ == "__main__":
    main()
