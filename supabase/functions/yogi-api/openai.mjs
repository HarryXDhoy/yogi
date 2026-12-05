// 100% OpenAI Responses API client with exact pre-step token counting,
// adaptive vision detail + reasoning effort, online web_search, and atomic cost settlement.
import { problem } from '../_shared/supabase.mjs';
import {
  PRESERVED_PRICING,
  actualCostMicro,
  pricingSchedule,
  reserveCostMicro,
} from './billing.mjs';
import { AGENT_TOOLS, TOOL_NAMES, buildAgentInstructions } from './tools.mjs';

const MAX_RESPONSE_BYTES = 256 * 1024;
const REASONING_MODEL_RE = /^(?:gpt-[56]|o[134])/i;

async function readLimitedText(res, limit) {
  if (Number(res.headers.get('content-length')) > limit) {
    throw problem(502, 'invalid', 'AI 응답 크기가 허용 범위를 초과했어요.');
  }
  const reader = res.body?.getReader();
  if (!reader) return '';
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let size = 0;
  let text = '';
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > limit) {
        await reader.cancel();
        throw problem(502, 'invalid', 'AI 응답 크기가 허용 범위를 초과했어요.');
      }
      text += decoder.decode(value, { stream: true });
    }
    return text + decoder.decode();
  } finally {
    reader.releaseLock();
  }
}

function isProviderBillingError(res, detail) {
  const codes = [detail?.error?.code, detail?.error?.type];
  return res.status === 402 || codes.some((code) => typeof code === 'string' &&
    /^(?:insufficient_quota|billing_(?:not_active|hard_limit_reached|limit_exceeded)|insufficient_credits?|credit_balance_too_low|credits_exhausted)$/i.test(code));
}

function retryDelayMs(res, attempt) {
  const ms = res.headers.get('retry-after-ms');
  if (ms && /^\d+(?:\.\d+)?$/.test(ms)) return Number(ms);
  const sec = res.headers.get('retry-after');
  if (sec && /^\d+(?:\.\d+)?$/.test(sec)) return Number(sec) * 1000;
  return 450 * (attempt + 1) + Math.floor(Math.random() * 180);
}

function sleepAbortable(ms, signal) {
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal.reason);
    };
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

export function resolveVisionDetail(observation) {
  const raw = observation?.screenshotDetail;
  if (raw === 'high' || raw === 'low' || raw === 'auto') return raw;
  if (
    observation?.recoveryHint ||
    observation?.loopWarning ||
    observation?.hasCanvas ||
    Boolean(observation?.activeModal) ||
    Number(observation?.viewportElementCount) > 30 ||
    (observation?.elements?.length || 0) < 4
  ) {
    return 'high';
  }
  return 'auto';
}

export function resolveReasoningEffort(observation) {
  const stepNumber = observation?.stepNumber;
  const isFirstStep =
    stepNumber === 1 ||
    (
      !(Number.isInteger(stepNumber) && stepNumber > 1) &&
      (!Array.isArray(observation?.stepHistory) || observation.stepHistory.length === 0)
    );
  const needsEscalation = Boolean(
    isFirstStep ||
    observation?.recoveryHint ||
    observation?.loopWarning ||
    observation?.hasCanvas ||
    observation?.activeModal ||
    (observation?.elements?.length || 0) < 4
  );
  return needsEscalation ? 'medium' : 'low';
}

export function estimateInputTokensLocal(basePayload) {
  const contentParts = basePayload?.input?.[0]?.content || [];
  const payloadText = JSON.stringify({
    instructions: basePayload?.instructions || '',
    input: contentParts.filter((p) => p?.type !== 'input_image'),
    tools: basePayload?.tools || [],
  });
  const textBytes = new TextEncoder().encode(payloadText).byteLength;
  // Inspect actual input_image part(s) in basePayload: 0 if absent (e.g. config.vision === false),
  // 480 only when detail === 'low', and 2200 when detail is 'auto' or 'high'.
  const imageTokens = contentParts
    .filter((p) => p?.type === 'input_image')
    .reduce((sum, part) => sum + (part.detail === 'low' ? 480 : 2200), 0);
  return Math.max(1, Math.ceil(textBytes / 1.8) + imageTokens + 512);
}

