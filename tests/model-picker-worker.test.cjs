const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const vm = require('node:vm');

function fixture({plan='pro',realHistory=false}={}) {
  const source = {id:'yogi', frameId:0, documentId:'doc', url:'https://page.test/home',tab:{id:31,windowId:4}};
  const options = {id:'yogi',frameId:0,url:'chrome-extension://yogi/settings.html#provider=claude&mode=api'};
  const opens = [], broadcasts = [];
  const state = {visible:true};
  const signedIn=!['setup','signed_out'].includes(plan);
  const account={state:plan,owner:signedIn ? 'user-A' : '',session:signedIn ? 'login-A' : '',
    usage:signedIn ? {used:0,limit:plan==='pro' ? 4500 : 10,unit:plan==='pro' ? 'krw' : 'tasks',resetsAt:'2099-01-01T00:00:00Z'} : null,proEndsAt:plan==='pro' ? '2099-02-01T00:00:00Z' : null,
    defaultModel:signedIn ? plan+'-model' : ''};
  const hosted=[],checkoutCalls=[],checkoutPrices=[];
  let listener;
  const event = {addListener() {}};
  function area() {
    const data = {};
    return {
      data,
      get:async keys=>Object.fromEntries((keys ? [].concat(keys) : Object.keys(data)).map(k=>[k,structuredClone(data[k])])),
      remove:async keys=>{for(const key of [].concat(keys)) delete data[key];},
      set:async value=>Object.assign(data,structuredClone(value)),setAccessLevel:async()=>{},
    };
  }
  const local = area(),session=area(), changed=[];
  local.data.accountBinding=structuredClone(account);
  local.data.personalModel=true;
  local.data.provider='custom';
  local.data.profiles={custom:{model:'old-personal-model',baseUrl:'https://retired.example/v1'}};
  const chrome={action:{onClicked:event},storage:{local,session,onChanged:{addListener:cb=>changed.push(cb)}},
    scripting:{executeScript:async({target})=>[{documentId:target.documentIds[0],result:state.publicURL}]},
    runtime:{id:'yogi',getURL:name=>'chrome-extension://yogi/'+name,onMessage:{addListener:cb=>{listener=cb;}}},
    tabs:{onRemoved:{addListener(fn){state.removeTab=fn;}},
      get:async id=>({id,windowId:4,url:state.tabURL || source.url,active:state.visible,...state.tab}),
      create:async tab=>opens.push(tab.url),sendMessage:async(id,msg,target)=>{
      if(msg.type==='routeProbe') return {url:state.probeURL || source.url};
      broadcasts.push(structuredClone({id,msg,target}));
    }},
  };
  const ctx=vm.createContext({chrome,URL,AbortController,TextEncoder,crypto:require('node:crypto').webcrypto,importScripts(){},
    YogiAccount:{
      status:async()=>state.readStatus ? state.readStatus() : {...account},accountKey:async()=>account.session,userId:async()=>account.owner,
      checkout:async (price,allowance,interval)=>{checkoutCalls.push(account.session);checkoutPrices.push(interval===undefined ? [price,allowance] : [price,allowance,interval]);return {url:'https://www.groble.im/pay?ref=opaque'};},
      signOut:async()=>Object.assign(account,{state:'signed_out',owner:'',session:'',trialEndsAt:null,proEndsAt:null,defaultModel:''}),
      model:async(data,options)=>{hosted.push({data,options});return state.respond ? state.respond(data,options) : {reply:{action:'done'},model:account.defaultModel,usedImage:!!options.image};},
    },
    YogiAgentVision:{capture:(...args)=>state.capture(...args)},
    YogiAgentLayout:{render:(...args)=>state.render(...args)},
    YogiAgentSession:{handle:async()=>({}),finished:async()=>{},checkpoint:({step,history,userAnswers})=>({step,history,userAnswers})},
    YogiHistory:{handle:async()=>{if (state.historyError) throw state.historyError; return {items:[]};}}});
  const run = name=>vm.runInContext(fs.readFileSync(path.join(__dirname,'../extension',name),'utf8'),ctx,{filename:name});
  run('destinations.js');
  run('config.js');
  run('agent-model.js');
  run('membership.js');
  if (realHistory) run('conversation-history.js');
  run('background.js');
  const rpc=(msg,sender=source)=>new Promise((resolve,reject)=>listener(msg,sender,r=>{
    if(r.ok)resolve(structuredClone(r.value));else reject(Object.assign(Error(r.message),{code:r.code}));
  }));
  session.data.doc=31;
  return {rpc,source,options,local,session,opens,broadcasts,state,changed,account,hosted,checkoutCalls,checkoutPrices,grants:ctx.YogiRunGrants};
}

