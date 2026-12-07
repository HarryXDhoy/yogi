// Yogi v2.2 Pricing, Micro-Won Token Ledger, Dual Checkout Catalog (Korea Groble KRW + Global Polar.sh USD).
// Preserves legacy v1/v2.1 KRW constants & grandfathered contracts seamlessly alongside v2.2 Free / Pro / Max tiers.

import { problem } from '../_shared/supabase.mjs';

export const PRESERVED_PRICING = Object.freeze({
  FREE_MONTHLY_TASKS: 10,
  FREE_MAX_MODEL_CALLS: 33,
  PRO_MONTHLY_PRICE_KRW: 4900,
  PRO_ANNUAL_PRICE_KRW: 53900,
  PRO_MONTHLY_BUDGET_KRW: 4500,
  PRO_MONTHLY_BUDGET_MICRO_KRW: 4_500_000_000,
  PRO_MAX_STEPS: 256,
  PRO_MAX_MODEL_CALLS: 515,
  MAX_ROLLBACKS_24H: 20,
  DEFAULT_MODEL: 'gpt-6.2-sol',
  DEFAULT_REALTIME_MODEL: 'gpt-realtime-2.1-mini',
  SHORT_CONTEXT_LIMIT: 272_000,
  MAX_OUTPUT_TOKENS: 4096,
  MIN_OUTPUT_TOKENS: 512,
  INPUT_KRW_PER_MILLION: 2800,
  CACHED_INPUT_KRW_PER_MILLION: 140,
  OUTPUT_KRW_PER_MILLION: 14000,
  VOICE_USER_CAPS: Object.freeze({ perMinute: 4, perDay: 20, perMonth: 100 }),
  VOICE_GLOBAL_CAPS: Object.freeze({ perMinute: 20, perDay: 120, perMonth: 2000 }),
});

export const V22_PRICING = Object.freeze({
  KRW_PER_USD: 1400,
  FREE: Object.freeze({
    monthlyTasks: 10,
    maxConcurrentTasks: 1,
    maxSteps: 30,
    maxModelCalls: 33,
    voiceCaps: Object.freeze({ perMinute: 4, perDay: 20, perMonth: 100 }),
  }),
  PRO: Object.freeze({
    monthlyPriceKrw: 9900,
    annualPriceKrw: 99000,
    annualOrigKrw: 118800,
    monthlyPriceUsdCents: 799,
    annualPriceUsdCents: 7990,
    annualOrigUsdCents: 9588,
    monthlyBudgetKrw: 8900,
    monthlyBudgetMicroKrw: 8_900_000_000,
    maxConcurrentTasks: 2,
    maxSteps: 256,
    maxModelCalls: 515,
    voiceCaps: Object.freeze({ perMinute: 6, perDay: 40, perMonth: 200 }),
  }),
  MAX: Object.freeze({
    monthlyPriceKrw: 19900,
    annualPriceKrw: 199000,
    annualOrigKrw: 238800,
    monthlyPriceUsdCents: 1599,
    annualPriceUsdCents: 15990,
    annualOrigUsdCents: 19188,
    monthlyBudgetKrw: 18900,
    monthlyBudgetMicroKrw: 18_900_000_000,
    maxConcurrentTasks: 6,
    maxSteps: 512,
    maxModelCalls: 1024,
    voiceCaps: Object.freeze({ perMinute: 12, perDay: 120, perMonth: 600 }),
  }),
  TRIAL: Object.freeze({
    tier: 'pro',
    days: 7,
    tasks: 30,
  }),
});

const SCALE = 1_000_000n;
const PAID_TIERS = new Set(['pro', 'max']);
export const MODEL_PRICING_DEFAULTS = Object.freeze({
  'gpt-5.4-mini': Object.freeze({
    inputKrwPerMillion: 1100,
    cachedInputKrwPerMillion: 110,
    outputKrwPerMillion: 6600,
  }),
});

export function trimEnv(env, key) {
  if (typeof env !== 'function') return '';
  const val = env(key);
  return typeof val === 'string' ? val.trim() : '';
}

export const V24_MEDIA_PRICING = Object.freeze({
  DEFAULT_IMAGE_MODEL: 'gpt-image-1',
  IMAGE_GEN_KRW: 60,
  IMAGE_GEN_MICRO_KRW: 60_000_000,
  CODE_INTERPRETER_SESSION_KRW: 45,
  CODE_INTERPRETER_SESSION_MICRO_KRW: 45_000_000,
});

// v2.6 Tiered 1-time extra credit packs (1 credit = 1 KRW internal cost = 1,000,000 micro-credits; unused balance rolls over)
export const V26_TOPUP_PACKS = Object.freeze({
  paid: Object.freeze({
    small: Object.freeze({
      packId: 'pro_s',
      size: 'small',
      tierGroup: 'paid',
      credits: 4500,
      creditGrantMicro: 4_500_000_000,
      priceKrw: 5000,
      priceUsdCents: 399,
    }),
    large: Object.freeze({
      packId: 'pro_l',
      size: 'large',
      tierGroup: 'paid',
      credits: 9500,
      creditGrantMicro: 9_500_000_000,
      priceKrw: 10000,
      priceUsdCents: 799,
    }),
  }),
  free: Object.freeze({
    small: Object.freeze({
      packId: 'free_s',
      size: 'small',
      tierGroup: 'free',
      credits: 1500,
      creditGrantMicro: 1_500_000_000,
      priceKrw: 5000,
      priceUsdCents: 399,
    }),
    large: Object.freeze({
      packId: 'free_l',
      size: 'large',
      tierGroup: 'free',
      credits: 3500,
      creditGrantMicro: 3_500_000_000,
      priceKrw: 10000,
      priceUsdCents: 799,
    }),
  }),
});

