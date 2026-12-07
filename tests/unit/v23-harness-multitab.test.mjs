import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '../..');

function createMiniDomEnv(htmlUrl = 'https://shop.example.com/product/42') {
  const listeners = new Map();
  const makeRect = (left, top, width, height) => ({
    left,
    top,
    width,
    height,
    right: left + width,
    bottom: top + height,
    x: left,
    y: top,
  });

  class MiniElement {
    constructor(tagName, attrs = {}, text = '') {
      this.nodeType = 1;
      this.isConnected = true;
      this.hidden = false;
      this.tagName = tagName.toUpperCase();
      this.attrs = { ...attrs };
      this.id = attrs.id || '';
      this.className = attrs.class || '';
      this.children = [];
      this.childNodes = [];
      this.parentElement = null;
      this.parentNode = null;
      this._rect = makeRect(20, 20, 120, 34);
      this._style = {
        display: 'block',
        visibility: 'visible',
        opacity: '1',
        cursor: 'auto',
        pointerEvents: 'auto',
        position: 'static',
      };
      this.dataset = {};
      this.value = attrs.value || '';
      this.placeholder = attrs.placeholder || '';
      this.type = attrs.type || '';
      this.name = attrs.name || '';
      this.href = attrs.href || '';
      this.disabled = Boolean(attrs.disabled);
      this.checked = Boolean(attrs.checked);
      this.isContentEditable = attrs.contenteditable === '' || attrs.contenteditable === 'true' || attrs.contenteditable === 'plaintext-only';
      this.shadowRoot = null;
      this._scrolledIntoView = false;
      if (text) this.appendChild({ nodeType: 3, textContent: text, nodeValue: text });
    }
    getAttribute(k) {
      return Object.prototype.hasOwnProperty.call(this.attrs, k) ? String(this.attrs[k]) : null;
    }
    setAttribute(k, v) {
      this.attrs[k] = String(v);
      if (k === 'id') this.id = String(v);
      if (k === 'class') this.className = String(v);
      if (k.startsWith('data-')) {
        const camel = k.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
        this.dataset[camel] = String(v);
      }
    }
    hasAttribute(k) {
      return Object.prototype.hasOwnProperty.call(this.attrs, k);
    }
    removeAttribute(k) {
      delete this.attrs[k];
    }
    appendChild(child) {
      this.childNodes.push(child);
      if (child.nodeType === 1) {
        child.parentElement = this;
        child.parentNode = this;
        this.children.push(child);
      } else {
        child.parentNode = this;
      }
      return child;
    }
    append(...nodes) {
      for (const n of nodes) this.appendChild(n);
    }
    remove() {
      if (!this.parentNode) return;
      this.parentNode.childNodes = this.parentNode.childNodes.filter((n) => n !== this);
      if (this.parentNode.children) {
        this.parentNode.children = this.parentNode.children.filter((n) => n !== this);
      }
      this.parentNode = null;
      this.parentElement = null;
    }
    get textContent() {
      return this.childNodes.map((n) => (n.nodeType === 3 ? n.textContent : n.textContent)).join('');
    }
    set textContent(v) {
      this.childNodes = [{ nodeType: 3, textContent: String(v), nodeValue: String(v) }];
      this.children = [];
    }
    get innerText() {
      return this.textContent;
    }
    getBoundingClientRect() {
      return this._rect;
    }
    contains(other) {
      let cur = other;
      while (cur) {
        if (cur === this) return true;
        cur = cur.parentElement || cur.parentNode;
      }
      return false;
    }
    matches(sel) {
      if (sel.includes('link[rel*="icon"]')) {
        return this.tagName === 'LINK' && /icon/i.test(this.getAttribute('rel') || '');
      }
      if (sel.includes('data-yogi-favicon')) {
        return this.tagName === 'LINK' && this.getAttribute('data-yogi-favicon') === 'true';
      }
      const tags = sel.split(',').map((s) => s.trim().toLowerCase());
      return tags.some((t) => {
        if (t === this.tagName.toLowerCase()) return true;
        if (t === '[role="dialog"]' && this.getAttribute('role') === 'dialog') return true;
        if (t === '[aria-modal="true"]' && this.getAttribute('aria-modal') === 'true') return true;
        if (t === 'dialog[open]' && this.tagName === 'DIALOG' && this.hasAttribute('open')) return true;
        if (t === 'h1' && this.tagName === 'H1') return true;
        if (t === 'canvas' && this.tagName === 'CANVAS') return true;
        if (t === 'video' && this.tagName === 'VIDEO') return true;
        if (t === 'table' && this.tagName === 'TABLE') return true;
        return false;
      });
    }
    closest(sel) {
      let cur = this;
      while (cur) {
        if (cur.matches?.(sel)) return cur;
        cur = cur.parentElement;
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
    scrollIntoView(opts) {
      this._scrolledIntoView = opts || true;
    }
    getRootNode() {
      return doc;
    }
    addEventListener() {}
  }

  const head = new MiniElement('head');
  const body = new MiniElement('body');
  const docEl = new MiniElement('html');
  docEl.appendChild(head);
  docEl.appendChild(body);

  let hitOverride = null;
  const doc = {
    nodeType: 9,
    title: '고래 인형 특가 쇼핑몰',
    documentElement: docEl,
    head,
    body,
    activeElement: null,
    createElement: (tag) => {
      const el = new MiniElement(tag);
      if (tag.toLowerCase() === 'canvas') {
        el.width = 32;
        el.height = 32;
        el.getContext = () => ({
          clearRect() {},
          save() {},
          restore() {},
          beginPath() {},
          moveTo() {},
          lineTo() {},
          bezierCurveTo() {},
          quadraticCurveTo() {},
          arc() {},
          roundRect() {},
          closePath() {},
          fill() {},
          stroke() {},
          drawImage() {},
          createLinearGradient: () => ({ addColorStop() {} }),
          createRadialGradient: () => ({ addColorStop() {} }),
        });
        el.toDataURL = () => 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB';
      }
      return el;
    },
    querySelectorAll: (sel) => docEl.querySelectorAll(sel),
    querySelector: (sel) => docEl.querySelector(sel),
    getElementById: (id) => {
      const all = [];
      const walk = (n) => {
        for (const ch of n.children || []) {
          if (ch.id === id) all.push(ch);
          walk(ch);
        }
      };
      walk(docEl);
      return all[0] || null;
    },
    elementFromPoint: (x, y) => (typeof hitOverride === 'function' ? hitOverride(x, y) : null),
    createTreeWalker: (root) => {
      const textNodes = [];
      const walk = (n) => {
        for (const ch of n.childNodes || []) {
          if (ch.nodeType === 3) textNodes.push(ch);
          else if (ch.nodeType === 1) walk(ch);
        }
      };
      walk(root);
      let idx = -1;
      return {
        nextNode() {
          idx += 1;
          return idx < textNodes.length ? textNodes[idx] : null;
        },
      };
    },
    setHitOverride: (fn) => { hitOverride = fn; },
    addEventListener: (ev, fn) => listeners.set(ev, fn),
  };

  const sandbox = {
    window: null,
    document: doc,
    location: new URL(htmlUrl),
    innerWidth: 1280,
    innerHeight: 800,
    scrollX: 0,
    scrollY: 0,
    pageYOffset: 0,
    getComputedStyle: (el) => el._style,
    Node: { ELEMENT_NODE: 1, TEXT_NODE: 3 },
    NodeFilter: { SHOW_TEXT: 4, FILTER_ACCEPT: 1, FILTER_REJECT: 2 },
    Element: MiniElement,
    HTMLElement: MiniElement,
    HTMLInputElement: MiniElement,
    HTMLTextAreaElement: MiniElement,
    HTMLSelectElement: MiniElement,
    HTMLButtonElement: MiniElement,
    HTMLAnchorElement: MiniElement,
    HTMLIFrameElement: class {},
    CSS: { escape: (s) => s },
    performance: { now: () => Date.now() },
    requestAnimationFrame: (cb) => { cb(); return 1; },
    setTimeout,
    clearTimeout,
    URL,
    console,
    Math,
    Date,
    Object,
    Array,
    Map,
    Set,
    WeakMap,
    RegExp,
    JSON,
    Number,
    String,
    Boolean,
    Promise,
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  return { sandbox, doc, head, body, MiniElement, makeRect };
}

test('v2.3 Observer: ariaTree preserves top-to-bottom DOM reading order, flags [occluded], aligns [ref=eN], and getQuickContext classifies page signals', () => {
  const { sandbox, doc, body, MiniElement, makeRect } = createMiniDomEnv('https://shop.example.com/item/99');

  const nav = new MiniElement('nav');
  const homeLink = new MiniElement('a', { href: '/' }, '쇼핑몰 홈');
  homeLink._rect = makeRect(16, 12, 90, 28);
  const searchInput = new MiniElement('input', { type: 'search', placeholder: '상품 검색' });
  searchInput._rect = makeRect(120, 12, 240, 32);
  nav.append(homeLink, searchInput);

  const main = new MiniElement('main');
  const h1 = new MiniElement('h1', {}, '고래 인형 특가 19,900원');
  h1._rect = makeRect(20, 80, 420, 36);
  const buyBtn = new MiniElement('button', {}, '장바구니 담기');
  buyBtn._rect = makeRect(20, 140, 140, 38);
  const table = new MiniElement('table');
  const tr = new MiniElement('tr');
  tr.append(new MiniElement('td', {}, '배송비'), new MiniElement('td', {}, '무료'));
  table.append(tr);
  main.append(h1, buyBtn, table);

  const dialog = new MiniElement('div', { role: 'dialog', 'aria-modal': 'true', 'aria-label': '쿠키 동의' });
  dialog._rect = makeRect(0, 0, 1280, 800);
  const acceptBtn = new MiniElement('button', {}, '모두 수락');
  acceptBtn._rect = makeRect(540, 360, 120, 40);
  dialog.append(acceptBtn);

  body.append(nav, main, dialog);
  doc.activeElement = searchInput;
  // Paint-order hit test: dialog covers buyBtn and homeLink, while acceptBtn hits itself
  doc.setHitOverride((x, y) => {
    if (x >= 540 && x <= 660 && y >= 360 && y <= 400) return acceptBtn;
    return dialog;
  });

  const observerSrc = fs.readFileSync(path.join(rootDir, 'extension/content/observer.js'), 'utf8');
  vm.runInNewContext(observerSrc, sandbox);

  const obs = sandbox.YogiContent.Observer.observe();
  assert.ok(typeof obs.ariaTree === 'string' && obs.ariaTree.length > 40, 'ariaTree must be populated');
  assert.ok(obs.ariaTree.indexOf('쇼핑몰 홈') < obs.ariaTree.indexOf('고래 인형 특가'), 'ariaTree preserves top-to-bottom DOM reading order');
  assert.ok(obs.ariaTree.indexOf('고래 인형 특가') < obs.ariaTree.indexOf('장바구니 담기'), 'heading precedes button in ariaTree');
  assert.ok(obs.ariaTree.indexOf('장바구니 담기') < obs.ariaTree.indexOf('모두 수락'), 'main precedes dialog in DOM order');
  assert.match(obs.ariaTree, /\[focused\]/, 'activeElement flagged as [focused]');
  assert.match(obs.ariaTree, /\[occluded\]/, 'elements covered by modal flagged as [occluded]');
  assert.ok(obs.focusedRef, 'focusedRef returned for active input');

  const buyEl = obs.elements.find((e) => e.label.includes('장바구니 담기'));
  const acceptEl = obs.elements.find((e) => e.label.includes('모두 수락'));
  assert.ok(buyEl && buyEl.occluded === true, 'covered buy button marked occluded: true');
  assert.ok(acceptEl && !acceptEl.occluded, 'modal accept button is NOT occluded');
  assert.ok(obs.ariaTree.includes(`[ref=${buyEl.ref}]`), 'ariaTree ref matches elements[] 1:1');
  assert.ok(obs.ariaTree.includes(`[ref=${acceptEl.ref}]`), 'modal ref matches elements[] 1:1');

  const ctx = sandbox.YogiContent.Observer.getQuickContext();
  assert.equal(ctx.h1, '고래 인형 특가 19,900원');
  assert.equal(ctx.hasSearchInput, true);
  assert.equal(ctx.hasTable, true);
  assert.equal(ctx.hasPricePattern, true);
  assert.equal(ctx.hasVideo, false);
  assert.equal(ctx.hasCanvas, false);
  assert.ok(Array.isArray(ctx.topActions) && ctx.topActions.length > 0);
});

test('v2.3 Orchestrator: TEAMMATE_ROSTER, stepDelta diffing, per-step SoM vision decision, and Free(1)/Pro(2)/Max(6) slot assignment', async () => {
  // Mock minimal chrome globals so orchestrator.js can be imported cleanly
  globalThis.chrome = globalThis.chrome || {
    storage: {
      session: { get: async () => ({}), set: async () => {} },
      sync: { get: async () => ({}), set: async () => {} },
      local: { get: async () => ({}), set: async () => {} },
    },
    runtime: { sendMessage: async () => ({}), onMessage: { addListener() {} } },
    tabs: {
      onUpdated: { addListener() {}, removeListener() {} },
      onRemoved: { addListener() {} },
      get: async () => null,
      query: async () => [],
      sendMessage: async () => null,
    },
    tabGroups: { onRemoved: { addListener() {} }, update: async () => ({}) },
    webNavigation: { onCommitted: { addListener() {} } },
    i18n: { getUILanguage: () => 'ko' },
  };

  const orch = await import('../../extension/background/orchestrator.js');

  assert.equal(orch.TEAMMATE_ROSTER.length, 6);
  assert.equal(orch.TEAMMATE_ROSTER[0].color, '#885cf5');
  assert.equal(orch.TEAMMATE_ROSTER[0].shape, 'cursor');
  assert.equal(orch.TEAMMATE_ROSTER[1].shape, 'clover');
  assert.equal(orch.TEAMMATE_ROSTER[1].tabGroupColor, 'cyan');
  assert.equal(orch.TEAMMATE_ROSTER[5].shape, 'dome');

  const slot0 = orch.assignTeammateSlot({}, { color: '#52c47c', shape: 'orb', eyes: 'happy' });
  assert.equal(slot0.slot, 0);
  assert.equal(slot0.color, '#52c47c');
  assert.equal(slot0.shape, 'orb');

  const slot1 = orch.assignTeammateSlot({
    t1: { status: 'running', teammate: slot0 },
  });
  assert.equal(slot1.slot, 1);
  assert.equal(slot1.shape, 'clover');

  // stepDelta diffing
  const prevSnap = {
    url: 'https://example.com/a',
    title: 'Page A',
    scroll: { y: 0 },
    activeModal: '쿠키 설정',
    focusedRef: 'e2',
    ariaTree: '- dialog "쿠키 설정":\n  - button "모두 수락" [ref=e1]\n- searchbox "검색" [ref=e2] [focused]',
  };
  const nextSnap = {
    url: 'https://example.com/a',
    title: 'Page A',
    scroll: { y: 320 },
    activeModal: null,
    focusedRef: 'e5',
    ariaTree: '- searchbox "검색" [ref=e1]\n- button "장바구니 담기" [ref=e5] [focused]',
  };
  const digest = orch.buildPerceptionDigest(prevSnap);
  const delta = orch.computeStepDelta(digest, nextSnap);
  assert.equal(delta.urlChanged, false);
  assert.equal(delta.scrollDeltaY, 320);
  assert.equal(delta.modalClosed, true);
  assert.equal(delta.focusedChanged, true);
  assert.ok(delta.addedLines.some((l) => l.includes('장바구니 담기')));
  assert.ok(delta.removedLines.some((l) => l.includes('모두 수락')));

  // Per-step SoM vision: always true on interactive Step 2+ even on same URL; skipped only on unchanged wait/web_search
  assert.equal(
    orch.shouldCaptureSomForStep({ restricted: false, prevTool: 'click', stepDelta: { urlChanged: false, scrollDeltaY: 0, modalOpened: false, modalClosed: false, addedLines: [], removedLines: [] } }),
    true
  );
  assert.equal(
    orch.shouldCaptureSomForStep({ restricted: false, prevTool: 'wait', stepDelta: { urlChanged: false, scrollDeltaY: 0, modalOpened: false, modalClosed: false, addedLines: [], removedLines: [] } }),
    false
  );
  assert.equal(
    orch.shouldCaptureSomForStep({ restricted: false, prevTool: 'web_search', stepDelta: { urlChanged: false, scrollDeltaY: 0, modalOpened: false, modalClosed: false, addedLines: ['+ button "결과"'], removedLines: [] } }),
    true
  );
});

test('v2.3 Unified Frameless Grok-Bot Brand Assets: crisp RGBA PNGs with transparent corners and unified SVGs across extension & landing', () => {
  const iconSpecs = [
    ['extension/icons/icon-16.png', 16],
    ['extension/icons/icon-32.png', 32],
    ['extension/icons/icon-48.png', 48],
    ['extension/icons/icon-128.png', 128],
    ['landing/assets/logo.png', 128],
  ];

  for (const [rel, expectedSize] of iconSpecs) {
    const buf = fs.readFileSync(path.join(rootDir, rel));
    // PNG signature + IHDR width/height/colorType (6 = RGBA)
    assert.equal(buf.subarray(0, 8).toString('hex'), '89504e470d0a1a0a', `${rel} must be valid PNG`);
    const width = buf.readUInt32BE(16);
    const height = buf.readUInt32BE(20);
    const colorType = buf.readUInt8(25);
    assert.equal(width, expectedSize, `${rel} width must be ${expectedSize}`);
    assert.equal(height, expectedSize, `${rel} height must be ${expectedSize}`);
    assert.equal(colorType, 6, `${rel} must be RGBA with transparency`);
  }

  const canonicalPathFragment = 'M5.8 5.2C4.9 4.8 4.1 5.6 4.5 6.5L10.3 22.8';
  for (const htmlFile of [
    'extension/popup.html',
    'extension/welcome.html',
    'extension/settings.html',
    'landing/index.html',
    'landing/privacy.html',
  ]) {
    const src = fs.readFileSync(path.join(rootDir, htmlFile), 'utf8');
    assert.ok(src.includes('yogi-brand-mark'), `${htmlFile} must include unified monochrome yogi-brand-mark class`);
    assert.ok(src.includes(canonicalPathFragment), `${htmlFile} must use unified v2.10 monochrome Yogi brand SVG path`);
  }

  const sidepanelCss = fs.readFileSync(path.join(rootDir, 'extension/sidepanel.css'), 'utf8');
  assert.match(sidepanelCss, /\.sp-rail\s*\{[^}]*width:\s*58px/s, 'Side Panel includes 58px Grok-Bot teammate rail');
  assert.match(sidepanelCss, /\.sp-empty-pet\s*\{[^}]*background:\s*transparent/s, '.sp-empty-pet is frameless');
  assert.match(sidepanelCss, /\.sp-signin-orb\s*\{[^}]*background:\s*transparent/s, '.sp-signin-orb is frameless');
});

test('v2.3 Side Panel: dynamic context-aware empty-state suggestions across YouTube, Canvas, Shopping, Docs, Form, and Restricted tabs', async () => {
  const spSrc = fs.readFileSync(path.join(rootDir, 'extension/sidepanel.js'), 'utf8');
  const koSrc = fs.readFileSync(path.join(rootDir, 'extension/i18n/ko.js'), 'utf8');
  const enSrc = fs.readFileSync(path.join(rootDir, 'extension/i18n/en.js'), 'utf8');
  const i18nIdx = fs.readFileSync(path.join(rootDir, 'extension/i18n/index.js'), 'utf8');

  // Minimal DOM + chrome mocks so sidepanel.js initializes cleanly and exposes __yogiBuildContextSuggestions
  const noopEl = () => ({
    hidden: false,
    disabled: false,
    value: '',
    textContent: '',
    innerHTML: '',
    title: '',
    placeholder: '',
    children: [],
    childNodes: [],
    dataset: {},
    style: { setProperty() {}, removeProperty() {} },
    classList: { add() {}, remove() {}, toggle() {} },
    setAttribute() {},
    getAttribute: () => null,
    addEventListener() {},
    append() {},
    appendChild() {},
    insertBefore() {},
    remove() {},
    contains: () => false,
    focus() {},
    querySelector: () => null,
    querySelectorAll: () => [],
  });

  const sandbox = {
    document: {
      documentElement: { lang: 'ko', setAttribute() {} },
      title: '',
      getElementById: () => noopEl(),
      querySelectorAll: () => [],
      createElement: () => noopEl(),
      addEventListener() {},
    },
    window: { close() {}, addEventListener() {} },
    chrome: {
      runtime: {
        connect: () => ({ postMessage() {}, onMessage: { addListener() {} }, onDisconnect: { addListener() {} } }),
        sendMessage: async () => ({ ok: false }),
        onMessage: { addListener() {} },
        openOptionsPage() {},
      },
      windows: { getCurrent: async () => ({ id: 1 }) },
      tabs: {
        query: async () => [],
        onActivated: { addListener() {} },
        onUpdated: { addListener() {} },
        onRemoved: { addListener() {} },
        update: async () => {},
        create: async () => ({ id: 99 }),
      },
      storage: {
        sync: { get: async () => ({}), set: async () => {} },
        local: { get: async () => ({}), set: async () => {} },
        onChanged: { addListener() {} },
      },
      i18n: { getUILanguage: () => 'ko' },
    },
    URL,
    setTimeout,
    clearTimeout,
    console,
    Math,
    Date,
    Object,
    Array,
    Map,
    Set,
    JSON,
    Number,
    String,
    Boolean,
    Promise,
  };
  sandbox.globalThis = sandbox;
  sandbox.window.globalThis = sandbox;

  vm.runInNewContext(koSrc, sandbox);
  vm.runInNewContext(enSrc, sandbox);
  vm.runInNewContext(i18nIdx, sandbox);
  vm.runInNewContext(spSrc, sandbox);

  const build = sandbox.__yogiBuildContextSuggestions;
  assert.equal(typeof build, 'function', 'buildContextSuggestions must be exposed');

  const ytKo = build({ hasVideo: true, url: 'https://www.youtube.com/watch?v=abc' }, { url: 'https://www.youtube.com/watch?v=abc' }, 'ko');
  const canvasEn = build({ hasCanvas: true, url: 'https://www.geogebra.org/calculator' }, { url: 'https://www.geogebra.org/calculator' }, 'en');
  const shopKo = build({ hasPricePattern: true, url: 'https://www.coupang.com/vp/products/1' }, { url: 'https://www.coupang.com/vp/products/1' }, 'ko');
  const tableKo = build({ hasTable: true, h1: '2026 실적 보고서', url: 'https://docs.example.com/q4' }, { url: 'https://docs.example.com/q4' }, 'ko');
  const formEn = build({ hasFormInputs: true, url: 'https://app.example.com/apply' }, { url: 'https://app.example.com/apply' }, 'en');
  const newTabKo = build({ restricted: true, url: 'chrome://newtab/' }, { url: 'chrome://newtab/' }, 'ko');

  for (const list of [ytKo, canvasEn, shopKo, tableKo, formEn, newTabKo]) {
    assert.equal(list.length, 3, 'Each page category returns exactly 3 suggestions');
    for (const item of list) {
      assert.ok(item.label && item.prompt, 'Each suggestion has non-empty label and prompt');
    }
  }
  assert.notEqual(ytKo[0].label, shopKo[0].label, 'YouTube suggestions differ from Shopping suggestions');
  assert.notEqual(canvasEn[0].label, formEn[0].label, 'Canvas suggestions differ from Form suggestions');
  assert.notEqual(tableKo[0].label, newTabKo[0].label, 'Table/Docs suggestions differ from Restricted New Tab suggestions');
  await new Promise((r) => setTimeout(r, 20));
});
