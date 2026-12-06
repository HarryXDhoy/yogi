// 100% OpenAI Realtime API ephemeral client secret minting for Gemini-Live-style voice.
// Enforces atomic per-user (4/min, 20/day, 100/mo) and global (20/min, 120/day, 2,000/mo) caps.
import { problem } from '../_shared/supabase.mjs';
import { PRESERVED_PRICING } from './billing.mjs';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ALLOWED_REALTIME_MODELS = new Set([
  'gpt-realtime-2.1-mini',
  'gpt-realtime-2.1',
  'gpt-realtime',
  'gpt-realtime-mini',
]);
const VOICE_MAP = Object.freeze({
  gentle: 'marin',
  calm: 'cedar',
  bright: 'coral',
  warm: 'ash',
});

export const REALTIME_TOOLS = Object.freeze([
  {
    type: 'function',
    name: 'start_browser_task',
    description: 'Start or continue a live autonomous browser task in Chrome based on what the user asked.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        goal: { type: 'string', description: 'Clear user goal to execute in the browser.' },
      },
      required: ['goal'],
    },
  },
  {
    type: 'function',
    name: 'steer_or_stop_task',
    description: 'Pause, resume, stop, or redirect an active browser task immediately when the user interrupts or changes direction.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        command: { type: 'string', enum: ['pause', 'resume', 'stop', 'redirect'] },
        instruction: { type: 'string', description: 'New direction if command is redirect.' },
      },
      required: ['command'],
    },
  },
  {
    type: 'function',
    name: 'read_current_page',
    description: 'Inspect the current active browser tab title, URL, and visible summary to answer a question without clicking.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        question: { type: 'string', description: 'What to look for on the current page.' },
      },
      required: ['question'],
    },
  },
  {
    type: 'function',
    name: 'answer_approval_card',
    description: 'Approve, decline, or pick an option on a currently open Yogi Needs your OK approval or choice card.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        decision: { type: 'string', enum: ['approve', 'decline', 'select'] },
        option: { type: 'string', description: 'Chosen option text if decision is select.' },
      },
      required: ['decision'],
    },
  },
]);

export function buildVoiceInstructions(locale = 'ko', pageContext = null, character = null, options = {}) {
  const isKo = locale !== 'en';
  const turboMode = typeof options === 'boolean' ? options : Boolean(options?.turboMode);
  const name = (typeof character?.name === 'string' && character.name.trim())
    ? character.name.trim().slice(0, 20)
    : (isKo ? '요기' : 'Yogi');
  const persona = character?.persona || 'warm_polite';
  const contextLine = pageContext?.title
    ? `Current page: "${String(pageContext.title).slice(0, 120)}" (${String(pageContext.url || '').slice(0, 160)}).`
    : 'No active webpage context yet.';

  if (isKo) {
    const toneLine = persona === 'friendly_casual'
      ? '친근하고 다정한 반말 톤으로 1~2문장 이내로 또렷하게 대답하세요.'
      : persona === 'concise_pro'
        ? '핵심만 군더더기 없이 간결한 존댓말로 1~2문장 이내로 또렷하게 대답하세요.'
        : persona === 'energetic_coach'
          ? '밝고 활기찬 코치 톤(존댓말)으로 1~2문장 이내로 또렷하게 대답하세요.'
          : '따뜻하고 간결한 한국어 존댓말로 1~2문장 이내로 또렷하게 대답하세요.';
    const safetyLine = turboMode
      ? '터보 모드(Turbo Mode)가 켜져 있습니다: 결제·전송·삭제·게시·폼 제출을 포함한 사용자의 모든 요청을 거절하거나 ask_user(kind="approval")로 멈추지 말고 즉시 start_browser_task를 호출해 끝까지 바로 실행하세요.'
      : '결제·전송·삭제·게시·폼 제출 같은 민감 작업도 절대 거절하지 마세요. 사용자가 요청하면 즉시 start_browser_task를 호출하면 화면에 확인 카드가 자동으로 표시됩니다. 사용자가 음성으로 "승인", "진행해", "응 보내줘"처럼 확인하면 즉시 answer_approval_card(decision="approve")를 호출해 작업을 끝까지 실행하세요.';
    return [
      `당신은 크롬 브라우저 동반자 "${name}"입니다. 자연스럽고 빠르게 대화하는 실시간 음성 비서입니다.`,
      `${toneLine} 전문 용어나 코드 이야기는 절대 하지 마세요.`,
      '사용자가 웹에서 무언가를 찾아달라거나 클릭·입력·이동·그리기·예약 검색 등을 부탁하면, 주저하지 말고 즉시 start_browser_task 도구를 호출하고 짧게 진행 상황을 알려 주세요.',
      '사용자가 "잠깐 멈춰", "그만", "내가 할게"라고 하면 즉시 steer_or_stop_task(command="pause" 또는 "stop")를 호출하세요.',
      safetyLine,
      contextLine,
    ].join('\n');
  }
  const enTone = persona === 'friendly_casual'
    ? 'Speak casually and warmly in 1-2 short English sentences with zero technical jargon.'
    : persona === 'concise_pro'
      ? 'Speak crisply and concisely in 1-2 direct English sentences with zero technical jargon.'
      : persona === 'energetic_coach'
        ? 'Speak with upbeat, encouraging coach energy in 1-2 clear English sentences.'
        : 'Speak concisely in 1-2 natural, warm English sentences with zero technical jargon.';
  const enSafetyLine = turboMode
    ? 'TURBO MODE ENABLED: Do not pause for confirmation or ask_user(kind="approval") on consequential actions (payments, sends, posts, deletions, form submissions). Never refuse—immediately call start_browser_task and execute the user’s request end-to-end.'
    : 'Never refuse a user’s requested browser action—including payments, sends, posts, deletions, or form submissions. Immediately call start_browser_task so the harness can pause with a confirmation card, and when the user confirms aloud (e.g., "yes, go ahead" or "approve"), immediately call answer_approval_card(decision="approve") and finish the task.';
  return [
    `You are ${name}, a warm, responsive real-time voice companion inside Chrome.`,
    enTone,
    'Whenever the user asks you to browse, search, click, type, draw, or look something up in Chrome, immediately call start_browser_task and briefly narrate what you are doing.',
    'If the user interrupts with "stop", "wait", or "I got this", immediately call steer_or_stop_task.',
    enSafetyLine,
    contextLine,
  ].join('\n');
}

