# Indian Road Speed-Limit Database Schema

Open, developer-friendly schema for passenger car (`LMV_M1`) legal speed limits across Indian Expressways, National Highways (NH), State Highways (SH), and detailed Kerala road segments.

Design principle: **Never guess.** When required physical facts (lane count, median/divider, urban boundary) or verified official state/national speed-limit notifications are unavailable or conflicting, `speed_status` is `"not_known"`, `speed_limit_kmh` is `null`, and `reason` explains why.

---

## Output Files

Every file under `database/roads/` is strictly enforced to be `< 38 MB` (`39,845,888 bytes`) for GitHub compatibility.

| File | Format | Contents | Size Target |
|---|---|---|---|
| `database/roads/india_major_roads.geojson` | GeoJSON `FeatureCollection` | India-wide Expressways (`motorway`), National Highways (`NH`), and State Highways (`SH`, gently simplified if needed to remain strictly `< 35 MB`) for national overview and web visualization. | `< 35 MB` |
| `database/roads/school_zones.geojson` | GeoJSON `FeatureCollection` | OSM school zones (`hazard=school_zone`, `school_zone`, `maxspeed:school`, `traffic_sign=school`, plus representative urban `amenity=school` points) with official state `school_zone_limit_kmh` where verified. | `< 10 MB` |
| `database/roads/states/<ISO>.geojson` | GeoJSON `FeatureCollection` | 36 per-state/UT files (`IN-AN` through `IN-WB`), each containing all Expressways, NH, SH, and UT main roads (`IN-LD`) for that jurisdiction (`5`-decimal `[lon, lat]` LineStrings, zero `NaN`s). | `< 38 MB` each |
| `database/roads/kerala_roads.geojson` | GeoJSON `FeatureCollection` | Full Kerala NH/SH/Expressway detail including municipal/urban boundary splits (`in_urban`). | `< 38 MB` |
| `database/roads/india_roads.jsonl` | JSON Lines (`.jsonl`) | Segment-level dataset (`[lat, lon]` `coords`). When all-India NH+SH+Kerala fits under `38 MB` (`india_roads_jsonl_scope: "all_india"`), contains all segments; otherwise (`"major_and_kerala_with_per_state_jsonl"`) contains Expressways + NH + full Kerala, with complete per-state segments in `database/roads/states/<ISO>.jsonl`. | `< 38 MB` |
| `database/roads/states/<ISO>.jsonl` | JSON Lines (`.jsonl`) | Per-state complete segment-level JSONL (all Expressways, NH, SH, and UT roads for that state/UT), generated whenever all-India `india_roads.jsonl` exceeds `38 MB`. | `< 38 MB` each |
| `database/roads/india_roads_summary.json` | JSON | Aggregate statistics across ALL segments nationwide (Expressways + NH + SH + UT roads + full Kerala), `state_files` map (`IN-*` -> `states/<ISO>.geojson`), `india_roads_jsonl_scope`, stats by state/UT, `road_type`, `rule_basis`, `speed_limit_kmh`, and `not_known` reason. | `< 1 MB` |

---

## Segment Fields

Used as GeoJSON `feature.properties` (with `geometry` in RFC 7946 `[lon, lat]`) and as top-level keys in `india_roads.jsonl` (with `coords` in `[lat, lon]`).

