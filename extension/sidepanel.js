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
  let soundEffectsEnabled = true;
  let chatBubbleColor = 'default';
  let voiceBarMinimized = false;
  let onboardingToastTimer = null;
  const expandedTraceTasks = new Set();
  let turboMode = false;
  let firstUseGuide = null;
  let tmRowsBuiltKey = '';
  let pendingAttachments = [];
  let attachmentError = '';
  let attachmentErrorTimer = null;
  let liveTimerInterval = null;
  let liveOrbCtrl = null;
  let dragDepth = 0;
  let plusMenuOpen = false;
  let selectedTool = null; // null | 'web_search' | 'browser_auto' | 'draw_annotate' | 'create_file' | 'generate_image'
  let activePageQuote = null; // { text, url, title }
  let dismissedQuoteText = '';
  let inviteModalOpen = false;
  let referralSummary = null;
  let updateInfo = null;
  let lastQuotaModalSig = '';
  let lastQuotaModalAt = 0;
  const seenQuotaTaskIds = new Set();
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
  const liveSublineEl = document.getElementById('spLiveSubline');
  const contactSub = document.getElementById('spContactSub');
  const roleChip = document.getElementById('spRoleChip');
  const statusChip = document.getElementById('spStatusChip');
  const statusText = document.getElementById('spStatusText');
  const turboPill = document.getElementById('spTurboPill');
  const planBtn = document.getElementById('spPlanBtn');
  const historyBtn = document.getElementById('spHistoryBtn');
  const newTaskBtn = document.getElementById('spNewChatBtn') || document.getElementById('spNewTaskBtn');
  const inviteBtn = document.getElementById('spInviteBtn');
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
  const contextBarEl = document.getElementById('spContextBar');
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
  const voiceMinimizeBtn = document.getElementById('spVoiceMinimizeBtn');
  const onboardingToastEl = document.getElementById('spOnboardingToast');
  const muteVoiceBtn = document.getElementById('spMuteVoiceBtn');
  const stopVoiceBtn = document.getElementById('spStopVoiceBtn');
  const formEl = document.getElementById('spForm');
  const plusMenuEl = document.getElementById('spPlusMenu');
  const activeChipsEl = document.getElementById('spActiveChips');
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

  // Invite Modal refs
  const inviteModalEl = document.getElementById('spInviteModal');
  const inviteCloseBtn = document.getElementById('spInviteCloseBtn');
  const inviteLoadingEl = document.getElementById('spInviteLoading');
  const inviteSignedOutEl = document.getElementById('spInviteSignedOut');
  const inviteSignInBtn = document.getElementById('spInviteSignInBtn');
  const inviteContentEl = document.getElementById('spInviteContent');
  const inviteLinkTextEl = document.getElementById('spInviteLinkText');
  const inviteCopyBtn = document.getElementById('spInviteCopyBtn');
  const inviteQualifiedBadge = document.getElementById('spInviteQualifiedBadge');
  const inviteEarnedBadge = document.getElementById('spInviteEarnedBadge');
  const inviteProgressFill = document.getElementById('spInviteProgressFill');
  const inviteMs5El = document.getElementById('spInviteMs5');
  const inviteMs10El = document.getElementById('spInviteMs10');
  const inviteClaimedBadge = document.getElementById('spInviteClaimedBadge');
  const inviteClaimToggleBtn = document.getElementById('spInviteClaimToggleBtn');
  const inviteClaimForm = document.getElementById('spInviteClaimForm');
  const inviteCodeInput = document.getElementById('spInviteCodeInput');
  const inviteClaimBtn = document.getElementById('spInviteClaimBtn');
  const inviteClaimMsg = document.getElementById('spInviteClaimMsg');
  const inviteErrorEl = document.getElementById('spInviteError');

  // Outdated Version Update Modal refs
  const updateModalEl = document.getElementById('spUpdateModal');
  const updateTitleEl = document.getElementById('spUpdateTitle');
  const updateBodyEl = document.getElementById('spUpdateBody');
  const updatePrimaryBtn = document.getElementById('spUpdatePrimaryBtn');
  const updateLaterBtn = document.getElementById('spUpdateLaterBtn');

  const TOOL_META = Object.freeze({
    web_search: {
      key: 'toolWebSearch',
      ko: '웹 검색',
      en: 'Web Search',
      icon: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>',
    },
    browser_auto: {
      key: 'toolBrowserAuto',
      ko: '브라우저 직접 조작',
      en: 'Browser Control',
      icon: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m4 4 7.07 17 2.51-7.39L21 11.07 4 4Z"/></svg>',
    },
    draw_annotate: {
      key: 'toolDrawAnnotate',
      ko: '화면에 그리기·설명',
      en: 'Draw & Annotate',
      icon: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 1 1 3 3L7 19l-4 1 1-4Z"/></svg>',
    },
    create_file: {
      key: 'toolCreateFile',
      ko: '문서·파일 만들기',
      en: 'Create File',
      icon: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z"/><polyline points="14 2 14 8 20 8"/></svg>',
    },
    generate_image: {
      key: 'toolGenerateImage',
      ko: '이미지 생성',
      en: 'Generate Image',
      icon: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.09-3.09a2 2 0 0 0-2.82 0L6 21"/></svg>',
    },
  });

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

  function resolveShapeDefaultName(shape) {
    return globalThis.YogiPetRenderer?.getDefaultNameForShape?.(shape || 'cursor', locale) || t('brand');
  }

  function getEffectiveTeammates() {
    const primaryShape = character?.shape || 'cursor';
    const primaryName = (typeof character?.name === 'string' && character.name.trim())
      ? character.name.trim()
      : resolveShapeDefaultName(primaryShape);
    if (Array.isArray(teammates) && teammates.length > 0) {
      return teammates.map((tm) => {
        if (!tm?.isDefault) return tm;
        const effShape = character?.shape || tm.shape || 'cursor';
        const charName = typeof character?.name === 'string' ? character.name.trim() : '';
        const tmName = typeof tm.name === 'string' ? tm.name.trim() : '';
        const tmIsDefaultShapeName = Boolean(tmName && globalThis.YogiPetRenderer?.isDefaultShapeName?.(tmName));
        const resolvedName = charName
          || (tmName && !tmIsDefaultShapeName ? tmName : resolveShapeDefaultName(effShape));
        return {
          ...tm,
          name: resolvedName,
          shape: effShape,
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
      shape: primaryShape,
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
    if (brandTitle) brandTitle.textContent = (selectedTm.name && selectedTm.name.trim()) ? selectedTm.name.trim() : resolveShapeDefaultName(selectedTm.shape);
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
    if (historyBtn) {
      const histTip = t('historyBtnTitle');
      historyBtn.title = histTip;
      historyBtn.setAttribute?.('aria-label', histTip);
    }
    if (newTaskBtn) {
      const newTip = t('newChat');
      newTaskBtn.title = newTip;
      newTaskBtn.setAttribute?.('aria-label', newTip);
    }
    if (inviteBtn) {
      const invTip = tSafe('inviteBtnTitle', locale === 'en' ? 'Invite friends' : '친구 초대');
      inviteBtn.title = invTip;
      inviteBtn.setAttribute?.('aria-label', invTip);
    }
    if (settingsBtn) {
      const setTip = t('openSettings');
      settingsBtn.title = setTip;
      settingsBtn.setAttribute?.('aria-label', setTip);
    }
    if (historySearch) historySearch.placeholder = t('historySearchPh');
    if (feedbackBtn) {
      const fbLabel = tSafe('feedbackLabel', locale === 'en' ? 'Feedback' : '개선 의견');
      feedbackBtn.title = fbLabel;
      feedbackBtn.setAttribute?.('aria-label', fbLabel);
    }
    if (attachBtn) {
      const plusLabel = tSafe('plusMenuLabel', locale === 'en' ? 'Add files or tools' : '도구 및 파일 추가');
      attachBtn.title = plusLabel;
      attachBtn.setAttribute?.('aria-label', plusLabel);
    }
    if (plusMenuEl) {
      plusMenuEl.setAttribute?.('aria-label', tSafe('plusMenuLabel', locale === 'en' ? 'Add files or tools' : '도구 및 파일 추가'));
    }
    if (inviteCodeInput) {
      inviteCodeInput.placeholder = tSafe('inviteCodePlaceholder', locale === 'en' ? 'Enter invite code or link' : '초대 코드 또는 초대 링크 입력');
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
    if (turboPill) {
      turboPill.hidden = !turboMode;
      turboPill.textContent = tSafe('turboPillText', 'TURBO');
      const tip = tSafe(
        'turboChipOffTip',
        locale === 'en' ? 'Turbo Mode on · Click to turn off' : '터보 모드 켜짐 · 클릭해서 끄기',
      );
      turboPill.title = tip;
      turboPill.setAttribute?.('aria-label', tip);
    }
    renderPlusMenu();
    renderActiveChips();
  }

  function applyChatBubbleColor(preset = chatBubbleColor) {
    const allowed = new Set(['default', 'black', 'cream', 'lavender', 'teal']);
    const clean = allowed.has(preset) ? preset : 'default';
    chatBubbleColor = clean;
    if (document.documentElement?.dataset) {
      document.documentElement.dataset.bubbleColor = clean;
    }
    document.documentElement?.setAttribute?.('data-bubble-color', clean);
  }

  function showOnboardingToast(text) {
    if (!onboardingToastEl || !text) return;
    onboardingToastEl.textContent = text;
    onboardingToastEl.hidden = false;
    if (onboardingToastTimer) clearTimeout(onboardingToastTimer);
    onboardingToastTimer = setTimeout(() => {
      if (onboardingToastEl) onboardingToastEl.hidden = true;
    }, 5200);
  }

  function renderPlanPill() {
    if (!planBtn) return;
    // v2.10: Zero credit counters, progress bars, or upgrade pills in the Side Panel header.
    planBtn.hidden = true;
    planBtn.textContent = '';
    planBtn.title = '';
    planBtn.setAttribute?.('aria-hidden', 'true');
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
    const hideToggle = list.length <= 1 && !tmCreatorOpen && railManualPref !== false;
    if (shellEl) {
      if (shellEl.dataset) shellEl.dataset.railCollapsed = String(railCollapsed);
      shellEl.setAttribute?.('data-rail-collapsed', String(railCollapsed));
    }
    if (railToggleBtn) {
      railToggleBtn.hidden = hideToggle;
      const tip = railCollapsed
        ? tSafe('railToggleExpand', locale === 'en' ? 'Expand teammate rail' : '팀메이트 레일 펼치기')
        : tSafe('railToggleCollapse', locale === 'en' ? 'Collapse teammate rail' : '팀메이트 레일 접기');
      railToggleBtn.setAttribute?.('aria-expanded', String(!railCollapsed));
      railToggleBtn.title = tip;
      railToggleBtn.setAttribute?.('aria-label', tip);
    }
    if (railCountBadge) {
      const showCount = !hideToggle && railCollapsed && list.length > 1;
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
    const guideStep = Number(firstUseGuide?.step);
    const shouldShow = Boolean(
      isSignedIn &&
      firstUseGuide?.active &&
      !firstUseGuide?.dismissed &&
      (guideStep === 2 || guideStep === 3 || firstUseGuide?.state === 'first_task')
    );
    guideBannerEl.hidden = !shouldShow;
    if (!shouldShow) return;

    if (guideTitleEl) {
      guideTitleEl.textContent = tSafe(
        'guideStep2Title',
        locale === 'en' ? 'Try asking Yogi anything!' : '이제 아무 일이나 한 번 시켜보세요!'
      );
    }
    if (guideBodyEl) {
      guideBodyEl.textContent = tSafe(
        'guideStep2Body',
        locale === 'en'
          ? 'Tap a starter below or start Live Voice — works in Auto and Guide-Only modes.'
          : '아래 예시를 누르거나 실시간 음성으로 말을 걸어 보세요. 첫 작업을 마치면 환영 보너스를 드려요.'
      );
    }
    if (guideSkipBtn) {
      guideSkipBtn.textContent = tSafe('guideSkipBtn', locale === 'en' ? 'Skip' : '건너뛰기');
    }
    if (guideChipsEl) {
      guideChipsEl.innerHTML = '';
      const starterChips = locale === 'en'
        ? [
            { label: 'Summarize this page in 3 bullets', prompt: 'Summarize this page in 3 short bullets.' },
            { label: 'Check today’s weather in Seoul', prompt: 'What is the weather in Seoul today?' },
            { label: 'Point out the search box here', prompt: 'Highlight where the search box is on this page.' },
          ]
        : [
            { label: '이 페이지 3줄로 정리해 줘', prompt: '이 페이지 3줄로 정리해 줘' },
            { label: '오늘 서울 날씨 알려줘', prompt: '오늘 서울 날씨 알려줘' },
            { label: '여기서 검색창 위치 짚어줘', prompt: '여기서 검색창 위치 짚어줘' },
          ];
      for (const s of starterChips) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'sp-guide-chip';
        btn.textContent = s.label;
        btn.title = s.prompt;
        btn.addEventListener('click', () => {
          globalThis.YogiSoundEffects?.playGuideStep?.();
          void submitGoal(s.prompt);
        });
        guideChipsEl.append(btn);
      }
      const voiceRow = document.createElement('div');
      voiceRow.className = 'sp-guide-voice-row';
      const voiceCta = document.createElement('button');
      voiceCta.type = 'button';
      voiceCta.id = 'spGuideVoiceBtn';
      voiceCta.className = 'sp-guide-voice-btn';
      voiceCta.innerHTML = `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M4 10v4M8 7v10M12 4v16M16 7v10M20 10v4"/></svg><span>${locale === 'en' ? 'Try Live Voice' : '실시간 음성으로 말해보기'}</span>`;
      voiceCta.addEventListener('click', () => {
        void toggleLiveVoiceSession({ fromOnboarding: true });
      });
      voiceRow.appendChild(voiceCta);
      guideChipsEl.append(voiceRow);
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
    renderPlusMenu();
    renderActiveChips();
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
    if (tmPreviewName) tmPreviewName.textContent = tmDraft.name.trim() || resolveShapeDefaultName(tmDraft.shape);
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
          const prevShape = tmDraft.shape;
          tmDraft.shape = id;
          const R = globalThis.YogiPetRenderer;
          const curName = String(tmDraft.name || '').trim();
          const isDefaultish = !curName
            || Boolean(R?.isDefaultShapeName?.(curName))
            || curName === R?.getDefaultNameForShape?.(prevShape, locale);
          if (isDefaultish) {
            tmDraft.name = resolveShapeDefaultName(id);
            if (tmNameInput) tmNameInput.value = tmDraft.name;
          }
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
    const targetUrl = task?.tabUrl || activeTab?.url;
    const restricted = isRestrictedUrl(targetUrl);
    if (contextDot) contextDot.dataset.restricted = String(restricted);
    const isAwaiting = task?.status === 'awaiting_approval';

    if (restricted) {
      if (contextText) contextText.textContent = '';
      if (inputEl) inputEl.placeholder = isAwaiting ? t('composerPlaceholderReply') : t('composerPlaceholderRestricted');
    } else {
      const host = extractHost(targetUrl) || task?.tabTitle || activeTab?.title || '';
      const tabTitle = task?.tabTitle || activeTab?.title || '';
      if (contextText) contextText.textContent = tabTitle ? `${host} · ${tabTitle}` : host;
      if (inputEl) inputEl.placeholder = isAwaiting ? t('composerPlaceholderReply') : t('composerPlaceholder');
    }

    if (contextBarEl) {
      const isActiveForegroundInspect = Boolean(
        task &&
        (task.status === 'running' || task.status === 'awaiting_approval' || task.status === 'awaiting_permission') &&
        !restricted &&
        (!dynamicIslandEl || dynamicIslandEl.hidden)
      );
      contextBarEl.hidden = !isActiveForegroundInspect;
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

  function formatElapsedSeconds(startedAt, endedAt = null) {
    const startMs = Number(startedAt);
    const endMs = Number.isFinite(Number(endedAt)) && Number(endedAt) > 0 ? Number(endedAt) : Date.now();
    const diffSec = Number.isFinite(startMs) && startMs > 0
      ? Math.max(0, Math.floor((endMs - startMs) / 1000))
      : 0;
    return `${diffSec}s`;
  }

  function updatePresenceAndContactHeader(task) {
    const voiceActive = ['connecting', 'listening', 'speaking'].includes(voiceState.state);
    const isWorking = task?.status === 'running' || voiceActive;
    if (presenceDot) {
      if (presenceDot.dataset) presenceDot.dataset.live = String(Boolean(isWorking));
      presenceDot.setAttribute?.('data-live', String(Boolean(isWorking)));
    }
    if (liveSublineEl) {
      if (isWorking) {
        liveSublineEl.textContent = voiceActive
          ? (voiceState.state === 'speaking' ? t('statusSpeaking') : t('statusListening'))
          : (task?.liveActivity?.label || task?.liveStatus || t('statusActing'));
        liveSublineEl.hidden = false;
      } else {
        liveSublineEl.textContent = '';
        liveSublineEl.hidden = true;
      }
    }
    if (contactSub) {
      contactSub.textContent = isWorking
        ? tSafe('spStatusWorking', locale === 'en' ? 'Yogi · Working' : '요기 · 작업 중')
        : tSafe('spStatusReady', locale === 'en' ? 'Yogi · Ready' : '요기 · 대기 중');
    }
  }

  function updateSendButtonMode(task = getSelectedTask()) {
    if (!sendBtn) return;
    const isRunning = task?.status === 'running';
    const hasText = Boolean(String(inputEl?.value || '').trim());
    const hasQuote = Boolean(activePageQuote && activePageQuote.text && activePageQuote.text.length >= 2);
    const hasInput = hasText || pendingAttachments.length > 0 || hasQuote;
    const voiceActive = ['connecting', 'listening', 'speaking'].includes(voiceState.state);

    if (isRunning) {
      sendBtn.dataset.mode = 'stop';
      sendBtn.setAttribute?.('data-mode', 'stop');
      sendBtn.innerHTML = '<svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="6" width="12" height="12" rx="2.5"/></svg>';
      sendBtn.setAttribute('aria-label', t('stop'));
      return;
    }

    if (!hasInput) {
      sendBtn.dataset.mode = 'voice';
      sendBtn.setAttribute?.('data-mode', 'voice');
      sendBtn.innerHTML = voiceActive
        ? '<svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="6" width="12" height="12" rx="2.5"/></svg>'
        : '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M4 10v4M8 7v10M12 4v16M16 7v10M20 10v4"/></svg>';
      sendBtn.setAttribute('aria-label', voiceActive ? t('voiceStop') : t('voiceStart'));
      return;
    }

    sendBtn.dataset.mode = 'send';
    sendBtn.setAttribute?.('data-mode', 'send');
    sendBtn.innerHTML = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M12 19V5M5 12l7-7 7 7"/></svg>';
    sendBtn.setAttribute('aria-label', t('send'));
  }

  async function toggleLiveVoiceSession({ fromOnboarding = false } = {}) {
    if (['connecting', 'listening', 'speaking'].includes(voiceState.state)) {
      voiceState = { state: 'idle', transcript: '', userTranscript: '', error: '', muted: false, micLevel: 0 };
      voiceBarMinimized = false;
      render();
      chrome.runtime.sendMessage({ type: 'YOGI_VOICE_STOP' }).catch(() => {});
      return;
    }
    if (!activeTab?.id) await refreshActiveTab();
    if (fromOnboarding) {
      globalThis.YogiSoundEffects?.playOnboardingVoice?.();
    }
    voiceBarMinimized = false;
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

  // ==================== v2.9 + Menu, Active Chips, Highlight Auto-Quote, Quota Modal, Invite & Update Modals ====================
  function renderPlusMenu() {
    if (attachBtn) {
      attachBtn.setAttribute?.('aria-expanded', String(plusMenuOpen));
    }
    if (!plusMenuEl) return;
    plusMenuEl.hidden = !plusMenuOpen;

    for (const btn of plusMenuEl.querySelectorAll?.('[data-tool]') || []) {
      const isSelected = Boolean(selectedTool && btn.dataset?.tool === selectedTool);
      if (btn.dataset) btn.dataset.selected = String(isSelected);
      btn.setAttribute?.('data-selected', String(isSelected));
    }
    const bgToggle = plusMenuEl.querySelector?.('[data-toggle="background"]');
    if (bgToggle) {
      bgToggle.setAttribute?.('aria-checked', String(bgModeExplicit));
    }
    const turboToggle = plusMenuEl.querySelector?.('[data-toggle="turbo"]');
    if (turboToggle) {
      turboToggle.setAttribute?.('aria-checked', String(turboMode));
    }
  }

  function closePlusMenu() {
    if (!plusMenuOpen) return;
    plusMenuOpen = false;
    renderPlusMenu();
  }

  function togglePlusMenu() {
    plusMenuOpen = !plusMenuOpen;
    renderPlusMenu();
  }

  function formatQuotePreview(rawText, maxLen = 110) {
    const clean = String(rawText || '').replace(/\s+/g, ' ').trim();
    if (clean.length <= maxLen) return clean;
    return `${clean.slice(0, maxLen).trimEnd()}…`;
  }

  function normalizePageQuote(raw) {
    const text = String(raw?.text || '').trim().slice(0, 1200);
    if (text.length < 2) return null;
    return {
      text,
      url: String(raw?.url || activeTab?.url || ''),
      title: String(raw?.title || activeTab?.title || ''),
    };
  }

  function applyIncomingPageSelection(payload) {
    if (
      Number.isInteger(payload?.tabId) &&
      Number.isInteger(activeTab?.id) &&
      payload.tabId !== activeTab.id
    ) {
      return;
    }
    const q = normalizePageQuote(payload);
    if (!q) {
      if (activePageQuote) {
        activePageQuote = null;
        renderActiveChips();
      }
      return;
    }
    if (dismissedQuoteText && q.text === dismissedQuoteText) {
      return;
    }
    activePageQuote = q;
    renderActiveChips();
  }

  async function refreshActivePageSelection() {
    try {
      const resp = await chrome.runtime.sendMessage({
        type: 'YOGI_GET_ACTIVE_PAGE_SELECTION',
        ...(Number.isInteger(activeTab?.id) ? { tabId: activeTab.id } : {}),
      });
      if (!resp) return;
      const data = (resp?.selection && typeof resp.selection === 'object')
        ? resp.selection
        : (resp?.data && typeof resp.data === 'object' ? resp.data : resp);
      if (data && typeof data === 'object' && 'text' in data) {
        applyIncomingPageSelection(data);
      } else if (resp?.selection === null) {
        applyIncomingPageSelection({ text: '' });
      }
    } catch {}
  }

  function buildAttachmentPillElement(att) {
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
    return pill;
  }

  function renderActiveChips() {
    if (attachmentErrorEl) {
      attachmentErrorEl.hidden = !attachmentError;
      attachmentErrorEl.textContent = attachmentError;
    }

    if (activeChipsEl) {
      activeChipsEl.innerHTML = '';

      // 1. Webpage Highlight Auto-Quote Chip
      if (activePageQuote && activePageQuote.text && activePageQuote.text.length >= 2) {
        const quoteChip = document.createElement('div');
        quoteChip.className = 'sp-chip sp-chip-quote';
        quoteChip.dataset.chip = 'quote';
        quoteChip.setAttribute?.('data-chip', 'quote');
        quoteChip.title = activePageQuote.title || activePageQuote.url || tSafe('quoteFromPage', locale === 'en' ? 'Highlighted text' : '선택한 텍스트');

        const inner = document.createElement('span');
        inner.className = 'sp-chip-quote-inner';

        const mark = document.createElement('span');
        mark.className = 'sp-chip-quote-mark';
        mark.textContent = '❝';
        mark.setAttribute('aria-hidden', 'true');

        const txt = document.createElement('span');
        txt.className = 'sp-chip-quote-text';
        txt.textContent = `"${formatQuotePreview(activePageQuote.text, 110)}"`;
        inner.append(mark, txt);

        const dismissBtn = document.createElement('button');
        dismissBtn.type = 'button';
        dismissBtn.className = 'sp-chip-close';
        dismissBtn.dataset.chipDismiss = 'quote';
        dismissBtn.setAttribute?.('data-chip-dismiss', 'quote');
        dismissBtn.textContent = '×';
        dismissBtn.setAttribute('aria-label', tSafe('quoteDismissAria', locale === 'en' ? 'Dismiss quote' : '인용 닫기'));
        dismissBtn.addEventListener('click', () => {
          dismissedQuoteText = activePageQuote?.text || '';
          activePageQuote = null;
          renderActiveChips();
        });

        quoteChip.append(inner, dismissBtn);
        activeChipsEl.appendChild(quoteChip);
      }

      // 2. Selected Explicit Tool Pill
      if (selectedTool && TOOL_META[selectedTool]) {
        const meta = TOOL_META[selectedTool];
        const toolLabel = tSafe(meta.key, locale === 'en' ? meta.en : meta.ko);
        const toolChip = document.createElement('div');
        toolChip.className = 'sp-chip sp-chip-tool';
        toolChip.dataset.chip = 'tool';
        toolChip.dataset.tool = selectedTool;
        toolChip.setAttribute?.('data-chip', 'tool');
        toolChip.setAttribute?.('data-tool', selectedTool);

        const iconSpan = document.createElement('span');
        iconSpan.className = 'sp-chip-tool-icon';
        iconSpan.setAttribute('aria-hidden', 'true');
        iconSpan.innerHTML = meta.icon;

        const labelSpan = document.createElement('span');
        labelSpan.textContent = toolLabel;

        const rmBtn = document.createElement('button');
        rmBtn.type = 'button';
        rmBtn.className = 'sp-chip-close';
        rmBtn.dataset.chipDismiss = 'tool';
        rmBtn.setAttribute?.('data-chip-dismiss', 'tool');
        rmBtn.textContent = '×';
        rmBtn.setAttribute('aria-label', tSafe('toolClearChip', locale === 'en' ? 'Remove' : '선택 해제'));
        rmBtn.addEventListener('click', () => {
          selectedTool = null;
          renderPlusMenu();
          renderActiveChips();
        });

        toolChip.append(iconSpan, labelSpan, rmBtn);
        activeChipsEl.appendChild(toolChip);
      }

      // 3. Clickable TURBO Quick-Toggle Pill (1-tap OFF via chrome.storage.sync.set)
      if (turboMode) {
        const turboChip = document.createElement('button');
        turboChip.type = 'button';
        turboChip.id = 'spTurboChip';
        turboChip.className = 'sp-chip sp-chip-turbo';
        turboChip.dataset.chip = 'turbo';
        turboChip.setAttribute?.('data-chip', 'turbo');
        const tip = tSafe('turboChipOffTip', locale === 'en' ? 'Turbo Mode on · Click to turn off' : '터보 모드 켜짐 · 클릭해서 끄기');
        turboChip.title = tip;
        turboChip.setAttribute('aria-label', tip);
        turboChip.textContent = `⚡ ${tSafe('turboPillText', 'TURBO')} ×`;
        turboChip.addEventListener('click', () => {
          turboMode = false;
          chrome.storage?.sync?.set?.({ turboMode: false })?.catch?.(() => {});
          renderPlusMenu();
          renderActiveChips();
        });
        activeChipsEl.appendChild(turboChip);
      }

      // 4. Clickable Background Active Pill
      if (bgModeExplicit) {
        const bgChip = document.createElement('button');
        bgChip.type = 'button';
        bgChip.id = 'spBgChip';
        bgChip.className = 'sp-chip sp-chip-bg';
        bgChip.dataset.chip = 'background';
        bgChip.setAttribute?.('data-chip', 'background');
        const bgTip = tSafe('bgChipOffTip', locale === 'en' ? 'Background mode on · Click to turn off' : '백그라운드 모드 켜짐 · 클릭해서 끄기');
        bgChip.title = bgTip;
        bgChip.setAttribute('aria-label', bgTip);

        const dot = document.createElement('span');
        dot.className = 'sp-chip-dot';
        dot.setAttribute('aria-hidden', 'true');

        const lbl = document.createElement('span');
        lbl.textContent = `${t('bgModeToggle')} ×`;
        bgChip.append(dot, lbl);
        bgChip.addEventListener('click', () => {
          bgModeExplicit = false;
          renderPlusMenu();
          renderActiveChips();
        });
        activeChipsEl.appendChild(bgChip);
      }

      // 5. Pending File Attachment Chips
      for (const att of pendingAttachments) {
        activeChipsEl.appendChild(buildAttachmentPillElement(att));
      }

      activeChipsEl.hidden = activeChipsEl.children.length === 0;
    }

    // Legacy fallback if #spAttachmentBar exists without #spActiveChips in unit tests
    if (attachmentBarEl && !activeChipsEl) {
      attachmentBarEl.innerHTML = '';
      attachmentBarEl.hidden = pendingAttachments.length === 0;
      for (const att of pendingAttachments) {
        attachmentBarEl.appendChild(buildAttachmentPillElement(att));
      }
    }
    updateSendButtonMode();
  }

  function renderAttachmentBar() {
    renderActiveChips();
  }

  function triggerQuotaExhaustedModal(payload = {}) {
    const taskId = typeof payload?.taskId === 'string' && payload.taskId ? payload.taskId : '';
    const reason = payload?.reason || payload?.code || 'quota_exhausted';
    const code = payload?.code || payload?.reason || 'quota_exhausted';
    const message = payload?.message || '';

    if (taskId && seenQuotaTaskIds.has(taskId)) return;
    const sig = taskId ? `task:${taskId}` : `evt:${reason}:${code}:${message}`;
    const now = Date.now();
    if (!taskId && sig === lastQuotaModalSig && now - lastQuotaModalAt < 2500) return;

    if (taskId) seenQuotaTaskIds.add(taskId);
    lastQuotaModalSig = sig;
    lastQuotaModalAt = now;

    const mergedStatus = {
      ...(accountStatus || { state: 'signed_out' }),
      ...(payload.plan ? { plan: payload.plan } : {}),
      ...(payload.isPaid !== undefined ? { isPaid: Boolean(payload.isPaid) } : {}),
      ...(payload.trial !== undefined ? { trial: Boolean(payload.trial) } : {}),
      ...(payload.trialEligible !== undefined ? { trialEligible: Boolean(payload.trialEligible) } : {}),
      ...(payload.currency ? { currency: payload.currency } : {}),
      ...(Array.isArray(payload.topupPacks) ? { topupPacks: payload.topupPacks } : {}),
    };

    if (typeof globalThis.YogiPaywall?.openQuotaExhaustedModal === 'function') {
      globalThis.YogiPaywall.openQuotaExhaustedModal({
        status: mergedStatus,
        reason,
        code,
        usagePeriod: payload?.usagePeriod || '',
        limitingBucket: payload?.limitingBucket || '',
        resetsAt: payload?.resetsAt || '',
        weeklyResetsAt: payload?.weeklyResetsAt || '',
        monthlyResetsAt: payload?.monthlyResetsAt || '',
        message,
        locale,
        i18n,
        onSignIn: async () => {
          const resp = await chrome.runtime.sendMessage({ type: 'YOGI_SIGN_IN' }).catch(() => null);
          if (resp?.ok) {
            await refreshStatus();
            await refreshTeammates();
          }
          return resp;
        },
        onSubscribed: () => {
          void refreshStatus();
          void refreshTeammates();
        },
        onTopupStarted: () => {
          void refreshStatus();
        },
        onClose: () => {
          chrome.runtime?.sendMessage?.({ type: 'YOGI_DISMISS_QUOTA_EXHAUSTED' })?.catch?.(() => {});
        },
      });
      return;
    }

    openUpgradePaywall({ initialStep: 3, triggerFeature: 'free_limit' });
  }

  function inspectTasksForQuotaExhaustion(tasksMap, focusTaskId = null) {
    if (!tasksMap || typeof tasksMap !== 'object') return;
    const candidates = focusTaskId && tasksMap[focusTaskId]
      ? [tasksMap[focusTaskId]]
      : Object.values(tasksMap);
    for (const tk of candidates) {
      if (!tk || typeof tk !== 'object') continue;
      if (tk.stopReason === 'quota_exhausted' && tk.taskId && !seenQuotaTaskIds.has(tk.taskId)) {
        const qe = tk.quotaExhausted && typeof tk.quotaExhausted === 'object' ? tk.quotaExhausted : {};
        const resolvedReason = qe.reason || tk.quotaReason || qe.code || tk.quotaCode || tk.stopReason;
        const resolvedCode = qe.code || tk.quotaCode || resolvedReason || 'quota_exhausted';
        const resolvedPeriod = qe.usagePeriod || (resolvedReason === 'weekly_limit' ? 'week' : (resolvedReason === 'monthly_limit' ? 'month' : ''));
        const resolvedResetsAt = qe.resetsAt || qe.weeklyResetsAt || qe.monthlyResetsAt || accountStatus?.usage?.weekly?.resetsAt || accountStatus?.usage?.resetsAt || '';
        const resolvedPlan = qe.plan || tk.quotaPlan || accountStatus?.plan;
        triggerQuotaExhaustedModal({
          taskId: tk.taskId,
          reason: resolvedReason,
          code: resolvedCode,
          usagePeriod: resolvedPeriod,
          resetsAt: resolvedResetsAt,
          weeklyResetsAt: qe.weeklyResetsAt || '',
          monthlyResetsAt: qe.monthlyResetsAt || '',
          message: qe.message || tk.error || '',
          plan: resolvedPlan,
          isPaid: qe.isPaid !== undefined ? qe.isPaid : (tk.quotaIsPaid !== undefined ? tk.quotaIsPaid : accountStatus?.isPaid),
          trial: qe.trial !== undefined ? qe.trial : (tk.quotaTrial !== undefined ? tk.quotaTrial : accountStatus?.trial),
          trialEligible: qe.trialEligible !== undefined ? qe.trialEligible : (tk.quotaTrialEligible !== undefined ? tk.quotaTrialEligible : accountStatus?.trialEligible),
          currency: qe.currency || tk.quotaCurrency || accountStatus?.currency,
          topupPacks: Array.isArray(qe.topupPacks) ? qe.topupPacks : accountStatus?.topupPacks,
        });
        if (resolvedPlan === 'pro' || resolvedPlan === 'max') {
          quotaLimitNotice = {
            code: resolvedCode,
            reason: resolvedReason,
            usagePeriod: resolvedPeriod,
            plan: resolvedPlan,
            message: qe.message || tk.error || '',
            resetsAt: resolvedResetsAt || null,
            weeklyResetsAt: qe.weeklyResetsAt || null,
            monthlyResetsAt: qe.monthlyResetsAt || null,
            topupPacks: Array.isArray(qe.topupPacks) ? qe.topupPacks : accountStatus?.topupPacks,
          };
        }
        break;
      }
    }
  }

  // ==================== Minimalist Referral / Invite Modal ====================
  function extractReferralCode(raw) {
    const trimmed = String(raw || '').trim();
    if (!trimmed) return '';
    try {
      if (/^https?:\/\//i.test(trimmed)) {
        const u = new URL(trimmed);
        const refParam = u.searchParams.get('ref') || u.searchParams.get('code') || '';
        if (refParam) return refParam.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 24);
      }
    } catch {}
    const paramMatch = /[?&](?:ref|code)=([A-Za-z0-9_-]{4,24})/i.exec(trimmed);
    if (paramMatch) return paramMatch[1].toUpperCase();
    return trimmed.toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 24);
  }

  function renderReferralSummary(summary = referralSummary) {
    if (!inviteModalEl) return;
    if (inviteErrorEl) inviteErrorEl.hidden = true;
    const isSignedIn = accountStatus?.state === 'signed_in';
    if (inviteSignedOutEl) inviteSignedOutEl.hidden = isSignedIn;
    if (!isSignedIn) {
      if (inviteLoadingEl) inviteLoadingEl.hidden = true;
      if (inviteContentEl) inviteContentEl.hidden = true;
      return;
    }
    if (!summary) return;
    if (inviteLoadingEl) inviteLoadingEl.hidden = true;
    if (inviteContentEl) inviteContentEl.hidden = false;

    const code = String(summary.code || '').trim();
    const inviteUrl = summary.inviteUrl || (code ? `https://yogi-yogi.vercel.app/?ref=${code}` : 'https://yogi-yogi.vercel.app/');
    const qualified = Math.max(0, Number(summary.qualifiedCount || 0));
    const earned = Math.max(0, Number(summary.totalEarnedCredits || 0));
    const fiveReached = Boolean(summary.milestones?.fiveReached || qualified >= 5);
    const tenReached = Boolean(summary.milestones?.tenReached || qualified >= 10);
    const pct = Math.min(100, Math.round((Math.min(qualified, 10) / 10) * 100));

    if (inviteLinkTextEl) {
      inviteLinkTextEl.textContent = inviteUrl;
      inviteLinkTextEl.title = inviteUrl;
    }
    if (inviteQualifiedBadge) {
      inviteQualifiedBadge.textContent = tSafe(
        'inviteQualifiedCount',
        locale === 'en' ? `${qualified} qualified` : `${qualified}명 완료`,
        { count: qualified },
      );
    }
    if (inviteEarnedBadge) {
      inviteEarnedBadge.textContent = tSafe(
        'inviteEarnedTotal',
        locale === 'en' ? `${formatCreditsNum(earned)} cr earned` : `누적 적립 ${formatCreditsNum(earned)} cr`,
        { credits: formatCreditsNum(earned) },
      );
    }
    if (inviteProgressFill) {
      inviteProgressFill.style.width = `${pct}%`;
    }
    if (inviteMs5El) {
      if (inviteMs5El.dataset) inviteMs5El.dataset.reached = String(fiveReached);
      inviteMs5El.setAttribute?.('data-reached', String(fiveReached));
    }
    if (inviteMs10El) {
      if (inviteMs10El.dataset) inviteMs10El.dataset.reached = String(tenReached);
      inviteMs10El.setAttribute?.('data-reached', String(tenReached));
    }

    const claimedCode = String(summary.referredByCode || '').trim();
    if (claimedCode) {
      if (inviteClaimedBadge) {
        inviteClaimedBadge.textContent = tSafe(
          'inviteClaimedBy',
          locale === 'en' ? `Applied invite code: ${claimedCode}` : `적용된 초대 코드: ${claimedCode}`,
          { code: claimedCode },
        );
        inviteClaimedBadge.hidden = false;
      }
      if (inviteClaimToggleBtn) inviteClaimToggleBtn.hidden = true;
      if (inviteClaimForm) inviteClaimForm.hidden = true;
    } else {
      if (inviteClaimedBadge) inviteClaimedBadge.hidden = true;
      if (inviteClaimToggleBtn) inviteClaimToggleBtn.hidden = false;
    }
  }

  async function loadReferralSummary() {
    if (!inviteModalEl) return;
    if (inviteErrorEl) inviteErrorEl.hidden = true;
    if (inviteClaimMsg) inviteClaimMsg.hidden = true;

    if (accountStatus?.state !== 'signed_in') {
      renderReferralSummary(null);
      return;
    }

    if (inviteSignedOutEl) inviteSignedOutEl.hidden = true;
    if (inviteLoadingEl) inviteLoadingEl.hidden = !referralSummary;
    if (inviteContentEl && !referralSummary) inviteContentEl.hidden = true;

    try {
      const resp = await chrome.runtime.sendMessage({ type: 'YOGI_GET_REFERRAL_SUMMARY' });
      if (!resp?.ok) {
        throw new Error(resp?.error || tSafe('inviteLoadErr', locale === 'en' ? 'Could not load invite details.' : '초대 정보를 불러오지 못했어요.'));
      }
      const data = resp.data && typeof resp.data === 'object' ? resp.data : resp;
      referralSummary = data;
      renderReferralSummary(referralSummary);
    } catch (err) {
      if (inviteLoadingEl) inviteLoadingEl.hidden = true;
      if (inviteErrorEl) {
        inviteErrorEl.textContent = err?.message || tSafe('inviteLoadErr', locale === 'en' ? 'Could not load invite details.' : '초대 정보를 불러오지 못했어요.');
        inviteErrorEl.hidden = false;
      }
    }
  }

  function openInviteModal() {
    if (!inviteModalEl) return;
    closePlusMenu();
    closeTeammateCreator();
    inviteModalOpen = true;
    inviteModalEl.hidden = false;
    if (inviteClaimForm) inviteClaimForm.hidden = true;
    if (inviteClaimToggleBtn) inviteClaimToggleBtn.setAttribute?.('aria-expanded', 'false');
    void loadReferralSummary();
  }

  function closeInviteModal() {
    if (!inviteModalEl) return;
    inviteModalOpen = false;
    inviteModalEl.hidden = true;
  }

  // ==================== Outdated Version Auto-Update Modal ====================
  function renderUpdateModal(info = updateInfo) {
    if (!updateModalEl) return;
    const shouldShow = Boolean(info && info.updateAvailable && !info.snoozed);
    updateModalEl.hidden = !shouldShow;
    if (!shouldShow) return;

    const latest = String(info.latestVersion || info.latest || '').trim();
    const current = String(info.currentVersion || info.current || chrome.runtime?.getManifest?.()?.version || '').trim();
    if (updateTitleEl) {
      updateTitleEl.textContent = tSafe(
        'updateModalTitle',
        locale === 'en' ? `Yogi v${latest} is available` : `새 버전 Yogi v${latest} 업데이트`,
        { latest },
      );
    }
    if (updateBodyEl) {
      updateBodyEl.textContent = tSafe(
        'updateModalBody',
        locale === 'en'
          ? `You are currently on v${current}. Update to the latest version for new features and fixes.`
          : `현재 v${current} 버전을 사용 중이에요. 최신 버전으로 업그레이드하면 새 기능과 버그 수정이 바로 적용돼요.`,
        { current, latest },
      );
    }
    if (updatePrimaryBtn) {
      updatePrimaryBtn.textContent = tSafe(
        'updateModalPrimaryCta',
        locale === 'en' ? 'Update to Latest' : '최신 버전으로 업그레이드',
      );
    }
    if (updateLaterBtn) {
      updateLaterBtn.textContent = tSafe(
        'updateModalLaterCta',
        locale === 'en' ? 'Later' : '나중에',
      );
    }
  }

  async function checkPendingQuotaExhausted() {
    try {
      const resp = await chrome.runtime.sendMessage({ type: 'YOGI_GET_QUOTA_EXHAUSTED' });
      const data = resp?.ok ? (resp.data || null) : null;
      if (data && typeof data === 'object') {
        triggerQuotaExhaustedModal(data);
      }
    } catch {}
  }

  async function checkUpdateStatus() {
    try {
      const resp = await chrome.runtime.sendMessage({ type: 'YOGI_GET_UPDATE_STATUS' });
      if (!resp) return;
      const info = resp?.data && typeof resp.data === 'object' ? resp.data : resp;
      if (info && info.updateAvailable && !info.snoozed) {
        updateInfo = info;
        renderUpdateModal(updateInfo);
      }
    } catch {}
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
    if (inputEl && inputEl.tagName === 'TEXTAREA' && inputEl.style) {
      inputEl.style.height = 'auto';
      inputEl.style.height = `${Math.min(112, Math.max(28, Number(inputEl.scrollHeight) || 28))}px`;
    }
    updateSendButtonMode();
  }

  function updateVoiceBarOnly() {
    const task = getSelectedTask();
    const voiceActive = ['connecting', 'listening', 'speaking'].includes(voiceState.state);
    const badge = computeBadge(task);
    if (statusChip) statusChip.dataset.state = badge.state;
    if (statusText) statusText.textContent = badge.text;
    updatePresenceAndContactHeader(task);
    updateSendButtonMode(task);

    if (voiceBtn) voiceBtn.dataset.active = String(voiceActive);
    if (voiceBarEl) {
      voiceBarEl.hidden = !voiceActive;
      if (voiceBarEl.dataset) voiceBarEl.dataset.minimized = String(voiceBarMinimized);
      voiceBarEl.setAttribute?.('data-minimized', String(voiceBarMinimized));
    }
    if (voiceMinimizeBtn) {
      const label = voiceBarMinimized
        ? (locale === 'en' ? 'Expand' : '펼치기')
        : (locale === 'en' ? 'Minimize' : '접기');
      voiceMinimizeBtn.textContent = label;
      voiceMinimizeBtn.setAttribute('aria-label', label);
    }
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
        voiceBarTextEl.textContent = voiceBarMinimized
          ? (voiceState.state === 'speaking' ? t('statusSpeaking') : t('statusListening'))
          : (voiceState.transcript
            || (voiceState.userTranscript ? `${t('voiceYouSaid')}: ${voiceState.userTranscript}` : '')
            || (voiceState.state === 'connecting' ? t('voiceConnecting') : t('voiceListening')));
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
    renderDynamicIsland(task);
    renderContextBar(task);
    renderPlusMenu();
    renderActiveChips();
    renderHistoryDrawer();
    renderRailToggle();
    renderTeammateRail(petState);
    if (tmCreatorOpen) renderTeammateCreator();
    if (inviteModalOpen) renderReferralSummary();
    if (updateInfo?.updateAvailable && !updateInfo?.snoozed) renderUpdateModal();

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
    updateSendButtonMode(task);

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

    // v2.10 Two-Tier Progress UI classification (computed before messages loop so Tier A sits cleanly under the user message)
    const liveTaskId = task?.taskId || null;
    const alreadyMountedLive = Boolean(liveTaskId && mountedLiveTaskIds.has(liveTaskId));
    const markNoReenter = (el) => {
      if (!el || !alreadyMountedLive) return;
      if (el.dataset) el.dataset.noReenter = 'true';
      el.setAttribute?.('data-no-reenter', 'true');
    };
    const traceSteps = Array.isArray(task?.traceSteps) ? task.traceSteps : [];
    const hasProgressSurface = Boolean(
      task && (isRunning || traceSteps.length > 0 || task.needsUserHandoff || task.lastBrowserThumb)
    );
    const isBrowserTier = Boolean(
      task && (
        task.activityKind === 'browser'
        || Boolean(task.needsUserHandoff)
        || Boolean(task.lastBrowserThumb)
      )
    );
    let tierAInserted = false;
    const buildTierAElement = () => {
      const taskKey = task.taskId || 'current';
      const isExpanded = expandedTraceTasks.has(taskKey);
      const startedAt = Number(task.startedAt || task.liveActivity?.startedAt || task.createdAt) || Date.now();
      const endedAt = isRunning ? null : (Number(task.updatedAt) || Date.now());
      const liveLabel = task.liveActivity?.label
        || task.liveStatus
        || traceSteps[traceSteps.length - 1]?.label
        || (isRunning ? t('statusThinking') : t('statusDone'));

      const tierA = document.createElement('div');
      tierA.className = alreadyMountedLive ? 'sp-tier-a' : 'sp-tier-a gb-enter';
      if (isRunning) tierA.id = 'spLiveActivityCard';
      tierA.dataset.tier = 'a';
      tierA.dataset.running = String(isRunning);
      tierA.dataset.expanded = String(isExpanded);
      tierA.setAttribute?.('data-tier', 'a');
      tierA.setAttribute?.('data-running', String(isRunning));
      tierA.setAttribute?.('data-expanded', String(isExpanded));
      if (liveTaskId && tierA.dataset) tierA.dataset.taskId = liveTaskId;
      markNoReenter(tierA);

      const toggleBtn = document.createElement('button');
      toggleBtn.type = 'button';
      toggleBtn.className = 'sp-tier-a-btn';
      toggleBtn.setAttribute('aria-expanded', String(isExpanded));

      const dot = document.createElement('span');
      dot.className = 'sp-tier-a-dot';
      dot.setAttribute('aria-hidden', 'true');

      const lbl = document.createElement('span');
      lbl.className = 'sp-tier-a-label';
      lbl.textContent = liveLabel;

      const elapsedEl = document.createElement('span');
      elapsedEl.className = 'sp-tier-a-elapsed';
      if (isRunning) elapsedEl.id = 'spLiveTimer';
      elapsedEl.textContent = formatElapsedSeconds(startedAt, endedAt);

      const chev = document.createElement('span');
      chev.className = 'sp-tier-a-chev';
      chev.textContent = '›';
      chev.setAttribute('aria-hidden', 'true');

      toggleBtn.append(dot, lbl, elapsedEl, chev);
      toggleBtn.addEventListener('click', () => {
        if (expandedTraceTasks.has(taskKey)) expandedTraceTasks.delete(taskKey);
        else expandedTraceTasks.add(taskKey);
        render();
      });
      tierA.appendChild(toggleBtn);

      if (isExpanded) {
        const logBox = document.createElement('div');
        logBox.className = 'sp-tier-a-log';
        const items = traceSteps.length
          ? traceSteps
          : [{ label: liveLabel, ts: startedAt, detail: task.liveActivity?.detail || '' }];
        for (const st of items) {
          const row = document.createElement('div');
          row.className = 'sp-tier-a-step';
          const main = document.createElement('span');
          main.className = 'sp-tier-a-step-main';
          main.textContent = st.detail ? `${st.label} · ${st.detail}` : (st.label || '');
          const tm = document.createElement('span');
          tm.className = 'sp-tier-a-step-time';
          const stepSec = Math.max(0, Math.floor(((Number(st.ts) || startedAt) - startedAt) / 1000));
          tm.textContent = `${stepSec}s`;
          row.append(main, tm);
          logBox.appendChild(row);
        }
        tierA.appendChild(logBox);
      }

      if (isRunning && typeof setInterval === 'function') {
        liveTimerInterval = setInterval(() => {
          elapsedEl.textContent = formatElapsedSeconds(startedAt);
        }, 1000);
        liveTimerInterval?.unref?.();
      }
      return tierA;
    };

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
      let lastUserMsgIdx = -1;
      for (let i = messages.length - 1; i >= 0; i -= 1) {
        if (messages[i]?.role === 'user') {
          lastUserMsgIdx = i;
          break;
        }
      }
      messages.forEach((msg, idx) => {
        const hasText = typeof msg.text === 'string' && msg.text.trim().length > 0;
        const hasAtts = Array.isArray(msg.attachments) && msg.attachments.length > 0;
        const hasQuote = Boolean(msg.role === 'user' && msg.pageQuote && typeof msg.pageQuote.text === 'string' && msg.pageQuote.text.trim().length >= 2);
        if (hasText || hasAtts || hasQuote || msg.role === 'user') {
          const b = document.createElement('div');
          b.className = msg.role === 'user'
            ? 'yogi-bubble sp-msg-user yogi-bubble-user gb-enter'
            : 'yogi-bubble sp-msg-agent yogi-bubble-agent gb-enter';

          if (hasQuote) {
            const bq = document.createElement('blockquote');
            bq.className = 'sp-msg-quote';
            const qTxt = document.createElement('div');
            qTxt.className = 'sp-msg-quote-text';
            qTxt.textContent = msg.pageQuote.text.trim();
            bq.appendChild(qTxt);
            const qSrc = String(msg.pageQuote.title || extractHost(msg.pageQuote.url) || '').trim();
            if (qSrc) {
              const srcEl = document.createElement('div');
              srcEl.className = 'sp-msg-quote-src';
              srcEl.textContent = qSrc;
              bq.appendChild(srcEl);
            }
            b.appendChild(bq);
          }

          if (msg.role === 'agent' && globalThis.YogiMarkdown) {
            b.appendChild(globalThis.YogiMarkdown.render(msg.text || '', {
              copyLabel: t('copyBtn'),
              copiedLabel: t('copiedBtn'),
            }));
          } else if (hasText) {
            if (hasQuote) {
              const txtEl = document.createElement('div');
              txtEl.className = 'sp-msg-text';
              txtEl.textContent = msg.text || '';
              b.appendChild(txtEl);
            } else {
              b.textContent = msg.text || '';
            }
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
          if (idx === lastUserMsgIdx && hasProgressSurface && !isBrowserTier && !tierAInserted) {
            timelineEl.append(buildTierAElement());
            tierAInserted = true;
          }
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
    const planCard = renderPlanCard(task?.plan, alreadyMountedLive);
    if (planCard) {
      if (liveTaskId && planCard.dataset) planCard.dataset.taskId = liveTaskId;
      timelineEl.append(planCard);
    }

    // v2.10 Two-Tier Progress UI:
    // - Tier A ('read'): Single-line muted expandable disclosure (`{label} · 18s ›`)
    // - Tier B ('browser'): Pickle-style rounded Live Browser Card with avatar, viewport thumb, domain pill, Open Tab / Take Over / Handoff
    if (hasProgressSurface) {
      const taskKey = task.taskId || 'current';
      const isExpanded = expandedTraceTasks.has(taskKey);
      const startedAt = Number(task.startedAt || task.liveActivity?.startedAt || task.createdAt) || Date.now();
      const endedAt = isRunning ? null : (Number(task.updatedAt) || Date.now());
      const isHandoff = Boolean(task.needsUserHandoff || task.pendingApproval?.kind === 'handoff');
      const liveLabel = task.liveActivity?.label
        || task.liveStatus
        || traceSteps[traceSteps.length - 1]?.label
        || (isRunning ? t('statusThinking') : t('statusDone'));

      if (!isBrowserTier) {
        if (!tierAInserted) {
          timelineEl.append(buildTierAElement());
          tierAInserted = true;
        }
      } else {
        const tierB = document.createElement('div');
        tierB.className = alreadyMountedLive ? 'sp-tier-b' : 'sp-tier-b gb-enter';
        if (isRunning) tierB.id = 'spLiveActivityCard';
        tierB.dataset.tier = 'b';
        tierB.dataset.handoff = String(isHandoff);
        tierB.dataset.running = String(isRunning);
        tierB.setAttribute?.('data-tier', 'b');
        tierB.setAttribute?.('data-handoff', String(isHandoff));
        if (liveTaskId && tierB.dataset) tierB.dataset.taskId = liveTaskId;
        markNoReenter(tierB);

        const head = document.createElement('div');
        head.className = 'sp-tier-b-head';

        const av = document.createElement('div');
        av.className = 'sp-tier-b-avatar';
        if (globalThis.YogiPetRenderer) {
          const { charObj, petObj, isProOrMax } = buildTeammateRenderSpec(selectedTm);
          liveOrbCtrl = globalThis.YogiPetRenderer.mountAvatar(av, {
            character: charObj,
            customPet: petObj,
            size: 22,
            state: isRunning ? 'running' : 'done',
            isProOrMax,
            interactive: false,
          });
        } else {
          av.innerHTML = '<span class="pk-live-dot" data-live="true"></span>';
        }

        const meta = document.createElement('div');
        meta.className = 'sp-tier-b-meta';
        const titleEl = document.createElement('div');
        titleEl.className = 'sp-tier-b-title';
        const charName = selectedTm?.name || character?.name || t('brand');
        titleEl.textContent = locale === 'en' ? `${charName}'s browser` : `${charName}의 브라우저`;

        const subEl = document.createElement('div');
        subEl.className = 'sp-tier-b-sub';
        if (isRunning) subEl.id = 'spLiveTimer';
        const renderTierBSub = () => `${liveLabel} · ${formatElapsedTime(startedAt)}`;
        subEl.textContent = isRunning ? renderTierBSub() : `${liveLabel} · ${formatElapsedSeconds(startedAt, endedAt)}`;
        meta.append(titleEl, subEl);

        const detailToggle = document.createElement('button');
        detailToggle.type = 'button';
        detailToggle.className = 'sp-tier-b-toggle';
        detailToggle.setAttribute('aria-expanded', String(isExpanded));
        detailToggle.textContent = isExpanded
          ? (locale === 'en' ? 'Hide' : '접기')
          : (locale === 'en' ? 'Details ›' : '자세히 ›');
        detailToggle.addEventListener('click', () => {
          if (expandedTraceTasks.has(taskKey)) expandedTraceTasks.delete(taskKey);
          else expandedTraceTasks.add(taskKey);
          render();
        });

        head.append(av, meta, detailToggle);
        tierB.appendChild(head);

        if (isHandoff) {
          const handoffBanner = document.createElement('div');
          handoffBanner.className = 'sp-tier-b-handoff';
          handoffBanner.textContent = locale === 'en'
            ? 'Your turn — please finish this step in the tab.'
            : '직접 진행이 필요한 단계예요';
          tierB.appendChild(handoffBanner);
        }

        const domainText = extractHost(task.tabUrl) || task.tabTitle || '';
        if (task.lastBrowserThumb && /^data:image\/(jpeg|png|webp);base64,/i.test(task.lastBrowserThumb)) {
          const prevWrap = document.createElement('div');
          prevWrap.className = 'sp-tier-b-preview';
          const img = document.createElement('img');
          img.className = 'sp-tier-b-thumb';
          img.src = task.lastBrowserThumb;
          img.alt = domainText || titleEl.textContent;
          prevWrap.appendChild(img);
          if (domainText) {
            const domPill = document.createElement('span');
            domPill.className = 'sp-tier-b-domain-pill';
            domPill.textContent = domainText;
            domPill.title = task.tabUrl || domainText;
            prevWrap.appendChild(domPill);
          }
          tierB.appendChild(prevWrap);
        } else if (domainText) {
          const domBar = document.createElement('div');
          domBar.className = 'sp-tier-b-domain-bar';
          const domSpan = document.createElement('span');
          domSpan.className = 'sp-tier-b-domain-text';
          domSpan.textContent = domainText;
          domSpan.title = task.tabUrl || domainText;
          domBar.appendChild(domSpan);
          tierB.appendChild(domBar);
        }

        const actionsRow = document.createElement('div');
        actionsRow.className = 'sp-tier-b-actions';
        if (Number.isInteger(task.activeTabId)) {
          const openTabBtn = document.createElement('button');
          openTabBtn.type = 'button';
          openTabBtn.className = 'gb-btn gb-btn-sm gb-btn-primary';
          openTabBtn.dataset.tierBAction = 'open_tab';
          openTabBtn.textContent = locale === 'en' ? 'Open Tab' : '탭 열기';
          openTabBtn.addEventListener('click', () => focusTab(task.activeTabId, task.windowId));
          actionsRow.appendChild(openTabBtn);
        }
        if (isHandoff) {
          const doneBtn = document.createElement('button');
          doneBtn.type = 'button';
          doneBtn.className = 'gb-btn gb-btn-sm gb-btn-secondary';
          doneBtn.dataset.tierBAction = 'handoff_done';
          doneBtn.textContent = locale === 'en' ? "I'm done" : '다 했어요';
          doneBtn.addEventListener('click', () => {
            if (task.status === 'awaiting_approval' && task.pendingApproval) {
              chrome.runtime.sendMessage({
                type: 'YOGI_RESOLVE_APPROVAL',
                taskId: task.taskId,
                decision: 'approve',
              }).catch(() => {});
            } else {
              chrome.runtime.sendMessage({
                type: 'YOGI_RESUME_TASK',
                taskId: task.taskId,
              }).catch(() => {});
            }
          });
          actionsRow.appendChild(doneBtn);
        } else if (isRunning) {
          const takeOverBtn = document.createElement('button');
          takeOverBtn.type = 'button';
          takeOverBtn.className = 'gb-btn gb-btn-sm gb-btn-secondary';
          takeOverBtn.dataset.tierBAction = 'take_over';
          takeOverBtn.textContent = locale === 'en' ? 'Take Over' : '직접 하기';
          takeOverBtn.addEventListener('click', () => {
            chrome.runtime.sendMessage({ type: 'YOGI_PAUSE_TASK', taskId: task.taskId }).catch(() => {});
          });
          actionsRow.appendChild(takeOverBtn);
        }
        if (actionsRow.children.length > 0) {
          tierB.appendChild(actionsRow);
        }

        if (isExpanded && traceSteps.length > 0) {
          const logBox = document.createElement('div');
          logBox.className = 'sp-tier-b-log';
          for (const st of traceSteps) {
            const row = document.createElement('div');
            row.className = 'sp-tier-a-step';
            const main = document.createElement('span');
            main.className = 'sp-tier-a-step-main';
            main.textContent = st.detail ? `${st.label} · ${st.detail}` : (st.label || '');
            const tm = document.createElement('span');
            tm.className = 'sp-tier-a-step-time';
            const stepSec = Math.max(0, Math.floor(((Number(st.ts) || startedAt) - startedAt) / 1000));
            tm.textContent = `${stepSec}s`;
            row.append(main, tm);
            logBox.appendChild(row);
          }
          tierB.appendChild(logBox);
        }

        timelineEl.append(tierB);
        if (isRunning && typeof setInterval === 'function') {
          liveTimerInterval = setInterval(() => {
            subEl.textContent = renderTierBSub();
          }, 1000);
          liveTimerInterval?.unref?.();
        }
      }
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
      const isPriceIncrease = pa.reasonCode === 'checkout_price_increased';
      const badgeLabel = isVaultApproval
        ? tSafe('vaultApprovalBadge', locale === 'en' ? 'Yogi Vault Sign-In' : '요기 Vault 로그인')
        : (isPriceIncrease
          ? (locale === 'en' ? 'Price increased · Re-confirm' : '결제 금액 변동 · 다시 확인')
          : (pa.kind === 'handoff' ? t('handoffBadge') : (pa.kind === 'choice' ? t('choiceBadge') : t('needsYourOk'))));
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
      if (isPriceIncrease && pa.checkoutDiff) {
        const diffPill = document.createElement('div');
        diffPill.className = 'sp-price-diff-pill';
        diffPill.textContent = pa.checkoutDiff;
        qEl.appendChild(diffPill);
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

      const classified = typeof globalThis.YogiPaywall?.classifyQuotaPeriod === 'function'
        ? globalThis.YogiPaywall.classifyQuotaPeriod(quotaLimitNotice)
        : (() => {
            const r = String(quotaLimitNotice.reason || '').toLowerCase();
            const c = String(quotaLimitNotice.code || '').toLowerCase();
            const p = String(quotaLimitNotice.usagePeriod || '').toLowerCase();
            const b = String(quotaLimitNotice.limitingBucket || '').toLowerCase();
            const m = r === 'monthly_limit' || c === 'monthly_limit' || p === 'month' || b === 'month';
            const w = !m && (r === 'weekly_limit' || c === 'weekly_limit' || p === 'week' || b === 'week');
            return {
              isMonthlyLimit: m,
              isWeeklyLimit: w,
              effectiveReason: m ? 'monthly_limit' : (w ? 'weekly_limit' : (quotaLimitNotice.reason || quotaLimitNotice.code || 'weekly_limit')),
            };
          })();
      const isMonthly = classified.isMonthlyLimit;
      const effectiveReason = classified.effectiveReason;
      card.dataset.limitReason = effectiveReason;
      card.setAttribute?.('data-limit-reason', effectiveReason);

      const titleText = isMonthly
        ? tSafe('monthlyLimitTitle', locale === 'en' ? "You've reached this month's usage limit" : '이번 달 사용량을 모두 사용했어요')
        : tSafe('weeklyLimitTitle', locale === 'en' ? "You've reached this week's usage limit" : '이번 주 사용량을 모두 사용했어요');
      const effectiveReset = isMonthly
        ? (quotaLimitNotice.monthlyResetsAt || quotaLimitNotice.resetsAt)
        : (quotaLimitNotice.weeklyResetsAt || quotaLimitNotice.resetsAt);
      const resetFormatted = effectiveReset
        ? (i18n?.formatResetDate?.(effectiveReset, locale) || '')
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
      activePageQuote = null;
      dismissedQuoteText = '';
    }
    render();
    if (refreshContext || tabChanged) {
      await refreshPageContext(activeTab);
      void refreshActivePageSelection();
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
    inspectTasksForQuotaExhaustion(tasksById, selectedTaskId);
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
    const toolToSend = opts?.selectedTool !== undefined ? opts.selectedTool : selectedTool;
    const quoteToSend = opts?.pageQuote !== undefined
      ? opts.pageQuote
      : (activePageQuote ? { text: activePageQuote.text, url: activePageQuote.url, title: activePageQuote.title } : null);
    const executionMode = bgModeExplicit ? 'background' : 'auto';
    closePlusMenu();

    const resp = await chrome.runtime.sendMessage({
      type: 'YOGI_START_TASK',
      tabId: activeTab?.id || null,
      goal,
      fromSidePanel: true,
      teammateId: selectedTeammateId,
      executionMode,
      ...(attachmentsToSend ? { attachments: attachmentsToSend } : {}),
      ...(toolToSend ? { selectedTool: toolToSend } : {}),
      ...(quoteToSend ? { pageQuote: quoteToSend } : {}),
      ...(opts?.forceBrowserSearch || toolToSend === 'browser_auto' ? { forceBrowserSearch: true } : {}),
    }).catch((err) => ({ ok: false, error: err?.message }));

    if (attachmentsToSend) {
      pendingAttachments = [];
      attachmentError = '';
    }
    if (toolToSend && toolToSend === selectedTool) {
      selectedTool = null;
    }
    if (quoteToSend) {
      dismissedQuoteText = quoteToSend.text || dismissedQuoteText;
      activePageQuote = null;
    }
    if (attachmentsToSend || toolToSend || quoteToSend) {
      renderPlusMenu();
      renderActiveChips();
    }

    if (!resp?.ok) {
      const quotaCodes = new Set([
        'insufficient_credits',
        'quota_exceeded',
        'quota_exhausted',
        'free_limit_reached',
        'trial_limit_reached',
        'weekly_limit',
        'monthly_limit',
      ]);
      if (quotaCodes.has(resp?.code) || quotaCodes.has(resp?.reason)) {
        const limitPlan = resp.plan || accountStatus?.plan || 'free';
        triggerQuotaExhaustedModal({
          reason: resp.reason || resp.code,
          code: resp.code || resp.reason,
          usagePeriod: resp.usagePeriod || '',
          resetsAt: resp.resetsAt || '',
          weeklyResetsAt: resp.weeklyResetsAt || '',
          monthlyResetsAt: resp.monthlyResetsAt || '',
          message: resp.error || '',
          plan: limitPlan,
          isPaid: resp.isPaid !== undefined ? resp.isPaid : accountStatus?.isPaid,
          trial: resp.trial !== undefined ? resp.trial : accountStatus?.trial,
          trialEligible: resp.trialEligible !== undefined ? resp.trialEligible : accountStatus?.trialEligible,
          currency: resp.currency || accountStatus?.currency,
          topupPacks: Array.isArray(resp.topupPacks) ? resp.topupPacks : accountStatus?.topupPacks,
        });
        if (limitPlan === 'pro' || limitPlan === 'max') {
          quotaLimitNotice = {
            code: resp.code,
            reason: resp.reason || resp.code,
            usagePeriod: resp.usagePeriod || '',
            plan: limitPlan,
            message: resp.error || '',
            resetsAt: resp.resetsAt || accountStatus?.usage?.weekly?.resetsAt || accountStatus?.usage?.resetsAt || null,
            weeklyResetsAt: resp.weeklyResetsAt || accountStatus?.usage?.weekly?.resetsAt || null,
            monthlyResetsAt: resp.monthlyResetsAt || null,
            weekly: resp.weekly || accountStatus?.usage?.weekly || null,
            extraCredits: resp.extraCredits ?? accountStatus?.extraCredits ?? 0,
            topupPacks: Array.isArray(resp.topupPacks) ? resp.topupPacks : accountStatus?.topupPacks,
          };
          render();
        }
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
    const path = typeof e.composedPath === 'function' ? e.composedPath() : null;
    if (plusMenuOpen) {
      const insideMenu = (path && path.includes(plusMenuEl)) || plusMenuEl?.contains?.(e.target);
      const insideBtn = (path && path.includes(attachBtn)) || attachBtn?.contains?.(e.target);
      if (!insideMenu && !insideBtn) {
        closePlusMenu();
      }
    }
    if (tmCreatorOpen) {
      if (
        !(
          (path && path.includes(tmCreatorEl)) ||
          tmCreatorEl?.contains(e.target) ||
          multiTabBtn?.contains(e.target) ||
          e.target?.closest?.('.sp-rail-edit')
        )
      ) {
        closeTeammateCreator();
      }
    }
  });

  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (plusMenuOpen) {
      closePlusMenu();
      attachBtn?.focus?.();
      return;
    }
    if (inviteModalOpen) {
      closeInviteModal();
      return;
    }
    if (tmCreatorOpen) {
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

  inviteBtn?.addEventListener('click', () => openInviteModal());
  inviteCloseBtn?.addEventListener('click', () => closeInviteModal());
  inviteModalEl?.addEventListener('click', (e) => {
    if (e.target === inviteModalEl) closeInviteModal();
  });

  inviteSignInBtn?.addEventListener('click', async () => {
    inviteSignInBtn.disabled = true;
    try {
      const resp = await chrome.runtime.sendMessage({ type: 'YOGI_SIGN_IN' });
      if (resp?.ok) {
        await refreshStatus();
        await refreshTeammates();
        await loadReferralSummary();
      }
    } finally {
      inviteSignInBtn.disabled = false;
    }
  });

  inviteCopyBtn?.addEventListener('click', async () => {
    const link = String(inviteLinkTextEl?.textContent || '').trim();
    if (!link) return;
    try {
      await navigator.clipboard?.writeText?.(link);
    } catch {}
    const orig = tSafe('inviteCopyLinkBtn', locale === 'en' ? 'Copy Invite Link' : '링크 복사');
    inviteCopyBtn.textContent = tSafe('inviteCopiedBtn', locale === 'en' ? 'Copied!' : '복사됨!');
    setTimeout(() => {
      if (inviteCopyBtn) inviteCopyBtn.textContent = orig;
    }, 1800);
  });

  inviteClaimToggleBtn?.addEventListener('click', () => {
    if (!inviteClaimForm) return;
    const nextOpen = inviteClaimForm.hidden;
    inviteClaimForm.hidden = !nextOpen;
    inviteClaimToggleBtn.setAttribute?.('aria-expanded', String(nextOpen));
    if (nextOpen) inviteCodeInput?.focus?.();
  });

  inviteClaimForm?.addEventListener('submit', async (e) => {
    e?.preventDefault?.();
    if (!inviteCodeInput) return;
    const code = extractReferralCode(inviteCodeInput.value);
    if (!code) {
      if (inviteClaimMsg) {
        inviteClaimMsg.dataset.error = 'true';
        inviteClaimMsg.textContent = tSafe('inviteClaimErr', locale === 'en' ? 'Could not apply invite code. Please check and try again.' : '초대 코드를 적용하지 못했어요. 코드를 다시 확인해 주세요.');
        inviteClaimMsg.hidden = false;
      }
      return;
    }
    if (inviteClaimBtn) inviteClaimBtn.disabled = true;
    if (inviteClaimMsg) inviteClaimMsg.hidden = true;
    try {
      const resp = await chrome.runtime.sendMessage({ type: 'YOGI_CLAIM_REFERRAL', code });
      if (!resp?.ok) {
        throw new Error(resp?.error || tSafe('inviteClaimErr', locale === 'en' ? 'Could not apply invite code. Please check and try again.' : '초대 코드를 적용하지 못했어요. 코드를 다시 확인해 주세요.'));
      }
      inviteCodeInput.value = '';
      if (inviteClaimMsg) {
        delete inviteClaimMsg.dataset.error;
        inviteClaimMsg.textContent = tSafe('inviteClaimSuccess', locale === 'en' ? 'Invite code applied!' : '초대 코드가 적용되었어요!');
        inviteClaimMsg.hidden = false;
      }
      await loadReferralSummary();
    } catch (err) {
      if (inviteClaimMsg) {
        inviteClaimMsg.dataset.error = 'true';
        inviteClaimMsg.textContent = err?.message || tSafe('inviteClaimErr', locale === 'en' ? 'Could not apply invite code. Please check and try again.' : '초대 코드를 적용하지 못했어요. 코드를 다시 확인해 주세요.');
        inviteClaimMsg.hidden = false;
      }
    } finally {
      if (inviteClaimBtn) inviteClaimBtn.disabled = false;
    }
  });

  updatePrimaryBtn?.addEventListener('click', () => {
    try {
      chrome.runtime?.requestUpdateCheck?.(() => {});
    } catch {}
    const url = updateInfo?.updateUrl || 'https://chromewebstore.google.com/detail/klhgppkgfeldolidgodhgfnchoakdbol';
    chrome.tabs?.create?.({ url })?.catch?.(() => {});
    if (updateInfo) updateInfo = { ...updateInfo, snoozed: true };
    if (updateModalEl) updateModalEl.hidden = true;
  });

  updateLaterBtn?.addEventListener('click', () => {
    const version = updateInfo?.latestVersion || updateInfo?.latest || '';
    if (version) {
      chrome.runtime?.sendMessage?.({ type: 'YOGI_DISMISS_UPDATE', version })?.catch?.(() => {});
    }
    if (updateInfo) updateInfo = { ...updateInfo, snoozed: true };
    if (updateModalEl) updateModalEl.hidden = true;
  });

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
    selectedTool = null;
    activePageQuote = null;
    attachmentError = '';
    closePlusMenu();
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

  attachBtn?.addEventListener('click', (e) => {
    e?.stopPropagation?.();
    if (plusMenuEl) {
      togglePlusMenu();
      return;
    }
    fileInputEl?.click?.();
  });

  plusMenuEl?.addEventListener('click', (e) => {
    const item = e?.target?.closest?.('button');
    if (!item) return;
    const action = item.dataset?.plusAction || item.getAttribute?.('data-plus-action');
    const tool = item.dataset?.tool || item.getAttribute?.('data-tool');
    const toggle = item.dataset?.toggle || item.getAttribute?.('data-toggle');

    if (action === 'attach_file') {
      closePlusMenu();
      fileInputEl?.click?.();
      return;
    }
    if (tool && TOOL_META[tool]) {
      selectedTool = selectedTool === tool ? null : tool;
      closePlusMenu();
      renderActiveChips();
      inputEl?.focus?.();
      return;
    }
    if (toggle === 'background') {
      if (!bgModeExplicit && isFreeBgLimitReached()) {
        closePlusMenu();
        openUpgradePaywall({ initialStep: 3, triggerFeature: 'background_task' });
        return;
      }
      bgModeExplicit = !bgModeExplicit;
      closePlusMenu();
      renderBgModeControls();
      return;
    }
    if (toggle === 'turbo') {
      turboMode = !turboMode;
      chrome.storage?.sync?.set?.({ turboMode })?.catch?.(() => {});
      closePlusMenu();
      renderTurboPill();
    }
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
    const hasQuote = Boolean(activePageQuote && activePageQuote.text && activePageQuote.text.length >= 2);
    if (!goal && pendingAttachments.length === 0 && !hasQuote) {
      // Empty-input primary button click triggers Live Voice directly!
      if (e?.type === 'submit' && sendBtn?.dataset?.mode === 'voice') {
        void toggleLiveVoiceSession();
      }
      return;
    }
    const effectiveGoal = goal
      || (pendingAttachments.length > 0
        ? (locale === 'en' ? 'Please read and help with the attached file(s).' : '첨부한 파일을 읽고 도와줘.')
        : tSafe('quoteFallbackGoal', locale === 'en' ? 'Explain the highlighted text.' : '선택한 내용을 설명해 줘.'));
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

  voiceBtn?.addEventListener('click', () => {
    void toggleLiveVoiceSession();
  });

  voiceMinimizeBtn?.addEventListener('click', () => {
    voiceBarMinimized = !voiceBarMinimized;
    updateVoiceBarOnly();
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
    if (msg.type === 'YOGI_PAGE_SELECTION_CHANGED') {
      applyIncomingPageSelection(msg);
      return;
    }
    if (msg.type === 'YOGI_QUOTA_EXHAUSTED') {
      triggerQuotaExhaustedModal(msg);
      return;
    }
    if (msg.type === 'YOGI_QUOTA_LIMIT') {
      const limitPlan = msg.plan || accountStatus?.plan || 'free';
      triggerQuotaExhaustedModal({
        taskId: msg.taskId || '',
        reason: msg.reason || msg.code || 'weekly_limit',
        code: msg.code || msg.reason || 'weekly_limit',
        usagePeriod: msg.usagePeriod || '',
        limitingBucket: msg.limitingBucket || '',
        resetsAt: msg.resetsAt || '',
        weeklyResetsAt: msg.weeklyResetsAt || '',
        monthlyResetsAt: msg.monthlyResetsAt || '',
        message: msg.message || '',
        plan: limitPlan,
        isPaid: msg.isPaid !== undefined ? msg.isPaid : accountStatus?.isPaid,
        trial: msg.trial !== undefined ? msg.trial : accountStatus?.trial,
        trialEligible: msg.trialEligible !== undefined ? msg.trialEligible : accountStatus?.trialEligible,
        currency: msg.currency || accountStatus?.currency,
        topupPacks: Array.isArray(msg.topupPacks) ? msg.topupPacks : accountStatus?.topupPacks,
      });
      if (limitPlan === 'pro' || limitPlan === 'max') {
        quotaLimitNotice = {
          code: msg.code || msg.reason || 'weekly_limit',
          reason: msg.reason || msg.code || 'weekly_limit',
          usagePeriod: msg.usagePeriod || '',
          limitingBucket: msg.limitingBucket || '',
          plan: limitPlan,
          message: msg.message || '',
          resetsAt: msg.resetsAt || accountStatus?.usage?.weekly?.resetsAt || accountStatus?.usage?.resetsAt || null,
          weeklyResetsAt: msg.weeklyResetsAt || accountStatus?.usage?.weekly?.resetsAt || null,
          monthlyResetsAt: msg.monthlyResetsAt || null,
          weekly: msg.weekly || accountStatus?.usage?.weekly || null,
          extraCredits: msg.extraCredits ?? accountStatus?.extraCredits ?? 0,
          topupPacks: Array.isArray(msg.topupPacks) ? msg.topupPacks : accountStatus?.topupPacks,
        };
        render();
      }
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
      inspectTasksForQuotaExhaustion(tasksById, msg.focusTaskId || selectedTaskId);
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
      if (confettiEnabled !== false && soundEffectsEnabled !== false) {
        globalThis.YogiSoundEffects?.playConfettiCelebrate?.();
      }
      return;
    }
    if (msg.type === 'YOGI_ONBOARDING_COMPLETE') {
      if (confettiEnabled !== false && typeof globalThis.YogiConfetti?.burst === 'function') {
        globalThis.YogiConfetti.burst({
          container: timelineEl || undefined,
        });
      }
      if (confettiEnabled !== false && soundEffectsEnabled !== false) {
        globalThis.YogiSoundEffects?.playConfettiCelebrate?.();
      }
      const bonusMsg = Boolean(msg.bonusGranted ?? msg.granted)
        ? (locale === 'en' ? 'First task done! Welcome bonus added 🎉' : '첫 작업 완료! 환영 보너스를 드렸어요 🎉')
        : (locale === 'en' ? 'First task complete! 🎉' : '첫 작업을 멋지게 마쳤어요! 🎉');
      showOnboardingToast(bonusMsg);
      void refreshStatus();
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
      if (changes.soundEffectsEnabled) {
        soundEffectsEnabled = changes.soundEffectsEnabled.newValue !== false;
      }
      if (changes.chatBubbleColor?.newValue) {
        applyChatBubbleColor(changes.chatBubbleColor.newValue);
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

  window.addEventListener('focus', () => {
    void refreshActivePageSelection();
  });

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      void refreshActivePageSelection();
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
        chrome.storage.sync.get(['theme', 'yogiCharacter', 'confettiEnabled', 'soundEffectsEnabled', 'chatBubbleColor', 'wakeWordEnabled', 'turboMode']),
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
      soundEffectsEnabled = sync?.soundEffectsEnabled !== false;
      applyChatBubbleColor(sync?.chatBubbleColor || 'default');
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
      refreshActivePageSelection(),
      checkUpdateStatus(),
    ]);
    await checkPendingQuotaExhausted();
  })();
})();
