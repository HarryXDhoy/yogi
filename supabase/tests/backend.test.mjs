import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  GROBLE_PORTAL_FALLBACK_URL,
  POLAR_PORTAL_FALLBACK_URL,
  PRESERVED_PRICING,
  V22_PRICING,
  V24_MEDIA_PRICING,
  V26_TOPUP_PACKS,
  actualCostMicro,
  buildCreditLimitProblem,
  buildOfferCatalog,
  getTopupPacksCatalog,
  pricingSchedule,
  reserveCostMicro,
  resolveCodeInterpreterSessionMicro,
  resolveGroblePortalUrl,
  resolveImageGenCostMicro,
  resolveOpenAIConfig,
  resolveTopupOffer,
} from '../functions/yogi-api/billing.mjs';
import { createHandler } from '../functions/yogi-api/handler.mjs';
import {
  MAX_CONTAINER_FILE_BYTES,
  buildPromptCacheKey,
  buildResponsesInput,
  buildWebSearchInput,
  estimateInputTokensLocal,
  estimateWebSearchInputTokens,
  resolveReasoningEffort,
  resolveStepModel,
  resolveVisionDetail,
  runCodeInterpreter,
  runImageGeneration,
  runWebSearch,
  sanitizeObservation,
  sanitizePageQuote,
} from '../functions/yogi-api/openai.mjs';
import {
  DEFAULT_VOICE_KEY,
  VOICE_MAP,
  VOICE_PRESETS,
  runVoicePreview,
} from '../functions/yogi-api/realtime.mjs';
import {
  AGENT_TOOLS,
  PREFERRED_TOOLS,
  TOOLSET_BUCKETS,
  buildAgentInstructions,
  buildDynamicTurnContext,
  buildStaticAgentInstructions,
  getToolsForBucket,
  normalizePreferredTool,
  resolveToolsetBucket,
} from '../functions/yogi-api/tools.mjs';
import { createWebhook } from '../functions/groble-webhook/webhook.mjs';
import { createPolarWebhook } from '../functions/polar-webhook/webhook.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const EXT_ORIGIN = 'chrome-extension://pkdhonmhnimkehmfdklgkgjieaeiiolc';
const USER_ID = '11111111-1111-4111-8111-111111111111';
const TASK_ID = '22222222-2222-4222-8222-222222222222';
const OBS_ID = '33333333-3333-4333-8333-333333333333';
const SESSION_ID = '44444444-4444-4444-8444-444444444444';
const ORDER_REF = '55555555-5555-4555-8555-555555555555';

function makeEnv(overrides = {}) {
  const map = {
    SUPABASE_URL: 'https://zozcmydtvlqinyvevigs.supabase.co',
    SUPABASE_ANON_KEY: 'sb_publishable_test_key_123456',
    SUPABASE_SERVICE_ROLE_KEY: 'sb_secret_test_key_123456',
    YOGI_MODEL_API_KEY: 'sk-test-openai-only-key',
    YOGI_MODEL_BASE_URL: 'https://api.openai.com/v1',
    YOGI_DEFAULT_MODEL: 'gpt-6.2-sol',
    YOGI_PRO_MODEL: 'gpt-6.2-sol',
    YOGI_PRO_PRICED_MODEL: 'gpt-6.2-sol',
    YOGI_REALTIME_MODEL: 'gpt-realtime-2.1-mini',
    YOGI_PRO_MONTHLY_BUDGET_KRW: '4500',
    GROBLE_CHECKOUT_URL: 'https://www.groble.im/products/f4T5ge',
    GROBLE_PRODUCT_ID: 'f4T5ge',
    GROBLE_PRICE_KRW: '4900',
    GROBLE_ANNUAL_CHECKOUT_URL: 'https://www.groble.im/products/px5G39',
    GROBLE_ANNUAL_PRODUCT_ID: 'px5G39',
    GROBLE_ANNUAL_PRICE_KRW: '53900',
    GROBLE_WEBHOOK_SECRET: 'whsec_test_groble_secret',
    ...overrides,
  };
  return (key) => map[key];
}

test('preserves exact KRW prices, quotas, and OpenAI token pricing constants', () => {
  assert.equal(PRESERVED_PRICING.FREE_MONTHLY_TASKS, 10);
  assert.equal(PRESERVED_PRICING.FREE_MAX_MODEL_CALLS, 33);
  assert.equal(PRESERVED_PRICING.PRO_MONTHLY_PRICE_KRW, 4900);
  assert.equal(PRESERVED_PRICING.PRO_ANNUAL_PRICE_KRW, 53900);
  assert.equal(PRESERVED_PRICING.PRO_MONTHLY_BUDGET_KRW, 4500);
  assert.equal(PRESERVED_PRICING.PRO_MONTHLY_BUDGET_MICRO_KRW, 4_500_000_000);
  assert.equal(PRESERVED_PRICING.PRO_MAX_STEPS, 256);
  assert.equal(PRESERVED_PRICING.PRO_MAX_MODEL_CALLS, 515);
  assert.equal(PRESERVED_PRICING.MAX_ROLLBACKS_24H, 20);
  assert.equal(PRESERVED_PRICING.SHORT_CONTEXT_LIMIT, 272_000);
  assert.equal(PRESERVED_PRICING.MAX_OUTPUT_TOKENS, 4096);
  assert.equal(PRESERVED_PRICING.MIN_OUTPUT_TOKENS, 512);
  assert.deepEqual(PRESERVED_PRICING.VOICE_USER_CAPS, { perMinute: 4, perDay: 20, perMonth: 100 });
  assert.deepEqual(PRESERVED_PRICING.VOICE_GLOBAL_CAPS, { perMinute: 20, perDay: 120, perMonth: 2000 });

  const env = makeEnv();
  const schedule = pricingSchedule(env, 'gpt-6.2-sol');
  assert.ok(schedule);
  assert.equal(schedule.context, 272_000);

  // 1,000 uncached input tokens * 2,800 micro-won + 1,000 cached * 140 + 500 output * 14,000
  // = 2,800,000 + 140,000 + 7,000,000 = 9,940,000 micro-won (9.94 KRW)
  const actual = actualCostMicro(env, 'gpt-6.2-sol', {
    input_tokens: 2000,
    input_tokens_details: { cached_tokens: 1000 },
    output_tokens: 500,
  });
  assert.equal(actual, 9_940_000);

  const minReserve = reserveCostMicro(env, 'gpt-6.2-sol', 1, 512);
  assert.equal(minReserve, 2800 + 512 * 14000);
});

test('enforces strict 100% OpenAI API endpoint boundary', () => {
  const anthropicEnv = makeEnv({ YOGI_MODEL_BASE_URL: 'https://api.anthropic.com/v1' });
  assert.equal(resolveOpenAIConfig(anthropicEnv, 'pro'), null);

  const geminiEnv = makeEnv({ YOGI_MODEL_BASE_URL: 'https://generativelanguage.googleapis.com/v1' });
  assert.equal(resolveOpenAIConfig(geminiEnv, 'free'), null);

  const openaiEnv = makeEnv();
  const cfg = resolveOpenAIConfig(openaiEnv, 'pro');
  assert.equal(cfg.baseUrl, 'https://api.openai.com/v1');
  assert.equal(cfg.model, 'gpt-6.2-sol');
});

test('builds preserved Monthly (4,900 KRW) & Annual (53,900 KRW) Groble offer catalog', () => {
  const catalog = buildOfferCatalog(makeEnv());
  assert.equal(catalog.sales.length, 2);
  const monthly = catalog.sales.find((s) => s.months === 1);
  const annual = catalog.sales.find((s) => s.months === 12);
  assert.equal(monthly.amount, 4900);
  assert.equal(monthly.monthlyBudget, 4500);
  assert.equal(annual.amount, 53900);
  assert.equal(annual.monthlyBudget, 4500);
});

test('yogi-api agent_step runs OpenAI Responses API with fast-path token-bound bypass, settles actual cost, and returns tool action', async () => {
  const rpcCalls = [];
  let inputTokenCalls = 0;
  const fakeFetch = async (url, init) => {
    const href = String(url);
    if (href.endsWith('/auth/v1/user')) {
      return Response.json({
        id: USER_ID,
        email: 'user@example.com',
        user_metadata: { full_name: 'Kim Yogi' },
        identities: [{ provider: 'google' }],
      });
    }
    if (href.includes('/rest/v1/rpc/')) {
      const fn = href.split('/rest/v1/rpc/')[1];
      const args = JSON.parse(init.body);
      rpcCalls.push({ fn, args });
      if (fn === 'yogi_reserve_step') {
        return Response.json({
          allowed: true,
          plan: 'pro',
          unit: 'krw',
          windowKey: 'paid/m_1',
          reservedMicroKrw: 4_500_000_000,
          maxSteps: 256,
          maxModelCalls: 515,
        });
      }
      if (fn === 'yogi_bound_step') return Response.json({ allowed: true, reservedMicroKrw: args.p_bound_micro_krw });
      if (fn === 'yogi_settle_step') return Response.json(true);
      if (fn === 'yogi_rollback_step') return Response.json(true);
    }
    if (href === 'https://api.openai.com/v1/responses/input_tokens') {
      inputTokenCalls += 1;
      return Response.json({ object: 'response.input_tokens', input_tokens: 1500 });
    }
    if (href === 'https://api.openai.com/v1/responses') {
      return Response.json({
        id: 'resp_test_1',
        status: 'completed',
        model: 'gpt-6.2-sol',
        usage: {
          input_tokens: 1500,
          input_tokens_details: { cached_tokens: 500 },
          output_tokens: 120,
        },
        output: [
          {
            type: 'function_call',
            call_id: 'call_1',
            name: 'click',
            arguments: JSON.stringify({ ref: 'e4', reason: '검색 버튼을 누르는 중' }),
          },
        ],
      });
    }
    throw new Error('Unexpected fetch: ' + href);
  };

  const handler = createHandler(makeEnv(), fakeFetch);
  const res = await handler(new Request('https://zozcmydtvlqinyvevigs.supabase.co/functions/v1/yogi-api', {
    method: 'POST',
    headers: {
      origin: EXT_ORIGIN,
      authorization: 'Bearer valid.jwt.token',
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      action: 'agent_step',
      taskId: TASK_ID,
      observationId: OBS_ID,
      observation: {
        goal: '고래 검색해줘',
        locale: 'ko',
        mode: 'auto',
        url: 'https://encyclopedia.example',
        title: '모두의 백과',
        elements: [{ ref: 'e4', role: 'button', label: '검색' }],
      },
    }),
  }));

  assert.equal(res.status, 200);
  const data = await res.json();
  assert.equal(data.action.tool, 'click');
  assert.equal(data.action.args.ref, 'e4');
  assert.equal(inputTokenCalls, 0, 'Abundant 4.5B micro-KRW budget MUST bypass /responses/input_tokens');
  assert.deepEqual(rpcCalls.map((c) => c.fn), ['yogi_reserve_step', 'yogi_bound_step', 'yogi_settle_step']);
  // 1000*2800 + 500*140 + 120*14000 = 2,800,000 + 70,000 + 1,680,000 = 4,550,000
  assert.equal(rpcCalls[2].args.p_actual_micro_krw, 4_550_000);
});

test('yogi-api agent_step falls back to /responses/input_tokens on tight budget and bounds maxOutputTokens for zero overage', async () => {
  const tightBudgetMicroKrw = 60_000_000;
  const rpcCalls = [];
  let inputTokenCalls = 0;
  let capturedResponsesBody = null;

  const fakeFetch = async (url, init) => {
    const href = String(url);
    if (href.endsWith('/auth/v1/user')) {
      return Response.json({ id: USER_ID, email: 'tight@example.com', identities: [{ provider: 'google' }] });
    }
    if (href.includes('/rest/v1/rpc/')) {
      const fn = href.split('/rest/v1/rpc/')[1];
      const args = JSON.parse(init.body);
      rpcCalls.push({ fn, args });
      if (fn === 'yogi_reserve_step') {
        return Response.json({
          allowed: true,
          plan: 'pro',
          unit: 'krw',
          windowKey: 'paid/m_1',
          reservedMicroKrw: tightBudgetMicroKrw,
          maxSteps: 256,
          maxModelCalls: 515,
        });
      }
      if (fn === 'yogi_bound_step') return Response.json({ allowed: true, reservedMicroKrw: args.p_bound_micro_krw });
      if (fn === 'yogi_settle_step') return Response.json(true);
    }
    if (href === 'https://api.openai.com/v1/responses/input_tokens') {
      inputTokenCalls += 1;
      return Response.json({ object: 'response.input_tokens', input_tokens: 2000 });
    }
    if (href === 'https://api.openai.com/v1/responses') {
      capturedResponsesBody = JSON.parse(init.body);
      return Response.json({
        id: 'resp_tight_1',
        status: 'completed',
        model: 'gpt-6.2-sol',
        usage: { input_tokens: 2000, input_tokens_details: { cached_tokens: 0 }, output_tokens: 150 },
        output: [
          {
            type: 'function_call',
            call_id: 'call_tight_1',
            name: 'click',
            arguments: JSON.stringify({ ref: 'e1', reason: '버튼 클릭' }),
          },
        ],
      });
    }
    throw new Error('Unexpected fetch: ' + href);
  };

  const handler = createHandler(makeEnv(), fakeFetch);
  const res = await handler(new Request('https://zozcmydtvlqinyvevigs.supabase.co/functions/v1/yogi-api', {
    method: 'POST',
    headers: { origin: EXT_ORIGIN, authorization: 'Bearer valid.jwt', 'content-type': 'application/json' },
    body: JSON.stringify({
      action: 'agent_step',
      taskId: TASK_ID,
      observationId: OBS_ID,
      observation: {
        goal: '고래 검색해줘',
        locale: 'ko',
        mode: 'auto',
        url: 'https://encyclopedia.example',
        title: '모두의 백과',
        elements: [
          { ref: 'e1', role: 'button', label: '검색' },
          { ref: 'e2', role: 'textbox', label: '검색어' },
          { ref: 'e3', role: 'link', label: '홈' },
          { ref: 'e4', role: 'link', label: '소개' },
        ],
      },
    }),
  }));

  assert.equal(res.status, 200);
  assert.equal(inputTokenCalls, 1, 'Tight 60M micro-KRW budget MUST invoke /responses/input_tokens once');
  const maxOut = capturedResponsesBody.max_output_tokens;
  assert.ok(maxOut >= PRESERVED_PRICING.MIN_OUTPUT_TOKENS && maxOut < PRESERVED_PRICING.MAX_OUTPUT_TOKENS);
  const env = makeEnv();
  assert.ok(reserveCostMicro(env, 'gpt-6.2-sol', 2000, maxOut) <= tightBudgetMicroKrw);
  assert.ok(reserveCostMicro(env, 'gpt-6.2-sol', 2000, maxOut + 1) > tightBudgetMicroKrw);
  const boundCall = rpcCalls.find((c) => c.fn === 'yogi_bound_step');
  assert.ok(boundCall && boundCall.args.p_bound_micro_krw <= tightBudgetMicroKrw);
});

test('yogi-api adaptive v2.3 reasoning/vision, 5-step batch_actions, and inline planStepUpdate extraction', async () => {
  const capturedBodies = [];
  const fakeFetch = async (url, init) => {
    const href = String(url);
    if (href.endsWith('/auth/v1/user')) {
      return Response.json({ id: USER_ID, email: 'fast@example.com', identities: [{ provider: 'google' }] });
    }
    if (href.includes('/rest/v1/rpc/')) {
      const fn = href.split('/rest/v1/rpc/')[1];
      if (fn === 'yogi_reserve_step') {
        return Response.json({
          allowed: true,
          plan: 'pro',
          unit: 'krw',
          windowKey: 'paid/m_1',
          reservedMicroKrw: 4_500_000_000,
          maxSteps: 256,
          maxModelCalls: 515,
        });
      }
      if (fn === 'yogi_bound_step') return Response.json({ allowed: true, reservedMicroKrw: JSON.parse(init.body).p_bound_micro_krw });
      return Response.json(true);
    }
    if (href === 'https://api.openai.com/v1/responses') {
      capturedBodies.push(JSON.parse(init.body));
      return Response.json({
        id: 'resp_fast_1',
        status: 'completed',
        model: 'gpt-6.2-sol',
        usage: { input_tokens: 1200, input_tokens_details: { cached_tokens: 0 }, output_tokens: 80 },
        output: [
          {
            type: 'function_call',
            call_id: 'call_fast_1',
            name: 'click',
            arguments: JSON.stringify({
              ref: 'e1',
              reason: '바로 검색 클릭',
              planStepUpdate: {
                steps: [
                  { title: '검색 실행', status: 'active' },
                  { title: '결과 정리', status: 'pending' },
                ],
              },
            }),
          },
        ],
      });
    }
    throw new Error('Unexpected fetch: ' + href);
  };

  const batchTool = AGENT_TOOLS.find((t) => t.name === 'batch_actions');
  assert.equal(batchTool.parameters.properties.steps.maxItems, 6);
  const clickTool = AGENT_TOOLS.find((t) => t.name === 'click');
  assert.ok(clickTool.parameters.properties.planStepUpdate, 'Action tools must accept optional planStepUpdate');

  const handler = createHandler(makeEnv(), fakeFetch);
  const fourElements = [
    { ref: 'e1', role: 'button', label: '검색' },
    { ref: 'e2', role: 'textbox', label: '검색어' },
    { ref: 'e3', role: 'link', label: '홈' },
    { ref: 'e4', role: 'link', label: '문의' },
  ];

  // Step 1 with >= 4 elements & !hasCanvas -> reasoning.effort = 'medium', v2.10 default input_image.detail = 'low'
  const step1Res = await handler(new Request('https://zozcmydtvlqinyvevigs.supabase.co/functions/v1/yogi-api', {
    method: 'POST',
    headers: { origin: EXT_ORIGIN, authorization: 'Bearer valid.jwt', 'content-type': 'application/json' },
    body: JSON.stringify({
      action: 'agent_step',
      taskId: TASK_ID,
      observationId: OBS_ID,
      screenshot: 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAA==',
      observation: {
        goal: '고래 검색해줘',
        locale: 'ko',
        mode: 'auto',
        stepNumber: 1,
        hasCanvas: false,
        viewportElementCount: 12,
        elements: fourElements,
      },
    }),
  }));
  assert.equal(step1Res.status, 200);
  const step1Data = await step1Res.json();
  assert.equal(step1Data.action.tool, 'click');
  assert.equal(step1Data.action.args.planStepUpdate, undefined, 'planStepUpdate must be stripped from tool args');
  assert.equal(step1Data.action.planStepUpdate.steps.length, 2);
  assert.equal(capturedBodies[0].reasoning.effort, 'medium');
  assert.equal(capturedBodies[0].input[0].content.find((p) => p.type === 'input_image')?.detail, 'low');

  // Step 2 regular follow-up -> reasoning.effort = 'low', default input_image.detail = 'low'
  const step2Res = await handler(new Request('https://zozcmydtvlqinyvevigs.supabase.co/functions/v1/yogi-api', {
    method: 'POST',
    headers: { origin: EXT_ORIGIN, authorization: 'Bearer valid.jwt', 'content-type': 'application/json' },
    body: JSON.stringify({
      action: 'agent_step',
      taskId: TASK_ID,
      observationId: OBS_ID,
      screenshot: 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAA==',
      observation: {
        goal: '고래 검색해줘',
        locale: 'ko',
        mode: 'auto',
        stepNumber: 2,
        stepHistory: [{ tool: 'click', ref: 'e1', outcome: 'changed' }],
        hasCanvas: false,
        viewportElementCount: 12,
        elements: fourElements,
      },
    }),
  }));
  assert.equal(step2Res.status, 200);
  assert.equal(capturedBodies[1].reasoning.effort, 'low');
  assert.equal(capturedBodies[1].input[0].content.find((p) => p.type === 'input_image')?.detail, 'low');

  // Canvas step -> escalates to reasoning.effort = 'medium', v2.10 input_image.detail = 'auto'
  const canvasRes = await handler(new Request('https://zozcmydtvlqinyvevigs.supabase.co/functions/v1/yogi-api', {
    method: 'POST',
    headers: { origin: EXT_ORIGIN, authorization: 'Bearer valid.jwt', 'content-type': 'application/json' },
    body: JSON.stringify({
      action: 'agent_step',
      taskId: TASK_ID,
      observationId: OBS_ID,
      screenshot: 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAA==',
      observation: {
        goal: '그래프 그려줘',
        locale: 'ko',
        mode: 'auto',
        stepNumber: 2,
        stepHistory: [{ tool: 'click', ref: 'e1', outcome: 'changed' }],
        hasCanvas: true,
        elements: fourElements,
      },
    }),
  }));
  assert.equal(canvasRes.status, 200);
  assert.equal(capturedBodies[2].reasoning.effort, 'medium');
  assert.equal(capturedBodies[2].input[0].content.find((p) => p.type === 'input_image')?.detail, 'auto');
});

test('yogi-api agent_step rolls back reservation on verified OpenAI 5xx error', async () => {
  const rpcCalls = [];
  const fakeFetch = async (url, init) => {
    const href = String(url);
    if (href.endsWith('/auth/v1/user')) {
      return Response.json({ id: USER_ID, email: 'u@example.com', identities: [{ provider: 'google' }] });
    }
    if (href.includes('/rest/v1/rpc/')) {
      const fn = href.split('/rest/v1/rpc/')[1];
      rpcCalls.push({ fn, args: JSON.parse(init.body) });
      if (fn === 'yogi_reserve_step') {
        return Response.json({ allowed: true, plan: 'free', unit: 'tasks', reservedMicroKrw: 0, maxSteps: 30, maxModelCalls: 33 });
      }
      return Response.json(true);
    }
    if (href === 'https://api.openai.com/v1/responses') {
      return new Response(JSON.stringify({ error: { type: 'server_error', message: 'upstream down' } }), {
        status: 502,
        headers: { 'content-type': 'application/json' },
      });
    }
    throw new Error('Unexpected fetch: ' + href);
  };

  const handler = createHandler(makeEnv(), fakeFetch);
  const res = await handler(new Request('https://zozcmydtvlqinyvevigs.supabase.co/functions/v1/yogi-api', {
    method: 'POST',
    headers: { origin: EXT_ORIGIN, authorization: 'Bearer valid.jwt', 'content-type': 'application/json' },
    body: JSON.stringify({
      action: 'agent_step',
      taskId: TASK_ID,
      observationId: OBS_ID,
      observation: { goal: '테스트', locale: 'ko', mode: 'auto', elements: [] },
    }),
  }));

  assert.equal(res.status, 502);
  assert.deepEqual(rpcCalls.map((c) => c.fn), ['yogi_reserve_step', 'yogi_rollback_step']);
});

test('yogi-api realtime_session enforces voice guardrails and mints OpenAI Realtime ephemeral token', async () => {
  const fakeFetch = async (url) => {
    const href = String(url);
    if (href.endsWith('/auth/v1/user')) {
      return Response.json({ id: USER_ID, email: 'u@example.com', identities: [{ provider: 'google' }] });
    }
    if (href.endsWith('/rest/v1/rpc/yogi_reserve_voice')) {
      return Response.json({ allowed: true });
    }
    if (href === 'https://api.openai.com/v1/realtime/client_secrets') {
      return Response.json({ value: 'ek_ephemeral_secret_123', expires_at: 1900000000 });
    }
    throw new Error('Unexpected fetch: ' + href);
  };

  const handler = createHandler(makeEnv(), fakeFetch);
  const res = await handler(new Request('https://zozcmydtvlqinyvevigs.supabase.co/functions/v1/yogi-api', {
    method: 'POST',
    headers: { origin: EXT_ORIGIN, authorization: 'Bearer valid.jwt', 'content-type': 'application/json' },
    body: JSON.stringify({
      action: 'realtime_session',
      sessionId: SESSION_ID,
      locale: 'ko',
      voice: 'gentle',
      pageContext: { title: '모두의 백과', url: 'https://encyclopedia.example' },
    }),
  }));

  assert.equal(res.status, 200);
  const data = await res.json();
  assert.equal(data.clientSecret, 'ek_ephemeral_secret_123');
  assert.equal(data.model, 'gpt-realtime-2.1-mini');
  assert.equal(data.voice, 'marin');
  assert.ok(data.webrtcUrl.startsWith('https://api.openai.com/v1/realtime/calls'));
});

test('groble-webhook verifies HMAC-SHA256 signature and applies paid & refund events idempotently', async () => {
  const secret = 'whsec_test_groble_secret';
  const nowSec = Math.floor(Date.now() / 1000);
  const seen = new Set();
  const applied = [];

  const webhook = createWebhook({
    env: makeEnv(),
    knowsProduct: async () => true,
    apply: async (args) => {
      if (seen.has(args.p_event_id)) return 'duplicate';
      seen.add(args.p_event_id);
      applied.push(args);
      return 'applied';
    },
    now: () => nowSec * 1000,
  });

  const payload = JSON.stringify({
    id: 'evt_paid_001',
    type: 'subscription_payment.completed',
    occurredAt: '2026-12-05T01:00:00Z',
    data: {
      object: {
        sellerReference: ORDER_REF,
        merchantUid: 'm_001',
        content: { id: 'f4T5ge', paymentType: 'SUBSCRIPTION' },
        pricing: { currency: 'KRW', finalAmount: 4900 },
        subscription: {
          status: 'ACTIVE',
          billingReason: 'INITIAL',
          billingCycleMonths: 1,
          activatedAt: '2026-12-05T01:00:00Z',
          nextBillingDate: '2027-01-05',
        },
      },
    },
  });

  const sig = crypto.createHmac('sha256', secret).update(`${nowSec}.${payload}`).digest('hex');

  // Invalid signature rejected with 401
  const badRes = await webhook(new Request('https://example.com/groble-webhook', {
    method: 'POST',
    headers: {
      'x-groble-timestamp': String(nowSec),
      'x-groble-signature': '0'.repeat(64),
      'x-groble-idempotency-key': 'idem_1',
    },
    body: payload,
  }));
  assert.equal(badRes.status, 401);

  // Valid signature applied with 204
  const okRes = await webhook(new Request('https://example.com/groble-webhook', {
    method: 'POST',
    headers: {
      'x-groble-timestamp': String(nowSec),
      'x-groble-signature': sig,
      'x-groble-idempotency-key': 'idem_1',
    },
    body: payload,
  }));
  assert.equal(okRes.status, 204);
  assert.equal(applied.length, 1);
  assert.equal(applied[0].p_amount, 4900);
  assert.equal(applied[0].p_billing_months, 1);

  // Duplicate delivery returns 204 idempotently without re-applying
  const dupRes = await webhook(new Request('https://example.com/groble-webhook', {
    method: 'POST',
    headers: {
      'x-groble-timestamp': String(nowSec),
      'x-groble-signature': sig,
      'x-groble-idempotency-key': 'idem_1',
    },
    body: payload,
  }));
  assert.equal(dupRes.status, 204);
  assert.equal(applied.length, 1);
});

test('consolidated SQL migration preserves exact pricing/quota numbers and contains zero scheduled-routine tables', () => {
  const sql = fs.readFileSync(
    path.join(__dirname, '../migrations/202612050001_yogi_v2_clean_schema.sql'),
    'utf8'
  );
  assert.match(sql, /free_monthly_tasks integer not null default 10/);
  assert.match(sql, /free_max_model_calls integer not null default 33/);
  assert.match(sql, /pro_max_steps integer not null default 256/);
  assert.match(sql, /pro_max_model_calls integer not null default 515/);
  assert.match(sql, /max_rollbacks_24h integer not null default 20/);
  assert.match(sql, /row_val\.minute_requests >= \(case when is_global then 20 else 4 end\)/);
  assert.match(sql, /row_val\.day_requests >= \(case when is_global then 120 else 20 end\)/);
  assert.match(sql, /row_val\.month_requests >= \(case when is_global then 2000 else 100 end\)/);
  assert.doesNotMatch(sql, /create table[^;]*(routine|schedule)/i);

  const sql2 = fs.readFileSync(
    path.join(__dirname, '../migrations/202612050002_yogi_v2_1_recovery_and_concurrency.sql'),
    'utf8'
  );
  assert.match(sql2, /free_max_concurrent_tasks integer not null default 1/);
  assert.match(sql2, /pro_max_concurrent_tasks integer not null default 4/);
  assert.match(sql2, /public\.yogi_restore_v1_subscription/);
  assert.match(sql2, /'UiUmxn'/);
  assert.doesNotMatch(sql2, /create table[^;]*(routine|schedule)/i);
});

test('yogi-api web_search runs OpenAI Responses API web_search tool, extracts citations, and settles exact cost', async () => {
  const rpcCalls = [];
  const fakeFetch = async (url, init) => {
    const href = String(url);
    if (href.endsWith('/auth/v1/user')) {
      return Response.json({ id: USER_ID, email: 'pro@example.com', identities: [{ provider: 'google' }] });
    }
    if (href.includes('/rest/v1/rpc/')) {
      const fn = href.split('/rest/v1/rpc/')[1];
      const args = JSON.parse(init.body);
      rpcCalls.push({ fn, args });
      if (fn === 'yogi_reserve_step') {
        return Response.json({
          allowed: true,
          plan: 'pro',
          unit: 'krw',
          windowKey: 'paid/m_1',
          reservedMicroKrw: 50_000_000,
          maxSteps: 256,
          maxModelCalls: 515,
          maxConcurrentTasks: 4,
        });
      }
      return Response.json(true);
    }
    if (href === 'https://api.openai.com/v1/responses') {
      const body = JSON.parse(init.body);
      assert.equal(body.tools[0].type, 'web_search');
      return Response.json({
        id: 'resp_ws_1',
        status: 'completed',
        usage: { input_tokens: 1000, input_tokens_details: { cached_tokens: 0 }, output_tokens: 200 },
        output: [
          {
            type: 'message',
            role: 'assistant',
            content: [
              {
                type: 'output_text',
                text: '요기 공식 홈페이지는 yogi-yogi.vercel.app 입니다.',
                annotations: [
                  { type: 'url_citation', title: 'Yogi Official', url: 'https://yogi-yogi.vercel.app/' },
                ],
              },
            ],
          },
        ],
      });
    }
    throw new Error('Unexpected fetch: ' + href);
  };

  const handler = createHandler(makeEnv(), fakeFetch);
  const res = await handler(new Request('https://zozcmydtvlqinyvevigs.supabase.co/functions/v1/yogi-api', {
    method: 'POST',
    headers: { origin: EXT_ORIGIN, authorization: 'Bearer valid.jwt', 'content-type': 'application/json' },
    body: JSON.stringify({
      action: 'web_search',
      taskId: TASK_ID,
      observationId: OBS_ID,
      goal: '요기 공식 홈페이지 찾아줘',
      query: 'yogi chrome extension official site',
      locale: 'ko',
    }),
  }));

  assert.equal(res.status, 200);
  const data = await res.json();
  assert.match(data.summary, /yogi-yogi\.vercel\.app/);
  assert.equal(data.sources.length, 1);
  assert.equal(data.sources[0].url, 'https://yogi-yogi.vercel.app/');
  assert.deepEqual(rpcCalls.map((c) => c.fn), ['yogi_reserve_step', 'yogi_settle_step']);
  // 1000*2800 + 200*14000 = 2,800,000 + 2,800,000 = 5,600,000
  assert.equal(rpcCalls[1].args.p_actual_micro_krw, 5_600_000);
});

