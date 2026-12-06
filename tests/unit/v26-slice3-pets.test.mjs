import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '../..');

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
    local.writeUInt16LE(8, 8);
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
    cd.writeUInt16LE(8, 10);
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

function makeFakeFile({ name, type = '', bytes = Buffer.from([1, 2, 3, 4]), size = null }) {
  const buf = Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes);
  return {
    name,
    type,
    size: size ?? buf.byteLength,
    async arrayBuffer() {
      return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
    },
    async text() {
      return buf.toString('utf8');
    },
  };
}

function createStorageArea(seed = {}, { failOnSet = false } = {}) {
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
      if (failOnSet) throw new Error('QUOTA_BYTES quota exceeded');
      Object.assign(store, patch);
    },
    async remove(keys) {
      for (const k of Array.isArray(keys) ? keys : [keys]) delete store[k];
    },
  };
}

function createMiniDomSandbox({ reducedMotion = false, dpr = 2, drawLog = [], bitmapFactory = null, chrome = null } = {}) {
  const windowListeners = new Map();
  const docListeners = new Map();

  function matchesSingle(el, sel) {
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
        if (!m || !(el.className || '').split(/\s+/).includes(m[1])) return false;
        rest = rest.slice(m[0].length);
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

  function matchesSelector(el, sel) {
    if (!el || el.nodeType !== 1) return false;
    const s = sel.trim();
    if (!s) return false;
    if (s.includes(',')) return s.split(',').some((p) => matchesSelector(el, p));
    const parts = s.split(/\s+/).filter(Boolean);
    if (parts.length === 1) return matchesSingle(el, parts[0]);
    if (!matchesSingle(el, parts[parts.length - 1])) return false;
    let cur = el.parentElement;
    for (let i = parts.length - 2; i >= 0; i -= 1) {
      while (cur && !matchesSingle(cur, parts[i])) cur = cur.parentElement;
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
          node.setAttribute(am[1], am[2] ?? am[3] ?? am[4] ?? '');
        }
        stack[stack.length - 1].appendChild(node);
        if (!selfClose) stack.push(node);
      } else if (m[5]) {
        const top = stack[stack.length - 1];
        if (top.tagName === 'STYLE') {
          top._textContent += m[5];
        } else {
          top.appendChild(ownerDoc.createTextNode(m[5]));
        }
      }
    }
  }

  class SimEl {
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
      this.style = { cssText: '', props: {}, setProperty(k, v) { this.props[k] = String(v); } };
      this._listeners = new Map();
      this._innerHTML = '';
      this._textContent = '';
      this.value = '';
      this.files = [];
      this.hidden = false;
      this.disabled = false;
      this.shadowRoot = null;
      this.width = 0;
      this.height = 0;
      this.classList = {
        add: (...names) => {
          const cur = new Set((this.className || '').split(/\s+/).filter(Boolean));
          names.forEach((n) => cur.add(n));
          this.className = [...cur].join(' ');
        },
        remove: (...names) => {
          const cur = new Set((this.className || '').split(/\s+/).filter(Boolean));
          names.forEach((n) => cur.delete(n));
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
    get textContent() {
      if (this.childNodes.length === 0) return this._textContent;
      return this.childNodes.map((c) => (c.nodeType === 3 ? c.nodeValue : c.textContent)).join('');
    }
    set textContent(v) {
      this._textContent = String(v ?? '');
      this.childNodes = this._textContent ? [{ nodeType: 3, nodeValue: this._textContent, parentElement: this }] : [];
      this.children = [];
    }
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
    }
    getAttribute(k) { return Object.prototype.hasOwnProperty.call(this.attrs, k) ? this.attrs[k] : null; }
    hasAttribute(k) { return Object.prototype.hasOwnProperty.call(this.attrs, k); }
    removeAttribute(k) {
      delete this.attrs[k];
      if (k.startsWith('data-')) {
        const camel = k.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
        delete this.dataset[camel];
      }
    }
    append(...nodes) { nodes.forEach((n) => this.appendChild(n)); }
    appendChild(child) {
      if (!child || typeof child === 'string') return child;
      child.parentElement = this;
      child.parentNode = this;
      if (child.nodeType === 1) this.children.push(child);
      this.childNodes.push(child);
      return child;
    }
    contains(other) {
      let cur = other;
      while (cur) {
        if (cur === this) return true;
        cur = cur.parentNode;
      }
      return false;
    }
    closest(sel) {
      let cur = this;
      while (cur && cur.nodeType === 1) {
        if (matchesSelector(cur, sel)) return cur;
        cur = cur.parentElement;
      }
      return null;
    }
    querySelectorAll(sel) {
      const out = [];
      const walk = (node) => {
        for (const c of node.children || []) {
          if (matchesSelector(c, sel)) out.push(c);
          walk(c);
        }
      };
      walk(this);
      return out;
    }
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
    getElementById(id) { return this.querySelectorAll('*').find((el) => el.id === id) || null; }
    addEventListener(type, fn, opts) {
      if (!this._listeners.has(type)) this._listeners.set(type, []);
      this._listeners.get(type).push({ fn, once: Boolean(opts?.once) });
    }
    removeEventListener(type, fn) {
      const arr = this._listeners.get(type);
      if (arr) this._listeners.set(type, arr.filter((item) => item.fn !== fn));
    }
    async dispatchEvent(ev) {
      const list = [...(this._listeners.get(ev?.type) || [])];
      const eventObj = {
        ...ev,
        target: ev?.target || this,
        currentTarget: this,
        defaultPrevented: false,
        preventDefault() { this.defaultPrevented = true; },
        stopPropagation() {},
      };
      for (const item of list) {
        if (item.once) this.removeEventListener(ev.type, item.fn);
        await item.fn(eventObj);
      }
      return eventObj;
    }
    click() {
      return this.dispatchEvent({ type: 'click', target: this });
    }
    attachShadow() {
      const sr = new SimEl('#shadow', this.ownerDocument);
      sr.host = this;
      this.shadowRoot = sr;
      return sr;
    }
  }

  const doc = {
    readyState: 'complete',
    createElement(tag) {
      const el = new SimEl(tag, doc);
      if (tag.toLowerCase() === 'canvas') {
        el.getContext = () => ({
          imageSmoothingEnabled: true,
          clearRect(...args) { drawLog.push({ op: 'clearRect', canvas: el, args }); },
          drawImage(...args) { drawLog.push({ op: 'drawImage', canvas: el, args }); },
          getImageData(x, y, w, h) {
            if (el._imageDataProvider) return el._imageDataProvider(x, y, w, h);
            return { width: w, height: h, data: new Uint8ClampedArray(w * h * 4) };
          },
        });
      }
      return el;
    },
    createTextNode(txt) { return { nodeType: 3, nodeValue: String(txt), parentElement: null }; },
    querySelector: (sel) => doc.documentElement.querySelector(sel),
    querySelectorAll: (sel) => doc.documentElement.querySelectorAll(sel),
    getElementById: (id) => doc.documentElement.getElementById(id),
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, []);
      docListeners.get(type).push(fn);
    },
  };
  doc.documentElement = new SimEl('html', doc);
  doc.body = new SimEl('body', doc);
  doc.documentElement.appendChild(doc.body);

  let reducedMotionFlag = reducedMotion;

  const sandbox = {
    document: doc,
    devicePixelRatio: dpr,
    innerWidth: 1280,
    innerHeight: 800,
    MutationObserver: class { observe() {} disconnect() {} },
    Blob,
    atob,
    btoa,
    TextDecoder,
    DecompressionStream,
    URL,
    Promise,
    Map,
    Set,
    Array,
    Object,
    JSON,
    Math,
    Date,
    Number,
    String,
    Boolean,
    Uint8Array,
    Uint8ClampedArray,
    DataView,
    Error,
    console,
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    matchMedia: (query) => ({
      matches: query.includes('prefers-reduced-motion') ? reducedMotionFlag : false,
      addEventListener() {},
    }),
    addEventListener(type, fn) {
      if (!windowListeners.has(type)) windowListeners.set(type, []);
      windowListeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      const arr = windowListeners.get(type);
      if (arr) windowListeners.set(type, arr.filter((f) => f !== fn));
    },
    chrome: chrome || {
      runtime: { sendMessage: async () => ({ ok: true }), onMessage: { addListener() {} } },
      storage: {
        sync: createStorageArea({ locale: 'ko', theme: 'light', cornerLauncherEnabled: true }),
        local: createStorageArea({}),
        session: createStorageArea({}),
        onChanged: { addListener() {} },
      },
    },
  };
  if (bitmapFactory) {
    sandbox.createImageBitmap = bitmapFactory;
  }
  sandbox.window = sandbox;
  sandbox.top = sandbox;
  sandbox.globalThis = sandbox;

  return {
    sandbox,
    doc,
    setReducedMotion(val) { reducedMotionFlag = Boolean(val); },
  };
}