| Field | Type | Nullable | Description |
|---|---|---|---|
| `id` | `string` | No | Unique segment identifier formatted as `"{state_code}-{osm_way_id}-{part}"` (e.g., `"IN-KL-4747828-0"`). |
| `osm_way_id` | `integer` | No | OpenStreetMap way ID. |
| `part` | `integer` | No | 0-indexed sub-segment index when an OSM way is split across urban/rural boundaries (`0` if unsplit). |
| `state` | `string` | No | Indian State or Union Territory name (e.g., `"Kerala"`, `"Maharashtra"`, `"Uttar Pradesh"`). |
| `state_code` | `string` | No | ISO 3166-2 subdivision code (e.g., `"IN-KL"`, `"IN-MH"`, `"IN-UP"`). |
| `ref` | `string` | Yes | Normalized primary highway reference (e.g., `"NH 66"`, `"SH 1"`, `"NE 2"`) or original OSM `ref` if non-standard. |
| `name` | `string` | Yes | Road name from OSM (`name:en` or `name`), if tagged. |
| `highway` | `string` | Yes | Raw OSM `highway` tag (`"motorway"`, `"trunk"`, `"primary"`, `"secondary"`, `"tertiary"`, etc.). |
| `road_type` | `string` | No | One of `"EXPRESSWAY"`, `"NH"`, `"SH"`, `"MDR"`, `"OTHER"`, `"UNKNOWN"`. |
| `road_tier` | `string` | No | Simplified web map tier: `"expressway"`, `"nh"`, `"sh"`, or `"small"`. |
| `total_lanes` | `integer` | Yes | Total carriageway lanes across both directions combined. For `oneway` carriageways with integer `lanes`, `total_lanes = 2 * lanes` (mirrored dual carriageway); for two-way ways, `total_lanes = lanes`. `null` if missing or unparseable. |
| `divided` | `boolean` | Yes | `true` if dual carriageway / median confirmed (`oneway` carriageway or explicit OSM `divider`/`dual_carriageway` tag); `false` for undivided two-way ways; `null` if unknown. |
| `in_urban` | `boolean` | Yes | `true` if inside municipal corporation/municipality boundary (+200 m buffer where boundary polygons exist, e.g., Kerala); `false` if outside; `null` if urban boundary data is unavailable for that jurisdiction. |
| `maxspeed_osm` | `integer` | Yes | Parsed numeric OSM `maxspeed` tag in km/h (informational only; not treated as authoritative on its own). |
| `posted_limit_kmh` | `integer` | Yes | Field-verified posted sign limit override in km/h (from `data/overrides/posted_limits.csv`), if available. |
| `speed_limit_kmh` | `integer` | Yes | Resolved legal `LMV_M1` speed limit in km/h, or `null` when `speed_status` is `"not_known"`. |
| `speed_status` | `string` | No | `"known"` or `"not_known"`. |
| `road_class` | `string` | Yes | Rule classification key: `"EXPRESSWAY"`, `"NH_4_PLUS_LANE"`, `"NH_OTHER"`, `"SH_4_LANE"`, `"SH_OTHER"`, `"MDR"`, `"OTHER"`, `"URBAN"`, or `null` if undetermined. |
| `reason` | `string` | Yes | Clear explanation when `speed_status` is `"not_known"`; `null` when `"known"`. |
| `source_rule` | `string` | Yes | Official notification / rule citation used (e.g., `"Kerala: G.O.(P) No.15/2023/Tran"`, `"India (MoRTH National Baseline): S.O. 1522(E) (2018-04-06) [national default]"`), or `null` when no verified rule applies. |
| `rule_basis` | `string` | No | Basis of the resolved limit: `"state_gazette"`, `"corridor_order"`, `"morth_national_default"`, or `"not_known"`. |
| `verified` | `boolean` | No | `true` when the segment's resolved speed limit is backed by a verified state/corridor/MoRTH statutory rule and verified physical facts (`speed_status == "known"`); `false` otherwise. |
| `bike_limit_kmh` | `integer` | Yes | Resolved legal Two-Wheeler (2W / Motorcycle) speed limit in km/h, or `null` when `bike_status` is `"prohibited"` or `"not_known"`. |
| `bike_status` | `string` | No | `"known"`, `"prohibited"`, or `"not_known"`. |
| `bike_reason` | `string` | Yes | Concise explanation for 2W bans, corridor rules, or why the 2W limit is `"not_known"`. |
| `bike_rule_basis` | `string` | No | `"state_gazette"`, `"state_corridor"`, `"morth_default"`, or `"not_known"`. |
| `school_zone` | `boolean` | No | `true` when the segment intersects or lies within `100 m` of a fetched school-zone feature in `school_zones.geojson`. |
| `school_name` | `string` | Yes | Matched school/school-zone name when `school_zone` is `true` and named in OSM; otherwise `null`. |
| `school_zone_limit_kmh` | `integer` | Yes | Official numeric state statutory school-zone speed limit in km/h (`schoolZoneLimitKmh` from `database/rules/states/*.json`) when `school_zone` is `true`; `null` if the state has no verified numeric limit or `school_zone` is `false`. |
| `length_km` | `number` | No | Geodesic length of the segment in kilometres (rounded to 4 decimal places). |