test('yogi-api enforces concurrency_limit 429 and groble-webhook handles legacy UiUmxn with purchaser email', async () => {
  const fakeFetch = async (url) => {
    const href = String(url);
    if (href.endsWith('/auth/v1/user')) {
      return Response.json({ id: USER_ID, email: 'free@example.com', identities: [{ provider: 'google' }] });
    }
    if (href.endsWith('/rest/v1/rpc/yogi_reserve_step')) {
      return Response.json({ allowed: false, reason: 'concurrency_limit', plan: 'free', maxConcurrentTasks: 1 });
    }
    throw new Error('Unexpected fetch: ' + href);
  };

  const handler = createHandler(makeEnv(), fakeFetch);
  const res = await handler(new Request('https://zozcmydtvlqinyvevigs.supabase.co/functions/v1/yogi-api', {
    method: 'POST',
    headers: { origin: EXT_ORIGIN, authorization: 'Bearer valid.jwt', 'content-type': 'application/json' },
    body: JSON.stringify({
      action: 'agent_step',
      taskId: TASK_ID,
      observationId: OBS_ID,
      observation: { goal: '동시 실행 테스트', locale: 'ko', mode: 'auto', elements: [] },
    }),
  }));
  assert.equal(res.status, 429);
  const errData = await res.json();
  assert.equal(errData.code, 'concurrency_limit');

  // Groble webhook accepts legacy UiUmxn and passes purchaser email for restored v1 rebinding
  const secret = 'whsec_test_groble_secret';
  const nowSec = Math.floor(Date.now() / 1000);
  let capturedArgs = null;
  const webhook = createWebhook({
    env: makeEnv(),
    knowsProduct: async () => false,
    apply: async (args) => {
      capturedArgs = args;
      return 'applied';
    },
    now: () => nowSec * 1000,
  });

  const payload = JSON.stringify({
    id: 'evt_legacy_renewal',
    type: 'subscription_payment.completed',
    occurredAt: '2026-12-29T00:00:05+09:00',
    data: {
      object: {
        sellerReference: ORDER_REF,
        merchantUid: '2026122900000012345',
        purchaser: { email: 'ForestMoon1977@gmail.com' },
        content: { id: 'UiUmxn', paymentType: 'SUBSCRIPTION' },
        pricing: { currency: 'KRW', finalAmount: 9900 },
        subscription: {
          status: 'ACTIVE',
          billingReason: 'RENEWAL',
          billingCycleMonths: 1,
          activatedAt: '2026-11-29T20:43:14+09:00',
          nextBillingDate: '2027-01-29',
        },
      },
    },
  });
  const sig = crypto.createHmac('sha256', secret).update(`${nowSec}.${payload}`).digest('hex');
  const wRes = await webhook(new Request('https://example.com/groble-webhook', {
    method: 'POST',
    headers: {
      'x-groble-timestamp': String(nowSec),
      'x-groble-signature': sig,
      'x-groble-idempotency-key': 'idem_legacy_1',
    },
    body: payload,
  }));
  assert.equal(wRes.status, 204);
  assert.equal(capturedArgs.p_product_id, 'UiUmxn');
  assert.equal(capturedArgs.p_buyer_email, 'forestmoon1977@gmail.com');
});

test('v2.2 dual KRW + USD offer catalog, default 7-day trial, and Polar.sh checkout creation', async () => {
  const v22Env = makeEnv({
    GROBLE_PRO_MONTHLY_CHECKOUT_URL: 'https://www.groble.im/products/pro_m_v22',
    GROBLE_PRO_MONTHLY_PRODUCT_ID: 'pro_m_v22',
    GROBLE_PRO_MONTHLY_PRICE_KRW: '9900',
    GROBLE_PRO_ANNUAL_CHECKOUT_URL: 'https://www.groble.im/products/pro_y_v22',
    GROBLE_PRO_ANNUAL_PRODUCT_ID: 'pro_y_v22',
    GROBLE_PRO_ANNUAL_PRICE_KRW: '99000',
    GROBLE_MAX_MONTHLY_CHECKOUT_URL: 'https://www.groble.im/products/max_m_v22',
    GROBLE_MAX_MONTHLY_PRODUCT_ID: 'max_m_v22',
    GROBLE_MAX_MONTHLY_PRICE_KRW: '19900',
    GROBLE_MAX_ANNUAL_CHECKOUT_URL: 'https://www.groble.im/products/max_y_v22',
    GROBLE_MAX_ANNUAL_PRODUCT_ID: 'max_y_v22',
    GROBLE_MAX_ANNUAL_PRICE_KRW: '199000',
    POLAR_ACCESS_TOKEN: 'polar_oat_test_token',
    POLAR_WEBHOOK_SECRET: 'polar_whs_test_secret_123456',
    POLAR_PRO_MONTHLY_PRODUCT_ID: 'prod_polar_pro_m',
    POLAR_PRO_ANNUAL_PRODUCT_ID: 'prod_polar_pro_y',
    POLAR_MAX_MONTHLY_PRODUCT_ID: 'prod_polar_max_m',
    POLAR_MAX_ANNUAL_PRODUCT_ID: 'prod_polar_max_y',
    POLAR_EXIT_DISCOUNT_ID: 'disc_exit_20pct',
  });

  const catalog = buildOfferCatalog(v22Env);
  assert.equal(catalog.sales.length, 8);
  assert.equal(catalog.trials.length, 1);
  assert.deepEqual(catalog.trials[0], { tier: 'pro', days: 7, tasks: 30 });

  const krwPro = catalog.sales.find((s) => s.currency === 'KRW' && s.tier === 'pro' && s.months === 1);
  const krwProAnnual = catalog.sales.find((s) => s.currency === 'KRW' && s.tier === 'pro' && s.months === 12);
  const krwMax = catalog.sales.find((s) => s.currency === 'KRW' && s.tier === 'max' && s.months === 1);
  const krwMaxAnnual = catalog.sales.find((s) => s.currency === 'KRW' && s.tier === 'max' && s.months === 12);
  const usdPro = catalog.sales.find((s) => s.currency === 'USD' && s.tier === 'pro' && s.months === 1);
  const usdProAnnual = catalog.sales.find((s) => s.currency === 'USD' && s.tier === 'pro' && s.months === 12);
  const usdMax = catalog.sales.find((s) => s.currency === 'USD' && s.tier === 'max' && s.months === 12);
  assert.equal(krwPro.amount, 9900);
  assert.equal(krwProAnnual.amount, 99000);
  assert.equal(krwPro.monthlyBudget, 8900);
  assert.equal(krwMax.amount, 19900);
  assert.equal(krwMaxAnnual.amount, 199000);
  assert.equal(krwMax.monthlyBudget, 18900);
  assert.equal(usdPro.priceMinor, 799);
  assert.equal(usdProAnnual.priceMinor, 7990);
  assert.equal(usdPro.monthlyBudget, 8900);
  assert.equal(usdMax.priceMinor, 15990);
  assert.equal(usdMax.monthlyBudget, 18900);

  // Test USD checkout routing through Polar API with exit offer discount_id
  let capturedPolarBody = null;
  const fakeFetch = async (url, init) => {
    const href = String(url);
    if (href.endsWith('/auth/v1/user')) {
      return Response.json({ id: USER_ID, email: 'global@example.com', identities: [{ provider: 'google' }] });
    }
    if (href.endsWith('/rest/v1/rpc/yogi_create_checkout')) {
      const rpcArgs = JSON.parse(init.body);
      assert.equal(rpcArgs.p_provider, 'polar');
      assert.equal(rpcArgs.p_currency, 'USD');
      assert.equal(rpcArgs.p_price_minor, 799);
      return Response.json({ ref: ORDER_REF });
    }
    if (href === 'https://api.polar.sh/v1/checkouts/') {
      capturedPolarBody = JSON.parse(init.body);
      return Response.json({ id: 'chk_123', url: 'https://buy.polar.sh/polar_cl_test_123' });
    }
    throw new Error('Unexpected fetch: ' + href);
  };

  const handler = createHandler(v22Env, fakeFetch);
  const res = await handler(new Request('https://zozcmydtvlqinyvevigs.supabase.co/functions/v1/yogi-api', {
    method: 'POST',
    headers: { origin: EXT_ORIGIN, authorization: 'Bearer valid.jwt', 'content-type': 'application/json' },
    body: JSON.stringify({
      action: 'checkout',
      tier: 'pro',
      months: 1,
      currency: 'USD',
      applyExitOffer: true,
    }),
  }));
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.equal(data.url, 'https://buy.polar.sh/polar_cl_test_123');
  assert.deepEqual(capturedPolarBody.products, ['prod_polar_pro_m']);
  assert.equal(capturedPolarBody.discount_id, 'disc_exit_20pct');
  assert.equal(capturedPolarBody.metadata.yogi_order_ref, ORDER_REF);
});

test('polar-webhook verifies Standard Webhooks HMAC-SHA256 signature and applies events idempotently', async () => {
  const secret = 'polar_whs_test_secret_123456';
  const nowSec = Math.floor(Date.now() / 1000);
  const seen = new Set();
  const applied = [];

  const webhook = createPolarWebhook({
    env: makeEnv({
      POLAR_WEBHOOK_SECRET: secret,
      POLAR_PRO_MONTHLY_PRODUCT_ID: 'prod_polar_pro_m',
      POLAR_PRO_ANNUAL_PRODUCT_ID: 'prod_polar_pro_y',
      POLAR_MAX_MONTHLY_PRODUCT_ID: 'prod_polar_max_m',
      POLAR_MAX_ANNUAL_PRODUCT_ID: 'prod_polar_max_y',
    }),
    apply: async (args) => {
      if (seen.has(args.p_event_id)) return 'duplicate';
      seen.add(args.p_event_id);
      applied.push(args);
      return 'applied';
    },
    now: () => nowSec * 1000,
  });

  const msgId = 'msg_polar_001';
  const payload = JSON.stringify({
    type: 'subscription.active',
    timestamp: '2026-12-05T10:00:00Z',
    data: {
      id: 'sub_polar_999',
      product_id: 'prod_polar_max_m',
      recurring_interval: 'month',
      amount: 1599,
      current_period_start: '2026-12-05T10:00:00Z',
      current_period_end: '2027-01-05T10:00:00Z',
      cancel_at_period_end: false,
      customer: { email: 'maxuser@example.com', external_id: USER_ID },
      metadata: { yogi_order_ref: ORDER_REF, yogi_user_id: USER_ID },
    },
  });

  const validSig = 'v1,' + crypto.createHmac('sha256', secret).update(`${msgId}.${nowSec}.${payload}`).digest('base64');

  // Bad signature rejected with 401
  const badRes = await webhook(new Request('https://example.com/polar-webhook', {
    method: 'POST',
    headers: {
      'webhook-id': msgId,
      'webhook-timestamp': String(nowSec),
      'webhook-signature': 'v1,AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=',
    },
    body: payload,
  }));
  assert.equal(badRes.status, 401);

  // Valid signature applied with 204
  const okRes = await webhook(new Request('https://example.com/polar-webhook', {
    method: 'POST',
    headers: {
      'webhook-id': msgId,
      'webhook-timestamp': String(nowSec),
      'webhook-signature': validSig,
    },
    body: payload,
  }));
  assert.equal(okRes.status, 204);
  assert.equal(applied.length, 1);
  assert.equal(applied[0].p_plan_tier, 'max');
  assert.equal(applied[0].p_monthly_budget_krw, 18900);
  assert.equal(applied[0].p_price_minor, 1599);

  // Duplicate delivery returns 204 idempotently
  const dupRes = await webhook(new Request('https://example.com/polar-webhook', {
    method: 'POST',
    headers: {
      'webhook-id': msgId,
      'webhook-timestamp': String(nowSec),
      'webhook-signature': validSig,
    },
    body: payload,
  }));
  assert.equal(dupRes.status, 204);
  assert.equal(applied.length, 1);

  // Annual Pro ($79.90 = 7990 cents) & Max ($159.90 = 15990 cents) 2-months-free mapping
  for (const [msgIdAnn, prodId, expectedMinor, expectedTier, expectedBudget] of [
    ['msg_polar_pro_ann', 'prod_polar_pro_y', 7990, 'pro', 8900],
    ['msg_polar_max_ann', 'prod_polar_max_y', 15990, 'max', 18900],
  ]) {
    const annPayload = JSON.stringify({
      type: 'subscription.active',
      timestamp: '2026-12-05T10:00:00Z',
      data: {
        id: `sub_${msgIdAnn}`,
        product_id: prodId,
        recurring_interval: 'year',
        current_period_start: '2026-12-05T10:00:00Z',
        current_period_end: '2027-12-05T10:00:00Z',
        cancel_at_period_end: false,
        customer: { email: 'annual@example.com', external_id: USER_ID },
        metadata: { yogi_order_ref: ORDER_REF, yogi_user_id: USER_ID },
      },
    });
    const annSig = 'v1,' + crypto.createHmac('sha256', secret).update(`${msgIdAnn}.${nowSec}.${annPayload}`).digest('base64');
    const annRes = await webhook(new Request('https://example.com/polar-webhook', {
      method: 'POST',
      headers: {
        'webhook-id': msgIdAnn,
        'webhook-timestamp': String(nowSec),
        'webhook-signature': annSig,
      },
      body: annPayload,
    }));
    assert.equal(annRes.status, 204);
    const last = applied.at(-1);
    assert.equal(last.p_billing_months, 12);
    assert.equal(last.p_plan_tier, expectedTier);
    assert.equal(last.p_price_minor, expectedMinor);
    assert.equal(last.p_monthly_budget_krw, expectedBudget);
  }
});

test('v2.2 history CRUD, profile_update, draw_canvas/annotate tools, character persona, and migration 0003', async () => {
  const rpcCalls = [];
  const fakeFetch = async (url, init) => {
    const href = String(url);
    if (href.endsWith('/auth/v1/user')) {
      return Response.json({ id: USER_ID, email: 'u@example.com', identities: [{ provider: 'google' }] });
    }
    if (href.includes('/rest/v1/rpc/')) {
      const fn = href.split('/rest/v1/rpc/')[1];
      const args = JSON.parse(init.body);
      rpcCalls.push({ fn, args });
      if (fn === 'yogi_list_conversations') return Response.json([{ id: TASK_ID, title: '지오지브라 그래프', messages: [] }]);
      if (fn === 'yogi_upsert_conversation') return Response.json({ ok: true, id: TASK_ID });
      if (fn === 'yogi_delete_conversation') return Response.json(true);
      if (fn === 'yogi_update_profile') return Response.json({ goalTag: 'study', completedTasksCount: 3 });
    }
    throw new Error('Unexpected fetch: ' + href);
  };

  const handler = createHandler(makeEnv(), fakeFetch);
  const callApi = (body) => handler(new Request('https://zozcmydtvlqinyvevigs.supabase.co/functions/v1/yogi-api', {
    method: 'POST',
    headers: { origin: EXT_ORIGIN, authorization: 'Bearer valid.jwt', 'content-type': 'application/json' },
    body: JSON.stringify(body),
  }));

  const saveRes = await callApi({
    action: 'history_save',
    id: TASK_ID,
    title: '지오지브라 그래프',
    messages: [{ role: 'user', text: '삼차함수 그려줘' }],
  });
  assert.equal(saveRes.status, 200);

  const listRes = await callApi({ action: 'history_list', query: '지오지브라' });
  assert.equal(listRes.status, 200);
  const listData = await listRes.json();
  assert.equal(listData.conversations.length, 1);

  const delRes = await callApi({ action: 'history_delete', id: TASK_ID });
  assert.equal(delRes.status, 200);

  const profRes = await callApi({ action: 'profile_update', goalTag: 'study', incrementCompleted: true });
  assert.equal(profRes.status, 200);
  const profData = await profRes.json();
  assert.equal(profData.profile.goalTag, 'study');

  // Verify draw_canvas & upgraded annotate schemas + Dots character persona injection
  const drawTool = AGENT_TOOLS.find((t) => t.name === 'draw_canvas');
  assert.ok(drawTool);
  assert.ok(drawTool.parameters.properties.strokes.items.properties.type.enum.includes('function_curve'));

  const annTool = AGENT_TOOLS.find((t) => t.name === 'annotate');
  assert.deepEqual(annTool.parameters.properties.style.enum, ['box', 'circle', 'underline', 'arrow', 'freehand', 'ring']);

  const prompt = buildAgentInstructions('ko', 'auto', { name: '모찌', persona: 'friendly_casual', customBio: '수학 튜터처럼 설명해줘' });
  assert.match(prompt, /모찌/);
  assert.match(prompt, /반말/);
  assert.match(prompt, /수학 튜터처럼/);

  // Verify v2.2 migration SQL guarantees
  const sql3 = fs.readFileSync(
    path.join(__dirname, '../migrations/202612050003_yogi_v2_2_tiers_polar_history.sql'),
    'utf8'
  );
  assert.match(sql3, /pro_max_concurrent_tasks = 2/);
  assert.match(sql3, /max_max_concurrent_tasks = 6/);
  assert.match(sql3, /max_max_steps = 512/);
  assert.match(sql3, /max_max_model_calls = 1024/);
  assert.match(sql3, /create table if not exists yogi\.conversations/);
  assert.match(sql3, /create table if not exists yogi\.user_profiles/);
  assert.match(sql3, /public\.yogi_apply_polar_event/);
  assert.equal(V22_PRICING.PRO.monthlyPriceKrw, 9900);
  assert.equal(V22_PRICING.PRO.annualPriceKrw, 99000);
  assert.equal(V22_PRICING.PRO.monthlyPriceUsdCents, 799);
  assert.equal(V22_PRICING.PRO.annualPriceUsdCents, 7990);
  assert.equal(V22_PRICING.PRO.monthlyBudgetKrw, 8900);
  assert.equal(V22_PRICING.MAX.monthlyPriceKrw, 19900);
  assert.equal(V22_PRICING.MAX.annualPriceKrw, 199000);
  assert.equal(V22_PRICING.MAX.monthlyPriceUsdCents, 1599);
  assert.equal(V22_PRICING.MAX.annualPriceUsdCents, 15990);
  assert.equal(V22_PRICING.MAX.monthlyBudgetKrw, 18900);
});

test('Regression: polar-webhook ignores unknown product_id when catalog is configured and preserves annual priceMinor fallback', async () => {
  const secret = 'polar_whs_test_secret_123456';
  const nowSec = Math.floor(Date.now() / 1000);
  const applied = [];

  const webhook = createPolarWebhook({
    env: makeEnv({
      POLAR_WEBHOOK_SECRET: secret,
      POLAR_PRO_MONTHLY_PRODUCT_ID: 'prod_polar_pro_m',
      POLAR_PRO_ANNUAL_PRODUCT_ID: 'prod_polar_pro_y',
      POLAR_MAX_MONTHLY_PRODUCT_ID: 'prod_polar_max_m',
      POLAR_MAX_ANNUAL_PRODUCT_ID: 'prod_polar_max_y',
    }),
    apply: async (args) => {
      applied.push(args);
      return 'applied';
    },
    now: () => nowSec * 1000,
  });

  // 1. Unknown product_id when Polar catalog is configured must be ignored (204) without calling apply()
  const unkPayload = JSON.stringify({
    type: 'subscription.active',
    data: {
      id: 'sub_unknown_1',
      product_id: 'prod_unrelated_freebie',
      customer: { email: 'attacker@example.com', external_id: USER_ID },
    },
  });
  const unkSig = 'v1,' + crypto.createHmac('sha256', secret).update(`msg_unk_1.${nowSec}.${unkPayload}`).digest('base64');
  const unkRes = await webhook(new Request('https://example.com/polar-webhook', {
    method: 'POST',
    headers: { 'webhook-id': 'msg_unk_1', 'webhook-timestamp': String(nowSec), 'webhook-signature': unkSig },
    body: unkPayload,
  }));
  assert.equal(unkRes.status, 204);
  assert.equal(applied.length, 0, 'Unknown Polar product_id MUST NOT grant Pro entitlement when catalog is configured');

  // 2. When catalog is unconfigured and total_amount is 0 on annual subscription, fallback priceMinor must reflect annual tier (7990 / 15990), not 799
  const unconfWebhook = createPolarWebhook({
    env: makeEnv({ POLAR_WEBHOOK_SECRET: secret }),
    apply: async (args) => {
      applied.push(args);
      return 'applied';
    },
    now: () => nowSec * 1000,
  });
  const annZeroPayload = JSON.stringify({
    type: 'subscription.active',
    data: {
      id: 'sub_ann_zero',
      product_id: 'prod_polar_max_y',
      recurring_interval: 'year',
      total_amount: 0,
      customer: { email: 'max@example.com', external_id: USER_ID },
      metadata: { yogi_tier: 'max' },
    },
  });
  const annZeroSig = 'v1,' + crypto.createHmac('sha256', secret).update(`msg_ann_zero.${nowSec}.${annZeroPayload}`).digest('base64');
  const annZeroRes = await unconfWebhook(new Request('https://example.com/polar-webhook', {
    method: 'POST',
    headers: { 'webhook-id': 'msg_ann_zero', 'webhook-timestamp': String(nowSec), 'webhook-signature': annZeroSig },
    body: annZeroPayload,
  }));
  assert.equal(annZeroRes.status, 204);
  assert.equal(applied.at(-1)?.p_price_minor, 15990);
});

test('v2.3 agent_step validates and forwards ariaTree, stepDelta, focusedRef, viewportElementCount, and stepNumber to OpenAI', async () => {
  const capturedBodies = [];
  const fakeFetch = async (url, init) => {
    const href = String(url);
    if (href.endsWith('/auth/v1/user')) {
      return Response.json({ id: USER_ID, email: 'v23@example.com', identities: [{ provider: 'google' }] });
    }
    if (href.includes('/rest/v1/rpc/')) {
      const fn = href.split('/rest/v1/rpc/')[1];
      if (fn === 'yogi_reserve_step') {
        return Response.json({
          allowed: true,
          plan: 'pro',
          unit: 'krw',
          windowKey: 'paid/m_1',
          reservedMicroKrw: 4_500_000_000,
          maxSteps: 256,
          maxModelCalls: 515,
        });
      }
      if (fn === 'yogi_bound_step') return Response.json({ allowed: true, reservedMicroKrw: JSON.parse(init.body).p_bound_micro_krw });
      return Response.json(true);
    }
    if (href === 'https://api.openai.com/v1/responses') {
      capturedBodies.push(JSON.parse(init.body));
      return Response.json({
        id: 'resp_v23_1',
        status: 'completed',
        model: 'gpt-6.2-sol',
        usage: { input_tokens: 1800, input_tokens_details: { cached_tokens: 0 }, output_tokens: 90 },
        output: [
          {
            type: 'function_call',
            call_id: 'call_v23_1',
            name: 'scroll',
            arguments: JSON.stringify({ ref: 'e19', reason: '장바구니 버튼으로 스크롤 중' }),
          },
        ],
      });
    }
    throw new Error('Unexpected fetch: ' + href);
  };

  const handler = createHandler(makeEnv(), fakeFetch);
  const sampleAriaTree = [
    '- banner:',
    '  - link "YouTube 홈" [ref=e1]',
    '  - searchbox "검색" [ref=e2] [editable] [focused]',
    '- main:',
    '  - button "장바구니 담기" [ref=e19]',
  ].join('\n');

  const addedRaw = Array.from({ length: 30 }, (_, i) => `+ button "항목 ${i + 1}" [ref=e${i + 10}]`);
  const removedRaw = Array.from({ length: 28 }, (_, i) => `- dialog "이전 알림 ${i + 1}"`);

  const res1 = await handler(new Request('https://zozcmydtvlqinyvevigs.supabase.co/functions/v1/yogi-api', {
    method: 'POST',
    headers: { origin: EXT_ORIGIN, authorization: 'Bearer valid.jwt', 'content-type': 'application/json' },
    body: JSON.stringify({
      action: 'agent_step',
      taskId: TASK_ID,
      observationId: OBS_ID,
      screenshot: 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAA==',
      observation: {
        goal: '장바구니 버튼 찾아줘',
        locale: 'ko',
        mode: 'auto',
        url: 'https://shop.example/item/1',
        title: '상품 상세',
        somActive: true,
        ariaTree: sampleAriaTree + '\u0000' + 'x'.repeat(9500),
        stepDelta: {
          urlChanged: false,
          titleChanged: true,
          modalOpened: false,
          modalClosed: true,
          focusedChanged: true,
          scrollDeltaY: -320.9,
          addedLines: addedRaw,
          removedLines: removedRaw,
        },
        focusedRef: '  e2  ',
        viewportElementCount: 1500,
        stepNumber: 3,
        stepHistory: [{ tool: 'click', ref: 'e1', outcome: 'changed' }],
        elements: [
          { ref: 'e1', role: 'link', label: '홈' },
          { ref: 'e2', role: 'searchbox', label: '검색' },
          { ref: 'e3', role: 'button', label: '검색 실행' },
          { ref: 'e19', role: 'button', label: '장바구니 담기' },
        ],
      },
    }),
  }));
  assert.equal(res1.status, 200);
  const data1 = await res1.json();
  assert.equal(data1.action.tool, 'scroll');
  assert.equal(data1.action.args.ref, 'e19');

  const forwardedObs1 = JSON.parse(capturedBodies[0].input[0].content[0].text);
  assert.equal(forwardedObs1.ariaTree.length, 6500);
  assert.equal(forwardedObs1.elements, undefined, 'v2.10 must omit redundant elements array from OpenAI wire payload');
  assert.ok(forwardedObs1.ariaTree.startsWith('- banner:\n  - link "YouTube 홈" [ref=e1]'));
  assert.ok(!forwardedObs1.ariaTree.includes('\u0000'));
  assert.deepEqual(forwardedObs1.stepDelta, {
    urlChanged: false,
    titleChanged: true,
    modalOpened: false,
    modalClosed: true,
    focusedChanged: true,
    scrollDeltaY: -320,
    addedLines: addedRaw.slice(0, 24),
    removedLines: removedRaw.slice(0, 24),
  });
  assert.equal(forwardedObs1.focusedRef, 'e2');
  assert.equal(forwardedObs1.viewportElementCount, 1000, 'viewportElementCount must cap cleanly at 1000');
  assert.equal(forwardedObs1.stepNumber, 3);

  // Also test compact string stepDelta (capped at 2500 chars), explicit null focusedRef, and stepNumber cap (2000)
  const res2 = await handler(new Request('https://zozcmydtvlqinyvevigs.supabase.co/functions/v1/yogi-api', {
    method: 'POST',
    headers: { origin: EXT_ORIGIN, authorization: 'Bearer valid.jwt', 'content-type': 'application/json' },
    body: JSON.stringify({
      action: 'agent_step',
      taskId: TASK_ID,
      observationId: OBS_ID,
      observation: {
        goal: '결과 확인해줘',
        locale: 'en',
        mode: 'auto',
        ariaTree: '- main:\n  - heading "Results" [level=1]',
        stepDelta: 'scroll +240px\n' + 'y'.repeat(3000),
        focusedRef: null,
        viewportElementCount: 0,
        stepNumber: 2500,
        elements: [
          { ref: 'e1', role: 'button', label: 'A' },
          { ref: 'e2', role: 'button', label: 'B' },
          { ref: 'e3', role: 'button', label: 'C' },
          { ref: 'e4', role: 'button', label: 'D' },
        ],
      },
    }),
  }));
  assert.equal(res2.status, 200);
  const forwardedObs2 = JSON.parse(capturedBodies[1].input[0].content[0].text);
  assert.equal(typeof forwardedObs2.stepDelta, 'string');
  assert.equal(forwardedObs2.stepDelta.length, 2500);
  assert.equal(forwardedObs2.focusedRef, null);
  assert.equal(forwardedObs2.viewportElementCount, 0);
  assert.equal(forwardedObs2.stepNumber, 2000);
});

test('v2.3 adaptive resolveVisionDetail and resolveReasoningEffort escalation matrix', async () => {
  const fourElements = [
    { ref: 'e1', role: 'button', label: 'A' },
    { ref: 'e2', role: 'button', label: 'B' },
    { ref: 'e3', role: 'button', label: 'C' },
    { ref: 'e4', role: 'button', label: 'D' },
  ];
  const step2Base = {
    stepNumber: 2,
    stepHistory: [{ tool: 'click', ref: 'e1', outcome: 'changed' }],
    viewportElementCount: 16,
    elements: fourElements,
  };

  // Step 1 -> medium reasoning + v2.10 default 'low' vision detail
  assert.equal(resolveReasoningEffort({ stepNumber: 1, stepHistory: [], viewportElementCount: 16, elements: fourElements }), 'medium');
  assert.equal(resolveReasoningEffort({ elements: fourElements }), 'medium');
  assert.equal(resolveVisionDetail({ stepNumber: 1, viewportElementCount: 16, elements: fourElements }), 'low');

  // Step 2 regular follow-up -> low reasoning + v2.10 default 'low' vision detail
  assert.equal(resolveReasoningEffort(step2Base), 'low');
  assert.equal(resolveVisionDetail(step2Base), 'low');
  assert.equal(resolveReasoningEffort({ stepNumber: 2, elements: fourElements }), 'low');

  // Modal escalation -> 'auto' vision + medium reasoning
  const modalObs = { ...step2Base, activeModal: '쿠키 설정' };
  assert.equal(resolveVisionDetail(modalObs), 'auto');
  assert.equal(resolveReasoningEffort(modalObs), 'medium');

  // Dense UI (viewportElementCount > 30) -> 'auto' vision; Step 1 dense UI gets medium reasoning, Step 2 dense UI stays low reasoning
  assert.equal(resolveVisionDetail({ ...step2Base, viewportElementCount: 30 }), 'low');
  assert.equal(resolveVisionDetail({ ...step2Base, viewportElementCount: 31 }), 'auto');
  assert.equal(resolveReasoningEffort({ ...step2Base, viewportElementCount: 31 }), 'low');
  assert.equal(resolveVisionDetail({ stepNumber: 1, viewportElementCount: 35, elements: fourElements }), 'auto');
  assert.equal(resolveReasoningEffort({ stepNumber: 1, viewportElementCount: 35, elements: fourElements }), 'medium');

  // Canvas, recoveryHint, loopWarning, sparse DOM -> 'auto' vision + medium reasoning
  for (const escalated of [
    { ...step2Base, hasCanvas: true },
    { ...step2Base, recoveryHint: '이전 클릭 변화 없음' },
    { ...step2Base, loopWarning: '반복 방지 경고' },
    { ...step2Base, elements: fourElements.slice(0, 3) },
  ]) {
    assert.equal(resolveVisionDetail(escalated), 'auto');
    assert.equal(resolveReasoningEffort(escalated), 'medium');
  }

  // Explicit screenshotDetail ('low' | 'auto' | 'high') is always honored
  assert.equal(resolveVisionDetail({ ...modalObs, screenshotDetail: 'low' }), 'low');
  assert.equal(resolveVisionDetail({ ...modalObs, screenshotDetail: 'auto' }), 'auto');
  assert.equal(resolveVisionDetail({ ...step2Base, screenshotDetail: 'high' }), 'high');

  // End-to-end handler verification for modal, dense UI, and recovery escalations
  const capturedBodies = [];
  const fakeFetch = async (url, init) => {
    const href = String(url);
    if (href.endsWith('/auth/v1/user')) {
      return Response.json({ id: USER_ID, email: 'esc@example.com', identities: [{ provider: 'google' }] });
    }
    if (href.includes('/rest/v1/rpc/')) {
      const fn = href.split('/rest/v1/rpc/')[1];
      if (fn === 'yogi_reserve_step') {
        return Response.json({
          allowed: true,
          plan: 'pro',
          unit: 'krw',
          windowKey: 'paid/m_1',
          reservedMicroKrw: 4_500_000_000,
          maxSteps: 256,
          maxModelCalls: 515,
        });
      }
      if (fn === 'yogi_bound_step') return Response.json({ allowed: true, reservedMicroKrw: JSON.parse(init.body).p_bound_micro_krw });
      return Response.json(true);
    }
    if (href === 'https://api.openai.com/v1/responses') {
      capturedBodies.push(JSON.parse(init.body));
      return Response.json({
        id: 'resp_esc',
        status: 'completed',
        model: 'gpt-6.2-sol',
        usage: { input_tokens: 1500, input_tokens_details: { cached_tokens: 0 }, output_tokens: 60 },
        output: [
          { type: 'function_call', call_id: 'call_esc', name: 'click', arguments: JSON.stringify({ ref: 'e1', reason: '닫기 클릭' }) },
        ],
      });
    }
    throw new Error('Unexpected fetch: ' + href);
  };

  const handler = createHandler(makeEnv(), fakeFetch);
  const runStep = (observation) => handler(new Request('https://zozcmydtvlqinyvevigs.supabase.co/functions/v1/yogi-api', {
    method: 'POST',
    headers: { origin: EXT_ORIGIN, authorization: 'Bearer valid.jwt', 'content-type': 'application/json' },
    body: JSON.stringify({
      action: 'agent_step',
      taskId: TASK_ID,
      observationId: OBS_ID,
      screenshot: 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAA==',
      observation: { goal: '팝업 처리', locale: 'ko', mode: 'auto', ...observation },
    }),
  }));

  assert.equal((await runStep({ ...step2Base, activeModal: '쿠키 동의' })).status, 200);
  assert.equal((await runStep({ ...step2Base, viewportElementCount: 42 })).status, 200);
  assert.equal((await runStep({ ...step2Base, recoveryHint: '다른 버튼 시도' })).status, 200);

  assert.equal(capturedBodies[0].input[0].content.find((p) => p.type === 'input_image')?.detail, 'auto');
  assert.equal(capturedBodies[0].reasoning.effort, 'medium');
  assert.equal(capturedBodies[1].input[0].content.find((p) => p.type === 'input_image')?.detail, 'auto');
  assert.equal(capturedBodies[1].reasoning.effort, 'low');
  assert.equal(capturedBodies[2].input[0].content.find((p) => p.type === 'input_image')?.detail, 'auto');
  assert.equal(capturedBodies[2].reasoning.effort, 'medium');
});

