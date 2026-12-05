// Offscreen WebRTC Audio Host for OpenAI Realtime API (Gemini-Live-style low-latency voice).
// Handles bidirectional audio, native barge-in, tool bridge to browser harness, and instant mic release.
(() => {
  let pc = null;
  let dc = null;
  let localStream = null;
  const remoteAudio = document.getElementById('remoteAudio');

  function notifyState(state, extra = {}) {
    chrome.runtime.sendMessage({
      type: 'OFFSCREEN_VOICE_STATE',
      state,
      ...extra,
    }).catch(() => {});
  }

  function cleanup() {
    try { dc?.close(); } catch {}
    dc = null;
    try { pc?.close(); } catch {}
    pc = null;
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

  async function handleRealtimeEvent(raw) {
    let evt;
    try {
      evt = JSON.parse(raw);
    } catch {
      return;
    }

    switch (evt.type) {
      case 'input_audio_buffer.speech_started':
        // Native barge-in: user started speaking, cancel active AI speech immediately
        sendEvent({ type: 'response.cancel' });
        notifyState('listening');
        break;

      case 'response.audio.delta':
      case 'response.output_audio.delta':
        notifyState('speaking');
        break;

      case 'response.audio_transcript.delta':
      case 'response.output_audio_transcript.delta':
        if (typeof evt.delta === 'string') {
          notifyState('speaking', { transcript: evt.delta });
        }
        break;

      case 'response.done':
        notifyState('listening');
        break;

      case 'response.function_call_arguments.done': {
        const callId = evt.call_id;
        const name = evt.name;
        let args = {};
        try {
          args = evt.arguments ? JSON.parse(evt.arguments) : {};
        } catch {}

        const resp = await chrome.runtime.sendMessage({
          type: 'OFFSCREEN_VOICE_TOOL_CALL',
          callId,
          name,
          args,
        }).catch(() => ({ output: { error: 'Tool execution failed.' } }));

        sendEvent({
          type: 'conversation.item.create',
          item: {
            type: 'function_call_output',
            call_id: callId,
            output: JSON.stringify(resp?.output ?? { ok: true }),
          },
        });
        sendEvent({ type: 'response.create' });
        break;
      }

      case 'error':
        notifyState('error', { error: evt.error?.message || '실시간 음성 연결 중 오류가 발생했어요.' });
        cleanup();
        break;

      default:
        break;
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

    pc = new RTCPeerConnection();
    pc.ontrack = (event) => {
      if (remoteAudio && event.streams[0]) {
        remoteAudio.srcObject = event.streams[0];
        remoteAudio.play().catch(() => {});
      }
    };
    pc.onconnectionstatechange = () => {
      if (['failed', 'disconnected', 'closed'].includes(pc?.connectionState)) {
        cleanup();
        notifyState('ended');
      }
    };

    for (const track of localStream.getAudioTracks()) {
      pc.addTrack(track, localStream);
    }

    dc = pc.createDataChannel('oai-events');
    dc.onmessage = (event) => handleRealtimeEvent(event.data);
    dc.onopen = () => notifyState('listening');
    dc.onclose = () => {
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

    if (msg.type === 'OFFSCREEN_VOICE_DISCONNECT') {
      cleanup();
      notifyState('ended');
      sendResponse({ ok: true });
      return false;
    }

    return false;
  });
})();
