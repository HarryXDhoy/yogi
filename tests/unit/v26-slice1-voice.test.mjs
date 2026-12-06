import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

import { createHandler } from '../../supabase/functions/yogi-api/handler.mjs';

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
      this._listeners = new Map();
      this._innerHTML = '';
      this._textContent = '';
      this._shadowRoot = null;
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

    attachShadow() {
      const sr = new SimElement('shadow-root');
      sr.host = this;
      this._shadowRoot = sr;
      return sr;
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
          if (k === 'hidden') child.hidden = true;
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
      if (child.id) byId.set(child.id, child);
      return child;
    }
    append(...nodes) {
      for (const n of nodes) {
        if (typeof n === 'string') this._textContent += n;
        else if (n) this.appendChild(n);
      }
    }
    remove() {
      if (!this.parentNode) return;
      this.parentNode.children = this.parentNode.children.filter((c) => c !== this);
      this.parentNode.childNodes = this.parentNode.childNodes.filter((c) => c !== this);
      this.parentNode = null;
      this.parentElement = null;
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
    dispatch(type, extra = {}) {
      const list = this._listeners.get(type) || [];
      const ev = {
        type,
        target: this,
        currentTarget: this,
        preventDefault() {},
        stopPropagation() {},
        ...extra,
      };
      for (const fn of [...list]) fn(ev);
    }
    click() {
      this.dispatch('click');
    }
    focus() {}
    scrollIntoView() {
      this.scrolledIntoView = true;
    }
  }

  const docEl = new SimElement('html');
  const head = new SimElement('head');
  const body = new SimElement('body');
  docEl.appendChild(head);
  docEl.appendChild(body);

  const doc = {
    documentElement: docEl,
    head,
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

function makeEnv(overrides = {}) {
  const vars = {
    SUPABASE_URL: 'https://test.supabase.co',
    SUPABASE_ANON_KEY: 'anon-key-test',
    SUPABASE_SERVICE_ROLE_KEY: 'service-role-key',
    YOGI_MODEL_API_KEY: 'sk-test-openai-key',
    YOGI_MODEL_BASE_URL: 'https://api.openai.com/v1',
    ...overrides,
  };
  return (key) => vars[key];
}

function makeApiRequest(body, { auth = 'Bearer valid-google-jwt', origin = 'chrome-extension://pkdhonmhnimkehmfdklgkgjieaeiiolc' } = {}) {
  const headers = { 'content-type': 'application/json' };
  if (auth) headers.authorization = auth;
  if (origin) headers.origin = origin;
  return new Request('https://test.supabase.co/functions/v1/yogi-api', {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  });
}

// ==================== 1. Backend wake_check Tests ====================

test('v2.6 Slice 1 Backend wake_check: enforces auth, strict OpenAI /v1/audio/transcriptions with gpt-4o-mini-transcribe, prompt hint, size cap, rate limit, and zero billing RPCs', async () => {
  const rpcCalls = [];
  const openAiCalls = [];

  const send = async (url, init) => {
    const href = String(url);
    if (href.includes('/auth/v1/user')) {
      const auth = init?.headers?.authorization || '';
      if (auth === 'Bearer valid-user-1') {
        return Response.json({
          id: '11111111-1111-4111-8111-111111111111',
          email: 'user1@example.com',
          app_metadata: { provider: 'google', providers: ['google'] },
          identities: [{ provider: 'google' }],
        });
      }
      if (auth === 'Bearer valid-user-2') {
        return Response.json({
          id: '22222222-2222-4222-8222-222222222222',
          email: 'user2@example.com',
          app_metadata: { provider: 'google', providers: ['google'] },
          identities: [{ provider: 'google' }],
        });
      }
      return Response.json({ message: 'Invalid JWT' }, { status: 401 });
    }
    if (href.includes('/rest/v1/rpc/')) {
      rpcCalls.push(href);
      return Response.json({ allowed: true });
    }
    if (href === 'https://api.openai.com/v1/audio/transcriptions') {
      const form = init.body;
      const model = form.get('model');
      const prompt = form.get('prompt');
      const language = form.get('language');
      const file = form.get('file');
      openAiCalls.push({
        url: href,
        auth: init.headers.authorization,
        model,
        prompt,
        language,
        fileName: file?.name,
        fileType: file?.type,
        fileSize: file?.size,
      });
      return Response.json({ text: '요기야' });
    }
    throw new Error(`Unexpected outbound URL: ${href}`);
  };

  const handler = createHandler(makeEnv({ YOGI_WAKE_CHECK_PER_MIN: '3' }), send);
  const sampleAudioB64 = Buffer.from('fake-webm-opus-audio-bytes').toString('base64');

  // 1) Unauthenticated request -> 401
  const unauthRes = await handler(makeApiRequest({ action: 'wake_check', audioBase64: sampleAudioB64 }, { auth: '' }));
  assert.equal(unauthRes.status, 401);

  // 2) Authenticated valid request -> calls OpenAI /v1/audio/transcriptions with gpt-4o-mini-transcribe + prompt hint, zero billing RPCs
  const okRes = await handler(makeApiRequest({
    action: 'wake_check',
    audioBase64: sampleAudioB64,
    mimeType: 'audio/webm;codecs=opus',
    locale: 'ko',
  }, { auth: 'Bearer valid-user-1' }));
  assert.equal(okRes.status, 200);
  const okBody = await okRes.json();
  assert.equal(okBody.transcript, '요기야');
  assert.equal(okBody.model, 'gpt-4o-mini-transcribe');
  assert.equal(openAiCalls.length, 1);
  assert.equal(openAiCalls[0].url, 'https://api.openai.com/v1/audio/transcriptions');
  assert.equal(openAiCalls[0].model, 'gpt-4o-mini-transcribe');
  assert.equal(openAiCalls[0].prompt, '요기야, 요기, Hey Yogi');
  assert.equal(openAiCalls[0].language, 'ko');
  assert.equal(openAiCalls[0].fileName, 'wake.webm');
  assert.equal(rpcCalls.length, 0, 'wake_check must NEVER call billing/quota RPCs');

  // 3) Oversized audio (> 256 KB) -> 413 audio_too_large
  const hugeAudioB64 = Buffer.alloc(256 * 1024 + 32, 0x41).toString('base64');
  const bigRes = await handler(makeApiRequest({
    action: 'wake_check',
    audioBase64: hugeAudioB64,
    mimeType: 'audio/webm',
  }, { auth: 'Bearer valid-user-1' }));
  assert.equal(bigRes.status, 413);
  const bigBody = await bigRes.json();
  assert.equal(bigBody.code, 'audio_too_large');

  // 4) Rate limit: user-1 already made 2 requests (cap = 3); 3rd passes, 4th -> 429 rate_limited
  const thirdRes = await handler(makeApiRequest({
    action: 'wake_check',
    audioBase64: sampleAudioB64,
    locale: 'en',
  }, { auth: 'Bearer valid-user-1' }));
  assert.equal(thirdRes.status, 200);
  assert.equal(openAiCalls[1].language, 'en');

  const fourthRes = await handler(makeApiRequest({
    action: 'wake_check',
    audioBase64: sampleAudioB64,
  }, { auth: 'Bearer valid-user-1' }));
  assert.equal(fourthRes.status, 429);
  const fourthBody = await fourthRes.json();
  assert.equal(fourthBody.code, 'rate_limited');

  // Different user has independent rate bucket
  const user2Res = await handler(makeApiRequest({
    action: 'wake_check',
    audioBase64: sampleAudioB64,
  }, { auth: 'Bearer valid-user-2' }));
  assert.equal(user2Res.status, 200);
  assert.equal(rpcCalls.length, 0);

  // 5) Strict OpenAI API boundary: non-OpenAI base URL rejected with 503 setup
  const badOriginHandler = createHandler(makeEnv({ YOGI_MODEL_BASE_URL: 'https://evil.example.com/v1' }), send);
  const badRes = await badOriginHandler(makeApiRequest({
    action: 'wake_check',
    audioBase64: sampleAudioB64,
  }, { auth: 'Bearer valid-user-1' }));
  assert.equal(badRes.status, 503);
  const badBody = await badRes.json();
  assert.equal(badBody.code, 'setup');
});

// ==================== 2. Offscreen Dual-Engine Wake Detection Tests ====================

function createOffscreenVoiceHarness({
  speechRecAvailable = true,
  acceptTrackArg = true,
  micDenied = false,
  onRuntimeMessage = null,
} = {}) {
  const runtimeMessages = [];
  const runtimeListeners = [];
  const intervals = new Map();
  let nextIntervalId = 1;
  let nowMs = 100_000;
  let currentRmsByte = 128; // 128 -> silence (0 RMS), 180 -> speech (~0.40 RMS)

  const createdTracks = [];
  const createdAudioCtxs = [];
  const createdRecs = [];
  const createdRecorders = [];

  class FakeAudioContext {
    constructor() {
      this.closed = false;
      this.currentTime = 0;
      this.destination = {};
      createdAudioCtxs.push(this);
    }
    createMediaStreamSource() {
      return { connect() {} };
    }
    createAnalyser() {
      return {
        fftSize: 256,
        frequencyBinCount: 128,
        getByteTimeDomainData(buf) {
          buf.fill(currentRmsByte);
        },
      };
    }
    createOscillator() {
      return {
        type: 'sine',
        frequency: { setValueAtTime() {} },
        connect() {},
        start() {},
        stop() {},
      };
    }
    createGain() {
      return {
        gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} },
        connect() {},
      };
    }
    close() {
      this.closed = true;
    }
  }

  class FakeSpeechRecognition {
    constructor() {
      this.continuous = false;
      this.interimResults = false;
      this.maxAlternatives = 1;
      this.lang = '';
      this.startedWithTrack = undefined;
      this.stopped = false;
      this.aborted = false;
      createdRecs.push(this);
    }
    start(track) {
      if (track !== undefined && !acceptTrackArg) {
        throw new TypeError('start takes 0 arguments');
      }
      this.startedWithTrack = track ?? null;
      queueMicrotask(() => this.onstart?.());
    }
    stop() {
      this.stopped = true;
    }
    abort() {
      this.aborted = true;
    }
  }

  class FakeMediaRecorder {
    static isTypeSupported(mime) {
      return mime === 'audio/webm;codecs=opus' || mime === 'audio/webm';
    }
    constructor(stream, opts = {}) {
      this.stream = stream;
      this.mimeType = opts.mimeType || 'audio/webm';
      this.state = 'inactive';
      createdRecorders.push(this);
    }
    start() {
      this.state = 'recording';
    }
    stop() {
      if (this.state === 'inactive') return;
      this.state = 'inactive';
      const chunk = new Blob([new Uint8Array([1, 2, 3, 4, 5, 6])], { type: this.mimeType });
      this.ondataavailable?.({ data: chunk });
      this.onstop?.();
    }
  }

  const fakeGetUserMediaCalls = [];
  const navigatorMock = {
    mediaDevices: {
      async getUserMedia(constraints) {
        fakeGetUserMediaCalls.push(constraints);
        if (micDenied) {
          const err = new Error('Permission denied');
          err.name = 'NotAllowedError';
          throw err;
        }
        const track = {
          kind: 'audio',
          readyState: 'live',
          stopped: false,
          stop() {
            this.stopped = true;
            this.readyState = 'ended';
          },
        };
        createdTracks.push(track);
        return {
          getTracks: () => [track],
          getAudioTracks: () => [track],
        };
      },
    },
  };

  const sandbox = {
    console,
    document: { getElementById: () => null },
    navigator: navigatorMock,
    AudioContext: FakeAudioContext,
    MediaRecorder: FakeMediaRecorder,
    Blob,
    Uint8Array,
    btoa,
    atob,
    Date: { now: () => nowMs },
    setInterval: (fn, ms) => {
      const id = nextIntervalId++;
      intervals.set(id, { fn, ms });
      return id;
    },
    clearInterval: (id) => {
      intervals.delete(id);
    },
    setTimeout: (fn) => {
      const id = nextIntervalId++;
      intervals.set(`t:${id}`, { fn });
      return id;
    },
    clearTimeout: (id) => {
      intervals.delete(`t:${id}`);
    },
    chrome: {
      runtime: {
        sendMessage: async (msg) => {
          const snapshot = {
            ...msg,
            _allTracksStoppedAtEmit: createdTracks.length > 0 && createdTracks.every((t) => t.stopped),
          };
          runtimeMessages.push(snapshot);
          if (onRuntimeMessage) return onRuntimeMessage(msg);
          return { ok: true };
        },
        onMessage: {
          addListener(fn) {
            runtimeListeners.push(fn);
          },
        },
      },
    },
  };
  if (speechRecAvailable) {
    sandbox.webkitSpeechRecognition = FakeSpeechRecognition;
  }
  sandbox.globalThis = sandbox;

  for (const rel of [
    'extension/offscreen/voice-core.js',
    'extension/offscreen/wakeword-core.js',
    'extension/offscreen/voice.js',
  ]) {
    vm.runInNewContext(fs.readFileSync(path.join(rootDir, rel), 'utf8'), sandbox);
  }

  const sendOffscreen = (msg) => new Promise((resolve) => {
    const ret = runtimeListeners[0]({ target: 'offscreen', ...msg }, {}, resolve);
    if (ret === false) {
      // synchronous sendResponse already invoked
    }
  });

  const tickVad = (advanceMs = 150) => {
    nowMs += advanceMs;
    for (const [k, entry] of [...intervals.entries()]) {
      if (typeof k === 'number') entry.fn();
    }
  };

  return {
    sendOffscreen,
    tickVad,
    setSpeechLevel: (speaking) => {
      currentRmsByte = speaking ? 185 : 128;
    },
    runtimeMessages,
    createdTracks,
    createdAudioCtxs,
    createdRecs,
    createdRecorders,
    fakeGetUserMediaCalls,
    intervals,
  };
}

