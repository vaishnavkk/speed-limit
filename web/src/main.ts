import 'maplibre-gl/dist/maplibre-gl.css';
import './styles/atlas.css';

import * as maplibregl from 'maplibre-gl';
import type { ExpressionSpecification, FilterSpecification, Map as MapLibreMap } from 'maplibre-gl';
import maplibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import { Protocol as PMTilesProtocol } from 'pmtiles';
import {
  createStateDetailLoader,
  detectPmTilesUrl,
  findSearchMatch,
  findStateRuleForSegment,
  loadAtlasData,
  type SearchEntry,
} from './data/loader.ts';
import { fetchLiveViewport } from './data/overpassLoader.ts';
import type { ExpresswaysFile, NationalRules, StatesRulesFile } from './data/resolver.ts';
import { createAtlasBaseStyle } from './map/basemaps.ts';
import { ensureSpeedShield, registerSpeedShields } from './map/shields.ts';
import {
  ALL_STATES,
  findIntersectingStates,
  findStateByQuery,
  INDIA_VIEWPORT,
  STATE_VIEWPORTS,
  type LngLatBoundsTuple,
} from './map/states.ts';
import type {
  FilterState,
  RoadProperties,
  SchoolZoneProperties,
  VehicleClass,
} from './types/atlas.ts';
import {
  renderHoverCard,
  renderInspector,
  renderSchoolZoneHoverCard,
  renderSchoolZoneInspector,
} from './ui/inspector.ts';
import { toRoadProperties } from './utils/format.ts';

maplibregl.setWorkerUrl(new URL(maplibreWorkerUrl, window.location.href).href);
const pmtilesProtocol = new PMTilesProtocol();
maplibregl.addProtocol('pmtiles', pmtilesProtocol.tile);

type RoadClassFilter = 'EXPRESSWAY' | 'NH' | 'SH' | 'OTHER';
const SPEED_STATUS_FILTERS = new Set<FilterState['speedStatus']>(['all', 'known', 'not_known', 'prohibited']);
const ROAD_CLASS_FILTERS = new Set<RoadClassFilter>(['EXPRESSWAY', 'NH', 'SH', 'OTHER']);

function isSpeedStatusFilter(value: string): value is FilterState['speedStatus'] {
  return (SPEED_STATUS_FILTERS as Set<string>).has(value);
}

function isRoadClassFilter(value: string): value is RoadClassFilter {
  return (ROAD_CLASS_FILTERS as Set<string>).has(value);
}

interface SelectedRef {
  source: string;
  id: string | number;
  kind: 'road' | 'school';
}

const ROAD_LINE_COLORS = [
  'match',
  ['get', 'road_type'],
  'EXPRESSWAY',
  '#1c6b42',
  'NH',
  '#c96408',
  'SH',
  '#245c8f',
  '#6d7785',
] as unknown as ExpressionSpecification;

const MUTED_CORRIDOR_COLORS = [
  'match',
  ['get', 'road_type'],
  'EXPRESSWAY',
  '#527364',
  'NH',
  '#8a7e6f',
  'SH',
  '#6a7b8c',
  '#7c8591',
] as unknown as ExpressionSpecification;

const PROHIBITED_CRIMSON = '#DC2626';

function statusExprFor(vehicle: VehicleClass): ExpressionSpecification {
  if (vehicle === 'bike') {
    return ['coalesce', ['get', 'bike_status'], 'not_known'] as unknown as ExpressionSpecification;
  }
  return ['coalesce', ['get', 'speed_status'], 'not_known'] as unknown as ExpressionSpecification;
}

function limitExprFor(vehicle: VehicleClass): ExpressionSpecification {
  if (vehicle === 'bike') {
    return ['get', 'bike_limit_kmh'] as unknown as ExpressionSpecification;
  }
  return ['get', 'speed_limit_kmh'] as unknown as ExpressionSpecification;
}

function lineColorExprFor(vehicle: VehicleClass): ExpressionSpecification {
  const status = statusExprFor(vehicle);
  const lim = ['coalesce', limitExprFor(vehicle), -1];
  return [
    'case',
    ['==', status, 'prohibited'],
    PROHIBITED_CRIMSON,
    ['==', status, 'not_known'],
    MUTED_CORRIDOR_COLORS,
    ['<=', lim, 30],
    '#EF4444', // School / Residential
    ['<=', lim, 50],
    '#F59E0B', // City / Urban
    ['<=', lim, 60],
    '#84CC16', // 2W / Rural
    ['<=', lim, 80],
    '#0EA5E9', // SH / MDR / Other
    ['<=', lim, 100],
    '#4F46E5', // 4L/6L NH
    ['>=', lim, 110],
    '#9333EA', // Expressway 120 km/h
    ROAD_LINE_COLORS,
  ] as unknown as ExpressionSpecification;
}

function shieldIconExprFor(vehicle: VehicleClass): ExpressionSpecification {
  const status = statusExprFor(vehicle);
  const limit = limitExprFor(vehicle);
  return [
    'case',
    ['==', status, 'prohibited'],
    'shield-prohibited',
    ['==', status, 'known'],
    ['concat', 'shield-', ['to-string', limit]],
    'shield-unknown',
  ] as unknown as ExpressionSpecification;
}

function buildUserFilter(filters: FilterState): FilterSpecification[] {
  const clauses: FilterSpecification[] = [];
  const statusExpr = statusExprFor(filters.vehicleClass);

  if (filters.speedStatus !== 'all') {
    clauses.push(['==', statusExpr, filters.speedStatus] as unknown as FilterSpecification);
  }

  const allowedTypes: string[] = [];
  if (filters.roadTypes.has('EXPRESSWAY')) allowedTypes.push('EXPRESSWAY');
  if (filters.roadTypes.has('NH')) allowedTypes.push('NH');
  if (filters.roadTypes.has('SH')) allowedTypes.push('SH');
  if (filters.roadTypes.has('OTHER')) allowedTypes.push('MDR', 'OTHER', 'UNKNOWN');

  if (allowedTypes.length === 0) {
    clauses.push(['==', ['get', 'road_type'], '__NONE__']);
  } else {
    clauses.push(['in', ['get', 'road_type'], ['literal', allowedTypes]]);
  }

  return clauses;
}

function combineFilters(...parts: (FilterSpecification | null | undefined)[]): FilterSpecification {
  const valid = parts.filter((p): p is FilterSpecification => Boolean(p));
  if (valid.length === 0) return ['all'];
  if (valid.length === 1) return valid[0];
  return ['all', ...valid] as FilterSpecification;
}

type ManagedFilterKind = 'none' | 'known' | 'not_known' | 'prohibited' | 'school';

interface LayerSpecMeta {
  layerId: string;
  baseFilter: FilterSpecification;
  excludeLoadedStates: boolean;
  statusKind: ManagedFilterKind;
}

interface RoadLayerBuildResult {
  managed: LayerSpecMeta[];
  interactiveLayers: string[];
  colorLayers: string[];
  shieldLayers: string[];
  schoolCasingLayers: string[];
}

