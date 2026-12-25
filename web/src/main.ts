import 'maplibre-gl/dist/maplibre-gl.css';
import './styles/atlas.css';

import * as maplibregl from 'maplibre-gl';
import type { FilterSpecification, Map as MapLibreMap } from 'maplibre-gl';
import maplibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import {
  createStateDetailLoader,
  findSearchMatch,
  findStateRuleForSegment,
  loadAtlasData,
  type SearchEntry,
} from './data/loader.ts';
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
import type { FilterState, RoadProperties } from './types/atlas.ts';
import { renderHoverCard, renderInspector } from './ui/inspector.ts';
import { toRoadProperties } from './utils/format.ts';

maplibregl.setWorkerUrl(new URL(maplibreWorkerUrl, window.location.href).href);

type RoadClassFilter = 'EXPRESSWAY' | 'NH' | 'SH' | 'OTHER';
const SPEED_STATUS_FILTERS = new Set<FilterState['speedStatus']>(['all', 'known', 'not_known']);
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
] as unknown as maplibregl.ExpressionSpecification;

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
] as unknown as maplibregl.ExpressionSpecification;

function buildUserFilter(filters: FilterState): FilterSpecification[] {
  const clauses: FilterSpecification[] = [];

  if (filters.speedStatus !== 'all') {
    clauses.push(['==', ['get', 'speed_status'], filters.speedStatus]);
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

interface LayerSpecMeta {
  layerId: string;
  baseFilter: FilterSpecification;
  excludeLoadedStates: boolean;
}

interface RoadLayerBuildResult {
  managed: LayerSpecMeta[];
  interactiveLayers: string[];
}

function addAtlasRoadLayers(
  map: MapLibreMap,
  sourceId: string,
  options: { includeOverview: boolean; excludeLoadedStates: boolean }
): RoadLayerBuildResult {
  const managed: LayerSpecMeta[] = [];
  const interactiveLayers: string[] = [];
  const detailMinZoom = options.includeOverview ? 3 : 8;

  const registerFilter = (
    layerId: string,
    baseFilter: FilterSpecification,
    excludeLoadedStates: boolean
  ) => {
    managed.push({ layerId, baseFilter, excludeLoadedStates });
  };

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

  // 1. Country overview (z3 - z8): Expressways & NH only (india-major)
  if (options.includeOverview) {
    const overviewFilter: FilterSpecification = ['in', ['get', 'road_type'], ['literal', ['EXPRESSWAY', 'NH']]];
    const overviewCasingId = `${sourceId}-overview-casing`;
    const overviewLineId = `${sourceId}-overview-line`;

    map.addLayer({
      id: overviewCasingId,
      type: 'line',
      source: sourceId,
      minzoom: 3,
      maxzoom: 8,
      filter: overviewFilter,
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': '#ffffff',
        'line-width': ['interpolate', ['linear'], ['zoom'], 4, 2.4, 7.5, 4.6],
        'line-opacity': 0.85,
      },
    });
    registerFilter(overviewCasingId, overviewFilter, false);

    map.addLayer({
      id: overviewLineId,
      type: 'line',
      source: sourceId,
      minzoom: 3,
      maxzoom: 8,
      filter: overviewFilter,
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': [
          'case',
          ['==', ['get', 'speed_status'], 'not_known'],
          MUTED_CORRIDOR_COLORS,
          ROAD_LINE_COLORS,
        ],
        'line-width': [
          'interpolate',
          ['linear'],
          ['zoom'],
          4,
          ['match', ['get', 'road_type'], 'EXPRESSWAY', 2.0, 1.35],
          7.5,
          ['match', ['get', 'road_type'], 'EXPRESSWAY', 3.6, 2.7],
        ],
      },
    });
    registerFilter(overviewLineId, overviewFilter, false);
    interactiveLayers.push(overviewLineId);
  }

  // 2. Regional view (z8 - z11): Expressway + NH + SH + OTHER
  const regionalFilter: FilterSpecification = [
    'in',
    ['get', 'road_type'],
    ['literal', ['EXPRESSWAY', 'NH', 'SH', 'OTHER']],
  ];
  const regionalCasingId = `${sourceId}-regional-casing`;
  const regionalLineId = `${sourceId}-regional-line`;

  map.addLayer({
    id: regionalCasingId,
    type: 'line',
    source: sourceId,
    minzoom: 8,
    maxzoom: 11,
    filter: regionalFilter,
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: {
      'line-color': '#ffffff',
      'line-width': [
        'interpolate',
        ['linear'],
        ['zoom'],
        8,
        ['match', ['get', 'road_type'], 'EXPRESSWAY', 5.5, 'NH', 4.6, 3.6],
        10.9,
        ['match', ['get', 'road_type'], 'EXPRESSWAY', 7.5, 'NH', 6.4, 5.2],
      ],
      'line-opacity': 0.9,
    },
  });
  registerFilter(regionalCasingId, regionalFilter, options.excludeLoadedStates);

  map.addLayer({
    id: regionalLineId,
    type: 'line',
    source: sourceId,
    minzoom: 8,
    maxzoom: 11,
    filter: regionalFilter,
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: {
      'line-color': [
        'case',
        ['==', ['get', 'speed_status'], 'not_known'],
        MUTED_CORRIDOR_COLORS,
        ROAD_LINE_COLORS,
      ],
      'line-width': [
        'interpolate',
        ['linear'],
        ['zoom'],
        8,
        ['match', ['get', 'road_type'], 'EXPRESSWAY', 3.4, 'NH', 2.8, 2.0],
        10.9,
        ['match', ['get', 'road_type'], 'EXPRESSWAY', 5.0, 'NH', 4.2, 3.2],
      ],
    },
  });
  registerFilter(regionalLineId, regionalFilter, options.excludeLoadedStates);
  interactiveLayers.push(regionalLineId);

  // 3. Detailed view (z11+): Known solid roads + Not-known muted dashed roads
  const detailKnownFilter: FilterSpecification = ['==', ['get', 'speed_status'], 'known'];
  const detailUnknownFilter: FilterSpecification = ['==', ['get', 'speed_status'], 'not_known'];

  const detailCasingId = `${sourceId}-detail-casing`;
  const detailKnownId = `${sourceId}-detail-known`;
  const detailUnknownId = `${sourceId}-detail-unknown`;

  map.addLayer({
    id: detailCasingId,
    type: 'line',
    source: sourceId,
    minzoom: 11,
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: {
      'line-color': '#ffffff',
      'line-width': [
        'interpolate',
        ['linear'],
        ['zoom'],
        11,
        ['match', ['get', 'road_type'], 'EXPRESSWAY', 8.0, 'NH', 6.8, 'SH', 5.8, 4.8],
        15,
        ['match', ['get', 'road_type'], 'EXPRESSWAY', 12.0, 'NH', 10.5, 'SH', 9.0, 7.5],
      ],
      'line-opacity': 0.92,
    },
  });
  registerFilter(detailCasingId, ['all'], options.excludeLoadedStates);

  map.addLayer({
    id: detailKnownId,
    type: 'line',
    source: sourceId,
    minzoom: 11,
    filter: detailKnownFilter,
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: {
      'line-color': ROAD_LINE_COLORS,
      'line-width': [
        'interpolate',
        ['linear'],
        ['zoom'],
        11,
        ['match', ['get', 'road_type'], 'EXPRESSWAY', 5.4, 'NH', 4.5, 'SH', 3.6, 2.8],
        15,
        ['match', ['get', 'road_type'], 'EXPRESSWAY', 8.6, 'NH', 7.2, 'SH', 6.0, 4.8],
      ],
    },
  });
  registerFilter(detailKnownId, detailKnownFilter, options.excludeLoadedStates);
  interactiveLayers.push(detailKnownId);

  map.addLayer({
    id: detailUnknownId,
    type: 'line',
    source: sourceId,
    minzoom: 11,
    filter: detailUnknownFilter,
    layout: { 'line-cap': 'butt', 'line-join': 'round' },
    paint: {
      'line-color': '#7c8591',
      'line-dasharray': [2.5, 1.8],
      'line-width': [
        'interpolate',
        ['linear'],
        ['zoom'],
        11,
        ['match', ['get', 'road_type'], 'EXPRESSWAY', 4.4, 'NH', 3.8, 'SH', 3.2, 2.5],
        15,
        ['match', ['get', 'road_type'], 'EXPRESSWAY', 7.0, 'NH', 6.0, 'SH', 5.0, 4.0],
      ],
      'line-opacity': 0.9,
    },
  });
  registerFilter(detailUnknownId, detailUnknownFilter, options.excludeLoadedStates);
  interactiveLayers.push(detailUnknownId);

  // Road ref text labels (z7.5+, optional so speed shields keep priority)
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

  // 4. Speed Limit Shield Symbols (strictly decluttered per zoom tier)
  const shieldIconExpr = [
    'concat',
    'shield-',
    ['to-string', ['get', 'speed_limit_kmh']],
  ] as unknown as maplibregl.ExpressionSpecification;

  if (options.includeOverview) {
    const shieldOverviewFilter: FilterSpecification = [
      'all',
      ['in', ['get', 'road_type'], ['literal', ['EXPRESSWAY', 'NH']]],
      ['==', ['get', 'speed_status'], 'known'],
    ];
    const shieldOverviewId = `${sourceId}-shields-overview`;
    map.addLayer({
      id: shieldOverviewId,
      type: 'symbol',
      source: sourceId,
      minzoom: 4,
      maxzoom: 8,
      filter: shieldOverviewFilter,
      layout: {
        'symbol-placement': 'line',
        'symbol-spacing': 380,
        'icon-image': shieldIconExpr,
        'icon-size': ['interpolate', ['linear'], ['zoom'], 4, 0.54, 7.5, 0.72],
        'icon-padding': 22,
        'icon-allow-overlap': false,
        'icon-ignore-placement': false,
        'icon-rotation-alignment': 'viewport',
        'symbol-sort-key': ['match', ['get', 'road_type'], 'EXPRESSWAY', 1, 2],
      },
    });
    registerFilter(shieldOverviewId, shieldOverviewFilter, false);
  }

  const shieldRegionalFilter: FilterSpecification = [
    'all',
    ['in', ['get', 'road_type'], ['literal', ['EXPRESSWAY', 'NH', 'SH', 'OTHER']]],
    ['==', ['get', 'speed_status'], 'known'],
  ];
  const shieldRegionalId = `${sourceId}-shields-regional`;
  map.addLayer({
    id: shieldRegionalId,
    type: 'symbol',
    source: sourceId,
    minzoom: 8,
    maxzoom: 11,
    filter: shieldRegionalFilter,
    layout: {
      'symbol-placement': 'line',
      'symbol-spacing': 220,
      'icon-image': shieldIconExpr,
      'icon-size': 0.78,
      'icon-padding': 12,
      'icon-allow-overlap': false,
      'icon-ignore-placement': false,
      'icon-rotation-alignment': 'viewport',
      'symbol-sort-key': ['match', ['get', 'road_type'], 'EXPRESSWAY', 1, 'NH', 2, 3],
    },
  });
  registerFilter(shieldRegionalId, shieldRegionalFilter, options.excludeLoadedStates);

  const shieldDetailKnownFilter: FilterSpecification = ['==', ['get', 'speed_status'], 'known'];
  const shieldDetailKnownId = `${sourceId}-shields-detail-known`;
  map.addLayer({
    id: shieldDetailKnownId,
    type: 'symbol',
    source: sourceId,
    minzoom: 11,
    filter: shieldDetailKnownFilter,
    layout: {
      'symbol-placement': 'line',
      'symbol-spacing': 140,
      'icon-image': shieldIconExpr,
      'icon-size': 0.85,
      'icon-padding': 6,
      'icon-allow-overlap': false,
      'icon-ignore-placement': false,
      'icon-rotation-alignment': 'viewport',
      'symbol-sort-key': ['match', ['get', 'road_type'], 'EXPRESSWAY', 1, 'NH', 2, 'SH', 3, 4],
    },
  });
  registerFilter(shieldDetailKnownId, shieldDetailKnownFilter, options.excludeLoadedStates);

  const shieldDetailUnknownFilter: FilterSpecification = ['==', ['get', 'speed_status'], 'not_known'];
  const shieldDetailUnknownId = `${sourceId}-shields-detail-unknown`;
  map.addLayer({
    id: shieldDetailUnknownId,
    type: 'symbol',
    source: sourceId,
    minzoom: 11,
    filter: shieldDetailUnknownFilter,
    layout: {
      'symbol-placement': 'line',
      'symbol-spacing': 190,
      'icon-image': 'shield-unknown',
      'icon-size': 0.76,
      'icon-padding': 10,
      'icon-allow-overlap': false,
      'icon-ignore-placement': false,
      'icon-rotation-alignment': 'viewport',
      'symbol-sort-key': 10,
    },
  });
  registerFilter(shieldDetailUnknownId, shieldDetailUnknownFilter, options.excludeLoadedStates);

  return { managed, interactiveLayers };
}

