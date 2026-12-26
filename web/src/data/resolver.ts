import { ALL_STATES } from '../map/states.ts';

export interface NationalRules {
  schemaVersion: string;
  legalBasis: string;
  tolerancePercent: number;
  limits: {
    m1: { expressway: number; divided_4lane: number; municipal: number; other: number };
    two_wheeler: { expressway: number; divided_4lane: number; municipal: number; other: number };
  };
  schoolZone: {
    maxSpeedKmh: number;
    noOvertaking: boolean;
    corridorUpstreamM: number;
    corridorDownstreamM: number;
  };
}

export interface StateRuleEntry {
  name: string;
  alias?: string;
  rule_tier: 'state_verified' | 'partial_state_order' | 'city_corridor_override' | 'morth_default';
  status: string;
  citation: string;
  m1: Record<string, number>;
  two_wheeler: Record<string, number | string>;
  school_zone_kmh?: number;
  notes?: string;
}

export interface StatesRulesFile {
  schemaVersion: string;
  defaultFallback: string;
  states: Record<string, StateRuleEntry>;
}

export interface ExpresswayRule {
  id: string;
  name: string;
  aliases: string[];
  states: string[];
  m1_kmh: number;
  two_wheeler_banned: boolean;
  two_wheeler_kmh: number | null;
  two_wheeler_status: string;
  source: string;
}

export interface ExpresswaysFile {
  schemaVersion: string;
  expressways: ExpresswayRule[];
}

export interface ResolvedLiveSpeed {
  speed_limit_kmh: number | null;
  speed_status: 'known' | 'not_known';
  bike_limit_kmh: number | null;
  bike_status: 'known' | 'prohibited' | 'not_known';
  rule_basis: string;
  source_rule: string;
  bike_reason: string | null;
  road_type: 'EXPRESSWAY' | 'NH' | 'SH' | 'OTHER';
  road_tier: 'expressway' | 'nh' | 'sh' | 'small';
}

export function detectStateIso(lat: number, lon: number): string {
  // Prefer smallest bounding box containing (lon, lat) so small UTs like Chandigarh/Delhi/Goa win
  let bestIso: string | null = null;
  let bestArea = Infinity;
  for (const st of ALL_STATES) {
    if (!st.isoCode) continue;
    const [[minLon, minLat], [maxLon, maxLat]] = st.bounds;
    if (lon >= minLon && lon <= maxLon && lat >= minLat && lat <= maxLat) {
      const area = (maxLon - minLon) * (maxLat - minLat);
      if (area < bestArea) {
        bestArea = area;
        bestIso = st.isoCode;
      }
    }
  }
  if (bestIso) return bestIso;

  // Fallback to nearest state center
  let nearest = 'IN-DL';
  let bestDist = Infinity;
  for (const st of ALL_STATES) {
    if (!st.isoCode) continue;
    const dx = lon - st.center[0];
    const dy = lat - st.center[1];
    const d = dx * dx + dy * dy;
    if (d < bestDist) {
      bestDist = d;
      nearest = st.isoCode;
    }
  }
  return nearest;
}

export function parseOsmMaxspeed(raw: string | undefined): number | null {
  if (!raw) return null;
  const s = raw.trim().toLowerCase();
  if (!s || s === 'none' || s === 'signals' || s === 'walk' || s === 'variable') return null;
  const m = /^(\d{1,3})\s*(km\/h|kmh|kph|mph)?$/.exec(s);
  if (!m) return null;
  const val = Number(m[1]);
  if (!Number.isFinite(val) || val < 10 || val > 140) return null;
  return m[2] === 'mph' ? Math.round(val * 1.60934) : val;
}

export function matchExpresswayRule(
  tags: Record<string, string>,
  expressways: ExpresswayRule[]
): ExpresswayRule | null {
  const hay = `${tags.name ?? ''} ${tags.ref ?? ''}`.toLowerCase().trim();
  if (!hay) return null;
  for (const exp of expressways) {
    for (const alias of exp.aliases) {
      if (hay.includes(alias.toLowerCase())) return exp;
    }
  }
  return null;
}

