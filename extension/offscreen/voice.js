// Offscreen WebRTC Audio Host for OpenAI Realtime API (v2.2).
// Handles bidirectional audio, safe response.cancel barge-in, non-fatal error resilience,
// live mic energy metering, 1-click mute toggle, user/AI transcripts, and instant mic release.
(() => {
  let pc = null;
  let dc = null;
  let localStream = null;
  let audioCtx = null;
  let levelTimer = null;
  let isMuted = false;
  const remoteAudio = document.getElementById('remoteAudio');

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

    return false;
  });
})();
