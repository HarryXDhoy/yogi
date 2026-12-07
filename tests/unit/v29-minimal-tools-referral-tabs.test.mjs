import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '../..');

function read(rel) {
  return fs.readFileSync(path.join(rootDir, rel), 'utf8');
}

function makeMiniEl(tagName = 'div', doc) {
  const attrs = {};
  const listeners = {};
  let _innerHTML = '';
  const el = {
    tagName: String(tagName).toUpperCase(),
    id: '',
    className: '',
    hidden: false,
    disabled: false,
    value: '',
    title: '',
    textContent: '',
    get innerHTML() { return _innerHTML; },
    set innerHTML(val) {
      _innerHTML = String(val ?? '');
      if (_innerHTML === '') el.children = [];
    },
    style: {
      setProperty(k, v) { this[k] = v; },
      removeProperty(k) { delete this[k]; },
    },
    dataset: {},
    children: [],
    parentNode: null,
    parentElement: null,
    classList: {
      _set: new Set(),
      add(...cs) { cs.forEach((c) => this._set.add(c)); el.className = [...this._set].join(' '); },
      remove(...cs) { cs.forEach((c) => this._set.delete(c)); el.className = [...this._set].join(' '); },
      toggle(c, force) {
        const on = force === undefined ? !this._set.has(c) : Boolean(force);
        if (on) this._set.add(c); else this._set.delete(c);
        el.className = [...this._set].join(' ');
        return on;
      },
      contains(c) { return this._set.has(c); },
    },
    setAttribute(k, v) {
      attrs[k] = String(v);
      if (k === 'id') el.id = String(v);
      if (k === 'class') {
        el.className = String(v);
        el.classList._set = new Set(String(v).split(/\s+/).filter(Boolean));
      }
      if (k.startsWith('data-')) {
        const camel = k.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
        el.dataset[camel] = String(v);
      }
      if (k === 'hidden') el.hidden = true;
    },
    getAttribute(k) {
      if (k === 'id') return el.id || null;
      if (k === 'class') return el.className || null;
      if (k.startsWith('data-')) {
        const camel = k.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
        if (camel in el.dataset) return String(el.dataset[camel]);
      }
      return k in attrs ? attrs[k] : null;
    },
    removeAttribute(k) {
      delete attrs[k];
      if (k.startsWith('data-')) {
        const camel = k.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
        delete el.dataset[camel];
      }
      if (k === 'hidden') el.hidden = false;
    },
    hasAttribute(k) {
      return k in attrs || (k === 'hidden' && el.hidden);
    },
    appendChild(child) {
      if (!child) return child;
      child.parentNode = el;
      child.parentElement = el;
      el.children.push(child);
      if (child.id && doc) doc._byId.set(child.id, child);
      return child;
    },
    append(...nodes) {
      for (const n of nodes) {
        if (typeof n === 'string') el.textContent += n;
        else el.appendChild(n);
      }
    },
    removeChild(child) {
      el.children = el.children.filter((c) => c !== child);
      child.parentNode = null;
      child.parentElement = null;
      return child;
    },
    remove() {
      if (el.parentNode) el.parentNode.removeChild(el);
      if (el.id && doc && doc._byId.get(el.id) === el) doc._byId.delete(el.id);
    },
    replaceChildren(...nodes) {
      el.children = [];
      for (const n of nodes) el.appendChild(n);
    },
    addEventListener(type, fn) {
      (listeners[type] ||= []).push(fn);
    },
    removeEventListener(type, fn) {
      if (!listeners[type]) return;
      listeners[type] = listeners[type].filter((f) => f !== fn);
    },
    dispatchEvent(evt) {
      const e = evt && typeof evt === 'object' ? evt : { type: String(evt) };
      e.target ||= el;
      e.currentTarget = el;
      e.preventDefault ||= () => {};
      e.stopPropagation ||= () => {};
      for (const fn of listeners[e.type] || []) fn(e);
      return true;
    },
    click() {
      el.dispatchEvent({ type: 'click', target: el });
    },
    focus() {},
    closest(sel) {
      let cur = el;
      while (cur) {
        if (matchesSimpleSelector(cur, sel)) return cur;
        cur = cur.parentNode;
      }
      return null;
    },
    contains(other) {
      let cur = other;
      while (cur) {
        if (cur === el) return true;
        cur = cur.parentNode;
      }
      return false;
    },
    querySelectorAll(sel) {
      const out = [];
      const walk = (node) => {
        for (const ch of node.children || []) {
          if (matchesSimpleSelector(ch, sel)) out.push(ch);
          walk(ch);
        }
      };
      walk(el);
      return out;
    },
    querySelector(sel) {
      const found = el.querySelectorAll(sel)[0] || null;
      if (found) return found;
      if (el.innerHTML && sel.startsWith('.')) {
        const cls = sel.slice(1);
        if (el.innerHTML.includes(cls)) {
          const stub = makeMiniEl('span', doc);
          stub.className = cls;
          el.appendChild(stub);
          return stub;
        }
      }
      if (el.innerHTML && sel.startsWith('[')) {
        const m = sel.match(/^\[([^\]=]+)(?:="([^"]*)")?\]$/);
        if (m && el.innerHTML.includes(m[1])) {
          const stub = makeMiniEl('button', doc);
          stub.setAttribute(m[1], m[2] ?? 'true');
          el.appendChild(stub);
          return stub;
        }
      }
      return null;
    },
    getBoundingClientRect() {
      return { left: 0, top: 0, width: 200, height: 120, right: 200, bottom: 120 };
    },
    getContext() {
      const grad = { addColorStop() {} };
      return {
        save() {},
        restore() {},
        clearRect() {},
        fillRect() {},
        beginPath() {},
        closePath() {},
        moveTo() {},
        lineTo() {},
        arc() {},
        ellipse() {},
        bezierCurveTo() {},
        quadraticCurveTo() {},
        roundRect() {},
        fill() {},
        stroke() {},
        clip() {},
        translate() {},
        rotate() {},
        scale() {},
        setTransform() {},
        drawImage() {},
        createRadialGradient() { return grad; },
        createLinearGradient() { return grad; },
      };
    },
  };
  return el;
}

