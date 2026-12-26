import type {
  BikeTotals,
  DatabaseSummary,
  RoadFeature,
  RoadFeatureCollection,
  RoadProperties,
  RoadType,
  RulesIndex,
  SchoolZoneFeature,
  SchoolZoneFeatureCollection,
  SchoolZoneTotals,
  StateRuleEntry,
  StateSummaryRow,
} from '../types/atlas.ts';
import { findStateCodeByName } from '../map/states.ts';
import { isFiniteNumber, toRoadProperties } from '../utils/format.ts';

export interface SearchEntry {
  label: string;
  searchText: string;
  center: [number, number];
  zoom: number;
  state: string;
  stateCode: string | null;
  roadType: RoadType;
  featureId: string;
}

export interface LoadedAtlasData {
  indiaMajor: RoadFeatureCollection;
  schoolZones: SchoolZoneFeatureCollection;
  rulesIndex: RulesIndex | null;
  summary: DatabaseSummary | null;
  uniqueLimits: number[];
  searchEntries: SearchEntry[];
  loadedSources: string[];
}

export interface StateDetailLoadResult {
  stateCode: string;
  collection: RoadFeatureCollection;
  uniqueLimits: number[];
  searchEntries: SearchEntry[];
}

const DATA_CACHE_BUST = '20261226c';

export async function detectPmTilesUrl(): Promise<string | null> {
  const candidates = [
    './data/india_speed_limits.pmtiles',
    './database/roads/india_speed_limits.pmtiles',
  ];
  for (const url of candidates) {
    try {
      const res = await fetch(url, { method: 'HEAD' });
      if (res.ok) return `pmtiles://${new URL(url, window.location.href).href}`;
    } catch {
      // Fall back silently to GeoJSON assets
    }
  }
  return null;
}

export function getStateGeoJsonUrl(stateCode: string): string {
  return `./data/states/${stateCode.trim().toUpperCase()}.geojson?v=${DATA_CACHE_BUST}`;
}

function computeLineMidpoint(geometry: GeoJSON.LineString | GeoJSON.MultiLineString): [number, number] {
  if (geometry.type === 'LineString' && geometry.coordinates.length > 0) {
    const mid = geometry.coordinates[Math.floor(geometry.coordinates.length / 2)];
    return [mid[0], mid[1]];
  }
  if (geometry.type === 'MultiLineString' && geometry.coordinates.length > 0) {
    const firstLine = geometry.coordinates[Math.floor(geometry.coordinates.length / 2)];
    if (firstLine.length > 0) {
      const mid = firstLine[Math.floor(firstLine.length / 2)];
      return [mid[0], mid[1]];
    }
  }
  return [79.0, 21.8];
}

export function normalizeCollection(
  rawGeojson: unknown,
  prefix: string,
  excludeWayIds?: Set<string>
): RoadFeatureCollection {
  if (!rawGeojson || typeof rawGeojson !== 'object') {
    return { type: 'FeatureCollection', features: [] };
  }
  const obj = rawGeojson as { features?: unknown[] };
  if (!Array.isArray(obj.features)) {
    return { type: 'FeatureCollection', features: [] };
  }

  const features: RoadFeature[] = [];
  for (let i = 0; i < obj.features.length; i++) {
    const feat = obj.features[i] as {
      id?: string | number;
      geometry?: GeoJSON.Geometry | null;
      properties?: Record<string, unknown>;
    };
    if (
      !feat ||
      !feat.geometry ||
      (feat.geometry.type !== 'LineString' && feat.geometry.type !== 'MultiLineString')
    ) {
      continue;
    }

    const props: RoadProperties = toRoadProperties(feat.properties ?? {}, `${prefix}-${i}`);
    if (excludeWayIds && props.osm_way_id !== null && excludeWayIds.has(String(props.osm_way_id))) {
      continue;
    }

    features.push({
      type: 'Feature',
      id: i + 1,
      geometry: feat.geometry,
      properties: props,
    });
  }

  return { type: 'FeatureCollection', features };
}

async function fetchJsonSafe(url: string): Promise<unknown | null> {
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    return await res.json();
  } catch (err) {
    console.warn(`[atlas] Failed to load ${url}:`, err);
    return null;
  }
}

