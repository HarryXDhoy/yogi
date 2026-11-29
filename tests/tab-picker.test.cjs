const { readFileSync } = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const test = require('node:test');

function load(name, globals = {}) {
  const ctx = vm.createContext({ URL, ...globals });
  const file = path.join(__dirname, '..', 'extension', name);
  vm.runInContext(readFileSync(file, 'utf8'), ctx, { filename: file });
  return ctx;
}

test('only an explicit no-match response may start wider tab lookup', () => {
  const provider = load('providers.js').YogiProviders;
  const local = { id: 'current_0', name: '도움말', role: 'button' };
  const tab = { id: 'current_1', name: '시간표', role: 'browser tab' };
  const decode = (targetId) => provider.parse(JSON.stringify({
    targetId, action: 'focus', guide: '시간표를 살펴봐요.', reason: '출발 시간을 확인할 수 있어요.',
  }), [local, tab]);
  assert.equal(decode(tab.id).targetId, tab.id);
  assert.throws(() => decode(''), { code: 'no_match' });
  assert.throws(() => provider.parse(JSON.stringify({
    targetId: '', action: 'focus', guide: '', reason: '',
  }), [local, tab]), { code: 'no_match' });
  for (const wrong of ['previous_1', 'current_9', ' current_1', '시간표', 1, null, undefined]) {
    assert.throws(() => decode(wrong), { code: 'target_mismatch' });
  }
  assert.doesNotMatch(provider.prompt({ question: '도움말', candidates: [local] }), /browser tab/);
  assert.match(provider.prompt({ question: '시간표', candidates: [local, tab] }), /browser tab/);
});

const { webcrypto } = require('node:crypto');

function fixture() {
  const events = () => {
    const callbacks = [];
    return {addListener: cb => callbacks.push(cb), emit: (...args) => Promise.all(callbacks.map(cb => cb(...args)))};
  };
  const tabs = new Map(), records = {}, grants = new Set(), sent = [], moves = [], popups = [], injections = [];
  const permissionKey = spec => JSON.stringify(spec);
  const state = {focused:1, url:'https://home.test/', windowSerial:10};
  function add(id, title, url, win = 1) {
    tabs.set(id,{id, title, url, index:id-1, windowId:win, active:id===1 || win!==1, doc:'doc-'+id, status:'complete'});
  }
  add(1,'시작', state.url);
  add(2,'회의 일정','https://calendar.test/work?private=secret');
  add(3,'급여 내역','https://payroll.test/');
  const actual = id => {const tab=tabs.get(id); if(!tab) throw Error('closed'); return tab;};
  function visible(tab) {
    const copy={...tab};
    if (tab.windowId !== 1 || tab.id === 1 || grants.has('tabs') || grants.has(new URL(tab.url).origin)) return copy;
    delete copy.url; delete copy.title;
    return copy;
  }
  const base='chrome-extension://permission-test/', source={tab:{id:1,windowId:1},documentId:'doc-1',url:state.url};
  const chrome={
    runtime:{getURL:name => base+name}, action:{setTitle:async()=>{},setBadgeText:async()=>{}},
    storage:{session:{
      get:async k=>k==null? structuredClone(records) : {[k]:structuredClone(records[k])},
      set:async data=>Object.assign(records,structuredClone(data)),
      remove:async keys=>[].concat(keys).forEach(k=>delete records[k]),
    }},
    permissions:{contains:async spec=>spec.permissions ? grants.has('tabs') : grants.has(new URL(spec.origins[0]).origin)},
    windows:{
      onRemoved:events(), onFocusChanged:events(),
      get:async id=>({id,focused:state.focused===id}),
      create:async()=>{ const id=++state.windowSerial, tid=id+100;
        add(tid,'','about:blank',id); state.focused=id;popups.push(id);return {id,tabs:[{id:tid}]}; },
      update:async id=>{state.focused=id;},remove:async id=>{tabs.delete(id+100);await chrome.windows.onRemoved.emit(id);},
    },
    tabs:{onActivated:events(),onRemoved:events(),onReplaced:events(),onDetached:events(),onAttached:events(),onUpdated:events(),
      get:async id=>visible(actual(id)),query:async ({windowId})=>[...tabs.values()].filter(t=>t.windowId===windowId).map(visible),
      sendMessage:async(id,msg,target)=>{
        const tab=actual(id);if(target.documentId!==tab.doc)throw Error('changed document');
        sent.push({id,msg});return msg.type==='routeProbe'? {url:tab.url,title:tab.title}:{ok:true};
      },
      update:async(id,opts)=>{const tab=actual(id);if(opts.url)tab.url=opts.url;
        if(opts.active){moves.push(id);tabs.forEach(t=>{if(t.windowId===tab.windowId)t.active=t.id===id;});}
        return visible(tab);
      },
    },
    scripting:{executeScript:async opts=>{
      const tab=actual(opts.target.tabId);
      if(!grants.has(new URL(tab.url).origin))throw Error('denied');
      injections.push(opts.target.tabId);
      return [{frameId:0,documentId:tab.doc,result:opts.args?opts.args[0]===tab.url:tab.url}];
    }},
  };
  const ctx=vm.createContext({chrome,crypto:webcrypto,TextEncoder,URL,setTimeout,clearTimeout,files:['companion.js']});
  ctx.YogiAccount={accountKey:async()=>state.loginKey || ''};
  for(const name of ['agent-model.js','destinations.js','tab-picker.js','tab-routing.js']){
    const file=path.join(__dirname,'..','extension',name);
    vm.runInContext(readFileSync(file,'utf8'),ctx,{filename:file});
  }
  const router=ctx.YogiTabs, picker=ctx.YogiTabPicker;
  const ask=(q,extra={})=>({question:q,requestId:webcrypto.randomUUID(),explicit:true,...extra});
  const options=(p)=>router.options(p,source);
  const go=(p,row)=>router.switchTo({...p,id:row.id},source);
  async function permission(grant=true) {
    const id=popups.at(-1),tab=actual(id+100);
    const sender={tab:{id:tab.id,windowId:id},url:tab.url};
    const {permission}=await picker.handle({type:'routePermissionInfo'},sender);
    if(grant) grants.add(permission.permissions?'tabs':new URL(permission.origins[0]).origin);
    await picker.handle({type:'routePermissionFinish',granted:grant},sender);
    return JSON.parse(permissionKey(permission));
  }
  return {state,source,tabs,grants,sent,popups,moves,injections,chrome,router,ask,options,go,permission,add,records};
}

