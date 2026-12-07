// Yogi v2.7 Settings Controller:
// 6-tab ChatGPT-style sidebar, live KO/EN search, ? info popovers, Antigravity Voice Picker,
// local encrypted Yogi Vault CRUD, Monthly<->Annual billing cycle switch, and Character Studio.
(() => {
  const i18n = globalThis.YogiI18n;
  const VALID_TABS = new Set(['general', 'character', 'voice', 'memory', 'vault', 'billing', 'help']);
  const VALID_VOICES = ['gentle', 'calm', 'bright', 'warm', 'sage', 'verse', 'shimmer', 'alloy'];
  const VALID_FADE_MS = [2000, 4000, 8000, 0];
  const VALID_BUBBLE_COLORS = ['default', 'black', 'cream', 'lavender', 'teal'];
  const VALID_LOCK_DAYS = [1, 7, 14, 30];

  let locale = 'ko';
  let currentStatus = null;
  let selectedCurrency = 'KRW';
  let selectedMonths = 1;
  let activeTheme = 'system';
  let activeCharColor = '#885cf5';
  let activeSettingsTab = 'general';
  let searchQuery = '';
  let wakeWordState = { enabled: false, state: 'off', error: '' };
  let micPermissionState = 'unknown';
  let wakeWordFocusedFromHash = false;
  let confettiEnabled = true;
  let soundEffectsEnabled = true;
  let speechStyle = 'polite';
  let chatBubbleColor = 'default';
  let plansExpanded = false;
  let plansUserOverride = null;
  let plansCurrentlyVisible = false;
  let lastWeekPct = 0;
  let memoryData = { userNotes: [], siteMemories: [] };
  let accessLogData = { entries: [], summary7d: { read: 0, fill_send: 0, delete: 0, total: 0 }, days: [] };
  let vaultLockState = { autoLockDays: 7, manualLocked: false, locked: false };
  const expandedAccessLogIds = new Set();
  let turboMode = false;
  let annotationAutoFadeMs = 4000;
  let referralSummary = null;
  let toastTimer = null;
  let vaultToastTimer = null;
  let highlightTimer = null;
  let studioCtrl = null;
  let legacyBannerDismissed = false;
  let vaultEntries = [];
  let vaultExcludedDomains = [];

  const settingsShell = document.getElementById('settingsShell');
  const settingsSearchInput = document.getElementById('settingsSearchInput');
  const settingsSearchClearBtn = document.getElementById('settingsSearchClearBtn');
  const settingsSearchEmpty = document.getElementById('settingsSearchEmpty');
  const tabBtns = [...(document.querySelectorAll?.('[data-settings-tab]') || [])];
  const panelEls = [...(document.querySelectorAll?.('[data-settings-panel]') || [])];

  const savedToast = document.getElementById('savedToast');
  const quietUsageCard = document.getElementById('settingsQuietUsageCard');
  const quietPlanBadge = document.getElementById('quietPlanBadge');
  const quietUsagePct = document.getElementById('quietUsagePct');
  const quietUsageFill = document.getElementById('quietUsageFill');
  const quietUsageReset = document.getElementById('quietUsageReset');
  const quietUsageActionBtn = document.getElementById('quietUsageActionBtn');
  const billingUpgradeToggleBtn = document.getElementById('billingUpgradeToggleBtn');
  const trialBannerSlot = document.getElementById('settingsTrialBannerSlot');
  const legacyProUpgradeBanner = document.getElementById('legacyProUpgradeBanner');
  const signedOutCard = document.getElementById('signedOutCard');
  const signedInCard = document.getElementById('signedInCard');
  const accountName = document.getElementById('accountName');
  const accountEmail = document.getElementById('accountEmail');
  const openBillingPortalBtn = document.getElementById('openBillingPortalBtn');
  const manageSubBtn = document.getElementById('manageSubBtn');
  const activePlanLabel = document.getElementById('activePlanLabel');
  const allowanceNumbers = document.getElementById('allowanceNumbers');
  const allowanceFill = document.getElementById('allowanceFill');
  const allowanceReset = document.getElementById('allowanceReset');
  const extraCreditsRow = document.getElementById('extraCreditsRow');
  const extraCreditsBalance = document.getElementById('extraCreditsBalance');

  const billingCycleSwitchRow = document.getElementById('billingCycleSwitchRow');
  const billingCycleCurrentLabel = document.getElementById('billingCycleCurrentLabel');
  const billingCyclePolarBox = document.getElementById('billingCyclePolarBox');
  const billingCyclePortalBtn = document.getElementById('billingCyclePortalBtn');
  const billingCycleGrobleBox = document.getElementById('billingCycleGrobleBox');
  const billingCycleHint = document.getElementById('billingCycleHint');
  const billingCycleCancelBtn = document.getElementById('billingCycleCancelBtn');
  const billingCycleSwitchConfirmBtn = document.getElementById('billingCycleSwitchConfirmBtn');
  const billingCycleDirectSwitchBtn = document.getElementById('billingCycleDirectSwitchBtn');

  const topupSection = document.getElementById('topupSection');
  const topupFreeHint = document.getElementById('topupFreeHint');
  const topupSub = document.getElementById('topupSub');
  const topupSmallBtn = document.getElementById('topupSmallBtn');
  const topupLargeBtn = document.getElementById('topupLargeBtn');
  const plansSection = document.getElementById('plansSection');
  const priceFree = document.getElementById('priceFree');
  const pricePro = document.getElementById('pricePro');
  const priceMax = document.getElementById('priceMax');
  const openPaywallBtn = document.getElementById('openPaywallBtn');
  const upgradeProBtn = document.getElementById('upgradeProBtn');
  const upgradeMaxBtn = document.getElementById('upgradeMaxBtn');
  const billingError = document.getElementById('billingError');

  const openVoicePickerBtn = document.getElementById('openVoicePickerBtn');
  const voicePickerCurrentLabel = document.getElementById('voicePickerCurrentLabel');
  const voiceSelect = document.getElementById('voiceSelect');
  const wakeWordRow = document.getElementById('wakeword');
  const wakeWordToggle = document.getElementById('wakeWordToggle');
  const wakeWordStatusLabel = document.getElementById('wakeWordStatusLabel');
  const wakeWordGrantBtn = document.getElementById('wakeWordGrantBtn');
  const confettiToggle = document.getElementById('confettiToggle');
  const confettiStatusLabel = document.getElementById('confettiStatusLabel');
  const soundEffectsToggle = document.getElementById('soundEffectsToggle');
  const soundEffectsStatusLabel = document.getElementById('soundEffectsStatusLabel');
  const speechBtns = [...(document.querySelectorAll?.('[data-speech-val]') || [])];
  const speechPreviewUser = document.getElementById('speechPreviewUser');
  const speechPreviewAgent = document.getElementById('speechPreviewAgent');
  const bubbleColorBtns = [...(document.querySelectorAll?.('[data-bubble-val]') || [])];
  const turboRow = document.getElementById('turbo');
  const turboModeToggle = document.getElementById('turboModeToggle');
  const turboModeStatusLabel = document.getElementById('turboModeStatusLabel');

  // Memory section refs
  const memorySection = document.getElementById('memorySection');
  const memoryAddForm = document.getElementById('memoryAddForm');
  const memoryEditId = document.getElementById('memoryEditId');
  const memoryNoteInput = document.getElementById('memoryNoteInput');
  const memorySaveBtn = document.getElementById('memorySaveBtn');
  const memoryCancelEditBtn = document.getElementById('memoryCancelEditBtn');
  const memoryClearAllBtn = document.getElementById('memoryClearAllBtn');
  const memoryNotesList = document.getElementById('memoryNotesList');
  const memoryNotesEmpty = document.getElementById('memoryNotesEmpty');
  const memorySitesList = document.getElementById('memorySitesList');
  const memorySitesEmpty = document.getElementById('memorySitesEmpty');

  // Access Log & Vault Lock refs
  const accessStatRead = document.getElementById('accessStatRead');
  const accessStatFillSend = document.getElementById('accessStatFillSend');
  const accessStatDelete = document.getElementById('accessStatDelete');
  const vaultAutoLockBtns = [...(document.querySelectorAll?.('[data-lock-days]') || [])];
  const vaultLockStatusBadge = document.getElementById('vaultLockStatusBadge');
  const vaultInstantLockBtn = document.getElementById('vaultInstantLockBtn');
  const accessLogTimeline = document.getElementById('accessLogTimeline');
  const accessLogEmpty = document.getElementById('accessLogEmpty');
  const accessLogClearBtn = document.getElementById('accessLogClearBtn');

  const vaultSection = document.getElementById('vaultSection');
  const vaultAddBtn = document.getElementById('vaultAddBtn');
  const vaultFormWrap = document.getElementById('vaultFormWrap');
  const vaultEntryId = document.getElementById('vaultEntryId');
  const vaultLabelInput = document.getElementById('vaultLabelInput');
  const vaultDomainInput = document.getElementById('vaultDomainInput');
  const vaultUsernameInput = document.getElementById('vaultUsernameInput');
  const vaultPasswordInput = document.getElementById('vaultPasswordInput');
  const vaultSaveBtn = document.getElementById('vaultSaveBtn');
  const vaultCancelBtn = document.getElementById('vaultCancelBtn');
  const vaultFormError = document.getElementById('vaultFormError');
  const vaultStatusToast = document.getElementById('vaultStatusToast');
  const vaultList = document.getElementById('vaultList');
  const vaultEmptyState = document.getElementById('vaultEmptyState');
  const vaultExcludedList = document.getElementById('vaultExcludedList');
  const vaultExcludedEmpty = document.getElementById('vaultExcludedEmpty');

  const currBtns = [...(document.querySelectorAll?.('[data-curr-val]') || [])];
  const intBtns = [...(document.querySelectorAll?.('[data-int-val]') || [])];
  const cornerBtns = [...(document.querySelectorAll?.('[data-corner-val]') || [])];
  const fadeBtns = [...(document.querySelectorAll?.('[data-fade-ms]') || [])];
  const subBtns = [...(document.querySelectorAll?.('[data-sub-val]') || [])];
  const themeBtns = [...(document.querySelectorAll?.('[data-theme-val]') || [])];
  const langBtns = [...(document.querySelectorAll?.('[data-lang-val]') || [])];
  const modeRadios = [...(document.querySelectorAll?.('input[name="actionMode"]') || [])];
  const studioMount = document.getElementById('characterStudioMount');

  // Referral Card refs
  const referralCard = document.getElementById('referralCard');
  const refSignedOutEl = document.getElementById('settingsRefSignedOut');
  const refContentEl = document.getElementById('settingsRefContent');
  const refLinkTextEl = document.getElementById('settingsRefLinkText');
  const refCopyBtn = document.getElementById('settingsRefCopyBtn');
  const refQualifiedBadge = document.getElementById('settingsRefQualifiedBadge');
  const refEarnedBadge = document.getElementById('settingsRefEarnedBadge');
  const refProgressFill = document.getElementById('settingsRefProgressFill');
  const refMs5El = document.getElementById('settingsRefMs5');
  const refMs10El = document.getElementById('settingsRefMs10');
  const refClaimedBadge = document.getElementById('settingsRefClaimedBadge');
  const refClaimToggleBtn = document.getElementById('settingsRefClaimToggleBtn');
  const refClaimForm = document.getElementById('settingsRefClaimForm');
  const refCodeInput = document.getElementById('settingsRefCodeInput');
  const refClaimBtn = document.getElementById('settingsRefClaimBtn');
  const refClaimMsg = document.getElementById('settingsRefClaimMsg');
  const refErrorEl = document.getElementById('settingsRefError');

  const FALLBACK_I18N = {
    wakeWordLabel: ['"요기야" 음성 호출 대기', 'Wake word ("Hey Yogi")'],
    wakeWordHint: ['대기 중 비용 0원 · 호출 시 음성 연결', 'Zero cost while waiting · auto-starts voice'],
    wakeWordListening: ['"요기야" 대기 중', 'Listening for "Hey Yogi"'],
    wakeWordOff: ['웨이크워드 꺼짐', 'Wake word off'],
    wakeWordUnsupported: ['이 브라우저에서 음성 인식을 사용할 수 없어요', 'Speech recognition unavailable'],
    wakeWordGrantEnableBtn: ['마이크 권한 허용 및 호출 대기 켜기', 'Allow mic & enable wake word'],
    wakeWordGrantingBtn: ['마이크 권한 확인 중...', 'Checking microphone...'],
    confettiLabel: ['작업 완료 축하 효과 (Confetti)', 'Task completion confetti'],
    confettiOn: ['켜짐', 'On'],
    confettiOff: ['꺼짐', 'Off'],
    turboModeLabel: ['터보 모드', 'Turbo Mode'],
    turboModeHint: [
      '결제·전송·삭제를 포함한 모든 작업을 확인 카드 없이 바로 실행합니다.',
      'Execute every action—including sends, deletions, and checkouts—without confirmation cards.',
    ],
    turboModeOn: ['켜짐 · 확인 없이 바로 실행', 'On · Executing without confirmation cards'],
    turboModeOff: ['꺼짐 (기본 · 민감 작업은 확인 후 실행)', 'Off (Default · Confirm before sensitive actions)'],
    websiteBtn: ['요기 홈페이지', 'Yogi Website'],
    billingPortalBtn: ['구독 관리 포털 열기', 'Open billing portal'],
    billingPortalOpening: ['구독 관리 페이지 여는 중...', 'Opening billing portal...'],
    billingPortalErr: ['구독 관리 페이지를 열지 못했어요.', 'Could not open billing portal.'],
    signingInLabel: ['Google 로그인 중...', 'Signing in with Google...'],
    signInRequired: ['Google로 로그인하면 바로 시작할 수 있어요.', 'Sign in with Google to get started right away.'],
    signInCancelledErr: ['로그인이 취소되었어요. 다시 눌러 진행할 수 있어요.', 'Sign-in cancelled. Click again whenever ready.'],
    alreadySubscribedNotice: ['이미 해당 이용권 이상을 사용 중이에요!', 'You already have this plan or higher!'],
    creditsUnit: ['크레딧', 'credits'],
    weeklyCreditsLabel: ['주간 크레딧', 'Weekly credits'],
    weeklyResetLabel: ['다음 주간 초기화: {date}', 'Next weekly reset: {date}'],
    extraCreditsLabel: ['추가 크레딧 잔액', 'Extra credits'],
    extraCreditsRollover: ['이월 유지', 'Rolls over'],
    topupSectionTitle: ['1회성 추가 크레딧 충전', 'One-Time Extra Credit Packs'],
    topupSectionSub: ['필요할 때만 1회성 충전 · 미소진 크레딧은 만료 없이 이월돼요.', 'One-time packs when needed · unused extra credits never expire.'],
    topupCheckoutErr: ['추가 크레딧 결제 페이지를 열지 못했어요.', 'Could not open credit pack checkout.'],
    freeTopupValueBadge: ['Pro 구독이 크레딧당 최대 3배+ 더 알뜰해요', 'Pro gives 3×+ more credits per dollar + all features'],
  };

  function t(key, fallback = null, vars = null) {
    const raw = i18n?.t?.(locale, key, vars);
    if (raw && raw !== key) return raw;
    if (typeof fallback === 'string') return fallback;
    const pair = FALLBACK_I18N[key];
    if (pair) return locale === 'en' ? pair[1] : pair[0];
    return raw || key;
  }

  function syncAccentTheme(hexColor = activeCharColor, themePref = activeTheme) {
    if (hexColor) activeCharColor = hexColor;
    if (themePref) activeTheme = themePref;
    const darkMode = globalThis.YogiThemeSync?.resolveThemeIsDark?.(activeTheme);
    globalThis.YogiThemeSync?.applyAccentTheme?.(document.documentElement, activeCharColor, { darkMode });
  }

  function flashSaved() {
    if (!savedToast) return;
    savedToast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      if (savedToast) savedToast.hidden = true;
    }, 1600);
  }

  function setActiveSettingsTab(tab) {
    const nextTab = VALID_TABS.has(tab) ? tab : 'general';
    activeSettingsTab = nextTab;
    for (const btn of tabBtns) {
      const match = btn?.dataset?.settingsTab === nextTab;
      btn?.setAttribute?.('aria-selected', String(match));
    }
    if (!searchQuery.trim()) {
      for (const panel of panelEls) {
        const match = panel?.dataset?.settingsPanel === nextTab;
        if (panel) {
          panel.hidden = !match;
          if (panel.dataset) panel.dataset.active = String(match);
          panel.setAttribute?.('data-active', String(match));
        }
      }
    }
    if (nextTab === 'vault') {
      void loadVaultEntries();
      void loadVaultExcludedDomains();
      void loadAccessLog();
      void loadVaultLockState();
    } else if (nextTab === 'memory') {
      void loadMemories();
    } else if (nextTab === 'billing' && currentStatus?.state === 'signed_in') {
      void loadReferralSummary();
    }
  }

  function applySettingsSearch(raw = '') {
    searchQuery = String(raw || '');
    const trimmed = searchQuery.trim().toLowerCase();
    if (settingsSearchClearBtn) settingsSearchClearBtn.hidden = !trimmed;

    if (!trimmed) {
      if (settingsShell) {
        if (settingsShell.dataset) delete settingsShell.dataset.searching;
        settingsShell.removeAttribute?.('data-searching');
      }
      if (settingsSearchEmpty) settingsSearchEmpty.hidden = true;
      for (const panel of panelEls) {
        if (panel?.dataset) delete panel.dataset.searchMatch;
        panel?.removeAttribute?.('data-search-match');
        for (const row of panel?.querySelectorAll?.('[data-settings-row]') || []) {
          if (row?.dataset) delete row.dataset.searchMatch;
          row?.removeAttribute?.('data-search-match');
        }
      }
      setActiveSettingsTab(activeSettingsTab);
      return;
    }

    const tokens = trimmed.split(/\s+/).filter(Boolean);
    if (settingsShell) {
      if (settingsShell.dataset) settingsShell.dataset.searching = 'true';
      settingsShell.setAttribute?.('data-searching', 'true');
    }

    let matchedPanels = 0;
    for (const panel of panelEls) {
      if (!panel) continue;
      const rows = [...(panel.querySelectorAll?.('[data-settings-row]') || [])];
      const panelText = `${panel.querySelector?.('.card-head')?.textContent || ''} ${panel.dataset?.searchKeywords || ''}`.toLowerCase();
      const panelMatches = tokens.every((tok) => panelText.includes(tok));

      let rowMatchCount = 0;
      for (const row of rows) {
        const hay = `${row.textContent || ''} ${row.dataset?.searchKeywords || ''}`.toLowerCase();
        const isMatch = tokens.every((tok) => hay.includes(tok));
        if (isMatch) rowMatchCount += 1;
        if (row.dataset) row.dataset.searchMatch = String(isMatch);
        row.setAttribute?.('data-search-match', String(isMatch));
      }

      if (panelMatches && rowMatchCount === 0) {
        for (const row of rows) {
          if (row.dataset) row.dataset.searchMatch = 'true';
          row.setAttribute?.('data-search-match', 'true');
        }
        rowMatchCount = rows.length || 1;
      }

      const hasMatch = rowMatchCount > 0 || panelMatches;
      if (hasMatch) matchedPanels += 1;
      panel.hidden = !hasMatch;
      if (panel.dataset) panel.dataset.searchMatch = String(hasMatch);
      panel.setAttribute?.('data-search-match', String(hasMatch));
    }

    if (settingsSearchEmpty) {
      settingsSearchEmpty.hidden = matchedPanels > 0;
    }
  }

  function showBillingFeedback(message, { isNotice = false } = {}) {
    if (!billingError) return;
    billingError.className = isNotice ? 'settings-notice' : 'settings-error';
    billingError.textContent = message;
    billingError.hidden = false;
  }

  function clearBillingFeedback() {
    if (!billingError) return;
    billingError.hidden = true;
    billingError.className = 'settings-error';
    billingError.textContent = '';
  }

  function syncVoiceLabel(voiceKey = voiceSelect?.value || 'gentle') {
    if (!voicePickerCurrentLabel) return;
    const normalized = VALID_VOICES.includes(voiceKey) ? voiceKey : 'gentle';
    const catalog = globalThis.YogiVoicePicker?.VOICE_CATALOG;
    if (Array.isArray(catalog)) {
      const entry = catalog.find((v) => v.key === normalized);
      if (entry) {
        const name = locale === 'en' ? entry.nameEn : entry.nameKo;
        const caption = locale === 'en' ? entry.captionEn : entry.captionKo;
        voicePickerCurrentLabel.textContent = `${name} · ${caption}`;
        return;
      }
    }
    const keyMap = {
      gentle: 'voiceGentle',
      calm: 'voiceCalm',
      bright: 'voiceBright',
      warm: 'voiceWarm',
      sage: 'voiceSage',
      verse: 'voiceVerse',
      shimmer: 'voiceShimmer',
      alloy: 'voiceAlloy',
    };
    voicePickerCurrentLabel.textContent = t(keyMap[normalized] || 'voiceGentle');
  }

  function shouldShowWakeWordGrantBtn() {
    if (wakeWordState.state === 'unsupported') return false;
    if (wakeWordState.state === 'permission_required' || wakeWordState.error === 'permission_required') {
      return true;
    }
    const isActive = Boolean(wakeWordState.enabled) &&
      (wakeWordState.state === 'listening' || wakeWordState.state === 'paused_for_voice');
    if (isActive) return false;
    return micPermissionState === 'prompt' || micPermissionState === 'denied' || wakeWordFocusedFromHash;
  }

  function renderWakeWordStatus(next = wakeWordState) {
    wakeWordState = { ...wakeWordState, ...next };
    if (wakeWordToggle && next.enabled !== undefined) {
      wakeWordToggle.checked = Boolean(next.enabled);
    }
    if (wakeWordGrantBtn) {
      wakeWordGrantBtn.hidden = !shouldShowWakeWordGrantBtn();
      if (!wakeWordGrantBtn.disabled) {
        wakeWordGrantBtn.textContent = t('wakeWordGrantEnableBtn');
      }
    }
    if (!wakeWordStatusLabel) return;
    delete wakeWordStatusLabel.dataset.error;
    delete wakeWordStatusLabel.dataset.state;

    if (wakeWordState.error === 'sign_in_required' || wakeWordState.state === 'signed_out') {
      wakeWordStatusLabel.dataset.error = 'true';
      wakeWordStatusLabel.textContent = t(
        'signInRequired',
        locale === 'en' ? 'Sign in with Google to get started right away.' : 'Google로 로그인하면 바로 시작할 수 있어요.',
      );
      return;
    }
    if (wakeWordState.state === 'permission_required' || wakeWordState.error === 'permission_required') {
      wakeWordStatusLabel.dataset.error = 'true';
      wakeWordStatusLabel.textContent = t('voiceMicDenied');
      return;
    }
    if (wakeWordState.state === 'unsupported') {
      wakeWordStatusLabel.dataset.error = 'true';
      wakeWordStatusLabel.textContent = t('wakeWordUnsupported');
      return;
    }
    if (wakeWordState.error) {
      wakeWordStatusLabel.dataset.error = 'true';
      wakeWordStatusLabel.textContent = wakeWordState.error;
      return;
    }
    if (wakeWordState.state === 'listening' || (wakeWordState.enabled && wakeWordState.state !== 'off')) {
      wakeWordStatusLabel.dataset.state = 'listening';
      wakeWordStatusLabel.textContent = t('wakeWordListening');
      return;
    }
    wakeWordStatusLabel.textContent = t('wakeWordOff');
  }

  function renderConfettiStatus(enabled = confettiEnabled) {
    confettiEnabled = Boolean(enabled);
    if (confettiToggle) confettiToggle.checked = confettiEnabled;
    if (!confettiStatusLabel) return;
    confettiStatusLabel.dataset.state = confettiEnabled ? 'on' : 'off';
    confettiStatusLabel.textContent = confettiEnabled ? t('confettiOn') : t('confettiOff');
  }

  function renderSoundEffectsStatus(enabled = soundEffectsEnabled) {
    soundEffectsEnabled = Boolean(enabled);
    if (soundEffectsToggle) soundEffectsToggle.checked = soundEffectsEnabled;
    if (!soundEffectsStatusLabel) return;
    soundEffectsStatusLabel.dataset.state = soundEffectsEnabled ? 'on' : 'off';
    soundEffectsStatusLabel.textContent = soundEffectsEnabled ? t('confettiOn') : t('confettiOff');
  }

  function applySpeechStyle(style = speechStyle) {
    speechStyle = style === 'casual' ? 'casual' : 'polite';
    speechBtns.forEach((btn) => btn.setAttribute('aria-pressed', String(btn.dataset.speechVal === speechStyle)));
    if (speechPreviewUser) {
      speechPreviewUser.textContent = locale === 'en' ? 'Check the weather today' : '오늘 날씨 알려줘';
    }
    if (speechPreviewAgent) {
      if (locale === 'en') {
        speechPreviewAgent.textContent = speechStyle === 'casual'
          ? 'Sure thing! Checking it right now.'
          : 'Of course, let me check that for you right away.';
      } else {
        speechPreviewAgent.textContent = speechStyle === 'casual'
          ? '응, 지금 바로 확인해 줄게!'
          : '네, 지금 바로 확인해 드릴게요!';
      }
    }
  }

  function applyChatBubbleColor(preset = chatBubbleColor) {
    chatBubbleColor = VALID_BUBBLE_COLORS.includes(preset) ? preset : 'default';
    if (document.documentElement?.dataset) {
      document.documentElement.dataset.bubbleColor = chatBubbleColor;
    }
    document.documentElement?.setAttribute?.('data-bubble-color', chatBubbleColor);
    bubbleColorBtns.forEach((btn) => btn.setAttribute('aria-pressed', String(btn.dataset.bubbleVal === chatBubbleColor)));
  }

  function formatWeeklyPctText(pct, { weekly = true } = {}) {
    const clean = Math.max(0, Math.min(100, Math.round(Number(pct) || 0)));
    if (!weekly) {
      return locale === 'en' ? `${clean}% used` : `${clean}% 사용`;
    }
    return locale === 'en' ? `${clean}% used this week` : `주간 ${clean}% 사용`;
  }

  function syncBillingPlansVisibility(weekPct = lastWeekPct) {
    lastWeekPct = Number(weekPct) || 0;
    const isPaidMax = Boolean(currentStatus?.state === 'signed_in' && currentStatus.plan === 'max' && currentStatus.isPaid && !currentStatus.trial);
    const autoReveal = lastWeekPct >= 100;
    const showDetails = plansUserOverride !== null ? plansUserOverride : (plansExpanded || autoReveal);
    plansCurrentlyVisible = showDetails;
    if (plansSection) {
      plansSection.hidden = isPaidMax || !showDetails;
    }
    if (topupSection) {
      topupSection.hidden = !showDetails;
    }
    if (billingUpgradeToggleBtn) {
      billingUpgradeToggleBtn.setAttribute('aria-expanded', String(showDetails));
      if (isPaidMax) {
        billingUpgradeToggleBtn.textContent = showDetails
          ? (locale === 'en' ? 'Hide extra packs' : '추가 팩 접기')
          : (locale === 'en' ? 'Manage Plan · Extra Packs' : '플랜 관리 · 추가 팩');
      } else {
        billingUpgradeToggleBtn.textContent = showDetails
          ? (locale === 'en' ? 'Hide plans' : '플랜 접기')
          : (locale === 'en' ? 'Upgrade · View Plans' : '업그레이드 · 플랜 보기');
      }
    }
  }

  function renderTurboModeStatus(enabled = turboMode) {
    turboMode = Boolean(enabled);
    if (turboModeToggle) turboModeToggle.checked = turboMode;
    if (!turboModeStatusLabel) return;
    turboModeStatusLabel.dataset.state = turboMode ? 'on' : 'off';
    turboModeStatusLabel.textContent = turboMode ? t('turboModeOn') : t('turboModeOff');
  }

  function renderPrices() {
    const isUsd = selectedCurrency === 'USD';
    const isAnnual = selectedMonths === 12;
    const discountBadge = t('annualDiscountBadge');
    currBtns.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.currVal === selectedCurrency)));
    intBtns.forEach((b) => b.setAttribute('aria-pressed', String(Number(b.dataset.intVal) === selectedMonths)));

    if (priceFree) {
      priceFree.textContent = isUsd
        ? (locale === 'en' ? '$0 / 10 tasks per mo' : '$0 / 월 10건')
        : (locale === 'en' ? '₩0 / 10 tasks per mo' : '0원 / 월 10건');
    }

    if (isUsd) {
      if (isAnnual) {
        if (pricePro) pricePro.innerHTML = `<s class="sw-price-orig">$95.88</s> <span class="sw-price-now">$79.90/yr</span> <span class="sw-discount-pill">${discountBadge}</span>`;
        if (priceMax) priceMax.innerHTML = `<s class="sw-price-orig">$191.88</s> <span class="sw-price-now">$159.90/yr</span> <span class="sw-discount-pill">${discountBadge}</span>`;
      } else {
        if (pricePro) pricePro.textContent = '$7.99 / mo';
        if (priceMax) priceMax.textContent = '$15.99 / mo';
      }
    } else if (isAnnual) {
      const unit = locale === 'en' ? 'yr' : '년';
      if (pricePro) pricePro.innerHTML = `<s class="sw-price-orig">₩118,800</s> <span class="sw-price-now">₩99,000/${unit}</span> <span class="sw-discount-pill">${discountBadge}</span>`;
      if (priceMax) priceMax.innerHTML = `<s class="sw-price-orig">₩238,800</s> <span class="sw-price-now">₩199,000/${unit}</span> <span class="sw-discount-pill">${discountBadge}</span>`;
    } else {
      if (pricePro) pricePro.textContent = locale === 'en' ? '₩9,900/mo' : '월 9,900원';
      if (priceMax) priceMax.textContent = locale === 'en' ? '₩19,900/mo' : '월 19,900원';
    }

    if (upgradeProBtn) {
      upgradeProBtn.textContent = locale === 'en'
        ? (isAnnual ? 'Start Pro Annual' : 'Start Pro Monthly')
        : (isAnnual ? 'Pro 연간 시작' : 'Pro 월간 시작');
    }

    if (upgradeMaxBtn) {
      upgradeMaxBtn.textContent = locale === 'en'
        ? (isAnnual ? 'Start Max Annual' : 'Start Max Monthly')
        : (isAnnual ? 'Max 연간 시작' : 'Max 월간 시작');
    }

    renderTopupPacks();
  }

  function formatCreditsNum(amount) {
    if (i18n?.formatCredits) return i18n.formatCredits(amount);
    if (i18n?.formatKrw) return i18n.formatKrw(amount);
    return Number(amount || 0).toLocaleString('en-US');
  }

  function getEffectiveTopupPacks(status = currentStatus) {
    if (Array.isArray(status?.topupPacks) && status.topupPacks.length >= 2) {
      return status.topupPacks;
    }
    const isPaid = Boolean(status?.isPaid && !status?.trial && (status.plan === 'pro' || status.plan === 'max'));
    return isPaid
      ? [
          { packId: 'pro_s', size: 'small', tierGroup: 'paid', credits: 4500, priceKrw: 5000, priceUsdCents: 399 },
          { packId: 'pro_l', size: 'large', tierGroup: 'paid', credits: 9500, priceKrw: 10000, priceUsdCents: 799 },
        ]
      : [
          { packId: 'free_s', size: 'small', tierGroup: 'free', credits: 1500, priceKrw: 5000, priceUsdCents: 399 },
          { packId: 'free_l', size: 'large', tierGroup: 'free', credits: 3500, priceKrw: 10000, priceUsdCents: 799 },
        ];
  }

  function formatPackPrice(pack, currency) {
    if (currency === 'USD') {
      return `$${((Number(pack.priceUsdCents) || 399) / 100).toFixed(2)}`;
    }
    return locale === 'en'
      ? `₩${formatCreditsNum(pack.priceKrw)}`
      : `${formatCreditsNum(pack.priceKrw)}원`;
  }

  function renderTopupPacks() {
    if (!topupSection || !topupSmallBtn || !topupLargeBtn) return;
    const isPaid = Boolean(currentStatus?.isPaid && !currentStatus?.trial && (currentStatus.plan === 'pro' || currentStatus.plan === 'max'));
    const packs = getEffectiveTopupPacks(currentStatus);
    const small = packs.find((p) => p.size === 'small') || packs[0];
    const large = packs.find((p) => p.size === 'large') || packs[1];
    if (topupFreeHint) topupFreeHint.hidden = isPaid;
    if (topupSub) {
      topupSub.textContent = isPaid ? t('topupSectionSub') : t('freeTopupSub', t('topupSectionSub'));
    }
    if (small) {
      topupSmallBtn.textContent = t('topupPackBtn', null, {
        price: formatPackPrice(small, selectedCurrency),
        credits: formatCreditsNum(small.credits),
      });
    }
    if (large) {
      topupLargeBtn.textContent = t('topupPackBtn', null, {
        price: formatPackPrice(large, selectedCurrency),
        credits: formatCreditsNum(large.credits),
      });
    }
  }

  function renderBillingCycleSwitch(data) {
    if (!billingCycleSwitchRow) return;
    const isPaidSub = Boolean(data?.state === 'signed_in' && data.isPaid && !data.trial && (data.plan === 'pro' || data.plan === 'max'));
    billingCycleSwitchRow.hidden = !isPaidSub;
    if (!isPaidSub) return;

    const currentMonths = data.billingMonths === 12 ? 12 : 1;
    const targetMonths = currentMonths === 12 ? 1 : 12;
    const tierName = data.plan === 'max' ? 'Max' : 'Pro';
    if (billingCycleCurrentLabel) {
      billingCycleCurrentLabel.textContent = currentMonths === 12
        ? t('billingActiveAnnual', locale === 'en' ? `${tierName} Annual Plan` : `${tierName} 연간 구독 중`, { tier: tierName })
        : t('billingActiveMonthly', locale === 'en' ? `${tierName} Monthly Plan` : `${tierName} 월간 구독 중`, { tier: tierName });
    }

    const isPolar = data.provider === 'polar';
    if (billingCyclePolarBox) billingCyclePolarBox.hidden = !isPolar;
    if (billingCycleGrobleBox) billingCycleGrobleBox.hidden = isPolar;

    if (!isPolar) {
      const canceled = data.cancelAtPeriodEnd === true;
      if (billingCycleHint) {
        billingCycleHint.textContent = canceled
          ? t('billingCycleCanceledReadyHint', locale === 'en'
            ? 'Your current cycle is scheduled to end. Start your new billing cycle in one click below.'
            : '기존 구독 해지가 예약되어 있어요. 아래 버튼으로 바로 새 주기를 시작할 수 있어요.')
          : t('billingCycleCancelFirstHint', locale === 'en'
            ? 'To prevent double billing, cancel your current cycle in Step 1 before starting the new cycle in Step 2.'
            : '중복 결제를 막기 위해 1단계에서 기존 구독을 먼저 해지한 뒤 2단계로 새 주기를 시작해 주세요.');
      }
      if (billingCycleCancelBtn) billingCycleCancelBtn.hidden = canceled;
      if (billingCycleSwitchConfirmBtn) {
        billingCycleSwitchConfirmBtn.hidden = canceled;
        billingCycleSwitchConfirmBtn.textContent = targetMonths === 12
          ? t('billingCycleGrobleStep2Annual', locale === 'en' ? '2. Canceled · Switch to Annual' : '2. 해지 완료 · 연간으로 전환')
          : t('billingCycleGrobleStep2Monthly', locale === 'en' ? '2. Canceled · Switch to Monthly' : '2. 해지 완료 · 월간으로 전환');
      }
      if (billingCycleDirectSwitchBtn) {
        billingCycleDirectSwitchBtn.hidden = !canceled;
        billingCycleDirectSwitchBtn.textContent = targetMonths === 12
          ? t('billingCycleSwitchToAnnualBtn', locale === 'en' ? 'Switch to Annual (2 months free)' : '연간으로 전환 (2개월 무료)')
          : t('billingCycleSwitchToMonthlyBtn', locale === 'en' ? 'Switch to Monthly' : '월간으로 전환');
      }
    }
  }

  function applyStrings() {
    if (document.documentElement) document.documentElement.lang = locale;
    document.title = t('settingsTitle');
    for (const el of document.querySelectorAll?.('[data-i18n]') || []) {
      el.textContent = t(el.dataset.i18n);
    }
    if (settingsSearchInput) {
      settingsSearchInput.placeholder = t('settingsSearchPh', locale === 'en' ? 'Search settings...' : '설정 검색...');
    }
    if (settingsSearchClearBtn) {
      settingsSearchClearBtn.setAttribute('aria-label', t('settingsSearchClear', locale === 'en' ? 'Clear search' : '검색어 지우기'));
    }
    if (vaultLabelInput) vaultLabelInput.placeholder = t('vaultLabelPh', locale === 'en' ? 'e.g., Personal Notion' : '예: 네이버 개인, 회사 노션');
    if (vaultDomainInput) vaultDomainInput.placeholder = t('vaultDomainPh', locale === 'en' ? 'e.g., notion.so' : '예: naver.com');
    if (vaultUsernameInput) vaultUsernameInput.placeholder = t('vaultUsernamePh', locale === 'en' ? 'e.g., user@example.com' : '예: user@example.com');
    if (vaultPasswordInput) {
      const isEditing = Boolean(vaultEntryId?.value);
      vaultPasswordInput.placeholder = isEditing
        ? t('vaultPasswordEditPh', locale === 'en' ? 'Leave blank to keep existing' : '변경할 때만 새 비밀번호 입력')
        : t('vaultPasswordPh', locale === 'en' ? 'Enter password' : '비밀번호 입력');
    }
    if (refCodeInput) {
      refCodeInput.placeholder = t('inviteCodePlaceholder', locale === 'en' ? 'Enter invite code or link' : '초대 코드 또는 초대 링크 입력');
    }

    langBtns.forEach((btn) => btn.setAttribute('aria-pressed', String(btn.dataset.langVal === locale)));
    renderPrices();
    syncVoiceLabel(voiceSelect?.value || 'gentle');
    renderWakeWordStatus();
    renderConfettiStatus();
    renderSoundEffectsStatus();
    applySpeechStyle(speechStyle);
    applyChatBubbleColor(chatBubbleColor);
    renderTurboModeStatus();
    applyAnnotationAutoFade(annotationAutoFadeMs);
    renderVaultList();
    renderVaultExcludedList();
    renderVaultLockState();
    renderAccessLog();
    renderMemories();
    if (currentStatus) renderAccount(currentStatus);
    renderReferralCard();
    studioCtrl?.update({ locale });
  }

  function applyTheme(next) {
    activeTheme = next || 'system';
    if (document.documentElement?.dataset) document.documentElement.dataset.theme = activeTheme;
    themeBtns.forEach((btn) => btn.setAttribute('aria-pressed', String(btn.dataset.themeVal === activeTheme)));
    syncAccentTheme(activeCharColor, activeTheme);
  }

  function applyCornerLauncher(enabled) {
    const val = enabled ? 'on' : 'off';
    cornerBtns.forEach((btn) => btn.setAttribute('aria-pressed', String(btn.dataset.cornerVal === val)));
  }

  function applyAnnotationAutoFade(ms) {
    const parsed = Number(ms);
    annotationAutoFadeMs = VALID_FADE_MS.includes(parsed) ? parsed : 4000;
    fadeBtns.forEach((btn) => {
      btn.setAttribute('aria-pressed', String(Number(btn.dataset.fadeMs) === annotationAutoFadeMs));
    });
  }

  function applySubtitles(enabled) {
    const val = enabled ? 'on' : 'off';
    subBtns.forEach((btn) => btn.setAttribute('aria-pressed', String(btn.dataset.subVal === val)));
  }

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

  function renderReferralCard(summary = referralSummary) {
    if (!referralCard) return;
    if (refErrorEl) refErrorEl.hidden = true;
    const isSignedIn = currentStatus?.state === 'signed_in';
    if (refSignedOutEl) refSignedOutEl.hidden = isSignedIn;
    if (!isSignedIn) {
      if (refContentEl) refContentEl.hidden = true;
      if (refQualifiedBadge) refQualifiedBadge.hidden = true;
      return;
    }
    if (!summary) {
      if (refContentEl) refContentEl.hidden = true;
      return;
    }
    if (refContentEl) refContentEl.hidden = false;

    const code = String(summary.code || '').trim();
    const inviteUrl = summary.inviteUrl || (code ? `https://yogi-yogi.vercel.app/?ref=${code}` : 'https://yogi-yogi.vercel.app/');
    const qualified = Math.max(0, Number(summary.qualifiedCount || 0));
    const earned = Math.max(0, Number(summary.totalEarnedCredits || 0));
    const fiveReached = Boolean(summary.milestones?.fiveReached || qualified >= 5);
    const tenReached = Boolean(summary.milestones?.tenReached || qualified >= 10);
    const pct = Math.min(100, Math.round((Math.min(qualified, 10) / 10) * 100));

    if (refLinkTextEl) {
      refLinkTextEl.textContent = inviteUrl;
      refLinkTextEl.title = inviteUrl;
    }
    if (refQualifiedBadge) {
      refQualifiedBadge.hidden = false;
      refQualifiedBadge.textContent = t(
        'inviteQualifiedCount',
        locale === 'en' ? `${qualified} qualified` : `${qualified}명 완료`,
        { count: qualified },
      );
    }
    if (refEarnedBadge) {
      refEarnedBadge.textContent = t(
        'inviteEarnedTotal',
        locale === 'en' ? `${formatCreditsNum(earned)} cr earned` : `누적 적립 ${formatCreditsNum(earned)} cr`,
        { credits: formatCreditsNum(earned) },
      );
    }
    if (refProgressFill) refProgressFill.style.width = `${pct}%`;
    if (refMs5El) {
      if (refMs5El.dataset) refMs5El.dataset.reached = String(fiveReached);
      refMs5El.setAttribute?.('data-reached', String(fiveReached));
    }
    if (refMs10El) {
      if (refMs10El.dataset) refMs10El.dataset.reached = String(tenReached);
      refMs10El.setAttribute?.('data-reached', String(tenReached));
    }

    const claimedCode = String(summary.referredByCode || '').trim();
    if (claimedCode) {
      if (refClaimedBadge) {
        refClaimedBadge.textContent = t(
          'inviteClaimedBy',
          locale === 'en' ? `Applied invite code: ${claimedCode}` : `적용된 초대 코드: ${claimedCode}`,
          { code: claimedCode },
        );
        refClaimedBadge.hidden = false;
      }
      if (refClaimToggleBtn) refClaimToggleBtn.hidden = true;
      if (refClaimForm) refClaimForm.hidden = true;
    } else {
      if (refClaimedBadge) refClaimedBadge.hidden = true;
      if (refClaimToggleBtn) refClaimToggleBtn.hidden = false;
    }
  }

  async function loadReferralSummary() {
    if (!referralCard) return;
    if (currentStatus?.state !== 'signed_in') {
      referralSummary = null;
      renderReferralCard(null);
      return;
    }
    try {
      const resp = await chrome.runtime.sendMessage({ type: 'YOGI_GET_REFERRAL_SUMMARY' });
      if (resp?.ok) {
        referralSummary = resp.data && typeof resp.data === 'object' ? resp.data : resp;
        renderReferralCard(referralSummary);
      }
    } catch {}
  }

  function openPaywall(initialStep = null, triggerFeature = null) {
    if (!globalThis.YogiPaywall) return;
    globalThis.YogiPaywall.openPaywallModal({
      locale,
      status: currentStatus,
      initialStep,
      triggerFeature,
      i18n,
      onStatusUpdated: (freshStatus) => {
        if (freshStatus) renderAccount(freshStatus);
      },
      onStartedTrial: () => {
        flashSaved();
        loadAccount();
      },
    });
  }

  function renderAccount(data) {
    currentStatus = data;
    clearBillingFeedback();
    const isProOrMax = data?.state === 'signed_in' && (data.plan === 'pro' || data.plan === 'max');
    chrome.storage?.local?.set({ yogiPlanIsPaid: isProOrMax }).catch(() => {});
    studioCtrl?.update({ isProOrMax });

    if (globalThis.YogiPaywall) {
      globalThis.YogiPaywall.renderTrialExpiryBanner(trialBannerSlot, data, locale, i18n, {
        onUpgrade: () => openPaywall(3),
        onDismiss: () => {
          chrome.runtime.sendMessage({ type: 'YOGI_PROFILE_UPDATE', dismissTrialReminder: true }).catch(() => {});
        },
      });
      globalThis.YogiPaywall.renderLegacyProUpgradeBanner(legacyProUpgradeBanner, data, locale, i18n, {
        dismissed: legacyBannerDismissed,
        onSeeNewPro: () => openPaywall(3),
        onDismiss: () => {
          legacyBannerDismissed = true;
          chrome.storage?.local?.set({ yogiLegacyProBannerDismissed: true }).catch(() => {});
        },
      });
    }

    if (!data || data.state !== 'signed_in') {
      if (quietUsageCard) quietUsageCard.hidden = true;
      if (signedOutCard) signedOutCard.hidden = false;
      if (signedInCard) signedInCard.hidden = true;
      if (openBillingPortalBtn) openBillingPortalBtn.hidden = true;
      if (manageSubBtn) manageSubBtn.hidden = true;
      if (billingCycleSwitchRow) billingCycleSwitchRow.hidden = true;
      referralSummary = null;
      renderReferralCard(null);
      return;
    }

    if (signedOutCard) signedOutCard.hidden = true;
    if (signedInCard) signedInCard.hidden = false;
    if (accountName) accountName.textContent = data.account?.name || 'Google';
    if (accountEmail) accountEmail.textContent = data.account?.email || '';
    if (openBillingPortalBtn) openBillingPortalBtn.hidden = !data.isPaid;
    if (manageSubBtn) manageSubBtn.hidden = !data.isPaid;

    const used = data.usage?.used ?? 0;
    const limit = Math.max(1, data.usage?.limit ?? 10);
    const extraCredits = Math.max(0, Number(data.usage?.extraCredits ?? data.extraCredits ?? 0));
    const unitCredits = t('creditsUnit');

    let planBadgeText = t('planFreeName');
    let weekPct = Math.min(100, Math.round((used / limit) * 100));
    let resetLine = '';
    const isPaidMax = data.plan === 'max' && data.isPaid === true && !data.trial;

    if (data.trial) {
      planBadgeText = locale === 'en' ? 'Yogi Pro (7-Day Trial)' : '요기 Pro (7일 무료 체험)';
      resetLine = data.usage?.resetsAt
        ? t('resetsAtLabel', null, { date: i18n.formatResetDate(data.usage.resetsAt, locale) })
        : '';
    } else if (data.plan === 'max' || data.plan === 'pro') {
      const isMax = data.plan === 'max';
      const defaultWeekly = isMax ? 4725 : 2225;
      const weekly = data.usage?.weekly || {
        used,
        limit: data.usage?.unit === 'credits' ? limit : defaultWeekly,
        resetsAt: data.usage?.resetsAt || null,
      };
      weekPct = Math.min(100, Math.round((Number(weekly.used || 0) / Math.max(1, Number(weekly.limit || 1))) * 100));
      planBadgeText = isMax
        ? (data.billingMonths === 12 ? t('planMaxAnnualName') : t('planMaxMonthlyName'))
        : (data.billingMonths === 12 ? t('planProAnnualName') : t('planProMonthlyName'));
      resetLine = weekly.resetsAt
        ? t('weeklyResetLabel', null, { date: i18n.formatResetDate(weekly.resetsAt, locale) })
        : '';
    } else {
      planBadgeText = t('planFreeName');
      resetLine = data.usage?.resetsAt
        ? t('resetsAtLabel', null, { date: i18n.formatResetDate(data.usage.resetsAt, locale) })
        : '';
    }

    const isWeeklyPlan = !data.trial && (data.plan === 'max' || data.plan === 'pro');
    const pctLabel = formatWeeklyPctText(weekPct, { weekly: isWeeklyPlan });
    if (allowanceFill) allowanceFill.style.width = `${weekPct}%`;
    if (activePlanLabel) activePlanLabel.textContent = planBadgeText;
    if (allowanceNumbers) allowanceNumbers.textContent = pctLabel;
    if (allowanceReset) allowanceReset.textContent = resetLine;

    if (quietUsageCard) {
      quietUsageCard.hidden = false;
      if (quietPlanBadge) quietPlanBadge.textContent = planBadgeText;
      if (quietUsagePct) quietUsagePct.textContent = pctLabel;
      if (quietUsageFill) quietUsageFill.style.width = `${weekPct}%`;
      if (quietUsageReset) quietUsageReset.textContent = resetLine;
      if (quietUsageActionBtn) {
        quietUsageActionBtn.textContent = isPaidMax
          ? (locale === 'en' ? 'Manage Plan' : '플랜 관리')
          : (locale === 'en' ? 'Upgrade' : '업그레이드');
      }
    }

    syncBillingPlansVisibility(weekPct);

    if (extraCreditsRow) {
      extraCreditsRow.hidden = extraCredits <= 0;
      if (extraCreditsBalance) {
        extraCreditsBalance.textContent = `${formatCreditsNum(extraCredits)} ${unitCredits}`;
      }
    }

    renderBillingCycleSwitch(data);
    if (openPaywallBtn) {
      openPaywallBtn.hidden = data.trialEligible === false || data.isPaid === true || data.trial === true;
    }
    renderTopupPacks();
    void loadReferralSummary();
  }

  async function loadAccount() {
    clearBillingFeedback();
    try {
      const resp = await chrome.runtime.sendMessage({ type: 'YOGI_GET_STATUS' });
      const next = resp?.ok ? resp.data : { state: 'signed_out' };
      renderAccount(next);
      return next;
    } catch {
      const fallback = { state: 'signed_out' };
      renderAccount(fallback);
      return fallback;
    }
  }

  function isTierAlreadyCovered(status, tier) {
    if (!status || status.state !== 'signed_in' || !status.isPaid || status.trial) return false;
    if (tier === 'pro') return status.plan === 'pro' || status.plan === 'max';
    if (tier === 'max') return status.plan === 'max';
    return false;
  }

  async function ensureSignedInForBilling(triggerBtn = null) {
    const prevLabel = triggerBtn?.textContent || '';
    if (triggerBtn) {
      triggerBtn.disabled = true;
      triggerBtn.textContent = t('signingInLabel');
    }
    try {
      const signResp = await chrome.runtime.sendMessage({ type: 'YOGI_SIGN_IN' });
      if (!signResp?.ok) {
        throw new Error(signResp?.error || t('signInCancelledErr'));
      }
      const freshStatus = await loadAccount();
      return freshStatus?.state === 'signed_in' ? freshStatus : (signResp.data || { state: 'signed_in' });
    } finally {
      if (triggerBtn) {
        triggerBtn.disabled = false;
        triggerBtn.textContent = prevLabel;
      }
    }
  }

  async function startCheckout(tier, triggerBtn = null, { monthsOverride = null, allowCycleSwitch = false } = {}) {
    clearBillingFeedback();
    const targetMonths = monthsOverride || selectedMonths;
    try {
      let activeStatus = currentStatus;
      if (!activeStatus || activeStatus.state !== 'signed_in') {
        activeStatus = await ensureSignedInForBilling(triggerBtn);
      }

      if (!allowCycleSwitch && isTierAlreadyCovered(activeStatus, tier)) {
        showBillingFeedback(t('alreadySubscribedNotice'), { isNotice: true });
        return;
      }

      if (triggerBtn) triggerBtn.disabled = true;
      let resp = await chrome.runtime.sendMessage({
        type: 'YOGI_START_CHECKOUT',
        tier,
        months: targetMonths,
        currency: selectedCurrency,
        ...(allowCycleSwitch ? { allowCycleSwitch: true } : {}),
      });

      if (!resp?.ok && resp?.code === 'login') {
        activeStatus = await ensureSignedInForBilling(triggerBtn);
        if (!allowCycleSwitch && isTierAlreadyCovered(activeStatus, tier)) {
          showBillingFeedback(t('alreadySubscribedNotice'), { isNotice: true });
          return;
        }
        resp = await chrome.runtime.sendMessage({
          type: 'YOGI_START_CHECKOUT',
          tier,
          months: targetMonths,
          currency: selectedCurrency,
          ...(allowCycleSwitch ? { allowCycleSwitch: true } : {}),
        });
      }

      if (!resp?.ok || !resp.data?.url) {
        throw new Error(resp?.error || (locale === 'en' ? 'Could not open checkout.' : '결제 페이지를 열지 못했어요.'));
      }
      chrome.tabs.create({ url: resp.data.url });
    } catch (err) {
      showBillingFeedback(err?.message || (locale === 'en' ? 'Checkout unavailable right now.' : '결제 페이지를 열지 못했어요.'));
    } finally {
      if (triggerBtn) triggerBtn.disabled = false;
    }
  }

  async function startTopupCheckout(packSize, triggerBtn = null) {
    clearBillingFeedback();
    try {
      let activeStatus = currentStatus;
      if (!activeStatus || activeStatus.state !== 'signed_in') {
        activeStatus = await ensureSignedInForBilling(triggerBtn);
      }
      if (triggerBtn) triggerBtn.disabled = true;
      let resp = await chrome.runtime.sendMessage({
        type: 'YOGI_START_TOPUP_CHECKOUT',
        packSize,
        currency: selectedCurrency,
      });
      if (!resp?.ok && resp?.code === 'login') {
        await ensureSignedInForBilling(triggerBtn);
        resp = await chrome.runtime.sendMessage({
          type: 'YOGI_START_TOPUP_CHECKOUT',
          packSize,
          currency: selectedCurrency,
        });
      }
      if (!resp?.ok || !resp.data?.url) {
        throw new Error(resp?.error || t('topupCheckoutErr'));
      }
      chrome.tabs.create({ url: resp.data.url });
    } catch (err) {
      showBillingFeedback(err?.message || t('topupCheckoutErr'));
    } finally {
      if (triggerBtn) triggerBtn.disabled = false;
    }
  }

  async function openBillingPortal(triggerBtn = openBillingPortalBtn) {
    clearBillingFeedback();
    const prevLabel = triggerBtn?.textContent || t('billingPortalBtn');
    if (triggerBtn) {
      triggerBtn.disabled = true;
      triggerBtn.textContent = t('billingPortalOpening');
    }
    try {
      const resp = await chrome.runtime.sendMessage({ type: 'YOGI_OPEN_BILLING_PORTAL' });
      if (!resp?.ok || !resp.data?.url) {
        throw new Error(resp?.error || t('billingPortalErr'));
      }
      chrome.tabs.create({ url: resp.data.url });
    } catch (err) {
      showBillingFeedback(err?.message || t('billingPortalErr'));
    } finally {
      if (triggerBtn) {
        triggerBtn.disabled = false;
        triggerBtn.textContent = prevLabel;
      }
    }
  }

  // ==================== Yogi Vault CRUD ====================
  function showVaultToast(text) {
    if (!vaultStatusToast) return;
    vaultStatusToast.textContent = text;
    vaultStatusToast.hidden = false;
    clearTimeout(vaultToastTimer);
    vaultToastTimer = setTimeout(() => {
      if (vaultStatusToast) vaultStatusToast.hidden = true;
    }, 2000);
  }

  function openVaultForm(entry = null) {
    if (!vaultFormWrap) return;
    if (vaultFormError) vaultFormError.hidden = true;
    if (vaultEntryId) vaultEntryId.value = entry?.id || '';
    if (vaultLabelInput) vaultLabelInput.value = entry?.label || '';
    if (vaultDomainInput) vaultDomainInput.value = entry?.domain || '';
    if (vaultUsernameInput) vaultUsernameInput.value = entry?.username || '';
    if (vaultPasswordInput) {
      vaultPasswordInput.value = '';
      vaultPasswordInput.placeholder = entry?.id
        ? t('vaultPasswordEditPh', locale === 'en' ? 'Leave blank to keep existing' : '변경할 때만 새 비밀번호 입력')
        : t('vaultPasswordPh', locale === 'en' ? 'Enter password' : '비밀번호 입력');
    }
    vaultFormWrap.hidden = false;
    vaultLabelInput?.focus?.();
  }

  function closeVaultForm() {
    if (!vaultFormWrap) return;
    vaultFormWrap.hidden = true;
    if (vaultFormError) vaultFormError.hidden = true;
    if (vaultEntryId) vaultEntryId.value = '';
    if (vaultPasswordInput) vaultPasswordInput.value = '';
  }

  function renderVaultList() {
    if (!vaultList) return;
    vaultList.innerHTML = '';
    if (vaultEmptyState) {
      vaultEmptyState.hidden = vaultEntries.length > 0;
    }
    for (const entry of vaultEntries) {
      const row = document.createElement('div');
      row.className = 'vault-item';
      row.dataset.vaultId = entry.id;

      const main = document.createElement('div');
      main.className = 'vault-item-main';

      const top = document.createElement('div');
      top.className = 'vault-item-top';
      const labelEl = document.createElement('span');
      labelEl.className = 'vault-item-label';
      labelEl.textContent = entry.label || entry.domain;
      const domainEl = document.createElement('span');
      domainEl.className = 'vault-domain-pill';
      domainEl.textContent = entry.domain;
      top.append(labelEl, domainEl);

      const sub = document.createElement('div');
      sub.className = 'vault-item-sub';
      const userEl = document.createElement('span');
      userEl.textContent = entry.usernameHint || '';
      const maskEl = document.createElement('span');
      maskEl.className = 'vault-item-mask';
      maskEl.textContent = '••••••••';
      sub.append(userEl, maskEl);

      main.append(top, sub);

      const acts = document.createElement('div');
      acts.className = 'vault-item-actions';

      const editBtn = document.createElement('button');
      editBtn.type = 'button';
      editBtn.className = 'gb-btn gb-btn-sm gb-btn-secondary';
      editBtn.dataset.vaultEdit = entry.id;
      editBtn.textContent = t('vaultEditBtn', locale === 'en' ? 'Edit' : '편집');
      editBtn.addEventListener('click', async () => {
        try {
          const resp = await chrome.runtime.sendMessage({ type: 'YOGI_VAULT_GET_FOR_EDIT', id: entry.id });
          if (resp?.ok && resp.entry) {
            openVaultForm({
              id: resp.entry.id,
              label: resp.entry.label,
              domain: resp.entry.domain,
              username: resp.entry.username,
            });
            return;
          }
        } catch {}
        openVaultForm({
          id: entry.id,
          label: entry.label,
          domain: entry.domain,
          username: '',
        });
      });

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'gb-btn gb-btn-sm gb-btn-ghost';
      delBtn.dataset.vaultDelete = entry.id;
      delBtn.textContent = t('vaultDeleteBtn', locale === 'en' ? 'Delete' : '삭제');
      delBtn.addEventListener('click', async () => {
        delBtn.disabled = true;
        try {
          const resp = await chrome.runtime.sendMessage({ type: 'YOGI_VAULT_DELETE', id: entry.id });
          if (resp?.ok) {
            await loadVaultEntries();
            flashSaved();
          }
        } finally {
          delBtn.disabled = false;
        }
      });

      acts.append(editBtn, delBtn);
      row.append(main, acts);
      vaultList.appendChild(row);
    }
  }

  async function loadVaultEntries() {
    if (!vaultList && !vaultSection) return;
    try {
      const resp = await chrome.runtime.sendMessage({ type: 'YOGI_VAULT_LIST' });
      if (resp?.ok && Array.isArray(resp.entries)) {
        vaultEntries = resp.entries;
        renderVaultList();
      }
    } catch {}
  }

  function renderVaultExcludedList() {
    if (!vaultExcludedList) return;
    vaultExcludedList.innerHTML = '';
    if (vaultExcludedEmpty) {
      vaultExcludedEmpty.hidden = vaultExcludedDomains.length > 0;
    }
    for (const domain of vaultExcludedDomains) {
      const pill = document.createElement('div');
      pill.className = 'vault-excluded-pill';
      pill.dataset.excludedDomain = domain;

      const label = document.createElement('span');
      label.textContent = domain;

      const rmBtn = document.createElement('button');
      rmBtn.type = 'button';
      rmBtn.className = 'vault-excluded-remove';
      rmBtn.textContent = t('vaultExcludedRemoveBtn', locale === 'en' ? 'Re-enable' : '다시 허용');
      rmBtn.setAttribute('aria-label', `${domain} ${rmBtn.textContent}`);
      rmBtn.addEventListener('click', async () => {
        rmBtn.disabled = true;
        try {
          const resp = await chrome.runtime.sendMessage({
            type: 'YOGI_VAULT_REMOVE_EXCLUDED',
            domain,
          });
          if (resp?.ok && Array.isArray(resp.domains)) {
            vaultExcludedDomains = resp.domains;
          } else {
            vaultExcludedDomains = vaultExcludedDomains.filter((d) => d !== domain);
          }
          renderVaultExcludedList();
          flashSaved();
        } catch {
          rmBtn.disabled = false;
        }
      });

      pill.append(label, rmBtn);
      vaultExcludedList.appendChild(pill);
    }
  }

  async function loadVaultExcludedDomains() {
    if (!vaultExcludedList && !vaultSection) return;
    try {
      const resp = await chrome.runtime.sendMessage({ type: 'YOGI_VAULT_LIST_EXCLUDED' });
      if (resp?.ok && Array.isArray(resp.domains)) {
        vaultExcludedDomains = resp.domains;
        renderVaultExcludedList();
      }
    } catch {}
  }

  // ==================== v2.10 Local Access Log & Vault Auto-Lock ====================
  function formatClockTime(ts) {
    const d = new Date(Number(ts) || Date.now());
    const hh = String(d.getHours()).padStart(2, '0');
    const mm = String(d.getMinutes()).padStart(2, '0');
    return `${hh}:${mm}`;
  }

  function formatDayHeading(dayKey) {
    const now = new Date();
    const toKey = (dt) => `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
    const todayKey = toKey(now);
    const yesterdayKey = toKey(new Date(now.getTime() - 86_400_000));
    if (dayKey === todayKey) return locale === 'en' ? 'Today' : '오늘';
    if (dayKey === yesterdayKey) return locale === 'en' ? 'Yesterday' : '어제';
    return dayKey;
  }

  function renderVaultLockState() {
    const days = VALID_LOCK_DAYS.includes(Number(vaultLockState?.autoLockDays)) ? Number(vaultLockState.autoLockDays) : 7;
    vaultAutoLockBtns.forEach((btn) => {
      const v = Number(btn.dataset.lockDays);
      btn.setAttribute('aria-pressed', String(v === days));
      btn.textContent = locale === 'en' ? `${v}d` : `${v}일`;
    });
    const isLocked = Boolean(vaultLockState?.locked || vaultLockState?.manualLocked);
    if (vaultLockStatusBadge) {
      vaultLockStatusBadge.textContent = isLocked
        ? (locale === 'en' ? 'Vault locked · Autofill paused' : '금고 잠김 · 자동 입력 꺼짐')
        : (locale === 'en' ? `Vault active · Auto-locks after ${days}d idle` : `금고 사용 가능 · ${days}일 미사용 시 자동 잠금`);
    }
    if (vaultInstantLockBtn) {
      vaultInstantLockBtn.dataset.locked = String(isLocked);
      vaultInstantLockBtn.setAttribute('data-locked', String(isLocked));
      vaultInstantLockBtn.textContent = isLocked
        ? (locale === 'en' ? 'Turn Vault access back on' : '금고 잠금 해제')
        : (locale === 'en' ? 'Turn off Vault access' : '지금 금고 잠그기');
    }
  }

  async function loadVaultLockState() {
    if (!vaultInstantLockBtn && !vaultAutoLockBtns.length) return;
    try {
      const resp = await chrome.runtime.sendMessage({ type: 'YOGI_VAULT_LOCK_GET' });
      if (resp?.ok && resp.data) {
        vaultLockState = resp.data;
        renderVaultLockState();
      }
    } catch {}
  }

  function renderAccessLog() {
    const sum = accessLogData?.summary7d || { read: 0, fill_send: 0, delete: 0 };
    if (accessStatRead) accessStatRead.textContent = String(sum.read || 0);
    if (accessStatFillSend) accessStatFillSend.textContent = String(sum.fill_send || 0);
    if (accessStatDelete) accessStatDelete.textContent = String(sum.delete || 0);

    if (!accessLogTimeline) return;
    accessLogTimeline.innerHTML = '';
    const days = Array.isArray(accessLogData?.days) ? accessLogData.days : [];
    if (accessLogEmpty) accessLogEmpty.hidden = days.length > 0;
    if (!days.length) return;

    const catText = (cat) => {
      if (cat === 'fill_send') return locale === 'en' ? 'Fill / Send' : '입력·전송';
      if (cat === 'delete') return locale === 'en' ? 'Delete' : '삭제';
      return locale === 'en' ? 'Read' : '읽음';
    };

    for (const grp of days) {
      const dayWrap = document.createElement('div');
      dayWrap.className = 'access-day-group';
      const head = document.createElement('div');
      head.className = 'access-day-label';
      head.textContent = grp.label || formatDayHeading(grp.day);
      dayWrap.appendChild(head);

      for (const item of grp.items || []) {
        const expanded = expandedAccessLogIds.has(item.id);
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'access-row-btn';
        btn.setAttribute('aria-expanded', String(expanded));

        const top = document.createElement('div');
        top.className = 'access-row-top';

        const left = document.createElement('div');
        left.className = 'access-row-left';

        const catPill = document.createElement('span');
        catPill.className = 'access-cat-pill';
        catPill.dataset.cat = item.category || 'read';
        catPill.textContent = catText(item.category);

        const lbl = document.createElement('span');
        lbl.className = 'access-row-label';
        lbl.textContent = item.label || item.rawAction || '';

        left.append(catPill, lbl);

        const dom = document.createElement('span');
        dom.className = 'access-row-domain';
        dom.textContent = item.domain || '';

        const tm = document.createElement('span');
        tm.className = 'access-row-time';
        tm.textContent = formatClockTime(item.ts);

        top.append(left, dom, tm);
        btn.appendChild(top);

        if (expanded) {
          const det = document.createElement('div');
          det.className = 'access-row-detail';
          det.textContent = `${item.rawAction || ''} · ${item.tabUrl || item.domain || ''}`;
          btn.appendChild(det);
        }

        btn.addEventListener('click', () => {
          if (expandedAccessLogIds.has(item.id)) expandedAccessLogIds.delete(item.id);
          else expandedAccessLogIds.add(item.id);
          renderAccessLog();
        });
        dayWrap.appendChild(btn);
      }
      accessLogTimeline.appendChild(dayWrap);
    }
  }

  async function loadAccessLog() {
    if (!accessLogTimeline && !accessStatRead) return;
    try {
      const resp = await chrome.runtime.sendMessage({ type: 'YOGI_ACCESS_LOG_LIST', locale });
      if (resp?.ok) {
        const payload = resp.data || {
          entries: resp.entries || [],
          summary7d: resp.summary7d || { read: 0, fill_send: 0, delete: 0, total: 0 },
          days: resp.grouped || [],
        };
        accessLogData = payload;
        renderAccessLog();
      }
    } catch {}
  }

  // ==================== v2.10 Inspectable & Editable Memory ====================
  function renderMemories() {
    const notes = Array.isArray(memoryData?.userNotes)
      ? memoryData.userNotes
      : (Array.isArray(memoryData?.notes) ? memoryData.notes : []);
    const sites = Array.isArray(memoryData?.siteMemories)
      ? memoryData.siteMemories
      : (Array.isArray(memoryData?.sites) ? memoryData.sites : []);

    if (memoryNotesList) {
      memoryNotesList.innerHTML = '';
      if (memoryNotesEmpty) memoryNotesEmpty.hidden = notes.length > 0;
      for (const note of notes) {
        const row = document.createElement('div');
        row.className = 'memory-row';
        row.dataset.memoryId = note.id;

        const copy = document.createElement('div');
        copy.className = 'memory-row-copy';
        const textEl = document.createElement('span');
        textEl.className = 'memory-row-text';
        textEl.textContent = note.text || '';
        copy.appendChild(textEl);

        const acts = document.createElement('div');
        acts.className = 'memory-row-actions';
        const editBtn = document.createElement('button');
        editBtn.type = 'button';
        editBtn.className = 'gb-btn gb-btn-sm gb-btn-ghost';
        editBtn.textContent = locale === 'en' ? 'Edit' : '수정';
        editBtn.addEventListener('click', () => {
          if (memoryEditId) memoryEditId.value = note.id;
          if (memoryNoteInput) {
            memoryNoteInput.value = note.text || '';
            memoryNoteInput.focus?.();
          }
          if (memorySaveBtn) memorySaveBtn.textContent = locale === 'en' ? 'Save' : '저장';
          if (memoryCancelEditBtn) memoryCancelEditBtn.hidden = false;
        });

        const delBtn = document.createElement('button');
        delBtn.type = 'button';
        delBtn.className = 'gb-btn gb-btn-sm gb-btn-ghost';
        delBtn.textContent = locale === 'en' ? 'Delete' : '삭제';
        delBtn.addEventListener('click', async () => {
          await chrome.runtime.sendMessage({ type: 'YOGI_MEMORY_DELETE_NOTE', id: note.id }).catch(() => {});
          await loadMemories();
          flashSaved();
        });

        acts.append(editBtn, delBtn);
        row.append(copy, acts);
        memoryNotesList.appendChild(row);
      }
    }

    if (memorySitesList) {
      memorySitesList.innerHTML = '';
      if (memorySitesEmpty) memorySitesEmpty.hidden = sites.length > 0;
      for (const site of sites) {
        const hostVal = site.host || site.domain || '';
        const summaryVal = site.summary || site.notes || (Array.isArray(site.workflows) && site.workflows[0]?.summary) || '';
        const row = document.createElement('div');
        row.className = 'memory-row';
        row.dataset.memoryDomain = hostVal;

        const copy = document.createElement('div');
        copy.className = 'memory-row-copy';
        const domEl = document.createElement('span');
        domEl.className = 'memory-row-domain';
        domEl.textContent = hostVal;
        const textEl = document.createElement('span');
        textEl.className = 'memory-row-text';
        textEl.textContent = summaryVal;
        copy.append(domEl, textEl);

        const acts = document.createElement('div');
        acts.className = 'memory-row-actions';

        const editBtn = document.createElement('button');
        editBtn.type = 'button';
        editBtn.className = 'gb-btn gb-btn-sm gb-btn-ghost';
        editBtn.textContent = locale === 'en' ? 'Edit' : '수정';
        editBtn.addEventListener('click', () => {
          if (row.dataset.editing === 'true') return;
          row.dataset.editing = 'true';
          const input = document.createElement('input');
          input.type = 'text';
          input.className = 'gb-input memory-site-edit-input';
          input.value = summaryVal;
          input.setAttribute('aria-label', hostVal);
          textEl.hidden = true;
          copy.appendChild(input);
          input.focus?.();

          editBtn.hidden = true;
          delBtn.hidden = true;

          const saveBtn = document.createElement('button');
          saveBtn.type = 'button';
          saveBtn.className = 'gb-btn gb-btn-sm gb-btn-primary';
          saveBtn.textContent = locale === 'en' ? 'Save' : '저장';

          const cancelBtn = document.createElement('button');
          cancelBtn.type = 'button';
          cancelBtn.className = 'gb-btn gb-btn-sm gb-btn-ghost';
          cancelBtn.textContent = locale === 'en' ? 'Cancel' : '취소';

          const finishInline = () => {
            row.dataset.editing = 'false';
            input.remove();
            saveBtn.remove();
            cancelBtn.remove();
            textEl.hidden = false;
            editBtn.hidden = false;
            delBtn.hidden = false;
          };

          const commitSiteEdit = async () => {
            const nextText = String(input.value || '').trim();
            if (!nextText) {
              finishInline();
              return;
            }
            await chrome.runtime.sendMessage({
              type: 'YOGI_MEMORY_UPDATE_SITE',
              host: hostVal,
              domain: hostVal,
              summary: nextText,
              notes: nextText,
            }).catch(() => {});
            await loadMemories();
            flashSaved();
          };

          saveBtn.addEventListener('click', () => { void commitSiteEdit(); });
          cancelBtn.addEventListener('click', finishInline);
          input.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              void commitSiteEdit();
            } else if (e.key === 'Escape') {
              e.preventDefault();
              finishInline();
            }
          });
          acts.append(saveBtn, cancelBtn);
        });

        const delBtn = document.createElement('button');
        delBtn.type = 'button';
        delBtn.className = 'gb-btn gb-btn-sm gb-btn-ghost';
        delBtn.textContent = locale === 'en' ? 'Delete' : '삭제';
        delBtn.addEventListener('click', async () => {
          await chrome.runtime.sendMessage({ type: 'YOGI_MEMORY_DELETE_SITE', host: hostVal, domain: hostVal }).catch(() => {});
          await loadMemories();
          flashSaved();
        });
        acts.append(editBtn, delBtn);
        row.append(copy, acts);
        memorySitesList.appendChild(row);
      }
    }
  }

  async function loadMemories() {
    if (!memorySection && !memoryNotesList) return;
    try {
      const resp = await chrome.runtime.sendMessage({ type: 'YOGI_MEMORY_LIST' });
      if (resp?.ok) {
        memoryData = resp.data || { userNotes: resp.notes || [], siteMemories: resp.sites || [] };
        renderMemories();
      }
    } catch {}
  }

  // ==================== Event Bindings ====================
  tabBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      const tab = btn.dataset?.settingsTab;
      if (!tab) return;
      if (settingsSearchInput && settingsSearchInput.value) {
        settingsSearchInput.value = '';
        applySettingsSearch('');
      }
      setActiveSettingsTab(tab);
    });
  });

  settingsSearchInput?.addEventListener('input', () => {
    applySettingsSearch(settingsSearchInput.value);
  });

  settingsSearchClearBtn?.addEventListener('click', () => {
    if (settingsSearchInput) {
      settingsSearchInput.value = '';
      settingsSearchInput.focus?.();
    }
    applySettingsSearch('');
  });

  openVoicePickerBtn?.addEventListener('click', () => {
    if (!globalThis.YogiVoicePicker?.openVoicePicker) return;
    globalThis.YogiVoicePicker.openVoicePicker({
      currentVoice: voiceSelect?.value || 'gentle',
      locale,
      accentColor: activeCharColor,
      onSelect: (chosenKey) => {
        if (voiceSelect) {
          voiceSelect.value = chosenKey;
        }
        syncVoiceLabel(chosenKey);
        flashSaved();
      },
    });
  });

  vaultAddBtn?.addEventListener('click', () => {
    openVaultForm(null);
  });

  vaultCancelBtn?.addEventListener('click', () => {
    closeVaultForm();
  });

  vaultFormWrap?.addEventListener('submit', async (e) => {
    e.preventDefault?.();
    if (vaultFormError) vaultFormError.hidden = true;
    const entry = {
      ...(vaultEntryId?.value ? { id: vaultEntryId.value } : {}),
      label: String(vaultLabelInput?.value || '').trim(),
      domain: String(vaultDomainInput?.value || '').trim(),
      username: String(vaultUsernameInput?.value || '').trim(),
      password: String(vaultPasswordInput?.value || ''),
    };
    if (vaultSaveBtn) vaultSaveBtn.disabled = true;
    try {
      const resp = await chrome.runtime.sendMessage({ type: 'YOGI_VAULT_SAVE', entry });
      if (!resp?.ok) {
        throw new Error(resp?.error || t('vaultErrSave', locale === 'en' ? 'Check your fields.' : '입력값을 확인해 주세요.'));
      }
      if (resp.entry && resp.entry.id) {
        vaultEntries = [resp.entry, ...vaultEntries.filter((x) => x && x.id !== resp.entry.id)];
        renderVaultList();
      }
      closeVaultForm();
      await loadVaultEntries();
      showVaultToast(t('vaultSavedToast', locale === 'en' ? 'Saved securely in Vault' : 'Vault에 안전하게 저장했어요'));
      flashSaved();
    } catch (err) {
      if (vaultFormError) {
        vaultFormError.textContent = err?.message || t('vaultErrSave', locale === 'en' ? 'Check your fields.' : '입력값을 확인해 주세요.');
        vaultFormError.hidden = false;
      }
    } finally {
      if (vaultSaveBtn) vaultSaveBtn.disabled = false;
    }
  });

  document.getElementById('settingsSignInBtn')?.addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    clearBillingFeedback();
    try {
      const resp = await chrome.runtime.sendMessage({ type: 'YOGI_SIGN_IN' });
      if (!resp?.ok) throw new Error(resp?.error || t('signInCancelledErr'));
      await loadAccount();
    } catch (err) {
      showBillingFeedback(err?.message || t('signInCancelledErr'));
    } finally {
      btn.disabled = false;
    }
  });

  document.getElementById('signOutBtn')?.addEventListener('click', async () => {
    await chrome.runtime.sendMessage({ type: 'YOGI_SIGN_OUT' }).catch(() => {});
    renderAccount({ state: 'signed_out' });
  });

  openBillingPortalBtn?.addEventListener('click', () => openBillingPortal(openBillingPortalBtn));
  billingCyclePortalBtn?.addEventListener('click', () => openBillingPortal(billingCyclePortalBtn));
  billingCycleCancelBtn?.addEventListener('click', () => openBillingPortal(billingCycleCancelBtn));

  billingCycleSwitchConfirmBtn?.addEventListener('click', () => {
    const targetMonths = currentStatus?.billingMonths === 12 ? 1 : 12;
    const tier = currentStatus?.plan === 'max' ? 'max' : 'pro';
    if (globalThis.YogiPaywall?.openCycleSwitchConfirmModal) {
      globalThis.YogiPaywall.openCycleSwitchConfirmModal({
        locale,
        tier,
        targetMonths,
        currency: selectedCurrency,
        i18n,
      });
    } else {
      void startCheckout(tier, billingCycleSwitchConfirmBtn, { monthsOverride: targetMonths, allowCycleSwitch: true });
    }
  });

  billingCycleDirectSwitchBtn?.addEventListener('click', () => {
    const targetMonths = currentStatus?.billingMonths === 12 ? 1 : 12;
    const tier = currentStatus?.plan === 'max' ? 'max' : 'pro';
    void startCheckout(tier, billingCycleDirectSwitchBtn, { monthsOverride: targetMonths, allowCycleSwitch: true });
  });

  manageSubBtn?.addEventListener('click', () => {
    if (globalThis.YogiPaywall?.openRetentionModal) {
      globalThis.YogiPaywall.openRetentionModal({
        locale,
        status: currentStatus,
        i18n,
      });
    } else {
      openBillingPortal(manageSubBtn);
    }
  });

  document.getElementById('refreshStatusBtn')?.addEventListener('click', loadAccount);
  openPaywallBtn?.addEventListener('click', () => openPaywall(1));
  upgradeProBtn?.addEventListener('click', () => startCheckout('pro', upgradeProBtn));
  upgradeMaxBtn?.addEventListener('click', () => startCheckout('max', upgradeMaxBtn));
  topupSmallBtn?.addEventListener('click', () => startTopupCheckout('small', topupSmallBtn));
  topupLargeBtn?.addEventListener('click', () => startTopupCheckout('large', topupLargeBtn));

  currBtns.forEach((b) => b.addEventListener('click', () => {
    selectedCurrency = b.dataset.currVal;
    renderPrices();
  }));

  intBtns.forEach((b) => b.addEventListener('click', () => {
    selectedMonths = Number(b.dataset.intVal);
    renderPrices();
  }));

  modeRadios.forEach((radio) => {
    radio.addEventListener('change', async () => {
      if (!radio.checked) return;
      await chrome.storage.sync.set({ actionMode: radio.value });
      flashSaved();
    });
  });

  voiceSelect?.addEventListener('change', async () => {
    await chrome.storage.sync.set({ voiceStyle: voiceSelect.value });
    syncVoiceLabel(voiceSelect.value);
    flashSaved();
  });

  async function grantMicAndEnableWakeWord() {
    if (wakeWordToggle) wakeWordToggle.disabled = true;
    if (wakeWordGrantBtn) {
      wakeWordGrantBtn.disabled = true;
      wakeWordGrantBtn.textContent = t('wakeWordGrantingBtn');
    }
    try {
      try {
        if (!navigator.mediaDevices?.getUserMedia) {
          throw new Error('mic_unavailable');
        }
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        stream.getTracks().forEach((tr) => tr.stop());
        micPermissionState = 'granted';
      } catch {
        micPermissionState = 'denied';
        if (wakeWordToggle) wakeWordToggle.checked = false;
        await chrome.storage.sync.set({ wakeWordEnabled: false }).catch(() => {});
        renderWakeWordStatus({ enabled: false, state: 'permission_required', error: 'permission_required' });
        return false;
      }

      await chrome.storage.sync.set({ wakeWordEnabled: true });
      const resp = await chrome.runtime.sendMessage({ type: 'YOGI_WAKEWORD_ENABLE', locale }).catch(() => null);
      const state = resp?.state || (resp?.ok ? 'listening' : 'error');
      if (state === 'unsupported' || state === 'permission_required') {
        if (wakeWordToggle) wakeWordToggle.checked = false;
        await chrome.storage.sync.set({ wakeWordEnabled: false }).catch(() => {});
        renderWakeWordStatus({ enabled: false, state, error: resp?.error || state });
        return false;
      }
      renderWakeWordStatus({ enabled: true, state, error: '' });
      flashSaved();
      return true;
    } finally {
      if (wakeWordToggle) wakeWordToggle.disabled = false;
      if (wakeWordGrantBtn) {
        wakeWordGrantBtn.disabled = false;
        wakeWordGrantBtn.textContent = t('wakeWordGrantEnableBtn');
      }
    }
  }

  wakeWordGrantBtn?.addEventListener('click', () => {
    void grantMicAndEnableWakeWord();
  });

  wakeWordToggle?.addEventListener('change', async () => {
    const enable = Boolean(wakeWordToggle.checked);
    if (enable) {
      await grantMicAndEnableWakeWord();
      return;
    }
    wakeWordToggle.disabled = true;
    try {
      await chrome.storage.sync.set({ wakeWordEnabled: false });
      await chrome.runtime.sendMessage({ type: 'YOGI_WAKEWORD_DISABLE' }).catch(() => null);
      renderWakeWordStatus({ enabled: false, state: 'off', error: '' });
      flashSaved();
    } finally {
      wakeWordToggle.disabled = false;
    }
  });

  confettiToggle?.addEventListener('change', async () => {
    const enable = Boolean(confettiToggle.checked);
    renderConfettiStatus(enable);
    await chrome.storage.sync.set({ confettiEnabled: enable }).catch(() => {});
    flashSaved();
  });

  soundEffectsToggle?.addEventListener('change', async () => {
    const enable = Boolean(soundEffectsToggle.checked);
    renderSoundEffectsStatus(enable);
    await chrome.storage.sync.set({ soundEffectsEnabled: enable }).catch(() => {});
    flashSaved();
  });

  speechBtns.forEach((btn) => {
    btn.addEventListener('click', async () => {
      const next = btn.dataset.speechVal === 'casual' ? 'casual' : 'polite';
      applySpeechStyle(next);
      await chrome.storage.sync.set({ speechStyle: next }).catch(() => {});
      flashSaved();
    });
  });

  bubbleColorBtns.forEach((btn) => {
    btn.addEventListener('click', async () => {
      const next = btn.dataset.bubbleVal || 'default';
      applyChatBubbleColor(next);
      await chrome.storage.sync.set({ chatBubbleColor: next }).catch(() => {});
      flashSaved();
    });
  });

  quietUsageActionBtn?.addEventListener('click', () => {
    const isPaidMax = Boolean(currentStatus?.state === 'signed_in' && currentStatus.plan === 'max' && currentStatus.isPaid && !currentStatus.trial);
    if (isPaidMax) {
      void openBillingPortal(quietUsageActionBtn);
      return;
    }
    if (settingsSearchInput && settingsSearchInput.value) {
      settingsSearchInput.value = '';
      applySettingsSearch('');
    } else if (searchQuery) {
      applySettingsSearch('');
    }
    plansExpanded = true;
    plansUserOverride = true;
    setActiveSettingsTab('billing');
    syncBillingPlansVisibility(lastWeekPct);
    plansSection?.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
  });

  billingUpgradeToggleBtn?.addEventListener('click', () => {
    const nextShow = !plansCurrentlyVisible;
    plansExpanded = nextShow;
    plansUserOverride = nextShow;
    syncBillingPlansVisibility(lastWeekPct);
    if (nextShow) {
      plansSection?.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' });
    }
  });

  vaultAutoLockBtns.forEach((btn) => {
    btn.addEventListener('click', async () => {
      const days = Number(btn.dataset.lockDays);
      if (!VALID_LOCK_DAYS.includes(days)) return;
      const resp = await chrome.runtime.sendMessage({ type: 'YOGI_VAULT_LOCK_SET_DAYS', days }).catch(() => null);
      if (resp?.ok && resp.data) {
        vaultLockState = resp.data;
        renderVaultLockState();
        flashSaved();
      }
    });
  });

  vaultInstantLockBtn?.addEventListener('click', async () => {
    const currentlyLocked = Boolean(vaultLockState?.locked || vaultLockState?.manualLocked);
    const resp = await chrome.runtime.sendMessage({
      type: 'YOGI_VAULT_LOCK_SET_MANUAL',
      locked: !currentlyLocked,
    }).catch(() => null);
    if (resp?.ok && resp.data) {
      vaultLockState = resp.data;
      renderVaultLockState();
      flashSaved();
    }
  });

  accessLogClearBtn?.addEventListener('click', async () => {
    await chrome.runtime.sendMessage({ type: 'YOGI_ACCESS_LOG_CLEAR' }).catch(() => {});
    await loadAccessLog();
    flashSaved();
  });

  memoryAddForm?.addEventListener('submit', async (e) => {
    e?.preventDefault?.();
    const text = String(memoryNoteInput?.value || '').trim();
    if (!text) return;
    const id = String(memoryEditId?.value || '').trim() || undefined;
    await chrome.runtime.sendMessage({ type: 'YOGI_MEMORY_UPSERT_NOTE', id, text }).catch(() => {});
    if (memoryEditId) memoryEditId.value = '';
    if (memoryNoteInput) memoryNoteInput.value = '';
    if (memorySaveBtn) memorySaveBtn.textContent = t('memoryAddBtn', locale === 'en' ? 'Add memory' : '기억 추가');
    if (memoryCancelEditBtn) memoryCancelEditBtn.hidden = true;
    await loadMemories();
    flashSaved();
  });

  memoryCancelEditBtn?.addEventListener('click', () => {
    if (memoryEditId) memoryEditId.value = '';
    if (memoryNoteInput) memoryNoteInput.value = '';
    if (memorySaveBtn) memorySaveBtn.textContent = t('memoryAddBtn', locale === 'en' ? 'Add memory' : '기억 추가');
    memoryCancelEditBtn.hidden = true;
  });

  memoryClearAllBtn?.addEventListener('click', async () => {
    await chrome.runtime.sendMessage({ type: 'YOGI_MEMORY_CLEAR_ALL' }).catch(() => {});
    await loadMemories();
    flashSaved();
  });

  turboModeToggle?.addEventListener('change', async () => {
    const enable = Boolean(turboModeToggle.checked);
    renderTurboModeStatus(enable);
    await chrome.storage.sync.set({ turboMode: enable }).catch(() => {});
    flashSaved();
  });

  cornerBtns.forEach((btn) => {
    btn.addEventListener('click', async () => {
      const enable = btn.dataset.cornerVal === 'on';
      if (enable) {
        try {
          const has = await chrome.permissions.contains({ origins: ['https://*/*', 'http://*/*'] });
          if (!has) {
            const granted = await chrome.permissions.request({
              origins: ['https://*/*', 'http://*/*'],
              permissions: ['tabs'],
            });
            if (!granted) return;
          }
        } catch {}
      }
      applyCornerLauncher(enable);
      await chrome.storage.sync.set({ cornerLauncherEnabled: enable });
      await chrome.runtime.sendMessage({ type: 'YOGI_SYNC_CORNER_LAUNCHER' }).catch(() => {});
      flashSaved();
    });
  });

  fadeBtns.forEach((btn) => {
    btn.addEventListener('click', async () => {
      const ms = Number(btn.dataset.fadeMs);
      if (!VALID_FADE_MS.includes(ms)) return;
      applyAnnotationAutoFade(ms);
      await chrome.storage.sync.set({ annotationAutoFadeMs: ms }).catch(() => {});
      flashSaved();
    });
  });

  refCopyBtn?.addEventListener('click', async () => {
    const link = String(refLinkTextEl?.textContent || '').trim();
    if (!link) return;
    try {
      await navigator.clipboard?.writeText?.(link);
    } catch {}
    const orig = t('inviteCopyLinkBtn', locale === 'en' ? 'Copy Invite Link' : '링크 복사');
    refCopyBtn.textContent = t('inviteCopiedBtn', locale === 'en' ? 'Copied!' : '복사됨!');
    setTimeout(() => {
      if (refCopyBtn) refCopyBtn.textContent = orig;
    }, 1800);
  });

  refClaimToggleBtn?.addEventListener('click', () => {
    if (!refClaimForm) return;
    const nextOpen = refClaimForm.hidden;
    refClaimForm.hidden = !nextOpen;
    refClaimToggleBtn.setAttribute?.('aria-expanded', String(nextOpen));
    if (nextOpen) refCodeInput?.focus?.();
  });

  refClaimForm?.addEventListener('submit', async (e) => {
    e?.preventDefault?.();
    if (!refCodeInput) return;
    const code = extractReferralCode(refCodeInput.value);
    if (!code) {
      if (refClaimMsg) {
        refClaimMsg.dataset.error = 'true';
        refClaimMsg.textContent = t('inviteClaimErr', locale === 'en' ? 'Could not apply invite code. Please check and try again.' : '초대 코드를 적용하지 못했어요. 코드를 다시 확인해 주세요.');
        refClaimMsg.hidden = false;
      }
      return;
    }
    if (refClaimBtn) refClaimBtn.disabled = true;
    if (refClaimMsg) refClaimMsg.hidden = true;
    try {
      const resp = await chrome.runtime.sendMessage({ type: 'YOGI_CLAIM_REFERRAL', code });
      if (!resp?.ok) {
        throw new Error(resp?.error || t('inviteClaimErr', locale === 'en' ? 'Could not apply invite code. Please check and try again.' : '초대 코드를 적용하지 못했어요. 코드를 다시 확인해 주세요.'));
      }
      refCodeInput.value = '';
      if (refClaimMsg) {
        delete refClaimMsg.dataset.error;
        refClaimMsg.textContent = t('inviteClaimSuccess', locale === 'en' ? 'Invite code applied!' : '초대 코드가 적용되었어요!');
        refClaimMsg.hidden = false;
      }
      flashSaved();
      await loadReferralSummary();
    } catch (err) {
      if (refClaimMsg) {
        refClaimMsg.dataset.error = 'true';
        refClaimMsg.textContent = err?.message || t('inviteClaimErr', locale === 'en' ? 'Could not apply invite code. Please check and try again.' : '초대 코드를 적용하지 못했어요. 코드를 다시 확인해 주세요.');
        refClaimMsg.hidden = false;
      }
    } finally {
      if (refClaimBtn) refClaimBtn.disabled = false;
    }
  });

  subBtns.forEach((btn) => {
    btn.addEventListener('click', async () => {
      const enable = btn.dataset.subVal === 'on';
      applySubtitles(enable);
      await chrome.storage.sync.set({ subtitlesEnabled: enable });
      flashSaved();
    });
  });

  themeBtns.forEach((btn) => {
    btn.addEventListener('click', async () => {
      const next = btn.dataset.themeVal;
      applyTheme(next);
      await chrome.storage.sync.set({ theme: next });
      flashSaved();
    });
  });

  langBtns.forEach((btn) => {
    btn.addEventListener('click', async () => {
      locale = await i18n.setLocale(btn.dataset.langVal);
      selectedCurrency = locale === 'en' ? 'USD' : 'KRW';
      applyStrings();
      flashSaved();
    });
  });

  document.getElementById('changeShortcutBtn')?.addEventListener('click', () => {
    chrome.tabs.create({ url: 'chrome://extensions/shortcuts' });
  });

  document.getElementById('openWelcomeBtn')?.addEventListener('click', () => {
    chrome.tabs.create({ url: chrome.runtime.getURL('welcome.html') });
  });

  chrome.runtime?.onMessage?.addListener?.((msg) => {
    if (msg?.type === 'YOGI_WAKEWORD_EVENT') {
      renderWakeWordStatus({
        enabled: msg.enabled !== undefined ? Boolean(msg.enabled) : wakeWordState.enabled,
        state: msg.state || (msg.enabled ? 'listening' : 'off'),
        error: msg.error || '',
      });
    }
  });

  chrome.storage?.onChanged?.addListener?.((changes, area) => {
    if (area === 'local' && changes.yogiVaultEntries) {
      void loadVaultEntries();
      return;
    }
    if (area === 'local' && changes.yogiVaultExcludedDomains) {
      void loadVaultExcludedDomains();
      return;
    }
    if (area !== 'sync') return;
    if (changes.yogiCharacter?.newValue?.color) {
      syncAccentTheme(changes.yogiCharacter.newValue.color, activeTheme);
    }
    if (changes.theme?.newValue) {
      applyTheme(changes.theme.newValue);
    }
    if (changes.voiceStyle?.newValue && VALID_VOICES.includes(changes.voiceStyle.newValue)) {
      if (voiceSelect) voiceSelect.value = changes.voiceStyle.newValue;
      syncVoiceLabel(changes.voiceStyle.newValue);
    }
    if (changes.confettiEnabled && changes.confettiEnabled.newValue !== undefined) {
      renderConfettiStatus(changes.confettiEnabled.newValue !== false);
    }
    if (changes.soundEffectsEnabled && changes.soundEffectsEnabled.newValue !== undefined) {
      renderSoundEffectsStatus(changes.soundEffectsEnabled.newValue !== false);
    }
    if (changes.speechStyle?.newValue) {
      applySpeechStyle(changes.speechStyle.newValue);
    }
    if (changes.chatBubbleColor?.newValue) {
      applyChatBubbleColor(changes.chatBubbleColor.newValue);
    }
    if (changes.wakeWordEnabled && changes.wakeWordEnabled.newValue !== undefined) {
      renderWakeWordStatus({ enabled: Boolean(changes.wakeWordEnabled.newValue) });
    }
    if (changes.turboMode && changes.turboMode.newValue !== undefined) {
      renderTurboModeStatus(Boolean(changes.turboMode.newValue));
    }
    if (changes.annotationAutoFadeMs && changes.annotationAutoFadeMs.newValue !== undefined) {
      applyAnnotationAutoFade(changes.annotationAutoFadeMs.newValue);
    }
  });

  try {
    globalThis.matchMedia?.('(prefers-color-scheme: dark)')?.addEventListener?.('change', () => {
      if (activeTheme === 'system') syncAccentTheme(activeCharColor, activeTheme);
    });
  } catch {}

  function focusWakeWordSectionIfRequested() {
    let sectionParam = '';
    try {
      sectionParam = new URLSearchParams(location.search).get('section') || '';
    } catch {}
    const hash = String(location.hash || '').replace(/^#/, '').toLowerCase();
    const sec = String(sectionParam || '').toLowerCase();
    const route = sec || hash;

    if (route === 'wakewordsection' || route === 'wakeword' || route === 'voice' || route === 'voicesection') {
      setActiveSettingsTab('voice');
      if (route !== 'voice') {
        wakeWordFocusedFromHash = true;
        renderWakeWordStatus();
        const target = wakeWordRow || document.getElementById('wakeWordSection');
        target?.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
        if (target) {
          target.dataset.highlighted = 'true';
          clearTimeout(highlightTimer);
          highlightTimer = setTimeout(() => { delete target.dataset.highlighted; }, 3200);
        }
      }
    } else if (route === 'turbo' || route === 'turbomodesection' || route === 'general') {
      setActiveSettingsTab('general');
      if (route === 'turbo' || route === 'turbomodesection') {
        const target = turboRow || document.getElementById('turboModeSection');
        target?.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
        if (target) {
          target.dataset.highlighted = 'true';
          clearTimeout(highlightTimer);
          highlightTimer = setTimeout(() => { delete target.dataset.highlighted; }, 3200);
        }
        turboModeToggle?.focus?.();
      }
    } else if (route === 'character-studio' || route === 'character') {
      setActiveSettingsTab('character');
      document.getElementById('character-studio')?.scrollIntoView?.({ behavior: 'smooth' });
    } else if (route === 'memory' || route === 'memorysection') {
      setActiveSettingsTab('memory');
      memorySection?.scrollIntoView?.({ behavior: 'smooth' });
    } else if (route === 'vault' || route === 'vaultsection' || route === 'security' || route === 'accesslog') {
      setActiveSettingsTab('vault');
      vaultSection?.scrollIntoView?.({ behavior: 'smooth' });
    } else if (route === 'upgrade' || route === 'billing' || route === 'billingsection' || route === 'planssection' || route === 'topup' || route === 'topupsection' || route === 'referral' || route === 'invite' || route === 'referralcard') {
      if (route === 'upgrade' || route === 'planssection' || route === 'topup' || route === 'topupsection') {
        plansExpanded = true;
        plansUserOverride = true;
        syncBillingPlansVisibility(lastWeekPct);
      }
      setActiveSettingsTab('billing');
      const targetId = route === 'referral' || route === 'invite' || route === 'referralcard'
        ? 'referralCard'
        : (route === 'topup' || route === 'topupsection'
          ? 'topupSection'
          : (route === 'planssection' || route === 'upgrade' ? 'plansSection' : 'billingSection'));
      document.getElementById(targetId)?.scrollIntoView?.({ behavior: 'smooth' });
    } else if (route === 'help' || route === 'helpsection') {
      setActiveSettingsTab('help');
    } else {
      setActiveSettingsTab('general');
    }
  }

  (async function init() {
    locale = await i18n.getLocale();
    selectedCurrency = locale === 'en' ? 'USD' : 'KRW';
    try {
      const [prefs, local] = await Promise.all([
        chrome.storage.sync.get([
          'actionMode',
          'voiceStyle',
          'theme',
          'cornerLauncherEnabled',
          'subtitlesEnabled',
          'yogiCharacter',
          'wakeWordEnabled',
          'confettiEnabled',
          'soundEffectsEnabled',
          'speechStyle',
          'chatBubbleColor',
          'turboMode',
          'annotationAutoFadeMs',
        ]),
        chrome.storage.local.get(['yogiLegacyProBannerDismissed']),
      ]);
      legacyBannerDismissed = Boolean(local?.yogiLegacyProBannerDismissed);
      const mode = ['auto', 'ask', 'guide'].includes(prefs?.actionMode) ? prefs.actionMode : 'auto';
      const checkedRadio = modeRadios.find((r) => r.value === mode);
      if (checkedRadio) checkedRadio.checked = true;
      if (voiceSelect) {
        voiceSelect.value = VALID_VOICES.includes(prefs?.voiceStyle) ? prefs.voiceStyle : 'gentle';
      }
      activeCharColor = prefs?.yogiCharacter?.color || '#885cf5';
      applyTheme(prefs?.theme || 'system');
      applyCornerLauncher(prefs?.cornerLauncherEnabled !== false);
      applyAnnotationAutoFade(prefs?.annotationAutoFadeMs !== undefined ? prefs.annotationAutoFadeMs : 4000);
      applySubtitles(prefs?.subtitlesEnabled !== false);
      renderConfettiStatus(prefs?.confettiEnabled !== false);
      renderSoundEffectsStatus(prefs?.soundEffectsEnabled !== false);
      applySpeechStyle(prefs?.speechStyle || 'polite');
      applyChatBubbleColor(prefs?.chatBubbleColor || 'default');
      renderTurboModeStatus(Boolean(prefs?.turboMode));
      renderWakeWordStatus({
        enabled: Boolean(prefs?.wakeWordEnabled),
        state: prefs?.wakeWordEnabled ? 'listening' : 'off',
      });
    } catch {
      syncAccentTheme(activeCharColor, activeTheme);
    }

    try {
      if (navigator?.permissions?.query) {
        const perm = await navigator.permissions.query({ name: 'microphone' });
        if (perm?.state) micPermissionState = perm.state;
        if (perm && 'onchange' in perm) {
          perm.onchange = () => {
            micPermissionState = perm.state || 'unknown';
            renderWakeWordStatus();
          };
        }
      }
    } catch {}

    try {
      const wwResp = await chrome.runtime.sendMessage({ type: 'YOGI_GET_WAKEWORD_STATE' }).catch(() => null);
      if (wwResp?.ok && wwResp.data) {
        renderWakeWordStatus(wwResp.data);
      }
    } catch {}

    if (globalThis.YogiCharacterStudio && studioMount) {
      studioCtrl = globalThis.YogiCharacterStudio.mountCharacterStudio(studioMount, {
        locale,
        isProOrMax: false,
        i18n,
        onColorPreview: (colorHex) => syncAccentTheme(colorHex, activeTheme),
        onSaved: (normalized) => {
          if (normalized?.color) syncAccentTheme(normalized.color, activeTheme);
          flashSaved();
        },
        onRequestUpgrade: () => openPaywall(1),
      });
    }

    applyStrings();
    globalThis.YogiInfoPopover?.mountInfoPopovers?.(document);
    await loadAccount();
    await loadVaultEntries();
    await loadVaultExcludedDomains();
    await loadAccessLog();
    await loadVaultLockState();
    await loadMemories();
    focusWakeWordSectionIfRequested();
  })();
})();
