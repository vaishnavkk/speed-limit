import type { DatabaseSummary, RulesIndex, StateRuleEntry } from '../types/atlas.ts';
import { escapeHtml, isFiniteNumber } from '../utils/format.ts';

function formatNum(n: number | undefined | null): string {
  if (!isFiniteNumber(n)) return '—';
  return n.toLocaleString('en-IN');
}

function formatKm(n: number | undefined | null): string {
  if (!isFiniteNumber(n)) return '—';
  return `${n.toLocaleString('en-IN', { maximumFractionDigits: 2 })} km`;
}

function renderSummaryPanel(summary: DatabaseSummary | null): string {
  if (!summary) {
    return `<p>Database summary is not available yet. Run <code>npm run sync-data</code> after building <code>database/roads/</code>.</p>`;
  }

  const t = summary.totals;
  const knownPctText = isFiniteNumber(t.known_pct_km)
    ? `${t.known_pct_km.toFixed(2)}% of km`
    : t.total_km > 0
      ? `${((t.known_km / t.total_km) * 100).toFixed(2)}% of km`
      : '—';

  const rows = (summary.by_state ?? [])
    .map(
      (r) => `
      <tr>
        <th scope="row">${escapeHtml(r.state)}${r.state_code ? ` <span class="mono">(${escapeHtml(r.state_code)})</span>` : ''}</th>
        <td>${formatNum(r.segments)}</td>
        <td>${formatKm(r.total_km)}</td>
        <td>${formatNum(r.known_segments)} (${formatKm(r.known_km)})</td>
        <td>${formatNum(r.not_known_segments)} (${formatKm(r.not_known_km)})</td>
      </tr>
    `
    )
    .join('');

  const ruleBasisRows = summary.by_rule_basis
    ? Object.entries(summary.by_rule_basis)
        .map(
          ([basis, stats]) => `
        <tr>
          <th scope="row">${escapeHtml(basis)}</th>
          <td>${formatNum(stats.segments)}</td>
          <td>${formatKm(stats.total_km)}</td>
        </tr>
      `
        )
        .join('')
    : '';

  const roadTypeRows = summary.by_road_type
    ? Object.entries(summary.by_road_type)
        .map(
          ([rtype, stats]) => `
        <tr>
          <th scope="row">${escapeHtml(rtype)}</th>
          <td>${formatNum(stats.segments)}</td>
          <td>${formatKm(stats.total_km)}</td>
          <td>${formatKm(stats.known_km ?? 0)}</td>
          <td>${formatKm(stats.not_known_km ?? 0)}</td>
        </tr>
      `
        )
        .join('')
    : '';

  const reasonRows = summary.by_unknown_reason
    ? Object.entries(summary.by_unknown_reason)
        .slice(0, 12)
        .map(
          ([reason, stats]) => `
        <tr>
          <th scope="row">${escapeHtml(reason)}</th>
          <td>${formatNum(stats.segments)}</td>
          <td>${formatKm(stats.total_km)}</td>
        </tr>
      `
        )
        .join('')
    : '';

  const bikeTotals = summary.bike_totals;
  const schoolTotals = summary.school_zone_totals;

  const m1KnownPct = t.total_km > 0 ? Math.min(100, (t.known_km / t.total_km) * 100) : 0;
  const bikeKnownPct =
    bikeTotals && t.total_km > 0 ? Math.min(100, ((bikeTotals.known_km ?? 0) / t.total_km) * 100) : 0;
  const bikeProhPct =
    bikeTotals && t.total_km > 0 ? Math.min(100, ((bikeTotals.prohibited_km ?? 0) / t.total_km) * 100) : 0;

  const roadTypeChartBars = summary.by_road_type
    ? Object.entries(summary.by_road_type)
        .map(([rtype, stats]) => {
          const pct = stats.total_km > 0 ? Math.min(100, ((stats.known_km ?? 0) / stats.total_km) * 100) : 0;
          return `
            <div class="bar-row">
              <div class="bar-row-meta">
                <span class="bar-label">${escapeHtml(rtype)}</span>
                <span class="bar-value">${pct.toFixed(1)}% · ${escapeHtml(formatKm(stats.total_km))}</span>
              </div>
              <div class="bar-track" role="img" aria-label="${escapeHtml(rtype)} ${pct.toFixed(1)}% known">
                <div class="bar-fill is-indigo" style="width:${pct.toFixed(1)}%"></div>
              </div>
            </div>`;
        })
        .join('')
    : '';

  const maxBasisKm = summary.by_rule_basis
    ? Math.max(1, ...Object.values(summary.by_rule_basis).map((s) => s.total_km))
    : 1;
  const ruleBasisChartBars = summary.by_rule_basis
    ? Object.entries(summary.by_rule_basis)
        .sort((a, b) => b[1].total_km - a[1].total_km)
        .map(([basis, stats]) => {
          const pct = Math.min(100, (stats.total_km / maxBasisKm) * 100);
          const colorCls =
            basis === 'signed_osm'
              ? 'is-emerald'
              : basis === 'state_gazette'
                ? 'is-sky'
                : basis === 'corridor_order'
                  ? 'is-purple'
                  : basis === 'not_known'
                    ? 'is-slate'
                    : 'is-indigo';
          return `
            <div class="bar-row">
              <div class="bar-row-meta">
                <span class="bar-label mono">${escapeHtml(basis)}</span>
                <span class="bar-value">${formatNum(stats.segments)} segs · ${escapeHtml(formatKm(stats.total_km))}</span>
              </div>
              <div class="bar-track" role="img" aria-label="${escapeHtml(basis)} ${escapeHtml(formatKm(stats.total_km))}">
                <div class="bar-fill ${colorCls}" style="width:${pct.toFixed(1)}%"></div>
              </div>
            </div>`;
        })
        .join('')
    : '';

  const extraKpisHtml = [
    bikeTotals
      ? `<div class="kpi-card">
           <div class="kpi-label">Bike (2W) Known Limits</div>
           <div class="kpi-value">${formatNum(bikeTotals.known_segments)}</div>
           <div class="kpi-sub">${escapeHtml(formatKm(bikeTotals.known_km))}${isFiniteNumber(bikeTotals.known_pct_km) ? ` (${bikeTotals.known_pct_km.toFixed(2)}%)` : ''}</div>
           <div class="kpi-meter"><div class="kpi-meter-fill is-emerald" style="width:${bikeKnownPct.toFixed(1)}%"></div><div class="kpi-meter-fill is-crimson" style="width:${bikeProhPct.toFixed(1)}%"></div></div>
         </div>
         <div class="kpi-card">
           <div class="kpi-label">Bike (2W) Prohibited</div>
           <div class="kpi-value kpi-prohibited">${formatNum(bikeTotals.prohibited_segments)}</div>
           <div class="kpi-sub">${escapeHtml(formatKm(bikeTotals.prohibited_km))}</div>
         </div>`
      : '',
    schoolTotals
      ? `<div class="kpi-card">
           <div class="kpi-label">School Zones</div>
           <div class="kpi-value">${formatNum(schoolTotals.school_zone_features ?? schoolTotals.zones ?? schoolTotals.points ?? schoolTotals.tagged_segments ?? schoolTotals.segments)}</div>
           <div class="kpi-sub">${
             isFiniteNumber(schoolTotals.tagged_segments)
               ? `${formatNum(schoolTotals.tagged_segments)} tagged segs${isFiniteNumber(schoolTotals.with_verified_limit_segments) ? ` (${formatNum(schoolTotals.with_verified_limit_segments)} w/ limit)` : ''}`
               : isFiniteNumber(schoolTotals.segments)
                 ? `${formatNum(schoolTotals.segments)} road segs`
                 : 'Caution zones'
           }</div>
         </div>`
      : '',
  ]
    .filter(Boolean)
    .join('');

  return `
    <div class="stats-kpi-grid">
      <div class="kpi-card">
        <div class="kpi-label">Total Road Segments</div>
        <div class="kpi-value">${formatNum(t.segments)}</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Total Mapped Length</div>
        <div class="kpi-value">${formatKm(t.total_km)}</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Car (M1) Known Limits</div>
        <div class="kpi-value">${formatNum(t.known_segments)}</div>
        <div class="kpi-sub">${escapeHtml(formatKm(t.known_km))} (${escapeHtml(knownPctText)})</div>
        <div class="kpi-meter"><div class="kpi-meter-fill is-indigo" style="width:${m1KnownPct.toFixed(1)}%"></div></div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Car (M1) "Not known"</div>
        <div class="kpi-value">${formatNum(t.not_known_segments)}</div>
        <div class="kpi-sub">${escapeHtml(formatKm(t.not_known_km))}</div>
      </div>
      ${extraKpisHtml}
    </div>

    ${
      roadTypeChartBars || ruleBasisChartBars
        ? `<div class="charts-grid">
             ${roadTypeChartBars ? `<div class="chart-card"><h3 class="chart-title">Coverage by Road Type (Car M1)</h3>${roadTypeChartBars}</div>` : ''}
             ${ruleBasisChartBars ? `<div class="chart-card"><h3 class="chart-title">Distribution by Legal Rule Basis</h3>${ruleBasisChartBars}</div>` : ''}
           </div>`
        : ''
    }

    ${
      ruleBasisRows
        ? `<div class="table-scroll" style="margin-block-end: 1rem;">
             <table class="atlas-table">
               <caption>Breakdown by Legal Rule Basis</caption>
               <thead>
                 <tr>
                   <th scope="col">Rule Basis</th>
                   <th scope="col">Segments</th>
                   <th scope="col">Total Length</th>
                 </tr>
               </thead>
               <tbody>${ruleBasisRows}</tbody>
             </table>
           </div>`
        : ''
    }

    ${
      roadTypeRows
        ? `<div class="table-scroll" style="margin-block-end: 1rem;">
             <table class="atlas-table">
               <caption>Breakdown by Road Class</caption>
               <thead>
                 <tr>
                   <th scope="col">Road Type</th>
                   <th scope="col">Segments</th>
                   <th scope="col">Total Length</th>
                   <th scope="col">Known km</th>
                   <th scope="col">Not known km</th>
                 </tr>
               </thead>
               <tbody>${roadTypeRows}</tbody>
             </table>
           </div>`
        : ''
    }

    ${
      reasonRows
        ? `<div class="table-scroll" style="margin-block-end: 1rem;">
             <table class="atlas-table">
               <caption>Reasons Segments Are Marked "Not known"</caption>
               <thead>
                 <tr>
                   <th scope="col">Reason</th>
                   <th scope="col">Segments</th>
                   <th scope="col">Total Length</th>
                 </tr>
               </thead>
               <tbody>${reasonRows}</tbody>
             </table>
           </div>`
        : ''
    }

    <div class="table-scroll">
      <table class="atlas-table">
        <caption>Coverage Breakdown by State / Union Territory (${(summary.by_state ?? []).length})</caption>
        <thead>
          <tr>
            <th scope="col">State / UT</th>
            <th scope="col">Segments</th>
            <th scope="col">Total Length</th>
            <th scope="col">Known</th>
            <th scope="col">Not known</th>
          </tr>
        </thead>
        <tbody>
          ${rows || '<tr><td colspan="5">No state rows loaded.</td></tr>'}
        </tbody>
      </table>
    </div>
  `;
}

