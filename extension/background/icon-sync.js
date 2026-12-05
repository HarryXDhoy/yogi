// Dynamic Chrome Toolbar Extension Icon Renderer (v2.4).
// Renders the user's primary yogiCharacter onto OffscreenCanvas at 16x16 and 32x32
// using the exact 6 Grok-Bot organic silhouettes, gradient fill, eyes, and accessories,
// then updates chrome.action.setIcon({ imageData: { 16, 32 } }).

const HEX_RE = /^#[0-9a-f]{6}$/i;
const FREE_COLORS = Object.freeze(['#885cf5', '#52c47c', '#4080ff', '#1b1a18']);
const LEGACY_FREE_COLOR_MAP = Object.freeze({
  '#111110': '#1b1a18',
  '#1084fe': '#4080ff',
  '#00c853': '#52c47c',
});
const VALID_SHAPES = new Set(['cursor', 'orb', 'clover', 'bean', 'squircle', 'dome']);
const VALID_EYES = new Set(['classic', 'happy', 'wink', 'star', 'dot']);
const FREE_ACCESSORIES = Object.freeze(['none', 'glasses']);
const PRO_ACCESSORIES = Object.freeze(['cap', 'sparkles', 'halo']);
const ALL_ACCESSORIES = new Set([...FREE_ACCESSORIES, ...PRO_ACCESSORIES]);

export function normalizeIconCharacter(raw = {}, { isProOrMax = false } = {}) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const shape = src.shape === 'dot' ? 'orb' : (VALID_SHAPES.has(src.shape) ? src.shape : 'cursor');
  const eyes = VALID_EYES.has(src.eyes) ? src.eyes : 'classic';

  let color = typeof src.color === 'string' && HEX_RE.test(src.color.trim())
    ? src.color.trim().toLowerCase()
    : '#885cf5';
  if (Object.hasOwn(LEGACY_FREE_COLOR_MAP, color)) {
    color = LEGACY_FREE_COLOR_MAP[color];
  }
  if (!isProOrMax && !FREE_COLORS.includes(color)) {
    color = '#885cf5';
  }

  let accessory = ALL_ACCESSORIES.has(src.accessory) ? src.accessory : 'none';
  if (!isProOrMax && !FREE_ACCESSORIES.includes(accessory)) {
    accessory = 'none';
  }

  return { shape, color, eyes, accessory };
}

function hexToRgb(hex) {
  const clean = typeof hex === 'string' && HEX_RE.test(hex) ? hex : '#885cf5';
  return {
    r: parseInt(clean.slice(1, 3), 16),
    g: parseInt(clean.slice(3, 5), 16),
    b: parseInt(clean.slice(5, 7), 16),
  };
}

