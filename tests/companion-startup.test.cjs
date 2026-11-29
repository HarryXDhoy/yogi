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
    YeopjariConfig: {},
    YeopjariProviders: {},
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
    assert.equal(context.__yeopjariLoaded, true);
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

for (const missing of ['typing.js', 'model-picker.js', 'voice.js', 'account-ui.js']) {
  test('the same document recovers after initial injection without ' + missing, () => {
    const doc = page();
    doc.inject(files.filter(name => name !== missing));
    assert.equal(doc.listeners.length, 0);
    assert.notEqual(doc.context.__yeopjariLoaded, true);
    doc.inject();
    doc.assertReady();
  });
}

test('a legacy loaded flag without a working listener does not block recovery', () => {
  const doc = page();
  doc.context.__yeopjariLoaded = true;
  doc.inject();
  doc.assertReady();
});

test('a standby receiver and a stale loaded flag still allow exactly one panel listener', () => {
  const doc = page();
  const inbox = doc.context.chrome.runtime.onMessage;
  const standby = () => {};
  inbox.addListener(standby);
  doc.context.__yeopjariLoaded = true;
  doc.inject();
  const panel = doc.context.__yogiPanelListener;
  assert.ok(inbox.hasListener(standby));
  assert.ok(inbox.hasListener(panel));
  doc.inject();
  assert.equal(doc.context.__yogiPanelListener, panel);
  let probe;
  panel({type:'routeProbe'},{id:'yogi'}, value=>{probe=value;});
  assert.equal(probe.url,'https://example.test/help');
});

test('opening the tab picker as a local file does not initialize the companion', () => {
  const doc = page('file:///tmp/extension/tab-picker.html');
  doc.inject();
  assert.equal(doc.listeners.length, 0);
  assert.notEqual(doc.context.__yeopjariLoaded, true);
});
