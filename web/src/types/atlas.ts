export type RoadType = 'EXPRESSWAY' | 'NH' | 'SH' | 'MDR' | 'OTHER' | 'UNKNOWN';
export type SpeedStatus = 'known' | 'not_known';

export interface RoadProperties {
  id: string;
  osm_way_id: string | number | null;
  part: number;
  state: string;
  state_code: string | null;
  ref: string | null;
  name: string | null;
  highway: string | null;
  road_type: RoadType;
  total_lanes: number | null;
  divided: boolean | null;
  in_urban: boolean | null;
  maxspeed_osm: number | null;
  posted_limit_kmh: number | null;
  speed_limit_kmh: number | null;
  speed_status: SpeedStatus;
  road_class: string | null;
  rule_basis: string | null;
  reason: string | null;
  source_rule: string | null;
  verified: boolean;
  length_km: number | null;
}

export interface RoadFeature extends GeoJSON.Feature<GeoJSON.LineString | GeoJSON.MultiLineString, RoadProperties> {
  id?: string | number;
}

export interface RoadFeatureCollection extends GeoJSON.FeatureCollection<GeoJSON.LineString | GeoJSON.MultiLineString, RoadProperties> {
  features: RoadFeature[];
}

export interface RuleSourceItem {
  title: string;
  notificationNumber?: string;
  url?: string | null;
  officialPortal?: string | null;
  date?: string;
  status?: string;
}

export interface StateRuleEntry {
  state: string;
  jurisdiction?: string;
  state_code?: string;
  slug?: string;
  type?: string;
  verified: boolean;
  status?: string;
  sourceTrust?: string | null;
  morthDefaultApplies?: boolean;
  vehicleClass?: string;
  limits?: Record<string, number | null>;
  urbanLimitsByDivided?: Record<string, number>;
  specialCorridors?: Record<string, unknown> | unknown[] | null;
  sources?: RuleSourceItem[];
  notes?: string;
}

export interface RulesIndex {
  schemaVersion?: string;
  vehicleClass?: string;
  vehicleClassDefinition?: string;
  nationalBaseline?: StateRuleEntry;
  summary?: {
    totalStatesAndUTs?: number;
    verifiedStateWideOrCityWide?: number;
    partialVerifiedCorridorsOnly?: number;
    notKnownStateOrder?: number;
  };
  states: StateRuleEntry[];
}

export interface StateSummaryRow {
  state: string;
  state_code?: string;
  verified_rules?: boolean;
  geojson_file?: string;
  segments: number;
  total_km: number;
  known_segments: number;
  known_km: number;
  not_known_segments: number;
  not_known_km: number;
}

export interface DatabaseTotals {
  segments: number;
  total_km: number;
  known_segments: number;
  known_km: number;
  not_known_segments: number;
  not_known_km: number;
  known_pct_km?: number;
}

export interface DatabaseSummary {
  generated_at?: string;
  vehicle_class?: string;
  totals: DatabaseTotals;
  state_files?: Record<string, string>;
  by_state: StateSummaryRow[];
  by_road_type?: Record<string, { segments: number; total_km: number; known_km?: number; not_known_km?: number }>;
  by_rule_basis?: Record<string, { segments: number; total_km: number }>;
  by_speed_limit?: Record<string, { segments: number; total_km: number }>;
  by_unknown_reason?: Record<string, { segments: number; total_km: number }>;
}

export interface FilterState {
  speedStatus: 'all' | 'known' | 'not_known';
  roadTypes: Set<'EXPRESSWAY' | 'NH' | 'SH' | 'OTHER'>;
}
