// Lightweight Grok-Bot `?` Info Popover system (v2.7.0).
// Works in Side Panel, Settings, and Node VM unit test sandboxes.
(function initYogiInfoPopover(global) {
  const DEFAULT_INFO_COPY = Object.freeze({
    turboMode: Object.freeze({
      ko: {
        title: '터보 모드',
        body: '전송·결제·삭제·저장된 로그인 입력을 중간 확인 카드 없이 바로 실행해요. 웹 주소 안전 확인은 항상 유지돼요.',
      },
      en: {
        title: 'Turbo Mode',
        body: 'Runs sends, checkouts, deletions, and saved Vault fills immediately without confirmation cards while keeping web URL checks active.',
      },
    }),
    actionMode: Object.freeze({
      ko: {
        title: '동작 방식',
        body: '자동 실행은 안전한 탐색을 바로 진행하고, 매번 물어보기는 수정 전마다 확인을 받으며, 안내만은 클릭 없이 화면에 표시만 해요.',
      },
      en: {
        title: 'Action Mode',
        body: 'Auto acts directly on safe steps, Ask first confirms before modifying actions, and Guide only highlights controls without clicking.',
      },
    }),
    wakeWord: Object.freeze({
      ko: {
        title: '음성 호출 ("요기야")',
        body: '마이크가 켜져 있을 때 "요기야" 또는 "Hey Yogi"라고 말하면 바로 실시간 음성 대화를 시작해요.',
      },
      en: {
        title: 'Wake Word ("Hey Yogi")',
        body: 'Say "Hey Yogi" or "요기야" while listening is active to jump straight into a live voice session.',
      },
    }),
    weeklyCredits: Object.freeze({
      ko: {
        title: '주간·월간 크레딧',
        body: '구독 크레딧은 7일 주기로 균등 배분되어 공정하게 사용할 수 있고, 추가 충전 크레딧은 만료 없이 이월돼요.',
      },
      en: {
        title: 'Weekly & Monthly Credits',
        body: 'Plan credits refresh smoothly on a 7-day cadence alongside your monthly balance. Extra top-up credits roll over without expiring.',
      },
    }),
    vaultEncryption: Object.freeze({
      ko: {
        title: '로컬 암호화 요기 Vault',
        body: '비밀번호는 이 기기 안에서만 WebCrypto AES-GCM으로 암호화해 보관해요. 서버나 AI 대화 기록으로는 절대 전송되지 않아요.',
      },
      en: {
        title: 'Local Encrypted Yogi Vault',
        body: 'Passwords are encrypted strictly on this device with WebCrypto AES-GCM and are never sent to the cloud, AI prompts, or logs.',
      },
    }),
    teammates: Object.freeze({
      ko: {
        title: '요기 팀메이트',
        body: '리서치·쇼핑·작성처럼 역할이 다른 여러 요기를 만들고, 각각 다른 탭에서 동시에 작업을 맡길 수 있어요.',
      },
      en: {
        title: 'Yogi Teammates',
        body: 'Create specialized Yogis for research, shopping, or writing and run tasks in parallel across separate tabs.',
      },
    }),
    cornerLauncher: Object.freeze({
      ko: {
        title: '화면 코너 요기',
        body: '웹페이지 오른쪽 아래에 작게 떠 있어 클릭 한 번으로 사이드 패널을 열거나 닫을 수 있어요.',
      },
      en: {
        title: 'Corner Yogi Launcher',
        body: 'Keeps a small living Yogi at the bottom-right corner of pages to toggle the Side Panel in one click.',
      },
    }),
    billingCycle: Object.freeze({
      ko: {
        title: '결제 주기 변경 (월간 ↔ 연간)',
        body: '연간 결제는 2개월 무료(17% 할인)가 적용돼요. 결제 수단에 따라 포털에서 즉시 전환하거나 기존 구독 해지 후 전환할 수 있어요.',
      },
      en: {
        title: 'Switch Billing Cycle (Monthly ↔ Annual)',
        body: 'Annual billing saves 17% (2 months free). Depending on your billing provider, you can switch directly in the portal or after canceling the current cycle.',
      },
    }),
    subtitles: Object.freeze({
      ko: {
        title: '작업 자막',
        body: '요기가 화면 위에서 어떤 단계를 진행 중인지 상단 자막 배지로 조용히 알려줘요. 드래그해 원하는 위치로 옮길 수 있어요.',
      },
      en: {
        title: 'Action Subtitles',
        body: 'Shows a subtle status pill on the page describing what Yogi is doing. You can drag it anywhere or double-click to reset.',
      },
    }),
    confetti: Object.freeze({
      ko: {
        title: '완료 축하 효과',
        body: '작업이 성공적으로 끝나면 화면에 가벼운 축하 효과를 보여줘요.',
      },
      en: {
        title: 'Completion Celebration',
        body: 'Displays a brief celebratory burst when Yogi finishes a task.',
      },
    }),
    voiceStyle: Object.freeze({
      ko: {
        title: '요기 목소리',
        body: '실시간 음성 대화와 미리듣기에 사용할 요기의 목소리를 선택하세요.',
      },
      en: {
        title: 'Yogi Voice',
        body: 'Pick the voice Yogi uses during live voice sessions and previews.',
      },
    }),
  });

  let activePopover = null;
  let activeTrigger = null;
  let cleanupListeners = null;

  function resolveLocale(explicitLocale) {
    if (explicitLocale === 'en' || explicitLocale === 'ko') return explicitLocale;
    const lang = global.document?.documentElement?.lang
      || global.chrome?.i18n?.getUILanguage?.()
      || global.navigator?.language
      || 'en';
    return /^ko\b/i.test(lang) ? 'ko' : 'en';
  }

  function resolveInfoCopy(triggerEl, infoKey, locale) {
    const loc = resolveLocale(locale);
    const attrTitle = triggerEl?.getAttribute?.('data-info-title');
    const attrBody = triggerEl?.getAttribute?.('data-info-body') || triggerEl?.getAttribute?.('data-info-text');
    const fallbackEntry = DEFAULT_INFO_COPY[infoKey]?.[loc] || DEFAULT_INFO_COPY[infoKey]?.en || null;

    const i18n = global.YogiI18n;
    const i18nTitleKey = `info_${infoKey}_title`;
    const i18nBodyKey = `info_${infoKey}_body`;
    const i18nTitle = i18n?.t?.(loc, i18nTitleKey);
    const i18nBody = i18n?.t?.(loc, i18nBodyKey);
    const directI18n = infoKey ? i18n?.t?.(loc, infoKey) : null;

    const title = attrTitle
      || (i18nTitle && i18nTitle !== i18nTitleKey ? i18nTitle : '')
      || fallbackEntry?.title
      || (loc === 'en' ? 'Details' : '자세히 보기');

    const body = attrBody
      || (i18nBody && i18nBody !== i18nBodyKey ? i18nBody : '')
      || (directI18n && directI18n !== infoKey && !fallbackEntry ? directI18n : '')
      || fallbackEntry?.body
      || '';

    return { title, body };
  }

  function closeAllPopovers() {
    if (typeof cleanupListeners === 'function') {
      try { cleanupListeners(); } catch {}
      cleanupListeners = null;
    }
    if (activeTrigger) {
      activeTrigger.setAttribute?.('aria-expanded', 'false');
      activeTrigger = null;
    }
    if (activePopover) {
      activePopover.remove?.();
      activePopover = null;
    }
  }

  function positionPopover(popoverEl, triggerEl) {
    const doc = global.document;
    if (!popoverEl || !triggerEl || !doc) return;
    const vw = global.innerWidth || doc.documentElement?.clientWidth || 800;
    const vh = global.innerHeight || doc.documentElement?.clientHeight || 600;
    const rect = typeof triggerEl.getBoundingClientRect === 'function'
      ? triggerEl.getBoundingClientRect()
      : { left: 20, top: 20, right: 38, bottom: 38, width: 18, height: 18 };
    const popRect = typeof popoverEl.getBoundingClientRect === 'function'
      ? popoverEl.getBoundingClientRect()
      : { width: 280, height: 120 };
    const popW = Math.max(180, Math.round(popRect.width || 280));
    const popH = Math.max(64, Math.round(popRect.height || 120));

    let left = Math.round(rect.left - popW * 0.5 + (rect.width || 18) * 0.5);
    left = Math.max(8, Math.min(Math.max(8, vw - popW - 8), left));

    let top = Math.round(rect.bottom + 8);
    if (top + popH > vh - 8 && rect.top - popH - 8 >= 8) {
      top = Math.round(rect.top - popH - 8);
    }
    top = Math.max(8, Math.min(Math.max(8, vh - popH - 8), top));

    popoverEl.style.left = `${left}px`;
    popoverEl.style.top = `${top}px`;
  }

  function openInfoPopover(triggerEl, options = {}) {
    const doc = global.document;
    if (!doc || !triggerEl) return null;

    if (activeTrigger === triggerEl && activePopover) {
      closeAllPopovers();
      return null;
    }

    closeAllPopovers();

    const infoKey = options.infoKey || triggerEl.getAttribute?.('data-info-key') || triggerEl.dataset?.infoKey || '';
    const { title, body } = resolveInfoCopy(triggerEl, infoKey, options.locale);
    const popId = `gbInfoPopover_${Date.now()}`;

    const pop = doc.createElement('div');
    pop.id = popId;
    pop.className = 'gb-info-popover';
    pop.setAttribute('role', 'dialog');
    pop.setAttribute('aria-modal', 'false');
    if (infoKey) pop.dataset.infoKey = infoKey;

    const head = doc.createElement('div');
    head.className = 'gb-info-popover-head';
    const titleEl = doc.createElement('h4');
    titleEl.className = 'gb-info-popover-title';
    titleEl.textContent = options.title || title;

    const closeBtn = doc.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'gb-info-popover-close';
    closeBtn.setAttribute('aria-label', resolveLocale(options.locale) === 'en' ? 'Close' : '닫기');
    closeBtn.textContent = '×';
    closeBtn.addEventListener('click', (e) => {
      e.stopPropagation?.();
      closeAllPopovers();
    });

    head.append(titleEl, closeBtn);

    const bodyEl = doc.createElement('p');
    bodyEl.className = 'gb-info-popover-body';
    bodyEl.textContent = options.body || body;

    pop.append(head, bodyEl);
    const mountHost = options.container || doc.body || doc.documentElement;
    mountHost?.appendChild?.(pop);

    activePopover = pop;
    activeTrigger = triggerEl;
    triggerEl.setAttribute?.('aria-expanded', 'true');
    positionPopover(pop, triggerEl);

    const onDocClick = (e) => {
      const t = e?.target;
      if (t && (pop.contains?.(t) || triggerEl.contains?.(t) || t === triggerEl)) return;
      closeAllPopovers();
    };
    const onKeyDown = (e) => {
      if (e?.key === 'Escape') {
        closeAllPopovers();
      }
    };
    const onResize = () => {
      if (activePopover && activeTrigger) positionPopover(activePopover, activeTrigger);
    };

    doc.addEventListener?.('click', onDocClick, true);
    global.addEventListener?.('keydown', onKeyDown, true);
    global.addEventListener?.('resize', onResize);

    cleanupListeners = () => {
      doc.removeEventListener?.('click', onDocClick, true);
      global.removeEventListener?.('keydown', onKeyDown, true);
      global.removeEventListener?.('resize', onResize);
    };

    return pop;
  }

  function mountInfoPopovers(rootEl = global.document, options = {}) {
    if (!rootEl) return 0;
    const buttons = rootEl.querySelectorAll?.('button.gb-info-btn[data-info-key], [data-info-key].gb-info-btn') || [];
    let boundCount = 0;
    for (const btn of buttons) {
      if (!btn || btn.dataset?.infoBound === 'true') continue;
      if (btn.dataset) btn.dataset.infoBound = 'true';
      if (!btn.getAttribute?.('aria-expanded')) {
        btn.setAttribute?.('aria-expanded', 'false');
      }
      btn.addEventListener?.('click', (e) => {
        e.preventDefault?.();
        e.stopPropagation?.();
        openInfoPopover(btn, options);
      });
      boundCount += 1;
    }
    return boundCount;
  }

  global.YogiInfoPopover = Object.freeze({
    mountInfoPopovers,
    openInfoPopover,
    closeAllPopovers,
  });
})(globalThis);
