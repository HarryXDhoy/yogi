// Grounded interactive DOM/ARIA page observer with ephemeral refs (e1, e2, ...)
// Excludes password values, credit card inputs, OTP values, and Yogi's own Shadow DOM host.
globalThis.YogiContent = globalThis.YogiContent || {};

globalThis.YogiContent.Observer = (() => {
  const HOST_ID = 'yogi-v2-shadow-host';
  const SENSITIVE_RE = /(?:pass(?:word|wd|code)?|비밀번호|암호|otp|인증번호|card[\s_-]?num|카드번호|cvv|cvc|cc-number|cc-csc|cc-exp|주민등록|ssn)/i;
  const INTERACTIVE_SELECTOR = [
    'a[href]',
    'button',
    'input:not([type="hidden"])',
    'textarea',
    'select',
    '[contenteditable="true"]',
    '[role="button"]',
    '[role="link"]',
    '[role="textbox"]',
    '[role="searchbox"]',
    '[role="combobox"]',
    '[role="tab"]',
    '[role="menuitem"]',
    '[role="option"]',
    '[role="checkbox"]',
    '[role="radio"]',
    '[role="switch"]',
    '[tabindex]:not([tabindex="-1"])',
  ].join(',');

  let refMap = new Map();

  function isVisible(el) {
    if (!el || !el.isConnected) return false;
    if (el.closest && el.closest('#' + HOST_ID)) return false;
    const style = getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) return false;
    const rect = el.getBoundingClientRect();
    if (rect.width < 2 || rect.height < 2) return false;
    // Keep elements within or near viewport so offscreen controls slightly below fold are still discoverable
    const vh = window.innerHeight || 900;
    const vw = window.innerWidth || 1200;
    if (rect.bottom < -200 || rect.top > vh + 500 || rect.right < -100 || rect.left > vw + 200) return false;
    return true;
  }

  function cleanText(raw, maxLen = 100) {
    return String(raw || '').replace(/\s+/g, ' ').trim().slice(0, maxLen);
  }

  function getAccessibleLabel(el) {
    const aria = el.getAttribute('aria-label');
    if (aria) return cleanText(aria);
    const labelledBy = el.getAttribute('aria-labelledby');
    if (labelledBy) {
      const joined = labelledBy.split(/\s+/).map((id) => document.getElementById(id)?.innerText || '').join(' ');
      if (joined.trim()) return cleanText(joined);
    }
    if (el.id) {
      const labelEl = document.querySelector(`label[for="${CSS.escape(el.id)}"]`);
      if (labelEl?.innerText) return cleanText(labelEl.innerText);
    }
    const parentLabel = el.closest('label');
    if (parentLabel && parentLabel !== el) {
      const clone = parentLabel.cloneNode(true);
      clone.querySelectorAll('input,select,textarea').forEach((n) => n.remove());
      if (clone.textContent?.trim()) return cleanText(clone.textContent);
    }
    const tag = el.tagName.toLowerCase();
    if (tag === 'input' || tag === 'textarea') {
      if (['button', 'submit', 'reset'].includes((el.type || '').toLowerCase()) && el.value) return cleanText(el.value);
      return cleanText(el.placeholder || el.title || el.name || '');
    }
    const text = cleanText(el.innerText || el.textContent || '');
    if (text) return text;
    const imgAlt = el.querySelector('img[alt]')?.getAttribute('alt');
    return cleanText(imgAlt || el.title || el.getAttribute('name') || '');
  }

  function isSensitiveField(el, label) {
    const tag = el.tagName.toLowerCase();
    if (tag !== 'input' && tag !== 'textarea' && !el.isContentEditable) return false;
    const type = (el.getAttribute('type') || '').toLowerCase();
    if (type === 'password') return true;
    const meta = [label, el.getAttribute('name'), el.getAttribute('placeholder'), el.getAttribute('autocomplete')].filter(Boolean).join(' ');
    return SENSITIVE_RE.test(meta);
  }

  function extractVisibleText() {
    const walker = document.createTreeWalker(document.body || document.documentElement, NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        const parent = node.parentElement;
        if (!parent) return NodeFilter.FILTER_REJECT;
        if (parent.closest('#' + HOST_ID + ', script, style, noscript, template, input, textarea, [contenteditable="true"]')) {
          return NodeFilter.FILTER_REJECT;
        }
        const t = node.nodeValue?.trim();
        if (!t) return NodeFilter.FILTER_REJECT;
        const st = getComputedStyle(parent);
        if (st.display === 'none' || st.visibility === 'hidden') return NodeFilter.FILTER_REJECT;
        return NodeFilter.FILTER_ACCEPT;
      },
    });
    const parts = [];
    let total = 0;
    let n;
    while ((n = walker.nextNode()) && total < 5200) {
      const chunk = n.nodeValue.replace(/\s+/g, ' ').trim();
      if (!chunk) continue;
      parts.push(chunk);
      total += chunk.length + 1;
    }
    return parts.join(' ').slice(0, 5200);
  }

  function observe() {
    refMap = new Map();
    const candidates = [...document.querySelectorAll(INTERACTIVE_SELECTOR)];
    const elements = [];
    let counter = 1;

    for (const el of candidates) {
      if (elements.length >= 120) break;
      if (!isVisible(el)) continue;

      const rect = el.getBoundingClientRect();
      const tag = el.tagName.toLowerCase();
      const role = el.getAttribute('role') || (tag === 'a' ? 'link' : tag === 'button' ? 'button' : tag === 'select' ? 'select' : tag === 'textarea' ? 'textbox' : tag === 'input' ? (el.type || 'text') : 'control');
      const label = getAccessibleLabel(el);
      if (!label && !['input', 'textarea', 'select'].includes(tag)) continue;

      const sensitive = isSensitiveField(el, label);
      const ref = 'e' + counter++;
      refMap.set(ref, new WeakRef(el));

      const item = {
        ref,
        tag,
        role,
        label: label || role,
        rect: [Math.round(rect.left), Math.round(rect.top), Math.round(rect.width), Math.round(rect.height)],
      };

      if (tag === 'input') item.inputType = (el.type || 'text').toLowerCase();
      if (el.getAttribute('name')) item.name = cleanText(el.getAttribute('name'), 40);
      if (el.getAttribute('placeholder')) item.placeholder = cleanText(el.getAttribute('placeholder'), 60);
      if (el.getAttribute('autocomplete')) item.autocomplete = cleanText(el.getAttribute('autocomplete'), 32);
      if (el.disabled || el.getAttribute('aria-disabled') === 'true') item.disabled = true;
      if (el.checked || el.getAttribute('aria-checked') === 'true') item.checked = true;
      if (el.getAttribute('aria-expanded') != null) item.expanded = el.getAttribute('aria-expanded') === 'true';
      if (sensitive) {
        item.sensitive = true;
      } else if (tag === 'select') {
        item.options = [...el.options].slice(0, 15).map((o) => cleanText(o.text, 40));
      } else if ((tag === 'input' || tag === 'textarea') && !sensitive && el.value) {
        item.hasValue = true;
      }

      elements.push(item);
    }

    const modalEl = document.querySelector('[role="dialog"]:not([aria-hidden="true"]), dialog[open], [aria-modal="true"]');
    const activeModal = modalEl && isVisible(modalEl) ? cleanText(modalEl.innerText, 240) : null;

    return {
      url: location.href,
      title: document.title || '',
      scroll: {
        x: Math.round(window.scrollX),
        y: Math.round(window.scrollY),
        height: Math.round(document.documentElement.scrollHeight),
        viewportHeight: Math.round(window.innerHeight),
      },
      hasCanvas: Boolean(document.querySelector('canvas')),
      activeModal,
      pageText: extractVisibleText(),
      elements,
    };
  }

  function getElement(ref) {
    const weak = refMap.get(ref);
    const el = weak?.deref?.();
    return el && el.isConnected ? el : null;
  }

  return Object.freeze({ observe, getElement });
})();
