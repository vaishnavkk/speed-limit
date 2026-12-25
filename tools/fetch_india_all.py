"""Fetch all-India State Highways, UT main roads (e.g. Lakshadweep), and urban boundary supplements."""
from __future__ import annotations

import argparse
from datetime import datetime, timezone
import json
from pathlib import Path
import sys
import time
from typing import Any

import requests

TOOLS_DIR = Path(__file__).resolve().parent
if str(TOOLS_DIR) not in sys.path:
    sys.path.insert(0, str(TOOLS_DIR))

from build_database import (  # noqa: E402
    INDIAN_STATES,
    OsmUrbanPolygonIndex,
    REPO_ROOT,
    USER_AGENT,
    _is_urban_boundary_element,
    build_overpass_state_query,
)

DEFAULT_MIRRORS = [
    "https://overpass-api.de/api/interpreter",
    "https://lz4.overpass-api.de/api/interpreter",
    "https://overpass.openstreetmap.fr/api/interpreter",
    "https://maps.vk.com/osm/tools/overpass/api/interpreter",
]

DEFAULT_MAJOR_PATH = REPO_ROOT / "data" / "raw" / "india_major_roads.json"
DEFAULT_SH_PATH = REPO_ROOT / "data" / "raw" / "india_state_highways.json"
DEFAULT_URBAN_PATH = REPO_ROOT / "data" / "raw" / "india_urban_boundaries.json"
DEFAULT_REPORT_PATH = REPO_ROOT / "data" / "raw" / "india_fetch_report.json"


def build_overpass_sh_query(state_code: str, timeout: int = 120) -> str:
    """Build Overpass QL query for all State Highways (SH) in one Indian State/UT."""
    return (
        f"[out:json][timeout:{timeout}];\n"
        f'area["ISO3166-2"="{state_code}"]["admin_level"="4"]->.st;\n'
        'way(area.st)["highway"~"^(trunk|primary|secondary|tertiary)$"]["ref"~"(^|;)\\\\s*SH[\\\\s-]*[0-9]+",i];\n'
        "out tags geom;"
    )


def build_overpass_ut_roads_query(state_code: str, timeout: int = 120) -> str:
    """Build fallback Overpass QL query for small UTs with zero NH/SH (e.g. Lakshadweep)."""
    return (
        f"[out:json][timeout:{timeout}];\n"
        f'area["ISO3166-2"="{state_code}"]["admin_level"="4"]->.st;\n'
        'way(area.st)["highway"~"^(primary|secondary|tertiary|unclassified|residential)$"];\n'
        "out tags geom;"
    )


def build_overpass_state_urban_query(state_code: str, timeout: int = 90) -> str:
    """Build per-state Overpass QL query for municipal/city/town boundary polygons."""
    return (
        f"[out:json][timeout:{timeout}];\n"
        f'area["ISO3166-2"="{state_code}"]["admin_level"="4"]->.st;\n'
        "(\n"
        '  rel(area.st)["boundary"="administrative"]["admin_level"="8"];\n'
        '  way(area.st)["boundary"="administrative"]["admin_level"="8"];\n'
        '  rel(area.st)["boundary"="administrative"]["admin_level"~"^(9|10)$"]["name"~"(Municipal|Corporation|Cantonment|Palika|Parishad|Nagar Nigam)",i];\n'
        '  way(area.st)["boundary"="administrative"]["admin_level"~"^(9|10)$"]["name"~"(Municipal|Corporation|Cantonment|Palika|Parishad|Nagar Nigam)",i];\n'
        '  rel(area.st)["place"~"^(city|town)$"];\n'
        '  way(area.st)["place"~"^(city|town)$"];\n'
        ");\n"
        "out geom;"
    )