test('worker projects server pricing independently of model entitlement and forwards the buyer quote to checkout', async()=>{
  const f=fixture({plan:'free'});
  f.account.monthlyPriceKrw=4900;
  f.account.proAllowance={unit:'krw',limit:4500};
  const first=await f.rpc({type:'accountStatus'});
  assert.equal(first.account.monthlyPriceKrw,4900);
  await f.rpc({type:'accountCheckout',expectedPriceKrw:first.account.monthlyPriceKrw,expectedAllowance:first.account.proAllowance});
  assert.deepEqual(f.checkoutPrices,[[4900,{unit:"krw",limit:4500}]]);
  f.account.monthlyPriceKrw=null;
  const next=await f.rpc({type:'accountStatus'});
  assert.equal(next.account.monthlyPriceKrw,null);
  assert.equal(next.account.state,'free');
  assert.equal(next.modelRevision,first.modelRevision);
});

test('checkout from an exhausted dialog rechecks the account and quota period before opening Groble',async()=>{
  for (const changed of ['none','account','period','available','pro']) {
    const f=fixture({plan:'free'});
    Object.assign(f.account,{monthlyPriceKrw:4900,proAllowance:{unit:'krw',limit:2200}});
    f.account.usage.used=10;
    const before=await f.rpc({type:'accountStatus'});
    const msg={type:'accountCheckout',expectedModelRevision:before.modelRevision,
      expectedFreeResetAt:before.account.usage.resetsAt,expectedPriceKrw:4900,expectedAllowance:before.account.proAllowance};
    if (changed==='account') Object.assign(f.account,{owner:'user-B',session:'login-B'});
    if (changed==='period') f.account.usage.resetsAt='2099-02-01T00:00:00Z';
    if (changed==='available') f.account.usage.used=9;
    if (changed==='pro') Object.assign(f.account,{state:'pro',proEndsAt:'2099-02-01T00:00:00Z'});
    const after=await f.rpc(msg);
    assert.equal(after.account.state,f.account.state);
    assert.equal(after.account.usage.used,f.account.usage.used);
    if (changed==='none') {
      assert.deepEqual(f.checkoutPrices,[[4900,{unit:'krw',limit:2200}]]);
      assert.equal(f.opens.length,1);
    } else {
      assert.equal(after.checkoutOpened,false,changed);
      assert.equal(f.checkoutCalls.length,0,changed);
      assert.equal(f.opens.length,0,changed);
    }
  }
});