export function isPaidTopupPlan(planOrStatus) {
  if (planOrStatus && typeof planOrStatus === 'object') {
    if (planOrStatus.trial === true) return false;
    if (planOrStatus.isPaid === true) return planOrStatus.plan === 'pro' || planOrStatus.plan === 'max';
    if (planOrStatus.isPaid === false) return false;
    return planOrStatus.plan === 'pro' || planOrStatus.plan === 'max';
  }
  return planOrStatus === 'pro' || planOrStatus === 'max';
}

export function resolveTopupOffer(planOrStatus, packSize, currency, env) {
  const size = packSize === 'large' ? 'large' : (packSize === 'small' ? 'small' : null);
  if (!size) return null;
  const effCurrency = currency === 'USD' ? 'USD' : 'KRW';
  const tierGroup = isPaidTopupPlan(planOrStatus) ? 'paid' : 'free';
  const spec = V26_TOPUP_PACKS[tierGroup][size];
  const isLarge = size === 'large';

  if (effCurrency === 'USD') {
    const polarReady = Boolean(env('POLAR_ACCESS_TOKEN')?.trim() && env('POLAR_WEBHOOK_SECRET')?.trim());
    if (!polarReady) return null;
    const productId = tierGroup === 'free'
      ? (env(isLarge ? 'POLAR_TOPUP_FREE_LARGE_PRODUCT_ID' : 'POLAR_TOPUP_FREE_SMALL_PRODUCT_ID')?.trim()
        || env(isLarge ? 'POLAR_TOPUP_LARGE_PRODUCT_ID' : 'POLAR_TOPUP_SMALL_PRODUCT_ID')?.trim()
        || '')
      : (env(isLarge ? 'POLAR_TOPUP_LARGE_PRODUCT_ID' : 'POLAR_TOPUP_SMALL_PRODUCT_ID')?.trim() || '');
    if (!productId || productId.length > 200) return null;
    return {
      provider: 'polar',
      currency: 'USD',
      orderKind: 'topup',
      packId: spec.packId,
      size: spec.size,
      tierGroup,
      credits: spec.credits,
      creditGrantMicro: spec.creditGrantMicro,
      amount: spec.priceUsdCents,
      priceMinor: spec.priceUsdCents,
      priceKrw: spec.priceKrw,
      productId,
      url: null,
    };
  }

  const grobleReady = Boolean(env('GROBLE_WEBHOOK_SECRET')?.trim());
  if (!grobleReady) return null;
  const productId = tierGroup === 'free'
    ? (env(isLarge ? 'GROBLE_TOPUP_FREE_LARGE_PRODUCT_ID' : 'GROBLE_TOPUP_FREE_SMALL_PRODUCT_ID')?.trim()
      || env(isLarge ? 'GROBLE_TOPUP_LARGE_PRODUCT_ID' : 'GROBLE_TOPUP_SMALL_PRODUCT_ID')?.trim()
      || '')
    : (env(isLarge ? 'GROBLE_TOPUP_LARGE_PRODUCT_ID' : 'GROBLE_TOPUP_SMALL_PRODUCT_ID')?.trim() || '');
  const rawUrl = tierGroup === 'free'
    ? (env(isLarge ? 'GROBLE_TOPUP_FREE_LARGE_URL' : 'GROBLE_TOPUP_FREE_SMALL_URL')?.trim()
      || env(isLarge ? 'GROBLE_TOPUP_LARGE_URL' : 'GROBLE_TOPUP_SMALL_URL')?.trim()
      || '')
    : (env(isLarge ? 'GROBLE_TOPUP_LARGE_URL' : 'GROBLE_TOPUP_SMALL_URL')?.trim() || '');
  const url = validGrobleUrl(rawUrl);
  if (!productId || productId.length > 200 || !url) return null;

  return {
    provider: 'groble',
    currency: 'KRW',
    orderKind: 'topup',
    packId: spec.packId,
    size: spec.size,
    tierGroup,
    credits: spec.credits,
    creditGrantMicro: spec.creditGrantMicro,
    amount: spec.priceKrw,
    priceMinor: spec.priceKrw,
    priceKrw: spec.priceKrw,
    productId,
    url,
  };
}

export function getTopupPacksCatalog(planOrStatus, env, currency = null) {
  const tierGroup = isPaidTopupPlan(planOrStatus) ? 'paid' : 'free';
  const group = V26_TOPUP_PACKS[tierGroup];
  const effCurr = currency === 'USD' ? 'USD' : (currency === 'KRW' ? 'KRW' : null);

  return ['small', 'large'].map((size) => {
    const spec = group[size];
    const krwOffer = typeof env === 'function' ? resolveTopupOffer(planOrStatus, size, 'KRW', env) : null;
    const usdOffer = typeof env === 'function' ? resolveTopupOffer(planOrStatus, size, 'USD', env) : null;
    return {
      packId: spec.packId,
      size: spec.size,
      tierGroup,
      credits: spec.credits,
      creditGrantMicro: spec.creditGrantMicro,
      priceKrw: spec.priceKrw,
      priceUsdCents: spec.priceUsdCents,
      currencies: {
        KRW: { available: Boolean(krwOffer), priceMinor: spec.priceKrw },
        USD: { available: Boolean(usdOffer), priceMinor: spec.priceUsdCents },
      },
      ...(effCurr
        ? {
            currency: effCurr,
            priceMinor: effCurr === 'USD' ? spec.priceUsdCents : spec.priceKrw,
            available: Boolean(effCurr === 'USD' ? usdOffer : krwOffer),
          }
        : {}),
    };
  });
}