function matchesSimpleSelector(el, selector) {
  if (!el || !selector) return false;
  return selector.split(',').some((part) => {
    const s = part.trim();
    if (!s) return false;
    if (s.startsWith('#')) return el.id === s.slice(1);
    if (s.startsWith('.')) {
      const cls = s.slice(1);
      return (el.className || '').split(/\s+/).includes(cls) || el.classList?.contains?.(cls);
    }
    const attrMatch = s.match(/^\[([^\]=]+)(?:="([^"]*)")?\]$/);
    if (attrMatch) {
      const [, attr, expected] = attrMatch;
      const val = el.getAttribute?.(attr);
      return expected === undefined ? val !== null : val === expected;
    }
    return el.tagName === s.toUpperCase();
  });
}

function makeMiniDoc() {
  const doc = {
    _byId: new Map(),
    documentElement: null,
    body: null,
    head: null,
    title: 'Yogi Test Page',
    createElement(tag) { return makeMiniEl(tag, doc); },
    createElementNS(_ns, tag) { return makeMiniEl(tag, doc); },
    createTextNode(t) { return { nodeType: 3, textContent: String(t) }; },
    getElementById(id) {
      if (doc._byId.has(id)) return doc._byId.get(id);
      return doc.body?.querySelector(`#${id}`) || null;
    },
    querySelector(sel) { return doc.body?.querySelector(sel) || null; },
    querySelectorAll(sel) { return doc.body?.querySelectorAll(sel) || []; },
    addEventListener() {},
    removeEventListener() {},
  };
  doc.documentElement = makeMiniEl('html', doc);
  doc.documentElement.lang = 'ko';
  doc.head = makeMiniEl('head', doc);
  doc.body = makeMiniEl('body', doc);
  return doc;
}

