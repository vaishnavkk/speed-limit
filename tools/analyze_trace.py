"""Join SIGN events in trace-*.csv to nearest GPS fix in time and emit review candidates."""
import csv
import sys
from collections import Counter
from datetime import datetime
from pathlib import Path


def parse_time(raw):
    s = (raw or "").strip()
    try:
        return datetime.fromisoformat(s)
    except ValueError:
        return datetime.strptime(s, "%Y-%m-%dT%H:%M:%S.%f%z")


def parse_int(raw):
    s = (raw or "").strip()
    if not s:
        return None
    try:
        return int(s)
    except ValueError:
        return None


def analyze(
    folder,
    out_csv="logs/sign_vs_data.csv",
    candidates_csv="data/overrides/posted_limits_candidates.csv",
):
    trace_dir = Path(folder)
    files = sorted(trace_dir.glob("trace-*.csv"))
    fix_rows = []
    sign_rows = []

    for path in files:
        with path.open("r", encoding="utf-8", newline="") as f:
            for row in csv.DictReader(f):
                raw_time = (row.get("time") or "").strip()
                if not raw_time:
                    continue
                dt = parse_time(raw_time)
                entry = {**row, "_dt": dt}
                if (row.get("type") or "").strip() == "SIGN":
                    sign_rows.append(entry)
                else:
                    fix_rows.append(entry)

    counts = Counter({
        "sign==class_limit": 0,
        "sign<class_limit": 0,
        "sign>class_limit": 0,
        "sign==osm_maxspeed": 0,
        "sign!=osm_maxspeed": 0,
    })
    joined_rows = []
    candidates = {}

    for s in sign_rows:
        nearest = min(fix_rows, key=lambda fx: abs((fx["_dt"] - s["_dt"]).total_seconds())) if fix_rows else None
        dt_sec = abs((nearest["_dt"] - s["_dt"]).total_seconds()) if nearest else None

        fix_way_id = ((nearest.get("way_id") or nearest.get("segmentId") or "") if nearest else "").strip()
        sign_way_id = (s.get("way_id") or "").strip()
        way_id = fix_way_id if fix_way_id not in ("", "-1") else (sign_way_id or "-1")

        class_limit = parse_int(nearest.get("class_limit")) if nearest else None
        osm_maxspeed = parse_int(nearest.get("osm_maxspeed")) if nearest else None
        sign_value = (s.get("value") or "").strip()
        sign_int = parse_int(sign_value)

        vs_cls = ""
        if sign_int is not None and class_limit is not None:
            if sign_int == class_limit:
                counts["sign==class_limit"] += 1
                vs_cls = "equal"
            elif sign_int < class_limit:
                counts["sign<class_limit"] += 1
                vs_cls = "lower"
            else:
                counts["sign>class_limit"] += 1
                vs_cls = "higher"

        vs_osm = ""
        if sign_int is not None and osm_maxspeed is not None:
            if sign_int == osm_maxspeed:
                counts["sign==osm_maxspeed"] += 1
                vs_osm = "equal"
            else:
                counts["sign!=osm_maxspeed"] += 1
                vs_osm = "diff"

        joined_rows.append({
            "time": s.get("time", ""),
            "lat": s.get("lat", ""),
            "lon": s.get("lon", ""),
            "sign_value": sign_value,
            "way_id": way_id,
            "class_limit": "" if class_limit is None else str(class_limit),
            "osm_maxspeed": "" if osm_maxspeed is None else str(osm_maxspeed),
            "fix_time": nearest.get("time", "") if nearest else "",
            "dt_sec": f"{dt_sec:.3f}" if dt_sec is not None else "",
            "vs_class_limit": vs_cls,
            "vs_osm_maxspeed": vs_osm,
        })

        if sign_int is not None and way_id not in ("", "-1"):
            checked_date = s["_dt"].date().isoformat()
            candidates[(way_id, sign_int)] = {
                "way_id": way_id,
                "limit": str(sign_int),
                "note": f"field SIGN={sign_int} (class_limit={class_limit}, osm={osm_maxspeed})",
                "checked_date": checked_date,
            }

    out_path = Path(out_csv)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    with out_path.open("w", encoding="utf-8", newline="") as f:
        fieldnames = [
            "time", "lat", "lon", "sign_value", "way_id",
            "class_limit", "osm_maxspeed", "fix_time", "dt_sec",
            "vs_class_limit", "vs_osm_maxspeed",
        ]
        writer = csv.DictWriter(f, fieldnames=fieldnames)
        writer.writeheader()
        writer.writerows(joined_rows)

    cand_path = Path(candidates_csv)
    cand_path.parent.mkdir(parents=True, exist_ok=True)
    with cand_path.open("w", encoding="utf-8", newline="") as f:
        writer = csv.DictWriter(f, fieldnames=["way_id", "limit", "note", "checked_date"])
        writer.writeheader()
        writer.writerows(candidates.values())

    return counts, joined_rows


def main():
    if len(sys.argv) < 2:
        raise SystemExit("Usage: python tools/analyze_trace.py <folder>")
    counts, rows = analyze(sys.argv[1])
    print(f"sign_rows: {len(rows)}")
    for k in (
        "sign==class_limit",
        "sign<class_limit",
        "sign>class_limit",
        "sign==osm_maxspeed",
        "sign!=osm_maxspeed",
    ):
        print(f"  {k}: {counts[k]}")


if __name__ == "__main__":
    main()