function agentMessage(modelRevision=0) {
  return {type:'agentStep',taskId:require('node:crypto').randomUUID(),expectedModelRevision:modelRevision,payload:{
    observationId:require('node:crypto').randomUUID(),goal:'결과',observation:['결과'],history:[],candidates:[],
  }};
}
function begin(msg) {
  return {type:'agentBegin',runId:msg.taskId,goal:msg.payload.goal,expectedModelRevision:msg.expectedModelRevision,approvalRevision:0};
}
test('a switched-away run uses only its own document and local layout, through a late model response',async()=>{
  const f=fixture();
  const {modelRevision}=await f.rpc({type:'preferences'});
  const step={...agentMessage(modelRevision),backgroundAuthorized:true,viewportMap:{},layoutMap:{}};
  await f.rpc(begin(step));
  f.state.visible=false;
  f.source.tab.active=false;
  f.state.capture=()=>assert.fail('must not capture the active tab');
  f.state.render=async()=>'layout-from-task-document';
  assert.equal((await f.rpc(step)).usedImage,true);
  assert.equal(f.hosted[0].options.image,'layout-from-task-document');
  await f.rpc({type:'panelThread',taskId:step.taskId,runId:step.taskId,expectedModelRevision:modelRevision});
  for (const msg of [begin(agentMessage(modelRevision)),agentMessage(modelRevision),
    {...step,payload:{...step.payload,goal:'다른 일'}},{...step,type:'accountStatus'},
    {type:'panelThread',taskId:step.taskId,runId:require('node:crypto').randomUUID(),expectedModelRevision:modelRevision}])
    await assert.rejects(f.rpc(msg),{code:'document_changed'});
  for (const tab of [{pendingUrl:'https://elsewhere.test/'},{frozen:true},{discarded:true},{windowId:5}]) {
    f.state.tab=tab;
    await assert.rejects(f.rpc(step),{code:'document_changed'});
  }
  f.state.tab={};
  let finish;
  f.state.respond=()=>new Promise(resolve=>{finish=resolve;});
  const pending=f.rpc(step);
  while (!finish) await new Promise(setImmediate);
  await f.rpc({type:'agentDisarm',runId:step.taskId,closeRun:true});
  finish({reply:{action:'done'}});
  await assert.rejects(pending,{code:'document_changed'});
  f.state.visible=true;
  await assert.rejects(f.rpc(step),{code:'document_changed'});
  assert.equal(f.hosted.length,2);
});
test('an automatic run cannot move to another document without a verified transfer',async()=>{
  const f=fixture();
  const {modelRevision}=await f.rpc({type:'preferences'});
  const step={...agentMessage(modelRevision),backgroundAuthorized:true};
  await f.rpc(begin(step));
  const grant=await f.grants.forSource(f.source,step.taskId,step.payload.goal);
  const arrival={...f.source,documentId:'new-doc',tab:{id:71,windowId:4}};
  f.session.data['new-doc']=71;
  f.state.visible=false;
  await assert.rejects(f.rpc(step,arrival),{code:'document_changed'});
  assert.equal(await f.grants.transfer(grant,{tabId:71,documentId:'new-doc',windowId:4}),true);
  await assert.rejects(f.rpc(step),{code:'document_changed'});
  await f.rpc(step,arrival);
  await f.rpc({type:'historyOutcome',runId:step.taskId,expectedModelRevision:modelRevision},arrival);
  await assert.rejects(f.rpc(step,arrival),{code:'document_changed'});
  assert.equal(f.hosted.length,1);
});
for (const [action,goal,value] of [
  ['drag_value','Set the slider to 50','50'],
  ['list_lookup','Find Kim in the workshop roster','Kim'],
]) test(action+' follows the task through a worker restart and authorized document transfer',async()=>{
  const f=fixture();
  const {modelRevision}=await f.rpc({type:'preferences'});
  const step={...agentMessage(modelRevision),backgroundAuthorized:true};
  step.payload.phase='intent';
  step.payload.observation=[];
  step.payload.goal=goal;
  if (action==='list_lookup') step.payload.listLookup=true;
  const decide=data=>({reply:{action:data.phase==='intent'?action:'done',targetId:'',
    value,guide:'Set the value',reason:'Requested value',observationId:data.observationId}});
  f.state.respond=decide;
  await f.rpc(begin(step));
  assert.equal((await f.rpc(step)).answer.value,value);
  const restarted=fixture();
  Object.assign(restarted.session.data,structuredClone(f.session.data));
  Object.assign(restarted.local.data,structuredClone(f.local.data));
  restarted.state.respond=decide;
  const dest={...f.source,documentId:'next',tab:{id:71,windowId:4}};
  restarted.session.data.next=71;
  const grant=await restarted.grants.forSource(f.source,step.taskId,step.payload.goal);
  assert.ok(await restarted.grants.transfer(grant,{tabId:71,documentId:'next',windowId:4}));
  const request=phase=>({...step,payload:{...step.payload,phase,observation:phase==='verify'?[value]:[],
    observationId:require('node:crypto').randomUUID()}});
  const intent=request('intent');
  const answer=(await restarted.rpc(intent,dest)).answer;
  assert.equal(answer.observationId,intent.payload.observationId);
  assert.equal(answer.action,action);
  assert.equal(answer.value,value);
  assert.equal(f.hosted.length+restarted.hosted.length,1);
  await assert.rejects(restarted.rpc(intent,f.source),{code:'document_changed'});
  assert.equal((await restarted.rpc(request('verify'),dest)).answer.action,'done');
  assert.deepEqual(restarted.hosted.map(call=>call.data.phase),['verify']);
  const newRun={...request('intent'),taskId:require('node:crypto').randomUUID()};
  await restarted.rpc(begin(newRun),dest);
  await restarted.rpc(newRun,dest);
  assert.deepEqual(restarted.hosted.map(call=>call.data.phase),['verify','intent']);
});
test('switching away during a foreground model call preserves that decision and approval changes revoke the next one',async()=>{
  const f=fixture();
  const {modelRevision}=await f.rpc({type:'preferences'});
  const step={...agentMessage(modelRevision),backgroundAuthorized:true};
  await f.rpc(begin(step));
  f.state.respond=async()=>{f.state.visible=false;return {model:'pro-model',reply:{action:'done'}};};
  assert.equal((await f.rpc(step)).answer.action,'done');
  await f.rpc({type:'setApprovalMode',approvalMode:'ask'},f.options);
  await assert.rejects(f.rpc(step),{code:'document_changed'});
  f.state.visible=true;
  await assert.rejects(f.rpc({...begin(step),approvalRevision:1}),{code:'stale'});
});
test('a foreground submission may finish registration after a switch, but a replaced login cannot apply its action',async()=>{
  const f=fixture();
  const {modelRevision}=await f.rpc({type:'preferences'});
  const step=agentMessage(modelRevision), start=begin(step);
  f.state.visible=false;
  await f.rpc(start,{...f.source,tab:{...f.source.tab,active:true}});
  const verify={...start,type:'agentVerify'};
  await f.rpc(verify);
  f.account.session='different-login';
  await assert.rejects(f.rpc(verify),{code:'document_changed'});
  await assert.rejects(f.rpc({...step,backgroundAuthorized:true}),{code:'document_changed'});
  assert.equal(f.hosted.length,0);
});
test('terminal history failure still releases the background task',async()=>{
  const f=fixture();
  const {modelRevision}=await f.rpc({type:'preferences'});
  const step=agentMessage(modelRevision);
  await f.rpc(begin(step));
  f.state.visible=false;
  f.state.historyError=Error('storage full');
  await assert.rejects(f.rpc({type:'historyOutcome',runId:step.taskId,expectedModelRevision:modelRevision}),/storage full/);
  await assert.rejects(f.rpc({...step,backgroundAuthorized:true}),{code:'document_changed'});
});
test('closing the task tab aborts its pending model work and clears session ownership',async()=>{
  const f=fixture();
  const {modelRevision}=await f.rpc({type:'preferences'});
  const step={...agentMessage(modelRevision),backgroundAuthorized:true};
  await f.rpc(begin(step));
  f.state.visible=false;
  let release,signal;
  f.state.respond=(_payload,opts)=>new Promise(resolve=>{signal=opts.signal;release=resolve;});
  const pending=f.rpc(step);
  while (!release) await new Promise(setImmediate);
  f.state.removeTab(45);
  assert.equal(signal.aborted,false);
  f.state.removeTab(f.source.tab.id);
  assert.equal(signal.aborted,true);
  release({reply:{action:'done'}});
  await assert.rejects(pending,{code:'document_changed'});
  assert.equal(await f.grants.forSource(f.source,step.taskId),null);
});
test('revocation while the balance refresh settles discards an already-computed decision',async()=>{
  const f=fixture();
  const {modelRevision}=await f.rpc({type:'preferences'});
  const step={...agentMessage(modelRevision),backgroundAuthorized:true};
  await f.rpc(begin(step));
  let release;
  f.state.respond=async()=>{
    f.state.readStatus=()=>new Promise(resolve=>{release=()=>resolve({...f.account});});
    return {reply:{action:'done'}};
  };
  const pending=f.rpc(step);
  while (!release) await new Promise(setImmediate);
  await f.rpc({type:'agentDisarm',runId:step.taskId,closeRun:true});
  release();
  await assert.rejects(pending,{code:'document_changed'});
});
test('model turns on a changed same-document path use its live observation and still reject mismatched pages and tabs',async()=>{
  const f=fixture({plan:'free'});
  const view=await f.rpc({type:'preferences'});
  const url=new URL('/genres/',f.source.url).href;
  f.state.tabURL=f.state.probeURL=url;
  const request={...agentMessage(view.modelRevision),observedURL:url};
  await f.rpc(request);
  assert.equal(f.hosted.length,1);
  const usage=await f.rpc({type:'accountStatus',observedURL:url});
  assert.equal(usage.account.state,'free');
  assert.equal(usage.modelRevision,view.modelRevision);
  for(const target of [f.source.url,'https://outside.example/genres/']){
    await assert.rejects(f.rpc({...request,observedURL:target}),{code:'document_changed'});
    await assert.rejects(f.rpc({type:'accountStatus',observedURL:target}),{code:'document_changed'});
  }
  f.state.visible=false;
  await assert.rejects(f.rpc(request),{code:'document_changed'});
  assert.equal(f.hosted.length,1);
});


