import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { webcrypto } from 'node:crypto';
import { fileURLToPath } from 'node:url';

import {
  detectDuplicateQuestion,
  evaluateCircuitBreaker,
} from '../../extension/background/anti-loop.js';
import { evaluateActionSafety } from '../../extension/background/safety.js';
import {
  VAULT_STORAGE_KEY,
  decryptVaultEntryForDomain,
  deleteVaultEntry,
  domainsMatch,
  getMatchingVaultMetadata,
  getVaultEntryForEdit,
  listVaultEntries,
  normalizeVaultDomain,
  saveVaultEntry,
} from '../../extension/background/vault.js';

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

function createFakeDomElement(tagName, doc) {
  const attrs = new Map();
  const listeners = new Map();
  const children = [];
  const dataset = {};
  let _id = '';
  let _className = '';
  let _textContent = '';
  let _innerHTML = '';
  let _hidden = false;
  let _value = '';
  let _checked = false;
  let _disabled = false;

  const el = {
    nodeType: 1,
    tagName: String(tagName || 'div').toUpperCase(),
    ownerDocument: doc,
    parentNode: null,
    parentElement: null,
    children,
    childNodes: children,
    dataset,
    style: {
      setProperty(k, v) { this[k] = v; },
      removeProperty(k) { delete this[k]; },
    },
    get id() { return _id; },
    set id(v) { _id = String(v || ''); attrs.set('id', _id); },
    get className() { return _className; },
    set className(v) { _className = String(v || ''); attrs.set('class', _className); },
    get hidden() { return _hidden; },
    set hidden(v) { _hidden = Boolean(v); if (_hidden) attrs.set('hidden', ''); else attrs.delete('hidden'); },
    get value() { return _value; },
    set value(v) { _value = String(v ?? ''); },
    get checked() { return _checked; },
    set checked(v) { _checked = Boolean(v); },
    get disabled() { return _disabled; },
    set disabled(v) { _disabled = Boolean(v); },
    get textContent() {
      if (children.length && !_textContent) return children.map((c) => c.textContent || '').join('');
      return _textContent;
    },
    set textContent(v) { _textContent = String(v ?? ''); },
    get innerText() { return this.textContent; },
    set innerText(v) { this.textContent = v; },
    get innerHTML() { return _innerHTML; },
    set innerHTML(v) {
      _innerHTML = String(v ?? '');
      children.length = 0;
      if (_innerHTML.includes('data-action="takeover"')) {
        const txt = createFakeDomElement('span', doc);
        txt.className = 'yogi-takeover-text';
        const takeover = createFakeDomElement('button', doc);
        takeover.setAttribute('data-action', 'takeover');
        const stop = createFakeDomElement('button', doc);
        stop.setAttribute('data-action', 'stop');
        el.append(txt, takeover, stop);
      } else if (_innerHTML.includes('yogi-caption-close')) {
        const capTxt = createFakeDomElement('span', doc);
        capTxt.className = 'yogi-caption-text';
        const closeBtn = createFakeDomElement('button', doc);
        closeBtn.className = 'yogi-caption-close';
        el.append(capTxt, closeBtn);
      } else if (_innerHTML.includes('yogi-cursor-avatar')) {
        const ripple = createFakeDomElement('span', doc);
        ripple.className = 'yogi-cursor-ripple';
        const avatar = createFakeDomElement('span', doc);
        avatar.className = 'yogi-cursor-avatar';
        const lbl = createFakeDomElement('span', doc);
        lbl.className = 'yogi-cursor-label';
        el.append(ripple, avatar, lbl);
      }
    },
    get isConnected() {
      let cur = el;
      while (cur) {
        if (cur === doc.body || cur === doc.documentElement) return true;
        cur = cur.parentNode;
      }
      return false;
    },
    classList: {
      add(...cls) {
        const set = new Set(_className.split(/\s+/).filter(Boolean));
        for (const c of cls) set.add(c);
        _className = [...set].join(' ');
      },
      remove(...cls) {
        const set = new Set(_className.split(/\s+/).filter(Boolean));
        for (const c of cls) set.delete(c);
        _className = [...set].join(' ');
      },
      contains(c) { return _className.split(/\s+/).includes(c); },
      toggle(c, force) {
        const has = this.contains(c);
        const next = force === undefined ? !has : Boolean(force);
        if (next) this.add(c); else this.remove(c);
        return next;
      },
    },
    setAttribute(k, v) {
      const val = String(v);
      attrs.set(k, val);
      if (k === 'id') _id = val;
      if (k === 'class') _className = val;
      if (k === 'hidden') _hidden = true;
      if (k.startsWith('data-')) {
        const camel = k.slice(5).replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
        dataset[camel] = val;
      }
    },
    getAttribute(k) {
      if (k === 'id' && _id) return _id;
      if (k === 'class' && _className) return _className;
      if (k.startsWith('data-')) {
        const camel = k.slice(5).replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
        if (dataset[camel] !== undefined) return String(dataset[camel]);
      }
      return attrs.has(k) ? attrs.get(k) : null;
    },
    hasAttribute(k) { return attrs.has(k) || (k === 'hidden' && _hidden); },
    removeAttribute(k) {
      attrs.delete(k);
      if (k === 'hidden') _hidden = false;
      if (k.startsWith('data-')) {
        const camel = k.slice(5).replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
        delete dataset[camel];
      }
    },
    appendChild(child) {
      if (!child) return child;
      child.parentNode = el;
      child.parentElement = el;
      children.push(child);
      return child;
    },
    append(...nodes) {
      for (const n of nodes) el.appendChild(n);
    },
    remove() {
      if (!el.parentNode) return;
      const idx = el.parentNode.children.indexOf(el);
      if (idx >= 0) el.parentNode.children.splice(idx, 1);
      el.parentNode = null;
      el.parentElement = null;
    },
    contains(target) {
      if (target === el) return true;
      return children.some((c) => c === target || c.contains?.(target));
    },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      const list = listeners.get(type) || [];
      const idx = list.indexOf(fn);
      if (idx >= 0) list.splice(idx, 1);
    },
    dispatchEvent(ev = {}) {
      const event = { target: el, currentTarget: el, preventDefault() {}, stopPropagation() {}, ...ev };
      for (const fn of [...(listeners.get(event.type) || [])]) fn(event);
      return true;
    },
    click() { el.dispatchEvent({ type: 'click', target: el }); },
    focus() {},
    closest(sel) {
      let cur = el;
      while (cur) {
        if (matchesMini(cur, sel)) return cur;
        cur = cur.parentElement;
      }
      return null;
    },
    querySelector(sel) { return el.querySelectorAll(sel)[0] || null; },
    querySelectorAll(sel) {
      const out = [];
      const parts = String(sel).split(',').map((s) => s.trim()).filter(Boolean);
      const walk = (node) => {
        for (const c of node.children || []) {
          if (parts.some((p) => matchesMini(c, p))) out.push(c);
          walk(c);
        }
      };
      walk(el);
      return out;
    },
    getBoundingClientRect() {
      return { left: 20, top: 20, right: 260, bottom: 56, width: 240, height: 36 };
    },
    getContext() {
      return {
        clearRect() {},
        createRadialGradient() { return { addColorStop() {} }; },
        beginPath() {},
        arc() {},
        fill() {},
        fillStyle: '',
      };
    },
    setPointerCapture() {},
    releasePointerCapture() {},
  };
  return el;
}