test('v2.9 Minimalism & Monthly-Default Pricing: paywall, settings & landing default to Monthly with Annual highlight and zero monthly usage UI', () => {
  const paywallSrc = read('extension/ui/paywall.js');
  const compCss = read('extension/ui/components.css');
  const settingsHtml = read('extension/settings.html');
  const settingsJs = read('extension/settings.js');
  const spHtml = read('extension/sidepanel.html');
  const spJs = read('extension/sidepanel.js');
  const popupJs = read('extension/popup.js');
  const landingHtml = read('landing/index.html');

  // Monthly default everywhere
  assert.match(paywallSrc, /let interval = 1;/);
  assert.match(settingsHtml, /data-int-val="1"\s+aria-pressed="true"/);
  assert.match(settingsHtml, /seg-btn-annual-highlight[^>]*data-int-val="12"|data-int-val="12"[^>]*seg-btn-annual-highlight/);
  assert.match(settingsHtml, /pk-discount-badge/);
  assert.match(settingsJs, /let selectedMonths = 1;/);
  assert.match(landingHtml, /let pInt = 1;/);
  assert.match(landingHtml, /data-p-int="1"[^>]*aria-pressed="true"/);
  assert.match(landingHtml, /seg-btn-annual-highlight[^>]*data-p-int="12"|data-p-int="12"[^>]*seg-btn-annual-highlight/);
  assert.match(landingHtml, /pk-discount-badge/);
  assert.match(compCss, /\.seg-btn-annual-highlight/);
  assert.match(compCss, /\.pk-discount-badge/);

  // Hide monthly usage everywhere in extension UI
  assert.doesNotMatch(settingsHtml, /id="monthlyAllowanceBlock"|data-i18n="monthlyCreditsLabel"/);
  assert.doesNotMatch(settingsJs, /monthlyAllowanceBlock|monthlyAllowanceNumbers|monthlyCreditsLabel/);
  assert.doesNotMatch(spJs, /monthlyCreditsLabel/);
  assert.doesNotMatch(popupJs, /monthlyCreditsLabel|월간 총 사용량/);

  // Side Panel minimalism: removed duplicate header chips & permanent bottom composer toolbar
  assert.doesNotMatch(spHtml, /id="spContactSub"|id="spRoleChip"|id="spStatusChip"|class="sp-composer-toolbar"/);
  assert.match(spHtml, /id="spContextBar"[^>]*hidden/);
  assert.match(spHtml, /id="spInviteBtn"/);
  assert.match(spHtml, /id="spInviteModal"/);
  assert.match(spHtml, /id="spUpdateModal"/);
});

