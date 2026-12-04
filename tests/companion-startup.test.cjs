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

test('PDF viewers yield to the starter while HTML pages with PDF-looking URLs still get the panel', () => {
  for (const pdf of ['mime','plugin']) {
    const doc = page('https://example.test/report');
    if (pdf === 'mime') doc.context.document.contentType = 'application/pdf';
    else doc.context.document.body = {firstElementChild:{matches: sel => sel.includes('application/pdf')}};
    doc.inject();
    assert.equal(doc.listeners.length, 0);
  }
  const doc = page('https://example.test/about.pdf');
  doc.context.document.contentType = 'text/html';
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
  const doc = page('file:///tmp/extension/handoff-access.html');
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

function surveyWorker(setUninstallURL) {
  const event = { addListener() {} };
  let onInstalled;
  const created = [];
  const warnings = [];
  const worker = vm.createContext({
    importScripts() {},
    console: { warn: (message) => warnings.push(message) },
    URL,
    URLSearchParams,
    YogiConfig: { defaults: { chatgpt: { mode: 'subscription' } } },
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
        onInstalled: { addListener: (fn) => { onInstalled = fn; } },
        setUninstallURL,
        getURL: (name) => 'chrome-extension://yogi/' + name,
      },
    },
  });
  vm.runInContext(read('background.js'), worker, { filename: 'background.js' });
  return { onInstalled, created, warnings };
}

test('every worker boot registers the public survey without opening a tab or needing an installation event', async () => {
  const urls = [];
  const register = async url => { urls.push(url); };
  const first = surveyWorker(register);
  assert.equal(urls.length, 1);
  assert.match(urls[0], /^https:\/\/docs\.google\.com\/forms\/d\/e\/[\w-]+\/viewform$/);
  assert.ok(read('settings.html').includes(`href="${urls[0]}"`));
  const restarted = surveyWorker(register);
  assert.deepEqual(urls, [urls[0], urls[0]]);
  assert.deepEqual(first.created, []);
  assert.deepEqual(restarted.created, []);
  for (const reason of ['update', 'chrome_update']) restarted.onInstalled({ reason });
  await new Promise(setImmediate);
  assert.deepEqual(restarted.created, []);
  first.onInstalled({ reason: 'install' });
  await new Promise(setImmediate);
  assert.deepEqual(first.created, [{ url: 'chrome-extension://yogi/welcome.html', active: true }]);
  assert.equal(urls.length, 2);
});

test('a rejected registration is reported and retried on the next lifecycle event', async () => {
  const urls = [];
  const worker = surveyWorker(async url => {
    urls.push(url);
    if (urls.length === 1) throw Error('temporary failure');
  });
  await new Promise(setImmediate);
  assert.equal(worker.warnings.length, 1);
  worker.onInstalled({ reason: 'update' });
  await new Promise(setImmediate);
  worker.onInstalled({ reason: 'chrome_update' });
  assert.equal(urls.length, 2);
  assert.equal(urls[0], urls[1]);
  assert.deepEqual(worker.created, []);
});

