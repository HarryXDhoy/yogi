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
  const runtimeMessages = [];
  const tabMessages = [];
  const ungroupedTabIds = [];
  const uninstallUrls = [];
  const createdTabs = [];
  const runtimeListeners = [];
  const tabsMap = new Map(Object.entries(seed.tabsById || {}).map(([k, v]) => [Number(k), { ...v }]));

  const chromeObj = {
    i18n: {
      getUILanguage: () => seed.uiLang || 'ko',
    },
    action: {
      setIcon: async () => {},
    },
    sidePanel: {
      setPanelBehavior: async () => {},
      open: async () => {},
      close: async () => {},
    },
    permissions: {
      contains: async () => seed.hasOriginPerm ?? true,
      request: async () => true,
      onAdded: { addListener() {} },
      onRemoved: { addListener() {} },
    },
    scripting: {
      getRegisteredContentScripts: async () => [],
      registerContentScripts: async () => {},
      unregisterContentScripts: async () => {},
      executeScript: async () => [],
    },
    commands: {
      onCommand: { addListener() {} },
    },
    offscreen: {
      createDocument: async () => {},
      closeDocument: async () => {},
    },
    storage: {
      local,
      sync,
      session,
      onChanged: { addListener() {} },
    },
    runtime: {
      getURL: (p) => `chrome-extension://pkdhonmhnimkehmfdklgkgjieaeiiolc/${p}`,
      setUninstallURL: (url) => {
        uninstallUrls.push(url);
        return Promise.resolve();
      },
      getContexts: async () => [],
      connect: () => ({ postMessage() {}, onMessage: { addListener() {} }, onDisconnect: { addListener() {} } }),
      sendMessage: async (msg) => {
        runtimeMessages.push(msg);
        if (seed.onSendMessage) return seed.onSendMessage(msg);
        return { ok: true };
      },
      onMessage: {
        addListener(fn) {
          runtimeListeners.push(fn);
        },
      },
      onConnect: { addListener() {} },
      onStartup: { addListener() {} },
      onInstalled: { addListener() {} },
      openOptionsPage() {},
    },
    tabs: {
      get: async (id) => tabsMap.get(Number(id)) || null,
      query: async () => [...tabsMap.values()],
      create: async (opts) => {
        const created = { id: 900 + createdTabs.length, windowId: 1, groupId: -1, active: opts.active !== false, ...opts };
        createdTabs.push(created);
        tabsMap.set(created.id, created);
        return created;
      },
      update: async (id, patch) => {
        const cur = tabsMap.get(Number(id)) || { id: Number(id) };
        Object.assign(cur, patch);
        tabsMap.set(Number(id), cur);
        return cur;
      },
      sendMessage: async (tabId, msg) => {
        tabMessages.push({ tabId, msg });
        if (seed.onTabMessage) return seed.onTabMessage(tabId, msg);
        return { ok: true };
      },
      group: async ({ groupId, tabIds }) => groupId ?? 42,
      ungroup: async (tabId) => {
        ungroupedTabIds.push(tabId);
        const tab = tabsMap.get(Number(tabId));
        if (tab) tab.groupId = -1;
      },
      onCreated: { addListener() {} },
      onRemoved: { addListener() {} },
      onUpdated: { addListener() {} },
      onActivated: { addListener() {} },
    },
    tabGroups: {
      get: async (id) => ({ id, title: '요기', color: 'purple' }),
      update: async () => ({}),
      onRemoved: { addListener() {} },
    },
    windows: {
      getCurrent: async () => ({ id: 1 }),
      getLastFocused: async () => ({ id: 1 }),
      get: async () => ({ id: 1, focused: true }),
      update: async () => ({}),
    },
    webNavigation: {
      onCommitted: { addListener() {} },
      onCompleted: { addListener() {} },
      onHistoryStateUpdated: { addListener() {} },
    },
    notifications: {
      create: async () => 'notif-1',
      clear: async () => true,
      onClicked: { addListener() {} },
    },
  };

  return {
    chromeObj,
    local,
    sync,
    session,
    runtimeMessages,
    tabMessages,
    ungroupedTabIds,
    uninstallUrls,
    createdTabs,
    runtimeListeners,
    tabsMap,
  };
}

