# India Road Speed-Limit Database & Atlas (`Car M1` & `Bike 2W`)

An open, verifiable All-India road speed-limit database and interactive flat 2D road-atlas map for **Car / LMV (M1)** passenger vehicles (cars, SUVs, jeeps, and taxis up to 8 passenger seats) and **Bike / Two-Wheeler (2W)** motorcycles & scooters, with **School Zone** caution overlays and an offline-first Android companion app.

> **Never-Guess Accuracy Policy:** Speed limits are resolved strictly from verified official MoRTH / State Transport Gazette / corridor notifications and confirmed physical road facts (lanes, median/divider, urban boundary). Whenever required legal rules or road attributes are missing or conflicting, `speed_status` is explicitly marked `"not_known"` (`speed_limit_kmh: null`) with a machine- and human-readable `reason`—never guessed.

![India Speed-Limit Map Demo](docs/map_demo.gif)

---

## Components

1. **Open Speed-Limit Database (`database/`)** — Raw, developer-ready GeoJSON, JSONL, summary JSON, school-zone overlay, and verified statutory rule files for all 36 Indian States & Union Territories ([`database/SCHEMA.md`](database/SCHEMA.md), [`database/rules/SOURCES.md`](database/rules/SOURCES.md)).
2. **Classic Interactive 2D Speed-Limit Map (`web/`)** — Pure flat 2D OpenStreetMap road-atlas webapp (`pitch: 0`) built with MapLibre GL + TypeScript + Vite, featuring:
   - Live **Car (M1) | Bike (2W)** toggle updating road colors, speed shields, legend, status filter (**Prohibited** option in Bike mode), hover card, and Road Inspector in real time.
   - Zoomed-out national overview (`india_major_roads.geojson`), lazy-loaded per-state detail (`data/states/<ISO>.geojson`) across all 36 States/UTs, State Highway limits (`z6+`), and Small / Other / MDR roads (`z9+`).
   - **School Zones** caution toggle (`z9+`) with amber road highlights, diamond markers (`school_zones.geojson`), and statutory limit banner (or *"Follow posted signs"* where state law specifies `null`).
   - Road Inspector with audited `.gov.in` / `.nic.in` / Gazette citations and an in-app **Database & Rules** modal covering Car (M1), Bike (2W), and School Zone counts.
3. **Android Companion App (`core/` & `app/`)** — Kotlin/Gradle multi-module Android HUD & speed-limit lookup engine (`:core` JVM rule/spatial engine + `:app` Jetpack Compose companion app).

---

## How to Use the Map

1. **National Overview (`z4–z5.9`)** — Opens on a strictly flat 2D **Atlas Road** map of India (`pitch: 0`) showing Expressways and National Highways (`india_major_roads.geojson`) with collision-free circular speed shields.
2. **State Highways (`z6–z7.9`)** — Zooming past `z6` reveals State Highways (`SH`) and their verified limits.
3. **Regional, Small Roads & School Zones (`z8–z10.9`)** — Jump to any of the **36 States & Union Territories** via **State / Union Territory (36)**, search a road, or zoom in to lazy-load that jurisdiction's full `states/<ISO>.geojson`. At `z9+`, Small / Other / MDR roads and **School Zones** caution markers render cleanly.
4. **Local Detail (`z11+`)** — Reveals all road segments, including **solid color-coded roads with speed shields** (`Known`), **crimson prohibited corridors with `NO` shields** (`Prohibited` for Bike / 2W), and **muted grey dashed lines with `?` badges** (`Not known`).
5. **Car (M1) / Bike (2W) Toggle** — Switch vehicle classes in the header at any time to compare statutory speeds and expressway two-wheeler prohibitions live (e.g. MH Samruddhi Mahamarg & Atal Setu show `Prohibited` in Bike mode; Kerala 2W shows `60 km/h` / `50 km/h` urban).
6. **Search & Filter** — Search any State/UT or road ref/name (e.g. `NH 66`, `Samruddhi`, `Kerala SH 1`, `Kavaratti`) or filter by **Speed Limit Status** (`All` / `Known` / `Not known` / `Prohibited` in Bike mode), **Road Class** (`Expressway`, `NH`, `SH`, `Small / Other / MDR`), and **School Zones (z9+)**.
7. **Road Inspector** — Click any road segment or school-zone marker to inspect Car (M1) and Bike (2W) speed limits, prohibited status, `road_class`, lane count, divider status, urban/rural boundary flag, school-zone warning banner, `rule_basis`, and clickable `.gov.in` / `.nic.in` / Gazette citations.
8. **Database & Rules Dialog** — Click **Database & Rules** in the header to browse live all-India Car (M1), Bike (2W), and School Zone coverage totals, the 36-jurisdiction **State Rules Index**, and raw schema/data links.

