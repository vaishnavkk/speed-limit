"""List longest rural NH/SH ways missing total_lanes from data/build/segments.jsonl."""
import csv
import json
import math
from collections import defaultdict
from pathlib import Path

EARTH_RADIUS_KM = 6371.0088


def haversine_km(lat1, lon1, lat2, lon2):
    d_lat = math.radians(lat2 - lat1)
    d_lon = math.radians(lon2 - lon1)
    r_lat1 = math.radians(lat1)
    r_lat2 = math.radians(lat2)
    a = math.sin(d_lat / 2) ** 2 + math.cos(r_lat1) * math.cos(r_lat2) * math.sin(d_lon / 2) ** 2
    return EARTH_RADIUS_KM * 2.0 * math.atan2(math.sqrt(a), math.sqrt(1.0 - a))


def polyline_km_and_centre(parts_coords):
    """Return (total_km, centre_lat, centre_lon) across a way's coordinate lists."""
    edges = []
    total_km = 0.0
    for coords in parts_coords:
        for i in range(len(coords) - 1):
            p0, p1 = coords[i], coords[i + 1]
            d = haversine_km(p0[0], p0[1], p1[0], p1[1])
            edges.append((p0, p1, d))
            total_km += d
    if not edges:
        first = parts_coords[0][0]
        return 0.0, round(first[0], 6), round(first[1], 6)
    half = total_km / 2.0
    acc = 0.0
    for p0, p1, d in edges:
        if acc + d >= half and d > 0:
            t = (half - acc) / d
            lat = p0[0] + t * (p1[0] - p0[0])
            lon = p0[1] + t * (p1[1] - p0[1])
            return total_km, round(lat, 6), round(lon, 6)
        acc += d
    last = edges[-1][1]
    return total_km, round(last[0], 6), round(last[1], 6)


def analyze(segments_path="data/build/segments.jsonl", out_csv="data/build/top_unknown_ways.csv", top_n=60):
    by_way = defaultdict(list)
    ref_by_way = {}
    for line in Path(segments_path).read_text(encoding="utf-8").splitlines():
        if not line.strip():
            continue
        seg = json.loads(line)
        if seg.get("in_urban") is False and seg.get("type") in ("NH", "SH") and seg.get("total_lanes") is None:
            wid = seg["id"]
            by_way[wid].append(seg["coords"])
            if wid not in ref_by_way:
                ref_by_way[wid] = seg.get("ref") or ""

    rows = []
    ref_km = defaultdict(float)
    total_km = 0.0
    for wid, parts_coords in by_way.items():
        km, clat, clon = polyline_km_and_centre(parts_coords)
        ref = ref_by_way[wid]
        total_km += km
        ref_km[ref or "(none)"] += km
        rows.append({
            "way_id": wid,
            "ref": ref,
            "km": round(km, 3),
            "centre_lat": clat,
            "centre_lon": clon,
            "osm_url": f"https://www.openstreetmap.org/way/{wid}",
        })

    rows.sort(key=lambda r: r["km"], reverse=True)
    top_rows = rows[:top_n]

    out_path = Path(out_csv)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    with out_path.open("w", encoding="utf-8", newline="") as f:
        writer = csv.DictWriter(f, fieldnames=["way_id", "ref", "km", "centre_lat", "centre_lon", "osm_url"])
        writer.writeheader()
        for r in top_rows:
            writer.writerow({**r, "km": f"{r['km']:.3f}"})

    top_refs = sorted(ref_km.items(), key=lambda kv: kv[1], reverse=True)[:10]
    return total_km, top_refs, top_rows


def main():
    total_km, top_refs, _ = analyze()
    print(f"total_unknown_rural_nh_sh_km: {total_km:.2f}")
    print("top_10_refs:")
    for ref, km in top_refs:
        print(f"  {ref}: {km:.2f} km")


if __name__ == "__main__":
    main()
