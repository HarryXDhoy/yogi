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

function createInteractiveDom() {
  const byId = new Map();
  const docListeners = new Map();

  class SimElement {
    constructor(tagName, attrs = {}) {
      this.nodeType = 1;
      this.tagName = tagName.toUpperCase();
      this.attrs = { ...attrs };
      this.id = attrs.id || '';
      this.className = attrs.class || '';
      this.hidden = Boolean(attrs.hidden);
      this.disabled = false;
      this.checked = Boolean(attrs.checked);
      this.type = attrs.type || '';
      this.name = attrs.name || '';
      this.value = attrs.value || '';
      this.title = '';
      this.placeholder = '';
      this.href = attrs.href || '';
      this.children = [];
      this.childNodes = [];
      this.parentNode = null;
      this.parentElement = null;
      this.dataset = {};
      for (const [k, v] of Object.entries(attrs)) {
        if (k.startsWith('data-')) {
          const camel = k.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
          this.dataset[camel] = String(v);
        }
      }
      this._listeners = new Map();
      this._innerHTML = '';
      this._textContent = '';
      const self = this;
      this.style = {
        props: {},
        width: '',
        cssText: '',
        setProperty(k, v) {
          this.props[k] = String(v);
        },
        getPropertyValue(k) {
          return this.props[k] || '';
        },
        removeProperty(k) {
          delete this.props[k];
        },
      };
      this.classList = {
        add(...cls) {
          const cur = new Set(self.className.split(/\s+/).filter(Boolean));
          cls.forEach((c) => cur.add(c));
          self.className = [...cur].join(' ');
        },
        remove(...cls) {
          const cur = new Set(self.className.split(/\s+/).filter(Boolean));
          cls.forEach((c) => cur.delete(c));
          self.className = [...cur].join(' ');
        },
        contains(c) {
          return self.className.split(/\s+/).includes(c);
        },
      };
      if (this.id) byId.set(this.id, this);
    }

    set innerHTML(val) {
      this._innerHTML = String(val || '');
      this._textContent = '';
      this.children = [];
      this.childNodes = [];
      const stack = [this];
      const voidTags = new Set(['br', 'hr', 'img', 'input', 'meta', 'link']);
      const tagRe = /<\/?([a-zA-Z0-9-]+)([^>]*)>|([^<]+)/g;
      let m;
      while ((m = tagRe.exec(this._innerHTML)) !== null) {
        if (m[3] !== undefined) {
          const cur = stack[stack.length - 1];
          if (cur && m[3]) cur._textContent += m[3];
          continue;
        }
        const isClose = m[0].startsWith('</');
        const tag = m[1].toLowerCase();
        if (isClose) {
          if (stack.length > 1) stack.pop();
          continue;
        }
        const attrs = {};
        const attrRaw = m[2] || '';
        const attrRe = /([a-zA-Z0-9_:-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g;
        let am;
        while ((am = attrRe.exec(attrRaw)) !== null) {
          attrs[am[1]] = am[2] ?? am[3] ?? am[4] ?? '';
        }
        const child = new SimElement(tag, attrs);
        stack[stack.length - 1].appendChild(child);
        if (!voidTags.has(tag) && !attrRaw.trim().endsWith('/')) {
          stack.push(child);
        }
      }
    }
    get innerHTML() {
      return this._innerHTML;
    }
    set textContent(val) {
      this._textContent = String(val ?? '');
    }
    get textContent() {
      if (this._textContent) return this._textContent;
      return this.children.map((c) => c.textContent).join('');
    }
    get firstElementChild() {
      return this.children[0] || null;
    }
    get lastElementChild() {
      return this.children[this.children.length - 1] || null;
    }
    setAttribute(k, v) {
      this.attrs[k] = String(v);
      if (k === 'id') {
        this.id = String(v);
        byId.set(this.id, this);
      }
      if (k === 'class') this.className = String(v);
      if (k.startsWith('data-')) {
        const camel = k.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
        this.dataset[camel] = String(v);
      }
    }
    getAttribute(k) {
      return Object.prototype.hasOwnProperty.call(this.attrs, k) ? this.attrs[k] : null;
    }
    appendChild(child) {
      if (!child) return child;
      child.parentNode = this;
      child.parentElement = this;
      this.children.push(child);
      this.childNodes.push(child);
      return child;
    }
    append(...nodes) {
      for (const n of nodes) {
        if (typeof n === 'string') this._textContent += n;
        else if (n) this.appendChild(n);
      }
    }
    insertBefore(newNode, refNode) {
      if (!refNode) return this.appendChild(newNode);
      const idx = this.children.indexOf(refNode);
      if (idx === -1) return this.appendChild(newNode);
      newNode.parentNode = this;
      newNode.parentElement = this;
      this.children.splice(idx, 0, newNode);
      this.childNodes.splice(idx, 0, newNode);
      return newNode;
    }
    remove() {
      if (!this.parentNode) return;
      this.parentNode.children = this.parentNode.children.filter((c) => c !== this);
      this.parentNode.childNodes = this.parentNode.childNodes.filter((c) => c !== this);
      this.parentNode = null;
      this.parentElement = null;
    }
    contains(other) {
      let cur = other;
      while (cur) {
        if (cur === this) return true;
        cur = cur.parentNode;
      }
      return false;
    }
    matches(sel) {
      for (const part of sel.split(',').map((s) => s.trim())) {
        if (!part) continue;
        if (part.startsWith('#') && this.id === part.slice(1)) return true;
        if (part.startsWith('.') && this.classList.contains(part.slice(1))) return true;
        const attrMatch = /^\[([^=\]]+)(?:="([^"]*)")?\]$/.exec(part);
        if (attrMatch) {
          const key = attrMatch[1];
          const val = attrMatch[2];
          const actual = this.getAttribute(key);
          if (actual !== null && (val === undefined || actual === val)) return true;
        }
        if (part.endsWith(':last-child')) {
          const base = part.slice(0, -':last-child'.length);
          const siblings = this.parentNode?.children || [];
          if (siblings[siblings.length - 1] === this && (!base || this.matches(base))) return true;
        }
        if (part.toUpperCase() === this.tagName) return true;
      }
      return false;
    }
    closest(sel) {
      let cur = this;
      while (cur) {
        if (cur.matches(sel)) return cur;
        cur = cur.parentNode;
      }
      return null;
    }
    querySelectorAll(sel) {
      const out = [];
      const walk = (node) => {
        for (const ch of node.children || []) {
          if (ch.matches?.(sel)) out.push(ch);
          walk(ch);
        }
      };
      walk(this);
      return out;
    }
    querySelector(sel) {
      return this.querySelectorAll(sel)[0] || null;
    }
    addEventListener(type, fn) {
      if (!this._listeners.has(type)) this._listeners.set(type, []);
      this._listeners.get(type).push(fn);
    }
    click() {
      const ev = {
        type: 'click',
        target: this,
        currentTarget: this,
        defaultPrevented: false,
        preventDefault() {
          this.defaultPrevented = true;
        },
        stopPropagation() {},
        composedPath: () => [this, doc],
      };
      for (const fn of [...(this._listeners.get('click') || [])]) {
        fn(ev);
      }
    }
    focus() {}
    scrollIntoView() {}
  }

  const docEl = new SimElement('html');
  const body = new SimElement('body');
  docEl.appendChild(body);

  const doc = {
    documentElement: docEl,
    body,
    title: '',
    createElement: (tag) => new SimElement(tag),
    getElementById: (id) => byId.get(id) || null,
    querySelector: (sel) => docEl.querySelector(sel),
    querySelectorAll: (sel) => docEl.querySelectorAll(sel),
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, []);
      docListeners.get(type).push(fn);
    },
  };

  const register = (id, tag = 'div', parent = body, attrs = {}) => {
    const el = new SimElement(tag, { id, ...attrs });
    parent.appendChild(el);
    return el;
  };

  return { doc, docEl, body, SimElement, register };
}

