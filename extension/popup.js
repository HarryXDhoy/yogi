// Minimal 1-click Grok Bot Popup Controller
(() => {
  const i18n = globalThis.YogiI18n;
  let locale = 'ko';
  let activeTheme = 'system';
  let activeCharColor = '#885cf5';

  function syncAccentTheme(hexColor = activeCharColor, themePref = activeTheme) {
    if (hexColor) activeCharColor = hexColor;
    if (themePref) activeTheme = themePref;
    document.documentElement.dataset.theme = activeTheme;
    const darkMode = globalThis.YogiThemeSync?.resolveThemeIsDark?.(activeTheme);
    globalThis.YogiThemeSync?.applyAccentTheme?.(document.documentElement, activeCharColor, { darkMode });
  }

  const planChip = document.getElementById('planChip');
  const planText = document.getElementById('planText');
  const signedOutBox = document.getElementById('signedOutBox');
  const mainActions = document.getElementById('mainActions');
  const popupNotice = document.getElementById('popupNotice');
  const openCompanionBtn = document.getElementById('openCompanionBtn');
  const openVoiceBtn = document.getElementById('openVoiceBtn');
  const popupSignInBtn = document.getElementById('popupSignInBtn');

  function applyStrings() {
    document.documentElement.lang = locale;
    for (const el of document.querySelectorAll('[data-i18n]')) {
      el.textContent = i18n.t(locale, el.dataset.i18n);
    }
  }

  function showNotice(msg) {
    popupNotice.textContent = msg;
    popupNotice.hidden = false;
  }

  async function launchOnActiveTab(startVoice = false) {
    popupNotice.hidden = true;
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (chrome.sidePanel?.open && tab?.windowId) {
        await chrome.sidePanel.open({ windowId: tab.windowId });
        if (startVoice && tab?.id) {
          chrome.runtime.sendMessage({ type: 'YOGI_VOICE_START', tabId: tab.id }).catch(() => {});
        }
        window.close();
        return;
      }
      if (!tab?.id || (tab.url && !/^https?:\/\//i.test(tab.url))) {
        showNotice(i18n.t(locale, 'popupCannotRun'));
        return;
      }
      const resp = await chrome.runtime.sendMessage({
        type: 'YOGI_MOUNT_TAB',
        tabId: tab.id,
        expand: true,
        startVoice,
      });
      if (!resp?.ok) {
        showNotice(resp?.error || i18n.t(locale, 'popupCannotRun'));
        return;
      }
      window.close();
    } catch {
      showNotice(i18n.t(locale, 'popupCannotRun'));
    }
  }

  async function loadStatus() {
    try {
      const resp = await chrome.runtime.sendMessage({ type: 'YOGI_GET_STATUS' });
      if (resp?.ok && resp.data?.state === 'signed_in') {
        const d = resp.data;
        signedOutBox.hidden = true;
        mainActions.hidden = false;
        if (d.trial) {
          planChip.dataset.state = 'working';
          planText.textContent = i18n.t(locale, 'popupPlanTrial', {
            used: d.usage?.used ?? 0,
            limit: d.usage?.limit ?? 30,
          });
        } else if (d.plan === 'free') {
          planChip.dataset.state = 'idle';
          planText.textContent = i18n.t(locale, 'popupPlanFree', {
            used: d.usage?.used ?? 0,
            limit: d.usage?.limit ?? 10,
          });
        } else {
          planChip.dataset.state = 'working';
          const weekly = d.usage?.weekly || null;
          const used = weekly?.used ?? d.usage?.used ?? 0;
          const fallbackLimit = d.plan === 'max' ? 4725 : 2225;
          const limit = weekly?.limit ?? d.usage?.limit ?? fallbackLimit;
          const fmt = (n) => (i18n.formatCredits ? i18n.formatCredits(n) : i18n.formatKrw(n));
          planText.textContent = i18n.t(locale, d.plan === 'max' ? 'popupPlanMax' : 'popupPlanPro', {
            used: fmt(used),
            limit: fmt(limit),
          });
        }
        return;
      }
    } catch {}
    signedOutBox.hidden = false;
    mainActions.hidden = true;
    planChip.dataset.state = 'approval';
    planText.textContent = i18n.t(locale, 'popupSignedOut');
  }

  popupSignInBtn.addEventListener('click', async () => {
    popupSignInBtn.disabled = true;
    try {
      const resp = await chrome.runtime.sendMessage({ type: 'YOGI_SIGN_IN' });
      if (!resp?.ok) showNotice(resp?.error || 'Google 로그인 실패');
      await loadStatus();
    } finally {
      popupSignInBtn.disabled = false;
    }
  });

  openCompanionBtn.addEventListener('click', () => launchOnActiveTab(false));
  openVoiceBtn.addEventListener('click', () => launchOnActiveTab(true));
  document.getElementById('openWelcomeBtn').addEventListener('click', () => {
    chrome.tabs.create({ url: chrome.runtime.getURL('welcome.html') });
    window.close();
  });
  document.getElementById('openSettingsBtn').addEventListener('click', () => {
    chrome.runtime.openOptionsPage();
    window.close();
  });

  chrome.storage?.onChanged?.addListener?.((changes, area) => {
    if (area !== 'sync') return;
    if (changes.yogiCharacter?.newValue?.color || changes.theme?.newValue) {
      syncAccentTheme(
        changes.yogiCharacter?.newValue?.color || activeCharColor,
        changes.theme?.newValue || activeTheme,
      );
    }
  });

  (async function init() {
    locale = await i18n.getLocale();
    try {
      const sync = await chrome.storage.sync.get(['theme', 'yogiCharacter']);
      syncAccentTheme(sync?.yogiCharacter?.color || '#885cf5', sync?.theme || 'system');
    } catch {
      syncAccentTheme('#885cf5', 'system');
    }
    applyStrings();
    await loadStatus();
  })();
})();