function buildResponsesInput(observation, screenshot, config) {
  const content = [{ type: 'input_text', text: JSON.stringify(observation) }];
  if (screenshot && config.vision) {
    content.push({
      type: 'input_image',
      image_url: screenshot,
      detail: resolveVisionDetail(observation),
    });
  }
  return {
    model: config.model,
    instructions: buildAgentInstructions(observation.locale, observation.mode, observation.character || null),
    input: [{ role: 'user', content }],
    tools: AGENT_TOOLS,
    tool_choice: 'required',
    parallel_tool_calls: false,
  };
}

async function postOpenAI(send, url, apiKey, payload, { signal, counting = false, billing }) {
  const options = {
    method: 'POST',
    redirect: 'error',
    cache: 'no-store',
    signal,
    headers: {
      authorization: 'Bearer ' + apiKey,
      'content-type': 'application/json',
    },
    body: JSON.stringify(payload),
  };

  for (let attempt = 0; ; attempt++) {
    if (signal.aborted) {
      await billing?.rollback?.();
      signal.throwIfAborted();
    }
    let res;
    try {
      res = await send(url, options);
    } catch {
      throw problem(503, 'network', 'AI 서버에 연결하지 못했어요. 잠시 후 다시 시도해 주세요.');
    }
    if (res.ok) return res;

    let detail = null;
    if (res.headers.get('content-type')?.split(';')[0].trim() === 'application/json') {
      try {
        detail = JSON.parse(await readLimitedText(res, 192 * 1024));
      } catch {
        // Keep unknown failure safe
      }
    }

    const billingIssue = isProviderBillingError(res, detail);
    const rejectedWithoutOutput = [400, 401, 402, 403, 404, 429].includes(res.status) &&
      typeof detail?.error?.type === 'string' && !detail.output && !detail.usage;
    const retryable = !billingIssue && res.status === 429 && attempt < 2 &&
      (counting || ['rate_limit_exceeded', 'rate_limit_error', 'requests', 'tokens'].includes(detail?.error?.code || detail?.error?.type));

    if (retryable) {
      const wait = retryDelayMs(res, attempt);
      if (wait <= 3000) {
        try {
          await sleepAbortable(wait, signal);
        } catch (err) {
          await billing?.rollback?.();
          throw err;
        }
        continue;
      }
    }

    if (billing) {
      if (detail?.usage) await billing.settle(detail.usage);
      else if (rejectedWithoutOutput || (res.status >= 500 && !detail?.output?.length)) {
        await billing.rollback();
      }
    }

    if (billingIssue) throw problem(503, 'provider_billing', '요기 운영자가 OpenAI 결제 상태를 확인해야 해요.');
    if (res.status === 429) throw problem(503, 'provider_busy', 'AI 서버에 요청이 몰렸어요. 잠시 후 다시 시도해 주세요.');
    return res;
  }
}

export async function countAndBoundStep({ env, send, config, observation, screenshot, availableMicroKrw, signal }) {
  const basePayload = buildResponsesInput(observation, screenshot, config);
  const minCost = reserveCostMicro(env, config.model, 1, PRESERVED_PRICING.MIN_OUTPUT_TOKENS);
  if (minCost > availableMicroKrw) {
    throw problem(429, 'monthly_limit', '남은 AI 예산으로 이번 단계를 진행하기 어려워요. 추가 요금 없이 멈췄어요.', {
      quotaState: 'insufficient_budget',
    });
  }

  const schedule = pricingSchedule(env, config.model);
  if (!schedule) {
    throw problem(503, 'setup', 'AI 모델의 원화 단가 설정을 확인해 주세요.');
  }

  const estimatedInputTokens = estimateInputTokensLocal(basePayload);
  const estimatedUpperCost = reserveCostMicro(
    env,
    config.model,
    Math.min(schedule.context, estimatedInputTokens),
    PRESERVED_PRICING.MAX_OUTPUT_TOKENS
  );

  if (estimatedUpperCost <= availableMicroKrw && estimatedInputTokens <= schedule.context) {
    return {
      basePayload,
      boundMicroKrw: estimatedUpperCost,
      maxOutputTokens: PRESERVED_PRICING.MAX_OUTPUT_TOKENS,
      inputTokens: estimatedInputTokens,
      countedRemotely: false,
    };
  }

  const countRes = await postOpenAI(
    send,
    config.baseUrl + '/responses/input_tokens',
    config.apiKey,
    {
      model: basePayload.model,
      instructions: basePayload.instructions,
      input: basePayload.input,
      tools: basePayload.tools,
    },
    { signal: AbortSignal.any([signal, AbortSignal.timeout(15_000)]), counting: true }
  );

  if ([401, 403, 404].includes(countRes.status)) {
    throw problem(503, 'setup', '운영자가 OpenAI 모델 설정을 확인해야 해요.');
  }
  if (!countRes.ok) {
    throw problem(502, 'network', '이번 단계의 사용량을 확인하지 못했어요.');
  }

  const receipt = JSON.parse(await readLimitedText(countRes, 8192));
  const inputTokens = receipt?.input_tokens;
  if (receipt?.object !== 'response.input_tokens' || !Number.isSafeInteger(inputTokens) || inputTokens < 1) {
    throw problem(502, 'network', '이번 단계의 사용량을 확인하지 못했어요.');
  }

  const costFor = (outTokens) => reserveCostMicro(env, config.model, inputTokens, outTokens);
  if (costFor(PRESERVED_PRICING.MIN_OUTPUT_TOKENS) > availableMicroKrw) {
    throw problem(429, 'monthly_limit', '남은 AI 예산으로 이번 단계를 진행하기 어려워요. 추가 요금 없이 멈췄어요.', {
      quotaState: 'insufficient_budget',
    });
  }

  let lo = PRESERVED_PRICING.MIN_OUTPUT_TOKENS;
  let hi = PRESERVED_PRICING.MAX_OUTPUT_TOKENS;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (costFor(mid) <= availableMicroKrw) lo = mid;
    else hi = mid - 1;
  }

  return {
    basePayload,
    boundMicroKrw: costFor(lo),
    maxOutputTokens: lo,
    inputTokens,
    countedRemotely: true,
  };
}

