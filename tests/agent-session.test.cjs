const {test} = require('node:test');
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const {randomUUID} = require('node:crypto');
const vm = require('node:vm');
const adapterSource = readFileSync(join(__dirname,'../extension/page-agent.js'),'utf8');
const keySource = readFileSync(join(__dirname,'../extension/agent-keys.js'),'utf8');

// Run the isolated-world code passed to scripting.executeScript against the
// production navigationFor implementation, including the GET form serializer.
function element(tag, {type, label = '', attrs = {}, ...props} = {}) {
  return {type, name:attrs.name || '', innerText:label, isConnected:true, visible:true,
    matches:selector => selector.split(',').some(s => s === tag || s === tag + '[type=' + type + ']' ||
      (tag === 'a' && s === 'a[href]')),
    getRootNode:() => ({}), closest:() => null, querySelector:() => null,
    getAttribute:k => attrs[k] ?? null, hasAttribute:k => Object.hasOwn(attrs,k), ...props};
}

function setup() {
  const freshURL = () => 'https://' + randomUUID() + '.example/' + randomUUID();
  const sourceURL = freshURL(), destination = freshURL(), startDoc = randomUUID();
  const store = {[startDoc]:1}, grants = new Set([sourceURL]), tabs = new Map(), messages = [], notices = [], badges = [];
  const ctx = {focus:1, next:10, loads:0, revision:0, model:0, nodes:[element('a',{href:destination,label:'More'})]};
  const event = () => ({callbacks:[],addListener(f) {this.callbacks.push(f);}, emit(...args) {this.callbacks.forEach(f=>f(...args));}});
  function tab(id, url, active = false) {
    const item = {id,url,active,status:'complete',windowId:1,doc:randomUUID()};
    tabs.set(id,item); return item;
  }
  tab(1,sourceURL,true).doc=startDoc;
  const chrome = {storage:{onChanged:event(),local:{get:async()=>({approvalRevision:ctx.revision,modelRevision:ctx.model})},session:{
    get:async k => structuredClone(k ? {[k]:store[k]} : store),
    set:async obj => Object.assign(store,structuredClone(obj)),
    remove:async k => { delete store[k]; },
  }},action:{setTitle:async()=>{},setBadgeText:async obj=>{badges.push(obj);}},
  tabs:{
    onUpdated:event(),onActivated:event(),onReplaced:event(),onRemoved:event(),onDetached:event(),
    get:async id=>({...tabs.get(id),...(ctx.hideDestinationURL && id!==1 ? {url:undefined} : {})}),query:async()=>[...tabs.values()].map(t=>({...t})),
    create:async opts=>Object.assign(tab(ctx.next++,opts.url),opts),
    update:async(id, opts)=>{
      const t=tabs.get(id);
      if(opts.active) for(const item of tabs.values()) item.active=item.id===id;
      if(opts.url) { t.status='loading';t.doc=randomUUID(); }
      Object.assign(t,opts);if(opts.url) ctx.afterNavigation?.(t);return {...t};
    },
    remove:async id=>{tabs.delete(id);},
    sendMessage:async(id,msg,scope)=>{
      if(tabs.get(id).doc!==scope.documentId)throw Error('changed');
      if (msg.type==='agentDelivery') {notices.push({id,doc:scope.documentId,msg:structuredClone(msg)});return {ok:true};}
      messages.push({id,msg:structuredClone(msg)});return ctx.resumeReply || {ok:true};
    },
  },windows:{onFocusChanged:event(),get:async id=>({focused:id===ctx.focus})},
  scripting:{executeScript:async ({target, func, args = [], files})=>{
    const t=tabs.get(target.tabId); if(!grants.has(t.url))throw Error('site access');
    if(target.documentIds && !target.documentIds.includes(t.doc))throw Error('navigated');
    if(files){ctx.loads++;await ctx.injecting?.();return [];}
    const page=vm.createContext({URL, URLSearchParams, args, location:new URL(t.url),
      YeopjariElements:{visible:el=>el.visible,label:el=>el.innerText,controls:()=>ctx.nodes},document:{
        visibilityState:t.active ? 'visible' : 'hidden', querySelectorAll:()=>ctx.nodes}});
    vm.runInContext(adapterSource,page);
    vm.runInContext(keySource,page);
    return [{frameId:0,documentId:t.doc,result:vm.runInContext('('+func.toString()+')(...args)',page)}];
  }}};
  function worker() {
    const scope=vm.createContext({chrome,URL,URLSearchParams,files:['companion.js'],YeopjariTabs:{enroll:async()=>{}}});
    for(const name of ['destinations.js','agent-session.js']){
      vm.runInContext(readFileSync(join(__dirname,'../extension',name),'utf8'),scope);
    }
    return scope;
  }
  const scope=worker();
  const msg={type:'agentOpen',runId:randomUUID(),step:4,goal:destination+' 에서 '+randomUUID(),
    expectedURL:destination,history:[{action:'click',target:randomUUID(),result:randomUUID(),key:randomUUID()}]};
  const sender={documentId:startDoc,frameId:0,url:sourceURL,tab:{id:1,windowId:1}};
  return {scope,worker,ctx,chrome,tabs,grants,store,messages,notices,badges,sourceURL,destination,tab,msg,sender};
}

