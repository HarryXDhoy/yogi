// Lightweight zero-dependency Canvas Confetti burst for Yogi v2.5.
// Pure library exposing globalThis.YogiConfetti = { burst(opts) } (no runtime message listener).
(function initYogiConfetti(global) {
  if (global.YogiConfetti && typeof global.YogiConfetti.burst === 'function') {
    return;
  }

  const HEX_RE = /^#[0-9a-f]{6}$/i;
  const DEFAULT_ACCENTS = ['#fde68a', '#38bdf8', '#52c47c', '#f97316', '#ffffff'];
  const containerState = typeof WeakMap === 'function' ? new WeakMap() : null;

  function acquireContainerStyle(container) {
    if (!container?.style) return null;
    let state = containerState ? containerState.get(container) : null;
    if (!state) {
      state = {
        count: 0,
        prevPosition: container.style.position ?? '',
        prevOverflow: container.style.overflow ?? '',
        changedPosition: false,
        changedOverflow: false,
      };
      try {
        const computedPos = global.getComputedStyle?.(container)?.position;
        if (!computedPos || computedPos === 'static') {
          container.style.position = 'relative';
          state.changedPosition = true;
        }
        if (!container.style.overflow) {
          container.style.overflow = 'hidden';
          state.changedOverflow = true;
        }
      } catch {}
      if (containerState) containerState.set(container, state);
    }
    state.count += 1;
    let released = false;
    return function releaseContainerStyle() {
      if (released) return;
      released = true;
      state.count -= 1;
      if (state.count <= 0) {
        if (containerState) containerState.delete(container);
        try {
          if (state.changedPosition) {
            container.style.position = state.prevPosition;
          }
          if (state.changedOverflow) {
            container.style.overflow = state.prevOverflow;
          }
        } catch {}
      }
    };
  }

  function prefersReducedMotion() {
    try {
      return Boolean(global.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);
    } catch {
      return false;
    }
  }

  function normalizeColor(color) {
    return typeof color === 'string' && HEX_RE.test(color.trim()) ? color.trim().toLowerCase() : '#885cf5';
  }

  function mixHex(hex, targetHex, ratio) {
    const cleanA = normalizeColor(hex);
    const cleanB = normalizeColor(targetHex);
    const parse = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
    const [r1, g1, b1] = parse(cleanA);
    const [r2, g2, b2] = parse(cleanB);
    const cl = (n) => Math.max(0, Math.min(255, Math.round(n)));
    return `#${[
      cl(r1 + (r2 - r1) * ratio),
      cl(g1 + (g2 - g1) * ratio),
      cl(b1 + (b2 - b1) * ratio),
    ].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
  }

  function buildPalette(baseColor, customPalette) {
    if (Array.isArray(customPalette) && customPalette.length > 0) {
      return customPalette.map((c) => normalizeColor(c));
    }
    const base = normalizeColor(baseColor);
    const lightTint = mixHex(base, '#ffffff', 0.36);
    const warmTint = mixHex(base, '#fde68a', 0.35);
    return [base, base, lightTint, warmTint, ...DEFAULT_ACCENTS];
  }

  function drawStar(ctx, x, y, r) {
    ctx.beginPath();
    ctx.moveTo(x, y - r);
    ctx.lineTo(x + r * 0.32, y - r * 0.32);
    ctx.lineTo(x + r, y);
    ctx.lineTo(x + r * 0.32, y + r * 0.32);
    ctx.lineTo(x, y + r);
    ctx.lineTo(x - r * 0.32, y + r * 0.32);
    ctx.lineTo(x - r, y);
    ctx.lineTo(x - r * 0.32, y - r * 0.32);
    ctx.closePath();
    ctx.fill();
  }

  function burst({
    color = '#885cf5',
    palette = null,
    particleCount = 48,
    durationMs = 1400,
    origin = null,
    container = null,
  } = {}) {
    if (prefersReducedMotion()) {
      return { ok: false, skipped: 'reduced_motion' };
    }
    const doc = global.document;
    const hasContainer = Boolean(container && typeof container.appendChild === 'function');
    const mountRoot = hasContainer ? container : (doc?.body || doc?.documentElement);
    if (!doc || !mountRoot || typeof doc.createElement !== 'function') {
      return { ok: false, skipped: 'no_dom' };
    }

    const releaseContainerStyle = hasContainer ? acquireContainerStyle(container) : null;

    const canvas = doc.createElement('canvas');
    canvas.setAttribute?.('data-yogi-confetti', 'true');
    canvas.setAttribute?.('aria-hidden', 'true');
    if (hasContainer) {
      canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none;z-index:30;';
    } else {
      canvas.style.cssText = 'position:fixed;inset:0;width:100vw;height:100vh;pointer-events:none;z-index:2147483647;';
    }
    mountRoot.appendChild(canvas);

    const vw = hasContainer
      ? Math.max(220, Number(container.clientWidth || container.offsetWidth) || 340)
      : Math.max(240, Number(global.innerWidth) || 360);
    const vh = hasContainer
      ? Math.max(220, Number(container.clientHeight || container.offsetHeight) || 480)
      : Math.max(240, Number(global.innerHeight) || 640);
    const dpr = Math.min(2, Math.max(1, Number(global.devicePixelRatio) || 1));
    canvas.width = Math.round(vw * dpr);
    canvas.height = Math.round(vh * dpr);

    const ctx = canvas.getContext?.('2d');
    if (!ctx) {
      if (typeof setTimeout === 'function') {
        const cleanupTimer = setTimeout(() => {
          try { canvas.remove?.(); } catch {}
          releaseContainerStyle?.();
        }, Math.min(durationMs, 150));
        cleanupTimer?.unref?.();
      } else {
        try { canvas.remove?.(); } catch {}
        releaseContainerStyle?.();
      }
      return { ok: true, particles: 0 };
    }

    ctx.scale?.(dpr, dpr);

    const colors = buildPalette(color, palette);
    const count = Math.max(12, Math.min(96, Number(particleCount) || 48));
    const originX = Number.isFinite(origin?.x) ? origin.x : vw * 0.5;
    const originY = Number.isFinite(origin?.y) ? origin.y : vh * 0.28;
    const shapes = ['paper', 'paper', 'circle', 'star'];

    const particles = Array.from({ length: count }, (_, idx) => {
      const spreadAngle = (-Math.PI / 2) + (Math.random() - 0.5) * 1.95;
      const speed = 260 + Math.random() * 440;
      return {
        x: originX + (Math.random() - 0.5) * Math.min(120, vw * 0.24),
        y: originY + (Math.random() - 0.5) * 24,
        vx: Math.cos(spreadAngle) * speed,
        vy: Math.sin(spreadAngle) * speed - 60,
        size: 5 + Math.random() * 5,
        rot: Math.random() * Math.PI * 2,
        rotSpeed: (Math.random() - 0.5) * 10,
        wobblePhase: Math.random() * Math.PI * 2,
        color: colors[idx % colors.length],
        shape: shapes[idx % shapes.length],
      };
    });

    const totalMs = Math.max(400, Number(durationMs) || 1400);
    const nowFn = () => (typeof global.performance?.now === 'function' ? global.performance.now() : Date.now());
    const startTs = nowFn();
    let prevTs = startTs;
    let finished = false;
    let rafId = null;

    function finish() {
      if (finished) return;
      finished = true;
      if (rafId !== null && typeof global.cancelAnimationFrame === 'function') {
        global.cancelAnimationFrame(rafId);
      }
      try {
        canvas.remove?.();
      } catch {}
      releaseContainerStyle?.();
    }

    if (typeof global.requestAnimationFrame !== 'function') {
      if (typeof setTimeout === 'function') {
        const t = setTimeout(finish, Math.min(totalMs, 100));
        t?.unref?.();
      } else {
        finish();
      }
      return { ok: true, particles: count };
    }

    function tick(ts) {
      if (finished) return;
      const elapsed = ts - startTs;
      if (elapsed >= totalMs) {
        finish();
        return;
      }
      const dt = Math.min(0.05, Math.max(0.004, (ts - prevTs) / 1000));
      prevTs = ts;

      const progress = elapsed / totalMs;
      const alpha = progress > 0.65 ? Math.max(0, 1 - (progress - 0.65) / 0.35) : 1;

      ctx.clearRect(0, 0, vw, vh);

      for (const p of particles) {
        p.vy += 880 * dt;
        p.vx *= Math.pow(0.28, dt);
        p.vy *= Math.pow(0.62, dt);
        p.x += (p.vx + Math.sin(elapsed * 0.008 + p.wobblePhase) * 28) * dt;
        p.y += p.vy * dt;
        p.rot += p.rotSpeed * dt;

        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.fillStyle = p.color;
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        if (p.shape === 'circle') {
          ctx.beginPath();
          ctx.arc(0, 0, p.size * 0.48, 0, Math.PI * 2);
          ctx.fill();
        } else if (p.shape === 'star') {
          drawStar(ctx, 0, 0, p.size * 0.65);
        } else {
          const tilt = Math.cos(elapsed * 0.012 + p.wobblePhase);
          ctx.fillRect(-p.size * 0.55, -p.size * 0.32 * tilt, p.size * 1.1, Math.max(1.5, Math.abs(p.size * 0.64 * tilt)));
        }
        ctx.restore();
      }

      rafId = global.requestAnimationFrame(tick);
    }

    rafId = global.requestAnimationFrame(tick);
    if (typeof setTimeout === 'function') {
      const safetyTimer = setTimeout(finish, totalMs + 250);
      safetyTimer?.unref?.();
    }

    return { ok: true, particles: count };
  }

  global.YogiConfetti = Object.freeze({ burst });
})(globalThis);
