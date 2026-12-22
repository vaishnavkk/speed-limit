import type {
  DatabaseSummary,
  RoadFeature,
  RoadFeatureCollection,
  RoadProperties,
  RoadType,
  RulesIndex,
  SpeedStatus,
  StateRuleEntry,
  StateSummaryRow,
} from '../types/atlas';

export interface SearchEntry {
  label: string;
  searchText: string;
  center: [number, number];
  zoom: number;
  state: string;
  featureId: string;
}

export interface LoadedAtlasData {
  indiaMajor: RoadFeatureCollection;
  keralaDetail: RoadFeatureCollection;
  rulesIndex: RulesIndex | null;
  summary: DatabaseSummary | null;
  uniqueLimits: number[];
  searchEntries: SearchEntry[];
  loadedSources: string[];
}

function normalizeRoadType(raw: unknown): RoadType {
  const value = String(raw ?? '').trim().toUpperCase();
  if (value === 'EXPRESSWAY' || value === 'MOTORWAY') return 'EXPRESSWAY';
  if (value === 'NH' || value === 'NATIONAL_HIGHWAY') return 'NH';
  if (value === 'SH' || value === 'STATE_HIGHWAY') return 'SH';
  if (value === 'MDR') return 'MDR';
  if (value === 'OTHER') return 'OTHER';
  return 'UNKNOWN';
}

function parseOptionalNumber(raw: unknown): number | null {
  return typeof raw === 'number' && Number.isFinite(raw) ? raw : null;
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

function normalizeProperties(raw: Record<string, unknown>, fallbackId: string): RoadProperties {
  const rawLimit = raw.speed_limit_kmh ?? raw.speed_limit ?? raw.limit_kmh ?? null;
  const parsedLimit =
    typeof rawLimit === 'number' && Number.isFinite(rawLimit) && rawLimit > 0
      ? Math.round(rawLimit)
      : null;

  const rawStatus = String(raw.speed_status ?? '').trim().toLowerCase();
  const speedStatus: SpeedStatus =
    rawStatus === 'known' && parsedLimit !== null
      ? 'known'
      : rawStatus === 'not_known'
        ? 'not_known'
        : parsedLimit !== null
          ? 'known'
          : 'not_known';

  return {
    id: String(raw.id ?? fallbackId),
    osm_way_id: (raw.osm_way_id ?? raw.way_id ?? null) as string | number | null,
    part: typeof raw.part === 'number' ? raw.part : 0,
    state: String(raw.state ?? 'Unknown'),
    state_code: raw.state_code ? String(raw.state_code) : null,
    ref: raw.ref ? String(raw.ref) : null,
    name: raw.name ? String(raw.name) : null,
    highway: raw.highway ? String(raw.highway) : null,
    road_type: normalizeRoadType(raw.road_type ?? raw.type),
    total_lanes: parseOptionalNumber(raw.total_lanes ?? raw.lanes),
    divided: typeof raw.divided === 'boolean' ? raw.divided : null,
    in_urban: typeof raw.in_urban === 'boolean' ? raw.in_urban : null,
    maxspeed_osm: parseOptionalNumber(raw.maxspeed_osm ?? raw.maxspeed),
    posted_limit_kmh: parseOptionalNumber(raw.posted_limit_kmh ?? raw.posted),
    speed_limit_kmh: speedStatus === 'known' ? parsedLimit : null,
    speed_status: speedStatus,
    road_class: raw.road_class ? String(raw.road_class) : null,
    rule_basis: raw.rule_basis ? String(raw.rule_basis) : null,
    reason: raw.reason ? String(raw.reason) : null,
    source_rule: raw.source_rule ? String(raw.source_rule) : null,
    verified: Boolean(raw.verified),
    length_km: parseOptionalNumber(raw.length_km),
  };
}

function normalizeCollection(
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

    const props = normalizeProperties(feat.properties ?? {}, `${prefix}-${i}`);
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
  } catch {
    return null;
  }
}

function normalizeRulesIndex(raw: unknown): RulesIndex | null {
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
      return {
        ...entry,
        state: entry.jurisdiction ?? entry.state ?? 'Unknown',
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
      ([slug, entry]) => ({
        ...entry,
        slug: entry.slug ?? slug,
        state: entry.jurisdiction ?? entry.state ?? slug,
      })
    );
    return {
      vehicleClass: typeof data.vehicleClass === 'string' ? data.vehicleClass : 'LMV_M1',
      nationalBaseline: data.nationalBaseline as StateRuleEntry | undefined,
      states: entries,
    };
  }

  return null;
}

