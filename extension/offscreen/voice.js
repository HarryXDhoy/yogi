// Offscreen WebRTC Audio Host & Dual-Engine Wake-Word Listener for OpenAI Realtime API (v2.6).
// Handles bidirectional audio, safe response.cancel barge-in, non-fatal error resilience,
// live mic energy metering, 1-click mute toggle, user/AI transcripts, instant mic release,
// and active-MediaStream dual-engine wake detection (SpeechRecognition + local VAD fallback).
(() => {
  let pc = null;
  let dc = null;
  let localStream = null;
  let audioCtx = null;
  let levelTimer = null;
  let isMuted = false;

  // Dual-engine wake-word state
  let wakeStream = null;
  let wakeVadAudioCtx = null;
  let wakeVadTimer = null;
  let wakeRecorderState = null;
  let wakeRecognition = null;
  let wakeEnabled = false;
  let wakeLocale = 'ko';
  let wakeRestartTimer = null;
  let wakeErrorCount = 0;
  let wakeSeq = 0;
  let wakeEngineMode = 'speech_recognition'; // 'speech_recognition' | 'vad_fallback'
  let wakeCheckInFlight = false;
  let vadBurstActive = false;
  let vadBurstStartAt = 0;
  let vadLastSpeechAt = 0;
  let vadBurstSawEngineAResult = false;

  const remoteAudio = document.getElementById('remoteAudio');
  const wakeCore = globalThis.YogiWakeWordCore || null;
  const wakeTracker = wakeCore?.createWakeWordTracker?.() || null;
  const wakeMonitor = wakeCore?.createWakeEngineMonitor?.() || null;
  const VAD_CFG = wakeCore?.VAD_DEFAULTS || {
    tickMs: 150,
    rmsThreshold: 0.025,
    minBurstMs: 500,
    maxBurstMs: 2200,
    trailingSilenceMs: 450,
    maxAudioBytes: 256 * 1024,
    engineAErrorThreshold: 2,
    silentSpeechBurstThreshold: 2,
  };

  function computeRms(buf) {
    if (wakeCore?.computeRms) return wakeCore.computeRms(buf);
    if (!buf || !buf.length) return 0;
    let sum = 0;
    for (let i = 0; i < buf.length; i++) {
      const v = (buf[i] - 128) / 128;
      sum += v * v;
    }
    return Math.sqrt(sum / buf.length);
  }

  async function blobToBase64(blob) {
    const buffer = await blob.arrayBuffer();
    const bytes = new Uint8Array(buffer);
    let binary = '';
    const chunkSize = 0x4000;
    for (let i = 0; i < bytes.length; i += chunkSize) {
      binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
    }
    return btoa(binary);
  }

  function notifyWakeState(state, extra = {}) {
    chrome.runtime.sendMessage({
      type: 'OFFSCREEN_WAKEWORD_STATE',
      state,
      ...extra,
    }).catch(() => {});
  }

  function playWakeChime() {
    try {
      const AudioCtx = globalThis.AudioContext || globalThis.webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const now = ctx.currentTime;
      const notes = [587.33, 880]; // D5 -> A5 gentle 2-note chime
      notes.forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, now + idx * 0.09);
        gain.gain.setValueAtTime(0.0001, now + idx * 0.09);
        gain.gain.exponentialRampToValueAtTime(0.06, now + idx * 0.09 + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.09 + 0.22);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now + idx * 0.09);
        osc.stop(now + idx * 0.09 + 0.24);
      });
      setTimeout(() => {
        try { ctx.close(); } catch {}
      }, 450);
    } catch {}
  }

  function clearWakeRestartTimer() {
    if (wakeRestartTimer !== null) {
      clearTimeout(wakeRestartTimer);
      wakeRestartTimer = null;
    }
  }

  function teardownWakeRecognition() {
    clearWakeRestartTimer();
    const rec = wakeRecognition;
    wakeRecognition = null;
    if (!rec) return;
    rec.onstart = null;
    rec.onresult = null;
    rec.onerror = null;
    rec.onend = null;
    try { rec.stop(); } catch {}
    try { rec.abort(); } catch {}
  }

  function teardownWakeRecorder() {
    const state = wakeRecorderState;
    wakeRecorderState = null;
    if (!state) return;
    state.discard = true;
    const rec = state.recorder;
    if (!rec) return;
    rec.ondataavailable = null;
    rec.onstop = null;
    rec.onerror = null;
    try {
      if (rec.state !== 'inactive') rec.stop();
    } catch {}
  }

  function teardownWakeVad() {
    if (wakeVadTimer !== null) {
      clearInterval(wakeVadTimer);
      wakeVadTimer = null;
    }
    if (wakeVadAudioCtx) {
      try { wakeVadAudioCtx.close(); } catch {}
      wakeVadAudioCtx = null;
    }
    vadBurstActive = false;
    vadBurstStartAt = 0;
    vadLastSpeechAt = 0;
    vadBurstSawEngineAResult = false;
  }

  function teardownWakeStream() {
    const stream = wakeStream;
    wakeStream = null;
    if (!stream) return;
    try {
      stream.getTracks().forEach((track) => {
        try { track.onended = null; } catch {}
        try { track.stop(); } catch {}
      });
    } catch {}
  }

  function teardownWakeResources() {
    teardownWakeRecognition();
    teardownWakeRecorder();
    teardownWakeVad();
    teardownWakeStream();
    wakeCheckInFlight = false;
    wakeErrorCount = 0;
    wakeEngineMode = 'speech_recognition';
    wakeMonitor?.reset?.();
  }

  function stopWakeWord({ notifyOff = false } = {}) {
    wakeSeq += 1;
    wakeEnabled = false;
    teardownWakeResources();
    if (notifyOff) {
      notifyWakeState('off');
    }
  }

  function handleWakeWordMatch({ phrase, transcript, engine }) {
    // Immediately release wakeStream + MediaRecorder + SpeechRecognition BEFORE WebRTC Live Voice acquires the mic
    stopWakeWord({ notifyOff: false });
    playWakeChime();
    notifyWakeState('paused_for_voice');
    chrome.runtime.sendMessage({
      type: 'OFFSCREEN_WAKEWORD_DETECTED',
      phrase,
      transcript,
      engine,
      ts: Date.now(),
    }).catch(() => {});
  }

  function resolveRecorderMimeType() {
    const MR = globalThis.MediaRecorder;
    if (!MR || typeof MR.isTypeSupported !== 'function') return '';
    for (const candidate of ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus', 'audio/ogg']) {
      try {
        if (MR.isTypeSupported(candidate)) return candidate;
      } catch {}
    }
    return '';
  }

  function startVadBurstRecorder(seq) {
    if (!wakeEnabled || seq !== wakeSeq || pc !== null || wakeEngineMode !== 'vad_fallback') return;
    if (!wakeStream || wakeRecorderState || wakeCheckInFlight) return;
    const MR = globalThis.MediaRecorder;
    if (typeof MR !== 'function') return;

    const mimeType = resolveRecorderMimeType();
    let recorder;
    try {
      recorder = mimeType
        ? new MR(wakeStream, { mimeType, audioBitsPerSecond: 24000 })
        : new MR(wakeStream);
    } catch {
      try {
        recorder = new MR(wakeStream);
      } catch {
        return;
      }
    }

    const state = {
      recorder,
      chunks: [],
      mimeType: recorder.mimeType || mimeType || 'audio/webm',
      startedAt: Date.now(),
      durationMs: 0,
      discard: false,
    };
    wakeRecorderState = state;

    recorder.ondataavailable = (event) => {
      if (event?.data && event.data.size > 0) {
        state.chunks.push(event.data);
      }
    };

    recorder.onerror = () => {
      if (wakeRecorderState === state) {
        wakeRecorderState = null;
      }
      state.discard = true;
    };

    recorder.onstop = async () => {
      if (wakeRecorderState === state) {
        wakeRecorderState = null;
      }
      if (state.discard || !wakeEnabled || seq !== wakeSeq || pc !== null || wakeEngineMode !== 'vad_fallback') {
        return;
      }
      const effectiveDuration = state.durationMs || (Date.now() - state.startedAt);
      if (effectiveDuration < VAD_CFG.minBurstMs || !state.chunks.length) {
        return;
      }
      const actualMime = state.mimeType || 'audio/webm';
      const blob = new Blob(state.chunks, { type: actualMime });
      if (!blob.size || blob.size > VAD_CFG.maxAudioBytes) {
        return;
      }
      if (wakeCheckInFlight) return;

      wakeCheckInFlight = true;
      try {
        const audioBase64 = await blobToBase64(blob);
        if (!wakeEnabled || seq !== wakeSeq || pc !== null || wakeEngineMode !== 'vad_fallback') {
          return;
        }
        const checkResp = await chrome.runtime.sendMessage({
          type: 'OFFSCREEN_WAKEWORD_AUDIO_BURST',
          audioBase64,
          mimeType: actualMime,
          locale: wakeLocale,
        }).catch(() => null);
        if (!wakeEnabled || seq !== wakeSeq || pc !== null) {
          return;
        }
        const transcript = String(checkResp?.transcript || '').trim();
        if (!transcript) return;
        const decision = wakeTracker
          ? wakeTracker.processTranscript(transcript, { isFinal: true })
          : (wakeCore?.matchesWakePhrase?.(transcript) || { matched: false, phrase: null });
        const triggered = decision?.triggered ?? decision?.matched;
        if (triggered) {
          handleWakeWordMatch({
            phrase: decision.phrase,
            transcript,
            engine: 'vad_fallback',
          });
        }
      } catch {
        // Non-fatal wake check error; keep listening quietly
      } finally {
        wakeCheckInFlight = false;
      }
    };

    try {
      recorder.start();
    } catch {
      if (wakeRecorderState === state) wakeRecorderState = null;
    }
  }

  function finalizeVadBurst(now, seq) {
    const durationMs = Math.max(0, now - vadBurstStartAt);
    const sawEngineAResult = vadBurstSawEngineAResult;
    vadBurstActive = false;
    vadBurstStartAt = 0;
    vadLastSpeechAt = 0;
    vadBurstSawEngineAResult = false;

    if (wakeEngineMode === 'speech_recognition') {
      if (durationMs >= VAD_CFG.minBurstMs && wakeMonitor) {
        const check = wakeMonitor.recordSpeechBurstComplete({
          hadEngineAResultSinceBurstStart: sawEngineAResult,
        });
        if (check?.switched) {
          switchToVadFallback(seq, check.reason);
        }
      }
      return;
    }

    if (wakeEngineMode === 'vad_fallback' && wakeRecorderState) {
      const state = wakeRecorderState;
      state.durationMs = durationMs;
      if (durationMs < VAD_CFG.minBurstMs) {
        state.discard = true;
      }
      try {
        if (state.recorder.state !== 'inactive') {
          state.recorder.stop();
        }
      } catch {
        if (wakeRecorderState === state) wakeRecorderState = null;
      }
    }
  }

  function startWakeVadMonitor(stream, seq) {
    teardownWakeVad();
    const AudioCtx = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (!AudioCtx || !stream) return false;
    try {
      const ctx = new AudioCtx();
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      source.connect(analyser);
      const buf = new Uint8Array(analyser.frequencyBinCount);
      wakeVadAudioCtx = ctx;

      wakeVadTimer = setInterval(() => {
        if (!wakeEnabled || seq !== wakeSeq || pc !== null || !wakeStream) return;
        analyser.getByteTimeDomainData(buf);
        const rms = computeRms(buf);
        const now = Date.now();

        if (rms >= VAD_CFG.rmsThreshold) {
          if (!vadBurstActive) {
            vadBurstActive = true;
            vadBurstStartAt = now;
            vadLastSpeechAt = now;
            vadBurstSawEngineAResult = false;
            if (wakeEngineMode === 'vad_fallback') {
              startVadBurstRecorder(seq);
            }
          } else {
            vadLastSpeechAt = now;
            if (now - vadBurstStartAt >= VAD_CFG.maxBurstMs) {
              finalizeVadBurst(now, seq);
            }
          }
        } else if (vadBurstActive) {
          if (now - vadLastSpeechAt >= VAD_CFG.trailingSilenceMs) {
            finalizeVadBurst(now, seq);
          }
        }
      }, VAD_CFG.tickMs);
      return true;
    } catch {
      teardownWakeVad();
      return false;
    }
  }

  function switchToVadFallback(seq, reason = 'fallback') {
    if (!wakeEnabled || seq !== wakeSeq || pc !== null) {
      return { ok: false, state: 'paused_for_voice' };
    }
    teardownWakeRecognition();
    wakeEngineMode = 'vad_fallback';
    if (typeof globalThis.MediaRecorder !== 'function') {
      stopWakeWord({ notifyOff: false });
      notifyWakeState('unsupported', { error: 'SpeechRecognition and MediaRecorder unavailable' });
      return {
        ok: false,
        code: 'unsupported',
        state: 'unsupported',
        error: 'SpeechRecognition and MediaRecorder unavailable',
      };
    }
    notifyWakeState('listening', { engine: 'vad_fallback', fallbackReason: reason });
    return { ok: true, state: 'listening', engine: 'vad_fallback', fallbackReason: reason };
  }

  function startRecognitionWithTrack(rec, stream) {
    const audioTrack = stream?.getAudioTracks?.()?.[0] || null;
    if (audioTrack) {
      try {
        rec.start(audioTrack);
        return;
      } catch (err) {
        if (err?.name === 'InvalidStateError') throw err;
      }
    }
    rec.start();
  }

  function startWakeRecognitionInstance(seq) {
    if (!wakeEnabled || seq !== wakeSeq || pc !== null || wakeEngineMode !== 'speech_recognition') {
      return { ok: false, state: 'paused_for_voice' };
    }
    const SR = globalThis.SpeechRecognition || globalThis.webkitSpeechRecognition;
    if (!SR) {
      wakeMonitor?.markEngineAUnavailable?.();
      return switchToVadFallback(seq, 'unavailable');
    }

    teardownWakeRecognition();
    const rec = new SR();
    wakeRecognition = rec;
    rec.continuous = true;
    rec.interimResults = true;
    rec.maxAlternatives = 3;
    rec.lang = wakeLocale === 'en' ? 'en-US' : 'ko-KR';

    rec.onstart = () => {
      if (wakeRecognition !== rec || !wakeEnabled || seq !== wakeSeq || wakeEngineMode !== 'speech_recognition') return;
      wakeErrorCount = 0;
      wakeMonitor?.recordEngineAStart?.();
      notifyWakeState('listening', { engine: 'speech_recognition' });
    };

    rec.onresult = (event) => {
      if (wakeRecognition !== rec || !wakeEnabled || seq !== wakeSeq) return;
      vadBurstSawEngineAResult = true;
      wakeMonitor?.recordEngineAResult?.();
      const results = event?.results;
      if (!results) return;
      const startIdx = Number.isInteger(event.resultIndex) ? event.resultIndex : 0;
      for (let i = startIdx; i < results.length; i++) {
        const res = results[i];
        if (!res) continue;
        const isFinal = Boolean(res.isFinal);
        const altCount = Math.min(3, res.length || 0);
        for (let a = 0; a < altCount; a++) {
          const transcript = String(res[a]?.transcript || '').trim();
          if (!transcript) continue;
          const decision = wakeTracker
            ? wakeTracker.processTranscript(transcript, { isFinal })
            : (wakeCore?.matchesWakePhrase?.(transcript) || { matched: false, phrase: null });
          const triggered = decision?.triggered ?? decision?.matched;
          if (triggered) {
            handleWakeWordMatch({
              phrase: decision.phrase,
              transcript,
              engine: 'speech_recognition',
            });
            return;
          }
        }
      }
    };

    rec.onerror = (event) => {
      if (wakeRecognition !== rec || seq !== wakeSeq || !wakeEnabled) return;
      const errCode = String(event?.error || 'error');
      if (errCode === 'no-speech') return;
      wakeErrorCount += 1;
      const monitorRes = wakeMonitor
        ? wakeMonitor.recordEngineAError(errCode)
        : { switched: errCode === 'service-not-allowed' || wakeErrorCount >= 2, reason: `error:${errCode}` };
      if (monitorRes?.switched) {
        switchToVadFallback(seq, monitorRes.reason);
      }
    };

    rec.onend = () => {
      if (wakeRecognition !== rec) return;
      wakeRecognition = null;
      if (!wakeEnabled || seq !== wakeSeq || pc !== null || wakeEngineMode !== 'speech_recognition') return;
      const backoffMs = Math.min(4000, 350 * Math.pow(2, Math.min(3, wakeErrorCount)));
      clearWakeRestartTimer();
      wakeRestartTimer = setTimeout(() => {
        wakeRestartTimer = null;
        if (wakeEnabled && seq === wakeSeq && pc === null && wakeEngineMode === 'speech_recognition') {
          startWakeRecognitionInstance(seq);
        }
      }, backoffMs);
    };

    try {
      startRecognitionWithTrack(rec, wakeStream);
      return { ok: true, state: 'listening', engine: 'speech_recognition' };
    } catch (err) {
      teardownWakeRecognition();
      const monitorRes = wakeMonitor?.recordEngineAError?.('start-failed');
      if (monitorRes?.switched || typeof globalThis.MediaRecorder === 'function') {
        return switchToVadFallback(seq, 'start_failed');
      }
      stopWakeWord({ notifyOff: false });
      const errMsg = err?.message || 'SpeechRecognition start failed';
      notifyWakeState('error', { error: errMsg });
      return { ok: false, state: 'error', error: errMsg };
    }
  }

  async function startWakeWord(locale = 'ko') {
    if (pc !== null) {
      return { ok: true, state: 'paused_for_voice' };
    }
    const SR = globalThis.SpeechRecognition || globalThis.webkitSpeechRecognition;
    const hasMediaRecorder = typeof globalThis.MediaRecorder === 'function';
    if (!SR && !hasMediaRecorder) {
      stopWakeWord({ notifyOff: false });
      notifyWakeState('unsupported', { error: 'SpeechRecognition unavailable' });
      return { ok: false, code: 'unsupported', state: 'unsupported', error: 'SpeechRecognition unavailable' };
    }

    const seq = ++wakeSeq;
    teardownWakeResources();
    wakeEnabled = true;
    wakeLocale = locale === 'en' ? 'en' : 'ko';
    wakeTracker?.reset?.();

    if (!navigator?.mediaDevices?.getUserMedia) {
      wakeEnabled = false;
      notifyWakeState('permission_required', { error: 'mic_unavailable' });
      return { ok: false, code: 'permission_required', state: 'permission_required', error: 'Microphone unavailable' };
    }

    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
    } catch (err) {
      if (seq !== wakeSeq) {
        return { ok: false, state: pc !== null ? 'paused_for_voice' : 'off' };
      }
      wakeEnabled = false;
      const errName = String(err?.name || '');
      const isNoDevice = errName === 'NotFoundError' || errName === 'DevicesNotFoundError';
      const nextState = isNoDevice ? 'error' : 'permission_required';
      const errMsg = err?.message || errName || 'permission_required';
      notifyWakeState(nextState, { error: errMsg });
      return { ok: false, code: nextState, state: nextState, error: errMsg };
    }

    if (!wakeEnabled || seq !== wakeSeq || pc !== null) {
      try { stream.getTracks().forEach((tr) => tr.stop()); } catch {}
      return { ok: false, state: pc !== null ? 'paused_for_voice' : 'off' };
    }

    const tracks = stream.getAudioTracks?.() || [];
    if (!tracks.length) {
      try { stream.getTracks().forEach((tr) => tr.stop()); } catch {}
      wakeEnabled = false;
      notifyWakeState('error', { error: 'No active microphone track found' });
      return { ok: false, state: 'error', error: 'No active microphone track found' };
    }

    wakeStream = stream;
    tracks.forEach((track) => {
      track.onended = () => {
        if (wakeStream !== stream || !wakeEnabled || seq !== wakeSeq) return;
        stopWakeWord({ notifyOff: false });
        notifyWakeState('permission_required', { error: 'mic_track_ended' });
      };
    });

    // Always run lightweight local VAD energy monitor on wakeStream (zero network during silence)
    startWakeVadMonitor(wakeStream, seq);

    const res = startWakeRecognitionInstance(seq);
    if (res.ok && res.engine !== 'vad_fallback') {
      notifyWakeState('listening', { engine: res.engine || wakeEngineMode });
    }
    return res;
  }

  function notifyState(state, extra = {}) {
    chrome.runtime.sendMessage({
      type: 'OFFSCREEN_VOICE_STATE',
      state,
      muted: isMuted,
      ...extra,
    }).catch(() => {});
  }

  function stopMicMeter() {
    if (levelTimer) {
      clearInterval(levelTimer);
      levelTimer = null;
    }
    if (audioCtx) {
      try { audioCtx.close(); } catch {}
      audioCtx = null;
    }
  }

  function cleanup() {
    stopMicMeter();
    isMuted = false;
    processor?.reset();
    if (dc) {
      dc.onmessage = null;
      dc.onopen = null;
      dc.onclose = null;
      try { dc.close(); } catch {}
      dc = null;
    }
    if (pc) {
      pc.ontrack = null;
      pc.onconnectionstatechange = null;
      try { pc.close(); } catch {}
      pc = null;
    }
    if (localStream) {
      localStream.getTracks().forEach((track) => {
        try { track.stop(); } catch {}
      });
      localStream = null;
    }
    if (remoteAudio) {
      remoteAudio.srcObject = null;
    }
  }

  function sendEvent(evt) {
    if (dc && dc.readyState === 'open') {
      dc.send(JSON.stringify(evt));
    }
  }

  const processor = globalThis.YogiVoiceCore.createVoiceEventProcessor({
    sendEvent,
    notifyState,
    cleanup,
    onToolCall: async ({ callId, name, args }) =>
      chrome.runtime.sendMessage({
        type: 'OFFSCREEN_VOICE_TOOL_CALL',
        callId,
        name,
        args,
      }).catch(() => ({ output: { error: 'Tool execution failed.' } })),
  });

  function startMicMeter(stream) {
    stopMicMeter();
    try {
      const AudioCtx = globalThis.AudioContext || globalThis.webkitAudioContext;
      if (!AudioCtx) return;
      audioCtx = new AudioCtx();
      const source = audioCtx.createMediaStreamSource(stream);
      const analyser = audioCtx.createAnalyser();
      analyser.fftSize = 256;
      source.connect(analyser);
      const buf = new Uint8Array(analyser.frequencyBinCount);
      levelTimer = setInterval(() => {
        if (!pc || pc.connectionState === 'closed') return;
        if (isMuted) {
          notifyState(undefined, { micLevel: 0 });
          return;
        }
        analyser.getByteTimeDomainData(buf);
        let sum = 0;
        for (let i = 0; i < buf.length; i++) {
          const v = (buf[i] - 128) / 128;
          sum += v * v;
        }
        const rms = Math.sqrt(sum / buf.length);
        const level = Math.min(1, Math.round(rms * 550) / 100);
        notifyState(undefined, { micLevel: level });
      }, 150);
    } catch {
      // Metering is optional enhancement
    }
  }

  async function connect(session, locale = 'ko') {
    stopWakeWord({ notifyOff: false });
    cleanup();
    if (!session?.clientSecret || !session?.webrtcUrl) {
      throw new Error(locale === 'en' ? 'Voice session token is missing.' : '실시간 음성 토큰이 없어요.');
    }

    try {
      localStream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
    } catch {
      throw new Error(
        locale === 'en'
          ? 'Microphone permission was denied. Please allow microphone access in Chrome.'
          : '마이크 권한이 필요해요. Chrome에서 마이크를 허용해 주세요.'
      );
    }

    const audioTracks = localStream.getAudioTracks();
    if (!audioTracks.length) {
      cleanup();
      throw new Error(locale === 'en' ? 'No active microphone track found.' : '사용 가능한 마이크를 찾지 못했어요.');
    }

    const currentPc = new RTCPeerConnection();
    pc = currentPc;
    currentPc.ontrack = (event) => {
      if (pc !== currentPc) return;
      if (remoteAudio && event.streams[0]) {
        remoteAudio.muted = false;
        remoteAudio.volume = 1;
        remoteAudio.srcObject = event.streams[0];
        remoteAudio.play().catch(() => {});
      }
    };
    currentPc.onconnectionstatechange = () => {
      if (pc !== currentPc) return;
      if (['failed', 'disconnected', 'closed'].includes(currentPc.connectionState)) {
        cleanup();
        notifyState('ended');
      }
    };

    for (const track of audioTracks) {
      currentPc.addTrack(track, localStream);
    }

    const currentDc = currentPc.createDataChannel('oai-events');
    dc = currentDc;
    currentDc.onmessage = (event) => {
      if (dc === currentDc) processor.handleEvent(event.data);
    };
    currentDc.onopen = () => {
      if (dc !== currentDc) return;
      startMicMeter(localStream);
      notifyState('listening', { micLevel: 0 });
    };
    currentDc.onclose = () => {
      if (dc !== currentDc) return;
      cleanup();
      notifyState('ended');
    };

    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);

    const sdpRes = await fetch(session.webrtcUrl, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${session.clientSecret}`,
        'Content-Type': 'application/sdp',
      },
      body: offer.sdp,
    });

    if (!sdpRes.ok) {
      cleanup();
      throw new Error(
        locale === 'en'
          ? 'Could not establish live voice connection.'
          : '실시간 음성 서버와 연결하지 못했어요.'
      );
    }

    const answerSdp = await sdpRes.text();
    await pc.setRemoteDescription({ type: 'answer', sdp: answerSdp });
  }

  function setMuted(nextMuted) {
    isMuted = Boolean(nextMuted);
    if (localStream) {
      localStream.getAudioTracks().forEach((track) => {
        track.enabled = !isMuted;
      });
    }
    notifyState(undefined, { muted: isMuted, micLevel: isMuted ? 0 : 0.1 });
  }

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (msg?.target !== 'offscreen') return false;

    if (msg.type === 'OFFSCREEN_VOICE_CONNECT') {
      connect(msg.session, msg.locale)
        .then(() => sendResponse({ ok: true }))
        .catch((err) => {
          cleanup();
          sendResponse({ ok: false, error: err?.message || '음성 연결 실패' });
        });
      return true;
    }

    if (msg.type === 'OFFSCREEN_VOICE_MUTE') {
      setMuted(msg.muted);
      sendResponse({ ok: true, muted: isMuted });
      return false;
    }

    if (msg.type === 'OFFSCREEN_VOICE_DISCONNECT') {
      cleanup();
      notifyState('ended');
      sendResponse({ ok: true });
      return false;
    }

    if (msg.type === 'OFFSCREEN_WAKEWORD_START') {
      startWakeWord(msg.locale || 'ko')
        .then((res) => sendResponse(res))
        .catch((err) => {
          stopWakeWord({ notifyOff: false });
          const errMsg = err?.message || 'Wake-word start failed';
          notifyWakeState('error', { error: errMsg });
          sendResponse({ ok: false, state: 'error', error: errMsg });
        });
      return true;
    }

    if (msg.type === 'OFFSCREEN_WAKEWORD_STOP') {
      stopWakeWord({ notifyOff: true });
      sendResponse({ ok: true, state: 'off' });
      return false;
    }

    return false;
  });
})();
