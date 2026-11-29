const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const vm = require('node:vm');

function fixture({plan='pro'}={}) {
  const source = {id:'yogi', frameId:0, documentId:'doc', url:'https://page.test/home',tab:{id:31}};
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
    runtime:{id:'yogi',getURL:name=>'chrome-extension://yogi/'+name,onMessage:{addListener:cb=>{listener=cb;}}},
    tabs:{get:async()=>({id:31, url:state.tabURL || source.url, active:state.visible}),
      create:async tab=>opens.push(tab.url),sendMessage:async(id,msg,target)=>{
      if(msg.type==='routeProbe') return {url:state.probeURL || source.url};
      broadcasts.push(structuredClone({id,msg,target}));
    }},
  };
  const ctx=vm.createContext({chrome,URL,AbortController,TextEncoder,crypto:require('node:crypto').webcrypto,importScripts(){},
    YogiAccount:{
      status:async()=>state.readStatus ? state.readStatus() : {...account},accountKey:async()=>account.session,userId:async()=>account.owner,
      checkout:async (price,allowance)=>{checkoutCalls.push(account.session);checkoutPrices.push([price,allowance]);return {url:'https://www.groble.im/pay?ref=opaque'};},
      signOut:async()=>Object.assign(account,{state:'signed_out',owner:'',session:'',trialEndsAt:null,proEndsAt:null,defaultModel:''}),
      model:async(data,options)=>{hosted.push({data,options});return state.respond ? state.respond(data,options) : {reply:{action:'done'},model:account.defaultModel,usedImage:!!options.image};},
    },
    YogiAgentVision:{capture:(...args)=>state.capture(...args)}});
  const run = name=>vm.runInContext(fs.readFileSync(path.join(__dirname,'../extension',name),'utf8'),ctx,{filename:name});
  run('config.js');
  run('agent-model.js');
  run('membership.js');
  run('background.js');
  const rpc=(msg,sender=source)=>new Promise((resolve,reject)=>listener(msg,sender,r=>{
    if(r.ok)resolve(structuredClone(r.value));else reject(Object.assign(Error(r.message),{code:r.code}));
  }));
  session.data.doc=31;
  return {rpc,source,options,local,session,opens,broadcasts,state,changed,account,hosted,checkoutCalls,checkoutPrices};
}

test('worker projects server pricing independently of model entitlement and forwards the buyer quote to checkout', async()=>{
  const f=fixture({plan:'free'});
  f.account.monthlyPriceKrw=9900;
  f.account.proAllowance={unit:'krw',limit:4500};
  const first=await f.rpc({type:'accountStatus'});
  assert.equal(first.account.monthlyPriceKrw,9900);
  await f.rpc({type:'accountCheckout',expectedPriceKrw:first.account.monthlyPriceKrw,expectedAllowance:first.account.proAllowance});
  assert.deepEqual(f.checkoutPrices,[[9900,{unit:"krw",limit:4500}]]);
  f.account.monthlyPriceKrw=null;
  const next=await f.rpc({type:'accountStatus'});
  assert.equal(next.account.monthlyPriceKrw,null);
  assert.equal(next.account.state,'free');
  assert.equal(next.modelRevision,first.modelRevision);
});

function agentMessage(modelRevision=0) {
  return {type:'agentStep',taskId:require('node:crypto').randomUUID(),expectedModelRevision:modelRevision,payload:{
    observationId:require('node:crypto').randomUUID(),goal:'결과',observation:['결과'],history:[],candidates:[],
  }};
}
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
    assert.equal(current.info.model,plan+'-model');
    const request=agentMessage(current.modelRevision);
    Object.assign(request,{provider:'custom',model:'other',apiKey:'private',plan:'pro'});
    const result=await f.rpc(request);
    assert.equal(result.model,plan+'-model');
    assert(!JSON.stringify(f.hosted[0].data).includes('private'));
    assert(!JSON.stringify(current).includes('retired.example'));
    for (const type of ['selectModel','patchProfile','modelChoices','hasSecret','webOpen','agentParse','parseWeb','test','useHosted']) {
      for (const sender of [f.source,f.options]) await assert.rejects(f.rpc({type,provider:'custom'},sender),/지원하지 않는/);
    }
    assert.equal(f.hosted.length,1);
    assert.deepEqual(f.opens,[]);
  }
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
      assert.equal(model,plan+'-model');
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
    for(const msg of [agentMessage(),{type:'agentArm'},{type:'agentFollow'},{type:'routeSwitch'}])
      await assert.rejects(f.rpc(msg),{code:plan});
    assert.equal(f.hosted.length,0);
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
  assert.equal(verified.info.model,'pro-model');
  assert(!JSON.stringify(verified).includes('login-A'));
  f.changed[0]({modelRevision:{newValue:verified.modelRevision}},'local');
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(f.broadcasts.map(b=>b.id).sort(),[31,42]);
  for(const b of f.broadcasts) assert.deepEqual(b.msg.info,verified.info);
  await assert.rejects(f.rpc(agentMessage(pending.modelRevision)),{code:'stale'});
  assert.equal((await f.rpc(agentMessage(verified.modelRevision))).model,'pro-model');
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