function normalizeSummary(raw: unknown): DatabaseSummary | null {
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
    by_state: byState,
    by_road_type: data.by_road_type as DatabaseSummary['by_road_type'],
    by_rule_basis: data.by_rule_basis as DatabaseSummary['by_rule_basis'],
    by_speed_limit: data.by_speed_limit as DatabaseSummary['by_speed_limit'],
    by_unknown_reason: data.by_unknown_reason as DatabaseSummary['by_unknown_reason'],
  };
}

function buildFallbackSummary(
  indiaMajor: RoadFeatureCollection,
  keralaDetail: RoadFeatureCollection
): DatabaseSummary {
  const all = [...indiaMajor.features, ...keralaDetail.features];
  const byStateMap = new Map<string, StateSummaryRow>();

  let totalKm = 0;
  let knownSegments = 0;
  let knownKm = 0;
  let notKnownSegments = 0;
  let notKnownKm = 0;

  for (const feat of all) {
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
      segments: all.length,
      total_km: Number(totalKm.toFixed(2)),
      known_segments: knownSegments,
      known_km: Number(knownKm.toFixed(2)),
      not_known_segments: notKnownSegments,
      not_known_km: Number(notKnownKm.toFixed(2)),
    },
    by_state,
  };
}

function buildSearchIndex(
  indiaMajor: RoadFeatureCollection,
  keralaDetail: RoadFeatureCollection
): SearchEntry[] {
  const seen = new Set<string>();
  const entries: SearchEntry[] = [];

  const pushEntries = (features: RoadFeature[], limit: number) => {
    for (const feat of features) {
      const p = feat.properties;
      const title = [p.ref, p.name].filter(Boolean).join(' — ');
      if (!title) continue;
      const dedupKey = `${p.state}::${title.toLowerCase()}`;
      if (seen.has(dedupKey)) continue;
      seen.add(dedupKey);

      entries.push({
        label: `${title} (${p.state})`,
        searchText: `${title} ${p.state} ${p.road_type}`.toLowerCase(),
        center: computeLineMidpoint(feat.geometry),
        zoom: p.road_type === 'EXPRESSWAY' || p.road_type === 'NH' ? 10.5 : 12.0,
        state: p.state,
        featureId: p.id,
      });
      if (entries.length >= limit) break;
    }
  };

  // Prioritize known segments and Kerala detail alongside national corridors
  const all = [...keralaDetail.features, ...indiaMajor.features];
  pushEntries(
    all.filter((f) => f.properties.speed_status === 'known'),
    600
  );
  pushEntries(all, 2500);

  return entries;
}

export async function loadAtlasData(): Promise<LoadedAtlasData> {
  const [rawIndia, rawKerala, rawRules, rawSummary] = await Promise.all([
    fetchJsonSafe('./data/india_major_roads.geojson'),
    fetchJsonSafe('./data/kerala_roads.geojson'),
    fetchJsonSafe('./data/rules_index.json'),
    fetchJsonSafe('./data/summary.json'),
  ]);

  const loadedSources: string[] = [];
  if (rawIndia) loadedSources.push('india_major_roads.geojson');
  if (rawKerala) loadedSources.push('kerala_roads.geojson');
  if (rawRules) loadedSources.push('rules_index.json');
  if (rawSummary) loadedSources.push('summary.json');

  const keralaDetail = normalizeCollection(rawKerala, 'kl');
  const keralaWayIds = new Set<string>();
  for (const feat of keralaDetail.features) {
    if (feat.properties.osm_way_id !== null) {
      keralaWayIds.add(String(feat.properties.osm_way_id));
    }
  }

  // Exclude Kerala ways already present in kerala_roads.geojson to prevent double-rendering
  const indiaMajor = normalizeCollection(rawIndia, 'in', keralaWayIds);

  const limitSet = new Set<number>();
  for (const feat of [...indiaMajor.features, ...keralaDetail.features]) {
    if (feat.properties.speed_limit_kmh !== null) {
      limitSet.add(feat.properties.speed_limit_kmh);
    }
  }

  const rulesIndex = normalizeRulesIndex(rawRules);
  const summary = normalizeSummary(rawSummary) ?? buildFallbackSummary(indiaMajor, keralaDetail);
  const searchEntries = buildSearchIndex(indiaMajor, keralaDetail);

  return {
    indiaMajor,
    keralaDetail,
    rulesIndex,
    summary,
    uniqueLimits: Array.from(limitSet).sort((a, b) => a - b),
    searchEntries,
    loadedSources,
  };
}