function matchesMini(el, sel) {
  if (!el || el.nodeType !== 1) return false;
  let rest = String(sel || '').trim();
  if (!rest) return false;
  if (rest === '*') return true;
  if (rest.includes(' ')) {
    const tokens = rest.split(/\s+/);
    const tail = tokens.pop();
    if (!matchesMini(el, tail)) return false;
    let cur = el.parentElement;
    for (let i = tokens.length - 1; i >= 0; i -= 1) {
      while (cur && !matchesMini(cur, tokens[i])) cur = cur.parentElement;
      if (!cur) return false;
      cur = cur.parentElement;
    }
    return true;
  }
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
      if (!m || !el.className.split(/\s+/).includes(m[1])) return false;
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

function createMiniDocument() {
  const docListeners = new Map();
  const doc = {
    documentElement: null,
    body: null,
    activeElement: null,
    createElement(tag) { return createFakeDomElement(tag, doc); },
    createElementNS(_ns, tag) { return createFakeDomElement(tag, doc); },
    getElementById(id) {
      return doc.documentElement.querySelector(`#${id}`);
    },
    querySelector(sel) {
      return doc.documentElement.querySelector(sel);
    },
    querySelectorAll(sel) {
      return doc.documentElement.querySelectorAll(sel);
    },
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, []);
      docListeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      const list = docListeners.get(type) || [];
      const idx = list.indexOf(fn);
      if (idx >= 0) list.splice(idx, 1);
    },
    dispatchEvent(ev = {}) {
      const event = { preventDefault() {}, stopPropagation() {}, ...ev };
      for (const fn of [...(docListeners.get(event.type) || [])]) fn(event);
    },
  };
  doc.documentElement = createFakeDomElement('html', doc);
  doc.body = createFakeDomElement('body', doc);
  doc.documentElement.appendChild(doc.body);
  return doc;
}

// ==================== R1: Onboarding, Manifest, Locale & General Hygiene ====================

test('R1: manifest.json v2.8.0, landing host_permissions, onboarding launch, and hasTabOriginPermission', () => {
  const manifest = JSON.parse(read('extension/manifest.json'));
  assert.equal(manifest.version, '2.8.0');
  assert.ok((manifest.host_permissions || []).includes('https://yogi-yogi.vercel.app/*'));
  assert.ok((manifest.permissions || []).includes('unlimitedStorage'));
  assert.ok(!(manifest.permissions || []).includes('alarms'));
  assert.ok(!(manifest.optional_permissions || []).includes('alarms'));

  const welcomeSrc = read('extension/welcome.js');
  assert.match(welcomeSrc, /https:\/\/yogi-yogi\.vercel\.app\/study\?lang=ko/);
  assert.match(welcomeSrc, /https:\/\/yogi-yogi\.vercel\.app\/study\?lang=en/);
  assert.match(welcomeSrc, /type:\s*'YOGI_START_FIRST_USE_GUIDE',\s*openNewTab:\s*true,\s*url:\s*landingUrl/);

  const orchSrc = read('extension/background/orchestrator.js');
  assert.match(orchSrc, /export async function hasTabOriginPermission\(url\)/);
  assert.match(orchSrc, /origins:\s*\[originPattern\]/);

  const bgSrc = read('extension/background/index.js');
  assert.match(bgSrc, /hasTabOriginPermission,\s*\n\s*invalidateAccountCapCache/);
  assert.match(bgSrc, /if \(openNewTab === true\)/);
  assert.match(bgSrc, /chrome\.tabs\?\.create\?\.\(createOpts\)/);
  assert.match(bgSrc, /waitForTabComplete\(created\.id,\s*8000\)/);
  assert.match(bgSrc, /files:\s*\['ui\/theme-sync\.js',\s*'content\/first-use-guide\.js'\]/);
});

test('R1: English-first locale auto-detection (/^ko\\b/i -> ko, else en) across i18n, teammates & first-use-guide', async () => {
  const i18nSrc = read('extension/i18n/index.js');
  for (const [uiLang, expected] of [['en-US', 'en'], ['ja-JP', 'en'], ['fr-FR', 'en'], ['ko-KR', 'ko'], ['ko', 'ko']]) {
    const sandbox = {
      globalThis: null,
      chrome: { i18n: { getUILanguage: () => uiLang }, storage: { sync: { get: async () => ({}) } } },
      navigator: { language: uiLang },
    };
    sandbox.globalThis = sandbox;
    vm.runInNewContext(i18nSrc, sandbox);
    assert.equal(await sandbox.YogiI18n.getLocale(), expected, `i18n.getLocale() for ${uiLang}`);
  }

  const teammatesSrc = read('extension/background/teammates.js');
  assert.match(teammatesSrc, /return \/\^ko\\b\/i\.test\(uiLang\) \? 'ko' : 'en'/);

  const guideSrc = read('extension/content/first-use-guide.js');
  assert.match(guideSrc, /return \/\^ko\\b\/i\.test\(lang\) \? 'ko' : 'en'/);

  const bgSrc = read('extension/background/index.js');
  assert.doesNotMatch(bgSrc, /\/\^en\\b\/i\.test\(uiLang\)\s*\?\s*'en'\s*:\s*'ko'/);
});

test('R1: 1-click site-control permission (awaiting_permission) & zero hardcoded local paths or personal emails', () => {
  const orchSrc = read('extension/background/orchestrator.js');
  const spSrc = read('extension/sidepanel.js');
  assert.match(orchSrc, /status:\s*needsSitePermission\s*\?\s*'awaiting_permission'\s*:\s*'running'/);
  assert.match(orchSrc, /s\.status\s*=\s*'awaiting_permission'/);
  assert.match(spSrc, /task\?\.status === 'awaiting_permission'/);
  assert.match(spSrc, /chrome\.permissions\.request\(\{\s*origins\s*\}\)/);
  assert.match(spSrc, /type:\s*'YOGI_RESUME_AFTER_PERMISSION'/);

  const scanRoots = ['extension', 'landing', 'supabase/functions'];
  const allowedPlaceholderEmails = new Set(['user@example.com', 'pro@example.com', 'pro@yogi.test']);
  for (const dirRel of scanRoots) {
    const base = path.join(rootDir, dirRel);
    const walk = (dir) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          if (entry.name === 'node_modules' || entry.name === 'assets') continue;
          walk(full);
        } else if (/\.(js|mjs|ts|html|css|json)$/.test(entry.name)) {
          const content = fs.readFileSync(full, 'utf8');
          assert.doesNotMatch(content, /\/Users\/[A-Za-z0-9._-]+/, `Hardcoded /Users/ path in ${full}`);
          const emails = content.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g) || [];
          for (const email of emails) {
            assert.ok(
              allowedPlaceholderEmails.has(email.toLowerCase()),
              `Unexpected email "${email}" in ${full}`,
            );
          }
        }
      }
    };
    walk(base);
  }
});

// ==================== R2: Minimalist UI, Settings 6-Tab/Search, Popover, Voice Picker & Draggable Pill ====================

