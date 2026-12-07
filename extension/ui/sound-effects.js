// Simple Light Tactile Sound Effects for Yogi v2.10.0 (Pure Web Audio API).
// Strictly scoped to: (1) Confetti celebrations, (2) Onboarding transitions, (3) First-Use Guide transitions.
// Zero sounds on ordinary clicks, chat typing, background polling, or errors.
// Obeys chrome.storage.sync.soundEffectsEnabled (default true; instant no-op when false).

(function initYogiSoundEffects(global) {
  const MAX_GAIN = 0.14;
  let cachedEnabled = true;
  let audioCtx = null;

  async function refreshEnabledPref() {
    try {
      const res = await global.chrome?.storage?.sync?.get?.(['soundEffectsEnabled']);
      if (res && typeof res.soundEffectsEnabled === 'boolean') {
        cachedEnabled = res.soundEffectsEnabled;
      }
    } catch {}
    return cachedEnabled;
  }

  try {
    void refreshEnabledPref();
    global.chrome?.storage?.onChanged?.addListener?.((changes, area) => {
      if (area === 'sync' && changes?.soundEffectsEnabled) {
        cachedEnabled = changes.soundEffectsEnabled.newValue !== false;
      }
    });
  } catch {}

  function getAudioContext() {
    const Ctor = global.AudioContext || global.webkitAudioContext;
    if (typeof Ctor !== 'function') return null;
    try {
      if (!audioCtx || audioCtx.state === 'closed') {
        audioCtx = new Ctor();
      }
      if (audioCtx.state === 'suspended' && typeof audioCtx.resume === 'function') {
        audioCtx.resume().catch(() => {});
      }
      return audioCtx;
    } catch {
      return null;
    }
  }

  function scheduleTone(ctx, { freq, startOffset = 0, duration = 0.08, type = 'sine', gainPeak = 0.10 } = {}) {
    if (!ctx) return;
    try {
      const now = ctx.currentTime + startOffset;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, now);
      const peak = Math.min(MAX_GAIN, Math.max(0.01, gainPeak));
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(peak, now + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + duration + 0.02);
    } catch {}
  }

  async function isEnabled(explicitOverride) {
    if (typeof explicitOverride === 'boolean') return explicitOverride;
    const pref = await refreshEnabledPref();
    return pref !== false;
  }

  // Ultra-light soft woody/marimba tap (~60ms) — Guide step transition ONLY
  async function playGuideStep(opts = {}) {
    if (!(await isEnabled(opts?.enabled))) return false;
    const ctx = getAudioContext();
    if (!ctx) return false;
    scheduleTone(ctx, { freq: 587.33, startOffset: 0, duration: 0.06, type: 'triangle', gainPeak: 0.09 });
    return true;
  }

  // Gentle airy 2-note rising chime (~180ms) — Onboarding / Live Voice transition ONLY
  async function playOnboardingVoice(opts = {}) {
    if (!(await isEnabled(opts?.enabled))) return false;
    const ctx = getAudioContext();
    if (!ctx) return false;
    scheduleTone(ctx, { freq: 523.25, startOffset: 0, duration: 0.09, type: 'sine', gainPeak: 0.10 });
    scheduleTone(ctx, { freq: 659.25, startOffset: 0.08, duration: 0.11, type: 'sine', gainPeak: 0.11 });
    return true;
  }

  // Light sparkling 3-note major chord (~340ms) — Synced to Confetti launch ONLY
  async function playConfettiCelebrate(opts = {}) {
    if (!(await isEnabled(opts?.enabled))) return false;
    const ctx = getAudioContext();
    if (!ctx) return false;
    scheduleTone(ctx, { freq: 523.25, startOffset: 0, duration: 0.16, type: 'triangle', gainPeak: 0.10 });
    scheduleTone(ctx, { freq: 659.25, startOffset: 0.07, duration: 0.19, type: 'sine', gainPeak: 0.11 });
    scheduleTone(ctx, { freq: 783.99, startOffset: 0.14, duration: 0.22, type: 'sine', gainPeak: 0.12 });
    return true;
  }

  function setSoundEffectsEnabledCache(enabled) {
    cachedEnabled = enabled !== false;
  }

  global.YogiSoundEffects = Object.freeze({
    playGuideStep,
    playOnboardingVoice,
    playConfettiCelebrate,
    refreshEnabledPref,
    setSoundEffectsEnabledCache,
  });
})(globalThis);
