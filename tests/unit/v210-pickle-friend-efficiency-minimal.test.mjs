import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '../..');
const read = (rel) => fs.readFileSync(path.join(rootDir, rel), 'utf8');

function createStorageMock(initial = {}) {
  const store = { ...initial };
  return {
    store,
    async get(keys) {
      if (!keys) return { ...store };
      const list = Array.isArray(keys) ? keys : (typeof keys === 'string' ? [keys] : Object.keys(keys));
      const out = {};
      for (const k of list) {
        if (k in store) out[k] = store[k];
      }
      return out;
    },
    async set(patch) {
      Object.assign(store, patch);
    },
    async remove(keys) {
      for (const k of Array.isArray(keys) ? keys : [keys]) delete store[k];
    },
  };
}

// 1. Prompt Cache Static Prefix Purity + Deterministic prompt_cache_key
test('v2.10 [1] Static prompt prefix has zero dynamic tokens and deterministic prompt_cache_key across turns', async () => {
  const { buildStaticAgentInstructions, buildDynamicTurnContext, resolveToolsetBucket, getToolsForBucket } = await import(
    path.join(rootDir, 'supabase/functions/yogi-api/tools.mjs')
  );
  const { buildPromptCacheKey } = await import(
    path.join(rootDir, 'supabase/functions/yogi-api/openai.mjs')
  );

  const staticA = buildStaticAgentInstructions('ko', 'auto', 'browser_core', { turboMode: false });
  const staticB = buildStaticAgentInstructions('ko', 'auto', 'browser_core', { turboMode: false });
  assert.equal(staticA, staticB);
  assert.doesNotMatch(staticA, /거기|친근한 친구|example\.com|3줄 요약/);

  const dynCasual = buildDynamicTurnContext({
    locale: 'ko',
    character: { name: '거기', speechStyle: 'casual', customBio: '친근한 친구' },
    preferredTool: 'web_search',
    siteMemory: { host: 'example.com', notes: 'search at top' },
  });
  assert.match(dynCasual, /거기/);
  assert.match(dynCasual, /반말|casual/i);
  assert.match(dynCasual, /example\.com/);

  assert.equal(buildPromptCacheKey('ko', 'auto', 'browser_core', { turboMode: false }), 'yogi-agent-v210:ko:auto:browser_core');
  assert.equal(buildPromptCacheKey('ko', 'auto', 'browser_core', { turboMode: true }), 'yogi-agent-v210:ko:auto:browser_core:turbo');

  assert.equal(resolveToolsetBucket({ mode: 'guide' }), 'guide');
  assert.equal(resolveToolsetBucket({ mode: 'auto', isPaid: false, hasCanvas: false }), 'browser_core');
  assert.equal(resolveToolsetBucket({ mode: 'auto', isPaid: true, hasCanvas: true }), 'browser_full');
  assert.ok(getToolsForBucket('browser_core').length < getToolsForBucket('browser_full').length);
});