test('v2.6 Slice 1 Offscreen Voice: retains active wakeStream, passes track to Engine A (with fallback), releases mic before OFFSCREEN_WAKEWORD_DETECTED, and cleans up on STOP', async () => {
  // 1) Permission denied returns permission_required cleanly
  const denied = createOffscreenVoiceHarness({ micDenied: true });
  const deniedRes = await denied.sendOffscreen({ type: 'OFFSCREEN_WAKEWORD_START', locale: 'ko' });
  assert.equal(deniedRes.ok, false);
  assert.equal(deniedRes.state, 'permission_required');

  // 2) Active stream retained + track passed to SpeechRecognition + mic released BEFORE OFFSCREEN_WAKEWORD_DETECTED
  const h = createOffscreenVoiceHarness({ acceptTrackArg: true });
  const startRes = await h.sendOffscreen({ type: 'OFFSCREEN_WAKEWORD_START', locale: 'ko' });
  assert.equal(startRes.ok, true);
  assert.equal(startRes.state, 'listening');
  assert.equal(h.fakeGetUserMediaCalls.length, 1);
  assert.deepEqual(JSON.parse(JSON.stringify(h.fakeGetUserMediaCalls[0])), {
    audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
  });
  assert.equal(h.createdTracks.length, 1);
  assert.equal(h.createdTracks[0].stopped, false, 'wakeStream track must stay open while listening');
  assert.equal(h.createdRecs.length, 1);
  assert.equal(h.createdRecs[0].startedWithTrack, h.createdTracks[0], 'Engine A receives active audio track');

  // Simulate Engine A detecting "요기야"
  h.createdRecs[0].onresult({
    resultIndex: 0,
    results: [{ isFinal: false, length: 1, 0: { transcript: '요기야' } }],
  });

  const detected = h.runtimeMessages.find((m) => m.type === 'OFFSCREEN_WAKEWORD_DETECTED');
  assert.ok(detected, 'Must emit OFFSCREEN_WAKEWORD_DETECTED');
  assert.equal(detected.phrase, '요기야');
  assert.equal(detected._allTracksStoppedAtEmit, true, 'wakeStream tracks MUST be stopped BEFORE emitting OFFSCREEN_WAKEWORD_DETECTED');
  assert.equal(h.createdRecs[0].stopped, true);
  assert.equal(h.createdAudioCtxs[0].closed, true);

  // 3) Track-arg rejection falls back cleanly to rec.start() and OFFSCREEN_WAKEWORD_STOP tears down everything
  const fb = createOffscreenVoiceHarness({ acceptTrackArg: false });
  const fbStart = await fb.sendOffscreen({ type: 'OFFSCREEN_WAKEWORD_START', locale: 'en' });
  assert.equal(fbStart.ok, true);
  assert.equal(fb.createdRecs[0].startedWithTrack, null, 'Falls back cleanly to parameterless rec.start()');
  assert.equal(fb.createdRecs[0].lang, 'en-US');

  const stopRes = await fb.sendOffscreen({ type: 'OFFSCREEN_WAKEWORD_STOP' });
  assert.equal(stopRes.ok, true);
  assert.equal(stopRes.state, 'off');
  assert.equal(fb.createdTracks[0].stopped, true);
  assert.equal(fb.createdAudioCtxs[0].closed, true);
  assert.equal([...fb.intervals.keys()].filter((k) => typeof k === 'number').length, 0);
});

