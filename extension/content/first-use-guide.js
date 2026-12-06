// Live E2E Interactive First-Use Coach Guide Overlay (Shadow DOM) for Yogi v2.5.
(() => {
  const isTopFrame = (() => {
    try {
      return window.top === window || window.top?.document === window.document;
    } catch {
      return false;
    }
  })();
  if (!isTopFrame) return;

  if (globalThis.__yogiFirstUseGuideMounted) {
    globalThis.__yogiFirstUseGuideRefresh?.();
    return;
  }
  globalThis.__yogiFirstUseGuideMounted = true;

  const HOST_ID = 'yogi-first-use-guide-host';
  const COPY = {
    ko: {
      guideStep1Title: '1/3 · 먼저 요기를 열어보세요!',
      guideStep1Body: '오른쪽 아래 요기 또는 도구 모음 아이콘(Alt+Shift+Y)을 눌러 사이드 패널을 열어보세요.',
      guideStep3Title: '3/3 · 요기가 직접 움직이고 있어요!',
      guideStep3Body: '언제든 Esc 키나 중지 버튼으로 바로 멈출 수 있어요.',
      guideStep4Title: '첫 요기 작업을 완료했어요!',
      guideStep4Body: '이제 어떤 웹페이지에서든 자유롭게 요기에게 맡겨 보세요.',
      guideSkipBtn: '건너뛰기',
    },
    en: {
      guideStep1Title: '1/3 · Open Yogi first!',
      guideStep1Body: 'Click the corner Yogi or toolbar icon (Alt+Shift+Y) to open the Side Panel.',
      guideStep3Title: '3/3 · Yogi is on it!',
      guideStep3Body: 'Press Esc or Stop anytime to pause.',
      guideStep4Title: 'First Yogi task complete!',
      guideStep4Body: 'Try asking Yogi on any webpage whenever you need a hand.',
      guideSkipBtn: 'Skip guide',
    },
  };

  let host = null;
  let shadow = null;
  let rootWrap = null;
  let guide = null;
  let locale = null;
  let theme = 'system';
  let character = null;
  let step4Closed = false;
  let step4Timer = null;

  function resolveLocale() {
    if (locale === 'en' || locale === 'ko') return locale;
    const lang = globalThis.chrome?.i18n?.getUILanguage?.() || globalThis.navigator?.language || 'en';
    return /^ko\b/i.test(lang) ? 'ko' : 'en';
  }

  function msgText(key) {
    const loc = resolveLocale();
    const translated = globalThis.YogiI18n?.t?.(loc, key);
    if (translated && translated !== key) return translated;
    return COPY[loc]?.[key] || COPY.ko[key] || key;
  }

  function clearStep4Timer() {
    if (step4Timer) {
      clearTimeout(step4Timer);
      step4Timer = null;
    }
  }

  function removeHost() {
    clearStep4Timer();
    if (host && host.parentNode) {
      host.remove();
    }
    host = null;
    shadow = null;
    rootWrap = null;
  }

  function syncTheme() {
    if (!host) return;
    host.setAttribute('data-theme', theme || 'system');
    const darkMode = globalThis.YogiThemeSync?.resolveThemeIsDark?.(theme || 'system') ?? false;
    globalThis.YogiThemeSync?.applyAccentTheme?.(host, character?.color || '#885cf5', { darkMode });
  }

  function ensureHost() {
    if (host && host.isConnected) {
      syncTheme();
      return;
    }
    const existing = document.getElementById(HOST_ID);
    if (existing) existing.remove();

    const target = document.documentElement || document.body;
    if (!target) return;

    host = document.createElement('div');
    host.id = HOST_ID;
    host.style.cssText = 'all: initial; position: fixed; inset: 0; z-index: 2147483645; pointer-events: none;';
    target.appendChild(host);

    shadow = host.attachShadow({ mode: 'open' });
    const style = document.createElement('style');
    style.textContent = `
      :host {
        --gb-accent-yogi: #885cf5;
        --gb-accent-yogi-soft: rgba(136, 92, 245, 0.14);
        --gb-accent-yogi-border: rgba(136, 92, 245, 0.36);
        --gb-accent-yogi-glow: rgba(136, 92, 245, 0.28);
        --gb-accent-on-yogi: #ffffff;
        --yg-bg: rgba(19, 18, 17, 0.94);
        --yg-fg: #f5f4f0;
        --yg-muted: rgba(245, 244, 240, 0.78);
        --yg-border: rgba(255, 255, 255, 0.14);
        font-family: -apple-system, BlinkMacSystemFont, 'Apple SD Gothic Neo', 'Pretendard Variable', 'Pretendard', 'Noto Sans KR', 'Segoe UI', sans-serif;
        -webkit-font-smoothing: antialiased;
      }
      @keyframes yg-fade-in {
        from { opacity: 0; transform: translateY(8px) scale(0.97); }
        to { opacity: 1; transform: translateY(0) scale(1); }
      }
      @keyframes yg-ring-pulse {
        0%, 100% { transform: scale(1); box-shadow: 0 0 0 0 var(--gb-accent-yogi-glow); }
        50% { transform: scale(1.06); box-shadow: 0 0 0 8px transparent; }
      }
      .yg-layer {
        position: fixed;
        inset: 0;
        pointer-events: none;
      }
      .yg-spotlight-ring {
        position: fixed;
        right: 12px;
        bottom: 14px;
        width: 58px;
        height: 58px;
        border-radius: 50%;
        border: 2.5px solid var(--gb-accent-yogi);
        background: var(--gb-accent-yogi-soft);
        pointer-events: none;
        animation: yg-ring-pulse 1.8s ease-in-out infinite;
      }
      .yg-card {
        position: fixed;
        pointer-events: auto;
        width: min(312px, calc(100vw - 32px));
        padding: 14px 15px 12px;
        border-radius: 16px;
        background: var(--yg-bg);
        color: var(--yg-fg);
        border: 1px solid var(--gb-accent-yogi-border);
        box-shadow: 0 18px 42px rgba(0, 0, 0, 0.42), 0 0 24px var(--gb-accent-yogi-glow);
        backdrop-filter: blur(18px) saturate(160%);
        -webkit-backdrop-filter: blur(18px) saturate(160%);
        animation: yg-fade-in 240ms cubic-bezier(0.22, 1, 0.36, 1) both;
        word-break: keep-all;
      }
      .yg-card[data-guide-step="1"] {
        right: 20px;
        bottom: 84px;
      }
      .yg-card[data-guide-step="3"] {
        right: 20px;
        bottom: 20px;
        width: min(286px, calc(100vw - 32px));
        padding: 11px 13px;
      }
      .yg-card[data-guide-step="4"] {
        top: 20px;
        right: 20px;
      }
      .yg-head {
        display: flex;
        align-items: center;
        gap: 8px;
        margin-bottom: 6px;
      }
      .yg-dot {
        width: 8px;
        height: 8px;
        border-radius: 50%;
        background: var(--gb-accent-yogi);
        flex: none;
      }
      .yg-title {
        font-size: 13.5px;
        font-weight: 650;
        letter-spacing: -0.01em;
        line-height: 1.35;
        color: var(--yg-fg);
      }
      .yg-body {
        margin: 0;
        font-size: 12.5px;
        line-height: 1.48;
        color: var(--yg-muted);
      }
      .yg-actions {
        display: flex;
        align-items: center;
        justify-content: flex-end;
        margin-top: 10px;
      }
      .yg-skip {
        border: 0.5px solid var(--yg-border);
        background: rgba(255, 255, 255, 0.08);
        color: var(--yg-fg);
        border-radius: 9999px;
        padding: 4px 11px;
        font-family: inherit;
        font-size: 11.5px;
        font-weight: 550;
        cursor: pointer;
        transition: background 150ms ease, border-color 150ms ease;
      }
      .yg-skip:hover {
        background: var(--gb-accent-yogi);
        color: var(--gb-accent-on-yogi);
        border-color: var(--gb-accent-yogi);
      }
      .yg-skip:focus-visible {
        outline: 2px solid var(--gb-accent-yogi);
        outline-offset: 2px;
      }
      @media (prefers-reduced-motion: reduce) {
        .yg-spotlight-ring,
        .yg-card {
          animation: none !important;
        }
      }
    `;

    rootWrap = document.createElement('div');
    rootWrap.className = 'yg-layer';
    shadow.append(style, rootWrap);
    syncTheme();
  }

  function dismissGuide() {
    clearStep4Timer();
    step4Closed = true;
    guide = { ...(guide || {}), active: false, dismissed: true };
    removeHost();
    Promise.resolve()
      .then(() => chrome.runtime?.sendMessage?.({ type: 'YOGI_FIRST_USE_GUIDE_UPDATE', dismissed: true }))
      .catch(() => {});
  }

  function render() {
    if (!guide || guide.dismissed) {
      removeHost();
      return;
    }

    const step = Number(guide.step);
    const showStep1 = Boolean(guide.active && step === 1);
    const showStep3 = Boolean(guide.active && step === 3);
    const recentStep4 = !guide.completedAt || (Date.now() - Number(guide.completedAt)) < 30000;
    const showStep4 = Boolean(!step4Closed && step === 4 && recentStep4);

    // Step 2 is rendered inside the Side Panel; hide on-page coach card cleanly.
    if (!showStep1 && !showStep3 && !showStep4) {
      removeHost();
      return;
    }

    ensureHost();
    if (!rootWrap) return;

    rootWrap.innerHTML = '';
    clearStep4Timer();

    if (showStep1) {
      const ring = document.createElement('div');
      ring.className = 'yg-spotlight-ring';
      ring.setAttribute('aria-hidden', 'true');
      rootWrap.appendChild(ring);
    }

    const activeStep = showStep1 ? 1 : (showStep3 ? 3 : 4);
    const titleKey = activeStep === 1 ? 'guideStep1Title' : (activeStep === 3 ? 'guideStep3Title' : 'guideStep4Title');
    const bodyKey = activeStep === 1 ? 'guideStep1Body' : (activeStep === 3 ? 'guideStep3Body' : 'guideStep4Body');

    const card = document.createElement('div');
    card.className = 'yg-card';
    card.setAttribute('role', 'status');
    card.setAttribute('aria-live', 'polite');
    card.dataset.guideStep = String(activeStep);
    card.innerHTML = `
      <div class="yg-head">
        <span class="yg-dot" aria-hidden="true"></span>
        <div class="yg-title"></div>
      </div>
      <p class="yg-body"></p>
      <div class="yg-actions">
        <button type="button" class="yg-skip" data-guide-skip="true"></button>
      </div>
    `;
    card.querySelector('.yg-title').textContent = msgText(titleKey);
    card.querySelector('.yg-body').textContent = msgText(bodyKey);
    const skipBtn = card.querySelector('[data-guide-skip="true"]');
    skipBtn.textContent = msgText('guideSkipBtn');
    skipBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      dismissGuide();
    });

    rootWrap.appendChild(card);

    if (showStep4) {
      step4Timer = setTimeout(() => {
        dismissGuide();
      }, 7500);
      step4Timer?.unref?.();
    }
  }

  function refreshFromStorage() {
    Promise.all([
      Promise.resolve().then(() => chrome.storage?.local?.get?.(['yogiFirstUseGuide'])).catch(() => ({})),
      Promise.resolve().then(() => chrome.storage?.sync?.get?.(['locale', 'theme', 'yogiCharacter'])).catch(() => ({})),
    ]).then(([localData, syncData]) => {
      if (syncData?.locale) locale = syncData.locale;
      if (syncData?.theme) theme = syncData.theme;
      if (syncData?.yogiCharacter !== undefined) character = syncData.yogiCharacter || null;
      if (localData?.yogiFirstUseGuide !== undefined) guide = localData.yogiFirstUseGuide || null;
      render();
    }).catch(() => {});
  }

  globalThis.__yogiFirstUseGuideRefresh = refreshFromStorage;

  chrome.runtime?.onMessage?.addListener?.((msg) => {
    if (!msg || typeof msg.type !== 'string') return;
    if (msg.type === 'YOGI_FIRST_USE_GUIDE_SYNC') {
      if (msg.locale) locale = msg.locale;
      if (msg.character !== undefined) character = msg.character || null;
      if (msg.guide !== undefined) {
        guide = msg.guide || null;
        if (guide?.step === 4 && !guide.dismissed) step4Closed = false;
      }
      render();
    } else if (msg.type === 'YOGI_SIDEPANEL_STATE' && msg.open === true) {
      if (guide?.active && Number(guide.step) === 1) {
        guide = { ...guide, step: 2 };
        render();
      }
    }
  });

  chrome.storage?.onChanged?.addListener?.((changes, area) => {
    if (area === 'local' && changes.yogiFirstUseGuide) {
      guide = changes.yogiFirstUseGuide.newValue || null;
      if (guide?.step === 4 && !guide.dismissed) step4Closed = false;
      render();
    } else if (area === 'sync') {
      if (changes.locale) locale = changes.locale.newValue || null;
      if (changes.theme) theme = changes.theme.newValue || 'system';
      if (changes.yogiCharacter) character = changes.yogiCharacter.newValue || null;
      syncTheme();
      render();
    }
  });

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', refreshFromStorage, { once: true });
  } else {
    refreshFromStorage();
  }
})();
