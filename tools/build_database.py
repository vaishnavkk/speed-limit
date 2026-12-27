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

import numpy as np
from pyproj import Transformer
import requests
from shapely import STRtree, make_valid, prepare, transform as shapely_transform
from shapely.geometry import LineString, Point, Polygon
from shapely.ops import linemerge, polygonize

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

OVERPASS_MIRRORS = [
    "https://overpass.openstreetmap.fr/api/interpreter",
    "https://overpass-api.de/api/interpreter",
    "https://lz4.overpass-api.de/api/interpreter",
    "https://maps.vk.com/osm/tools/overpass/api/interpreter",
]

USER_AGENT = "india-speed-limit-db/1.0 (https://github.com/open-india-speed-limits)"
EARTH_RADIUS_KM = 6371.0088
MAX_FILE_BYTES = 38 * 1024 * 1024
INDIA_METRIC_CRS = "EPSG:7755"  # WGS 84 / India NSF LCC (metric CRS across all of India)
WGS84_CRS = "EPSG:4326"
URBAN_BUFFER_METRES = 200.0
SCHOOL_ZONE_BUFFER_METRES = 100.0
MIN_URBAN_PART_METRES = 1.0
MAJOR_ROADS_MAX_BYTES = 35 * 1024 * 1024
NE_REF_RE = re.compile(r"^(NE)[\s-]*(\d+[A-Z]?)$")


def road_tier_for_type(road_type: str | None) -> str:
    """Map road_type to simplified web map tier: expressway | nh | sh | small."""
    if road_type == "EXPRESSWAY":
        return "expressway"
    if road_type == "NH":
        return "nh"
    if road_type == "SH":
        return "sh"
    return "small"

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
    """Resolve a data/rules path from explicit arg or repository root."""
    if explicit is not None:
        return Path(explicit)
    return REPO_ROOT / rel_path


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


