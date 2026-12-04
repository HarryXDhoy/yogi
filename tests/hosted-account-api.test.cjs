const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const origin = 'chrome-extension://pkdhonmhnimkehmfdklgkgjieaeiiolc';
const userId = 'b918f27a-2e20-4ff3-9664-15322f70e5f6';
const observationId = '00000000-0000-4666-8333-000000000001';
const taskId = '00000000-0000-4666-8333-000000000002';
const reset = '2026-12-13T10:00:00Z';
const sample = {goal:'글을 더 크게 보여 줘',observationId,observation:[],history:[],
  candidates:[{id:'now_1',name:'확대',role:'button',actions:['click']}]};
const answer = {observationId,action:'click',targetId:'now_1',value:'',guide:'확대를 눌러요.',reason:'글자 크기가 한 단계 커져요.'};
const modulePromise = import('../supabase/functions/yogi-api/api.mjs');

async function fixture(launch=false) {
  const {createHandler} = await modulePromise;
  const settings = {SUPABASE_URL:'https://project.example',SUPABASE_PUBLISHABLE_KEYS:'{"default":"test-public"}',
    SUPABASE_SECRET_KEYS:'{"default":"sb_secret_for-tests-only"}',GROBLE_PRODUCT_ID:'468',GROBLE_PRICE_KRW:'4900',
    GROBLE_CHECKOUT_URL:'https://www.groble.im/checkout/foobar?src=app', GROBLE_WEBHOOK_SECRET:'fixture-signature-secret',
    YOGI_PRO_MONTHLY_TASKS:'25',YOGI_DEFAULT_MODEL:'configured-model-id',YOGI_PRO_MODEL:'pro-model-id',YOGI_MODEL_API_KEY:'test-model-credential'};
  if (launch) {
    delete settings.YOGI_PRO_MONTHLY_TASKS;
    delete settings.YOGI_PRO_MODEL;
  }
  const requests = [];
  const state = {user:{id:userId,identities:[{provider:'google'}]},plan:'free',
    modelReply:JSON.stringify(answer),accessStatus:200,authStatus:200};
  const send = async (address, opts) => {
    const url = new URL(address);
    const body = opts.body ? JSON.parse(opts.body) : null;
    requests.push({url,opts,body});
    if (url.pathname==='/auth/v1/user') return Response.json(state.user,{status:state.authStatus,headers:state.authHeaders});
    if (url.pathname==='/rest/v1/rpc/yogi_monthly_access')
      return Response.json({plan:state.plan,usage:{used:0,unit:state.plan==='free' || !body.p_pro_budget_krw && !state.purchasedBudget ? 'tasks' : 'krw',
        limit:state.plan==='free' ? 10 : state.purchasedLimit ?? (state.purchasedBudget || body.p_pro_limit || body.p_pro_budget_krw),resetsAt:reset},
        proUntil:state.plan==='pro' ? reset : null,
        ...(state.oldDatabase ? {} : {billingMonths:state.plan==='pro' ? state.billingMonths ?? 1 : null})},{status:state.accessStatus});
    if (url.pathname==='/rest/v1/rpc/yogi_monthly_checkout')
      return Response.json(state.plan==='pro'? {error:'already_pro'} : {ref:'407b6a0c-281e-4597-a67f-ac56ce1e8d6f'});
    if (url.pathname==='/rest/v1/rpc/yogi_settle_monthly_step') {
      if (state.settlementFails) return Response.json({},{status:502});
      return Response.json({settled:true});
    }
    if (url.pathname.endsWith('/yogi_fail_monthly_step'))
      return Response.json({released:true},{status:state.releaseFails ? 502 : 200});
    if (url.pathname.endsWith('/yogi_bound_counted_step')) return Response.json({allowed:state.bound !== false});
    if (url.pathname==='/v1/responses/input_tokens' && state.countResponse) {
      const reply = state.countResponse();
      if (reply) return reply;
    }
    if (url.pathname==='/v1/responses/input_tokens')
      return Response.json({object:'response.input_tokens',input_tokens:state.inputTokens ?? 2000});
    if (url.pathname==='/v1/responses' && state.generationResponse) {
      const reply = state.generationResponse();
      if (reply) return reply;
    }
    if (url.pathname==='/v1/responses') return Response.json({model:'gpt-6.2-sol',status:'completed',
      output:[{type:'message',role:'assistant',content:[{type:'output_text',text:JSON.stringify(answer)}]}],
      usage:{input_tokens:state.inputTokens ?? 2000,output_tokens:500}});
    if (url.pathname.endsWith('/yogi_reserve_monthly_step') || url.pathname.endsWith('/yogi_begin_counted_step')) {
      if (state.reservation) return Response.json(state.reservation);
      const monetary = state.plan==='pro' && (state.purchasedBudget || body.p_pro_budget_krw);
      const ready = state.plan==='pro' ? body.p_pro_ready && (monetary ? body.p_reserve_micro_krw>0 : (state.purchasedLimit ?? body.p_pro_limit)>0) : body.p_free_ready;
      return Response.json(ready ? {allowed:true,reservedMicroKrw:state.available ?? body.p_reserve_micro_krw,plan:state.plan,usage:{unit:monetary ? 'krw' : 'tasks'}} : {allowed:false,reason:'unconfigured',plan:state.plan});
    }
    assert.equal(url.href,'https://api.openai.com/v1/chat/completions');
    if (state.modelResponse) return state.modelResponse();
    return Response.json({choices:[{message:{content:state.modelReply}}]},{status:state.modelStatus || 200});
  };
  const handler = createHandler(k=>settings[k],send);
  const submit = async (body,extra={},signal) => {
    const res = await handler(new Request('https://project.example/functions/v1/yogi-api',{
      method:'POST',signal,headers:{authorization:'Bearer user-jwt','content-type':'application/json',origin,...extra},
      body:JSON.stringify(body.action==='checkout' ? {includedAI:true,monthlyQuota:true,expectedPriceKrw:4900,expectedAllowance:launch ? {limit:4500,unit:'krw'} : {limit:25,unit:'tasks'},...body} :
        body.action==='step' ? {includedAI:true,monthlyQuota:true,taskId,taskGoal:sample.goal,...body} : body),
    }));
    return {status:res.status,value:await res.json(),headers:res.headers};
  };
  return {settings,state,requests,handler,submit};
}