function parseRateMicro(raw, allowZero = false) {
  const m = /^(\d{1,9})(?:\.(\d{1,6}))?$/.exec((raw ?? '').trim());
  if (!m) return null;
  const fixed = BigInt(m[1]) * SCALE + BigInt((m[2] || '').padEnd(6, '0'));
  return fixed > 0n || allowZero ? fixed : null;
}

function ceilMicroWon(scaled) {
  const rounded = (scaled + SCALE - 1n) / SCALE;
  return rounded <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(rounded) : null;
}

export function resolveOpenAIConfig(env, plan = 'free') {
  const apiKey = env('YOGI_MODEL_API_KEY')?.trim() || '';
  if (!apiKey || !/^[\x21-\x7e]+$/.test(apiKey)) return null;

  const rawBase = (env('YOGI_MODEL_BASE_URL') || 'https://api.openai.com/v1').trim();
  let url;
  try {
    url = new URL(rawBase);
  } catch {
    return null;
  }
  // Strict 100% OpenAI API constraint
  if (url.origin !== 'https://api.openai.com') return null;
  const basePath = url.pathname.replace(/\/+$/, '');
  if (!['/v1', '/v1/responses', '/v1/chat/completions'].includes(basePath)) return null;

  const explicitAgent = env('YOGI_AGENT_MODEL')?.trim();
  const planModel = plan === 'free'
    ? (explicitAgent || env('YOGI_DEFAULT_MODEL')?.trim() || PRESERVED_PRICING.DEFAULT_MODEL)
    : (explicitAgent || env('YOGI_PRO_MODEL')?.trim() || PRESERVED_PRICING.DEFAULT_MODEL);

  if (!planModel || planModel.length > 180 || /[\x00-\x1f\x7f]/.test(planModel)) return null;

  const vision = (env('YOGI_MODEL_VISION') ?? 'true').trim() !== 'false';
  const rawSearchModel = trimEnv(env, 'YOGI_SEARCH_MODEL');
  const searchModel = (rawSearchModel && rawSearchModel.length <= 180 && !/[\x00-\x1f\x7f]/.test(rawSearchModel))
    ? rawSearchModel
    : planModel;
  const rawImageModel = env('YOGI_IMAGE_MODEL')?.trim() || V24_MEDIA_PRICING.DEFAULT_IMAGE_MODEL;
  const imageModel = (rawImageModel && rawImageModel.length <= 180 && !/[\x00-\x1f\x7f]/.test(rawImageModel))
    ? rawImageModel
    : V24_MEDIA_PRICING.DEFAULT_IMAGE_MODEL;
  const rawFastModel = trimEnv(env, 'OPENAI_FAST_MODEL');
  const fastModel = (rawFastModel && rawFastModel.length <= 180 && !/[\x00-\x1f\x7f]/.test(rawFastModel))
    ? rawFastModel
    : null;
  return {
    apiKey,
    model: planModel,
    fastModel,
    searchModel,
    imageModel,
    baseUrl: 'https://api.openai.com/v1',
    vision,
  };
}

export function buildCreditLimitProblem(reservation = null, fallbackContext = {}, env = null) {
  const res = reservation && typeof reservation === 'object' ? reservation : {};
  const ctx = fallbackContext && typeof fallbackContext === 'object' ? fallbackContext : {};
  const monthlyExhausted = Boolean(
    (Number.isFinite(res.monthlyRemainingMicroKrw) && res.monthlyRemainingMicroKrw <= 0) ||
    res.reason === 'monthly_limit' ||
    res.limitingBucket === 'month' ||
    res.usagePeriod === 'month'
  );
  const isWeekly = !monthlyExhausted && Boolean(
    res.limitingBucket === 'week' ||
    res.usagePeriod === 'week' ||
    res.reason === 'weekly_limit' ||
    ctx.limitingBucket === 'week' ||
    ctx.usagePeriod === 'week' ||
    ctx.reason === 'weekly_limit'
  );
  const code = isWeekly ? 'weekly_limit' : 'monthly_limit';
  const usagePeriod = isWeekly ? 'week' : 'month';
  const weeklyResetsAt = res.weeklyResetsAt || ctx.weeklyResetsAt || res.usage?.weekly?.resetsAt || null;
  const monthlyResetsAt = res.monthlyResetsAt || ctx.monthlyResetsAt || res.usage?.monthly?.resetsAt || null;
  const resetsAt = isWeekly
    ? (weeklyResetsAt || res.resetsAt || ctx.resetsAt || null)
    : (monthlyResetsAt || res.resetsAt || ctx.resetsAt || null);
  const isEn = ctx.locale === 'en';
  const message = isWeekly
    ? (isEn
        ? "You've reached this week's usage limit. Paused with zero extra charges."
        : '이번 주 사용량에 도달했어요. 추가 요금 없이 멈췄어요.')
    : (isEn
        ? "You've reached this month's credit limit. Paused with zero extra charges."
        : '이번 달 크레딧을 모두 사용했어요. 추가 요금 없이 멈췄어요.');

  const plan = res.plan || ctx.plan || 'pro';
  const trial = Boolean(res.trial ?? ctx.trial ?? (res.usagePeriod === 'trial' || res.usage?.period === 'trial'));
  const isPaid = Boolean(res.isPaid ?? ctx.isPaid ?? ((plan === 'pro' || plan === 'max') && !trial));
  const extra = {
    quotaState: 'insufficient_credits',
    reason: code,
    usagePeriod,
    limitingBucket: usagePeriod,
    resetsAt,
    ...(weeklyResetsAt ? { weeklyResetsAt } : {}),
    ...(monthlyResetsAt ? { monthlyResetsAt } : {}),
    plan,
    isPaid,
    trial,
    ...(typeof env === 'function' ? { topupPacks: getTopupPacksCatalog({ plan, isPaid, trial }, env) } : {}),
  };
  return problem(429, code, message, extra);
}