test('v2.6 Slice 3 pet-loader: official ChatGPT Pets v2 row/duration map and schema variants', () => {
  const { sandbox } = createMiniDomSandbox();
  vm.runInNewContext(fs.readFileSync(path.join(rootDir, 'extension/ui/pet-loader.js'), 'utf8'), sandbox);
  const L = sandbox.YogiPetLoader;

  assert.deepEqual(
    { row: L.DEFAULT_STATE_ROWS.idle.row, frames: L.DEFAULT_STATE_ROWS.idle.frames, durations: [...L.DEFAULT_STATE_ROWS.idle.durations] },
    { row: 0, frames: 6, durations: [280, 110, 110, 140, 140, 320] }
  );
  assert.deepEqual(
    { row: L.DEFAULT_STATE_ROWS.running.row, frames: L.DEFAULT_STATE_ROWS.running.frames, durations: [...L.DEFAULT_STATE_ROWS.running.durations] },
    { row: 7, frames: 6, durations: [120, 120, 120, 120, 120, 220] }
  );
  assert.deepEqual(
    { row: L.DEFAULT_STATE_ROWS.waiting.row, frames: L.DEFAULT_STATE_ROWS.waiting.frames, durations: [...L.DEFAULT_STATE_ROWS.waiting.durations] },
    { row: 6, frames: 6, durations: [150, 150, 150, 150, 150, 260] }
  );
  assert.deepEqual(
    { row: L.DEFAULT_STATE_ROWS.failed.row, frames: L.DEFAULT_STATE_ROWS.failed.frames, durations: [...L.DEFAULT_STATE_ROWS.failed.durations] },
    { row: 5, frames: 8, durations: [140, 140, 140, 140, 140, 140, 140, 240] }
  );
  assert.deepEqual(
    { row: L.DEFAULT_STATE_ROWS.review.row, frames: L.DEFAULT_STATE_ROWS.review.frames, durations: [...L.DEFAULT_STATE_ROWS.review.durations] },
    { row: 8, frames: 6, durations: [150, 150, 150, 150, 150, 280] }
  );

  // Empty v2 pet.json uses full official v2 row & duration map
  const v2Default = L.parsePetJson(JSON.stringify({ name: 'Unicorn Gundam', spriteVersionNumber: 2 }), 'data:image/webp;base64,AA==');
  assert.equal(v2Default.spriteVersionNumber, 2);
  assert.equal(v2Default.states.idle.row, 0);
  assert.equal(v2Default.states.idle.frames, 6);
  assert.deepEqual([...v2Default.states.idle.durations], [280, 110, 110, 140, 140, 320]);
  assert.equal(v2Default.states.running.row, 7);
  assert.equal(v2Default.states.running.frames, 6);
  assert.equal(v2Default.states.waiting.row, 6);
  assert.equal(v2Default.states.failed.row, 5);
  assert.equal(v2Default.states.failed.frames, 8);
  assert.equal(v2Default.states.review.row, 8);

  // Alternate v2 schema: atlas + columns + animations + frameDurations
  const altSchema = L.parsePetJson(JSON.stringify({
    id: 'robo-fox',
    name: 'Robo Fox',
    spriteVersionNumber: 2,
    atlas: { columns: 8, rows: 11, cellWidth: 160, cellHeight: 160 },
    animations: {
      idle: { row: 0, frames: 4, durations: [200, 100, 100, 240] },
      working: { row: 7, frameCount: 5, frameDurations: [90, 90, 90, 90, 180] },
    },
  }), 'data:image/png;base64,AA==');
  assert.equal(altSchema.grid.cols, 8);
  assert.equal(altSchema.grid.frameWidth, 160);
  assert.equal(altSchema.grid.frameHeight, 160);
  assert.equal(altSchema.states.idle.frames, 4);
  assert.deepEqual([...altSchema.states.idle.durations], [200, 100, 100, 240]);
  assert.equal(altSchema.states.running.row, 7);
  assert.equal(altSchema.states.running.frames, 5);
  assert.deepEqual([...altSchema.states.running.durations], [90, 90, 90, 90, 180]);
});