def fetch_overpass_with_stats(
    query: str,
    mirrors: list[str] | None = None,
    timeout: tuple[int, int] | int = (10, 130),
    max_attempts: int = 5,
    backoff_base: float = 2.0,
    session: Any = None,
    sleep_fn=time.sleep,
) -> tuple[dict[str, Any], int, str]:
    """Query Overpass mirrors with exponential backoff, returning (data, retry_count, mirror_url)."""
    endpoints = mirrors or DEFAULT_MIRRORS
    client = session or requests
    headers = {"User-Agent": USER_AGENT}
    last_err: Exception | None = None
    retries = 0

    for attempt in range(max_attempts):
        for url in endpoints:
            try:
                resp = client.post(url, data={"data": query}, headers=headers, timeout=timeout)
                if resp.status_code == 200:
                    text = resp.text.lstrip()
                    if text.startswith("{"):
                        data = resp.json()
                        if "elements" in data:
                            return data, retries, url
                    last_err = RuntimeError(f"Non-JSON 200 response from {url}: {text[:120]}")
                else:
                    last_err = RuntimeError(f"HTTP {resp.status_code} from {url}")
            except Exception as exc:  # noqa: BLE001
                last_err = exc
            retries += 1
            print(f"    mirror retry ({url}): {last_err}", flush=True)
        if attempt + 1 < max_attempts:
            sleep_fn(backoff_base * (2 ** attempt))

    raise RuntimeError(f"All Overpass attempts failed after {retries} retries: {last_err}")