export function extractToolAction(reply) {
  if (!reply || reply.status !== 'completed' || !Array.isArray(reply.output)) {
    throw problem(502, 'invalid', 'AI가 다음 행동을 결정하지 못했어요.');
  }
  const call = reply.output.find((item) => item?.type === 'function_call' && TOOL_NAMES.has(item.name));
  if (call) {
    let args;
    try {
      args = typeof call.arguments === 'string' ? JSON.parse(call.arguments) : (call.arguments || {});
    } catch {
      throw problem(502, 'invalid', 'AI 행동 인자를 해석하지 못했어요.');
    }
    if (!args || typeof args !== 'object' || Array.isArray(args)) {
      throw problem(502, 'invalid', 'AI 행동 인자가 올바르지 않아요.');
    }
    const { planStepUpdate, ...cleanArgs } = args;
    const validPlanUpdate = (
      planStepUpdate &&
      typeof planStepUpdate === 'object' &&
      !Array.isArray(planStepUpdate) &&
      Array.isArray(planStepUpdate.steps) &&
      planStepUpdate.steps.length > 0
    )
      ? planStepUpdate
      : null;
    return {
      tool: call.name,
      args: cleanArgs,
      callId: typeof call.call_id === 'string' ? call.call_id : '',
      ...(validPlanUpdate ? { planStepUpdate: validPlanUpdate } : {}),
    };
  }

  // Graceful fallback if model returned a final assistant message instead of calling finish()
  const msg = reply.output.findLast((item) => item?.type === 'message' && item.role === 'assistant');
  const text = Array.isArray(msg?.content)
    ? msg.content.filter((p) => p?.type === 'output_text' && typeof p.text === 'string').map((p) => p.text).join('').trim()
    : '';
  if (text) {
    return {
      tool: 'ask_user',
      args: { question: text.slice(0, 600), kind: 'choice' },
      callId: '',
    };
  }
  throw problem(502, 'invalid', 'AI 응답에서 실행할 행동을 찾지 못했어요.');
}

