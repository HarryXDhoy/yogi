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

for (const missing of ['typing.js', 'chat-panel.js', 'voice.js']) {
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

test('a standby receiver and a stale loaded flag still allow exactly one panel listener', () => {
  const doc = page();
  const inbox = doc.context.chrome.runtime.onMessage;
  const standby = () => {};
  inbox.addListener(standby);
  doc.context.__yogiLoaded = true;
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

test('old worker injection can probe and open update guidance, without accepting routes or model work',async()=>{
  const doc=page(), roots=[], calls=[];
  doc.context.AbortController=AbortController;
  doc.context.window=new EventTarget();
  function element() {
    const handlers=new Map();
    return {style:{},dataset:{},handlers,hidden:false,setAttribute(){},focus(){},remove(){this.removed=true;},
      addEventListener(type,fn){handlers.set(type,fn);},
      attachShadow(){const nodes=new Map();return this.root={querySelector(sel){
        if (!nodes.has(sel)) nodes.set(sel,element());return nodes.get(sel);
      }};},
    };
  }
  doc.context.document.createElement=element;
  doc.context.document.documentElement={append:n=>roots.push(n)};
  doc.context.chrome.runtime.sendMessage=async msg=>{
    calls.push(msg.type);
    return {ok:true,value:{info:{provider:'chatgpt'},modelRevision:1}};
  };
  doc.inject(files.filter(name=>name!=='account-ui.js'));
  doc.assertReady();
  const send=(msg,source='yogi')=>{
    let reply;doc.listeners[0](msg,{id:source},v=>{reply=v;});return reply;
  };
  const route={type:'routeReady',expectedURL:doc.context.location.href,requestId:'one',question:'탐색'};
  assert.equal(send(route).ok,false);
  assert.equal(send({type:'agentResume',expectedURL:doc.context.location.href,runId:'a',goal:'탐색'}).ok,false);
  send({type:'expandLogo'},'other');assert.equal(roots.length,0);
  assert.equal(send({type:'expandLogo'}).ok,true);
  assert.equal(send({type:'expandLogo'}).ok,true);
  assert.equal(roots.length,1);
  const notice=roots[0].root, retry=notice.querySelector('.retry'), close=notice.querySelector('.close');
  assert.match(notice.innerHTML,/chrome:\/\/extensions/);assert.match(notice.innerHTML,/웹페이지를 새로고침/);
  await retry.handlers.get('click')({isTrusted:false});assert.deepEqual(calls,[]);
  await retry.handlers.get('click')({isTrusted:true});
  assert.deepEqual(calls,['preferences']);
  assert.match(notice.querySelector('[role=status]').textContent,/이전 버전/);
  doc.inject();doc.assertReady(); // New script list is available in the same isolated world.
  await retry.handlers.get('click')({isTrusted:true}); // Old worker's preferences still have no account.
  assert.equal(roots.length,1);assert.equal(send(route).ok,false);
  close.handlers.get('click')({isTrusted:true});
  assert.equal(roots[0].removed,true);assert.equal(calls.at(-1),'closed');
  assert.equal(send(route).ok,false);
  send({type:'expandLogo'});
  const staleNotice=roots[1].root, staleRetry=staleNotice.querySelector('.retry');
  doc.context.chrome.runtime.sendMessage=()=>{ throw Error('Extension context invalidated.'); };
  await staleRetry.handlers.get('click')({isTrusted:true});
  assert.equal(staleRetry.hidden,true);
  assert.match(staleNotice.querySelector('p').textContent,/이 페이지를 새로고침/);
  assert.doesNotMatch(staleNotice.querySelector('[role=status]').textContent,/invalidated|찾기/);
  assert.ok(!calls.some(c=>['ask','agentStep','routeSwitch','selectModel'].includes(c)));
});

test('"only on this screen" is not read from words that merely start with 만',()=>{
  const source=require('node:fs').readFileSync(require('node:path').join(__dirname,'../extension/companion.js'),'utf8');
  const mustStay=Function('q',/function mustStay\(q\) \{\s*(return [\s\S]*?;)\s*\}/.exec(source)[1]);
  for (const q of ['이 페이지만 요약해줘','이 탭에서만 찾아줘','이 화면 안에서만 찾아줘','현재 페이지만을 봐줘','이 화면만 보고 답해줘',
    '이 탭 만 사용해','새 탭 열지 말고 찾아줘','이 페이지에서만.'])
    assert.equal(mustStay(q),true,q);
  for (const q of ['이 화면에서 만원 이하 상품 찾아줘','현재 페이지에서 만든 사람 찾아줘','이 탭에서 만화 검색해줘',
    '이 페이지에서 만족도 높은 순으로 정렬','지금 화면에서 만들기 눌러줘','이 페이지에서 만 원 이하 찾아줘'])
    assert.equal(mustStay(q),false,q);
});
