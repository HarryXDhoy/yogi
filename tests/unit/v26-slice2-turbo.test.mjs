import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

import '../../extension/account-config.js';
import { evaluateActionSafety, isSafeHttpUrl } from '../../extension/background/safety.js';
import { buildAgentInstructions } from '../../supabase/functions/yogi-api/tools.mjs';
import { buildVoiceInstructions } from '../../supabase/functions/yogi-api/realtime.mjs';
import { createHandler } from '../../supabase/functions/yogi-api/handler.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '../..');

const USER_ID = '11111111-1111-4111-8111-111111111111';
const TASK_ID = '22222222-2222-4222-8222-222222222222';
const OBS_ID = '33333333-3333-4333-8333-333333333333';
const SESSION_ID = '44444444-4444-4444-8444-444444444444';

const baseObs = {
  elements: [
    { ref: 'e1', role: 'textbox', label: '검색', inputType: 'search' },
    { ref: 'e2', role: 'textbox', label: '비밀번호', inputType: 'password', sensitive: true },
    { ref: 'e3', role: 'textbox', label: '카드번호', inputType: 'text', autocomplete: 'cc-number' },
    { ref: 'e4', role: 'button', label: '결제하기' },
    { ref: 'e5', role: 'button', label: '이메일 전송' },
    { ref: 'e6', role: 'button', label: '계정 영구 삭제' },
    { ref: 'e7', role: 'button', label: '다음 페이지' },
  ],
};

function makeEnv(extra = {}) {
  const map = {
    SUPABASE_URL: 'https://demo.supabase.co',
    SUPABASE_ANON_KEY: 'sb_publishable_demo',
    SUPABASE_SERVICE_ROLE_KEY: 'sb_secret_demo',
    YOGI_MODEL_API_KEY: 'sk-test-valid-key-1234',
    YOGI_MODEL_BASE_URL: 'https://api.openai.com/v1',
    YOGI_MODEL_NAME: 'gpt-5-mini',
    YOGI_FREE_MODEL_NAME: 'gpt-5-mini',
    YOGI_PRO_MODEL_NAME: 'gpt-5-mini',
    YOGI_REALTIME_MODEL: 'gpt-realtime-mini',
    ...extra,
  };
  return (k) => map[k];
}

function createStorageArea(seed = {}, listeners = [], areaName = 'sync') {
  const store = { ...seed };
  return {
    store,
    async get(keys) {
      if (keys == null) return { ...store };
      if (typeof keys === 'string') return { [keys]: store[keys] };
      if (Array.isArray(keys)) {
        const out = {};
        for (const k of keys) out[k] = store[k];
        return out;
      }
      const out = {};
      for (const [k, def] of Object.entries(keys)) {
        out[k] = store[k] !== undefined ? store[k] : def;
      }
      return out;
    },
    async set(patch) {
      const changes = {};
      for (const [k, v] of Object.entries(patch)) {
        changes[k] = { oldValue: store[k], newValue: v };
        store[k] = v;
      }
      for (const fn of listeners) {
        try { fn(changes, areaName); } catch {}
      }
    },
    async remove(keys) {
      for (const k of Array.isArray(keys) ? keys : [keys]) delete store[k];
    },
    setAccessLevel: async () => {},
  };
}

async function waitFor(predicate, timeoutMs = 2500) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await predicate()) return;
    await new Promise((r) => setTimeout(r, 15));
  }
  throw new Error('Timed out waiting for condition');
}

// ==================== 1. safety.js ====================

test('v2.6 safety.js: Normal mode uses approval for non-empty sensitive_field and handoff only when empty', () => {
  const withTextKo = evaluateActionSafety({ tool: 'type', args: { ref: 'e2', text: 'my-pass-123' } }, baseObs, 'auto', 'ko');
  assert.equal(withTextKo.allowed, false);
  assert.equal(withTextKo.kind, 'approval');
  assert.equal(withTextKo.reasonCode, 'sensitive_field');

  const withTextEn = evaluateActionSafety({ tool: 'type', args: { ref: 'e3', text: '4111-1111' } }, baseObs, 'auto', 'en', { turboMode: false });
  assert.equal(withTextEn.allowed, false);
  assert.equal(withTextEn.kind, 'approval');
  assert.equal(withTextEn.reasonCode, 'sensitive_field');

  const emptyText = evaluateActionSafety({ tool: 'type', args: { ref: 'e2', text: '' } }, baseObs, 'auto', 'ko');
  assert.equal(emptyText.allowed, false);
  assert.equal(emptyText.kind, 'handoff');
  assert.equal(emptyText.reasonCode, 'sensitive_field');

  const whitespaceText = evaluateActionSafety({ tool: 'type', args: { ref: 'e2', text: '   ' } }, baseObs, 'auto', 'en');
  assert.equal(whitespaceText.allowed, false);
  assert.equal(whitespaceText.kind, 'handoff');
  assert.equal(whitespaceText.reasonCode, 'sensitive_field');

  const omittedText = evaluateActionSafety({ tool: 'type', args: { ref: 'e2' } }, baseObs, 'auto', 'ko');
  assert.equal(omittedText.allowed, false);
  assert.equal(omittedText.kind, 'handoff');
  assert.equal(omittedText.reasonCode, 'sensitive_field');
});