test('one verified active destination receives the original goal, step and checkpoint after worker restart', async()=>{
  const f=setup(), api=f.scope.YogiAgentSession;
  const opened=await api.handle(f.msg,f.sender);
  assert.equal(opened.pending,true); assert.equal(f.messages.length,0);
  const target=f.tabs.get(10);target.status='complete'; f.grants.add(target.url);
  const newWorker=f.worker().YogiAgentSession;
  await Promise.all([newWorker.resume(10),newWorker.resume(10),newWorker.resume(10,true)]);
  assert.equal(f.ctx.loads,1);
  assert.equal(f.messages.length,1);
  const {id,msg}=f.messages[0];assert.equal(id,10);
  assert.equal(msg.goal,f.msg.goal);assert.equal(msg.runId,f.msg.runId);assert.equal(msg.step,f.msg.step);
  assert.equal(msg.expectedModelRevision,f.ctx.model);
  assert.deepEqual(msg.history[0],f.msg.history[0]);assert.match(msg.history[1].result,/확인/);
  assert.equal(msg.expectedURL,f.destination);assert.equal(f.store['agent-navigation:1'],undefined);
});

test('changing the model cancels stale arms, opens, persisted checkpoints and in-flight destination delivery', async () => {
  const f=setup(), api=f.scope.YogiAgentSession;
  f.ctx.model=3;
  for(const type of ['agentArm','agentOpen'])
    await assert.rejects(api.handle({...f.msg,type,expectedModelRevision:2},f.sender));
  assert.equal(f.tabs.size,1);assert.equal(f.store['agent-navigation:1'],undefined);

  for(const duringInjection of [false,true]) {
    const g=setup(), worker=g.scope.YogiAgentSession;
    await worker.handle({...g.msg,type:'agentArm',expectedModelRevision:g.ctx.model},g.sender);
    Object.assign(g.tabs.get(1),{url:g.destination,doc:randomUUID()});g.grants.add(g.destination);
    if(duringInjection) {
      g.ctx.injecting=() => {
        g.ctx.model++;
        g.chrome.storage.onChanged.emit({provider:{newValue:'another'},modelRevision:{newValue:g.ctx.model}},'local');
      };
      await assert.rejects(worker.resume(1));
    } else {
      g.ctx.model++;
      assert.equal(await g.worker().YogiAgentSession.resume(1),false);
    }
    await worker.resume(1);
    assert.equal(g.messages.length,0);
    assert.equal(g.store['agent-navigation:1'],undefined);
  }
});

test('site access waits for the destination toolbar and the address is checked again on grant', async()=>{
  for(const changed of [false,true]){
    const f=setup(), api=f.scope.YogiAgentSession;
    await api.handle(f.msg,f.sender);
    const target=f.tabs.get(10);target.status='complete';
    assert.equal(await api.resume(10),true);assert.equal(f.messages.length,0);
    assert.equal(f.badges.at(-1).text,'▶');
    if(changed)target.url+='/redirected';
    f.grants.add(target.url);
    assert.equal(await api.resume(10,true),!changed);
    assert.equal(f.messages.length,Number(!changed));assert.equal(f.badges.at(-1).text,'');
  }
});

