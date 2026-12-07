// Yogi v2.10 Ultra-Simple 3-Step Live Onboarding Controller (Zero synthetic wizard)
(() => {
  const i18n = globalThis.YogiI18n;
  const PetRenderer = globalThis.YogiPetRenderer;

  let locale = 'ko';
  let theme = 'system';
  let speechStyle = 'polite';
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
  let stageAvatarCtrl = null;

  const langToggle = document.getElementById('langToggle');
  const themeToggle = document.getElementById('themeToggle');
  const welcomePetStage = document.getElementById('welcomePetStage');
  const welcomeGreetingBubble = document.getElementById('welcomeGreetingBubble');
  const welcomeGoalBubble = document.getElementById('welcomeGoalBubble');
  const welcomeLiveBadge = document.getElementById('welcomeLiveBadge');
  const welcomeTitle = document.getElementById('welcomeTitle');
  const welcomeSubtitle = document.getElementById('welcomeSubtitle');
  const welcomeFlow1 = document.getElementById('welcomeFlow1');
  const welcomeFlow2 = document.getElementById('welcomeFlow2');
  const welcomeFlow3 = document.getElementById('welcomeFlow3');
  const welcomeFriendsLabel = document.getElementById('welcomeFriendsLabel');
  const welcomeColorLabel = document.getElementById('welcomeColorLabel');
  const welcomeSpeechLabel = document.getElementById('welcomeSpeechLabel');
  const welcomeKeyOpen = document.getElementById('welcomeKeyOpen');
  const welcomeKeyVoice = document.getElementById('welcomeKeyVoice');
  const shapeBtns = [...document.querySelectorAll('[data-welcome-shape]')];
  const colorBtns = [...document.querySelectorAll('[data-welcome-color]')];
  const speechBtns = [...document.querySelectorAll('[data-welcome-speech]')];
  const googleSignInBtn = document.getElementById('googleSignInBtn');
  const signedInBanner = document.getElementById('signedInBanner');
  const authError = document.getElementById('authError');
  const finishWelcomeBtn = document.getElementById('finishWelcomeBtn');
  const openSettingsFromWelcome = document.getElementById('openSettingsFromWelcome');
  const welcomeRefToggleBtn = document.getElementById('welcomeRefToggleBtn');
  const welcomeRefForm = document.getElementById('welcomeRefForm');
  const welcomeRefInput = document.getElementById('welcomeRefInput');
  const welcomeRefApplyBtn = document.getElementById('welcomeRefApplyBtn');
  const welcomeRefFeedback = document.getElementById('welcomeRefFeedback');

  function getShapeLabel(shape) {
    if (PetRenderer?.getDefaultNameForShape) {
      return PetRenderer.getDefaultNameForShape(shape, locale);
    }
    const ko = { cursor: '요기', orb: '여기', clover: '거기', bean: '저기', squircle: '조기', dome: '어디' };
    const en = { cursor: 'Yogi', orb: 'Yeogi', clover: 'Geogi', bean: 'Jeogi', squircle: 'Jogi', dome: 'Eodi' };
    return (locale === 'en' ? en : ko)[shape] || (locale === 'en' ? 'Yogi' : '요기');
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

  function mountPet() {
    if (!PetRenderer?.mountAvatar || !welcomePetStage) return;
    stageAvatarCtrl?.destroy?.();
    stageAvatarCtrl = PetRenderer.mountAvatar(welcomePetStage, {
      character,
      size: 92,
      state: 'idle',
      isProOrMax,
      interactive: true,
    });
  }

  function updateGreetingBubbles() {
    const petName = (character.name || '').trim() || getShapeLabel(character.shape);
    if (welcomeGreetingBubble) {
      if (locale === 'en') {
        welcomeGreetingBubble.textContent = speechStyle === 'casual'
          ? `Hey! I’m ${petName}. I’ll wait right in the corner whenever you need a hand.`
          : `Hello! I’m ${petName}. I’ll be right in the corner on any website whenever you need help.`;
      } else {
        welcomeGreetingBubble.textContent = speechStyle === 'casual'
          ? `안녕! 난 ${petName}야. 어느 사이트에서든 오른쪽 아래에서 기다릴게!`
          : `안녕하세요! 저는 ${petName}예요. 어느 사이트에서든 오른쪽 아래에서 기다릴게요.`;
      }
    }
    if (welcomeGoalBubble) {
      welcomeGoalBubble.textContent = locale === 'en'
        ? 'Summarize this page in 3 quick bullets!'
        : '이 페이지 3줄로 정리해 줘!';
    }
  }

  function syncUi() {
    shapeBtns.forEach((b) => {
      const shp = b.dataset.welcomeShape;
      b.textContent = getShapeLabel(shp);
      b.setAttribute('aria-pressed', String(shp === character.shape));
    });
    colorBtns.forEach((b) => {
      const hex = (b.dataset.welcomeColor || '').toLowerCase();
      b.setAttribute('aria-pressed', String(hex === (character.color || '').toLowerCase()));
    });
    speechBtns.forEach((b) => {
      b.setAttribute('aria-pressed', String(b.dataset.welcomeSpeech === speechStyle));
      if (b.dataset.welcomeSpeech === 'polite') b.textContent = locale === 'en' ? 'Polite' : '존댓말';
      if (b.dataset.welcomeSpeech === 'casual') b.textContent = locale === 'en' ? 'Casual' : '반말';
    });
    updateGreetingBubbles();
  }

  function applyStrings() {
    const isEn = locale === 'en';
    document.documentElement.lang = locale;
    document.title = isEn ? 'Yogi · Get Started' : '요기 · 시작하기';
    if (langToggle) langToggle.textContent = isEn ? '한국어' : 'English';
    if (welcomeLiveBadge) welcomeLiveBadge.textContent = isEn ? 'Installed · Ready right away' : '설치 완료 · 바로 시작';
    if (welcomeTitle) welcomeTitle.textContent = isEn ? 'Your personal AI friend in Chrome' : '내 크롬에 사는 AI 친구, 요기';
    if (welcomeSubtitle) {
      welcomeSubtitle.textContent = isEn
        ? 'Click Yogi in the bottom-right corner or open the Side Panel below to try your first task. Finish one task to unlock your welcome bonus.'
        : '오른쪽 아래 작은 요기를 누르거나 아래 버튼으로 사이드 패널을 열어 바로 첫 작업을 해보세요. 첫 작업을 마치면 환영 보너스를 드려요.';
    }
    if (welcomeFlow1) welcomeFlow1.textContent = isEn ? 'Open Yogi' : '요기 열기';
    if (welcomeFlow2) welcomeFlow2.textContent = isEn ? 'Sign in with Google' : 'Google 로그인';
    if (welcomeFlow3) welcomeFlow3.textContent = isEn ? 'Try any first task (+300 cr)' : '첫 작업 완료 (+환영 보너스)';
    if (welcomeFriendsLabel) welcomeFriendsLabel.textContent = isEn ? 'Pick your AI friend' : '내 AI 친구 고르기';
    if (welcomeColorLabel) welcomeColorLabel.textContent = isEn ? 'Color' : '색상';
    if (welcomeSpeechLabel) welcomeSpeechLabel.textContent = isEn ? 'Tone' : '말투';
    if (welcomeKeyOpen) welcomeKeyOpen.textContent = isEn ? 'Open Yogi' : '열기';
    if (welcomeKeyVoice) welcomeKeyVoice.textContent = isEn ? 'Live Voice' : '실시간 음성';
    if (finishWelcomeBtn) finishWelcomeBtn.textContent = isEn ? 'Open Yogi & Start' : '요기 열기 · 바로 시작하기';
    if (googleSignInBtn) googleSignInBtn.textContent = isEn ? 'Sign in with Google' : 'Google로 로그인';
    for (const el of document.querySelectorAll('[data-i18n]')) {
      const val = i18n?.t?.(locale, el.dataset.i18n);
      if (val && val !== el.dataset.i18n) el.textContent = val;
    }
    if (welcomeRefInput) {
      welcomeRefInput.placeholder = isEn ? 'Enter invite code or link' : '초대 코드 또는 초대 링크 입력';
    }
    syncUi();
  }

  function persistCharacter() {
    const normalized = PetRenderer?.normalizeCharacter
      ? PetRenderer.normalizeCharacter(character, { isProOrMax })
      : { ...character };
    character = normalized;
    try {
      chrome.storage?.sync?.set?.({ yogiCharacter: normalized, speechStyle })?.catch?.(() => {});
    } catch {}
  }

  async function refreshAuthStatus() {
    try {
      const resp = await chrome.runtime.sendMessage({ type: 'YOGI_GET_STATUS' });
      if (resp?.ok && resp.data) {
        isProOrMax = Boolean(resp.data.isPaid || resp.data.trial);
        if (resp.data.state === 'signed_in') {
          isSignedIn = true;
          const displayName = resp.data.account?.name || resp.data.account?.email || 'Google';
          if (googleSignInBtn) googleSignInBtn.hidden = true;
          if (signedInBanner) {
            signedInBanner.textContent = locale === 'en'
              ? `Signed in as ${displayName}`
              : `${displayName} 계정으로 연결됐어요`;
            signedInBanner.hidden = false;
          }
          return true;
        }
      }
    } catch {}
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
    return trimmed.toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 24);
  }

  langToggle?.addEventListener('click', async () => {
    locale = await i18n.setLocale(locale === 'ko' ? 'en' : 'ko');
    if (PetRenderer?.isDefaultShapeName?.(character.name)) {
      character.name = getShapeLabel(character.shape);
    }
    applyStrings();
  });

  themeToggle?.addEventListener('click', async () => {
    const next = theme === 'dark' ? 'light' : 'dark';
    applyTheme(next);
    try { await chrome.storage.sync.set({ theme: next }); } catch {}
  });

  shapeBtns.forEach((btn) => btn.addEventListener('click', () => {
    const nextShape = btn.dataset.welcomeShape;
    const prevName = String(character.name || '').trim();
    character.shape = nextShape;
    if (!prevName || PetRenderer?.isDefaultShapeName?.(prevName)) {
      character.name = getShapeLabel(nextShape);
    }
    globalThis.YogiSoundEffects?.playGuideStep?.();
    syncUi();
    mountPet();
    persistCharacter();
  }));

  colorBtns.forEach((btn) => btn.addEventListener('click', () => {
    character.color = btn.dataset.welcomeColor;
    syncAccentTheme(character.color, theme);
    syncUi();
    mountPet();
    persistCharacter();
  }));

  speechBtns.forEach((btn) => btn.addEventListener('click', () => {
    speechStyle = btn.dataset.welcomeSpeech === 'casual' ? 'casual' : 'polite';
    syncUi();
    persistCharacter();
  }));

  googleSignInBtn?.addEventListener('click', async () => {
    if (authError) authError.hidden = true;
    googleSignInBtn.disabled = true;
    try {
      const resp = await chrome.runtime.sendMessage({ type: 'YOGI_SIGN_IN' });
      if (!resp?.ok) throw new Error(resp?.error || 'Sign-in failed');
      globalThis.YogiSoundEffects?.playGuideStep?.();
      await refreshAuthStatus();
      if (pendingInviteCode) {
        await chrome.runtime.sendMessage({ type: 'YOGI_CLAIM_REFERRAL', code: pendingInviteCode }).catch(() => {});
        pendingInviteCode = '';
      }
    } catch (err) {
      if (authError) {
        authError.textContent = err?.message || (locale === 'en' ? 'Could not complete Google sign-in.' : 'Google 로그인을 완료하지 못했어요.');
        authError.hidden = false;
      }
    } finally {
      googleSignInBtn.disabled = false;
    }
  });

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
    if (!code) return;
    if (welcomeRefApplyBtn) welcomeRefApplyBtn.disabled = true;
    try {
      if (isSignedIn) {
        const resp = await chrome.runtime.sendMessage({ type: 'YOGI_CLAIM_REFERRAL', code });
        if (!resp?.ok) throw new Error(resp?.error || 'Failed');
        if (welcomeRefFeedback) {
          delete welcomeRefFeedback.dataset.error;
          welcomeRefFeedback.textContent = locale === 'en' ? 'Invite code applied!' : '초대 코드가 적용되었어요!';
          welcomeRefFeedback.hidden = false;
        }
      } else {
        await chrome.runtime.sendMessage({ type: 'YOGI_SAVE_PENDING_REF_CODE', code }).catch(() => {});
        pendingInviteCode = code;
        if (welcomeRefFeedback) {
          delete welcomeRefFeedback.dataset.error;
          welcomeRefFeedback.textContent = locale === 'en' ? 'Saved! It will apply once you sign in.' : '저장했어요. 로그인하면 자동 적용돼요.';
          welcomeRefFeedback.hidden = false;
        }
      }
      welcomeRefInput.value = '';
    } catch (err) {
      if (welcomeRefFeedback) {
        welcomeRefFeedback.dataset.error = 'true';
        welcomeRefFeedback.textContent = err?.message || (locale === 'en' ? 'Invalid invite code.' : '초대 코드를 확인해 주세요.');
        welcomeRefFeedback.hidden = false;
      }
    } finally {
      if (welcomeRefApplyBtn) welcomeRefApplyBtn.disabled = false;
    }
  });

  openSettingsFromWelcome?.addEventListener('click', () => {
    chrome.runtime.openOptionsPage?.();
  });

  finishWelcomeBtn?.addEventListener('click', async () => {
    finishWelcomeBtn.disabled = true;
    globalThis.YogiSoundEffects?.playGuideStep?.();
    try {
      persistCharacter();
      await chrome.storage?.local?.set?.({ onboardingComplete: true }).catch(() => {});
      await chrome.storage?.sync?.set?.({ cornerLauncherEnabled: true }).catch(() => {});
      await chrome.runtime.sendMessage({ type: 'YOGI_SYNC_CORNER_LAUNCHER' }).catch(() => {});
      const landingUrl = locale === 'en'
        ? 'https://yogi-yogi.vercel.app/?lang=en'
        : 'https://yogi-yogi.vercel.app/';
      await chrome.runtime.sendMessage({
        type: 'YOGI_START_FIRST_USE_GUIDE',
        openNewTab: true,
        url: landingUrl,
      }).catch(() => {});
      try {
        const curWin = await chrome.windows?.getCurrent?.();
        if (chrome.sidePanel?.open && curWin?.id) {
          await chrome.sidePanel.open({ windowId: curWin.id });
        }
      } catch {}
    } finally {
      finishWelcomeBtn.disabled = false;
    }
  });

  (async function init() {
    locale = i18n ? await i18n.getLocale() : 'ko';
    try {
      const sync = await chrome.storage.sync.get(['theme', 'yogiCharacter', 'speechStyle']);
      if (sync?.theme) theme = sync.theme;
      if (sync?.speechStyle === 'casual') speechStyle = 'casual';
      if (sync?.yogiCharacter) {
        character = { ...character, ...sync.yogiCharacter };
      }
    } catch {}
    applyTheme(theme);
    applyStrings();
    await refreshAuthStatus();
    mountPet();
  })();
})();
