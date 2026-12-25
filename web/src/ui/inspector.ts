import type { RoadProperties, RuleSourceItem, StateRuleEntry } from '../types/atlas.ts';
import { escapeHtml, isFiniteNumber } from '../utils/format.ts';

function formatBoolLabel(val: boolean | null | undefined, trueLabel: string, falseLabel: string): string {
  if (val === true) return trueLabel;
  if (val === false) return falseLabel;
  return 'Not recorded';
}

export function formatRoadType(roadType: string): string {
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
      return 'Other / UT Road';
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

export function renderJurisdictionAuditBadge(entry: StateRuleEntry | null | undefined): string {
  if (!entry) return '';
  if (entry.verified || entry.status === 'verified' || entry.status === 'verified_stretch_specific') {
    const label = entry.status === 'verified_stretch_specific' ? 'Verified (Stretch)' : 'Verified Gazette';
    return `<span class="status-badge is-known">${escapeHtml(label)}</span>`;
  }
  if (entry.status === 'partial_verified') {
    return '<span class="status-badge is-unverified">Partial (Corridors)</span>';
  }
  return '<span class="status-badge is-not-known">Not known</span>';
}

function renderCitationLinks(
  sources: RuleSourceItem[] | undefined,
  maxItems = 3
): string {
  if (!sources || sources.length === 0) return '';
  const items = sources.slice(0, maxItems).map((src) => {
    const meta = [src.notificationNumber, src.date].filter(Boolean).join(' · ');
    const linkTarget = src.url ?? src.officialPortal ?? null;
    const titleHtml = linkTarget
      ? `<a href="${escapeHtml(linkTarget)}" target="_blank" rel="noopener noreferrer">${escapeHtml(src.title)}</a>`
      : `<span>${escapeHtml(src.title)}</span>`;
    return `<li>${titleHtml}${meta ? ` <span class="mono">(${escapeHtml(meta)})</span>` : ''}</li>`;
  });
  return `<ul class="inspector-citations">${items.join('')}</ul>`;
}

export function renderHoverCard(el: HTMLElement, props: RoadProperties | null): void {
  if (!props) {
    el.hidden = true;
    el.innerHTML = '';
    return;
  }

  const title = escapeHtml([props.ref, props.name].filter(Boolean).join(' · ') || 'Unnamed road segment');
  const isKnown = props.speed_status === 'known' && isFiniteNumber(props.speed_limit_kmh);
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
  props: RoadProperties | null,
  stateRule?: StateRuleEntry | null,
  nationalBaseline?: StateRuleEntry | null
): void {
  if (!props) {
    clearBtn.hidden = true;
    container.innerHTML = `
      <div class="inspector-empty">
        <p>Click any road segment on the map to inspect its speed limit, highway classification, lane count, urban/rural status, and official source rule.</p>
        <p class="hint-note">Zoom in to z8+ for lazy-loaded State Highways / UT roads, and z11+ for all local segments marked <strong>Not known</strong>.</p>
      </div>
    `;
    return;
  }

  clearBtn.hidden = false;
  const isKnown = props.speed_status === 'known' && isFiniteNumber(props.speed_limit_kmh);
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

  const lanesText = isFiniteNumber(props.total_lanes) ? `${props.total_lanes} lanes (total)` : 'Not recorded';
  const dividedText = formatBoolLabel(props.divided, 'Divided carriageway', 'Undivided carriageway');
  const urbanText = formatBoolLabel(props.in_urban, 'Urban (Municipal / Corp)', 'Non-urban / Rural');
  const lengthText = isFiniteNumber(props.length_km) ? `${props.length_km.toFixed(2)} km` : '—';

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

  const relevantSources =
    props.rule_basis === 'morth_national_default'
      ? nationalBaseline?.sources
      : stateRule?.sources;
  const auditBadge =
    props.rule_basis === 'morth_national_default'
      ? renderJurisdictionAuditBadge(nationalBaseline)
      : renderJurisdictionAuditBadge(stateRule);
  const citationsHtml = renderCitationLinks(relevantSources);

  const sourceHtml =
    props.source_rule || props.rule_basis || citationsHtml || auditBadge
      ? `<div class="source-box">
           <div class="source-box-head">
             <strong>Rule Basis &amp; Official Citations</strong>
             ${auditBadge}
           </div>
           ${props.rule_basis ? `<div>${escapeHtml(formatRuleBasis(props.rule_basis))}</div>` : ''}
           ${props.source_rule ? `<div class="source-rule-text">${escapeHtml(props.source_rule)}</div>` : ''}
           ${citationsHtml}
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
        <dd>${escapeHtml(isFiniteNumber(props.maxspeed_osm) ? `${props.maxspeed_osm} km/h` : 'Not tagged')}</dd>
        <dt>Posted Sign Override</dt>
        <dd>${escapeHtml(isFiniteNumber(props.posted_limit_kmh) ? `${props.posted_limit_kmh} km/h` : 'None')}</dd>
        <dt>OSM Way ID</dt>
        <dd class="mono">${escapeHtml(props.osm_way_id != null ? String(props.osm_way_id) : '—')}</dd>
        <dt>Segment ID</dt>
        <dd class="mono">${escapeHtml(props.id)}</dd>
      </dl>

      ${sourceHtml}
    </div>
  `;
}
