// Adaptive Set-of-Marks (SoM) Visual Grounding Overlay inside Yogi's Shadow DOM.
// Temporarily paints crisp numbered pill badges (1, 2, 3...) onto observed interactive elements
// right before captureVisibleTab, then clears them in <80ms with zero page layout mutation.
globalThis.YogiContent = globalThis.YogiContent || {};

globalThis.YogiContent.SomOverlay = (() => {
  let layerEl = null;

  function mount(shadowRoot) {
    if (layerEl) return;
    layerEl = document.createElement('div');
    layerEl.className = 'yogi-som-layer';
    layerEl.setAttribute('aria-hidden', 'true');
    shadowRoot.appendChild(layerEl);
  }

  function show(items = []) {
    if (!layerEl) return 0;
    layerEl.innerHTML = '';
    const placed = [];
    let rendered = 0;

    for (const item of items) {
      const r = item?.rect;
      if (!r || r.width < 4 || r.height < 4) continue;
      const x = Math.max(2, Math.min((window.innerWidth || 1200) - 26, Math.round(r.left)));
      const y = Math.max(2, Math.min((window.innerHeight || 900) - 18, Math.round(r.top)));

      // Prevent overlapping labels from obscuring each other
      const collides = placed.some((p) => Math.abs(p.x - x) < 18 && Math.abs(p.y - y) < 14);
      if (collides) continue;
      placed.push({ x, y });

      const badge = document.createElement('span');
      badge.className = 'yogi-som-badge';
      badge.textContent = String(item.num);
      badge.style.left = `${x}px`;
      badge.style.top = `${y}px`;
      layerEl.appendChild(badge);
      rendered += 1;
      if (rendered >= 90) break;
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