export function normalizeRulesIndex(raw: unknown): RulesIndex | null {
  if (!raw || typeof raw !== 'object') return null;
  const data = raw as Record<string, unknown>;

  const rawList = Array.isArray(data.jurisdictions)
    ? data.jurisdictions
    : Array.isArray(data.states)
      ? data.states
      : null;

  if (rawList) {
    const states = rawList.map((item) => {
      const entry = item as StateRuleEntry;
      const stateName = entry.jurisdiction ?? entry.state ?? 'Unknown';
      return {
        ...entry,
        state: stateName,
        state_code: entry.state_code ?? findStateCodeByName(stateName) ?? undefined,
      };
    });
    return {
      schemaVersion: typeof data.schemaVersion === 'string' ? data.schemaVersion : undefined,
      vehicleClass: typeof data.vehicleClass === 'string' ? data.vehicleClass : 'LMV_M1',
      vehicleClassDefinition:
        typeof data.vehicleClassDefinition === 'string' ? data.vehicleClassDefinition : undefined,
      nationalBaseline: data.nationalBaseline as StateRuleEntry | undefined,
      summary: data.summary as RulesIndex['summary'],
      states,
    };
  }

  if (data.states && typeof data.states === 'object') {
    const entries = Object.entries(data.states as Record<string, StateRuleEntry>).map(
      ([slug, entry]) => {
        const stateName = entry.jurisdiction ?? entry.state ?? slug;
        return {
          ...entry,
          slug: entry.slug ?? slug,
          state: stateName,
          state_code: entry.state_code ?? findStateCodeByName(stateName) ?? undefined,
        };
      }
    );
    return {
      vehicleClass: typeof data.vehicleClass === 'string' ? data.vehicleClass : 'LMV_M1',
      nationalBaseline: data.nationalBaseline as StateRuleEntry | undefined,
      states: entries,
    };
  }

  return null;
}

export function normalizeSummary(raw: unknown): DatabaseSummary | null {
  if (!raw || typeof raw !== 'object') return null;
  const data = raw as Record<string, unknown>;

  const totalsObj = (data.totals ?? data) as Record<string, unknown>;
  const rawByState = data.by_state;
  let byState: StateSummaryRow[] = [];

  if (Array.isArray(rawByState)) {
    byState = rawByState as StateSummaryRow[];
  } else if (rawByState && typeof rawByState === 'object') {
    byState = Object.entries(rawByState as Record<string, StateSummaryRow>).map(([code, row]) => ({
      ...row,
      state_code: row.state_code ?? code,
      state: row.state ?? code,
    }));
  }
  byState.sort((a, b) => (b.total_km ?? 0) - (a.total_km ?? 0));

  return {
    generated_at: typeof data.generated_at === 'string' ? data.generated_at : undefined,
    vehicle_class: typeof data.vehicle_class === 'string' ? data.vehicle_class : 'LMV_M1',
    state_files:
      data.state_files && typeof data.state_files === 'object'
        ? (data.state_files as Record<string, string>)
        : undefined,
    totals: {
      segments: Number(totalsObj.segments ?? totalsObj.total_segments ?? 0),
      total_km: Number(totalsObj.total_km ?? 0),
      known_segments: Number(totalsObj.known_segments ?? 0),
      known_km: Number(totalsObj.known_km ?? 0),
      not_known_segments: Number(totalsObj.not_known_segments ?? 0),
      not_known_km: Number(totalsObj.not_known_km ?? 0),
      known_pct_km:
        typeof totalsObj.known_pct_km === 'number' ? totalsObj.known_pct_km : undefined,
    },
    bike_totals:
      data.bike_totals && typeof data.bike_totals === 'object'
        ? (data.bike_totals as BikeTotals)
        : undefined,
    school_zone_totals:
      data.school_zone_totals && typeof data.school_zone_totals === 'object'
        ? (data.school_zone_totals as SchoolZoneTotals)
        : undefined,
    by_state: byState,
    by_road_type: data.by_road_type as DatabaseSummary['by_road_type'],
    by_rule_basis: data.by_rule_basis as DatabaseSummary['by_rule_basis'],
    by_speed_limit: data.by_speed_limit as DatabaseSummary['by_speed_limit'],
    by_unknown_reason: data.by_unknown_reason as DatabaseSummary['by_unknown_reason'],
  };
}