test('only the clicked link or a literal user destination can arm navigation; old document IDs fail', async()=>{
  const f=setup(), api=f.scope.YogiAgentSession;
  await assert.rejects(api.handle({...f.msg,goal:'입력칸에 “'+f.destination+'”를 적어 줘'},f.sender));
  await assert.rejects(api.handle({...f.msg,type:'agentArm',expectedURL:f.sourceURL},f.sender));
  await assert.rejects(api.handle(f.msg,{...f.sender,documentId:randomUUID()}));
  assert.equal(f.tabs.size,1); assert.equal(f.messages.length,0);
  await api.handle({...f.msg,type:'agentArm'},f.sender);
  f.tabs.get(1).doc=randomUUID(); f.tabs.get(1).url=f.destination; f.grants.add(f.destination);
  await api.resume(1);
  assert.equal(f.messages.length,1);
});

test('Esc, close, tab switch, redirect or lost window focus cancels without handing off', async()=>{
  for(const reason of ['esc','close','tab','url','focus']){
    const f=setup(), api=f.scope.YogiAgentSession;
    await api.handle({...f.msg,type:'agentArm'},f.sender);
    if(reason==='esc')await api.handle({type:'agentDisarm',runId:f.msg.runId},f.sender);
    if(reason==='close')await api.closed(f.sender);
    if(reason==='tab'){
      f.tab(9,f.sourceURL+'/manual',true);f.tabs.get(1).active=false;
      f.chrome.tabs.onActivated.emit({tabId:9,windowId:1});
    }
    if(reason==='url'){
      f.tabs.get(1).url=f.destination+'/unexpected';
      await api.resume(1);
    }
    if(reason==='focus'){f.ctx.focus=4;f.chrome.windows.onFocusChanged.emit(4);}
    await api.resume(1);
    f.ctx.focus=1; Object.assign(f.tabs.get(1),{active:true,url:f.destination,doc:randomUUID()});f.grants.add(f.destination);
    await api.resume(1);
    assert.equal(f.messages.length,0,reason);assert.equal(f.store['agent-navigation:1'],undefined,reason);
  }
});

test('new questions replace old history; a late cancellation from that run cannot cancel the new one', async()=>{
  const f=setup(), api=f.scope.YogiAgentSession;
  const first={...f.msg,type:'agentArm'}, second={...first,runId:randomUUID(),goal:randomUUID(),history:[]};
  await api.handle(first,f.sender);await api.handle(second,f.sender);
  await api.handle({type:'agentDisarm',runId:first.runId},f.sender);
  Object.assign(f.tabs.get(1),{url:f.destination,doc:randomUUID()});f.grants.add(f.destination);
  await api.resume(1);assert.equal(f.messages.length,1);
  assert.equal(f.messages[0].msg.goal,second.goal);assert.equal(f.messages[0].msg.history.length,1);
});

test('only an observed safe GET search may resume on its exact submitted path and query', async () => {
  const f=setup(), api=f.scope.YogiAgentSession;
  const value='검색 '+randomUUID().slice(0,8);
  const action=new URL('/'+randomUUID(), f.sourceURL).href;
  const field=element('input',{type:'search',attrs:{name:'q'},value,label:'검색'});
  const button=element('button',{type:'submit',label:'검색'});
  const form={method:'get',action,getAttribute:()=>null,querySelector:()=>null,elements:[field,button]};
  button.form=form;
  f.ctx.nodes=[button,field];
  const url=new URL(action);url.search=new URLSearchParams([[field.name,value]]);
  const request={...f.msg,type:'agentArm',expectedURL:url.href};
  for (const unsafe of ['post','secret','destination']) {
    if(unsafe==='post') form.method='post';
    if(unsafe==='secret') form.elements.push(element('input',{type:'hidden',attrs:{name:'token'}}));
    await assert.rejects(api.handle(unsafe==='destination' ? {...request,expectedURL:f.destination} : request,f.sender));
    form.method='get';form.elements=[field,button];
  }
  assert.equal((await api.handle(request,f.sender)).armed,true);
  Object.assign(f.tabs.get(1),{url:url.href,doc:randomUUID()});f.grants.add(url.href);
  assert.equal(await api.resume(1),true);
  assert.equal(f.messages[0].msg.expectedURL,url.href);
  assert.ok(!JSON.stringify(f.messages[0].msg.history).includes(value));
});

