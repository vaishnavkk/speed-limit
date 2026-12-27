import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  buildSearchEntries,
  createStateDetailLoader,
  findSearchMatch,
  findStateRuleForSegment,
  getStateGeoJsonUrl,
  normalizeRulesIndex,
  normalizeSchoolZones,
  normalizeSummary,
} from '../src/data/loader.ts';
import { createAtlasBaseStyle } from '../src/map/basemaps.ts';
import {
  buildSchoolZoneCorridors,
  detectStateIso,
  parseOsmMaxspeed,
  resolveLiveRoad,
} from '../src/data/resolver.ts';
import {
  ALL_STATES,
  findIntersectingStates,
  findStateByQuery,
  STATE_VIEWPORTS,
} from '../src/map/states.ts';
import {
  formatRoadTier,
  formatRoadType,
  renderHoverCard,
  renderInspector,
  renderSchoolZoneHoverCard,
  renderSchoolZoneInspector,
} from '../src/ui/inspector.ts';
import { renderRulesPanel } from '../src/ui/statsDialog.ts';
import {
  escapeHtml,
  formatSchoolZoneWarning,
  normalizeRoadTier,
  normalizeRoadType,
  resolveVehicleSpeed,
  toRoadProperties,
} from '../src/utils/format.ts';

const __testsDir = path.dirname(fileURLToPath(import.meta.url));
const webRoot = path.resolve(__testsDir, '..');

test('toRoadProperties handles MapLibre-stripped undefined fields without emitting undefined', () => {
  const props = toRoadProperties({
    id: 'IN-KL-1-0',
    state: 'Kerala',
    state_code: 'IN-KL',
    ref: 'SH 1',
    name: 'MC Road',
    road_type: 'SH',
    speed_status: 'known',
    speed_limit_kmh: 80,
    verified: true,
    // Intentionally omit total_lanes, maxspeed_osm, posted_limit_kmh (MapLibre strips nulls)
  });

  assert.equal(props.total_lanes, null);
  assert.equal(props.maxspeed_osm, null);
  assert.equal(props.posted_limit_kmh, null);

  const container = { innerHTML: '' } as unknown as HTMLElement;
  const clearBtn = { hidden: true } as unknown as HTMLButtonElement;
  renderInspector(container, clearBtn, props);

  assert.equal(clearBtn.hidden, false);
  assert.equal(container.innerHTML.includes('undefined'), false);
  assert.equal(container.innerHTML.includes('Posted Sign Override'), true);
  assert.equal(container.innerHTML.includes('None'), true);
});

test('renderHoverCard shows Not known badge cleanly when limit is missing', () => {
  const el = { hidden: true, innerHTML: '' } as unknown as HTMLElement;
  const props = toRoadProperties({
    id: 'IN-TN-42-0',
    state: 'Tamil Nadu',
    state_code: 'IN-TN',
    ref: 'NH 44',
    road_type: 'NH',
    speed_status: 'not_known',
  });

  renderHoverCard(el, props);
  assert.equal(el.hidden, false);
  assert.equal(el.innerHTML.includes('Not known'), true);
  assert.equal(el.innerHTML.includes('undefined'), false);
});

test('ALL_STATES covers all 36 States/UTs with query and bounding-box lookup', () => {
  assert.equal(ALL_STATES.length, 36);
  assert.ok(STATE_VIEWPORTS['IN-KL']);
  assert.ok(STATE_VIEWPORTS['IN-LD']);
  assert.ok(STATE_VIEWPORTS['IN-MH']);

  assert.equal(findStateByQuery('IN-LD')?.label, 'Lakshadweep');
  assert.equal(findStateByQuery('maharashtra')?.isoCode, 'IN-MH');
  assert.equal(findStateByQuery('Orissa')?.isoCode, 'IN-OD');
  assert.equal(findStateByQuery('Delhi NCR')?.isoCode, 'IN-DL');

  // Southern Kerala/TN border viewport should intersect IN-KL and IN-TN
  const hits = findIntersectingStates([
    [76.0, 8.2],
    [77.6, 10.5],
  ]).map((s) => s.isoCode);
  assert.equal(hits.includes('IN-KL'), true);
  assert.equal(hits.includes('IN-TN'), true);
});