function starterFixture() {
  const f=fixture(), {chrome,tabs,grants}=f;
  const source=tabs.get(1);
  source.url=chrome.runtime.getURL('start.html');
  chrome.runtime.id='permission-test';
  chrome.runtime.getContexts=async ({contextTypes,documentUrls,documentIds,tabIds,windowIds,frameIds})=>
    contextTypes.includes('TAB') && documentUrls.includes(source.url) && documentIds.includes(source.doc) &&
    tabIds.includes(source.id) && windowIds.includes(source.windowId) && frameIds.includes(0) ? [{}] : [];
  chrome.tabs.create=async ({windowId,url,active})=>{
    assert.equal(url,'about:blank');
    f.add(4,'',url,windowId);
    Object.assign(tabs.get(4),{active,status:'loading'});
    return {...tabs.get(4)};
  };
  const sender={tab:{id:1,windowId:1},documentId:source.doc,frameId:0,url:source.url,id:chrome.runtime.id};
  const url='https://example.org/task', goal='새 탭에서 '+url+'에서 도움말을 찾아줘';
  grants.add(new URL(url).origin);
  const freshWorker=()=>load('tab-routing.js',{chrome,YogiDestinations:load('destinations.js').YogiDestinations,
    URL,crypto:webcrypto,TextEncoder,setTimeout,clearTimeout,files:['companion.js']}).YogiTabs;
  return {...f,sender,msg:{goal,url},freshWorker};
}
function popupFixture() {
  const f = starterFixture(), {chrome, tabs} = f;
  const start = chrome.runtime.getURL('start.html');
  const context = {contextType:'POPUP', documentId:'popup-1', documentUrl:start, frameId:0, tabId:-1, windowId:-1, incognito:false};
  f.state.popup = context;
  chrome.windows.getLastFocused = async () => ({id:f.state.lastFocused ?? f.state.focused});
  const sender = {id:chrome.runtime.id, url:start, origin:'chrome-extension://permission-test'};
  const msg = {...f.msg, tabId:1, windowId:1, popupDocumentId:context.documentId};
  tabs.get(1).url = undefined; // Chrome can hide the current new tab's URL even from the toolbar popup.
  chrome.runtime.getContexts = async filter => {
    if (filter.contextTypes.includes('POPUP')) return f.state.popup ? [f.state.popup] : [];
    const docs = [...tabs.values()].map(tab => ({contextType:'TAB',frameId:0,tabId:tab.id,windowId:tab.windowId,
      documentId:tab.doc, documentUrl:tab.url}));
    return docs.filter(d => filter.tabIds.includes(d.tabId) && filter.windowIds.includes(d.windowId) &&
      filter.frameIds.includes(d.frameId) && (!filter.documentIds || filter.documentIds.includes(d.documentId)) &&
      (!filter.documentUrls || filter.documentUrls.includes(d.documentUrl)));
  };
  chrome.tabs.create = async () => { throw Error('unexpected extra tab'); };
  chrome.tabs.remove = async () => { throw Error('unexpected tab removal'); };
  const navigate = chrome.tabs.update;
  chrome.tabs.update = async (id,opts) => {
    if (opts.url) Object.assign(tabs.get(id),{doc:'document-of-' + opts.url, status:'loading'});
    return navigate(id,opts);
  };
  function permissionSender() {
    const tab=tabs.get(1);
    return {id:chrome.runtime.id,url:tab.url,frameId:0,documentId:tab.doc,tab:{id:tab.id,windowId:tab.windowId}};
  }
  return {...f,start,context,sender,msg,permissionSender};
}
test('a toolbar popup without sender tab metadata binds silently to the focused tab, including a hidden URL',async()=>{
  const f=popupFixture(), {router,msg,sender}=f;
  assert.equal((await router.popupSource({tabId:1,windowId:1},sender)).popupDocumentId,f.context.documentId);
  assert.equal(await router.popupFailure(1),null);
  assert.equal(f.tabs.size,3); assert.equal(f.tabs.get(1).url,undefined); assert.equal(f.sent.length,0);
  for (const change of [{url:f.start+'?fake'},{id:'other'},{documentId:'old'},{frameId:1},{tab:{id:1,windowId:1}}])
    await assert.rejects(router.popupSource(msg,{...sender,...change}));
  for (const change of [{popupDocumentId:'closed'},{tabId:2},{windowId:2},{tabId:-1}])
    await assert.rejects(router.startWebGoal({...msg,...change},sender));
  for (const change of [{contextType:'TAB'},{frameId:1},{documentUrl:f.start+'?fake'},{windowId:2},{incognito:true}]) {
    f.state.popup={...f.context,...change};
    await assert.rejects(router.popupSource(msg,sender));
  }
  f.state.popup=f.context; f.state.focused=-1; f.state.lastFocused=1;
  assert.equal((await router.popupSource(msg,sender)).id,1);
  delete f.state.lastFocused; f.state.focused=2;
  await assert.rejects(router.startWebGoal(msg,sender));
  assert.equal(f.tabs.get(1).url,undefined); assert.equal(f.moves.length,0);
});
test('explicit popup submission resumes once in the original tab after popup dismissal and worker restart',async()=>{
  const f=popupFixture(), {router,msg,sender}=f;
  const [a,b]=await Promise.allSettled([router.startWebGoal(msg,sender),router.startWebGoal(msg,sender)]);
  assert.equal(a.value.opened,true); assert.equal(b.status,'rejected'); assert.equal(f.tabs.size,3);
  assert.equal(f.tabs.get(1).url,msg.url); assert.equal(f.records['route-arrival:1'].id,a.value.requestId);
  f.state.popup=null;
  f.tabs.get(1).status='complete';
  const restarted=f.freshWorker();
  await Promise.all([restarted.resume(1),restarted.resume(1,true)]);
  assert.equal(f.records['route-arrival:1'],undefined);
  assert.deepEqual(f.sent.filter(e=>e.msg.type==='routeEnter').map(({id,msg})=>[id,msg.question]),[[1,msg.goal]]);
  assert.deepEqual(f.moves,[]);
});
test('active popup and source are rechecked after storage writes and an existing route cannot be overwritten',async()=>{
  for(const scenario of ['closed','unfocused','superseded','navigation-failure']){
    const f=popupFixture(), {chrome,router,msg,sender}=f;
    const original=chrome.storage.session.set;
    chrome.storage.session.set=async data=>{
      await original(data);
      if(scenario==='closed') f.state.popup=null;
      if(scenario==='unfocused') f.state.focused=2;
    };
    if(scenario==='superseded') f.records['route-arrival:1']={id:'already-running',expires:Date.now()+30000};
    if(scenario==='navigation-failure') chrome.tabs.update=async()=>{throw Error('tab closed');};
    await assert.rejects(router.startWebGoal(msg,sender));
    assert.equal(f.records['route-arrival:1']?.id,scenario==='superseded'?'already-running':undefined);
    assert.equal(f.tabs.size,3); assert.equal(f.tabs.get(1).url,undefined); assert.equal(f.moves.length,0);
  }
});
test('failure after popup dismissal stays with its source tab and is consumed only once',async()=>{
  const f=popupFixture(), {router,msg,sender}=f;
  const started=await router.startWebGoal(msg,sender);
  f.state.popup=null;
  Object.assign(f.tabs.get(1),{url:'https://other.test/',status:'complete'});
  await router.resume(1);
  assert.equal(f.records['route-arrival:1'],undefined);
  assert.equal(await router.popupFailure(2),null);
  const failure=await router.popupFailure(1);
  assert.equal(failure.requestId,started.requestId); assert.match(failure.message,/다른 주소/);
  assert.equal(await router.popupFailure(1),null);
  assert.deepEqual(f.moves,[]); assert.ok(!f.sent.some(e=>e.msg.question)); assert.equal(f.tabs.size,3);
});
test('first-time site access survives Chrome dismissing the popup and starts the goal in the very same tab',async()=>{
  const f=popupFixture(), {router,msg,sender}=f; f.grants.clear();
  const started=await router.startWebGoal(msg,sender);
  assert.equal(f.tabs.size,3); assert.equal(f.tabs.get(1).url,f.start+'#permission');
  f.state.popup=null; f.tabs.get(1).status='complete';
  const restarted=f.freshWorker(), page=f.permissionSender();
  assert.equal(await restarted.resume(1),true);
  const info=await restarted.getStartPermission({},page);
  assert.equal(info.requestId,started.requestId); assert.equal(info.goal,msg.goal); assert.equal(info.hostname,'example.org');
  assert.deepEqual([...info.origins],['https://example.org/*']);
  await assert.rejects(restarted.finishStartPermission({requestId:info.requestId},page),/접근/);
  f.grants.add('https://example.org');
  await assert.rejects(restarted.finishStartPermission({requestId:'stale-id'},page));
  await assert.rejects(restarted.finishStartPermission({requestId:info.requestId},{...page,documentId:'stranger'}));
  await assert.rejects(restarted.getStartPermission({},sender));
  assert.equal(f.tabs.get(1).url,f.start+'#permission');
  assert.equal((await restarted.finishStartPermission({requestId:info.requestId},page)).requestId,started.requestId);
  assert.equal(f.tabs.get(1).url,msg.url); assert.equal(f.moves.length,0);
  f.tabs.get(1).status='complete'; await restarted.resume(1);
  assert.deepEqual(f.sent.filter(e=>e.msg.type==='routeEnter').map(({id,msg})=>[id,msg.question]),[[1,f.msg.goal]]);
  assert.equal(f.records['route-arrival:1'],undefined);
});
test('cancelling, navigating away, or replacing the permission document abandons its pending goal',async()=>{
  for (const scenario of ['cancel','navigate','leave-before-ready','close','expired']) {
    const f=popupFixture(), {router,msg,sender}=f; f.grants.clear();
    const {requestId}=await router.startWebGoal(msg,sender);
    f.state.popup=null;
    const page=f.permissionSender();
    if(scenario!=='leave-before-ready') await router.getStartPermission({},page);
    if(scenario==='cancel') await router.cancelStartPermission({requestId},page);
    else if(scenario==='navigate' || scenario==='leave-before-ready') {
      Object.assign(f.tabs.get(1),{doc:'new-page',url:'https://other.test/',status:'complete'});
      await router.resume(1);
    } else if(scenario==='close') {
      f.tabs.delete(1); await f.chrome.tabs.onRemoved.emit(1); await new Promise(r=>setImmediate(r));
    } else {
      f.records['route-arrival:1'].expires=Date.now()-10;
      await assert.rejects(router.getStartPermission({},page),/시간/);
    }
    assert.equal(f.records['route-arrival:1'],undefined);
    assert.ok(!f.sent.some(e=>e.msg.question));
  }
});

