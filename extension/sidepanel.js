// Yogi v2.1 Grok-Bot Side Panel Controller
// Works seamlessly on EVERY tab (including New Tab, Chrome Web Store, Chrome Settings),
// supports Pro parallel multi-task switching, live Grok Bot checklists, HeyClicky captions, and Realtime Voice.
(() => {
  const i18n = globalThis.YogiI18n;
  let locale = 'ko';
  let accountStatus = null;
  let activeTab = null;
  let tasksById = {};
  let selectedTaskId = null;
  let voiceState = { state: 'idle', transcript: '', error: '' };
  let concurrencyNotice = null;

  const statusChip = document.getElementById('spStatusChip');
  const statusText = document.getElementById('spStatusText');
  const planBtn = document.getElementById('spPlanBtn');
  const newTaskBtn = document.getElementById('spNewTaskBtn');
  const settingsBtn = document.getElementById('spSettingsBtn');
  const taskStrip = document.getElementById('spTaskStrip');
  const contextDot = document.getElementById('spContextDot');
  const contextText = document.getElementById('spContextText');
  const signedOutSection = document.getElementById('spSignedOut');
  const signInBtn = document.getElementById('spSignInBtn');
  const signInErr = document.getElementById('spSignInErr');
  const timelineEl = document.getElementById('spTimeline');
  const voiceBarEl = document.getElementById('spVoiceBar');
  const voiceBarTextEl = document.getElementById('spVoiceBarText');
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

  function applyStaticStrings() {
    document.documentElement.lang = locale;
    document.title = t('brand');
    for (const el of document.querySelectorAll('[data-i18n]')) {
      el.textContent = t(el.dataset.i18n);
    }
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
    if (accountStatus.plan === 'free') {
      planBtn.dataset.tier = 'free';
      planBtn.textContent = t('popupPlanFree', {
        used: accountStatus.usage?.used ?? 0,
        limit: accountStatus.usage?.limit ?? 10,
      });
    } else {
      planBtn.dataset.tier = 'pro';
      planBtn.textContent = t('popupPlanPro', {
        used: i18n.formatKrw(accountStatus.usage?.used ?? 0),
        limit: i18n.formatKrw(accountStatus.usage?.limit ?? 4500),
      });
    }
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

  function renderContextBar() {
    const restricted = isRestrictedUrl(activeTab?.url);
    contextDot.dataset.restricted = String(restricted);
    if (restricted) {
      contextText.textContent = t('restrictedChip');
      inputEl.placeholder = t('composerPlaceholderRestricted');
    } else {
      let host = activeTab?.title || '';
      try {
        host = new URL(activeTab.url).hostname.replace(/^www\./, '');
      } catch {}
      contextText.textContent = activeTab?.title ? `${host} · ${activeTab.title}` : host;
      inputEl.placeholder = t('composerPlaceholder');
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

  function render() {
    applyStaticStrings();
    renderPlanPill();
    renderContextBar();

    const isSignedIn = accountStatus?.state === 'signed_in';
    signedOutSection.hidden = isSignedIn;
    timelineEl.hidden = !isSignedIn;
    formEl.hidden = !isSignedIn;

    if (!isSignedIn) {
      taskStrip.hidden = true;
      voiceBarEl.hidden = true;
      statusChip.dataset.state = 'approval';
      statusText.textContent = t('popupSignedOut');
      return;
    }

    const task = getSelectedTask();
    renderTaskStrip(task);

    const badge = computeBadge(task);
    statusChip.dataset.state = badge.state;
    statusText.textContent = badge.text;

    const voiceActive = ['connecting', 'listening', 'speaking'].includes(voiceState.state);
    voiceBtn.dataset.active = String(voiceActive);
    voiceBarEl.hidden = !voiceActive;
    if (voiceActive) {
      voiceBarTextEl.textContent = voiceState.transcript || (voiceState.state === 'connecting' ? t('voiceConnecting') : t('voiceListening'));
    }

    const isRunning = task?.status === 'running';
    sendBtn.innerHTML = isRunning
      ? '<svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="6" width="12" height="12" rx="2.5"/></svg>'
      : '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M12 19V5M5 12l7-7 7 7"/></svg>';
    sendBtn.setAttribute('aria-label', isRunning ? t('stop') : t('send'));

    timelineEl.innerHTML = '';
    const messages = task?.messages || [];
    const restricted = isRestrictedUrl(activeTab?.url);

    if (!messages.length && !task?.error && !concurrencyNotice && !voiceState.error) {
      const empty = document.createElement('div');
      empty.className = 'yogi-empty gb-enter';
      const suggs = restricted
        ? [t('suggRestricted1'), t('suggRestricted2'), t('suggRestricted3')]
        : [t('suggSearch'), t('suggSummarize'), t('suggScroll')];
      empty.innerHTML = `
        <div class="yogi-empty-title">${restricted ? t('restrictedTitle') : t('panelEmptyTitle')}</div>
        <div class="yogi-empty-sub">${restricted ? t('restrictedSub') : t('panelEmptySub')}</div>
        <div class="yogi-suggestions"></div>
      `;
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
    } else {
      for (const msg of messages) {
        const b = document.createElement('div');
        b.className = `yogi-bubble gb-enter ${msg.role === 'user' ? 'yogi-bubble-user' : 'yogi-bubble-agent'}`;
        b.textContent = msg.text;
        timelineEl.append(b);

        if (Array.isArray(msg.sources) && msg.sources.length) {
          const srcWrap = document.createElement('div');
          srcWrap.className = 'sp-sources gb-enter';
          for (const src of msg.sources.slice(0, 4)) {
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
      }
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

    // Needs your OK approval / choice / handoff card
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
      card.querySelector('.yogi-approval-question').textContent = pa.question;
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

    // Concurrency notice card (Free 1-task / Pro 4-task limit)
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
      if (accountStatus?.plan === 'free') {
        const proBtn = document.createElement('button');
        proBtn.type = 'button';
        proBtn.className = 'gb-btn gb-btn-sm gb-btn-primary';
        proBtn.textContent = t('upgradeProCta');
        proBtn.addEventListener('click', () => chrome.runtime.openOptionsPage());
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
    } catch {
      accountStatus = { state: 'signed_out' };
    }
    render();
  }

  async function submitGoal(goal) {
    concurrencyNotice = null;
    if (!activeTab?.id) await refreshActiveTab();
    if (!activeTab?.id) return;

    const resp = await chrome.runtime.sendMessage({
      type: 'YOGI_START_TASK',
      tabId: activeTab.id,
      goal,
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
  planBtn.addEventListener('click', () => chrome.runtime.openOptionsPage());
  settingsBtn.addEventListener('click', () => chrome.runtime.openOptionsPage());

  newTaskBtn.addEventListener('click', async () => {
    concurrencyNotice = null;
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
    submitGoal(goal);
  });

  voiceBtn.addEventListener('click', async () => {
    if (['connecting', 'listening', 'speaking'].includes(voiceState.state)) {
      voiceState = { state: 'idle', transcript: '', error: '' };
      render();
      chrome.runtime.sendMessage({ type: 'YOGI_VOICE_STOP' }).catch(() => {});
      return;
    }
    if (!activeTab?.id) await refreshActiveTab();
    voiceState = { state: 'connecting', transcript: '', error: '' };
    render();
    const resp = await chrome.runtime.sendMessage({
      type: 'YOGI_VOICE_START',
      tabId: activeTab?.id,
    }).catch((err) => ({ ok: false, error: err?.message }));
    if (!resp?.ok) {
      voiceState = { state: 'error', transcript: '', error: resp?.error || t('voiceUnavailable') };
    } else {
      voiceState = { state: 'listening', transcript: '', error: '' };
    }
    render();
  });

  stopVoiceBtn.addEventListener('click', () => {
    voiceState = { state: 'idle', transcript: '', error: '' };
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
      // Refresh usage pill when a task finishes
      if (msg.focusTaskId && tasksById[msg.focusTaskId]?.status === 'done') {
        refreshStatus();
      }
    }
    if (msg.type === 'YOGI_VOICE_EVENT') {
      voiceState = msg.state === 'ended'
        ? { state: 'idle', transcript: '', error: '' }
        : { state: msg.state || voiceState.state, transcript: msg.transcript || '', error: msg.error || '' };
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
    if (area !== 'sync') return;
    if (changes.theme?.newValue) document.documentElement.dataset.theme = changes.theme.newValue;
    if (changes.locale?.newValue) {
      locale = changes.locale.newValue;
      render();
    }
  });

  (async function init() {
    locale = await i18n.getLocale();
    try {
      const sync = await chrome.storage.sync.get(['theme']);
      document.documentElement.dataset.theme = sync?.theme || 'system';
    } catch {}
    await Promise.all([refreshActiveTab(), refreshStatus(), refreshTasks()]);
  })();
})();