test('free and Pro use only the included model, including installs with old personal credentials and crafted messages',async()=>{
  for (const plan of ['free','pro']) {
    const f=fixture({plan});
    const current=await f.rpc({type:'preferences'});
    assert.equal(current.info.provider,'yogi');
    assert.equal(current.info.model,'요기 AI');
    assert.equal(current.account.defaultModel,'요기 AI');
    assert(!JSON.stringify(current).includes(plan+'-model'));
    assert(!('modelRevisionKey' in current.account));
    const request=agentMessage(current.modelRevision);
    Object.assign(request,{provider:'custom',model:'other',apiKey:'private',plan:'pro'});
    const result=await f.rpc(request);
    assert.equal(result.model,'요기 AI');
    assert(!JSON.stringify(result).includes(plan+'-model'));
    assert(!JSON.stringify(f.hosted[0].data).includes('private'));
    assert(!JSON.stringify(current).includes('retired.example'));
    for (const type of ['selectModel','patchProfile','modelChoices','hasSecret','webOpen','agentParse','parseWeb','test','useHosted']) {
      for (const sender of [f.source,f.options]) await assert.rejects(f.rpc({type,provider:'custom'},sender),/지원하지 않는/);
    }
    assert.equal(f.hosted.length,1);
    assert.deepEqual(f.opens,[]);
  }
});

test('a private server revision survives the legacy status upgrade and detects a later route change',async()=>{
  const f=fixture();
  const initial=await f.rpc({type:'preferences'});
  const revision=require('node:crypto').createHash('sha256').update('yogi-model/'+f.account.defaultModel).digest('hex');
  Object.assign(f.account,{defaultModel:'요기 AI',modelRevisionKey:revision});
  const compatible=await f.rpc({type:'accountStatus'});
  assert.equal(compatible.modelRevision,initial.modelRevision);
  f.account.modelRevisionKey='a'.repeat(64);
  const changed=await f.rpc({type:'accountStatus'});
  assert.ok(changed.modelRevision>compatible.modelRevision);
  assert.equal(changed.account.defaultModel,'요기 AI');
  assert(!JSON.stringify(changed).includes(f.account.modelRevisionKey));
  await assert.rejects(f.rpc(agentMessage(compatible.modelRevision)),{code:'stale'});
});

