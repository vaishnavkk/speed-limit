import type {
  BikeStatus,
  RoadProperties,
  RoadTier,
  RoadType,
  SpeedStatus,
  VehicleClass,
} from '../types/atlas.ts';

export function escapeHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export function isFiniteNumber(val: unknown): val is number {
  return typeof val === 'number' && Number.isFinite(val);
}

export function parseOptionalNumber(raw: unknown): number | null {
  return isFiniteNumber(raw) ? raw : null;
}

export function normalizeRoadType(raw: unknown): RoadType {
  const value = String(raw ?? '').trim().toUpperCase();
  if (value === 'EXPRESSWAY' || value === 'MOTORWAY') return 'EXPRESSWAY';
  if (value === 'NH' || value === 'NATIONAL_HIGHWAY') return 'NH';
  if (value === 'SH' || value === 'STATE_HIGHWAY') return 'SH';
  if (value === 'MDR') return 'MDR';
  if (value === 'OTHER') return 'OTHER';
  return 'UNKNOWN';
}

export function normalizeRoadTier(rawTier: unknown, roadType: RoadType): RoadTier {
  const value = String(rawTier ?? '').trim().toLowerCase();
  if (value === 'expressway' || value === 'nh' || value === 'sh' || value === 'small') {
    return value;
  }
  if (roadType === 'EXPRESSWAY') return 'expressway';
  if (roadType === 'NH') return 'nh';
  if (roadType === 'SH') return 'sh';
  return 'small';
}

export function normalizeBikeStatus(rawStatus: unknown, parsedBikeLimit: number | null): BikeStatus {
  const value = String(rawStatus ?? '').trim().toLowerCase();
  if (value === 'prohibited') return 'prohibited';
  if (value === 'known' && parsedBikeLimit !== null) return 'known';
  if (value === 'not_known') return 'not_known';
  if (parsedBikeLimit !== null) return 'known';
  return 'not_known';
}

export interface ResolvedVehicleSpeed {
  status: 'known' | 'prohibited' | 'not_known';
  limitKmh: number | null;
  reason: string | null;
  ruleBasis: string | null;
}

export function resolveVehicleSpeed(
  props: RoadProperties,
  vehicle: VehicleClass
): ResolvedVehicleSpeed {
  if (vehicle === 'bike') {
    return {
      status: props.bike_status,
      limitKmh: props.bike_status === 'known' && isFiniteNumber(props.bike_limit_kmh)
        ? props.bike_limit_kmh
        : null,
      reason: props.bike_reason,
      ruleBasis: props.bike_rule_basis,
    };
  }
  return {
    status: props.speed_status,
    limitKmh: props.speed_status === 'known' && isFiniteNumber(props.speed_limit_kmh)
      ? props.speed_limit_kmh
      : null,
    reason: props.reason,
    ruleBasis: props.rule_basis,
  };
}

export function formatVehicleLimitShort(props: RoadProperties, vehicle: VehicleClass): string {
  const resolved = resolveVehicleSpeed(props, vehicle);
  const label = vehicle === 'bike' ? 'Bike' : 'Car';
  if (resolved.status === 'prohibited') return `${label}: Prohibited`;
  if (resolved.status === 'known' && resolved.limitKmh !== null) return `${label}: ${resolved.limitKmh} km/h`;
  return `${label}: Not known`;
}

export interface SchoolZoneWarningInfo {
  title: string;
  limitText: string;
  hasNumericLimit: boolean;
}

export function formatSchoolZoneWarning(props: Pick<RoadProperties, 'school_zone' | 'school_name' | 'school_zone_limit_kmh'>): SchoolZoneWarningInfo | null {
  if (!props.school_zone) return null;
  const hasNumericLimit = isFiniteNumber(props.school_zone_limit_kmh) && props.school_zone_limit_kmh > 0;
  return {
    title: props.school_name ? `School Zone — ${props.school_name}` : 'School Zone',
    limitText: hasNumericLimit ? `${Math.round(props.school_zone_limit_kmh!)} km/h` : 'Follow posted signs',
    hasNumericLimit,
  };
}

export function toRoadProperties(raw: Record<string, unknown>, fallbackId = 'unknown'): RoadProperties {
  const rawLimit = raw.speed_limit_kmh ?? raw.speed_limit ?? raw.limit_kmh ?? null;
  const parsedLimit = isFiniteNumber(rawLimit) && rawLimit > 0 ? Math.round(rawLimit) : null;

  const rawStatus = String(raw.speed_status ?? '').trim().toLowerCase();
  const speedStatus: SpeedStatus =
    rawStatus === 'known' && parsedLimit !== null
      ? 'known'
      : rawStatus === 'not_known'
        ? 'not_known'
        : parsedLimit !== null
          ? 'known'
          : 'not_known';

  const rawBikeLimit = raw.bike_limit_kmh ?? null;
  const parsedBikeLimit = isFiniteNumber(rawBikeLimit) && rawBikeLimit > 0 ? Math.round(rawBikeLimit) : null;
  const bikeStatus = normalizeBikeStatus(raw.bike_status, parsedBikeLimit);

  const roadType = normalizeRoadType(raw.road_type ?? raw.type);
  const roadTier = normalizeRoadTier(raw.road_tier, roadType);

  const rawSchoolLimit = raw.school_zone_limit_kmh ?? null;
  const parsedSchoolLimit = isFiniteNumber(rawSchoolLimit) && rawSchoolLimit > 0 ? Math.round(rawSchoolLimit) : null;
  const parsedLanes = parseOptionalNumber(raw.total_lanes ?? raw.lanes);

  return {
    id: String(raw.id ?? fallbackId),
    osm_way_id:
      typeof raw.osm_way_id === 'string' || typeof raw.osm_way_id === 'number'
        ? raw.osm_way_id
        : typeof raw.way_id === 'string' || typeof raw.way_id === 'number'
          ? raw.way_id
          : null,
    part: isFiniteNumber(raw.part) ? raw.part : 0,
    state: String(raw.state ?? 'Unknown'),
    state_code: raw.state_code ? String(raw.state_code) : null,
    ref: raw.ref ? String(raw.ref) : null,
    name: raw.name ? String(raw.name) : null,
    highway: raw.highway ? String(raw.highway) : null,
    road_type: roadType,
    road_tier: roadTier,
    total_lanes: parsedLanes,
    lanes: parsedLanes,
    divided: typeof raw.divided === 'boolean' ? raw.divided : null,
    in_urban: typeof raw.in_urban === 'boolean' ? raw.in_urban : null,
    urban_status: raw.urban_status ? String(raw.urban_status) : null,
    confidence: raw.confidence ? String(raw.confidence) : null,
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
    bike_limit_kmh: bikeStatus === 'known' ? parsedBikeLimit : null,
    bike_status: bikeStatus,
    bike_reason: raw.bike_reason ? String(raw.bike_reason) : null,
    bike_rule_basis: raw.bike_rule_basis ? String(raw.bike_rule_basis) : null,
    school_zone: raw.school_zone === true,
    school_name: raw.school_name ? String(raw.school_name) : null,
    school_zone_limit_kmh: parsedSchoolLimit,
  };
}