test('R2: Side Panel auto-hides rail at <=1 teammate and resets to clean New Chat when deleted history drops to 0', () => {
  const spSrc = read('extension/sidepanel.js');
  assert.match(spSrc, /railCollapsed\s*=\s*list\.length\s*<=\s*1\s*&&\s*!tmCreatorOpen/);
  assert.match(spSrc, /let isEmptyUnfiltered\s*=\s*!historyQuery\.trim\(\)\s*&&\s*historyItems\.length\s*===\s*0/);
  assert.match(spSrc, /type:\s*'YOGI_CLEAR_CHAT'/);
  assert.match(spSrc, /selectedTaskId\s*=\s*null;\s*\n\s*historyOpen\s*=\s*false;/);
});

test('R2: YogiInfoPopover opens with role="dialog" + aria-expanded and closes via ×, outside click & Escape', () => {
  const doc = createMiniDocument();
  const winListeners = new Map();
  const btn = doc.createElement('button');
  btn.className = 'gb-info-btn';
  btn.setAttribute('data-info-key', 'vaultEncryption');
  doc.body.appendChild(btn);

  const sandbox = {
    globalThis: null,
    document: doc,
    innerWidth: 1000,
    innerHeight: 700,
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, []);
      winListeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      const list = winListeners.get(type) || [];
      const idx = list.indexOf(fn);
      if (idx >= 0) list.splice(idx, 1);
    },
  };
  sandbox.globalThis = sandbox;
  vm.runInNewContext(read('extension/ui/info-popover.js'), sandbox);

  assert.equal(sandbox.YogiInfoPopover.mountInfoPopovers(doc, { locale: 'en' }), 1);
  assert.equal(btn.getAttribute('aria-expanded'), 'false');

  btn.click();
  let pop = doc.querySelector('.gb-info-popover');
  assert.ok(pop, 'Popover must open on click');
  assert.equal(pop.getAttribute('role'), 'dialog');
  assert.equal(btn.getAttribute('aria-expanded'), 'true');
  assert.match(pop.textContent, /AES-GCM/);

  // Close via Escape
  for (const fn of [...(winListeners.get('keydown') || [])]) {
    fn({ key: 'Escape' });
  }
  assert.equal(doc.querySelector('.gb-info-popover'), null);
  assert.equal(btn.getAttribute('aria-expanded'), 'false');

  // Reopen & close via outside click
  btn.click();
  assert.ok(doc.querySelector('.gb-info-popover'));
  doc.dispatchEvent({ type: 'click', target: doc.body });
  assert.equal(doc.querySelector('.gb-info-popover'), null);

  // Reopen & close via × button
  btn.click();
  pop = doc.querySelector('.gb-info-popover');
  assert.ok(pop);
  pop.querySelector('.gb-info-popover-close').click();
  assert.equal(doc.querySelector('.gb-info-popover'), null);
});