test('only the visible packaged start document can start its derived, permitted destination',async()=>{
  const f=starterFixture(), {sender,msg,router}=f;
  for (const change of [{id:'other'},{url:'https://example.org/'},{url:sender.url+'?again'},{documentId:'old'},
    {frameId:1},{documentLifecycle:'cached'},{tab:{id:2,windowId:1}}]) {
    await assert.rejects(router.startWebGoal(msg,{...sender,...change}));
  }
  for (const change of [{url:'https://other.example/'},{goal:'x'.repeat(1001)},{goal:'file:///secret 열어줘'}])
    await assert.rejects(router.startWebGoal({...msg,...change},sender));
  f.state.focused=2;
  await assert.rejects(router.startWebGoal(msg,sender));
  f.state.focused=1;f.grants.clear();
  await assert.rejects(router.startWebGoal(msg,sender),/접근/);
  assert.equal(f.tabs.size,3);
});
test('startup survives a worker wake and simultaneous arrivals on a pinned destination, once',async()=>{
  const f=starterFixture(), {msg,sender,router}=f;
  const [one,two]=await Promise.allSettled([router.startWebGoal(msg,sender),router.startWebGoal(msg,sender)]);
  assert.equal(one.value.opened,true);
  assert.equal(two.status,'rejected');
  const target=f.tabs.get(4);
  assert.equal(target.url,msg.url);
  assert.equal(target.active,true);
  assert.equal(f.records['route-arrival:4'].id,one.value.requestId);
  await router.resume(4);
  target.status='complete';target.url+='/';
  const restarted=f.freshWorker();
  await Promise.all([restarted.resume(4),restarted.resume(4,true)]);
  const enters=f.sent.filter(e=>e.msg.type==='routeEnter');
  assert.equal(enters.length,1);
  assert.deepEqual([enters[0].id,enters[0].msg.question,enters[0].msg.expectedURL,enters[0].msg.starter],
    [4,msg.goal,target.url,true]);
  assert.equal(f.records['route-arrival:4'],undefined);
  assert.equal(f.records['route-previous:4'],undefined);
});
test('starter files reach the pinned destination only while its original login is current',async()=>{
  const attachments=[{kind:'text',name:'안내.txt',text:'다음 행사는 토요일입니다.'}];
  for (const switched of [false,true]) {
    const f=starterFixture(), request={...f.msg,attachments};
    await assert.rejects(f.router.startWebGoal(request,f.sender),/로그인/);
    f.state.loginKey='original-login';
    await f.router.startWebGoal(request,f.sender);
    const dest=f.tabs.get(4);
    assert.equal(dest.url,f.msg.url);
    dest.status='complete';
    if (switched) f.state.loginKey='new-login';
    await f.router.resume(4);
    const delivered=f.sent.filter(e=>e.msg.attachments);
    assert.equal(delivered.length,switched ? 0 : 1);
    if (!switched) {
      assert.equal(delivered[0].msg.type,'routeEnter');
      assert.equal(delivered[0].id,4);
      assert.deepEqual(delivered[0].msg.attachments,attachments);
    }
    assert.equal(f.records['route-arrival:4'],undefined);
  }
});

