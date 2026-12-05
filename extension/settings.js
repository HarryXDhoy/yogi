// Grok Bot Settings v2.2 Controller:
// Dual KRW/USD Free/Pro/Max billing, Superwall 4-stage paywall & retention,
// embedded Dots Character Studio + Pro/Max ChatGPT Pets loader, live subtitles toggle.
(() => {
  const i18n = globalThis.YogiI18n;
  let locale = 'ko';
  let currentStatus = null;
  let selectedCurrency = 'KRW';
  let selectedMonths = 12;
  let toastTimer = null;
  let studioCtrl = null;
  let legacyBannerDismissed = false;

  const savedToast = document.getElementById('savedToast');
  const trialBannerSlot = document.getElementById('settingsTrialBannerSlot');
  const legacyProUpgradeBanner = document.getElementById('legacyProUpgradeBanner');
  const signedOutCard = document.getElementById('signedOutCard');
  const signedInCard = document.getElementById('signedInCard');
  const accountName = document.getElementById('accountName');
  const accountEmail = document.getElementById('accountEmail');
  const manageSubBtn = document.getElementById('manageSubBtn');
  const activePlanLabel = document.getElementById('activePlanLabel');
  const allowanceNumbers = document.getElementById('allowanceNumbers');
  const allowanceFill = document.getElementById('allowanceFill');
  const allowanceReset = document.getElementById('allowanceReset');
  const plansSection = document.getElementById('plansSection');
  const priceFree = document.getElementById('priceFree');
  const pricePro = document.getElementById('pricePro');
  const priceMax = document.getElementById('priceMax');
  const openPaywallBtn = document.getElementById('openPaywallBtn');
  const upgradeProBtn = document.getElementById('upgradeProBtn');
  const upgradeMaxBtn = document.getElementById('upgradeMaxBtn');
  const billingError = document.getElementById('billingError');
  const voiceSelect = document.getElementById('voiceSelect');
  const currBtns = [...document.querySelectorAll('[data-curr-val]')];
  const intBtns = [...document.querySelectorAll('[data-int-val]')];
  const cornerBtns = [...document.querySelectorAll('[data-corner-val]')];
  const subBtns = [...document.querySelectorAll('[data-sub-val]')];
  const themeBtns = [...document.querySelectorAll('[data-theme-val]')];
  const langBtns = [...document.querySelectorAll('[data-lang-val]')];
  const modeRadios = [...document.querySelectorAll('input[name="actionMode"]')];
  const studioMount = document.getElementById('characterStudioMount');

  function flashSaved() {
    savedToast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { savedToast.hidden = true; }, 1600);
  }

  function renderPrices() {
    const isUsd = selectedCurrency === 'USD';
    const isAnnual = selectedMonths === 12;
    const discountBadge = i18n.t(locale, 'annualDiscountBadge');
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
  }

  function applyStrings() {
    document.documentElement.lang = locale;
    document.title = i18n.t(locale, 'settingsTitle');
    for (const el of document.querySelectorAll('[data-i18n]')) {
      el.textContent = i18n.t(locale, el.dataset.i18n);
    }
    langBtns.forEach((btn) => btn.setAttribute('aria-pressed', String(btn.dataset.langVal === locale)));
    renderPrices();
    if (currentStatus) renderAccount(currentStatus);
    studioCtrl?.update({ locale });
  }

  function applyTheme(next) {
    document.documentElement.dataset.theme = next;
    themeBtns.forEach((btn) => btn.setAttribute('aria-pressed', String(btn.dataset.themeVal === next)));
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
      onStartedTrial: () => {
        flashSaved();
        loadAccount();
      },
    });
  }

  function renderAccount(data) {
    currentStatus = data;
    billingError.hidden = true;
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
      return;
    }

    signedOutCard.hidden = true;
    signedInCard.hidden = false;
    accountName.textContent = data.account?.name || 'Google';
    accountEmail.textContent = data.account?.email || '';
    manageSubBtn.hidden = !data.isPaid;

    const used = data.usage?.used ?? 0;
    const limit = Math.max(1, data.usage?.limit ?? 10);
    const pct = Math.min(100, Math.round((used / limit) * 100));
    allowanceFill.style.width = `${pct}%`;

    if (data.trial) {
      activePlanLabel.textContent = locale === 'en' ? 'Yogi Pro (7-Day Trial)' : '요기 Pro (7일 무료 체험)';
      allowanceNumbers.textContent = locale === 'en' ? `${used} / ${limit} tasks` : `${used} / ${limit}건`;
      plansSection.hidden = false;
    } else if (data.plan === 'max') {
      activePlanLabel.textContent = data.billingMonths === 12
        ? i18n.t(locale, 'planMaxAnnualName')
        : i18n.t(locale, 'planMaxMonthlyName');
      allowanceNumbers.textContent = `₩${i18n.formatKrw(used)} / ₩${i18n.formatKrw(limit)}`;
      plansSection.hidden = data.isPaid === true;
    } else if (data.plan === 'pro') {
      activePlanLabel.textContent = data.billingMonths === 12
        ? i18n.t(locale, 'planProAnnualName')
        : i18n.t(locale, 'planProMonthlyName');
      allowanceNumbers.textContent = `₩${i18n.formatKrw(used)} / ₩${i18n.formatKrw(limit)}`;
      plansSection.hidden = false; // Allow Pro users to upgrade to Max!
    } else {
      activePlanLabel.textContent = i18n.t(locale, 'planFreeName');
      allowanceNumbers.textContent = locale === 'en' ? `${used} / ${limit} tasks` : `${used} / ${limit}건`;
      plansSection.hidden = false;
    }

    openPaywallBtn.hidden = data.trialEligible === false || data.isPaid === true || data.trial === true;

    allowanceReset.textContent = data.usage?.resetsAt
      ? i18n.t(locale, 'resetsAtLabel', { date: i18n.formatResetDate(data.usage.resetsAt, locale) })
      : '';
  }

  async function loadAccount() {
    billingError.hidden = true;
    try {
      const resp = await chrome.runtime.sendMessage({ type: 'YOGI_GET_STATUS' });
      renderAccount(resp?.ok ? resp.data : { state: 'signed_out' });
    } catch {
      renderAccount({ state: 'signed_out' });
    }
  }

  async function startCheckout(tier) {
    billingError.hidden = true;
    try {
      const resp = await chrome.runtime.sendMessage({
        type: 'YOGI_START_CHECKOUT',
        tier,
        months: selectedMonths,
        currency: selectedCurrency,
      });
      if (!resp?.ok || !resp.data?.url) {
        throw new Error(resp?.error || '결제 페이지를 열지 못했어요.');
      }
      chrome.tabs.create({ url: resp.data.url });
    } catch (err) {
      billingError.textContent = err?.message || '결제 페이지를 열지 못했어요.';
      billingError.hidden = false;
    }
  }

  document.getElementById('settingsSignInBtn').addEventListener('click', async (e) => {
    e.currentTarget.disabled = true;
    try {
      const resp = await chrome.runtime.sendMessage({ type: 'YOGI_SIGN_IN' });
      if (!resp?.ok) throw new Error(resp?.error || '로그인 실패');
      await loadAccount();
    } catch (err) {
      billingError.textContent = err?.message || '로그인을 완료하지 못했어요.';
      billingError.hidden = false;
    } finally {
      e.currentTarget.disabled = false;
    }
  });

  document.getElementById('signOutBtn').addEventListener('click', async () => {
    await chrome.runtime.sendMessage({ type: 'YOGI_SIGN_OUT' }).catch(() => {});
    renderAccount({ state: 'signed_out' });
  });

  manageSubBtn.addEventListener('click', () => {
    globalThis.YogiPaywall?.openRetentionModal({
      locale,
      status: currentStatus,
      i18n,
    });
  });

  document.getElementById('refreshStatusBtn').addEventListener('click', loadAccount);
  openPaywallBtn.addEventListener('click', () => openPaywall(1));
  upgradeProBtn.addEventListener('click', () => startCheckout('pro'));
  upgradeMaxBtn.addEventListener('click', () => startCheckout('max'));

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

  (async function init() {
    locale = await i18n.getLocale();
    selectedCurrency = locale === 'en' ? 'USD' : 'KRW';
    try {
      const [prefs, local] = await Promise.all([
        chrome.storage.sync.get(['actionMode', 'voiceStyle', 'theme', 'cornerLauncherEnabled', 'subtitlesEnabled']),
        chrome.storage.local.get(['yogiLegacyProBannerDismissed']),
      ]);
      legacyBannerDismissed = Boolean(local?.yogiLegacyProBannerDismissed);
      const mode = ['auto', 'ask', 'guide'].includes(prefs?.actionMode) ? prefs.actionMode : 'auto';
      const checkedRadio = modeRadios.find((r) => r.value === mode);
      if (checkedRadio) checkedRadio.checked = true;
      voiceSelect.value = ['gentle', 'calm', 'bright', 'warm'].includes(prefs?.voiceStyle) ? prefs.voiceStyle : 'gentle';
      applyTheme(prefs?.theme || 'system');
      applyCornerLauncher(prefs?.cornerLauncherEnabled !== false);
      applySubtitles(prefs?.subtitlesEnabled !== false);
    } catch {}

    if (globalThis.YogiCharacterStudio && studioMount) {
      studioCtrl = globalThis.YogiCharacterStudio.mountCharacterStudio(studioMount, {
        locale,
        isProOrMax: false,
        i18n,
        onSaved: flashSaved,
        onRequestUpgrade: () => openPaywall(1),
      });
    }

    applyStrings();
    await loadAccount();

    if (location.hash === '#character-studio') {
      document.getElementById('character-studio')?.scrollIntoView({ behavior: 'smooth' });
    }
  })();
})();