test('one-step cursor guidance and draft previews use the hosted service on both plans',async()=>{
  for (const plan of ['free','pro']) {
    const f=fixture({plan});
    const {modelRevision}=await f.rpc({type:'preferences'});
    for (const draft of [false,true]) {
      const observationId=require('node:crypto').randomUUID();
      const candidate={id:'12345678901234567890_0',name:draft ? '제목' : '검색',role:draft ? 'textbox' : 'button'};
      f.state.respond=async (data)=>{
        assert.equal(data.observationId,observationId);
        assert.equal(data.actor,'user');
        const action=draft ? 'type' : 'click';
        assert(data.candidates[0].actions.includes(action));
        return {reply:{targetId:candidate.id,action,value:draft ? '봄의 기록' : '',guide:'안내',reason:'이유'},model:plan+'-model'};
      };
      const message={type:'ask',taskId:observationId,expectedModelRevision:modelRevision,observedURL:f.source.url,
        payload:{draft,observationId,question:'도와줘',candidates:[candidate]}};
      const {answer,model}=await f.rpc(message);
      assert.equal(model,'요기 AI');
      assert.equal(answer.action,draft ? 'input' : 'click');
      assert.equal(answer.text,draft ? '봄의 기록' : undefined);
      f.state.respond=async()=>({model:plan+'-model',reply:{action:'blocked',targetId:''}});
      await assert.rejects(f.rpc(message),{code:'no_match'});
    }
  }
});

test('unavailable or signed-out accounts cannot make hosted requests, even with cached Pro status',async()=>{
  for (const plan of ['setup','signed_out','unavailable']){
    const f=fixture();
    f.account.state=plan;
    if (['setup','signed_out'].includes(plan)) Object.assign(f.account,{owner:'',session:''});
    for(const msg of [agentMessage(),{type:'agentArm'},{type:'agentFollow'},{type:'agentOpen'},{type:'agentReturn'}])
      await assert.rejects(f.rpc(msg),{code:plan});
    assert.equal(f.hosted.length,0);
  }
});

test('retired tab-picker messages cannot inspect or switch tabs even on an authorized page',async()=>{
  const f=fixture();
  for (const type of ['routeOptions','routeSwitch','routeCancel','routePermissionInfo','routePermissionFinish'])
    await assert.rejects(f.rpc({type}), /지원하지 않는 요청/);
  assert.deepEqual(f.opens,[]);
  assert.deepEqual(f.hosted,[]);
});

test('checking an account again while nothing has changed keeps the revision that other tabs work with',async()=>{
  // YogiAccount reports only these fields when there is no plan to describe.
  for (const status of [{state:'signed_out'},{state:'setup'},{state:'unavailable',issue:'invalid'}]) {
    const f=fixture({plan:status.state==='unavailable' ? 'free' : status.state});
    f.state.readStatus=async()=>({...status});
    const first=await f.rpc({type:'accountStatus'});
    assert.equal(first.account.state,status.state);
    for (const type of ['accountStatus','preferences','accountStatus'])
      assert.equal((await f.rpc({type})).modelRevision,first.modelRevision,status.state+' '+type);
  }
});

test('only verified checkout upgrades the model for enrolled tabs and invalidates previous steps',async()=>{
  const f=fixture({plan:'free'});
  f.session.data['other-doc']=42;
  f.state.visible=false;
  await assert.rejects(f.rpc({type:'accountCheckout'}),{code:'document_changed'});
  f.state.visible=true;
  const pending=await f.rpc({type:'accountCheckout',paid:true,plan:'pro'});
  assert.equal(pending.account.state,'free');
  assert.deepEqual(f.checkoutCalls,['login-A']);
  assert.deepEqual(f.opens,['https://www.groble.im/pay?ref=opaque']);
  Object.assign(f.account,{state:'pro',proEndsAt:'2099-02-01T00:00:00Z',defaultModel:'pro-model'});
  const verified=await f.rpc({type:'accountStatus'});
  assert(verified.modelRevision>pending.modelRevision);
  assert.equal(verified.info.model,'요기 AI');
  assert(!JSON.stringify(verified).includes('login-A'));
  f.changed[0]({modelRevision:{newValue:verified.modelRevision}},'local');
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(f.broadcasts.map(b=>b.id).sort(),[31,42]);
  for(const b of f.broadcasts) assert.deepEqual(b.msg.info,verified.info);
  await assert.rejects(f.rpc(agentMessage(pending.modelRevision)),{code:'stale'});
  assert.equal((await f.rpc(agentMessage(verified.modelRevision))).model,'요기 AI');
  await f.rpc({type:'accountCheckout'}); assert.equal(f.opens.length,1);
});

test('an account change cancels in-flight server work and drops a late response',async()=>{
  const f=fixture();
  const {modelRevision}=await f.rpc({type:'preferences'});
  let release, sent;
  const started=new Promise(resolve=>{sent=resolve;});
  f.state.respond=()=>new Promise(resolve=>{sent();release=()=>resolve({model:'old-model',reply:{action:'done'}});});
  const pending=f.rpc(agentMessage(modelRevision)); await started;
  Object.assign(f.account,{owner:'user-B',session:'login-B'});
  await f.rpc({type:'accountStatus'});
  assert(f.hosted[0].options.signal.aborted);
  release();await assert.rejects(pending,{code:'stale'});
});