function formatTwoWheelerSummary(entry: StateRuleEntry): string {
  const limits = entry.twoWheelerLimits;
  const parts: string[] = [];
  if (limits && typeof limits === 'object') {
    for (const [k, v] of Object.entries(limits)) {
      if (v === null || v === undefined) continue;
      parts.push(`${k}: ${v}`);
    }
  }
  if (parts.length > 0) return parts.join(', ');
  if (entry.twoWheelerStatus === 'prohibited') return 'Prohibited on expressways';
  if (entry.twoWheelerStatus === 'verified' || entry.twoWheelerStatus === 'known') return 'Verified';
  if (entry.twoWheelerStatus === 'morth_default' || entry.morthDefaultApplies !== false) {
    return 'MoRTH S.O. 1522(E): 80/60 (EXPRESSWAY: 80, NH_4_PLUS_LANE: 80, OTHER/URBAN: 60)';
  }
  return 'Not known';
}

function formatSchoolZoneCell(entry: StateRuleEntry): string {
  const hasLimit = isFiniteNumber(entry.schoolZoneLimitKmh) && entry.schoolZoneLimitKmh > 0;
  const limitPart = hasLimit ? `${Math.round(entry.schoolZoneLimitKmh!)} km/h` : '25 km/h (Central Reg. 16(5))';
  if (entry.schoolZoneNote) {
    return `${escapeHtml(limitPart)}<br><span class="cell-note">${escapeHtml(entry.schoolZoneNote)}</span>`;
  }
  return escapeHtml(limitPart);
}

