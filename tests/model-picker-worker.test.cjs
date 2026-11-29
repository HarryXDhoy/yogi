const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const vm = require('node:vm');

// The worker uses the real account-to-profile binding and IndexedDB key selection.
// Only the remote account service and the browser's underlying storage are stubbed.
function keyDatabase(entries) {
  return {open() {
    const req={result:{close(){},transaction(){
      const tx={objectStore:()=>({
        get:key=>complete(entries.get(key)),
        put:(value,key)=>{entries.set(key,value);return complete(key);},
        delete:key=>{entries.delete(key);return complete();},
      })};
      function complete(result){queueMicrotask(()=>tx.oncomplete());return {result};}
      return tx;
    }}};
    queueMicrotask(()=>req.onsuccess());return req;
  }};
}

function fixture({plan='pro',personal=true}={}) {
  const source = {id:'yogi', frameId:0, documentId:'doc', url:'https://page.test/home',tab:{id:31}};
  const options = {id:'yogi',frameId:0,url:'chrome-extension://yogi/settings.html#provider=claude&mode=api'};
  const calls = [], requests = [], opens = [], broadcasts = [], credentials = new Map();
  const state = {response:{models:[{id:'id-1',name:'Model one'}],defaultModel:'id-1'},visible:true};
  const signedIn=!['setup','signed_out'].includes(plan);
  const account={state:plan,owner:signedIn ? 'user-A' : '',session:signedIn ? 'login-A' : '',
    trialEndsAt:signedIn ? '2099-01-01T00:00:00Z' : null,proEndsAt:plan==='pro' ? '2099-02-01T00:00:00Z' : null,
    defaultModel:signedIn ? 'hosted-model' : ''};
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
  local.data.personalModel=personal;
  const chrome={action:{onClicked:event},storage:{local,session,onChanged:{addListener:cb=>changed.push(cb)}},
    runtime:{id:'yogi',getURL:name=>'chrome-extension://yogi/'+name,onMessage:{addListener:cb=>{listener=cb;}}},
    tabs:{get:async()=>({id:31, url:state.tabURL || source.url, active:state.visible}),
      create:async tab=>opens.push(tab.url),sendMessage:async(id,msg,target)=>{
      if(msg.type==='routeProbe') return {url:state.probeURL || source.url};
      broadcasts.push(structuredClone({id,msg,target}));
    }},
  };
  const ctx=vm.createContext({chrome,URL,AbortController,TextEncoder,crypto:require('node:crypto').webcrypto,importScripts(){}, indexedDB:keyDatabase(credentials),
    YogiAccount:{
      status:async()=>({...account}),accountKey:async()=>account.session,userId:async()=>account.owner,
      checkout:async price=>{checkoutCalls.push(account.session);checkoutPrices.push(price);return {url:'https://www.groble.im/pay?ref=opaque'};},
      signOut:async()=>Object.assign(account,{state:'signed_out',owner:'',session:'',trialEndsAt:null,proEndsAt:null,defaultModel:''}),
      model:async(data,options)=>{hosted.push({data,options});return {reply:{action:'done'},model:'hosted-model',usedImage:!!options.image};},
    },
    YogiAgentVision:{capture:(...args)=>state.capture(...args)},YeopjariProviders:{
    canTryImage:()=>state.allowImage !== false,
    test:async config => {calls.push({...config});return typeof state.response==='function' ? state.response(config) : state.response;},
    request:(config,payload,options)=>{
      requests.push({config,payload,options});
      if (!state.ask) throw Error('unexpected inference');
      return state.ask(config,payload,options);
    },
    parse:()=>({valid:true}),
    prompt:()=> 'web handoff',
  }});
  const run = name=>vm.runInContext(fs.readFileSync(path.join(__dirname,'../extension',name),'utf8'),ctx,{filename:name});
  run('config.js');
  run('agent-model.js');
  const storedSecret=ctx.YeopjariConfig.secret;
  ctx.YeopjariConfig.secret=async(p,value)=>{
    if (value === undefined && state.beforeSecretRead) await state.beforeSecretRead(p);
    return storedSecret(p,value);
  };
  run('membership.js');
  run('background.js');
  const rpc=(msg,sender=source)=>new Promise((resolve,reject)=>listener(msg,sender,r=>{
    if(r.ok)resolve(structuredClone(r.value));else reject(Object.assign(Error(r.message),{code:r.code}));
  }));
  session.data.doc=31;
  return {rpc,source,options,local,session,credentials,calls,requests,opens,broadcasts,state,changed,account,hosted,checkoutCalls,checkoutPrices,
    patch:(provider,patch={},options={})=>rpc({type:'patchProfile',provider,patch,...options},
      {id:'yogi',frameId:0,url:'chrome-extension://yogi/settings.html'}),
    choices:(provider,mode)=>rpc({type:'modelChoices',provider,mode}),
    select:(provider,mode,model,options={})=>rpc({type:'selectModel',provider,mode,model,...options})};
}