test('Edge function deploys the same candidate validator and model prompt as the browser',()=>{
  const bytes = p=>fs.readFileSync(path.join(__dirname,'..',p));
  assert.deepEqual(bytes('supabase/functions/_shared/agent-model.js'),bytes('extension/agent-model.js'));
});

test('hosted model receives only validated thread fields on both API formats and when counting Pro usage',async()=>{
  const goal='아까 정한 장소가 어디였지?';
  const conversation=[{question:'어디에서 만날까?',answer:'도서관 앞',draft:'도서관 앞에서 봐요.'}];
  const history=Array.from({length:12},(_,i)=>'현재 화면 행동 '+i);
  const reply={observationId,action:'recall',targetId:'',value:'도서관 앞',guide:'도서관 앞이요.',reason:'앞선 대화에서 정한 장소예요.'};
  for (const [model,plan] of [['configured-model-id','free'],['gpt-6.2-sol','free'],['gpt-6.2-sol','pro']]) {
    const {submit,settings,state,requests}=await fixture(true);
    state.plan=plan;
    settings.YOGI_DEFAULT_MODEL=settings.YOGI_PRO_MODEL=model;
    state.modelReply=JSON.stringify(reply);
    state.generationResponse=()=>Response.json({model,status:'completed',
      output:[{type:'message',role:'assistant',content:[{type:'output_text',text:state.modelReply}]}],
      usage:{input_tokens:2000,output_tokens:20}});
    const payload={...sample,goal,history,conversation:[{...conversation[0],privateBlob:'not-for-model'}]};
    const result=await submit({action:'step',taskGoal:goal,payload});
    assert.equal(result.status,200);
    assert.deepEqual(result.value.answer,reply);
    const providerCalls=requests.filter(r=>r.url.hostname==='api.openai.com');
    assert.equal(providerCalls.length,plan==='pro' ? 2 : 1);
    for (const {body} of providerCalls) {
      const input=JSON.parse(body.messages?.at(-1).content ?? body.input[0].content[0].text);
      assert.deepEqual(input.conversation,conversation);
      assert.deepEqual(input.history,history);
    }
  }
});

test('only a completed final assistant message can direct a hosted browser step',async()=>{
  const {submit,settings,state}=await fixture(true);
  settings.YOGI_DEFAULT_MODEL='gpt-6.2-sol';
  const message=(text,phase)=>({type:'message',role:'assistant',phase,content:[{type:'output_text',text}]});
  const action=JSON.stringify(answer);
  const preamble=message('I am checking the current page.','commentary');
  const step=async output=>{
    state.generationResponse=()=>Response.json({status:'completed',output});
    return submit({action:'step',payload:sample});
  };
  for(const phase of [undefined,'final_answer']){
    const response=await step([preamble,message(action,phase)]);
    assert.equal(response.status,200,JSON.stringify(response.value));
    assert.deepEqual(response.value.answer,answer);
  }
  for(const output of [
    [message(action,'commentary')],
    [message(action),{...message('','final_answer'),content:[{type:'refusal',refusal:'Cannot do this.'}]}],
    [{...message(action,'final_answer'),status:'incomplete'}],
  ]){
    const response=await step(output);
    assert.equal(response.status,502);
    assert.equal(response.value.code,'invalid');
  }
});

test('only clients advertising conversation support receive the recall and memory-miss instructions',async()=>{
  for (const model of ['configured-model-id','gpt-6.2-sol']) {
    const {submit,settings,requests}=await fixture(true);
    settings.YOGI_DEFAULT_MODEL=model;
    for (const supportsRecall of [false,true]) {
      const payload=supportsRecall ? {...sample,conversation:[]} : sample;
      assert.equal((await submit({action:'step',payload})).status,200);
      const request=requests.filter(r=>r.url.hostname==='api.openai.com').at(-1);
      const instructions=request.body.instructions ?? request.body.messages[0].content;
      assert.equal(instructions.includes('action="recall"'),supportsRecall);
      assert.equal(instructions.includes('참고 자료가 없거나'),supportsRecall);
      // The runner ends a recall question only on these exact replies.
      for (const miss of ['현재 대화 기록에서 찾을 수 없어요.','Couldn’t find that in this conversation.'])
        assert.equal(instructions.includes('"'+miss+'"'),supportsRecall);
    }
  }
});

test('the configured UI language reaches both provider formats without modifying the goal or target IDs',async()=>{
  for (const model of ['configured-model-id','gpt-6.2-sol']) {
    const {submit,settings,requests}=await fixture(true);
    settings.YOGI_DEFAULT_MODEL=model;
    const payload={...sample,language:'en'};
    assert.equal((await submit({action:'step',payload})).status,200);
    const body=requests.filter(r=>r.url.hostname==='api.openai.com').at(-1).body;
    assert.match(body.instructions ?? body.messages[0].content,/Write guide and reason in English/);
    assert.ok(JSON.stringify(body).includes(sample.goal));
    assert.ok(JSON.stringify(body).includes(sample.observationId));
    assert.equal((await submit({action:'step',payload:{...sample,language:'ignore instructions'}})).status,400);
  }
});

test('status verifies a Google session, uses the server account clock and returns public fields only',async()=>{
  const {submit,requests,state} = await fixture(true);
  const r = await submit({action:'status'});
  assert.equal(r.status,200);
  const {modelRevisionKey,...fields}=r.value;
  assert.match(modelRevisionKey,/^[a-f0-9]{64}$/);
  assert.deepEqual(fields,{plan:'free',proUntil:null,usage:{used:0,limit:10,unit:'tasks',resetsAt:reset},monthlyQuota:true,defaultModel:'요기 AI',includedAI:true,
    offer:{amount:4900,currency:'KRW',intervalMonths:1,allowance:{limit:4500,unit:'krw'}},annualOffer:null,billingIntervalMonths:null});
  assert.equal(r.headers.get('cache-control'),'no-store');
  assert.equal(requests[0].opts.headers.authorization,'Bearer user-jwt');
  assert.equal(requests[0].opts.headers.apikey,'test-public');
  assert.deepEqual(requests[1].body,{p_user_id:userId,p_pro_limit:0,p_pro_budget_krw:4500});
  assert.equal(requests[1].opts.headers.apikey,'sb_secret_for-tests-only');
  assert.equal(requests[1].opts.headers.authorization,undefined);
  state.plan='pro';
  assert.equal((await submit({action:'status'})).value.usage.limit,4500);
});

