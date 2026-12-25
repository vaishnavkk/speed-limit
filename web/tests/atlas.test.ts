import assert from 'node:assert/strict';
import test from 'node:test';

import {
  buildSearchEntries,
  createStateDetailLoader,
  findSearchMatch,
  findStateRuleForSegment,
  getStateGeoJsonUrl,
  normalizeRulesIndex,
  normalizeSummary,
} from '../src/data/loader.ts';
import {
  ALL_STATES,
  findIntersectingStates,
  findStateByQuery,
  STATE_VIEWPORTS,
} from '../src/map/states.ts';
import { formatRoadType, renderHoverCard, renderInspector } from '../src/ui/inspector.ts';
import { renderRulesPanel } from '../src/ui/statsDialog.ts';
import { escapeHtml, normalizeRoadType, toRoadProperties } from '../src/utils/format.ts';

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

  assert.equal(getStateGeoJsonUrl('in-ld'), './data/states/IN-LD.geojson');

  // Concurrent requests for the same state should trigger only 1 fetch
  const [r1, r2] = await Promise.all([loader.loadState('IN-LD'), loader.loadState('in-ld')]);
  const r3 = await loader.loadState('IN-LD');

  assert.equal(fetchCount, 1);
  assert.deepEqual(requestedUrls, ['./data/states/IN-LD.geojson']);
  assert.ok(r1 && r2 && r3);
  assert.equal(r1.collection.features.length, 1);
  assert.deepEqual(r1.uniqueLimits, [70]);
  assert.equal(r1.searchEntries[0]?.roadType, 'OTHER');
  assert.equal(r1.searchEntries[0]?.stateCode, 'IN-LD');
  assert.deepEqual(loader.getLoadedStateCodes(), ['IN-LD']);
});

test('OTHER road type renders cleanly in Inspector with MoRTH baseline citations', () => {
  assert.equal(normalizeRoadType('OTHER'), 'OTHER');
  assert.equal(formatRoadType('OTHER'), 'Other / UT Road');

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

  assert.equal(container.innerHTML.includes('Other / UT Road'), true);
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
  assert.equal(html.includes('36 States &amp; Union Territories'), true);
  assert.equal(html.includes('7 Verified'), true);
  assert.equal(html.includes('9 Partial (Corridors)'), true);
  assert.equal(html.includes('20 Not known'), true);
  assert.equal(html.includes('2 verified corridors'), true);
  assert.equal(html.includes('Samruddhi Mahamarg'), true);
  assert.equal(html.includes('202508211827577484.pdf'), true);
  assert.equal(html.includes('Not known'), true);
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
