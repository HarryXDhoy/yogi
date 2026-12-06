// Grok Bot Floating Companion Pill & 360px Expandable Glass Panel inside Shadow DOM.
globalThis.YogiContent = globalThis.YogiContent || {};

globalThis.YogiContent.CompanionPanel = (() => {
  let root = null;
  let dockEl = null;
  let pillEl = null;
  let pillAvatarEl = null;
  let pillLabelEl = null;
  let pillMicBtn = null;
  let panelEl = null;
  let panelAvatarEl = null;
  let statusChipEl = null;
  let statusTextEl = null;
  let timelineEl = null;
  let voiceBarEl = null;
  let voiceBarTextEl = null;
  let inputEl = null;
  let voiceOrbBtn = null;
  let sendBtn = null;

  // Dedicated compact bottom floating Live Voice Chat dock (v2.6 surface === 'bottom_bar')
  let liveChatDockEl = null;
  let liveAvatarEl = null;
  let liveStatusEl = null;
  let liveBarsEl = null;
  let liveUserLineEl = null;
  let liveYogiLineEl = null;
  let liveMuteBtn = null;
  let liveOpenPanelBtn = null;
  let liveStopBtn = null;
  let liveAvatarCtrl = null;
  let liveAvatarKey = '';

  let expanded = false;
  let hidden = false;
  let locale = 'ko';
  let taskState = null;
  let voiceState = { state: 'idle', transcript: '', userTranscript: '', error: '', muted: false, micLevel: 0, surface: 'sidepanel' };
  let liveVoiceSurface = 'sidepanel';
  let liveMuted = false;
  let liveMicLevel = 0;
  let liveUserTranscript = '';
  let liveAssistantTranscript = '';
  let character = null;
  let customPet = null;
  let isProOrMax = false;
  let pillAvatarCtrl = null;
  let panelAvatarCtrl = null;
  let lastAvatarKey = '';

  const ACTIVE_LIVE_VOICE_STATES = new Set(['connecting', 'listening', 'speaking', 'thinking']);

  const i18n = () => globalThis.YogiI18n;
  const t = (key, vars) => i18n()?.t(locale, key, vars) || key;
  const tSafe = (key, fallback, vars) => {
    const val = i18n()?.t?.(locale, key, vars);
    return val && val !== key ? val : fallback;
  };

  function syncHostVisibilityAttr() {
    const host = root?.host;
    if (host && typeof host.setAttribute === 'function') {
      host.setAttribute('data-yogi-panel-visible', String(!hidden && expanded));
    }
  }

  function syncAccentTheme() {
    const host = root?.host;
    if (!host) return;
    const activeTeammate = taskState?.status === 'running' && taskState?.teammate ? taskState.teammate : null;
    const sourceChar = activeTeammate || character || {};
    const normalized = globalThis.YogiPetRenderer?.normalizeCharacter?.(sourceChar, {
      isProOrMax: isProOrMax || Boolean(activeTeammate),
    });
    const activeColor = normalized?.color || sourceChar?.color || '#885cf5';
    const themePref = host.getAttribute?.('data-theme') || 'system';
    const darkMode = globalThis.YogiThemeSync?.resolveThemeIsDark?.(themePref) ?? false;
    globalThis.YogiThemeSync?.applyAccentTheme?.(host, activeColor, { darkMode });
  }

  function renderAvatars(avatarState = 'idle') {
    if (!globalThis.YogiPetRenderer) return;
    const key = JSON.stringify({ character, customPet, isProOrMax });
    if (key !== lastAvatarKey || !pillAvatarCtrl || !panelAvatarCtrl) {
      lastAvatarKey = key;
      if (pillAvatarEl) {
        pillAvatarCtrl?.destroy?.();
        pillAvatarCtrl = globalThis.YogiPetRenderer.mountAvatar(pillAvatarEl, {
          character: character || {},
          customPet,
          size: 20,
          state: avatarState,
          isProOrMax,
          interactive: true,
        });
      }
      if (panelAvatarEl) {
        panelAvatarCtrl?.destroy?.();
        panelAvatarCtrl = globalThis.YogiPetRenderer.mountAvatar(panelAvatarEl, {
          character: character || {},
          customPet,
          size: 24,
          state: avatarState,
          isProOrMax,
          interactive: true,
        });
      }
    } else {
      pillAvatarCtrl?.setState?.(avatarState);
      panelAvatarCtrl?.setState?.(avatarState);
    }
  }

  async function loadCharacterPrefs() {
    try {
      const [sync, local, planFlags] = await Promise.all([
        chrome.storage?.sync?.get(['yogiCharacter']),
        chrome.storage?.local?.get(['yogiActiveCustomPet', 'yogiPlanIsPaid']),
        Promise.resolve().then(() => chrome.runtime?.sendMessage?.({ type: 'YOGI_GET_PLAN_FLAGS' })).catch(() => null),
      ]);
      if (sync?.yogiCharacter !== undefined) character = sync.yogiCharacter || null;
      if (local?.yogiActiveCustomPet !== undefined) customPet = local.yogiActiveCustomPet || null;
      if (planFlags?.ok && planFlags.isProOrMax !== undefined) {
        isProOrMax = Boolean(planFlags.isProOrMax);
      } else if (local?.yogiPlanIsPaid !== undefined) {
        isProOrMax = Boolean(local.yogiPlanIsPaid);
      }
      render();
    } catch {}
  }

  function renderLiveAvatar(avatarState = 'running') {
    if (!globalThis.YogiPetRenderer || !liveAvatarEl) return;
    const key = JSON.stringify({ character, customPet, isProOrMax });
    if (key !== liveAvatarKey || !liveAvatarCtrl) {
      liveAvatarKey = key;
      liveAvatarCtrl?.destroy?.();
      liveAvatarCtrl = globalThis.YogiPetRenderer.mountAvatar(liveAvatarEl, {
        character: character || {},
        customPet,
        size: 32,
        state: avatarState,
        isProOrMax,
        interactive: true,
      });
    } else {
      liveAvatarCtrl?.setState?.(avatarState);
    }
  }

  function renderLiveChatDock() {
    if (!liveChatDockEl) return;
    const showDock = liveVoiceSurface === 'bottom_bar' && ACTIVE_LIVE_VOICE_STATES.has(voiceState.state);
    liveChatDockEl.hidden = !showDock;
    liveChatDockEl.dataset.state = voiceState.state || 'idle';
    liveChatDockEl.dataset.muted = String(liveMuted);
    liveChatDockEl.setAttribute?.('data-state', voiceState.state || 'idle');
    liveChatDockEl.setAttribute?.('data-muted', String(liveMuted));
    liveChatDockEl.setAttribute?.(
      'aria-label',
      tSafe('liveDockAriaLabel', locale === 'en' ? 'Yogi live voice chat' : '요기 실시간 음성 대화')
    );

    if (!showDock) {
      liveAvatarCtrl?.setState?.('idle');
      return;
    }

    syncAccentTheme();
    const avatarState = ['listening', 'speaking', 'connecting', 'thinking'].includes(voiceState.state)
      ? 'running'
      : 'idle';
    renderLiveAvatar(avatarState);

    if (liveStatusEl) {
      if (voiceState.state === 'speaking') {
        liveStatusEl.textContent = t('statusSpeaking');
      } else if (voiceState.state === 'connecting') {
        liveStatusEl.textContent = t('voiceConnecting');
      } else if (voiceState.state === 'thinking') {
        liveStatusEl.textContent = t('statusThinking');
      } else {
        liveStatusEl.textContent = t('statusListening');
      }
    }

    if (liveBarsEl) {
      const level = Math.max(0.15, Math.min(1, Number(liveMicLevel) || 0.2));
      if (liveBarsEl.style) {
        liveBarsEl.style.opacity = liveMuted ? '0.28' : String(0.55 + level * 0.45);
      }
      const bars = liveBarsEl.querySelectorAll?.('i') || [];
      const multipliers = [0.68, 1.0, 0.58, 0.88, 0.52];
      bars.forEach((bar, idx) => {
        const h = liveMuted ? 5 : Math.round(6 + level * 14 * (multipliers[idx % multipliers.length] || 0.75));
        if (bar.style) bar.style.height = `${h}px`;
      });
    }

    if (liveUserLineEl) {
      if (liveUserTranscript) {
        liveUserLineEl.hidden = false;
        liveUserLineEl.textContent = `${t('voiceYouSaid')}: ${liveUserTranscript}`;
      } else {
        liveUserLineEl.hidden = true;
        liveUserLineEl.textContent = '';
      }
    }

    if (liveYogiLineEl) {
      const brandName = (typeof character?.name === 'string' && character.name.trim()) ? character.name.trim() : t('brand');
      liveYogiLineEl.textContent = liveAssistantTranscript
        ? `${brandName}: ${liveAssistantTranscript}`
        : (voiceState.state === 'connecting' ? t('voiceConnecting') : t('voiceListening'));
    }

    if (liveMuteBtn) {
      const muteLabel = liveMuted ? t('voiceUnmute') : t('voiceMute');
      liveMuteBtn.setAttribute('aria-pressed', String(liveMuted));
      liveMuteBtn.setAttribute('aria-label', muteLabel);
      liveMuteBtn.title = muteLabel;
      liveMuteBtn.dataset.muted = String(liveMuted);
    }

    if (liveOpenPanelBtn) {
      const openLabel = tSafe('liveDockOpenPanel', locale === 'en' ? 'Open Panel' : '패널 열기');
      liveOpenPanelBtn.textContent = openLabel;
      liveOpenPanelBtn.title = openLabel;
      liveOpenPanelBtn.setAttribute('aria-label', openLabel);
    }

    if (liveStopBtn) {
      const stopLabel = t('voiceStop');
      liveStopBtn.setAttribute('aria-label', stopLabel);
      liveStopBtn.title = stopLabel;
    }
  }

  function handleSidePanelOpened() {
    liveVoiceSurface = 'sidepanel';
    renderLiveChatDock();
  }

  function mount(shadowRoot) {
    root = shadowRoot;
    dockEl = document.createElement('div');
    dockEl.className = 'yogi-dock-layer gb-root';

    // Collapsed frosted pill
    pillEl = document.createElement('div');
    pillEl.className = 'yogi-pill gb-enter';
    pillEl.innerHTML = `
      <span class="yogi-pill-avatar"></span>
      <span class="yogi-pill-label"></span>
      <button type="button" class="yogi-pill-mic" aria-label="Voice">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><line x1="12" x2="12" y1="19" y2="22"/></svg>
      </button>
    `;
    pillAvatarEl = pillEl.querySelector('.yogi-pill-avatar');
    pillLabelEl = pillEl.querySelector('.yogi-pill-label');
    pillMicBtn = pillEl.querySelector('.yogi-pill-mic');

    pillEl.addEventListener('click', (e) => {
      if (e.target.closest('.yogi-pill-mic')) return;
      setExpanded(true);
    });
    pillMicBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      setExpanded(true);
      globalThis.YogiContent.VoiceClient?.toggle();
    });

    // Expanded 360px Grok Bot panel
    panelEl = document.createElement('section');
    panelEl.className = 'yogi-panel gb-enter';
    panelEl.setAttribute('aria-label', 'Yogi Companion');
    panelEl.hidden = true;
    panelEl.innerHTML = `
      <header class="yogi-panel-header">
        <div class="yogi-panel-brand">
          <span class="yogi-panel-avatar" style="display:inline-grid;place-items:center;width:24px;height:24px;flex:none"></span>
          <span class="yogi-panel-title" data-role="brand">요기</span>
          <span class="gb-chip" data-role="statusChip" data-state="idle">
            <span class="gb-chip-dot"></span>
            <span data-role="statusText">대기 중</span>
          </span>
        </div>
        <div class="yogi-panel-controls">
          <button type="button" class="gb-icon-btn" data-act="new" title="New task">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>
          </button>
          <button type="button" class="gb-icon-btn" data-act="settings" title="Settings">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.85 1 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z"/></svg>
          </button>
          <button type="button" class="gb-icon-btn" data-act="min" title="Minimize">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M5 12h14"/></svg>
          </button>
          <button type="button" class="gb-icon-btn" data-act="close" title="Close">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M18 6 6 18M6 6l12 12"/></svg>
          </button>
        </div>
      </header>

      <div class="yogi-timeline" data-role="timeline"></div>

      <div class="yogi-voice-bar" data-role="voiceBar" hidden>
        <div style="display:flex;align-items:center;gap:10px;min-width:0">
          <span class="yogi-waveform" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i></span>
          <span data-role="voiceBarText" style="font-size:12.5px;color:var(--gb-ink-secondary);overflow:hidden;text-overflow:ellipsis;white-space:nowrap"></span>
        </div>
        <button type="button" class="gb-btn gb-btn-sm gb-btn-danger" data-act="stopVoice"></button>
      </div>

      <form class="yogi-composer-wrap" data-role="form">
        <div class="yogi-composer">
          <input type="text" data-role="input" autocomplete="off">
          <button type="button" class="yogi-pill-mic" data-act="voice" aria-label="Voice">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><line x1="12" x2="12" y1="19" y2="22"/></svg>
          </button>
          <button type="submit" class="yogi-send-btn" data-role="send" aria-label="Send">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M12 19V5M5 12l7-7 7 7"/></svg>
          </button>
        </div>
      </form>
    `;

    panelAvatarEl = panelEl.querySelector('.yogi-panel-avatar');
    statusChipEl = panelEl.querySelector('[data-role="statusChip"]');
    statusTextEl = panelEl.querySelector('[data-role="statusText"]');
    timelineEl = panelEl.querySelector('[data-role="timeline"]');
    voiceBarEl = panelEl.querySelector('[data-role="voiceBar"]');
    voiceBarTextEl = panelEl.querySelector('[data-role="voiceBarText"]');
    inputEl = panelEl.querySelector('[data-role="input"]');
    voiceOrbBtn = panelEl.querySelector('[data-act="voice"]');
    sendBtn = panelEl.querySelector('[data-role="send"]');

    panelEl.querySelector('[data-act="new"]').addEventListener('click', () => {
      chrome.runtime.sendMessage({ type: 'YOGI_CLEAR_CHAT' }).catch(() => {});
    });
    panelEl.querySelector('[data-act="settings"]').addEventListener('click', () => {
      chrome.runtime.sendMessage({ type: 'YOGI_OPEN_SETTINGS' }).catch(() => {});
    });
    panelEl.querySelector('[data-act="min"]').addEventListener('click', () => setExpanded(false));
    panelEl.querySelector('[data-act="close"]').addEventListener('click', () => {
      globalThis.YogiContent.VoiceClient?.stop();
      chrome.runtime.sendMessage({ type: 'YOGI_STOP_TASK' }).catch(() => {});
      setHidden(true);
    });
    panelEl.querySelector('[data-act="stopVoice"]').addEventListener('click', () => {
      globalThis.YogiContent.VoiceClient?.stop();
    });
    voiceOrbBtn.addEventListener('click', () => {
      globalThis.YogiContent.VoiceClient?.toggle();
    });

    panelEl.querySelector('[data-role="form"]').addEventListener('submit', (e) => {
      e.preventDefault();
      if (taskState?.status === 'running') {
        chrome.runtime.sendMessage({ type: 'YOGI_STOP_TASK' }).catch(() => {});
        return;
      }
      const goal = inputEl.value.trim();
      if (!goal) return;
      inputEl.value = '';
      if (taskState?.status === 'awaiting_approval' && taskState.pendingApproval) {
        chrome.runtime.sendMessage({
          type: 'YOGI_RESOLVE_APPROVAL',
          taskId: taskState.taskId,
          decision: 'select',
          option: goal,
        }).catch(() => {});
        return;
      }
      submitGoal(goal);
    });

    // Dedicated compact bottom floating Live Voice Chat dock (shown ONLY on surface === 'bottom_bar')
    liveChatDockEl = document.createElement('section');
    liveChatDockEl.id = 'yogi-live-chat-dock';
    liveChatDockEl.className = 'yogi-live-chat-dock gb-root';
    liveChatDockEl.setAttribute('aria-label', 'Yogi live voice chat');
    liveChatDockEl.hidden = true;
    liveChatDockEl.innerHTML = `
      <div class="yogi-live-dock-avatar" data-role="liveAvatar"></div>
      <div class="yogi-live-dock-body">
        <div class="yogi-live-dock-meta">
          <span class="yogi-live-dock-status" data-role="liveStatus"></span>
          <span class="yogi-live-dock-bars" data-role="liveBars" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i></span>
        </div>
        <div class="yogi-live-dock-transcripts">
          <div class="yogi-live-dock-line yogi-live-dock-user" data-role="liveUserLine" hidden></div>
          <div class="yogi-live-dock-line yogi-live-dock-yogi" data-role="liveYogiLine"></div>
        </div>
      </div>
      <div class="yogi-live-dock-controls">
        <button type="button" class="yogi-live-dock-btn" data-act="liveMute" aria-pressed="false" aria-label="Mute">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><line x1="12" x2="12" y1="19" y2="22"/></svg>
        </button>
        <button type="button" class="yogi-live-dock-open" data-act="liveOpenPanel">패널 열기</button>
        <button type="button" class="yogi-live-dock-btn yogi-live-dock-stop" data-act="liveStop" aria-label="End voice">×</button>
      </div>
    `;
    liveAvatarEl = liveChatDockEl.querySelector('[data-role="liveAvatar"]');
    liveStatusEl = liveChatDockEl.querySelector('[data-role="liveStatus"]');
    liveBarsEl = liveChatDockEl.querySelector('[data-role="liveBars"]');
    liveUserLineEl = liveChatDockEl.querySelector('[data-role="liveUserLine"]');
    liveYogiLineEl = liveChatDockEl.querySelector('[data-role="liveYogiLine"]');
    liveMuteBtn = liveChatDockEl.querySelector('[data-act="liveMute"]');
    liveOpenPanelBtn = liveChatDockEl.querySelector('[data-act="liveOpenPanel"]');
    liveStopBtn = liveChatDockEl.querySelector('[data-act="liveStop"]');

    liveMuteBtn.addEventListener('click', () => {
      const nextMuted = !liveMuted;
      liveMuted = nextMuted;
      renderLiveChatDock();
      globalThis.YogiContent.VoiceClient?.setMuted?.(nextMuted);
    });
    liveOpenPanelBtn.addEventListener('click', () => {
      liveVoiceSurface = 'sidepanel';
      renderLiveChatDock();
      chrome.runtime.sendMessage({ type: 'YOGI_OPEN_SIDEPANEL_FROM_VOICE' }).catch(() => {});
    });
    liveStopBtn.addEventListener('click', () => {
      liveVoiceSurface = 'sidepanel';
      renderLiveChatDock();
      globalThis.YogiContent.VoiceClient?.stop?.();
    });

    globalThis.YogiContent.VoiceClient?.subscribe((vs) => {
      const prevState = voiceState.state;
      if (vs.ended || vs.state === 'idle' || vs.state === 'error') {
        liveVoiceSurface = 'sidepanel';
        liveMuted = false;
        liveMicLevel = 0;
        liveUserTranscript = '';
        liveAssistantTranscript = '';
        voiceState = {
          state: vs.state === 'error' ? 'error' : 'idle',
          transcript: '',
          userTranscript: '',
          muted: false,
          micLevel: 0,
          surface: 'sidepanel',
          error: vs.error || '',
        };
        renderLiveChatDock();
        if (!hidden) render();
        return;
      }

      if (vs.surface !== undefined) liveVoiceSurface = vs.surface;
      if (vs.muted !== undefined) liveMuted = Boolean(vs.muted);
      if (vs.micLevel !== undefined) liveMicLevel = Number(vs.micLevel) || 0;
      if (typeof vs.userTranscript === 'string' && vs.userTranscript.trim()) {
        liveUserTranscript = vs.userTranscript.trim();
      }
      if (typeof vs.transcript === 'string' && vs.transcript.trim()) {
        liveAssistantTranscript = vs.transcript.trim();
      } else if (typeof vs.assistantTranscriptDone === 'string' && vs.assistantTranscriptDone.trim()) {
        liveAssistantTranscript = vs.assistantTranscriptDone.trim();
      }

      voiceState = {
        ...voiceState,
        state: vs.state || voiceState.state,
        transcript: vs.transcript !== undefined ? vs.transcript : voiceState.transcript,
        userTranscript: vs.userTranscript || voiceState.userTranscript,
        muted: liveMuted,
        micLevel: liveMicLevel,
        surface: liveVoiceSurface,
        error: vs.error !== undefined ? (vs.error || '') : voiceState.error,
      };

      renderLiveChatDock();
      // Keep the expanded Companion Panel hidden while only bottom_bar live dock is active.
      if (!hidden && (vs.state !== prevState || vs.transcript !== undefined || vs.error)) {
        render();
      }
    });

    dockEl.append(pillEl, panelEl);
    root.append(dockEl, liveChatDockEl);
    syncHostVisibilityAttr();
    render();
    loadCharacterPrefs();
    chrome.storage?.onChanged?.addListener((changes, area) => {
      if (area === 'sync' && changes.yogiCharacter) {
        character = changes.yogiCharacter.newValue || null;
        render();
      } else if (area === 'local' && (changes.yogiActiveCustomPet || changes.yogiPlanIsPaid)) {
        if (changes.yogiActiveCustomPet) customPet = changes.yogiActiveCustomPet.newValue || null;
        if (changes.yogiPlanIsPaid) isProOrMax = Boolean(changes.yogiPlanIsPaid.newValue);
        render();
      }
    });
  }

  function submitGoal(goal) {
    // Immediate zero-dead-time acknowledgement (<150ms)
    const optimistic = {
      ...(taskState || {}),
      status: 'running',
      liveStatus: t('statusThinking'),
      error: null,
      pendingApproval: null,
      messages: [...(taskState?.messages || []), { role: 'user', text: goal }],
    };
    taskState = optimistic;
    render();
    chrome.runtime.sendMessage({ type: 'YOGI_START_TASK', goal }).then((resp) => {
      if (!resp?.ok) {
        taskState = {
          ...optimistic,
          status: 'error',
          error: resp?.error || '요청을 시작하지 못했어요.',
        };
        render();
      }
    }).catch(() => {});
  }

  function setExpanded(val) {
    expanded = Boolean(val);
    hidden = false;
    syncHostVisibilityAttr();
    render();
    if (expanded) setTimeout(() => inputEl?.focus(), 60);
  }

  function setHidden(val) {
    hidden = Boolean(val);
    if (dockEl) dockEl.hidden = hidden;
    syncHostVisibilityAttr();
  }

  function applyPrefs(prefs = {}) {
    if (prefs.locale) locale = prefs.locale;
    if (prefs.character !== undefined) character = prefs.character || null;
    if (prefs.customPet !== undefined) customPet = prefs.customPet || null;
    if (prefs.isProOrMax !== undefined) isProOrMax = Boolean(prefs.isProOrMax);
    render();
  }

  function sync({ prefs, taskState: nextState, expand, startVoice }) {
    if (prefs?.locale) locale = prefs.locale;
    if (prefs?.character !== undefined) character = prefs.character || null;
    if (prefs?.customPet !== undefined) customPet = prefs.customPet || null;
    if (prefs?.isProOrMax !== undefined) isProOrMax = Boolean(prefs.isProOrMax);
    if (nextState !== undefined) taskState = nextState;
    if (expand) setExpanded(true);
    if (startVoice) {
      setExpanded(true);
      globalThis.YogiContent.VoiceClient?.start();
    }
    render();
  }

  function computeBadge() {
    if (voiceState.state === 'listening' || voiceState.state === 'connecting') {
      return { state: 'listening', text: t('statusListening') };
    }
    if (voiceState.state === 'speaking') {
      return { state: 'listening', text: t('statusSpeaking') };
    }
    const st = taskState?.status;
    if (st === 'running') return { state: 'working', text: taskState.liveStatus || t('statusActing') };
    if (st === 'awaiting_approval') return { state: 'approval', text: t('statusApproval') };
    if (st === 'paused') return { state: 'idle', text: t('statusPaused') };
    if (st === 'done') return { state: 'listening', text: t('statusDone') };
    return { state: 'idle', text: t('statusIdle') };
  }

  function render() {
    if (!dockEl) return;
    dockEl.hidden = hidden;
    pillEl.hidden = expanded;
    panelEl.hidden = !expanded;
    syncHostVisibilityAttr();
    syncAccentTheme();

    const badge = computeBadge();
    const voiceActive = ['connecting', 'listening', 'speaking'].includes(voiceState.state);
    const avatarState = taskState?.status || (voiceActive ? 'running' : 'idle');
    renderAvatars(avatarState);
    renderLiveChatDock();

    const brandName = (typeof character?.name === 'string' && character.name.trim()) ? character.name.trim() : t('brand');
    pillLabelEl.textContent = badge.state === 'idle' ? brandName : badge.text;
    pillMicBtn.dataset.active = String(voiceActive);
    voiceOrbBtn.dataset.active = String(voiceActive);

    panelEl.querySelector('[data-role="brand"]').textContent = brandName;
    statusChipEl.dataset.state = badge.state;
    statusTextEl.textContent = badge.text;
    inputEl.placeholder = t('composerPlaceholder');

    // Swap send button to Stop icon while running
    const isRunning = taskState?.status === 'running';
    sendBtn.innerHTML = isRunning
      ? '<svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="6" width="12" height="12" rx="2.5"/></svg>'
      : '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M12 19V5M5 12l7-7 7 7"/></svg>';
    sendBtn.setAttribute('aria-label', isRunning ? t('stop') : t('send'));

    // Live Voice Bar
    voiceBarEl.hidden = !voiceActive;
    if (voiceActive) {
      voiceBarTextEl.textContent = voiceState.transcript || (voiceState.state === 'connecting' ? t('voiceConnecting') : t('voiceListening'));
      panelEl.querySelector('[data-act="stopVoice"]').textContent = t('voiceStop');
    }

    // Timeline
    timelineEl.innerHTML = '';
    const messages = taskState?.messages || [];

    if (!messages.length && !taskState?.error && !voiceState.error) {
      const empty = document.createElement('div');
      empty.className = 'yogi-empty';
      empty.innerHTML = `
        <div class="yogi-empty-title">${t('panelEmptyTitle')}</div>
        <div class="yogi-empty-sub">${t('panelEmptySub')}</div>
        <div class="yogi-suggestions">
          <button type="button" class="yogi-suggestion">${t('suggSearch')}</button>
          <button type="button" class="yogi-suggestion">${t('suggSummarize')}</button>
          <button type="button" class="yogi-suggestion">${t('suggScroll')}</button>
        </div>
      `;
      empty.querySelectorAll('.yogi-suggestion').forEach((btn) => {
        btn.addEventListener('click', () => submitGoal(btn.textContent));
      });
      timelineEl.append(empty);
    } else {
      for (const msg of messages) {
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
      }
    }

    // Live thinking / step shimmer pill & Grok Bot Plan Checklist
    if (Array.isArray(taskState?.plan) && taskState.plan.length > 0) {
      const planCard = document.createElement('div');
      planCard.className = 'yogi-plan-card gb-enter';
      const head = document.createElement('div');
      head.className = 'yogi-plan-head';
      head.textContent = t('planCardTitle');
      const list = document.createElement('div');
      list.className = 'yogi-plan-list';
      taskState.plan.forEach((step, idx) => {
        const row = document.createElement('div');
        row.className = 'yogi-plan-row';
        row.dataset.status = step.status || 'pending';
        row.style.animationDelay = `${idx * 40}ms`;
        const icon = document.createElement('span');
        icon.className = 'yogi-plan-icon';
        if (step.status === 'done') {
          icon.innerHTML = '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>';
        } else if (step.status === 'active') {
          icon.innerHTML = '<span class="yogi-plan-pulse"></span>';
        }
        const txt = document.createElement('span');
        txt.className = 'yogi-plan-text';
        txt.textContent = step.title || '';
        row.append(icon, txt);
        list.append(row);
      });
      planCard.append(head, list);
      timelineEl.append(planCard);
    }

    if (isRunning) {
      const live = document.createElement('div');
      live.className = 'yogi-step-live gb-enter';
      live.innerHTML = `<span class="gb-dots"><i></i><i></i><i></i></span><span class="gb-shimmer-text"></span>`;
      live.querySelector('.gb-shimmer-text').textContent = taskState.liveStatus || t('statusThinking');
      timelineEl.append(live);
    }

    // Grok Bot Needs your OK Approval / Choice / Handoff Card
    if (taskState?.status === 'awaiting_approval' && taskState.pendingApproval) {
      const pa = taskState.pendingApproval;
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
            chrome.runtime.sendMessage({ type: 'YOGI_RESOLVE_APPROVAL', decision: 'select', option: opt }).catch(() => {});
          });
          actBox.append(btn);
        });
      } else {
        const okBtn = document.createElement('button');
        okBtn.type = 'button';
        okBtn.className = 'gb-btn gb-btn-sm gb-btn-primary';
        okBtn.textContent = pa.kind === 'handoff' ? t('handoffDoneBtn') : t('approveBtn');
        okBtn.addEventListener('click', () => {
          chrome.runtime.sendMessage({ type: 'YOGI_RESOLVE_APPROVAL', decision: 'approve' }).catch(() => {});
        });

        const noBtn = document.createElement('button');
        noBtn.type = 'button';
        noBtn.className = 'gb-btn gb-btn-sm gb-btn-secondary';
        noBtn.textContent = t('declineBtn');
        noBtn.addEventListener('click', () => {
          chrome.runtime.sendMessage({ type: 'YOGI_RESOLVE_APPROVAL', decision: 'decline' }).catch(() => {});
        });
        actBox.append(okBtn, noBtn);
      }

      // Inline freeform reply inside every ask_user / approval / handoff card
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
          taskId: taskState.taskId,
          decision: 'select',
          option: val,
        }).catch(() => {});
      });
      card.append(replyForm);
      timelineEl.append(card);
    }

    // Paused resume card
    if (taskState?.status === 'paused') {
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
        chrome.runtime.sendMessage({ type: 'YOGI_RESUME_TASK' }).catch(() => {});
      });
      pauseCard.querySelector('[data-act="stop"]').addEventListener('click', () => {
        chrome.runtime.sendMessage({ type: 'YOGI_STOP_TASK' }).catch(() => {});
      });
      timelineEl.append(pauseCard);
    }

    // Errors (non-expert friendly)
    const errText = taskState?.error || (voiceState.state === 'error' ? voiceState.error : '');
    if (errText) {
      const errBox = document.createElement('div');
      errBox.className = 'yogi-bubble-error gb-enter';
      errBox.textContent = errText;
      timelineEl.append(errBox);
    }

    timelineEl.scrollTop = timelineEl.scrollHeight;
  }

  return Object.freeze({ mount, sync, applyPrefs, setExpanded, setHidden, handleSidePanelOpened });
})();
