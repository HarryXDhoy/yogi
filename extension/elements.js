(() => {
  const uiText = globalThis.YogiI18n?.message || String.raw;
  if (globalThis.YogiElements) return;
  const selector =
    'button,a[href],input:not([type=hidden]):not([type=password]),textarea,select,summary,[contenteditable]:not([contenteditable=false]),[role=searchbox],[role=spinbutton],[role=radio],[role=button],[role=link],[role=textbox],[role=slider],[role=combobox],[role=tab],[role=checkbox],[role=switch]';
  const clean = (str) =>
    String(str || '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 84);
  function role(el) {
    const explicit = el
      .getAttribute('role')
      ?.trim()
      .split(/\s+/)
      .find((r) =>
        /^(button|link|textbox|searchbox|spinbutton|slider|combobox|tab|checkbox|switch|radio|menuitem|listbox)$/.test(
          r,
        ),
      );
    return (
      explicit ||
      { A: 'link', BUTTON: 'button', TEXTAREA: 'textbox', SELECT: 'combobox', SUMMARY: 'button' }[
        el.tagName
      ] ||
      {
        range: 'slider',
        image: 'button',
        number: 'spinbutton',
        search: 'searchbox',
        checkbox: 'checkbox',
        button: 'button',
        submit: 'button',
        reset: 'button',
        radio: 'radio',
      }[el.type] ||
      'textbox'
    );
  }
  function referenceLabel(el) {
    const privateText = '[hidden],[inert],[aria-hidden="true"],[data-private],[data-sensitive],input,textarea,select,[contenteditable]:not([contenteditable=false])';
    if (!el?.checkVisibility?.({checkOpacity:true,checkVisibilityCSS:true}) || el.closest(privateText)) return '';
    if (!el.querySelector(privateText)) return clean(el.innerText);
    const parts = [];
    const walk = node => {
      for (const child of node.childNodes) {
        if (child.nodeType === 3) parts.push(child.nodeValue);
        else if (child.nodeType === 1 && !child.matches(privateText) && child.checkVisibility({checkOpacity:true,checkVisibilityCSS:true})) walk(child);
      }
    };
    walk(el);
    return clean(parts.join(' '));
  }
  function label(el) {
    const ownRoot = el.getRootNode();
    const ids = el.getAttribute('aria-labelledby')?.trim().split(/\s+/) || [];
    const named = ids
      .map((id) => referenceLabel(ownRoot.getElementById?.(id)))
      .filter(Boolean)
      .join(' ');
    const editable =
      el.isContentEditable || el.matches('textarea,input,[role=textbox],[role=searchbox]');
    const authored = clean(named) || clean(el.getAttribute('aria-label')) ||
      clean(Array.from(el.labels || [], l => l.innerText).join(' '));
    if (authored) return authored;
    if (el.tagName==='SELECT') return clean(el.title) || clean(el.name) || uiText`선택 목록`;
    // On a button the caption is its name; a tooltip often only gives a shortcut.
    // Input-button values are captions. Do not read values from editable fields.
    if (el.matches('input[type=button],input[type=submit],input[type=reset]'))
      return clean(el.value) || clean(el.title) || clean(el.name);
    if (editable)
      return (el.matches('input[type=image]') && clean(el.getAttribute('alt'))) ||
        clean(el.getAttribute('placeholder')) || clean(el.title) || clean(el.name);
    return clean(el.innerText) || clean(el.querySelector('img[alt]')?.alt) ||
      clean(el.querySelector('svg title')?.textContent) || clean(el.title);
  }
  function visible(el) {
    if (
      !el?.isConnected ||
      el.matches(':disabled') ||
      el.closest('[inert],[aria-hidden=true],[aria-disabled=true]')
    )
      return false;
    const r = el.getBoundingClientRect();
    const l = Math.max(0, r.left),
      t = Math.max(0, r.top),
      right = Math.min(innerWidth, r.right),
      b = Math.min(innerHeight, r.bottom);
    if (
      right - l < 2 ||
      b - t < 2 ||
      !el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })
    )
      return false;
    // The composed hit path respects clipping, sticky headers and modal overlays.
    return [
      [0.5, 0.5],
      [0.15, 0.5],
      [0.85, 0.5],
      [0.5, 0.2],
      [0.5, 0.8],
    ].some(([fx, fy]) => {
      const x = l + (right - l) * fx,
        y = t + (b - t) * fy;
      let hit = document.elementFromPoint(x, y);
      while (hit) {
        if (hit === el || el.contains(hit)) return true;
        const next = hit.shadowRoot?.elementFromPoint(x, y);
        if (!next || next === hit) break;
        hit = next;
      }
      return false;
    });
  }
  function anchor(el) {
    if (visible(el)) return el;
    // MathQuill paints its editable field around a zero-size native textarea.
    // Its read-only notation also contains textareas, marked aria-hidden.
    if (!el.matches('textarea[aria-labelledby]:not([aria-hidden=true]):not(:disabled)')) return null;
    const field = el.closest('[class*="mq-editable-field"]');
    return field && visible(field) ? field : null;
  }
  function* roots(host) {
    const pending = [document];
    for (const root of pending) {
      yield root;
      for (const node of root.querySelectorAll('*'))
        if (node !== host && node.shadowRoot) pending.push(node.shadowRoot);
    }
  }
  function withinRegion(el, within) {
    if (!within) return true;
    for (let node = el; node; node = node.getRootNode().host)
      if (within.contains(node)) return true;
    return false;
  }
  function* controls(host, within) {
    for (const root of roots(host)) {
      for (const el of root.querySelectorAll(selector))
        if (el !== host && el.type !== 'password' && withinRegion(el, within)) yield el;
    }
  }
  function collect(question, host, within, limit = 75) {
    const result = [], words = question.toLowerCase().match(/[\p{L}\d]{2,}/gu) || [];
    for (const el of controls(host, within)) {
      const surface = anchor(el);
      if (!surface) continue;
      const name = label(el);
      if (!name) continue;
      const relevance = words.filter(w => name.toLowerCase().includes(w)).length;
      result.push({ element: el, anchor: surface, name, role: role(el), relevance });
    }
    return result.sort((a, b) => b.relevance - a.relevance).slice(0, limit);
  }
  function safeButton(el) {
    if (!visible(el) || el.isContentEditable || el.form || el.closest('form,a[href]')) return false;
    const name = label(el);
    // A benign ARIA name or shortcut tooltip must not mask an explicit side effect.
    const descriptions = [name, el.innerText, el.title, el.getAttribute('aria-label')].join(' ');
    if (
      !name || /전송|보내|송금|이체|출금|결제|구매|주문|삭제|제거|탈퇴|해지|공유|게시|확정|동의|승인|저장|제출|send|pay|buy|order|checkout|withdraw|transfer (?:funds|money)|delete|erase|unsubscribe|remove|submit|purchase|publish|confirm|authorize|share|save/i.test(descriptions)
    )
      return false;
    if (el.matches('details > summary:first-of-type')) return true;
    if (el.matches('[role=tab][aria-controls][aria-selected=false]') && el.closest('[role=tablist]')) {
      const panel = el.getRootNode().getElementById(el.getAttribute('aria-controls'));
      return panel?.getAttribute('role') === 'tabpanel';
    }
    // A type-less button without a form owner cannot submit a form. Also allow
    // keyboard-operable ARIA buttons, but only with an identified disclosure.
    const native = el.tagName === 'BUTTON' && role(el) === 'button' && (!el.hasAttribute('type') || el.type === 'button');
    const ariaButton = el.matches('div[role=button],span[role=button]') && el.tabIndex >= 0;
    if ((!native && !ariaButton) || !/^(true|false)$/.test(el.getAttribute('aria-expanded'))) return false;
    const panel = el.getRootNode().getElementById(el.getAttribute('aria-controls') || '');
    if (!panel || panel === el || el.contains(panel) || panel.contains(el)) return false;
    if (/펼치|접기|도움말|상세\s*보기|자세히|열기|더\s*보기|expand|collapse|show (?:details|more)|help|toggle/i.test(name)) return true;
    // An accordion heading often names a topic rather than saying “expand”.
    return !!el.id && !!el.closest('h1,h2,h3,h4,h5,h6,[role=heading]') &&
      panel.getAttribute('role') === 'region' &&
      (panel.getAttribute('aria-labelledby') || '').split(/\s+/).includes(el.id);
  }
  return void (globalThis.YogiElements = { visible, anchor, label, role, collect, safeButton, roots, controls });
})();