export function resolveImageGenCostMicro(env) {
  const raw = typeof env === 'function' ? env('YOGI_IMAGE_GEN_KRW') : '';
  const parsed = typeof raw === 'string' && raw.trim() ? parseRateMicro(raw, false) : null;
  if (parsed !== null && parsed <= BigInt(Number.MAX_SAFE_INTEGER)) {
    return Number(parsed);
  }
  return V24_MEDIA_PRICING.IMAGE_GEN_MICRO_KRW;
}

export function resolveCodeInterpreterSessionMicro(env) {
  const raw = typeof env === 'function' ? env('YOGI_CODE_INTERPRETER_KRW') : '';
  const parsed = typeof raw === 'string' && raw.trim() ? parseRateMicro(raw, false) : null;
  if (parsed !== null && parsed <= BigInt(Number.MAX_SAFE_INTEGER)) {
    return Number(parsed);
  }
  return V24_MEDIA_PRICING.CODE_INTERPRETER_SESSION_MICRO_KRW;
}

export function pricingSchedule(env, modelName) {
  if (!modelName) return null;
  const pricedModel = trimEnv(env, 'YOGI_PRO_PRICED_MODEL') || PRESERVED_PRICING.DEFAULT_MODEL;
  const configuredSearchModel = trimEnv(env, 'YOGI_SEARCH_MODEL');
  const modelDefaults = Object.hasOwn(MODEL_PRICING_DEFAULTS, modelName)
    ? MODEL_PRICING_DEFAULTS[modelName]
    : null;
  const isSearchModel = Boolean(configuredSearchModel && modelName === configuredSearchModel);
  const hasExplicitProRates = Boolean(trimEnv(env, 'YOGI_PRO_INPUT_KRW_PER_MILLION') && trimEnv(env, 'YOGI_PRO_OUTPUT_KRW_PER_MILLION'));

  if (modelName !== pricedModel && !modelDefaults && !isSearchModel && !hasExplicitProRates) {
    return null;
  }

  const rawContext = trimEnv(env, 'YOGI_PRO_CONTEXT_TOKENS') || '922000';
  if (!/^[1-9]\d{0,7}$/.test(rawContext)) return null;

  let input;
  let output;
  let cached;

  if (modelName !== pricedModel && (modelDefaults || isSearchModel)) {
    const customIn = isSearchModel ? trimEnv(env, 'YOGI_SEARCH_INPUT_KRW_PER_MILLION') : '';
    const customOut = isSearchModel ? trimEnv(env, 'YOGI_SEARCH_OUTPUT_KRW_PER_MILLION') : '';
    const customCached = isSearchModel ? trimEnv(env, 'YOGI_SEARCH_CACHED_INPUT_KRW_PER_MILLION') : '';

    const proIn = trimEnv(env, 'YOGI_PRO_INPUT_KRW_PER_MILLION') || String(PRESERVED_PRICING.INPUT_KRW_PER_MILLION);
    const proOut = trimEnv(env, 'YOGI_PRO_OUTPUT_KRW_PER_MILLION') || String(PRESERVED_PRICING.OUTPUT_KRW_PER_MILLION);
    const proCached = env('YOGI_PRO_CACHED_INPUT_KRW_PER_MILLION') ?? String(PRESERVED_PRICING.CACHED_INPUT_KRW_PER_MILLION);

    input = parseRateMicro(customIn || (modelDefaults ? String(modelDefaults.inputKrwPerMillion) : proIn));
    output = parseRateMicro(customOut || (modelDefaults ? String(modelDefaults.outputKrwPerMillion) : proOut));
    const rawCached = customCached || (modelDefaults ? String(modelDefaults.cachedInputKrwPerMillion) : proCached);
    cached = rawCached.trim() ? parseRateMicro(rawCached, true) : input;
  } else {
    input = parseRateMicro(trimEnv(env, 'YOGI_PRO_INPUT_KRW_PER_MILLION') || String(PRESERVED_PRICING.INPUT_KRW_PER_MILLION));
    output = parseRateMicro(trimEnv(env, 'YOGI_PRO_OUTPUT_KRW_PER_MILLION') || String(PRESERVED_PRICING.OUTPUT_KRW_PER_MILLION));
    const rawCached = env('YOGI_PRO_CACHED_INPUT_KRW_PER_MILLION') ?? String(PRESERVED_PRICING.CACHED_INPUT_KRW_PER_MILLION);
    cached = rawCached.trim() ? parseRateMicro(rawCached, true) : input;
  }

  if (input === null || output === null || cached === null || cached > input) return null;
  const context = Math.min(Number(rawContext), PRESERVED_PRICING.SHORT_CONTEXT_LIMIT);
  const upperMicro = ceilMicroWon(BigInt(context) * input + BigInt(PRESERVED_PRICING.MAX_OUTPUT_TOKENS) * output);
  if (upperMicro === null) return null;
  return { input, output, cached, context, upperMicro };
}