test('v2.6 Slice 1 Offscreen Voice: switches from Engine A to Engine B VAD fallback on >=2 silent speech bursts or errors, sends zero traffic during silence, and triggers wake match on VAD burst', async () => {
  const burstsSent = [];
  const h = createOffscreenVoiceHarness({
    onRuntimeMessage: async (msg) => {
      if (msg.type === 'OFFSCREEN_WAKEWORD_AUDIO_BURST') {
        burstsSent.push(msg);
        return { ok: true, transcript: '요기야' };
      }
      return { ok: true };
    },
  });

  const res = await h.sendOffscreen({ type: 'OFFSCREEN_WAKEWORD_START', locale: 'ko' });
  assert.equal(res.ok, true);

  // Silence produces zero network traffic
  h.setSpeechLevel(false);
  for (let i = 0; i < 6; i++) h.tickVad(150);
  assert.equal(burstsSent.length, 0);
  assert.equal(h.createdRecorders.length, 0);

  // Speech burst #1 (600ms speech + 450ms silence) with zero Engine A onresult -> still Engine A
  h.setSpeechLevel(true);
  for (let i = 0; i < 5; i++) h.tickVad(150);
  h.setSpeechLevel(false);
  for (let i = 0; i < 4; i++) h.tickVad(150);
  assert.equal(h.runtimeMessages.some((m) => m.engine === 'vad_fallback'), false);

  // Speech burst #2 (600ms speech + 450ms silence) with zero Engine A onresult -> switches to Engine B VAD fallback!
  h.setSpeechLevel(true);
  for (let i = 0; i < 5; i++) h.tickVad(150);
  h.setSpeechLevel(false);
  for (let i = 0; i < 4; i++) h.tickVad(150);
  const fallbackState = h.runtimeMessages.find((m) => m.type === 'OFFSCREEN_WAKEWORD_STATE' && m.engine === 'vad_fallback');
  assert.ok(fallbackState, 'Must auto-switch to vad_fallback after 2 silent speech bursts');
  assert.equal(fallbackState.fallbackReason, 'silent_bursts');

  // Silence in VAD mode still produces zero network traffic
  h.setSpeechLevel(false);
  for (let i = 0; i < 5; i++) h.tickVad(150);
  assert.equal(burstsSent.length, 0);

  // Speech burst #3 in VAD mode records WebM/Opus burst -> sends OFFSCREEN_WAKEWORD_AUDIO_BURST -> triggers wake detection + mic release!
  h.setSpeechLevel(true);
  for (let i = 0; i < 5; i++) h.tickVad(150); // 750ms speech
  h.setSpeechLevel(false);
  for (let i = 0; i < 4; i++) h.tickVad(150); // 600ms silence -> stop recorder
  await new Promise((r) => setTimeout(r, 25));

  assert.equal(burstsSent.length, 1);
  assert.ok(burstsSent[0].audioBase64.length > 0);
  assert.equal(burstsSent[0].mimeType, 'audio/webm;codecs=opus');
  const detected = h.runtimeMessages.find((m) => m.type === 'OFFSCREEN_WAKEWORD_DETECTED');
  assert.ok(detected, 'VAD burst matching "요기야" must emit OFFSCREEN_WAKEWORD_DETECTED');
  assert.equal(detected.engine, 'vad_fallback');
  assert.equal(detected._allTracksStoppedAtEmit, true, 'wakeStream must be released BEFORE OFFSCREEN_WAKEWORD_DETECTED in VAD mode');

  // Verify Engine A aborted >= 2 times also triggers automatic fallback
  const errHarness = createOffscreenVoiceHarness();
  await errHarness.sendOffscreen({ type: 'OFFSCREEN_WAKEWORD_START', locale: 'ko' });
  errHarness.createdRecs[0].onerror({ error: 'aborted' });
  assert.equal(errHarness.runtimeMessages.some((m) => m.engine === 'vad_fallback'), false, '1st aborted does not switch yet');
  errHarness.createdRecs[0].onerror({ error: 'aborted' });
  assert.ok(errHarness.runtimeMessages.some((m) => m.engine === 'vad_fallback'), '2nd aborted switches to vad_fallback');
  await errHarness.sendOffscreen({ type: 'OFFSCREEN_WAKEWORD_STOP' });

  // Verify service-not-allowed and unavailable SpeechRecognition both switch to vad_fallback cleanly
  const svcErrHarness = createOffscreenVoiceHarness();
  await svcErrHarness.sendOffscreen({ type: 'OFFSCREEN_WAKEWORD_START', locale: 'ko' });
  svcErrHarness.createdRecs[0].onerror({ error: 'service-not-allowed' });
  assert.ok(svcErrHarness.runtimeMessages.some((m) => m.engine === 'vad_fallback'));
  await svcErrHarness.sendOffscreen({ type: 'OFFSCREEN_WAKEWORD_STOP' });

  const noSrHarness = createOffscreenVoiceHarness({ speechRecAvailable: false });
  const noSrStart = await noSrHarness.sendOffscreen({ type: 'OFFSCREEN_WAKEWORD_START', locale: 'en' });
  assert.equal(noSrStart.ok, true);
  assert.equal(noSrStart.engine, 'vad_fallback');
  assert.equal(noSrHarness.createdTracks.length, 1);
  assert.equal(noSrHarness.createdTracks[0].stopped, false);
  await noSrHarness.sendOffscreen({ type: 'OFFSCREEN_WAKEWORD_STOP' });
  assert.equal(noSrHarness.createdTracks[0].stopped, true);
});

