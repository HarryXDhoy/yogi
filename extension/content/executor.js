// Verified Action Executor v2.1
// Supports click, double_click, hover, type, select (native + ARIA combobox), drag, key,
// scroll, batch_actions (2-4 safe micro-steps), find_in_page, extract_content, annotate, highlight.
globalThis.YogiContent = globalThis.YogiContent || {};

globalThis.YogiContent.Executor = (() => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  function setNativeValue(el, value) {
    const win = el.ownerDocument?.defaultView || window;
    const proto = el.tagName === 'TEXTAREA'
      ? win.HTMLTextAreaElement.prototype
      : win.HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
    if (setter) setter.call(el, value);
    else el.value = value;
  }

  async function revealElement(el, frameOffset = { left: 0, top: 0 }) {
    const r0 = el.getBoundingClientRect();
    const topGlobal = r0.top + frameOffset.top;
    const bottomGlobal = r0.bottom + frameOffset.top;
    const inView = topGlobal >= 40 && bottomGlobal <= window.innerHeight - 40;
    if (!inView) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'center' });
      await sleep(260);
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

  function watchMutations(doc, durationMs = 220) {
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
      await sleep(240);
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

    if (tool === 'annotate') {
      let targetRect = null;
      if (args.ref) {
        const info = Observer.getElementInfo(args.ref);
        if (info) targetRect = await revealElement(info.el, info.frameOffset);
      } else if (args.textMatch) {
        const found = Observer.findTextRect(args.textMatch);
        if (found) {
          found.el?.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
          await sleep(260);
          const refreshed = Observer.findTextRect(args.textMatch);
          targetRect = refreshed?.rect || found.rect;
        }
      } else if (args.rect && Number.isFinite(args.rect.width)) {
        targetRect = args.rect;
      }

      if (targetRect) {
        Overlay.showAnnotation(targetRect, {
          style: args.style || 'box',
          caption: args.caption || args.reason || '',
        });
      } else if (args.caption) {
        Overlay.showCaption(args.caption);
      }
      await sleep(320);
      return {
        outcome: 'changed',
        detail: `annotated:${args.ref || args.textMatch || 'caption'}`,
      };
    }

    if (tool === 'scroll') {
      const target = args.ref ? Observer.getElement(args.ref) : null;
      const pages = Number(args.amount) || 0.85;
      const beforeY = target ? target.scrollTop : window.scrollY;

      if (args.direction === 'top') {
        (target || window).scrollTo({ top: 0, behavior: 'smooth' });
      } else if (args.direction === 'bottom') {
        const h = target ? target.scrollHeight : document.documentElement.scrollHeight;
        (target || window).scrollTo({ top: h, behavior: 'smooth' });
      } else {
        const delta = Math.round((target ? target.clientHeight : window.innerHeight) * pages) * (args.direction === 'up' ? -1 : 1);
        (target || window).scrollBy({ top: delta, behavior: 'smooth' });
      }
      await sleep(300);
      const afterY = target ? target.scrollTop : window.scrollY;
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
      const mutPromise = watchMutations(active.ownerDocument, 220);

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
      await sleep(180);
      return { needsCdp: true, cdpTool: 'drag', from, to, point: from, outcome: 'no_change', detail: 'cdp_drag_requested' };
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
    Overlay.highlightRect(rect, args.note || args.reason || '');
    await sleep(fast ? 160 : 300);

    if (tool === 'highlight') {
      if (args.note) Overlay.showCaption(args.note);
      return { outcome: 'changed', detail: `highlighted:${args.ref}` };
    }

    if (tool === 'hover') {
      const mutPromise = watchMutations(el.ownerDocument, 200);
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
      const mutPromise = watchMutations(el.ownerDocument, 240);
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

      const mutPromise = watchMutations(el.ownerDocument, 220);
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
      el.focus?.({ preventScroll: true });
      el.click?.();

      const mutPromise = watchMutations(el.ownerDocument, 220);
      if (el.isContentEditable) {
        if (clearFirst) el.textContent = '';
        el.ownerDocument.execCommand?.('insertText', false, text) || (el.textContent += text);
        el.dispatchEvent(new InputEvent('input', { bubbles: true, data: text, inputType: 'insertText' }));
      } else {
        const nextVal = clearFirst ? text : (el.value || '') + text;
        setNativeValue(el, nextVal);
        el.dispatchEvent(new InputEvent('input', { bubbles: true, data: text, inputType: 'insertText' }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
      }

      if (args.submit) {
        el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, bubbles: true, cancelable: true }));
        el.dispatchEvent(new KeyboardEvent('keyup', { key: 'Enter', code: 'Enter', keyCode: 13, bubbles: true, cancelable: true }));
        if (el.form) {
          el.form.requestSubmit ? el.form.requestSubmit() : el.form.submit();
        }
      }

      const mutations = await mutPromise;
      const verifiedValue = el.isContentEditable ? el.textContent : el.value;
      if (location.href !== beforeUrl) return { outcome: 'navigated', detail: location.href };
      if ((verifiedValue || '').includes(text.slice(0, 12))) {
        return { outcome: 'changed', detail: `typed:${args.ref}` };
      }
      if (mutations > 0) return { outcome: 'changed', detail: `typed_mutated:${args.ref}` };
      return { needsCdp: true, cdpTool: 'type', text, submit: Boolean(args.submit), point: { x: cx, y: cy }, outcome: 'no_change', detail: 'type_fallback' };
    }

    if (tool === 'select') {
      const targetVal = String(args.value || '').trim().toLowerCase();
      if (el.tagName.toLowerCase() === 'select') {
        const match = [...el.options].find(
          (o) => o.value.toLowerCase() === targetVal || o.text.trim().toLowerCase().includes(targetVal)
        );
        if (!match) return { outcome: 'no_change', detail: `option_not_found:${args.value}` };
        el.value = match.value;
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
        return { outcome: 'changed', detail: `selected:${match.text}` };
      }
      // ARIA combobox / custom dropdown support
      el.click();
      await sleep(240);
      const options = [...el.ownerDocument.querySelectorAll('[role="option"], [role="menuitem"], li')];
      const match = options.find((o) => {
        const txt = (o.innerText || o.textContent || '').trim().toLowerCase();
        return txt && (txt === targetVal || txt.includes(targetVal));
      });
      if (match) {
        match.click();
        await sleep(140);
        return { outcome: 'changed', detail: `selected_aria:${args.value}` };
      }
      return { outcome: 'no_change', detail: `combobox_option_not_found:${args.value}` };
    }

    return { outcome: 'no_change', detail: `unsupported:${tool}` };
  }

  async function execute(action) {
    if (action?.tool === 'batch_actions' && Array.isArray(action.args?.steps)) {
      const steps = action.args.steps.slice(0, 4);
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
            detail: `batch_cdp(${i + 1}/${steps.length}): ${details.join(', ')}`,
          };
        }
        await sleep(110);
      }
      return { outcome: 'changed', detail: `batch(${steps.length}): ${details.join(', ')}` };
    }
    return executeSingle(action);
  }

  return Object.freeze({ execute });
})();