test('R2: Settings 6-tab sidebar & live KO/EN search filter + empty state', () => {
  const settingsHtml = read('extension/settings.html');
  const tabMatches = [...settingsHtml.matchAll(/data-settings-tab="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(tabMatches, ['general', 'character', 'voice', 'vault', 'billing', 'help']);
  const cardCount = (settingsHtml.match(/class="settings-card"/g) || []).length;
  assert.equal(cardCount, 6);
  assert.match(settingsHtml, /id="settingsSearchInput"/);
  assert.match(settingsHtml, /id="settingsSearchClearBtn"/);
  assert.match(settingsHtml, /id="settingsSearchEmpty"/);

  const settingsJs = read('extension/settings.js');
  assert.match(settingsJs, /function applySettingsSearch\(/);
  assert.match(settingsJs, /settingsSearchEmpty\.hidden\s*=\s*matchedPanels\s*>\s*0/);
});

test('R2: Antigravity YogiVoicePicker has 8 voices, cycles </> & ArrowLeft/Right, caches preview, and saves voiceStyle', async () => {
  const doc = createMiniDocument();
  const winListeners = new Map();
  const syncStore = createStorageArea({ voiceStyle: 'gentle' }, [], 'sync');
  const selectEl = doc.createElement('select');
  selectEl.id = 'voiceSelect';
  doc.body.appendChild(selectEl);

  const previewCalls = [];
  let selectedVoiceCb = null;

  const sandbox = {
    globalThis: null,
    document: doc,
    Event: class FakeEvent { constructor(type, opts = {}) { this.type = type; Object.assign(this, opts); } },
    chrome: {
      storage: { sync: syncStore },
      runtime: {
        async sendMessage(msg) {
          if (msg?.type === 'YOGI_VOICE_PREVIEW') {
            previewCalls.push(`${msg.voice}:${msg.locale}`);
            return { ok: true, voice: msg.voice, openaiVoice: msg.voice, mimeType: 'audio/mpeg', audioBase64: 'AAA=' };
          }
          return { ok: false };
        },
      },
    },
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, []);
      winListeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      const list = winListeners.get(type) || [];
      const idx = list.indexOf(fn);
      if (idx >= 0) list.splice(idx, 1);
    },
    requestAnimationFrame: null,
    cancelAnimationFrame: null,
  };
  sandbox.globalThis = sandbox;
  vm.runInNewContext(read('extension/ui/voice-picker.js'), sandbox);

  assert.equal(sandbox.YogiVoicePicker.VOICE_CATALOG.length, 8);
  const picker = sandbox.YogiVoicePicker.openVoicePicker({
    currentVoice: 'gentle',
    locale: 'en',
    accentColor: '#52c47c',
    onSelect: (k) => { selectedVoiceCb = k; },
  });
  await new Promise((r) => setTimeout(r, 20));

  const modal = doc.getElementById('yogiVoicePickerModal');
  assert.ok(modal);
  assert.ok(modal.querySelector('.vp-orb-canvas'));
  assert.equal(modal.querySelectorAll('.vp-dot').length, 8);

  // Cycle next twice: gentle -> calm -> bright
  modal.querySelector('[data-vp="next"]').click();
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(picker.getSelectedVoice().key, 'calm');

  for (const fn of [...(winListeners.get('keydown') || [])]) fn({ key: 'ArrowRight' });
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(picker.getSelectedVoice().key, 'bright');

  // Repeat back to calm -> should hit previewAudioCache (no duplicate YOGI_VOICE_PREVIEW IPC!)
  const countBeforeCached = previewCalls.length;
  modal.querySelector('[data-vp="prev"]').click();
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(picker.getSelectedVoice().key, 'calm');
  assert.equal(previewCalls.length, countBeforeCached, 'Cached voice preview must not repeat IPC');

  // Click CTA "Use ..."
  modal.querySelector('[data-vp="use"]').click();
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(syncStore.store.voiceStyle, 'calm');
  assert.equal(selectEl.value, 'calm');
  assert.equal(selectedVoiceCb, 'calm');
  assert.equal(doc.getElementById('yogiVoicePickerModal'), null);
});

test('R2 & R3: Top-center draggable status pill clamps & persists yogiStatusPillPos, and HeyClicky cursor uses easeInOutCubic (500–920ms)', async () => {
  const componentsCss = read('extension/ui/components.css');
  assert.match(componentsCss, /\.yogi-caption-pill:not\(\[data-mode="voice"\]\)\s*\{[^}]*top:\s*62px;[^}]*bottom:\s*auto;/s);
  assert.match(componentsCss, /\.yogi-caption-pill\[data-mode="voice"\]\s*\{[^}]*top:\s*auto;[^}]*bottom:\s*28px;/s);

  const doc = createMiniDocument();
  const localStore = createStorageArea({}, [], 'local');
  let rafId = 1;
  const sandbox = {
    globalThis: null,
    document: doc,
    window: null,
    innerWidth: 1000,
    innerHeight: 800,
    performance: { now: () => Date.now() },
    matchMedia: () => ({ matches: false }),
    requestAnimationFrame: (fn) => {
      const id = rafId++;
      setTimeout(() => fn(Date.now()), 8);
      return id;
    },
    cancelAnimationFrame: () => {},
    chrome: { storage: { local: localStore } },
    addEventListener: () => {},
    removeEventListener: () => {},
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  vm.runInNewContext(read('extension/content/overlay-cursor.js'), sandbox);

  const shadowRoot = doc.createElement('div');
  doc.body.appendChild(shadowRoot);
  let interrupted = 0;
  sandbox.YogiContent.Overlay.mount(shadowRoot, {
    onInterrupt: () => { interrupted += 1; },
    onStop: () => {},
  });
  await new Promise((r) => setTimeout(r, 15));

  const pill = shadowRoot.querySelector('.yogi-takeover-pill');
  assert.equal(pill.getAttribute('data-status-pill'), 'true');
  const stopBtn = pill.querySelector('[data-action="stop"]');

  // Button click inside pill must NOT start drag
  pill.dispatchEvent({ type: 'pointerdown', pointerType: 'mouse', button: 0, pointerId: 1, clientX: 400, clientY: 20, target: stopBtn });
  assert.notEqual(pill.dataset.dragging, 'true');

  // Drag pill beyond right/bottom bounds -> clamped within [8, vw-w-8] and persisted to yogiStatusPillPos
  pill.dispatchEvent({ type: 'pointerdown', pointerType: 'mouse', button: 0, pointerId: 1, clientX: 200, clientY: 20, target: pill });
  pill.dispatchEvent({ type: 'pointermove', pointerId: 1, clientX: 2500, clientY: 2500 });
  pill.dispatchEvent({ type: 'pointerup', pointerId: 1 });
  assert.equal(pill.dataset.dragged, 'true');
  assert.ok(parseInt(pill.style.left, 10) <= 1000 - 240 - 8);
  assert.ok(parseInt(pill.style.top, 10) <= 800 - 36 - 8);
  assert.ok(localStore.store.yogiStatusPillPos);
  assert.ok(localStore.store.yogiStatusPillPos.xRatio >= 0 && localStore.store.yogiStatusPillPos.xRatio <= 1);

  // Double-click resets position & clears yogiStatusPillPos
  pill.dispatchEvent({ type: 'dblclick', target: pill });
  assert.equal(pill.dataset.dragged, undefined);
  assert.equal(localStore.store.yogiStatusPillPos, undefined);

  // HeyClicky cursor easeInOutCubic & distance-adaptive moveDur (500–920ms)
  const { easeInOutCubic } = sandbox.YogiContent.Overlay;
  assert.equal(easeInOutCubic(0), 0);
  assert.equal(easeInOutCubic(0.5), 0.5);
  assert.equal(easeInOutCubic(1), 1);
  assert.ok(easeInOutCubic(0.25) < 0.25);
  assert.ok(easeInOutCubic(0.75) > 0.75);

  sandbox.YogiContent.Overlay.moveCursor(900, 700, 'HeyClicky glide');
  const dur = sandbox.YogiContent.Overlay.getLastMoveDuration();
  assert.ok(dur >= 500 && dur <= 920, `Expected HeyClicky moveDur in 500..920ms, got ${dur}`);
  assert.equal(interrupted, 0);

  // Regression: restoring yogiStatusPillPos while pillEl is visible must offset captionEl vertically without overlap
  const localMid = createStorageArea({ yogiStatusPillPos: { xRatio: 0.4, yRatio: 0.25 } }, [], 'local');
  const docMid = createMiniDocument();
  const sbMid = {
    ...sandbox,
    document: docMid,
    chrome: { storage: { local: localMid } },
  };
  sbMid.window = sbMid;
  sbMid.globalThis = sbMid;
  vm.runInNewContext(read('extension/content/overlay-cursor.js'), sbMid);
  const srMid = docMid.createElement('div');
  docMid.body.appendChild(srMid);
  sbMid.YogiContent.Overlay.mount(srMid, { onInterrupt: () => {}, onStop: () => {} });
  await new Promise((r) => setTimeout(r, 15));
  sbMid.YogiContent.Overlay.setDriving(true, 'Driving');
  sbMid.YogiContent.Overlay.showCaption('Status message', { isExplicitAnnotation: false });
  const pillMid = srMid.querySelector('.yogi-takeover-pill');
  const capMid = srMid.querySelector('.yogi-caption-pill');
  const pillMidTop = parseInt(pillMid.style.top, 10);
  const capMidTop = parseInt(capMid.style.top, 10);
  assert.ok(Number.isFinite(pillMidTop) && Number.isFinite(capMidTop));
  assert.ok(capMidTop >= pillMidTop + 40, `Expected captionEl below visible pillEl (capTop=${capMidTop}, pillTop=${pillMidTop})`);

  // Near viewport bottom edge -> captionEl flips cleanly ABOVE pillEl rather than colliding
  const localBot = createStorageArea({ yogiStatusPillPos: { xRatio: 0.4, yRatio: 0.99 } }, [], 'local');
  const docBot = createMiniDocument();
  const sbBot = {
    ...sandbox,
    document: docBot,
    chrome: { storage: { local: localBot } },
  };
  sbBot.window = sbBot;
  sbBot.globalThis = sbBot;
  vm.runInNewContext(read('extension/content/overlay-cursor.js'), sbBot);
  const srBot = docBot.createElement('div');
  docBot.body.appendChild(srBot);
  sbBot.YogiContent.Overlay.mount(srBot, { onInterrupt: () => {}, onStop: () => {} });
  await new Promise((r) => setTimeout(r, 15));
  sbBot.YogiContent.Overlay.setDriving(true, 'Driving');
  sbBot.YogiContent.Overlay.showCaption('Bottom edge status', { isExplicitAnnotation: false });
  const pillBot = srBot.querySelector('.yogi-takeover-pill');
  const capBot = srBot.querySelector('.yogi-caption-pill');
  const pillBotTop = parseInt(pillBot.style.top, 10);
  const capBotTop = parseInt(capBot.style.top, 10);
  assert.ok(capBotTop <= pillBotTop - 40, `Expected captionEl above bottom pillEl (capTop=${capBotTop}, pillTop=${pillBotTop})`);
});

// ==================== R3: Direct Search Fast-Path, Anti-Loop, Observer & Tab Grouping ====================

