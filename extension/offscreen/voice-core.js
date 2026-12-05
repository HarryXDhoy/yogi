// Pure OpenAI Realtime API event state machine (v2.2).
// Fixes the first-utterance crash:
// 1. Tracks `hasActiveResponse` across response.created / response.done / response.cancelled.
// 2. Only emits `response.cancel` on `input_audio_buffer.speech_started` when `hasActiveResponse === true`.
// 3. Gracefully ignores non-fatal race errors (`response_cancel_not_active`,
//    `conversation_already_has_active_response`, `input_audio_buffer_commit_empty`) without killing WebRTC.
// 4. Surfaces both live user transcripts and AI speech transcripts cleanly.

(function initYogiVoiceCore(global) {
  const NON_FATAL_ERROR_CODES = new Set([
    'response_cancel_not_active',
    'conversation_already_has_active_response',
    'input_audio_buffer_commit_empty',
    'invalid_value',
  ]);

  function createVoiceEventProcessor({ sendEvent, notifyState, onToolCall, cleanup }) {
    let hasActiveResponse = false;
    let currentAssistantTranscript = '';

    async function handleEvent(raw) {
      let evt = raw;
      if (typeof raw === 'string') {
        try {
          evt = JSON.parse(raw);
        } catch {
          return { ignored: true };
        }
      }
      if (!evt || typeof evt.type !== 'string') return { ignored: true };

      switch (evt.type) {
        case 'response.created':
          hasActiveResponse = true;
          currentAssistantTranscript = '';
          return { hasActiveResponse };

        case 'input_audio_buffer.speech_started':
          // Native barge-in ONLY when an AI response is genuinely in flight!
          if (hasActiveResponse) {
            sendEvent({ type: 'response.cancel' });
            hasActiveResponse = false;
          }
          notifyState('listening');
          return { hasActiveResponse };

        case 'conversation.item.input_audio_transcription.completed': {
          const userText = typeof evt.transcript === 'string' ? evt.transcript.trim() : '';
          if (userText) {
            notifyState('listening', { userTranscript: userText });
          }
          return { hasActiveResponse };
        }

        case 'response.audio.delta':
        case 'response.output_audio.delta':
          hasActiveResponse = true;
          notifyState('speaking', { transcript: currentAssistantTranscript });
          return { hasActiveResponse };

        case 'response.audio_transcript.delta':
        case 'response.output_audio_transcript.delta':
          if (typeof evt.delta === 'string') {
            hasActiveResponse = true;
            currentAssistantTranscript += evt.delta;
            notifyState('speaking', { transcript: currentAssistantTranscript });
          }
          return { hasActiveResponse };

        case 'response.audio_transcript.done':
        case 'response.output_audio_transcript.done': {
          const finalText = typeof evt.transcript === 'string' && evt.transcript.trim()
            ? evt.transcript.trim()
            : currentAssistantTranscript.trim();
          if (finalText) {
            notifyState('speaking', {
              transcript: finalText,
              assistantTranscriptDone: finalText,
            });
          }
          return { hasActiveResponse };
        }

        case 'response.cancelled':
        case 'response.done':
          hasActiveResponse = false;
          currentAssistantTranscript = '';
          notifyState('listening');
          return { hasActiveResponse };

        case 'response.function_call_arguments.done': {
          const callId = evt.call_id;
          const name = evt.name;
          let args = {};
          try {
            args = evt.arguments ? JSON.parse(evt.arguments) : {};
          } catch {}

          const resp = await onToolCall({ callId, name, args });
          sendEvent({
            type: 'conversation.item.create',
            item: {
              type: 'function_call_output',
              call_id: callId,
              output: JSON.stringify(resp?.output ?? { ok: true }),
            },
          });
          sendEvent({ type: 'response.create' });
          hasActiveResponse = true;
          return { hasActiveResponse };
        }

        case 'error': {
          const code = String(evt.error?.code || '').trim();
          const msg = String(evt.error?.message || '');
          if (
            NON_FATAL_ERROR_CODES.has(code) ||
            /no active response found|cancellation failed|buffer.*empty/i.test(msg)
          ) {
            hasActiveResponse = false;
            notifyState('listening');
            return { nonFatal: true, code, hasActiveResponse };
          }
          hasActiveResponse = false;
          notifyState('error', { error: msg || '실시간 음성 연결 중 오류가 발생했어요.' });
          cleanup();
          return { fatal: true, code, hasActiveResponse };
        }

        default:
          return { ignored: true, hasActiveResponse };
      }
    }

    function reset() {
      hasActiveResponse = false;
      currentAssistantTranscript = '';
    }

    return Object.freeze({
      handleEvent,
      reset,
      isResponseActive: () => hasActiveResponse,
    });
  }

  global.YogiVoiceCore = Object.freeze({
    NON_FATAL_ERROR_CODES,
    createVoiceEventProcessor,
  });
})(globalThis);