export async function runAgentStep({ env, send, config, observation, screenshot, counted, billing, signal }) {
  const basePayload = counted?.basePayload || buildResponsesInput(observation, screenshot, config);
  const maxOutputTokens = counted?.maxOutputTokens || PRESERVED_PRICING.MAX_OUTPUT_TOKENS;
  const requestBody = {
    ...basePayload,
    max_output_tokens: maxOutputTokens,
    service_tier: 'default',
    store: false,
    stream: false,
  };

  if (REASONING_MODEL_RE.test(config.model)) {
    requestBody.reasoning = { effort: resolveReasoningEffort(observation) };
  }

  let res = await postOpenAI(
    send,
    config.baseUrl + '/responses',
    config.apiKey,
    requestBody,
    {
      signal: AbortSignal.any([signal, AbortSignal.timeout(60_000)]),
      billing,
    }
  );

  // Clean fallback if a configured OpenAI model does not accept the reasoning parameter
  if (res.status === 400 && requestBody.reasoning) {
    const fallbackBody = { ...requestBody };
    delete fallbackBody.reasoning;
    res = await postOpenAI(
      send,
      config.baseUrl + '/responses',
      config.apiKey,
      fallbackBody,
      {
        signal: AbortSignal.any([signal, AbortSignal.timeout(60_000)]),
        billing,
      }
    );
  }

  if ([400, 401, 403, 404].includes(res.status)) {
    throw problem(503, 'setup', '운영자가 OpenAI 모델 설정을 확인해야 해요.');
  }
  if (!res.ok) {
    throw problem(502, 'network', 'AI 모델에 연결하지 못했어요.');
  }

  const raw = await readLimitedText(res, MAX_RESPONSE_BYTES);
  let reply;
  try {
    reply = JSON.parse(raw);
  } catch {
    throw problem(502, 'invalid', 'AI 응답 형식을 확인할 수 없어요.');
  }

  if (billing && reply?.usage) {
    const cost = actualCostMicro(env, config.model, reply.usage);
    await billing.settle(reply.usage, cost);
  }

  const action = extractToolAction(reply);
  return {
    action,
    usedImage: Boolean(screenshot && config.vision),
    responseId: typeof reply.id === 'string' ? reply.id : '',
  };
}

function extractWebSearchOutput(reply) {
  const texts = [];
  const sources = [];
  const seenUrls = new Set();

  for (const item of reply?.output || []) {
    if (item?.type !== 'message' || !Array.isArray(item.content)) continue;
    for (const part of item.content) {
      if (part?.type === 'output_text' && typeof part.text === 'string') {
        texts.push(part.text);
        for (const ann of part.annotations || []) {
          if (ann?.type === 'url_citation' && typeof ann.url === 'string' && !seenUrls.has(ann.url)) {
            seenUrls.add(ann.url);
            sources.push({
              title: String(ann.title || ann.url).slice(0, 140),
              url: ann.url.slice(0, 500),
            });
          }
        }
      }
    }
  }

  return {
    summary: texts.join('\n').trim().slice(0, 3500),
    sources: sources.slice(0, 8),
  };
}

export async function runWebSearch({ env, send, config, query, locale = 'ko', maxOutputTokens = 1600, billing, signal }) {
  const isKo = locale !== 'en';
  const instructions = isKo
    ? '최신 웹 검색 결과를 바탕으로 핵심 사실과 정확한 공식 URL을 간결한 한국어로 정리해 주세요.'
    : 'Using live web search results, concisely summarize the key facts and exact official URLs in English.';

  const makePayload = (toolType) => ({
    model: config.model,
    instructions,
    input: query,
    tools: [{ type: toolType }],
    max_output_tokens: Math.min(maxOutputTokens, PRESERVED_PRICING.MAX_OUTPUT_TOKENS),
    service_tier: 'default',
    store: false,
    stream: false,
  });

  let res = await postOpenAI(
    send,
    config.baseUrl + '/responses',
    config.apiKey,
    makePayload('web_search'),
    {
      signal: AbortSignal.any([signal, AbortSignal.timeout(45_000)]),
      billing,
    }
  );

  // Fallback to web_search_preview if OpenAI endpoint expects the preview tool name
  if (res.status === 400) {
    res = await postOpenAI(
      send,
      config.baseUrl + '/responses',
      config.apiKey,
      makePayload('web_search_preview'),
      {
        signal: AbortSignal.any([signal, AbortSignal.timeout(45_000)]),
        billing,
      }
    );
  }

  if ([400, 401, 403, 404].includes(res.status)) {
    throw problem(503, 'setup', '온라인 웹 검색 설정을 확인해야 해요.');
  }
  if (!res.ok) {
    throw problem(502, 'network', '온라인 웹 검색에 연결하지 못했어요.');
  }

  const raw = await readLimitedText(res, MAX_RESPONSE_BYTES);
  let reply;
  try {
    reply = JSON.parse(raw);
  } catch {
    throw problem(502, 'invalid', '웹 검색 결과를 해석하지 못했어요.');
  }

  if (billing && reply?.usage) {
    const cost = actualCostMicro(env, config.model, reply.usage);
    await billing.settle(reply.usage, cost);
  }

  return extractWebSearchOutput(reply);
}
