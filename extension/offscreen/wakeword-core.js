// Pure Wake-Word Phrase Matcher & Cooldown Tracker (v2.5).
// Shared between offscreen SpeechRecognition host and Node unit tests.

(function initYogiWakeWordCore(global) {
  const DEFAULT_COOLDOWN_MS = 2500;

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

  global.YogiWakeWordCore = Object.freeze({
    DEFAULT_COOLDOWN_MS,
    normalizeTranscript,
    matchesWakePhrase,
    createWakeWordTracker,
  });
})(globalThis);