test('only worker-sanitized images accompany observed actions',async()=>{
  const f=fixture();
  const {modelRevision}=await f.rpc({type:'preferences'});
  const message=agentMessage(modelRevision);
  message.viewportMap={page:'geometry'}; message.payload.image='untrusted';
  f.state.capture=async(sender,frame)=>{assert.equal(sender.documentId,'doc');assert.equal(frame.viewportMap.page,'geometry');return 'sanitized-only';};
  assert.equal((await f.rpc(message)).usedImage,true);
  assert.equal(f.hosted[0].options.image,'sanitized-only');
  assert(!JSON.stringify(f.hosted[0].data).includes('untrusted'));
});

test('settled balances propagate after successful and failed work and never open an overage checkout',async()=>{
  const f=fixture();
  const {modelRevision}=await f.rpc({type:'preferences'});
  f.state.respond=async()=>{
    f.account.usage.used=120;
    return {reply:{action:'done'},model:f.account.defaultModel};
  };
  await f.rpc(agentMessage(modelRevision));
  assert.equal(f.local.data.accountBinding.usage.used,120);
  const usageRevision=f.local.data.accountBinding.usageRevision;
  f.state.respond=async()=>{
    f.account.usage.used=4500;
    throw Object.assign(Error('예산 소진'),{code:'monthly_limit'});
  };
  await assert.rejects(f.rpc(agentMessage(modelRevision)),{code:'monthly_limit'});
  assert.equal(f.local.data.accountBinding.usage.used,4500);
  assert(f.local.data.accountBinding.usageRevision>usageRevision);
  assert.equal(f.local.data.modelRevision || 0,modelRevision);
  assert.deepEqual(f.checkoutCalls,[]);
  assert.deepEqual(f.opens,[]);
});

test('a status outage during post-step settlement does not erase the reason a model request stopped',async()=>{
  const f=fixture();
  const {modelRevision}=await f.rpc({type:'preferences'});
  f.state.respond=async()=>{
    Object.assign(f.account,{state:'unavailable',issue:'network'});
    throw Object.assign(Error('이용 한도'),{code:'monthly_limit'});
  };
  await assert.rejects(f.rpc(agentMessage(modelRevision)),{code:'monthly_limit'});
  assert.equal((await f.rpc({type:'accountStatus'})).account.state,'unavailable');
});

test('one failed account read on arrival preserves the current task and still requires a confirmed plan',async()=>{
  const f=fixture({plan:'free'});
  const before=await f.rpc({type:'preferences'});
  let reads=0;
  f.state.readStatus=()=>++reads===1 ? {state:'unavailable',issue:'network'} : {...f.account};
  const arrival=await f.rpc({type:'preferences'});
  assert.equal(reads,2);
  assert.equal(arrival.account.state,'free');
  assert.equal(arrival.modelRevision,before.modelRevision);
  f.state.readStatus=()=>({state:'unavailable',issue:'network'});
  await assert.rejects(f.rpc(agentMessage(arrival.modelRevision)),{code:'unavailable'});
  assert.equal(f.hosted.length,0);
});

test('the same goal keeps its billing ID through observations and quota refresh does not cancel its last accepted job',async()=>{
  const f=fixture({plan:'free'});
  f.account.usage.used=9;
  const before=await f.rpc({type:'accountStatus'});
  const initial=agentMessage(before.modelRevision);
  await f.rpc(initial);
  f.account.usage.used=10;
  const after=await f.rpc({type:'preferences'});
  assert.equal(after.account.usage.used,10);
  assert.equal(after.modelRevision,before.modelRevision);
  const next=agentMessage(after.modelRevision);
  next.taskId=initial.taskId;
  next.taskGoal='forged goal';
  await f.rpc(next);
  assert.deepEqual(f.hosted.map(call=>[call.options.taskId,call.options.taskGoal]),[
    [initial.taskId,initial.payload.goal],[initial.taskId,next.payload.goal]]);
  assert.notEqual(initial.payload.observationId,next.payload.observationId);
  await assert.rejects(f.rpc({...next,taskId:''}));
  assert.equal(f.hosted.length,2);
});

test('a failed status check in one place neither cancels work elsewhere nor lets new work start',async()=>{
  for (const issue of ['network','limit']) {
    const f=fixture();
    const {modelRevision}=await f.rpc({type:'preferences'});
    let finish, signal;
    f.state.respond=(data,options)=>{signal=options.signal;return new Promise(resolve=>{finish=resolve;});};
    const step=f.rpc(agentMessage(modelRevision));
    while (!finish) await new Promise(setImmediate);
    Object.assign(f.account,{state:'unavailable',issue});
    const view=await f.rpc({type:'accountStatus'},f.options);
    assert.equal(view.account.state,'unavailable');
    assert.equal(view.modelRevision,modelRevision);
    assert.equal(signal.aborted,false);
    await assert.rejects(f.rpc({type:'agentArm'}),{code:'unavailable'});
    finish({reply:{action:'done'},model:'pro-model'});
    assert.equal((await step).answer.action,'done');
    assert.equal(f.local.data.accountBinding.state,'pro');
    Object.assign(f.account,{state:'pro',issue:undefined});
    assert.equal((await f.rpc({type:'accountStatus'},f.options)).account.state,'pro');
  }
  const changed=fixture(), before=await changed.rpc({type:'preferences'});
  Object.assign(changed.account,{state:'unavailable',issue:'invalid'});
  assert.ok((await changed.rpc({type:'accountStatus'},changed.options)).modelRevision>before.modelRevision);
});