test('a protected or changed destination preserves the goal in the starter without sending it',async()=>{
  for (const scenario of ['redirect','wrongPath','revoked','viewer']) {
    const f=starterFixture(), started=await f.router.startWebGoal(f.msg,f.sender);
    await f.router.resume(4);
    const target=f.tabs.get(4);target.status='complete';
    if (scenario==='redirect') {target.url='https://other.test/';f.grants.add('https://other.test');}
    if (scenario==='wrongPath') target.url='https://example.org/login';
    if (scenario==='revoked') f.grants.clear();
    if (scenario==='viewer') f.chrome.scripting.executeScript=async()=>{throw Error('unsupported viewer');};
    await f.router.resume(4);
    assert.equal(f.records['route-arrival:4'],undefined);
    assert.equal(f.records['start-failure:1']?.requestId,started.requestId);
    assert.ok(f.tabs.get(1).active);
    assert.ok(!f.sent.some(e=>e.msg.question),scenario);
  }
});

test('a named tab request resumes after separate metadata and exact-host grants',async()=>{
  const f=fixture();await f.router.enroll(1,'doc-1');const p=f.ask('회의 일정 탭에서 도움말을 찾아줘');
  assert.equal((await f.options(p)).permissionPending,true);
  assert.deepEqual(await f.permission(),{permissions:['tabs']});
  assert.equal(f.sent.at(-1).msg.requestId,p.requestId);
  const {tabs}=await f.options(p); assert.equal(tabs.length,1);
  assert.match(tabs[0].name,/회의 일정/); assert.equal(tabs[0].preferred,true);
  assert.doesNotMatch(JSON.stringify(tabs),/secret|급여/);
  assert.equal((await f.go(p,tabs[0])).permissionPending,true);
  assert.deepEqual(f.moves,[]); assert.deepEqual(f.injections,[]);
  assert.deepEqual(await f.permission(),{origins:['https://calendar.test/*']});
  await f.go(p,tabs[0]);
  assert.deepEqual(f.moves,[2]);
  assert.deepEqual(f.injections,[2,2]);
  assert.equal(f.sent.find(e=>e.msg.type==='routeEnter').msg.question,p.question);
});

