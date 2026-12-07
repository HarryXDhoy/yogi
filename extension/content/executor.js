// Verified Action Executor v2.2
// Supports click, double_click, hover, type, select (native + ARIA combobox), drag,
// freehand <canvas> draw_canvas (polyline, circle, rect, polygon, function_curve),
// key, scroll, batch_actions (up to 5 safe micro-steps), find_in_page, extract_content,
// freeform annotate (box/circle/underline/arrow/freehand + colors + layering), highlight.
globalThis.YogiContent = globalThis.YogiContent || {};

globalThis.YogiContent.Executor = (() => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  function setNativeValue(el, value) {
    if (!el || (el.tagName !== 'INPUT' && el.tagName !== 'TEXTAREA')) return;
    const win = el.ownerDocument?.defaultView || window;
    const proto = el.tagName === 'TEXTAREA'
      ? win.HTMLTextAreaElement.prototype
      : win.HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
    if (setter) setter.call(el, value);
    else el.value = value;
  }

  function getDeepActiveElement(doc = document) {
    let cur = (doc || document).activeElement;
    for (let depth = 0; cur && depth < 16; depth++) {
      if (cur.shadowRoot?.activeElement) {
        cur = cur.shadowRoot.activeElement;
      } else if (cur.tagName === 'IFRAME' && cur.contentDocument?.activeElement) {
        cur = cur.contentDocument.activeElement;
      } else {
        break;
      }
    }
    return cur || null;
  }

  const NON_TEXT_INPUT_TYPES = new Set([
    'hidden', 'checkbox', 'radio', 'file', 'button', 'submit', 'reset', 'image', 'range', 'color',
  ]);

  function isUsableEditable(el) {
    if (!el) return false;
    if (el.disabled || el.readOnly) return false;
    if (el.tagName === 'INPUT' && NON_TEXT_INPUT_TYPES.has(String(el.type || 'text').toLowerCase())) {
      return false;
    }
    const win = el.ownerDocument?.defaultView || window;
    let cur = el;
    for (let depth = 0; cur && depth < 8; depth++) {
      const style = win.getComputedStyle?.(cur);
      if (style && (style.display === 'none' || style.visibility === 'hidden' || (depth === 0 && Number(style.opacity) === 0))) {
        return false;
      }
      cur = cur.parentElement;
    }
    const r = el.getBoundingClientRect?.();
    if (r && (r.width < 2 || r.height < 2)) return false;
    return true;
  }

  function isDirectEditable(el) {
    return Boolean(
      el &&
      (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable) &&
      isUsableEditable(el)
    );
  }

  function resolveEditableTargetSync(el, doc) {
    if (!el) return null;
    const targetDoc = doc || el.ownerDocument || document;
    if (isDirectEditable(el)) return el;

    if (el.tagName === 'LABEL' && el.getAttribute?.('for')) {
      const forId = el.getAttribute('for');
      const rootNode = el.getRootNode?.() || targetDoc;
      const linked = rootNode.getElementById?.(forId) || targetDoc.getElementById?.(forId);
      if (isDirectEditable(linked)) return linked;
    }

    const candidates = el.querySelectorAll?.(
      'input:not([type="hidden"]):not([disabled]), textarea:not([disabled]), [contenteditable="true"], [contenteditable=""], [contenteditable="plaintext-only"], [role="textbox"], [role="searchbox"]'
    ) || [];
    for (const candidate of candidates) {
      if (isUsableEditable(candidate)) return candidate;
    }
    return null;
  }

  async function resolveEditableTarget(el, doc, { allowClick = true } = {}) {
    const direct = resolveEditableTargetSync(el, doc);
    if (direct) return direct;

    if (el && allowClick) {
      const targetDoc = doc || el.ownerDocument || document;
      el.click?.();
      await sleep(90);
      const active = getDeepActiveElement(targetDoc);
      if (
        active &&
        (isDirectEditable(active) || ['textbox', 'searchbox'].includes(active.getAttribute?.('role')))
      ) {
        return active;
      }
    }

    return null;
  }

  async function revealElement(el, frameOffset = { left: 0, top: 0 }) {
    const r0 = el.getBoundingClientRect();
    const topGlobal = r0.top + frameOffset.top;
    const bottomGlobal = r0.bottom + frameOffset.top;
    const inView = topGlobal >= 40 && bottomGlobal <= window.innerHeight - 40;
    if (!inView) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'center' });
      await sleep(150);
    }
    const r = el.getBoundingClientRect();
    return {
      left: r.left + frameOffset.left,
      top: r.top + frameOffset.top,
      right: r.right + frameOffset.left,
      bottom: r.bottom + frameOffset.top,
      width: r.width,
      height: r.height,
    };
  }

  function isUnobstructed(el, rect) {
    if (el.ownerDocument !== document) return true;
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const hit = document.elementFromPoint(cx, cy);
    if (!hit) return true;
    return hit === el || el.contains(hit) || hit.contains(el);
  }

  function watchMutations(doc, durationMs = 120) {
    const targetDoc = doc || document;
    return new Promise((resolve) => {
      let count = 0;
      const obs = new MutationObserver((records) => {
        count += records.length;
      });
      try {
        obs.observe(targetDoc.body || targetDoc.documentElement, {
          childList: true,
          subtree: true,
          attributes: true,
          characterData: true,
        });
      } catch {}
      setTimeout(() => {
        obs.disconnect();
        resolve(count);
      }, durationMs);
    });
  }

  function parseKeyCombo(combo) {
    const parts = String(combo || 'Enter').split('+').map((p) => p.trim()).filter(Boolean);
    const key = parts[parts.length - 1] || 'Enter';
    const mods = new Set(parts.slice(0, -1).map((m) => m.toLowerCase()));
    return {
      key,
      ctrlKey: mods.has('ctrl') || mods.has('control'),
      metaKey: mods.has('meta') || mods.has('cmd') || mods.has('command'),
      altKey: mods.has('alt') || mods.has('option'),
      shiftKey: mods.has('shift'),
    };
  }

  function findPrimaryCanvas(ref) {
    const Observer = globalThis.YogiContent.Observer;
    if (ref) {
      const info = Observer.getElementInfo(ref);
      if (info?.el) return info;
    }
    const canvases = [...document.querySelectorAll('canvas')]
      .filter((c) => {
        const r = c.getBoundingClientRect();
        return r.width >= 40 && r.height >= 40 && getComputedStyle(c).display !== 'none';
      })
      .sort((a, b) => {
        const ra = a.getBoundingClientRect();
        const rb = b.getBoundingClientRect();
        return (rb.width * rb.height) - (ra.width * ra.height);
      });
    if (canvases[0]) {
      return { el: canvases[0], frameOffset: { left: 0, top: 0 } };
    }
    return null;
  }

  function resolveCoordPair(x, y, rect) {
    const nx = Number(x);
    const ny = Number(y);
    if (!Number.isFinite(nx) || !Number.isFinite(ny)) return null;
    const isNorm = nx >= 0 && nx <= 1.05 && ny >= 0 && ny <= 1.05;
    if (isNorm && rect) {
      return [rect.left + nx * rect.width, rect.top + ny * rect.height];
    }
    return [nx, ny];
  }

  function resolveCanvasStrokes(strokes, rect) {
    const resolved = [];
    for (const st of (Array.isArray(strokes) ? strokes : []).slice(0, 16)) {
      if (!st || typeof st !== 'object') continue;
      const type = st.type || 'polyline';

      if (type === 'circle') {
        const center = resolveCoordPair(st.cx ?? 0.5, st.cy ?? 0.5, rect);
        if (!center) continue;
        const rawR = Number(st.r ?? 0.2);
        const radius = rawR > 0 && rawR <= 1.05 && rect
          ? rawR * Math.min(rect.width, rect.height)
          : Math.max(8, rawR);
        const pts = [];
        const segments = 36;
        for (let i = 0; i <= segments; i++) {
          const a = (i / segments) * Math.PI * 2;
          pts.push([center[0] + Math.cos(a) * radius, center[1] + Math.sin(a) * radius]);
        }
        resolved.push({ points: pts, smooth: true });
      } else if (type === 'rect') {
        const tl = resolveCoordPair(st.x ?? 0.2, st.y ?? 0.2, rect);
        if (!tl) continue;
        const rawW = Number(st.width ?? 0.4);
        const rawH = Number(st.height ?? 0.4);
        const w = rawW > 0 && rawW <= 1.05 && rect ? rawW * rect.width : rawW;
        const h = rawH > 0 && rawH <= 1.05 && rect ? rawH * rect.height : rawH;
        resolved.push({
          points: [
            [tl[0], tl[1]],
            [tl[0] + w, tl[1]],
            [tl[0] + w, tl[1] + h],
            [tl[0], tl[1] + h],
            [tl[0], tl[1]],
          ],
          smooth: false,
        });
      } else {
        const rawList = type === 'function_curve' ? (st.samples || st.points || []) : (st.points || []);
        const pts = rawList
          .map((p) => (Array.isArray(p) ? resolveCoordPair(p[0], p[1], rect) : resolveCoordPair(p?.x, p?.y, rect)))
          .filter(Boolean);
        if (pts.length < 2) continue;
        if (type === 'polygon') {
          pts.push(pts[0]);
        }
        resolved.push({ points: pts, smooth: type !== 'polygon' });
      }
    }
    return resolved;
  }

  async function dispatchDomCanvasStrokes(canvasEl, resolvedStrokes, reason) {
    const Overlay = globalThis.YogiContent.Overlay;
    let totalPts = 0;
    for (const stroke of resolvedStrokes) {
      const pts = stroke.points || [];
      if (pts.length < 2) continue;
      const [sx, sy] = pts[0];
      Overlay.moveCursor(sx, sy, reason || '');
      canvasEl.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, clientX: sx, clientY: sy, button: 0, buttons: 1, pointerId: 1, pointerType: 'mouse' }));
      canvasEl.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, clientX: sx, clientY: sy, button: 0, buttons: 1 }));

      for (let i = 1; i < pts.length; i++) {
        const [x, y] = pts[i];
        canvasEl.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0, buttons: 1, pointerId: 1, pointerType: 'mouse' }));
        canvasEl.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0, buttons: 1 }));
        if (i % 4 === 0 || i === pts.length - 1) {
          Overlay.moveCursor(x, y, reason || '');
        }
        totalPts++;
        await sleep(6);
      }

      const [ex, ey] = pts[pts.length - 1];
      canvasEl.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, cancelable: true, clientX: ex, clientY: ey, button: 0, buttons: 0, pointerId: 1, pointerType: 'mouse' }));
      canvasEl.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true, clientX: ex, clientY: ey, button: 0, buttons: 0 }));
      await sleep(24);
    }
    return totalPts;
  }

  async function executeSingle(action, { fast = false } = {}) {
    const Observer = globalThis.YogiContent.Observer;
    const Overlay = globalThis.YogiContent.Overlay;
    const { tool, args = {} } = action || {};

    if (tool === 'wait') {
      const ms = Math.min(4000, Math.max(200, Number(args.ms) || 600));
      await sleep(ms);
      return { outcome: 'changed', detail: `waited ${ms}ms` };
    }

    if (tool === 'find_in_page') {
      const res = Observer.findInPage(args.query || '');
      await sleep(120);
      return {
        outcome: res.count > 0 ? 'changed' : 'no_change',
        detail: res.count > 0 ? `found ${res.count} matches for "${args.query}"` : `no matches for "${args.query}"`,
        extractedData: JSON.stringify(res),
      };
    }

    if (tool === 'extract_content') {
      const text = Observer.extractContent(args.scope || 'main');
      return {
        outcome: 'changed',
        detail: `extracted:${args.scope || 'main'} (${text.length} chars)`,
        extractedData: text,
      };
    }

    if (tool === 'draw_canvas') {
      const targetInfo = findPrimaryCanvas(args.ref);
      const rect = targetInfo
        ? await revealElement(targetInfo.el, targetInfo.frameOffset)
        : { left: 0, top: 0, width: window.innerWidth || 1200, height: window.innerHeight || 800 };

      const resolvedStrokes = resolveCanvasStrokes(args.strokes, rect);
      if (!resolvedStrokes.length) {
        return { outcome: 'error', detail: 'no_valid_canvas_strokes' };
      }

      const firstPt = resolvedStrokes[0].points[0];
      Overlay.moveCursor(firstPt[0], firstPt[1], args.reason || '');
      if (args.reason) Overlay.showCaption(args.reason, { isExplicitAnnotation: false });

      if (args.domDirect && targetInfo?.el) {
        const pts = await dispatchDomCanvasStrokes(targetInfo.el, resolvedStrokes, args.reason || '');
        return {
          outcome: pts > 0 ? 'changed' : 'no_change',
          detail: `dom_draw_canvas(${resolvedStrokes.length} strokes, ${pts} pts)`,
        };
      }

      return {
        needsCdp: true,
        cdpTool: 'draw_canvas',
        resolvedStrokes,
        reason: args.reason || '',
        point: { x: firstPt[0], y: firstPt[1] },
        outcome: 'no_change',
        detail: `cdp_draw_canvas_requested(${resolvedStrokes.length})`,
      };
    }

    if (tool === 'annotate') {
      let targetRect = null;
      if (args.ref) {
        const info = Observer.getElementInfo(args.ref);
        if (info) targetRect = await revealElement(info.el, info.frameOffset);
      } else if (args.textMatch) {
        const found = Observer.findTextRect(args.textMatch);
        if (found) {
          found.el?.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
          await sleep(150);
          const refreshed = Observer.findTextRect(args.textMatch);
          targetRect = refreshed?.rect || found.rect;
        }
      } else if (args.rect && Number.isFinite(args.rect.width)) {
        targetRect = args.rect;
      }

      Overlay.showAnnotation(targetRect, {
        style: args.style || 'box',
        color: args.color || null,
        clearPrevious: args.clearPrevious !== false,
        fromPoint: args.fromPoint || null,
        toPoint: args.toPoint || null,
        strokes: args.strokes || null,
        caption: args.caption || args.reason || '',
        reason: args.reason || '',
      });
      await sleep(180);
      return {
        outcome: 'changed',
        detail: `annotated:${args.style || 'box'}:${args.ref || args.textMatch || 'screen'}`,
      };
    }

    if (tool === 'scroll') {
      if (args.ref) {
        const target = Observer.resolve ? Observer.resolve(args.ref) : Observer.getElement?.(args.ref);
        if (target && typeof target.scrollIntoView === 'function') {
          target.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'nearest' });
          await sleep(160);
          return {
            outcome: 'changed',
            detail: `scrolled_into_view:${args.ref}`,
          };
        }
      }
      const pages = Number(args.amount) || 0.85;
      const beforeY = window.scrollY;

      if (args.direction === 'top') {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      } else if (args.direction === 'bottom') {
        const h = document.documentElement.scrollHeight;
        window.scrollTo({ top: h, behavior: 'smooth' });
      } else {
        const delta = Math.round(window.innerHeight * pages) * (args.direction === 'up' ? -1 : 1);
        window.scrollBy({ top: delta, behavior: 'smooth' });
      }
      await sleep(160);
      const afterY = window.scrollY;
      return {
        outcome: Math.abs(afterY - beforeY) > 4 ? 'changed' : 'no_change',
        detail: `scroll ${beforeY} -> ${afterY}`,
      };
    }

    if (tool === 'key') {
      const combo = String(args.combo || 'Enter');
      const parsed = parseKeyCombo(combo);
      const active = document.activeElement || document.body;
      const beforeUrl = location.href;
      const mutPromise = watchMutations(active.ownerDocument, 120);

      active.dispatchEvent(new KeyboardEvent('keydown', { ...parsed, bubbles: true, cancelable: true }));
      active.dispatchEvent(new KeyboardEvent('keyup', { ...parsed, bubbles: true, cancelable: true }));
      if (parsed.key === 'Enter' && !parsed.ctrlKey && !parsed.metaKey && active.form) {
        active.form.requestSubmit ? active.form.requestSubmit() : active.form.submit();
      }
      const mutations = await mutPromise;
      if (location.href !== beforeUrl) return { outcome: 'navigated', detail: location.href };
      if (mutations > 0) return { outcome: 'changed', detail: `key:${combo}` };
      return { needsCdp: true, cdpTool: 'key', combo, point: { x: 10, y: 10 }, outcome: 'no_change', detail: `key_fallback:${combo}` };
    }

    if (tool === 'drag') {
      let from = args.fromPoint || null;
      let to = args.toPoint || null;
      if (args.fromRef) {
        const info = Observer.getElementInfo(args.fromRef);
        if (!info) return { outcome: 'error', detail: `stale_ref:${args.fromRef}` };
        const r = await revealElement(info.el, info.frameOffset);
        from = { x: r.left + r.width / 2, y: r.top + r.height / 2 };
        Overlay.highlightRect(r, args.reason || '');
      }
      if (args.toRef) {
        const info = Observer.getElementInfo(args.toRef);
        if (!info) return { outcome: 'error', detail: `stale_ref:${args.toRef}` };
        const r = await revealElement(info.el, info.frameOffset);
        to = { x: r.left + r.width / 2, y: r.top + r.height / 2 };
      }
      if (!from || !to) return { outcome: 'error', detail: 'missing_drag_endpoints' };
      await sleep(100);
      return { needsCdp: true, cdpTool: 'drag', from, to, point: from, outcome: 'no_change', detail: 'cdp_drag_requested' };
    }

    if (tool === 'fill_vault_credential') {
      return fillVaultCredential(args);
    }

    // Element-targeted actions: highlight, hover, click, double_click, type, select
    const info = Observer.getElementInfo(args.ref);
    if (!info) {
      return { outcome: 'error', detail: `stale_ref:${args.ref}` };
    }
    const el = info.el;
    const rect = await revealElement(el, info.frameOffset);
    if (rect.width < 2 || rect.height < 2) {
      return { outcome: 'error', detail: `hidden_ref:${args.ref}` };
    }

    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const actionLabel = args.note || args.reason || (tool === 'type' ? `"${String(args.text || '').slice(0, 22)}"` : tool);
    Overlay.highlightRect(rect, actionLabel);
    if (!fast && typeof Overlay.waitForCursorSettle === 'function') {
      await Overlay.waitForCursorSettle();
    } else {
      await sleep(fast ? 80 : 140);
    }

    if (tool === 'highlight') {
      if (args.note) Overlay.showCaption(args.note, { isExplicitAnnotation: true });
      return { outcome: 'changed', detail: `highlighted:${args.ref}` };
    }

    if (tool === 'hover') {
      const mutPromise = watchMutations(el.ownerDocument, 120);
      el.dispatchEvent(new PointerEvent('pointerover', { bubbles: true, clientX: cx, clientY: cy }));
      el.dispatchEvent(new PointerEvent('pointerenter', { bubbles: false, clientX: cx, clientY: cy }));
      el.dispatchEvent(new MouseEvent('mouseover', { bubbles: true, clientX: cx, clientY: cy }));
      el.dispatchEvent(new MouseEvent('mouseenter', { bubbles: false, clientX: cx, clientY: cy }));
      el.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: cx, clientY: cy }));
      const mutations = await mutPromise;
      return {
        needsCdp: true,
        cdpTool: 'hover',
        point: { x: cx, y: cy },
        outcome: mutations > 0 ? 'changed' : 'no_change',
        detail: `hover:${args.ref}`,
      };
    }

    if (tool === 'double_click') {
      const beforeUrl = location.href;
      Overlay.pulseClick();
      const mutPromise = watchMutations(el.ownerDocument, 120);
      el.focus?.({ preventScroll: true });
      el.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, clientX: cx, clientY: cy, detail: 1 }));
      el.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, clientX: cx, clientY: cy, detail: 1 }));
      el.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: cx, clientY: cy, detail: 1 }));
      el.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, clientX: cx, clientY: cy, detail: 2 }));
      el.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, clientX: cx, clientY: cy, detail: 2 }));
      el.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, clientX: cx, clientY: cy, detail: 2 }));
      const mutations = await mutPromise;
      if (location.href !== beforeUrl) return { outcome: 'navigated', detail: location.href };
      if (mutations > 0) return { outcome: 'changed', detail: `dblclicked:${args.ref}` };
      return { needsCdp: true, cdpTool: 'double_click', point: { x: cx, y: cy }, outcome: 'no_change', detail: 'dblclick_cdp' };
    }

    if (tool === 'click') {
      const button = args.button || 'left';
      const beforeUrl = location.href;
      const beforeActive = el.ownerDocument.activeElement;
      const unobstructed = isUnobstructed(el, rect);
      Overlay.pulseClick();

      if (button !== 'left' || !unobstructed) {
        return {
          needsCdp: true,
          cdpTool: 'click',
          button,
          point: { x: cx, y: cy },
          outcome: 'no_change',
          detail: button !== 'left' ? `cdp_${button}_click` : 'obstructed_cdp',
        };
      }

      const mutPromise = watchMutations(el.ownerDocument, 120);
      el.focus?.({ preventScroll: true });
      el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: cx, clientY: cy }));
      el.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, clientX: cx, clientY: cy }));
      el.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, clientX: cx, clientY: cy }));
      el.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, clientX: cx, clientY: cy }));
      el.click();

      const mutations = await mutPromise;
      if (location.href !== beforeUrl) return { outcome: 'navigated', detail: location.href };
      if (mutations > 0 || el.ownerDocument.activeElement !== beforeActive) {
        return { outcome: 'changed', detail: `clicked:${args.ref}` };
      }
      return { needsCdp: true, cdpTool: 'click', button: 'left', point: { x: cx, y: cy }, outcome: 'no_change', detail: 'click_no_dom_effect' };
    }

    if (tool === 'type') {
      const text = String(args.text ?? '');
      const clearFirst = args.clearFirst !== false;
      const beforeUrl = location.href;
      Overlay.pulseClick();

      const target = await resolveEditableTarget(el, el.ownerDocument);
      if (!target) {
        return {
          needsCdp: true,
          cdpTool: 'type',
          text,
          submit: Boolean(args.submit),
          clearFirst,
          point: { x: cx, y: cy },
          ref: args.ref,
          outcome: 'no_change',
          detail: 'wrapper_not_editable_cdp',
        };
      }

      const targetRect = target === el ? rect : await revealElement(target, info.frameOffset);
      const tx = targetRect.left + targetRect.width / 2;
      const ty = targetRect.top + targetRect.height / 2;

      const isRich = Boolean(
        target.isContentEditable ||
        target.closest?.('[data-lexical-editor], .ProseMirror, [data-slate-editor], .ql-editor') ||
        (['textbox', 'searchbox'].includes(target.getAttribute?.('role')) &&
          target.tagName !== 'INPUT' &&
          target.tagName !== 'TEXTAREA')
      );

      if (isRich || (target.tagName !== 'INPUT' && target.tagName !== 'TEXTAREA')) {
        return {
          needsCdp: true,
          cdpTool: 'type',
          text,
          submit: Boolean(args.submit),
          clearFirst,
          point: { x: tx, y: ty },
          ref: args.ref,
          outcome: 'no_change',
          detail: 'rich_editor_cdp',
        };
      }

      target.focus?.({ preventScroll: true });
      target.click?.();
      const nextVal = clearFirst ? text : (target.value || '') + text;
      setNativeValue(target, nextVal);
      target.dispatchEvent(new InputEvent('input', { bubbles: true, data: text, inputType: 'insertText' }));
      target.dispatchEvent(new Event('change', { bubbles: true }));

      await sleep(50);
      if (location.href !== beforeUrl) return { outcome: 'navigated', detail: location.href };

      const readBack = String(target.value || '');
      const verified = text.length === 0
        ? (clearFirst ? readBack.length === 0 : true)
        : (readBack.includes(text) || (clearFirst && text.length > 24 && readBack.includes(text.slice(0, 24)) && readBack.length >= text.length * 0.8));

      if (!verified) {
        return {
          needsCdp: true,
          cdpTool: 'type',
          text,
          submit: Boolean(args.submit),
          clearFirst,
          point: { x: tx, y: ty },
          ref: args.ref,
          outcome: 'no_change',
          detail: 'type_verify_failed_cdp',
        };
      }

      if (args.submit) {
        const mutPromise = watchMutations(target.ownerDocument, 120);
        target.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, bubbles: true, cancelable: true }));
        target.dispatchEvent(new KeyboardEvent('keyup', { key: 'Enter', code: 'Enter', keyCode: 13, bubbles: true, cancelable: true }));
        if (target.form) {
          target.form.requestSubmit ? target.form.requestSubmit() : target.form.submit();
        }
        await mutPromise;
        if (location.href !== beforeUrl) return { outcome: 'navigated', detail: location.href };
      }

      return { outcome: 'changed', detail: `typed:${args.ref}` };
    }

    if (tool === 'select') {
      const targetVal = String(args.value || '').trim().toLowerCase();
      if (el.tagName.toLowerCase() === 'select') {
        const match = [...el.options].find(
          (o) => o.value.toLowerCase() === targetVal || o.text.trim().toLowerCase().includes(targetVal)
        );
        if (!match) return { outcome: 'no_change', detail: `option_not_found:${args.value}` };
        const win = el.ownerDocument?.defaultView || window;
        const setter = win.HTMLSelectElement?.prototype
          ? Object.getOwnPropertyDescriptor(win.HTMLSelectElement.prototype, 'value')?.set
          : null;
        if (setter) setter.call(el, match.value);
        else el.value = match.value;
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
        return { outcome: 'changed', detail: `selected:${match.text}` };
      }
      el.click();
      await sleep(140);
      const options = [...el.ownerDocument.querySelectorAll('[role="option"], [role="menuitem"], li')];
      const match = options.find((o) => {
        const txt = (o.innerText || o.textContent || '').trim().toLowerCase();
        return txt && (txt === targetVal || txt.includes(targetVal));
      });
      if (match) {
        match.click();
        await sleep(90);
        return { outcome: 'changed', detail: `selected_aria:${args.value}` };
      }
      return { outcome: 'no_change', detail: `combobox_option_not_found:${args.value}` };
    }

    return { outcome: 'no_change', detail: `unsupported:${tool}` };
  }

  function applyVaultInputValue(el, val) {
    if (!el || typeof val !== 'string') return false;
    el.focus?.({ preventScroll: true });
    el.click?.();
    if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') {
      setNativeValue(el, val);
    } else if (el.isContentEditable) {
      el.textContent = val;
    } else {
      return false;
    }
    try {
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    } catch {}
    return true;
  }

  async function fillVaultCredential({
    ref = null,
    usernameRef = null,
    passwordRef = null,
    username = '',
    password = '',
    submit = false,
  } = {}) {
    try {
      window.__yogiVaultAutofilledAt = Date.now();
    } catch {}
    const Observer = globalThis.YogiContent.Observer;
    const Overlay = globalThis.YogiContent.Overlay;
    const beforeUrl = location.href;
    const fallbackRefEl = ref ? Observer?.getElementInfo?.(ref)?.el || Observer?.getElement?.(ref) : null;

    let pwEl = passwordRef ? Observer?.getElementInfo?.(passwordRef)?.el || Observer?.getElement?.(passwordRef) : null;
    if (!pwEl && fallbackRefEl && String(fallbackRefEl.type || '').toLowerCase() === 'password') {
      pwEl = fallbackRefEl;
    }
    if (!pwEl) {
      const candidates = [...(document.querySelectorAll?.('input[type="password"]:not([disabled])') || [])];
      pwEl = candidates.find((el) => isUsableEditable(el)) || candidates[0] || null;
    }

    let userEl = usernameRef ? Observer?.getElementInfo?.(usernameRef)?.el || Observer?.getElement?.(usernameRef) : null;
    if (!userEl && fallbackRefEl && fallbackRefEl !== pwEl && String(fallbackRefEl.type || '').toLowerCase() !== 'password') {
      userEl = fallbackRefEl;
    }
    if (!userEl) {
      const scopeRoot = pwEl?.form || document;
      const userCandidates = [...(scopeRoot.querySelectorAll?.(
        'input[type="email"]:not([disabled]), input[autocomplete*="username" i]:not([disabled]), input[autocomplete="email" i]:not([disabled]), input[name*="user" i]:not([disabled]), input[name*="email" i]:not([disabled]), input[name*="id" i]:not([disabled]), input[name*="login" i]:not([disabled]), input[type="text"]:not([disabled]), input:not([type]):not([disabled])'
      ) || [])];
      userEl = userCandidates.find((el) => el !== pwEl && isUsableEditable(el)) || null;
    }

    let filledCount = 0;
    if (userEl && typeof username === 'string' && username.length > 0) {
      try {
        const uRect = await revealElement(userEl);
        Overlay?.highlightRect?.(uRect, '');
      } catch {}
      if (applyVaultInputValue(userEl, username)) filledCount += 1;
    }
    if (pwEl && typeof password === 'string' && password.length > 0) {
      try {
        const pRect = await revealElement(pwEl);
        Overlay?.highlightRect?.(pRect, '');
      } catch {}
      if (applyVaultInputValue(pwEl, password)) filledCount += 1;
    }

    if (filledCount === 0) {
      return { outcome: 'no_change', detail: 'vault_fields_not_found' };
    }

    if (submit) {
      const target = pwEl || userEl;
      try {
        target?.dispatchEvent?.(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, bubbles: true, cancelable: true }));
        target?.dispatchEvent?.(new KeyboardEvent('keyup', { key: 'Enter', code: 'Enter', keyCode: 13, bubbles: true, cancelable: true }));
        if (target?.form) {
          target.form.requestSubmit ? target.form.requestSubmit() : target.form.submit();
        }
      } catch {}
      await sleep(120);
      if (location.href !== beforeUrl) {
        return { outcome: 'navigated', detail: 'Filled Yogi Vault credential' };
      }
    }

    return { outcome: 'changed', detail: 'Filled Yogi Vault credential' };
  }

  function verifyField({ ref, text, clearFirst = true } = {}) {
    const Observer = globalThis.YogiContent.Observer;
    const el = ref ? Observer?.getElement?.(ref) : null;
    let target = el ? resolveEditableTargetSync(el, el.ownerDocument) : null;
    if (!target) {
      const deep = getDeepActiveElement(document);
      if (
        deep &&
        (isDirectEditable(deep) || ['textbox', 'searchbox'].includes(deep.getAttribute?.('role')))
      ) {
        target = deep;
      }
    }
    if (!target) return { verified: false, value: '' };

    const value = (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')
      ? String(target.value ?? '')
      : String(target.innerText ?? target.textContent ?? '');
    const normVal = value.trim();
    const normText = String(text ?? '').trim();
    const collapsedVal = normVal.replace(/\s+/g, ' ');
    const collapsedText = normText.replace(/\s+/g, ' ');
    const verified = normText.length === 0
      ? (clearFirst ? normVal.length === 0 : true)
      : (
          normVal.includes(normText) ||
          collapsedVal.includes(collapsedText) ||
          (clearFirst && normText.length > 24 && collapsedVal.includes(collapsedText.slice(0, 24)) && collapsedVal.length >= collapsedText.length * 0.8)
        );
    return { verified, value };
  }

  async function execute(action) {
    if (action?.tool === 'batch_actions' && Array.isArray(action.args?.steps)) {
      const steps = action.args.steps.slice(0, 6);
      const details = [];
      for (let i = 0; i < steps.length; i++) {
        const sub = steps[i];
        const res = await executeSingle({ tool: sub.tool, args: { ...sub, reason: action.args.reason } }, { fast: true });
        details.push(`${sub.tool}:${res.outcome}`);
        if (res.outcome === 'navigated') {
          return { outcome: 'navigated', detail: `batch(${i + 1}/${steps.length}): ${details.join(', ')}` };
        }
        if (res.outcome === 'error') {
          return { outcome: 'error', detail: `batch_failed(${i + 1}/${steps.length}): ${res.detail}` };
        }
        if (res.needsCdp) {
          return {
            ...res,
            remainingSteps: steps.slice(i + 1),
            detail: `batch_cdp(${i + 1}/${steps.length}): ${details.join(', ')}`,
          };
        }
        if (i < steps.length - 1) await sleep(45);
      }
      return { outcome: 'changed', detail: `batch(${steps.length}): ${details.join(', ')}` };
    }
    return executeSingle(action);
  }

  return Object.freeze({ execute, fillVaultCredential, resolveCanvasStrokes, resolveEditableTarget, verifyField });
})();