test('createStateDetailLoader lazy-loads, caches, and deduplicates state GeoJSON requests', async () => {
  let fetchCount = 0;
  const requestedUrls: string[] = [];

  const loader = createStateDetailLoader(async (url) => {
    fetchCount += 1;
    requestedUrls.push(url);
    return {
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          geometry: {
            type: 'LineString',
            coordinates: [
              [72.62, 10.55],
              [72.64, 10.57],
            ],
          },
          properties: {
            id: 'IN-LD-92052124-0',
            osm_way_id: 92052124,
            state: 'Lakshadweep',
            state_code: 'IN-LD',
            name: 'Kavaratti Shore Way',
            highway: 'tertiary',
            road_type: 'OTHER',
            speed_status: 'known',
            speed_limit_kmh: 70,
            rule_basis: 'morth_national_default',
            verified: true,
            length_km: 3.8,
          },
        },
      ],
    };
  });

  assert.equal(getStateGeoJsonUrl('in-ld').startsWith('./data/states/IN-LD.geojson'), true);

  // Concurrent requests for the same state should trigger only 1 fetch
  const [r1, r2] = await Promise.all([loader.loadState('IN-LD'), loader.loadState('in-ld')]);
  const r3 = await loader.loadState('IN-LD');

  assert.equal(fetchCount, 1);
  assert.equal(requestedUrls.length, 1);
  assert.equal(requestedUrls[0]?.startsWith('./data/states/IN-LD.geojson'), true);
  assert.ok(r1 && r2 && r3);
  assert.equal(r1.collection.features.length, 1);
  assert.deepEqual(r1.uniqueLimits, [70]);
  assert.equal(r1.searchEntries[0]?.roadType, 'OTHER');
  assert.equal(r1.searchEntries[0]?.stateCode, 'IN-LD');
  assert.deepEqual(loader.getLoadedStateCodes(), ['IN-LD']);
});

test('OTHER road type renders cleanly in Inspector with MoRTH baseline citations', () => {
  assert.equal(normalizeRoadType('OTHER'), 'OTHER');
  assert.equal(formatRoadType('OTHER'), 'Other / Small Road');

  const props = toRoadProperties({
    id: 'IN-LD-92052124-0',
    state: 'Lakshadweep',
    state_code: 'IN-LD',
    name: 'Kavaratti Shore Way',
    highway: 'tertiary',
    road_type: 'OTHER',
    road_class: 'OTHER',
    speed_status: 'known',
    speed_limit_kmh: 70,
    rule_basis: 'morth_national_default',
    source_rule: 'India (MoRTH National Baseline): S.O. 1522(E) (2018-04-06)',
    verified: true,
  });

  const idx = normalizeRulesIndex({
    nationalBaseline: {
      jurisdiction: 'India (MoRTH National Baseline)',
      verified: true,
      status: 'verified',
      sources: [
        {
          title: 'MoRTH Notification S.O. 1522(E)',
          notificationNumber: 'S.O. 1522(E)',
          date: '2018-04-06',
          url: 'https://www.pib.gov.in/PressReleasePage.aspx?PRID=1539335',
        },
      ],
    },
    jurisdictions: [
      {
        jurisdiction: 'Lakshadweep',
        verified: false,
        status: 'not_known',
        morthDefaultApplies: true,
        sources: [],
      },
    ],
  });

  const stateRule = findStateRuleForSegment(idx, 'Lakshadweep', 'IN-LD');
  const container = { innerHTML: '' } as unknown as HTMLElement;
  const clearBtn = { hidden: true } as unknown as HTMLButtonElement;

  renderInspector(container, clearBtn, props, stateRule, idx?.nationalBaseline ?? null);

  assert.equal(container.innerHTML.includes('Other / Small Road'), true);
  assert.equal(container.innerHTML.includes('70'), true);
  assert.equal(container.innerHTML.includes('https://www.pib.gov.in/PressReleasePage.aspx?PRID=1539335'), true);
  assert.equal(container.innerHTML.includes('undefined'), false);
});

