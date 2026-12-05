// Always-On Frosted Monochrome Corner Yogi Launcher (Shadow DOM isolated).
// Registered dynamically via chrome.scripting.registerContentScripts on http(s):// pages
// when site access is granted and cornerLauncherEnabled !== false.
(() => {
  if (window.top !== window) return;
  if (globalThis.__yogiCornerLauncherMounted) return;
  globalThis.__yogiCornerLauncherMounted = true;

  const HOST_ID = 'yogi-corner-launcher-host';
  const COMP_HOST_ID = 'yogi-v2-shadow-host';

  function mountLauncher() {
    if (document.getElementById(HOST_ID)) return;
    if (!document.documentElement) return;

    const host = document.createElement('div');
    host.id = HOST_ID;
    host.setAttribute('data-theme', 'system');
    host.style.cssText = 'all: initial; position: fixed; right: 20px; bottom: 20px; z-index: 2147483640; pointer-events: none;';
    document.documentElement.appendChild(host);

    const shadow = host.attachShadow({ mode: 'open' });
    const style = document.createElement('style');
    style.textContent = `
      :host {
        --yl-bg: rgba(251, 251, 251, 0.92);
        --yl-ink: #0a0a0a;
        --yl-muted: #7e7a74;
        --yl-border: rgba(0, 0, 0, 0.10);
        --yl-shadow: 0 10px 28px rgba(0, 0, 0, 0.14), 0 0 0 0.5px rgba(0, 0, 0, 0.08);
        --yl-yogi-soft: rgba(136, 92, 245, 0.14);
        --yl-hover: rgba(0, 0, 0, 0.06);
        font-family: 'Pretendard Variable', 'Pretendard', -apple-system, BlinkMacSystemFont, 'SF Pro Text', sans-serif;
      }
      @media (prefers-color-scheme: dark) {
        :host([data-theme="system"]) {
          --yl-bg: rgba(24, 24, 24, 0.90);
          --yl-ink: #f2f2f2;
          --yl-muted: #9c9891;
          --yl-border: rgba(255, 255, 255, 0.12);
          --yl-shadow: 0 12px 32px rgba(0, 0, 0, 0.50), 0 0 0 0.5px rgba(255, 255, 255, 0.12);
          --yl-yogi-soft: rgba(169, 139, 255, 0.18);
          --yl-hover: rgba(255, 255, 255, 0.09);
        }
      }
      :host([data-theme="dark"]) {
        --yl-bg: rgba(24, 24, 24, 0.90);
        --yl-ink: #f2f2f2;
        --yl-muted: #9c9891;
        --yl-border: rgba(255, 255, 255, 0.12);
        --yl-shadow: 0 12px 32px rgba(0, 0, 0, 0.50), 0 0 0 0.5px rgba(255, 255, 255, 0.12);
        --yl-yogi-soft: rgba(169, 139, 255, 0.18);
        --yl-hover: rgba(255, 255, 255, 0.09);
      }
      .pill {
        pointer-events: auto;
        display: inline-flex;
        align-items: center;
        gap: 7px;
        height: 40px;
        padding: 0 11px 0 6px;
        border-radius: 9999px;
        border: 0.5px solid var(--yl-border);
        background: var(--yl-bg);
        color: var(--yl-ink);
        backdrop-filter: blur(22px) saturate(165%);
        -webkit-backdrop-filter: blur(22px) saturate(165%);
        box-shadow: var(--yl-shadow);
        cursor: pointer;
        user-select: none;
        touch-action: none;
        transition: transform 180ms cubic-bezier(0.22, 1, 0.36, 1), opacity 180ms ease, padding 180ms ease;
      }
      .pill:hover {
        transform: translateY(-2px);
      }
      .pill:active {
        transform: scale(0.97);
      }
      .pill[data-hidden="true"] {
        opacity: 0;
        pointer-events: none;
        transform: translateY(8px) scale(0.94);
      }
      .avatar {
        width: 28px;
        height: 28px;
        border-radius: 50%;
        background: var(--yl-yogi-soft);
        display: grid;
        place-items: center;
        flex: none;
      }
      .label {
        font-size: 12.5px;
        font-weight: 600;
        letter-spacing: -0.015em;
        white-space: nowrap;
      }
      .hide-btn {
        width: 18px;
        height: 18px;
        border-radius: 50%;
        border: 0;
        background: transparent;
        color: var(--yl-muted);
        display: grid;
        place-items: center;
        padding: 0;
        margin-left: 1px;
        cursor: pointer;
        opacity: 0;
        transition: opacity 150ms ease, background 150ms ease, color 150ms ease;
      }
      .pill:hover .hide-btn,
      .hide-btn:focus-visible {
        opacity: 1;
      }
      .hide-btn:hover {
        background: var(--yl-hover);
        color: var(--yl-ink);
      }
    `;

    const pill = document.createElement('div');
    pill.className = 'pill';
    pill.setAttribute('role', 'button');
    pill.setAttribute('tabindex', '0');
    pill.setAttribute('aria-label', 'Open Yogi');
    pill.innerHTML = `
      <span class="avatar" aria-hidden="true">
        <svg width="17" height="17" viewBox="0 0 32 32" fill="none">
          <path d="M5 4L27 13L17 17L13 27L5 4Z" fill="#885CF5" stroke="#241748" stroke-width="2.1" stroke-linejoin="round"/>
          <rect x="10.5" y="10.5" width="2.1" height="4" rx="1" fill="#18122B"/>
          <rect x="14.3" y="10.5" width="2.1" height="4" rx="1" fill="#18122B"/>
        </svg>
      </span>
      <span class="label">요기</span>
      <button type="button" class="hide-btn" title="이 사이트에서 숨기기" aria-label="Hide">
        <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><path d="M18 6 6 18M6 6l12 12"/></svg>
      </button>
    `;

    shadow.append(style, pill);

    const labelEl = pill.querySelector('.label');
    const hideBtn = pill.querySelector('.hide-btn');
    let dismissedForSite = false;
    let enabled = true;
    let dragStartY = null;
    let dragStartBottom = 20;
    let didDrag = false;

    function syncVisibility() {
      const hasFullCompanion = Boolean(document.getElementById(COMP_HOST_ID));
      pill.dataset.hidden = String(!enabled || dismissedForSite || hasFullCompanion);
    }

    function applyPrefs(prefs = {}) {
      if (prefs.theme) host.setAttribute('data-theme', prefs.theme);
      const isEn = prefs.locale === 'en';
      labelEl.textContent = isEn ? 'Yogi' : '요기';
      hideBtn.title = isEn ? 'Hide on this site for now' : '이 사이트에서 잠시 숨기기';
      enabled = prefs.cornerLauncherEnabled !== false;
      syncVisibility();
    }

    // Smooth vertical dragging
    pill.addEventListener('pointerdown', (e) => {
      if (e.target.closest('.hide-btn') || e.button !== 0) return;
      dragStartY = e.clientY;
      dragStartBottom = parseInt(host.style.bottom || '20', 10) || 20;
      didDrag = false;
      pill.setPointerCapture?.(e.pointerId);
    });

    pill.addEventListener('pointermove', (e) => {
      if (dragStartY === null) return;
      const dy = dragStartY - e.clientY;
      if (Math.abs(dy) > 6) didDrag = true;
      if (!didDrag) return;
      const nextBottom = Math.max(16, Math.min(window.innerHeight - 64, dragStartBottom + dy));
      host.style.bottom = `${Math.round(nextBottom)}px`;
    });

    pill.addEventListener('pointerup', () => {
      if (dragStartY === null) return;
      dragStartY = null;
      if (didDrag) {
        const savedBottom = parseInt(host.style.bottom || '20', 10) || 20;
        chrome.storage?.local?.set({ yogiCornerBottom: savedBottom }).catch(() => {});
      }
    });

    function openYogi() {
      chrome.runtime.sendMessage({ type: 'YOGI_OPEN_FROM_CORNER' }).catch(() => {});
    }

    pill.addEventListener('click', (e) => {
      if (e.target.closest('.hide-btn')) return;
      if (didDrag) {
        didDrag = false;
        return;
      }
      openYogi();
    });

    pill.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        openYogi();
      }
    });

    hideBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      dismissedForSite = true;
      syncVisibility();
    });

    // Keep visibility synced if full companion overlay mounts/unmounts
    const obs = new MutationObserver(syncVisibility);
    obs.observe(document.documentElement, { childList: true });

    // Load saved theme, locale, vertical position, and toggle preference
    chrome.storage?.sync?.get(['theme', 'locale', 'cornerLauncherEnabled']).then((prefs) => {
      applyPrefs(prefs || {});
    }).catch(() => {});

    chrome.storage?.local?.get(['yogiCornerBottom']).then((res) => {
      const b = Number(res?.yogiCornerBottom);
      if (Number.isFinite(b) && b >= 16 && b <= window.innerHeight - 64) {
        host.style.bottom = `${Math.round(b)}px`;
      }
    }).catch(() => {});

    chrome.storage?.onChanged?.addListener((changes, area) => {
      if (area !== 'sync') return;
      const next = {};
      if (changes.theme) next.theme = changes.theme.newValue;
      if (changes.locale) next.locale = changes.locale.newValue;
      if (changes.cornerLauncherEnabled) next.cornerLauncherEnabled = changes.cornerLauncherEnabled.newValue;
      applyPrefs(next);
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', mountLauncher, { once: true });
  } else {
    mountLauncher();
  }
})();