test('web handoff preserves its saved API model and never looks up metadata',async()=>{
  const f=fixture();
  await f.patch('claude',{mode:'api',model:'claude-1'});
  assert.equal((await f.choices('claude')).model,'claude-1');
  const web=await f.choices('claude','web');
  assert.equal(web.model,'');assert.deepEqual(web.models,[]);
  const result=await f.select('claude','web','',{expectedRevision:web.modelRevision});
  assert.equal(result.info.model,'');assert.equal(result.info.mode,'web');
  assert.equal(f.local.data.profiles.claude.model,'claude-1');assert.equal(f.calls.length,1);
  assert.equal((await f.choices('claude','api')).model,'claude-1');
  assert.equal(f.local.data.profiles.claude.mode,'web');
});
test('worker projects server pricing independently of model entitlement and forwards the buyer quote to checkout', async()=>{
  const f=fixture({plan:'trial',personal:false});
  f.account.monthlyPriceKrw=4900;
  const first=await f.rpc({type:'accountStatus'});
  assert.equal(first.account.monthlyPriceKrw,4900);
  await f.rpc({type:'accountCheckout',expectedPriceKrw:first.account.monthlyPriceKrw});
  assert.deepEqual(f.checkoutPrices,[4900]);
  f.account.monthlyPriceKrw=null;
  const next=await f.rpc({type:'accountStatus'});
  assert.equal(next.account.monthlyPriceKrw,null);
  assert.equal(next.account.state,'trial');
  assert.equal(next.modelRevision,first.modelRevision);
});

test('subscription choices validate live account and default at commit without a generation',async()=>{
  const f=fixture();const menu=await f.choices('chatgpt');
  assert.deepEqual(menu.models,[{id:'id-1',name:'Model one'}]);
  f.state.response={models:[{id:'replacement',name:'Replacement'}],defaultModel:''};
  await assert.rejects(f.select('chatgpt','subscription','id-1',{manual:true}),{code:'stale'});
  await assert.rejects(f.select('chatgpt','subscription',''),{code:'stale'});
  f.state.response={models:menu.models,defaultModel:'id-1'};
  const result=await f.select('chatgpt','subscription','');
  assert.equal(result.info.model,'Codex 기본 모델');assert.equal(f.local.data.profiles.chatgpt.model,'');
  assert.equal((await f.select('chatgpt','subscription','id-1')).info.model,'id-1');
});

test('custom endpoint and key stay within worker, even for echoed labels or errors',async()=>{
  const f=fixture(),baseUrl='https://private.server.test/v1', key='secret-abcdefg';
  await f.patch('custom',{baseUrl},{secret:key,secretBaseUrl:baseUrl});
  f.state.response={models:[
    {id:'valid',name:'name '+key}, {id:key+'-echo',name:'bad'},
    {id:baseUrl+'/bad',name:'bad'}, {id:'second',name:baseUrl+'/items'},
    {id:'data',name:'Normal',extra:key},
  ],extra:key};
  const view=await f.rpc({type:'modelChoices',provider:'custom',apiKey:'forged',baseUrl:'https://forged.test/'});
  assert.deepEqual(view.models,[{id:'valid',name:'valid'},{id:'second',name:'second'},{id:'data',name:'Normal'}]);
  assert.equal(f.calls[0].apiKey,key);assert.equal(f.calls[0].baseUrl,baseUrl);
  assert(!JSON.stringify(view).includes(key));assert(!JSON.stringify(view).includes('private.server'));
  f.state.response=()=>{throw Object.assign(Error(key+' '+baseUrl),{code:'login'});};
  const err=await f.choices('custom');assert.equal(err.statusCode,'login');assert(!err.message.includes(key));
  await assert.rejects(f.rpc({type:'hasSecret',provider:'custom'}));
  await assert.rejects(f.rpc({type:'patchProfile',provider:'custom',patch:{baseUrl:'https://attacker.test/'}}));
});

