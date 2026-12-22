"""Build an open, developer-friendly Indian road speed-limit database under database/roads/."""
from __future__ import annotations

import argparse
from collections import Counter, defaultdict
from datetime import datetime, timezone
import json
import math
from pathlib import Path
import re
import sys
import time
from typing import Any

import requests
from shapely.geometry import LineString
from shapely.ops import linemerge

TOOLS_DIR = Path(__file__).resolve().parent
if str(TOOLS_DIR) not in sys.path:
    sys.path.insert(0, str(TOOLS_DIR))

from classify import (  # noqa: E402
    DEFAULT_OVERRIDES,
    DEFAULT_POSTED_LIMITS,
    MAIN_HIGHWAYS,
    apply_override,
    apply_posted_limit,
    classify_way,
    load_overrides,
    load_posted_limits,
    parse_lanes,
    parse_maxspeed,
    parse_refs,
)

REPO_ROOT = TOOLS_DIR.parent
DEFAULT_EXTERNAL_ROOT = Path(r"D:\Antigravity\speed-limit")

OVERPASS_MIRRORS = [
    "https://overpass.openstreetmap.fr/api/interpreter",
    "https://overpass-api.de/api/interpreter",
    "https://lz4.overpass-api.de/api/interpreter",
    "https://maps.vk.com/osm/tools/overpass/api/interpreter",
]

USER_AGENT = "india-speed-limit-db/1.0 (https://github.com/open-india-speed-limits)"
EARTH_RADIUS_KM = 6371.0088
MAX_FILE_BYTES = 40 * 1024 * 1024
NE_REF_RE = re.compile(r"^(NE)[\s-]*(\d+[A-Z]?)$")

# Complete mapping of all 36 Indian States and Union Territories (ISO 3166-2 -> (name, rule_slug))
INDIAN_STATES: dict[str, tuple[str, str]] = {
    "IN-AN": ("Andaman and Nicobar Islands", "andaman_and_nicobar_islands"),
    "IN-AP": ("Andhra Pradesh", "andhra_pradesh"),
    "IN-AR": ("Arunachal Pradesh", "arunachal_pradesh"),
    "IN-AS": ("Assam", "assam"),
    "IN-BR": ("Bihar", "bihar"),
    "IN-CG": ("Chhattisgarh", "chhattisgarh"),
    "IN-CH": ("Chandigarh", "chandigarh"),
    "IN-DH": ("Dadra and Nagar Haveli and Daman and Diu", "dadra_and_nagar_haveli_and_daman_and_diu"),
    "IN-DL": ("Delhi", "delhi"),
    "IN-GA": ("Goa", "goa"),
    "IN-GJ": ("Gujarat", "gujarat"),
    "IN-HP": ("Himachal Pradesh", "himachal_pradesh"),
    "IN-HR": ("Haryana", "haryana"),
    "IN-JH": ("Jharkhand", "jharkhand"),
    "IN-JK": ("Jammu and Kashmir", "jammu_and_kashmir"),
    "IN-KA": ("Karnataka", "karnataka"),
    "IN-KL": ("Kerala", "kerala"),
    "IN-LA": ("Ladakh", "ladakh"),
    "IN-LD": ("Lakshadweep", "lakshadweep"),
    "IN-MH": ("Maharashtra", "maharashtra"),
    "IN-ML": ("Meghalaya", "meghalaya"),
    "IN-MN": ("Manipur", "manipur"),
    "IN-MP": ("Madhya Pradesh", "madhya_pradesh"),
    "IN-MZ": ("Mizoram", "mizoram"),
    "IN-NL": ("Nagaland", "nagaland"),
    "IN-OD": ("Odisha", "odisha"),
    "IN-PB": ("Punjab", "punjab"),
    "IN-PY": ("Puducherry", "puducherry"),
    "IN-RJ": ("Rajasthan", "rajasthan"),
    "IN-SK": ("Sikkim", "sikkim"),
    "IN-TN": ("Tamil Nadu", "tamil_nadu"),
    "IN-TR": ("Tripura", "tripura"),
    "IN-TS": ("Telangana", "telangana"),
    "IN-UK": ("Uttarakhand", "uttarakhand"),
    "IN-UP": ("Uttar Pradesh", "uttar_pradesh"),
    "IN-WB": ("West Bengal", "west_bengal"),
}


def resolve_existing_path(rel_path: str, explicit: Path | None = None) -> Path:
    """Resolve a data/rules path from explicit arg, local repo, or main shared workspace."""
    if explicit is not None:
        return Path(explicit)
    local = REPO_ROOT / rel_path
    if local.exists():
        return local
    fallback = DEFAULT_EXTERNAL_ROOT / rel_path
    if fallback.exists():
        return fallback
    return local


def haversine_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    d_lat = math.radians(lat2 - lat1)
    d_lon = math.radians(lon2 - lon1)
    r_lat1 = math.radians(lat1)
    r_lat2 = math.radians(lat2)
    a = math.sin(d_lat / 2) ** 2 + math.cos(r_lat1) * math.cos(r_lat2) * math.sin(d_lon / 2) ** 2
    return EARTH_RADIUS_KM * 2.0 * math.atan2(math.sqrt(a), math.sqrt(1.0 - a))


def coords_length_km(coords: list[list[float]]) -> float:
    """Compute geodesic length in km for [[lat, lon], ...] polyline."""
    if not coords or len(coords) < 2:
        return 0.0
    total = 0.0
    for i in range(len(coords) - 1):
        p0, p1 = coords[i], coords[i + 1]
        total += haversine_km(p0[0], p0[1], p1[0], p1[1])
    return total