function buildFallbackSummary(indiaMajor: RoadFeatureCollection): DatabaseSummary {
  const byStateMap = new Map<string, StateSummaryRow>();

  let totalKm = 0;
  let knownSegments = 0;
  let knownKm = 0;
  let notKnownSegments = 0;
  let notKnownKm = 0;

  for (const feat of indiaMajor.features) {
    const p = feat.properties;
    const km = p.length_km ?? 0;
    totalKm += km;
    const isKnown = p.speed_status === 'known';
    if (isKnown) {
      knownSegments += 1;
      knownKm += km;
    } else {
      notKnownSegments += 1;
      notKnownKm += km;
    }

    const row = byStateMap.get(p.state) ?? {
      state: p.state,
      state_code: p.state_code ?? undefined,
      segments: 0,
      total_km: 0,
      known_segments: 0,
      known_km: 0,
      not_known_segments: 0,
      not_known_km: 0,
    };
    row.segments += 1;
    row.total_km += km;
    if (isKnown) {
      row.known_segments += 1;
      row.known_km += km;
    } else {
      row.not_known_segments += 1;
      row.not_known_km += km;
    }
    byStateMap.set(p.state, row);
  }

  const by_state = Array.from(byStateMap.values()).sort((a, b) => b.total_km - a.total_km);

  return {
    totals: {
      segments: indiaMajor.features.length,
      total_km: Number(totalKm.toFixed(2)),
      known_segments: knownSegments,
      known_km: Number(knownKm.toFixed(2)),
      not_known_segments: notKnownSegments,
      not_known_km: Number(notKnownKm.toFixed(2)),
    },
    by_state,
  };
}

export function normalizeSchoolZones(rawGeojson: unknown): SchoolZoneFeatureCollection {
  if (!rawGeojson || typeof rawGeojson !== 'object') {
    return { type: 'FeatureCollection', features: [] };
  }
  const obj = rawGeojson as { features?: unknown[] };
  if (!Array.isArray(obj.features)) {
    return { type: 'FeatureCollection', features: [] };
  }

  const features: SchoolZoneFeature[] = [];
  for (let i = 0; i < obj.features.length; i++) {
    const feat = obj.features[i] as {
      id?: string | number;
      geometry?: GeoJSON.Geometry | null;
      properties?: Record<string, unknown>;
    };
    if (
      !feat ||
      !feat.geometry ||
      (feat.geometry.type !== 'Point' &&
        feat.geometry.type !== 'LineString' &&
        feat.geometry.type !== 'MultiLineString')
    ) {
      continue;
    }
    const p = feat.properties ?? {};
    const rawLim = p.school_zone_limit_kmh;
    const parsedLim = isFiniteNumber(rawLim) && rawLim > 0 ? Math.round(rawLim) : null;
    features.push({
      type: 'Feature',
      id: feat.id ?? i + 1,
      geometry: feat.geometry,
      properties: {
        name: p.name ? String(p.name) : null,
        state_code: p.state_code ? String(p.state_code) : null,
        source: p.source ? String(p.source) : null,
        school_zone_limit_kmh: parsedLim,
        school_zone_note: p.school_zone_note ? String(p.school_zone_note) : null,
        school_zone_status: p.school_zone_status ? String(p.school_zone_status) : null,
      },
    });
  }
  return { type: 'FeatureCollection', features };
}

export function extractUniqueLimits(features: RoadFeature[]): number[] {
  const limitSet = new Set<number>();
  for (const feat of features) {
    if (feat.properties.speed_limit_kmh !== null) {
      limitSet.add(feat.properties.speed_limit_kmh);
    }
    if (feat.properties.bike_limit_kmh !== null) {
      limitSet.add(feat.properties.bike_limit_kmh);
    }
  }
  return Array.from(limitSet).sort((a, b) => a - b);
}