def build_overpass_urban_query(timeout: int = 90) -> str:
    """Build Overpass QL query for Indian municipal corporations, municipalities, and cities/towns."""
    return (
        f"[out:json][timeout:{timeout}];\n"
        'area["ISO3166-1"="IN"]->.in;\n'
        "(\n"
        '  rel(area.in)["boundary"="administrative"]["admin_level"="8"];\n'
        '  way(area.in)["boundary"="administrative"]["admin_level"="8"];\n'
        '  rel(area.in)["boundary"="administrative"]["admin_level"~"^(9|10)$"]["name"~"(Municipal|Corporation|Cantonment|Palika|Parishad|Nagar Nigam)",i];\n'
        '  way(area.in)["boundary"="administrative"]["admin_level"~"^(9|10)$"]["name"~"(Municipal|Corporation|Cantonment|Palika|Parishad|Nagar Nigam)",i];\n'
        '  rel(area.in)["place"~"^(city|town)$"];\n'
        '  way(area.in)["place"~"^(city|town)$"];\n'
        ");\n"
        "out geom;"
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
        out_path.write_text(json.dumps(cached, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
        print(f"  saved {len(compact_elements)} ways for {iso}", flush=True)
        if idx + 1 < len(pending) and polite_delay > 0:
            sleep_fn(polite_delay)

    return cached


def fetch_india_urban_boundaries(
    out_path: Path,
    mirrors: list[str] | None = None,
    force: bool = False,
    session: Any = None,
) -> dict[str, Any]:
    """Fetch and cache Indian OSM municipal/city/town boundary polygons."""
    out_path = Path(out_path)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    if out_path.exists() and not force:
        return json.loads(out_path.read_text(encoding="utf-8"))
    data = fetch_overpass_with_retries(build_overpass_urban_query(), mirrors=mirrors, session=session)
    out_path.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    return data


def _is_urban_boundary_element(tags: dict[str, str]) -> bool:
    """Keep only genuine municipal/city/town elements and exclude rural districts/blocks."""
    al = tags.get("admin_level")
    place = tags.get("place")
    name = (tags.get("name") or "").lower()
    if place in ("city", "town"):
        return True
    if al == "8":
        return True
    if al in ("9", "10") and any(k in name for k in ("municipal", "corporation", "cantonment", "palika", "parishad", "nagar nigam")):
        return True
    return False


def _project_geom(geom: Any, transformer: Transformer) -> Any:
    """Reproject a Shapely geometry via Shapely 2.x vectorized coordinate transform."""
    return shapely_transform(geom, lambda coords: np.column_stack(transformer.transform(coords[:, 0], coords[:, 1])))


class OsmUrbanPolygonIndex:
    """Spatial index over cached OSM municipal/city/town polygons projected to EPSG:7755 (metres)."""

    def __init__(
        self,
        polygons_metric: list[Polygon],
        buffer_m: float = URBAN_BUFFER_METRES,
        names: list[str] | None = None,
    ):
        self.to_metric = Transformer.from_crs(WGS84_CRS, INDIA_METRIC_CRS, always_xy=True)
        self.to_wgs = Transformer.from_crs(INDIA_METRIC_CRS, WGS84_CRS, always_xy=True)
        raw_names = names if names and len(names) == len(polygons_metric) else ["" for _ in polygons_metric]
        self.buffered: list[Any] = []
        self.poly_names: list[str] = []
        for poly, name in zip(polygons_metric, raw_names):
            if not poly.is_empty:
                b = poly.buffer(buffer_m)
                prepare(b)
                self.buffered.append(b)
                self.poly_names.append(name)
        self.tree = STRtree(self.buffered) if self.buffered else None

    @classmethod
    def from_overpass_json(
        cls,
        path: Path | None,
        buffer_m: float = URBAN_BUFFER_METRES,
        buffer_deg: float | None = None,
    ) -> OsmUrbanPolygonIndex:
        effective_buffer_m = 0.0 if buffer_deg == 0.0 else buffer_m
        if path is None or not Path(path).exists():
            return cls([], buffer_m=effective_buffer_m)
        to_metric = Transformer.from_crs(WGS84_CRS, INDIA_METRIC_CRS, always_xy=True)
        data = json.loads(Path(path).read_text(encoding="utf-8"))
        polygons: list[Polygon] = []
        poly_names: list[str] = []
        for el in data.get("elements", []):
            tags = el.get("tags") or {}
            if not _is_urban_boundary_element(tags):
                continue
            el_name = (tags.get("name:en") or tags.get("name") or "").strip()
            etype = el.get("type")
            if etype == "way":
                geom = el.get("geometry") or []
                if len(geom) >= 3:
                    pts = [(p["lon"], p["lat"]) for p in geom]
                    if pts[0] != pts[-1]:
                        pts.append(pts[0])
                    if len(pts) >= 4:
                        poly = _project_geom(Polygon(pts), to_metric)
                        if not poly.is_valid:
                            poly = make_valid(poly)
                        if poly.geom_type == "Polygon" and not poly.is_empty:
                            polygons.append(poly)
                            poly_names.append(el_name)
                        elif poly.geom_type == "MultiPolygon":
                            for g in poly.geoms:
                                if not g.is_empty:
                                    polygons.append(g)
                                    poly_names.append(el_name)
            elif etype == "relation":
                outer_lines = []
                for m in el.get("members", []):
                    if m.get("type") == "way" and m.get("role", "outer") in ("outer", "") and len(m.get("geometry") or []) >= 2:
                        outer_lines.append(_project_geom(LineString([(p["lon"], p["lat"]) for p in m["geometry"]]), to_metric))
                if outer_lines:
                    for poly in polygonize(outer_lines):
                        if not poly.is_valid:
                            poly = make_valid(poly)
                        if poly.geom_type == "Polygon" and not poly.is_empty:
                            polygons.append(poly)
                            poly_names.append(el_name)
        return cls(polygons, buffer_m=effective_buffer_m, names=poly_names)

    def split_coords_with_context(
        self,
        coords: list[list[float]],
    ) -> list[tuple[list[list[float]], bool | None, frozenset[str]]]:
        """Split [[lat, lon], ...] in metric CRS into urban (True + matched names) and unmapped-outside (None)."""
        if not coords or len(coords) < 2:
            return []
        if self.tree is None:
            return [(coords, None, frozenset())]
        line_metric = _project_geom(LineString([(lon, lat) for lat, lon in coords]), self.to_metric)
        hits = self.tree.query(line_metric, predicate="intersects")
        if len(hits) == 0:
            return [(coords, None, frozenset())]

        inside_parts: list[tuple[float, list[list[float]], bool | None, frozenset[str]]] = []
        outside_geom = line_metric
        for idx in hits:
            poly = self.buffered[idx]
            zone_name = self.poly_names[idx]
            inter = line_metric.intersection(poly)
            if not inter.is_empty:
                names_set = frozenset({zone_name}) if zone_name else frozenset()
                for sub in _extract_linestrings(inter):
                    if sub.length < MIN_URBAN_PART_METRES:
                        continue
                    pos = line_metric.project(sub.interpolate(0.5, normalized=True))
                    sub_wgs = _project_geom(sub, self.to_wgs)
                    inside_parts.append((pos, [[round(lat, 6), round(lon, 6)] for lon, lat in sub_wgs.coords], True, names_set))
                outside_geom = outside_geom.difference(poly)

        if not inside_parts:
            return [(coords, None, frozenset())]

        pieces = list(inside_parts)
        for sub in _extract_linestrings(outside_geom):
            if sub.length < MIN_URBAN_PART_METRES:
                continue
            pos = line_metric.project(sub.interpolate(0.5, normalized=True))
            sub_wgs = _project_geom(sub, self.to_wgs)
            pieces.append((pos, [[round(lat, 6), round(lon, 6)] for lon, lat in sub_wgs.coords], None, frozenset()))
        pieces.sort(key=lambda item: item[0])
        return [(c, flag, names) for _, c, flag, names in pieces if len(c) >= 2]

    def split_coords(self, coords: list[list[float]]) -> list[tuple[list[list[float]], bool | None]]:
        """Split [[lat, lon], ...] in metric CRS into urban (True) and unmapped-outside (None) parts."""
        return [(c, flag) for c, flag, _ in self.split_coords_with_context(coords)]


def _extract_linestrings(geom: Any) -> list[LineString]:
    if geom.is_empty:
        return []
    if geom.geom_type == "LineString":
        return [geom] if len(geom.coords) >= 2 else []
    if geom.geom_type in ("MultiLineString", "GeometryCollection"):
        out = []
        for g in geom.geoms:
            out.extend(_extract_linestrings(g))
        return out
    return []


def load_rules_catalog(rules_dir: Path | None = None) -> tuple[dict[str, Any], dict[str, dict[str, Any]]]:
    """Load verified national baseline and per-state rule files from database/rules/."""
    rdir = rules_dir or resolve_existing_path("database/rules")

    morth_path = rdir / "india_morth.json"
    morth = json.loads(morth_path.read_text(encoding="utf-8")) if morth_path.exists() else {}

    state_rules: dict[str, dict[str, Any]] = {}
    states_dir = rdir / "states"
    if states_dir.exists():
        for p in sorted(states_dir.glob("*.json")):
            data = json.loads(p.read_text(encoding="utf-8"))
            slug = data.get("slug") or p.stem
            state_rules[slug] = data

    if "kerala" not in state_rules:
        kl_fallback = resolve_existing_path("data/rules/kerala_lmv.json")
        if kl_fallback.exists():
            kl_data = json.loads(kl_fallback.read_text(encoding="utf-8"))
            kl_data.setdefault("slug", "kerala")
            kl_data.setdefault("status", "verified" if kl_data.get("verified") else "not_known")
            state_rules["kerala"] = kl_data

    return morth, state_rules


def format_source_rule(rule_set: dict[str, Any] | None, suffix: str | None = None) -> str | None:
    """Create a concise human-readable citation string from rule sources."""
    if not rule_set:
        return None
    sources = rule_set.get("sources") or []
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
    base = f"{jurisdiction}: {joined}" if jurisdiction and joined else (joined or None)
    if base and suffix:
        return f"{base} {suffix}"
    return base


def classify_india_way(tags: dict[str, str], state_code: str | None = None) -> dict[str, Any]:
    """Classify an OSM way conservatively into EXPRESSWAY/NH/SH/OTHER/UNKNOWN and lane/divider facts."""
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
            # MoRTH S.O. 1522(E) defines Expressways by access-controlled class without requiring lane count
            return {
                "type": "EXPRESSWAY",
                "total_lanes": total,
                "divided": True,
                "maxspeed": maxspeed,
                "reasons": [],
            }
        base = classify_way(tags)
        if base["type"] == "UNKNOWN" and base["reasons"] == ["no NH/SH ref"]:
            base["reasons"] = ["motorway without divided/oneway confirmation"]
        return base

    base = classify_way(tags)
    if state_code == "IN-LD" and base["type"] == "UNKNOWN" and base["reasons"] == ["no NH/SH ref"]:
        # Lakshadweep has zero NH/SH corridors; treat main UT roads (tertiary/unclassified/etc.) as OTHER
        lanes = parse_lanes(tags.get("lanes"))
        divided = True if (oneway or explicit_divided) else False
        total = (2 * lanes if lanes is not None else None) if oneway else lanes
        return {
            "type": "OTHER",
            "total_lanes": total,
            "divided": divided,
            "maxspeed": maxspeed,
            "reasons": [],
        }
    return base


def match_special_corridor(
    state_code: str,
    tags: dict[str, str],
    name: str | None,
    ref: str | None,
    road_type: str,
    divided: bool | None,
    maxspeed_osm: int | None,
    in_urban: bool | None = None,
    urban_zone_names: set[str] | frozenset[str] | None = None,
    rule_set: dict[str, Any] | None = None,
) -> tuple[int, str, str] | None:
    """Match verified corridor-specific orders from database/rules/states/*.json.

    Returns (limit_kmh, road_class, source_rule) or None.
    """
    hw = tags.get("highway")
    name_l = (name or "").lower()
    ref_l = (ref or "").lower()
    special_corridors = (rule_set or {}).get("specialCorridors") or {}

    if state_code == "IN-MH" and hw in ("motorway", "trunk") and divided is True:
        if "samruddhi" in name_l or ("nagpur" in name_l and "mumbai" in name_l) or "me-2" in ref_l or "me 2" in ref_l:
            limit = 100 if (tags.get("tunnel") == "yes" or maxspeed_osm == 100) else 120
            return (limit, "EXPRESSWAY", "Maharashtra ADGP (Traffic) Samruddhi Mahamarg Order No. 3307/2022 (2022-10-04)")
        if ("mumbai - pune expressway" in name_l or "mumbai-pune expressway" in name_l or "yashwantrao" in name_l) and "missing link" not in name_l:
            limit = 60 if maxspeed_osm == 60 else 100
            return (limit, "EXPRESSWAY", "Maharashtra ADGP (Traffic) Mumbai-Pune Expressway Order No. 1268/2024 (2024-04-19)")
        if "atal setu" in name_l or "mumbai trans harbour" in name_l or "mthl" in name_l:
            return (100, "EXPRESSWAY", "Maharashtra ADGP (Traffic) Atal Setu (MTHL) Order No. 147/2024 (2024-01-09)")
        if "coastal road" in name_l or "bandra-worli" in name_l or "bandra - worli" in name_l or "sea link" in name_l:
            limit = 60 if tags.get("tunnel") == "yes" else 80
            return (limit, "EXPRESSWAY", "Mumbai Traffic Police Notif. No. 187/2026 (2026-08-25): Coastal Rd & Sea Link")

    if state_code == "IN-GJ" and hw in ("motorway", "trunk") and divided is True:
        if "ne-1" in ref_l or "ne 1" in ref_l or ("ahmedabad" in name_l and "vadodara" in name_l):
            return (100, "EXPRESSWAY", "Ahmedabad-Vadodara Expressway (NE-1): M1 100 km/h, 2W prohibited")

    if state_code == "IN-UP" and hw == "motorway" and divided is True:
        if any(k in name_l for k in ("agra - lucknow", "agra-lucknow", "purvanchal", "bundelkhand", "gorakhpur link")):
            return (120, "EXPRESSWAY", "UPEIDA Expressway Order (normal limit; winter fog 80/60 km/h)")
        if "yamuna expressway" in name_l:
            return (100, "EXPRESSWAY", "YEIDA Yamuna Expressway Order (normal limit; winter fog 75 km/h)")

    if state_code == "IN-KA" and hw in ("motorway", "trunk") and divided is True:
        if ("mysuru" in name_l or "mysore" in name_l) and "expressway" in name_l and "service" not in name_l:
            return (100, "NH_4_PLUS_LANE", "NHAI / Karnataka Traffic Police NH-275 Access-Controlled Highway Order (2023-08-01)")

    if state_code == "IN-TS":
        if hw in ("motorway", "trunk") and divided is True:
            if "outer ring road" in name_l or "nehru orr" in name_l or "orr" in name_l:
                return (120, "EXPRESSWAY", "Hyderabad Nehru ORR: M1 120 (Lanes 1-2) / 80 (Lanes 3-4), 2W prohibited")
            if "rgia" in name_l or "airport road" in name_l:
                return (80, "NH_4_PLUS_LANE", "Hyderabad RGIA Airport Road: M1 80 km/h")
        if in_urban is True:
            ghmc_cfg = special_corridors.get("GHMC Municipal Limits (Hyderabad)")
            zones_l = {z.lower() for z in (urban_zone_names or set())}
            in_ghmc = any(("hyderabad" in z or "ghmc" in z) for z in zones_l)
            if ghmc_cfg and in_ghmc and divided is not None:
                ghmc_limit = ghmc_cfg.get("divided_kmh") if divided else ghmc_cfg.get("undivided_kmh")
                if ghmc_limit is not None:
                    return (
                        int(ghmc_limit),
                        "URBAN",
                        "Hyderabad Traffic Police / Telangana Police: GHMC Municipal Limits (echallan.tspolice.gov.in)",
                    )

    return None


def _apply_limit_checks(
    gazette_limit: int,
    road_class: str,
    maxspeed_osm: int | None,
    posted_limit_kmh: int | None,
    require_sign: set[str],
    osm_policy: str,
    source_rule: str | None,
    rule_basis: str,
) -> dict[str, Any]:
    """Validate posted signs, requireSignEvidence, and OSM maxspeed conflict policy."""
    if posted_limit_kmh is not None:
        if posted_limit_kmh <= gazette_limit:
            return {
                "speed_limit_kmh": int(posted_limit_kmh),
                "speed_status": "known",
                "road_class": road_class,
                "reason": None,
                "source_rule": f"{source_rule} + verified posted sign" if source_rule else "verified posted sign",
                "rule_basis": rule_basis,
                "verified": True,
            }
        return {
            "speed_limit_kmh": None,
            "speed_status": "not_known",
            "road_class": road_class,
            "reason": "posted limit above gazette limit: data conflict",
            "source_rule": source_rule,
            "rule_basis": "not_known",
            "verified": False,
        }

    if road_class in require_sign:
        return {
            "speed_limit_kmh": None,
            "speed_status": "not_known",
            "road_class": road_class,
            "reason": "no verified sign data",
            "source_rule": source_rule,
            "rule_basis": "not_known",
            "verified": False,
        }

    if osm_policy == "conflict_unknown" and maxspeed_osm is not None and maxspeed_osm != gazette_limit:
        if 20 <= maxspeed_osm <= 120:
            return {
                "speed_limit_kmh": int(maxspeed_osm),
                "speed_status": "known",
                "road_class": road_class,
                "reason": None,
                "source_rule": f"Signed OSM maxspeed={maxspeed_osm} km/h (class ceiling {gazette_limit} km/h)",
                "rule_basis": "signed_osm",
                "verified": True,
            }
        # Out-of-range invalid OSM tags (< 20 or > 120 km/h) fall back to the governing legal ceiling
        source_rule = f"{source_rule} [ignored invalid OSM maxspeed={maxspeed_osm}]" if source_rule else f"ignored invalid OSM maxspeed={maxspeed_osm}"

    return {
        "speed_limit_kmh": int(gazette_limit),
        "speed_status": "known",
        "road_class": road_class,
        "reason": None,
        "source_rule": source_rule,
        "rule_basis": rule_basis,
        "verified": True,
    }


class SchoolZoneIndex:
    """Spatial index over school-zone Point/LineString features buffered in EPSG:7755."""

    def __init__(self, geoms_metric: list[Any], names: list[str | None], buffer_m: float = SCHOOL_ZONE_BUFFER_METRES):
        self.to_metric = Transformer.from_crs(WGS84_CRS, INDIA_METRIC_CRS, always_xy=True)
        self.buffered: list[Any] = []
        self.names: list[str | None] = []
        for g, name in zip(geoms_metric, names):
            if g.is_empty:
                continue
            b = g.buffer(buffer_m)
            prepare(b)
            self.buffered.append(b)
            self.names.append(name)
        self.tree = STRtree(self.buffered) if self.buffered else None

    @classmethod
    def from_geojson(cls, path: Path | None, buffer_m: float = SCHOOL_ZONE_BUFFER_METRES) -> SchoolZoneIndex:
        if path is None or not Path(path).exists():
            return cls([], [], buffer_m=buffer_m)
        to_metric = Transformer.from_crs(WGS84_CRS, INDIA_METRIC_CRS, always_xy=True)
        data = json.loads(Path(path).read_text(encoding="utf-8"))
        geoms: list[Any] = []
        names: list[str | None] = []
        for feat in data.get("features", []):
            geom = feat.get("geometry") or {}
            gtype = geom.get("type")
            coords = geom.get("coordinates")
            if not coords:
                continue
            if gtype == "Point" and len(coords) >= 2:
                geoms.append(_project_geom(Point(float(coords[0]), float(coords[1])), to_metric))
            elif gtype == "LineString" and len(coords) >= 2:
                geoms.append(_project_geom(LineString([(float(c[0]), float(c[1])) for c in coords]), to_metric))
            else:
                continue
            props = feat.get("properties") or {}
            names.append(props.get("name") or None)
        return cls(geoms, names, buffer_m=buffer_m)

    def match_coords(self, coords: list[list[float]]) -> tuple[bool, str | None]:
        """Return (is_near_school_zone, school_name) for a [[lat, lon], ...] polyline."""
        if self.tree is None or not coords or len(coords) < 2:
            return (False, None)
        line_metric = _project_geom(LineString([(lon, lat) for lat, lon in coords]), self.to_metric)
        hits = self.tree.query(line_metric, predicate="intersects")
        if len(hits) == 0:
            return (False, None)
        for idx in hits:
            nm = self.names[idx]
            if nm:
                return (True, nm)
        return (True, None)


def match_bike_special_corridor(
    state_code: str,
    tags: dict[str, str],
    name: str | None,
    ref: str | None,
    divided: bool | None,
    in_urban: bool | None = None,
    urban_zone_names: set[str] | frozenset[str] | None = None,
    rule_set: dict[str, Any] | None = None,
) -> dict[str, Any] | None:
    """Match verified corridor-specific two-wheeler bans/limits from state rule files."""
    hw = tags.get("highway")
    name_l = (name or "").lower()
    ref_l = (ref or "").lower()
    special_corridors = (rule_set or {}).get("specialCorridors") or {}

    if state_code == "IN-MH" and hw in ("motorway", "trunk") and divided is True:
        if "samruddhi" in name_l or ("nagpur" in name_l and "mumbai" in name_l) or "me-2" in ref_l or "me 2" in ref_l:
            return {
                "bike_limit_kmh": None,
                "bike_status": "prohibited",
                "bike_reason": "Two-wheelers prohibited on Samruddhi Mahamarg (ADGP(T)/45/Planning/3307/2022)",
                "bike_rule_basis": "state_corridor",
            }
        if ("mumbai - pune expressway" in name_l or "mumbai-pune expressway" in name_l or "yashwantrao" in name_l) and "missing link" not in name_l:
            return {
                "bike_limit_kmh": None,
                "bike_status": "prohibited",
                "bike_reason": "Two-wheelers prohibited on Mumbai-Pune Expressway (ADGP(T)/45/Planning/1268/2024)",
                "bike_rule_basis": "state_corridor",
            }
        if "atal setu" in name_l or "mumbai trans harbour" in name_l or "mthl" in name_l:
            return {
                "bike_limit_kmh": None,
                "bike_status": "prohibited",
                "bike_reason": "Two-wheelers prohibited on Atal Setu / MTHL (ADGP(T)/45/Planning/147/2024)",
                "bike_rule_basis": "state_corridor",
            }
        if "coastal road" in name_l or "bandra-worli" in name_l or "bandra - worli" in name_l or "sea link" in name_l:
            return {
                "bike_limit_kmh": None,
                "bike_status": "prohibited",
                "bike_reason": "Two-wheelers prohibited on Mumbai Coastal Road & Bandra-Worli Sea Link (Notif. No. 187/2026)",
                "bike_rule_basis": "state_corridor",
            }

    if state_code == "IN-GJ" and hw in ("motorway", "trunk") and divided is True:
        if "ne-1" in ref_l or "ne 1" in ref_l or ("ahmedabad" in name_l and "vadodara" in name_l):
            return {
                "bike_limit_kmh": None,
                "bike_status": "prohibited",
                "bike_reason": "Two-wheelers prohibited on Ahmedabad-Vadodara Expressway (NE-1)",
                "bike_rule_basis": "state_corridor",
            }

    if state_code == "IN-HR" and hw in ("motorway", "trunk") and divided is True:
        if "dwarka" in name_l or "nh-248bb" in ref_l or "nh 248bb" in ref_l or "ne-4" in ref_l or "ne 4" in ref_l or ("delhi" in name_l and "mumbai" in name_l):
            return {
                "bike_limit_kmh": None,
                "bike_status": "prohibited",
                "bike_reason": "Two-wheelers prohibited (NHAI order 2024-01-11 & Gurugram enforcement Dec 2026)",
                "bike_rule_basis": "state_corridor",
            }

    if state_code == "IN-KA" and hw in ("motorway", "trunk") and divided is True:
        if ("mysuru" in name_l or "mysore" in name_l) and "expressway" in name_l and "service" not in name_l:
            return {
                "bike_limit_kmh": None,
                "bike_status": "prohibited",
                "bike_reason": "Two-wheelers prohibited on NH-275 Bengaluru-Mysuru main carriageway (PIB PRID 1945193)",
                "bike_rule_basis": "state_corridor",
            }

    if state_code == "IN-TS":
        if hw in ("motorway", "trunk") and divided is True and ("outer ring road" in name_l or "nehru orr" in name_l or "orr" in name_l):
            return {
                "bike_limit_kmh": None,
                "bike_status": "prohibited",
                "bike_reason": "Two-wheelers prohibited on Hyderabad Nehru ORR",
                "bike_rule_basis": "state_corridor",
            }
        if in_urban is True:
            ghmc_cfg = special_corridors.get("GHMC Municipal Limits (Hyderabad)")
            zones_l = {z.lower() for z in (urban_zone_names or set())}
            if ghmc_cfg and any(("hyderabad" in z or "ghmc" in z) for z in zones_l) and divided is not None:
                tw_lim = ghmc_cfg.get("two_wheeler_divided_kmh") if divided else ghmc_cfg.get("two_wheeler_undivided_kmh")
                if tw_lim is not None:
                    return {
                        "bike_limit_kmh": int(tw_lim),
                        "bike_status": "known",
                        "bike_reason": "GHMC Hyderabad Traffic Police 2W limit (echallan.tspolice.gov.in)",
                        "bike_rule_basis": "state_corridor",
                    }

    if state_code == "IN-LA" and in_urban is True:
        leh_cfg = special_corridors.get("Leh Municipal Limits")
        zones_l = {z.lower() for z in (urban_zone_names or set())}
        if leh_cfg and any("leh" in z for z in zones_l):
            tw_lim = leh_cfg.get("all_motor_vehicles_kmh")
            if tw_lim is not None:
                return {
                    "bike_limit_kmh": int(tw_lim),
                    "bike_status": "known",
                    "bike_reason": "Leh Municipal Limits uniform 30 km/h order for all motor vehicles (2022-03-31)",
                    "bike_rule_basis": "state_corridor",
                }

    return None


def _derive_bike_road_class(
    road_type: str,
    total_lanes: int | None,
    divided: bool | None,
    in_urban: bool | None,
    rule_set: dict[str, Any] | None,
    state_code: str,
    allow_morth_divided_fallback: bool = False,
) -> tuple[str | None, str | None]:
    """Derive road_class key for 2W lookup when M1 resolution returned None (e.g. partial_verified state)."""
    if in_urban is True:
        if state_code == "IN-KL" and road_type in ("NH", "SH", "EXPRESSWAY"):
            return (None, "Kerala order does not specify whether NH/SH inside city limits uses 50 km/h 2W cap")
        if (rule_set or {}).get("status") == "verified_stretch_specific" and road_type in ("NH", "SH", "EXPRESSWAY"):
            return ("URBAN", None)
        if road_type == "EXPRESSWAY" and divided is True and state_code != "IN-MH":
            return ("EXPRESSWAY", None)
        urban_by_div = (rule_set or {}).get("urbanLimitsByDivided") or {}
        if urban_by_div and divided is not None:
            if divided and urban_by_div.get("divided_dual_carriageway_kmh") is not None:
                return ("NH_4_PLUS_LANE" if road_type == "NH" else ("SH_4_LANE" if road_type == "SH" else "URBAN"), None)
            if (not divided) and urban_by_div.get("undivided_single_carriageway_kmh") is not None:
                return ("NH_OTHER" if road_type == "NH" else ("SH_OTHER" if road_type == "SH" else "URBAN"), None)
        return ("URBAN", None)

    if road_type == "EXPRESSWAY":
        return ("EXPRESSWAY", None) if divided is True else (None, "road class could not be determined")
    if road_type in ("NH", "SH"):
        other_cls = "NH_OTHER" if road_type == "NH" else "SH_OTHER"
        multi_cls = "NH_4_PLUS_LANE" if road_type == "NH" else "SH_4_LANE"
        if divided is False:
            # Undivided carriageways can never be 4-lane+ divided -> always OTHER class
            return (other_cls, None)
        if total_lanes is None:
            if divided is True and allow_morth_divided_fallback:
                # Conservative MoRTH baseline ceiling when lane count is untagged on a divided NH/SH
                return (other_cls, None)
            return (None, "lanes missing or unparseable")
        if divided is None:
            return (None, "road class could not be determined")
        if total_lanes >= 4 and divided:
            return (multi_cls, None)
        if total_lanes < 4:
            return (other_cls, None)
        return (None, "road class could not be determined")
    if road_type in ("MDR", "OTHER"):
        return (road_type, None)
    return (None, "road class could not be determined")


def resolve_bike_segment(
    road_type: str,
    total_lanes: int | None,
    divided: bool | None,
    in_urban: bool | None,
    resolved_road_class: str | None,
    rule_set: dict[str, Any] | None,
    state_code: str,
    classify_reasons: list[str] | None = None,
    morth_rule: dict[str, Any] | None = None,
    tags: dict[str, str] | None = None,
    name: str | None = None,
    ref: str | None = None,
    urban_zone_names: set[str] | frozenset[str] | None = None,
) -> dict[str, Any]:
    """Resolve Two-Wheeler (2W) legal speed limit strictly from verified orders or MoRTH default."""
    classify_reasons = classify_reasons or []
    tags = tags or {}

    if road_type == "UNKNOWN":
        return {
            "bike_limit_kmh": None,
            "bike_status": "not_known",
            "bike_reason": classify_reasons[0] if classify_reasons else "road class could not be determined",
            "bike_rule_basis": "not_known",
        }

    # 1) Verified corridor-specific bans / limits
    corridor = match_bike_special_corridor(
        state_code=state_code,
        tags=tags,
        name=name,
        ref=ref,
        divided=divided,
        in_urban=in_urban,
        urban_zone_names=urban_zone_names,
        rule_set=rule_set,
    )
    if corridor is not None:
        return corridor

    # 2) Verified / partial_verified state twoWheelerLimits
    tw_status = (rule_set or {}).get("twoWheelerStatus", "not_known")
    tw_limits = (rule_set or {}).get("twoWheelerLimits") or {}
    has_state_tw_values = any(v is not None for v in tw_limits.values())
    morth_applies = bool((rule_set or {}).get("morthDefaultApplies", True))

    road_class = resolved_road_class
    class_err: str | None = None
    if road_class is None:
        road_class, class_err = _derive_bike_road_class(
            road_type=road_type,
            total_lanes=total_lanes,
            divided=divided,
            in_urban=in_urban,
            rule_set=rule_set,
            state_code=state_code,
            allow_morth_divided_fallback=(morth_applies and tw_status == "not_known"),
        )

    if tw_status in ("verified", "partial_verified") and has_state_tw_values:
        if road_class is None:
            return {
                "bike_limit_kmh": None,
                "bike_status": "not_known",
                "bike_reason": class_err or "road class could not be determined",
                "bike_rule_basis": "not_known",
            }
        # Outside all mapped municipal polygons (in_urban is None), apply the state's verified
        # highway 2W limit; mapped municipal stretches already carry in_urban=True.
        state_val = tw_limits.get(road_class)
        if state_val is not None:
            return {
                "bike_limit_kmh": int(state_val),
                "bike_status": "known",
                "bike_reason": None,
                "bike_rule_basis": "state_gazette",
            }
        if not morth_applies:
            return {
                "bike_limit_kmh": None,
                "bike_status": "not_known",
                "bike_reason": f"no verified state 2W limit defined for {road_class}",
                "bike_rule_basis": "not_known",
            }

    # 3) MoRTH S.O. 1522(E) fallback when state 2W is not_known, morth_default, or partial_verified (outside special corridors)
    if (
        (morth_applies or state_code in ("IN-MH", "IN-KA", "IN-TS", "IN-LA", "IN-CH", "IN-DL"))
        and tw_status in ("not_known", "partial_verified", "morth_default")
        and morth_rule
        and morth_rule.get("twoWheelerStatus") == "verified"
    ):
        m_tw_limits = morth_rule.get("twoWheelerLimits") or {}
        if road_class is None:
            return {
                "bike_limit_kmh": None,
                "bike_status": "not_known",
                "bike_reason": class_err or "road class could not be determined",
                "bike_rule_basis": "not_known",
            }
        m_val = m_tw_limits.get(road_class)
        if m_val is not None:
            return {
                "bike_limit_kmh": int(m_val),
                "bike_status": "known",
                "bike_reason": None,
                "bike_rule_basis": "morth_default",
            }

    # 4) Explicit not_known (never guess!)
    if not morth_applies:
        if state_code == "IN-TN":
            reason = "state-wide 2W speed-limit gazette not verified (Madras HC quashed MoRTH S.O. 1522(E))"
        else:
            reason = "no verified state 2W speed-limit notification"
    elif tw_status == "partial_verified":
        reason = "only specific corridors verified for 2W in this state"
    else:
        reason = "no verified 2W speed-limit notification"

    return {
        "bike_limit_kmh": None,
        "bike_status": "not_known",
        "bike_reason": reason,
        "bike_rule_basis": "not_known",
    }


def _apply_school_zone_fields(
    seg: dict[str, Any],
    school_index: SchoolZoneIndex | None,
    rule_set: dict[str, Any] | None,
) -> None:
    if school_index is None:
        seg["school_zone"] = False
        seg["school_name"] = None
        seg["school_zone_limit_kmh"] = None
        return
    is_sz, school_name = school_index.match_coords(seg["coords"])
    seg["school_zone"] = is_sz
    seg["school_name"] = school_name if is_sz else None
    sz_lim = (rule_set or {}).get("schoolZoneLimitKmh") if is_sz else None
    seg["school_zone_limit_kmh"] = int(sz_lim) if sz_lim is not None else None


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
    morth_rule: dict[str, Any] | None = None,
    tags: dict[str, str] | None = None,
    name: str | None = None,
    ref: str | None = None,
    urban_zone_names: set[str] | frozenset[str] | None = None,
) -> dict[str, Any]:
    """Resolve legal LMV_M1 speed limit from state gazettes, corridor orders, or MoRTH baseline."""
    classify_reasons = classify_reasons or []
    tags = tags or {}

    # 1) Determine unknown road_type immediately
    if road_type == "UNKNOWN":
        reason = classify_reasons[0] if classify_reasons else "road class could not be determined"
        return {
            "speed_limit_kmh": None,
            "speed_status": "not_known",
            "road_class": None,
            "reason": reason,
            "source_rule": None,
            "rule_basis": "not_known",
            "verified": False,
        }

    # 2) Check verified corridor-specific orders (Maharashtra, UP, Karnataka, Telangana GHMC)
    corridor = match_special_corridor(
        state_code,
        tags,
        name,
        ref,
        road_type,
        divided,
        maxspeed_osm,
        in_urban=in_urban,
        urban_zone_names=urban_zone_names,
        rule_set=rule_set,
    )
    if corridor is not None:
        c_limit, c_class, c_source = corridor
        return _apply_limit_checks(
            gazette_limit=c_limit,
            road_class=c_class,
            maxspeed_osm=maxspeed_osm,
            posted_limit_kmh=posted_limit_kmh,
            require_sign=set(),
            osm_policy=(rule_set or {}).get("osmMaxspeedPolicy", "conflict_unknown"),
            source_rule=c_source,
            rule_basis="corridor_order",
        )

    # 3) Select governing rule table: verified state gazette OR verified MoRTH national default
    if rule_set and rule_set.get("verified"):
        active_rule = rule_set
        rule_basis = "state_gazette"
        source_rule = format_source_rule(active_rule)
    elif rule_set and rule_set.get("morthDefaultApplies") and morth_rule and morth_rule.get("verified"):
        active_rule = morth_rule
        rule_basis = "morth_national_default"
        source_rule = format_source_rule(morth_rule, suffix="[national default]")
    else:
        status = (rule_set or {}).get("status", "not_known")
        morth_applies = (rule_set or {}).get("morthDefaultApplies", True)
        if status == "partial_verified" and not morth_applies:
            reason = "state-wide M1 speed-limit gazette not verified (Madras HC quashed MoRTH S.O. 1522(E))"
        else:
            reason = "no verified state speed-limit notification"
        return {
            "speed_limit_kmh": None,
            "speed_status": "not_known",
            "road_class": None,
            "reason": reason,
            "source_rule": format_source_rule(rule_set),
            "rule_basis": "not_known",
            "verified": False,
        }

    limits: dict[str, int | None] = active_rule.get("limits") or {}
    require_sign = set(active_rule.get("requireSignEvidence") or [])
    osm_policy = active_rule.get("osmMaxspeedPolicy", "conflict_unknown")

    is_kerala = state_code == "IN-KL"
    is_chandigarh = state_code == "IN-CH"

    # 4) Determine road_class from urban status + road_type + lanes/divided
    if in_urban is True:
        if is_kerala and road_type in ("NH", "SH", "EXPRESSWAY"):
            road_class = "URBAN"
            source_rule = f"{source_rule} [city limit applied; verify Section 116 signs]"
        elif active_rule.get("status") == "verified_stretch_specific" and road_type in ("NH", "SH", "EXPRESSWAY") and posted_limit_kmh is None:
            # Apply Delhi's notified urban baseline (50 km/h) with stretch-specific disclosure
            road_class = "URBAN"
            source_rule = f"{source_rule} [stretch-specific corridor; verify posted signs]"
        if road_type == "EXPRESSWAY" and divided is True and state_code != "IN-MH":
            # Access-controlled expressways are governed by Expressway class even passing near city bounds
            # (Maharashtra ADGP(T)/45/Planning/3105/2019 specifies lower Municipal limits, so MH urban expressways defer to URBAN/conflict checks)
            road_class = "EXPRESSWAY"
        else:
            urban_by_div = active_rule.get("urbanLimitsByDivided") or {}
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
            if divided is True:
                road_class = "EXPRESSWAY"
            else:
                return {
                    "speed_limit_kmh": None,
                    "speed_status": "not_known",
                    "road_class": None,
                    "reason": "road class could not be determined",
                    "source_rule": source_rule,
                    "rule_basis": "not_known",
                    "verified": False,
                }
        elif road_type in ("NH", "SH"):
            multi_cls = f"{road_type}_4_PLUS_LANE" if road_type == "NH" else f"{road_type}_4_LANE"
            other_cls = f"{road_type}_OTHER"
            if divided is False:
                # Undivided NH/SH can never qualify as 4-lane+ divided carriageway;
                # always falls into NH_OTHER / SH_OTHER (70 km/h under MoRTH S.O. 1522(E)).
                road_class = other_cls
            elif total_lanes is None:
                if divided is True:
                    # Conservative NH_OTHER / SH_OTHER ceiling when lane count is untagged on a divided NH/SH
                    road_class = other_cls
                    source_rule = f"{source_rule} [lanes untagged; baseline ceiling]"
                else:
                    return {
                        "speed_limit_kmh": None,
                        "speed_status": "not_known",
                        "road_class": None,
                        "reason": "lanes missing or unparseable",
                        "source_rule": source_rule,
                        "rule_basis": "not_known",
                        "verified": False,
                    }
            elif divided is None:
                return {
                    "speed_limit_kmh": None,
                    "speed_status": "not_known",
                    "road_class": None,
                    "reason": "road class could not be determined",
                    "source_rule": source_rule,
                    "rule_basis": "not_known",
                    "verified": False,
                }
            elif total_lanes >= 4 and divided:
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
                    "rule_basis": "not_known",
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
                "rule_basis": "not_known",
                "verified": False,
            }

        # Segments inside mapped municipal polygons (+200 m buffer) already carry in_urban=True.
        # For segments outside mapped municipal boundaries (in_urban is None), apply the open-highway
        # ceiling from the governing order and disclose that city limits/posted signs override.
        if in_urban is None:
            class_limit = limits.get(road_class)
            urban_limit = limits.get("URBAN")
            if road_class != "EXPRESSWAY" and not is_chandigarh:
                if class_limit is not None and urban_limit is not None and urban_limit != class_limit:
                    source_rule = f"{source_rule} [outside mapped municipal limits; city limit {urban_limit} km/h]"

    gazette_limit = limits.get(road_class)
    if gazette_limit is None and state_code == "IN-DL" and morth_rule:
        gazette_limit = (morth_rule.get("limits") or {}).get(road_class) or limits.get("URBAN")
        if gazette_limit is not None:
            source_rule = f"{source_rule} [Delhi MoRTH baseline; verify posted signs]"
    if gazette_limit is None:
        reason = "no verified sign data" if road_class in require_sign else f"no limit defined for {road_class}"
        return {
            "speed_limit_kmh": None,
            "speed_status": "not_known",
            "road_class": road_class,
            "reason": reason,
            "source_rule": source_rule,
            "rule_basis": "not_known",
            "verified": False,
        }

    return _apply_limit_checks(
        gazette_limit=gazette_limit,
        road_class=road_class,
        maxspeed_osm=maxspeed_osm,
        posted_limit_kmh=posted_limit_kmh,
        require_sign=require_sign,
        osm_policy=osm_policy,
        source_rule=source_rule,
        rule_basis=rule_basis,
    )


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
            seg["rule_basis"],
            seg["verified"],
            seg.get("bike_limit_kmh"),
            seg.get("bike_status"),
            seg.get("bike_rule_basis"),
            seg.get("school_zone"),
            seg.get("school_zone_limit_kmh"),
        )
        groups[key].append(seg)

    merged_out: list[dict[str, Any]] = []
    for _, group in groups.items():
        if len(group) == 1:
            s = dict(group[0])
            s["coords"] = simplify_latlon_coords(s["coords"], tolerance=tolerance, decimals=decimals)
            merged_out.append(s)
            continue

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


