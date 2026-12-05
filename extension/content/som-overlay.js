// Adaptive Set-of-Marks (SoM) Visual Grounding Overlay v2.3 inside Yogi's Shadow DOM.
// Temporarily paints crisp numbered high-contrast pill badges (1..90) onto non-occluded viewport controls
// with smart non-colliding edge placement (top-left -> top-center -> right-top) right before captureVisibleTab,
// then clears them in <80ms with zero page layout mutation.
globalThis.YogiContent = globalThis.YogiContent || {};

globalThis.YogiContent.SomOverlay = (() => {
  const MAX_BADGES = 90;
  const BADGE_H = 17;
  const COLLISION_PAD = 2;

  let layerEl = null;
  let styleEl = null;

  function clamp(val, min, max) {
    return Math.max(min, Math.min(max, val));
  }

  function estimateBadgeWidth(label) {
    const len = String(label || '').length;
    if (len >= 3) return 29;
    if (len === 2) return 24;
    return 19;
  }

  function boxesCollide(a, b) {
    return !(
      a.x + a.w + COLLISION_PAD <= b.x ||
      b.x + b.w + COLLISION_PAD <= a.x ||
      a.y + a.h + COLLISION_PAD <= b.y ||
      b.y + b.h + COLLISION_PAD <= a.y
    );
  }

  function mount(shadowRoot) {
    if (!shadowRoot) return;
    if (!styleEl) {
      styleEl = document.createElement('style');
      styleEl.setAttribute('data-yogi-som-style', 'true');
      styleEl.textContent = `
        .yogi-som-layer {
          position: fixed;
          inset: 0;
          pointer-events: none;
          z-index: 2147483647;
          opacity: 0;
        }
        .yogi-som-layer[data-visible="true"] {
          opacity: 1;
        }
        .yogi-som-badge {
          position: fixed;
          pointer-events: none;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          min-width: 19px;
          height: 17px;
          padding: 0 4.5px;
          border-radius: 5px;
          background: #0e0e0d;
          color: #ffffff;
          border: 1.5px solid #c4b5fd;
          font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
          font-size: 11px;
          font-weight: 800;
          letter-spacing: -0.02em;
          line-height: 1;
          box-shadow: 0 0 0 1px rgba(0, 0, 0, 0.72), 0 2px 5px rgba(0, 0, 0, 0.52);
          -webkit-font-smoothing: antialiased;
        }
      `;
      shadowRoot.appendChild(styleEl);
    }
    if (layerEl) return;
    layerEl = document.createElement('div');
    layerEl.className = 'yogi-som-layer';
    layerEl.setAttribute('aria-hidden', 'true');
    shadowRoot.appendChild(layerEl);
  }

  function show(items = []) {
    if (!layerEl) return 0;
    layerEl.innerHTML = '';

    const vw = window.innerWidth || 1200;
    const vh = window.innerHeight || 900;
    const placed = [];
    let rendered = 0;

    for (const item of items) {
      if (!item || item.occluded) continue;
      const r = item.rect;
      if (!r || r.width < 4 || r.height < 4) continue;
      const right = Number.isFinite(r.right) ? r.right : (r.left + r.width);
      const bottom = Number.isFinite(r.bottom) ? r.bottom : (r.top + r.height);
      if (right <= 0 || r.left >= vw || bottom <= 0 || r.top >= vh) continue;

      const label = String(item.num);
      const bw = estimateBadgeWidth(label);
      const bh = BADGE_H;

      // Hug top edge cleanly (offset slightly above small controls so icon/label remains visible & clickable)
      const isCompact = r.height < 28 || r.width < 44;
      const edgeY = clamp(Math.round(r.top - (isCompact ? 4 : 2)), 2, Math.max(2, vh - bh - 2));

      const candidates = [
        {
          pos: 'top-left',
          x: clamp(Math.round(r.left - 2), 2, Math.max(2, vw - bw - 2)),
          y: edgeY,
          w: bw,
          h: bh,
        },
        {
          pos: 'top-center',
          x: clamp(Math.round(r.left + r.width / 2 - bw / 2), 2, Math.max(2, vw - bw - 2)),
          y: edgeY,
          w: bw,
          h: bh,
        },
        {
          pos: 'right-top',
          x: clamp(Math.round(right - bw + 2), 2, Math.max(2, vw - bw - 2)),
          y: edgeY,
          w: bw,
          h: bh,
        },
      ];

      let chosen = null;
      for (const cand of candidates) {
        if (!placed.some((p) => boxesCollide(p, cand))) {
          chosen = cand;
          break;
        }
      }
      if (!chosen) continue;

      placed.push(chosen);

      const badge = document.createElement('span');
      badge.className = 'yogi-som-badge';
      badge.textContent = label;
      badge.dataset.pos = chosen.pos;
      if (item.ref) badge.dataset.ref = item.ref;
      badge.style.left = `${chosen.x}px`;
      badge.style.top = `${chosen.y}px`;
      layerEl.appendChild(badge);
      rendered += 1;
      if (rendered >= MAX_BADGES) break;
    }

    layerEl.dataset.visible = rendered > 0 ? 'true' : 'false';
    return rendered;
  }

  function hide() {
    if (!layerEl) return;
    layerEl.dataset.visible = 'false';
    layerEl.innerHTML = '';
  }

  return Object.freeze({ mount, show, hide });
})();