// ==================== 3. Background Surface Routing, Badge & Handoff Tests ====================

function makeBackgroundMock({ tabsById = {}, hasOriginPerm = true } = {}) {
  const local = createStorageArea({
    yogiV2Session: {
      origin: 'https://zozcmydtvlqinyvevigs.supabase.co',
      userId: '11111111-1111-4111-8111-111111111111',
      accessToken: 'test.jwt.token',
      refreshToken: 'refresh_tok',
      expiresAt: Date.now() + 3600_000,
    },
  });
  const sync = createStorageArea({ locale: 'ko', voiceStyle: 'gentle' });
  const session = createStorageArea();
  const runtimeMessages = [];
  const tabMessages = [];
  const runtimeListeners = [];
  const connectListeners = [];
  const sidePanelOpenCalls = [];
  const badgeTexts = [];
  const badgeColors = [];
  const executedScripts = [];
  const tabsMap = new Map(Object.entries(tabsById).map(([k, v]) => [Number(k), { ...v }]));

  const chromeObj = {
    i18n: { getUILanguage: () => 'ko' },
    action: {
      setIcon: async () => {},
      setBadgeText: async ({ text }) => { badgeTexts.push(text); },
      setBadgeBackgroundColor: async ({ color }) => { badgeColors.push(color); },
    },
    sidePanel: {
      setPanelBehavior: async () => {},
      open: async (opts) => { sidePanelOpenCalls.push(opts); },
      close: async () => {},
    },
    permissions: {
      contains: async () => hasOriginPerm,
      request: async () => hasOriginPerm,
      onAdded: { addListener() {} },
      onRemoved: { addListener() {} },
    },
    scripting: {
      getRegisteredContentScripts: async () => [],
      registerContentScripts: async () => {},
      unregisterContentScripts: async () => {},
      executeScript: async (opts) => {
        executedScripts.push(opts);
        return [];
      },
    },
    commands: { onCommand: { addListener() {} } },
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
      setUninstallURL: async () => {},
      getContexts: async () => [],
      sendMessage: async (msg) => {
        runtimeMessages.push(msg);
        if (msg?.target === 'offscreen' && msg?.type === 'OFFSCREEN_VOICE_CONNECT') {
          return { ok: true };
        }
        return { ok: true };
      },
      onMessage: { addListener(fn) { runtimeListeners.push(fn); } },
      onConnect: { addListener(fn) { connectListeners.push(fn); } },
      onStartup: { addListener() {} },
      onInstalled: { addListener() {} },
      openOptionsPage() {},
    },
    tabs: {
      get: async (id) => tabsMap.get(Number(id)) || null,
      query: async (q) => {
        const list = [...tabsMap.values()];
        if (q?.active) return list.filter((t) => t.active);
        if (Number.isInteger(q?.windowId)) return list.filter((t) => t.windowId === q.windowId);
        return list;
      },
      create: async (opts) => ({ id: 999, windowId: 1, ...opts }),
      update: async (id, patch) => ({ id, ...patch }),
      sendMessage: async (tabId, msg) => {
        tabMessages.push({ tabId, msg });
        if (msg?.type === 'YOGI_PING') {
          const alreadyInjected = executedScripts.some((s) => s.target?.tabId === tabId);
          if (alreadyInjected) return { mounted: true };
          throw new Error('Receiving end does not exist');
        }
        return { ok: true };
      },
      onCreated: { addListener() {} },
      onRemoved: { addListener() {} },
      onUpdated: { addListener() {} },
      onActivated: { addListener() {} },
    },
    tabGroups: {
      get: async () => null,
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
      create: async () => 'n1',
      clear: async () => true,
      onClicked: { addListener() {} },
    },
  };

  return {
    chromeObj,
    tabsMap,
    runtimeMessages,
    tabMessages,
    runtimeListeners,
    connectListeners,
    sidePanelOpenCalls,
    badgeTexts,
    badgeColors,
    executedScripts,
  };
}

