"""Turn OSM way tags into RoadFacts-style records. Never guesses: unknown stays None/UNKNOWN."""
import csv
import json
import re
from collections import Counter
from pathlib import Path

REF_RE = re.compile(r"^(NH|SH)[\s-]*(\d+[A-Z]?)$")
MAIN_HIGHWAYS = {"motorway", "trunk", "primary", "secondary", "tertiary", "unclassified"}
DEFAULT_OVERRIDES = Path(__file__).resolve().parent.parent / "data" / "overrides" / "lanes_overrides.csv"


def parse_refs(ref):
    """'NH 66;SH-1;foo' -> {'NH 66', 'SH 1'}. Parts that are not NH/SH refs are ignored."""
    out = set()
    for part in (ref or "").split(";"):
        m = REF_RE.match(part.strip().upper())
        if m:
            out.add(f"{m.group(1)} {m.group(2)}")
    return out


def parse_lanes(value):
    """Only a plain integer counts. '2;3', '', None -> None."""
    if value is None:
        return None
    v = value.strip()
    if not v.isdigit():
        return None
    n = int(v)
    return n if 1 <= n <= 12 else None


def classify_way(tags):
    """Return {'type','total_lanes','divided','reasons'} for one OSM way's tags."""
    reasons = []
    unknown = {"type": "UNKNOWN", "total_lanes": None, "divided": None}

    hw = tags.get("highway")
    if hw not in MAIN_HIGHWAYS:
        return {**unknown, "reasons": ["not a main carriageway"]}
    if tags.get("junction") in ("roundabout", "circular"):
        return {**unknown, "reasons": ["roundabout"]}

    refs = parse_refs(tags.get("ref"))
    kinds = {r.split()[0] for r in refs}
    if not refs:
        return {**unknown, "reasons": ["no NH/SH ref"]}
    if len(kinds) > 1:
        return {**unknown, "reasons": ["ref is both NH and SH"]}

    road_type = "NH" if kinds == {"NH"} else "SH"  # MC Road (SH 1) is an ordinary SH in the gazette

    lanes = parse_lanes(tags.get("lanes"))
    oneway = tags.get("oneway") in ("yes", "true", "1", "-1")

    if oneway:
        divided = True  # separate carriageway mapped as its own one-way way
        total = 2 * lanes if lanes is not None else None  # assumes mirrored carriageway
    else:
        divided = False
        total = lanes  # OSM convention: lanes on a two-way way = both directions
    if total is None:
        reasons.append("lanes missing or unparseable")
    return {"type": road_type, "total_lanes": total, "divided": divided, "reasons": reasons}


def load_overrides(path):
    """Load way_id -> (total_lanes, divided) from CSV."""
    if path is None:
        return {}
    p = Path(path)
    if not p.exists():
        return {}
    out = {}
    with p.open("r", encoding="utf-8", newline="") as f:
        for row in csv.DictReader(f):
            raw_id = (row.get("way_id") or "").strip()
            if not raw_id or raw_id.startswith("#"):
                continue
            way_id = int(raw_id)
            total_lanes = int((row["total_lanes"] or "").strip())
            div_raw = (row["divided"] or "").strip().lower()
            if div_raw not in ("true", "false"):
                raise ValueError(f"Invalid divided value for way {way_id}: {div_raw!r}")
            out[way_id] = (total_lanes, div_raw == "true")
    return out


def apply_override(c, way_id, overrides):
    """Apply lane/divided override after classify_way; never changes c['type']."""
    if way_id not in overrides:
        return c
    total_lanes, divided = overrides[way_id]
    reasons = [r for r in c["reasons"] if "lanes missing" not in r]
    return {
        "type": c["type"],
        "total_lanes": total_lanes,
        "divided": divided,
        "reasons": reasons,
    }


def build(raw_path, out_dir, overrides_path=DEFAULT_OVERRIDES):
    elements = json.loads(Path(raw_path).read_text(encoding="utf-8"))["elements"]
    overrides = load_overrides(overrides_path)
    out_dir = Path(out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    stats, reasons = Counter(), Counter()
    with (out_dir / "segments.jsonl").open("w", encoding="utf-8") as f:
        for el in elements:
            if el.get("type") != "way" or "geometry" not in el:
                continue
            tags = el.get("tags", {})
            c = apply_override(classify_way(tags), el["id"], overrides)
            stats[c["type"]] += 1
            if c["type"] != "UNKNOWN" and c["total_lanes"] is not None:
                stats["complete_facts"] += 1
            for r in c["reasons"]:
                reasons[r] += 1
            coords = [[round(p["lat"], 6), round(p["lon"], 6)] for p in el["geometry"]]
            if tags.get("oneway") == "-1":
                coords.reverse()
            rec = {
                "id": el["id"], "ref": tags.get("ref"), "type": c["type"],
                "total_lanes": c["total_lanes"], "divided": c["divided"],
                "in_urban": None,  # filled in a later step; resolver returns Unknown until then
                "coords": coords,
            }
            f.write(json.dumps(rec, separators=(",", ":")) + "\n")
    lines = [f"ways: {sum(v for k, v in stats.items() if k != 'complete_facts')}"]
    lines += [f"  {k}: {v}" for k, v in sorted(stats.items())]
    lines += ["reasons not fully known:"] + [f"  {k}: {v}" for k, v in reasons.most_common()]
    (out_dir / "coverage_report.txt").write_text("\n".join(lines) + "\n", encoding="utf-8")
    return "\n".join(lines)


if __name__ == "__main__":
    print(build("data/raw/kerala_nh_sh.json", "data/build"))