function addAtlasRoadLayers(
  map: MapLibreMap,
  sourceId: string,
  options: { includeOverview: boolean; excludeLoadedStates: boolean },
  initialVehicle: VehicleClass
): RoadLayerBuildResult {
  const managed: LayerSpecMeta[] = [];
  const interactiveLayers: string[] = [];
  const colorLayers: string[] = [];
  const shieldLayers: string[] = [];
  const schoolCasingLayers: string[] = [];
  const detailMinZoom = options.includeOverview ? 3 : 6;
  const lineColorExpr = lineColorExprFor(initialVehicle);
  const shieldIconExpr = shieldIconExprFor(initialVehicle);

  const registerFilter = (
    layerId: string,
    baseFilter: FilterSpecification,
    excludeLoadedStates: boolean,
    statusKind: ManagedFilterKind = 'none'
  ) => {
    managed.push({ layerId, baseFilter, excludeLoadedStates, statusKind });
  };

  // School-zone amber caution casing under road segments (z9+)
  const schoolCasingId = `${sourceId}-school-casing`;
  const schoolFilter: FilterSpecification = ['==', ['get', 'school_zone'], true];
  map.addLayer({
    id: schoolCasingId,
    type: 'line',
    source: sourceId,
    minzoom: 9,
    filter: schoolFilter,
    layout: { 'line-cap': 'round', 'line-join': 'round', visibility: 'visible' },
    paint: {
      'line-color': '#f59e0b',
      'line-width': [
        'interpolate',
        ['linear'],
        ['zoom'],
        9,
        10,
        14,
        18,
      ],
      'line-opacity': 0.42,
    },
  });
  registerFilter(schoolCasingId, schoolFilter, options.excludeLoadedStates, 'school');
  schoolCasingLayers.push(schoolCasingId);

  // Highlight / selection underglow
  map.addLayer({
    id: `${sourceId}-highlight`,
    type: 'line',
    source: sourceId,
    minzoom: detailMinZoom,
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: {
      'line-color': [
        'case',
        ['boolean', ['feature-state', 'selected'], false],
        '#1d4ed8',
        '#0f172a',
      ],
      'line-width': [
        'interpolate',
        ['linear'],
        ['zoom'],
        4,
        [
          'case',
          ['any', ['boolean', ['feature-state', 'selected'], false], ['boolean', ['feature-state', 'hover'], false]],
          8,
          0,
        ],
        12,
        [
          'case',
          ['any', ['boolean', ['feature-state', 'selected'], false], ['boolean', ['feature-state', 'hover'], false]],
          12,
          0,
        ],
      ],
      'line-opacity': [
        'case',
        ['boolean', ['feature-state', 'selected'], false],
        0.35,
        ['boolean', ['feature-state', 'hover'], false],
        0.22,
        0,
      ],
    },
  });

  // 1. Country overview (z3 - z6): Expressways & NH only
  if (options.includeOverview) {
    const overviewFilter: FilterSpecification = ['in', ['get', 'road_type'], ['literal', ['EXPRESSWAY', 'NH']]];
    const overviewCasingId = `${sourceId}-overview-casing`;
    const overviewLineId = `${sourceId}-overview-line`;

    map.addLayer({
      id: overviewCasingId,
      type: 'line',
      source: sourceId,
      minzoom: 3,
      maxzoom: 6,
      filter: overviewFilter,
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': '#1f2937',
        'line-width': ['interpolate', ['linear'], ['zoom'], 4, 2.7, 6, 4.4],
        'line-opacity': 0.52,
      },
    });
    registerFilter(overviewCasingId, overviewFilter, false);

    map.addLayer({
      id: overviewLineId,
      type: 'line',
      source: sourceId,
      minzoom: 3,
      maxzoom: 6,
      filter: overviewFilter,
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': lineColorExpr,
        'line-width': [
          'interpolate',
          ['linear'],
          ['zoom'],
          4,
          ['match', ['get', 'road_type'], 'EXPRESSWAY', 2.0, 1.5],
          6,
          ['match', ['get', 'road_type'], 'EXPRESSWAY', 3.0, 2.4],
        ],
      },
    });
    registerFilter(overviewLineId, overviewFilter, false);
    interactiveLayers.push(overviewLineId);
    colorLayers.push(overviewLineId);
  }

  // 2. Early SH + Corridor view (z6 - z9): Expressways, NH, and SH cleanly visible from z6+
  const corridorFilter: FilterSpecification = [
    'in',
    ['get', 'road_type'],
    ['literal', ['EXPRESSWAY', 'NH', 'SH']],
  ];
  const corridorCasingId = `${sourceId}-corridor-casing`;
  const corridorLineId = `${sourceId}-corridor-line`;

  map.addLayer({
    id: corridorCasingId,
    type: 'line',
    source: sourceId,
    minzoom: 6,
    maxzoom: 9,
    filter: corridorFilter,
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: {
      'line-color': '#1f2937',
      'line-width': [
        'interpolate',
        ['linear'],
        ['zoom'],
        6,
        ['match', ['get', 'road_type'], 'EXPRESSWAY', 4.6, 'NH', 4.0, 2.8],
        8.9,
        ['match', ['get', 'road_type'], 'EXPRESSWAY', 6.4, 'NH', 5.4, 4.2],
      ],
      'line-opacity': 0.54,
    },
  });
  registerFilter(corridorCasingId, corridorFilter, options.excludeLoadedStates);

  map.addLayer({
    id: corridorLineId,
    type: 'line',
    source: sourceId,
    minzoom: 6,
    maxzoom: 9,
    filter: corridorFilter,
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: {
      'line-color': lineColorExpr,
      'line-width': [
        'interpolate',
        ['linear'],
        ['zoom'],
        6,
        ['match', ['get', 'road_type'], 'EXPRESSWAY', 2.9, 'NH', 2.3, 1.3],
        8.9,
        ['match', ['get', 'road_type'], 'EXPRESSWAY', 3.8, 'NH', 3.1, 2.2],
      ],
    },
  });
  registerFilter(corridorLineId, corridorFilter, options.excludeLoadedStates);
  interactiveLayers.push(corridorLineId);
  colorLayers.push(corridorLineId);

  // 3. Regional view (z9 - z11): Expressway + NH + SH + Small / Other / MDR
  const regionalFilter: FilterSpecification = [
    'in',
    ['get', 'road_type'],
    ['literal', ['EXPRESSWAY', 'NH', 'SH', 'MDR', 'OTHER', 'UNKNOWN']],
  ];
  const regionalCasingId = `${sourceId}-regional-casing`;
  const regionalLineId = `${sourceId}-regional-line`;

  map.addLayer({
    id: regionalCasingId,
    type: 'line',
    source: sourceId,
    minzoom: 9,
    maxzoom: 11,
    filter: regionalFilter,
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: {
      'line-color': '#1f2937',
      'line-width': [
        'interpolate',
        ['linear'],
        ['zoom'],
        9,
        ['match', ['get', 'road_type'], 'EXPRESSWAY', 6.4, 'NH', 5.6, 'SH', 4.6, 3.4],
        10.9,
        ['match', ['get', 'road_type'], 'EXPRESSWAY', 7.8, 'NH', 6.8, 'SH', 5.6, 4.4],
      ],
      'line-opacity': 0.58,
    },
  });
  registerFilter(regionalCasingId, regionalFilter, options.excludeLoadedStates);

  map.addLayer({
    id: regionalLineId,
    type: 'line',
    source: sourceId,
    minzoom: 9,
    maxzoom: 11,
    filter: regionalFilter,
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: {
      'line-color': lineColorExpr,
      'line-width': [
        'interpolate',
        ['linear'],
        ['zoom'],
        9,
        ['match', ['get', 'road_type'], 'EXPRESSWAY', 4.0, 'NH', 3.2, 'SH', 2.5, 1.8],
        10.9,
        ['match', ['get', 'road_type'], 'EXPRESSWAY', 5.0, 'NH', 4.2, 'SH', 3.2, 2.4],
      ],
    },
  });
  registerFilter(regionalLineId, regionalFilter, options.excludeLoadedStates);
  interactiveLayers.push(regionalLineId);
  colorLayers.push(regionalLineId);

  // 4. Detailed view (z11+): Known solid, Prohibited crimson dashed, Not-known muted dashed
  const detailCasingId = `${sourceId}-detail-casing`;
  const detailKnownId = `${sourceId}-detail-known`;
  const detailProhibitedId = `${sourceId}-detail-prohibited`;
  const detailUnknownId = `${sourceId}-detail-unknown`;

  map.addLayer({
    id: detailCasingId,
    type: 'line',
    source: sourceId,
    minzoom: 11,
    filter: ['!=', ['get', 'road_type'], 'UNKNOWN'],
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: {
      'line-color': '#1f2937',
      'line-width': [
        'interpolate',
        ['linear'],
        ['zoom'],
        11,
        ['match', ['get', 'road_type'], 'EXPRESSWAY', 8.2, 'NH', 7.2, 'SH', 6.2, 5.0],
        12,
        ['match', ['get', 'road_type'], 'EXPRESSWAY', 8.6, 'NH', 7.6, 'SH', 6.6, 5.5],
        15,
        ['match', ['get', 'road_type'], 'EXPRESSWAY', 12.6, 'NH', 11.4, 'SH', 10.0, 8.6],
      ],
      'line-opacity': 0.62,
    },
  });
  registerFilter(detailCasingId, ['!=', ['get', 'road_type'], 'UNKNOWN'], options.excludeLoadedStates);

  map.addLayer({
    id: detailKnownId,
    type: 'line',
    source: sourceId,
    minzoom: 11,
    filter: ['==', statusExprFor(initialVehicle), 'known'] as unknown as FilterSpecification,
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: {
      'line-color': lineColorExpr,
      'line-width': [
        'interpolate',
        ['linear'],
        ['zoom'],
        11,
        ['match', ['get', 'road_type'], 'EXPRESSWAY', 5.6, 'NH', 4.8, 'SH', 4.0, 3.2],
        12,
        ['match', ['get', 'road_type'], 'EXPRESSWAY', 6.2, 'NH', 5.5, 'SH', 4.8, 4.0],
        15,
        ['match', ['get', 'road_type'], 'EXPRESSWAY', 9.8, 'NH', 9.0, 'SH', 7.8, 6.4],
      ],
    },
  });
  registerFilter(detailKnownId, ['all'], options.excludeLoadedStates, 'known');
  interactiveLayers.push(detailKnownId);
  colorLayers.push(detailKnownId);

  map.addLayer({
    id: detailProhibitedId,
    type: 'line',
    source: sourceId,
    minzoom: 11,
    filter: ['==', statusExprFor(initialVehicle), 'prohibited'] as unknown as FilterSpecification,
    layout: { 'line-cap': 'butt', 'line-join': 'round' },
    paint: {
      'line-color': PROHIBITED_CRIMSON,
      'line-dasharray': [3.0, 1.6],
      'line-width': [
        'interpolate',
        ['linear'],
        ['zoom'],
        11,
        ['match', ['get', 'road_type'], 'EXPRESSWAY', 5.6, 'NH', 4.6, 3.6],
        15,
        ['match', ['get', 'road_type'], 'EXPRESSWAY', 8.8, 'NH', 7.4, 5.6],
      ],
      'line-opacity': 0.96,
    },
  });
  registerFilter(detailProhibitedId, ['all'], options.excludeLoadedStates, 'prohibited');
  interactiveLayers.push(detailProhibitedId);

  // Option A: Soften UNKNOWN ramps/roundabouts as quiet thin connector lines; no screaming dashed warning
  map.addLayer({
    id: detailUnknownId,
    type: 'line',
    source: sourceId,
    minzoom: 11,
    filter: ['==', statusExprFor(initialVehicle), 'not_known'] as unknown as FilterSpecification,
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: {
      'line-color': '#94a3b8',
      'line-width': [
        'interpolate',
        ['linear'],
        ['zoom'],
        11,
        ['match', ['get', 'road_type'], 'EXPRESSWAY', 3.4, 'NH', 3.0, 'SH', 2.4, 1.8],
        15,
        ['match', ['get', 'road_type'], 'EXPRESSWAY', 5.2, 'NH', 4.6, 'SH', 3.8, 2.8],
      ],
      'line-opacity': 0.65,
    },
  });
  registerFilter(detailUnknownId, ['all'], options.excludeLoadedStates, 'not_known');
  interactiveLayers.push(detailUnknownId);

  // Road ref text labels (z7.5+)
  const refLabelFilter: FilterSpecification = ['has', 'ref'];
  const refLabelId = `${sourceId}-ref-labels`;
  map.addLayer({
    id: refLabelId,
    type: 'symbol',
    source: sourceId,
    minzoom: options.includeOverview ? 7.5 : 8,
    filter: refLabelFilter,
    layout: {
      'symbol-placement': 'line',
      'symbol-spacing': 320,
      'text-field': ['get', 'ref'],
      'text-font': ['Noto Sans Bold'],
      'text-size': ['interpolate', ['linear'], ['zoom'], 7.5, 10, 13, 12],
      'text-optional': true,
      'text-padding': 6,
      'symbol-sort-key': 8,
    },
    paint: {
      'text-color': '#1e242b',
      'text-halo-color': '#ffffff',
      'text-halo-width': 1.8,
    },
  });
  registerFilter(refLabelId, refLabelFilter, options.excludeLoadedStates);

  // 5. Speed Limit Shield Symbols (z11+ line-placed; z3.5–z11 use crisp Point anchors from speed_shields.geojson)
  const shieldDetailKnownId = `${sourceId}-shields-detail-known`;
  map.addLayer({
    id: shieldDetailKnownId,
    type: 'symbol',
    source: sourceId,
    minzoom: 11,
    filter: ['==', statusExprFor(initialVehicle), 'known'] as unknown as FilterSpecification,
    layout: {
      'symbol-placement': 'line',
      'symbol-spacing': 350,
      'icon-image': shieldIconExpr,
      'icon-size': 0.85,
      'icon-padding': 8,
      'icon-allow-overlap': false,
      'icon-ignore-placement': false,
      'icon-rotation-alignment': 'viewport',
      'symbol-sort-key': ['match', ['get', 'road_type'], 'EXPRESSWAY', 1, 'NH', 2, 'SH', 3, 4],
    },
  });
  registerFilter(shieldDetailKnownId, ['all'], options.excludeLoadedStates, 'known');
  shieldLayers.push(shieldDetailKnownId);

  const shieldDetailProhibitedId = `${sourceId}-shields-detail-prohibited`;
  map.addLayer({
    id: shieldDetailProhibitedId,
    type: 'symbol',
    source: sourceId,
    minzoom: 11,
    filter: ['==', statusExprFor(initialVehicle), 'prohibited'] as unknown as FilterSpecification,
    layout: {
      'symbol-placement': 'line',
      'symbol-spacing': 150,
      'icon-image': 'shield-prohibited',
      'icon-size': 0.86,
      'icon-padding': 8,
      'icon-allow-overlap': false,
      'icon-ignore-placement': false,
      'icon-rotation-alignment': 'viewport',
      'symbol-sort-key': 0,
    },
  });
  registerFilter(shieldDetailProhibitedId, ['all'], options.excludeLoadedStates, 'prohibited');

  // Option A: Never show '?' badges on UNKNOWN non-carriageway ramps/roundabouts
  const shieldDetailUnknownId = `${sourceId}-shields-detail-unknown`;
  const unknownShieldBaseFilter: FilterSpecification = ['!=', ['get', 'road_type'], 'UNKNOWN'];
  map.addLayer({
    id: shieldDetailUnknownId,
    type: 'symbol',
    source: sourceId,
    minzoom: 11,
    filter: combineFilters(
      unknownShieldBaseFilter,
      ['==', statusExprFor(initialVehicle), 'not_known'] as unknown as FilterSpecification
    ),
    layout: {
      'symbol-placement': 'line',
      'symbol-spacing': 350,
      'icon-image': 'shield-unknown',
      'icon-size': 0.76,
      'icon-padding': 8,
      'icon-allow-overlap': false,
      'icon-ignore-placement': false,
      'icon-rotation-alignment': 'viewport',
      'symbol-sort-key': 10,
    },
  });
  registerFilter(shieldDetailUnknownId, unknownShieldBaseFilter, options.excludeLoadedStates, 'not_known');

  return { managed, interactiveLayers, colorLayers, shieldLayers, schoolCasingLayers };
}