test('v2.6 Slice 1 Background Routing: Side Panel closed -> bottom_bar without chrome.sidePanel.open(), open -> sidepanel, restricted -> toolbar badge, and mid-session handoff', async () => {
  const prevChrome = globalThis.chrome;
  const prevFetch = globalThis.fetch;

  const mock = makeBackgroundMock({
    tabsById: {
      10: { id: 10, windowId: 1, active: true, url: 'https://example.com', title: 'Example' },
      20: { id: 20, windowId: 2, active: false, url: 'chrome://extensions', title: 'Extensions' },
    },
    hasOriginPerm: true,
  });

  globalThis.chrome = mock.chromeObj;
  globalThis.fetch = async (url, init) => {
    const href = String(url);
    if (href.endsWith('/functions/v1/yogi-api')) {
      const body = JSON.parse(init.body);
      if (body.action === 'status') return Response.json({ plan: 'pro', isPaid: true });
      if (body.action === 'realtime_session') {
        return Response.json({
          clientSecret: 'ephemeral_tok',
          webrtcUrl: 'https://api.openai.com/v1/realtime/calls?model=gpt-realtime-2.1-mini',
        });
      }
      if (body.action === 'wake_check') {
        return Response.json({ transcript: '요기야', model: 'gpt-4o-mini-transcribe' });
      }
    }
    return Response.json({});
  };

  try {
    await import(`../../extension/background/index.js?v26s1=${Date.now()}`);
    const swListener = mock.runtimeListeners[0];
    const callSw = (msg, sender = {}) => new Promise((resolve) => swListener(msg, sender, resolve));

    // Verify OFFSCREEN_WAKEWORD_AUDIO_BURST relays to yogi-api wake_check
    const burstResp = await callSw({
      type: 'OFFSCREEN_WAKEWORD_AUDIO_BURST',
      audioBase64: Buffer.from('abc').toString('base64'),
      mimeType: 'audio/webm',
      locale: 'ko',
    });
    assert.equal(burstResp.ok, true);
    assert.equal(burstResp.transcript, '요기야');

    // Branch B: Side Panel is CLOSED on window 1 -> routes to bottom_bar, mounts overlay hidden, NEVER calls chrome.sidePanel.open()
    const wakeClosed = await callSw({ type: 'OFFSCREEN_WAKEWORD_DETECTED', phrase: '요기야' });
    assert.equal(wakeClosed.ok, true);
    assert.equal(wakeClosed.surface, 'bottom_bar');
    assert.equal(mock.sidePanelOpenCalls.length, 0, 'Must NEVER call chrome.sidePanel.open() when Side Panel is closed');
    assert.ok(mock.executedScripts.some((s) => s.target?.tabId === 10), 'Must mount content overlay on non-restricted active tab');
    assert.ok(
      mock.tabMessages.some((m) => m.tabId === 10 && m.msg.type === 'YOGI_VOICE_EVENT' && m.msg.surface === 'bottom_bar'),
      'Must broadcast YOGI_VOICE_EVENT with surface: bottom_bar to active tab'
    );

    // Mid-session handoff: Side Panel opens on window 1 while bottom_bar voice is active!
    let disconnectFn = null;
    let portMsgFn = null;
    const fakePort = {
      name: 'yogi-sidepanel',
      postMessage() {},
      onMessage: { addListener(fn) { portMsgFn = fn; } },
      onDisconnect: { addListener(fn) { disconnectFn = fn; } },
    };
    mock.connectListeners[0](fakePort);
    portMsgFn({ type: 'YOGI_SIDEPANEL_HELLO', windowId: 1 });
    await new Promise((r) => setTimeout(r, 15));

    assert.ok(
      mock.tabMessages.some((m) => m.tabId === 10 && m.msg.type === 'YOGI_VOICE_EVENT' && m.msg.surface === 'sidepanel' && m.msg.handoff === true),
      'Opening Side Panel mid-session must hand off surface to sidepanel'
    );

    // Stop voice session before testing Branch A
    await callSw({ type: 'YOGI_VOICE_STOP' });

    // Branch A: Side Panel IS open on window 1 -> routes to sidepanel
    mock.runtimeMessages.length = 0;
    const wakeOpen = await callSw({ type: 'OFFSCREEN_WAKEWORD_DETECTED', phrase: '요기야' });
    assert.equal(wakeOpen.ok, true);
    assert.equal(wakeOpen.surface, 'sidepanel');
    assert.equal(mock.sidePanelOpenCalls.length, 0);
    assert.ok(
      mock.runtimeMessages.some((m) => m.type === 'YOGI_VOICE_EVENT' && m.surface === 'sidepanel'),
      'Branch A must broadcast YOGI_VOICE_EVENT with surface: sidepanel'
    );
    await callSw({ type: 'YOGI_VOICE_STOP' });

    // Close Side Panel port & switch active tab to restricted chrome://extensions page
    disconnectFn();
    mock.tabsMap.get(10).active = false;
    mock.tabsMap.get(20).active = true;
    mock.badgeTexts.length = 0;

    const wakeRestricted = await callSw({ type: 'OFFSCREEN_WAKEWORD_DETECTED', phrase: '요기야' });
    assert.equal(wakeRestricted.ok, true);
    assert.equal(wakeRestricted.surface, 'bottom_bar');
    assert.equal(mock.sidePanelOpenCalls.length, 0);
    assert.ok(mock.badgeTexts.includes('LIVE'), 'Restricted page voice session must show active toolbar badge');

    // Ending session clears toolbar badge
    await callSw({ type: 'OFFSCREEN_VOICE_STATE', state: 'ended' });
    assert.equal(mock.badgeTexts.at(-1), '', 'Ending voice session must clear toolbar badge');
  } finally {
    globalThis.chrome = prevChrome;
    globalThis.fetch = prevFetch;
  }
});