test('manual and catalog selections preserve printable custom model IDs',async()=>{
  const f=fixture(),baseUrl='http://localhost:11434/v1';
  await f.patch('custom',{baseUrl});const manual='/models/Foo @Q4_K_M?#v2';
  f.state.response={models:[],statusCode:'catalog_unavailable',message:'raw server error'};
  const choices=await f.choices('custom');
  assert.equal(choices.statusCode,'catalog_unavailable');assert.notEqual(choices.message,'raw server error');
  assert.equal((await f.select('custom','api',manual,{manual:true})).info.model,manual);
  assert.equal((await f.choices('custom')).model,manual);
  const listed='publisher/model@v3#int4';f.state.response={models:[{id:listed,name:'Test'}]};
  assert.equal((await f.select('custom','api',listed)).info.model,listed);
  await assert.rejects(f.select('custom','api','control\nchar',{manual:true}));
  await assert.rejects(f.select('custom','api','a'.repeat(181),{manual:true}));
});

test('concurrent partial edits compose and stale async metadata or selection cannot overwrite changes',async()=>{
  const f=fixture();const baseUrl='https://one.test/v1';
  await Promise.all([f.patch('custom',{baseUrl}),f.patch('custom',{model:'old'}),f.patch('gemini',{mode:'web'})]);
  assert.deepEqual(f.local.data.profiles.custom,{baseUrl,model:'old'});
  await f.patch('custom',{}, {secretBaseUrl:baseUrl,secret:'old-key'});
  let start, release;
  const started=new Promise(resolve=>{start=resolve;});
  f.state.response=()=>new Promise(resolve=>{start();release=()=>resolve({models:[{id:'outdated',name:'Old'}]});});
  const pending=f.choices('custom');await started;
  await f.patch('custom',{baseUrl:'https://two.test/v1'});
  release();await assert.rejects(pending,{code:'stale'});
  await assert.rejects(f.patch('custom',{}, {secret:'wrong-scope',secretBaseUrl:baseUrl}),{code:'stale'});
  const before=f.local.data.modelRevision;
  await f.patch('custom',{}, {secret:'rotated-key',secretBaseUrl:'https://two.test/v1'});
  await assert.rejects(f.select('custom','api','manual',{manual:true,expectedRevision:before}),{code:'stale'});
  assert.equal(f.local.data.profiles.custom.model,'old');
});

test('inactive settings deep link reads its own API credential and preserves installation guidance',async()=>{
  const f=fixture();await f.patch('claude',{mode:'web'},{secret:'claude-key'});
  const msg={type:'test',provider:'claude',mode:'api'};await f.rpc(msg,f.options);
  assert.equal(f.calls.at(-1).apiKey,'claude-key');assert.equal((await f.rpc({type:'preferences'})).info.provider,'chatgpt');
  assert.equal(f.local.data.profiles.claude.mode,'web');
  const detail='설치한 폴더의 운영체제용 도우미를 다시 등록해 주세요.';
  f.state.response=()=>{throw Object.assign(Error(detail),{code:'setup'});};
  await assert.rejects(f.rpc({type:'test',provider:'chatgpt',mode:'subscription'},f.options),{message:detail});
  assert.notEqual((await f.choices('chatgpt')).message,detail);
});

test('model changes broadcast public state and require the current registered document',async()=>{
  const f=fixture();const result=await f.select('gemini','api','gemini-3',{manual:true});
  assert.deepEqual((await f.rpc({type:'preferences'})).modelRevision,result.modelRevision);
  f.changed[0]({modelRevision:{newValue:result.modelRevision}},'local');
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(f.broadcasts.at(-1).msg.info.provider,'gemini');
  assert.equal(f.broadcasts.at(-1).msg.modelRevision,result.modelRevision);
  f.state.visible=false;await assert.rejects(f.choices('claude'),{code:'document_changed'});
  f.state.visible=true;f.state.probeURL='https://page.test/elsewhere';
  await assert.rejects(f.select('claude','web',''),{code:'document_changed'});
  delete f.session.data.doc;await assert.rejects(f.choices('chatgpt'),{code:'document_changed'});
});

