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
    let interval = 1; // Monthly default with highlighted Annual switch & discount badge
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

      // Currency & Billing Interval Toggles (Monthly default + visually highlighted Annual switch)
      const monthlyLabel = tr('billingCycleMonthly', locale === 'en' ? 'Monthly' : '월간');
      const annualShortLabel = locale === 'en' ? 'Annual' : '연간';
      const annualBadgeLabel = locale === 'en' ? '2 mo free · 17% off' : '2개월 무료 · 17% 할인';
      const controls = document.createElement('div');
      controls.className = 'sw-toggles';
      controls.innerHTML = `
        <div class="seg-group" data-sw="currToggle">
          <button type="button" class="seg-btn" data-curr="KRW" aria-pressed="${currency === 'KRW'}">${t('currencyKrw')}</button>
          <button type="button" class="seg-btn" data-curr="USD" aria-pressed="${currency === 'USD'}">${t('currencyUsd')}</button>
        </div>
        <div class="seg-group" data-sw="intToggle">
          <button type="button" class="seg-btn" data-int="1" aria-pressed="${interval === 1}">${monthlyLabel}</button>
          <button type="button" class="seg-btn seg-btn-annual-highlight" data-int="12" aria-pressed="${interval === 12}">
            <span>${annualShortLabel}</span>
            <span class="pk-discount-badge">${annualBadgeLabel}</span>
          </button>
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

  function classifyQuotaPeriod({
    reason = '',
    code = '',
    usagePeriod = '',
    limitingBucket = '',
  } = {}) {
    const normReason = String(reason || '').toLowerCase();
    const normCode = String(code || '').toLowerCase();
    const normPeriod = String(usagePeriod || '').toLowerCase();
    const normBucket = String(limitingBucket || '').toLowerCase();
    const isMonthlyLimit =
      normReason === 'monthly_limit' ||
      normCode === 'monthly_limit' ||
      normPeriod === 'month' ||
      normBucket === 'month';
    const isWeeklyLimit = !isMonthlyLimit && (
      normReason === 'weekly_limit' ||
      normCode === 'weekly_limit' ||
      normPeriod === 'week' ||
      normBucket === 'week'
    );
    const effectivePeriod = isMonthlyLimit ? 'month' : (isWeeklyLimit ? 'week' : 'allowance');
    const effectiveReason = isMonthlyLimit
      ? 'monthly_limit'
      : (isWeeklyLimit ? 'weekly_limit' : (reason || code || 'quota_exhausted'));
    return {
      isMonthlyLimit,
      isWeeklyLimit,
      effectivePeriod,
      effectiveReason,
    };
  }

  function openQuotaExhaustedModal({
    status = null,
    reason = '',
    code = '',
    usagePeriod = '',
    limitingBucket = '',
    resetsAt = '',
    weeklyResetsAt = '',
    monthlyResetsAt = '',
    message = '',
    locale = null,
    i18n = global.YogiI18n,
    onSignIn = null,
    onSubscribed = null,
    onTopupStarted = null,
    onClose = null,
  } = {}) {
    const existing = document.getElementById('yogiQuotaExhaustedOverlay');
    if (existing) existing.remove();

    const loc = locale === 'en' || locale === 'ko'
      ? locale
      : (/^en\b/i.test(global.document?.documentElement?.lang || '') ? 'en' : 'ko');
    const isEn = loc === 'en';
    const tr = (key, fallback, vars) => {
      if (i18n?.t) {
        const val = i18n.t(loc, key, vars);
        if (val && val !== key) return val;
      }
      let out = fallback;
      if (vars && typeof vars === 'object') {
        for (const [k, v] of Object.entries(vars)) {
          out = out.replaceAll(`{${k}}`, String(v));
        }
      }
      return out;
    };

    const { isMonthlyLimit, isWeeklyLimit, effectivePeriod } = classifyQuotaPeriod({
      reason,
      code,
      usagePeriod,
      limitingBucket,
    });
    const effectiveResetsAt = isWeeklyLimit
      ? (weeklyResetsAt || resetsAt || status?.usage?.weekly?.resetsAt || status?.usage?.resetsAt || '')
      : (isMonthlyLimit
        ? (monthlyResetsAt || resetsAt || status?.usage?.monthly?.resetsAt || status?.usage?.resetsAt || '')
        : (resetsAt || status?.usage?.resetsAt || ''));
    const formattedReset = effectiveResetsAt
      ? (i18n?.formatResetDate?.(effectiveResetsAt, loc) || String(effectiveResetsAt).slice(0, 16))
      : '';

    let liveStatus = status;
    let currency = liveStatus?.currency === 'USD'
      ? 'USD'
      : (liveStatus?.currency === 'KRW' ? 'KRW' : (isEn ? 'USD' : 'KRW'));
    let interval = 1; // Monthly default
    let busy = false;
    let modalError = '';

    function resolveVariant(st) {
      if (!st || st.state !== 'signed_in') return 'signed_out';
      if (st.plan === 'max' && st.isPaid && !st.trial) return 'paid_max';
      if (st.plan === 'pro' && st.isPaid && !st.trial) return 'paid_pro';
      return 'free_or_trial';
    }

    const overlay = document.createElement('div');
    overlay.id = 'yogiQuotaExhaustedOverlay';
    overlay.className = 'sw-overlay gb-root';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');

    const dialog = document.createElement('div');
    dialog.className = 'sw-modal sw-quota-modal gb-enter';
    overlay.appendChild(dialog);
    document.body.appendChild(overlay);

    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault?.();
        closeModal();
      }
    };
    global.addEventListener?.('keydown', onKeyDown, true);

    function closeModal() {
      global.removeEventListener?.('keydown', onKeyDown, true);
      overlay.remove();
      onClose?.();
    }

    function formatQuotaPriceHtml(tier, curr, months) {
      const badge = isEn ? '2 mo free · 17% off' : '2개월 무료 · 17% 할인';
      if (curr === 'USD') {
        if (months === 12) {
          return tier === 'max'
            ? `<s class="sw-price-orig">$191.88</s> <span class="sw-price-now">$159.90/yr</span> <span class="sw-discount-pill">${badge}</span>`
            : `<s class="sw-price-orig">$95.88</s> <span class="sw-price-now">$79.90/yr</span> <span class="sw-discount-pill">${badge}</span>`;
        }
        return tier === 'max' ? '$15.99 / mo' : '$7.99 / mo';
      }
      if (months === 12) {
        const unit = isEn ? 'yr' : '년';
        return tier === 'max'
          ? `<s class="sw-price-orig">₩238,800</s> <span class="sw-price-now">₩199,000/${unit}</span> <span class="sw-discount-pill">${badge}</span>`
          : `<s class="sw-price-orig">₩118,800</s> <span class="sw-price-now">₩99,000/${unit}</span> <span class="sw-discount-pill">${badge}</span>`;
      }
      if (tier === 'max') return isEn ? '₩19,900/mo' : '월 19,900원';
      return isEn ? '₩9,900/mo' : '월 9,900원';
    }

    async function handleSignIn() {
      if (busy) return;
      busy = true;
      modalError = '';
      render();
      try {
        if (typeof onSignIn === 'function') {
          const maybeStatus = await onSignIn();
          if (maybeStatus && maybeStatus.state === 'signed_in') {
            liveStatus = maybeStatus;
            busy = false;
            render();
            return;
          }
          closeModal();
          return;
        }
        const resp = await global.chrome?.runtime?.sendMessage?.({ type: 'YOGI_SIGN_IN' });
        if (!resp?.ok) {
          throw new Error(resp?.error || (isEn ? 'Sign-in cancelled. Try again anytime.' : '로그인이 취소되었어요. 다시 시도해 주세요.'));
        }
        let fresh = resp.data || null;
        try {
          const stResp = await global.chrome?.runtime?.sendMessage?.({ type: 'YOGI_GET_STATUS' });
          if (stResp?.ok && stResp.data) fresh = stResp.data;
        } catch {}
        if (fresh?.state === 'signed_in') {
          liveStatus = fresh;
          closeModal();
          return;
        }
        closeModal();
      } catch (err) {
        modalError = err?.message || (isEn ? 'Could not sign in right now.' : '로그인을 완료하지 못했어요.');
      } finally {
        busy = false;
        if (overlay.isConnected) render();
      }
    }

    async function handleStartTrial() {
      if (busy) return;
      busy = true;
      modalError = '';
      render();
      try {
        const resp = await global.chrome?.runtime?.sendMessage?.({
          type: 'YOGI_START_TRIAL',
          tier: 'pro',
          days: 7,
          tasks: 30,
        });
        if (!resp?.ok) {
          throw new Error(resp?.error || (isEn ? 'Could not start free trial.' : '무료 체험을 시작하지 못했어요.'));
        }
        onSubscribed?.({ tier: 'pro', trial: true });
        closeModal();
      } catch (err) {
        modalError = err?.message || (isEn ? 'Could not start free trial.' : '무료 체험을 시작하지 못했어요.');
      } finally {
        busy = false;
        if (overlay.isConnected) render();
      }
    }

    async function handleSubscriptionCheckout(tier, months) {
      if (busy) return;
      busy = true;
      modalError = '';
      render();
      try {
        const resp = await global.chrome?.runtime?.sendMessage?.({
          type: 'YOGI_START_CHECKOUT',
          tier,
          months,
          currency,
        });
        if (!resp?.ok || !resp.data?.url) {
          throw new Error(resp?.error || (isEn ? 'Could not open checkout.' : '결제 페이지를 열지 못했어요.'));
        }
        global.chrome?.tabs?.create?.({ url: resp.data.url });
        onSubscribed?.({ tier, months, currency, url: resp.data.url });
        closeModal();
      } catch (err) {
        modalError = err?.message || (isEn ? 'Checkout unavailable right now.' : '결제 페이지를 열지 못했어요.');
      } finally {
        busy = false;
        if (overlay.isConnected) render();
      }
    }

    async function handleTopupCheckout(packSize) {
      if (busy) return;
      busy = true;
      modalError = '';
      render();
      try {
        const resp = await global.chrome?.runtime?.sendMessage?.({
          type: 'YOGI_START_TOPUP_CHECKOUT',
          packSize,
          currency,
        });
        if (!resp?.ok || !resp.data?.url) {
          throw new Error(resp?.error || (isEn ? 'Could not open credit pack checkout.' : '추가 크레딧 결제 페이지를 열지 못했어요.'));
        }
        global.chrome?.tabs?.create?.({ url: resp.data.url });
        onTopupStarted?.({ packSize, currency, url: resp.data.url });
        closeModal();
      } catch (err) {
        modalError = err?.message || (isEn ? 'Could not open credit pack checkout.' : '추가 크레딧 결제 페이지를 열지 못했어요.');
      } finally {
        busy = false;
        if (overlay.isConnected) render();
      }
    }

    function buildCurrencyToggle() {
      const currGroup = document.createElement('div');
      currGroup.className = 'seg-group';
      currGroup.dataset.qe = 'currToggle';
      currGroup.innerHTML = `
        <button type="button" class="seg-btn" data-curr="KRW" aria-pressed="${currency === 'KRW'}">${tr('currencyKrw', '한국 원화 (₩)')}</button>
        <button type="button" class="seg-btn" data-curr="USD" aria-pressed="${currency === 'USD'}">${tr('currencyUsd', 'Global USD ($)')}</button>
      `;
      currGroup.querySelectorAll('[data-curr]').forEach((btn) => {
        btn.addEventListener('click', () => {
          currency = btn.dataset.curr;
          render();
        });
      });
      return currGroup;
    }

    function buildPaidTopupCards() {
      const isUsd = currency === 'USD';
      const grid = document.createElement('div');
      grid.className = 'sw-quota-topup-grid';
      const packs = [
        {
          size: 'small',
          credits: '4,500 cr',
          price: isUsd ? '$3.99' : '5,000원',
          badge: isEn ? 'Rollover' : '이월 가능',
          featured: false,
        },
        {
          size: 'large',
          credits: '9,500 cr',
          price: isUsd ? '$7.99' : '10,000원',
          badge: isEn ? 'Best value' : '가장 알뜰',
          featured: true,
        },
      ];
      for (const pk of packs) {
        const card = document.createElement('div');
        card.className = `sw-quota-topup-card ${pk.featured ? 'sw-plan-featured' : ''}`;
        card.innerHTML = `
          <div class="sw-plan-top">
            <span class="sw-plan-name">${pk.credits}</span>
            <span class="sw-plan-badge">${pk.badge}</span>
          </div>
          <div class="sw-plan-price">${pk.price}</div>
          <p class="sw-plan-desc">${isEn ? 'One-time extra credits added instantly.' : '결제 즉시 계정에 추가되는 1회성 크레딧이에요.'}</p>
          <button type="button" class="gb-btn ${pk.featured ? 'gb-btn-primary' : 'gb-btn-secondary'} sw-plan-cta" data-qe-topup="${pk.size}"></button>
        `;
        const btn = card.querySelector(`[data-qe-topup="${pk.size}"]`);
        btn.disabled = busy;
        btn.textContent = isEn ? `Add ${pk.credits}` : `${pk.credits} 충전하기`;
        btn.addEventListener('click', () => handleTopupCheckout(pk.size));
        grid.appendChild(card);
      }
      return grid;
    }

    function render() {
      const variant = resolveVariant(liveStatus);
      overlay.dataset.quotaVariant = variant;
      overlay.setAttribute?.('data-quota-variant', variant);
      overlay.dataset.usagePeriod = effectivePeriod;
      overlay.setAttribute?.('data-usage-period', effectivePeriod);
      dialog.dataset.quotaVariant = variant;
      dialog.setAttribute?.('data-quota-variant', variant);
      dialog.dataset.usagePeriod = effectivePeriod;
      dialog.setAttribute?.('data-usage-period', effectivePeriod);
      dialog.className = `sw-modal sw-quota-modal ${variant === 'signed_out' ? 'sw-modal-sm' : ''} gb-enter`;
      dialog.innerHTML = '';

      let headline = '';
      if (variant === 'signed_out') {
        headline = isEn ? 'Sign in to keep going' : '계속하려면 로그인해 주세요';
      } else if (isWeeklyLimit) {
        headline = isEn
          ? "You've reached this week's usage limit"
          : '이번 주 사용량을 모두 사용했어요';
      } else if (isMonthlyLimit) {
        headline = isEn
          ? "You've reached this month's usage limit"
          : '이번 달 사용량을 모두 사용했어요';
      } else if (variant === 'paid_pro') {
        headline = isEn ? "You've used your Pro allowance" : 'Pro 사용량을 모두 사용했어요';
      } else if (variant === 'paid_max') {
        headline = isEn ? "You've used your Max allowance" : 'Max 사용량을 모두 사용했어요';
      } else {
        headline = isEn
          ? "You've used your allowance — subscribe to keep going"
          : '이번 사용량을 모두 썼어요 · 계속하려면 플랜을 시작하세요';
      }

      const head = document.createElement('div');
      head.className = 'sw-head';
      const titleEl = document.createElement('h3');
      titleEl.className = 'sw-title';
      titleEl.textContent = headline;
      const closeBtn = document.createElement('button');
      closeBtn.type = 'button';
      closeBtn.className = 'gb-icon-btn';
      closeBtn.dataset.qe = 'close';
      closeBtn.setAttribute('aria-label', isEn ? 'Close' : '닫기');
      closeBtn.textContent = '×';
      closeBtn.addEventListener('click', closeModal);
      head.append(titleEl, closeBtn);
      dialog.appendChild(head);

      const body = document.createElement('div');
      body.className = 'sw-body';

      if (variant === 'signed_out') {
        const sub = document.createElement('p');
        sub.className = 'sw-sub';
        sub.textContent = isEn
          ? 'Sign in with Google to save your progress and continue using Yogi.'
          : 'Google 계정으로 시작하면 바로 요기를 이어서 사용할 수 있어요.';
        const actions = document.createElement('div');
        actions.className = 'sw-quota-signin-actions';
        const signInBtn = document.createElement('button');
        signInBtn.type = 'button';
        signInBtn.className = 'gb-btn gb-btn-primary sw-plan-cta';
        signInBtn.dataset.qe = 'signIn';
        signInBtn.disabled = busy;
        signInBtn.textContent = busy
          ? (isEn ? 'Signing in...' : '로그인 중...')
          : (isEn ? 'Sign in with Google' : 'Google로 시작하기');
        signInBtn.addEventListener('click', handleSignIn);
        actions.appendChild(signInBtn);
        body.append(sub, actions);
      } else if (variant === 'paid_pro' || variant === 'paid_max') {
        const sub = document.createElement('p');
        sub.className = 'sw-sub';
        if (isWeeklyLimit) {
          const resetBit = formattedReset
            ? (isEn ? `Next reset: ${formattedReset} · No automatic overage.` : `다음 초기화: ${formattedReset} · 자동 초과 요금 없음.`)
            : (isEn ? 'Resets automatically next week · No automatic overage.' : '다음 주에 자동으로 초기화돼요 · 자동 초과 요금 없음.');
          sub.textContent = `${resetBit} ${isEn ? 'Keep going now without waiting.' : '기다리지 않고 이어서 사용할 수 있어요.'}`;
        } else if (isMonthlyLimit) {
          const resetBit = formattedReset
            ? (isEn ? `Next reset: ${formattedReset} · No automatic overage.` : `다음 초기화: ${formattedReset} · 자동 초과 요금 없음.`)
            : (isEn ? 'Resets next billing cycle · No automatic overage.' : '다음 결제 주기에 초기화돼요 · 자동 초과 요금 없음.');
          sub.textContent = `${resetBit} ${isEn ? 'Add a one-time rollover pack or upgrade to continue right away.' : '기다리지 않고 추가 크레딧 팩이나 업그레이드로 바로 이어가세요.'}`;
        } else {
          sub.textContent = message || (variant === 'paid_pro'
            ? (isEn
              ? 'Top up rollover credits in one click or upgrade to Max for higher headroom and 6 parallel tabs.'
              : '기다리지 않고 추가 크레딧을 충전하거나 Max(동시 6탭)로 업그레이드해 이어서 작업하세요.')
            : (isEn
              ? 'Add a one-time rollover extra credit pack to continue right away.'
              : '1회성 추가 크레딧 팩을 충전하면 기다리지 않고 바로 이어서 사용할 수 있어요.'));
        }

        const toggles = document.createElement('div');
        toggles.className = 'sw-toggles';
        toggles.appendChild(buildCurrencyToggle());

        body.append(sub, toggles, buildPaidTopupCards());

        if (variant === 'paid_pro') {
          const upgradeBar = document.createElement('div');
          upgradeBar.className = 'sw-quota-upgrade-bar';
          const upgradeHeadline = isWeeklyLimit
            ? (isEn ? 'Want more weekly headroom without waiting?' : '매주 더 넉넉하게 사용하고 싶으신가요?')
            : (isEn ? 'Want higher headroom for longer runs?' : '더 넉넉한 사용량이 필요하신가요?');
          const upgradeSub = isWeeklyLimit
            ? (isEn ? '2×+ weekly headroom · 6 parallel tabs' : '주간 한도 2배+ · 동시 6탭')
            : (isEn ? 'Higher headroom · 6 parallel tabs' : '더 넉넉한 한도 · 동시 6탭');
          upgradeBar.innerHTML = `
            <div class="sw-quota-upgrade-copy">
              <strong>${upgradeHeadline}</strong>
              <span>${upgradeSub}</span>
            </div>
            <button type="button" class="gb-btn gb-btn-secondary" data-qe-upgrade="max"></button>
          `;
          const upBtn = upgradeBar.querySelector('[data-qe-upgrade="max"]');
          upBtn.disabled = busy;
          upBtn.textContent = isEn
            ? 'Upgrade to Max (6 parallel tabs)'
            : 'Max로 업그레이드 (동시 6탭)';
          upBtn.addEventListener('click', () => handleSubscriptionCheckout('max', 1));
          body.appendChild(upgradeBar);
        }
      } else {
        // Free / Expired Trial: Pro & Max subscription cards (Monthly default + highlighted Annual) + optional 7-day trial + secondary free_s/free_l packs
        const monthlyLabel = tr('billingCycleMonthly', isEn ? 'Monthly' : '월간');
        const annualShortLabel = isEn ? 'Annual' : '연간';
        const annualBadgeLabel = isEn ? '2 mo free · 17% off' : '2개월 무료 · 17% 할인';

        const toggles = document.createElement('div');
        toggles.className = 'sw-toggles';
        toggles.appendChild(buildCurrencyToggle());

        const intGroup = document.createElement('div');
        intGroup.className = 'seg-group';
        intGroup.dataset.qe = 'intToggle';
        intGroup.innerHTML = `
          <button type="button" class="seg-btn" data-int="1" aria-pressed="${interval === 1}">${monthlyLabel}</button>
          <button type="button" class="seg-btn seg-btn-annual-highlight" data-int="12" aria-pressed="${interval === 12}">
            <span>${annualShortLabel}</span>
            <span class="pk-discount-badge">${annualBadgeLabel}</span>
          </button>
        `;
        intGroup.querySelectorAll('[data-int]').forEach((btn) => {
          btn.addEventListener('click', () => {
            interval = Number(btn.dataset.int);
            render();
          });
        });
        toggles.appendChild(intGroup);
        body.appendChild(toggles);

        if (liveStatus?.trialEligible === true && !liveStatus?.trial) {
          const trialStrip = document.createElement('div');
          trialStrip.className = 'sw-trial-hero';
          trialStrip.innerHTML = `
            <div>
              <strong>${tr('trialStartBtn', isEn ? 'Try Pro free for 7 days' : '7일 무료로 Pro 체험하기')}</strong>
              <p class="sw-promise">${tr('trialPromise', isEn ? 'Cancel anytime before trial ends.' : '체험 종료 전 언제든 무료로 돌아갈 수 있어요.')}</p>
            </div>
            <button type="button" class="gb-btn gb-btn-primary" data-qe="startTrial"></button>
          `;
          const trialBtn = trialStrip.querySelector('[data-qe="startTrial"]');
          trialBtn.disabled = busy;
          trialBtn.textContent = tr('trialStartBtn', isEn ? 'Start 7-day free trial' : '7일 무료 체험 시작');
          trialBtn.addEventListener('click', handleStartTrial);
          body.appendChild(trialStrip);
        }

        const planGrid = document.createElement('div');
        planGrid.className = 'sw-plan-grid';
        const plans = [
          {
            tier: 'pro',
            name: tr('planProName', 'Pro'),
            badge: isEn ? 'POPULAR' : '추천',
            desc: tr('planProDesc', isEn ? '8,900 cr/mo · 2 parallel tabs · Custom pet' : '월 8,900 크레딧 · 동시 2탭 · 커스텀 펫'),
            featured: true,
          },
          {
            tier: 'max',
            name: tr('planMaxName', 'Max'),
            badge: isEn ? '6 TABS · POWER' : '6탭 · 파워유저',
            desc: tr('planMaxDesc', isEn ? '18,900 cr/mo · 6 parallel tabs · Extended limits' : '월 18,900 크레딧 · 동시 6탭 · 넉넉한 한도'),
            featured: false,
          },
        ];
        for (const p of plans) {
          const card = document.createElement('div');
          card.className = `sw-plan-card ${p.featured ? 'sw-plan-featured' : ''}`;
          card.dataset.qePlan = p.tier;
          card.innerHTML = `
            <div class="sw-plan-top">
              <span class="sw-plan-name">${p.name}</span>
              <span class="sw-plan-badge">${p.badge}</span>
            </div>
            <div class="sw-plan-price">${formatQuotaPriceHtml(p.tier, currency, interval)}</div>
            <p class="sw-plan-desc">${p.desc}</p>
            <button type="button" class="gb-btn ${p.featured ? 'gb-btn-primary' : 'gb-btn-secondary'} sw-plan-cta" data-qe-checkout="${p.tier}"></button>
          `;
          const cta = card.querySelector(`[data-qe-checkout="${p.tier}"]`);
          cta.disabled = busy;
          cta.textContent = p.tier === 'max'
            ? (isEn ? 'Choose Max' : 'Max 시작하기')
            : (isEn ? 'Choose Pro' : 'Pro 시작하기');
          cta.addEventListener('click', () => handleSubscriptionCheckout(p.tier, interval));
          planGrid.appendChild(card);
        }
        body.appendChild(planGrid);

        // Compact secondary 1-time extra credit packs (free_s / free_l)
        const isUsd = currency === 'USD';
        const topupBox = document.createElement('div');
        topupBox.className = 'sw-free-topup-box';
        topupBox.innerHTML = `
          <div class="sw-free-topup-head">
            <span class="sw-free-topup-title">${isEn ? 'Or grab a 1-time extra credit pack' : '구독 없이 1회성 추가 크레딧만 충전하기'}</span>
          </div>
          <div class="sw-free-topup-actions">
            <button type="button" class="gb-btn gb-btn-sm gb-btn-ghost sw-topup-cta" data-qe-topup="small" data-pack="free_s">${isUsd ? '$3.99 · 1,500 cr' : '5,000원 · 1,500 cr'}</button>
            <button type="button" class="gb-btn gb-btn-sm gb-btn-ghost sw-topup-cta" data-qe-topup="large" data-pack="free_l">${isUsd ? '$7.99 · 3,500 cr' : '10,000원 · 3,500 cr'}</button>
          </div>
        `;
        const sBtn = topupBox.querySelector('[data-qe-topup="small"]');
        const lBtn = topupBox.querySelector('[data-qe-topup="large"]');
        sBtn.disabled = busy;
        lBtn.disabled = busy;
        sBtn.addEventListener('click', () => handleTopupCheckout('small'));
        lBtn.addEventListener('click', () => handleTopupCheckout('large'));
        body.appendChild(topupBox);
      }

      if (modalError) {
        const errEl = document.createElement('p');
        errEl.className = 'yogi-bubble-error';
        errEl.textContent = modalError;
        body.appendChild(errEl);
      }

      dialog.appendChild(body);
    }

    overlay.addEventListener('click', (e) => {
      if (e.target === overlay) closeModal();
    });

    render();
    return {
      close: closeModal,
      overlay,
      getVariant: () => resolveVariant(liveStatus),
    };
  }

  global.YogiPaywall = Object.freeze({
    classifyQuotaPeriod,
    shouldShowTrialExpiryBanner,
    renderTrialExpiryBanner,
    shouldShowLegacyProUpgradeBanner,
    renderLegacyProUpgradeBanner,
    openPaywallModal,
    openQuotaExhaustedModal,
    openRetentionModal,
    openCycleSwitchConfirmModal,
    getGoalLabel,
  });
})(globalThis);