export function classifyRoadType(tags: Record<string, string>): {
  road_type: 'EXPRESSWAY' | 'NH' | 'SH' | 'OTHER';
  road_tier: 'expressway' | 'nh' | 'sh' | 'small';
} {
  const hw = (tags.highway ?? '').toLowerCase();
  const ref = (tags.ref ?? '').toUpperCase();
  if (hw === 'motorway' || /\bNE[\s-]?\d|\bME[\s-]?\d/.test(ref)) {
    return { road_type: 'EXPRESSWAY', road_tier: 'expressway' };
  }
  if (/\bNH[\s-]?\d/.test(ref) || hw === 'trunk') {
    return { road_type: 'NH', road_tier: 'nh' };
  }
  if (/\bSH[\s-]?\d/.test(ref) || hw === 'primary') {
    return { road_type: 'SH', road_tier: 'sh' };
  }
  return { road_type: 'OTHER', road_tier: 'small' };
}

export function resolveLiveRoad(
  tags: Record<string, string>,
  stateIso: string,
  national: NationalRules | null,
  statesFile: StatesRulesFile | null,
  expresswaysFile: ExpresswaysFile | null
): ResolvedLiveSpeed {
  const { road_type, road_tier } = classifyRoadType(tags);
  const hw = (tags.highway ?? '').toLowerCase();
  const lanes = Number.parseInt(tags.lanes ?? '', 10);
  const oneway = tags.oneway === 'yes' || tags.oneway === '1' || tags.dual_carriageway === 'yes';
  const totalLanes = Number.isFinite(lanes) ? (oneway ? lanes * 2 : lanes) : null;
  const is4PlusDivided = oneway && totalLanes !== null && totalLanes >= 4;

  // 1) Explicit OSM maxspeed -> highest precedence (Signed OSM)
  const signed = parseOsmMaxspeed(tags.maxspeed);
  if (signed !== null) {
    const expMatch = matchExpresswayRule(tags, expresswaysFile?.expressways ?? []);
    if (expMatch?.two_wheeler_banned) {
      return {
        speed_limit_kmh: signed,
        speed_status: 'known',
        bike_limit_kmh: null,
        bike_status: 'prohibited',
        rule_basis: 'signed_osm',
        source_rule: `Signed OSM maxspeed=${tags.maxspeed}; 2W banned (${expMatch.name})`,
        bike_reason: `Two-wheelers prohibited on ${expMatch.name}`,
        road_type,
        road_tier,
      };
    }
    return {
      speed_limit_kmh: signed,
      speed_status: 'known',
      bike_limit_kmh: Math.min(signed, national?.limits.two_wheeler.divided_4lane ?? 80),
      bike_status: 'known',
      rule_basis: 'signed_osm',
      source_rule: `Signed OSM maxspeed=${tags.maxspeed}`,
      bike_reason: null,
      road_type,
      road_tier,
    };
  }

  // 2) Expressway override from india_expressways.json
  const exp = matchExpresswayRule(tags, expresswaysFile?.expressways ?? []);
  if (exp) {
    return {
      speed_limit_kmh: exp.m1_kmh,
      speed_status: 'known',
      bike_limit_kmh: exp.two_wheeler_banned ? null : exp.two_wheeler_kmh,
      bike_status: exp.two_wheeler_banned
        ? 'prohibited'
        : exp.two_wheeler_kmh !== null
          ? 'known'
          : 'not_known',
      rule_basis: 'expressway_override',
      source_rule: `${exp.name} (${exp.source})`,
      bike_reason: exp.two_wheeler_banned
        ? `Two-wheelers prohibited on ${exp.name}`
        : exp.two_wheeler_status === 'verify_signs'
          ? 'Verify posted 2W signs'
          : null,
      road_type: 'EXPRESSWAY',
      road_tier: 'expressway',
    };
  }

  // 3) State override or MoRTH S.O. 1522(E) default
  const st = statesFile?.states[stateIso];
  const morthM1 = national?.limits.m1 ?? { expressway: 120, divided_4lane: 100, municipal: 70, other: 70 };
  const morth2W = national?.limits.two_wheeler ?? { expressway: 80, divided_4lane: 80, municipal: 60, other: 60 };

  let m1Limit: number;
  let bikeLimit: number;
  let basis: string;
  let src: string;

  if (st && st.rule_tier === 'state_verified') {
    basis = 'state_override';
    src = `${st.name}: ${st.citation}`;
    if (road_type === 'EXPRESSWAY') {
      m1Limit = st.m1.expressway ?? morthM1.expressway;
      bikeLimit = Number(st.two_wheeler.divided_4lane ?? morth2W.divided_4lane);
    } else if (road_type === 'NH') {
      m1Limit = is4PlusDivided
        ? st.m1.nh_4lane ?? st.m1.divided_4lane ?? morthM1.divided_4lane
        : st.m1.nh_other ?? st.m1.other_nh_sh ?? st.m1.other ?? morthM1.other;
      bikeLimit = Number(
        is4PlusDivided
          ? st.two_wheeler.nh_4lane ?? st.two_wheeler.divided_4lane ?? morth2W.divided_4lane
          : st.two_wheeler.nh_other ?? st.two_wheeler.other_nh_sh ?? st.two_wheeler.other ?? morth2W.other
      );
    } else if (road_type === 'SH') {
      m1Limit = is4PlusDivided
        ? st.m1.sh_4lane ?? st.m1.sh ?? st.m1.divided_4lane ?? morthM1.divided_4lane
        : st.m1.sh_mdr ?? st.m1.sh_other ?? st.m1.sh ?? st.m1.other_nh_sh ?? st.m1.other ?? morthM1.other;
      bikeLimit = Number(
        st.two_wheeler.sh_mdr ?? st.two_wheeler.sh_other ?? st.two_wheeler.other ?? morth2W.other
      );
    } else if (hw === 'residential' || hw === 'unclassified') {
      m1Limit = st.m1.residential_market ?? st.m1.city ?? st.m1.urban ?? st.m1.other ?? 50;
      bikeLimit = Number(st.two_wheeler.residential_market ?? st.two_wheeler.city ?? st.two_wheeler.urban ?? 40);
    } else {
      m1Limit = st.m1.city ?? st.m1.municipal ?? st.m1.urban ?? st.m1.other ?? morthM1.municipal;
      bikeLimit = Number(st.two_wheeler.city ?? st.two_wheeler.municipal ?? st.two_wheeler.urban ?? morth2W.municipal);
    }
  } else {
    basis = 'morth_default';
    src =
      st?.citation ??
      'Central MoRTH S.O. 1522(E) ceiling (no published state-wide RTO override)';
    if (road_type === 'EXPRESSWAY') {
      m1Limit = morthM1.expressway;
      bikeLimit = morth2W.expressway;
    } else if (is4PlusDivided && (road_type === 'NH' || road_type === 'SH')) {
      m1Limit = morthM1.divided_4lane;
      bikeLimit = morth2W.divided_4lane;
    } else {
      m1Limit = morthM1.other;
      bikeLimit = morth2W.other;
    }
  }

  return {
    speed_limit_kmh: m1Limit,
    speed_status: 'known',
    bike_limit_kmh: bikeLimit,
    bike_status: 'known',
    rule_basis: basis,
    source_rule: src,
    bike_reason: null,
    road_type,
    road_tier,
  };
}