function formatLimitsSummary(
  limits: Record<string, number | null> | undefined,
  entry?: StateRuleEntry
): string {
  if (!limits) {
    if (entry && entry.morthDefaultApplies !== false) {
      return 'MoRTH S.O. 1522(E): EXPRESSWAY: 120, NH_4_PLUS_LANE: 100, OTHER/URBAN: 70';
    }
    return 'Not known';
  }
  const entries = Object.entries(limits).filter(([, v]) => v !== null && v !== undefined);
  if (entries.length === 0) {
    if (!entry || entry.morthDefaultApplies !== false) {
      return 'MoRTH S.O. 1522(E): EXPRESSWAY: 120, NH_4_PLUS_LANE: 100, OTHER/URBAN: 70';
    }
    return 'Follow posted signs';
  }
  return entries.map(([k, v]) => `${k}: ${v}`).join(', ');
}

const MORTH_TRANSPARENCY_NOTE =
  'No separate state-wide Section 112(2) Gazette override found; Central MoRTH S.O. 1522(E) + MV Driving Regs 2017 Reg. 16(5) legally govern unless lower Section 116 signs are posted.';

function formatSourcesCell(entry: StateRuleEntry): string {
  const sources = entry.sources ?? [];
  if (sources.length === 0) {
    const isPunjab = entry.state_code === 'IN-PB' || entry.slug === 'punjab';
    const note = isPunjab
      ? `${MORTH_TRANSPARENCY_NOTE} Secondary press/NGO reports also cite an April 2022 Punjab 25 km/h school-zone notification.`
      : MORTH_TRANSPARENCY_NOTE;
    return escapeHtml(note);
  }

  const items = sources.map((src) => {
    const href = src.url ?? src.officialPortal ?? null;
    const metaParts = [src.notificationNumber, src.date].filter(Boolean).join(' · ');
    const titleHtml = href
      ? `<a href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer">${escapeHtml(src.title)}</a>`
      : `<span>${escapeHtml(src.title)}</span>`;
    return `<li>${titleHtml}${metaParts ? ` <span class="mono">(${escapeHtml(metaParts)})</span>` : ''}</li>`;
  });

  const extraNote =
    entry.status === 'morth_default'
      ? `<div class="cell-note" style="margin-top:0.25rem;">${escapeHtml(MORTH_TRANSPARENCY_NOTE)}</div>`
      : '';
  return `<ul class="source-links-list">${items.join('')}</ul>${extraNote}`;
}