const payload = {question:'어디를 누를까요?',candidates:[{id:'12345678901234567890_0',role:'button',name:'도움말'}]};

test('a queued question never crosses the model revision boundary while reading credentials',async()=>{
  const f=fixture();
  const first=await f.patch('custom',{model:'first'},{activate:true});
  let start, release;const started=new Promise(resolve=>{start=resolve;});
  f.state.beforeSecretRead=()=>new Promise(resolve=>{start();release=resolve;});
  const pending=f.rpc({type:'ask',payload,expectedModelRevision:first.modelRevision});
  await started;
  await f.patch('claude',{mode:'web'},{activate:true});release();
  await assert.rejects(pending,{code:'stale'});assert.equal(f.requests.length,0);
  await assert.rejects(f.rpc({type:'webOpen',provider:'claude',expectedModelRevision:first.modelRevision}),{code:'stale'});
  await assert.rejects(f.rpc({type:'parseWeb',payload,answer:'{}',provider:'claude',expectedModelRevision:first.modelRevision}),{code:'stale'});
  assert.deepEqual(f.opens,[]);
  assert.equal((await f.rpc({type:'ask',payload})).provider,'claude');
});

test('committing a model change aborts an in-flight question and rejects late replies',async()=>{
  const f=fixture();
  const selected=await f.patch('custom',{model:'local-old'},{activate:true});
  let start,release; const started=new Promise(resolve=>{start=resolve;});
  f.state.ask=()=>new Promise(resolve=>{start(); release=()=>resolve({reply:{},model:'late'});});
  const pending=f.rpc({type:'ask',payload,expectedModelRevision:selected.modelRevision});await started;
  await f.patch('gemini',{mode:'web'},{activate:true});
  assert.equal(f.requests[0].options.signal.aborted,true);
  assert.equal(f.requests[0].config.provider,'custom');
  release();await assert.rejects(pending,{code:'stale'});
});

test('recent model label never exposes a credential or endpoint echoed by a custom server',async()=>{
  const f=fixture(),baseUrl='https://hidden.test/v1',credential='private-api-key-abc';
  const selected=await f.patch('custom',{model:'/weights/local@q4',baseUrl},
    {secret:credential,secretBaseUrl:baseUrl,activate:true});
  for(const [reported,wanted] of [[credential,''],[baseUrl+'/raw',''],['/weights/local@q4','/weights/local@q4']]){
    f.state.ask=async()=>({reply:{targetId:'abc'},model:reported,privateField:credential});
    const r=await f.rpc({type:'ask',payload,expectedModelRevision:selected.modelRevision});
    assert.equal(r.model,wanted);assert.deepEqual(Object.keys(r).sort(),['answer','model']);
    assert(!JSON.stringify(r).includes(credential));assert(!JSON.stringify(r).includes('hidden.test'));
  }
  f.state.ask=async()=>({reply:{guide:'echo '+credential},model:'model'});
  await assert.rejects(f.rpc({type:'ask',payload,expectedModelRevision:selected.modelRevision}),err=>
    err.code==='invalid' && !err.message.includes(credential));
});

