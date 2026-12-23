import assert from 'node:assert/strict';
import test from 'node:test';

import { normalizeRulesIndex, normalizeSummary } from '../src/data/loader.ts';
import { renderHoverCard, renderInspector } from '../src/ui/inspector.ts';
import { renderRulesPanel } from '../src/ui/statsDialog.ts';
import { escapeHtml, toRoadProperties } from '../src/utils/format.ts';

test('toRoadProperties handles MapLibre-stripped undefined fields without emitting undefined', () => {
  const props = toRoadProperties({
    id: 'IN-KL-1-0',
    state: 'Kerala',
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
    ref: 'NH 44',
    road_type: 'NH',
    speed_status: 'not_known',
  });

  renderHoverCard(el, props);
  assert.equal(el.hidden, false);
  assert.equal(el.innerHTML.includes('Not known'), true);
  assert.equal(el.innerHTML.includes('undefined'), false);
});

test('normalizeRulesIndex and renderRulesPanel display specialCorridors object map entries', () => {
  const idx = normalizeRulesIndex({
    schemaVersion: '1.0.0',
    vehicleClass: 'LMV_M1',
    jurisdictions: [
      {
        jurisdiction: 'Maharashtra',
        slug: 'maharashtra',
        verified: false,
        status: 'partial_verified',
        morthDefaultApplies: true,
        limits: { EXPRESSWAY: null },
        specialCorridors: {
          'Samruddhi Mahamarg': { plain_kmh: 120 },
          'Mumbai-Pune Expressway': { plain_kmh: 100 },
        },
        sources: [],
      },
    ],
  });

  assert.ok(idx);
  const html = renderRulesPanel(idx);
  assert.equal(html.includes('2 verified corridors'), true);
  assert.equal(html.includes('Samruddhi Mahamarg'), true);
  assert.equal(html.includes('Mumbai-Pune Expressway'), true);
});

test('normalizeSummary converts keyed by_state object and escapeHtml escapes special chars', () => {
  const sum = normalizeSummary({
    totals: { segments: 10, total_km: 120.5, known_segments: 4, known_km: 50.0, not_known_segments: 6, not_known_km: 70.5 },
    by_state: {
      'IN-KL': { state: 'Kerala', segments: 10, total_km: 120.5, known_segments: 4, known_km: 50.0, not_known_segments: 6, not_known_km: 70.5 },
    },
  });
  assert.ok(sum);
  assert.equal(sum.by_state?.length, 1);
  assert.equal(sum.by_state?.[0].state_code, 'IN-KL');
  assert.equal(escapeHtml('<script>"test"</script>'), '&lt;script&gt;&quot;test&quot;&lt;/script&gt;');
});
