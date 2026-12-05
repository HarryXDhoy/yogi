// HeyClicky + Grok Bot 3-Step Interactive Onboarding Controller
(() => {
  const i18n = globalThis.YogiI18n;
  let locale = 'ko';
  let currentStep = 1;
  let demoRunning = false;
  let theme = 'system';

  const panels = [...document.querySelectorAll('[data-step-panel]')];
  const stepDots = [...document.querySelectorAll('[data-go-step]')];
  const langToggle = document.getElementById('langToggle');
  const themeToggle = document.getElementById('themeToggle');
  const googleSignInBtn = document.getElementById('googleSignInBtn');
  const skipAuthBtn = document.getElementById('skipAuthBtn');
  const authActionArea = document.getElementById('authActionArea');
  const signedInBanner = document.getElementById('signedInBanner');
  const signedInText = document.getElementById('signedInText');
  const authError = document.getElementById('authError');
  const goStep2Btn = document.getElementById('goStep2Btn');
  const goStep3Btn = document.getElementById('goStep3Btn');

  // Sandbox demo elements
  const sandboxAura = document.getElementById('sandboxAura');
  const sandboxUrl = document.getElementById('sandboxUrl');
  const sandboxStatus = document.getElementById('sandboxStatus');
  const sandboxStatusText = document.getElementById('sandboxStatusText');
  const sandboxViewport = document.getElementById('sandboxViewport');
  const sandboxHome = document.getElementById('sandboxHome');
  const sandboxArticle = document.getElementById('sandboxArticle');
  const sandboxSearchInput = document.getElementById('sandboxSearchInput');
  const sandboxDropdown = document.getElementById('sandboxDropdown');
  const sandboxOptionWhale = document.getElementById('sandboxOptionWhale');
  const sandboxContactBtn = document.getElementById('sandboxContactBtn');
  const sandboxRing = document.getElementById('sandboxRing');
  const sandboxCursor = document.getElementById('sandboxCursor');
  const sandboxCursorLabel = document.getElementById('sandboxCursorLabel');
  const demoFeedback = document.getElementById('demoFeedback');

  const requestSitePermBtn = document.getElementById('requestSitePermBtn');
  const testMicBtn = document.getElementById('testMicBtn');
  const finishWelcomeBtn = document.getElementById('finishWelcomeBtn');
  const openSettingsFromWelcome = document.getElementById('openSettingsFromWelcome');

  function applyStrings() {
    document.documentElement.lang = locale;
    document.title = `${i18n.t(locale, 'brand')} · ${locale === 'en' ? 'Welcome' : '시작하기'}`;
    langToggle.textContent = locale === 'ko' ? 'English' : '한국어';
    for (const el of document.querySelectorAll('[data-i18n]')) {
      el.textContent = i18n.t(locale, el.dataset.i18n);
    }
    sandboxSearchInput.placeholder = i18n.t(locale, 'welcomeDemoSearchPh');
  }

  function applyTheme(next) {
    theme = next;
    document.documentElement.dataset.theme = next;
  }

  function showStep(step) {
    currentStep = step;
    panels.forEach((p) => {
      p.hidden = Number(p.dataset.stepPanel) !== step;
    });
    stepDots.forEach((d) => {
      d.setAttribute('aria-selected', String(Number(d.dataset.goStep) === step));
    });
  }

  function sleep(ms) {
    return new Promise((r) => setTimeout(r, ms));
  }

  function moveCursorTo(targetEl, labelText = '') {
    const vp = sandboxViewport.getBoundingClientRect();
    const r = targetEl.getBoundingClientRect();
    const cx = r.left - vp.left + r.width * 0.5;
    const cy = r.top - vp.top + r.height * 0.5;
    sandboxCursor.style.setProperty('--cx', `${Math.round(cx)}px`);
    sandboxCursor.style.setProperty('--cy', `${Math.round(cy)}px`);
    sandboxCursor.dataset.visible = 'true';
    if (labelText) {
      sandboxCursorLabel.textContent = labelText;
      sandboxCursorLabel.hidden = false;
    } else {
      sandboxCursorLabel.hidden = true;
    }
    sandboxRing.style.left = `${Math.round(r.left - vp.left - 4)}px`;
    sandboxRing.style.top = `${Math.round(r.top - vp.top - 4)}px`;
    sandboxRing.style.width = `${Math.round(r.width + 8)}px`;
    sandboxRing.style.height = `${Math.round(r.height + 8)}px`;
    sandboxRing.dataset.visible = 'true';
  }

  function resetSandbox() {
    sandboxHome.hidden = false;
    sandboxArticle.hidden = true;
    sandboxDropdown.hidden = true;
    sandboxOptionWhale.removeAttribute('data-selected');
    sandboxSearchInput.value = '';
    sandboxUrl.textContent = 'encyclopedia.example';
    sandboxRing.dataset.visible = 'false';
    sandboxCursor.dataset.visible = 'false';
    sandboxAura.dataset.active = 'false';
    sandboxStatus.dataset.state = 'idle';
    sandboxStatusText.textContent = i18n.t(locale, 'statusIdle');
  }

  async function runSearchDemo() {
    if (demoRunning) return;
    demoRunning = true;
    resetSandbox();
    demoFeedback.textContent = '';
    sandboxAura.dataset.active = 'true';
    sandboxStatus.dataset.state = 'working';
    sandboxStatusText.textContent = i18n.t(locale, 'statusActing');

    await sleep(140);
    moveCursorTo(sandboxSearchInput, locale === 'en' ? 'Click search box' : '검색칸 클릭');
    await sleep(420);

    const query = locale === 'en' ? 'Whale' : '고래';
    sandboxCursorLabel.textContent = locale === 'en' ? `Typing "${query}"` : `'${query}' 입력 중`;
    for (let i = 1; i <= query.length; i++) {
      sandboxSearchInput.value = query.slice(0, i);
      await sleep(110);
    }

    sandboxDropdown.hidden = false;
    await sleep(240);
    moveCursorTo(sandboxOptionWhale, locale === 'en' ? 'Select Whale' : "'고래' 선택");
    sandboxOptionWhale.dataset.selected = 'true';
    await sleep(460);

    sandboxHome.hidden = true;
    sandboxArticle.hidden = false;
    sandboxUrl.textContent = 'encyclopedia.example/whale';
    sandboxRing.dataset.visible = 'false';
    sandboxAura.dataset.active = 'false';
    sandboxStatus.dataset.state = 'listening';
    sandboxStatusText.textContent = i18n.t(locale, 'statusDone');
    sandboxCursorLabel.textContent = i18n.t(locale, 'statusDone');
    demoFeedback.textContent = i18n.t(locale, 'welcomeDemoDone');
    demoRunning = false;
  }

  async function runGuideDemo() {
    if (demoRunning) return;
    demoRunning = true;
    resetSandbox();
    demoFeedback.textContent = '';
    sandboxStatus.dataset.state = 'working';
    sandboxStatusText.textContent = i18n.t(locale, 'statusActing');

    await sleep(120);
    moveCursorTo(sandboxContactBtn, i18n.t(locale, 'welcomeDemoContactTip'));
    await sleep(480);
    sandboxStatus.dataset.state = 'listening';
    sandboxStatusText.textContent = i18n.t(locale, 'statusDone');
    demoFeedback.textContent = i18n.t(locale, 'welcomeDemoContactTip');
    demoRunning = false;
  }

  async function refreshAuthStatus() {
    try {
      const resp = await chrome.runtime.sendMessage({ type: 'YOGI_GET_STATUS' });
      if (resp?.ok && resp.data?.state === 'signed_in') {
        const displayName = resp.data.account?.name || resp.data.account?.email || 'Google';
        authActionArea.hidden = true;
        signedInBanner.hidden = false;
        signedInText.textContent = i18n.t(locale, 'welcomeSignedInAs', { name: displayName });
        return true;
      }
    } catch {
      // Running in standalone preview without background worker
    }
    return false;
  }

  async function checkSitePermissions() {
    try {
      const has = await chrome.permissions.contains({ origins: ['https://*/*', 'http://*/*'] });
      if (has) {
        requestSitePermBtn.textContent = i18n.t(locale, 'welcomeSitePermDone');
        requestSitePermBtn.disabled = true;
      }
    } catch {}
  }

  // Event bindings
  stepDots.forEach((btn) => btn.addEventListener('click', () => showStep(Number(btn.dataset.goStep))));

  langToggle.addEventListener('click', async () => {
    locale = await i18n.setLocale(locale === 'ko' ? 'en' : 'ko');
    applyStrings();
  });

  themeToggle.addEventListener('click', async () => {
    const next = theme === 'dark' ? 'light' : 'dark';
    applyTheme(next);
    try {
      await chrome.storage.sync.set({ theme: next });
    } catch {}
  });

  googleSignInBtn.addEventListener('click', async () => {
    authError.hidden = true;
    googleSignInBtn.disabled = true;
    try {
      const resp = await chrome.runtime.sendMessage({ type: 'YOGI_SIGN_IN' });
      if (!resp?.ok) throw new Error(resp?.error || 'Sign-in failed');
      await refreshAuthStatus();
      setTimeout(() => showStep(2), 450);
    } catch (err) {
      authError.textContent = err?.message || 'Google 로그인을 완료하지 못했어요.';
      authError.hidden = false;
    } finally {
      googleSignInBtn.disabled = false;
    }
  });

  skipAuthBtn.addEventListener('click', () => showStep(2));
  goStep2Btn.addEventListener('click', () => showStep(2));
  goStep3Btn.addEventListener('click', () => showStep(3));
  document.getElementById('runDemoSearch').addEventListener('click', runSearchDemo);
  document.getElementById('runDemoGuide').addEventListener('click', runGuideDemo);
  document.getElementById('resetSandboxBtn').addEventListener('click', resetSandbox);

  requestSitePermBtn.addEventListener('click', async () => {
    try {
      const granted = await chrome.permissions.request({
        origins: ['https://*/*', 'http://*/*'],
        permissions: ['tabs'],
      });
      if (granted) {
        requestSitePermBtn.textContent = i18n.t(locale, 'welcomeSitePermDone');
        requestSitePermBtn.disabled = true;
        await chrome.storage.sync.set({ cornerLauncherEnabled: true }).catch(() => {});
        await chrome.runtime.sendMessage({ type: 'YOGI_SYNC_CORNER_LAUNCHER' }).catch(() => {});
      }
    } catch {}
  });

  testMicBtn.addEventListener('click', async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      stream.getTracks().forEach((track) => track.stop());
      testMicBtn.textContent = i18n.t(locale, 'welcomeMicDone');
      testMicBtn.disabled = true;
    } catch {
      testMicBtn.textContent = i18n.t(locale, 'voiceMicDenied');
    }
  });

  openSettingsFromWelcome.addEventListener('click', () => {
    chrome.runtime.openOptionsPage?.();
  });

  finishWelcomeBtn.addEventListener('click', async () => {
    try {
      await chrome.storage.local.set({ onboardingComplete: true });
      const tabs = await chrome.tabs.query({ currentWindow: true });
      if (tabs.length > 1) {
        window.close();
      } else {
        await chrome.tabs.create({ url: 'https://www.google.com' });
        window.close();
      }
    } catch {
      window.close();
    }
  });

  (async function init() {
    locale = await i18n.getLocale();
    try {
      const sync = await chrome.storage.sync.get(['theme']);
      applyTheme(sync?.theme || 'system');
    } catch {}
    applyStrings();
    await refreshAuthStatus();
    await checkSitePermissions();
  })();
})();