test('manual agent replies bind to one document, its observed data and its selected model; a valid paste consumes the ticket',async()=>{
  const f=fixture();
  const {modelRevision}=await f.select('claude','web','');
  const payload={observationId:require('node:crypto').randomUUID(),goal:'결과 확인',observation:['화면에 표시된 결과'],candidates:[],history:[]};
  const step={type:'agentStep',payload,expectedModelRevision:modelRevision};
  const answer={action:'done',targetId:'',value:'표시된 결과',reason:'결과가 표시됐어요.',guide:'작업을 확인했어요.',observationId:payload.observationId};
  const paste={...step,type:'agentParse',provider:'claude',answer:JSON.stringify(answer)};
  assert.equal((await f.rpc(step)).provider,'claude');
  await assert.rejects(f.rpc({...paste,payload:{...payload,history:['변조']}}),{code:'target_mismatch'});
  const other={...f.source,documentId:'other-doc'};f.session.data[other.documentId]=31;
  await assert.rejects(f.rpc(paste,other),{code:'target_mismatch'});
  await assert.rejects(f.rpc({...paste,answer:JSON.stringify({...answer,value:'이전 화면의 문구'})}),{code:'unverified'});
  assert.deepEqual((await f.rpc(paste)).answer,answer);
  await assert.rejects(f.rpc(paste),{code:'target_mismatch'});
  const second={...payload,observationId:require('node:crypto').randomUUID()};
  await f.rpc({...step,payload:second});
  await f.rpc({type:'cancel',id:second.observationId});
  await assert.rejects(f.rpc({...paste,payload:second}),{code:'target_mismatch'});
  assert.equal(Object.keys(f.session.data).some(k=>k.startsWith('agent-reply:')),false);
});

test('only an automatic agent step captures; the worker sends sanitized output and drops page-provided image and geometry',async()=>{
  const f=fixture();
  const data={observationId:require('node:crypto').randomUUID(),goal:'확인',observation:[],candidates:[],history:[],image:'raw-page-input'};
  const msg={type:'agentStep',payload:data,viewportMap:{opaque:'raw-geometry'},expectedModelRevision:0};
  let captures=0;
  f.state.capture=async(sender,frame,signal)=>{
    assert.equal(sender.documentId,'doc');assert.equal(frame.viewportMap.opaque,'raw-geometry');
    assert(!signal.aborted);captures++;return 'sanitized-only';
  };
  f.state.ask=async(config,payload,opts)=>{
    assert(!JSON.stringify(payload).includes('raw-'));assert(!('viewportMap' in payload));
    return {model:'m',reply:{targetId:''},usedImage:opts.image==='sanitized-only'};
  };
  assert.equal((await f.rpc(msg)).usedImage,true);
  f.state.allowImage=false;assert.equal((await f.rpc(msg)).usedImage,false);
  f.state.allowImage=true;
  assert.equal(f.requests[0].options.image,'sanitized-only');assert.equal(captures,1);
  const {modelRevision}=await f.select('claude','web','');
  assert.equal((await f.rpc({...msg,expectedModelRevision:modelRevision})).provider,'claude');
  assert.equal(captures,1);
  assert(!JSON.stringify(f.session.data).includes('raw-'));assert(!JSON.stringify(f.session.data).includes('sanitized-only'));
});

test('subscription reasoning levels are sanitized, checked against the live model and reset with a new model',async()=>{
  const f=fixture();
  f.state.response={models:[{id:'id-1',name:'Model one',efforts:['bogus','high',7,'low','high'],defaultEffort:'low'},
    {id:'id-2',name:'Two',efforts:['low'],defaultEffort:'xhigh'},{id:'id-3',name:'Three'}],defaultModel:'id-1'};
  const menu=await f.choices('chatgpt');
  assert.deepEqual(menu.models,[{id:'id-1',name:'Model one',efforts:['low','high'],defaultEffort:'low'},
    {id:'id-2',name:'Two',efforts:['low']},{id:'id-3',name:'Three'}]);
  assert.equal(menu.effort,'');
  const chosen=await f.select('chatgpt','subscription','id-1',{effort:'high'});
  assert.equal(chosen.info.effort,'high');assert.equal(f.local.data.profiles.chatgpt.effort,'high');
  assert.equal((await f.choices('chatgpt')).effort,'high');
  // The Codex default model is checked with its own reported levels.
  assert.equal((await f.select('chatgpt','subscription','',{effort:'low'})).info.effort,'low');
  await assert.rejects(f.select('chatgpt','subscription','id-2',{effort:'high'}),{code:'stale'});
  await assert.rejects(f.select('chatgpt','subscription','id-3',{effort:'low'}),{code:'stale'});
  await assert.rejects(f.select('chatgpt','subscription','id-1',{effort:'max'}),{code:'setup'});
  await assert.rejects(f.select('gemini','api','gemini-3',{manual:true,effort:'high'}),{code:'setup'});
  assert.equal(f.local.data.profiles.chatgpt.effort,'low');
  assert.equal((await f.select('chatgpt','subscription','id-3')).info.effort,'');
  assert.equal(f.local.data.profiles.chatgpt.effort,'');
  const saved=await f.patch('chatgpt',{effort:'medium'});
  assert.equal(saved.info.effort,'medium');
  await assert.rejects(f.patch('chatgpt',{effort:'max'}),{code:'setup'});
  await assert.rejects(f.patch('claude',{effort:'high'}),{code:'setup'});
  f.state.ask=async config=>{assert.equal(config.effort,'medium');return {reply:{targetId:'x'},model:'id-3'};};
  assert.equal((await f.rpc({type:'ask',payload,expectedModelRevision:saved.modelRevision})).model,'id-3');
  const api=await f.choices('claude','api');
  assert.equal(api.effort,undefined);assert(!JSON.stringify(api.models).includes('efforts'));
});

