// Exact preserved KRW pricing, micro-won token ledger, and Groble offer catalog.
// Pricing parity (Spec §6.1):
//   - Free: 0 KRW / 10 tasks/month (KST), max 33 model calls/task, max 20 rollbacks/24h
//   - Pro Monthly: 4,900 KRW (VAT incl.) / 4,500 KRW monthly AI budget (4,500,000,000 micro-won)
//   - Pro Annual: 53,900 KRW (VAT incl.) / fresh 4,500 KRW monthly AI budget each month
//   - Token schedule (1 USD = 1,400 KRW, gpt-6.2-sol):
//       Input 2,800 KRW/1M, Cached 140 KRW/1M, Output 14,000 KRW/1M
//       Short context cap 272,000 tokens, Max output 4,096 tokens, Min output reserve 512 tokens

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

const SCALE = 1_000_000n;
const PAID_TIERS = new Set(['pro', 'max']);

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
  return {
    apiKey,
    model: planModel,
    baseUrl: 'https://api.openai.com/v1',
    vision,
  };
}

export function pricingSchedule(env, modelName) {
  const pricedModel = env('YOGI_PRO_PRICED_MODEL')?.trim() || PRESERVED_PRICING.DEFAULT_MODEL;
  if (!modelName || modelName !== pricedModel) {
    // Allow custom OpenAI models when explicit KRW rates are configured
    if (!env('YOGI_PRO_INPUT_KRW_PER_MILLION')?.trim() || !env('YOGI_PRO_OUTPUT_KRW_PER_MILLION')?.trim()) {
      return null;
    }
  }
  const rawContext = (env('YOGI_PRO_CONTEXT_TOKENS') || '922000').trim();
  if (!/^[1-9]\d{0,7}$/.test(rawContext)) return null;

  const input = parseRateMicro(env('YOGI_PRO_INPUT_KRW_PER_MILLION') || String(PRESERVED_PRICING.INPUT_KRW_PER_MILLION));
  const output = parseRateMicro(env('YOGI_PRO_OUTPUT_KRW_PER_MILLION') || String(PRESERVED_PRICING.OUTPUT_KRW_PER_MILLION));
  const rawCached = env('YOGI_PRO_CACHED_INPUT_KRW_PER_MILLION') ?? String(PRESERVED_PRICING.CACHED_INPUT_KRW_PER_MILLION);
  const cached = rawCached.trim() ? parseRateMicro(rawCached, true) : input;

  if (input === null || output === null || cached === null || cached > input) return null;
  const context = Math.min(Number(rawContext), PRESERVED_PRICING.SHORT_CONTEXT_LIMIT);
  const upperMicro = ceilMicroWon(BigInt(context) * input + BigInt(PRESERVED_PRICING.MAX_OUTPUT_TOKENS) * output);
  if (upperMicro === null) return null;
  return { input, output, cached, context, upperMicro };
}

export function reserveCostMicro(env, modelName, inputTokens, outputTokens = PRESERVED_PRICING.MAX_OUTPUT_TOKENS) {
  const schedule = pricingSchedule(env, modelName);
  if (!schedule) throw problem(503, 'setup', 'AI 모델의 원화 단가 설정을 확인해 주세요.');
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
  try {
    const u = new URL(raw);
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
  const webhookReady = Boolean(env('GROBLE_WEBHOOK_SECRET')?.trim());
  const pricingOk = Boolean(proModel && pricingSchedule(env, proModel.model));
  const sales = [];
  const trials = [];

  if (!webhookReady || !pricingOk) {
    return { sales, trials };
  }

  const budgetRaw = env('YOGI_PRO_MONTHLY_BUDGET_KRW')?.trim();
  const budgetKrw = budgetRaw ? Number(budgetRaw) : PRESERVED_PRICING.PRO_MONTHLY_BUDGET_KRW;
  const minStepMicro = reserveCostMicro(env, proModel.model, 1, PRESERVED_PRICING.MIN_OUTPUT_TOKENS);

  const addSale = (raw) => {
    if (!PAID_TIERS.has(raw?.tier) || ![1, 12].includes(raw?.months)) return false;
    if (!positiveInt(raw.amount) || !positiveInt(raw.monthlyBudget) || raw.monthlyBudget > raw.amount) return false;
    if (raw.monthlyBudget * 1_000_000 < minStepMicro) return false;
    const productId = typeof raw.productId === 'string' ? raw.productId.trim() : '';
    if (!productId || productId.length > 200) return false;
    const url = validGrobleUrl(raw.url);
    if (!url) return false;
    const normPath = url.pathname.replace(/\/+$/, '');
    if (sales.some((s) => (s.tier === raw.tier && s.months === raw.months) || s.productId === productId ||
        (s.url.origin === url.origin && s.url.pathname.replace(/\/+$/, '') === normPath))) {
      return false;
    }
    sales.push({
      tier: raw.tier,
      months: raw.months,
      amount: raw.amount,
      monthlyBudget: raw.monthlyBudget,
      productId,
      url,
    });
    return true;
  };

  // Standard preserved Monthly (4,900 KRW) & Annual (53,900 KRW) Groble env config
  if (budgetKrw === PRESERVED_PRICING.PRO_MONTHLY_BUDGET_KRW) {
    const monthlyPrice = Number(env('GROBLE_PRICE_KRW')?.trim() || '');
    if (monthlyPrice === PRESERVED_PRICING.PRO_MONTHLY_PRICE_KRW && env('GROBLE_CHECKOUT_URL') && env('GROBLE_PRODUCT_ID')) {
      addSale({
        tier: 'pro',
        months: 1,
        amount: monthlyPrice,
        monthlyBudget: budgetKrw,
        productId: env('GROBLE_PRODUCT_ID'),
        url: env('GROBLE_CHECKOUT_URL'),
      });
    }
    const annualPrice = Number(env('GROBLE_ANNUAL_PRICE_KRW')?.trim() || '');
    if (annualPrice === PRESERVED_PRICING.PRO_ANNUAL_PRICE_KRW && env('GROBLE_ANNUAL_CHECKOUT_URL') && env('GROBLE_ANNUAL_PRODUCT_ID')) {
      addSale({
        tier: 'pro',
        months: 12,
        amount: annualPrice,
        monthlyBudget: budgetKrw,
        productId: env('GROBLE_ANNUAL_PRODUCT_ID'),
        url: env('GROBLE_ANNUAL_CHECKOUT_URL'),
      });
    }
  }

  // Optional extensible JSON offers (YOGI_AGENT_OFFERS)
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

  return { sales, trials };
}

export function publicOffer(sale) {
  return {
    tier: sale.tier,
    months: sale.months,
    amount: sale.amount,
    monthlyBudget: sale.monthlyBudget,
    currency: 'KRW',
  };
}
