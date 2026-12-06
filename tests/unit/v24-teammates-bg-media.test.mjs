import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '../..');

function createStorageArea(seed = {}) {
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
      Object.assign(store, patch);
    },
    async remove(keys) {
      for (const k of Array.isArray(keys) ? keys : [keys]) delete store[k];
    },
  };
}

function makeMockChrome(seed = {}) {
  const local = createStorageArea(seed.local || {});
  const sync = createStorageArea(seed.sync || {});
  const session = createStorageArea(seed.session || {});
  const setIconCalls = [];
  const runtimeMessages = [];
  const chromeObj = {
    storage: {
      local,
      sync,
      session,
      onChanged: { addListener() {} },
    },
    action: {
      async setIcon(details) {
        setIconCalls.push(details);
      },
    },
    runtime: {
      getURL: (p) => `chrome-extension://pkdhonmhnimkehmfdklgkgjieaeiiolc/${p}`,
      sendMessage: async (msg) => {
        runtimeMessages.push(msg);
        if (seed.onSendMessage) return seed.onSendMessage(msg);
        return { ok: true };
      },
      onMessage: { addListener() {} },
    },
    tabs: {
      onRemoved: { addListener() {} },
      onUpdated: { addListener() {} },
    },
    webNavigation: {
      onCommitted: { addListener() {} },
    },
    notifications: {
      create: async () => 'notif-1',
      clear: async () => true,
      onClicked: { addListener() {} },
    },
  };
  return { chromeObj, local, sync, session, setIconCalls, runtimeMessages };
}

test('v2.4 Teammates Registry: persistent CRUD, distinct non-colliding Slot 0 appearance, and Free(1)/Pro(2)/Max(6) caps', async () => {
  const prevChrome = globalThis.chrome;
  const { chromeObj } = makeMockChrome({
    sync: {
      yogiCharacter: {
        name: '레드 요기',
        shape: 'orb',
        color: '#ef4444',
        eyes: 'wink',
        accessory: 'glasses',
      },
    },
  });
  globalThis.chrome = chromeObj;
  try {
    const mod = await import(`../../extension/background/teammates.js?t=${Date.now()}`);
    assert.equal(mod.getTeammateCapForPlan('free'), 1);
    assert.equal(mod.getTeammateCapForPlan('pro'), 2);
    assert.equal(mod.getTeammateCapForPlan('max'), 6);
    assert.equal(mod.getConcurrencyCapForPlan('free'), 1);
    assert.equal(mod.getConcurrencyCapForPlan('pro'), 2);
    assert.equal(mod.getConcurrencyCapForPlan('max'), 6);
    assert.equal(mod.getSavedTeammateCapForPlan('free'), 1);
    assert.equal(mod.getSavedTeammateCapForPlan('pro'), Infinity);
    assert.equal(mod.getSavedTeammateCapForPlan('max'), Infinity);

    const initial = await mod.listTeammates({
      primaryCharacter: { name: '레드 요기', shape: 'orb', color: '#ef4444', eyes: 'wink', accessory: 'glasses' },
      isProOrMax: true,
    });
    assert.equal(initial.length, 1);
    assert.equal(initial[0].id, 'tm_default');
    assert.equal(initial[0].color, '#ef4444');
    assert.equal(initial[0].shape, 'orb');

    // Free user hitting '+' is blocked with structured paywall_required
    await assert.rejects(
      () => mod.createTeammate({ name: '리서치 요기' }, { plan: 'free', isProOrMax: false }),
      (err) => err.code === 'paywall_required' && err.feature === 'teammates' && err.requiresUpgrade === true && err.cap === 1
    );

    // Pro user can create 1 additional teammate (total 2) with distinct non-colliding appearance
    const second = await mod.createTeammate({ name: '리서치 요기', role: '웹 조사' }, { plan: 'pro', isProOrMax: true });
    assert.equal(second.slot, 1);
    assert.notEqual(`${second.color}:${second.shape}`, '#ef4444:orb', 'New teammate must never collide with Slot 0');
    assert.equal(second.isDefault, false);

    // v2.5: Pro user has unlimited saved teammates (3rd+ teammate succeeds with sequential slot, while concurrency cap remains 2)
    const thirdPro = await mod.createTeammate({ name: '정리 요기' }, { plan: 'pro', isProOrMax: true });
    assert.equal(thirdPro.slot, 2);
    assert.notEqual(`${thirdPro.color}:${thirdPro.shape}`, '#ef4444:orb');

    // Max user can create 6+ saved teammates (slots 3, 4, 5, 6), every slot distinct from Slot 0 (#ef4444 orb)
    for (let i = 0; i < 4; i++) {
      const tm = await mod.createTeammate({ name: `팀메이트 ${i + 4}` }, { plan: 'max', isProOrMax: true });
      assert.equal(tm.slot, i + 3);
      assert.notEqual(`${tm.color}:${tm.shape}`, '#ef4444:orb');
    }
    const allSeven = await mod.listTeammates({ isProOrMax: true });
    assert.equal(allSeven.length, 7);

    // Update and delete non-default teammate; refuse deleting default
    const updated = await mod.updateTeammate(second.id, { role: '가격 비교', pinned: true }, { isProOrMax: true });
    assert.equal(updated.role, '가격 비교');
    assert.equal(updated.pinned, true);

    const blockedDefaultDelete = await mod.deleteTeammate('tm_default');
    assert.equal(blockedDefaultDelete, false, 'Must refuse deleting default teammate');
    const deleted = await mod.deleteTeammate(second.id);
    assert.equal(deleted, true);
    const afterDelete = await mod.listTeammates({ isProOrMax: true });
    assert.equal(afterDelete.length, 6);
  } finally {
    globalThis.chrome = prevChrome;
  }
});

