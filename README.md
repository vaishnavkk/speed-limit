# India Road Speed-Limit Database & Atlas (`LMV / M1`)

An open, verifiable All-India road speed-limit database and interactive 2D road-atlas map for **LMV (M1)** passenger vehicles (cars, SUVs, jeeps, and taxis up to 8 passenger seats), paired with an offline-first Android companion app.

> **Never-Guess Accuracy Policy:** Speed limits are resolved strictly from verified official MoRTH / State Transport Gazette / corridor notifications and confirmed physical road facts (lanes, median/divider, urban boundary). Whenever required legal rules or road attributes are missing or conflicting, `speed_status` is explicitly marked `"not_known"` (`speed_limit_kmh: null`) with a machine- and human-readable `reason`—never guessed.

![India Speed-Limit Map Demo](docs/map_demo.gif)

---

## Components

1. **Open Speed-Limit Database (`database/`)** — Raw, developer-ready GeoJSON, JSONL, summary JSON, and verified statutory rule files for all 36 Indian States & Union Territories ([`database/SCHEMA.md`](database/SCHEMA.md), [`database/rules/SOURCES.md`](database/rules/SOURCES.md)).
2. **Classic Interactive 2D Speed-Limit Map (`web/`)** — Pure flat 2D OpenStreetMap road-atlas webapp built with MapLibre GL + TypeScript + Vite, featuring zoomed-out national overview (`india_major_roads.geojson`), lazy-loaded per-state detail (`data/states/<ISO>.geojson`) across all 36 States/UTs, classic circular speed shields, muted dashed `"Not known"` segments, Road Inspector with audited `.gov.in`/Gazette citations, and an in-app **Database & Rules** modal.
3. **Android Companion App (`core/` & `app/`)** — Kotlin/Gradle multi-module Android HUD & speed-limit lookup engine (`:core` JVM rule/spatial engine + `:app` Jetpack Compose companion app).

---

## How to Use the Map

1. **National Overview (`z4–z7.9`)** — Opens on a strictly flat 2D road atlas of India showing Expressways and National Highways (`india_major_roads.geojson`) with collision-free speed shields.
2. **Regional & Corridor View (`z8–z10.9`)** — Jump to any of the **36 States & Union Territories** via **State / Union Territory (36)**, search a road, or zoom in (`z8+`) to lazy-load that jurisdiction's full `states/<ISO>.geojson` (Expressways, NH, State Highways, and `OTHER` UT roads such as Lakshadweep).
3. **Local Detail (`z11+`)** — Zooming to corridor/local level reveals all road segments, including **solid color-coded roads with speed shields** (`Known`) and **muted grey dashed lines with `?` badges** (`Not known`).
4. **Search & Filter** — Search any State/UT or road ref/name (e.g. `NH 66`, `Samruddhi`, `Kerala SH 1`, `Kavaratti`) or filter by **Speed Limit Status** (`All` / `Known` / `Not known`) and **Road Class** (`Expressway`, `NH`, `SH`, `Other / UT Roads`).
5. **Road Inspector** — Click any road segment to inspect its legal `LMV_M1` speed limit (or why it is `"Not known"`), `road_class`, lane count, carriageway divider status, urban/rural boundary flag, OSM tags, `rule_basis`, and clickable `.gov.in` / `.nic.in` / Gazette citations.
6. **Database & Rules Dialog** — Click **Database & Rules** in the header to browse live all-India coverage totals, the 36-jurisdiction **State Rules Index**, and raw schema/data links. Switch between **Atlas Road** and **Minimal Light** 2D styles at any time.

---

## Open Database Layout & Coverage Stats

You can consume `database/` directly in GIS tools, Python/Node pipelines, routing engines, or navigation apps without running the web UI.

```text
database/
├── SCHEMA.md                        # Field definitions, geometry format & resolution rules
├── rules/
│   ├── index.json                   # Unified index of MoRTH baseline + all 36 States/UTs
│   ├── india_morth.json             # MoRTH S.O. 1522(E) & G.S.R. 290(E) national baseline
│   ├── SOURCES.md                   # Audited .gov.in / .nic.in / Gazette citations
│   └── states/<slug>.json           # 36 per-State / UT rule files (LMV_M1)
└── roads/
    ├── india_major_roads.geojson    # 28,330 features (22.27 MB) — India-wide Expressways & NH
    ├── kerala_roads.geojson         # 7,097 features (8.71 MB) — Full Kerala NH/SH + urban splits
    ├── states/<ISO>.geojson         # 36 per-State/UT GeoJSONs (IN-AN through IN-WB)
    ├── states/<ISO>.jsonl           # 36 per-State/UT complete [lat, lon] JSONL files
    ├── india_roads.jsonl            # 34,487 segments (27.46 MB) — Expressways + NH + Kerala JSONL
    └── india_roads_summary.json     # Aggregate coverage & breakdown metrics across 36 States/UTs
```

### Road Coverage Summary (`database/roads/india_roads_summary.json`)

| Metric | Segments | Length (km) | Share (by km) |
|---|---:|---:|---:|
| **Total Mapped Network** | **50,740** | **324,012.59** | **100.00%** |
| **Known Speed Limit (`known`)** | 9,958 | 50,777.63 | 15.67% |
| **Not Known (`not_known`)** | 40,782 | 273,234.96 | 84.33% |

#### Breakdown by Road Type

| Road Type | Segments | Total (km) | Known (km) | Not Known (km) |
|---|---:|---:|---:|---:|
| `EXPRESSWAY` | 2,669 | 14,979.61 | 11,533.97 | 3,445.65 |
| `NH` | 28,159 | 173,668.83 | 22,358.50 | 151,310.34 |
| `SH` | 17,803 | 131,709.05 | 16,816.22 | 114,892.83 |
| `OTHER` | 70 | 68.95 | 68.95 | 0.00 |
| `UNKNOWN` | 2,039 | 3,586.14 | 0.00 | 3,586.14 |

#### Breakdown by Legal `rule_basis`

| Rule Basis | Segments | Length (km) |
|---|---:|---:|
| `morth_national_default` | 5,566 | 42,861.82 |
| `corridor_order` | 1,854 | 4,309.93 |
| `state_gazette` | 2,538 | 3,605.88 |
| `not_known` | 40,782 | 273,234.96 |

### Official Rules Index (`database/rules/index.json`)

- **National Baseline (`india_morth.json`):** MoRTH Notification **S.O. 1522(E)** (2018-04-06) — `EXPRESSWAY`: **120 km/h**, `NH_4_PLUS_LANE` / `SH_4_LANE`: **100 km/h**, `NH_OTHER` / `SH_OTHER` / `MDR` / `OTHER` / `URBAN`: **70 km/h**.
- **36 States & Union Territories:**
  - **7 Verified** state/UT-wide or stretch-specific gazette orders (`Chandigarh`, `Delhi`, `Jharkhand`, `Kerala`, `Maharashtra`, `Odisha`, `Sikkim`).
  - **9 Partially Verified (`partial_verified`)** (verified specific expressways or municipal/highway corridors only; state-wide order unconfirmed: `Dadra and Nagar Haveli and Daman and Diu`, `Goa`, `Haryana`, `Karnataka`, `Ladakh`, `Nagaland`, `Telangana`, `Uttar Pradesh`, `West Bengal`).
  - **20 `not_known`** (no primary state-wide M1 notification verified; `morthDefaultApplies: true` where applicable).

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
