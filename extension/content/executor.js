// Verified Action Executor with pre-flight checks, HeyClicky cursor choreography,
// CDP fallback signaling, and post-action DOM/URL verification.
globalThis.YogiContent = globalThis.YogiContent || {};

globalThis.YogiContent.Executor = (() => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  function setNativeValue(el, value) {
    const proto = el.tagName === 'TEXTAREA'
      ? HTMLTextAreaElement.prototype
      : HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
    if (setter) setter.call(el, value);
    else el.value = value;
  }

  async function revealElement(el) {
    const r = el.getBoundingClientRect();
    const inView = r.top >= 40 && r.bottom <= window.innerHeight - 40;
    if (!inView) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'center' });
      await sleep(280);
    }
    return el.getBoundingClientRect();
  }

  function isUnobstructed(el, rect) {
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const hit = document.elementFromPoint(cx, cy);
    if (!hit) return true;
    return hit === el || el.contains(hit) || hit.contains(el);
  }

  function watchMutations(durationMs = 200) {
    return new Promise((resolve) => {
      let count = 0;
      const obs = new MutationObserver((records) => {
        count += records.length;
      });
      obs.observe(document.body || document.documentElement, {
        childList: true,
        subtree: true,
        attributes: true,
        characterData: true,
      });
      setTimeout(() => {
        obs.disconnect();
        resolve(count);
      }, durationMs);
    });
  }

  async function execute(action) {
    const Observer = globalThis.YogiContent.Observer;
    const Overlay = globalThis.YogiContent.Overlay;
    const { tool, args = {} } = action || {};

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
      await sleep(320);
      const afterY = target ? target.scrollTop : window.scrollY;
      return {
        outcome: Math.abs(afterY - beforeY) > 4 ? 'changed' : 'no_change',
        detail: `scroll ${beforeY} -> ${afterY}`,
      };
    }

    if (tool === 'key') {
      const combo = String(args.combo || 'Enter');
      const active = document.activeElement || document.body;
      const beforeUrl = location.href;
      const mutPromise = watchMutations(220);

      active.dispatchEvent(new KeyboardEvent('keydown', { key: combo, bubbles: true, cancelable: true }));
      active.dispatchEvent(new KeyboardEvent('keyup', { key: combo, bubbles: true, cancelable: true }));
      if (combo === 'Enter' && active.form) {
        active.form.requestSubmit ? active.form.requestSubmit() : active.form.submit();
      }
      const mutations = await mutPromise;
      if (location.href !== beforeUrl) return { outcome: 'navigated', detail: location.href };
      if (mutations > 0) return { outcome: 'changed', detail: `key:${combo}` };
      return { needsCdp: true, point: { x: 10, y: 10 }, outcome: 'no_change', detail: `key_fallback:${combo}` };
    }

    // Element-targeted actions: highlight, click, type, select
    const el = Observer.getElement(args.ref);
    if (!el) {
      return { outcome: 'error', detail: `stale_ref:${args.ref}` };
    }

    const rect = await revealElement(el);
    if (rect.width < 2 || rect.height < 2) {
      return { outcome: 'error', detail: `hidden_ref:${args.ref}` };
    }

    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    Overlay.highlightRect(rect, args.note || args.reason || '');
    await sleep(340);

    if (tool === 'highlight') {
      return { outcome: 'changed', detail: `highlighted:${args.ref}` };
    }

    if (tool === 'click') {
      const beforeUrl = location.href;
      const beforeActive = document.activeElement;
      const unobstructed = isUnobstructed(el, rect);
      Overlay.pulseClick();

      if (!unobstructed) {
        // Obstructed by custom overlay/shadow wrapper: escalate to trusted CDP click at center
        return { needsCdp: true, point: { x: cx, y: cy }, outcome: 'no_change', detail: 'obstructed_cdp' };
      }

      const mutPromise = watchMutations(260);
      el.focus?.({ preventScroll: true });
      el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: cx, clientY: cy }));
      el.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, clientX: cx, clientY: cy }));
      el.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, clientX: cx, clientY: cy }));
      el.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, clientX: cx, clientY: cy }));
      el.click();

      const mutations = await mutPromise;
      if (location.href !== beforeUrl) return { outcome: 'navigated', detail: location.href };
      if (mutations > 0 || document.activeElement !== beforeActive) {
        return { outcome: 'changed', detail: `clicked:${args.ref}` };
      }
      return { needsCdp: true, point: { x: cx, y: cy }, outcome: 'no_change', detail: 'click_no_dom_effect' };
    }

    if (tool === 'type') {
      const text = String(args.text ?? '');
      const clearFirst = args.clearFirst !== false;
      const beforeUrl = location.href;
      Overlay.pulseClick();
      el.focus?.({ preventScroll: true });
      el.click?.();

      const mutPromise = watchMutations(240);
      if (el.isContentEditable) {
        if (clearFirst) el.textContent = '';
        document.execCommand?.('insertText', false, text) || (el.textContent += text);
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
      return { needsCdp: true, point: { x: cx, y: cy }, outcome: 'no_change', detail: 'type_fallback' };
    }

    if (tool === 'select') {
      if (el.tagName.toLowerCase() !== 'select') {
        return { outcome: 'error', detail: 'not_a_select' };
      }
      const targetVal = String(args.value || '').trim().toLowerCase();
      const match = [...el.options].find(
        (o) => o.value.toLowerCase() === targetVal || o.text.trim().toLowerCase().includes(targetVal)
      );
      if (!match) return { outcome: 'no_change', detail: `option_not_found:${args.value}` };
      el.value = match.value;
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
      return { outcome: 'changed', detail: `selected:${match.text}` };
    }

    return { outcome: 'no_change', detail: `unsupported:${tool}` };
  }

  return Object.freeze({ execute });
})();