export function normalizeSearchText(text: string): string {
  return text
    .toLowerCase()
    .replace(/[-–—/(),.]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function buildSearchEntries(
  features: RoadFeature[],
  seenKeys = new Set<string>(),
  maxNewEntries = 2500
): SearchEntry[] {
  const entries: SearchEntry[] = [];

  const pushEntries = (subset: RoadFeature[], limit: number) => {
    for (const feat of subset) {
      if (entries.length >= limit) break;
      const p = feat.properties;
      const title = [p.ref, p.name].filter(Boolean).join(' — ');
      if (!title) continue;
      const dedupKey = `${p.state}::${title.toLowerCase()}`;
      if (seenKeys.has(dedupKey)) continue;
      seenKeys.add(dedupKey);

      entries.push({
        label: `${title} (${p.state})`,
        searchText: normalizeSearchText(`${title} ${p.state} ${p.state_code ?? ''} ${p.road_type}`),
        center: computeLineMidpoint(feat.geometry),
        zoom: p.road_type === 'EXPRESSWAY' || p.road_type === 'NH' ? 10.5 : 12.0,
        state: p.state,
        stateCode: p.state_code ?? findStateCodeByName(p.state),
        roadType: p.road_type,
        featureId: p.id,
      });
    }
  };

  pushEntries(
    features.filter((f) => f.properties.speed_status === 'known'),
    Math.min(600, maxNewEntries)
  );
  pushEntries(features, maxNewEntries);

  return entries;
}

export function findSearchMatch(entries: SearchEntry[], rawQuery: string): SearchEntry | undefined {
  const exact = rawQuery.trim().toLowerCase();
  const normalized = normalizeSearchText(rawQuery);
  if (!normalized) return undefined;

  const exactMatch = entries.find((e) => e.label.toLowerCase() === exact);
  if (exactMatch) return exactMatch;

  const substringMatch = entries.find((e) => e.searchText.includes(normalized));
  if (substringMatch) return substringMatch;

  const tokens = normalized.split(' ').filter(Boolean);
  if (tokens.length > 1) {
    return entries.find((e) => tokens.every((tok) => e.searchText.includes(tok)));
  }
  return undefined;
}

export function findStateRuleForSegment(
  rulesIndex: RulesIndex | null,
  stateName: string,
  stateCode?: string | null
): StateRuleEntry | null {
  if (!rulesIndex) return null;
  const normCode = stateCode?.trim().toUpperCase();
  const normName = stateName.trim().toLowerCase();

  return (
    rulesIndex.states.find(
      (entry) =>
        (normCode && entry.state_code?.toUpperCase() === normCode) ||
        entry.state.toLowerCase() === normName
    ) ?? null
  );
}

export function createStateDetailLoader(
  fetcher: (url: string) => Promise<unknown | null> = fetchJsonSafe
) {
  const cache = new Map<string, StateDetailLoadResult>();
  const inFlight = new Map<string, Promise<StateDetailLoadResult | null>>();

  const loadState = async (rawStateCode: string): Promise<StateDetailLoadResult | null> => {
    const stateCode = rawStateCode.trim().toUpperCase();
    if (!stateCode) return null;

    const cached = cache.get(stateCode);
    if (cached) return cached;

    const pending = inFlight.get(stateCode);
    if (pending) return pending;

    const task = (async (): Promise<StateDetailLoadResult | null> => {
      const raw = await fetcher(getStateGeoJsonUrl(stateCode));
      if (!raw) return null;
      const collection = normalizeCollection(raw, stateCode.toLowerCase());
      const result: StateDetailLoadResult = {
        stateCode,
        collection,
        uniqueLimits: extractUniqueLimits(collection.features),
        searchEntries: buildSearchEntries(collection.features, new Set<string>(), 500),
      };
      cache.set(stateCode, result);
      return result;
    })();

    inFlight.set(stateCode, task);
    try {
      return await task;
    } finally {
      inFlight.delete(stateCode);
    }
  };

  return {
    loadState,
    hasState: (code: string) => cache.has(code.trim().toUpperCase()),
    getCachedState: (code: string) => cache.get(code.trim().toUpperCase()) ?? null,
    getLoadedStateCodes: () => Array.from(cache.keys()),
  };
}

export async function loadAtlasData(): Promise<LoadedAtlasData> {
  const [rawBackbone, rawSchoolZones, rawRules, rawSummary] = await Promise.all([
    fetchJsonSafe(`./data/geo/india_backbone.geojson?v=${DATA_CACHE_BUST}`),
    fetchJsonSafe(`./data/school_zones.geojson?v=${DATA_CACHE_BUST}`),
    fetchJsonSafe(`./data/rules_index.json?v=${DATA_CACHE_BUST}`),
    fetchJsonSafe(`./data/summary.json?v=${DATA_CACHE_BUST}`),
  ]);

  const rawIndia = rawBackbone ?? (await fetchJsonSafe('./data/india_major_roads.geojson'));

  const loadedSources: string[] = [];
  if (rawBackbone) loadedSources.push('geo/india_backbone.geojson');
  else if (rawIndia) loadedSources.push('india_major_roads.geojson');
  if (rawSchoolZones) loadedSources.push('school_zones.geojson');
  if (rawRules) loadedSources.push('rules_index.json');
  if (rawSummary) loadedSources.push('summary.json');

  const indiaMajor = normalizeCollection(rawIndia, 'in');
  const schoolZones = normalizeSchoolZones(rawSchoolZones);
  const rulesIndex = normalizeRulesIndex(rawRules);
  const summary = normalizeSummary(rawSummary) ?? buildFallbackSummary(indiaMajor);
  const searchEntries = buildSearchEntries(indiaMajor.features);

  return {
    indiaMajor,
    schoolZones,
    rulesIndex,
    summary,
    uniqueLimits: extractUniqueLimits(indiaMajor.features),
    searchEntries,
    loadedSources,
  };
}