test('v2.6 Slice 3 pet-loader: broad formats, ZIP largest-image fallback, 12MB/20MB caps, standalone resize & structured error codes', async () => {
  const { sandbox } = createMiniDomSandbox();
  vm.runInNewContext(fs.readFileSync(path.join(rootDir, 'extension/ui/pet-loader.js'), 'utf8'), sandbox);
  const L = sandbox.YogiPetLoader;

  assert.equal(L.MAX_SINGLE_FILE_BYTES, 12 * 1024 * 1024);
  assert.equal(L.MAX_ZIP_BYTES, 20 * 1024 * 1024);

  // Broad standalone image formats accepted cleanly
  const cases = [
    ['cat.jpg', 'image/jpeg', 'data:image/jpeg;base64,'],
    ['dog.jpeg', '', 'data:image/jpeg;base64,'],
    ['photo.jfif', '', 'data:image/jpeg;base64,'],
    ['modern.avif', 'image/avif', 'data:image/avif;base64,'],
    ['pixel.bmp', 'image/bmp', 'data:image/bmp;base64,'],
    ['fav.ico', '', 'data:image/x-icon;base64,'],
    ['anim.gif', 'image/gif', 'data:image/gif;base64,'],
    ['vector.svg', 'image/svg+xml', 'data:image/svg+xml;base64,'],
    ['custom.bin', 'image/heic', 'data:image/heic;base64,'],
  ];
  for (const [name, type, prefix] of cases) {
    const pet = await L.parseUploadedFiles([makeFakeFile({ name, type })]);
    assert.equal(pet.mode, 'image', `Expected image mode for ${name}`);
    assert.ok(pet.dataUrl.startsWith(prefix), `Expected ${prefix} for ${name}, got ${pet.dataUrl.slice(0, 32)}`);
  }

  // ZIP without spritesheet.* picks largest image entry (e.g., .jpg over small .png) and ignores __MACOSX/._*
  const smallImg = Buffer.alloc(16, 1);
  const bigJpg = Buffer.alloc(512, 2);
  const zipLargest = buildTestZip([
    ['__MACOSX/._huge.png', Buffer.alloc(2048, 9)],
    ['pack/._hidden.jpg', Buffer.alloc(2048, 9)],
    ['pack/icon.png', smallImg],
    ['pack/unicorn-sheet.jpg', bigJpg],
  ]);
  const zipParsed = await L.parsePetZipBuffer(zipLargest, 'unicorn.codex-pet.zip');
  assert.equal(zipParsed.mode, 'spritesheet');
  assert.ok(zipParsed.dataUrl.startsWith('data:image/jpeg;base64,'), 'Must select largest supported image entry in ZIP');

  // Structured error codes
  await assert.rejects(() => L.parseUploadedFiles([]), (e) => e.code === 'invalid_format');
  await assert.rejects(() => L.parseUploadedFiles([makeFakeFile({ name: 'readme.txt', type: 'text/plain' })]), (e) => e.code === 'invalid_format');
  await assert.rejects(
    () => L.parseUploadedFiles([makeFakeFile({ name: 'huge.jpg', type: 'image/jpeg', size: 13 * 1024 * 1024 })]),
    (e) => e.code === 'too_large'
  );
  await assert.rejects(
    () => L.parseUploadedFiles([makeFakeFile({ name: 'huge.codex-pet.zip', size: 21 * 1024 * 1024 })]),
    (e) => e.code === 'too_large'
  );
  await assert.rejects(
    () => L.parsePetZipBuffer(Buffer.from('not-a-zip-at-all')),
    (e) => e.code === 'invalid_zip'
  );
  await assert.rejects(
    () => L.parsePetZipBuffer(buildTestZip([['pet.json', Buffer.from('{"name":"NoSprite"}')]])),
    (e) => e.code === 'missing_sprite'
  );
  assert.throws(() => L.parsePetJson('{bad json', 'data:image/png;base64,AA=='), (e) => e.code === 'invalid_json');
  assert.throws(() => L.parsePetJson('[]', 'data:image/png;base64,AA=='), (e) => e.code === 'invalid_json');

  // Standalone static image > 512x512 resizes to max 256x256 via canvas when browser APIs exist; GIF/SVG skipped
  let resizeDims = null;
  const resizeSandbox = createMiniDomSandbox({
    bitmapFactory: async () => ({ width: 1024, height: 512, close() {} }),
  }).sandbox;
  resizeSandbox.OffscreenCanvas = class {
    constructor(w, h) {
      this.width = w;
      this.height = h;
      resizeDims = { w, h };
    }
    getContext() {
      return { clearRect() {}, drawImage() {} };
    }
    async convertToBlob({ type }) {
      return new Blob([new Uint8Array([7, 8, 9])], { type: type || 'image/webp' });
    }
  };
  vm.runInNewContext(fs.readFileSync(path.join(rootDir, 'extension/ui/pet-loader.js'), 'utf8'), resizeSandbox);
  const resizedPet = await resizeSandbox.YogiPetLoader.parseUploadedFiles([makeFakeFile({ name: 'big.png', type: 'image/png' })]);
  assert.deepEqual(resizeDims, { w: 256, h: 128 }, '1024x512 standalone PNG should resize proportionally to 256x128');
  assert.ok(resizedPet.dataUrl.startsWith('data:image/webp;base64,'));

  resizeDims = null;
  await resizeSandbox.YogiPetLoader.parseUploadedFiles([makeFakeFile({ name: 'anim.gif', type: 'image/gif' })]);
  assert.equal(resizeDims, null, 'Animated GIF must not be flattened/resized');
  await resizeSandbox.YogiPetLoader.parseUploadedFiles([makeFakeFile({ name: 'logo.svg', type: 'image/svg+xml' })]);
  assert.equal(resizeDims, null, 'SVG must not be rasterized/resized');
});