function formatStatusBadge(entry: StateRuleEntry): string {
  if (entry.status === 'verified_stretch_specific') {
    return '<span class="status-badge is-known">State Verified (Stretch)</span>';
  }
  if (entry.verified || entry.status === 'verified') {
    return '<span class="status-badge is-known">State Verified</span>';
  }
  if (entry.status === 'partial_verified') {
    return '<span class="status-badge is-unverified">Corridors + MoRTH</span>';
  }
  if (entry.status === 'morth_default' || entry.morthDefaultApplies !== false) {
    return '<span class="status-badge is-known">MoRTH National Default</span>';
  }
  return '<span class="status-badge is-not-known">Not known</span>';
}

export function renderRulesPanel(rules: RulesIndex | null): string {
  if (!rules) {
    return `<p>Official rules index (<code>rules_index.json</code>) is not loaded yet.</p>`;
  }

  const states = rules.states ?? [];
  const totalCount = rules.summary?.totalStatesAndUTs ?? states.length;
  const verifiedCount =
    rules.summary?.verifiedStateWideOrCityWide ??
    states.filter((s) => s.verified || s.status === 'verified' || s.status === 'verified_stretch_specific').length;
  const partialCount =
    rules.summary?.partialVerifiedCorridorsOnly ??
    states.filter((s) => !s.verified && s.status === 'partial_verified').length;
  const morthDefaultCount =
    rules.summary?.morthNationalDefault ??
    states.filter((s) => !s.verified && s.status === 'morth_default').length;
  const notKnownCount =
    rules.summary?.notKnownStateOrder ??
    Math.max(0, totalCount - verifiedCount - partialCount - morthDefaultCount);

  const summaryBarHtml = `
    <div class="rules-summary-bar">
      <span class="status-badge is-known">${formatNum(verifiedCount)} State Verified</span>
      <span class="status-badge is-unverified">${formatNum(partialCount)} Corridors + MoRTH</span>
      <span class="status-badge is-known">${formatNum(morthDefaultCount)} MoRTH National Default</span>
      <span class="rules-total-label">Total: ${formatNum(totalCount)} States &amp; UTs (${formatNum(notKnownCount)} Unknown)</span>
    </div>
  `;

  const baseline = rules.nationalBaseline;
  const baselineHtml = baseline
    ? `<div class="source-box" style="margin-block-end: 1rem;">
         <div class="source-box-head">
           <strong>${escapeHtml(baseline.jurisdiction ?? baseline.state ?? 'MoRTH National Baseline')}</strong>
           <span class="status-badge is-known">Verified Baseline</span>
         </div>
         <div class="mono" style="margin: 0.25rem 0;"><strong>Car (M1):</strong> ${escapeHtml(formatLimitsSummary(baseline.limits, baseline))}</div>
         ${
           baseline.twoWheelerLimits || baseline.twoWheelerStatus
             ? `<div class="mono" style="margin: 0.25rem 0;"><strong>Bike (2W):</strong> ${escapeHtml(formatTwoWheelerSummary(baseline))}</div>`
             : ''
         }
         ${
           baseline.schoolZoneLimitKmh != null || baseline.schoolZoneNote
             ? `<div class="mono" style="margin: 0.25rem 0;"><strong>School Zone:</strong> ${formatSchoolZoneCell(baseline)}</div>`
             : ''
         }
         ${formatSourcesCell(baseline)}
       </div>`
    : '';

  const rows = states
    .map((entry) => {
      const limitsText = formatLimitsSummary(entry.limits, entry);
      const bikeText = formatTwoWheelerSummary(entry);
      const schoolHtml = formatSchoolZoneCell(entry);
      let corridorNote = '';
      if (Array.isArray(entry.specialCorridors) && entry.specialCorridors.length > 0) {
        corridorNote = ` (+ ${entry.specialCorridors.length} verified corridor rule${entry.specialCorridors.length > 1 ? 's' : ''})`;
      } else if (entry.specialCorridors && typeof entry.specialCorridors === 'object') {
        const corridorNames = Object.keys(entry.specialCorridors);
        if (corridorNames.length > 0) {
          corridorNote = ` (+ ${corridorNames.length} verified corridor${corridorNames.length > 1 ? 's' : ''}: ${corridorNames.join('; ')})`;
        }
      }

      return `
        <tr>
          <th scope="row">${escapeHtml(entry.state)}${entry.state_code ? ` <span class="mono">(${escapeHtml(entry.state_code)})</span>` : ''}</th>
          <td>${formatStatusBadge(entry)}</td>
          <td class="mono">${escapeHtml(limitsText + corridorNote)}</td>
          <td class="mono">${escapeHtml(bikeText)}</td>
          <td>${schoolHtml}</td>
          <td>${formatSourcesCell(entry)}</td>
        </tr>
      `;
    })
    .join('');

  return `
    <p>Car (M1) and Bike (2W) legal speed limits plus School Zone rules sourced strictly from audited <code>.gov.in</code>, <code>.nic.in</code>, and official State/UT Transport Gazette notifications. States without a verified state notification are explicitly marked <strong>Not known</strong>.</p>
    ${summaryBarHtml}
    ${baselineHtml}
    <div class="table-scroll">
      <table class="atlas-table">
        <caption>Official Indian State &amp; UT Speed-Limit Rules (Car M1, Bike 2W &amp; School Zones)</caption>
        <thead>
          <tr>
            <th scope="col">State / UT</th>
            <th scope="col">Verification</th>
            <th scope="col">Car (M1) Limits (km/h)</th>
            <th scope="col">Bike (2W) Limits</th>
            <th scope="col">School Zone</th>
            <th scope="col">Audited Notifications &amp; Gazette Citations</th>
          </tr>
        </thead>
        <tbody>
          ${rows || '<tr><td colspan="6">No state rule entries available.</td></tr>'}
        </tbody>
      </table>
    </div>
  `;
}

