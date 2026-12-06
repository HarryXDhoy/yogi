// Pure Wake-Word Phrase Matcher, Cooldown Tracker & Dual-Engine Monitor (v2.6).
// Shared between offscreen SpeechRecognition/VAD host and Node unit tests.

(function initYogiWakeWordCore(global) {
  const DEFAULT_COOLDOWN_MS = 2500;

  const VAD_DEFAULTS = Object.freeze({
    tickMs: 150,
    rmsThreshold: 0.025,
    minBurstMs: 500,
    maxBurstMs: 2200,
    trailingSilenceMs: 450,
    maxAudioBytes: 256 * 1024,
    engineAErrorThreshold: 2,
    silentSpeechBurstThreshold: 2,
  });

  const ENGINE_A_IMMEDIATE_FALLBACK_ERRORS = new Set([
    'service-not-allowed',
    'not-allowed',
  ]);

  const ENGINE_A_COUNTED_FALLBACK_ERRORS = new Set([
    'network',
    'aborted',
    'audio-capture',
  ]);

  const KOREAN_PHRASES = Object.freeze([
    '헤이 요기',
    '헤이요기',
    '안녕 요기',
    '이봐 요기',
    '요기야',
    '요기 야',
    '요기아',
  ]);

  const ENGLISH_PHRASES = Object.freeze([
    'okay yogi',
    'ok yogi',
    'hey yogi',
    'hi yogi',
    'yo yogi',
  ]);

  function normalizeTranscript(raw) {
    if (typeof raw !== 'string') return '';
    return raw
      .toLowerCase()
      .replace(/[.,!?~'"`·:;()[\]{}<>…！？，。—–‘’“”]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function escapeRegex(str) {
    return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  function matchesWakePhrase(transcript) {
    const normalized = normalizeTranscript(transcript);
    if (!normalized) {
      return { matched: false, phrase: null };
    }

    for (const phrase of KOREAN_PHRASES) {
      const re = new RegExp(`(?:^|\\s)${escapeRegex(phrase)}(?=$|\\s)`);
      if (re.test(normalized)) {
        return { matched: true, phrase };
      }
    }

    for (const phrase of ENGLISH_PHRASES) {
      const re = new RegExp(`\\b${escapeRegex(phrase)}\\b`, 'i');
      if (re.test(normalized)) {
        return { matched: true, phrase };
      }
    }

    return { matched: false, phrase: null };
  }

  function createWakeWordTracker({ cooldownMs = DEFAULT_COOLDOWN_MS, now = () => Date.now() } = {}) {
    const effectiveCooldown = Number.isFinite(cooldownMs) && cooldownMs >= 0 ? cooldownMs : DEFAULT_COOLDOWN_MS;
    let lastTriggerAt = null;

    function processTranscript(transcript, { isFinal = false } = {}) {
      void isFinal;
      const match = matchesWakePhrase(transcript);
      if (!match.matched) {
        return { triggered: false, phrase: null };
      }
      const ts = Number(now());
      if (lastTriggerAt !== null && ts - lastTriggerAt < effectiveCooldown) {
        return { triggered: false, phrase: null };
      }
      lastTriggerAt = ts;
      return { triggered: true, phrase: match.phrase };
    }

    function reset() {
      lastTriggerAt = null;
    }

    return Object.freeze({
      processTranscript,
      reset,
    });
  }

  function computeRms(timeDomainBytes) {
    if (!timeDomainBytes || !timeDomainBytes.length) return 0;
    let sum = 0;
    for (let i = 0; i < timeDomainBytes.length; i++) {
      const v = (timeDomainBytes[i] - 128) / 128;
      sum += v * v;
    }
    return Math.sqrt(sum / timeDomainBytes.length);
  }

  function createWakeEngineMonitor({
    engineAErrorThreshold = VAD_DEFAULTS.engineAErrorThreshold,
    silentSpeechBurstThreshold = VAD_DEFAULTS.silentSpeechBurstThreshold,
  } = {}) {
    const errLimit = Number.isInteger(engineAErrorThreshold) && engineAErrorThreshold > 0
      ? engineAErrorThreshold
      : VAD_DEFAULTS.engineAErrorThreshold;
    const burstLimit = Number.isInteger(silentSpeechBurstThreshold) && silentSpeechBurstThreshold > 0
      ? silentSpeechBurstThreshold
      : VAD_DEFAULTS.silentSpeechBurstThreshold;

    let mode = 'speech_recognition'; // 'speech_recognition' | 'vad_fallback'
    let engineAStarted = false;
    let engineAResultCount = 0;
    let engineAErrorCount = 0;
    let unansweredBursts = 0;
    let fallbackReason = '';

    function switchMode(reason) {
      if (mode === 'vad_fallback') {
        return { switched: false, mode, reason: fallbackReason };
      }
      mode = 'vad_fallback';
      fallbackReason = reason;
      return { switched: true, mode, reason };
    }

    function markEngineAUnavailable() {
      return switchMode('unavailable');
    }

    function recordEngineAStart() {
      engineAStarted = true;
    }

    function recordEngineAResult() {
      engineAResultCount += 1;
      engineAErrorCount = 0;
      unansweredBursts = 0;
    }

    function recordEngineAError(rawCode) {
      if (mode === 'vad_fallback') {
        return { switched: false, mode, reason: fallbackReason };
      }
      const code = String(rawCode || 'error').trim().toLowerCase();
      if (code === 'no-speech') {
        return { switched: false, mode, reason: '' };
      }
      if (ENGINE_A_IMMEDIATE_FALLBACK_ERRORS.has(code)) {
        engineAErrorCount = Math.max(engineAErrorCount + 1, errLimit);
        return switchMode(`error:${code}`);
      }
      if (ENGINE_A_COUNTED_FALLBACK_ERRORS.has(code) || code === 'start-failed') {
        engineAErrorCount += 1;
        if (engineAErrorCount >= errLimit) {
          return switchMode(`error:${code}`);
        }
        return { switched: false, mode, reason: '' };
      }
      engineAErrorCount += 1;
      if (engineAErrorCount >= errLimit) {
        return switchMode(`error:${code}`);
      }
      return { switched: false, mode, reason: '' };
    }

    function recordSpeechBurstComplete({ hadEngineAResultSinceBurstStart = false } = {}) {
      if (mode === 'vad_fallback') {
        return { switched: false, mode, reason: fallbackReason };
      }
      if (hadEngineAResultSinceBurstStart) {
        unansweredBursts = 0;
        return { switched: false, mode, reason: '' };
      }
      unansweredBursts += 1;
      if (unansweredBursts >= burstLimit) {
        return switchMode('silent_bursts');
      }
      return { switched: false, mode, reason: '' };
    }

    function getState() {
      return {
        mode,
        engineAStarted,
        engineAResultCount,
        engineAErrorCount,
        unansweredBursts,
        fallbackReason,
      };
    }

    function reset() {
      mode = 'speech_recognition';
      engineAStarted = false;
      engineAResultCount = 0;
      engineAErrorCount = 0;
      unansweredBursts = 0;
      fallbackReason = '';
    }

    return Object.freeze({
      markEngineAUnavailable,
      recordEngineAStart,
      recordEngineAResult,
      recordEngineAError,
      recordSpeechBurstComplete,
      getState,
      reset,
    });
  }

  global.YogiWakeWordCore = Object.freeze({
    DEFAULT_COOLDOWN_MS,
    VAD_DEFAULTS,
    normalizeTranscript,
    matchesWakePhrase,
    createWakeWordTracker,
    computeRms,
    createWakeEngineMonitor,
  });
})(globalThis);
