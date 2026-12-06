// Yogi v2.5 Settings Controller:
// Dynamic character theme sync, Dual KRW/USD Free/Pro/Max billing with sign-in-first checkout,
// interactive billing portal, wake-word & confetti toggles, and embedded Character Studio.
(() => {
  const i18n = globalThis.YogiI18n;
  let locale = 'ko';
  let currentStatus = null;
  let selectedCurrency = 'KRW';
  let selectedMonths = 12;
  let activeTheme = 'system';
  let activeCharColor = '#885cf5';
  let wakeWordState = { enabled: false, state: 'off', error: '' };
  let micPermissionState = 'unknown';
  let wakeWordFocusedFromHash = false;
  let confettiEnabled = true;
  let turboMode = false;
  let toastTimer = null;
  let highlightTimer = null;
  let studioCtrl = null;
  let legacyBannerDismissed = false;

  const savedToast = document.getElementById('savedToast');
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
  const monthlyAllowanceBlock = document.getElementById('monthlyAllowanceBlock');
  const monthlyAllowanceNumbers = document.getElementById('monthlyAllowanceNumbers');
  const monthlyAllowanceFill = document.getElementById('monthlyAllowanceFill');
  const monthlyAllowanceReset = document.getElementById('monthlyAllowanceReset');
  const extraCreditsRow = document.getElementById('extraCreditsRow');
  const extraCreditsBalance = document.getElementById('extraCreditsBalance');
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
  const voiceSelect = document.getElementById('voiceSelect');
  const wakeWordRow = document.getElementById('wakeword');
  const wakeWordToggle = document.getElementById('wakeWordToggle');
  const wakeWordStatusLabel = document.getElementById('wakeWordStatusLabel');
  const wakeWordGrantBtn = document.getElementById('wakeWordGrantBtn');
  const confettiToggle = document.getElementById('confettiToggle');
  const confettiStatusLabel = document.getElementById('confettiStatusLabel');
  const turboRow = document.getElementById('turbo');
  const turboModeToggle = document.getElementById('turboModeToggle');
  const turboModeStatusLabel = document.getElementById('turboModeStatusLabel');
  const currBtns = [...document.querySelectorAll('[data-curr-val]')];
  const intBtns = [...document.querySelectorAll('[data-int-val]')];
  const cornerBtns = [...document.querySelectorAll('[data-corner-val]')];
  const subBtns = [...document.querySelectorAll('[data-sub-val]')];
  const themeBtns = [...document.querySelectorAll('[data-theme-val]')];
  const langBtns = [...document.querySelectorAll('[data-lang-val]')];
  const modeRadios = [...document.querySelectorAll('input[name="actionMode"]')];
  const studioMount = document.getElementById('characterStudioMount');

  const FALLBACK_I18N = {
    wakeWordLabel: ['"요기야" 음성 호출 대기', 'Wake word ("Hey Yogi")'],
    wakeWordHint: ['마이크 대기 중 비용 0원 · 호출 시 실시간 음성 자동 연결', 'Zero cost while waiting · auto-starts live voice'],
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
    monthlyCreditsLabel: ['월간 총 사용량', 'Monthly total'],
    weeklyResetLabel: ['다음 주간 초기화: {date}', 'Next weekly reset: {date}'],
    monthlyResetLabel: ['다음 결제일 초기화: {date}', 'Next billing reset: {date}'],
    extraCreditsLabel: ['추가 크레딧 잔액', 'Extra credits'],
    extraCreditsRollover: ['이월 유지', 'Rolls over'],
    topupSectionTitle: ['1회성 추가 크레딧 충전', 'One-Time Extra Credit Packs'],
    topupSectionSub: ['필요할 때만 1회성으로 충전해요. 미소진 크레딧은 초기화 후에도 계속 이월됩니다.', 'Top up only when you need more. Unused extra credits roll over across resets.'],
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
    savedToast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { savedToast.hidden = true; }, 1600);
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

    priceFree.textContent = isUsd
      ? (locale === 'en' ? '$0 / 10 tasks per mo' : '$0 / 월 10건')
      : (locale === 'en' ? '₩0 / 10 tasks per mo' : '0원 / 월 10건');

    if (isUsd) {
      if (isAnnual) {
        pricePro.innerHTML = `<s class="sw-price-orig">$95.88</s> <span class="sw-price-now">$79.90/yr</span> <span class="sw-discount-pill">${discountBadge}</span>`;
        priceMax.innerHTML = `<s class="sw-price-orig">$191.88</s> <span class="sw-price-now">$159.90/yr</span> <span class="sw-discount-pill">${discountBadge}</span>`;
      } else {
        pricePro.textContent = '$7.99 / mo';
        priceMax.textContent = '$15.99 / mo';
      }
    } else if (isAnnual) {
      const unit = locale === 'en' ? 'yr' : '년';
      pricePro.innerHTML = `<s class="sw-price-orig">₩118,800</s> <span class="sw-price-now">₩99,000/${unit}</span> <span class="sw-discount-pill">${discountBadge}</span>`;
      priceMax.innerHTML = `<s class="sw-price-orig">₩238,800</s> <span class="sw-price-now">₩199,000/${unit}</span> <span class="sw-discount-pill">${discountBadge}</span>`;
    } else {
      pricePro.textContent = locale === 'en' ? '₩9,900/mo' : '월 9,900원';
      priceMax.textContent = locale === 'en' ? '₩19,900/mo' : '월 19,900원';
    }

    upgradeProBtn.textContent = locale === 'en'
      ? (isAnnual ? 'Start Pro Annual' : 'Start Pro Monthly')
      : (isAnnual ? 'Pro 연간 시작' : 'Pro 월간 시작');

    upgradeMaxBtn.textContent = locale === 'en'
      ? (isAnnual ? 'Start Max Annual' : 'Start Max Monthly')
      : (isAnnual ? 'Max 연간 시작' : 'Max 월간 시작');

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

  function applyStrings() {
    document.documentElement.lang = locale;
    document.title = t('settingsTitle');
    for (const el of document.querySelectorAll('[data-i18n]')) {
      el.textContent = t(el.dataset.i18n);
    }
    langBtns.forEach((btn) => btn.setAttribute('aria-pressed', String(btn.dataset.langVal === locale)));
    renderPrices();
    renderWakeWordStatus();
    renderConfettiStatus();
    renderTurboModeStatus();
    if (currentStatus) renderAccount(currentStatus);
    studioCtrl?.update({ locale });
  }

  function applyTheme(next) {
    activeTheme = next || 'system';
    document.documentElement.dataset.theme = activeTheme;
    themeBtns.forEach((btn) => btn.setAttribute('aria-pressed', String(btn.dataset.themeVal === activeTheme)));
    syncAccentTheme(activeCharColor, activeTheme);
  }

  function applyCornerLauncher(enabled) {
    const val = enabled ? 'on' : 'off';
    cornerBtns.forEach((btn) => btn.setAttribute('aria-pressed', String(btn.dataset.cornerVal === val)));
  }

  function applySubtitles(enabled) {
    const val = enabled ? 'on' : 'off';
    subBtns.forEach((btn) => btn.setAttribute('aria-pressed', String(btn.dataset.subVal === val)));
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
      signedOutCard.hidden = false;
      signedInCard.hidden = true;
      if (openBillingPortalBtn) openBillingPortalBtn.hidden = true;
      if (manageSubBtn) manageSubBtn.hidden = true;
      return;
    }

    signedOutCard.hidden = true;
    signedInCard.hidden = false;
    accountName.textContent = data.account?.name || 'Google';
    accountEmail.textContent = data.account?.email || '';
    if (openBillingPortalBtn) openBillingPortalBtn.hidden = !data.isPaid;
    if (manageSubBtn) manageSubBtn.hidden = !data.isPaid;

    const used = data.usage?.used ?? 0;
    const limit = Math.max(1, data.usage?.limit ?? 10);
    const extraCredits = Math.max(0, Number(data.usage?.extraCredits ?? data.extraCredits ?? 0));
    const unitCredits = t('creditsUnit');

    if (data.trial) {
      const pct = Math.min(100, Math.round((used / limit) * 100));
      allowanceFill.style.width = `${pct}%`;
      activePlanLabel.textContent = locale === 'en' ? 'Yogi Pro (7-Day Trial)' : '요기 Pro (7일 무료 체험)';
      allowanceNumbers.textContent = locale === 'en' ? `${used} / ${limit} tasks` : `${used} / ${limit}건`;
      allowanceReset.textContent = data.usage?.resetsAt
        ? t('resetsAtLabel', null, { date: i18n.formatResetDate(data.usage.resetsAt, locale) })
        : '';
      if (monthlyAllowanceBlock) monthlyAllowanceBlock.hidden = true;
      plansSection.hidden = false;
    } else if (data.plan === 'max' || data.plan === 'pro') {
      const isMax = data.plan === 'max';
      const defaultMonthly = Number(data.monthlyBudgetKrw) > 0 ? Number(data.monthlyBudgetKrw) : (isMax ? 18900 : 8900);
      const defaultWeekly = Math.floor(defaultMonthly / 4);
      const weekly = data.usage?.weekly || {
        used: data.usage?.unit === 'credits' ? used : used,
        limit: data.usage?.unit === 'credits' ? limit : defaultWeekly,
        resetsAt: data.usage?.resetsAt || null,
      };
      const monthly = data.usage?.monthly || {
        used: data.usage?.used ?? 0,
        limit: defaultMonthly,
        resetsAt: data.proUntil || data.usage?.resetsAt || null,
      };
      const weekPct = Math.min(100, Math.round((Number(weekly.used || 0) / Math.max(1, Number(weekly.limit || 1))) * 100));
      const monthPct = Math.min(100, Math.round((Number(monthly.used || 0) / Math.max(1, Number(monthly.limit || 1))) * 100));
      allowanceFill.style.width = `${weekPct}%`;

      const planTitle = isMax
        ? (data.billingMonths === 12 ? t('planMaxAnnualName') : t('planMaxMonthlyName'))
        : (data.billingMonths === 12 ? t('planProAnnualName') : t('planProMonthlyName'));
      activePlanLabel.textContent = `${planTitle} · ${t('weeklyCreditsLabel')}`;
      allowanceNumbers.textContent = `${formatCreditsNum(weekly.used)} / ${formatCreditsNum(weekly.limit)} ${unitCredits}`;
      allowanceReset.textContent = weekly.resetsAt
        ? t('weeklyResetLabel', null, { date: i18n.formatResetDate(weekly.resetsAt, locale) })
        : '';

      if (monthlyAllowanceBlock) {
        monthlyAllowanceBlock.hidden = false;
        if (monthlyAllowanceNumbers) {
          monthlyAllowanceNumbers.textContent = `${formatCreditsNum(monthly.used)} / ${formatCreditsNum(monthly.limit)} ${unitCredits}`;
        }
        if (monthlyAllowanceFill) {
          monthlyAllowanceFill.style.width = `${monthPct}%`;
        }
        if (monthlyAllowanceReset) {
          monthlyAllowanceReset.textContent = monthly.resetsAt
            ? t('monthlyResetLabel', null, { date: i18n.formatResetDate(monthly.resetsAt, locale) })
            : '';
        }
      }
      plansSection.hidden = isMax && data.isPaid === true;
    } else {
      const pct = Math.min(100, Math.round((used / limit) * 100));
      allowanceFill.style.width = `${pct}%`;
      activePlanLabel.textContent = t('planFreeName');
      allowanceNumbers.textContent = locale === 'en' ? `${used} / ${limit} tasks` : `${used} / ${limit}건`;
      allowanceReset.textContent = data.usage?.resetsAt
        ? t('resetsAtLabel', null, { date: i18n.formatResetDate(data.usage.resetsAt, locale) })
        : '';
      if (monthlyAllowanceBlock) monthlyAllowanceBlock.hidden = true;
      plansSection.hidden = false;
    }

    if (extraCreditsRow) {
      extraCreditsRow.hidden = extraCredits <= 0;
      if (extraCreditsBalance) {
        extraCreditsBalance.textContent = `${formatCreditsNum(extraCredits)} ${unitCredits}`;
      }
    }

    openPaywallBtn.hidden = data.trialEligible === false || data.isPaid === true || data.trial === true;
    renderTopupPacks();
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

  async function startCheckout(tier, triggerBtn = null) {
    clearBillingFeedback();
    try {
      let activeStatus = currentStatus;
      if (!activeStatus || activeStatus.state !== 'signed_in') {
        activeStatus = await ensureSignedInForBilling(triggerBtn);
      }

      if (isTierAlreadyCovered(activeStatus, tier)) {
        showBillingFeedback(t('alreadySubscribedNotice'), { isNotice: true });
        return;
      }

      if (triggerBtn) triggerBtn.disabled = true;
      let resp = await chrome.runtime.sendMessage({
        type: 'YOGI_START_CHECKOUT',
        tier,
        months: selectedMonths,
        currency: selectedCurrency,
      });

      if (!resp?.ok && resp?.code === 'login') {
        activeStatus = await ensureSignedInForBilling(triggerBtn);
        if (isTierAlreadyCovered(activeStatus, tier)) {
          showBillingFeedback(t('alreadySubscribedNotice'), { isNotice: true });
          return;
        }
        resp = await chrome.runtime.sendMessage({
          type: 'YOGI_START_CHECKOUT',
          tier,
          months: selectedMonths,
          currency: selectedCurrency,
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

  document.getElementById('settingsSignInBtn').addEventListener('click', async (e) => {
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

  document.getElementById('signOutBtn').addEventListener('click', async () => {
    await chrome.runtime.sendMessage({ type: 'YOGI_SIGN_OUT' }).catch(() => {});
    renderAccount({ state: 'signed_out' });
  });

  openBillingPortalBtn?.addEventListener('click', () => openBillingPortal(openBillingPortalBtn));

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

  document.getElementById('refreshStatusBtn').addEventListener('click', loadAccount);
  openPaywallBtn.addEventListener('click', () => openPaywall(1));
  upgradeProBtn.addEventListener('click', () => startCheckout('pro', upgradeProBtn));
  upgradeMaxBtn.addEventListener('click', () => startCheckout('max', upgradeMaxBtn));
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

  voiceSelect.addEventListener('change', async () => {
    await chrome.storage.sync.set({ voiceStyle: voiceSelect.value });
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

  document.getElementById('changeShortcutBtn').addEventListener('click', () => {
    chrome.tabs.create({ url: 'chrome://extensions/shortcuts' });
  });

  document.getElementById('openWelcomeBtn').addEventListener('click', () => {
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
    if (area !== 'sync') return;
    if (changes.yogiCharacter?.newValue?.color) {
      syncAccentTheme(changes.yogiCharacter.newValue.color, activeTheme);
    }
    if (changes.theme?.newValue) {
      applyTheme(changes.theme.newValue);
    }
    if (changes.confettiEnabled && changes.confettiEnabled.newValue !== undefined) {
      renderConfettiStatus(changes.confettiEnabled.newValue !== false);
    }
    if (changes.wakeWordEnabled && changes.wakeWordEnabled.newValue !== undefined) {
      renderWakeWordStatus({ enabled: Boolean(changes.wakeWordEnabled.newValue) });
    }
    if (changes.turboMode && changes.turboMode.newValue !== undefined) {
      renderTurboModeStatus(Boolean(changes.turboMode.newValue));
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
    const hash = String(location.hash || '').toLowerCase();
    const sec = String(sectionParam || '').toLowerCase();
    if (hash === '#wakewordsection' || hash === '#wakeword' || sec === 'wakewordsection' || sec === 'wakeword') {
      wakeWordFocusedFromHash = true;
      renderWakeWordStatus();
      const target = wakeWordRow || document.getElementById('wakeWordSection');
      target?.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
      if (target) {
        target.dataset.highlighted = 'true';
        clearTimeout(highlightTimer);
        highlightTimer = setTimeout(() => { delete target.dataset.highlighted; }, 3200);
      }
    } else if (location.hash === '#turbo' || sectionParam === 'turbo') {
      const target = turboRow || document.getElementById('turboModeSection');
      target?.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
      if (target) {
        target.dataset.highlighted = 'true';
        clearTimeout(highlightTimer);
        highlightTimer = setTimeout(() => { delete target.dataset.highlighted; }, 3200);
      }
      turboModeToggle?.focus?.();
    } else if (location.hash === '#character-studio') {
      document.getElementById('character-studio')?.scrollIntoView?.({ behavior: 'smooth' });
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
          'turboMode',
        ]),
        chrome.storage.local.get(['yogiLegacyProBannerDismissed']),
      ]);
      legacyBannerDismissed = Boolean(local?.yogiLegacyProBannerDismissed);
      const mode = ['auto', 'ask', 'guide'].includes(prefs?.actionMode) ? prefs.actionMode : 'auto';
      const checkedRadio = modeRadios.find((r) => r.value === mode);
      if (checkedRadio) checkedRadio.checked = true;
      voiceSelect.value = ['gentle', 'calm', 'bright', 'warm'].includes(prefs?.voiceStyle) ? prefs.voiceStyle : 'gentle';
      activeCharColor = prefs?.yogiCharacter?.color || '#885cf5';
      applyTheme(prefs?.theme || 'system');
      applyCornerLauncher(prefs?.cornerLauncherEnabled !== false);
      applySubtitles(prefs?.subtitlesEnabled !== false);
      renderConfettiStatus(prefs?.confettiEnabled !== false);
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
    await loadAccount();
    focusWakeWordSectionIfRequested();
  })();
})();