def normalize_ref(raw_ref: str | None) -> str | None:
    """Normalize NH/SH/NE refs when possible; otherwise return trimmed raw ref."""
    if not raw_ref:
        return None
    parts = []
    for part in raw_ref.split(";"):
        token = part.strip()
        if not token:
            continue
        nh_sh = parse_refs(token)
        if nh_sh:
            parts.extend(sorted(nh_sh))
            continue
        m_ne = NE_REF_RE.match(token.upper())
        if m_ne:
            parts.append(f"{m_ne.group(1)} {m_ne.group(2)}")
    if parts:
        # Deduplicate while preserving order
        seen = []
        for p in parts:
            if p not in seen:
                seen.append(p)
        return "; ".join(seen)
    cleaned = raw_ref.strip()
    return cleaned or None


def build_overpass_state_query(state_code: str, timeout: int = 120) -> str:
    """Build polite state-level Overpass QL query for motorways and major National Highways."""
    return (
        f"[out:json][timeout:{timeout}];\n"
        f'area["ISO3166-2"="{state_code}"]["admin_level"="4"]->.st;\n'
        "(\n"
        '  way(area.st)["highway"="motorway"];\n'
        '  way(area.st)["highway"~"^(trunk|primary)$"]["ref"~"(^|;)\\\\s*(NH|NE)[\\\\s-]*[0-9]+"];\n'
        ");\n"
        "out tags geom;"
    )


def fetch_overpass_with_retries(
    query: str,
    mirrors: list[str] | None = None,
    timeout: tuple[int, int] | int = (10, 95),
    max_attempts: int = 4,
    backoff_base: float = 2.0,
    session: Any = None,
    sleep_fn=time.sleep,
) -> dict[str, Any]:
    """Query Overpass across mirrors with exponential backoff retries."""
    endpoints = mirrors or OVERPASS_MIRRORS
    client = session or requests
    headers = {"User-Agent": USER_AGENT}
    last_err: Exception | None = None

    for attempt in range(max_attempts):
        for url in endpoints:
            try:
                resp = client.post(url, data={"data": query}, headers=headers, timeout=timeout)
                if resp.status_code == 200:
                    text = resp.text.lstrip()
                    if text.startswith("{"):
                        data = resp.json()
                        if "elements" in data:
                            return data
                    last_err = RuntimeError(f"Non-JSON 200 response from {url}: {text[:120]}")
                else:
                    last_err = RuntimeError(f"HTTP {resp.status_code} from {url}")
            except Exception as exc:  # noqa: BLE001
                last_err = exc
            print(f"    mirror retry ({url}): {last_err}", flush=True)
        if attempt + 1 < max_attempts:
            sleep_fn(backoff_base * (2 ** attempt))

    raise RuntimeError(f"All Overpass attempts failed: {last_err}")


