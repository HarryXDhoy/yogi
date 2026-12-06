// Antigravity-Style Voice Picker Modal with Animated Dotted-Particle <canvas> Orb & Cached Preview (v2.7.0).
(function initYogiVoicePicker(global) {
  const VOICE_CATALOG = Object.freeze([
    Object.freeze({
      key: 'gentle',
      openaiVoice: 'marin',
      nameKo: '마린',
      nameEn: 'Marin',
      captionKo: '차분하고 또렷한',
      captionEn: 'Clear & gentle',
    }),
    Object.freeze({
      key: 'calm',
      openaiVoice: 'cedar',
      nameKo: '시더',
      nameEn: 'Cedar',
      captionKo: '안정적이고 차분한',
      captionEn: 'Calm & steady',
    }),
    Object.freeze({
      key: 'bright',
      openaiVoice: 'coral',
      nameKo: '코랄',
      nameEn: 'Coral',
      captionKo: '밝고 활기찬',
      captionEn: 'Bright & upbeat',
    }),
    Object.freeze({
      key: 'warm',
      openaiVoice: 'ash',
      nameKo: '애쉬',
      nameEn: 'Ash',
      captionKo: '따뜻하고 친근한',
      captionEn: 'Warm & conversational',
    }),
    Object.freeze({
      key: 'sage',
      openaiVoice: 'sage',
      nameKo: '세이지',
      nameEn: 'Sage',
      captionKo: '명료하고 지적인',
      captionEn: 'Crisp & thoughtful',
    }),
    Object.freeze({
      key: 'verse',
      openaiVoice: 'verse',
      nameKo: '버스',
      nameEn: 'Verse',
      captionKo: '자연스럽고 부드러운',
      captionEn: 'Natural & expressive',
    }),
    Object.freeze({
      key: 'shimmer',
      openaiVoice: 'shimmer',
      nameKo: '시머',
      nameEn: 'Shimmer',
      captionKo: '산뜻하고 경쾌한',
      captionEn: 'Light & lively',
    }),
    Object.freeze({
      key: 'alloy',
      openaiVoice: 'alloy',
      nameKo: '알로이',
      nameEn: 'Alloy',
      captionKo: '균형 잡힌 기본',
      captionEn: 'Balanced & neutral',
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

  function buildOrbParticles(count = 150) {
    const pts = [];
    const goldenAngle = Math.PI * (3 - Math.sqrt(5));
    for (let i = 0; i < count; i += 1) {
      const y = 1 - (i / Math.max(1, count - 1)) * 2;
      const radiusAtY = Math.sqrt(Math.max(0, 1 - y * y));
      const theta = goldenAngle * i;
      pts.push({
        x: Math.cos(theta) * radiusAtY,
        y,
        z: Math.sin(theta) * radiusAtY,
        phase: (i * 0.43) % (Math.PI * 2),
        size: 1.5 + (i % 4) * 0.55,
      });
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
    const accentHex = resolveAccentHex(accentColor);
    const rgb = hexToRgb(accentHex);

    let selectedIdx = VOICE_CATALOG.findIndex((v) => v.key === currentVoice || v.openaiVoice === currentVoice);
    if (selectedIdx < 0) selectedIdx = 0;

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

    // Animated glowing dotted-particle orb state
    const particles = buildOrbParticles(150);
    const ctx2d = typeof canvas.getContext === 'function' ? canvas.getContext('2d') : null;
    let orbRafId = null;
    let audioAmp = 0;
    let targetAmp = 0;
    let previewSeq = 0;
    let stopActiveAudio = null;
    let disposed = false;

    function drawOrbFrame(ts) {
      if (disposed) return;
      if (ctx2d) {
        const w = canvas.width;
        const h = canvas.height;
        const cx = w * 0.5;
        const cy = h * 0.5;
        audioAmp += (targetAmp - audioAmp) * 0.18;

        ctx2d.clearRect(0, 0, w, h);

        // Ambient accent glow
        if (typeof ctx2d.createRadialGradient === 'function') {
          const glowR = 112 + audioAmp * 34;
          const grad = ctx2d.createRadialGradient(cx, cy, 12, cx, cy, glowR);
          grad.addColorStop(0, `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${(0.28 + audioAmp * 0.28).toFixed(3)})`);
          grad.addColorStop(0.6, `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${(0.10 + audioAmp * 0.12).toFixed(3)})`);
          grad.addColorStop(1, `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, 0)`);
          ctx2d.fillStyle = grad;
          ctx2d.beginPath();
          ctx2d.arc(cx, cy, glowR, 0, Math.PI * 2);
          ctx2d.fill();
        }

        const t = (Number(ts) || Date.now()) * 0.0012;
        const baseR = 84 + Math.sin(t * 1.5) * 3 + audioAmp * 20;
        const cosRot = Math.cos(t * 0.55);
        const sinRot = Math.sin(t * 0.55);

        const projected = particles.map((p) => {
          const rx = p.x * cosRot - p.z * sinRot;
          const rz = p.x * sinRot + p.z * cosRot;
          const pulse = 1 + Math.sin(t * 2.4 + p.phase) * (0.04 + audioAmp * 0.14);
          const scale = 1 / (2.6 - rz * 0.75);
          return {
            px: cx + rx * baseR * pulse * scale * 2.1,
            py: cy + p.y * baseR * pulse * scale * 2.1,
            z: rz,
            r: Math.max(1.1, p.size * scale * 1.9 * (1 + audioAmp * 0.35)),
            alpha: Math.max(0.18, Math.min(0.98, 0.42 + (rz + 1) * 0.28 + audioAmp * 0.22)),
          };
        }).sort((a, b) => a.z - b.z);

        for (const pt of projected) {
          ctx2d.fillStyle = `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${pt.alpha.toFixed(3)})`;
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
              targetAmp = 0.45;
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
      dotBtns.forEach((dot, idx) => {
        dot.setAttribute('aria-selected', String(idx === selectedIdx));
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