test('normalizeRulesIndex and renderRulesPanel support 36-state metadata, citations, and specialCorridors', () => {
  const idx = normalizeRulesIndex({
    schemaVersion: '1.0.0',
    vehicleClass: 'LMV_M1',
    summary: {
      totalStatesAndUTs: 36,
      verifiedStateWideOrCityWide: 7,
      partialVerifiedCorridorsOnly: 9,
      notKnownStateOrder: 20,
    },
    jurisdictions: [
      {
        jurisdiction: 'Maharashtra',
        slug: 'maharashtra',
        verified: true,
        status: 'verified',
        morthDefaultApplies: false,
        limits: { EXPRESSWAY: 100, NH_4_PLUS_LANE: 100 },
        specialCorridors: {
          'Samruddhi Mahamarg': { plain_kmh: 120 },
          'Mumbai-Pune Expressway': { plain_kmh: 100 },
        },
        sources: [
          {
            title: 'ADGP (Traffic), Maharashtra State-wide Speed Limit Notification',
            notificationNumber: 'O.W.No. ADGP(T)/45/Planning/3105/2019',
            date: '2019-10-25',
            url: 'https://cdnbbsr.s3waas.gov.in/s35dec707028b05bcbd3a1db5640f842c5/uploads/2025/03/20250310220555652.pdf',
          },
          {
            title: 'ADGP (Traffic), Maharashtra Samruddhi Mahamarg Notification',
            url: 'https://cdnbbsr.s3waas.gov.in/s35dec707028b05bcbd3a1db5640f842c5/uploads/2025/08/202508211827577484.pdf',
          },
        ],
      },
      {
        jurisdiction: 'Tamil Nadu',
        slug: 'tamil_nadu',
        verified: false,
        status: 'not_known',
        morthDefaultApplies: true,
        limits: { EXPRESSWAY: null },
        sources: [],
      },
    ],
  });

  assert.ok(idx);
  assert.equal(idx.states[0]?.state_code, 'IN-MH');
  assert.equal(idx.states[1]?.state_code, 'IN-TN');

  const html = renderRulesPanel(idx);
  assert.equal(html.includes('Total: 36 States &amp; UTs'), true);
  assert.equal(html.includes('7 State Verified'), true);
  assert.equal(html.includes('9 Corridors + MoRTH'), true);
  assert.equal(html.includes('MoRTH National Default'), true);
  assert.equal(html.includes('2 verified corridors'), true);
  assert.equal(html.includes('Samruddhi Mahamarg'), true);
  assert.equal(html.includes('202508211827577484.pdf'), true);
  assert.equal(html.includes('All limits Not known'), false);
});

test('normalizeSummary converts keyed by_state object and preserves state_files and known_pct_km', () => {
  const sum = normalizeSummary({
    totals: {
      segments: 50740,
      total_km: 324012.59,
      known_segments: 9958,
      known_km: 50777.63,
      not_known_segments: 40782,
      not_known_km: 273234.96,
      known_pct_km: 15.67,
    },
    state_files: { 'IN-KL': 'states/IN-KL.geojson', 'IN-LD': 'states/IN-LD.geojson' },
    by_state: {
      'IN-KL': { state: 'Kerala', segments: 7097, total_km: 6582.18, known_segments: 1701, known_km: 2450.8, not_known_segments: 5396, not_known_km: 4131.38 },
      'IN-LD': { state: 'Lakshadweep', segments: 148, total_km: 87.1, known_segments: 70, known_km: 68.95, not_known_segments: 78, not_known_km: 18.15 },
    },
  });
  assert.ok(sum);
  assert.equal(sum.totals.known_pct_km, 15.67);
  assert.equal(sum.state_files?.['IN-LD'], 'states/IN-LD.geojson');
  assert.equal(sum.by_state?.length, 2);
  assert.equal(sum.by_state?.[0].state_code, 'IN-KL');
  assert.equal(escapeHtml('<script>"test"</script>'), '&lt;script&gt;&quot;test&quot;&lt;/script&gt;');
});