test('known URL reuses an existing tab with just the single host grant',async()=>{
  const f=fixture();await f.router.enroll(1,'doc-1');const p=f.ask('https://calendar.test/work?private=secret 열어줘');
  const {tabs}=await f.options(p);const target=tabs.find(t=>t.preferred);
  assert.equal(f.popups.length,0);
  assert.equal((await f.go(p,target)).permissionPending,true);
  assert.deepEqual(await f.permission(),{origins:['https://calendar.test/*']});
  await f.go(p,target);
  assert.deepEqual(f.moves,[2]);assert.equal(f.grants.has('tabs'),false);
});

test('guide mode, a local no-match and blank-tab requests do not prompt for metadata',async()=>{
  const f=fixture();await f.router.enroll(1,'doc-1');
  for(const req of [f.ask('일정 탭 열기',{guideOnly:true}),f.ask('설정 찾기',{explicit:false}),f.ask('새 탭 열어줘')]){
    assert.equal((await f.options(req)).permissionPending,undefined);
  }
  assert.equal(f.popups.length,0);assert.deepEqual(f.moves,[]);
});

test('ambiguous title matches ask for a choice and skip unrelated tabs',async()=>{
  const f=fixture();await f.router.enroll(1,'doc-1');f.grants.add('tabs');f.add(4,'회의 일정','https://calendar.test/other');
  const result=await f.options(f.ask('회의 일정 탭으로 이동해 줘'));
  assert.equal(result.ambiguous,true); assert.equal(result.tabs.length,2);
  assert.notEqual(result.tabs[0].name,result.tabs[1].name);
  assert(!JSON.stringify(result.tabs).includes('급여'));assert.deepEqual(f.moves,[]);
});

