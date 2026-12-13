"""Sample 10 longer rural ways per target bucket from data/build/segments.jsonl for sign inspection."""
import csv
import json
from collections import defaultdict
from pathlib import Path

from top_unknown import polyline_km_and_centre


def build_sample(segments_path="data/build/segments.jsonl", out_csv="data/build/sample_check.csv", per_bucket=10):
    by_way = defaultdict(list)
    meta_by_way = {}

    for line in Path(segments_path).read_text(encoding="utf-8").splitlines():
        if not line.strip():
            continue
        seg = json.loads(line)
        if seg.get("in_urban") is not False:
            continue
        wid = seg["id"]
        by_way[wid].append(seg["coords"])
        if wid not in meta_by_way:
            meta_by_way[wid] = {
                "ref": seg.get("ref") or "",
                "type": seg.get("type"),
                "total_lanes": seg.get("total_lanes"),
                "divided": seg.get("divided"),
                "maxspeed": seg.get("maxspeed"),
            }

    buckets = {
        "nh_70": [],
        "nh_85": [],
        "sh_45": [],
        "nh_4plus_notag": [],
    }

    for wid, parts_coords in by_way.items():
        m = meta_by_way[wid]
        km, lat, lon = polyline_km_and_centre(parts_coords)
        row = {
            "way_id": wid,
            "ref": m["ref"],
            "osm_maxspeed": "" if m["maxspeed"] is None else str(m["maxspeed"]),
            "km": round(km, 3),
            "lat": lat,
            "lon": lon,
            "osm_url": f"https://www.openstreetmap.org/way/{wid}",
            "streetview_url": f"https://www.google.com/maps/@?api=1&map_action=pano&viewpoint={lat},{lon}",
        }
        if m["type"] == "NH" and m["maxspeed"] == 70:
            buckets["nh_70"].append(row)
        elif m["type"] == "NH" and m["maxspeed"] == 85:
            buckets["nh_85"].append(row)
        elif m["type"] == "SH" and m["maxspeed"] == 45:
            buckets["sh_45"].append(row)
        elif (
            m["type"] == "NH"
            and m["total_lanes"] is not None
            and m["total_lanes"] >= 4
            and m["divided"] is True
            and m["maxspeed"] is None
        ):
            buckets["nh_4plus_notag"].append(row)

    selected = []
    for key in ("nh_70", "nh_85", "sh_45", "nh_4plus_notag"):
        rows = sorted(buckets[key], key=lambda r: r["km"], reverse=True)[:per_bucket]
        selected.extend(rows)

    out_path = Path(out_csv)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    fieldnames = ["way_id", "ref", "osm_maxspeed", "km", "lat", "lon", "osm_url", "streetview_url"]
    with out_path.open("w", encoding="utf-8", newline="") as f:
        writer = csv.DictWriter(f, fieldnames=fieldnames)
        writer.writeheader()
        for r in selected:
            writer.writerow({**r, "km": f"{r['km']:.3f}"})

    return {k: len(sorted(buckets[k], key=lambda r: r["km"], reverse=True)[:per_bucket]) for k in buckets}, len(selected)


if __name__ == "__main__":
    counts, total = build_sample()
    print(f"wrote {total} rows to data/build/sample_check.csv: {counts}")