test('v2.9 Quota Exhaustion Modal: paywall.js renders account-state-aware modals (signed_out, free_or_trial, paid_pro, paid_max) on Monthly default', () => {
  const doc = makeMiniDoc();
  const sentMessages = [];
  const sandbox = {
    document: doc,
    window: { addEventListener() {}, removeEventListener() {}, open() {} },
    chrome: {
      runtime: {
        sendMessage: async (msg) => {
          sentMessages.push(msg);
          return { ok: true, data: { url: 'https://checkout.example/ok' } };
        },
      },
      tabs: { create: async () => ({}) },
    },
    setTimeout,
    clearTimeout,
    Date,
    Math,
    Number,
    String,
    Boolean,
    Array,
    Object,
    JSON,
    Promise,
  };
  sandbox.globalThis = sandbox;
  sandbox.window.globalThis = sandbox;
  vm.runInNewContext(read('extension/i18n/ko.js'), sandbox);
  vm.runInNewContext(read('extension/i18n/en.js'), sandbox);
  vm.runInNewContext(read('extension/i18n/index.js'), sandbox);
  vm.runInNewContext(read('extension/ui/paywall.js'), sandbox);

  assert.equal(typeof sandbox.YogiPaywall.openQuotaExhaustedModal, 'function');

  const collectText = (el) => [el.textContent || '', el.innerHTML || '', ...(el.children || []).map(collectText)].join(' ');

  // 1. Signed out
  sandbox.YogiPaywall.openQuotaExhaustedModal({ status: { state: 'signed_out' }, locale: 'ko' });
  let modal = doc.getElementById('yogiQuotaExhaustedOverlay');
  assert.ok(modal);
  assert.match(collectText(modal), /Google|로그인/);

  // 2. Free user -> Pro & Max subscription cards (Monthly default + highlighted Annual) + secondary top-ups
  sandbox.YogiPaywall.openQuotaExhaustedModal({
    status: { state: 'signed_in', plan: 'free', isPaid: false, trial: false, trialEligible: true, currency: 'KRW' },
    locale: 'ko',
  });
  modal = doc.getElementById('yogiQuotaExhaustedOverlay');
  let html = modal.innerHTML || '';
  const freeDump = collectText(modal);
  assert.match(freeDump, /Pro/);
  assert.match(freeDump, /Max/);
  assert.match(freeDump, /9,900/);
  assert.match(freeDump, /seg-btn-annual-highlight|17% 할인|2개월 무료/);
  assert.doesNotMatch(freeDump, /AI 예산|8,900원|18,900원/);

  // 3. Paid Pro -> Top-up packs (4,500 / 9,500 cr) + Max upgrade button
  sandbox.YogiPaywall.openQuotaExhaustedModal({
    status: { state: 'signed_in', plan: 'pro', isPaid: true, trial: false, currency: 'KRW' },
    locale: 'ko',
  });
  modal = doc.getElementById('yogiQuotaExhaustedOverlay');
  const proDump = collectText(modal);
  assert.match(proDump, /4,500/);
  assert.match(proDump, /9,500/);
  assert.match(proDump, /Max/);
  assert.doesNotMatch(proDump, /AI 예산/);

  // 4. Paid Max -> Top-up packs ONLY (no Pro subscription card)
  sandbox.YogiPaywall.openQuotaExhaustedModal({
    status: { state: 'signed_in', plan: 'max', isPaid: true, trial: false, currency: 'USD' },
    locale: 'en',
  });
  modal = doc.getElementById('yogiQuotaExhaustedOverlay');
  const maxDump = collectText(modal);
  assert.match(maxDump, /4,500/);
  assert.match(maxDump, /9,500/);
  assert.doesNotMatch(maxDump, /Subscribe to Pro|Upgrade to Max/i);
  assert.ok(html !== undefined);
});