test('findSearchMatch handles hyphenated and multi-token state + road queries', () => {
  const features = [
    {
      type: 'Feature' as const,
      id: 1,
      geometry: {
        type: 'LineString' as const,
        coordinates: [
          [73.2, 18.8],
          [73.4, 18.7],
        ],
      },
      properties: toRoadProperties({
        id: 'IN-MH-1-0',
        state: 'Maharashtra',
        state_code: 'IN-MH',
        ref: 'MPE',
        name: 'Mumbai - Pune Expressway',
        road_type: 'EXPRESSWAY',
        speed_status: 'known',
        speed_limit_kmh: 100,
      }),
    },
    {
      type: 'Feature' as const,
      id: 2,
      geometry: {
        type: 'LineString' as const,
        coordinates: [
          [76.6, 9.5],
          [76.7, 9.6],
        ],
      },
      properties: toRoadProperties({
        id: 'IN-KL-2-0',
        state: 'Kerala',
        state_code: 'IN-KL',
        ref: 'SH 1',
        name: 'MC Road',
        road_type: 'SH',
        speed_status: 'known',
        speed_limit_kmh: 80,
      }),
    },
  ];
  const entries = buildSearchEntries(features);
  assert.equal(findSearchMatch(entries, 'Mumbai-Pune')?.stateCode, 'IN-MH');
  assert.equal(findSearchMatch(entries, 'Kerala SH 1')?.stateCode, 'IN-KL');
});

test('Minimal Light and positron basemap options are completely removed', () => {
  const filesToCheck = [
    'index.html',
    'src/main.ts',
    'src/map/basemaps.ts',
    'src/styles/atlas.css',
  ];
  for (const rel of filesToCheck) {
    const content = fs.readFileSync(path.join(webRoot, rel), 'utf8').toLowerCase();
    assert.equal(content.includes('positron'), false, `${rel} should not reference positron`);
    assert.equal(content.includes('minimal light'), false, `${rel} should not reference Minimal Light`);
    assert.equal(content.includes('basemap-switch'), false, `${rel} should not contain basemap-switch`);
  }
  const html = fs.readFileSync(path.join(webRoot, 'index.html'), 'utf8');
  assert.equal(html.includes('data-vehicle="car"'), true);
  assert.equal(html.includes('data-vehicle="bike"'), true);
  assert.equal(html.includes('id="school-zones-toggle"'), true);
});