test('v2.4 Orchestrator classifyExecutionMode routes research/secondary/restricted to background and direct actions to foreground', async () => {
  const prevChrome = globalThis.chrome;
  const { chromeObj } = makeMockChrome();
  globalThis.chrome = chromeObj;
  try {
    const { classifyExecutionMode } = await import(`../../extension/background/orchestrator.js?t=${Date.now()}`);
    assert.equal(classifyExecutionMode({ goal: '여기 버튼 눌러줘', activeTabUrl: 'https://example.com' }), 'foreground');
    assert.equal(classifyExecutionMode({ goal: '캔버스에 y=x^2 그래프 그려줘', activeTabUrl: 'https://geogebra.org' }), 'foreground');
    assert.equal(classifyExecutionMode({ goal: '노트북 가격 비교해서 엑셀 파일로 정리해줘', activeTabUrl: 'https://example.com' }), 'background');
    assert.equal(classifyExecutionMode({ goal: 'Research best coffee grinders and compare specs', activeTabUrl: 'https://example.com' }), 'background');
    assert.equal(classifyExecutionMode({ goal: '이 기사 요약해줘', activeTabUrl: 'https://example.com', teammateId: 'tm_research', activeTeammateId: 'tm_default' }), 'background');
    assert.equal(classifyExecutionMode({ goal: '날씨 알려줘', activeTabUrl: 'chrome://newtab/' }), 'background');
    assert.equal(classifyExecutionMode({ goal: '여기 눌러줘', activeTabUrl: 'https://example.com', explicitMode: 'background' }), 'background');
    assert.equal(classifyExecutionMode({ goal: '조사해줘', activeTabUrl: 'https://example.com', explicitMode: 'foreground' }), 'foreground');
  } finally {
    globalThis.chrome = prevChrome;
  }
});