def fetch_india_major_roads(
    out_path: Path,
    states: dict[str, tuple[str, str]] | None = None,
    mirrors: list[str] | None = None,
    polite_delay: float = 1.2,
    force: bool = False,
    session: Any = None,
    sleep_fn=time.sleep,
) -> dict[str, Any]:
    """Fetch India-wide Expressways and National Highways chunked by state and cache JSON."""
    out_path = Path(out_path)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    target_states = states or INDIAN_STATES

    cached: dict[str, Any] = {"states": {}}
    if out_path.exists() and not force:
        try:
            loaded = json.loads(out_path.read_text(encoding="utf-8"))
            if isinstance(loaded, dict) and isinstance(loaded.get("states"), dict):
                cached = loaded
        except json.JSONDecodeError:
            cached = {"states": {}}

    pending = [iso for iso in sorted(target_states) if force or iso not in cached["states"]]
    if not pending:
        return cached

    for idx, iso in enumerate(pending):
        state_name, slug = target_states[iso]
        print(f"[{idx + 1}/{len(pending)}] Fetching {iso} ({state_name})...", flush=True)
        query = build_overpass_state_query(iso)
        data = fetch_overpass_with_retries(
            query,
            mirrors=mirrors,
            session=session,
            sleep_fn=sleep_fn,
        )
        compact_elements = []
        for el in data.get("elements", []):
            if el.get("type") != "way" or not el.get("geometry"):
                continue
            compact_elements.append(
                {
                    "id": int(el["id"]),
                    "tags": el.get("tags", {}),
                    "geometry": [[round(p["lat"], 6), round(p["lon"], 6)] for p in el["geometry"]],
                }
            )
        cached["states"][iso] = {
            "state": state_name,
            "slug": slug,
            "elements": compact_elements,
        }
        cached["fetched_at"] = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
        # Save incrementally so interrupted runs resume cleanly
        out_path.write_text(json.dumps(cached, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
        print(f"  saved {len(compact_elements)} ways for {iso}", flush=True)
        if idx + 1 < len(pending) and polite_delay > 0:
            sleep_fn(polite_delay)

    return cached


def load_rules_catalog(rules_dir: Path | None = None) -> tuple[dict[str, Any], dict[str, dict[str, Any]]]:
    """Load verified national baseline and per-state rule files from database/rules/."""
    rdir = rules_dir or resolve_existing_path("database/rules")
    if not rdir.exists():
        # Check sibling swarm-rules-researcher worktrees if present under worktrees root
        worktrees_root = REPO_ROOT.parent
        for candidate in worktrees_root.glob("swarm-rules-researcher-*/database/rules"):
            if candidate.exists():
                rdir = candidate
                break

    morth_path = rdir / "india_morth.json"
    morth = json.loads(morth_path.read_text(encoding="utf-8")) if morth_path.exists() else {}

    state_rules: dict[str, dict[str, Any]] = {}
    states_dir = rdir / "states"
    if states_dir.exists():
        for p in sorted(states_dir.glob("*.json")):
            data = json.loads(p.read_text(encoding="utf-8"))
            slug = data.get("slug") or p.stem
            state_rules[slug] = data

    # Fallback: ensure Kerala rule is available even in minimal test environments
    if "kerala" not in state_rules:
        kl_fallback = resolve_existing_path("data/rules/kerala_lmv.json")
        if kl_fallback.exists():
            kl_data = json.loads(kl_fallback.read_text(encoding="utf-8"))
            kl_data.setdefault("slug", "kerala")
            kl_data.setdefault("status", "verified" if kl_data.get("verified") else "not_known")
            state_rules["kerala"] = kl_data

    return morth, state_rules


def format_source_rule(rule_set: dict[str, Any] | None) -> str | None:
    """Create a concise human-readable citation string from rule sources."""
    if not rule_set:
        return None
    sources = rule_set.get("sources") or []
    if not sources:
        return None
    labels = []
    for src in sources:
        num = src.get("notificationNumber")
        date = src.get("date")
        title = src.get("title")
        if num and date:
            labels.append(f"{num} ({date})")
        elif num:
            labels.append(str(num))
        elif title:
            labels.append(str(title))
    jurisdiction = rule_set.get("jurisdiction")
    joined = "; ".join(labels)
    return f"{jurisdiction}: {joined}" if jurisdiction and joined else (joined or None)


def classify_india_way(tags: dict[str, str]) -> dict[str, Any]:
    """Classify an OSM way conservatively into EXPRESSWAY/NH/SH/UNKNOWN and lane/divider facts."""
    hw = tags.get("highway")
    maxspeed = parse_maxspeed(tags.get("maxspeed"))

    if hw not in MAIN_HIGHWAYS:
        return {"type": "UNKNOWN", "total_lanes": None, "divided": None, "maxspeed": maxspeed, "reasons": ["not a main carriageway"]}
    if tags.get("junction") in ("roundabout", "circular"):
        return {"type": "UNKNOWN", "total_lanes": None, "divided": None, "maxspeed": maxspeed, "reasons": ["roundabout"]}

    oneway = tags.get("oneway") in ("yes", "true", "1", "-1")
    explicit_divided = tags.get("dual_carriageway") == "yes" or tags.get("divider") == "yes"

    if hw == "motorway":
        if oneway or explicit_divided:
            lanes = parse_lanes(tags.get("lanes"))
            total = (2 * lanes if lanes is not None else None) if oneway else lanes
            reasons = ["lanes missing or unparseable"] if total is None else []
            return {
                "type": "EXPRESSWAY",
                "total_lanes": total,
                "divided": True,
                "maxspeed": maxspeed,
                "reasons": reasons,
            }
        # Motorway without oneway/divider confirmation: do not assume expressway
        base = classify_way(tags)
        if base["type"] == "UNKNOWN" and base["reasons"] == ["no NH/SH ref"]:
            base["reasons"] = ["motorway without divided/oneway confirmation"]
        return base

    return classify_way(tags)


def resolve_segment(
    road_type: str,
    total_lanes: int | None,
    divided: bool | None,
    in_urban: bool | None,
    maxspeed_osm: int | None,
    posted_limit_kmh: int | None,
    rule_set: dict[str, Any] | None,
    state_code: str,
    classify_reasons: list[str] | None = None,
) -> dict[str, Any]:
    """Resolve legal LMV_M1 speed limit strictly from verified rules and facts. Never guesses."""
    classify_reasons = classify_reasons or []
    source_rule = format_source_rule(rule_set)

    if not rule_set or not rule_set.get("verified"):
        status = (rule_set or {}).get("status", "not_known")
        morth_applies = (rule_set or {}).get("morthDefaultApplies", True)
        if status == "partial_verified" and not morth_applies:
            reason = "state-wide M1 speed-limit gazette not verified (Madras HC quashed MoRTH S.O. 1522(E))"
        elif status == "partial_verified":
            reason = "state-wide M1 notification not verified (corridor-specific orders exist; general roads unconfirmed)"
        else:
            reason = "no verified state speed-limit notification (MoRTH S.O. 1522(E) default not confirmed locally)"
        return {
            "speed_limit_kmh": None,
            "speed_status": "not_known",
            "road_class": None,
            "reason": reason,
            "source_rule": source_rule,
            "verified": False,
        }

    limits: dict[str, int | None] = rule_set.get("limits") or {}
    require_sign = set(rule_set.get("requireSignEvidence") or [])
    osm_policy = rule_set.get("osmMaxspeedPolicy", "conflict_unknown")

    if road_type == "UNKNOWN":
        reason = classify_reasons[0] if classify_reasons else "road class could not be determined"
        return {
            "speed_limit_kmh": None,
            "speed_status": "not_known",
            "road_class": None,
            "reason": reason,
            "source_rule": source_rule,
            "verified": False,
        }

    # Determine road_class first where needed
    is_kerala = state_code == "IN-KL"
    is_chandigarh = state_code == "IN-CH"

    # Urban boundary check
    if in_urban is True:
        if is_kerala and road_type in ("NH", "SH", "EXPRESSWAY"):
            return {
                "speed_limit_kmh": None,
                "speed_status": "not_known",
                "road_class": None,
                "reason": "order does not say whether NH/SH inside city limits is 50, or road type unknown",
                "source_rule": source_rule,
                "verified": False,
            }
        urban_by_div = rule_set.get("urbanLimitsByDivided") or {}
        if urban_by_div and divided is not None:
            if divided and urban_by_div.get("divided_dual_carriageway_kmh") is not None:
                road_class = "NH_4_PLUS_LANE" if road_type == "NH" else ("SH_4_LANE" if road_type == "SH" else "URBAN")
            elif (not divided) and urban_by_div.get("undivided_single_carriageway_kmh") is not None:
                road_class = "NH_OTHER" if road_type == "NH" else ("SH_OTHER" if road_type == "SH" else "URBAN")
            else:
                road_class = "URBAN"
        else:
            road_class = "URBAN"
    else:
        if road_type == "EXPRESSWAY":
            if divided is True and total_lanes is not None and total_lanes >= 4:
                road_class = "EXPRESSWAY"
            elif total_lanes is None:
                return {
                    "speed_limit_kmh": None,
                    "speed_status": "not_known",
                    "road_class": None,
                    "reason": "lanes missing or unparseable",
                    "source_rule": source_rule,
                    "verified": False,
                }
            else:
                return {
                    "speed_limit_kmh": None,
                    "speed_status": "not_known",
                    "road_class": None,
                    "reason": "road class could not be determined",
                    "source_rule": source_rule,
                    "verified": False,
                }
        elif road_type in ("NH", "SH"):
            multi_cls = f"{road_type}_4_PLUS_LANE" if road_type == "NH" else f"{road_type}_4_LANE"
            other_cls = f"{road_type}_OTHER"
            if total_lanes is None:
                return {
                    "speed_limit_kmh": None,
                    "speed_status": "not_known",
                    "road_class": None,
                    "reason": "lanes missing or unparseable",
                    "source_rule": source_rule,
                    "verified": False,
                }
            if divided is None:
                return {
                    "speed_limit_kmh": None,
                    "speed_status": "not_known",
                    "road_class": None,
                    "reason": "road class could not be determined",
                    "source_rule": source_rule,
                    "verified": False,
                }
            if total_lanes >= 4 and divided:
                road_class = multi_cls
            elif total_lanes < 4:
                road_class = other_cls
            else:
                return {
                    "speed_limit_kmh": None,
                    "speed_status": "not_known",
                    "road_class": None,
                    "reason": "road class could not be determined",
                    "source_rule": source_rule,
                    "verified": False,
                }
        elif road_type in ("MDR", "OTHER"):
            road_class = road_type
        else:
            return {
                "speed_limit_kmh": None,
                "speed_status": "not_known",
                "road_class": None,
                "reason": "road class could not be determined",
                "source_rule": source_rule,
                "verified": False,
            }

        # Check urban ambiguity when urban polygon data is missing (in_urban is None)
        if in_urban is None:
            # Exceptions where urban status does not cause ambiguity:
            # 1) Access-controlled EXPRESSWAY (exempt from municipal street limits)
            # 2) Chandigarh UT (entirely an urban city jurisdiction)
            # 3) Rules where URBAN limit is null or identical to class limit
            class_limit = limits.get(road_class)
            urban_limit = limits.get("URBAN")
            if road_class != "EXPRESSWAY" and not is_chandigarh:
                if class_limit is not None and urban_limit is not None and urban_limit != class_limit:
                    return {
                        "speed_limit_kmh": None,
                        "speed_status": "not_known",
                        "road_class": road_class,
                        "reason": "urban status unknown",
                        "source_rule": source_rule,
                        "verified": False,
                    }

    gazette_limit = limits.get(road_class)
    if gazette_limit is None:
        reason = "no verified sign data" if road_class in require_sign else f"no limit defined for {road_class}"
        return {
            "speed_limit_kmh": None,
            "speed_status": "not_known",
            "road_class": road_class,
            "reason": reason,
            "source_rule": source_rule,
            "verified": False,
        }

    if posted_limit_kmh is not None:
        if posted_limit_kmh <= gazette_limit:
            return {
                "speed_limit_kmh": int(posted_limit_kmh),
                "speed_status": "known",
                "road_class": road_class,
                "reason": None,
                "source_rule": f"{source_rule} + verified posted sign",
                "verified": True,
            }
        return {
            "speed_limit_kmh": None,
            "speed_status": "not_known",
            "road_class": road_class,
            "reason": "posted limit above gazette limit: data conflict",
            "source_rule": source_rule,
            "verified": False,
        }

    if road_class in require_sign:
        return {
            "speed_limit_kmh": None,
            "speed_status": "not_known",
            "road_class": road_class,
            "reason": "no verified sign data",
            "source_rule": source_rule,
            "verified": False,
        }

    if osm_policy == "conflict_unknown" and maxspeed_osm is not None and maxspeed_osm != gazette_limit:
        return {
            "speed_limit_kmh": None,
            "speed_status": "not_known",
            "road_class": road_class,
            "reason": "OSM speed tag disagrees with gazette class; unverified",
            "source_rule": source_rule,
            "verified": False,
        }

    return {
        "speed_limit_kmh": int(gazette_limit),
        "speed_status": "known",
        "road_class": road_class,
        "reason": None,
        "source_rule": source_rule,
        "verified": True,
    }


def simplify_latlon_coords(coords: list[list[float]], tolerance: float = 0.0005, decimals: int = 5) -> list[list[float]]:
    """Simplify [[lat, lon], ...] polyline with Douglas-Peucker while keeping at least endpoints."""
    if len(coords) <= 2:
        return [[round(c[0], decimals), round(c[1], decimals)] for c in coords]
    line = LineString([(lon, lat) for lat, lon in coords])
    simp = line.simplify(tolerance, preserve_topology=False)
    pts = list(simp.coords)
    if len(pts) < 2:
        pts = [(coords[0][1], coords[0][0]), (coords[-1][1], coords[-1][0])]
    return [[round(lat, decimals), round(lon, decimals)] for lon, lat in pts]


def merge_contiguous_segments(segments: list[dict[str, Any]], tolerance: float = 0.0008, decimals: int = 5) -> list[dict[str, Any]]:
    """Merge contiguous segments sharing identical speed-limit metadata to keep national exports compact."""
    groups: dict[tuple[Any, ...], list[dict[str, Any]]] = defaultdict(list)
    for seg in segments:
        key = (
            seg["state_code"],
            seg["ref"],
            seg["highway"],
            seg["road_type"],
            seg["total_lanes"],
            seg["divided"],
            seg["in_urban"],
            seg["maxspeed_osm"],
            seg["posted_limit_kmh"],
            seg["speed_limit_kmh"],
            seg["speed_status"],
            seg["road_class"],
            seg["reason"],
            seg["source_rule"],
            seg["verified"],
        )
        groups[key].append(seg)

    merged_out: list[dict[str, Any]] = []
    for _, group in groups.items():
        if len(group) == 1:
            s = dict(group[0])
            s["coords"] = simplify_latlon_coords(s["coords"], tolerance=tolerance, decimals=decimals)
            merged_out.append(s)
            continue

        # Sort by way id for determinism, pick representative name (longest non-empty)
        group_sorted = sorted(group, key=lambda x: (x["osm_way_id"], x["part"]))
        names = [g["name"] for g in group_sorted if g.get("name")]
        rep_name = Counter(names).most_common(1)[0][0] if names else None
        base = dict(group_sorted[0])
        base["name"] = rep_name

        lines = []
        endpoint_to_way: dict[tuple[float, float], int] = {}
        for g in group_sorted:
            if len(g["coords"]) < 2:
                continue
            lines.append(LineString([(lon, lat) for lat, lon in g["coords"]]))
            start_pt = (round(g["coords"][0][1], 6), round(g["coords"][0][0], 6))
            end_pt = (round(g["coords"][-1][1], 6), round(g["coords"][-1][0], 6))
            endpoint_to_way.setdefault(start_pt, g["osm_way_id"])
            endpoint_to_way.setdefault(end_pt, g["osm_way_id"])
        if not lines:
            continue
        merged_geom = linemerge(lines)
        parts = [merged_geom] if merged_geom.geom_type == "LineString" else list(merged_geom.geoms)
        used_parts: dict[int, int] = defaultdict(int)
        for part_line in parts:
            raw_coords = [[lat, lon] for lon, lat in part_line.coords]
            if len(raw_coords) < 2:
                continue
            p_start = (round(part_line.coords[0][0], 6), round(part_line.coords[0][1], 6))
            p_end = (round(part_line.coords[-1][0], 6), round(part_line.coords[-1][1], 6))
            wid = endpoint_to_way.get(p_start) or endpoint_to_way.get(p_end) or base["osm_way_id"]
            part_idx = used_parts[wid]
            used_parts[wid] += 1
            length_km = round(coords_length_km(raw_coords), 4)
            simp_coords = simplify_latlon_coords(raw_coords, tolerance=tolerance, decimals=decimals)
            rec = dict(base)
            rec["osm_way_id"] = wid
            rec["part"] = part_idx
            rec["id"] = f"{base['state_code']}-{wid}-{part_idx}"
            rec["length_km"] = length_km
            rec["coords"] = simp_coords
            merged_out.append(rec)

    merged_out.sort(key=lambda r: (r["state_code"], r["osm_way_id"], r["part"]))
    return merged_out


def to_geojson_feature(seg: dict[str, Any], decimals: int = 5) -> dict[str, Any]:
    """Convert internal segment dict (with [lat, lon] coords) to RFC 7946 GeoJSON Feature."""
    props = {
        "id": seg["id"],
        "osm_way_id": seg["osm_way_id"],
        "state": seg["state"],
        "state_code": seg["state_code"],
        "ref": seg["ref"],
        "name": seg["name"],
        "highway": seg["highway"],
        "road_type": seg["road_type"],
        "total_lanes": seg["total_lanes"],
        "divided": seg["divided"],
        "in_urban": seg["in_urban"],
        "maxspeed_osm": seg["maxspeed_osm"],
        "posted_limit_kmh": seg["posted_limit_kmh"],
        "speed_limit_kmh": seg["speed_limit_kmh"],
        "speed_status": seg["speed_status"],
        "road_class": seg["road_class"],
        "reason": seg["reason"],
        "source_rule": seg["source_rule"],
        "verified": seg["verified"],
        "length_km": seg["length_km"],
    }
    return {
        "type": "Feature",
        "id": seg["id"],
        "geometry": {
            "type": "LineString",
            "coordinates": [[round(lon, decimals), round(lat, decimals)] for lat, lon in seg["coords"]],
        },
        "properties": props,
    }


def to_jsonl_record(seg: dict[str, Any], decimals: int = 5) -> dict[str, Any]:
    """Convert internal segment dict to JSONL schema object."""
    return {
        "id": seg["id"],
        "osm_way_id": seg["osm_way_id"],
        "part": seg["part"],
        "state": seg["state"],
        "state_code": seg["state_code"],
        "ref": seg["ref"],
        "name": seg["name"],
        "highway": seg["highway"],
        "road_type": seg["road_type"],
        "total_lanes": seg["total_lanes"],
        "divided": seg["divided"],
        "in_urban": seg["in_urban"],
        "maxspeed_osm": seg["maxspeed_osm"],
        "posted_limit_kmh": seg["posted_limit_kmh"],
        "speed_limit_kmh": seg["speed_limit_kmh"],
        "speed_status": seg["speed_status"],
        "road_class": seg["road_class"],
        "reason": seg["reason"],
        "source_rule": seg["source_rule"],
        "verified": seg["verified"],
        "length_km": seg["length_km"],
        "coords": [[round(lat, decimals), round(lon, decimals)] for lat, lon in seg["coords"]],
    }


def load_kerala_segments(
    segments_path: Path,
    kerala_raw_path: Path,
    kerala_rule: dict[str, Any],
    posted_limits: dict[int, int] | None = None,
) -> list[dict[str, Any]]:
    """Load urban-split Kerala NH/SH segments and resolve speed limits using verified Kerala rules."""
    way_meta: dict[int, dict[str, Any]] = {}
    if kerala_raw_path.exists():
        raw_data = json.loads(kerala_raw_path.read_text(encoding="utf-8"))
        for el in raw_data.get("elements", []):
            if el.get("type") == "way":
                tags = el.get("tags", {})
                way_meta[int(el["id"])] = {
                    "tags": tags,
                    "highway": tags.get("highway"),
                    "name": tags.get("name:en") or tags.get("name") or None,
                }

    posted_limits = posted_limits or {}
    out: list[dict[str, Any]] = []
    for line in Path(segments_path).read_text(encoding="utf-8").splitlines():
        if not line.strip():
            continue
        seg = json.loads(line)
        coords = seg.get("coords") or []
        if len(coords) < 2:
            continue
        wid = int(seg["id"])
        part = int(seg.get("part", 0))
        meta = way_meta.get(wid, {})
        tags = meta.get("tags", {})
        reasons = classify_way(tags)["reasons"] if tags else []
        road_type = seg.get("type", "UNKNOWN")
        posted = seg.get("posted") if seg.get("posted") is not None else posted_limits.get(wid)

        resolved = resolve_segment(
            road_type=road_type,
            total_lanes=seg.get("total_lanes"),
            divided=seg.get("divided"),
            in_urban=seg.get("in_urban"),
            maxspeed_osm=seg.get("maxspeed"),
            posted_limit_kmh=posted,
            rule_set=kerala_rule,
            state_code="IN-KL",
            classify_reasons=reasons,
        )
        out.append(
            {
                "id": f"IN-KL-{wid}-{part}",
                "osm_way_id": wid,
                "part": part,
                "state": "Kerala",
                "state_code": "IN-KL",
                "ref": normalize_ref(seg.get("ref")),
                "name": meta.get("name"),
                "highway": meta.get("highway"),
                "road_type": road_type,
                "total_lanes": seg.get("total_lanes"),
                "divided": seg.get("divided"),
                "in_urban": seg.get("in_urban"),
                "maxspeed_osm": seg.get("maxspeed"),
                "posted_limit_kmh": posted,
                **resolved,
                "length_km": round(coords_length_km(coords), 4),
                "coords": coords,
            }
        )
    return out


def process_india_raw_state(
    state_code: str,
    state_name: str,
    elements: list[dict[str, Any]],
    rule_set: dict[str, Any] | None,
    overrides: dict[int, tuple[int, bool]],
    posted_limits: dict[int, int],
    exclude_way_ids: set[int] | None = None,
) -> list[dict[str, Any]]:
    """Classify and resolve Overpass ways for one state/UT."""
    exclude_way_ids = exclude_way_ids or set()
    out: list[dict[str, Any]] = []
    seen_ids: set[int] = set()

    for el in elements:
        wid = int(el["id"])
        if wid in exclude_way_ids or wid in seen_ids:
            continue
        seen_ids.add(wid)
        coords = el.get("geometry") or []
        if len(coords) < 2:
            continue
        tags = el.get("tags") or {}
        coords_oriented = list(reversed(coords)) if tags.get("oneway") == "-1" else list(coords)

        c = apply_override(classify_india_way(tags), wid, overrides)
        c = apply_posted_limit(c, wid, posted_limits)
        resolved = resolve_segment(
            road_type=c["type"],
            total_lanes=c["total_lanes"],
            divided=c["divided"],
            in_urban=None,
            maxspeed_osm=c["maxspeed"],
            posted_limit_kmh=c.get("posted"),
            rule_set=rule_set,
            state_code=state_code,
            classify_reasons=c.get("reasons"),
        )
        out.append(
            {
                "id": f"{state_code}-{wid}-0",
                "osm_way_id": wid,
                "part": 0,
                "state": state_name,
                "state_code": state_code,
                "ref": normalize_ref(tags.get("ref")),
                "name": tags.get("name:en") or tags.get("name") or None,
                "highway": tags.get("highway"),
                "road_type": c["type"],
                "total_lanes": c["total_lanes"],
                "divided": c["divided"],
                "in_urban": None,
                "maxspeed_osm": c["maxspeed"],
                "posted_limit_kmh": c.get("posted"),
                **resolved,
                "length_km": round(coords_length_km(coords_oriented), 4),
                "coords": coords_oriented,
            }
        )
    return out


def compute_summary(segments: list[dict[str, Any]], state_rules: dict[str, dict[str, Any]]) -> dict[str, Any]:
    """Compute aggregate statistics by state, road_type, speed limit, and unknown reason."""
    total_km = 0.0
    known_km = 0.0
    not_known_km = 0.0
    known_cnt = 0
    not_known_cnt = 0

    by_road_type: dict[str, dict[str, Any]] = defaultdict(lambda: {"segments": 0, "total_km": 0.0, "known_km": 0.0, "not_known_km": 0.0})
    by_speed_limit: dict[str, dict[str, Any]] = defaultdict(lambda: {"segments": 0, "total_km": 0.0})
    by_unknown_reason: dict[str, dict[str, Any]] = defaultdict(lambda: {"segments": 0, "total_km": 0.0})
    by_state: dict[str, dict[str, Any]] = {}

    for code, (name, slug) in sorted(INDIAN_STATES.items()):
        rule = state_rules.get(slug, {})
        by_state[code] = {
            "state": name,
            "state_code": code,
            "verified_rules": bool(rule.get("verified", False)),
            "segments": 0,
            "total_km": 0.0,
            "known_segments": 0,
            "known_km": 0.0,
            "not_known_segments": 0,
            "not_known_km": 0.0,
            "by_road_type": defaultdict(lambda: {"segments": 0, "total_km": 0.0, "known_km": 0.0, "not_known_km": 0.0}),
        }

    for seg in segments:
        km = float(seg["length_km"])
        is_known = seg["speed_status"] == "known"
        rtype = seg["road_type"]
        code = seg["state_code"]

        total_km += km
        if is_known:
            known_cnt += 1
            known_km += km
            lim_key = str(seg["speed_limit_kmh"])
        else:
            not_known_cnt += 1
            not_known_km += km
            lim_key = "not_known"
            reason_key = seg.get("reason") or "unspecified"
            by_unknown_reason[reason_key]["segments"] += 1
            by_unknown_reason[reason_key]["total_km"] += km

        by_speed_limit[lim_key]["segments"] += 1
        by_speed_limit[lim_key]["total_km"] += km

        rt = by_road_type[rtype]
        rt["segments"] += 1
        rt["total_km"] += km
        rt["known_km" if is_known else "not_known_km"] += km

        st = by_state[code]
        st["segments"] += 1
        st["total_km"] += km
        if is_known:
            st["known_segments"] += 1
            st["known_km"] += km
        else:
            st["not_known_segments"] += 1
            st["not_known_km"] += km
        st_rt = st["by_road_type"][rtype]
        st_rt["segments"] += 1
        st_rt["total_km"] += km
        st_rt["known_km" if is_known else "not_known_km"] += km

    def _round_map(m: dict[str, dict[str, Any]]) -> dict[str, dict[str, Any]]:
        out = {}
        for k, v in sorted(m.items()):
            out[k] = {dk: (round(dv, 2) if isinstance(dv, float) else dv) for dk, dv in v.items()}
        return out

    cleaned_states = {}
    for code, st in sorted(by_state.items()):
        cleaned_states[code] = {
            "state": st["state"],
            "state_code": st["state_code"],
            "verified_rules": st["verified_rules"],
            "segments": st["segments"],
            "total_km": round(st["total_km"], 2),
            "known_segments": st["known_segments"],
            "known_km": round(st["known_km"], 2),
            "not_known_segments": st["not_known_segments"],
            "not_known_km": round(st["not_known_km"], 2),
            "by_road_type": _round_map(st["by_road_type"]),
        }

    return {
        "generated_at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "vehicle_class": "LMV_M1",
        "totals": {
            "segments": len(segments),
            "total_km": round(total_km, 2),
            "known_segments": known_cnt,
            "known_km": round(known_km, 2),
            "not_known_segments": not_known_cnt,
            "not_known_km": round(not_known_km, 2),
            "known_pct_km": round((known_km / total_km * 100.0) if total_km > 0 else 0.0, 2),
        },
        "by_road_type": _round_map(by_road_type),
        "by_speed_limit": _round_map(by_speed_limit),
        "by_unknown_reason": dict(sorted(_round_map(by_unknown_reason).items(), key=lambda kv: kv[1]["total_km"], reverse=True)),
        "by_state": cleaned_states,
    }


def write_geojson(path: Path, features: list[dict[str, Any]]) -> int:
    """Write compact GeoJSON FeatureCollection and enforce < 40 MB size limit."""
    path.parent.mkdir(parents=True, exist_ok=True)
    payload = {"type": "FeatureCollection", "features": features}
    data = json.dumps(payload, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    if len(data) >= MAX_FILE_BYTES:
        raise ValueError(f"{path} exceeds 40 MB ({len(data):,} bytes)")
    path.write_bytes(data)
    return len(data)


def build_database(
    kerala_segments_path: Path | None = None,
    kerala_raw_path: Path | None = None,
    india_raw_path: Path | None = None,
    rules_dir: Path | None = None,
    overrides_path: Path | None = None,
    posted_limits_path: Path | None = None,
    out_dir: Path | None = None,
    fetch_missing: bool = False,
) -> dict[str, Any]:
    """Build all outputs under database/roads/ and return summary statistics."""
    kerala_seg_file = resolve_existing_path("data/build/segments.jsonl", kerala_segments_path)
    kerala_raw_file = resolve_existing_path("data/raw/kerala_nh_sh.json", kerala_raw_path)
    india_raw_file = india_raw_path or (REPO_ROOT / "data" / "raw" / "india_major_roads.json")
    out_roads_dir = out_dir or (REPO_ROOT / "database" / "roads")
    out_roads_dir.mkdir(parents=True, exist_ok=True)

    _, state_rules = load_rules_catalog(rules_dir)
    overrides = load_overrides(overrides_path if overrides_path is not None else DEFAULT_OVERRIDES)
    posted_limits = load_posted_limits(posted_limits_path if posted_limits_path is not None else DEFAULT_POSTED_LIMITS)

    # 1) Kerala full detail (NH + SH + urban splits)
    kerala_segments = load_kerala_segments(
        kerala_seg_file,
        kerala_raw_file,
        state_rules.get("kerala", {}),
        posted_limits=posted_limits,
    )
    kerala_way_ids = {seg["osm_way_id"] for seg in kerala_segments}

    # 2) India-wide Expressways + NH
    if fetch_missing or not india_raw_file.exists():
        india_raw = fetch_india_major_roads(india_raw_file)
    else:
        india_raw = json.loads(india_raw_file.read_text(encoding="utf-8"))

    india_other_segments: list[dict[str, Any]] = []
    kerala_extra_motorways: list[dict[str, Any]] = []
    for state_code, payload in sorted((india_raw.get("states") or {}).items()):
        if state_code not in INDIAN_STATES:
            continue
        state_name, slug = INDIAN_STATES[state_code]
        exclude = kerala_way_ids if state_code == "IN-KL" else set()
        segs = process_india_raw_state(
            state_code=state_code,
            state_name=state_name,
            elements=payload.get("elements", []),
            rule_set=state_rules.get(slug),
            overrides=overrides,
            posted_limits=posted_limits,
            exclude_way_ids=exclude,
        )
        if state_code == "IN-KL":
            kerala_extra_motorways.extend(segs)
        else:
            india_other_segments.extend(segs)

    kerala_all = kerala_segments + kerala_extra_motorways

    # 3) Export compact national major roads (Expressways + NH across all India)
    # Merge contiguous identical-property ways for compact national map (< 40 MB)
    kerala_major = [s for s in kerala_all if s["road_type"] in ("EXPRESSWAY", "NH")]
    all_major_raw = kerala_major + india_other_segments
    major_merged = merge_contiguous_segments(all_major_raw, tolerance=0.0008, decimals=5)

    # Full JSONL combines full Kerala detail + merged national Expressways/NH outside Kerala
    # (Preserves exact total km while staying comfortably < 40 MB)
    non_kerala_merged = [s for s in major_merged if s["state_code"] != "IN-KL"]
    all_jsonl_segments = kerala_all + non_kerala_merged

    # Write kerala_roads.geojson (full Kerala NH/SH detail, rounded 5 decimals)
    kerala_features = [to_geojson_feature(s, decimals=5) for s in kerala_all]
    kl_bytes = write_geojson(out_roads_dir / "kerala_roads.geojson", kerala_features)

    # Write india_major_roads.geojson (merged & simplified national corridors)
    major_features = [to_geojson_feature(s, decimals=5) for s in major_merged]
    in_bytes = write_geojson(out_roads_dir / "india_major_roads.geojson", major_features)

    # Write india_roads.jsonl
    jsonl_path = out_roads_dir / "india_roads.jsonl"
    with jsonl_path.open("w", encoding="utf-8") as f:
        for seg in all_jsonl_segments:
            f.write(json.dumps(to_jsonl_record(seg, decimals=5), ensure_ascii=False, separators=(",", ":")) + "\n")
    jsonl_bytes = jsonl_path.stat().st_size
    if jsonl_bytes >= MAX_FILE_BYTES:
        raise ValueError(f"{jsonl_path} exceeds 40 MB ({jsonl_bytes:,} bytes)")

    # Write india_roads_summary.json (computed over all_jsonl_segments so km totals are exact)
    summary = compute_summary(all_jsonl_segments, state_rules)
    summary_path = out_roads_dir / "india_roads_summary.json"
    summary_path.write_text(json.dumps(summary, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    print(
        f"Built database in {out_roads_dir}:\n"
        f"  kerala_roads.geojson: {len(kerala_features)} features ({kl_bytes / (1024 * 1024):.2f} MB)\n"
        f"  india_major_roads.geojson: {len(major_features)} features ({in_bytes / (1024 * 1024):.2f} MB)\n"
        f"  india_roads.jsonl: {len(all_jsonl_segments)} segments ({jsonl_bytes / (1024 * 1024):.2f} MB)\n"
        f"  total_km: {summary['totals']['total_km']} km "
        f"(known: {summary['totals']['known_km']} km, not_known: {summary['totals']['not_known_km']} km)"
    )
    return summary


def main():
    parser = argparse.ArgumentParser(description="Fetch Overpass data and build Indian road speed-limit database.")
    parser.add_argument("--fetch", action="store_true", help="Fetch missing states from Overpass API into data/raw/india_major_roads.json")
    parser.add_argument("--force-fetch", action="store_true", help="Re-fetch all 36 states from Overpass API")
    parser.add_argument("--rules-dir", type=Path, default=None, help="Path to database/rules directory")
    parser.add_argument("--india-raw", type=Path, default=None, help="Path to cached data/raw/india_major_roads.json")
    parser.add_argument("--out-dir", type=Path, default=None, help="Output directory (default: database/roads)")
    args = parser.parse_args()

    india_raw = args.india_raw or (REPO_ROOT / "data" / "raw" / "india_major_roads.json")
    if args.force_fetch:
        fetch_india_major_roads(india_raw, force=True)
    elif args.fetch:
        fetch_india_major_roads(india_raw, force=False)

    build_database(
        india_raw_path=india_raw,
        rules_dir=args.rules_dir,
        out_dir=args.out_dir,
        fetch_missing=args.fetch,
    )


if __name__ == "__main__":
    main()