test('Car (M1) vs Bike (2W) property resolution and prohibited handling', () => {
  const expway = toRoadProperties({
    id: 'IN-MH-MPE-0',
    state: 'Maharashtra',
    state_code: 'IN-MH',
    ref: 'MPE',
    name: 'Mumbai-Pune Expressway',
    road_type: 'EXPRESSWAY',
    speed_status: 'known',
    speed_limit_kmh: 100,
    bike_status: 'prohibited',
    bike_limit_kmh: null,
    bike_reason: 'Two-wheelers prohibited on access-controlled expressway',
    bike_rule_basis: 'state_gazette',
    verified: true,
  });

  assert.deepEqual(resolveVehicleSpeed(expway, 'car'), {
    status: 'known',
    limitKmh: 100,
    reason: null,
    ruleBasis: null,
  });
  assert.deepEqual(resolveVehicleSpeed(expway, 'bike'), {
    status: 'prohibited',
    limitKmh: null,
    reason: 'Two-wheelers prohibited on access-controlled expressway',
    ruleBasis: 'state_gazette',
  });

  const hoverEl = { hidden: true, innerHTML: '' } as unknown as HTMLElement;
  renderHoverCard(hoverEl, expway, 'bike');
  assert.equal(hoverEl.hidden, false);
  assert.equal(hoverEl.innerHTML.includes('is-prohibited'), true);
  assert.equal(hoverEl.innerHTML.includes('Bike: Prohibited'), true);
  assert.equal(hoverEl.innerHTML.includes('Car: 100 km/h'), true);

  const inspEl = { innerHTML: '' } as unknown as HTMLElement;
  const clearBtn = { hidden: true } as unknown as HTMLButtonElement;
  renderInspector(inspEl, clearBtn, expway, null, null, 'bike');
  assert.equal(inspEl.innerHTML.includes('speed-sign-prohibited'), true);
  assert.equal(inspEl.innerHTML.includes('2W banned'), true);
  assert.equal(inspEl.innerHTML.includes('Two-wheelers prohibited on access-controlled expressway'), true);

  // Graceful degradation when bike fields are omitted before sync
  const legacySeg = toRoadProperties({
    id: 'IN-KL-OLD-0',
    state: 'Kerala',
    state_code: 'IN-KL',
    road_type: 'SH',
    speed_status: 'known',
    speed_limit_kmh: 80,
  });
  assert.equal(legacySeg.bike_status, 'not_known');
  assert.equal(legacySeg.bike_limit_kmh, null);
  assert.equal(legacySeg.school_zone, false);
  assert.equal(legacySeg.road_tier, 'sh');
});

test('School zone warning banner renders numeric limit and null fallback', () => {
  const withLimit = toRoadProperties({
    id: 'IN-KL-SCH-1',
    state: 'Kerala',
    state_code: 'IN-KL',
    road_type: 'SH',
    speed_status: 'known',
    speed_limit_kmh: 60,
    bike_status: 'known',
    bike_limit_kmh: 50,
    school_zone: true,
    school_name: 'Government Model HS',
    school_zone_limit_kmh: 30,
  });
  const info1 = formatSchoolZoneWarning(withLimit);
  assert.deepEqual(info1, {
    title: 'School Zone — Government Model HS',
    limitText: '30 km/h',
    hasNumericLimit: true,
  });

  const hoverEl = { hidden: true, innerHTML: '' } as unknown as HTMLElement;
  renderHoverCard(hoverEl, withLimit, 'car');
  assert.equal(hoverEl.innerHTML.includes('School Zone — Government Model HS'), true);
  assert.equal(hoverEl.innerHTML.includes('30 km/h'), true);

  const withoutLimit = toRoadProperties({
    id: 'IN-KA-SCH-2',
    state: 'Karnataka',
    state_code: 'IN-KA',
    road_type: 'OTHER',
    speed_status: 'not_known',
    school_zone: true,
    school_name: null,
    school_zone_limit_kmh: null,
  });
  const info2 = formatSchoolZoneWarning(withoutLimit);
  assert.deepEqual(info2, {
    title: 'School Zone',
    limitText: 'Follow posted signs',
    hasNumericLimit: false,
  });

  const inspEl = { innerHTML: '' } as unknown as HTMLElement;
  const clearBtn = { hidden: true } as unknown as HTMLButtonElement;
  renderInspector(inspEl, clearBtn, withoutLimit, null, null, 'car');
  assert.equal(inspEl.innerHTML.includes('school-banner'), true);
  assert.equal(inspEl.innerHTML.includes('Follow posted signs'), true);

  // Also test school_zones.geojson normalization and marker cards
  const fc = normalizeSchoolZones({
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [76.95, 8.5] },
        properties: {
          name: 'St Joseph School',
          state_code: 'IN-KL',
          source: 'osm',
          school_zone_limit_kmh: 30,
          school_zone_note: 'Kerala notification limit',
          school_zone_status: 'verified',
        },
      },
    ],
  });
  assert.equal(fc.features.length, 1);
  renderSchoolZoneHoverCard(hoverEl, fc.features[0].properties);
  assert.equal(hoverEl.innerHTML.includes('St Joseph School'), true);
  renderSchoolZoneInspector(inspEl, clearBtn, fc.features[0].properties);
  assert.equal(inspEl.innerHTML.includes('Kerala notification limit'), true);
});

