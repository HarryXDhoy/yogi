// Yogi v2.3 Content Script Entrypoint — Shadow DOM mount, SoM overlay,
// Tab Favicon Character Badge, Multi-Yogi teammate cursor sync & message router.
(() => {
  if (globalThis.__yogiV2Mounted) return;
  globalThis.__yogiV2Mounted = true;

  const HOST_ID = 'yogi-v2-shadow-host';
  const HEX_RE = /^#[0-9a-f]{6}$/i;
  const VALID_SHAPES = new Set(['cursor', 'orb', 'clover', 'bean', 'squircle', 'dome']);
  const VALID_EYES = new Set(['classic', 'happy', 'wink', 'star', 'dot']);

  const existing = document.getElementById(HOST_ID);
  if (existing) existing.remove();

  const host = document.createElement('div');
  host.id = HOST_ID;
  host.setAttribute('data-theme', 'system');
  host.setAttribute('data-yogi-driving', 'false');
  host.setAttribute('data-yogi-panel-visible', 'false');
  host.style.cssText = 'all: initial; position: fixed; z-index: 2147483646; pointer-events: none;';
  (document.documentElement || document.body).appendChild(host);

  const shadow = host.attachShadow({ mode: 'open' });

  for (const sheet of ['ui/tokens.css', 'ui/motion.css', 'ui/components.css']) {
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = chrome.runtime.getURL(sheet);
    shadow.appendChild(link);
  }

  const { Observer, Overlay, SomOverlay, Executor, VoiceClient, CompanionPanel } = globalThis.YogiContent;

  let savedFaviconNodes = null;
  let savedOriginalFaviconHref = null;
  let faviconRenderSeq = 0;
  let teammateOverrideActive = false;
  let currentActiveColor = '#885cf5';
  let currentThemePref = 'system';

  // ==================== Tab Favicon Character Badge (32x32 Canvas) ====================

  function hexToRgb(hex) {
    const clean = typeof hex === 'string' && HEX_RE.test(hex) ? hex : '#885cf5';
    return {
      r: parseInt(clean.slice(1, 3), 16),
      g: parseInt(clean.slice(3, 5), 16),
      b: parseInt(clean.slice(5, 7), 16),
    };
  }

  function hexLuminance(hex) {
    const { r, g, b } = hexToRgb(hex);
    const toLin = (v) => {
      const s = v / 255;
      return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
    };
    return 0.2126 * toLin(r) + 0.7152 * toLin(g) + 0.0722 * toLin(b);
  }

  function mixHex(hex, targetHex, ratio) {
    const a = hexToRgb(hex);
    const b = hexToRgb(targetHex);
    const cl = (n) => Math.max(0, Math.min(255, Math.round(n)));
    const r = cl(a.r + (b.r - a.r) * ratio);
    const g = cl(a.g + (b.g - a.g) * ratio);
    const bl = cl(a.b + (b.b - a.b) * ratio);
    return `#${[r, g, bl].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
  }

  function normalizeFaviconTeammate(raw) {
    const src = raw && typeof raw === 'object' ? raw : {};
    const shape = src.shape === 'dot' ? 'orb' : (VALID_SHAPES.has(src.shape) ? src.shape : 'cursor');
    const color = typeof src.color === 'string' && HEX_RE.test(src.color) ? src.color.toLowerCase() : '#885cf5';
    const eyes = VALID_EYES.has(src.eyes) ? src.eyes : 'classic';
    const accessory = typeof src.accessory === 'string' ? src.accessory : 'none';
    return { color, shape, eyes, accessory };
  }

  function drawRoundedRectPath(ctx, x, y, w, h, r) {
    const rad = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + rad, y);
    ctx.lineTo(x + w - rad, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
    ctx.lineTo(x + w, y + h - rad);
    ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
    ctx.lineTo(x + rad, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
    ctx.lineTo(x, y + rad);
    ctx.quadraticCurveTo(x, y, x + rad, y);
    ctx.closePath();
  }

  function traceTeammateShape(ctx, shape) {
    ctx.beginPath();
    if (shape === 'orb') {
      ctx.arc(16, 16, 11.4, 0, Math.PI * 2);
      ctx.closePath();
      return;
    }
    if (shape === 'clover') {
      ctx.moveTo(16, 4.2);
      ctx.bezierCurveTo(19.8, 4.2, 21.8, 7.6, 20.6, 10.6);
      ctx.bezierCurveTo(23.8, 9.6, 27.8, 11.4, 27.8, 15.6);
      ctx.bezierCurveTo(27.8, 19.6, 24.6, 21.8, 21.4, 20.8);
      ctx.bezierCurveTo(22.6, 24.0, 20.4, 27.8, 16, 27.8);
      ctx.bezierCurveTo(11.6, 27.8, 9.4, 24.0, 10.6, 20.8);
      ctx.bezierCurveTo(7.4, 21.8, 4.2, 19.6, 4.2, 15.6);
      ctx.bezierCurveTo(4.2, 11.4, 8.2, 9.6, 11.4, 10.6);
      ctx.bezierCurveTo(10.2, 7.6, 12.2, 4.2, 16, 4.2);
      ctx.closePath();
      return;
    }
    if (shape === 'bean') {
      ctx.moveTo(16.2, 5.4);
      ctx.bezierCurveTo(22.8, 5.2, 27.4, 9.2, 27.4, 15.8);
      ctx.bezierCurveTo(27.4, 22.6, 22.8, 26.8, 16.0, 26.8);
      ctx.bezierCurveTo(11.6, 26.8, 9.2, 24.8, 7.0, 22.6);
      ctx.bezierCurveTo(4.8, 20.4, 4.2, 17.8, 4.8, 14.4);
      ctx.bezierCurveTo(5.5, 10.0, 9.6, 5.6, 16.2, 5.4);
      ctx.closePath();
      return;
    }
    if (shape === 'squircle') {
      drawRoundedRectPath(ctx, 4.4, 4.4, 23.2, 23.2, 8.6);
      return;
    }
    if (shape === 'dome') {
      ctx.moveTo(5.4, 18.6);
      ctx.bezierCurveTo(5.4, 10.4, 10.0, 5.4, 16, 5.4);
      ctx.bezierCurveTo(22.0, 5.4, 26.6, 10.4, 26.6, 18.6);
      ctx.bezierCurveTo(26.6, 23.4, 24.2, 26.2, 19.8, 26.4);
      ctx.lineTo(12.2, 26.4);
      ctx.bezierCurveTo(7.8, 26.2, 5.4, 23.4, 5.4, 18.6);
      ctx.closePath();
      return;
    }
    // Default: organic rounded Grok-Bot cursor silhouette
    ctx.moveTo(6.2, 5.0);
    ctx.bezierCurveTo(5.2, 4.6, 4.4, 5.4, 4.8, 6.4);
    ctx.lineTo(11.4, 26.2);
    ctx.bezierCurveTo(11.9, 27.5, 13.7, 27.6, 14.4, 26.4);
    ctx.lineTo(17.6, 19.8);
    ctx.bezierCurveTo(18.0, 19.0, 18.7, 18.4, 19.6, 18.0);
    ctx.lineTo(26.4, 14.9);
    ctx.bezierCurveTo(27.7, 14.3, 27.6, 12.4, 26.3, 11.9);
    ctx.closePath();
  }

  function getFaviconEyeAnchor(shape) {
    if (shape === 'cursor') return { cxL: 11.6, cxR: 15.8, cy: 13.0 };
    if (shape === 'dome') return { cxL: 12.5, cxR: 19.5, cy: 15.4 };
    if (shape === 'bean') return { cxL: 12.6, cxR: 19.4, cy: 15.8 };
    return { cxL: 12.6, cxR: 19.4, cy: 16.0 };
  }

  function drawTeammateEyes(ctx, shape, eyes, eyeFill) {
    const { cxL, cxR, cy } = getFaviconEyeAnchor(shape);
    ctx.fillStyle = eyeFill;
    ctx.strokeStyle = eyeFill;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    if (eyes === 'happy') {
      ctx.lineWidth = 2.1;
      for (const cx of [cxL, cxR]) {
        ctx.beginPath();
        ctx.moveTo(cx - 2.1, cy + 0.9);
        ctx.quadraticCurveTo(cx, cy - 2.4, cx + 2.1, cy + 0.9);
        ctx.stroke();
      }
      return;
    }
    if (eyes === 'wink') {
      drawRoundedRectPath(ctx, cxL - 1.2, cy - 2.4, 2.4, 4.8, 1.2);
      ctx.fill();
      ctx.lineWidth = 2.0;
      ctx.beginPath();
      ctx.moveTo(cxR - 2.1, cy + 0.4);
      ctx.quadraticCurveTo(cxR, cy - 1.9, cxR + 2.1, cy + 0.4);
      ctx.stroke();
      return;
    }
    if (eyes === 'star') {
      for (const cx of [cxL, cxR]) {
        ctx.beginPath();
        ctx.moveTo(cx, cy - 2.6);
        ctx.lineTo(cx + 0.8, cy - 0.8);
        ctx.lineTo(cx + 2.6, cy);
        ctx.lineTo(cx + 0.8, cy + 0.8);
        ctx.lineTo(cx, cy + 2.6);
        ctx.lineTo(cx - 0.8, cy + 0.8);
        ctx.lineTo(cx - 2.6, cy);
        ctx.lineTo(cx - 0.8, cy - 0.8);
        ctx.closePath();
        ctx.fill();
      }
      return;
    }
    if (eyes === 'dot') {
      for (const cx of [cxL, cxR]) {
        ctx.beginPath();
        ctx.arc(cx, cy, 1.7, 0, Math.PI * 2);
        ctx.fill();
      }
      return;
    }
    // Classic rounded vertical eyes
    drawRoundedRectPath(ctx, cxL - 1.25, cy - 2.5, 2.5, 5.0, 1.25);
    ctx.fill();
    drawRoundedRectPath(ctx, cxR - 1.25, cy - 2.5, 2.5, 5.0, 1.25);
    ctx.fill();
  }

  function renderFaviconDataUrl(teammate, bgImg = null) {
    const tm = normalizeFaviconTeammate(teammate);
    const canvas = document.createElement('canvas');
    canvas.width = 32;
    canvas.height = 32;
    const ctx = canvas.getContext?.('2d');
    if (!ctx) {
      // Fallback for non-canvas environments
      const fallbackSvg = globalThis.YogiPetRenderer?.buildCharacterSvg?.(tm, { size: 32, state: 'running' });
      if (fallbackSvg && typeof btoa === 'function') {
        return `data:image/svg+xml;base64,${btoa(unescape(encodeURIComponent(fallbackSvg)))}`;
      }
      return 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
    }

    ctx.clearRect(0, 0, 32, 32);

    // Draw original site favicon softly in the background if available
    if (bgImg) {
      try {
        ctx.save();
        ctx.globalAlpha = 0.42;
        ctx.drawImage(bgImg, 0, 0, 24, 24);
        ctx.restore();
      } catch {
        bgImg = null;
      }
    }

    // Draw Yogi teammate character prominently in the foreground
    ctx.save();
    if (bgImg) {
      ctx.translate(6, 6);
      ctx.scale(0.82, 0.82);
    }

    const topCol = mixHex(tm.color, '#ffffff', 0.18);
    const botCol = mixHex(tm.color, '#000000', 0.14);
    let fill = tm.color;
    if (typeof ctx.createLinearGradient === 'function') {
      const grad = ctx.createLinearGradient(4, 3, 28, 29);
      grad.addColorStop(0, topCol);
      grad.addColorStop(0.55, tm.color);
      grad.addColorStop(1, botCol);
      fill = grad;
    }

    ctx.shadowColor = 'rgba(0, 0, 0, 0.34)';
    ctx.shadowBlur = 2.2;
    ctx.shadowOffsetY = 1;
    traceTeammateShape(ctx, tm.shape);
    ctx.fillStyle = fill;
    ctx.fill();

    // Reset shadow for crisp eyes
    ctx.shadowColor = 'transparent';
    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;

    const eyeFill = hexLuminance(tm.color) >= 0.25 ? '#131211' : '#ffffff';
    drawTeammateEyes(ctx, tm.shape, tm.eyes, eyeFill);
    ctx.restore();

    try {
      const url = canvas.toDataURL('image/png');
      if (typeof url === 'string' && url.startsWith('data:')) return url;
    } catch {
      // Canvas tainted by cross-origin site favicon — retry cleanly without bgImg
      if (bgImg) {
        return renderFaviconDataUrl(tm, null);
      }
    }
    return 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
  }

  function findSiteIconLinks() {
    const links = [...(document.querySelectorAll?.('link') || [])];
    return links.filter((el) => {
      if (el.getAttribute?.('data-yogi-favicon') === 'true') return false;
      const rel = String(el.getAttribute?.('rel') || el.rel || '').toLowerCase();
      return rel.includes('icon');
    });
  }

  function findYogiFaviconLinks() {
    const links = [...(document.querySelectorAll?.('link') || [])];
    return links.filter((el) => el.getAttribute?.('data-yogi-favicon') === 'true');
  }

  function pickOriginalFaviconHref(links) {
    const preferred = links.find((l) => {
      const rel = String(l.getAttribute?.('rel') || l.rel || '').toLowerCase();
      return (rel === 'icon' || rel === 'shortcut icon') && Boolean(l.getAttribute?.('href') || l.href);
    }) || links.find((l) => Boolean(l.getAttribute?.('href') || l.href));

    const rawHref = preferred?.getAttribute?.('href') || preferred?.href || '';
    if (rawHref) {
      try {
        return new URL(rawHref, location.href).href;
      } catch {
        return rawHref;
      }
    }
    try {
      const u = new URL('/favicon.ico', location.href);
      if (u.protocol === 'http:' || u.protocol === 'https:') return u.href;
    } catch {}
    return null;
  }

  function detachNode(node) {
    if (!node) return;
    if (typeof node.remove === 'function') {
      node.remove();
    } else if (node.parentNode && typeof node.parentNode.removeChild === 'function') {
      node.parentNode.removeChild(node);
    } else if (node.parentNode && Array.isArray(node.parentNode.children)) {
      node.parentNode.children = node.parentNode.children.filter((c) => c !== node);
      if (Array.isArray(node.parentNode.childNodes)) {
        node.parentNode.childNodes = node.parentNode.childNodes.filter((c) => c !== node);
      }
      node.parentNode = null;
      node.parentElement = null;
      node.isConnected = false;
    }
  }

  function upsertYogiFaviconLink(dataUrl) {
    const container = document.head || document.documentElement || document.body;
    if (!container) return;
    const existingYogi = findYogiFaviconLinks();
    if (existingYogi.length > 0) {
      const first = existingYogi[0];
      first.setAttribute('href', dataUrl);
      first.href = dataUrl;
      for (let i = 1; i < existingYogi.length; i++) detachNode(existingYogi[i]);
      return;
    }
    const link = document.createElement('link');
    link.setAttribute('rel', 'icon');
    link.setAttribute('type', 'image/png');
    link.setAttribute('data-yogi-favicon', 'true');
    link.setAttribute('href', dataUrl);
    link.rel = 'icon';
    link.href = dataUrl;
    container.appendChild(link);
  }

  function setTabFavicon({ active = false, teammate = null } = {}) {
    const seq = ++faviconRenderSeq;

    if (!active) {
      for (const el of findYogiFaviconLinks()) {
        detachNode(el);
      }
      if (Array.isArray(savedFaviconNodes)) {
        const fallbackParent = document.head || document.documentElement || document.body;
        for (const entry of savedFaviconNodes) {
          const targetParent = (entry.parent && entry.parent.isConnected !== false) ? entry.parent : fallbackParent;
          if (!targetParent) continue;
          if (entry.nextSibling && entry.nextSibling.parentNode === targetParent && typeof targetParent.insertBefore === 'function') {
            targetParent.insertBefore(entry.node, entry.nextSibling);
          } else {
            targetParent.appendChild(entry.node);
          }
        }
        savedFaviconNodes = null;
        savedOriginalFaviconHref = null;
      }
      return { ok: true, active: false };
    }

    // Active === true: detach original site icon links once (idempotent if already swapped)
    if (savedFaviconNodes === null) {
      const origLinks = findSiteIconLinks();
      savedOriginalFaviconHref = pickOriginalFaviconHref(origLinks);
      savedFaviconNodes = origLinks.map((node) => ({
        node,
        parent: node.parentNode || document.head || document.documentElement,
        nextSibling: node.nextSibling || null,
      }));
      for (const entry of savedFaviconNodes) {
        detachNode(entry.node);
      }
    }

    const tm = normalizeFaviconTeammate(teammate);
    const immediateUrl = renderFaviconDataUrl(tm, null);
    upsertYogiFaviconLink(immediateUrl);

    // Best-effort async composite with site's original favicon in background (CORS-safe)
    if (savedOriginalFaviconHref && typeof Image === 'function') {
      try {
        const img = new Image();
        img.crossOrigin = 'anonymous';
        let settled = false;
        const timer = setTimeout(() => { settled = true; }, 800);
        img.onload = () => {
          clearTimeout(timer);
          if (settled || seq !== faviconRenderSeq || savedFaviconNodes === null) return;
          settled = true;
          try {
            const compositedUrl = renderFaviconDataUrl(tm, img);
            if (seq === faviconRenderSeq && savedFaviconNodes !== null) {
              upsertYogiFaviconLink(compositedUrl);
            }
          } catch {}
        };
        img.onerror = () => {
          clearTimeout(timer);
          settled = true;
        };
        img.src = savedOriginalFaviconHref;
      } catch {}
    }

    return { ok: true, active: true };
  }

  // ==================== Shadow DOM Component Mount ====================

  const overlayCallbacks = {
    onInterrupt: (reason) => {
      Overlay.setDriving(false);
      setTabFavicon({ active: false });
      if (teammateOverrideActive) {
        teammateOverrideActive = false;
        refreshCharacterFromStorage();
      }
      chrome.runtime.sendMessage({ type: 'YOGI_PAUSE_TASK', reason }).catch(() => {});
    },
    onStop: () => {
      Overlay.setDriving(false);
      Overlay.clearAnnotations();
      setTabFavicon({ active: false });
      if (teammateOverrideActive) {
        teammateOverrideActive = false;
        refreshCharacterFromStorage();
      }
      chrome.runtime.sendMessage({ type: 'YOGI_STOP_TASK' }).catch(() => {});
    },
  };

  function ensureOverlayMounted() {
    if (!host.isConnected) {
      (document.documentElement || document.body)?.appendChild(host);
    }
    if (!Overlay.isMounted?.()) {
      Overlay.mount(shadow, overlayCallbacks);
    }
  }

  SomOverlay?.mount(shadow);
  ensureOverlayMounted();
  CompanionPanel.mount(shadow);

  function syncHostAccentTheme(colorOverride = null) {
    if (typeof colorOverride === 'string' && HEX_RE.test(colorOverride)) {
      currentActiveColor = colorOverride.toLowerCase();
    }
    const darkMode = globalThis.YogiThemeSync?.resolveThemeIsDark?.(currentThemePref) ?? false;
    globalThis.YogiThemeSync?.applyAccentTheme?.(host, currentActiveColor, { darkMode });
  }

  function applyTheme(theme) {
    currentThemePref = theme || 'system';
    host.setAttribute('data-theme', currentThemePref);
    syncHostAccentTheme();
  }

  async function refreshCharacterFromStorage() {
    try {
      const [sync, petState, planFlags] = await Promise.all([
        Promise.resolve().then(() => chrome.storage?.sync?.get?.(['yogiCharacter', 'subtitlesEnabled', 'theme', 'annotationAutoFadeMs'])).catch(() => ({})),
        Promise.resolve().then(() => chrome.runtime?.sendMessage?.({ type: 'YOGI_GET_ACTIVE_CUSTOM_PET' })).catch(() => null),
        Promise.resolve().then(() => chrome.runtime?.sendMessage?.({ type: 'YOGI_GET_PLAN_FLAGS' })).catch(() => null),
      ]);
      let local = {};
      if (!petState?.ok) {
        local = await Promise.resolve()
          .then(() => chrome.storage?.local?.get?.(['yogiActiveCustomPet', 'yogiPlanIsPaid']))
          .catch(() => ({})) || {};
      }
      if (sync?.theme) applyTheme(sync.theme);
      if (sync?.annotationAutoFadeMs !== undefined) {
        Overlay.setAnnotationAutoFadeMs?.(sync.annotationAutoFadeMs);
      }
      const customPet = petState?.ok ? (petState.customPet || null) : (local?.yogiActiveCustomPet || null);
      const character = sync?.yogiCharacter || (petState?.ok ? petState.character : null) || null;
      const isProOrMax = (planFlags?.ok && planFlags.isProOrMax !== undefined)
        ? Boolean(planFlags.isProOrMax)
        : (petState?.ok && petState.isProOrMax !== undefined
          ? Boolean(petState.isProOrMax)
          : Boolean(local?.yogiPlanIsPaid || (customPet?.dataUrl && character?.useCustomPet)));
      Overlay.setSubtitlesEnabled(sync?.subtitlesEnabled !== false);
      CompanionPanel.applyPrefs({ isProOrMax });
      if (!teammateOverrideActive) {
        const normalized = globalThis.YogiPetRenderer?.normalizeCharacter?.(character || {}, { isProOrMax });
        syncHostAccentTheme(normalized?.color || '#885cf5');
        Overlay.setCharacter({
          character,
          customPet,
          isProOrMax,
        });
      }
    } catch {}
  }

  try {
    const mq = globalThis.matchMedia?.('(prefers-color-scheme: dark)');
    mq?.addEventListener?.('change', () => {
      if (currentThemePref === 'system') syncHostAccentTheme();
    });
  } catch {}

  refreshCharacterFromStorage();

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (!msg || typeof msg.type !== 'string') return false;

    if (msg.type === 'YOGI_PING') {
      sendResponse({ mounted: true });
      return false;
    }

    if (msg.type === 'YOGI_GET_PAGE_CONTEXT') {
      try {
        sendResponse(Observer.getQuickContext());
      } catch (err) {
        sendResponse({
          url: location.href,
          title: document.title || '',
          h1: '',
          hasCanvas: false,
          hasVideo: false,
          hasSearchInput: false,
          hasTable: false,
          hasPricePattern: false,
          hasFormInputs: false,
          topActions: [],
          error: err?.message,
        });
      }
      return false;
    }

    if (msg.type === 'YOGI_SET_TAB_FAVICON') {
      try {
        sendResponse(setTabFavicon({ active: Boolean(msg.active), teammate: msg.teammate || null }));
      } catch (err) {
        sendResponse({ ok: false, error: err?.message || 'favicon_failed' });
      }
      return false;
    }

    if (msg.type === 'YOGI_SYNC_PREFS') {
      const p = msg.prefs || msg;
      if (p.theme) applyTheme(p.theme);
      if (p.locale) {
        Overlay.updateLocale(p.locale);
        CompanionPanel.sync?.({ prefs: { locale: p.locale } });
      }
      if (p.subtitlesEnabled !== undefined) {
        Overlay.setSubtitlesEnabled(p.subtitlesEnabled);
      }
      if (p.annotationAutoFadeMs !== undefined) {
        Overlay.setAnnotationAutoFadeMs?.(p.annotationAutoFadeMs);
      }
      if (p.character !== undefined && !teammateOverrideActive) {
        const paid = Boolean(p.isProOrMax);
        const normalized = globalThis.YogiPetRenderer?.normalizeCharacter?.(p.character || {}, { isProOrMax: paid });
        syncHostAccentTheme(normalized?.color || '#885cf5');
        Overlay.setCharacter({
          character: p.character || null,
          customPet: p.customPet || null,
          isProOrMax: paid,
        });
      }
      sendResponse({ ok: true });
      return false;
    }

    if (msg.type === 'YOGI_SYNC_UI') {
      if (msg.prefs?.theme) applyTheme(msg.prefs.theme);
      if (msg.prefs?.locale) Overlay.updateLocale(msg.prefs.locale);
      if (msg.prefs?.subtitlesEnabled !== undefined) {
        Overlay.setSubtitlesEnabled(msg.prefs.subtitlesEnabled);
      }
      if (msg.prefs?.annotationAutoFadeMs !== undefined) {
        Overlay.setAnnotationAutoFadeMs?.(msg.prefs.annotationAutoFadeMs);
      }
      if (msg.taskState?.status === 'running' && msg.taskState?.teammate) {
        teammateOverrideActive = true;
        const tm = msg.taskState.teammate;
        syncHostAccentTheme(tm.color || '#885cf5');
        const charForSlot = (tm.slot === 0 && tm.useCustomPet === undefined && msg.prefs?.character?.useCustomPet)
          ? { ...tm, useCustomPet: true }
          : tm;
        Overlay.setCharacter({
          character: charForSlot,
          customPet: tm.slot === 0 ? (msg.prefs?.customPet || null) : null,
          isProOrMax: true,
          status: 'running',
        });
      } else if (
        msg.prefs?.character !== undefined ||
        msg.prefs?.customPet !== undefined ||
        teammateOverrideActive
      ) {
        teammateOverrideActive = false;
        if (msg.prefs?.character !== undefined || msg.prefs?.customPet !== undefined) {
          const normalized = globalThis.YogiPetRenderer?.normalizeCharacter?.(msg.prefs.character || {}, {
            isProOrMax: Boolean(msg.prefs.isProOrMax),
          });
          syncHostAccentTheme(normalized?.color || '#885cf5');
          Overlay.setCharacter({
            character: msg.prefs.character || null,
            customPet: msg.prefs.customPet || null,
            isProOrMax: Boolean(msg.prefs.isProOrMax),
            status: msg.taskState?.status || 'idle',
          });
        } else {
          refreshCharacterFromStorage();
        }
      }
      Overlay.setDriving(msg.taskState?.status === 'running', msg.taskState?.liveStatus || '');
      if (msg.hidePanel) {
        CompanionPanel.setHidden(true);
      } else {
        CompanionPanel.sync({
          prefs: msg.prefs,
          taskState: msg.taskState,
          expand: msg.expand,
          startVoice: msg.startVoice,
        });
      }
      sendResponse({ ok: true });
      return false;
    }

    if (msg.type === 'YOGI_OBSERVE_PAGE') {
      try {
        sendResponse(Observer.observe());
      } catch (err) {
        sendResponse({
          url: location.href,
          title: document.title,
          elements: [],
          ariaTree: '',
          focusedRef: null,
          viewportElementCount: 0,
          pageText: '',
          error: err?.message,
        });
      }
      return false;
    }

    if (msg.type === 'YOGI_CHECK_SECRET_EXPOSED') {
      try {
        const exposed = typeof Observer.hasExposedSecretField === 'function'
          ? Boolean(Observer.hasExposedSecretField(msg.secrets || []))
          : false;
        sendResponse({ ok: true, exposed });
      } catch {
        sendResponse({ ok: true, exposed: false });
      }
      return false;
    }

    if (msg.type === 'YOGI_SOM_SHOW') {
      const items = Observer.getSomItems();
      const count = SomOverlay ? SomOverlay.show(items) : 0;
      requestAnimationFrame(() => sendResponse({ ok: true, count }));
      return true;
    }

    if (msg.type === 'YOGI_SOM_HIDE') {
      SomOverlay?.hide();
      sendResponse({ ok: true });
      return false;
    }

    if (msg.type === 'YOGI_MOVE_CURSOR') {
      if (Number.isFinite(msg.x) && Number.isFinite(msg.y)) {
        Overlay.moveCursor(msg.x, msg.y, msg.label || '');
        if (msg.pulse) Overlay.pulseClick();
      }
      sendResponse({ ok: true });
      return false;
    }

    if (msg.type === 'YOGI_CLEAR_ANNOTATIONS') {
      Overlay.clearAnnotations();
      sendResponse({ ok: true });
      return false;
    }

    if (msg.type === 'YOGI_EXECUTE_ACTION') {
      Executor.execute(msg.action)
        .then((res) => sendResponse(res))
        .catch((err) => sendResponse({ outcome: 'error', detail: err?.message || 'exec_failed' }));
      return true;
    }

    if (msg.type === 'YOGI_FILL_VAULT') {
      try {
        window.__yogiVaultAutofilledAt = Date.now();
      } catch {}
      Promise.resolve(
        Executor.fillVaultCredential
          ? Executor.fillVaultCredential(msg)
          : Executor.execute({ tool: 'fill_vault_credential', args: msg })
      )
        .then((res) => sendResponse({ ok: res?.outcome !== 'error', ...(res || {}) }))
        .catch((err) => sendResponse({ ok: false, outcome: 'error', detail: err?.code || 'vault_fill_failed' }));
      return true;
    }

    if (msg.type === 'YOGI_VERIFY_FIELD') {
      Promise.resolve(Executor?.verifyField?.(msg))
        .then((res) => sendResponse(res || { verified: false, value: '' }))
        .catch(() => sendResponse({ verified: false, value: '' }));
      return true;
    }

    if (msg.type === 'YOGI_TASK_CONFETTI') {
      // Confetti renders exclusively inside Side Panel chat (#spTimeline), never on host webpages.
      sendResponse({ ok: true, skipped: 'chat_only' });
      return false;
    }

    if (msg.type === 'YOGI_SIDEPANEL_STATE') {
      if (msg.open) {
        CompanionPanel.handleSidePanelOpened?.();
      }
      sendResponse({ ok: true });
      return false;
    }

    if (msg.type === 'YOGI_CUSTOM_PET_UPDATED') {
      const rawPet = msg.customPet ?? null;
      const nextChar = msg.character !== undefined ? msg.character : undefined;
      const nextPaid = msg.isProOrMax !== undefined ? Boolean(msg.isProOrMax) : undefined;
      const applyHydrated = (hydratedPet, hydratedChar, hydratedPaid) => {
        const resolvedChar = hydratedChar !== undefined ? hydratedChar : nextChar;
        const resolvedPaid = hydratedPaid !== undefined
          ? hydratedPaid
          : Boolean(nextPaid || (hydratedPet?.dataUrl && resolvedChar?.useCustomPet));
        if (!teammateOverrideActive && (resolvedChar !== undefined || hydratedPet !== undefined)) {
          const normalized = globalThis.YogiPetRenderer?.normalizeCharacter?.(resolvedChar || {}, { isProOrMax: resolvedPaid });
          syncHostAccentTheme(normalized?.color || '#885cf5');
          Overlay.setCharacter({
            character: resolvedChar || null,
            customPet: hydratedPet || null,
            isProOrMax: resolvedPaid,
          });
        }
        CompanionPanel.sync?.({
          prefs: {
            ...(resolvedChar !== undefined ? { character: resolvedChar } : {}),
            ...(hydratedPaid !== undefined || nextPaid !== undefined ? { isProOrMax: resolvedPaid } : {}),
            customPet: hydratedPet || null,
          },
        });
      };

      if (rawPet && !rawPet.dataUrl) {
        Promise.resolve()
          .then(() => chrome.runtime?.sendMessage?.({ type: 'YOGI_GET_ACTIVE_CUSTOM_PET' }))
          .then((res) => {
            if (res?.ok) {
              applyHydrated(res.customPet || rawPet, res.character ?? nextChar, res.isProOrMax ?? nextPaid);
            } else {
              applyHydrated(rawPet, nextChar, nextPaid);
            }
            sendResponse({ ok: true });
          })
          .catch(() => {
            applyHydrated(rawPet, nextChar, nextPaid);
            sendResponse({ ok: true });
          });
        return true;
      }
      applyHydrated(rawPet, nextChar, nextPaid);
      if (nextChar === undefined && !teammateOverrideActive) {
        refreshCharacterFromStorage();
      }
      sendResponse({ ok: true });
      return false;
    }

    if (msg.type === 'YOGI_VOICE_EVENT') {
      VoiceClient.handleBackgroundEvent(msg);
      if (msg.state === 'ended' || msg.state === 'error' || msg.surface === 'bottom_bar') {
        Overlay.hideVoiceSubtitle?.();
      } else {
        const transcript = (typeof msg.transcript === 'string' && msg.transcript.trim())
          ? msg.transcript.trim()
          : (typeof msg.assistantTranscriptDone === 'string' && msg.assistantTranscriptDone.trim()
              ? msg.assistantTranscriptDone.trim()
              : '');
        if (transcript) {
          ensureOverlayMounted();
          Overlay.showVoiceSubtitle?.(transcript, {
            speaking: msg.state === 'speaking',
            done: Boolean(msg.assistantTranscriptDone),
          });
        }
      }
      sendResponse({ ok: true });
      return false;
    }

    return false;
  });

  chrome.storage?.onChanged?.addListener((changes, area) => {
    if (area === 'sync') {
      if (changes.theme?.newValue) applyTheme(changes.theme.newValue);
      if (changes.locale?.newValue) {
        Overlay.updateLocale(changes.locale.newValue);
        CompanionPanel.sync({ prefs: { locale: changes.locale.newValue } });
      }
      if (changes.annotationAutoFadeMs) {
        Overlay.setAnnotationAutoFadeMs?.(changes.annotationAutoFadeMs.newValue);
      }
      if (changes.yogiCharacter || changes.subtitlesEnabled) {
        refreshCharacterFromStorage();
      }
    } else if (area === 'local' && (changes.yogiActiveCustomPet || changes.yogiPlanIsPaid)) {
      refreshCharacterFromStorage();
    }
  });
})();