export function reserveCostMicro(env, modelName, inputTokens, outputTokens = PRESERVED_PRICING.MAX_OUTPUT_TOKENS) {
  const schedule = pricingSchedule(env, modelName);
  if (!schedule) throw problem(503, 'setup', 'AI 모델의 크레딧 단가 설정을 확인해 주세요.');
  if (inputTokens === undefined) return schedule.upperMicro;
  if (!Number.isSafeInteger(inputTokens) || inputTokens < 1 || inputTokens > schedule.context ||
      !Number.isSafeInteger(outputTokens) || outputTokens < 1 || outputTokens > PRESERVED_PRICING.MAX_OUTPUT_TOKENS) {
    throw problem(413, 'invalid', '한 번에 처리할 수 있는 입력 토큰 범위를 초과했어요.');
  }
  return ceilMicroWon(BigInt(inputTokens) * schedule.input + BigInt(outputTokens) * schedule.output);
}

export function actualCostMicro(env, modelName, usage) {
  const schedule = pricingSchedule(env, modelName);
  if (!schedule || !usage || typeof usage !== 'object') return null;
  const input = usage.input_tokens ?? usage.prompt_tokens;
  const output = usage.output_tokens ?? usage.completion_tokens;
  const cached = usage.input_tokens_details?.cached_tokens ?? usage.prompt_tokens_details?.cached_tokens ?? 0;
  if (!Number.isSafeInteger(input) || input < 1 || input > schedule.context ||
      !Number.isSafeInteger(output) || output < 0 || output > PRESERVED_PRICING.MAX_OUTPUT_TOKENS ||
      !Number.isSafeInteger(cached) || cached < 0 || cached > input) {
    return null;
  }
  return ceilMicroWon(
    BigInt(input - cached) * schedule.input +
    BigInt(cached) * schedule.cached +
    BigInt(output) * schedule.output
  );
}

function validGrobleUrl(raw) {
  if (!raw || typeof raw !== 'string') return null;
  try {
    const u = new URL(raw.trim());
    if (u.protocol !== 'https:' || u.port || u.username || u.password || u.hash) return null;
    if (!/^(?:[a-z0-9-]+\.)*groble\.im$/.test(u.hostname)) return null;
    return u;
  } catch {
    return null;
  }
}

function positiveInt(n) {
  return Number.isSafeInteger(n) && n > 0 && n <= 2_147_483_647;
}

