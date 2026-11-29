const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const origin = 'chrome-extension://pkdhonmhnimkehmfdklgkgjieaeiiolc';
const userId = 'b918f27a-2e20-4ff3-9664-15322f70e5f6';
const observationId = '00000000-0000-4666-8333-000000000001';
const trialEndsAt = '2026-12-13T10:00:00Z';
const sample = {goal:'글을 더 크게 보여 줘',observationId,observation:[],history:[],
  candidates:[{id:'now_1',name:'확대',role:'button',actions:['click']}]};
const answer = {observationId,action:'click',targetId:'now_1',value:'',guide:'확대를 눌러요.',reason:'글자 크기가 한 단계 커져요.'};
const modulePromise = import('../supabase/functions/yogi-api/api.mjs');

async function fixture() {
  const {createHandler} = await modulePromise;
  const settings = {SUPABASE_URL:'https://project.example',SUPABASE_PUBLISHABLE_KEYS:'{"default":"test-public"}',
    SUPABASE_SECRET_KEYS:'{"default":"sb_secret_for-tests-only"}',GROBLE_PRODUCT_ID:'468',GROBLE_PRICE_KRW:'4900',
    GROBLE_CHECKOUT_URL:'https://www.groble.im/checkout/foobar?src=app', GROBLE_WEBHOOK_SECRET:'fixture-signature-secret',
    YOGI_DEFAULT_MODEL:'configured-model-id',YOGI_PRO_MODEL:'pro-model-id',YOGI_MODEL_API_KEY:'test-model-credential'};
  const requests = [];
  const state = {user:{id:userId,identities:[{provider:'google'}]},plan:'trial',
    modelReply:JSON.stringify(answer),accessStatus:200,authStatus:200};
  const send = async (address, opts) => {
    const url = new URL(address);
    const body = opts.body ? JSON.parse(opts.body) : null;
    requests.push({url,opts,body});
    if (url.pathname==='/auth/v1/user') return Response.json(state.user,{status:state.authStatus,headers:state.authHeaders});
    if (url.pathname==='/rest/v1/rpc/yogi_existing_access' && state.newAccount) return Response.json(null);
    if (['/rest/v1/rpc/yogi_access','/rest/v1/rpc/yogi_existing_access'].includes(url.pathname))
      return Response.json({plan:state.plan,trialEndsAt,proUntil:state.plan==='pro'?trialEndsAt:null},{status:state.accessStatus});
    if (url.pathname==='/rest/v1/rpc/yogi_checkout')
      return Response.json(state.plan==='pro'? {error:'already_pro'} : {ref:'407b6a0c-281e-4597-a67f-ac56ce1e8d6f'});
    if (url.pathname==='/rest/v1/rpc/yogi_reserve_hosted_step') {
      if (state.reservation) return Response.json(state.reservation);
      if (state.plan==='expired') return Response.json({allowed:false,reason:'expired'});
      const ready = state.plan==='pro' ? body.p_pro_ready : body.p_trial_ready;
      return Response.json(ready ? {allowed:true,plan:state.plan} : {allowed:false,reason:'unconfigured',plan:state.plan});
    }
    assert.equal(url.href,'https://api.openai.com/v1/chat/completions');
    if (state.modelResponse) return state.modelResponse();
    return Response.json({choices:[{message:{content:state.modelReply}}]},{status:state.modelStatus || 200});
  };
  const handler = createHandler(k=>settings[k],send);
  const submit = async (body,extra={}) => {
    const res = await handler(new Request('https://project.example/functions/v1/yogi-api',{
      method:'POST',headers:{authorization:'Bearer user-jwt','content-type':'application/json',origin,...extra},
      body:JSON.stringify(body.action==='checkout' ? {includedAI:true,...body} : body),
    }));
    return {status:res.status,value:await res.json(),headers:res.headers};
  };
  return {settings,state,requests,handler,submit};
}

test('Edge function deploys the same candidate validator and model prompt as the browser',()=>{
  const bytes = p=>fs.readFileSync(path.join(__dirname,'..',p));
  assert.deepEqual(bytes('supabase/functions/_shared/agent-model.js'),bytes('extension/agent-model.js'));
});