test('if a host grant reveals multiple matching open pages, the same ticket receives fresh choices',async()=>{
  const f=fixture();await f.router.enroll(1,'doc-1');
  f.add(4,'수학 실습','https://colab.research.google.com/drive/A');
  f.add(5,'과학 실습','https://colab.research.google.com/drive/B');
  const p=f.ask('코랩에서 실습을 시작해 줘');
  const {tabs}=await f.options(p);const first=tabs.find(t=>t.preferred);
  assert.equal((await f.go(p,first)).permissionPending,true);
  await f.permission();
  const result=await f.go(p,first);
  assert.equal(result.reselect,true);assert.equal(result.tabs.length,2);
  await assert.rejects(f.go(p,first));
  await f.go(p,result.tabs.find(t=>t.name.includes('과학')));
  assert.deepEqual(f.moves,[5]);
});

test('reload or URL changes after a title selection invalidate that tab ticket',async()=>{
  const f=fixture();await f.router.enroll(1,'doc-1');f.grants.add('tabs');f.grants.add('https://calendar.test');
  const p=f.ask('회의 일정 탭에서 찾아줘'),{tabs}=await f.options(p);
  f.tabs.get(2).doc='reloaded';
  await f.chrome.tabs.onUpdated.emit(2,{status:'loading'});
  await assert.rejects(f.go(p,tabs[0]));assert.deepEqual(f.moves,[]);assert.deepEqual(f.injections,[]);
});