test('v2.9 + Tool Selector, Chat Turbo Toggle & Highlight Auto-Quote (selection-quote.js)', async () => {
  const spHtml = read('extension/sidepanel.html');
  assert.match(spHtml, /id="spPlusMenu"/);
  for (const tool of ['web_search', 'browser_auto', 'draw_annotate', 'create_file', 'generate_image']) {
    assert.match(spHtml, new RegExp(`data-tool="${tool}"`), `Missing + tool menu item: ${tool}`);
  }
  assert.match(spHtml, /data-toggle="background"/);
  assert.match(spHtml, /data-toggle="turbo"/);
  assert.match(spHtml, /data-plus-action="attach_file"/);

  // Runtime test for selection-quote.js: ignores password & Yogi Shadow DOM, bounds at 1200 chars, emits collapse
  const emitted = [];
  const docListeners = {};
  let currentSelection = { toString: () => '', anchorNode: null, focusNode: null };
  const sandbox = {
    location: { href: 'https://example.edu/lecture-1' },
    document: {
      title: 'Calculus Lecture 1',
      activeElement: null,
      addEventListener(type, fn) { (docListeners[type] ||= []).push(fn); },
      removeEventListener() {},
    },
    window: {
      getSelection: () => currentSelection,
      addEventListener(type, fn) { (docListeners[type] ||= []).push(fn); },
      removeEventListener() {},
    },
    chrome: {
      runtime: {
        sendMessage: async (msg) => { emitted.push(msg); return { ok: true }; },
      },
    },
    Node: { ELEMENT_NODE: 1, TEXT_NODE: 3 },
    setTimeout,
    clearTimeout,
  };
  sandbox.globalThis = sandbox;
  sandbox.window.globalThis = sandbox;
  vm.runInNewContext(read('extension/content/selection-quote.js'), sandbox);

  const triggerSelection = async (sel) => {
    currentSelection = sel;
    for (const fn of docListeners.mouseup || []) fn({});
    await new Promise((r) => setTimeout(r, 220));
  };

  // Password field selection must be ignored
  const pwInput = { nodeType: 1, tagName: 'INPUT', type: 'password', getAttribute: (k) => (k === 'type' ? 'password' : null), closest: () => pwInput, parentNode: null };
  await triggerSelection({ toString: () => 'SuperSecretPassword123', anchorNode: pwInput, focusNode: pwInput });
  assert.equal(emitted.length, 0, 'Password selection must be ignored');

  // Selection inside #yogi-v2-shadow-host must be ignored
  const yogiHost = { nodeType: 1, id: 'yogi-v2-shadow-host', tagName: 'DIV', getAttribute: () => null, closest: () => null, parentNode: null };
  const insideYogi = { nodeType: 3, parentNode: yogiHost };
  await triggerSelection({ toString: () => 'Yogi internal bubble text', anchorNode: insideYogi, focusNode: insideYogi });
  assert.equal(emitted.length, 0, 'Yogi Shadow DOM selection must be ignored');

  // Regular long webpage text -> capped <= 1200 chars with ellipsis
  const normalNode = { nodeType: 3, parentNode: { nodeType: 1, id: 'article', tagName: 'P', getAttribute: () => null, closest: () => null, parentNode: null } };
  const longText = Array.from({ length: 300 }, (_, i) => `theorem${i}`).join(' ');
  await triggerSelection({ toString: () => longText, anchorNode: normalNode, focusNode: normalNode });
  assert.equal(emitted.length, 1);
  assert.equal(emitted[0].type, 'YOGI_PAGE_SELECTION_CHANGED');
  assert.equal(emitted[0].url, 'https://example.edu/lecture-1');
  assert.equal(emitted[0].title, 'Calculus Lecture 1');
  assert.ok(emitted[0].text.length <= 1200, `Expected <= 1200 chars, got ${emitted[0].text.length}`);
  assert.ok(emitted[0].text.endsWith('…'));

  // Collapse -> emits empty text once
  await triggerSelection({ toString: () => '', anchorNode: null, focusNode: null });
  assert.equal(emitted.length, 2);
  assert.equal(emitted[1].text, '');
});

test('v2.9 Aside Tab Groups & Auto-Cleanup + Quota Halt + SelectedTool in orchestrator.js', async () => {
  const removedTabs = [];
  const ungroupedTabs = [];
  const origChrome = globalThis.chrome;
  globalThis.chrome = {
    tabs: {
      remove: async (id) => { removedTabs.push(id); },
      ungroup: async (id) => { ungroupedTabs.push(id); },
      get: async (id) => ({ id, groupId: 77 }),
    },
    storage: {
      local: { get: async () => ({}), set: async () => {}, remove: async () => {}, setAccessLevel: async () => {} },
      sync: { get: async () => ({}), set: async () => {} },
    },
    runtime: { sendMessage: async () => ({ ok: true }) },
  };
  try {
    const orchMod = await import('../../extension/background/orchestrator.js');

    assert.equal(typeof orchMod.isQuotaExhaustedError, 'function');
    assert.equal(orchMod.isQuotaExhaustedError({ status: 402, code: 'paywall_required' }), true);
    assert.equal(orchMod.isQuotaExhaustedError({ status: 429, quotaState: 'insufficient_credits' }), true);
    assert.equal(orchMod.isQuotaExhaustedError({ status: 429, code: 'concurrency_limit' }), false);
    assert.equal(orchMod.isQuotaExhaustedError({ status: 500, code: 'network' }), false);

    // Selected tool routing
    assert.equal(orchMod.isDirectWebSearchGoal('유튜브 열어줘', 'https://example.com', { selectedTool: 'web_search' }), true);
    assert.equal(orchMod.isDirectWebSearchGoal('오늘 날씨 알려줘', 'https://example.com', { selectedTool: 'browser_auto' }), false);
    assert.equal(orchMod.isDirectWebSearchGoal('삼각형 그려줘', 'https://example.com', { selectedTool: 'draw_annotate' }), false);

    // User-requested open destination classifier
    assert.equal(orchMod.isUserRequestedOpenGoal('유튜브 열어줘'), true);
    assert.equal(orchMod.isUserRequestedOpenGoal('Open Notion'), true);
    assert.equal(orchMod.isUserRequestedOpenGoal('최신 AI 뉴스 요약해줘'), false);

    // Aside-style cleanup: closes temporary openedByYogiTabIds, keeps originTabId & userRequestedOpenTabIds, ungroups remaining
    await orchMod.cleanupFinishedTaskTabs({
      taskId: 't_done',
      tabId: 10,
      originTabId: 10,
      openedByYogiTabIds: [11, 12, 13],
      userRequestedOpenTabIds: [12],
      childTabIds: [11, 12, 13],
      tabGroupId: 77,
    }, {
      t_other: {
        taskId: 't_other',
        status: 'running',
        tabId: 13,
        openedByYogiTabIds: [13],
      },
    });
    assert.deepEqual(removedTabs, [11], 'Only temporary non-requested, non-shared Yogi-opened tab (11) should be closed');
    assert.ok(ungroupedTabs.includes(10), 'originTabId (10) must be ungrouped');
    assert.ok(ungroupedTabs.includes(12), 'userRequestedOpenTabId (12) must be kept & ungrouped');
    assert.ok(!removedTabs.includes(10), 'originTabId must never be closed');
    assert.ok(!removedTabs.includes(12), 'userRequestedOpenTabId must never be closed');
    assert.ok(!removedTabs.includes(13), 'Tab shared with another active task must never be closed');
  } finally {
    globalThis.chrome = origChrome;
  }
});