### Geometry Representation

- **GeoJSON (`*.geojson`)**: Standard RFC 7946 `Feature` with `geometry: { "type": "LineString", "coordinates": [[lon, lat], ...] }`.
- **JSONL (`india_roads.jsonl`)**: `coords: [[lat, lon], ...]` (matches existing `data/build/segments.jsonl` convention).

---

## Resolution Rules & `not_known` Reasons

A segment resolves to `"known"` only when:
1. A verified official rule set applies to its jurisdiction (`database/rules/index.json` / `database/rules/states/<slug>.json` / `database/rules/india_morth.json`).
2. Required road facts (`road_type`, `total_lanes`, `divided`, and `in_urban` when urban limits differ or are unspecified for NH/SH) are known.
3. No unresolved conflict exists (e.g., `requireSignEvidence` without `posted_limit_kmh`, or `osmMaxspeedPolicy == "conflict_unknown"` with a disagreeing OSM `maxspeed` tag).

Common `reason` values when `speed_status == "not_known"`:
- `"rules not verified against official source"`
- `"urban status unknown"`
- `"order does not say whether NH/SH inside city limits is 50, or road type unknown"`
- `"lanes missing or unparseable"`
- `"road class could not be determined"` (e.g., 4+ lane road without confirmed divider/median)
- `"no verified sign data"` (e.g., Kerala 4+ lane divided NH requiring posted sign evidence)
- `"OSM speed tag disagrees with gazette class; unverified"`
- `"posted limit above gazette limit: data conflict"`
- `"no limit defined for <road_class>"`

---

## Summary File (`india_roads_summary.json`)

```json
{
  "generated_at": "2026-12-22T00:00:00Z",
  "vehicle_class": "LMV_M1",
  "totals": {
    "segments": 0,
    "total_km": 0.0,
    "known_segments": 0,
    "known_km": 0.0,
    "not_known_segments": 0,
    "not_known_km": 0.0,
    "known_pct_km": 0.0
  },
  "india_roads_jsonl_scope": "major_and_kerala_with_per_state_jsonl",
  "state_files": {
    "IN-KL": "states/IN-KL.geojson"
  },
  "by_road_type": {
    "NH": { "segments": 0, "total_km": 0.0, "known_km": 0.0, "not_known_km": 0.0 }
  },
  "by_rule_basis": {
    "morth_national_default": { "segments": 0, "total_km": 0.0 },
    "state_gazette": { "segments": 0, "total_km": 0.0 },
    "corridor_order": { "segments": 0, "total_km": 0.0 },
    "not_known": { "segments": 0, "total_km": 0.0 }
  },
  "by_speed_limit": {
    "90": { "segments": 0, "total_km": 0.0 },
    "not_known": { "segments": 0, "total_km": 0.0 }
  },
  "by_unknown_reason": {
    "lanes missing or unparseable": { "segments": 0, "total_km": 0.0 }
  },
  "by_state": {
    "IN-KL": {
      "state": "Kerala",
      "state_code": "IN-KL",
      "verified_rules": true,
      "geojson_file": "states/IN-KL.geojson",
      "segments": 0,
      "total_km": 0.0,
      "known_segments": 0,
      "known_km": 0.0,
      "not_known_segments": 0,
      "not_known_km": 0.0,
      "by_road_type": {}
    }
  }
}
```
