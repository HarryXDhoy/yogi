// HeyClicky Visual Execution & Teaching Layer v2.2 inside Shadow DOM:
// - Soft active viewport edge aura
// - Living Grok-Bot Cursor with 60fps rAF Cubic-Bezier + critically-damped spring physics
// - Velocity-driven body lean, eye gaze tracking, tactile click squash + ripple
// - Freeform animated SVG annotations: box, circle, underline, curved arrow, freehand strokes, ring
// - Crisp bottom-center floating dark subtitle pill + top-center Instant Takeover pill
globalThis.YogiContent = globalThis.YogiContent || {};

globalThis.YogiContent.Overlay = (() => {
  const SVG_NS = 'http://www.w3.org/2000/svg';
  const HEX_RE = /^#[0-9a-f]{6}$/i;
  const STATUS_PILL_POS_KEY = 'yogiStatusPillPos';
  const COLOR_MAP = Object.freeze({
    coral: '#ef4444',
    yogi: '#885cf5',
    obsidian: '#1b1a18',
    emerald: '#52c47c',
  });
  let activeColor = COLOR_MAP.yogi;

  let root = null;
  let auraEl = null;
  let pillEl = null;
  let pillTextEl = null;
  let takeoverBtn = null;
  let stopBtn = null;
  let ringEl = null;
  let cursorEl = null;
  let cursorAvatarEl = null;
  let cursorLabelEl = null;
  let rippleEl = null;
  let annotationSvg = null;
  let captionEl = null;
  let captionTextEl = null;

  let isDriving = false;
  let subtitlesEnabled = true;
  let explicitAnnotationCaption = false;
  let voiceSubtitleActive = false;
  let voiceSubtitleTimer = null;
  let avatarCtrl = null;
  let lastCharacterKey = '';
  let lastStatus = 'idle';
  let pendingCharacterOpts = null;
  let onInterruptCb = null;
  let onStopCb = null;

  // 60fps Cubic-Bezier + Critically-Damped Spring Cursor Physics State
  let cursorHasPlaced = false;
  let curX = 0;
  let curY = 0;
  let startX = 0;
  let startY = 0;
  let ctrl1X = 0;
  let ctrl1Y = 0;
  let ctrl2X = 0;
  let ctrl2Y = 0;
  let targetX = 0;
  let targetY = 0;
  let moveStartTs = 0;
  let moveDur = 500;
  let isMoving = false;
  let savedPillPos = null;
  let arrivalResolvers = [];

  let leanDeg = 0;
  let leanVel = 0;
  let squashStartTs = 0;
  let isSquashing = false;
  let animRafId = null;
  let lastFrameTs = 0;

  function clamp(val, min, max) {
    return Math.max(min, Math.min(max, val));
  }

  function prefersReducedMotion() {
    try {
      return Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);
    } catch {
      return false;
    }
  }

  function easeOutCubic(t) {
    return 1 - Math.pow(1 - t, 3);
  }

  function easeInOutCubic(t) {
    return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
  }

  function resolveArrivalWaiters() {
    if (!arrivalResolvers.length) return;
    const list = arrivalResolvers;
    arrivalResolvers = [];
    for (const fn of list) {
      try { fn(); } catch {}
    }
  }

  function cubicBezierAt(p0, p1, p2, p3, t) {
    const u = 1 - t;
    const uu = u * u;
    const tt = t * t;
    return uu * u * p0 + 3 * uu * t * p1 + 3 * u * tt * p2 + tt * t * p3;
  }

  function resolveStrokeColor(color, style) {
    if (color && COLOR_MAP[color]) return COLOR_MAP[color];
    if (typeof color === 'string' && HEX_RE.test(color)) return color.toLowerCase();
    if (style === 'underline') return activeColor;
    return COLOR_MAP.coral;
  }

  function resolvePoint(pt, vw, vh) {
    if (!pt) return null;
    const rawX = Array.isArray(pt) ? Number(pt[0]) : Number(pt.x);
    const rawY = Array.isArray(pt) ? Number(pt[1]) : Number(pt.y);
    if (!Number.isFinite(rawX) || !Number.isFinite(rawY)) return null;
    const isNorm = rawX >= 0 && rawX <= 1.05 && rawY >= 0 && rawY <= 1.05;
    return {
      x: isNorm ? rawX * vw : rawX,
      y: isNorm ? rawY * vh : rawY,
    };
  }

  function defaultCursorMarkup() {
    // Wrapped in .yogi-pet-living so the shared idle/running motion (ui/motion.css) applies even
    // before YogiPetRenderer mounts. The positioning/lean transforms live on .yogi-cursor and
    // .yogi-cursor-avatar, so the inner wrapper's animation never overwrites them.
    return `
      <span class="yogi-pet-living" data-pet-state="idle" style="display:inline-flex;align-items:center;justify-content:center;line-height:0;">
      <svg class="yogi-cursor-svg" viewBox="0 0 32 32" fill="none" aria-hidden="true">
        <path d="M 6.2 5.0 C 5.2 4.6 4.4 5.4 4.8 6.4 L 11.4 26.2 C 11.9 27.5 13.7 27.6 14.4 26.4 L 17.6 19.8 C 18.0 19.0 18.7 18.4 19.6 18.0 L 26.4 14.9 C 27.7 14.3 27.6 12.4 26.3 11.9 Z" fill="${activeColor}"/>
        <g data-yogi-eyes style="transform-origin: center; transition: transform 80ms ease-out;">
          <rect x="10.45" y="10.7" width="2.3" height="4.6" rx="1.15" fill="#ffffff"/>
          <rect x="14.65" y="10.7" width="2.3" height="4.6" rx="1.15" fill="#ffffff"/>
        </g>
      </svg>
      </span>
    `;
  }

  function effectiveAvatarState() {
    return isDriving ? 'running' : lastStatus;
  }

  function syncFallbackLivingState() {
    if (avatarCtrl) return;
    const wrap = cursorAvatarEl?.querySelector?.('.yogi-pet-living');
    if (wrap) wrap.dataset.petState = effectiveAvatarState() || 'idle';
  }

  function applyOverlayAccentColor(nextColor) {
    activeColor = typeof nextColor === 'string' && HEX_RE.test(nextColor) ? nextColor.toLowerCase() : COLOR_MAP.yogi;
    const hostEl = root?.host;
    const themePref = hostEl?.getAttribute?.('data-theme') || 'system';
    const darkMode = globalThis.YogiThemeSync?.resolveThemeIsDark?.(themePref) ?? false;
    const palette = globalThis.YogiThemeSync?.applyAccentTheme?.(hostEl, activeColor, { darkMode });
    const resolvedAccent = palette?.accent || activeColor;
    if (cursorEl) cursorEl.style?.setProperty?.('--gb-accent-yogi', resolvedAccent);
    if (auraEl) auraEl.style?.setProperty?.('--gb-accent-yogi', resolvedAccent);
    if (ringEl) ringEl.style.borderColor = resolvedAccent;
    if (rippleEl) rippleEl.style.borderColor = resolvedAccent;
  }

  function syncHostDrivingAttr() {
    const hostEl = root?.host || document.getElementById('yogi-v2-shadow-host');
    if (hostEl) {
      hostEl.setAttribute('data-yogi-driving', isDriving ? 'true' : 'false');
    }
  }

  function applyCursorTransforms(scaleX = 1, scaleY = 1) {
    if (cursorEl) {
      cursorEl.style.setProperty('--cx', `${curX.toFixed(1)}px`);
      cursorEl.style.setProperty('--cy', `${curY.toFixed(1)}px`);
      cursorEl.style.transform = `translate3d(${curX.toFixed(2)}px, ${curY.toFixed(2)}px, 0)`;
    }
    if (cursorAvatarEl) {
      cursorAvatarEl.style.transform = `rotate(${leanDeg.toFixed(2)}deg) scale(${scaleX.toFixed(3)}, ${scaleY.toFixed(3)})`;
    }
  }

  function computeSquashScale(now) {
    if (!isSquashing) return { sx: 1, sy: 1 };
    const elapsed = now - squashStartTs;
    const totalDur = 340;
    if (elapsed >= totalDur) {
      isSquashing = false;
      return { sx: 1, sy: 1 };
    }
    if (elapsed < 90) {
      // Press down: 1.0 -> (0.84, 1.08)
      const p = elapsed / 90;
      const e = easeOutCubic(p);
      return {
        sx: 1 + (0.84 - 1) * e,
        sy: 1 + (1.08 - 1) * e,
      };
    }
    if (elapsed < 210) {
      // Spring overshoot: (0.84, 1.08) -> (1.06, 0.96)
      const p = (elapsed - 90) / 120;
      const e = easeOutCubic(p);
      return {
        sx: 0.84 + (1.06 - 0.84) * e,
        sy: 1.08 + (0.96 - 1.08) * e,
      };
    }
    // Settle: (1.06, 0.96) -> (1.0, 1.0)
    const p = (elapsed - 210) / 130;
    const e = easeOutCubic(p);
    return {
      sx: 1.06 + (1 - 1.06) * e,
      sy: 0.96 + (1 - 0.96) * e,
    };
  }

  function stopAnimLoop() {
    if (animRafId !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(animRafId);
    }
    animRafId = null;
  }

  function stepCursorPhysics(now) {
    animRafId = null;
    const dt = lastFrameTs ? clamp((now - lastFrameTs) / 1000, 0.004, 0.05) : 0.016;
    lastFrameTs = now;

    let vx = 0;
    let vy = 0;

    if (isMoving) {
      const elapsed = now - moveStartTs;
      const rawT = moveDur <= 0 ? 1 : clamp(elapsed / moveDur, 0, 1);
      const t = easeInOutCubic(rawT);
      const nextX = cubicBezierAt(startX, ctrl1X, ctrl2X, targetX, t);
      const nextY = cubicBezierAt(startY, ctrl1Y, ctrl2Y, targetY, t);
      vx = (nextX - curX) / Math.max(dt * 60, 0.25);
      vy = (nextY - curY) / Math.max(dt * 60, 0.25);
      curX = nextX;
      curY = nextY;

      if (rawT >= 1) {
        curX = targetX;
        curY = targetY;
        isMoving = false;
        avatarCtrl?.setGaze?.(0, 0);
        resolveArrivalWaiters();
      } else {
        const speed = Math.hypot(vx, vy);
        if (speed > 0.2) {
          avatarCtrl?.setGaze?.(clamp(vx / 14, -1, 1), clamp(vy / 14, -1, 1));
        }
      }
    }

    // Critically-damped spring for body lean toward velocity
    const targetLean = isMoving ? clamp(vx * 0.35, -12, 12) : 0;
    const stiffness = 240;
    const damping = 2 * Math.sqrt(stiffness); // ~31.0 (critical damping)
    const accel = stiffness * (targetLean - leanDeg) - damping * leanVel;
    leanVel += accel * dt;
    leanDeg += leanVel * dt;

    const { sx, sy } = computeSquashScale(now);
    applyCursorTransforms(sx, sy);

    const leanSettled = !isMoving && Math.abs(leanDeg) < 0.08 && Math.abs(leanVel) < 0.25;
    if (isMoving || isSquashing || !leanSettled) {
      animRafId = requestAnimationFrame(stepCursorPhysics);
    } else {
      leanDeg = 0;
      leanVel = 0;
      lastFrameTs = 0;
      applyCursorTransforms(1, 1);
    }
  }

  function ensureAnimLoop() {
    if (animRafId !== null || typeof requestAnimationFrame !== 'function') return;
    lastFrameTs = 0;
    animRafId = requestAnimationFrame(stepCursorPhysics);
  }

  function clearPillDraggedPosition(el) {
    if (!el) return;
    delete el.dataset.dragged;
    delete el.dataset.dragging;
    el.removeAttribute?.('data-dragged');
    el.removeAttribute?.('data-dragging');
    el.style.left = '';
    el.style.top = '';
    el.style.right = '';
    el.style.bottom = '';
    el.style.transform = '';
  }

  function applySavedPillPosition(el, pos = savedPillPos) {
    if (!el || !pos || !Number.isFinite(pos.xRatio) || !Number.isFinite(pos.yRatio)) return;
    if (el === captionEl && captionEl.dataset.mode === 'voice') return;
    const vw = window.innerWidth || 1200;
    const vh = window.innerHeight || 900;
    const rect = typeof el.getBoundingClientRect === 'function' ? el.getBoundingClientRect() : null;
    const w = Math.max(120, Math.round(rect?.width || 280));
    const h = Math.max(32, Math.round(rect?.height || 40));
    const maxLeft = Math.max(8, vw - w - 8);
    const maxTop = Math.max(8, vh - h - 8);
    const x = clamp(Math.round(pos.xRatio * Math.max(1, vw - w)), 8, maxLeft);
    let y = clamp(Math.round(pos.yRatio * Math.max(1, vh - h)), 8, maxTop);
    if (el === captionEl && captionEl.dataset.mode !== 'voice' && pillEl?.dataset?.visible === 'true') {
      const pillRect = typeof pillEl.getBoundingClientRect === 'function' ? pillEl.getBoundingClientRect() : null;
      const parsedPillTop = parseFloat(pillEl.style.top);
      const pillH = Math.max(32, Math.round(pillRect?.height || 40));
      const pillTop = Number.isFinite(parsedPillTop)
        ? Math.round(parsedPillTop)
        : (Number.isFinite(pillRect?.top) && pillRect.height > 0 ? Math.round(pillRect.top) : y);
      const belowY = Math.round(pillTop + pillH + 8);
      const aboveY = Math.round(pillTop - h - 8);
      if (belowY <= maxTop) {
        y = clamp(belowY, 8, maxTop);
      } else if (aboveY >= 8) {
        y = clamp(aboveY, 8, maxTop);
      } else {
        y = clamp(belowY, 8, maxTop);
      }
    }
    el.dataset.dragged = 'true';
    el.setAttribute?.('data-dragged', 'true');
    el.style.right = 'auto';
    el.style.bottom = 'auto';
    el.style.transform = 'none';
    el.style.left = `${x}px`;
    el.style.top = `${y}px`;
  }

  function clampDraggedPillToViewport(el) {
    if (!el || el.dataset.dragged !== 'true') return;
    if (el === captionEl && captionEl.dataset.mode === 'voice') return;
    const vw = window.innerWidth || 1200;
    const vh = window.innerHeight || 900;
    const rect = typeof el.getBoundingClientRect === 'function' ? el.getBoundingClientRect() : null;
    const w = Math.max(80, Math.round(rect?.width || 240));
    const h = Math.max(28, Math.round(rect?.height || 40));
    const curLeft = parseFloat(el.style.left);
    const curTop = parseFloat(el.style.top);
    if (Number.isFinite(curLeft) && Number.isFinite(curTop)) {
      el.style.left = `${clamp(Math.round(curLeft), 8, Math.max(8, vw - w - 8))}px`;
      el.style.top = `${clamp(Math.round(curTop), 8, Math.max(8, vh - h - 8))}px`;
    } else if (savedPillPos) {
      applySavedPillPosition(el, savedPillPos);
    }
  }

  function attachStatusPillDrag(el, { isVoiceBlocked = false } = {}) {
    if (!el) return;
    let dragState = null;

    el.addEventListener?.('pointerdown', (e) => {
      if (isVoiceBlocked && el.dataset.mode === 'voice') return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      if (e.target?.closest?.('button')) return;
      const rect = typeof el.getBoundingClientRect === 'function'
        ? el.getBoundingClientRect()
        : { left: Math.round(((window.innerWidth || 1200) - 280) / 2), top: 14, width: 280, height: 40 };
      const vw = window.innerWidth || 1200;
      const vh = window.innerHeight || 900;
      const w = Math.max(80, Math.round(rect.width || 280));
      const h = Math.max(28, Math.round(rect.height || 40));
      const startLeft = clamp(Math.round(rect.left), 8, Math.max(8, vw - w - 8));
      const startTop = clamp(Math.round(rect.top), 8, Math.max(8, vh - h - 8));
      dragState = {
        pointerId: e.pointerId,
        startClientX: e.clientX,
        startClientY: e.clientY,
        startLeft,
        startTop,
        width: w,
        height: h,
        moved: false,
      };
      el.dataset.dragging = 'true';
      el.setAttribute?.('data-dragging', 'true');
      try { el.setPointerCapture?.(e.pointerId); } catch {}
    });

    el.addEventListener?.('pointermove', (e) => {
      if (!dragState) return;
      const dx = e.clientX - dragState.startClientX;
      const dy = e.clientY - dragState.startClientY;
      if (!dragState.moved && Math.hypot(dx, dy) < 2) return;
      dragState.moved = true;
      const vw = window.innerWidth || 1200;
      const vh = window.innerHeight || 900;
      const nextLeft = clamp(Math.round(dragState.startLeft + dx), 8, Math.max(8, vw - dragState.width - 8));
      const nextTop = clamp(Math.round(dragState.startTop + dy), 8, Math.max(8, vh - dragState.height - 8));
      dragState.lastLeft = nextLeft;
      dragState.lastTop = nextTop;
      el.dataset.dragged = 'true';
      el.setAttribute?.('data-dragged', 'true');
      el.style.right = 'auto';
      el.style.bottom = 'auto';
      el.style.transform = 'none';
      el.style.left = `${nextLeft}px`;
      el.style.top = `${nextTop}px`;
    });

    const endDrag = (e) => {
      if (!dragState) return;
      const finished = dragState;
      dragState = null;
      delete el.dataset.dragging;
      el.removeAttribute?.('data-dragging');
      try {
        if (finished.pointerId !== undefined) el.releasePointerCapture?.(finished.pointerId);
      } catch {}
      if (finished.moved && Number.isFinite(finished.lastLeft) && Number.isFinite(finished.lastTop)) {
        const vw = window.innerWidth || 1200;
        const vh = window.innerHeight || 900;
        const xRatio = clamp(finished.lastLeft / Math.max(1, vw - finished.width), 0, 1);
        const yRatio = clamp(finished.lastTop / Math.max(1, vh - finished.height), 0, 1);
        savedPillPos = { xRatio, yRatio };
        globalThis.chrome?.storage?.local?.set?.({ [STATUS_PILL_POS_KEY]: savedPillPos })?.catch?.(() => {});
        if (el === pillEl && captionEl?.dataset?.visible === 'true' && captionEl.dataset.mode !== 'voice') {
          applySavedPillPosition(captionEl, savedPillPos);
        }
      }
      void e;
    };

    el.addEventListener?.('pointerup', endDrag);
    el.addEventListener?.('pointercancel', endDrag);

    el.addEventListener?.('dblclick', (e) => {
      if (isVoiceBlocked && el.dataset.mode === 'voice') return;
      if (e.target?.closest?.('button')) return;
      savedPillPos = null;
      clearPillDraggedPosition(pillEl);
      if (captionEl && captionEl.dataset.mode !== 'voice') {
        clearPillDraggedPosition(captionEl);
      }
      globalThis.chrome?.storage?.local?.remove?.(STATUS_PILL_POS_KEY)?.catch?.(() => {});
    });
  }

  function mount(shadowRoot, { onInterrupt, onStop }) {
    root = shadowRoot;
    onInterruptCb = onInterrupt;
    onStopCb = onStop;

    auraEl = document.createElement('div');
    auraEl.className = 'yogi-aura';

    pillEl = document.createElement('div');
    pillEl.className = 'yogi-takeover-pill yogi-driving-pill';
    pillEl.dataset.statusPill = 'true';
    pillEl.setAttribute?.('data-status-pill', 'true');
    pillEl.innerHTML = `
      <span class="pk-live-dot" data-live="true" aria-hidden="true"></span>
      <span class="gb-dots"><i></i><i></i><i></i></span>
      <span class="yogi-takeover-text">요기가 작업 중 · Esc 또는 중지 버튼으로 바로 멈춤</span>
      <button type="button" class="gb-btn gb-btn-sm gb-btn-secondary" data-action="takeover">내가 할게요</button>
      <button type="button" class="gb-btn gb-btn-sm gb-btn-danger" data-action="stop">중지</button>
    `;
    pillTextEl = pillEl.querySelector('.yogi-takeover-text');
    takeoverBtn = pillEl.querySelector('[data-action="takeover"]');
    stopBtn = pillEl.querySelector('[data-action="stop"]');

    takeoverBtn.addEventListener('click', () => onInterruptCb?.('takeover_button'));
    stopBtn.addEventListener('click', () => onStopCb?.());

    ringEl = document.createElement('div');
    ringEl.className = 'yogi-target-ring';

    // Animated HeyClicky Freeform Hand-Drawn SVG Annotation Layer
    annotationSvg = document.createElementNS(SVG_NS, 'svg');
    annotationSvg.setAttribute('class', 'yogi-annotation-layer');
    annotationSvg.setAttribute('aria-hidden', 'true');

    // Crisp Floating Top-Center Status Pill (Voice subtitles switch to bottom-center via data-mode="voice")
    captionEl = document.createElement('div');
    captionEl.className = 'yogi-caption-pill';
    captionEl.innerHTML = `
      <span class="yogi-caption-dot" aria-hidden="true"></span>
      <span class="yogi-caption-text"></span>
      <button type="button" class="yogi-caption-close" aria-label="Close">×</button>
    `;
    captionTextEl = captionEl.querySelector('.yogi-caption-text');
    captionEl.querySelector('.yogi-caption-close').addEventListener('click', () => {
      hideVoiceSubtitle();
      clearAnnotations();
    });

    attachStatusPillDrag(pillEl, { isVoiceBlocked: false });
    attachStatusPillDrag(captionEl, { isVoiceBlocked: true });

    Promise.resolve()
      .then(() => globalThis.chrome?.storage?.local?.get?.([STATUS_PILL_POS_KEY]))
      .then((res) => {
        const pos = res?.[STATUS_PILL_POS_KEY];
        if (pos && Number.isFinite(pos.xRatio) && Number.isFinite(pos.yRatio)) {
          savedPillPos = {
            xRatio: clamp(pos.xRatio, 0, 1),
            yRatio: clamp(pos.yRatio, 0, 1),
          };
          applySavedPillPosition(pillEl, savedPillPos);
          if (captionEl?.dataset?.visible === 'true' && captionEl.dataset.mode !== 'voice') {
            applySavedPillPosition(captionEl, savedPillPos);
          }
        }
      })
      .catch(() => {});

    window.addEventListener?.('resize', () => {
      clampDraggedPillToViewport(pillEl);
      clampDraggedPillToViewport(captionEl);
    });

    // High-visibility Customizable Living Yogi Cursor
    cursorEl = document.createElement('div');
    cursorEl.className = 'yogi-cursor';
    cursorEl.innerHTML = `
      <span class="yogi-cursor-ripple"></span>
      <span class="yogi-cursor-avatar">${defaultCursorMarkup()}</span>
      <span class="yogi-cursor-label" hidden></span>
    `;
    rippleEl = cursorEl.querySelector('.yogi-cursor-ripple');
    cursorAvatarEl = cursorEl.querySelector('.yogi-cursor-avatar');
    cursorLabelEl = cursorEl.querySelector('.yogi-cursor-label');

    root.append(auraEl, annotationSvg, ringEl, cursorEl, pillEl, captionEl);
    syncHostDrivingAttr();
    applyOverlayAccentColor(activeColor);
    if (pendingCharacterOpts) {
      const opts = pendingCharacterOpts;
      pendingCharacterOpts = null;
      setCharacter(opts);
    }

    // Esc key immediately pauses execution cleanly (mouse movement never interrupts)
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        if (isDriving) onInterruptCb?.('escape');
        else {
          hideVoiceSubtitle();
          clearAnnotations();
        }
      }
    }, true);
  }

  function syncCursorSvgClass() {
    const svg = cursorAvatarEl?.querySelector?.('svg');
    if (svg) svg.classList.add('yogi-cursor-svg');
  }

  function setCharacter({ character = null, customPet = null, isProOrMax = false, status = 'idle' } = {}) {
    lastStatus = status || lastStatus;
    if (!cursorAvatarEl || !globalThis.YogiPetRenderer) {
      pendingCharacterOpts = { character, customPet, isProOrMax, status: lastStatus };
      return;
    }
    const normalized = globalThis.YogiPetRenderer.normalizeCharacter(character || {}, { isProOrMax });
    const usePet = Boolean(isProOrMax && normalized.useCustomPet && customPet?.dataUrl);
    const key = JSON.stringify({
      shape: normalized.shape,
      color: normalized.color,
      eyes: normalized.eyes,
      accessory: normalized.accessory,
      usePet,
      petId: usePet ? (customPet?.id || 'custom') : null,
      slot: character && Number.isInteger(character.slot) ? character.slot : null,
      pro: Boolean(isProOrMax),
    });
    if (key === lastCharacterKey && avatarCtrl) {
      avatarCtrl.setState(effectiveAvatarState());
      syncCursorSvgClass();
      applyOverlayAccentColor(normalized.color);
      return;
    }
    lastCharacterKey = key;
    avatarCtrl?.destroy();
    avatarCtrl = globalThis.YogiPetRenderer.mountAvatar(cursorAvatarEl, {
      character: normalized,
      customPet: usePet ? customPet : null,
      size: usePet ? 42 : 34,
      state: effectiveAvatarState(),
      isProOrMax,
      interactive: true,
    });
    syncCursorSvgClass();
    if (cursorEl) {
      cursorEl.dataset.teammateShape = normalized.shape;
      cursorEl.dataset.teammateColor = normalized.color;
    }
    applyOverlayAccentColor(normalized.color);
  }

  function setSubtitlesEnabled(val) {
    subtitlesEnabled = val !== false;
    if (!subtitlesEnabled && !explicitAnnotationCaption && !voiceSubtitleActive && captionEl) {
      captionEl.dataset.visible = 'false';
    }
  }

  function updateLocale(locale) {
    const i18n = globalThis.YogiI18n;
    if (!pillTextEl || !i18n) return;
    pillTextEl.textContent = i18n.t(locale, 'takeoverBanner');
    takeoverBtn.textContent = i18n.t(locale, 'takeOver');
    stopBtn.textContent = i18n.t(locale, 'stop');
  }

  function setDriving(active, liveStatusText = '') {
    isDriving = Boolean(active);
    syncHostDrivingAttr();
    if (auraEl) auraEl.dataset.active = isDriving ? 'true' : 'false';
    if (pillEl) pillEl.dataset.visible = isDriving ? 'true' : 'false';
    avatarCtrl?.setState(effectiveAvatarState());
    syncFallbackLivingState();
    syncCursorSvgClass();

    if (isDriving) {
      if (pillEl && savedPillPos) {
        applySavedPillPosition(pillEl, savedPillPos);
        if (captionEl?.dataset?.visible === 'true' && captionEl.dataset.mode !== 'voice') {
          applySavedPillPosition(captionEl, savedPillPos);
        }
      }
      if (subtitlesEnabled && liveStatusText && !voiceSubtitleActive) {
        showCaption(liveStatusText, { isExplicitAnnotation: false });
      }
    } else {
      hideCursor();
      // Preserve explicit annotate() captions and live voice subtitles! Only clear automatic live-narration captions when idle
      if (!explicitAnnotationCaption && !voiceSubtitleActive && captionEl) {
        captionEl.dataset.visible = 'false';
      }
    }
  }

  function moveCursor(x, y, label = '') {
    if (!cursorEl) return;
    const vw = window.innerWidth || 1200;
    const vh = window.innerHeight || 900;
    const destX = clamp(Math.round(x), 4, vw - 24);
    const destY = clamp(Math.round(y), 4, vh - 24);

    cursorEl.dataset.visible = 'true';

    const cleanLabel = String(label || '').trim();
    let labelW = Math.min(360, Math.max(120, vw - 48));
    let labelH = 96;
    if (cleanLabel) {
      cursorLabelEl.textContent = cleanLabel;
      cursorLabelEl.hidden = false;
      const measured = typeof cursorLabelEl.getBoundingClientRect === 'function'
        ? cursorLabelEl.getBoundingClientRect()
        : null;
      if (measured && measured.width > 0) {
        labelW = Math.min(Math.max(measured.width, 60), Math.min(360, Math.max(120, vw - 48)));
      }
      if (measured && measured.height > 0) {
        labelH = Math.max(measured.height, 34);
      }
      if (subtitlesEnabled && isDriving && !explicitAnnotationCaption && !voiceSubtitleActive) {
        showCaption(cleanLabel, { isExplicitAnnotation: false });
      }
    } else {
      cursorLabelEl.hidden = true;
    }

    const flipX = String(destX + 30 + labelW > vw - 16);
    const flipY = String(destY + 24 + labelH > vh - 16);
    cursorEl.dataset.flipX = flipX;
    cursorEl.dataset.flipY = flipY;
    cursorEl.setAttribute?.('data-flip-x', flipX);
    cursorEl.setAttribute?.('data-flip-y', flipY);

    if (!cursorHasPlaced) {
      cursorHasPlaced = true;
      curX = clamp(destX + (destX > vw * 0.5 ? -90 : 90), 12, vw - 32);
      curY = clamp(destY + 64, 12, vh - 32);
      applyCursorTransforms(1, 1);
    }

    if (prefersReducedMotion() || typeof requestAnimationFrame !== 'function') {
      isMoving = false;
      moveDur = 0;
      curX = destX;
      curY = destY;
      targetX = destX;
      targetY = destY;
      leanDeg = 0;
      leanVel = 0;
      avatarCtrl?.setGaze?.(0, 0);
      applyCursorTransforms(1, 1);
      resolveArrivalWaiters();
      return;
    }

    const dx = destX - curX;
    const dy = destY - curY;
    const dist = Math.hypot(dx, dy);

    if (dist < 1.5) {
      isMoving = false;
      moveDur = 500;
      curX = destX;
      curY = destY;
      targetX = destX;
      targetY = destY;
      applyCursorTransforms(1, 1);
      resolveArrivalWaiters();
      return;
    }

    startX = curX;
    startY = curY;
    targetX = destX;
    targetY = destY;
    moveDur = clamp(Math.round(460 + dist * 0.45), 500, 920);
    moveStartTs = performance.now();
    isMoving = true;

    // Perpendicular Bezier arc offset (18..72px) for natural hand-like sweep
    const controlOffset = clamp(dist * 0.14, 18, 72);
    const invDist = 1 / dist;
    const nx = -dy * invDist;
    const ny = dx * invDist;
    const arcSign = ny < 0 || (Math.abs(ny) < 0.15 && nx < 0) ? 1 : -1;

    ctrl1X = startX + dx * 0.28 + nx * controlOffset * arcSign;
    ctrl1Y = startY + dy * 0.28 + ny * controlOffset * arcSign;
    ctrl2X = startX + dx * 0.72 + nx * (controlOffset * 0.55) * arcSign;
    ctrl2Y = startY + dy * 0.72 + ny * (controlOffset * 0.55) * arcSign;

    avatarCtrl?.setGaze?.(clamp(dx * invDist, -1, 1), clamp(dy * invDist, -1, 1));
    ensureAnimLoop();
  }

  function highlightRect(rect, label = '') {
    if (!rect || !ringEl || !cursorEl) return;
    ringEl.style.left = `${Math.max(0, Math.round(rect.left - 4))}px`;
    ringEl.style.top = `${Math.max(0, Math.round(rect.top - 4))}px`;
    ringEl.style.width = `${Math.round(rect.width + 8)}px`;
    ringEl.style.height = `${Math.round(rect.height + 8)}px`;
    ringEl.dataset.visible = 'true';

    moveCursor(rect.left + rect.width / 2, rect.top + rect.height / 2, label);
  }

  function buildSketchBoxPath(rect) {
    const pad = 6;
    const x1 = Math.max(4, rect.left - pad);
    const y1 = Math.max(4, rect.top - pad);
    const x2 = Math.min((window.innerWidth || 1200) - 4, rect.left + rect.width + pad);
    const y2 = Math.min((window.innerHeight || 900) - 4, rect.top + rect.height + pad);
    const mx = (x1 + x2) / 2;
    const my = (y1 + y2) / 2;
    return [
      `M ${x1 + 4} ${y1 + 1}`,
      `Q ${mx} ${y1 - 2.5}, ${x2 - 2} ${y1 + 2}`,
      `Q ${x2 + 2.5} ${my}, ${x2 - 1} ${y2 - 2}`,
      `Q ${mx} ${y2 + 2.5}, ${x1 + 2} ${y2 - 1}`,
      `Q ${x1 - 2.5} ${my}, ${x1 + 6} ${y1 - 1}`,
    ].join(' ');
  }

  function buildSketchCirclePath(rect) {
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const rx = Math.max(18, rect.width / 2 + 10);
    const ry = Math.max(14, rect.height / 2 + 8);
    const pts = [];
    const steps = 28;
    for (let i = 0; i <= steps; i++) {
      const a = (i / steps) * Math.PI * 2 + 0.15;
      const wobble = 1 + Math.sin(a * 3) * 0.03;
      const px = cx + Math.cos(a) * rx * wobble;
      const py = cy + Math.sin(a) * ry * wobble;
      pts.push(`${i === 0 ? 'M' : 'L'} ${px.toFixed(1)} ${py.toFixed(1)}`);
    }
    return pts.join(' ');
  }

  function buildSketchUnderlinePath(rect) {
    const x1 = Math.max(4, rect.left - 2);
    const x2 = Math.min((window.innerWidth || 1200) - 4, rect.left + rect.width + 2);
    const y = Math.min((window.innerHeight || 900) - 6, rect.top + rect.height + 4);
    const mx = (x1 + x2) / 2;
    return `M ${x1} ${y + 1.5} Q ${x1 + (x2 - x1) * 0.28} ${y - 2.5}, ${mx} ${y + 0.5} T ${x2} ${y - 1}`;
  }

  function buildSketchArrowPaths(from, to) {
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const mx = (from.x + to.x) / 2 - dy * 0.14;
    const my = (from.y + to.y) / 2 + dx * 0.14;
    const shaft = `M ${from.x.toFixed(1)} ${from.y.toFixed(1)} Q ${mx.toFixed(1)} ${my.toFixed(1)}, ${to.x.toFixed(1)} ${to.y.toFixed(1)}`;
    const angle = Math.atan2(to.y - my, to.x - mx);
    const headLen = 14;
    const x1 = to.x - headLen * Math.cos(angle - 0.45);
    const y1 = to.y - headLen * Math.sin(angle - 0.45);
    const x2 = to.x - headLen * Math.cos(angle + 0.45);
    const y2 = to.y - headLen * Math.sin(angle + 0.45);
    const head = `M ${x1.toFixed(1)} ${y1.toFixed(1)} L ${to.x.toFixed(1)} ${to.y.toFixed(1)} L ${x2.toFixed(1)} ${y2.toFixed(1)}`;
    return [shaft, head];
  }

  function buildFreehandPath(stroke, vw, vh) {
    const resolved = (Array.isArray(stroke) ? stroke : [])
      .map((p) => resolvePoint(p, vw, vh))
      .filter(Boolean);
    if (resolved.length < 2) return null;
    const cmds = [`M ${resolved[0].x.toFixed(1)} ${resolved[0].y.toFixed(1)}`];
    for (let i = 1; i < resolved.length - 1; i++) {
      const midX = (resolved[i].x + resolved[i + 1].x) / 2;
      const midY = (resolved[i].y + resolved[i + 1].y) / 2;
      cmds.push(`Q ${resolved[i].x.toFixed(1)} ${resolved[i].y.toFixed(1)}, ${midX.toFixed(1)} ${midY.toFixed(1)}`);
    }
    const last = resolved[resolved.length - 1];
    cmds.push(`L ${last.x.toFixed(1)} ${last.y.toFixed(1)}`);
    return { d: cmds.join(' '), lastPoint: last, len: resolved.length * 45 + 120 };
  }

  function appendSketchPath(d, strokeColor, strokeWidth, approxLen) {
    const path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', d);
    path.setAttribute('class', 'yogi-sketch-path');
    path.setAttribute('stroke', strokeColor);
    path.setAttribute('stroke-width', String(strokeWidth));
    path.style.setProperty('--sketch-len', String(Math.max(120, Math.round(approxLen))));
    annotationSvg.appendChild(path);
    return path;
  }

  function showAnnotation(rect, {
    style = 'box',
    color = null,
    clearPrevious = true,
    fromPoint = null,
    toPoint = null,
    strokes = null,
    caption = '',
    reason = '',
  } = {}) {
    if (!annotationSvg) return;
    if (clearPrevious !== false) {
      annotationSvg.innerHTML = '';
    }
    const vw = window.innerWidth || 1200;
    const vh = window.innerHeight || 900;
    annotationSvg.setAttribute('viewBox', `0 0 ${vw} ${vh}`);
    annotationSvg.setAttribute('width', String(vw));
    annotationSvg.setAttribute('height', String(vh));

    const strokeColor = resolveStrokeColor(color, style);
    const cursorTag = reason || caption || '';

    if (style === 'freehand' && Array.isArray(strokes) && strokes.length > 0) {
      let endPt = null;
      for (const stroke of strokes.slice(0, 12)) {
        const built = buildFreehandPath(stroke, vw, vh);
        if (!built) continue;
        appendSketchPath(built.d, strokeColor, 3.2, built.len);
        endPt = built.lastPoint;
      }
      if (endPt) moveCursor(endPt.x, endPt.y, cursorTag);
    } else if (style === 'arrow') {
      const targetPt = resolvePoint(toPoint, vw, vh) || (rect
        ? { x: rect.left + rect.width * 0.5, y: rect.top + rect.height * 0.5 }
        : null);
      if (targetPt) {
        const startPt = resolvePoint(fromPoint, vw, vh) || {
          x: Math.max(24, Math.min(vw - 24, targetPt.x + (targetPt.x > vw * 0.55 ? -110 : 110))),
          y: Math.max(24, Math.min(vh - 24, targetPt.y + (targetPt.y > vh * 0.5 ? -85 : 85))),
        };
        const [shaft, head] = buildSketchArrowPaths(startPt, targetPt);
        const dist = Math.hypot(targetPt.x - startPt.x, targetPt.y - startPt.y);
        appendSketchPath(shaft, strokeColor, 3.2, dist * 1.4 + 40);
        appendSketchPath(head, strokeColor, 3.2, 60);
        moveCursor(targetPt.x + 8, targetPt.y + 8, cursorTag);
      }
    } else if (rect && rect.width > 1 && rect.height > 1) {
      if (style === 'ring') {
        highlightRect(rect, cursorTag);
      } else {
        const d = style === 'underline'
          ? buildSketchUnderlinePath(rect)
          : (style === 'circle' ? buildSketchCirclePath(rect) : buildSketchBoxPath(rect));
        const approxLen = (rect.width + rect.height) * 2.8 + 100;
        appendSketchPath(d, strokeColor, style === 'underline' ? 3.4 : 3.0, approxLen);
        moveCursor(rect.left + rect.width + 8, rect.top + rect.height / 2, cursorTag);
      }
    }

    if (caption) showCaption(caption, { isExplicitAnnotation: true });
  }

  function clearVoiceSubtitleTimer() {
    if (voiceSubtitleTimer) {
      clearTimeout(voiceSubtitleTimer);
      voiceSubtitleTimer = null;
    }
  }

  function showVoiceSubtitle(text, { speaking = true, done = false } = {}) {
    if (!captionEl || !captionTextEl) return;
    const clean = String(text || '').trim();
    if (!clean) return;
    clearVoiceSubtitleTimer();
    voiceSubtitleActive = true;
    clearPillDraggedPosition(captionEl);
    const isSpeaking = String(Boolean(speaking && !done));
    captionEl.dataset.mode = 'voice';
    captionEl.dataset.speaking = isSpeaking;
    captionEl.setAttribute?.('data-mode', 'voice');
    captionEl.setAttribute?.('data-speaking', isSpeaking);
    captionTextEl.textContent = clean;
    captionEl.dataset.visible = 'true';
    captionEl.setAttribute?.('data-visible', 'true');
    if (done) {
      voiceSubtitleTimer = setTimeout(() => {
        voiceSubtitleTimer = null;
        hideVoiceSubtitle();
      }, 4500);
      voiceSubtitleTimer?.unref?.();
    }
  }

  function hideVoiceSubtitle() {
    clearVoiceSubtitleTimer();
    voiceSubtitleActive = false;
    if (!captionEl) return;
    delete captionEl.dataset.mode;
    delete captionEl.dataset.speaking;
    captionEl.removeAttribute?.('data-mode');
    captionEl.removeAttribute?.('data-speaking');
    if (!explicitAnnotationCaption) {
      captionEl.dataset.visible = 'false';
      captionEl.setAttribute?.('data-visible', 'false');
    }
  }

  function showCaption(caption, { isExplicitAnnotation = true } = {}) {
    if (!captionEl || !captionTextEl) return;
    const text = String(caption || '').trim();
    if (!text) {
      explicitAnnotationCaption = false;
      if (!voiceSubtitleActive) {
        captionEl.dataset.visible = 'false';
      }
      return;
    }
    if (isExplicitAnnotation) {
      clearVoiceSubtitleTimer();
      voiceSubtitleActive = false;
      delete captionEl.dataset.mode;
      delete captionEl.dataset.speaking;
    } else if (voiceSubtitleActive) {
      return;
    }
    explicitAnnotationCaption = Boolean(isExplicitAnnotation);
    captionTextEl.textContent = text;
    captionEl.dataset.visible = 'true';
    if (savedPillPos && captionEl.dataset.mode !== 'voice') {
      applySavedPillPosition(captionEl, savedPillPos);
    }
  }

  function clearAnnotations() {
    explicitAnnotationCaption = false;
    if (annotationSvg) annotationSvg.innerHTML = '';
    if (captionEl && !voiceSubtitleActive) {
      captionEl.dataset.visible = 'false';
    }
  }

  function isMounted() {
    return Boolean(root && captionEl && cursorEl);
  }

  function pulseClick() {
    if (rippleEl) {
      rippleEl.dataset.pulse = 'false';
      void rippleEl.offsetWidth;
      rippleEl.dataset.pulse = 'true';
    }
    if (!prefersReducedMotion() && typeof requestAnimationFrame === 'function') {
      isSquashing = true;
      squashStartTs = performance.now();
      ensureAnimLoop();
    }
  }

  function hideCursor() {
    stopAnimLoop();
    isMoving = false;
    isSquashing = false;
    cursorHasPlaced = false;
    leanDeg = 0;
    leanVel = 0;
    resolveArrivalWaiters();
    applyCursorTransforms(1, 1);
    if (ringEl) ringEl.dataset.visible = 'false';
    if (cursorEl) cursorEl.dataset.visible = 'false';
  }

  function getLastMoveDuration() {
    return prefersReducedMotion() ? 0 : moveDur;
  }

  function waitForCursorSettle() {
    if (!isMoving || prefersReducedMotion() || typeof requestAnimationFrame !== 'function') {
      return Promise.resolve();
    }
    const maxWait = clamp(moveDur + 40, 120, 960);
    return new Promise((resolve) => {
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        resolve();
      };
      const timer = setTimeout(finish, maxWait);
      arrivalResolvers.push(finish);
    });
  }

  return Object.freeze({
    mount,
    isMounted,
    setCharacter,
    setSubtitlesEnabled,
    updateLocale,
    setDriving,
    moveCursor,
    highlightRect,
    showAnnotation,
    showCaption,
    showVoiceSubtitle,
    hideVoiceSubtitle,
    clearAnnotations,
    pulseClick,
    hideCursor,
    getLastMoveDuration,
    waitForCursorSettle,
    easeInOutCubic,
  });
})();