def compact_way_elements(elements: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Compact Overpass way elements into deduplicated {id, tags, geometry} dicts."""
    compact: list[dict[str, Any]] = []
    seen_ids: set[int] = set()
    for el in elements:
        if el.get("type") != "way":
            continue
        geom = el.get("geometry") or []
        if not geom:
            continue
        wid = int(el["id"])
        if wid in seen_ids:
            continue
        seen_ids.add(wid)
        if isinstance(geom[0], dict):
            coords = [[round(float(p["lat"]), 6), round(float(p["lon"]), 6)] for p in geom]
        else:
            coords = [[round(float(p[0]), 6), round(float(p[1]), 6)] for p in geom]
        compact.append({"id": wid, "tags": el.get("tags", {}), "geometry": coords})
    return compact


def _write_json_atomic(path: Path, payload: dict[str, Any]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp_path = path.with_suffix(path.suffix + ".tmp")
    tmp_path.write_text(json.dumps(payload, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    tmp_path.replace(path)


def load_or_complete_major_roads(
    major_path: Path,
    states: dict[str, tuple[str, str]] | None = None,
    mirrors: list[str] | None = None,
    polite_delay: float = 1.2,
    session: Any = None,
    sleep_fn=time.sleep,
) -> tuple[dict[str, Any], dict[str, dict[str, Any]]]:
    """Reuse cached india_major_roads.json and fetch any missing states if needed."""
    major_path = Path(major_path)
    target_states = states or INDIAN_STATES

    cached: dict[str, Any] = {"states": {}}
    if major_path.exists():
        try:
            loaded = json.loads(major_path.read_text(encoding="utf-8"))
            if isinstance(loaded, dict) and isinstance(loaded.get("states"), dict):
                cached = loaded
        except json.JSONDecodeError:
            cached = {"states": {}}

    stats: dict[str, dict[str, Any]] = {}
    pending = [iso for iso in sorted(target_states) if iso not in cached["states"]]
    for iso in sorted(target_states):
        if iso in cached["states"]:
            els = cached["states"][iso].get("elements", [])
            stats[iso] = {"ways": len(els), "retries": 0, "cached": True}

    for idx, iso in enumerate(pending):
        state_name, slug = target_states[iso]
        print(f"[major {idx + 1}/{len(pending)}] Fetching missing major roads for {iso} ({state_name})...", flush=True)
        data, retries, _ = fetch_overpass_with_stats(
            build_overpass_state_query(iso),
            mirrors=mirrors,
            session=session,
            sleep_fn=sleep_fn,
        )
        compact = compact_way_elements(data.get("elements", []))
        cached["states"][iso] = {"state": state_name, "slug": slug, "elements": compact}
        cached["fetched_at"] = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
        _write_json_atomic(major_path, cached)
        stats[iso] = {"ways": len(compact), "retries": retries, "cached": False}
        if idx + 1 < len(pending) and polite_delay > 0:
            sleep_fn(polite_delay)

    return cached, stats


def fetch_india_state_highways(
    out_path: Path,
    major_roads_data: dict[str, Any] | None = None,
    states: dict[str, tuple[str, str]] | None = None,
    mirrors: list[str] | None = None,
    polite_delay: float = 1.2,
    force: bool = False,
    session: Any = None,
    sleep_fn=time.sleep,
) -> tuple[dict[str, Any], dict[str, dict[str, Any]]]:
    """Fetch India-wide State Highways (and main roads for zero-NH/SH UTs) chunked per state."""
    out_path = Path(out_path)
    target_states = states or INDIAN_STATES
    major_states = (major_roads_data or {}).get("states", {})

    cached: dict[str, Any] = {"states": {}}
    if out_path.exists() and not force:
        try:
            loaded = json.loads(out_path.read_text(encoding="utf-8"))
            if isinstance(loaded, dict) and isinstance(loaded.get("states"), dict):
                cached = loaded
        except json.JSONDecodeError:
            cached = {"states": {}}

    report: dict[str, dict[str, Any]] = {}
    pending: list[str] = []
    for iso in sorted(target_states):
        if not force and iso in cached["states"]:
            entry = cached["states"][iso]
            els = entry.get("elements", [])
            report[iso] = {
                "state": target_states[iso][0],
                "ways": len(els),
                "query_mode": entry.get("query_mode", "state_highways"),
                "retries": int(entry.get("retries", 0)),
                "cached": True,
            }
        else:
            pending.append(iso)

    for idx, iso in enumerate(pending):
        state_name, slug = target_states[iso]
        major_count = len(major_states.get(iso, {}).get("elements", []))
        print(f"[SH {idx + 1}/{len(pending)}] Fetching {iso} ({state_name})...", flush=True)

        data, retries, mirror = fetch_overpass_with_stats(
            build_overpass_sh_query(iso),
            mirrors=mirrors,
            session=session,
            sleep_fn=sleep_fn,
        )
        compact = compact_way_elements(data.get("elements", []))
        query_mode = "state_highways"

        if major_count == 0 and len(compact) == 0:
            print(f"  {iso} has 0 NH/SH ways -> fetching UT main roads fallback...", flush=True)
            if polite_delay > 0:
                sleep_fn(polite_delay)
            ut_data, ut_retries, mirror = fetch_overpass_with_stats(
                build_overpass_ut_roads_query(iso),
                mirrors=mirrors,
                session=session,
                sleep_fn=sleep_fn,
            )
            retries += ut_retries
            compact = compact_way_elements(ut_data.get("elements", []))
            query_mode = "ut_main_roads"

        cached["states"][iso] = {
            "state": state_name,
            "slug": slug,
            "query_mode": query_mode,
            "retries": retries,
            "elements": compact,
        }
        cached["fetched_at"] = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
        _write_json_atomic(out_path, cached)

        report[iso] = {
            "state": state_name,
            "ways": len(compact),
            "query_mode": query_mode,
            "retries": retries,
            "cached": False,
            "mirror": mirror,
        }
        print(f"  saved {len(compact)} ways ({query_mode}, retries={retries}) for {iso}", flush=True)
        if idx + 1 < len(pending) and polite_delay > 0:
            sleep_fn(polite_delay)

    return cached, report


def _element_centroid(el: dict[str, Any]) -> tuple[float, float] | None:
    pts: list[tuple[float, float]] = []
    etype = el.get("type")
    if etype == "way":
        pts = [(float(p["lat"]), float(p["lon"])) for p in (el.get("geometry") or [])]
    elif etype == "relation":
        for m in el.get("members", []):
            if m.get("type") == "way":
                pts.extend([(float(p["lat"]), float(p["lon"])) for p in (m.get("geometry") or [])])
    if not pts:
        return None
    return sum(p[0] for p in pts) / len(pts), sum(p[1] for p in pts) / len(pts)


def _compute_state_bboxes(
    major_roads_data: dict[str, Any] | None,
    state_highways_data: dict[str, Any] | None,
) -> dict[str, tuple[float, float, float, float]]:
    boxes: dict[str, tuple[float, float, float, float]] = {}
    for iso in INDIAN_STATES:
        lats: list[float] = []
        lons: list[float] = []
        for src in (major_roads_data, state_highways_data):
            if not src:
                continue
            for el in src.get("states", {}).get(iso, {}).get("elements", []):
                for pt in el.get("geometry", []):
                    lats.append(float(pt[0]))
                    lons.append(float(pt[1]))
        if lats:
            boxes[iso] = (min(lats), min(lons), max(lats), max(lons))
    return boxes


def validate_and_supplement_urban_boundaries(
    urban_path: Path,
    major_roads_data: dict[str, Any] | None = None,
    state_highways_data: dict[str, Any] | None = None,
    states: dict[str, tuple[str, str]] | None = None,
    mirrors: list[str] | None = None,
    polite_delay: float = 1.0,
    force_check: bool = False,
    skip_overpass: bool = False,
    previously_validated: set[str] | None = None,
    session: Any = None,
    sleep_fn=time.sleep,
) -> tuple[dict[str, Any], dict[str, Any]]:
    """Validate urban boundary coverage across all 36 States/UTs and supplement missing OSM polygons."""
    urban_path = Path(urban_path)
    target_states = states or INDIAN_STATES
    validated_set = set() if force_check else set(previously_validated or set())

    if urban_path.exists():
        urban_data = json.loads(urban_path.read_text(encoding="utf-8"))
    else:
        urban_data = {"version": 0.6, "generator": "fetch_india_all.py", "elements": []}

    elements = urban_data.get("elements", [])
    by_key: dict[tuple[str, int], dict[str, Any]] = {}
    for el in elements:
        etype = el.get("type")
        eid = el.get("id")
        if etype and eid is not None:
            by_key[(str(etype), int(eid))] = el

    initial_count = len(by_key)
    per_state: dict[str, dict[str, Any]] = {}
    pending = [] if (skip_overpass and initial_count > 0) else [iso for iso in sorted(target_states) if iso not in validated_set]
    newly_validated: set[str] = set()

    for idx, iso in enumerate(pending):
        state_name, _ = target_states[iso]
        print(f"[urban {idx + 1}/{len(pending)}] Checking urban boundaries for {iso} ({state_name})...", flush=True)
        try:
            data, retries, _ = fetch_overpass_with_stats(
                build_overpass_state_urban_query(iso),
                mirrors=mirrors,
                session=session,
                sleep_fn=sleep_fn,
            )
        except RuntimeError as exc:
            if initial_count == 0 and len(by_key) == 0:
                raise
            print(f"  warning: Overpass failed for {iso} urban check ({exc}); keeping cached boundaries", flush=True)
            per_state[iso] = {"state": state_name, "osm_urban_elements": None, "supplemented": 0, "retries": 0}
            continue

        newly_validated.add(iso)
        fetched_els = [el for el in data.get("elements", []) if _is_urban_boundary_element(el.get("tags") or {})]
        added = 0
        for el in fetched_els:
            key = (str(el.get("type")), int(el["id"]))
            if key not in by_key:
                by_key[key] = el
                added += 1

        if added > 0 or not urban_path.exists():
            urban_data["elements"] = list(by_key.values())
            _write_json_atomic(urban_path, urban_data)

        per_state[iso] = {
            "state": state_name,
            "osm_urban_elements": len(fetched_els),
            "supplemented": added,
            "retries": retries,
        }
        if idx + 1 < len(pending) and polite_delay > 0:
            sleep_fn(polite_delay)

    urban_data["elements"] = list(by_key.values())
    if not urban_path.exists():
        _write_json_atomic(urban_path, urban_data)

    # Spatial bbox summary across all cached elements + polygon index validation
    boxes = _compute_state_bboxes(major_roads_data, state_highways_data)
    centroids: list[tuple[float, float]] = []
    for el in urban_data["elements"]:
        if not _is_urban_boundary_element(el.get("tags") or {}):
            continue
        c = _element_centroid(el)
        if c is not None:
            centroids.append(c)

    for iso in sorted(target_states):
        state_name, _ = target_states[iso]
        entry = per_state.setdefault(iso, {"state": state_name, "osm_urban_elements": None, "supplemented": 0, "retries": 0})
        if iso in boxes:
            minla, minlo, maxla, maxlo = boxes[iso]
            entry["bbox_urban_elements"] = sum(1 for lat, lon in centroids if minla <= lat <= maxla and minlo <= lon <= maxlo)
        else:
            entry["bbox_urban_elements"] = 0

    poly_index = OsmUrbanPolygonIndex.from_overpass_json(urban_path)
    summary = {
        "initial_elements": initial_count,
        "final_elements": len(urban_data["elements"]),
        "total_supplemented": len(urban_data["elements"]) - initial_count,
        "valid_urban_polygons": len(poly_index.buffered),
        "validated_states": sorted(validated_set | newly_validated),
        "by_state": per_state,
    }
    return urban_data, summary


def run_fetch_all(
    major_path: Path = DEFAULT_MAJOR_PATH,
    sh_path: Path = DEFAULT_SH_PATH,
    urban_path: Path = DEFAULT_URBAN_PATH,
    report_path: Path = DEFAULT_REPORT_PATH,
    states: dict[str, tuple[str, str]] | None = None,
    mirrors: list[str] | None = None,
    polite_delay: float = 1.2,
    force: bool = False,
    force_urban: bool = False,
    skip_urban_overpass: bool = False,
    session: Any = None,
    sleep_fn=time.sleep,
) -> dict[str, Any]:
    """Run complete All-India OSM SH/UT + urban boundary fetch and return exact summary report."""
    target_states = states or INDIAN_STATES

    previously_validated: set[str] = set()
    if report_path.exists() and not force_urban:
        try:
            prev = json.loads(report_path.read_text(encoding="utf-8"))
            previously_validated = set(prev.get("urban", {}).get("validated_states", []))
        except json.JSONDecodeError:
            previously_validated = set()

    major_data, major_stats = load_or_complete_major_roads(
        major_path,
        states=target_states,
        mirrors=mirrors,
        polite_delay=polite_delay,
        session=session,
        sleep_fn=sleep_fn,
    )
    sh_data, sh_stats = fetch_india_state_highways(
        sh_path,
        major_roads_data=major_data,
        states=target_states,
        mirrors=mirrors,
        polite_delay=polite_delay,
        force=force,
        session=session,
        sleep_fn=sleep_fn,
    )
    _, urban_summary = validate_and_supplement_urban_boundaries(
        urban_path,
        major_roads_data=major_data,
        state_highways_data=sh_data,
        states=target_states,
        mirrors=mirrors,
        polite_delay=min(polite_delay, 1.0),
        force_check=force_urban,
        skip_overpass=skip_urban_overpass,
        previously_validated=previously_validated,
        session=session,
        sleep_fn=sleep_fn,
    )

    per_state_summary: dict[str, dict[str, Any]] = {}
    total_major = 0
    total_sh_ut = 0
    total_retries = 0
    for iso in sorted(target_states):
        maj_cnt = major_stats[iso]["ways"]
        sh_info = sh_stats[iso]
        urb_info = urban_summary["by_state"][iso]
        retries = major_stats[iso]["retries"] + sh_info["retries"] + urb_info["retries"]
        total_major += maj_cnt
        total_sh_ut += sh_info["ways"]
        total_retries += retries
        per_state_summary[iso] = {
            "state": target_states[iso][0],
            "major_ways": maj_cnt,
            "sh_or_ut_ways": sh_info["ways"],
            "query_mode": sh_info["query_mode"],
            "urban_elements": urb_info["osm_urban_elements"],
            "bbox_urban_elements": urb_info.get("bbox_urban_elements", 0),
            "urban_supplemented": urb_info["supplemented"],
            "retries": retries,
            "error": None,
        }

    report = {
        "generated_at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "states_count": len(target_states),
        "errors": 0,
        "totals": {
            "major_ways": total_major,
            "sh_or_ut_ways": total_sh_ut,
            "total_retries": total_retries,
            "urban_elements": urban_summary["final_elements"],
            "urban_supplemented": urban_summary["total_supplemented"],
            "urban_polygons": urban_summary["valid_urban_polygons"],
        },
        "urban": urban_summary,
        "by_state": per_state_summary,
    }
    _write_json_atomic(report_path, report)
    return report


def format_report_table(report: dict[str, Any]) -> str:
    """Format a concise per-state summary table."""
    lines = [
        f"States/UTs: {report['states_count']}, Errors: {report['errors']}",
        f"Totals: major_ways={report['totals']['major_ways']}, sh_or_ut_ways={report['totals']['sh_or_ut_ways']}, "
        f"retries={report['totals']['total_retries']}, urban_elements={report['totals']['urban_elements']} "
        f"(+{report['totals']['urban_supplemented']}), urban_polygons={report['totals']['urban_polygons']}",
        "ISO   | State                                        | Major | SH/UT | Mode          | Urban | +Urb | Retries",
        "------+----------------------------------------------+-------+-------+---------------+-------+------+--------",
    ]
    for iso, row in sorted(report["by_state"].items()):
        urb_val = row["urban_elements"] if row["urban_elements"] is not None else row.get("bbox_urban_elements", 0)
        urb_str = str(urb_val)
        lines.append(
            f"{iso:5s} | {row['state'][:44]:44s} | {row['major_ways']:5d} | {row['sh_or_ut_ways']:5d} | "
            f"{row['query_mode']:13s} | {urb_str:5s} | {row['urban_supplemented']:4d} | {row['retries']:7d}"
        )
    return "\n".join(lines)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Fetch all-India SH/UT roads and validate/supplement urban boundaries.")
    parser.add_argument("--major-path", type=Path, default=DEFAULT_MAJOR_PATH)
    parser.add_argument("--sh-path", type=Path, default=DEFAULT_SH_PATH)
    parser.add_argument("--urban-path", type=Path, default=DEFAULT_URBAN_PATH)
    parser.add_argument("--report-path", type=Path, default=DEFAULT_REPORT_PATH)
    parser.add_argument("--polite-delay", type=float, default=1.2)
    parser.add_argument("--force", action="store_true", help="Re-fetch SH/UT ways even if already cached.")
    parser.add_argument("--force-urban", action="store_true", help="Re-validate urban boundaries across all states.")
    parser.add_argument("--skip-urban-overpass", action="store_true", help="Validate cached urban boundaries locally without querying Overpass.")
    args = parser.parse_args(argv)

    report = run_fetch_all(
        major_path=args.major_path,
        sh_path=args.sh_path,
        urban_path=args.urban_path,
        report_path=args.report_path,
        polite_delay=args.polite_delay,
        force=args.force,
        force_urban=args.force_urban,
        skip_urban_overpass=args.skip_urban_overpass,
    )
    print(format_report_table(report))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