function agentMessage(modelRevision=0) {
  return {type:'agentStep',expectedModelRevision:modelRevision,payload:{
    observationId:require('node:crypto').randomUUID(),goal:'결과',observation:['결과'],history:[],candidates:[],
  }};
}
test('trial can execute an observed action only on the hosted service; personal operations cannot bill another model',async()=>{
  const f=fixture({plan:'trial',personal:true});
  f.local.data.provider='custom'; f.local.data.profiles={custom:{baseUrl:'https://old.test/v1',model:'forged'}};
  const view=await f.rpc({type:'preferences'});
  assert.equal(view.account.state,'trial'); assert.equal(view.info.provider,'yogi');
  for(const [msg,sender] of [[{type:'ask',payload},f.source],[{type:'agentParse'},f.source],[{type:'webOpen',provider:'claude'},f.source],
    [{type:'modelChoices',provider:'gemini'},f.source],[{type:'test',provider:'custom'},f.options],
    [{type:'patchProfile',provider:'gemini',patch:{model:'override'}},f.options],[{type:'selectModel',provider:'claude'},f.source]]) {
    await assert.rejects(f.rpc(msg,sender),{code:'pro_required'});
  }
  const msg=agentMessage(view.modelRevision);
  Object.assign(msg,{provider:'custom',apiKey:'not-an-authorization',image:'fake'});
  const result=await f.rpc(msg);
  assert.equal(result.model,'hosted-model'); assert.equal(f.hosted.length,1);
  assert(!JSON.stringify(f.hosted[0].data).includes('not-an-authorization'));
  assert.equal(f.calls.length+f.requests.length+f.opens.length,0);
});
test('expired, unconfigured and unauthenticated users cannot route or run a task, even with a previously cached Pro binding',async()=>{
  for (const state of ['setup','signed_out','expired']){
    const f=fixture();
    f.account.state=state;
    if (state!=='expired') {f.account.owner='';f.account.session='';}
    assert.equal(f.local.data.accountBinding.state,'pro');
    for(const msg of [agentMessage(),{type:'selectModel',provider:'custom',mode:'api',model:'x'},{type:'agentArm'},
      {type:'agentFollow'},{type:'routeSwitch'}]) await assert.rejects(f.rpc(msg),{code:state});
    assert.equal(f.hosted.length+f.requests.length+f.calls.length+f.opens.length,0);
  }
});
test('checkout needs a live document; verified entitlement unlocks models on refresh in all enrolled tabs',async()=>{
  const f=fixture({plan:'expired',personal:false});
  f.session.data['other-doc']=42;
  f.state.visible=false;
  await assert.rejects(f.rpc({type:'accountCheckout'}),{code:'document_changed'});
  assert.deepEqual(f.opens,[]);
  f.state.visible=true;
  const pending=await f.rpc({type:'accountCheckout',paid:true,plan:'pro'});
  assert.equal(pending.account.state,'expired');
  assert.deepEqual(f.checkoutCalls,['login-A']);
  assert.deepEqual(f.opens,['https://www.groble.im/pay?ref=opaque']);
  await assert.rejects(f.choices('custom'),{code:'expired'});
  Object.assign(f.account,{state:'pro',proEndsAt:'2099-02-01T00:00:00Z'});
  const verified=await f.rpc({type:'accountStatus'});
  assert(verified.modelRevision>pending.modelRevision);
  assert.equal(verified.account.state,'pro');
  assert.equal(verified.info.provider,'yogi');
  assert(!JSON.stringify(verified).includes('login-A'));assert(!JSON.stringify(verified).includes('user-A'));
  f.changed[0]({modelRevision:{newValue:verified.modelRevision}},'local');
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(f.broadcasts.map(b=>b.id).sort(),[31,42]);
  for(const b of f.broadcasts) {
    assert.deepEqual(b.msg.account,verified.account);
    assert.deepEqual(b.msg.info,verified.info);
    assert(!Object.hasOwn(b.msg.account,'session'));assert(!Object.hasOwn(b.msg.account,'owner'));
  }
  const models=await f.choices('custom');
  assert.equal(models.models[0].id,'id-1');
  await f.rpc({type:'accountCheckout'}); assert.equal(f.opens.length,1);
});
test('a paid member can select a personal model, return to hosted and restore the previous profile on demand',async()=>{
  const f=fixture({plan:'pro',personal:false});
  const first=await f.rpc({type:'accountStatus'}); assert.equal(first.info.provider,'yogi');
  await f.rpc(agentMessage(first.modelRevision)); assert.equal(f.hosted.length,1);
  const personal=await f.select('gemini','api','gemini-example',{manual:true});
  f.state.ask=async config=>({reply:{action:'done'},model:config.model,usedImage:false});
  const result=await f.rpc(agentMessage(personal.modelRevision));
  assert.equal(result.model,'gemini-example'); assert.equal(f.requests[0].config.provider,'gemini');
  const back=await f.rpc({type:'useHosted'});
  assert.equal(back.info.provider,'yogi'); assert(back.modelRevision>personal.modelRevision);
  assert.equal(f.local.data.profiles.gemini.model,'gemini-example');
  await f.rpc(agentMessage(back.modelRevision)); assert.equal(f.hosted.length,2);
});
test('account changes isolate the actual credential store and reject inference arriving from the old session',async()=>{
  const f=fixture();
  const baseUrl='https://private.example/v1';
  const selection=await f.patch('custom',{baseUrl,model:'private-model'},
    {secret:'secret-for-A',secretBaseUrl:baseUrl,activate:true});
  assert.equal((await f.rpc({type:'hasSecret',provider:'custom'},f.options)).hasSecret,true);
  let release, sent;
  const active=new Promise(r=>{sent=r;});
  f.state.ask=()=>new Promise(r=>{sent();release=()=>r({model:'private-model',reply:{action:'done'}});});
  const inference=f.rpc(agentMessage(selection.modelRevision));await active;
  Object.assign(f.account,{owner:'user-B',session:'login-B'});
  const next=await f.rpc({type:'accountStatus'});
  assert.equal(f.requests[0].options.signal.aborted,true);
  release();await assert.rejects(inference,{code:'stale'});
  assert.equal(next.info.provider,'yogi');assert.deepEqual(f.local.data.profiles,{});
  assert.equal((await f.rpc({type:'hasSecret',provider:'custom',baseUrl},f.options)).hasSecret,false);
  await f.patch('custom',{baseUrl,model:'second-model'},{secret:'secret-for-B',secretBaseUrl:baseUrl,activate:true});
  Object.assign(f.account,{owner:'user-A',session:'new-login-A'});
  const restored=await f.rpc({type:'accountStatus'});assert.equal(restored.info.model,'private-model');
  await f.choices('custom'); assert.equal(f.calls.at(-1).apiKey,'secret-for-A');
  assert(!JSON.stringify(restored).includes(baseUrl));
});

test('model turns on a changed same-document path use its live observation and still reject mismatched pages and tabs',async()=>{
  const f=fixture({plan:'trial'});
  const view=await f.rpc({type:'preferences'});
  const url=new URL('/genres/',f.source.url).href;
  f.state.tabURL=f.state.probeURL=url;
  const request={...agentMessage(view.modelRevision),observedURL:url};
  await f.rpc(request);
  assert.equal(f.hosted.length,1);
  for(const target of [f.source.url,'https://outside.example/genres/']){
    await assert.rejects(f.rpc({...request,observedURL:target}),{code:'document_changed'});
  }
  f.state.visible=false;
  await assert.rejects(f.rpc(request),{code:'document_changed'});
  assert.equal(f.hosted.length,1);
});