test('an SPA stays with its existing runner and an uncorrelated new tab never receives the task', async () => {
  const spa=setup();await spa.scope.YogiAgentSession.handle({...spa.msg,type:'agentArm'},spa.sender);
  spa.tabs.get(1).url=spa.destination;spa.grants.add(spa.destination);
  assert.equal(await spa.scope.YogiAgentSession.resume(1),false);
  assert.equal(spa.ctx.loads,0);assert.equal(spa.store['agent-navigation:1'],undefined);
  for(const correlated of [false,true]){
    const f=setup(), api=f.scope.YogiAgentSession;
    f.ctx.nodes=[element('a',{href:f.destination,label:'More',attrs:{target:'_blank'}})];
    await api.handle({...f.msg,type:'agentArm',newTab:true},f.sender);
    f.tabs.get(1).active=false;
    const target=f.tab(42,f.destination,true);if(correlated)target.openerTabId=1;
    f.grants.add(f.destination);f.chrome.tabs.onActivated.emit({tabId:42,windowId:1});
    await api.resume(42);
    assert.equal(f.messages.length,Number(correlated));
    assert.equal(f.store['agent-navigation:1'],undefined);
  }
});

test('changed approval revision, Esc and a revoked policy during injection prevent agentResume', async () => {
  for(const reason of ['old policy','changed','esc during injection','changed during injection']){
    const f=setup(), api=f.scope.YogiAgentSession;
    const request={...f.msg,type:'agentArm',approvalRevision:0};
    if(reason==='old policy'){
      f.ctx.revision++;
      await assert.rejects(api.handle(request,f.sender));continue;
    }
    await api.handle(request,f.sender);
    const policy=()=>{
      f.ctx.revision++;
      f.chrome.storage.onChanged.emit({approvalMode:{newValue:'guide'},approvalRevision:{newValue:f.ctx.revision}},'local');
    };
    Object.assign(f.tabs.get(1),{url:f.destination,doc:randomUUID()});f.grants.add(f.destination);
    if(reason==='changed'){
      policy();await api.resume(1);
    } else {
      let notify,release;
      const called=new Promise(resolve=>{notify=resolve;});
      const wait=new Promise(resolve=>{release=resolve;});
      f.ctx.injecting=()=>{notify();return wait;};
      const work=api.resume(1);await called;
      const cancelled=reason.startsWith('esc') ? api.handle({type:'agentDisarm',runId:f.msg.runId},f.sender) : policy();
      release();
      await assert.rejects(work);await cancelled;
      await api.resume(1);
    }
    assert.equal(f.messages.length,0,reason);
    assert.equal(f.store['agent-navigation:1'],undefined,reason);
  }
});

test('following a visible new-tab link carries the goal to exactly one fresh tab without an opener', async () => {
  const f = setup(), api = f.scope.YogiAgentSession;
  const request = {...f.msg, type:'agentFollow', goal:'안내 자료를 열고 제목을 찾아줘', newTab:true};
  const anchor = element('a',{href:f.destination,label:'Read',attrs:{target:'_blank'}});
  f.ctx.nodes = [anchor];
  f.tab(9,f.destination);
  for (const invalid of [{newTab:false},{keyboardKey:'Enter'},{expectedURL:f.sourceURL}])
    await assert.rejects(api.handle({...request,...invalid},f.sender));
  anchor.visible = false;
  await assert.rejects(api.handle(request,f.sender));
  anchor.visible = true;
  assert.equal((await api.handle(request,f.sender)).opened,true);
  assert.equal(f.tabs.get(9).active,false);
  const opened = f.tabs.get(10);
  assert.equal(opened.url, f.destination);
  assert.equal(opened.openerTabId, undefined);
  opened.status = 'complete'; f.grants.add(opened.url);
  await api.resume(10);
  assert.equal(f.messages.length,1);
  assert.equal(f.messages[0].msg.goal,request.goal);
});

test('Enter arms only the exact search recognized on the input in the active document', async () => {
  const f=setup(), api=f.scope.YogiAgentSession;
  const query='interesting places', url=new URL('/find',f.sourceURL);
  const field=element('input',{type:'search',attrs:{name:'q'},value:query,label:'Search'});
  const form={method:'get',action:url.href,getAttribute:()=>null,querySelector:()=>null,elements:[field]};
  field.form=form; f.ctx.nodes=[field];
  url.search=new URLSearchParams([['q',query]]);
  const request={...f.msg,type:'agentArm',expectedURL:url.href,keyboardKey:'Enter'};
  await assert.rejects(api.handle({...request,keyboardKey:'Tab'},f.sender));
  form.method='post';
  await assert.rejects(api.handle(request,f.sender));
  form.method='get';
  assert.equal((await api.handle(request,f.sender)).armed,true);
});