// --- School Zone 100 m upstream + 100 m downstream ground-level corridor builder ---
const EARTH_R = 6371008.8;

function distMeters(a: [number, number], b: [number, number]): number {
  const lat1 = (a[1] * Math.PI) / 180;
  const lat2 = (b[1] * Math.PI) / 180;
  const dLat = lat2 - lat1;
  const dLon = ((b[0] - a[0]) * Math.PI) / 180;
  const s =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  return 2 * EARTH_R * Math.asin(Math.min(1, Math.sqrt(s)));
}

function isEligibleGroundLevelRoad(tags: Record<string, string>): boolean {
  const hw = (tags.highway ?? '').toLowerCase();
  if (hw === 'motorway' || hw === 'motorway_link') return false;
  const br = (tags.bridge ?? '').toLowerCase();
  if (br === 'yes' || br === 'viaduct') return false;
  const tun = (tags.tunnel ?? '').toLowerCase();
  if (tun === 'yes') return false;
  const layerNum = Number(tags.layer ?? '0');
  if (Number.isFinite(layerNum) && layerNum > 0) return false;
  return true;
}

function sliceLineAroundDistance(
  coords: [number, number][],
  centerDistM: number,
  halfWindowM: number
): [number, number][] {
  if (coords.length < 2) return [];
  const cum: number[] = [0];
  for (let i = 0; i < coords.length - 1; i++) {
    cum.push(cum[i] + distMeters(coords[i], coords[i + 1]));
  }
  const total = cum[cum.length - 1];
  const startD = Math.max(0, centerDistM - halfWindowM);
  const endD = Math.min(total, centerDistM + halfWindowM);
  if (endD - startD < 10) return [];

  const interp = (targetD: number): [number, number] => {
    for (let i = 0; i < cum.length - 1; i++) {
      if (cum[i + 1] >= targetD) {
        const segLen = cum[i + 1] - cum[i];
        const t = segLen > 0 ? (targetD - cum[i]) / segLen : 0;
        return [
          coords[i][0] + t * (coords[i + 1][0] - coords[i][0]),
          coords[i][1] + t * (coords[i + 1][1] - coords[i][1]),
        ];
      }
    }
    return coords[coords.length - 1];
  };

  const out: [number, number][] = [interp(startD)];
  for (let i = 1; i < coords.length - 1; i++) {
    if (cum[i] > startD && cum[i] < endD) out.push(coords[i]);
  }
  out.push(interp(endD));
  return out;
}