test('v2.6 Slice 4: Zero raw won AI budget strings leak anywhere across extension, landing, and backend', () => {
  const forbidden = /AI 예산|원어치|월 4,500원|월 8,900원|월 18,900원|₩4,500|₩8,900|₩18,900|4,500원|8,900원|18,900원|monthly AI budget|AI budgets|\{used\}\/\{limit\}원|₩\{used\}\/\{limit\}|남은 AI 예산|예산 초기화|\{budget\}원/i;

  const filesToAudit = [
    'extension/i18n/ko.js',
    'extension/i18n/en.js',
    'extension/ui/paywall.js',
    'extension/sidepanel.js',
    'extension/settings.js',
    'extension/settings.html',
    'extension/popup.js',
    'landing/index.html',
    'landing/english.js',
    'supabase/functions/yogi-api/handler.mjs',
    'supabase/functions/yogi-api/openai.mjs',
    'supabase/functions/yogi-api/billing.mjs',
  ];

  for (const rel of filesToAudit) {
    const content = fs.readFileSync(path.join(rootDir, rel), 'utf8');
    assert.doesNotMatch(content, forbidden, `Raw won AI budget leak detected in ${rel}`);
  }
});

test('v2.6 Slice 4 Settings: renders weekly + monthly credit gauges, rollover extra credits, and KRW/USD top-up pack triggers', async () => {
  const { doc, body, register } = createInteractiveDom();

  // Mount minimal Settings DOM mirroring settings.html
  const ids = [
    'savedToast', 'settingsTrialBannerSlot', 'legacyProUpgradeBanner', 'signedOutCard', 'signedInCard',
    'accountName', 'accountEmail', 'openBillingPortalBtn', 'manageSubBtn', 'signOutBtn',
    'activePlanLabel', 'allowanceNumbers', 'allowanceFill', 'allowanceReset',
    'monthlyAllowanceBlock', 'monthlyAllowanceNumbers', 'monthlyAllowanceFill', 'monthlyAllowanceReset',
    'extraCreditsRow', 'extraCreditsBalance', 'topupSection', 'topupFreeHint', 'topupSub',
    'topupSmallBtn', 'topupLargeBtn', 'plansSection', 'priceFree', 'pricePro', 'priceMax',
    'openPaywallBtn', 'upgradeProBtn', 'upgradeMaxBtn', 'billingError', 'voiceSelect',
    'wakeword', 'wakeWordToggle', 'wakeWordStatusLabel', 'confettiToggle', 'confettiStatusLabel',
    'characterStudioMount', 'settingsSignInBtn', 'refreshStatusBtn', 'changeShortcutBtn', 'openWelcomeBtn',
  ];
  for (const id of ids) {
    register(id, id.endsWith('Btn') ? 'button' : 'div', body);
  }
  const krwCurrBtn = register('currKrw', 'button', body, { 'data-curr-val': 'KRW' });
  const usdCurrBtn = register('currUsd', 'button', body, { 'data-curr-val': 'USD' });
  register('int12', 'button', body, { 'data-int-val': '12' });
  register('int1', 'button', body, { 'data-int-val': '1' });

  const sentMessages = [];
  const openedTabs = [];
  const proStatus = {
    state: 'signed_in',
    account: { name: 'Kim Pro', email: 'pro@example.com' },
    plan: 'pro',
    isPaid: true,
    trial: false,
    trialEligible: false,
    billingMonths: 1,
    monthlyBudgetKrw: 8900,
    legacyProUpgradeAvailable: false,
    extraCredits: 4500,
    usage: {
      unit: 'credits',
      used: 820,
      limit: 2225,
      resetsAt: '2026-12-13T00:00:00Z',
      period: 'week',
      weekly: { used: 820, limit: 2225, resetsAt: '2026-12-13T00:00:00Z' },
      monthly: { used: 2104, limit: 8900, resetsAt: '2027-01-06T00:00:00Z' },
      extraCredits: 4500,
    },
    topupPacks: [
      { packId: 'pro_s', size: 'small', tierGroup: 'paid', credits: 4500, priceKrw: 5000, priceUsdCents: 399 },
      { packId: 'pro_l', size: 'large', tierGroup: 'paid', credits: 9500, priceKrw: 10000, priceUsdCents: 799 },
    ],
  };

  const chromeMock = {
    i18n: { getUILanguage: () => 'ko' },
    storage: {
      sync: createStorageArea({ locale: 'ko' }),
      local: createStorageArea({}),
      onChanged: { addListener() {} },
    },
    tabs: {
      create: ({ url }) => openedTabs.push(url),
    },
    runtime: {
      getURL: (p) => `chrome-extension://test/${p}`,
      onMessage: { addListener() {} },
      sendMessage: async (msg) => {
        sentMessages.push(msg);
        if (msg.type === 'YOGI_GET_STATUS') return { ok: true, data: proStatus };
        if (msg.type === 'YOGI_GET_WAKEWORD_STATE') return { ok: true, data: { enabled: false, state: 'off' } };
        if (msg.type === 'YOGI_START_TOPUP_CHECKOUT') {
          return { ok: true, data: { url: `https://checkout.example/topup/${msg.packSize}/${msg.currency}` } };
        }
        return { ok: true };
      },
    },
  };

  const sandbox = {
    document: doc,
    window: { addEventListener() {} },
    location: { search: '', hash: '' },
    chrome: chromeMock,
    console,
    setTimeout,
    clearTimeout,
    Promise,
    URLSearchParams,
  };
  sandbox.globalThis = sandbox;
  sandbox.window.globalThis = sandbox;

  for (const rel of [
    'extension/i18n/ko.js',
    'extension/i18n/en.js',
    'extension/i18n/index.js',
    'extension/ui/paywall.js',
    'extension/settings.js',
  ]) {
    vm.runInNewContext(fs.readFileSync(path.join(rootDir, rel), 'utf8'), sandbox);
  }
  await new Promise((r) => setTimeout(r, 30));

  // Weekly + monthly gauges and rollover extra credits are displayed strictly in credits
  assert.match(doc.getElementById('allowanceNumbers').textContent, /820 \/ 2,225 크레딧/);
  assert.doesNotMatch(doc.getElementById('allowanceNumbers').textContent, /₩|원/);
  assert.equal(doc.getElementById('monthlyAllowanceBlock').hidden, false);
  assert.match(doc.getElementById('monthlyAllowanceNumbers').textContent, /2,104 \/ 8,900 크레딧/);
  assert.equal(doc.getElementById('extraCreditsRow').hidden, false);
  assert.match(doc.getElementById('extraCreditsBalance').textContent, /4,500 크레딧/);
  assert.equal(doc.getElementById('topupFreeHint').hidden, true);
  assert.match(doc.getElementById('topupSmallBtn').textContent, /5,000원 · 4,500 크레딧/);
  assert.match(doc.getElementById('topupLargeBtn').textContent, /10,000원 · 9,500 크레딧/);

  // Clicking small pack triggers YOGI_START_TOPUP_CHECKOUT (KRW)
  doc.getElementById('topupSmallBtn').click();
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(openedTabs[0], 'https://checkout.example/topup/small/KRW');

  // Toggle to USD -> buttons update to $3.99 / $7.99 and checkout uses USD
  usdCurrBtn.click();
  assert.match(doc.getElementById('topupSmallBtn').textContent, /\$3\.99 · 4,500/);
  assert.match(doc.getElementById('topupLargeBtn').textContent, /\$7\.99 · 9,500/);
  doc.getElementById('topupLargeBtn').click();
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(openedTabs[1], 'https://checkout.example/topup/large/USD');
  krwCurrBtn.click();
});