test('new-tab source gets scoped progress, permission and a granted HTTP error without a success receipt',async()=>{
  const f=setup(),api=f.scope.YogiAgentSession;
  const opened=await api.handle(f.msg,f.sender);
  assert.equal(opened.delivery.state,'loading');
  const dest=f.tabs.get(10);dest.status='complete';
  await api.resume(dest.id);
  assert.deepEqual(f.notices.map(n=>n.msg.state),['permission']);
  assert.equal(f.messages.length,0); // No destination code could execute while permission was absent.
  f.grants.add(dest.url);f.ctx.resumeReply={ok:false,pageError:{code:404,source:'response'}};
  assert.equal(await api.resume(dest.id,true),true);
  assert.deepEqual(f.notices.map(n=>n.msg.state),['permission','page-error']);
  for (const n of f.notices) {
    assert.equal(n.id,f.sender.tab.id);assert.equal(n.doc,f.sender.documentId);
    assert.equal(n.msg.runId,f.msg.runId);assert.equal(n.msg.step,f.msg.step);
    assert.equal(n.msg.sourceURL,f.sender.url);assert.ok(!('goal' in n.msg));
  }
  assert.deepEqual(f.notices.at(-1).msg.error,{code:404,source:'response'});
  assert.equal(f.store['agent-navigation:1'],undefined);
});

test('a failed or interrupted destination sends a distinct result only to its original source document',async()=>{
  for (const kind of ['received','failed','redirected','replaced source']) {
    const f=setup(),api=f.scope.YogiAgentSession;
    await api.handle(f.msg,f.sender);
    const target=f.tabs.get(10);target.status='complete';f.grants.add(target.url);
    if (kind==='failed') f.ctx.resumeReply={ok:false};
    if (kind==='redirected') target.url+='/changed';
    if (kind==='replaced source') f.tabs.get(1).doc=randomUUID();
    await api.resume(10);
    assert.deepEqual(f.notices.map(n=>n.msg.state),kind==='replaced source'?[]:[kind]);
  }
});

test('fresh tabs for literal URLs may resume on exactly the observed HTTPS www alias with the same public URL suffix',async()=>{
  for(const hostname of ['pages.example','www.pages.example']) {
    const f=setup(),api=f.scope.YogiAgentSession;
    const address='https://'+hostname+'/help?q=hello#section';
    const expected='https://'+(hostname.startsWith('www.')?'pages.example':'www.pages.example')+'/help?q=hello#section';
    const m={...f.msg,expectedURL:address,goal:address+' 안내를 확인해줘'};
    await api.handle(m,f.sender);
    const target=f.tabs.get(10);target.status='complete';target.url=expected;
    await api.resume(10);assert.equal(f.notices.at(-1).msg.state,'permission');
    f.grants.add(expected);
    assert.equal(await f.worker().YogiAgentSession.resume(10,true),true);
    assert.equal(f.messages.length,1);assert.equal(f.messages[0].msg.expectedURL,expected);
    assert.equal(f.messages[0].msg.goal,m.goal);assert.equal(f.notices.at(-1).msg.state,'received');
  }
});