---

## Open Database Layout & Coverage Stats

You can consume `database/` directly in GIS tools, Python/Node pipelines, routing engines, or navigation apps without running the web UI.

```text
database/
├── SCHEMA.md                        # Field definitions, geometry format & resolution rules
├── rules/
│   ├── index.json                   # Unified index of MoRTH baseline + all 36 States/UTs (M1, 2W, School Zones)
│   ├── india_morth.json             # MoRTH S.O. 1522(E) & G.S.R. 290(E) national baseline
│   ├── SOURCES.md                   # Audited .gov.in / .nic.in / Gazette citations
│   └── states/<slug>.json           # 36 per-State / UT rule files (LMV_M1, 2W & schoolZoneLimitKmh)
└── roads/
    ├── india_major_roads.geojson    # 33,656 features (34.00 MB) — India-wide Expressways, NH & SH overview
    ├── kerala_roads.geojson         # 7,097 features (10.14 MB) — Full Kerala NH/SH + urban splits
    ├── school_zones.geojson         # 2,072 features (0.86 MB) — Explicit school-zone tags + urban school points
    ├── states/<ISO>.geojson         # 36 per-State/UT GeoJSONs (IN-AN through IN-WB)
    ├── states/<ISO>.jsonl           # 36 per-State/UT complete [lat, lon] JSONL files
    ├── india_roads.jsonl            # 34,530 segments (34.84 MB) — Expressways + NH + Kerala JSONL
    └── india_roads_summary.json     # Aggregate coverage & breakdown metrics across 36 States/UTs
```

### Road Coverage Summary (`database/roads/india_roads_summary.json`)

| Metric | Segments | Length (km) | Share (by km) |
|---|---:|---:|---:|
| **Total Mapped Network** | **50,842** | **324,012.58** | **100.00%** |
| **Car (M1) Known (`known`)** | 31,034 | 258,795.71 | 79.87% |
| **Car (M1) Not Known (`not_known`)** | 19,808 | 65,216.88 | 20.13% |
| **Bike (2W) Known** | 28,321 | 214,137.00 | 66.09% |
| **Bike (2W) Prohibited** | 442 | 1,855.85 | 0.57% |
| **Bike (2W) Not Known** | 22,079 | 108,019.73 | 33.34% |

#### School Zones Summary

| Metric | Count | Length (km) |
|---|---:|---:|
| **School Zone Features (`school_zones.geojson`)** | **2,072** | — |
| **Tagged Road Segments** | 276 | 511.21 |
| **Segments with Verified Numeric School-Zone Limit** | 72 | 164.75 |

Coverage strategy: `all_india_explicit_tags_plus_representative_urban_schools` (38 explicit all-India school-zone tags plus representative urban school points across 11 cities/states including `IN-KL`, `IN-CH`, `IN-JH`, `IN-SK`, `IN-MH`, `IN-DL`, `IN-KA`, `IN-TN`, `IN-UP`, `IN-TS`, and `IN-OD`).

#### Breakdown by Road Type

| Road Type | Segments | Total (km) | Known (km) | Not Known (km) |
|---|---:|---:|---:|---:|
| `EXPRESSWAY` | 2,673 | 14,979.61 | 11,533.97 | 3,445.65 |
| `NH` | 28,198 | 173,668.83 | 134,292.92 | 39,375.91 |
| `SH` | 17,867 | 131,709.05 | 112,899.87 | 18,809.18 |
| `OTHER` | 70 | 68.95 | 68.95 | 0.00 |
| `UNKNOWN` | 2,034 | 3,586.14 | 0.00 | 3,586.14 |

#### Breakdown by Road Tier