test('estimateInputTokensLocal charges 2200 image tokens for auto/high and 480 for low', () => {
  const base = {
    instructions: 'You are Yogi.',
    tools: AGENT_TOOLS,
    input: [{ role: 'user', content: [{ type: 'input_text', text: '{"goal":"test"}' }] }],
  };
  const withDetail = (detail) => ({
    ...base,
    input: [
      {
        role: 'user',
        content: [
          { type: 'input_text', text: '{"goal":"test"}' },
          { type: 'input_image', image_url: 'data:image/jpeg;base64,/9j/4AAQSkZJRg==', detail },
        ],
      },
    ],
  });

  const textOnly = estimateInputTokensLocal(base);
  const lowTokens = estimateInputTokensLocal(withDetail('low'));
  const autoTokens = estimateInputTokensLocal(withDetail('auto'));
  const highTokens = estimateInputTokensLocal(withDetail('high'));

  assert.equal(lowTokens - textOnly, 480);
  assert.equal(autoTokens - textOnly, 2200);
  assert.equal(highTokens - textOnly, 2200);
});

test('v2.3 scroll tool schema includes optional ref and buildAgentInstructions teaches perception harness in ko and en', () => {
  const scrollTool = AGENT_TOOLS.find((t) => t.name === 'scroll');
  assert.ok(scrollTool);
  assert.equal(scrollTool.parameters.properties.ref?.type, 'string');
  assert.match(scrollTool.parameters.properties.ref.description, /ariaTree\/elements/i);
  assert.match(scrollTool.parameters.properties.ref.description, /into view/i);
  assert.ok(!scrollTool.parameters.required.includes('ref'), 'scroll.ref must be optional');
  assert.ok(!scrollTool.parameters.required.includes('direction'), 'scroll.direction must be optional so scroll({ ref }) works directly');
  assert.ok(scrollTool.parameters.required.includes('reason'));

  for (const locale of ['ko', 'en']) {
    const prompt = buildAgentInstructions(locale, 'auto');
    assert.match(prompt, /observation\.ariaTree/);
    assert.match(prompt, /\[ref=eN\]/);
    assert.match(prompt, /\[focused\]/);
    assert.match(prompt, /\[editable\]/);
    assert.match(prompt, /\[expanded\]/);
    assert.match(prompt, /\[selected\]/);
    assert.match(prompt, /\[checked\]/);
    assert.match(prompt, /\[occluded\]/);
    assert.match(prompt, /Set-of-Marks/);
    assert.match(prompt, /observation\.stepDelta/);
    assert.match(prompt, /activeModal/);
    assert.match(prompt, /scroll\(\{\s*ref/);
  }
});

test('v2.4 status returns monthlyBudgetKrw, legacyProUpgradeAvailable, and quotas across Free, Trial, Legacy Pro, New Pro, and Max', async () => {
  const cases = [
    {
      name: 'Legacy 4,500 Pro (fallback derivation when RPC omits v2.4 fields)',
      rpcStatus: {
        plan: 'pro',
        isPaid: true,
        trial: false,
        trialEligible: false,
        billingMonths: 1,
        provider: 'groble',
        currency: 'KRW',
        proUntil: '2027-01-05T00:00:00Z',
        cancelAtPeriodEnd: false,
        usagePeriod: 'month',
        maxSteps: 256,
        maxModelCalls: 515,
        maxConcurrentTasks: 2,
        usage: { unit: 'krw', used: 1200, limit: 4500, resetsAt: '2027-01-05T00:00:00Z' },
      },
      expectedBudget: 4500,
      expectedLegacy: true,
      expectedQuotas: {
        backgroundUsedToday: 0,
        backgroundDailyLimit: null,
        lightFilesUsed: 0,
        lightFilesLimit: null,
        imageGenAllowed: true,
        codeInterpreterAllowed: true,
      },
    },
    {
      name: 'New v2.2 8,900 Pro',
      rpcStatus: {
        plan: 'pro',
        isPaid: true,
        trial: false,
        trialEligible: false,
        billingMonths: 1,
        provider: 'polar',
        currency: 'USD',
        monthlyBudgetKrw: 8900,
        legacyProUpgradeAvailable: false,
        quotas: {
          backgroundUsedToday: 0,
          backgroundDailyLimit: null,
          lightFilesUsed: 0,
          lightFilesLimit: null,
          imageGenAllowed: true,
          codeInterpreterAllowed: true,
        },
        proUntil: '2027-01-05T00:00:00Z',
        cancelAtPeriodEnd: false,
        usagePeriod: 'month',
        maxSteps: 256,
        maxModelCalls: 515,
        maxConcurrentTasks: 2,
        usage: { unit: 'krw', used: 500, limit: 8900, resetsAt: '2027-01-05T00:00:00Z' },
      },
      expectedBudget: 8900,
      expectedLegacy: false,
      expectedQuotas: {
        backgroundUsedToday: 0,
        backgroundDailyLimit: null,
        lightFilesUsed: 0,
        lightFilesLimit: null,
        imageGenAllowed: true,
        codeInterpreterAllowed: true,
      },
    },
    {
      name: 'Active 7-Day Pro Trial',
      rpcStatus: {
        plan: 'pro',
        isPaid: false,
        trial: true,
        trialEligible: false,
        billingMonths: null,
        proUntil: '2026-12-13T00:00:00Z',
        cancelAtPeriodEnd: false,
        usagePeriod: 'trial',
        maxSteps: 256,
        maxModelCalls: 515,
        maxConcurrentTasks: 2,
        usage: { unit: 'tasks', used: 4, limit: 30, resetsAt: '2026-12-13T00:00:00Z' },
      },
      expectedBudget: 0,
      expectedLegacy: false,
      expectedQuotas: {
        backgroundUsedToday: 0,
        backgroundDailyLimit: null,
        lightFilesUsed: 0,
        lightFilesLimit: null,
        imageGenAllowed: true,
        codeInterpreterAllowed: true,
      },
    },
    {
      name: 'Max 18,900',
      rpcStatus: {
        plan: 'max',
        isPaid: true,
        trial: false,
        trialEligible: false,
        billingMonths: 12,
        monthlyBudgetKrw: 18900,
        legacyProUpgradeAvailable: false,
        proUntil: '2027-12-05T00:00:00Z',
        cancelAtPeriodEnd: false,
        usagePeriod: 'month',
        maxSteps: 512,
        maxModelCalls: 1024,
        maxConcurrentTasks: 6,
        usage: { unit: 'krw', used: 2000, limit: 18900, resetsAt: '2027-01-05T00:00:00Z' },
      },
      expectedBudget: 18900,
      expectedLegacy: false,
      expectedQuotas: {
        backgroundUsedToday: 0,
        backgroundDailyLimit: null,
        lightFilesUsed: 0,
        lightFilesLimit: null,
        imageGenAllowed: true,
        codeInterpreterAllowed: true,
      },
    },
    {
      name: 'Free with 1 background task used today',
      rpcStatus: {
        plan: 'free',
        isPaid: false,
        trial: false,
        trialEligible: true,
        billingMonths: null,
        monthlyBudgetKrw: 0,
        legacyProUpgradeAvailable: false,
        quotas: {
          backgroundUsedToday: 1,
          backgroundDailyLimit: 1,
          lightFilesUsed: 0,
          lightFilesLimit: 1,
          imageGenAllowed: false,
          codeInterpreterAllowed: false,
        },
        proUntil: null,
        cancelAtPeriodEnd: false,
        usagePeriod: 'month',
        maxSteps: 30,
        maxModelCalls: 33,
        maxConcurrentTasks: 1,
        usage: { unit: 'tasks', used: 2, limit: 10, resetsAt: '2027-01-01T00:00:00Z' },
      },
      expectedBudget: 0,
      expectedLegacy: false,
      expectedQuotas: {
        backgroundUsedToday: 1,
        backgroundDailyLimit: 1,
        lightFilesUsed: 0,
        lightFilesLimit: 1,
        imageGenAllowed: false,
        codeInterpreterAllowed: false,
      },
    },
  ];

  for (const tc of cases) {
    const fakeFetch = async (url) => {
      const href = String(url);
      if (href.endsWith('/auth/v1/user')) {
        return Response.json({ id: USER_ID, email: 'status@example.com', identities: [{ provider: 'google' }] });
      }
      if (href.endsWith('/rest/v1/rpc/yogi_status')) {
        return Response.json(tc.rpcStatus);
      }
      throw new Error('Unexpected fetch: ' + href);
    };
    const handler = createHandler(makeEnv(), fakeFetch);
    const res = await handler(new Request('https://zozcmydtvlqinyvevigs.supabase.co/functions/v1/yogi-api', {
      method: 'POST',
      headers: { origin: EXT_ORIGIN, authorization: 'Bearer valid.jwt', 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'status' }),
    }));
    assert.equal(res.status, 200, tc.name);
    const data = await res.json();
    assert.equal(data.monthlyBudgetKrw, tc.expectedBudget, tc.name);
    assert.equal(data.legacyProUpgradeAvailable, tc.expectedLegacy, tc.name);
    assert.deepEqual(data.quotas, tc.expectedQuotas, tc.name);
  }
});

test('v2.4 check_feature_quota enforces Free limits with 402 paywall_required and allows Pro/Max unlimited', async () => {
  let currentPlan = 'free';
  let bgUsed = 0;
  let lightFilesUsed = 0;
  const rpcCalls = [];

  const fakeFetch = async (url, init) => {
    const href = String(url);
    if (href.endsWith('/auth/v1/user')) {
      return Response.json({ id: USER_ID, email: 'quota@example.com', identities: [{ provider: 'google' }] });
    }
    if (href.endsWith('/rest/v1/rpc/yogi_consume_feature_quota')) {
      const args = JSON.parse(init.body);
      rpcCalls.push(args);
      const { p_feature: feat, p_consume: consume } = args;
      if (currentPlan === 'pro' || currentPlan === 'max') {
        return Response.json({ allowed: true, plan: currentPlan, feature: feat, reason: null, used: 0, limit: null });
      }
      if (feat === 'background_task') {
        if (bgUsed >= 1) {
          return Response.json({ allowed: false, plan: 'free', feature: feat, reason: 'background_daily_limit', used: bgUsed, limit: 1 });
        }
        if (consume) bgUsed += 1;
        return Response.json({ allowed: true, plan: 'free', feature: feat, reason: null, used: bgUsed, limit: 1 });
      }
      if (feat === 'light_file') {
        if (lightFilesUsed >= 1) {
          return Response.json({ allowed: false, plan: 'free', feature: feat, reason: 'free_light_file_limit', used: lightFilesUsed, limit: 1 });
        }
        if (consume) lightFilesUsed += 1;
        return Response.json({ allowed: true, plan: 'free', feature: feat, reason: null, used: lightFilesUsed, limit: 1 });
      }
      return Response.json({ allowed: false, plan: 'free', feature: feat, reason: 'pro_feature_required', used: 0, limit: 0 });
    }
    throw new Error('Unexpected fetch: ' + href);
  };

  const handler = createHandler(makeEnv(), fakeFetch);
  const callQuota = (body) => handler(new Request('https://zozcmydtvlqinyvevigs.supabase.co/functions/v1/yogi-api', {
    method: 'POST',
    headers: { origin: EXT_ORIGIN, authorization: 'Bearer valid.jwt', 'content-type': 'application/json' },
    body: JSON.stringify({ action: 'check_feature_quota', ...body }),
  }));

  // Dry-run check does not consume
  const dryRes = await callQuota({ feature: 'background_task', consume: false });
  assert.equal(dryRes.status, 200);
  assert.equal(rpcCalls.at(-1).p_consume, false);
  assert.equal((await dryRes.json()).used, 0);

  // Free 1st background_task allowed, 2nd -> 402 paywall_required
  const bg1 = await callQuota({ feature: 'background_task' });
  assert.equal(bg1.status, 200);
  assert.deepEqual(await bg1.json(), { allowed: true, feature: 'background_task', plan: 'free', used: 1, limit: 1 });

  const bg2 = await callQuota({ feature: 'background_task' });
  assert.equal(bg2.status, 402);
  const bg2Body = await bg2.json();
  assert.equal(bg2Body.code, 'paywall_required');
  assert.equal(bg2Body.feature, 'background_task');
  assert.equal(bg2Body.plan, 'free');
  assert.equal(bg2Body.requiresUpgrade, true);
  assert.equal(bg2Body.reason, 'background_daily_limit');
  assert.equal(bg2Body.used, 1);
  assert.equal(bg2Body.limit, 1);

  // Free 1st light_file allowed, 2nd -> 402 paywall_required
  const lf1 = await callQuota({ feature: 'light_file' });
  assert.equal(lf1.status, 200);
  assert.equal((await lf1.json()).used, 1);

  const lf2 = await callQuota({ feature: 'light_file' });
  assert.equal(lf2.status, 402);
  const lf2Body = await lf2.json();
  assert.equal(lf2Body.code, 'paywall_required');
  assert.equal(lf2Body.reason, 'free_light_file_limit');
  assert.equal(lf2Body.requiresUpgrade, true);

  // Free 1st rich_file & 1st image_generation -> immediate 402 paywall_required
  for (const feat of ['rich_file', 'image_generation']) {
    const blocked = await callQuota({ feature: feat });
    assert.equal(blocked.status, 402);
    const body = await blocked.json();
    assert.equal(body.code, 'paywall_required');
    assert.equal(body.feature, feat);
    assert.equal(body.plan, 'free');
    assert.equal(body.requiresUpgrade, true);
    assert.equal(body.reason, 'pro_feature_required');
    assert.equal(body.limit, 0);
  }

  // Invalid feature -> 400
  const badFeat = await callQuota({ feature: 'scheduled_cron' });
  assert.equal(badFeat.status, 400);

  // Pro & Max allowed unlimited across all 4 features
  for (const paidPlan of ['pro', 'max']) {
    currentPlan = paidPlan;
    for (const feat of ['background_task', 'light_file', 'rich_file', 'image_generation']) {
      const ok = await callQuota({ feature: feat });
      assert.equal(ok.status, 200);
      const data = await ok.json();
      assert.equal(data.allowed, true);
      assert.equal(data.plan, paidPlan);
      assert.equal(data.limit, null);
    }
  }
});

test('v2.4 generate_image blocks Free with 402, calls OpenAI /v1/images/generations for Pro, settles KRW, supports URL fallback, and rolls back on 5xx', async () => {
  // Cost helpers + env override validation
  assert.equal(resolveImageGenCostMicro(makeEnv()), 60_000_000);
  assert.equal(resolveImageGenCostMicro(makeEnv({ YOGI_IMAGE_GEN_KRW: '75' })), 75_000_000);
  assert.equal(resolveImageGenCostMicro(makeEnv({ YOGI_IMAGE_GEN_KRW: 'invalid' })), V24_MEDIA_PRICING.IMAGE_GEN_MICRO_KRW);
  assert.equal(resolveOpenAIConfig(makeEnv(), 'pro').imageModel, 'gpt-image-1');
  assert.equal(resolveOpenAIConfig(makeEnv({ YOGI_IMAGE_MODEL: 'gpt-image-1.5' }), 'pro').imageModel, 'gpt-image-1.5');

  // 1. Free user blocked with 402 before OpenAI or reservation
  let openAiCalled = false;
  const freeHandler = createHandler(makeEnv(), async (url) => {
    const href = String(url);
    if (href.endsWith('/auth/v1/user')) {
      return Response.json({ id: USER_ID, email: 'free@example.com', identities: [{ provider: 'google' }] });
    }
    if (href.endsWith('/rest/v1/rpc/yogi_consume_feature_quota')) {
      return Response.json({ allowed: false, plan: 'free', feature: 'image_generation', reason: 'pro_feature_required', used: 0, limit: 0 });
    }
    openAiCalled = true;
    throw new Error('Must not call ' + href);
  });
  const freeRes = await freeHandler(new Request('https://zozcmydtvlqinyvevigs.supabase.co/functions/v1/yogi-api', {
    method: 'POST',
    headers: { origin: EXT_ORIGIN, authorization: 'Bearer valid.jwt', 'content-type': 'application/json' },
    body: JSON.stringify({ action: 'generate_image', prompt: '귀여운 보라색 요기 캐릭터' }),
  }));
  assert.equal(freeRes.status, 402);
  const freeBody = await freeRes.json();
  assert.equal(freeBody.code, 'paywall_required');
  assert.equal(freeBody.feature, 'image_generation');
  assert.equal(freeBody.requiresUpgrade, true);
  assert.equal(openAiCalled, false);

  // 2. Pro user generates image via OpenAI /v1/images/generations, reserves & settles exact KRW cost
  const rpcCalls = [];
  let capturedImagePayload = null;
  const fakePngB64 = Buffer.from('fake-png-bytes-yogi-v24').toString('base64');
  const proHandler = createHandler(makeEnv(), async (url, init) => {
    const href = String(url);
    if (href.endsWith('/auth/v1/user')) {
      return Response.json({ id: USER_ID, email: 'pro@example.com', identities: [{ provider: 'google' }] });
    }
    if (href.includes('/rest/v1/rpc/')) {
      const fn = href.split('/rest/v1/rpc/')[1];
      const args = JSON.parse(init.body);
      rpcCalls.push({ fn, args });
      if (fn === 'yogi_consume_feature_quota') {
        return Response.json({ allowed: true, plan: 'pro', feature: 'image_generation', reason: null, used: 0, limit: null });
      }
      if (fn === 'yogi_reserve_step') {
        return Response.json({ allowed: true, plan: 'pro', unit: 'krw', reservedMicroKrw: args.p_reserve_micro_krw });
      }
      return Response.json(true);
    }
    if (href === 'https://api.openai.com/v1/images/generations') {
      capturedImagePayload = JSON.parse(init.body);
      return Response.json({
        created: 1733443200,
        data: [{ b64_json: fakePngB64, revised_prompt: 'A cute purple Yogi cursor mascot' }],
        usage: { total_tokens: 1200, input_tokens: 40, output_tokens: 1160 },
      });
    }
    throw new Error('Unexpected fetch: ' + href);
  });

  const proRes = await proHandler(new Request('https://zozcmydtvlqinyvevigs.supabase.co/functions/v1/yogi-api', {
    method: 'POST',
    headers: { origin: EXT_ORIGIN, authorization: 'Bearer valid.jwt', 'content-type': 'application/json' },
    body: JSON.stringify({
      action: 'generate_image',
      taskId: TASK_ID,
      observationId: OBS_ID,
      prompt: '귀여운 보라색 요기 캐릭터',
      size: '1536x1024',
      quality: 'medium',
    }),
  }));
  assert.equal(proRes.status, 200);
  const proData = await proRes.json();
  assert.equal(capturedImagePayload.model, 'gpt-image-1');
  assert.equal(capturedImagePayload.size, '1536x1024');
  assert.equal(capturedImagePayload.quality, 'medium');
  assert.equal(capturedImagePayload.n, 1);
  assert.equal(proData.imageDataUrl, `data:image/png;base64,${fakePngB64}`);
  assert.equal(proData.revisedPrompt, 'A cute purple Yogi cursor mascot');
  assert.equal(proData.mimeType, 'image/png');
  assert.match(proData.filename, /^yogi-image-\d+\.png$/);
  assert.deepEqual(rpcCalls.map((c) => c.fn), ['yogi_consume_feature_quota', 'yogi_reserve_step', 'yogi_settle_step']);
  assert.equal(rpcCalls[1].args.p_reserve_micro_krw, 60_000_000);
  assert.equal(rpcCalls[2].args.p_actual_micro_krw, 60_000_000);

  // 3. Direct runImageGeneration supports OpenAI CDN URL fallback & rejects non-OpenAI hosts
  const urlRes = await runImageGeneration({
    config: { apiKey: 'sk-test', baseUrl: 'https://api.openai.com/v1', imageModel: 'gpt-image-1' },
    prompt: 'minimalist icon',
    send: async (url) => {
      const href = String(url);
      if (href === 'https://api.openai.com/v1/images/generations') {
        return Response.json({ data: [{ url: 'https://oaidalleapiprodscus.blob.core.windows.net/private/img.png' }] });
      }
      if (href === 'https://oaidalleapiprodscus.blob.core.windows.net/private/img.png') {
        return new Response(Uint8Array.from([137, 80, 78, 71]), { headers: { 'content-type': 'image/png' } });
      }
      throw new Error('Unexpected URL: ' + href);
    },
  });
  assert.equal(urlRes.imageDataUrl, 'data:image/png;base64,iVBORw==');
  assert.equal(urlRes.mimeType, 'image/png');

  await assert.rejects(
    () => runImageGeneration({
      config: { apiKey: 'sk-test', baseUrl: 'https://api.openai.com/v1', imageModel: 'gpt-image-1' },
      prompt: 'ssrf check',
      send: async () => Response.json({ data: [{ url: 'https://evil.example/img.png' }] }),
    }),
    (err) => err.status === 502 && err.code === 'invalid'
  );

  await assert.rejects(
    () => runImageGeneration({
      config: { apiKey: 'sk-test', baseUrl: 'https://api.anthropic.com/v1', imageModel: 'gpt-image-1' },
      prompt: 'test',
      send: async () => { throw new Error('must not fetch'); },
    }),
    (err) => err.status === 503 && err.code === 'setup'
  );

  // 4. Verified OpenAI 5xx rolls back reservation exactly once
  const failRpcs = [];
  const errHandler = createHandler(makeEnv(), async (url, init) => {
    const href = String(url);
    if (href.endsWith('/auth/v1/user')) {
      return Response.json({ id: USER_ID, email: 'pro@example.com', identities: [{ provider: 'google' }] });
    }
    if (href.includes('/rest/v1/rpc/')) {
      const fn = href.split('/rest/v1/rpc/')[1];
      failRpcs.push(fn);
      if (fn === 'yogi_consume_feature_quota') return Response.json({ allowed: true, plan: 'pro', feature: 'image_generation', limit: null });
      if (fn === 'yogi_reserve_step') return Response.json({ allowed: true, plan: 'pro', unit: 'krw', reservedMicroKrw: 60_000_000 });
      return Response.json(true);
    }
    if (href === 'https://api.openai.com/v1/images/generations') {
      return new Response(JSON.stringify({ error: { type: 'server_error', message: 'upstream 502' } }), {
        status: 502,
        headers: { 'content-type': 'application/json' },
      });
    }
    throw new Error('Unexpected fetch: ' + href);
  });
  const errRes = await errHandler(new Request('https://zozcmydtvlqinyvevigs.supabase.co/functions/v1/yogi-api', {
    method: 'POST',
    headers: { origin: EXT_ORIGIN, authorization: 'Bearer valid.jwt', 'content-type': 'application/json' },
    body: JSON.stringify({ action: 'generate_image', prompt: 'fail test' }),
  }));
  assert.equal(errRes.status, 502);
  assert.deepEqual(failRpcs, ['yogi_consume_feature_quota', 'yogi_reserve_step', 'yogi_rollback_step']);
});

test('v2.4 code_interpreter blocks Free with 402, fetches container files with 8MB guard, and settles tokens + session fee with zero overage', async () => {
  assert.equal(resolveCodeInterpreterSessionMicro(makeEnv()), 45_000_000);
  assert.equal(resolveCodeInterpreterSessionMicro(makeEnv({ YOGI_CODE_INTERPRETER_KRW: '55' })), 55_000_000);
  assert.equal(MAX_CONTAINER_FILE_BYTES, 8 * 1024 * 1024);

  // 1. Free blocked with 402 paywall_required
  const freeHandler = createHandler(makeEnv(), async (url) => {
    const href = String(url);
    if (href.endsWith('/auth/v1/user')) {
      return Response.json({ id: USER_ID, email: 'free@example.com', identities: [{ provider: 'google' }] });
    }
    if (href.endsWith('/rest/v1/rpc/yogi_consume_feature_quota')) {
      return Response.json({ allowed: false, plan: 'free', feature: 'rich_file', reason: 'pro_feature_required', used: 0, limit: 0 });
    }
    throw new Error('Unexpected fetch: ' + href);
  });
  const freeRes = await freeHandler(new Request('https://zozcmydtvlqinyvevigs.supabase.co/functions/v1/yogi-api', {
    method: 'POST',
    headers: { origin: EXT_ORIGIN, authorization: 'Bearer valid.jwt', 'content-type': 'application/json' },
    body: JSON.stringify({ action: 'code_interpreter', task: '매출 엑셀 만들어줘', outputFormat: 'xlsx' }),
  }));
  assert.equal(freeRes.status, 402);
  const freeErr = await freeRes.json();
  assert.equal(freeErr.code, 'paywall_required');
  assert.equal(freeErr.feature, 'rich_file');
  assert.equal(freeErr.requiresUpgrade, true);

  // 2. Pro executes Responses API code_interpreter, downloads container file, settles tokens + 45 KRW session fee
  const rpcCalls = [];
  let capturedBody = null;
  let capturedContainerAuth = null;
  const fakeXlsxBytes = Uint8Array.from([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00, 0x00, 0x00]);
  const proHandler = createHandler(makeEnv(), async (url, init) => {
    const href = String(url);
    if (href.endsWith('/auth/v1/user')) {
      return Response.json({ id: USER_ID, email: 'pro@example.com', identities: [{ provider: 'google' }] });
    }
    if (href.includes('/rest/v1/rpc/')) {
      const fn = href.split('/rest/v1/rpc/')[1];
      const args = JSON.parse(init.body);
      rpcCalls.push({ fn, args });
      if (fn === 'yogi_consume_feature_quota') return Response.json({ allowed: true, plan: 'pro', feature: 'rich_file', limit: null });
      if (fn === 'yogi_reserve_step') return Response.json({ allowed: true, plan: 'pro', unit: 'krw', reservedMicroKrw: args.p_reserve_micro_krw });
      return Response.json(true);
    }
    if (href === 'https://api.openai.com/v1/responses') {
      capturedBody = JSON.parse(init.body);
      return Response.json({
        id: 'resp_ci_1',
        status: 'completed',
        model: 'gpt-6.2-sol',
        usage: { input_tokens: 1000, input_tokens_details: { cached_tokens: 0 }, output_tokens: 500 },
        output: [
          { type: 'code_interpreter_call', id: 'ci_1', container_id: 'cntr_abc123', status: 'completed' },
          {
            type: 'message',
            role: 'assistant',
            content: [
              {
                type: 'output_text',
                text: '월별 매출 비교 엑셀 파일(sales-report.xlsx)을 완성했어요.',
                annotations: [
                  {
                    type: 'container_file_citation',
                    container_id: 'cntr_abc123',
                    file_id: 'cfile_xyz789',
                    filename: 'sales-report.xlsx',
                  },
                ],
              },
            ],
          },
        ],
      });
    }
    if (href === 'https://api.openai.com/v1/containers/cntr_abc123/files/cfile_xyz789/content') {
      capturedContainerAuth = init.headers?.authorization;
      return new Response(fakeXlsxBytes, {
        status: 200,
        headers: { 'content-type': 'application/octet-stream' },
      });
    }
    throw new Error('Unexpected fetch: ' + href);
  });

  const proRes = await proHandler(new Request('https://zozcmydtvlqinyvevigs.supabase.co/functions/v1/yogi-api', {
    method: 'POST',
    headers: { origin: EXT_ORIGIN, authorization: 'Bearer valid.jwt', 'content-type': 'application/json' },
    body: JSON.stringify({
      action: 'code_interpreter',
      task: '월별 매출 비교 엑셀 표 만들어줘',
      outputFormat: 'xlsx',
      dataSummary: '1월: 100만원, 2월: 150만원',
      locale: 'ko',
    }),
  }));
  assert.equal(proRes.status, 200);
  const proData = await proRes.json();
  assert.deepEqual(capturedBody.tools, [{ type: 'code_interpreter', container: { type: 'auto' } }]);
  assert.equal(capturedContainerAuth, 'Bearer sk-test-openai-only-key');
  assert.match(proData.summary, /sales-report\.xlsx/);
  assert.equal(proData.files.length, 1);
  assert.equal(proData.files[0].filename, 'sales-report.xlsx');
  assert.equal(proData.files[0].mimeType, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  assert.equal(proData.files[0].sizeBytes, fakeXlsxBytes.byteLength);
  assert.equal(proData.files[0].base64, Buffer.from(fakeXlsxBytes).toString('base64'));
  // Token cost: 1000*2800 + 500*14000 = 2,800,000 + 7,000,000 = 9,800,000 + session 45,000,000 = 54,800,000
  assert.equal(rpcCalls[2].fn, 'yogi_settle_step');
  assert.equal(rpcCalls[2].args.p_actual_micro_krw, 54_800_000);

  // 3. Zero-overage settlement cap when reservedMicroKrw is tighter than actual token + session cost
  const tightRpcs = [];
  const tightHandler = createHandler(makeEnv(), async (url, init) => {
    const href = String(url);
    if (href.endsWith('/auth/v1/user')) {
      return Response.json({ id: USER_ID, email: 'tight@example.com', identities: [{ provider: 'google' }] });
    }
    if (href.includes('/rest/v1/rpc/')) {
      const fn = href.split('/rest/v1/rpc/')[1];
      const args = JSON.parse(init.body);
      tightRpcs.push({ fn, args });
      if (fn === 'yogi_consume_feature_quota') return Response.json({ allowed: true, plan: 'pro', feature: 'rich_file', limit: null });
      if (fn === 'yogi_reserve_step') return Response.json({ allowed: true, plan: 'pro', unit: 'krw', reservedMicroKrw: 52_500_000 });
      return Response.json(true);
    }
    if (href === 'https://api.openai.com/v1/responses') {
      return Response.json({
        id: 'resp_ci_tight',
        status: 'completed',
        usage: { input_tokens: 1000, input_tokens_details: { cached_tokens: 0 }, output_tokens: 500 },
        output: [{ type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'Done' }] }],
      });
    }
    throw new Error('Unexpected fetch: ' + href);
  });
  const tightRes = await tightHandler(new Request('https://zozcmydtvlqinyvevigs.supabase.co/functions/v1/yogi-api', {
    method: 'POST',
    headers: { origin: EXT_ORIGIN, authorization: 'Bearer valid.jwt', 'content-type': 'application/json' },
    body: JSON.stringify({ action: 'code_interpreter', task: 'CSV 생성', outputFormat: 'csv' }),
  }));
  assert.equal(tightRes.status, 200);
  const settledTight = tightRpcs.find((c) => c.fn === 'yogi_settle_step');
  assert.equal(settledTight.args.p_actual_micro_krw, 52_500_000, 'Settlement must cap at reservedMicroKrw for zero overage');

  // 4. Container file > 8MB triggers 413 size guard
  await assert.rejects(
    () => runCodeInterpreter({
      config: { apiKey: 'sk-test', baseUrl: 'https://api.openai.com/v1', model: 'gpt-6.2-sol' },
      task: 'huge chart',
      outputFormat: 'png',
      send: async (url) => {
        const href = String(url);
        if (href === 'https://api.openai.com/v1/responses') {
          return Response.json({
            id: 'resp_big',
            status: 'completed',
            output: [{
              type: 'message',
              role: 'assistant',
              content: [{
                type: 'output_text',
                text: 'created',
                annotations: [{ type: 'container_file_citation', container_id: 'cntr_big', file_id: 'cfile_big', filename: 'huge.png' }],
              }],
            }],
          });
        }
        if (href === 'https://api.openai.com/v1/containers/cntr_big/files/cfile_big/content') {
          return new Response(new Uint8Array(16), {
            status: 200,
            headers: { 'content-length': String(MAX_CONTAINER_FILE_BYTES + 1) },
          });
        }
        throw new Error('Unexpected URL: ' + href);
      },
    }),
    (err) => err.status === 413 && err.code === 'file_too_large'
  );

  // 5. Verified OpenAI 5xx on code_interpreter rolls back reservation cleanly
  const ciFailRpcs = [];
  const ciErrHandler = createHandler(makeEnv(), async (url) => {
    const href = String(url);
    if (href.endsWith('/auth/v1/user')) {
      return Response.json({ id: USER_ID, email: 'pro@example.com', identities: [{ provider: 'google' }] });
    }
    if (href.includes('/rest/v1/rpc/')) {
      const fn = href.split('/rest/v1/rpc/')[1];
      ciFailRpcs.push(fn);
      if (fn === 'yogi_consume_feature_quota') return Response.json({ allowed: true, plan: 'pro', feature: 'rich_file', limit: null });
      if (fn === 'yogi_reserve_step') return Response.json({ allowed: true, plan: 'pro', unit: 'krw', reservedMicroKrw: 100_000_000 });
      return Response.json(true);
    }
    if (href === 'https://api.openai.com/v1/responses') {
      return new Response(JSON.stringify({ error: { type: 'server_error', message: 'code interpreter 503' } }), {
        status: 503,
        headers: { 'content-type': 'application/json' },
      });
    }
    throw new Error('Unexpected fetch: ' + href);
  });
  const ciErrRes = await ciErrHandler(new Request('https://zozcmydtvlqinyvevigs.supabase.co/functions/v1/yogi-api', {
    method: 'POST',
    headers: { origin: EXT_ORIGIN, authorization: 'Bearer valid.jwt', 'content-type': 'application/json' },
    body: JSON.stringify({ action: 'code_interpreter', task: 'PDF 생성', outputFormat: 'pdf' }),
  }));
  assert.equal(ciErrRes.status, 502);
  assert.deepEqual(ciFailRpcs, ['yogi_consume_feature_quota', 'yogi_reserve_step', 'yogi_rollback_step']);
});