test('v2.6 Slice 3 pet-loader: alpha blank-cell trimmer clamps trailing transparent columns accurately', () => {
  const { sandbox } = createMiniDomSandbox();
  vm.runInNewContext(fs.readFileSync(path.join(rootDir, 'extension/ui/pet-loader.js'), 'utf8'), sandbox);
  const L = sandbox.YogiPetLoader;

  // Build synthetic 8x11 grid where each cell is 4x4 pixels (sheet 32x44)
  const cols = 8;
  const rows = 11;
  const cellW = 4;
  const cellH = 4;
  const sheetW = cols * cellW;
  const sheetH = rows * cellH;
  const rgba = new Uint8ClampedArray(sheetW * sheetH * 4);

  const paintCell = (row, col, alpha) => {
    const x = col * cellW + 1;
    const y = row * cellH + 1;
    rgba[(y * sheetW + x) * 4 + 3] = alpha;
  };

  // Row 0 (idle): cols 0..5 opaque, col 6 faint noise (alpha=8 <= threshold), col 7 transparent (0)
  for (let c = 0; c < 6; c += 1) paintCell(0, c, 255);
  paintCell(0, 6, 8);
  // Row 7 (running): cols 0..3 opaque, cols 4..7 transparent
  for (let c = 0; c < 4; c += 1) paintCell(7, c, 200);
  // Row 5 (failed): all 8 cols opaque
  for (let c = 0; c < 8; c += 1) paintCell(5, c, 255);
  // Row 8 (review): completely transparent -> clamps to minimum 1 frame

  const states = {
    idle: { row: 0, frames: 8, fps: 6, durations: [280, 110, 110, 140, 140, 320, 100, 100] },
    running: { row: 7, frames: 8, fps: 8, durations: [120, 120, 120, 120, 120, 220, 100, 100] },
    failed: { row: 5, frames: 8, fps: 7, durations: [140, 140, 140, 140, 140, 140, 140, 240] },
    review: { row: 8, frames: 6, fps: 6, durations: [150, 150, 150, 150, 150, 280] },
  };

  const trimmed = L.trimStatesWithImageData(states, { cols, rows }, rgba, sheetW, sheetH, 8);
  assert.equal(trimmed.idle.frames, 6);
  assert.equal(trimmed.idle.durations.length, 6);
  assert.equal(trimmed.running.frames, 4);
  assert.equal(trimmed.running.durations.length, 4);
  assert.equal(trimmed.failed.frames, 8);
  assert.equal(trimmed.review.frames, 1, 'Completely blank row must clamp to minimum 1 frame');
  assert.equal(trimmed.review.durations.length, 1);
});

test('v2.6 Slice 3 pet-loader: savePetToStore / setActivePet / deleteStoredPet mirror storage, notify background & surface quota errors', async () => {
  const sent = [];
  const local = createStorageArea();
  const { sandbox } = createMiniDomSandbox({
    chrome: {
      storage: { local },
      runtime: { sendMessage: async (msg) => { sent.push(msg); return { ok: true }; } },
    },
  });
  vm.runInNewContext(fs.readFileSync(path.join(rootDir, 'extension/ui/pet-loader.js'), 'utf8'), sandbox);
  const L = sandbox.YogiPetLoader;

  const pet = { id: 'uni-1', name: 'Unicorn', mode: 'image', dataUrl: 'data:image/png;base64,AA==' };
  await L.savePetToStore(pet);
  assert.equal(local.store.yogiActiveCustomPet?.id, 'uni-1');
  assert.equal(sent.at(-1)?.type, 'YOGI_CUSTOM_PET_CHANGED');
  assert.equal(sent.at(-1)?.pet?.id, 'uni-1');

  await L.deleteStoredPet('uni-1');
  assert.equal(local.store.yogiActiveCustomPet, undefined);
  assert.equal(sent.at(-1)?.type, 'YOGI_CUSTOM_PET_CHANGED');
  assert.equal(sent.at(-1)?.pet, null);

  // Storage failure surfaces structured 'storage_failed' instead of silently swallowing
  const warnings = [];
  const failingLocal = createStorageArea({}, { failOnSet: true });
  const failEnv = createMiniDomSandbox({
    chrome: {
      storage: { local: failingLocal },
      runtime: { sendMessage: async () => ({ ok: true }) },
    },
  });
  failEnv.sandbox.console = { ...console, warn: (...args) => warnings.push(args) };
  vm.runInNewContext(fs.readFileSync(path.join(rootDir, 'extension/ui/pet-loader.js'), 'utf8'), failEnv.sandbox);
  await assert.rejects(
    () => failEnv.sandbox.YogiPetLoader.savePetToStore(pet),
    (e) => e.code === 'storage_failed'
  );
  assert.ok(warnings.length >= 1, 'Storage mirror failure must log a clean warning');
});