test('SH and small-road road_tier normalization works across legacy and new data', () => {
  assert.equal(normalizeRoadTier('expressway', 'UNKNOWN'), 'expressway');
  assert.equal(normalizeRoadTier('nh', 'UNKNOWN'), 'nh');
  assert.equal(normalizeRoadTier('sh', 'UNKNOWN'), 'sh');
  assert.equal(normalizeRoadTier('small', 'OTHER'), 'small');
  assert.equal(normalizeRoadTier(undefined, 'EXPRESSWAY'), 'expressway');
  assert.equal(normalizeRoadTier(undefined, 'NH'), 'nh');
  assert.equal(normalizeRoadTier(undefined, 'SH'), 'sh');
  assert.equal(normalizeRoadTier(undefined, 'MDR'), 'small');
  assert.equal(normalizeRoadTier(undefined, 'OTHER'), 'small');
  assert.equal(formatRoadTier('small'), 'Small / Other / MDR');
});

test('renderRulesPanel and normalizeSummary include Bike (2W) and School Zone metadata', () => {
  const sum = normalizeSummary({
    totals: {
      segments: 100,
      total_km: 500,
      known_segments: 60,
      known_km: 300,
      not_known_segments: 40,
      not_known_km: 200,
    },
    bike_totals: {
      known_segments: 50,
      known_km: 250,
      prohibited_segments: 10,
      prohibited_km: 50,
    },
    school_zone_totals: {
      zones: 120,
      segments: 45,
    },
    by_state: [],
  });
  assert.ok(sum);
  assert.equal(sum.bike_totals?.prohibited_segments, 10);
  assert.equal(sum.school_zone_totals?.zones, 120);

  const idx = normalizeRulesIndex({
    jurisdictions: [
      {
        jurisdiction: 'Maharashtra',
        verified: true,
        status: 'verified',
        limits: { EXPRESSWAY: 100 },
        twoWheelerStatus: 'verified',
        twoWheelerLimits: { EXPRESSWAY: 'prohibited', NH: 80 },
        schoolZoneLimitKmh: 25,
        schoolZoneNote: 'Near schools',
        sources: [],
      },
    ],
  });
  const html = renderRulesPanel(idx);
  assert.equal(html.includes('Bike (2W)'), true);
  assert.equal(html.includes('School Zone'), true);
  assert.equal(html.includes('EXPRESSWAY: prohibited'), true);
  assert.equal(html.includes('25 km/h'), true);
});

test('Survey of India official boundary style and GeoJSONs cover all 36 States/UTs', () => {
  const style = createAtlasBaseStyle();
  assert.ok(style.sources['india-soi-country']);
  assert.ok(style.sources['india-soi-states']);
  const externalBorder = style.layers.find((l) => l.id === 'india-soi-external-border');
  assert.ok(externalBorder);
  assert.equal(externalBorder.type, 'line');
  assert.equal('line-dasharray' in (externalBorder.paint ?? {}), false);

  const osmLayer = style.layers.find((l) => l.id === 'basemap-osm');
  assert.ok(osmLayer);
  const opacity = (osmLayer as { paint?: { 'raster-opacity'?: unknown } }).paint?.['raster-opacity'];
  assert.ok(Array.isArray(opacity), 'OSM raster opacity should fade out at overview zoom');

  const soiPath = path.resolve(import.meta.dirname, '..', '..', 'database', 'boundaries', 'india_boundary_soi.geojson');
  const statesPath = path.resolve(import.meta.dirname, '..', '..', 'database', 'boundaries', 'india_states_soi.geojson');
  const states = JSON.parse(fs.readFileSync(statesPath, 'utf8')) as {
    features: { properties: { name: string } }[];
  };
  const names = new Set(states.features.map((f) => f.properties.name));
  assert.equal(names.size, 36);
  assert.equal(names.has('Jammu and Kashmir'), true);
  assert.equal(names.has('Ladakh'), true);
  assert.equal(names.has('Arunachal Pradesh'), true);

  const soi = JSON.parse(fs.readFileSync(soiPath, 'utf8')) as {
    features: { geometry: { type: string; coordinates: unknown } }[];
  };
  assert.equal(soi.features.length, 1);
});

