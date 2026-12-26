import {
  buildSchoolZoneCorridors,
  detectStateIso,
  resolveLiveRoad,
  type ExpresswaysFile,
  type LiveRoadInput,
  type LiveSchoolPoint,
  type NationalRules,
  type StatesRulesFile,
} from './resolver.ts';

const OVERPASS_MIRRORS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
];

export interface LiveViewportResult {
  roads: GeoJSON.FeatureCollection<GeoJSON.LineString>;
  schoolCorridors: GeoJSON.FeatureCollection<GeoJSON.LineString>;
  schoolPoints: GeoJSON.FeatureCollection<GeoJSON.Point>;
  roadCount: number;
  schoolCount: number;
  stateIso: string;
}

const viewportCache = new Map<string, LiveViewportResult>();

function tileKey(bounds: [number, number, number, number], includeSchools: boolean): string {
  const r = (n: number) => (Math.round(n * 20) / 20).toFixed(2);
  return `${r(bounds[0])},${r(bounds[1])},${r(bounds[2])},${r(bounds[3])}:${includeSchools ? 1 : 0}`;
}

async function postOverpass(query: string): Promise<{ elements?: OverpassElement[] }> {
  let lastErr: unknown = null;
  for (const url of OVERPASS_MIRRORS) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 14000);
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
        body: `data=${encodeURIComponent(query)}`,
        signal: controller.signal,
      });
      clearTimeout(timer);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return (await res.json()) as { elements?: OverpassElement[] };
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr ?? new Error('All Overpass mirrors failed');
}

interface OverpassElement {
  type: 'node' | 'way' | 'relation';
  id: number;
  lat?: number;
  lon?: number;
  center?: { lat: number; lon: number };
  geometry?: { lat: number; lon: number }[];
  tags?: Record<string, string>;
}

export async function fetchLiveViewport(
  south: number,
  west: number,
  north: number,
  east: number,
  includeSchools: boolean,
  national: NationalRules | null,
  statesFile: StatesRulesFile | null,
  expresswaysFile: ExpresswaysFile | null
): Promise<LiveViewportResult> {
  // Clamp bbox span to keep Overpass fast and polite
  const cLat = (south + north) / 2;
  const cLon = (west + east) / 2;
  const halfLat = Math.min(0.18, (north - south) / 2);
  const halfLon = Math.min(0.22, (east - west) / 2);
  const s = cLat - halfLat;
  const n = cLat + halfLat;
  const w = cLon - halfLon;
  const e = cLon + halfLon;

  const key = tileKey([s, w, n, e], includeSchools);
  const cached = viewportCache.get(key);
  if (cached) return cached;

  const stateIso = detectStateIso(cLat, cLon);
  const bbox = `${s.toFixed(4)},${w.toFixed(4)},${n.toFixed(4)},${e.toFixed(4)}`;

  const schoolQuery = includeSchools
    ? `nwr["amenity"~"^(school|kindergarten)$"](${bbox});wr["landuse"="education"](${bbox});node["entrance"~"^(main|yes)$"](${bbox});`
    : '';

  const query = `[out:json][timeout:14];(way["highway"~"^(motorway|trunk|primary|secondary|tertiary|unclassified|residential)$"](${bbox});${schoolQuery});out geom center 650;`;

  const data = await postOverpass(query);
  const elements = data.elements ?? [];

  const roadInputs: LiveRoadInput[] = [];
  const roadFeatures: GeoJSON.Feature<GeoJSON.LineString>[] = [];
  const schools: LiveSchoolPoint[] = [];
  const schoolPointFeatures: GeoJSON.Feature<GeoJSON.Point>[] = [];

  for (const el of elements) {
    const tags = el.tags ?? {};
    if (el.type === 'way' && tags.highway && Array.isArray(el.geometry) && el.geometry.length >= 2) {
      const coords: [number, number][] = el.geometry.map((p) => [p.lon, p.lat]);
      roadInputs.push({ id: `live-${el.id}`, tags, coords });

      const resolved = resolveLiveRoad(tags, stateIso, national, statesFile, expresswaysFile);
      roadFeatures.push({
        type: 'Feature',
        id: 1000000 + el.id,
        properties: {
          id: `live-${el.id}`,
          state_code: stateIso,
          state: statesFile?.states[stateIso]?.name ?? stateIso,
          ref: tags.ref ?? null,
          name: tags.name ?? null,
          highway: tags.highway,
          road_type: resolved.road_type,
          road_tier: resolved.road_tier,
          speed_status: resolved.speed_status,
          speed_limit_kmh: resolved.speed_limit_kmh,
          bike_status: resolved.bike_status,
          bike_limit_kmh: resolved.bike_limit_kmh,
          bike_reason: resolved.bike_reason,
          rule_basis: resolved.rule_basis,
          source_rule: resolved.source_rule,
          lanes: tags.lanes ? Number.parseInt(tags.lanes, 10) || null : null,
          divided: tags.oneway === 'yes' || tags.dual_carriageway === 'yes',
          school_zone: false,
        },
        geometry: { type: 'LineString', coordinates: coords },
      });
    } else if (
      tags.amenity === 'school' ||
      tags.amenity === 'kindergarten' ||
      tags.landuse === 'education'
    ) {
      const lat = el.lat ?? el.center?.lat;
      const lon = el.lon ?? el.center?.lon;
      if (typeof lat === 'number' && typeof lon === 'number') {
        const name = tags.name ?? tags['name:en'] ?? 'School Zone';
        schools.push({ name, coord: [lon, lat] });
        schoolPointFeatures.push({
          type: 'Feature',
          id: 2000000 + el.id,
          properties: {
            name,
            state_code: stateIso,
            source: 'OSM Live (z9+)',
            school_zone_limit_kmh: 25,
            school_zone_note: 'CMVR 2017 Reg. 16(5) 25 km/h & Reg. 14(5)(h) no overtaking; IRC:SP:32 100m+100m ground-level corridor.',
            school_zone_status: 'verified',
          },
          geometry: { type: 'Point', coordinates: [lon, lat] },
        });
      }
    }
  }

  const schoolCorridors = includeSchools
    ? buildSchoolZoneCorridors(schools, roadInputs, 60, 100)
    : { type: 'FeatureCollection' as const, features: [] };

  const result: LiveViewportResult = {
    roads: { type: 'FeatureCollection', features: roadFeatures },
    schoolCorridors,
    schoolPoints: { type: 'FeatureCollection', features: schoolPointFeatures },
    roadCount: roadFeatures.length,
    schoolCount: schools.length,
    stateIso,
  };

  viewportCache.set(key, result);
  if (viewportCache.size > 24) {
    const oldest = viewportCache.keys().next().value;
    if (oldest) viewportCache.delete(oldest);
  }
  return result;
}