test('v2.6 Slice 3 pet-renderer: zero-flicker in-place setState preserves <canvas>, reuses ImageBitmap cache, repairs legacy sheets & respects reduced-motion', async () => {
  const drawLog = [];
  let decodeCalls = 0;
  const env = createMiniDomSandbox({
    dpr: 2,
    drawLog,
    bitmapFactory: async () => {
      decodeCalls += 1;
      return { width: 1536, height: 2288, close() {} };
    },
  });
  vm.runInNewContext(fs.readFileSync(path.join(rootDir, 'extension/content/pet-renderer.js'), 'utf8'), env.sandbox);
  const R = env.sandbox.YogiPetRenderer;

  const pet = {
    id: 'unicorn-gundam-chibi',
    name: 'Unicorn',
    mode: 'spritesheet',
    dataUrl: 'data:image/webp;base64,UklGRh4AAABXRUJQVlA4TBEAAAAvAAAAAAfQ//73v/+BiOh/AAA=',
    grid: { cols: 8, rows: 11, frameWidth: 192, frameHeight: 208 },
    fps: 6,
    statesTrimmed: true,
    states: {
      idle: { row: 0, frames: 6, fps: 6, durations: [50, 50, 50, 50, 50, 50] },
      running: { row: 7, frames: 6, fps: 8, durations: [50, 50, 50, 50, 50, 50] },
      waiting: { row: 6, frames: 6, fps: 6, durations: [50, 50, 50, 50, 50, 50] },
      failed: { row: 5, frames: 8, fps: 7, durations: [50, 50, 50, 50, 50, 50, 50, 50] },
      review: { row: 8, frames: 6, fps: 6, durations: [50, 50, 50, 50, 50, 50] },
    },
  };

  const container = env.doc.createElement('div');
  const ctrl = R.mountAvatar(container, {
    character: { useCustomPet: true, customPetId: pet.id },
    customPet: pet,
    size: 42,
    state: 'idle',
    isProOrMax: true,
    interactive: false,
  });

  await new Promise((r) => setTimeout(r, 20));
  const canvas1 = container.querySelector('canvas.yogi-pet-sprite-canvas');
  const living1 = container.querySelector('.yogi-pet-living');
  assert.ok(canvas1, 'Spritesheet must mount DPR-scaled <canvas>');
  assert.equal(container.querySelector('.yogi-pet-sprite'), null, 'Legacy CSS background-image <span> must not be used');
  assert.equal(decodeCalls, 1, 'ImageBitmap must be decoded once');
  assert.equal(canvas1.dataset.row, '0');
  assert.equal(canvas1.dataset.totalFrames, '6');

  // Switch state in-place: MUST preserve exact same <canvas> & livingWrap nodes (zero innerHTML teardown)
  ctrl.setState('running');
  assert.equal(container.querySelector('canvas.yogi-pet-sprite-canvas'), canvas1, 'setState(running) must preserve exact <canvas> node');
  assert.equal(container.querySelector('.yogi-pet-living'), living1, 'setState(running) must preserve exact livingWrap node');
  assert.equal(living1.dataset.petState, 'running');
  assert.equal(canvas1.dataset.row, '7');

  ctrl.setState('done');
  assert.equal(container.querySelector('canvas.yogi-pet-sprite-canvas'), canvas1, 'setState(done) must preserve exact <canvas> node');
  assert.equal(canvas1.dataset.row, '8');

  ctrl.setState('awaiting_approval');
  assert.equal(container.querySelector('canvas.yogi-pet-sprite-canvas'), canvas1);
  assert.equal(canvas1.dataset.row, '6');

  // Wait for multiple frames and verify NO column >= 6 is ever drawn on 6-frame row 6
  await new Promise((r) => setTimeout(r, 140));
  const row6Draws = drawLog.filter((d) => d.op === 'drawImage' && d.canvas === canvas1 && Math.round(d.args[2] / 208) === 6);
  assert.ok(row6Draws.length >= 2, 'Sprite animation must advance frames');
  for (const d of row6Draws) {
    const col = Math.round(d.args[1] / 192);
    assert.ok(col >= 0 && col < 6, `Blank column ${col} must never be rendered on 6-frame row`);
  }

  // Mounting a second avatar with the same pet reuses cached ImageBitmap (zero re-decode!)
  const container2 = env.doc.createElement('div');
  const ctrl2 = R.mountAvatar(container2, {
    character: { useCustomPet: true, customPetId: pet.id },
    customPet: pet,
    size: 72,
    state: 'idle',
    isProOrMax: true,
    interactive: false,
  });
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(decodeCalls, 1, 'Second mount for same pet must reuse module-level ImageBitmap cache');

  // Legacy v2.5.1 pet (wrong rows 0..4, frames: 8, no durations) auto-repairs to official v2 row map!
  const legacyPet = {
    id: 'legacy-unicorn',
    name: 'Legacy Unicorn',
    mode: 'spritesheet',
    dataUrl: 'data:image/png;base64,iVBORw0KGgo=',
    grid: { cols: 8, rows: 11, frameWidth: 192, frameHeight: 208 },
    fps: 8,
    states: {
      idle: { row: 0, frames: 8, fps: 8 },
      running: { row: 1, frames: 8, fps: 8 },
      waiting: { row: 2, frames: 8, fps: 8 },
      failed: { row: 3, frames: 8, fps: 8 },
      review: { row: 4, frames: 8, fps: 8 },
    },
  };
  const repaired = R.repairLegacySpriteStates(legacyPet, null);
  assert.equal(repaired.idle.row, 0);
  assert.equal(repaired.idle.frames, 6);
  assert.equal(repaired.running.row, 7);
  assert.equal(repaired.running.frames, 6);
  assert.equal(repaired.waiting.row, 6);
  assert.equal(repaired.failed.row, 5);
  assert.equal(repaired.failed.frames, 8);
  assert.equal(repaired.review.row, 8);

  // prefers-reduced-motion renders frame 0 without advancing frames
  env.setReducedMotion(true);
  const reducedContainer = env.doc.createElement('div');
  const ctrlReduced = R.mountAvatar(reducedContainer, {
    character: { useCustomPet: true, customPetId: pet.id },
    customPet: pet,
    size: 42,
    state: 'idle',
    isProOrMax: true,
    interactive: false,
  });
  await new Promise((r) => setTimeout(r, 140));
  const reducedCanvas = reducedContainer.querySelector('canvas.yogi-pet-sprite-canvas');
  assert.equal(reducedCanvas.dataset.frame, '0', 'prefers-reduced-motion must hold frame 0');
  ctrlReduced.setState('running');
  assert.equal(reducedCanvas.dataset.row, '7');
  assert.equal(reducedCanvas.dataset.frame, '0');

  // Standalone static PNG uses cached ImageBitmap -> <canvas>; GIF uses <img> with CSP fallback to <canvas>
  env.setReducedMotion(false);
  const staticContainer = env.doc.createElement('div');
  const staticCtrl = R.mountAvatar(staticContainer, {
    character: { useCustomPet: true, customPetId: 'static-jpg' },
    customPet: { id: 'static-jpg', name: 'Static', mode: 'image', mime: 'image/jpeg', dataUrl: 'data:image/jpeg;base64,/9j/4AAQ' },
    size: 42,
    state: 'idle',
    isProOrMax: true,
    interactive: false,
  });
  await new Promise((r) => setTimeout(r, 20));
  const staticCanvas = staticContainer.querySelector('canvas.yogi-pet-image-canvas');
  assert.ok(staticCanvas, 'Static image must render onto <canvas>');
  staticCtrl.setState('running');
  assert.equal(staticContainer.querySelector('canvas.yogi-pet-image-canvas'), staticCanvas, 'Static image setState must not recreate <canvas>');

  const gifContainer = env.doc.createElement('div');
  const gifCtrl = R.mountAvatar(gifContainer, {
    character: { useCustomPet: true, customPetId: 'anim-gif' },
    customPet: { id: 'anim-gif', name: 'AnimGif', mode: 'image', mime: 'image/gif', dataUrl: 'data:image/gif;base64,R0lGODlh' },
    size: 42,
    state: 'idle',
    isProOrMax: true,
    interactive: false,
  });
  const gifImg = gifContainer.querySelector('img');
  assert.ok(gifImg, 'Animated GIF must render via <img> initially');
  await gifImg.dispatchEvent({ type: 'error' });
  await new Promise((r) => setTimeout(r, 20));
  assert.ok(gifContainer.querySelector('canvas.yogi-pet-image-canvas'), 'GIF <img> CSP error must fall back to <canvas>');

  ctrl.destroy();
  ctrl2.destroy();
  ctrlReduced.destroy();
  staticCtrl.destroy();
  gifCtrl.destroy();
});

