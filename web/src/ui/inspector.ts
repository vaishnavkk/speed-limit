import type {
  RoadProperties,
  RuleSourceItem,
  SchoolZoneProperties,
  StateRuleEntry,
  VehicleClass,
} from '../types/atlas.ts';
import {
  escapeHtml,
  formatSchoolZoneWarning,
  formatVehicleLimitShort,
  isFiniteNumber,
  resolveVehicleSpeed,
} from '../utils/format.ts';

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
      return 'Other / Small Road';
    default:
      return 'Unknown';
  }
}

export function formatRoadTier(tier: string): string {
  switch (tier) {
    case 'expressway':
      return 'Expressway';
    case 'nh':
      return 'National Highway (NH)';
    case 'sh':
      return 'State Highway (SH)';
    case 'small':
      return 'Small / Other / MDR';
    default:
      return tier;
  }
}

function formatRuleBasis(basis: string | null): string {
  switch (basis) {
    case 'signed_osm':
      return 'Signed OSM maxspeed';
    case 'expressway_override':
      return 'Expressway Corridor Order';
    case 'state_gazette':
    case 'state_override':
      return 'State Gazette Notification';
    case 'corridor_order':
      return 'Verified Corridor Order';
    case 'morth_national_default':
    case 'morth_default':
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

function renderSchoolBannerHtml(
  props: Pick<RoadProperties, 'school_zone' | 'school_name' | 'school_zone_limit_kmh'>,
  compact = false
): string {
  const info = formatSchoolZoneWarning(props);
  if (!info) return '';
  if (compact) {
    return `<div class="school-banner is-compact" role="note">
      <span class="school-icon" aria-hidden="true">S</span>
      <span><strong>${escapeHtml(info.title)}</strong> · ${escapeHtml(info.limitText)}</span>
    </div>`;
  }
  return `<div class="school-banner" role="note">
    <span class="school-icon" aria-hidden="true">S</span>
    <div class="school-banner-text">
      <strong>${escapeHtml(info.title)}</strong>
      <span>School zone speed limit: <strong>${escapeHtml(info.limitText)}</strong></span>
    </div>
  </div>`;
}

export function renderHoverCard(
  el: HTMLElement,
  props: RoadProperties | null,
  vehicleClass: VehicleClass = 'car'
): void {
  if (!props) {
    el.hidden = true;
    el.innerHTML = '';
    return;
  }

  const title = escapeHtml([props.ref, props.name].filter(Boolean).join(' · ') || 'Unnamed road segment');
  const active = resolveVehicleSpeed(props, vehicleClass);
  const otherVehicle: VehicleClass = vehicleClass === 'car' ? 'bike' : 'car';

  let signHtml: string;
  if (active.status === 'prohibited') {
    signHtml = `<span class="hover-sign is-prohibited" aria-label="Prohibited">NO</span>`;
  } else if (active.status === 'known' && active.limitKmh !== null) {
    signHtml = `<span class="hover-sign is-known">${active.limitKmh}</span>`;
  } else {
    signHtml = `<span class="hover-sign is-not-known">?</span>`;
  }

  const activeText = formatVehicleLimitShort(props, vehicleClass);
  const otherText = formatVehicleLimitShort(props, otherVehicle);
  const schoolHtml = renderSchoolBannerHtml(props, true);

  el.innerHTML = `
    <div class="hover-main">
      ${signHtml}
      <div class="hover-info">
        <div class="hover-title">${title}</div>
        <div class="hover-sub">${escapeHtml(props.state)} · ${escapeHtml(formatRoadType(props.road_type))}</div>
        <div class="hover-limits">
          <span class="hover-limit-primary">${escapeHtml(activeText)}</span>
          <span class="hover-sep" aria-hidden="true">·</span>
          <span class="hover-limit-secondary">${escapeHtml(otherText)}</span>
        </div>
      </div>
    </div>
    ${schoolHtml}
  `;
  el.hidden = false;
}

export function renderSchoolZoneHoverCard(el: HTMLElement, zone: SchoolZoneProperties | null): void {
  if (!zone) {
    el.hidden = true;
    el.innerHTML = '';
    return;
  }
  const hasLimit = isFiniteNumber(zone.school_zone_limit_kmh) && zone.school_zone_limit_kmh > 0;
  const limitText = hasLimit ? `${Math.round(zone.school_zone_limit_kmh!)} km/h` : 'Follow posted signs';
  const title = zone.name ? `School Zone — ${zone.name}` : 'School Zone';
  el.innerHTML = `
    <div class="school-banner is-compact" role="note">
      <span class="school-icon" aria-hidden="true">S</span>
      <div>
        <div><strong>${escapeHtml(title)}</strong></div>
        <div>${escapeHtml(zone.state_code ?? 'India')} · ${escapeHtml(limitText)}</div>
      </div>
    </div>
  `;
  el.hidden = false;
}

export function renderSchoolZoneInspector(
  container: HTMLElement,
  clearBtn: HTMLButtonElement,
  zone: SchoolZoneProperties | null
): void {
  if (!zone) {
    renderInspector(container, clearBtn, null);
    return;
  }
  clearBtn.hidden = false;
  const hasLimit = isFiniteNumber(zone.school_zone_limit_kmh) && zone.school_zone_limit_kmh > 0;
  const limitText = hasLimit ? `${Math.round(zone.school_zone_limit_kmh!)} km/h` : 'Follow posted signs';
  const title = zone.name || 'School Zone';

  container.innerHTML = `
    <div class="inspector-card">
      <div class="school-banner" role="note">
        <span class="school-icon" aria-hidden="true">S</span>
        <div class="school-banner-text">
          <strong>School Zone — ${escapeHtml(title)}</strong>
          <span>Official school zone limit: <strong>${escapeHtml(limitText)}</strong></span>
        </div>
      </div>
      <dl class="facts-dl">
        <dt>State / UT</dt>
        <dd>${escapeHtml(zone.state_code ?? '—')}</dd>
        <dt>Status</dt>
        <dd>${escapeHtml(zone.school_zone_status ?? (hasLimit ? 'Verified limit' : 'Follow posted signs'))}</dd>
        <dt>Source</dt>
        <dd>${escapeHtml(zone.source ?? '—')}</dd>
        ${zone.school_zone_note ? `<dt>Note</dt><dd>${escapeHtml(zone.school_zone_note)}</dd>` : ''}
      </dl>
    </div>
  `;
}

export function renderInspector(
  container: HTMLElement,
  clearBtn: HTMLButtonElement,
  props: RoadProperties | null,
  stateRule?: StateRuleEntry | null,
  nationalBaseline?: StateRuleEntry | null,
  vehicleClass: VehicleClass = 'car'
): void {
  if (!props) {
    clearBtn.hidden = true;
    container.innerHTML = `
      <div class="inspector-empty">
        <p>Click any road segment on the map to inspect its Car (M1) and Bike (2W) speed limits, highway classification, lane count, urban/rural status, school zone caution, and official source rule.</p>
        <p class="hint-note">Zoom in to z6+ for State Highways, z9+ for Small / Other / MDR roads &amp; School Zones, and z11+ for all local segments marked <strong>Not known</strong>.</p>
      </div>
    `;
    return;
  }

  clearBtn.hidden = false;
  const active = resolveVehicleSpeed(props, vehicleClass);
  const otherVehicle: VehicleClass = vehicleClass === 'car' ? 'bike' : 'car';
  const vehicleLabel = vehicleClass === 'bike' ? 'Bike (2W)' : 'Car (M1)';
  const isKnown = active.status === 'known' && active.limitKmh !== null;
  const isProhibited = active.status === 'prohibited';

  const title = [props.ref, props.name].filter(Boolean).join(' — ') || 'Unnamed Road Segment';
  const subtitle = `${props.state} · ${formatRoadType(props.road_type)}`;

  let signBlock: string;
  if (isProhibited) {
    signBlock = `<div class="speed-sign-prohibited" aria-label="${escapeHtml(vehicleLabel)} prohibited">
         <div>
           <div class="sign-num">NO</div>
           <div class="sign-unit">2W banned</div>
         </div>
       </div>`;
  } else if (isKnown) {
    signBlock = `<div class="speed-sign-lg" aria-label="${escapeHtml(vehicleLabel)} speed limit ${active.limitKmh} kilometres per hour">
         <div>
           <div class="sign-num">${active.limitKmh}</div>
           <div class="sign-unit">km/h</div>
         </div>
       </div>`;
  } else {
    signBlock = `<div class="speed-sign-unknown" aria-label="${escapeHtml(vehicleLabel)} speed limit not known">?</div>`;
  }

  const statusBadge = isProhibited
    ? `<span class="status-badge is-prohibited">${escapeHtml(vehicleLabel)}: Prohibited</span>`
    : isKnown
      ? props.verified
        ? `<span class="status-badge is-known">${escapeHtml(vehicleLabel)}: Verified Rule</span>`
        : `<span class="status-badge is-unverified">${escapeHtml(vehicleLabel)}: Known Limit</span>`
      : `<span class="status-badge is-not-known">${escapeHtml(vehicleLabel)}: Not known</span>`;

  const secondaryCompareHtml = `
    <div class="vehicle-compare-row">
      <span class="compare-pill ${vehicleClass === 'car' ? 'is-primary' : ''}">${escapeHtml(formatVehicleLimitShort(props, 'car'))}</span>
      <span class="compare-pill ${vehicleClass === 'bike' ? 'is-primary' : ''} ${props.bike_status === 'prohibited' ? 'is-prohibited' : ''}">${escapeHtml(formatVehicleLimitShort(props, 'bike'))}</span>
    </div>
  `;

  const schoolBannerHtml = renderSchoolBannerHtml(props, false);

  const lanesText = isFiniteNumber(props.total_lanes) ? `${props.total_lanes} lanes (total)` : 'Not recorded';
  const dividedText = formatBoolLabel(props.divided, 'Divided carriageway', 'Undivided carriageway');
  const urbanText = props.urban_status
    ? props.urban_status
    : formatBoolLabel(props.in_urban, 'Urban (Municipal / Corp)', 'Non-urban / Rural');
  const lengthText = isFiniteNumber(props.length_km) ? `${props.length_km.toFixed(2)} km` : '—';

  const activeReason = active.reason;
  const reasonHtml = activeReason
    ? `<div class="reason-box ${isProhibited ? 'is-prohibited' : ''}">
         <strong>${isProhibited ? 'Why two-wheelers are prohibited' : isKnown ? 'Note' : `Why ${vehicleLabel} speed limit is Not known`}</strong>
         <span>${escapeHtml(activeReason)}</span>
       </div>`
    : isProhibited
      ? `<div class="reason-box is-prohibited">
           <strong>Why two-wheelers are prohibited</strong>
           <span>Two-wheelers (2W) are restricted from using this access-controlled expressway or corridor under official orders.</span>
         </div>`
      : !isKnown
        ? `<div class="reason-box">
             <strong>Why ${escapeHtml(vehicleLabel)} speed limit is Not known</strong>
             <span>Insufficient verified carriageway or state notification facts to assign a legal limit safely.</span>
           </div>`
        : '';

  const activeBasis = active.ruleBasis ?? (vehicleClass === 'car' ? props.rule_basis : null);
  const relevantSources =
    activeBasis === 'morth_national_default'
      ? nationalBaseline?.sources
      : stateRule?.sources;
  const auditBadge =
    activeBasis === 'morth_national_default'
      ? renderJurisdictionAuditBadge(nationalBaseline)
      : renderJurisdictionAuditBadge(stateRule);
  const citationsHtml = renderCitationLinks(relevantSources);

  const otherNote =
    otherVehicle === 'bike' && props.bike_status === 'not_known' && !props.bike_limit_kmh
      ? ''
      : '';

  const sourceHtml =
    props.source_rule || activeBasis || citationsHtml || auditBadge
      ? `<div class="source-box">
           <div class="source-box-head">
             <strong>Rule Basis &amp; Official Citations</strong>
             ${auditBadge}
           </div>
           ${activeBasis ? `<div>${escapeHtml(formatRuleBasis(activeBasis))}</div>` : ''}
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

      ${schoolBannerHtml}
      ${secondaryCompareHtml}
      ${reasonHtml}
      ${otherNote}

      <dl class="facts-dl">
        <dt>Road Class</dt>
        <dd>${escapeHtml(props.road_class ?? props.road_type)}</dd>
        <dt>Road Tier</dt>
        <dd>${escapeHtml(formatRoadTier(props.road_tier))}</dd>
        <dt>OSM Highway</dt>
        <dd>${escapeHtml(props.highway ?? 'Not recorded')}</dd>
        <dt>Lanes</dt>
        <dd>${escapeHtml(lanesText)}</dd>
        <dt>Carriageway</dt>
        <dd>${escapeHtml(dividedText)}</dd>
        <dt>Area Type</dt>
        <dd>${escapeHtml(urbanText)}</dd>
        ${props.confidence ? `<dt>Confidence</dt><dd>${escapeHtml(props.confidence)}</dd>` : ''}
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