test('v2.6 safety.js: bypassConsequential allows consequential & supplied sensitive_field while preserving handoff & URL checks', () => {
  const bypassClick = evaluateActionSafety(
    { tool: 'click', args: { ref: 'e5', reason: '이메일 전송' } },
    baseObs,
    'auto',
    'ko',
    { turboMode: false, bypassConsequential: true }
  );
  assert.equal(bypassClick.allowed, true);
  assert.equal(bypassClick.bypassedApproval, true);

  const bypassSensitive = evaluateActionSafety(
    { tool: 'type', args: { ref: 'e2', text: 'otp-9988' } },
    baseObs,
    'auto',
    'ko',
    { turboMode: false, bypassConsequential: true }
  );
  assert.equal(bypassSensitive.allowed, true);
  assert.equal(bypassSensitive.bypassedApproval, true);

  // Empty sensitive input STILL requires handoff even with bypassConsequential
  const emptyStillHandoff = evaluateActionSafety(
    { tool: 'type', args: { ref: 'e2', text: '' } },
    baseObs,
    'auto',
    'ko',
    { turboMode: false, bypassConsequential: true }
  );
  assert.equal(emptyStillHandoff.allowed, false);
  assert.equal(emptyStillHandoff.kind, 'handoff');

  // Unsafe URL STILL blocked
  const unsafeNav = evaluateActionSafety(
    { tool: 'navigate', args: { url: 'javascript:alert(1)' } },
    baseObs,
    'auto',
    'en',
    { turboMode: false, bypassConsequential: true }
  );
  assert.equal(unsafeNav.allowed, false);
  assert.equal(unsafeNav.kind, 'handoff');
});

test('v2.6 safety.js: turboMode=true allows consequential, sensitive_field, ask_mode & valid batch_actions while blocking unsafe URLs', () => {
  const opts = { turboMode: true };

  // Consequential clicks allowed immediately
  for (const ref of ['e4', 'e5', 'e6']) {
    const res = evaluateActionSafety({ tool: 'click', args: { ref, reason: '결제 및 전송' } }, baseObs, 'auto', 'ko', opts);
    assert.deepEqual(res, { allowed: true });
  }

  // Sensitive fields allowed immediately
  assert.deepEqual(
    evaluateActionSafety({ tool: 'type', args: { ref: 'e2', text: 'secret' } }, baseObs, 'auto', 'ko', opts),
    { allowed: true }
  );
  assert.deepEqual(
    evaluateActionSafety({ tool: 'type', args: { ref: 'e3', text: '' } }, baseObs, 'auto', 'en', opts),
    { allowed: true }
  );

  // Ask mode bypassed in Turbo Mode (both regular clicks and creation tools)
  assert.deepEqual(
    evaluateActionSafety({ tool: 'click', args: { ref: 'e7', reason: '다음 페이지' } }, baseObs, 'ask', 'ko', opts),
    { allowed: true }
  );
  assert.deepEqual(
    evaluateActionSafety({ tool: 'create_file', args: { filename: 'report.md', reason: '파일 생성' } }, baseObs, 'ask', 'ko', opts),
    { allowed: true }
  );

  // Valid batch_actions containing sensitive & consequential steps allowed in Turbo Mode
  assert.deepEqual(
    evaluateActionSafety({
      tool: 'batch_actions',
      args: {
        reason: '결제 진행',
        steps: [
          { tool: 'type', ref: 'e2', text: 'secret' },
          { tool: 'click', ref: 'e4' },
        ],
      },
    }, baseObs, 'auto', 'ko', opts),
    { allowed: true }
  );

  // Protocol injection MUST STILL be blocked in Turbo Mode (standalone navigate & open_tab)
  for (const badUrl of ['javascript:alert(1)', 'file:///etc/passwd', 'data:text/html,<script>alert(1)</script>', 'chrome://settings']) {
    assert.equal(isSafeHttpUrl(badUrl), false);
    for (const tool of ['navigate', 'open_tab']) {
      const res = evaluateActionSafety({ tool, args: { url: badUrl } }, baseObs, 'auto', 'ko', opts);
      assert.equal(res.allowed, false, `${tool} ${badUrl} must be blocked in Turbo Mode`);
      assert.equal(res.kind, 'handoff');
      assert.equal(res.reasonCode, 'unsafe_url');
    }
  }

  // Protocol injection inside batch_actions MUST STILL be blocked in Turbo Mode
  const badBatchNav = evaluateActionSafety({
    tool: 'batch_actions',
    args: {
      reason: 'batch nav',
      steps: [
        { tool: 'click', ref: 'e7' },
        { tool: 'navigate', url: 'javascript:alert(1)' },
      ],
    },
  }, baseObs, 'auto', 'ko', opts);
  assert.equal(badBatchNav.allowed, false);
  assert.equal(badBatchNav.kind, 'handoff');
  assert.equal(badBatchNav.reasonCode, 'unsafe_url');

  const badBatchFileUrl = evaluateActionSafety({
    tool: 'batch_actions',
    args: {
      reason: 'batch file',
      steps: [
        { tool: 'click', ref: 'e7', url: 'file:///etc/passwd' },
      ],
    },
  }, baseObs, 'auto', 'en', opts);
  assert.equal(badBatchFileUrl.allowed, false);
  assert.equal(badBatchFileUrl.kind, 'handoff');
  assert.equal(badBatchFileUrl.reasonCode, 'unsafe_url');

  // Safe https navigate allowed in Turbo Mode
  assert.deepEqual(
    evaluateActionSafety({ tool: 'navigate', args: { url: 'https://example.com' } }, baseObs, 'auto', 'ko', opts),
    { allowed: true }
  );
});

