// Yogi v2.2 Content Script Entrypoint — Shadow DOM mount, SoM overlay, character/pet sync & message router.
(() => {
  if (globalThis.__yogiV2Mounted) return;
  globalThis.__yogiV2Mounted = true;

  const HOST_ID = 'yogi-v2-shadow-host';
  const existing = document.getElementById(HOST_ID);
  if (existing) existing.remove();

  const host = document.createElement('div');
  host.id = HOST_ID;
  host.setAttribute('data-theme', 'system');
  host.setAttribute('data-yogi-driving', 'false');
  host.setAttribute('data-yogi-panel-visible', 'false');
  host.style.cssText = 'all: initial; position: fixed; z-index: 2147483646; pointer-events: none;';
  (document.documentElement || document.body).appendChild(host);

  const shadow = host.attachShadow({ mode: 'open' });

  for (const sheet of ['ui/tokens.css', 'ui/motion.css', 'ui/components.css']) {
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = chrome.runtime.getURL(sheet);
    shadow.appendChild(link);
  }

  const { Observer, Overlay, SomOverlay, Executor, VoiceClient, CompanionPanel } = globalThis.YogiContent;

  SomOverlay?.mount(shadow);

  Overlay.mount(shadow, {
    onInterrupt: (reason) => {
      Overlay.setDriving(false);
      chrome.runtime.sendMessage({ type: 'YOGI_PAUSE_TASK', reason }).catch(() => {});
    },
    onStop: () => {
      Overlay.setDriving(false);
      Overlay.clearAnnotations();
      chrome.runtime.sendMessage({ type: 'YOGI_STOP_TASK' }).catch(() => {});
    },
  });

  CompanionPanel.mount(shadow);

  function applyTheme(theme) {
    host.setAttribute('data-theme', theme || 'system');
  }

  async function refreshCharacterFromStorage() {
    try {
      const [sync, local] = await Promise.all([
        chrome.storage.sync.get(['yogiCharacter', 'subtitlesEnabled']),
        chrome.storage.local.get(['yogiActiveCustomPet', 'yogiPlanIsPaid']),
      ]);
      Overlay.setSubtitlesEnabled(sync?.subtitlesEnabled !== false);
      Overlay.setCharacter({
        character: sync?.yogiCharacter || null,
        customPet: local?.yogiActiveCustomPet || null,
        isProOrMax: Boolean(local?.yogiPlanIsPaid),
      });
    } catch {}
  }

  refreshCharacterFromStorage();

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (!msg || typeof msg.type !== 'string') return false;

    if (msg.type === 'YOGI_PING') {
      sendResponse({ mounted: true });
      return false;
    }

    if (msg.type === 'YOGI_SYNC_UI') {
      if (msg.prefs?.theme) applyTheme(msg.prefs.theme);
      if (msg.prefs?.locale) Overlay.updateLocale(msg.prefs.locale);
      if (msg.prefs?.subtitlesEnabled !== undefined) {
        Overlay.setSubtitlesEnabled(msg.prefs.subtitlesEnabled);
      }
      if (msg.prefs?.character !== undefined || msg.prefs?.customPet !== undefined) {
        Overlay.setCharacter({
          character: msg.prefs.character || null,
          customPet: msg.prefs.customPet || null,
          isProOrMax: Boolean(msg.prefs.isProOrMax),
          status: msg.taskState?.status || 'idle',
        });
      }
      Overlay.setDriving(msg.taskState?.status === 'running', msg.taskState?.liveStatus || '');
      if (msg.hidePanel) {
        CompanionPanel.setHidden(true);
      } else {
        CompanionPanel.sync({
          prefs: msg.prefs,
          taskState: msg.taskState,
          expand: msg.expand,
          startVoice: msg.startVoice,
        });
      }
      sendResponse({ ok: true });
      return false;
    }

    if (msg.type === 'YOGI_OBSERVE_PAGE') {
      try {
        sendResponse(Observer.observe());
      } catch (err) {
        sendResponse({ url: location.href, title: document.title, elements: [], pageText: '', error: err?.message });
      }
      return false;
    }

    if (msg.type === 'YOGI_SOM_SHOW') {
      const items = Observer.getSomItems();
      const count = SomOverlay ? SomOverlay.show(items) : 0;
      requestAnimationFrame(() => sendResponse({ ok: true, count }));
      return true;
    }

    if (msg.type === 'YOGI_SOM_HIDE') {
      SomOverlay?.hide();
      sendResponse({ ok: true });
      return false;
    }

    if (msg.type === 'YOGI_MOVE_CURSOR') {
      if (Number.isFinite(msg.x) && Number.isFinite(msg.y)) {
        Overlay.moveCursor(msg.x, msg.y, msg.label || '');
        if (msg.pulse) Overlay.pulseClick();
      }
      sendResponse({ ok: true });
      return false;
    }

    if (msg.type === 'YOGI_CLEAR_ANNOTATIONS') {
      Overlay.clearAnnotations();
      sendResponse({ ok: true });
      return false;
    }

    if (msg.type === 'YOGI_EXECUTE_ACTION') {
      Executor.execute(msg.action)
        .then((res) => sendResponse(res))
        .catch((err) => sendResponse({ outcome: 'error', detail: err?.message || 'exec_failed' }));
      return true;
    }

    if (msg.type === 'YOGI_VERIFY_FIELD') {
      Promise.resolve(Executor?.verifyField?.(msg))
        .then((res) => sendResponse(res || { verified: false, value: '' }))
        .catch(() => sendResponse({ verified: false, value: '' }));
      return true;
    }

    if (msg.type === 'YOGI_VOICE_EVENT') {
      VoiceClient.handleBackgroundEvent(msg);
      sendResponse({ ok: true });
      return false;
    }

    return false;
  });

  chrome.storage?.onChanged?.addListener((changes, area) => {
    if (area === 'sync') {
      if (changes.theme?.newValue) applyTheme(changes.theme.newValue);
      if (changes.locale?.newValue) {
        Overlay.updateLocale(changes.locale.newValue);
        CompanionPanel.sync({ prefs: { locale: changes.locale.newValue } });
      }
      if (changes.yogiCharacter || changes.subtitlesEnabled) {
        refreshCharacterFromStorage();
      }
    } else if (area === 'local' && (changes.yogiActiveCustomPet || changes.yogiPlanIsPaid)) {
      refreshCharacterFromStorage();
    }
  });
})();
