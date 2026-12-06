// Unified Grok-Bot Living Character SVG & ChatGPT Pets Sprite-Sheet Renderer (v2.2).
// Shared across Side Panel header, Always-On Corner Launcher, Live On-Page Yogi Cursor, Onboarding, Landing, and Character Studio.

(function initYogiPetRenderer(global) {
  const FREE_COLORS = Object.freeze(['#885cf5', '#52c47c', '#4080ff', '#1b1a18']);
  const PRO_COLORS = Object.freeze(['#f97316', '#ef4444', '#4fbba8', '#f59e0b', '#d9468f']);
  const LEGACY_FREE_COLOR_MAP = Object.freeze({
    '#111110': '#1b1a18',
    '#1084fe': '#4080ff',
    '#00c853': '#52c47c',
  });
  const FREE_ACCESSORIES = Object.freeze(['none', 'glasses', 'sprout', 'ribbon']);
  const PRO_ACCESSORIES = Object.freeze(['cap', 'sparkles', 'halo', 'crown', 'headphones', 'sunglasses', 'beret', 'flower', 'wizard']);
  const VALID_SHAPES = new Set(['cursor', 'orb', 'clover', 'bean', 'squircle', 'dome']);
  const VALID_EYES = new Set(['classic', 'happy', 'wink', 'star', 'dot']);
  const VALID_PERSONAS = new Set(['warm_polite', 'friendly_casual', 'concise_pro', 'energetic_coach']);
  const HEX_RE = /^#[0-9a-f]{6}$/i;

  let svgGradSeq = 0;

  const DEFAULT_CHARACTER = Object.freeze({
    name: '',
    persona: 'warm_polite',
    customBio: '',
    shape: 'cursor',
    color: '#885cf5',
    eyes: 'classic',
    accessory: 'none',
    useCustomPet: false,
    customPetId: null,
  });

  function normalizeShape(rawShape) {
    if (rawShape === 'dot') return 'orb';
    return VALID_SHAPES.has(rawShape) ? rawShape : 'cursor';
  }

  function normalizeCharacter(raw = {}, { isProOrMax = false } = {}) {
    const src = raw && typeof raw === 'object' ? raw : {};
    const shape = normalizeShape(src.shape);
    const eyes = VALID_EYES.has(src.eyes) ? src.eyes : 'classic';
    const persona = VALID_PERSONAS.has(src.persona) ? src.persona : 'warm_polite';

    let color = typeof src.color === 'string' && HEX_RE.test(src.color) ? src.color.toLowerCase() : '#885cf5';
    if (Object.hasOwn(LEGACY_FREE_COLOR_MAP, color)) {
      color = LEGACY_FREE_COLOR_MAP[color];
    }
    if (!isProOrMax && !FREE_COLORS.includes(color)) {
      color = '#885cf5';
    }

    let accessory = [...FREE_ACCESSORIES, ...PRO_ACCESSORIES].includes(src.accessory) ? src.accessory : 'none';
    if (!isProOrMax && !FREE_ACCESSORIES.includes(accessory)) {
      accessory = 'none';
    }

    return {
      name: typeof src.name === 'string' ? src.name.trim().slice(0, 20) : '',
      persona,
      customBio: typeof src.customBio === 'string' ? src.customBio.trim().slice(0, 160) : '',
      shape,
      color,
      eyes,
      accessory,
      useCustomPet: Boolean(isProOrMax && src.useCustomPet),
      customPetId: isProOrMax && typeof src.customPetId === 'string' ? src.customPetId : null,
    };
  }

  function mapYogiStateToPetState(status) {
    if (status === 'running') return 'running';
    if (status === 'awaiting_approval' || status === 'paused') return 'waiting';
    if (status === 'error') return 'failed';
    if (status === 'done') return 'review';
    return 'idle';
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

  function getEyeAnchor(shape) {
    if (shape === 'cursor') return { cxL: 11.6, cxR: 15.8, cy: 13.0 };
    if (shape === 'dome') return { cxL: 12.5, cxR: 19.5, cy: 15.4 };
    if (shape === 'bean') return { cxL: 12.6, cxR: 19.4, cy: 15.8 };
    return { cxL: 12.6, cxR: 19.4, cy: 16.0 };
  }

  function renderEyesMarkup(eyes, shape, state, eyeFill) {
    const { cxL, cxR, cy } = getEyeAnchor(shape);
    let inner = '';

    if (state === 'done' || eyes === 'happy') {
      inner = `
        <path d="M ${cxL - 2} ${cy + 0.8} Q ${cxL} ${cy - 2.3} ${cxL + 2} ${cy + 0.8}" stroke="${eyeFill}" stroke-width="1.9" stroke-linecap="round" fill="none"/>
        <path d="M ${cxR - 2} ${cy + 0.8} Q ${cxR} ${cy - 2.3} ${cxR + 2} ${cy + 0.8}" stroke="${eyeFill}" stroke-width="1.9" stroke-linecap="round" fill="none"/>
      `;
    } else if (eyes === 'wink') {
      inner = `
        <rect x="${cxL - 1.1}" y="${cy - 2.2}" width="2.2" height="4.4" rx="1.1" fill="${eyeFill}"/>
        <path d="M ${cxR - 2} ${cy + 0.3} Q ${cxR} ${cy - 1.8} ${cxR + 2} ${cy + 0.3}" stroke="${eyeFill}" stroke-width="1.9" stroke-linecap="round" fill="none"/>
      `;
    } else if (eyes === 'star') {
      inner = `
        <path d="M ${cxL} ${cy - 2.4} L ${cxL + 0.7} ${cy - 0.7} L ${cxL + 2.4} ${cy} L ${cxL + 0.7} ${cy + 0.7} L ${cxL} ${cy + 2.4} L ${cxL - 0.7} ${cy + 0.7} L ${cxL - 2.4} ${cy} L ${cxL - 0.7} ${cy - 0.7} Z" fill="${eyeFill}"/>
        <path d="M ${cxR} ${cy - 2.4} L ${cxR + 0.7} ${cy - 0.7} L ${cxR + 2.4} ${cy} L ${cxR + 0.7} ${cy + 0.7} L ${cxR} ${cy + 2.4} L ${cxR - 0.7} ${cy + 0.7} L ${cxR - 2.4} ${cy} L ${cxR - 0.7} ${cy - 0.7} Z" fill="${eyeFill}"/>
      `;
    } else if (eyes === 'dot') {
      inner = `
        <circle cx="${cxL}" cy="${cy}" r="1.5" fill="${eyeFill}"/>
        <circle cx="${cxR}" cy="${cy}" r="1.5" fill="${eyeFill}"/>
      `;
    } else {
      inner = `
        <rect x="${cxL - 1.15}" y="${cy - 2.3}" width="2.3" height="4.6" rx="1.15" fill="${eyeFill}"/>
        <rect x="${cxR - 1.15}" y="${cy - 2.3}" width="2.3" height="4.6" rx="1.15" fill="${eyeFill}"/>
      `;
    }

    const workingAttr = state === 'running' ? ' data-yogi-working-eyes="true"' : '';
    const browMarkup = state === 'running'
      ? `
        <path d="M ${cxL - 2.3} ${cy - 3.6} L ${cxL + 1.8} ${cy - 2.4}" stroke="${eyeFill}" stroke-width="1.45" stroke-linecap="round"/>
        <path d="M ${cxR + 2.3} ${cy - 3.6} L ${cxR - 1.8} ${cy - 2.4}" stroke="${eyeFill}" stroke-width="1.45" stroke-linecap="round"/>
      `
      : '';

    return `<g data-yogi-eyes${workingAttr} style="transform-origin: center; transition: transform 70ms ease-out;">${inner}${browMarkup}</g>`;
  }

  function renderWorkFxMarkup(shape, color, state) {
    if (state !== 'running') return '';
    const fxColor = hexLuminance(color) < 0.08 ? '#e8e6e1' : color;
    const sparkSecondary = '#fde68a';
    if (shape === 'cursor') {
      return `
        <g data-yogi-work-fx aria-hidden="true">
          <path d="M 3.2 18.8 A 13.5 13.5 0 0 1 11.2 3.2" stroke="${fxColor}" stroke-width="1.4" stroke-linecap="round" opacity="0.72" fill="none"/>
          <path d="M 27.6 5.4 L 28.3 7.2 L 30.1 7.9 L 28.3 8.6 L 27.6 10.4 L 26.9 8.6 L 25.1 7.9 L 26.9 7.2 Z" fill="${fxColor}"/>
          <path d="M 5.4 23.6 L 5.9 25.0 L 7.3 25.5 L 5.9 26.0 L 5.4 27.4 L 4.9 26.0 L 3.5 25.5 L 4.9 25.0 Z" fill="${sparkSecondary}"/>
        </g>
      `;
    }
    return `
      <g data-yogi-work-fx aria-hidden="true">
        <path d="M 3.2 15.6 A 13.0 13.0 0 0 1 15.6 3.0" stroke="${fxColor}" stroke-width="1.4" stroke-linecap="round" opacity="0.72" fill="none"/>
        <path d="M 28.8 16.4 A 13.0 13.0 0 0 1 16.4 29.0" stroke="${fxColor}" stroke-width="1.4" stroke-linecap="round" opacity="0.58" fill="none"/>
        <path d="M 27.2 4.2 L 27.9 6.0 L 29.7 6.7 L 27.9 7.4 L 27.2 9.2 L 26.5 7.4 L 24.7 6.7 L 26.5 6.0 Z" fill="${fxColor}"/>
        <path d="M 4.8 23.2 L 5.3 24.6 L 6.7 25.1 L 5.3 25.6 L 4.8 27.0 L 4.3 25.6 L 2.9 25.1 L 4.3 24.6 Z" fill="${sparkSecondary}"/>
      </g>
    `;
  }

  function renderAccessoryMarkup(accessory, shape, color = '#885cf5') {
    const { cxL, cxR, cy } = getEyeAnchor(shape);
    const isDarkBody = hexLuminance(color) < 0.08;
    const rim = isDarkBody ? '#e8e6e1' : '#131211';

    if (accessory === 'glasses') {
      const gCxL = shape === 'cursor' ? cxL - 1.65 : cxL - 0.65;
      const gCxR = shape === 'cursor' ? cxR + 1.65 : cxR + 0.65;
      return `
        <circle cx="${gCxL}" cy="${cy}" r="3.55" stroke="${rim}" stroke-width="1.65" fill="rgba(255,255,255,0.22)"/>
        <circle cx="${gCxR}" cy="${cy}" r="3.55" stroke="${rim}" stroke-width="1.65" fill="rgba(255,255,255,0.22)"/>
        <path d="M ${gCxL - 1.7} ${cy - 1.4} L ${gCxL - 0.5} ${cy - 2.3}" stroke="#ffffff" stroke-width="1.05" stroke-linecap="round" opacity="0.88"/>
        <path d="M ${gCxR - 1.7} ${cy - 1.4} L ${gCxR - 0.5} ${cy - 2.3}" stroke="#ffffff" stroke-width="1.05" stroke-linecap="round" opacity="0.88"/>
        <line x1="${gCxL + 3.55}" y1="${cy}" x2="${gCxR - 3.55}" y2="${cy}" stroke="${rim}" stroke-width="1.65" stroke-linecap="round"/>
      `;
    }
    if (accessory === 'sunglasses') {
      const gCxL = shape === 'cursor' ? cxL - 1.45 : cxL - 0.55;
      const gCxR = shape === 'cursor' ? cxR + 1.45 : cxR + 0.55;
      const lensW = 6.2;
      const lensH = 4.6;
      const lensTop = cy - lensH / 2;
      return `
        <rect x="${gCxL - lensW / 2}" y="${lensTop}" width="${lensW}" height="${lensH}" rx="1.6" fill="#131211" stroke="${rim}" stroke-width="1.2"/>
        <rect x="${gCxR - lensW / 2}" y="${lensTop}" width="${lensW}" height="${lensH}" rx="1.6" fill="#131211" stroke="${rim}" stroke-width="1.2"/>
        <path d="M ${gCxL + lensW / 2} ${cy - 0.4} L ${gCxR - lensW / 2} ${cy - 0.4}" stroke="${rim}" stroke-width="1.5" stroke-linecap="round"/>
        <path d="M ${gCxL - 1.8} ${cy - 0.9} L ${gCxL - 0.5} ${cy - 1.8}" stroke="#ffffff" stroke-width="1.0" stroke-linecap="round" opacity="0.55"/>
        <path d="M ${gCxR - 1.8} ${cy - 0.9} L ${gCxR - 0.5} ${cy - 1.8}" stroke="#ffffff" stroke-width="1.0" stroke-linecap="round" opacity="0.55"/>
      `;
    }
    if (accessory === 'sprout') {
      const cx = shape === 'cursor' ? 9.6 : 16;
      const baseY = shape === 'cursor' ? 6.2 : 5.4;
      return `
        <path d="M ${cx} ${baseY} Q ${cx - 0.4} ${baseY - 2.6} ${cx + 0.4} ${baseY - 4.2}" stroke="#16a34a" stroke-width="1.6" stroke-linecap="round" fill="none"/>
        <path d="M ${cx} ${baseY - 3.1} C ${cx - 3.6} ${baseY - 5.2} ${cx - 4.6} ${baseY - 2.2} ${cx - 0.2} ${baseY - 2.2} Z" fill="#52c47c"/>
        <path d="M ${cx + 0.3} ${baseY - 3.6} C ${cx + 3.8} ${baseY - 6.0} ${cx + 4.8} ${baseY - 2.6} ${cx + 0.4} ${baseY - 2.4} Z" fill="#22c55e"/>
      `;
    }
    if (accessory === 'ribbon') {
      const rx = shape === 'cursor' ? 14.6 : 21.4;
      const ry = shape === 'cursor' ? 7.4 : 6.8;
      return `
        <path d="M ${rx} ${ry} L ${rx - 3.4} ${ry - 2.2} Q ${rx - 4.2} ${ry} ${rx - 3.2} ${ry + 2.2} Z" fill="#f43f5e"/>
        <path d="M ${rx} ${ry} L ${rx + 3.4} ${ry - 2.2} Q ${rx + 4.2} ${ry} ${rx + 3.2} ${ry + 2.2} Z" fill="#fb7185"/>
        <rect x="${rx - 1.1}" y="${ry - 1.1}" width="2.2" height="2.2" rx="1.1" fill="#be123c"/>
      `;
    }
    if (accessory === 'halo') {
      const cx = shape === 'cursor' ? 13.7 : 16;
      const haloY = shape === 'cursor' ? 4.4 : 4.2;
      return `<ellipse cx="${cx}" cy="${haloY}" rx="6.2" ry="1.9" stroke="#f59e0b" stroke-width="1.7" fill="none"/>`;
    }
    if (accessory === 'cap') {
      const x = shape === 'cursor' ? 8 : 8.5;
      const y = shape === 'cursor' ? 6.5 : 5.5;
      const capFill = isDarkBody ? '#4b5563' : '#1b1a18';
      return `
        <path d="M ${x} ${y + 3} C ${x + 1.5} ${y - 2} ${x + 13} ${y - 2} ${x + 14.5} ${y + 3} Z" fill="${capFill}"/>
        <path d="M ${x - 1} ${y + 3} L ${x + 17.5} ${y + 3}" stroke="${capFill}" stroke-width="2" stroke-linecap="round"/>
      `;
    }
    if (accessory === 'sparkles') {
      return `
        <path d="M 25.5 4 L 26.3 6.2 L 28.5 7 L 26.3 7.8 L 25.5 10 L 24.7 7.8 L 22.5 7 L 24.7 6.2 Z" fill="#f59e0b"/>
        <path d="M 5.6 21.8 L 6.2 23.4 L 7.8 24.0 L 6.2 24.6 L 5.6 26.2 L 5.0 24.6 L 3.4 24.0 L 5.0 23.4 Z" fill="#38bdf8"/>
      `;
    }
    if (accessory === 'crown') {
      const cx = shape === 'cursor' ? 11.4 : 16;
      const baseY = shape === 'cursor' ? 6.8 : 6.0;
      return `
        <path d="M ${cx - 5.2} ${baseY} L ${cx - 6.0} ${baseY - 4.4} L ${cx - 2.4} ${baseY - 2.0} L ${cx} ${baseY - 5.4} L ${cx + 2.4} ${baseY - 2.0} L ${cx + 6.0} ${baseY - 4.4} L ${cx + 5.2} ${baseY} Z" fill="#f59e0b" stroke="#b45309" stroke-width="0.7" stroke-linejoin="round"/>
        <path d="M ${cx} ${baseY - 2.5} L ${cx + 0.9} ${baseY - 1.5} L ${cx} ${baseY - 0.5} L ${cx - 0.9} ${baseY - 1.5} Z" fill="#fef08a"/>
      `;
    }
    if (accessory === 'headphones') {
      const cx = shape === 'cursor' ? 14.0 : 16;
      const bandY = shape === 'cursor' ? 13.5 : 15.2;
      const rx = shape === 'cursor' ? 9.8 : 11.4;
      const bandCol = isDarkBody ? '#e8e6e1' : '#27272a';
      return `
        <path d="M ${cx - rx} ${bandY} C ${cx - rx} ${bandY - 11.5} ${cx + rx} ${bandY - 11.5} ${cx + rx} ${bandY}" stroke="${bandCol}" stroke-width="1.9" stroke-linecap="round" fill="none"/>
        <rect x="${cx - rx - 1.6}" y="${bandY - 2.6}" width="3.2" height="5.6" rx="1.6" fill="${bandCol}" stroke="#38bdf8" stroke-width="0.8"/>
        <rect x="${cx + rx - 1.6}" y="${bandY - 2.6}" width="3.2" height="5.6" rx="1.6" fill="${bandCol}" stroke="#38bdf8" stroke-width="0.8"/>
      `;
    }
    if (accessory === 'beret') {
      const cx = shape === 'cursor' ? 12.2 : 16.4;
      const y = shape === 'cursor' ? 6.8 : 6.0;
      return `
        <path d="M ${cx - 6.6} ${y + 0.8} C ${cx - 7.6} ${y - 3.6} ${cx + 3.2} ${y - 5.2} ${cx + 6.8} ${y - 0.6} C ${cx + 7.2} ${y + 1.0} ${cx - 4.2} ${y + 1.6} ${cx - 6.6} ${y + 0.8} Z" fill="#e11d48"/>
        <path d="M ${cx + 0.4} ${y - 3.8} L ${cx + 1.2} ${y - 5.1}" stroke="#9f1239" stroke-width="1.3" stroke-linecap="round"/>
      `;
    }
    if (accessory === 'flower') {
      const fx = shape === 'cursor' ? 17.8 : 23.0;
      const fy = shape === 'cursor' ? 8.0 : 7.2;
      return `
        <path d="M ${fx} ${fy - 3.2} C ${fx + 1.4} ${fy - 3.2} ${fx + 1.4} ${fy - 1.0} ${fx} ${fy - 0.6} C ${fx - 1.4} ${fy - 1.0} ${fx - 1.4} ${fy - 3.2} ${fx} ${fy - 3.2} Z" fill="#f472b6"/>
        <path d="M ${fx + 3.0} ${fy - 0.8} C ${fx + 3.4} ${fy + 0.6} ${fx + 1.4} ${fy + 1.2} ${fx + 0.6} ${fy} C ${fx + 1.0} ${fy - 1.4} ${fx + 2.6} ${fy - 2.0} ${fx + 3.0} ${fy - 0.8} Z" fill="#f472b6"/>
        <path d="M ${fx + 1.8} ${fy + 2.8} C ${fx + 0.6} ${fy + 3.4} ${fx - 0.4} ${fy + 1.8} ${fx + 0.2} ${fy + 0.6} C ${fx + 1.4} ${fy + 0.6} ${fx + 2.6} ${fy + 1.8} ${fx + 1.8} ${fy + 2.8} Z" fill="#f472b6"/>
        <path d="M ${fx - 1.8} ${fy + 2.8} C ${fx - 2.6} ${fy + 1.8} ${fx - 1.4} ${fy + 0.6} ${fx - 0.2} ${fy + 0.6} C ${fx + 0.4} ${fy + 1.8} ${fx - 0.6} ${fy + 3.4} ${fx - 1.8} ${fy + 2.8} Z" fill="#f472b6"/>
        <path d="M ${fx - 3.0} ${fy - 0.8} C ${fx - 2.6} ${fy - 2.0} ${fx - 1.0} ${fy - 1.4} ${fx - 0.6} ${fy} C ${fx - 1.4} ${fy + 1.2} ${fx - 3.4} ${fy + 0.6} ${fx - 3.0} ${fy - 0.8} Z" fill="#f472b6"/>
        <rect x="${fx - 1.1}" y="${fy - 1.1}" width="2.2" height="2.2" rx="1.1" fill="#fbbf24"/>
      `;
    }
    if (accessory === 'wizard') {
      const cx = shape === 'cursor' ? 11.4 : 16;
      const y = shape === 'cursor' ? 7.2 : 6.4;
      return `
        <path d="M ${cx - 7.6} ${y + 0.4} Q ${cx} ${y - 1.4} ${cx + 7.6} ${y + 0.4} Q ${cx} ${y + 1.6} ${cx - 7.6} ${y + 0.4} Z" fill="#312e81"/>
        <path d="M ${cx - 4.8} ${y} L ${cx + 1.4} ${y - 6.8} L ${cx + 4.8} ${y} Z" fill="#4338ca"/>
        <path d="M ${cx + 0.2} ${y - 3.4} L ${cx + 0.7} ${y - 2.3} L ${cx + 1.8} ${y - 2.0} L ${cx + 0.7} ${y - 1.7} L ${cx + 0.2} ${y - 0.6} L ${cx - 0.3} ${y - 1.7} L ${cx - 1.4} ${y - 2.0} L ${cx - 0.3} ${y - 2.3} Z" fill="#fbbf24"/>
      `;
    }
    return '';
  }

  function buildBodyMarkup(shape, color, gradId, sheenId) {
    const topCol = mixHex(color, '#ffffff', 0.16);
    const botCol = mixHex(color, '#000000', 0.14);
    const defs = `
      <defs>
        <linearGradient id="${gradId}" x1="15%" y1="10%" x2="85%" y2="92%">
          <stop offset="0%" stop-color="${topCol}"/>
          <stop offset="55%" stop-color="${color}"/>
          <stop offset="100%" stop-color="${botCol}"/>
        </linearGradient>
        <radialGradient id="${sheenId}" cx="32%" cy="24%" r="54%">
          <stop offset="0%" stop-color="#ffffff" stop-opacity="0.30"/>
          <stop offset="100%" stop-color="#ffffff" stop-opacity="0"/>
        </radialGradient>
      </defs>
    `;

    let shapePath = '';
    if (shape === 'orb') {
      shapePath = `
        <circle cx="16" cy="16" r="13.5" fill="${color}" opacity="0.14"/>
        <circle cx="16" cy="16" r="11.2" fill="url(#${gradId})"/>
        <circle cx="16" cy="16" r="11.2" fill="url(#${sheenId})"/>
      `;
    } else if (shape === 'clover') {
      const d = 'M 16 4.2 C 19.8 4.2 21.8 7.6 20.6 10.6 C 23.8 9.6 27.8 11.4 27.8 15.6 C 27.8 19.6 24.6 21.8 21.4 20.8 C 22.6 24.0 20.4 27.8 16 27.8 C 11.6 27.8 9.4 24.0 10.6 20.8 C 7.4 21.8 4.2 19.6 4.2 15.6 C 4.2 11.4 8.2 9.6 11.4 10.6 C 10.2 7.6 12.2 4.2 16 4.2 Z';
      shapePath = `
        <path d="${d}" fill="url(#${gradId})"/>
        <path d="${d}" fill="url(#${sheenId})"/>
      `;
    } else if (shape === 'bean') {
      const d = 'M 16.2 5.4 C 22.8 5.2 27.4 9.2 27.4 15.8 C 27.4 22.6 22.8 26.8 16.0 26.8 C 11.6 26.8 9.2 24.8 7.0 22.6 C 4.8 20.4 4.2 17.8 4.8 14.4 C 5.5 10.0 9.6 5.6 16.2 5.4 Z';
      shapePath = `
        <path d="${d}" fill="url(#${gradId})"/>
        <path d="${d}" fill="url(#${sheenId})"/>
      `;
    } else if (shape === 'squircle') {
      shapePath = `
        <rect x="4.4" y="4.4" width="23.2" height="23.2" rx="8.6" fill="url(#${gradId})"/>
        <rect x="4.4" y="4.4" width="23.2" height="23.2" rx="8.6" fill="url(#${sheenId})"/>
      `;
    } else if (shape === 'dome') {
      const d = 'M 5.4 18.6 C 5.4 10.4 10.0 5.4 16 5.4 C 22.0 5.4 26.6 10.4 26.6 18.6 C 26.6 23.4 24.2 26.2 19.8 26.4 L 12.2 26.4 C 7.8 26.2 5.4 23.4 5.4 18.6 Z';
      shapePath = `
        <path d="${d}" fill="url(#${gradId})"/>
        <path d="${d}" fill="url(#${sheenId})"/>
      `;
    } else {
      // Organic rounded Grok-Bot cursor silhouette (no harsh black border)
      const d = 'M 6.2 5.0 C 5.2 4.6 4.4 5.4 4.8 6.4 L 11.4 26.2 C 11.9 27.5 13.7 27.6 14.4 26.4 L 17.6 19.8 C 18.0 19.0 18.7 18.4 19.6 18.0 L 26.4 14.9 C 27.7 14.3 27.6 12.4 26.3 11.9 Z';
      shapePath = `
        <path d="${d}" fill="url(#${gradId})"/>
        <path d="${d}" fill="url(#${sheenId})"/>
      `;
    }

    return `${defs}${shapePath}`;
  }

  function buildCharacterSvg(character = {}, { size = 32, state = 'idle' } = {}) {
    const ch = normalizeCharacter(character, { isProOrMax: true });
    const gradId = `yg_${++svgGradSeq}`;
    const sheenId = `ys_${svgGradSeq}`;
    const eyeFill = hexLuminance(ch.color) >= 0.25 ? '#131211' : '#ffffff';
    const body = buildBodyMarkup(ch.shape, ch.color, gradId, sheenId);
    const workFxMarkup = renderWorkFxMarkup(ch.shape, ch.color, state);
    const eyesMarkup = renderEyesMarkup(ch.eyes, ch.shape, state, eyeFill);
    const isGazeAcc = ch.accessory === 'glasses' || ch.accessory === 'sunglasses';
    const gazeAccMarkup = isGazeAcc ? renderAccessoryMarkup(ch.accessory, ch.shape, ch.color) : '';
    const accMarkup = isGazeAcc ? '' : renderAccessoryMarkup(ch.accessory, ch.shape, ch.color);
    const gazeLayer = `<g data-yogi-gaze style="transform-origin: center; transition: transform 80ms ease-out;">${eyesMarkup}${gazeAccMarkup}</g>`;
    return `<svg width="${size}" height="${size}" viewBox="0 0 32 32" fill="none" aria-hidden="true">${body}${workFxMarkup}${gazeLayer}${accMarkup}</svg>`;
  }

  // Universal Living Pet & Sprite-Sheet Controller
  function mountAvatar(containerEl, {
    character = {},
    customPet = null,
    size = 32,
    state = 'idle',
    isProOrMax = false,
    interactive = true,
  } = {}) {
    if (!containerEl) {
      return { setState() {}, setGaze() {}, destroy() {} };
    }

    let timer = null;
    let blinkTimer = null;
    let blinkResetTimer = null;
    let bounceTimer = null;
    let gazeRaf = null;
    let currentState = state;
    let destroyed = false;

    let targetDx = 0;
    let targetDy = 0;
    let curDx = 0;
    let curDy = 0;
    let isBlinking = false;
    let gazeGroup = null;
    let eyesGroup = null;
    let livingWrap = null;
    let activeCharacter = normalizeCharacter(character, { isProOrMax });

    function stopSpriteTimer() {
      if (timer) {
        clearInterval(timer);
        timer = null;
      }
    }

    function stopBlinkTimers() {
      if (blinkTimer) {
        clearTimeout(blinkTimer);
        blinkTimer = null;
      }
      if (blinkResetTimer) {
        clearTimeout(blinkResetTimer);
        blinkResetTimer = null;
      }
    }

    function stopBounceTimer() {
      if (bounceTimer) {
        clearTimeout(bounceTimer);
        bounceTimer = null;
      }
    }

    function stopGazeRaf() {
      if (gazeRaf !== null && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(gazeRaf);
      }
      gazeRaf = null;
    }

    function applyEyeTransform() {
      const scaleY = isBlinking ? 0.1 : 1;
      const gazeTranslate = `translate3d(${curDx.toFixed(2)}px, ${curDy.toFixed(2)}px, 0)`;
      if (gazeGroup && gazeGroup.style) {
        gazeGroup.style.transform = gazeTranslate;
        if (eyesGroup && eyesGroup.style) {
          eyesGroup.style.transform = `scaleY(${scaleY})`;
        }
        return;
      }
      if (!eyesGroup || !eyesGroup.style) return;
      eyesGroup.style.transform = `${gazeTranslate} scaleY(${scaleY})`;
    }

    function stepGaze() {
      gazeRaf = null;
      if (destroyed) return;
      curDx += (targetDx - curDx) * 0.28;
      curDy += (targetDy - curDy) * 0.28;
      applyEyeTransform();
      if (Math.abs(targetDx - curDx) > 0.04 || Math.abs(targetDy - curDy) > 0.04) {
        if (typeof requestAnimationFrame === 'function') {
          gazeRaf = requestAnimationFrame(stepGaze);
        } else {
          curDx = targetDx;
          curDy = targetDy;
          applyEyeTransform();
        }
      }
    }

    function setGaze(nx = 0, ny = 0) {
      if (destroyed) return;
      const clamp = (v, min, max) => Math.max(min, Math.min(max, Number.isFinite(v) ? v : 0));
      targetDx = clamp(nx, -1, 1) * 2.4;
      targetDy = clamp(ny, -1, 1) * 2.0;
      if (!gazeGroup && !eyesGroup) return;
      if (typeof requestAnimationFrame === 'function') {
        if (gazeRaf === null) gazeRaf = requestAnimationFrame(stepGaze);
      } else {
        curDx = targetDx;
        curDy = targetDy;
        applyEyeTransform();
      }
    }

    function shouldSkipBlink() {
      return activeCharacter.eyes === 'happy' || activeCharacter.eyes === 'wink' || currentState === 'done';
    }

    function scheduleBlink() {
      stopBlinkTimers();
      if (destroyed || !interactive || !eyesGroup || shouldSkipBlink()) return;
      const delay = 2600 + Math.round(Math.random() * 2600);
      blinkTimer = setTimeout(() => {
        if (destroyed || !eyesGroup || shouldSkipBlink()) return;
        isBlinking = true;
        applyEyeTransform();
        blinkResetTimer = setTimeout(() => {
          if (destroyed) return;
          isBlinking = false;
          applyEyeTransform();
          scheduleBlink();
        }, 130);
        blinkResetTimer?.unref?.();
      }, delay);
      blinkTimer?.unref?.();
    }

    function handleMouseMove(e) {
      if (destroyed || !interactive || !containerEl.getBoundingClientRect) return;
      const rect = containerEl.getBoundingClientRect();
      if (!rect || (!rect.width && !rect.height)) return;
      const cx = rect.left + rect.width * 0.5;
      const cy = rect.top + rect.height * 0.5;
      const dx = e.clientX - cx;
      const dy = e.clientY - cy;
      const dist = Math.hypot(dx, dy);
      const scale = Math.min(1, dist / 180);
      const nx = dist > 0.5 ? (dx / dist) * scale : 0;
      const ny = dist > 0.5 ? (dy / dist) * scale : 0;
      setGaze(nx, ny);
    }

    function handlePointerEnter() {
      if (destroyed || !interactive || !livingWrap) return;
      livingWrap.dataset.hoverBounce = 'true';
      stopBounceTimer();
      bounceTimer = setTimeout(() => {
        if (livingWrap) delete livingWrap.dataset.hoverBounce;
      }, 420);
      bounceTimer?.unref?.();
    }

    const canListenWindow = interactive && typeof window !== 'undefined' && typeof window.addEventListener === 'function';
    if (canListenWindow) {
      window.addEventListener('mousemove', handleMouseMove, { passive: true });
    }
    const canListenContainer = interactive && typeof containerEl.addEventListener === 'function';
    if (canListenContainer) {
      containerEl.addEventListener('pointerenter', handlePointerEnter, { passive: true });
    }

    function render() {
      stopSpriteTimer();
      stopBlinkTimers();
      stopGazeRaf();
      isBlinking = false;
      gazeGroup = null;
      eyesGroup = null;
      containerEl.innerHTML = '';

      activeCharacter = normalizeCharacter(character, { isProOrMax });

      livingWrap = document.createElement('span');
      livingWrap.className = 'yogi-pet-living';
      livingWrap.dataset.petState = currentState || 'idle';
      livingWrap.style.cssText = 'display:inline-flex;align-items:center;justify-content:center;line-height:0;';

      if (activeCharacter.useCustomPet && customPet && customPet.dataUrl) {
        if (customPet.mode === 'spritesheet' && customPet.grid) {
          const { cols, rows, frameWidth, frameHeight } = customPet.grid;
          const petStateKey = mapYogiStateToPetState(currentState);
          const anim = customPet.states?.[petStateKey] || customPet.states?.idle || { row: 0, frames: cols, fps: 8 };
          const aspect = (frameWidth || 192) / (frameHeight || 208);
          const boxW = Math.round(size * Math.min(1.25, Math.max(0.8, aspect)));
          const boxH = size;

          const sprite = document.createElement('span');
          sprite.className = 'yogi-pet-sprite';
          sprite.style.cssText = [
            `display:inline-block`,
            `width:${boxW}px`,
            `height:${boxH}px`,
            `background-image:url("${customPet.dataUrl}")`,
            `background-repeat:no-repeat`,
            `background-size:${cols * 100}% ${rows * 100}%`,
            `image-rendering:auto`,
            `flex:none`,
          ].join(';');

          let frame = 0;
          const totalFrames = Math.max(1, Math.min(cols, anim.frames || cols));
          const rowIdx = Math.max(0, Math.min(rows - 1, anim.row || 0));
          const updatePos = () => {
            const posX = cols > 1 ? (frame / (cols - 1)) * 100 : 0;
            const posY = rows > 1 ? (rowIdx / (rows - 1)) * 100 : 0;
            sprite.style.backgroundPosition = `${posX}% ${posY}%`;
          };
          updatePos();
          livingWrap.appendChild(sprite);
          containerEl.appendChild(livingWrap);

          if (totalFrames > 1) {
            const intervalMs = Math.max(45, Math.round(1000 / Math.max(1, anim.fps || customPet.fps || 8)));
            timer = setInterval(() => {
              frame = (frame + 1) % totalFrames;
              updatePos();
            }, intervalMs);
            timer?.unref?.();
          }
          return;
        }

        // Standalone image pet
        const img = document.createElement('img');
        img.src = customPet.dataUrl;
        img.alt = customPet.name || 'Yogi Pet';
        img.width = size;
        img.height = size;
        img.style.cssText = `width:${size}px;height:${size}px;object-fit:contain;border-radius:8px;display:block;`;
        livingWrap.appendChild(img);
        containerEl.appendChild(livingWrap);
        return;
      }

      livingWrap.innerHTML = buildCharacterSvg(activeCharacter, { size, state: currentState });
      containerEl.appendChild(livingWrap);
      gazeGroup = livingWrap.querySelector?.('[data-yogi-gaze]') || null;
      eyesGroup = livingWrap.querySelector?.('[data-yogi-eyes]') || null;
      applyEyeTransform();
      scheduleBlink();
    }

    render();

    return {
      setState(nextState) {
        if (nextState === currentState) return;
        currentState = nextState;
        if (livingWrap) livingWrap.dataset.petState = currentState || 'idle';
        render();
      },
      setGaze,
      destroy() {
        destroyed = true;
        stopSpriteTimer();
        stopBlinkTimers();
        stopBounceTimer();
        stopGazeRaf();
        if (canListenWindow) {
          window.removeEventListener('mousemove', handleMouseMove, { passive: true });
        }
        if (canListenContainer) {
          containerEl.removeEventListener('pointerenter', handlePointerEnter, { passive: true });
        }
      },
    };
  }

  global.YogiPetRenderer = Object.freeze({
    DEFAULT_CHARACTER,
    FREE_COLORS,
    PRO_COLORS,
    FREE_ACCESSORIES,
    PRO_ACCESSORIES,
    VALID_SHAPES,
    normalizeCharacter,
    mapYogiStateToPetState,
    buildCharacterSvg,
    mountAvatar,
  });
})(globalThis);