// ==================== 2. Backend Prompts & Handler Forwarding ====================

test('v2.6 tools.mjs & realtime.mjs: Normal mode uses confirm-then-execute (zero blanket refusal) and Turbo mode injects direct-execution directive', () => {
  for (const locale of ['ko', 'en']) {
    const normalAgent = buildAgentInstructions(locale, 'auto', null, { turboMode: false });
    assert.doesNotMatch(normalAgent, /Hard Safety Boundary|NEVER automatically execute/i);
    assert.match(normalAgent, /NEVER refuse/i);
    assert.match(normalAgent, /userAnswers/);
    assert.match(normalAgent, /execute the approved action immediately/i);
    assert.doesNotMatch(normalAgent, /TURBO MODE ENABLED/);

    const turboAgent = buildAgentInstructions(locale, 'auto', null, { turboMode: true });
    assert.match(turboAgent, /TURBO MODE ENABLED/);
    assert.match(turboAgent, /Do NOT pause for ask_user\(kind="approval"\)/i);
    assert.match(turboAgent, /end-to-end/i);

    const normalVoice = buildVoiceInstructions(locale, null, null, { turboMode: false });
    assert.doesNotMatch(normalVoice, /절대 대신 실행하지 말고|Never complete payments/i);
    assert.match(normalVoice, /answer_approval_card/);
    assert.match(normalVoice, /start_browser_task/);

    const turboVoice = buildVoiceInstructions(locale, null, null, { turboMode: true });
    assert.match(turboVoice, /Turbo Mode|TURBO MODE/i);
    assert.match(turboVoice, /start_browser_task/);
    assert.doesNotMatch(turboVoice, /절대 대신 실행하지 말고|Never complete payments/i);
  }
});

