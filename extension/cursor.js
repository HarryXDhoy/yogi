/* One companion, in viewport coordinates. Load in the content isolated world or options page. */
(() => {
  const version = '0.2.2';
  if (globalThis.YogiCursor?.version === version) return;
  const ns = 'http://www.w3.org/2000/svg';
  const defaultColor = '#8062E8';
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(v, hi));
  const mix = (a, b, t) => a + (b - a) * t;

  // Matching curves let the folded companion open into the pointer without a crossfade.
  // The first vertex of the outer pointer is its hotspot, including its outline.
  const sitter = [
    [-10.8, -12.4],
    [-5.1, -12.9, 5.1, -10.7, 10.7, -7.2],
    [14.7, -4.6, 15.2, -0.6, 12.8, 2.2],
    [11.4, 3.9, 8.7, 4.6, 7.9, 6.3],
    [7.2, 7.8, 7.6, 10.2, 5.2, 11.6],
    [3.3, 12.8, -0.2, 13.3, -3.7, 12.3],
    [-6.4, 11.6, -9.4, 9.8, -11, 7.3],
    [-12.8, 4.6, -13.6, 0.3, -13.8, -4.5],
    [-14.1, -9.4, -14.0, -12.0, -10.8, -12.4],
  ];
  const pointer = [
    [0, 0],
    [5.6, 2.8, 17.9, 7.8, 24.6, 11.3],
    [25.9, 12.0, 25.8, 13.3, 24.2, 13.7],
    [21.6, 14.3, 18.7, 14.7, 16.1, 15.3],
    [17.6, 17.5, 19.4, 19.5, 20.6, 21.2],
    [21.3, 22.1, 19.1, 24.0, 18.2, 24.2],
    [17.3, 24.5, 13.5, 18.9, 11.8, 17.0],
    [10.6, 18.8, 9.6, 21.2, 8.3, 22.8],
    [6.7, 25.0, 6.5, 22.5, 0, 0],
  ];

  function contour(progress) {
    return (
      sitter
        .map((segment, i) => {
          const coords = segment.map((value, j) => mix(value, pointer[i][j], progress).toFixed(2));
          return (i ? 'C' : 'M') + coords.join(' ');
        })
        .join(' ') + 'Z'
    );
  }

  function create({ root, bounds, onLost } = {}) {
    const doc = root?.ownerDocument || document;
    const win = doc.defaultView;
    const el = (tag, parent, css) => {
      const node = doc.createElement(tag);
      if (css) node.style.cssText = css;
      parent.appendChild(node);
      return node;
    };
    const svgEl = (tag, parent, attributes = {}) => {
      const node = doc.createElementNS(ns, tag);
      for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
      parent.appendChild(node);
      return node;
    };
    const layer = el(
      'div',
      root || doc.documentElement,
      'all:initial;position:fixed;inset:0;z-index:2147483647;pointer-events:none;overflow:visible;visibility:hidden;direction:ltr;',
    );
    layer.dataset.yjCursor = '';
    const colors = el('style', layer);
    colors.textContent = `
      :host([data-theme-resolved="dark"]) [data-yj-cursor], :root[data-theme-resolved="dark"] [data-yj-cursor] {
        --yj-bubble-bg:#2c2c29; --yj-bubble-ink:#f8f7f4; --yj-bubble-muted:#c8c7bf; --yj-bubble-line:#56564f;
      }`;
    const halo = el(
      'div',
      layer,
      'position:absolute;left:0;top:0;box-sizing:border-box;border:2px solid var(--yj-color);border-radius:8px;pointer-events:none;opacity:0;',
    );
    halo.setAttribute('aria-hidden', 'true');
    const tip = el('div', layer, 'position:absolute;left:0;top:0;width:0;height:0;pointer-events:none;');
    tip.dataset.yjTip = '';
    const shape = svgEl('svg', tip, {
      width: '68',
      height: '68',
      viewBox: '-25 -25 68 68',
      'aria-hidden': 'true',
      focusable: 'false',
    });
    shape.style.cssText =
      'position:absolute;left:-25px;top:-25px;overflow:visible;pointer-events:none;transform-origin:25px 25px;filter:drop-shadow(0 1px 1px rgba(32,24,48,.13));';
    const clipId = 'yj-silhouette-' + crypto.getRandomValues(new Uint32Array(2)).join('-');
    const defs = svgEl('defs', shape);
    const clip = svgEl('clipPath', defs, { id: clipId, clipPathUnits: 'userSpaceOnUse' });
    const outline = svgEl('path', clip);
    // An inside stroke remains even around the concave notch and ends exactly at the hotspot.
    const skin = svgEl('path', shape, {
      fill: 'var(--yj-color)',
      stroke: 'var(--yj-rim)',
      'stroke-width': '1.85',
      'stroke-linejoin': 'round',
      'clip-path': 'url(#' + clipId + ')',
    });
    const face = svgEl('g', shape);
    for (const x of [-3.9, 1.5]) {
      svgEl('rect', face, { x, y: '-2.1', width: '2.35', height: '4.2', rx: '1.175' });
    }

    const bubble = el(
      'div',
      layer,
      "display:none;position:absolute;left:0;top:0;box-sizing:border-box;padding:10px 13px;background:var(--yj-bubble-bg,#fff);color:var(--yj-bubble-ink,#292824);border:1px solid var(--yj-bubble-line,#cecdc6);border-radius:12px;box-shadow:0 4px 14px rgba(24,21,35,.18);pointer-events:none;font:600 var(--yj-guide-size,18px)/1.45 system-ui,-apple-system,BlinkMacSystemFont,'Apple SD Gothic Neo','Malgun Gothic',sans-serif;letter-spacing:-.025em;text-align:left;white-space:normal;overflow-wrap:anywhere;word-break:keep-all;",
    );
    bubble.dataset.yjBubble = '';
    bubble.setAttribute('role', 'status');
    const instruction = el('div', bubble);
    const reason = el('div', bubble, 'font-weight:400;font-size:calc(var(--yj-guide-size,18px) - 2px);color:var(--yj-bubble-muted,#64635d);');

    let mode = 'hidden';
    let target, options, start, current, flight, animation;
    let frameId = 0,
      lastShape = -1,
      angle = 0,
      arrived = false;
    let clips = [], nextIdentityCheck = 0;
    const reduced = win.matchMedia('(prefers-reduced-motion: reduce)');
    const set = (node, key, value) => {
      if (node.style[key] !== value) node.style[key] = value;
    };
    const xy = (node, x, y) => set(node, 'transform', 'translate3d(' + x + 'px,' + y + 'px,0)');
    const viewport = () => ({
      left: 0,
      top: 0,
      right: doc.documentElement.clientWidth || win.innerWidth,
      bottom: doc.documentElement.clientHeight || win.innerHeight,
    });
    function intersect(a, b) {
      return {
        left: Math.max(a.left, b.left),
        top: Math.max(a.top, b.top),
        right: Math.min(a.right, b.right),
        bottom: Math.min(a.bottom, b.bottom),
      };
    }
    function limits() {
      const box = typeof bounds === 'function' ? bounds() : bounds?.getBoundingClientRect();
      return box ? intersect(viewport(), box) : viewport();
    }
    function clippingParents(node) {
      const parents = [];
      for (
        let p = node.parentElement || node.getRootNode().host;
        p && p !== doc.documentElement;
        p = p.parentElement || p.getRootNode().host
      ) {
        const { overflowX, overflowY } = win.getComputedStyle(p);
        if (overflowX !== 'visible' || overflowY !== 'visible')
          parents.push({ p, x: overflowX !== 'visible', y: overflowY !== 'visible' });
      }
      return parents;
    }
    function hitsTarget(x, y) {
      let hit = doc.elementFromPoint(x, y);
      while (hit) {
        if (hit === target || target.contains(hit)) return true;
        const inner = hit.shadowRoot?.elementFromPoint(x, y);
        if (!inner || inner === hit) break;
        hit = inner;
      }
      return false;
    }
    function targetPoint(rect, area) {
      let visible = intersect(rect, area);
      for (const { p, x, y } of clips) {
        const r = p.getBoundingClientRect();
        visible = intersect(visible, {
          left: x ? r.left : -Infinity,
          right: x ? r.right : Infinity,
          top: y ? r.top : -Infinity,
          bottom: y ? r.bottom : Infinity,
        });
      }
      if (visible.right <= visible.left || visible.bottom <= visible.top) return null;
      const insetX = Math.min(1.5, (visible.right - visible.left) / 2);
      const insetY = Math.min(1.5, (visible.bottom - visible.top) / 2);
      const choices = {
        right: {
          x: rect.right,
          dx: -insetX,
          angle: -12,
          space: area.right - rect.right,
          shown: rect.right <= visible.right + 0.51,
        },
        left: {
          x: rect.left,
          dx: insetX,
          angle: 166,
          space: rect.left - area.left,
          shown: rect.left >= visible.left - 0.51,
        },
        bottom: {
          y: rect.bottom,
          dy: -insetY,
          angle: 45,
          space: area.bottom - rect.bottom,
          shown: rect.bottom <= visible.bottom + 0.51,
        },
        top: {
          y: rect.top,
          dy: insetY,
          angle: 224,
          space: rect.top - area.top,
          shown: rect.top >= visible.top - 0.51,
        },
      };
      const preference = [...new Set([options?.side, 'right', 'bottom', 'left', 'top'])].filter(
        (s) => choices[s]?.shown,
      );
      const order = preference
        .filter((s) => choices[s].space >= 34)
        .concat(
          preference
            .filter((s) => choices[s].space < 34)
            .sort((a, b) => choices[b].space - choices[a].space),
        );
      // Sample just inside the real edge. A header or modal can cover an edge even
      // when the bounding box hasn't changed. The tip itself stays exactly on it.
      for (const fraction of [0.5, 0.25, 0.75]) {
        for (const side of order) {
          const edge = choices[side];
          const x = edge.x ?? mix(visible.left, visible.right, fraction);
          const y = edge.y ?? mix(visible.top, visible.bottom, fraction);
          if (hitsTarget(x + (edge.dx || 0), y + (edge.dy || 0)))
            return { x, y, angle: edge.angle, side };
        }
      }
      return null;
    }
    function paintShape(progress) {
      const t = Math.round(progress * 100) / 100;
      if (t === lastShape) return;
      lastShape = t;
      const path = contour(t);
      outline.setAttribute('d', path);
      skin.setAttribute('d', path);
      const x = mix(-1.0, 9.1, t);
      const y = mix(-1.7, 9.5, t);
      const eyeScale = mix(1.0, 0.78, t);
      face.setAttribute('transform', `translate(${x} ${y}) scale(${eyeScale})`);
    }
    function placeBubble(point, rect, area, origin) {
      if (!options.text && !options.reason) return;
      const usableWidth = area.right - area.left;
      if (usableWidth < 70) {
        set(bubble, 'display', 'none');
        return;
      }
      set(bubble, 'maxWidth', Math.min(300, usableWidth - 12) + 'px');
      set(bubble, 'display', 'block');
      const w = bubble.offsetWidth,
        h = bubble.offsetHeight,
        gap = 10;
      const candidates = [
        { x: point.x + 32, y: point.y + 8 },
        { x: point.x - w - 32, y: point.y + 8 },
        { x: point.x - w / 2, y: rect.bottom + gap + 14 },
        { x: point.x - w / 2, y: rect.top - h - gap - 4 },
      ];
      const positions = candidates.map((c) => {
        const x = clamp(c.x, area.left + 4, area.right - w - 4);
        const y = clamp(c.y, area.top + 4, area.bottom - h - 4);
        const overlap =
          Math.max(0, Math.min(x + w, rect.right) - Math.max(x, rect.left)) *
          Math.max(0, Math.min(y + h, rect.bottom) - Math.max(y, rect.top));
        const coversTip =
          point.x >= x - 3 && point.x <= x + w + 3 && point.y >= y - 3 && point.y <= y + h + 3;
        return {
          x,
          y,
          cost: overlap * 10 + (coversTip ? 100000 : 0) + Math.abs(x - c.x) + Math.abs(y - c.y),
        };
      });
      const best = positions.reduce((a, b) => (a.cost <= b.cost ? a : b));
      xy(bubble, best.x - origin.left, best.y - origin.top);
    }
    function pulse() {
      animation?.cancel();
      if (!reduced.matches)
        animation = halo.animate(
          [
            { opacity: 0.9, boxShadow: '0 0 0 0 var(--yj-color)' },
            { opacity: 0, boxShadow: '0 0 0 5px transparent' },
          ],
          { duration: 620, easing: 'ease-out' },
        );
    }
    function hide() {
      if (mode === 'destroyed') return;
      win.cancelAnimationFrame(frameId);
      frameId = 0;
      mode = 'hidden';
      arrived = false;
      target = null;
      options = null;
      current = null;
      animation?.cancel();
      set(layer, 'visibility', 'hidden');
      set(bubble, 'display', 'none');
    }
    function loseTarget() {
      const lost = target;
      const notify = mode === 'guide' && (options?.onLost || onLost);
      hide();
      if (notify) notify(lost);
    }
    function tick(now) {
      frameId = 0;
      if (mode === 'hidden' || mode === 'destroyed') return;
      if (!target?.isConnected) {
        loseTarget();
        return;
      }
      const rect = target.getBoundingClientRect(),
        area = limits();
      const style = win.getComputedStyle(target);
      if (
        mode === 'guide' &&
        (!rect.width ||
          !rect.height ||
          style.visibility === 'hidden' ||
          style.visibility === 'collapse' ||
          style.opacity === '0')
      ) {
        loseTarget();
        return;
      }
      const origin = layer.getBoundingClientRect();
      let point;
      if (mode === 'idle') {
        point =
          rect.width && rect.height
            ? { x: (rect.left + rect.right) / 2, y: (rect.top + rect.bottom) / 2, angle: 0 }
            : null;
      } else point = targetPoint(rect, area);
      if (!point) {
        set(layer, 'visibility', 'hidden');
        nextIdentityCheck = 0;
      } else {
        // A temporarily off-screen target can return. Check its issued identity
        // before showing the pointer again, and once more on the arrival frame.
        if (mode === 'guide' && options.stillMatches &&
            (now >= nextIdentityCheck || (!arrived && flight && now >= flight.time + flight.duration))) {
          nextIdentityCheck = now + 250;
          if (!options.stillMatches()) {
            loseTarget();
            return;
          }
        }
        set(layer, 'visibility', 'visible');
        if (mode === 'idle') {
          current = point;
          angle = 0;
          paintShape(0);
        } else {
          if (!flight) {
            start ||= { x: area.right - 42, y: area.bottom - 45, angle: 0, morph: 0 };
            const distance = Math.hypot(point.x - start.x, point.y - start.y);
            flight = {
              time: now,
              duration: reduced.matches ? 120 : clamp(500 + distance * 0.48, 580, 1180),
              bend: reduced.matches ? 0 : Math.min(distance * 0.08, 48),
            };
          }
          const t = clamp((now - flight.time) / flight.duration, 0, 1);
          const u = t * t * (3 - 2 * t);
          const x = mix(start.x, point.x, u);
          const y = mix(start.y, point.y, u) - 4 * flight.bend * u * (1 - u);
          current = { x, y };
          const turn = ((point.angle - start.angle + 540) % 360) - 180;
          const morph = clamp(t * 2.5, 0, 1);
          angle = start.angle + turn * morph;
          paintShape(mix(start.morph, 1, morph));
          if (t === 1) {
            xy(halo, rect.left - origin.left - 2, rect.top - origin.top - 2);
            set(halo, 'width', rect.width + 4 + 'px');
            set(halo, 'height', rect.height + 4 + 'px');
            placeBubble(point, rect, area, origin);
          }
        }
        xy(tip, current.x - origin.left, current.y - origin.top);
        set(shape, 'transform', 'rotate(' + angle + 'deg)');
        if (mode === 'guide' && !arrived && now - flight.time >= flight.duration) {
          arrived = true;
          pulse();
          options.onArrive?.(target);
        }
      }
      if (!frameId && mode !== 'hidden' && mode !== 'destroyed')
        frameId = win.requestAnimationFrame(tick);
    }
    function wake() {
      if (!frameId) frameId = win.requestAnimationFrame(tick);
    }
    function idle(anchor) {
      if (mode === 'destroyed' || !anchor?.getBoundingClientRect) return;
      target = anchor;
      options = null;
      mode = 'idle';
      arrived = false;
      flight = null;
      animation?.cancel();
      set(bubble, 'display', 'none');
      wake();
    }
    function guide(element, guidance = {}) {
      if (mode === 'destroyed' || !element?.getBoundingClientRect) return;
      if (mode === 'idle' && !current && target?.isConnected) {
        const r = target.getBoundingClientRect();
        current = { x: r.left + r.width / 2, y: r.top + r.height / 2 };
      }
      start = current ? { ...current, angle, morph: Math.max(0, lastShape) } : null;
      mode = 'guide';
      target = element;
      options = guidance;
      nextIdentityCheck = 0;
      clips = clippingParents(element);
      arrived = false;
      flight = null;
      instruction.textContent = options.text || '';
      reason.textContent = options.reason || '';
      set(reason, 'marginTop', options.text && options.reason ? '3px' : '0px');
      animation?.cancel();
      set(bubble, 'display', 'none');
      wake();
    }
    function color(hex) {
      if (!/^#[a-f\d]{6}$/i.test(hex)) return;
      layer.style.setProperty('--yj-color', hex);
      const [r, g, b] = hex
        .slice(1)
        .match(/../g)
        .map((pair) => {
          const channel = parseInt(pair, 16) / 255;
          return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
        });
      const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      const rim =
        luminance < 0.11
          ? 'color-mix(in srgb, var(--yj-color) 22%, #fff)'
          : 'color-mix(in srgb, var(--yj-color) 38%, #2a2434)';
      layer.style.setProperty('--yj-rim', rim);
      face.setAttribute('fill', luminance < 0.18 ? '#fffcff' : '#21192c');
    }
    function destroy() {
      hide();
      mode = 'destroyed';
      layer.remove();
    }
    color(defaultColor);
    return {
      idle,
      guide,
      color,
      hide,
      destroy,
      isArrived: () => mode === 'guide' && arrived && layer.style.visibility === 'visible',
    };
  }
  // Show locally selected colors as soon as storage acknowledges them. A later
  // selection waits for the previous write so rapid taps keep their order.
  function colorSelection({ render, save, onError }) {
    let confirmed = '', wanted = '', saving = false, updates = 0;
    function receive(hex, initial = false) {
      if (!/^#[a-f\d]{6}$/i.test(hex) || (initial && confirmed)) return;
      confirmed = hex.toUpperCase();
      if (!initial) updates++;
      if (!saving) render(confirmed);
    }
    async function select(hex) {
      if (!/^#[a-f\d]{6}$/i.test(hex)) return;
      wanted = hex.toUpperCase();
      if (saving) return;
      saving = true;
      try {
        while (wanted) {
          const color = wanted, before = updates;
          wanted = '';
          try {
            await save(color);
            if (before === updates) confirmed = color;
          } catch (error) {
            if (!wanted) onError(error);
          }
        }
      } finally {
        saving = false;
        if (confirmed) render(confirmed);
      }
    }
    return { receive, select };
  }
  globalThis.YogiCursor = Object.freeze({ create, version, colorSelection });
})();