test('R3: isDirectWebSearchGoal, Step-0 search before permission gate, duplicate ask_user & circuit breaker', async () => {
  const orchSrc = read('extension/background/orchestrator.js');
  // Pure lookup returns true; page/DOM/URL goals return false
  assert.match(orchSrc, /export function isDirectWebSearchGoal/);
  const directIdx = orchSrc.indexOf('if (directSearch)');
  const permIdx = orchSrc.indexOf('const needsSitePermission = Boolean(');
  assert.ok(directIdx > 0 && permIdx > directIdx, 'Direct web_search fast-path must execute BEFORE site permission gate');

  // Runtime test via chrome stub
  const syncStore = createStorageArea({ locale: 'ko', actionMode: 'auto', turboMode: false }, [], 'sync');
  const localStore = createStorageArea({ yogiPlanIsPaid: false }, [], 'local');
  const sessionStore = createStorageArea({}, [], 'session');
  let webSearchCalls = 0;
  let permissionsContainsCalls = 0;

  globalThis.chrome = {
    i18n: { getUILanguage: () => 'ko' },
    runtime: { sendMessage: async () => ({}) },
    storage: { sync: syncStore, local: localStore, session: sessionStore },
    permissions: {
      contains: async () => {
        permissionsContainsCalls += 1;
        return false;
      },
    },
    tabs: {
      get: async (id) => ({ id, windowId: 1, url: 'https://example.com/', title: 'Example', active: true }),
      sendMessage: async () => ({}),
    },
    tabGroups: { update: async () => {} },
  };
  globalThis.fetch = async (_url, init) => {
    const body = JSON.parse(init?.body || '{}');
    if (body.action === 'status') {
      return new Response(JSON.stringify({ state: 'signed_in', plan: 'free', maxConcurrentTasks: 1 }), { status: 200 });
    }
    if (body.action === 'web_search') {
      webSearchCalls += 1;
      return new Response(JSON.stringify({
        summary: '오늘 서울은 맑고 15도예요.',
        sources: [{ title: '기상청', url: 'https://www.weather.go.kr/' }],
      }), { status: 200 });
    }
    return new Response(JSON.stringify({}), { status: 200 });
  };

  // Ensure account config & auth token exist for api.js
  await import('../../extension/account-config.js');
  const orchMod = await import(`../../extension/background/orchestrator.js?v27test=${Date.now()}`);

  assert.equal(orchMod.isDirectWebSearchGoal('오늘 서울 날씨 알려줘', 'https://example.com/'), true);
  assert.equal(orchMod.isDirectWebSearchGoal('What is the weather in Tokyo today?', 'https://example.com/'), true);
  assert.equal(orchMod.isDirectWebSearchGoal('What is the Bitcoin price right now?', 'https://example.com/'), true);
  assert.equal(orchMod.isDirectWebSearchGoal('How to make kimchi stew', 'https://example.com/'), true);
  assert.equal(orchMod.isDirectWebSearchGoal('이 페이지의 버튼을 클릭해 줘', 'https://example.com/'), false);
  assert.equal(orchMod.isDirectWebSearchGoal('https://naver.com 열어서 로그인해 줘', 'https://example.com/'), false);
  // Regression: file-export & non-lookup restricted-URL goals must NEVER take the direct web_search fast-path
  for (const nonDirectGoal of [
    'Find Bitcoin price and export to .csv',
    '삼성전자 주가 찾아서 .xlsx로 만들어줘',
    'Compare Tesla vs Nvidia and save as .pdf',
    'PDF로 저장해줘',
    '이메일 확인해줘',
    'Open Gmail',
    'Play lo-fi music on YouTube',
  ]) {
    assert.equal(
      orchMod.isDirectWebSearchGoal(nonDirectGoal, 'https://example.com/'),
      false,
      `Expected isDirectWebSearchGoal("${nonDirectGoal}") === false`,
    );
  }

  // Duplicate question >= 0.72 Jaccard
  const asked = [{
    question: 'Which hotel dates should I pick for Seoul trip?',
    answer: 'Dec 10 to Dec 12',
  }];
  const dup = detectDuplicateQuestion(asked, 'Which hotel dates should I pick for Seoul trip');
  assert.equal(dup.duplicate, true);
  assert.ok(dup.similarity >= 0.72);
  assert.equal(dup.priorAnswer, 'Dec 10 to Dec 12');

  const distinct = detectDuplicateQuestion(asked, 'Do you prefer breakfast included?');
  assert.equal(distinct.duplicate, false);

  // Circuit breaker: 2 identical fingerprints vs 2 distinct no-fingerprint vs 3 no-progress
  const sameFpSteps = [
    { url: 'https://a.com/p', tool: 'click', fingerprint: 'https://a.com/p|click|e1|', outcome: 'no_change' },
    { url: 'https://a.com/p', tool: 'click', fingerprint: 'https://a.com/p|click|e1|', outcome: 'no_change' },
  ];
  const cb2 = evaluateCircuitBreaker(sameFpSteps, 'https://a.com/p', 'en');
  assert.equal(cb2.circuitOpen, true);
  assert.equal(cb2.reason, 'duplicate_fingerprint');

  const distinctNoFpSteps = [
    { url: 'https://a.com/p', tool: 'click', outcome: 'no_change' },
    { url: 'https://a.com/p', tool: 'type', outcome: 'no_change' },
  ];
  assert.equal(evaluateCircuitBreaker(distinctNoFpSteps, 'https://a.com/p', 'en').circuitOpen, false);

  const threeNoProg = [
    ...distinctNoFpSteps,
    { url: 'https://a.com/p', tool: 'scroll', outcome: 'no_change' },
  ];
  const cb3 = evaluateCircuitBreaker(threeNoProg, 'https://a.com/p', 'en');
  assert.equal(cb3.circuitOpen, true);
  assert.equal(cb3.reason, 'three_no_progress');

  // Verify directSearch helper doesn't check site permissions unnecessarily on restricted or external URLs
  assert.equal(webSearchCalls, 0);
  assert.equal(permissionsContainsCalls, 0);
});