def _validated_coords(coords: list[list[float]], decimals: int = 5, swap_xy: bool = False) -> list[list[float]]:
    """Round coordinates and verify finite numbers with at least 2 points."""
    out: list[list[float]] = []
    for pt in coords:
        lat, lon = float(pt[0]), float(pt[1])
        if not (math.isfinite(lat) and math.isfinite(lon)):
            raise ValueError(f"Non-finite coordinate encountered: {pt!r}")
        pair = [round(lon, decimals), round(lat, decimals)] if swap_xy else [round(lat, decimals), round(lon, decimals)]
        out.append(pair)
    if len(out) < 2:
        raise ValueError("LineString segment must contain at least 2 coordinate pairs")
    return out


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
        "road_tier": seg.get("road_tier") or road_tier_for_type(seg["road_type"]),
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
        "rule_basis": seg["rule_basis"],
        "verified": seg["verified"],
        "bike_limit_kmh": seg.get("bike_limit_kmh"),
        "bike_status": seg.get("bike_status", "not_known"),
        "bike_reason": seg.get("bike_reason"),
        "bike_rule_basis": seg.get("bike_rule_basis", "not_known"),
        "school_zone": bool(seg.get("school_zone", False)),
        "school_name": seg.get("school_name"),
        "school_zone_limit_kmh": seg.get("school_zone_limit_kmh"),
        "length_km": seg["length_km"],
    }
    return {
        "type": "Feature",
        "id": seg["id"],
        "geometry": {
            "type": "LineString",
            "coordinates": _validated_coords(seg["coords"], decimals=decimals, swap_xy=True),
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
        "road_tier": seg.get("road_tier") or road_tier_for_type(seg["road_type"]),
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
        "rule_basis": seg["rule_basis"],
        "verified": seg["verified"],
        "bike_limit_kmh": seg.get("bike_limit_kmh"),
        "bike_status": seg.get("bike_status", "not_known"),
        "bike_reason": seg.get("bike_reason"),
        "bike_rule_basis": seg.get("bike_rule_basis", "not_known"),
        "school_zone": bool(seg.get("school_zone", False)),
        "school_name": seg.get("school_name"),
        "school_zone_limit_kmh": seg.get("school_zone_limit_kmh"),
        "length_km": seg["length_km"],
        "coords": _validated_coords(seg["coords"], decimals=decimals, swap_xy=False),
    }


def load_kerala_segments(
    segments_path: Path,
    kerala_raw_path: Path,
    kerala_rule: dict[str, Any],
    posted_limits: dict[int, int] | None = None,
    morth_rule: dict[str, Any] | None = None,
    school_index: SchoolZoneIndex | None = None,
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
            morth_rule=morth_rule,
            tags=tags,
            name=meta.get("name"),
            ref=seg.get("ref"),
        )
        bike_resolved = resolve_bike_segment(
            road_type=road_type,
            total_lanes=seg.get("total_lanes"),
            divided=seg.get("divided"),
            in_urban=seg.get("in_urban"),
            resolved_road_class=resolved.get("road_class"),
            rule_set=kerala_rule,
            state_code="IN-KL",
            classify_reasons=reasons,
            morth_rule=morth_rule,
            tags=tags,
            name=meta.get("name"),
            ref=seg.get("ref"),
        )
        rec = {
            "id": f"IN-KL-{wid}-{part}",
            "osm_way_id": wid,
            "part": part,
            "state": "Kerala",
            "state_code": "IN-KL",
            "ref": normalize_ref(seg.get("ref")),
            "name": meta.get("name"),
            "highway": meta.get("highway"),
            "road_type": road_type,
            "road_tier": road_tier_for_type(road_type),
            "total_lanes": seg.get("total_lanes"),
            "divided": seg.get("divided"),
            "in_urban": seg.get("in_urban"),
            "maxspeed_osm": seg.get("maxspeed"),
            "posted_limit_kmh": posted,
            **resolved,
            **bike_resolved,
            "length_km": round(coords_length_km(coords), 4),
            "coords": coords,
        }
        _apply_school_zone_fields(rec, school_index, kerala_rule)
        out.append(rec)
    return out


def process_india_raw_state(
    state_code: str,
    state_name: str,
    elements: list[dict[str, Any]],
    rule_set: dict[str, Any] | None,
    overrides: dict[int, tuple[int, bool]],
    posted_limits: dict[int, int],
    morth_rule: dict[str, Any] | None = None,
    urban_index: OsmUrbanPolygonIndex | None = None,
    school_index: SchoolZoneIndex | None = None,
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

        c = apply_override(classify_india_way(tags, state_code=state_code), wid, overrides)
        c = apply_posted_limit(c, wid, posted_limits)
        norm_ref = normalize_ref(tags.get("ref"))
        name = tags.get("name:en") or tags.get("name") or None

        if urban_index is not None:
            parts = urban_index.split_coords_with_context(coords_oriented)
        else:
            parts = [(coords_oriented, None, frozenset())]

        for part_idx, (part_coords, in_urban_flag, zone_names) in enumerate(parts):
            resolved = resolve_segment(
                road_type=c["type"],
                total_lanes=c["total_lanes"],
                divided=c["divided"],
                in_urban=in_urban_flag,
                maxspeed_osm=c["maxspeed"],
                posted_limit_kmh=c.get("posted"),
                rule_set=rule_set,
                state_code=state_code,
                classify_reasons=c.get("reasons"),
                morth_rule=morth_rule,
                tags=tags,
                name=name,
                ref=norm_ref,
                urban_zone_names=zone_names,
            )
            bike_resolved = resolve_bike_segment(
                road_type=c["type"],
                total_lanes=c["total_lanes"],
                divided=c["divided"],
                in_urban=in_urban_flag,
                resolved_road_class=resolved.get("road_class"),
                rule_set=rule_set,
                state_code=state_code,
                classify_reasons=c.get("reasons"),
                morth_rule=morth_rule,
                tags=tags,
                name=name,
                ref=norm_ref,
                urban_zone_names=zone_names,
            )
            rec = {
                "id": f"{state_code}-{wid}-{part_idx}",
                "osm_way_id": wid,
                "part": part_idx,
                "state": state_name,
                "state_code": state_code,
                "ref": norm_ref,
                "name": name,
                "highway": tags.get("highway"),
                "road_type": c["type"],
                "road_tier": road_tier_for_type(c["type"]),
                "total_lanes": c["total_lanes"],
                "divided": c["divided"],
                "in_urban": in_urban_flag,
                "maxspeed_osm": c["maxspeed"],
                "posted_limit_kmh": c.get("posted"),
                **resolved,
                **bike_resolved,
                "length_km": round(coords_length_km(part_coords), 4),
                "coords": part_coords,
            }
            _apply_school_zone_fields(rec, school_index, rule_set)
            out.append(rec)
    return out


def compute_summary(
    segments: list[dict[str, Any]],
    state_rules: dict[str, dict[str, Any]],
    state_files: dict[str, str] | None = None,
    school_zone_meta: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Compute aggregate statistics by state, road_type, road_tier, rule_basis, 2W, and school zones."""
    total_km = 0.0
    known_km = 0.0
    not_known_km = 0.0
    known_cnt = 0
    not_known_cnt = 0

    bike_known_cnt = 0
    bike_known_km = 0.0
    bike_prohibited_cnt = 0
    bike_prohibited_km = 0.0
    bike_unknown_cnt = 0
    bike_unknown_km = 0.0

    sz_tagged_cnt = 0
    sz_tagged_km = 0.0
    sz_verified_cnt = 0
    sz_verified_km = 0.0

    by_road_type: dict[str, dict[str, Any]] = defaultdict(lambda: {"segments": 0, "total_km": 0.0, "known_km": 0.0, "not_known_km": 0.0})
    by_road_tier: dict[str, dict[str, Any]] = defaultdict(lambda: {"segments": 0, "total_km": 0.0, "known_km": 0.0, "not_known_km": 0.0})
    by_rule_basis: dict[str, dict[str, Any]] = defaultdict(lambda: {"segments": 0, "total_km": 0.0})
    bike_by_rule_basis: dict[str, dict[str, Any]] = defaultdict(lambda: {"segments": 0, "total_km": 0.0})
    by_speed_limit: dict[str, dict[str, Any]] = defaultdict(lambda: {"segments": 0, "total_km": 0.0})
    by_unknown_reason: dict[str, dict[str, Any]] = defaultdict(lambda: {"segments": 0, "total_km": 0.0})
    by_state: dict[str, dict[str, Any]] = {}
    resolved_state_files = state_files or {code: f"states/{code}.geojson" for code in sorted(INDIAN_STATES)}

    for code, (name, slug) in sorted(INDIAN_STATES.items()):
        rule = state_rules.get(slug, {})
        by_state[code] = {
            "state": name,
            "state_code": code,
            "verified_rules": bool(rule.get("verified", False)),
            "two_wheeler_status": rule.get("twoWheelerStatus", "not_known"),
            "school_zone_limit_kmh": rule.get("schoolZoneLimitKmh"),
            "geojson_file": resolved_state_files.get(code, f"states/{code}.geojson"),
            "segments": 0,
            "total_km": 0.0,
            "known_segments": 0,
            "known_km": 0.0,
            "not_known_segments": 0,
            "not_known_km": 0.0,
            "bike_known_km": 0.0,
            "bike_prohibited_km": 0.0,
            "bike_not_known_km": 0.0,
            "school_zone_segments": 0,
            "by_road_type": defaultdict(lambda: {"segments": 0, "total_km": 0.0, "known_km": 0.0, "not_known_km": 0.0}),
        }

    for seg in segments:
        km = float(seg["length_km"])
        is_known = seg["speed_status"] == "known"
        rtype = seg["road_type"]
        rtier = seg.get("road_tier") or road_tier_for_type(rtype)
        basis = seg.get("rule_basis", "not_known")
        b_status = seg.get("bike_status", "not_known")
        b_basis = seg.get("bike_rule_basis", "not_known")
        is_sz = bool(seg.get("school_zone", False))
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

        if b_status == "known":
            bike_known_cnt += 1
            bike_known_km += km
        elif b_status == "prohibited":
            bike_prohibited_cnt += 1
            bike_prohibited_km += km
        else:
            bike_unknown_cnt += 1
            bike_unknown_km += km

        bike_by_rule_basis[b_basis]["segments"] += 1
        bike_by_rule_basis[b_basis]["total_km"] += km

        if is_sz:
            sz_tagged_cnt += 1
            sz_tagged_km += km
            if seg.get("school_zone_limit_kmh") is not None:
                sz_verified_cnt += 1
                sz_verified_km += km

        by_rule_basis[basis]["segments"] += 1
        by_rule_basis[basis]["total_km"] += km

        by_speed_limit[lim_key]["segments"] += 1
        by_speed_limit[lim_key]["total_km"] += km

        rt = by_road_type[rtype]
        rt["segments"] += 1
        rt["total_km"] += km
        rt["known_km" if is_known else "not_known_km"] += km

        tier_acc = by_road_tier[rtier]
        tier_acc["segments"] += 1
        tier_acc["total_km"] += km
        tier_acc["known_km" if is_known else "not_known_km"] += km

        st = by_state[code]
        st["segments"] += 1
        st["total_km"] += km
        if is_known:
            st["known_segments"] += 1
            st["known_km"] += km
        else:
            st["not_known_segments"] += 1
            st["not_known_km"] += km
        if b_status == "known":
            st["bike_known_km"] += km
        elif b_status == "prohibited":
            st["bike_prohibited_km"] += km
        else:
            st["bike_not_known_km"] += km
        if is_sz:
            st["school_zone_segments"] += 1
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
            "two_wheeler_status": st["two_wheeler_status"],
            "school_zone_limit_kmh": st["school_zone_limit_kmh"],
            "geojson_file": st["geojson_file"],
            "segments": st["segments"],
            "total_km": round(st["total_km"], 2),
            "known_segments": st["known_segments"],
            "known_km": round(st["known_km"], 2),
            "not_known_segments": st["not_known_segments"],
            "not_known_km": round(st["not_known_km"], 2),
            "bike_known_km": round(st["bike_known_km"], 2),
            "bike_prohibited_km": round(st["bike_prohibited_km"], 2),
            "bike_not_known_km": round(st["bike_not_known_km"], 2),
            "school_zone_segments": st["school_zone_segments"],
            "by_road_type": _round_map(st["by_road_type"]),
        }

    sz_meta = school_zone_meta or {}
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
        "bike_totals": {
            "known_segments": bike_known_cnt,
            "known_km": round(bike_known_km, 2),
            "prohibited_segments": bike_prohibited_cnt,
            "prohibited_km": round(bike_prohibited_km, 2),
            "not_known_segments": bike_unknown_cnt,
            "not_known_km": round(bike_unknown_km, 2),
            "known_pct_km": round((bike_known_km / total_km * 100.0) if total_km > 0 else 0.0, 2),
        },
        "school_zone_totals": {
            "tagged_segments": sz_tagged_cnt,
            "tagged_km": round(sz_tagged_km, 2),
            "with_verified_limit_segments": sz_verified_cnt,
            "with_verified_limit_km": round(sz_verified_km, 2),
            "school_zone_features": sz_meta.get("feature_count", 0),
            "coverage_strategy": sz_meta.get("strategy", "none"),
            "coverage_notes": sz_meta.get("coverage_notes", []),
        },
        "state_files": resolved_state_files,
        "by_road_type": _round_map(by_road_type),
        "by_road_tier": _round_map(by_road_tier),
        "by_rule_basis": _round_map(by_rule_basis),
        "bike_by_rule_basis": _round_map(bike_by_rule_basis),
        "by_speed_limit": _round_map(by_speed_limit),
        "by_unknown_reason": dict(sorted(_round_map(by_unknown_reason).items(), key=lambda kv: kv[1]["total_km"], reverse=True)),
        "by_state": cleaned_states,
    }


def write_geojson(path: Path, features: list[dict[str, Any]]) -> int:
    """Write compact GeoJSON FeatureCollection and enforce < 38 MB size limit."""
    path.parent.mkdir(parents=True, exist_ok=True)
    payload = {"type": "FeatureCollection", "features": features}
    data = json.dumps(payload, ensure_ascii=False, separators=(",", ":"), allow_nan=False).encode("utf-8")
    if len(data) >= MAX_FILE_BYTES:
        raise ValueError(f"{path} exceeds 38 MB ({len(data):,} bytes)")
    path.write_bytes(data)
    return len(data)


def write_jsonl(path: Path, segments: list[dict[str, Any]], decimals: int = 5) -> int:
    """Write compact JSONL segments file and enforce < 38 MB size limit."""
    path.parent.mkdir(parents=True, exist_ok=True)
    lines = [
        json.dumps(to_jsonl_record(seg, decimals=decimals), ensure_ascii=False, separators=(",", ":"), allow_nan=False)
        for seg in segments
    ]
    data = ("\n".join(lines) + ("\n" if lines else "")).encode("utf-8")
    if len(data) >= MAX_FILE_BYTES:
        raise ValueError(f"{path} exceeds 38 MB ({len(data):,} bytes)")
    path.write_bytes(data)
    return len(data)


def _dedupe_elements(elements_lists: list[list[dict[str, Any]]]) -> list[dict[str, Any]]:
    """Combine Overpass element lists and deduplicate by OSM way ID."""
    out: list[dict[str, Any]] = []
    seen: set[int] = set()
    for elements in elements_lists:
        for el in elements:
            wid = int(el["id"])
            if wid in seen:
                continue
            seen.add(wid)
            out.append(el)
    return out


def build_database(
    kerala_segments_path: Path | None = None,
    kerala_raw_path: Path | None = None,
    india_raw_path: Path | None = None,
    india_sh_path: Path | None = None,
    urban_boundaries_path: Path | None = None,
    school_zones_path: Path | None = None,
    school_zones_meta_path: Path | None = None,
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
    if india_sh_path is not None:
        india_sh_file: Path | None = Path(india_sh_path)
    elif india_raw_path is None:
        india_sh_file = REPO_ROOT / "data" / "raw" / "india_state_highways.json"
    else:
        india_sh_file = None
    urban_file = urban_boundaries_path if urban_boundaries_path is not None else resolve_existing_path("data/raw/india_urban_boundaries.json")
    out_roads_dir = out_dir or (REPO_ROOT / "database" / "roads")
    out_states_dir = out_roads_dir / "states"
    out_roads_dir.mkdir(parents=True, exist_ok=True)
    out_states_dir.mkdir(parents=True, exist_ok=True)

    sz_geojson_file = Path(school_zones_path) if school_zones_path is not None else (out_roads_dir / "school_zones.geojson")
    school_index = SchoolZoneIndex.from_geojson(sz_geojson_file if sz_geojson_file.exists() else None)
    sz_meta: dict[str, Any] = {
        "feature_count": len(school_index.buffered),
        "strategy": "none",
        "coverage_notes": [],
    }
    if school_zones_meta_path is not None and Path(school_zones_meta_path).exists():
        raw_sz = json.loads(Path(school_zones_meta_path).read_text(encoding="utf-8"))
        sz_meta["strategy"] = raw_sz.get("strategy", "osm")
        sz_meta["coverage_notes"] = raw_sz.get("coverage_notes", [])
    elif sz_geojson_file.exists():
        sz_meta["strategy"] = "geojson"

    morth_rule, state_rules = load_rules_catalog(rules_dir)
    overrides = load_overrides(overrides_path if overrides_path is not None else DEFAULT_OVERRIDES)
    posted_limits = load_posted_limits(posted_limits_path if posted_limits_path is not None else DEFAULT_POSTED_LIMITS)

    if fetch_missing and not urban_file.exists():
        fetch_india_urban_boundaries(urban_file)
    urban_index = OsmUrbanPolygonIndex.from_overpass_json(urban_file if urban_file.exists() else None)

    # 1) Kerala full detail (NH + SH + urban splits from lsg_boundaries.geojson)
    kerala_segments = load_kerala_segments(
        kerala_seg_file,
        kerala_raw_file,
        state_rules.get("kerala", {}),
        posted_limits=posted_limits,
        morth_rule=morth_rule,
        school_index=school_index,
    )
    kerala_way_ids = {seg["osm_way_id"] for seg in kerala_segments}

    # 2) India-wide Expressways + NH + SH + UT roads
    if fetch_missing or not india_raw_file.exists():
        india_raw = fetch_india_major_roads(india_raw_file)
    else:
        india_raw = json.loads(india_raw_file.read_text(encoding="utf-8"))

    india_sh: dict[str, Any] = {"states": {}}
    if india_sh_file is not None and india_sh_file.exists():
        india_sh = json.loads(india_sh_file.read_text(encoding="utf-8"))

    major_states = india_raw.get("states") or {}
    sh_states = india_sh.get("states") or {}

    state_segments: dict[str, list[dict[str, Any]]] = {}
    kerala_extra_segments: list[dict[str, Any]] = []
    for state_code, (state_name, slug) in sorted(INDIAN_STATES.items()):
        combined_elements = _dedupe_elements([
            major_states.get(state_code, {}).get("elements", []),
            sh_states.get(state_code, {}).get("elements", []),
        ])
        exclude = kerala_way_ids if state_code == "IN-KL" else set()
        segs = process_india_raw_state(
            state_code=state_code,
            state_name=state_name,
            elements=combined_elements,
            rule_set=state_rules.get(slug),
            overrides=overrides,
            posted_limits=posted_limits,
            morth_rule=morth_rule,
            urban_index=urban_index,
            school_index=school_index,
            exclude_way_ids=exclude,
        )
        if state_code == "IN-KL":
            kerala_extra_segments.extend(segs)
        else:
            state_segments[state_code] = merge_contiguous_segments(segs, tolerance=0.0008, decimals=5)

    kerala_all = kerala_segments + kerala_extra_segments
    state_segments["IN-KL"] = kerala_all

    # 3) Export per-state GeoJSONs for all 36 IN-* codes and full Kerala GeoJSON
    state_files: dict[str, str] = {}
    max_state_bytes = 0
    for state_code in sorted(INDIAN_STATES):
        rel_path = f"states/{state_code}.geojson"
        state_files[state_code] = rel_path
        st_features = [to_geojson_feature(s, decimals=5) for s in state_segments[state_code]]
        st_bytes = write_geojson(out_roads_dir / rel_path, st_features)
        max_state_bytes = max(max_state_bytes, st_bytes)

    kerala_features = [to_geojson_feature(s, decimals=5) for s in kerala_all]
    kl_bytes = write_geojson(out_roads_dir / "kerala_roads.geojson", kerala_features)

    # 4) Export compact national major roads (Expressways + NH + major SH across all India, < 35 MB)
    kerala_major = merge_contiguous_segments(
        [s for s in kerala_all if s["road_type"] in ("EXPRESSWAY", "NH")],
        tolerance=0.0008,
        decimals=5,
    )
    non_kerala_major = [
        s
        for code in sorted(INDIAN_STATES)
        if code != "IN-KL"
        for s in state_segments[code]
        if s["road_type"] in ("EXPRESSWAY", "NH")
    ]
    major_exp_nh = kerala_major + non_kerala_major

    all_sh = [
        s
        for code in sorted(INDIAN_STATES)
        for s in state_segments[code]
        if s["road_type"] == "SH"
    ]
    # Try including SH with gentle simplification; keep strictly < 35 MB
    major_all = major_exp_nh + all_sh
    major_features = [to_geojson_feature(s, decimals=5) for s in major_all]
    major_payload_bytes = len(
        json.dumps({"type": "FeatureCollection", "features": major_features}, ensure_ascii=False, separators=(",", ":"), allow_nan=False).encode("utf-8")
    )
    if major_payload_bytes >= MAJOR_ROADS_MAX_BYTES:
        # Simplify SH gently and keep longest SH segments first until under 34 MB
        sh_sorted = sorted(all_sh, key=lambda x: x["length_km"], reverse=True)
        sh_simp = []
        for s in sh_sorted:
            sc = dict(s)
            sc["coords"] = simplify_latlon_coords(s["coords"], tolerance=0.002, decimals=4)
            sh_simp.append(sc)
        exp_nh_features = [to_geojson_feature(s, decimals=5) for s in major_exp_nh]
        exp_nh_bytes = len(
            json.dumps({"type": "FeatureCollection", "features": exp_nh_features}, ensure_ascii=False, separators=(",", ":"), allow_nan=False).encode("utf-8")
        )
        budget = max(0, (34 * 1024 * 1024) - exp_nh_bytes)
        kept_sh_features = []
        used = 0
        for s in sh_simp:
            feat = to_geojson_feature(s, decimals=4)
            fsize = len(json.dumps(feat, ensure_ascii=False, separators=(",", ":"), allow_nan=False).encode("utf-8")) + 1
            if used + fsize > budget:
                break
            kept_sh_features.append(feat)
            used += fsize
        major_features = exp_nh_features + kept_sh_features
    in_bytes = write_geojson(out_roads_dir / "india_major_roads.geojson", major_features)

    # 5) Export JSONL (< 38 MB): include all segments if < 38 MB; otherwise Expressways+NH+Kerala in india_roads.jsonl + per-state JSONLs
    all_segments = kerala_all + [
        s for code in sorted(INDIAN_STATES) if code != "IN-KL" for s in state_segments[code]
    ]
    jsonl_path = out_roads_dir / "india_roads.jsonl"
    try:
        jsonl_bytes = write_jsonl(jsonl_path, all_segments, decimals=5)
        jsonl_scope = "all_india"
    except ValueError:
        compact_jsonl_segments = kerala_all + non_kerala_major
        jsonl_bytes = write_jsonl(jsonl_path, compact_jsonl_segments, decimals=5)
        jsonl_scope = "major_and_kerala_with_per_state_jsonl"
        for state_code in sorted(INDIAN_STATES):
            write_jsonl(out_states_dir / f"{state_code}.jsonl", state_segments[state_code], decimals=5)

    summary = compute_summary(all_segments, state_rules, state_files=state_files, school_zone_meta=sz_meta)
    summary["india_roads_jsonl_scope"] = jsonl_scope
    summary_path = out_roads_dir / "india_roads_summary.json"
    summary_path.write_text(json.dumps(summary, ensure_ascii=False, indent=2, allow_nan=False) + "\n", encoding="utf-8")

    print(
        f"Built database in {out_roads_dir}:\n"
        f"  kerala_roads.geojson: {len(kerala_features)} features ({kl_bytes / (1024 * 1024):.2f} MB)\n"
        f"  india_major_roads.geojson: {len(major_features)} features ({in_bytes / (1024 * 1024):.2f} MB)\n"
        f"  states/*.geojson: {len(state_files)} files (largest: {max_state_bytes / (1024 * 1024):.2f} MB)\n"
        f"  india_roads.jsonl: {jsonl_scope} ({jsonl_bytes / (1024 * 1024):.2f} MB)\n"
        f"  M1 total_km: {summary['totals']['total_km']} km "
        f"(known: {summary['totals']['known_km']} km [{summary['totals']['known_pct_km']}%], "
        f"not_known: {summary['totals']['not_known_km']} km)\n"
        f"  2W known: {summary['bike_totals']['known_km']} km [{summary['bike_totals']['known_pct_km']}%], "
        f"prohibited: {summary['bike_totals']['prohibited_km']} km, "
        f"not_known: {summary['bike_totals']['not_known_km']} km\n"
        f"  school_zones tagged: {summary['school_zone_totals']['tagged_segments']} segments "
        f"(verified limit: {summary['school_zone_totals']['with_verified_limit_segments']})"
    )
    return summary


def main():
    parser = argparse.ArgumentParser(description="Fetch Overpass data and build Indian road speed-limit database.")
    parser.add_argument("--fetch", action="store_true", help="Fetch missing states/urban bounds from Overpass API")
    parser.add_argument("--force-fetch", action="store_true", help="Re-fetch all 36 states and urban bounds from Overpass API")
    parser.add_argument("--rules-dir", type=Path, default=None, help="Path to database/rules directory")
    parser.add_argument("--india-raw", type=Path, default=None, help="Path to cached data/raw/india_major_roads.json")
    parser.add_argument("--india-sh", type=Path, default=None, help="Path to cached data/raw/india_state_highways.json")
    parser.add_argument("--urban-boundaries", type=Path, default=None, help="Path to cached data/raw/india_urban_boundaries.json")
    parser.add_argument("--kerala-segments", type=Path, default=None, help="Path to cached data/build/segments.jsonl")
    parser.add_argument("--kerala-raw", type=Path, default=None, help="Path to cached data/raw/kerala_nh_sh.json")
    parser.add_argument("--school-zones", type=Path, default=None, help="Path to database/roads/school_zones.geojson")
    parser.add_argument("--school-zones-meta", type=Path, default=None, help="Path to cached data/raw/india_school_zones.json")
    parser.add_argument("--out-dir", type=Path, default=None, help="Output directory (default: database/roads)")
    args = parser.parse_args()

    india_raw = args.india_raw or (REPO_ROOT / "data" / "raw" / "india_major_roads.json")
    india_sh = args.india_sh or (REPO_ROOT / "data" / "raw" / "india_state_highways.json")
    urban_file = args.urban_boundaries or (REPO_ROOT / "data" / "raw" / "india_urban_boundaries.json")
    if args.force_fetch:
        fetch_india_major_roads(india_raw, force=True)
        fetch_india_urban_boundaries(urban_file, force=True)
    elif args.fetch:
        fetch_india_major_roads(india_raw, force=False)
        fetch_india_urban_boundaries(urban_file, force=False)

    build_database(
        kerala_segments_path=args.kerala_segments,
        kerala_raw_path=args.kerala_raw,
        india_raw_path=india_raw,
        india_sh_path=india_sh,
        urban_boundaries_path=urban_file,
        school_zones_path=args.school_zones,
        school_zones_meta_path=args.school_zones_meta,
        rules_dir=args.rules_dir,
        out_dir=args.out_dir,
        fetch_missing=args.fetch,
    )


if __name__ == "__main__":
    main()