test('old worker injection can probe and open update guidance, without accepting routes or model work',async()=>{
  const doc=page(), roots=[], calls=[];
  doc.context.document.defaultView={matchMedia:()=>new EventTarget()};
  doc.context.AbortController=AbortController;
  doc.context.window=new EventTarget();
  function element() {
    const handlers=new Map();
    return {ownerDocument:doc.context.document,style:{setProperty(name,value){this[name]=value;}},dataset:{},handlers,hidden:false,setAttribute(){},focus(){},remove(){this.removed=true;},
      addEventListener(type,fn){handlers.set(type,fn);},
      attachShadow(){const nodes=new Map();return this.root=Object.assign(new EventTarget(),{querySelector(sel){
        if (!nodes.has(sel)) nodes.set(sel,element());return nodes.get(sel);
      }});},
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

const noop = () => {};
const turn = () => new Promise(resolve => setImmediate(resolve));

function taskPanel(mode, run, grant = async () => {}, verify = async () => {}) {
  const tab = page();
  const { context } = tab;
  const calls = [], spoken = [], displayed = [], focuses = [], cursorMoves = [], cursorColors = [];
  let guide, pointedElement, ask, pageOptions, root;
  const readAloud = [], rates = [], voiceChoices = [];
  class Node extends EventTarget {
    constructor() {
      super();
      this.ownerDocument = context.document;
      this.dataset = {};
      this.style = {setProperty:noop};
      const names = new Set();
      this.classList = {add:name=>names.add(name),remove:name=>names.delete(name),contains:name=>names.has(name)};
      this.children = [];
      this.fields = new Map();
      this.attributes = new Map();
    }
    getBoundingClientRect() { return {left:800,right:1200,top:500,bottom:850,width:400,height:350}; }
    setAttribute(key, value) { this.attributes.set(key, value); }
    getAttribute(key) { return this.attributes.get(key); }
    removeAttribute(key) { this.attributes.delete(key); }
    focus() { focuses.push(this); }
    append(...items) { this.children.push(...items); }
    contains(item) { return this===item || this.children.some(child=>child.contains?.(item)); }
    replaceChildren(...items) { this.children = items; }
    attachShadow() { root = new Node(); return root; }
    querySelectorAll(selector) {
      if (selector !== '[data-subject-action]') return [];
      return ['explain','locate','act'].map(mode => {
        const button=this.querySelector('[data-subject-action="'+mode+'"]');
        button.dataset.subjectAction=mode;
        return button;
      });
    }
    querySelector(selector) {
      if (!this.fields.has(selector)) this.fields.set(selector,new Node());
      return this.fields.get(selector);
    }
  }
  const doc = Object.assign(new EventTarget(), { defaultView:{matchMedia:()=>new EventTarget()}, hidden:false, documentElement:new Node(), createElement:()=>new Node(), querySelectorAll:()=>[] });
  Object.assign(context,{document:doc,window:new EventTarget(),crypto:require('node:crypto').webcrypto,AbortController,DOMException,TextDecoder,
    requestAnimationFrame:()=>1,getComputedStyle:()=>({getPropertyValue:()=> '18px'}),clearTimeout,setTimeout,performance});
  tab.inject(files.filter(name=>name!=='companion.js'));
  context.YogiTyping = {...context.YogiTyping,capture:noop,surface:noop};
  context.YogiDock = {dismiss:noop,button:()=>new Node(),place:noop,color:noop};
  context.YogiCursor = {create:()=>({idle:()=>cursorMoves.push('idle'),
    guide:(el,options)=>{cursorMoves.push('guide');pointedElement=el;guide=options;},hide:noop,color:hex=>cursorColors.push(hex)})};
  context.YogiChatPanel.attach = () => ({begin:id=>({threadId:id}),clear:noop,change:noop,refresh:noop,resume:async()=>[]});
  context.YogiVoice.attach = options => {
    ask = options.ask;
    return {say:text=>spoken.push(text),setRate:v=>rates.push(v),setVoice:v=>voiceChoices.push(v),setSound:v=>readAloud.push(v),question:noop,stop:noop,waitForWake:noop,refresh:()=>{context.relabeled=(context.relabeled || 0)+1;}};
  };
  context.YogiControlIndicator = {create:() => ({phase:noop,hide:noop,done:noop,color:noop,show:kind=>displayed.push(kind)})};
  context.YogiAccountUI = {bind:(_node,{onChange}) => ({apply:onChange,check:noop})};
  context.YogiPageAgent = {...context.YogiPageAgent,create:options => { pageOptions = options; return {}; }};
  context.YogiAgentRunner = {...context.YogiAgentRunner,run:run ?? context.YogiAgentRunner.run,documentError:() => null};
  tab.inject(['companion.js']);
  const prefs = {includedAI:true,monthlyQuota:true,account:{state:'pro',defaultModel:'model',usage:{used:1,limit:10}},
    info:{mode:'managed',model:'model'},modelRevision:6,approvalMode:mode,approvalRevision:4};
  context.chrome.runtime.sendMessage = async msg => {
    calls.push(msg);
    if (msg.type==='agentBegin') await grant();
    if (msg.type==='agentVerify') await verify();
    if (msg.type==='preferences') return {ok:true,value:prefs};
    if (msg.type==='agentStep') return {ok:true,value:{answer:{action:'done',guide:'확인했어요.'}}};
    return {ok:true,value:{}};
  };
  function send(message) {
    let reply;
    tab.listeners[0](message,{id:'yogi'},value=>{reply=value;});
    return reply;
  }
  function visibility(hidden) {
    doc.hidden=hidden;
    doc.dispatchEvent(new Event('visibilitychange'));
  }
  return { send, visibility, calls, displayed, spoken, focuses, cursorMoves, cursorColors, doc, context, prefs, readAloud, rates, voiceChoices,
    ask:q=>ask(q), guide:()=>guide, pointed:()=>pointedElement, pageOptions:()=>pageOptions, root:()=>root };
}

function startTicket(panel, question) {
  panel.doc.visibilityState = 'visible';
  return {starter:true, requestId:'test-start', expectedURL:panel.context.location.href, question};
}

test('a fresh starter goal runs once on the delivered page even if it requested a new tab', async () => {
  const goals = [];
  const panel = taskPanel('auto', async ({goal}) => { goals.push(goal); return {status:'done',message:'완료'}; });
  const task = startTicket(panel, 'https://example.test/help 새 탭에서 열고 제목을 확인해 줘');
  for (let attempt=0; attempt<2; attempt++) {
    assert.equal(panel.send({type:'routeReady', ...task}).ok, true);
    assert.equal(panel.send({type:'routeEnter', ...task}).ok, true);
    await turn();
  }
  assert.deepEqual(goals, [task.question]);
  assert.equal(panel.calls.filter(msg => msg.type === 'agentOpen').length, 0);
  assert.equal(panel.calls.filter(msg => msg.type === 'historyStart').length, 1);
});

test('starter leaves the original goal in the composer when sign-in is needed', async () => {
  const panel = taskPanel('auto', async () => assert.fail('unexpected run'));
  panel.prefs.account = {state:'signed_out'};
  const task = startTicket(panel, '오늘 할 일을 찾아줘');
  panel.send({type:'routeReady', ...task});
  panel.send({type:'routeEnter', ...task});
  await turn();
  assert.equal(panel.root().querySelector('.question').value, task.question);
  assert.equal(panel.calls.some(msg => msg.type === 'agentBegin'), false);
});

test('a granted destination pauses for human verification and resumes the same task after a trusted click',async()=>{
  let gate=true,runs=0;
  const panel=taskPanel('auto',async options=>{
    runs++;assert.equal(options.runId,'verification-run');return {status:'done',message:'Done'};
  });
  panel.context.document.hidden=true;
  panel.context.YogiAgentRunner.documentError=canInspect=>gate && canInspect?.() ? {source:'verification'} : null;
  const reply=panel.send({type:'agentResume',goal:'문서 제목을 찾아줘',runId:'verification-run',step:2,
    expectedURL:panel.context.location.href,expectedModelRevision:6,approvalRevision:4,backgroundAuthorized:true});
  assert.equal(reply.ok,true);assert.equal(reply.waitingForUser,true);
  await turn();
  assert.equal(runs,0);
  assert.match(panel.root().querySelector('.status').textContent,/사람 확인/);
  assert.equal(panel.root().querySelector('.question').readOnly,true);
  const button=panel.root().querySelector('.taskChoices').children[0];
  button.dispatchEvent(new Event('click')); await turn(); assert.equal(runs,0);
  panel.context.document.hidden=false; gate=false;
  button.dispatchEvent(trustedEvent('click')); await turn(); assert.equal(runs,1);
  assert.equal(panel.calls.some(m=>m.type==='agentBegin'),false);
  assert.deepEqual(panel.calls.filter(m=>m.type==='manualWait' || m.type==='manualFinished').map(m=>m.type),['manualWait','manualFinished']);
});

test('a failed HTTP destination cannot accept a starter goal', () => {
  const panel = taskPanel('auto', async () => assert.fail('unexpected run'));
  panel.context.YogiAgentRunner.documentError = () => ({code:403,source:'response'});
  const task = startTicket(panel, '자료를 읽어줘');
  panel.send({type:'routeReady', ...task});
  const reply = panel.send({type:'routeEnter', ...task});
  assert.equal(reply.ok, false);
  assert.equal(reply.pageError.code, 403);
  assert.equal(panel.root(), undefined);
});

function trustedEvent(type, fields = {}) {
  const event = new Event(type, {cancelable:true});
  for (const [key, value] of Object.entries({isTrusted:true, ...fields}))
    Object.defineProperty(event, key, {value});
  return event;
}

// Exercise the real account renderer and dialog alongside the normal panel receiver.
// The DOM shim supplies the native <dialog> open/close behavior used by Chrome.
function quotaPanel(used, run) {
  const panel=taskPanel('auto',run), {context,doc,prefs}=panel;
  delete context.YogiAccountUI;
  vm.runInContext(read('account-ui.js'),context);
  vm.runInContext(read('quota-dialog.js'),context);
  const create=doc.createElement;
  doc.createElement=tag=>{
    const node=create(tag);
    node.isConnected=true;
    if (tag==='dialog') {
      node.open=false;
      node.showModal=()=>{node.open=true;};
      node.close=()=>{node.open=false;};
    }
    return node;
  };
  context.setTimeout=(...args)=>setTimeout(...args).unref();
  prefs.account={state:'free',defaultModel:'요기 AI',monthlyPriceKrw:4900,proAllowance:{unit:'krw',limit:2200},
    usage:{unit:'tasks',used,limit:10,resetsAt:new Date(Date.now()+86400000).toISOString()}};
  const runtime=context.chrome.runtime, send=runtime.sendMessage;
  runtime.sendMessage=msg=>msg.type==='accountStatus' ? Promise.resolve({ok:true,value:prefs}) : send(msg);
  const update=(account,revision=prefs.modelRevision)=>{
    prefs.account=account;
    prefs.modelRevision=revision;
    prefs.usageRevision=(prefs.usageRevision || 0)+1;
    panel.send({type:'model',...prefs});
  };
  return {...panel,update,dialog:()=>panel.root()?.children.find(node=>node.className==='yj-quota')};
}

test('an exhausted foreground panel opens once, preserves blocked drafts and restores normal use after renewal',async()=>{
  const panel=quotaPanel(10,async()=>({status:'done',message:'갱신 후 완료'}));
  panel.send({type:'toggle'});
  await turn();
  const dialog=panel.dialog(), field=panel.root().querySelector('.question');
  assert.equal(dialog.open,true);
  // The global panel Escape shortcut must leave the native dialog cancel event in charge.
  assert.equal(panel.context.window.dispatchEvent(trustedEvent('keydown',{key:'Escape'})),true);
  assert.ok(!panel.root().querySelector('.panel').inert);
  dialog.dispatchEvent(new Event('cancel',{cancelable:true}));
  assert.equal(dialog.open,false);
  panel.update(panel.prefs.account);
  assert.equal(dialog.open,false);
  field.value='문서에서 제목을 찾아줘';
  field.dispatchEvent(trustedEvent('keydown',{key:'Enter'}));
  assert.equal(dialog.open,true);
  assert.equal(field.value,'문서에서 제목을 찾아줘');
  assert.ok(!panel.calls.some(msg=>msg.type==='agentBegin'));
  const account=panel.prefs.account;
  panel.update({...account,usage:{...account.usage,used:0,resetsAt:new Date(Date.now()+32*86400000).toISOString()}});
  assert.equal(dialog.open,false);
  field.dispatchEvent(trustedEvent('keydown',{key:'Enter'}));
  await turn();
  assert.ok(panel.calls.some(msg=>msg.type==='historyOutcome' && msg.outcome.includes('갱신 후 완료')));
});

test('reservation of the last request waits for the task result, and preserves a live cursor instruction',async()=>{
  for (const status of ['done','guidance']) {
    let finish,work;
    const panel=quotaPanel(9,options=>{work=options;return new Promise(resolve=>{finish=resolve;});});
    panel.send({type:'toggle'}); await turn();
    panel.ask('문서를 찾아줘'); await turn();
    const account=panel.prefs.account;
    panel.update({...account,usage:{...account.usage,used:10}});
    assert.equal(panel.dialog(),undefined);
    assert.equal(work.signal.aborted,false);
    finish({status,message:'찾은 문서'}); await turn();
    assert.ok(panel.calls.some(msg=>msg.type==='historyOutcome' && msg.outcome.includes('찾은 문서')));
    if (status==='guidance') {
      assert.equal(panel.dialog(),undefined);
      panel.ask('다른 문서를 찾아줘');
    }
    assert.equal(panel.dialog().open,true);
  }
});

test('a free task handed off at zero can finish in the background without a modal or another charge',async()=>{
  let work,finish;
  const panel=quotaPanel(10,options=>{work=options;return new Promise(resolve=>{finish=resolve;});});
  panel.visibility(true);
  const resume={type:'agentResume',runId:'last-free-task',goal:'결과를 확인해줘',expectedURL:panel.context.location.href,
    expectedModelRevision:6,approvalRevision:4,step:2,backgroundAuthorized:true};
  assert.equal(panel.send(resume).ok,true);
  await turn();
  assert.equal(work.step,2);
  assert.equal(work.signal.aborted,false);
  assert.equal(panel.dialog(),undefined);
  finish({status:'done',message:'마지막 작업 결과'}); await turn();
  panel.visibility(false); await turn();
  assert.equal(panel.dialog(),undefined);
  assert.ok(!panel.calls.some(msg=>msg.type==='agentBegin'));
  assert.ok(panel.calls.some(msg=>msg.type==='historyOutcome' && msg.runId===resume.runId));
  panel.send({type:'expandLogo'});
  assert.equal(panel.dialog().open,true);
});

test('newly verified Pro, signed-out or unavailable status removes a visible free upgrade dialog',async()=>{
  for (const state of ['pro','signed_out','unavailable']) {
    const panel=quotaPanel(10,async()=>assert.fail('unexpected run'));
    panel.send({type:'toggle'}); await turn();
    const dialog=panel.dialog(), account=panel.prefs.account;
    assert.equal(dialog.open,true);
    panel.update({...account,state,defaultModel:state==='pro' ? account.defaultModel : '',
      usage:state==='pro' ? {unit:'krw',used:2200,limit:2200,resetsAt:account.usage.resetsAt} : null},7);
    assert.equal(dialog.open,false);
    panel.ask('새 작업');
    assert.equal(dialog.open,false);
  }
});

test('concurrent free quota denial keeps the submitted draft; a provider error with usage left never shows an upgrade',async()=>{
  for (const code of ['monthly_limit','service_busy']) {
    const panel=quotaPanel(9,async()=>{
      if (code==='monthly_limit') panel.prefs.account.usage.used=10;
      throw Object.assign(Error('아직 요청을 보낼 수 없어요.'),{code});
    });
    panel.send({type:'toggle'}); await turn();
    panel.ask('검색 결과를 정리해줘'); await turn();
    if (code==='monthly_limit') {
      assert.equal(panel.root().querySelector('.question').value,'검색 결과를 정리해줘');
      assert.equal(panel.dialog().open,true);
    } else {
      assert.equal(panel.dialog(),undefined);
      assert.match(panel.root().querySelector('.status').textContent,/요청을 보낼 수 없어요/);
    }
  }
});

test('multiline composer sends once on Enter and preserves Korean composition and Shift+Enter', async () => {
  const panel = taskPanel('auto', async () => ({status:'done',message:'완료'}));
  panel.send({type:'toggle'});
  await turn();
  const field = panel.root().querySelector('.question');
  field.value = '두 줄 요청이에요.\n다음 줄도 읽어줘';
  const press = flags => field.dispatchEvent(trustedEvent('keydown', {key:'Enter', ...flags}));
  assert.ok(press({shiftKey:true}));
  assert.ok(press({isComposing:true}));
  assert.ok(press({keyCode:229}));
  assert.equal(press({repeat:true}), false);
  assert.equal(panel.calls.filter(msg => msg.type === 'agentBegin').length, 0);
  assert.equal(press({}), false);
  await turn();
  const starts = panel.calls.filter(msg => msg.type === 'historyStart');
  assert.equal(starts.length, 1);
  assert.equal(starts[0].question, '두 줄 요청이에요.\n다음 줄도 읽어줘');
  assert.equal(field.value, '');
});

test('drafting a follow-up lets the current task finish without sending the draft', async () => {
  let finish;
  const panel = taskPanel('browser', () => new Promise(resolve => { finish = resolve; }));
  panel.send({type:'toggle'});
  await turn();
  const root = panel.root(), field = root.querySelector('.question');
  field.value = 'Read the table.';
  root.querySelector('form').dispatchEvent(trustedEvent('submit'));
  await turn();

  field.value = 'Which row is largest?';
  field.dispatchEvent(trustedEvent('input'));
  assert.equal(root.querySelector('.stopTask').hidden, false);
  finish({status:'done',message:'Read the table.'});
  await turn();
  assert.deepEqual(panel.calls.filter(msg => msg.type === 'historyOutcome').map(msg => msg.outcome), ['완료 · Read the table.']);
  assert.equal(field.value, 'Which row is largest?');
  assert.equal(panel.calls.filter(msg => msg.type === 'historyStart').length, 1);
});

test('a request pasted with Word or PowerPoint line breaks is one the model can accept', async () => {
  const goals = [];
  const panel = taskPanel('auto', async run => { goals.push(run.goal); return {status:'done',message:'완료'}; });
  panel.send({type:'toggle'});
  await turn();
  const field = panel.root().querySelector('.question');
  field.value = '발표 제목\u000b둘째 줄\f셋째 줄\u0001을 써줘\u000b';
  field.dispatchEvent(trustedEvent('keydown',{key:'Enter'}));
  await turn();
  assert.deepEqual(goals,['발표 제목\n둘째 줄\n셋째 줄 을 써줘']);
  assert.equal(panel.calls.find(msg => msg.type === 'agentBegin').goal,goals[0]);
  assert.equal(panel.calls.find(msg => msg.type === 'historyStart').question,goals[0]);
});

test('only activations originating in the companion stop at its bubble boundary; native defaults and local handlers remain',async()=>{
  const panel=taskPanel('guide');
  panel.send({type:'toggle'});
  await turn();
  const root=panel.root(), settings=root.querySelector('.settings'), outside=new EventTarget(), page=new EventTarget();
  const types=['pointerdown','pointerup','pointercancel','mousedown','mouseup','touchstart','touchend','touchcancel',
    'click','auxclick','dblclick','contextmenu'];
  const seen=[];
  for (const type of types) page.addEventListener(type,e=>seen.push(e));
  // Node's EventTarget has no DOM ancestors. Walk the actual bubble paths of
  // a panel control and a page link through the registered production listener.
  function dispatch(path,type,isTrusted) {
    const e=new Event(type,{composed:true,bubbles:true,cancelable:true});
    Object.defineProperty(e,'isTrusted',{value:isTrusted});
    for (const node of path) { node.dispatchEvent(e); if (e.cancelBubble) break; }
    return e;
  }
  for (const trusted of [true,false]) for (const type of types) {
    const count=seen.length;
    const inner=dispatch([settings,root,page],type,trusted);
    assert.equal(seen.length,count,type); assert.equal(inner.defaultPrevented,false,type);
    const outer=dispatch([outside,page],type,trusted);
    assert.equal(seen.at(-1),outer,type); assert.equal(outer.defaultPrevented,false,type);
  }
  assert.equal(panel.calls.filter(msg=>msg.type==='settings').length,1);
});

test('a color change reaches the open cursor and wins over a late initial preference', async () => {
  const panel = taskPanel('guide');
  panel.prefs.color = '#8062E8';
  panel.send({type:'toggle'});
  panel.send({type:'color',color:'#54dab8'});
  await turn();
  panel.send({type:'color',color:'invalid'});
  panel.send({type:'color',color:'#111111'});
  assert.deepEqual(panel.cursorColors,['#54DAB8','#111111']);
});

test('header settings opens preferences and the panel follows theme and reading changes', async () => {
  const panel = taskPanel('guide');
  panel.prefs.theme = 'dark';
  panel.prefs.readAloud = false;
  panel.prefs.narrationVoice = 'saved-voice';
  panel.send({type:'toggle'});
  await turn();
  const settings = panel.root().querySelector('.settings'), host = panel.doc.documentElement.children[0];
  settings.dispatchEvent(new Event('click'));
  assert.equal(panel.calls.some(msg => msg.type === 'settings'), false);
  settings.dispatchEvent(trustedEvent('click'));
  assert.equal(panel.calls.filter(msg => msg.type === 'settings').length, 1);
  assert.equal(host.dataset.themeResolved, 'dark');
  panel.send({type:'theme',theme:'light'});
  assert.equal(host.dataset.themeResolved, 'light');
  assert.equal(panel.voiceChoices.at(-1), 'saved-voice');
  const reading = {type:'readingOptions',guideTextSize:22,speechRate:0.8,narrationVoice:'new-voice',readAloud:true};
  panel.send(reading); panel.send(reading);
  assert.deepEqual(panel.readAloud,[false,true]);
  assert.equal(panel.rates.at(-1),0.8);
  assert.equal(panel.voiceChoices.at(-1), 'new-voice');
});

test('an attachment starts only on explicit submit and reaches the runner without entering the saved goal', async () => {
  const runs = [];
  const panel = taskPanel('auto', async run => {
    runs.push(run);
    return {status:'answer',message:'파일 내용을 확인했어요.'};
  });
  panel.send({type:'toggle'});
  await turn();
  const root = panel.root(), field = root.querySelector('.question');
  field.value = '';
  const file = {kind:'text',name:'일정.txt',text:'문서 안의 예문'};
  const input = root.querySelector('.fileInput'), add = root.querySelector('.attachFile');
  let opened = 0, finish;
  input.click = () => { opened++; };
  add.dispatchEvent(new Event('click'));
  add.dispatchEvent(trustedEvent('click'));
  assert.equal(opened,1);
  const bytes = new TextEncoder().encode(file.text);
  input.files = [{name:file.name,type:'text/plain',size:bytes.length,arrayBuffer:()=>new Promise(resolve=>{finish=resolve;})}];
  input.dispatchEvent(trustedEvent('change'));
  assert.equal(root.querySelector('.send').disabled,true);
  field.dispatchEvent(trustedEvent('keydown',{key:'Enter'}));
  await turn();
  assert.equal(runs.length,0);
  finish(bytes.buffer);
  await turn();
  assert.equal(input.value,'');
  assert.equal(root.querySelector('.send').disabled,false);
  assert.equal(root.querySelector('.yogi-file-list').children[0].children[0].textContent,file.name);

  root.querySelector('form').dispatchEvent(new Event('submit',{cancelable:true}));
  await turn();
  assert.equal(runs.length,0);
  field.dispatchEvent(trustedEvent('keydown',{key:'Enter'}));
  await turn();
  assert.deepEqual(JSON.parse(JSON.stringify(runs[0].attachments)),[file]);
  assert.match(runs[0].goal,/요약/);
  assert.ok(panel.calls.filter(msg=>msg.type==='historyStart').every(msg=>!JSON.stringify(msg).includes('문서 안의 예문')));
  field.value = '다른 질문';
  field.dispatchEvent(trustedEvent('keydown',{key:'Enter'}));
  await turn();
  assert.equal(runs[1].attachments.length,0);
});

test('changing accounts discards a pending file read before another user can submit it',async()=>{
  const runs = [];
  const panel = taskPanel('auto',async run=>{runs.push(run);return {status:'done',message:'확인했어요.'};});
  panel.send({type:'toggle'});
  await turn();
  const root = panel.root(), input = root.querySelector('.fileInput');
  const bytes = new TextEncoder().encode('이전 사용자의 파일');
  let finish;
  input.files = [{name:'memo.txt',type:'text/plain',size:bytes.length,arrayBuffer:()=>new Promise(resolve=>{finish=resolve;})}];
  input.dispatchEvent(trustedEvent('change'));
  assert.equal(root.querySelector('.send').disabled,true);
  panel.send({type:'chatAccountChanged'});
  finish(bytes.buffer);
  await turn();
  assert.equal(root.querySelector('.yogi-file-list').children.length,0);
  assert.equal(root.querySelector('.yogi-file-note').textContent,'');
  const field = root.querySelector('.question');
  field.value = '다음 질문';
  field.dispatchEvent(trustedEvent('keydown',{key:'Enter'}));
  await turn();
  assert.equal(runs.length,1);
  assert.equal(runs[0].attachments.length,0);
});

test('a starter or resumed run uses the attached file when the goal arrives on a destination tab', async () => {
  const runs = [];
  const panel = taskPanel('auto',async run=>{ runs.push(run); return {status:'answer',message:'확인했어요.'}; });
  const files = [{kind:'text',name:'표.txt',text:'1,2,3'}];
  const task = {...startTicket(panel,'첨부 파일에서 숫자를 찾아줘'),attachments:files};
  assert.equal(panel.send({type:'routeReady',...task}).ok,true);
  assert.equal(panel.send({type:'routeEnter',...task}).ok,true);
  await turn();
  assert.deepEqual(runs[0].attachments,files);
  assert.equal(panel.send({type:'agentResume',runId:'task-id',goal:task.question,attachments:files,step:2,
    expectedURL:panel.context.location.href,expectedModelRevision:6,approvalRevision:4,backgroundAuthorized:true}).ok,true);
  await turn();
  assert.deepEqual(runs[1].attachments,files);
});

test('the composer sends the whole request to the same runner for editing, graphing, slides and quoted instructions', async()=>{
  const goals = [
    '도움말을 열고 검색창에 “  주간 계획  ”을 입력해줘',
    '이 편집기에 평균을 구하는 함수를 작성해 줘.',
    '포물선을 만들고 음수 계수를 표시해줘.',
    '연간 계획 슬라이드를 만들고 첫 장에 목표를 적어줘.',
    'Type "open a new tab then click Send" into the notes field.',
  ];
  const received = [];
  const panel = taskPanel('browser', async ({goal}) => {
    received.push(goal);
    return {status:'done', message:'완료'};
  });
  panel.send({type:'toggle'});
  await turn();
  for (const goal of goals) {
    panel.root().querySelector('.question').value = goal;
    panel.root().querySelector('form').dispatchEvent(trustedEvent('submit'));
    await turn();
  }
  assert.deepEqual(received, goals);
  assert.deepEqual(panel.calls.filter(msg=>msg.type==='historyStart').map(msg=>msg.question), goals);
  assert.ok(!panel.calls.some(msg=>['ask','routeSwitch','routeOffer'].includes(msg.type)));
});

test('opening an idle panel and typing elsewhere never inspect the page caret', async()=>{
  const panel = taskPanel('browser');
  let reads = 0;
  panel.context.YogiTyping.capture = () => { reads++; };
  panel.context.YogiTyping.surface = () => { reads++; };
  panel.send({type:'toggle'});
  await turn();
  const elsewhere = new EventTarget();
  for (const type of ['keyup','focusout','click'])
    panel.doc.dispatchEvent(trustedEvent(type, {composedPath:()=>[elsewhere]}));
  assert.equal(reads,0);
});

test('one composer submission finds the current target again when the first model choice is stale',async()=>{
  const panel=taskPanel('auto');
  const first={id:'first',name:'대출 안내'}, second={id:'second',name:'대출 기간'};
  const goal='이 페이지에서 대출 기간 버튼이 어디 있어?';
  let visible=first, observations=0, releaseFirst;
  panel.context.YogiPageAgent.create=()=>({
    observe(question) {
      observations++;
      assert.equal(question,goal);
      return {evidence:[visible.name],candidates:[{id:visible.id,name:visible.name,role:'button',actions:['click']}]};
    },
    resolve(id) { return id===visible.id ? {element:visible} : null; }
  });
  const decisions=[],send=panel.context.chrome.runtime.sendMessage;
  panel.context.chrome.runtime.sendMessage=async message=>{
    if (message.type!=='agentStep') return send(message);
    const {payload,taskId}=message;
    if(payload.phase==='intent')return {ok:true,value:{answer:{observationId:payload.observationId,action:'locate',value:''}}};
    assert.deepEqual(Array.from(payload.candidates,c=>c.actions.join(',')),['focus']);
    decisions.push({payload,taskId});
    const reply={action:'focus',targetId:payload.candidates[0].id,observationId:payload.observationId,
      guide:'여기에서 확인할 수 있어요.',reason:payload.candidates[0].name};
    if (decisions.length===1) await new Promise(resolve=>{releaseFirst=resolve;});
    return {ok:true,value:{answer:reply}};
  };
  panel.send({type:'toggle'});
  await turn();
  assert.equal(observations,0);
  assert.equal(decisions.length,0);

  panel.root().querySelector('.question').value=goal;
  const submit=new Event('submit',{cancelable:true});
  Object.defineProperty(submit,'isTrusted',{value:true});
  panel.root().querySelector('form').dispatchEvent(submit);
  await turn();
  assert.equal(decisions.length,1);
  assert.equal(panel.pointed(),undefined);
  visible=second;
  releaseFirst();
  await turn();
  assert.deepEqual(decisions.map(({payload})=>payload.candidates[0].id),[first.id,second.id]);
  assert.notEqual(decisions[0].payload.observationId,decisions[1].payload.observationId);
  assert.equal(decisions[0].taskId,decisions[1].taskId);
  assert.equal(panel.pointed(),second);
  assert.equal(panel.cursorMoves.filter(move=>move==='guide').length,1);
  assert.equal(panel.guide().stillMatches(),true);
  panel.guide().onArrive();
  await turn();
  assert.equal(panel.calls.filter(call=>call.type==='historyStart').length,1);
  assert.equal(panel.calls.find(call=>call.type==='historyOutcome').outcome,'여기에서 확인할 수 있어요.');
  visible=first;
  assert.equal(panel.guide().stillMatches(),false);
  assert.doesNotMatch(panel.root().innerHTML,/버튼·입력칸 위치 찾아보기|id="yj-manual-target"/);
});

test('the location hint stays on its target after the runner exits and is spoken once on arrival',async()=>{
  const answer={guide:'여기에서 글씨 크기를 바꿀 수 있어요.',reason:'가나다 버튼이에요.'};
  const panel=taskPanel('guide',async controls=>{
    controls.update({message:answer.guide,cursorInstruction:true});
    await controls.point({element:{}},answer,controls.signal);
    return {status:'guidance',message:answer.guide};
  });
  panel.send({type:'toggle'});
  await turn();
  panel.ask('글씨 크기 메뉴가 어디 있어요?');
  await turn();
  assert.deepEqual(panel.spoken,[]);
  panel.guide().onArrive();
  await turn();
  assert.equal(panel.cursorMoves.at(-1),'guide');
  assert.deepEqual(panel.spoken,[answer.guide+' '+answer.reason]);
  assert.equal(panel.calls.find(call=>call.type==='historyOutcome').outcome,answer.guide);
});

test('a spoken delegation after a location reply binds that same live control and asks once in guide mode',async()=>{
  const el={isConnected:true,getBoundingClientRect:()=>({left:30,right:120,top:50,bottom:75,width:90,height:25})}, modes=[];
  let approved=false, picker;
  const panel=taskPanel('guide',async controls=>{
    modes.push(controls.mode);
    if (modes.length===1) {
      await controls.decide({observationId:'before',candidates:[{id:'before_0',name:'도움말',role:'button'}]});
      return {status:'guidance',message:'도움말이 여기 있어요.'};
    }
    assert.equal(controls.subjectMode,'act');
    assert.equal(controls.guideOnly,false);
    approved=await controls.authorize({element:el},{action:'click',guide:'도움말을 열어요.'});
    return {status:'done',message:'확인했어요.'};
  });
  panel.prefs.showSuggestions=false;
  const read=panel.context.chrome.runtime.sendMessage;
  panel.context.chrome.runtime.sendMessage=msg=>msg.type==='agentStep' ?
    Promise.resolve({ok:true,value:{answer:{action:'focus',guide:'여기를 가리켜요.',targetId:'before_0'}}}) : read(msg);
  const adapter=panel.context.YogiPageAgent;
  panel.context.YogiPageAgent={...adapter,describeSubject:node=>node===el && el.isConnected ?
    {name:'도움말',role:'button',control:true,context:''} : null,
    create:()=>({resolve:id=>id==='before_0' ? {element:el} : null})};
  const selection=panel.context.YogiSubjectSelection;
  panel.context.YogiSubjectSelection={...selection,attach:opts=>(picker=selection.attach(opts))};
  panel.send({type:'toggle'}); await turn();
  panel.ask('도움말 버튼 어디야?'); await turn();
  for (const [q,mode] of [['이게 뭐야?','explain'],['어디를 눌러?','locate'],['그럼 네가 해줘!','act']]) {
    assert.equal(picker.reference(undefined,q).mode,mode);
    assert.equal(picker.reference(undefined,q).read()[0].element,el);
  }
  assert.equal(picker.reference(undefined,'검색창에 “네가 해줘”를 입력해 줘'),null);
  panel.ask('그럼 네가 해줘!'); await turn();
  assert.equal(approved,false); assert.deepEqual(modes,['guide','ask']);
  const click=new Event('click'); Object.defineProperty(click,'isTrusted',{value:true});
  panel.root().querySelector('.allowMove').dispatchEvent(click); await turn();
  assert.equal(approved,true);
  assert.equal(panel.prefs.approvalMode,'guide');
});

test('a location question in automatic mode reaches the model as foreground guidance',async()=>{
  const panel=taskPanel('browser',async controls=>{
    await controls.decide({actor:'user',observationId:'here',candidates:[]});
    return {status:'guidance',message:'여기를 가리킬게요.'};
  });
  panel.send({type:'toggle'}); await turn();
  panel.ask('어디를 눌러?'); await turn();
  assert.equal(panel.calls.some(msg=>msg.type==='agentBegin'),false);
  const sent=panel.calls.find(msg=>msg.type==='agentStep');
  assert.equal(sent.payload.actor,'user');
  assert.equal(sent.backgroundAuthorized,false);
});

test('automatic panel run survives switching tabs before the worker responds and during cursor flight',async()=>{
  let admit, finish, controls, writes=0;
  const gate=new Promise(resolve=>{admit=resolve;});
  const panel=taskPanel('auto',options=>{controls=options; return new Promise(resolve=>{finish=resolve;});},()=>gate);
  panel.send({type:'toggle'});
  await turn();
  panel.ask('이 페이지의 목록을 펼쳐줘');
  const start=panel.calls.at(-1);
  assert.equal(start.type,'agentBegin');
  assert.equal(start.expectedModelRevision,6);
  assert.equal(start.approvalRevision,4);
  panel.visibility(true);
  admit();
  await turn();
  assert.ok(controls);
  assert.equal(controls.current(),true);
  assert.equal(panel.pageOptions().backgroundAllowed(),true);
  const hit={element:{}}, answer={guide:'목록을 펼쳐요.'};
  await controls.point(hit,answer,controls.signal);
  assert.equal(panel.guide(),undefined);
  const execute=()=>{writes++;return {ok:true,changed:true};};
  assert.equal((await controls.control('click',execute)).ok,true);
  assert.equal(writes,1);
  assert.deepEqual(panel.displayed,[]);
  panel.visibility(false);
  const moving=controls.point(hit,answer,controls.signal);
  assert.ok(panel.guide());
  // Ctrl/Command alone commonly reaches the page before the browser handles the tab shortcut.
  const modifier=new Event('keydown');
  Object.defineProperties(modifier,{isTrusted:{value:true},key:{value:'Meta'}});
  panel.doc.dispatchEvent(modifier);
  assert.equal(controls.signal.aborted,false);
  panel.visibility(true);
  await moving;
  panel.guide().onArrive();
  assert.deepEqual(panel.spoken,[]);
  panel.visibility(false);
  const preparing=controls.control('click',execute);
  panel.visibility(true);
  assert.equal((await preparing).ok,true);
  assert.equal(writes,2);
  assert.equal(panel.calls.filter(msg=>msg.type==='agentVerify' && msg.runId===start.runId).length,2);
  // A tab switch is not evidence of navigation. Only the expected document change counts.
  const from=panel.context.location.href, to=from+'#list';
  panel.context.location.hash='list';
  controls.expectRoute({url:to});
  assert.equal(await controls.waitForNavigation({url:to},controls.signal,from),'same-document');
  await controls.decide({observationId:'observed',candidates:[]},[],[]);
  const step=panel.calls.find(msg=>msg.type==='agentStep');
  assert.equal(step.taskId,start.runId);
  assert.equal(step.backgroundAuthorized,true);
  finish({status:'done',message:'펼쳤어요.'});
  await turn();
  assert.match(panel.calls.find(msg=>msg.type==='historyOutcome').outcome,/완료/);
  assert.deepEqual(panel.spoken,[]);
});

test('an approval change that cannot be saved names the fallback mode in the display language',async()=>{
  for (const [language,expected] of [['ko','저장하지 못했어요. 이 탭은 ‘항상 확인’으로 진행해요. 다시 선택해 주세요.'],
    ['en','Couldn’t save. This tab will use “Ask every time.” Choose again to retry.']]) {
    const panel=taskPanel('auto',async()=>assert.fail('unexpected run'));
    panel.prefs.language=language;
    const send=panel.context.chrome.runtime.sendMessage;
    panel.context.chrome.runtime.sendMessage=async msg=>{
      if (msg.type==='setApprovalMode') return {ok:false,message:'unavailable'};
      return send(msg);
    };
    panel.send({type:'toggle'}); await turn();
    const item=panel.root().querySelector('.approvalMenu').children.find(node=>node.dataset.approvalMode==='browser');
    item.dispatchEvent(trustedEvent('click')); await turn();
    assert.equal(panel.root().querySelector('.approvalNotice').textContent,expected);
  }
});

test('an open panel relabels its voice and dictation controls when the display language changes',async()=>{
  const panel=taskPanel('auto',async()=>assert.fail('unexpected run'));
  panel.send({type:'toggle'}); await turn();
  const button=panel.root().querySelector('.dictate');
  panel.visibility(true);
  assert.equal(button.textContent,'받아쓰기');
  panel.send({type:'language',language:'en'});
  assert.equal(button.textContent,'Dictate');
  assert.equal(panel.context.relabeled,1);
  panel.send({type:'language',language:'ko'});
  assert.equal(button.textContent,'받아쓰기');
  assert.equal(panel.context.relabeled,2);
});

test('saved outcomes keep the same markers whichever display language is chosen',async()=>{
  for (const language of ['ko','en']) {
    const results=[['완료 · Found it.',async()=>({status:'done',message:'Found it.'})],
      ['멈춤 · Sign in first.',async()=>({status:'blocked',message:'Sign in first.'})],
      ['멈춤 · Lost the page.',async()=>{throw Error('Lost the page.');}],
      ['Here it is.',async()=>({status:'answer',message:'Here it is.'})]];
    for (const [expected,run] of results) {
      const panel=taskPanel('auto',run);
      panel.prefs.language=language;
      panel.send({type:'toggle'}); await turn();
      assert.equal(panel.context.YogiI18n.language,language);
      panel.ask('목록을 찾아줘'); await turn();
      assert.equal(panel.calls.find(msg=>msg.type==='historyOutcome').outcome,expected,language);
      if (expected.endsWith('page.'))
        assert.equal(panel.root().querySelector('.status').textContent,(language==='en' ? 'Paused · ' : '멈춤 · ')+'Lost the page.');
    }
    const stopped=taskPanel('auto',()=>new Promise(()=>{}));
    stopped.prefs.language=language;
    stopped.send({type:'toggle'}); await turn();
    stopped.ask('목록을 찾아줘'); await turn();
    stopped.root().querySelector('.stopTask').dispatchEvent(trustedEvent('click'));
    await turn();
    assert.equal(stopped.calls.find(msg=>msg.type==='historyOutcome')?.outcome,'작업을 중단했어요.',language);
  }
});

for (const mode of ['ask','guide']) {
  test(mode+' panel run stops when its tab is hidden',async()=>{
    let controls,finish;
    const panel=taskPanel(mode,options=>{controls=options;return new Promise(resolve=>{finish=resolve;});});
    panel.send({type:'toggle'});
    await turn();
    panel.ask('목록을 찾아줘');
    await turn();
    assert.ok(controls);
    panel.visibility(true);
    assert.equal(controls.signal.aborted,true);
    assert.equal(panel.calls.some(msg=>msg.type==='agentBegin'),false);
    assert.ok(panel.calls.some(msg=>msg.type==='agentDisarm' && msg.closeRun));
    finish({status:'done',message:'정리'});
    await turn();
  });
}

test('an actual pointer press in the active task’s embedded document stops it, a tab switch or script focus does not',async()=>{
  let controls, finish;
  const panel=taskPanel('auto',options=>{controls=options; return new Promise(resolve=>{finish=resolve;});});
  const embedded=new EventTarget();
  panel.doc.querySelectorAll=sel=>sel==='iframe' ? [{contentDocument:embedded},{contentDocument:null}] : [];
  panel.send({type:'toggle'});
  await turn();
  panel.ask('목록을 펼쳐줘');
  await turn();
  embedded.dispatchEvent(new Event('focus'));
  embedded.dispatchEvent(new Event('pointerdown'));
  panel.visibility(true);
  panel.context.window.dispatchEvent(new Event('blur'));
  assert.equal(controls.signal.aborted,false);
  panel.visibility(false);
  const press=new Event('pointerdown');
  Object.defineProperty(press,'isTrusted',{value:true});
  embedded.dispatchEvent(press);
  assert.equal(controls.signal.aborted,true);
  assert.ok(panel.calls.some(m=>m.type==='agentDisarm' && m.closeRun));
  finish({status:'done',message:'이전 결과'});
  await turn();
  assert.ok(!panel.calls.some(m=>m.type==='historyOutcome' && m.outcome.includes('이전 결과')));
});

test('a lost worker reply only continues a confirmed handoff without opening the destination twice',async()=>{
  for (const saved of [true,false]) {
    const panel=taskPanel('auto',async options=>{
      await options.openDestination({runId:options.runId,goal:options.goal,step:2,expectedURL:'https://library.test/manual',history:[]});
      return {status:'handoff'};
    });
    const runtime=panel.context.chrome.runtime, original=runtime.sendMessage;
    const opens=[],lookups=[];
    runtime.sendMessage=async msg=>{
      if (msg.type==='agentOpen') {
        opens.push(msg);
        throw Error('A listener indicated an asynchronous response by returning true, but the message channel closed before a response was received');
      }
      if (msg.type==='agentHandoffStatus') {
        lookups.push(msg);
        return {ok:true,value:saved ? {opened:true,delivery:{state:'permission',site:'library.test'}} : {opened:false}};
      }
      return original(msg);
    };
    panel.send({type:'toggle'});
    await turn();
    panel.ask('도서관에서 찾아줘');
    await turn();
    assert.equal(opens.length,1);
    assert.equal(lookups.length,1);
    assert.equal(lookups[0].runId,opens[0].runId);
    assert.equal(lookups[0].expectedURL,opens[0].expectedURL);
    assert.equal(panel.calls.some(m=>m.type==='historyOutcome'),!saved);
    if (saved) assert.match(panel.root().querySelector('.status').textContent,/library\.test/u);
  }
});

test('a same-tab link handled by a new child yields ownership while the child is still loading',async()=>{
  let options,finish;
  const panel=taskPanel('auto',controls=>{options=controls;return new Promise(resolve=>{finish=resolve;});});
  panel.send({type:'toggle'});
  await turn();
  panel.ask('안내 링크를 열고 그 페이지 제목을 읽어 줘');
  await turn();
  const sourceURL=panel.context.location.href, expectedURL='https://library.test/guide';
  const makeArm=step=>({runId:options.runId,goal:options.goal,step,expectedURL,newTab:false,history:[]});
  await options.arm(makeArm(1));
  await options.disarm(options.runId);
  await options.arm(makeArm(2));
  panel.visibility(true);
  const notice={type:'agentDelivery',runId:options.runId,sourceURL,state:'loading',step:2};
  const status=panel.root().querySelector('.status');
  panel.send({...notice,step:1});
  panel.send({...notice,sourceURL:sourceURL+'?other'});
  assert.doesNotMatch(status.textContent,/목적지 탭/);
  const waiting=options.waitForNavigation({url:expectedURL,newTab:false},options.signal,sourceURL);
  panel.send(notice);
  assert.equal(await waiting,'handoff');
  finish({status:'handoff'});
  await turn();
  assert.equal(panel.calls.filter(m=>m.type==='agentDisarm').length,1);
  assert.equal(panel.calls.some(m=>m.type==='historyOutcome'),false);
  assert.equal(panel.root().querySelector('.stopTask').hidden,false);
  panel.send({...notice,state:'received'});
  assert.equal(panel.root().querySelector('.stopTask').hidden,true);
  assert.match(status.textContent,/작업을 이어가고/);
});

test('a deletion from another panel stops a matching resumed task before it can act',async()=>{
  let active, controls, finish;
  const panel=taskPanel('browser',options=>{controls=options;return new Promise(resolve=>{finish=resolve;});});
  panel.context.YogiChatPanel.attach=({resetWork})=>({
    begin(id){ active=id; return {threadId:id}; },
    deleted(ids){ if (ids.includes(active)) resetWork(); },
    clear:noop,change:noop,refresh:noop,resume:async()=>[]
  });
  panel.visibility(true);
  const runId='followup';
  panel.send({type:'agentResume',expectedURL:panel.context.location.href,expectedModelRevision:6,approvalRevision:4,
    runId,goal:'목록을 확인해줘',step:2,backgroundAuthorized:true});
  await turn();
  panel.send({type:'chatDeleted',threadIds:['different'],runIds:['unrelated']});
  assert.equal(controls.current(),true);
  // A destination knows its own turn ID before it has read the parent thread.
  panel.send({type:'chatDeleted',threadIds:['original-thread'],runIds:[runId]});
  assert.equal(controls.signal.aborted,true);
  assert.ok(panel.calls.some(msg=>msg.type==='agentDisarm' && msg.runId===runId));
  finish({status:'done',message:'끝'});
  await turn();
  assert.ok(!panel.calls.some(msg=>msg.type==='historyOutcome' && msg.outcome.includes('끝')));
});

test('an authenticated automatic handoff resumes hidden without focusing and is interrupted by a settings change',async()=>{
  let controls,finish;
  const panel=taskPanel('browser',options=>{controls=options;return new Promise(resolve=>{finish=resolve;});});
  panel.visibility(true);
  const resume={type:'agentResume',expectedURL:panel.context.location.href,expectedModelRevision:6,approvalRevision:4,
    runId:'work',goal:'목록을 확인해줘',step:2};
  assert.equal(panel.send(resume).ok,false);
  assert.equal(panel.root(),undefined);
  assert.equal(panel.send({...resume,backgroundAuthorized:true}).ok,true);
  await turn();
  const firstControls = controls;
  assert.equal(panel.send({...resume,backgroundAuthorized:true}).ok,true);
  await turn();
  assert.equal(controls,firstControls);
  assert.equal(controls.signal.aborted,false);
  assert.equal(controls.step,2);
  assert.equal(controls.current(),true);
  assert.deepEqual(panel.focuses,[]);
  assert.equal(panel.calls.some(msg=>msg.type==='agentBegin'),false);
  panel.send({type:'approvalMode',approvalMode:'ask',approvalRevision:5});
  assert.equal(controls.signal.aborted,true);
  assert.equal(panel.pageOptions().backgroundAllowed(),false);
  finish({status:'done',message:'정리'});
  await turn();
});

test('showing the new destination preserves page focus and carries its next action through another tab switch',async()=>{
  let options,finish,writes=0;
  const panel=taskPanel('browser',controls=>{options=controls;return new Promise(resolve=>{finish=resolve;});});
  const runId='visible-destination';
  assert.equal(panel.send({type:'agentResume',runId,goal:'문서 제목을 변경해줘',expectedURL:panel.context.location.href,
    expectedModelRevision:6,approvalRevision:4,step:3,backgroundAuthorized:true}).ok,true);
  await turn();
  assert.deepEqual(panel.focuses,[]);
  assert.equal(options.step,3);
  panel.visibility(true);
  await options.control('type',()=>{writes++;return {ok:true,changed:true};});
  assert.equal(writes,1);
  assert.ok(panel.calls.some(m=>m.type==='agentVerify' && m.runId===runId));
  finish({status:'done',message:'제목을 바꿨어요.'});
  await turn();
  assert.ok(panel.calls.some(m=>m.type==='historyOutcome' && m.runId===runId && m.outcome.includes('완료')));
});

test('replacing a task cancels pending execution and checks the grant just before writing',async()=>{
  let controls,finalize,verify;
  const check = new Promise(resolve=>{verify=resolve;});
  const panel=taskPanel('auto',options=>{controls=options;return new Promise(resolve=>{finalize=resolve;});},async()=>{},()=>check);
  panel.send({type:'toggle'});
  await turn();
  panel.ask('첫 번째 작업');
  await turn();
  panel.visibility(true);
  let writes=0;
  const old=controls,resolveOld=finalize;
  const action=old.control('click',()=>{writes++;return {ok:true,changed:true};});
  await turn();
  assert.equal(panel.calls.at(-1).type,'agentVerify');
  panel.visibility(false);
  panel.ask('다른 작업을 해줘');
  verify();resolveOld({status:'done',message:'이전 결과'});
  await assert.rejects(action,{name:'AbortError'});
  assert.equal(writes,0);
  assert.equal(old.current(),false);
  await turn();
  assert.notEqual(controls.runId,old.runId);
  assert.equal(controls.current(),true);
  finalize({status:'done',message:'두 번째 결과'});
  await turn();
});

test('only a trusted click on the current permission receipt opens the scoped access window',async()=>{
  const site='library.test';
  let request, finishPopup;
  const panel=taskPanel('auto',async options=>{
    request={runId:options.runId,goal:options.goal,step:2,expectedURL:'https://'+site+'/manual',history:[]};
    await options.openDestination(request);
    return {status:'handoff'};
  });
  const runtime=panel.context.chrome.runtime, send=runtime.sendMessage, prompts=[];
  runtime.sendMessage=async msg=>{
    if (msg.type==='agentOpen') return {ok:true,value:{opened:true,delivery:{state:'permission',site}}};
    if (msg.type==='agentRequestAccess') {
      prompts.push(msg);
      return new Promise(resolve=>{finishPopup=resolve;});
    }
    return send(msg);
  };
  panel.send({type:'toggle'});
  await turn();
  panel.ask('문서를 찾아줘');
  await turn();
  const button=panel.root().querySelector('.siteAccess'), status=panel.root().querySelector('.status');
  const stop=panel.root().querySelector('.stopTask'), sourceURL=panel.context.location.href;
  const notice={type:'agentDelivery',runId:request.runId,step:request.step,sourceURL};
  const click=()=>{const e=new Event('click');Object.defineProperty(e,'isTrusted',{value:true});button.dispatchEvent(e);};
  assert.equal(button.hidden,false);assert.equal(stop.hidden,false);assert.ok(status.textContent.includes(site));
  panel.send({...notice,state:'loading'});
  panel.send({...notice,runId:'another',state:'failed'});
  panel.send({...notice,step:99,state:'failed'});
  assert.equal(button.hidden,false);
  button.dispatchEvent(new Event('click'));
  panel.context.location.hash='different';
  click();
  panel.context.location.hash='';
  assert.equal(prompts.length,0);
  click(); click();
  assert.equal(prompts.length,1);
  assert.deepEqual({...prompts[0]},{type:'agentRequestAccess',runId:request.runId,step:2,sourceURL});
  finishPopup({ok:true,value:{opened:true}});
  await turn();
  // The user can retry if they close the permission window without granting it.
  assert.equal(button.disabled,false);
  click();
  assert.equal(prompts.length,2);
  panel.send({...notice,state:'verify-site'});
  panel.send({...notice,state:'loading'});
  assert.equal(button.hidden,true);
  assert.equal(stop.hidden,false);
  assert.match(status.textContent,/이미 허용됐어요/);
  panel.send({...notice,state:'retrying'});
  assert.equal(button.hidden,true);
  assert.equal(stop.hidden,false);
  assert.match(status.textContent,/다시 확인/);
  panel.send({...notice,state:'received'});
  finishPopup({ok:false,code:'access_expired'});
  await turn();
  panel.send({...notice,state:'permission',site});
  assert.equal(button.hidden,true);
  assert.equal(stop.hidden,true);
  assert.match(status.textContent,/작업을 이어가고/);
  click();
  assert.equal(prompts.length,2);
});

test('expired permission checkpoints remove the grant button and older workers retain a toolbar fallback',async()=>{
  const panel=taskPanel('auto',async options=>{
    await options.openDestination({runId:options.runId,goal:options.goal,step:1,expectedURL:'https://maps.test/',history:[]});
    return {status:'handoff'};
  });
  const runtime=panel.context.chrome.runtime, send=runtime.sendMessage;
  let site='maps.test';
  runtime.sendMessage=async msg=>{
    if (msg.type==='agentOpen') return {ok:true,value:{opened:true,delivery:{state:'permission',site}}};
    if (msg.type==='agentRequestAccess') return {ok:false,code:'access_expired'};
    return send(msg);
  };
  panel.send({type:'toggle'});
  await turn();
  panel.ask('지도를 찾아줘');
  await turn();
  const button=panel.root().querySelector('.siteAccess'),status=panel.root().querySelector('.status');
  const click=new Event('click'); Object.defineProperty(click,'isTrusted',{value:true});
  assert.equal(button.hidden,false);
  button.dispatchEvent(click);
  await turn();
  assert.equal(button.hidden,true); assert.match(status.textContent,/시간이 지났/);
  site=undefined;
  panel.ask('새 문서를 찾아줘');
  await turn();
  assert.equal(button.hidden,true);assert.match(status.textContent,/퍼즐 아이콘/);
});

test('replacing or stopping a task clears only that task’s pending site access',async()=>{
  const panel=taskPanel('auto',async options=>{
    await options.openDestination({runId:options.runId,goal:options.goal,step:1,expectedURL:'https://maps.test/',history:[]});
    return {status:'handoff'};
  });
  const runtime=panel.context.chrome.runtime, send=runtime.sendMessage;
  let finishFirst, secondRun;
  runtime.sendMessage=async msg=>{
    if (msg.type!=='agentOpen') return send(msg);
    if (!finishFirst) return new Promise(resolve=>{finishFirst=resolve;});
    secondRun=msg.runId;
    return {ok:true,value:{opened:true,delivery:{state:'permission',site:'maps.test'}}};
  };
  panel.send({type:'toggle'});
  await turn();
  panel.ask('첫 문서를 찾아줘');
  await turn();
  panel.ask('다른 문서를 찾아줘');
  await turn();
  finishFirst({ok:false,code:'access_expired'});
  await turn();
  const button=panel.root().querySelector('.siteAccess');
  assert.equal(button.hidden,false);
  const stop=panel.root().querySelector('.stopTask'),click=new Event('click');
  Object.defineProperty(click,'isTrusted',{value:true});
  stop.dispatchEvent(click);
  assert.equal(button.hidden,true);
  assert.equal(stop.hidden,true);
  assert.ok(panel.calls.some(m=>m.type==='agentDisarm' && m.runId===secondRun && m.closeRun));
});

test('an arriving task keeps running when its page rewrites its own address, and a stop right after arrival is recorded',async()=>{
  let controls,finish;
  const panel=taskPanel('browser',options=>{controls=options;return new Promise(resolve=>{finish=resolve;});});
  const resume={type:'agentResume',expectedURL:panel.context.location.href,expectedModelRevision:6,approvalRevision:4,
    runId:'arrived',goal:'검색 결과에서 문서를 열어줘',step:3,backgroundAuthorized:true};
  assert.equal(panel.send(resume).ok,true);
  await turn();
  assert.equal(controls.current(),true);
  // history.replaceState on the same origin (a search page adding its own default parameter).
  const rewritten=new URL(panel.context.location.href); rewritten.searchParams.set('ns0','1');
  panel.context.location.href=rewritten.href;
  assert.equal(controls.current(),true);
  panel.context.location.href='https://elsewhere.example/results';
  assert.equal(controls.current(),false);
  finish({status:'blocked',message:'끝',history:[]});
  await turn();

  // Stopping before the destination's first step still leaves a result in the conversation.
  const early=taskPanel('browser',()=>new Promise(()=>{}));
  early.context.chrome.runtime.sendMessage=(send=>async msg=>msg.type==='preferences' ? new Promise(()=>{}) : send(msg))(early.context.chrome.runtime.sendMessage);
  assert.equal(early.send({...resume,expectedURL:early.context.location.href,runId:'stopped-early'}).ok,true);
  await turn();
  early.root().querySelector('.stopTask').dispatchEvent(trustedEvent('click'));
  await turn();
  assert.ok(early.calls.some(msg=>msg.type==='historyOutcome' && msg.runId==='stopped-early' && msg.outcome==='작업을 중단했어요.'));
});

test('the worker\'s stop notice shows only its fixed text and starts no task',async()=>{
  const panel=taskPanel('auto',async()=>assert.fail('Unexpected model or page action'));
  const message='누른 링크가 요청한 주소와 다른 페이지로 연결돼 작업을 멈췄어요. 열린 페이지에서 다시 요청해 주세요.';
  for (const invalid of [{},{message:''},{message:'가'.repeat(301)},{message:42}])
    assert.equal(panel.send({type:'agentStopped',runId:'gone',...invalid}).ok,false);
  assert.equal(panel.root(),undefined);
  assert.equal(panel.send({type:'agentStopped',runId:'gone',message}).ok,true);
  await turn();
  assert.equal(panel.root().querySelector('.status').textContent,message);
  assert.equal(panel.calls.some(msg=>['agentBegin','agentStep','historyStart'].includes(msg.type)),false);
});

test('the panel is height-limited only while a task runs, so a growing conversation cannot cover page controls',async()=>{
  let finish;
  const panel=taskPanel('auto',()=>new Promise(resolve=>{finish=resolve;}));
  panel.send({type:'toggle'});
  await turn();
  const box=panel.root().querySelector('.panel');
  assert.equal(box.classList.contains('working'),false);
  panel.root().querySelector('.question').value='검색창에 입력하고 검색해줘';
  panel.root().querySelector('form').dispatchEvent(trustedEvent('submit'));
  await turn();
  assert.equal(box.classList.contains('working'),true);
  finish({status:'blocked',message:'끝',history:[]});
  await turn();await turn();
  assert.equal(box.classList.contains('working'),false);
  // Stop releases it as well.
  panel.root().querySelector('.question').value='다시 검색해줘';
  panel.root().querySelector('form').dispatchEvent(trustedEvent('submit'));
  await turn();
  assert.equal(box.classList.contains('working'),true);
  panel.root().querySelector('.stopTask').dispatchEvent(trustedEvent('click'));
  await turn();
  assert.equal(box.classList.contains('working'),false);
  assert.match(read('companion.js'),/\.panel\.working\{max-height:/);
});

test('while a clicked link loads, the page being left may rewrite its address; a navigation that never loads still stops',async()=>{
  for (const loads of [true,false]) {
    let controls;
    const panel=taskPanel('browser',options=>{controls=options;return new Promise(()=>{});});
    const start=panel.context.location.href, article=new URL('/wiki/Item',start).href;
    let pendingChecks=0;
    panel.context.chrome.runtime.sendMessage=(send=>async msg=>{
      if (msg.type!=='agentNavigationPending') return send(msg);
      pendingChecks++;
      return {ok:true,value:{pending:loads}};
    })(panel.context.chrome.runtime.sendMessage);
    panel.send({type:'agentResume',expectedURL:start,expectedModelRevision:6,approvalRevision:4,
      runId:'leaving-'+loads,goal:'문서를 열어줘',step:2,backgroundAuthorized:true});
    await turn();
    const nav={url:article,newTab:false,allowRedirect:true};
    controls.expectRoute(nav);
    const rewritten=new URL(start); rewritten.searchParams.set('visit','1');
    panel.context.location.href=rewritten.href; // The site tags the page being left.
    const waiting=controls.waitForNavigation(nav,controls.signal,start).then(v=>({arrival:v}),e=>({error:e.message}));
    await new Promise(resolve=>setTimeout(resolve,400));
    if (loads) {
      assert.equal(controls.current(),true);
      assert.ok(pendingChecks>=2);
      panel.context.location.href=article; // Same-document arrival at the clicked address.
      assert.deepEqual(await waiting,{arrival:'same-document'});
      assert.equal(controls.current(),true);
    } else {
      await new Promise(resolve=>setTimeout(resolve,500));
      // Nothing is loading any more. This link carried a redirect allowance, so the public
      // same-origin address the document ended on is adopted as its location.
      assert.deepEqual(await waiting,{arrival:'same-document'});
    }
  }
  // A plain link without a redirect allowance cannot adopt another address.
  let controls;
  const panel=taskPanel('browser',options=>{controls=options;return new Promise(()=>{});});
  const start=panel.context.location.href;
  panel.send({type:'agentResume',expectedURL:start,expectedModelRevision:6,approvalRevision:4,
    runId:'strict',goal:'문서를 열어줘',step:2,backgroundAuthorized:true});
  await turn();
  const nav={url:new URL('/wiki/Item',start).href,newTab:false};
  controls.expectRoute(nav);
  panel.context.location.href=new URL('/elsewhere',start).href;
  const result=await controls.waitForNavigation(nav,controls.signal,start).then(v=>({arrival:v}),e=>({error:e.message}));
  assert.match(result.error,/다른 화면으로 이동해/u);
});

test('a resumed wrong-page task receives direct and search recovery choices without resubmitting the original goal',async()=>{
  let options;
  const panel=taskPanel('auto',async value=>{options=value;return {status:'done',message:'확인했어요.'};});
  panel.context.document.hidden=true;
  const goal='원래 요청의 문서 제목을 찾아줘', history=[{action:'click',target:'안내',result:'이동했어요.',key:'original'}];
  const recovery={step:2,expectedURL:'https://reference.example/guide',searchHome:'https://lookup.example/'};
  const delivered={type:'agentResume',runId:'same-task',goal,step:2,history,expectedURL:panel.context.location.href,
    backgroundAuthorized:true,expectedModelRevision:6,approvalRevision:4,navigationRecovery:recovery};
  assert.equal(panel.send(delivered).ok,true);
  assert.equal(panel.send(delivered).ok,true);
  await turn();
  assert.equal(options.goal,goal);assert.equal(options.runId,'same-task');assert.equal(options.step,2);
  assert.deepEqual(JSON.parse(JSON.stringify(options.history)),history);
  assert.deepEqual(Array.from(options.tabDestinations,c=>c.url),[recovery.expectedURL,recovery.searchHome]);
  assert.ok(options.tabDestinations.every(c=>c.recovery));
  assert.equal(panel.calls.some(c=>c.type==='historyStart' || c.type==='agentBegin'),false);
});

test('a pending question accepts a button or typed answer in the original run and cancels on Stop',async()=>{
  for (const mode of ['button','typed','stop']) {
    let answer, calls=0;
    const panel=taskPanel('auto',async options=>{
      calls++;
      answer=await options.askUser('Which session?',['Morning','Evening'],240);
      return {status:'done',message:'Confirmed'};
    });
    panel.send({type:'toggle'}); await turn();
    panel.ask('Find my programme'); await turn();
    const root=panel.root(), choices=root.querySelector('.taskChoices');
    assert.equal(root.querySelector('.status').textContent,'Which session?');
    assert.deepEqual(Array.from(choices.children,c=>c.textContent),['Morning','Evening']);
    if (mode==='button') choices.children[1].dispatchEvent(trustedEvent('click'));
    if (mode==='typed') {
      root.querySelector('.question').value='Late afternoon';
      root.querySelector('form').dispatchEvent(trustedEvent('submit'));
    }
    if (mode==='stop') root.querySelector('.stopTask').dispatchEvent(trustedEvent('click'));
    await turn();
    assert.equal(choices.hidden,true);
    assert.equal(calls,1);
    assert.equal(answer,{button:'Evening',typed:'Late afternoon',stop:undefined}[mode]);
    assert.equal(panel.calls.filter(msg=>msg.type==='historyStart').length,1);
    const saved=panel.calls.filter(msg=>msg.type==='historyReply' && msg.action==='ask_user');
    assert.equal(saved.length,mode==='stop' ? 0 : 1);
  }
});
