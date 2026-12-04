const {test} = require('node:test');
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const {randomUUID} = require('node:crypto');
const vm = require('node:vm');
const adapterSource = readFileSync(join(__dirname,'../extension/page-agent.js'),'utf8');
const destinationSource = readFileSync(join(__dirname,'../extension/destinations.js'),'utf8');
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
  const store = {[startDoc]:1}, grants = new Set([sourceURL]), tabs = new Map(), messages = [], notices = [], badges = [], stops = [], settled = [];
  const ctx = {focus:1, next:10, loads:0, revision:0, model:0, hostGrants:new Set(),timers:new Map(),alarms:new Map(),
    nodes:[element('a',{href:destination,label:'More'})]};
  const runGrants = new Map(), navigationLeases=new Map();
  const event = () => ({callbacks:[],addListener(f) {this.callbacks.push(f);}, emit(...args) {this.callbacks.forEach(f=>f(...args));}});
  function tab(id, url, active = false) {
    const item = {id,url,active,status:'complete',windowId:1,doc:randomUUID()};
    tabs.set(id,item); return item;
  }
  tab(1,sourceURL,true).doc=startDoc;
  const chrome = {storage:{onChanged:event(),local:{get:async()=>({approvalRevision:ctx.revision,modelRevision:ctx.model,searchHome:ctx.searchHome,
    ...(ctx.owner ? {accountBinding:{owner:ctx.owner,state:ctx.plan,proEndsAt:ctx.endDate}} : {})})},session:{
    get:async k => structuredClone(Array.isArray(k) ? Object.fromEntries(k.filter(key=>key in store).map(key=>[key,store[key]])) : k ? {[k]:store[k]} : store),
    set:async obj => Object.assign(store,structuredClone(obj)),
    remove:async k => { delete store[k]; },
  }},runtime:{
    getURL:file=>'chrome-extension://yogi/'+file,
    getContexts:async({contextTypes,tabIds,windowIds,documentUrls,frameIds})=>[...tabs.values()]
      .filter(t=>contextTypes.includes('TAB') && frameIds.includes(0) && tabIds.includes(t.id) &&
        windowIds.includes(t.windowId) && documentUrls.includes(t.url) && t.status==='complete')
      .map(t=>({tabId:t.id,documentId:t.doc})),
  },permissions:{onAdded:event(),contains:async({origins})=>origins.every(origin=>ctx.hostGrants.has(origin))},
  alarms:{onAlarm:event(),create:async(name,details)=>{ctx.alarms.set(name,details.when);},clear:async name=>ctx.alarms.delete(name)},
  action:{setTitle:async()=>{},setBadgeText:async obj=>{badges.push(obj);}},
  tabs:{
    onCreated:event(),onUpdated:event(),onActivated:event(),onReplaced:event(),onRemoved:event(),onDetached:event(),
    get:async id=>({...tabs.get(id),...(ctx.hideDestinationURL && id!==1 ? {url:undefined,pendingUrl:undefined} : {})}),
    query:async ({windowId,active})=>[...tabs.values()].filter(t=>t.windowId===windowId && (active===undefined || t.active===active)).map(t=>({...t})),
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
      // A liveness probe and the fixed stop notice carry no task. Only agentResume delivers one.
      if (msg.type==='routeProbe') return {url:tabs.get(id).url};
      if (msg.type==='agentStopped') {stops.push({id,doc:scope.documentId,msg:structuredClone(msg)});return {ok:true};}
      messages.push({id,msg:structuredClone(msg)});return ctx.resumeReply || {ok:true};
    },
  },windows:{onFocusChanged:event(),get:async id=>({focused:id===ctx.focus})},
  scripting:{executeScript:async ({target, func, args = [], files})=>{
    const t=tabs.get(target.tabId);
    if (func && target.frameIds && ctx.probeFailure) throw Error(ctx.probeFailure);
    if (!grants.has(t.url)) throw Error('Cannot access contents of url "'+t.url+'". Extension manifest must request permission to access this host.');
    if(target.documentIds && !target.documentIds.includes(t.doc))throw Error('navigated');
    if(files){ctx.loads++;await ctx.injecting?.();return [];}
    const page=vm.createContext({URL, URLSearchParams, args, location:new URL(t.url),
      performance:{getEntriesByType:kind=>kind==='navigation' && ctx.navigationEntry ? [ctx.navigationEntry(t.url)] : []},
      YogiElements:{visible:el=>el.visible,label:el=>el.innerText,controls:()=>ctx.nodes},document:{
        visibilityState:t.active ? 'visible' : 'hidden', querySelectorAll:()=>ctx.nodes}});
    vm.runInContext(destinationSource,page);
    vm.runInContext(adapterSource,page);
    // Candidate IDs are issued by the live runner's observation, not by this worker mock.
    if (ctx.clickTargetId) page.YogiPageAgent={...page.YogiPageAgent,canArmClick:id=>id===ctx.clickTargetId};
    vm.runInContext(keySource,page);
    return [{frameId:0,documentId:t.doc,result:vm.runInContext('('+func.toString()+')(...args)',page)}];
  }}};
  function worker() {
    const scope=vm.createContext({chrome,URL,URLSearchParams,files:['companion.js'],YogiTabs:{verifyPanel:async(...args)=>ctx.verifyPanel?.(...args)},
      setTimeout:fn=>{ctx.timers.set(fn,fn);return fn;},clearTimeout:id=>ctx.timers.delete(id),
      YogiRunGrants:{
        forSource:async(sender,id,goal)=>{
          const r=runGrants.get(id);
          return r?.tabId===sender.tab.id && r.documentId===sender.documentId && r.windowId===sender.tab.windowId && r.goal===goal ? r : null;
        },
        transfer:async(source,target)=>{
          const r=runGrants.get(source.runId);
          if (!r || r.tabId!==source.tabId || r.documentId!==source.documentId) return false;
          runGrants.set(r.runId,{...r,...target}); return true;
        },
        consumeNavigationRecovery:async(grant,url,step)=>{
          const r=runGrants.get(grant.runId), recovery=r?.navigationRecovery;
          if (!r || r.tabId!==grant.tabId || r.documentId!==grant.documentId || !recovery || step<=recovery.step ||
              ![recovery.expectedURL,recovery.searchHome].includes(url)) return null;
          const next={...r,navigationRecovery:null,recoveryTried:[...(r.recoveryTried || []),url]};
          runGrants.set(r.runId,next);return next;
        },
        end:async(sender,id)=>{
          const r=runGrants.get(id);
          if (r?.tabId===sender.tab.id && r.documentId===sender.documentId) runGrants.delete(id);
        },
      }});
    scope.YogiNavigation={
      begin:async record=>navigationLeases.set(record.runId,structuredClone(record)),
      finish:async record=>{if (navigationLeases.get(record.runId)?.step===record.step) navigationLeases.delete(record.runId);},
      child:async(record,id)=>{
        const t=tabs.get(id);
        if (ctx.navigationChild) return ctx.navigationChild(record,t);
        const lease=navigationLeases.get(record.runId);
        if (lease?.child!==undefined) return lease.child===id;
        const match=!!record.beforeClick && !record.beforeClick.includes(id) && t?.openerTabId===record.sourceTab &&
          ((t.pendingUrl || t.url)===record.expectedURL || t.url==='about:blank');
        if (match && lease) lease.child=id;
        return match;
      },
      arrival:async(record,id)=>{
        if (ctx.navigationArrival) return ctx.navigationArrival(record,tabs.get(id));
        const lease=navigationLeases.get(record.runId), t=tabs.get(id);
        if (!lease || lease.step!==record.step) return {state:'interrupted'};
        if (record.clickStartUntil<Date.now() && !lease.started) return {state:'interrupted'};
        if (t.doc===record.sourceDocument) return {state:'pending',started:lease.started===true};
        if (lease.receipt && lease.receipt.documentId!==t.doc) return {state:'interrupted'};
        lease.receipt={state:'committed',documentId:t.doc,url:t.url};
        return lease.receipt;
      },
      onReady:()=>{},
    };
    scope.YogiAccount={accountKey:async()=>ctx.fileSession || ''};
    scope.YogiHistory={settle:async(owner,runId,outcome)=>{settled.push({owner,runId,outcome});return true;}};
    for(const name of ['task-limits.js','agent-model.js','destinations.js','agent-session.js']){
      vm.runInContext(readFileSync(join(__dirname,'../extension',name),'utf8'),scope);
    }
    return scope;
  }
  chrome.tabs.onUpdated.addListener((id,change)=>{
    if (change.status!=='loading') return;
    for (const lease of navigationLeases.values()) if (lease.targetTab===id && Date.now()<=lease.clickStartUntil) lease.started=true;
  });
  const scope=worker();
  const msg={type:'agentOpen',runId:randomUUID(),step:4,goal:destination+' 에서 '+randomUUID(),
    expectedURL:destination,history:[{action:'click',target:randomUUID(),result:randomUUID(),key:randomUUID()}]};
  const sender={documentId:startDoc,frameId:0,url:sourceURL,tab:{id:1,windowId:1}};
  function authorize(request=msg,source=sender) {
    runGrants.set(request.runId,{tabId:source.tab.id,documentId:source.documentId,windowId:source.tab.windowId,
      runId:request.runId,goal:request.goal,owner:ctx.owner});
  }
  return {scope,worker,ctx,chrome,tabs,grants,store,messages,notices,badges,stops,settled,sourceURL,destination,tab,msg,sender,authorize,runGrants};
}

test('a restarted worker only identifies the existing destination to the same source and step', async()=>{
  const f=setup(), api=f.scope.YogiAgentSession;
  f.authorize();
  await api.handle({...f.msg,requiresRunGrant:true},f.sender);
  const query={...f.msg,type:'agentHandoffStatus',sourceURL:f.sourceURL};
  assert.equal((await api.handle(query,f.sender)).opened,true);
  for (const change of [{step:99},{runId:'other'},{sourceURL:f.destination},{goal:'another goal'},{expectedURL:f.sourceURL}])
    assert.equal((await api.handle({...query,...change},f.sender)).opened,false);
  assert.equal((await api.handle(query,{...f.sender,documentId:'different-document'})).opened,false);
  await api.handle({type:'agentDisarm',runId:f.msg.runId},f.sender);
  assert.equal((await api.handle(query,f.sender)).opened,false);
  assert.equal(f.tabs.size,2);
});

test('attachment references survive a task handoff, and a replacement login gets no files', async()=>{
  for (const switched of [false,true]) {
    const f=setup(), api=f.scope.YogiAgentSession;
    const attachments=[{kind:'text',name:'note.md',text:'# 금요일'}];
    f.ctx.fileSession='first-login';
    f.authorize();
    await api.handle({...f.msg,attachments,requiresRunGrant:true},f.sender);
    const dest=f.tabs.get(10);
    f.grants.add(f.destination);
    dest.status='complete';
    if (switched) f.ctx.fileSession='other-login';
    await api.resume(dest.id).catch(error=>{if (!switched) throw error;});
    const received=f.messages.filter(({msg})=>msg.attachments);
    assert.equal(received.length,switched ? 0 : 1);
    if (!switched) assert.deepEqual(received[0].msg.attachments,attachments);
    assert.equal(f.notices.some(({msg})=>msg.attachments),false);
  }
});