test('v2.6 Slice 4 Paywall: highlights Pro at top, renders Free 1-time top-up packs with 3x Pro value badge, and keeps legacy banner accurate', async () => {
  const { doc, body } = createInteractiveDom();
  const openedTabs = [];
  const topupMessages = [];

  const chromeMock = {
    storage: { local: createStorageArea(), sync: createStorageArea() },
    tabs: { create: ({ url }) => openedTabs.push(url) },
    runtime: {
      sendMessage: async (msg) => {
        if (msg.type === 'YOGI_START_TOPUP_CHECKOUT') {
          topupMessages.push(msg);
          return { ok: true, data: { url: `https://checkout.example/free-topup/${msg.packSize}/${msg.currency}` } };
        }
        return { ok: true };
      },
    },
  };

  const sandbox = { document: doc, window: {}, chrome: chromeMock, console, setTimeout, clearTimeout, Promise };
  sandbox.globalThis = sandbox;
  sandbox.window.globalThis = sandbox;

  for (const rel of [
    'extension/i18n/ko.js',
    'extension/i18n/en.js',
    'extension/i18n/index.js',
    'extension/ui/paywall.js',
  ]) {
    vm.runInNewContext(fs.readFileSync(path.join(rootDir, rel), 'utf8'), sandbox);
  }

  // 1. Legacy Pro banner stays false for new Pro with weekly 2,225 / monthly 8,900 credits, true for legacy 4,500 Pro
  assert.equal(
    sandbox.YogiPaywall.shouldShowLegacyProUpgradeBanner({
      state: 'signed_in',
      plan: 'pro',
      trial: false,
      monthlyBudgetKrw: 8900,
      usage: { unit: 'credits', used: 500, limit: 2225, monthly: { used: 500, limit: 8900 } },
    }),
    false
  );
  assert.equal(
    sandbox.YogiPaywall.shouldShowLegacyProUpgradeBanner({
      state: 'signed_in',
      plan: 'pro',
      trial: false,
      monthlyBudgetKrw: 4500,
      usage: { unit: 'credits', used: 200, limit: 1125, monthly: { used: 200, limit: 4500 } },
    }),
    true
  );

  // 2. Free user hitting 10 tasks opens Paywall with Pro featured + Free 1-time packs + 3x comparison badge
  sandbox.YogiPaywall.openPaywallModal({
    locale: 'ko',
    status: { state: 'signed_in', plan: 'free', isPaid: false, trial: false, trialEligible: true },
    initialStep: 3,
    triggerFeature: 'free_limit',
  });

  const featuredPro = body.querySelector('.sw-plan-featured');
  assert.ok(featuredPro, 'Pro plan card must be featured prominently at top');
  const freeTopupBox = body.querySelector('.sw-free-topup-box');
  assert.ok(freeTopupBox, 'Secondary Free 1-time credit pack box must render for Free users');
  assert.match(freeTopupBox.querySelector('.sw-value-compare-badge').textContent, /3배\+/);
  const smallBtn = body.querySelector('[data-sw-topup="small"]');
  const largeBtn = body.querySelector('[data-sw-topup="large"]');
  assert.match(smallBtn.textContent, /5,000원 · 1,500 크레딧/);
  assert.match(largeBtn.textContent, /10,000원 · 3,500 크레딧/);

  smallBtn.click();
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(topupMessages.length, 1);
  assert.equal(topupMessages[0].packSize, 'small');
  assert.equal(openedTabs[0], 'https://checkout.example/free-topup/small/KRW');
});

