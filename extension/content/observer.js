// Deep Grounded DOM/ARIA Page Observer v2.1
// Traverses main document + open Shadow DOM roots + same-origin <iframe> documents.
// Extracts action-preview metadata (href, section, value, expanded, selected, controls, submit),
// strictly masks sensitive fields, and provides findInPage() + extractContent().
globalThis.YogiContent = globalThis.YogiContent || {};

globalThis.YogiContent.Observer = (() => {
  const HOST_IDS = new Set(['yogi-v2-shadow-host', 'yogi-corner-launcher-host']);
  const SENSITIVE_RE = /(?:pass(?:word|wd|code)?|비밀번호|암호|otp|인증번호|보안코드|card[\s_-]?num|카드번호|cvv|cvc|cc-number|cc-csc|cc-exp|유효기간|주민등록|ssn|계좌번호|bank[\s_-]?account)/i;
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
    'summary',
    '[tabindex]:not([tabindex="-1"])',
  ].join(',');

  // ref -> { weak: WeakRef<Element>, frameOffset: { left, top }, num: number }
  let refMap = new Map();
  let lastObservedItems = [];

  function cleanText(raw, maxLen = 100) {
    return String(raw || '').replace(/\s+/g, ' ').trim().slice(0, maxLen);
  }

  function isInsideYogiHost(node) {
    let cur = node;
    while (cur) {
      if (cur.id && HOST_IDS.has(cur.id)) return true;
      if (cur.parentElement) cur = cur.parentElement;
      else if (cur.getRootNode && cur.getRootNode().host) cur = cur.getRootNode().host;
      else break;
    }
    return false;
  }

  function getGlobalRect(el, frameOffset = { left: 0, top: 0 }) {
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

  function isVisible(el, win, frameOffset = { left: 0, top: 0 }) {
    if (!el || !el.isConnected) return false;
    if (isInsideYogiHost(el)) return false;
    let style;
    try {
      style = (win || window).getComputedStyle(el);
    } catch {
      return false;
    }
    if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) return false;
    const rect = getGlobalRect(el, frameOffset);
    if (rect.width < 2 || rect.height < 2) return false;
    const vh = window.innerHeight || 900;
    const vw = window.innerWidth || 1200;
    if (rect.bottom < -220 || rect.top > vh + 560 || rect.right < -100 || rect.left > vw + 220) return false;
    return true;
  }

  function getAccessibleLabel(el, doc) {
    const aria = el.getAttribute('aria-label');
    if (aria) return cleanText(aria);
    const labelledBy = el.getAttribute('aria-labelledby');
    if (labelledBy) {
      const rootNode = el.getRootNode?.() || doc;
      const joined = labelledBy.split(/\s+/)
        .map((id) => rootNode.getElementById?.(id)?.innerText || doc.getElementById(id)?.innerText || '')
        .join(' ');
      if (joined.trim()) return cleanText(joined);
    }
    if (el.id) {
      try {
        const rootNode = el.getRootNode?.() || doc;
        const labelEl = rootNode.querySelector?.(`label[for="${CSS.escape(el.id)}"]`) ||
          doc.querySelector(`label[for="${CSS.escape(el.id)}"]`);
        if (labelEl?.innerText) return cleanText(labelEl.innerText);
      } catch {}
    }
    const parentLabel = el.closest?.('label');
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
    const imgAlt = el.querySelector?.('img[alt]')?.getAttribute('alt') ||
      el.querySelector?.('svg title')?.textContent;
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

  function normalizeHref(rawHref, baseHref) {
    if (!rawHref) return null;
    if (/^(?:javascript:|#?$)/i.test(rawHref.trim())) return null;
    try {
      const u = new URL(rawHref, baseHref || location.href);
      if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
      const baseOrigin = new URL(baseHref || location.href).origin;
      if (u.origin === baseOrigin) {
        return cleanText(u.pathname + u.search, 80);
      }
      return cleanText(`external:${u.hostname.replace(/^www\./, '')}${u.pathname}`, 80);
    } catch {
      return null;
    }
  }

  function getSectionContext(el) {
    try {
      // Table cell context
      const td = el.closest?.('td, th');
      if (td) {
        const row = td.closest('tr');
        const rowHead = cleanText(row?.querySelector('th, td:first-child')?.innerText || '', 40);
        if (rowHead) return `table:${rowHead}`;
      }
      // Nearest dialog, card, article, or section heading
      const container = el.closest?.('[role="dialog"], dialog, article, section, nav, aside, header, footer, main, form');
      if (container) {
        const heading = container.querySelector('h1, h2, h3, [role="heading"], legend');
        if (heading && heading !== el && !el.contains(heading)) {
          const hText = cleanText(heading.innerText, 48);
          if (hText) return hText;
        }
        const aria = container.getAttribute('aria-label');
        if (aria) return cleanText(aria, 40);
        const tag = container.tagName.toLowerCase();
        if (['nav', 'main', 'aside', 'header', 'footer', 'dialog', 'form'].includes(tag)) return tag;
      }
    } catch {}
    return null;
  }

  // Recursively collect interactive elements across document + open Shadow DOM roots
  function collectInteractiveInRoot(rootNode, results, seen, maxCount) {
    if (!rootNode || results.length >= maxCount) return;
    let matched = [];
    try {
      matched = rootNode.querySelectorAll(INTERACTIVE_SELECTOR);
    } catch {}
    for (const el of matched) {
      if (results.length >= maxCount) break;
      if (seen.has(el) || isInsideYogiHost(el)) continue;
      seen.add(el);
      results.push(el);
    }
    // Traverse open shadow roots
    let allEls = [];
    try {
      allEls = rootNode.querySelectorAll('*');
    } catch {}
    for (const el of allEls) {
      if (results.length >= maxCount) break;
      if (el.shadowRoot && !isInsideYogiHost(el)) {
        collectInteractiveInRoot(el.shadowRoot, results, seen, maxCount);
      }
    }
  }

  function extractVisibleText() {
    const walker = document.createTreeWalker(document.body || document.documentElement, NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        const parent = node.parentElement;
        if (!parent) return NodeFilter.FILTER_REJECT;
        if (isInsideYogiHost(parent)) return NodeFilter.FILTER_REJECT;
        if (parent.closest('script, style, noscript, template, input, textarea, [contenteditable="true"]')) {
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
    while ((n = walker.nextNode()) && total < 5400) {
      const chunk = n.nodeValue.replace(/\s+/g, ' ').trim();
      if (!chunk) continue;
      parts.push(chunk);
      total += chunk.length + 1;
    }
    return parts.join(' ').slice(0, 5400);
  }

  function observe() {
    refMap = new Map();
    lastObservedItems = [];
    const elements = [];
    const seen = new Set();

    // 1. Main document + open Shadow DOM
    const mainCandidates = [];
    collectInteractiveInRoot(document, mainCandidates, seen, 260);

    let mainCounter = 1;
    let somIndex = 1;

    function processCandidate(el, doc, win, frameOffset, refPrefix, frameIdx) {
      if (elements.length >= 140) return;
      if (!isVisible(el, win, frameOffset)) return;

      const rect = getGlobalRect(el, frameOffset);
      const tag = el.tagName.toLowerCase();
      const role = el.getAttribute('role') || (
        tag === 'a' ? 'link'
          : tag === 'button' ? 'button'
          : tag === 'select' ? 'select'
          : tag === 'textarea' ? 'textbox'
          : tag === 'input' ? (el.type || 'text')
          : 'control'
      );
      const label = getAccessibleLabel(el, doc);
      if (!label && !['input', 'textarea', 'select'].includes(tag)) return;

      const sensitive = isSensitiveField(el, label);
      const ref = refPrefix ? `${refPrefix}e${mainCounter++}` : `e${mainCounter++}`;
      const num = somIndex++;
      refMap.set(ref, { weak: new WeakRef(el), frameOffset, num });

      const item = {
        ref,
        num,
        tag,
        role,
        label: label || role,
        rect: [Math.round(rect.left), Math.round(rect.top), Math.round(rect.width), Math.round(rect.height)],
      };

      if (frameIdx > 0) item.frame = frameIdx;
      if (tag === 'input') item.inputType = (el.type || 'text').toLowerCase();
      if (el.getAttribute('name')) item.name = cleanText(el.getAttribute('name'), 40);
      if (el.getAttribute('placeholder')) item.placeholder = cleanText(el.getAttribute('placeholder'), 60);
      if (el.getAttribute('autocomplete')) item.autocomplete = cleanText(el.getAttribute('autocomplete'), 32);

      // Action-preview metadata
      if (tag === 'a' && el.getAttribute('href')) {
        const href = normalizeHref(el.getAttribute('href'), doc.location?.href);
        if (href) item.href = href;
      }
      const isSubmit = (tag === 'button' && ((el.type || 'submit').toLowerCase() === 'submit') && Boolean(el.form)) ||
        (tag === 'input' && (el.type || '').toLowerCase() === 'submit');
      if (isSubmit) {
        item.isSubmit = true;
        if (el.form?.getAttribute('action')) {
          const fa = normalizeHref(el.form.getAttribute('action'), doc.location?.href);
          if (fa) item.formAction = fa;
        }
      }
      if (el.getAttribute('aria-controls')) item.controls = cleanText(el.getAttribute('aria-controls'), 40);
      if (el.getAttribute('aria-haspopup')) item.haspopup = cleanText(el.getAttribute('aria-haspopup'), 20);
      if (el.getAttribute('aria-expanded') != null) item.expanded = el.getAttribute('aria-expanded') === 'true';
      if (el.getAttribute('aria-selected') === 'true') item.selected = true;
      if (el.checked || el.getAttribute('aria-checked') === 'true') item.checked = true;
      if (el.disabled || el.getAttribute('aria-disabled') === 'true') item.disabled = true;

      const section = getSectionContext(el);
      if (section && section !== item.label) item.section = section;

      if (sensitive) {
        item.sensitive = true;
      } else if (tag === 'select') {
        item.options = [...el.options].slice(0, 15).map((o) => cleanText(o.text, 40));
        if (el.selectedOptions?.[0]?.text) item.value = cleanText(el.selectedOptions[0].text, 60);
      } else if ((tag === 'input' || tag === 'textarea') && !['button', 'submit', 'reset', 'checkbox', 'radio'].includes((el.type || '').toLowerCase())) {
        if (el.value) item.value = cleanText(el.value, 100);
      } else if (el.isContentEditable) {
        const txt = cleanText(el.textContent, 100);
        if (txt) item.value = txt;
      }

      elements.push(item);
      lastObservedItems.push({ ref, num, rect });
    }

    for (const el of mainCandidates) {
      processCandidate(el, document, window, { left: 0, top: 0 }, '', 0);
    }

    // 2. Same-origin iframes (refs prefixed f1e1.., f2e1..)
    const iframes = [...document.querySelectorAll('iframe')].slice(0, 6);
    let frameIdx = 0;
    for (const iframe of iframes) {
      if (elements.length >= 140) break;
      if (!isVisible(iframe, window)) continue;
      try {
        const fDoc = iframe.contentDocument;
        const fWin = iframe.contentWindow;
        if (!fDoc || !fWin) continue;
        frameIdx += 1;
        const fRect = iframe.getBoundingClientRect();
        const fOffset = { left: fRect.left, top: fRect.top };
        const frameCandidates = [];
        const fSeen = new Set();
        collectInteractiveInRoot(fDoc, frameCandidates, fSeen, 60);
        mainCounter = 1;
        for (const el of frameCandidates) {
          processCandidate(el, fDoc, fWin, fOffset, `f${frameIdx}`, frameIdx);
        }
      } catch {
        // Cross-origin iframe safely skipped
      }
    }

    const modalEl = document.querySelector('[role="dialog"]:not([aria-hidden="true"]), dialog[open], [aria-modal="true"]');
    const activeModal = modalEl && isVisible(modalEl, window) ? cleanText(modalEl.innerText, 240) : null;

    return {
      url: location.href,
      title: document.title || '',
      viewport: {
        width: Math.round(window.innerWidth || 0),
        height: Math.round(window.innerHeight || 0),
      },
      scroll: {
        x: Math.round(window.scrollX),
        y: Math.round(window.scrollY),
        height: Math.round(document.documentElement.scrollHeight),
        viewportHeight: Math.round(window.innerHeight),
      },
      hasCanvas: Boolean(document.querySelector('canvas, [role="application"]')),
      activeModal,
      pageText: extractVisibleText(),
      elements,
    };
  }

  function getElement(ref) {
    const entry = refMap.get(ref);
    const el = entry?.weak?.deref?.();
    return el && el.isConnected ? el : null;
  }

  function getElementInfo(ref) {
    const entry = refMap.get(ref);
    const el = entry?.weak?.deref?.();
    if (!el || !el.isConnected) return null;
    return {
      el,
      frameOffset: entry.frameOffset || { left: 0, top: 0 },
      rect: getGlobalRect(el, entry.frameOffset || { left: 0, top: 0 }),
    };
  }

  function getSomItems() {
    const vw = window.innerWidth || 1200;
    const vh = window.innerHeight || 900;
    return lastObservedItems.filter((item) => (
      item.rect.right > 0 && item.rect.left < vw && item.rect.bottom > 0 && item.rect.top < vh
    ));
  }

  function findTextRect(phrase) {
    const needle = String(phrase || '').trim().toLowerCase();
    if (!needle) return null;
    const walker = document.createTreeWalker(document.body || document.documentElement, NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        const parent = node.parentElement;
        if (!parent || isInsideYogiHost(parent)) return NodeFilter.FILTER_REJECT;
        if (parent.closest('script, style, noscript, template')) return NodeFilter.FILTER_REJECT;
        const st = getComputedStyle(parent);
        if (st.display === 'none' || st.visibility === 'hidden') return NodeFilter.FILTER_REJECT;
        return NodeFilter.FILTER_ACCEPT;
      },
    });
    let node;
    while ((node = walker.nextNode())) {
      const idx = (node.nodeValue || '').toLowerCase().indexOf(needle);
      if (idx !== -1) {
        const range = document.createRange();
        range.setStart(node, idx);
        range.setEnd(node, Math.min(node.nodeValue.length, idx + needle.length));
        const rects = [...range.getClientRects()].filter((r) => r.width > 1 && r.height > 1);
        if (rects.length > 0) {
          const left = Math.min(...rects.map((r) => r.left));
          const top = Math.min(...rects.map((r) => r.top));
          const right = Math.max(...rects.map((r) => r.right));
          const bottom = Math.max(...rects.map((r) => r.bottom));
          return {
            el: node.parentElement,
            rect: { left, top, right, bottom, width: right - left, height: bottom - top },
          };
        }
      }
    }
    return null;
  }

  function findInPage(query) {
    const needle = String(query || '').trim().toLowerCase();
    if (!needle) return { count: 0, matches: [] };
    const matches = [];
    let firstEl = null;

    const walker = document.createTreeWalker(document.body || document.documentElement, NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        const parent = node.parentElement;
        if (!parent || isInsideYogiHost(parent)) return NodeFilter.FILTER_REJECT;
        if (parent.closest('script, style, noscript, template')) return NodeFilter.FILTER_REJECT;
        const st = getComputedStyle(parent);
        if (st.display === 'none' || st.visibility === 'hidden') return NodeFilter.FILTER_REJECT;
        return NodeFilter.FILTER_ACCEPT;
      },
    });

    let node;
    while ((node = walker.nextNode()) && matches.length < 6) {
      const raw = node.nodeValue || '';
      const idx = raw.toLowerCase().indexOf(needle);
      if (idx === -1) continue;
      const parent = node.parentElement;
      if (!firstEl) firstEl = parent;
      const start = Math.max(0, idx - 60);
      const end = Math.min(raw.length, idx + needle.length + 100);
      const excerpt = cleanText(raw.slice(start, end), 180);

      // Find any observed ref matching this element or ancestor
      let matchedRef = null;
      for (const [ref, entry] of refMap.entries()) {
        const el = entry.weak?.deref?.();
        if (el && (el === parent || el.contains(parent) || parent.contains(el))) {
          matchedRef = ref;
          break;
        }
      }
      matches.push({ excerpt, ref: matchedRef });
    }

    if (firstEl) {
      firstEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
    return { count: matches.length, matches };
  }

  function extractContent(scope = 'main') {
    if (scope === 'selection') {
      const sel = cleanText(window.getSelection?.()?.toString() || '', 4500);
      return sel || extractVisibleText().slice(0, 2500);
    }

    if (scope === 'table') {
      const tables = [...document.querySelectorAll('table')].filter((tb) => !isInsideYogiHost(tb)).slice(0, 4);
      if (!tables.length) return 'No HTML tables found on this page.';
      const blocks = tables.map((tb, idx) => {
        const rows = [...tb.querySelectorAll('tr')].slice(0, 25).map((tr) =>
          [...tr.querySelectorAll('th, td')].slice(0, 12).map((c) => cleanText(c.innerText, 60)).join(' | ')
        ).filter(Boolean);
        return `[Table ${idx + 1}]\n` + rows.join('\n');
      });
      return blocks.join('\n\n').slice(0, 4800);
    }

    if (scope === 'links') {
      const root = document.querySelector('main, article, [role="main"]') || document.body;
      const links = [...(root?.querySelectorAll('a[href]') || [])]
        .filter((a) => !isInsideYogiHost(a) && isVisible(a, window))
        .slice(0, 40)
        .map((a) => {
          const txt = cleanText(a.innerText || a.getAttribute('aria-label') || '', 70);
          const href = normalizeHref(a.getAttribute('href'), location.href);
          return txt && href ? `- ${txt} -> ${href}` : null;
        })
        .filter(Boolean);
      return links.join('\n').slice(0, 4800);
    }

    // Default: 'main' structured headings + paragraphs
    const root = document.querySelector('main, article, [role="main"]') || document.body;
    const chunks = [];
    let total = 0;
    for (const el of root?.querySelectorAll('h1, h2, h3, h4, p, li, blockquote, pre') || []) {
      if (total > 4600) break;
      if (isInsideYogiHost(el)) continue;
      const st = getComputedStyle(el);
      if (st.display === 'none' || st.visibility === 'hidden') continue;
      const txt = cleanText(el.innerText, 400);
      if (!txt || txt.length < 3) continue;
      const prefix = /^H[1-4]$/.test(el.tagName) ? `\n## ` : '';
      chunks.push(prefix + txt);
      total += txt.length + 4;
    }
    return (chunks.length ? chunks.join('\n') : extractVisibleText()).slice(0, 4800);
  }

  return Object.freeze({
    observe,
    getElement,
    getElementInfo,
    getSomItems,
    findTextRect,
    findInPage,
    extractContent,
  });
})();
