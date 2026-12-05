import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

import '../../extension/ui/markdown.js';
import '../../extension/offscreen/voice-core.js';
import '../../extension/ui/pet-loader.js';
import '../../extension/content/pet-renderer.js';
import '../../extension/ui/paywall.js';
import { interpolateStrokePoints } from '../../extension/background/debugger-input.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '../..');

// Minimal deterministic DOM stub for offline Node verification of DOM-only Markdown rendering
function createMiniDoc() {
  function makeNode(tag) {
    return {
      tagName: tag,
      className: '',
      textContent: '',
      children: [],
      attrs: {},
      appendChild(child) {
        this.children.push(child);
        return child;
      },
      setAttribute(k, v) { this.attrs[k] = v; },
      addEventListener() {},
      findAll(pred) {
        const out = [];
        const walk = (n) => {
          if (pred(n)) out.push(n);
          for (const c of n.children || []) walk(c);
        };
        walk(this);
        return out;
      },
      allText() {
        if (this.tagName === '#text') return this.textContent;
        return (this.children.length ? this.children.map((c) => c.allText()).join('') : this.textContent);
      },
    };
  }
  return {
    createDocumentFragment: () => makeNode('#fragment'),
    createElement: (tag) => makeNode(tag.toLowerCase()),
    createTextNode: (txt) => ({ tagName: '#text', textContent: String(txt), children: [], allText: () => String(txt) }),
  };
}

// Helper: build a real DEFLATE-compressed ZIP archive in memory (matching .codex-pet.zip)
function buildTestZip(entries) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  for (const [name, rawBytes] of entries) {
    const nameBuf = Buffer.from(name, 'utf8');
    const dataBuf = Buffer.from(rawBytes);
    const compBuf = zlib.deflateRawSync(dataBuf);

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0, 6);
    local.writeUInt16LE(8, 8); // DEFLATE
    local.writeUInt32LE(compBuf.length, 18);
    local.writeUInt32LE(dataBuf.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28);
    localParts.push(local, nameBuf, compBuf);

    const cd = Buffer.alloc(46);
    cd.writeUInt32LE(0x02014b50, 0);
    cd.writeUInt16LE(20, 4);
    cd.writeUInt16LE(20, 6);
    cd.writeUInt16LE(0, 8);
    cd.writeUInt16LE(8, 10); // DEFLATE
    cd.writeUInt32LE(compBuf.length, 20);
    cd.writeUInt32LE(dataBuf.length, 24);
    cd.writeUInt16LE(nameBuf.length, 28);
    cd.writeUInt32LE(offset, 42);
    centralParts.push(cd, nameBuf);

    offset += local.length + nameBuf.length + compBuf.length;
  }

  const cdBuf = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(cdBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);

  return Buffer.concat([...localParts, cdBuf, eocd]);
}

test('YogiMarkdown renders headings, bold, lists, tables, code blocks, and safe links while blocking XSS', () => {
  const doc = createMiniDoc();
  const md = [
    '# 요약 결과',
    '',
    '**핵심 가격**은 `9,900원`이고 [공식 사이트](https://yogi-yogi.vercel.app/)에서 확인 가능해요.',
    '[악성 링크](javascript:alert(1)) <script>alert(2)</script>',
    '',
    '- 항목 하나',
    '- 항목 둘',
    '',
    '| 플랜 | 가격 |',
    '| --- | --- |',
    '| Pro | 9,900원 |',
    '| Max | 19,900원 |',
    '',
    '```js',
    'const y = x ** 3 - 3 * x;',
    '```',
  ].join('\n');

  const frag = globalThis.YogiMarkdown.render(md, { doc });
  assert.equal(frag.findAll((n) => n.tagName === 'h3').length, 1);
  assert.equal(frag.findAll((n) => n.tagName === 'strong').length, 1);
  assert.equal(frag.findAll((n) => n.tagName === 'li').length, 2);
  assert.equal(frag.findAll((n) => n.tagName === 'table').length, 1);
  assert.equal(frag.findAll((n) => n.tagName === 'pre').length, 1);
  assert.equal(frag.findAll((n) => n.tagName === 'script').length, 0);

  const links = frag.findAll((n) => n.tagName === 'a');
  assert.equal(links.length, 1, 'javascript: link MUST NOT render as <a>');
  assert.equal(links[0].href, 'https://yogi-yogi.vercel.app/');
  assert.equal(links[0].rel, 'noopener noreferrer');
  assert.ok(!frag.allText().includes('**핵심 가격**'), 'Raw markdown bold markers must be parsed');
});

test('YogiVoiceCore fixes first-utterance response.cancel crash and tolerates non-fatal errors', async () => {
  const sent = [];
  const states = [];
  let cleanedUp = 0;

  const proc = globalThis.YogiVoiceCore.createVoiceEventProcessor({
    sendEvent: (e) => sent.push(e),
    notifyState: (s, extra) => states.push({ s, extra }),
    onToolCall: async () => ({ output: { ok: true } }),
    cleanup: () => { cleanedUp++; },
  });

  // 1. User speaks BEFORE any response.created -> MUST NOT send response.cancel!
  await proc.handleEvent(JSON.stringify({ type: 'input_audio_buffer.speech_started' }));
  assert.equal(sent.length, 0, 'Must NOT send response.cancel when no response is active');
  assert.equal(cleanedUp, 0);

  // 2. Non-fatal error like response_cancel_not_active MUST NOT kill WebRTC session!
  await proc.handleEvent(JSON.stringify({
    type: 'error',
    error: { code: 'response_cancel_not_active', message: 'Cancellation failed: no active response found' },
  }));
  assert.equal(cleanedUp, 0, 'Non-fatal response_cancel_not_active must NOT call cleanup()');

  // 3. Live user transcription surfaces cleanly
  await proc.handleEvent(JSON.stringify({
    type: 'conversation.item.input_audio_transcription.completed',
    transcript: '지오지브라에서 삼차함수 그려줘',
  }));
  assert.equal(states.at(-1).extra.userTranscript, '지오지브라에서 삼차함수 그려줘');

  // 4. When AI response IS active, barge-in DOES send response.cancel once!
  await proc.handleEvent(JSON.stringify({ type: 'response.created' }));
  assert.equal(proc.isResponseActive(), true);
  await proc.handleEvent(JSON.stringify({ type: 'input_audio_buffer.speech_started' }));
  assert.equal(sent.length, 1);
  assert.equal(sent[0].type, 'response.cancel');
  assert.equal(proc.isResponseActive(), false);

  // 5. Genuine fatal error cleans up cleanly
  await proc.handleEvent(JSON.stringify({
    type: 'error',
    error: { code: 'session_expired', message: 'Session expired' },
  }));
  assert.equal(cleanedUp, 1);
});

