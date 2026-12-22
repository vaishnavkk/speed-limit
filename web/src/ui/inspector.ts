import type { RoadProperties } from '../types/atlas';

function escapeHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function isFiniteNum(val: unknown): val is number {
  return typeof val === 'number' && Number.isFinite(val);
}

function formatBoolLabel(val: boolean | null | undefined, trueLabel: string, falseLabel: string): string {
  if (val === true) return trueLabel;
  if (val === false) return falseLabel;
  return 'Not recorded';
}

function formatRoadType(roadType: string): string {
  switch (roadType) {
    case 'EXPRESSWAY':
      return 'Expressway';
    case 'NH':
      return 'National Highway (NH)';
    case 'SH':
      return 'State Highway (SH)';
    case 'MDR':
      return 'Major District Road (MDR)';
    case 'OTHER':
      return 'Other Road';
    default:
      return 'Unknown';
  }
}

function formatRuleBasis(basis: string | null): string {
  switch (basis) {
    case 'state_gazette':
      return 'State Gazette Notification';
    case 'corridor_order':
      return 'Verified Corridor Order';
    case 'morth_national_default':
      return 'MoRTH S.O. 1522(E) National Default';
    case 'not_known':
      return 'Not known';
    default:
      return basis ? basis : '—';
  }
}

export function renderHoverCard(el: HTMLElement, props: RoadProperties | null): void {
  if (!props) {
    el.hidden = true;
    el.innerHTML = '';
    return;
  }

  const title = escapeHtml([props.ref, props.name].filter(Boolean).join(' · ') || 'Unnamed road segment');
  const isKnown = props.speed_status === 'known' && isFiniteNum(props.speed_limit_kmh);
  const signHtml = isKnown
    ? `<span class="hover-sign is-known">${props.speed_limit_kmh}</span>`
    : `<span class="hover-sign is-not-known">?</span>`;
  const speedText = isKnown ? `${props.speed_limit_kmh} km/h` : 'Not known';

  el.innerHTML = `
    ${signHtml}
    <div class="hover-info">
      <div class="hover-title">${title}</div>
      <div class="hover-sub">${escapeHtml(props.state)} · ${escapeHtml(formatRoadType(props.road_type))} · ${escapeHtml(speedText)}</div>
    </div>
  `;
  el.hidden = false;
}

export function renderInspector(
  container: HTMLElement,
  clearBtn: HTMLButtonElement,
  props: RoadProperties | null
): void {
  if (!props) {
    clearBtn.hidden = true;
    container.innerHTML = `
      <div class="inspector-empty">
        <p>Click any road segment on the map to inspect its speed limit, highway classification, lane count, urban/rural status, and official source rule.</p>
        <p class="hint-note">Zoom in to z11+ to see all local segments and roads marked <strong>Not known</strong>.</p>
      </div>
    `;
    return;
  }

  clearBtn.hidden = false;
  const isKnown = props.speed_status === 'known' && isFiniteNum(props.speed_limit_kmh);
  const title = [props.ref, props.name].filter(Boolean).join(' — ') || 'Unnamed Road Segment';
  const subtitle = `${props.state} · ${formatRoadType(props.road_type)}`;

  const signBlock = isKnown
    ? `<div class="speed-sign-lg" aria-label="Speed limit ${props.speed_limit_kmh} kilometres per hour">
         <div>
           <div class="sign-num">${props.speed_limit_kmh}</div>
           <div class="sign-unit">km/h</div>
         </div>
       </div>`
    : `<div class="speed-sign-unknown" aria-label="Speed limit not known">?</div>`;

  const statusBadge = isKnown
    ? props.verified
      ? `<span class="status-badge is-known">Verified Rule</span>`
      : `<span class="status-badge is-unverified">Known Limit</span>`
    : `<span class="status-badge is-not-known">Not known</span>`;

  const lanesText = isFiniteNum(props.total_lanes) ? `${props.total_lanes} lanes (total)` : 'Not recorded';
  const dividedText = formatBoolLabel(props.divided, 'Divided carriageway', 'Undivided carriageway');
  const urbanText = formatBoolLabel(props.in_urban, 'Urban (Municipal / Corp)', 'Non-urban / Rural');
  const lengthText = isFiniteNum(props.length_km) ? `${props.length_km.toFixed(2)} km` : '—';

  const reasonHtml = props.reason
    ? `<div class="reason-box">
         <strong>${isKnown ? 'Note' : 'Why speed limit is Not known'}</strong>
         <span>${escapeHtml(props.reason)}</span>
       </div>`
    : !isKnown
      ? `<div class="reason-box">
           <strong>Why speed limit is Not known</strong>
           <span>Insufficient verified carriageway or state notification facts to assign a legal limit safely.</span>
         </div>`
      : '';

  const sourceHtml =
    props.source_rule || props.rule_basis
      ? `<div class="source-box">
           <strong>Rule Basis &amp; Source</strong>
           ${props.rule_basis ? `<div>${escapeHtml(formatRuleBasis(props.rule_basis))}</div>` : ''}
           ${props.source_rule ? `<div>${escapeHtml(props.source_rule)}</div>` : ''}
         </div>`
      : '';

  container.innerHTML = `
    <div class="inspector-card">
      <div class="inspector-hero">
        ${signBlock}
        <div class="hero-meta">
          <h3 class="road-title">${escapeHtml(title)}</h3>
          <p class="road-subtitle">${escapeHtml(subtitle)}</p>
          ${statusBadge}
        </div>
      </div>

      ${reasonHtml}

      <dl class="facts-dl">
        <dt>Road Class</dt>
        <dd>${escapeHtml(props.road_class ?? props.road_type)}</dd>
        <dt>OSM Highway</dt>
        <dd>${escapeHtml(props.highway ?? 'Not recorded')}</dd>
        <dt>Lanes</dt>
        <dd>${escapeHtml(lanesText)}</dd>
        <dt>Carriageway</dt>
        <dd>${escapeHtml(dividedText)}</dd>
        <dt>Area Type</dt>
        <dd>${escapeHtml(urbanText)}</dd>
        <dt>Segment Length</dt>
        <dd>${escapeHtml(lengthText)}</dd>
        <dt>OSM Maxspeed Tag</dt>
        <dd>${escapeHtml(isFiniteNum(props.maxspeed_osm) ? `${props.maxspeed_osm} km/h` : 'Not tagged')}</dd>
        <dt>Posted Sign Override</dt>
        <dd>${escapeHtml(isFiniteNum(props.posted_limit_kmh) ? `${props.posted_limit_kmh} km/h` : 'None')}</dd>
        <dt>OSM Way ID</dt>
        <dd class="mono">${escapeHtml(props.osm_way_id != null ? String(props.osm_way_id) : '—')}</dd>
        <dt>Segment ID</dt>
        <dd class="mono">${escapeHtml(props.id)}</dd>
      </dl>

      ${sourceHtml}
    </div>
  `;
}
