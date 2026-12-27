export type RoadType = 'EXPRESSWAY' | 'NH' | 'SH' | 'MDR' | 'OTHER' | 'UNKNOWN';
export type RoadTier = 'expressway' | 'nh' | 'sh' | 'small';
export type SpeedStatus = 'known' | 'not_known';
export type BikeStatus = 'known' | 'prohibited' | 'not_known';
export type VehicleClass = 'car' | 'bike';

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
  road_tier: RoadTier;
  total_lanes: number | null;
  lanes: number | null;
  divided: boolean | null;
  in_urban: boolean | null;
  urban_status: string | null;
  confidence: string | null;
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
  // Two-wheeler (2W / Bike)
  bike_limit_kmh: number | null;
  bike_status: BikeStatus;
  bike_reason: string | null;
  bike_rule_basis: string | null;
  // School zone
  school_zone: boolean;
  school_name: string | null;
  school_zone_limit_kmh: number | null;
}

export interface RoadFeature extends GeoJSON.Feature<GeoJSON.LineString | GeoJSON.MultiLineString, RoadProperties> {
  id?: string | number;
}

export interface RoadFeatureCollection extends GeoJSON.FeatureCollection<GeoJSON.LineString | GeoJSON.MultiLineString, RoadProperties> {
  features: RoadFeature[];
}

export interface SchoolZoneProperties {
  name: string | null;
  state_code: string | null;
  source: string | null;
  school_zone_limit_kmh: number | null;
  school_zone_note: string | null;
  school_zone_status: string | null;
}

export interface SchoolZoneFeature extends GeoJSON.Feature<GeoJSON.Point | GeoJSON.LineString | GeoJSON.MultiLineString, SchoolZoneProperties> {
  id?: string | number;
}

export interface SchoolZoneFeatureCollection extends GeoJSON.FeatureCollection<GeoJSON.Point | GeoJSON.LineString | GeoJSON.MultiLineString, SchoolZoneProperties> {
  features: SchoolZoneFeature[];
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
  twoWheelerStatus?: string | null;
  twoWheelerLimits?: Record<string, number | string | null> | null;
  schoolZoneLimitKmh?: number | null;
  schoolZoneNote?: string | null;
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
    morthNationalDefault?: number;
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

export interface BikeTotals {
  segments?: number;
  total_km?: number;
  known_segments?: number;
  known_km?: number;
  prohibited_segments?: number;
  prohibited_km?: number;
  not_known_segments?: number;
  not_known_km?: number;
  known_pct_km?: number;
}

export interface SchoolZoneTotals {
  segments?: number;
  total_km?: number;
  zones?: number;
  points?: number;
  tagged_segments?: number;
  tagged_km?: number;
  with_verified_limit_segments?: number;
  with_verified_limit_km?: number;
  school_zone_features?: number;
  [key: string]: unknown;
}

export interface DatabaseSummary {
  generated_at?: string;
  vehicle_class?: string;
  totals: DatabaseTotals;
  bike_totals?: BikeTotals;
  school_zone_totals?: SchoolZoneTotals;
  state_files?: Record<string, string>;
  by_state: StateSummaryRow[];
  by_road_type?: Record<string, { segments: number; total_km: number; known_km?: number; not_known_km?: number }>;
  by_rule_basis?: Record<string, { segments: number; total_km: number }>;
  by_speed_limit?: Record<string, { segments: number; total_km: number }>;
  by_unknown_reason?: Record<string, { segments: number; total_km: number }>;
}

export interface FilterState {
  vehicleClass: VehicleClass;
  speedStatus: 'all' | 'known' | 'not_known' | 'prohibited';
  roadTypes: Set<'EXPRESSWAY' | 'NH' | 'SH' | 'OTHER'>;
  showSchoolZones: boolean;
}
