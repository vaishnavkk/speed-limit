import type { RoadProperties, RoadType, SpeedStatus } from '../types/atlas.ts';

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