test('Live resolver enforces strict precedence and 100m+100m ground-level school corridors', () => {
  const national = JSON.parse(
    fs.readFileSync(
      path.resolve(import.meta.dirname, '..', '..', 'database', 'rules', 'india_national_rules.json'),
      'utf8'
    )
  );
  const states = JSON.parse(
    fs.readFileSync(
      path.resolve(import.meta.dirname, '..', '..', 'database', 'rules', 'india_states_rules.json'),
      'utf8'
    )
  );
  const expressways = JSON.parse(
    fs.readFileSync(
      path.resolve(import.meta.dirname, '..', '..', 'database', 'rules', 'india_expressways.json'),
      'utf8'
    )
  );

  // State detection across regions
  assert.equal(detectStateIso(9.93, 76.26), 'IN-KL');
  assert.equal(detectStateIso(28.61, 77.21), 'IN-DL');
  assert.equal(detectStateIso(19.07, 72.87), 'IN-MH');

  // All 36 States/UTs present in india_states_rules.json
  assert.equal(Object.keys(states.states).length, 36);

  // Explicit OSM maxspeed wins
  assert.equal(parseOsmMaxspeed('60 km/h'), 60);
  assert.equal(parseOsmMaxspeed('40 mph'), 64);
  const rSigned = resolveLiveRoad({ highway: 'primary', maxspeed: '55' }, 'IN-KL', national, states, expressways);
  assert.equal(rSigned.rule_basis, 'signed_osm');
  assert.equal(rSigned.speed_limit_kmh, 55);

  // Expressway override bans 2W
  const rExp = resolveLiveRoad(
    { highway: 'motorway', name: 'Samruddhi Mahamarg', oneway: 'yes', lanes: '3' },
    'IN-MH',
    national,
    states,
    expressways
  );
  assert.equal(rExp.speed_limit_kmh, 120);
  assert.equal(rExp.bike_status, 'prohibited');

  // State morth_default fallback
  const rRj = resolveLiveRoad(
    { highway: 'trunk', ref: 'NH 48', oneway: 'yes', lanes: '2' },
    'IN-RJ',
    national,
    states,
    expressways
  );
  assert.equal(rRj.rule_basis, 'morth_default');
  assert.equal(rRj.speed_limit_kmh, 100);
  assert.equal(rRj.bike_limit_kmh, 80);

  // School zone 100m+100m corridor: skips bridge/elevated/motorway, snaps ground-level road
  const schoolCoord: [number, number] = [76.27, 9.95];
  const corridors = buildSchoolZoneCorridors(
    [{ name: 'Test High School', coord: schoolCoord }],
    [
      {
        id: 'elevated',
        tags: { highway: 'primary', bridge: 'yes', layer: '1', name: 'Flyover' },
        coords: [
          [76.268, 9.95],
          [76.27, 9.95],
          [76.272, 9.95],
        ],
      },
      {
        id: 'ground',
        tags: { highway: 'secondary', name: 'MG Road' },
        coords: [
          [76.268, 9.9502],
          [76.27, 9.9502],
          [76.272, 9.9502],
        ],
      },
    ],
    60,
    100
  );
  assert.equal(corridors.features.length, 1);
  assert.equal(corridors.features[0]?.properties.road_name, 'MG Road');
  assert.equal(corridors.features[0]?.properties.school_zone_limit_kmh, 25);
  assert.equal(corridors.features[0]?.properties.no_overtaking, true);
});
