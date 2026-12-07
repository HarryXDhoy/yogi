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
  const DEFAULT_SHAPE_NAMES = Object.freeze({
    cursor: Object.freeze({ ko: '요기', en: 'Yogi' }),
    orb: Object.freeze({ ko: '여기', en: 'Yeogi' }),
    clover: Object.freeze({ ko: '거기', en: 'Geogi' }),
    bean: Object.freeze({ ko: '저기', en: 'Jeogi' }),
    squircle: Object.freeze({ ko: '조기', en: 'Jogi' }),
    dome: Object.freeze({ ko: '어디', en: 'Eodi' }),
  });
  const ALL_DEFAULT_SHAPE_NAME_SET = new Set(
    Object.values(DEFAULT_SHAPE_NAMES).flatMap((v) => [v.ko.toLowerCase(), v.en.toLowerCase()])
  );

  function getDefaultNameForShape(shape = 'cursor', locale = 'ko') {
    const key = normalizeShape(shape);
    const entry = DEFAULT_SHAPE_NAMES[key] || DEFAULT_SHAPE_NAMES.cursor;
    return locale === 'en' ? entry.en : entry.ko;
  }

  function isDefaultShapeName(name) {
    const clean = String(name || '').trim().toLowerCase();
    if (!clean) return true;
    return ALL_DEFAULT_SHAPE_NAME_SET.has(clean);
  }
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

  function renderEyesMarkup(eyes, shape, state, eyeFill, catchlightFill = '#ffffff') {
    const { cxL, cxR, cy } = getEyeAnchor(shape);
    let inner = '';

    if (state === 'done' || eyes === 'happy') {
      inner = `
        <path d="M ${cxL - 2} ${cy + 0.8} Q ${cxL} ${cy - 2.3} ${cxL + 2} ${cy + 0.8}" stroke="${eyeFill}" stroke-width="1.9" stroke-linecap="round" fill="none"/>
        <path d="M ${cxR - 2} ${cy + 0.8} Q ${cxR} ${cy - 2.3} ${cxR + 2} ${cy + 0.8}" stroke="${eyeFill}" stroke-width="1.9" stroke-linecap="round" fill="none"/>
      `;
    } else if (eyes === 'wink') {
      inner = `
        <ellipse cx="${cxL}" cy="${cy}" rx="1.2" ry="2.2" fill="${eyeFill}"/>
        <ellipse cx="${(cxL + 0.42).toFixed(2)}" cy="${(cy - 0.78).toFixed(2)}" rx="0.52" ry="0.52" fill="${catchlightFill}"/>
        <path d="M ${cxR - 2} ${cy + 0.3} Q ${cxR} ${cy - 1.8} ${cxR + 2} ${cy + 0.3}" stroke="${eyeFill}" stroke-width="1.9" stroke-linecap="round" fill="none"/>
      `;
    } else if (eyes === 'star') {
      inner = `
        <path d="M ${cxL} ${cy - 2.4} L ${cxL + 0.7} ${cy - 0.7} L ${cxL + 2.4} ${cy} L ${cxL + 0.7} ${cy + 0.7} L ${cxL} ${cy + 2.4} L ${cxL - 0.7} ${cy + 0.7} L ${cxL - 2.4} ${cy} L ${cxL - 0.7} ${cy - 0.7} Z" fill="${eyeFill}"/>
        <path d="M ${cxR} ${cy - 2.4} L ${cxR + 0.7} ${cy - 0.7} L ${cxR + 2.4} ${cy} L ${cxR + 0.7} ${cy + 0.7} L ${cxR} ${cy + 2.4} L ${cxR - 0.7} ${cy + 0.7} L ${cxR - 2.4} ${cy} L ${cxR - 0.7} ${cy - 0.7} Z" fill="${eyeFill}"/>
      `;
    } else if (eyes === 'dot') {
      inner = `
        <ellipse cx="${cxL}" cy="${cy}" rx="1.5" ry="1.5" fill="${eyeFill}"/>
        <ellipse cx="${(cxL + 0.4).toFixed(2)}" cy="${(cy - 0.45).toFixed(2)}" rx="0.45" ry="0.45" fill="${catchlightFill}"/>
        <ellipse cx="${cxR}" cy="${cy}" rx="1.5" ry="1.5" fill="${eyeFill}"/>
        <ellipse cx="${(cxR + 0.4).toFixed(2)}" cy="${(cy - 0.45).toFixed(2)}" rx="0.45" ry="0.45" fill="${catchlightFill}"/>
      `;
    } else {
      // Matte soft-clay signature eyes: deep matte-black vertical ovals with one crisp circular top-right catchlight
      inner = `
        <ellipse cx="${cxL}" cy="${cy}" rx="1.22" ry="2.24" fill="${eyeFill}"/>
        <ellipse cx="${(cxL + 0.44).toFixed(2)}" cy="${(cy - 0.78).toFixed(2)}" rx="0.54" ry="0.54" fill="${catchlightFill}"/>
        <ellipse cx="${cxR}" cy="${cy}" rx="1.22" ry="2.24" fill="${eyeFill}"/>
        <ellipse cx="${(cxR + 0.44).toFixed(2)}" cy="${(cy - 0.78).toFixed(2)}" rx="0.54" ry="0.54" fill="${catchlightFill}"/>
      `;
    }

    return `<g data-yogi-eyes style="transform-origin: center; transition: transform 70ms ease-out;">${inner}</g>`;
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

  function buildBodyMarkup(shape, color, gradId, sheenId, filterId) {
    // v2.10 Ceramic Matte Soft-Clay 3D shading (Option A+B): warm diffused top-left highlight,
    // velvety midtone, deep ambient-occlusion edge, subtle bottom rim bounce, and soft floor shadow.
    const isCharcoal = hexLuminance(color) < 0.06;
    const baseCol = isCharcoal ? '#303038' : color;
    const topCol = mixHex(baseCol, '#fff8f0', isCharcoal ? 0.22 : 0.19);
    const botCol = mixHex(baseCol, '#09080f', isCharcoal ? 0.42 : 0.25);
    const bounceCol = mixHex(baseCol, '#ffffff', 0.08);
    const defs = `
      <defs>
        <radialGradient id="${gradId}" cx="32%" cy="24%" r="74%" fx="28%" fy="20%">
          <stop offset="0%" stop-color="${topCol}"/>
          <stop offset="56%" stop-color="${baseCol}"/>
          <stop offset="92%" stop-color="${botCol}"/>
          <stop offset="100%" stop-color="${bounceCol}"/>
        </radialGradient>
        <radialGradient id="${sheenId}" cx="78%" cy="84%" r="48%">
          <stop offset="0%" stop-color="#ffffff" stop-opacity="0.14"/>
          <stop offset="100%" stop-color="#ffffff" stop-opacity="0"/>
        </radialGradient>
        <filter id="${filterId}" x="-18%" y="-18%" width="136%" height="136%">
          <feGaussianBlur in="SourceAlpha" stdDeviation="1.9" result="clayBlur"/>
          <feOffset dx="-0.8" dy="-1.6" in="clayBlur" result="clayOff"/>
          <feComposite in="SourceAlpha" in2="clayOff" operator="out" result="clayInnerMask"/>
          <feFlood flood-color="#09080f" flood-opacity="0.22" result="clayAoColor"/>
          <feComposite in="clayAoColor" in2="clayInnerMask" operator="in" result="clayInnerAo"/>
          <feMerge>
            <feMergeNode in="SourceGraphic"/>
            <feMergeNode in="clayInnerAo"/>
          </feMerge>
        </filter>
      </defs>
    `;

    const floorShadow = '<ellipse cx="16" cy="29.4" rx="8.6" ry="1.8" fill="#111113" opacity="0.14"/>';
    let shapePath = '';
    if (shape === 'orb') {
      shapePath = `
        <circle cx="16" cy="16" r="11.4" fill="url(#${gradId})"/>
        <circle cx="16" cy="16" r="11.4" fill="url(#${sheenId})"/>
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
      const d = 'M 6.2 5.0 C 5.2 4.6 4.4 5.4 4.8 6.4 L 11.4 26.2 C 11.9 27.5 13.7 27.6 14.4 26.4 L 17.6 19.8 C 18.0 19.0 18.7 18.4 19.6 18.0 L 26.4 14.9 C 27.7 14.3 27.6 12.4 26.3 11.9 Z';
      shapePath = `
        <path d="${d}" fill="url(#${gradId})"/>
        <path d="${d}" fill="url(#${sheenId})"/>
      `;
    }

    return `${defs}${floorShadow}<g data-yogi-clay="matte" filter="url(#${filterId})">${shapePath}</g>`;
  }

  function buildCharacterSvg(character = {}, { size = 32, state = 'idle' } = {}) {
    const ch = normalizeCharacter(character, { isProOrMax: true });
    const gradId = `yg_${++svgGradSeq}`;
    const sheenId = `ys_${svgGradSeq}`;
    const filterId = `yf_${svgGradSeq}`;
    const isVeryDark = hexLuminance(ch.color) < 0.08;
    const eyeFill = isVeryDark ? '#ffffff' : '#131211';
    const catchlightFill = isVeryDark ? '#131211' : '#ffffff';
    const body = buildBodyMarkup(ch.shape, ch.color, gradId, sheenId, filterId);
    const eyesMarkup = renderEyesMarkup(ch.eyes, ch.shape, state, eyeFill, catchlightFill);
    const isGazeAcc = ch.accessory === 'glasses' || ch.accessory === 'sunglasses';
    const gazeAccMarkup = isGazeAcc ? renderAccessoryMarkup(ch.accessory, ch.shape, ch.color) : '';
    const accMarkup = isGazeAcc ? '' : renderAccessoryMarkup(ch.accessory, ch.shape, ch.color);
    const gazeLayer = `<g data-yogi-gaze style="transform-origin: center; transition: transform 80ms ease-out;">${eyesMarkup}${gazeAccMarkup}</g>`;
    return `<svg width="${size}" height="${size}" viewBox="0 0 32 32" fill="none" aria-hidden="true">${body}${gazeLayer}${accMarkup}</svg>`;
  }

  // ==================== Zero-Flicker Custom Pet Bitmap Cache & Legacy Auto-Repair ====================
  const MAX_BITMAP_CACHE = 24;
  const DEFAULT_ALPHA_THRESHOLD = 8;
  const bitmapCache = new Map(); // `${petId}:${dataUrl.length}` -> { promise, bitmap, width, height, repairedStates }

  const DEFAULT_SPRITE_STATES = Object.freeze({
    idle: Object.freeze({ row: 0, frames: 6, fps: 6, durations: Object.freeze([280, 110, 110, 140, 140, 320]) }),
    running: Object.freeze({ row: 7, frames: 6, fps: 8, durations: Object.freeze([120, 120, 120, 120, 120, 220]) }),
    waiting: Object.freeze({ row: 6, frames: 6, fps: 6, durations: Object.freeze([150, 150, 150, 150, 150, 260]) }),
    failed: Object.freeze({ row: 5, frames: 8, fps: 7, durations: Object.freeze([140, 140, 140, 140, 140, 140, 140, 240]) }),
    review: Object.freeze({ row: 8, frames: 6, fps: 6, durations: Object.freeze([150, 150, 150, 150, 150, 280]) }),
  });

  function prefersReducedMotion() {
    try {
      return Boolean(global.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);
    } catch {
      return false;
    }
  }

  function getPetBitmapCacheKey(customPet) {
    if (!customPet || !customPet.dataUrl) return '';
    return `${customPet.id || 'pet'}:${String(customPet.dataUrl).length}`;
  }

  function clearBitmapCache() {
    for (const entry of bitmapCache.values()) {
      try {
        entry?.bitmap?.close?.();
      } catch {}
    }
    bitmapCache.clear();
  }

  function getBitmapCacheSize() {
    return bitmapCache.size;
  }

  function dataUrlToBlob(dataUrl) {
    if (typeof global.Blob !== 'function' || typeof global.atob !== 'function') return null;
    const str = String(dataUrl || '');
    const commaIdx = str.indexOf(',');
    if (commaIdx === -1) return null;
    const header = str.slice(0, commaIdx);
    const body = str.slice(commaIdx + 1);
    const mimeMatch = /^data:([^;,]+)/i.exec(header);
    const mime = mimeMatch ? mimeMatch[1] : 'application/octet-stream';
    if (/;base64/i.test(header)) {
      const bin = global.atob(body);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
      return new global.Blob([bytes], { type: mime });
    }
    return new global.Blob([decodeURIComponent(body)], { type: mime });
  }

  function isRenderablePetUrl(dataUrl) {
    const str = String(dataUrl || '').trim();
    return /^data:image\//i.test(str) || /^blob:/i.test(str) || /^https?:\/\//i.test(str);
  }

  async function decodeDataUrlToSource(dataUrl) {
    if (!dataUrl || !isRenderablePetUrl(dataUrl)) return null;
    const str = String(dataUrl);
    const isSvg = /^data:image\/svg\+xml\b/i.test(str);

    if (!isSvg && typeof global.createImageBitmap === 'function' && typeof global.Blob === 'function') {
      try {
        const blob = dataUrlToBlob(str);
        if (blob) {
          const bmp = await global.createImageBitmap(blob);
          if (bmp && (bmp.width > 0 || bmp.height > 0)) {
            return bmp;
          }
        }
      } catch {}
    }

    if (typeof global.Image === 'function') {
      try {
        const img = await new Promise((resolve, reject) => {
          const el = new global.Image();
          el.decoding = 'async';
          el.onload = () => resolve(el);
          el.onerror = (err) => reject(err);
          el.src = str;
        });
        if (typeof img?.decode === 'function') {
          try { await img.decode(); } catch {}
        }
        if (img && ((img.naturalWidth || img.width || 0) > 0) && ((img.naturalHeight || img.height || 0) > 0)) {
          return img;
        }
      } catch {}
    }

    // Final attempt with createImageBitmap if Image failed or unavailable
    if (typeof global.createImageBitmap === 'function' && typeof global.Blob === 'function') {
      try {
        const blob = dataUrlToBlob(str);
        if (blob) {
          const bmp = await global.createImageBitmap(blob);
          if (bmp && (bmp.width > 0 || bmp.height > 0)) return bmp;
        }
      } catch {}
    }
    return null;
  }

  function isLegacyUntrimmedV25Sheet(customPet) {
    if (!customPet || customPet.statesTrimmed) return false;
    const g = customPet.grid;
    const s = customPet.states;
    if (!g || !s) return false;
    return g.cols === 8
      && g.rows === 11
      && s.idle?.row === 0 && s.idle?.frames === 8 && !Array.isArray(s.idle?.durations)
      && s.running?.row === 1 && s.running?.frames === 8
      && s.waiting?.row === 2 && s.waiting?.frames === 8
      && s.failed?.row === 3 && s.failed?.frames === 8
      && s.review?.row === 4 && s.review?.frames === 8;
  }

  function scanTrailingTransparentCols(rgbaData, width, height, cols, maxFrames, alphaThreshold = DEFAULT_ALPHA_THRESHOLD) {
    if (!rgbaData || !width || !height || !cols) return Math.max(1, Number(maxFrames) || 1);
    const limit = Math.max(1, Math.min(cols, Number(maxFrames) || cols));
    const cellW = width / cols;
    for (let col = limit - 1; col >= 0; col -= 1) {
      const x0 = Math.max(0, Math.floor(col * cellW));
      const x1 = Math.min(width, Math.ceil((col + 1) * cellW));
      for (let y = 0; y < height; y += 1) {
        const rowOff = y * width;
        for (let x = x0; x < x1; x += 1) {
          if (rgbaData[(rowOff + x) * 4 + 3] > alphaThreshold) {
            return col + 1;
          }
        }
      }
    }
    return 1;
  }

  function trimStatesOnSource(states, grid, source) {
    if (!states || !grid || !source) return states;
    if (typeof global.YogiPetLoader?.trimStatesFromBitmap === 'function') {
      const loaderTrimmed = global.YogiPetLoader.trimStatesFromBitmap(states, grid, source);
      if (loaderTrimmed) return loaderTrimmed;
    }

    const srcW = source.naturalWidth || source.width || 0;
    const srcH = source.naturalHeight || source.height || 0;
    const cols = Math.max(1, Number(grid.cols) || 8);
    const rows = Math.max(1, Number(grid.rows) || 11);
    if (!srcW || !srcH) return states;

    const cellH = srcH / rows;
    const stripH = Math.max(1, Math.ceil(cellH));
    let ctx = null;
    if (typeof global.OffscreenCanvas === 'function') {
      try {
        const oc = new global.OffscreenCanvas(srcW, stripH);
        ctx = oc.getContext?.('2d', { willReadFrequently: true }) || oc.getContext?.('2d');
      } catch {}
    }
    if (!ctx && typeof global.document?.createElement === 'function') {
      try {
        const c = global.document.createElement('canvas');
        c.width = srcW;
        c.height = stripH;
        ctx = c.getContext?.('2d', { willReadFrequently: true }) || c.getContext?.('2d');
      } catch {}
    }
    if (!ctx || typeof ctx.getImageData !== 'function') return states;

    const rowCache = new Map();
    const out = {};
    for (const [key, st] of Object.entries(states)) {
      if (!st || typeof st !== 'object') {
        out[key] = st;
        continue;
      }
      const rowIdx = Math.max(0, Math.min(rows - 1, Number(st.row) || 0));
      const origFrames = Math.max(1, Math.min(cols, Number(st.frames) || cols));
      const rowKey = `${rowIdx}:${origFrames}`;
      let trimmedFrames = rowCache.get(rowKey);
      if (trimmedFrames === undefined) {
        try {
          ctx.clearRect(0, 0, srcW, stripH);
          ctx.drawImage(source, 0, rowIdx * cellH, srcW, cellH, 0, 0, srcW, stripH);
          const imgData = ctx.getImageData(0, 0, srcW, stripH);
          trimmedFrames = scanTrailingTransparentCols(imgData.data, srcW, stripH, cols, origFrames);
        } catch {
          trimmedFrames = origFrames;
        }
        rowCache.set(rowKey, trimmedFrames);
      }
      const next = { ...st, frames: trimmedFrames };
      if (Array.isArray(st.durations)) {
        next.durations = st.durations.slice(0, trimmedFrames);
      }
      out[key] = next;
    }
    return out;
  }

  function repairLegacySpriteStates(customPet, decodedSource) {
    if (!customPet || customPet.mode !== 'spritesheet' || !customPet.grid) {
      return customPet?.states || null;
    }
    let baseStates = customPet.states;
    if (!baseStates || isLegacyUntrimmedV25Sheet(customPet)) {
      const upgraded = {};
      for (const [k, def] of Object.entries(DEFAULT_SPRITE_STATES)) {
        upgraded[k] = {
          row: Math.min((customPet.grid.rows || 11) - 1, def.row),
          frames: Math.min(customPet.grid.cols || 8, def.frames),
          fps: def.fps,
          durations: [...def.durations],
        };
      }
      baseStates = upgraded;
    }
    if (!customPet.statesTrimmed && decodedSource) {
      return trimStatesOnSource(baseStates, customPet.grid, decodedSource);
    }
    return baseStates;
  }

  function resolveSpriteAnim(states, petStateKey, cols, rows, fallbackFps) {
    const def = DEFAULT_SPRITE_STATES[petStateKey] || DEFAULT_SPRITE_STATES.idle;
    const raw = states?.[petStateKey] || states?.idle || def;
    const frames = Math.max(1, Math.min(cols, Number(raw?.frames) || def.frames || cols));
    const row = Math.max(0, Math.min(rows - 1, Number.isInteger(raw?.row) ? raw.row : def.row));
    const fps = Number(raw?.fps) > 0 ? Number(raw.fps) : (Number(fallbackFps) > 0 ? Number(fallbackFps) : (def.fps || 8));
    const durations = Array.isArray(raw?.durations) && raw.durations.length > 0 ? raw.durations : null;
    return { row, frames, fps, durations };
  }

  function getOrDecodePetBitmap(customPet) {
    const key = getPetBitmapCacheKey(customPet);
    if (!key) return Promise.resolve(null);

    const existing = bitmapCache.get(key);
    if (existing) {
      return existing.promise;
    }

    if (bitmapCache.size >= MAX_BITMAP_CACHE) {
      const oldestKey = bitmapCache.keys().next().value;
      const oldest = bitmapCache.get(oldestKey);
      bitmapCache.delete(oldestKey);
      try {
        oldest?.bitmap?.close?.();
      } catch {}
    }

    const entry = {
      bitmap: null,
      width: 0,
      height: 0,
      repairedStates: null,
      promise: null,
    };

    entry.promise = decodeDataUrlToSource(customPet.dataUrl).then((source) => {
      if (!source) {
        bitmapCache.delete(key);
        return null;
      }
      entry.bitmap = source;
      entry.width = source.naturalWidth || source.width || 0;
      entry.height = source.naturalHeight || source.height || 0;
      if (customPet.mode === 'spritesheet' && customPet.grid) {
        entry.repairedStates = repairLegacySpriteStates(customPet, source);
      }
      return entry;
    }).catch(() => {
      bitmapCache.delete(key);
      return null;
    });

    bitmapCache.set(key, entry);
    return entry.promise;
  }

  function isGifCustomPet(customPet) {
    if (!customPet) return false;
    if (String(customPet.mime || '').toLowerCase() === 'image/gif') return true;
    return /^data:image\/gif\b/i.test(String(customPet.dataUrl || ''));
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
    const swAuthorizedCustomPet = Boolean(
      customPet
      && typeof customPet.dataUrl === 'string'
      && customPet.dataUrl.length > 0
      && character?.useCustomPet
    );
    const effectivePaid = Boolean(isProOrMax || swAuthorizedCustomPet);
    let activeCharacter = normalizeCharacter(character, { isProOrMax: effectivePaid });

    // In-place state for mounted custom pets (prevents DOM/canvas teardown on setState)
    let mountedMode = 'svg'; // 'svg' | 'spritesheet' | 'image'
    let spriteCanvas = null;
    let spriteSource = null;
    let spriteStates = null;
    let spriteGrid = null;
    let spriteStateKey = mapYogiStateToPetState(currentState);
    let spriteFrame = 0;

    function stopSpriteTimer() {
      if (timer !== null) {
        clearTimeout(timer);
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

    function drawCurrentSpriteFrame() {
      if (destroyed || !spriteCanvas || !spriteGrid) return;
      const cols = Math.max(1, Number(spriteGrid.cols) || 8);
      const rows = Math.max(1, Number(spriteGrid.rows) || 11);
      const anim = resolveSpriteAnim(spriteStates, spriteStateKey, cols, rows, customPet?.fps);
      const totalFrames = anim.frames;
      const col = spriteFrame % totalFrames;
      const row = anim.row;

      if (spriteCanvas.dataset) {
        spriteCanvas.dataset.petState = spriteStateKey;
        spriteCanvas.dataset.row = String(row);
        spriteCanvas.dataset.frame = String(col);
        spriteCanvas.dataset.totalFrames = String(totalFrames);
      }

      if (!spriteSource) return;
      const ctx = spriteCanvas.getContext?.('2d');
      if (!ctx || typeof ctx.drawImage !== 'function') return;

      const srcW = spriteSource.naturalWidth || spriteSource.width || (cols * (spriteGrid.frameWidth || 192));
      const srcH = spriteSource.naturalHeight || spriteSource.height || (rows * (spriteGrid.frameHeight || 208));
      const fw = srcW / cols;
      const fh = srcH / rows;

      ctx.clearRect(0, 0, spriteCanvas.width, spriteCanvas.height);
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(
        spriteSource,
        col * fw,
        row * fh,
        fw,
        fh,
        0,
        0,
        spriteCanvas.width,
        spriteCanvas.height,
      );
    }

    function scheduleNextSpriteFrame() {
      stopSpriteTimer();
      if (destroyed || mountedMode !== 'spritesheet' || !spriteGrid) return;
      if (prefersReducedMotion()) {
        spriteFrame = 0;
        drawCurrentSpriteFrame();
        return;
      }

      const cols = Math.max(1, Number(spriteGrid.cols) || 8);
      const rows = Math.max(1, Number(spriteGrid.rows) || 11);
      const anim = resolveSpriteAnim(spriteStates, spriteStateKey, cols, rows, customPet?.fps);
      if (anim.frames <= 1) return;

      const durs = anim.durations;
      const rawDelay = durs && Number(durs[spriteFrame % durs.length]) > 0
        ? Number(durs[spriteFrame % durs.length])
        : Math.round(1000 / Math.max(1, anim.fps || 8));
      const delayMs = Math.max(40, Math.min(5000, Math.round(rawDelay)));

      timer = setTimeout(() => {
        timer = null;
        if (destroyed || mountedMode !== 'spritesheet') return;
        const latestAnim = resolveSpriteAnim(spriteStates, spriteStateKey, cols, rows, customPet?.fps);
        spriteFrame = (spriteFrame + 1) % Math.max(1, latestAnim.frames);
        drawCurrentSpriteFrame();
        scheduleNextSpriteFrame();
      }, delayMs);
      timer?.unref?.();
    }

    function mountSvgFallback(targetWrap) {
      if (destroyed || !targetWrap) return;
      stopSpriteTimer();
      mountedMode = 'svg';
      spriteCanvas = null;
      spriteSource = null;
      targetWrap.innerHTML = buildCharacterSvg(activeCharacter, { size, state: currentState });
      gazeGroup = targetWrap.querySelector?.('[data-yogi-gaze]') || null;
      eyesGroup = targetWrap.querySelector?.('[data-yogi-eyes]') || null;
      applyEyeTransform();
      scheduleBlink();
    }

    function mountImgElementFallback(targetWrap, boxSize, onErrorFallback) {
      if (destroyed || !targetWrap) return null;
      if (!isRenderablePetUrl(customPet?.dataUrl)) {
        onErrorFallback?.();
        return null;
      }
      targetWrap.innerHTML = '';
      const img = document.createElement('img');
      img.className = 'yogi-pet-image-fallback';
      img.src = customPet.dataUrl;
      img.alt = customPet.name || 'Yogi Pet';
      img.width = boxSize;
      img.height = boxSize;
      img.style.cssText = `width:${boxSize}px;height:${boxSize}px;object-fit:contain;border-radius:8px;display:block;`;
      if (img.dataset) {
        img.dataset.petId = customPet?.id || '';
        img.dataset.petMode = 'image';
      }
      img.addEventListener?.('error', () => {
        if (destroyed) return;
        onErrorFallback?.();
      }, { once: true });
      targetWrap.appendChild(img);
      return img;
    }

    function mountStaticImageCanvas(targetWrap, boxSize, { allowImgFallback = true } = {}) {
      const dpr = Math.max(1, Math.min(3, Number(global.devicePixelRatio) || 1));
      const canvas = document.createElement('canvas');
      canvas.className = 'yogi-pet-image-canvas';
      canvas.width = Math.max(1, Math.round(boxSize * dpr));
      canvas.height = Math.max(1, Math.round(boxSize * dpr));
      canvas.style.cssText = `display:block;width:${boxSize}px;height:${boxSize}px;border-radius:8px;flex:none;`;
      if (canvas.dataset) {
        canvas.dataset.petId = customPet?.id || '';
        canvas.dataset.petMode = 'image';
      }
      targetWrap.appendChild(canvas);

      const handleDecodeFailure = () => {
        if (destroyed || !targetWrap) return;
        if (allowImgFallback && isRenderablePetUrl(customPet?.dataUrl)) {
          mountImgElementFallback(targetWrap, boxSize, () => mountSvgFallback(targetWrap));
        } else {
          mountSvgFallback(targetWrap);
        }
      };

      getOrDecodePetBitmap(customPet).then((entry) => {
        if (destroyed) return;
        if (!entry?.bitmap) {
          handleDecodeFailure();
          return;
        }
        const ctx = canvas.getContext?.('2d');
        if (!ctx || typeof ctx.drawImage !== 'function') {
          handleDecodeFailure();
          return;
        }
        try {
          const sw = entry.width || entry.bitmap.naturalWidth || entry.bitmap.width || boxSize;
          const sh = entry.height || entry.bitmap.naturalHeight || entry.bitmap.height || boxSize;
          const scale = Math.min(canvas.width / sw, canvas.height / sh);
          const dw = sw * scale;
          const dh = sh * scale;
          const dx = (canvas.width - dw) / 2;
          const dy = (canvas.height - dh) / 2;
          ctx.clearRect(0, 0, canvas.width, canvas.height);
          ctx.imageSmoothingEnabled = true;
          ctx.drawImage(entry.bitmap, 0, 0, sw, sh, dx, dy, dw, dh);
          if (canvas.dataset) canvas.dataset.decoded = 'true';
        } catch {
          handleDecodeFailure();
        }
      }).catch(handleDecodeFailure);
      return canvas;
    }

    function render() {
      stopSpriteTimer();
      stopBlinkTimers();
      stopGazeRaf();
      isBlinking = false;
      gazeGroup = null;
      eyesGroup = null;
      spriteCanvas = null;
      spriteSource = null;
      spriteStates = null;
      spriteGrid = null;
      mountedMode = 'svg';
      containerEl.innerHTML = '';

      activeCharacter = normalizeCharacter(character, { isProOrMax: effectivePaid });

      livingWrap = document.createElement('span');
      livingWrap.className = 'yogi-pet-living';
      livingWrap.dataset.petState = currentState || 'idle';
      livingWrap.style.cssText = 'display:inline-flex;align-items:center;justify-content:center;line-height:0;';

      if (activeCharacter.useCustomPet && customPet && customPet.dataUrl) {
        if (customPet.mode === 'spritesheet' && customPet.grid) {
          mountedMode = 'spritesheet';
          spriteGrid = customPet.grid;
          spriteStates = repairLegacySpriteStates(customPet, null);
          spriteStateKey = mapYogiStateToPetState(currentState);
          spriteFrame = 0;

          const { frameWidth, frameHeight } = customPet.grid;
          const aspect = (frameWidth || 192) / (frameHeight || 208);
          const boxW = Math.round(size * Math.min(1.25, Math.max(0.8, aspect)));
          const boxH = size;
          const dpr = Math.max(1, Math.min(3, Number(global.devicePixelRatio) || 1));

          const canvas = document.createElement('canvas');
          canvas.className = 'yogi-pet-sprite-canvas';
          canvas.width = Math.max(1, Math.round(boxW * dpr));
          canvas.height = Math.max(1, Math.round(boxH * dpr));
          canvas.style.cssText = `display:block;width:${boxW}px;height:${boxH}px;flex:none;`;
          if (canvas.dataset) {
            canvas.dataset.petId = customPet.id || '';
            canvas.dataset.petMode = 'spritesheet';
          }
          spriteCanvas = canvas;

          livingWrap.appendChild(canvas);
          containerEl.appendChild(livingWrap);

          drawCurrentSpriteFrame();
          getOrDecodePetBitmap(customPet).then((entry) => {
            if (destroyed || mountedMode !== 'spritesheet' || spriteCanvas !== canvas) return;
            if (!entry?.bitmap) {
              mountImgElementFallback(livingWrap, size, () => mountSvgFallback(livingWrap));
              return;
            }
            spriteSource = entry.bitmap;
            if (entry.repairedStates) {
              spriteStates = entry.repairedStates;
            }
            spriteFrame = 0;
            drawCurrentSpriteFrame();
            scheduleNextSpriteFrame();
          }).catch(() => {
            if (destroyed || mountedMode !== 'spritesheet' || spriteCanvas !== canvas) return;
            mountImgElementFallback(livingWrap, size, () => mountSvgFallback(livingWrap));
          });
          return;
        }

        // Standalone image pet: animated GIF keeps <img> (with canvas -> SVG fallback);
        // static images (PNG/JPG/WebP/SVG/BMP/AVIF/ICO) render via ImageBitmap -> <canvas> -> <img> -> SVG fallback.
        mountedMode = 'image';
        if (isGifCustomPet(customPet)) {
          const img = document.createElement('img');
          img.src = customPet.dataUrl;
          img.alt = customPet.name || 'Yogi Pet';
          img.width = size;
          img.height = size;
          img.style.cssText = `width:${size}px;height:${size}px;object-fit:contain;border-radius:8px;display:block;`;
          img.addEventListener?.('error', () => {
            if (destroyed || !livingWrap) return;
            livingWrap.innerHTML = '';
            mountStaticImageCanvas(livingWrap, size, { allowImgFallback: false });
          }, { once: true });
          livingWrap.appendChild(img);
          containerEl.appendChild(livingWrap);
          return;
        }

        mountStaticImageCanvas(livingWrap, size, { allowImgFallback: true });
        containerEl.appendChild(livingWrap);
        return;
      }

      containerEl.appendChild(livingWrap);
      mountSvgFallback(livingWrap);
    }

    render();

    return {
      setState(nextState) {
        if (nextState === currentState) return;
        currentState = nextState;
        if (livingWrap) livingWrap.dataset.petState = currentState || 'idle';
        if (mountedMode === 'spritesheet') {
          spriteStateKey = mapYogiStateToPetState(currentState);
          spriteFrame = 0;
          stopSpriteTimer();
          drawCurrentSpriteFrame();
          if (spriteSource) {
            scheduleNextSpriteFrame();
          }
          return;
        }
        if (mountedMode === 'image') {
          return;
        }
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
    DEFAULT_SHAPE_NAMES,
    DEFAULT_SPRITE_STATES,
    FREE_COLORS,
    PRO_COLORS,
    FREE_ACCESSORIES,
    PRO_ACCESSORIES,
    VALID_SHAPES,
    getDefaultNameForShape,
    isDefaultShapeName,
    normalizeCharacter,
    mapYogiStateToPetState,
    buildCharacterSvg,
    repairLegacySpriteStates,
    clearBitmapCache,
    getBitmapCacheSize,
    mountAvatar,
  });
})(globalThis);