export function buildOfferCatalog(env) {
  const proModel = resolveOpenAIConfig(env, 'pro');
  const grobleWebhookReady = Boolean(env('GROBLE_WEBHOOK_SECRET')?.trim());
  const polarReady = Boolean(env('POLAR_ACCESS_TOKEN')?.trim() && env('POLAR_WEBHOOK_SECRET')?.trim());
  const pricingOk = Boolean(proModel && pricingSchedule(env, proModel.model));
  const sales = [];
  const trials = [];

  if (!pricingOk) {
    return { sales, trials };
  }

  const minStepMicro = reserveCostMicro(env, proModel.model, 1, PRESERVED_PRICING.MIN_OUTPUT_TOKENS);

  const addSale = (raw) => {
    const provider = raw?.provider === 'polar' ? 'polar' : 'groble';
    const currency = raw?.currency === 'USD' ? 'USD' : 'KRW';
    if (!PAID_TIERS.has(raw?.tier) || ![1, 12].includes(raw?.months)) return false;
    const priceMinor = Number(raw.priceMinor ?? raw.amount);
    const priceKrw = Number(raw.priceKrw ?? (currency === 'USD'
      ? Math.max(Math.round((priceMinor / 100) * V22_PRICING.KRW_PER_USD), raw.monthlyBudget)
      : raw.amount));
    if (!positiveInt(priceMinor) || !positiveInt(priceKrw) || !positiveInt(raw.monthlyBudget) || raw.monthlyBudget > priceKrw) return false;
    if (raw.monthlyBudget * 1_000_000 < minStepMicro) return false;
    const productId = typeof raw.productId === 'string' ? raw.productId.trim() : '';
    if (!productId || productId.length > 200) return false;

    let url = null;
    let discountUrl = null;
    if (provider === 'groble') {
      url = validGrobleUrl(raw.url);
      if (!url) return false;
      if (raw.discountUrl) discountUrl = validGrobleUrl(raw.discountUrl);
    }

    if (sales.some((s) => (s.tier === raw.tier && s.months === raw.months && s.currency === currency) || s.productId === productId)) {
      return false;
    }

    sales.push({
      provider,
      currency,
      tier: raw.tier,
      months: raw.months,
      amount: priceMinor,
      priceMinor,
      priceKrw,
      monthlyBudget: raw.monthlyBudget,
      productId,
      url,
      discountUrl,
      discountId: typeof raw.discountId === 'string' && raw.discountId.trim() ? raw.discountId.trim() : null,
      ...(raw.origPriceMinor ? { origPriceMinor: raw.origPriceMinor } : {}),
      ...(raw.savingsLabel ? { savingsLabel: raw.savingsLabel } : {}),
    });
    return true;
  };

  // 1. Korea Groble KRW offers (prefer v2.2 Pro/Max products when configured; preserve legacy 4,900/53,900 fallback)
  if (grobleWebhookReady) {
    const grobleExitUrl = env('GROBLE_PRO_MONTHLY_DISCOUNT_URL')?.trim() || '';
    const v22ProMonthly = addSale({
      provider: 'groble',
      currency: 'KRW',
      tier: 'pro',
      months: 1,
      amount: Number(env('GROBLE_PRO_MONTHLY_PRICE_KRW')?.trim() || V22_PRICING.PRO.monthlyPriceKrw),
      monthlyBudget: Number(env('YOGI_PRO_V22_MONTHLY_BUDGET_KRW')?.trim() || V22_PRICING.PRO.monthlyBudgetKrw),
      productId: env('GROBLE_PRO_MONTHLY_PRODUCT_ID'),
      url: env('GROBLE_PRO_MONTHLY_CHECKOUT_URL'),
      discountUrl: grobleExitUrl,
    });
    const v22ProAnnual = addSale({
      provider: 'groble',
      currency: 'KRW',
      tier: 'pro',
      months: 12,
      amount: Number(env('GROBLE_PRO_ANNUAL_PRICE_KRW')?.trim() || V22_PRICING.PRO.annualPriceKrw),
      monthlyBudget: Number(env('YOGI_PRO_V22_MONTHLY_BUDGET_KRW')?.trim() || V22_PRICING.PRO.monthlyBudgetKrw),
      productId: env('GROBLE_PRO_ANNUAL_PRODUCT_ID'),
      url: env('GROBLE_PRO_ANNUAL_CHECKOUT_URL'),
      discountUrl: env('GROBLE_PRO_ANNUAL_DISCOUNT_URL')?.trim() || '',
      origPriceMinor: V22_PRICING.PRO.annualOrigKrw,
      savingsLabel: '2개월 무료 · 17% 할인',
    });
    addSale({
      provider: 'groble',
      currency: 'KRW',
      tier: 'max',
      months: 1,
      amount: Number(env('GROBLE_MAX_MONTHLY_PRICE_KRW')?.trim() || V22_PRICING.MAX.monthlyPriceKrw),
      monthlyBudget: Number(env('YOGI_MAX_MONTHLY_BUDGET_KRW')?.trim() || V22_PRICING.MAX.monthlyBudgetKrw),
      productId: env('GROBLE_MAX_MONTHLY_PRODUCT_ID'),
      url: env('GROBLE_MAX_MONTHLY_CHECKOUT_URL'),
    });
    addSale({
      provider: 'groble',
      currency: 'KRW',
      tier: 'max',
      months: 12,
      amount: Number(env('GROBLE_MAX_ANNUAL_PRICE_KRW')?.trim() || V22_PRICING.MAX.annualPriceKrw),
      monthlyBudget: Number(env('YOGI_MAX_MONTHLY_BUDGET_KRW')?.trim() || V22_PRICING.MAX.monthlyBudgetKrw),
      productId: env('GROBLE_MAX_ANNUAL_PRODUCT_ID'),
      url: env('GROBLE_MAX_ANNUAL_CHECKOUT_URL'),
      origPriceMinor: V22_PRICING.MAX.annualOrigKrw,
      savingsLabel: '2개월 무료 · 17% 할인',
    });

    // Legacy preserved Monthly (4,900 KRW) & Annual (53,900 KRW) fallback when v2.2 Pro products aren't configured yet
    const budgetRaw = env('YOGI_PRO_MONTHLY_BUDGET_KRW')?.trim();
    const budgetKrw = budgetRaw ? Number(budgetRaw) : PRESERVED_PRICING.PRO_MONTHLY_BUDGET_KRW;
    if (!v22ProMonthly && budgetKrw === PRESERVED_PRICING.PRO_MONTHLY_BUDGET_KRW) {
      const monthlyPrice = Number(env('GROBLE_PRICE_KRW')?.trim() || '');
      if (monthlyPrice === PRESERVED_PRICING.PRO_MONTHLY_PRICE_KRW && env('GROBLE_CHECKOUT_URL') && env('GROBLE_PRODUCT_ID')) {
        addSale({
          provider: 'groble',
          currency: 'KRW',
          tier: 'pro',
          months: 1,
          amount: monthlyPrice,
          monthlyBudget: budgetKrw,
          productId: env('GROBLE_PRODUCT_ID'),
          url: env('GROBLE_CHECKOUT_URL'),
        });
      }
    }
    if (!v22ProAnnual && budgetKrw === PRESERVED_PRICING.PRO_MONTHLY_BUDGET_KRW) {
      const annualPrice = Number(env('GROBLE_ANNUAL_PRICE_KRW')?.trim() || '');
      if (annualPrice === PRESERVED_PRICING.PRO_ANNUAL_PRICE_KRW && env('GROBLE_ANNUAL_CHECKOUT_URL') && env('GROBLE_ANNUAL_PRODUCT_ID')) {
        addSale({
          provider: 'groble',
          currency: 'KRW',
          tier: 'pro',
          months: 12,
          amount: annualPrice,
          monthlyBudget: budgetKrw,
          productId: env('GROBLE_ANNUAL_PRODUCT_ID'),
          url: env('GROBLE_ANNUAL_CHECKOUT_URL'),
        });
      }
    }
  }

  // 2. Global Polar.sh USD offers (Pro $7.99/$79.90 -> 8,900 monthly credits, Max $15.99/$159.90 -> 18,900 monthly credits, 2 months free annual)
  if (polarReady) {
    const polarExitDiscountId = env('POLAR_EXIT_DISCOUNT_ID')?.trim() || null;
    addSale({
      provider: 'polar',
      currency: 'USD',
      tier: 'pro',
      months: 1,
      priceMinor: V22_PRICING.PRO.monthlyPriceUsdCents,
      monthlyBudget: V22_PRICING.PRO.monthlyBudgetKrw,
      productId: env('POLAR_PRO_MONTHLY_PRODUCT_ID'),
      discountId: polarExitDiscountId,
    });
    addSale({
      provider: 'polar',
      currency: 'USD',
      tier: 'pro',
      months: 12,
      priceMinor: V22_PRICING.PRO.annualPriceUsdCents,
      monthlyBudget: V22_PRICING.PRO.monthlyBudgetKrw,
      productId: env('POLAR_PRO_ANNUAL_PRODUCT_ID'),
      discountId: polarExitDiscountId,
      origPriceMinor: V22_PRICING.PRO.annualOrigUsdCents,
      savingsLabel: '2 months free · 17% off',
    });
    addSale({
      provider: 'polar',
      currency: 'USD',
      tier: 'max',
      months: 1,
      priceMinor: V22_PRICING.MAX.monthlyPriceUsdCents,
      monthlyBudget: V22_PRICING.MAX.monthlyBudgetKrw,
      productId: env('POLAR_MAX_MONTHLY_PRODUCT_ID'),
      discountId: polarExitDiscountId,
    });
    addSale({
      provider: 'polar',
      currency: 'USD',
      tier: 'max',
      months: 12,
      priceMinor: V22_PRICING.MAX.annualPriceUsdCents,
      monthlyBudget: V22_PRICING.MAX.monthlyBudgetKrw,
      productId: env('POLAR_MAX_ANNUAL_PRODUCT_ID'),
      discountId: polarExitDiscountId,
      origPriceMinor: V22_PRICING.MAX.annualOrigUsdCents,
      savingsLabel: '2 months free · 17% off',
    });
  }

  // 3. Optional extensible JSON offers (YOGI_AGENT_OFFERS)
  const rawCatalog = env('YOGI_AGENT_OFFERS')?.trim();
  if (rawCatalog) {
    try {
      const parsed = JSON.parse(rawCatalog);
      if (Array.isArray(parsed?.sales)) {
        for (const item of parsed.sales) addSale(item);
      }
      if (Array.isArray(parsed?.trials)) {
        for (const t of parsed.trials) {
          if (!PAID_TIERS.has(t?.tier) || !positiveInt(t?.days) || !positiveInt(t?.tasks)) continue;
          if (trials.some((x) => x.tier === t.tier)) continue;
          trials.push({ tier: t.tier, days: t.days, tasks: t.tasks });
        }
      }
    } catch {
      // Malformed catalog JSON leaves only validated offers
    }
  }

  // 4. Default Superwall Stage 1: 7-day Pro free trial (30 tasks) unless explicitly disabled
  if (env('YOGI_TRIAL_ENABLED')?.trim() !== 'false' && !trials.some((t) => t.tier === 'pro')) {
    trials.push({ ...V22_PRICING.TRIAL });
  }

  return { sales, trials };
}

