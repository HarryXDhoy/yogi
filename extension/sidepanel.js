// Yogi v2.4 Grok-Bot Side Panel Controller
// Features:
// - Persistent Grok-Bot Left Vertical Teammate Rail (58px) backed by YOGI_TEAMMATES_LIST/CREATE/UPDATE/DELETE
// - Create/Edit Teammate Drawer (#spTeammateCreator) with 1-click quick templates, 6 shapes, Pro colors, eyes & accessories
// - HeyClicky Background Mode Toggle (#spBgModeBtn), live Background Working chip + View Tab, Free 1/day paywall trigger
// - Generated Image & File Artifact Cards (PNG preview + Save PNG, file badge + Download via YOGI_DOWNLOAD_DATA_URL)
// - Legacy ₩4,900 Pro Next-Cycle Upgrade Banner (#spLegacyUpgradeSlot) & YOGI_PAYWALL_REQUIRED contextual paywall
// - Context-Aware Dynamic Empty-State Suggestions, Safe Markdown, History Drawer, Live Voice bar, and Superwall paywall
(() => {
  const i18n = globalThis.YogiI18n;
  let locale = 'ko';
  let accountStatus = null;
  let activeTab = null;
  let pageContext = null;
  let pageContextSeq = 0;
  let tasksById = {};
  let selectedTaskId = null;
  let teammates = [];
  let teammatesCap = 1;
  let selectedTeammateId = 'tm_default';
  let bgModeExplicit = false;
  let legacyUpgradeDismissed = false;
  let voiceState = { state: 'idle', transcript: '', userTranscript: '', error: '', muted: false, micLevel: 0 };
  let voiceTranscripts = [];
  let concurrencyNotice = null;
  let quotaLimitNotice = null;
  let historyOpen = false;
  let historyItems = [];
  let historyQuery = '';
  let tmCreatorOpen = false;
  let tmCreatorMode = 'create'; // 'create' | 'edit'
  let tmEditingId = null;
  let tmSelectedTpl = '';
  let tmErrorText = '';
  let tmSubmitting = false;
  let tmDraft = {
    name: '',
    role: '',
    instructions: '',
    shape: 'clover',
    color: '#4fbba8',
    eyes: 'happy',
    accessory: 'none',
  };
  let tmPreviewCtrl = null;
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
  let railCollapsed = true;
  let railManualPref = null; // null = auto-hide at <=1 teammate; boolean = explicit user/stored override
  let wakeWordState = { enabled: false, state: 'off', error: '' };
  let confettiEnabled = true;
  let turboMode = false;
  let firstUseGuide = null;
  let tmRowsBuiltKey = '';
  let pendingAttachments = [];
  let attachmentError = '';
  let attachmentErrorTimer = null;
  let liveTimerInterval = null;
  let liveOrbCtrl = null;
  let dragDepth = 0;
  const mountedLiveTaskIds = new Set();
  const railAvatarCache = new Map(); // teammateId -> { wrapEl, btnEl, avatarEl, dotEl, editEl, avatarKey, ctrl, teammate }

  const shellEl = document.querySelector?.('.sp-shell') || null;
  const teammateRail = document.getElementById('spTeammateRail');
  const railToggleBtn = document.getElementById('spRailToggleBtn');
  const railCountBadge = document.getElementById('spRailCountBadge');
  const railListEl = document.getElementById('spRailList');
  const multiTabBtn = document.getElementById('spMultiTabBtn');
  const multiTabBadge = document.getElementById('spMultiTabBadge');

  const tmCreatorEl = document.getElementById('spTeammateCreator');
  const tmCreatorTitle = document.getElementById('spTmCreatorTitle');
  const tmCloseBtn = document.getElementById('spTmCloseBtn');
  const tmPreviewOrb = document.getElementById('spTmPreviewOrb');
  const tmPreviewName = document.getElementById('spTmPreviewName');
  const tmPreviewRole = document.getElementById('spTmPreviewRole');
  const tmTemplatesWrap = document.getElementById('spTmTemplatesWrap');
  const tmTemplatesRow = document.getElementById('spTmTemplatesRow');
  const tmNameInput = document.getElementById('spTmNameInput');
  const tmRoleInput = document.getElementById('spTmRoleInput');
  const tmInstructionsInput = document.getElementById('spTmInstructionsInput');
  const tmShapeRow = document.getElementById('spTmShapeRow');
  const tmColorRow = document.getElementById('spTmColorRow');
  const tmEyesRow = document.getElementById('spTmEyesRow');
  const tmAccRow = document.getElementById('spTmAccRow');
  const tmErrorEl = document.getElementById('spTmError');
  const tmDeleteBtn = document.getElementById('spTmDeleteBtn');
  const tmSubmitBtn = document.getElementById('spTmSubmitBtn');

  const avatarBtn = document.getElementById('spAvatarBtn');
  const presenceDot = document.getElementById('spPresenceDot');
  const signInOrb = document.getElementById('spSignInOrb');
  const brandTitle = document.getElementById('spBrandTitle');
  const contactSub = document.getElementById('spContactSub');
  const roleChip = document.getElementById('spRoleChip');
  const statusChip = document.getElementById('spStatusChip');
  const statusText = document.getElementById('spStatusText');
  const turboPill = document.getElementById('spTurboPill');
  const planBtn = document.getElementById('spPlanBtn');
  const historyBtn = document.getElementById('spHistoryBtn');
  const newTaskBtn = document.getElementById('spNewTaskBtn');
  const feedbackBtn = document.getElementById('spFeedbackBtn');
  const settingsBtn = document.getElementById('spSettingsBtn');
  const dynamicIslandEl = document.getElementById('spDynamicIsland');
  const islandLabelEl = document.getElementById('spIslandLabel');
  const islandStepEl = document.getElementById('spIslandStep');
  const islandViewTabBtn = document.getElementById('spIslandViewTabBtn');
  const islandStopBtn = document.getElementById('spIslandStopBtn');
  const trialBannerSlot = document.getElementById('spTrialBannerSlot');
  const legacyUpgradeSlot = document.getElementById('spLegacyUpgradeSlot');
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
  const chatStageEl = document.getElementById('spChatStage');
  const timelineEl = document.getElementById('spTimeline');
  const dropOverlayEl = document.getElementById('spDropOverlay');
  const voiceBarEl = document.getElementById('spVoiceBar');
  const voiceWaveEl = document.getElementById('spVoiceWave');
  const voiceBarTextEl = document.getElementById('spVoiceBarText');
  const muteVoiceBtn = document.getElementById('spMuteVoiceBtn');
  const stopVoiceBtn = document.getElementById('spStopVoiceBtn');
  const formEl = document.getElementById('spForm');
  const bgModeBtn = document.getElementById('spBgModeBtn');
  const bgModeLabel = document.getElementById('spBgModeLabel');
  const wakeWordBtn = document.getElementById('spWakeWordBtn');
  const wakeWordLabel = document.getElementById('spWakeWordLabel');
  const bgQuotaHint = document.getElementById('spBgQuotaHint');
  const guideBannerEl = document.getElementById('spGuideBanner');
  const guideTitleEl = document.getElementById('spGuideTitle');
  const guideBodyEl = document.getElementById('spGuideBody');
  const guideChipsEl = document.getElementById('spGuideChips');
  const guideSkipBtn = document.getElementById('spGuideSkipBtn');
  const attachmentBarEl = document.getElementById('spAttachmentBar');
  const attachmentErrorEl = document.getElementById('spAttachmentError');
  const attachBtn = document.getElementById('spAttachBtn');
  const fileInputEl = document.getElementById('spFileInput');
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

  function tSafe(key, fallback = '', vars = null) {
    if (i18n?.t) {
      const val = i18n.t(locale, key, vars);
      if (val && val !== key) return val;
    }
    let out = fallback || key;
    if (vars && typeof vars === 'object') {
      for (const [k, v] of Object.entries(vars)) {
        out = out.replaceAll(`{${k}}`, String(v));
      }
    }
    return out;
  }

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

  const TEAMMATE_SLOT_DEFAULTS = Object.freeze([
    { shape: 'clover', color: '#4fbba8', eyes: 'happy', accessory: 'none', nameKo: '리서치 요기', nameEn: 'Research Yogi' },
    { shape: 'squircle', color: '#4080ff', eyes: 'classic', accessory: 'none', nameKo: '정리 요기', nameEn: 'Docs Yogi' },
    { shape: 'bean', color: '#f97316', eyes: 'wink', accessory: 'none', nameKo: '쇼핑 요기', nameEn: 'Shop Yogi' },
    { shape: 'orb', color: '#ef4444', eyes: 'star', accessory: 'none', nameKo: '크리에이터 요기', nameEn: 'Creative Yogi' },
    { shape: 'dome', color: '#f59e0b', eyes: 'classic', accessory: 'none', nameKo: '데이터 요기', nameEn: 'Data Yogi' },
  ]);

  const TEAMMATE_QUICK_TEMPLATES = Object.freeze([
    {
      id: 'research',
      labelKey: 'teammateTplResearch',
      labelKo: '리서치',
      labelEn: 'Research',
      nameKo: '리서치 요기',
      nameEn: 'Research Yogi',
      roleKo: '웹 조사 · 비교 표',
      roleEn: 'Web research & tables',
      instructionsKo: '여러 출처를 교차 확인하고 핵심 근거와 링크를 깔끔한 표로 정리해줘.',
      instructionsEn: 'Cross-check multiple sources and summarize key findings with links in a clean table.',
      shape: 'clover',
      color: '#4fbba8',
      eyes: 'happy',
      accessory: 'glasses',
    },
    {
      id: 'docs',
      labelKey: 'teammateTplDocs',
      labelKo: '자료 정리',
      labelEn: 'Docs & Notes',
      nameKo: '정리 요기',
      nameEn: 'Docs Yogi',
      roleKo: '문서 · 요약 · 초안',
      roleEn: 'Notes & clean drafts',
      instructionsKo: '긴 글과 웹 문서를 핵심 요약과 바로 쓸 수 있는 깔끔한 초안으로 정리해줘.',
      instructionsEn: 'Distill long articles and docs into concise takeaways and ready-to-use drafts.',
      shape: 'squircle',
      color: '#4080ff',
      eyes: 'classic',
      accessory: 'none',
    },
    {
      id: 'shopping',
      labelKey: 'teammateTplShop',
      labelKo: '쇼핑 비교',
      labelEn: 'Shopping',
      nameKo: '쇼핑 요기',
      nameEn: 'Shop Yogi',
      roleKo: '가격 · 리뷰 비교',
      roleEn: 'Price & review compare',
      instructionsKo: '가격·옵션·배송비·실사용 리뷰 장단점을 객관적으로 비교해줘.',
      instructionsEn: 'Compare prices, options, shipping, and real buyer pros and cons objectively.',
      shape: 'bean',
      color: '#f97316',
      eyes: 'wink',
      accessory: 'sparkles',
    },
    {
      id: 'media',
      labelKey: 'teammateTplMedia',
      labelKo: '이미지·문서',
      labelEn: 'Images & Files',
      nameKo: '크리에이터 요기',
      nameEn: 'Creator Yogi',
      roleKo: '이미지 · 엑셀 · PDF',
      roleEn: 'Images, Excel & PDF',
      instructionsKo: '요청에 맞는 이미지와 엑셀·PDF·마크다운 파일을 깔끔한 구조로 만들어 줘.',
      instructionsEn: 'Create polished images, spreadsheets, PDFs, and structured downloadable files.',
      shape: 'orb',
      color: '#ef4444',
      eyes: 'star',
      accessory: 'halo',
    },
  ]);

  function isPaidMultiTabPlan() {
    return accountStatus?.plan === 'pro' || accountStatus?.plan === 'max';
  }

  function getTeammatesCap() {
    if (accountStatus?.plan === 'max') return 6;
    if (accountStatus?.plan === 'pro') return 2;
    if (accountStatus?.state === 'signed_in') return 1;
    return teammatesCap > 1 ? teammatesCap : 1;
  }

  function isFreeBgLimitReached() {
    if (isPaidMultiTabPlan()) return false;
    const q = accountStatus?.quotas;
    if (!q) return false;
    const limit = Number(q.backgroundDailyLimit);
    const used = Number(q.backgroundUsedToday ?? q.backgroundTasksUsedToday ?? 0);
    return Number.isFinite(limit) && limit > 0 && used >= limit;
  }

  function formatFileSize(bytes) {
    const n = Number(bytes);
    if (!Number.isFinite(n) || n <= 0) return '';
    if (n < 1024) return `${n} B`;
    if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
    return `${(n / (1024 * 1024)).toFixed(2)} MB`;
  }

  function focusTab(tabId, windowId = null) {
    if (!Number.isInteger(tabId)) return Promise.resolve();
    return chrome.runtime.sendMessage({
      type: 'YOGI_FOCUS_TAB',
      tabId,
      windowId: Number.isInteger(windowId) ? windowId : undefined,
    }).catch(() => chrome.tabs.update(tabId, { active: true }).catch(() => {}));
  }

  function getEffectiveTeammates() {
    const primaryName = (typeof character?.name === 'string' && character.name.trim())
      ? character.name.trim()
      : t('brand');
    if (Array.isArray(teammates) && teammates.length > 0) {
      return teammates.map((tm) => {
        if (!tm?.isDefault) return tm;
        return {
          ...tm,
          name: (typeof character?.name === 'string' && character.name.trim())
            ? character.name.trim()
            : (tm.name || t('brand')),
          shape: character?.shape || tm.shape || 'cursor',
          color: character?.color || tm.color || '#885cf5',
          eyes: character?.eyes || tm.eyes || 'classic',
          accessory: character?.accessory !== undefined ? character.accessory : (tm.accessory || 'none'),
        };
      });
    }
    return [{
      id: 'tm_default',
      slot: 0,
      name: primaryName,
      role: '',
      instructions: '',
      shape: character?.shape || 'cursor',
      color: character?.color || '#885cf5',
      eyes: character?.eyes || 'classic',
      accessory: character?.accessory || 'none',
      isDefault: true,
      lastTaskId: null,
      lastTabId: null,
    }];
  }

  function getSelectedTeammate() {
    const list = getEffectiveTeammates();
    const match = list.find((tm) => tm.id === selectedTeammateId);
    if (match) return match;
    const fallback = list.find((tm) => tm.isDefault) || list[0];
    selectedTeammateId = fallback.id;
    return fallback;
  }

  let cachedPlanIsPaid = false;

  function buildTeammateRenderSpec(tm) {
    const isProOrMax = isPaidMultiTabPlan() || (accountStatus?.state !== 'signed_in' && cachedPlanIsPaid);
    if (!tm || tm.isDefault) {
      return {
        charObj: {
          ...(character || {}),
          shape: tm?.shape || character?.shape || 'cursor',
          color: tm?.color || character?.color || '#885cf5',
          eyes: tm?.eyes || character?.eyes || 'classic',
          accessory: tm?.accessory !== undefined ? tm.accessory : (character?.accessory || 'none'),
        },
        petObj: customPet,
        isProOrMax,
      };
    }
    return {
      charObj: {
        name: tm.name || '',
        shape: tm.shape || 'clover',
        color: tm.color || '#4fbba8',
        eyes: tm.eyes || 'happy',
        accessory: tm.accessory || 'none',
        useCustomPet: false,
        customPetId: null,
      },
      petObj: null,
      isProOrMax: true,
    };
  }

  function taskBelongsToTeammate(task, tm) {
    if (!task || !tm) return false;
    if (task.teammateId && task.teammateId === tm.id) return true;
    if (task.teammate?.id && task.teammate.id === tm.id) return true;
    if (tm.isDefault) {
      const hasSecondaryId = Boolean(task.teammateId && task.teammateId !== tm.id);
      const hasSecondarySlot = Number.isInteger(task.teammate?.slot) && task.teammate.slot > 0;
      if (!hasSecondaryId && !hasSecondarySlot) return true;
    }
    return false;
  }

  function getTaskForTeammate(tm) {
    if (!tm) return null;
    const matching = Object.values(tasksById).filter((tk) => taskBelongsToTeammate(tk, tm));
    if (!matching.length) return null;

    if (tm.id === selectedTeammateId && selectedTaskId) {
      const explicit = matching.find((tk) => tk.taskId === selectedTaskId);
      if (explicit) return explicit;
    }
    const active = matching.find((tk) => tk.status === 'running' || tk.status === 'awaiting_approval');
    if (active) return active;
    if (tm.lastTaskId) {
      const byLast = matching.find((tk) => tk.taskId === tm.lastTaskId);
      if (byLast) return byLast;
    }
    matching.sort((a, b) => (b.updatedAt || b.createdAt || 0) - (a.updatedAt || a.createdAt || 0));
    return matching[0] || null;
  }

  function renderHeaderCharacter(status = 'idle') {
    const selectedTm = getSelectedTeammate();
    const { charObj, petObj, isProOrMax } = buildTeammateRenderSpec(selectedTm);
    if (brandTitle) brandTitle.textContent = selectedTm.name || t('brand');
    if (roleChip) {
      const roleText = String(selectedTm.role || '').trim();
      roleChip.textContent = roleText;
      roleChip.title = roleText;
      roleChip.hidden = !roleText;
    }
    if (avatarBtn) {
      avatarBtn.title = selectedTm.isDefault ? t('studioTitle') : t('teammateEditBtnTitle');
      avatarBtn.setAttribute('aria-label', avatarBtn.title);
    }
    if (globalThis.YogiPetRenderer && avatarBtn) {
      const key = JSON.stringify({ id: selectedTm.id, charObj, petObj, isProOrMax });
      if (key !== lastHeaderAvatarKey || !avatarCtrl) {
        lastHeaderAvatarKey = key;
        avatarCtrl?.destroy?.();
        avatarCtrl = globalThis.YogiPetRenderer.mountAvatar(avatarBtn, {
          character: charObj,
          customPet: petObj,
          size: 22,
          state: status,
          isProOrMax,
          interactive: true,
        });
      } else {
        avatarCtrl?.setState?.(status);
      }
      const primaryPaid = isPaidMultiTabPlan() || (accountStatus?.state !== 'signed_in' && cachedPlanIsPaid);
      const primaryKey = JSON.stringify({ character, customPet, paid: primaryPaid });
      if (signInOrb && (primaryKey !== lastSignInAvatarKey || !signInAvatarCtrl)) {
        lastSignInAvatarKey = primaryKey;
        signInAvatarCtrl?.destroy?.();
        signInAvatarCtrl = globalThis.YogiPetRenderer.mountAvatar(signInOrb, {
          character: character || {},
          customPet,
          size: 52,
          state: 'idle',
          isProOrMax: primaryPaid,
          interactive: true,
        });
      }
    }
  }

  function applyStaticStrings() {
    document.documentElement.lang = locale;
    const selectedTm = getSelectedTeammate();
    document.title = selectedTm?.name || character?.name || t('brand');
    for (const el of document.querySelectorAll('[data-i18n]')) {
      if (el === brandTitle || el === contactSub) continue;
      if (el === tmCreatorTitle || el === tmSubmitBtn) continue;
      el.textContent = t(el.dataset.i18n);
    }
    if (teammateRail) teammateRail.setAttribute('aria-label', t('railAriaLabel'));
    if (tmCreatorEl) tmCreatorEl.setAttribute('aria-label', t('teammateCreatorTitle'));
    if (historyBtn) historyBtn.title = t('historyBtnTitle');
    if (historySearch) historySearch.placeholder = t('historySearchPh');
    if (feedbackBtn) {
      const fbLabel = tSafe('feedbackLabel', locale === 'en' ? 'Feedback' : '개선 의견');
      feedbackBtn.title = fbLabel;
      feedbackBtn.setAttribute?.('aria-label', fbLabel);
    }
    if (attachBtn) {
      const attLabel = tSafe('attachBtnLabel', locale === 'en' ? 'Attach file or image' : '파일 또는 이미지 첨부');
      attachBtn.title = attLabel;
      attachBtn.setAttribute?.('aria-label', attLabel);
    }
    if (tmNameInput) tmNameInput.placeholder = t('teammateNamePh');
    if (tmRoleInput) tmRoleInput.placeholder = t('teammateRolePh');
    if (tmInstructionsInput) tmInstructionsInput.placeholder = t('teammateInstructionsPh');
  }

  function getSelectedTask() {
    const tm = getSelectedTeammate();
    return getTaskForTeammate(tm);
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
    if (st === 'awaiting_permission') return { state: 'approval', text: tSafe('sitePermBadge', locale === 'en' ? 'Access needed' : '권한 필요') };
    if (st === 'awaiting_approval') return { state: 'approval', text: t('statusApproval') };
    if (st === 'paused') return { state: 'idle', text: t('statusPaused') };
    if (st === 'done') return { state: 'listening', text: t('statusDone') };
    return { state: 'idle', text: t('statusIdle') };
  }

  function formatStatusLabel(status) {
    if (status === 'running') return t('statusActing');
    if (status === 'awaiting_permission') return tSafe('sitePermBadge', locale === 'en' ? 'Access needed' : '권한 필요');
    if (status === 'awaiting_approval') return t('statusApproval');
    if (status === 'paused') return t('statusPaused');
    if (status === 'done') return t('statusDone');
    return t('statusIdle');
  }

  function formatCreditsNum(amount) {
    if (i18n?.formatCredits) return i18n.formatCredits(amount);
    if (i18n?.formatKrw) return i18n.formatKrw(amount);
    return Number(amount || 0).toLocaleString('en-US');
  }

  function renderTurboPill() {
    if (!turboPill) return;
    turboPill.hidden = !turboMode;
    turboPill.textContent = tSafe('turboPillText', 'TURBO');
    const tip = tSafe(
      'turboPillTip',
      locale === 'en'
        ? 'Turbo Mode is on — executing without confirmation cards (click to open Settings)'
        : '터보 모드 켜짐 — 확인 카드 없이 바로 실행 중 (클릭해 설정 열기)',
    );
    turboPill.title = tip;
    turboPill.setAttribute?.('aria-label', tip);
  }

  function renderPlanPill() {
    if (!planBtn) return;
    if (!accountStatus || accountStatus.state !== 'signed_in') {
      planBtn.dataset.tier = 'free';
      planBtn.textContent = t('popupSignedOut');
      planBtn.title = '';
      return;
    }
    const extraCredits = Math.max(0, Number(accountStatus.usage?.extraCredits ?? accountStatus.extraCredits ?? 0));
    const extraSuffix = extraCredits > 0 ? ` +${formatCreditsNum(extraCredits)}` : '';
    if (accountStatus.trial) {
      planBtn.dataset.tier = 'pro';
      planBtn.textContent = t('popupPlanTrial', {
        used: accountStatus.usage?.used ?? 0,
        limit: accountStatus.usage?.limit ?? 30,
      }) + extraSuffix;
      planBtn.title = planBtn.textContent;
      return;
    }
    if (accountStatus.plan === 'max' || accountStatus.plan === 'pro') {
      const isMax = accountStatus.plan === 'max';
      planBtn.dataset.tier = isMax ? 'max' : 'pro';
      const weekly = accountStatus.usage?.weekly || null;
      const monthly = accountStatus.usage?.monthly || null;
      const defaultWeekly = isMax ? 4725 : 2225;
      const used = weekly?.used ?? accountStatus.usage?.used ?? 0;
      const limit = weekly?.limit ?? accountStatus.usage?.limit ?? defaultWeekly;
      const baseLabel = t(isMax ? 'popupPlanMax' : 'popupPlanPro', {
        used: formatCreditsNum(used),
        limit: formatCreditsNum(limit),
      });
      planBtn.textContent = baseLabel + extraSuffix;
      const unitLabel = tSafe('creditsUnit', locale === 'en' ? 'credits' : '크레딧');
      const parts = [`${tSafe('weeklyCreditsLabel', locale === 'en' ? 'Weekly' : '주간')}: ${formatCreditsNum(used)}/${formatCreditsNum(limit)} ${unitLabel}`];
      if (monthly) {
        parts.push(`${tSafe('monthlyCreditsLabel', locale === 'en' ? 'Monthly' : '월간')}: ${formatCreditsNum(monthly.used)}/${formatCreditsNum(monthly.limit)} ${unitLabel}`);
      }
      if (extraCredits > 0) {
        parts.push(`${tSafe('extraCreditsLabel', locale === 'en' ? 'Extra' : '추가')}: ${formatCreditsNum(extraCredits)} ${unitLabel}`);
      }
      planBtn.title = parts.join(' · ');
    } else {
      planBtn.dataset.tier = 'free';
      const baseFree = t('popupPlanFree', {
        used: accountStatus.usage?.used ?? 0,
        limit: accountStatus.usage?.limit ?? 10,
      });
      planBtn.textContent = extraCredits > 0
        ? `${baseFree} · +${formatCreditsNum(extraCredits)}`
        : baseFree;
      planBtn.title = planBtn.textContent;
    }
  }

  async function triggerInlineTopupCheckout(packSize, btnEl) {
    const currency = accountStatus?.currency === 'USD'
      ? 'USD'
      : (accountStatus?.currency === 'KRW' ? 'KRW' : (locale === 'en' ? 'USD' : 'KRW'));
    if (btnEl) btnEl.disabled = true;
    try {
      const resp = await chrome.runtime.sendMessage({
        type: 'YOGI_START_TOPUP_CHECKOUT',
        packSize,
        currency,
      });
      if (!resp?.ok || !resp.data?.url) {
        throw new Error(resp?.error || tSafe('topupCheckoutErr', locale === 'en' ? 'Could not open credit pack checkout.' : '추가 크레딧 결제 페이지를 열지 못했어요.'));
      }
      chrome.tabs.create({ url: resp.data.url });
    } catch (err) {
      if (quotaLimitNotice) {
        quotaLimitNotice = {
          ...quotaLimitNotice,
          checkoutError: err?.message || tSafe('topupCheckoutErr', locale === 'en' ? 'Could not open credit pack checkout.' : '추가 크레딧 결제 페이지를 열지 못했어요.'),
        };
        render();
      }
    } finally {
      if (btnEl) btnEl.disabled = false;
    }
  }

  function openUpgradePaywall({ initialStep = null, triggerFeature = null } = {}) {
    if (!globalThis.YogiPaywall) {
      chrome.runtime.openOptionsPage();
      return;
    }
    globalThis.YogiPaywall.openPaywallModal({
      locale,
      status: accountStatus,
      initialStep,
      triggerFeature,
      i18n,
      onStatusUpdated: (freshStatus) => {
        if (freshStatus) {
          accountStatus = freshStatus;
          const isProOrMax = accountStatus?.state === 'signed_in' && (accountStatus.plan === 'pro' || accountStatus.plan === 'max');
          cachedPlanIsPaid = isProOrMax;
          chrome?.storage?.local?.set?.({ yogiPlanIsPaid: isProOrMax })?.catch?.(() => {});
          render();
          refreshTeammates();
        }
      },
      onStartedTrial: () => {
        refreshStatus();
        refreshTeammates();
      },
    });
  }

  function applyActiveCharacterTheme() {
    const selectedTm = getSelectedTeammate();
    const { charObj } = buildTeammateRenderSpec(selectedTm);
    const activeColor = (typeof charObj?.color === 'string' && HEX_COLOR_RE.test(charObj.color))
      ? charObj.color
      : '#885cf5';
    const themePref = document.documentElement?.dataset?.theme || 'system';
    const darkMode = Boolean(globalThis.YogiThemeSync?.resolveThemeIsDark?.(themePref));
    globalThis.YogiThemeSync?.applyAccentTheme?.(document.documentElement, activeColor, { darkMode });
  }

  function syncRailCollapseState() {
    const list = getEffectiveTeammates();
    if (railManualPref !== null) {
      railCollapsed = Boolean(railManualPref);
      return;
    }
    railCollapsed = list.length <= 1 && !tmCreatorOpen;
  }

  function renderRailToggle() {
    syncRailCollapseState();
    const list = getEffectiveTeammates();
    if (shellEl) {
      if (shellEl.dataset) shellEl.dataset.railCollapsed = String(railCollapsed);
      shellEl.setAttribute?.('data-rail-collapsed', String(railCollapsed));
    }
    if (railToggleBtn) {
      const tip = railCollapsed
        ? tSafe('railToggleExpand', locale === 'en' ? 'Expand teammate rail' : '팀메이트 레일 펼치기')
        : tSafe('railToggleCollapse', locale === 'en' ? 'Collapse teammate rail' : '팀메이트 레일 접기');
      railToggleBtn.setAttribute?.('aria-expanded', String(!railCollapsed));
      railToggleBtn.title = tip;
      railToggleBtn.setAttribute?.('aria-label', tip);
    }
    if (railCountBadge) {
      const showCount = railCollapsed && list.length > 1;
      railCountBadge.hidden = !showCount;
      if (showCount) railCountBadge.textContent = String(list.length);
    }
  }

  function renderWakeWordBtn() {
    if (!wakeWordBtn) return;
    const st = wakeWordState.state || (wakeWordState.enabled ? 'listening' : 'off');
    if (wakeWordBtn.dataset) wakeWordBtn.dataset.state = st;
    wakeWordBtn.setAttribute?.('data-state', st);
    wakeWordBtn.setAttribute?.('aria-pressed', String(Boolean(wakeWordState.enabled)));
    wakeWordBtn.disabled = st === 'unsupported';
    let labelText = tSafe('wakeWordOff', locale === 'en' ? 'Wake word off' : '웨이크워드 꺼짐');
    if (st === 'listening') {
      labelText = tSafe('wakeWordListening', locale === 'en' ? 'Listening for "Hey Yogi"' : '"요기야" 대기 중');
    } else if (st === 'paused_for_voice') {
      labelText = tSafe('statusListening', locale === 'en' ? 'Listening' : '듣고 있어요');
    } else if (st === 'unsupported') {
      labelText = tSafe('wakeWordUnsupported', locale === 'en' ? 'Speech recognition unavailable' : '이 브라우저에서 음성 인식을 사용할 수 없어요');
    } else if (st === 'permission_required' || st === 'error') {
      labelText = tSafe('wakeWordLabel', locale === 'en' ? 'Wake word ("Hey Yogi")' : '"요기야" 음성 호출 대기');
    }
    if (wakeWordLabel) wakeWordLabel.textContent = labelText;
    const hint = tSafe(
      'wakeWordHint',
      locale === 'en' ? 'Zero cost while waiting · auto-starts live voice' : '마이크 대기 중 비용 0원 · 호출 시 실시간 음성 자동 연결'
    );
    wakeWordBtn.title = `${labelText} · ${hint}`;
    wakeWordBtn.setAttribute?.('aria-label', labelText);
  }

  function renderGuideBanner() {
    if (!guideBannerEl) return;
    const isSignedIn = accountStatus?.state === 'signed_in';
    const shouldShow = Boolean(
      isSignedIn &&
      firstUseGuide?.active &&
      !firstUseGuide?.dismissed &&
      Number(firstUseGuide?.step) === 2
    );
    guideBannerEl.hidden = !shouldShow;
    if (!shouldShow) return;

    if (guideTitleEl) {
      guideTitleEl.textContent = tSafe(
        'guideStep2Title',
        locale === 'en' ? '2/3 · Ask Yogi anything!' : '2/3 · 직접 부탁해 보세요!'
      );
    }
    if (guideBodyEl) {
      guideBodyEl.textContent = tSafe(
        'guideStep2Body',
        locale === 'en'
          ? 'Type or speak what you want Yogi to do on this page.'
          : '이 페이지에서 해보고 싶은 일을 아래 입력칸에 적거나 마이크로 말해보세요.'
      );
    }
    if (guideSkipBtn) {
      guideSkipBtn.textContent = tSafe('guideSkipBtn', locale === 'en' ? 'Skip guide' : '건너뛰기');
    }
    if (guideChipsEl) {
      guideChipsEl.innerHTML = '';
      const suggs = buildContextSuggestions(pageContext, activeTab, locale).slice(0, 3);
      for (const s of suggs) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'sp-guide-chip';
        btn.textContent = s.label;
        btn.title = s.prompt;
        btn.addEventListener('click', () => {
          if (inputEl) {
            inputEl.value = s.prompt;
            inputEl.focus?.();
          }
        });
        guideChipsEl.append(btn);
      }
    }
  }

  function renderTrialBanner() {
    if (!globalThis.YogiPaywall) return;
    globalThis.YogiPaywall.renderTrialExpiryBanner(trialBannerSlot, accountStatus, locale, i18n, {
      onUpgrade: () => openUpgradePaywall({ initialStep: 3 }),
      onDismiss: () => {
        chrome.runtime.sendMessage({ type: 'YOGI_PROFILE_UPDATE', dismissTrialReminder: true }).catch(() => {});
      },
    });
  }

  function renderLegacyUpgradeBanner() {
    if (!globalThis.YogiPaywall || !legacyUpgradeSlot) return;
    globalThis.YogiPaywall.renderLegacyProUpgradeBanner(legacyUpgradeSlot, accountStatus, locale, i18n, {
      dismissed: legacyUpgradeDismissed,
      onSeeNewPro: () => openUpgradePaywall({ initialStep: 3 }),
      onDismiss: () => {
        legacyUpgradeDismissed = true;
        chrome.storage?.local?.set({ yogiLegacyProBannerDismissed: true }).catch(() => {});
      },
    });
  }

  function renderBgModeControls() {
    if (bgModeBtn) {
      bgModeBtn.setAttribute('aria-pressed', String(bgModeExplicit));
      bgModeBtn.title = t('bgModeToggleTip');
    }
    if (bgModeLabel) {
      bgModeLabel.textContent = t('bgModeToggle');
    }
    if (bgQuotaHint) {
      const q = accountStatus?.quotas;
      const limit = Number(q?.backgroundDailyLimit);
      const used = Number(q?.backgroundUsedToday ?? q?.backgroundTasksUsedToday ?? 0);
      if (!isPaidMultiTabPlan() && accountStatus?.state === 'signed_in' && Number.isFinite(limit) && limit > 0) {
        bgQuotaHint.textContent = t('bgFreeQuotaHint', { used, limit });
        bgQuotaHint.hidden = false;
      } else {
        bgQuotaHint.hidden = true;
      }
    }
  }

  // ==================== Grok-Bot Persistent Teammates Left Rail ====================
  function renderTeammateRail(petState = 'idle') {
    if (!railListEl) return;
    if (taskStrip) {
      taskStrip.hidden = true;
      taskStrip.innerHTML = '';
    }

    const list = getEffectiveTeammates();
    const selectedTm = getSelectedTeammate();

    const activeKeys = new Set(list.map((tm) => tm.id));
    for (const [key, entry] of railAvatarCache.entries()) {
      if (!activeKeys.has(key)) {
        entry.ctrl?.destroy?.();
        entry.wrapEl?.remove?.();
        railAvatarCache.delete(key);
      }
    }

    const orderedNodes = [];
    for (const tm of list) {
      const tmTask = getTaskForTeammate(tm);
      const isSelected = tm.id === selectedTm.id;
      const status = tmTask?.status || (isSelected && petState === 'running' ? 'running' : 'idle');
      const isBgRunning = Boolean(tmTask?.status === 'running' && tmTask?.executionMode === 'background');
      const { charObj, petObj, isProOrMax } = buildTeammateRenderSpec(tm);
      const tooltipBase = tm.role ? `${tm.name} · ${tm.role}` : tm.name;
      const tooltip = `${tooltipBase} (${formatStatusLabel(status)})`;

      let entry = railAvatarCache.get(tm.id);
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

        let editEl = null;
        if (!tm.isDefault) {
          editEl = document.createElement('button');
          editEl.type = 'button';
          editEl.className = 'sp-rail-edit';
          editEl.textContent = '⋯';
          editEl.addEventListener('click', (e) => {
            e.stopPropagation();
            const cur = railAvatarCache.get(tm.id)?.teammate;
            if (cur) openTeammateEditor(cur);
          });
          wrapEl.append(editEl);

          btnEl.addEventListener('contextmenu', (e) => {
            e.preventDefault();
            const cur = railAvatarCache.get(tm.id)?.teammate;
            if (cur) openTeammateEditor(cur);
          });
        }

        btnEl.addEventListener('click', async () => {
          const curTm = railAvatarCache.get(tm.id)?.teammate || tm;
          selectedTeammateId = curTm.id;
          tmCreatorOpen = false;
          historyOpen = false;
          concurrencyNotice = null;
          const curTask = getTaskForTeammate(curTm);
          selectedTaskId = curTask?.taskId || null;
          const tabToFocus = curTask?.activeTabId || (curTm.lastTabId && curTask ? curTm.lastTabId : null);
          if (Number.isInteger(tabToFocus)) {
            await focusTab(tabToFocus, curTask?.windowId);
          }
          render();
          inputEl?.focus?.();
        });

        entry = { wrapEl, btnEl, avatarEl, dotEl, editEl, avatarKey: '', ctrl: null, teammate: tm };
        railAvatarCache.set(tm.id, entry);
      }

      entry.teammate = tm;
      entry.btnEl.dataset.selected = String(isSelected);
      entry.btnEl.dataset.status = status;
      entry.btnEl.dataset.bg = String(isBgRunning);
      entry.btnEl.dataset.teammateId = tm.id;
      entry.btnEl.setAttribute?.('data-selected', String(isSelected));
      entry.btnEl.setAttribute?.('data-status', status);
      entry.btnEl.setAttribute?.('data-bg', String(isBgRunning));
      entry.btnEl.setAttribute?.('data-teammate-id', tm.id);
      if (tmTask?.taskId) entry.btnEl.dataset.taskId = tmTask.taskId;
      else delete entry.btnEl.dataset.taskId;

      const accent = typeof charObj?.color === 'string' && HEX_COLOR_RE.test(charObj.color)
        ? charObj.color
        : '#885cf5';
      entry.btnEl.style.setProperty('--rail-accent', accent);
      entry.btnEl.title = tooltip;
      entry.btnEl.setAttribute('aria-label', tooltip);
      entry.dotEl.dataset.status = isBgRunning ? 'bg' : status;

      if (entry.editEl) {
        entry.editEl.title = t('teammateEditBtnTitle');
        entry.editEl.setAttribute('aria-label', t('teammateEditBtnTitle'));
      }

      const nextAvatarKey = JSON.stringify({ charObj, petObj, isProOrMax });
      if (globalThis.YogiPetRenderer) {
        if (nextAvatarKey !== entry.avatarKey || !entry.ctrl) {
          entry.avatarKey = nextAvatarKey;
          entry.ctrl?.destroy?.();
          entry.ctrl = globalThis.YogiPetRenderer.mountAvatar(entry.avatarEl, {
            character: charObj,
            customPet: petObj,
            size: 30,
            state: status,
            isProOrMax,
            interactive: true,
          });
        } else {
          entry.ctrl?.setState?.(status);
        }
      }

      orderedNodes.push(entry.wrapEl);
    }

    for (let i = 0; i < orderedNodes.length; i += 1) {
      if (railListEl.children[i] !== orderedNodes[i]) {
        railListEl.insertBefore(orderedNodes[i], railListEl.children[i] || null);
      }
    }

    // Always render visible '+' Teammate button for ALL users (Free, Pro, Max)
    if (multiTabBtn && multiTabBadge) {
      const isPaid = isPaidMultiTabPlan();
      const cap = getTeammatesCap();
      if (!isPaid) {
        multiTabBadge.textContent = t('multiTabFreeBadge');
        multiTabBadge.dataset.tier = 'free';
        delete multiTabBadge.dataset.atCap;
        const tip = t('teammateAddTipFree');
        multiTabBtn.title = tip;
        multiTabBtn.setAttribute('aria-label', tip);
        multiTabBtn.setAttribute('aria-expanded', 'false');
      } else {
        multiTabBadge.textContent = '∞';
        multiTabBadge.dataset.tier = 'paid';
        delete multiTabBadge.dataset.atCap;
        const tip = tSafe(
          'teammateAddTipPaidUnlimited',
          locale === 'en'
            ? 'Add teammate (unlimited saved · up to {cap} running)'
            : '팀메이트 추가 (저장 무제한 · 동시 실행 최대 {cap}개)',
          { cap }
        );
        multiTabBtn.title = tip;
        multiTabBtn.setAttribute('aria-label', tip);
        multiTabBtn.setAttribute('aria-expanded', String(tmCreatorOpen && tmCreatorMode === 'create'));
      }
    }
  }

  // ==================== Persistent Teammate Creator / Editor Drawer ====================
  function pickNextUnusedPreset() {
    const list = getEffectiveTeammates();
    const usedColors = new Set(list.map((tm) => String(tm.color || '').toLowerCase()));
    const usedShapes = new Set(list.map((tm) => String(tm.shape || '')));
    const preset = TEAMMATE_SLOT_DEFAULTS.find((p) => !usedColors.has(p.color) && !usedShapes.has(p.shape))
      || TEAMMATE_SLOT_DEFAULTS.find((p) => !usedColors.has(p.color))
      || TEAMMATE_SLOT_DEFAULTS[(list.length - 1) % TEAMMATE_SLOT_DEFAULTS.length]
      || TEAMMATE_SLOT_DEFAULTS[0];
    return {
      name: locale === 'en' ? preset.nameEn : preset.nameKo,
      role: '',
      instructions: '',
      shape: preset.shape,
      color: preset.color,
      eyes: preset.eyes,
      accessory: preset.accessory || 'none',
    };
  }

  function renderTeammatePreview() {
    if (tmPreviewName) tmPreviewName.textContent = tmDraft.name.trim() || t('brand');
    if (tmPreviewRole) tmPreviewRole.textContent = tmDraft.role.trim();
    if (globalThis.YogiPetRenderer && tmPreviewOrb) {
      tmPreviewCtrl?.destroy?.();
      tmPreviewCtrl = globalThis.YogiPetRenderer.mountAvatar(tmPreviewOrb, {
        character: {
          name: tmDraft.name,
          shape: tmDraft.shape,
          color: tmDraft.color,
          eyes: tmDraft.eyes,
          accessory: tmDraft.accessory,
          useCustomPet: false,
        },
        size: 50,
        state: 'idle',
        isProOrMax: true,
        interactive: true,
      });
    }
  }

  function syncTeammateCreatorSelections() {
    if (tmTemplatesRow) {
      for (const b of tmTemplatesRow.querySelectorAll?.('[data-template-id]') || []) {
        const sel = String(tmSelectedTpl === b.dataset?.templateId);
        if (b.dataset) b.dataset.selected = sel;
        b.setAttribute?.('data-selected', sel);
      }
    }
    if (tmShapeRow) {
      for (const b of tmShapeRow.querySelectorAll?.('[data-shape]') || []) {
        const sel = String(tmDraft.shape === b.dataset?.shape);
        if (b.dataset) b.dataset.selected = sel;
        b.setAttribute?.('data-selected', sel);
      }
    }
    if (tmColorRow) {
      const draftColor = String(tmDraft.color || '').toLowerCase();
      for (const b of tmColorRow.querySelectorAll?.('[data-color]') || []) {
        const sel = String(draftColor === String(b.dataset?.color || '').toLowerCase());
        if (b.dataset) b.dataset.selected = sel;
        b.setAttribute?.('data-selected', sel);
      }
    }
    if (tmEyesRow) {
      for (const b of tmEyesRow.querySelectorAll?.('[data-eyes]') || []) {
        const sel = String(tmDraft.eyes === b.dataset?.eyes);
        if (b.dataset) b.dataset.selected = sel;
        b.setAttribute?.('data-selected', sel);
      }
    }
    if (tmAccRow) {
      for (const b of tmAccRow.querySelectorAll?.('[data-accessory]') || []) {
        const sel = String(tmDraft.accessory === b.dataset?.accessory);
        if (b.dataset) b.dataset.selected = sel;
        b.setAttribute?.('data-selected', sel);
      }
    }
  }

  function ensureTeammateCreatorRows() {
    if (tmRowsBuiltKey === locale && (tmShapeRow?.children?.length || 0) > 0) return;
    tmRowsBuiltKey = locale;

    // 1-Click Quick Templates
    if (tmTemplatesRow) {
      tmTemplatesRow.innerHTML = '';
      for (const tpl of TEAMMATE_QUICK_TEMPLATES) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'sp-tm-tpl-btn';
        btn.dataset.templateId = tpl.id;
        btn.dataset.selected = String(tmSelectedTpl === tpl.id);
        btn.setAttribute?.('data-template-id', tpl.id);
        btn.setAttribute?.('data-selected', String(tmSelectedTpl === tpl.id));
        btn.textContent = tr(locale, tpl.labelKey, locale === 'en' ? tpl.labelEn : tpl.labelKo);
        btn.addEventListener('click', () => {
          tmSelectedTpl = tpl.id;
          tmDraft = {
            name: locale === 'en' ? tpl.nameEn : tpl.nameKo,
            role: locale === 'en' ? tpl.roleEn : tpl.roleKo,
            instructions: locale === 'en' ? tpl.instructionsEn : tpl.instructionsKo,
            shape: tpl.shape,
            color: tpl.color,
            eyes: tpl.eyes,
            accessory: tpl.accessory,
          };
          tmErrorText = '';
          if (tmErrorEl) tmErrorEl.hidden = true;
          if (tmNameInput) tmNameInput.value = tmDraft.name;
          if (tmRoleInput) tmRoleInput.value = tmDraft.role;
          if (tmInstructionsInput) tmInstructionsInput.value = tmDraft.instructions;
          syncTeammateCreatorSelections();
          renderTeammatePreview();
        });
        tmTemplatesRow.append(btn);
      }
    }

    // 6-Shape Picker
    if (tmShapeRow) {
      tmShapeRow.innerHTML = '';
      const shapes = [
        ['cursor', tr(locale, 'shapeCursor', '요기 커서')],
        ['orb', tr(locale, 'shapeOrb', '오브')],
        ['clover', tr(locale, 'shapeClover', '클로버')],
        ['bean', tr(locale, 'shapeBean', '빈')],
        ['squircle', tr(locale, 'shapeSquircle', '라운드 배지')],
        ['dome', tr(locale, 'shapeDome', '돔')],
      ];
      for (const [id, label] of shapes) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'cs-opt-pill';
        b.dataset.shape = id;
        b.dataset.selected = String(tmDraft.shape === id);
        b.setAttribute?.('data-shape', id);
        b.setAttribute?.('data-selected', String(tmDraft.shape === id));
        b.textContent = label;
        b.addEventListener('click', () => {
          tmDraft.shape = id;
          syncTeammateCreatorSelections();
          renderTeammatePreview();
        });
        tmShapeRow.append(b);
      }
    }

    // Color Swatches (Free + Pro palette)
    if (tmColorRow) {
      tmColorRow.innerHTML = '';
      const palette = globalThis.YogiPetRenderer
        ? [...globalThis.YogiPetRenderer.FREE_COLORS, ...globalThis.YogiPetRenderer.PRO_COLORS]
        : ['#885cf5', '#52c47c', '#4080ff', '#1b1a18', '#f97316', '#ef4444', '#4fbba8', '#f59e0b', '#d9468f'];
      for (const hex of palette) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'cs-swatch';
        b.style.background = hex;
        b.dataset.color = hex;
        b.dataset.selected = String(String(tmDraft.color || '').toLowerCase() === hex);
        b.setAttribute?.('data-color', hex);
        b.setAttribute?.('data-selected', String(String(tmDraft.color || '').toLowerCase() === hex));
        b.title = hex;
        b.setAttribute('aria-label', hex);
        b.addEventListener('click', () => {
          tmDraft.color = hex;
          syncTeammateCreatorSelections();
          renderTeammatePreview();
        });
        tmColorRow.append(b);
      }
    }

    // Eyes Selector
    if (tmEyesRow) {
      tmEyesRow.innerHTML = '';
      const eyesList = [
        ['classic', t('eyesClassic')],
        ['happy', t('eyesHappy')],
        ['wink', t('eyesWink')],
        ['star', t('eyesStar')],
        ['dot', t('eyesDot')],
      ];
      for (const [id, label] of eyesList) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'cs-opt-pill';
        b.dataset.eyes = id;
        b.dataset.selected = String(tmDraft.eyes === id);
        b.setAttribute?.('data-eyes', id);
        b.setAttribute?.('data-selected', String(tmDraft.eyes === id));
        b.textContent = label;
        b.addEventListener('click', () => {
          tmDraft.eyes = id;
          syncTeammateCreatorSelections();
          renderTeammatePreview();
        });
        tmEyesRow.append(b);
      }
    }

    // Accessory Selector (all 13 accessories)
    if (tmAccRow) {
      tmAccRow.innerHTML = '';
      const isEn = locale === 'en';
      const accList = [
        ['none', tSafe('accNone', isEn ? 'None' : '없음')],
        ['glasses', tSafe('accGlasses', isEn ? 'Glasses' : '안경')],
        ['sprout', tSafe('accSprout', isEn ? 'Sprout' : '새싹')],
        ['ribbon', tSafe('accRibbon', isEn ? 'Ribbon' : '리본')],
        ['cap', tSafe('accCap', isEn ? 'Cap' : '모자')],
        ['sparkles', tSafe('accSparkles', isEn ? 'Sparkles' : '반짝이')],
        ['halo', tSafe('accHalo', isEn ? 'Halo' : '링')],
        ['crown', tSafe('accCrown', isEn ? 'Crown' : '왕관')],
        ['headphones', tSafe('accHeadphones', isEn ? 'Headphones' : '헤드폰')],
        ['sunglasses', tSafe('accSunglasses', isEn ? 'Sunglasses' : '선글라스')],
        ['beret', tSafe('accBeret', isEn ? 'Beret' : '베레모')],
        ['flower', tSafe('accFlower', isEn ? 'Flower' : '꽃')],
        ['wizard', tSafe('accWizard', isEn ? 'Wizard Hat' : '마법 모자')],
      ];
      for (const [id, label] of accList) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'cs-opt-pill';
        b.dataset.accessory = id;
        b.dataset.selected = String(tmDraft.accessory === id);
        b.setAttribute?.('data-accessory', id);
        b.setAttribute?.('data-selected', String(tmDraft.accessory === id));
        b.textContent = label;
        b.addEventListener('click', () => {
          tmDraft.accessory = id;
          syncTeammateCreatorSelections();
          renderTeammatePreview();
        });
        tmAccRow.append(b);
      }
    }
  }

  function renderTeammateCreator() {
    if (!tmCreatorEl) return;
    tmCreatorEl.hidden = !tmCreatorOpen;
    if (multiTabBtn) {
      multiTabBtn.setAttribute('aria-expanded', String(tmCreatorOpen && tmCreatorMode === 'create'));
    }
    if (!tmCreatorOpen) {
      tmPreviewCtrl?.destroy?.();
      tmPreviewCtrl = null;
      return;
    }

    const isEdit = tmCreatorMode === 'edit';
    if (tmCreatorTitle) {
      tmCreatorTitle.textContent = isEdit ? t('teammateEditorTitle') : t('teammateCreatorTitle');
    }
    if (tmSubmitBtn) {
      tmSubmitBtn.textContent = isEdit ? t('teammateSaveCta') : t('teammateCreateCta');
      tmSubmitBtn.disabled = tmSubmitting;
    }
    if (tmDeleteBtn) {
      tmDeleteBtn.hidden = !isEdit;
      tmDeleteBtn.disabled = tmSubmitting;
    }
    if (tmErrorEl) {
      tmErrorEl.textContent = tmErrorText;
      tmErrorEl.hidden = !tmErrorText;
    }
    if (tmNameInput && tmNameInput.value !== tmDraft.name) tmNameInput.value = tmDraft.name;
    if (tmRoleInput && tmRoleInput.value !== tmDraft.role) tmRoleInput.value = tmDraft.role;
    if (tmInstructionsInput && tmInstructionsInput.value !== tmDraft.instructions) {
      tmInstructionsInput.value = tmDraft.instructions;
    }
    if (tmTemplatesWrap) tmTemplatesWrap.hidden = isEdit;

    ensureTeammateCreatorRows();
    syncTeammateCreatorSelections();
    renderTeammatePreview();
  }

  function openTeammateCreator() {
    historyOpen = false;
    renderHistoryDrawer();
    tmCreatorMode = 'create';
    tmEditingId = null;
    tmSelectedTpl = '';
    tmErrorText = '';
    tmSubmitting = false;
    tmDraft = pickNextUnusedPreset();
    tmCreatorOpen = true;
    renderRailToggle();
    renderTeammateCreator();
    setTimeout(() => tmNameInput?.focus?.(), 40);
  }

  function openTeammateEditor(tm) {
    if (!tm || tm.isDefault) return;
    historyOpen = false;
    renderHistoryDrawer();
    tmCreatorMode = 'edit';
    tmEditingId = tm.id;
    tmSelectedTpl = '';
    tmErrorText = '';
    tmSubmitting = false;
    tmDraft = {
      name: tm.name || '',
      role: tm.role || '',
      instructions: tm.instructions || '',
      shape: tm.shape || 'clover',
      color: tm.color || '#4fbba8',
      eyes: tm.eyes || 'happy',
      accessory: tm.accessory || 'none',
    };
    tmCreatorOpen = true;
    renderRailToggle();
    renderTeammateCreator();
    setTimeout(() => tmNameInput?.focus?.(), 40);
  }

  function closeTeammateCreator() {
    tmCreatorOpen = false;
    tmErrorText = '';
    tmSubmitting = false;
    renderRailToggle();
    renderTeammateCreator();
  }

  async function refreshTeammates() {
    try {
      const resp = await chrome.runtime.sendMessage({ type: 'YOGI_TEAMMATES_LIST' });
      if (resp?.ok && resp.data && Array.isArray(resp.data.teammates)) {
        teammates = resp.data.teammates;
        if (resp.data.plan === 'pro' || resp.data.plan === 'max') {
          cachedPlanIsPaid = true;
        } else if (accountStatus?.state === 'signed_in' && resp.data.plan === 'free') {
          cachedPlanIsPaid = false;
        }
        if (Number.isInteger(resp.data.cap) && resp.data.cap > 0) {
          teammatesCap = resp.data.cap;
        }
        if (!teammates.some((tm) => tm.id === selectedTeammateId)) {
          selectedTeammateId = teammates.find((tm) => tm.isDefault)?.id || teammates[0]?.id || 'tm_default';
        }
      }
    } catch {}
    render();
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

  function renderPlanCard(planSteps, suppressReenter = false) {
    if (!Array.isArray(planSteps) || !planSteps.length) return null;
    const card = document.createElement('div');
    card.className = suppressReenter ? 'yogi-plan-card' : 'yogi-plan-card gb-enter';
    if (suppressReenter) {
      if (card.dataset) card.dataset.noReenter = 'true';
      card.setAttribute?.('data-no-reenter', 'true');
    }

    const header = document.createElement('div');
    header.className = 'yogi-plan-head';
    header.textContent = t('planCardTitle');

    const list = document.createElement('div');
    list.className = 'yogi-plan-list';

    planSteps.forEach((step, idx) => {
      const row = document.createElement('div');
      row.className = 'yogi-plan-row';
      row.dataset.status = step.status || 'pending';
      if (!suppressReenter) {
        row.style.animationDelay = `${idx * 45}ms`;
      } else {
        if (row.dataset) row.dataset.noReenter = 'true';
        row.setAttribute?.('data-no-reenter', 'true');
      }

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
          const currentTask = getSelectedTask();
          const deletedMatchesActive = Boolean(
            currentTask && (currentTask.conversationId === item.id || currentTask.taskId === item.id)
          );
          await chrome.runtime.sendMessage({
            type: 'YOGI_HISTORY_DELETE',
            conversationId: item.id,
          }).catch(() => {});
          await loadHistory({ syncRemote: false });

          let isEmptyUnfiltered = !historyQuery.trim() && historyItems.length === 0;
          if (!isEmptyUnfiltered && historyQuery.trim()) {
            try {
              const allResp = await chrome.runtime.sendMessage({
                type: 'YOGI_HISTORY_LIST',
                query: '',
                syncRemote: false,
              });
              if (allResp?.ok && Array.isArray(allResp.data) && allResp.data.length === 0) {
                isEmptyUnfiltered = true;
              }
            } catch {}
          }

          if (deletedMatchesActive || isEmptyUnfiltered) {
            concurrencyNotice = null;
            quotaLimitNotice = null;
            voiceTranscripts = [];
            if (currentTask) {
              mountedLiveTaskIds.delete(currentTask.taskId);
            }
            await chrome.runtime.sendMessage({
              type: 'YOGI_CLEAR_CHAT',
              taskId: currentTask?.taskId,
              tabId: currentTask?.activeTabId,
            }).catch(() => {});
            selectedTaskId = null;
            historyOpen = false;
            renderHistoryDrawer();
            await refreshTasks();
          }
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

  function renderArtifacts(artifacts) {
    if (!Array.isArray(artifacts) || !artifacts.length) return null;
    const wrap = document.createElement('div');
    wrap.className = 'sp-artifacts gb-enter';

    for (const art of artifacts) {
      if (!art || typeof art !== 'object') continue;
      if (art.kind === 'image') {
        const src = String(art.imageDataUrl || '').trim();
        const isSafeImg = /^data:image\/[a-z0-9.+-]+;base64,/i.test(src) || globalThis.YogiMarkdown?.isSafeUrl?.(src);
        if (!isSafeImg) continue;

        const card = document.createElement('div');
        card.className = 'sp-artifact-card sp-artifact-image-card';

        const img = document.createElement('img');
        img.className = 'sp-artifact-img';
        img.src = src;
        img.alt = art.revisedPrompt || art.filename || 'Generated image';
        img.loading = 'lazy';

        const meta = document.createElement('div');
        meta.className = 'sp-artifact-meta';

        const fname = document.createElement('span');
        fname.className = 'sp-artifact-filename';
        fname.textContent = art.filename || 'yogi-image.png';
        fname.title = art.revisedPrompt || fname.textContent;

        const dlBtn = document.createElement('button');
        dlBtn.type = 'button';
        dlBtn.className = 'gb-btn gb-btn-sm gb-btn-secondary sp-artifact-dl-btn';
        dlBtn.textContent = t('artifactSaveImageBtn');
        dlBtn.addEventListener('click', async () => {
          dlBtn.disabled = true;
          await chrome.runtime.sendMessage({
            type: 'YOGI_DOWNLOAD_DATA_URL',
            dataUrl: src,
            filename: art.filename || 'yogi-image.png',
            saveAs: false,
          }).catch(() => {});
          dlBtn.textContent = t('artifactSavedBtn');
          setTimeout(() => {
            dlBtn.disabled = false;
            dlBtn.textContent = t('artifactSaveImageBtn');
          }, 1500);
        });

        meta.append(fname, dlBtn);
        card.append(img, meta);
        wrap.append(card);
      } else if (art.kind === 'file') {
        const dataUrl = String(art.dataUrl || '').trim();
        const card = document.createElement('div');
        card.className = 'sp-artifact-card sp-artifact-file-card';

        const extFromName = (typeof art.filename === 'string' && art.filename.includes('.'))
          ? art.filename.split('.').pop()
          : '';
        const badgeText = String(art.format || extFromName || 'FILE').trim().toUpperCase().slice(0, 6);

        const badge = document.createElement('span');
        badge.className = 'sp-artifact-badge';
        badge.textContent = badgeText;

        const info = document.createElement('div');
        info.className = 'sp-artifact-file-info';

        const fname = document.createElement('span');
        fname.className = 'sp-artifact-filename';
        fname.textContent = art.filename || 'yogi-file';
        fname.title = fname.textContent;

        const sizeText = formatFileSize(art.sizeBytes);
        info.append(fname);
        if (sizeText) {
          const sizeEl = document.createElement('span');
          sizeEl.className = 'sp-artifact-size';
          sizeEl.textContent = sizeText;
          info.append(sizeEl);
        }

        const dlBtn = document.createElement('button');
        dlBtn.type = 'button';
        dlBtn.className = 'gb-btn gb-btn-sm gb-btn-secondary sp-artifact-dl-btn';
        dlBtn.textContent = t('artifactDownloadFileBtn');
        dlBtn.disabled = !dataUrl;
        dlBtn.addEventListener('click', async () => {
          if (!dataUrl) return;
          dlBtn.disabled = true;
          await chrome.runtime.sendMessage({
            type: 'YOGI_DOWNLOAD_DATA_URL',
            dataUrl,
            filename: art.filename || 'yogi-file',
            saveAs: false,
          }).catch(() => {});
          dlBtn.textContent = t('artifactSavedBtn');
          setTimeout(() => {
            dlBtn.disabled = false;
            dlBtn.textContent = t('artifactDownloadFileBtn');
          }, 1500);
        });

        card.append(badge, info, dlBtn);
        wrap.append(card);
      }
    }

    return wrap.children.length > 0 ? wrap : null;
  }

  function formatElapsedTime(startedAt) {
    const startMs = Number(startedAt);
    const diffSec = Number.isFinite(startMs) && startMs > 0
      ? Math.max(0, Math.floor((Date.now() - startMs) / 1000))
      : 0;
    const mins = Math.floor(diffSec / 60);
    const secs = String(diffSec % 60).padStart(2, '0');
    return `${mins}:${secs}`;
  }

  function updatePresenceAndContactHeader(task) {
    const isWorking = task?.status === 'running' || ['connecting', 'listening', 'speaking'].includes(voiceState.state);
    if (presenceDot) {
      if (presenceDot.dataset) presenceDot.dataset.live = String(Boolean(isWorking));
      presenceDot.setAttribute?.('data-live', String(Boolean(isWorking)));
    }
    if (contactSub) {
      contactSub.textContent = isWorking
        ? tSafe('spStatusWorking', locale === 'en' ? 'Yogi · Working' : '요기 · 작업 중')
        : tSafe('spStatusReady', locale === 'en' ? 'Yogi · Ready' : '요기 · 대기 중');
    }
  }

  function renderDynamicIsland(task) {
    if (!dynamicIslandEl) return;
    const isBgTask = Boolean(
      task?.status === 'running' && (
        task.executionMode === 'background'
        || (Number.isInteger(task.activeTabId) && activeTab?.id && task.activeTabId !== activeTab.id)
        || task.liveActivity?.executionMode === 'background'
      )
    );
    dynamicIslandEl.hidden = !isBgTask;
    if (!isBgTask) return;

    const label = task.liveActivity?.label || task.liveStatus || t('statusActing');
    if (islandLabelEl) {
      islandLabelEl.textContent = tSafe(
        'liveActivityBgLabel',
        locale === 'en' ? `Running in background · ${label}` : `백그라운드 작업 중 · ${label}`,
        { label }
      );
    }
    const stepsUsed = Number(task.liveActivity?.stepNumber ?? task.stepsUsed ?? 0);
    if (islandStepEl) {
      islandStepEl.hidden = !(stepsUsed > 0);
      if (stepsUsed > 0) {
        islandStepEl.textContent = locale === 'en' ? `Step ${stepsUsed}` : `${stepsUsed}단계`;
      }
    }
    if (islandViewTabBtn) {
      islandViewTabBtn.hidden = !Number.isInteger(task.activeTabId);
      islandViewTabBtn.textContent = tSafe('liveActivityViewTab', locale === 'en' ? 'View tab' : '탭 보기');
    }
    if (islandStopBtn) {
      islandStopBtn.textContent = tSafe('liveActivityStop', locale === 'en' ? 'Stop' : '중지');
    }
  }

  function renderAttachmentBar() {
    if (attachmentErrorEl) {
      attachmentErrorEl.hidden = !attachmentError;
      attachmentErrorEl.textContent = attachmentError;
    }
    if (!attachmentBarEl) return;
    attachmentBarEl.innerHTML = '';
    attachmentBarEl.hidden = pendingAttachments.length === 0;
    for (const att of pendingAttachments) {
      const pill = document.createElement('div');
      pill.className = 'sp-att-pill';
      if (att.id && pill.dataset) pill.dataset.attId = att.id;

      if (att.kind === 'image' && att.dataUrl) {
        const img = document.createElement('img');
        img.className = 'sp-att-thumb';
        img.src = att.dataUrl;
        img.alt = att.name || 'image';
        pill.appendChild(img);
      } else {
        const badge = document.createElement('span');
        badge.className = 'sp-att-badge';
        const ext = (typeof att.name === 'string' && att.name.includes('.'))
          ? att.name.split('.').pop().toUpperCase().slice(0, 5)
          : (att.kind === 'pdf' ? 'PDF' : 'TXT');
        badge.textContent = ext;
        pill.appendChild(badge);
      }

      const nameEl = document.createElement('span');
      nameEl.className = 'sp-att-name';
      nameEl.textContent = att.name || 'file';
      nameEl.title = att.name || '';
      pill.appendChild(nameEl);

      const sizeText = formatFileSize(att.sizeBytes);
      if (sizeText) {
        const sizeEl = document.createElement('span');
        sizeEl.className = 'sp-att-size';
        sizeEl.textContent = sizeText;
        pill.appendChild(sizeEl);
      }

      const rmBtn = document.createElement('button');
      rmBtn.type = 'button';
      rmBtn.className = 'sp-att-remove';
      rmBtn.textContent = '×';
      rmBtn.setAttribute('aria-label', locale === 'en' ? 'Remove attachment' : '첨부 삭제');
      rmBtn.addEventListener('click', () => {
        pendingAttachments = pendingAttachments.filter((item) => item !== att && item.id !== att.id);
        renderAttachmentBar();
      });
      pill.appendChild(rmBtn);
      attachmentBarEl.appendChild(pill);
    }
  }

  function showAttachmentNotice(msg) {
    attachmentError = String(msg || '').trim();
    renderAttachmentBar();
    if (attachmentErrorTimer) clearTimeout(attachmentErrorTimer);
    if (attachmentError) {
      attachmentErrorTimer = setTimeout(() => {
        attachmentError = '';
        renderAttachmentBar();
      }, 4500);
    }
  }

  async function handleAttachFiles(fileList) {
    if (!fileList || !fileList.length) return;
    const mod = await import('./background/attachments.js').catch(() => null);
    if (!mod?.parseAttachmentFiles) return;
    const res = await mod.parseAttachmentFiles(fileList, pendingAttachments, { locale });
    if (Array.isArray(res?.attachments)) {
      pendingAttachments = res.attachments;
    }
    if (Array.isArray(res?.errors) && res.errors.length > 0) {
      showAttachmentNotice(res.errors[0]);
    } else {
      attachmentError = '';
      renderAttachmentBar();
    }
  }

  function autoGrowComposer() {
    if (!inputEl || inputEl.tagName !== 'TEXTAREA' || !inputEl.style) return;
    inputEl.style.height = 'auto';
    inputEl.style.height = `${Math.min(112, Math.max(28, Number(inputEl.scrollHeight) || 28))}px`;
  }

  function updateVoiceBarOnly() {
    const task = getSelectedTask();
    const voiceActive = ['connecting', 'listening', 'speaking'].includes(voiceState.state);
    const badge = computeBadge(task);
    if (statusChip) statusChip.dataset.state = badge.state;
    if (statusText) statusText.textContent = badge.text;
    updatePresenceAndContactHeader(task);

    if (voiceBtn) voiceBtn.dataset.active = String(voiceActive);
    if (voiceBarEl) voiceBarEl.hidden = !voiceActive;
    if (voiceActive) {
      const level = Math.max(0.15, Math.min(1, Number(voiceState.micLevel) || 0.2));
      if (voiceWaveEl) {
        voiceWaveEl.style.opacity = voiceState.muted ? '0.3' : String(0.55 + level * 0.45);
        const bars = voiceWaveEl.querySelectorAll?.('i') || [];
        const multipliers = [0.75, 1.0, 0.62, 0.9, 0.55];
        bars.forEach((bar, idx) => {
          const h = voiceState.muted ? 6 : Math.round(7 + level * 15 * (multipliers[idx % multipliers.length] || 0.8));
          if (bar.style) bar.style.height = `${h}px`;
        });
      }
      if (muteVoiceBtn) muteVoiceBtn.textContent = voiceState.muted ? t('voiceUnmute') : t('voiceMute');
      if (voiceBarTextEl) {
        voiceBarTextEl.textContent = voiceState.transcript
          || (voiceState.userTranscript ? `${t('voiceYouSaid')}: ${voiceState.userTranscript}` : '')
          || (voiceState.state === 'connecting' ? t('voiceConnecting') : t('voiceListening'));
      }
    }
  }

  function render() {
    const selectedTm = getSelectedTeammate();
    const task = getSelectedTask();
    const voiceActive = ['connecting', 'listening', 'speaking'].includes(voiceState.state);
    const petState = task?.status || (voiceActive ? 'running' : 'idle');
    applyActiveCharacterTheme();
    applyStaticStrings();
    renderHeaderCharacter(petState);
    renderTurboPill();
    renderPlanPill();
    renderTrialBanner();
    renderLegacyUpgradeBanner();
    renderBgModeControls();
    renderWakeWordBtn();
    renderContextBar(task);
    renderDynamicIsland(task);
    renderAttachmentBar();
    renderHistoryDrawer();
    renderRailToggle();
    renderTeammateRail(petState);
    if (tmCreatorOpen) renderTeammateCreator();

    const isSignedIn = accountStatus?.state === 'signed_in';
    const showVoiceWhileLoading = accountStatus === null && voiceActive;
    if (signedOutSection) signedOutSection.hidden = isSignedIn || showVoiceWhileLoading;
    if (timelineEl) timelineEl.hidden = !isSignedIn && !showVoiceWhileLoading;
    if (formEl) formEl.hidden = !isSignedIn && !showVoiceWhileLoading;
    renderGuideBanner();

    if (!isSignedIn && !showVoiceWhileLoading) {
      if (liveTimerInterval) {
        clearInterval(liveTimerInterval);
        liveTimerInterval = null;
      }
      liveOrbCtrl?.destroy?.();
      liveOrbCtrl = null;
      emptyAvatarCtrl?.destroy?.();
      emptyAvatarCtrl = null;
      if (timelineEl) {
        delete timelineEl.dataset.emptyShellKey;
        delete timelineEl.dataset.emptySuggKey;
      }
      if (dynamicIslandEl) dynamicIslandEl.hidden = true;
      if (voiceBarEl) voiceBarEl.hidden = true;
      if (statusChip) statusChip.dataset.state = 'approval';
      if (statusText) statusText.textContent = t('popupSignedOut');
      updatePresenceAndContactHeader(null);
      return;
    }

    updateVoiceBarOnly();

    const isRunning = task?.status === 'running';
    if (sendBtn) {
      sendBtn.innerHTML = isRunning
        ? '<svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="6" width="12" height="12" rx="2.5"/></svg>'
        : '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M12 19V5M5 12l7-7 7 7"/></svg>';
      sendBtn.setAttribute('aria-label', isRunning ? t('stop') : t('send'));
    }

    if (!timelineEl) return;

    if (liveTimerInterval) {
      clearInterval(liveTimerInterval);
      liveTimerInterval = null;
    }
    liveOrbCtrl?.destroy?.();
    liveOrbCtrl = null;

    const messages = [...(task?.messages || []), ...(selectedTm.isDefault ? voiceTranscripts : [])];
    const restricted = isRestrictedUrl(activeTab?.url);
    const { charObj: emptyCharObj, petObj: emptyPetObj, isProOrMax: emptyIsPaid } = buildTeammateRenderSpec(selectedTm);
    const isEmpty = !messages.length && !task?.error && !concurrencyNotice && !quotaLimitNotice && !voiceState.error;

    if (isEmpty) {
      const suggs = buildContextSuggestions(pageContext, activeTab, locale);
      const emptyShellKey = JSON.stringify({
        restricted,
        locale,
        tmId: selectedTm.id,
        tmRole: selectedTm.role || '',
        emptyCharObj,
        emptyPetObj,
        emptyIsPaid,
      });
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
        const emptyTitleText = !selectedTm.isDefault && selectedTm.name
          ? selectedTm.name
          : (restricted ? t('restrictedTitle') : t('panelEmptyTitle'));
        const emptySubText = !selectedTm.isDefault && selectedTm.role
          ? selectedTm.role
          : '';
        empty.innerHTML = `
          <div class="sp-empty-pet" id="spEmptyPet"></div>
          <div class="yogi-empty-title"></div>
          <div class="yogi-empty-sub"></div>
          <div class="yogi-suggestions"></div>
        `;
        const emptyTitleEl = empty.querySelector('.yogi-empty-title');
        if (emptyTitleEl) emptyTitleEl.textContent = emptyTitleText;
        const emptySubEl = empty.querySelector('.yogi-empty-sub');
        if (emptySubEl) {
          emptySubEl.textContent = emptySubText;
          emptySubEl.hidden = !emptySubText;
        }
        const emptyPetEl = empty.querySelector('#spEmptyPet');
        if (globalThis.YogiPetRenderer && emptyPetEl) {
          emptyAvatarCtrl = globalThis.YogiPetRenderer.mountAvatar(emptyPetEl, {
            character: emptyCharObj,
            customPet: emptyPetObj,
            size: 52,
            state: petState,
            isProOrMax: emptyIsPaid,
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
        const hasText = typeof msg.text === 'string' && msg.text.trim().length > 0;
        const hasAtts = Array.isArray(msg.attachments) && msg.attachments.length > 0;
        if (hasText || hasAtts || msg.role === 'user') {
          const b = document.createElement('div');
          b.className = msg.role === 'user'
            ? 'yogi-bubble sp-msg-user yogi-bubble-user gb-enter'
            : 'yogi-bubble sp-msg-agent yogi-bubble-agent gb-enter';

          if (msg.role === 'agent' && globalThis.YogiMarkdown) {
            b.appendChild(globalThis.YogiMarkdown.render(msg.text || '', {
              copyLabel: t('copyBtn'),
              copiedLabel: t('copiedBtn'),
            }));
          } else if (hasText) {
            b.textContent = msg.text || '';
          }

          if (msg.role === 'user' && hasAtts) {
            const attRow = document.createElement('div');
            attRow.className = 'sp-msg-att-row';
            for (const att of msg.attachments) {
              if (!att || typeof att !== 'object') continue;
              const pill = document.createElement('span');
              pill.className = 'sp-msg-att-pill';
              const nameSpan = document.createElement('span');
              nameSpan.className = 'sp-msg-att-name';
              nameSpan.textContent = att.name || 'file';
              pill.appendChild(nameSpan);
              const sizeStr = formatFileSize(att.sizeBytes);
              if (sizeStr) {
                const sizeSpan = document.createElement('span');
                sizeSpan.className = 'sp-msg-att-size';
                sizeSpan.textContent = sizeStr;
                pill.appendChild(sizeSpan);
              }
              attRow.appendChild(pill);
            }
            b.appendChild(attRow);
          }

          if (msg.role === 'agent' && msg.searchMode === 'direct') {
            const escalateGoal = msg.searchGoal || lastUserGoal || task?.goal || '';
            const escBtn = document.createElement('button');
            escBtn.type = 'button';
            escBtn.className = 'sp-search-escalate-btn';
            if (escBtn.dataset) escBtn.dataset.escalateGoal = escalateGoal;
            escBtn.setAttribute?.('data-escalate-goal', escalateGoal);
            escBtn.textContent = tSafe(
              'searchEscalateToBrowser',
              locale === 'en' ? 'Search in browser tab' : '브라우저 탭에서 직접 검색하기'
            );
            escBtn.addEventListener('click', () => {
              if (!escalateGoal) return;
              void submitGoal(escalateGoal, { forceBrowserSearch: true });
            });
            b.appendChild(escBtn);
          }

          timelineEl.append(b);
        }

        if (Array.isArray(msg.artifacts) && msg.artifacts.length) {
          const artEl = renderArtifacts(msg.artifacts);
          if (artEl) timelineEl.append(artEl);
        }

        if (msg.role === 'agent' && hasText) {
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

    // Grok Bot Live Plan Card + Live Execution Cards (suppress re-enter animation for same taskId)
    const liveTaskId = task?.taskId || null;
    const alreadyMountedLive = Boolean(liveTaskId && mountedLiveTaskIds.has(liveTaskId));
    const markNoReenter = (el) => {
      if (!el || !alreadyMountedLive) return;
      if (el.dataset) el.dataset.noReenter = 'true';
      el.setAttribute?.('data-no-reenter', 'true');
    };

    const planCard = renderPlanCard(task?.plan, alreadyMountedLive);
    if (planCard) {
      if (liveTaskId && planCard.dataset) planCard.dataset.taskId = liveTaskId;
      timelineEl.append(planCard);
    }

    // Inline Pickle Live Activity Card (when liveActivity is present) or Legacy Background/Step Cards
    if (isRunning && task?.liveActivity) {
      const la = task.liveActivity;
      const liveCard = document.createElement('div');
      liveCard.id = 'spLiveActivityCard';
      liveCard.className = alreadyMountedLive ? 'sp-live-activity-card' : 'sp-live-activity-card gb-enter';
      if (liveTaskId && liveCard.dataset) liveCard.dataset.taskId = liveTaskId;
      if (la.kind && liveCard.dataset) liveCard.dataset.liveKind = la.kind;
      markNoReenter(liveCard);

      const startedAt = Number(la.startedAt) || Number(task.createdAt) || Date.now();
      const head = document.createElement('div');
      head.className = 'sp-live-head';

      const orbEl = document.createElement('div');
      orbEl.className = 'sp-live-orb';
      if (globalThis.YogiPetRenderer) {
        const { charObj, petObj, isProOrMax } = buildTeammateRenderSpec(selectedTm);
        liveOrbCtrl = globalThis.YogiPetRenderer.mountAvatar(orbEl, {
          character: charObj,
          customPet: petObj,
          size: 22,
          state: 'running',
          isProOrMax,
          interactive: false,
        });
      } else {
        orbEl.innerHTML = '<span class="pk-live-dot" data-live="true"></span>';
      }

      const metaEl = document.createElement('div');
      metaEl.className = 'sp-live-meta';

      const titleRow = document.createElement('div');
      titleRow.className = 'sp-live-title-row';

      const labelEl = document.createElement('span');
      labelEl.className = 'sp-live-label';
      labelEl.textContent = la.label || task.liveStatus || t('statusActing');
      titleRow.appendChild(labelEl);

      if (la.format) {
        const fmtBadge = document.createElement('span');
        fmtBadge.className = 'sp-live-format-badge';
        const cleanFmt = String(la.format).replace(/^\./, '').toUpperCase().slice(0, 6);
        fmtBadge.textContent = `.${cleanFmt}`;
        titleRow.appendChild(fmtBadge);
      }

      metaEl.appendChild(titleRow);

      if (la.detail) {
        const detailEl = document.createElement('div');
        detailEl.className = 'sp-live-detail';
        detailEl.textContent = la.detail;
        metaEl.appendChild(detailEl);
      }

      const rightEl = document.createElement('div');
      rightEl.className = 'sp-live-right';

      const timerEl = document.createElement('span');
      timerEl.id = 'spLiveTimer';
      timerEl.className = 'sp-live-timer';
      timerEl.textContent = formatElapsedTime(startedAt);
      rightEl.appendChild(timerEl);

      const stopLiveBtn = document.createElement('button');
      stopLiveBtn.type = 'button';
      stopLiveBtn.className = 'sp-live-stop-btn';
      stopLiveBtn.textContent = tSafe('liveActivityStop', locale === 'en' ? 'Stop' : '중지');
      stopLiveBtn.addEventListener('click', () => {
        chrome.runtime.sendMessage({ type: 'YOGI_STOP_TASK', taskId: task.taskId }).catch(() => {});
      });
      rightEl.appendChild(stopLiveBtn);

      head.append(orbEl, metaEl, rightEl);
      const shimmerEl = document.createElement('div');
      shimmerEl.className = 'pk-shimmer';

      liveCard.append(head, shimmerEl);
      timelineEl.append(liveCard);

      if (typeof setInterval === 'function') {
        liveTimerInterval = setInterval(() => {
          timerEl.textContent = formatElapsedTime(startedAt);
        }, 1000);
        liveTimerInterval?.unref?.();
      }
    } else if (task?.executionMode === 'background' && (isRunning || (task.status === 'done' && Number.isInteger(task.activeTabId)))) {
      const bgCard = document.createElement('div');
      bgCard.className = alreadyMountedLive ? 'sp-bg-live-card' : 'sp-bg-live-card gb-enter';
      bgCard.dataset.done = String(!isRunning);
      if (liveTaskId) bgCard.dataset.taskId = liveTaskId;
      markNoReenter(bgCard);
      bgCard.innerHTML = `
        <div class="sp-bg-live-left">
          <span class="sp-bg-live-dot" aria-hidden="true"></span>
          <div class="sp-bg-live-text">
            <span class="sp-bg-live-title"></span>
            <span class="sp-bg-live-sub"></span>
          </div>
        </div>
      `;
      const bgTitle = bgCard.querySelector('.sp-bg-live-title');
      if (bgTitle) bgTitle.textContent = isRunning ? t('bgModeRunningChip') : t('bgModeDoneChip');
      const bgSub = bgCard.querySelector('.sp-bg-live-sub');
      const subText = isRunning
        ? (task.liveStatus || t('statusThinking'))
        : (task.tabTitle || extractHost(task.tabUrl) || '');
      if (bgSub) {
        bgSub.textContent = subText;
        bgSub.hidden = !subText;
      }

      if (Number.isInteger(task.activeTabId)) {
        const viewBtn = document.createElement('button');
        viewBtn.type = 'button';
        viewBtn.className = 'gb-btn gb-btn-sm gb-btn-secondary';
        viewBtn.textContent = t('bgViewTabBtn');
        viewBtn.addEventListener('click', () => focusTab(task.activeTabId, task.windowId));
        bgCard.append(viewBtn);
      }
      timelineEl.append(bgCard);
    } else if (isRunning) {
      // Live activity shimmer for foreground execution
      const live = document.createElement('div');
      live.className = alreadyMountedLive ? 'yogi-step-live' : 'yogi-step-live gb-enter';
      if (liveTaskId && live.dataset) live.dataset.taskId = liveTaskId;
      markNoReenter(live);
      live.innerHTML = `<span class="gb-dots"><i></i><i></i><i></i></span><span class="gb-shimmer-text"></span>`;
      const shimmerTextEl = live.querySelector('.gb-shimmer-text');
      if (shimmerTextEl) shimmerTextEl.textContent = task.liveStatus || t('statusThinking');
      timelineEl.append(live);
    }

    // 1-Click Site-Control Permission Card (awaiting_permission)
    if (task?.status === 'awaiting_permission') {
      const perm = task.permissionRequest || {};
      const host = perm.host || extractHost(task.tabUrl || activeTab?.url) || 'this site';
      let originPattern = perm.origin || '';
      if (!originPattern) {
        try {
          const parsedUrl = new URL(task.tabUrl || activeTab?.url || '');
          originPattern = `${parsedUrl.origin}/*`;
        } catch {
          originPattern = 'https://*/*';
        }
      }
      const permCard = document.createElement('div');
      permCard.className = alreadyMountedLive ? 'sp-permission-card' : 'sp-permission-card gb-enter';
      if (liveTaskId && permCard.dataset) permCard.dataset.taskId = liveTaskId;
      markNoReenter(permCard);
      permCard.innerHTML = `
        <div class="sp-permission-head">
          <span class="sp-permission-badge">● <span data-perm="badge"></span></span>
          <span class="sp-permission-host" data-perm="host"></span>
        </div>
        <p class="sp-permission-title" data-perm="title"></p>
        <p class="sp-permission-desc" data-perm="desc"></p>
        <div class="sp-permission-actions">
          <button type="button" class="gb-btn gb-btn-sm gb-btn-primary" data-perm-act="site"></button>
          <button type="button" class="gb-btn gb-btn-sm gb-btn-secondary" data-perm-act="all"></button>
        </div>
        <p class="sp-permission-err" data-perm="err" hidden></p>
      `;
      permCard.querySelector('[data-perm="badge"]').textContent = tSafe('sitePermBadge', locale === 'en' ? 'Access needed' : '권한 필요');
      permCard.querySelector('[data-perm="host"]').textContent = host;
      permCard.querySelector('[data-perm="title"]').textContent = tSafe(
        'sitePermTitle',
        locale === 'en' ? `Allow Yogi to act on ${host}` : `${host}에서 작업하려면 권한이 필요해요`,
        { host }
      );
      permCard.querySelector('[data-perm="desc"]').textContent = tSafe(
        'sitePermDesc',
        locale === 'en' ? 'Once allowed, Yogi resumes your task right away.' : '한 번 허용하면 바로 이어서 작업해요.'
      );
      const siteBtn = permCard.querySelector('[data-perm-act="site"]');
      const allBtn = permCard.querySelector('[data-perm-act="all"]');
      const errEl = permCard.querySelector('[data-perm="err"]');
      siteBtn.textContent = tSafe('sitePermAllowSite', locale === 'en' ? 'Allow once for this site' : '이 사이트만 허용');
      allBtn.textContent = tSafe('sitePermAllowAll', locale === 'en' ? 'Always allow sites' : '모든 사이트 항상 허용');

      const handlePermGrant = async (origins) => {
        if (errEl) errEl.hidden = true;
        siteBtn.disabled = true;
        allBtn.disabled = true;
        try {
          const granted = typeof chrome?.permissions?.request === 'function'
            ? await chrome.permissions.request({ origins })
            : false;
          if (!granted) {
            if (errEl) {
              errEl.textContent = tSafe('sitePermDenied', locale === 'en' ? 'Permission was not granted. Click again to allow.' : '권한이 허용되지 않았어요. 다시 눌러 허용해 주세요.');
              errEl.hidden = false;
            }
            return;
          }
          await chrome.runtime.sendMessage({
            type: 'YOGI_RESUME_AFTER_PERMISSION',
            taskId: task.taskId,
            tabId: task.activeTabId || perm.tabId,
          }).catch(() => {});
          await refreshTasks();
        } catch {
          if (errEl) {
            errEl.textContent = tSafe('sitePermDenied', locale === 'en' ? 'Permission was not granted. Click again to allow.' : '권한이 허용되지 않았어요. 다시 눌러 허용해 주세요.');
            errEl.hidden = false;
          }
        } finally {
          siteBtn.disabled = false;
          allBtn.disabled = false;
        }
      };

      siteBtn.addEventListener('click', () => { void handlePermGrant([originPattern]); });
      allBtn.addEventListener('click', () => { void handlePermGrant(['https://*/*', 'http://*/*']); });
      timelineEl.append(permCard);
    }

    // Interactive ask_user / Needs your OK approval / choice / handoff / Vault card WITH inline freeform reply
    if (task?.status === 'awaiting_approval' && task.pendingApproval) {
      const pa = task.pendingApproval;
      const isVaultApproval = pa.reasonCode === 'vault_credential_fill';
      const card = document.createElement('div');
      card.className = alreadyMountedLive ? 'yogi-approval-card' : 'yogi-approval-card gb-enter';
      if (liveTaskId && card.dataset) card.dataset.taskId = liveTaskId;
      if (pa.reasonCode && card.dataset) {
        card.dataset.reason = pa.reasonCode;
        card.setAttribute?.('data-reason', pa.reasonCode);
      }
      markNoReenter(card);
      const badgeLabel = isVaultApproval
        ? tSafe('vaultApprovalBadge', locale === 'en' ? 'Yogi Vault Sign-In' : '요기 Vault 로그인')
        : (pa.kind === 'handoff' ? t('handoffBadge') : (pa.kind === 'choice' ? t('choiceBadge') : t('needsYourOk')));
      card.innerHTML = `
        <div class="yogi-approval-badge">● ${badgeLabel}</div>
        <div class="yogi-approval-question"></div>
        <div class="yogi-approval-actions"></div>
      `;
      const qEl = card.querySelector('.yogi-approval-question');
      const questionText = isVaultApproval ? (pa.question || pa.reason || '') : (pa.question || '');
      if (globalThis.YogiMarkdown) {
        qEl.appendChild(globalThis.YogiMarkdown.render(questionText, { copyLabel: t('copyBtn'), copiedLabel: t('copiedBtn') }));
      } else {
        qEl.textContent = questionText;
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

      if (!isVaultApproval) {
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
      }

      timelineEl.append(card);
    }

    // Paused resume card
    if (task?.status === 'paused') {
      const pauseCard = document.createElement('div');
      pauseCard.className = alreadyMountedLive ? 'yogi-approval-card' : 'yogi-approval-card gb-enter';
      if (liveTaskId && pauseCard.dataset) pauseCard.dataset.taskId = liveTaskId;
      markNoReenter(pauseCard);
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
        proBtn.addEventListener('click', () => openUpgradePaywall({ initialStep: 3, triggerFeature: 'teammates' }));
        box.append(proBtn);
      }
      timelineEl.append(up);
    }

    // Pro / Max Inline Credit Top-Up Card on weekly_limit or monthly_limit 429
    if (quotaLimitNotice && (quotaLimitNotice.plan === 'pro' || quotaLimitNotice.plan === 'max' || isPaidMultiTabPlan())) {
      const card = document.createElement('div');
      card.className = 'sp-topup-card gb-enter';
      card.dataset.limitReason = quotaLimitNotice.reason || 'weekly_limit';
      card.setAttribute?.('data-limit-reason', quotaLimitNotice.reason || 'weekly_limit');

      const isMonthly = quotaLimitNotice.reason === 'monthly_limit';
      const titleText = isMonthly
        ? tSafe('monthlyLimitTitle', locale === 'en' ? 'You’ve used this month’s credits' : '이번 달 크레딧을 모두 사용했어요')
        : tSafe('weeklyLimitTitle', locale === 'en' ? 'You’ve used this week’s credits' : '이번 주 크레딧을 모두 사용했어요');
      const resetFormatted = quotaLimitNotice.resetsAt
        ? (i18n?.formatResetDate?.(quotaLimitNotice.resetsAt, locale) || '')
        : '';
      const resetText = resetFormatted
        ? tSafe('limitResetHint', locale === 'en' ? 'Next reset: {date} · No automatic overage' : '다음 초기화: {date} · 자동 초과 과금 없음', { date: resetFormatted })
        : '';
      const hintText = tSafe('topupContinueHint', locale === 'en' ? 'Top up extra credits to continue right away.' : '기다리지 않고 추가 크레딧 팩으로 바로 이어갈 수 있어요.');

      const useUsd = accountStatus?.currency === 'USD'
        || (accountStatus?.currency !== 'KRW' && locale === 'en');
      const packs = Array.isArray(quotaLimitNotice.topupPacks) && quotaLimitNotice.topupPacks.length >= 2
        ? quotaLimitNotice.topupPacks
        : [
            { size: 'small', credits: 4500, priceKrw: 5000, priceUsdCents: 399 },
            { size: 'large', credits: 9500, priceKrw: 10000, priceUsdCents: 799 },
          ];

      const head = document.createElement('div');
      head.className = 'sp-topup-title';
      head.textContent = titleText;
      card.append(head);

      if (resetText) {
        const resetEl = document.createElement('div');
        resetEl.className = 'sp-topup-reset';
        resetEl.textContent = resetText;
        card.append(resetEl);
      }

      const subEl = document.createElement('div');
      subEl.className = 'sp-topup-sub';
      subEl.textContent = hintText;
      card.append(subEl);

      const actBox = document.createElement('div');
      actBox.className = 'sp-topup-actions';
      for (const pack of packs) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `gb-btn gb-btn-sm ${pack.size === 'small' ? 'gb-btn-primary' : 'gb-btn-secondary'}`;
        btn.dataset.spTopup = pack.size;
        btn.setAttribute?.('data-sp-topup', pack.size);
        const priceStr = useUsd
          ? `$${((Number(pack.priceUsdCents) || (pack.size === 'large' ? 799 : 399)) / 100).toFixed(2)}`
          : (locale === 'en' ? `₩${formatCreditsNum(pack.priceKrw)}` : `${formatCreditsNum(pack.priceKrw)}원`);
        btn.textContent = tSafe('topupPackBtn', '{price} · {credits} 크레딧', {
          price: priceStr,
          credits: formatCreditsNum(pack.credits),
        });
        btn.addEventListener('click', () => triggerInlineTopupCheckout(pack.size, btn));
        actBox.append(btn);
      }
      const activeTier = quotaLimitNotice.plan || accountStatus?.plan;
      if (activeTier === 'pro') {
        const maxBtn = document.createElement('button');
        maxBtn.type = 'button';
        maxBtn.className = 'gb-btn gb-btn-sm gb-btn-ghost';
        maxBtn.dataset.spUpgradeMax = 'true';
        maxBtn.setAttribute?.('data-sp-upgrade-max', 'true');
        maxBtn.textContent = tSafe('upgradeToMaxBtn', locale === 'en' ? 'Upgrade to Max (18,900 cr/mo)' : 'Max로 업그레이드 (월 18,900 크레딧)');
        maxBtn.addEventListener('click', () => openUpgradePaywall({ initialStep: 3 }));
        actBox.append(maxBtn);
      }
      card.append(actBox);

      if (quotaLimitNotice.checkoutError) {
        const ce = document.createElement('div');
        ce.className = 'sp-topup-err';
        ce.textContent = quotaLimitNotice.checkoutError;
        card.append(ce);
      }
      timelineEl.append(card);
    }

    // Errors
    const errText = task?.error || (voiceState.state === 'error' ? voiceState.error : '');
    if (errText && !(quotaLimitNotice && errText === quotaLimitNotice.message)) {
      const errBox = document.createElement('div');
      errBox.className = 'yogi-bubble-error gb-enter';
      errBox.textContent = errText;
      timelineEl.append(errBox);
    }

    if (liveTaskId) {
      if (isRunning || task?.status === 'awaiting_approval' || task?.status === 'paused' || (Array.isArray(task?.plan) && task.plan.length > 0)) {
        mountedLiveTaskIds.add(liveTaskId);
      } else {
        mountedLiveTaskIds.delete(liveTaskId);
      }
    }

    timelineEl.scrollTop = timelineEl.scrollHeight;
    globalThis.YogiInfoPopover?.mountInfoPopovers?.(document);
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
        const matchingRunning = Object.values(tasksById).find(
          (tk) => tk && tk.status === 'running' && (tk.activeTabId === activeTab.id || tk.childTabIds?.includes(activeTab.id))
        );
        if (matchingRunning) {
          selectedTaskId = matchingRunning.taskId;
          const tmId = matchingRunning.teammateId || matchingRunning.teammate?.id;
          if (tmId && getEffectiveTeammates().some((tm) => tm.id === tmId)) {
            selectedTeammateId = tmId;
          }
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

  async function submitGoal(goal, opts = {}) {
    concurrencyNotice = null;
    quotaLimitNotice = null;
    voiceTranscripts = [];
    tmCreatorOpen = false;
    if (!activeTab?.id) await refreshActiveTab();
    if (!activeTab?.id && !bgModeExplicit) return;

    // Free daily background task pre-check (1/day -> immediate Superwall pricing paywall)
    if (bgModeExplicit && isFreeBgLimitReached()) {
      openUpgradePaywall({ initialStep: 3, triggerFeature: 'background_task' });
      return;
    }

    // Strict Free 2nd-Tab Paywall Trigger (client-side guard before dispatch)
    const isFreePlan = !isPaidMultiTabPlan();
    const runningOtherTab = Object.values(tasksById).find(
      (tk) => tk && tk.status === 'running' && tk.activeTabId && activeTab?.id && tk.activeTabId !== activeTab.id
    );
    if (isFreePlan && runningOtherTab) {
      concurrencyNotice = {
        message: t('concurrencyUpsellFree'),
        runningTaskId: runningOtherTab.taskId,
      };
      render();
      openUpgradePaywall({ initialStep: 3, triggerFeature: 'teammates' });
      return;
    }

    const attachmentsToSend = pendingAttachments.length ? pendingAttachments.slice() : null;
    const executionMode = bgModeExplicit ? 'background' : 'auto';
    const resp = await chrome.runtime.sendMessage({
      type: 'YOGI_START_TASK',
      tabId: activeTab?.id || null,
      goal,
      fromSidePanel: true,
      teammateId: selectedTeammateId,
      executionMode,
      ...(attachmentsToSend ? { attachments: attachmentsToSend } : {}),
      ...(opts?.forceBrowserSearch ? { forceBrowserSearch: true } : {}),
    }).catch((err) => ({ ok: false, error: err?.message }));

    if (attachmentsToSend) {
      pendingAttachments = [];
      attachmentError = '';
      renderAttachmentBar();
    }

    if (!resp?.ok) {
      if (resp?.code === 'weekly_limit' || resp?.code === 'monthly_limit') {
        const limitPlan = resp.plan || accountStatus?.plan || 'free';
        if (limitPlan === 'free' || !isPaidMultiTabPlan()) {
          openUpgradePaywall({ initialStep: 3, triggerFeature: 'free_limit' });
          return;
        }
        quotaLimitNotice = {
          code: resp.code,
          reason: resp.reason || resp.code,
          plan: limitPlan,
          message: resp.error || '',
          resetsAt: resp.resetsAt || accountStatus?.usage?.resetsAt || null,
          weekly: resp.weekly || accountStatus?.usage?.weekly || null,
          monthly: resp.monthly || accountStatus?.usage?.monthly || null,
          extraCredits: resp.extraCredits ?? accountStatus?.extraCredits ?? 0,
          topupPacks: Array.isArray(resp.topupPacks) ? resp.topupPacks : accountStatus?.topupPacks,
        };
        render();
        return;
      }
      if (resp?.code === 'paywall_required' || resp?.code === 'background_daily_limit' || resp?.requiresUpgrade) {
        const feature = resp.feature || (resp.code === 'background_daily_limit' ? 'background_task' : 'teammates');
        openUpgradePaywall({ initialStep: 3, triggerFeature: feature });
        return;
      }
      if (resp?.code === 'concurrency_limit') {
        const running = Object.values(tasksById).find((tk) => tk.status === 'running');
        const freeUser = !isPaidMultiTabPlan();
        concurrencyNotice = {
          message: resp.error || (freeUser ? t('concurrencyUpsellFree') : t('concurrencyUpsellPro')),
          runningTaskId: running?.taskId || null,
        };
        render();
        if (freeUser || resp.plan === 'free') {
          openUpgradePaywall({ initialStep: 3, triggerFeature: 'teammates' });
        }
        return;
      }
      if (resp?.code === 'login') {
        accountStatus = { state: 'signed_out' };
        render();
        return;
      }
      const fallbackId = selectedTaskId || `err-${selectedTeammateId || 'local'}`;
      tasksById[fallbackId] = {
        ...(tasksById[fallbackId] || {}),
        taskId: fallbackId,
        teammateId: selectedTeammateId,
        activeTabId: activeTab?.id || null,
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
      if (resp.data.teammateId) selectedTeammateId = resp.data.teammateId;
    }
    render();
  }

  // ==================== Event Bindings ====================
  railToggleBtn?.addEventListener('click', () => {
    railManualPref = !railCollapsed;
    railCollapsed = railManualPref;
    renderRailToggle();
    chrome?.storage?.local?.set?.({ yogiRailCollapsed: railCollapsed })?.catch?.(() => {});
  });

  multiTabBtn?.addEventListener('click', () => {
    if (!isPaidMultiTabPlan()) {
      closeTeammateCreator();
      openUpgradePaywall({ initialStep: 3, triggerFeature: 'teammates' });
      return;
    }
    if (tmCreatorOpen && tmCreatorMode === 'create') {
      closeTeammateCreator();
    } else {
      openTeammateCreator();
    }
  });

  tmCreatorEl?.addEventListener('click', (e) => {
    e.stopPropagation();
  });

  tmCloseBtn?.addEventListener('click', closeTeammateCreator);

  tmNameInput?.addEventListener('input', () => {
    tmDraft.name = tmNameInput.value;
    tmErrorText = '';
    if (tmErrorEl) tmErrorEl.hidden = true;
    renderTeammatePreview();
  });

  tmRoleInput?.addEventListener('input', () => {
    tmDraft.role = tmRoleInput.value;
    renderTeammatePreview();
  });

  tmInstructionsInput?.addEventListener('input', () => {
    tmDraft.instructions = tmInstructionsInput.value;
  });

  tmSubmitBtn?.addEventListener('click', async () => {
    if (tmSubmitting) return;
    const cleanName = String(tmDraft.name || '').trim();
    if (!cleanName) {
      tmErrorText = t('teammateNameRequired');
      renderTeammateCreator();
      tmNameInput?.focus?.();
      return;
    }
    tmSubmitting = true;
    tmErrorText = '';
    renderTeammateCreator();
    try {
      if (tmCreatorMode === 'edit' && tmEditingId) {
        const resp = await chrome.runtime.sendMessage({
          type: 'YOGI_TEAMMATES_UPDATE',
          id: tmEditingId,
          patch: {
            name: cleanName,
            role: String(tmDraft.role || '').trim(),
            instructions: String(tmDraft.instructions || '').trim(),
            shape: tmDraft.shape,
            color: tmDraft.color,
            eyes: tmDraft.eyes,
            accessory: tmDraft.accessory,
          },
        }).catch((err) => ({ ok: false, error: err?.message }));
        if (!resp?.ok) {
          tmErrorText = resp?.error || '팀메이트를 저장하지 못했어요.';
          tmSubmitting = false;
          renderTeammateCreator();
          return;
        }
        closeTeammateCreator();
        await refreshTeammates();
      } else {
        const resp = await chrome.runtime.sendMessage({
          type: 'YOGI_TEAMMATES_CREATE',
          name: cleanName,
          role: String(tmDraft.role || '').trim(),
          instructions: String(tmDraft.instructions || '').trim(),
          shape: tmDraft.shape,
          color: tmDraft.color,
          eyes: tmDraft.eyes,
          accessory: tmDraft.accessory,
        }).catch((err) => ({ ok: false, error: err?.message }));

        if (!resp?.ok) {
          if (resp?.code === 'paywall_required' || resp?.requiresUpgrade) {
            closeTeammateCreator();
            openUpgradePaywall({ initialStep: 3, triggerFeature: resp.feature || 'teammates' });
            return;
          }
          tmErrorText = resp?.error || '팀메이트를 만들지 못했어요.';
          tmSubmitting = false;
          renderTeammateCreator();
          return;
        }
        closeTeammateCreator();
        if (resp.data?.id) {
          selectedTeammateId = resp.data.id;
          selectedTaskId = null;
        }
        await refreshTeammates();
        inputEl?.focus?.();
      }
    } finally {
      tmSubmitting = false;
    }
  });

  tmDeleteBtn?.addEventListener('click', async () => {
    if (tmSubmitting || !tmEditingId) return;
    tmSubmitting = true;
    renderTeammateCreator();
    try {
      const resp = await chrome.runtime.sendMessage({
        type: 'YOGI_TEAMMATES_DELETE',
        id: tmEditingId,
      }).catch((err) => ({ ok: false, error: err?.message }));
      if (!resp?.ok) {
        tmErrorText = resp?.error || '팀메이트를 삭제하지 못했어요.';
        tmSubmitting = false;
        renderTeammateCreator();
        return;
      }
      if (selectedTeammateId === tmEditingId) {
        selectedTeammateId = 'tm_default';
        selectedTaskId = null;
      }
      closeTeammateCreator();
      await refreshTeammates();
    } finally {
      tmSubmitting = false;
    }
  });

  bgModeBtn?.addEventListener('click', () => {
    if (!bgModeExplicit && isFreeBgLimitReached()) {
      openUpgradePaywall({ initialStep: 3, triggerFeature: 'background_task' });
      return;
    }
    bgModeExplicit = !bgModeExplicit;
    renderBgModeControls();
  });

  wakeWordBtn?.addEventListener('click', async () => {
    if (wakeWordState.enabled || wakeWordState.state === 'listening' || wakeWordState.state === 'paused_for_voice') {
      const resp = await chrome.runtime.sendMessage({ type: 'YOGI_WAKEWORD_DISABLE' }).catch(() => null);
      wakeWordState = { enabled: false, state: resp?.state || 'off', error: '' };
      renderWakeWordBtn();
      return;
    }
    let micPermState = 'unknown';
    try {
      if (navigator?.permissions?.query) {
        const perm = await navigator.permissions.query({ name: 'microphone' });
        micPermState = perm?.state || 'unknown';
      }
    } catch {}
    if (micPermState === 'prompt' || micPermState === 'denied') {
      chrome.runtime.sendMessage({ type: 'YOGI_OPEN_SETTINGS', section: 'wakeWordSection' }).catch(() => {
        chrome.runtime.openOptionsPage();
      });
      return;
    }
    if (micPermState !== 'granted') {
      try {
        if (navigator?.mediaDevices?.getUserMedia) {
          const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
          stream?.getTracks?.().forEach?.((track) => track.stop?.());
        } else {
          chrome.runtime.sendMessage({ type: 'YOGI_OPEN_SETTINGS', section: 'wakeWordSection' }).catch(() => {
            chrome.runtime.openOptionsPage();
          });
          return;
        }
      } catch {
        chrome.runtime.sendMessage({ type: 'YOGI_OPEN_SETTINGS', section: 'wakeWordSection' }).catch(() => {
          chrome.runtime.openOptionsPage();
        });
        return;
      }
    }
    const resp = await chrome.runtime.sendMessage({ type: 'YOGI_WAKEWORD_ENABLE', locale }).catch(() => null);
    if (resp?.state === 'permission_required' || resp?.code === 'permission_required') {
      wakeWordState = {
        enabled: false,
        state: 'permission_required',
        error: resp?.error || 'permission_required',
      };
      chrome.runtime.sendMessage({ type: 'YOGI_OPEN_SETTINGS', section: 'wakeWordSection' }).catch(() => {
        chrome.runtime.openOptionsPage();
      });
    } else if (resp?.ok) {
      wakeWordState = {
        enabled: resp.state === 'listening' || resp.state === 'paused_for_voice',
        state: resp.state || 'listening',
        error: resp.error || '',
      };
    }
    renderWakeWordBtn();
  });

  guideSkipBtn?.addEventListener('click', () => {
    firstUseGuide = { ...(firstUseGuide || {}), active: false, dismissed: true };
    renderGuideBanner();
    chrome.runtime.sendMessage({ type: 'YOGI_FIRST_USE_GUIDE_UPDATE', dismissed: true }).catch(() => {});
  });

  document.addEventListener('click', (e) => {
    if (!tmCreatorOpen) return;
    const path = typeof e.composedPath === 'function' ? e.composedPath() : null;
    if (
      (path && path.includes(tmCreatorEl)) ||
      tmCreatorEl?.contains(e.target) ||
      multiTabBtn?.contains(e.target) ||
      e.target?.closest?.('.sp-rail-edit')
    ) {
      return;
    }
    closeTeammateCreator();
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && tmCreatorOpen) {
      closeTeammateCreator();
    }
  });

  avatarBtn?.addEventListener('click', () => {
    const selectedTm = getSelectedTeammate();
    if (selectedTm && !selectedTm.isDefault) {
      openTeammateEditor(selectedTm);
      return;
    }
    chrome.runtime.sendMessage({ type: 'YOGI_OPEN_SETTINGS', section: 'character-studio' }).catch(() => {
      chrome.runtime.openOptionsPage();
    });
  });

  turboPill?.addEventListener('click', () => {
    chrome.runtime.sendMessage({ type: 'YOGI_OPEN_SETTINGS', section: 'turbo' }).catch(() => {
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
    closeTeammateCreator();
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
    quotaLimitNotice = null;
    voiceTranscripts = [];
    pendingAttachments = [];
    attachmentError = '';
    renderAttachmentBar();
    historyOpen = false;
    closeTeammateCreator();
    const current = getSelectedTask();
    if (current) {
      mountedLiveTaskIds.delete(current.taskId);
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

  islandViewTabBtn?.addEventListener('click', (e) => {
    e.stopPropagation?.();
    const task = getSelectedTask();
    if (Number.isInteger(task?.activeTabId)) {
      focusTab(task.activeTabId, task.windowId);
    }
  });

  islandStopBtn?.addEventListener('click', (e) => {
    e.stopPropagation?.();
    const task = getSelectedTask();
    if (task?.taskId) {
      chrome.runtime.sendMessage({ type: 'YOGI_STOP_TASK', taskId: task.taskId }).catch(() => {});
    }
  });

  dynamicIslandEl?.addEventListener('click', (e) => {
    if (e.target?.closest?.('button')) return;
    const approvalCard = timelineEl?.querySelector?.('.yogi-approval-card, #spLiveActivityCard');
    if (approvalCard?.scrollIntoView) {
      approvalCard.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    const task = getSelectedTask();
    if (Number.isInteger(task?.activeTabId)) {
      focusTab(task.activeTabId, task.windowId);
    }
  });

  attachBtn?.addEventListener('click', () => {
    fileInputEl?.click?.();
  });

  fileInputEl?.addEventListener('change', async () => {
    const files = fileInputEl.files;
    if (files && files.length > 0) {
      await handleAttachFiles(files);
    }
    fileInputEl.value = '';
  });

  const dropTarget = chatStageEl || timelineEl;
  dropTarget?.addEventListener?.('dragenter', (e) => {
    if (!e?.dataTransfer?.types?.includes?.('Files')) return;
    e.preventDefault?.();
    dragDepth += 1;
    if (dropOverlayEl) dropOverlayEl.hidden = false;
  });

  dropTarget?.addEventListener?.('dragover', (e) => {
    if (!e?.dataTransfer?.types?.includes?.('Files')) return;
    e.preventDefault?.();
  });

  dropTarget?.addEventListener?.('dragleave', (e) => {
    if (!e?.dataTransfer?.types?.includes?.('Files')) return;
    dragDepth = Math.max(0, dragDepth - 1);
    if (dragDepth === 0 && dropOverlayEl) dropOverlayEl.hidden = true;
  });

  dropTarget?.addEventListener?.('drop', async (e) => {
    e.preventDefault?.();
    dragDepth = 0;
    if (dropOverlayEl) dropOverlayEl.hidden = true;
    const files = e?.dataTransfer?.files;
    if (files && files.length > 0) {
      await handleAttachFiles(files);
    }
  });

  inputEl?.addEventListener?.('paste', async (e) => {
    const dtFiles = e?.clipboardData?.files;
    if (dtFiles && dtFiles.length > 0) {
      e.preventDefault?.();
      await handleAttachFiles(dtFiles);
      return;
    }
    const items = e?.clipboardData?.items;
    if (!items || !items.length) return;
    const imageFiles = [];
    for (const item of items) {
      if (item?.kind === 'file' && /^image\//i.test(item.type || '')) {
        const f = item.getAsFile?.();
        if (f) imageFiles.push(f);
      }
    }
    if (imageFiles.length > 0) {
      e.preventDefault?.();
      await handleAttachFiles(imageFiles);
    }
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
      await refreshTeammates();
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

  function handleFormSubmit(e) {
    e?.preventDefault?.();
    const task = getSelectedTask();
    if (task?.status === 'running') {
      chrome.runtime.sendMessage({ type: 'YOGI_STOP_TASK', taskId: task.taskId }).catch(() => {});
      return;
    }
    const goal = String(inputEl?.value || '').trim();
    if (!goal && pendingAttachments.length === 0) return;
    const effectiveGoal = goal || (locale === 'en' ? 'Please read and help with the attached file(s).' : '첨부한 파일을 읽고 도와줘.');
    if (inputEl) {
      inputEl.value = '';
      autoGrowComposer();
    }

    // Route bottom composer reply directly into awaiting ask_user / approval task!
    if (task?.status === 'awaiting_approval' && task.pendingApproval) {
      chrome.runtime.sendMessage({
        type: 'YOGI_RESOLVE_APPROVAL',
        taskId: task.taskId,
        decision: 'select',
        option: effectiveGoal,
      }).catch(() => {});
      return;
    }

    submitGoal(effectiveGoal);
  }

  formEl?.addEventListener('submit', handleFormSubmit);

  inputEl?.addEventListener?.('input', autoGrowComposer);

  inputEl?.addEventListener?.('keydown', (e) => {
    if (e.isComposing || e.keyCode === 229) return;
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault?.();
      handleFormSubmit(e);
    }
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

  // Live broadcasts from background orchestrator, teammates, paywall & voice
  chrome?.runtime?.onMessage?.addListener((msg) => {
    if (!msg || typeof msg.type !== 'string') return;
    if (msg.type === 'YOGI_QUOTA_LIMIT') {
      const limitPlan = msg.plan || accountStatus?.plan || 'free';
      if (limitPlan === 'free' || (!accountStatus?.isPaid && limitPlan !== 'pro' && limitPlan !== 'max')) {
        openUpgradePaywall({ initialStep: 3, triggerFeature: 'free_limit' });
        return;
      }
      quotaLimitNotice = {
        code: msg.code || msg.reason || 'weekly_limit',
        reason: msg.reason || msg.code || 'weekly_limit',
        plan: limitPlan,
        message: msg.message || '',
        resetsAt: msg.resetsAt || accountStatus?.usage?.resetsAt || null,
        weekly: msg.weekly || accountStatus?.usage?.weekly || null,
        monthly: msg.monthly || accountStatus?.usage?.monthly || null,
        extraCredits: msg.extraCredits ?? accountStatus?.extraCredits ?? 0,
        topupPacks: Array.isArray(msg.topupPacks) ? msg.topupPacks : accountStatus?.topupPacks,
      };
      render();
      return;
    }
    if (msg.type === 'YOGI_PAYWALL_REQUIRED') {
      openUpgradePaywall({
        initialStep: 3,
        triggerFeature: msg.feature || null,
      });
      return;
    }
    if (msg.type === 'YOGI_NOTIFICATION_CLICKED') {
      if (msg.teammateId && getEffectiveTeammates().some((tm) => tm.id === msg.teammateId)) {
        selectedTeammateId = msg.teammateId;
      }
      if (msg.taskId && tasksById[msg.taskId]) {
        selectedTaskId = msg.taskId;
      }
      render();
      return;
    }
    if (msg.type === 'YOGI_TEAMMATES_UPDATED' && Array.isArray(msg.teammates)) {
      teammates = msg.teammates;
      if (Number.isInteger(msg.cap) && msg.cap > 0) teammatesCap = msg.cap;
      if (!teammates.some((tm) => tm.id === selectedTeammateId)) {
        selectedTeammateId = teammates.find((tm) => tm.isDefault)?.id || teammates[0]?.id || 'tm_default';
      }
      render();
      return;
    }
    if (msg.type === 'YOGI_TASKS_UPDATED') {
      tasksById = msg.tasksById || {};
      if (msg.focusTaskId && tasksById[msg.focusTaskId]) {
        selectedTaskId = msg.focusTaskId;
        const focusTmId = tasksById[msg.focusTaskId].teammateId || tasksById[msg.focusTaskId].teammate?.id;
        if (focusTmId && getEffectiveTeammates().some((tm) => tm.id === focusTmId)) {
          selectedTeammateId = focusTmId;
        }
      } else if (selectedTaskId && !tasksById[selectedTaskId]) {
        selectedTaskId = null;
      }
      render();
      if (msg.focusTaskId && tasksById[msg.focusTaskId]?.status === 'done') {
        refreshStatus();
        refreshTeammates();
      }
    }
    if (msg.type === 'YOGI_VOICE_EVENT') {
      const prevState = voiceState.state;
      const prevMuted = voiceState.muted;
      const prevError = voiceState.error;
      if (msg.state === 'ended') {
        voiceState = { state: 'idle', transcript: '', userTranscript: '', error: '', muted: false, micLevel: 0 };
        render();
        return;
      }
      const nextState = msg.state || voiceState.state;
      const nextMuted = msg.muted !== undefined ? Boolean(msg.muted) : voiceState.muted;
      const nextError = msg.error !== undefined ? (msg.error || '') : (msg.state && msg.state !== 'error' ? '' : voiceState.error);
      voiceState = {
        state: nextState,
        transcript: msg.transcript !== undefined ? msg.transcript : voiceState.transcript,
        userTranscript: msg.userTranscript || voiceState.userTranscript,
        muted: nextMuted,
        micLevel: msg.micLevel !== undefined ? Number(msg.micLevel) : voiceState.micLevel,
        error: nextError,
      };
      if (msg.userTranscript) {
        voiceTranscripts.push({ role: 'user', text: msg.userTranscript });
        if (voiceTranscripts.length > 16) voiceTranscripts = voiceTranscripts.slice(-16);
      }
      if (msg.assistantTranscriptDone) {
        voiceTranscripts.push({ role: 'agent', text: msg.assistantTranscriptDone });
        if (voiceTranscripts.length > 16) voiceTranscripts = voiceTranscripts.slice(-16);
      }
      const barAlreadyVisible = Boolean(voiceBarEl && !voiceBarEl.hidden);
      const needsFullRender = !barAlreadyVisible
        || voiceState.state === 'idle'
        || nextState !== prevState
        || nextMuted !== prevMuted
        || Boolean(msg.userTranscript)
        || Boolean(msg.assistantTranscriptDone)
        || Boolean(msg.error)
        || nextError !== prevError;
      if (needsFullRender) {
        render();
      } else {
        updateVoiceBarOnly();
      }
      return;
    }
    if (msg.type === 'YOGI_WAKEWORD_EVENT') {
      wakeWordState = {
        enabled: Boolean(msg.enabled),
        state: msg.state || (msg.enabled ? 'listening' : 'off'),
        error: msg.error || '',
      };
      renderWakeWordBtn();
      return;
    }
    if (msg.type === 'YOGI_TASK_CONFETTI') {
      if (confettiEnabled !== false && typeof globalThis.YogiConfetti?.burst === 'function') {
        globalThis.YogiConfetti.burst({
          color: msg.color || undefined,
          palette: Array.isArray(msg.palette) ? msg.palette : undefined,
          container: timelineEl || undefined,
        });
      }
      return;
    }
    if (msg.type === 'YOGI_CUSTOM_PET_UPDATED') {
      if (msg.character !== undefined) {
        character = msg.character || null;
      }
      if (msg.isProOrMax !== undefined) {
        cachedPlanIsPaid = Boolean(msg.isProOrMax);
      }
      if (msg.customPet?.dataUrl) {
        customPet = msg.customPet;
        render();
      } else if (msg.customPet === null) {
        customPet = null;
        render();
      } else {
        chrome.storage?.local?.get?.('yogiActiveCustomPet')
          .then((res) => {
            customPet = res?.yogiActiveCustomPet || null;
            render();
          })
          .catch(() => {
            render();
          });
      }
      return;
    }
    if (msg.type === 'YOGI_FIRST_USE_GUIDE_SYNC' && msg.guide) {
      firstUseGuide = msg.guide;
      renderGuideBanner();
    }
  });

  chrome?.tabs?.onActivated?.addListener(() => {
    refreshActiveTab({ refreshContext: true });
  });

  chrome?.tabs?.onUpdated?.addListener((tabId, info) => {
    if (activeTab?.id === tabId && (info.url || info.title || info.status === 'complete')) {
      refreshActiveTab({ refreshContext: Boolean(info.url || info.status === 'complete') });
    }
  });

  chrome?.storage?.onChanged?.addListener((changes, area) => {
    if (area === 'sync') {
      if (changes.theme?.newValue) {
        if (document.documentElement?.dataset) document.documentElement.dataset.theme = changes.theme.newValue;
        applyActiveCharacterTheme();
      }
      if (changes.locale?.newValue) {
        locale = changes.locale.newValue;
        render();
      }
      if (changes.yogiCharacter) {
        character = changes.yogiCharacter.newValue || null;
        render();
        refreshTeammates();
      }
      if (changes.confettiEnabled) {
        confettiEnabled = changes.confettiEnabled.newValue !== false;
      }
      if (changes.wakeWordEnabled) {
        refreshWakeWordState();
      }
      if (changes.turboMode) {
        turboMode = Boolean(changes.turboMode.newValue);
        renderTurboPill();
      }
    } else if (area === 'local') {
      if (changes.yogiActiveCustomPet) {
        customPet = changes.yogiActiveCustomPet.newValue || null;
        render();
      }
      if (changes.yogiPlanIsPaid) {
        cachedPlanIsPaid = Boolean(changes.yogiPlanIsPaid.newValue);
        render();
      }
      if (changes.yogiLegacyProBannerDismissed) {
        legacyUpgradeDismissed = Boolean(changes.yogiLegacyProBannerDismissed.newValue);
        render();
      }
      if (changes.yogiRailCollapsed) {
        railManualPref = typeof changes.yogiRailCollapsed.newValue === 'boolean'
          ? changes.yogiRailCollapsed.newValue
          : null;
        renderRailToggle();
      }
      if (changes.yogiFirstUseGuide) {
        firstUseGuide = changes.yogiFirstUseGuide.newValue || null;
        renderGuideBanner();
      }
    }
  });

  globalThis.matchMedia?.('(prefers-color-scheme: dark)')?.addEventListener?.('change', () => {
    applyActiveCharacterTheme();
  });

  async function refreshWakeWordState() {
    try {
      const resp = await chrome.runtime.sendMessage({ type: 'YOGI_GET_WAKEWORD_STATE' });
      if (resp?.ok && resp.data) {
        wakeWordState = {
          enabled: Boolean(resp.data.enabled),
          state: resp.data.state || (resp.data.enabled ? 'listening' : 'off'),
          error: resp.data.error || '',
        };
      }
    } catch {}
    renderWakeWordBtn();
  }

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
        chrome.storage.sync.get(['theme', 'yogiCharacter', 'confettiEnabled', 'wakeWordEnabled', 'turboMode']),
        chrome.storage.local.get([
          'yogiActiveCustomPet',
          'yogiLegacyProBannerDismissed',
          'yogiPlanIsPaid',
          'yogiRailCollapsed',
          'yogiFirstUseGuide',
        ]),
      ]);
      if (document.documentElement?.dataset) {
        document.documentElement.dataset.theme = sync?.theme || 'system';
      }
      character = sync?.yogiCharacter || null;
      confettiEnabled = sync?.confettiEnabled !== false;
      wakeWordState.enabled = Boolean(sync?.wakeWordEnabled);
      turboMode = Boolean(sync?.turboMode);
      customPet = local?.yogiActiveCustomPet || null;
      legacyUpgradeDismissed = Boolean(local?.yogiLegacyProBannerDismissed);
      cachedPlanIsPaid = Boolean(local?.yogiPlanIsPaid);
      railManualPref = typeof local?.yogiRailCollapsed === 'boolean' ? local.yogiRailCollapsed : null;
      firstUseGuide = local?.yogiFirstUseGuide || null;
    } catch {}
    applyActiveCharacterTheme();
    syncRailCollapseState();
    renderRailToggle();
    renderWakeWordBtn();
    renderTurboPill();
    renderHeaderCharacter('idle');
    globalThis.YogiInfoPopover?.mountInfoPopovers?.(document);
    await Promise.all([
      refreshActiveTab({ refreshContext: true }),
      refreshStatus(),
      refreshTeammates(),
      refreshTasks(),
      refreshVoiceState(),
      refreshWakeWordState(),
    ]);
  })();
})();