test('canonical-host handling does not follow a changed path/query, credential, redirect, unrelated host, port, reused tab or link',async()=>{
  const cases=[
    ['https://pages.example/help','https://www.pages.example/other'],
    ['https://pages.example/help?a=b','https://www.pages.example/help?a=c'],
    ['https://pages.example/help#old','https://www.pages.example/help#new'],
    ['https://pages.example/help','https://www.pages.example.evil.example/help'],
    ['https://pages.example/help','https://user@www.pages.example/help'],
    ['https://pages.example/help','https://www.pages.example:444/help'],
    ['https://pages.example/help','http://www.pages.example/help'],
    ['https://pages.example/?token=secret','https://www.pages.example/?token=secret'],
    ['https://pages.example/?next=%2Faccount','https://www.pages.example/?next=%2Faccount'],
    ['https://pages.example/help','https://www.pages.example/help','old tab'],
    ['https://pages.example/help','https://www.pages.example/help','link'],
  ];
  for(const [initial,final,kind] of cases) {
    const f=setup(),api=f.scope.YogiAgentSession;
    const req={...f.msg,expectedURL:initial,goal:initial+' 안내를 확인해줘'};
    if(kind==='old tab'){f.tab(9,initial);f.ctx.injecting=()=>{f.tabs.get(9).url=final;};f.grants.add(initial);}
    if(kind==='link'){
      req.type='agentFollow';req.newTab=true;
      f.ctx.nodes=[element('a',{href:initial,label:'Guide',attrs:{target:'_blank'}})];
    }
    await api.handle(req,f.sender);
    const target=f.tabs.get(kind==='old tab'?9:10);
    target.status='complete';target.url=final;f.grants.add(final);
    assert.equal(await api.resume(target.id,true),false);
    assert.equal(f.messages.length,0,initial+' '+kind);
    assert.equal(f.store['agent-navigation:1'],undefined);
  }
});

test('a fresh goal after pushState binds the checkpoint to the live path of the same active document',async()=>{
  const f=setup(),api=f.scope.YogiAgentSession;
  const live=new URL('/browse/',f.sourceURL).href;
  f.tabs.get(1).url=live;f.grants.add(live);
  // The same document may retain its original sender URL after changing its current path.
  for(const bad of [f.sourceURL,'https://different.example/browse/'])
    await assert.rejects(async()=>api.handle({...f.msg,sourceURL:bad},f.sender));
  f.tabs.get(1).active=false;
  await assert.rejects(api.handle({...f.msg,sourceURL:live},f.sender));
  f.tabs.get(1).active=true;
  const result=await api.handle({...f.msg,sourceURL:live},f.sender);
  assert.equal(result.opened,true);assert.equal(f.store['agent-navigation:1'].sourceURL,live);
  assert.equal(f.store['agent-navigation:1'].sourceDocument,f.sender.documentId);
});

test('a settled redirect during initial tab activation reports to the source immediately, without sending the goal or destination URL',async()=>{
  for(const hideURL of [false,true]) {
    const f=setup(),api=f.scope.YogiAgentSession;
    const final='https://unrelated.example/faq?private=private-destination-marker';
    f.ctx.hideDestinationURL=hideURL;
    f.ctx.afterNavigation=tab=>{tab.url=final;tab.status='complete';};
    f.grants.add(final); // The frame URL is observable when tabs.get omits it.
    const result=await api.handle(f.msg,f.sender);
    assert.equal(result.opened,true);assert.equal(result.pending,false);
    assert.equal(result.delivery.state,'redirected');
    assert.equal(f.notices.length,1);assert.equal(f.notices[0].id,f.sender.tab.id);
    assert.equal(f.notices[0].doc,f.sender.documentId);
    assert.deepEqual(Object.keys(f.notices[0].msg).sort(),['runId','sourceURL','state','step','type'].sort());
    assert.ok(!JSON.stringify([result,f.notices]).includes('private-destination-marker'));
    assert.ok(!JSON.stringify([result,f.notices]).includes(f.msg.goal));
    assert.equal(f.ctx.loads,0);assert.equal(f.messages.length,0);
    assert.equal(f.store['agent-navigation:1'],undefined);
  }
});

test('inaccessible URLs and provisional locations never produce a confirmed redirect',async()=>{
  const f=setup(),api=f.scope.YogiAgentSession;
  const final='https://unrelated.example/private';
  f.ctx.hideDestinationURL=true;
  f.ctx.afterNavigation=t=>{t.url=final;t.status='complete';};
  const opened=await api.handle(f.msg,f.sender);
  assert.equal(opened.delivery.state,'permission');assert.equal(opened.awaitingAccess,true);
  assert.equal(f.messages.length,0);
  f.ctx.hideDestinationURL=false;
  const tab=f.tabs.get(10);tab.pendingUrl=final;tab.status='loading';
  await api.resume(tab.id);
  assert.deepEqual(f.notices.map(n=>n.msg.state),['permission']);
  delete tab.pendingUrl;tab.status='complete';
  await api.resume(tab.id);
  assert.deepEqual(f.notices.map(n=>n.msg.state),['permission','redirected']);
  assert.equal(f.ctx.loads,0);assert.equal(f.messages.length,0);
});
