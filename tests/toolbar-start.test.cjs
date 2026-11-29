const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const background = readFileSync(path.join(__dirname, '../extension/background.js'), 'utf8');
const startURL = 'chrome-extension://yogi/start.html';

function toolbar() {
  const opened = [], messages = [], scripts = [], tabs = new Map();
  const controls = {ack:{ok:true}};
  const ignoredEvent = {addListener() {}};
  let clicked, seq = 100;
  function add(id, windowId, url, extras = {}) {
    const tab = {id, windowId, url, active:true, status:'complete', ...extras};
    tabs.set(id, tab);
    return tab;
  }
  function activate(id) {
    const current = tabs.get(id);
    for (const tab of tabs.values()) {
      if (tab.windowId === current.windowId) tab.active = tab.id === id;
    }
    return {...current};
  }
  const chrome = {
    action:{
      onClicked:{addListener(fn) { clicked = fn; }},
      setBadgeText:async () => {}, setTitle:async () => {},
    },
    storage:{session:{}, onChanged:ignoredEvent},
    runtime:{
      id:'yogi', getURL:name => 'chrome-extension://yogi/'+name, onMessage:ignoredEvent,
      async getContexts(filter) {
        return [...tabs.values()].filter(t => t.url?.startsWith('chrome-extension://yogi/') &&
          (!filter.documentUrls || filter.documentUrls.includes(t.url)) &&
          (!filter.windowIds || filter.windowIds.includes(t.windowId)) &&
          (!filter.contextTypes || filter.contextTypes.includes('TAB')))
          .map(t => ({tabId:t.id,windowId:t.windowId,documentUrl:t.url,contextType:'TAB'}));
      },
    },
    tabs:{
      async get(id) {
        const tab = tabs.get(id);
        if (!tab) throw Error('No tab with id');
        return {...tab};
      },
      async query(filter) {
        return [...tabs.values()].filter(t =>
          (filter.windowId === undefined || filter.windowId === t.windowId) &&
          (filter.active === undefined || filter.active === t.active) &&
          (!filter.url || filter.url === t.url)).map(t => ({...t}));
      },
      async create(spec) {
        opened.push({...spec});
        const tab = add(++seq, spec.windowId, spec.url);
        if (spec.active !== false) return activate(tab.id);
        return {...tab};
      },
      async update(id, changes) {
        if (changes.url) throw Error('toolbar must preserve the invoking page');
        return changes.active ? activate(id) : {...tabs.get(id)};
      },
      async sendMessage(id, msg, target) {
        messages.push({id,type:msg.type,target:{...target}});
        return controls.ack;
      },
    },
    scripting:{
      async executeScript({target, func, files}) {
        const tab = tabs.get(target.tabId);
        const frame = {frameId:0,documentId:'doc-'+tab.id};
        scripts.push({id:tab.id,files});
        if (tab.denied) throw Error('Cannot access contents of the page');
        if (func) frame.result = vm.runInNewContext('('+String(func)+')()', {
          document:{contentType:tab.contentType || 'text/plain',visibilityState:'visible'},
          location:new URL(tab.url || 'https://example.org/readme'),
        });
        return [frame];
      },
    },
  };
  const ctx = vm.createContext({chrome, importScripts() {}, URL, YogiConfig:{},
    YogiAgentVision:{grant:async () => false}, YogiAgentSession:{resume:async () => false},
    YogiTabs:{resume:async () => false, enroll:async () => {}},
  });
  vm.runInContext(background, ctx, {filename:'background.js'});
  return {add, activate, controls, opened, messages, scripts, click:tab => clicked({...tab}), tabs};
}

test('toolbar opens the in-page companion without requiring links, elements, or a disclosed tab URL', async () => {
  for (const url of ['https://example.org/robots.txt', undefined]) {
    const ui = toolbar();
    await ui.click(ui.add(5, 1, url));
    assert.deepEqual(ui.messages.filter(m => m.type === 'toggle'),
      [{id:5,type:'toggle',target:{documentId:'doc-5'}}]);
    assert.equal(ui.opened.length, 0);
  }
});

test('protected, blank, local, and non-injectable HTTP tabs get a packaged start page in the same window', async () => {
  for (const url of ['chrome://newtab/', 'chrome://settings/', 'about:blank', 'file:///tmp/doc.txt',
    'https://chromewebstore.google.com/detail/example', 'https://example.org/protected', undefined]) {
    const ui = toolbar();
    const tab = ui.add(7, 3, url, {denied:true});
    await ui.click(tab);
    assert.equal(ui.opened.length, 1, String(url));
    assert.equal(ui.opened[0].url, startURL);
    assert.equal(ui.opened[0].windowId, 3);
    assert.notEqual(ui.opened[0].active, false);
    assert.equal(tab.url, url);
  }
});

test('no acknowledgement from the injected document opens a usable start page', async () => {
  for (const ack of [undefined, {ok:false}]) {
    const ui = toolbar();
    ui.controls.ack = ack;
    await ui.click(ui.add(4, 2, 'https://example.org/help'));
    assert.deepEqual(ui.opened.map(t => t.url), [startURL]);
  }
});

test('double clicks share a single launcher and never focus another window’s start tab', async () => {
  const ui = toolbar();
  const original = ui.add(2, 8, 'chrome://newtab/', {denied:true});
  const otherWindow = ui.add(3, 9, startURL);
  await Promise.all([ui.click(original), ui.click(original)]);
  assert.equal(ui.opened.length, 1);
  assert.equal(ui.opened[0].windowId, 8);
  assert.equal(otherWindow.active, true);
  ui.activate(original.id);
  await ui.click(original);
  assert.equal(ui.opened.length, 1);
  const launcher = [...ui.tabs.values()].find(t => t.url === startURL && t.windowId === 8);
  assert.ok(launcher.active);
  await ui.click(launcher);
  assert.equal(ui.opened.length, 1);
});

test('switching away from the source before fallback preserves the newly active tab', async () => {
  const ui = toolbar();
  const clickedTab = {...ui.add(12, 3, 'chrome://settings/')};
  const next = ui.add(13, 3, 'https://example.org/');
  ui.activate(next.id);
  await ui.click(clickedTab);
  assert.equal(ui.opened.length, 0);
  assert.ok(next.active);
});