test('v2.4 UX Bugfixes: no mousemove interrupt, unwrapped cursor bubble CSS, live voice subtitle mode, and gaze-tracked glasses', () => {
  // 1. No mousemove interrupt in overlay-cursor.js; Esc & buttons preserved
  const overlaySrc = fs.readFileSync(path.join(rootDir, 'extension/content/overlay-cursor.js'), 'utf8');
  assert.doesNotMatch(overlaySrc, /addEventListener\(\s*['"]mousemove['"]/, 'mousemove interrupt listener must be deleted');
  assert.doesNotMatch(overlaySrc, /mouse_takeover/, 'mouse_takeover reason must be removed');
  assert.match(overlaySrc, /e\.key === 'Escape'/);
  assert.match(overlaySrc, /showVoiceSubtitle/);
  assert.match(overlaySrc, /hideVoiceSubtitle/);

  // 2. Unwrapped cursor label + HeyClicky large bottom voice subtitle CSS
  const css = fs.readFileSync(path.join(rootDir, 'extension/ui/components.css'), 'utf8');
  const labelBlock = css.match(/\.yogi-cursor-label\s*\{[\s\S]*?\}/)?.[0] || '';
  assert.match(labelBlock, /white-space:\s*normal/);
  assert.doesNotMatch(labelBlock, /text-overflow:\s*ellipsis/);
  assert.doesNotMatch(labelBlock, /white-space:\s*nowrap/);
  assert.match(css, /\.yogi-caption-pill\[data-mode="voice"\]/);
  assert.match(css, /font-size:\s*19px/);

  // 3. Glasses live inside <g data-yogi-gaze> alongside <g data-yogi-eyes> (not duplicated outside)
  const rendererSrc = fs.readFileSync(path.join(rootDir, 'extension/content/pet-renderer.js'), 'utf8');
  const sandbox = { window: {}, document: {}, console };
  vm.runInNewContext(rendererSrc, sandbox);
  const svgWithGlasses = sandbox.YogiPetRenderer.buildCharacterSvg(
    { shape: 'cursor', color: '#ef4444', eyes: 'wink', accessory: 'glasses' },
    { size: 42 }
  );
  const gazeMatch = svgWithGlasses.match(/<g\s+data-yogi-gaze[^>]*>([\s\S]*?)<\/g>\s*<\/svg>/);
  assert.ok(gazeMatch, 'SVG must wrap eyes + glasses inside <g data-yogi-gaze>');
  assert.match(gazeMatch[1], /data-yogi-eyes/, 'data-yogi-eyes must sit inside data-yogi-gaze');
  const circleMatches = svgWithGlasses.match(/<circle\b/g) || [];
  const gazeCircles = gazeMatch[1].match(/<circle\b/g) || [];
  assert.equal(circleMatches.length, 2, 'Glasses circles must be rendered exactly once');
  assert.equal(gazeCircles.length, 2, 'Both glasses lenses must live inside data-yogi-gaze');
});

test('v2.4 Corner Launcher hydrates isProOrMax via YOGI_GET_PLAN_FLAGS so Pro #ef4444 color is not clamped', async () => {
  const cornerSrc = fs.readFileSync(path.join(rootDir, 'extension/content/corner-launcher.js'), 'utf8');
  assert.match(cornerSrc, /YOGI_GET_PLAN_FLAGS/, 'corner-launcher.js must query YOGI_GET_PLAN_FLAGS on boot');
  assert.match(cornerSrc, /yogiPlanIsPaid/, 'corner-launcher.js must sync yogiPlanIsPaid changes');
});

test('v2.4 Dynamic Toolbar Icon: icon-sync.js renders 16x16 & 32x32 ImageData and calls chrome.action.setIcon', async () => {
  const prevChrome = globalThis.chrome;
  const prevOffscreen = globalThis.OffscreenCanvas;
  const { chromeObj, setIconCalls } = makeMockChrome({
    sync: {
      yogiCharacter: { shape: 'clover', color: '#ef4444', eyes: 'star', accessory: 'glasses' },
    },
    local: {
      yogiPlanIsPaid: true,
    },
  });

  class FakeOffscreenCanvas {
    constructor(w, h) {
      this.width = w;
      this.height = h;
    }
    getContext() {
      const w = this.width;
      const h = this.height;
      return {
        clearRect() {},
        save() {},
        restore() {},
        scale() {},
        translate() {},
        beginPath() {},
        closePath() {},
        moveTo() {},
        lineTo() {},
        bezierCurveTo() {},
        quadraticCurveTo() {},
        arc() {},
        ellipse() {},
        rect() {},
        roundRect() {},
        fill() {},
        stroke() {},
        createLinearGradient: () => ({ addColorStop() {} }),
        createRadialGradient: () => ({ addColorStop() {} }),
        getImageData: () => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4).fill(200) }),
      };
    }
  }

  globalThis.chrome = chromeObj;
  globalThis.OffscreenCanvas = FakeOffscreenCanvas;
  try {
    const { renderIconImageData, syncToolbarIcon } = await import(`../../extension/background/icon-sync.js?t=${Date.now()}`);
    const img16 = renderIconImageData({ shape: 'clover', color: '#ef4444', eyes: 'star', accessory: 'glasses' }, 16, { isProOrMax: true });
    assert.equal(img16.width, 16);
    assert.equal(img16.height, 16);

    const synced = await syncToolbarIcon();
    assert.equal(synced.ok, true);
    assert.equal(synced.character.color, '#ef4444');
    assert.equal(setIconCalls.length, 1);
    assert.equal(setIconCalls[0].imageData[16].width, 16);
    assert.equal(setIconCalls[0].imageData[32].width, 32);
  } finally {
    globalThis.chrome = prevChrome;
    globalThis.OffscreenCanvas = prevOffscreen;
  }
});

test('v2.4 Paywall Legacy Pro Upgrade Notice & Auth 402 Paywall Error Propagation', () => {
  const paywallSrc = fs.readFileSync(path.join(rootDir, 'extension/ui/paywall.js'), 'utf8');
  const sandbox = { window: {}, document: {}, console };
  vm.runInNewContext(paywallSrc, sandbox);
  const { shouldShowLegacyProUpgradeBanner } = sandbox.YogiPaywall;

  assert.equal(
    shouldShowLegacyProUpgradeBanner({ state: 'signed_in', plan: 'pro', trial: false, legacyProUpgradeAvailable: true, usage: { unit: 'krw', limit: 4500 } }),
    true
  );
  assert.equal(
    shouldShowLegacyProUpgradeBanner({ state: 'signed_in', plan: 'pro', trial: false, usage: { unit: 'krw', limit: 4500 } }),
    true
  );
  assert.equal(
    shouldShowLegacyProUpgradeBanner({ state: 'signed_in', plan: 'pro', trial: false, legacyProUpgradeAvailable: false, usage: { unit: 'krw', limit: 8900 } }),
    false
  );
  assert.equal(
    shouldShowLegacyProUpgradeBanner({ state: 'signed_in', plan: 'pro', trial: true, usage: { unit: 'tasks', limit: 30 } }),
    false
  );
  assert.equal(
    shouldShowLegacyProUpgradeBanner({ state: 'signed_in', plan: 'max', trial: false, usage: { unit: 'krw', limit: 18900 } }),
    false
  );

  // Verify auth.js forwards paywall_required metadata fields
  const authSrc = fs.readFileSync(path.join(rootDir, 'extension/background/auth.js'), 'utf8');
  assert.match(authSrc, /err\.feature = result\.data\.feature/);
  assert.match(authSrc, /err\.requiresUpgrade = Boolean\(result\.data\.requiresUpgrade\)/);
});