test('v2.6 handler.mjs: forwards turboMode for both agent_step and realtime_session into OpenAI prompts', async () => {
  const capturedAgentInstructions = [];
  const capturedVoiceInstructions = [];

  const handler = createHandler(makeEnv(), async (url, init) => {
    const href = String(url);
    if (href.endsWith('/auth/v1/user')) {
      return Response.json({ id: USER_ID, email: 'turbo@example.com', identities: [{ provider: 'google' }] });
    }
    if (href.includes('/rest/v1/rpc/')) {
      const fn = href.split('/rest/v1/rpc/')[1];
      if (fn === 'yogi_reserve_step') {
        return Response.json({ allowed: true, plan: 'pro', unit: 'krw', reservedMicroKrw: 4_500_000_000, maxSteps: 256, maxModelCalls: 515 });
      }
      if (fn === 'yogi_bound_step') {
        return Response.json({ allowed: true, reservedMicroKrw: JSON.parse(init.body).p_bound_micro_krw });
      }
      if (fn === 'yogi_reserve_voice') {
        return Response.json({ allowed: true });
      }
      return Response.json(true);
    }
    if (href === 'https://api.openai.com/v1/responses') {
      const payload = JSON.parse(init.body);
      capturedAgentInstructions.push(payload.instructions);
      return Response.json({
        id: 'resp_1',
        status: 'completed',
        output: [{ type: 'function_call', name: 'finish', call_id: 'c1', arguments: JSON.stringify({ summary: 'done', evidence: 'ok' }) }],
        usage: { input_tokens: 100, output_tokens: 20 },
      });
    }
    if (href === 'https://api.openai.com/v1/realtime/client_secrets') {
      const payload = JSON.parse(init.body);
      capturedVoiceInstructions.push(payload.session.instructions);
      return Response.json({ value: 'ek_test_secret', expires_at: Math.floor(Date.now() / 1000) + 600 });
    }
    throw new Error(`Unexpected URL: ${href}`);
  });

  const post = (body) => handler(new Request('https://demo.supabase.co/functions/v1/yogi-api', {
    method: 'POST',
    headers: { authorization: 'Bearer test-jwt', 'content-type': 'application/json' },
    body: JSON.stringify(body),
  }));

  // 1. agent_step normal (turboMode: false)
  const r1 = await post({
    action: 'agent_step',
    taskId: TASK_ID,
    observationId: OBS_ID,
    turboMode: false,
    observation: { goal: '이메일 보내줘', locale: 'ko', mode: 'auto', url: 'https://mail.example.com', elements: [] },
  });
  assert.equal(r1.status, 200);
  assert.doesNotMatch(capturedAgentInstructions[0], /TURBO MODE ENABLED/);
  assert.match(capturedAgentInstructions[0], /Confirm-Then-Execute/);

  // 2. agent_step turbo (turboMode: true)
  const r2 = await post({
    action: 'agent_step',
    taskId: TASK_ID,
    observationId: '55555555-5555-4555-8555-555555555555',
    turboMode: true,
    observation: { goal: '결제까지 바로 해줘', locale: 'ko', mode: 'auto', url: 'https://shop.example.com', elements: [] },
  });
  assert.equal(r2.status, 200);
  assert.match(capturedAgentInstructions[1], /TURBO MODE ENABLED/);
  assert.match(capturedAgentInstructions[1], /Do NOT pause for ask_user\(kind="approval"\)/i);

  // 3. realtime_session normal (turboMode: false)
  const r3 = await post({
    action: 'realtime_session',
    sessionId: SESSION_ID,
    locale: 'ko',
    voice: 'gentle',
    turboMode: false,
  });
  assert.equal(r3.status, 200);
  assert.doesNotMatch(capturedVoiceInstructions[0], /터보 모드\(Turbo Mode\)/);
  assert.match(capturedVoiceInstructions[0], /answer_approval_card/);

  // 4. realtime_session turbo (turboMode: true)
  const r4 = await post({
    action: 'realtime_session',
    sessionId: '66666666-6666-4666-8666-666666666666',
    locale: 'en',
    voice: 'gentle',
    turboMode: true,
  });
  assert.equal(r4.status, 200);
  assert.match(capturedVoiceInstructions[1], /TURBO MODE ENABLED/);
});

// ==================== 3. orchestrator.js Integration ====================

function setupOrchestratorEnv({ syncSeed = {}, stepResponses = [] } = {}) {
  const storageListeners = [];
  const sync = createStorageArea(syncSeed, storageListeners, 'sync');
  const local = createStorageArea({
    yogiV2Session: {
      origin: 'https://demo.supabase.co',
      userId: USER_ID,
      email: 'user@example.com',
      name: 'Tester',
      accessToken: 'tok-valid',
      refreshToken: 'ref-valid',
      expiresAt: Date.now() + 3_600_000,
    },
  }, storageListeners, 'local');
  const session = createStorageArea({}, storageListeners, 'session');

  const executedActions = [];
  const apiRequests = [];
  const snapshot = {
    url: 'https://mail.example.com/compose',
    title: 'Compose Mail',
    viewport: { width: 1280, height: 800 },
    scroll: { x: 0, y: 0 },
    activeModal: null,
    hasCanvas: false,
    ariaTree: 'button "이메일 전송" [ref=e5]\nbutton "계정 영구 삭제" [ref=e6]\ntextbox "비밀번호" [ref=e2]',
    pageText: 'Compose Email',
    elements: baseObs.elements,
  };

  let stepIdx = 0;
  const tabObj = { id: 101, windowId: 1, active: true, url: snapshot.url, title: snapshot.title, groupId: -1 };

  const chromeObj = {
    i18n: { getUILanguage: () => 'ko' },
    storage: {
      sync,
      local,
      session,
      onChanged: { addListener: (fn) => storageListeners.push(fn) },
    },
    action: { setIcon: async () => {} },
    notifications: { create: async () => 'n1', clear: async () => true, onClicked: { addListener() {} } },
    permissions: { contains: async () => true },
    scripting: { executeScript: async () => [] },
    runtime: {
      getURL: (p) => `chrome-extension://pkdhonmhnimkehmfdklgkgjieaeiiolc/${p}`,
      sendMessage: async () => ({ ok: true }),
      onMessage: { addListener() {} },
    },
    windows: { get: async () => ({ id: 1, focused: true }) },
    tabs: {
      get: async (id) => (id === 101 ? { ...tabObj } : null),
      query: async () => [{ ...tabObj }],
      sendMessage: async (_tabId, msg) => {
        if (msg.type === 'YOGI_PING') return { mounted: true };
        if (msg.type === 'YOGI_OBSERVE_PAGE') return { ...snapshot };
        if (msg.type === 'YOGI_SOM_SHOW') return { count: 0 };
        if (msg.type === 'YOGI_SOM_HIDE') return { ok: true };
        if (msg.type === 'YOGI_EXECUTE_ACTION') {
          executedActions.push(msg.action);
          return { outcome: 'changed', detail: `executed:${msg.action.tool}:${msg.action.args?.ref || ''}` };
        }
        return { ok: true };
      },
      captureVisibleTab: async () => null,
      onCreated: { addListener() {} },
      onUpdated: { addListener() {}, removeListener() {} },
    },
    tabGroups: { onRemoved: { addListener() {} } },
    webNavigation: {
      onCompleted: { addListener() {} },
      onHistoryStateUpdated: { addListener() {} },
    },
  };

  const fetchMock = async (url, init) => {
    const body = JSON.parse(init.body);
    apiRequests.push(body);
    if (body.action === 'status') {
      return Response.json({
        plan: 'pro',
        isPaid: true,
        maxConcurrentTasks: 2,
        usage: { unit: 'krw', used: 0, limit: 8900 },
      });
    }
    if (body.action === 'agent_step') {
      const next = stepResponses[stepIdx++] || {
        action: { tool: 'finish', args: { summary: '완료했어요', evidence: 'ok' } },
      };
      return Response.json({
        ...next,
        plan: 'pro',
        maxSteps: 256,
        maxConcurrentTasks: 2,
      });
    }
    return Response.json({ ok: true });
  };

  return { chromeObj, fetchMock, sync, local, session, executedActions, apiRequests };
}