function updateZoomTierHud(zoom: number, zoomValueEl: HTMLElement | null, zoomDescEl: HTMLElement | null): void {
  if (zoomValueEl) {
    zoomValueEl.textContent = `z${zoom.toFixed(1)}`;
  }
  if (zoomDescEl) {
    if (zoom < 6) {
      zoomDescEl.textContent = 'Country view: Expressways & NH';
    } else if (zoom < 9) {
      zoomDescEl.textContent = 'Corridor view: Expressways, NH & SH';
    } else if (zoom < 11) {
      zoomDescEl.textContent = 'Regional view: Small/Other/MDR & School Zones';
    } else {
      zoomDescEl.textContent = 'Local detail: All roads, limits & School Zones';
    }
  }
}

function updateVehicleUiLabels(vehicle: VehicleClass): void {
  const isBike = vehicle === 'bike';
  const badgeText = isBike ? 'Bike (2W)' : 'Car (M1)';

  const filterBadge = document.getElementById('filter-vehicle-badge');
  if (filterBadge) filterBadge.textContent = badgeText;

  const legendBadge = document.getElementById('legend-vehicle-badge');
  if (legendBadge) legendBadge.textContent = badgeText;

  const legendKnown = document.getElementById('legend-known-text');
  if (legendKnown) {
    legendKnown.textContent = isBike
      ? 'Verified speed limit (km/h, Bike / 2W)'
      : 'Verified speed limit (km/h, Car / M1)';
  }

  const legendProhibited = document.getElementById('legend-prohibited-item');
  if (legendProhibited) legendProhibited.hidden = !isBike;

  const prohibitedFilter = document.getElementById('prohibited-filter-option');
  if (prohibitedFilter) prohibitedFilter.hidden = !isBike;
}

