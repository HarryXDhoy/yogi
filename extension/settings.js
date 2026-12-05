// Non-expert 4-card Grok Bot Settings Controller
(() => {
  const i18n = globalThis.YogiI18n;
  let locale = 'ko';
  let currentStatus = null;
  let toastTimer = null;

  const savedToast = document.getElementById('savedToast');
  const signedOutCard = document.getElementById('signedOutCard');
  const signedInCard = document.getElementById('signedInCard');
  const accountName = document.getElementById('accountName');
  const accountEmail = document.getElementById('accountEmail');
  const activePlanLabel = document.getElementById('activePlanLabel');
  const allowanceNumbers = document.getElementById('allowanceNumbers');
  const allowanceFill = document.getElementById('allowanceFill');
  const allowanceReset = document.getElementById('allowanceReset');
  const plansCompare = document.getElementById('plansCompare');
  const billingError = document.getElementById('billingError');
  const voiceSelect = document.getElementById('voiceSelect');
  const cornerBtns = [...document.querySelectorAll('[data-corner-val]')];
  const themeBtns = [...document.querySelectorAll('[data-theme-val]')];
  const langBtns = [...document.querySelectorAll('[data-lang-val]')];
  const modeRadios = [...document.querySelectorAll('input[name="actionMode"]')];

  function flashSaved() {
    savedToast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { savedToast.hidden = true; }, 1600);
  }

  function applyStrings() {
    document.documentElement.lang = locale;
    document.title = i18n.t(locale, 'settingsTitle');
    for (const el of document.querySelectorAll('[data-i18n]')) {
      el.textContent = i18n.t(locale, el.dataset.i18n);
    }
    langBtns.forEach((btn) => btn.setAttribute('aria-pressed', String(btn.dataset.langVal === locale)));
    if (currentStatus) renderAccount(currentStatus);
  }

  function applyTheme(next) {
    document.documentElement.dataset.theme = next;
    themeBtns.forEach((btn) => btn.setAttribute('aria-pressed', String(btn.dataset.themeVal === next)));
  }

  function applyCornerLauncher(enabled) {
    const val = enabled ? 'on' : 'off';
    cornerBtns.forEach((btn) => btn.setAttribute('aria-pressed', String(btn.dataset.cornerVal === val)));
  }

  function renderAccount(data) {
    currentStatus = data;
    billingError.hidden = true;
    if (!data || data.state !== 'signed_in') {
      signedOutCard.hidden = false;
      signedInCard.hidden = true;
      return;
    }

    signedOutCard.hidden = true;
    signedInCard.hidden = false;
    accountName.textContent = data.account?.name || 'Google';
    accountEmail.textContent = data.account?.email || '';

    const used = data.usage?.used ?? 0;
    const limit = Math.max(1, data.usage?.limit ?? 10);
    const pct = Math.min(100, Math.round((used / limit) * 100));
    allowanceFill.style.width = `${pct}%`;

    if (data.plan === 'free') {
      activePlanLabel.textContent = i18n.t(locale, 'planFreeName');
      allowanceNumbers.textContent = locale === 'en' ? `${used} / ${limit} tasks` : `${used} / ${limit}건`;
      plansCompare.hidden = false;
    } else {
      activePlanLabel.textContent = data.billingMonths === 12
        ? i18n.t(locale, 'planProAnnualName')
        : i18n.t(locale, 'planProMonthlyName');
      allowanceNumbers.textContent = `KRW ${i18n.formatKrw(used)} / ${i18n.formatKrw(limit)}`;
      plansCompare.hidden = data.isPaid === true;
    }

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

  async function startCheckout(months, expectedPriceKrw) {
    billingError.hidden = true;
    try {
      const resp = await chrome.runtime.sendMessage({
        type: 'YOGI_START_CHECKOUT',
        tier: 'pro',
        months,
        expectedPriceKrw,
        expectedBudgetKrw: 4500,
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

  document.getElementById('refreshStatusBtn').addEventListener('click', loadAccount);
  document.getElementById('upgradeMonthlyBtn').addEventListener('click', () => startCheckout(1, 4900));
  document.getElementById('upgradeAnnualBtn').addEventListener('click', () => startCheckout(12, 53900));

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
    try {
      const prefs = await chrome.storage.sync.get(['actionMode', 'voiceStyle', 'theme', 'cornerLauncherEnabled']);
      const mode = ['auto', 'ask', 'guide'].includes(prefs?.actionMode) ? prefs.actionMode : 'auto';
      const checkedRadio = modeRadios.find((r) => r.value === mode);
      if (checkedRadio) checkedRadio.checked = true;
      voiceSelect.value = ['gentle', 'calm', 'bright', 'warm'].includes(prefs?.voiceStyle) ? prefs.voiceStyle : 'gentle';
      applyTheme(prefs?.theme || 'system');
      applyCornerLauncher(prefs?.cornerLauncherEnabled !== false);
    } catch {}
    applyStrings();
    await loadAccount();
  })();
})();