test('v2.4 tools.mjs defines create_file, generate_rich_file, generate_image schemas and forwards teammate role & instructions', async () => {
  const createFileTool = AGENT_TOOLS.find((t) => t.name === 'create_file');
  assert.ok(createFileTool);
  assert.deepEqual(createFileTool.parameters.properties.format.enum, ['md', 'csv', 'txt', 'json', 'html', 'svg']);
  assert.deepEqual(createFileTool.parameters.required, ['filename', 'format', 'content', 'reason']);

  const richFileTool = AGENT_TOOLS.find((t) => t.name === 'generate_rich_file');
  assert.ok(richFileTool);
  assert.deepEqual(richFileTool.parameters.properties.outputFormat.enum, ['xlsx', 'docx', 'pdf', 'png', 'csv']);
  assert.ok(richFileTool.parameters.properties.dataSummary);
  assert.ok(richFileTool.parameters.required.includes('task'));
  assert.ok(richFileTool.parameters.required.includes('outputFormat'));
  assert.ok(richFileTool.parameters.required.includes('reason'));

  const genImgTool = AGENT_TOOLS.find((t) => t.name === 'generate_image');
  assert.ok(genImgTool);
  assert.deepEqual(genImgTool.parameters.properties.size.enum, ['1024x1024', '1536x1024', '1024x1536']);
  assert.ok(genImgTool.parameters.required.includes('prompt'));
  assert.ok(genImgTool.parameters.required.includes('reason'));

  for (const locale of ['ko', 'en']) {
    const prompt = buildAgentInstructions(locale, 'auto', {
      name: '리서치 요기',
      persona: 'concise_pro',
      role: '웹 조사 및 표 정리',
      instructions: '항상 출처 링크와 비교 표를 포함하세요.',
    });
    assert.match(prompt, /create_file/);
    assert.match(prompt, /generate_rich_file/);
    assert.match(prompt, /generate_image/);
    assert.match(prompt, /웹 조사 및 표 정리/);
    assert.match(prompt, /항상 출처 링크와 비교 표를 포함하세요/);
  }

  // End-to-end handler sanitizeCharacter forwards trimmed role (<=80) & instructions (<=300) into OpenAI call
  let capturedRequest = null;
  const handler = createHandler(makeEnv(), async (url, init) => {
    const href = String(url);
    if (href.endsWith('/auth/v1/user')) {
      return Response.json({ id: USER_ID, email: 'tm@example.com', identities: [{ provider: 'google' }] });
    }
    if (href.includes('/rest/v1/rpc/')) {
      const fn = href.split('/rest/v1/rpc/')[1];
      if (fn === 'yogi_reserve_step') return Response.json({ allowed: true, plan: 'pro', unit: 'krw', reservedMicroKrw: 4_500_000_000, maxSteps: 256, maxModelCalls: 515 });
      if (fn === 'yogi_bound_step') return Response.json({ allowed: true, reservedMicroKrw: JSON.parse(init.body).p_bound_micro_krw });
      return Response.json(true);
    }
    if (href === 'https://api.openai.com/v1/responses') {
      capturedRequest = JSON.parse(init.body);
      return Response.json({
        id: 'resp_tm_1',
        status: 'completed',
        usage: { input_tokens: 900, input_tokens_details: { cached_tokens: 0 }, output_tokens: 60 },
        output: [{ type: 'function_call', call_id: 'c_tm', name: 'create_file', arguments: JSON.stringify({ filename: 'notes.md', format: 'md', content: '# Hi', reason: '노트 저장' }) }],
      });
    }
    throw new Error('Unexpected fetch: ' + href);
  });

  const res = await handler(new Request('https://zozcmydtvlqinyvevigs.supabase.co/functions/v1/yogi-api', {
    method: 'POST',
    headers: { origin: EXT_ORIGIN, authorization: 'Bearer valid.jwt', 'content-type': 'application/json' },
    body: JSON.stringify({
      action: 'agent_step',
      taskId: TASK_ID,
      observationId: OBS_ID,
      observation: {
        goal: '조사 결과 마크다운으로 저장해줘',
        locale: 'ko',
        mode: 'auto',
        elements: [],
        character: {
          name: '리서치 요기',
          persona: 'concise_pro',
          role: '  웹 리서치 전문가 ' + 'R'.repeat(90),
          instructions: '  핵심만 정리하고\n출처를 꼭 붙여 주세요. ' + 'I'.repeat(320),
        },
      },
    }),
  }));
  assert.equal(res.status, 200);
  const resData = await res.json();
  assert.equal(resData.action.tool, 'create_file');
  const forwardedObs = JSON.parse(capturedRequest.input[0].content[0].text);
  assert.equal(forwardedObs.character.role.length, 80);
  assert.equal(forwardedObs.character.instructions.length, 300);
  assert.ok(!forwardedObs.character.instructions.includes('\n'));
  // v2.10: Teammate role & instructions live in dynamic turn context AFTER the static cached prefix
  const dynamicBlock = capturedRequest.input[0].content[1]?.text || '';
  assert.match(dynamicBlock, /Teammate role: 웹 리서치 전문가/);
  assert.match(dynamicBlock, /Teammate instructions/);
  assert.doesNotMatch(capturedRequest.instructions, /Teammate role:/, 'Static instructions prefix must stay character-agnostic for prompt caching');
});

test('v2.4 migration 0004 & Polar webhook edge cases (discounted renewal metadata, uncanceled, checkout success_url)', async () => {
  const sql4 = fs.readFileSync(
    path.join(__dirname, '../migrations/202612060004_yogi_v2_4_bg_media_quotas.sql'),
    'utf8'
  );
  assert.match(sql4, /alter table yogi\.user_profiles/i);
  assert.match(sql4, /add column if not exists bg_day_key text/i);
  assert.match(sql4, /add column if not exists bg_day_count integer not null default 0/i);
  assert.match(sql4, /add column if not exists free_files_created integer not null default 0/i);
  assert.match(sql4, /yogi\.consume_feature_quota/i);
  assert.match(sql4, /public\.yogi_consume_feature_quota/i);
  assert.match(sql4, /to service_role/i);
  assert.match(sql4, /'monthlyBudgetKrw'/);
  assert.match(sql4, /'legacyProUpgradeAvailable'/);
  assert.match(sql4, /'quotas'/);
  assert.match(sql4, /'backgroundUsedToday'/);
  assert.match(sql4, /'backgroundDailyLimit'/);
  assert.match(sql4, /'lightFilesUsed'/);
  assert.match(sql4, /'lightFilesLimit'/);
  assert.match(sql4, /'imageGenAllowed'/);
  assert.match(sql4, /'codeInterpreterAllowed'/);
  assert.match(sql4, /'background_daily_limit'/);
  assert.match(sql4, /'free_light_file_limit'/);
  assert.match(sql4, /'pro_feature_required'/);
  assert.doesNotMatch(sql4, /create table[^;]*(routine|schedule)/i);
  assert.doesNotMatch(sql4, /\b(cron|alarms)\b/i);

  // Polar webhook: discounted renewal order.paid inherits subscription.metadata & shares subscription merchantUid; subscription.uncanceled clears cancel flag
  const secret = 'polar_whs_v24_test_secret';
  const nowSec = Math.floor(Date.now() / 1000);
  const applied = [];
  const webhook = createPolarWebhook({
    env: makeEnv({
      POLAR_WEBHOOK_SECRET: secret,
      POLAR_PRO_MONTHLY_PRODUCT_ID: 'prod_polar_pro_m',
      POLAR_PRO_ANNUAL_PRODUCT_ID: 'prod_polar_pro_y',
      POLAR_MAX_MONTHLY_PRODUCT_ID: 'prod_polar_max_m',
      POLAR_MAX_ANNUAL_PRODUCT_ID: 'prod_polar_max_y',
    }),
    apply: async (args) => {
      applied.push(args);
      return 'applied';
    },
    now: () => nowSec * 1000,
  });

  const sign = (id, body) => 'v1,' + crypto.createHmac('sha256', secret).update(`${id}.${nowSec}.${body}`).digest('base64');

  const renewalOrder = JSON.stringify({
    type: 'order.paid',
    timestamp: '2026-12-06T12:00:00Z',
    data: {
      id: 'ord_discounted_001',
      subscription_id: 'sub_polar_777',
      product_id: 'prod_polar_pro_m',
      total_amount: 639, // 20% exit-intent discount off $7.99
      metadata: {},
      subscription: {
        id: 'sub_polar_777',
        current_period_start: '2026-12-06T12:00:00Z',
        current_period_end: '2027-01-06T12:00:00Z',
        metadata: { yogi_order_ref: ORDER_REF, yogi_user_id: USER_ID },
        customer: { email: 'exitoffer@example.com', external_id: USER_ID },
      },
    },
  });
  const ordRes = await webhook(new Request('https://example.com/polar-webhook', {
    method: 'POST',
    headers: { 'webhook-id': 'msg_ord_1', 'webhook-timestamp': String(nowSec), 'webhook-signature': sign('msg_ord_1', renewalOrder) },
    body: renewalOrder,
  }));
  assert.equal(ordRes.status, 204);
  assert.equal(applied[0].p_ref, ORDER_REF);
  assert.equal(applied[0].p_user_id, USER_ID);
  assert.equal(applied[0].p_price_minor, 639);
  assert.equal(applied[0].p_monthly_budget_krw, 8900);
  assert.ok(applied[0].p_price_krw >= applied[0].p_monthly_budget_krw);
  assert.equal(applied[0].p_merchant_uid, 'polar_sub_sub_polar_777_2026-12-06');

  const uncancelPayload = JSON.stringify({
    type: 'subscription.uncanceled',
    timestamp: '2026-12-06T13:00:00Z',
    data: {
      id: 'sub_polar_777',
      product_id: 'prod_polar_pro_m',
      cancel_at_period_end: false,
      current_period_start: '2026-12-06T12:00:00Z',
      current_period_end: '2027-01-06T12:00:00Z',
      customer: { email: 'exitoffer@example.com', external_id: USER_ID },
    },
  });
  const uncRes = await webhook(new Request('https://example.com/polar-webhook', {
    method: 'POST',
    headers: { 'webhook-id': 'msg_unc_1', 'webhook-timestamp': String(nowSec), 'webhook-signature': sign('msg_unc_1', uncancelPayload) },
    body: uncancelPayload,
  }));
  assert.equal(uncRes.status, 204);
  assert.equal(applied[1].p_kind, 'updated');
  assert.equal(applied[1].p_cancel_at_period_end, false);

  // Verify Polar checkout success_url contract & exit discount_id
  let capturedCheckoutPayload = null;
  const polarEnv = makeEnv({
    POLAR_ACCESS_TOKEN: 'polar_oat_v24',
    POLAR_WEBHOOK_SECRET: secret,
    POLAR_PRO_MONTHLY_PRODUCT_ID: 'prod_polar_pro_m',
    POLAR_EXIT_DISCOUNT_ID: 'disc_exit_20pct',
  });
  const polarHandler = createHandler(polarEnv, async (url, init) => {
    const href = String(url);
    if (href.endsWith('/auth/v1/user')) {
      return Response.json({ id: USER_ID, email: 'global@example.com', identities: [{ provider: 'google' }] });
    }
    if (href.endsWith('/rest/v1/rpc/yogi_create_checkout')) {
      return Response.json({ ref: ORDER_REF });
    }
    if (href === 'https://api.polar.sh/v1/checkouts/') {
      capturedCheckoutPayload = JSON.parse(init.body);
      return Response.json({ id: 'chk_v24', url: 'https://buy.polar.sh/polar_cl_v24' });
    }
    throw new Error('Unexpected fetch: ' + href);
  });
  const chkRes = await polarHandler(new Request('https://zozcmydtvlqinyvevigs.supabase.co/functions/v1/yogi-api', {
    method: 'POST',
    headers: { origin: EXT_ORIGIN, authorization: 'Bearer valid.jwt', 'content-type': 'application/json' },
    body: JSON.stringify({ action: 'checkout', tier: 'pro', months: 1, currency: 'USD', applyExitOffer: true }),
  }));
  assert.equal(chkRes.status, 200);
  assert.equal(capturedCheckoutPayload.success_url, 'https://yogi-yogi.vercel.app/?checkout=success&checkout_id={CHECKOUT_ID}');
  assert.equal(capturedCheckoutPayload.discount_id, 'disc_exit_20pct');
});

test('v2.5 billing_portal handles unauthenticated (401), free (404), Polar (subscription/external/email/fallback), and Groble (custom & default)', async () => {
  const baseEnv = makeEnv({
    POLAR_ACCESS_TOKEN: 'polar_oat_v25_portal',
    POLAR_WEBHOOK_SECRET: 'polar_whs_v25_portal',
  });
  const callPortal = (handler, authHeader = 'Bearer valid.jwt') => handler(
    new Request('https://zozcmydtvlqinyvevigs.supabase.co/functions/v1/yogi-api', {
      method: 'POST',
      headers: {
        origin: EXT_ORIGIN,
        ...(authHeader ? { authorization: authHeader } : {}),
        'content-type': 'application/json',
      },
      body: JSON.stringify({ action: 'billing_portal' }),
    })
  );

  // 1. Unauthenticated -> 401 login
  const unauthHandler = createHandler(baseEnv, async (url) => {
    if (String(url).endsWith('/auth/v1/user')) {
      return new Response(JSON.stringify({ message: 'invalid token' }), { status: 401 });
    }
    throw new Error('Must not fetch ' + url);
  });
  const unauthRes = await callPortal(unauthHandler, '');
  assert.equal(unauthRes.status, 401);
  assert.equal((await unauthRes.json()).code, 'login');

  // 2. Free / unpaid (isPaid: false, including active trial) -> 404 no_subscription
  for (const trialFlag of [false, true]) {
    const freeHandler = createHandler(baseEnv, async (url) => {
      const href = String(url);
      if (href.endsWith('/auth/v1/user')) {
        return Response.json({ id: USER_ID, email: 'free@example.com', identities: [{ provider: 'google' }] });
      }
      if (href.endsWith('/rest/v1/rpc/yogi_status')) {
        return Response.json({ plan: trialFlag ? 'pro' : 'free', isPaid: false, trial: trialFlag, provider: null });
      }
      throw new Error('Unexpected fetch: ' + href);
    });
    const freeRes = await callPortal(freeHandler);
    assert.equal(freeRes.status, 404);
    assert.equal((await freeRes.json()).code, 'no_subscription');
  }

  // 3a. Polar subscriber via external_subscription_id (via yogi_status.externalSubscriptionId & entitlements lookup)
  {
    const polarCalls = [];
    const subHandler = createHandler(baseEnv, async (url, init) => {
      const href = String(url);
      if (href.endsWith('/auth/v1/user')) {
        return Response.json({ id: USER_ID, email: 'sub@example.com', identities: [{ provider: 'google' }] });
      }
      if (href.endsWith('/rest/v1/rpc/yogi_status')) {
        return Response.json({ plan: 'pro', isPaid: true, provider: 'polar', externalSubscriptionId: 'sub_polar_ext_1' });
      }
      if (href === 'https://api.polar.sh/v1/subscriptions/sub_polar_ext_1') {
        polarCalls.push('sub');
        return Response.json({ id: 'sub_polar_ext_1', customer_id: 'cust_from_sub' });
      }
      if (href === 'https://api.polar.sh/v1/customer-sessions') {
        polarCalls.push('session');
        assert.deepEqual(JSON.parse(init.body), { customer_id: 'cust_from_sub' });
        return Response.json({ customer_portal_url: 'https://polar.sh/portal/session_sub_1' });
      }
      throw new Error('Unexpected fetch: ' + href);
    });
    const res = await callPortal(subHandler);
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { url: 'https://polar.sh/portal/session_sub_1', provider: 'polar' });
    assert.deepEqual(polarCalls, ['sub', 'session']);

    // Also verify entitlements PostgREST lookup resolves external_subscription_id when omitted from yogi_status
    const entCalls = [];
    const entHandler = createHandler(baseEnv, async (url, init) => {
      const href = String(url);
      if (href.endsWith('/auth/v1/user')) {
        return Response.json({ id: USER_ID, email: 'ent@example.com', identities: [{ provider: 'google' }] });
      }
      if (href.endsWith('/rest/v1/rpc/yogi_status')) {
        return Response.json({ plan: 'max', isPaid: true, provider: 'polar' });
      }
      if (href.includes('/rest/v1/entitlements')) {
        entCalls.push(init.headers['Accept-Profile']);
        return Response.json([{ external_subscription_id: 'sub_from_entitlements' }]);
      }
      if (href === 'https://api.polar.sh/v1/subscriptions/sub_from_entitlements') {
        return Response.json({ id: 'sub_from_entitlements', customer: { id: 'cust_from_ent' } });
      }
      if (href === 'https://api.polar.sh/v1/customer-sessions') {
        assert.deepEqual(JSON.parse(init.body), { customer_id: 'cust_from_ent' });
        return Response.json({ customer_portal_url: 'https://polar.sh/portal/session_ent' });
      }
      throw new Error('Unexpected fetch: ' + href);
    });
    const entRes = await callPortal(entHandler);
    assert.equal(entRes.status, 200);
    assert.equal(entCalls[0], 'yogi');
    assert.deepEqual(await entRes.json(), { url: 'https://polar.sh/portal/session_ent', provider: 'polar' });
  }

  // 3b. Polar subscriber via /customers/external/{userId}
  {
    const extHandler = createHandler(baseEnv, async (url, init) => {
      const href = String(url);
      if (href.endsWith('/auth/v1/user')) {
        return Response.json({ id: USER_ID, email: 'extuser@example.com', identities: [{ provider: 'google' }] });
      }
      if (href.endsWith('/rest/v1/rpc/yogi_status')) {
        return Response.json({ plan: 'pro', isPaid: true, provider: 'polar' });
      }
      if (href.includes('/rest/v1/entitlements')) {
        return Response.json([]);
      }
      if (href === `https://api.polar.sh/v1/customers/external/${USER_ID}`) {
        return Response.json({ id: 'cust_external_1' });
      }
      if (href === 'https://api.polar.sh/v1/customer-sessions') {
        assert.deepEqual(JSON.parse(init.body), { customer_id: 'cust_external_1' });
        return Response.json({ customer_portal_url: 'https://polar.sh/portal/session_ext_1' });
      }
      throw new Error('Unexpected fetch: ' + href);
    });
    const res = await callPortal(extHandler);
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { url: 'https://polar.sh/portal/session_ext_1', provider: 'polar' });
  }

  // 3b-regression. Stale external_subscription_id (404 from /subscriptions/sub_stale) falls back to /customers/external/{userId} before email
  {
    const calls = [];
    const staleSubHandler = createHandler(baseEnv, async (url, init) => {
      const href = String(url);
      if (href.endsWith('/auth/v1/user')) {
        return Response.json({ id: USER_ID, email: 'stale@example.com', identities: [{ provider: 'google' }] });
      }
      if (href.endsWith('/rest/v1/rpc/yogi_status')) {
        return Response.json({ plan: 'pro', isPaid: true, provider: 'polar', externalSubscriptionId: 'sub_stale' });
      }
      if (href === 'https://api.polar.sh/v1/subscriptions/sub_stale') {
        calls.push('subscriptions/sub_stale');
        return new Response('Not Found', { status: 404 });
      }
      if (href === `https://api.polar.sh/v1/customers/external/${USER_ID}`) {
        calls.push('customers/external');
        return Response.json({ id: 'cust_after_stale_sub' });
      }
      if (href.includes('/customers/?email=')) {
        calls.push('customers/email');
        throw new Error('Must NOT fall back to email lookup when /customers/external/{userId} succeeds');
      }
      if (href === 'https://api.polar.sh/v1/customer-sessions') {
        calls.push('customer-sessions');
        assert.deepEqual(JSON.parse(init.body), { customer_id: 'cust_after_stale_sub' });
        return Response.json({ customer_portal_url: 'https://polar.sh/portal/session_stale_fallback' });
      }
      throw new Error('Unexpected fetch: ' + href);
    });
    const res = await callPortal(staleSubHandler);
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { url: 'https://polar.sh/portal/session_stale_fallback', provider: 'polar' });
    assert.deepEqual(calls, ['subscriptions/sub_stale', 'customers/external', 'customer-sessions']);
  }

  // 3c. Polar subscriber via /customers/?email=... when external ID lookup returns 404
  {
    const emailHandler = createHandler(baseEnv, async (url, init) => {
      const href = String(url);
      if (href.endsWith('/auth/v1/user')) {
        return Response.json({ id: USER_ID, email: 'lookup+polar@example.com', identities: [{ provider: 'google' }] });
      }
      if (href.endsWith('/rest/v1/rpc/yogi_status')) {
        return Response.json({ plan: 'pro', isPaid: true, provider: 'polar' });
      }
      if (href.includes('/rest/v1/entitlements')) {
        return Response.json([]);
      }
      if (href === `https://api.polar.sh/v1/customers/external/${USER_ID}`) {
        return new Response('Not Found', { status: 404 });
      }
      if (href === `https://api.polar.sh/v1/customers/?email=${encodeURIComponent('lookup+polar@example.com')}`) {
        return Response.json({ items: [{ id: 'cust_by_email_1' }] });
      }
      if (href === 'https://api.polar.sh/v1/customer-sessions') {
        assert.deepEqual(JSON.parse(init.body), { customer_id: 'cust_by_email_1' });
        return Response.json({ customer_portal_url: 'https://polar.sh/portal/session_email_1' });
      }
      throw new Error('Unexpected fetch: ' + href);
    });
    const res = await callPortal(emailHandler);
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { url: 'https://polar.sh/portal/session_email_1', provider: 'polar' });
  }

  // 3d. Polar fallback URL when customer lookup yields no match or /customer-sessions fails
  {
    const fallbackHandler = createHandler(baseEnv, async (url) => {
      const href = String(url);
      if (href.endsWith('/auth/v1/user')) {
        return Response.json({ id: USER_ID, email: 'missing@example.com', identities: [{ provider: 'google' }] });
      }
      if (href.endsWith('/rest/v1/rpc/yogi_status')) {
        return Response.json({ plan: 'pro', isPaid: true, provider: 'polar' });
      }
      if (href.includes('/rest/v1/entitlements')) return Response.json([]);
      if (href.includes('/customers/external/')) return new Response('Not Found', { status: 404 });
      if (href.includes('/customers/?email=')) return Response.json({ items: [] });
      throw new Error('Unexpected fetch: ' + href);
    });
    const res = await callPortal(fallbackHandler);
    assert.equal(res.status, 200);
    assert.equal(POLAR_PORTAL_FALLBACK_URL, 'https://polar.sh/purchases/subscriptions');
    assert.deepEqual(await res.json(), {
      url: 'https://polar.sh/purchases/subscriptions',
      provider: 'polar',
      fallback: true,
    });
  }

  // 4. Groble subscriber returns GROBLE_MANAGE_SUBSCRIPTION_URL or default https://www.groble.im/manage/purchase
  assert.equal(GROBLE_PORTAL_FALLBACK_URL, 'https://www.groble.im/manage/purchase');
  assert.equal(resolveGroblePortalUrl(baseEnv), 'https://www.groble.im/manage/purchase');
  assert.equal(
    resolveGroblePortalUrl(makeEnv({ GROBLE_MANAGE_SUBSCRIPTION_URL: 'https://www.groble.im/users/custom-portal' })),
    'https://www.groble.im/users/custom-portal'
  );

  for (const [envOverride, expectedUrl] of [
    [{}, 'https://www.groble.im/manage/purchase'],
    [{ GROBLE_MANAGE_SUBSCRIPTION_URL: 'https://www.groble.im/users/subscriptions' }, 'https://www.groble.im/users/subscriptions'],
  ]) {
    const grobleHandler = createHandler(makeEnv(envOverride), async (url) => {
      const href = String(url);
      if (href.endsWith('/auth/v1/user')) {
        return Response.json({ id: USER_ID, email: 'kr@example.com', identities: [{ provider: 'google' }] });
      }
      if (href.endsWith('/rest/v1/rpc/yogi_status')) {
        return Response.json({ plan: 'pro', isPaid: true, provider: 'groble', currency: 'KRW' });
      }
      throw new Error('Unexpected fetch: ' + href);
    });
    const gRes = await callPortal(grobleHandler);
    assert.equal(gRes.status, 200);
    assert.deepEqual(await gRes.json(), { url: expectedUrl, provider: 'groble' });
  }
});

test('v2.5 dual exit-intent discounts: Polar POLAR_EXIT_DISCOUNT_ID & Groble GROBLE_PRO_MONTHLY_DISCOUNT_URL preserve USD=Polar / KRW=Groble & legacy 4,900 KRW', async () => {
  const dualEnv = makeEnv({
    GROBLE_PRO_MONTHLY_CHECKOUT_URL: 'https://www.groble.im/products/pro_m_v25',
    GROBLE_PRO_MONTHLY_PRODUCT_ID: 'pro_m_v25',
    GROBLE_PRO_MONTHLY_PRICE_KRW: '9900',
    GROBLE_PRO_MONTHLY_DISCOUNT_URL: 'https://www.groble.im/products/pro_m_exit20',
    POLAR_ACCESS_TOKEN: 'polar_oat_v25',
    POLAR_WEBHOOK_SECRET: 'polar_whs_v25',
    POLAR_PRO_MONTHLY_PRODUCT_ID: 'prod_polar_pro_m',
    POLAR_EXIT_DISCOUNT_ID: 'disc_polar_exit20',
  });

  // Preserve legacy 4,900 KRW constants
  assert.equal(PRESERVED_PRICING.PRO_MONTHLY_PRICE_KRW, 4900);
  assert.equal(PRESERVED_PRICING.PRO_MONTHLY_BUDGET_KRW, 4500);

  const polarBodies = [];
  const rpcProviders = [];
  const handler = createHandler(dualEnv, async (url, init) => {
    const href = String(url);
    if (href.endsWith('/auth/v1/user')) {
      return Response.json({ id: USER_ID, email: 'dual@example.com', identities: [{ provider: 'google' }] });
    }
    if (href.endsWith('/rest/v1/rpc/yogi_create_checkout')) {
      const args = JSON.parse(init.body);
      rpcProviders.push({ provider: args.p_provider, currency: args.p_currency });
      return Response.json({ ref: ORDER_REF });
    }
    if (href === 'https://api.polar.sh/v1/checkouts/') {
      polarBodies.push(JSON.parse(init.body));
      return Response.json({ id: 'chk_dual', url: 'https://buy.polar.sh/polar_exit20' });
    }
    throw new Error('Unexpected fetch: ' + href);
  });

  const postCheckout = (payload) => handler(new Request('https://zozcmydtvlqinyvevigs.supabase.co/functions/v1/yogi-api', {
    method: 'POST',
    headers: { origin: EXT_ORIGIN, authorization: 'Bearer valid.jwt', 'content-type': 'application/json' },
    body: JSON.stringify({ action: 'checkout', tier: 'pro', months: 1, ...payload }),
  }));

  // 1. USD + applyExitOffer: true -> Polar with discount_id & allow_discount_codes: true
  const polarExitRes = await postCheckout({ currency: 'USD', applyExitOffer: true });
  assert.equal(polarExitRes.status, 200);
  const polarExitData = await polarExitRes.json();
  assert.equal(polarExitData.url, 'https://buy.polar.sh/polar_exit20');
  assert.equal(polarExitData.offer.provider, 'polar');
  assert.equal(polarExitData.offer.hasExitOffer, true);
  assert.equal(polarBodies[0].discount_id, 'disc_polar_exit20');
  assert.equal(polarBodies[0].allow_discount_codes, true);

  // 2. KRW + applyExitOffer: true -> Groble discount URL with ?ref=
  const grobleExitRes = await postCheckout({ currency: 'KRW', applyExitOffer: true });
  assert.equal(grobleExitRes.status, 200);
  const grobleExitData = await grobleExitRes.json();
  assert.equal(grobleExitData.url, `https://www.groble.im/products/pro_m_exit20?ref=${ORDER_REF}`);
  assert.equal(grobleExitData.offer.provider, 'groble');
  assert.equal(grobleExitData.offer.hasExitOffer, true);

  // 3. KRW + applyExitOffer: false -> standard Groble URL with ?ref=
  const grobleStdRes = await postCheckout({ currency: 'KRW', applyExitOffer: false });
  assert.equal(grobleStdRes.status, 200);
  const grobleStdData = await grobleStdRes.json();
  assert.equal(grobleStdData.url, `https://www.groble.im/products/pro_m_v25?ref=${ORDER_REF}`);

  assert.deepEqual(rpcProviders, [
    { provider: 'polar', currency: 'USD' },
    { provider: 'groble', currency: 'KRW' },
    { provider: 'groble', currency: 'KRW' },
  ]);
});

test('v2.6 migration 0005 defines weekly 1/4 cap inside monthly cap, UiUmxn normalization, dual-bucket ledger, and idempotent top-ups', () => {
  const sql5 = fs.readFileSync(
    path.join(__dirname, '../migrations/202612060005_yogi_v2_6_weekly_credits_topups.sql'),
    'utf8'
  );

  // Schema additions
  assert.match(sql5, /alter table yogi\.accounts/i);
  assert.match(sql5, /extra_credit_micro bigint not null default 0/i);
  assert.match(sql5, /reserved_extra_micro bigint not null default 0/i);
  assert.match(sql5, /alter table yogi\.billing_orders/i);
  assert.match(sql5, /order_kind text not null default 'subscription'/i);
  assert.match(sql5, /pack_id text/i);
  assert.match(sql5, /credit_grant_micro bigint/i);
  assert.match(sql5, /alter table yogi\.step_reservations/i);
  assert.match(sql5, /weekly_window_key text/i);
  assert.match(sql5, /plan_hold_micro bigint not null default 0/i);
  assert.match(sql5, /extra_hold_micro bigint not null default 0/i);

  // Idempotent UiUmxn (9,900 KRW -> 8,900 credits) normalization including harryjaewon@gmail.com
  assert.match(sql5, /product_id = 'UiUmxn'/);
  assert.match(sql5, /price_krw = 9900/);
  assert.match(sql5, /harryjaewon@gmail\.com/i);
  assert.match(sql5, /set monthly_budget_krw = 8900/i);
  assert.match(sql5, /set limit_amount = 8900000000/i);

  // Weekly 1/4 window inside monthly window math
  assert.match(sql5, /floor\(w_limit::numeric \/ 4\)::bigint/);
  assert.match(sql5, /\/ 604800\)::integer/);
  assert.match(sql5, /w_key \|\| '\/w\/' \|\| week_idx/);
  assert.match(sql5, /least\(m_start \+ \(\(week_idx \+ 1\) \* interval '7 days'\), m_end\)/);
  assert.match(sql5, /'unit', 'credits'/);
  assert.match(sql5, /'weekly', jsonb_build_object/);
  assert.match(sql5, /'monthly', jsonb_build_object/);
  assert.match(sql5, /'extraCredits', extra_credits/);

  // Dual-bucket reserve/bound/settle/rollback + weekly_limit vs monthly_limit
  assert.match(sql5, /plan_avail := least\(week_avail, month_avail\)/);
  assert.match(sql5, /'weekly_limit'/);
  assert.match(sql5, /'monthly_limit'/);
  assert.match(sql5, /plan_hold := least\(hold, plan_avail\)/);
  assert.match(sql5, /extra_hold := hold - plan_hold/);
  assert.match(sql5, /public\.yogi_bound_step/);
  assert.match(sql5, /public\.yogi_settle_step/);
  assert.match(sql5, /public\.yogi_rollback_step/);

  // Top-up checkout & idempotent fulfillment without touching yogi.entitlements
  assert.match(sql5, /public\.yogi_create_topup_checkout/);
  assert.match(sql5, /'pro_s', 'pro_l', 'free_s', 'free_l'/);
  assert.match(sql5, /extra_credit_micro = extra_credit_micro \+ grant_micro/);
  assert.match(sql5, /extra_credit_micro = greatest\(0, extra_credit_micro - deduct_micro\)/);
  assert.match(sql5, /to service_role/i);
  assert.doesNotMatch(sql5, /create table[^;]*(routine|schedule)/i);
  assert.doesNotMatch(sql5, /\b(cron|alarms)\b/i);
});