test('R3: orchestrator.js getPrefs defaults non-Korean uiLang to "en" & consecutive duplicate_question_blocked triggers handoff', async () => {
  await import('../../extension/account-config.js');
  const origin = new URL(globalThis.YogiAccountConfig.supabaseUrl).origin;
  // Unset sync locale with non-Korean browser UI language ('fr-FR') -> getPrefs must default to 'en'
  const syncStore = createStorageArea({ actionMode: 'auto', turboMode: false }, [], 'sync');
  const localStore = createStorageArea({
    yogiPlanIsPaid: false,
    yogiV2Session: {
      origin,
      userId: '11111111-1111-4111-8111-111111111111',
      accessToken: 'tok-test',
      refreshToken: 'ref-test',
      expiresAt: Date.now() + 3600_000,
    },
  }, [], 'local');
  const sessionStore = createStorageArea({}, [], 'session');
  let agentStepCalls = 0;

  globalThis.chrome = {
    i18n: { getUILanguage: () => 'fr-FR' },
    runtime: { sendMessage: async () => ({}) },
    storage: { sync: syncStore, local: localStore, session: sessionStore },
    permissions: { contains: async () => true, getAll: async () => ({ origins: ['https://*/*'] }) },
    tabs: {
      get: async (id) => ({ id, windowId: 1, url: 'https://news.example.com/', title: 'News', active: true }),
      query: async () => [{ id: 301, windowId: 1, url: 'https://news.example.com/', title: 'News', active: true }],
      group: async () => 77,
      captureVisibleTab: async () => null,
      sendMessage: async (_id, msg) => {
        if (msg?.type === 'YOGI_PING') return { mounted: true };
        if (msg?.type === 'YOGI_OBSERVE_PAGE') {
          return {
            url: 'https://news.example.com/',
            title: 'News',
            viewport: { width: 1280, height: 800, scrollY: 0 },
            elements: [{ ref: 'e1', role: 'button', label: 'Subscribe', inViewport: true }],
            pageText: 'Subscribe to newsletter',
          };
        }
        return { ok: true };
      },
    },
    tabGroups: {
      update: async () => {},
      get: async () => ({ id: 77, title: 'Yogi' }),
    },
    notifications: { create: async () => {} },
  };
  globalThis.fetch = async (_url, init) => {
    const body = JSON.parse(init?.body || '{}');
    if (body.action === 'status') {
      return new Response(JSON.stringify({ state: 'signed_in', plan: 'free', maxConcurrentTasks: 1 }), { status: 200 });
    }
    if (body.action === 'agent_step') {
      agentStepCalls += 1;
      return new Response(JSON.stringify({
        action: {
          tool: 'ask_user',
          args: {
            question: agentStepCalls === 1
              ? 'Which newsletter frequency do you want?'
              : 'Which newsletter frequency do you want',
            kind: 'choice',
            options: ['Daily', 'Weekly'],
          },
        },
      }), { status: 200 });
    }
    return new Response(JSON.stringify({}), { status: 200 });
  };

  const orchMod = await import(`../../extension/background/orchestrator.js?v27dup=${Date.now()}`);
  const started = await orchMod.startTask({
    tabId: 301,
    goal: 'Click subscribe on the news page',
    hideOnPagePanel: true,
  });
  assert.equal(started.locale, 'en', 'getPrefs must fall back to "en" for non-Korean UI locales when sync.locale is unset');

  // Wait for turn 1 ask_user to pause in awaiting_approval
  const waitForStatus = async (statusName) => {
    for (let i = 0; i < 60; i++) {
      const cur = await orchMod.getActiveTaskState(301);
      if (cur?.status === statusName || cur?.status === 'error') return cur;
      await new Promise((r) => setTimeout(r, 25));
    }
    return orchMod.getActiveTaskState(301);
  };
  const firstPause = await waitForStatus('awaiting_approval');
  assert.equal(firstPause?.status, 'awaiting_approval', `Unexpected task status: ${firstPause?.error || firstPause?.status}`);

  // User answers the question -> model tries the same question twice consecutively -> circuit-breaker handoff
  await orchMod.resolveApproval({ taskId: started.taskId, tabId: 301, decision: 'answer', option: 'Weekly' });
  let finalTask = null;
  for (let i = 0; i < 60; i++) {
    const cur = await orchMod.getActiveTaskState(301);
    if (cur?.status === 'awaiting_approval' && cur?.pendingApproval?.kind === 'handoff') {
      finalTask = cur;
      break;
    }
    await new Promise((r) => setTimeout(r, 30));
  }
  assert.ok(finalTask, 'Consecutive duplicate ask_user blocks must trigger circuit-breaker handoff');
  assert.equal(finalTask.status, 'awaiting_approval');
  assert.equal(finalTask.pendingApproval?.kind, 'handoff');
  assert.equal(
    finalTask.stepHistory.filter((h) => h.detail === 'duplicate_question_blocked').length,
    2,
  );
  await orchMod.stopTask({ taskId: started.taskId, tabId: 301 });
});

test('R3: observer.js captures contenteditable, ARIA roles, Shadow DOM, scrollPercent, canScrollDown/Up & pageText', () => {
  const obsSrc = read('extension/content/observer.js');
  assert.match(obsSrc, /\[contenteditable="true"\]/);
  assert.match(obsSrc, /\[role="textbox"\]/);
  assert.match(obsSrc, /\[role="combobox"\]/);
  assert.match(obsSrc, /\[role="searchbox"\]/);
  assert.match(obsSrc, /el\.shadowRoot/);
  assert.match(obsSrc, /scrollPercent/);
  assert.match(obsSrc, /canScrollDown/);
  assert.match(obsSrc, /canScrollUp/);
  assert.match(obsSrc, /extractVisibleText/);
});

test('R3: Per-task tabGroupId grouping & independent cleanupFinishedTaskTabs', async () => {
  const syncStore = createStorageArea({ locale: 'en', actionMode: 'auto' }, [], 'sync');
  const localStore = createStorageArea({ yogiPlanIsPaid: true }, [], 'local');
  const sessionStore = createStorageArea({}, [], 'session');
  const ungroupedTabs = [];
  const groupedCalls = [];
  const groupUpdates = [];

  const tabMap = {
    101: { id: 101, windowId: 1, url: 'https://a.example.com/', groupId: 11, pinned: false },
    202: { id: 202, windowId: 1, url: 'https://b.example.com/', groupId: 22, pinned: false },
  };
  globalThis.chrome = {
    i18n: { getUILanguage: () => 'en' },
    runtime: { sendMessage: async () => ({}) },
    storage: { sync: syncStore, local: localStore, session: sessionStore },
    tabs: {
      get: async (id) => tabMap[id] || null,
      query: async () => Object.values(tabMap),
      group: async (opts) => {
        groupedCalls.push(opts);
        return opts.tabIds.includes(101) ? 11 : 22;
      },
      ungroup: async (tabId) => { ungroupedTabs.push(tabId); },
      sendMessage: async () => ({}),
    },
    tabGroups: {
      query: async () => [{ id: 11, title: 'Yogi · Task A' }, { id: 22, title: 'Yogi · Task B' }],
      update: async (gid, props) => { groupUpdates.push({ gid, props }); },
      get: async (gid) => ({ id: gid, title: gid === 11 ? 'Yogi · Task A' : 'Yogi · Task B' }),
    },
  };

  const orchMod = await import(`../../extension/background/orchestrator.js?v27tabs=${Date.now()}`);
  const gid1 = await orchMod.syncYogiTabGroup({ taskId: 't1', tabId: 101, locale: 'en', goal: 'Compare laptops' });
  const gid2 = await orchMod.syncYogiTabGroup({ taskId: 't2', tabId: 202, locale: 'en', goal: 'Check flights' });
  assert.equal(gid1, 11);
  assert.equal(gid2, 22);
  assert.equal(groupedCalls.length, 2);
  assert.match(groupUpdates[0].props.title, /^Yogi · /);

  const t1 = { taskId: 't1', status: 'done', activeTabId: 101, childTabIds: [], tabGroupId: 11 };
  const t2 = { taskId: 't2', status: 'running', activeTabId: 202, childTabIds: [], tabGroupId: 22 };
  await orchMod.cleanupFinishedTaskTabs(t1, [t2]);
  assert.deepEqual(ungroupedTabs, [101], 'cleanupFinishedTaskTabs must ungroup only finished task t1 tab and leave active task t2 tab untouched');
});

// ==================== R4: Custom Pet Metadata IPC, Cycle Switch & Yogi Vault ====================

