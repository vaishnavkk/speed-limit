import type { DatabaseSummary, RulesIndex } from '../types/atlas';

function escapeHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function formatNum(n: number | undefined | null): string {
  if (typeof n !== 'number' || !Number.isFinite(n)) return '—';
  return n.toLocaleString('en-IN');
}

function formatKm(n: number | undefined | null): string {
  if (typeof n !== 'number' || !Number.isFinite(n)) return '—';
  return `${n.toLocaleString('en-IN', { maximumFractionDigits: 1 })} km`;
}

function renderSummaryPanel(summary: DatabaseSummary | null): string {
  if (!summary) {
    return `<p>Database summary is not available yet. Run <code>npm run sync-data</code> after building <code>database/roads/</code>.</p>`;
  }

  const t = summary.totals;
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
        <div class="kpi-label">Known Speed Limits</div>
        <div class="kpi-value">${formatNum(t.known_segments)}</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Marked "Not known"</div>
        <div class="kpi-value">${formatNum(t.not_known_segments)}</div>
      </div>
    </div>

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
        <caption>Coverage Breakdown by State / Region</caption>
        <thead>
          <tr>
            <th scope="col">State</th>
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

function formatLimitsSummary(limits: Record<string, number | null> | undefined): string {
  if (!limits) return 'Not known';
  const entries = Object.entries(limits).filter(([, v]) => v !== null && v !== undefined);
  if (entries.length === 0) return 'All limits Not known (state order unverified)';
  return entries.map(([k, v]) => `${k}: ${v}`).join(', ');
}

function renderRulesPanel(rules: RulesIndex | null): string {
  if (!rules) {
    return `<p>Official rules index (<code>rules_index.json</code>) is not loaded yet.</p>`;
  }

  const baseline = rules.nationalBaseline;
  const baselineHtml = baseline
    ? `<div class="source-box" style="margin-block-end: 1rem;">
         <strong>${escapeHtml(baseline.jurisdiction ?? baseline.state ?? 'MoRTH National Baseline')}</strong>
         <div class="mono" style="margin: 0.25rem 0;">${escapeHtml(formatLimitsSummary(baseline.limits))}</div>
         ${
           baseline.sources?.[0]?.url
             ? `<a href="${escapeHtml(baseline.sources[0].url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(baseline.sources[0].title)}</a>`
             : ''
         }
       </div>`
    : '';

  const rows = (rules.states ?? [])
    .map((entry) => {
      const limitsText = formatLimitsSummary(entry.limits);
      let corridorNote = '';
      if (Array.isArray(entry.specialCorridors) && entry.specialCorridors.length > 0) {
        corridorNote = ` (+ ${entry.specialCorridors.length} verified corridor rule${entry.specialCorridors.length > 1 ? 's' : ''})`;
      } else if (entry.specialCorridors && typeof entry.specialCorridors === 'object') {
        const corridorNames = Object.keys(entry.specialCorridors);
        if (corridorNames.length > 0) {
          corridorNote = ` (+ ${corridorNames.length} verified corridor${corridorNames.length > 1 ? 's' : ''}: ${corridorNames.join('; ')})`;
        }
      }
      const firstSource = entry.sources?.[0];
      const sourceCell = firstSource?.url
        ? `<a href="${escapeHtml(firstSource.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(firstSource.title)}</a>`
        : escapeHtml(
            firstSource?.title ??
              (entry.morthDefaultApplies
                ? 'State order unverified (MoRTH national baseline applies)'
                : 'State order unverified')
          );

      let statusBadge = '<span class="status-badge is-not-known">Not known</span>';
      if (entry.verified) {
        statusBadge = '<span class="status-badge is-known">Verified</span>';
      } else if (entry.status === 'partial_verified') {
        statusBadge = '<span class="status-badge is-unverified">Partial (Corridors)</span>';
      }

      return `
        <tr>
          <th scope="row">${escapeHtml(entry.state)}</th>
          <td>${statusBadge}</td>
          <td class="mono">${escapeHtml(limitsText + corridorNote)}</td>
          <td>${sourceCell}</td>
        </tr>
      `;
    })
    .join('');

  return `
    <p>LMV / M1 passenger vehicle legal limits sourced strictly from official MoRTH and State Transport Gazette notifications. States without a verified state notification are explicitly marked <strong>Not known</strong>.</p>
    ${baselineHtml}
    <div class="table-scroll">
      <table class="atlas-table">
        <caption>Official Indian State &amp; UT Speed-Limit Rules (LMV / M1)</caption>
        <thead>
          <tr>
            <th scope="col">State / UT</th>
            <th scope="col">Verification</th>
            <th scope="col">Limits (km/h)</th>
            <th scope="col">Primary Notification</th>
          </tr>
        </thead>
        <tbody>
          ${rows || '<tr><td colspan="4">No state rule entries available.</td></tr>'}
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
    <p>All dataset artifacts are static files bundled under <code>data/</code> for direct inspection or download:</p>
    <ul class="raw-links-list">
      <li class="raw-link-card">
        <span><strong>India Major Roads GeoJSON</strong> (Expressways &amp; NH corridors)</span>
        <a href="./data/india_major_roads.geojson" target="_blank" rel="noopener">Open JSON</a>
      </li>
      <li class="raw-link-card">
        <span><strong>Kerala Full NH/SH GeoJSON</strong> (Urban-flagged Kerala corridors)</span>
        <a href="./data/kerala_roads.geojson" target="_blank" rel="noopener">Open JSON</a>
      </li>
      <li class="raw-link-card">
        <span><strong>Official Rules Index</strong> (State M1/LMV gazette catalog)</span>
        <a href="./data/rules_index.json" target="_blank" rel="noopener">Open JSON</a>
      </li>
      <li class="raw-link-card">
        <span><strong>Coverage Summary</strong> (Segments &amp; km by state)</span>
        <a href="./data/summary.json" target="_blank" rel="noopener">Open JSON</a>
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
  } catch {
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