function hexLuminance(hex) {
  const { r, g, b } = hexToRgb(hex);
  const toLin = (v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * toLin(r) + 0.7152 * toLin(g) + 0.0722 * toLin(b);
}

function mixHex(hex, targetHex, ratio) {
  const a = hexToRgb(hex);
  const b = hexToRgb(targetHex);
  const clamp = (n) => Math.max(0, Math.min(255, Math.round(n)));
  const r = clamp(a.r + (b.r - a.r) * ratio);
  const g = clamp(a.g + (b.g - a.g) * ratio);
  const bl = clamp(a.b + (b.b - a.b) * ratio);
  return `#${[r, g, bl].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}

function drawRoundedRectPath(ctx, x, y, w, h, r) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}

function traceShapePath(ctx, shape) {
  ctx.beginPath();
  if (shape === 'orb') {
    ctx.arc(16, 16, 11.2, 0, Math.PI * 2);
    ctx.closePath();
    return;
  }
  if (shape === 'clover') {
    ctx.moveTo(16, 4.2);
    ctx.bezierCurveTo(19.8, 4.2, 21.8, 7.6, 20.6, 10.6);
    ctx.bezierCurveTo(23.8, 9.6, 27.8, 11.4, 27.8, 15.6);
    ctx.bezierCurveTo(27.8, 19.6, 24.6, 21.8, 21.4, 20.8);
    ctx.bezierCurveTo(22.6, 24.0, 20.4, 27.8, 16, 27.8);
    ctx.bezierCurveTo(11.6, 27.8, 9.4, 24.0, 10.6, 20.8);
    ctx.bezierCurveTo(7.4, 21.8, 4.2, 19.6, 4.2, 15.6);
    ctx.bezierCurveTo(4.2, 11.4, 8.2, 9.6, 11.4, 10.6);
    ctx.bezierCurveTo(10.2, 7.6, 12.2, 4.2, 16, 4.2);
    ctx.closePath();
    return;
  }
  if (shape === 'bean') {
    ctx.moveTo(16.2, 5.4);
    ctx.bezierCurveTo(22.8, 5.2, 27.4, 9.2, 27.4, 15.8);
    ctx.bezierCurveTo(27.4, 22.6, 22.8, 26.8, 16.0, 26.8);
    ctx.bezierCurveTo(11.6, 26.8, 9.2, 24.8, 7.0, 22.6);
    ctx.bezierCurveTo(4.8, 20.4, 4.2, 17.8, 4.8, 14.4);
    ctx.bezierCurveTo(5.5, 10.0, 9.6, 5.6, 16.2, 5.4);
    ctx.closePath();
    return;
  }
  if (shape === 'squircle') {
    drawRoundedRectPath(ctx, 4.4, 4.4, 23.2, 23.2, 8.6);
    return;
  }
  if (shape === 'dome') {
    ctx.moveTo(5.4, 18.6);
    ctx.bezierCurveTo(5.4, 10.4, 10.0, 5.4, 16, 5.4);
    ctx.bezierCurveTo(22.0, 5.4, 26.6, 10.4, 26.6, 18.6);
    ctx.bezierCurveTo(26.6, 23.4, 24.2, 26.2, 19.8, 26.4);
    ctx.lineTo(12.2, 26.4);
    ctx.bezierCurveTo(7.8, 26.2, 5.4, 23.4, 5.4, 18.6);
    ctx.closePath();
    return;
  }
  // Default: organic rounded Grok-Bot cursor silhouette
  ctx.moveTo(6.2, 5.0);
  ctx.bezierCurveTo(5.2, 4.6, 4.4, 5.4, 4.8, 6.4);
  ctx.lineTo(11.4, 26.2);
  ctx.bezierCurveTo(11.9, 27.5, 13.7, 27.6, 14.4, 26.4);
  ctx.lineTo(17.6, 19.8);
  ctx.bezierCurveTo(18.0, 19.0, 18.7, 18.4, 19.6, 18.0);
  ctx.lineTo(26.4, 14.9);
  ctx.bezierCurveTo(27.7, 14.3, 27.6, 12.4, 26.3, 11.9);
  ctx.closePath();
}

function getEyeAnchor(shape) {
  if (shape === 'cursor') return { cxL: 11.6, cxR: 15.8, cy: 13.0 };
  if (shape === 'dome') return { cxL: 12.5, cxR: 19.5, cy: 15.4 };
  if (shape === 'bean') return { cxL: 12.6, cxR: 19.4, cy: 15.8 };
  return { cxL: 12.6, cxR: 19.4, cy: 16.0 };
}

function drawBody(ctx, shape, color) {
  const topCol = mixHex(color, '#ffffff', 0.16);
  const botCol = mixHex(color, '#000000', 0.14);

  if (shape === 'orb') {
    ctx.save();
    ctx.globalAlpha = 0.14;
    ctx.beginPath();
    ctx.arc(16, 16, 13.5, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
    ctx.restore();
  }

  let gradFill = color;
  if (typeof ctx.createLinearGradient === 'function') {
    const grad = ctx.createLinearGradient(4.8, 3.2, 27.2, 29.4);
    grad.addColorStop(0, topCol);
    grad.addColorStop(0.55, color);
    grad.addColorStop(1, botCol);
    gradFill = grad;
  }

  traceShapePath(ctx, shape);
  ctx.fillStyle = gradFill;
  ctx.fill();

  if (typeof ctx.createRadialGradient === 'function') {
    const sheen = ctx.createRadialGradient(10.24, 7.68, 0, 10.24, 7.68, 17.28);
    sheen.addColorStop(0, 'rgba(255, 255, 255, 0.30)');
    sheen.addColorStop(1, 'rgba(255, 255, 255, 0)');
    traceShapePath(ctx, shape);
    ctx.fillStyle = sheen;
    ctx.fill();
  }
}

function drawEyes(ctx, shape, eyes, eyeFill) {
  const { cxL, cxR, cy } = getEyeAnchor(shape);
  ctx.fillStyle = eyeFill;
  ctx.strokeStyle = eyeFill;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  if (eyes === 'happy') {
    ctx.lineWidth = 2.0;
    for (const cx of [cxL, cxR]) {
      ctx.beginPath();
      ctx.moveTo(cx - 2.0, cy + 0.8);
      ctx.quadraticCurveTo(cx, cy - 2.3, cx + 2.0, cy + 0.8);
      ctx.stroke();
    }
    return;
  }

  if (eyes === 'wink') {
    drawRoundedRectPath(ctx, cxL - 1.15, cy - 2.25, 2.3, 4.5, 1.15);
    ctx.fill();
    ctx.lineWidth = 1.95;
    ctx.beginPath();
    ctx.moveTo(cxR - 2.0, cy + 0.3);
    ctx.quadraticCurveTo(cxR, cy - 1.8, cxR + 2.0, cy + 0.3);
    ctx.stroke();
    return;
  }

  if (eyes === 'star') {
    for (const cx of [cxL, cxR]) {
      ctx.beginPath();
      ctx.moveTo(cx, cy - 2.5);
      ctx.lineTo(cx + 0.75, cy - 0.75);
      ctx.lineTo(cx + 2.5, cy);
      ctx.lineTo(cx + 0.75, cy + 0.75);
      ctx.lineTo(cx, cy + 2.5);
      ctx.lineTo(cx - 0.75, cy + 0.75);
      ctx.lineTo(cx - 2.5, cy);
      ctx.lineTo(cx - 0.75, cy - 0.75);
      ctx.closePath();
      ctx.fill();
    }
    return;
  }

  if (eyes === 'dot') {
    for (const cx of [cxL, cxR]) {
      ctx.beginPath();
      ctx.arc(cx, cy, 1.6, 0, Math.PI * 2);
      ctx.fill();
    }
    return;
  }

  // Classic rounded vertical eyes
  drawRoundedRectPath(ctx, cxL - 1.2, cy - 2.35, 2.4, 4.7, 1.2);
  ctx.fill();
  drawRoundedRectPath(ctx, cxR - 1.2, cy - 2.35, 2.4, 4.7, 1.2);
  ctx.fill();
}

function drawAccessory(ctx, accessory, shape) {
  if (!accessory || accessory === 'none') return;
  const { cxL, cxR, cy } = getEyeAnchor(shape);

  if (accessory === 'glasses') {
    ctx.save();
    ctx.strokeStyle = '#1b1a18';
    ctx.fillStyle = 'rgba(255, 255, 255, 0.16)';
    ctx.lineWidth = 1.35;
    for (const cx of [cxL, cxR]) {
      ctx.beginPath();
      ctx.arc(cx, cy, 2.7, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.moveTo(cxL + 2.7, cy);
    ctx.lineTo(cxR - 2.7, cy);
    ctx.stroke();
    ctx.restore();
    return;
  }

  if (accessory === 'halo') {
    const cx = shape === 'cursor' ? 13.7 : 16;
    const haloY = shape === 'cursor' ? 4.4 : 4.2;
    ctx.save();
    ctx.strokeStyle = '#f59e0b';
    ctx.lineWidth = 1.7;
    ctx.beginPath();
    if (typeof ctx.ellipse === 'function') {
      ctx.ellipse(cx, haloY, 6.2, 1.9, 0, 0, Math.PI * 2);
    } else {
      ctx.translate?.(cx, haloY);
      ctx.scale?.(6.2, 1.9);
      ctx.arc(0, 0, 1, 0, Math.PI * 2);
    }
    ctx.stroke();
    ctx.restore();
    return;
  }

  if (accessory === 'cap') {
    const x = shape === 'cursor' ? 8 : 8.5;
    const y = shape === 'cursor' ? 6.5 : 5.5;
    ctx.save();
    ctx.fillStyle = '#1b1a18';
    ctx.strokeStyle = '#1b1a18';
    ctx.lineCap = 'round';
    ctx.lineWidth = 2.0;
    ctx.beginPath();
    ctx.moveTo(x, y + 3);
    ctx.bezierCurveTo(x + 1.5, y - 2, x + 13, y - 2, x + 14.5, y + 3);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(x - 1, y + 3);
    ctx.lineTo(x + 17.5, y + 3);
    ctx.stroke();
    ctx.restore();
    return;
  }

  if (accessory === 'sparkles') {
    ctx.save();
    ctx.fillStyle = '#f59e0b';
    ctx.beginPath();
    ctx.moveTo(25.5, 4);
    ctx.lineTo(26.3, 6.2);
    ctx.lineTo(28.5, 7);
    ctx.lineTo(26.3, 7.8);
    ctx.lineTo(25.5, 10);
    ctx.lineTo(24.7, 7.8);
    ctx.lineTo(22.5, 7);
    ctx.lineTo(24.7, 6.2);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#a98bff';
    ctx.beginPath();
    ctx.arc(5.5, 24.5, 1.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
}

export function renderIconImageData(character = {}, size = 32, { isProOrMax = false } = {}) {
  if (typeof globalThis.OffscreenCanvas !== 'function') return null;
  const px = Math.max(16, Math.min(128, Math.round(Number(size) || 32)));
  const ch = normalizeIconCharacter(character, { isProOrMax });

  const canvas = new globalThis.OffscreenCanvas(px, px);
  const ctx = canvas.getContext?.('2d');
  if (!ctx || typeof ctx.getImageData !== 'function') return null;

  ctx.clearRect(0, 0, px, px);
  ctx.save();
  const scale = px / 32;
  if (typeof ctx.scale === 'function') {
    ctx.scale(scale, scale);
  }

  drawBody(ctx, ch.shape, ch.color);
  const eyeFill = hexLuminance(ch.color) >= 0.25 ? '#131211' : '#ffffff';
  drawEyes(ctx, ch.shape, ch.eyes, eyeFill);
  drawAccessory(ctx, ch.accessory, ch.shape);

  ctx.restore();
  return ctx.getImageData(0, 0, px, px);
}

export async function syncToolbarIcon({ character, isProOrMax } = {}) {
  if (typeof globalThis.OffscreenCanvas !== 'function') {
    return { ok: false, skipped: true };
  }
  const setIcon = globalThis.chrome?.action?.setIcon;
  if (typeof setIcon !== 'function') {
    return { ok: false, skipped: true };
  }

  try {
    let resolvedCharacter = character;
    let resolvedPaid = isProOrMax;

    if (resolvedCharacter === undefined) {
      const sync = await globalThis.chrome?.storage?.sync?.get?.(['yogiCharacter']).catch(() => ({}));
      resolvedCharacter = sync?.yogiCharacter || null;
    }
    if (resolvedPaid === undefined) {
      const local = await globalThis.chrome?.storage?.local?.get?.(['yogiPlanIsPaid']).catch(() => ({}));
      resolvedPaid = Boolean(local?.yogiPlanIsPaid);
    }

    const normalized = normalizeIconCharacter(resolvedCharacter, { isProOrMax: Boolean(resolvedPaid) });
    const img16 = renderIconImageData(normalized, 16, { isProOrMax: Boolean(resolvedPaid) });
    const img32 = renderIconImageData(normalized, 32, { isProOrMax: Boolean(resolvedPaid) });
    if (!img16 || !img32) {
      return { ok: false, skipped: true };
    }

    await setIcon.call(globalThis.chrome.action, {
      imageData: {
        16: img16,
        32: img32,
      },
    });
    return { ok: true, character: normalized };
  } catch {
    return { ok: false, skipped: true };
  }
}
