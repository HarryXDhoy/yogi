// 100% OpenAI Realtime API ephemeral client secret minting for Gemini-Live-style voice.
// Enforces atomic per-user (4/min, 20/day, 100/mo) and global (20/min, 120/day, 2,000/mo) caps.
import { problem } from '../_shared/supabase.mjs';
import { PRESERVED_PRICING, resolveOpenAIConfig, trimEnv } from './billing.mjs';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ALLOWED_REALTIME_MODELS = new Set([
  'gpt-realtime-2.1-mini',
  'gpt-realtime-2.1',
  'gpt-realtime',
  'gpt-realtime-mini',
]);
export const DEFAULT_VOICE_KEY = 'gentle';
export const VOICE_MAP = Object.freeze({
  gentle: 'marin',
  calm: 'cedar',
  bright: 'coral',
  warm: 'ash',
  sage: 'sage',
  verse: 'verse',
  shimmer: 'shimmer',
  alloy: 'alloy',
});
export const VOICE_PRESETS = Object.freeze([
  Object.freeze({
    key: 'gentle',
    openaiVoice: 'marin',
    nameKo: '마린',
    nameEn: 'Marin',
    captionKo: '차분하고 또렷한',
    captionEn: 'Clear & gentle',
  }),
  Object.freeze({
    key: 'calm',
    openaiVoice: 'cedar',
    nameKo: '시더',
    nameEn: 'Cedar',
    captionKo: '안정적이고 차분한',
    captionEn: 'Calm & steady',
  }),
  Object.freeze({
    key: 'bright',
    openaiVoice: 'coral',
    nameKo: '코랄',
    nameEn: 'Coral',
    captionKo: '밝고 활기찬',
    captionEn: 'Bright & upbeat',
  }),
  Object.freeze({
    key: 'warm',
    openaiVoice: 'ash',
    nameKo: '애쉬',
    nameEn: 'Ash',
    captionKo: '따뜻하고 친근한',
    captionEn: 'Warm & conversational',
  }),
  Object.freeze({
    key: 'sage',
    openaiVoice: 'sage',
    nameKo: '세이지',
    nameEn: 'Sage',
    captionKo: '명료하고 지적인',
    captionEn: 'Crisp & thoughtful',
  }),
  Object.freeze({
    key: 'verse',
    openaiVoice: 'verse',
    nameKo: '버스',
    nameEn: 'Verse',
    captionKo: '자연스럽고 부드러운',
    captionEn: 'Natural & expressive',
  }),
  Object.freeze({
    key: 'shimmer',
    openaiVoice: 'shimmer',
    nameKo: '시머',
    nameEn: 'Shimmer',
    captionKo: '산뜻하고 경쾌한',
    captionEn: 'Light & lively',
  }),
  Object.freeze({
    key: 'alloy',
    openaiVoice: 'alloy',
    nameKo: '알로이',
    nameEn: 'Alloy',
    captionKo: '균형 잡힌 기본',
    captionEn: 'Balanced & neutral',
  }),
]);

const MAX_VOICE_PREVIEW_BYTES = 2 * 1024 * 1024;
const defaultPreviewHitsByUser = new Map();

function enforceVoicePreviewRateLimit(hitsByUser, userId, env) {
  const rawCap = Number(trimEnv(env, 'YOGI_VOICE_PREVIEW_PER_MIN'));
  const cap = Number.isInteger(rawCap) && rawCap > 0 ? rawCap : 30;
  const now = Date.now();
  const cutoff = now - 60_000;
  if (hitsByUser.size > 1000) {
    for (const [uid, times] of hitsByUser.entries()) {
      const active = times.filter((ts) => ts > cutoff);
      if (active.length) hitsByUser.set(uid, active);
      else hitsByUser.delete(uid);
    }
  }
  const existing = (hitsByUser.get(userId) || []).filter((ts) => ts > cutoff);
  if (existing.length >= cap) {
    hitsByUser.set(userId, existing);
    throw problem(429, 'rate_limited', '목소리 미리듣기 요청이 잠시 너무 많아요. 잠시 후 다시 시도해 주세요.');
  }
  existing.push(now);
  hitsByUser.set(userId, existing);
}

