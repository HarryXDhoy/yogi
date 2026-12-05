// Content-side bridge for Gemini-Live-style OpenAI Realtime Voice.
globalThis.YogiContent = globalThis.YogiContent || {};

globalThis.YogiContent.VoiceClient = (() => {
  let state = 'idle'; // idle | connecting | listening | speaking | error
  let listeners = new Set();

  function emit(detail) {
    state = detail.state || state;
    for (const fn of listeners) fn({ state, ...detail });
  }

  function subscribe(fn) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  }

  async function start() {
    if (state === 'connecting' || state === 'listening' || state === 'speaking') return;
    emit({ state: 'connecting' });
    try {
      const resp = await chrome.runtime.sendMessage({ type: 'YOGI_VOICE_START' });
      if (!resp?.ok) {
        emit({ state: 'error', error: resp?.error || '음성을 시작하지 못했어요.' });
        return;
      }
      emit({ state: 'listening' });
    } catch (err) {
      emit({ state: 'error', error: err?.message || '음성을 시작하지 못했어요.' });
    }
  }

  async function stop() {
    if (state === 'idle') return;
    emit({ state: 'idle' });
    await chrome.runtime.sendMessage({ type: 'YOGI_VOICE_STOP' }).catch(() => {});
  }

  function toggle() {
    if (state === 'idle' || state === 'error') return start();
    return stop();
  }

  function handleBackgroundEvent(msg) {
    if (msg.state === 'ended') {
      emit({ state: 'idle' });
    } else {
      emit({ state: msg.state || state, transcript: msg.transcript, error: msg.error });
    }
  }

  // Always release microphone immediately on page navigation/unload
  window.addEventListener('pagehide', () => {
    if (state !== 'idle') {
      chrome.runtime.sendMessage({ type: 'YOGI_VOICE_STOP' }).catch(() => {});
    }
  });

  return Object.freeze({
    getState: () => state,
    subscribe,
    start,
    stop,
    toggle,
    handleBackgroundEvent,
  });
})();