test('dismissal, explicit denial, manual window change, and Esc never activate the destination',async()=>{
  for(const action of ['closed','denied','focus','escape']){
    const f=fixture();await f.router.enroll(1,'doc-1');const p=f.ask('회의 일정 탭으로 가줘');
    await f.options(p);
    if(action==='closed')await f.chrome.windows.remove(f.popups.at(-1));
    if(action==='denied')await f.permission(false);
    if(action==='focus'){f.state.focused=9;await f.permission();assert.equal(f.state.focused,9);}
    if(action==='escape')await f.router.cancel(f.source,p.requestId);
    assert.deepEqual(f.moves,[]);
    assert.equal(f.sent.some(({msg})=>msg.type==='routePermissionResult'&&msg.granted),false);
  }
});

test('a restored active CodeMirror panel can request Desmos access after losing its routing record', async () => {
  const f = fixture();
  const sourceURL = 'https://codemirror.net/';
  f.source.url = f.tabs.get(1).url = sourceURL;
  f.source.frameId = 0;
  f.grants.add(new URL(sourceURL).origin);
  await f.chrome.storage.session.set({[f.source.documentId]: 1, 'route-member:1': {tabId:1, windowId:1, documentId:'other-history-entry'}});
  const request = f.ask('Desmos에서 꼭짓점이 (2,3)이고 아래로 열리는 포물선을 그려줘.');
  const {tabs} = await f.options(request);
  const desmos = tabs.find(tab => tab.preferred);
  assert.match(desmos.name, /Desmos/);
  assert.equal((await f.go(request, desmos)).permissionPending, true);
  assert.deepEqual(await f.permission(), {origins:['https://www.desmos.com/*']});
  assert.deepEqual(f.moves, []);
});

test('a missing routing record cannot be restored by a closed, hidden or replaced source document', async () => {
  for (const changed of ['closed', 'hidden', 'replaced']) {
    const f = fixture();
    f.source.frameId = 0;
    f.grants.add(new URL(f.source.url).origin);
    if (changed !== 'closed') await f.chrome.storage.session.set({[f.source.documentId]:1});
    if (changed === 'hidden') f.tabs.get(1).active = false;
    if (changed === 'replaced') f.tabs.get(1).doc = 'different-document-at-same-url';
    await assert.rejects(f.options(f.ask('Desmos에서 포물선을 그려줘.')));
    assert.equal((await f.chrome.storage.session.get('route-member:1'))['route-member:1'], undefined);
    assert.deepEqual(f.popups, []);
    assert.deepEqual(f.moves, []);
  }
});

test('an unfocused source window gets a recovery instruction without opening a popup or switching tabs', async () => {
  const f = fixture();
  await f.router.enroll(1, f.source.documentId);
  const request = f.ask('Desmos에서 꼭짓점이 (2,3)이고 아래로 열리는 포물선을 그려줘.');
  const first = await f.options(request);
  f.state.focused = 9;
  await assert.rejects(f.options(f.ask(request.question)), /요기를 연 Chrome 창을 앞으로 가져온 뒤 다시 시도해 주세요/);
  await assert.rejects(f.go(request, first.tabs.find(t => t.preferred)), /탭이나 질문이 바뀌었어요/);
  assert.equal(f.state.focused, 9);
  assert.deepEqual(f.popups, []);
  assert.deepEqual(f.moves, []);
  f.state.focused = 1;
  assert.ok((await f.options(f.ask(request.question))).tabs.some(t => t.preferred));
});

test('a replaced document or a switched tab stays stale even when its window is unfocused', async () => {
  for (const change of ['replaced', 'switched', 'changed URL']) {
    const f = fixture();
    await f.router.enroll(1, f.source.documentId);
    f.state.focused = 9;
    if (change === 'replaced') f.tabs.get(1).doc = 'replacement';
    if (change === 'switched') f.tabs.get(1).active = false;
    if (change === 'changed URL') f.tabs.get(1).url += '?new';
    await assert.rejects(f.options(f.ask('Desmos에서 포물선을 그려줘')), /탭이나 질문이 바뀌었어요/);
    assert.deepEqual(f.popups, []);
    assert.deepEqual(f.moves, []);
  }
});
