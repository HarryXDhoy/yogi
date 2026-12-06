// Frameless Living Corner Yogi Pet v2.3 (Shadow DOM isolated).
// Zero pill border or opaque capsule; mounts YogiPetRenderer.mountAvatar(..., { size: 42, interactive: true }).
// Supports Side Panel open/close toggle (data-panel-open) with dynamic tooltip & aria-label.
(() => {
  const isTopFrame = (() => {
    try {
      return window.top === window || window.top?.document === window.document;
    } catch {
      return false;
    }
  })();
  if (!isTopFrame) return;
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
    host.style.cssText = 'all: initial; position: fixed; right: 18px; bottom: 20px; z-index: 2147483640; pointer-events: none;';
    document.documentElement.appendChild(host);

    const shadow = host.attachShadow({ mode: 'open' });
    const style = document.createElement('style');
    style.textContent = `
      :host {
        --yl-tooltip-bg: rgba(19, 18, 17, 0.92);
        --yl-tooltip-fg: #ffffff;
        --yl-tooltip-border: rgba(255, 255, 255, 0.14);
        --yl-dismiss-bg: rgba(19, 18, 17, 0.78);
        --yl-dismiss-fg: #ffffff;
        font-family: -apple-system, BlinkMacSystemFont, 'Apple SD Gothic Neo', 'Pretendard Variable', 'Pretendard', 'Noto Sans KR', 'Segoe UI', sans-serif !important;
        -webkit-font-smoothing: antialiased;
      }
      @keyframes yl-pet-float {
        0%, 100% {
          transform: translateY(0) scale(1, 1) rotate(0deg);
        }
        50% {
          transform: translateY(-2.5px) scale(1.02, 0.985) rotate(1.2deg);
        }
      }
      @keyframes yl-shadow-breathe {
        0%, 100% {
          transform: translateX(-50%) scaleX(1) scaleY(1);
          opacity: 0.42;
        }
        50% {
          transform: translateX(-50%) scaleX(0.86) scaleY(0.9);
          opacity: 0.28;
        }
      }
      @keyframes yl-hover-bounce {
        0% { transform: translateY(0) scale(1, 1); }
        35% { transform: translateY(-4px) scale(0.95, 1.07); }
        70% { transform: translateY(1px) scale(1.05, 0.96); }
        100% { transform: translateY(0) scale(1, 1); }
      }
      /* Same working bounce as ui/motion.css (this shadow root does not load motion.css). */
      @keyframes yogi-working-bob {
        0%, 100% { transform: translateY(0) scale(1, 1) rotate(0deg); }
        30% { transform: translateY(-3px) scale(0.97, 1.04) rotate(-3deg); }
        60% { transform: translateY(0) scale(1.04, 0.97) rotate(3deg); }
      }
      .launcher {
        position: relative;
        pointer-events: auto;
        width: 48px;
        height: 48px;
        display: grid;
        place-items: center;
        background: transparent;
        border: 0;
        padding: 0;
        cursor: pointer;
        user-select: none;
        touch-action: none;
        outline: none;
        transition: transform 200ms cubic-bezier(0.22, 1, 0.36, 1), opacity 200ms ease;
      }
      .launcher:hover {
        transform: translateY(-3px) scale(1.05);
      }
      .launcher:active {
        transform: scale(0.93);
      }
      .launcher:focus-visible .pet-stage {
        outline: 2px solid var(--gb-accent-yogi);
        outline-offset: 3px;
        border-radius: 50%;
      }
      .launcher[data-hidden="true"] {
        opacity: 0;
        pointer-events: none;
        transform: translateY(10px) scale(0.88);
      }
      .pet-shadow {
        position: absolute;
        left: 50%;
        bottom: 1px;
        width: 30px;
        height: 7px;
        border-radius: 50%;
        background: radial-gradient(ellipse at center, rgba(19, 18, 17, 0.34) 0%, rgba(19, 18, 17, 0) 72%);
        pointer-events: none;
        animation: yl-shadow-breathe 3.2s ease-in-out infinite;
      }
      .pet-stage {
        position: relative;
        width: 42px;
        height: 42px;
        display: grid;
        place-items: center;
        filter: drop-shadow(0 5px 12px rgba(19, 18, 17, 0.22));
        transition: filter 180ms ease;
      }
      .launcher[data-panel-open="true"] .pet-stage {
        filter: drop-shadow(0 5px 14px var(--gb-accent-yogi-glow));
      }
      .yogi-pet-living {
        animation: yl-pet-float 3.2s ease-in-out infinite;
        transform-origin: center bottom;
      }
      .yogi-pet-living[data-pet-state="running"] {
        animation: yogi-working-bob 0.6s ease-in-out infinite;
      }
      .yogi-pet-living[data-hover-bounce="true"] {
        animation: yl-hover-bounce 420ms cubic-bezier(0.22, 1, 0.36, 1) forwards;
      }
      .tooltip {
        position: absolute;
        right: 54px;
        top: 50%;
        transform: translateY(-50%) translateX(4px);
        padding: 5px 10px;
        border-radius: 9999px;
        background: var(--yl-tooltip-bg);
        color: var(--yl-tooltip-fg);
        border: 0.5px solid var(--yl-tooltip-border);
        box-shadow: 0 8px 22px rgba(0, 0, 0, 0.28);
        font-size: 12px;
        font-weight: 550;
        letter-spacing: -0.01em;
        line-height: 1.2;
        white-space: nowrap;
        max-width: 150px;
        overflow: hidden;
        text-overflow: ellipsis;
        pointer-events: none;
        opacity: 0;
        transition: opacity 150ms ease, transform 160ms cubic-bezier(0.22, 1, 0.36, 1);
      }
      .launcher:hover .tooltip,
      .launcher:focus-visible .tooltip {
        opacity: 1;
        transform: translateY(-50%) translateX(0);
      }
      .hide-btn {
        position: absolute;
        top: -2px;
        right: -2px;
        width: 17px;
        height: 17px;
        border-radius: 50%;
        border: 0.5px solid rgba(255, 255, 255, 0.2);
        background: var(--yl-dismiss-bg);
        color: var(--yl-dismiss-fg);
        display: grid;
        place-items: center;
        padding: 0;
        cursor: pointer;
        opacity: 0;
        transform: scale(0.85);
        box-shadow: 0 2px 6px rgba(0, 0, 0, 0.25);
        transition: opacity 150ms ease, transform 150ms ease, background 150ms ease;
      }
      .launcher:hover .hide-btn,
      .launcher:focus-visible .hide-btn,
      .hide-btn:focus-visible {
        opacity: 1;
        transform: scale(1);
      }
      .hide-btn:hover {
        background: #131211;
      }
      @media (prefers-reduced-motion: reduce) {
        .pet-shadow,
        .yogi-pet-living {
          animation: none !important;
        }
      }
    `;

    const launcher = document.createElement('div');
    launcher.className = 'launcher';
    launcher.setAttribute('role', 'button');
    launcher.setAttribute('tabindex', '0');
    launcher.setAttribute('data-panel-open', 'false');
    launcher.setAttribute('aria-label', '요기 열기');
    launcher.innerHTML = `
      <span class="pet-shadow" aria-hidden="true"></span>
      <span class="pet-stage" aria-hidden="true">
        <svg width="42" height="42" viewBox="0 0 32 32" fill="none">
          <path d="M 6.2 5.0 C 5.2 4.6 4.4 5.4 4.8 6.4 L 11.4 26.2 C 11.9 27.5 13.7 27.6 14.4 26.4 L 17.6 19.8 C 18.0 19.0 18.7 18.4 19.6 18.0 L 26.4 14.9 C 27.7 14.3 27.6 12.4 26.3 11.9 Z" fill="var(--gb-accent-yogi, currentColor)"/>
          <rect x="10.45" y="10.7" width="2.3" height="4.6" rx="1.15" fill="#ffffff"/>
          <rect x="14.65" y="10.7" width="2.3" height="4.6" rx="1.15" fill="#ffffff"/>
        </svg>
      </span>
      <span class="tooltip" role="tooltip">요기 열기</span>
      <button type="button" class="hide-btn" title="이 사이트에서 잠시 숨기기" aria-label="Hide">
        <svg width="9" height="9" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"><path d="M18 6 6 18M6 6l12 12"/></svg>
      </button>
    `;

    shadow.append(style, launcher);

    const petStageEl = launcher.querySelector('.pet-stage');
    const tooltipEl = launcher.querySelector('.tooltip');
    const hideBtn = launcher.querySelector('.hide-btn');
    let dismissedForSite = false;
    let enabled = true;
    let sidePanelOpen = false;
    let locale = 'ko';
    let character = null;
    let customPet = null;
    let isProOrMax = false;
    let planFlagsHydrated = false;
    let receivedLivePetUpdate = false;
    let avatarCtrl = null;
    let lastAvatarKey = '';
    let dragStartY = null;
    let dragStartBottom = 20;
    let didDrag = false;
    let observedCompHost = null;
    let taskRunning = false;

    function resolveAvatarState() {
      const compHost = document.getElementById(COMP_HOST_ID);
      const isDriving = compHost?.getAttribute('data-yogi-driving') === 'true';
      return isDriving || taskRunning ? 'running' : 'idle';
    }

    function syncAvatarState() {
      avatarCtrl?.setState?.(resolveAvatarState());
    }

    function syncVisibility() {
      const compHost = document.getElementById(COMP_HOST_ID);
      const isDriving = compHost?.getAttribute('data-yogi-driving') === 'true';
      const isPanelVisible = compHost?.getAttribute('data-yogi-panel-visible') === 'true';
      // Keep corner pet visible when Chrome Side Panel is open; only hide when in-page CompanionPanel is expanded or Yogi is driving
      launcher.dataset.hidden = String(!enabled || dismissedForSite || isDriving || isPanelVisible);
      syncAvatarState();
    }

    function syncTooltipLabel() {
      const isEn = locale === 'en';
      const customName = typeof character?.name === 'string' && character.name.trim() ? character.name.trim() : '';
      const prompt = sidePanelOpen
        ? (isEn ? 'Close Yogi' : '요기 닫기')
        : (isEn ? 'Open Yogi' : '요기 열기');
      const fullLabel = customName ? `${customName} · ${prompt}` : prompt;
      tooltipEl.textContent = fullLabel;
      launcher.setAttribute('aria-label', fullLabel);
      hideBtn.title = isEn ? 'Hide on this site for now' : '이 사이트에서 잠시 숨기기';
    }

    function setSidePanelOpen(nextOpen) {
      sidePanelOpen = Boolean(nextOpen);
      launcher.setAttribute('data-panel-open', sidePanelOpen ? 'true' : 'false');
      syncTooltipLabel();
      syncVisibility();
    }

    const compAttrObserver = new MutationObserver(syncVisibility);

    function ensureCompHostObserved() {
      const compHost = document.getElementById(COMP_HOST_ID);
      if (compHost !== observedCompHost) {
        compAttrObserver.disconnect();
        observedCompHost = compHost;
        if (compHost) {
          compAttrObserver.observe(compHost, {
            attributes: true,
            attributeFilter: ['data-yogi-driving', 'data-yogi-panel-visible'],
          });
        }
      }
      syncVisibility();
    }

    function effectiveIsProOrMax() {
      return Boolean(isProOrMax || (customPet?.dataUrl && character?.useCustomPet));
    }

    function syncHostAccentTheme() {
      const normalized = globalThis.YogiPetRenderer?.normalizeCharacter?.(character || {}, { isProOrMax: effectiveIsProOrMax() });
      const activeColor = normalized?.color || character?.color;
      const themePref = host.getAttribute('data-theme') || 'system';
      const darkMode = globalThis.YogiThemeSync?.resolveThemeIsDark?.(themePref) ?? false;
      globalThis.YogiThemeSync?.applyAccentTheme?.(host, activeColor, { darkMode });
    }

    function computeAvatarKey() {
      const ch = character || {};
      const petSig = customPet
        ? `${customPet.id || ''}:${customPet.updatedAt || ''}:${customPet.dataUrl ? customPet.dataUrl.length : 0}:${customPet.mode || ''}`
        : '';
      return JSON.stringify({
        shape: ch.shape || '',
        color: ch.color || '',
        eyes: ch.eyes || '',
        accessory: ch.accessory || '',
        useCustomPet: Boolean(ch.useCustomPet),
        customPetId: ch.customPetId || null,
        petSig,
        isProOrMax: effectiveIsProOrMax(),
      });
    }

    function renderCharacterAvatar() {
      syncTooltipLabel();
      syncHostAccentTheme();

      if (globalThis.YogiPetRenderer) {
        const nextKey = computeAvatarKey();
        const nextState = resolveAvatarState();
        if (avatarCtrl && nextKey === lastAvatarKey) {
          avatarCtrl.setState?.(nextState);
          return;
        }
        lastAvatarKey = nextKey;
        avatarCtrl?.destroy();
        avatarCtrl = globalThis.YogiPetRenderer.mountAvatar(petStageEl, {
          character: character || {},
          customPet,
          size: 42,
          state: nextState,
          isProOrMax: effectiveIsProOrMax(),
          interactive: true,
        });
      }
    }

    function applyPrefs(prefs = {}) {
      if (prefs.theme !== undefined) host.setAttribute('data-theme', prefs.theme || 'system');
      if (prefs.locale !== undefined) locale = prefs.locale === 'en' ? 'en' : 'ko';
      if (prefs.cornerLauncherEnabled !== undefined) enabled = prefs.cornerLauncherEnabled !== false;
      if (prefs.yogiCharacter !== undefined) character = prefs.yogiCharacter;
      renderCharacterAvatar();
      syncVisibility();
    }

    try {
      const mq = globalThis.matchMedia?.('(prefers-color-scheme: dark)');
      mq?.addEventListener?.('change', () => {
        if ((host.getAttribute('data-theme') || 'system') === 'system') {
          syncHostAccentTheme();
        }
      });
    } catch {}

    // Smooth vertical dragging
    launcher.addEventListener('pointerdown', (e) => {
      if (e.target.closest('.hide-btn') || e.button !== 0) return;
      dragStartY = e.clientY;
      dragStartBottom = parseInt(host.style.bottom || '20', 10) || 20;
      didDrag = false;
      launcher.setPointerCapture?.(e.pointerId);
    });

    launcher.addEventListener('pointermove', (e) => {
      if (dragStartY === null) return;
      const dy = dragStartY - e.clientY;
      if (Math.abs(dy) > 6) didDrag = true;
      if (!didDrag) return;
      const nextBottom = Math.max(16, Math.min(window.innerHeight - 64, dragStartBottom + dy));
      host.style.bottom = `${Math.round(nextBottom)}px`;
    });

    launcher.addEventListener('pointerup', () => {
      if (dragStartY === null) return;
      dragStartY = null;
      if (didDrag) {
        const savedBottom = parseInt(host.style.bottom || '20', 10) || 20;
        try {
          chrome.runtime?.sendMessage?.({ type: 'YOGI_SET_CORNER_BOTTOM', bottom: savedBottom })?.catch?.(() => {});
        } catch {}
      }
    });

    function toggleYogi() {
      Promise.resolve()
        .then(() => chrome.runtime?.sendMessage?.({ type: 'YOGI_OPEN_FROM_CORNER' }))
        .then((res) => {
          if (res?.action === 'closed') setSidePanelOpen(false);
          else if (res?.action === 'opened') setSidePanelOpen(true);
        })
        .catch(() => {});
    }

    launcher.addEventListener('click', (e) => {
      if (e.target.closest('.hide-btn')) return;
      if (didDrag) {
        didDrag = false;
        return;
      }
      toggleYogi();
    });

    launcher.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        toggleYogi();
      }
    });

    hideBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      dismissedForSite = true;
      syncVisibility();
    });

    const docObserver = new MutationObserver(ensureCompHostObserved);
    docObserver.observe(document.documentElement, { childList: true });
    ensureCompHostObserved();

    function applyCornerBottom(rawBottom) {
      const b = Number(rawBottom);
      if (Number.isFinite(b) && b >= 16 && b <= window.innerHeight - 64) {
        host.style.bottom = `${Math.round(b)}px`;
      }
    }

    async function hydrateCustomPetFromSw() {
      try {
        const resp = await chrome.runtime?.sendMessage?.({ type: 'YOGI_GET_ACTIVE_CUSTOM_PET' });
        if (!resp?.ok) return;
        if (resp.customPet !== undefined) {
          customPet = resp.customPet || null;
        }
        if (resp.character !== undefined && resp.character !== null) {
          character = resp.character;
        }
        const paidFlag = resp.isProOrMax ?? resp.yogiPlanIsPaid;
        if (paidFlag !== undefined) {
          planFlagsHydrated = true;
          isProOrMax = Boolean(paidFlag);
        } else if (customPet?.dataUrl) {
          isProOrMax = true;
        }
        renderCharacterAvatar();
      } catch {}
    }

    // Hydrate ALL initial state via trusted SW RPC (never reading restricted local storage directly),
    // with clean fallback to YOGI_GET_ACTIVE_CUSTOM_PET + chrome.storage.sync for older test mocks.
    Promise.resolve()
      .then(() => chrome.runtime?.sendMessage?.({ type: 'YOGI_GET_CORNER_STATE' }))
      .catch(() => null)
      .then(async (cornerState) => {
        const hasCornerState = Boolean(
          cornerState?.ok
          && (
            cornerState.enabled !== undefined
            || cornerState.theme !== undefined
            || cornerState.locale !== undefined
            || cornerState.cornerBottom !== undefined
            || cornerState.character !== undefined
            || cornerState.customPet !== undefined
            || cornerState.isProOrMax !== undefined
            || cornerState.yogiPlanIsPaid !== undefined
            || cornerState.sidePanelOpen !== undefined
          )
        );

        if (hasCornerState) {
          const needSyncFallback = cornerState.character === undefined || cornerState.theme === undefined || cornerState.locale === undefined;
          const needPetFallback = cornerState.customPet === undefined;
          const [syncPrefs, bgPetState] = await Promise.all([
            needSyncFallback
              ? Promise.resolve().then(() => chrome.storage?.sync?.get(['theme', 'locale', 'cornerLauncherEnabled', 'yogiCharacter'])).catch(() => ({}))
              : Promise.resolve({}),
            needPetFallback
              ? Promise.resolve().then(() => chrome.runtime?.sendMessage?.({ type: 'YOGI_GET_ACTIVE_CUSTOM_PET' })).catch(() => null)
              : Promise.resolve(null),
          ]);

          if (!receivedLivePetUpdate) {
            if (cornerState.customPet !== undefined) {
              customPet = cornerState.customPet || null;
            } else if (bgPetState?.ok) {
              customPet = bgPetState.customPet || null;
            }
          }

          const statePaid = cornerState.isProOrMax ?? cornerState.yogiPlanIsPaid;
          if (!planFlagsHydrated) {
            if (statePaid !== undefined) {
              planFlagsHydrated = true;
              isProOrMax = Boolean(statePaid);
            } else if (bgPetState?.ok && bgPetState.isProOrMax !== undefined) {
              planFlagsHydrated = true;
              isProOrMax = Boolean(bgPetState.isProOrMax);
            } else if (customPet?.dataUrl) {
              isProOrMax = true;
            }
          }

          applyCornerBottom(cornerState.cornerBottom);
          if (typeof cornerState.sidePanelOpen === 'boolean') {
            sidePanelOpen = cornerState.sidePanelOpen;
            launcher.setAttribute('data-panel-open', sidePanelOpen ? 'true' : 'false');
          }

          const merged = {
            theme: cornerState.theme !== undefined ? cornerState.theme : syncPrefs?.theme,
            locale: cornerState.locale !== undefined ? cornerState.locale : syncPrefs?.locale,
            cornerLauncherEnabled: cornerState.enabled !== undefined ? cornerState.enabled : syncPrefs?.cornerLauncherEnabled,
          };
          if (!receivedLivePetUpdate) {
            merged.yogiCharacter = cornerState.character !== undefined
              ? cornerState.character
              : (syncPrefs?.yogiCharacter || (bgPetState?.ok ? bgPetState.character : undefined));
          }
          applyPrefs(merged);
          return;
        }

        const [syncPrefs, bgPanelState, sessionPanelState, bgPetState, planFlags] = await Promise.all([
          Promise.resolve().then(() => chrome.storage?.sync?.get(['theme', 'locale', 'cornerLauncherEnabled', 'yogiCharacter'])).catch(() => ({})),
          Promise.resolve().then(() => chrome.runtime?.sendMessage?.({ type: 'YOGI_GET_SIDEPANEL_STATE' })).catch(() => null),
          Promise.resolve().then(() => chrome.storage?.session?.get?.('yogiSidePanelOpenWindows')).catch(() => null),
          Promise.resolve().then(() => chrome.runtime?.sendMessage?.({ type: 'YOGI_GET_ACTIVE_CUSTOM_PET' })).catch(() => null),
          Promise.resolve().then(() => chrome.runtime?.sendMessage?.({ type: 'YOGI_GET_PLAN_FLAGS' })).catch(() => null),
        ]);

        if (!receivedLivePetUpdate) {
          customPet = bgPetState?.ok ? (bgPetState.customPet || null) : null;
        }
        if (!planFlagsHydrated) {
          const paidFromFlags = planFlags?.ok ? (planFlags.isProOrMax ?? planFlags.yogiPlanIsPaid) : undefined;
          const paidFromPet = bgPetState?.ok ? (bgPetState.isProOrMax ?? bgPetState.yogiPlanIsPaid) : undefined;
          if (paidFromFlags !== undefined) {
            planFlagsHydrated = true;
            isProOrMax = Boolean(paidFromFlags);
          } else if (paidFromPet !== undefined) {
            planFlagsHydrated = true;
            isProOrMax = Boolean(paidFromPet);
          } else if (customPet?.dataUrl) {
            isProOrMax = true;
          }
        }
        if (typeof bgPanelState?.open === 'boolean') {
          sidePanelOpen = bgPanelState.open;
          launcher.setAttribute('data-panel-open', sidePanelOpen ? 'true' : 'false');
        } else if (Array.isArray(sessionPanelState?.yogiSidePanelOpenWindows)) {
          sidePanelOpen = sessionPanelState.yogiSidePanelOpenWindows.length > 0;
          launcher.setAttribute('data-panel-open', sidePanelOpen ? 'true' : 'false');
        }
        const mergedSync = { ...(syncPrefs || {}) };
        if (receivedLivePetUpdate) {
          delete mergedSync.yogiCharacter;
        } else if (!mergedSync.yogiCharacter && bgPetState?.ok && bgPetState.character) {
          mergedSync.yogiCharacter = bgPetState.character;
        }
        applyPrefs(mergedSync);
      });

    chrome.runtime?.onMessage?.addListener((msg) => {
      if (msg?.type === 'YOGI_SIDEPANEL_STATE' && typeof msg.open === 'boolean') {
        setSidePanelOpen(msg.open);
      } else if (msg?.type === 'YOGI_SYNC_UI') {
        taskRunning = msg.taskState?.status === 'running';
        syncAvatarState();
      } else if (msg?.type === 'YOGI_CUSTOM_PET_UPDATED') {
        receivedLivePetUpdate = true;
        if (msg.character !== undefined && msg.character !== null) character = msg.character;
        if (msg.isProOrMax !== undefined) {
          planFlagsHydrated = true;
          isProOrMax = Boolean(msg.isProOrMax);
        }
        if (msg.customPet === null) {
          customPet = null;
          renderCharacterAvatar();
        } else if (msg.customPet?.dataUrl) {
          customPet = msg.customPet;
          renderCharacterAvatar();
        } else if (msg.customPet || (character?.useCustomPet && !customPet?.dataUrl)) {
          void hydrateCustomPetFromSw();
        } else {
          renderCharacterAvatar();
        }
      }
    });

    chrome.storage?.onChanged?.addListener((changes, area) => {
      if (area === 'sync') {
        const next = {};
        if (changes.theme) next.theme = changes.theme.newValue;
        if (changes.locale) next.locale = changes.locale.newValue;
        if (changes.cornerLauncherEnabled) next.cornerLauncherEnabled = changes.cornerLauncherEnabled.newValue;
        if (changes.yogiCharacter) next.yogiCharacter = changes.yogiCharacter.newValue;
        applyPrefs(next);
        const nextChar = changes.yogiCharacter?.newValue;
        if (nextChar?.useCustomPet && (!customPet?.dataUrl || (nextChar.customPetId && customPet?.id !== nextChar.customPetId))) {
          void hydrateCustomPetFromSw();
        }
      } else if (area === 'local') {
        if (changes.yogiActiveCustomPet) customPet = changes.yogiActiveCustomPet.newValue || null;
        if (changes.yogiPlanIsPaid) {
          planFlagsHydrated = true;
          isProOrMax = Boolean(changes.yogiPlanIsPaid.newValue);
        }
        if (changes.yogiActiveCustomPet || changes.yogiPlanIsPaid) renderCharacterAvatar();
      } else if (area === 'session' && changes.yogiSidePanelOpenWindows) {
        const list = changes.yogiSidePanelOpenWindows.newValue;
        if (Array.isArray(list)) {
          setSidePanelOpen(list.length > 0);
        }
      }
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', mountLauncher, { once: true });
  } else {
    mountLauncher();
  }
})();
