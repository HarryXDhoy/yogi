// Pickle Soft-3D 8-Voice Distinct Color & Sculpted Geometric Shape Picker Modal (v2.9.0).
(function initYogiVoicePicker(global) {
  const VOICE_CATALOG = Object.freeze([
    Object.freeze({
      key: 'gentle',
      openaiVoice: 'marin',
      nameKo: '마린',
      nameEn: 'Marin',
      captionKo: '차분하고 또렷한',
      captionEn: 'Clear & gentle',
      shape: 'sphere',
      palette: Object.freeze({
        primary: '#3B82F6',
        secondary: '#93C5FD',
        deep: '#1D4ED8',
        glow: 'rgba(59, 130, 246, 0.38)',
      }),
    }),
    Object.freeze({
      key: 'calm',
      openaiVoice: 'cedar',
      nameKo: '시더',
      nameEn: 'Cedar',
      captionKo: '안정적이고 차분한',
      captionEn: 'Calm & steady',
      shape: 'crystal',
      palette: Object.freeze({
        primary: '#10B981',
        secondary: '#6EE7B7',
        deep: '#047857',
        glow: 'rgba(16, 185, 129, 0.38)',
      }),
    }),
    Object.freeze({
      key: 'bright',
      openaiVoice: 'coral',
      nameKo: '코랄',
      nameEn: 'Coral',
      captionKo: '밝고 활기찬',
      captionEn: 'Bright & upbeat',
      shape: 'bloom',
      palette: Object.freeze({
        primary: '#FF6B5B',
        secondary: '#FDBA74',
        deep: '#DC2626',
        glow: 'rgba(255, 107, 91, 0.38)',
      }),
    }),
    Object.freeze({
      key: 'warm',
      openaiVoice: 'ash',
      nameKo: '애쉬',
      nameEn: 'Ash',
      captionKo: '따뜻하고 친근한',
      captionEn: 'Warm & conversational',
      shape: 'torus',
      palette: Object.freeze({
        primary: '#F59E0B',
        secondary: '#FDE68A',
        deep: '#B45309',
        glow: 'rgba(245, 158, 11, 0.38)',
      }),
    }),
    Object.freeze({
      key: 'sage',
      openaiVoice: 'sage',
      nameKo: '세이지',
      nameEn: 'Sage',
      captionKo: '명료하고 지적인',
      captionEn: 'Crisp & thoughtful',
      shape: 'orbit',
      palette: Object.freeze({
        primary: '#14B8A6',
        secondary: '#99F6E4',
        deep: '#0F766E',
        glow: 'rgba(20, 184, 166, 0.38)',
      }),
    }),
    Object.freeze({
      key: 'verse',
      openaiVoice: 'verse',
      nameKo: '버스',
      nameEn: 'Verse',
      captionKo: '자연스럽고 부드러운',
      captionEn: 'Natural & expressive',
      shape: 'wave',
      palette: Object.freeze({
        primary: '#8B5CF6',
        secondary: '#DDD6FE',
        deep: '#5B21B6',
        glow: 'rgba(139, 92, 246, 0.38)',
      }),
    }),
    Object.freeze({
      key: 'shimmer',
      openaiVoice: 'shimmer',
      nameKo: '시머',
      nameEn: 'Shimmer',
      captionKo: '산뜻하고 경쾌한',
      captionEn: 'Light & lively',
      shape: 'star',
      palette: Object.freeze({
        primary: '#06B6D4',
        secondary: '#A5F3FC',
        deep: '#0E7490',
        glow: 'rgba(6, 182, 212, 0.38)',
      }),
    }),
    Object.freeze({
      key: 'alloy',
      openaiVoice: 'alloy',
      nameKo: '알로이',
      nameEn: 'Alloy',
      captionKo: '균형 잡힌 기본',
      captionEn: 'Balanced & neutral',
      shape: 'cube',
      palette: Object.freeze({
        primary: '#EC4899',
        secondary: '#FBCFE8',
        deep: '#BE185D',
        glow: 'rgba(236, 72, 153, 0.38)',
      }),
    }),
  ]);

  const previewAudioCache = new Map(); // `${voice}:${locale}` -> { dataUrl, mimeType }
  const HEX_RE = /^#[0-9a-f]{6}$/i;

  let activeModalEl = null;
  let activeCleanup = null;

  function resolveLocale(explicitLocale) {
    if (explicitLocale === 'en' || explicitLocale === 'ko') return explicitLocale;
    const lang = global.document?.documentElement?.lang
      || global.chrome?.i18n?.getUILanguage?.()
      || global.navigator?.language
      || 'en';
    return /^ko\b/i.test(lang) ? 'ko' : 'en';
  }

  function hexToRgb(hex) {
    const clean = typeof hex === 'string' && HEX_RE.test(hex.trim()) ? hex.trim() : '#3B82F6';
    return {
      r: parseInt(clean.slice(1, 3), 16),
      g: parseInt(clean.slice(3, 5), 16),
      b: parseInt(clean.slice(5, 7), 16),
    };
  }

  function rgbaStr(rgb, a) {
    return `rgba(${Math.round(rgb.r)}, ${Math.round(rgb.g)}, ${Math.round(rgb.b)}, ${a.toFixed(3)})`;
  }

  function makeRadial(ctx, x0, y0, r0, x1, y1, r1, stops, fallbackColor) {
    if (typeof ctx.createRadialGradient !== 'function') return fallbackColor;
    const g = ctx.createRadialGradient(x0, y0, r0, x1, y1, r1);
    for (const [offset, col] of stops) g.addColorStop(offset, col);
    return g;
  }

  function makeLinear(ctx, x0, y0, x1, y1, stops, fallbackColor) {
    if (typeof ctx.createLinearGradient !== 'function') return fallbackColor;
    const g = ctx.createLinearGradient(x0, y0, x1, y1);
    for (const [offset, col] of stops) g.addColorStop(offset, col);
    return g;
  }

  function fillOval(ctx, x, y, rx, ry, rot, fillStyle) {
    ctx.save();
    ctx.translate(x, y);
    if (rot) ctx.rotate(rot);
    ctx.scale(rx, ry);
    ctx.beginPath();
    ctx.arc(0, 0, 1, 0, Math.PI * 2);
    ctx.closePath();
    ctx.fillStyle = fillStyle;
    ctx.fill();
    ctx.restore();
  }

  function traceRoundedPolygon(ctx, pts, radius = 10) {
    const n = pts.length;
    if (n < 3) return;
    ctx.beginPath();
    for (let i = 0; i < n; i += 1) {
      const prev = pts[(i - 1 + n) % n];
      const curr = pts[i];
      const next = pts[(i + 1) % n];
      const v1x = prev[0] - curr[0];
      const v1y = prev[1] - curr[1];
      const v2x = next[0] - curr[0];
      const v2y = next[1] - curr[1];
      const len1 = Math.hypot(v1x, v1y) || 1;
      const len2 = Math.hypot(v2x, v2y) || 1;
      const r = Math.min(radius, len1 * 0.28, len2 * 0.28);
      const p1x = curr[0] + (v1x / len1) * r;
      const p1y = curr[1] + (v1y / len1) * r;
      const p2x = curr[0] + (v2x / len2) * r;
      const p2y = curr[1] + (v2y / len2) * r;
      if (i === 0) ctx.moveTo(p1x, p1y);
      else ctx.lineTo(p1x, p1y);
      ctx.quadraticCurveTo(curr[0], curr[1], p2x, p2y);
    }
    ctx.closePath();
  }

  function drawFourPointSparkle(ctx, x, y, outerR, waistR, fillStyle) {
    ctx.save();
    ctx.translate(x, y);
    ctx.beginPath();
    ctx.moveTo(0, -outerR);
    ctx.quadraticCurveTo(waistR, -waistR, outerR, 0);
    ctx.quadraticCurveTo(waistR, waistR, 0, outerR);
    ctx.quadraticCurveTo(-waistR, waistR, -outerR, 0);
    ctx.quadraticCurveTo(-waistR, -waistR, 0, -outerR);
    ctx.closePath();
    ctx.fillStyle = fillStyle;
    ctx.fill();
    ctx.restore();
  }

  // ==================== 8 Unmistakable Sculpted Soft-3D Figures ====================

  // 1. Marin (gentle): Ocean Blue — Glossy Soft 3D Sphere with Specular Dome
  function drawSphereFigure(ctx, t, amp, pal) {
    const r = 84 + amp * 12;

    // Harmonic voice-reactive outer pulse rings
    if (amp > 0.02) {
      for (let k = 0; k < 2; k += 1) {
        const ringR = r + 14 + k * 16 + amp * 20;
        ctx.beginPath();
        ctx.arc(0, 0, ringR, 0, Math.PI * 2);
        ctx.strokeStyle = rgbaStr(hexToRgb(pal.secondary), Math.max(0.08, (0.38 - k * 0.14) * amp));
        ctx.lineWidth = 3 - k;
        ctx.stroke();
      }
    }

    // Main sculpted 3D orb gradient
    const sphereGrad = makeRadial(
      ctx,
      -r * 0.34,
      -r * 0.36,
      r * 0.08,
      0,
      0,
      r * 1.05,
      [
        [0, '#FFFFFF'],
        [0.22, pal.secondary],
        [0.64, pal.primary],
        [1, pal.deep],
      ],
      pal.primary,
    );
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fillStyle = sphereGrad;
    ctx.fill();

    // Subtle rim light reflection on bottom-right edge
    ctx.beginPath();
    ctx.arc(0, 0, r - 3, 0.28, 1.38);
    ctx.strokeStyle = 'rgba(219, 234, 254, 0.56)';
    ctx.lineWidth = 4.5;
    ctx.lineCap = 'round';
    ctx.stroke();

    // Soft translucent glass specular dome highlight
    const domeShiftX = Math.sin(t * 1.1) * 3;
    const domeShiftY = Math.cos(t * 1.1) * 2;
    fillOval(
      ctx,
      -r * 0.30 + domeShiftX,
      -r * 0.34 + domeShiftY,
      r * 0.34,
      r * 0.20,
      -0.58,
      'rgba(255, 255, 255, 0.52)',
    );
    fillOval(
      ctx,
      -r * 0.44 + domeShiftX,
      -r * 0.44 + domeShiftY,
      r * 0.11,
      r * 0.075,
      -0.58,
      'rgba(255, 255, 255, 0.88)',
    );
  }

  // 2. Cedar (calm): Emerald Green — Faceted 3D Diamond Crystal
  function drawCrystalFigure(ctx, t, amp, pal) {
    const sway = Math.sin(t * 1.25) * 0.12;
    const s = 1 + amp * 0.12;
    ctx.save();
    ctx.rotate(sway);
    ctx.scale(s, s);

    const top = [0, -96];
    const leftTop = [-62, -28];
    const rightTop = [62, -28];
    const leftMid = [-86, 4];
    const rightMid = [86, 4];
    const bot = [0, 98];
    const innerL = [-28, -22];
    const innerR = [28, -22];
    const center = [0, 12];

    const fillPoly = (pts, fill) => {
      ctx.beginPath();
      ctx.moveTo(pts[0][0], pts[0][1]);
      for (let i = 1; i < pts.length; i += 1) ctx.lineTo(pts[i][0], pts[i][1]);
      ctx.closePath();
      ctx.fillStyle = fill;
      ctx.fill();
    };

    // Crown & pavilion shaded gem facets
    fillPoly([top, leftTop, innerL], '#D1FAE5');
    fillPoly([top, innerL, innerR], '#A7F3D0');
    fillPoly([top, innerR, rightTop], pal.secondary);
    fillPoly([leftTop, leftMid, center, innerL], '#34D399');
    fillPoly([innerL, center, innerR], pal.primary);
    fillPoly([innerR, center, rightMid, rightTop], '#059669');
    fillPoly([leftMid, bot, center], '#10B981');
    fillPoly([center, bot, rightMid], pal.deep);

    // Crisp translucent bevel edges
    ctx.lineJoin = 'round';
    ctx.lineWidth = 2.2;
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.58)';
    ctx.beginPath();
    ctx.moveTo(top[0], top[1]);
    ctx.lineTo(leftTop[0], leftTop[1]);
    ctx.lineTo(leftMid[0], leftMid[1]);
    ctx.lineTo(bot[0], bot[1]);
    ctx.lineTo(rightMid[0], rightMid[1]);
    ctx.lineTo(rightTop[0], rightTop[1]);
    ctx.closePath();
    ctx.stroke();

    // Inner ridge highlights
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.72)';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(top[0], top[1]); ctx.lineTo(innerL[0], innerL[1]); ctx.lineTo(center[0], center[1]);
    ctx.moveTo(top[0], top[1]); ctx.lineTo(innerR[0], innerR[1]); ctx.lineTo(center[0], center[1]);
    ctx.moveTo(leftMid[0], leftMid[1]); ctx.lineTo(center[0], center[1]); ctx.lineTo(rightMid[0], rightMid[1]);
    ctx.moveTo(center[0], center[1]); ctx.lineTo(bot[0], bot[1]);
    ctx.stroke();

    // Top-left crystal glint
    drawFourPointSparkle(ctx, -38, -56, 14 + amp * 5, 3, 'rgba(255, 255, 255, 0.92)');
    ctx.restore();
  }

  // 3. Coral (bright): Warm Coral — 5-Petal Blooming Flower + Glowing Core
  function drawBloomFigure(ctx, t, amp, pal) {
    const spin = t * 0.34;
    const spread = 48 + amp * 10;
    const petalLen = 58 + amp * 7;
    const petalW = 42 + amp * 4;

    ctx.save();
    ctx.rotate(spin);

    for (let i = 0; i < 5; i += 1) {
      const a = (i / 5) * Math.PI * 2 - Math.PI / 2;
      ctx.save();
      ctx.rotate(a);

      const pGrad = makeRadial(
        ctx,
        -6,
        -spread - 12,
        4,
        0,
        -spread,
        petalLen,
        [
          [0, '#FFF1E6'],
          [0.28, pal.secondary],
          [0.72, pal.primary],
          [1, pal.deep],
        ],
        pal.primary,
      );

      // Plump rounded flower petal silhouette
      ctx.beginPath();
      ctx.moveTo(0, -10);
      ctx.bezierCurveTo(-petalW, -20, -petalW * 1.02, -spread - petalLen * 0.72, 0, -spread - petalLen * 0.76);
      ctx.bezierCurveTo(petalW * 1.02, -spread - petalLen * 0.72, petalW, -20, 0, -10);
      ctx.closePath();
      ctx.fillStyle = pGrad;
      ctx.fill();

      ctx.strokeStyle = 'rgba(255, 255, 255, 0.42)';
      ctx.lineWidth = 2;
      ctx.stroke();

      // Soft petal sheen
      fillOval(ctx, -9, -spread - 14, 10, 18, -0.22, 'rgba(255, 255, 255, 0.30)');
      ctx.restore();
    }

    // Glowing 3D golden-coral flower center core
    const coreR = 27 + amp * 5;
    const coreGrad = makeRadial(
      ctx,
      -8,
      -8,
      3,
      0,
      0,
      coreR,
      [
        [0, '#FFFFFF'],
        [0.35, '#FEF3C7'],
        [0.75, '#FDBA74'],
        [1, '#F97316'],
      ],
      '#FDBA74',
    );
    ctx.beginPath();
    ctx.arc(0, 0, coreR, 0, Math.PI * 2);
    ctx.fillStyle = coreGrad;
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.72)';
    ctx.lineWidth = 2.2;
    ctx.stroke();

    fillOval(ctx, -8, -9, 8, 5, -0.5, 'rgba(255, 255, 255, 0.85)');
    ctx.restore();
  }

  // 4. Ash (warm): Honey Amber — Hollow 3D Torus Donut Ring (Clear Center Hole!)
  function drawTorusFigure(ctx, t, amp, pal) {
    const tiltRock = Math.sin(t * 1.3) * 0.14;
    const midR = 66 + amp * 7;
    const tube = 42 + amp * 4;

    ctx.save();
    ctx.rotate(tiltRock);
    ctx.scale(1, 0.88);

    // Outer 3D tubular shadow rim
    ctx.beginPath();
    ctx.arc(0, 5, midR, 0, Math.PI * 2);
    ctx.strokeStyle = pal.deep;
    ctx.lineWidth = tube + 4;
    ctx.stroke();

    // Primary sculpted honey-amber tube body
    const bodyGrad = makeLinear(
      ctx,
      -midR - tube * 0.5,
      -midR - tube * 0.5,
      midR + tube * 0.5,
      midR + tube * 0.5,
      [
        [0, pal.secondary],
        [0.45, pal.primary],
        [1, pal.deep],
      ],
      pal.primary,
    );
    ctx.beginPath();
    ctx.arc(0, 0, midR, 0, Math.PI * 2);
    ctx.strokeStyle = bodyGrad;
    ctx.lineWidth = tube;
    ctx.stroke();

    // Inner-wall shadow along the hollow hole rim for unmistakable 3D depth
    ctx.beginPath();
    ctx.arc(0, 2, midR - tube * 0.44, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(146, 64, 14, 0.48)';
    ctx.lineWidth = 5;
    ctx.stroke();

    // Warm golden mid-ridge highlight along tube crown
    ctx.beginPath();
    ctx.arc(-2, -3, midR - 2, Math.PI * 0.88, Math.PI * 2.02);
    ctx.strokeStyle = 'rgba(254, 243, 199, 0.72)';
    ctx.lineWidth = 15;
    ctx.lineCap = 'round';
    ctx.stroke();

    // Crisp glossy specular arc on upper-left tube curve
    ctx.beginPath();
    ctx.arc(-4, -5, midR - 2, Math.PI * 1.06, Math.PI * 1.66);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.86)';
    ctx.lineWidth = 6.5;
    ctx.lineCap = 'round';
    ctx.stroke();

    // Secondary soft bounce light on lower-right curve
    ctx.beginPath();
    ctx.arc(2, 4, midR + 3, 0.25, 1.25);
    ctx.strokeStyle = 'rgba(253, 230, 138, 0.52)';
    ctx.lineWidth = 6;
    ctx.lineCap = 'round';
    ctx.stroke();

    ctx.restore();
  }

  // 5. Sage (sage): Crisp Teal — Saturn Orb + Tilted Orbital Rings Crossing Front/Back
  function drawOrbitFigure(ctx, t, amp, pal) {
    const ringTilt = -0.40 + Math.sin(t * 0.9) * 0.06;
    const rx = 114 + amp * 10;
    const ry = 35 + amp * 4;
    const coreR = 54 + amp * 6;

    const strokeEllipticalArc = (a0, a1, rxVal, ryVal, color, lw) => {
      ctx.save();
      ctx.rotate(ringTilt);
      ctx.scale(1, ryVal / rxVal);
      ctx.beginPath();
      ctx.arc(0, 0, rxVal, a0, a1);
      ctx.strokeStyle = color;
      ctx.lineWidth = lw * (rxVal / ryVal) * 0.42;
      ctx.lineCap = 'round';
      ctx.stroke();
      ctx.restore();
    };

    // Back half of primary + companion orbital rings (behind planet)
    strokeEllipticalArc(Math.PI, Math.PI * 2, rx + 12, ry + 5, 'rgba(153, 246, 228, 0.42)', 4);
    strokeEllipticalArc(Math.PI, Math.PI * 2, rx, ry, pal.deep, 13);
    strokeEllipticalArc(Math.PI, Math.PI * 2, rx, ry, pal.primary, 9);

    // Central glossy 3D teal Saturn sphere
    const orbGrad = makeRadial(
      ctx,
      -coreR * 0.34,
      -coreR * 0.36,
      5,
      0,
      0,
      coreR * 1.05,
      [
        [0, '#F0FDFA'],
        [0.25, pal.secondary],
        [0.65, pal.primary],
        [1, pal.deep],
      ],
      pal.primary,
    );
    ctx.beginPath();
    ctx.arc(0, 0, coreR, 0, Math.PI * 2);
    ctx.fillStyle = orbGrad;
    ctx.fill();

    // Sphere specular dome
    fillOval(ctx, -coreR * 0.30, -coreR * 0.34, coreR * 0.32, coreR * 0.18, -0.52, 'rgba(255, 255, 255, 0.56)');

    // Front half of tilted orbital rings crossing cleanly IN FRONT of the planet
    strokeEllipticalArc(0, Math.PI, rx + 12, ry + 5, 'rgba(153, 246, 228, 0.65)', 4.5);
    strokeEllipticalArc(0, Math.PI, rx, ry, pal.primary, 13);
    strokeEllipticalArc(0.12, Math.PI - 0.12, rx, ry, pal.secondary, 7.5);
    strokeEllipticalArc(0.35, Math.PI - 0.45, rx, ry, 'rgba(255, 255, 255, 0.80)', 3);

    // Orbiting glossy satellite moon gliding smoothly along the ring
    const moonA = t * 1.45;
    const lx = Math.cos(moonA) * (rx + 10);
    const ly = Math.sin(moonA) * (ry + 4);
    const cosT = Math.cos(ringTilt);
    const sinT = Math.sin(ringTilt);
    const mx = lx * cosT - ly * sinT;
    const my = lx * sinT + ly * cosT;
    const moonR = 9 + (Math.sin(moonA) > 0 ? 2.5 : -1);
    const moonGrad = makeRadial(ctx, mx - 3, my - 3, 1, mx, my, moonR, [
      [0, '#FFFFFF'],
      [0.45, pal.secondary],
      [1, pal.primary],
    ], pal.secondary);
    ctx.beginPath();
    ctx.arc(mx, my, moonR, 0, Math.PI * 2);
    ctx.fillStyle = moonGrad;
    ctx.fill();
  }

  // 6. Verse (verse): Electric Violet — Flowing 3D Infinity Ribbon Wave
  function drawWaveFigure(ctx, t, amp, pal) {
    const rx = 104 + amp * 8;
    const ry = 56 + amp * 10;
    const phase = t * 2.1;

    const pointAt = (a) => {
      const ripple = Math.sin(a * 3 + phase) * (5 + amp * 11);
      return [
        Math.sin(a) * rx,
        Math.sin(a * 2) * ry + ripple * Math.cos(a),
      ];
    };

    const strokeSegment = (aStart, aEnd, steps, style, width) => {
      ctx.beginPath();
      for (let i = 0; i <= steps; i += 1) {
        const a = aStart + ((aEnd - aStart) * i) / steps;
        const [x, y] = pointAt(a);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = style;
      ctx.lineWidth = width;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.stroke();
    };

    const ribbonGrad = makeLinear(
      ctx,
      -rx,
      -ry,
      rx,
      ry,
      [
        [0, pal.secondary],
        [0.45, pal.primary],
        [1, pal.deep],
      ],
      pal.primary,
    );

    // Back crossing strand (passes underneath center intersection)
    strokeSegment(Math.PI * 0.5, Math.PI * 1.5, 40, pal.deep, 30);
    strokeSegment(Math.PI * 0.5, Math.PI * 1.5, 40, pal.primary, 24);
    strokeSegment(Math.PI * 0.58, Math.PI * 1.42, 32, 'rgba(221, 214, 254, 0.58)', 8);

    // Soft center crossover shadow so the 3D overlap reads crisply
    fillOval(ctx, 0, 2, 22, 14, 0.45, 'rgba(46, 16, 101, 0.28)');

    // Front crossing strand (passes cleanly OVER center intersection)
    strokeSegment(-Math.PI * 0.5, Math.PI * 0.5, 40, pal.deep, 32);
    strokeSegment(-Math.PI * 0.5, Math.PI * 0.5, 40, ribbonGrad, 26);
    strokeSegment(-Math.PI * 0.44, Math.PI * 0.44, 32, 'rgba(255, 255, 255, 0.72)', 8.5);
  }

  // 7. Shimmer (shimmer): Ice Cyan — Sharp 4-Point Sparkle Star + Satellite Glints
  function drawStarFigure(ctx, t, amp, pal) {
    const outer = 102 + amp * 14;
    const waist = 24 + amp * 3;
    const pulseRot = Math.sin(t * 1.15) * 0.08;

    ctx.save();
    ctx.rotate(pulseRot);

    // Base luminous 4-point star
    const starGrad = makeRadial(
      ctx,
      -12,
      -12,
      6,
      0,
      0,
      outer,
      [
        [0, '#FFFFFF'],
        [0.30, pal.secondary],
        [0.72, pal.primary],
        [1, pal.deep],
      ],
      pal.primary,
    );
    drawFourPointSparkle(ctx, 0, 0, outer, waist, starGrad);

    // Sculpted 3D alternating lit & shaded arm facets
    const tips = [
      [0, -outer],
      [outer, 0],
      [0, outer],
      [-outer, 0],
    ];
    const waists = [
      [waist * 0.92, -waist * 0.92],
      [waist * 0.92, waist * 0.92],
      [-waist * 0.92, waist * 0.92],
      [-waist * 0.92, -waist * 0.92],
    ];

    for (let i = 0; i < 4; i += 1) {
      const tip = tips[i];
      const wRight = waists[i];
      const wLeft = waists[(i + 3) % 4];

      // Lit half of arm
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(tip[0], tip[1]);
      ctx.lineTo(wLeft[0], wLeft[1]);
      ctx.closePath();
      ctx.fillStyle = i === 0 || i === 3 ? 'rgba(255, 255, 255, 0.44)' : 'rgba(165, 243, 252, 0.30)';
      ctx.fill();

      // Shaded half of arm
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(tip[0], tip[1]);
      ctx.lineTo(wRight[0], wRight[1]);
      ctx.closePath();
      ctx.fillStyle = i === 1 || i === 2 ? 'rgba(14, 116, 144, 0.34)' : 'rgba(6, 182, 212, 0.16)';
      ctx.fill();
    }

    // Bright center star flare + bevel outline
    ctx.beginPath();
    ctx.moveTo(0, -outer);
    ctx.quadraticCurveTo(waist, -waist, outer, 0);
    ctx.quadraticCurveTo(waist, waist, 0, outer);
    ctx.quadraticCurveTo(-waist, waist, -outer, 0);
    ctx.quadraticCurveTo(-waist, -waist, 0, -outer);
    ctx.closePath();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.72)';
    ctx.lineWidth = 2.2;
    ctx.stroke();

    fillOval(ctx, 0, 0, 16 + amp * 4, 16 + amp * 4, 0, 'rgba(255, 255, 255, 0.78)');

    // Two twinkling 4-point satellite glints
    const g1 = 18 + Math.sin(t * 3.0) * 4 + amp * 6;
    const g2 = 14 + Math.cos(t * 2.6) * 3.5 + amp * 5;
    drawFourPointSparkle(ctx, 74, -66, g1, g1 * 0.24, '#A5F3FC');
    drawFourPointSparkle(ctx, 74, -66, g1 * 0.55, g1 * 0.14, '#FFFFFF');
    drawFourPointSparkle(ctx, -74, 62, g2, g2 * 0.24, '#67E8F9');
    drawFourPointSparkle(ctx, -74, 62, g2 * 0.55, g2 * 0.14, '#FFFFFF');

    ctx.restore();
  }

  // 8. Alloy (alloy): Vivid Rose — Rotating 3D Rounded Isometric Cube (3 Visible Shaded Faces)
  function drawCubeFigure(ctx, t, amp, pal) {
    const half = 62 + amp * 6;
    // Keep yaw & pitch oscillating cleanly around isometric view so 3 distinct faces stay unmistakably visible
    const yaw = 0.72 + Math.sin(t * 0.95) * 0.26;
    const pitch = 0.56 + Math.cos(t * 0.75) * 0.08;
    const cosY = Math.cos(yaw);
    const sinY = Math.sin(yaw);
    const cosX = Math.cos(pitch);
    const sinX = Math.sin(pitch);

    const rawVerts = [
      [-1, -1, -1], [1, -1, -1], [1, 1, -1], [-1, 1, -1],
      [-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1],
    ];

    const proj = rawVerts.map(([vx, vy, vz]) => {
      const rx = vx * cosY - vz * sinY;
      const rz0 = vx * sinY + vz * cosY;
      const ry = vy * cosX - rz0 * sinX;
      const rz = vy * sinX + rz0 * cosX;
      const persp = 4.6 / (4.6 - rz * 0.52);
      return [rx * half * persp, ry * half * persp, rz];
    });

    const faces = [
      { idx: [0, 1, 5, 4], role: 'top' },    // y = -1 (top in canvas coords)
      { idx: [3, 2, 6, 7], role: 'bottom' }, // y = +1
      { idx: [4, 5, 6, 7], role: 'front' },  // z = +1
      { idx: [1, 0, 3, 2], role: 'back' },   // z = -1
      { idx: [0, 4, 7, 3], role: 'left' },   // x = -1
      { idx: [5, 1, 2, 6], role: 'right' },  // x = +1
    ];

    const visibleFaces = faces
      .map((f) => {
        const pts = f.idx.map((i) => proj[i]);
        const avgZ = pts.reduce((acc, p) => acc + p[2], 0) / 4;
        return { ...f, pts, avgZ };
      })
      .sort((a, b) => a.avgZ - b.avgZ)
      .slice(-3); // Top 3 frontmost faces in isometric view

    for (const face of visibleFaces) {
      const pts = face.pts;
      let fill = pal.primary;
      if (face.role === 'top') {
        fill = makeLinear(ctx, pts[0][0], pts[0][1], pts[2][0], pts[2][1], [
          [0, '#FDF2F8'],
          [0.45, pal.secondary],
          [1, '#F472B6'],
        ], pal.secondary);
      } else if (face.role === 'front' || face.role === 'left') {
        fill = makeLinear(ctx, pts[0][0], pts[0][1], pts[2][0], pts[2][1], [
          [0, '#F472B6'],
          [0.5, pal.primary],
          [1, '#DB2777'],
        ], pal.primary);
      } else {
        fill = makeLinear(ctx, pts[0][0], pts[0][1], pts[2][0], pts[2][1], [
          [0, '#DB2777'],
          [0.6, pal.deep],
          [1, '#831843'],
        ], pal.deep);
      }

      traceRoundedPolygon(ctx, pts, 11);
      ctx.fillStyle = fill;
      ctx.fill();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.58)';
      ctx.lineWidth = 2.4;
      ctx.lineJoin = 'round';
      ctx.stroke();
    }

    // Crisp specular pinpoint on front-top isometric corner
    const frontCorner = proj[4][2] > proj[5][2] ? proj[4] : proj[5];
    fillOval(ctx, frontCorner[0] * 0.45, frontCorner[1] * 0.45 - 6, 9, 5, -0.35, 'rgba(255, 255, 255, 0.62)');
  }

  function drawSculptedShape(ctx, shape, t, amp, palette) {
    if (shape === 'crystal') return drawCrystalFigure(ctx, t, amp, palette);
    if (shape === 'bloom') return drawBloomFigure(ctx, t, amp, palette);
    if (shape === 'torus') return drawTorusFigure(ctx, t, amp, palette);
    if (shape === 'orbit') return drawOrbitFigure(ctx, t, amp, palette);
    if (shape === 'wave') return drawWaveFigure(ctx, t, amp, palette);
    if (shape === 'star') return drawStarFigure(ctx, t, amp, palette);
    if (shape === 'cube') return drawCubeFigure(ctx, t, amp, palette);
    return drawSphereFigure(ctx, t, amp, palette);
  }

  function playSoftChimeFallback(onAmp, onDone) {
    try {
      const AudioCtx = global.AudioContext || global.webkitAudioContext;
      if (!AudioCtx) {
        onDone?.();
        return () => {};
      }
      const ctx = new AudioCtx();
      const now = ctx.currentTime;
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(0.08, now + 0.04);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.42);
      gain.connect(ctx.destination);

      const osc1 = ctx.createOscillator();
      osc1.type = 'sine';
      osc1.frequency.setValueAtTime(523.25, now);
      osc1.frequency.exponentialRampToValueAtTime(659.25, now + 0.16);
      osc1.connect(gain);
      osc1.start(now);
      osc1.stop(now + 0.44);

      let stopped = false;
      const startTs = Date.now();
      const timer = setInterval(() => {
        if (stopped) return;
        const p = (Date.now() - startTs) / 440;
        if (p >= 1) {
          clearInterval(timer);
          onAmp?.(0);
          onDone?.();
          return;
        }
        onAmp?.(Math.sin(p * Math.PI) * 0.42);
      }, 32);

      return () => {
        stopped = true;
        clearInterval(timer);
        try { osc1.stop(); } catch {}
        try { ctx.close?.(); } catch {}
      };
    } catch {
      onDone?.();
      return () => {};
    }
  }

  function closeVoicePicker() {
    if (typeof activeCleanup === 'function') {
      try { activeCleanup(); } catch {}
      activeCleanup = null;
    }
    if (activeModalEl) {
      activeModalEl.remove?.();
      activeModalEl = null;
    }
  }

  function openVoicePicker({
    currentVoice = 'gentle',
    locale = null,
    accentColor = '',
    onSelect = null,
    onClose = null,
  } = {}) {
    void accentColor;
    const doc = global.document;
    if (!doc) return null;

    closeVoicePicker();

    const loc = resolveLocale(locale);
    const isEn = loc === 'en';

    let selectedIdx = VOICE_CATALOG.findIndex((v) => v.key === currentVoice || v.openaiVoice === currentVoice);
    if (selectedIdx < 0) selectedIdx = 0;

    const initialVoice = VOICE_CATALOG[selectedIdx] || VOICE_CATALOG[0];

    const overlay = doc.createElement('div');
    overlay.id = 'yogiVoicePickerModal';
    overlay.className = 'vp-overlay';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-label', isEn ? "Choose Yogi's Voice" : '요기 목소리 선택');

    const modal = doc.createElement('div');
    modal.className = 'vp-modal';

    const head = doc.createElement('div');
    head.className = 'vp-head';
    const titleEl = doc.createElement('h2');
    titleEl.className = 'vp-title';
    titleEl.textContent = isEn ? "Choose Yogi's Voice" : '요기 목소리 선택';
    const closeBtn = doc.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'gb-icon-btn';
    closeBtn.dataset.vp = 'close';
    closeBtn.setAttribute('aria-label', isEn ? 'Close' : '닫기');
    closeBtn.textContent = '×';
    head.append(titleEl, closeBtn);

    const orbStage = doc.createElement('div');
    orbStage.className = 'vp-orb-stage';
    const canvas = doc.createElement('canvas');
    canvas.className = 'vp-orb-canvas';
    canvas.width = 352;
    canvas.height = 352;
    canvas.setAttribute('aria-label', isEn ? 'Replay voice preview' : '목소리 다시 듣기');
    orbStage.appendChild(canvas);

    const navRow = doc.createElement('div');
    navRow.className = 'vp-nav-row';
    const prevBtn = doc.createElement('button');
    prevBtn.type = 'button';
    prevBtn.className = 'vp-arrow-btn';
    prevBtn.dataset.vp = 'prev';
    prevBtn.setAttribute('aria-label', isEn ? 'Previous voice' : '이전 목소리');
    prevBtn.textContent = '‹';

    const metaWrap = doc.createElement('div');
    metaWrap.className = 'vp-voice-meta';
    const nameEl = doc.createElement('h3');
    nameEl.className = 'vp-voice-name';
    const vibeEl = doc.createElement('p');
    vibeEl.className = 'vp-voice-vibe';
    metaWrap.append(nameEl, vibeEl);

    const nextBtn = doc.createElement('button');
    nextBtn.type = 'button';
    nextBtn.className = 'vp-arrow-btn';
    nextBtn.dataset.vp = 'next';
    nextBtn.setAttribute('aria-label', isEn ? 'Next voice' : '다음 목소리');
    nextBtn.textContent = '›';
    navRow.append(prevBtn, metaWrap, nextBtn);

    const dotsWrap = doc.createElement('div');
    dotsWrap.className = 'vp-dots';
    dotsWrap.setAttribute('role', 'tablist');
    const dotBtns = VOICE_CATALOG.map((v, idx) => {
      const dot = doc.createElement('button');
      dot.type = 'button';
      dot.className = 'vp-dot';
      dot.setAttribute('role', 'tab');
      dot.setAttribute('aria-label', isEn ? v.nameEn : v.nameKo);
      dot.dataset.voiceIndex = String(idx);
      dot.addEventListener('click', () => selectIndex(idx, true));
      dotsWrap.appendChild(dot);
      return dot;
    });

    const noteEl = doc.createElement('p');
    noteEl.className = 'vp-fallback-note';

    const ctaBtn = doc.createElement('button');
    ctaBtn.type = 'button';
    ctaBtn.className = 'gb-btn gb-btn-primary vp-cta';
    ctaBtn.dataset.vp = 'use';

    modal.append(head, orbStage, navRow, dotsWrap, noteEl, ctaBtn);
    overlay.appendChild(modal);
    (doc.body || doc.documentElement)?.appendChild?.(overlay);
    activeModalEl = overlay;

    const initPrim = hexToRgb(initialVoice.palette.primary);
    const initSec = hexToRgb(initialVoice.palette.secondary);
    const curPrim = { ...initPrim };
    const curSec = { ...initSec };
    let targetPrim = { ...initPrim };
    let targetSec = { ...initSec };
    let shapeScalePop = 1;

    const ctx2d = typeof canvas.getContext === 'function' ? canvas.getContext('2d') : null;
    let orbRafId = null;
    let audioAmp = 0;
    let targetAmp = 0;
    let previewSeq = 0;
    let stopActiveAudio = null;
    let disposed = false;

    function drawOrbFrame(ts) {
      if (disposed) return;
      const v = VOICE_CATALOG[selectedIdx] || VOICE_CATALOG[0];

      curPrim.r += (targetPrim.r - curPrim.r) * 0.22;
      curPrim.g += (targetPrim.g - curPrim.g) * 0.22;
      curPrim.b += (targetPrim.b - curPrim.b) * 0.22;
      curSec.r += (targetSec.r - curSec.r) * 0.22;
      curSec.g += (targetSec.g - curSec.g) * 0.22;
      curSec.b += (targetSec.b - curSec.b) * 0.22;
      shapeScalePop += (1 - shapeScalePop) * 0.22;
      audioAmp += (targetAmp - audioAmp) * 0.22;

      if (ctx2d) {
        const w = canvas.width;
        const h = canvas.height;
        const cx = w * 0.5;
        const cy = h * 0.5;
        const t = (Number(ts) || Date.now()) * 0.0014;

        ctx2d.clearRect(0, 0, w, h);

        // Ambient voice-colored halo glow
        const glowR = 136 + audioAmp * 30;
        const haloGrad = makeRadial(
          ctx2d,
          cx,
          cy - 6,
          14,
          cx,
          cy,
          glowR,
          [
            [0, rgbaStr(curSec, 0.42 + audioAmp * 0.22)],
            [0.52, rgbaStr(curPrim, 0.20 + audioAmp * 0.14)],
            [1, rgbaStr(curPrim, 0)],
          ],
          rgbaStr(curPrim, 0.14),
        );
        ctx2d.fillStyle = haloGrad;
        ctx2d.beginPath();
        ctx2d.arc(cx, cy, glowR, 0, Math.PI * 2);
        ctx2d.fill();

        // Render unmistakable sculpted soft-3D figure for the selected voice
        const canSculpt = typeof ctx2d.save === 'function'
          && typeof ctx2d.restore === 'function'
          && typeof ctx2d.translate === 'function'
          && typeof ctx2d.scale === 'function'
          && typeof ctx2d.rotate === 'function'
          && typeof ctx2d.moveTo === 'function'
          && typeof ctx2d.lineTo === 'function'
          && typeof ctx2d.stroke === 'function';

        if (canSculpt) {
          // Soft 3D floating ground shadow
          const floatY = Math.sin(t * 1.8) * 5.5;
          const shadowScale = 1 - floatY * 0.015;
          fillOval(
            ctx2d,
            cx,
            cy + 118,
            56 * shadowScale,
            11 * shadowScale,
            0,
            rgbaStr(curPrim, 0.18),
          );

          ctx2d.save();
          ctx2d.translate(cx, cy - 6 + floatY);
          const breath = shapeScalePop * (1 + Math.sin(t * 2.1) * 0.022);
          ctx2d.scale(breath, breath);
          drawSculptedShape(ctx2d, v.shape, t, audioAmp, v.palette);
          ctx2d.restore();
        } else {
          ctx2d.fillStyle = v.palette.primary;
          ctx2d.beginPath();
          ctx2d.arc(cx, cy, 76 + audioAmp * 14, 0, Math.PI * 2);
          ctx2d.fill();
        }
      }

      if (typeof global.requestAnimationFrame === 'function') {
        orbRafId = global.requestAnimationFrame(drawOrbFrame);
      }
    }

    drawOrbFrame(0);

    function stopCurrentPlayback() {
      targetAmp = 0;
      if (typeof stopActiveAudio === 'function') {
        try { stopActiveAudio(); } catch {}
        stopActiveAudio = null;
      }
    }

    async function playAudioDataUrl(dataUrl, seq) {
      if (disposed || seq !== previewSeq) return false;
      if (typeof global.Audio !== 'function') {
        stopActiveAudio = playSoftChimeFallback(
          (amp) => { if (!disposed && seq === previewSeq) targetAmp = amp; },
          () => { if (!disposed && seq === previewSeq) targetAmp = 0; }
        );
        return true;
      }

      return new Promise((resolve) => {
        let settled = false;
        let audioCtx = null;
        let ampRaf = null;
        const audio = new global.Audio(dataUrl);

        const cleanupAudio = () => {
          if (ampRaf && typeof global.cancelAnimationFrame === 'function') {
            global.cancelAnimationFrame(ampRaf);
          }
          ampRaf = null;
          targetAmp = 0;
          try {
            audio.pause?.();
            audio.src = '';
          } catch {}
          try { audioCtx?.close?.(); } catch {}
          audioCtx = null;
        };

        stopActiveAudio = cleanupAudio;

        try {
          const AudioCtx = global.AudioContext || global.webkitAudioContext;
          if (AudioCtx && typeof audio.crossOrigin !== 'undefined') {
            audioCtx = new AudioCtx();
            const srcNode = audioCtx.createMediaElementSource(audio);
            const analyser = audioCtx.createAnalyser();
            analyser.fftSize = 64;
            srcNode.connect(analyser);
            analyser.connect(audioCtx.destination);
            const bins = new Uint8Array(analyser.frequencyBinCount);
            const sampleAmp = () => {
              if (disposed || seq !== previewSeq || audio.paused || audio.ended) {
                targetAmp = 0;
                return;
              }
              analyser.getByteFrequencyData(bins);
              let sum = 0;
              for (let i = 0; i < bins.length; i += 1) sum += bins[i];
              targetAmp = Math.min(1, (sum / Math.max(1, bins.length)) / 140);
              ampRaf = global.requestAnimationFrame?.(sampleAmp) || null;
            };
            audio.addEventListener?.('play', () => {
              if (audioCtx?.state === 'suspended') audioCtx.resume?.().catch?.(() => {});
              sampleAmp();
            });
          }
        } catch {}

        audio.addEventListener?.('ended', () => {
          if (!settled) {
            settled = true;
            cleanupAudio();
            resolve(true);
          }
        });
        audio.addEventListener?.('error', () => {
          if (!settled) {
            settled = true;
            cleanupAudio();
            resolve(false);
          }
        });

        Promise.resolve(audio.play?.())
          .then(() => {
            if (!audioCtx && !settled) {
              targetAmp = 0.48;
            }
          })
          .catch(() => {
            if (!settled) {
              settled = true;
              cleanupAudio();
              resolve(false);
            }
          });
      });
    }

    async function previewCurrentVoice() {
      const seq = ++previewSeq;
      stopCurrentPlayback();
      const v = VOICE_CATALOG[selectedIdx];
      if (!v) return;
      noteEl.textContent = '';

      const cacheKey = `${v.key}:${loc}`;
      let cached = previewAudioCache.get(cacheKey);
      if (!cached && typeof global.chrome?.runtime?.sendMessage === 'function') {
        try {
          const resp = await global.chrome.runtime.sendMessage({
            type: 'YOGI_VOICE_PREVIEW',
            voice: v.key,
            locale: loc,
          });
          if (disposed || seq !== previewSeq) return;
          if (resp?.ok && resp.audioBase64) {
            const mime = resp.mimeType || 'audio/mpeg';
            cached = {
              dataUrl: `data:${mime};base64,${resp.audioBase64}`,
              mimeType: mime,
            };
            previewAudioCache.set(cacheKey, cached);
          } else if (resp?.offlineFallback) {
            noteEl.textContent = resp.code === 'login'
              ? (isEn ? 'Sign in to hear full voice previews.' : '로그인 후 실제 목소리를 미리 들을 수 있어요.')
              : (isEn ? 'Offline preview chime played.' : '오프라인 기본 안내음이 재생되었어요.');
          }
        } catch {}
      }

      if (disposed || seq !== previewSeq) return;
      if (cached?.dataUrl) {
        const played = await playAudioDataUrl(cached.dataUrl, seq);
        if (played) return;
      }

      stopActiveAudio = playSoftChimeFallback(
        (amp) => { if (!disposed && seq === previewSeq) targetAmp = amp; },
        () => { if (!disposed && seq === previewSeq) targetAmp = 0; }
      );
    }

    function renderSelected() {
      const v = VOICE_CATALOG[selectedIdx] || VOICE_CATALOG[0];
      const displayName = isEn ? v.nameEn : v.nameKo;
      const vibeText = isEn ? v.captionEn : v.captionKo;
      nameEl.textContent = displayName;
      vibeEl.textContent = vibeText;
      ctaBtn.textContent = isEn ? `Use ${displayName}` : `${displayName} 사용하기`;

      const primaryHex = v.palette.primary;
      const secondaryHex = v.palette.secondary;
      const deepHex = v.palette.deep || primaryHex;
      const glowColor = v.palette.glow;
      const primRgb = hexToRgb(primaryHex);
      const softTint = rgbaStr(primRgb, 0.14);

      targetPrim = primRgb;
      targetSec = hexToRgb(secondaryHex);
      shapeScalePop = 0.86;

      if (canvas.dataset) {
        canvas.dataset.voiceKey = v.key;
        canvas.dataset.voiceShape = v.shape;
        canvas.dataset.voiceColor = primaryHex;
      }
      canvas.setAttribute?.('data-voice-key', v.key);
      canvas.setAttribute?.('data-voice-shape', v.shape);
      canvas.setAttribute?.('data-voice-color', primaryHex);

      if (overlay.dataset) {
        overlay.dataset.voiceKey = v.key;
        overlay.dataset.voiceShape = v.shape;
        overlay.dataset.voiceColor = primaryHex;
      }
      overlay.setAttribute?.('data-voice-key', v.key);
      overlay.setAttribute?.('data-voice-shape', v.shape);
      overlay.setAttribute?.('data-voice-color', primaryHex);

      for (const el of [overlay, modal]) {
        el.style?.setProperty?.('--vp-accent', primaryHex);
        el.style?.setProperty?.('--vp-accent-secondary', secondaryHex);
        el.style?.setProperty?.('--vp-accent-deep', deepHex);
        el.style?.setProperty?.('--vp-glow', glowColor);
        el.style?.setProperty?.('--vp-accent-soft', softTint);
      }

      dotBtns.forEach((dot, idx) => {
        const isSel = idx === selectedIdx;
        dot.setAttribute('aria-selected', String(isSel));
        if (dot.style) {
          dot.style.background = isSel ? primaryHex : '';
        }
      });

      if (typeof global.requestAnimationFrame !== 'function') {
        drawOrbFrame(Date.now());
      }
    }

    function selectIndex(nextIdx, triggerPreview = true) {
      const len = VOICE_CATALOG.length;
      selectedIdx = ((nextIdx % len) + len) % len;
      renderSelected();
      if (triggerPreview) {
        void previewCurrentVoice();
      }
    }

    prevBtn.addEventListener('click', () => selectIndex(selectedIdx - 1, true));
    nextBtn.addEventListener('click', () => selectIndex(selectedIdx + 1, true));
    canvas.addEventListener('click', () => { void previewCurrentVoice(); });

    ctaBtn.addEventListener('click', async () => {
      const chosen = VOICE_CATALOG[selectedIdx] || VOICE_CATALOG[0];
      try {
        await global.chrome?.storage?.sync?.set?.({ voiceStyle: chosen.key });
      } catch {}
      const selectEl = doc.getElementById?.('voiceSelect');
      if (selectEl) {
        selectEl.value = chosen.key;
        try { selectEl.dispatchEvent(new Event('change', { bubbles: true })); } catch {}
      }
      onSelect?.(chosen.key, chosen);
      closeVoicePicker();
      onClose?.(chosen.key);
    });

    const handleClose = () => {
      closeVoicePicker();
      onClose?.(null);
    };

    closeBtn.addEventListener('click', handleClose);
    overlay.addEventListener('click', (e) => {
      if (e.target === overlay) handleClose();
    });

    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault?.();
        handleClose();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault?.();
        selectIndex(selectedIdx - 1, true);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault?.();
        selectIndex(selectedIdx + 1, true);
      }
    };
    global.addEventListener?.('keydown', onKeyDown, true);

    activeCleanup = () => {
      disposed = true;
      stopCurrentPlayback();
      if (orbRafId && typeof global.cancelAnimationFrame === 'function') {
        global.cancelAnimationFrame(orbRafId);
      }
      global.removeEventListener?.('keydown', onKeyDown, true);
    };

    renderSelected();
    void previewCurrentVoice();

    return {
      close: handleClose,
      selectIndex,
      getSelectedVoice: () => VOICE_CATALOG[selectedIdx],
      modalEl: overlay,
    };
  }

  global.YogiVoicePicker = Object.freeze({
    VOICE_CATALOG,
    VOICES: VOICE_CATALOG,
    openVoicePicker,
    openVoicePickerModal: openVoicePicker,
    closeVoicePicker,
  });
})(globalThis);