test('R4: pet-loader stripPetPayload sends ZERO dataUrl across IPC, optimistic apply & legacy sprite trim', async () => {
  const localStore = createStorageArea({}, [], 'local');
  const sentMsgs = [];
  const sandbox = {
    globalThis: null,
    chrome: {
      storage: { local: localStore },
      runtime: {
        async sendMessage(msg) {
          sentMsgs.push(msg);
          return { ok: true };
        },
      },
    },
  };
  sandbox.globalThis = sandbox;
  vm.runInNewContext(read('extension/ui/pet-loader.js'), sandbox);

  const bigPet = {
    id: 'deathscythe-hell-chibi',
    name: 'Deathscythe',
    mode: 'spritesheet',
    spriteVersionNumber: 2,
    dataUrl: 'data:image/png;base64,' + 'A'.repeat(4000),
    grid: { cols: 8, rows: 11, frameWidth: 192, frameHeight: 208 },
    states: { idle: { row: 0, frames: 8 } },
    statesTrimmed: true,
  };
  const meta = sandbox.YogiPetLoader.stripPetPayload(bigPet);
  assert.deepEqual(Object.keys(meta).sort(), ['id', 'mode', 'name', 'updatedAt']);
  assert.equal(meta.dataUrl, undefined);

  await sandbox.YogiPetLoader.savePetToStore(bigPet);
  assert.ok(localStore.store.yogiActiveCustomPet.dataUrl.length > 4000, 'Full dataUrl must be persisted locally');
  const ipcMsg = sentMsgs.find((m) => m.type === 'YOGI_CUSTOM_PET_CHANGED');
  assert.ok(ipcMsg, 'Must notify background via YOGI_CUSTOM_PET_CHANGED');
  assert.equal(ipcMsg.pet.id, 'deathscythe-hell-chibi');
  assert.equal(ipcMsg.pet.dataUrl, undefined, 'ZERO dataUrl may cross IPC');

  const bgSrc = read('extension/background/index.js');
  assert.match(bgSrc, /if \(msg\.pet\?\.dataUrl\)/);
  assert.match(bgSrc, /customPet:\s*stripPetPayload\(resolvedPet\)/);

  const csSrc = read('extension/ui/character-studio.js');
  assert.match(csSrc, /activePet = pet;\s*\n\s*character\.useCustomPet = true;\s*\n\s*character\.customPetId = pet\.id;\s*\n\s*render\(\);/);
  assert.match(read('extension/ui/pet-loader.js'), /ensureLegacyPetTrimmed/);
});

test('R4: Migration 202612060006 & billing cycle switch plumbing + UI', () => {
  const sql = read('supabase/migrations/202612060006_yogi_v2_7_billing_cycle_switch.sql');
  assert.match(sql, /p_allow_cycle_switch boolean default false/);
  assert.match(sql, /is_cycle_switch\s*:=/);
  assert.match(sql, /current_months <> p_billing_months/);
  assert.match(sql, /return jsonb_build_object\('error', 'already_pro'\)/);

  const apiSrc = read('extension/background/api.js');
  const bgSrc = read('extension/background/index.js');
  const paywallSrc = read('extension/ui/paywall.js');
  const settingsSrc = read('extension/settings.js');
  assert.match(apiSrc, /\.\.\.\(allowCycleSwitch\s*\?\s*\{\s*allowCycleSwitch:\s*true\s*\}\s*:\s*\{\}\)/);
  assert.match(bgSrc, /allowCycleSwitch:\s*Boolean\(msg\.allowCycleSwitch\)/);
  assert.match(paywallSrc, /openCycleSwitchConfirmModal/);
  assert.match(settingsSrc, /renderBillingCycleSwitch/);
});

test('R4: Yogi Vault AES-GCM encryption, strict HTTPS/localhost domain matching, zero password leakage & safety Normal vs Turbo', async () => {
  // Use Node webcrypto without IndexedDB to exercise local AES-GCM + chrome.storage.local JWK fallback cleanly
  const localStore = createStorageArea({}, [], 'local');
  globalThis.chrome = { storage: { local: localStore } };
  if (!globalThis.crypto?.subtle) {
    globalThis.crypto = webcrypto;
  }

  // Domain normalization & matching checks
  assert.equal(normalizeVaultDomain('https://nid.naver.com/nidlogin.login'), 'nid.naver.com');
  assert.equal(normalizeVaultDomain('http://127.0.0.1:4123/login'), '127.0.0.1');
  assert.equal(normalizeVaultDomain('http://external-insecure.com'), '');
  assert.equal(normalizeVaultDomain('javascript:alert(1)'), '');

  assert.equal(domainsMatch('naver.com', 'https://nid.naver.com/login'), true);
  assert.equal(domainsMatch('naver.com', 'https://naver.com/'), true);
  assert.equal(domainsMatch('127.0.0.1', 'http://127.0.0.1:8080/app/'), true);
  assert.equal(domainsMatch('localhost', 'http://localhost:3000/login'), true);
  assert.equal(domainsMatch('naver.com', 'https://evilnaver.com/login'), false);
  assert.equal(domainsMatch('naver.com', 'https://naver.com.attacker.io/login'), false);
  assert.equal(domainsMatch('naver.com', 'http://nid.naver.com/login'), false);

  const saved = await saveVaultEntry({
    label: 'Naver Personal',
    domain: 'naver.com',
    username: 'jae.tester@naver.com',
    password: 'MySuperSecretVaultPassword!99',
  });
  assert.ok(saved.id);
  assert.equal(saved.domain, 'naver.com');
  assert.equal(saved.password, undefined, 'saveVaultEntry must return metadata only');

  // Verify raw chrome.storage.local contains encrypted payload with zero plaintext secrets
  const rawSerialized = JSON.stringify(localStore.store[VAULT_STORAGE_KEY]);
  assert.doesNotMatch(rawSerialized, /MySuperSecretVaultPassword!99/);
  assert.doesNotMatch(rawSerialized, /jae\.tester@naver\.com/);
  assert.ok(localStore.store[VAULT_STORAGE_KEY][0].iv);
  assert.ok(localStore.store[VAULT_STORAGE_KEY][0].ciphertext);

  const listed = await listVaultEntries();
  assert.equal(listed.length, 1);
  assert.equal(listed[0].password, undefined);

  const matchesGood = await getMatchingVaultMetadata('https://nid.naver.com/nidlogin.login');
  assert.equal(matchesGood.length, 1);
  assert.equal(matchesGood[0].password, undefined);
  assert.equal((await getMatchingVaultMetadata('https://evilnaver.com/')).length, 0);
  assert.equal((await getMatchingVaultMetadata('https://naver.com.attacker.io/')).length, 0);
  assert.equal((await getMatchingVaultMetadata('http://nid.naver.com/')).length, 0);

  // Decrypt succeeds on matching HTTPS subdomain and rejects mismatch
  const decrypted = await decryptVaultEntryForDomain(saved.id, 'https://nid.naver.com/login');
  assert.equal(decrypted.username, 'jae.tester@naver.com');
  assert.equal(decrypted.password, 'MySuperSecretVaultPassword!99');

  await assert.rejects(
    () => decryptVaultEntryForDomain(saved.id, 'https://evilnaver.com/login'),
    (err) => err?.code === 'domain_mismatch',
  );

  // Edit helper decrypts inside trusted SW boundary
  const forEdit = await getVaultEntryForEdit(saved.id);
  assert.equal(forEdit.password, 'MySuperSecretVaultPassword!99');

  // Safety Normal mode -> approval, Turbo mode -> allowed
  const obsWithVault = {
    elements: [{ ref: 'e1', role: 'textbox', label: 'Username' }, { ref: 'e2', role: 'textbox', label: 'Password', inputType: 'password' }],
    vaultMatches: matchesGood,
  };
  const normalRes = evaluateActionSafety(
    { tool: 'fill_vault_credential', args: { vaultId: saved.id, reason: 'Sign in' } },
    obsWithVault,
    'auto',
    'en',
    { turboMode: false },
  );
  assert.equal(normalRes.allowed, false);
  assert.equal(normalRes.kind, 'approval');
  assert.equal(normalRes.reasonCode, 'vault_credential_fill');

  const turboRes = evaluateActionSafety(
    { tool: 'fill_vault_credential', args: { vaultId: saved.id, reason: 'Sign in' } },
    obsWithVault,
    'auto',
    'en',
    { turboMode: true },
  );
  assert.equal(turboRes.allowed, true);

  // Unknown vaultId is blocked with handoff
  const unknownRes = evaluateActionSafety(
    { tool: 'fill_vault_credential', args: { vaultId: 'vault_unknown' } },
    obsWithVault,
    'auto',
    'en',
    { turboMode: true },
  );
  assert.equal(unknownRes.allowed, false);
  assert.equal(unknownRes.kind, 'handoff');

  // Orchestrator redacts credentials in stepHistory/detail
  const orchSrc = read('extension/background/orchestrator.js');
  assert.match(orchSrc, /detail:\s*`Filled Yogi Vault credential for \$\{cred\.domain\}`/);
  assert.equal(await deleteVaultEntry(saved.id), true);
  assert.equal((await listVaultEntries()).length, 0);
});