test('the destination offers site access once and carries on in its own tab after approval', async()=>{
  const f=setup(), api=f.scope.YogiAgentSession, added=[], removed=[];
  f.chrome.permissions.addHostAccessRequest=async request=>added.push(structuredClone(request));
  f.chrome.permissions.removeHostAccessRequest=async request=>removed.push(structuredClone(request));
  f.authorize();
  await api.handle({...f.msg,requiresRunGrant:true},f.sender);
  const dest=f.tabs.get(10);
  dest.status='complete';
  await api.resume(dest.id);
  await api.resume(dest.id);
  const pattern=new URL(f.destination).origin+'/*';
  assert.deepEqual(added,[{tabId:dest.id,pattern}]);
  assert.equal(f.messages.length,0);
  const other=f.tab(29,'https://unrelated.example/');
  await f.chrome.tabs.update(other.id,{active:true});
  f.grants.add(f.destination); f.ctx.hostGrants.add(pattern);
  await api.retryAccess({origins:[pattern]});
  assert.deepEqual(removed,added);
  assert.deepEqual(f.messages.map(({id,msg})=>[id,msg.runId]),[[dest.id,f.msg.runId]]);
  assert.equal(other.active,true);
});

test('native site access failure leaves the toolbar fallback available and cancellation clears its request', async()=>{
  const f=setup(), api=f.scope.YogiAgentSession, removed=[];
  f.chrome.permissions.addHostAccessRequest=async ()=>{ throw Error('unavailable'); };
  f.chrome.permissions.removeHostAccessRequest=async request=>removed.push(structuredClone(request));
  f.authorize();
  await api.handle({...f.msg,requiresRunGrant:true},f.sender);
  const dest=f.tabs.get(10);
  dest.status='complete';
  assert.equal(await api.resume(dest.id),true);
  assert.equal(f.badges.at(-1).text,'▶');
  await api.handle({type:'agentDisarm',runId:f.msg.runId,closeRun:true},f.sender);
  assert.deepEqual(removed,[{tabId:dest.id,pattern:new URL(f.destination).origin+'/*'}]);
  assert.equal(f.badges.at(-1).text,'');
  assert.equal(f.messages.length,0);
});

test('one verified active destination receives the original goal, step and checkpoint after worker restart', async()=>{
  const f=setup(), api=f.scope.YogiAgentSession;
  const userAnswers=[{question:'Which edition?',answer:'Evening'}];
  const opened=await api.handle({...f.msg,userAnswers},f.sender);
  assert.equal(opened.pending,true); assert.equal(f.messages.length,0);
  const target=f.tabs.get(10);target.status='complete'; f.grants.add(target.url);
  const newWorker=f.worker().YogiAgentSession;
  await Promise.all([newWorker.resume(10),newWorker.resume(10),newWorker.resume(10,true)]);
  assert.equal(f.ctx.loads,1);
  assert.equal(f.messages.length,1);
  const {id,msg}=f.messages[0];assert.equal(id,10);
  assert.equal(msg.goal,f.msg.goal);assert.equal(msg.runId,f.msg.runId);assert.equal(msg.step,f.msg.step);
  assert.equal(msg.expectedModelRevision,f.ctx.model);
  assert.deepEqual(msg.userAnswers,userAnswers);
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
    if(changed) { target.url+='/redirected'; target.doc=randomUUID(); }
    f.grants.add(target.url);
    assert.equal(await api.resume(10,true),!changed);
    assert.equal(f.messages.length,Number(!changed));assert.equal(f.badges.at(-1).text,'');
  }
});

test('transient injection failure on a completed destination retries without another Chrome tab event',async()=>{
  for(const fail of ['Frame was removed.', 'No top frame yet.', 'Cannot access contents of the page.']) {
    const f=setup(), api=f.scope.YogiAgentSession;
    f.authorize();
    await api.handle(f.msg,f.sender);
    const target=f.tabs.get(10);target.status='complete';f.grants.add(target.url);
    f.ctx.hostGrants.add(new URL(target.url).origin+'/*');
    f.ctx.probeFailure=fail;
    await api.resume(target.id);
    await api.resume(target.id);
    assert.equal(f.ctx.timers.size,1);assert.equal(f.badges.length,0);
    delete f.ctx.probeFailure;
    for (const cb of [...f.ctx.timers.keys()]) { f.ctx.timers.delete(cb);cb(); }
    await new Promise(resolve=>setImmediate(resolve));
    assert.equal(f.messages.length,1);assert.equal(f.messages[0].msg.runId,f.msg.runId);
    assert.deepEqual(f.notices.map(n=>n.msg.state),['received']);
  }
});

test('a lost panel probe cannot deliver to an unrelated replacement document after a worker restart',async()=>{
  for (const redirected of [false,true]) {
    const f=setup(), api=f.scope.YogiAgentSession;
    f.authorize();
    await api.handle({...f.msg,requiresRunGrant:true},f.sender);
    const target=f.tabs.get(10);
    target.status='complete';
    f.grants.add(target.url);
    f.ctx.verifyPanel=async(tabId,documentId)=>{
      assert.equal(tabId,target.id);
      assert.equal(documentId,target.doc);
      delete f.ctx.verifyPanel;
      target.doc=randomUUID();
      throw Error('Could not establish connection. Receiving end does not exist.');
    };
    assert.equal(await api.resume(target.id),false);
    assert.equal(f.ctx.timers.size,0);
    assert.equal(f.messages.length,0);
    f.ctx.timers.clear(); // Worker suspension discards the scheduled retry.
    if (redirected) target.url=new URL('/unrequested',target.url).href;
    const restarted=f.worker().YogiAgentSession;
    await restarted.resume(target.id);
    await new Promise(setImmediate);
    assert.equal(f.messages.length,0);
    assert.equal(f.notices.at(-1).msg.state,'interrupted');
  }
});

test('a destination that starts loading again during the handshake is checked after commit',async()=>{
  for (const redirected of [false,true]) {
    const f=setup(), api=f.scope.YogiAgentSession;
    f.authorize();
    await api.handle({...f.msg,requiresRunGrant:true},f.sender);
    const target=f.tabs.get(10);
    target.status='complete';
    f.grants.add(target.url);
    f.ctx.verifyPanel=()=>{
      delete f.ctx.verifyPanel;
      target.status='loading';
      target.pendingUrl=redirected ? new URL('/unrequested',target.url).href : target.url;
    };
    assert.equal(await api.resume(target.id),true);
    assert.equal(f.messages.length,0);
    const priorDoc=target.doc;
    target.url=target.pendingUrl;
    delete target.pendingUrl;
    target.doc=randomUUID();
    target.status='complete';
    f.ctx.navigationArrival=()=>redirected ? {state:'interrupted'} :
      {state:'committed',documentId:target.doc,url:target.url,redirectedFrom:priorDoc};
    assert.equal(await api.resume(target.id),!redirected);
    assert.equal(f.messages.length,redirected ? 0 : 1);
    assert.equal(f.notices.at(-1).msg.state,redirected ? 'interrupted' : 'received');
  }
});

test('repeated injection failures without a host denial stop after bounded retries and show no permission badge',async()=>{
  const f=setup(), api=f.scope.YogiAgentSession;
  await api.handle(f.msg,f.sender);
  const target=f.tabs.get(10);target.status='complete';
  f.ctx.probeFailure='No such document';
  await api.resume(target.id);
  let attempts=0;
  while(f.ctx.timers.size && attempts<10) {
    const cb=f.ctx.timers.keys().next().value;
    f.ctx.timers.delete(cb);cb();await new Promise(resolve=>setImmediate(resolve));attempts++;
  }
  assert.equal(attempts,3);assert.equal(f.messages.length,0);assert.equal(f.badges.length,0);
  assert.deepEqual(f.notices.map(n=>n.msg.state),['failed']);
});

test('only the waiting automatic source can request its exact site; a matching later grant resumes once',async()=>{
  const f=setup(),api=f.scope.YogiAgentSession;
  f.authorize();await api.handle(f.msg,f.sender);
  const target=f.tabs.get(10);target.status='complete';
  await api.resume(10);
  const permission={origins:[new URL(target.url).origin+'/*']};
  assert.equal(f.notices.at(-1).msg.site,new URL(target.url).hostname);
  assert.deepEqual(structuredClone(await api.pendingAccess(f.sender,f.msg.runId,f.msg.step)),{permission,targetTab:target.id});
  for (const args of [[{...f.sender,documentId:randomUUID()},f.msg.runId,f.msg.step],[f.sender,randomUUID(),f.msg.step],
      [f.sender,f.msg.runId,f.msg.step+1],[{...f.sender,frameId:3},f.msg.runId,f.msg.step]]) {
    await assert.rejects(api.pendingAccess(...args));
  }
  target.url+='/different';
  await assert.rejects(api.pendingAccess(f.sender,f.msg.runId,f.msg.step));
  target.url=f.destination;
  await api.retryAccess({origins:['https://unrelated.example/*']});assert.equal(f.messages.length,0);
  f.ctx.hostGrants.add(permission.origins[0]);f.grants.add(target.url);
  f.chrome.permissions.onAdded.emit(permission);
  await api.retryAccess(permission);
  assert.equal(f.messages.length,1);assert.equal(f.messages[0].msg.runId,f.msg.runId);
  assert.deepEqual(f.notices.map(n=>n.msg.state),['permission','received']);
  await assert.rejects(api.pendingAccess(f.sender,f.msg.runId,f.msg.step));
});

test('stopping a permission wait removes only the pinned step; a later independent grant cannot deliver it',async()=>{
  const f=setup(),api=f.scope.YogiAgentSession;
  f.authorize();await api.handle(f.msg,f.sender);
  const target=f.tabs.get(10);target.status='complete';await api.resume(target.id);
  const pending=await api.pendingAccess(f.sender,f.msg.runId,f.msg.step);
  const ticket={...pending,source:f.sender,runId:f.msg.runId,step:f.msg.step};
  for (const patch of [{step:ticket.step+1},{targetTab:target.id+1},{runId:randomUUID()},
      {source:{...f.sender,documentId:randomUUID()}},{permission:{origins:['https://unrelated.example/*']}}]) {
    assert.equal(await api.cancelAccess({...ticket,...patch}),false);
  }
  assert.equal(f.runGrants.has(f.msg.runId),true);
  assert.equal(await api.cancelAccess(ticket),true);
  assert.equal(f.runGrants.has(f.msg.runId),false);
  assert.equal(f.badges.at(-1).text,'');
  f.ctx.hostGrants.add(pending.permission.origins[0]);f.grants.add(target.url);
  f.chrome.permissions.onAdded.emit(pending.permission);
  await api.retryAccess(pending.permission);
  assert.deepEqual(f.notices.map(n=>n.msg.state),['permission','stopped']);
  assert.equal(f.messages.length,0);
  assert.equal(await api.cancelAccess(ticket),false);
});

test('Escape while a granted destination is still injecting prevents its first action',async()=>{
  const f=setup(),api=f.scope.YogiAgentSession;
  f.authorize();await api.handle(f.msg,f.sender);
  const target=f.tabs.get(10);target.status='complete';await api.resume(target.id);
  const ticket={...await api.pendingAccess(f.sender,f.msg.runId,f.msg.step),source:f.sender,runId:f.msg.runId,step:f.msg.step};
  f.ctx.hostGrants.add(ticket.permission.origins[0]);f.grants.add(target.url);
  let cancellation;
  f.ctx.injecting=()=>{cancellation=api.cancelAccess(ticket);};
  await api.retryAccess(ticket.permission);
  assert.equal(await cancellation,true);
  assert.deepEqual(f.notices.map(n=>n.msg.state),['permission','stopped']);
  assert.equal(f.runGrants.has(ticket.runId),false);
  assert.equal(f.messages.length,0);
});