// ==================== 4. Content Bottom Live Voice Chat Dock Tests ====================

test('v2.6 Slice 1 Content Live Chat Dock: renders #yogi-live-chat-dock on bottom_bar without opening Companion Panel, updates bars/transcripts, supports mute/open-panel/stop, and hides on ended or handoff', async () => {
  const { doc, body } = createInteractiveDom();
  const sentMessages = [];
  const runtimeListeners = [];
  const subtitleCalls = [];
  const mountedAvatars = [];

  const sandbox = {
    console,
    document: doc,
    window: { addEventListener() {} },
    location: { href: 'https://example.com/' },
    setTimeout,
    clearTimeout,
    requestAnimationFrame: (fn) => fn(),
    matchMedia: () => ({ matches: false, addEventListener() {} }),
    YogiPetRenderer: {
      normalizeCharacter: (c) => ({ color: c?.color || '#885cf5', shape: 'cursor' }),
      mountAvatar: (el, opts) => {
        const ctrl = {
          el,
          state: opts.state,
          states: [opts.state],
          setState(next) {
            this.state = next;
            this.states.push(next);
          },
          destroy() {},
        };
        mountedAvatars.push(ctrl);
        return ctrl;
      },
    },
    YogiThemeSync: {
      resolveThemeIsDark: () => false,
      applyAccentTheme() {},
    },
    chrome: {
      runtime: {
        getURL: (p) => `chrome-extension://test/${p}`,
        sendMessage: async (msg) => {
          sentMessages.push(msg);
          if (msg.type === 'YOGI_VOICE_MUTE') return { ok: true, muted: Boolean(msg.muted) };
          return { ok: true };
        },
        onMessage: { addListener(fn) { runtimeListeners.push(fn); } },
      },
      storage: {
        sync: createStorageArea({ locale: 'ko', yogiCharacter: { name: '요기', color: '#885cf5' } }),
        local: createStorageArea({ yogiPlanIsPaid: true }),
        onChanged: { addListener() {} },
      },
    },
  };
  sandbox.globalThis = sandbox;

  // Load i18n, voice-client, companion-panel, stub Overlay/Observer/Executor, then content/index.js
  for (const rel of [
    'extension/i18n/ko.js',
    'extension/i18n/en.js',
    'extension/i18n/index.js',
    'extension/content/voice-client.js',
    'extension/content/companion-panel.js',
  ]) {
    vm.runInNewContext(fs.readFileSync(path.join(rootDir, rel), 'utf8'), sandbox);
  }

  sandbox.YogiContent.Observer = { getQuickContext: () => ({}), observe: () => ({}), getSomItems: () => [] };
  sandbox.YogiContent.SomOverlay = { mount() {}, show: () => 0, hide() {} };
  sandbox.YogiContent.Executor = { execute: async () => ({ outcome: 'ok' }) };
  sandbox.YogiContent.Overlay = {
    isMounted: () => true,
    mount() {},
    setSubtitlesEnabled() {},
    setCharacter() {},
    setDriving() {},
    updateLocale() {},
    clearAnnotations() {},
    showVoiceSubtitle(text) { subtitleCalls.push({ kind: 'show', text }); },
    hideVoiceSubtitle() { subtitleCalls.push({ kind: 'hide' }); },
  };

  vm.runInNewContext(fs.readFileSync(path.join(rootDir, 'extension/content/index.js'), 'utf8'), sandbox);

  const host = doc.getElementById('yogi-v2-shadow-host');
  assert.ok(host?._shadowRoot);
  const shadow = host._shadowRoot;
  const liveDock = shadow.querySelector('#yogi-live-chat-dock');
  const companionDock = shadow.querySelector('.yogi-dock-layer');
  const companionPanel = shadow.querySelector('.yogi-panel');
  assert.ok(liveDock, '#yogi-live-chat-dock must be mounted inside Shadow DOM');
  assert.equal(liveDock.hidden, true, 'Initially hidden');

  const sendContentMsg = (msg) => runtimeListeners[0](msg, {}, () => {});

  // Background hides Companion Panel and starts bottom_bar live voice
  sendContentMsg({ type: 'YOGI_SYNC_UI', hidePanel: true, prefs: { locale: 'ko' } });
  sendContentMsg({
    type: 'YOGI_VOICE_EVENT',
    state: 'listening',
    surface: 'bottom_bar',
    micLevel: 0.72,
    userTranscript: '오늘 날씨 알려줘',
    transcript: '서울은 맑고 18도예요.',
  });

  assert.equal(liveDock.hidden, false, '#yogi-live-chat-dock must appear on bottom_bar voice event');
  assert.equal(companionDock.hidden, true, 'Regular companion dock remains hidden');
  assert.equal(companionPanel.hidden, true, 'Expanded companion panel remains hidden');
  assert.equal(host.getAttribute('data-yogi-panel-visible'), 'false');
  assert.equal(subtitleCalls.some((c) => c.kind === 'show'), false, 'Overlay voice subtitle must not collide with bottom_bar dock');

  const userLine = liveDock.querySelector('[data-role="liveUserLine"]');
  const yogiLine = liveDock.querySelector('[data-role="liveYogiLine"]');
  assert.equal(userLine.hidden, false);
  assert.match(userLine.textContent, /오늘 날씨 알려줘/);
  assert.match(yogiLine.textContent, /서울은 맑고 18도예요\./);

  const liveAvatarCtrl = mountedAvatars.find((a) => a.el === liveDock.querySelector('[data-role="liveAvatar"]'));
  assert.ok(liveAvatarCtrl, 'Living Yogi avatar mounted inside #yogi-live-chat-dock');
  assert.equal(liveAvatarCtrl.state, 'running', 'Avatar runs lively bounce during listening/speaking');

  const bars = liveDock.querySelector('[data-role="liveBars"]').querySelectorAll('i');
  assert.equal(bars.length, 5);
  assert.ok(parseInt(bars[1].style.height, 10) > 10, 'Mic level bars respond to live micLevel');

  // Mute button toggles and sends YOGI_VOICE_MUTE
  const muteBtn = liveDock.querySelector('[data-act="liveMute"]');
  muteBtn.click();
  await new Promise((r) => setTimeout(r, 10));
  assert.ok(sentMessages.some((m) => m.type === 'YOGI_VOICE_MUTE' && m.muted === true));
  assert.equal(muteBtn.getAttribute('aria-pressed'), 'true');

  // Surface handoff to sidepanel hides #yogi-live-chat-dock cleanly
  sendContentMsg({ type: 'YOGI_VOICE_EVENT', state: 'listening', surface: 'sidepanel', handoff: true });
  assert.equal(liveDock.hidden, true, 'Handoff to sidepanel must hide #yogi-live-chat-dock');

  // Re-show bottom_bar, then verify YOGI_SIDEPANEL_STATE open: true also hides it
  sendContentMsg({ type: 'YOGI_VOICE_EVENT', state: 'speaking', surface: 'bottom_bar', transcript: '안녕!' });
  assert.equal(liveDock.hidden, false);
  sendContentMsg({ type: 'YOGI_SIDEPANEL_STATE', open: true });
  assert.equal(liveDock.hidden, true, 'Opening Side Panel must hide #yogi-live-chat-dock');

  // Re-show bottom_bar, then verify Open Panel button sends YOGI_OPEN_SIDEPANEL_FROM_VOICE and hides dock
  sendContentMsg({ type: 'YOGI_VOICE_EVENT', state: 'listening', surface: 'bottom_bar' });
  assert.equal(liveDock.hidden, false);
  liveDock.querySelector('[data-act="liveOpenPanel"]').click();
  assert.equal(liveDock.hidden, true);
  assert.ok(sentMessages.some((m) => m.type === 'YOGI_OPEN_SIDEPANEL_FROM_VOICE'));

  // Re-show bottom_bar, then verify ended / error hides dock cleanly
  sendContentMsg({ type: 'YOGI_VOICE_EVENT', state: 'listening', surface: 'bottom_bar' });
  assert.equal(liveDock.hidden, false);
  sendContentMsg({ type: 'YOGI_VOICE_EVENT', state: 'ended', surface: 'bottom_bar' });
  assert.equal(liveDock.hidden, true, 'Voice ended must hide #yogi-live-chat-dock');

  sendContentMsg({ type: 'YOGI_VOICE_EVENT', state: 'connecting', surface: 'bottom_bar' });
  assert.equal(liveDock.hidden, false);
  sendContentMsg({ type: 'YOGI_VOICE_EVENT', state: 'error', error: 'fail', surface: 'bottom_bar' });
  assert.equal(liveDock.hidden, true, 'Voice error must hide #yogi-live-chat-dock');
});