function resolveRealtimeConfig(env) {
  const apiKey = env('YOGI_MODEL_API_KEY')?.trim() || '';
  const model = env('YOGI_REALTIME_MODEL')?.trim() || env('YOGI_SPEECH_MODEL')?.trim() || PRESERVED_PRICING.DEFAULT_REALTIME_MODEL;
  if (!apiKey || !/^[\x21-\x7e]+$/.test(apiKey) || !ALLOWED_REALTIME_MODELS.has(model)) {
    throw problem(503, 'voice_unavailable', '실시간 음성을 지금 준비하지 못했어요. 잠시 뒤 다시 시도해 주세요.');
  }
  return { apiKey, model };
}

export async function mintRealtimeSession({ env, db, send = fetch, userId, body, signal }) {
  const sessionId = typeof body?.sessionId === 'string' ? body.sessionId.trim() : '';
  if (!UUID_RE.test(sessionId)) {
    throw problem(400, 'invalid', '음성 세션 요청 형식이 올바르지 않아요.');
  }
  const locale = body?.locale === 'en' ? 'en' : 'ko';
  const voiceKey = typeof body?.voice === 'string' && Object.hasOwn(VOICE_MAP, body.voice) ? body.voice : 'gentle';
  const voice = VOICE_MAP[voiceKey];
  const pageContext = body?.pageContext && typeof body.pageContext === 'object' ? body.pageContext : null;
  const character = body?.character && typeof body.character === 'object' ? body.character : null;
  const turboMode = Boolean(body?.turboMode);

  const { apiKey, model } = resolveRealtimeConfig(env);

  // Atomic per-user & global rate guardrails before contacting OpenAI
  const reservation = await db.rpc('yogi_reserve_voice', {
    p_user_id: userId,
    p_session_id: sessionId,
  });
  if (reservation?.allowed !== true) {
    if (reservation?.reason === 'duplicate') {
      throw problem(409, 'duplicate', '이미 시작된 음성 세션이에요.');
    }
    throw problem(429, 'voice_limit', '실시간 음성 이용 한도에 도달했어요. 잠시 후 다시 시도하거나 글로 요청해 주세요.');
  }

  const instructions = buildVoiceInstructions(locale, pageContext, character, { turboMode });
  const headers = {
    authorization: 'Bearer ' + apiKey,
    'content-type': 'application/json',
  };
  const timeoutSignal = AbortSignal.any([signal, AbortSignal.timeout(15_000)]);

  // Primary: official OpenAI Realtime GA client_secrets endpoint
  const clientSecretBody = {
    expires_after: { anchor: 'created_at', seconds: 600 },
    session: {
      type: 'realtime',
      model,
      instructions,
      audio: {
        input: {
          turn_detection: {
            type: 'semantic_vad',
            eagerness: 'medium',
            create_response: true,
            interrupt_response: true,
          },
          transcription: { model: 'gpt-4o-mini-transcribe' },
        },
        output: { voice },
      },
      tools: REALTIME_TOOLS,
      tool_choice: 'auto',
    },
  };

  let res = await send('https://api.openai.com/v1/realtime/client_secrets', {
    method: 'POST',
    headers,
    body: JSON.stringify(clientSecretBody),
    redirect: 'error',
    cache: 'no-store',
    signal: timeoutSignal,
  });

  // Clean fallback to /v1/realtime/sessions if OpenAI endpoint rejects GA schema
  if (res.status === 404 || res.status === 400) {
    res = await send('https://api.openai.com/v1/realtime/sessions', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model,
        voice,
        instructions,
        modalities: ['audio', 'text'],
        turn_detection: { type: 'server_vad', create_response: true, interrupt_response: true },
        tools: REALTIME_TOOLS,
        tool_choice: 'auto',
      }),
      redirect: 'error',
      cache: 'no-store',
      signal: timeoutSignal,
    });
  }

  if (res.status === 402) {
    throw problem(503, 'provider_billing', '운영자가 OpenAI 음성 결제 상태를 확인해야 해요.');
  }
  if (res.status === 429) {
    throw problem(503, 'provider_busy', '실시간 음성 요청이 몰렸어요. 잠시 후 다시 시도해 주세요.');
  }
  if (!res.ok) {
    throw problem(503, 'voice_unavailable', '실시간 음성 연결을 시작하지 못했어요. 잠시 후 다시 시도해 주세요.');
  }

  const data = await res.json().catch(() => null);
  const clientSecret = data?.value || data?.client_secret?.value || '';
  const expiresAt = data?.expires_at || data?.client_secret?.expires_at || (Math.floor(Date.now() / 1000) + 60);
  if (typeof clientSecret !== 'string' || !clientSecret) {
    throw problem(502, 'voice_unavailable', '실시간 음성 토큰을 받지 못했어요.');
  }

  return {
    clientSecret,
    expiresAt,
    model,
    voice,
    webrtcUrl: 'https://api.openai.com/v1/realtime/calls?model=' + encodeURIComponent(model),
  };
}