function renderSchemaPanel(schemaMarkdown: string | null): string {
  const schemaPreview = schemaMarkdown
    ? `<pre class="schema-pre" role="region" aria-label="Database SCHEMA.md" tabindex="0"><code>${escapeHtml(schemaMarkdown)}</code></pre>`
    : `<p>See <code>database/SCHEMA.md</code> in the repository for the complete GeoJSON and JSONL field specification.</p>`;

  return `
    <p>All dataset artifacts are static files synced under <code>data/</code> (and lazy-loaded per State/UT from <code>data/states/&lt;ISO&gt;.geojson</code>):</p>
    <ul class="raw-links-list">
      <li class="raw-link-card">
        <span><strong>India National Rules JSON</strong> (MoRTH S.O. 1522(E), M1/2W/M2-M3/N/quad/3W &amp; School Zones)</span>
        <a href="./data/rules/india_national_rules.json" target="_blank" rel="noopener">Open JSON</a>
      </li>
      <li class="raw-link-card">
        <span><strong>All 36 States &amp; UTs Rules JSON</strong> (verified overrides + <code>morth_default</code> tags)</span>
        <a href="./data/rules/india_states_rules.json" target="_blank" rel="noopener">Open JSON</a>
      </li>
      <li class="raw-link-card">
        <span><strong>India Expressways JSON</strong> (corridor limits, winter fog &amp; 2W bans)</span>
        <a href="./data/rules/india_expressways.json" target="_blank" rel="noopener">Open JSON</a>
      </li>
      <li class="raw-link-card">
        <span><strong>India National Backbone GeoJSON</strong> (&lt; 5 MB, <code>z4–z8</code> Expressways &amp; NH)</span>
        <a href="./data/geo/india_backbone.geojson" target="_blank" rel="noopener">Open JSON</a>
      </li>
      <li class="raw-link-card">
        <span><strong>India Major Roads GeoJSON</strong> (All-India Expressways &amp; NH)</span>
        <a href="./data/india_major_roads.geojson" target="_blank" rel="noopener">Open JSON</a>
      </li>
      <li class="raw-link-card">
        <span><strong>Per-State / UT GeoJSONs</strong> (36 files: <code>data/states/IN-*.geojson</code>, e.g. Kerala, Maharashtra, Lakshadweep)</span>
        <span>
          <a href="./data/states/IN-KL.geojson" target="_blank" rel="noopener">IN-KL</a> ·
          <a href="./data/states/IN-MH.geojson" target="_blank" rel="noopener">IN-MH</a> ·
          <a href="./data/states/IN-LD.geojson" target="_blank" rel="noopener">IN-LD</a>
        </span>
      </li>
      <li class="raw-link-card">
        <span><strong>School Zones GeoJSON</strong> (Official school-zone markers &amp; corridors)</span>
        <a href="./data/school_zones.geojson" target="_blank" rel="noopener">Open JSON</a>
      </li>
      <li class="raw-link-card">
        <span><strong>Official Rules Index</strong> (All 36 States/UTs Car M1, Bike 2W &amp; School Zone catalog)</span>
        <a href="./data/rules_index.json" target="_blank" rel="noopener">Open JSON</a>
      </li>
      <li class="raw-link-card">
        <span><strong>Coverage Summary</strong> (Segments &amp; km across 36 States/UTs)</span>
        <a href="./data/summary.json" target="_blank" rel="noopener">Open JSON</a>
      </li>
      <li class="raw-link-card">
        <span><strong>Audited Gazette Sources</strong> (Official citations markdown)</span>
        <a href="./data/SOURCES.md" target="_blank" rel="noopener">Open MD</a>
      </li>
    </ul>
    <h3>Schema Specification</h3>
    ${schemaPreview}
  `;
}

