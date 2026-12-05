// Yogi v2 Content Script Entrypoint — Shadow DOM mount & message router.
(() => {
  if (globalThis.__yogiV2Mounted) return;
  globalThis.__yogiV2Mounted = true;

  const HOST_ID = 'yogi-v2-shadow-host';
  const existing = document.getElementById(HOST_ID);
  if (existing) existing.remove();

  const host = document.createElement('div');
  host.id = HOST_ID;
  host.setAttribute('data-theme', 'system');
  host.style.cssText = 'all: initial; position: fixed; z-index: 2147483646; pointer-events: none;';
  (document.documentElement || document.body).appendChild(host);

  const shadow = host.attachShadow({ mode: 'open' });

  // Load Grok Bot design system tokens, motion, and components exclusively inside Shadow DOM
  for (const sheet of ['ui/tokens.css', 'ui/motion.css', 'ui/components.css']) {
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = chrome.runtime.getURL(sheet);
    shadow.appendChild(link);
  }

  const { Observer, Overlay, Executor, VoiceClient, CompanionPanel } = globalThis.YogiContent;

  Overlay.mount(shadow, {
    onInterrupt: (reason) => {
      Overlay.setDriving(false);
      chrome.runtime.sendMessage({ type: 'YOGI_PAUSE_TASK', reason }).catch(() => {});
    },
    onStop: () => {
      Overlay.setDriving(false);
      chrome.runtime.sendMessage({ type: 'YOGI_STOP_TASK' }).catch(() => {});
    },
  });

  CompanionPanel.mount(shadow);

  function applyTheme(theme) {
    host.setAttribute('data-theme', theme || 'system');
  }

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (!msg || typeof msg.type !== 'string') return false;

    if (msg.type === 'YOGI_PING') {
      sendResponse({ mounted: true });
      return false;
    }

    if (msg.type === 'YOGI_SYNC_UI') {
      if (msg.prefs?.theme) applyTheme(msg.prefs.theme);
      if (msg.prefs?.locale) Overlay.updateLocale(msg.prefs.locale);
      Overlay.setDriving(msg.taskState?.status === 'running');
      CompanionPanel.sync({
        prefs: msg.prefs,
        taskState: msg.taskState,
        expand: msg.expand,
        startVoice: msg.startVoice,
      });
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

    if (msg.type === 'YOGI_EXECUTE_ACTION') {
      Executor.execute(msg.action)
        .then((res) => sendResponse(res))
        .catch((err) => sendResponse({ outcome: 'error', detail: err?.message || 'exec_failed' }));
      return true;
    }

    if (msg.type === 'YOGI_VOICE_EVENT') {
      VoiceClient.handleBackgroundEvent(msg);
      sendResponse({ ok: true });
      return false;
    }

    return false;
  });

  // React to live theme/locale changes from Settings
  chrome.storage?.onChanged?.addListener((changes, area) => {
    if (area !== 'sync') return;
    if (changes.theme?.newValue) applyTheme(changes.theme.newValue);
    if (changes.locale?.newValue) {
      Overlay.updateLocale(changes.locale.newValue);
      CompanionPanel.sync({ prefs: { locale: changes.locale.newValue } });
    }
  });
})();
