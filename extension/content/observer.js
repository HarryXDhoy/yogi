// Deep Grounded DOM/ARIA Page Observer v2.3
// Single-pass reading-order traversal across main document + open Shadow DOM + visible same-origin <iframe>.
// Emits hierarchical YAML ariaTree, paint-order occlusion ([occluded]), reading-order aligned elements[] / SoM refs,
// strict sensitive-field masking, fast zero-token getQuickContext(), findInPage(), and extractContent().
globalThis.YogiContent = globalThis.YogiContent || {};

globalThis.YogiContent.Observer = (() => {
  const HOST_IDS = new Set(['yogi-v2-shadow-host', 'yogi-corner-launcher-host']);
  const SENSITIVE_RE = /(?:pass(?:word|wd|code)?|비밀번호|암호|otp|인증번호|보안코드|card[\s_-]?num|카드번호|cvv|cvc|cc-number|cc-csc|cc-exp|유효기간|주민등록|ssn|계좌번호|bank[\s_-]?account)/i;
  const PRICE_PATTERN_RE = /(?:[₩￦$€£¥]\s?\d[\d,]*(?:\.\d{1,2})?|\b\d{1,3}(?:,\d{3})+\s*원|\b\d{3,}\s*원|\b\d[\d,]*(?:\.\d{1,2})?\s*(?:KRW|USD|EUR|JPY)\b)/i;
  const SEARCH_HINT_RE = /(?:search|query|keyword|검색|찾기)/i;
  const VIDEO_URL_RE = /(?:youtube\.com\/(?:watch|shorts|live)|youtu\.be\/|vimeo\.com\/\d+|twitch\.tv\/|chzzk\.naver\.com\/)/i;
  const VIDEO_IFRAME_RE = /(?:youtube\.com\/embed|youtube-nocookie\.com\/embed|player\.vimeo\.com|player\.twitch\.tv)/i;

  const INTERACTIVE_SELECTOR = [
    'a[href]',
    'button',
    'input:not([type="hidden"])',
    'textarea',
    'select',
    '[contenteditable="true"]',
    '[contenteditable=""]',
    '[contenteditable="plaintext-only"]',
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
    '[role="spinbutton"]',
    '[role="slider"]',
    'label[for]',
    'summary',
    '[tabindex]:not([tabindex="-1"])',
  ].join(',');

  const INTERACTIVE_ROLES = new Set([
    'button', 'link', 'textbox', 'searchbox', 'combobox', 'tab', 'menuitem',
    'option', 'checkbox', 'radio', 'switch', 'spinbutton', 'slider',
  ]);

  const SEMANTIC_CONTAINER_ROLES = new Set([
    'banner', 'navigation', 'main', 'complementary', 'contentinfo', 'region',
    'search', 'form', 'dialog', 'alertdialog', 'article', 'table', 'grid',
    'row', 'cell', 'gridcell', 'columnheader', 'rowheader', 'list', 'listitem',
    'tablist', 'tabpanel', 'menu', 'menubar', 'toolbar', 'group', 'radiogroup',
    'tree', 'treeitem', 'status', 'alert', 'application',
  ]);

  const SKIP_TREE_TAGS = new Set([
    'head', 'script', 'style', 'noscript', 'template', 'meta', 'link', 'title',
    'defs', 'clippath', 'lineargradient', 'radialgradient', 'symbol',
  ]);

  const SKIP_POINTER_TAGS = new Set([
    'html', 'body', 'head', 'script', 'style', 'noscript', 'meta', 'link',
    'br', 'hr', 'svg', 'path', 'circle', 'rect', 'line', 'polyline', 'polygon', 'g',
  ]);

  const BLOCK_BOUNDARY_TAGS = new Set([
    'div', 'p', 'section', 'article', 'header', 'footer', 'nav', 'aside', 'main',
    'form', 'fieldset', 'blockquote', 'pre', 'hr', 'br', 'dt', 'dd', 'figcaption',
    'li', 'tr', 'td', 'th', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'dialog',
  ]);

  const MAX_POOL = 900;
  const MAX_POOL_HARD = 1200;
  const MAX_ELEMENTS = 140;
  const MAX_SOM_ITEMS = 90;
  const MAX_ARIA_CHARS = 6500;
  const MAX_WALK_NODES = 6500;
  const MAX_EMIT_DEPTH = 10;

  // ref -> { weak: WeakRef<Element>, frameOffset: { left, top }, num: number }
  let refMap = new Map();
  let lastObservedItems = [];
  let lastObservedElements = [];

  function cleanText(raw, maxLen = 100) {
    return String(raw || '').replace(/\s+/g, ' ').trim().slice(0, maxLen);
  }

  function escapeYamlText(raw, maxLen = 120) {
    return cleanText(raw, maxLen).replace(/\\/g, '\\\\').replace(/"/g, '\\"');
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

  function getComputedStyleSafe(el, win) {
    try {
      return (win || window).getComputedStyle(el);
    } catch {
      return null;
    }
  }

  function isVisible(el, win, frameOffset = { left: 0, top: 0 }) {
    if (!el || !el.isConnected || el.hidden) return false;
    if (isInsideYogiHost(el)) return false;
    const style = getComputedStyleSafe(el, win);
    if (!style) return false;
    if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) return false;
    const rect = getGlobalRect(el, frameOffset);
    if (rect.width < 2 || rect.height < 2) return false;
    const vh = window.innerHeight || 900;
    const vw = window.innerWidth || 1200;
    if (rect.bottom < -220 || rect.top > vh + 560 || rect.right < -100 || rect.left > vw + 220) return false;
    return { rect, style };
  }

  function isComposedAncestor(ancestor, node) {
    if (!ancestor || !node) return false;
    if (ancestor === node) return true;
    try {
      if (ancestor.contains?.(node)) return true;
    } catch {}
    let cur = node;
    for (let depth = 0; cur && depth < 32; depth++) {
      if (cur === ancestor) return true;
      if (cur.parentNode) {
        cur = cur.parentNode;
      } else if (cur.host) {
        cur = cur.host;
      } else if (cur.getRootNode) {
        const root = cur.getRootNode();
        cur = root && root !== cur ? root : null;
      } else {
        break;
      }
    }
    return false;
  }

  function isComposedRelated(a, b) {
    return isComposedAncestor(a, b) || isComposedAncestor(b, a);
  }

  function getAccessibleLabel(el, doc) {
    const aria = el.getAttribute?.('aria-label');
    if (aria) return cleanText(aria);
    const labelledBy = el.getAttribute?.('aria-labelledby');
    if (labelledBy) {
      const rootNode = el.getRootNode?.() || doc;
      const joined = labelledBy.split(/\s+/)
        .map((id) => rootNode.getElementById?.(id)?.innerText || doc.getElementById?.(id)?.innerText || '')
        .join(' ');
      if (joined.trim()) return cleanText(joined);
    }
    if (el.id) {
      try {
        const rootNode = el.getRootNode?.() || doc;
        const esc = typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(el.id) : el.id;
        const labelEl = rootNode.querySelector?.(`label[for="${esc}"]`) ||
          doc.querySelector?.(`label[for="${esc}"]`);
        if (labelEl?.innerText) return cleanText(labelEl.innerText);
      } catch {}
    }
    const parentLabel = el.closest?.('label');
    if (parentLabel && parentLabel !== el) {
      const clone = parentLabel.cloneNode?.(true);
      if (clone) {
        clone.querySelectorAll?.('input,select,textarea').forEach((n) => n.remove?.());
        if (clone.textContent?.trim()) return cleanText(clone.textContent);
      }
    }
    const tag = el.tagName.toLowerCase();
    if (tag === 'input' || tag === 'textarea') {
      if (['button', 'submit', 'reset'].includes((el.type || '').toLowerCase()) && el.value) return cleanText(el.value);
      return cleanText(el.placeholder || el.getAttribute?.('aria-placeholder') || el.getAttribute?.('data-placeholder') || el.title || el.name || '');
    }
    const text = cleanText(el.innerText || el.textContent || '');
    if (text) return text;
    const ariaPlaceholder = el.getAttribute?.('aria-placeholder') || el.getAttribute?.('data-placeholder');
    if (ariaPlaceholder) return cleanText(ariaPlaceholder);
    const imgAlt = el.querySelector?.('img[alt]')?.getAttribute?.('alt') ||
      el.querySelector?.('svg title')?.textContent;
    return cleanText(imgAlt || el.title || el.getAttribute?.('name') || '');
  }

  function getContainerName(el, doc) {
    const aria = el.getAttribute?.('aria-label');
    if (aria) return cleanText(aria, 60);
    const labelledBy = el.getAttribute?.('aria-labelledby');
    if (labelledBy) {
      const rootNode = el.getRootNode?.() || doc;
      const joined = labelledBy.split(/\s+/)
        .map((id) => rootNode.getElementById?.(id)?.innerText || doc.getElementById?.(id)?.innerText || '')
        .join(' ');
      if (joined.trim()) return cleanText(joined, 60);
    }
    const tag = el.tagName?.toLowerCase?.() || '';
    if (tag === 'fieldset') {
      const legend = el.querySelector?.('legend');
      if (legend) return cleanText(legend.innerText || legend.textContent || '', 60);
    }
    if (tag === 'dialog' || el.getAttribute?.('role') === 'dialog' || el.getAttribute?.('role') === 'alertdialog') {
      const heading = el.querySelector?.('h1, h2, h3, [role="heading"]');
      if (heading) return cleanText(heading.innerText || heading.textContent || '', 60);
    }
    if (tag === 'iframe' || tag === 'canvas') {
      return cleanText(el.getAttribute?.('title') || el.getAttribute?.('name') || '', 50);
    }
    return '';
  }

  function isSensitiveField(el, label, role = '') {
    const tag = el.tagName.toLowerCase();
    if (tag !== 'input' && tag !== 'textarea' && !el.isContentEditable && !['textbox', 'searchbox'].includes(role)) return false;
    const type = (el.getAttribute?.('type') || '').toLowerCase();
    if (type === 'password') return true;
    const meta = [label, el.getAttribute?.('name'), el.getAttribute?.('placeholder'), el.getAttribute?.('autocomplete')].filter(Boolean).join(' ');
    return SENSITIVE_RE.test(meta);
  }

  function normalizeHref(rawHref, baseHref) {
    if (!rawHref) return null;
    const trimmed = String(rawHref).trim();
    if (!trimmed || /^(?:javascript:|data:|vbscript:)/i.test(trimmed)) return null;
    if (trimmed.startsWith('#')) {
      return cleanText(trimmed, 120);
    }
    try {
      const u = new URL(trimmed, baseHref || location.href);
      if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
      const baseOrigin = new URL(baseHref || location.href).origin;
      if (u.origin === baseOrigin) {
        return cleanText(u.pathname + u.search + u.hash, 120);
      }
      return cleanText(`${u.hostname.replace(/^www\./, '')}${u.pathname}${u.search}${u.hash}`, 120);
    } catch {
      return null;
    }
  }

  function getLandmarkContext(el) {
    try {
      const container = el.closest?.(
        '[role="dialog"], [role="alertdialog"], dialog, [role="navigation"], nav, [role="main"], main, [role="toolbar"], [role="banner"], header, [role="contentinfo"], footer, [role="complementary"], aside, [role="search"], search, form, section[aria-label], section[aria-labelledby]'
      );
      if (!container) return null;
      const rawRole = (container.getAttribute?.('role') || '').toLowerCase();
      const cTag = container.tagName?.toLowerCase?.() || '';
      const landmarkName = rawRole === 'alertdialog' || rawRole === 'dialog' || cTag === 'dialog'
        ? 'dialog'
        : (rawRole === 'navigation' || cTag === 'nav')
          ? 'nav'
          : (rawRole === 'main' || cTag === 'main')
            ? 'main'
            : (rawRole === 'banner' || cTag === 'header')
              ? 'header'
              : (rawRole === 'contentinfo' || cTag === 'footer')
                ? 'footer'
                : (rawRole === 'complementary' || cTag === 'aside')
                  ? 'aside'
                  : (rawRole || cTag || 'section');
      const heading = container.querySelector?.('h1, h2, h3, h4, [role="heading"], legend');
      let detail = '';
      if (heading && heading !== el && !el.contains?.(heading)) {
        detail = cleanText(heading.innerText || heading.textContent || '', 36);
      }
      if (!detail) {
        const aria = container.getAttribute?.('aria-label');
        if (aria) detail = cleanText(aria, 36);
      }
      if (detail) return cleanText(`${landmarkName} > ${detail}`, 50);
      return cleanText(landmarkName, 50);
    } catch {
      return null;
    }
  }

  function resolveEffectHint({ tag, role, inputType, ceFlag, rawHref, href, isSubmit, ariaHaspopup, ariaExpanded }) {
    const lowRole = String(role || '').toLowerCase();
    const textInputTypes = new Set(['', 'text', 'email', 'search', 'url', 'tel', 'number', 'password']);
    if (
      (tag === 'input' && textInputTypes.has(inputType)) ||
      tag === 'textarea' ||
      ceFlag ||
      lowRole === 'textbox' ||
      lowRole === 'searchbox'
    ) {
      return 'edits_text';
    }
    if (
      ariaHaspopup === 'menu' ||
      ariaHaspopup === 'listbox' ||
      tag === 'select' ||
      lowRole === 'combobox' ||
      lowRole === 'menuitem'
    ) {
      return 'opens_menu';
    }
    if (ariaHaspopup === 'dialog') {
      return 'opens_dialog';
    }
    if (isSubmit === true && tag !== 'a') {
      return 'submits_form';
    }
    if (tag === 'a' && rawHref && String(rawHref).trim().startsWith('#')) {
      return 'jumps_section';
    }
    if (tag === 'a' && href) {
      return 'navigates';
    }
    if (
      inputType === 'checkbox' ||
      inputType === 'radio' ||
      lowRole === 'checkbox' ||
      lowRole === 'radio' ||
      lowRole === 'switch' ||
      lowRole === 'tab' ||
      ariaExpanded !== null
    ) {
      return 'toggles';
    }
    return null;
  }

  function getSectionContext(el) {
    try {
      const td = el.closest?.('td, th');
      if (td) {
        const row = td.closest('tr');
        const rowHead = cleanText(row?.querySelector('th, td:first-child')?.innerText || '', 40);
        if (rowHead) return `table:${rowHead}`;
      }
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

  function isContentEditableEl(el) {
    if (el.isContentEditable) return true;
    const ce = el.getAttribute?.('contenteditable');
    if (ce === null || ce === undefined) return false;
    const low = String(ce).toLowerCase();
    return low === '' || low === 'true' || low === 'plaintext-only';
  }

  function matchesInteractiveBase(el) {
    const tag = el.tagName?.toLowerCase?.() || '';
    if (tag === 'a' && el.hasAttribute?.('href')) return true;
    if (tag === 'button' || tag === 'textarea' || tag === 'select' || tag === 'summary') return true;
    if (tag === 'input' && (el.getAttribute?.('type') || '').toLowerCase() !== 'hidden') return true;
    if (tag === 'label' && el.hasAttribute?.('for')) return true;
    if (isContentEditableEl(el)) return true;
    const role = (el.getAttribute?.('role') || '').toLowerCase();
    if (role && INTERACTIVE_ROLES.has(role)) return true;
    if (el.hasAttribute?.('tabindex') && el.getAttribute('tabindex') !== '-1') return true;
    return false;
  }

  function isCursorPointerTrigger(el, style) {
    if (!style || style.cursor !== 'pointer' || style.display === 'none' || style.visibility === 'hidden') return false;
    const tag = el.tagName?.toLowerCase?.() || '';
    if (SKIP_POINTER_TAGS.has(tag)) return false;
    let overlapsInteractive = false;
    try {
      overlapsInteractive = Boolean(el.closest?.(INTERACTIVE_SELECTOR) || el.querySelector?.(INTERACTIVE_SELECTOR));
    } catch {}
    if (overlapsInteractive) return false;
    const directTxt = cleanText(el.innerText ?? el.textContent ?? '', 120);
    return (directTxt.length > 0 && directTxt.length <= 80) ||
      Boolean(el.getAttribute?.('aria-label') || el.getAttribute?.('title') || el.querySelector?.('svg, img'));
  }

  function resolveElementKind(tag, role, inputType, isContentEditable) {
    if (tag === 'textarea') return 'textarea';
    if (isContentEditable) return 'contenteditable';
    if (tag === 'select' || role === 'combobox') return 'select';
    if (tag === 'input') {
      if (inputType === 'checkbox') return 'checkbox';
      if (inputType === 'radio') return 'radio';
      if (['button', 'submit', 'reset'].includes(inputType)) return 'button';
      return 'input';
    }
    if (tag === 'a' || role === 'link') return 'link';
    if (tag === 'button' || role === 'button') return 'button';
    if (role === 'checkbox' || role === 'switch') return 'checkbox';
    if (role === 'radio') return 'radio';
    if (role === 'tab') return 'tab';
    if (role === 'menuitem') return 'menuitem';
    if (['textbox', 'searchbox'].includes(role)) return 'input';
    return 'control';
  }

  function resolveYamlInteractiveRole(item) {
    const r = String(item.role || '').toLowerCase();
    if (r === 'searchbox' || item.inputType === 'search') return 'searchbox';
    if (item.kind === 'textarea' || item.kind === 'contenteditable' || r === 'textbox') return 'textbox';
    if (item.kind === 'select' || r === 'combobox') return 'combobox';
    if (item.kind === 'checkbox') return r === 'switch' ? 'switch' : 'checkbox';
    if (item.kind === 'radio') return 'radio';
    if (item.kind === 'button') return 'button';
    if (item.kind === 'link') return 'link';
    if (item.kind === 'input') return 'textbox';
    if (INTERACTIVE_ROLES.has(r)) return r;
    if (item.tag === 'label') return 'label';
    return item.kind || 'control';
  }

  function resolveSemanticContainerRole(el) {
    const explicitRole = (el.getAttribute?.('role') || '').toLowerCase();
    if (explicitRole === 'heading') {
      return { role: 'heading', level: Math.max(1, Math.min(6, Number(el.getAttribute?.('aria-level')) || 2)) };
    }
    if (explicitRole && SEMANTIC_CONTAINER_ROLES.has(explicitRole)) {
      return { role: explicitRole };
    }
    const tag = el.tagName?.toLowerCase?.() || '';
    if (/^h[1-6]$/.test(tag)) {
      return { role: 'heading', level: Number(tag[1]) };
    }
    if (tag === 'dialog' && (el.hasAttribute?.('open') || el.open)) {
      return { role: 'dialog' };
    }
    if (tag === 'nav') return { role: 'navigation' };
    if (tag === 'main') return { role: 'main' };
    if (tag === 'aside') return { role: 'complementary' };
    if (tag === 'article') return { role: 'article' };
    if (tag === 'form') return { role: 'form' };
    if (tag === 'search') return { role: 'search' };
    if (tag === 'table') return { role: 'table' };
    if (tag === 'tr') return { role: 'row' };
    if (tag === 'th') return { role: el.getAttribute?.('scope') === 'row' ? 'rowheader' : 'columnheader' };
    if (tag === 'td') return { role: 'cell' };
    if (tag === 'ul' || tag === 'ol') return { role: 'list' };
    if (tag === 'li') return { role: 'listitem' };
    if (tag === 'fieldset') return { role: 'group' };
    if (tag === 'header') {
      const nested = el.closest?.('article, section, main, aside');
      if (!nested || el.getAttribute?.('aria-label')) return { role: 'banner' };
      return null;
    }
    if (tag === 'footer') {
      const nested = el.closest?.('article, section, aside');
      if (!nested || el.getAttribute?.('aria-label')) return { role: 'contentinfo' };
      return null;
    }
    if (tag === 'section') {
      if (el.getAttribute?.('aria-label') || el.getAttribute?.('aria-labelledby')) return { role: 'region' };
      return null;
    }
    if (el.getAttribute?.('aria-modal') === 'true') {
      return { role: 'dialog' };
    }
    return null;
  }

  function isElementFocused(el, doc) {
    try {
      if (doc.activeElement === el) return true;
      const root = el.getRootNode?.();
      if (root && root !== doc && root.activeElement === el) return true;
    } catch {}
    return false;
  }

  function findActiveModalInfo() {
    let activeEl = null;
    let activeRect = null;
    let isStrictModal = false;
    try {
      const modals = document.querySelectorAll('[role="dialog"]:not([aria-hidden="true"]), [role="alertdialog"]:not([aria-hidden="true"]), dialog[open], [aria-modal="true"]');
      for (const el of modals) {
        if (isInsideYogiHost(el)) continue;
        const vis = isVisible(el, window);
        if (!vis) continue;
        activeEl = el;
        activeRect = vis.rect;
        isStrictModal = el.getAttribute?.('aria-modal') === 'true' ||
          (el.tagName === 'DIALOG' && el.hasAttribute?.('open')) ||
          el.getAttribute?.('role') === 'alertdialog';
      }
    } catch {}
    return { el: activeEl, rect: activeRect, isStrictModal };
  }

  function deepElementFromPoint(doc, win, x, y) {
    const efp = typeof doc?.elementFromPoint === 'function'
      ? doc.elementFromPoint.bind(doc)
      : (typeof win?.elementFromPoint === 'function' ? win.elementFromPoint.bind(win) : null);
    if (!efp) return null;
    let hit = null;
    try {
      hit = efp(x, y);
    } catch {
      return null;
    }
    // Pierce open Shadow DOM hosts when available
    for (let depth = 0; hit && hit.shadowRoot && typeof hit.shadowRoot.elementFromPoint === 'function' && depth < 8; depth++) {
      try {
        const inner = hit.shadowRoot.elementFromPoint(x, y);
        if (!inner || inner === hit) break;
        hit = inner;
      } catch {
        break;
      }
    }
    return hit || null;
  }

  function isOccluded(el, doc, win, rect, frameOffset, modalInfo, inViewport) {
    if (!inViewport) return false;

    const localLeft = rect.left - frameOffset.left;
    const localTop = rect.top - frameOffset.top;
    const localRight = rect.right - frameOffset.left;
    const localBottom = rect.bottom - frameOffset.top;
    const docVw = win?.innerWidth || window.innerWidth || 1200;
    const docVh = win?.innerHeight || window.innerHeight || 900;

    const visLeft = Math.max(0, localLeft);
    const visTop = Math.max(0, localTop);
    const visRight = Math.min(docVw, localRight);
    const visBottom = Math.min(docVh, localBottom);
    if (visRight <= visLeft || visBottom <= visTop) return false;

    const cx = Math.min(docVw - 1, Math.max(0, (visLeft + visRight) / 2));
    const cy = Math.min(docVh - 1, Math.max(0, (visTop + visBottom) / 2));

    // 1. Active modal coverage check (handles aria-modal="true" / dialog[open] & modal-rect overlap even without elementFromPoint)
    const modalEl = modalInfo?.el || null;
    if (modalEl) {
      const insideModal = doc === document && isComposedAncestor(modalEl, el);
      if (!insideModal) {
        if (modalInfo.isStrictModal) {
          return true;
        }
        const mr = modalInfo.rect;
        const gcx = cx + frameOffset.left;
        const gcy = cy + frameOffset.top;
        if (mr && gcx >= mr.left && gcx <= mr.right && gcy >= mr.top && gcy <= mr.bottom) {
          // If elementFromPoint exists on main document and confirms el is actually on top, honor paint order
          const mainHit = doc === document ? deepElementFromPoint(doc, win, cx, cy) : null;
          if (!mainHit || !isComposedRelated(el, mainHit)) {
            return true;
          }
        }
      }
    }

    // 2. Paint-order hit test via elementFromPoint(cx, cy)
    const hit = deepElementFromPoint(doc, win, cx, cy);
    if (hit && !isInsideYogiHost(hit)) {
      if (!isComposedRelated(el, hit)) {
        // Allow <label for="el.id"> sitting directly over its own control
        const isOwnLabel = hit.tagName === 'LABEL' && Boolean(el.id) && hit.getAttribute?.('for') === el.id;
        if (!isOwnLabel) {
          return true;
        }
      }
    }

    // 3. For same-origin iframe elements, verify parent document doesn't cover the iframe point with an overlay
    if (doc !== document) {
      const gcx = cx + frameOffset.left;
      const gcy = cy + frameOffset.top;
      const parentHit = deepElementFromPoint(document, window, gcx, gcy);
      if (parentHit && !isInsideYogiHost(parentHit) && parentHit.tagName !== 'IFRAME') {
        return true;
      }
    }

    return false;
  }

  function collectTextFromRoot(rootEl, maxChars = 5400, skipChrome = false) {
    if (!rootEl) return '';
    const walker = document.createTreeWalker(rootEl, NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        const parent = node.parentElement;
        if (!parent) return NodeFilter.FILTER_REJECT;
        if (isInsideYogiHost(parent)) return NodeFilter.FILTER_REJECT;
        if (parent.closest?.('script, style, noscript, template, input, textarea, [contenteditable="true"], [contenteditable=""], [contenteditable="plaintext-only"]')) {
          return NodeFilter.FILTER_REJECT;
        }
        if (skipChrome && parent.closest?.('nav, footer, [role="navigation"], [role="contentinfo"]')) {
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
    while ((n = walker.nextNode()) && total < maxChars) {
      const chunk = n.nodeValue.replace(/\s+/g, ' ').trim();
      if (!chunk) continue;
      parts.push(chunk);
      total += chunk.length + 1;
    }
    return parts.join(' ').slice(0, maxChars);
  }

  function extractVisibleText() {
    const mainEl = document.querySelector?.('main, article, [role="main"]');
    const chunks = [];
    if (mainEl && !isInsideYogiHost(mainEl)) {
      const mainText = collectTextFromRoot(mainEl, 4000, false);
      if (mainText) chunks.push(mainText);
    }
    const remaining = 5400 - chunks.join(' ').length;
    if (remaining > 200) {
      const bodyText = collectTextFromRoot(document.body || document.documentElement, 5400, Boolean(mainEl));
      if (bodyText) {
        if (!chunks.length) return bodyText.slice(0, 5400);
        if (!chunks[0].includes(bodyText.slice(0, 80))) {
          chunks.push(bodyText.slice(0, remaining));
        }
      }
    }
    return chunks.join(' ').slice(0, 5400);
  }

  function buildCandidateRecord(el, doc, win, frameOffset, fIdx, vis, modalInfo, domOrder, vh, vw) {
    const { rect, style } = vis;
    const tag = el.tagName.toLowerCase();
    const inputType = tag === 'input' ? (el.type || 'text').toLowerCase() : '';
    const ceFlag = isContentEditableEl(el);
    const role = el.getAttribute?.('role') || (
      tag === 'a' ? 'link'
        : tag === 'button' ? 'button'
        : tag === 'select' ? 'select'
        : tag === 'textarea' ? 'textbox'
        : ceFlag ? 'textbox'
        : tag === 'input' ? (inputType || 'text')
        : 'control'
    );

    const isEditableControl = ['input', 'textarea', 'select'].includes(tag) ||
      ceFlag ||
      ['textbox', 'searchbox', 'combobox'].includes(role);
    const hasIconOrAria = Boolean(el.getAttribute?.('aria-label') || el.getAttribute?.('title') || el.querySelector?.('svg, img'));
    const rawLabel = getAccessibleLabel(el, doc);

    if (!rawLabel && !isEditableControl && !hasIconOrAria && style.cursor !== 'pointer') return null;

    const section = getSectionContext(el);
    const label = rawLabel || (section && !isEditableControl ? section : '') || (hasIconOrAria ? `${tag}-icon` : role);
    const sensitive = isSensitiveField(el, label, role);
    const editable = isEditableControl && !['button', 'submit', 'reset', 'checkbox', 'radio'].includes(inputType);
    const focused = isElementFocused(el, doc);
    const inViewport = rect.bottom > 0 && rect.top < vh && rect.right > 0 && rect.left < vw;
    const occluded = isOccluded(el, doc, win, rect, frameOffset, modalInfo, inViewport);
    const kind = resolveElementKind(tag, role, inputType, ceFlag);

    const item = {
      ref: '',
      num: 0,
      tag,
      role,
      kind,
      label,
      inViewport,
      rect: [Math.round(rect.left), Math.round(rect.top), Math.round(rect.width), Math.round(rect.height)],
    };

    if (editable) item.editable = true;
    if (focused) item.focused = true;
    if (occluded) item.occluded = true;
    if (fIdx > 0) item.frame = fIdx;
    if (tag === 'input') item.inputType = inputType || 'text';
    if (el.getAttribute?.('name')) item.name = cleanText(el.getAttribute('name'), 40);
    const rawPh = el.getAttribute?.('placeholder') || el.getAttribute?.('aria-placeholder') || el.getAttribute?.('data-placeholder');
    if (rawPh) item.placeholder = cleanText(rawPh, 60);
    if (el.getAttribute?.('autocomplete')) item.autocomplete = cleanText(el.getAttribute('autocomplete'), 32);

    const composerHay = [label, item.placeholder, item.name, el.getAttribute?.('aria-label')].filter(Boolean).join(' ');
    const isComposer = Boolean(
      editable &&
      (
        ceFlag ||
        tag === 'textarea' ||
        role === 'textbox' && /message|chat|reply|comment|composer|prompt|메시지|채팅|답장|댓글|입력창|물어보/i.test(composerHay)
      )
    );
    if (isComposer) item.composer = true;

    // Pre-click semantic & action-preview metadata
    const rawHrefAttr = tag === 'a' ? el.getAttribute?.('href') : null;
    const href = rawHrefAttr ? normalizeHref(rawHrefAttr, doc.location?.href) : null;
    item.href = href;
    const newTab = Boolean(tag === 'a' && el.getAttribute?.('target') === '_blank');
    if (newTab) item.newTab = true;
    const btnTypeAttr = tag === 'button' ? String(el.getAttribute?.('type') || el.type || '').toLowerCase() : '';
    const inForm = Boolean(el.form || el.closest?.('form'));
    const isSubmit = (tag === 'button' && (btnTypeAttr === 'submit' || (btnTypeAttr === '' && inForm))) ||
      (tag === 'input' && inputType === 'submit');
    if (isSubmit) {
      item.isSubmit = true;
      if (el.form?.getAttribute?.('action')) {
        const fa = normalizeHref(el.form.getAttribute('action'), doc.location?.href);
        if (fa) item.formAction = fa;
      }
    }
    const rawControls = el.getAttribute?.('aria-controls');
    const ariaControls = rawControls ? cleanText(rawControls, 64) : null;
    if (ariaControls) {
      item.ariaControls = ariaControls;
      item.controls = ariaControls.slice(0, 40);
    }
    const rawHaspopup = String(el.getAttribute?.('aria-haspopup') || '').trim().toLowerCase();
    let ariaHaspopup = null;
    if (rawHaspopup === 'true' || rawHaspopup === 'menu') ariaHaspopup = 'menu';
    else if (['listbox', 'dialog', 'tree', 'grid'].includes(rawHaspopup)) ariaHaspopup = rawHaspopup;
    item.ariaHaspopup = ariaHaspopup;
    if (ariaHaspopup) item.haspopup = ariaHaspopup;

    const rawExpanded = el.getAttribute?.('aria-expanded');
    const ariaExpanded = rawExpanded === 'true' ? 'true' : (rawExpanded === 'false' ? 'false' : null);
    item.ariaExpanded = ariaExpanded;
    if (ariaExpanded !== null) item.expanded = ariaExpanded === 'true';

    const rawSelected = el.getAttribute?.('aria-selected');
    if (rawSelected != null) {
      item.ariaSelected = rawSelected === 'true';
      if (item.ariaSelected) item.selected = true;
    }
    const rawChecked = el.getAttribute?.('aria-checked');
    if (rawChecked != null) {
      item.ariaChecked = rawChecked === 'true';
      if (item.ariaChecked) item.checked = true;
    } else if (tag === 'input' && (inputType === 'checkbox' || inputType === 'radio')) {
      item.ariaChecked = Boolean(el.checked);
      if (el.checked) item.checked = true;
    }
    item.disabled = Boolean(el.disabled || el.getAttribute?.('aria-disabled') === 'true');
    const landmark = getLandmarkContext(el);
    if (landmark) item.landmark = landmark;
    const effectHint = resolveEffectHint({
      tag,
      role,
      inputType,
      ceFlag,
      rawHref: rawHrefAttr,
      href,
      isSubmit,
      ariaHaspopup,
      ariaExpanded,
    });
    if (effectHint) item.effectHint = effectHint;

    if (section && section !== item.label) item.section = section;
    const titleAttr = el.getAttribute?.('title') ? cleanText(el.getAttribute('title'), 60) : '';
    const hint = (item.placeholder && item.placeholder !== item.label)
      ? item.placeholder
      : (titleAttr && titleAttr !== item.label ? titleAttr : (section && section !== item.label ? section : ''));
    if (hint) item.hint = hint;

    if (sensitive) {
      item.sensitive = true;
    } else if (tag === 'select') {
      item.options = [...(el.options || [])].slice(0, 15).map((o) => cleanText(o.text, 40));
      if (el.selectedOptions?.[0]?.text) item.value = cleanText(el.selectedOptions[0].text, 60);
    } else if ((tag === 'input' || tag === 'textarea') && !['button', 'submit', 'reset', 'checkbox', 'radio'].includes(inputType)) {
      if (el.value) item.value = cleanText(el.value, 100);
    } else if (ceFlag) {
      const txt = cleanText(el.textContent, 100);
      if (txt) item.value = txt;
    }

    let inModal = false;
    try {
      inModal = Boolean(
        (modalInfo?.el && doc === document && isComposedAncestor(modalInfo.el, el)) ||
        el.closest?.('[role="dialog"], [role="alertdialog"], dialog[open], [aria-modal="true"]')
      );
    } catch {}

    const isPrimaryControl = Boolean(
      isSubmit ||
      role === 'searchbox' ||
      (kind === 'button' && /primary|cta|submit/i.test(String(el.className || '')))
    );

    return {
      el,
      frameOffset,
      frameIdx: fIdx,
      rect,
      item,
      inModal,
      inViewport,
      occluded,
      editable,
      focused,
      isPrimaryControl,
      domOrder,
    };
  }

  function formatInteractiveYamlLine(item) {
    const yamlRole = resolveYamlInteractiveRole(item);
    const parts = [yamlRole];
    if (item.label) {
      parts.push(`"${escapeYamlText(item.label, 80)}"`);
    }
    parts.push(`[ref=${item.ref}]`);
    if (item.effectHint) parts.push(`[effect=${item.effectHint}]`);
    if (item.href) parts.push(`[href="${escapeYamlText(item.href, 64)}"]`);
    if (item.newTab) parts.push('[newTab]');
    if (item.ariaControls) parts.push(`[controls=${escapeYamlText(item.ariaControls, 40)}]`);
    if (item.ariaHaspopup) parts.push(`[popup=${item.ariaHaspopup}]`);
    if (item.landmark) parts.push(`[landmark="${escapeYamlText(item.landmark, 40)}"]`);
    if (item.editable) parts.push('[editable]');
    if (item.composer) parts.push('[composer]');
    if (item.placeholder && item.placeholder !== item.label) {
      parts.push(`[placeholder="${escapeYamlText(item.placeholder, 40)}"]`);
    }
    if (item.sensitive) {
      parts.push('[sensitive]');
    } else if (item.value && item.value !== item.label) {
      parts.push(`[value="${escapeYamlText(item.value, 60)}"]`);
    }
    if (item.focused) parts.push('[focused]');
    if (item.disabled) parts.push('[disabled]');
    if (item.required) parts.push('[required]');
    if (item.expanded === true) parts.push('[expanded]');
    if (item.selected) parts.push('[selected]');
    if (item.checked) parts.push('[checked]');
    if (item.occluded) parts.push('[occluded]');
    return parts.join(' ');
  }

  function hasExposedSecretField(secrets = []) {
    const secretList = Array.isArray(secrets)
      ? secrets.filter((s) => typeof s === 'string' && s.length >= 3)
      : [];
    if (secretList.length === 0) return false;

    const containsSecret = (str) => {
      if (typeof str !== 'string' || !str) return false;
      for (const sec of secretList) {
        if (str.includes(sec)) return true;
      }
      return false;
    };

    const isElementRendered = (el) => {
      if (!el) return false;
      try {
        if (el.hidden) return false;
        const cs = typeof getComputedStyle === 'function' ? getComputedStyle(el) : null;
        if (cs && (cs.display === 'none' || cs.visibility === 'hidden' || cs.opacity === '0')) return false;
        if (typeof el.getBoundingClientRect === 'function') {
          const rect = el.getBoundingClientRect();
          if (rect.width <= 0 || rect.height <= 0) return false;
        }
      } catch {}
      return true;
    };

    const visitedRoots = new Set();
    const scanRoot = (root, depth = 0) => {
      if (!root || visitedRoots.has(root) || depth > 6) return false;
      visitedRoots.add(root);
      try {
        if (root.body && containsSecret(root.body.innerText)) return true;
      } catch {}
      let nodes = [];
      try {
        nodes = root.querySelectorAll ? [...root.querySelectorAll('*')] : [];
      } catch {
        return false;
      }
      for (const el of nodes) {
        if (!el) continue;
        const tag = String(el.tagName || '').toLowerCase();
        if (tag === 'script' || tag === 'style' || tag === 'noscript' || tag === 'template') continue;

        // Recurse into open Shadow DOM
        if (el.shadowRoot && scanRoot(el.shadowRoot, depth + 1)) return true;

        // Recurse into same-origin iframes (cross-origin throws SecurityError and is safely ignored)
        if (tag === 'iframe' || tag === 'frame') {
          try {
            if (el.contentDocument && scanRoot(el.contentDocument, depth + 1)) return true;
          } catch {}
          continue;
        }

        if (!isElementRendered(el)) continue;

        // Check non-password inputs, textareas, and any contenteditable (including boolean contenteditable="")
        if (tag === 'input' || tag === 'textarea') {
          const type = tag === 'input'
            ? String(el.type || (typeof el.getAttribute === 'function' ? el.getAttribute('type') : '') || 'text').toLowerCase()
            : 'text';
          if (tag === 'input' && type === 'password') continue;
          if (containsSecret(typeof el.value === 'string' ? el.value : '')) return true;
          continue;
        }

        const ceAttr = typeof el.getAttribute === 'function' ? el.getAttribute('contenteditable') : null;
        const isEditable = Boolean(
          el.isContentEditable ||
          (ceAttr !== null && String(ceAttr).toLowerCase() !== 'false')
        );
        if (isEditable) {
          if (containsSecret(String(el.textContent || ''))) return true;
          continue;
        }

        // Check visible direct text nodes echoing the secret (e.g., <span>, <div>, modal confirmation text)
        if (el.childNodes && el.childNodes.length > 0) {
          for (const ch of el.childNodes) {
            if (ch && ch.nodeType === 3 && containsSecret(ch.nodeValue || ch.textContent || '')) {
              return true;
            }
          }
        } else if (containsSecret(String(el.textContent || ''))) {
          return true;
        }
      }
      return false;
    };

    try {
      return scanRoot(document, 0);
    } catch {
      return true;
    }
  }

  function pruneAndCompactTree(node, selectedElSet) {
    if (!node) return null;
    if (node.kind === 'text') {
      return node.text ? node : null;
    }
    if (node.kind === 'canvas' || node.kind === 'img') {
      return node;
    }

    const keptChildren = [];
    for (const child of node.children || []) {
      const pruned = pruneAndCompactTree(child, selectedElSet);
      if (!pruned) continue;
      // Merge adjacent inline text siblings that do not cross a block boundary
      const prev = keptChildren[keptChildren.length - 1];
      if (pruned.kind === 'text' && prev && prev.kind === 'text' && !pruned.blockStart) {
        const merged = cleanText(`${prev.text} ${pruned.text}`, 180);
        if (merged) {
          prev.text = merged;
          prev.priority = Math.max(prev.priority, pruned.priority);
        }
        continue;
      }
      keptChildren.push(pruned);
    }

    if (node.kind === 'interactive') {
      const kept = selectedElSet.has(node.el);
      if (!kept) {
        // If this wrapper interactive element wasn't kept, hoist any kept interactive children
        if (keptChildren.length === 1) return keptChildren[0];
        if (keptChildren.length > 1) return { kind: 'fragment', children: keptChildren, priority: Math.max(...keptChildren.map((c) => c.priority)) };
        return null;
      }
      node.children = keptChildren;
      node.priority = Math.max(node.priority, ...keptChildren.map((c) => c.priority));
      return node;
    }

    if (node.kind === 'fragment') {
      if (keptChildren.length === 0) return null;
      if (keptChildren.length === 1) return keptChildren[0];
      node.children = keptChildren;
      node.priority = Math.max(...keptChildren.map((c) => c.priority));
      return node;
    }

    if (node.kind === 'heading') {
      // Remove redundant plain text child that duplicates the heading label
      const nonTextChildren = keptChildren.filter((c) => c.kind !== 'text');
      node.children = nonTextChildren;
      if (!node.name && nonTextChildren.length === 0) return null;
      node.priority = Math.max(node.priority, ...nonTextChildren.map((c) => c.priority));
      return node;
    }

    // Semantic container or iframe
    if (keptChildren.length === 0) return null;
    // Unwrap fragment children
    const flatChildren = [];
    for (const ch of keptChildren) {
      if (ch.kind === 'fragment') flatChildren.push(...ch.children);
      else flatChildren.push(ch);
    }
    node.children = flatChildren;
    node.priority = Math.max(node.priority, ...flatChildren.map((c) => c.priority));
    return node;
  }

  function flattenTreeToLines(roots) {
    const lines = [];

    function emit(node, depth, parentLineIdx) {
      if (!node) return;
      if (node.kind === 'fragment') {
        for (const c of node.children || []) emit(c, depth, parentLineIdx);
        return;
      }
      const d = Math.min(depth, MAX_EMIT_DEPTH);
      const indent = '  '.repeat(d);

      if (node.kind === 'text') {
        lines.push({
          text: `${indent}- text: "${escapeYamlText(node.text, 160)}"`,
          priority: node.priority,
          isText: true,
          isContainer: false,
          depth: d,
          parentIdx: parentLineIdx,
        });
        return;
      }

      if (node.kind === 'canvas') {
        const labelPart = node.name ? ` "${escapeYamlText(node.name, 50)}"` : '';
        lines.push({
          text: `${indent}- canvas${labelPart} [${node.sizeText}]`,
          priority: node.priority,
          isText: false,
          isContainer: false,
          depth: d,
          parentIdx: parentLineIdx,
        });
        return;
      }

      if (node.kind === 'img') {
        lines.push({
          text: `${indent}- img "${escapeYamlText(node.name, 80)}"`,
          priority: node.priority,
          isText: true,
          isContainer: false,
          depth: d,
          parentIdx: parentLineIdx,
        });
        return;
      }

      if (node.kind === 'heading') {
        const hasChildren = (node.children?.length || 0) > 0;
        const singleInteractiveSameLabel = hasChildren && node.children.length === 1 &&
          node.children[0].kind === 'interactive' &&
          node.children[0].candidate?.item?.label === node.name;
        const labelPart = node.name && !singleInteractiveSameLabel ? ` "${escapeYamlText(node.name, 100)}"` : '';
        const idx = lines.length;
        lines.push({
          text: `${indent}- heading${labelPart} [level=${node.level}]${hasChildren ? ':' : ''}`,
          priority: node.priority,
          isText: false,
          isContainer: hasChildren,
          depth: d,
          parentIdx: parentLineIdx,
        });
        if (hasChildren) {
          for (const c of node.children) emit(c, depth + 1, idx);
        }
        return;
      }

      if (node.kind === 'interactive') {
        const item = node.candidate?.item;
        if (!item || !item.ref) return;
        const hasChildren = (node.children?.length || 0) > 0;
        const idx = lines.length;
        lines.push({
          text: `${indent}- ${formatInteractiveYamlLine(item)}${hasChildren ? ':' : ''}`,
          priority: node.priority,
          isText: false,
          isContainer: hasChildren,
          depth: d,
          parentIdx: parentLineIdx,
        });
        if (hasChildren) {
          for (const c of node.children) emit(c, depth + 1, idx);
        }
        return;
      }

      // Semantic container / iframe
      const children = node.children || [];
      // Compact single-text leaf cell/header/listitem onto one line
      if (
        children.length === 1 &&
        children[0].kind === 'text' &&
        ['cell', 'gridcell', 'columnheader', 'rowheader', 'listitem', 'status', 'alert'].includes(node.role) &&
        !node.name
      ) {
        lines.push({
          text: `${indent}- ${node.role} "${escapeYamlText(children[0].text, 120)}"`,
          priority: node.priority,
          isText: true,
          isContainer: false,
          depth: d,
          parentIdx: parentLineIdx,
        });
        return;
      }

      const namePart = node.name ? ` "${escapeYamlText(node.name, 60)}"` : '';
      const framePart = node.kind === 'iframe' ? ` [frame=f${node.frameIdx}]` : '';
      const idx = lines.length;
      lines.push({
        text: `${indent}- ${node.role}${namePart}${framePart}:`,
        priority: node.priority,
        isText: false,
        isContainer: true,
        depth: d,
        parentIdx: parentLineIdx,
      });
      for (const c of children) emit(c, depth + 1, idx);
    }

    for (const r of roots) emit(r, 0, -1);
    return lines;
  }

  function serializeLinesWithinBudget(lines, maxChars = MAX_ARIA_CHARS) {
    if (!lines.length) return '';

    const calcTotal = (keepArr) => {
      let sum = 0;
      let count = 0;
      for (let i = 0; i < lines.length; i++) {
        if (!keepArr[i]) continue;
        sum += lines[i].text.length + (count > 0 ? 1 : 0);
        count++;
      }
      return sum;
    };

    const pruneEmptyContainers = (keepArr) => {
      let changed = true;
      while (changed) {
        changed = false;
        const hasKeptChild = new Array(lines.length).fill(false);
        for (let i = 0; i < lines.length; i++) {
          if (keepArr[i] && lines[i].parentIdx >= 0) {
            hasKeptChild[lines[i].parentIdx] = true;
          }
        }
        for (let i = 0; i < lines.length; i++) {
          if (keepArr[i] && lines[i].isContainer && !hasKeptChild[i]) {
            keepArr[i] = false;
            changed = true;
          }
        }
      }
    };

    const keep = new Array(lines.length).fill(true);
    if (calcTotal(keep) <= maxChars) {
      return lines.map((l) => l.text).join('\n');
    }

    // Progressive priority-based pruning (always preserving reading order!)
    // Pass 1: drop far off-viewport (priority 0)
    for (let i = 0; i < lines.length; i++) {
      if (lines[i].priority === 0) keep[i] = false;
    }
    pruneEmptyContainers(keep);
    if (calcTotal(keep) <= maxChars) {
      return lines.filter((_, i) => keep[i]).map((l) => l.text).join('\n');
    }

    // Pass 2: drop off-viewport text lines (priority 1, isText) from the end
    for (let i = lines.length - 1; i >= 0 && calcTotal(keep) > maxChars; i--) {
      if (keep[i] && lines[i].priority === 1 && lines[i].isText) keep[i] = false;
    }
    pruneEmptyContainers(keep);
    if (calcTotal(keep) <= maxChars) {
      return lines.filter((_, i) => keep[i]).map((l) => l.text).join('\n');
    }

    // Pass 3: drop remaining off-viewport (priority 1) non-container lines from the end
    for (let i = lines.length - 1; i >= 0 && calcTotal(keep) > maxChars; i--) {
      if (keep[i] && lines[i].priority === 1 && !lines[i].isContainer) keep[i] = false;
    }
    pruneEmptyContainers(keep);
    if (calcTotal(keep) <= maxChars) {
      return lines.filter((_, i) => keep[i]).map((l) => l.text).join('\n');
    }

    // Pass 4: drop in-viewport plain text (priority 2, isText) from the end
    for (let i = lines.length - 1; i >= 0 && calcTotal(keep) > maxChars; i--) {
      if (keep[i] && lines[i].priority === 2 && lines[i].isText) keep[i] = false;
    }
    pruneEmptyContainers(keep);
    if (calcTotal(keep) <= maxChars) {
      return lines.filter((_, i) => keep[i]).map((l) => l.text).join('\n');
    }

    // Pass 5: trim priority 2 non-container lines from the end (keeping active modal priority 3 intact!)
    for (let i = lines.length - 1; i >= 0 && calcTotal(keep) > maxChars; i--) {
      if (keep[i] && lines[i].priority === 2 && !lines[i].isContainer) keep[i] = false;
    }
    pruneEmptyContainers(keep);
    if (calcTotal(keep) <= maxChars) {
      return lines.filter((_, i) => keep[i]).map((l) => l.text).join('\n');
    }

    // Pass 6: last resort, trim priority 3 text then trailing lines to stay within maxChars
    for (let i = lines.length - 1; i >= 0 && calcTotal(keep) > maxChars; i--) {
      if (keep[i] && !lines[i].isContainer) keep[i] = false;
    }
    pruneEmptyContainers(keep);

    const out = lines.filter((_, i) => keep[i]).map((l) => l.text).join('\n');
    return out.length > maxChars ? out.slice(0, maxChars) : out;
  }

  function observe() {
    refMap = new Map();
    lastObservedItems = [];

    const vh = window.innerHeight || 900;
    const vw = window.innerWidth || 1200;
    const modalInfo = findActiveModalInfo();
    const candidates = [];
    const seenInteractive = new Set();
    let frameCount = 0;
    let walkedNodes = 0;

    function computePriority(rect, inModal) {
      if (inModal) return 3;
      const inVp = rect.bottom > 0 && rect.top < vh && rect.right > 0 && rect.left < vw;
      if (inVp) return 2;
      const nearVp = rect.bottom >= -220 && rect.top <= vh + 560 && rect.right >= -100 && rect.left <= vw + 220;
      return nearVp ? 1 : 0;
    }

    function walkChildren(parentNode, doc, win, frameOffset, fIdx, insideInteractive, inModalBranch) {
      const out = [];
      const childNodes = parentNode.childNodes?.length
        ? parentNode.childNodes
        : (parentNode.children || []);

      for (let i = 0; i < childNodes.length; i++) {
        if (walkedNodes >= MAX_WALK_NODES) break;
        const child = childNodes[i];
        if (!child) continue;

        if (child.nodeType === 3) {
          if (insideInteractive) continue;
          const raw = cleanText(child.nodeValue, 180);
          if (!raw) continue;
          const pEl = child.parentElement || (parentNode.nodeType === 1 ? parentNode : null);
          if (pEl) {
            if (isInsideYogiHost(pEl)) continue;
            const st = getComputedStyleSafe(pEl, win);
            if (!st || st.display === 'none' || st.visibility === 'hidden' || Number(st.opacity) === 0) continue;
            const pRect = getGlobalRect(pEl, frameOffset);
            if (pRect.width <= 1 && pRect.height <= 1 && (st.overflow === 'hidden' || st.clip === 'rect(0px, 0px, 0px, 0px)')) {
              continue;
            }
            const prio = computePriority(pRect, inModalBranch);
            out.push({ kind: 'text', text: raw, priority: prio, blockStart: false });
          } else {
            out.push({ kind: 'text', text: raw, priority: inModalBranch ? 3 : 1, blockStart: false });
          }
          continue;
        }

        if (child.nodeType !== 1) continue;
        walkedNodes++;
        const built = walkElement(child, doc, win, frameOffset, fIdx, insideInteractive, inModalBranch);
        if (!built) continue;
        if (built.kind === 'fragment') {
          if (built.blockBoundary && built.children.length > 0 && built.children[0].kind === 'text') {
            built.children[0].blockStart = true;
          }
          out.push(...built.children);
        } else {
          out.push(built);
        }
      }
      return out;
    }

    function walkElement(el, doc, win, frameOffset, fIdx, insideInteractive, inModalBranch) {
      if (!el || !el.isConnected || el.hidden || isInsideYogiHost(el)) return null;
      const tag = el.tagName?.toLowerCase?.() || '';
      if (SKIP_TREE_TAGS.has(tag)) return null;

      const style = getComputedStyleSafe(el, win);
      if (!style || style.display === 'none' || Number(style.opacity) === 0) return null;

      // Skip visually hidden .sr-only containers when non-interactive
      const isHiddenVis = style.visibility === 'hidden';
      const isModalRoot = Boolean(
        (modalInfo.el && doc === document && el === modalInfo.el) ||
        (el.getAttribute?.('aria-modal') === 'true') ||
        (tag === 'dialog' && (el.hasAttribute?.('open') || el.open))
      );
      const nextInModal = inModalBranch || isModalRoot;

      // Same-origin iframe recursion in exact DOM reading order
      if (tag === 'iframe') {
        if (isHiddenVis || frameCount >= 6) return null;
        const vis = isVisible(el, win, frameOffset);
        if (!vis) return null;
        try {
          const fDoc = el.contentDocument;
          const fWin = el.contentWindow;
          if (!fDoc || !fWin) return null;
          frameCount += 1;
          const curFrameIdx = frameCount;
          const fOffset = { left: vis.rect.left, top: vis.rect.top };
          const fRoot = fDoc.body || fDoc.documentElement;
          const fChildren = fRoot
            ? walkChildren(fRoot, fDoc, fWin, fOffset, curFrameIdx, false, nextInModal)
            : [];
          return {
            kind: 'iframe',
            role: 'iframe',
            name: getContainerName(el, doc),
            frameIdx: curFrameIdx,
            priority: computePriority(vis.rect, nextInModal),
            children: fChildren,
          };
        } catch {
          // Cross-origin iframe safely skipped
          return null;
        }
      }

      // Check if el is an interactive candidate
      let candidate = null;
      if (!isHiddenVis && !seenInteractive.has(el) && candidates.length < MAX_POOL_HARD) {
        const isBaseInteractive = matchesInteractiveBase(el);
        const isPointer = !isBaseInteractive && isCursorPointerTrigger(el, style);
        if (isBaseInteractive || isPointer) {
          const vis = isVisible(el, win, frameOffset);
          if (vis) {
            const inVpOrModal = nextInModal ||
              (vis.rect.bottom > 0 && vis.rect.top < vh && vis.rect.right > 0 && vis.rect.left < vw);
            if (candidates.length < MAX_POOL || inVpOrModal) {
              const rec = buildCandidateRecord(
                el, doc, win, frameOffset, fIdx, vis, modalInfo, candidates.length, vh, vw
              );
              if (rec) {
                seenInteractive.add(el);
                candidates.push(rec);
                candidate = rec;
              }
            }
          }
        }
      }

      if (candidate) {
        // Still descend into interactive element's children / shadowRoot to catch nested interactive controls
        // (e.g. wrapper role="textbox" containing <input>), while suppressing duplicate inner text nodes
        const childNodes = [];
        if (el.shadowRoot && !isInsideYogiHost(el)) {
          childNodes.push(...walkChildren(el.shadowRoot, doc, win, frameOffset, fIdx, true, nextInModal));
        }
        childNodes.push(...walkChildren(el, doc, win, frameOffset, fIdx, true, nextInModal));
        return {
          kind: 'interactive',
          el,
          candidate,
          priority: computePriority(candidate.rect, nextInModal || candidate.inModal),
          children: childNodes,
        };
      }

      // Never dump raw internal draft/option text from editable or select elements as plain tree text
      if (tag === 'textarea' || tag === 'select' || tag === 'option' || isContentEditableEl(el)) {
        return null;
      }

      // Skip aria-hidden decorative non-interactive elements unless they contain focusable controls
      if (el.getAttribute?.('aria-hidden') === 'true' && !el.querySelector?.(INTERACTIVE_SELECTOR)) {
        return null;
      }

      // Visible <canvas> landmark
      if (tag === 'canvas' && !isHiddenVis && !insideInteractive) {
        const vis = isVisible(el, win, frameOffset);
        if (vis && vis.rect.width >= 40 && vis.rect.height >= 40) {
          return {
            kind: 'canvas',
            name: getContainerName(el, doc),
            sizeText: `${Math.round(vis.rect.width)}x${Math.round(vis.rect.height)}`,
            priority: computePriority(vis.rect, nextInModal),
          };
        }
        return null;
      }

      // Visible meaningful <img> with alt text (outside interactive elements)
      if (tag === 'img' && !isHiddenVis && !insideInteractive) {
        const alt = cleanText(el.getAttribute?.('alt') || '', 80);
        if (alt) {
          const vis = isVisible(el, win, frameOffset);
          if (vis) {
            return {
              kind: 'img',
              name: alt,
              priority: computePriority(vis.rect, nextInModal),
            };
          }
        }
        return null;
      }

      // Check semantic heading or container role
      const semantic = !isHiddenVis ? resolveSemanticContainerRole(el) : null;
      const children = [];
      if (el.shadowRoot && !isInsideYogiHost(el)) {
        children.push(...walkChildren(el.shadowRoot, doc, win, frameOffset, fIdx, insideInteractive, nextInModal));
      }
      children.push(...walkChildren(el, doc, win, frameOffset, fIdx, insideInteractive, nextInModal));

      if (semantic && semantic.role === 'heading' && !insideInteractive) {
        const rect = getGlobalRect(el, frameOffset);
        const hText = cleanText(el.innerText || el.textContent || '', 100);
        if (!hText && children.length === 0) return null;
        return {
          kind: 'heading',
          role: 'heading',
          level: semantic.level,
          name: hText,
          priority: computePriority(rect, nextInModal),
          children,
        };
      }

      if (semantic && !insideInteractive) {
        if (children.length === 0) return null;
        const rect = getGlobalRect(el, frameOffset);
        return {
          kind: 'container',
          role: semantic.role,
          name: getContainerName(el, doc),
          priority: computePriority(rect, nextInModal),
          children,
        };
      }

      // Meaningless wrapper (<div>, <span>, <p>, etc.) -> prune wrapper, hoist meaningful children
      if (children.length === 0) return null;
      return {
        kind: 'fragment',
        blockBoundary: BLOCK_BOUNDARY_TAGS.has(tag),
        children,
      };
    }

    const bodyRoot = document.body || document.documentElement;
    lastObservedElements = [];
    const rawRoots = bodyRoot
      ? walkChildren(bodyRoot, document, window, { left: 0, top: 0 }, 0, false, false)
      : [];

    // Select up to MAX_ELEMENTS (140):
    // When candidates exceed 140, prioritize active modal & viewport controls first,
    // then sort the chosen set back into pure DOM reading order (NEVER score-shuffle!).
    let selected = candidates;
    if (candidates.length > MAX_ELEMENTS) {
      const rankForCap = (c) => {
        if (c.inModal && !c.occluded) return 400 + (c.focused ? 20 : 0) + (c.editable ? 10 : 0);
        if (c.inViewport && !c.occluded) return 300 + (c.focused ? 30 : 0) + (c.editable ? 20 : 0) + (c.isPrimaryControl ? 10 : 0);
        if (c.inModal) return 250;
        if (c.inViewport) return 200;
        return 100;
      };
      selected = [...candidates]
        .sort((a, b) => (rankForCap(b) - rankForCap(a)) || (a.domOrder - b.domOrder))
        .slice(0, MAX_ELEMENTS)
        .sort((a, b) => a.domOrder - b.domOrder);
    }

    const elements = [];
    const selectedElSet = new Set();
    const frameCounters = new Map();
    let focusedRef = null;
    let viewportElementCount = 0;

    for (let i = 0; i < selected.length; i++) {
      const c = selected[i];
      const count = (frameCounters.get(c.frameIdx) || 0) + 1;
      frameCounters.set(c.frameIdx, count);
      const ref = c.frameIdx > 0 ? `f${c.frameIdx}e${count}` : `e${count}`;
      const num = i + 1;
      c.item.ref = ref;
      c.item.num = num;
      selectedElSet.add(c.el);
      refMap.set(ref, { weak: new WeakRef(c.el), frameOffset: c.frameOffset, num });
      lastObservedItems.push({
        ref,
        num,
        rect: c.rect,
        occluded: Boolean(c.item.occluded),
        inViewport: Boolean(c.item.inViewport),
      });
      elements.push(c.item);
      if (c.item.focused && !focusedRef) {
        focusedRef = ref;
      }
      if (c.item.inViewport && !c.item.occluded) {
        viewportElementCount += 1;
      }
    }
    lastObservedElements = elements;

    // Build & serialize hierarchical ARIA/Semantic Tree in reading order
    const prunedRoots = [];
    for (const r of rawRoots) {
      const p = pruneAndCompactTree(r, selectedElSet);
      if (!p) continue;
      if (p.kind === 'fragment') prunedRoots.push(...p.children);
      else prunedRoots.push(p);
    }
    const treeLines = flattenTreeToLines(prunedRoots);
    const ariaTree = serializeLinesWithinBudget(treeLines, MAX_ARIA_CHARS);

    const activeModal = modalInfo.el ? cleanText(modalInfo.el.innerText, 240) : null;

    const scrollY = Math.round(window.scrollY || 0);
    const scrollHeight = Math.round(document.documentElement?.scrollHeight || document.body?.scrollHeight || 0);
    const viewportHeight = Math.round(window.innerHeight || 0);
    const maxScroll = Math.max(0, scrollHeight - viewportHeight);
    const scrollPercent = maxScroll > 0 ? Math.min(100, Math.max(0, Math.round((scrollY / maxScroll) * 100))) : 0;
    const canScrollUp = scrollY > 4;
    const canScrollDown = maxScroll > 4 && scrollY < maxScroll - 4;

    return {
      url: location.href,
      title: document.title || '',
      viewport: {
        width: Math.round(window.innerWidth || 0),
        height: viewportHeight,
      },
      scroll: {
        x: Math.round(window.scrollX || 0),
        y: scrollY,
        height: scrollHeight,
        viewportHeight,
      },
      scrollPercent,
      canScrollDown,
      canScrollUp,
      hasCanvas: Boolean(document.querySelector('canvas, [role="application"]')),
      activeModal,
      focusedRef,
      viewportElementCount,
      ariaTree,
      pageText: extractVisibleText(),
      elements,
    };
  }

  // Fast (<20ms) zero-token context extractor for context-aware Side Panel suggestions
  function getQuickContext() {
    const url = location.href;
    const title = cleanText(document.title || '', 160);
    const vh = window.innerHeight || 900;
    const vw = window.innerWidth || 1200;

    // 1. H1 heading
    let h1 = '';
    try {
      const h1Nodes = document.querySelectorAll('h1, [role="heading"][aria-level="1"]');
      for (const el of h1Nodes) {
        if (isInsideYogiHost(el)) continue;
        const st = getComputedStyleSafe(el, window);
        if (st && (st.display === 'none' || st.visibility === 'hidden')) continue;
        const txt = cleanText(el.innerText || el.textContent || '', 140);
        if (txt) {
          h1 = txt;
          break;
        }
      }
    } catch {}

    // 2. Canvas / Application check
    let hasCanvas = false;
    try {
      const canvases = document.querySelectorAll('canvas, [role="application"]');
      for (const el of canvases) {
        if (isInsideYogiHost(el)) continue;
        const st = getComputedStyleSafe(el, window);
        if (st && (st.display === 'none' || st.visibility === 'hidden')) continue;
        hasCanvas = true;
        break;
      }
    } catch {}

    // 3. Video check
    let hasVideo = VIDEO_URL_RE.test(url);
    if (!hasVideo) {
      try {
        const videos = document.querySelectorAll('video');
        for (const v of videos) {
          if (isInsideYogiHost(v)) continue;
          const st = getComputedStyleSafe(v, window);
          if (st && (st.display === 'none' || st.visibility === 'hidden')) continue;
          hasVideo = true;
          break;
        }
      } catch {}
    }
    if (!hasVideo) {
      try {
        const iframes = document.querySelectorAll('iframe');
        for (let i = 0; i < Math.min(iframes.length, 10); i++) {
          const src = iframes[i].getAttribute?.('src') || '';
          if (VIDEO_IFRAME_RE.test(src)) {
            hasVideo = true;
            break;
          }
        }
      } catch {}
    }

    // 4. Search input & Form inputs check (bounded scan)
    let hasSearchInput = false;
    let nonSearchEditableCount = 0;
    let hasTextareaOrSelect = false;
    try {
      const fields = document.querySelectorAll('input, textarea, select, [role="searchbox"], [role="textbox"], [contenteditable="true"], [contenteditable=""], [contenteditable="plaintext-only"]');
      const limit = Math.min(fields.length, 50);
      for (let i = 0; i < limit; i++) {
        const el = fields[i];
        if (isInsideYogiHost(el) || el.hidden || el.disabled) continue;
        const st = getComputedStyleSafe(el, window);
        if (st && (st.display === 'none' || st.visibility === 'hidden')) continue;
        const tag = el.tagName.toLowerCase();
        const type = tag === 'input' ? (el.getAttribute?.('type') || 'text').toLowerCase() : '';
        if (tag === 'input' && type === 'hidden') continue;

        const role = (el.getAttribute?.('role') || '').toLowerCase();
        const meta = [
          el.getAttribute?.('name'),
          el.getAttribute?.('placeholder'),
          el.getAttribute?.('aria-label'),
          el.id,
        ].filter(Boolean).join(' ');

        const isSearch = role === 'searchbox' || type === 'search' || SEARCH_HINT_RE.test(meta);
        if (isSearch) {
          hasSearchInput = true;
          continue;
        }
        if (tag === 'input' && ['button', 'submit', 'reset', 'image'].includes(type)) continue;
        nonSearchEditableCount += 1;
        if (tag === 'textarea' || tag === 'select' || isContentEditableEl(el)) {
          hasTextareaOrSelect = true;
        }
      }
    } catch {}
    const hasFormInputs = nonSearchEditableCount >= 2 || (nonSearchEditableCount >= 1 && hasTextareaOrSelect);

    // 5. Table check
    let hasTable = false;
    try {
      const tables = document.querySelectorAll('table, [role="table"], [role="grid"]');
      const limit = Math.min(tables.length, 10);
      for (let i = 0; i < limit; i++) {
        const tb = tables[i];
        if (isInsideYogiHost(tb)) continue;
        const st = getComputedStyleSafe(tb, window);
        if (st && (st.display === 'none' || st.visibility === 'hidden')) continue;
        const rows = tb.querySelectorAll?.('tr, [role="row"]') || [];
        const cells = tb.querySelectorAll?.('td, th, [role="cell"], [role="gridcell"], [role="columnheader"]') || [];
        if (rows.length >= 2 || cells.length >= 2 || tb.getAttribute?.('role') === 'table' || tb.getAttribute?.('role') === 'grid') {
          hasTable = true;
          break;
        }
      }
    } catch {}

    // 6. Fast bounded price pattern check (~2,500 chars max via TreeWalker)
    let hasPricePattern = PRICE_PATTERN_RE.test(title) || PRICE_PATTERN_RE.test(h1);
    if (!hasPricePattern && (document.body || document.documentElement)) {
      try {
        const walker = document.createTreeWalker(document.body || document.documentElement, NodeFilter.SHOW_TEXT, {
          acceptNode(node) {
            const parent = node.parentElement;
            if (!parent || isInsideYogiHost(parent)) return NodeFilter.FILTER_REJECT;
            if (parent.closest?.('script, style, noscript, template')) return NodeFilter.FILTER_REJECT;
            const t = node.nodeValue?.trim();
            if (!t) return NodeFilter.FILTER_REJECT;
            const st = getComputedStyleSafe(parent, window);
            if (st && (st.display === 'none' || st.visibility === 'hidden')) return NodeFilter.FILTER_REJECT;
            return NodeFilter.FILTER_ACCEPT;
          },
        });
        let sampled = 0;
        let n;
        while ((n = walker.nextNode()) && sampled < 2500) {
          const chunk = n.nodeValue || '';
          sampled += chunk.length;
          if (PRICE_PATTERN_RE.test(chunk)) {
            hasPricePattern = true;
            break;
          }
        }
      } catch {}
    }

    // 7. Top visible actions in viewport (up to 6 unique concise labels)
    const topActions = [];
    const seenActions = new Set();
    try {
      const actionNodes = document.querySelectorAll('button, [role="button"], input[type="submit"], a[href]');
      const limit = Math.min(actionNodes.length, 48);
      for (let i = 0; i < limit && topActions.length < 6; i++) {
        const el = actionNodes[i];
        if (isInsideYogiHost(el) || el.hidden || el.disabled) continue;
        const st = getComputedStyleSafe(el, window);
        if (!st || st.display === 'none' || st.visibility === 'hidden' || Number(st.opacity) === 0) continue;
        const r = el.getBoundingClientRect?.();
        if (!r || r.width < 4 || r.height < 4) continue;
        if (r.bottom <= 0 || r.top >= vh || r.right <= 0 || r.left >= vw) continue;
        const lbl = cleanText(getAccessibleLabel(el, document), 40);
        if (!lbl || lbl.length < 2) continue;
        const key = lbl.toLowerCase();
        if (seenActions.has(key)) continue;
        seenActions.add(key);
        topActions.push(lbl);
      }
    } catch {}

    return {
      url,
      title,
      h1,
      hasCanvas,
      hasVideo,
      hasSearchInput,
      hasTable,
      hasPricePattern,
      hasFormInputs,
      topActions,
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
    return lastObservedItems
      .filter((item) => (
        !item.occluded &&
        item.rect.right > 0 && item.rect.left < vw && item.rect.bottom > 0 && item.rect.top < vh
      ))
      .slice(0, MAX_SOM_ITEMS);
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

  function augmentWithAxTree(axNodes, targetElements = null) {
    const list = Array.isArray(targetElements) ? targetElements : lastObservedElements;
    if (!Array.isArray(axNodes) || axNodes.length === 0 || !Array.isArray(list) || list.length === 0) {
      return { enrichedCount: 0, elements: list || [] };
    }
    const byBackendId = new Map();
    const byRoleName = new Map();

    const readAxVal = (v) => (v && typeof v === 'object' && 'value' in v ? v.value : v);

    for (const node of axNodes) {
      if (!node || typeof node !== 'object' || node.ignored) continue;
      const axRole = cleanText(readAxVal(node.role) || '', 32).toLowerCase();
      const axName = cleanText(readAxVal(node.name) || '', 80).toLowerCase();
      const props = {};
      if (Array.isArray(node.properties)) {
        for (const p of node.properties) {
          if (p && p.name) props[p.name] = readAxVal(p.value);
        }
      }
      const entry = {
        role: axRole,
        name: axName,
        expanded: props.expanded !== undefined ? Boolean(props.expanded) : node.expanded,
        selected: props.selected !== undefined ? Boolean(props.selected) : node.selected,
        checked: props.checked !== undefined ? Boolean(props.checked) : node.checked,
        disabled: props.disabled !== undefined ? Boolean(props.disabled) : node.disabled,
        haspopup: props.haspopup || node.haspopup || null,
      };
      if (Number.isInteger(node.backendDOMNodeId)) {
        byBackendId.set(node.backendDOMNodeId, entry);
      } else if (Number.isInteger(node.backendNodeId)) {
        byBackendId.set(node.backendNodeId, entry);
      }
      if (axRole && axName) {
        byRoleName.set(`${axRole}|${axName}`, entry);
      }
    }

    let enrichedCount = 0;
    for (const item of list) {
      if (!item || typeof item !== 'object') continue;
      const itemRole = cleanText(item.role || '', 32).toLowerCase();
      const itemLabel = cleanText(item.label || '', 80).toLowerCase();
      const match = (Number.isInteger(item.backendNodeId) && byBackendId.get(item.backendNodeId))
        || (itemRole && itemLabel && byRoleName.get(`${itemRole}|${itemLabel}`))
        || null;
      if (!match) continue;
      let changed = false;
      if (match.role && (!item.role || item.role === 'control')) {
        item.role = match.role;
        changed = true;
      }
      if (match.expanded !== undefined && item.ariaExpanded == null) {
        item.ariaExpanded = match.expanded ? 'true' : 'false';
        item.expanded = Boolean(match.expanded);
        changed = true;
      }
      if (match.selected !== undefined && item.ariaSelected === undefined) {
        item.ariaSelected = Boolean(match.selected);
        if (item.ariaSelected) item.selected = true;
        changed = true;
      }
      if (match.checked !== undefined && item.ariaChecked === undefined) {
        item.ariaChecked = Boolean(match.checked);
        if (item.ariaChecked) item.checked = true;
        changed = true;
      }
      if (match.disabled && !item.disabled) {
        item.disabled = true;
        changed = true;
      }
      if (match.haspopup && !item.ariaHaspopup) {
        const hp = String(match.haspopup).toLowerCase();
        if (['menu', 'listbox', 'dialog', 'tree', 'grid'].includes(hp)) {
          item.ariaHaspopup = hp;
          item.haspopup = hp;
          changed = true;
        }
      }
      if (changed) enrichedCount += 1;
    }
    return { enrichedCount, elements: list };
  }

  return Object.freeze({
    observe,
    resolve: getElement,
    getElement,
    getElementInfo,
    getSomItems,
    getQuickContext,
    augmentWithAxTree,
    findTextRect,
    findInPage,
    extractContent,
    hasExposedSecretField,
  });
})();
