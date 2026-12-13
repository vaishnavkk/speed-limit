"""Diagnostic summary of OSM maxspeed and source:maxspeed tags on NH/SH ways."""
import json
import math
from collections import defaultdict
from pathlib import Path

from classify import classify_way

EARTH_RADIUS_KM = 6371.0088


def haversine_km(lat1, lon1, lat2, lon2):
    d_lat = math.radians(lat2 - lat1)
    d_lon = math.radians(lon2 - lon1)
    r_lat1 = math.radians(lat1)
    r_lat2 = math.radians(lat2)
    a = math.sin(d_lat / 2) ** 2 + math.cos(r_lat1) * math.cos(r_lat2) * math.sin(d_lon / 2) ** 2
    return EARTH_RADIUS_KM * 2.0 * math.atan2(math.sqrt(a), math.sqrt(1.0 - a))


def way_km(geometry):
    if not geometry or len(geometry) < 2:
        return 0.0
    total = 0.0
    for i in range(len(geometry) - 1):
        p0, p1 = geometry[i], geometry[i + 1]
        total += haversine_km(p0["lat"], p0["lon"], p1["lat"], p1["lon"])
    return total


def analyze(raw_path="data/raw/kerala_nh_sh.json", out_log="logs/maxspeed_hist.log"):
    elements = json.loads(Path(raw_path).read_text(encoding="utf-8"))["elements"]

    with_ms_ways = 0
    with_ms_km = 0.0
    without_ms_ways = 0
    without_ms_km = 0.0
    by_ref_ms_km = defaultdict(float)
    by_source_ms_km = defaultdict(float)
    cond_tag_counts = defaultdict(int)
    any_cond_ways = 0

    for el in elements:
        if el.get("type") != "way" or "geometry" not in el:
            continue
        tags = el.get("tags", {})
        c = classify_way(tags)
        road_type = c["type"]
        if road_type not in ("NH", "SH"):
            continue

        km = way_km(el["geometry"])
        ms = tags.get("maxspeed")
        if ms is not None and ms.strip() != "":
            with_ms_ways += 1
            with_ms_km += km
            by_ref_ms_km[(road_type, ms.strip())] += km
        else:
            without_ms_ways += 1
            without_ms_km += km

        src_ms = tags.get("source:maxspeed")
        if src_ms is not None:
            by_source_ms_km[src_ms] += km

        has_cond = False
        for k in ("maxspeed:hgv", "maxspeed:bus", "maxspeed:conditional"):
            if k in tags:
                cond_tag_counts[k] += 1
                has_cond = True
        if has_cond:
            any_cond_ways += 1

    lines = [
        "(1) NH/SH ways with/without maxspeed tag:",
        f"  with maxspeed: {with_ms_ways} ways, {with_ms_km:.2f} km",
        f"  without maxspeed: {without_ms_ways} ways, {without_ms_km:.2f} km",
        "(2) km by (ref prefix, maxspeed value) sorted by km:",
    ]
    for (rtype, ms), km in sorted(by_ref_ms_km.items(), key=lambda kv: kv[1], reverse=True):
        lines.append(f"  ({rtype}, {ms}): {km:.2f} km")

    lines.append("(3) km where source:maxspeed is present, grouped by raw value:")
    if by_source_ms_km:
        for src, km in sorted(by_source_ms_km.items(), key=lambda kv: kv[1], reverse=True):
            lines.append(f"  {src}: {km:.2f} km")
    else:
        lines.append("  (none)")

    lines.append("(4) ways with maxspeed:hgv / maxspeed:bus / maxspeed:conditional:")
    lines.append(
        f"  any: {any_cond_ways} ways "
        f"(maxspeed:hgv={cond_tag_counts['maxspeed:hgv']}, "
        f"maxspeed:bus={cond_tag_counts['maxspeed:bus']}, "
        f"maxspeed:conditional={cond_tag_counts['maxspeed:conditional']})"
    )

    out_path = Path(out_log)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    text = "\n".join(lines) + "\n"
    out_path.write_text(text, encoding="utf-8")
    return text


if __name__ == "__main__":
    print(analyze())
