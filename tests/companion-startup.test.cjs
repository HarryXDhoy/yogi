const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const extension = path.resolve(__dirname, '../extension');
const read = (name) => readFileSync(path.join(extension, name), 'utf8');
const manifest = JSON.parse(read('manifest.json'));

function workerFiles() {
  const event = { addListener() {} };
  const worker = vm.createContext({
    importScripts() {},
    YogiConfig: {},
    YogiProviders: {},
    chrome: {
      action: { onClicked: event },
      storage: { onChanged: event },
      runtime: { onMessage: event, getURL: (name) => 'chrome-extension://yogi/' + name },
    },
  });
  vm.runInContext(read('background.js'), worker, { filename: 'background.js' });
  return Array.from(vm.runInContext('files', worker));
}

const files = workerFiles();

function page(url = 'https://example.test/help') {
  const listeners = [];
  const location = new URL(url);
  const runtime = {
    id: 'yogi',
    getManifest: () => manifest,
    onMessage: {
      addListener: (listener) => listeners.push(listener),
      hasListener: (listener) => listeners.includes(listener),
      hasListeners: () => listeners.length > 0,
    },
  };
  const context = vm.createContext({ chrome: { runtime }, location, document: { title: '도움말' }, URL });
  function inject(scripts = files) {
    for (const name of scripts) {
      vm.runInContext(read(name), context, { filename: name });
    }
  }
  function assertReady() {
    assert.equal(listeners.length, 1);
    assert.equal(context.__yogiLoaded, true);
    let reply;
    listeners[0]({ type: 'routeProbe' }, { id: runtime.id }, (value) => { reply = value; });
    assert.equal(reply?.url, url);
    assert.equal(reply?.title, '도움말');
  }
  return { context, listeners, inject, assertReady };
}

test('the worker bundle installs one working companion after repeated injection', () => {
  const doc = page();
  doc.inject();
  doc.assertReady();
  doc.inject();
  doc.assertReady();
});

for (const missing of ['typing.js', 'model-picker.js', 'voice.js']) {
  test('the same document recovers after initial injection without ' + missing, () => {
    const doc = page();
    doc.inject(files.filter(name => name !== missing));
    assert.equal(doc.listeners.length, 0);
    assert.notEqual(doc.context.__yogiLoaded, true);
    doc.inject();
    doc.assertReady();
  });
}

test('a legacy loaded flag without a working listener does not block recovery', () => {
  const doc = page();
  doc.context.__yogiLoaded = true;
  doc.inject();
  doc.assertReady();
});

test('opening the tab picker as a local file does not initialize the companion', () => {
  const doc = page('file:///tmp/extension/tab-picker.html');
  doc.inject();
  assert.equal(doc.listeners.length, 0);
  assert.notEqual(doc.context.__yogiLoaded, true);
});

test('the companion answers color and logo-corner broadcasts so the worker keeps the document registered', () => {
  const doc = page();
  doc.inject();
  for (const msg of [{ type: 'color', color: '#123456' }, { type: 'logoCorner', corner: 'top-left' }]) {
    let reply;
    doc.listeners[0](msg, { id: 'yogi' }, (value) => { reply = value; });
    assert.equal(reply?.ok, true, msg.type);
  }
});

test('first install opens the settings tab once without touching updates', async () => {
  const event = { addListener() {} };
  const installed = [];
  const created = [];
  const worker = vm.createContext({
    importScripts() {},
    URL,
    URLSearchParams,
    YogiConfig: { defaults: { chatgpt: { mode: 'subscription' } } },
    YogiProviders: {},
    chrome: {
      action: { onClicked: event },
      storage: { onChanged: event },
      tabs: {
        async query() { return []; },
        async create(opts) { created.push({ ...opts }); return { id: 1 }; },
        async update() {},
      },
      runtime: {
        onMessage: event,
        onInstalled: { addListener: (fn) => installed.push(fn) },
        getURL: (name) => 'chrome-extension://yogi/' + name,
      },
    },
  });
  vm.runInContext(read('background.js'), worker, { filename: 'background.js' });
  assert.equal(installed.length, 1);
  installed[0]({ reason: 'update' });
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(created.length, 0);
  installed[0]({ reason: 'install' });
  await new Promise((r) => setTimeout(r, 0));
  assert.deepEqual(created, [{ url: 'chrome-extension://yogi/settings.html', active: true }]);
});