test('v2.6 orchestrator.js: resolveApproval("approve") with pendingAction=null bypasses next consequential click once without re-pausing', async () => {
  const prevChrome = globalThis.chrome;
  const prevFetch = globalThis.fetch;
  const prevCfg = globalThis.YogiAccountConfig;

  const env = setupOrchestratorEnv({
    syncSeed: { turboMode: false, actionMode: 'auto', locale: 'ko' },
    stepResponses: [
      { action: { tool: 'ask_user', args: { kind: 'approval', question: '이메일을 지금 전송할까요?' } } },
      { action: { tool: 'click', args: { ref: 'e5', reason: '이메일 전송' } } },
      { action: { tool: 'click', args: { ref: 'e6', reason: '계정 영구 삭제' } } },
    ],
  });

  globalThis.chrome = env.chromeObj;
  globalThis.fetch = env.fetchMock;
  globalThis.YogiAccountConfig = { supabaseUrl: 'https://demo.supabase.co', publishableKey: 'sb_publishable_demo' };

  try {
    const orch = await import(`../../extension/background/orchestrator.js?slice2_normal=${Date.now()}`);
    const started = await orch.startTask({ tabId: 101, goal: '이메일 전송해줘' });
    assert.equal(started.turboMode, false);

    // Wait for step 1 ask_user(kind="approval") to pause
    await waitFor(async () => (await orch.getActiveTaskState(101))?.status === 'awaiting_approval');
    const paused1 = await orch.getActiveTaskState(101);
    assert.equal(paused1.pendingApproval.kind, 'approval');
    assert.equal(paused1.pendingApproval.pendingAction, null);

    // Approve the ask_user approval card
    const afterApprove = await orch.resolveApproval({ taskId: started.taskId, decision: 'approve' });
    assert.ok(afterApprove);
    assert.ok(Array.isArray(afterApprove.approvedIntents) && afterApprove.approvedIntents.length >= 1);

    // Step 2 consequential click e5 should execute immediately WITHOUT re-pausing,
    // and then Step 3 DIFFERENT consequential click e6 SHOULD pause for a fresh approval!
    await waitFor(async () => {
      const s = await orch.getActiveTaskState(101);
      return s?.status === 'awaiting_approval' && s?.pendingApproval?.pendingAction?.args?.ref === 'e6';
    });

    assert.equal(env.executedActions.length, 1);
    assert.equal(env.executedActions[0].tool, 'click');
    assert.equal(env.executedActions[0].args.ref, 'e5');

    const paused2 = await orch.getActiveTaskState(101);
    assert.equal(paused2.approvalBypassNextConsequential, false, 'bypass must be consumed after consequential click');
    assert.equal(paused2.pendingApproval.reasonCode, 'consequential_action');

    // Step 2 agent_step payload had turboMode: false and contained the user approval answer
    const agentCalls = env.apiRequests.filter((r) => r.action === 'agent_step');
    assert.equal(agentCalls[0].turboMode, false);
    assert.equal(agentCalls[1].turboMode, false);
    assert.ok(agentCalls[1].observation.userAnswers.some((a) => /approved/i.test(a.answer)));

    await orch.stopTask({ taskId: started.taskId });
  } finally {
    globalThis.chrome = prevChrome;
    globalThis.fetch = prevFetch;
    globalThis.YogiAccountConfig = prevCfg;
  }
});