test('activeTab can deliver a task without persistent host permission; protected error pages never ask for a grant',async()=>{
  const f=setup(),api=f.scope.YogiAgentSession;
  await api.handle(f.msg,f.sender);
  const target=f.tabs.get(10);target.status='complete';f.grants.add(target.url);
  assert.equal(await api.resume(10,true),true);
  assert.equal(f.messages.length,1);assert.equal(f.badges.length,0);
  const g=setup(),worker=g.scope.YogiAgentSession;
  await worker.handle(g.msg,g.sender);g.tabs.get(10).status='complete';
  g.ctx.probeFailure='Cannot access a chrome-error:// page';
  assert.equal(await worker.resume(10),false);assert.equal(g.ctx.timers.size,0);assert.equal(g.badges.length,0);
  assert.deepEqual(g.notices.map(n=>n.msg.state),['failed']);
});

test('when Chrome has granted the site, a still-mounting frame returns to loading and recovers after restart',async()=>{
  const f=setup(),api=f.scope.YogiAgentSession;
  f.authorize();await api.handle(f.msg,f.sender);
  const target=f.tabs.get(10);target.status='complete';
  await api.resume(target.id);
  const origins=[new URL(target.url).origin+'/*'];
  f.ctx.hostGrants.add(origins[0]);f.grants.add(target.url);f.ctx.probeFailure='Frame removed';
  await api.retryAccess({origins});
  assert.equal(f.badges.at(-1).text,'');
  assert.deepEqual(f.notices.map(n=>n.msg.state),['permission','retrying']);
  f.ctx.timers.clear();delete f.ctx.probeFailure;
  f.worker();await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(f.notices.map(n=>n.msg.state),['permission','retrying','received']);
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
      Object.assign(f.tabs.get(1),{url:f.destination+'/unexpected',doc:randomUUID()});
      f.ctx.navigationArrival=()=>({state:'interrupted'});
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

test('a script-driven click survives a full same-tab navigation, worker restart and duplicate completion events',async()=>{
  const f=setup(),api=f.scope.YogiAgentSession, tab=f.tabs.get(1);
  f.ctx.clickTargetId='batch_7';
  const action={...f.msg,type:'agentArm',expectedURL:f.sourceURL,newTab:false,allowPageTab:false,
    sameOriginClick:true,clickTargetId:f.ctx.clickTargetId};
  for (const invalid of [{clickTargetId:'not-issued'}, {newTab:true}, {type:'agentOpen'}, {allowPageTab:true},
    {expectedURL:f.destination}, {keyboardKey:'Enter'}])
    await assert.rejects(api.handle({...action,...invalid},f.sender));
  assert.equal((await api.handle(action,f.sender)).armed,true);
  assert.equal(await api.resume(tab.id),false); // A late completion belongs to the source document.
  assert.ok(f.store['agent-navigation:1']);
  const finalURL=new URL('/articles/dynamic',f.sourceURL).href;
  tab.status='loading'; f.chrome.tabs.onUpdated.emit(tab.id,{status:'loading'});
  await api.resume(tab.id);
  assert.equal((await api.handle({type:'agentNavigationPending',runId:f.msg.runId},f.sender)).pending,true);
  f.store['agent-navigation:1'].clickStartUntil=Date.now()-1; // Slow destination.
  Object.assign(tab,{url:finalURL,doc:randomUUID(),status:'complete'}); f.grants.add(finalURL);
  const newWorker=f.worker().YogiAgentSession;
  await Promise.all([newWorker.resume(tab.id),newWorker.resume(tab.id)]);
  assert.equal(f.messages.length,1);
  assert.equal(f.messages[0].msg.expectedURL,finalURL);assert.equal(f.messages[0].msg.runId,f.msg.runId);
  assert.equal(f.messages[0].msg.step,f.msg.step);assert.deepEqual(f.messages[0].msg.history[0],f.msg.history[0]);
});

test('same-tab fallbacks never deliver to a later navigation or a private landing',async()=>{
  for (const final of ['expired','/checkout','/guide?access_token=secret','/login#access_token=secret']) {
    const f=setup(),api=f.scope.YogiAgentSession,tab=f.tabs.get(1);
    f.ctx.clickTargetId='batch_1';
    await api.handle({...f.msg,type:'agentArm',expectedURL:f.sourceURL,newTab:false,allowPageTab:false,
      sameOriginClick:true,clickTargetId:f.ctx.clickTargetId},f.sender);
    const finalURL=final==='another-origin' ? f.destination : new URL(final,f.sourceURL).href;
    if (final==='expired') f.store['agent-navigation:1'].clickStartUntil=Date.now()-1;
    Object.assign(tab,{doc:randomUUID(),url:finalURL});f.grants.add(finalURL);
    assert.equal(await api.resume(tab.id),false,final);
    assert.equal(f.messages.length,0,final);
    assert.equal(f.store['agent-navigation:1'],undefined,final);
  }
});

test('a same-site link that commits a public canonical URL resumes once at its real location',async()=>{
  const f=setup(),api=f.scope.YogiAgentSession,tab=f.tabs.get(1);
  const href=new URL('/books',f.sourceURL).href, finalURL=href+'/';
  f.ctx.nodes=[element('a',{href,label:'Books'})];
  await api.handle({...f.msg,type:'agentArm',expectedURL:href},f.sender);
  Object.assign(tab,{url:finalURL,doc:randomUUID()}); f.grants.add(finalURL);
  assert.equal(await api.resume(tab.id),true);
  assert.equal(f.messages[0].msg.expectedURL,finalURL);assert.equal(f.messages[0].msg.goal,f.msg.goal);
});

test('an external article can continue on a different public language or section but not an account route',async()=>{
  for (const [suffix,expected] of [['/guide/?lang=ko#intro',true],['/guide/?lang=fr#intro',true],['/guide/?lang=ko#other',true],['/account/',false]]) {
    const f=setup(),api=f.scope.YogiAgentSession,tab=f.tabs.get(1);
    const href=new URL('/guide?lang=ko#intro',f.destination).href;
    const finalURL=new URL(suffix,f.destination).href;
    f.ctx.nodes=[element('a',{href,label:'Guide'})];
    await api.handle({...f.msg,type:'agentArm',expectedURL:href},f.sender);
    Object.assign(tab,{url:finalURL,doc:randomUUID()});f.grants.add(finalURL);
    assert.equal(await api.resume(tab.id),expected,suffix);
    assert.equal(f.messages.length,expected ? 1 : 0);
    if (expected) assert.equal(f.messages[0].msg.expectedURL,finalURL);
  }
});

test('waiting for a slow link requires Chrome loading evidence for this tab, document and run',async()=>{
  const f=setup(),api=f.scope.YogiAgentSession,tab=f.tabs.get(1);
  const query={type:'agentNavigationPending',runId:f.msg.runId};
  await api.handle({...f.msg,type:'agentArm'},f.sender);
  assert.equal((await api.handle(query,f.sender)).pending,false);
  tab.status='loading';
  assert.equal((await api.handle(query,f.sender)).pending,false); // An uncorrelated loading tab.
  f.chrome.tabs.onUpdated.emit(1,{status:'loading'});
  assert.equal((await api.handle(query,f.sender)).pending,true);
  assert.equal((await api.handle({...query,runId:'other'},f.sender)).pending,false);
  assert.equal((await api.handle(query,{...f.sender,documentId:randomUUID()})).pending,false);
  assert.equal((await api.handle(query,{...f.sender,frameId:2})).pending,false);
  tab.pendingUrl=f.sourceURL+'/wrong';assert.equal((await api.handle(query,f.sender)).pending,true);
  tab.pendingUrl=f.destination; assert.equal((await api.handle(query,f.sender)).pending,true);
  await api.handle({type:'agentDisarm',runId:f.msg.runId},f.sender);
  assert.equal((await api.handle(query,f.sender)).pending,false);
  assert.equal(f.messages.length,0);
});

test('a top frame replaced while injecting is checked again before a single delivery',async()=>{
  const f=setup(),api=f.scope.YogiAgentSession,tab=f.tabs.get(1);
  const href=new URL('/item',f.sourceURL).href,finalURL=href+'/';
  f.ctx.nodes=[element('a',{href,label:'Item'})];
  await api.handle({...f.msg,type:'agentArm',expectedURL:href},f.sender);
  Object.assign(tab,{url:href,doc:randomUUID()});f.grants.add(href);f.grants.add(finalURL);
  f.ctx.injecting=()=>{
    const priorDoc=tab.doc;
    f.ctx.injecting=null;Object.assign(tab,{url:finalURL,doc:randomUUID()});
    f.ctx.navigationArrival=()=>({state:'committed',documentId:tab.doc,url:tab.url,redirectedFrom:priorDoc});
    throw Error('The document was replaced.');
  };
  assert.equal(await api.resume(tab.id),true);
  assert.equal(f.messages.length,1);assert.equal(f.messages[0].msg.expectedURL,finalURL);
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

test('the model may open a verified ordinary anchor in its own tab without clicking its source', async () => {
  const f=setup(), api=f.scope.YogiAgentSession;
  const request={...f.msg,type:'agentFollow',goal:'원래 페이지를 두고 자료를 대조해 줘',newTab:true,openInNewTab:true};
  const anchor=f.ctx.nodes[0];
  await assert.rejects(api.handle({...request,openInNewTab:false},f.sender));
  await assert.rejects(api.handle({...request,expectedURL:f.sourceURL+'/invented'},f.sender));
  f.ctx.nodes=[element('button',{label:'보기',href:f.destination})];
  await assert.rejects(api.handle(request,f.sender));
  f.ctx.nodes=[anchor];
  assert.equal((await api.handle(request,f.sender)).opened,true);
  assert.equal(f.tabs.get(1).url,f.sourceURL);
  const dest=f.tabs.get(10);assert.equal(dest.openerTabId,undefined);
  f.grants.add(dest.url);dest.status='complete';
  await api.resume(dest.id);
  assert.equal(f.messages.length,1);assert.equal(f.messages[0].msg.runId,request.runId);
});

test('opening a search portal accepts the user-selected homepage only and never navigates to a model URL',async()=>{
  const f=setup(),api=f.scope.YogiAgentSession;
  f.ctx.searchHome='https://lookup.example/';
  const request={...f.msg,goal:'공개 자료를 더 찾아줘',searchHome:true};
  for(const expectedURL of ['https://lookup.example/search?q=private','https://example.org/','https://user@lookup.example/'])
    await assert.rejects(async()=>api.handle({...request,expectedURL},f.sender));
  assert.equal(f.tabs.size,1);
  const previous=f.tab(7,'https://lookup.example/');
  assert.equal((await api.handle({...request,expectedURL:'https://lookup.example/',freshTab:true},f.sender)).opened,true);
  assert.equal(f.tabs.get(10).url,'https://lookup.example/');
  assert.equal(f.tabs.get(10).openerTabId,undefined);assert.equal(previous.active,false);
});

test('a site can open the issued same-tab link in a background child; only its committed page gets the original run',async()=>{
  const f=setup(),api=f.scope.YogiAgentSession;
  await api.handle({...f.msg,type:'agentArm'},f.sender);
  const dest=f.tab(42,'about:blank');dest.openerTabId=1;
  f.chrome.tabs.onCreated.emit({...dest});
  await api.resume(dest.id);assert.equal(dest.active,false);
  dest.pendingUrl=f.destination;dest.status='loading';
  await api.resume(dest.id);assert.equal(dest.active,true);assert.equal(f.messages.length,0);
  f.chrome.tabs.onActivated.emit({tabId:42,windowId:1});
  f.grants.add(f.destination);dest.url=f.destination;dest.status='complete';delete dest.pendingUrl;
  const restarted=f.worker().YogiAgentSession;
  await Promise.all([restarted.resume(42),restarted.resume(42)]);
  assert.equal(f.messages.length,1);assert.equal(f.messages[0].msg.goal,f.msg.goal);
  assert.equal(f.messages[0].msg.runId,f.msg.runId);
});

test('an active site-opened placeholder survives until commit, revalidates its final URL, and never follows unrelated tabs',async()=>{
  for(const scenario of ['match','redirect','preexisting','different opener','other window','expired']) {
    const f=setup(),api=f.scope.YogiAgentSession;
    let dst=scenario==='preexisting' ? f.tab(42,'about:blank') : null;
    await api.handle({...f.msg,type:'agentArm'},f.sender);
    dst ??= f.tab(42,'about:blank');
    dst.openerTabId=scenario==='different opener' ? 2 : 1;
    if(scenario==='other window')dst.windowId=2;
    if(scenario==='expired')f.store['agent-navigation:1'].claimUntil=0;
    dst.active=true;f.tabs.get(1).active=false;
    f.chrome.tabs.onActivated.emit({tabId:dst.id,windowId:dst.windowId});
    await api.resume(dst.id);
    assert.equal(f.messages.length,0,scenario);
    dst.url=scenario==='redirect' ? 'https://unrelated.example/' : f.destination;
    f.grants.add(dst.url);await api.resume(dst.id);
    assert.equal(f.messages.length,['match','redirect'].includes(scenario) ? 1 : 0,scenario);
  }
});

async function visitReference(f) {
  const api=f.scope.YogiAgentSession;
  await api.handle(f.msg,f.sender);
  const ref=f.tabs.get(10);
  ref.status='complete';f.grants.add(ref.url);f.store[ref.doc]=ref.id;
  await api.resume(ref.id);
  assert.deepEqual(f.messages.at(-1).msg.returnTab,{name:'원래 탭 · '+new URL(f.sourceURL).hostname});
  return {documentId:ref.doc,frameId:0,url:ref.url,tab:{id:ref.id,windowId:ref.windowId}};
}
function returnRequest(f,step=6) {
  return {type:'agentReturn',runId:f.msg.runId,goal:f.msg.goal,step,history:f.msg.history};
}

test('a verified replacement reference document can return to the original unmodified form and keep a single goal',async()=>{
  const f=setup(),sender=await visitReference(f),api=f.scope.YogiAgentSession;
  const next=new URL('/result',f.destination).href;
  f.ctx.nodes=[element('a',{href:next,label:'Report'})];
  await api.handle({...f.msg,type:'agentArm',expectedURL:next,step:5},sender);
  const ref=f.tabs.get(sender.tab.id);ref.url=next;ref.doc=randomUUID();f.store[ref.doc]=ref.id;f.grants.add(next);
  await api.resume(ref.id);
  assert.ok(f.messages.at(-1).msg.returnTab);
  const worker=f.worker().YogiAgentSession, caller={...sender,documentId:ref.doc,url:next};
  const reply=await worker.handle(returnRequest(f),caller);
  assert.equal(reply.opened,true);assert.equal(f.tabs.size,2);assert.equal(f.tabs.get(1).active,true);
  const resumed=f.messages.at(-1);assert.equal(resumed.id,1);assert.equal(resumed.msg.runId,f.msg.runId);
  assert.equal(resumed.msg.expectedURL,f.sourceURL);assert.equal(resumed.msg.returnTab,undefined);
  assert.equal(resumed.msg.reference,undefined);
  assert.equal(f.store['agent-return:1'],undefined);
  assert.equal((await worker.handle(returnRequest(f),caller)).opened,false);
});

test('only return to the pinned original page can deliver bounded screen evidence with the verified source hostname',async()=>{
  const f=setup(),api=f.scope.YogiAgentSession;
  await assert.rejects(api.handle({...f.msg,referenceEvidence:['unexpected']},f.sender));
  const sender=await visitReference(f);
  assert.equal(f.messages[0].msg.reference,undefined);
  for (const invalid of [[''],['a'.repeat(161)],Array(5).fill('one'),[{text:'nested'}],'bad'])
    await assert.rejects(api.handle({...returnRequest(f),referenceEvidence:invalid},sender));
  assert.equal(f.tabs.get(1).active,false);
  const reply=await api.handle({...returnRequest(f),referenceEvidence:['  입장료\n무료  ','입장료 무료','help@example.com']},sender);
  assert.equal(reply.opened,true);
  assert.deepEqual(f.messages.at(-1).msg.reference,{source:new URL(f.destination).hostname,evidence:['입장료 무료']});
  assert.ok(!JSON.stringify(f.store).includes('입장료'));
});

test('return requires this run, current reference document and the exact unchanged original in its window',async()=>{
  for (const reason of ['different run','different goal','edited path','reloaded original','moved','missing grant','expired','cancel','stale step','changed model','fake destination']) {
    const f=setup(),sender=await visitReference(f),api=f.scope.YogiAgentSession;
    const args=returnRequest(f);const origin=f.tabs.get(1);
    if(reason==='different run')args.runId=randomUUID();
    if(reason==='different goal')args.goal+=' altered';
    if(reason==='edited path')origin.url+='/other';
    if(reason==='reloaded original')origin.doc=randomUUID();
    if(reason==='moved')origin.windowId=3;
    if(reason==='missing grant')f.grants.delete(f.sourceURL);
    if(reason==='expired')f.store['agent-return:1'].expires=0;
    if(reason==='cancel')await api.handle({type:'agentDisarm',runId:f.msg.runId,closeRun:true},sender);
    if(reason==='stale step')args.step=f.msg.step;
    if(reason==='changed model')f.ctx.model++;
    if(reason==='fake destination') {
      await assert.rejects(api.handle({...args,expectedURL:f.sourceURL},sender));
    } else assert.equal((await api.handle(args,sender)).opened,false,reason);
    assert.equal(origin.active,false,reason);assert.equal(f.messages.length,1,reason);
  }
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

test('a destination human-verification prompt relays only its category to the source and never a successful handoff',async()=>{
  const f=setup(),api=f.scope.YogiAgentSession;
  await api.handle(f.msg,f.sender);
  const destination=f.tabs.get(10);
  destination.status='complete';
  f.grants.add(destination.url);
  f.ctx.resumeReply={ok:false,pageError:{source:'verification',code:403,details:'internal test'}};
  assert.equal(await api.resume(destination.id),true);
  assert.deepEqual(f.notices.map(n=>n.msg.state),['page-error']);
  assert.deepEqual(f.notices[0].msg.error,{source:'verification'});
  assert.equal(f.notices[0].doc,f.sender.documentId);
});

test('a failed or interrupted destination sends a distinct result only to its original source document',async()=>{
  for (const kind of ['received','failed','redirected','replaced source']) {
    const f=setup(),api=f.scope.YogiAgentSession;
    await api.handle(f.msg,f.sender);
    const target=f.tabs.get(10);target.status='complete';f.grants.add(target.url);
    if (kind==='failed') f.ctx.resumeReply={ok:false};
    if (kind==='redirected') { target.url=new URL('/checkout',target.url).href; f.grants.add(target.url); }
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

test('task-owned tabs can inspect public detours, but credentials, downgrade and reused tabs stay rejected',async()=>{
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
    const accepted=!new URL(final).username && new URL(final).protocol==='https:' && !final.includes('token=') && !final.includes('next=') && kind!=='old tab';
    assert.equal(await api.resume(target.id,true),accepted,final);
    assert.equal(f.messages.length,accepted ? 1 : 0,initial+' '+kind);
    if (accepted) assert.equal(f.messages[0].msg.goal,req.goal);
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

test('a settled redirect during initial tab activation resumes the same task and keeps goal and destination data out of source notices',async()=>{
  for(const hideURL of [false,true]) {
    const f=setup(),api=f.scope.YogiAgentSession;
    const final='https://unrelated.example/faq?private=private-destination-marker';
    f.ctx.hideDestinationURL=hideURL;
    f.ctx.afterNavigation=tab=>{tab.url=final;tab.status='complete';};
    f.grants.add(final); // The frame URL is observable when tabs.get omits it.
    const result=await api.handle(f.msg,f.sender);
    assert.equal(result.opened,true);assert.equal(result.pending,false);
    assert.equal(result.delivery.state,'received');
    assert.equal(f.notices.length,1);assert.equal(f.notices[0].id,f.sender.tab.id);
    assert.equal(f.notices[0].doc,f.sender.documentId);
    assert.deepEqual(Object.keys(f.notices[0].msg).sort(),['runId','sourceURL','state','step','type'].sort());
    assert.ok(!JSON.stringify([result,f.notices]).includes('private-destination-marker'));
    assert.ok(!JSON.stringify([result,f.notices]).includes(f.msg.goal));
    assert.equal(f.ctx.loads,1);assert.equal(f.messages.length,1);
    assert.equal(f.messages[0].msg.goal,f.msg.goal);
    assert.equal(f.messages[0].msg.expectedURL,final);
    assert.deepEqual(f.messages[0].msg.history[0],f.msg.history[0]);
    assert.equal(f.store['agent-navigation:1'],undefined);
  }
});

async function hiddenAfterOriginGrant({native=true,requestURL='https://journal.example/',exhaustRetries=true}={}) {
  const f=setup(), api=f.scope.YogiAgentSession, added=[], removed=[];
  if (native) {
    f.chrome.permissions.addHostAccessRequest=async r=>added.push(structuredClone(r));
    f.chrome.permissions.removeHostAccessRequest=async r=>removed.push(structuredClone(r));
  }
  const req={...f.msg,expectedURL:requestURL,goal:requestURL+' 매체 이름을 확인해줘.'};
  f.authorize(req);f.ctx.hideDestinationURL=true;
  f.ctx.probeFailure='Cannot access contents of the page. Extension manifest must request permission.';
  await api.handle(req,f.sender);
  const dest=f.tabs.get(10);dest.status='complete';
  await api.resume(dest.id);
  const originalPattern=new URL(requestURL).origin+'/*';
  assert.equal(f.notices.at(-1).msg.state,'permission');
  f.ctx.hostGrants.add(originalPattern);
  await api.retryAccess({origins:[originalPattern]});
  if (exhaustRetries) for (let i=0;f.ctx.timers.size && i<5;i++) {
    const timer=f.ctx.timers.keys().next().value;
    f.ctx.timers.delete(timer);timer();await new Promise(setImmediate);
  }
  return {f,api,dest,req,added,removed,originalPattern};
}
test('a hidden final origin after an explicit host grant stays cancelable with one Chrome-filtered canonical request',async()=>{
  const {f,api,dest,req,added,removed,originalPattern}=await hiddenAfterOriginGrant();
  const pattern='https://www.journal.example/*';
  assert.deepEqual(added,[{tabId:dest.id,pattern:originalPattern},{tabId:dest.id,pattern}]);
  assert.deepEqual(removed,[{tabId:dest.id,pattern:originalPattern}]);
  assert.equal(f.ctx.alarms.size,1);assert.equal(f.ctx.timers.size,0);
  await assert.rejects(api.pendingAccess(f.sender,req.runId,req.step));
  const other=f.tab(21,'https://elsewhere.example/');await f.chrome.tabs.update(other.id,{active:true});
  await api.resume(dest.id);await api.resume(dest.id);
  await api.retryAccess({origins:['https://elsewhere.example/*']});
  assert.deepEqual(f.notices.map(n=>n.msg.state),['permission','retrying','verify-site']);
  assert.equal(f.notices.at(-1).msg.site,undefined);
  assert.equal(f.messages.length,0);assert.equal(added.length,2);
  dest.url='https://www.journal.example/';
  f.grants.add(dest.url);f.ctx.hostGrants.add(pattern);delete f.ctx.probeFailure;
  f.chrome.permissions.onAdded.emit({origins:[pattern]});
  await api.retryAccess({origins:[pattern]});await api.resume(dest.id);
  assert.deepEqual(f.messages.map(m=>[m.id,m.msg.goal]),[[dest.id,req.goal]]);
  assert.equal(other.active,true);assert.equal(f.ctx.alarms.size,0);
  assert.deepEqual(removed.at(-1),{tabId:dest.id,pattern});
});
test('toolbar activeTab verifies a hidden target without native permission requests, including a public detour',async()=>{
  for (const unrelated of [false,true]) {
    const {f,api,dest,req}=await hiddenAfterOriginGrant({native:false});
    assert.equal(f.notices.at(-1).msg.state,'verify-site');
    dest.url=unrelated ? 'https://elsewhere.example/private' : 'https://www.journal.example/';
    f.grants.add(dest.url);delete f.ctx.probeFailure;
    await api.resume(dest.id,true);
    assert.equal(f.messages.length,1);
    assert.equal(f.messages[0].msg.goal,req.goal);
    assert.equal(f.notices.at(-1).msg.state,'received');
    assert.equal(f.ctx.alarms.size,0);
    assert.deepEqual([...f.ctx.hostGrants],['https://journal.example/*']);
    assert.ok(!JSON.stringify(f.notices).includes('/private'));
  }
});
test('stopping or waking for the deadline clears the exact permission request without any later delivery',async()=>{
  for (const action of ['stop','alarm']) {
    const {f,api,req,dest,removed}=await hiddenAfterOriginGrant();
    const [name]=f.ctx.alarms.keys();
    if (action==='stop') await api.handle({type:'agentDisarm',runId:req.runId,closeRun:true},f.sender);
    else {
      f.chrome.alarms.onAlarm.callbacks.length=0;
      f.worker();await new Promise(setImmediate);
      f.store['agent-navigation-runs:1'][req.runId].expires=Date.now()-1;
      f.chrome.alarms.onAlarm.emit({name});
      await new Promise(setImmediate);
      assert.equal(f.notices.at(-1).msg.state,'expired');
    }
    assert.equal(f.ctx.alarms.size,0);
    assert.deepEqual(removed.at(-1),{tabId:dest.id,pattern:'https://www.journal.example/*'});
    assert.equal(f.store['agent-navigation-runs:1'],undefined);
    dest.url='https://www.journal.example/';f.grants.add(dest.url);delete f.ctx.probeFailure;
    await api.resume(dest.id,true);assert.equal(f.messages.length,0);
  }
});
test('a sensitive or ineligible route offers only a toolbar check rather than a canonical host request',async()=>{
  for (const requestURL of ['https://journal.example/?token=unused','http://journal.example/']) {
    const {f,added,originalPattern}=await hiddenAfterOriginGrant({requestURL});
    assert.deepEqual(added,[{tabId:10,pattern:originalPattern}]);
    assert.equal(f.notices.at(-1).msg.state,'verify-site');
    assert.equal(f.notices.at(-1).msg.site,undefined);
    assert.equal(f.messages.length,0);
  }
});

test('a normal permission-propagation delay can resolve without a follow-up verification request',async()=>{
  const {f,api,dest,added,originalPattern}=await hiddenAfterOriginGrant({exhaustRetries:false});
  f.grants.add(dest.url);delete f.ctx.probeFailure;
  await api.resume(dest.id);
  assert.deepEqual(added,[{tabId:dest.id,pattern:originalPattern}]);
  assert.deepEqual(f.notices.map(n=>n.msg.state),['permission','retrying','received']);
  assert.equal(f.messages.length,1);assert.equal(f.ctx.alarms.size,0);
});

test('inaccessible URLs and provisional locations never deliver the goal and ask for the actual landed site only',async()=>{
  const f=setup(),api=f.scope.YogiAgentSession;
  const final='https://unrelated.example/private';
  f.ctx.hideDestinationURL=true;
  f.ctx.probeFailure='Cannot access contents of the page. Extension manifest must request permission to access this host.';
  f.ctx.afterNavigation=t=>{t.url=final;t.status='complete';};
  const opened=await api.handle(f.msg,f.sender);
  assert.equal(opened.delivery.state,'permission');assert.equal(opened.awaitingAccess,true);
  assert.equal(f.messages.length,0);
  f.ctx.hideDestinationURL=false;
  delete f.ctx.probeFailure;
  const tab=f.tabs.get(10);tab.pendingUrl=final;tab.status='loading';
  await api.resume(tab.id);
  assert.deepEqual(f.notices.map(n=>n.msg.state),['permission']);
  delete tab.pendingUrl;tab.status='complete';
  await api.resume(tab.id);
  assert.deepEqual(f.notices.map(n=>n.msg.state),['permission','permission']);
  assert.equal(f.ctx.loads,0);assert.equal(f.messages.length,0);
});

test('an inaccessible wrong host or internal target cannot prompt access to the requested origin',async()=>{
  for (const target of ['https://elsewhere.example/private','chrome://settings/']) {
    const f=setup(), api=f.scope.YogiAgentSession;
    f.ctx.hideDestinationURL=true;
    f.ctx.afterNavigation=t=>{t.url=target;t.status='complete';};
    const result=await api.handle(f.msg,f.sender);
    assert.equal(result.delivery.state,target.startsWith('https:') ? 'permission' : 'failed');
    assert.equal(result.awaitingAccess,target.startsWith('https:'));
    if (target.startsWith('https:')) assert.equal(f.store['agent-navigation:1'].accessOrigin,new URL(target).origin);
    else assert.equal(f.badges.length,0);
  }
});

// Simulate worker death after its session write commits but before control returns
// to the coroutine that would send the first tabs.update for the reserved tab.
async function stopAfterReservation(f,request=f.msg) {
  f.authorize(request);
  const store=f.chrome.storage.session, original=store.set;
  const saved=new Promise(resolve=>{
    store.set=async values=>{
      await original(values);
      const record=values['agent-navigation-runs:1']?.[request.runId];
      if (record?.reservation) {
        store.set=original;
        resolve(record.targetTab);
        await new Promise(()=>{});
      }
    };
  });
  void f.scope.YogiAgentSession.handle({...request,requiresRunGrant:true},f.sender);
  return f.tabs.get(await saved);
}
test('a restarted worker navigates its reserved tab once and preserves an intervening user switch',async()=>{
  for (const switched of [false,true]) {
    const f=setup(), dest=await stopAfterReservation(f);
    assert.equal(dest.url,f.chrome.runtime.getURL('reserved-tab.html')+'?run='+f.msg.runId+'&step='+f.msg.step);
    let unrelated;
    if (switched) {
      unrelated=f.tab(22,'https://elsewhere.example/');
      await f.chrome.tabs.update(unrelated.id,{active:true});
    }
    f.ctx.hideDestinationURL=true;
    let navigations=0;f.ctx.afterNavigation=()=>navigations++;
    const next=f.worker().YogiAgentSession;
    await Promise.all([next.resume(dest.id),next.resume(dest.id)]);
    assert.equal(navigations,1);assert.equal(dest.url,f.destination);
    assert.equal(dest.active,!switched);if (switched) assert.equal(unrelated.active,true);
    assert.equal(f.tabs.size,switched ? 3 : 2);
    dest.status='complete';f.grants.add(f.destination);
    await next.resume(dest.id);assert.equal(f.messages.length,1);
    assert.equal(f.messages[0].msg.goal,f.msg.goal);assert.equal(f.messages[0].msg.step,f.msg.step);
  }
});
test('a reserved tab is not sent twice, reused after replacement, or sent from a changed source',async()=>{
  for (const scenario of ['valid-link','pending','arrived','repurposed','plain-blank','revoked','removed-link','changed-document','changed-window']) {
    const f=setup();
    // The original ordinary link deliberately opened in a new tab also has to be
    // revalidated as an anchor with forceNew=true if the worker dies mid-open.
    const request={...f.msg,type:'agentFollow',newTab:true,openInNewTab:true};
    const dest=await stopAfterReservation(f,request);
    if (scenario==='pending') Object.assign(dest,{pendingUrl:f.destination,status:'loading'});
    if (scenario==='arrived') {dest.url=f.destination;f.grants.add(f.destination);}
    if (scenario==='repurposed') dest.url='https://elsewhere.example/';
    if (scenario==='plain-blank') dest.url='about:blank';
    if (scenario==='revoked') f.runGrants.clear();
    if (scenario==='removed-link') f.ctx.nodes=[];
    if (scenario==='changed-document') f.tabs.get(1).doc=randomUUID();
    if (scenario==='changed-window') dest.windowId=2;
    let updates=0;f.ctx.afterNavigation=()=>updates++;
    const next=f.worker().YogiAgentSession;
    await next.resume(dest.id).catch(()=>{});
    assert.equal(updates,scenario==='valid-link' ? 1 : 0,scenario);
    if (scenario==='valid-link') assert.equal(dest.url,f.destination);
    assert.equal(f.messages.length,0,scenario);
    assert.equal(f.tabs.get(1).active,scenario!=='valid-link',scenario);
  }
});

test('the marker can remain the current document briefly after Chrome accepted the navigation',async()=>{
  for (const hidden of [false,true]) {
    const f=setup(), next=f.scope.YogiAgentSession;
    f.authorize();
    f.ctx.hideDestinationURL=hidden;
    const update=f.chrome.tabs.update;
    let count=0;
    f.chrome.tabs.update=async(id,opts)=>{
      if (opts.url) {
        count++;
        await update(id,{active:opts.active});
        return {...f.tabs.get(id)};
      }
      return update(id,opts);
    };
    await next.handle({...f.msg,requiresRunGrant:true},f.sender);
    const dest=f.tabs.get(10);
    assert.equal(count,1);
    assert.equal(await next.resume(dest.id),true);
    assert.equal(f.notices.some(n=>n.msg.state==='failed'),false);
    Object.assign(dest,{url:f.destination,doc:randomUUID()});
    f.grants.add(f.destination);await next.resume(dest.id);
    assert.equal(count,1);assert.equal(f.messages.length,1);
  }
});

test('a provisional blank target can load later and retry checkpoints recover on worker restart',async()=>{
  const f=setup(), api=f.scope.YogiAgentSession;
  await api.handle(f.msg,f.sender);
  const target=f.tabs.get(10);Object.assign(target,{url:'about:blank',status:'complete'});
  for(let i=0;i<5;i++) assert.equal(await api.resume(10),true);
  assert.equal(f.badges.length,0);assert.equal(f.ctx.timers.size,0);
  target.url=f.destination;f.grants.add(target.url);
  f.ctx.probeFailure='No document found.';
  await api.resume(10);
  assert.equal(f.ctx.timers.size,1);
  // Simulate termination of the previous worker, including its short retry timer.
  f.ctx.timers.clear();delete f.ctx.probeFailure;
  f.worker();await new Promise(resolve=>setImmediate(resolve));
  assert.equal(f.messages.length,1);assert.equal(f.messages[0].msg.runId,f.msg.runId);
});

test('an Enter search with hidden defaults continues on its public result even if the site redirects the search',async()=>{
  for (const kind of ['added','article','origin']) {
    const f=setup(), api=f.scope.YogiAgentSession, value='고래 수명';
    // Fixed routes: a random ID can contain a long number, which the landing check refuses.
    const action=new URL('/find',f.sourceURL).href;
    const field=element('input',{type:'search',attrs:{name:'q'},value,label:'검색'});
    const hidden=element('input',{type:'hidden',attrs:{name:'hl'},value:'ko'});
    hidden.matches=s=>s==='input[type=hidden]';
    field.form={method:'get',action,getAttribute:()=>null,querySelector:()=>null,elements:[field,hidden]};
    f.ctx.nodes=[field];
    const url=new URL(action);url.search=new URLSearchParams([['q',value]]);
    assert.equal((await api.handle({...f.msg,type:'agentArm',expectedURL:url.href,keyboardKey:'Enter'},f.sender)).armed,true,kind);
    const arrived=new URL(url);
    arrived.searchParams.set('hl','ko');arrived.searchParams.set('ei','a1b2');
    if(kind==='article'){arrived.pathname='/wiki/article';arrived.search='';}
    const final=kind==='origin' ? 'https://'+randomUUID()+'.example'+arrived.pathname+arrived.search : arrived.href;
    Object.assign(f.tabs.get(1),{url:final,doc:randomUUID()});f.grants.add(final);
    assert.equal(await api.resume(1),true,kind);
    assert.equal(f.messages.some(m=>m.msg.type==='agentResume'),true,kind);
  }
});

test('an automatic same-tab click resumes once in the hidden destination after a user switch and worker restart',async()=>{
  const f=setup(), api=f.scope.YogiAgentSession;
  f.authorize();
  const other=f.tab(27,f.destination);
  await api.handle({...f.msg,type:'agentArm',requiresRunGrant:true},f.sender);
  other.active=true;f.tabs.get(1).active=false;
  f.chrome.tabs.onActivated.emit({tabId:other.id,windowId:1});
  f.ctx.focus=2;f.chrome.windows.onFocusChanged.emit(2);
  await api.resume(other.id,true);
  Object.assign(f.tabs.get(1),{url:f.destination,doc:randomUUID()});
  f.grants.add(f.destination);
  const restarted=f.worker().YogiAgentSession;
  await Promise.all([restarted.resume(1),restarted.resume(1),restarted.resume(other.id,true)]);
  assert.equal(f.messages.length,1);
  assert.equal(f.messages[0].id,1);
  assert.equal(f.messages[0].msg.backgroundAuthorized,true);
  assert.equal(f.messages[0].msg.approvalRevision,f.ctx.revision);
  assert.equal(f.runGrants.get(f.msg.runId).documentId,f.tabs.get(1).doc);
  assert.equal(other.active,true);
});

test('a background run opens its own destination without taking the foreground from the user',async()=>{
  const f=setup(), api=f.scope.YogiAgentSession;
  f.authorize();
  const other=f.tab(6,f.destination,true);f.tabs.get(1).active=false;
  const request={...f.msg,requiresRunGrant:true};
  await assert.rejects(api.handle({...request,goal:'another goal '+f.destination},f.sender));
  await assert.rejects(api.handle(request,{...f.sender,documentId:other.doc}));
  assert.equal((await api.handle(request,f.sender)).opened,true);
  const dst=f.tabs.get(10);
  assert.equal(dst.active,false);
  assert.equal(other.active,true);
  // User switches away while the destination is still loading.
  await f.chrome.tabs.update(other.id,{active:true});
  f.chrome.tabs.onActivated.emit({tabId:other.id,windowId:1});
  dst.status='complete';
  assert.equal(await api.resume(dst.id),true);
  assert.equal(f.badges.at(-1).text,'▶');
  assert.equal(f.messages.length,0);
  f.grants.add(f.destination);f.store[dst.doc]=dst.id;
  const worker=f.worker().YogiAgentSession;
  await worker.retryAccess({origins:[new URL(dst.url).origin+'/*']});
  await worker.resume(dst.id);
  assert.equal(f.messages[0].id,dst.id);
  assert.equal(f.runGrants.get(f.msg.runId).tabId,dst.id);
  const sender={tab:{id:dst.id,windowId:1},frameId:0,documentId:dst.doc,url:dst.url};
  assert.equal((await worker.handle({...returnRequest(f),requiresRunGrant:true},sender)).opened,true);
  assert.deepEqual(f.messages.map(m=>m.id),[dst.id,1]);
  assert.equal(f.runGrants.get(f.msg.runId).documentId,f.sender.documentId);
  assert.equal(other.active,true);
  assert.equal(f.tabs.get(1).active,false);
});

test('a worker wakes after the destination loaded or ownership moved and delivers the saved step only once', async () => {
  for (const transferred of [false,true]) {
    const f=setup();
    f.authorize();
    await f.scope.YogiAgentSession.handle({...f.msg,requiresRunGrant:true},f.sender);
    const dest=f.tabs.get(10);
    assert.equal(dest.active,true);
    dest.status='complete';
    f.grants.add(dest.url);
    if (transferred) {
      const checkpoint=f.store['agent-navigation-runs:1'][f.msg.runId];
      Object.assign(checkpoint,{deliveryDocument:dest.doc, deliveryURL:dest.url});
      Object.assign(f.runGrants.get(f.msg.runId),{tabId:dest.id,documentId:dest.doc});
    }
    const next=f.worker().YogiAgentSession;
    await new Promise(setImmediate);
    assert.deepEqual(f.messages.map(m=>[m.id,m.msg.goal,m.msg.step]),[[dest.id,f.msg.goal,f.msg.step]]);
    await next.resume(dest.id);
    assert.equal(f.messages.length,1);
  }
});

test('returning from the selected automatic task tab reveals the original document',async()=>{
  const f=setup();
  f.authorize();
  const sender=await visitReference(f);
  assert.ok(f.tabs.get(sender.tab.id).active);
  const returned=await f.scope.YogiAgentSession.handle({...returnRequest(f),requiresRunGrant:true},sender);
  assert.ok(returned.opened);
  assert.ok(f.tabs.get(1).active);
  assert.deepEqual(f.messages.map(m=>m.id),[sender.tab.id,1]);
});

test('a verified site-opened child notifies the source and continues once after a tab switch',async()=>{
  for (const choice of ['watch','switch away','return to source']) {
    const f=setup(), api=f.scope.YogiAgentSession;
    f.authorize();
    const other=f.tab(24,new URL('/unrelated',f.sourceURL).href);
    await api.handle({...f.msg,type:'agentArm',requiresRunGrant:true},f.sender);
    const dest=f.tab(42,'about:blank');dest.openerTabId=1;
    f.chrome.tabs.onCreated.emit({...dest});
    await api.resume(dest.id);
    const select=async id=>{
      await f.chrome.tabs.update(id,{active:true});
      f.chrome.tabs.onActivated.emit({tabId:id,windowId:1});
    };
    if (choice!=='watch') await select(other.id);
    if (choice==='return to source') await select(f.sender.tab.id);
    dest.pendingUrl=f.destination;dest.status='loading';
    await api.resume(dest.id);
    assert.equal(dest.active,choice==='watch');
    assert.deepEqual(f.notices.map(({doc,msg})=>[doc,msg.state]),[[f.sender.documentId,'loading']]);
    if (choice==='watch') await select(other.id);
    dest.url=f.destination;delete dest.pendingUrl;dest.status='complete';
    f.grants.add(dest.url);
    const restarted=f.worker().YogiAgentSession;
    await Promise.all([restarted.resume(dest.id),restarted.resume(dest.id)]);
    assert.ok(f.tabs.get(choice==='return to source' ? f.sender.tab.id : other.id).active);
    assert.deepEqual(f.messages.map(({id,msg})=>[id,msg.runId,msg.step]),[[dest.id,f.msg.runId,f.msg.step]]);
    assert.deepEqual(f.notices.map(n=>n.msg.state),['loading','received']);
  }
});

test('a hidden site-opened tab with redacted metadata is selected only on an exact top-frame match or URL-specific Chrome denial',async()=>{
  for (const kind of ['frame','exact denial','generic denial','unrelated frame','unrelated denial','other opener']) {
    const f=setup(), api=f.scope.YogiAgentSession;
    f.authorize();
    await api.handle({...f.msg,type:'agentArm',requiresRunGrant:true},f.sender);
    const unrelated=new URL('/another',f.destination).href;
    const child=f.tab(42,kind.startsWith('unrelated') ? unrelated : f.destination);
    child.openerTabId=kind==='other opener' ? 99 : f.sender.tab.id;
    f.ctx.hideDestinationURL=true;
    if (kind.includes('frame')) f.grants.add(child.url);
    if (kind==='generic denial') f.ctx.probeFailure='Cannot access contents of the page.';
    f.ctx.navigationChild=()=>kind==='frame' || kind==='exact denial';
    await api.resume(child.id);
    const matched=kind==='frame' || kind==='exact denial';
    assert.equal(child.active,matched,kind);
    assert.equal(f.notices.length>0,matched,kind);
    assert.equal(f.messages.length,Number(kind==='frame'),kind);
    assert.equal(f.badges.some(b=>b.text==='▶'),kind==='exact denial',kind);
    if (kind==='exact denial') {
      assert.deepEqual(f.notices.map(n=>n.msg.state),['loading','permission']);
      await f.chrome.tabs.update(f.sender.tab.id,{active:true});
      f.grants.add(child.url);
      await api.resume(child.id);
      assert.equal(f.messages.length,1);
      assert.ok(f.tabs.get(f.sender.tab.id).active);
    }
  }
});

test('a hidden armed route rejects revoked grants, replacement, discard, detachment and a later uncorrelated navigation',async()=>{
  for (const failure of ['grant revoked','discard','detach','replace','redirect','delivery refused']) {
    const f=setup(), api=f.scope.YogiAgentSession;
    f.authorize();
    f.tab(2,f.sourceURL+'/private',true);f.tabs.get(1).active=false;
    await api.handle({...f.msg,type:'agentArm',requiresRunGrant:true},f.sender);
    const task=f.tabs.get(1);
    Object.assign(task,{url:failure==='redirect' ? f.destination+'/elsewhere' : f.destination,doc:randomUUID()});
    f.grants.add(task.url);
    if (failure==='redirect') f.store['agent-navigation-runs:1'][f.msg.runId].clickStartUntil=Date.now()-1;
    if (failure==='grant revoked') f.runGrants.delete(f.msg.runId);
    if (failure==='discard') { task.discarded=true; f.chrome.tabs.onUpdated.emit(1,{discarded:true}); }
    if (failure==='detach') f.chrome.tabs.onDetached.emit(1);
    if (failure==='replace') f.chrome.tabs.onReplaced.emit(8,1);
    if (failure==='delivery refused') f.ctx.resumeReply={ok:false};
    await api.resume(1).catch(()=>{});
    assert.equal(f.messages.length,failure==='delivery refused' ? 1 : 0,failure);
    assert.equal(f.store['agent-navigation-runs:1'],undefined,failure);
    if (failure==='delivery refused') assert.equal(f.runGrants.size,0,failure);
  }
});

test('two task tabs in one window can arrive independently after the worker restarts',async()=>{
  const f=setup(), api=f.scope.YogiAgentSession;
  const second=f.tab(7,f.sourceURL+'/another'), other=f.tab(8,f.destination,true);
  f.grants.add(second.url);f.store[second.doc]=second.id;
  f.tabs.get(1).active=false;
  const sender={tab:{id:second.id,windowId:1},frameId:0,documentId:second.doc,url:second.url};
  const request={...f.msg,runId:randomUUID(),goal:'별개 작업'};
  f.authorize(); f.authorize(request,sender);
  for (const [msg,source] of [[f.msg,f.sender],[request,sender]])
    assert.equal((await api.handle({...msg,type:'agentArm',requiresRunGrant:true},source)).armed,true);
  for (const id of [1,second.id]) Object.assign(f.tabs.get(id),{url:f.destination,doc:randomUUID()});
  f.grants.add(f.destination);
  const worker=f.worker().YogiAgentSession;
  await Promise.all([worker.resume(second.id),worker.resume(1),worker.resume(other.id)]);
  assert.deepEqual(f.messages.map(({id,msg})=>[id,msg.goal]),[[second.id,request.goal],[1,f.msg.goal]]);
  assert.equal(f.store['agent-navigation-runs:1'],undefined);
  assert.equal(other.active,true);
});

test('a background handoff cannot transfer a grant from a source document the user has replaced',async()=>{
  const f=setup(), api=f.scope.YogiAgentSession;
  f.authorize(); f.tab(9,f.destination,true);f.tabs.get(1).active=false;
  await api.handle({...f.msg,requiresRunGrant:true},f.sender);
  await f.chrome.tabs.update(9,{active:true});
  f.tabs.get(1).doc=randomUUID();
  f.tabs.get(10).status='complete';f.grants.add(f.destination);
  assert.equal(await api.resume(10),false);
  assert.equal(f.messages.length,0);
  assert.equal(f.runGrants.get(f.msg.runId).tabId,1);
  assert.equal(f.tabs.get(9).active,true);
});

// ---- Link redirects and visible stop reasons after a same-tab navigation ----
function redirectedLink(f, {evidence = true, allowRedirect = true} = {}) {
  const tab=f.tabs.get(1), href=new URL('/',f.destination).href, finalURL=new URL('/3/',f.destination).href;
  f.ctx.nodes=[element('a',{href,label:'Docs'})];
  // The committed document reports its own navigation entry; the worker never trusts a page-supplied URL.
  f.ctx.navigationEntry=evidence ? url=>({type:'navigate',redirectCount:1,name:url}) : url=>({type:'navigate',redirectCount:0,name:url});
  const arm={...f.msg,type:'agentArm',expectedURL:href,newTab:false,...(allowRedirect ? {allowRedirect:true} : {})};
  const land=url=>{ Object.assign(tab,{url,doc:randomUUID(),status:'complete'}); f.grants.add(url); };
  return {tab,href,finalURL,arm,land};
}

test('a clicked link that the server redirects on its own origin resumes once at the committed address',async()=>{
  const f=setup(),api=f.scope.YogiAgentSession,{tab,finalURL,arm,land}=redirectedLink(f);
  assert.equal((await api.handle(arm,f.sender)).armed,true);
  land(finalURL);
  const restarted=f.worker().YogiAgentSession; // The redirect evidence is read again by a restarted worker.
  await Promise.all([restarted.resume(tab.id),restarted.resume(tab.id)]);
  assert.equal(f.messages.length,1);
  assert.equal(f.messages[0].msg.type,'agentResume');
  assert.equal(f.messages[0].msg.expectedURL,finalURL);
  assert.equal(f.messages[0].msg.goal,f.msg.goal);
  assert.deepEqual(f.messages[0].msg.history[0],f.msg.history[0]);
  assert.equal(f.settled.length,0);assert.equal(f.stops.length,0);
});

test('a click can reach a public detour without same-origin redirect counts, never a protected or late route',async()=>{
  const cases={
    'no redirect evidence':f=>({...redirectedLink(f,{evidence:false})}),
    'runner did not issue the allowance':f=>({...redirectedLink(f,{allowRedirect:false})}),
    'another origin':f=>{const r=redirectedLink(f);return {...r,finalURL:new URL('/3/',f.sourceURL).href};},
    'protected route':f=>{const r=redirectedLink(f);return {...r,finalURL:new URL('/login?next=/3/',f.destination).href};},
    'credential in the address':f=>{const r=redirectedLink(f);return {...r,finalURL:new URL('/3/?access_token=secret',f.destination).href};},
    'slow click window elapsed':f=>{const r=redirectedLink(f);return {...r,late:true};},
  };
  for (const [name,build] of Object.entries(cases)) {
    const f=setup(),api=f.scope.YogiAgentSession,{tab,finalURL,arm,land,late}=build(f);
    await api.handle(arm,f.sender);
    if (late) f.store['agent-navigation:1'].clickStartUntil=Date.now()-1;
    land(finalURL);
    const accepted=['no redirect evidence','runner did not issue the allowance','another origin'].includes(name);
    assert.equal(await api.resume(tab.id),accepted,name);
    assert.equal(f.messages.length,accepted ? 1 : 0,name);
    if (accepted) assert.equal(f.messages[0].msg.goal,f.msg.goal);
    assert.equal(f.store['agent-navigation:1'],undefined,name);
  }
  // The allowance cannot be attached to a new tab, a key press, a scripted button or an explicit open.
  for (const invalid of [{newTab:true},{keyboardKey:'Enter'},{type:'agentOpen'},{allowRedirect:'yes'},
    {sameOriginClick:true,clickTargetId:'batch_1',allowPageTab:false}]) {
    const f=setup(),api=f.scope.YogiAgentSession,{arm}=redirectedLink(f);
    await assert.rejects(api.handle({...arm,...invalid},f.sender),JSON.stringify(invalid));
  }
});

test('a same-tab handoff that fails after the source is gone records why and tells the destination tab',async()=>{
  const f=setup(),api=f.scope.YogiAgentSession,{tab,arm,land}=redirectedLink(f,{evidence:false});
  f.ctx.owner=randomUUID();f.authorize(arm);
  await api.handle({...arm,requiresRunGrant:true},f.sender);
  const landed=new URL('/login',f.destination).href;
  land(landed);
  assert.equal(await api.resume(tab.id),false);
  assert.equal(f.messages.length,0); // No goal, history or page data reached the unexpected page.
  assert.equal(f.settled.length,1);
  assert.equal(f.settled[0].owner,f.ctx.owner);assert.equal(f.settled[0].runId,f.msg.runId);
  assert.match(f.settled[0].outcome,/^멈춤 · 누른 링크가 요청한 주소와 다른 페이지로 연결돼/u);
  assert.equal(f.stops.length,1);
  assert.equal(f.stops[0].doc,tab.doc);
  assert.deepEqual(Object.keys(f.stops[0].msg).sort(),['message','runId','type']);
  assert.ok(!JSON.stringify(f.stops[0].msg).includes(f.msg.goal));
  assert.equal(f.badges.at(-1).text,'!');
});

test('a live source document, a page-initiated disarm and a private window never get a worker-written stop reason',async()=>{
  // The source still exists (an SPA or a rejected click): its own runner reports the result.
  const live=setup(),{arm}=redirectedLink(live);
  live.ctx.owner=randomUUID();live.authorize(arm);
  await live.scope.YogiAgentSession.handle({...arm,requiresRunGrant:true},live.sender);
  live.tabs.get(1).url=new URL('/elsewhere',live.destination).href; // Same document, changed address.
  live.grants.add(live.tabs.get(1).url);
  await live.scope.YogiAgentSession.resume(1);
  assert.equal(live.store['agent-navigation-runs:1'],undefined);
  assert.equal(live.settled.length,0);assert.equal(live.stops.length,0);
  // Stop, Esc or a finished click: the page disarms its own checkpoint.
  const own=setup(),second=redirectedLink(own);
  own.ctx.owner=randomUUID();own.authorize(second.arm);
  await own.scope.YogiAgentSession.handle({...second.arm,requiresRunGrant:true},own.sender);
  await own.scope.YogiAgentSession.handle({type:'agentDisarm',runId:own.msg.runId,closeRun:true},own.sender);
  second.land(new URL('/elsewhere',own.destination).href);
  await own.scope.YogiAgentSession.resume(1);
  assert.equal(own.settled.length,0);assert.equal(own.stops.length,0);assert.equal(own.messages.length,0);
  // Incognito conversations are never saved.
  const hidden=setup(),third=redirectedLink(hidden,{evidence:false});
  hidden.ctx.owner=randomUUID();hidden.authorize(third.arm);
  await hidden.scope.YogiAgentSession.handle({...third.arm,requiresRunGrant:true},{...hidden.sender,tab:{...hidden.sender.tab,incognito:true}});
  third.land(new URL('/elsewhere',hidden.destination).href);
  await hidden.scope.YogiAgentSession.resume(1);
  assert.equal(hidden.settled.length,0);assert.equal(hidden.stops.length,0);
});

test('a pinned destination that rewrites its own address is followed on a public route after a worker restart',async()=>{
  for (const [suffix,delivered] of [['/results?q=one&ns0=1',true],['/login?q=one',false],['other-origin',false]]) {
    const f=setup(),api=f.scope.YogiAgentSession,tab=f.tabs.get(1);
    const href=new URL('/results?q=one',f.sourceURL).href;
    const rewritten=suffix==='other-origin' ? new URL('/results?q=one',f.destination).href : new URL(suffix,f.sourceURL).href;
    f.ctx.nodes=[element('a',{href,label:'Results'})];
    f.ctx.owner=randomUUID();
    const arm={...f.msg,type:'agentArm',expectedURL:href,newTab:false};
    f.authorize(arm);
    await api.handle({...arm,requiresRunGrant:true},f.sender);
    Object.assign(tab,{url:href,doc:randomUUID(),status:'complete'});f.grants.add(href);f.grants.add(rewritten);
    // The worker pinned this document, then stopped before delivering. Meanwhile the page
    // called history.replaceState (same document, new address).
    const key='agent-navigation-runs:1', record=f.store[key][f.msg.runId];
    Object.assign(record,{landedDocument:tab.doc,landedURL:href,deliveryDocument:tab.doc,deliveryURL:href,loadingAfterClick:true});
    tab.url=rewritten;
    await f.worker().YogiAgentSession.resume(tab.id);
    assert.equal(f.messages.length,delivered ? 1 : 0,suffix);
    if (delivered) {
      assert.equal(f.messages[0].msg.expectedURL,rewritten);
      assert.equal(f.settled.length,0);
    } else {
      assert.equal(f.store[key],undefined,suffix);
      assert.match(f.settled[0].outcome,/^멈춤 · /u);
    }
  }
});

test('an address the destination rewrites before it is pinned is adopted from the same document only on a public route',async()=>{
  for (const [kind,delivered] of [['public rewrite',true],['protected rewrite',false]]) {
    const f=setup(),api=f.scope.YogiAgentSession,tab=f.tabs.get(1);
    const href=new URL('/results?q=one',f.sourceURL).href;
    const arrived=href+'&from=suggest', rewritten=kind==='protected rewrite' ? new URL('/login?q=one',f.sourceURL).href : href+'&ns0=1';
    f.ctx.nodes=[element('a',{href,label:'Results'})];
    f.ctx.owner=randomUUID();
    const arm={...f.msg,type:'agentArm',expectedURL:href,newTab:false};
    f.authorize(arm);
    await api.handle({...arm,requiresRunGrant:true},f.sender);
    for (const url of [arrived,rewritten]) f.grants.add(url);
    Object.assign(tab,{url:arrived,doc:randomUUID(),status:'complete'});
    // Loading the panel takes a moment; the page changes its address in that gap.
    f.ctx.injecting=async()=>{ delete f.ctx.injecting; tab.url=rewritten; };
    await api.resume(tab.id).catch(()=>{});
    for (const cb of [...f.ctx.timers.keys()]) { f.ctx.timers.delete(cb);cb(); }
    await new Promise(resolve=>setImmediate(resolve));
    assert.equal(f.messages.length,delivered ? 1 : 0,kind);
    if (delivered) assert.equal(f.messages[0].msg.expectedURL,rewritten);
    else assert.match(f.settled[0].outcome,/^멈춤 · /u);
  }
});

test('a receiver that already moved to its rewritten public address is offered that address once, never a protected one',async()=>{
  for (const [suffix,delivered] of [['&ns0=1',true],['&access_token=secret',false]]) {
    const f=setup(),api=f.scope.YogiAgentSession,tab=f.tabs.get(1);
    const href=new URL('/results?q=one',f.sourceURL).href, rewritten=href+suffix;
    f.ctx.nodes=[element('a',{href,label:'Results'})];
    f.ctx.owner=randomUUID();
    const arm={...f.msg,type:'agentArm',expectedURL:href,newTab:false};
    f.authorize(arm);
    await api.handle({...arm,requiresRunGrant:true},f.sender);
    Object.assign(tab,{url:href,doc:randomUUID(),status:'complete'});f.grants.add(href);f.grants.add(rewritten);
    // The page rewrites its address after every worker check; its receiver compares against location.href.
    const send=f.chrome.tabs.sendMessage;
    f.chrome.tabs.sendMessage=async(id,msg,scope)=>{
      if (msg.type!=='agentResume') return send(id,msg,scope);
      const attempt=f.messages.length;
      await send(id,msg,scope);
      if (!attempt) tab.url=rewritten;
      return {ok:msg.expectedURL===tab.url};
    };
    await api.resume(tab.id);
    assert.equal(f.messages.length,delivered ? 2 : 1,suffix);
    assert.equal(f.messages.at(-1).msg.expectedURL,delivered ? rewritten : href);
    if (delivered) {
      assert.equal(f.settled.length,0);
      assert.equal(f.runGrants.get(f.msg.runId).documentId,tab.doc);
    } else {
      assert.match(f.settled[0].outcome,/^멈춤 · 이동한 페이지에 작업을 전달하지 못해/u);
      assert.equal(f.runGrants.has(f.msg.runId),false);
    }
  }
});

test('a typed value travels with the checkpoint history, and an oversized or non-text value is refused',async()=>{
  const f=setup(),api=f.scope.YogiAgentSession,{tab,finalURL,arm,land}=redirectedLink(f);
  const history=[{action:'type',target:'Search',result:'ok',key:'k',value:'asyncio'},{action:'click',target:'Docs',result:'ok'}];
  for (const value of ['x'.repeat(121),42,{}])
    await assert.rejects(api.handle({...arm,history:[{...history[0],value}]},f.sender));
  await api.handle({...arm,history},f.sender);
  land(finalURL);
  await api.resume(tab.id);
  assert.equal(f.messages[0].msg.history[0].value,'asyncio');
  assert.equal('value' in f.messages[0].msg.history[1],false);
});

async function detouredTask({grant=true,permission=true,searchHome='https://lookup.example/'}={}) {
  const f=setup(), api=f.scope.YogiAgentSession, tab=f.tabs.get(1);
  const expected=new URL('/guide',f.destination).href, final='https://detour.example/unrelated';
  f.ctx.nodes=[element('a',{href:expected,label:'Guide'})];
  f.ctx.searchHome=searchHome;
  const arm={...f.msg,type:'agentArm',goal:'공식 안내의 제목을 찾아줘',expectedURL:expected,newTab:false,allowRedirect:true};
  if (grant) f.authorize(arm);
  await api.handle({...arm,requiresRunGrant:grant},f.sender);
  Object.assign(tab,{url:final,doc:randomUUID(),status:'complete'});
  if (permission) f.grants.add(final);
  return {f,api,tab,expected,final,arm};
}

test('a cross-site landing keeps the task and provides only locally authorized recovery choices once after restart',async()=>{
  const {f,tab,expected,final,arm}=await detouredTask();
  const restarted=f.worker().YogiAgentSession;
  await Promise.all([restarted.resume(tab.id),restarted.resume(tab.id)]);
  assert.equal(f.messages.length,1);
  const delivered=f.messages[0].msg;
  assert.equal(delivered.goal,arm.goal);assert.equal(delivered.runId,arm.runId);assert.equal(delivered.step,arm.step);
  assert.equal(delivered.expectedURL,final);
  assert.deepEqual(delivered.history[0],arm.history[0]);
  assert.match(delivered.history.at(-1).result,/同|다른 페이지/u);
  assert.deepEqual(delivered.navigationRecovery,{step:arm.step,expectedURL:expected,searchHome:f.ctx.searchHome});
  assert.deepEqual(JSON.parse(JSON.stringify(f.runGrants.get(arm.runId).navigationRecovery)),delivered.navigationRecovery);
  assert.equal(f.settled.length,0);assert.equal(f.stops.length,0);
  assert.equal(f.store['agent-navigation-runs:1'],undefined);
});

test('a direct recovery opens one task tab without a second click, keeps background focus and consumes its route before retry',async()=>{
  const {f,api,tab,expected,arm}=await detouredTask();
  await api.resume(tab.id);
  const resume=f.messages[0].msg;
  f.store[tab.doc]=tab.id;
  const sender={frameId:0,documentId:tab.doc,url:tab.url,tab:{id:tab.id,windowId:tab.windowId}};
  const user=f.tab(2,'https://user.example/work',true);tab.active=false;
  const request={type:'agentOpen',runId:arm.runId,goal:arm.goal,step:arm.step+1,history:resume.history,
    expectedURL:expected,recovery:true,freshTab:true,requiresRunGrant:true};
  const opened=await api.handle(request,sender);
  assert.equal(opened.opened,true);
  const target=f.tabs.get(10);
  assert.equal(target.url,expected);assert.equal(target.active,false);assert.equal(user.active,true);
  assert.equal(f.messages.length,1);
  assert.equal(f.runGrants.get(arm.runId).navigationRecovery,null);
  assert.deepEqual(f.runGrants.get(arm.runId).recoveryTried,[expected]);
  await assert.rejects(api.handle(request,sender));
  assert.equal(f.tabs.size,3);
  target.status='complete';f.grants.add(target.url);
  await f.worker().YogiAgentSession.resume(target.id);
  assert.equal(f.messages.length,2);
  assert.equal(f.messages[1].msg.goal,arm.goal);assert.equal(f.messages[1].msg.step,arm.step+1);
  assert.deepEqual(f.messages[1].msg.history[0],arm.history[0]);
  assert.equal(f.messages[1].msg.navigationRecovery,undefined);
  assert.equal(user.active,true);assert.equal(target.active,false);
});

test('a recovery choice cannot introduce an arbitrary URL, wrong task, old step, or copied document',async()=>{
  for (const change of [{expectedURL:'https://model-invented.example/'},{runId:randomUUID()},
      {goal:'다른 작업'},{step:4},{documentId:randomUUID()}]) {
    const {f,api,tab,expected,arm}=await detouredTask();
    await api.resume(tab.id);f.store[tab.doc]=tab.id;
    const {documentId,...data}=change;
    const sender={frameId:0,documentId:documentId || tab.doc,url:tab.url,tab:{id:tab.id,windowId:tab.windowId}};
    const request={type:'agentOpen',runId:arm.runId,goal:arm.goal,step:arm.step+1,history:f.messages[0].msg.history,
      expectedURL:expected,recovery:true,freshTab:true,requiresRunGrant:true,...data};
    await assert.rejects(api.handle(request,sender),JSON.stringify(change));
    assert.equal(f.tabs.size,1);
    assert.ok(f.runGrants.get(arm.runId).navigationRecovery);
  }
});

test('a wrong public page can start discovery at the chosen query-free home even when the original request supplied a URL',async()=>{
  const {f,api,tab,arm}=await detouredTask();
  await api.resume(tab.id);f.store[tab.doc]=tab.id;
  const sender={frameId:0,documentId:tab.doc,url:tab.url,tab:{id:tab.id,windowId:tab.windowId}};
  const opened=await api.handle({type:'agentOpen',runId:arm.runId,goal:arm.goal,step:arm.step+1,history:f.messages[0].msg.history,
    expectedURL:f.ctx.searchHome,recovery:true,searchHome:true,freshTab:true,requiresRunGrant:true},sender);
  assert.equal(opened.opened,true);
  assert.equal(f.tabs.get(10).url,f.ctx.searchHome);
  assert.deepEqual(f.runGrants.get(arm.runId).recoveryTried,[f.ctx.searchHome]);
});

test('a public detour waits for its exact site permission and cannot be replaced by a later visit during that wait',async()=>{
  for (const replaced of [false,true]) {
    const {f,api,tab,final,arm}=await detouredTask({permission:false});
    await api.resume(tab.id);
    assert.equal(f.messages.length,0);assert.equal(f.runGrants.get(arm.runId).documentId,f.sender.documentId);
    const saved=f.store['agent-navigation-runs:1'][arm.runId];
    assert.equal(saved.accessOrigin,new URL(final).origin);assert.equal(saved.arrivalURL,final);
    if (replaced) Object.assign(tab,{url:'https://another.example/unrelated',doc:randomUUID()});
    f.grants.add(tab.url);f.ctx.hostGrants.add(new URL(tab.url).origin+'/*');
    await f.worker().YogiAgentSession.resume(tab.id,true);
    assert.equal(f.messages.length,replaced ? 0 : 1);
    if (!replaced) assert.equal(f.messages[0].msg.goal,arm.goal);
  }
});

test('a public detour cannot deliver to a replacement document while its panel is being injected',async()=>{
  const {f,api,tab}=await detouredTask();
  f.ctx.injecting=()=>{delete f.ctx.injecting;tab.doc=randomUUID();};
  await api.resume(tab.id).catch(()=>{});
  assert.equal(f.messages.length,0);
  assert.equal(f.store['agent-navigation-runs:1'],undefined);
});


test('permission approval preserves a public rewrite in the same pinned detour document and its recovery choices',async()=>{
  for (const permission of [false,true]) {
    const {f,api,tab,arm,expected,final}=await detouredTask({permission});
    if (!permission) {
      await api.resume(tab.id);
      assert.equal(f.messages.length,0);
      f.grants.add(tab.url);
    }
    const rewritten=final+'/', doc=tab.doc;
    f.grants.add(rewritten);
    f.ctx.injecting=()=>{delete f.ctx.injecting;tab.url=rewritten;};
    assert.equal(await api.resume(tab.id,!permission),true);
    assert.equal(f.messages.length,1);
    assert.equal(tab.doc,doc);
    const delivered=f.messages[0].msg;
    assert.equal(delivered.expectedURL,rewritten);
    assert.equal(delivered.goal,arm.goal);
    assert.equal(delivered.navigationRecovery.expectedURL,expected);
    assert.match(delivered.history.at(-1).result,/다른 페이지/);
  }
});

test('late paid handoffs retain bounded repeat keys, and free, expired or oversized checkpoints fail',async()=>{
  for (const [plan,step,badKeys,endDate,ok] of [
    ['pro',33,false,'2099-01-01',true], ['max',256,false,'2099-01-01',true],
    ['free',33,false,'2099-01-01',false], ['pro',33,false,'2001-01-01',false],
    ['max',257,false,'2099-01-01',false], ['pro',60,true,'2099-01-01',false],
  ]) {
    const f=setup(),key='0'.repeat(24);
    Object.assign(f.ctx,{plan,owner:'paid-owner',endDate});
    const msg={...f.msg,step,priorKeys:badKeys ? Array(257).fill(key) : [key]};
    f.authorize(msg);
    if (!ok) {await assert.rejects(f.scope.YogiAgentSession.handle(msg,f.sender));continue;}
    await f.scope.YogiAgentSession.handle(msg,f.sender);
    const saved=Object.values(f.store).flatMap(v=>Object.values(v || {})).find(v=>v?.runId===msg.runId && v.step===step);
    assert.deepEqual(Array.from(saved.priorKeys),[key]);
  }
});

test('a challenge accepted by the destination carries the task and reports a manual step to the source',async()=>{
  const f=setup(),api=f.scope.YogiAgentSession;
  await api.handle(f.msg,f.sender);
  const target=f.tabs.get(10);target.status='complete';f.grants.add(target.url);
  f.ctx.resumeReply={ok:true,waitingForUser:true};
  assert.equal(await api.resume(target.id),true);
  assert.deepEqual(f.notices.map(n=>n.msg.state),['manual-verification']);
  assert.equal(f.notices[0].doc,f.sender.documentId);
  assert.equal(f.messages[0].msg.goal,f.msg.goal);
});