// ==================== 5. Permission UX Tests (Side Panel -> Settings #wakeWordSection) ====================

test('v2.6 Slice 1 Permission UX: Side Panel opens Settings #wakeWordSection on prompt/denied, and Settings one-click button grants mic, stops test track, and enables wake word', async () => {
  // Check Side Panel routes to section: 'wakeWordSection'
  const sidepanelSrc = fs.readFileSync(path.join(rootDir, 'extension/sidepanel.js'), 'utf8');
  assert.match(sidepanelSrc, /type:\s*'YOGI_OPEN_SETTINGS',\s*section:\s*'wakeWordSection'/);

  // Check Settings HTML includes #wakeWordSection & #wakeWordGrantBtn
  const settingsHtml = fs.readFileSync(path.join(rootDir, 'extension/settings.html'), 'utf8');
  assert.match(settingsHtml, /id="wakeWordSection"[\s\S]*?id="wakeWordGrantBtn"/);

  // Run real settings.js in interactive DOM with location.hash = '#wakeWordSection'
  const { doc, register } = createInteractiveDom();
  const ids = [
    'savedToast', 'settingsTrialBannerSlot', 'legacyProUpgradeBanner',
    'signedOutCard', 'signedInCard', 'accountName', 'accountEmail',
    'openBillingPortalBtn', 'manageSubBtn', 'activePlanLabel', 'allowanceNumbers',
    'allowanceFill', 'allowanceReset', 'plansSection', 'priceFree', 'pricePro',
    'priceMax', 'openPaywallBtn', 'upgradeProBtn', 'upgradeMaxBtn', 'billingError',
    'voiceSelect', 'wakeword', 'wakeWordSection', 'wakeWordToggle', 'wakeWordStatusLabel',
    'wakeWordGrantBtn', 'confettiToggle', 'confettiStatusLabel', 'characterStudioMount',
    'settingsSignInBtn', 'signOutBtn', 'refreshStatusBtn', 'changeShortcutBtn', 'openWelcomeBtn',
  ];
  for (const id of ids) {
    const tag = id.endsWith('Btn') ? 'button' : (id.endsWith('Toggle') ? 'input' : 'div');
    register(id, tag);
  }
  doc.getElementById('wakeWordGrantBtn').hidden = true;

  const sentMessages = [];
  const syncArea = createStorageArea({ locale: 'ko', wakeWordEnabled: false });
  const testTrack = { stopped: false, stop() { this.stopped = true; } };
  let gumCalls = 0;

  const sandbox = {
    console,
    document: doc,
    window: {},
    location: { hash: '#wakeWordSection', search: '' },
    URLSearchParams,
    setTimeout,
    clearTimeout,
    matchMedia: () => ({ matches: false, addEventListener() {} }),
    navigator: {
      permissions: { query: async () => ({ state: 'prompt' }) },
      mediaDevices: {
        getUserMedia: async () => {
          gumCalls += 1;
          return { getTracks: () => [testTrack] };
        },
      },
    },
    chrome: {
      i18n: { getUILanguage: () => 'ko' },
      storage: {
        sync: syncArea,
        local: createStorageArea(),
        onChanged: { addListener() {} },
      },
      runtime: {
        getURL: (p) => `chrome-extension://test/${p}`,
        sendMessage: async (msg) => {
          sentMessages.push(msg);
          if (msg.type === 'YOGI_GET_STATUS') return { ok: true, data: { state: 'signed_in', plan: 'pro', isPaid: true, usage: { used: 0, limit: 8900 } } };
          if (msg.type === 'YOGI_GET_WAKEWORD_STATE') return { ok: true, data: { enabled: false, state: 'off' } };
          if (msg.type === 'YOGI_WAKEWORD_ENABLE') return { ok: true, state: 'listening' };
          return { ok: true };
        },
        onMessage: { addListener() {} },
      },
      tabs: { create() {} },
    },
  };
  sandbox.globalThis = sandbox;

  for (const rel of [
    'extension/i18n/ko.js',
    'extension/i18n/en.js',
    'extension/i18n/index.js',
    'extension/ui/theme-sync.js',
    'extension/settings.js',
  ]) {
    vm.runInNewContext(fs.readFileSync(path.join(rootDir, rel), 'utf8'), sandbox);
  }
  await new Promise((r) => setTimeout(r, 30));

  const wakeRow = doc.getElementById('wakeword');
  const grantBtn = doc.getElementById('wakeWordGrantBtn');
  const toggle = doc.getElementById('wakeWordToggle');
  assert.equal(wakeRow.dataset.highlighted, 'true', '#wakeWordSection hash must highlight wake-word row');
  assert.equal(wakeRow.scrolledIntoView, true, '#wakeWordSection hash must scroll into view');
  assert.equal(grantBtn.hidden, false, 'One-click grant button must be visible when permission is prompt / focused');
  assert.equal(grantBtn.textContent, '마이크 권한 허용 및 호출 대기 켜기');

  // Click one-click grant button -> runs getUserMedia, stops test track, calls YOGI_WAKEWORD_ENABLE
  grantBtn.click();
  await new Promise((r) => setTimeout(r, 30));

  assert.equal(gumCalls, 1);
  assert.equal(testTrack.stopped, true, 'Test microphone track must be stopped immediately');
  assert.equal(syncArea.store.wakeWordEnabled, true);
  assert.ok(sentMessages.some((m) => m.type === 'YOGI_WAKEWORD_ENABLE'));
  assert.equal(toggle.checked, true);
  assert.equal(grantBtn.hidden, true, 'Grant button hides once wake-word is actively listening');
});