test('v2.6 weekly cap (1/4) inside monthly cap, 7-day weekly reset, rollover extra credit spillover & 5xx rollback', async () => {
  // Stateful dual-bucket simulator mirroring 202612060005_yogi_v2_6_weekly_credits_topups.sql semantics
  const MONTH_LIMIT = 8_900_000_000;
  const WEEK_LIMIT = Math.floor(MONTH_LIMIT / 4); // 2,225,000,000
  const mStartMs = Date.parse('2026-12-01T00:00:00Z');
  const mEndMs = Date.parse('2027-01-01T00:00:00Z');
  let nowMs = Date.parse('2026-12-01T01:00:00Z');

  const ledger = {
    plan: 'pro',
    isPaid: true,
    extraCreditMicro: 0,
    reservedExtraMicro: 0,
    periods: new Map(), // windowKey -> { used, reserved, limit }
    reservations: new Map(),
  };

  const getWindowKeys = () => {
    const weekIdx = Math.max(0, Math.floor((nowMs - mStartMs) / 604_800_000));
    const weekKey = `paid/m_v26/w/${weekIdx}`;
    const weekResets = new Date(Math.min(mStartMs + (weekIdx + 1) * 604_800_000, mEndMs)).toISOString();
    return { monthKey: 'paid/m_v26', weekKey, weekResets, monthResets: new Date(mEndMs).toISOString() };
  };

  const ensurePeriod = (key, limit) => {
    if (!ledger.periods.has(key)) ledger.periods.set(key, { used: 0, reserved: 0, limit });
    return ledger.periods.get(key);
  };

  const getStatusObj = () => {
    const { monthKey, weekKey, weekResets, monthResets } = getWindowKeys();
    const mp = ensurePeriod(monthKey, MONTH_LIMIT);
    const wp = ensurePeriod(weekKey, WEEK_LIMIT);
    const extraAvail = Math.max(0, ledger.extraCreditMicro - ledger.reservedExtraMicro);
    return {
      plan: ledger.plan,
      isPaid: ledger.isPaid,
      trial: false,
      trialEligible: false,
      billingMonths: 1,
      monthlyBudgetKrw: 8900,
      legacyProUpgradeAvailable: false,
      proUntil: monthResets,
      cancelAtPeriodEnd: false,
      usagePeriod: 'week',
      maxSteps: 256,
      maxModelCalls: 515,
      maxConcurrentTasks: 2,
      usage: {
        unit: 'credits',
        used: Math.ceil((wp.used + wp.reserved) / 1_000_000),
        limit: WEEK_LIMIT / 1_000_000,
        resetsAt: weekResets,
        period: 'week',
        weekly: {
          used: Math.ceil((wp.used + wp.reserved) / 1_000_000),
          limit: WEEK_LIMIT / 1_000_000,
          resetsAt: weekResets,
          usedMicroKrw: wp.used,
          limitMicroKrw: WEEK_LIMIT,
        },
        monthly: {
          used: Math.ceil((mp.used + mp.reserved) / 1_000_000),
          limit: MONTH_LIMIT / 1_000_000,
          resetsAt: monthResets,
          usedMicroKrw: mp.used,
          limitMicroKrw: MONTH_LIMIT,
        },
        extraCredits: Math.floor(extraAvail / 1_000_000),
        extraCreditMicro: extraAvail,
        usedMicroKrw: wp.used,
        limitMicroKrw: WEEK_LIMIT,
      },
    };
  };

  let failOpenAi5xx = false;
  const topupEnv = makeEnv({
    GROBLE_TOPUP_SMALL_PRODUCT_ID: 'topup_s_krw',
    GROBLE_TOPUP_SMALL_URL: 'https://www.groble.im/products/topup_s_krw',
    GROBLE_TOPUP_LARGE_PRODUCT_ID: 'topup_l_krw',
    GROBLE_TOPUP_LARGE_URL: 'https://www.groble.im/products/topup_l_krw',
  });

  const fakeFetch = async (url, init) => {
    const href = String(url);
    if (href.endsWith('/auth/v1/user')) {
      return Response.json({ id: USER_ID, email: 'pro-v26@example.com', identities: [{ provider: 'google' }] });
    }
    if (href.includes('/rest/v1/rpc/')) {
      const fn = href.split('/rest/v1/rpc/')[1];
      const args = JSON.parse(init.body);
      if (fn === 'yogi_status') return Response.json(getStatusObj());
      if (fn === 'yogi_reserve_step') {
        const { monthKey, weekKey, weekResets, monthResets } = getWindowKeys();
        const mp = ensurePeriod(monthKey, MONTH_LIMIT);
        const wp = ensurePeriod(weekKey, WEEK_LIMIT);
        const monthAvail = Math.max(0, mp.limit - mp.used - mp.reserved);
        const weekAvail = Math.max(0, wp.limit - wp.used - wp.reserved);
        const planAvail = Math.min(weekAvail, monthAvail);
        const extraAvail = Math.max(0, ledger.extraCreditMicro - ledger.reservedExtraMicro);
        const avail = planAvail + extraAvail;
        const minReq = Math.max(1, args.p_min_micro_krw || 1);
        if (avail < minReq) {
          const reason = monthAvail < minReq ? 'monthly_limit' : 'weekly_limit';
          return Response.json({
            allowed: false,
            reason,
            plan: ledger.plan,
            resetsAt: reason === 'monthly_limit' ? monthResets : weekResets,
            weeklyResetsAt: weekResets,
            monthlyResetsAt: monthResets,
            topupEligible: true,
            extraCredits: Math.floor(extraAvail / 1_000_000),
            usage: getStatusObj().usage,
            usagePeriod: reason === 'monthly_limit' ? 'month' : 'week',
          });
        }
        const hold = Math.min(Math.max(args.p_reserve_micro_krw || minReq, minReq), avail);
        const planHold = Math.min(hold, planAvail);
        const extraHold = hold - planHold;
        mp.reserved += planHold;
        wp.reserved += planHold;
        ledger.reservedExtraMicro += extraHold;
        ledger.reservations.set(args.p_observation_id, { monthKey, weekKey, hold, planHold, extraHold });
        return Response.json({
          allowed: true,
          plan: ledger.plan,
          unit: 'credits',
          windowKey: monthKey,
          weeklyWindowKey: weekKey,
          reservedMicroKrw: hold,
          planHoldMicro: planHold,
          extraHoldMicro: extraHold,
          maxSteps: 256,
          maxModelCalls: 515,
          maxConcurrentTasks: 2,
        });
      }
      if (fn === 'yogi_bound_step') {
        const r = ledger.reservations.get(args.p_observation_id);
        const newPlanHold = Math.min(r.planHold, args.p_bound_micro_krw);
        const newExtraHold = args.p_bound_micro_krw - newPlanHold;
        const mp = ensurePeriod(r.monthKey, MONTH_LIMIT);
        const wp = ensurePeriod(r.weekKey, WEEK_LIMIT);
        mp.reserved -= (r.planHold - newPlanHold);
        wp.reserved -= (r.planHold - newPlanHold);
        ledger.reservedExtraMicro -= (r.extraHold - newExtraHold);
        r.hold = args.p_bound_micro_krw;
        r.planHold = newPlanHold;
        r.extraHold = newExtraHold;
        return Response.json({ allowed: true, reservedMicroKrw: r.hold });
      }
      if (fn === 'yogi_settle_step') {
        const r = ledger.reservations.get(args.p_observation_id);
        const actual = Math.min(Math.max(0, args.p_actual_micro_krw || 0), r.hold);
        const planActual = Math.min(actual, r.planHold);
        const extraActual = Math.max(0, actual - planActual);
        const mp = ensurePeriod(r.monthKey, MONTH_LIMIT);
        const wp = ensurePeriod(r.weekKey, WEEK_LIMIT);
        mp.reserved -= r.planHold;
        wp.reserved -= r.planHold;
        mp.used += planActual;
        wp.used += planActual;
        ledger.reservedExtraMicro -= r.extraHold;
        ledger.extraCreditMicro -= extraActual;
        return Response.json(true);
      }
      if (fn === 'yogi_rollback_step') {
        const r = ledger.reservations.get(args.p_observation_id);
        const mp = ensurePeriod(r.monthKey, MONTH_LIMIT);
        const wp = ensurePeriod(r.weekKey, WEEK_LIMIT);
        mp.reserved -= r.planHold;
        wp.reserved -= r.planHold;
        ledger.reservedExtraMicro -= r.extraHold;
        return Response.json(true);
      }
    }
    if (href === 'https://api.openai.com/v1/responses') {
      if (failOpenAi5xx) {
        return new Response(JSON.stringify({ error: { type: 'server_error' } }), { status: 502 });
      }
      return Response.json({
        id: 'resp_v26_step',
        status: 'completed',
        model: 'gpt-6.2-sol',
        usage: { input_tokens: 1000, input_tokens_details: { cached_tokens: 0 }, output_tokens: 500 },
        output: [{ type: 'function_call', call_id: 'c1', name: 'click', arguments: JSON.stringify({ ref: 'e1', reason: '클릭' }) }],
      });
    }
    throw new Error('Unexpected fetch: ' + href);
  };

  const handler = createHandler(topupEnv, fakeFetch);
  const callApi = (body) => handler(new Request('https://zozcmydtvlqinyvevigs.supabase.co/functions/v1/yogi-api', {
    method: 'POST',
    headers: { origin: EXT_ORIGIN, authorization: 'Bearer valid.jwt', 'content-type': 'application/json' },
    body: JSON.stringify(body),
  }));

  // 1. Status exposes credits unit, weekly (2,225) inside monthly (8,900), extraCredits, and topupPacks
  const stRes = await callApi({ action: 'status' });
  assert.equal(stRes.status, 200);
  const stData = await stRes.json();
  assert.equal(stData.usage.unit, 'credits');
  assert.equal(stData.usage.limit, 2225);
  assert.equal(stData.usage.weekly.limit, 2225);
  assert.equal(stData.usage.monthly.limit, 8900);
  assert.equal(stData.usage.extraCredits, 0);
  assert.equal(stData.topupPacks.length, 2);
  assert.equal(stData.topupPacks[0].credits, 4500);
  assert.equal(stData.topupPacks[1].credits, 9500);

  // 2. Exhaust week 0 (2,225 credits) -> returns 429 weekly_limit with zero won budget copy
  ensurePeriod('paid/m_v26/w/0', WEEK_LIMIT).used = WEEK_LIMIT;
  ensurePeriod('paid/m_v26', MONTH_LIMIT).used = WEEK_LIMIT;
  const wkDeny = await callApi({
    action: 'agent_step',
    taskId: TASK_ID,
    observationId: crypto.randomUUID(),
    observation: { goal: '주간 한도 테스트', locale: 'ko', mode: 'auto', elements: [] },
  });
  assert.equal(wkDeny.status, 429);
  const wkErr = await wkDeny.json();
  assert.equal(wkErr.code, 'weekly_limit');
  assert.equal(wkErr.reason, 'weekly_limit');
  assert.ok(wkErr.resetsAt);
  assert.equal(wkErr.topupPacks[0].credits, 4500);
  assert.match(wkErr.message, /크레딧/);
  assert.doesNotMatch(wkErr.message, /AI 예산|원/);

  // 3. Purchase 4,500 extra credits -> spills over seamlessly after weekly cap!
  ledger.extraCreditMicro += 4_500_000_000;
  const spillOk = await callApi({
    action: 'agent_step',
    taskId: TASK_ID,
    observationId: crypto.randomUUID(),
    observation: { goal: '추가 크레딧 스필오버', locale: 'ko', mode: 'auto', elements: [] },
  });
  assert.equal(spillOk.status, 200);
  // 1000*2800 + 500*14000 = 9,800,000 micro-credits deducted strictly from extraCreditMicro
  assert.equal(ledger.extraCreditMicro, 4_500_000_000 - 9_800_000);
  assert.equal(ledger.reservedExtraMicro, 0);

  // 4. Verified OpenAI 5xx rollback releases BOTH plan and extra reservations with zero deduction
  const beforeExtra = ledger.extraCreditMicro;
  failOpenAi5xx = true;
  const failRes = await callApi({
    action: 'agent_step',
    taskId: TASK_ID,
    observationId: crypto.randomUUID(),
    observation: { goal: '5xx 롤백 테스트', locale: 'ko', mode: 'auto', elements: [] },
  });
  assert.equal(failRes.status, 502);
  assert.equal(ledger.extraCreditMicro, beforeExtra);
  assert.equal(ledger.reservedExtraMicro, 0);
  failOpenAi5xx = false;

  // 5. Advance 7 days -> Week 1 unlocks fresh 2,225 weekly cap while unused extra credits ROLL OVER untouched!
  nowMs += 7 * 86_400_000;
  const wk1Status = await (await callApi({ action: 'status' })).json();
  assert.equal(wk1Status.usage.weekly.used, 0);
  assert.equal(wk1Status.usage.monthly.used, 2225);
  assert.equal(wk1Status.usage.extraCredits, Math.floor(beforeExtra / 1_000_000));

  // 6. Exhaust full monthly cap (8,900) and zero extra credits -> returns 429 monthly_limit (never breaches monthly ceiling!)
  ensurePeriod('paid/m_v26', MONTH_LIMIT).used = MONTH_LIMIT;
  ledger.extraCreditMicro = 0;
  const moDeny = await callApi({
    action: 'agent_step',
    taskId: TASK_ID,
    observationId: crypto.randomUUID(),
    observation: { goal: '월간 한도 테스트', locale: 'ko', mode: 'auto', elements: [] },
  });
  assert.equal(moDeny.status, 429);
  const moErr = await moDeny.json();
  assert.equal(moErr.code, 'monthly_limit');
  assert.equal(moErr.reason, 'monthly_limit');
  assert.match(moErr.message, /크레딧/);
  assert.doesNotMatch(moErr.message, /AI 예산|원/);
});

test('v2.6 topup_checkout enforces server-side plan tier (Pro 4500/9500 vs Free 1500/3500) and Groble + Polar webhooks fulfill top-ups idempotently', async () => {
  const topupEnv = makeEnv({
    GROBLE_TOPUP_SMALL_PRODUCT_ID: 'gr_topup_s',
    GROBLE_TOPUP_SMALL_URL: 'https://www.groble.im/products/gr_topup_s',
    GROBLE_TOPUP_LARGE_PRODUCT_ID: 'gr_topup_l',
    GROBLE_TOPUP_LARGE_URL: 'https://www.groble.im/products/gr_topup_l',
    POLAR_ACCESS_TOKEN: 'polar_oat_topup',
    POLAR_WEBHOOK_SECRET: 'polar_whs_topup_secret',
    POLAR_TOPUP_SMALL_PRODUCT_ID: 'pl_topup_s',
    POLAR_TOPUP_LARGE_PRODUCT_ID: 'pl_topup_l',
  });

  // Catalog helpers
  assert.equal(V26_TOPUP_PACKS.paid.small.credits, 4500);
  assert.equal(V26_TOPUP_PACKS.paid.large.credits, 9500);
  assert.equal(V26_TOPUP_PACKS.free.small.credits, 1500);
  assert.equal(V26_TOPUP_PACKS.free.large.credits, 3500);
  assert.equal(resolveTopupOffer('pro', 'small', 'KRW', topupEnv)?.packId, 'pro_s');
  assert.equal(resolveTopupOffer('free', 'large', 'USD', topupEnv)?.packId, 'free_l');
  assert.equal(getTopupPacksCatalog('free', topupEnv, 'KRW')[0].credits, 1500);

  // Server-side plan check: Free user trying to spoof packId:'pro_l' STILL gets Free 1,500 / 3,500 credits!
  let serverPlan = 'free';
  let serverIsPaid = false;
  const topupRpcs = [];
  const polarBodies = [];
  const handler = createHandler(topupEnv, async (url, init) => {
    const href = String(url);
    if (href.endsWith('/auth/v1/user')) {
      return Response.json({ id: USER_ID, email: 'topup@example.com', identities: [{ provider: 'google' }] });
    }
    if (href.endsWith('/rest/v1/rpc/yogi_status')) {
      return Response.json({ plan: serverPlan, isPaid: serverIsPaid, trial: false });
    }
    if (href.endsWith('/rest/v1/rpc/yogi_create_topup_checkout')) {
      const args = JSON.parse(init.body);
      topupRpcs.push(args);
      return Response.json({ ref: ORDER_REF });
    }
    if (href === 'https://api.polar.sh/v1/checkouts/') {
      polarBodies.push(JSON.parse(init.body));
      return Response.json({ id: 'chk_topup_1', url: 'https://buy.polar.sh/topup_usd_1' });
    }
    throw new Error('Unexpected fetch: ' + href);
  });

  const postTopup = (body) => handler(new Request('https://zozcmydtvlqinyvevigs.supabase.co/functions/v1/yogi-api', {
    method: 'POST',
    headers: { origin: EXT_ORIGIN, authorization: 'Bearer valid.jwt', 'content-type': 'application/json' },
    body: JSON.stringify({ action: 'topup_checkout', ...body }),
  }));

  // 1. Free user requesting small KRW (even with spoofed plan/packId) -> free_s (1,500 credits)
  const freeKrwRes = await postTopup({ packSize: 'small', currency: 'KRW', plan: 'pro', packId: 'pro_s' });
  assert.equal(freeKrwRes.status, 200);
  const freeKrw = await freeKrwRes.json();
  assert.equal(freeKrw.url, `https://www.groble.im/products/gr_topup_s?ref=${ORDER_REF}`);
  assert.equal(freeKrw.pack.packId, 'free_s');
  assert.equal(freeKrw.pack.credits, 1500);
  assert.equal(topupRpcs[0].p_pack_id, 'free_s');
  assert.equal(topupRpcs[0].p_credit_grant_micro, 1_500_000_000);

  // 2. Paid Pro user requesting large USD -> pro_l (9,500 credits) via Polar with topup metadata
  serverPlan = 'pro';
  serverIsPaid = true;
  const proUsdRes = await postTopup({ packSize: 'large', currency: 'USD' });
  assert.equal(proUsdRes.status, 200);
  const proUsd = await proUsdRes.json();
  assert.equal(proUsd.url, 'https://buy.polar.sh/topup_usd_1');
  assert.equal(proUsd.pack.packId, 'pro_l');
  assert.equal(proUsd.pack.credits, 9500);
  assert.equal(topupRpcs[1].p_pack_id, 'pro_l');
  assert.equal(topupRpcs[1].p_credit_grant_micro, 9_500_000_000);
  assert.equal(polarBodies[0].metadata.yogi_order_kind, 'topup');
  assert.equal(polarBodies[0].metadata.yogi_pack_id, 'pro_l');
  assert.equal(polarBodies[0].metadata.yogi_credit_grant_micro, 9_500_000_000);

  // 3. Groble webhook accepts one-time top-up product & payment.completed idempotently
  const nowSec = Math.floor(Date.now() / 1000);
  const grobleSecret = 'whsec_test_groble_secret';
  const grobleApplied = [];
  const grobleSeen = new Set();
  const grobleWebhook = createWebhook({
    env: topupEnv,
    knowsProduct: async () => false,
    apply: async (args) => {
      if (grobleSeen.has(args.p_event_id)) return 'duplicate';
      grobleSeen.add(args.p_event_id);
      grobleApplied.push(args);
      return 'applied';
    },
    now: () => nowSec * 1000,
  });

  const groblePayload = JSON.stringify({
    id: 'evt_topup_krw_1',
    type: 'payment.completed',
    occurredAt: '2026-12-06T03:00:00Z',
    data: {
      object: {
        sellerReference: ORDER_REF,
        merchantUid: 'm_topup_001',
        content: { id: 'gr_topup_s', paymentType: 'ONE_TIME' },
        pricing: { currency: 'KRW', finalAmount: 5000 },
        paidAt: '2026-12-06T03:00:00Z',
      },
    },
  });
  const gSig = crypto.createHmac('sha256', grobleSecret).update(`${nowSec}.${groblePayload}`).digest('hex');
  const gRes1 = await grobleWebhook(new Request('https://example.com/groble-webhook', {
    method: 'POST',
    headers: { 'x-groble-timestamp': String(nowSec), 'x-groble-signature': gSig, 'x-groble-idempotency-key': 'idem_tp_1' },
    body: groblePayload,
  }));
  const gRes2 = await grobleWebhook(new Request('https://example.com/groble-webhook', {
    method: 'POST',
    headers: { 'x-groble-timestamp': String(nowSec), 'x-groble-signature': gSig, 'x-groble-idempotency-key': 'idem_tp_1' },
    body: groblePayload,
  }));
  assert.equal(gRes1.status, 204);
  assert.equal(gRes2.status, 204);
  assert.equal(grobleApplied.length, 1);
  assert.equal(grobleApplied[0].p_product_id, 'gr_topup_s');
  assert.equal(grobleApplied[0].p_order_kind, 'topup');
  assert.equal(grobleApplied[0].p_amount, 5000);

  // 4. Polar webhook accepts one-time top-up product & order.paid idempotently (no subscription ID)
  const polarSecret = 'polar_whs_topup_secret';
  const polarApplied = [];
  const polarSeen = new Set();
  const polarWebhook = createPolarWebhook({
    env: topupEnv,
    apply: async (args) => {
      if (polarSeen.has(args.p_event_id)) return 'duplicate';
      polarSeen.add(args.p_event_id);
      polarApplied.push(args);
      return 'applied';
    },
    now: () => nowSec * 1000,
  });

  const pPayload = JSON.stringify({
    type: 'order.paid',
    timestamp: '2026-12-06T03:10:00Z',
    data: {
      id: 'ord_polar_topup_1',
      product_id: 'pl_topup_l',
      total_amount: 799,
      customer: { email: 'topup@example.com', external_id: USER_ID },
      metadata: {
        yogi_order_ref: ORDER_REF,
        yogi_user_id: USER_ID,
        yogi_order_kind: 'topup',
        yogi_pack_id: 'pro_l',
        yogi_credit_grant_micro: 9_500_000_000,
      },
    },
  });
  const pSig = 'v1,' + crypto.createHmac('sha256', polarSecret).update(`msg_tp_1.${nowSec}.${pPayload}`).digest('base64');
  const pRes1 = await polarWebhook(new Request('https://example.com/polar-webhook', {
    method: 'POST',
    headers: { 'webhook-id': 'msg_tp_1', 'webhook-timestamp': String(nowSec), 'webhook-signature': pSig },
    body: pPayload,
  }));
  const pRes2 = await polarWebhook(new Request('https://example.com/polar-webhook', {
    method: 'POST',
    headers: { 'webhook-id': 'msg_tp_1', 'webhook-timestamp': String(nowSec), 'webhook-signature': pSig },
    body: pPayload,
  }));
  assert.equal(pRes1.status, 204);
  assert.equal(pRes2.status, 204);
  assert.equal(polarApplied.length, 1);
  assert.equal(polarApplied[0].p_order_kind, 'topup');
  assert.equal(polarApplied[0].p_pack_id, 'pro_l');
  assert.equal(polarApplied[0].p_credit_grant_micro, 9_500_000_000);
  assert.equal(polarApplied[0].p_external_subscription_id, null);
});

test('v2.6 backend user-facing error copy exposes zero raw won AI budget strings', () => {
  for (const rel of [
    '../functions/yogi-api/handler.mjs',
    '../functions/yogi-api/openai.mjs',
    '../functions/yogi-api/billing.mjs',
    '../functions/yogi-api/realtime.mjs',
  ]) {
    const src = fs.readFileSync(path.join(__dirname, rel), 'utf8');
    assert.doesNotMatch(src, /AI 예산|원어치|원화 단가|남은 AI 예산|₩8,900|₩18,900/, `Raw won budget leak in ${rel}`);
  }
});