test('v2.6 Slice 3 character-studio: drag-and-drop dropzone (files + recursive folder), localized KO/EN errors, and error clearing on Apply/Delete/Dots', async () => {
  const sentMessages = [];
  const local = createStorageArea({ yogiPlanIsPaid: true });
  const sync = createStorageArea({ yogiCharacter: { shape: 'cursor', color: '#885cf5', eyes: 'classic', accessory: 'none' } });
  const env = createMiniDomSandbox({
    chrome: {
      storage: { local, sync, onChanged: { addListener() {} } },
      runtime: { sendMessage: async (msg) => { sentMessages.push(msg); return { ok: true }; } },
    },
  });

  for (const rel of [
    'extension/i18n/ko.js',
    'extension/i18n/en.js',
    'extension/i18n/index.js',
    'extension/ui/theme-sync.js',
    'extension/content/pet-renderer.js',
    'extension/ui/pet-loader.js',
    'extension/ui/character-studio.js',
  ]) {
    vm.runInNewContext(fs.readFileSync(path.join(rootDir, rel), 'utf8'), env.sandbox);
  }

  const mountEl = env.doc.createElement('div');
  env.doc.body.appendChild(mountEl);

  const studio = env.sandbox.YogiCharacterStudio.mountCharacterStudio(mountEl, {
    locale: 'ko',
    isProOrMax: true,
    i18n: env.sandbox.YogiI18n,
  });
  await new Promise((r) => setTimeout(r, 25));

  // Verify broadened file accept attribute and localized KO drop hint
  const fileInput = mountEl.querySelector('#csPetFileInput');
  const acceptAttr = fileInput.getAttribute('accept') || '';
  for (const token of ['image/*', '.jpg', '.jpeg', '.jfif', '.avif', '.bmp', '.ico', '.zip', '.codex-pet.zip', '.json']) {
    assert.ok(acceptAttr.includes(token), `accept must include ${token}, got: ${acceptAttr}`);
  }
  let petsBox = mountEl.querySelector('.cs-pets-box');
  assert.ok(mountEl.querySelector('[data-cs="dropHint"]').textContent.includes('끌어다 놓거나'));

  // dragenter / dragover sets data-drag-over="true"; dragleave clears it
  await petsBox.dispatchEvent({ type: 'dragenter' });
  assert.equal(petsBox.getAttribute('data-drag-over'), 'true');
  await petsBox.dispatchEvent({ type: 'dragleave' });
  assert.equal(petsBox.getAttribute('data-drag-over'), null);

  // Drop invalid .txt file in KO -> Korean localized error shown
  await petsBox.dispatchEvent({
    type: 'drop',
    dataTransfer: { files: [makeFakeFile({ name: 'notes.txt', type: 'text/plain' })] },
  });
  await new Promise((r) => setTimeout(r, 20));
  const koErr = mountEl.querySelector('.settings-error')?.textContent || '';
  assert.ok(koErr.includes('이미지 파일'), `Expected KO localized error, got: ${koErr}`);

  // Switch to English -> drop invalid .txt file -> English localized error shown + English drop hint
  studio.update({ locale: 'en', isProOrMax: true });
  assert.ok(mountEl.querySelector('[data-cs="dropHint"]').textContent.includes('Drag & drop files here'));
  petsBox = mountEl.querySelector('.cs-pets-box');
  await petsBox.dispatchEvent({
    type: 'drop',
    dataTransfer: { files: [makeFakeFile({ name: 'notes.txt', type: 'text/plain' })] },
  });
  await new Promise((r) => setTimeout(r, 20));
  const enErr = mountEl.querySelector('.settings-error')?.textContent || '';
  assert.ok(enErr.includes('Please upload an image file'), `Expected EN localized error, got: ${enErr}`);

  // Recursive folder drop via DataTransferItem.webkitGetAsEntry() (folder -> pet.json + spritesheet.webp)
  const petJsonFile = makeFakeFile({
    name: 'pet.json',
    type: 'application/json',
    bytes: Buffer.from(JSON.stringify({ id: 'folder-uni', name: 'Folder Unicorn', spriteVersionNumber: 2 })),
  });
  const spriteFile = makeFakeFile({
    name: 'spritesheet.webp',
    type: 'image/webp',
    bytes: Buffer.from([0x52, 0x49, 0x46, 0x46, 0x10, 0x00, 0x00, 0x00]),
  });
  let readCalled = false;
  const dirEntry = {
    isFile: false,
    isDirectory: true,
    createReader: () => ({
      readEntries(cb) {
        if (readCalled) return cb([]);
        readCalled = true;
        cb([
          { isFile: true, isDirectory: false, file: (fCb) => fCb(petJsonFile) },
          { isFile: true, isDirectory: false, file: (fCb) => fCb(spriteFile) },
        ]);
      },
    }),
  };

  petsBox = mountEl.querySelector('.cs-pets-box');
  await petsBox.dispatchEvent({
    type: 'drop',
    dataTransfer: {
      items: [{ webkitGetAsEntry: () => dirEntry }],
      files: [],
    },
  });
  await new Promise((r) => setTimeout(r, 30));

  assert.equal(mountEl.querySelector('.settings-error'), null, 'Successful drop must clear previous error');
  assert.equal(local.store.yogiActiveCustomPet?.id, 'folder-uni');
  assert.equal(local.store.yogiActiveCustomPet?.mode, 'spritesheet');
  assert.equal(sync.store.yogiCharacter?.useCustomPet, true);
  assert.ok(sentMessages.some((m) => m.type === 'YOGI_CUSTOM_PET_CHANGED' && m.pet?.id === 'folder-uni' && m.character?.useCustomPet === true));

  // Trigger error again, then click Apply -> error MUST clear
  petsBox = mountEl.querySelector('.cs-pets-box');
  await petsBox.dispatchEvent({
    type: 'drop',
    dataTransfer: { files: [makeFakeFile({ name: 'bad.txt', type: 'text/plain' })] },
  });
  await new Promise((r) => setTimeout(r, 20));
  assert.ok(mountEl.querySelector('.settings-error'), 'Precondition: error visible before Apply');

  await mountEl.querySelector('[data-act="use"]').click();
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(mountEl.querySelector('.settings-error'), null, 'Clicking Apply must clear stale uploadError');

  // Trigger error again, then click Switch back to built-in Dots -> error MUST clear
  petsBox = mountEl.querySelector('.cs-pets-box');
  await petsBox.dispatchEvent({
    type: 'drop',
    dataTransfer: { files: [makeFakeFile({ name: 'bad2.txt', type: 'text/plain' })] },
  });
  await new Promise((r) => setTimeout(r, 20));
  assert.ok(mountEl.querySelector('.settings-error'));

  await mountEl.querySelector('[data-cs="useDotsBtn"]').click();
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(mountEl.querySelector('.settings-error'), null, 'Clicking Switch back to built-in Dots must clear uploadError');
  assert.equal(sync.store.yogiCharacter?.useCustomPet, false);

  // Trigger error again, then click Delete -> error MUST clear
  petsBox = mountEl.querySelector('.cs-pets-box');
  await petsBox.dispatchEvent({
    type: 'drop',
    dataTransfer: { files: [makeFakeFile({ name: 'bad3.txt', type: 'text/plain' })] },
  });
  await new Promise((r) => setTimeout(r, 20));
  assert.ok(mountEl.querySelector('.settings-error'));

  await mountEl.querySelector('[data-act="del"]').click();
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(mountEl.querySelector('.settings-error'), null, 'Clicking Delete must clear uploadError');

  studio.destroy();
});

