// Yogi v2.2 4-Beat Interactive Onboarding Controller (Living Pets + 60fps Curved Playground + Trial Flow)
(() => {
  const i18n = globalThis.YogiI18n;
  const PetRenderer = globalThis.YogiPetRenderer;
  const Markdown = globalThis.YogiMarkdown;

  const FALLBACK_COPY = {
    welcomeBeat1Title: ['나만의 살아 움직이는\n요기를 만나보세요.', 'Meet your living\nYogi companion.'],
    welcomeBeat1Sub: [
      '모양과 색을 고르면 지금 바로 시선과 움직임이 따라와요. 주로 쓰실 목표도 함께 골라 주세요.',
      'Pick a shape and color—watch Yogi’s eyes follow you right away. Choose your main goal too.',
    ],
    welcomeBeat2Title: ['Google로 3초 만에 연결하고,\n안전하게 시작하세요.', 'Connect with Google in 3 seconds\nand stay in full control.'],
    welcomeBeat2Sub: [
      '결제·전송·삭제·비밀번호는 절대 혼자 누르지 않아요. 항상 먼저 물어보고, Esc나 마우스로 바로 멈출 수 있어요.',
      'Yogi never clicks payments, sends, deletions, or passwords alone. Press Esc or move your mouse anytime to pause.',
    ],
    welcomeBeat3Title: ['방금 꾸민 내 요기가\n화면 위에서 바로 움직여요.', 'Watch your customized Yogi\nglide across the page at 60fps.'],
    welcomeBeat3Sub: [
      '아래 예시를 눌러 60fps 곡선 이동, 타이핑, 마크다운 요약, 코랄 손그림 안내를 체험해 보세요.',
      'Tap a sample task below to watch curved flight, character typing, Markdown summaries, and coral guides.',
    ],
    welcomeBeat4Title: ['준비 완료! 언제든 단축키로 불러보세요.', 'All set! Summon Yogi anytime with shortcuts.'],
    welcomeBeat4Sub: [
      '사이드 패널을 열거나 라이브 음성을 켜고, 지금 바로 첫 작업을 시작해 보세요.',
      'Open the Side Panel or toggle live voice on any tab, and launch your first task right now.',
    ],
    welcomeNextPlayground: ['다음: 60fps 놀이터 체험', 'Next: 60fps Live Playground'],
    welcomeVoiceShortcutLabel: ['어느 탭에서나 실시간 음성 켜기/끄기', 'Toggle live voice on any tab'],
    welcomeTrialCta: ['7일 무료 Pro 체험 시작', 'Start 7-day free Pro trial'],
    welcomeStartFreeCta: ['무료로 바로 시작하기', 'Start free right away'],
    signingInLabel: ['Google 로그인 중...', 'Signing in with Google...'],
    signInCancelledErr: ['로그인이 취소되었어요. 다시 눌러 진행할 수 있어요.', 'Sign-in cancelled. Click again whenever ready.'],
    alreadySubscribedNotice: ['이미 해당 이용권 이상을 사용 중이에요!', 'You already have this plan or higher!'],
    shapeOrb: ['오브', 'Orb'],
    shapeClover: ['클로버', 'Clover'],
    shapeBean: ['빈', 'Bean'],
    shapeDome: ['돔', 'Dome'],
    annualDiscountBadge: ['2개월 무료 · 17% 할인', '2 months free · 17% off'],
  };

  function tr(key, vars = null) {
    const raw = i18n?.t?.(locale, key, vars);
    if (raw && raw !== key) return raw;
    const pair = FALLBACK_COPY[key];
    if (pair) return locale === 'en' ? pair[1] : pair[0];
    return raw || key;
  }

  let locale = 'ko';
  let currentStep = 1;
  let demoRunning = false;
  let theme = 'system';
  let isProOrMax = false;
  let isSignedIn = false;
  let pendingInviteCode = '';
  let character = {
    ...(PetRenderer?.DEFAULT_CHARACTER || {}),
    shape: 'cursor',
    color: '#885cf5',
    eyes: 'classic',
    accessory: 'none',
    name: '',
  };
  let goalTag = 'automation';

  let stageAvatarCtrl = null;
  let cursorAvatarCtrl = null;
  let doneAvatarCtrl = null;
  let cursorPos = { x: 220, y: 170 };
  let cursorAnimRaf = null;
  let saveTimer = null;

  const panels = [...document.querySelectorAll('[data-step-panel]')];
  const stepDots = [...document.querySelectorAll('[data-go-step]')];
  const langToggle = document.getElementById('langToggle');
  const themeToggle = document.getElementById('themeToggle');

  // Beat 1
  const welcomePetStage = document.getElementById('welcomePetStage');
  const welcomePetNameInput = document.getElementById('welcomePetNameInput');
  const shapeBtns = [...document.querySelectorAll('[data-welcome-shape]')];
  const colorBtns = [...document.querySelectorAll('[data-welcome-color]')];
  const welcomeGoalBtns = [...document.querySelectorAll('[data-welcome-goal]')];
  const welcomeGreetingBubble = document.getElementById('welcomeGreetingBubble');
  const welcomeGoalBubble = document.getElementById('welcomeGoalBubble');
  const goBeat2Btn = document.getElementById('goBeat2Btn');
  // Beat 2 button copy set dynamically per locale

  // Beat 2
  const googleSignInBtn = document.getElementById('googleSignInBtn');
  const skipAuthBtn = document.getElementById('skipAuthBtn');
  const authActionArea = document.getElementById('authActionArea');
  const signedInBanner = document.getElementById('signedInBanner');
  const signedInText = document.getElementById('signedInText');
  const authError = document.getElementById('authError');
  const goStep2Btn = document.getElementById('goStep2Btn');
  const goBeat3Btn = document.getElementById('goBeat3Btn');
  const backToBeat1Btn = document.getElementById('backToBeat1Btn');
  const requestSitePermBtn = document.getElementById('requestSitePermBtn');
  const testMicBtn = document.getElementById('testMicBtn');
  const welcomeRefToggleBtn = document.getElementById('welcomeRefToggleBtn');
  const welcomeRefForm = document.getElementById('welcomeRefForm');
  const welcomeRefInput = document.getElementById('welcomeRefInput');
  const welcomeRefApplyBtn = document.getElementById('welcomeRefApplyBtn');
  const welcomeRefFeedback = document.getElementById('welcomeRefFeedback');

  // Beat 3
  const sandboxAura = document.getElementById('sandboxAura');
  const sandboxUrl = document.getElementById('sandboxUrl');
  const sandboxStatus = document.getElementById('sandboxStatus');
  const sandboxStatusText = document.getElementById('sandboxStatusText');
  const sandboxViewport = document.getElementById('sandboxViewport');
  const sandboxHome = document.getElementById('sandboxHome');
  const sandboxArticle = document.getElementById('sandboxArticle');
  const sandboxMarkdownCard = document.getElementById('sandboxMarkdownCard');
  const sandboxSearchInput = document.getElementById('sandboxSearchInput');
  const sandboxDropdown = document.getElementById('sandboxDropdown');
  const sandboxOptionWhale = document.getElementById('sandboxOptionWhale');
  const sandboxContactBtn = document.getElementById('sandboxContactBtn');
  const sandboxFreehandCircle = document.getElementById('sandboxFreehandCircle');
  const sandboxSubtitlePill = document.getElementById('sandboxSubtitlePill');
  const sandboxSubtitleText = document.getElementById('sandboxSubtitleText');
  const sandboxRing = document.getElementById('sandboxRing');
  const sandboxCursor = document.getElementById('sandboxCursor');
  const sandboxCursorAvatar = document.getElementById('sandboxCursorAvatar');
  const sandboxCursorRipple = document.getElementById('sandboxCursorRipple');
  const sandboxCursorLabel = document.getElementById('sandboxCursorLabel');
  const demoFeedback = document.getElementById('demoFeedback');
  const backToBeat2Btn = document.getElementById('backToBeat2Btn');
  const goStep3Btn = document.getElementById('goStep3Btn');

  // Beat 4
  const welcomeDonePetStage = document.getElementById('welcomeDonePetStage');
  const welcomeTrialOrigPrice = document.getElementById('welcomeTrialOrigPrice');
  const welcomeTrialAnnualPrice = document.getElementById('welcomeTrialAnnualPrice');
  const startTrialBtn = document.getElementById('startTrialBtn');
  const trialStatusBanner = document.getElementById('trialStatusBanner');
  const backToBeat3Btn = document.getElementById('backToBeat3Btn');
  const openSettingsFromWelcome = document.getElementById('openSettingsFromWelcome');
  const finishWelcomeBtn = document.getElementById('finishWelcomeBtn');

  const GOAL_BUBBLES = {
    ko: {
      automation: '반복 웹 업무를 차분하게 대신 처리해 줘!',
      research: '긴 문서와 비교표를 마크다운 표로 정리해 줘!',
      study: '지오지브라 캔버스에 그래프와 핵심 포인트를 그려줘!',
      guide: '복잡한 사이트에서 누를 버튼만 동그라미로 알려줘!',
    },
    en: {
      automation: 'Handle repetitive web steps cleanly for me!',
      research: 'Summarize long pages into clean Markdown tables!',
      study: 'Sketch math curves and key points right on canvas!',
      guide: 'Circle the exact button I need on tricky sites!',
    },
  };

  function updateGreetingBubbles() {
    const petName = (character.name || '').trim() || tr('brand');
    welcomeGreetingBubble.textContent = locale === 'en'
      ? `Hi! I’m ${petName}. Move your mouse—my eyes follow you live.`
      : `안녕! 난 ${petName}예요. 마우스를 움직여 보세요, 눈이 따라가고 있어요.`;
    const map = GOAL_BUBBLES[locale === 'en' ? 'en' : 'ko'];
    welcomeGoalBubble.textContent = map[goalTag] || map.automation;
  }

  function mountAllPets() {
    if (!PetRenderer?.mountAvatar) return;

    stageAvatarCtrl?.destroy();
    stageAvatarCtrl = PetRenderer.mountAvatar(welcomePetStage, {
      character,
      size: 88,
      state: 'idle',
      isProOrMax,
      interactive: true,
    });

    cursorAvatarCtrl?.destroy();
    cursorAvatarCtrl = PetRenderer.mountAvatar(sandboxCursorAvatar, {
      character,
      size: 32,
      state: 'running',
      isProOrMax,
      interactive: false,
    });

    doneAvatarCtrl?.destroy();
    doneAvatarCtrl = PetRenderer.mountAvatar(welcomeDonePetStage, {
      character,
      size: 62,
      state: 'done',
      isProOrMax,
      interactive: true,
    });
  }

  function persistCharacter({ immediate = false } = {}) {
    const normalized = PetRenderer?.normalizeCharacter
      ? PetRenderer.normalizeCharacter(character, { isProOrMax })
      : { ...character };
    character = normalized;

    const runSave = () => {
      try {
        chrome.storage?.sync?.set({ yogiCharacter: normalized }).catch(() => {});
        if (normalized.name) {
          chrome.runtime?.sendMessage({
            type: 'YOGI_PROFILE_UPDATE',
            characterName: normalized.name,
          }).catch(() => {});
        }
      } catch {}
    };

    if (immediate) {
      clearTimeout(saveTimer);
      runSave();
    } else {
      clearTimeout(saveTimer);
      saveTimer = setTimeout(runSave, 180);
    }
  }

  function syncCustomizerUi() {
    welcomePetNameInput.value = character.name || '';
    shapeBtns.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.welcomeShape === character.shape)));
    colorBtns.forEach((b) => {
      const hex = (b.dataset.welcomeColor || '').toLowerCase();
      b.setAttribute('aria-pressed', String(hex === (character.color || '').toLowerCase()));
    });
    welcomeGoalBtns.forEach((b) => {
      b.dataset.selected = String(b.dataset.welcomeGoal === goalTag);
    });
    updateGreetingBubbles();
  }

  function applyStrings() {
    document.documentElement.lang = locale;
    document.title = `${tr('brand')} · ${locale === 'en' ? 'Welcome' : '시작하기'}`;
    langToggle.textContent = locale === 'ko' ? 'English' : '한국어';

    for (const el of document.querySelectorAll('[data-i18n]')) {
      el.textContent = tr(el.dataset.i18n);
    }
    goBeat2Btn.textContent = locale === 'en' ? 'Next: 3s Sign-In & Site Access' : '다음: 로그인 & 사이트 연결';
    sandboxSearchInput.placeholder = tr('welcomeDemoSearchPh');
    welcomePetNameInput.placeholder = tr('studioNamePh');
    if (welcomeRefInput) {
      welcomeRefInput.placeholder = tr('inviteCodePlaceholder');
    }
    if (locale === 'en') {
      welcomeTrialOrigPrice.textContent = '$95.88';
      welcomeTrialAnnualPrice.textContent = '$79.90/yr';
    } else {
      welcomeTrialOrigPrice.textContent = '₩118,800';
      welcomeTrialAnnualPrice.textContent = '₩99,000/년';
    }
    updateGreetingBubbles();
    renderDemoArticleMarkdown();
  }

  function syncAccentTheme(hexColor = character.color, themePref = theme) {
    const darkMode = globalThis.YogiThemeSync?.resolveThemeIsDark?.(themePref);
    globalThis.YogiThemeSync?.applyAccentTheme?.(document.documentElement, hexColor || '#885cf5', { darkMode });
  }

  function applyTheme(next) {
    theme = next || 'system';
    document.documentElement.dataset.theme = theme;
    syncAccentTheme(character.color, theme);
  }

  function showStep(step) {
    currentStep = Math.max(1, Math.min(4, Number(step) || 1));
    panels.forEach((p) => {
      p.hidden = Number(p.dataset.stepPanel) !== currentStep;
    });
    stepDots.forEach((d) => {
      d.setAttribute('aria-selected', String(Number(d.dataset.goStep) === currentStep));
    });
    if (currentStep === 3 || currentStep === 4) {
      mountAllPets();
    }
  }

  function sleep(ms) {
    return new Promise((r) => setTimeout(r, ms));
  }

  // 60fps requestAnimationFrame Cubic-Bezier + critically-damped spring trajectory
  function animateSandboxCursorTo(targetEl, labelText = '', durationMs = 360) {
    if (cursorAnimRaf) cancelAnimationFrame(cursorAnimRaf);
    const vp = sandboxViewport.getBoundingClientRect();
    const r = targetEl.getBoundingClientRect();
    const endX = Math.round(r.left - vp.left + r.width * 0.5 - 16);
    const endY = Math.round(r.top - vp.top + r.height * 0.5 - 16);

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

    const reduceMotion = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reduceMotion) {
      cursorPos = { x: endX, y: endY };
      sandboxCursor.style.transform = `translate3d(${endX}px, ${endY}px, 0)`;
      sandboxCursorAvatar.style.transform = 'rotate(0deg) scale(1)';
      return Promise.resolve();
    }

    const startX = cursorPos.x;
    const startY = cursorPos.y;
    const dx = endX - startX;
    const dy = endY - startY;
    const dist = Math.hypot(dx, dy);
    const arcLift = Math.max(18, Math.min(64, dist * 0.16));
    const ctrlX = (startX + endX) * 0.5 + (dy >= 0 ? -arcLift * 0.35 : arcLift * 0.35);
    const ctrlY = Math.min(startY, endY) - arcLift;
    const dur = Math.max(220, Math.min(420, durationMs || dist * 1.4));

    return new Promise((resolve) => {
      const startTs = performance.now();
      let prevX = startX;
      let prevY = startY;

      function tick(now) {
        const rawT = Math.min(1, (now - startTs) / dur);
        // Smooth cubic ease-out with gentle spring settle
        const t = 1 - Math.pow(1 - rawT, 3);
        const inv = 1 - t;
        const x = inv * inv * startX + 2 * inv * t * ctrlX + t * t * endX;
        const y = inv * inv * startY + 2 * inv * t * ctrlY + t * t * endY;

        const vx = x - prevX;
        const vy = y - prevY;
        prevX = x;
        prevY = y;

        const lean = Math.max(-12, Math.min(12, vx * 0.7));
        const norm = Math.hypot(endX - x, endY - y) || 1;
        cursorAvatarCtrl?.setGaze?.((endX - x) / norm, (endY - y) / norm);

        sandboxCursor.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`;
        sandboxCursorAvatar.style.transform = `rotate(${lean.toFixed(1)}deg)`;
        cursorPos = { x, y };

        if (rawT < 1) {
          cursorAnimRaf = requestAnimationFrame(tick);
        } else {
          sandboxCursorAvatar.style.transform = 'rotate(0deg)';
          cursorAvatarCtrl?.setGaze?.(0, 0);
          resolve();
        }
      }
      cursorAnimRaf = requestAnimationFrame(tick);
    });
  }

  async function pulseSandboxClick() {
    sandboxCursorRipple.dataset.pulse = 'false';
    void sandboxCursorRipple.offsetWidth;
    sandboxCursorRipple.dataset.pulse = 'true';
    sandboxCursorAvatar.style.transform = 'scale(0.84, 1.08)';
    await sleep(95);
    sandboxCursorAvatar.style.transform = 'scale(1.06, 0.96)';
    await sleep(90);
    sandboxCursorAvatar.style.transform = 'scale(1)';
  }

  function renderDemoArticleMarkdown() {
    if (!sandboxMarkdownCard) return;
    sandboxMarkdownCard.innerHTML = '';
    const mdKo = [
      '**고래 (Whale)**는 고래하목에 속하는 해양 포유류로, 깊은 바다를 누비며 소리로 소통해요.',
      '',
      '| 구분 | 특징 |',
      '| --- | --- |',
      '| 분류 | 해양 포유류 (수염고래·이빨고래) |',
      '| 소통 | 저주파 음파·노래로 수백 km 교신 |',
    ].join('\n');
    const mdEn = [
      '**Whales** are marine mammals in the order Cetacea known for communicating across deep oceans.',
      '',
      '| Trait | Summary |',
      '| --- | --- |',
      '| Group | Baleen & toothed whales |',
      '| Song | Low-frequency acoustic communication |',
    ].join('\n');
    const md = locale === 'en' ? mdEn : mdKo;
    if (Markdown?.render) {
      sandboxMarkdownCard.appendChild(Markdown.render(md, {
        copyLabel: tr('copyBtn'),
        copiedLabel: tr('copiedBtn'),
      }));
    } else {
      sandboxMarkdownCard.textContent = tr('welcomeDemoArticleBody');
    }
  }

  function resetSandbox() {
    if (cursorAnimRaf) cancelAnimationFrame(cursorAnimRaf);
    sandboxHome.hidden = false;
    sandboxArticle.hidden = true;
    sandboxDropdown.hidden = true;
    sandboxOptionWhale.removeAttribute('data-selected');
    sandboxSearchInput.value = '';
    sandboxUrl.textContent = 'encyclopedia.example';
    sandboxRing.dataset.visible = 'false';
    sandboxCursor.dataset.visible = 'false';
    sandboxAura.dataset.active = 'false';
    sandboxFreehandCircle.hidden = true;
    sandboxSubtitlePill.dataset.visible = 'false';
    sandboxStatus.dataset.state = 'idle';
    sandboxStatusText.textContent = tr('statusIdle');
    cursorPos = { x: 180, y: 180 };
    sandboxCursor.style.transform = 'translate3d(180px, 180px, 0)';
  }

  async function runSearchDemo() {
    if (demoRunning) return;
    demoRunning = true;
    resetSandbox();
    demoFeedback.textContent = '';
    sandboxAura.dataset.active = 'true';
    sandboxStatus.dataset.state = 'working';
    sandboxStatusText.textContent = tr('statusActing');
    cursorAvatarCtrl?.setState?.('running');

    await sleep(100);
    await animateSandboxCursorTo(sandboxSearchInput, locale === 'en' ? 'Click search box' : '검색칸 클릭', 340);
    await pulseSandboxClick();

    const query = locale === 'en' ? 'Whale' : '고래';
    sandboxCursorLabel.textContent = locale === 'en' ? `Typing "${query}"` : `'${query}' 입력 중`;
    for (let i = 1; i <= query.length; i++) {
      sandboxSearchInput.value = query.slice(0, i);
      await sleep(95);
    }

    sandboxDropdown.hidden = false;
    await sleep(180);
    await animateSandboxCursorTo(sandboxOptionWhale, locale === 'en' ? 'Select Whale' : "'고래' 선택", 320);
    sandboxOptionWhale.dataset.selected = 'true';
    await pulseSandboxClick();
    await sleep(140);

    sandboxHome.hidden = true;
    sandboxArticle.hidden = false;
    renderDemoArticleMarkdown();
    sandboxUrl.textContent = 'encyclopedia.example/whale';
    sandboxRing.dataset.visible = 'false';
    sandboxAura.dataset.active = 'false';
    sandboxStatus.dataset.state = 'listening';
    sandboxStatusText.textContent = tr('statusDone');
    sandboxCursorLabel.textContent = tr('statusDone');
    cursorAvatarCtrl?.setState?.('done');
    sandboxSubtitleText.textContent = locale === 'en'
      ? 'Summarized the Whale page into a clean Markdown table!'
      : '고래 문서를 깔끔한 마크다운 표로 요약했어요!';
    sandboxSubtitlePill.dataset.visible = 'true';
    demoFeedback.textContent = tr('welcomeDemoDone');
    demoRunning = false;
  }

  async function runGuideDemo() {
    if (demoRunning) return;
    demoRunning = true;
    resetSandbox();
    demoFeedback.textContent = '';
    sandboxStatus.dataset.state = 'working';
    sandboxStatusText.textContent = tr('statusActing');
    cursorAvatarCtrl?.setState?.('running');

    await sleep(100);
    await animateSandboxCursorTo(sandboxContactBtn, tr('welcomeDemoContactTip'), 340);

    // Draw organic coral freehand SVG circle around Contact button
    const vp = sandboxViewport.getBoundingClientRect();
    const r = sandboxContactBtn.getBoundingClientRect();
    const cx = r.left - vp.left + r.width * 0.5;
    const cy = r.top - vp.top + r.height * 0.5;
    const rx = r.width * 0.68;
    const ry = r.height * 0.84;
    const d = [
      `M ${(cx - rx).toFixed(1)} ${(cy - 2).toFixed(1)}`,
      `C ${(cx - rx).toFixed(1)} ${(cy - ry * 1.15).toFixed(1)}, ${(cx + rx * 0.95).toFixed(1)} ${(cy - ry * 1.1).toFixed(1)}, ${(cx + rx).toFixed(1)} ${(cy + 1).toFixed(1)}`,
      `C ${(cx + rx * 1.04).toFixed(1)} ${(cy + ry * 1.12).toFixed(1)}, ${(cx - rx * 0.96).toFixed(1)} ${(cy + ry * 1.05).toFixed(1)}, ${(cx - rx + 4).toFixed(1)} ${(cy - 5).toFixed(1)}`,
    ].join(' ');
    sandboxFreehandCircle.setAttribute('d', d);
    sandboxFreehandCircle.style.setProperty('--sketch-len', '360');
    sandboxFreehandCircle.hidden = false;

    sandboxSubtitleText.textContent = tr('welcomeDemoContactTip');
    sandboxSubtitlePill.dataset.visible = 'true';
    sandboxStatus.dataset.state = 'listening';
    sandboxStatusText.textContent = tr('statusDone');
    cursorAvatarCtrl?.setState?.('done');
    demoFeedback.textContent = tr('welcomeDemoContactTip');
    demoRunning = false;
  }

  async function refreshAuthStatus() {
    try {
      const resp = await chrome.runtime.sendMessage({ type: 'YOGI_GET_STATUS' });
      if (resp?.ok && resp.data) {
        isProOrMax = Boolean(resp.data.isPaid || resp.data.trial);
        if (resp.data.state === 'signed_in') {
          isSignedIn = true;
          const displayName = resp.data.account?.name || resp.data.account?.email || 'Google';
          authActionArea.hidden = true;
          signedInBanner.hidden = false;
          signedInText.textContent = tr('welcomeSignedInAs', { name: displayName });
          return true;
        }
      }
    } catch {
      // Running in standalone preview without background worker
    }
    isSignedIn = false;
    return false;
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

  async function checkSitePermissions() {
    try {
      const has = await chrome.permissions.contains({ origins: ['https://*/*', 'http://*/*'] });
      if (has) {
        requestSitePermBtn.textContent = tr('welcomeSitePermDone');
        requestSitePermBtn.disabled = true;
      }
    } catch {}
  }

  // Event bindings: Top Navigation & Controls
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

  // Beat 1 Customizer Events
  welcomePetNameInput.addEventListener('input', () => {
    character.name = welcomePetNameInput.value.trim().slice(0, 20);
    updateGreetingBubbles();
    persistCharacter({ immediate: false });
  });
  welcomePetNameInput.addEventListener('change', () => {
    character.name = welcomePetNameInput.value.trim().slice(0, 20);
    updateGreetingBubbles();
    persistCharacter({ immediate: true });
  });

  shapeBtns.forEach((btn) => btn.addEventListener('click', () => {
    character.shape = btn.dataset.welcomeShape;
    syncCustomizerUi();
    mountAllPets();
    persistCharacter({ immediate: true });
  }));

  colorBtns.forEach((btn) => btn.addEventListener('click', () => {
    character.color = btn.dataset.welcomeColor;
    syncAccentTheme(character.color, theme);
    syncCustomizerUi();
    mountAllPets();
    persistCharacter({ immediate: true });
  }));

  welcomeGoalBtns.forEach((btn) => btn.addEventListener('click', () => {
    goalTag = btn.dataset.welcomeGoal;
    syncCustomizerUi();
    chrome.storage?.sync?.set({ yogiGoalTag: goalTag }).catch(() => {});
    chrome.runtime?.sendMessage({ type: 'YOGI_PROFILE_UPDATE', goalTag }).catch(() => {});
  }));

  goBeat2Btn.addEventListener('click', () => showStep(2));

  // Beat 2 Auth & Permissions Events
  googleSignInBtn.addEventListener('click', async () => {
    authError.hidden = true;
    googleSignInBtn.disabled = true;
    try {
      const resp = await chrome.runtime.sendMessage({ type: 'YOGI_SIGN_IN' });
      if (!resp?.ok) throw new Error(resp?.error || 'Sign-in failed');
      await refreshAuthStatus();
      if (pendingInviteCode) {
        await chrome.runtime.sendMessage({ type: 'YOGI_CLAIM_REFERRAL', code: pendingInviteCode }).catch(() => {});
        pendingInviteCode = '';
      }
      setTimeout(() => showStep(3), 420);
    } catch (err) {
      authError.textContent = err?.message || (locale === 'en' ? 'Could not complete Google sign-in.' : 'Google 로그인을 완료하지 못했어요.');
      authError.hidden = false;
    } finally {
      googleSignInBtn.disabled = false;
    }
  });

  skipAuthBtn.addEventListener('click', () => showStep(3));
  goStep2Btn.addEventListener('click', () => showStep(3));
  goBeat3Btn.addEventListener('click', () => showStep(3));
  backToBeat1Btn.addEventListener('click', () => showStep(1));

  welcomeRefToggleBtn?.addEventListener('click', () => {
    if (!welcomeRefForm) return;
    const nextOpen = welcomeRefForm.hidden;
    welcomeRefForm.hidden = !nextOpen;
    welcomeRefToggleBtn.setAttribute('aria-expanded', String(nextOpen));
    if (nextOpen) welcomeRefInput?.focus?.();
  });

  welcomeRefForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!welcomeRefInput) return;
    const code = extractReferralCode(welcomeRefInput.value);
    if (!code) {
      if (welcomeRefFeedback) {
        welcomeRefFeedback.dataset.error = 'true';
        welcomeRefFeedback.textContent = tr('inviteClaimErr');
        welcomeRefFeedback.hidden = false;
      }
      return;
    }
    if (welcomeRefApplyBtn) welcomeRefApplyBtn.disabled = true;
    if (welcomeRefFeedback) welcomeRefFeedback.hidden = true;
    try {
      if (isSignedIn) {
        const resp = await chrome.runtime.sendMessage({ type: 'YOGI_CLAIM_REFERRAL', code });
        if (!resp?.ok) {
          throw new Error(resp?.error || tr('inviteClaimErr'));
        }
        welcomeRefInput.value = '';
        pendingInviteCode = '';
        if (welcomeRefFeedback) {
          delete welcomeRefFeedback.dataset.error;
          welcomeRefFeedback.textContent = tr('inviteClaimSuccess');
          welcomeRefFeedback.hidden = false;
        }
      } else {
        const resp = await chrome.runtime.sendMessage({ type: 'YOGI_SAVE_PENDING_REF_CODE', code }).catch(() => ({ ok: true }));
        if (resp && resp.ok === false) {
          throw new Error(resp.error || tr('inviteClaimErr'));
        }
        pendingInviteCode = code;
        welcomeRefInput.value = '';
        if (welcomeRefFeedback) {
          delete welcomeRefFeedback.dataset.error;
          welcomeRefFeedback.textContent = tr('inviteClaimSavedPending');
          welcomeRefFeedback.hidden = false;
        }
      }
    } catch (err) {
      if (welcomeRefFeedback) {
        welcomeRefFeedback.dataset.error = 'true';
        welcomeRefFeedback.textContent = err?.message || tr('inviteClaimErr');
        welcomeRefFeedback.hidden = false;
      }
    } finally {
      if (welcomeRefApplyBtn) welcomeRefApplyBtn.disabled = false;
    }
  });

  requestSitePermBtn.addEventListener('click', async () => {
    try {
      const granted = await chrome.permissions.request({
        origins: ['https://*/*', 'http://*/*'],
        permissions: ['tabs'],
      });
      if (granted) {
        requestSitePermBtn.textContent = tr('welcomeSitePermDone');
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
      testMicBtn.textContent = tr('welcomeMicDone');
      testMicBtn.disabled = true;
    } catch {
      testMicBtn.textContent = tr('voiceMicDenied');
    }
  });

  // Beat 3 Playground Events
  document.getElementById('runDemoSearch').addEventListener('click', runSearchDemo);
  document.getElementById('runDemoGuide').addEventListener('click', runGuideDemo);
  document.getElementById('resetSandboxBtn').addEventListener('click', resetSandbox);
  backToBeat2Btn.addEventListener('click', () => showStep(2));
  goStep3Btn.addEventListener('click', () => showStep(4));

  // Beat 4 Trial & Finish Events
  backToBeat3Btn.addEventListener('click', () => showStep(3));

  startTrialBtn.addEventListener('click', async () => {
    trialStatusBanner.hidden = true;
    trialStatusBanner.dataset.error = 'false';
    const origBtnText = startTrialBtn.textContent;
    startTrialBtn.disabled = true;
    try {
      let statusResp = await chrome.runtime.sendMessage({ type: 'YOGI_GET_STATUS' }).catch(() => null);
      if (!statusResp?.ok || statusResp.data?.state !== 'signed_in') {
        startTrialBtn.textContent = tr('signingInLabel');
        const signResp = await chrome.runtime.sendMessage({ type: 'YOGI_SIGN_IN' });
        if (!signResp?.ok) {
          throw new Error(signResp?.error || tr('signInCancelledErr'));
        }
        await refreshAuthStatus();
        statusResp = await chrome.runtime.sendMessage({ type: 'YOGI_GET_STATUS' }).catch(() => null);
      }

      if (statusResp?.data?.isPaid && !statusResp?.data?.trial) {
        trialStatusBanner.textContent = tr('alreadySubscribedNotice');
        trialStatusBanner.hidden = false;
        startTrialBtn.textContent = origBtnText;
        startTrialBtn.disabled = false;
        return;
      }

      startTrialBtn.textContent = origBtnText;
      const trialResp = await chrome.runtime.sendMessage({
        type: 'YOGI_START_TRIAL',
        tier: 'pro',
        days: 7,
        tasks: 30,
      });
      if (!trialResp?.ok) {
        throw new Error(trialResp?.error || (locale === 'en' ? 'Could not start Pro trial.' : '체험을 시작하지 못했어요.'));
      }
      trialStatusBanner.textContent = tr('trialStartedToast');
      trialStatusBanner.hidden = false;
      startTrialBtn.textContent = tr('trialStartedToast');
      doneAvatarCtrl?.setState?.('done');
    } catch (err) {
      trialStatusBanner.textContent = err?.message || (locale === 'en' ? 'Could not activate Pro trial.' : '체험을 시작하지 못했어요.');
      trialStatusBanner.dataset.error = 'true';
      trialStatusBanner.hidden = false;
      startTrialBtn.textContent = origBtnText;
      startTrialBtn.disabled = false;
    }
  });

  openSettingsFromWelcome.addEventListener('click', () => {
    chrome.runtime.openOptionsPage?.();
  });

  async function syncOnboardingPrefs() {
    persistCharacter({ immediate: true });
    await chrome.storage.local.set({ onboardingComplete: true });
  }

  finishWelcomeBtn.addEventListener('click', async () => {
    finishWelcomeBtn.disabled = true;
    try {
      await syncOnboardingPrefs();
      const landingUrl = locale === 'en'
        ? 'https://yogi-yogi.vercel.app/study?lang=en'
        : 'https://yogi-yogi.vercel.app/study?lang=ko';
      await chrome.runtime.sendMessage({
        type: 'YOGI_START_FIRST_USE_GUIDE',
        openNewTab: true,
        url: landingUrl,
      }).catch(() => {});
    } catch {
      // Best-effort guide launch before closing onboarding tab
    } finally {
      window.close();
    }
  });

  try {
    globalThis.matchMedia?.('(prefers-color-scheme: dark)')?.addEventListener?.('change', () => {
      if (theme === 'system') syncAccentTheme(character.color, theme);
    });
  } catch {}

  (async function init() {
    locale = await i18n.getLocale();
    try {
      const sync = await chrome.storage.sync.get(['theme', 'yogiCharacter', 'yogiGoalTag']);
      if (sync?.yogiCharacter) {
        character = { ...character, ...sync.yogiCharacter };
      }
      if (sync?.yogiGoalTag) {
        goalTag = sync.yogiGoalTag;
      }
      applyTheme(sync?.theme || 'system');
    } catch {
      syncAccentTheme(character.color, theme);
    }
    await refreshAuthStatus();
    character = PetRenderer?.normalizeCharacter
      ? PetRenderer.normalizeCharacter(character, { isProOrMax })
      : character;
    applyStrings();
    syncCustomizerUi();
    mountAllPets();
    await checkSitePermissions();
  })();
})();
