// Pickle Soft-3D 8-Voice Distinct Color & Shape Picker Modal with Animated <canvas> & Cached Preview (v2.8.0).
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
      palette: Object.freeze({ primary: '#4DA3FF', secondary: '#8CE0FF', glow: 'rgba(77, 163, 255, 0.36)' }),
    }),
    Object.freeze({
      key: 'calm',
      openaiVoice: 'cedar',
      nameKo: '시더',
      nameEn: 'Cedar',
      captionKo: '안정적이고 차분한',
      captionEn: 'Calm & steady',
      shape: 'crystal',
      palette: Object.freeze({ primary: '#4DC48E', secondary: '#A8E6CF', glow: 'rgba(77, 196, 142, 0.36)' }),
    }),
    Object.freeze({
      key: 'bright',
      openaiVoice: 'coral',
      nameKo: '코랄',
      nameEn: 'Coral',
      captionKo: '밝고 활기찬',
      captionEn: 'Bright & upbeat',
      shape: 'bloom',
      palette: Object.freeze({ primary: '#FF7A6B', secondary: '#FFB899', glow: 'rgba(255, 122, 107, 0.36)' }),
    }),
    Object.freeze({
      key: 'warm',
      openaiVoice: 'ash',
      nameKo: '애쉬',
      nameEn: 'Ash',
      captionKo: '따뜻하고 친근한',
      captionEn: 'Warm & conversational',
      shape: 'torus',
      palette: Object.freeze({ primary: '#F5A64B', secondary: '#FFD89B', glow: 'rgba(245, 166, 75, 0.36)' }),
    }),
    Object.freeze({
      key: 'sage',
      openaiVoice: 'sage',
      nameKo: '세이지',
      nameEn: 'Sage',
      captionKo: '명료하고 지적인',
      captionEn: 'Crisp & thoughtful',
      shape: 'orbit',
      palette: Object.freeze({ primary: '#38BFA7', secondary: '#9BE8D8', glow: 'rgba(56, 191, 167, 0.36)' }),
    }),
    Object.freeze({
      key: 'verse',
      openaiVoice: 'verse',
      nameKo: '버스',
      nameEn: 'Verse',
      captionKo: '자연스럽고 부드러운',
      captionEn: 'Natural & expressive',
      shape: 'wave',
      palette: Object.freeze({ primary: '#9B7BFF', secondary: '#D6C7FF', glow: 'rgba(155, 123, 255, 0.36)' }),
    }),
    Object.freeze({
      key: 'shimmer',
      openaiVoice: 'shimmer',
      nameKo: '시머',
      nameEn: 'Shimmer',
      captionKo: '산뜻하고 경쾌한',
      captionEn: 'Light & lively',
      shape: 'star',
      palette: Object.freeze({ primary: '#44C8F5', secondary: '#B5ECFF', glow: 'rgba(68, 200, 245, 0.36)' }),
    }),
    Object.freeze({
      key: 'alloy',
      openaiVoice: 'alloy',
      nameKo: '알로이',
      nameEn: 'Alloy',
      captionKo: '균형 잡힌 기본',
      captionEn: 'Balanced & neutral',
      shape: 'cube',
      palette: Object.freeze({ primary: '#7B8CDE', secondary: '#C7D2FE', glow: 'rgba(123, 140, 222, 0.36)' }),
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

  function resolveAccentHex(explicitAccent) {
    if (typeof explicitAccent === 'string' && HEX_RE.test(explicitAccent.trim())) {
      return explicitAccent.trim().toLowerCase();
    }
    try {
      const root = global.document?.documentElement;
      const val = root && global.getComputedStyle?.(root)?.getPropertyValue?.('--gb-accent-yogi')?.trim();
      if (val && HEX_RE.test(val)) return val.toLowerCase();
    } catch {}
    return '#885cf5';
  }

  function hexToRgb(hex) {
    const clean = HEX_RE.test(hex) ? hex : '#885cf5';
    return {
      r: parseInt(clean.slice(1, 3), 16),
      g: parseInt(clean.slice(3, 5), 16),
      b: parseInt(clean.slice(5, 7), 16),
    };
  }

  function buildShapeParticles(shape = 'sphere', count = 160) {
    const pts = [];
    const goldenAngle = Math.PI * (3 - Math.sqrt(5));
    for (let i = 0; i < count; i += 1) {
      const u = i / Math.max(1, count - 1);
      const ySphere = 1 - u * 2;
      const rAtY = Math.sqrt(Math.max(0, 1 - ySphere * ySphere));
      const theta = goldenAngle * i;
      const phase = (i * 0.43) % (Math.PI * 2);
      const size = 1.65 + (i % 4) * 0.55;
      const mix = (i % 5) / 4;

      let x = Math.cos(theta) * rAtY;
      let y = ySphere;
      let z = Math.sin(theta) * rAtY;

      if (shape === 'crystal') {
        // Faceted octahedron / gem silhouette
        const yOct = ySphere * 1.15;
        const ringR = Math.max(0.08, 1.08 - Math.abs(yOct) * 0.92);
        const snappedTheta = Math.round((theta % (Math.PI * 2)) / (Math.PI / 3)) * (Math.PI / 3) + (i % 3) * 0.12;
        x = Math.cos(snappedTheta) * ringR;
        y = yOct;
        z = Math.sin(snappedTheta) * ringR;
      } else if (shape === 'bloom') {
        // 5-petal blooming flower cluster
        const petalAngle = theta;
        const lobe = 0.62 + 0.42 * Math.cos(5 * petalAngle);
        x = Math.cos(petalAngle) * rAtY * lobe * 1.08;
        y = ySphere * (0.72 + 0.25 * Math.sin(5 * petalAngle));
        z = Math.sin(petalAngle) * rAtY * lobe * 1.08;
      } else if (shape === 'torus') {
        // Floating 3D donut ring
        const R = 0.78;
        const r = 0.34;
        const phi = u * Math.PI * 2 * 13;
        const psi = (i * 0.6180339887) * Math.PI * 2;
        x = (R + r * Math.cos(phi)) * Math.cos(psi);
        y = r * Math.sin(phi) * 1.15;
        z = (R + r * Math.cos(phi)) * Math.sin(psi);
      } else if (shape === 'orbit') {
        // Core sphere + 2 tilted orbital rings
        if (i < count * 0.35) {
          const coreScale = 0.48;
          x *= coreScale;
          y *= coreScale;
          z *= coreScale;
        } else if (i < count * 0.68) {
          const a = ((i - count * 0.35) / (count * 0.33)) * Math.PI * 2;
          x = Math.cos(a) * 1.02;
          y = Math.sin(a) * 0.42;
          z = Math.sin(a) * 0.92;
        } else {
          const a = ((i - count * 0.68) / (count * 0.32)) * Math.PI * 2;
          x = Math.cos(a) * 0.96;
          y = -Math.sin(a) * 0.56;
          z = Math.sin(a) * 0.82;
        }
      } else if (shape === 'wave') {
        // Morphing undulating harmonic ribbon sphere
        const ripple = 1 + 0.24 * Math.sin(ySphere * 4.5 + theta * 2);
        x = Math.cos(theta) * rAtY * ripple;
        y = ySphere * 0.88 + 0.16 * Math.cos(theta * 3);
        z = Math.sin(theta) * rAtY * ripple;
      } else if (shape === 'star') {
        // Twinkling 8-ray starburst
        const ray = 0.48 + 0.68 * Math.pow(Math.abs(Math.cos(4 * theta)), 1.6);
        x = Math.cos(theta) * rAtY * ray * 1.08;
        y = ySphere * (0.45 + 0.62 * Math.pow(Math.abs(Math.sin(4 * theta + ySphere * 2)), 1.4));
        z = Math.sin(theta) * rAtY * ray * 1.08;
      } else if (shape === 'cube') {
        // Rounded cube lattice
        const m = Math.max(Math.abs(x), Math.abs(y), Math.abs(z), 0.25);
        const cubeFactor = 0.72 / m;
        const blend = 0.78;
        x = (x * cubeFactor) * blend + x * (1 - blend);
        y = (y * cubeFactor) * blend + y * (1 - blend);
        z = (z * cubeFactor) * blend + z * (1 - blend);
      }

      pts.push({ x, y, z, phase, size, mix });
    }
    return pts;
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
    const doc = global.document;
    if (!doc) return null;

    closeVoicePicker();

    const loc = resolveLocale(locale);
    const isEn = loc === 'en';
    const fallbackAccent = resolveAccentHex(accentColor);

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

    // Animated 8-shape particle & cross-fading palette state
    const PARTICLE_COUNT = 160;
    const shapeCache = new Map();
    const getShapePoints = (shape) => {
      if (!shapeCache.has(shape)) shapeCache.set(shape, buildShapeParticles(shape, PARTICLE_COUNT));
      return shapeCache.get(shape);
    };

    const currentPts = getShapePoints(initialVoice.shape).map((p) => ({ ...p }));
    let targetPts = getShapePoints(initialVoice.shape);

    const initPrim = hexToRgb(initialVoice.palette?.primary || fallbackAccent);
    const initSec = hexToRgb(initialVoice.palette?.secondary || fallbackAccent);
    const curPrim = { ...initPrim };
    const curSec = { ...initSec };
    let targetPrim = { ...initPrim };
    let targetSec = { ...initSec };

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
      const morphRate = 0.14;
      for (let i = 0; i < currentPts.length; i += 1) {
        const cur = currentPts[i];
        const tgt = targetPts[i] || cur;
        cur.x += (tgt.x - cur.x) * morphRate;
        cur.y += (tgt.y - cur.y) * morphRate;
        cur.z += (tgt.z - cur.z) * morphRate;
      }
      curPrim.r += (targetPrim.r - curPrim.r) * 0.16;
      curPrim.g += (targetPrim.g - curPrim.g) * 0.16;
      curPrim.b += (targetPrim.b - curPrim.b) * 0.16;
      curSec.r += (targetSec.r - curSec.r) * 0.16;
      curSec.g += (targetSec.g - curSec.g) * 0.16;
      curSec.b += (targetSec.b - curSec.b) * 0.16;

      if (ctx2d) {
        const w = canvas.width;
        const h = canvas.height;
        const cx = w * 0.5;
        const cy = h * 0.5;
        audioAmp += (targetAmp - audioAmp) * 0.2;

        ctx2d.clearRect(0, 0, w, h);

        const pr = Math.round(curPrim.r);
        const pg = Math.round(curPrim.g);
        const pb = Math.round(curPrim.b);
        const sr = Math.round(curSec.r);
        const sg = Math.round(curSec.g);
        const sb = Math.round(curSec.b);

        // Ambient voice-tinted glow
        if (typeof ctx2d.createRadialGradient === 'function') {
          const glowR = 116 + audioAmp * 36;
          const grad = ctx2d.createRadialGradient(cx, cy, 10, cx, cy, glowR);
          grad.addColorStop(0, `rgba(${sr}, ${sg}, ${sb}, ${(0.34 + audioAmp * 0.30).toFixed(3)})`);
          grad.addColorStop(0.55, `rgba(${pr}, ${pg}, ${pb}, ${(0.16 + audioAmp * 0.16).toFixed(3)})`);
          grad.addColorStop(1, `rgba(${pr}, ${pg}, ${pb}, 0)`);
          ctx2d.fillStyle = grad;
          ctx2d.beginPath();
          ctx2d.arc(cx, cy, glowR, 0, Math.PI * 2);
          ctx2d.fill();
        }

        const t = (Number(ts) || Date.now()) * 0.0012;
        const rotSpeed = v.shape === 'orbit' || v.shape === 'star' ? 0.68 : 0.52;
        const baseR = 82 + Math.sin(t * 1.5) * 3 + audioAmp * 22;
        const cosY = Math.cos(t * rotSpeed);
        const sinY = Math.sin(t * rotSpeed);
        const tilt = v.shape === 'torus' || v.shape === 'orbit' ? 0.36 : 0.18;
        const cosX = Math.cos(tilt);
        const sinX = Math.sin(tilt);

        const projected = currentPts.map((p) => {
          const rx = p.x * cosY - p.z * sinY;
          const rz0 = p.x * sinY + p.z * cosY;
          const ry = p.y * cosX - rz0 * sinX;
          const rz = p.y * sinX + rz0 * cosX;
          const wavePulse = v.shape === 'wave'
            ? Math.sin(t * 3.1 + p.phase) * (0.08 + audioAmp * 0.18)
            : Math.sin(t * 2.4 + p.phase) * (0.04 + audioAmp * 0.16);
          const pulse = 1 + wavePulse;
          const scale = 1 / (2.6 - rz * 0.72);
          const cr = Math.round(pr + (sr - pr) * p.mix);
          const cg = Math.round(pg + (sg - pg) * p.mix);
          const cb = Math.round(pb + (sb - pb) * p.mix);
          return {
            px: cx + rx * baseR * pulse * scale * 2.08,
            py: cy + ry * baseR * pulse * scale * 2.08,
            z: rz,
            r: Math.max(1.1, p.size * scale * 1.9 * (1 + audioAmp * 0.36)),
            alpha: Math.max(0.20, Math.min(0.98, 0.45 + (rz + 1) * 0.27 + audioAmp * 0.22)),
            cr,
            cg,
            cb,
          };
        }).sort((a, b) => a.z - b.z);

        for (const pt of projected) {
          ctx2d.fillStyle = `rgba(${pt.cr}, ${pt.cg}, ${pt.cb}, ${pt.alpha.toFixed(3)})`;
          ctx2d.beginPath();
          ctx2d.arc(pt.px, pt.py, pt.r, 0, Math.PI * 2);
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

      const primaryHex = v.palette?.primary || fallbackAccent;
      const secondaryHex = v.palette?.secondary || primaryHex;
      const glowColor = v.palette?.glow || 'rgba(136, 92, 245, 0.28)';

      targetPts = getShapePoints(v.shape || 'sphere');
      targetPrim = hexToRgb(primaryHex);
      targetSec = hexToRgb(secondaryHex);

      if (canvas.dataset) {
        canvas.dataset.voiceKey = v.key;
        canvas.dataset.voiceShape = v.shape || 'sphere';
      }
      canvas.setAttribute?.('data-voice-key', v.key);
      canvas.setAttribute?.('data-voice-shape', v.shape || 'sphere');

      modal.style?.setProperty?.('--vp-accent', primaryHex);
      modal.style?.setProperty?.('--vp-glow', glowColor);

      dotBtns.forEach((dot, idx) => {
        const isSel = idx === selectedIdx;
        dot.setAttribute('aria-selected', String(isSel));
        if (dot.style) {
          dot.style.background = isSel ? primaryHex : '';
        }
      });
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
    openVoicePicker,
    closeVoicePicker,
  });
})(globalThis);