test('v2.6 Slice 3 background + corner-launcher + manifest: live YOGI_CUSTOM_PET_CHANGED/UPDATED sync, hydration fallback, key-diffing & unlimitedStorage', async () => {
  // 1. Verify manifest.json has unlimitedStorage and zero alarms; settings.css has dropzone highlight
  const manifest = JSON.parse(fs.readFileSync(path.join(rootDir, 'extension/manifest.json'), 'utf8'));
  assert.ok(manifest.permissions.includes('unlimitedStorage'), 'manifest.json must include unlimitedStorage');
  assert.ok(!manifest.permissions.includes('alarms'), 'manifest.json must not include alarms');
  const settingsCss = fs.readFileSync(path.join(rootDir, 'extension/settings.css'), 'utf8');
  assert.match(settingsCss, /\.cs-pets-box\[data-drag-over="true"\]/);
  assert.match(settingsCss, /dashed/);

  // 2. Test background/index.js handlers: YOGI_CUSTOM_PET_CHANGED & YOGI_GET_ACTIVE_CUSTOM_PET
  const prevChrome = globalThis.chrome;
  const prevFetch = globalThis.fetch;
  const local = createStorageArea({ yogiPlanIsPaid: true });
  const sync = createStorageArea({ yogiCharacter: { useCustomPet: true, customPetId: 'uni-sync', color: '#885cf5' } });
  const session = createStorageArea();
  const tabMsgs = [];
  let bgMessageListener = null;

  globalThis.chrome = {
    i18n: { getUILanguage: () => 'ko' },
    action: { setIcon: async () => {} },
    sidePanel: { setPanelBehavior: async () => {}, open: async () => {}, close: async () => {} },
    permissions: { contains: async () => true, onAdded: { addListener() {} }, onRemoved: { addListener() {} } },
    scripting: { getRegisteredContentScripts: async () => [], registerContentScripts: async () => {}, unregisterContentScripts: async () => {} },
    commands: { onCommand: { addListener() {} } },
    offscreen: { createDocument: async () => {}, closeDocument: async () => {} },
    storage: { local, sync, session, onChanged: { addListener() {} } },
    runtime: {
      getURL: (p) => `chrome-extension://test/${p}`,
      setUninstallURL: async () => {},
      getContexts: async () => [],
      sendMessage: async () => ({ ok: true }),
      onMessage: { addListener(fn) { bgMessageListener = fn; } },
      onConnect: { addListener() {} },
      onStartup: { addListener() {} },
      onInstalled: { addListener() {} },
      openOptionsPage() {},
    },
    tabs: {
      get: async (id) => ({ id, windowId: 1, url: 'https://example.com/' }),
      query: async () => [
        { id: 10, windowId: 1, url: 'https://example.com/' },
        { id: 11, windowId: 1, url: 'chrome://extensions/' },
        { id: 12, windowId: 1, url: 'https://news.ycombinator.com/' },
      ],
      sendMessage: async (tabId, msg) => {
        if (tabId === 12) throw new Error('Receiving end does not exist');
        tabMsgs.push({ tabId, msg });
        return { ok: true };
      },
      onCreated: { addListener() {} },
      onRemoved: { addListener() {} },
      onUpdated: { addListener() {} },
    },
    windows: { getLastFocused: async () => ({ id: 1 }), update: async () => {} },
    webNavigation: { onCommitted: { addListener() {} }, onCompleted: { addListener() {} }, onHistoryStateUpdated: { addListener() {} } },
    notifications: { create: async () => 'n1', clear: async () => true, onClicked: { addListener() {} } },
  };
  globalThis.fetch = async () => Response.json({});

  const samplePet = {
    id: 'uni-sync',
    name: 'Unicorn Sync',
    mode: 'spritesheet',
    dataUrl: 'data:image/webp;base64,UklGRh4AAABXRUJQVlA4TBEAAAAvAAAAAAfQ//73v/+BiOh/AAA=',
    grid: { cols: 8, rows: 11, frameWidth: 192, frameHeight: 208 },
    fps: 6,
    statesTrimmed: true,
    states: { idle: { row: 0, frames: 6, durations: [120, 120, 120, 120, 120, 120] } },
    updatedAt: 12345,
  };

  try {
    await import(`../../extension/background/index.js?v26s3=${Date.now()}`);
    assert.equal(typeof bgMessageListener, 'function');
    const callBg = (msg) => new Promise((resolve) => bgMessageListener(msg, {}, resolve));

    const changed = await callBg({ type: 'YOGI_CUSTOM_PET_CHANGED', pet: samplePet });
    assert.equal(changed.ok, true);
    assert.equal(local.store.yogiActiveCustomPet?.id, 'uni-sync');
    assert.equal(tabMsgs.length, 1, 'Must broadcast only to non-restricted reachable tabs and ignore errors');
    assert.equal(tabMsgs[0].tabId, 10);
    assert.equal(tabMsgs[0].msg.type, 'YOGI_CUSTOM_PET_UPDATED');
    assert.equal(tabMsgs[0].msg.customPet?.id, 'uni-sync');
    assert.equal(tabMsgs[0].msg.character?.useCustomPet, true);

    const fetched = await callBg({ type: 'YOGI_GET_ACTIVE_CUSTOM_PET' });
    assert.equal(fetched.ok, true);
    assert.equal(fetched.customPet?.id, 'uni-sync');
    assert.equal(fetched.character?.useCustomPet, true);
    assert.equal(fetched.isProOrMax, true);

    // Clearing pet removes yogiActiveCustomPet and broadcasts null
    const cleared = await callBg({ type: 'YOGI_CUSTOM_PET_CHANGED', pet: null });
    assert.equal(cleared.ok, true);
    assert.equal(local.store.yogiActiveCustomPet, undefined);
    assert.equal(tabMsgs.at(-1)?.msg?.customPet, null);
  } finally {
    globalThis.chrome = prevChrome;
    globalThis.fetch = prevFetch;
  }

  // 3. Test corner-launcher.js: boot hydration via YOGI_GET_ACTIVE_CUSTOM_PET fallback, live YOGI_CUSTOM_PET_UPDATED & key-diffing
  const cornerRuntimeListeners = [];
  const cornerStorageListeners = [];
  let mountCount = 0;

  const cornerEnv = createMiniDomSandbox({
    bitmapFactory: async () => ({ width: 1536, height: 2288, close() {} }),
    chrome: {
      storage: {
        sync: createStorageArea({ locale: 'ko', theme: 'light', cornerLauncherEnabled: true }),
        local: createStorageArea({}), // Empty local storage forces YOGI_GET_ACTIVE_CUSTOM_PET fallback!
        session: createStorageArea({}),
        onChanged: { addListener(fn) { cornerStorageListeners.push(fn); } },
      },
      runtime: {
        sendMessage: async (msg) => {
          if (msg?.type === 'YOGI_GET_ACTIVE_CUSTOM_PET') {
            return {
              ok: true,
              customPet: samplePet,
              character: { useCustomPet: true, customPetId: 'uni-sync', color: '#885cf5' },
              isProOrMax: true,
            };
          }
          if (msg?.type === 'YOGI_GET_PLAN_FLAGS') {
            return { ok: true, isProOrMax: true };
          }
          return { ok: true };
        },
        onMessage: { addListener(fn) { cornerRuntimeListeners.push(fn); } },
      },
    },
  });

  vm.runInNewContext(fs.readFileSync(path.join(rootDir, 'extension/content/pet-renderer.js'), 'utf8'), cornerEnv.sandbox);
  const origMount = cornerEnv.sandbox.YogiPetRenderer.mountAvatar;
  cornerEnv.sandbox.YogiPetRenderer = Object.freeze({
    ...cornerEnv.sandbox.YogiPetRenderer,
    mountAvatar(...args) {
      mountCount += 1;
      return origMount(...args);
    },
  });
  vm.runInNewContext(fs.readFileSync(path.join(rootDir, 'extension/content/corner-launcher.js'), 'utf8'), cornerEnv.sandbox);
  await new Promise((r) => setTimeout(r, 40));

  const cornerHost = cornerEnv.doc.getElementById('yogi-corner-launcher-host');
  const stage = cornerHost.shadowRoot.querySelector('.pet-stage');
  const initialCanvas = stage.querySelector('canvas.yogi-pet-sprite-canvas');
  assert.ok(initialCanvas, 'Corner launcher must hydrate custom pet via YOGI_GET_ACTIVE_CUSTOM_PET fallback and render <canvas>');
  assert.equal(initialCanvas.dataset.petId, 'uni-sync');
  const mountsAfterBoot = mountCount;

  // Duplicate YOGI_CUSTOM_PET_UPDATED with identical key must NOT destroy/recreate avatarCtrl or <canvas>
  for (const fn of cornerRuntimeListeners) {
    fn({
      type: 'YOGI_CUSTOM_PET_UPDATED',
      customPet: samplePet,
      character: { useCustomPet: true, customPetId: 'uni-sync', color: '#885cf5' },
      isProOrMax: true,
    });
  }
  assert.equal(mountCount, mountsAfterBoot, 'Key-diffing must avoid remounting identical custom pet');
  assert.equal(stage.querySelector('canvas.yogi-pet-sprite-canvas'), initialCanvas);

  // Live update to a new custom pet immediately updates corner pet <canvas>
  const secondPet = {
    id: 'cat-img',
    name: 'Mochi',
    mode: 'image',
    mime: 'image/png',
    dataUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUg==',
    updatedAt: 99999,
  };
  for (const fn of cornerRuntimeListeners) {
    fn({
      type: 'YOGI_CUSTOM_PET_UPDATED',
      customPet: secondPet,
      character: { useCustomPet: true, customPetId: 'cat-img', color: '#885cf5' },
      isProOrMax: true,
    });
  }
  await new Promise((r) => setTimeout(r, 20));
  assert.ok(stage.querySelector('canvas.yogi-pet-image-canvas'), 'Live YOGI_CUSTOM_PET_UPDATED must switch corner pet immediately');
  assert.equal(stage.querySelector('canvas.yogi-pet-image-canvas').dataset.petId, 'cat-img');

  // Switching back to built-in Dots renders SVG again
  for (const fn of cornerRuntimeListeners) {
    fn({
      type: 'YOGI_CUSTOM_PET_UPDATED',
      customPet: secondPet,
      character: { useCustomPet: false, shape: 'orb', color: '#52c47c', eyes: 'classic', accessory: 'none' },
      isProOrMax: true,
    });
  }
  assert.ok(stage.querySelector('svg'), 'Switching back to built-in Dots must restore SVG avatar');
});