// Lightweight DOM simulator supporting event bubbling, composedPath, stopPropagation, dataset, and in-place identity checks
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
      this._listeners = new Map();
      this._innerHTML = '';
      this._textContent = '';
      const self = this;
      this.style = {
        props: {},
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
        toggle(c, force) {
          const has = self.className.split(/\s+/).includes(c);
          const next = force !== undefined ? Boolean(force) : !has;
          if (next) this.add(c);
          else this.remove(c);
          return next;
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
        for (const [k, v] of Object.entries(attrs)) {
          if (k.startsWith('data-')) {
            const camel = k.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
            child.dataset[camel] = String(v);
          }
        }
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
    get isConnected() {
      let cur = this;
      while (cur) {
        if (cur.tagName === 'HTML') return true;
        cur = cur.parentNode;
      }
      return false;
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
    removeAttribute(k) {
      delete this.attrs[k];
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
        if (typeof n === 'string') {
          this._textContent += n;
        } else if (n) {
          this.appendChild(n);
        }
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
    removeEventListener(type, fn) {
      const list = this._listeners.get(type);
      if (list) this._listeners.set(type, list.filter((f) => f !== fn));
    }
    click() {
      const pathNodes = [];
      let cur = this;
      while (cur) {
        pathNodes.push(cur);
        cur = cur.parentNode;
      }
      pathNodes.push(doc);
      let stopped = false;
      const ev = {
        type: 'click',
        target: this,
        currentTarget: this,
        defaultPrevented: false,
        preventDefault() {
          this.defaultPrevented = true;
        },
        stopPropagation() {
          stopped = true;
        },
        composedPath: () => pathNodes,
      };
      for (const node of pathNodes) {
        ev.currentTarget = node;
        const list = node === doc ? (docListeners.get('click') || []) : (node._listeners.get('click') || []);
        for (const fn of [...list]) {
          fn(ev);
        }
        if (stopped) break;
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
    createElement: (tag) => {
      const el = new SimElement(tag);
      if (tag.toLowerCase() === 'canvas') {
        el.width = 0;
        el.height = 0;
        el.getContext = () => ({
          scale() {},
          clearRect() {},
          save() {},
          restore() {},
          translate() {},
          rotate() {},
          beginPath() {},
          moveTo() {},
          lineTo() {},
          closePath() {},
          arc() {},
          fill() {},
          fillRect() {},
        });
      }
      return el;
    },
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

  return { doc, docEl, body, SimElement, register, docListeners };
}

test('v2.5 Teammates: Free cap 1, Pro & Max unlimited saved teammates with sequential slots & cycling styles, preserved concurrency caps', async () => {
  const prevChrome = globalThis.chrome;
  const { chromeObj } = makeMockChrome({
    sync: {
      yogiCharacter: { name: '기본 요기', shape: 'cursor', color: '#885cf5', eyes: 'classic', accessory: 'none' },
    },
  });
  globalThis.chrome = chromeObj;
  try {
    const mod = await import(`../../extension/background/teammates.js?v25=${Date.now()}`);
    assert.equal(mod.getConcurrencyCapForPlan('free'), 1);
    assert.equal(mod.getConcurrencyCapForPlan('pro'), 2);
    assert.equal(mod.getConcurrencyCapForPlan('max'), 6);
    assert.equal(mod.getTeammateCapForPlan('free'), 1);
    assert.equal(mod.getTeammateCapForPlan('pro'), 2);
    assert.equal(mod.getTeammateCapForPlan('max'), 6);
    assert.equal(mod.getSavedTeammateCapForPlan('free'), 1);
    assert.equal(mod.getSavedTeammateCapForPlan('pro'), Infinity);
    assert.equal(mod.getSavedTeammateCapForPlan('max'), Infinity);

    await assert.rejects(
      () => mod.createTeammate({ name: '차단 요기' }, { plan: 'free', isProOrMax: false }),
      (err) => err.code === 'paywall_required' && err.feature === 'teammates' && err.cap === 1
    );

    // Pro creates 10 additional teammates cleanly with sequential slots 1..10 & valid cycling styles
    const createdPro = [];
    for (let i = 1; i <= 10; i += 1) {
      const tm = await mod.createTeammate({ name: `프로 요기 ${i}` }, { plan: 'pro', isProOrMax: true, locale: 'ko' });
      createdPro.push(tm);
      assert.equal(tm.slot, i);
      assert.match(tm.color, /^#[0-9a-f]{6}$/i);
      assert.ok(['cursor', 'orb', 'clover', 'bean', 'squircle', 'dome'].includes(tm.shape));
      assert.ok(tm.tabGroupColor);
    }
    const listAfterPro = await mod.listTeammates({ isProOrMax: true });
    assert.equal(listAfterPro.length, 11);
    assert.ok(listAfterPro.some((t) => t.slot === 10), 'Slots >= 6 must be preserved without clamping');

    // Max also creates beyond 10 seamlessly
    const maxExtra = await mod.createTeammate({ name: '맥스 요기 11' }, { plan: 'max', isProOrMax: true, locale: 'en' });
    assert.equal(maxExtra.slot, 11);
  } finally {
    globalThis.chrome = prevChrome;
  }
});

test('v2.5 Wake-Word Core: Korean/English phrase matching, false-positive rejection, and >= 2500ms cooldown', () => {
  const src = fs.readFileSync(path.join(rootDir, 'extension/offscreen/wakeword-core.js'), 'utf8');
  const sandbox = { console };
  sandbox.globalThis = sandbox;
  vm.runInNewContext(src, sandbox);
  const core = sandbox.YogiWakeWordCore;

  assert.equal(core.DEFAULT_COOLDOWN_MS, 2500);
  assert.equal(core.matchesWakePhrase('요기야').matched, true);
  assert.equal(core.matchesWakePhrase('요기야! 오늘 뉴스 요약해줘').matched, true);
  assert.equal(core.matchesWakePhrase('요기야…').matched, true);
  assert.equal(core.matchesWakePhrase('요기야！').matched, true);
  assert.equal(core.matchesWakePhrase('헤이 요기').matched, true);
  assert.equal(core.matchesWakePhrase('Hey Yogi, summarize this page').matched, true);
  assert.equal(core.matchesWakePhrase('“Hey Yogi”—please').matched, true);
  assert.equal(core.matchesWakePhrase('OK Yogi!').matched, true);
  assert.equal(core.matchesWakePhrase('Hi Yogi').matched, true);

  // Reject unrelated speech / false positives
  assert.equal(core.matchesWakePhrase('여기야').matched, false);
  assert.equal(core.matchesWakePhrase('여기야…').matched, false);
  assert.equal(core.matchesWakePhrase('여기가 맛집이야').matched, false);
  assert.equal(core.matchesWakePhrase('hello world').matched, false);
  assert.equal(core.matchesWakePhrase('   ').matched, false);

  // Cooldown enforcement (>= 2500ms)
  let nowMs = 10_000;
  const tracker = core.createWakeWordTracker({ cooldownMs: 2500, now: () => nowMs });
  assert.deepStrictEqual({ ...tracker.processTranscript('요기야') }, { triggered: true, phrase: '요기야' });
  nowMs += 1200;
  assert.deepStrictEqual({ ...tracker.processTranscript('헤이 요기') }, { triggered: false, phrase: null });
  nowMs += 1299;
  assert.deepStrictEqual({ ...tracker.processTranscript('Hey Yogi') }, { triggered: false, phrase: null });
  nowMs += 1; // 2500ms elapsed
  assert.deepStrictEqual({ ...tracker.processTranscript('Hey Yogi') }, { triggered: true, phrase: 'hey yogi' });
  tracker.reset();
  assert.deepStrictEqual({ ...tracker.processTranscript('OK Yogi') }, { triggered: true, phrase: 'ok yogi' });
});

test('v2.5 Dynamic Theme Sync: WCAG-safe light/dark/obsidian palettes & Node vm safety guards', () => {
  const src = fs.readFileSync(path.join(rootDir, 'extension/ui/theme-sync.js'), 'utf8');
  const sandbox = { console };
  sandbox.globalThis = sandbox;
  vm.runInNewContext(src, sandbox);
  const ts = sandbox.YogiThemeSync;

  const paletteColors = ['#885cf5', '#52c47c', '#4080ff', '#1b1a18', '#4fbba8', '#f97316', '#ef4444', '#f59e0b', '#d9468f'];
  for (const hex of paletteColors) {
    const light = ts.computeAccentPalette(hex, { darkMode: false });
    const dark = ts.computeAccentPalette(hex, { darkMode: true });
    assert.match(light.accent, /^#[0-9a-f]{6}$/);
    assert.match(dark.accent, /^#[0-9a-f]{6}$/);
    assert.ok(['#ffffff', '#131211'].includes(light.onAccent));
    assert.ok(['#ffffff', '#131211'].includes(dark.onAccent));
    assert.ok(light.soft.startsWith('rgba('));
    assert.ok(dark.border.startsWith('rgba('));
    assert.ok(dark.glow.startsWith('rgba('));
  }

  // Bright colors get dark ink (#131211) for WCAG AA contrast; Coral gets white ink
  assert.equal(ts.computeAccentPalette('#52c47c', { darkMode: false }).onAccent, '#131211');
  assert.equal(ts.computeAccentPalette('#f59e0b', { darkMode: false }).onAccent, '#131211');
  assert.equal(ts.computeAccentPalette('#ef4444', { darkMode: false }).onAccent, '#ffffff');

  // Obsidian (#1b1a18) lifts in dark mode
  const obsDark = ts.computeAccentPalette('#1b1a18', { darkMode: true });
  assert.equal(obsDark.isObsidian, true);
  assert.equal(obsDark.accent, '#d6d3ce');
  assert.equal(obsDark.onAccent, '#131211');

  const obsLight = ts.computeAccentPalette('#1b1a18', { darkMode: false });
  assert.equal(obsLight.isObsidian, true);
  assert.equal(obsLight.accent, '#1b1a18');
  assert.equal(obsLight.onAccent, '#ffffff');

  // Invalid color normalizes to default #885cf5
  assert.equal(ts.computeAccentPalette('not-a-hex').accent, '#885cf5');

  // Safe guards when .style or matchMedia is missing
  assert.equal(ts.resolveThemeIsDark('system'), false);
  assert.equal(ts.resolveThemeIsDark('dark'), true);
  assert.equal(ts.resolveThemeIsDark('light'), false);
  const safeRes = ts.applyAccentTheme({}, '#52c47c', { darkMode: true });
  assert.equal(safeRes.accent, '#52c47c');

  // Applies all 6 CSS custom properties when .style.setProperty is available
  const props = {};
  ts.applyAccentTheme({ style: { setProperty: (k, v) => { props[k] = v; } } }, '#52c47c', { darkMode: false });
  assert.equal(props['--gb-accent-yogi'], '#52c47c');
  assert.equal(props['--gb-accent-on-yogi'], '#131211');
  assert.ok(props['--gb-accent-yogi-hover']);
  assert.ok(props['--gb-accent-yogi-soft']);
  assert.ok(props['--gb-accent-yogi-border']);
  assert.ok(props['--gb-accent-yogi-glow']);
});

test('v2.5.1 Pet Renderer: working keeps idle face (no working eyes/FX), bigger glasses inside gaze, sunglasses, and all 13 accessories across 6 shapes', () => {
  const src = fs.readFileSync(path.join(rootDir, 'extension/content/pet-renderer.js'), 'utf8');
  const sandbox = { window: {}, document: {}, console };
  sandbox.globalThis = sandbox;
  vm.runInNewContext(src, sandbox);
  const R = sandbox.YogiPetRenderer;

  assert.deepStrictEqual([...R.FREE_ACCESSORIES], ['none', 'glasses', 'sprout', 'ribbon']);
  assert.deepStrictEqual([...R.PRO_ACCESSORIES], ['cap', 'sparkles', 'halo', 'crown', 'headphones', 'sunglasses', 'beret', 'flower', 'wizard']);
  assert.equal(R.FREE_ACCESSORIES.length + R.PRO_ACCESSORIES.length, 13);

  // v2.5.1: working (running) is distinguished by motion only — same face as idle, no brows/FX layer
  const extractEyes = (svg) => {
    const m = svg.match(/<g\s+data-yogi-eyes\b[^>]*>[\s\S]*?<\/g>/);
    assert.ok(m, 'SVG must contain a <g data-yogi-eyes> group');
    return m[0].replace(/\s+/g, ' ').trim();
  };
  for (const eyes of R.VALID_EYES || ['classic', 'happy', 'wink', 'star', 'dot']) {
    for (const shape of R.VALID_SHAPES) {
      const ch = { shape, color: '#885cf5', eyes, accessory: 'none' };
      const idleSvg = R.buildCharacterSvg(ch, { size: 42, state: 'idle' });
      const workSvg = R.buildCharacterSvg(ch, { size: 42, state: 'running' });
      for (const svg of [idleSvg, workSvg]) {
        assert.doesNotMatch(svg, /data-yogi-working-eyes/);
        assert.doesNotMatch(svg, /data-yogi-work-fx/);
      }
      assert.equal(extractEyes(workSvg), extractEyes(idleSvg), `running eyes must equal idle eyes for ${shape}/${eyes}`);
    }
  }

  // Bigger glasses (r >= 3.4, stroke-width >= 1.6) & 2-<circle> gaze invariant preserved
  const glassesSvg = R.buildCharacterSvg({ shape: 'cursor', color: '#1b1a18', eyes: 'classic', accessory: 'glasses' }, { size: 42, state: 'idle' });
  const gazeMatch = glassesSvg.match(/<g\s+data-yogi-gaze[^>]*>([\s\S]*?)<\/g>\s*<\/svg>/);
  assert.ok(gazeMatch, 'glasses must keep <g data-yogi-gaze> last before </svg>');
  const rVals = [...gazeMatch[1].matchAll(/<circle[^>]*\br="([0-9.]+)"/g)].map((m) => Number(m[1]));
  const swVals = [...gazeMatch[1].matchAll(/<circle[^>]*\bstroke-width="([0-9.]+)"/g)].map((m) => Number(m[1]));
  assert.equal(rVals.length, 2);
  assert.ok(rVals.every((r) => r >= 3.4), `Expected glasses r >= 3.4, got ${rVals}`);
  assert.ok(swVals.every((w) => w >= 1.6), `Expected glasses stroke-width >= 1.6, got ${swVals}`);
  assert.equal((glassesSvg.match(/<circle\b/g) || []).length, 2);
  assert.match(gazeMatch[1], /#e8e6e1/i, 'Obsidian body should give glasses high-contrast rim');

  // Sunglasses live inside data-yogi-gaze
  const sunSvg = R.buildCharacterSvg({ shape: 'orb', color: '#52c47c', eyes: 'classic', accessory: 'sunglasses' }, { size: 42 });
  const sunGaze = sunSvg.match(/<g\s+data-yogi-gaze[^>]*>([\s\S]*?)<\/g>\s*<\/svg>/);
  assert.ok(sunGaze && /<rect\b/.test(sunGaze[1]));

  // All 13 accessories render cleanly across all 6 shapes
  const allAccs = [...R.FREE_ACCESSORIES, ...R.PRO_ACCESSORIES];
  for (const shape of R.VALID_SHAPES) {
    for (const acc of allAccs) {
      const svg = R.buildCharacterSvg({ shape, color: '#4fbba8', eyes: 'happy', accessory: acc }, { size: 36, state: 'running' });
      assert.match(svg, /^<svg\b[^>]*>[\s\S]*<\/svg>$/);
      assert.doesNotMatch(svg, /data-yogi-working-eyes/);
      assert.doesNotMatch(svg, /data-yogi-work-fx/);
    }
  }
});

test('v2.5 Side Panel: creator stays open on option clicks, micLevel does not rebuild #spTimeline, and rail collapse persists yogiRailCollapsed', async () => {
  const { doc, body, register } = createInteractiveDom();
  const shellEl = register('spShell', 'div', body, { class: 'sp-shell' });
  const railEl = register('spTeammateRail', 'aside', shellEl);
  register('spRailList', 'div', railEl);
  const multiTabBtn = register('spMultiTabBtn', 'button', railEl);
  register('spMultiTabBadge', 'span', multiTabBtn);

  const tmCreatorEl = register('spTeammateCreator', 'section', shellEl, { hidden: true });
  register('spTmCreatorTitle', 'strong', tmCreatorEl);
  register('spTmCloseBtn', 'button', tmCreatorEl);
  register('spTmPreviewOrb', 'div', tmCreatorEl);
  register('spTmPreviewName', 'div', tmCreatorEl);
  register('spTmPreviewRole', 'div', tmCreatorEl);
  register('spTmTemplatesWrap', 'div', tmCreatorEl);
  const tmTemplatesRow = register('spTmTemplatesRow', 'div', tmCreatorEl);
  register('spTmNameInput', 'input', tmCreatorEl);
  register('spTmRoleInput', 'input', tmCreatorEl);
  register('spTmInstructionsInput', 'textarea', tmCreatorEl);
  const tmShapeRow = register('spTmShapeRow', 'div', tmCreatorEl);
  const tmColorRow = register('spTmColorRow', 'div', tmCreatorEl);
  const tmEyesRow = register('spTmEyesRow', 'div', tmCreatorEl);
  const tmAccRow = register('spTmAccRow', 'div', tmCreatorEl);
  register('spTmError', 'p', tmCreatorEl, { hidden: true });
  register('spTmDeleteBtn', 'button', tmCreatorEl, { hidden: true });
  register('spTmSubmitBtn', 'button', tmCreatorEl);

  const railToggleBtn = register('spRailToggleBtn', 'button', shellEl);
  register('spRailCountBadge', 'span', railToggleBtn, { hidden: true });
  register('spAvatarBtn', 'button', shellEl);
  register('spSignInOrb', 'div', shellEl);
  register('spBrandTitle', 'span', shellEl);
  register('spRoleChip', 'span', shellEl, { hidden: true });
  register('spStatusChip', 'span', shellEl);
  register('spStatusText', 'span', shellEl);
  register('spPlanBtn', 'button', shellEl);
  register('spHistoryBtn', 'button', shellEl);
  register('spNewTaskBtn', 'button', shellEl);
  register('spSettingsBtn', 'button', shellEl);
  register('spTrialBannerSlot', 'div', shellEl, { hidden: true });
  register('spLegacyUpgradeSlot', 'div', shellEl, { hidden: true });
  register('spTaskStrip', 'nav', shellEl, { hidden: true });
  register('spContextDot', 'span', shellEl);
  register('spContextText', 'span', shellEl);
  register('spHistoryDrawer', 'aside', shellEl, { hidden: true });
  register('spHistoryCloseBtn', 'button', shellEl);
  register('spHistorySearch', 'input', shellEl);
  register('spHistoryList', 'div', shellEl);
  register('spSignedOut', 'section', shellEl, { hidden: true });
  register('spSignInBtn', 'button', shellEl);
  register('spSignInErr', 'p', shellEl, { hidden: true });
  const timelineEl = register('spTimeline', 'main', shellEl);
  const voiceBarEl = register('spVoiceBar', 'div', shellEl, { hidden: true });
  const voiceWaveEl = register('spVoiceWave', 'span', voiceBarEl);
  for (let i = 0; i < 5; i += 1) voiceWaveEl.appendChild(doc.createElement('i'));
  const voiceBarTextEl = register('spVoiceBarText', 'span', voiceBarEl);
  register('spMuteVoiceBtn', 'button', voiceBarEl);
  register('spStopVoiceBtn', 'button', voiceBarEl);
  register('spGuideBanner', 'section', shellEl, { hidden: true });
  register('spGuideTitle', 'strong', shellEl);
  register('spGuideBody', 'p', shellEl);
  register('spGuideChips', 'div', shellEl);
  register('spGuideSkipBtn', 'button', shellEl);
  const formEl = register('spForm', 'form', shellEl);
  register('spBgModeBtn', 'button', formEl);
  register('spBgModeLabel', 'span', formEl);
  register('spWakeWordBtn', 'button', formEl);
  register('spWakeWordLabel', 'span', formEl);
  register('spBgQuotaHint', 'span', formEl, { hidden: true });
  register('spInput', 'input', formEl);
  register('spVoiceBtn', 'button', formEl);
  register('spSendBtn', 'button', formEl);

  const { chromeObj, local } = makeMockChrome({
    local: { yogiPlanIsPaid: true, yogiRailCollapsed: false },
    sync: { theme: 'light', yogiCharacter: { shape: 'cursor', color: '#52c47c', eyes: 'classic', accessory: 'none' } },
    onSendMessage: async (msg) => {
      if (msg.type === 'YOGI_GET_STATUS') {
        return { ok: true, data: { state: 'signed_in', plan: 'pro', isPaid: true, usage: { unit: 'krw', used: 100, limit: 8900 } } };
      }
      if (msg.type === 'YOGI_TEAMMATES_LIST') {
        return {
          ok: true,
          data: {
            plan: 'pro',
            cap: 2,
            teammates: [
              { id: 'tm_default', slot: 0, isDefault: true, name: '요기', shape: 'cursor', color: '#52c47c', eyes: 'classic', accessory: 'none' },
            ],
          },
        };
      }
      if (msg.type === 'YOGI_GET_ALL_TASKS') {
        return {
          ok: true,
          data: {
            task_1: {
              taskId: 'task_1',
              teammateId: 'tm_default',
              status: 'running',
              liveStatus: '페이지 확인 중',
              plan: [{ title: '1단계', status: 'active' }],
              messages: [{ role: 'user', text: '검색해줘' }],
            },
          },
        };
      }
      if (msg.type === 'YOGI_GET_VOICE_STATE') return { ok: true, data: { state: 'idle', muted: false } };
      if (msg.type === 'YOGI_GET_WAKEWORD_STATE') return { ok: true, data: { enabled: false, state: 'off' } };
      return { ok: true, data: [] };
    },
  });

  const sandbox = {
    document: doc,
    window: { close() {}, addEventListener() {}, removeEventListener() {} },
    chrome: chromeObj,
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

  for (const rel of [
    'extension/i18n/ko.js',
    'extension/i18n/en.js',
    'extension/i18n/index.js',
    'extension/ui/theme-sync.js',
    'extension/content/pet-renderer.js',
    'extension/sidepanel.js',
  ]) {
    vm.runInNewContext(fs.readFileSync(path.join(rootDir, rel), 'utf8'), sandbox);
  }
  await new Promise((r) => setTimeout(r, 40));

  // 1. Rail collapse toggle persists yogiRailCollapsed
  assert.equal(shellEl.dataset.railCollapsed, 'false');
  railToggleBtn.click();
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(shellEl.dataset.railCollapsed, 'true');
  assert.equal(local.store.yogiRailCollapsed, true);
  railToggleBtn.click();
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(shellEl.dataset.railCollapsed, 'false');
  assert.equal(local.store.yogiRailCollapsed, false);

  // 2. Clicking options inside #spTeammateCreator does NOT close the drawer and updates data-selected in-place
  multiTabBtn.click();
  assert.equal(tmCreatorEl.hidden, false);
  const orbBtn = tmShapeRow.children.find((b) => b.dataset.shape === 'orb');
  const coralBtn = tmColorRow.children.find((b) => b.dataset.color === '#ef4444');
  const crownBtn = tmAccRow.children.find((b) => b.dataset.accessory === 'crown');
  const winkBtn = tmEyesRow.children.find((b) => b.dataset.eyes === 'wink');
  const tplBtn = tmTemplatesRow.children[0];
  assert.ok(orbBtn && coralBtn && crownBtn && winkBtn && tplBtn);

  tplBtn.click();
  orbBtn.click();
  coralBtn.click();
  winkBtn.click();
  crownBtn.click();
  assert.equal(tmCreatorEl.hidden, false, 'Creator drawer MUST remain open on option clicks');
  assert.equal(orbBtn.isConnected, true, 'Clicked option button must NOT be destroyed mid-click');
  assert.equal(orbBtn.dataset.selected, 'true');
  assert.equal(coralBtn.dataset.selected, 'true');
  assert.equal(winkBtn.dataset.selected, 'true');
  assert.equal(crownBtn.dataset.selected, 'true');
});

test('v2.5 Side Panel Live Voice non-flicker: micLevel/interim transcript updates #spVoiceBar without rebuilding #spTimeline', async () => {
  const { doc, body, register } = createInteractiveDom();
  const shellEl = register('spShell', 'div', body, { class: 'sp-shell' });
  const railEl = register('spTeammateRail', 'aside', shellEl);
  register('spRailList', 'div', railEl);
  const multiTabBtn = register('spMultiTabBtn', 'button', railEl);
  register('spMultiTabBadge', 'span', multiTabBtn);
  register('spTeammateCreator', 'section', shellEl, { hidden: true });
  register('spRailToggleBtn', 'button', shellEl);
  register('spAvatarBtn', 'button', shellEl);
  register('spStatusChip', 'span', shellEl);
  register('spStatusText', 'span', shellEl);
  register('spPlanBtn', 'button', shellEl);
  register('spSignedOut', 'section', shellEl, { hidden: true });
  const timelineEl = register('spTimeline', 'main', shellEl);
  const voiceBarEl = register('spVoiceBar', 'div', shellEl, { hidden: true });
  const voiceWaveEl = register('spVoiceWave', 'span', voiceBarEl);
  for (let i = 0; i < 5; i += 1) voiceWaveEl.appendChild(doc.createElement('i'));
  const voiceBarTextEl = register('spVoiceBarText', 'span', voiceBarEl);
  register('spMuteVoiceBtn', 'button', voiceBarEl);
  register('spStopVoiceBtn', 'button', voiceBarEl);
  const formEl = register('spForm', 'form', shellEl);
  register('spInput', 'input', formEl);
  register('spVoiceBtn', 'button', formEl);
  register('spSendBtn', 'button', formEl);

  const mock = makeMockChrome({
    local: { yogiPlanIsPaid: true },
    onSendMessage: async (msg) => {
      if (msg.type === 'YOGI_GET_STATUS') return { ok: true, data: { state: 'signed_in', plan: 'pro', isPaid: true, usage: { unit: 'krw', used: 0, limit: 8900 } } };
      if (msg.type === 'YOGI_TEAMMATES_LIST') return { ok: true, data: { plan: 'pro', cap: 2, teammates: [{ id: 'tm_default', slot: 0, isDefault: true, name: '요기', shape: 'cursor', color: '#885cf5', eyes: 'classic', accessory: 'none' }] } };
      if (msg.type === 'YOGI_GET_ALL_TASKS') {
        return {
          ok: true,
          data: {
            t1: {
              taskId: 't1',
              teammateId: 'tm_default',
              status: 'running',
              liveStatus: '작업 중',
              plan: [{ title: '검색', status: 'active' }],
              messages: [{ role: 'user', text: '도와줘' }],
            },
          },
        };
      }
      if (msg.type === 'YOGI_GET_VOICE_STATE') return { ok: true, data: { state: 'listening', muted: false } };
      if (msg.type === 'YOGI_GET_WAKEWORD_STATE') return { ok: true, data: { enabled: false, state: 'off' } };
      return { ok: true, data: [] };
    },
  });

  const sandbox = {
    document: doc,
    window: { close() {}, addEventListener() {}, removeEventListener() {} },
    chrome: mock.chromeObj,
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

  for (const rel of [
    'extension/i18n/ko.js',
    'extension/i18n/en.js',
    'extension/i18n/index.js',
    'extension/ui/theme-sync.js',
    'extension/content/pet-renderer.js',
    'extension/sidepanel.js',
  ]) {
    vm.runInNewContext(fs.readFileSync(path.join(rootDir, rel), 'utf8'), sandbox);
  }
  await new Promise((r) => setTimeout(r, 40));

  assert.equal(voiceBarEl.hidden, false);
  const firstMountedBubble = timelineEl.children[0];
  assert.ok(firstMountedBubble);

  // Send 15 micLevel / interim transcript bursts — #spTimeline MUST NOT be rebuilt!
  for (let i = 1; i <= 15; i += 1) {
    for (const fn of mock.runtimeListeners) {
      fn({ type: 'YOGI_VOICE_EVENT', micLevel: 0.2 + i * 0.04, transcript: `중간 자막 ${i}` });
    }
  }
  assert.equal(timelineEl.children[0], firstMountedBubble, 'micLevel/interim transcript MUST NOT rebuild #spTimeline');
  assert.equal(voiceBarTextEl.textContent, '중간 자막 15');

  // New task card mounts with .gb-enter on first render, then suppresses .gb-enter on subsequent progress updates for same taskId
  for (const fn of mock.runtimeListeners) {
    fn({
      type: 'YOGI_TASKS_UPDATED',
      focusTaskId: 't2',
      tasksById: {
        t2: {
          taskId: 't2',
          teammateId: 'tm_default',
          status: 'running',
          liveStatus: '화면 보는 중',
          plan: [{ title: '검색', status: 'active' }],
          messages: [{ role: 'user', text: '새 작업' }],
        },
      },
    });
  }
  const firstLiveCard = timelineEl.querySelector('.sp-tier-a, .sp-tier-b, .yogi-step-live');
  assert.ok(firstLiveCard);
  assert.match(firstLiveCard.className, /\bgb-enter\b/, 'First mount of live task card should animate with .gb-enter');

  for (const fn of mock.runtimeListeners) {
    fn({
      type: 'YOGI_TASKS_UPDATED',
      focusTaskId: 't2',
      tasksById: {
        t2: {
          taskId: 't2',
          teammateId: 'tm_default',
          status: 'running',
          liveStatus: '클릭 중',
          plan: [{ title: '검색', status: 'done' }, { title: '결과', status: 'active' }],
          messages: [{ role: 'user', text: '새 작업' }],
        },
      },
    });
  }
  const updatedLiveCard = timelineEl.querySelector('.sp-tier-a, .sp-tier-b, .yogi-step-live');
  assert.ok(updatedLiveCard);
  assert.doesNotMatch(updatedLiveCard.className, /\bgb-enter\b/, 'Mounted live card for same taskId must suppress .gb-enter');
  assert.equal(updatedLiveCard.dataset.noReenter, 'true');
});

test('v2.5 Orchestrator: cleanupFinishedTaskTabs ungroups & restores favicon on done/error/stopTask, and broadcasts YOGI_TASK_CONFETTI', async () => {
  const prevChrome = globalThis.chrome;
  const mock = makeMockChrome({
    sync: { confettiEnabled: true },
    tabsById: {
      10: { id: 10, windowId: 1, groupId: 42, url: 'https://example.com' },
      11: { id: 11, windowId: 1, groupId: 42, url: 'https://example.org' },
    },
  });
  globalThis.chrome = mock.chromeObj;
  try {
    const orch = await import(`../../extension/background/orchestrator.js?v25=${Date.now()}`);

    // 1. cleanupFinishedTaskTabs restores favicon & ungroups idle tab
    await orch.cleanupFinishedTaskTabs({ taskId: 'done_1', activeTabId: 10, childTabIds: [], status: 'done' });
    assert.ok(mock.tabMessages.some((m) => m.tabId === 10 && m.msg.type === 'YOGI_SET_TAB_FAVICON' && m.msg.active === false));
    assert.ok(mock.ungroupedTabIds.includes(10));

    // 2. maybeTriggerTaskConfetti broadcasts YOGI_TASK_CONFETTI to Side Panel ONLY (never host tabs) when confettiEnabled !== false
    const sent = await orch.maybeTriggerTaskConfetti({
      taskId: 'done_1',
      status: 'done',
      activeTabId: 10,
      teammate: { color: '#52c47c' },
    });
    assert.equal(sent, true);
    assert.ok(mock.runtimeMessages.some((m) => m.type === 'YOGI_TASK_CONFETTI' && m.color === '#52c47c'));
    assert.equal(
      mock.tabMessages.some((m) => m.msg?.type === 'YOGI_TASK_CONFETTI'),
      false,
      'Chat-only confetti must NOT send YOGI_TASK_CONFETTI to host tabs',
    );

    // 3. Respects confettiEnabled: false
    await mock.sync.set({ confettiEnabled: false });
    const prevCount = mock.runtimeMessages.length;
    const skipped = await orch.maybeTriggerTaskConfetti({
      taskId: 'done_2',
      status: 'done',
      activeTabId: 10,
      teammate: { color: '#ef4444' },
    });
    assert.equal(skipped, false);
    assert.equal(mock.runtimeMessages.length, prevCount);

    // 4. Verify orchestrator.js invokes cleanupFinishedTaskTabs on done (finish/maxSteps/guide), error, and stopTask, and never injects content/confetti.js into host tabs
    const orchSrc = fs.readFileSync(path.join(rootDir, 'extension/background/orchestrator.js'), 'utf8');
    const cleanupCalls = orchSrc.match(/await\s+cleanupFinishedTaskTabs\(/g) || [];
    assert.ok(cleanupCalls.length >= 4, `Expected cleanupFinishedTaskTabs on maxSteps, done, error, stopTask (found ${cleanupCalls.length})`);
    assert.match(orchSrc, /stopTask[\s\S]*?cleanupFinishedTaskTabs/);
    assert.match(orchSrc, /'ui\/theme-sync\.js'/);
    assert.doesNotMatch(orchSrc, /'content\/confetti\.js'/, 'orchestrator.js must NOT inject content/confetti.js into host tabs');
  } finally {
    globalThis.chrome = prevChrome;
  }
});

test('v2.5 Confetti library: pure API mounts <canvas>, respects prefers-reduced-motion, and cleans up', async () => {
  const { doc, body } = createInteractiveDom();
  const src = fs.readFileSync(path.join(rootDir, 'extension/content/confetti.js'), 'utf8');
  assert.doesNotMatch(src, /chrome\.runtime\.onMessage/, 'confetti.js must remain pure without duplicate runtime listeners');

  const sandbox = {
    document: doc,
    innerWidth: 800,
    innerHeight: 600,
    devicePixelRatio: 1,
    performance: { now: () => Date.now() },
    matchMedia: () => ({ matches: false }),
    setTimeout,
    clearTimeout,
    console,
  };
  sandbox.globalThis = sandbox;
  vm.runInNewContext(src, sandbox);

  const res = sandbox.YogiConfetti.burst({ color: '#52c47c', durationMs: 400 });
  assert.equal(res.ok, true);
  const canvas = body.querySelector('[data-yogi-confetti="true"]');
  assert.ok(canvas, 'Confetti burst must mount <canvas data-yogi-confetti="true">');
  await new Promise((r) => setTimeout(r, 150));
  assert.equal(body.querySelector('[data-yogi-confetti="true"]'), null, 'Confetti canvas must remove itself after burst');

  // Reduced motion skips burst cleanly
  sandbox.matchMedia = () => ({ matches: true });
  const skipped = sandbox.YogiConfetti.burst({ color: '#ef4444' });
  assert.equal(skipped.ok, false);
  assert.equal(skipped.skipped, 'reduced_motion');
});

test('v2.5 Background Index: registers uninstall survey URL, handles YOGI_OPEN_BILLING_PORTAL & wakeword/guide routes', async () => {
  const prevChrome = globalThis.chrome;
  const prevFetch = globalThis.fetch;
  const mock = makeMockChrome({
    local: {
      yogiV2Session: {
        origin: 'https://zozcmydtvlqinyvevigs.supabase.co',
        userId: '11111111-1111-4111-8111-111111111111',
        accessToken: 'test.jwt.token',
        refreshToken: 'refresh_tok',
        expiresAt: Date.now() + 3600_000,
      },
    },
    tabsById: {
      5: { id: 5, windowId: 1, active: true, url: 'https://example.com' },
    },
  });
  globalThis.chrome = mock.chromeObj;
  globalThis.fetch = async (url, init) => {
    const href = String(url);
    if (href.endsWith('/functions/v1/yogi-api')) {
      const body = JSON.parse(init.body);
      if (body.action === 'billing_portal') {
        return Response.json({ url: 'https://polar.sh/portal/test_session', provider: 'polar' });
      }
      if (body.action === 'status') {
        return Response.json({ plan: 'pro', isPaid: true });
      }
    }
    return Response.json({});
  };

  try {
    await import(`../../extension/background/index.js?v25=${Date.now()}`);
    assert.ok(
      mock.uninstallUrls.includes('https://docs.google.com/forms/d/e/1FAIpQLSe7oJUaZhT3rH0RNQ01X8_Q776CA8P889arVkCNYdBq4UZE9Q/viewform'),
      'Service worker boot must call chrome.runtime.setUninstallURL with Google Form URL'
    );

    const listener = mock.runtimeListeners[0];
    assert.equal(typeof listener, 'function');

    const callSw = (msg) => new Promise((resolve) => {
      listener(msg, {}, resolve);
    });

    const portalResp = await callSw({ type: 'YOGI_OPEN_BILLING_PORTAL' });
    assert.equal(portalResp.ok, true);
    assert.equal(portalResp.data.url, 'https://polar.sh/portal/test_session');
    assert.equal(portalResp.data.provider, 'polar');

    const wwEnable = await callSw({ type: 'YOGI_WAKEWORD_ENABLE', locale: 'ko' });
    assert.equal(wwEnable.ok, true);
    assert.equal(mock.sync.store.wakeWordEnabled, true);

    const wwState = await callSw({ type: 'YOGI_GET_WAKEWORD_STATE' });
    assert.equal(wwState.ok, true);
    assert.equal(wwState.data.enabled, true);

    const wwDisable = await callSw({ type: 'YOGI_WAKEWORD_DISABLE' });
    assert.equal(wwDisable.ok, true);
    assert.equal(wwDisable.state, 'off');
    assert.equal(mock.sync.store.wakeWordEnabled, false);

    const guideStart = await callSw({ type: 'YOGI_START_FIRST_USE_GUIDE', tabId: 5 });
    assert.equal(guideStart.ok, true);
    assert.equal(guideStart.data.active, true);
    assert.equal(guideStart.data.step, 1);
  } finally {
    globalThis.chrome = prevChrome;
    globalThis.fetch = prevFetch;
  }
});

test('v2.5 Background Index regression: concurrent YOGI_WAKEWORD_ENABLE + storage.onChanged creates single offscreen doc & starts wake-word once', async () => {
  const prevChrome = globalThis.chrome;
  const prevFetch = globalThis.fetch;

  let offscreenExists = false;
  let offscreenCreating = false;
  let createdCount = 0;
  let startCount = 0;
  const storageListeners = [];

  const mock = makeMockChrome({
    local: {
      yogiV2Session: {
        origin: 'https://zozcmydtvlqinyvevigs.supabase.co',
        userId: '11111111-1111-4111-8111-111111111111',
        accessToken: 'test.jwt.token',
        refreshToken: 'refresh_tok',
        expiresAt: Date.now() + 3600_000,
      },
    },
    onSendMessage: async (msg) => {
      if (msg?.target === 'offscreen' && msg?.type === 'OFFSCREEN_WAKEWORD_START') {
        startCount += 1;
        await new Promise((r) => setTimeout(r, 15));
        return { ok: true, state: 'listening' };
      }
      return { ok: true };
    },
  });

  mock.chromeObj.storage.onChanged = {
    addListener(fn) {
      storageListeners.push(fn);
    },
  };
  mock.chromeObj.runtime.getContexts = async () => (offscreenExists ? [{ contextType: 'OFFSCREEN_DOCUMENT' }] : []);
  mock.chromeObj.offscreen.createDocument = async () => {
    if (offscreenExists || offscreenCreating) {
      throw new Error('Only a single offscreen document may be created.');
    }
    offscreenCreating = true;
    createdCount += 1;
    await new Promise((r) => setTimeout(r, 20));
    offscreenCreating = false;
    offscreenExists = true;
  };

  globalThis.chrome = mock.chromeObj;
  globalThis.fetch = async () => Response.json({});

  try {
    await import(`../../extension/background/index.js?v25reg=${Date.now()}`);
    const listener = mock.runtimeListeners[0];
    assert.equal(typeof listener, 'function');
    assert.ok(storageListeners.length >= 1);

    const callSw = (msg) => new Promise((resolve) => listener(msg, {}, resolve));

    // Trigger YOGI_WAKEWORD_ENABLE and storage.onChanged concurrently
    const enablePromise = callSw({ type: 'YOGI_WAKEWORD_ENABLE', locale: 'ko' });
    await mock.sync.set({ wakeWordEnabled: true });
    for (const fn of storageListeners) {
      fn({ wakeWordEnabled: { oldValue: false, newValue: true } }, 'sync');
    }

    const enableResp = await enablePromise;
    await new Promise((r) => setTimeout(r, 40));

    assert.equal(enableResp.ok, true);
    assert.equal(enableResp.state, 'listening');
    assert.equal(createdCount, 1, 'MV3 offscreen document must be created at most once');
    assert.equal(startCount, 1, 'OFFSCREEN_WAKEWORD_START must be dispatched once across concurrent triggers');

    const stateResp = await callSw({ type: 'YOGI_GET_WAKEWORD_STATE' });
    assert.equal(stateResp.ok, true);
    assert.equal(stateResp.data.state, 'listening');
  } finally {
    globalThis.chrome = prevChrome;
    globalThis.fetch = prevFetch;
  }
});

test('v2.5 Paywall & Settings: sign-in-first checkout (plus double-charge guard), billing portal, footer link, and toggles', async () => {
  const { doc, body } = createInteractiveDom();
  const createdTabs = [];
  const sentMessages = [];
  let signedInNow = false;
  let nextStatus = { state: 'signed_in', plan: 'free', isPaid: false, trial: false };

  const chromeMock = {
    storage: {
      local: createStorageArea(),
      sync: createStorageArea(),
      onChanged: { addListener() {} },
    },
    tabs: {
      create: (opts) => {
        createdTabs.push(opts.url);
      },
    },
    runtime: {
      sendMessage: async (msg) => {
        sentMessages.push(msg.type);
        if (msg.type === 'YOGI_SIGN_IN') {
          signedInNow = true;
          return { ok: true, data: nextStatus };
        }
        if (msg.type === 'YOGI_GET_STATUS') {
          return { ok: true, data: signedInNow ? nextStatus : { state: 'signed_out' } };
        }
        if (msg.type === 'YOGI_START_CHECKOUT') {
          return { ok: true, data: { url: 'https://buy.polar.sh/signed_in_first' } };
        }
        if (msg.type === 'YOGI_OPEN_BILLING_PORTAL') {
          return { ok: true, data: { url: 'https://polar.sh/portal/retention', provider: 'polar' } };
        }
        return { ok: true };
      },
    },
  };

  const sandbox = {
    document: doc,
    window: {},
    chrome: chromeMock,
    console,
    setTimeout,
    clearTimeout,
    Promise,
  };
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

  // 1. Signed-out user clicking Pro checkout triggers YOGI_SIGN_IN -> YOGI_START_CHECKOUT
  let syncedStatus = null;
  sandbox.YogiPaywall.openPaywallModal({
    locale: 'ko',
    status: { state: 'signed_out' },
    initialStep: 3,
    onStatusUpdated: (st) => {
      syncedStatus = st;
    },
  });
  const proCta = body.querySelector('.sw-plan-cta');
  assert.ok(proCta);
  proCta.click();
  await new Promise((r) => setTimeout(r, 30));

  assert.deepEqual(
    sentMessages.filter((t) => t === 'YOGI_SIGN_IN' || t === 'YOGI_START_CHECKOUT'),
    ['YOGI_SIGN_IN', 'YOGI_START_CHECKOUT']
  );
  assert.equal(syncedStatus?.plan, 'free');
  assert.equal(createdTabs[0], 'https://buy.polar.sh/signed_in_first');

  // 2. If signed-in account is ALREADY subscribed to Pro/Max, checkout is blocked (no double charge!)
  sentMessages.length = 0;
  createdTabs.length = 0;
  signedInNow = false;
  nextStatus = { state: 'signed_in', plan: 'pro', isPaid: true, trial: false };
  sandbox.YogiPaywall.openPaywallModal({
    locale: 'en',
    status: { state: 'signed_out' },
    initialStep: 3,
  });
  body.querySelector('.sw-plan-cta').click();
  await new Promise((r) => setTimeout(r, 30));
  assert.ok(sentMessages.includes('YOGI_SIGN_IN'));
  assert.equal(sentMessages.includes('YOGI_START_CHECKOUT'), false, 'Already subscribed account must NOT be double-charged');
  assert.equal(createdTabs.length, 0);
  body.querySelector('#yogiSuperwallOverlay')?.remove();

  // 3. openRetentionModal calls YOGI_OPEN_BILLING_PORTAL on [data-ret="proceed"]
  sentMessages.length = 0;
  createdTabs.length = 0;
  sandbox.YogiPaywall.openRetentionModal({
    locale: 'en',
    status: { state: 'signed_in', plan: 'pro', isPaid: true, usage: { limit: 8900 } },
  });
  const proceedBtn = body.querySelector('[data-ret="proceed"]');
  assert.equal(proceedBtn.tagName, 'BUTTON');
  proceedBtn.click();
  await new Promise((r) => setTimeout(r, 30));
  assert.ok(sentMessages.includes('YOGI_OPEN_BILLING_PORTAL'));
  assert.equal(createdTabs[0], 'https://polar.sh/portal/retention');

  // 4. Settings HTML & JS include footer landing link, Confetti toggle, Wake-word toggle, Billing Portal button & working preview
  const settingsHtml = fs.readFileSync(path.join(rootDir, 'extension/settings.html'), 'utf8');
  const settingsJs = fs.readFileSync(path.join(rootDir, 'extension/settings.js'), 'utf8');
  const studioJs = fs.readFileSync(path.join(rootDir, 'extension/ui/character-studio.js'), 'utf8');

  assert.match(settingsHtml, /class="settings-footer"[\s\S]*https:\/\/yogi-yogi\.vercel\.app\//);
  assert.match(settingsHtml, /id="confettiToggle"/);
  assert.match(settingsHtml, /id="wakeWordToggle"/);
  assert.match(settingsHtml, /id="openBillingPortalBtn"/);
  assert.match(settingsJs, /YOGI_OPEN_BILLING_PORTAL/);
  assert.match(settingsJs, /YOGI_SIGN_IN[\s\S]*YOGI_START_CHECKOUT/);
  assert.match(settingsJs, /isTierAlreadyCovered/);
  assert.match(studioJs, /data-cs="previewWorkingBtn"/);
});