| Road Tier | Segments | Total (km) | Known (km) | Not Known (km) |
|---|---:|---:|---:|---:|
| `expressway` | 2,673 | 14,979.61 | 11,533.97 | 3,445.65 |
| `nh` | 28,198 | 173,668.83 | 134,292.92 | 39,375.91 |
| `sh` | 17,867 | 131,709.05 | 112,899.87 | 18,809.18 |
| `small` | 2,104 | 3,655.09 | 68.95 | 3,586.14 |

#### Breakdown by Legal `rule_basis` (Car M1 & Bike 2W)

| Car (M1) Rule Basis | Segments | Length (km) | | Bike (2W) Rule Basis | Segments | Length (km) |
|---|---:|---:|---|---|---:|---:|
| `morth_national_default` | 23,303 | 211,012.88 | | `morth_default` | 21,283 | 196,045.45 |
| `state_gazette` | 5,911 | 43,472.90 | | `state_gazette` | 5,416 | 17,470.93 |
| `corridor_order` | 1,820 | 4,309.93 | | `state_corridor` | 2,064 | 2,476.47 |
| `not_known` | 19,808 | 65,216.88 | | `not_known` | 22,079 | 108,019.73 |

### Official Rules Index (`database/rules/index.json`)

- **National Baseline (`india_morth.json`):** MoRTH Notification **S.O. 1522(E)** (2018-04-06)
  - **Car (M1):** `EXPRESSWAY`: **120 km/h**, `NH_4_PLUS_LANE` / `SH_4_LANE`: **100 km/h**, `NH_OTHER` / `SH_OTHER` / `MDR` / `OTHER` / `URBAN`: **70 km/h**.
  - **Bike (2W):** `EXPRESSWAY`: **80 km/h**, `NH_4_PLUS_LANE` / `SH_4_LANE`: **80 km/h**, `NH_OTHER` / `SH_OTHER` / `MDR` / `OTHER` / `URBAN`: **60 km/h**.
  - **School Zone:** `null` (no national statutory limit in S.O. 1522(E); state/local orders and posted signs under Section 116 MV Act govern).
- **36 States & Union Territories:**
  - **Car (M1):** **7 Verified** (`Chandigarh`, `Delhi`, `Jharkhand`, `Kerala`, `Maharashtra`, `Odisha`, `Sikkim`), **9 `partial_verified`** (`Dadra and Nagar Haveli and Daman and Diu`, `Goa`, `Haryana`, `Karnataka`, `Ladakh`, `Nagaland`, `Telangana`, `Uttar Pradesh`, `West Bengal`), **20 `not_known`**.
  - **Bike (2W):** **5 Verified** (`Delhi`, `Jharkhand`, `Kerala`, `Odisha`, `Sikkim`), **5 `partial_verified`** (`Chandigarh`, `Karnataka`, `Ladakh`, `Maharashtra`, `Telangana`), **26 `not_known`**.
  - **School Zones (numeric statutory limit):** **4 States/UTs** — `Kerala` (**30 km/h**), `Chandigarh` (**25 km/h**), `Jharkhand` (**25 km/h**), `Sikkim` (**15 km/h**). All other 32 jurisdictions are `null` (*Follow posted signs*).

---

## Quickstart

### 1. Run the Interactive Web Map Locally

Requires **Node.js**:

```bash
cd web
npm install
npm run dev
```

To sync database artifacts, type-check, build, and preview locally:

```bash
cd web
npm run sync-data
npm test
npm run build
npm run preview
```

> `npm run dev`, `npm run build`, and `npm run sync-data` run `node scripts/sync-data.mjs` to populate `web/public/data/` (including `web/public/data/states/*.geojson`, which stays gitignored).

### 2. Rebuild the Open Speed-Limit Database

Requires **Python 3.12+** with `requests` and `shapely`:

```bash
# Rebuild from cached OSM raw files in data/raw/
python tools/build_database.py

# Or fetch any missing Overpass OSM / urban boundary datasets first
python tools/build_database.py --fetch
```

### 3. Run Tests

```bash
# Python database & classification unit tests
python -m unittest discover -s tools -v

# Kotlin core engine unit tests
./gradlew :core:test

# Web TypeScript unit tests
cd web && npm test
```
