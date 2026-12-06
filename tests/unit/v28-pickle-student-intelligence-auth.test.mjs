import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import zlib from 'node:zlib';
import { execFileSync } from 'node:child_process';
import { webcrypto } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '../..');
const read = (rel) => fs.readFileSync(path.join(rootDir, rel), 'utf8');

function createStorageArea(seed = {}, listeners = [], areaName = 'local') {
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

function createMiniDom(urlStr = 'https://classroom.google.com/c/123') {
  const docListeners = new Map();
  const winListeners = new Map();
  const makeRect = (left = 10, top = 10, width = 120, height = 36) => ({
    left, top, width, height, right: left + width, bottom: top + height, x: left, y: top,
  });

  function matchSimple(el, sel) {
    if (!el || el.nodeType !== 1) return false;
    let rest = String(sel || '').trim();
    if (!rest) return false;
    if (rest === '*') return true;
    const tagM = /^([a-zA-Z0-9_-]+)/.exec(rest);
    if (tagM) {
      if (el.tagName.toLowerCase() !== tagM[1].toLowerCase()) return false;
      rest = rest.slice(tagM[0].length);
    }
    while (rest.length > 0) {
      if (rest.startsWith('#')) {
        const m = /^#([a-zA-Z0-9_-]+)/.exec(rest);
        if (!m || el.id !== m[1]) return false;
        rest = rest.slice(m[0].length);
      } else if (rest.startsWith('.')) {
        const m = /^\.([a-zA-Z0-9_-]+)/.exec(rest);
        if (!m || !String(el.className || '').split(/\s+/).includes(m[1])) return false;
        rest = rest.slice(m[0].length);
      } else if (rest.startsWith('[')) {
        const m = /^\[([a-zA-Z0-9_-]+)(?:=["']?([^"'\]]+)["']?)?\]/.exec(rest);
        if (!m) return false;
        const val = el.getAttribute(m[1]);
        if (m[2] !== undefined ? val !== m[2] : val === null) return false;
        rest = rest.slice(m[0].length);
      } else {
        return false;
      }
    }
    return true;
  }

  function matches(el, sel) {
    return String(sel).split(',').map((s) => s.trim()).filter(Boolean).some((part) => {
      if (!part.includes(' ')) return matchSimple(el, part);
      const tokens = part.split(/\s+/);
      const tail = tokens.pop();
      if (!matchSimple(el, tail)) return false;
      let cur = el.parentElement;
      for (let i = tokens.length - 1; i >= 0; i -= 1) {
        while (cur && !matchSimple(cur, tokens[i])) cur = cur.parentElement;
        if (!cur) return false;
        cur = cur.parentElement;
      }
      return true;
    });
  }

  class MiniElement {
    constructor(tagName, attrs = {}, text = '') {
      this.nodeType = 1;
      this.tagName = String(tagName || 'div').toUpperCase();
      this.attrs = { ...attrs };
      this.id = attrs.id || '';
      this.className = attrs.class || '';
      this.children = [];
      this.childNodes = [];
      this.parentElement = null;
      this.parentNode = null;
      this.dataset = new Proxy({}, {
        set: (target, prop, value) => {
          const strVal = String(value);
          target[prop] = strVal;
          const attrName = 'data-' + String(prop).replace(/[A-Z]/g, (ch) => '-' + ch.toLowerCase());
          this.attrs[attrName] = strVal;
          return true;
        },
        deleteProperty: (target, prop) => {
          delete target[prop];
          const attrName = 'data-' + String(prop).replace(/[A-Z]/g, (ch) => '-' + ch.toLowerCase());
          delete this.attrs[attrName];
          return true;
        },
      });
      this.hidden = Boolean(attrs.hidden);
      this.disabled = Boolean(attrs.disabled);
      this.checked = Boolean(attrs.checked);
      this.value = attrs.value || '';
      this.type = attrs.type || '';
      this.name = attrs.name || '';
      this.placeholder = attrs.placeholder || '';
      this.href = attrs.href || '';
      this.isContentEditable = attrs.contenteditable === '' || attrs.contenteditable === 'true' || attrs.contenteditable === 'plaintext-only';
      this.shadowRoot = null;
      this.clientWidth = 360;
      this.clientHeight = 520;
      this._rect = makeRect();
      this._style = {
        display: 'block',
        visibility: 'visible',
        opacity: '1',
        cursor: 'auto',
        pointerEvents: 'auto',
        position: 'static',
        setProperty(k, v) { this[k] = v; },
        removeProperty(k) { delete this[k]; },
      };
      this.listeners = new Map();
      this.classList = {
        add: (...cls) => {
          const s = new Set(String(this.className).split(/\s+/).filter(Boolean));
          for (const c of cls) s.add(c);
          this.className = [...s].join(' ');
        },
        remove: (...cls) => {
          const s = new Set(String(this.className).split(/\s+/).filter(Boolean));
          for (const c of cls) s.delete(c);
          this.className = [...s].join(' ');
        },
        contains: (c) => String(this.className).split(/\s+/).includes(c),
        toggle: (c, force) => {
          const has = this.classList.contains(c);
          const next = force === undefined ? !has : Boolean(force);
          if (next) this.classList.add(c); else this.classList.remove(c);
          return next;
        },
      };
      if (text) this.appendChild({ nodeType: 3, textContent: text, nodeValue: text });
    }
    get style() { return this._style; }
    set style(v) { Object.assign(this._style, typeof v === 'object' ? v : {}); }
    get isConnected() {
      let cur = this;
      while (cur) {
        if (cur === doc.body || cur === doc.documentElement) return true;
        cur = cur.parentNode || cur.host;
      }
      return false;
    }
    getAttribute(k) {
      if (k === 'id' && this.id) return this.id;
      if (k === 'class' && this.className) return this.className;
      if (k.startsWith('data-')) {
        const camel = k.slice(5).replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
        if (this.dataset[camel] !== undefined) return String(this.dataset[camel]);
      }
      return Object.prototype.hasOwnProperty.call(this.attrs, k) ? String(this.attrs[k]) : null;
    }
    setAttribute(k, v) {
      this.attrs[k] = String(v);
      if (k === 'id') this.id = String(v);
      if (k === 'class') this.className = String(v);
      if (k === 'hidden') this.hidden = true;
      if (k.startsWith('data-')) {
        const camel = k.slice(5).replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
        this.dataset[camel] = String(v);
      }
    }
    hasAttribute(k) { return Object.prototype.hasOwnProperty.call(this.attrs, k) || (k === 'hidden' && this.hidden); }
    removeAttribute(k) {
      delete this.attrs[k];
      if (k === 'hidden') this.hidden = false;
    }
    appendChild(child) {
      if (!child) return child;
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
    append(...nodes) { for (const n of nodes) this.appendChild(n); }
    remove() {
      if (!this.parentNode) return;
      this.parentNode.childNodes = this.parentNode.childNodes.filter((n) => n !== this);
      if (this.parentNode.children) this.parentNode.children = this.parentNode.children.filter((n) => n !== this);
      this.parentNode = null;
      this.parentElement = null;
    }
    get textContent() { return this.childNodes.map((n) => n.textContent || '').join(''); }
    set textContent(v) { this.childNodes = [{ nodeType: 3, textContent: String(v ?? ''), nodeValue: String(v ?? '') }]; this.children = []; }
    get innerText() { return this.textContent; }
    set innerHTML(v) { this._innerHTML = String(v ?? ''); this.children = []; this.childNodes = []; }
    get innerHTML() { return this._innerHTML || ''; }
    attachShadow() {
      const sr = new MiniElement('shadow-root');
      sr.host = this;
      sr.getElementById = (id) => sr.querySelector(`#${id}`);
      this.shadowRoot = sr;
      return sr;
    }
    getBoundingClientRect() { return this._rect; }
    contains(other) {
      let cur = other;
      while (cur) {
        if (cur === this) return true;
        cur = cur.parentElement || cur.parentNode;
      }
      return false;
    }
    matches(sel) { return matches(this, sel); }
    closest(sel) {
      let cur = this;
      while (cur) {
        if (matches(cur, sel)) return cur;
        cur = cur.parentElement;
      }
      return null;
    }
    querySelectorAll(sel) {
      const out = [];
      const walk = (n) => {
        for (const c of n.children || []) {
          if (matches(c, sel)) out.push(c);
          walk(c);
        }
      };
      walk(this);
      return out;
    }
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
    addEventListener(type, fn) {
      if (!this.listeners.has(type)) this.listeners.set(type, []);
      this.listeners.get(type).push(fn);
    }
    removeEventListener(type, fn) {
      const arr = this.listeners.get(type) || [];
      const idx = arr.indexOf(fn);
      if (idx >= 0) arr.splice(idx, 1);
    }
    dispatchEvent(ev = {}) {
      const event = { target: this, currentTarget: this, preventDefault() {}, stopPropagation() {}, ...ev };
      for (const fn of [...(this.listeners.get(event.type) || [])]) fn(event);
      return true;
    }
    click() { this.dispatchEvent({ type: 'click', target: this }); }
    focus() {}
    getRootNode() { return doc; }
    scrollIntoView() {}
  }

  const head = new MiniElement('head');
  const body = new MiniElement('body');
  const docEl = new MiniElement('html');
  docEl.append(head, body);

  const doc = {
    nodeType: 9,
    title: 'Classroom Assignment',
    documentElement: docEl,
    head,
    body,
    activeElement: null,
    createElement(tag) {
      const el = new MiniElement(tag);
      if (String(tag).toLowerCase() === 'canvas') {
        el.width = 160;
        el.height = 160;
        el.getContext = () => ({
          clearRect() {}, save() {}, restore() {}, beginPath() {}, moveTo() {}, lineTo() {},
          bezierCurveTo() {}, quadraticCurveTo() {}, arc() {}, roundRect() {}, closePath() {},
          fill() {}, stroke() {}, drawImage() {}, scale() {}, translate() {}, rotate() {},
          fillRect() {}, strokeRect() {},
          createLinearGradient: () => ({ addColorStop() {} }),
          createRadialGradient: () => ({ addColorStop() {} }),
        });
        el.toDataURL = () => 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB';
      }
      return el;
    },
    createElementNS(_ns, tag) { return this.createElement(tag); },
    getElementById(id) { return docEl.querySelector(`#${id}`); },
    querySelector(sel) { return docEl.querySelector(sel); },
    querySelectorAll(sel) { return docEl.querySelectorAll(sel); },
    elementFromPoint() { return null; },
    createTreeWalker(root) {
      const nodes = [];
      const walk = (n) => {
        for (const c of n.childNodes || []) {
          if (c.nodeType === 3) nodes.push(c);
          else if (c.nodeType === 1) walk(c);
        }
      };
      walk(root);
      let idx = -1;
      return { nextNode: () => (++idx < nodes.length ? nodes[idx] : null) };
    },
    addEventListener(t, fn) {
      if (!docListeners.has(t)) docListeners.set(t, []);
      docListeners.get(t).push(fn);
    },
    removeEventListener(t, fn) {
      const arr = docListeners.get(t) || [];
      const idx = arr.indexOf(fn);
      if (idx >= 0) arr.splice(idx, 1);
    },
    dispatchEvent(ev = {}) {
      const event = { preventDefault() {}, stopPropagation() {}, ...ev };
      for (const fn of [...(docListeners.get(event.type) || [])]) fn(event);
    },
  };

  const sandbox = {
    window: null,
    top: null,
    document: doc,
    location: new URL(urlStr),
    innerWidth: 1280,
    innerHeight: 800,
    scrollX: 0,
    scrollY: 0,
    pageYOffset: 0,
    devicePixelRatio: 1,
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
    HTMLFormElement: MiniElement,
    HTMLIFrameElement: class {},
    CSS: { escape: (s) => s },
    Event: class { constructor(type, opts = {}) { this.type = type; Object.assign(this, opts); } },
    performance: { now: () => Date.now() },
    matchMedia: () => ({ matches: false }),
    requestAnimationFrame: (cb) => {
      const t = setTimeout(() => cb(Date.now()), 5);
      t.unref?.();
      return t;
    },
    cancelAnimationFrame: (id) => clearTimeout(id),
    addEventListener(t, fn) {
      if (!winListeners.has(t)) winListeners.set(t, []);
      winListeners.get(t).push(fn);
    },
    removeEventListener(t, fn) {
      const arr = winListeners.get(t) || [];
      const idx = arr.indexOf(fn);
      if (idx >= 0) arr.splice(idx, 1);
    },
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
  sandbox.top = sandbox;
  sandbox.globalThis = sandbox;
  return { sandbox, doc, head, body, MiniElement, makeRect, winListeners };
}

function buildStoredOrDeflatedZip(entries, { deflate = false } = {}) {
  const crc32 = (bytes) => {
    let crc = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) {
      crc ^= bytes[i];
      for (let j = 0; j < 8; j++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
    return (crc ^ 0xffffffff) >>> 0;
  };
  const chunks = [];
  const central = [];
  let offset = 0;
  for (const e of entries) {
    const nameBytes = Buffer.from(e.name, 'utf8');
    const rawData = Buffer.from(e.data);
    const compData = deflate ? zlib.deflateRawSync(rawData) : rawData;
    const method = deflate ? 8 : 0;
    const c = crc32(rawData);

    const lh = Buffer.alloc(30 + nameBytes.length);
    lh.writeUInt32LE(0x04034b50, 0);
    lh.writeUInt16LE(20, 4);
    lh.writeUInt16LE(method, 8);
    lh.writeUInt32LE(c, 14);
    lh.writeUInt32LE(compData.length, 18);
    lh.writeUInt32LE(rawData.length, 22);
    lh.writeUInt16LE(nameBytes.length, 26);
    nameBytes.copy(lh, 30);
    chunks.push(lh, compData);

    const ch = Buffer.alloc(46 + nameBytes.length);
    ch.writeUInt32LE(0x02014b50, 0);
    ch.writeUInt16LE(20, 4);
    ch.writeUInt16LE(20, 6);
    ch.writeUInt16LE(method, 10);
    ch.writeUInt32LE(c, 16);
    ch.writeUInt32LE(compData.length, 20);
    ch.writeUInt32LE(rawData.length, 24);
    ch.writeUInt16LE(nameBytes.length, 28);
    ch.writeUInt32LE(offset, 42);
    nameBytes.copy(ch, 46);
    central.push(ch);
    offset += lh.length + compData.length;
  }
  const centralStart = offset;
  let centralLen = 0;
  for (const c of central) { chunks.push(c); centralLen += c.length; }
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralLen, 12);
  eocd.writeUInt32LE(centralStart, 16);
  chunks.push(eocd);
  return Buffer.concat(chunks);
}

// ==================== 1. Design System, Side Panel, Settings, Guide, Voice Picker & Chat-Only Confetti ====================

test('v2.8 Design System: Pickle tokens, shared .seg-group/.seg-btn in components.css & reduced-motion guards', () => {
  const tokens = read('extension/ui/tokens.css');
  assert.match(tokens, /--pk-bg-canvas:\s*#fbfbf9/i);
  assert.match(tokens, /--pk-surface:\s*rgba\(255,\s*255,\s*255,\s*0\.78\)/);
  assert.match(tokens, /--pk-surface-solid:\s*#ffffff/i);
  assert.match(tokens, /--pk-surface-subtle:\s*rgba\(242,\s*241,\s*237,\s*0\.85\)/);
  assert.match(tokens, /--pk-ink-primary:\s*#1f1f23/i);
  assert.match(tokens, /--pk-ink-secondary:\s*#666670/i);
  assert.match(tokens, /--pk-radius-card:\s*22px/);
  assert.match(tokens, /--pk-radius-pill:\s*999px/);
  assert.match(tokens, /--pk-bg-canvas:\s*#161619/i);
  assert.match(tokens, /--pk-ink-primary:\s*#f2f2f6/i);

  const components = read('extension/ui/components.css');
  assert.match(components, /\.seg-group\s*\{[^}]*border-radius:\s*999px/s);
  assert.match(components, /\.seg-btn\s*\{[^}]*border-radius:\s*999px/s);
  assert.match(components, /\.seg-btn\[aria-pressed="true"\]/);

  const motion = read('extension/ui/motion.css');
  assert.match(motion, /scale\(0\.97\)/);
  assert.match(motion, /\.pk-live-dot/);
  assert.match(motion, /\.pk-shimmer/);
  assert.match(motion, /@media\s*\(\s*prefers-reduced-motion:\s*reduce\s*\)/);
});

test('v2.8 Side Panel, Settings & Chat-Only Confetti: Pickle iMessage UI, liveActivity, Dynamic Island, Feedback & container-scoped confetti', async () => {
  const spHtml = read('extension/sidepanel.html');
  assert.match(spHtml, /id="spDynamicIsland"/);
  assert.match(spHtml, /id="spIslandViewTabBtn"/);
  assert.match(spHtml, /id="spIslandStopBtn"/);
  assert.match(spHtml, /id="spAttachBtn"/);
  assert.match(spHtml, /id="spFileInput"/);
  assert.match(spHtml, /id="spAttachmentBar"/);
  assert.match(spHtml, /id="spFeedbackBtn"/);
  assert.match(spHtml, /yogi-yogi\.vercel\.app\/feedback/);

  const spCss = read('extension/sidepanel.css');
  assert.match(spCss, /\.sp-msg-user/);
  assert.match(spCss, /\.sp-msg-agent/);
  assert.match(spCss, /\.sp-rail\s*\{[^}]*width:\s*58px/s);

  const spJs = read('extension/sidepanel.js');
  assert.match(spJs, /spDynamicIsland/);
  assert.match(spJs, /spLiveActivityCard|liveActivity/);
  assert.match(spJs, /sp-search-escalate-btn|forceBrowserSearch/);
  assert.match(spJs, /isComposing|229/);
  assert.match(spJs, /YogiConfetti\.burst/);

  // Settings: stray Vault divider removed, persistent Feedback pill in sidebar footer, Excluded Sites CRUD
  const settingsHtml = read('extension/settings.html');
  assert.doesNotMatch(
    settingsHtml,
    /id="vaultSection"[\s\S]{0,400}<div class="card-head">[\s\S]{0,400}<\/div>\s*<div class="gb-divider"><\/div>/,
    'Stray .gb-divider below #vaultSection card-head must be removed',
  );
  assert.match(settingsHtml, /<aside[\s\S]*?https:\/\/yogi-yogi\.vercel\.app\/feedback[\s\S]*?<\/aside>/);
  assert.match(settingsHtml, /id="vaultExcludedList"/);

  const settingsJs = read('extension/settings.js');
  assert.match(settingsJs, /YOGI_VAULT_LIST_EXCLUDED/);
  assert.match(settingsJs, /YOGI_VAULT_REMOVE_EXCLUDED/);

  // Chat-only confetti: content/index.js & orchestrator.js never fire host-tab confetti
  const contentIndex = read('extension/content/index.js');
  assert.doesNotMatch(contentIndex, /YogiConfetti\.burst/);
  const orchSrc = read('extension/background/orchestrator.js');
  assert.doesNotMatch(orchSrc, /'content\/confetti\.js'/);

  // Confetti mounts inside provided container when specified, and defaults to body when omitted
  const { sandbox, doc, body } = createMiniDom();
  const chatBox = doc.createElement('main');
  chatBox.id = 'spTimeline';
  chatBox.clientWidth = 340;
  chatBox.clientHeight = 500;
  body.appendChild(chatBox);
  vm.runInNewContext(read('extension/content/confetti.js'), sandbox);

  chatBox.style.overflow = '';
  const inChat = sandbox.YogiConfetti.burst({ color: '#885cf5', durationMs: 250, container: chatBox });
  assert.equal(inChat.ok, true);
  assert.equal(chatBox.style.overflow, 'hidden', 'Confetti burst temporarily clips container overflow during animation');
  assert.ok(chatBox.querySelector('canvas[data-yogi-confetti="true"]'), 'Confetti canvas must mount inside container');
  assert.equal(
    body.children.filter((c) => c.tagName === 'CANVAS' && c.getAttribute('data-yogi-confetti') === 'true').length,
    0,
    'Confetti canvas must NOT mount directly on body when container is provided',
  );
  await new Promise((r) => setTimeout(r, 500));
  assert.equal(chatBox.querySelector('canvas[data-yogi-confetti="true"]'), null, 'Confetti canvas cleans up after burst');
  assert.equal(chatBox.style.overflow, '', 'Confetti burst must restore container overflow after cleanup');
});

test('v2.8 First-Use Guide & 8-Voice Picker: sans-serif translucent glass bubble & 8 distinct palettes + canvas shapes', async () => {
  const guideSrc = read('extension/content/first-use-guide.js');
  assert.match(guideSrc, /font-family:[^;]*sans-serif\s*!important/i);
  assert.match(guideSrc, /backdrop-filter:\s*blur\(/i);
  assert.doesNotMatch(guideSrc, /rgba\(19,\s*18,\s*17,\s*0\.94\)/);

  // Voice picker: 8 distinct palettes & 8 distinct shapes
  const { doc, sandbox, winListeners } = createMiniDom();
  const syncStore = createStorageArea({ voiceStyle: 'gentle' }, [], 'sync');
  const selectEl = doc.createElement('select');
  selectEl.id = 'voiceSelect';
  doc.body.appendChild(selectEl);

  sandbox.chrome = {
    storage: { sync: syncStore },
    runtime: {
      sendMessage: async (msg) => {
        if (msg?.type === 'YOGI_VOICE_PREVIEW') {
          return { ok: true, voice: msg.voice, openaiVoice: msg.voice, mimeType: 'audio/mpeg', audioBase64: 'AAA=' };
        }
        return { ok: true };
      },
    },
  };
  vm.runInNewContext(read('extension/ui/voice-picker.js'), sandbox);

  const catalog = sandbox.YogiVoicePicker.VOICE_CATALOG;
  assert.equal(catalog.length, 8);
  const shapes = new Set(catalog.map((v) => v.shape));
  const primaries = new Set(catalog.map((v) => v.palette?.primary?.toLowerCase()));
  assert.equal(shapes.size, 8, `Expected 8 distinct voice shapes, got ${[...shapes]}`);
  assert.equal(primaries.size, 8, `Expected 8 distinct voice primary colors, got ${[...primaries]}`);
  assert.deepEqual(
    Array.from(catalog, (v) => [v.key, v.shape]),
    [
      ['gentle', 'sphere'],
      ['calm', 'crystal'],
      ['bright', 'bloom'],
      ['warm', 'torus'],
      ['sage', 'orbit'],
      ['verse', 'wave'],
      ['shimmer', 'star'],
      ['alloy', 'cube'],
    ],
  );

  const picker = sandbox.YogiVoicePicker.openVoicePicker({ currentVoice: 'gentle', locale: 'en' });
  try {
    await new Promise((r) => setTimeout(r, 20));
    const modal = doc.getElementById('yogiVoicePickerModal');
    assert.ok(modal);
    modal.querySelector('[data-vp="next"]').click();
    await new Promise((r) => setTimeout(r, 15));
    assert.equal(picker.getSelectedVoice().shape, 'crystal');
  } finally {
    for (const fn of [...(winListeners.get('keydown') || [])]) fn({ key: 'Escape' });
  }
});

// ==================== 2. Pre-Click Semantic Map & Local Site Memory ====================

test('v2.8 Pre-Click Semantic Map (observer.js): href, newTab, ariaControls, ariaHaspopup, landmark, effectHint & augmentWithAxTree', () => {
  const { sandbox, doc, body, makeRect } = createMiniDom('https://classroom.google.com/c/123');
  const nav = doc.createElement('nav');
  const navLink = doc.createElement('a');
  navLink.setAttribute('href', '/c/123/a/456');
  navLink.setAttribute('target', '_blank');
  navLink.textContent = '과제 상세';
  navLink._rect = makeRect(20, 20, 100, 30);

  const jumpLink = doc.createElement('a');
  jumpLink.setAttribute('href', '#rubric');
  jumpLink.textContent = '채점 기준';
  jumpLink._rect = makeRect(140, 20, 90, 30);

  const jsLink = doc.createElement('a');
  jsLink.setAttribute('href', 'javascript:void(0)');
  jsLink.textContent = '자바스크립트 액션';
  jsLink._rect = makeRect(240, 20, 100, 30);
  nav.append(navLink, jumpLink, jsLink);

  const main = doc.createElement('main');
  const h2 = doc.createElement('h2');
  h2.textContent = '과제 목록';
  h2._rect = makeRect(20, 70, 200, 28);

  const menuBtn = doc.createElement('button');
  menuBtn.setAttribute('aria-haspopup', 'true');
  menuBtn.setAttribute('aria-controls', 'sort-menu');
  menuBtn.setAttribute('aria-expanded', 'false');
  menuBtn.textContent = '정렬 옵션';
  menuBtn._rect = makeRect(20, 110, 110, 32);

  const dialogBtn = doc.createElement('button');
  dialogBtn.setAttribute('aria-haspopup', 'dialog');
  dialogBtn.textContent = '제출 확인';
  dialogBtn._rect = makeRect(150, 110, 110, 32);

  const textInput = doc.createElement('input');
  textInput.type = 'text';
  textInput.placeholder = '답안 입력';
  textInput._rect = makeRect(20, 160, 240, 34);

  const form = doc.createElement('form');
  const submitBtn = doc.createElement('button');
  submitBtn.type = 'submit';
  submitBtn.textContent = '제출하기';
  submitBtn._rect = makeRect(20, 210, 120, 36);
  form.appendChild(submitBtn);

  main.append(h2, menuBtn, dialogBtn, textInput, form);
  body.append(nav, main);

  vm.runInNewContext(read('extension/content/observer.js'), sandbox);
  const obs = sandbox.YogiContent.Observer.observe();

  const findByLabel = (lbl) => obs.elements.find((e) => (e.label || e.placeholder || '').includes(lbl));
  const eNav = findByLabel('과제 상세');
  const eJump = findByLabel('채점 기준');
  const eJsLink = findByLabel('자바스크립트 액션');
  const eMenu = findByLabel('정렬 옵션');
  const eDlg = findByLabel('제출 확인');
  const eText = findByLabel('답안 입력');
  const eSub = findByLabel('제출하기');

  assert.equal(eNav.href, '/c/123/a/456');
  assert.equal(eNav.newTab, true);
  assert.equal(eNav.effectHint, 'navigates');
  assert.equal(eJump.effectHint, 'jumps_section');
  assert.notEqual(eJsLink.effectHint, 'navigates', 'javascript: pseudo-URLs must NOT be marked as effectHint: navigates');
  assert.equal(eMenu.ariaControls, 'sort-menu');
  assert.equal(eMenu.ariaHaspopup, 'menu');
  assert.equal(eMenu.effectHint, 'opens_menu');
  assert.equal(eDlg.ariaHaspopup, 'dialog');
  assert.equal(eDlg.effectHint, 'opens_dialog');
  assert.equal(eText.effectHint, 'edits_text');
  assert.equal(eSub.effectHint, 'submits_form');
  assert.match(eMenu.landmark || '', /과제 목록|main/);

  assert.match(obs.ariaTree, /\[effect=navigates\]/);
  assert.match(obs.ariaTree, /\[controls=sort-menu\]/);
  assert.match(obs.ariaTree, /\[popup=menu\]/);
  assert.equal(typeof sandbox.YogiContent.Observer.augmentWithAxTree, 'function');
  assert.doesNotThrow(() => sandbox.YogiContent.Observer.augmentWithAxTree(null));
});

test('v2.8 Local Site Memory (site-memory.js): normalizeHost, LRU 60-host cap, <=800B records, <=600 char retrieval, zero PII/Vault leak', async () => {
  const localStore = createStorageArea({}, [], 'local');
  globalThis.chrome = { storage: { local: localStore } };

  const sm = await import('../../extension/background/site-memory.js');
  assert.equal(sm.normalizeHost('https://www.classroom.google.com/c/123?token=abc'), 'classroom.google.com');
  assert.equal(sm.normalizeHost('http://localhost:3000/study'), 'localhost');
  assert.equal(sm.normalizeHost('chrome://extensions'), '');

  // Distill task with PII & vault step -> PII scrubbed, vault step skipped
  await sm.distillTaskIntoSiteMemory({
    status: 'done',
    goal: 'Summarize assignment for user@private.edu',
    activeUrl: 'https://www.classroom.google.com/c/123/a/456?authuser=0&secret=xyz#access_token=abc123',
    summary: 'Contact admin@school.edu or call 010-1234-5678 Bearer eyJhbGciOiJIUzI1NiJ9.abc.def password=TopSecret999 비밀번호: mypw',
    stepHistory: [
      { tool: 'click', label: '과제 열기 user@private.edu password=TopSecret999', role: 'link', effectHint: 'navigates', url: 'https://classroom.google.com/c/123/a/456?secret=1#access_token=abc123' },
      { tool: 'fill_vault_credential', label: '비밀번호 입력', url: 'https://classroom.google.com/login' },
    ],
  });

  const mem = await sm.getSiteMemoryForUrl('https://classroom.google.com/c/999');
  assert.ok(mem);
  assert.equal(mem.host, 'classroom.google.com');
  const serializedMem = JSON.stringify(mem);
  assert.ok(serializedMem.length <= 600, `getSiteMemoryForUrl must cap <= 600 chars, got ${serializedMem.length}`);
  assert.doesNotMatch(serializedMem, /user@private\.edu|admin@school\.edu|010-1234-5678|eyJhbGci|secret=xyz|비밀번호 입력|TopSecret999|mypw|access_token=abc123/);

  // LRU cap at 60 hosts & <= 800 bytes per host record
  for (let i = 0; i < 65; i++) {
    await sm.distillTaskIntoSiteMemory({
      status: 'done',
      goal: `Task ${i}`,
      activeUrl: `https://site-${i}.example.edu/course/${i}`,
      summary: `Completed workflow ${i} cleanly`,
      stepHistory: [{ tool: 'click', label: `Button ${i}`, role: 'button', effectHint: 'navigates' }],
    });
  }
  const rawStored = localStore.store.yogiSiteMemory;
  const hostEntries = Array.isArray(rawStored) ? rawStored : Object.values(rawStored || {});
  assert.ok(hostEntries.length <= 60, `Site memory must cap at <= 60 hosts, got ${hostEntries.length}`);
  for (const rec of hostEntries) {
    assert.ok(JSON.stringify(rec).length <= 800, `Host record exceeds 800 bytes: ${JSON.stringify(rec).length}`);
  }

  await sm.clearSiteMemory('site-64.example.edu');
  assert.equal(await sm.getSiteMemoryForUrl('https://site-64.example.edu/'), null);
  await sm.clearSiteMemory();
  assert.equal(await sm.getSiteMemoryForUrl('https://site-63.example.edu/'), null);
});

// ==================== 3. Client-Side Attachment Parser (attachments.js) ====================

test('v2.8 Attachments (attachments.js): zero node:zlib, limits, TXT/DOCX(deflate+stored)/PDF parsing & sanitization', async () => {
  const attSrc = read('extension/background/attachments.js');
  assert.doesNotMatch(attSrc, /from\s+['"]node:/, 'attachments.js MUST be MV3 browser-safe with zero node: imports');

  const att = await import('../../extension/background/attachments.js');
  assert.equal(att.ATTACHMENT_LIMITS.MAX_FILES, 3);
  assert.equal(att.ATTACHMENT_LIMITS.MAX_FILE_BYTES, 8 * 1024 * 1024);
  assert.equal(att.ATTACHMENT_LIMITS.MAX_TOTAL_BYTES, 12 * 1024 * 1024);
  assert.equal(att.ATTACHMENT_LIMITS.MAX_TEXT_CHARS, 18_000);
  assert.equal(att.ATTACHMENT_LIMITS.MAX_IMAGE_EDGE, 1280);
  assert.equal(att.ATTACHMENT_LIMITS.MAX_PDF_BINARY_BYTES, 3 * 1024 * 1024);
  assert.equal(att.ATTACHMENT_LIMITS.MAX_COMBINED_BINARY_B64_CHARS, 4_500_000);

  // 1. TXT slicing at 18,000 chars + limits/errors without jargon
  const makeMockFile = (name, type, bytes) => ({
    name,
    type,
    size: bytes.byteLength,
    async arrayBuffer() { return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength); },
    async text() { return Buffer.from(bytes).toString('utf8'); },
  });

  const longTxt = makeMockFile('long.txt', 'text/plain', Buffer.from('A'.repeat(20_000), 'utf8'));
  const resTxt = await att.parseAttachmentFiles([longTxt], [], { locale: 'ko' });
  assert.equal(resTxt.added.length, 1);
  assert.equal(resTxt.added[0].kind, 'text');
  assert.equal(resTxt.added[0].text.length, 18_000);

  // > 3 files rejected with clean non-jargon error
  const f1 = makeMockFile('1.txt', 'text/plain', Buffer.from('one'));
  const f2 = makeMockFile('2.txt', 'text/plain', Buffer.from('two'));
  const f3 = makeMockFile('3.txt', 'text/plain', Buffer.from('three'));
  const f4 = makeMockFile('4.txt', 'text/plain', Buffer.from('four'));
  const resTooMany = await att.parseAttachmentFiles([f1, f2, f3, f4], [], { locale: 'en' });
  assert.equal(resTooMany.attachments.length, 3);
  assert.ok(resTooMany.errors.length >= 1);
  assert.doesNotMatch(resTooMany.errors.join(' '), /\b(json|openai|api_key)\b/i);

  // Unsupported file extension rejected cleanly
  const badExe = makeMockFile('malware.exe', 'application/octet-stream', Buffer.from([1, 2, 3]));
  const resBad = await att.parseAttachmentFiles([badExe], [], { locale: 'ko' });
  assert.equal(resBad.added.length, 0);
  assert.ok(resBad.errors.length >= 1);

  // 2. DOCX pure-JS ZIP + DecompressionStream('deflate-raw') parsing
  const docXml = '<?xml version="1.0" encoding="UTF-8"?><w:document><w:body><w:p><w:r><w:t>Calculus Homework</w:t></w:r></w:p><w:p><w:r><w:t>Find f prime of x</w:t></w:r></w:p></w:body></w:document>';
  const docxDeflated = buildStoredOrDeflatedZip([{ name: 'word/document.xml', data: docXml }], { deflate: true });
  const docxText = await att.parseDocxArrayBuffer(docxDeflated.buffer.slice(docxDeflated.byteOffset, docxDeflated.byteOffset + docxDeflated.byteLength));
  assert.match(docxText, /Calculus Homework/);
  assert.match(docxText, /Find f prime of x/);

  // 3. PDF text extraction (>= 120 chars -> kind: 'text') vs sparse/math PDF (< 120 chars -> kind: 'pdf' with dataUrl)
  const longPdfLine = 'Yogi calculus lecture week 4: derivative of cubic polynomial f(x) = x^3 - 3x equals 3x^2 - 3 with critical points at x = -1 and x = 1.';
  const textPdfBytes = Buffer.from(`%PDF-1.4\n1 0 obj << /Length 160 >> stream\nBT (${longPdfLine}) Tj ET\nendstream\nendobj\n%%EOF`, 'utf8');
  const parsedTextPdf = await att.parseAttachmentFiles([makeMockFile('lecture.pdf', 'application/pdf', textPdfBytes)], [], { locale: 'en' });
  assert.equal(parsedTextPdf.added[0].kind, 'text');
  assert.match(parsedTextPdf.added[0].text, /critical points/);

  const sparsePdfBytes = Buffer.from('%PDF-1.4\n%scanned math\n%%EOF', 'utf8');
  const parsedBinPdf = await att.parseAttachmentFiles([makeMockFile('scan.pdf', 'application/pdf', sparsePdfBytes)], [], { locale: 'en' });
  assert.equal(parsedBinPdf.added[0].kind, 'pdf');
  assert.match(parsedBinPdf.added[0].dataUrl, /^data:application\/pdf;base64,/);

  // 4. Request (Step 2+) & Storage sanitization strips dataUrl cleanly
  const reqStep2 = att.sanitizeAttachmentsForRequest(parsedBinPdf.attachments, { includeBinary: false });
  assert.equal(reqStep2[0].dataUrl, undefined);
  const storageClean = att.sanitizeAttachmentsForStorage(parsedBinPdf.attachments);
  assert.equal(storageClean[0].dataUrl, undefined);
  assert.equal(storageClean[0].name, 'scan.pdf');

  // 5. Corrupt/truncated DEFLATE DOCX resolves cleanly with error (zero unhandled rejection)
  const corruptZip = buildStoredOrDeflatedZip([{ name: 'word/document.xml', data: docXml }], { deflate: true });
  // Corrupt the deflate stream payload inside the archive
  corruptZip[corruptZip.length - 30] ^= 0xff;
  corruptZip[corruptZip.length - 31] ^= 0xff;
  const corruptRes = await att.parseAttachmentFiles([makeMockFile('corrupt.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', corruptZip)], [], { locale: 'en' });
  assert.equal(corruptRes.added.length, 0);
  assert.ok(corruptRes.errors.length >= 1, 'Corrupt DOCX must report clean error');

  // 6. Huge-output DEFLATE DOCX (> 8 MB uncompressed inside tiny zip) aborts/caps cleanly without OOM
  const hugeXml = `<w:document><w:body><w:p><w:r><w:t>${'A'.repeat(9 * 1024 * 1024)}</w:t></w:r></w:p></w:body></w:document>`;
  const bombZip = buildStoredOrDeflatedZip([{ name: 'word/document.xml', data: hugeXml }], { deflate: true });
  assert.ok(bombZip.length < 100_000, 'Compressed payload should be tiny');
  const bombRes = await att.parseAttachmentFiles([makeMockFile('huge-uncompressed.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', bombZip)], [], { locale: 'en' });
  assert.equal(bombRes.added.length, 0, 'Oversized decompressed DOCX (> 8 MB) must abort/reject cleanly');
  assert.ok(bombRes.errors.length >= 1, 'Decompression bomb guard must emit clean error');
});

// ==================== 4. Search Routing, liveActivity, Multi-Turn Context & Step 1 Binary Rule ====================

test('v2.8 Orchestrator: isDirectWebSearchGoal site-targeting, liveActivity, 16-turn context carry & Step 1-only binary stripping', async () => {
  await import('../../extension/account-config.js');
  const origin = new URL(globalThis.YogiAccountConfig.supabaseUrl).origin;
  const syncStore = createStorageArea({ locale: 'ko', actionMode: 'auto', turboMode: false }, [], 'sync');
  const localStore = createStorageArea({
    yogiPlanIsPaid: true,
    yogiV2Session: {
      origin,
      userId: '11111111-1111-4111-8111-111111111111',
      accessToken: 'tok-v28',
      refreshToken: 'ref-v28',
      expiresAt: Date.now() + 3600_000,
    },
  }, [], 'local');
  const sessionStore = createStorageArea({}, [], 'session');

  const agentStepBodies = [];
  const runtimeBroadcasts = [];
  let stepIdx = 0;

  globalThis.chrome = {
    i18n: { getUILanguage: () => 'ko' },
    runtime: { sendMessage: async (m) => { runtimeBroadcasts.push(JSON.parse(JSON.stringify(m))); return {}; } },
    storage: { sync: syncStore, local: localStore, session: sessionStore },
    permissions: { contains: async () => true, getAll: async () => ({ origins: ['https://*/*'] }) },
    tabs: {
      get: async (id) => ({ id, windowId: 1, url: 'https://docs.google.com/document/d/1', title: 'Doc', active: true }),
      query: async () => [{ id: 501, windowId: 1, url: 'https://docs.google.com/document/d/1', title: 'Doc', active: true }],
      group: async () => 88,
      ungroup: async () => {},
      captureVisibleTab: async () => null,
      sendMessage: async (_id, msg) => {
        if (msg?.type === 'YOGI_PING') return { mounted: true };
        if (msg?.type === 'YOGI_OBSERVE_PAGE') {
          return {
            url: 'https://docs.google.com/document/d/1',
            title: 'Doc',
            viewport: { width: 1280, height: 800, scrollY: 0 },
            elements: [{ ref: 'e1', role: 'textbox', label: 'Document body', effectHint: 'edits_text', inViewport: true }],
            pageText: 'Assignment draft',
          };
        }
        if (msg?.type === 'YOGI_EXECUTE_ACTION') return { outcome: 'changed', detail: 'typed' };
        return { ok: true };
      },
    },
    tabGroups: { update: async () => {}, get: async () => ({ id: 88, title: 'Yogi' }) },
    notifications: { create: async () => {} },
  };
  globalThis.fetch = async (_url, init) => {
    const body = JSON.parse(init?.body || '{}');
    if (body.action === 'status') return new Response(JSON.stringify({ state: 'signed_in', plan: 'pro', maxConcurrentTasks: 2 }), { status: 200 });
    if (body.action === 'agent_step') {
      agentStepBodies.push(body);
      stepIdx += 1;
      if (stepIdx === 1) {
        return new Response(JSON.stringify({
          action: { tool: 'type', args: { ref: 'e1', text: '요약 초안', reason: '초안 입력' } },
        }), { status: 200 });
      }
      return new Response(JSON.stringify({
        action: { tool: 'finish', args: { summary: '문서에 반영 완료했어요.' } },
      }), { status: 200 });
    }
    return new Response(JSON.stringify({}), { status: 200 });
  };

  const orch = await import(`../../extension/background/orchestrator.js?v28=${Date.now()}`);

  // 1. Search routing assertions
  assert.equal(orch.isDirectWebSearchGoal('구글에서 아이유 검색해줘', 'https://example.com'), false);
  assert.equal(orch.isDirectWebSearchGoal('유튜브에서 로파이 찾아줘', 'https://example.com'), false);
  assert.equal(orch.isDirectWebSearchGoal('네이버에서 날씨 검색해줘', 'https://example.com'), false);
  assert.equal(orch.isDirectWebSearchGoal('구글 스칼라에서 양자점 논문 찾아줘', 'https://example.com'), false);
  assert.equal(orch.isDirectWebSearchGoal('search for quantum dots on Google Scholar', 'https://example.com'), false);
  assert.equal(orch.isDirectWebSearchGoal('브라우저에서 직접 검색해줘', 'https://example.com'), false);
  assert.equal(orch.isDirectWebSearchGoal('이 PDF 보고 구글 독스에 써줘', 'https://docs.google.com', { hasAttachments: true, hasFileEditIntent: true }), false);
  assert.equal(orch.isDirectWebSearchGoal('노션에 오늘 날씨 정리해줘', 'https://example.com'), false);
  assert.equal(orch.isDirectWebSearchGoal('구글 독스에 미적분 요약해줘', 'https://example.com'), false);
  assert.equal(orch.isDirectWebSearchGoal('이 PDF 요약해줘', 'https://example.com', { hasAttachments: false }), false);
  assert.equal(
    orch.isDirectWebSearchGoal('이 PDF 요약해줘', 'https://example.com', {
      hasAttachments: true,
      attachments: [{ id: 'p1', name: 'notes.pdf', kind: 'text', text: 'Calculus summary text' }],
    }),
    true,
  );
  assert.equal(orch.isDirectWebSearchGoal('오늘 서울 날씨 알려줘', 'https://example.com', { forceBrowserSearch: true }), false);

  assert.equal(orch.isDirectWebSearchGoal('오늘 서울 날씨 알려줘', 'https://example.com'), true);
  assert.equal(orch.isDirectWebSearchGoal('이 강의자료 핵심만 요약해줘', 'https://example.com', { hasAttachments: true, hasFileEditIntent: false }), true);

  // 2. Step 1 sends binary attachment dataUrl; Step 2 strips dataUrl! Also liveActivity emitted and cleared on done.
  const priorHistory = Array.from({ length: 18 }, (_, i) => ({ role: i % 2 === 0 ? 'user' : 'agent', text: `Msg ${i + 1}` }));
  await localStore.set({
    yogiV22History: [{
      id: 'conv_v28_1',
      title: 'Study chat',
      summary: 'Prior summary',
      status: 'done',
      lastExtractedData: 'Prior extracted table',
      lastWebSources: [{ title: 'OpenAI', url: 'https://openai.com' }],
      messages: priorHistory,
      updatedAt: Date.now(),
    }],
  });

  const started = await orch.startTask({
    tabId: 501,
    conversationId: 'conv_v28_1',
    goal: '첨부한 이미지를 보고 구글 독스에 작성해줘',
    attachments: [
      { id: 'img1', name: 'diagram.png', mimeType: 'image/png', sizeBytes: 400, kind: 'image', dataUrl: 'data:image/png;base64,iVBORw0KGgo=' },
    ],
    hideOnPagePanel: true,
  });

  for (let i = 0; i < 60; i++) {
    const cur = await orch.getActiveTaskState(501);
    if (cur?.status === 'done' || cur?.status === 'error') break;
    await new Promise((r) => setTimeout(r, 25));
  }
  const doneState = await orch.getActiveTaskState(501);
  assert.equal(doneState.status, 'done');
  assert.equal(doneState.liveActivity, null, 'liveActivity must clear on done');
  assert.equal(agentStepBodies.length, 2);
  assert.equal(agentStepBodies[0].observation.conversationHistory.length, 16, 'Carries up to 16 prior turns');
  assert.equal(agentStepBodies[0].observation.attachments[0].dataUrl, 'data:image/png;base64,iVBORw0KGgo=', 'Step 1 sends binary dataUrl');
  assert.equal(agentStepBodies[1].observation.attachments[0].dataUrl, undefined, 'Step 2+ must strip binary dataUrl');
  assert.ok(runtimeBroadcasts.some((m) => m?.type === 'YOGI_TASKS_UPDATED' && Object.values(m.tasksById || {}).some((t) => t.liveActivity)));

  const execSrc = read('extension/content/executor.js');
  assert.match(execSrc, /__yogiVaultAutofilledAt/);
});

// ==================== 5. Aside-Style Vault Auto-Save ====================

test('v2.8 Vault Auto-Save: excluded domains CRUD, findMatchingVaultCredentialState, vault-capture.js & SW ephemeral handshake', async () => {
  const localStore = createStorageArea({}, [], 'local');
  globalThis.chrome = { storage: { local: localStore } };
  if (!globalThis.crypto?.subtle) globalThis.crypto = webcrypto;

  const vault = await import('../../extension/background/vault.js');
  await vault.saveVaultEntry({
    label: 'LMS',
    domain: 'lms.univ.edu',
    username: 'stu123',
    password: 'Password!2026',
  });

  assert.equal((await vault.findMatchingVaultCredentialState('lms.univ.edu', 'stu123', 'Password!2026')).status, 'exact_match');
  assert.equal((await vault.findMatchingVaultCredentialState('lms.univ.edu', 'stu123', 'NewPass!2026')).status, 'update');
  assert.equal((await vault.findMatchingVaultCredentialState('other.edu', 'stu123', 'Password!2026')).status, 'none');

  await vault.excludeVaultDomain('https://bank.example.com/login');
  assert.equal(await vault.isDomainExcludedFromVault('bank.example.com'), true);
  assert.ok((await vault.listExcludedVaultDomains()).includes('bank.example.com'));
  await vault.removeExcludedVaultDomain('bank.example.com');
  assert.equal(await vault.isDomainExcludedFromVault('bank.example.com'), false);

  await vault.excludeVaultDomain('https://www.example.com/login');
  assert.equal(await vault.isDomainExcludedFromVault('example.com'), true);
  await vault.removeExcludedVaultDomain('example.com');
  assert.equal(await vault.isDomainExcludedFromVault('example.com'), false);

  // Content script vault-capture.js: detects login submit, respects autofill cooldown, ignores 2-password signup
  const { sandbox, doc, body } = createMiniDom('https://lms.univ.edu/login');
  const sentToSw = [];
  const runtimeListeners = [];
  sandbox.chrome = {
    runtime: {
      sendMessage: async (msg) => { sentToSw.push(msg); return { ok: true }; },
      onMessage: { addListener: (fn) => runtimeListeners.push(fn) },
    },
  };
  const form = doc.createElement('form');
  const userIn = doc.createElement('input');
  userIn.type = 'text';
  userIn.name = 'username';
  userIn.value = 'stu123';
  const pwIn = doc.createElement('input');
  pwIn.type = 'password';
  pwIn.name = 'password';
  pwIn.value = 'Password!2026';
  const subBtn = doc.createElement('button');
  subBtn.type = 'submit';
  subBtn.textContent = 'Sign in';
  form.append(userIn, pwIn, subBtn);
  body.appendChild(form);

  vm.runInNewContext(read('extension/content/vault-capture.js'), sandbox);
  pwIn.dispatchEvent({ type: 'input', target: pwIn });

  // During 3.5s autofill cooldown -> ignored
  sandbox.__yogiVaultAutofilledAt = Date.now();
  form.dispatchEvent({ type: 'submit', target: form });
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(sentToSw.filter((m) => m?.type === 'YOGI_VAULT_OFFER_SAVE').length, 0);

  // After cooldown -> sends YOGI_VAULT_OFFER_SAVE
  sandbox.__yogiVaultAutofilledAt = Date.now() - 5000;
  form.dispatchEvent({ type: 'submit', target: form });
  await new Promise((r) => setTimeout(r, 15));
  const offer = sentToSw.find((m) => m?.type === 'YOGI_VAULT_OFFER_SAVE');
  assert.ok(offer, 'vault-capture.js must send YOGI_VAULT_OFFER_SAVE on login submit');
  assert.equal(offer.username, 'stu123');
  assert.equal(offer.password, 'Password!2026');

  // Signup form with autocomplete="section-blue new-password" must be ignored
  const beforeNewPwOffers = sentToSw.filter((m) => m?.type === 'YOGI_VAULT_OFFER_SAVE').length;
  pwIn.setAttribute('autocomplete', 'section-blue new-password');
  pwIn.value = 'DifferentSignupPass!99';
  pwIn.dispatchEvent({ type: 'input', target: pwIn });
  form.dispatchEvent({ type: 'submit', target: form });
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(
    sentToSw.filter((m) => m?.type === 'YOGI_VAULT_OFFER_SAVE').length,
    beforeNewPwOffers,
    'vault-capture.js must ignore autocomplete="section-blue new-password"',
  );

  // Top-frame YOGI_SHOW_VAULT_SAVE_PROMPT renders #yogi-vault-save-host Shadow DOM card
  for (const fn of runtimeListeners) {
    await new Promise((resolve) => {
      const keep = fn({ type: 'YOGI_SHOW_VAULT_SAVE_PROMPT', offerId: 'off_1', domain: 'lms.univ.edu', usernameMasked: 'st***', isUpdate: false }, {}, resolve);
      if (!keep) resolve();
    });
  }
  const hostEl = doc.getElementById('yogi-vault-save-host');
  assert.ok(hostEl, 'Top frame must render #yogi-vault-save-host prompt card');
  // Dismiss card cleanly so its 45s auto-hide timer is cleared
  hostEl.shadowRoot?.querySelector('[data-vault-action="dismiss"]')?.click?.();

  // Background SW wiring check: independent VAULT_CAPTURE_SCRIPT_ID & ephemeral pendingVaultSaveOffers
  const bgSrc = read('extension/background/index.js');
  assert.match(bgSrc, /VAULT_CAPTURE_SCRIPT_ID\s*=\s*'yogi-vault-capture'/);
  assert.match(bgSrc, /pendingVaultSaveOffers/);
  assert.match(bgSrc, /case 'YOGI_VAULT_OFFER_SAVE':/);
  assert.match(bgSrc, /case 'YOGI_VAULT_OFFER_SAVE':[\s\S]{0,600}isAllowedVaultOriginUrl\(sender\?\.tab\?\.url/);
  assert.match(bgSrc, /case 'YOGI_VAULT_CONFIRM_SAVE':/);
  assert.match(bgSrc, /case 'YOGI_VAULT_DISMISS_SAVE':/);
  assert.match(bgSrc, /case 'YOGI_VAULT_EXCLUDE_DOMAIN':/);
  assert.match(bgSrc, /case 'YOGI_VAULT_LIST_EXCLUDED':/);
  assert.match(bgSrc, /case 'YOGI_VAULT_REMOVE_EXCLUDED':/);
});

// ==================== 6. Branded Google OAuth & configure_account.py ====================

test('v2.8 Branded Google OAuth (auth.js & configure_account.py): OIDC nonce + id_token, cancel/429 no-fallback, PKCE fallback', async () => {
  // 1. configure_account.py preserves optional googleOAuthClientId and rejects malformed values
  const pyCheck = execFileSync('python3', [
    '-c',
    `
import json, tempfile
from pathlib import Path
import scripts.configure_account as ca

parsed2 = ca.parse_config(b'// Public release settings. Generate with scripts/configure_account.py.\\nglobalThis.YogiAccountConfig = Object.freeze({"supabaseUrl": "https://abc.supabase.co", "publishableKey": "sb_publishable_123456789012"});\\n')
assert parsed2["supabaseUrl"] == "https://abc.supabase.co"

with tempfile.TemporaryDirectory() as td:
    d = Path(td).resolve()
    (d / "manifest.json").write_text('{"manifest_version":3,"permissions":[],"host_permissions":[]}')
    (d / "account-config.js").write_text('// Public release settings. Generate with scripts/configure_account.py.\\nglobalThis.YogiAccountConfig = Object.freeze({"supabaseUrl":"https://abc.supabase.co","publishableKey":"sb_publishable_123456789012","googleOAuthClientId":"12345.apps.googleusercontent.com"});\\n')
    out = ca.public_files(d, None, None)
    cfg = ca.parse_config(out["account-config.js"])
    assert cfg.get("googleOAuthClientId") == "12345.apps.googleusercontent.com", cfg

print("OK")
`,
  ], { cwd: rootDir, encoding: 'utf8' });
  assert.match(pyCheck, /^OK/m);

  // 2. auth.js direct Google OIDC flow + cancel + 429 + fallback
  const localStore = createStorageArea({}, [], 'local');
  const launchedUrls = [];
  let nextAuthFlow = async () => '';
  let nextFetch = async () => Response.json({});

  globalThis.chrome = {
    storage: { local: localStore },
    identity: {
      getRedirectURL: (suffix = '') => `https://pkdhonmhnimkehmfdklgkgjieaeiiolc.chromiumapp.org/${suffix}`,
      launchWebAuthFlow: async (opts) => {
        launchedUrls.push(opts.url);
        return nextAuthFlow(opts);
      },
    },
  };
  globalThis.fetch = async (url, init) => nextFetch(String(url), init);
  globalThis.YogiAccountConfig = {
    supabaseUrl: 'https://zozcmydtvlqinyvevigs.supabase.co',
    publishableKey: 'sb_publishable_123456789012',
    googleOAuthClientId: '123456789-test.apps.googleusercontent.com',
  };

  const auth = await import(`../../extension/background/auth.js?v28=${Date.now()}`);
  assert.equal(auth.getServiceConfig().googleOAuthClientId, '123456789-test.apps.googleusercontent.com');

  // Case A: Direct Google OIDC -> id_token exchange with rawNonce
  const tokenCalls = [];
  nextAuthFlow = async () => 'https://pkdhonmhnimkehmfdklgkgjieaeiiolc.chromiumapp.org/google#id_token=header.payload.sig&state=1';
  nextFetch = async (url, init) => {
    tokenCalls.push({ url, body: JSON.parse(init.body) });
    return Response.json({
      access_token: 'supa_access',
      refresh_token: 'supa_refresh',
      expires_in: 3600,
      user: { id: '11111111-1111-4111-8111-111111111111', email: 'stu@gmail.com' },
    });
  };
  const sessionA = await auth.signInWithGoogle();
  assert.equal(sessionA.email, 'stu@gmail.com');
  const googleAuthUrl = new URL(launchedUrls[0]);
  assert.equal(googleAuthUrl.origin, 'https://accounts.google.com');
  assert.equal(googleAuthUrl.searchParams.get('scope'), 'openid email profile');
  assert.equal(googleAuthUrl.searchParams.get('response_type'), 'id_token');
  assert.ok(googleAuthUrl.searchParams.get('nonce')?.length === 64, 'nonce must be SHA-256 hex');
  assert.match(tokenCalls[0].url, /\/auth\/v1\/token\?grant_type=id_token$/);
  assert.equal(tokenCalls[0].body.provider, 'google');
  assert.equal(tokenCalls[0].body.id_token, 'header.payload.sig');
  assert.ok(tokenCalls[0].body.nonce && tokenCalls[0].body.nonce !== googleAuthUrl.searchParams.get('nonce'));

  // Case B: User cancellation throws 'cancelled' WITHOUT PKCE fallback
  await localStore.remove('yogiV2Session');
  launchedUrls.length = 0;
  nextAuthFlow = async () => 'https://pkdhonmhnimkehmfdklgkgjieaeiiolc.chromiumapp.org/google#error=access_denied';
  await assert.rejects(() => auth.signInWithGoogle(), (err) => err?.code === 'cancelled');
  assert.equal(launchedUrls.length, 1, 'User cancellation must NOT trigger a second PKCE popup');

  // Case C: 429 rate-limit throws 'auth_busy' WITHOUT PKCE fallback
  launchedUrls.length = 0;
  nextAuthFlow = async () => 'https://pkdhonmhnimkehmfdklgkgjieaeiiolc.chromiumapp.org/google#id_token=tok';
  nextFetch = async () => new Response(JSON.stringify({ message: 'rate limit' }), { status: 429 });
  await assert.rejects(() => auth.signInWithGoogle(), (err) => err?.code === 'auth_busy');
  assert.equal(launchedUrls.length, 1, '429 rate-limit must NOT trigger PKCE fallback');

  // Case D: Non-cancel OIDC provider error falls back cleanly to Supabase PKCE
  launchedUrls.length = 0;
  let callNum = 0;
  nextAuthFlow = async (opts) => {
    callNum += 1;
    if (callNum === 1) throw new Error('redirect_uri_mismatch');
    return 'https://pkdhonmhnimkehmfdklgkgjieaeiiolc.chromiumapp.org/supabase?code=pkce_code_1';
  };
  nextFetch = async (url) => {
    assert.match(url, /grant_type=pkce/);
    return Response.json({
      access_token: 'pkce_acc',
      refresh_token: 'pkce_ref',
      expires_in: 3600,
      user: { id: '22222222-2222-4222-8222-222222222222', email: 'fallback@gmail.com' },
    });
  };
  const sessionD = await auth.signInWithGoogle();
  assert.equal(sessionD.email, 'fallback@gmail.com');
  assert.equal(launchedUrls.length, 2);
  assert.match(launchedUrls[1], /\/auth\/v1\/authorize/);
});

// ==================== 7. Landing /study, Footer Yogi Friends, Brand Assets & Research Kit ====================

test('v2.8 Landing /study, #footerYogiFriends, privacy.html, CWS overview & Student Research Kit', () => {
  const vercelCfg = JSON.parse(read('landing/vercel.json'));
  assert.equal(vercelCfg.git?.deploymentEnabled?.main, false);
  const servesStudy = vercelCfg.cleanUrls === true || (vercelCfg.rewrites || []).some((r) => r.source === '/study');
  assert.equal(servesStudy, true, 'landing/vercel.json must serve /study cleanly');

  const studyHtml = read('landing/study.html');
  assert.match(studyHtml, /docs\.google\.com/);
  assert.match(studyHtml, /classroom\.google\.com/);
  assert.match(studyHtml, /geogebra\.org/);
  assert.match(studyHtml, /contenteditable="true"/);
  assert.match(studyHtml, /<canvas/);
  assert.match(studyHtml, /x³\s*-\s*3x|x\^3\s*-\s*3x/);

  const indexHtml = read('landing/index.html');
  assert.match(indexHtml, /id="footerYogiFriends"/);
  assert.match(indexHtml, /pointermove/);
  assert.match(indexHtml, /share-yogi-v28\.png/);

  const privacyHtml = read('landing/privacy.html');
  assert.match(privacyHtml, /Vault/i);
  assert.match(privacyHtml, /site memory|yogiSiteMemory|domain/i);
  assert.match(privacyHtml, /attach/i);
  assert.match(privacyHtml, /openid/i);

  const cwsDoc = read('docs/chrome-web-store.md');
  assert.match(cwsDoc, /Vault/i);
  assert.match(cwsDoc, /openid/i);

  const researchDoc = read('docs/research/student-homework-discovery-guide.md');
  assert.match(researchDoc, /Agentic AI/i);
  assert.match(researchDoc, /에브리타임|Reddit/i);

  const manifest = JSON.parse(read('extension/manifest.json'));
  assert.equal(manifest.version, '2.8.0');
  assert.ok(!(manifest.permissions || []).includes('alarms'));
});