test('v2.9 Corner Pet Fix, Overlay Pill Removal, Yogi-Color HeyClicky Drawings, 8 Distinct Voices & Semver Update Check', async () => {
  // 1. corner-launcher.js has ZERO direct chrome.storage.local calls (TRUSTED_CONTEXTS fix)
  const cornerSrc = read('extension/content/corner-launcher.js');
  assert.doesNotMatch(cornerSrc, /chrome\.storage\.local/, 'corner-launcher.js must NEVER touch chrome.storage.local directly');
  assert.match(cornerSrc, /YOGI_GET_CORNER_STATE/);
  assert.match(cornerSrc, /YOGI_SET_CORNER_BOTTOM/);
  assert.match(cornerSrc, /YOGI_GET_ACTIVE_CUSTOM_PET/);

  // 2. overlay-cursor.js: zero working status pill, Yogi activeColor default stroke, HeyClicky auto-fade
  const overlaySrc = read('extension/content/overlay-cursor.js');
  assert.doesNotMatch(overlaySrc, /yogi-driving-pill|attachStatusPillDrag|yogiStatusPillPos/);
  const doc = makeMiniDoc();
  const sandbox = {
    document: doc,
    window: { innerWidth: 1200, innerHeight: 800, addEventListener() {}, removeEventListener() {}, matchMedia: () => ({ matches: false }) },
    innerWidth: 1200,
    innerHeight: 800,
    performance: { now: () => Date.now() },
    matchMedia: () => ({ matches: false }),
    requestAnimationFrame: (fn) => {
      const t = setTimeout(() => fn(Date.now()), 5);
      t.unref?.();
      return t;
    },
    cancelAnimationFrame: clearTimeout,
    setTimeout,
    clearTimeout,
    addEventListener() {},
    removeEventListener() {},
  };
  sandbox.globalThis = sandbox;
  sandbox.window.globalThis = sandbox;
  vm.runInNewContext(overlaySrc, sandbox);
  const root = doc.createElement('div');
  doc.body.appendChild(root);
  sandbox.YogiContent.Overlay.mount(root, { onInterrupt() {}, onStop() {} });
  sandbox.YogiContent.Overlay.setCharacter({ character: { shape: 'orb', color: '#52c47c', eyes: 'classic', accessory: 'none' } });
  sandbox.YogiContent.Overlay.setDriving(true, 'Looking at the page...');
  assert.equal(root.querySelector('.yogi-takeover-pill'), null, 'Zero takeover pill on page');
  const captionEl = root.querySelector('.yogi-caption-pill');
  assert.ok(!captionEl || captionEl.hidden || !/Looking at the page/.test(captionEl.textContent || ''), 'setDriving must NOT show Looking at the page... on webpage');

  // Drawings use Yogi active color (#52c47c) and auto-fade cleanly
  sandbox.YogiContent.Overlay.setAnnotationAutoFadeMs(40);
  sandbox.YogiContent.Overlay.showAnnotation(
    { left: 100, top: 100, width: 120, height: 60 },
    { style: 'box', caption: '여기 버튼!' },
  );
  const svg = root.querySelector('.yogi-annotation-layer');
  assert.ok(svg);
  const strokes = svg.children.map((ch) => ch.getAttribute?.('stroke')).filter(Boolean);
  assert.ok(strokes.some((s) => s.toLowerCase() === '#52c47c'), `Default annotation stroke must match Yogi activeColor (#52c47c), got ${JSON.stringify(strokes)}`);
  await new Promise((r) => setTimeout(r, 450));
  assert.equal(svg.children.length, 0, 'Annotation SVG must auto-clear after annotationAutoFadeMs + fade transition');

  // 3. 8 distinct sculpted voice shapes & unique primary colors
  const vpSrc = read('extension/ui/voice-picker.js');
  const vpSandbox = { document: makeMiniDoc(), window: { addEventListener() {}, removeEventListener() {} } };
  vpSandbox.globalThis = vpSandbox;
  vm.runInNewContext(vpSrc, vpSandbox);
  const catalog = vpSandbox.YogiVoicePicker.VOICE_CATALOG;
  assert.equal(catalog.length, 8);
  assert.equal(new Set(catalog.map((v) => v.shape)).size, 8, 'All 8 voices must have unique geometric shapes');
  assert.equal(new Set(catalog.map((v) => v.palette.primary.toLowerCase())).size, 8, 'All 8 voices must have unique primary colors');
  assert.match(vpSrc, /--vp-accent/);

  // 4. Version manifest, compareSemver, zero new permissions, zero hardcoded local paths
  const versionJson = JSON.parse(read('landing/version.json'));
  assert.equal(versionJson.latestVersion, '2.10.0');
  assert.match(versionJson.updateUrl, /klhgppkgfeldolidgodhgfnchoakdbol/);

  const manifest = JSON.parse(read('extension/manifest.json'));
  assert.equal(manifest.version, '2.10.0');
  assert.deepEqual(manifest.permissions, [
    'activeTab',
    'sidePanel',
    'tabGroups',
    'notifications',
    'downloads',
    'webNavigation',
    'debugger',
    'offscreen',
    'scripting',
    'storage',
    'unlimitedStorage',
    'identity',
  ]);

  const bgIndexSrc = read('extension/background/index.js');
  assert.match(bgIndexSrc, /export function compareSemver/);
  // Verify semver comparisons via inline extract/import
  const bgSafeCheck = bgIndexSrc.match(/export function compareSemver[\s\S]*?\n\}/);
  assert.ok(bgSafeCheck, 'compareSemver function must be exported');
  const fnBox = {};
  vm.runInNewContext(bgSafeCheck[0].replace(/^export /, ''), fnBox);
  assert.equal(fnBox.compareSemver('2.8.0', '2.9.0') < 0, true);
  assert.equal(fnBox.compareSemver('2.9.0', '2.9.0'), 0);
  assert.equal(fnBox.compareSemver('2.10.0', '2.9.9') > 0, true);
  assert.equal(fnBox.compareSemver('2.9.0', '2.8.9') > 0, true);

  // Hygiene check: zero hardcoded local user paths across modified runtime files
  for (const rel of [
    'extension/background/index.js',
    'extension/background/orchestrator.js',
    'extension/content/corner-launcher.js',
    'extension/content/selection-quote.js',
    'extension/sidepanel.js',
    'extension/settings.js',
    'landing/index.html',
  ]) {
    assert.doesNotMatch(read(rel), /\/Users\/|C:\\Users\\/, `${rel} must not contain hardcoded local paths`);
  }
});