test('YogiPetLoader parses compressed .codex-pet.zip (pet.json + spritesheet.png) and YogiPetRenderer enforces Free vs Pro/Max gating', async () => {
  const fakePng = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]);
  const petJson = JSON.stringify({
    id: 'mochi-cat',
    name: 'Mochi Cat',
    fps: 10,
    grid: { cols: 8, rows: 11, frameWidth: 192, frameHeight: 208 },
    states: { idle: { row: 0, frames: 6 }, running: { row: 2, frames: 8 }, waiting: 4 },
  });

  const zipBuf = buildTestZip([
    ['mochi/pet.json', Buffer.from(petJson, 'utf8')],
    ['mochi/spritesheet.png', fakePng],
  ]);

  const parsed = await globalThis.YogiPetLoader.parsePetZipBuffer(zipBuf, 'mochi.codex-pet.zip');
  assert.equal(parsed.id, 'mochi-cat');
  assert.equal(parsed.name, 'Mochi Cat');
  assert.equal(parsed.mode, 'spritesheet');
  assert.equal(parsed.grid.cols, 8);
  assert.equal(parsed.grid.rows, 11);
  assert.equal(parsed.states.running.row, 2);
  assert.equal(parsed.states.waiting.row, 4);
  assert.ok(parsed.dataUrl.startsWith('data:image/png;base64,'));

  // Free user cannot activate Pro colors, Pro accessories, or custom pets
  const freeNorm = globalThis.YogiPetRenderer.normalizeCharacter({
    name: '모찌',
    color: '#ff5a36',
    accessory: 'halo',
    useCustomPet: true,
    customPetId: 'mochi-cat',
  }, { isProOrMax: false });
  assert.equal(freeNorm.color, '#885cf5');
  assert.equal(freeNorm.accessory, 'none');
  assert.equal(freeNorm.useCustomPet, false);

  // Pro/Max user retains custom hex color, halo accessory, and custom pet
  const proNorm = globalThis.YogiPetRenderer.normalizeCharacter({
    name: '모찌',
    color: '#ff5a36',
    accessory: 'halo',
    shape: 'dot',
    eyes: 'star',
    useCustomPet: true,
    customPetId: 'mochi-cat',
  }, { isProOrMax: true });
  assert.equal(proNorm.color, '#ff5a36');
  assert.equal(proNorm.accessory, 'halo');
  assert.equal(proNorm.useCustomPet, true);

  const svg = globalThis.YogiPetRenderer.buildCharacterSvg(proNorm, { size: 48, state: 'idle' });
  assert.match(svg, /#ff5a36/);
  assert.match(svg, /<ellipse/); // halo
  assert.equal(globalThis.YogiPetRenderer.mapYogiStateToPetState('running'), 'running');
  assert.equal(globalThis.YogiPetRenderer.mapYogiStateToPetState('awaiting_approval'), 'waiting');
  assert.equal(globalThis.YogiPetRenderer.mapYogiStateToPetState('done'), 'review');
});

test('Canvas stroke interpolation produces smooth dense curves & Superwall 48h trial reminder triggers accurately', () => {
  const curve = interpolateStrokePoints([[100, 200], [180, 120], [260, 280], [340, 160]], true);
  assert.ok(curve.length > 20, `Expected smooth dense curve points, got ${curve.length}`);
  assert.deepEqual(curve[0], [100, 200]);

  const in12h = new Date(Date.now() + 12 * 3600 * 1000).toISOString();
  const in72h = new Date(Date.now() + 72 * 3600 * 1000).toISOString();
  const show = globalThis.YogiPaywall.shouldShowTrialExpiryBanner({
    state: 'signed_in',
    trial: true,
    proUntil: in12h,
  });
  assert.ok(show && show.hoursLeft <= 13 && show.hoursLeft >= 11);

  const tooEarly = globalThis.YogiPaywall.shouldShowTrialExpiryBanner({
    state: 'signed_in',
    trial: true,
    proUntil: in72h,
  });
  assert.equal(tooEarly, null);
});