export interface LiveSchoolPoint {
  name: string;
  coord: [number, number]; // [lon, lat]
}

export interface LiveRoadInput {
  id: string;
  tags: Record<string, string>;
  coords: [number, number][]; // [lon, lat]
}

export function buildSchoolZoneCorridors(
  schools: LiveSchoolPoint[],
  roads: LiveRoadInput[],
  maxSnapM = 60,
  halfWindowM = 100
): GeoJSON.FeatureCollection<GeoJSON.LineString> {
  const groundRoads = roads.filter((r) => isEligibleGroundLevelRoad(r.tags) && r.coords.length >= 2);
  const features: GeoJSON.Feature<GeoJSON.LineString>[] = [];

  for (let sIdx = 0; sIdx < schools.length; sIdx++) {
    const school = schools[sIdx];
    let bestRoad: LiveRoadInput | null = null;
    let bestDistM = Infinity;
    let bestAlongM = 0;

    for (const r of groundRoads) {
      let along = 0;
      for (let i = 0; i < r.coords.length; i++) {
        if (i > 0) along += distMeters(r.coords[i - 1], r.coords[i]);
        const d = distMeters(school.coord, r.coords[i]);
        if (d < bestDistM) {
          bestDistM = d;
          bestRoad = r;
          bestAlongM = along;
        }
      }
    }

    if (!bestRoad || bestDistM > maxSnapM) continue;
    const corridor = sliceLineAroundDistance(bestRoad.coords, bestAlongM, halfWindowM);
    if (corridor.length < 2) continue;

    features.push({
      type: 'Feature',
      id: sIdx + 1,
      properties: {
        school_zone: true,
        school_name: school.name || 'School Zone',
        school_zone_limit_kmh: 25,
        no_overtaking: true,
        corridor_m: halfWindowM * 2,
        rule_basis: 'CMVR 2017 Reg. 16(5) & 14(5)(h); IRC:SP:32 100m+100m corridor',
        road_name: bestRoad.tags.name ?? bestRoad.tags.ref ?? null,
      },
      geometry: { type: 'LineString', coordinates: corridor },
    });
  }

  return { type: 'FeatureCollection', features };
}
