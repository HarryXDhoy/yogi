// Yogi v2.2 Grok-Bot Side Panel Controller
// Features:
// - Safe Markdown view (headings, bold, lists, tables, code copy, safe links) + Copy / Retry controls
// - Interactive ask_user inline freeform reply + bottom composer approval routing
// - Persistent Grok-Bot Conversation History Drawer (search, Today/Week/Earlier grouping, reopen, rename, delete)
// - Stable Realtime Voice bar with mic energy meter, mute toggle, and live user/AI transcripts
// - Dots Character / Custom Pet header avatar badge + Superwall 4-stage paywall & 48h trial reminder banner
(() => {
  const i18n = globalThis.YogiI18n;
  let locale = 'ko';
  let accountStatus = null;
  let activeTab = null;
  let tasksById = {};
  let selectedTaskId = null;
  let voiceState = { state: 'idle', transcript: '', userTranscript: '', error: '', muted: false, micLevel: 0 };
  let voiceTranscripts = [];
  let concurrencyNotice = null;
  let historyOpen = false;
  let historyItems = [];
  let historyQuery = '';
  let character = null;
  let customPet = null;
  let avatarCtrl = null;
  let emptyAvatarCtrl = null;
  let signInAvatarCtrl = null;
  let lastHeaderAvatarKey = '';
  let lastSignInAvatarKey = '';

  const avatarBtn = document.getElementById('spAvatarBtn');
  const signInOrb = document.getElementById('spSignInOrb');
  const brandTitle = document.getElementById('spBrandTitle');
  const statusChip = document.getElementById('spStatusChip');
  const statusText = document.getElementById('spStatusText');
  const planBtn = document.getElementById('spPlanBtn');
  const historyBtn = document.getElementById('spHistoryBtn');
  const newTaskBtn = document.getElementById('spNewTaskBtn');
  const settingsBtn = document.getElementById('spSettingsBtn');
  const trialBannerSlot = document.getElementById('spTrialBannerSlot');
  const taskStrip = document.getElementById('spTaskStrip');
  const contextDot = document.getElementById('spContextDot');
  const contextText = document.getElementById('spContextText');
  const historyDrawer = document.getElementById('spHistoryDrawer');
  const historyCloseBtn = document.getElementById('spHistoryCloseBtn');
  const historySearch = document.getElementById('spHistorySearch');
  const historyList = document.getElementById('spHistoryList');
  const signedOutSection = document.getElementById('spSignedOut');
  const signInBtn = document.getElementById('spSignInBtn');
  const signInErr = document.getElementById('spSignInErr');
  const timelineEl = document.getElementById('spTimeline');
  const voiceBarEl = document.getElementById('spVoiceBar');
  const voiceWaveEl = document.getElementById('spVoiceWave');
  const voiceBarTextEl = document.getElementById('spVoiceBarText');
  const muteVoiceBtn = document.getElementById('spMuteVoiceBtn');
  const stopVoiceBtn = document.getElementById('spStopVoiceBtn');
  const formEl = document.getElementById('spForm');
  const inputEl = document.getElementById('spInput');
  const voiceBtn = document.getElementById('spVoiceBtn');
  const sendBtn = document.getElementById('spSendBtn');

  const t = (key, vars) => i18n.t(locale, key, vars);

  function isRestrictedUrl(url) {
    if (!url || typeof url !== 'string') return true;
    if (!/^https?:\/\//i.test(url)) return true;
    try {
      const u = new URL(url);
      if (u.hostname === 'chromewebstore.google.com') return true;
      if (u.hostname === 'chrome.google.com' && u.pathname.startsWith('/webstore')) return true;
      if (/\.pdf(?:$|[?#])/i.test(u.pathname)) return true;
    } catch {
      return true;
    }
    return false;
  }

  function renderHeaderCharacter(status = 'idle') {
    const customName = typeof character?.name === 'string' && character.name.trim() ? character.name.trim() : '';
    brandTitle.textContent = customName || t('brand');
    const isProOrMax = accountStatus?.plan === 'pro' || accountStatus?.plan === 'max';
    if (globalThis.YogiPetRenderer && avatarBtn) {
      const key = JSON.stringify({ character, customPet, isProOrMax });
      if (key !== lastHeaderAvatarKey || !avatarCtrl) {
        lastHeaderAvatarKey = key;
        avatarCtrl?.destroy?.();
        avatarCtrl = globalThis.YogiPetRenderer.mountAvatar(avatarBtn, {
          character: character || {},
          customPet,
          size: 22,
          state: status,
          isProOrMax,
          interactive: true,
        });
      } else {
        avatarCtrl?.setState?.(status);
      }
      if (signInOrb && (key !== lastSignInAvatarKey || !signInAvatarCtrl)) {
        lastSignInAvatarKey = key;
        signInAvatarCtrl?.destroy?.();
        signInAvatarCtrl = globalThis.YogiPetRenderer.mountAvatar(signInOrb, {
          character: character || {},
          customPet,
          size: 44,
          state: 'idle',
          isProOrMax,
          interactive: true,
        });
      }
    }
  }

  function applyStaticStrings() {
    document.documentElement.lang = locale;
    document.title = character?.name || t('brand');
    for (const el of document.querySelectorAll('[data-i18n]')) {
      if (el === brandTitle && character?.name) continue;
      el.textContent = t(el.dataset.i18n);
    }
    historyBtn.title = t('historyBtnTitle');
    historySearch.placeholder = t('historySearchPh');
  }

  function getSelectedTask() {
    if (selectedTaskId && tasksById[selectedTaskId]) return tasksById[selectedTaskId];
    if (activeTab?.id) {
      const matching = Object.values(tasksById).find(
        (task) => task.activeTabId === activeTab.id || task.childTabIds?.includes(activeTab.id)
      );
      if (matching) return matching;
    }
    return null;
  }

  function computeBadge(task) {
    if (voiceState.state === 'listening' || voiceState.state === 'connecting') {
      return { state: 'listening', text: t('statusListening') };
    }
    if (voiceState.state === 'speaking') {
      return { state: 'listening', text: t('statusSpeaking') };
    }
    const st = task?.status;
    if (st === 'running') return { state: 'working', text: task.liveStatus || t('statusActing') };
    if (st === 'awaiting_approval') return { state: 'approval', text: t('statusApproval') };
    if (st === 'paused') return { state: 'idle', text: t('statusPaused') };
    if (st === 'done') return { state: 'listening', text: t('statusDone') };
    return { state: 'idle', text: t('statusIdle') };
  }

  function renderPlanPill() {
    if (!accountStatus || accountStatus.state !== 'signed_in') {
      planBtn.dataset.tier = 'free';
      planBtn.textContent = t('popupSignedOut');
      return;
    }
    if (accountStatus.trial) {
      planBtn.dataset.tier = 'pro';
      planBtn.textContent = t('popupPlanTrial', {
        used: accountStatus.usage?.used ?? 0,
        limit: accountStatus.usage?.limit ?? 30,
      });
      return;
    }
    if (accountStatus.plan === 'max') {
      planBtn.dataset.tier = 'max';
      planBtn.textContent = t('popupPlanMax', {
        used: i18n.formatKrw(accountStatus.usage?.used ?? 0),
        limit: i18n.formatKrw(accountStatus.usage?.limit ?? 18900),
      });
    } else if (accountStatus.plan === 'pro') {
      planBtn.dataset.tier = 'pro';
      planBtn.textContent = t('popupPlanPro', {
        used: i18n.formatKrw(accountStatus.usage?.used ?? 0),
        limit: i18n.formatKrw(accountStatus.usage?.limit ?? 8900),
      });
    } else {
      planBtn.dataset.tier = 'free';
      planBtn.textContent = t('popupPlanFree', {
        used: accountStatus.usage?.used ?? 0,
        limit: accountStatus.usage?.limit ?? 10,
      });
    }
  }

  function openUpgradePaywall() {
    if (!globalThis.YogiPaywall) {
      chrome.runtime.openOptionsPage();
      return;
    }
    globalThis.YogiPaywall.openPaywallModal({
      locale,
      status: accountStatus,
      i18n,
      onStartedTrial: () => refreshStatus(),
    });
  }

  function renderTrialBanner() {
    if (!globalThis.YogiPaywall) return;
    globalThis.YogiPaywall.renderTrialExpiryBanner(trialBannerSlot, accountStatus, locale, i18n, {
      onUpgrade: openUpgradePaywall,
      onDismiss: () => {
        chrome.runtime.sendMessage({ type: 'YOGI_PROFILE_UPDATE', dismissTrialReminder: true }).catch(() => {});
      },
    });
  }

  function renderTaskStrip(currentTask) {
    const allTasks = Object.values(tasksById).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
    if (allTasks.length === 0) {
      taskStrip.hidden = true;
      taskStrip.innerHTML = '';
      return;
    }
    taskStrip.hidden = false;
    taskStrip.innerHTML = '';

    for (const task of allTasks) {
      const pill = document.createElement('button');
      pill.type = 'button';
      pill.className = 'sp-task-pill';
      pill.dataset.selected = String(currentTask?.taskId === task.taskId);

      const dot = document.createElement('span');
      dot.className = 'sp-task-dot';
      dot.dataset.status = task.status || 'idle';

      const title = document.createElement('span');
      title.className = 'sp-task-pill-title';
      title.textContent = task.tabTitle || task.goal || t('brand');

      const close = document.createElement('span');
      close.className = 'sp-task-close';
      close.textContent = '×';
      close.title = t('close');
      close.addEventListener('click', (e) => {
        e.stopPropagation();
        chrome.runtime.sendMessage({ type: 'YOGI_CLEAR_CHAT', taskId: task.taskId, tabId: task.activeTabId }).catch(() => {});
      });

      pill.append(dot, title, close);
      pill.addEventListener('click', async () => {
        selectedTaskId = task.taskId;
        if (task.activeTabId) {
          await chrome.tabs.update(task.activeTabId, { active: true }).catch(() => {});
        }
        render();
      });
      taskStrip.append(pill);
    }
  }

  function renderContextBar(task) {
    const restricted = isRestrictedUrl(activeTab?.url);
    contextDot.dataset.restricted = String(restricted);
    const isAwaiting = task?.status === 'awaiting_approval';

    if (restricted) {
      contextText.textContent = t('restrictedChip');
      inputEl.placeholder = isAwaiting ? t('composerPlaceholderReply') : t('composerPlaceholderRestricted');
    } else {
      let host = activeTab?.title || '';
      try {
        host = new URL(activeTab.url).hostname.replace(/^www\./, '');
      } catch {}
      contextText.textContent = activeTab?.title ? `${host} · ${activeTab.title}` : host;
      inputEl.placeholder = isAwaiting ? t('composerPlaceholderReply') : t('composerPlaceholder');
    }
  }

  function renderPlanCard(planSteps) {
    if (!Array.isArray(planSteps) || !planSteps.length) return null;
    const card = document.createElement('div');
    card.className = 'yogi-plan-card gb-enter';

    const header = document.createElement('div');
    header.className = 'yogi-plan-head';
    header.textContent = t('planCardTitle');

    const list = document.createElement('div');
    list.className = 'yogi-plan-list';

    planSteps.forEach((step, idx) => {
      const row = document.createElement('div');
      row.className = 'yogi-plan-row';
      row.dataset.status = step.status || 'pending';
      row.style.animationDelay = `${idx * 45}ms`;

      const icon = document.createElement('span');
      icon.className = 'yogi-plan-icon';
      if (step.status === 'done') {
        icon.innerHTML = '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>';
      } else if (step.status === 'active') {
        icon.innerHTML = '<span class="yogi-plan-pulse"></span>';
      }

      const text = document.createElement('span');
      text.className = 'yogi-plan-text';
      text.textContent = step.title || '';

      row.append(icon, text);
      list.append(row);
    });

    card.append(header, list);
    return card;
  }

  function renderHistoryDrawer() {
    historyDrawer.hidden = !historyOpen;
    if (!historyOpen) return;

    historyList.innerHTML = '';
    if (!historyItems.length) {
      const empty = document.createElement('div');
      empty.className = 'sp-history-empty';
      empty.textContent = t('historyEmpty');
      historyList.append(empty);
      return;
    }

    const now = Date.now();
    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);
    const todayMs = startOfToday.getTime();
    const weekMs = now - 7 * 24 * 60 * 60 * 1000;

    const groups = [
      { label: t('historyToday'), items: [] },
      { label: t('historyWeek'), items: [] },
      { label: t('historyEarlier'), items: [] },
    ];

    for (const item of historyItems) {
      const ts = item.updatedAt || item.createdAt || 0;
      if (ts >= todayMs) groups[0].items.push(item);
      else if (ts >= weekMs) groups[1].items.push(item);
      else groups[2].items.push(item);
    }

    for (const grp of groups) {
      if (!grp.items.length) continue;
      const head = document.createElement('div');
      head.className = 'sp-history-group';
      head.textContent = grp.label;
      historyList.append(head);

      for (const item of grp.items) {
        const row = document.createElement('div');
        row.className = 'sp-history-item';

        const meta = document.createElement('div');
        meta.className = 'sp-history-meta';
        const titleEl = document.createElement('div');
        titleEl.className = 'sp-history-title';
        titleEl.textContent = item.title || t('brand');
        const subEl = document.createElement('div');
        subEl.className = 'sp-history-sub';
        subEl.textContent = item.summary || item.tabTitle || '';
        meta.append(titleEl, subEl);

        const acts = document.createElement('div');
        acts.className = 'sp-history-item-acts';

        const renameBtn = document.createElement('button');
        renameBtn.type = 'button';
        renameBtn.className = 'gb-icon-btn';
        renameBtn.title = t('historyRename');
        renameBtn.innerHTML = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 1 1 3 3L7 19l-4 1 1-4Z"/></svg>';
        renameBtn.addEventListener('click', async (e) => {
          e.stopPropagation();
          const next = prompt(t('historyRenamePrompt'), item.title || '');
          if (!next || !next.trim()) return;
          await chrome.runtime.sendMessage({
            type: 'YOGI_HISTORY_RENAME',
            conversationId: item.id,
            title: next.trim(),
          }).catch(() => {});
          loadHistory({ syncRemote: false });
        });

        const delBtn = document.createElement('button');
        delBtn.type = 'button';
        delBtn.className = 'gb-icon-btn';
        delBtn.title = t('historyDelete');
        delBtn.innerHTML = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14H6L5 6"/><path d="M10 11v6M14 11v6"/></svg>';
        delBtn.addEventListener('click', async (e) => {
          e.stopPropagation();
          await chrome.runtime.sendMessage({
            type: 'YOGI_HISTORY_DELETE',
            conversationId: item.id,
          }).catch(() => {});
          loadHistory({ syncRemote: false });
        });

        acts.append(renameBtn, delBtn);
        row.append(meta, acts);

        row.addEventListener('click', async () => {
          const resp = await chrome.runtime.sendMessage({
            type: 'YOGI_HISTORY_REOPEN',
            conversationId: item.id,
            tabId: activeTab?.id,
          }).catch(() => null);
          if (resp?.ok && resp.data?.taskId) {
            tasksById[resp.data.taskId] = resp.data;
            selectedTaskId = resp.data.taskId;
            historyOpen = false;
            render();
            inputEl.focus();
          }
        });

        historyList.append(row);
      }
    }
  }

  async function loadHistory({ syncRemote = false } = {}) {
    try {
      const resp = await chrome.runtime.sendMessage({
        type: 'YOGI_HISTORY_LIST',
        query: historyQuery,
        syncRemote,
      });
      if (resp?.ok && Array.isArray(resp.data)) {
        historyItems = resp.data;
      }
    } catch {}
    renderHistoryDrawer();
  }

  function render() {
    const task = getSelectedTask();
    const voiceActive = ['connecting', 'listening', 'speaking'].includes(voiceState.state);
    const petState = task?.status || (voiceActive ? 'running' : 'idle');
    applyStaticStrings();
    renderHeaderCharacter(petState);
    renderPlanPill();
    renderTrialBanner();
    renderContextBar(task);
    renderHistoryDrawer();

    const isSignedIn = accountStatus?.state === 'signed_in';
    const showVoiceWhileLoading = accountStatus === null && voiceActive;
    signedOutSection.hidden = isSignedIn || showVoiceWhileLoading;
    timelineEl.hidden = !isSignedIn && !showVoiceWhileLoading;
    formEl.hidden = !isSignedIn && !showVoiceWhileLoading;

    if (!isSignedIn && !showVoiceWhileLoading) {
      emptyAvatarCtrl?.destroy?.();
      emptyAvatarCtrl = null;
      delete timelineEl.dataset.emptyKey;
      taskStrip.hidden = true;
      voiceBarEl.hidden = true;
      statusChip.dataset.state = 'approval';
      statusText.textContent = t('popupSignedOut');
      return;
    }

    renderTaskStrip(task);

    const badge = computeBadge(task);
    statusChip.dataset.state = badge.state;
    statusText.textContent = badge.text;

    voiceBtn.dataset.active = String(voiceActive);
    voiceBarEl.hidden = !voiceActive;
    if (voiceActive) {
      const level = Math.max(0.15, Math.min(1, Number(voiceState.micLevel) || 0.2));
      if (voiceWaveEl) {
        voiceWaveEl.style.opacity = voiceState.muted ? '0.3' : String(0.55 + level * 0.45);
      }
      muteVoiceBtn.textContent = voiceState.muted ? t('voiceUnmute') : t('voiceMute');
      voiceBarTextEl.textContent = voiceState.transcript
        || (voiceState.userTranscript ? `${t('voiceYouSaid')}: ${voiceState.userTranscript}` : '')
        || (voiceState.state === 'connecting' ? t('voiceConnecting') : t('voiceListening'));
    }

    const isRunning = task?.status === 'running';
    sendBtn.innerHTML = isRunning
      ? '<svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="6" width="12" height="12" rx="2.5"/></svg>'
      : '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M12 19V5M5 12l7-7 7 7"/></svg>';
    sendBtn.setAttribute('aria-label', isRunning ? t('stop') : t('send'));

    const messages = [...(task?.messages || []), ...voiceTranscripts];
    const restricted = isRestrictedUrl(activeTab?.url);
    const isProOrMax = accountStatus?.plan === 'pro' || accountStatus?.plan === 'max';
    const isEmpty = !messages.length && !task?.error && !concurrencyNotice && !voiceState.error;

    if (isEmpty) {
      const emptyKey = JSON.stringify({ restricted, locale, character, customPet, isProOrMax });
      if (timelineEl.firstElementChild?.classList?.contains('yogi-empty') && timelineEl.dataset.emptyKey === emptyKey) {
        while (timelineEl.children.length > 1) timelineEl.lastElementChild.remove();
        emptyAvatarCtrl?.setState?.(petState);
      } else {
        emptyAvatarCtrl?.destroy?.();
        emptyAvatarCtrl = null;
        timelineEl.innerHTML = '';
        timelineEl.dataset.emptyKey = emptyKey;
        const empty = document.createElement('div');
        empty.className = 'yogi-empty gb-enter';
        const suggs = restricted
          ? [t('suggRestricted1'), t('suggRestricted2'), t('suggRestricted3')]
          : [t('suggSearch'), t('suggSummarize'), t('suggScroll')];
        empty.innerHTML = `
          <div class="sp-empty-pet" id="spEmptyPet"></div>
          <div class="yogi-empty-title">${restricted ? t('restrictedTitle') : t('panelEmptyTitle')}</div>
          <div class="yogi-empty-sub">${restricted ? t('restrictedSub') : t('panelEmptySub')}</div>
          <div class="yogi-suggestions"></div>
        `;
        const emptyPetEl = empty.querySelector('#spEmptyPet');
        if (globalThis.YogiPetRenderer && emptyPetEl) {
          emptyAvatarCtrl = globalThis.YogiPetRenderer.mountAvatar(emptyPetEl, {
            character: character || {},
            customPet,
            size: 44,
            state: petState,
            isProOrMax,
            interactive: true,
          });
        }
        const suggBox = empty.querySelector('.yogi-suggestions');
        for (const s of suggs) {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'yogi-suggestion';
          btn.textContent = s;
          btn.addEventListener('click', () => submitGoal(s));
          suggBox.append(btn);
        }
        timelineEl.append(empty);
      }
    } else {
      emptyAvatarCtrl?.destroy?.();
      emptyAvatarCtrl = null;
      delete timelineEl.dataset.emptyKey;
      timelineEl.innerHTML = '';
      const lastUserGoal = [...messages].reverse().find((m) => m.role === 'user')?.text || '';
      messages.forEach((msg, idx) => {
        const b = document.createElement('div');
        b.className = `yogi-bubble gb-enter ${msg.role === 'user' ? 'yogi-bubble-user' : 'yogi-bubble-agent'}`;

        if (msg.role === 'agent' && globalThis.YogiMarkdown) {
          b.appendChild(globalThis.YogiMarkdown.render(msg.text, {
            copyLabel: t('copyBtn'),
            copiedLabel: t('copiedBtn'),
          }));
        } else {
          b.textContent = msg.text;
        }
        timelineEl.append(b);

        if (msg.role === 'agent') {
          const actRow = document.createElement('div');
          actRow.className = 'yogi-bubble-actions';

          const copyBtn = document.createElement('button');
          copyBtn.type = 'button';
          copyBtn.className = 'yogi-bubble-act-btn';
          copyBtn.textContent = t('copyBtn');
          copyBtn.addEventListener('click', async () => {
            try {
              await navigator.clipboard.writeText(msg.text || '');
              copyBtn.textContent = t('copiedBtn');
              setTimeout(() => { copyBtn.textContent = t('copyBtn'); }, 1400);
            } catch {}
          });
          actRow.append(copyBtn);

          if (idx === messages.length - 1 && lastUserGoal && !isRunning) {
            const retryBtn = document.createElement('button');
            retryBtn.type = 'button';
            retryBtn.className = 'yogi-bubble-act-btn';
            retryBtn.textContent = t('retryBtn');
            retryBtn.addEventListener('click', () => submitGoal(lastUserGoal));
            actRow.append(retryBtn);
          }
          timelineEl.append(actRow);
        }

        if (Array.isArray(msg.sources) && msg.sources.length) {
          const srcWrap = document.createElement('div');
          srcWrap.className = 'sp-sources gb-enter';
          for (const src of msg.sources.slice(0, 4)) {
            if (!globalThis.YogiMarkdown?.isSafeUrl(src.url)) continue;
            const a = document.createElement('a');
            a.className = 'sp-source-link';
            a.href = src.url;
            a.target = '_blank';
            a.rel = 'noopener noreferrer';
            a.textContent = src.title || src.url;
            srcWrap.append(a);
          }
          timelineEl.append(srcWrap);
        }
      });
    }

    // Grok Bot Live Plan Card
    const planCard = renderPlanCard(task?.plan);
    if (planCard) timelineEl.append(planCard);

    // Live activity shimmer
    if (isRunning) {
      const live = document.createElement('div');
      live.className = 'yogi-step-live gb-enter';
      live.innerHTML = `<span class="gb-dots"><i></i><i></i><i></i></span><span class="gb-shimmer-text"></span>`;
      live.querySelector('.gb-shimmer-text').textContent = task.liveStatus || t('statusThinking');
      timelineEl.append(live);
    }

    // Interactive ask_user / Needs your OK approval / choice / handoff card WITH inline freeform reply
    if (task?.status === 'awaiting_approval' && task.pendingApproval) {
      const pa = task.pendingApproval;
      const card = document.createElement('div');
      card.className = 'yogi-approval-card gb-enter';
      const badgeLabel = pa.kind === 'handoff' ? t('handoffBadge') : (pa.kind === 'choice' ? t('choiceBadge') : t('needsYourOk'));
      card.innerHTML = `
        <div class="yogi-approval-badge">● ${badgeLabel}</div>
        <div class="yogi-approval-question"></div>
        <div class="yogi-approval-actions"></div>
      `;
      const qEl = card.querySelector('.yogi-approval-question');
      if (globalThis.YogiMarkdown) {
        qEl.appendChild(globalThis.YogiMarkdown.render(pa.question || '', { copyLabel: t('copyBtn'), copiedLabel: t('copiedBtn') }));
      } else {
        qEl.textContent = pa.question;
      }
      const actBox = card.querySelector('.yogi-approval-actions');

      if (Array.isArray(pa.options) && pa.options.length > 0) {
        pa.options.forEach((opt, idx) => {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = `gb-btn gb-btn-sm ${idx === 0 ? 'gb-btn-primary' : 'gb-btn-secondary'}`;
          btn.textContent = opt;
          btn.addEventListener('click', () => {
            chrome.runtime.sendMessage({
              type: 'YOGI_RESOLVE_APPROVAL',
              taskId: task.taskId,
              decision: 'select',
              option: opt,
            }).catch(() => {});
          });
          actBox.append(btn);
        });
      } else {
        const okBtn = document.createElement('button');
        okBtn.type = 'button';
        okBtn.className = 'gb-btn gb-btn-sm gb-btn-primary';
        okBtn.textContent = pa.kind === 'handoff' ? t('handoffDoneBtn') : t('approveBtn');
        okBtn.addEventListener('click', () => {
          chrome.runtime.sendMessage({
            type: 'YOGI_RESOLVE_APPROVAL',
            taskId: task.taskId,
            decision: 'approve',
          }).catch(() => {});
        });

        const noBtn = document.createElement('button');
        noBtn.type = 'button';
        noBtn.className = 'gb-btn gb-btn-sm gb-btn-secondary';
        noBtn.textContent = t('declineBtn');
        noBtn.addEventListener('click', () => {
          chrome.runtime.sendMessage({
            type: 'YOGI_RESOLVE_APPROVAL',
            taskId: task.taskId,
            decision: 'decline',
          }).catch(() => {});
        });
        actBox.append(okBtn, noBtn);
      }

      // Inline freeform reply input directly inside the ask_user card!
      const replyForm = document.createElement('form');
      replyForm.className = 'yogi-inline-reply';
      replyForm.innerHTML = `
        <input type="text" class="yogi-inline-input" autocomplete="off">
        <button type="submit" class="gb-btn gb-btn-sm gb-btn-primary"></button>
      `;
      const replyInput = replyForm.querySelector('.yogi-inline-input');
      const replyBtn = replyForm.querySelector('button');
      replyInput.placeholder = t('inlineReplyPlaceholder');
      replyBtn.textContent = t('inlineReplySend');
      replyForm.addEventListener('submit', (e) => {
        e.preventDefault();
        const val = replyInput.value.trim();
        if (!val) return;
        chrome.runtime.sendMessage({
          type: 'YOGI_RESOLVE_APPROVAL',
          taskId: task.taskId,
          decision: 'select',
          option: val,
        }).catch(() => {});
      });
      card.append(replyForm);

      timelineEl.append(card);
    }

    // Paused resume card
    if (task?.status === 'paused') {
      const pauseCard = document.createElement('div');
      pauseCard.className = 'yogi-approval-card gb-enter';
      pauseCard.innerHTML = `
        <div class="yogi-approval-question"></div>
        <div class="yogi-approval-actions">
          <button type="button" class="gb-btn gb-btn-sm gb-btn-primary" data-act="resume"></button>
          <button type="button" class="gb-btn gb-btn-sm gb-btn-ghost" data-act="stop"></button>
        </div>
      `;
      pauseCard.querySelector('.yogi-approval-question').textContent = t('pausedByUser');
      pauseCard.querySelector('[data-act="resume"]').textContent = t('resume');
      pauseCard.querySelector('[data-act="stop"]').textContent = t('stop');
      pauseCard.querySelector('[data-act="resume"]').addEventListener('click', () => {
        chrome.runtime.sendMessage({ type: 'YOGI_RESUME_TASK', taskId: task.taskId }).catch(() => {});
      });
      pauseCard.querySelector('[data-act="stop"]').addEventListener('click', () => {
        chrome.runtime.sendMessage({ type: 'YOGI_STOP_TASK', taskId: task.taskId }).catch(() => {});
      });
      timelineEl.append(pauseCard);
    }

    // Concurrency notice card (Free 1-tab / Pro 2-tab / Max 6-tab)
    if (concurrencyNotice) {
      const up = document.createElement('div');
      up.className = 'sp-upsell-card gb-enter';
      up.innerHTML = `
        <div class="yogi-approval-question"></div>
        <div class="yogi-approval-actions"></div>
      `;
      up.querySelector('.yogi-approval-question').textContent = concurrencyNotice.message;
      const box = up.querySelector('.yogi-approval-actions');

      if (concurrencyNotice.runningTaskId) {
        const viewBtn = document.createElement('button');
        viewBtn.type = 'button';
        viewBtn.className = 'gb-btn gb-btn-sm gb-btn-secondary';
        viewBtn.textContent = t('switchToRunningBtn');
        viewBtn.addEventListener('click', () => {
          selectedTaskId = concurrencyNotice.runningTaskId;
          concurrencyNotice = null;
          render();
        });
        box.append(viewBtn);
      }
      if (accountStatus?.plan !== 'max') {
        const proBtn = document.createElement('button');
        proBtn.type = 'button';
        proBtn.className = 'gb-btn gb-btn-sm gb-btn-primary';
        proBtn.textContent = t('upgradeProCta');
        proBtn.addEventListener('click', openUpgradePaywall);
        box.append(proBtn);
      }
      timelineEl.append(up);
    }

    // Errors
    const errText = task?.error || (voiceState.state === 'error' ? voiceState.error : '');
    if (errText) {
      const errBox = document.createElement('div');
      errBox.className = 'yogi-bubble-error gb-enter';
      errBox.textContent = errText;
      timelineEl.append(errBox);
    }

    timelineEl.scrollTop = timelineEl.scrollHeight;
  }

  async function refreshActiveTab() {
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      activeTab = tab || null;
      if (activeTab?.id) {
        const matching = Object.values(tasksById).find(
          (tk) => tk.activeTabId === activeTab.id || tk.childTabIds?.includes(activeTab.id)
        );
        if (matching) selectedTaskId = matching.taskId;
        else if (selectedTaskId && tasksById[selectedTaskId]?.activeTabId !== activeTab.id) {
          selectedTaskId = null;
        }
      }
    } catch {}
    render();
  }

  async function refreshTasks() {
    try {
      const resp = await chrome.runtime.sendMessage({ type: 'YOGI_GET_ALL_TASKS' });
      if (resp?.ok && resp.data) {
        tasksById = resp.data;
        if (selectedTaskId && !tasksById[selectedTaskId]) selectedTaskId = null;
      }
    } catch {}
    render();
  }

  async function refreshStatus() {
    try {
      const resp = await chrome.runtime.sendMessage({ type: 'YOGI_GET_STATUS' });
      accountStatus = resp?.ok ? resp.data : { state: 'signed_out' };
      const isProOrMax = accountStatus?.state === 'signed_in' && (accountStatus.plan === 'pro' || accountStatus.plan === 'max');
      chrome.storage?.local?.set({ yogiPlanIsPaid: isProOrMax }).catch(() => {});
    } catch {
      accountStatus = { state: 'signed_out' };
    }
    render();
  }

  async function refreshVoiceState() {
    try {
      const resp = await chrome.runtime.sendMessage({ type: 'YOGI_GET_VOICE_STATE' });
      if (resp?.ok && resp.data) {
        const d = resp.data;
        if (d.state && d.state !== 'idle') {
          voiceState = {
            ...voiceState,
            state: d.state,
            muted: Boolean(d.muted),
            error: d.error || '',
          };
        } else if (d.error) {
          voiceState = {
            ...voiceState,
            state: 'error',
            muted: false,
            error: d.error,
          };
        }
      }
    } catch {}
    render();
  }

  async function submitGoal(goal) {
    concurrencyNotice = null;
    voiceTranscripts = [];
    if (!activeTab?.id) await refreshActiveTab();
    if (!activeTab?.id) return;

    const resp = await chrome.runtime.sendMessage({
      type: 'YOGI_START_TASK',
      tabId: activeTab.id,
      goal,
      fromSidePanel: true,
    }).catch((err) => ({ ok: false, error: err?.message }));

    if (!resp?.ok) {
      if (resp?.code === 'concurrency_limit') {
        const running = Object.values(tasksById).find((tk) => tk.status === 'running');
        concurrencyNotice = {
          message: resp.error || (accountStatus?.plan === 'free' ? t('concurrencyUpsellFree') : t('concurrencyUpsellPro')),
          runningTaskId: running?.taskId || null,
        };
        render();
        return;
      }
      if (resp?.code === 'login') {
        accountStatus = { state: 'signed_out' };
        render();
        return;
      }
      const fallbackId = selectedTaskId || 'err-local';
      tasksById[fallbackId] = {
        ...(tasksById[fallbackId] || {}),
        taskId: fallbackId,
        activeTabId: activeTab.id,
        status: 'error',
        messages: [...(tasksById[fallbackId]?.messages || []), { role: 'user', text: goal }],
        error: resp?.error || '요청을 시작하지 못했어요.',
      };
      selectedTaskId = fallbackId;
      render();
      return;
    }

    if (resp.data?.taskId) {
      tasksById[resp.data.taskId] = resp.data;
      selectedTaskId = resp.data.taskId;
    }
    render();
  }

  // Event bindings
  avatarBtn.addEventListener('click', () => {
    chrome.runtime.sendMessage({ type: 'YOGI_OPEN_SETTINGS', section: 'character-studio' }).catch(() => {
      chrome.runtime.openOptionsPage();
    });
  });

  planBtn.addEventListener('click', () => {
    if (accountStatus?.state === 'signed_in' && !accountStatus.isPaid) {
      openUpgradePaywall();
    } else {
      chrome.runtime.openOptionsPage();
    }
  });

  settingsBtn.addEventListener('click', () => chrome.runtime.openOptionsPage());

  historyBtn.addEventListener('click', () => {
    historyOpen = !historyOpen;
    renderHistoryDrawer();
    if (historyOpen) {
      loadHistory({ syncRemote: true });
      setTimeout(() => historySearch.focus(), 60);
    }
  });

  historyCloseBtn.addEventListener('click', () => {
    historyOpen = false;
    renderHistoryDrawer();
  });

  historySearch.addEventListener('input', () => {
    historyQuery = historySearch.value;
    loadHistory({ syncRemote: false });
  });

  newTaskBtn.addEventListener('click', async () => {
    concurrencyNotice = null;
    voiceTranscripts = [];
    historyOpen = false;
    const current = getSelectedTask();
    if (current) {
      await chrome.runtime.sendMessage({
        type: 'YOGI_CLEAR_CHAT',
        taskId: current.taskId,
        tabId: current.activeTabId,
      }).catch(() => {});
    }
    selectedTaskId = null;
    await refreshTasks();
    inputEl.focus();
  });

  signInBtn.addEventListener('click', async () => {
    signInErr.hidden = true;
    signInBtn.disabled = true;
    try {
      const resp = await chrome.runtime.sendMessage({ type: 'YOGI_SIGN_IN' });
      if (!resp?.ok) throw new Error(resp?.error || 'Google 로그인을 완료하지 못했어요.');
      accountStatus = resp.data;
      const isProOrMax = accountStatus?.state === 'signed_in' && (accountStatus.plan === 'pro' || accountStatus.plan === 'max');
      chrome.storage?.local?.set({ yogiPlanIsPaid: isProOrMax }).catch(() => {});
      render();
    } catch (err) {
      signInErr.textContent = err?.message || 'Google 로그인을 완료하지 못했어요.';
      signInErr.hidden = false;
    } finally {
      signInBtn.disabled = false;
    }
  });

  formEl.addEventListener('submit', (e) => {
    e.preventDefault();
    const task = getSelectedTask();
    if (task?.status === 'running') {
      chrome.runtime.sendMessage({ type: 'YOGI_STOP_TASK', taskId: task.taskId }).catch(() => {});
      return;
    }
    const goal = inputEl.value.trim();
    if (!goal) return;
    inputEl.value = '';

    // Route bottom composer reply directly into awaiting ask_user / approval task!
    if (task?.status === 'awaiting_approval' && task.pendingApproval) {
      chrome.runtime.sendMessage({
        type: 'YOGI_RESOLVE_APPROVAL',
        taskId: task.taskId,
        decision: 'select',
        option: goal,
      }).catch(() => {});
      return;
    }

    submitGoal(goal);
  });

  voiceBtn.addEventListener('click', async () => {
    if (['connecting', 'listening', 'speaking'].includes(voiceState.state)) {
      voiceState = { state: 'idle', transcript: '', userTranscript: '', error: '', muted: false, micLevel: 0 };
      render();
      chrome.runtime.sendMessage({ type: 'YOGI_VOICE_STOP' }).catch(() => {});
      return;
    }
    if (!activeTab?.id) await refreshActiveTab();
    voiceState = { state: 'connecting', transcript: '', userTranscript: '', error: '', muted: false, micLevel: 0 };
    render();
    const resp = await chrome.runtime.sendMessage({
      type: 'YOGI_VOICE_START',
      tabId: activeTab?.id,
    }).catch((err) => ({ ok: false, error: err?.message }));
    if (!resp?.ok) {
      voiceState = { state: 'error', transcript: '', userTranscript: '', error: resp?.error || t('voiceUnavailable'), muted: false, micLevel: 0 };
    } else if (voiceState.state === 'connecting') {
      voiceState = { state: 'listening', transcript: '', userTranscript: '', error: '', muted: false, micLevel: 0 };
    }
    render();
  });

  muteVoiceBtn.addEventListener('click', async () => {
    const nextMuted = !voiceState.muted;
    const resp = await chrome.runtime.sendMessage({ type: 'YOGI_VOICE_MUTE', muted: nextMuted }).catch(() => null);
    if (resp?.ok) {
      voiceState.muted = resp.muted;
      render();
    }
  });

  stopVoiceBtn.addEventListener('click', () => {
    voiceState = { state: 'idle', transcript: '', userTranscript: '', error: '', muted: false, micLevel: 0 };
    render();
    chrome.runtime.sendMessage({ type: 'YOGI_VOICE_STOP' }).catch(() => {});
  });

  // Live broadcasts from background orchestrator & voice
  chrome.runtime.onMessage.addListener((msg) => {
    if (!msg || typeof msg.type !== 'string') return;
    if (msg.type === 'YOGI_TASKS_UPDATED') {
      tasksById = msg.tasksById || {};
      if (msg.focusTaskId && tasksById[msg.focusTaskId]) {
        selectedTaskId = msg.focusTaskId;
      } else if (selectedTaskId && !tasksById[selectedTaskId]) {
        selectedTaskId = null;
      }
      render();
      if (msg.focusTaskId && tasksById[msg.focusTaskId]?.status === 'done') {
        refreshStatus();
      }
    }
    if (msg.type === 'YOGI_VOICE_EVENT') {
      if (msg.state === 'ended') {
        voiceState = { state: 'idle', transcript: '', userTranscript: '', error: '', muted: false, micLevel: 0 };
      } else {
        voiceState = {
          state: msg.state || voiceState.state,
          transcript: msg.transcript !== undefined ? msg.transcript : voiceState.transcript,
          userTranscript: msg.userTranscript || voiceState.userTranscript,
          muted: msg.muted !== undefined ? Boolean(msg.muted) : voiceState.muted,
          micLevel: msg.micLevel !== undefined ? Number(msg.micLevel) : voiceState.micLevel,
          error: msg.error || '',
        };
        if (msg.userTranscript) {
          voiceTranscripts.push({ role: 'user', text: msg.userTranscript });
          if (voiceTranscripts.length > 16) voiceTranscripts = voiceTranscripts.slice(-16);
        }
        if (msg.assistantTranscriptDone) {
          voiceTranscripts.push({ role: 'agent', text: msg.assistantTranscriptDone });
          if (voiceTranscripts.length > 16) voiceTranscripts = voiceTranscripts.slice(-16);
        }
      }
      render();
    }
  });

  chrome.tabs.onActivated.addListener(() => refreshActiveTab());
  chrome.tabs.onUpdated.addListener((tabId, info) => {
    if (activeTab?.id === tabId && (info.url || info.title || info.status === 'complete')) {
      refreshActiveTab();
    }
  });

  chrome.storage?.onChanged?.addListener((changes, area) => {
    if (area === 'sync') {
      if (changes.theme?.newValue) document.documentElement.dataset.theme = changes.theme.newValue;
      if (changes.locale?.newValue) {
        locale = changes.locale.newValue;
        render();
      }
      if (changes.yogiCharacter) {
        character = changes.yogiCharacter.newValue || null;
        render();
      }
    } else if (area === 'local' && changes.yogiActiveCustomPet) {
      customPet = changes.yogiActiveCustomPet.newValue || null;
      render();
    }
  });

  (async function init() {
    renderHeaderCharacter('idle');
    locale = await i18n.getLocale();
    try {
      const [sync, local] = await Promise.all([
        chrome.storage.sync.get(['theme', 'yogiCharacter']),
        chrome.storage.local.get(['yogiActiveCustomPet']),
      ]);
      document.documentElement.dataset.theme = sync?.theme || 'system';
      character = sync?.yogiCharacter || null;
      customPet = local?.yogiActiveCustomPet || null;
    } catch {}
    renderHeaderCharacter('idle');
    await Promise.all([refreshActiveTab(), refreshStatus(), refreshTasks(), refreshVoiceState()]);
  })();
})();
