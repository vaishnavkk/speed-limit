# India Road Speed-Limit Database & Atlas (`LMV / M1`)

An open, verifiable Indian road speed-limit database and interactive 2D road-atlas map for **LMV (M1)** passenger vehicles (cars, SUVs, jeeps, and taxis up to 8 passenger seats), paired with an offline-first Android companion app.

> **Never-Guess Accuracy Policy:** Speed limits are resolved strictly from verified official MoRTH / State Transport Gazette / corridor notifications and confirmed physical road facts (lanes, median/divider, urban boundary). Whenever required legal rules or road attributes are missing or conflicting, `speed_status` is explicitly marked `"not_known"` (`speed_limit_kmh: null`) with a machine- and human-readable `reason`—never guessed.

![India Speed-Limit Map Demo](docs/map_demo.gif)

---

## Components

1. **Open Speed-Limit Database (`database/`)** — Raw, developer-ready GeoJSON, JSONL, summary JSON, and verified statutory rule files for all 36 Indian States & Union Territories ([`database/SCHEMA.md`](database/SCHEMA.md), [`database/rules/SOURCES.md`](database/rules/SOURCES.md)).
2. **Classic Interactive Speed-Limit Map (`web/`)** — Pure 2D OpenStreetMap road-atlas webapp built with MapLibre GL + TypeScript + Vite, featuring zoom-tiered highway decluttering, classic circular speed shields, muted dashed `"Not known"` segments, road inspector, filters, and an in-app **Database & Rules** explorer.
3. **Android Companion App (`core/` & `app/`)** — Kotlin/Gradle multi-module Android HUD & speed-limit lookup engine (`:core` JVM rule/spatial engine + `:app` Jetpack Compose companion app).

---

## How to Use the Map

1. **National Overview (`z4–z7.9`)** — Opens on a clean 2D road atlas of India showing Expressways and major National Highways with collision-free speed shields.
2. **Regional & Corridor View (`z8–z10.9`)** — Use **State / Region** quick-jump (or zoom in) to reveal State Highways (SH) alongside Expressways and NH corridors without clutter.
3. **Local Detail (`z11+`)** — Zooming to street/corridor level displays all loaded road segments, including **solid color-coded roads with speed shields** (`Known`) and **muted grey dashed lines with `?` badges** (`Not known`).
4. **Search & Filter** — Search any road ref or name (e.g. `NH 66`, `SH 1`, `Expressway`) or filter by **Speed Limit Status** (`All` / `Known` / `Not known`) and **Road Class** (`Expressway`, `NH`, `SH`, `MDR / Other`).
5. **Road Inspector** — Click any road segment to inspect its legal `LMV_M1` speed limit (or why it is `"Not known"`), `road_class`, lane count, carriageway divider status, urban/rural boundary flag, OSM tags, `rule_basis`, and official `source_rule`.
6. **Database & Rules Dialog** — Click **Database & Rules** in the header to browse live coverage totals, the 36-jurisdiction **State Rules Index**, and raw schema/data links. Switch between **Atlas Road** and **Minimal Light** styles at any time.

---

## Open Database Layout & Coverage Stats

You can consume `database/` directly in GIS tools, Python/Node pipelines, routing engines, or navigation apps without running the web UI.

```text
database/
├── SCHEMA.md                        # Field definitions, geometry format & resolution rules
├── rules/
│   ├── index.json                   # Unified index of MoRTH baseline + all 36 States/UTs
│   ├── india_morth.json             # MoRTH S.O. 1522(E) & G.S.R. 290(E) national baseline
│   ├── SOURCES.md                   # Official gazette & government source citations
│   └── states/<slug>.json           # 36 per-State / UT rule files (LMV_M1)
└── roads/
    ├── india_major_roads.geojson    # 29,847 features (22.44 MB) — India-wide Expressways & NH
    ├── kerala_roads.geojson         # 7,084 features (8.94 MB) — Full Kerala NH/SH + urban splits
    ├── india_roads.jsonl            # 35,991 segments (27.70 MB) — Combined [lat, lon] JSONL
    └── india_roads_summary.json     # Aggregate coverage & breakdown metrics
```

### Road Coverage Summary (`database/roads/india_roads_summary.json`)

| Metric | Segments | Length (km) | Share (by km) |
|---|---:|---:|---:|
| **Total Mapped Network** | **35,991** | **196,173.70** | **100.00%** |
| **Known Speed Limit (`known`)** | 7,232 | 37,198.51 | 18.96% |
| **Not Known (`not_known`)** | 28,759 | 158,975.18 | 81.04% |

#### Breakdown by Road Type

| Road Type | Segments | Total (km) | Known (km) | Not Known (km) |
|---|---:|---:|---:|---:|
| `EXPRESSWAY` | 2,733 | 14,979.61 | 11,604.05 | 3,375.56 |
| `NH` | 28,264 | 173,668.83 | 23,188.49 | 150,480.35 |
| `SH` | 3,468 | 4,065.58 | 2,405.97 | 1,659.61 |
| `UNKNOWN` | 1,526 | 3,459.67 | 0.00 | 3,459.67 |

#### Breakdown by Legal `rule_basis`

| Rule Basis | Segments | Length (km) |
|---|---:|---:|
| `morth_national_default` | 4,405 | 30,442.18 |
| `state_gazette` | 1,812 | 2,596.53 |
| `corridor_order` | 1,015 | 4,159.80 |
| `not_known` | 28,759 | 158,975.18 |

### Official Rules Index (`database/rules/index.json`)

- **National Baseline (`india_morth.json`):** MoRTH Notification **S.O. 1522(E)** (2018-04-06) — `EXPRESSWAY`: **120 km/h**, `NH_4_PLUS_LANE` / `SH_4_LANE`: **100 km/h**, `NH_OTHER` / `SH_OTHER` / `MDR` / `OTHER` / `URBAN`: **70 km/h**.
- **36 States & Union Territories:**
  - **6 Verified** state/UT-wide or stretch-specific gazette orders (`Assam`, `Chandigarh`, `Delhi`, `Kerala`, `Odisha`, `Sikkim`).
  - **7 Partially Verified** (specific expressways or municipal corridors only; state-wide order unconfirmed: `Haryana`, `Karnataka`, `Maharashtra`, `Tamil Nadu`, `Telangana`, `Uttar Pradesh`, `West Bengal`).
  - **23 `not_known`** (no primary state-wide M1 notification verified; `morthDefaultApplies: true` where applicable).

---

## Quickstart

### 1. Run the Interactive Web Map Locally

Requires **Node.js** (tested on v24.22.1 / npm 11.19.1):

```bash
cd web
npm install
npm run dev
```

To create a production build and preview it locally:

```bash
cd web
npm run build
npm run preview
```

> `npm run dev` and `npm run build` automatically run `node scripts/sync-data.mjs` to copy `database/` artifacts into `web/public/data/` (gitignored).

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
