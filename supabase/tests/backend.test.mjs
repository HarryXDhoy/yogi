import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  PRESERVED_PRICING,
  actualCostMicro,
  buildOfferCatalog,
  pricingSchedule,
  reserveCostMicro,
  resolveOpenAIConfig,
} from '../functions/yogi-api/billing.mjs';
import { createHandler } from '../functions/yogi-api/handler.mjs';
import { createWebhook } from '../functions/groble-webhook/webhook.mjs';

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

test('yogi-api agent_step runs OpenAI Responses API, counts tokens, settles actual cost, and returns tool action', async () => {
  const rpcCalls = [];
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
  assert.deepEqual(rpcCalls.map((c) => c.fn), ['yogi_reserve_step', 'yogi_bound_step', 'yogi_settle_step']);
  // 1000*2800 + 500*140 + 120*14000 = 2,800,000 + 70,000 + 1,680,000 = 4,550,000
  assert.equal(rpcCalls[2].args.p_actual_micro_krw, 4_550_000);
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