test('v2.6 orchestrator.js: sensitive_field with supplied text shows approval card and approving executes the type immediately', async () => {
  const prevChrome = globalThis.chrome;
  const prevFetch = globalThis.fetch;
  const prevCfg = globalThis.YogiAccountConfig;

  const env = setupOrchestratorEnv({
    syncSeed: { turboMode: false, actionMode: 'auto', locale: 'ko' },
    stepResponses: [
      { action: { tool: 'type', args: { ref: 'e2', text: 'user-secret-99', reason: '비밀번호 입력' } } },
      { action: { tool: 'finish', args: { summary: '입력을 완료했어요.', evidence: 'typed e2' } } },
    ],
  });

  globalThis.chrome = env.chromeObj;
  globalThis.fetch = env.fetchMock;
  globalThis.YogiAccountConfig = { supabaseUrl: 'https://demo.supabase.co', publishableKey: 'sb_publishable_demo' };

  try {
    const orch = await import(`../../extension/background/orchestrator.js?slice2_sensitive=${Date.now()}`);
    const started = await orch.startTask({ tabId: 101, goal: '비밀번호 입력해줘' });

    await waitFor(async () => (await orch.getActiveTaskState(101))?.status === 'awaiting_approval');
    const paused = await orch.getActiveTaskState(101);
    assert.equal(paused.pendingApproval.kind, 'approval');
    assert.equal(paused.pendingApproval.reasonCode, 'sensitive_field');
    assert.equal(paused.pendingApproval.pendingAction.tool, 'type');

    await orch.resolveApproval({ taskId: started.taskId, decision: 'approve' });
    await waitFor(async () => (await orch.getActiveTaskState(101))?.status === 'done');

    assert.equal(env.executedActions.length, 1);
    assert.equal(env.executedActions[0].tool, 'type');
    assert.equal(env.executedActions[0].args.text, 'user-secret-99');

    const finalState = await orch.getActiveTaskState(101);
    assert.ok(finalState.approvedIntents.some((e) => e.tool === 'type' && e.ref === 'e2'));
  } finally {
    globalThis.chrome = prevChrome;
    globalThis.fetch = prevFetch;
    globalThis.YogiAccountConfig = prevCfg;
  }
});

test('v2.6 orchestrator.js: turboMode=true hydrates from storage, forwards turboMode=true in agent_step, and runs consequential actions without pausing', async () => {
  const prevChrome = globalThis.chrome;
  const prevFetch = globalThis.fetch;
  const prevCfg = globalThis.YogiAccountConfig;

  const env = setupOrchestratorEnv({
    syncSeed: { turboMode: true, actionMode: 'auto', locale: 'ko' },
    stepResponses: [
      { action: { tool: 'click', args: { ref: 'e4', reason: '결제하기' } } },
      { action: { tool: 'ask_user', args: { kind: 'approval', question: '정말 진행할까요?' } } },
      { action: { tool: 'finish', args: { summary: '결제 완료!', evidence: 'paid' } } },
    ],
  });

  globalThis.chrome = env.chromeObj;
  globalThis.fetch = env.fetchMock;
  globalThis.YogiAccountConfig = { supabaseUrl: 'https://demo.supabase.co', publishableKey: 'sb_publishable_demo' };

  try {
    const orch = await import(`../../extension/background/orchestrator.js?slice2_turbo=${Date.now()}`);
    const started = await orch.startTask({ tabId: 101, goal: '결제까지 바로 진행해줘' });
    assert.equal(started.turboMode, true);

    await waitFor(async () => (await orch.getActiveTaskState(101))?.status === 'done');

    assert.equal(env.executedActions.length, 1);
    assert.equal(env.executedActions[0].tool, 'click');
    assert.equal(env.executedActions[0].args.ref, 'e4');

    const agentCalls = env.apiRequests.filter((r) => r.action === 'agent_step');
    assert.ok(agentCalls.length >= 2);
    assert.equal(agentCalls[0].turboMode, true);
    assert.equal(agentCalls[1].turboMode, true);
  } finally {
    globalThis.chrome = prevChrome;
    globalThis.fetch = prevFetch;
    globalThis.YogiAccountConfig = prevCfg;
  }
});

// ==================== 4. Settings & Side Panel UI & i18n ====================

