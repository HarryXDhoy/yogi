// Content-side bridge for Gemini-Live-style OpenAI Realtime Voice.
globalThis.YogiContent = globalThis.YogiContent || {};

globalThis.YogiContent.VoiceClient = (() => {
  let state = 'idle'; // idle | connecting | listening | speaking | error
  let startedLocally = false;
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
    startedLocally = true;
    emit({ state: 'connecting' });
    try {
      const resp = await chrome.runtime.sendMessage({ type: 'YOGI_VOICE_START' });
      if (!startedLocally) return;
      if (!resp?.ok) {
        startedLocally = false;
        emit({ state: 'error', error: resp?.error || '음성을 시작하지 못했어요.' });
        return;
      }
      if (state === 'connecting') {
        emit({ state: 'listening' });
      }
    } catch (err) {
      if (!startedLocally) return;
      startedLocally = false;
      emit({ state: 'error', error: err?.message || '음성을 시작하지 못했어요.' });
    }
  }

  async function stop() {
    startedLocally = false;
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
      startedLocally = false;
      emit({ state: 'idle', ended: true });
    } else {
      if (msg.state === 'error') startedLocally = false;
      emit({
        state: msg.state || state,
        transcript: msg.transcript,
        assistantTranscriptDone: msg.assistantTranscriptDone,
        userTranscript: msg.userTranscript,
        error: msg.error,
      });
    }
  }

  // Only release microphone on pagehide if this tab locally initiated the voice session
  window.addEventListener('pagehide', () => {
    if (startedLocally && state !== 'idle') {
      startedLocally = false;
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