test('the reason a request failed survives a plan change found while settling it',async()=>{
  const f=fixture();
  const {modelRevision}=await f.rpc({type:'preferences'});
  f.state.respond=async()=>{
    Object.assign(f.account,{state:'free',defaultModel:'free-model',proEndsAt:null,
      usage:{used:10,limit:10,unit:'tasks',resetsAt:'2099-01-01T00:00:00Z'}});
    throw Object.assign(Error('이용 한도'),{code:'monthly_limit'});
  };
  await assert.rejects(f.rpc(agentMessage(modelRevision)),{code:'monthly_limit'});
});

test('only a live foreground enrolled panel may delete conversations and affected tabs receive committed IDs',async()=>{
  const f=fixture({realHistory:true});
  const {modelRevision}=await f.rpc({type:'preferences'});
  const root=require('node:crypto').randomUUID(), child=require('node:crypto').randomUUID();
  for (const runId of [root,child]) await f.rpc({type:'historyStart',runId,threadId:root,
    expectedModelRevision:modelRevision,question:'질문'});
  f.session.data.second=44;
  const single={type:'panelDeleteThread',runId:root,expectedModelRevision:modelRevision,observedURL:f.source.url};
  const clear={type:'panelClearHistory',threadIds:[root],expectedModelRevision:modelRevision,observedURL:f.source.url};
  for (const message of [single,clear]) {
    f.state.visible=false;
    await assert.rejects(f.rpc({...message,taskId:root,backgroundAuthorized:true}),{code:'document_changed'});
    f.state.visible=true;
    f.state.probeURL=f.source.url+'/other-route';
    await assert.rejects(f.rpc(message),{code:'document_changed'});
    f.state.probeURL=f.source.url;
    await assert.rejects(f.rpc(message,{...f.source,frameId:2}));
    await assert.rejects(f.rpc(message,f.options));
  }
  assert.equal((await f.rpc({type:'historyList'},f.options)).items.length,2);
  const result=await f.rpc(clear);
  assert.deepEqual(result.deletedThreadIds,[root]);
  assert.deepEqual(new Set(result.runIds),new Set([root,child]));
  assert.deepEqual((await f.rpc({type:'historyList'},f.options)).items,[]);
  await new Promise(setImmediate);
  const notifications=f.broadcasts.filter(event=>event.msg.type==='chatDeleted');
  assert.deepEqual(notifications.map(event=>event.target.documentId).sort(),['doc','second']);
  for (const event of notifications) {
    assert.deepEqual(event.msg.threadIds,[root]);
    assert.deepEqual(new Set(event.msg.runIds),new Set([root,child]));
  }
});

test('appearance is independent of entitlement and broadcasts only the validated preference', async () => {
  const f = fixture({plan:'signed_out'});
  assert.equal((await f.rpc({type:'preferences'})).theme,'system');
  const before = f.local.data.modelRevision;
  await f.local.set({theme:'unexpected'});
  assert.equal((await f.rpc({type:'preferences'})).theme,'system');
  await f.local.set({theme:'dark'});
  assert.equal((await f.rpc({type:'preferences'},f.options)).theme,'dark');
  assert.equal(f.local.data.modelRevision,before);
  for (const fn of f.changed) fn({theme:{newValue:'dark'}},'local');
  await new Promise(setImmediate);
  assert.ok(f.broadcasts.some(({msg,target}) => msg.type==='theme' && msg.theme==='dark' && target.documentId==='doc'));
});

test('the worker verifies annual checkout terms and account before opening the matching plan',async()=>{
  for (const change of ['none','amount','allowance','owner','withdrawn','renewed']) {
    const f=fixture({plan:'free'});
    f.account.annualOffer={priceKrw:53900,monthlyBudgetKrw:4500};
    const before=await f.rpc({type:'accountStatus'});
    assert.equal(before.account.annualOffer.priceKrw,53900);
    const req={type:'accountCheckout',expectedModelRevision:before.modelRevision,intervalMonths:12,expectedPriceKrw:53900,expectedAllowance:{unit:'krw',limit:4500}};
    if (change==='amount') f.account.annualOffer={priceKrw:56000,monthlyBudgetKrw:4500};
    if (change==='allowance') f.account.annualOffer={priceKrw:53900,monthlyBudgetKrw:3000};
    if (change==='withdrawn') f.account.annualOffer=null;
    if (change==='owner') Object.assign(f.account,{owner:'B',session:'different'});
    if (change==='renewed') Object.assign(f.account,{state:'pro',billingIntervalMonths:12,proEndsAt:'2100-12-01T00:00:00Z'});
    const answer=await f.rpc(req);
    if(change==='none') {
      assert.equal(f.opens.length,1);assert.deepEqual(f.checkoutPrices,[[53900,{unit:'krw',limit:4500},12]]);
    } else {assert.equal(answer.checkoutOpened,false,change);assert.equal(f.opens.length,0,change);}
  }
});