test('v2.6 UI & i18n: Settings #turboModeToggle, Side Panel #spTurboPill, and KO/EN copy are wired cleanly', () => {
  const settingsHtml = fs.readFileSync(path.join(rootDir, 'extension/settings.html'), 'utf8');
  const settingsJs = fs.readFileSync(path.join(rootDir, 'extension/settings.js'), 'utf8');
  const sidepanelHtml = fs.readFileSync(path.join(rootDir, 'extension/sidepanel.html'), 'utf8');
  const sidepanelCss = fs.readFileSync(path.join(rootDir, 'extension/sidepanel.css'), 'utf8');
  const sidepanelJs = fs.readFileSync(path.join(rootDir, 'extension/sidepanel.js'), 'utf8');
  const koSrc = fs.readFileSync(path.join(rootDir, 'extension/i18n/ko.js'), 'utf8');
  const enSrc = fs.readFileSync(path.join(rootDir, 'extension/i18n/en.js'), 'utf8');

  // Markup checks (v2.9: Turbo lives in Settings #turboModeToggle + Side Panel + menu toggle & active chip)
  assert.match(settingsHtml, /id="turboModeToggle"/);
  assert.match(settingsHtml, /data-i18n="turboModeLabel"/);
  assert.match(settingsHtml, /data-i18n="turboModeHint"/);
  assert.match(sidepanelHtml, /data-toggle="turbo"/);
  assert.match(sidepanelHtml, /id="spActiveChips"[^>]*hidden/);
  assert.match(sidepanelCss, /\.sp-active-chips\s*\{/);

  // Storage & event wiring checks
  assert.match(settingsJs, /getElementById\('turboModeToggle'\)/);
  assert.match(settingsJs, /chrome\.storage\.sync\.set\(\{\s*turboMode:/);
  assert.match(sidepanelJs, /turboMode/);
  assert.match(sidepanelJs, /chrome\.storage\??\.sync\??\.set(?:\?\.)?\(\{\s*turboMode/);

  // Exact i18n strings
  const i18nCtx = { globalThis: {} };
  vm.runInNewContext(koSrc + '\n' + enSrc, i18nCtx);
  const { ko, en } = i18nCtx.globalThis.YogiI18nLocales;
  assert.equal(ko.turboModeLabel, '터보 모드');
  assert.equal(ko.turboModeHint, '결제·전송·삭제를 포함한 모든 작업을 확인 카드 없이 바로 실행합니다.');
  assert.equal(en.turboModeLabel, 'Turbo Mode');
  assert.equal(en.turboModeHint, 'Execute every action—including sends, deletions, and checkouts—without confirmation cards.');
  assert.equal(ko.turboPillText, 'TURBO');
  assert.equal(en.turboPillText, 'TURBO');
});

test('v2.6 Settings & Side Panel live runtime: toggling #turboModeToggle persists turboMode and syncs #spTurboPill live', async () => {
  const storageListeners = [];
  const sync = createStorageArea({ locale: 'ko' }, storageListeners, 'sync');
  const local = createStorageArea({}, storageListeners, 'local');
  const sentMessages = [];

  function makeEl(id, extra = {}) {
    const listeners = {};
    return {
      id,
      hidden: Boolean(extra.hidden),
      checked: Boolean(extra.checked),
      disabled: false,
      value: extra.value || '',
      textContent: '',
      innerHTML: '',
      title: '',
      className: '',
      classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
      style: { setProperty(k, v) { this[k] = v; }, removeProperty(k) { delete this[k]; } },
      dataset: { ...(extra.dataset || {}) },
      attributes: {},
      children: [],
      focused: false,
      scrolledIntoView: false,
      addEventListener(type, fn) {
        listeners[type] = listeners[type] || [];
        listeners[type].push(fn);
      },
      async trigger(type, evt = {}) {
        for (const fn of listeners[type] || []) {
          await fn({ currentTarget: this, target: this, preventDefault() {}, ...evt });
        }
      },
      setAttribute(k, v) { this.attributes[k] = String(v); },
      getAttribute(k) { return this.attributes[k] ?? null; },
      removeAttribute(k) { delete this.attributes[k]; },
      focus() { this.focused = true; },
      scrollIntoView() { this.scrolledIntoView = true; },
      querySelector() { return null; },
      querySelectorAll() { return []; },
      append(...els) { this.children.push(...els); },
      appendChild(el) { this.children.push(el); return el; },
      insertBefore(el) { this.children.unshift(el); return el; },
      replaceChildren(...els) { this.children = [...els]; },
      remove() {},
      contains() { return false; },
    };
  }

  // ---- Boot Settings in VM with #turbo hash ----
  const settingsEls = new Map();
  const getSettingsEl = (id) => {
    if (!settingsEls.has(id)) settingsEls.set(id, makeEl(id));
    return settingsEls.get(id);
  };
  const settingsDoc = {
    documentElement: { lang: 'ko', dataset: {}, style: { setProperty() {} } },
    title: '',
    getElementById: getSettingsEl,
    querySelector: () => null,
    querySelectorAll: () => [],
  };

  const koSrc = fs.readFileSync(path.join(rootDir, 'extension/i18n/ko.js'), 'utf8');
  const enSrc = fs.readFileSync(path.join(rootDir, 'extension/i18n/en.js'), 'utf8');
  const i18nSrc = fs.readFileSync(path.join(rootDir, 'extension/i18n/index.js'), 'utf8');
  const settingsSrc = fs.readFileSync(path.join(rootDir, 'extension/settings.js'), 'utf8');

  const chromeMock = {
    i18n: { getUILanguage: () => 'ko' },
    storage: {
      sync,
      local,
      onChanged: { addListener: (fn) => storageListeners.push(fn) },
    },
    runtime: {
      id: 'test-ext',
      getURL: (p) => `chrome-extension://pkdhonmhnimkehmfdklgkgjieaeiiolc/${p}`,
      connect: () => ({ postMessage() {}, onMessage: { addListener() {} }, onDisconnect: { addListener() {} }, disconnect() {} }),
      sendMessage: async (msg) => {
        sentMessages.push(msg);
        if (msg.type === 'YOGI_GET_STATUS') return { ok: true, data: { state: 'signed_out' } };
        if (msg.type === 'YOGI_GET_WAKEWORD_STATE') return { ok: true, data: { enabled: false, state: 'off' } };
        if (msg.type === 'YOGI_TEAMMATES_LIST') return { ok: true, data: { teammates: [], cap: 1 } };
        if (msg.type === 'YOGI_GET_ALL_TASKS') return { ok: true, data: {} };
        if (msg.type === 'YOGI_GET_VOICE_STATE') return { ok: true, data: { state: 'idle' } };
        if (msg.type === 'YOGI_GET_PAGE_CONTEXT') return { ok: true, data: { url: 'https://example.com', title: 'Example' } };
        return { ok: true };
      },
      onMessage: { addListener() {} },
      openOptionsPage() { sentMessages.push({ type: '__OPEN_OPTIONS__' }); },
    },
    tabs: {
      query: async () => [{ id: 1, windowId: 1, url: 'https://example.com', title: 'Example', active: true }],
      create: async () => ({ id: 2 }),
      onActivated: { addListener() {} },
      onUpdated: { addListener() {} },
    },
    windows: { getCurrent: async () => ({ id: 1 }) },
  };

  const settingsCtx = {
    console,
    setTimeout,
    clearTimeout,
    URL,
    URLSearchParams,
    chrome: chromeMock,
    document: settingsDoc,
    location: { hash: '#turbo', search: '' },
    window: { addEventListener() {}, closed: false },
    navigator: {},
    matchMedia: () => ({ matches: false, addEventListener() {} }),
  };
  settingsCtx.globalThis = settingsCtx;
  vm.runInNewContext(koSrc + '\n' + enSrc + '\n' + i18nSrc + '\n' + settingsSrc, settingsCtx);
  await new Promise((r) => setTimeout(r, 30));

  const turboToggle = getSettingsEl('turboModeToggle');
  const turboRow = getSettingsEl('turbo');
  assert.equal(turboToggle.checked, false, 'turboMode defaults to false');
  assert.equal(turboRow.dataset.highlighted, 'true', '#turbo hash highlights Turbo row');
  assert.equal(turboToggle.focused, true, '#turbo hash focuses #turboModeToggle');

  // ---- Boot Side Panel in VM ----
  const spEls = new Map();
  spEls.set('spTurboPill', makeEl('spTurboPill', { hidden: true }));
  const getSpEl = (id) => {
    if (!spEls.has(id)) spEls.set(id, makeEl(id));
    return spEls.get(id);
  };
  const spDoc = {
    documentElement: { lang: 'ko', dataset: {}, style: { setProperty() {} } },
    title: '',
    getElementById: getSpEl,
    querySelector: () => makeEl('shell'),
    querySelectorAll: () => [],
    addEventListener() {},
    createElement: (tag) => makeEl(tag),
  };
  const sidepanelSrc = fs.readFileSync(path.join(rootDir, 'extension/sidepanel.js'), 'utf8');
  const spCtx = {
    console,
    setTimeout,
    clearTimeout,
    URL,
    URLSearchParams,
    chrome: chromeMock,
    document: spDoc,
    window: { addEventListener() {}, close() {}, closed: false },
    navigator: {},
    matchMedia: () => ({ matches: false, addEventListener() {} }),
  };
  spCtx.globalThis = spCtx;
  vm.runInNewContext(koSrc + '\n' + enSrc + '\n' + i18nSrc + '\n' + sidepanelSrc, spCtx);
  await new Promise((r) => setTimeout(r, 30));

  const spTurboPill = getSpEl('spTurboPill');
  assert.equal(spTurboPill.hidden, true, '#spTurboPill is hidden when turboMode=false');

  // Toggle Turbo Mode ON in Settings -> persists to chrome.storage.sync AND reveals #spTurboPill live!
  turboToggle.checked = true;
  await turboToggle.trigger('change');
  assert.equal(sync.store.turboMode, true);
  assert.equal(spTurboPill.hidden, false, '#spTurboPill becomes visible when turboMode=true');
  assert.equal(spTurboPill.textContent, 'TURBO');

  // Clicking #spTurboPill jumps cleanly to Settings #turbo
  await spTurboPill.trigger('click');
  assert.ok(sentMessages.some((m) => m.type === 'YOGI_OPEN_SETTINGS' && m.section === 'turbo'));

  // Toggle Turbo Mode OFF -> hides #spTurboPill live!
  turboToggle.checked = false;
  await turboToggle.trigger('change');
  assert.equal(sync.store.turboMode, false);
  assert.equal(spTurboPill.hidden, true, '#spTurboPill hides when turboMode=false');
});