function updateZoomTierHud(zoom: number, zoomValueEl: HTMLElement | null, zoomDescEl: HTMLElement | null): void {
  if (zoomValueEl) {
    zoomValueEl.textContent = `z${zoom.toFixed(1)}`;
  }
  if (zoomDescEl) {
    if (zoom < 8) {
      zoomDescEl.textContent = 'Country view: Expressways & major NH';
    } else if (zoom < 11) {
      zoomDescEl.textContent = 'Corridor view: Expressways, NH, SH & Other';
    } else {
      zoomDescEl.textContent = 'Local detail: All roads incl. Not known';
    }
  }
}

async function bootstrap(): Promise<void> {
  const mapContainer = document.getElementById('map-canvas');
  if (!mapContainer) return;

  const loadingBar = document.getElementById('map-loading-bar');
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

  const map = new maplibregl.Map({
    container: mapContainer,
    style: createAtlasBaseStyle(),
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
    attributionControl: { compact: true },
  });

  // Strictly enforce flat classic 2D road map across pointer, touch, and keyboard controls
  map.touchZoomRotate.disableRotation();
  map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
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

  // Basemap switcher (zero style reload; toggles raster layer paint cleanly)
  const basemapBtns = Array.from(document.querySelectorAll<HTMLButtonElement>('[data-basemap]'));
  for (const btn of basemapBtns) {
    btn.addEventListener('click', () => {
      const target = btn.dataset.basemap;
      for (const b of basemapBtns) {
        const active = b === btn;
        b.classList.toggle('is-active', active);
        b.setAttribute('aria-pressed', String(active));
      }
      if (map.isStyleLoaded() && map.getLayer('basemap-osm')) {
        if (target === 'positron') {
          map.setPaintProperty('basemap-osm', 'raster-opacity', 0.45);
          map.setPaintProperty('basemap-osm', 'raster-saturation', -0.85);
          map.setPaintProperty('basemap-osm', 'raster-brightness-min', 0.28);
        } else {
          map.setPaintProperty('basemap-osm', 'raster-opacity', 0.78);
          map.setPaintProperty('basemap-osm', 'raster-saturation', -0.35);
          map.setPaintProperty('basemap-osm', 'raster-brightness-min', 0.12);
        }
      }
    });
  }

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

  const [atlasData] = await Promise.all([
    dataPromise,
    new Promise<void>((resolve) => {
      if (map.isStyleLoaded()) resolve();
      else map.once('style.load', () => resolve());
    }),
  ]);

  registerSpeedShields(map, atlasData.uniqueLimits);
  for (const lim of atlasData.uniqueLimits) {
    ensureSpeedShield(map, lim);
  }

  map.addSource('india-major', {
    type: 'geojson',
    data: atlasData.indiaMajor,
    tolerance: 0.4,
  });

  const majorBuild = addAtlasRoadLayers(map, 'india-major', {
    includeOverview: true,
    excludeLoadedStates: true,
  });

  const managedLayers: LayerSpecMeta[] = [...majorBuild.managed];
  const interactiveLayers: string[] = [...majorBuild.interactiveLayers];
  const mountedStates = new Set<string>();
  const excludedMajorStateCodes: string[] = [];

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

  // Filters
  const filterState: FilterState = {
    speedStatus: 'all',
    roadTypes: new Set(['EXPRESSWAY', 'NH', 'SH', 'OTHER']),
  };

  const applyFilters = () => {
    const userClauses = buildUserFilter(filterState);
    const excludeClause: FilterSpecification | null =
      excludedMajorStateCodes.length > 0
        ? ['!', ['in', ['get', 'state_code'], ['literal', excludedMajorStateCodes]]]
        : null;

    for (const { layerId, baseFilter, excludeLoadedStates } of managedLayers) {
      map.setFilter(
        layerId,
        combineFilters(baseFilter, ...userClauses, excludeLoadedStates ? excludeClause : null)
      );
    }
  };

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

        const built = addAtlasRoadLayers(map, sourceId, {
          includeOverview: false,
          excludeLoadedStates: false,
        });
        managedLayers.push(...built.managed);
        interactiveLayers.unshift(...built.interactiveLayers);
      }

      mountedStates.add(stateCode);
      appendSuggestions(loaded.searchEntries);
      applyFilters();

      // Defer hiding india-major z8+ segments for this state until its tiles are ready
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

  // Delegated hover & click inspection across india-major + all mounted state sources
  let hovered: SelectedRef | null = null;
  let selected: SelectedRef | null = null;

  const setHovered = (next: SelectedRef | null, props: RoadProperties | null) => {
    if (hovered && (hovered.source !== next?.source || hovered.id !== next?.id)) {
      if (map.getSource(hovered.source)) {
        map.setFeatureState({ source: hovered.source, id: hovered.id }, { hover: false });
      }
    }
    hovered = next;
    if (hovered && map.getSource(hovered.source)) {
      map.setFeatureState({ source: hovered.source, id: hovered.id }, { hover: true });
      map.getCanvas().style.cursor = 'pointer';
    } else {
      map.getCanvas().style.cursor = '';
    }
    if (hoverCardEl) {
      renderHoverCard(hoverCardEl, props);
    }
  };

  const setSelected = (next: SelectedRef | null, props: RoadProperties | null) => {
    if (selected && map.getSource(selected.source)) {
      map.setFeatureState({ source: selected.source, id: selected.id }, { selected: false });
    }
    selected = next;
    if (selected && map.getSource(selected.source)) {
      map.setFeatureState({ source: selected.source, id: selected.id }, { selected: true });
    }
    if (inspectorBodyEl && clearSelectionBtn) {
      const stateRule = props
        ? findStateRuleForSegment(atlasData.rulesIndex, props.state, props.state_code)
        : null;
      renderInspector(
        inspectorBodyEl,
        clearSelectionBtn,
        props,
        stateRule,
        atlasData.rulesIndex?.nationalBaseline ?? null
      );
    }
  };

  if (clearSelectionBtn) {
    clearSelectionBtn.addEventListener('click', () => {
      setSelected(null, null);
    });
  }

  const queryTopRoadFeature = (point: maplibregl.Point) => {
    const activeLayers = interactiveLayers.filter((id) => Boolean(map.getLayer(id)));
    if (activeLayers.length === 0) return null;
    const features = map.queryRenderedFeatures(point, { layers: activeLayers });
    return features.find((f) => f.id !== undefined) ?? null;
  };

  map.on('mousemove', (e) => {
    const feat = queryTopRoadFeature(e.point);
    if (!feat || feat.id === undefined) {
      setHovered(null, null);
      return;
    }
    setHovered(
      { source: feat.source, id: feat.id },
      toRoadProperties((feat.properties ?? {}) as Record<string, unknown>, String(feat.id))
    );
  });

  map.getCanvas().addEventListener('mouseleave', () => {
    setHovered(null, null);
  });

  map.on('click', (e) => {
    const feat = queryTopRoadFeature(e.point);
    if (!feat || feat.id === undefined) return;
    setSelected(
      { source: feat.source, id: feat.id },
      toRoadProperties((feat.properties ?? {}) as Record<string, unknown>, String(feat.id))
    );
  });

  // Auto lazy-load states intersecting viewport when zoomed in to z8+
  const loadVisibleStatesIfZoomed = () => {
    if (map.getZoom() < 8) return;
    const b = map.getBounds();
    const viewportBounds: LngLatBoundsTuple = [
      [b.getWest(), b.getSouth()],
      [b.getEast(), b.getNorth()],
    ];
    const intersecting = findIntersectingStates(viewportBounds).slice(0, 4);
    for (const st of intersecting) {
      if (st.isoCode && !mountedStates.has(st.isoCode)) {
        void ensureStateLoaded(st.isoCode);
      }
    }
  };

  map.on('moveend', loadVisibleStatesIfZoomed);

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
        searchFeedback.textContent = `No loaded corridor matched "${rawQuery}". Try selecting a state first to search local SH/UT roads.`;
      }
    });
  }
}

void bootstrap();