function bytesToBase64(bytes) {
  let binary = '';
  const chunkSize = 0x4000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

async function readPreviewAudioBytes(res) {
  const cl = Number(res.headers?.get?.('content-length'));
  if (Number.isFinite(cl) && cl > MAX_VOICE_PREVIEW_BYTES) {
    throw problem(502, 'invalid', '미리듣기 음성 크기가 허용 범위를 초과했어요.');
  }
  const reader = res.body?.getReader?.();
  if (!reader) {
    const buf = await res.arrayBuffer();
    if (buf.byteLength > MAX_VOICE_PREVIEW_BYTES) {
      throw problem(502, 'invalid', '미리듣기 음성 크기가 허용 범위를 초과했어요.');
    }
    return new Uint8Array(buf);
  }
  const chunks = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_VOICE_PREVIEW_BYTES) {
        await reader.cancel();
        throw problem(502, 'invalid', '미리듣기 음성 크기가 허용 범위를 초과했어요.');
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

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
  const voiceKey = typeof body?.voice === 'string' && Object.hasOwn(VOICE_MAP, body.voice) ? body.voice : DEFAULT_VOICE_KEY;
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

export async function runVoicePreview({
  env,
  send = fetch,
  userId,
  voice,
  locale = 'ko',
  signal,
  hitsByUser = defaultPreviewHitsByUser,
}) {
  const cleanUserId = typeof userId === 'string' ? userId.trim() : '';
  if (!cleanUserId) {
    throw problem(401, 'login', 'Google로 로그인해 주세요.');
  }

  const config = resolveOpenAIConfig(env, 'free');
  if (!config) {
    throw problem(503, 'setup', '운영자가 OpenAI API 설정을 확인해야 해요.');
  }

  enforceVoicePreviewRateLimit(hitsByUser, cleanUserId, env);

  const normalizedVoice = typeof voice === 'string' && Object.hasOwn(VOICE_MAP, voice)
    ? voice
    : DEFAULT_VOICE_KEY;
  const openaiVoice = VOICE_MAP[normalizedVoice];
  const isEn = locale === 'en';
  const input = isEn
    ? "Hi, I'm Yogi! What can I help you get done today?"
    : '안녕하세요, 요기예요! 오늘 어떤 일을 도와드릴까요?';

  const rawTtsModel = trimEnv(env, 'YOGI_TTS_MODEL');
  const ttsModel = (rawTtsModel && rawTtsModel.length <= 180 && !/[\x00-\x1f\x7f]/.test(rawTtsModel))
    ? rawTtsModel
    : 'gpt-4o-mini-tts';

  const effectiveSignal = signal
    ? AbortSignal.any([signal, AbortSignal.timeout(15_000)])
    : AbortSignal.timeout(15_000);

  let res;
  try {
    res = await send(`${config.baseUrl}/audio/speech`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${config.apiKey}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        model: ttsModel,
        voice: openaiVoice,
        input,
        response_format: 'mp3',
      }),
      redirect: 'error',
      cache: 'no-store',
      signal: effectiveSignal,
    });
  } catch {
    throw problem(503, 'network', '목소리 미리듣기 서버에 연결하지 못했어요.');
  }

  if (res.status === 402) {
    throw problem(503, 'provider_billing', '요기 운영자가 OpenAI 결제 상태를 확인해야 해요.');
  }
  if (res.status === 429) {
    throw problem(503, 'provider_busy', '목소리 미리듣기 요청이 몰렸어요. 잠시 후 다시 시도해 주세요.');
  }
  if ([400, 401, 403, 404].includes(res.status)) {
    throw problem(503, 'setup', '운영자가 OpenAI 음성 설정을 확인해야 해요.');
  }
  if (!res.ok) {
    throw problem(502, 'network', '목소리 미리듣기 음성을 가져오지 못했어요.');
  }

  const bytes = await readPreviewAudioBytes(res);
  if (!bytes || bytes.byteLength === 0) {
    throw problem(502, 'invalid', '미리듣기 음성 데이터가 비어 있어요.');
  }

  return {
    ok: true,
    voice: normalizedVoice,
    openaiVoice,
    mimeType: 'audio/mpeg',
    audioBase64: bytesToBase64(bytes),
  };
}