export async function createPolarCheckoutSession({ env, send = fetch, sale, orderRef, user, applyExitOffer = false, signal }) {
  const token = env('POLAR_ACCESS_TOKEN')?.trim();
  if (!token) throw problem(503, 'store_unavailable', '글로벌 USD 결제를 준비 중이에요.');

  const baseRaw = (env('POLAR_API_BASE') || 'https://api.polar.sh/v1').trim().replace(/\/+$/, '');
  const u = new URL(baseRaw);
  if (u.protocol !== 'https:' || !/^(?:sandbox-)?api\.polar\.sh$/.test(u.hostname)) {
    throw problem(503, 'setup', 'Polar 결제 API 주소를 확인해 주세요.');
  }

  const isTopup = sale.orderKind === 'topup';
  const payload = {
    products: [sale.productId],
    allow_discount_codes: !isTopup,
    success_url: isTopup
      ? 'https://yogi-yogi.vercel.app/?checkout=success&kind=topup&checkout_id={CHECKOUT_ID}'
      : 'https://yogi-yogi.vercel.app/?checkout=success&checkout_id={CHECKOUT_ID}',
    metadata: isTopup
      ? {
          yogi_order_ref: orderRef,
          yogi_user_id: user.userId,
          yogi_order_kind: 'topup',
          yogi_pack_id: sale.packId,
          yogi_credit_grant_micro: sale.creditGrantMicro,
        }
      : {
          yogi_order_ref: orderRef,
          yogi_user_id: user.userId,
          yogi_tier: sale.tier,
          yogi_months: sale.months,
        },
  };
  if (user.email) payload.customer_email = user.email;
  if (user.userId) payload.external_customer_id = user.userId;
  if (applyExitOffer && sale.discountId) {
    payload.discount_id = sale.discountId;
  }

  const res = await send(`${baseRaw}/checkouts/`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${token}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify(payload),
    redirect: 'error',
    cache: 'no-store',
    signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(15_000)]) : AbortSignal.timeout(15_000),
  });

  if (!res.ok) {
    throw problem(503, 'store_unavailable', '글로벌 USD 결제 페이지를 열지 못했어요. 잠시 후 다시 시도해 주세요.');
  }
  const data = await res.json().catch(() => null);
  if (typeof data?.url !== 'string' || !/^https:\/\//i.test(data.url)) {
    throw problem(502, 'store_unavailable', '결제 URL을 확인하지 못했어요.');
  }
  return data.url;
}