// ==================== Mini Browser DOM Sandbox for Content Script Tests ====================
function createBrowserSandbox({ width = 1280, height = 800, url = 'https://app.example/' } = {}) {
  const windowListeners = new Map();
  const docListeners = new Map();

  function matchesCompoundSelector(el, sel) {
    if (!el || el.nodeType !== 1) return false;
    let rest = sel.trim();
    if (!rest) return false;
    if (rest === '*') return true;
    const tagMatch = /^([a-zA-Z0-9_-]+)/.exec(rest);
    if (tagMatch) {
      if (el.tagName.toLowerCase() !== tagMatch[1].toLowerCase()) return false;
      rest = rest.slice(tagMatch[0].length);
    }
    while (rest.length > 0) {
      if (rest.startsWith('#')) {
        const m = /^#([a-zA-Z0-9_-]+)/.exec(rest);
        if (!m || el.id !== m[1]) return false;
        rest = rest.slice(m[0].length);
      } else if (rest.startsWith('.')) {
        const m = /^\.([a-zA-Z0-9_-]+)/.exec(rest);
        const cls = (el.className || '').split(/\s+/);
        if (!m || !cls.includes(m[1])) return false;
        rest = rest.slice(m[0].length);
      } else if (rest.startsWith(':not(')) {
        const end = rest.indexOf(')');
        const inner = rest.slice(5, end);
        if (matchesCompoundSelector(el, inner)) return false;
        rest = rest.slice(end + 1);
      } else if (rest.startsWith('[')) {
        const end = rest.indexOf(']');
        const expr = rest.slice(1, end);
        const eqIdx = expr.indexOf('=');
        if (eqIdx === -1) {
          if (!el.hasAttribute(expr.trim())) return false;
        } else {
          const attr = expr.slice(0, eqIdx).trim();
          const val = expr.slice(eqIdx + 1).trim().replace(/^["']|["']$/g, '');
          if (el.getAttribute(attr) !== val) return false;
        }
        rest = rest.slice(end + 1);
      } else {
        return false;
      }
    }
    return true;
  }

  function matchesSimpleSelector(el, sel) {
    if (!el || el.nodeType !== 1) return false;
    const s = sel.trim();
    if (!s) return false;
    if (s.includes(',')) return s.split(',').some((p) => matchesSimpleSelector(el, p));
    const parts = s.split(/\s+/).filter(Boolean);
    if (parts.length === 1) return matchesCompoundSelector(el, parts[0]);
    if (!matchesCompoundSelector(el, parts[parts.length - 1])) return false;
    let cur = el.parentElement;
    for (let i = parts.length - 2; i >= 0; i--) {
      while (cur && !matchesCompoundSelector(cur, parts[i])) {
        cur = cur.parentElement;
      }
      if (!cur) return false;
      cur = cur.parentElement;
    }
    return true;
  }

  function parseHtmlInto(parentEl, html, ownerDoc) {
    parentEl.children = [];
    parentEl.childNodes = [];
    parentEl._textContent = '';
    const stack = [parentEl];
    const voidTags = new Set(['input', 'img', 'br', 'hr', 'meta', 'link', 'path', 'rect', 'circle', 'ellipse', 'line', 'polygon']);
    const tokenRe = /<!--[\s\S]*?-->|<\/([a-zA-Z0-9_-]+)\s*>|<([a-zA-Z0-9_-]+)((?:\s+[^<>]*?)?)(\/?)>|([^<]+)/g;
    let m;
    while ((m = tokenRe.exec(String(html || '')))) {
      if (m[1]) {
        const closeTag = m[1].toUpperCase();
        while (stack.length > 1 && stack[stack.length - 1].tagName !== closeTag) stack.pop();
        if (stack.length > 1) stack.pop();
      } else if (m[2]) {
        const tag = m[2].toLowerCase();
        const attrStr = m[3] || '';
        const selfClose = Boolean(m[4]) || voidTags.has(tag);
        const node = ownerDoc.createElement(tag);
        const attrRe = /([a-zA-Z0-9_:-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
        let am;
        while ((am = attrRe.exec(attrStr))) {
          const val = am[2] ?? am[3] ?? am[4] ?? '';
          node.setAttribute(am[1], val);
        }
        stack[stack.length - 1].appendChild(node);
        if (!selfClose) stack.push(node);
      } else if (m[5]) {
        const top = stack[stack.length - 1];
        if (top.tagName === 'STYLE') {
          top._textContent += m[5];
        } else {
          const tNode = ownerDoc.createTextNode(m[5]);
          top.appendChild(tNode);
        }
      }
    }
  }

  class BaseElement {
    constructor(tagName, ownerDoc) {
      this.nodeType = 1;
      this.tagName = tagName.toUpperCase();
      this.ownerDocument = ownerDoc;
      this.children = [];
      this.childNodes = [];
      this.parentElement = null;
      this.parentNode = null;
      this.attrs = {};
      this.dataset = {};
      this.style = { cssText: '', setProperty: (k, v) => { this.style[k] = v; } };
      this._rect = { left: 20, top: 20, width: 120, height: 32 };
      this._computed = { display: 'block', visibility: 'visible', opacity: '1', cursor: 'auto' };
      this._listeners = new Map();
      this._innerHTML = '';
      this._textContent = '';
      this.isConnected = false;
      this.disabled = false;
      this.checked = false;
      this.hidden = false;
      this.shadowRoot = null;
      this.classList = {
        add: (...names) => {
          const cur = new Set((this.className || '').split(/\s+/).filter(Boolean));
          for (const n of names) cur.add(n);
          this.className = [...cur].join(' ');
        },
        remove: (...names) => {
          const cur = new Set((this.className || '').split(/\s+/).filter(Boolean));
          for (const n of names) cur.delete(n);
          this.className = [...cur].join(' ');
        },
        contains: (n) => (this.className || '').split(/\s+/).includes(n),
        toggle: (n, force) => {
          const has = (this.className || '').split(/\s+/).includes(n);
          const next = force === undefined ? !has : Boolean(force);
          if (next) this.classList.add(n);
          else this.classList.remove(n);
          return next;
        },
      };
    }
    get id() { return this.attrs.id || ''; }
    set id(v) { this.attrs.id = String(v); }
    get className() { return this.attrs.class || ''; }
    set className(v) { this.attrs.class = String(v); }
    get type() { return this.attrs.type || (this.tagName === 'INPUT' ? 'text' : (this.tagName === 'BUTTON' ? 'submit' : '')); }
    set type(v) { this.attrs.type = String(v); }
    get name() { return this.attrs.name || ''; }
    get placeholder() { return this.attrs.placeholder || ''; }
    get title() { return this.attrs.title || ''; }
    get isContentEditable() {
      if (this.attrs.contenteditable === undefined) return false;
      return this.attrs.contenteditable === '' || this.attrs.contenteditable === 'true' || this.attrs.contenteditable === 'plaintext-only';
    }
    get textContent() {
      if (this.childNodes.length === 0) return this._textContent;
      return this.childNodes.map((c) => (c.nodeType === 3 ? c.nodeValue : c.textContent)).join('');
    }
    set textContent(v) {
      this._textContent = String(v ?? '');
      this.childNodes = this._textContent ? [{ nodeType: 3, nodeValue: this._textContent, parentElement: this }] : [];
      this.children = [];
    }
    get innerText() { return this.textContent; }
    set innerText(v) { this.textContent = v; }
    get innerHTML() { return this._innerHTML; }
    set innerHTML(v) {
      this._innerHTML = String(v ?? '');
      parseHtmlInto(this, this._innerHTML, this.ownerDocument);
    }
    setAttribute(k, v) {
      this.attrs[k] = String(v);
      if (k.startsWith('data-')) {
        const camel = k.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
        this.dataset[camel] = String(v);
      }
      if (this.ownerDocument?._notifyAttr) this.ownerDocument._notifyAttr(this, k);
    }
    getAttribute(k) { return Object.prototype.hasOwnProperty.call(this.attrs, k) ? this.attrs[k] : null; }
    hasAttribute(k) { return Object.prototype.hasOwnProperty.call(this.attrs, k); }
    append(...nodes) { for (const n of nodes) this.appendChild(n); }
    appendChild(child) {
      if (typeof child === 'string') return child;
      if (child.nodeType === 1) {
        child.parentElement = this;
        child.parentNode = this;
        const markConn = (n, val) => {
          n.isConnected = val;
          for (const c of n.children || []) markConn(c, val);
        };
        markConn(child, this.isConnected || this.tagName === 'HTML' || this.tagName === '#SHADOW');
        this.children.push(child);
      } else {
        child.parentElement = this;
        child.parentNode = this;
      }
      this.childNodes.push(child);
      if (this.ownerDocument?._notifyChildList) this.ownerDocument._notifyChildList(this);
      return child;
    }
    getRootNode() {
      let cur = this;
      while (cur.parentNode) cur = cur.parentNode;
      return cur;
    }
    closest(sel) {
      let cur = this;
      while (cur && cur.nodeType === 1) {
        if (matchesSimpleSelector(cur, sel)) return cur;
        cur = cur.parentElement;
      }
      return null;
    }
    contains(other) {
      let cur = other;
      while (cur) {
        if (cur === this) return true;
        cur = cur.parentNode;
      }
      return false;
    }
    querySelectorAll(sel) {
      const out = [];
      const walk = (node) => {
        for (const c of node.children || []) {
          if (matchesSimpleSelector(c, sel)) out.push(c);
          walk(c);
        }
      };
      walk(this);
      return out;
    }
    querySelector(sel) {
      return this.querySelectorAll(sel)[0] || null;
    }
    getElementById(id) {
      return this.querySelectorAll('*').find((el) => el.id === id) || null;
    }
    getBoundingClientRect() {
      const r = this._rect;
      return { left: r.left, top: r.top, right: r.left + r.width, bottom: r.top + r.height, width: r.width, height: r.height };
    }
    scrollIntoView() {}
    focus() { if (this.ownerDocument) this.ownerDocument.activeElement = this; }
    click() {
      if (this.ownerDocument) this.ownerDocument.activeElement = this;
      this.dispatchEvent({ type: 'click', target: this });
    }
    addEventListener(type, fn) {
      if (!this._listeners.has(type)) this._listeners.set(type, []);
      this._listeners.get(type).push(fn);
    }
    removeEventListener(type, fn) {
      const arr = this._listeners.get(type);
      if (arr) this._listeners.set(type, arr.filter((f) => f !== fn));
    }
    dispatchEvent(ev) {
      const list = this._listeners.get(ev?.type) || [];
      for (const fn of list) fn({ ...ev, target: ev?.target || this, stopPropagation() {}, preventDefault() {} });
      return true;
    }
    attachShadow() {
      const sr = new BaseElement('#shadow', this.ownerDocument);
      sr.host = this;
      sr.isConnected = true;
      this.shadowRoot = sr;
      return sr;
    }
  }

  class HTMLInputElement extends BaseElement {
    constructor(doc) {
      super('input', doc);
      this._value = '';
    }
    get value() { return this._value; }
    set value(v) { this._value = String(v ?? ''); }
  }
  class HTMLTextAreaElement extends BaseElement {
    constructor(doc) {
      super('textarea', doc);
      this._value = '';
    }
    get value() { return this._value; }
    set value(v) { this._value = String(v ?? ''); }
  }

  const mutationObservers = [];
  class FakeMutationObserver {
    constructor(cb) { this.cb = cb; this.targets = []; mutationObservers.push(this); }
    observe(target, opts) { this.targets.push({ target, opts }); }
    disconnect() { this.targets = []; }
  }

  const doc = {
    readyState: 'complete',
    activeElement: null,
    _notifyAttr(el, attr) {
      for (const mo of mutationObservers) {
        for (const t of mo.targets) {
          if (t.target === el && t.opts?.attributes && (!t.opts.attributeFilter || t.opts.attributeFilter.includes(attr))) {
            mo.cb([{ type: 'attributes', target: el, attributeName: attr }]);
          }
        }
      }
    },
    _notifyChildList(parent) {
      for (const mo of mutationObservers) {
        for (const t of mo.targets) {
          if ((t.target === parent || t.opts?.subtree) && t.opts?.childList) {
            mo.cb([{ type: 'childList', target: parent }]);
          }
        }
      }
    },
    createElement(tag) {
      const t = tag.toLowerCase();
      if (t === 'input') return new HTMLInputElement(doc);
      if (t === 'textarea') return new HTMLTextAreaElement(doc);
      return new BaseElement(t, doc);
    },
    createElementNS(_ns, tag) { return new BaseElement(tag, doc); },
    createTextNode(txt) { return { nodeType: 3, nodeValue: String(txt), parentElement: null }; },
    createTreeWalker(rootNode, _what, filter) {
      const nodes = [];
      const walk = (n) => {
        for (const c of n.childNodes || []) {
          if (c.nodeType === 3) {
            if (!filter || filter.acceptNode(c) === 1) nodes.push(c);
          } else if (c.nodeType === 1) {
            walk(c);
          }
        }
      };
      walk(rootNode);
      let idx = -1;
      return { nextNode: () => (++idx < nodes.length ? nodes[idx] : null) };
    },
    querySelectorAll(sel) { return this.documentElement.querySelectorAll(sel); },
    querySelector(sel) { return this.documentElement.querySelector(sel); },
    getElementById(id) { return this.documentElement.getElementById(id); },
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, []);
      docListeners.get(type).push(fn);
    },
  };
  doc.documentElement = new BaseElement('html', doc);
  doc.documentElement.isConnected = true;
  doc.body = new BaseElement('body', doc);
  doc.documentElement.appendChild(doc.body);
  doc.activeElement = doc.body;
  doc.location = { href: url };

  const win = {
    innerWidth: width,
    innerHeight: height,
    scrollX: 0,
    scrollY: 0,
    location: { href: url },
    document: doc,
    HTMLInputElement,
    HTMLTextAreaElement,
    MutationObserver: FakeMutationObserver,
    NodeFilter: { SHOW_TEXT: 4, FILTER_ACCEPT: 1, FILTER_REJECT: 2 },
    CSS: { escape: (s) => String(s).replace(/[^a-zA-Z0-9_-]/g, '\\$&') },
    WeakRef,
    getComputedStyle: (el) => el?._computed || { display: 'block', visibility: 'visible', opacity: '1', cursor: 'auto' },
    elementFromPoint: () => null,
    addEventListener(type, fn) {
      if (!windowListeners.has(type)) windowListeners.set(type, []);
      windowListeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      const arr = windowListeners.get(type);
      if (arr) windowListeners.set(type, arr.filter((f) => f !== fn));
    },
    dispatchWindowEvent(type, ev) {
      for (const fn of windowListeners.get(type) || []) fn(ev);
    },
    _windowListeners: windowListeners,
  };
  win.top = win;
  win.window = win;
  doc.defaultView = win;

  class FakeEvent { constructor(type, init = {}) { this.type = type; Object.assign(this, init); } }

  const sandbox = {
    ...win,
    globalThis: null,
    Event: FakeEvent,
    InputEvent: FakeEvent,
    KeyboardEvent: FakeEvent,
    MouseEvent: FakeEvent,
    PointerEvent: FakeEvent,
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    requestAnimationFrame: (cb) => setTimeout(() => cb(Date.now()), 16),
    cancelAnimationFrame: (id) => clearTimeout(id),
    console,
    chrome: {
      runtime: { sendMessage: async () => ({ ok: true }), onMessage: { addListener() {} } },
      storage: {
        sync: { get: async () => ({ locale: 'ko', theme: 'light', cornerLauncherEnabled: true }) },
        local: { get: async () => ({}), set: async () => {} },
        onChanged: { addListener() {} },
      },
    },
  };
  sandbox.globalThis = sandbox;
  sandbox.window = sandbox;
  return { sandbox, doc, win };
}

test('YogiPetRenderer v2.2 renders all 6 organic silhouettes, migrates dot->orb & legacy colors, tracks eyes & cleans up on destroy', () => {
  const { sandbox, doc } = createBrowserSandbox();
  vm.runInNewContext(fs.readFileSync(path.join(rootDir, 'extension/content/pet-renderer.js'), 'utf8'), sandbox);
  const R = sandbox.YogiPetRenderer;

  // All 6 Grok-Bot organic silhouettes supported and distinct
  const shapes = ['cursor', 'orb', 'clover', 'bean', 'squircle', 'dome'];
  const svgs = new Set();
  for (const shape of shapes) {
    const norm = R.normalizeCharacter({ shape, color: '#1b1a18', eyes: 'classic' }, { isProOrMax: false });
    assert.equal(norm.shape, shape, `Shape ${shape} must normalize cleanly`);
    const svg = R.buildCharacterSvg(norm, { size: 40, state: 'idle' });
    assert.match(svg, /<g[^>]*data-yogi-eyes/, `Shape ${shape} must wrap eyes in <g data-yogi-eyes>`);
    svgs.add(svg);
  }
  assert.equal(svgs.size, 6, 'All 6 shapes must render distinct SVG markup');

  // Legacy 'dot' -> 'orb' and legacy Free coat hex migrations
  assert.equal(R.normalizeCharacter({ shape: 'dot' }, { isProOrMax: false }).shape, 'orb');
  assert.equal(R.normalizeCharacter({ color: '#111110' }, { isProOrMax: false }).color, '#1b1a18');
  assert.equal(R.normalizeCharacter({ color: '#1084fe' }, { isProOrMax: false }).color, '#4080ff');
  assert.equal(R.normalizeCharacter({ color: '#00c853' }, { isProOrMax: false }).color, '#52c47c');

  // Eye contrast: bright coat uses dark-ink (#131211), dark coat uses #ffffff
  const brightSvg = R.buildCharacterSvg({ shape: 'orb', color: '#f59e0b', eyes: 'classic' }, { size: 32 });
  assert.match(brightSvg, /#131211/);
  const darkSvg = R.buildCharacterSvg({ shape: 'orb', color: '#1b1a18', eyes: 'classic' }, { size: 32 });
  assert.match(darkSvg, /#ffffff/i);

  // Interactive mountAvatar: eye-tracking mousemove + setGaze + destroy cleanup
  const container = doc.createElement('div');
  container._rect = { left: 100, top: 100, width: 42, height: 42 };
  doc.body.appendChild(container);

  const ctrl = R.mountAvatar(container, {
    character: { shape: 'clover', color: '#52c47c', eyes: 'classic' },
    size: 42,
    state: 'idle',
    interactive: true,
  });
  assert.ok(typeof ctrl.setGaze === 'function', 'mountAvatar must expose setGaze(nx, ny)');
  const listenersBeforeDestroy = sandbox._windowListeners.get('mousemove')?.length || 0;
  assert.ok(listenersBeforeDestroy >= 1, 'interactive: true must attach passive window mousemove listener');

  // Verify setGaze does not throw and updates living state cleanly
  ctrl.setGaze(0.8, -0.5);
  ctrl.setState('running');
  ctrl.destroy();
  const listenersAfterDestroy = sandbox._windowListeners.get('mousemove')?.length || 0;
  assert.equal(listenersAfterDestroy, listenersBeforeDestroy - 1, 'destroy() must remove mousemove listener');
});

test('Observer captures contenteditable="", plaintext-only, icon-only buttons, cursor:pointer, and prioritizes viewport/editable/dialog targets', () => {
  const { sandbox, doc } = createBrowserSandbox({ width: 1200, height: 800 });
  vm.runInNewContext(fs.readFileSync(path.join(rootDir, 'extension/content/observer.js'), 'utf8'), sandbox);
  const Observer = sandbox.YogiContent.Observer;

  // 1. Add 155 off-viewport (below fold, but within +560px visibility window) links first
  for (let i = 0; i < 155; i++) {
    const a = doc.createElement('a');
    a.setAttribute('href', `/item/${i}`);
    a.textContent = `Offscreen Link ${i}`;
    a._rect = { left: 20, top: 920 + (i % 5) * 40, width: 120, height: 24 };
    doc.body.appendChild(a);
  }

  // 2. Add critical in-viewport controls AFTER those 155 links
  const ceEmpty = doc.createElement('div');
  ceEmpty.setAttribute('contenteditable', '');
  ceEmpty.setAttribute('aria-label', '제목 입력');
  ceEmpty._rect = { left: 40, top: 60, width: 300, height: 36 };
  ceEmpty.textContent = '초안 본문';
  doc.body.appendChild(ceEmpty);

  const cePlain = doc.createElement('div');
  cePlain.setAttribute('contenteditable', 'plaintext-only');
  cePlain.setAttribute('aria-label', '메모 작성');
  cePlain._rect = { left: 40, top: 110, width: 300, height: 40 };
  cePlain.textContent = '메모 초안';
  doc.body.appendChild(cePlain);

  // Icon-only button (no text, no aria-label, just <svg>)
  const iconBtn = doc.createElement('button');
  iconBtn.type = 'button';
  iconBtn._rect = { left: 360, top: 60, width: 36, height: 36 };
  const svg = doc.createElement('svg');
  iconBtn.appendChild(svg);
  doc.body.appendChild(iconBtn);

  // cursor: pointer trigger
  const pointerDiv = doc.createElement('div');
  pointerDiv.textContent = '옵션 열기';
  pointerDiv._computed = { display: 'block', visibility: 'visible', opacity: '1', cursor: 'pointer' };
  pointerDiv._rect = { left: 410, top: 60, width: 90, height: 32 };
  doc.body.appendChild(pointerDiv);

  // Dialog button
  const dialog = doc.createElement('div');
  dialog.setAttribute('role', 'dialog');
  dialog._rect = { left: 200, top: 200, width: 400, height: 250 };
  const dlgBtn = doc.createElement('button');
  dlgBtn.textContent = '확인';
  dlgBtn._rect = { left: 300, top: 360, width: 100, height: 36 };
  dialog.appendChild(dlgBtn);
  doc.body.appendChild(dialog);

  // Focus cePlain
  cePlain.focus();

  const obs = Observer.observe();
  assert.ok(obs.elements.length <= 140, 'Must respect 140-element cap');

  const labels = obs.elements.map((e) => e.label);
  assert.ok(labels.includes('제목 입력'), 'Must capture [contenteditable=""] despite 155 preceding links');
  assert.ok(labels.includes('메모 작성'), 'Must capture [contenteditable="plaintext-only"]');
  assert.ok(labels.includes('확인'), 'Must prioritize dialog button');
  assert.ok(labels.includes('옵션 열기'), 'Must capture visible cursor:pointer trigger');

  const ceEmptyItem = obs.elements.find((e) => e.label === '제목 입력');
  const cePlainItem = obs.elements.find((e) => e.label === '메모 작성');
  const iconItem = obs.elements.find((e) => e.tag === 'button' && e.label !== '확인');
  assert.ok(iconItem, 'Must NOT drop icon-only <button><svg/></button>');
  assert.equal(ceEmptyItem.editable, true);
  assert.equal(ceEmptyItem.inViewport, true);
  assert.equal(ceEmptyItem.kind, 'contenteditable');
  assert.equal(cePlainItem.focused, true);

  // Draft text inside [contenteditable=""] / [contenteditable="plaintext-only"] must NOT pollute pageText
  assert.ok(!obs.pageText.includes('초안 본문'));
  assert.ok(!obs.pageText.includes('메모 초안'));

  // refMap invariant: getElement(ref) resolves exact DOM element
  assert.equal(Observer.getElement(cePlainItem.ref), cePlain);
  assert.equal(Observer.getElement(iconItem.ref), iconBtn);
});

test('Executor resolves wrapper div->input, never sets .value on div, escalates rich editors & failed native writes to CDP, and supports 5-step batch', async () => {
  const { sandbox, doc } = createBrowserSandbox();
  vm.runInNewContext(fs.readFileSync(path.join(rootDir, 'extension/content/observer.js'), 'utf8'), sandbox);
  // Minimal Overlay stub expected by Executor
  sandbox.YogiContent.Overlay = {
    moveCursor() {},
    highlightRect() {},
    pulseClick() {},
    showCaption() {},
    showAnnotation() {},
  };
  vm.runInNewContext(fs.readFileSync(path.join(rootDir, 'extension/content/executor.js'), 'utf8'), sandbox);
  const { Observer, Executor } = sandbox.YogiContent;

  // 1. Wrapper div with role="textbox" containing nested <input>
  const wrapperWithInput = doc.createElement('div');
  wrapperWithInput.setAttribute('role', 'textbox');
  wrapperWithInput.setAttribute('aria-label', '검색 래퍼');
  wrapperWithInput._rect = { left: 20, top: 20, width: 240, height: 38 };
  const innerInput = doc.createElement('input');
  innerInput.type = 'text';
  innerInput._rect = { left: 24, top: 24, width: 220, height: 30 };
  wrapperWithInput.appendChild(innerInput);
  doc.body.appendChild(wrapperWithInput);

  // 2. Wrapper div with role="button" and NO editable descendant
  const nonEditableDiv = doc.createElement('div');
  nonEditableDiv.setAttribute('role', 'button');
  nonEditableDiv.textContent = '가짜 입력 래퍼';
  nonEditableDiv._rect = { left: 20, top: 80, width: 200, height: 36 };
  doc.body.appendChild(nonEditableDiv);

  // 3. Contenteditable plaintext-only
  const cePlain = doc.createElement('div');
  cePlain.setAttribute('contenteditable', 'plaintext-only');
  cePlain.setAttribute('aria-label', '리치 입력');
  cePlain._rect = { left: 20, top: 140, width: 260, height: 60 };
  doc.body.appendChild(cePlain);

  // 4. Native input whose value resets on write (simulating hostile React controlled input)
  const resetInput = doc.createElement('input');
  resetInput.type = 'text';
  resetInput.setAttribute('aria-label', '제어된 입력');
  resetInput._rect = { left: 20, top: 220, width: 220, height: 34 };
  Object.defineProperty(resetInput, 'value', {
    get() { return ''; },
    set() { /* ignores programmatic write */ },
  });
  doc.body.appendChild(resetInput);

  // 5. Normal input
  const normalInput = doc.createElement('input');
  normalInput.type = 'text';
  normalInput.setAttribute('aria-label', '일반 입력');
  normalInput._rect = { left: 20, top: 270, width: 220, height: 34 };
  doc.body.appendChild(normalInput);

  const obs = Observer.observe();
  const wrapperRef = obs.elements.find((e) => e.label === '검색 래퍼').ref;
  const nonEdRef = obs.elements.find((e) => e.label === '가짜 입력 래퍼').ref;
  const ceRef = obs.elements.find((e) => e.label === '리치 입력').ref;
  const resetRef = obs.elements.find((e) => e.label === '제어된 입력').ref;
  const normalRef = obs.elements.find((e) => e.label === '일반 입력').ref;

  // (1) Wrapper -> inner <input>
  const res1 = await Executor.execute({ tool: 'type', args: { ref: wrapperRef, text: '고래 인형' } });
  assert.equal(res1.outcome, 'changed');
  assert.equal(innerInput.value, '고래 인형');
  assert.equal(Object.prototype.hasOwnProperty.call(wrapperWithInput, 'value'), false, 'Must NEVER assign .value on wrapper <div>');

  // (2) Non-editable div -> escalates to CDP without setting .value expando
  const res2 = await Executor.execute({ tool: 'type', args: { ref: nonEdRef, text: '테스트' } });
  assert.equal(res2.needsCdp, true);
  assert.equal(res2.cdpTool, 'type');
  assert.equal(Object.prototype.hasOwnProperty.call(nonEditableDiv, 'value'), false, 'Must NEVER assign .value on non-editable <div>');

  // (3) contenteditable="plaintext-only" -> escalates to CDP typing cleanly
  const res3 = await Executor.execute({ tool: 'type', args: { ref: ceRef, text: '안녕하세요' } });
  assert.equal(res3.needsCdp, true);
  assert.equal(res3.cdpTool, 'type');
  assert.equal(res3.detail, 'rich_editor_cdp');

  // (4) Failed native readback -> escalates immediately to CDP typing
  const res4 = await Executor.execute({ tool: 'type', args: { ref: resetRef, text: '리액트' } });
  assert.equal(res4.needsCdp, true);
  assert.equal(res4.cdpTool, 'type');
  assert.equal(res4.detail, 'type_verify_failed_cdp');

  // (5) 5-step batch_actions executes all 5 steps and returns remainingSteps on mid-batch CDP
  const batch5 = await Executor.execute({
    tool: 'batch_actions',
    args: {
      reason: '5단계 연속 실행',
      steps: [
        { tool: 'highlight', ref: normalRef },
        { tool: 'type', ref: normalRef, text: '다섯번째' },
        { tool: 'highlight', ref: wrapperRef },
        { tool: 'highlight', ref: ceRef },
        { tool: 'highlight', ref: nonEdRef },
      ],
    },
  });
  assert.equal(batch5.outcome, 'changed');
  assert.match(batch5.detail, /^batch\(5\):/);
  assert.equal(normalInput.value, '다섯번째');

  const midCdpBatch = await Executor.execute({
    tool: 'batch_actions',
    args: {
      steps: [
        { tool: 'highlight', ref: normalRef },
        { tool: 'type', ref: ceRef, text: '중간 CDP' },
        { tool: 'highlight', ref: wrapperRef },
      ],
    },
  });
  assert.equal(midCdpBatch.needsCdp, true);
  assert.equal(midCdpBatch.remainingSteps?.length, 1);
  assert.equal(midCdpBatch.remainingSteps[0].ref, wrapperRef);

  // verifyField check
  assert.equal(Executor.verifyField({ ref: normalRef, text: '다섯번째', clearFirst: true }).verified, true);
  cePlain.textContent = '안녕하세요';
  assert.equal(Executor.verifyField({ ref: ceRef, text: '안녕하세요', clearFirst: true }).verified, true);
});

test('Corner Launcher mounts frameless 48x48 living corner pet with zero .pill border and syncs with driving/panel attributes', async () => {
  const { sandbox, doc } = createBrowserSandbox();
  vm.runInNewContext(fs.readFileSync(path.join(rootDir, 'extension/content/pet-renderer.js'), 'utf8'), sandbox);
  vm.runInNewContext(fs.readFileSync(path.join(rootDir, 'extension/content/corner-launcher.js'), 'utf8'), sandbox);
  await new Promise((r) => setTimeout(r, 30));

  const host = doc.getElementById('yogi-corner-launcher-host');
  assert.ok(host, 'Corner launcher host must mount');
  const sr = host.shadowRoot;
  assert.equal(sr.querySelector('.pill'), null, 'Frameless corner pet MUST NOT render legacy .pill element');
  const styleText = sr.children.find((c) => c.tagName === 'STYLE')?.textContent || '';
  assert.doesNotMatch(styleText, /\.pill\s*\{/, 'Corner launcher CSS must not contain bordered .pill style');

  const launcher = sr.querySelector('.launcher');
  assert.ok(launcher, 'Frameless .launcher hit area must exist');
  assert.ok(sr.querySelector('.pet-stage svg'), 'Living pet SVG must mount inside .pet-stage');
  assert.ok(sr.querySelector('.tooltip'), 'Hover-only .tooltip must exist');
  assert.ok(sr.querySelector('.hide-btn'), 'Hover-only .hide-btn must exist');
  assert.match(styleText, /width:\s*48px[\s\S]*height:\s*48px/);

  // Cross-milestone visibility protocol via #yogi-v2-shadow-host attributes
  const compHost = doc.createElement('div');
  compHost.id = 'yogi-v2-shadow-host';
  compHost.setAttribute('data-yogi-driving', 'false');
  compHost.setAttribute('data-yogi-panel-visible', 'false');
  doc.documentElement.appendChild(compHost);
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(launcher.dataset.hidden, 'false', 'Corner pet stays visible when driving=false and panelVisible=false');

  compHost.setAttribute('data-yogi-driving', 'true');
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(launcher.dataset.hidden, 'true', 'Corner pet hides when data-yogi-driving="true"');

  compHost.setAttribute('data-yogi-driving', 'false');
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(launcher.dataset.hidden, 'false', 'Corner pet reappears when data-yogi-driving="false"');

  compHost.setAttribute('data-yogi-panel-visible', 'true');
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(launcher.dataset.hidden, 'true', 'Corner pet hides when data-yogi-panel-visible="true"');
});

test('Regression: Executor ignores <label for> pointing to hidden/disabled <input> and YogiPetRenderer handles non-string color safely', async () => {
  const { sandbox, doc } = createBrowserSandbox();
  vm.runInNewContext(fs.readFileSync(path.join(rootDir, 'extension/content/pet-renderer.js'), 'utf8'), sandbox);
  vm.runInNewContext(fs.readFileSync(path.join(rootDir, 'extension/content/observer.js'), 'utf8'), sandbox);
  sandbox.YogiContent.Overlay = {
    moveCursor() {},
    highlightRect() {},
    pulseClick() {},
    showCaption() {},
    showAnnotation() {},
  };
  vm.runInNewContext(fs.readFileSync(path.join(rootDir, 'extension/content/executor.js'), 'utf8'), sandbox);
  const { YogiPetRenderer, YogiContent: { Observer, Executor } } = sandbox;

  // 1. Non-string array color must not throw TypeError in normalizeCharacter
  const normArr = YogiPetRenderer.normalizeCharacter({ color: ['#ff0000'] }, { isProOrMax: true });
  assert.equal(normArr.color, '#885cf5');

  // 2. <label for> pointing to hidden / display:none / disabled <input> must NOT mutate hidden input and false-positive 'changed'
  const lblHid = doc.createElement('label');
  lblHid.setAttribute('for', 'hid-token');
  lblHid.textContent = '숨김 토큰 라벨';
  lblHid._rect = { left: 20, top: 20, width: 160, height: 30 };
  doc.body.appendChild(lblHid);

  const hidInput = doc.createElement('input');
  hidInput.id = 'hid-token';
  hidInput.type = 'hidden';
  hidInput._rect = { left: 0, top: 0, width: 0, height: 0 };
  doc.body.appendChild(hidInput);

  const lblDisp = doc.createElement('label');
  lblDisp.setAttribute('for', 'disp-none-inp');
  lblDisp.textContent = '숨겨진 입력 라벨';
  lblDisp._rect = { left: 20, top: 60, width: 160, height: 30 };
  doc.body.appendChild(lblDisp);

  const dispInput = doc.createElement('input');
  dispInput.id = 'disp-none-inp';
  dispInput.type = 'text';
  dispInput._computed = { display: 'none', visibility: 'visible', opacity: '1', cursor: 'auto' };
  dispInput._rect = { left: 0, top: 0, width: 0, height: 0 };
  doc.body.appendChild(dispInput);

  const lblDis = doc.createElement('label');
  lblDis.setAttribute('for', 'disabled-inp');
  lblDis.textContent = '비활성 라벨';
  lblDis._rect = { left: 20, top: 100, width: 160, height: 30 };
  doc.body.appendChild(lblDis);

  const disInput = doc.createElement('input');
  disInput.id = 'disabled-inp';
  disInput.type = 'text';
  disInput.disabled = true;
  disInput._rect = { left: 20, top: 135, width: 160, height: 30 };
  doc.body.appendChild(disInput);

  const obs = Observer.observe();
  const refHid = obs.elements.find((e) => e.label === '숨김 토큰 라벨').ref;
  const refDisp = obs.elements.find((e) => e.label === '숨겨진 입력 라벨').ref;
  const refDis = obs.elements.find((e) => e.label === '비활성 라벨').ref;

  const r1 = await Executor.execute({ tool: 'type', args: { ref: refHid, text: 'hello' } });
  assert.notEqual(r1.outcome, 'changed', 'Must NOT write to type="hidden" input via <label for>');
  assert.equal(hidInput.value, '');

  const r2 = await Executor.execute({ tool: 'type', args: { ref: refDisp, text: 'hello' } });
  assert.notEqual(r2.outcome, 'changed', 'Must NOT write to display:none input via <label for>');
  assert.equal(dispInput.value, '');

  const r3 = await Executor.execute({ tool: 'type', args: { ref: refDis, text: 'hello' } });
  assert.notEqual(r3.outcome, 'changed', 'Must NOT write to disabled input via <label for>');
  assert.equal(disInput.value, '');
});

test('Regression: background toggle-voice triple-tap race must not close newer voice session offscreen doc', async () => {
  const prevChrome = globalThis.chrome;
  const prevFetch = globalThis.fetch;
  let commandListener = null;
  let messageListener = null;
  let offscreenCloses = 0;
  let createCount = 0;
  let create1Resolve = null;
  let create3Resolve = null;

  globalThis.chrome = {
    runtime: {
      getURL: (p) => `chrome-extension://test/${p}`,
      getContexts: async () => [],
      sendMessage: async () => ({ ok: true }),
      onStartup: { addListener() {} },
      onInstalled: { addListener() {} },
      onMessage: { addListener(fn) { messageListener = fn; } },
      openOptionsPage() {},
    },
    sidePanel: { setPanelBehavior: async () => {}, open: async () => {} },
    scripting: {
      registerContentScripts: async () => {},
      unregisterContentScripts: async () => {},
      getRegisteredContentScripts: async () => [],
    },
    permissions: { contains: async () => false, onAdded: { addListener() {} }, onRemoved: { addListener() {} } },
    storage: {
      local: {
        get: async () => ({
          yogiV2Session: {
            origin: globalThis.YogiAccountConfig?.supabaseUrl || 'https://zozcmydtvlqinyvevigs.supabase.co',
            userId: '11111111-1111-4111-8111-111111111111',
            email: 'a@b.com',
            accessToken: 'tok_123',
            refreshToken: 'ref_123',
            expiresAt: Date.now() + 3600_000,
          },
        }),
        set: async () => {},
        remove: async () => {},
      },
      sync: { get: async () => ({ locale: 'ko', voiceStyle: 'gentle' }), set: async () => {} },
      session: { get: async () => ({}), set: async () => {} },
    },
    i18n: { getUILanguage: () => 'ko' },
    commands: { onCommand: { addListener(fn) { commandListener = fn; } } },
    offscreen: {
      createDocument: async () => {
        createCount += 1;
        if (createCount === 1) return new Promise((r) => { create1Resolve = r; });
        return new Promise((r) => { create3Resolve = r; });
      },
      closeDocument: async () => { offscreenCloses += 1; },
    },
    tabs: {
      get: async (id) => ({ id, windowId: 1, url: 'https://example.com/', title: 'Example', active: true }),
      query: async () => [{ id: 20, windowId: 1, url: 'https://example.com/', title: 'Example', active: true }],
      sendMessage: async () => ({ ok: true }),
      onCreated: { addListener() {} },
      onUpdated: { addListener() {}, removeListener() {} },
      onRemoved: { addListener() {} },
    },
    webNavigation: { onCompleted: { addListener() {} }, onHistoryStateUpdated: { addListener() {} } },
  };
  globalThis.fetch = async () => Response.json({
    clientSecret: 'ek_123',
    model: 'gpt-realtime-2.1-mini',
    voice: 'marin',
    webrtcUrl: 'https://api.openai.com/v1/realtime/calls',
  });

  try {
    await import('../../extension/background/index.js');
    const tick = (ms = 20) => new Promise((r) => setTimeout(r, ms));
    const callMsg = (msg) => new Promise((resolve) => messageListener(msg, {}, resolve));

    commandListener('toggle-voice', { id: 20, windowId: 1, url: 'https://example.com/' });
    await tick();
    commandListener('toggle-voice', { id: 20, windowId: 1, url: 'https://example.com/' });
    commandListener('toggle-voice', { id: 20, windowId: 1, url: 'https://example.com/' });
    await tick();

    const closesBeforeLateResolve = offscreenCloses;
    create1Resolve?.();
    await tick();
    assert.equal(
      offscreenCloses,
      closesBeforeLateResolve,
      'Cancelled older startVoiceSessionForTab MUST NOT close offscreen doc while newer session is active'
    );
    create3Resolve?.();
    await tick();
    const stateRes = await callMsg({ type: 'YOGI_GET_VOICE_STATE' });
    assert.equal(stateRes.data.state, 'listening');
  } finally {
    globalThis.chrome = prevChrome;
    globalThis.fetch = prevFetch;
  }
});

test('Regression: Executor rejects non-text <input type="checkbox"> label target and skips hidden honeypot inside wrapper <div>', async () => {
  const { sandbox, doc } = createBrowserSandbox();
  vm.runInNewContext(fs.readFileSync(path.join(rootDir, 'extension/content/observer.js'), 'utf8'), sandbox);
  sandbox.YogiContent.Overlay = {
    moveCursor() {},
    highlightRect() {},
    pulseClick() {},
    showCaption() {},
    showAnnotation() {},
  };
  vm.runInNewContext(fs.readFileSync(path.join(rootDir, 'extension/content/executor.js'), 'utf8'), sandbox);
  const { YogiContent: { Observer, Executor } } = sandbox;

  const cbLbl = doc.createElement('label');
  cbLbl.setAttribute('for', 'agree-cb');
  cbLbl.textContent = '약관 동의';
  cbLbl._rect = { left: 20, top: 20, width: 120, height: 24 };
  doc.body.appendChild(cbLbl);

  const cb = doc.createElement('input');
  cb.id = 'agree-cb';
  cb.type = 'checkbox';
  cb._rect = { left: 150, top: 20, width: 18, height: 18 };
  doc.body.appendChild(cb);

  const wrap = doc.createElement('div');
  wrap.setAttribute('role', 'search');
  wrap.tabIndex = 0;
  wrap._rect = { left: 20, top: 80, width: 260, height: 42 };
  wrap._computed = { display: 'flex', visibility: 'visible', opacity: '1', cursor: 'pointer' };

  const honeypot = doc.createElement('input');
  honeypot.type = 'text';
  honeypot._computed = { display: 'none', visibility: 'visible', opacity: '1', cursor: 'auto' };
  honeypot._rect = { left: 0, top: 0, width: 0, height: 0 };

  const realInput = doc.createElement('input');
  realInput.type = 'text';
  realInput.setAttribute('placeholder', '검색');
  realInput._rect = { left: 24, top: 84, width: 240, height: 32 };

  wrap.appendChild(honeypot);
  wrap.appendChild(realInput);
  doc.body.appendChild(wrap);

  const obs = Observer.observe();
  const cbRef = obs.elements.find((e) => e.label === '약관 동의').ref;
  const wrapRef = obs.elements.find((e) => e.tag === 'div' && e.rect[1] === 80)?.ref;

  const rCb = await Executor.execute({ tool: 'type', args: { ref: cbRef, text: 'hello' } });
  assert.notEqual(rCb.outcome, 'changed', 'Must NOT treat checkbox as text input');
  assert.equal(cb.value, '');

  if (wrapRef) {
    const rWrap = await Executor.execute({ tool: 'type', args: { ref: wrapRef, text: '고래', submit: false } });
    assert.equal(rWrap.outcome, 'changed');
    assert.equal(honeypot.value, '');
    assert.equal(realInput.value, '고래');
  }

  // Verify whitespace-collapsed match in verifyField
  const ce = doc.createElement('div');
  ce.setAttribute('contenteditable', 'true');
  ce.textContent = '첫째 줄   둘째 줄';
  ce._rect = { left: 20, top: 150, width: 240, height: 60 };
  doc.body.appendChild(ce);
  const obs2 = Observer.observe();
  const ceRef = obs2.elements.find((e) => e.kind === 'contenteditable').ref;
  assert.equal(Executor.verifyField({ ref: ceRef, text: '첫째 줄 둘째 줄', clearFirst: true }).verified, true);
});

test('Regression: late OFFSCREEN_VOICE_CONNECT completion after OFFSCREEN_VOICE_STATE error must not clobber error state with idle', async () => {
  const prevChrome = globalThis.chrome;
  const prevFetch = globalThis.fetch;
  let messageListener = null;
  let connectResolve = null;

  globalThis.chrome = {
    runtime: {
      getURL: (p) => `chrome-extension://test/${p}`,
      getContexts: async () => [],
      sendMessage: async (msg) => {
        if (msg?.target === 'offscreen' && msg?.type === 'OFFSCREEN_VOICE_CONNECT') {
          return new Promise((r) => { connectResolve = r; });
        }
        return { ok: true };
      },
      onStartup: { addListener() {} },
      onInstalled: { addListener() {} },
      onMessage: { addListener(fn) { messageListener = fn; } },
      openOptionsPage() {},
    },
    sidePanel: { setPanelBehavior: async () => {}, open: async () => {} },
    scripting: { registerContentScripts: async () => {}, unregisterContentScripts: async () => {}, getRegisteredContentScripts: async () => [] },
    permissions: { contains: async () => false, onAdded: { addListener() {} }, onRemoved: { addListener() {} } },
    storage: {
      local: {
        get: async () => ({
          yogiV2Session: {
            origin: globalThis.YogiAccountConfig?.supabaseUrl || 'https://zozcmydtvlqinyvevigs.supabase.co',
            userId: '11111111-1111-4111-8111-111111111111',
            email: 'a@b.com',
            accessToken: 'tok_123',
            refreshToken: 'ref_123',
            expiresAt: Date.now() + 3600_000,
          },
        }),
        set: async () => {},
        remove: async () => {},
      },
      sync: { get: async () => ({ locale: 'ko', voiceStyle: 'gentle' }), set: async () => {} },
      session: { get: async () => ({}), set: async () => {} },
    },
    i18n: { getUILanguage: () => 'ko' },
    commands: { onCommand: { addListener() {} } },
    offscreen: { createDocument: async () => {}, closeDocument: async () => {} },
    tabs: {
      get: async (id) => ({ id, windowId: 1, url: 'https://example.com/', title: 'Example', active: true }),
      query: async () => [{ id: 30, windowId: 1, url: 'https://example.com/', title: 'Example', active: true }],
      sendMessage: async () => ({ ok: true }),
      onCreated: { addListener() {} },
      onUpdated: { addListener() {}, removeListener() {} },
      onRemoved: { addListener() {} },
    },
    webNavigation: { onCompleted: { addListener() {} }, onHistoryStateUpdated: { addListener() {} } },
  };
  globalThis.fetch = async () => Response.json({
    clientSecret: 'ek_123',
    model: 'gpt-realtime-2.1-mini',
    voice: 'marin',
    webrtcUrl: 'https://api.openai.com/v1/realtime/calls',
  });

  const events = [];
  const origSend = globalThis.chrome.runtime.sendMessage;
  globalThis.chrome.runtime.sendMessage = async (msg) => {
    if (msg?.type === 'YOGI_VOICE_EVENT') events.push(msg);
    return origSend(msg);
  };

  try {
    // Bust ESM module cache via query string so our fresh mock listeners register
    await import(`../../extension/background/index.js?v=${Date.now()}`);
    const tick = (ms = 20) => new Promise((r) => setTimeout(r, ms));
    const callMsg = (msg) => new Promise((resolve) => messageListener(msg, {}, resolve));

    const startPromise = callMsg({ type: 'YOGI_VOICE_START', tabId: 30 });
    await tick();
    await callMsg({ type: 'OFFSCREEN_VOICE_STATE', state: 'error', error: 'Mic blocked' });
    connectResolve?.({ ok: true });
    await startPromise;
    await tick();

    assert.equal(events.at(-1)?.state, 'error', 'Last voice event must remain error, never clobbered by idle');
    const stateRes = await callMsg({ type: 'YOGI_GET_VOICE_STATE' });
    assert.equal(stateRes.data.error, 'Mic blocked');
  } finally {
    globalThis.chrome = prevChrome;
    globalThis.fetch = prevFetch;
  }
});