test('v2.7 VOICE_MAP, VOICE_PRESETS, realtime_session 8-voice support, and voice_preview (auth, 8 voices, rate cap, zero billing, OpenAI boundary)', async () => {
  assert.equal(DEFAULT_VOICE_KEY, 'gentle');
  assert.deepEqual(VOICE_MAP, {
    gentle: 'marin',
    calm: 'cedar',
    bright: 'coral',
    warm: 'ash',
    sage: 'sage',
    verse: 'verse',
    shimmer: 'shimmer',
    alloy: 'alloy',
  });
  assert.equal(VOICE_PRESETS.length, 8);
  for (const preset of VOICE_PRESETS) {
    assert.equal(VOICE_MAP[preset.key], preset.openaiVoice);
    assert.ok(preset.nameKo && preset.nameEn && preset.captionKo && preset.captionEn);
  }

  // 1. Unauthenticated voice_preview rejected with 401
  const unauthHandler = createHandler(makeEnv(), async (url) => {
    if (String(url).endsWith('/auth/v1/user')) {
      return new Response(JSON.stringify({ message: 'missing jwt' }), { status: 401 });
    }
    throw new Error('Must not fetch ' + url);
  });
  const unauthRes = await unauthHandler(new Request('https://zozcmydtvlqinyvevigs.supabase.co/functions/v1/yogi-api', {
    method: 'POST',
    headers: { origin: EXT_ORIGIN, 'content-type': 'application/json' },
    body: JSON.stringify({ action: 'voice_preview', voice: 'gentle', locale: 'ko' }),
  }));
  assert.equal(unauthRes.status, 401);

  // 2. Strict OpenAI boundary enforced (non-OpenAI baseUrl -> 503 setup)
  const badOriginHandler = createHandler(
    makeEnv({ YOGI_MODEL_BASE_URL: 'https://api.anthropic.com/v1' }),
    async (url) => {
      if (String(url).endsWith('/auth/v1/user')) {
        return Response.json({ id: USER_ID, email: 'vp@example.com', identities: [{ provider: 'google' }] });
      }
      throw new Error('Must not fetch non-OpenAI endpoint: ' + url);
    }
  );
  const badOriginRes = await badOriginHandler(new Request('https://zozcmydtvlqinyvevigs.supabase.co/functions/v1/yogi-api', {
    method: 'POST',
    headers: { origin: EXT_ORIGIN, authorization: 'Bearer valid.jwt', 'content-type': 'application/json' },
    body: JSON.stringify({ action: 'voice_preview', voice: 'sage', locale: 'en' }),
  }));
  assert.equal(badOriginRes.status, 503);

  // 3. All 8 voices call /v1/audio/speech (gpt-4o-mini-tts, mp3), zero billing RPCs, and enforce 30/min rate cap per user
  const speechCalls = [];
  const rpcCalls = [];
  let activeAuthUserId = USER_ID;
  const fakeMp3 = new Uint8Array([0x49, 0x44, 0x33, 0x03, 0x00, 0x00]);
  const handler = createHandler(makeEnv(), async (url, init) => {
    const href = String(url);
    if (href.endsWith('/auth/v1/user')) {
      return Response.json({ id: activeAuthUserId, email: 'vp@example.com', identities: [{ provider: 'google' }] });
    }
    if (href.includes('/rest/v1/rpc/')) {
      const fn = href.split('/rest/v1/rpc/')[1];
      rpcCalls.push(fn);
      if (fn === 'yogi_reserve_voice') return Response.json({ allowed: true });
      throw new Error('voice_preview must NOT call billing RPC: ' + fn);
    }
    if (href === 'https://api.openai.com/v1/audio/speech') {
      speechCalls.push(JSON.parse(init.body));
      return new Response(fakeMp3, { status: 200, headers: { 'content-type': 'audio/mpeg' } });
    }
    if (href === 'https://api.openai.com/v1/realtime/client_secrets') {
      return Response.json({ value: 'ek_v27_test', expires_at: 1900000000 });
    }
    throw new Error('Unexpected fetch: ' + href);
  });

  const postPreview = (payload) => handler(new Request('https://zozcmydtvlqinyvevigs.supabase.co/functions/v1/yogi-api', {
    method: 'POST',
    headers: { origin: EXT_ORIGIN, authorization: 'Bearer valid.jwt', 'content-type': 'application/json' },
    body: JSON.stringify({ action: 'voice_preview', ...payload }),
  }));

  const entries = Object.entries(VOICE_MAP);
  for (let i = 0; i < entries.length; i++) {
    const [key, openaiVoice] = entries[i];
    const locale = i % 2 === 0 ? 'ko' : 'en';
    const res = await postPreview({ voice: key, locale });
    assert.equal(res.status, 200, `voice ${key}`);
    const data = await res.json();
    assert.equal(data.ok, true);
    assert.equal(data.voice, key);
    assert.equal(data.openaiVoice, openaiVoice);
    assert.equal(data.mimeType, 'audio/mpeg');
    assert.equal(Buffer.from(data.audioBase64, 'base64').compare(Buffer.from(fakeMp3)), 0);
    assert.equal(speechCalls[i].model, 'gpt-4o-mini-tts');
    assert.equal(speechCalls[i].voice, openaiVoice);
    assert.equal(speechCalls[i].response_format, 'mp3');
    if (locale === 'en') {
      assert.match(speechCalls[i].input, /Hi, I'm Yogi!/);
    } else {
      assert.match(speechCalls[i].input, /안녕하세요, 요기예요!/);
    }
  }
  assert.deepEqual(rpcCalls, [], 'voice_preview must trigger ZERO billing/quota RPCs');

  // Unknown voice key falls back cleanly to DEFAULT_VOICE_KEY ('gentle' -> 'marin')
  const fallbackRes = await postPreview({ voice: 'unknown_voice', locale: 'ko' });
  assert.equal(fallbackRes.status, 200);
  const fallbackData = await fallbackRes.json();
  assert.equal(fallbackData.voice, 'gentle');
  assert.equal(fallbackData.openaiVoice, 'marin');

  // Consume remaining 21 hits (9 already used) -> 30 total succeed, 31st returns 429 rate_limited
  for (let i = 9; i < 30; i++) {
    const r = await postPreview({ voice: 'alloy', locale: 'en' });
    assert.equal(r.status, 200);
  }
  const cappedRes = await postPreview({ voice: 'alloy', locale: 'en' });
  assert.equal(cappedRes.status, 429);
  const cappedErr = await cappedRes.json();
  assert.equal(cappedErr.code, 'rate_limited');

  // Distinct user still allowed
  activeAuthUserId = '99999999-9999-4999-8999-999999999999';
  const otherRes = await postPreview({ voice: 'verse', locale: 'ko' });
  assert.equal(otherRes.status, 200);

  // realtime_session also maps new voices (e.g. 'sage' -> 'sage', 'verse' -> 'verse')
  const rtRes = await handler(new Request('https://zozcmydtvlqinyvevigs.supabase.co/functions/v1/yogi-api', {
    method: 'POST',
    headers: { origin: EXT_ORIGIN, authorization: 'Bearer valid.jwt', 'content-type': 'application/json' },
    body: JSON.stringify({
      action: 'realtime_session',
      sessionId: SESSION_ID,
      locale: 'en',
      voice: 'sage',
    }),
  }));
  assert.equal(rtRes.status, 200);
  const rtData = await rtRes.json();
  assert.equal(rtData.voice, 'sage');

  // Direct runVoicePreview enforces auth when userId missing and respects YOGI_TTS_MODEL override
  await assert.rejects(
    () => runVoicePreview({ env: makeEnv(), send: async () => new Response(fakeMp3), userId: '', voice: 'gentle' }),
    (err) => err?.status === 401
  );
  const customTtsBodies = [];
  const directRes = await runVoicePreview({
    env: makeEnv({ YOGI_TTS_MODEL: 'gpt-4o-mini-tts-2025' }),
    send: async (_url, init) => {
      customTtsBodies.push(JSON.parse(init.body));
      return new Response(fakeMp3, { status: 200 });
    },
    userId: '88888888-8888-4888-8888-888888888888',
    voice: 'shimmer',
    locale: 'en',
    hitsByUser: new Map(),
  });
  assert.equal(directRes.openaiVoice, 'shimmer');
  assert.equal(customTtsBodies[0].model, 'gpt-4o-mini-tts-2025');
});

test('v2.7 fast web_search: search_context_size=low, reasoning=low, 400 fallback without premature rollback, and YOGI_SEARCH_MODEL=gpt-5.4-mini pricing', async () => {
  // 1. pricingSchedule & resolveOpenAIConfig support gpt-5.4-mini and YOGI_SEARCH_MODEL
  const miniEnv = makeEnv({ YOGI_SEARCH_MODEL: 'gpt-5.4-mini' });
  const miniConfig = resolveOpenAIConfig(miniEnv, 'pro');
  assert.equal(miniConfig.model, 'gpt-6.2-sol');
  assert.equal(miniConfig.searchModel, 'gpt-5.4-mini');

  const miniSchedule = pricingSchedule(miniEnv, 'gpt-5.4-mini');
  assert.ok(miniSchedule, 'gpt-5.4-mini must resolve pricingSchedule without returning null');
  // 1000 * 1100 + 200 * 6600 = 1,100,000 + 1,320,000 = 2,420,000
  assert.equal(
    actualCostMicro(miniEnv, 'gpt-5.4-mini', { input_tokens: 1000, output_tokens: 200 }),
    2_420_000
  );

  // 2. Handler action web_search with YOGI_SEARCH_MODEL=gpt-5.4-mini + 400 fallback to web_search_preview
  const openAiBodies = [];
  const rpcCalls = [];
  let attempt = 0;
  const handler = createHandler(miniEnv, async (url, init) => {
    const href = String(url);
    if (href.endsWith('/auth/v1/user')) {
      return Response.json({ id: USER_ID, email: 'ws@example.com', identities: [{ provider: 'google' }] });
    }
    if (href.includes('/rest/v1/rpc/')) {
      const fn = href.split('/rest/v1/rpc/')[1];
      const args = JSON.parse(init.body);
      rpcCalls.push({ fn, args });
      if (fn === 'yogi_reserve_step') {
        return Response.json({
          allowed: true,
          plan: 'pro',
          unit: 'credits',
          windowKey: 'paid/m_1/w/0',
          reservedMicroKrw: 50_000_000,
          maxSteps: 256,
          maxModelCalls: 515,
        });
      }
      return Response.json(true);
    }
    if (href === 'https://api.openai.com/v1/responses') {
      attempt += 1;
      const body = JSON.parse(init.body);
      openAiBodies.push(body);
      if (attempt === 1) {
        return new Response(JSON.stringify({
          error: { type: 'invalid_request_error', message: 'Unsupported tool or reasoning parameter' },
        }), { status: 400, headers: { 'content-type': 'application/json' } });
      }
      return Response.json({
        id: 'resp_ws_fallback',
        status: 'completed',
        usage: { input_tokens: 1000, input_tokens_details: { cached_tokens: 0 }, output_tokens: 200 },
        output: [
          {
            type: 'message',
            role: 'assistant',
            content: [
              {
                type: 'output_text',
                text: '오늘 서울은 맑습니다.',
                annotations: [
                  { type: 'url_citation', title: '기상청', url: 'https://www.weather.go.kr/' },
                ],
              },
            ],
          },
        ],
      });
    }
    throw new Error('Unexpected fetch: ' + href);
  });

  const res = await handler(new Request('https://zozcmydtvlqinyvevigs.supabase.co/functions/v1/yogi-api', {
    method: 'POST',
    headers: { origin: EXT_ORIGIN, authorization: 'Bearer valid.jwt', 'content-type': 'application/json' },
    body: JSON.stringify({
      action: 'web_search',
      taskId: TASK_ID,
      observationId: OBS_ID,
      goal: '오늘 서울 날씨 알려줘',
      query: '오늘 서울 날씨',
      locale: 'ko',
    }),
  }));

  assert.equal(res.status, 200);
  const data = await res.json();
  assert.match(data.summary, /오늘 서울은 맑습니다/);
  assert.equal(data.sources[0].url, 'https://www.weather.go.kr/');

  // First attempt uses searchModel, search_context_size: 'low', reasoning: { effort: 'low' }
  assert.equal(openAiBodies.length, 2);
  assert.equal(openAiBodies[0].model, 'gpt-5.4-mini');
  assert.deepEqual(openAiBodies[0].tools, [{ type: 'web_search', search_context_size: 'low' }]);
  assert.deepEqual(openAiBodies[0].reasoning, { effort: 'low' });

  // Fallback attempt uses web_search_preview without search_context_size and strips reasoning
  assert.equal(openAiBodies[1].model, 'gpt-5.4-mini');
  assert.deepEqual(openAiBodies[1].tools, [{ type: 'web_search_preview' }]);
  assert.equal(openAiBodies[1].reasoning, undefined);

  // CRITICAL: yogi_rollback_step was NOT called on the 400 retry, only reserve -> settle!
  assert.deepEqual(rpcCalls.map((c) => c.fn), ['yogi_reserve_step', 'yogi_settle_step']);
  assert.equal(rpcCalls[1].args.p_actual_micro_krw, 2_420_000);

  // 3. If fallback ALSO fails (400), billing.rollback IS called cleanly
  let rollbackCalled = 0;
  await assert.rejects(
    () => runWebSearch({
      env: miniEnv,
      config: miniConfig,
      query: 'test failure',
      locale: 'en',
      searchContextSize: 'medium',
      send: async () => new Response(JSON.stringify({ error: { type: 'invalid_request_error' } }), {
        status: 400,
        headers: { 'content-type': 'application/json' },
      }),
      billing: {
        settle: async () => { throw new Error('must not settle'); },
        rollback: async () => { rollbackCalled += 1; },
      },
    }),
    (err) => err?.status === 503
  );
  assert.equal(rollbackCalled, 1);
});

test('v2.7 checkout passes p_allow_cycle_switch and status returns billingMonths, provider, and cancelAtPeriodEnd', async () => {
  const v27Env = makeEnv({
    GROBLE_PRO_MONTHLY_CHECKOUT_URL: 'https://www.groble.im/products/pro_m_v27',
    GROBLE_PRO_MONTHLY_PRODUCT_ID: 'pro_m_v27',
    GROBLE_PRO_MONTHLY_PRICE_KRW: '9900',
    GROBLE_PRO_ANNUAL_CHECKOUT_URL: 'https://www.groble.im/products/pro_y_v27',
    GROBLE_PRO_ANNUAL_PRODUCT_ID: 'pro_y_v27',
    GROBLE_PRO_ANNUAL_PRICE_KRW: '99000',
  });
  const checkoutRpcs = [];
  const handler = createHandler(v27Env, async (url, init) => {
    const href = String(url);
    if (href.endsWith('/auth/v1/user')) {
      return Response.json({ id: USER_ID, email: 'cycle@example.com', identities: [{ provider: 'google' }] });
    }
    if (href.endsWith('/rest/v1/rpc/yogi_create_checkout')) {
      const args = JSON.parse(init.body);
      checkoutRpcs.push(args);
      return Response.json({ ref: ORDER_REF });
    }
    if (href.endsWith('/rest/v1/rpc/yogi_status')) {
      return Response.json({
        plan: 'pro',
        isPaid: true,
        trial: false,
        trialEligible: false,
        billingMonths: 1,
        provider: 'groble',
        currency: 'KRW',
        cancelAtPeriodEnd: true,
        usagePeriod: 'month',
        maxSteps: 256,
        maxModelCalls: 515,
        usage: { unit: 'credits', used: 100, limit: 2225, resetsAt: '2027-01-01T00:00:00Z' },
      });
    }
    throw new Error('Unexpected fetch: ' + href);
  });

  const callApi = (body) => handler(new Request('https://zozcmydtvlqinyvevigs.supabase.co/functions/v1/yogi-api', {
    method: 'POST',
    headers: { origin: EXT_ORIGIN, authorization: 'Bearer valid.jwt', 'content-type': 'application/json' },
    body: JSON.stringify(body),
  }));

  const stRes = await callApi({ action: 'status' });
  assert.equal(stRes.status, 200);
  const st = await stRes.json();
  assert.equal(st.billingMonths, 1);
  assert.equal(st.provider, 'groble');
  assert.equal(st.cancelAtPeriodEnd, true);

  const chk1 = await callApi({ action: 'checkout', tier: 'pro', months: 12, currency: 'KRW' });
  assert.equal(chk1.status, 200);
  const chk2 = await callApi({ action: 'checkout', tier: 'pro', months: 12, currency: 'KRW', allowCycleSwitch: true });
  assert.equal(chk2.status, 200);

  assert.equal(checkoutRpcs[0].p_allow_cycle_switch, false);
  assert.equal(checkoutRpcs[1].p_allow_cycle_switch, true);
});

test('v2.7 fill_vault_credential tool schema, instructions, and strict vaultMatches secret stripping', async () => {
  const vaultTool = AGENT_TOOLS.find((t) => t.name === 'fill_vault_credential');
  assert.ok(vaultTool, 'fill_vault_credential must exist in AGENT_TOOLS');
  assert.deepEqual(vaultTool.parameters.required, ['vaultId', 'reason']);
  assert.equal(vaultTool.parameters.properties.vaultId.type, 'string');
  assert.equal(vaultTool.parameters.properties.usernameRef.type, 'string');
  assert.equal(vaultTool.parameters.properties.passwordRef.type, 'string');
  assert.equal(vaultTool.parameters.properties.submit.type, 'boolean');
  assert.equal(vaultTool.parameters.properties.reason.type, 'string');

  for (const locale of ['ko', 'en']) {
    const prompt = buildAgentInstructions(locale, 'auto');
    assert.match(prompt, /fill_vault_credential/);
    assert.match(prompt, /observation\.vaultMatches/);
    assert.match(prompt, /batch_actions/);
    assert.match(prompt, /finish/);
  }

  // Direct sanitizeObservation strips accidental secret fields
  const directSanitized = sanitizeObservation({
    goal: '로그인해줘',
    vaultMatches: [
      {
        id: 'v_1',
        label: 'Naver Main',
        domain: 'naver.com',
        usernameHint: 'ho***@naver.com',
        password: 'SUPER_SECRET_PASSWORD',
        secret: 'TOP_SECRET',
        username: 'raw_username',
      },
    ],
  });
  assert.deepEqual(directSanitized.vaultMatches, [
    { id: 'v_1', label: 'Naver Main', domain: 'naver.com', usernameHint: 'ho***@naver.com' },
  ]);

  // End-to-end handler agent_step strips accidental password/secret keys before calling OpenAI
  let capturedBody = null;
  const handler = createHandler(makeEnv(), async (url, init) => {
    const href = String(url);
    if (href.endsWith('/auth/v1/user')) {
      return Response.json({ id: USER_ID, email: 'vault@example.com', identities: [{ provider: 'google' }] });
    }
    if (href.includes('/rest/v1/rpc/')) {
      const fn = href.split('/rest/v1/rpc/')[1];
      if (fn === 'yogi_reserve_step') {
        return Response.json({
          allowed: true,
          plan: 'pro',
          unit: 'credits',
          windowKey: 'paid/m_1/w/0',
          reservedMicroKrw: 4_500_000_000,
          maxSteps: 256,
          maxModelCalls: 515,
        });
      }
      if (fn === 'yogi_bound_step') return Response.json({ allowed: true, reservedMicroKrw: JSON.parse(init.body).p_bound_micro_krw });
      return Response.json(true);
    }
    if (href === 'https://api.openai.com/v1/responses') {
      capturedBody = JSON.parse(init.body);
      return Response.json({
        id: 'resp_vault_1',
        status: 'completed',
        usage: { input_tokens: 900, input_tokens_details: { cached_tokens: 0 }, output_tokens: 50 },
        output: [
          {
            type: 'function_call',
            call_id: 'call_vault_1',
            name: 'fill_vault_credential',
            arguments: JSON.stringify({ vaultId: 'v_1', usernameRef: 'e1', passwordRef: 'e2', submit: true, reason: '저장된 계정으로 로그인하는 중' }),
          },
        ],
      });
    }
    throw new Error('Unexpected fetch: ' + href);
  });

  const res = await handler(new Request('https://zozcmydtvlqinyvevigs.supabase.co/functions/v1/yogi-api', {
    method: 'POST',
    headers: { origin: EXT_ORIGIN, authorization: 'Bearer valid.jwt', 'content-type': 'application/json' },
    body: JSON.stringify({
      action: 'agent_step',
      taskId: TASK_ID,
      observationId: OBS_ID,
      observation: {
        goal: '네이버 로그인해줘',
        locale: 'ko',
        mode: 'auto',
        url: 'https://nid.naver.com/nidlogin.login',
        scrollPercent: 42.6,
        canScrollDown: true,
        canScrollUp: false,
        vaultMatches: [
          {
            id: 'v_1',
            label: '네이버 개인',
            domain: 'naver.com',
            usernameHint: 'yo***@naver.com',
            password: 'MUST_NEVER_REACH_OPENAI',
            token: 'MUST_NEVER_REACH_OPENAI',
          },
        ],
        elements: [
          { ref: 'e1', role: 'textbox', label: '아이디' },
          { ref: 'e2', role: 'textbox', label: '비밀번호' },
        ],
      },
    }),
  }));

  assert.equal(res.status, 200);
  const data = await res.json();
  assert.equal(data.action.tool, 'fill_vault_credential');
  assert.equal(data.action.args.vaultId, 'v_1');

  const rawSentToOpenAI = JSON.stringify(capturedBody);
  assert.ok(!rawSentToOpenAI.includes('MUST_NEVER_REACH_OPENAI'), 'Passwords/secrets MUST NEVER reach OpenAI');
  const forwardedObs = JSON.parse(capturedBody.input[0].content[0].text);
  assert.deepEqual(forwardedObs.vaultMatches, [
    { id: 'v_1', label: '네이버 개인', domain: 'naver.com', usernameHint: 'yo***@naver.com' },
  ]);
  assert.equal(forwardedObs.scrollPercent, 43);
  assert.equal(forwardedObs.canScrollDown, true);
  assert.equal(forwardedObs.canScrollUp, false);
});

test('v2.8 agent_step: structured 16-turn conversationHistory, siteMemory/attachments sanitization, estimateInputTokensLocal & 413 payload caps', async () => {
  // 1. tools.mjs pre-click semantic intelligence + attachment/context instructions
  for (const locale of ['ko', 'en']) {
    const prompt = buildAgentInstructions(locale, 'auto');
    assert.match(prompt, /effectHint/);
    assert.match(prompt, /href/);
    assert.match(prompt, /ariaControls/);
    assert.match(prompt, /siteMemory/);
    assert.match(prompt, /input_file|input_image|attach/i);
  }

  // 2. estimateInputTokensLocal accounts for ALL input turns + input_image + input_file PDF overhead (4000/PDF)
  const singleTurnEst = estimateInputTokensLocal({
    instructions: 'inst',
    tools: [],
    input: [{ role: 'user', content: [{ type: 'input_text', text: 'hello' }] }],
  });
  const multiTurnPdfEst = estimateInputTokensLocal({
    instructions: 'inst',
    tools: [],
    input: [
      { role: 'user', content: [{ type: 'input_text', text: 'A'.repeat(1800) }] },
      { role: 'assistant', content: [{ type: 'output_text', text: 'B'.repeat(1800) }] },
      {
        role: 'user',
        content: [
          { type: 'input_text', text: 'hello' },
          { type: 'input_image', image_url: 'data:image/png;base64,AAAA', detail: 'auto' },
          { type: 'input_file', filename: 'lecture.pdf', file_data: 'data:application/pdf;base64,JVBERi0xLjQK' },
        ],
      },
    ],
  });
  // Must include > 2000 (history text) + 2200 (auto image) + 4000 (PDF) above singleTurnEst
  assert.ok(
    multiTurnPdfEst >= singleTurnEst + 2200 + 4000 + 1000,
    `estimateInputTokensLocal must sum all turns + image + PDF overhead (single=${singleTurnEst}, multi=${multiTurnPdfEst})`
  );

  // 3. sanitizeObservation caps siteMemory <= 600 chars, strips secrets/emails/quoted passwords/bare sk-proj keys, and strips unexpected attachment keys
  const sanitized = sanitizeObservation({
    goal: 'Check assignment',
    siteMemory: {
      host: 'classroom.google.com',
      landmarks: [{ label: 'Contact user@secret.com Bearer sk-secret12345 password = "MyPassword123" sk-proj-abc1234567890xyz', role: 'link', effectHint: 'navigates' }],
      workflows: Array.from({ length: 10 }, (_, i) => ({ goalKind: 'study', summary: 'x'.repeat(120) + i })),
    },
    attachments: [
      { id: 'att_1', name: 'notes.txt', mimeType: 'text/plain', sizeBytes: 100, kind: 'text', text: 'Derivative notes', evilKey: 'drop_me' },
    ],
  });
  const smStr = typeof sanitized.siteMemory === 'string' ? sanitized.siteMemory : JSON.stringify(sanitized.siteMemory);
  assert.ok(smStr.length <= 600, `siteMemory serialized length must be <= 600, got ${smStr.length}`);
  assert.doesNotMatch(smStr, /user@secret\.com|sk-secret12345|MyPassword123|sk-proj-/);
  assert.equal(sanitized.attachments?.[0]?.evilKey, undefined);

  // 4. End-to-end handler agent_step: emits up to 16 prior turns, omits redundant conversationHistory in obs JSON, forwards text+image+pdf attachments, settles exact cost
  const conversationHistory = Array.from({ length: 20 }, (_, i) => ({
    role: i % 2 === 0 ? 'user' : 'agent',
    text: `Turn ${i + 1}: ` + 'C'.repeat(1500),
  }));
  let capturedPayload = null;
  const rpcCalls = [];
  const handler = createHandler(makeEnv(), async (url, init) => {
    const href = String(url);
    if (href.endsWith('/auth/v1/user')) {
      return Response.json({ id: USER_ID, email: 'student@example.com', identities: [{ provider: 'google' }] });
    }
    if (href.includes('/rest/v1/rpc/')) {
      const fn = href.split('/rest/v1/rpc/')[1];
      const args = JSON.parse(init.body);
      rpcCalls.push({ fn, args });
      if (fn === 'yogi_reserve_step') {
        return Response.json({
          allowed: true,
          plan: 'pro',
          unit: 'credits',
          windowKey: 'paid/m_1/w/0',
          reservedMicroKrw: 4_500_000_000,
          maxSteps: 256,
          maxModelCalls: 515,
        });
      }
      if (fn === 'yogi_bound_step') return Response.json({ allowed: true, reservedMicroKrw: args.p_bound_micro_krw });
      return Response.json(true);
    }
    if (href === 'https://api.openai.com/v1/responses/input_tokens') {
      return Response.json({ object: 'response.input_tokens', input_tokens: 4200 });
    }
    if (href === 'https://api.openai.com/v1/responses') {
      capturedPayload = JSON.parse(init.body);
      return Response.json({
        id: 'resp_v28_multi',
        status: 'completed',
        usage: { input_tokens: 4200, input_tokens_details: { cached_tokens: 0 }, output_tokens: 80 },
        output: [
          {
            type: 'function_call',
            call_id: 'call_v28_1',
            name: 'finish',
            arguments: JSON.stringify({ summary: '첨부 자료와 이전 대화를 반영해 완료했어요.' }),
          },
        ],
      });
    }
    throw new Error('Unexpected fetch: ' + href);
  });

  const postAgentStep = (observation) => handler(new Request('https://zozcmydtvlqinyvevigs.supabase.co/functions/v1/yogi-api', {
    method: 'POST',
    headers: { origin: EXT_ORIGIN, authorization: 'Bearer valid.jwt', 'content-type': 'application/json' },
    body: JSON.stringify({
      action: 'agent_step',
      taskId: TASK_ID,
      observationId: OBS_ID,
      observation,
    }),
  }));

  const res = await postAgentStep({
    goal: '방금 첨부한 PDF랑 이미지 참고해서 요약해줘',
    locale: 'ko',
    mode: 'auto',
    url: 'https://classroom.google.com/c/123',
    conversationHistory,
    extractedData: 'D'.repeat(5500),
    siteMemory: { host: 'classroom.google.com', landmarks: [{ label: '과제', role: 'link', effectHint: 'navigates' }], workflows: [] },
    attachments: [
      { id: 'a1', name: 'syllabus.txt', mimeType: 'text/plain', sizeBytes: 120, kind: 'text', text: 'Week 4 derivatives' },
      { id: 'a2', name: 'graph.png', mimeType: 'image/png', sizeBytes: 512, kind: 'image', dataUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=' },
      { id: 'a3', name: 'lecture.pdf', mimeType: 'application/pdf', sizeBytes: 1024, kind: 'pdf', dataUrl: 'data:application/pdf;base64,JVBERi0xLjQK' },
    ],
    elements: [{ ref: 'e1', role: 'link', label: '과제', effectHint: 'navigates', href: '/c/123/a' }],
  });

  assert.equal(res.status, 200);
  // 16 prior turns + 1 final observation turn = 17 input items
  assert.equal(capturedPayload.input.length, 17, 'agent_step must keep last 16 prior turns + 1 current turn');
  assert.equal(capturedPayload.input[0].role, 'user');
  assert.equal(capturedPayload.input[0].content[0].type, 'input_text');
  assert.match(capturedPayload.input[0].content[0].text, /^Turn 5:/);
  assert.ok(capturedPayload.input[0].content[0].text.length <= 1400, 'Each prior turn capped <= 1400 chars');
  assert.equal(capturedPayload.input[1].role, 'assistant');
  assert.equal(capturedPayload.input[1].content[0].type, 'output_text');

  const finalTurn = capturedPayload.input[16];
  assert.equal(finalTurn.role, 'user');
  const finalObs = JSON.parse(finalTurn.content[0].text);
  assert.equal(finalObs.conversationHistory, undefined, 'Redundant conversationHistory must be stripped from observation JSON');
  assert.ok(finalObs.extractedData && finalObs.extractedData.length <= 6000 && finalObs.extractedData.length > 4000);
  assert.ok(finalTurn.content.some((p) => p.type === 'input_text' && p.text.includes('Week 4 derivatives')));
  assert.ok(finalTurn.content.some((p) => p.type === 'input_image' && p.image_url.startsWith('data:image/png;base64,')));
  assert.ok(finalTurn.content.some((p) => p.type === 'input_file' && p.filename === 'lecture.pdf' && p.file_data.startsWith('data:application/pdf;base64,')));
  assert.deepEqual(rpcCalls.map((c) => c.fn), ['yogi_reserve_step', 'yogi_bound_step', 'yogi_settle_step']);

  // 5. Reject oversized combined binary attachments (> 4.5 MB base64) or >1 binary PDF cleanly with HTTP 413
  const bigB64 = 'A'.repeat(4_600_000);
  const tooBigRes = await postAgentStep({
    goal: 'Read huge attachments',
    locale: 'en',
    mode: 'auto',
    attachments: [
      { id: 'big1', name: 'huge.pdf', mimeType: 'application/pdf', sizeBytes: 3_400_000, kind: 'pdf', dataUrl: `data:application/pdf;base64,${bigB64}` },
    ],
  });
  assert.equal(tooBigRes.status, 413);
  const tooBigErr = await tooBigRes.json();
  assert.equal(tooBigErr.code, 'invalid');

  // 6. 5xx from OpenAI rolls back reserved credits cleanly
  const rollbackRpcs = [];
  const errHandler = createHandler(makeEnv(), async (url, init) => {
    const href = String(url);
    if (href.endsWith('/auth/v1/user')) {
      return Response.json({ id: USER_ID, email: 'student@example.com', identities: [{ provider: 'google' }] });
    }
    if (href.includes('/rest/v1/rpc/')) {
      const fn = href.split('/rest/v1/rpc/')[1];
      rollbackRpcs.push(fn);
      if (fn === 'yogi_reserve_step') {
        return Response.json({ allowed: true, plan: 'pro', unit: 'credits', reservedMicroKrw: 4_500_000_000, maxSteps: 256, maxModelCalls: 515 });
      }
      if (fn === 'yogi_bound_step') {
        const args = JSON.parse(init.body);
        return Response.json({ allowed: true, reservedMicroKrw: args.p_bound_micro_krw });
      }
      return Response.json(true);
    }
    if (href === 'https://api.openai.com/v1/responses') {
      return new Response('Upstream error', { status: 502 });
    }
    throw new Error('Unexpected fetch: ' + href);
  });
  const failRes = await errHandler(new Request('https://zozcmydtvlqinyvevigs.supabase.co/functions/v1/yogi-api', {
    method: 'POST',
    headers: { origin: EXT_ORIGIN, authorization: 'Bearer valid.jwt', 'content-type': 'application/json' },
    body: JSON.stringify({
      action: 'agent_step',
      taskId: TASK_ID,
      observationId: OBS_ID,
      observation: { goal: 'Test 5xx rollback', locale: 'en', mode: 'auto', conversationHistory: [{ role: 'user', text: 'hi' }] },
    }),
  }));
  assert.equal(failRes.status, 502);
  assert.ok(rollbackRpcs.includes('yogi_rollback_step'));
});

test('v2.8 web_search & code_interpreter: contextual conversationHistory + attachmentsContext, dynamic upperHold & 400 fallback', async () => {
  const openAiBodies = [];
  const rpcCalls = [];
  let wsAttempt = 0;
  const handler = createHandler(makeEnv({ YOGI_SEARCH_MODEL: 'gpt-5.4-mini' }), async (url, init) => {
    const href = String(url);
    if (href.endsWith('/auth/v1/user')) {
      return Response.json({ id: USER_ID, email: 'ws28@example.com', identities: [{ provider: 'google' }] });
    }
    if (href.includes('/rest/v1/rpc/')) {
      const fn = href.split('/rest/v1/rpc/')[1];
      const args = JSON.parse(init.body);
      rpcCalls.push({ fn, args });
      if (fn === 'yogi_consume_feature_quota') return Response.json({ allowed: true, plan: 'pro' });
      if (fn === 'yogi_reserve_step') {
        return Response.json({
          allowed: true,
          plan: 'pro',
          unit: 'credits',
          windowKey: 'paid/m_1/w/0',
          reservedMicroKrw: 50_000_000,
          maxSteps: 256,
          maxModelCalls: 515,
        });
      }
      return Response.json(true);
    }
    if (href === 'https://api.openai.com/v1/responses') {
      const body = JSON.parse(init.body);
      openAiBodies.push(body);
      if (body.tools?.some((t) => t.type === 'web_search')) {
        wsAttempt += 1;
        if (wsAttempt === 1) {
          return new Response(JSON.stringify({ error: { type: 'invalid_request_error', message: 'fallback test' } }), {
            status: 400,
            headers: { 'content-type': 'application/json' },
          });
        }
      }
      if (body.tools?.some((t) => t.type === 'code_interpreter')) {
        return Response.json({
          id: 'resp_ci_v28',
          status: 'completed',
          usage: { input_tokens: 1500, output_tokens: 120 },
          output: [{ type: 'message', role: 'assistant', content: [{ type: 'output_text', text: '정리된 파일이에요.', annotations: [] }] }],
        });
      }
      return Response.json({
        id: 'resp_ws_v28',
        status: 'completed',
        usage: { input_tokens: 1600, input_tokens_details: { cached_tokens: 0 }, output_tokens: 180 },
        output: [
          {
            type: 'message',
            role: 'assistant',
            content: [{ type: 'output_text', text: '2024년 발표된 양자점 논문이에요.', annotations: [{ type: 'url_citation', title: 'Nature', url: 'https://www.nature.com/' }] }],
          },
        ],
      });
    }
    throw new Error('Unexpected fetch: ' + href);
  });

  // 1. Contextual web_search with conversationHistory + attachmentsContext + image attachment
  const wsRes = await handler(new Request('https://zozcmydtvlqinyvevigs.supabase.co/functions/v1/yogi-api', {
    method: 'POST',
    headers: { origin: EXT_ORIGIN, authorization: 'Bearer valid.jwt', 'content-type': 'application/json' },
    body: JSON.stringify({
      action: 'web_search',
      taskId: TASK_ID,
      observationId: OBS_ID,
      goal: '방금 말한 논문 출판 연도만 알려줘',
      query: '양자점 합성 논문 출판 연도',
      locale: 'ko',
      conversationHistory: [
        { role: 'user', text: '양자점 디스플레이 핵심 논문 찾아줘' },
        { role: 'agent', text: 'QLED 고효율 합성 논문이 대표적이에요.' },
      ],
      attachmentsContext: '첨부 파일 lecture-week4.pdf: Quantum dot synthesis efficiency study',
      attachments: [
        { id: 'img1', name: 'chart.png', mimeType: 'image/png', sizeBytes: 120, kind: 'image', dataUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=' },
      ],
    }),
  }));

  assert.equal(wsRes.status, 200);
  const wsData = await wsRes.json();
  assert.match(wsData.summary, /2024년/);
  assert.equal(openAiBodies.length, 2, 'Should retry 400 with web_search_preview');
  assert.ok(Array.isArray(openAiBodies[0].input), 'Contextual web_search must send structured input turns');
  assert.equal(openAiBodies[0].input[0].role, 'user');
  assert.equal(openAiBodies[0].input[1].role, 'assistant');
  assert.equal(openAiBodies[0].input[1].content[0].type, 'output_text');
  const lastWsTurn = openAiBodies[0].input[openAiBodies[0].input.length - 1];
  assert.ok(lastWsTurn.content.some((p) => p.type === 'input_text' && p.text.includes('lecture-week4.pdf')));
  assert.ok(lastWsTurn.content.some((p) => p.type === 'input_image'));
  assert.deepEqual(rpcCalls.map((c) => c.fn), ['yogi_reserve_step', 'yogi_settle_step']);
  // Dynamic upperHold for history + image must match exact contextual token estimate and strictly exceed plain-query hold
  const wsEnv = makeEnv({ YOGI_SEARCH_MODEL: 'gpt-5.4-mini' });
  const wsQuery = '양자점 합성 논문 출판 연도';
  const plainTokens = estimateWebSearchInputTokens({ query: wsQuery, locale: 'ko' });
  const ctxTokens = estimateWebSearchInputTokens({
    query: wsQuery,
    locale: 'ko',
    conversationHistory: [
      { role: 'user', text: '양자점 디스플레이 핵심 논문 찾아줘' },
      { role: 'agent', text: 'QLED 고효율 합성 논문이 대표적이에요.' },
    ],
    attachmentsContext: '첨부 파일 lecture-week4.pdf: Quantum dot synthesis efficiency study',
    attachments: [
      { id: 'img1', name: 'chart.png', mimeType: 'image/png', sizeBytes: 120, kind: 'image', dataUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=' },
    ],
  });
  const plainQueryHold = reserveCostMicro(wsEnv, 'gpt-5.4-mini', plainTokens, 1600);
  const expectedContextualHold = reserveCostMicro(wsEnv, 'gpt-5.4-mini', ctxTokens, 1600);
  assert.equal(rpcCalls[0].args.p_reserve_micro_krw, expectedContextualHold);
  assert.ok(rpcCalls[0].args.p_reserve_micro_krw > plainQueryHold, 'Contextual web_search hold must strictly exceed plain-query hold');

  // 1b. Tight-budget web_search: (a) partial remaining budget binary-search bounds max_output_tokens (< 1600) with zero-overage settle;
  //     (b) critically tight budget (< estInput + MIN_OUTPUT_TOKENS) returns 429 insufficient_credits + rolls back reservation!
  const partialCapMicro = reserveCostMicro(wsEnv, 'gpt-5.4-mini', plainTokens, 900);
  const tightRpcs = [];
  const tightOpenAiBodies = [];
  let tightReserveMicro = partialCapMicro;
  const tightHandler = createHandler(wsEnv, async (url, init) => {
    const href = String(url);
    if (href.endsWith('/auth/v1/user')) {
      return Response.json({ id: USER_ID, email: 'tightws@example.com', identities: [{ provider: 'google' }] });
    }
    if (href.includes('/rest/v1/rpc/')) {
      const fn = href.split('/rest/v1/rpc/')[1];
      const args = JSON.parse(init.body);
      tightRpcs.push({ fn, args });
      if (fn === 'yogi_reserve_step') {
        return Response.json({
          allowed: true,
          plan: 'pro',
          unit: 'credits',
          windowKey: 'paid/m_1/w/0',
          reservedMicroKrw: tightReserveMicro,
          maxSteps: 256,
          maxModelCalls: 515,
        });
      }
      return Response.json(true);
    }
    if (href === 'https://api.openai.com/v1/responses') {
      const body = JSON.parse(init.body);
      tightOpenAiBodies.push(body);
      return Response.json({
        id: 'resp_ws_tight',
        status: 'completed',
        usage: { input_tokens: plainTokens, input_tokens_details: { cached_tokens: 0 }, output_tokens: 900 },
        output: [{ type: 'message', role: 'assistant', content: [{ type: 'output_text', text: '요약', annotations: [] }] }],
      });
    }
    throw new Error('Unexpected fetch: ' + href);
  });

  const partialRes = await tightHandler(new Request('https://zozcmydtvlqinyvevigs.supabase.co/functions/v1/yogi-api', {
    method: 'POST',
    headers: { origin: EXT_ORIGIN, authorization: 'Bearer valid.jwt', 'content-type': 'application/json' },
    body: JSON.stringify({
      action: 'web_search',
      taskId: TASK_ID,
      observationId: '77777777-7777-4777-8777-777777777777',
      goal: wsQuery,
      query: wsQuery,
      locale: 'ko',
    }),
  }));
  assert.equal(partialRes.status, 200);
  assert.ok(tightOpenAiBodies[0].max_output_tokens >= PRESERVED_PRICING.MIN_OUTPUT_TOKENS);
  assert.ok(tightOpenAiBodies[0].max_output_tokens < 1600, `Expected bounded max_output_tokens < 1600, got ${tightOpenAiBodies[0].max_output_tokens}`);
  assert.deepEqual(tightRpcs.map((c) => c.fn), ['yogi_reserve_step', 'yogi_settle_step']);
  assert.ok(tightRpcs[1].args.p_actual_micro_krw <= partialCapMicro);

  // (b) Critically tight budget (< estInput + 512) -> 429 insufficient_credits + rollback without calling OpenAI
  tightRpcs.length = 0;
  tightOpenAiBodies.length = 0;
  tightReserveMicro = reserveCostMicro(wsEnv, 'gpt-5.4-mini', plainTokens, 512) - 1;
  const criticalRes = await tightHandler(new Request('https://zozcmydtvlqinyvevigs.supabase.co/functions/v1/yogi-api', {
    method: 'POST',
    headers: { origin: EXT_ORIGIN, authorization: 'Bearer valid.jwt', 'content-type': 'application/json' },
    body: JSON.stringify({
      action: 'web_search',
      taskId: TASK_ID,
      observationId: '88888888-8888-4888-8888-888888888888',
      goal: wsQuery,
      query: wsQuery,
      locale: 'ko',
    }),
  }));
  assert.equal(criticalRes.status, 429);
  const critData = await criticalRes.json();
  assert.equal(critData.quotaState, 'insufficient_credits');
  assert.equal(tightOpenAiBodies.length, 0, 'Must NOT call OpenAI when remaining budget < estInput + MIN_OUTPUT_TOKENS');
  assert.deepEqual(tightRpcs.map((c) => c.fn), ['yogi_reserve_step', 'yogi_rollback_step']);

  // 2. code_interpreter accepts attachments and folds text excerpts cleanly without exceeding 12,000 chars
  openAiBodies.length = 0;
  const ciRes = await handler(new Request('https://zozcmydtvlqinyvevigs.supabase.co/functions/v1/yogi-api', {
    method: 'POST',
    headers: { origin: EXT_ORIGIN, authorization: 'Bearer valid.jwt', 'content-type': 'application/json' },
    body: JSON.stringify({
      action: 'code_interpreter',
      taskId: TASK_ID,
      observationId: '66666666-6666-4666-8666-666666666666',
      task: '첨부 자료로 발표용 요약 문서 만들어줘',
      outputFormat: 'docx',
      dataSummary: '기본 데이터',
      attachments: [
        { id: 't1', name: 'notes.md', mimeType: 'text/markdown', sizeBytes: 50, kind: 'text', text: 'ATTACHMENT_EXCERPT_MARKER' },
      ],
      locale: 'ko',
    }),
  }));
  assert.equal(ciRes.status, 200);
  assert.match(JSON.stringify(openAiBodies[0]), /ATTACHMENT_EXCERPT_MARKER/);
});

test('v2.9 migration 0007 defines referral schema, strict RLS, RPCs, unlimited milestones & Groble/Polar webhook hooks', async () => {
  const sql7 = fs.readFileSync(
    path.join(__dirname, '../migrations/202612060007_yogi_v2_9_referrals.sql'),
    'utf8'
  );

  // 1. Tables, constraints, and strict RLS (service_role RPC access only — zero direct client policies)
  assert.match(sql7, /create table if not exists yogi\.referral_codes/i);
  assert.match(sql7, /code text not null unique check \(code ~ '\^\[A-Z2-9\]\{6,16\}\$'\)/i);
  assert.match(sql7, /create table if not exists yogi\.referrals/i);
  assert.match(sql7, /referred_user_id uuid not null unique references auth\.users\(id\) on delete cascade/i);
  assert.match(sql7, /status text not null default 'attributed' check \(status in \('attributed', 'qualified', 'revoked'\)\)/i);
  assert.match(sql7, /qualified_event_id text unique/i);
  assert.match(sql7, /qualified_plan_tier text check \(qualified_plan_tier is null or qualified_plan_tier in \('pro', 'max'\)\)/i);
  assert.match(sql7, /constraint yogi_no_self_referral check \(referrer_user_id <> referred_user_id\)/i);
  assert.match(sql7, /create table if not exists yogi\.referral_rewards/i);
  assert.match(sql7, /reward_key text not null unique/i);
  assert.match(sql7, /reward_kind text not null check \(reward_kind in \('pro_month', 'max_month_milestone', 'max_year_milestone'\)\)/i);
  assert.match(sql7, /credits_micro_krw bigint not null check \(credits_micro_krw > 0\)/i);

  assert.match(sql7, /alter table yogi\.referral_codes enable row level security/i);
  assert.match(sql7, /alter table yogi\.referrals enable row level security/i);
  assert.match(sql7, /alter table yogi\.referral_rewards enable row level security/i);
  assert.match(sql7, /revoke all on table yogi\.referral_codes, yogi\.referrals, yogi\.referral_rewards[\s\S]*from public, anon, authenticated/i);
  assert.doesNotMatch(sql7, /create policy/i, 'Referral tables must have ZERO direct client RLS policies');

  // 2. RPC definitions, safe alphabet, reward amounts, security definer, search_path, grants
  assert.match(sql7, /create or replace function public\.yogi_get_or_create_referral_summary\(p_user_id uuid\)/i);
  assert.match(sql7, /ABCDEFGHJKLMNPQRSTUVWXYZ23456789/);
  assert.match(sql7, /https:\/\/yogi-yogi\.vercel\.app\/\?ref=/);
  assert.match(sql7, /create or replace function public\.yogi_claim_referral\(/i);
  assert.match(sql7, /'invalid_code'/);
  assert.match(sql7, /'self_referral'/);
  assert.match(sql7, /'already_claimed'/);
  assert.match(sql7, /'already_paid'/);
  assert.match(sql7, /create or replace function yogi\.grant_referral_rewards_for_paid_sub\(/i);
  assert.match(sql7, /set search_path = public, yogi/i);
  assert.match(sql7, /ref_base:/);
  assert.match(sql7, /8900000000/);
  assert.match(sql7, /ref_milestone_5:/);
  assert.match(sql7, /18900000000/);
  assert.match(sql7, /ref_milestone_10:/);
  assert.match(sql7, /226800000000/);
  assert.match(sql7, /on conflict \(reward_key\) do nothing[\s\S]*returning id/i);
  assert.match(sql7, /extra_credit_micro = yogi\.accounts\.extra_credit_micro \+ excluded\.extra_credit_micro/i);

  // 3. Both Groble and Polar webhook RPCs preserve exact signatures and invoke referral helper strictly on paid subscriptions
  const grobleBlock = sql7.slice(sql7.indexOf('create or replace function public.yogi_apply_groble_event'), sql7.indexOf('create or replace function public.yogi_apply_polar_event'));
  const polarBlock = sql7.slice(sql7.indexOf('create or replace function public.yogi_apply_polar_event'));
  assert.match(grobleBlock, /p_order_kind text default null/i);
  assert.match(grobleBlock, /if not is_topup and ord\.plan_tier in \('pro', 'max'\) then\s+perform yogi\.grant_referral_rewards_for_paid_sub\(target_user, ord\.plan_tier, p_event_id\);/i);
  assert.match(polarBlock, /p_credit_grant_micro bigint default null/i);
  assert.match(polarBlock, /if eff_order_kind = 'subscription' and eff_tier in \('pro', 'max'\) then\s+perform yogi\.grant_referral_rewards_for_paid_sub\(target_user, eff_tier, p_event_id\);/i);
  assert.match(sql7, /revoke all on function[\s\S]*public\.yogi_get_or_create_referral_summary\(uuid\)[\s\S]*public\.yogi_claim_referral\(uuid, text\)[\s\S]*yogi\.grant_referral_rewards_for_paid_sub\(uuid, text, text\)[\s\S]*from public, anon, authenticated/i);
  assert.match(sql7, /grant execute on function[\s\S]*public\.yogi_get_or_create_referral_summary\(uuid\)[\s\S]*public\.yogi_claim_referral\(uuid, text\)[\s\S]*to service_role/i);
  assert.doesNotMatch(sql7, /create table[^;]*(routine|schedule)/i);
  assert.doesNotMatch(sql7, /\b(cron|alarms)\b/i);

  // 4. Stateful end-to-end simulation of referral attribution, idempotency, anti-abuse, milestones (5 & 10), and unlimited 11+
  const SAFE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const dbState = {
    codesByUser: new Map(),
    userByCode: new Map(),
    referralsByReferred: new Map(), // referredUserId -> { referrerUserId, referredUserId, code, status, qualifiedEventId, qualifiedPlanTier }
    rewardsByKey: new Map(), // rewardKey -> { referrerUserId, referredUserId, rewardKind, creditsMicroKrw, sourceEventId }
    extraCreditMicroByUser: new Map(),
    paidSubUsers: new Set(),
    seenEvents: new Set(),
  };

  function getOrCreateSummary(userId) {
    let code = dbState.codesByUser.get(userId);
    if (!code) {
      for (let attempt = 0; attempt < 24; attempt++) {
        const bytes = crypto.randomBytes(8);
        let cand = '';
        for (let i = 0; i < 8; i++) cand += SAFE_ALPHABET[bytes[i] % 32];
        if (!dbState.userByCode.has(cand)) {
          code = cand;
          dbState.codesByUser.set(userId, code);
          dbState.userByCode.set(code, userId);
          break;
        }
      }
    }
    let qualifiedCount = 0;
    let pendingCount = 0;
    for (const r of dbState.referralsByReferred.values()) {
      if (r.referrerUserId === userId) {
        if (r.status === 'qualified') qualifiedCount += 1;
        else if (r.status === 'attributed') pendingCount += 1;
      }
    }
    let totalMicro = 0;
    for (const rw of dbState.rewardsByKey.values()) {
      if (rw.referrerUserId === userId) totalMicro += rw.creditsMicroKrw;
    }
    const referredRow = dbState.referralsByReferred.get(userId);
    const nextMilestone = qualifiedCount < 5
      ? { target: 5, rewardCredits: 18900, remaining: 5 - qualifiedCount }
      : (qualifiedCount < 10
          ? { target: 10, rewardCredits: 226800, remaining: 10 - qualifiedCount }
          : null);
    return {
      code,
      inviteUrl: `https://yogi-yogi.vercel.app/?ref=${code}`,
      qualifiedCount,
      pendingCount,
      totalEarnedCredits: Math.floor(totalMicro / 1_000_000),
      nextMilestone,
      milestones: {
        fiveReached: qualifiedCount >= 5 || dbState.rewardsByKey.has(`ref_milestone_5:${userId}`),
        tenReached: qualifiedCount >= 10 || dbState.rewardsByKey.has(`ref_milestone_10:${userId}`),
      },
      referredByCode: referredRow && (referredRow.status === 'attributed' || referredRow.status === 'qualified')
        ? referredRow.code
        : null,
    };
  }

  function claimReferral(referredUserId, rawCode) {
    const code = String(rawCode || '').trim().toUpperCase();
    if (!/^[A-Z2-9]{6,16}$/.test(code)) return { ok: false, error: 'invalid_code' };
    const referrerUserId = dbState.userByCode.get(code);
    if (!referrerUserId) return { ok: false, error: 'invalid_code' };
    if (referrerUserId === referredUserId) return { ok: false, error: 'self_referral' };
    if (dbState.referralsByReferred.has(referredUserId)) return { ok: false, error: 'already_claimed' };
    if (dbState.paidSubUsers.has(referredUserId)) return { ok: false, error: 'already_paid' };
    dbState.referralsByReferred.set(referredUserId, {
      referrerUserId,
      referredUserId,
      code,
      status: 'attributed',
      qualifiedEventId: null,
      qualifiedPlanTier: null,
    });
    return { ok: true, claimed: true, code };
  }

  function applyBillingEvent({ eventId, kind, orderKind, planTier, userId }) {
    if (dbState.seenEvents.has(eventId)) return 'duplicate';
    dbState.seenEvents.add(eventId);
    if (orderKind === 'topup') return 'applied';
    if (kind === 'paid' && (planTier === 'pro' || planTier === 'max')) {
      dbState.paidSubUsers.add(userId);
      const ref = dbState.referralsByReferred.get(userId);
      if (ref && ref.status === 'attributed' && ref.referrerUserId !== userId) {
        ref.status = 'qualified';
        ref.qualifiedEventId = eventId;
        ref.qualifiedPlanTier = planTier;
        let totalGrant = 0;
        const baseKey = `ref_base:${userId}`;
        if (!dbState.rewardsByKey.has(baseKey)) {
          dbState.rewardsByKey.set(baseKey, {
            referrerUserId: ref.referrerUserId,
            referredUserId: userId,
            rewardKind: 'pro_month',
            creditsMicroKrw: 8_900_000_000,
            sourceEventId: eventId,
          });
          totalGrant += 8_900_000_000;
        }
        let qCount = 0;
        for (const r of dbState.referralsByReferred.values()) {
          if (r.referrerUserId === ref.referrerUserId && r.status === 'qualified') qCount += 1;
        }
        if (qCount >= 5) {
          const m5Key = `ref_milestone_5:${ref.referrerUserId}`;
          if (!dbState.rewardsByKey.has(m5Key)) {
            dbState.rewardsByKey.set(m5Key, {
              referrerUserId: ref.referrerUserId,
              referredUserId: userId,
              rewardKind: 'max_month_milestone',
              creditsMicroKrw: 18_900_000_000,
              sourceEventId: eventId,
            });
            totalGrant += 18_900_000_000;
          }
        }
        if (qCount >= 10) {
          const m10Key = `ref_milestone_10:${ref.referrerUserId}`;
          if (!dbState.rewardsByKey.has(m10Key)) {
            dbState.rewardsByKey.set(m10Key, {
              referrerUserId: ref.referrerUserId,
              referredUserId: userId,
              rewardKind: 'max_year_milestone',
              creditsMicroKrw: 226_800_000_000,
              sourceEventId: eventId,
            });
            totalGrant += 226_800_000_000;
          }
        }
        if (totalGrant > 0) {
          dbState.extraCreditMicroByUser.set(
            ref.referrerUserId,
            (dbState.extraCreditMicroByUser.get(ref.referrerUserId) || 0) + totalGrant
          );
        }
      }
    }
    return 'applied';
  }

  const referrer = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const s0 = getOrCreateSummary(referrer);
  assert.match(s0.code, /^[A-Z2-9]{8}$/);
  assert.doesNotMatch(s0.code, /[0O1I]/);
  assert.equal(s0.inviteUrl, `https://yogi-yogi.vercel.app/?ref=${s0.code}`);
  assert.equal(getOrCreateSummary(referrer).code, s0.code, 'Code creation must be idempotent');
  assert.deepEqual(s0.nextMilestone, { target: 5, rewardCredits: 18900, remaining: 5 });
  assert.deepEqual(s0.milestones, { fiveReached: false, tenReached: false });

  // Anti-abuse checks
  assert.deepEqual(claimReferral(referrer, s0.code), { ok: false, error: 'self_referral' });
  assert.deepEqual(claimReferral('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'NOPE9999'), { ok: false, error: 'invalid_code' });

  const alreadyPaidUser = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
  applyBillingEvent({ eventId: 'evt_prepaid', kind: 'paid', orderKind: 'subscription', planTier: 'pro', userId: alreadyPaidUser });
  assert.deepEqual(claimReferral(alreadyPaidUser, s0.code), { ok: false, error: 'already_paid' });

  // Invite 12 unique friends
  const friends = Array.from({ length: 12 }, (_, idx) => `00000000-0000-4000-8000-${String(idx + 1).padStart(12, '0')}`);
  for (const f of friends) {
    assert.deepEqual(claimReferral(f, s0.code), { ok: true, claimed: true, code: s0.code });
  }
  // Duplicate claim rejected
  assert.deepEqual(claimReferral(friends[0], s0.code), { ok: false, error: 'already_claimed' });
  assert.equal(getOrCreateSummary(referrer).pendingCount, 12);
  assert.equal(getOrCreateSummary(referrer).qualifiedCount, 0);
  assert.equal(dbState.extraCreditMicroByUser.get(referrer) || 0, 0);

  // Non-qualifying events (top-up, refund, cancel) grant 0 credits
  applyBillingEvent({ eventId: 'evt_topup_1', kind: 'paid', orderKind: 'topup', planTier: 'pro', userId: friends[0] });
  applyBillingEvent({ eventId: 'evt_cancel_1', kind: 'cancel', orderKind: 'subscription', planTier: 'pro', userId: friends[0] });
  assert.equal(dbState.extraCreditMicroByUser.get(referrer) || 0, 0);
  assert.equal(getOrCreateSummary(referrer).qualifiedCount, 0);

  // Friend 1 pays Pro (Groble) -> +8,900 credits; duplicate webhook & month-2 renewal MUST NOT double-credit
  applyBillingEvent({ eventId: 'evt_f1_groble', kind: 'paid', orderKind: 'subscription', planTier: 'pro', userId: friends[0] });
  assert.equal(dbState.extraCreditMicroByUser.get(referrer), 8_900_000_000);
  applyBillingEvent({ eventId: 'evt_f1_groble', kind: 'paid', orderKind: 'subscription', planTier: 'pro', userId: friends[0] });
  applyBillingEvent({ eventId: 'evt_f1_renewal', kind: 'paid', orderKind: 'subscription', planTier: 'pro', userId: friends[0] });
  assert.equal(dbState.extraCreditMicroByUser.get(referrer), 8_900_000_000);

  // Friends 2..4 pay (Polar & Groble Pro/Max) -> 4 * 8,900
  for (let i = 1; i < 4; i++) {
    applyBillingEvent({
      eventId: `evt_f${i + 1}`,
      kind: 'paid',
      orderKind: 'subscription',
      planTier: i % 2 === 0 ? 'max' : 'pro',
      userId: friends[i],
    });
  }
  let s4 = getOrCreateSummary(referrer);
  assert.equal(s4.qualifiedCount, 4);
  assert.equal(s4.totalEarnedCredits, 4 * 8900);
  assert.deepEqual(s4.nextMilestone, { target: 5, rewardCredits: 18900, remaining: 1 });
  assert.equal(s4.milestones.fiveReached, false);

  // Friend 5 pays -> +8,900 base + 18,900 Max 1mo milestone!
  applyBillingEvent({ eventId: 'evt_f5_polar', kind: 'paid', orderKind: 'subscription', planTier: 'pro', userId: friends[4] });
  const s5 = getOrCreateSummary(referrer);
  assert.equal(s5.qualifiedCount, 5);
  assert.equal(s5.totalEarnedCredits, 5 * 8900 + 18900);
  assert.equal(dbState.extraCreditMicroByUser.get(referrer), (5 * 8900 + 18900) * 1_000_000);
  assert.deepEqual(s5.milestones, { fiveReached: true, tenReached: false });
  assert.deepEqual(s5.nextMilestone, { target: 10, rewardCredits: 226800, remaining: 5 });

  // Friends 6..9 pay -> +8,900 each (milestone 5 NOT re-awarded)
  for (let i = 5; i < 9; i++) {
    applyBillingEvent({ eventId: `evt_f${i + 1}`, kind: 'paid', orderKind: 'subscription', planTier: 'max', userId: friends[i] });
  }
  assert.equal(getOrCreateSummary(referrer).totalEarnedCredits, 9 * 8900 + 18900);

  // Friend 10 pays -> +8,900 base + 226,800 Max 1yr milestone!
  applyBillingEvent({ eventId: 'evt_f10', kind: 'paid', orderKind: 'subscription', planTier: 'pro', userId: friends[9] });
  const s10 = getOrCreateSummary(referrer);
  assert.equal(s10.qualifiedCount, 10);
  assert.equal(s10.totalEarnedCredits, 10 * 8900 + 18900 + 226800);
  assert.deepEqual(s10.milestones, { fiveReached: true, tenReached: true });
  assert.equal(s10.nextMilestone, null);

  // Friends 11 & 12 (unlimited) -> keep granting +8,900 each without re-awarding milestones
  applyBillingEvent({ eventId: 'evt_f11', kind: 'paid', orderKind: 'subscription', planTier: 'pro', userId: friends[10] });
  applyBillingEvent({ eventId: 'evt_f12', kind: 'paid', orderKind: 'subscription', planTier: 'max', userId: friends[11] });
  const s12 = getOrCreateSummary(referrer);
  assert.equal(s12.qualifiedCount, 12);
  assert.equal(s12.pendingCount, 0);
  assert.equal(s12.totalEarnedCredits, 12 * 8900 + 18900 + 226800);
  assert.equal(dbState.extraCreditMicroByUser.get(referrer), (12 * 8900 + 18900 + 226800) * 1_000_000);
});

test('v2.9 API endpoints: GET/POST status clientVersion, GET /v1/referral, POST /v1/referral/claim & 402/429 quota metadata', async () => {
  const claimRpcCalls = [];
  let claimRpcResponse = { ok: true, claimed: true, code: 'ABCD2345' };
  let reserveResponse = {
    allowed: false,
    reason: 'weekly_limit',
    plan: 'pro',
    usagePeriod: 'week',
    resetsAt: '2026-12-14T00:00:00Z',
    extraCredits: 0,
    usage: { unit: 'credits', used: 2225, limit: 2225, weekly: { used: 2225, limit: 2225 }, monthly: { used: 2225, limit: 8900 } },
  };

  const makeApiHandler = (envOverrides = {}) => createHandler(makeEnv({
    GROBLE_TOPUP_SMALL_PRODUCT_ID: 'tp_s',
    GROBLE_TOPUP_SMALL_URL: 'https://www.groble.im/products/tp_s',
    ...envOverrides,
  }), async (url, init) => {
    const href = String(url);
    if (href.endsWith('/auth/v1/user')) {
      return Response.json({ id: USER_ID, email: 'v29@example.com', identities: [{ provider: 'google' }] });
    }
    if (href.endsWith('/rest/v1/rpc/yogi_status')) {
      return Response.json({
        plan: 'pro',
        isPaid: true,
        trial: false,
        trialEligible: false,
        usagePeriod: 'week',
        maxSteps: 256,
        maxModelCalls: 515,
        usage: { unit: 'credits', used: 100, limit: 2225, resetsAt: '2026-12-14T00:00:00Z' },
      });
    }
    if (href.endsWith('/rest/v1/rpc/yogi_get_or_create_referral_summary')) {
      return Response.json({
        code: 'YOGI7K2M',
        inviteUrl: 'https://yogi-yogi.vercel.app/?ref=YOGI7K2M',
        qualifiedCount: 3,
        pendingCount: 2,
        totalEarnedCredits: 26700,
        nextMilestone: { target: 5, rewardCredits: 18900, remaining: 2 },
        milestones: { fiveReached: false, tenReached: false },
        referredByCode: null,
      });
    }
    if (href.endsWith('/rest/v1/rpc/yogi_claim_referral')) {
      const args = JSON.parse(init.body);
      claimRpcCalls.push(args);
      return Response.json(claimRpcResponse);
    }
    if (href.endsWith('/rest/v1/rpc/yogi_reserve_step')) {
      return Response.json(reserveResponse);
    }
    if (href.endsWith('/rest/v1/rpc/yogi_consume_feature_quota')) {
      return Response.json({ allowed: false, plan: 'free', feature: 'image_generation', reason: 'pro_feature_required', used: 0, limit: 0 });
    }
    if (href.endsWith('/rest/v1/rpc/yogi_rollback_step')) {
      return Response.json(true);
    }
    throw new Error('Unexpected fetch: ' + href);
  });

  // 1. GET /v1/status + POST { action: 'status' } include clientVersion.latest & Chrome Web Store updateUrl
  const defaultHandler = makeApiHandler();
  const getStatusRes = await defaultHandler(new Request('https://zozcmydtvlqinyvevigs.supabase.co/functions/v1/yogi-api/v1/status', {
    method: 'GET',
    headers: { origin: EXT_ORIGIN, authorization: 'Bearer valid.jwt' },
  }));
  assert.equal(getStatusRes.status, 200);
  const getStatus = await getStatusRes.json();
  assert.deepEqual(getStatus.clientVersion, {
    latest: '2.10.0',
    updateUrl: 'https://chromewebstore.google.com/detail/klhgppkgfeldolidgodhgfnchoakdbol',
  });

  const overrideHandler = makeApiHandler({ YOGI_LATEST_EXTENSION_VERSION: '2.9.4' });
  const postStatusRes = await overrideHandler(new Request('https://zozcmydtvlqinyvevigs.supabase.co/functions/v1/yogi-api', {
    method: 'POST',
    headers: { origin: EXT_ORIGIN, authorization: 'Bearer valid.jwt', 'content-type': 'application/json' },
    body: JSON.stringify({ action: 'status' }),
  }));
  assert.equal(postStatusRes.status, 200);
  assert.equal((await postStatusRes.json()).clientVersion.latest, '2.9.4');

  // 2. GET /v1/referral & POST { action: 'referral' } return live referral summary
  const getRefRes = await defaultHandler(new Request('https://zozcmydtvlqinyvevigs.supabase.co/functions/v1/yogi-api/v1/referral', {
    method: 'GET',
    headers: { origin: EXT_ORIGIN, authorization: 'Bearer valid.jwt' },
  }));
  assert.equal(getRefRes.status, 200);
  const refData = await getRefRes.json();
  assert.equal(refData.code, 'YOGI7K2M');
  assert.equal(refData.inviteUrl, 'https://yogi-yogi.vercel.app/?ref=YOGI7K2M');
  assert.equal(refData.qualifiedCount, 3);
  assert.equal(refData.pendingCount, 2);
  assert.equal(refData.totalEarnedCredits, 26700);
  assert.deepEqual(refData.nextMilestone, { target: 5, rewardCredits: 18900, remaining: 2 });
  assert.deepEqual(refData.milestones, { fiveReached: false, tenReached: false });

  // 3. POST /v1/referral/claim extracts ?ref= from full invite URL and normalizes uppercase
  const claimUrlRes = await defaultHandler(new Request('https://zozcmydtvlqinyvevigs.supabase.co/functions/v1/yogi-api/v1/referral/claim', {
    method: 'POST',
    headers: { origin: EXT_ORIGIN, authorization: 'Bearer valid.jwt', 'content-type': 'application/json' },
    body: JSON.stringify({ code: '  https://yogi-yogi.vercel.app/?ref=abcd2345&utm_source=friend  ' }),
  }));
  assert.equal(claimUrlRes.status, 200);
  assert.deepEqual(await claimUrlRes.json(), { ok: true, claimed: true, code: 'ABCD2345' });
  assert.deepEqual(claimRpcCalls.at(-1), { p_referred_user_id: USER_ID, p_code: 'ABCD2345' });

  // 4. POST /v1/referral/claim rejects invalid format client-side (400) without hitting RPC
  const prevCalls = claimRpcCalls.length;
  for (const badCode of ['', '123', 'ABCD01IO', 'https://yogi-yogi.vercel.app/']) {
    const badRes = await defaultHandler(new Request('https://zozcmydtvlqinyvevigs.supabase.co/functions/v1/yogi-api/v1/referral/claim', {
      method: 'POST',
      headers: { origin: EXT_ORIGIN, authorization: 'Bearer valid.jwt', 'content-type': 'application/json' },
      body: JSON.stringify({ code: badCode }),
    }));
    assert.equal(badRes.status, 400);
    const badBody = await badRes.json();
    assert.equal(badBody.error, 'invalid_code');
    assert.equal(badBody.code, 'invalid_code');
  }
  assert.equal(claimRpcCalls.length, prevCalls);

  // 5. POST /v1/referral/claim maps RPC validation rejections cleanly (400/409 with { error, code })
  for (const [rpcErr, expectedStatus] of [
    ['invalid_code', 400],
    ['self_referral', 400],
    ['already_claimed', 409],
    ['already_paid', 409],
  ]) {
    claimRpcResponse = { ok: false, error: rpcErr };
    const rejRes = await defaultHandler(new Request('https://zozcmydtvlqinyvevigs.supabase.co/functions/v1/yogi-api/v1/referral/claim', {
      method: 'POST',
      headers: { origin: EXT_ORIGIN, authorization: 'Bearer valid.jwt', 'content-type': 'application/json' },
      body: JSON.stringify({ code: 'WXYZ2345' }),
    }));
    assert.equal(rejRes.status, expectedStatus);
    const rejBody = await rejRes.json();
    assert.equal(rejBody.error, rpcErr);
    assert.equal(rejBody.code, rpcErr);
  }

  // 6. 429 & 402 credit-exhaustion responses expose code, quotaState, plan, isPaid, trial, reason, zero raw won budget copy
  const postStep = () => defaultHandler(new Request('https://zozcmydtvlqinyvevigs.supabase.co/functions/v1/yogi-api', {
    method: 'POST',
    headers: { origin: EXT_ORIGIN, authorization: 'Bearer valid.jwt', 'content-type': 'application/json' },
    body: JSON.stringify({ action: 'agent_step', taskId: TASK_ID, observationId: OBS_ID, observation: { goal: 'test', locale: 'ko', mode: 'auto' } }),
  }));

  // Paid Pro weekly exhaustion
  const proRes = await postStep();
  assert.equal(proRes.status, 429);
  const proErr = await proRes.json();
  assert.equal(proErr.code, 'weekly_limit');
  assert.equal(proErr.quotaState, 'insufficient_credits');
  assert.equal(proErr.plan, 'pro');
  assert.equal(proErr.isPaid, true);
  assert.equal(proErr.trial, false);
  assert.equal(proErr.reason, 'weekly_limit');
  assert.doesNotMatch(proErr.message, /AI 예산|원/);

  // Free monthly exhaustion
  reserveResponse = {
    allowed: false,
    reason: 'monthly_limit',
    plan: 'free',
    usagePeriod: 'month',
    resetsAt: '2027-01-01T00:00:00Z',
    extraCredits: 0,
    usage: { unit: 'tasks', used: 10, limit: 10 },
  };
  const freeErr = await (await postStep()).json();
  assert.equal(freeErr.code, 'monthly_limit');
  assert.equal(freeErr.quotaState, 'quota_exceeded');
  assert.equal(freeErr.plan, 'free');
  assert.equal(freeErr.isPaid, false);
  assert.equal(freeErr.trial, false);
  assert.equal(freeErr.reason, 'monthly_limit');

  // Trial exhaustion
  reserveResponse = {
    allowed: false,
    reason: 'monthly_limit',
    plan: 'pro',
    usagePeriod: 'trial',
    resetsAt: '2026-12-13T00:00:00Z',
    extraCredits: 0,
    usage: { unit: 'tasks', used: 30, limit: 30, period: 'trial' },
  };
  const trialErr = await (await postStep()).json();
  assert.equal(trialErr.quotaState, 'quota_exceeded');
  assert.equal(trialErr.plan, 'pro');
  assert.equal(trialErr.isPaid, false);
  assert.equal(trialErr.trial, true);
  assert.equal(trialErr.reason, 'monthly_limit');

  // 402 feature gate includes quotaState, plan, isPaid, trial, reason
  const gateRes = await defaultHandler(new Request('https://zozcmydtvlqinyvevigs.supabase.co/functions/v1/yogi-api', {
    method: 'POST',
    headers: { origin: EXT_ORIGIN, authorization: 'Bearer valid.jwt', 'content-type': 'application/json' },
    body: JSON.stringify({ action: 'check_feature_quota', feature: 'image_generation' }),
  }));
  assert.equal(gateRes.status, 402);
  const gateErr = await gateRes.json();
  assert.equal(gateErr.code, 'paywall_required');
  assert.equal(gateErr.quotaState, 'quota_exceeded');
  assert.equal(gateErr.plan, 'free');
  assert.equal(gateErr.isPaid, false);
  assert.equal(gateErr.trial, false);
  assert.equal(gateErr.reason, 'pro_feature_required');
});

test('v2.9 agent_step & web_search: preferredTool directive allowlist and pageQuote sanitization (1200-char cap) & forwarding', async () => {
  // 1. preferredTool allowlist & directives
  assert.deepEqual(PREFERRED_TOOLS, ['web_search', 'browser_auto', 'draw_annotate', 'create_file', 'generate_image']);
  assert.equal(normalizePreferredTool('draw_annotate'), 'draw_annotate');
  assert.equal(normalizePreferredTool('  create_file '), 'create_file');
  assert.equal(normalizePreferredTool('shell_exec'), null);
  assert.equal(normalizePreferredTool(null), null);

  assert.match(buildAgentInstructions('ko', 'auto', null, { preferredTool: 'draw_annotate' }), /PREFERRED TOOL DIRECTIVE \(draw_annotate\)[\s\S]*annotate[\s\S]*draw_canvas/);
  assert.match(buildAgentInstructions('en', 'auto', null, { preferredTool: 'create_file' }), /PREFERRED TOOL DIRECTIVE \(create_file\)[\s\S]*generate_rich_file[\s\S]*create_file/);
  assert.match(buildAgentInstructions('ko', 'auto', null, { preferredTool: 'generate_image' }), /PREFERRED TOOL DIRECTIVE \(generate_image\)[\s\S]*generate_image/);
  assert.match(buildAgentInstructions('en', 'auto', null, { preferredTool: 'browser_auto' }), /PREFERRED TOOL DIRECTIVE \(browser_auto\)[\s\S]*browser tabs/i);

  // 2. pageQuote direct sanitization bounds text <= 1200, url <= 500, title <= 200
  const longQuote = sanitizePageQuote({
    text: 'Q'.repeat(1800) + '\u0007',
    url: 'https://example.com/' + 'u'.repeat(700),
    title: 'T'.repeat(300) + '\nTitle',
  });
  assert.equal(longQuote.text.length, 1200);
  assert.equal(longQuote.url.length, 500);
  assert.equal(longQuote.title.length, 200);
  assert.equal(sanitizePageQuote({ text: '   ' }), null);

  // 3. End-to-end handler forwarding in BOTH agent_step and web_search
  const capturedBodies = [];
  const handler = createHandler(makeEnv({ YOGI_SEARCH_MODEL: 'gpt-5.4-mini' }), async (url, init) => {
    const href = String(url);
    if (href.endsWith('/auth/v1/user')) {
      return Response.json({ id: USER_ID, email: 'quote@example.com', identities: [{ provider: 'google' }] });
    }
    if (href.includes('/rest/v1/rpc/')) {
      const fn = href.split('/rest/v1/rpc/')[1];
      if (fn === 'yogi_reserve_step') {
        return Response.json({
          allowed: true,
          plan: 'pro',
          unit: 'credits',
          windowKey: 'paid/m_1/w/0',
          reservedMicroKrw: 4_500_000_000,
          maxSteps: 256,
          maxModelCalls: 515,
        });
      }
      if (fn === 'yogi_bound_step') {
        return Response.json({ allowed: true, reservedMicroKrw: JSON.parse(init.body).p_bound_micro_krw });
      }
      return Response.json(true);
    }
    if (href === 'https://api.openai.com/v1/responses') {
      const body = JSON.parse(init.body);
      capturedBodies.push(body);
      if (body.tools?.some((t) => t.type === 'web_search')) {
        return Response.json({
          id: 'resp_ws_quote',
          status: 'completed',
          usage: { input_tokens: 900, input_tokens_details: { cached_tokens: 0 }, output_tokens: 100 },
          output: [{ type: 'message', role: 'assistant', content: [{ type: 'output_text', text: '인용 내용 설명이에요.', annotations: [] }] }],
        });
      }
      return Response.json({
        id: 'resp_step_quote',
        status: 'completed',
        usage: { input_tokens: 950, input_tokens_details: { cached_tokens: 0 }, output_tokens: 60 },
        output: [{ type: 'function_call', call_id: 'call_ann_1', name: 'annotate', arguments: JSON.stringify({ style: 'circle', color: 'yogi', caption: '핵심 수식이에요', reason: '핵심 표시' }) }],
      });
    }
    throw new Error('Unexpected fetch: ' + href);
  });

  // agent_step with preferredTool + oversized pageQuote
  const stepRes = await handler(new Request('https://zozcmydtvlqinyvevigs.supabase.co/functions/v1/yogi-api', {
    method: 'POST',
    headers: { origin: EXT_ORIGIN, authorization: 'Bearer valid.jwt', 'content-type': 'application/json' },
    body: JSON.stringify({
      action: 'agent_step',
      taskId: TASK_ID,
      observationId: OBS_ID,
      observation: {
        goal: '이 문장 쉽게 설명하면서 화면에 표시해줘',
        locale: 'ko',
        mode: 'auto',
        preferredTool: 'draw_annotate',
        pageQuote: {
          text: 'E=mc^2 ' + 'X'.repeat(1600),
          url: 'https://en.wikipedia.org/wiki/' + 'a'.repeat(600),
          title: 'Relativity ' + 'B'.repeat(250),
        },
        elements: [],
      },
    }),
  }));
  assert.equal(stepRes.status, 200);
  const stepOpenAi = capturedBodies[0];
  // v2.10: preferredTool directive lives in dynamic turn context after the static cached prefix
  const stepDynamicBlock = stepOpenAi.input[0].content[1]?.text || '';
  assert.match(stepDynamicBlock, /PREFERRED TOOL DIRECTIVE \(draw_annotate\)/);
  assert.doesNotMatch(stepOpenAi.instructions, /PREFERRED TOOL DIRECTIVE/, 'Static prefix must never embed dynamic preferredTool');
  const stepObs = JSON.parse(stepOpenAi.input[0].content[0].text);
  assert.equal(stepObs.preferredTool, 'draw_annotate');
  assert.equal(stepObs.pageQuote.text.length, 1200);
  assert.equal(stepObs.pageQuote.url.length, 500);
  assert.equal(stepObs.pageQuote.title.length, 200);
  assert.ok(stepOpenAi.input[0].content.some((p) => p.type === 'input_text' && p.text.includes('User-highlighted webpage quote') && p.text.includes('E=mc^2')));

  // Invalid preferredTool is dropped cleanly
  const badToolRes = await handler(new Request('https://zozcmydtvlqinyvevigs.supabase.co/functions/v1/yogi-api', {
    method: 'POST',
    headers: { origin: EXT_ORIGIN, authorization: 'Bearer valid.jwt', 'content-type': 'application/json' },
    body: JSON.stringify({
      action: 'agent_step',
      taskId: TASK_ID,
      observationId: '99999999-9999-4999-8999-999999999999',
      preferredTool: 'arbitrary_evil_tool',
      observation: { goal: '확인', locale: 'en', mode: 'auto', elements: [] },
    }),
  }));
  assert.equal(badToolRes.status, 200);
  assert.doesNotMatch(capturedBodies[1].instructions, /PREFERRED TOOL DIRECTIVE/);
  assert.doesNotMatch(capturedBodies[1].input[0].content[1]?.text || '', /PREFERRED TOOL DIRECTIVE/);

  // web_search with pageQuote forwards sanitized quote and accounts for it in token estimate
  const plainTok = estimateWebSearchInputTokens({ query: '이 문장 뜻 알려줘', locale: 'ko' });
  const quotedTok = estimateWebSearchInputTokens({
    query: '이 문장 뜻 알려줘',
    locale: 'ko',
    pageQuote: { text: 'Quantum entanglement allows correlated states. '.repeat(20), url: 'https://arxiv.org/abs/1234', title: 'ArXiv' },
  });
  assert.ok(quotedTok > plainTok, 'estimateWebSearchInputTokens must account for pageQuote tokens');

  const wsRes = await handler(new Request('https://zozcmydtvlqinyvevigs.supabase.co/functions/v1/yogi-api', {
    method: 'POST',
    headers: { origin: EXT_ORIGIN, authorization: 'Bearer valid.jwt', 'content-type': 'application/json' },
    body: JSON.stringify({
      action: 'web_search',
      taskId: TASK_ID,
      observationId: '88888888-8888-4888-8888-888888888889',
      goal: '인용된 문장 설명해줘',
      query: '양자 얽힘 개념 설명',
      locale: 'ko',
      preferredTool: 'web_search',
      pageQuote: {
        text: 'HIGHLIGHTED_QUOTE_MARKER ' + 'Z'.repeat(1500),
        url: 'https://physics.example.com/q',
        title: 'Physics Notes',
      },
    }),
  }));
  assert.equal(wsRes.status, 200);
  const wsBody = capturedBodies[2];
  assert.ok(Array.isArray(wsBody.input), 'web_search with pageQuote must send structured input turns');
  const quotePart = wsBody.input[0].content.find((p) => p.type === 'input_text' && p.text.includes('HIGHLIGHTED_QUOTE_MARKER'));
  assert.ok(quotePart, 'web_search must include sanitized pageQuote block');
  assert.ok(quotePart.text.length < 1350, 'web_search pageQuote text must remain capped <= 1200 chars');

  // Plain buildWebSearchInput without quote/history/attachments still returns bare query string
  assert.equal(buildWebSearchInput({ query: 'simple query' }), 'simple query');
});

test('v2.9 tools.mjs: expanded close_tab schema, minimal open_tab guidance, and yogi-default annotate color', () => {
  const closeTab = AGENT_TOOLS.find((t) => t.name === 'close_tab');
  assert.ok(closeTab, 'close_tab tool must exist');
  assert.deepEqual(closeTab.parameters.required, ['reason'], 'tabId must be optional so Yogi can close current active tab');
  assert.equal(closeTab.parameters.properties.tabId.type, 'integer');
  assert.match(closeTab.description, /current active tab|이 탭 닫아줘|Close this tab/i);

  const openTab = AGENT_TOOLS.find((t) => t.name === 'open_tab');
  assert.ok(openTab, 'open_tab tool must exist');
  assert.match(openTab.description, /ONLY when genuinely needed/i);
  assert.match(openTab.description, /openTabs|web_search|current tab/i);

  const annotate = AGENT_TOOLS.find((t) => t.name === 'annotate');
  assert.ok(annotate, 'annotate tool must exist');
  assert.equal(annotate.parameters.properties.color.enum[0], 'yogi');
  assert.match(annotate.parameters.properties.color.description, /default:\s*'yogi'/i);

  for (const locale of ['ko', 'en']) {
    const prompt = buildAgentInstructions(locale, 'auto');
    assert.match(prompt, /open_tab/);
    assert.match(prompt, /close_tab/);
    assert.match(prompt, /color="yogi"/);
    assert.match(prompt, /pageQuote/);
  }
});


test('v2.10 migration 0008 defines limitingBucket weekly/monthly reservation, yogi_bound_step weekly_limit, and idempotent onboarding bonus', () => {
  const sql8 = fs.readFileSync(
    path.join(__dirname, '../migrations/202612070008_yogi_v2_10_weekly_limit_and_welcome_bonus.sql'),
    'utf8'
  );
  assert.match(sql8, /create table if not exists yogi\.onboarding_bonuses/i);
  assert.match(sql8, /public\.yogi_claim_onboarding_bonus/i);
  assert.match(sql8, /300000000/);
  assert.match(sql8, /on conflict \(user_id\) do nothing/i);
  assert.match(sql8, /'limitingBucket'/);
  assert.match(sql8, /'weeklyResetsAt'/);
  assert.match(sql8, /'monthlyResetsAt'/);
  assert.match(sql8, /'weeklyRemainingMicroKrw'/);
  assert.match(sql8, /'monthlyRemainingMicroKrw'/);
  assert.match(sql8, /public\.yogi_bound_step/i);
  assert.match(sql8, /'weekly_limit'/);
  assert.match(sql8, /grant execute on function public\.yogi_claim_onboarding_bonus\(uuid\) to service_role/i);
});

test('v2.10 weekly-vs-monthly 429 classification across all throw sites (countAndBoundStep, yogi_bound_step, web_search) + POST /v1/onboarding/bonus', async () => {
  const weekReset = '2026-12-14T04:00:00Z';
  const monthReset = '2027-01-01T00:00:00Z';

  // 1. Weekly bucket clamped to tiny remainder (11 cr = 11_000_000 micro-KRW) -> MUST return weekly_limit + weeklyResetsAt, NEVER monthly_limit
  const weeklyTightHandler = createHandler(makeEnv(), async (url) => {
    const href = String(url);
    if (href.endsWith('/auth/v1/user')) {
      return Response.json({ id: USER_ID, email: 'week@example.com', identities: [{ provider: 'google' }] });
    }
    if (href.endsWith('/rest/v1/rpc/yogi_reserve_step')) {
      return Response.json({
        allowed: true,
        plan: 'pro',
        isPaid: true,
        unit: 'credits',
        reservedMicroKrw: 5_000_000, // below MIN_OUTPUT_TOKENS cost (7,170,800)
        limitingBucket: 'week',
        usagePeriod: 'week',
        resetsAt: weekReset,
        weeklyResetsAt: weekReset,
        monthlyResetsAt: monthReset,
        weeklyRemainingMicroKrw: 5_000_000,
        monthlyRemainingMicroKrw: 6_000_000_000,
      });
    }
    if (href.endsWith('/rest/v1/rpc/yogi_rollback_step')) return Response.json(true);
    throw new Error('Unexpected fetch: ' + href);
  });

  const weekRes = await weeklyTightHandler(new Request('https://zozcmydtvlqinyvevigs.supabase.co/functions/v1/yogi-api', {
    method: 'POST',
    headers: { origin: EXT_ORIGIN, authorization: 'Bearer valid.jwt', 'content-type': 'application/json' },
    body: JSON.stringify({
      action: 'agent_step',
      taskId: TASK_ID,
      observationId: OBS_ID,
      observation: { goal: '검색해줘', locale: 'ko', mode: 'auto', ariaTree: '- button "검색" [ref=e1]' },
    }),
  }));
  assert.equal(weekRes.status, 429);
  const weekErr = await weekRes.json();
  assert.equal(weekErr.code, 'weekly_limit');
  assert.equal(weekErr.reason, 'weekly_limit');
  assert.equal(weekErr.usagePeriod, 'week');
  assert.equal(weekErr.resetsAt, weekReset);
  assert.match(weekErr.message, /이번 주/);
  assert.doesNotMatch(weekErr.message, /이번 달/);

  // 2. web_search weekly clamp -> weekly_limit
  const weekSearchRes = await weeklyTightHandler(new Request('https://zozcmydtvlqinyvevigs.supabase.co/functions/v1/yogi-api', {
    method: 'POST',
    headers: { origin: EXT_ORIGIN, authorization: 'Bearer valid.jwt', 'content-type': 'application/json' },
    body: JSON.stringify({
      action: 'web_search',
      taskId: TASK_ID,
      observationId: '88888888-8888-4888-8888-888888888881',
      goal: '날씨 검색',
      query: '서울 날씨',
      locale: 'ko',
    }),
  }));
  assert.equal(weekSearchRes.status, 429);
  const weekSearchErr = await weekSearchRes.json();
  assert.equal(weekSearchErr.code, 'weekly_limit');
  assert.equal(weekSearchErr.usagePeriod, 'week');
  assert.equal(weekSearchErr.resetsAt, weekReset);

  // 3. Genuine monthly exhaustion -> monthly_limit + monthlyResetsAt
  const monthlyTightHandler = createHandler(makeEnv(), async (url) => {
    const href = String(url);
    if (href.endsWith('/auth/v1/user')) {
      return Response.json({ id: USER_ID, email: 'month@example.com', identities: [{ provider: 'google' }] });
    }
    if (href.endsWith('/rest/v1/rpc/yogi_reserve_step')) {
      return Response.json({
        allowed: true,
        plan: 'pro',
        isPaid: true,
        unit: 'credits',
        reservedMicroKrw: 5_000_000,
        limitingBucket: 'month',
        usagePeriod: 'month',
        resetsAt: monthReset,
        weeklyResetsAt: weekReset,
        monthlyResetsAt: monthReset,
        weeklyRemainingMicroKrw: 1_500_000_000,
        monthlyRemainingMicroKrw: 5_000_000,
      });
    }
    if (href.endsWith('/rest/v1/rpc/yogi_rollback_step')) return Response.json(true);
    throw new Error('Unexpected fetch: ' + href);
  });

  const monthRes = await monthlyTightHandler(new Request('https://zozcmydtvlqinyvevigs.supabase.co/functions/v1/yogi-api', {
    method: 'POST',
    headers: { origin: EXT_ORIGIN, authorization: 'Bearer valid.jwt', 'content-type': 'application/json' },
    body: JSON.stringify({
      action: 'agent_step',
      taskId: TASK_ID,
      observationId: OBS_ID,
      observation: { goal: '검색해줘', locale: 'ko', mode: 'auto', ariaTree: '- button "검색" [ref=e1]' },
    }),
  }));
  assert.equal(monthRes.status, 429);
  const monthErr = await monthRes.json();
  assert.equal(monthErr.code, 'monthly_limit');
  assert.equal(monthErr.usagePeriod, 'month');
  assert.equal(monthErr.resetsAt, monthReset);

  // 4. yogi_bound_step denial returning weekly_limit propagates accurately
  const boundDenyHandler = createHandler(makeEnv(), async (url) => {
    const href = String(url);
    if (href.endsWith('/auth/v1/user')) {
      return Response.json({ id: USER_ID, email: 'bound@example.com', identities: [{ provider: 'google' }] });
    }
    if (href.endsWith('/rest/v1/rpc/yogi_reserve_step')) {
      return Response.json({
        allowed: true,
        plan: 'pro',
        isPaid: true,
        unit: 'credits',
        reservedMicroKrw: 200_000_000,
        limitingBucket: 'week',
        usagePeriod: 'week',
        resetsAt: weekReset,
        weeklyResetsAt: weekReset,
        monthlyResetsAt: monthReset,
      });
    }
    if (href.endsWith('/rest/v1/rpc/yogi_bound_step')) {
      return Response.json({
        allowed: false,
        reason: 'weekly_limit',
        limitingBucket: 'week',
        usagePeriod: 'week',
        resetsAt: weekReset,
        weeklyResetsAt: weekReset,
        monthlyResetsAt: monthReset,
      });
    }
    if (href.endsWith('/rest/v1/rpc/yogi_rollback_step')) return Response.json(true);
    throw new Error('Unexpected fetch: ' + href);
  });

  const boundRes = await boundDenyHandler(new Request('https://zozcmydtvlqinyvevigs.supabase.co/functions/v1/yogi-api', {
    method: 'POST',
    headers: { origin: EXT_ORIGIN, authorization: 'Bearer valid.jwt', 'content-type': 'application/json' },
    body: JSON.stringify({
      action: 'agent_step',
      taskId: TASK_ID,
      observationId: OBS_ID,
      observation: { goal: '확인', locale: 'ko', mode: 'auto', ariaTree: '- button "확인" [ref=e1]' },
    }),
  }));
  assert.equal(boundRes.status, 429);
  const boundErr = await boundRes.json();
  assert.equal(boundErr.code, 'weekly_limit');
  assert.equal(boundErr.resetsAt, weekReset);

  // 5. POST /v1/onboarding/bonus grants +300 credits once and is idempotent on repeat
  let claimed = false;
  const bonusHandler = createHandler(makeEnv(), async (url) => {
    const href = String(url);
    if (href.endsWith('/auth/v1/user')) {
      return Response.json({ id: USER_ID, email: 'newbie@example.com', identities: [{ provider: 'google' }] });
    }
    if (href.endsWith('/rest/v1/rpc/yogi_claim_onboarding_bonus')) {
      if (!claimed) {
        claimed = true;
        return Response.json({ granted: true, bonusCredits: 300, bonusMicroKrw: 300_000_000, alreadyClaimed: false });
      }
      return Response.json({ granted: false, bonusCredits: 0, alreadyClaimed: true });
    }
    throw new Error('Unexpected fetch: ' + href);
  });

  const firstBonus = await bonusHandler(new Request('https://zozcmydtvlqinyvevigs.supabase.co/functions/v1/yogi-api/v1/onboarding/bonus', {
    method: 'POST',
    headers: { origin: EXT_ORIGIN, authorization: 'Bearer valid.jwt', 'content-type': 'application/json' },
    body: JSON.stringify({}),
  }));
  assert.equal(firstBonus.status, 200);
  assert.deepEqual(await firstBonus.json(), { ok: true, granted: true, bonusCredits: 300 });

  const secondBonus = await bonusHandler(new Request('https://zozcmydtvlqinyvevigs.supabase.co/functions/v1/yogi-api/v1/onboarding/bonus', {
    method: 'POST',
    headers: { origin: EXT_ORIGIN, authorization: 'Bearer valid.jwt', 'content-type': 'application/json' },
    body: JSON.stringify({}),
  }));
  assert.equal(secondBonus.status, 200);
  assert.deepEqual(await secondBonus.json(), { ok: true, granted: false, bonusCredits: 0, alreadyClaimed: true });
});

test('v2.10 token efficiency: byte-stable static prefix, prompt_cache_key, tool subsetting, slim payload without elements/effectHint, and OPENAI_FAST_MODEL routing', () => {
  const envWithFast = makeEnv({ OPENAI_FAST_MODEL: 'gpt-5.4-mini' });
  const cfg = resolveOpenAIConfig(envWithFast, 'pro');
  assert.equal(cfg.fastModel, 'gpt-5.4-mini');

  const payloadA = buildResponsesInput({
    goal: '다음 버튼 눌러줘',
    locale: 'ko',
    mode: 'auto',
    stepNumber: 2,
    stepHistory: [{ tool: 'click', ref: 'e1', outcome: 'changed' }],
    ariaTree: '- button "다음" [ref=e2] [effect=navigates]\n- link "홈" [ref=e3] href=example.com/',
    elements: Array.from({ length: 20 }, (_, i) => ({ ref: `e${i + 1}`, role: 'button', label: `Btn ${i}`, effectHint: 'navigates' })),
    character: { name: '요기', speechStyle: 'polite', customBio: '친절하게' },
  }, null, cfg, { env: envWithFast });

  const payloadB = buildResponsesInput({
    goal: '검색 결과 열어줘',
    locale: 'ko',
    mode: 'auto',
    stepNumber: 3,
    stepHistory: [{ tool: 'type', ref: 'e5', outcome: 'changed' }],
    ariaTree: '- link "결과 1" [ref=e9]',
    elements: [{ ref: 'e9', role: 'link', label: '결과 1', effectHint: 'navigates' }],
    character: { name: '거기', speechStyle: 'casual', customBio: '반말 친구 톤' },
  }, null, cfg, { env: envWithFast });

  // Static instructions & cache key are 100% byte-identical across different characters/bios/speechStyles
  assert.equal(payloadA.instructions, payloadB.instructions);
  assert.equal(payloadA.prompt_cache_key, 'yogi-agent-v210:ko:auto:browser_core');
  assert.equal(payloadB.prompt_cache_key, 'yogi-agent-v210:ko:auto:browser_core');
  assert.doesNotMatch(payloadA.instructions, /요기야|거기|친절하게|반말 친구 톤/);

  // Tool subsetting: browser_core omits generate_image, generate_rich_file, draw_canvas; guide omits click/type
  const coreNames = new Set(payloadA.tools.map((t) => t.name));
  assert.ok(coreNames.has('click') && coreNames.has('batch_actions') && coreNames.has('fill_vault_credential'));
  assert.ok(!coreNames.has('generate_image') && !coreNames.has('generate_rich_file') && !coreNames.has('draw_canvas'));
  const guideNames = new Set(getToolsForBucket(resolveToolsetBucket({ mode: 'guide' })).map((t) => t.name));
  assert.ok(guideNames.has('annotate') && guideNames.has('highlight') && guideNames.has('finish'));
  assert.ok(!guideNames.has('click') && !guideNames.has('type') && !guideNames.has('navigate'));

  // Wire payload strips redundant elements array & effectHint
  const obsJsonA = JSON.parse(payloadA.input[0].content[0].text);
  assert.equal(obsJsonA.elements, undefined);
  assert.doesNotMatch(obsJsonA.ariaTree, /\[effect=/);
  // Dynamic context carries character name & speechStyle after cached prefix
  assert.match(payloadA.input[0].content[1].text, /Name: 요기/);
  assert.match(payloadB.input[0].content[1].text, /Name: 거기[\s\S]*Speech style \(casual\)/);

  // Tiered model routing: clean follow-up uses fast model, step 1 / error / canvas / attachments escalate to flagship
  assert.equal(payloadA.model, 'gpt-5.4-mini');
  assert.equal(resolveStepModel(envWithFast, cfg, { stepNumber: 1, goal: '검색해줘' }), 'gpt-6.2-sol');
  assert.equal(resolveStepModel(envWithFast, cfg, { stepNumber: 2, stepHistory: [{ outcome: 'error' }], goal: '클릭' }), 'gpt-6.2-sol');
  assert.equal(resolveStepModel(envWithFast, cfg, { stepNumber: 2, hasCanvas: true, goal: '그려줘' }), 'gpt-6.2-sol');
  assert.equal(resolveStepModel(envWithFast, cfg, { stepNumber: 2, attachments: [{ kind: 'pdf', name: 'a.pdf' }], goal: '읽어줘' }), 'gpt-6.2-sol');
  // Unpriced fast model falls back safely to flagship
  const unpricedEnv = makeEnv({ OPENAI_FAST_MODEL: 'gpt-unpriced-experimental' });
  assert.equal(resolveStepModel(unpricedEnv, resolveOpenAIConfig(unpricedEnv, 'pro'), { stepNumber: 2, stepHistory: [{ outcome: 'changed' }], goal: '클릭' }), 'gpt-6.2-sol');
  assert.equal(buildPromptCacheKey('en', 'guide', 'guide'), 'yogi-agent-v210:en:guide:guide');
});

test('v2.10 interrogate regressions: PDF zero-overage remote token count, 400 reasoning fallback settlement, invalid bound 409, month+week=0 monthly_limit, and onboarding bonus task guard', async () => {
  // 1. When both monthly and weekly remaining are 0, classify as monthly_limit (never weekly_limit)
  const monthlyExhausted = buildCreditLimitProblem({
    plan: 'pro',
    reason: 'insufficient_credits',
    weeklyRemainingMicroKrw: 0,
    monthlyRemainingMicroKrw: 0,
    weeklyResetsAt: '2026-12-14T00:00:00Z',
    monthlyResetsAt: '2026-12-31T00:00:00Z',
    extraCreditsMicroKrw: 0,
  }, { locale: 'en' });
  assert.equal(monthlyExhausted.status, 429);
  assert.equal(monthlyExhausted.code, 'monthly_limit');
  assert.equal(monthlyExhausted.usagePeriod, 'month');

  // 2. Migration SQL enforces month_avail <= week_avail priority AND first_task_required check on onboarding bonus
  const migSql = fs.readFileSync(
    path.join(__dirname, '..', 'migrations', '202612070008_yogi_v2_10_weekly_limit_and_welcome_bonus.sql'),
    'utf8',
  );
  assert.match(migSql, /month_avail\s*<=\s*week_avail/);
  assert.match(migSql, /from\s+yogi\.tasks\s+where\s+user_id\s*=\s*p_user_id/i);
  assert.match(migSql, /'first_task_required'/);

  // 3. Binary input_file PDF forces /responses/input_tokens call (zero overage bypass prevented) & 400 reasoning fallback settles usage
  let remoteCountCalls = 0;
  let openAiRespCalls = 0;
  const rpcNames = [];
  const env = makeEnv();
  const handler = createHandler(env, async (url, init) => {
    const href = typeof url === 'string' ? url : url.url;
    if (href.includes('/auth/v1/user')) {
      return Response.json({ id: USER_ID, email: 'test@example.com', identities: [{ provider: 'google' }] });
    }
    if (href.includes('/rest/v1/rpc/')) {
      const fn = href.split('/rest/v1/rpc/')[1];
      rpcNames.push(fn);
      if (fn === 'yogi_reserve_step') {
        return Response.json({
          allowed: true,
          reservationId: 'res_reg_1',
          plan: 'pro',
          isPaid: true,
          unit: 'credits',
          windowKey: 'paid/m_1/w/0',
          reservedMicroKrw: 500_000_000,
          remainingMicroKrw: 500_000_000,
          weeklyRemainingMicroKrw: 500_000_000,
          monthlyRemainingMicroKrw: 500_000_000,
          maxSteps: 256,
          maxModelCalls: 515,
        });
      }
      if (fn === 'yogi_bound_step') return Response.json({ allowed: true });
      if (fn === 'yogi_settle_step') return Response.json({ ok: true });
      if (fn === 'yogi_rollback_step') return Response.json({ ok: true });
      return Response.json({ ok: true });
    }
    if (href === 'https://api.openai.com/v1/responses/input_tokens') {
      remoteCountCalls += 1;
      return Response.json({ object: 'response.input_tokens', input_tokens: 1500 });
    }
    if (href === 'https://api.openai.com/v1/responses') {
      openAiRespCalls += 1;
      if (openAiRespCalls === 1) {
        return Response.json({ error: { message: 'Unsupported parameter: reasoning' } }, { status: 400 });
      }
      return Response.json({
        id: 'resp_fallback_ok',
        status: 'completed',
        usage: { input_tokens: 1500, output_tokens: 40 },
        output: [{ type: 'function_call', call_id: 'c1', name: 'click', arguments: JSON.stringify({ ref: 'e1' }) }],
      });
    }
    throw new Error('Unexpected URL: ' + href);
  });

  const res = await handler(new Request('https://zozcmydtvlqinyvevigs.supabase.co/functions/v1/yogi-api', {
    method: 'POST',
    headers: { origin: EXT_ORIGIN, authorization: 'Bearer valid.jwt', 'content-type': 'application/json' },
    body: JSON.stringify({
      action: 'agent_step',
      taskId: TASK_ID,
      observationId: OBS_ID,
      observation: {
        goal: 'Read this PDF and click e1',
        locale: 'en',
        mode: 'auto',
        url: 'https://example.com',
        attachments: [{ id: 'p1', name: 'doc.pdf', mimeType: 'application/pdf', kind: 'pdf', sizeBytes: 1024, dataUrl: 'data:application/pdf;base64,JVBERi0xLjQK' }],
        elements: [{ ref: 'e1', role: 'button', label: 'Submit' }],
      },
    }),
  }));
  assert.equal(res.status, 200);
  assert.equal(remoteCountCalls, 1, 'PDF input_file must call /responses/input_tokens');
  assert.equal(openAiRespCalls, 2, '400 reasoning error retries without reasoning');
  assert.deepEqual(rpcNames, ['yogi_reserve_step', 'yogi_bound_step', 'yogi_settle_step'], '400 reasoning retry must settle without premature rollback');
});