test('status verifies a Google session, uses the server account clock and returns public fields only',async()=>{
  const {submit,requests,state} = await fixture();
  const r = await submit({action:'status'});
  assert.equal(r.status,200);
  assert.deepEqual(r.value,{plan:'trial',trialEndsAt,proUntil:null,defaultModel:'configured-model-id',includedAI:true,
    offer:{amount:4900,currency:'KRW',intervalMonths:1}});
  assert.equal(r.headers.get('cache-control'),'no-store');
  assert.equal(requests[0].opts.headers.authorization,'Bearer user-jwt');
  assert.equal(requests[0].opts.headers.apikey,'test-public');
  assert.deepEqual(requests[1].body,{p_user_id:userId});
  assert.equal(requests[1].opts.headers.apikey,'sb_secret_for-tests-only');
  assert.equal(requests[1].opts.headers.authorization,undefined);
  state.plan='expired';
  assert.equal((await submit({action:'status'})).value.plan,'expired');
});

test('invalid session, non-Google accounts and untrusted page origins cannot start trials or spend hosted compute',async()=>{
  const {submit,requests,state} = await fixture();
  assert.equal((await submit({action:'step',payload:sample},{authorization:''})).status,401);
  assert.equal((await submit({action:'status'},{origin:'https://untrusted.example'})).status,403);
  assert.equal(requests.length,0);
  state.authStatus=401;
  assert.equal((await submit({action:'checkout'})).status,401);
  state.authStatus=200; state.user.identities=[{provider:'email'}];
  const rejected=await submit({action:'step',payload:sample});
  assert.equal(rejected.status,403); assert.equal(rejected.value.code,'login');
  assert.ok(requests.every(r=>r.url.pathname==='/auth/v1/user'));
});

test('checkout uses the server-owned SKU, amount and random ref, never a client-supplied user or price',async()=>{
  const {submit,requests,state,settings} = await fixture();
  for(const includedAI of [undefined,false,'true']) {
    const stale = await submit({action:'checkout',expectedPriceKrw:4900,includedAI});
    assert.equal(stale.status,409); assert.equal(stale.value.code,'update_required');
  }
  assert.ok(!requests.some(r=>r.url.pathname.endsWith('/yogi_checkout')));
  assert.equal((await submit({action:'checkout',p_amount:1})).status,400);
  const r=await submit({action:'checkout'}); const url=new URL(r.value.url);
  assert.equal(r.status,200); assert.equal(url.origin,'https://www.groble.im');
  assert.equal(url.searchParams.get('ref'),'407b6a0c-281e-4597-a67f-ac56ce1e8d6f');
  assert.equal(url.searchParams.get('src'),'app');
  assert.deepEqual(requests.at(-1).body,{p_user_id:userId,p_product_id:'468',p_amount:4900});
  state.plan='pro';
  assert.equal((await submit({action:'checkout'})).status,409);
  settings.GROBLE_CHECKOUT_URL='https://groble.im.bad.example/';
  assert.equal((await submit({action:'checkout'})).status,503);
  settings.GROBLE_CHECKOUT_URL='https://www.groble.im/checkout/foobar';
  delete settings.GROBLE_WEBHOOK_SECRET;
  const before = requests.filter(r=>r.url.pathname.endsWith('/yogi_checkout')).length;
  assert.equal((await submit({action:'checkout'})).status,503);
  assert.equal(requests.filter(r=>r.url.pathname.endsWith('/yogi_checkout')).length,before);
});

test('published monthly price follows the checkout configuration and a stale quote cannot open a checkout',async()=>{
  const {submit,requests,settings,state}=await fixture();
  const first=(await submit({action:'status'})).value.offer;
  settings.GROBLE_PRICE_KRW='7300';
  const changed=await submit({action:'checkout',expectedPriceKrw:first.amount});
  assert.equal(changed.status,409); assert.equal(changed.value.code,'price_changed');
  assert.equal(requests.some(r=>r.url.pathname.endsWith('/yogi_checkout')),false);
  const current=(await submit({action:'status'})).value.offer;
  assert.deepEqual(current,{amount:7300,currency:'KRW',intervalMonths:1});
  assert.equal((await submit({action:'checkout',expectedPriceKrw:7300})).status,200);
  assert.equal(requests.at(-1).body.p_amount,7300);
  for(const key of ['GROBLE_CHECKOUT_URL','GROBLE_PRICE_KRW','GROBLE_WEBHOOK_SECRET','GROBLE_PRODUCT_ID']) {
    const saved=settings[key]; delete settings[key];
    for(const plan of ['trial','expired','pro']) {
      state.plan=plan;
      const status=await submit({action:'status'});
      assert.equal(status.value.plan,plan);
      assert.equal(status.value.offer,null);
    }
    assert.equal((await submit({action:'checkout',expectedPriceKrw:7300})).value.code,'store_unavailable');
    settings[key]=saved;
  }
});

