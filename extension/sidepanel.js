// Yogi v2.3 Grok-Bot Side Panel Controller
// Features:
// - Grok-Bot Left Vertical Teammate Rail (58px) with living avatars, status rings, and Multi-Tab Picker (Pro 2-tab / Max 6-tab)
// - Strict Free 2nd-tab paywall trigger (client-side + concurrency_limit) and visible Free PRO '+' trigger
// - Context-Aware Dynamic Empty-State Suggestions via YOGI_GET_PAGE_CONTEXT (YouTube, Canvas, Shopping, Docs, Forms, Restricted)
// - Persistent Corner Pet Close Toggle runtime port ('yogi-sidepanel' -> YOGI_SIDEPANEL_HELLO / YOGI_CLOSE_SIDEPANEL)
// - Safe Markdown view, inline ask_user reply, History Drawer, Live Voice bar, and Superwall 4-stage paywall
(() => {
  const i18n = globalThis.YogiI18n;
  let locale = 'ko';
  let accountStatus = null;
  let activeTab = null;
  let pageContext = null;
  let pageContextSeq = 0;
  let tasksById = {};
  let selectedTaskId = null;
  let voiceState = { state: 'idle', transcript: '', userTranscript: '', error: '', muted: false, micLevel: 0 };
  let voiceTranscripts = [];
  let concurrencyNotice = null;
  let historyOpen = false;
  let historyItems = [];
  let historyQuery = '';
  let tabPickerOpen = false;
  let openTabsList = [];
  let character = null;
  let customPet = null;
  let avatarCtrl = null;
  let emptyAvatarCtrl = null;
  let signInAvatarCtrl = null;
  let lastHeaderAvatarKey = '';
  let lastSignInAvatarKey = '';
  let spPort = null;
  let portReconnectTimer = null;
  let closingFromToggle = false;
  const railAvatarCache = new Map(); // key -> { wrapEl, btnEl, avatarEl, dotEl, closeEl, avatarKey, ctrl }

  const teammateRail = document.getElementById('spTeammateRail');
  const railListEl = document.getElementById('spRailList');
  const multiTabBtn = document.getElementById('spMultiTabBtn');
  const multiTabBadge = document.getElementById('spMultiTabBadge');
  const tabPickerEl = document.getElementById('spTabPicker');
  const tabPickerCapEl = document.getElementById('spTabPickerCap');
  const tabPickerCloseBtn = document.getElementById('spTabPickerCloseBtn');
  const tabPickerUpsellEl = document.getElementById('spTabPickerUpsell');
  const tabPickerListEl = document.getElementById('spTabPickerList');
  const openNewTabBtn = document.getElementById('spOpenNewTabBtn');

  const avatarBtn = document.getElementById('spAvatarBtn');
  const signInOrb = document.getElementById('spSignInOrb');
  const brandTitle = document.getElementById('spBrandTitle');
  const statusChip = document.getElementById('spStatusChip');
  const statusText = document.getElementById('spStatusText');
  const planBtn = document.getElementById('spPlanBtn');
  const historyBtn = document.getElementById('spHistoryBtn');
  const newTaskBtn = document.getElementById('spNewTaskBtn');
  const settingsBtn = document.getElementById('spSettingsBtn');
  const trialBannerSlot = document.getElementById('spTrialBannerSlot');
  const taskStrip = document.getElementById('spTaskStrip');
  const contextDot = document.getElementById('spContextDot');
  const contextText = document.getElementById('spContextText');
  const historyDrawer = document.getElementById('spHistoryDrawer');
  const historyCloseBtn = document.getElementById('spHistoryCloseBtn');
  const historySearch = document.getElementById('spHistorySearch');
  const historyList = document.getElementById('spHistoryList');
  const signedOutSection = document.getElementById('spSignedOut');
  const signInBtn = document.getElementById('spSignInBtn');
  const signInErr = document.getElementById('spSignInErr');
  const timelineEl = document.getElementById('spTimeline');
  const voiceBarEl = document.getElementById('spVoiceBar');
  const voiceWaveEl = document.getElementById('spVoiceWave');
  const voiceBarTextEl = document.getElementById('spVoiceBarText');
  const muteVoiceBtn = document.getElementById('spMuteVoiceBtn');
  const stopVoiceBtn = document.getElementById('spStopVoiceBtn');
  const formEl = document.getElementById('spForm');
  const inputEl = document.getElementById('spInput');
  const voiceBtn = document.getElementById('spVoiceBtn');
  const sendBtn = document.getElementById('spSendBtn');

  const HEX_COLOR_RE = /^#[0-9a-f]{6}$/i;
  const VIDEO_HOST_RE = /(^|\.)(youtu\.be|vimeo\.com|twitch\.tv|chzzk\.naver\.com)$/i;
  const YOUTUBE_HOST_RE = /(^|\.)youtube\.com$/i;
  const CANVAS_HOST_RE = /(^|\.)(geogebra\.org|desmos\.com|excalidraw\.com|tldraw\.com|miro\.com)$/i;
  const SHOPPING_HOST_RE = /(^|\.)(coupang\.com|smartstore\.naver\.com|brand\.naver\.com|shopping\.naver\.com|amazon\.[a-z.]+|11st\.co\.kr|gmarket\.co\.kr|auction\.co\.kr|ssg\.com|musinsa\.com|oliveyoung\.co\.kr|kurly\.com|ebay\.com|aliexpress\.com|temu\.com|danawa\.com)$/i;
  const DOCS_HOST_RE = /(^|\.)(wikipedia\.org|namu\.wiki|notion\.so|notion\.site|docs\.google\.com|github\.com|medium\.com|velog\.io|tistory\.com|blog\.naver\.com|news\.naver\.com|substack\.com|developer\.mozilla\.org)$/i;

  const t = (key, vars) => (i18n ? i18n.t(locale, key, vars) : key);

  function tr(lang, key, fallback = '') {
    if (i18n?.t) {
      const val = i18n.t(lang, key);
      if (val && val !== key) return val;
    }
    return fallback || key;
  }

  function isRestrictedUrl(url) {
    if (!url || typeof url !== 'string') return true;
    if (!/^https?:\/\//i.test(url)) return true;
    try {
      const u = new URL(url);
      if (u.hostname === 'chromewebstore.google.com') return true;
      if (u.hostname === 'chrome.google.com' && u.pathname.startsWith('/webstore')) return true;
      if (/\.pdf(?:$|[?#])/i.test(u.pathname)) return true;
    } catch {
      return true;
    }
    return false;
  }

  function extractHost(rawUrl) {
    if (!rawUrl || typeof rawUrl !== 'string') return '';
    try {
      return new URL(rawUrl).hostname.replace(/^www\./, '');
    } catch {
      return '';
    }
  }

  function buildContextSuggestions(pageCtx, tabObj, currentLocale = locale) {
    const lang = currentLocale === 'en' ? 'en' : 'ko';
    const rawUrl = (typeof pageCtx?.url === 'string' && pageCtx.url.trim())
      ? pageCtx.url.trim()
      : (typeof tabObj?.url === 'string' ? tabObj.url.trim() : '');

    let host = '';
    let pathname = '';
    if (rawUrl) {
      try {
        const u = new URL(rawUrl);
        host = u.hostname.toLowerCase().replace(/^www\./, '');
        pathname = u.pathname || '';
      } catch {}
    }

    const hasExplicitUrl = Boolean(rawUrl);
    const hasDomSignals = Boolean(
      pageCtx && (
        pageCtx.hasVideo ||
        pageCtx.hasCanvas ||
        pageCtx.hasPricePattern ||
        pageCtx.hasTable ||
        pageCtx.hasFormInputs ||
        pageCtx.hasSearchInput ||
        (typeof pageCtx.h1 === 'string' && pageCtx.h1.trim())
      )
    );
    const restricted = hasExplicitUrl ? isRestrictedUrl(rawUrl) : !hasDomSignals;

    const make = (prefix, fallbacks) => [1, 2, 3].map((idx) => ({
      label: tr(lang, `${prefix}Label${idx}`, fallbacks[idx - 1].label),
      prompt: tr(lang, `${prefix}Prompt${idx}`, fallbacks[idx - 1].prompt),
    }));

    if (restricted) {
      return make('suggRestr', lang === 'en'
        ? [
            { label: 'Summarize today’s top news', prompt: 'Use web search to summarize today’s top 5 tech and world headlines with sources' },
            { label: 'Compare products in a table', prompt: 'Use web search to compare 3 top wireless earbuds in a clean price and feature table' },
            { label: 'Jump to a site & search', prompt: 'Navigate to YouTube and find a top-rated nature documentary' },
          ]
        : [
            { label: '오늘 주요 뉴스 요약', prompt: '웹 검색으로 오늘 주요 IT·경제 뉴스 5가지를 출처와 함께 요약해줘' },
            { label: '인기 제품 비교표 만들기', prompt: '웹 검색으로 최신 무선 이어폰 인기 모델 3가지를 가격과 특징 표로 비교해줘' },
            { label: '원하는 사이트로 바로 이동', prompt: '유튜브로 이동해서 최신 인기 자연 다큐멘터리를 찾아줘' },
          ]);
    }

    const isCanvasHost = CANVAS_HOST_RE.test(host);
    const isYouTube = YOUTUBE_HOST_RE.test(host);
    const isVideo = Boolean(pageCtx?.hasVideo)
      || VIDEO_HOST_RE.test(host)
      || (isYouTube && (/\/(watch|shorts|live)/i.test(pathname) || pathname === '/' || !pageCtx?.hasCanvas));

    if (isCanvasHost) {
      return make('suggCanvas', lang === 'en'
        ? [
            { label: 'Draw a curve on canvas', prompt: 'Draw a smooth curve or geometric shape directly on the canvas' },
            { label: 'Circle the key point', prompt: 'Circle the key point or extremum on this graph with an annotation' },
            { label: 'Explain this graph', prompt: 'Explain what this graph and its key features mean in plain language' },
          ]
        : [
            { label: '함수 곡선 그려줘', prompt: '캔버스 위에 부드러운 함수 곡선이나 도형을 직접 그려줘' },
            { label: '핵심 지점에 동그라미 표시', prompt: '그래프에서 핵심 지점이나 극값 위치에 빨간 동그라미로 표시해줘' },
            { label: '이 그래프 쉽게 설명해줘', prompt: '현재 화면의 그래프와 도형이 의미하는 내용을 알기 쉽게 설명해줘' },
          ]);
    }

    if (isVideo) {
      return make('suggVideo', lang === 'en'
        ? [
            { label: 'Summarize this video', prompt: 'Summarize the key points and takeaways of this video cleanly' },
            { label: 'Summarize comment reactions', prompt: 'Scroll to the comments and summarize the main viewer reactions' },
            { label: 'Find timestamps & related videos', prompt: 'Find key timestamps in the description or list the best related videos' },
          ]
        : [
            { label: '이 영상 핵심 요약', prompt: '이 영상의 핵심 내용과 주요 포인트를 깔끔하게 요약해줘' },
            { label: '댓글 반응 정리', prompt: '아래 댓글을 살펴보고 주요 시청자 반응과 의견을 정리해줘' },
            { label: '타임스탬프·관련 영상 찾기', prompt: '영상 설명의 타임스탬프나 관련 추천 영상을 찾아 정리해줘' },
          ]);
    }

    if (pageCtx?.hasCanvas) {
      return make('suggCanvas', lang === 'en'
        ? [
            { label: 'Draw a curve on canvas', prompt: 'Draw a smooth curve or geometric shape directly on the canvas' },
            { label: 'Circle the key point', prompt: 'Circle the key point or extremum on this graph with an annotation' },
            { label: 'Explain this graph', prompt: 'Explain what this graph and its key features mean in plain language' },
          ]
        : [
            { label: '함수 곡선 그려줘', prompt: '캔버스 위에 부드러운 함수 곡선이나 도형을 직접 그려줘' },
            { label: '핵심 지점에 동그라미 표시', prompt: '그래프에서 핵심 지점이나 극값 위치에 빨간 동그라미로 표시해줘' },
            { label: '이 그래프 쉽게 설명해줘', prompt: '현재 화면의 그래프와 도형이 의미하는 내용을 알기 쉽게 설명해줘' },
          ]);
    }

    const isShopping = Boolean(pageCtx?.hasPricePattern) || SHOPPING_HOST_RE.test(host);
    if (isShopping) {
      return make('suggShop', lang === 'en'
        ? [
            { label: 'Summarize price & reviews', prompt: 'Summarize this product’s price, key options, and review pros and cons in a table' },
            { label: 'Compare similar items', prompt: 'Search the web for similar products and compare their price and features' },
            { label: 'Check shipping & returns', prompt: 'Find the shipping cost, delivery window, and return policy on this page' },
          ]
        : [
            { label: '가격·옵션·리뷰 표 정리', prompt: '이 상품의 가격, 주요 옵션, 핵심 리뷰 장단점을 표로 정리해줘' },
            { label: '비슷한 상품 비교하기', prompt: '이 상품과 비슷한 인기 제품들을 웹에서 찾아 가격과 특징을 비교해줘' },
            { label: '배송·반품 조건 확인', prompt: '이 페이지에서 배송비, 도착 예정일, 교환·반품 조건을 찾아 알려줘' },
          ]);
    }

    const isDocsHost = DOCS_HOST_RE.test(host);
    const hasLongHeading = typeof pageCtx?.h1 === 'string' && pageCtx.h1.trim().length >= 6;

    if (pageCtx?.hasTable) {
      return make('suggDocs', lang === 'en'
        ? [
            { label: 'Summarize key points & table', prompt: 'Summarize the main points and key tables on this page clearly' },
            { label: 'Extract key numbers & links', prompt: 'Extract the most important figures, dates, and links from this page' },
            { label: 'Find key terms on page', prompt: 'Find the most important terms and sections on this page and point them out' },
          ]
        : [
            { label: '핵심 내용 표로 요약', prompt: '이 문서의 핵심 내용과 주요 표를 보기 좋게 요약해줘' },
            { label: '주요 수치·링크 추출', prompt: '이 페이지에서 중요한 수치, 일정, 핵심 링크만 뽑아 정리해줘' },
            { label: '페이지에서 핵심 내용 찾기', prompt: '이 페이지에서 핵심 키워드와 관련 문단을 찾아 위치를 짚어줘' },
          ]);
    }

    if (pageCtx?.hasFormInputs && !isDocsHost) {
      return make('suggForm', lang === 'en'
        ? [
            { label: 'Guide where to fill in', prompt: 'Guide me step by step on what to fill into each field on this page' },
            { label: 'Check form fields', prompt: 'Review the required fields and options on this form step by step' },
            { label: 'Highlight the next button', prompt: 'Highlight the primary next or submit button without clicking it' },
          ]
        : [
            { label: '어디에 입력할지 안내', prompt: '이 화면에서 어떤 칸에 무엇을 입력해야 하는지 순서대로 안내해줘' },
            { label: '입력 항목 하나씩 확인', prompt: '필수 입력 항목과 선택 옵션을 하나씩 확인하고 채울 준비를 도와줘' },
            { label: '다음 진행 버튼 표시', prompt: '입력을 마친 뒤 눌러야 할 핵심 다음 버튼을 화면에 강조해줘' },
          ]);
    }

    if (isDocsHost || hasLongHeading) {
      return make('suggDocs', lang === 'en'
        ? [
            { label: 'Summarize key points & table', prompt: 'Summarize the main points and key tables on this page clearly' },
            { label: 'Extract key numbers & links', prompt: 'Extract the most important figures, dates, and links from this page' },
            { label: 'Find key terms on page', prompt: 'Find the most important terms and sections on this page and point them out' },
          ]
        : [
            { label: '핵심 내용 표로 요약', prompt: '이 문서의 핵심 내용과 주요 표를 보기 좋게 요약해줘' },
            { label: '주요 수치·링크 추출', prompt: '이 페이지에서 중요한 수치, 일정, 핵심 링크만 뽑아 정리해줘' },
            { label: '페이지에서 핵심 내용 찾기', prompt: '이 페이지에서 핵심 키워드와 관련 문단을 찾아 위치를 짚어줘' },
          ]);
    }

    return make('suggGen', lang === 'en'
      ? [
          { label: 'Summarize this page', prompt: 'Summarize the key points of this page clearly' },
          { label: 'Find the search box', prompt: 'Find the search box on this page and help me search' },
          { label: 'Highlight the main button', prompt: 'Find and highlight the primary action button on this page' },
        ]
      : [
          { label: '이 페이지 핵심 요약', prompt: '이 페이지의 핵심 내용을 깔끔하게 정리해줘' },
          { label: '검색칸 찾아서 입력해줘', prompt: '이 페이지에서 검색칸을 찾아 원하는 내용을 검색할 수 있게 도와줘' },
          { label: '중요한 버튼 위치 표시', prompt: '이 페이지에서 가장 중요한 핵심 버튼을 찾아 위치에 표시해줘' },
        ]);
  }

  globalThis.__yogiBuildContextSuggestions = buildContextSuggestions;

  // ==================== Corner Pet Close Toggle Runtime Port ====================
  async function connectSidePanelPort() {
    if (!chrome?.runtime?.connect || closingFromToggle) return;
    if (portReconnectTimer) {
      clearTimeout(portReconnectTimer);
      portReconnectTimer = null;
    }
    try {
      spPort = chrome.runtime.connect({ name: 'yogi-sidepanel' });
      spPort.onMessage.addListener((msg) => {
        if (msg?.type === 'YOGI_CLOSE_SIDEPANEL') {
          closingFromToggle = true;
          window.close();
        }
      });
      spPort.onDisconnect.addListener(() => {
        spPort = null;
        if (!closingFromToggle && !window.closed && chrome?.runtime?.id) {
          portReconnectTimer = setTimeout(() => {
            connectSidePanelPort();
          }, 600);
        }
      });

      let windowId = null;
      try {
        const win = await chrome.windows?.getCurrent?.();
        if (Number.isInteger(win?.id)) windowId = win.id;
      } catch {}
      if (windowId === null) {
        if (Number.isInteger(activeTab?.windowId)) {
          windowId = activeTab.windowId;
        } else {
          try {
            const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
            if (Number.isInteger(tab?.windowId)) windowId = tab.windowId;
          } catch {}
        }
      }
      spPort?.postMessage?.({ type: 'YOGI_SIDEPANEL_HELLO', windowId });
    } catch {}
  }

  function isPaidMultiTabPlan() {
    return accountStatus?.plan === 'pro' || accountStatus?.plan === 'max';
  }

  function getMaxConcurrentCap() {
    if (Number.isInteger(accountStatus?.maxConcurrentTasks) && accountStatus.maxConcurrentTasks > 0) {
      return accountStatus.maxConcurrentTasks;
    }
    if (accountStatus?.plan === 'max') return 6;
    if (accountStatus?.plan === 'pro') return 2;
    return 1;
  }

  function getRunningTasks() {
    return Object.values(tasksById).filter((tk) => tk && tk.status === 'running');
  }

  function renderHeaderCharacter(status = 'idle') {
    const customName = typeof character?.name === 'string' && character.name.trim() ? character.name.trim() : '';
    if (brandTitle) brandTitle.textContent = customName || t('brand');
    const isProOrMax = isPaidMultiTabPlan();
    if (globalThis.YogiPetRenderer && avatarBtn) {
      const key = JSON.stringify({ character, customPet, isProOrMax });
      if (key !== lastHeaderAvatarKey || !avatarCtrl) {
        lastHeaderAvatarKey = key;
        avatarCtrl?.destroy?.();
        avatarCtrl = globalThis.YogiPetRenderer.mountAvatar(avatarBtn, {
          character: character || {},
          customPet,
          size: 22,
          state: status,
          isProOrMax,
          interactive: true,
        });
      } else {
        avatarCtrl?.setState?.(status);
      }
      if (signInOrb && (key !== lastSignInAvatarKey || !signInAvatarCtrl)) {
        lastSignInAvatarKey = key;
        signInAvatarCtrl?.destroy?.();
        signInAvatarCtrl = globalThis.YogiPetRenderer.mountAvatar(signInOrb, {
          character: character || {},
          customPet,
          size: 52,
          state: 'idle',
          isProOrMax,
          interactive: true,
        });
      }
    }
  }

  function applyStaticStrings() {
    document.documentElement.lang = locale;
    document.title = character?.name || t('brand');
    for (const el of document.querySelectorAll('[data-i18n]')) {
      if (el === brandTitle && character?.name) continue;
      el.textContent = t(el.dataset.i18n);
    }
    if (teammateRail) teammateRail.setAttribute('aria-label', t('railAriaLabel'));
    if (tabPickerEl) tabPickerEl.setAttribute('aria-label', t('multiTabPickerTitle'));
    if (historyBtn) historyBtn.title = t('historyBtnTitle');
    if (historySearch) historySearch.placeholder = t('historySearchPh');
  }

  function getSelectedTask() {
    if (selectedTaskId && tasksById[selectedTaskId]) return tasksById[selectedTaskId];
    if (activeTab?.id) {
      const matching = Object.values(tasksById).find(
        (task) => task.activeTabId === activeTab.id || task.childTabIds?.includes(activeTab.id)
      );
      if (matching) return matching;
    }
    return null;
  }

  function computeBadge(task) {
    if (voiceState.state === 'listening' || voiceState.state === 'connecting') {
      return { state: 'listening', text: t('statusListening') };
    }
    if (voiceState.state === 'speaking') {
      return { state: 'listening', text: t('statusSpeaking') };
    }
    const st = task?.status;
    if (st === 'running') return { state: 'working', text: task.liveStatus || t('statusActing') };
    if (st === 'awaiting_approval') return { state: 'approval', text: t('statusApproval') };
    if (st === 'paused') return { state: 'idle', text: t('statusPaused') };
    if (st === 'done') return { state: 'listening', text: t('statusDone') };
    return { state: 'idle', text: t('statusIdle') };
  }

  function formatStatusLabel(status) {
    if (status === 'running') return t('statusActing');
    if (status === 'awaiting_approval') return t('statusApproval');
    if (status === 'paused') return t('statusPaused');
    if (status === 'done') return t('statusDone');
    return t('statusIdle');
  }

  function renderPlanPill() {
    if (!planBtn) return;
    if (!accountStatus || accountStatus.state !== 'signed_in') {
      planBtn.dataset.tier = 'free';
      planBtn.textContent = t('popupSignedOut');
      return;
    }
    if (accountStatus.trial) {
      planBtn.dataset.tier = 'pro';
      planBtn.textContent = t('popupPlanTrial', {
        used: accountStatus.usage?.used ?? 0,
        limit: accountStatus.usage?.limit ?? 30,
      });
      return;
    }
    if (accountStatus.plan === 'max') {
      planBtn.dataset.tier = 'max';
      planBtn.textContent = t('popupPlanMax', {
        used: i18n.formatKrw(accountStatus.usage?.used ?? 0),
        limit: i18n.formatKrw(accountStatus.usage?.limit ?? 18900),
      });
    } else if (accountStatus.plan === 'pro') {
      planBtn.dataset.tier = 'pro';
      planBtn.textContent = t('popupPlanPro', {
        used: i18n.formatKrw(accountStatus.usage?.used ?? 0),
        limit: i18n.formatKrw(accountStatus.usage?.limit ?? 8900),
      });
    } else {
      planBtn.dataset.tier = 'free';
      planBtn.textContent = t('popupPlanFree', {
        used: accountStatus.usage?.used ?? 0,
        limit: accountStatus.usage?.limit ?? 10,
      });
    }
  }

  function openUpgradePaywall() {
    if (!globalThis.YogiPaywall) {
      chrome.runtime.openOptionsPage();
      return;
    }
    globalThis.YogiPaywall.openPaywallModal({
      locale,
      status: accountStatus,
      i18n,
      onStartedTrial: () => refreshStatus(),
    });
  }

  function renderTrialBanner() {
    if (!globalThis.YogiPaywall) return;
    globalThis.YogiPaywall.renderTrialExpiryBanner(trialBannerSlot, accountStatus, locale, i18n, {
      onUpgrade: openUpgradePaywall,
      onDismiss: () => {
        chrome.runtime.sendMessage({ type: 'YOGI_PROFILE_UPDATE', dismissTrialReminder: true }).catch(() => {});
      },
    });
  }

  // ==================== Grok-Bot Left Vertical Teammate Rail ====================
  function buildTeammateCharacter(task) {
    const tm = task?.teammate && typeof task.teammate === 'object' ? task.teammate : null;
    if (!tm) {
      return { charObj: character || {}, petObj: customPet };
    }
    const isSlotZero = tm.slot === 0 || tm.slot === undefined;
    return {
      charObj: {
        ...(character || {}),
        shape: tm.shape || character?.shape || 'cursor',
        color: tm.color || character?.color || '#885cf5',
        eyes: tm.eyes || character?.eyes || 'classic',
        accessory: tm.accessory !== undefined ? tm.accessory : (isSlotZero ? (character?.accessory || 'none') : 'none'),
        useCustomPet: isSlotZero ? Boolean(character?.useCustomPet) : false,
        customPetId: isSlotZero ? (character?.customPetId || null) : null,
      },
      petObj: isSlotZero ? customPet : null,
    };
  }

  function renderTeammateRail(currentTask, petState = 'idle') {
    if (!railListEl) return;
    if (taskStrip) {
      taskStrip.hidden = true;
      taskStrip.innerHTML = '';
    }

    const allTasks = Object.values(tasksById)
      .filter(Boolean)
      .sort((a, b) => {
        const slotA = Number.isInteger(a.teammate?.slot) ? a.teammate.slot : 99;
        const slotB = Number.isInteger(b.teammate?.slot) ? b.teammate.slot : 99;
        if (slotA !== slotB) return slotA - slotB;
        const timeA = a.createdAt || a.updatedAt || 0;
        const timeB = b.createdAt || b.updatedAt || 0;
        if (timeA !== timeB) return timeA - timeB;
        return String(a.taskId || '').localeCompare(String(b.taskId || ''));
      });

    const desiredItems = allTasks.length > 0
      ? allTasks.map((task) => {
          const { charObj, petObj } = buildTeammateCharacter(task);
          const host = extractHost(task.tabUrl);
          const labelBase = host && task.tabTitle
            ? `${host} · ${task.tabTitle}`
            : (task.tabTitle || host || task.goal || t('brand'));
          const status = task.status || 'idle';
          return {
            key: `task:${task.taskId}`,
            task,
            charObj,
            petObj,
            status,
            selected: currentTask?.taskId === task.taskId,
            tooltip: `${labelBase} (${formatStatusLabel(status)})`,
            dismissible: true,
          };
        })
      : [
          {
            key: '__primary__',
            task: null,
            charObj: character || {},
            petObj: customPet,
            status: petState === 'running' ? 'running' : 'idle',
            selected: true,
            tooltip: (() => {
              const host = extractHost(activeTab?.url);
              const title = activeTab?.title || '';
              if (host && title) return `${host} · ${title}`;
              return title || host || t('railPrimaryTip');
            })(),
            dismissible: false,
          },
        ];

    const activeKeys = new Set(desiredItems.map((it) => it.key));
    for (const [key, entry] of railAvatarCache.entries()) {
      if (!activeKeys.has(key)) {
        entry.ctrl?.destroy?.();
        entry.wrapEl?.remove?.();
        railAvatarCache.delete(key);
      }
    }

    const orderedNodes = [];
    for (const item of desiredItems) {
      let entry = railAvatarCache.get(item.key);
      if (!entry) {
        const wrapEl = document.createElement('div');
        wrapEl.className = 'sp-rail-item-wrap';

        const btnEl = document.createElement('button');
        btnEl.type = 'button';
        btnEl.className = 'sp-rail-item';

        const avatarEl = document.createElement('span');
        avatarEl.className = 'sp-rail-avatar';
        avatarEl.setAttribute('aria-hidden', 'true');

        const dotEl = document.createElement('span');
        dotEl.className = 'sp-rail-dot';
        dotEl.setAttribute('aria-hidden', 'true');

        btnEl.append(avatarEl, dotEl);
        wrapEl.append(btnEl);

        let closeEl = null;
        if (item.dismissible) {
          closeEl = document.createElement('button');
          closeEl.type = 'button';
          closeEl.className = 'sp-rail-close';
          closeEl.textContent = '×';
          closeEl.addEventListener('click', (e) => {
            e.stopPropagation();
            const currentEntry = railAvatarCache.get(item.key);
            const tk = currentEntry?.task;
            if (!tk) return;
            chrome.runtime.sendMessage({
              type: 'YOGI_CLEAR_CHAT',
              taskId: tk.taskId,
              tabId: tk.activeTabId,
            }).catch(() => {});
          });
          wrapEl.append(closeEl);
        }

        btnEl.addEventListener('click', async () => {
          const currentEntry = railAvatarCache.get(item.key);
          const tk = currentEntry?.task;
          tabPickerOpen = false;
          if (tk) {
            selectedTaskId = tk.taskId;
            if (tk.activeTabId) {
              await chrome.tabs.update(tk.activeTabId, { active: true }).catch(() => {});
            }
            render();
          } else {
            renderTabPicker();
            inputEl?.focus?.();
          }
        });

        entry = { wrapEl, btnEl, avatarEl, dotEl, closeEl, avatarKey: '', ctrl: null, task: item.task };
        railAvatarCache.set(item.key, entry);
      }

      entry.task = item.task;
      entry.btnEl.dataset.selected = String(item.selected);
      entry.btnEl.dataset.status = item.status;
      if (item.task?.taskId) entry.btnEl.dataset.taskId = item.task.taskId;
      else delete entry.btnEl.dataset.taskId;
      if (!item.task) entry.btnEl.dataset.primaryEmpty = 'true';
      else delete entry.btnEl.dataset.primaryEmpty;

      const accent = typeof item.charObj?.color === 'string' && HEX_COLOR_RE.test(item.charObj.color)
        ? item.charObj.color
        : '#885cf5';
      entry.btnEl.style.setProperty('--rail-accent', accent);
      entry.btnEl.title = item.tooltip;
      entry.btnEl.setAttribute('aria-label', item.tooltip);
      entry.dotEl.dataset.status = item.status;
      if (entry.closeEl) {
        entry.closeEl.title = t('close');
        entry.closeEl.setAttribute('aria-label', t('close'));
      }

      const nextAvatarKey = JSON.stringify({ charObj: item.charObj, petObj: item.petObj });
      if (globalThis.YogiPetRenderer) {
        if (nextAvatarKey !== entry.avatarKey || !entry.ctrl) {
          entry.avatarKey = nextAvatarKey;
          entry.ctrl?.destroy?.();
          entry.ctrl = globalThis.YogiPetRenderer.mountAvatar(entry.avatarEl, {
            character: item.charObj,
            customPet: item.petObj,
            size: 30,
            state: item.status,
            isProOrMax: true,
            interactive: true,
          });
        } else {
          entry.ctrl?.setState?.(item.status);
        }
      }

      orderedNodes.push(entry.wrapEl);
    }

    for (let i = 0; i < orderedNodes.length; i += 1) {
      if (railListEl.children[i] !== orderedNodes[i]) {
        railListEl.insertBefore(orderedNodes[i], railListEl.children[i] || null);
      }
    }

    // Always render visible '+' Multi-Tab button for ALL users (Free, Pro, Max)
    if (multiTabBtn && multiTabBadge) {
      const isPaid = isPaidMultiTabPlan();
      const cap = getMaxConcurrentCap();
      const runningCount = getRunningTasks().length;
      if (!isPaid) {
        multiTabBadge.textContent = t('multiTabFreeBadge');
        multiTabBadge.dataset.tier = 'free';
        delete multiTabBadge.dataset.atCap;
        const tip = t('multiTabFreeTip');
        multiTabBtn.title = tip;
        multiTabBtn.setAttribute('aria-label', tip);
        multiTabBtn.setAttribute('aria-expanded', 'false');
        tabPickerOpen = false;
      } else {
        multiTabBadge.textContent = `${runningCount}/${cap}`;
        multiTabBadge.dataset.tier = 'paid';
        multiTabBadge.dataset.atCap = String(runningCount >= cap);
        const tip = t('multiTabPaidTip', { active: runningCount, cap });
        multiTabBtn.title = tip;
        multiTabBtn.setAttribute('aria-label', tip);
        multiTabBtn.setAttribute('aria-expanded', String(tabPickerOpen));
      }
    }

    renderTabPicker();
  }

  function renderTabPicker() {
    if (!tabPickerEl) return;
    const isPaid = isPaidMultiTabPlan();
    if (!tabPickerOpen || !isPaid) {
      tabPickerEl.hidden = true;
      if (multiTabBtn) multiTabBtn.setAttribute('aria-expanded', 'false');
      return;
    }

    tabPickerEl.hidden = false;
    if (multiTabBtn) multiTabBtn.setAttribute('aria-expanded', 'true');

    const cap = getMaxConcurrentCap();
    const runningCount = getRunningTasks().length;
    const atCap = runningCount >= cap;

    if (tabPickerCapEl) {
      tabPickerCapEl.textContent = `${runningCount}/${cap}`;
      tabPickerCapEl.dataset.atCap = String(atCap);
    }

    if (tabPickerUpsellEl) {
      if (atCap && accountStatus?.plan === 'pro') {
        tabPickerUpsellEl.hidden = false;
        tabPickerUpsellEl.innerHTML = '';
        const msg = document.createElement('div');
        msg.textContent = t('multiTabCapProNotice');
        const upBtn = document.createElement('button');
        upBtn.type = 'button';
        upBtn.className = 'gb-btn gb-btn-sm gb-btn-primary sp-full';
        upBtn.textContent = t('multiTabUpgradeMaxCta');
        upBtn.addEventListener('click', () => {
          tabPickerOpen = false;
          renderTabPicker();
          openUpgradePaywall();
        });
        tabPickerUpsellEl.append(msg, upBtn);
      } else if (atCap && accountStatus?.plan === 'max') {
        tabPickerUpsellEl.hidden = false;
        tabPickerUpsellEl.innerHTML = '';
        const msg = document.createElement('div');
        msg.textContent = t('multiTabCapMaxNotice');
        tabPickerUpsellEl.append(msg);
      } else {
        tabPickerUpsellEl.hidden = true;
        tabPickerUpsellEl.innerHTML = '';
      }
    }

    if (!tabPickerListEl) return;
    tabPickerListEl.innerHTML = '';

    if (!openTabsList.length) {
      const empty = document.createElement('div');
      empty.className = 'sp-tab-picker-empty';
      empty.textContent = t('multiTabNoOtherTabs');
      tabPickerListEl.append(empty);
      return;
    }

    for (const tab of openTabsList) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'sp-tab-picker-item';

      const favWrap = document.createElement('span');
      favWrap.className = 'sp-tab-picker-fav';
      if (tab.favIconUrl && /^https?:\/\//i.test(tab.favIconUrl)) {
        const img = document.createElement('img');
        img.src = tab.favIconUrl;
        img.alt = '';
        img.addEventListener('error', () => {
          favWrap.textContent = '•';
        });
        favWrap.append(img);
      } else {
        favWrap.textContent = '•';
      }

      const meta = document.createElement('span');
      meta.className = 'sp-tab-picker-meta';
      const nameEl = document.createElement('span');
      nameEl.className = 'sp-tab-picker-name';
      nameEl.textContent = tab.title || extractHost(tab.url) || t('brand');
      const hostEl = document.createElement('span');
      hostEl.className = 'sp-tab-picker-host';
      hostEl.textContent = extractHost(tab.url) || tab.url || '';
      meta.append(nameEl, hostEl);

      const existingTask = Object.values(tasksById).find(
        (tk) => tk && (tk.activeTabId === tab.tabId || tk.childTabIds?.includes(tab.tabId))
      );
      const pill = document.createElement('span');
      pill.className = 'sp-tab-picker-pill';
      if (existingTask?.status === 'running') {
        pill.dataset.status = 'running';
        pill.textContent = t('multiTabActiveBadge');
      } else {
        pill.textContent = t('multiTabReadyBadge');
      }

      btn.append(favWrap, meta, pill);
      btn.addEventListener('click', async () => {
        tabPickerOpen = false;
        renderTabPicker();
        await chrome.tabs.update(tab.tabId, { active: true }).catch(() => {});
        activeTab = { id: tab.tabId, title: tab.title, url: tab.url };
        selectedTaskId = existingTask?.taskId || null;
        await refreshActiveTab({ refreshContext: true });
        inputEl?.focus?.();
      });

      tabPickerListEl.append(btn);
    }
  }

  async function loadOpenTabsForPicker() {
    let rawTabs = [];
    try {
      const resp = await chrome.runtime.sendMessage({ type: 'YOGI_LIST_OPEN_TABS' });
      if (resp?.ok && Array.isArray(resp.data)) {
        rawTabs = resp.data;
      } else if (Array.isArray(resp)) {
        rawTabs = resp;
      }
    } catch {}
    if (!rawTabs.length) {
      try {
        const queried = await chrome.tabs.query({ currentWindow: true });
        rawTabs = (queried || []).map((tb) => ({
          tabId: tb.id,
          title: tb.title || '',
          url: tb.url || '',
          favIconUrl: tb.favIconUrl || '',
          active: Boolean(tb.active),
        }));
      } catch {}
    }
    openTabsList = rawTabs
      .map((tb) => ({
        tabId: tb.tabId ?? tb.id,
        title: String(tb.title || '').trim(),
        url: String(tb.url || '').trim(),
        favIconUrl: tb.favIconUrl || '',
        active: Boolean(tb.active || (activeTab?.id && (tb.tabId ?? tb.id) === activeTab.id)),
      }))
      .filter((tb) => Number.isInteger(tb.tabId) && tb.tabId !== activeTab?.id);
    renderTabPicker();
  }

  function renderContextBar(task) {
    const restricted = isRestrictedUrl(activeTab?.url);
    if (contextDot) contextDot.dataset.restricted = String(restricted);
    const isAwaiting = task?.status === 'awaiting_approval';

    if (restricted) {
      if (contextText) contextText.textContent = t('restrictedChip');
      if (inputEl) inputEl.placeholder = isAwaiting ? t('composerPlaceholderReply') : t('composerPlaceholderRestricted');
    } else {
      const host = extractHost(activeTab?.url) || activeTab?.title || '';
      if (contextText) contextText.textContent = activeTab?.title ? `${host} · ${activeTab.title}` : host;
      if (inputEl) inputEl.placeholder = isAwaiting ? t('composerPlaceholderReply') : t('composerPlaceholder');
    }
  }

  function renderPlanCard(planSteps) {
    if (!Array.isArray(planSteps) || !planSteps.length) return null;
    const card = document.createElement('div');
    card.className = 'yogi-plan-card gb-enter';

    const header = document.createElement('div');
    header.className = 'yogi-plan-head';
    header.textContent = t('planCardTitle');

    const list = document.createElement('div');
    list.className = 'yogi-plan-list';

    planSteps.forEach((step, idx) => {
      const row = document.createElement('div');
      row.className = 'yogi-plan-row';
      row.dataset.status = step.status || 'pending';
      row.style.animationDelay = `${idx * 45}ms`;

      const icon = document.createElement('span');
      icon.className = 'yogi-plan-icon';
      if (step.status === 'done') {
        icon.innerHTML = '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>';
      } else if (step.status === 'active') {
        icon.innerHTML = '<span class="yogi-plan-pulse"></span>';
      }

      const text = document.createElement('span');
      text.className = 'yogi-plan-text';
      text.textContent = step.title || '';

      row.append(icon, text);
      list.append(row);
    });

    card.append(header, list);
    return card;
  }

  function renderHistoryDrawer() {
    if (!historyDrawer || !historyList) return;
    historyDrawer.hidden = !historyOpen;
    if (!historyOpen) return;

    historyList.innerHTML = '';
    if (!historyItems.length) {
      const empty = document.createElement('div');
      empty.className = 'sp-history-empty';
      empty.textContent = t('historyEmpty');
      historyList.append(empty);
      return;
    }

    const now = Date.now();
    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);
    const todayMs = startOfToday.getTime();
    const weekMs = now - 7 * 24 * 60 * 60 * 1000;

    const groups = [
      { label: t('historyToday'), items: [] },
      { label: t('historyWeek'), items: [] },
      { label: t('historyEarlier'), items: [] },
    ];

    for (const item of historyItems) {
      const ts = item.updatedAt || item.createdAt || 0;
      if (ts >= todayMs) groups[0].items.push(item);
      else if (ts >= weekMs) groups[1].items.push(item);
      else groups[2].items.push(item);
    }

    for (const grp of groups) {
      if (!grp.items.length) continue;
      const head = document.createElement('div');
      head.className = 'sp-history-group';
      head.textContent = grp.label;
      historyList.append(head);

      for (const item of grp.items) {
        const row = document.createElement('div');
        row.className = 'sp-history-item';

        const meta = document.createElement('div');
        meta.className = 'sp-history-meta';
        const titleEl = document.createElement('div');
        titleEl.className = 'sp-history-title';
        titleEl.textContent = item.title || t('brand');
        const subEl = document.createElement('div');
        subEl.className = 'sp-history-sub';
        subEl.textContent = item.summary || item.tabTitle || '';
        meta.append(titleEl, subEl);

        const acts = document.createElement('div');
        acts.className = 'sp-history-item-acts';

        const renameBtn = document.createElement('button');
        renameBtn.type = 'button';
        renameBtn.className = 'gb-icon-btn';
        renameBtn.title = t('historyRename');
        renameBtn.innerHTML = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 1 1 3 3L7 19l-4 1 1-4Z"/></svg>';
        renameBtn.addEventListener('click', async (e) => {
          e.stopPropagation();
          const next = prompt(t('historyRenamePrompt'), item.title || '');
          if (!next || !next.trim()) return;
          await chrome.runtime.sendMessage({
            type: 'YOGI_HISTORY_RENAME',
            conversationId: item.id,
            title: next.trim(),
          }).catch(() => {});
          loadHistory({ syncRemote: false });
        });

        const delBtn = document.createElement('button');
        delBtn.type = 'button';
        delBtn.className = 'gb-icon-btn';
        delBtn.title = t('historyDelete');
        delBtn.innerHTML = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14H6L5 6"/><path d="M10 11v6M14 11v6"/></svg>';
        delBtn.addEventListener('click', async (e) => {
          e.stopPropagation();
          await chrome.runtime.sendMessage({
            type: 'YOGI_HISTORY_DELETE',
            conversationId: item.id,
          }).catch(() => {});
          loadHistory({ syncRemote: false });
        });

        acts.append(renameBtn, delBtn);
        row.append(meta, acts);

        row.addEventListener('click', async () => {
          const resp = await chrome.runtime.sendMessage({
            type: 'YOGI_HISTORY_REOPEN',
            conversationId: item.id,
            tabId: activeTab?.id,
          }).catch(() => null);
          if (resp?.ok && resp.data?.taskId) {
            tasksById[resp.data.taskId] = resp.data;
            selectedTaskId = resp.data.taskId;
            historyOpen = false;
            render();
            inputEl?.focus?.();
          }
        });

        historyList.append(row);
      }
    }
  }

  async function loadHistory({ syncRemote = false } = {}) {
    try {
      const resp = await chrome.runtime.sendMessage({
        type: 'YOGI_HISTORY_LIST',
        query: historyQuery,
        syncRemote,
      });
      if (resp?.ok && Array.isArray(resp.data)) {
        historyItems = resp.data;
      }
    } catch {}
    renderHistoryDrawer();
  }

  function renderSuggestionButtons(suggBox, suggs) {
    if (!suggBox) return;
    suggBox.innerHTML = '';
    for (const s of suggs) {
      const label = typeof s === 'string' ? s : s.label;
      const promptText = typeof s === 'string' ? s : (s.prompt || s.label);
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'yogi-suggestion';
      btn.textContent = label;
      btn.title = promptText;
      btn.addEventListener('click', () => submitGoal(promptText));
      suggBox.append(btn);
    }
  }

  function render() {
    const task = getSelectedTask();
    const voiceActive = ['connecting', 'listening', 'speaking'].includes(voiceState.state);
    const petState = task?.status || (voiceActive ? 'running' : 'idle');
    applyStaticStrings();
    renderHeaderCharacter(petState);
    renderPlanPill();
    renderTrialBanner();
    renderContextBar(task);
    renderHistoryDrawer();
    renderTeammateRail(task, petState);

    const isSignedIn = accountStatus?.state === 'signed_in';
    const showVoiceWhileLoading = accountStatus === null && voiceActive;
    if (signedOutSection) signedOutSection.hidden = isSignedIn || showVoiceWhileLoading;
    if (timelineEl) timelineEl.hidden = !isSignedIn && !showVoiceWhileLoading;
    if (formEl) formEl.hidden = !isSignedIn && !showVoiceWhileLoading;

    if (!isSignedIn && !showVoiceWhileLoading) {
      emptyAvatarCtrl?.destroy?.();
      emptyAvatarCtrl = null;
      if (timelineEl) {
        delete timelineEl.dataset.emptyShellKey;
        delete timelineEl.dataset.emptySuggKey;
      }
      if (voiceBarEl) voiceBarEl.hidden = true;
      if (statusChip) statusChip.dataset.state = 'approval';
      if (statusText) statusText.textContent = t('popupSignedOut');
      return;
    }

    const badge = computeBadge(task);
    if (statusChip) statusChip.dataset.state = badge.state;
    if (statusText) statusText.textContent = badge.text;

    if (voiceBtn) voiceBtn.dataset.active = String(voiceActive);
    if (voiceBarEl) voiceBarEl.hidden = !voiceActive;
    if (voiceActive) {
      const level = Math.max(0.15, Math.min(1, Number(voiceState.micLevel) || 0.2));
      if (voiceWaveEl) {
        voiceWaveEl.style.opacity = voiceState.muted ? '0.3' : String(0.55 + level * 0.45);
      }
      if (muteVoiceBtn) muteVoiceBtn.textContent = voiceState.muted ? t('voiceUnmute') : t('voiceMute');
      if (voiceBarTextEl) {
        voiceBarTextEl.textContent = voiceState.transcript
          || (voiceState.userTranscript ? `${t('voiceYouSaid')}: ${voiceState.userTranscript}` : '')
          || (voiceState.state === 'connecting' ? t('voiceConnecting') : t('voiceListening'));
      }
    }

    const isRunning = task?.status === 'running';
    if (sendBtn) {
      sendBtn.innerHTML = isRunning
        ? '<svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="6" width="12" height="12" rx="2.5"/></svg>'
        : '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M12 19V5M5 12l7-7 7 7"/></svg>';
      sendBtn.setAttribute('aria-label', isRunning ? t('stop') : t('send'));
    }

    if (!timelineEl) return;

    const messages = [...(task?.messages || []), ...voiceTranscripts];
    const restricted = isRestrictedUrl(activeTab?.url);
    const isProOrMax = isPaidMultiTabPlan();
    const isEmpty = !messages.length && !task?.error && !concurrencyNotice && !voiceState.error;

    if (isEmpty) {
      const suggs = buildContextSuggestions(pageContext, activeTab, locale);
      const emptyShellKey = JSON.stringify({ restricted, locale, character, customPet, isProOrMax });
      const emptySuggKey = JSON.stringify(suggs);
      if (timelineEl.firstElementChild?.classList?.contains('yogi-empty') && timelineEl.dataset.emptyShellKey === emptyShellKey) {
        while (timelineEl.children.length > 1) timelineEl.lastElementChild.remove();
        emptyAvatarCtrl?.setState?.(petState);
        if (timelineEl.dataset.emptySuggKey !== emptySuggKey) {
          timelineEl.dataset.emptySuggKey = emptySuggKey;
          const suggBox = timelineEl.querySelector('.yogi-suggestions');
          renderSuggestionButtons(suggBox, suggs);
        }
      } else {
        emptyAvatarCtrl?.destroy?.();
        emptyAvatarCtrl = null;
        timelineEl.innerHTML = '';
        timelineEl.dataset.emptyShellKey = emptyShellKey;
        timelineEl.dataset.emptySuggKey = emptySuggKey;
        const empty = document.createElement('div');
        empty.className = 'yogi-empty gb-enter';
        empty.innerHTML = `
          <div class="sp-empty-pet" id="spEmptyPet"></div>
          <div class="yogi-empty-title">${restricted ? t('restrictedTitle') : t('panelEmptyTitle')}</div>
          <div class="yogi-empty-sub">${restricted ? t('restrictedSub') : t('panelEmptySub')}</div>
          <div class="yogi-suggestions"></div>
        `;
        const emptyPetEl = empty.querySelector('#spEmptyPet');
        if (globalThis.YogiPetRenderer && emptyPetEl) {
          emptyAvatarCtrl = globalThis.YogiPetRenderer.mountAvatar(emptyPetEl, {
            character: character || {},
            customPet,
            size: 52,
            state: petState,
            isProOrMax,
            interactive: true,
          });
        }
        renderSuggestionButtons(empty.querySelector('.yogi-suggestions'), suggs);
        timelineEl.append(empty);
      }
    } else {
      emptyAvatarCtrl?.destroy?.();
      emptyAvatarCtrl = null;
      delete timelineEl.dataset.emptyShellKey;
      delete timelineEl.dataset.emptySuggKey;
      timelineEl.innerHTML = '';
      const lastUserGoal = [...messages].reverse().find((m) => m.role === 'user')?.text || '';
      messages.forEach((msg, idx) => {
        const b = document.createElement('div');
        b.className = `yogi-bubble gb-enter ${msg.role === 'user' ? 'yogi-bubble-user' : 'yogi-bubble-agent'}`;

        if (msg.role === 'agent' && globalThis.YogiMarkdown) {
          b.appendChild(globalThis.YogiMarkdown.render(msg.text, {
            copyLabel: t('copyBtn'),
            copiedLabel: t('copiedBtn'),
          }));
        } else {
          b.textContent = msg.text;
        }
        timelineEl.append(b);

        if (msg.role === 'agent') {
          const actRow = document.createElement('div');
          actRow.className = 'yogi-bubble-actions';

          const copyBtn = document.createElement('button');
          copyBtn.type = 'button';
          copyBtn.className = 'yogi-bubble-act-btn';
          copyBtn.textContent = t('copyBtn');
          copyBtn.addEventListener('click', async () => {
            try {
              await navigator.clipboard.writeText(msg.text || '');
              copyBtn.textContent = t('copiedBtn');
              setTimeout(() => { copyBtn.textContent = t('copyBtn'); }, 1400);
            } catch {}
          });
          actRow.append(copyBtn);

          if (idx === messages.length - 1 && lastUserGoal && !isRunning) {
            const retryBtn = document.createElement('button');
            retryBtn.type = 'button';
            retryBtn.className = 'yogi-bubble-act-btn';
            retryBtn.textContent = t('retryBtn');
            retryBtn.addEventListener('click', () => submitGoal(lastUserGoal));
            actRow.append(retryBtn);
          }
          timelineEl.append(actRow);
        }

        if (Array.isArray(msg.sources) && msg.sources.length) {
          const srcWrap = document.createElement('div');
          srcWrap.className = 'sp-sources gb-enter';
          for (const src of msg.sources.slice(0, 4)) {
            if (!globalThis.YogiMarkdown?.isSafeUrl(src.url)) continue;
            const a = document.createElement('a');
            a.className = 'sp-source-link';
            a.href = src.url;
            a.target = '_blank';
            a.rel = 'noopener noreferrer';
            a.textContent = src.title || src.url;
            srcWrap.append(a);
          }
          timelineEl.append(srcWrap);
        }
      });
    }

    // Grok Bot Live Plan Card
    const planCard = renderPlanCard(task?.plan);
    if (planCard) timelineEl.append(planCard);

    // Live activity shimmer
    if (isRunning) {
      const live = document.createElement('div');
      live.className = 'yogi-step-live gb-enter';
      live.innerHTML = `<span class="gb-dots"><i></i><i></i><i></i></span><span class="gb-shimmer-text"></span>`;
      live.querySelector('.gb-shimmer-text').textContent = task.liveStatus || t('statusThinking');
      timelineEl.append(live);
    }

    // Interactive ask_user / Needs your OK approval / choice / handoff card WITH inline freeform reply
    if (task?.status === 'awaiting_approval' && task.pendingApproval) {
      const pa = task.pendingApproval;
      const card = document.createElement('div');
      card.className = 'yogi-approval-card gb-enter';
      const badgeLabel = pa.kind === 'handoff' ? t('handoffBadge') : (pa.kind === 'choice' ? t('choiceBadge') : t('needsYourOk'));
      card.innerHTML = `
        <div class="yogi-approval-badge">● ${badgeLabel}</div>
        <div class="yogi-approval-question"></div>
        <div class="yogi-approval-actions"></div>
      `;
      const qEl = card.querySelector('.yogi-approval-question');
      if (globalThis.YogiMarkdown) {
        qEl.appendChild(globalThis.YogiMarkdown.render(pa.question || '', { copyLabel: t('copyBtn'), copiedLabel: t('copiedBtn') }));
      } else {
        qEl.textContent = pa.question;
      }
      const actBox = card.querySelector('.yogi-approval-actions');

      if (Array.isArray(pa.options) && pa.options.length > 0) {
        pa.options.forEach((opt, idx) => {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = `gb-btn gb-btn-sm ${idx === 0 ? 'gb-btn-primary' : 'gb-btn-secondary'}`;
          btn.textContent = opt;
          btn.addEventListener('click', () => {
            chrome.runtime.sendMessage({
              type: 'YOGI_RESOLVE_APPROVAL',
              taskId: task.taskId,
              decision: 'select',
              option: opt,
            }).catch(() => {});
          });
          actBox.append(btn);
        });
      } else {
        const okBtn = document.createElement('button');
        okBtn.type = 'button';
        okBtn.className = 'gb-btn gb-btn-sm gb-btn-primary';
        okBtn.textContent = pa.kind === 'handoff' ? t('handoffDoneBtn') : t('approveBtn');
        okBtn.addEventListener('click', () => {
          chrome.runtime.sendMessage({
            type: 'YOGI_RESOLVE_APPROVAL',
            taskId: task.taskId,
            decision: 'approve',
          }).catch(() => {});
        });

        const noBtn = document.createElement('button');
        noBtn.type = 'button';
        noBtn.className = 'gb-btn gb-btn-sm gb-btn-secondary';
        noBtn.textContent = t('declineBtn');
        noBtn.addEventListener('click', () => {
          chrome.runtime.sendMessage({
            type: 'YOGI_RESOLVE_APPROVAL',
            taskId: task.taskId,
            decision: 'decline',
          }).catch(() => {});
        });
        actBox.append(okBtn, noBtn);
      }

      const replyForm = document.createElement('form');
      replyForm.className = 'yogi-inline-reply';
      replyForm.innerHTML = `
        <input type="text" class="yogi-inline-input" autocomplete="off">
        <button type="submit" class="gb-btn gb-btn-sm gb-btn-primary"></button>
      `;
      const replyInput = replyForm.querySelector('.yogi-inline-input');
      const replyBtn = replyForm.querySelector('button');
      replyInput.placeholder = t('inlineReplyPlaceholder');
      replyBtn.textContent = t('inlineReplySend');
      replyForm.addEventListener('submit', (e) => {
        e.preventDefault();
        const val = replyInput.value.trim();
        if (!val) return;
        chrome.runtime.sendMessage({
          type: 'YOGI_RESOLVE_APPROVAL',
          taskId: task.taskId,
          decision: 'select',
          option: val,
        }).catch(() => {});
      });
      card.append(replyForm);

      timelineEl.append(card);
    }

    // Paused resume card
    if (task?.status === 'paused') {
      const pauseCard = document.createElement('div');
      pauseCard.className = 'yogi-approval-card gb-enter';
      pauseCard.innerHTML = `
        <div class="yogi-approval-question"></div>
        <div class="yogi-approval-actions">
          <button type="button" class="gb-btn gb-btn-sm gb-btn-primary" data-act="resume"></button>
          <button type="button" class="gb-btn gb-btn-sm gb-btn-ghost" data-act="stop"></button>
        </div>
      `;
      pauseCard.querySelector('.yogi-approval-question').textContent = t('pausedByUser');
      pauseCard.querySelector('[data-act="resume"]').textContent = t('resume');
      pauseCard.querySelector('[data-act="stop"]').textContent = t('stop');
      pauseCard.querySelector('[data-act="resume"]').addEventListener('click', () => {
        chrome.runtime.sendMessage({ type: 'YOGI_RESUME_TASK', taskId: task.taskId }).catch(() => {});
      });
      pauseCard.querySelector('[data-act="stop"]').addEventListener('click', () => {
        chrome.runtime.sendMessage({ type: 'YOGI_STOP_TASK', taskId: task.taskId }).catch(() => {});
      });
      timelineEl.append(pauseCard);
    }

    // Concurrency notice card (Free 1-tab / Pro 2-tab / Max 6-tab)
    if (concurrencyNotice) {
      const up = document.createElement('div');
      up.className = 'sp-upsell-card gb-enter';
      up.innerHTML = `
        <div class="yogi-approval-question"></div>
        <div class="yogi-approval-actions"></div>
      `;
      up.querySelector('.yogi-approval-question').textContent = concurrencyNotice.message;
      const box = up.querySelector('.yogi-approval-actions');

      if (concurrencyNotice.runningTaskId) {
        const viewBtn = document.createElement('button');
        viewBtn.type = 'button';
        viewBtn.className = 'gb-btn gb-btn-sm gb-btn-secondary';
        viewBtn.textContent = t('switchToRunningBtn');
        viewBtn.addEventListener('click', () => {
          const runningTk = tasksById[concurrencyNotice.runningTaskId];
          selectedTaskId = concurrencyNotice.runningTaskId;
          concurrencyNotice = null;
          if (runningTk?.activeTabId) {
            chrome.tabs.update(runningTk.activeTabId, { active: true }).catch(() => {});
          }
          render();
        });
        box.append(viewBtn);
      }
      if (accountStatus?.plan !== 'max') {
        const proBtn = document.createElement('button');
        proBtn.type = 'button';
        proBtn.className = 'gb-btn gb-btn-sm gb-btn-primary';
        proBtn.textContent = t('upgradeProCta');
        proBtn.addEventListener('click', openUpgradePaywall);
        box.append(proBtn);
      }
      timelineEl.append(up);
    }

    // Errors
    const errText = task?.error || (voiceState.state === 'error' ? voiceState.error : '');
    if (errText) {
      const errBox = document.createElement('div');
      errBox.className = 'yogi-bubble-error gb-enter';
      errBox.textContent = errText;
      timelineEl.append(errBox);
    }

    timelineEl.scrollTop = timelineEl.scrollHeight;
  }

  async function refreshPageContext(tabObj = activeTab) {
    const seq = ++pageContextSeq;
    if (!tabObj?.id || isRestrictedUrl(tabObj.url)) {
      pageContext = null;
      render();
      return;
    }
    try {
      const resp = await chrome.runtime.sendMessage({
        type: 'YOGI_GET_PAGE_CONTEXT',
        tabId: tabObj.id,
      }).catch(() => null);
      if (seq !== pageContextSeq) return;
      const ctx = resp?.ok
        ? resp.data
        : (resp && typeof resp === 'object' && (
            'url' in resp || 'hasVideo' in resp || 'hasCanvas' in resp ||
            'hasPricePattern' in resp || 'hasTable' in resp || 'hasFormInputs' in resp
          )
          ? resp
          : null);
      pageContext = ctx || null;
    } catch {
      if (seq !== pageContextSeq) return;
      pageContext = null;
    }
    render();
  }

  async function refreshActiveTab({ refreshContext = false } = {}) {
    const prevTabId = activeTab?.id;
    const prevUrl = activeTab?.url;
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      activeTab = tab || null;
      if (activeTab?.id) {
        const matching = Object.values(tasksById).find(
          (tk) => tk.activeTabId === activeTab.id || tk.childTabIds?.includes(activeTab.id)
        );
        if (matching) selectedTaskId = matching.taskId;
        else if (selectedTaskId && tasksById[selectedTaskId]?.activeTabId !== activeTab.id) {
          selectedTaskId = null;
        }
      }
    } catch {}
    const tabChanged = activeTab?.id !== prevTabId || activeTab?.url !== prevUrl;
    if (tabChanged) {
      pageContext = null;
    }
    render();
    if (refreshContext || tabChanged) {
      await refreshPageContext(activeTab);
    }
  }

  async function refreshTasks() {
    try {
      const resp = await chrome.runtime.sendMessage({ type: 'YOGI_GET_ALL_TASKS' });
      if (resp?.ok && resp.data) {
        tasksById = resp.data;
        if (selectedTaskId && !tasksById[selectedTaskId]) selectedTaskId = null;
      }
    } catch {}
    render();
  }

  async function refreshStatus() {
    try {
      const resp = await chrome.runtime.sendMessage({ type: 'YOGI_GET_STATUS' });
      accountStatus = resp?.ok ? resp.data : { state: 'signed_out' };
      const isProOrMax = accountStatus?.state === 'signed_in' && (accountStatus.plan === 'pro' || accountStatus.plan === 'max');
      chrome.storage?.local?.set({ yogiPlanIsPaid: isProOrMax }).catch(() => {});
    } catch {
      accountStatus = { state: 'signed_out' };
    }
    render();
  }

  async function refreshVoiceState() {
    try {
      const resp = await chrome.runtime.sendMessage({ type: 'YOGI_GET_VOICE_STATE' });
      if (resp?.ok && resp.data) {
        const d = resp.data;
        if (d.state && d.state !== 'idle') {
          voiceState = {
            ...voiceState,
            state: d.state,
            muted: Boolean(d.muted),
            error: d.error || '',
          };
        } else if (d.error) {
          voiceState = {
            ...voiceState,
            state: 'error',
            muted: false,
            error: d.error,
          };
        }
      }
    } catch {}
    render();
  }

  async function submitGoal(goal) {
    concurrencyNotice = null;
    voiceTranscripts = [];
    tabPickerOpen = false;
    if (!activeTab?.id) await refreshActiveTab();
    if (!activeTab?.id) return;

    // Strict Free 2nd-Tab Paywall Trigger (client-side guard before dispatch)
    const isFreePlan = !isPaidMultiTabPlan();
    const runningOtherTab = Object.values(tasksById).find(
      (tk) => tk && tk.status === 'running' && tk.activeTabId && tk.activeTabId !== activeTab.id
    );
    if (isFreePlan && runningOtherTab) {
      concurrencyNotice = {
        message: t('concurrencyUpsellFree'),
        runningTaskId: runningOtherTab.taskId,
      };
      render();
      openUpgradePaywall();
      return;
    }

    const resp = await chrome.runtime.sendMessage({
      type: 'YOGI_START_TASK',
      tabId: activeTab.id,
      goal,
      fromSidePanel: true,
    }).catch((err) => ({ ok: false, error: err?.message }));

    if (!resp?.ok) {
      if (resp?.code === 'concurrency_limit') {
        const running = Object.values(tasksById).find((tk) => tk.status === 'running');
        const freeUser = !isPaidMultiTabPlan();
        concurrencyNotice = {
          message: resp.error || (freeUser ? t('concurrencyUpsellFree') : t('concurrencyUpsellPro')),
          runningTaskId: running?.taskId || null,
        };
        render();
        if (freeUser || resp.plan === 'free') {
          openUpgradePaywall();
        }
        return;
      }
      if (resp?.code === 'login') {
        accountStatus = { state: 'signed_out' };
        render();
        return;
      }
      const fallbackId = selectedTaskId || 'err-local';
      tasksById[fallbackId] = {
        ...(tasksById[fallbackId] || {}),
        taskId: fallbackId,
        activeTabId: activeTab.id,
        status: 'error',
        messages: [...(tasksById[fallbackId]?.messages || []), { role: 'user', text: goal }],
        error: resp?.error || '요청을 시작하지 못했어요.',
      };
      selectedTaskId = fallbackId;
      render();
      return;
    }

    if (resp.data?.taskId) {
      tasksById[resp.data.taskId] = resp.data;
      selectedTaskId = resp.data.taskId;
    }
    render();
  }

  // ==================== Event Bindings ====================
  multiTabBtn?.addEventListener('click', async () => {
    if (!isPaidMultiTabPlan()) {
      tabPickerOpen = false;
      renderTabPicker();
      openUpgradePaywall();
      return;
    }
    tabPickerOpen = !tabPickerOpen;
    if (tabPickerOpen) {
      historyOpen = false;
      renderHistoryDrawer();
      renderTabPicker();
      await loadOpenTabsForPicker();
    } else {
      renderTabPicker();
    }
  });

  tabPickerCloseBtn?.addEventListener('click', () => {
    tabPickerOpen = false;
    renderTabPicker();
  });

  openNewTabBtn?.addEventListener('click', async () => {
    tabPickerOpen = false;
    renderTabPicker();
    const created = await chrome.tabs.create({ active: true }).catch(() => null);
    selectedTaskId = null;
    if (created?.id) {
      activeTab = created;
    }
    await refreshActiveTab({ refreshContext: true });
    inputEl?.focus?.();
  });

  document.addEventListener('click', (e) => {
    if (!tabPickerOpen) return;
    if (tabPickerEl?.contains(e.target) || multiTabBtn?.contains(e.target)) return;
    tabPickerOpen = false;
    renderTabPicker();
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && tabPickerOpen) {
      tabPickerOpen = false;
      renderTabPicker();
    }
  });

  avatarBtn?.addEventListener('click', () => {
    chrome.runtime.sendMessage({ type: 'YOGI_OPEN_SETTINGS', section: 'character-studio' }).catch(() => {
      chrome.runtime.openOptionsPage();
    });
  });

  planBtn?.addEventListener('click', () => {
    if (accountStatus?.state === 'signed_in' && !accountStatus.isPaid) {
      openUpgradePaywall();
    } else {
      chrome.runtime.openOptionsPage();
    }
  });

  settingsBtn?.addEventListener('click', () => chrome.runtime.openOptionsPage());

  historyBtn?.addEventListener('click', () => {
    tabPickerOpen = false;
    renderTabPicker();
    historyOpen = !historyOpen;
    renderHistoryDrawer();
    if (historyOpen) {
      loadHistory({ syncRemote: true });
      setTimeout(() => historySearch?.focus?.(), 60);
    }
  });

  historyCloseBtn?.addEventListener('click', () => {
    historyOpen = false;
    renderHistoryDrawer();
  });

  historySearch?.addEventListener('input', () => {
    historyQuery = historySearch.value;
    loadHistory({ syncRemote: false });
  });

  newTaskBtn?.addEventListener('click', async () => {
    concurrencyNotice = null;
    voiceTranscripts = [];
    historyOpen = false;
    tabPickerOpen = false;
    const current = getSelectedTask();
    if (current) {
      await chrome.runtime.sendMessage({
        type: 'YOGI_CLEAR_CHAT',
        taskId: current.taskId,
        tabId: current.activeTabId,
      }).catch(() => {});
    }
    selectedTaskId = null;
    await refreshTasks();
    inputEl?.focus?.();
  });

  signInBtn?.addEventListener('click', async () => {
    if (signInErr) signInErr.hidden = true;
    signInBtn.disabled = true;
    try {
      const resp = await chrome.runtime.sendMessage({ type: 'YOGI_SIGN_IN' });
      if (!resp?.ok) throw new Error(resp?.error || 'Google 로그인을 완료하지 못했어요.');
      accountStatus = resp.data;
      const isProOrMax = accountStatus?.state === 'signed_in' && (accountStatus.plan === 'pro' || accountStatus.plan === 'max');
      chrome.storage?.local?.set({ yogiPlanIsPaid: isProOrMax }).catch(() => {});
      render();
    } catch (err) {
      if (signInErr) {
        signInErr.textContent = err?.message || 'Google 로그인을 완료하지 못했어요.';
        signInErr.hidden = false;
      }
    } finally {
      signInBtn.disabled = false;
    }
  });

  formEl?.addEventListener('submit', (e) => {
    e.preventDefault();
    const task = getSelectedTask();
    if (task?.status === 'running') {
      chrome.runtime.sendMessage({ type: 'YOGI_STOP_TASK', taskId: task.taskId }).catch(() => {});
      return;
    }
    const goal = inputEl.value.trim();
    if (!goal) return;
    inputEl.value = '';

    // Route bottom composer reply directly into awaiting ask_user / approval task!
    if (task?.status === 'awaiting_approval' && task.pendingApproval) {
      chrome.runtime.sendMessage({
        type: 'YOGI_RESOLVE_APPROVAL',
        taskId: task.taskId,
        decision: 'select',
        option: goal,
      }).catch(() => {});
      return;
    }

    submitGoal(goal);
  });

  voiceBtn?.addEventListener('click', async () => {
    if (['connecting', 'listening', 'speaking'].includes(voiceState.state)) {
      voiceState = { state: 'idle', transcript: '', userTranscript: '', error: '', muted: false, micLevel: 0 };
      render();
      chrome.runtime.sendMessage({ type: 'YOGI_VOICE_STOP' }).catch(() => {});
      return;
    }
    if (!activeTab?.id) await refreshActiveTab();
    voiceState = { state: 'connecting', transcript: '', userTranscript: '', error: '', muted: false, micLevel: 0 };
    render();
    const resp = await chrome.runtime.sendMessage({
      type: 'YOGI_VOICE_START',
      tabId: activeTab?.id,
    }).catch((err) => ({ ok: false, error: err?.message }));
    if (!resp?.ok) {
      voiceState = { state: 'error', transcript: '', userTranscript: '', error: resp?.error || t('voiceUnavailable'), muted: false, micLevel: 0 };
    } else if (voiceState.state === 'connecting') {
      voiceState = { state: 'listening', transcript: '', userTranscript: '', error: '', muted: false, micLevel: 0 };
    }
    render();
  });

  muteVoiceBtn?.addEventListener('click', async () => {
    const nextMuted = !voiceState.muted;
    const resp = await chrome.runtime.sendMessage({ type: 'YOGI_VOICE_MUTE', muted: nextMuted }).catch(() => null);
    if (resp?.ok) {
      voiceState.muted = resp.muted;
      render();
    }
  });

  stopVoiceBtn?.addEventListener('click', () => {
    voiceState = { state: 'idle', transcript: '', userTranscript: '', error: '', muted: false, micLevel: 0 };
    render();
    chrome.runtime.sendMessage({ type: 'YOGI_VOICE_STOP' }).catch(() => {});
  });

  // Live broadcasts from background orchestrator & voice
  chrome?.runtime?.onMessage?.addListener((msg) => {
    if (!msg || typeof msg.type !== 'string') return;
    if (msg.type === 'YOGI_TASKS_UPDATED') {
      tasksById = msg.tasksById || {};
      if (msg.focusTaskId && tasksById[msg.focusTaskId]) {
        selectedTaskId = msg.focusTaskId;
      } else if (selectedTaskId && !tasksById[selectedTaskId]) {
        selectedTaskId = null;
      }
      render();
      if (msg.focusTaskId && tasksById[msg.focusTaskId]?.status === 'done') {
        refreshStatus();
      }
    }
    if (msg.type === 'YOGI_VOICE_EVENT') {
      if (msg.state === 'ended') {
        voiceState = { state: 'idle', transcript: '', userTranscript: '', error: '', muted: false, micLevel: 0 };
      } else {
        voiceState = {
          state: msg.state || voiceState.state,
          transcript: msg.transcript !== undefined ? msg.transcript : voiceState.transcript,
          userTranscript: msg.userTranscript || voiceState.userTranscript,
          muted: msg.muted !== undefined ? Boolean(msg.muted) : voiceState.muted,
          micLevel: msg.micLevel !== undefined ? Number(msg.micLevel) : voiceState.micLevel,
          error: msg.error || '',
        };
        if (msg.userTranscript) {
          voiceTranscripts.push({ role: 'user', text: msg.userTranscript });
          if (voiceTranscripts.length > 16) voiceTranscripts = voiceTranscripts.slice(-16);
        }
        if (msg.assistantTranscriptDone) {
          voiceTranscripts.push({ role: 'agent', text: msg.assistantTranscriptDone });
          if (voiceTranscripts.length > 16) voiceTranscripts = voiceTranscripts.slice(-16);
        }
      }
      render();
    }
  });

  chrome?.tabs?.onActivated?.addListener(() => {
    refreshActiveTab({ refreshContext: true });
    if (tabPickerOpen) loadOpenTabsForPicker();
  });

  chrome?.tabs?.onUpdated?.addListener((tabId, info) => {
    if (activeTab?.id === tabId && (info.url || info.title || info.status === 'complete')) {
      refreshActiveTab({ refreshContext: Boolean(info.url || info.status === 'complete') });
    }
  });

  chrome?.storage?.onChanged?.addListener((changes, area) => {
    if (area === 'sync') {
      if (changes.theme?.newValue) document.documentElement.dataset.theme = changes.theme.newValue;
      if (changes.locale?.newValue) {
        locale = changes.locale.newValue;
        render();
      }
      if (changes.yogiCharacter) {
        character = changes.yogiCharacter.newValue || null;
        render();
      }
    } else if (area === 'local' && changes.yogiActiveCustomPet) {
      customPet = changes.yogiActiveCustomPet.newValue || null;
      render();
    }
  });

  window.addEventListener('unload', () => {
    closingFromToggle = true;
    if (portReconnectTimer) {
      clearTimeout(portReconnectTimer);
      portReconnectTimer = null;
    }
    try { spPort?.disconnect?.(); } catch {}
  });

  (async function init() {
    connectSidePanelPort();
    renderHeaderCharacter('idle');
    locale = i18n ? await i18n.getLocale() : 'ko';
    try {
      const [sync, local] = await Promise.all([
        chrome.storage.sync.get(['theme', 'yogiCharacter']),
        chrome.storage.local.get(['yogiActiveCustomPet']),
      ]);
      document.documentElement.dataset.theme = sync?.theme || 'system';
      character = sync?.yogiCharacter || null;
      customPet = local?.yogiActiveCustomPet || null;
    } catch {}
    renderHeaderCharacter('idle');
    await Promise.all([
      refreshActiveTab({ refreshContext: true }),
      refreshStatus(),
      refreshTasks(),
      refreshVoiceState(),
    ]);
  })();
})();