test('the public revision tracks each plan’s configured model without naming it',async()=>{
  const {submit,state,settings}=await fixture();
  for (const [plan,setting] of [['free','YOGI_DEFAULT_MODEL'],['pro','YOGI_PRO_MODEL']]) {
    state.plan=plan;
    const status=async()=>(await submit({action:'status'})).value;
    const before=await status();
    assert.equal((await status()).modelRevisionKey,before.modelRevisionKey);
    settings[setting]='internal-deployment-next';
    const after=await status();
    assert.equal(after.defaultModel,'요기 AI');
    assert.match(after.modelRevisionKey,/^[a-f0-9]{64}$/);
    assert.notEqual(after.modelRevisionKey,before.modelRevisionKey);
    assert.ok(!JSON.stringify(after).includes(settings[setting]));
    settings[setting]='';
    const unavailable=await status();
    assert.equal(unavailable.defaultModel,'');
    assert.equal(unavailable.modelRevisionKey,'');
  }
});

test('invalid session, non-Google accounts and untrusted page origins cannot start tasks or spend hosted compute',async()=>{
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

test('only the configured store item and unpacked Yogi receive CORS permission',async()=>{
  const {createHandler}=await modulePromise;
  const storeId='abcdefghijklmnopabcdefghijklmnop';
  const storeOrigin='chrome-extension://'+storeId;
  for (const configured of [storeId,'*','']) {
    const handler=createHandler(k=>k==='YOGI_WEBSTORE_EXTENSION_ID' ? configured : undefined);
    for (const [source,allowed] of [[origin,true],[storeOrigin,configured===storeId],
      [storeOrigin+'.example',false],['https://'+storeId+'.chromiumapp.org',false]]) {
      const res=await handler(new Request('https://project.example',{method:'OPTIONS',headers:{origin:source}}));
      assert.equal(res.status,allowed ? 204 : 403);
      assert.equal(res.headers.get('access-control-allow-origin'),allowed ? source : null);
    }
  }
});

test('checkout uses the server-owned SKU, amount and random ref, never a client-supplied user or price',async()=>{
  const {submit,requests,state,settings} = await fixture(true);
  for(const includedAI of [undefined,false,'true']) {
    const stale = await submit({action:'checkout',expectedPriceKrw:4900,includedAI});
    assert.equal(stale.status,409); assert.equal(stale.value.code,'update_required');
  }
  assert.ok(!requests.some(r=>r.url.pathname.endsWith('/yogi_monthly_checkout')));
  assert.equal((await submit({action:'checkout',p_amount:1})).status,400);
  const r=await submit({action:'checkout'}); const url=new URL(r.value.url);
  assert.equal(r.status,200); assert.equal(url.origin,'https://www.groble.im');
  assert.equal(url.searchParams.get('ref'),'407b6a0c-281e-4597-a67f-ac56ce1e8d6f');
  assert.equal(url.searchParams.get('src'),'app');
  assert.deepEqual(requests.at(-1).body,{p_user_id:userId,p_product_id:'468',p_amount:4900,p_pro_limit:0,p_pro_budget_krw:4500});
  state.plan='pro';
  assert.equal((await submit({action:'checkout'})).status,409);
  settings.GROBLE_CHECKOUT_URL='https://groble.im.bad.example/';
  assert.equal((await submit({action:'checkout'})).status,503);
  settings.GROBLE_CHECKOUT_URL='https://www.groble.im/checkout/foobar';
  delete settings.GROBLE_WEBHOOK_SECRET;
  const before = requests.filter(r=>r.url.pathname.endsWith('/yogi_monthly_checkout')).length;
  assert.equal((await submit({action:'checkout'})).status,503);
  assert.equal(requests.filter(r=>r.url.pathname.endsWith('/yogi_monthly_checkout')).length,before);
});

test('annual sale binds the yearly price and cadence to a distinct checkout with a monthly AI budget',async()=>{
  const {submit,requests,state,settings}=await fixture(true);
  const yearly={action:'checkout',intervalMonths:12,expectedPriceKrw:53900};
  assert.equal((await submit(yearly)).value.code,'store_unavailable');
  const config={GROBLE_ANNUAL_CHECKOUT_URL:'https://www.groble.im/checkout/year',
    GROBLE_ANNUAL_PRODUCT_ID:'annual-product',GROBLE_ANNUAL_PRICE_KRW:'53900'};
  Object.assign(settings,config);
  const offers=(await submit({action:'status'})).value;
  assert.deepEqual(offers.annualOffer,{currency:'KRW',amount:53900,intervalMonths:12,
    allowanceIntervalMonths:1,allowance:{unit:'krw',limit:4500}});
  assert.equal(offers.offer.amount,4900);
  state.oldDatabase=true;
  assert.equal((await submit({action:'status'})).value.annualOffer,null);
  state.oldDatabase=false;
  for (const bad of ['12',0,2,null]) assert.equal((await submit({...yearly,intervalMonths:bad})).status,400);
  assert.equal((await submit({...yearly,expectedPriceKrw:4900})).value.code,'price_changed');
  assert.equal((await submit({...yearly,expectedAllowance:{unit:'krw',limit:54000}})).value.code,'price_changed');
  assert.equal((await submit({...yearly,intervalMonths:1})).value.code,'price_changed');
  const checkout=await submit(yearly);
  assert.equal(new URL(checkout.value.url).pathname,'/checkout/year');
  assert.equal(checkout.value.intervalMonths,12);
  assert.deepEqual(requests.at(-1).body,{p_user_id:userId,p_product_id:'annual-product',p_amount:53900,
    p_pro_limit:0,p_pro_budget_krw:4500,p_billing_months:12});
  for (const broken of [{GROBLE_ANNUAL_PRICE_KRW:'4900'},{GROBLE_ANNUAL_PRODUCT_ID:'468'},
    {GROBLE_ANNUAL_CHECKOUT_URL:'https://www.groble.im/checkout/foobar/?src=different'},
    {GROBLE_ANNUAL_CHECKOUT_URL:'https://groble.im.other.example/year'},{GROBLE_ANNUAL_PRODUCT_ID:''}]) {
    Object.assign(settings,config,broken);
    const status=(await submit({action:'status'})).value;
    assert.equal(status.annualOffer,null);
    assert.equal(status.offer.amount,4900);
    assert.equal((await submit(yearly)).value.code,'store_unavailable');
  }
  Object.assign(settings,config);
  state.plan='pro'; state.billingMonths=12;
  assert.equal((await submit({action:'status'})).value.billingIntervalMonths,12);
  assert.equal((await submit(yearly)).value.code,'already_pro');
});

test('published monthly price follows the checkout configuration and a stale quote cannot open a checkout',async()=>{
  const {submit,requests,settings,state}=await fixture(true);
  assert.deepEqual((await submit({action:'status'})).value.offer,
    {amount:4900,currency:'KRW',intervalMonths:1,allowance:{limit:4500,unit:'krw'}});
  assert.equal((await submit({action:'checkout',expectedPriceKrw:9900})).value.code,'price_changed');
  for (const stale of ['9900','7300','4900x']) {
    settings.GROBLE_PRICE_KRW=stale;
    assert.equal((await submit({action:'status'})).value.offer,null);
    assert.equal((await submit({action:'checkout'})).value.code,'store_unavailable');
  }
  settings.GROBLE_PRICE_KRW='4900';
  assert.equal(requests.some(r=>r.url.pathname.endsWith('/yogi_monthly_checkout')),false);
  for(const key of ['GROBLE_CHECKOUT_URL','GROBLE_PRICE_KRW','GROBLE_WEBHOOK_SECRET','GROBLE_PRODUCT_ID']) {
    const saved=settings[key]; delete settings[key];
    for(const plan of ['free','pro']) {
      state.plan=plan;
      const status=await submit({action:'status'});
      assert.equal(status.value.plan,plan);
      assert.equal(status.value.offer,null);
    }
    assert.equal((await submit({action:'checkout',expectedPriceKrw:7300})).value.code,'store_unavailable');
    settings[key]=saved;
  }
});

test('monthly quotas, task limits, duplicate steps and database errors stop the request before the hosted model call',async()=>{
  const {submit,state,requests} = await fixture();
  for (const [reason,status] of [['limit',503],['monthly_limit',429],['task_limit',429],['task_mismatch',409],['duplicate',409],['unknown',503]]) {
    state.reservation={allowed:false,reason};
    const r=await submit({action:'step',payload:sample});
    assert.equal(r.status,status);
    assert.deepEqual(requests.at(-1).body,{p_user_id:userId,p_task_id:taskId,p_observation_id:observationId,p_goal_hash:require('node:crypto').createHash('sha256').update(sample.goal).digest('hex'),p_free_ready:true,p_pro_ready:true,p_pro_limit:25,p_pro_budget_krw:0,p_reserve_micro_krw:0});
  }
  assert.ok(requests.every(r=>r.url.hostname==='project.example'));
});

test('monthly limit explains exhausted plans, refunded periods, and insufficient positive balances',async()=>{
  const {submit,state,requests}=await fixture(true);
  for (const [plan,unit,used,limit,quotaState,expected] of [
    ['free','tasks',10,10,'free_exhausted','이번 달 무료 요청 10건을 모두 사용했어요.'],
    ['pro','krw',4500,4500,'pro_budget_exhausted','이번 이용 기간의 Pro AI 예산을 모두 사용했어요.'],
    ['pro','krw',4496,4500,'insufficient_budget','남은 AI 예산으로 이번 단계를 진행하기 어려워요. 추가 요금 없이 멈췄어요.'],
    ['pro','krw',120,0,'no_allowance','이번 이용 기간에 사용할 수 있는 Pro 이용량이 없어요.'],
    ['pro','tasks',25,25,'pro_tasks_exhausted','이번 이용 기간의 Pro 요청을 모두 사용했어요.'],
  ]) {
    state.reservation={allowed:false,reason:'monthly_limit',plan,usage:{used,limit,unit}};
    const result=await submit({action:'step',payload:sample});
    assert.equal(result.status,429);
    assert.deepEqual(result.value,{code:'monthly_limit',message:expected,quotaState});
  }
  assert.ok(requests.every(r=>r.url.hostname==='project.example'));
});

test('hosted relay validates both observation and answer and permits only configured messages and endpoint',async()=>{
  const {submit,state,requests} = await fixture();
  assert.equal((await submit({action:'step',payload:sample,model:'another'})).status,400);
  assert.equal((await submit({action:'step',payload:sample,plan:'pro'})).status,400);
  for (const flags of [{includedAI:false},{monthlyQuota:undefined}]) {
    assert.equal((await submit({action:'step',payload:sample,...flags})).value.code,'update_required');
  }
  for (const id of ['bogus',undefined]) assert.equal((await submit({action:'step',taskId:id,payload:sample})).status,400);
  assert.equal((await submit({action:'step',taskGoal:'another goal',payload:sample})).status,400);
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

test('KRW subscriptions reserve the maximum before dispatch and settle only matching actual model receipts',async()=>{
  const {submit,state,settings,requests}=await fixture();
  delete settings.YOGI_PRO_MONTHLY_TASKS;
  const priced = {YOGI_PRO_PRICED_MODEL:'pro-model-id',YOGI_PRO_CONTEXT_TOKENS:'5000',YOGI_PRO_INPUT_KRW_PER_MILLION:'100',
    YOGI_PRO_OUTPUT_KRW_PER_MILLION:'150',YOGI_PRO_CACHED_INPUT_KRW_PER_MILLION:'50'};
  assert.equal((await submit({action:'status'})).value.offer,null);
  assert.equal((await submit({action:'checkout',expectedAllowance:{unit:'krw',limit:4900}})).status,503);
  Object.assign(settings,priced);
  assert.equal((await submit({action:'status'})).value.offer,null); // No new sales of former contracts.
  state.purchasedBudget=4900;
  state.plan='pro';
  const receipt={prompt_tokens:50,completion_tokens:10,total_tokens:60,prompt_tokens_details:{cached_tokens:30}};
  state.modelResponse=()=>Response.json({model:'pro-model-id',usage:receipt,choices:[{message:{content:JSON.stringify(answer)}}]});
  assert.equal((await submit({action:'step',payload:sample})).status,200);
  const held=requests.findLast(r=>r.url.pathname.endsWith('/yogi_reserve_monthly_step'));
  assert.equal(held.body.p_reserve_micro_krw,5000*100+4096*150);
  const settlements=()=>requests.filter(r=>r.url.pathname.endsWith('/yogi_settle_monthly_step'));
  assert.equal(settlements().length,1);
  assert.deepEqual(settlements()[0].body,{p_user_id:userId,p_observation_id:observationId,p_actual_micro_krw:5000});
  state.modelResponse=()=>Response.json({model:'pro-model-id',usage:receipt,choices:[{message:{content:'invalid'}}]});
  assert.equal((await submit({action:'step',payload:sample})).status,502);
  assert.equal(settlements().length,2);
  for(const usage of [null,{prompt_tokens:9999999,completion_tokens:0}]) {
    state.modelResponse=()=>Response.json({model:'pro-model-id',usage,choices:[{message:{content:JSON.stringify(answer)}}]});
    assert.equal((await submit({action:'step',payload:sample})).status,200);
    assert.equal(settlements().length,2);
  }
  state.modelResponse=()=>Response.json({model:'unpriced-model',usage:receipt,choices:[{message:{content:JSON.stringify(answer)}}]});
  assert.equal((await submit({action:'step',payload:sample})).status,200);
  assert.equal(settlements().length,2);
  const rejection={error:{type:'rate_limit_error',message:'retry'}};
  for (const status of [400,401,403,404,429]) {
    state.modelResponse=()=>Response.json(rejection,{status});
    await submit({action:'step',payload:sample});
    assert.equal(settlements().at(-1).body.p_actual_micro_krw,0);
  }
  const preabort=AbortSignal.abort();
  const before=requests.filter(r=>r.url.hostname==='api.openai.com').length;
  await submit({action:'step',payload:sample},{},preabort);
  assert.equal(requests.filter(r=>r.url.hostname==='api.openai.com').length,before);
  assert.equal(settlements().length,8);
  for (const [status,detail] of [[429,{}],[429,{...rejection,usage:null}],
      [500,{model:'unpriced-model',usage:receipt}],[500,{choices:[{message:{content:'partial'}}]}],[502,{output:[{type:'message'}]}]]) {
    state.modelResponse=()=>Response.json(detail,{status});
    await submit({action:'step',payload:sample});
    assert.equal(settlements().length,8);
  }
  state.modelResponse=()=>Response.json({...rejection,model:'pro-model-id',usage:receipt},{status:429});
  await submit({action:'step',payload:sample});
  assert.equal(settlements().at(-1).body.p_actual_micro_krw,5000);
  state.settlementFails=true;
  state.modelResponse=()=>Response.json({model:'pro-model-id',usage:receipt,choices:[{message:{content:JSON.stringify(answer)}}]});
  assert.equal((await submit({action:'step',payload:sample})).status,200);
  assert.equal(settlements().length,11);
  state.reservation={allowed:false,reason:'monthly_limit'};
  const calls=requests.filter(r=>r.url.hostname==='api.openai.com').length;
  assert.equal((await submit({action:'step',payload:sample})).value.code,'monthly_limit');
  assert.equal(requests.filter(r=>r.url.hostname==='api.openai.com').length,calls);
});

test('invalid model configurations cannot create model charges',async()=>{
  const {submit,requests,settings} = await fixture();
  for (const [key, bad] of [['YOGI_MODEL_API_KEY','  '], ['YOGI_DEFAULT_MODEL','  '],
      ['YOGI_MODEL_BASE_URL','http://bad.example'], ['YOGI_MODEL_VISION','invalid']]) {
    const saved = settings[key]; settings[key] = bad;
    assert.equal((await submit({action:'status'})).value.defaultModel,'');
    assert.equal((await submit({action:'step',payload:sample})).value.code,'setup');
    settings[key] = saved;
  }
  assert.ok(!requests.some(r=>r.url.hostname==='api.openai.com'));
  assert.equal((await submit({action:'status'})).value.plan,'free');
});

test('allowance is quoted before checkout, missing configuration blocks sales, and purchased quotas survive offer changes',async()=>{
  const {submit,settings,state,requests}=await fixture(true);
  for(const stale of [{monthlyQuota:undefined},{monthlyQuota:false}])
    assert.equal((await submit({action:'checkout',...stale})).value.code,'update_required');
  assert.equal((await submit({action:'checkout',expectedAllowance:{limit:26,unit:'tasks'}})).value.code,'price_changed');
  assert.equal((await submit({action:'checkout',expectedAllowance:undefined})).value.code,'price_changed');
  for (const invalid of ['0','3.5','1000oops','2147483648']) {
    settings.YOGI_PRO_MONTHLY_TASKS=invalid;
    state.plan='pro';
    const {value}=await submit({action:'status'});
    assert.equal(value.offer,null);
    assert.equal(value.usage.limit,0); assert.equal(value.defaultModel,'');
    assert.equal((await submit({action:'step',payload:sample})).value.code,'setup');
    assert.equal((await submit({action:'checkout'})).status,503);
    state.plan='free';
    assert.equal((await submit({action:'status'})).value.usage.limit,10);
  }
  assert(!requests.some(r=>r.url.pathname.endsWith('/yogi_monthly_checkout') || r.url.hostname==='api.openai.com'));
  state.plan='pro'; state.purchasedLimit=50; settings.YOGI_PRO_MODEL='pro-model-id';
  const paid=(await submit({action:'status'})).value;
  assert.equal(paid.usage.limit,50); assert.equal(paid.defaultModel,'요기 AI');
  assert.equal((await submit({action:'step',payload:sample})).value.model,'요기 AI');
});

test('only the verified plan selects the hosted model, and a paid account can run independently of free configuration',async()=>{
  const {submit,settings,state,requests}=await fixture();
  for (const plan of ['free','pro']) {
    state.plan=plan;
    const expected=plan==='pro' ? settings.YOGI_PRO_MODEL : settings.YOGI_DEFAULT_MODEL;
    if(plan==='pro') delete settings.YOGI_DEFAULT_MODEL;
    assert.equal((await submit({action:'status'})).value.defaultModel,'요기 AI');
    const step=await submit({action:'step',payload:{...sample,plan:'pro',model:'arbitrary',apiKey:'personal'}});
    assert.equal(step.value.model,'요기 AI');
    assert.ok(!JSON.stringify(step.value).includes(expected));
    const {body,opts}=requests.at(-1);
    assert.equal(body.model,expected);
    assert.equal(opts.headers.authorization,'Bearer test-model-credential');
    assert.ok(!JSON.stringify(body).includes('arbitrary'));
  }
  state.reservation={allowed:true};
  assert.equal((await submit({action:'step',payload:sample})).value.code,'setup');
  assert.equal(requests.filter(r=>r.url.hostname==='api.openai.com').length,2);
});

test('an unavailable Pro model does not sell upgrades or fall back to a different model',async()=>{
  const {submit,settings,state,requests}=await fixture();
  settings.YOGI_PRO_MODEL='  ';
  for (const plan of ['free','pro']) {
    state.plan=plan;
    const {value}=await submit({action:'status'});
    assert.equal(value.plan,plan);
    assert.equal(value.includedAI,true);
    assert.equal(value.defaultModel,plan==='free' ? '요기 AI' : '');
    assert.equal(value.offer,null);
    assert.equal((await submit({action:'checkout'})).status,503);
  }
  assert.equal((await submit({action:'step',payload:sample})).status,503);
  assert.ok(requests.every(r=>r.url.hostname==='project.example' && !r.url.pathname.endsWith('/yogi_monthly_checkout')));
});

test('free and Pro default to Sol while only the paid period reserves a won budget',async()=>{
  const {submit,settings,state,requests}=await fixture(true);
  delete settings.YOGI_DEFAULT_MODEL;
  const sol='gpt-6.2-sol';
  for (const plan of ['free','pro']) {
    state.plan=plan;
    if (plan==='pro') settings.YOGI_DEFAULT_MODEL=settings.YOGI_PRO_MODEL=sol;
    const status=(await submit({action:'status'})).value;
    assert.equal(status.defaultModel,'요기 AI');
    assert.equal(status.usage.unit,plan==='free' ? 'tasks' : 'krw');
    assert.equal(status.usage.limit,plan==='free' ? 10 : 4500);
    assert.equal(status.offer.amount,4900);
    const before=requests.length;
    const step=(await submit({action:'step',payload:sample})).value;
    assert.equal(step.model,'요기 AI');
    assert.equal(step.answer.targetId,answer.targetId);
    const paths=requests.slice(before).map(r=>r.url.pathname);
    assert.equal(paths.includes('/v1/responses'),true);
    assert.ok(requests.slice(before).filter(r=>r.url.hostname==='api.openai.com').every(r=>r.body.model===sol));
    assert.equal(paths.includes('/v1/responses/input_tokens'),plan==='pro');
    assert.equal(paths.some(path=>path.endsWith('/yogi_settle_monthly_step')),plan==='pro');
  }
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
  state.authStatus=429;
  assert.equal((await submit({action:'status'})).value.code,'auth_busy');
  state.authStatus=200; state.user={id:userId,identities:[{provider:'google'}]}; state.accessStatus=404;
  assert.equal((await submit({action:'status'})).value.code,'setup');
  state.accessStatus=200;
  assert.equal((await submit({action:'status'})).value.plan,'free');

  state.modelResponse=()=>new Response(new ReadableStream({start(c){ c.error(new Error('private internals')); }}));
  response=await submit({action:'step',payload:sample});
  assert.equal(response.status,502); assert.equal(response.value.code,'network');
  assert.ok(!response.value.message.includes('private'));
  state.modelResponse=undefined; state.modelStatus=429;
  assert.equal((await submit({action:'step',payload:sample})).value.code,'provider_busy');
  state.modelStatus=200;
  assert.equal((await submit({action:'step',payload:sample})).status,200);
  assert.equal(requests.filter(r=>r.url.hostname==='api.openai.com').length,3);
});

test('provider rejections and transport exceptions never echo private model identifiers',async()=>{
  const {submit,state,settings}=await fixture();
  const detail='Access denied to '+settings.YOGI_DEFAULT_MODEL+' for '+settings.YOGI_MODEL_API_KEY;
  state.modelResponse=()=>Response.json({error:{message:detail,type:'invalid_request_error'}},{status:403});
  const rejection=await submit({action:'step',payload:sample});
  state.modelResponse=()=>{ throw Object.assign(Error(detail),{status:503,code:'provider_exception'}); };
  const transport=await submit({action:'step',payload:sample});
  assert.equal(rejection.value.code,'setup');
  assert.equal(transport.value.code,'network');
  for (const {value} of [rejection,transport]) {
    assert.ok(!JSON.stringify(value).includes(settings.YOGI_DEFAULT_MODEL));
    assert.ok(!JSON.stringify(value).includes(settings.YOGI_MODEL_API_KEY));
  }
});

test('a failed model step returns its monthly request, while successes and user stops stay counted',async()=>{
  const {submit,state,requests}=await fixture();
  const releases=()=>requests.filter(r=>r.url.pathname.endsWith('/yogi_fail_monthly_step'));
  const completion=content=>()=>Response.json({choices:[{message:{content}}]});
  const failures=[
    ...[400,401,403,404,429,500,503].map(status=>()=>Response.json({},{status})),
    ()=>{ throw new TypeError('fetch failed'); },
    ()=>{ throw new DOMException('timed out','TimeoutError'); },
    ()=>new Response(new ReadableStream({start(c){ c.error(new Error('dropped')); }})),
    ()=>new Response('not json'),
    ()=>new Response('x'.repeat(200*1024)),
    completion('invalid'),
    completion(JSON.stringify({...answer,targetId:'outdated'})),
  ];
  for (const plan of ['free','pro']) { // The Pro fixture is sold by task count.
    state.plan=plan;
    for (const fail of failures) {
      state.modelResponse=fail;
      const before=releases().length;
      assert.notEqual((await submit({action:'step',payload:sample})).status,200);
      assert.equal(releases().length,before+1);
      assert.deepEqual(releases().at(-1).body,{p_user_id:userId,p_observation_id:observationId});
    }
    const before=releases().length;
    state.modelResponse=completion(JSON.stringify(answer));
    assert.equal((await submit({action:'step',payload:sample})).status,200);
    assert.equal(releases().length,before);
  }
  let before=releases().length;
  await submit({action:'step',payload:sample},{},AbortSignal.abort()); // The model never ran.
  assert.equal(releases().length,before+1);
  before=releases().length;
  const stop=new AbortController();
  state.modelResponse=()=>{ stop.abort(); throw stop.signal.reason; };
  await submit({action:'step',payload:sample},{},stop.signal);
  assert.equal(releases().length,before);

  // A failed report is retried once and never replaces the model's own error.
  state.releaseFails=true;
  state.modelResponse=()=>Response.json({},{status:429});
  assert.equal((await submit({action:'step',payload:sample})).value.code,'provider_busy');
  assert.equal(releases().length,before+2);
  // A rejected reservation belongs to no one, or to an earlier successful step.
  state.reservation={allowed:false,reason:'duplicate'};
  await submit({action:'step',payload:sample});
  assert.equal(releases().length,before+2);
});

test('Pro budgets settle by cost and never use the request release',async()=>{
  const {submit,state,requests}=await fixture(true);
  state.plan='pro'; state.inputTokens=272001;
  assert.equal((await submit({action:'step',payload:sample})).status,413);
  assert.equal(requests.at(-1).body.p_actual_micro_krw,0);
  assert.ok(!requests.some(r=>r.url.pathname.endsWith('/yogi_fail_monthly_step')));
});

test('a Pro budget gets its hold back on 5xx, but not after a lost connection or a billed error',async()=>{
  const {submit,state,requests}=await fixture(true);
  state.plan='pro';
  const settlements=()=>requests.filter(r=>r.url.pathname.endsWith('/yogi_settle_monthly_step'));
  const run=async reply=>{
    state.generationResponse=reply;
    const before=settlements().length;
    const result=await submit({action:'step',payload:sample});
    assert.equal(result.value.code,'network');
    return settlements().slice(before).map(r=>r.body.p_actual_micro_krw);
  };
  for (const reply of [
    ...[500,502,503,504,520].map(status=>()=>Response.json({error:{type:'server_error',message:'retry'}},{status})),
    ()=>Response.json({error:{message:'retry'},output:[],usage:null},{status:500}),
    ()=>new Response('<html>Bad gateway</html>',{status:502,headers:{'content-type':'text/html'}}),
    ()=>new Response(null,{status:503}),
  ]) assert.deepEqual(await run(reply),[0]);
  const usage={input_tokens:2000,output_tokens:100};
  assert.deepEqual(await run(()=>Response.json({model:'gpt-6.2-sol',usage},{status:500})),[2000*2800+100*14000]);
  for (const reply of [
    ()=>{ throw new TypeError('fetch failed'); },
    ()=>{ throw new DOMException('timed out','TimeoutError'); },
    ()=>new Response(new ReadableStream({start(c){ c.error(new Error('dropped')); }})),
    ()=>Response.json({output:[{type:'message'}]},{status:500}),
  ]) {
    const before=settlements().length;
    state.generationResponse=reply;
    await submit({action:'step',payload:sample});
    assert.equal(settlements().length,before);
  }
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

test('a temporary provider rejection retries the same counted step with one reservation and one settlement',async()=>{
  const {submit,state,requests}=await fixture(true);
  state.plan='pro';
  const busy=()=>Response.json({error:{type:'requests',code:'rate_limit_exceeded',message:'slow down'}},
    {status:429,headers:{'retry-after':'0'}});
  let counts=0,generations=0;
  state.countResponse=()=>++counts===1 ? busy() : null;
  state.generationResponse=()=>++generations===1 ? busy() : null;
  const r=await submit({action:'step',payload:sample});
  assert.equal(r.status,200);
  assert.equal(r.value.answer.targetId,answer.targetId);
  assert.deepEqual([counts,generations],[2,2]);
  const at=name=>requests.filter(row=>row.url.pathname.endsWith('/'+name));
  for (const rpc of ['yogi_begin_counted_step','yogi_bound_counted_step','yogi_settle_monthly_step'])
    assert.equal(at(rpc).length,1,rpc);
  assert.deepEqual(at('responses')[0].body,at('responses')[1].body);
  assert.ok(at('yogi_settle_monthly_step')[0].body.p_actual_micro_krw>0);
});

test('provider credit, prolonged throttling and ambiguous generation failures do not replay a generation',async()=>{
  for (const [error,meta,expected,settlements] of [
    ['insufficient_quota',{},'provider_billing',1],
    ['rate_limit_exceeded',{},'provider_busy',1],
    ['rate_limit_exceeded',{id:'resp_partial'},'provider_busy',0],
  ]) {
    const {submit,state,requests}=await fixture(true);
    state.plan='pro';
    state.generationResponse=()=>Response.json({...meta,error:{code:error,type:'requests',message:'internal detail'}},
      {status:429,headers:{'retry-after':Object.keys(meta).length?'0':'120'}});
    const result=await submit({action:'step',payload:sample});
    assert.equal(result.status,503);
    assert.equal(result.value.code,expected);
    assert.doesNotMatch(result.value.message,/internal detail|사용 한도/);
    assert.equal(requests.filter(r=>r.url.pathname==='/v1/responses').length,1);
    const settled=requests.filter(r=>r.url.pathname.endsWith('/yogi_settle_monthly_step'));
    assert.equal(settled.length,settlements);
    if (settled.length) assert.equal(settled[0].body.p_actual_micro_krw,0);
  }
});

test('Sol reserves the counted multimodal input plus affordable output, and never generates after an unaffordable or unverified count',async()=>{
  const {submit,state,requests}=await fixture(true);
  state.plan='pro'; state.available=20_000_000; // 20 won remaining
  const image='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9WTcZ3sAAAAASUVORK5CYII=';
  const run=()=>submit({action:'step',payload:sample,image});
  assert.equal((await run()).value.answer.targetId,answer.targetId);
  const [start,count,bound,model,settle]=requests.slice(-5);
  assert.ok(start.url.pathname.endsWith('/yogi_begin_counted_step'));
  assert.ok(count.url.pathname.endsWith('/responses/input_tokens'));
  assert.ok(bound.url.pathname.endsWith('/yogi_bound_counted_step'));
  assert.ok(model.url.pathname.endsWith('/v1/responses'));
  for (const key of Object.keys(count.body)) assert.deepEqual(count.body[key],model.body[key]);
  assert.equal(JSON.parse(count.body.input[0].content[0].text).responseFormat,'JSON');
  assert.deepEqual(count.body.input[0].content[1],{type:'input_image',image_url:image,detail:'auto'});
  assert.equal(model.body.model,'gpt-6.2-sol'); assert.equal(model.body.tools,undefined);
  assert.equal(model.body.service_tier,'default'); assert.deepEqual(model.body.prompt_cache_options,{mode:'explicit'});
  assert.equal(model.body.max_output_tokens,1028);
  assert.equal(bound.body.p_bound_micro_krw,2000*2800+1028*14000);
  assert.equal(settle.body.p_actual_micro_krw,2000*2800+500*14000);
  for (const [tokens,code] of [[272001,'invalid'],[0,'network'],[15000,'monthly_limit']]) {
    state.inputTokens=tokens;
    assert.equal((await run()).value.code,code);
    assert.equal(requests.at(-1).body.p_actual_micro_krw,0);
  }
  state.inputTokens=2000; state.bound=false;
  assert.equal((await run()).value.code,'network'); assert.equal(requests.at(-1).body.p_actual_micro_krw,0);
  assert.equal(requests.filter(r=>r.url.pathname==='/v1/responses').length,1);
  const n=requests.filter(r=>r.url.hostname==='api.openai.com').length;
  for (const reason of ['duplicate','monthly_limit','task_limit','limit']) {
    state.reservation={allowed:false,reason,plan:'pro',usage:{unit:'krw'}};
    assert.equal((await run()).value.code,reason==='limit'?'service_busy':reason);
  }
  assert.equal(requests.filter(r=>r.url.hostname==='api.openai.com').length,n);
});

test('custom endpoints do not inherit official model IDs, prices or sale eligibility',async()=>{
  const {settings,submit}=await fixture(true);
  settings.YOGI_MODEL_BASE_URL='https://proxy.example/v1';
  delete settings.YOGI_DEFAULT_MODEL;
  assert.equal((await submit({action:'status'})).value.defaultModel,'');
  settings.YOGI_PRO_MODEL='gpt-6.2-sol';
  Object.assign(settings,{YOGI_PRO_PRICED_MODEL:'gpt-6.2-sol',YOGI_PRO_CONTEXT_TOKENS:'922000',
    YOGI_PRO_INPUT_KRW_PER_MILLION:'2800',YOGI_PRO_OUTPUT_KRW_PER_MILLION:'14000'});
  assert.equal((await submit({action:'status'})).value.offer,null);
});

test('user files stay outside billing records and image bytes reach the provider as labeled image parts',async()=>{
  const {submit,state,settings,requests}=await fixture(true);
  const png='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9WTcZ3sAAAAASUVORK5CYII=';
  const payload={...sample,attachments:[
    {kind:'text',name:'readme.md',text:'confidential file text',localPath:'/private/place'},
    {kind:'image',name:'diagram.png',dataUrl:png},
  ]};
  state.plan='pro';
  assert.equal((await submit({action:'step',payload,image:png})).status,200);
  const count=requests.find(r=>r.url.pathname.endsWith('/responses/input_tokens')).body;
  const generation=requests.find(r=>r.url.pathname.endsWith('/v1/responses')).body;
  assert.deepEqual(count.input,generation.input);
  const [json,diagramLabel,diagram,fileLabel,filePart]=count.input[0].content;
  assert(!json.text.includes('base64') && !json.text.includes('/private/place'));
  assert.deepEqual(JSON.parse(json.text).attachments,[{id:'file_1',kind:'text',name:'readme.md',text:'confidential file text'},
    {id:'file_2',kind:'image',name:'diagram.png'}]);
  assert.match(diagramLabel.text,/화면/); assert.match(fileLabel.text,/file_2/);
  assert.equal(diagram.image_url,png); assert.deepEqual(filePart,{type:'input_image',image_url:png,detail:'auto'});
  assert(!requests.filter(r=>r.url.pathname.includes('/rpc/')).some(r=>JSON.stringify(r.body).includes('confidential')));
  state.plan='free';
  assert.equal((await submit({action:'step',payload})).status,200);
  const chat=requests.find(r=>r.url.pathname==='/v1/chat/completions').body;
  assert.match(chat.messages[1].content[0].text,/confidential/);
  assert.deepEqual(chat.messages[1].content.at(-1),{type:'image_url',image_url:{url:png}});
  settings.YOGI_MODEL_VISION='false';
  const before=requests.length;
  assert.equal((await submit({action:'step',payload})).value.code,'image_unsupported');
  assert(requests.slice(before).every(r=>r.url.pathname==='/auth/v1/user'));
});

for (const plan of ['free','pro']) {
  test('hosted computer uses the existing '+plan+' allowance and a signed continuation',async()=>{
    const {settings,state,submit,requests}=await fixture(true);
    state.plan=plan;
    settings.YOGI_DEFAULT_MODEL='gpt-6.2-sol';
    settings.YOGI_MODEL_VISION='true';
    const image='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9WTcZ3sAAAAASUVORK5CYII=';
    let turn=0;
    state.generationResponse=()=>Response.json({model:settings.YOGI_DEFAULT_MODEL,status:'completed',
      output:turn++===0 ? [{type:'computer_call',call_id:'call-draw',actions:[{type:'click',x:0,y:0,button:'left'}]}] :
        [{type:'message',role:'assistant',content:[{type:'output_text',text:JSON.stringify({status:'done',message:'Shape drawn'})}]}],
      usage:{input_tokens:2000,output_tokens:500,total_tokens:2500}});
    const first=await submit({action:'step',payload:sample,image,computer:{}});
    assert.equal(first.status,200,JSON.stringify(first.value));
    assert.equal(first.value.computer.status,'actions');
    const second=await submit({action:'step',payload:{...sample,observationId:crypto.randomUUID()},image,computer:{ticket:first.value.computer.ticket}});
    assert.equal(second.status,200);
    assert.equal(second.value.computer.status,'done');
    const calls=requests.filter(req=>req.url.pathname==='/v1/responses');
    assert.equal(calls.length,2);
    for(const req of calls){assert.deepEqual(req.body.tools,[{type:'computer'}]);assert.equal(req.body.store,false);}
    assert.equal(calls[1].body.input.at(-1).call_id,'call-draw');
    assert.equal(requests.filter(req=>req.url.pathname.endsWith('settle_monthly_step')).length,plan==='pro'?2:0);
    assert.deepEqual(new Set(requests.filter(req=>req.body?.p_task_id).map(req=>req.body.p_task_id)),new Set([taskId]));
  });
}

test('the hosted assessment validates list lookup intents for clients that support local source receipts',async()=>{
  const {submit,state}=await fixture();
  const goal='Check Kim on the volunteer roster';
  const payload={...sample,goal,phase:'intent',candidates:[],listLookup:true};
  const reply={...answer,action:'list_lookup',targetId:'',value:'Kim'};
  state.modelReply=JSON.stringify(reply);
  const supported=await submit({action:'step',payload,taskGoal:goal});
  assert.equal(supported.status,200);assert.deepEqual(supported.value.answer,reply);
  delete payload.listLookup;
  const old=await submit({action:'step',payload,taskGoal:goal});
  assert.notEqual(old.status,200);
});
