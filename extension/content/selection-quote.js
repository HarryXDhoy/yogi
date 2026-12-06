// Yogi v2.9.0 Webpage Highlight Auto-Quote Detector.
// Captures non-sensitive webpage text selections (debounced 180ms, capped at 1,200 chars)
// and emits YOGI_PAGE_SELECTION_CHANGED to the Service Worker for Side Panel quote chips.
(() => {
  if (globalThis.__yogiSelectionQuoteMounted) return;
  globalThis.__yogiSelectionQuoteMounted = true;

  const DEBOUNCE_MS = 180;
  const MIN_CHARS = 2;
  const MAX_CHARS = 1200;
  const IGNORED_HOST_IDS = new Set(['yogi-v2-shadow-host', 'yogi-corner-launcher-host']);

  let debounceTimer = null;
  let lastEmittedText = '';

  function isIgnoredElement(el) {
    if (!el || el.nodeType !== 1) return false;
    if (el.id && IGNORED_HOST_IDS.has(el.id)) return true;
    const tag = String(el.tagName || '').toUpperCase();
    if (tag === 'INPUT') {
      const type = String(el.type || el.getAttribute?.('type') || '').toLowerCase();
      if (type === 'password') return true;
    }
    if (tag === 'TEXTAREA') {
      if (el.hasAttribute?.('data-sensitive') || el.dataset?.sensitive !== undefined) {
        return true;
      }
    }
    try {
      if (typeof el.matches === 'function' && el.matches('input[type="password"], textarea[data-sensitive], #yogi-v2-shadow-host, #yogi-corner-launcher-host')) {
        return true;
      }
    } catch {}
    return false;
  }

  function isIgnoredNode(node) {
    if (!node) return false;
    let cur = node.nodeType === 1 ? node : (node.parentElement || node.parentNode || null);
    let guard = 0;
    while (cur && guard < 64) {
      guard += 1;
      if (cur.nodeType === 1 && isIgnoredElement(cur)) return true;
      if (cur.parentElement) {
        cur = cur.parentElement;
      } else if (cur.parentNode && cur.parentNode !== cur) {
        cur = cur.parentNode;
      } else if (cur.host) {
        cur = cur.host;
      } else {
        let rootHost = null;
        try {
          rootHost = cur.getRootNode?.()?.host || null;
        } catch {}
        if (rootHost && rootHost !== cur) {
          cur = rootHost;
        } else {
          break;
        }
      }
    }
    return false;
  }

  function isSelectionInsideIgnoredTarget(sel) {
    if (!sel) return false;
    if (isIgnoredNode(sel.anchorNode) || isIgnoredNode(sel.focusNode)) return true;
    try {
      if (sel.rangeCount > 0 && typeof sel.getRangeAt === 'function') {
        const range = sel.getRangeAt(0);
        if (range && isIgnoredNode(range.commonAncestorContainer)) return true;
      }
    } catch {}
    const activeEl = document.activeElement;
    if (activeEl && isIgnoredElement(activeEl)) {
      const hasInputSel = typeof activeEl.selectionStart === 'number'
        && typeof activeEl.selectionEnd === 'number'
        && activeEl.selectionEnd > activeEl.selectionStart;
      const anchorContainsActive = Boolean(
        !sel.anchorNode
        || sel.anchorNode === activeEl
        || (typeof sel.anchorNode.contains === 'function' && sel.anchorNode.contains(activeEl))
      );
      if (hasInputSel || anchorContainsActive) return true;
    }
    return false;
  }

  function capQuoteText(text, maxLen = MAX_CHARS) {
    if (text.length <= maxLen) return text;
    const budget = maxLen - 1; // Reserve 1 char for '…'
    let slice = text.slice(0, budget);
    const lastSpace = slice.lastIndexOf(' ');
    if (lastSpace > Math.floor(budget * 0.6)) {
      slice = slice.slice(0, lastSpace);
    }
    return `${slice.trimEnd()}…`;
  }

  function emitSelection(text) {
    if (text === lastEmittedText) return;
    lastEmittedText = text;
    try {
      const res = chrome.runtime?.sendMessage?.({
        type: 'YOGI_PAGE_SELECTION_CHANGED',
        text,
        url: globalThis.location?.href || '',
        title: document.title || '',
      });
      res?.catch?.(() => {});
    } catch {}
  }

  function checkSelection() {
    debounceTimer = null;
    let sel = null;
    try {
      sel = window.getSelection?.() || null;
    } catch {
      sel = null;
    }
    if (!sel) return;
    if (isSelectionInsideIgnoredTarget(sel)) return;

    const raw = String(sel.toString?.() || '').replace(/\s+/g, ' ').trim();
    if (raw.length < MIN_CHARS) {
      if (lastEmittedText) {
        emitSelection('');
      }
      return;
    }

    const capped = capQuoteText(raw, MAX_CHARS);
    emitSelection(capped);
  }

  function scheduleCheck() {
    if (debounceTimer !== null) {
      clearTimeout(debounceTimer);
    }
    debounceTimer = setTimeout(checkSelection, DEBOUNCE_MS);
    debounceTimer?.unref?.();
  }

  document.addEventListener?.('mouseup', scheduleCheck, true);
  document.addEventListener?.('keyup', scheduleCheck, true);
  document.addEventListener?.('selectionchange', scheduleCheck);
})();