test('quota, expiry, duplicate steps and database errors stop the request before the hosted model call',async()=>{
  const {submit,state,requests} = await fixture();
  for (const [reason,status] of [['limit',429],['expired',403],['duplicate',409],['unknown',503]]) {
    state.reservation={allowed:false,reason};
    const r=await submit({action:'step',payload:sample});
    assert.equal(r.status,status);
    assert.deepEqual(requests.at(-1).body,{p_user_id:userId,p_observation_id:observationId,p_trial_ready:true,p_pro_ready:true});
  }
  assert.ok(requests.every(r=>r.url.hostname==='project.example'));
});

test('hosted relay validates both observation and answer and permits only configured messages and endpoint',async()=>{
  const {submit,state,requests} = await fixture();
  assert.equal((await submit({action:'step',payload:sample,model:'another'})).status,400);
  assert.equal((await submit({action:'step',payload:sample,plan:'pro'})).status,400);
  assert.equal((await submit({action:'step',payload:sample,includedAI:false})).status,400);
  assert.equal((await submit({action:'step',payload:{...sample,history:['a'.repeat(301)]}})).status,400);
  assert.equal((await submit({action:'step',payload:sample,image:'https://private.example/picture'})).status,400);
  assert.equal((await submit({action:'step',payload:sample,image:'data:image/png;base64,'+'AAAA'.repeat(10000)})).status,400);
  assert.ok(requests.every(r=>r.url.pathname==='/auth/v1/user'));
  const success=await submit({action:'step',includedAI:true,payload:{...sample,apiKey:'do-not-forward'},
    image:'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9WTcZ3sAAAAASUVORK5CYII='});
  assert.equal(success.status,200); assert.equal(success.value.usedImage,true); assert.deepEqual(success.value.answer,answer);
  const {body,opts}=requests.at(-1);
  assert.equal(body.model,'configured-model-id'); assert.equal(body.store,false); assert.equal(body.max_completion_tokens,4096);
  assert.equal(body.tools,undefined); assert.equal(body.messages.length,2);
  assert.equal(body.messages[1].content[1].type,'image_url'); assert.ok(!JSON.stringify(body).includes('do-not-forward'));
  assert.ok(!JSON.stringify(body).includes('test-model-credential')); assert.equal(opts.redirect,'error');
  state.modelReply=JSON.stringify({...answer,targetId:'outdated'});
  const stale=await submit({action:'step',payload:sample});
  assert.equal(stale.status,502); assert.equal(stale.value.code,'target_mismatch');
  state.modelStatus=401;
  assert.equal((await submit({action:'step',payload:sample})).status,503);
});

test('a missing or unusable default-model config never starts a new trial or checkout',async()=>{
  const {submit,requests,state,settings} = await fixture();
  state.newAccount = true;
  for (const [key, bad] of [['YOGI_MODEL_API_KEY','  '], ['YOGI_DEFAULT_MODEL','  '],
      ['YOGI_MODEL_BASE_URL','http://bad.example'], ['YOGI_MODEL_VISION','invalid']]) {
    const saved = settings[key];
    settings[key] = bad;
    for (const action of ['status','checkout','step']) {
      const response = await submit(action === 'step' ? {action,payload:sample} : {action});
      assert.equal(response.status,503);
      assert.equal(response.value.code,'setup');
    }
    settings[key] = saved;
  }
  assert.ok(requests.every(r => ['/auth/v1/user','/rest/v1/rpc/yogi_existing_access','/rest/v1/rpc/yogi_reserve_hosted_step'].includes(r.url.pathname)));
  assert.ok(requests.filter(r=>r.url.pathname.endsWith('/yogi_reserve_hosted_step')).every(r=>!r.body.p_trial_ready));
  assert.equal((await submit({action:'status'})).value.plan,'trial');
  assert.equal(requests.at(-1).url.pathname,'/rest/v1/rpc/yogi_access');
});