// 2. Slim ARIA Snapshot Wire Payload (omits redundant elements / effectHint while keeping safety accuracy)
test('v2.10 [2] Slim ARIA snapshot strips redundant elements array & effectHint on API wire while safety.js keeps full precision', async () => {
  const { buildResponsesInput } = await import(path.join(rootDir, 'supabase/functions/yogi-api/openai.mjs'));
  const safety = await import(path.join(rootDir, 'extension/background/safety.js'));

  const payload = {
    goal: '검색해 줘',
    url: 'https://shop.example.com/cart',
    title: '장바구니',
    ariaTree: 'ref=e1 button "검색" [effect=submits_form]\nref=e2 link "상세" href=/item/1 [effect=navigates]',
    elements: [
      { ref: 'e1', tag: 'button', label: '검색', effectHint: 'submits_form' },
      { ref: 'e2', tag: 'a', label: '상세', href: '/item/1', effectHint: 'navigates' },
    ],
    stepNumber: 1,
  };
  const built = buildResponsesInput(payload, null, { model: 'gpt-5.4' });
  const textChunk = built.input[0].content.find((c) => c.type === 'input_text')?.text || '';
  assert.doesNotMatch(textChunk, /\[effect=/);
  assert.doesNotMatch(textChunk, /"elements":/);
  assert.match(textChunk, /href=\/item\/1/);

  // Observer caps MAX_ARIA_CHARS at 6500 and exposes hasExposedSecretField
  const observerSrc = read('extension/content/observer.js');
  assert.match(observerSrc, /MAX_ARIA_CHARS\s*=\s*6500/);
  assert.match(observerSrc, /hasExposedSecretField/);

  // Client safety allows up to 6 safe atomic steps in batch_actions
  const batch6 = Array.from({ length: 6 }, (_, i) => ({ tool: 'click', ref: `e${i + 1}` }));
  assert.equal(safety.evaluateActionSafety({ tool: 'batch_actions', args: { steps: batch6 } }, { elements: [] }, 'auto', 'ko').allowed, true);
});

// 3. Adaptive Vision + Secret-Safe Screenshot Refusal
test('v2.10 [3] Adaptive vision skips clean DOM screenshots and blocks screenshots whenever a Vault secret is exposed', async () => {
  const prevChrome = globalThis.chrome;
  globalThis.chrome = {
    runtime: { id: 'test-ext', sendMessage: async () => ({ ok: true }) },
    storage: {
      local: { get: async () => ({}), set: async () => {}, remove: async () => {}, setAccessLevel: async () => {} },
      sync: { get: async () => ({}), set: async () => {} },
    },
  };
  try {
    const { resolveVisionDetail } = await import(path.join(rootDir, 'supabase/functions/yogi-api/openai.mjs'));
    const orch = await import(path.join(rootDir, 'extension/background/orchestrator.js'));

    assert.equal(resolveVisionDetail({ interactiveCount: 12, stepNumber: 1 }), 'low');
    assert.equal(resolveVisionDetail({ hasCanvas: true, interactiveCount: 12, stepNumber: 1 }), 'auto');
    assert.equal(resolveVisionDetail({ interactiveCount: 2, stepNumber: 1 }), 'auto');

    // Clean DOM turn skips screenshot
    assert.equal(orch.shouldCaptureSomForStep({
      restricted: false,
      prevTool: 'click',
      stepNumber: 2,
      interactiveCount: 12,
      hasCanvas: false,
      stepDelta: { modalOpened: false, modalClosed: false },
    }), false);

    // Exposed secret ALWAYS refuses screenshot even on canvas/modal
    assert.equal(orch.shouldCaptureSomForStep({
      restricted: false,
      prevTool: 'fill_vault_credential',
      stepNumber: 1,
      interactiveCount: 0,
      hasCanvas: true,
      secretExposed: true,
      stepDelta: { modalOpened: true },
    }), false);

    const orchSrc = read('extension/background/orchestrator.js');
    assert.match(orchSrc, /screenshot_blocked_secret_exposed/);
    assert.match(orchSrc, /YOGI_CHECK_SECRET_EXPOSED/);
  } finally {
    globalThis.chrome = prevChrome;
  }
});

// 4. 2-Retry Identical-Error Circuit Breaker
test('v2.10 [4] 2-retry identical-error circuit breaker halts cleanly with needsUserHandoff', async () => {
  const { buildErrorSignature, evaluateIdenticalErrorBreaker } = await import(
    path.join(rootDir, 'extension/background/anti-loop.js')
  );

  const sig1 = buildErrorSignature({ tool: 'click', ref: 'e5', outcome: 'error', errorCode: 'not_found' });
  const sig2 = buildErrorSignature({ tool: 'click', ref: 'e5', outcome: 'error', errorCode: 'not_found' });
  assert.equal(sig1, sig2);
  assert.ok(sig1.length > 0);

  const single = evaluateIdenticalErrorBreaker([{ tool: 'click', ref: 'e5', outcome: 'error', errorCode: 'not_found' }]);
  assert.equal(single.circuitOpen, false);

  const twice = evaluateIdenticalErrorBreaker([
    { tool: 'click', ref: 'e5', outcome: 'error', errorCode: 'not_found' },
    { tool: 'click', ref: 'e5', outcome: 'error', errorCode: 'not_found' },
  ]);
  assert.equal(twice.circuitOpen, true);
  assert.equal(twice.reason, 'identical_error_2_retries');
  assert.equal(twice.needsUserHandoff, true);
});

// 5. Weekly-vs-Monthly 429 UI & Paywall Classification
test('v2.10 [5] Paywall openQuotaExhaustedModal distinguishes weekly_limit vs monthly_limit accurately with reset timestamp', () => {
  const paywallSrc = read('extension/ui/paywall.js');
  const spSrc = read('extension/sidepanel.js');

  assert.match(paywallSrc, /isMonthlyLimit\s*=/);
  assert.match(paywallSrc, /normCode\s*===\s*'monthly_limit'/);
  assert.match(paywallSrc, /isWeeklyLimit\s*=\s*!isMonthlyLimit/);
  assert.match(paywallSrc, /normCode\s*===\s*'weekly_limit'/);
  assert.match(paywallSrc, /이번 주 사용량을 모두 사용했어요/);
  assert.match(paywallSrc, /You've reached this week's usage limit/);
  assert.doesNotMatch(paywallSrc, /void reason;\s*\n\s*void code;/);
  assert.doesNotMatch(paywallSrc, /Need more monthly headroom\?/);

  // Sidepanel reads nested tk.quotaExhausted first and delegates to single-owner classifyQuotaPeriod
  assert.match(spSrc, /const qe = tk\.quotaExhausted/);
  assert.match(spSrc, /usagePeriod:\s*resolvedPeriod/);
  assert.match(spSrc, /YogiPaywall\?\.classifyQuotaPeriod/);
});

// 6. Quiet Billing UI + Monthly Default + Zero Monthly Meter
test('v2.10 [6] Quiet billing UI hides Side Panel header pill, shows weekly % only in Settings, hides plans behind Upgrade, keeps Monthly default', () => {
  const spCss = read('extension/sidepanel.css');
  const spJs = read('extension/sidepanel.js');
  const settingsHtml = read('extension/settings.html');
  const settingsJs = read('extension/settings.js');

  assert.match(spCss, /#spPlanBtn\s*\{\s*display:\s*none\s*!important;/);
  assert.match(spJs, /function renderPlanPill\(\)[\s\S]*?planBtn\.hidden\s*=\s*true/);

  assert.match(settingsHtml, /id="settingsQuietUsageCard"/);
  assert.match(settingsHtml, /id="quietUsagePct"/);
  assert.match(settingsHtml, /id="billingUpgradeToggleBtn"/);
  assert.match(settingsHtml, /<div id="plansSection" hidden/);
  assert.match(settingsHtml, /<div class="topup-box" id="topupSection" hidden/);
  assert.match(settingsHtml, /data-int-val="1"\s+aria-pressed="true"/);
  assert.doesNotMatch(settingsHtml, /monthlyAllowanceBlock|월간 총 사용량/);
  assert.match(settingsJs, /let selectedMonths = 1;/);
  assert.match(settingsJs, /function formatWeeklyPctText/);
});

// 7. Matte-Clay 6 Shapes Default Names, Custom Renaming, Speech Style & Bubble Color
test('v2.10 [7] Matte-clay 6 shape defaults (요기/여기/거기/저기/조기/어디), custom rename preservation, speechStyle & chatBubbleColor', () => {
  const petSrc = read('extension/content/pet-renderer.js');
  const sandbox = { globalThis: {} };
  sandbox.globalThis = sandbox;
  vm.runInNewContext(petSrc, sandbox);
  const PR = sandbox.YogiPetRenderer;

  assert.equal(PR.getDefaultNameForShape('cursor', 'ko'), '요기');
  assert.equal(PR.getDefaultNameForShape('orb', 'ko'), '여기');
  assert.equal(PR.getDefaultNameForShape('clover', 'ko'), '거기');
  assert.equal(PR.getDefaultNameForShape('bean', 'ko'), '저기');
  assert.equal(PR.getDefaultNameForShape('squircle', 'ko'), '조기');
  assert.equal(PR.getDefaultNameForShape('dome', 'ko'), '어디');
  assert.equal(PR.getDefaultNameForShape('cursor', 'en'), 'Yogi');
  assert.equal(PR.getDefaultNameForShape('orb', 'en'), 'Yeogi');
  assert.equal(PR.getDefaultNameForShape('clover', 'en'), 'Geogi');
  assert.equal(PR.getDefaultNameForShape('bean', 'en'), 'Jeogi');
  assert.equal(PR.getDefaultNameForShape('squircle', 'en'), 'Jogi');
  assert.equal(PR.getDefaultNameForShape('dome', 'en'), 'Eodi');
  assert.equal(PR.isDefaultShapeName('거기'), true);
  assert.equal(PR.isDefaultShapeName('모찌'), false);

  const svg = PR.buildCharacterSvg({ shape: 'clover', color: '#4fbba8', eyes: 'classic', accessory: 'none' }, { size: 48, isProOrMax: true });
  assert.match(svg, /radialGradient/, 'Matte soft-clay shading uses radialGradient');
  assert.match(svg, /feGaussianBlur/, 'Matte clay uses soft inner AO filter');
  assert.match(svg, /#131211/, 'Matte dark eyes preserved');

  const tokensCss = read('extension/ui/tokens.css');
  for (const preset of ['default', 'black', 'cream', 'lavender', 'teal']) {
    assert.match(tokensCss, new RegExp(`\\[data-bubble-color="${preset}"\\]`));
  }
  const settingsHtml = read('extension/settings.html');
  assert.match(settingsHtml, /data-speech-val="polite"/);
  assert.match(settingsHtml, /data-speech-val="casual"/);
  assert.match(settingsHtml, /id="bubbleColorGroup"/);
});

// 8. Two-Tier Progress Classification ('read' vs 'browser') + Tab Group Rule
test('v2.10 [8] Two-tier activityKind classifies read vs browser tools and skips Tab Group for pure read/search', async () => {
  const prevChrome = globalThis.chrome;
  globalThis.chrome = {
    runtime: { id: 'test-ext', sendMessage: async () => ({ ok: true }) },
    storage: {
      local: { get: async () => ({}), set: async () => {}, remove: async () => {}, setAccessLevel: async () => {} },
      sync: { get: async () => ({}), set: async () => {} },
    },
  };
  try {
    const orch = await import(path.join(rootDir, 'extension/background/orchestrator.js'));
    assert.equal(orch.classifyActivityKind('read', 'web_search'), 'read');
    assert.equal(orch.classifyActivityKind('read', 'extract_content'), 'read');
    assert.equal(orch.classifyActivityKind('read', 'click'), 'browser');
    assert.equal(orch.classifyActivityKind('read', 'fill_vault_credential'), 'browser');
    assert.equal(orch.classifyActivityKind('browser', 'web_search'), 'browser');

    const orchSrc = read('extension/background/orchestrator.js');
    assert.match(orchSrc, /if \(state\.activityKind === 'browser'\)[\s\S]*?syncYogiTabGroup/);

    const spJs = read('extension/sidepanel.js');
    assert.match(spJs, /sp-tier-a/);
    assert.match(spJs, /sp-tier-b/);
    assert.match(spJs, /직접 진행이 필요한 단계예요/);
  } finally {
    globalThis.chrome = prevChrome;
  }
});

// 9. Local Access Log Write-Before-Action + 7d Counters + Auto-Lock/Instant Lock + Checkout Price-Increase Re-Confirm
test('v2.10 [9] Local Access Log records entries, summarizes 7d counts, enforces Vault auto/manual lock, and safety.js catches checkout price increases', async () => {
  const prevChrome = globalThis.chrome;
  const localMock = createStorageMock();
  globalThis.chrome = { storage: { local: localMock } };

  try {
    const accessLog = await import(path.join(rootDir, 'extension/background/access-log.js'));
    const safety = await import(path.join(rootDir, 'extension/background/safety.js'));

    await accessLog.clearAccessLog();
    await accessLog.appendAccessLog({ category: 'read', domain: 'docs.example.com', label: '문서 읽기', rawAction: 'extract_content' });
    await accessLog.appendAccessLog({ category: 'fill_send', domain: 'bank.example.com', label: '금고 로그인 입력', rawAction: 'fill_vault_credential' });
    await accessLog.appendAccessLog({ category: 'delete', domain: 'mail.example.com', label: '초안 삭제', rawAction: 'click:delete' });

    const allEntries = await accessLog.listAccessLog();
    const sum = accessLog.summarizeAccessLog7d(allEntries);
    assert.equal(sum.read, 1);
    assert.equal(sum.fill_send, 1);
    assert.equal(sum.delete, 1);
    assert.equal(sum.total, 3);

    const days = accessLog.groupAccessLogByDay(allEntries);
    assert.ok(days.length >= 1);

    // Vault auto-lock & manual instant lock
    await accessLog.setVaultAutoLockDays(7);
    await accessLog.touchVaultOpened(Date.now());
    assert.equal(accessLog.isVaultCurrentlyLocked(await accessLog.getVaultLockState()).locked, false);

    await accessLog.setVaultManualLocked(true);
    const manualLocked = accessLog.isVaultCurrentlyLocked(await accessLog.getVaultLockState());
    assert.equal(manualLocked.locked, true);
    assert.equal(manualLocked.reason, 'manual_locked');

    await accessLog.setVaultManualLocked(false);
    const expiredCheck = accessLog.isVaultCurrentlyLocked(await accessLog.getVaultLockState(), Date.now() + 8 * 86_400_000);
    assert.equal(expiredCheck.locked, true);
    assert.equal(expiredCheck.reason, 'auto_lock_expired');

    // Checkout price-increase re-confirmation
    const approvedSnap = safety.extractCheckoutSnapshot({
      ariaTree: '주문 요약 총 결제금액 25,000원 결제하기',
      url: 'https://shop.example.com/checkout',
    });
    const currentSnap = safety.extractCheckoutSnapshot({
      ariaTree: '주문 요약 배송비 6,000원 추가 총 결제금액 31,000원 결제하기',
      url: 'https://shop.example.com/checkout',
    });
    const diff = safety.detectCheckoutPriceIncrease(approvedSnap, currentSnap);
    assert.equal(diff.increased, true);
    assert.equal(diff.delta, 6000);
    assert.match(diff.question, /25,000[\s\S]*31,000/);

    const risk = safety.evaluateActionSafety(
      { tool: 'click', args: { ref: 'e9', reason: '최종 결제하기 클릭' } },
      { elements: [{ ref: 'e9', label: '결제하기' }], url: 'https://shop.example.com/checkout', ariaTree: currentSnap.summary },
      'auto',
      'ko',
      { bypassConsequential: true, approvedCheckoutMeta: approvedSnap },
    );
    assert.equal(risk.allowed, false);
    assert.equal(risk.reasonCode, 'checkout_price_increased');
  } finally {
    globalThis.chrome = prevChrome;
  }
});

// 10. Manifest host_permissions + Zero New Tab Override + /study Deleted + 3-Tier Docs + 2-Line Plain CWS Copy
test('v2.10 [10] Manifest grants http/https without New Tab override, /study deleted, 3-tier docs exist, CWS copy is strictly 2 plain-text lines', () => {
  const manifest = JSON.parse(read('extension/manifest.json'));
  assert.equal(manifest.version, '2.10.0');
  assert.ok(manifest.host_permissions.includes('https://*/*'));
  assert.ok(manifest.host_permissions.includes('http://*/*'));
  assert.equal(manifest.optional_host_permissions, undefined);
  assert.equal(manifest.chrome_url_overrides, undefined, 'Chrome New Tab must NEVER be overridden');

  assert.equal(fs.existsSync(path.join(rootDir, 'landing/study.html')), false);
  assert.equal(fs.existsSync(path.join(rootDir, 'landing/try.html')), false);
  const vercel = JSON.parse(read('landing/vercel.json'));
  assert.equal(vercel.cleanUrls, true);
  assert.equal((vercel.rewrites || []).some((r) => r.source === '/study'), false);

  const versionJson = JSON.parse(read('landing/version.json'));
  assert.equal(versionJson.latestVersion, '2.10.0');

  // 3-tier docs existence & key sections
  const privacyHtml = read('landing/privacy.html');
  const helpHtml = read('landing/help.html');
  const termsHtml = read('landing/terms.html');
  const docsHtml = read('landing/docs.html');
  assert.match(privacyHtml, /한눈에 보기|The short version/);
  assert.match(privacyHtml, /OpenAI/);
  assert.match(privacyHtml, /Supabase/);
  assert.match(helpHtml, /helpSearchInput/);
  assert.match(termsHtml, /한눈에 보기|In brief/);
  assert.match(docsHtml, /AES-GCM/);
  assert.match(docsHtml, /yogiAccessLog/);

  // Strictly 2-line plain-text CWS description with ZERO Markdown (** or `)
  for (const localeFile of ['extension/_locales/ko/messages.json', 'extension/_locales/en/messages.json']) {
    const msgs = JSON.parse(read(localeFile));
    const desc = String(msgs.description?.message || '').trim();
    const lines = desc.split('\n').map((l) => l.trim()).filter(Boolean);
    assert.equal(lines.length, 2, `${localeFile} description must be strictly 2 lines`);
    assert.doesNotMatch(desc, /\*\*|`|•|- /, `${localeFile} description must be plain text with zero Markdown`);
  }
});

// 11. Sound Effects Strictly Scoped & Obey soundEffectsEnabled === false
test('v2.10 [11] Sound effects helper triggers only Confetti/Onboarding/Guide cues and becomes strict no-op when muted', async () => {
  const soundSrc = read('extension/ui/sound-effects.js');
  let oscillatorCount = 0;
  const syncMock = createStorageMock({ soundEffectsEnabled: false });

  class FakeAudioContext {
    constructor() { this.currentTime = 0; this.state = 'running'; this.destination = {}; }
    resume() { return Promise.resolve(); }
    createOscillator() {
      oscillatorCount += 1;
      return {
        type: 'sine',
        frequency: { setValueAtTime() {}, exponentialRampToValueAtTime() {} },
        connect() {},
        start() {},
        stop() {},
      };
    }
    createGain() {
      return {
        gain: { setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {} },
        connect() {},
      };
    }
  }

  const sandbox = {
    globalThis: null,
    AudioContext: FakeAudioContext,
    chrome: { storage: { sync: syncMock, onChanged: { addListener() {} } } },
  };
  sandbox.globalThis = sandbox;
  vm.runInNewContext(soundSrc, sandbox);
  const sfx = sandbox.YogiSoundEffects;

  // Muted -> strict no-op
  const mutedRes = await sfx.playConfettiCelebrate();
  assert.equal(mutedRes, false);
  assert.equal(oscillatorCount, 0);

  // Enabled -> plays gentle chime
  syncMock.store.soundEffectsEnabled = true;
  const guideRes = await sfx.playGuideStep();
  assert.equal(guideRes, true);
  assert.ok(oscillatorCount >= 1);

  const celebRes = await sfx.playConfettiCelebrate();
  assert.equal(celebRes, true);
});

// 13. Interrogate Security & UI Regressions
test('v2.10 [13] Interrogate regressions: CWS <= 132 chars, fail-closed Vault lock, 6-step batch executor, bonusGranted toast, and zero /study in scripts', async () => {
  // CWS localized descriptions stay strictly <= 132 chars and 2 lines
  for (const loc of ['ko', 'en']) {
    const msg = JSON.parse(read(`extension/_locales/${loc}/messages.json`)).description.message;
    assert.ok(msg.length <= 132, `${loc} description length ${msg.length} exceeds Chrome Web Store 132-char limit`);
    assert.equal(msg.split('\n').length, 2, `${loc} description must be strictly 2 lines`);
  }

  // Executor & Orchestrator both allow up to 6 batch_actions steps
  assert.match(read('extension/content/executor.js'), /\.slice\(0,\s*6\)/);
  assert.match(read('extension/background/orchestrator.js'), /\.slice\(0,\s*6\)/);

  // Sidepanel reads bonusGranted (not only granted) and gates confetti sound on confettiEnabled
  const spSrc = read('extension/sidepanel.js');
  assert.match(spSrc, /msg\.bonusGranted\s*\?\?\s*msg\.granted/);
  assert.match(spSrc, /confettiEnabled\s*!==\s*false\s*&&\s*soundEffectsEnabled\s*!==\s*false/);

  // Zero /study URL in promo script
  assert.doesNotMatch(read('scripts/render_promo_video.mjs'), /\/study/);

  // Fail-closed getVaultLockState & touchVaultOpened does not unlock expired Vault
  const prevChrome = globalThis.chrome;
  const localStore = {};
  let throwOnLockGet = false;
  globalThis.chrome = {
    storage: {
      local: {
        get: async (k) => {
          if (throwOnLockGet) throw new Error('storage error');
          if (typeof k === 'string') return { [k]: localStore[k] };
          return { ...localStore };
        },
        set: async (obj) => Object.assign(localStore, obj),
      },
    },
  };
  try {
    const accessLog = await import(path.join(rootDir, 'extension/background/access-log.js'));
    const t0 = Date.parse('2026-12-01T00:00:00Z');
    const t8 = t0 + 8 * 86400000;
    await accessLog.setVaultAutoLockDays(7, t0);
    await accessLog.touchVaultOpened(t8);
    const afterTouch = accessLog.isVaultCurrentlyLocked(await accessLog.getVaultLockState(t8 + 1000), t8 + 1000);
    assert.equal(afterTouch.locked, true, 'touchVaultOpened must NOT unlock expired Vault');

    throwOnLockGet = true;
    const onErr = accessLog.isVaultCurrentlyLocked(await accessLog.getVaultLockState(t8 + 2000), t8 + 2000);
    assert.equal(onErr.locked, true, 'getVaultLockState must fail closed on storage read error');
  } finally {
    globalThis.chrome = prevChrome;
  }
});