export async function initStatsDialog(
  dialog: HTMLDialogElement,
  summary: DatabaseSummary | null,
  rules: RulesIndex | null
): Promise<void> {
  // Light-dismiss fallback for browsers without <dialog closedby="any">
  if (!('closedBy' in HTMLDialogElement.prototype)) {
    const outside = (e: PointerEvent) => {
      const r = dialog.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    let pressedOutside = false;
    dialog.addEventListener('pointerdown', (e) => {
      pressedOutside = outside(e);
    });
    dialog.addEventListener('pointerup', (e) => {
      if (pressedOutside && outside(e)) {
        dialog.close();
      }
    });
  }

  dialog.addEventListener('close', () => {
    dialog.returnValue = '';
  });

  let schemaText: string | null = null;
  try {
    const res = await fetch('./data/SCHEMA.md');
    if (res.ok) {
      schemaText = await res.text();
    }
  } catch (err) {
    console.warn('[atlas] Failed to load SCHEMA.md:', err);
    schemaText = null;
  }

  const panelSummary = document.getElementById('panel-summary');
  const panelRules = document.getElementById('panel-rules');
  const panelSchema = document.getElementById('panel-schema');

  if (panelSummary) panelSummary.innerHTML = renderSummaryPanel(summary);
  if (panelRules) panelRules.innerHTML = renderRulesPanel(rules);
  if (panelSchema) panelSchema.innerHTML = renderSchemaPanel(schemaText);

  const tabs = Array.from(dialog.querySelectorAll<HTMLButtonElement>('[role="tab"]'));
  const panels = Array.from(dialog.querySelectorAll<HTMLElement>('[role="tabpanel"]'));

  const activateTab = (tab: HTMLButtonElement) => {
    const targetId = tab.getAttribute('aria-controls');
    for (const t of tabs) {
      const isSelected = t === tab;
      t.setAttribute('aria-selected', String(isSelected));
      t.classList.toggle('is-active', isSelected);
    }
    for (const p of panels) {
      p.hidden = p.id !== targetId;
    }
  };

  for (const tab of tabs) {
    tab.addEventListener('click', () => activateTab(tab));
    tab.addEventListener('keydown', (e) => {
      const idx = tabs.indexOf(tab);
      if (e.key === 'ArrowRight') {
        e.preventDefault();
        const next = tabs[(idx + 1) % tabs.length];
        next.focus();
        activateTab(next);
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        const prev = tabs[(idx - 1 + tabs.length) % tabs.length];
        prev.focus();
        activateTab(prev);
      }
    });
  }
}