test('a document-bound recovery grant is consumed once before navigation, including concurrent requests',async()=>{
  const f=fixture(), {modelRevision}=await f.rpc({type:'preferences'}), request=agentMessage(modelRevision);
  await f.rpc(begin(request));
  const owner=await f.grants.forSource(f.source,request.taskId,request.payload.goal);
  const known='https://reference.example/guide', home='https://lookup.example/';
  await f.grants.transfer(owner,{tabId:f.source.tab.id,windowId:f.source.tab.windowId,documentId:f.source.documentId,
    navigationRecovery:{step:4,expectedURL:known,searchHome:home}});
  const grant=await f.grants.forSource(f.source,request.taskId,request.payload.goal);
  for (const [changed,url,step] of [[{},'https://model-invented.example/',5],[{},known,4],[{},known,'5'],[{},'',5],
      [{documentId:'replacement'},known,5],[{runId:'another-run'},known,5],[{goal:'different task'},known,5],
      [{owner:'another-owner'},known,5],[{modelRevision:-1},known,5]]) {
    assert.equal(await f.grants.consumeNavigationRecovery({...grant,...changed},url,step),null);
    assert.ok(f.session.data['running-task:31'].navigationRecovery);
  }
  const results=await Promise.all([f.grants.consumeNavigationRecovery(grant,known,5),f.grants.consumeNavigationRecovery(grant,home,5)]);
  assert.equal(results.filter(Boolean).length,1);
  assert.equal(f.session.data['running-task:31'].navigationRecovery,null);
  assert.deepEqual(f.session.data['running-task:31'].recoveryTried,[known]);
  assert.equal(await f.grants.consumeNavigationRecovery(grant,known,6),null);
});

test('recovery cannot outlive sign-out, policy changes, stopping or replacing its owning document',async()=>{
  for (const failure of ['sign-out','policy','stopped','document']) {
    const f=fixture(), {modelRevision}=await f.rpc({type:'preferences'}), request=agentMessage(modelRevision);
    await f.rpc(begin(request));
    const owner=await f.grants.forSource(f.source,request.taskId,request.payload.goal), known='https://reference.example/guide';
    await f.grants.transfer(owner,{tabId:f.source.tab.id,windowId:f.source.tab.windowId,documentId:f.source.documentId,
      navigationRecovery:{step:4,expectedURL:known,searchHome:''}});
    const grant=await f.grants.forSource(f.source,request.taskId,request.payload.goal);
    if (failure==='sign-out') Object.assign(f.account,{state:'signed_out',owner:'',session:'',defaultModel:''});
    if (failure==='policy') f.local.data.approvalRevision=1;
    if (failure==='stopped') await f.grants.end(f.source,request.taskId);
    if (failure==='document') f.session.data['running-task:31'].documentId='replacement';
    assert.equal(await f.grants.consumeNavigationRecovery(grant,known,5),null,failure);
  }
});

test('a paused manual task survives document replacement and worker restart, and can be reclaimed only on its original site',async()=>{
  const f=fixture();
  const {modelRevision}=await f.rpc({type:'preferences'});
  const step=agentMessage(modelRevision);
  await f.rpc(begin(step));
  const history=[{action:'click',target:'Public guide',result:'Read start page'}];
  await f.rpc({type:'manualWait',runId:step.taskId,goal:step.payload.goal,step:3,history,publicReturn:true,
    userAnswers:[{question:'Which?',answer:'First'}],observedURL:f.source.url});
  const g=fixture();
  Object.assign(g.local.data,structuredClone(f.local.data));Object.assign(g.session.data,structuredClone(f.session.data));
  const page={...g.source,documentId:'new-document'};
  const claim={type:'resumeManual',runId:step.taskId};
  const select=async url=>{
    g.state.tabURL=g.state.probeURL=url;page.url=url;
    return g.rpc({type:'preferences'},page);
  };
  const other='https://identity.test/callback';
  assert.equal((await select(other)).pausedRunId,undefined);
  await assert.rejects(g.rpc({...claim,observedURL:other},page),{code:'document_changed'});
  const returned='https://page.test/after-login';
  assert.equal((await select(returned)).pausedRunId,step.taskId);
  g.state.publicURL='';
  await assert.rejects(g.rpc({...claim,observedURL:returned},page),{code:'document_changed'});
  g.state.publicURL=returned;
  const resumed=await g.rpc({...claim,observedURL:returned},page);
  assert.equal(resumed.runId,step.taskId);assert.equal(resumed.goal,step.payload.goal);assert.equal(resumed.step,3);
  assert.deepEqual(resumed.history,history);assert.deepEqual(resumed.userAnswers,[{question:'Which?',answer:'First'}]);
  assert.ok(await g.grants.forSource(page,step.taskId,step.payload.goal));
  await assert.rejects(g.rpc({...claim,observedURL:returned},page),{code:'document_changed'});
  assert.equal(g.hosted.length,0);
});
