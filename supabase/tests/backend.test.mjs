import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  PRESERVED_PRICING,
  V22_PRICING,
  actualCostMicro,
  buildOfferCatalog,
  pricingSchedule,
  reserveCostMicro,
  resolveOpenAIConfig,
} from '../functions/yogi-api/billing.mjs';
import { createHandler } from '../functions/yogi-api/handler.mjs';
import {
  estimateInputTokensLocal,
  resolveReasoningEffort,
  resolveVisionDetail,
} from '../functions/yogi-api/openai.mjs';
import { AGENT_TOOLS, buildAgentInstructions } from '../functions/yogi-api/tools.mjs';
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
  assert.equal(batchTool.parameters.properties.steps.maxItems, 5);
  const clickTool = AGENT_TOOLS.find((t) => t.name === 'click');
  assert.ok(clickTool.parameters.properties.planStepUpdate, 'Action tools must accept optional planStepUpdate');

  const handler = createHandler(makeEnv(), fakeFetch);
  const fourElements = [
    { ref: 'e1', role: 'button', label: '검색' },
    { ref: 'e2', role: 'textbox', label: '검색어' },
    { ref: 'e3', role: 'link', label: '홈' },
    { ref: 'e4', role: 'link', label: '문의' },
  ];

  // Step 1 with >= 4 elements & !hasCanvas -> reasoning.effort = 'medium', default input_image.detail = 'auto'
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
  assert.equal(capturedBodies[0].input[0].content.find((p) => p.type === 'input_image')?.detail, 'auto');

  // Step 2 regular follow-up -> reasoning.effort = 'low', default input_image.detail = 'auto'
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
  assert.equal(capturedBodies[1].input[0].content.find((p) => p.type === 'input_image')?.detail, 'auto');

  // Canvas step -> escalates to reasoning.effort = 'medium', input_image.detail = 'high'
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
  assert.equal(capturedBodies[2].input[0].content.find((p) => p.type === 'input_image')?.detail, 'high');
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
  assert.equal(forwardedObs1.ariaTree.length, 9000);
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

  // Step 1 -> medium reasoning + default 'auto' vision detail
  assert.equal(resolveReasoningEffort({ stepNumber: 1, stepHistory: [], viewportElementCount: 16, elements: fourElements }), 'medium');
  assert.equal(resolveReasoningEffort({ elements: fourElements }), 'medium');
  assert.equal(resolveVisionDetail({ stepNumber: 1, viewportElementCount: 16, elements: fourElements }), 'auto');

  // Step 2 regular follow-up -> low reasoning + default 'auto' vision detail
  assert.equal(resolveReasoningEffort(step2Base), 'low');
  assert.equal(resolveVisionDetail(step2Base), 'auto');
  assert.equal(resolveReasoningEffort({ stepNumber: 2, elements: fourElements }), 'low');

  // Modal escalation -> high vision + medium reasoning
  const modalObs = { ...step2Base, activeModal: '쿠키 설정' };
  assert.equal(resolveVisionDetail(modalObs), 'high');
  assert.equal(resolveReasoningEffort(modalObs), 'medium');

  // Dense UI (viewportElementCount > 30) -> high vision; Step 1 dense UI gets medium reasoning, Step 2 dense UI stays low reasoning
  assert.equal(resolveVisionDetail({ ...step2Base, viewportElementCount: 30 }), 'auto');
  assert.equal(resolveVisionDetail({ ...step2Base, viewportElementCount: 31 }), 'high');
  assert.equal(resolveReasoningEffort({ ...step2Base, viewportElementCount: 31 }), 'low');
  assert.equal(resolveVisionDetail({ stepNumber: 1, viewportElementCount: 35, elements: fourElements }), 'high');
  assert.equal(resolveReasoningEffort({ stepNumber: 1, viewportElementCount: 35, elements: fourElements }), 'medium');

  // Canvas, recoveryHint, loopWarning, sparse DOM -> high vision + medium reasoning
  for (const escalated of [
    { ...step2Base, hasCanvas: true },
    { ...step2Base, recoveryHint: '이전 클릭 변화 없음' },
    { ...step2Base, loopWarning: '반복 방지 경고' },
    { ...step2Base, elements: fourElements.slice(0, 3) },
  ]) {
    assert.equal(resolveVisionDetail(escalated), 'high');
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

  assert.equal(capturedBodies[0].input[0].content.find((p) => p.type === 'input_image')?.detail, 'high');
  assert.equal(capturedBodies[0].reasoning.effort, 'medium');
  assert.equal(capturedBodies[1].input[0].content.find((p) => p.type === 'input_image')?.detail, 'high');
  assert.equal(capturedBodies[1].reasoning.effort, 'low');
  assert.equal(capturedBodies[2].input[0].content.find((p) => p.type === 'input_image')?.detail, 'high');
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
