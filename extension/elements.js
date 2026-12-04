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
  function privateMetadata(node) {
    return (node.getAttributeNames?.() || []).some(key => key.startsWith('data-') &&
      (/(?:-ignore$|-(?:chat|message|conversation)(?:-|$))/i.test(key) ||
       /^(?:chat|message|conversation)(?:[-_ ]|$)/i.test(node.getAttribute(key))));
  }
  function containsPrivateMetadata(node) {
    if (privateMetadata(node)) return true;
    if (node.children?.length) {
      for (const child of node.querySelectorAll('*')) if (child.editContext || privateMetadata(child)) return true;
    }
    return false;
  }
  function referenceLabel(el) {
    const privateText = '[hidden],[inert],[aria-hidden="true"],[data-private],[data-sensitive],input,textarea,select,[contenteditable]:not([contenteditable=false])';
    if (!el?.checkVisibility?.({checkOpacity:true,checkVisibilityCSS:true}) || el.closest(privateText)) return '';
    for (let parent=el; parent; parent=parent.parentElement || parent.getRootNode?.().host) {
      if (privateMetadata(parent) || parent.editContext) return '';
    }
    if (!el.querySelector(privateText) && !containsPrivateMetadata(el)) return clean(el.innerText);
    const parts = [];
    const walk = node => {
      for (const child of node.childNodes) {
        if (child.nodeType === 3) parts.push(child.nodeValue);
        else if (child.nodeType === 1 && !child.matches(privateText) && !child.editContext && !privateMetadata(child) && child.checkVisibility({checkOpacity:true,checkVisibilityCSS:true})) walk(child);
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
      el.isContentEditable || !!el.editContext || el.matches('textarea,input,[role=textbox],[role=searchbox]');
    const authored = clean(named) || clean(el.getAttribute('aria-label')) ||
      clean(Array.from(el.labels || [], referenceLabel).join(' '));
    if (authored) return authored;
    if (el.tagName==='SELECT') return clean(el.title) || clean(el.name) || uiText`선택 목록`;
    // On a button the caption is its name; a tooltip often only gives a shortcut.
    // Input-button values are captions. Do not read values from editable fields.
    if (el.matches('input[type=button],input[type=submit],input[type=reset]'))
      return clean(el.value) || clean(el.title) || clean(el.name);
    if (editable)
      return (el.matches('input[type=image]') && clean(el.getAttribute('alt'))) ||
        clean(el.getAttribute('placeholder')) || clean(el.title) || clean(el.name);
    return (containsPrivateMetadata(el) ? referenceLabel(el) : clean(el.innerText)) || clean(el.querySelector('img[alt]')?.alt) ||
      clean(el.querySelector('svg title')?.textContent) || clean(el.title);
  }
  function hitPoint(el) {
    if (
      !el?.isConnected ||
      el.matches(':disabled') ||
      el.closest('[inert],[aria-hidden=true],[aria-disabled=true]')
    )
      return null;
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
      return null;
    // The composed hit path respects clipping, sticky headers and modal overlays.
    for (const [fx,fy] of [
      [0.5, 0.5],
      [0.15, 0.5],
      [0.85, 0.5],
      [0.5, 0.2],
      [0.5, 0.8],
    ]) {
      const x = l + (right - l) * fx,
        y = t + (b - t) * fy;
      let hit = document.elementFromPoint(x, y);
      while (hit) {
        if (hit === el || el.contains(hit)) return {x,y};
        const next = hit.shadowRoot?.elementFromPoint(x, y);
        if (!next || next === hit) break;
        hit = next;
      }
    }
    return null;
  }
  const visible = el => !!hitPoint(el);
  // These are privacy boundaries, never targets. Match command surfaces by their
  // semantics or terminal metadata even when they contain an ordinary textarea.
  const commandArea = '[role=log],[data-terminal],[aria-label*="terminal" i],[aria-roledescription*="terminal" i],[aria-label*="command line" i],[aria-label*="터미널"],[class*="terminal" i],[class$="term" i],[class*="term " i],[class*="term-" i]';
  function anchor(el) {
    if (visible(el)) return el;
    if (!el.matches('textarea,input:not([type=hidden]):not([type=password])') ||
        el.disabled || el.closest('[hidden],[inert],[aria-hidden=true],[aria-disabled=true]')) return null;
    // A visible associated label or a single-owner textbox can point out a
    // collapsed input. This does not grant permission to type into a hidden field.
    const labels = Array.from(el.labels || []).filter(label => label.control === el && visible(label));
    if (labels.length === 1) return labels[0];
    const owner = el.parentElement?.closest('[role=textbox],[role=searchbox],[role=combobox],[role=spinbutton]');
    if (!owner || !visible(owner)) return null;
    const fields = owner.querySelectorAll('input:not([type=hidden]),textarea,[contenteditable]:not([contenteditable=false])');
    return fields.length === 1 && fields[0] === el ? owner : null;
  }
  function* roots(host) {
    const pending = [document];
    for (const root of pending) {
      yield root;
      for (const node of root.querySelectorAll('*'))
        if (node !== host && node.shadowRoot) pending.push(node.shadowRoot);
    }
  }
  function* controls(host, trees = roots(host)) {
    for (const root of trees) {
      for (const el of root.querySelectorAll(selector + ',[tabindex]')) {
        if (el !== host && el.type !== 'password' && (el.editContext || !el.hasAttribute('tabindex') || el.matches(selector))) yield el;
      }
    }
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
  globalThis.YogiElements = {visible, hitPoint, anchor, label, role, safeButton, roots, controls, commandArea, privateMetadata, containsPrivateMetadata};
})();
