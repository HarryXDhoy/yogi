// Superwall 4-Stage Monetization & Conversion Flow Component (v2.2).
// Pure Grok-Bot monochrome warm-ivory aesthetic, transparent pricing, zero dark patterns:
//   Stage 1: 7-day free Pro trial + real 48-hour pre-expiry top reminder banner
//   Stage 2: 1-time Exit-Intent Save Card ("한 번 더 묻기") with 14-day cooldown
//   Stage 3: 3-step Goal-First Paywall (Goal -> Tailored Value -> KRW/USD + Monthly/Annual Plan Cards)
//   Stage 4: Personalized paywall copy & downgrade/cancel retention summary

(function initYogiPaywall(global) {
  const EXIT_OFFER_COOLDOWN_MS = 14 * 24 * 60 * 60 * 1000;
  const TRIAL_REMINDER_WINDOW_MS = 48 * 60 * 60 * 1000;

  const GOAL_VALUE_MAP = {
    ko: {
      automation: [
        'Pro는 최대 2개 탭, Max는 최대 6개 탭을 동시에 자동 실행해요.',
        '검색·필터링·입력·연속 동작까지 한 번에 처리하고 결제·전송만 확인받아요.',
        '월 8,900 / 18,900 크레딧(주간 2,225 / 4,725)으로 반나절 만에 멈출 걱정 없이 여유롭게 써요.',
      ],
      research: [
        '실시간 웹 검색 + 페이지 핵심 표/요약을 깔끔한 마크다운과 출처 링크로 정리해요.',
        '대화 기록이 자동 저장되어 이전 리서치 결과를 검색하고 바로 이어갈 수 있어요.',
        'Pro/Max의 넉넉한 크레딧 한도로 긴 비교·조사 작업을 끝까지 마무리해요.',
      ],
      study: [
        '지오지브라·화이트보드 `<canvas>` 위 직접 손그림·함수 곡선 그리기를 지원해요.',
        '화면 어디든 박스·원·화살표·자막으로 핵심 개념을 눈앞에서 짚어 줘요.',
        '살아 움직이는 6가지 요기 펫과 Pro/Max 커스텀 펫으로 학습 동반자를 꾸밀 수 있어요.',
      ],
      guide: [
        '클릭하지 않고도 빨간 박스·화살표·선명한 하단 자막으로 정확한 버튼만 짚어 줘요.',
        '실시간 음성 대화로 화면을 보면서 자연스럽게 물어보고 바로 안내받아요.',
        '민감한 입력과 결제 단계에서는 항상 멈추고 사용자의 확인을 기다려요.',
      ],
    },
    en: {
      automation: [
        'Run up to 2 parallel tabs on Pro or 6 parallel tabs on Max simultaneously.',
        'Batch clicks, typing, and navigation cleanly while payments & sends always wait for your OK.',
        'Generous 8,900 / 18,900 monthly credits (2,225 / 4,725 weekly) with zero surprise overage charges.',
      ],
      research: [
        'Live web search and clean Markdown summaries with tables, code copy, and clickable citations.',
        'Persistent searchable conversation history so you can resume any research thread instantly.',
        'High step ceilings (256 on Pro, 512 on Max) built for deep multi-page comparisons.',
      ],
      study: [
        'Draw smooth freehand strokes and math curves directly on <canvas> apps like GeoGebra.',
        'Layer boxes, circles, curved arrows, and crisp subtitles anywhere on screen.',
        'Customize your living 6-shape companion or upload custom ChatGPT Pets packages on Pro & Max.',
      ],
      guide: [
        'Guide Only mode highlights exact controls with animated boxes, arrows, and bottom subtitles.',
        'Talk naturally in real-time voice with instant barge-in and higher Pro/Max voice limits.',
        'Strict client-side safety guard pauses before passwords, payments, sends, and deletions.',
      ],
    },
  };

  function getGoalLabel(goalTag, locale, i18n) {
    const keyMap = {
      automation: 'goalAutomation',
      research: 'goalResearch',
      study: 'goalStudy',
      guide: 'goalGuide',
    };
    return i18n.t(locale, keyMap[goalTag] || 'goalAutomation');
  }

  function shouldShowTrialExpiryBanner(status, dismissedLocalTs = 0) {
    if (!status || status.state !== 'signed_in' || !status.trial || !status.proUntil) return null;
    const endsMs = Date.parse(status.proUntil);
    if (!Number.isFinite(endsMs)) return null;
    const remainingMs = endsMs - Date.now();
    if (remainingMs <= 0 || remainingMs > TRIAL_REMINDER_WINDOW_MS) return null;
    const serverDismissed = status.profile?.trialReminderDismissedAt
      ? Date.parse(status.profile.trialReminderDismissedAt)
      : 0;
    const lastDismissed = Math.max(serverDismissed || 0, dismissedLocalTs || 0);
    if (lastDismissed > Date.now() - 12 * 60 * 60 * 1000) return null;
    return {
      hoursLeft: Math.max(1, Math.ceil(remainingMs / (60 * 60 * 1000))),
      endsMs,
    };
  }

  function renderTrialExpiryBanner(containerEl, status, locale, i18n, { onUpgrade, onDismiss } = {}) {
    if (!containerEl) return false;
    const info = shouldShowTrialExpiryBanner(status);
    if (!info) {
      containerEl.hidden = true;
      containerEl.innerHTML = '';
      return false;
    }
    containerEl.hidden = false;
    containerEl.innerHTML = `
      <div class="sw-trial-banner gb-enter">
        <span class="sw-trial-dot"></span>
        <span class="sw-trial-text"></span>
        <button type="button" class="gb-btn gb-btn-sm gb-btn-primary" data-sw="upgrade"></button>
        <button type="button" class="gb-icon-btn sw-trial-close" data-sw="dismiss" aria-label="Dismiss">×</button>
      </div>
    `;
    containerEl.querySelector('.sw-trial-text').textContent = i18n.t(locale, 'trialBannerSoon', { hours: info.hoursLeft });
    containerEl.querySelector('[data-sw="upgrade"]').textContent = i18n.t(locale, 'trialBannerAction');
    containerEl.querySelector('[data-sw="upgrade"]').addEventListener('click', () => onUpgrade?.());
    containerEl.querySelector('[data-sw="dismiss"]').addEventListener('click', () => {
      containerEl.hidden = true;
      onDismiss?.();
    });
    return true;
  }

  const TRIGGER_FEATURE_KEYS = Object.freeze({
    teammates: {
      key: 'paywallTriggerTeammates',
      ko: '멀티 요기 팀메이트는 Pro(최대 2명)와 Max(최대 6명)에서 바로 만들 수 있어요.',
      en: 'Create persistent Yogi teammates on Pro (up to 2) and Max (up to 6).',
    },
    background_task: {
      key: 'paywallTriggerBackground',
      ko: '오늘 무료 백그라운드 작업(1일 1회)을 모두 썼어요. Pro·Max에서는 무제한으로 실행할 수 있어요.',
      en: 'You’ve used today’s free background task (1/day). Upgrade to Pro or Max for unlimited background runs.',
    },
    light_file: {
      key: 'paywallTriggerLightFile',
      ko: '무료 파일 생성 체험(1회)을 완료했어요. Pro·Max에서 표와 문서를 제한 없이 만들어 보세요.',
      en: 'You’ve used your free sample file export. Upgrade to Pro or Max for unlimited file creation.',
    },
    rich_file: {
      key: 'paywallTriggerRichFile',
      ko: '엑셀(XLSX)·워드(DOCX)·PDF·차트 파일 생성은 Pro·Max에서 사용할 수 있어요.',
      en: 'Excel (XLSX), Word (DOCX), PDF, and chart creation are available on Pro and Max.',
    },
    image_generation: {
      key: 'paywallTriggerImageGen',
      ko: 'AI 이미지 생성은 Pro·Max에서 바로 사용할 수 있어요.',
      en: 'AI image generation is included with Pro and Max.',
    },
    free_limit: {
      key: 'freeLimitPaywallBanner',
      ko: '이번 달 무료 작업 10건을 모두 사용했어요. Pro로 업그레이드하거나 1회성 추가 크레딧 팩으로 바로 이어갈 수 있어요.',
      en: 'You’ve used all 10 free tasks this month. Upgrade to Pro or grab a one-time credit pack to continue.',
    },
  });

  function resolveTriggerBannerText(triggerFeature, locale, i18n) {
    if (!triggerFeature || !Object.hasOwn(TRIGGER_FEATURE_KEYS, triggerFeature)) return '';
    const entry = TRIGGER_FEATURE_KEYS[triggerFeature];
    if (i18n?.t) {
      const translated = i18n.t(locale, entry.key);
      if (translated && translated !== entry.key) return translated;
    }
    return locale === 'en' ? entry.en : entry.ko;
  }

  function shouldShowLegacyProUpgradeBanner(status) {
    if (!status || status.state !== 'signed_in') return false;
    if (status.plan !== 'pro' || status.trial) return false;
    if (status.legacyProUpgradeAvailable === true) return true;
    const monthlyLimit = Number(status.usage?.monthly?.limit);
    if (Number.isFinite(monthlyLimit) && monthlyLimit > 0 && monthlyLimit < 8900) {
      return true;
    }
    const limit = Number(status.usage?.limit);
    if (status.usage?.unit === 'krw' && Number.isFinite(limit) && limit > 0 && limit < 8900) {
      return true;
    }
    const monthlyBudget = Number(status.monthlyBudgetKrw);
    if (Number.isFinite(monthlyBudget) && monthlyBudget > 0 && monthlyBudget < 8900) {
      return true;
    }
    return false;
  }

  function renderLegacyProUpgradeBanner(containerEl, status, locale, i18n, { dismissed = false, onSeeNewPro, onDismiss } = {}) {
    if (!containerEl) return false;
    if (dismissed || !shouldShowLegacyProUpgradeBanner(status)) {
      containerEl.hidden = true;
      containerEl.innerHTML = '';
      return false;
    }
    const noticeFallback = locale === 'en'
      ? 'You’re on legacy Pro (4,500 monthly credits). Upgrade next cycle to the new Pro (8,900 monthly / 2,225 weekly credits, 2 teammates, image & file creation).'
      : '현재 구 Pro(월 4,500 크레딧)를 이용 중이에요. 다음 결제 주기부터 더 넉넉한 새 Pro(월 8,900 크레딧 · 주간 2,225 크레딧 · 멀티 요기 2팀메이트 · 이미지/파일 생성)로 업그레이드할 수 있어요.';
    const ctaFallback = locale === 'en' ? 'See new Pro' : '새 Pro 보기';
    const trText = (key, fallback) => {
      if (i18n?.t) {
        const val = i18n.t(locale, key);
        if (val && val !== key) return val;
      }
      return fallback;
    };

    containerEl.hidden = false;
    containerEl.innerHTML = `
      <div class="sw-legacy-banner gb-enter">
        <span class="sw-legacy-dot" aria-hidden="true"></span>
        <span class="sw-legacy-text"></span>
        <button type="button" class="gb-btn gb-btn-sm gb-btn-primary" data-sw="seeNewPro"></button>
        <button type="button" class="gb-icon-btn sw-trial-close" data-sw="dismiss" aria-label="Dismiss">×</button>
      </div>
    `;
    containerEl.querySelector('.sw-legacy-text').textContent = trText('legacyProUpgradeNotice', noticeFallback);
    containerEl.querySelector('[data-sw="seeNewPro"]').textContent = trText('legacyProUpgradeCta', ctaFallback);
    containerEl.querySelector('[data-sw="seeNewPro"]').addEventListener('click', () => onSeeNewPro?.());
    containerEl.querySelector('[data-sw="dismiss"]').addEventListener('click', () => {
      containerEl.hidden = true;
      onDismiss?.();
    });
    return true;
  }

  function isAlreadyCoveredByPlan(status, tier) {
    if (!status || status.state !== 'signed_in' || !status.isPaid || status.trial) return false;
    if (tier === 'max') return status.plan === 'max';
    if (tier === 'pro') return status.plan === 'pro' || status.plan === 'max';
    return false;
  }

  function openPaywallModal({
    locale = 'ko',
    status = null,
    initialStep = null,
    triggerFeature = null,
    i18n = global.YogiI18n,
    onStartedTrial = null,
    onGoalSaved = null,
    onStatusUpdated = null,
  } = {}) {
    const existing = document.getElementById('yogiSuperwallOverlay');
    if (existing) existing.remove();

    const t = (key, vars) => i18n.t(locale, key, vars);
    const tr = (key, fallback, vars) => {
      if (i18n?.t) {
        const val = i18n.t(locale, key, vars);
        if (val && val !== key) return val;
      }
      return fallback;
    };
    const savedGoal = status?.profile?.goalTag || null;
    let selectedGoal = savedGoal || 'automation';
    let step = initialStep || (triggerFeature ? 3 : (savedGoal ? 3 : 1));
    let currency = locale === 'en' ? 'USD' : 'KRW';
    let interval = 12; // Default Annual to highlight best value
    let showingExitOffer = false;
    let signingIn = false;
    let busyAction = false;
    let modalError = '';
    let modalNotice = '';

    const overlay = document.createElement('div');
    overlay.id = 'yogiSuperwallOverlay';
    overlay.className = 'sw-overlay gb-root';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');

    const dialog = document.createElement('div');
    dialog.className = 'sw-modal gb-enter';
    overlay.appendChild(dialog);
    document.body.appendChild(overlay);

    async function canShowExitOffer() {
      if (status?.plan && status.plan !== 'free') return false;
      const serverTs = status?.profile?.exitOfferShownAt ? Date.parse(status.profile.exitOfferShownAt) : 0;
      let localTs = 0;
      try {
        const res = await global.chrome?.storage?.local?.get('yogiExitOfferShownAt');
        localTs = Number(res?.yogiExitOfferShownAt) || 0;
      } catch {}
      return Date.now() - Math.max(serverTs || 0, localTs || 0) > EXIT_OFFER_COOLDOWN_MS;
    }

    async function markExitOfferShown() {
      try {
        await global.chrome?.storage?.local?.set({ yogiExitOfferShownAt: Date.now() });
        global.chrome?.runtime?.sendMessage({ type: 'YOGI_PROFILE_UPDATE', markExitOffer: true }).catch(() => {});
      } catch {}
    }

    async function attemptClose() {
      if (!showingExitOffer && step >= 2 && (await canShowExitOffer())) {
        showingExitOffer = true;
        await markExitOfferShown();
        render();
        return;
      }
      overlay.remove();
    }

    async function ensureSignedIn() {
      if (status && status.state === 'signed_in') return true;
      signingIn = true;
      modalError = '';
      modalNotice = '';
      render();
      try {
        const signResp = await global.chrome.runtime.sendMessage({ type: 'YOGI_SIGN_IN' });
        if (!signResp?.ok) {
          signingIn = false;
          modalError = signResp?.error || tr(
            'signInCancelledErr',
            locale === 'en'
              ? 'Sign-in cancelled. Click again whenever ready.'
              : '로그인이 취소되었어요. 다시 눌러 진행할 수 있어요.'
          );
          render();
          return false;
        }
        let freshStatus = signResp.data || null;
        try {
          const statusResp = await global.chrome.runtime.sendMessage({ type: 'YOGI_GET_STATUS' });
          if (statusResp?.ok && statusResp.data) {
            freshStatus = statusResp.data;
          }
        } catch {}
        if (freshStatus) {
          status = freshStatus;
          const isProOrMax = status?.state === 'signed_in' && (status.plan === 'pro' || status.plan === 'max');
          global.chrome?.storage?.local?.set?.({ yogiPlanIsPaid: isProOrMax })?.catch?.(() => {});
          onStatusUpdated?.(freshStatus);
        }
        signingIn = false;
        if (!status || status.state !== 'signed_in') {
          modalError = tr(
            'signInCancelledErr',
            locale === 'en'
              ? 'Sign-in cancelled. Click again whenever ready.'
              : '로그인이 취소되었어요. 다시 눌러 진행할 수 있어요.'
          );
          render();
          return false;
        }
        return true;
      } catch (err) {
        signingIn = false;
        modalError = err?.message || tr(
          'signInCancelledErr',
          locale === 'en'
            ? 'Sign-in cancelled. Click again whenever ready.'
            : '로그인이 취소되었어요. 다시 눌러 진행할 수 있어요.'
        );
        render();
        return false;
      }
    }

    async function runCheckout(tier, months, { applyExitOffer = false } = {}) {
      if (signingIn || busyAction) return;
      modalError = '';
      modalNotice = '';
      if (!status || status.state !== 'signed_in') {
        const signedInOk = await ensureSignedIn();
        if (!signedInOk) return;
      }
      if (isAlreadyCoveredByPlan(status, tier)) {
        modalNotice = tr(
          'alreadySubscribedNotice',
          locale === 'en' ? 'You already have this plan or higher!' : '이미 해당 이용권 이상을 사용 중이에요!'
        );
        render();
        return;
      }
      busyAction = true;
      render();
      try {
        let resp = await global.chrome.runtime.sendMessage({
          type: 'YOGI_START_CHECKOUT',
          tier,
          months,
          currency,
          applyExitOffer,
        });
        if (!resp?.ok && resp?.code === 'login') {
          status = null;
          busyAction = false;
          const signedInOk = await ensureSignedIn();
          if (!signedInOk) return;
          if (isAlreadyCoveredByPlan(status, tier)) {
            modalNotice = tr(
              'alreadySubscribedNotice',
              locale === 'en' ? 'You already have this plan or higher!' : '이미 해당 이용권 이상을 사용 중이에요!'
            );
            render();
            return;
          }
          busyAction = true;
          render();
          resp = await global.chrome.runtime.sendMessage({
            type: 'YOGI_START_CHECKOUT',
            tier,
            months,
            currency,
            applyExitOffer,
          });
        }
        if (!resp?.ok || !resp.data?.url) {
          throw new Error(resp?.error || (locale === 'en' ? 'Could not open checkout.' : '결제 페이지를 열지 못했어요.'));
        }
        global.chrome.tabs.create({ url: resp.data.url });
        overlay.remove();
      } catch (err) {
        modalError = err?.message || (locale === 'en' ? 'Checkout unavailable right now.' : '결제 페이지를 열지 못했어요.');
        render();
      } finally {
        busyAction = false;
      }
    }

    async function runTopupCheckout(packSize) {
      if (signingIn || busyAction) return;
      modalError = '';
      modalNotice = '';
      if (!status || status.state !== 'signed_in') {
        const signedInOk = await ensureSignedIn();
        if (!signedInOk) return;
      }
      busyAction = true;
      render();
      try {
        let resp = await global.chrome.runtime.sendMessage({
          type: 'YOGI_START_TOPUP_CHECKOUT',
          packSize,
          currency,
        });
        if (!resp?.ok && resp?.code === 'login') {
          status = null;
          busyAction = false;
          const signedInOk = await ensureSignedIn();
          if (!signedInOk) return;
          busyAction = true;
          render();
          resp = await global.chrome.runtime.sendMessage({
            type: 'YOGI_START_TOPUP_CHECKOUT',
            packSize,
            currency,
          });
        }
        if (!resp?.ok || !resp.data?.url) {
          throw new Error(resp?.error || tr('topupCheckoutErr', locale === 'en' ? 'Could not open credit pack checkout.' : '추가 크레딧 결제 페이지를 열지 못했어요.'));
        }
        global.chrome.tabs.create({ url: resp.data.url });
        overlay.remove();
      } catch (err) {
        modalError = err?.message || tr('topupCheckoutErr', locale === 'en' ? 'Could not open credit pack checkout.' : '추가 크레딧 결제 페이지를 열지 못했어요.');
        render();
      } finally {
        busyAction = false;
      }
    }

    async function runStartTrial() {
      if (signingIn || busyAction) return;
      modalError = '';
      modalNotice = '';
      if (!status || status.state !== 'signed_in') {
        const signedInOk = await ensureSignedIn();
        if (!signedInOk) return;
      }
      if (isAlreadyCoveredByPlan(status, 'pro')) {
        modalNotice = tr(
          'alreadySubscribedNotice',
          locale === 'en' ? 'You already have this plan or higher!' : '이미 해당 이용권 이상을 사용 중이에요!'
        );
        render();
        return;
      }
      busyAction = true;
      render();
      try {
        let resp = await global.chrome.runtime.sendMessage({
          type: 'YOGI_START_TRIAL',
          tier: 'pro',
          days: 7,
          tasks: 30,
        });
        if (!resp?.ok && resp?.code === 'login') {
          status = null;
          busyAction = false;
          const signedInOk = await ensureSignedIn();
          if (!signedInOk) return;
          if (isAlreadyCoveredByPlan(status, 'pro')) {
            modalNotice = tr(
              'alreadySubscribedNotice',
              locale === 'en' ? 'You already have this plan or higher!' : '이미 해당 이용권 이상을 사용 중이에요!'
            );
            render();
            return;
          }
          busyAction = true;
          render();
          resp = await global.chrome.runtime.sendMessage({
            type: 'YOGI_START_TRIAL',
            tier: 'pro',
            days: 7,
            tasks: 30,
          });
        }
        if (!resp?.ok) throw new Error(resp?.error || (locale === 'en' ? 'Could not start trial.' : '체험을 시작하지 못했어요.'));
        try {
          const statusResp = await global.chrome.runtime.sendMessage({ type: 'YOGI_GET_STATUS' });
          if (statusResp?.ok && statusResp.data) {
            status = statusResp.data;
            onStatusUpdated?.(status);
          }
        } catch {}
        onStartedTrial?.();
        overlay.remove();
      } catch (err) {
        modalError = err?.message || (locale === 'en' ? 'Could not start trial.' : '체험을 시작하지 못했어요.');
        render();
      } finally {
        busyAction = false;
      }
    }

    function formatPriceHtml(tier, curr, months) {
      const badge = t('annualDiscountBadge');
      if (curr === 'USD') {
        if (months === 12) {
          return tier === 'max'
            ? `<s class="sw-price-orig">$191.88</s> <span class="sw-price-now">$159.90/yr</span> <span class="sw-discount-pill">${badge}</span>`
            : `<s class="sw-price-orig">$95.88</s> <span class="sw-price-now">$79.90/yr</span> <span class="sw-discount-pill">${badge}</span>`;
        }
        return tier === 'max' ? '$15.99 / mo' : '$7.99 / mo';
      }
      if (months === 12) {
        const unit = locale === 'en' ? 'yr' : '년';
        return tier === 'max'
          ? `<s class="sw-price-orig">₩238,800</s> <span class="sw-price-now">₩199,000/${unit}</span> <span class="sw-discount-pill">${badge}</span>`
          : `<s class="sw-price-orig">₩118,800</s> <span class="sw-price-now">₩99,000/${unit}</span> <span class="sw-discount-pill">${badge}</span>`;
      }
      if (tier === 'max') return locale === 'en' ? '₩19,900/mo' : '월 19,900원';
      return locale === 'en' ? '₩9,900/mo' : '월 9,900원';
    }

    function render() {
      dialog.innerHTML = '';

      const head = document.createElement('div');
      head.className = 'sw-head';
      const title = document.createElement('h3');
      title.className = 'sw-title';
      title.textContent = showingExitOffer ? t('exitOfferTitle') : t('paywallTitle');
      const closeBtn = document.createElement('button');
      closeBtn.type = 'button';
      closeBtn.className = 'gb-icon-btn';
      closeBtn.setAttribute('aria-label', 'Close');
      closeBtn.textContent = '×';
      closeBtn.addEventListener('click', attemptClose);
      head.append(title, closeBtn);
      dialog.appendChild(head);

      // Stage 2: 1-Time Exit-Intent Save Card
      if (showingExitOffer) {
        const trialEligible = status?.trialEligible !== false;
        const box = document.createElement('div');
        box.className = 'sw-exit-card gb-enter';
        box.innerHTML = `
          <div class="sw-exit-badge">${trialEligible ? '7 DAYS FREE' : '20% OFF'}</div>
          <p class="sw-exit-desc"></p>
          <p class="sw-promise"></p>
          <div class="sw-exit-actions">
            <button type="button" class="gb-btn gb-btn-primary" data-sw="exitAccept"></button>
            <button type="button" class="gb-btn gb-btn-ghost" data-sw="exitDismiss"></button>
          </div>
        `;
        box.querySelector('.sw-exit-desc').textContent = trialEligible ? t('exitOfferDescTrial') : t('exitOfferDescDiscount');
        box.querySelector('.sw-promise').textContent = t('trialPromise');
        const acceptBtn = box.querySelector('[data-sw="exitAccept"]');
        const signingInLabel = tr('signingInLabel', locale === 'en' ? 'Signing in with Google...' : 'Google 로그인 중...');
        acceptBtn.disabled = signingIn || busyAction;
        acceptBtn.textContent = signingIn
          ? signingInLabel
          : (trialEligible ? t('exitOfferAcceptTrial') : t('exitOfferAcceptDiscount'));
        acceptBtn.addEventListener('click', () => {
          if (trialEligible) runStartTrial();
          else runCheckout('pro', 1, { applyExitOffer: true });
        });
        box.querySelector('[data-sw="exitDismiss"]').textContent = t('exitOfferDismiss');
        box.querySelector('[data-sw="exitDismiss"]').addEventListener('click', () => overlay.remove());
        dialog.appendChild(box);
        if (modalNotice) {
          const noticeEl = document.createElement('div');
          noticeEl.className = 'sw-feature-banner';
          noticeEl.style.marginTop = '10px';
          const dotSpan = document.createElement('span');
          dotSpan.className = 'sw-feature-banner-dot';
          dotSpan.setAttribute('aria-hidden', 'true');
          const textSpan = document.createElement('span');
          textSpan.textContent = modalNotice;
          noticeEl.append(dotSpan, textSpan);
          dialog.appendChild(noticeEl);
        }
        if (modalError) {
          const errEl = document.createElement('p');
          errEl.className = 'yogi-bubble-error';
          errEl.textContent = modalError;
          dialog.appendChild(errEl);
        }
        return;
      }

      // Stage 3 Step 1: Goal Selection
      if (step === 1) {
        const body = document.createElement('div');
        body.className = 'sw-body gb-enter';
        body.innerHTML = `
          <div class="sw-step-kicker">STEP 1 / 3</div>
          <h4 class="sw-h4">${t('paywallStepGoalTitle')}</h4>
          <p class="sw-sub">${t('paywallStepGoalSub')}</p>
          <div class="sw-goal-grid"></div>
          <div class="sw-foot">
            <button type="button" class="gb-btn gb-btn-primary" data-sw="next">${t('paywallNextBtn')}</button>
          </div>
        `;
        const grid = body.querySelector('.sw-goal-grid');
        for (const tag of ['automation', 'research', 'study', 'guide']) {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'sw-goal-pill';
          btn.dataset.selected = String(selectedGoal === tag);
          btn.textContent = getGoalLabel(tag, locale, i18n);
          btn.addEventListener('click', () => {
            selectedGoal = tag;
            render();
          });
          grid.appendChild(btn);
        }
        body.querySelector('[data-sw="next"]').addEventListener('click', () => {
          global.chrome?.storage?.sync?.set({ yogiGoalTag: selectedGoal }).catch(() => {});
          global.chrome?.runtime?.sendMessage({ type: 'YOGI_PROFILE_UPDATE', goalTag: selectedGoal }).catch(() => {});
          onGoalSaved?.(selectedGoal);
          step = 2;
          render();
        });
        dialog.appendChild(body);
        return;
      }

      // Stage 3 Step 2: Tailored Value Preview
      if (step === 2) {
        const bullets = GOAL_VALUE_MAP[locale === 'en' ? 'en' : 'ko'][selectedGoal] || GOAL_VALUE_MAP.ko.automation;
        const body = document.createElement('div');
        body.className = 'sw-body gb-enter';
        body.innerHTML = `
          <div class="sw-step-kicker">STEP 2 / 3 · ${getGoalLabel(selectedGoal, locale, i18n)}</div>
          <h4 class="sw-h4">${getGoalLabel(selectedGoal, locale, i18n)}</h4>
          <ul class="sw-value-list"></ul>
          <div class="sw-foot">
            <button type="button" class="gb-btn gb-btn-ghost" data-sw="back">${t('paywallBackBtn')}</button>
            <button type="button" class="gb-btn gb-btn-primary" data-sw="seePlans">${t('paywallSeePlansBtn')}</button>
          </div>
        `;
        const ul = body.querySelector('.sw-value-list');
        for (const item of bullets) {
          const li = document.createElement('li');
          li.textContent = item;
          ul.appendChild(li);
        }
        body.querySelector('[data-sw="back"]').addEventListener('click', () => { step = 1; render(); });
        body.querySelector('[data-sw="seePlans"]').addEventListener('click', () => { step = 3; render(); });
        dialog.appendChild(body);
        return;
      }

      // Stage 3 Step 3 + Stage 4 Personalized Plan Selection
      const completedTasks = status?.profile?.completedTasksCount || 0;
      const body = document.createElement('div');
      body.className = 'sw-body gb-enter';

      const triggerBannerText = resolveTriggerBannerText(triggerFeature, locale, i18n);
      if (triggerBannerText) {
        const featBanner = document.createElement('div');
        featBanner.className = 'sw-feature-banner';
        featBanner.dataset.triggerFeature = triggerFeature;
        featBanner.setAttribute?.('data-trigger-feature', triggerFeature);
        featBanner.innerHTML = `<span class="sw-feature-banner-dot" aria-hidden="true"></span><span></span>`;
        featBanner.querySelector('span:last-child').textContent = triggerBannerText;
        body.appendChild(featBanner);
      }

      if (completedTasks > 0 || savedGoal) {
        const pers = document.createElement('p');
        pers.className = 'sw-personalized';
        pers.textContent = t('personalizedHeader', {
          goal: getGoalLabel(selectedGoal, locale, i18n),
          tasks: Math.max(1, completedTasks),
        });
        body.appendChild(pers);
      }

      // Currency & Billing Interval Toggles
      const controls = document.createElement('div');
      controls.className = 'sw-toggles';
      controls.innerHTML = `
        <div class="seg-group" data-sw="currToggle">
          <button type="button" class="seg-btn" data-curr="KRW" aria-pressed="${currency === 'KRW'}">${t('currencyKrw')}</button>
          <button type="button" class="seg-btn" data-curr="USD" aria-pressed="${currency === 'USD'}">${t('currencyUsd')}</button>
        </div>
        <div class="seg-group" data-sw="intToggle">
          <button type="button" class="seg-btn" data-int="12" aria-pressed="${interval === 12}">${t('billingCycleAnnual')}</button>
          <button type="button" class="seg-btn" data-int="1" aria-pressed="${interval === 1}">${t('billingCycleMonthly')}</button>
        </div>
      `;
      controls.querySelectorAll('[data-curr]').forEach((b) => {
        b.addEventListener('click', () => { currency = b.dataset.curr; render(); });
      });
      controls.querySelectorAll('[data-int]').forEach((b) => {
        b.addEventListener('click', () => { interval = Number(b.dataset.int); render(); });
      });
      body.appendChild(controls);

      // Stage 1: 7-Day Free Pro Trial Hero Strip (when eligible)
      const signingInLabel = tr('signingInLabel', locale === 'en' ? 'Signing in with Google...' : 'Google 로그인 중...');
      if (status?.trialEligible !== false && !status?.isPaid && !status?.trial) {
        const trialCard = document.createElement('div');
        trialCard.className = 'sw-trial-hero';
        trialCard.innerHTML = `
          <div>
            <strong>${t('trialStartBtn')}</strong>
            <p class="sw-promise">${t('trialPromise')}</p>
          </div>
          <button type="button" class="gb-btn gb-btn-primary" data-sw="startTrial"></button>
        `;
        const trialBtn = trialCard.querySelector('[data-sw="startTrial"]');
        trialBtn.disabled = signingIn || busyAction;
        trialBtn.textContent = signingIn ? signingInLabel : t('trialStartBtn');
        trialBtn.addEventListener('click', runStartTrial);
        body.appendChild(trialCard);
      }

      // Pro & Max Cards
      const grid = document.createElement('div');
      grid.className = 'sw-plan-grid';

      const plans = [
        {
          tier: 'pro',
          name: t('planProName'),
          badge: locale === 'en' ? 'POPULAR' : '추천',
          priceHtml: formatPriceHtml('pro', currency, interval),
          desc: t('planProDesc'),
        },
        {
          tier: 'max',
          name: t('planMaxName'),
          badge: locale === 'en' ? '6 TABS · POWER' : '6탭 · 파워유저',
          priceHtml: formatPriceHtml('max', currency, interval),
          desc: t('planMaxDesc'),
        },
      ];

      const highlightMax = status?.plan === 'pro' && triggerFeature === 'teammates';
      for (const p of plans) {
        const isFeatured = highlightMax ? p.tier === 'max' : p.tier === 'pro';
        const card = document.createElement('div');
        card.className = `sw-plan-card ${isFeatured ? 'sw-plan-featured' : ''}`;
        card.innerHTML = `
          <div class="sw-plan-top">
            <span class="sw-plan-name">${p.name}</span>
            <span class="sw-plan-badge">${p.badge}</span>
          </div>
          <div class="sw-plan-price">${p.priceHtml}</div>
          <p class="sw-plan-desc">${p.desc}</p>
          <button type="button" class="gb-btn ${isFeatured ? 'gb-btn-primary' : 'gb-btn-secondary'} sw-plan-cta"></button>
        `;
        const cta = card.querySelector('.sw-plan-cta');
        cta.disabled = signingIn || busyAction;
        cta.textContent = signingIn
          ? signingInLabel
          : (p.tier === 'max'
            ? (locale === 'en' ? 'Choose Max' : 'Max 시작하기')
            : (locale === 'en' ? 'Choose Pro' : 'Pro 시작하기'));
        cta.addEventListener('click', () => runCheckout(p.tier, interval));
        grid.appendChild(card);
      }
      body.appendChild(grid);

      // Secondary Free 1-Time Extra Credit Packs (anchored below Pro/Max with explicit 3x Pro value comparison)
      if (!status?.isPaid) {
        const topupBox = document.createElement('div');
        topupBox.className = 'sw-free-topup-box';
        const isUsd = currency === 'USD';
        const freeSmallLabel = isUsd
          ? (locale === 'en' ? '$3.99 · 1,500 credits' : '$3.99 · 1,500 크레딧')
          : (locale === 'en' ? '₩5,000 · 1,500 credits' : '5,000원 · 1,500 크레딧');
        const freeLargeLabel = isUsd
          ? (locale === 'en' ? '$7.99 · 3,500 credits' : '$7.99 · 3,500 크레딧')
          : (locale === 'en' ? '₩10,000 · 3,500 credits' : '10,000원 · 3,500 크레딧');

        topupBox.innerHTML = `
          <div class="sw-free-topup-head">
            <span class="sw-free-topup-title"></span>
            <span class="sw-value-compare-badge"></span>
          </div>
          <p class="sw-free-topup-sub"></p>
          <div class="sw-free-topup-actions">
            <button type="button" class="gb-btn gb-btn-sm gb-btn-ghost sw-topup-cta" data-sw-topup="small"></button>
            <button type="button" class="gb-btn gb-btn-sm gb-btn-ghost sw-topup-cta" data-sw-topup="large"></button>
          </div>
        `;
        topupBox.querySelector('.sw-free-topup-title').textContent = tr(
          'freeTopupTitle',
          locale === 'en' ? 'Or buy a one-time Free credit pack' : '구독 없이 1회성 추가 크레딧 충전하기'
        );
        topupBox.querySelector('.sw-value-compare-badge').textContent = tr(
          'freeTopupValueBadge',
          locale === 'en' ? 'Pro gives 3×+ more credits per dollar + all features' : 'Pro 구독이 크레딧당 최대 3배+ 더 알뜰해요'
        );
        topupBox.querySelector('.sw-free-topup-sub').textContent = tr(
          'freeTopupSub',
          locale === 'en'
            ? 'Free packs include 1,500 credits ($3.99) or 3,500 credits ($7.99), while Pro & Max get 4,500 or 9,500 credits at the same price.'
            : '무료 계정은 5,000원(1,500 크레딧) · 10,000원(3,500 크레딧)이 충전되며, Pro·Max 구독자는 같은 가격에 4,500 · 9,500 크레딧을 받아요.'
        );
        const sBtn = topupBox.querySelector('[data-sw-topup="small"]');
        const lBtn = topupBox.querySelector('[data-sw-topup="large"]');
        sBtn.disabled = signingIn || busyAction;
        lBtn.disabled = signingIn || busyAction;
        sBtn.textContent = freeSmallLabel;
        lBtn.textContent = freeLargeLabel;
        sBtn.addEventListener('click', () => runTopupCheckout('small'));
        lBtn.addEventListener('click', () => runTopupCheckout('large'));
        body.appendChild(topupBox);
      }

      if (modalNotice) {
        const noticeEl = document.createElement('div');
        noticeEl.className = 'sw-feature-banner';
        const dotSpan = document.createElement('span');
        dotSpan.className = 'sw-feature-banner-dot';
        dotSpan.setAttribute('aria-hidden', 'true');
        const textSpan = document.createElement('span');
        textSpan.textContent = modalNotice;
        noticeEl.append(dotSpan, textSpan);
        body.appendChild(noticeEl);
      }

      if (modalError) {
        const errEl = document.createElement('p');
        errEl.className = 'yogi-bubble-error';
        errEl.textContent = modalError;
        body.appendChild(errEl);
      }

      const foot = document.createElement('div');
      foot.className = 'sw-foot';
      const goalBtn = document.createElement('button');
      goalBtn.type = 'button';
      goalBtn.className = 'gb-btn gb-btn-sm gb-btn-ghost';
      goalBtn.textContent = `${t('paywallBackBtn')} (${getGoalLabel(selectedGoal, locale, i18n)})`;
      goalBtn.addEventListener('click', () => { step = 1; render(); });
      foot.appendChild(goalBtn);
      body.appendChild(foot);

      dialog.appendChild(body);
    }

    overlay.addEventListener('click', (e) => {
      if (e.target === overlay) attemptClose();
    });
    render();
    return { close: () => overlay.remove() };
  }

  function openRetentionModal({ locale = 'ko', status = null, i18n = global.YogiI18n } = {}) {
    const existing = document.getElementById('yogiRetentionOverlay');
    if (existing) existing.remove();
    const t = (key, vars) => i18n.t(locale, key, vars);
    const tr = (key, fallback, vars) => {
      if (i18n?.t) {
        const val = i18n.t(locale, key, vars);
        if (val && val !== key) return val;
      }
      return fallback;
    };

    const monthlyCredits = status?.monthlyBudgetKrw || status?.usage?.monthly?.limit || status?.usage?.limit || 8900;
    const budget = i18n.formatCredits ? i18n.formatCredits(monthlyCredits) : i18n.formatKrw(monthlyCredits);
    const tabs = status?.maxConcurrentTasks || 2;
    const historyCount = status?.profile?.savedConversationsCount || 0;

    const overlay = document.createElement('div');
    overlay.id = 'yogiRetentionOverlay';
    overlay.className = 'sw-overlay gb-root';
    overlay.innerHTML = `
      <div class="sw-modal sw-modal-sm gb-enter">
        <div class="sw-head">
          <h3 class="sw-title"></h3>
          <button type="button" class="gb-icon-btn" data-ret="close">×</button>
        </div>
        <p class="sw-sub" style="margin:8px 0 16px"></p>
        <div class="sw-exit-actions">
          <button type="button" class="gb-btn gb-btn-primary" data-ret="keep"></button>
          <button type="button" class="gb-btn gb-btn-ghost" data-ret="proceed"></button>
        </div>
        <p class="yogi-bubble-error" data-ret="err" hidden style="margin-top:10px"></p>
      </div>
    `;
    overlay.querySelector('.sw-title').textContent = t('cancelRetentionTitle');
    overlay.querySelector('.sw-sub').textContent = t('cancelRetentionBody', {
      budget,
      tabs,
      history: historyCount,
    });
    overlay.querySelector('[data-ret="keep"]').textContent = t('cancelKeepBtn');
    const proceed = overlay.querySelector('[data-ret="proceed"]');
    const errEl = overlay.querySelector('[data-ret="err"]');
    proceed.textContent = t('cancelProceedBtn');
    proceed.addEventListener('click', async () => {
      if (proceed.disabled) return;
      proceed.disabled = true;
      proceed.textContent = tr(
        'billingPortalOpening',
        locale === 'en' ? 'Opening billing portal...' : '구독 관리 페이지 여는 중...'
      );
      if (errEl) errEl.hidden = true;
      try {
        const resp = await global.chrome.runtime.sendMessage({ type: 'YOGI_OPEN_BILLING_PORTAL' });
        if (!resp?.ok || !resp.data?.url) {
          throw new Error(resp?.error || tr(
            'billingPortalErr',
            locale === 'en' ? 'Could not open billing portal.' : '구독 관리 페이지를 열지 못했어요.'
          ));
        }
        global.chrome.tabs.create({ url: resp.data.url });
        overlay.remove();
      } catch (err) {
        proceed.disabled = false;
        proceed.textContent = t('cancelProceedBtn');
        if (errEl) {
          errEl.textContent = err?.message || tr(
            'billingPortalErr',
            locale === 'en' ? 'Could not open billing portal.' : '구독 관리 페이지를 열지 못했어요.'
          );
          errEl.hidden = false;
        }
      }
    });

    overlay.querySelector('[data-ret="close"]').addEventListener('click', () => overlay.remove());
    overlay.querySelector('[data-ret="keep"]').addEventListener('click', () => overlay.remove());
    overlay.addEventListener('click', (e) => { if (e.target === overlay) overlay.remove(); });
    document.body.appendChild(overlay);
  }

  function openCycleSwitchConfirmModal({
    locale = 'ko',
    tier = 'pro',
    targetMonths = 12,
    currency = 'KRW',
    i18n = global.YogiI18n,
    onConfirmed = null,
  } = {}) {
    const existing = document.getElementById('yogiCycleSwitchOverlay');
    if (existing) existing.remove();
    const tr = (key, fallback, vars) => {
      if (i18n?.t) {
        const val = i18n.t(locale, key, vars);
        if (val && val !== key) return val;
      }
      return fallback;
    };

    const overlay = document.createElement('div');
    overlay.id = 'yogiCycleSwitchOverlay';
    overlay.className = 'sw-overlay gb-root';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.innerHTML = `
      <div class="sw-modal sw-modal-sm gb-enter">
        <div class="sw-head">
          <h3 class="sw-title"></h3>
          <button type="button" class="gb-icon-btn" data-cs="close" aria-label="Close">×</button>
        </div>
        <p class="sw-sub" style="margin:8px 0 12px"></p>
        <label class="sw-cycle-check-row" style="display:flex;align-items:flex-start;gap:9px;margin:0 0 16px;font-size:12.5px;line-height:1.45;cursor:pointer">
          <input type="checkbox" id="yogiCycleSwitchCheckbox" data-cs="confirmCheck" style="margin-top:3px;flex:none">
          <span data-cs="checkLabel"></span>
        </label>
        <div class="sw-exit-actions">
          <button type="button" class="gb-btn gb-btn-ghost" data-cs="cancel"></button>
          <button type="button" class="gb-btn gb-btn-primary" data-cs="confirm" disabled></button>
        </div>
        <p class="yogi-bubble-error" data-cs="err" hidden style="margin-top:10px"></p>
      </div>
    `;

    overlay.querySelector('.sw-title').textContent = tr(
      'billingCycleModalTitle',
      locale === 'en' ? 'Confirm Billing Cycle Switch' : '결제 주기 전환 확인'
    );
    overlay.querySelector('.sw-sub').textContent = tr(
      'billingCycleModalBody',
      locale === 'en'
        ? 'Starting a new cycle before canceling your existing subscription may run both cycles at once and double-charge you. Have you canceled the current subscription first?'
        : '기존 월간/연간 구독을 해지하지 않은 채 새 주기를 시작하면 두 구독이 함께 유지되어 중복 결제될 수 있어요. 기존 구독을 먼저 해지하셨나요?'
    );
    overlay.querySelector('[data-cs="checkLabel"]').textContent = tr(
      'billingCycleModalCheck',
      locale === 'en'
        ? 'I have canceled the current cycle or understand the double-charge notice.'
        : '기존 구독을 해지했거나 중복 청구 유의사항을 확인했어요.'
    );
    const cancelBtn = overlay.querySelector('[data-cs="cancel"]');
    const confirmBtn = overlay.querySelector('[data-cs="confirm"]');
    const checkbox = overlay.querySelector('[data-cs="confirmCheck"]');
    const errEl = overlay.querySelector('[data-cs="err"]');

    cancelBtn.textContent = tr('billingCycleModalCancel', locale === 'en' ? 'Cancel' : '돌아가기');
    confirmBtn.textContent = tr('billingCycleModalConfirm', locale === 'en' ? 'Continue to Checkout' : '새 주기 결제 진행');

    checkbox.addEventListener('change', () => {
      confirmBtn.disabled = !checkbox.checked;
    });

    confirmBtn.addEventListener('click', async () => {
      if (!checkbox.checked || confirmBtn.disabled) return;
      confirmBtn.disabled = true;
      if (errEl) errEl.hidden = true;
      try {
        if (typeof onConfirmed === 'function') {
          await onConfirmed();
          overlay.remove();
          return;
        }
        const resp = await global.chrome.runtime.sendMessage({
          type: 'YOGI_START_CHECKOUT',
          tier,
          months: targetMonths,
          currency,
          allowCycleSwitch: true,
        });
        if (!resp?.ok || !resp.data?.url) {
          throw new Error(resp?.error || (locale === 'en' ? 'Could not open checkout.' : '결제 페이지를 열지 못했어요.'));
        }
        global.chrome.tabs.create({ url: resp.data.url });
        overlay.remove();
      } catch (err) {
        confirmBtn.disabled = !checkbox.checked;
        if (errEl) {
          errEl.textContent = err?.message || (locale === 'en' ? 'Checkout unavailable right now.' : '결제 페이지를 열지 못했어요.');
          errEl.hidden = false;
        }
      }
    });

    overlay.querySelector('[data-cs="close"]').addEventListener('click', () => overlay.remove());
    cancelBtn.addEventListener('click', () => overlay.remove());
    overlay.addEventListener('click', (e) => { if (e.target === overlay) overlay.remove(); });
    document.body.appendChild(overlay);
    return { close: () => overlay.remove() };
  }

  global.YogiPaywall = Object.freeze({
    shouldShowTrialExpiryBanner,
    renderTrialExpiryBanner,
    shouldShowLegacyProUpgradeBanner,
    renderLegacyProUpgradeBanner,
    openPaywallModal,
    openRetentionModal,
    openCycleSwitchConfirmModal,
    getGoalLabel,
  });
})(globalThis);
