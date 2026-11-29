// The ledger uses millionths of a won. Rates are KRW per million tokens,
// so one token at a rate of 125.5 costs 125.5 ledger units.
export const MAX_COMPLETION_TOKENS = 4096;
export const PRO_MODEL = 'gpt-6.2-sol';
export const SHORT_CONTEXT_LIMIT = 272000;
export function countedSol(config) {
  return config?.model === PRO_MODEL && config.url?.href === 'https://api.openai.com/v1/chat/completions';
}
const scale = 1_000_000n;

function rate(value, allowZero = false) {
  const digits = /^(\d{1,9})(?:\.(\d{1,6}))?$/.exec(value?.trim() ?? '');
  if (!digits) return null;
  const fixed = BigInt(digits[1]) * scale + BigInt((digits[2] || '').padEnd(6,'0'));
  return fixed > 0n || allowZero ? fixed : null;
}

function microWon(amount) {
  const rounded = (amount + scale - 1n) / scale;
  return rounded <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(rounded) : null;
}

function prices(env, config) {
  const official = countedSol(config);
  // The published schedule applies only to this exact model at the first-party endpoint.
  const setting = (key, fallback) => env(key)?.trim() ?? (official ? fallback : undefined);
  if (!config?.model || setting('YOGI_PRO_PRICED_MODEL',PRO_MODEL) !== config.model) return null;
  const rawContext = setting('YOGI_PRO_CONTEXT_TOKENS','922000');
  if (!/^[1-9]\d{0,7}$/.test(rawContext || '')) return null;
  const input = rate(setting('YOGI_PRO_INPUT_KRW_PER_MILLION','2800'));
  const output = rate(setting('YOGI_PRO_OUTPUT_KRW_PER_MILLION','14000'));
  const rawCached = setting('YOGI_PRO_CACHED_INPUT_KRW_PER_MILLION','140');
  const cached = rawCached ? rate(rawCached,true) : input;
  if (input === null || output === null || cached === null || cached > input) return null;
  const context = Math.min(Number(rawContext), official ? SHORT_CONTEXT_LIMIT : Infinity);
  // Use the provider's hard ceiling: this bound includes images, framing and
  // hidden input tokens. A JS string length estimate could under-reserve them.
  const upper = microWon(BigInt(context)*input + BigInt(MAX_COMPLETION_TOKENS)*output);
  return upper === null ? null : {input,output,cached,context,upper};
}

export function costReady(env,config) {
  return prices(env,config) !== null;
}

export function reserveCost(env,config,inputTokens,outputTokens=MAX_COMPLETION_TOKENS) {
  const schedule = prices(env,config);
  if (!schedule) throw Object.assign(Error('요기 Pro 모델의 원화 단가 설정을 확인해 주세요.'),{status:503,code:'setup'});
  if (inputTokens === undefined) return schedule.upper;
  if (!Number.isSafeInteger(inputTokens) || inputTokens <= 0 || inputTokens > schedule.context ||
      !Number.isSafeInteger(outputTokens) || outputTokens <= 0 || outputTokens > MAX_COMPLETION_TOKENS)
    throw Object.assign(Error('한 번에 처리할 수 있는 모델 입력 범위를 초과했어요.'),{status:413,code:'invalid'});
  return microWon(BigInt(inputTokens)*schedule.input + BigInt(outputTokens)*schedule.output);
}

export function actualCost(env,config,usage) {
  const schedule=prices(env,config);
  if (!schedule || !usage || typeof usage !== 'object') return null;
  const {prompt_tokens:input,completion_tokens:output,total_tokens:total}=usage;
  const cached=usage.prompt_tokens_details?.cached_tokens ?? 0;
  if (!Number.isSafeInteger(input) || input<=0 || input>schedule.context ||
      !Number.isSafeInteger(output) || output<0 || output>MAX_COMPLETION_TOKENS ||
      !Number.isSafeInteger(cached) || cached<0 || cached>input ||
      (total!==undefined && total !== input+output)) return null;
  // completion_tokens already includes reasoning tokens on supported hosts.
  return microWon(BigInt(input-cached)*schedule.input + BigInt(cached)*schedule.cached + BigInt(output)*schedule.output);
}