test('only the verified plan selects the hosted model, and a paid account can run independently of trial configuration',async()=>{
  const {submit,settings,state,requests}=await fixture();
  for (const plan of ['trial','pro']) {
    state.plan=plan;
    const expected=plan==='pro' ? settings.YOGI_PRO_MODEL : settings.YOGI_DEFAULT_MODEL;
    if(plan==='pro') delete settings.YOGI_DEFAULT_MODEL;
    assert.equal((await submit({action:'status'})).value.defaultModel,expected);
    const step=await submit({action:'step',payload:{...sample,plan:'pro',model:'arbitrary',apiKey:'personal'}});
    assert.equal(step.value.model,expected);
    const {body,opts}=requests.at(-1);
    assert.equal(body.model,expected);
    assert.equal(opts.headers.authorization,'Bearer test-model-credential');
    assert.ok(!JSON.stringify(body).includes('arbitrary'));
  }
  state.reservation={allowed:true};
  assert.equal((await submit({action:'step',payload:sample})).value.code,'setup');
  assert.equal(requests.filter(r=>r.url.hostname==='api.openai.com').length,2);
});

test('an unavailable or identical Pro model does not sell upgrades or fall back to a different model',async()=>{
  const {submit,settings,state,requests}=await fixture();
  for (const pro of [undefined,'  ',settings.YOGI_DEFAULT_MODEL]) {
    settings.YOGI_PRO_MODEL=pro;
    for (const plan of ['trial','expired','pro']) {
      state.plan=plan;
      const {value}=await submit({action:'status'});
      assert.equal(value.plan,plan);
      assert.equal(value.includedAI,true);
      assert.equal(value.defaultModel,plan==='trial' ? settings.YOGI_DEFAULT_MODEL : '');
      assert.equal(value.offer,null);
      assert.equal((await submit({action:'checkout'})).status,503);
    }
    assert.equal((await submit({action:'step',payload:sample})).status,503);
  }
  assert.ok(requests.every(r=>r.url.hostname==='project.example' && !r.url.pathname.endsWith('/yogi_checkout')));
});

test('operator-key and migration failures preserve Google sessions; transient errors do not expose upstream details',async()=>{
  const {submit,requests,state}=await fixture();
  state.authStatus=401; state.authHeaders={'sb-error-code':'UNAUTHORIZED_INVALID_API_KEY'};
  state.user={message:'upstream secret'};
  let response=await submit({action:'status'});
  assert.equal(response.status,503); assert.equal(response.value.code,'setup');
  assert.ok(!response.value.message.includes('upstream'));
  state.authStatus=502;
  assert.equal((await submit({action:'status'})).value.code,'network');
  state.authStatus=200; state.user={id:userId,identities:[{provider:'google'}]}; state.accessStatus=404;
  assert.equal((await submit({action:'status'})).value.code,'setup');
  state.accessStatus=200;
  assert.equal((await submit({action:'status'})).value.plan,'trial');

  state.modelResponse=()=>new Response(new ReadableStream({start(c){ c.error(new Error('private internals')); }}));
  response=await submit({action:'step',payload:sample});
  assert.equal(response.status,502); assert.equal(response.value.code,'network');
  assert.ok(!response.value.message.includes('private'));
  state.modelResponse=undefined; state.modelStatus=429;
  assert.equal((await submit({action:'step',payload:sample})).value.code,'limit');
  state.modelStatus=200;
  assert.equal((await submit({action:'step',payload:sample})).status,200);
  assert.equal(requests.filter(r=>r.url.hostname==='api.openai.com').length,3);
});

test('chunked body limit is enforced before checkout state or model quota changes',async()=>{
  const {handler,requests}=await fixture();
  const chunk = new Uint8Array(128*1024).fill(32); let writes=0;
  const stream=new ReadableStream({pull(controller){if (writes++<5) controller.enqueue(chunk); else controller.close();}});
  const result=await handler(new Request('https://project.example/functions/v1/yogi-api',{
    method:'POST',headers:{authorization:'Bearer user-jwt'},body:stream,duplex:'half',
  }));
  assert.equal(result.status,413); assert.ok(requests.every(r=>r.url.pathname==='/auth/v1/user'));
});