export const GROBLE_PORTAL_FALLBACK_URL = 'https://www.groble.im/manage/purchase';
export const POLAR_PORTAL_FALLBACK_URL = 'https://polar.sh/purchases/subscriptions';

export function resolveGroblePortalUrl(env) {
  const custom = typeof env === 'function' ? env('GROBLE_MANAGE_SUBSCRIPTION_URL')?.trim() : '';
  if (custom && /^https:\/\//i.test(custom)) {
    return custom;
  }
  return GROBLE_PORTAL_FALLBACK_URL;
}

export async function createPolarCustomerPortalSession({ env, send = fetch, user, subscriptionId, signal }) {
  const fallback = { url: POLAR_PORTAL_FALLBACK_URL, provider: 'polar', fallback: true };
  const token = typeof env === 'function' ? env('POLAR_ACCESS_TOKEN')?.trim() : '';
  if (!token) return fallback;

  const baseRaw = ((typeof env === 'function' ? env('POLAR_API_BASE') : '') || 'https://api.polar.sh/v1')
    .trim()
    .replace(/\/+$/, '');
  let u;
  try {
    u = new URL(baseRaw);
  } catch {
    throw problem(503, 'setup', 'Polar 결제 API 주소를 확인해 주세요.');
  }
  if (u.protocol !== 'https:' || !/^(?:sandbox-)?api\.polar\.sh$/.test(u.hostname)) {
    throw problem(503, 'setup', 'Polar 결제 API 주소를 확인해 주세요.');
  }

  const makeSignal = () => (signal
    ? AbortSignal.any([signal, AbortSignal.timeout(15_000)])
    : AbortSignal.timeout(15_000));
  const authHeaders = {
    authorization: `Bearer ${token}`,
    accept: 'application/json',
  };

  const subId = typeof subscriptionId === 'string' ? subscriptionId.trim() : '';
  const externalUserId = typeof user?.userId === 'string' ? user.userId.trim() : '';
  const email = typeof user?.email === 'string' ? user.email.trim() : '';

  let customerId = '';

  try {
    if (subId) {
      const subRes = await send(`${baseRaw}/subscriptions/${encodeURIComponent(subId)}`, {
        method: 'GET',
        headers: authHeaders,
        redirect: 'error',
        cache: 'no-store',
        signal: makeSignal(),
      });
      if (subRes.ok) {
        const subData = await subRes.json().catch(() => null);
        customerId = (typeof subData?.customer_id === 'string' && subData.customer_id.trim())
          || (typeof subData?.customer?.id === 'string' && subData.customer.id.trim())
          || '';
      }
    }
    if (!customerId && externalUserId) {
      const custRes = await send(`${baseRaw}/customers/external/${encodeURIComponent(externalUserId)}`, {
        method: 'GET',
        headers: authHeaders,
        redirect: 'error',
        cache: 'no-store',
        signal: makeSignal(),
      });
      if (custRes.ok) {
        const custData = await custRes.json().catch(() => null);
        customerId = (typeof custData?.id === 'string' && custData.id.trim()) || '';
      }
    }

    if (!customerId && email) {
      const listRes = await send(`${baseRaw}/customers/?email=${encodeURIComponent(email)}`, {
        method: 'GET',
        headers: authHeaders,
        redirect: 'error',
        cache: 'no-store',
        signal: makeSignal(),
      });
      if (listRes.ok) {
        const listData = await listRes.json().catch(() => null);
        const first = Array.isArray(listData?.items)
          ? listData.items[0]
          : (Array.isArray(listData) ? listData[0] : null);
        customerId = (typeof first?.id === 'string' && first.id.trim()) || '';
      }
    }

    if (!customerId) {
      return fallback;
    }

    const sessionRes = await send(`${baseRaw}/customer-sessions`, {
      method: 'POST',
      headers: {
        ...authHeaders,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ customer_id: customerId }),
      redirect: 'error',
      cache: 'no-store',
      signal: makeSignal(),
    });
    if (!sessionRes.ok) {
      return fallback;
    }
    const sessionData = await sessionRes.json().catch(() => null);
    const portalUrl = typeof sessionData?.customer_portal_url === 'string'
      ? sessionData.customer_portal_url.trim()
      : '';
    if (!portalUrl || !/^https:\/\//i.test(portalUrl)) {
      return fallback;
    }
    return { url: portalUrl, provider: 'polar' };
  } catch (err) {
    if (signal?.aborted) throw err;
    return fallback;
  }
}

export function publicOffer(sale) {
  return {
    provider: sale.provider,
    currency: sale.currency,
    tier: sale.tier,
    months: sale.months,
    amount: sale.amount,
    priceMinor: sale.priceMinor,
    monthlyBudget: sale.monthlyBudget,
    hasExitOffer: Boolean(sale.discountUrl || sale.discountId),
    ...(sale.origPriceMinor ? { origPriceMinor: sale.origPriceMinor } : {}),
    ...(sale.savingsLabel ? { savingsLabel: sale.savingsLabel } : {}),
  };
}