async function bootstrap(): Promise<void> {
  const mapContainer = document.getElementById('map-canvas');
  if (!mapContainer) return;

  const loadingBar = document.getElementById('map-loading-bar');
  const liveStatusPill = document.getElementById('live-status-pill');
  const setLiveStatus = (text: string) => {
    if (liveStatusPill) liveStatusPill.textContent = text;
  };
  const tileFallbackBadge = document.getElementById('tile-fallback-badge');
  const zoomValueEl = document.getElementById('zoom-value');
  const zoomDescEl = document.getElementById('zoom-desc');
  const hoverCardEl = document.getElementById('hover-card');
  const inspectorBodyEl = document.getElementById('inspector-body');
  const clearSelectionBtn = document.getElementById('clear-selection-btn') as HTMLButtonElement | null;

  const stateSelect = document.getElementById('state-select') as HTMLSelectElement | null;
  const jumpForm = document.getElementById('jump-form') as HTMLFormElement | null;
  const roadSearchInput = document.getElementById('road-search') as HTMLInputElement | null;
  const roadSuggestions = document.getElementById('road-suggestions') as HTMLDataListElement | null;
  const searchFeedback = document.getElementById('search-feedback');
  const schoolZonesToggle = document.getElementById('school-zones-toggle') as HTMLInputElement | null;

  const map = new maplibregl.Map({
    container: mapContainer,
    style: createAtlasBaseStyle({
      countryUrl: new URL('./data/india_boundary_soi.geojson', window.location.href).href,
      statesUrl: new URL('./data/india_states_soi.geojson', window.location.href).href,
    }),
    center: INDIA_VIEWPORT.center,
    zoom: INDIA_VIEWPORT.zoom,
    minZoom: 3.5,
    maxZoom: 18,
    pitch: 0,
    maxPitch: 0,
    bearing: 0,
    pitchWithRotate: false,
    dragRotate: false,
    touchPitch: false,
    maxBounds: [
      [56, 0],
      [110, 44],
    ],
    fadeDuration: 120,
    attributionControl: { compact: true },
  });

  // Google Maps–like silky exponential scroll, pinch & inertial pan tuning
  map.scrollZoom.setWheelZoomRate(1 / 260);
  map.scrollZoom.setZoomRate(1 / 65);
  map.dragPan.enable({ linearity: 0.25, deceleration: 2200 });
  map.doubleClickZoom.enable();
  map.keyboard.enable();

  // Defensive dynamic icon generator so no numeric speed limit shield ever renders blank
  map.on('styleimagemissing', (evt) => {
    const m = /^shield-(\d+)$/.exec(evt.id);
    if (m) {
      ensureSpeedShield(map, Number(m[1]));
    }
  });

  // Strictly enforce flat classic 2D road map across pointer, touch, and keyboard controls
  map.touchZoomRotate.disableRotation();
  map.addControl(new maplibregl.NavigationControl({ showCompass: true }), 'top-right');
  map.addControl(new maplibregl.ScaleControl({ maxWidth: 120, unit: 'metric' }), 'bottom-right');

  let tileProbeChecked = false;
  let osmTileErrors = 0;
  map.on('error', (evt: maplibregl.ErrorEvent & { sourceId?: string }) => {
    if (evt?.sourceId !== 'osm-tiles') return;
    const msg = String(evt?.error?.message ?? '');
    if (msg.toLowerCase().includes('abort')) return;
    osmTileErrors += 1;
    if (osmTileErrors >= 6 && !tileProbeChecked && tileFallbackBadge) {
      tileProbeChecked = true;
      fetch('https://tile.openstreetmap.org/4/11/7.png', { mode: 'no-cors' })
        .then(() => {
          tileFallbackBadge.hidden = true;
        })
        .catch(() => {
          tileFallbackBadge.hidden = false;
        });
    }
  });

  updateZoomTierHud(map.getZoom(), zoomValueEl, zoomDescEl);
  map.on('zoom', () => {
    updateZoomTierHud(map.getZoom(), zoomValueEl, zoomDescEl);
  });

  const shieldAnchorsPromise = fetch(
    new URL('./data/speed_shields.geojson', window.location.href).href
  )
    .then((r) => (r.ok ? r.json() : { type: 'FeatureCollection', features: [] }))
    .catch(() => ({ type: 'FeatureCollection', features: [] })) as Promise<GeoJSON.FeatureCollection>;

  const liveRulesPromise = Promise.all([
    fetch('./data/rules/india_national_rules.json').then((r) => (r.ok ? r.json() : null)).catch(() => null),
    fetch('./data/rules/india_states_rules.json').then((r) => (r.ok ? r.json() : null)).catch(() => null),
    fetch('./data/rules/india_expressways.json').then((r) => (r.ok ? r.json() : null)).catch(() => null),
  ]) as Promise<[NationalRules | null, StatesRulesFile | null, ExpresswaysFile | null]>;

  const dataPromise = loadAtlasData();
  const stateDetailLoader = createStateDetailLoader();

  // Stats, Rules & Schema Dialog (attach immediately, independent of map tile/WebGL load)
  const statsDialog = document.getElementById('stats-dialog') as HTMLDialogElement | null;
  const openStatsBtn = document.getElementById('open-stats-btn') as HTMLButtonElement | null;
  if (statsDialog && openStatsBtn) {
    let dialogInitialized = false;
    openStatsBtn.addEventListener('click', async () => {
      const data = await dataPromise;
      if (!dialogInitialized) {
        const { initStatsDialog } = await import('./ui/statsDialog');
        await initStatsDialog(statsDialog, data.summary, data.rulesIndex);
        dialogInitialized = true;
      }
      statsDialog.showModal();
    });
  }

  const [atlasData, shieldAnchorsData, liveRules] = await Promise.all([
    dataPromise,
    shieldAnchorsPromise,
    liveRulesPromise,
    new Promise<void>((resolve) => {
      if (map.isStyleLoaded()) resolve();
      else map.once('style.load', () => resolve());
    }),
  ]);
  const [nationalRules, statesRulesFile, expresswaysRulesFile] = liveRules;
  setLiveStatus(`Ready · India Backbone loaded (${atlasData.indiaMajor.features.length.toLocaleString()} corridors)`);

  registerSpeedShields(map, atlasData.uniqueLimits);
  for (const lim of atlasData.uniqueLimits) {
    ensureSpeedShield(map, lim);
  }

  // Filters state
  const filterState: FilterState = {
    vehicleClass: 'car',
    speedStatus: 'all',
    roadTypes: new Set(['EXPRESSWAY', 'NH', 'SH', 'OTHER']),
    showSchoolZones: true,
  };
  updateVehicleUiLabels(filterState.vehicleClass);

  const pmTilesUrl = await detectPmTilesUrl();
  if (pmTilesUrl) {
    map.addSource('india-major', {
      type: 'vector',
      url: pmTilesUrl,
    });
    setLiveStatus('Ready · PMTiles vector tiles loaded');
  } else {
    map.addSource('india-major', {
      type: 'geojson',
      data: atlasData.indiaMajor,
      tolerance: 0.4,
    });
  }

  const majorBuild = addAtlasRoadLayers(
    map,
    'india-major',
    { includeOverview: true, excludeLoadedStates: true },
    filterState.vehicleClass
  );

  const managedLayers: LayerSpecMeta[] = [...majorBuild.managed];
  const interactiveLayers: string[] = [...majorBuild.interactiveLayers];
  const colorLayers: string[] = [...majorBuild.colorLayers];
  const shieldLayers: string[] = [...majorBuild.shieldLayers];
  const schoolCasingLayers: string[] = [...majorBuild.schoolCasingLayers];
  const mountedStates = new Set<string>();
  const excludedMajorStateCodes: string[] = [];

  // Crisp, evenly spaced Point-based speed shields for z3.5–z11 (separate Car & Bike layers for instant 0ms toggle)
  const carShieldAnchorLayerIds: string[] = [];
  const bikeShieldAnchorLayerIds: string[] = [];
  const managedShieldAnchorMeta: { layerId: string; baseFilter: FilterSpecification; vehicle: VehicleClass }[] = [];

  if (Array.isArray(shieldAnchorsData.features) && shieldAnchorsData.features.length > 0) {
    for (const f of shieldAnchorsData.features) {
      const p = (f.properties ?? {}) as Record<string, unknown>;
      if (typeof p.speed_limit_kmh === 'number') ensureSpeedShield(map, p.speed_limit_kmh);
      if (typeof p.bike_limit_kmh === 'number') ensureSpeedShield(map, p.bike_limit_kmh);
    }

    map.addSource('speed-shields', {
      type: 'geojson',
      data: shieldAnchorsData,
    });

    const anchorSpecs: { suffix: string; minzoom: number; maxzoom: number; maxTier: number; iconSize: ExpressionSpecification; padding: number }[] = [
      {
        suffix: 't1',
        minzoom: 3.5,
        maxzoom: 6,
        maxTier: 1,
        iconSize: ['interpolate', ['linear'], ['zoom'], 3.5, 0.54, 6, 0.72] as unknown as ExpressionSpecification,
        padding: 4,
      },
      {
        suffix: 't2',
        minzoom: 6,
        maxzoom: 8,
        maxTier: 2,
        iconSize: ['interpolate', ['linear'], ['zoom'], 6, 0.68, 8, 0.78] as unknown as ExpressionSpecification,
        padding: 5,
      },
      {
        suffix: 't3',
        minzoom: 8,
        maxzoom: 11,
        maxTier: 3,
        iconSize: ['interpolate', ['linear'], ['zoom'], 8, 0.74, 10.9, 0.84] as unknown as ExpressionSpecification,
        padding: 4,
      },
    ];

    for (const vehicle of ['car', 'bike'] as const) {
      const targetList = vehicle === 'car' ? carShieldAnchorLayerIds : bikeShieldAnchorLayerIds;
      const vStatusExpr = statusExprFor(vehicle);
      const vIconExpr = shieldIconExprFor(vehicle);

      for (const spec of anchorSpecs) {
        const layerId = `speed-shields-${vehicle}-${spec.suffix}`;
        const labelLayerId = `speed-shields-label-${vehicle}-${spec.suffix}`;
        const baseTierFilter: FilterSpecification = ['<=', ['get', 'tier'], spec.maxTier];
        // Optional text label layer placed FIRST (lower collision priority so shields ALWAYS win!)
        map.addLayer({
          id: labelLayerId,
          type: 'symbol',
          source: 'speed-shields',
          minzoom: spec.minzoom,
          maxzoom: spec.maxzoom,
          filter: combineFilters(
            baseTierFilter,
            ['in', vStatusExpr, ['literal', ['known', 'prohibited']]] as unknown as FilterSpecification
          ),
          layout: {
            visibility: filterState.vehicleClass === vehicle ? 'visible' : 'none',
            'symbol-placement': 'point',
            'text-field': ['coalesce', ['get', 'ref'], ''],
            'text-font': ['Noto Sans Bold'],
            'text-size': spec.maxTier === 1 ? 9.5 : 10,
            'text-offset': [0, 1.55],
            'text-anchor': 'top',
            'text-optional': true,
            'text-allow-overlap': false,
            'text-padding': 2,
          },
          paint: {
            'text-color': '#2b2620',
            'text-halo-color': '#faf6ec',
            'text-halo-width': 1.6,
          },
        });
        // Pure Canvas-rendered icon layer placed AFTER (highest collision priority, ZERO font dependency!)
        map.addLayer({
          id: layerId,
          type: 'symbol',
          source: 'speed-shields',
          minzoom: spec.minzoom,
          maxzoom: spec.maxzoom,
          filter: combineFilters(
            baseTierFilter,
            ['in', vStatusExpr, ['literal', ['known', 'prohibited']]] as unknown as FilterSpecification
          ),
          layout: {
            visibility: filterState.vehicleClass === vehicle ? 'visible' : 'none',
            'symbol-placement': 'point',
            'icon-image': vIconExpr,
            'icon-size': spec.iconSize,
            'icon-padding': spec.padding,
            'icon-allow-overlap': false,
            'icon-ignore-placement': false,
            'symbol-sort-key': ['match', ['get', 'road_type'], 'EXPRESSWAY', 1, 'NH', 2, 'SH', 3, 4],
          },
        });
        managedShieldAnchorMeta.push({ layerId: labelLayerId, baseFilter: baseTierFilter, vehicle });
        managedShieldAnchorMeta.push({ layerId, baseFilter: baseTierFilter, vehicle });
        targetList.push(labelLayerId, layerId);
        interactiveLayers.push(layerId);
      }
    }
  }

  const shieldAnchorLayerIds: string[] = [...carShieldAnchorLayerIds, ...bikeShieldAnchorLayerIds];

  // Optional School Zones GeoJSON overlay (z9+)
  const schoolOverlayLayers: string[] = [];
  if (atlasData.schoolZones.features.length > 0) {
    map.addSource('school-zones', {
      type: 'geojson',
      data: atlasData.schoolZones,
    });

    map.addLayer({
      id: 'school-zones-lines',
      type: 'line',
      source: 'school-zones',
      minzoom: 9,
      filter: ['in', ['geometry-type'], ['literal', ['LineString', 'MultiLineString']]],
      layout: { 'line-cap': 'round', 'line-join': 'round', visibility: 'visible' },
      paint: {
        'line-color': '#d97706',
        'line-width': ['interpolate', ['linear'], ['zoom'], 9, 5, 14, 9],
        'line-opacity': 0.72,
      },
    });
    schoolOverlayLayers.push('school-zones-lines');

    map.addLayer({
      id: 'school-zones-points',
      type: 'symbol',
      source: 'school-zones',
      minzoom: 9,
      filter: ['==', ['geometry-type'], 'Point'],
      layout: {
        'icon-image': 'school-zone-badge',
        'icon-size': ['interpolate', ['linear'], ['zoom'], 9, 0.72, 13, 0.92],
        'icon-allow-overlap': false,
        'icon-padding': 4,
        visibility: 'visible',
      },
    });
    schoolOverlayLayers.push('school-zones-points');
  }

  if (loadingBar) {
    if (atlasData.indiaMajor.features.length === 0) {
      loadingBar.textContent = 'No road GeoJSON loaded yet — awaiting database sync.';
    } else {
      loadingBar.hidden = true;
    }
  }

  // Track search entries across national major corridors + lazy-loaded states
  const searchEntries: SearchEntry[] = [...atlasData.searchEntries];
  const seenSearchLabels = new Set(searchEntries.map((e) => e.label.toLowerCase()));

  const appendSuggestions = (newEntries: SearchEntry[]) => {
    if (!roadSuggestions) return;
    const frag = document.createDocumentFragment();
    for (const entry of newEntries) {
      if (seenSearchLabels.has(entry.label.toLowerCase())) continue;
      seenSearchLabels.add(entry.label.toLowerCase());
      searchEntries.push(entry);
      if (roadSuggestions.childElementCount < 350) {
        const opt = document.createElement('option');
        opt.value = entry.label;
        frag.appendChild(opt);
      }
    }
    if (frag.childElementCount > 0) {
      roadSuggestions.appendChild(frag);
    }
  };

  if (roadSuggestions) {
    const frag = document.createDocumentFragment();
    for (const entry of searchEntries.slice(0, 250)) {
      const opt = document.createElement('option');
      opt.value = entry.label;
      frag.appendChild(opt);
    }
    roadSuggestions.appendChild(frag);
  }

  const applyFilters = () => {
    const userClauses = buildUserFilter(filterState);
    const statusExpr = statusExprFor(filterState.vehicleClass);
    const excludeClause: FilterSpecification | null =
      excludedMajorStateCodes.length > 0
        ? ['!', ['in', ['get', 'state_code'], ['literal', excludedMajorStateCodes]]]
        : null;

    for (const { layerId, baseFilter, excludeLoadedStates, statusKind } of managedLayers) {
      let statusClause: FilterSpecification | null = null;
      if (statusKind === 'known') {
        statusClause =
          layerId.includes('-shields-detail-known')
            ? (['==', statusExpr, 'known'] as unknown as FilterSpecification)
            : (['in', statusExpr, ['literal', ['known', 'prohibited']]] as unknown as FilterSpecification);
      } else if (statusKind === 'not_known') {
        statusClause = ['==', statusExpr, 'not_known'] as unknown as FilterSpecification;
      } else if (statusKind === 'prohibited') {
        statusClause = ['==', statusExpr, 'prohibited'] as unknown as FilterSpecification;
      }

      map.setFilter(
        layerId,
        combineFilters(baseFilter, statusClause, ...userClauses, excludeLoadedStates ? excludeClause : null)
      );
    }

    // Update dynamic vehicle paint & shield icon expressions
    const lineColorExpr = lineColorExprFor(filterState.vehicleClass);
    for (const layerId of colorLayers) {
      if (map.getLayer(layerId)) {
        map.setPaintProperty(layerId, 'line-color', lineColorExpr);
      }
    }
    const shieldIconExpr = shieldIconExprFor(filterState.vehicleClass);
    for (const layerId of shieldLayers) {
      if (map.getLayer(layerId)) {
        map.setLayoutProperty(layerId, 'icon-image', shieldIconExpr);
      }
    }

    // Instant 0ms GPU visibility toggle for Car (M1) vs Bike (2W) point shields
    for (const meta of managedShieldAnchorMeta) {
      if (!map.getLayer(meta.layerId)) continue;
      const isActiveVehicle = meta.vehicle === filterState.vehicleClass;
      map.setLayoutProperty(meta.layerId, 'visibility', isActiveVehicle ? 'visible' : 'none');
      if (isActiveVehicle) {
        const vStatusClause: FilterSpecification = ['in', statusExpr, ['literal', ['known', 'prohibited']]] as unknown as FilterSpecification;
        map.setFilter(meta.layerId, combineFilters(meta.baseFilter, vStatusClause, ...userClauses));
      }
    }

    // Toggle School Zone layers visibility
    const schoolVis = filterState.showSchoolZones ? 'visible' : 'none';
    for (const layerId of [...schoolCasingLayers, ...schoolOverlayLayers]) {
      if (map.getLayer(layerId)) {
        map.setLayoutProperty(layerId, 'visibility', schoolVis);
      }
    }
  };

  // Always keep point speed-limit shields & school-zone badges on TOP of lazy-loaded state road lines
  const keepOverlaysOnTop = () => {
    for (const layerId of [...schoolOverlayLayers, ...shieldAnchorLayerIds]) {
      if (map.getLayer(layerId)) {
        map.moveLayer(layerId);
      }
    }
  };

  // Track last selected/hovered road props so toggling Car <-> Bike refreshes UI live
  let hovered: SelectedRef | null = null;
  let selected: SelectedRef | null = null;
  let lastSelectedProps: RoadProperties | null = null;
  let lastSelectedSchool: SchoolZoneProperties | null = null;

  const refreshInspector = () => {
    if (!inspectorBodyEl || !clearSelectionBtn) return;
    if (lastSelectedSchool) {
      renderSchoolZoneInspector(inspectorBodyEl, clearSelectionBtn, lastSelectedSchool);
      return;
    }
    const stateRule = lastSelectedProps
      ? findStateRuleForSegment(atlasData.rulesIndex, lastSelectedProps.state, lastSelectedProps.state_code)
      : null;
    renderInspector(
      inspectorBodyEl,
      clearSelectionBtn,
      lastSelectedProps,
      stateRule,
      atlasData.rulesIndex?.nationalBaseline ?? null,
      filterState.vehicleClass
    );
  };

  // Vehicle segmented toggle (Car M1 | Bike 2W)
  const vehicleBtns = Array.from(document.querySelectorAll<HTMLButtonElement>('[data-vehicle]'));
  for (const btn of vehicleBtns) {
    btn.addEventListener('click', () => {
      const nextVehicle: VehicleClass = btn.dataset.vehicle === 'bike' ? 'bike' : 'car';
      if (filterState.vehicleClass === nextVehicle) return;
      filterState.vehicleClass = nextVehicle;

      for (const b of vehicleBtns) {
        const active = b === btn;
        b.classList.toggle('is-active', active);
        b.setAttribute('aria-pressed', String(active));
      }

      if (nextVehicle === 'car' && filterState.speedStatus === 'prohibited') {
        filterState.speedStatus = 'all';
        const allRadio = document.querySelector<HTMLInputElement>('input[name="speed-status"][value="all"]');
        if (allRadio) allRadio.checked = true;
      }

      updateVehicleUiLabels(nextVehicle);
      applyFilters();
      refreshInspector();
    });
  }

  for (const radio of document.querySelectorAll<HTMLInputElement>('input[name="speed-status"]')) {
    radio.addEventListener('change', () => {
      if (radio.checked && isSpeedStatusFilter(radio.value)) {
        filterState.speedStatus = radio.value;
        applyFilters();
      }
    });
  }

  for (const checkbox of document.querySelectorAll<HTMLInputElement>('input[name="road-type"]')) {
    checkbox.addEventListener('change', () => {
      if (!isRoadClassFilter(checkbox.value)) return;
      if (checkbox.checked) filterState.roadTypes.add(checkbox.value);
      else filterState.roadTypes.delete(checkbox.value);
      applyFilters();
    });
  }

  if (schoolZonesToggle) {
    schoolZonesToggle.addEventListener('change', () => {
      filterState.showSchoolZones = schoolZonesToggle.checked;
      applyFilters();
    });
  }

  // Lazy-load and mount per-state GeoJSON (`data/states/<ISO>.geojson`) without flicker
  const stateMountPromises = new Map<string, Promise<boolean>>();

  const ensureStateLoaded = async (rawStateCode: string | null | undefined): Promise<boolean> => {
    if (!rawStateCode) return false;
    const stateCode = rawStateCode.trim().toUpperCase();
    if (!stateCode || stateCode === 'INDIA') return false;
    if (mountedStates.has(stateCode)) return true;

    const existingMount = stateMountPromises.get(stateCode);
    if (existingMount) return existingMount;

    const task = (async (): Promise<boolean> => {
      const loaded = await stateDetailLoader.loadState(stateCode);
      if (!loaded || loaded.collection.features.length === 0) return false;

      for (const lim of loaded.uniqueLimits) {
        ensureSpeedShield(map, lim);
      }

      const sourceId = `state-${stateCode}`;
      if (!map.getSource(sourceId)) {
        map.addSource(sourceId, {
          type: 'geojson',
          data: loaded.collection,
          tolerance: 0.35,
        });

        const built = addAtlasRoadLayers(
          map,
          sourceId,
          { includeOverview: false, excludeLoadedStates: false },
          filterState.vehicleClass
        );
        managedLayers.push(...built.managed);
        interactiveLayers.unshift(...built.interactiveLayers);
        colorLayers.push(...built.colorLayers);
        shieldLayers.push(...built.shieldLayers);
        schoolCasingLayers.push(...built.schoolCasingLayers);
      }

      mountedStates.add(stateCode);
      appendSuggestions(loaded.searchEntries);
      keepOverlaysOnTop();
      applyFilters();

      // Defer hiding india-major z6+ segments for this state until its tiles are ready
      const excludeFromMajor = () => {
        if (!excludedMajorStateCodes.includes(stateCode)) {
          excludedMajorStateCodes.push(stateCode);
          applyFilters();
        }
        map.triggerRepaint();
      };

      map.triggerRepaint();
      if (map.isSourceLoaded(sourceId)) {
        requestAnimationFrame(() => excludeFromMajor());
      } else {
        const onSourceData = (evt: { sourceId?: string; isSourceLoaded?: boolean }) => {
          if (evt.sourceId === sourceId && evt.isSourceLoaded) {
            map.off('sourcedata', onSourceData);
            requestAnimationFrame(() => excludeFromMajor());
          }
        };
        map.on('sourcedata', onSourceData);
      }

      return true;
    })();

    stateMountPromises.set(stateCode, task);
    try {
      return await task;
    } finally {
      stateMountPromises.delete(stateCode);
    }
  };

  // Delegated hover & click inspection across school zones, india-major, and mounted state sources
  const setHovered = (next: SelectedRef | null, props: RoadProperties | null, schoolProps: SchoolZoneProperties | null = null) => {
    if (hovered && hovered.kind === 'road' && (hovered.source !== next?.source || hovered.id !== next?.id)) {
      if (map.getSource(hovered.source)) {
        map.setFeatureState({ source: hovered.source, id: hovered.id }, { hover: false });
      }
    }
    hovered = next;
    if (hovered && hovered.kind === 'road' && map.getSource(hovered.source)) {
      map.setFeatureState({ source: hovered.source, id: hovered.id }, { hover: true });
      map.getCanvas().style.cursor = 'pointer';
    } else if (hovered && hovered.kind === 'school') {
      map.getCanvas().style.cursor = 'pointer';
    } else {
      map.getCanvas().style.cursor = '';
    }
    if (hoverCardEl) {
      if (schoolProps) {
        renderSchoolZoneHoverCard(hoverCardEl, schoolProps);
      } else {
        renderHoverCard(hoverCardEl, props, filterState.vehicleClass);
      }
    }
  };

  const setSelected = (next: SelectedRef | null, props: RoadProperties | null, schoolProps: SchoolZoneProperties | null = null) => {
    if (selected && selected.kind === 'road' && map.getSource(selected.source)) {
      map.setFeatureState({ source: selected.source, id: selected.id }, { selected: false });
    }
    selected = next;
    lastSelectedProps = props;
    lastSelectedSchool = schoolProps;
    if (selected && selected.kind === 'road' && map.getSource(selected.source)) {
      map.setFeatureState({ source: selected.source, id: selected.id }, { selected: true });
    }
    refreshInspector();
  };

  if (clearSelectionBtn) {
    clearSelectionBtn.addEventListener('click', () => {
      setSelected(null, null, null);
    });
  }

  const queryTopSchoolZone = (point: maplibregl.Point) => {
    if (!filterState.showSchoolZones) return null;
    const activeSchoolLayers = schoolOverlayLayers.filter((id) => Boolean(map.getLayer(id)));
    if (activeSchoolLayers.length === 0) return null;
    const features = map.queryRenderedFeatures(point, { layers: activeSchoolLayers });
    return features[0] ?? null;
  };

  const queryTopRoadFeature = (point: maplibregl.Point) => {
    const activeLayers = interactiveLayers.filter((id) => Boolean(map.getLayer(id)));
    if (activeLayers.length === 0) return null;
    const features = map.queryRenderedFeatures(point, { layers: activeLayers });
    return features.find((f) => f.id !== undefined) ?? null;
  };

  const toSchoolProps = (raw: Record<string, unknown>): SchoolZoneProperties => ({
    name: raw.name ? String(raw.name) : null,
    state_code: raw.state_code ? String(raw.state_code) : null,
    source: raw.source ? String(raw.source) : null,
    school_zone_limit_kmh:
      typeof raw.school_zone_limit_kmh === 'number' && Number.isFinite(raw.school_zone_limit_kmh)
        ? Math.round(raw.school_zone_limit_kmh)
        : null,
    school_zone_note: raw.school_zone_note ? String(raw.school_zone_note) : null,
    school_zone_status: raw.school_zone_status ? String(raw.school_zone_status) : null,
  });

  map.on('mousemove', (e) => {
    const schoolFeat = queryTopSchoolZone(e.point);
    if (schoolFeat) {
      setHovered(
        { source: 'school-zones', id: schoolFeat.id ?? 'school', kind: 'school' },
        null,
        toSchoolProps((schoolFeat.properties ?? {}) as Record<string, unknown>)
      );
      return;
    }
    const feat = queryTopRoadFeature(e.point);
    if (!feat || feat.id === undefined) {
      setHovered(null, null, null);
      return;
    }
    setHovered(
      { source: feat.source, id: feat.id, kind: 'road' },
      toRoadProperties((feat.properties ?? {}) as Record<string, unknown>, String(feat.id)),
      null
    );
  });

  map.getCanvas().addEventListener('mouseleave', () => {
    setHovered(null, null, null);
  });

  map.on('click', (e) => {
    const schoolFeat = queryTopSchoolZone(e.point);
    if (schoolFeat) {
      setSelected(
        { source: 'school-zones', id: schoolFeat.id ?? 'school', kind: 'school' },
        null,
        toSchoolProps((schoolFeat.properties ?? {}) as Record<string, unknown>)
      );
      return;
    }
    const feat = queryTopRoadFeature(e.point);
    if (!feat || feat.id === undefined) return;
    setSelected(
      { source: feat.source, id: feat.id, kind: 'road' },
      toRoadProperties((feat.properties ?? {}) as Record<string, unknown>, String(feat.id)),
      null
    );
  });

  // Auto lazy-load ALL states intersecting viewport smoothly when zoomed in to z5.5+
  const loadVisibleStatesIfZoomed = () => {
    if (map.getZoom() < 5.5) return;
    const b = map.getBounds();
    const viewportBounds: LngLatBoundsTuple = [
      [b.getWest(), b.getSouth()],
      [b.getEast(), b.getNorth()],
    ];
    const intersecting = findIntersectingStates(viewportBounds).slice(0, 8);
    for (const st of intersecting) {
      if (st.isoCode && !mountedStates.has(st.isoCode)) {
        void ensureStateLoaded(st.isoCode);
      }
    }
  };

  // Also preload nearby states on initial load when user starts panning/zooming
  map.on('zoomend', loadVisibleStatesIfZoomed);

  // Live All-India z9+ Overpass viewport sources & layers (100m+100m ground-level school corridors)
  map.addSource('live-roads', {
    type: 'geojson',
    data: { type: 'FeatureCollection', features: [] },
  });
  map.addLayer({
    id: 'live-roads-line',
    type: 'line',
    source: 'live-roads',
    minzoom: 9,
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: {
      'line-color': lineColorExprFor(filterState.vehicleClass),
      'line-width': ['interpolate', ['linear'], ['zoom'], 9, 2.0, 14, 5.2],
      'line-opacity': 0.85,
    },
  });
  colorLayers.push('live-roads-line');
  interactiveLayers.push('live-roads-line');

  map.addSource('live-school-corridors', {
    type: 'geojson',
    data: { type: 'FeatureCollection', features: [] },
  });
  map.addLayer({
    id: 'live-school-corridors-line',
    type: 'line',
    source: 'live-school-corridors',
    minzoom: 9,
    layout: { 'line-cap': 'round', 'line-join': 'round', visibility: 'visible' },
    paint: {
      'line-color': '#d97706',
      'line-width': ['interpolate', ['linear'], ['zoom'], 9, 6, 14, 12],
      'line-opacity': 0.82,
    },
  });
  schoolOverlayLayers.push('live-school-corridors-line');

  map.addSource('live-school-points', {
    type: 'geojson',
    data: { type: 'FeatureCollection', features: [] },
  });
  map.addLayer({
    id: 'live-school-points-layer',
    type: 'symbol',
    source: 'live-school-points',
    minzoom: 9,
    layout: {
      'icon-image': 'school-zone-badge',
      'icon-size': ['interpolate', ['linear'], ['zoom'], 9, 0.72, 13, 0.92],
      'icon-allow-overlap': false,
      'icon-padding': 4,
      visibility: 'visible',
    },
  });
  schoolOverlayLayers.push('live-school-points-layer');

  let liveDebounceTimer: number | null = null;
  let liveSeq = 0;
  const scheduleLiveViewportFetch = () => {
    if (map.getZoom() < 9) return;
    if (liveDebounceTimer !== null) window.clearTimeout(liveDebounceTimer);
    liveDebounceTimer = window.setTimeout(async () => {
      const mySeq = ++liveSeq;
      const b = map.getBounds();
      setLiveStatus('Fetching local roads & school zones for viewport…');
      try {
        const res = await fetchLiveViewport(
          b.getSouth(),
          b.getWest(),
          b.getNorth(),
          b.getEast(),
          filterState.showSchoolZones,
          nationalRules,
          statesRulesFile,
          expresswaysRulesFile
        );
        if (mySeq !== liveSeq) return;
        (map.getSource('live-roads') as maplibregl.GeoJSONSource | undefined)?.setData(res.roads);
        (map.getSource('live-school-corridors') as maplibregl.GeoJSONSource | undefined)?.setData(res.schoolCorridors);
        (map.getSource('live-school-points') as maplibregl.GeoJSONSource | undefined)?.setData(res.schoolPoints);
        setLiveStatus(`Loaded ${res.roadCount} roads, ${res.schoolCount} school zones (${res.stateIso})`);
      } catch {
        if (mySeq !== liveSeq) return;
        setLiveStatus('Live Overpass busy — showing cached India dataset');
      }
    }, 600);
  };

  map.on('moveend', loadVisibleStatesIfZoomed);
  map.on('moveend', scheduleLiveViewportFetch);

  // State quick-jump
  const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const jumpToViewport = (center: [number, number], zoom: number) => {
    map.easeTo({
      center,
      zoom,
      pitch: 0,
      bearing: 0,
      duration: prefersReducedMotion ? 0 : 450,
    });
  };

  if (stateSelect) {
    stateSelect.addEventListener('change', () => {
      const vp = STATE_VIEWPORTS[stateSelect.value] ?? findStateByQuery(stateSelect.value);
      if (vp) {
        jumpToViewport(vp.center, vp.zoom);
        if (vp.isoCode) {
          void ensureStateLoaded(vp.isoCode);
        }
        if (searchFeedback) searchFeedback.textContent = `Jumped to ${vp.label}`;
      }
    });
  }

  // Road & State search (lazy-loads target state detail seamlessly when needed)
  // Quick keyboard shortcuts: '0' resets India overview, 'Escape' clears selected road
  window.addEventListener('keydown', (evt) => {
    const tag = (evt.target as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    if (evt.key === '0') {
      if (stateSelect) stateSelect.value = 'india';
      jumpToViewport(INDIA_VIEWPORT.center, INDIA_VIEWPORT.zoom);
      if (searchFeedback) searchFeedback.textContent = 'Reset to India Overview';
    } else if (evt.key === 'Escape' && selected) {
      setSelected(null, null, null);
    }
  });

  if (jumpForm && roadSearchInput) {
    jumpForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const rawQuery = roadSearchInput.value.trim();
      const query = rawQuery.toLowerCase();
      if (!query) {
        if (stateSelect) {
          const vp = STATE_VIEWPORTS[stateSelect.value];
          if (vp) {
            jumpToViewport(vp.center, vp.zoom);
            if (vp.isoCode) void ensureStateLoaded(vp.isoCode);
          }
        }
        return;
      }

      // 1. Direct State / UT match
      const matchingState = findStateByQuery(query);
      if (matchingState) {
        if (stateSelect) stateSelect.value = matchingState.key;
        jumpToViewport(matchingState.center, matchingState.zoom);
        if (matchingState.isoCode) {
          void ensureStateLoaded(matchingState.isoCode);
        }
        if (searchFeedback) searchFeedback.textContent = `Jumped to ${matchingState.label}`;
        return;
      }

      // 2. If query mentions a state name/ISO alongside road query, preload that state first
      const mentionedState = ALL_STATES.find(
        (st) =>
          query.includes(st.label.toLowerCase()) ||
          (st.isoCode && query.includes(st.isoCode.toLowerCase())) ||
          (st.aliases ?? []).some((a) => query.includes(a.toLowerCase()))
      );
      if (mentionedState?.isoCode && !mountedStates.has(mentionedState.isoCode)) {
        await ensureStateLoaded(mentionedState.isoCode);
      }

      const findMatch = () => findSearchMatch(searchEntries, rawQuery);

      let match = findMatch();

      // 3. Fallback: if a specific state is currently selected or visible, load it and retry search
      if (!match && stateSelect && stateSelect.value !== 'india') {
        await ensureStateLoaded(stateSelect.value);
        match = findMatch();
      }

      if (match) {
        if (match.stateCode && stateSelect && STATE_VIEWPORTS[match.stateCode]) {
          stateSelect.value = match.stateCode;
        }
        if (match.stateCode) {
          void ensureStateLoaded(match.stateCode);
        }
        jumpToViewport(match.center, match.zoom);
        if (searchFeedback) searchFeedback.textContent = `Centered on ${match.label}`;
      } else if (searchFeedback) {
        searchFeedback.textContent = `No loaded corridor matched "${rawQuery}". Try selecting a state first to search local SH/Small roads.`;
      }
    });
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => void bootstrap(), { once: true });
} else {
  void bootstrap();
}