test('v2.6 Slice 4 Side Panel: displays weekly credits pill and renders inline top-up card on Pro weekly_limit (and opens paywall on Free limit)', async () => {
  const { doc, body, register } = createInteractiveDom();

  const spIds = [
    'spShell', 'spRail', 'spRailToggle', 'spRailCountBadge', 'spRailList', 'spMultiTabBtn', 'spMultiTabBadge',
    'spTeammateCreator', 'spTmCloseBtn', 'spTmTitle', 'spTmPreviewOrb', 'spTmPreviewName', 'spTmPreviewRole',
    'spTmTemplatesWrap', 'spTmTemplates', 'spTmName', 'spTmRole', 'spTmInstructions', 'spTmShapeRow',
    'spTmColorRow', 'spTmEyesRow', 'spTmAccRow', 'spTmError', 'spTmDeleteBtn', 'spTmSubmitBtn',
    'spAvatarBtn', 'spBrandTitle', 'spRoleChip', 'spStatusChip', 'spStatusText', 'spPlanBtn',
    'spHistoryBtn', 'spSettingsBtn', 'spNewTaskBtn', 'spTaskStrip', 'spContextDot', 'spContextText',
    'spTrialBannerSlot', 'spLegacyUpgradeSlot', 'spGuideBanner', 'spGuideTitle', 'spGuideBody', 'spGuideChips',
    'spGuideSkipBtn', 'spHistoryDrawer', 'spHistoryClose', 'spHistorySearch', 'spHistoryList',
    'spSignedOut', 'spSignInOrb', 'spSignInBtn', 'spSignInErr', 'spTimeline', 'spVoiceBar', 'spVoiceState',
    'spVoiceText', 'spVoiceMuteBtn', 'spVoiceStopBtn', 'spComposerForm', 'spInput', 'spVoiceBtn', 'spSendBtn',
    'spBgModeBtn', 'spBgModeLabel', 'spBgQuotaHint', 'spWakeWordBtn', 'spWakeWordLabel',
  ];
  for (const id of spIds) {
    register(id, id.endsWith('Btn') ? 'button' : (id === 'spComposerForm' ? 'form' : 'div'), body);
  }

  const runtimeListeners = [];
  const openedTabs = [];
  const paywallCalls = [];

  const proStatus = {
    state: 'signed_in',
    plan: 'pro',
    isPaid: true,
    trial: false,
    currency: 'KRW',
    extraCredits: 500,
    usage: {
      unit: 'credits',
      used: 820,
      limit: 2225,
      resetsAt: '2026-12-13T00:00:00Z',
      weekly: { used: 820, limit: 2225, resetsAt: '2026-12-13T00:00:00Z' },
      monthly: { used: 2104, limit: 8900, resetsAt: '2027-01-06T00:00:00Z' },
      extraCredits: 500,
    },
    topupPacks: [
      { packId: 'pro_s', size: 'small', tierGroup: 'paid', credits: 4500, priceKrw: 5000, priceUsdCents: 399 },
      { packId: 'pro_l', size: 'large', tierGroup: 'paid', credits: 9500, priceKrw: 10000, priceUsdCents: 799 },
    ],
  };

  const chromeMock = {
    i18n: { getUILanguage: () => 'ko' },
    storage: {
      sync: createStorageArea({ locale: 'ko' }),
      local: createStorageArea({ yogiPlanIsPaid: true }),
      onChanged: { addListener() {} },
    },
    tabs: {
      query: async () => [{ id: 1, windowId: 1, url: 'https://example.com', title: 'Example' }],
      create: ({ url }) => openedTabs.push(url),
      onActivated: { addListener() {} },
      onUpdated: { addListener() {} },
    },
    runtime: {
      connect: () => ({ postMessage() {}, onDisconnect: { addListener() {} }, disconnect() {} }),
      onMessage: { addListener: (fn) => runtimeListeners.push(fn) },
      sendMessage: async (msg) => {
        if (msg.type === 'YOGI_GET_STATUS') return { ok: true, data: proStatus };
        if (msg.type === 'YOGI_TEAMMATES_LIST') return { ok: true, data: { teammates: [], plan: 'pro', cap: 2 } };
        if (msg.type === 'YOGI_GET_ALL_TASKS') return { ok: true, data: {} };
        if (msg.type === 'YOGI_GET_VOICE_STATE') return { ok: true, data: { state: 'idle' } };
        if (msg.type === 'YOGI_GET_WAKEWORD_STATE') return { ok: true, data: { enabled: false, state: 'off' } };
        if (msg.type === 'YOGI_START_TOPUP_CHECKOUT') {
          return { ok: true, data: { url: `https://checkout.example/sp-topup/${msg.packSize}/${msg.currency}` } };
        }
        return { ok: true };
      },
    },
  };

  const sandbox = {
    document: doc,
    window: { addEventListener() {} },
    chrome: chromeMock,
    console,
    setTimeout,
    clearTimeout,
    Promise,
    URL,
    YogiPaywall: {
      renderTrialExpiryBanner() {},
      renderLegacyProUpgradeBanner() {},
      openPaywallModal(opts) {
        paywallCalls.push(opts);
      },
    },
  };
  sandbox.globalThis = sandbox;
  sandbox.window.globalThis = sandbox;

  for (const rel of [
    'extension/i18n/ko.js',
    'extension/i18n/en.js',
    'extension/i18n/index.js',
    'extension/sidepanel.js',
  ]) {
    vm.runInNewContext(fs.readFileSync(path.join(rootDir, rel), 'utf8'), sandbox);
  }
  await new Promise((r) => setTimeout(r, 40));

  // 1. Plan pill displays weekly credits + extra credits with ZERO raw won AI budget
  const pillText = doc.getElementById('spPlanBtn').textContent;
  assert.match(pillText, /Pro · 820\/2,225 크레딧/);
  assert.match(pillText, /\+500/);
  assert.doesNotMatch(pillText, /₩|원/);

  // 2. Receiving YOGI_QUOTA_LIMIT (weekly_limit for Pro) renders inline top-up action card
  for (const fn of runtimeListeners) {
    fn({
      type: 'YOGI_QUOTA_LIMIT',
      code: 'weekly_limit',
      reason: 'weekly_limit',
      plan: 'pro',
      resetsAt: '2026-12-13T00:00:00Z',
      topupPacks: proStatus.topupPacks,
    });
  }
  const topupCard = doc.getElementById('spTimeline').querySelector('.sp-topup-card');
  assert.ok(topupCard, 'Inline top-up card must render in timeline on Pro weekly_limit');
  assert.match(topupCard.querySelector('.sp-topup-title').textContent, /이번 주 크레딧을 모두 사용했어요/);
  const smallBtn = topupCard.querySelector('[data-sp-topup="small"]');
  const largeBtn = topupCard.querySelector('[data-sp-topup="large"]');
  const maxBtn = topupCard.querySelector('[data-sp-upgrade-max="true"]');
  assert.match(smallBtn.textContent, /5,000원 · 4,500 크레딧/);
  assert.match(largeBtn.textContent, /10,000원 · 9,500 크레딧/);
  assert.ok(maxBtn, 'Pro user should also see Pro -> Max upgrade shortcut');

  smallBtn.click();
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(openedTabs[0], 'https://checkout.example/sp-topup/small/KRW');

  // 3. Receiving YOGI_QUOTA_LIMIT (monthly_limit for Free) opens Upgrade Paywall with triggerFeature: 'free_limit'
  for (const fn of runtimeListeners) {
    fn({
      type: 'YOGI_QUOTA_LIMIT',
      code: 'monthly_limit',
      reason: 'monthly_limit',
      plan: 'free',
    });
  }
  assert.equal(paywallCalls.length, 1);
  assert.equal(paywallCalls[0].triggerFeature, 'free_limit');
});

test('v2.6 Slice 4 Background API & Auth: createTopupCheckout, YOGI_START_TOPUP_CHECKOUT route, and 429 YOGI_QUOTA_LIMIT broadcast', () => {
  const apiSrc = fs.readFileSync(path.join(rootDir, 'extension/background/api.js'), 'utf8');
  const bgSrc = fs.readFileSync(path.join(rootDir, 'extension/background/index.js'), 'utf8');
  const authSrc = fs.readFileSync(path.join(rootDir, 'extension/background/auth.js'), 'utf8');

  assert.match(apiSrc, /export function createTopupCheckout/);
  assert.match(apiSrc, /action:\s*'topup_checkout'/);
  assert.match(bgSrc, /case 'YOGI_START_TOPUP_CHECKOUT':/);
  assert.match(bgSrc, /createTopupCheckout/);
  assert.match(authSrc, /type:\s*'YOGI_QUOTA_LIMIT'/);
  assert.match(authSrc, /err\.resetsAt = result\.data\.resetsAt/);
  assert.match(authSrc, /err\.topupPacks = result\.data\.topupPacks/);
});