// ==================== R5: Adaptive Landing, 4-Variant Promo Video & Zero Raw Won Budget ====================

test('R5: landing/language.js auto-detects navigator.languages and toggles KO<->EN cleanly', () => {
  const enSrc = read('landing/english.js');
  const langSrc = read('landing/language.js');

  const doc = createMiniDocument();
  const h1 = doc.createElement('h1');
  h1.textContent = '말로 부탁하면, 요기가 직접 해결해요.';
  const altLink = doc.createElement('a');
  altLink.setAttribute('data-language-link', '');
  altLink.setAttribute('href', '?lang=en');
  altLink.textContent = 'English';
  doc.body.append(h1, altLink);

  const langEvents = [];
  const storageMap = new Map();
  const sandbox = {
    globalThis: null,
    document: doc,
    window: null,
    navigator: { languages: ['en-US', 'en'], language: 'en-US' },
    location: { href: 'https://yogi-yogi.vercel.app/' },
    history: { replaceState() {} },
    localStorage: {
      getItem: (k) => storageMap.get(k) ?? null,
      setItem: (k, v) => storageMap.set(k, String(v)),
    },
    CustomEvent: class CustomEvent { constructor(type, opts = {}) { this.type = type; this.detail = opts.detail; } },
    NodeFilter: { SHOW_TEXT: 4 },
    addEventListener: () => {},
    dispatchEvent: (ev) => { langEvents.push(ev); },
  };
  // TreeWalker stub returning persistent Text node wrappers so WeakMap preserves original KO strings
  const textNodeCache = new WeakMap();
  doc.createTreeWalker = (root) => {
    const queue = [];
    const collect = (node) => {
      if (node === altLink) return;
      if (node.textContent && !node.children.length) {
        let tn = textNodeCache.get(node);
        if (!tn) {
          tn = {
            nodeType: 3,
            get nodeValue() { return node.textContent; },
            set nodeValue(v) { node.textContent = v; },
          };
          textNodeCache.set(node, tn);
        }
        queue.push(tn);
      }
      queue.push(node);
      for (const c of node.children || []) collect(c);
    };
    collect(root);
    let idx = 0;
    return { nextNode: () => queue[idx++] || null };
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  vm.runInNewContext(enSrc, sandbox);
  vm.runInNewContext(langSrc, sandbox);

  assert.equal(sandbox.YogiSiteLang, 'en', 'en-US browser must auto-detect English');
  assert.equal(doc.documentElement.lang, 'en');
  assert.match(h1.textContent, /Just ask/);

  // Toggle to Korean and back to English
  sandbox.YogiSetSiteLang('ko');
  assert.equal(sandbox.YogiSiteLang, 'ko');
  assert.equal(h1.textContent, '말로 부탁하면, 요기가 직접 해결해요.');

  sandbox.YogiSetSiteLang('en');
  assert.equal(sandbox.YogiSiteLang, 'en');
  assert.match(h1.textContent, /Just ask/);
  assert.ok(langEvents.some((e) => e.type === 'yogi:langchange'));
});

test('R5: landing/index.html preserves data-theme="dark", OS prefers-color-scheme listener & syncPromoVideoMedia 4 variants', () => {
  const html = read('landing/index.html');
  assert.match(html, /<html[^>]*data-theme="dark">/);
  assert.match(html, /prefers-color-scheme:\s*light/);
  assert.match(html, /prefers-color-scheme:\s*dark/);
  assert.match(html, /function syncPromoVideoMedia\(langInput,\s*themeInput\)/);
  assert.match(html, /assets\/yogi-e2e-demo-\$\{lang\}-\$\{theme\}\.mp4/);
  assert.match(html, /assets\/yogi-e2e-demo-\$\{lang\}-\$\{theme\}-poster\.png/);
});

test('R5: All 4 promo video MP4s (< 1.5 MB each) + 4 PNG posters + backwards-compatible yogi-e2e-demo files exist', () => {
  const assetsDir = path.join(rootDir, 'landing/assets');
  const required = [
    'yogi-e2e-demo.mp4',
    'yogi-e2e-demo-poster.png',
    'yogi-e2e-demo-ko-dark.mp4',
    'yogi-e2e-demo-ko-dark-poster.png',
    'yogi-e2e-demo-ko-light.mp4',
    'yogi-e2e-demo-ko-light-poster.png',
    'yogi-e2e-demo-en-dark.mp4',
    'yogi-e2e-demo-en-dark-poster.png',
    'yogi-e2e-demo-en-light.mp4',
    'yogi-e2e-demo-en-light-poster.png',
  ];
  for (const file of required) {
    const full = path.join(assetsDir, file);
    assert.ok(fs.existsSync(full), `Missing landing asset: ${file}`);
    const size = fs.statSync(full).size;
    assert.ok(size > 10_000, `${file} unexpectedly small (${size} bytes)`);
    if (file.endsWith('.mp4')) {
      assert.ok(size < 1.5 * 1024 * 1024, `${file} exceeds 1.5 MB limit (${size} bytes)`);
    }
  }
});

test('R5: Zero raw won AI budget strings leak across extension, landing, or yogi-api', () => {
  const forbidden = /(AI 예산|원어치|남은 AI 예산|4,500원 예산|8,900원 AI|18,900원 AI)/i;
  for (const rel of [
    'extension/i18n/ko.js',
    'extension/i18n/en.js',
    'extension/settings.js',
    'extension/sidepanel.js',
    'extension/ui/paywall.js',
    'landing/index.html',
    'landing/english.js',
    'supabase/functions/yogi-api/handler.mjs',
    'supabase/functions/yogi-api/billing.mjs',
    'supabase/functions/yogi-api/openai.mjs',
  ]) {
    assert.doesNotMatch(read(rel), forbidden, `Raw won AI budget leak found in ${rel}`);
  }
});
