import type { Map as MapLibreMap } from 'maplibre-gl';

const STANDARD_LIMITS = [25, 30, 40, 45, 50, 60, 65, 70, 75, 80, 85, 90, 100, 110, 120];

function renderSpeedSignImage(label: string, isUnknown: boolean): ImageData {
  const size = 64; // 2x pixelRatio -> crisp 32px logical icon
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Could not acquire 2D canvas context for speed shields');
  }

  const cx = size / 2;
  const cy = size / 2;
  const radius = 26;

  // Subtle drop shadow for map legibility without visual clutter
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy + 1.5, radius + 1.5, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(20, 26, 33, 0.2)';
  ctx.fill();
  ctx.restore();

  if (isUnknown) {
    // Muted slate/amber dashed circular badge for "Not known"
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.fillStyle = '#f4efe4';
    ctx.fill();

    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, radius - 2.5, 0, Math.PI * 2);
    ctx.setLineDash([7, 5]);
    ctx.lineWidth = 4.5;
    ctx.strokeStyle = '#b45309';
    ctx.stroke();
    ctx.restore();

    ctx.fillStyle = '#78350f';
    ctx.font = '800 24px "Segoe UI", Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('?', cx, cy + 1);
  } else {
    // Classic Indian IRC circular regulatory speed-limit sign
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.fillStyle = '#ffffff';
    ctx.fill();

    ctx.beginPath();
    ctx.arc(cx, cy, radius - 3, 0, Math.PI * 2);
    ctx.lineWidth = 6.5;
    ctx.strokeStyle = '#c81e1e';
    ctx.stroke();

    const fontSize = label.length >= 3 ? 20 : 23;
    ctx.fillStyle = '#1e242b';
    ctx.font = `800 ${fontSize}px "Segoe UI", Arial, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, cx, cy + 1);
  }

  return ctx.getImageData(0, 0, size, size);
}

function renderProhibitedImage(): ImageData {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Could not acquire 2D canvas context for prohibited shield');
  }

  const cx = size / 2;
  const cy = size / 2;
  const radius = 26;

  // Drop shadow
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy + 1.5, radius + 1.5, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(20, 26, 33, 0.24)';
  ctx.fill();
  ctx.restore();

  // Crimson prohibition disc
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.fillStyle = '#fef2f2';
  ctx.fill();

  ctx.beginPath();
  ctx.arc(cx, cy, radius - 3, 0, Math.PI * 2);
  ctx.lineWidth = 6.5;
  ctx.strokeStyle = '#b91c1c';
  ctx.stroke();

  // Diagonal slash
  ctx.beginPath();
  ctx.moveTo(cx - 14, cy + 14);
  ctx.lineTo(cx + 14, cy - 14);
  ctx.lineWidth = 6;
  ctx.lineCap = 'round';
  ctx.strokeStyle = '#b91c1c';
  ctx.stroke();

  ctx.fillStyle = '#7f1d1d';
  ctx.font = '800 13px "Segoe UI", Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('NO', cx, cy + 1);

  return ctx.getImageData(0, 0, size, size);
}

function renderSchoolZoneBadge(): ImageData {
  const size = 56;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Could not acquire 2D canvas context for school zone badge');
  }

  const cx = size / 2;
  const cy = size / 2;
  const r = 21;

  // Shadow
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(cx, cy - r + 1.5);
  ctx.lineTo(cx + r, cy + 1.5);
  ctx.lineTo(cx, cy + r + 1.5);
  ctx.lineTo(cx - r, cy + 1.5);
  ctx.closePath();
  ctx.fillStyle = 'rgba(20, 26, 33, 0.22)';
  ctx.fill();
  ctx.restore();

  // Amber caution diamond
  ctx.beginPath();
  ctx.moveTo(cx, cy - r);
  ctx.lineTo(cx + r, cy);
  ctx.lineTo(cx, cy + r);
  ctx.lineTo(cx - r, cy);
  ctx.closePath();
  ctx.fillStyle = '#fef3c7';
  ctx.fill();
  ctx.lineWidth = 4;
  ctx.strokeStyle = '#d97706';
  ctx.stroke();

  ctx.fillStyle = '#92400e';
  ctx.font = '800 20px "Segoe UI", Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('S', cx, cy + 1);

  return ctx.getImageData(0, 0, size, size);
}

export function registerSpeedShields(map: MapLibreMap, extraLimits: number[] = []): void {
  const limits = new Set([...STANDARD_LIMITS, ...extraLimits.filter((n) => Number.isFinite(n) && n > 0)]);
  for (const limit of limits) {
    const id = `shield-${limit}`;
    if (!map.hasImage(id)) {
      map.addImage(id, renderSpeedSignImage(String(limit), false), { pixelRatio: 2 });
    }
  }
  if (!map.hasImage('shield-unknown')) {
    map.addImage('shield-unknown', renderSpeedSignImage('?', true), { pixelRatio: 2 });
  }
  if (!map.hasImage('shield-prohibited')) {
    map.addImage('shield-prohibited', renderProhibitedImage(), { pixelRatio: 2 });
  }
  if (!map.hasImage('school-zone-badge')) {
    map.addImage('school-zone-badge', renderSchoolZoneBadge(), { pixelRatio: 2 });
  }
}

export function ensureSpeedShield(map: MapLibreMap, limit: number | null): string {
  if (limit === null || !Number.isFinite(limit) || limit <= 0) {
    return 'shield-unknown';
  }
  const id = `shield-${Math.round(limit)}`;
  if (!map.hasImage(id)) {
    map.addImage(id, renderSpeedSignImage(String(Math.round(limit)), false), { pixelRatio: 2 });
  }
  return id;
}
