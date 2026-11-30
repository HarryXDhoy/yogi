// From the repo root: deno test --node-modules-dir=none --no-lock --allow-read --allow-env supabase/tests/hosted-lifecycle.test.mjs
// Real Postgres (WASM), migrations, service role, Edge handlers and HMAC. The
// only external dependencies simulated here are Auth's user endpoint and the model.
import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import {PGlite} from 'npm:@electric-sql/pglite@0.3.14';
import {createHandler} from '../functions/yogi-api/api.mjs';
import {createWebhook} from '../functions/groble-webhook/webhook.mjs';
import {createSupabase} from '../functions/_shared/supabase.mjs';

Deno.test('free goals recur monthly and only a verified paid period spends its purchased model budget', async () => {
  const db = await PGlite.create();
  try {
    await db.exec(`
      create role anon; create role authenticated; create role service_role;
      create schema auth; create table auth.users(id uuid primary key);
    `);
    const dir = new URL('../migrations/', import.meta.url);
    const names = [];
    for await (const entry of Deno.readDir(dir)) if (entry.name.endsWith('.sql')) names.push(entry.name);
    for (const name of names.sort()) await db.exec(await Deno.readTextFile(new URL(name,dir)));

    const first = crypto.randomUUID(), second = crypto.randomUUID();
    await db.query('insert into auth.users values ($1),($2)', [first,second]);
    const sessions = new Map([['Bearer first-session', first], ['Bearer second-session', second]]);
    const settings = {
      SUPABASE_URL:'https://project.invalid', SUPABASE_ANON_KEY:'public', SUPABASE_SECRET_KEYS:'{"default":"sb_secret_test"}',
      YOGI_DEFAULT_MODEL:'gpt-6.2-sol',GROBLE_PRICE_KRW:'4900', GROBLE_PRODUCT_ID:'monthly',
      GROBLE_CHECKOUT_URL:'https://www.groble.im/checkout/yogi', GROBLE_WEBHOOK_SECRET:crypto.randomUUID(),
    };
    const env = name => settings[name];
    const rpcs = new Set(['yogi_monthly_access','yogi_monthly_checkout','yogi_reserve_monthly_step','yogi_settle_monthly_step','yogi_begin_counted_step','yogi_bound_counted_step','yogi_fail_monthly_step','yogi_apply_billing','yogi_known_billing_product']);
    const modelCalls = [];
    let modelDown = false;
    const send = async (address,{headers,body}) => {
      const url = new URL(address);
      if (url.origin === settings.SUPABASE_URL) {
        if (url.pathname === '/auth/v1/user') {
          const id = sessions.get(headers.authorization);
          return id ? Response.json({id,identities:[{provider:'google'}]}) : Response.json({},{status:401});
        }
        const rpc = url.pathname.split('/').pop(), args = JSON.parse(body);
        assert.ok(rpcs.has(rpc)); assert.equal(headers.apikey,'sb_secret_test');
        const params = Object.keys(args).map((key, i) => {
          assert.match(key,/^p_[a-z_]+$/); return key + ' => $' + (i+1);
        });
        const result = await db.transaction(async tx => {
          await tx.exec('set local role service_role');
          return tx.query('select public.' + rpc + '(' + params.join(',') + ') as value', Object.values(args));
        });
        return Response.json(result.rows[0].value);
      }
      assert.equal(headers.authorization, 'Bearer private-model-key');
      const input = JSON.parse(body);
      if (url.pathname==='/v1/responses/input_tokens') {
        assert.equal(input.model,'gpt-6.2-sol');
        return Response.json({object:'response.input_tokens',input_tokens:2000});
      }
      assert.equal(url.origin,'https://api.openai.com');
      const counted=url.pathname==='/v1/responses';
      if (!counted) assert.equal(url.pathname,'/v1/chat/completions');
      const observation = JSON.parse(counted ? input.input[0].content[0].text : input.messages[1].content);
      if (modelDown) return Response.json({},{status:503});
      modelCalls.push(input.model);
      const answer = {observationId:observation.observationId, action:'click', targetId:'target', value:'',
        guide:'도움말을 열어요.', reason:'도움말에서 다음 단계를 확인해요.'};
      if (counted) return Response.json({model:input.model,status:'completed',
        usage:{input_tokens:2000,output_tokens:500,total_tokens:2500},output:[{role:'assistant',type:'message',
          content:[{type:'output_text',text:JSON.stringify(answer)}]}]});
      return Response.json({model:input.model,choices:[{message:{content:JSON.stringify(answer)}}]});
    };
    const handler = createHandler(env,send), service = createSupabase(env,send);
    const webhook = createWebhook({env,apply:args=>service.rpc('yogi_apply_billing',args),
      knowsProduct:product=>service.rpc('yogi_known_billing_product',{p_product_id:product})});
    const call = async (action, session = 'first-session', fields = {}) => {
      const payload = {goal:'도움말 열기',observationId:crypto.randomUUID(),observation:[],history:[],
        candidates:[{id:'target',name:'도움말',role:'button',actions:['click']}]};
      const result = await handler(new Request('https://project.invalid/functions/v1/yogi-api', {
        method:'POST',headers:{authorization:'Bearer '+session},
        body:JSON.stringify({action,...(action==='status' ? {} : {includedAI:true,monthlyQuota:true}),
          ...(action==='checkout' ? {expectedPriceKrw:4900,expectedAllowance:{unit:'krw',limit:4500}} : {}),
          ...(action==='step' ? {taskId:crypto.randomUUID(),taskGoal:payload.goal,payload} : {}),...fields}),
      }));
      return {status:result.status, data:await result.json()};
    };
    assert.equal((await call('status','unknown')).status,401);
    assert.equal((await call('status')).data.defaultModel,'');
    assert.equal((await call('step')).data.code,'setup');
    assert.equal((await call('checkout')).data.code,'store_unavailable');
    settings.YOGI_MODEL_API_KEY = 'private-model-key';
    const free=(await call('status')).data;
    assert.equal(free.plan,'free');
    assert.equal(free.monthlyQuota,true);
    assert.equal(free.defaultModel,'요기 AI');
    assert.deepEqual(free.offer,{amount:4900,currency:'KRW',intervalMonths:1,allowance:{unit:'krw',limit:4500}});
    assert.equal((await call('status','second-session')).data.usage.used,0);
    const taskId = crypto.randomUUID();
    modelDown = true;
    assert.equal((await call('step','first-session',{taskId})).status,502);
    assert.equal((await call('status')).data.usage.used,0);
    modelDown = false;
    for (let i=0;i<2;i++)
      assert.equal((await call('step','first-session',{taskId})).data.answer.targetId,'target');
    assert.equal((await call('status')).data.usage.used,1);
    assert.equal((await call('step','first-session',{plan:'pro',model:'pro-model'})).status,400);
    // Existing accounts whose original 14-day window expired retain the monthly free plan.
    await db.exec("update yogi_private.accounts set trial_ends_at=now()-interval '1 day'");
    assert.equal((await call('status')).data.plan,'free');
    assert.equal((await call('checkout','first-session',{monthlyQuota:undefined})).data.code,'update_required');
    assert.equal((await db.query('select * from yogi_private.checkouts')).rows.length,0);
    assert.equal((await call('checkout','first-session',{expectedPriceKrw:1})).data.code,'price_changed');
    // A saved 9,900-won link remains tied to its own SKU when the new SKU goes on sale.
    const legacyQuote = {p_user_id:first,p_product_id:'former-pro',p_amount:9900,p_pro_limit:0,p_pro_budget_krw:4500};
    const earlierRef = (await service.rpc('yogi_monthly_checkout',legacyQuote)).ref;
    const legacyRef = (await service.rpc('yogi_monthly_checkout',{...legacyQuote,p_user_id:second})).ref;
    const checkout = await call('checkout');
    assert.equal(checkout.status,200,JSON.stringify(checkout));
    const ref = new URL(checkout.data.url).searchParams.get('ref');
    assert.notEqual(ref,earlierRef);
    assert.equal(new URL((await call('checkout')).data.url).searchParams.get('ref'),ref);
    assert.equal((await call('status')).data.plan,'free');

    const now = new Date();
    const body = JSON.stringify({id:crypto.randomUUID(),type:'subscription_payment.completed',occurredAt:now.toISOString(),
      data:{object:{content:{id:'monthly',paymentType:'SUBSCRIPTION'}, merchantUid:crypto.randomUUID(), sellerReference:ref,
        pricing:{currency:'KRW',finalAmount:4900}, subscription:{status:'ACTIVE',billingReason:'INITIAL',billingCycleMonths:1,
          activatedAt:now.toISOString(),nextBillingDate:new Date(now.getTime()+30*86400_000).toISOString().slice(0,10)}}}});
    const ts = String(Math.floor(now.getTime()/1000)), delivery = crypto.randomUUID();
    const post = (sig,payload=body,key=delivery) => webhook(new Request('https://project.invalid/functions/v1/groble-webhook',{method:'POST',body:payload,
      headers:{'x-groble-timestamp':ts,'x-groble-idempotency-key':key,'x-groble-signature':sig}}));
    assert.equal((await post('00'.repeat(32))).status,401);
    assert.equal((await call('status')).data.plan,'free');
    const sig = createHmac('sha256',settings.GROBLE_WEBHOOK_SECRET).update(ts+'.'+body).digest('hex');
    assert.equal((await post(sig)).status,204);
    assert.equal((await post(sig)).status,204);
    const pro = (await call('status')).data;
    assert.equal(pro.plan,'pro');
    assert.equal(pro.includedAI,true);
    assert.equal(pro.defaultModel,'요기 AI');
    assert.equal(pro.usage.unit,'krw'); assert.equal(pro.usage.limit,4500); assert.equal(pro.usage.used,0);
    settings.YOGI_PRO_MODEL='';
    assert.equal((await call('step')).data.code,'setup');
    assert.equal((await call('checkout','second-session')).data.code,'store_unavailable');
    delete settings.YOGI_PRO_MODEL;
    settings.YOGI_DEFAULT_MODEL='';
    // A repriced offer cannot shrink the entitlement already bought through Groble.
    settings.YOGI_PRO_MONTHLY_BUDGET_KRW='2';
    // Simulate earlier verified use in this same paid period to check the last 30 won.
    const charge = JSON.parse(body).data.object.merchantUid;
    await db.query('insert into yogi_private.api_charges values ($1,$2,$3,4470000000,4470000000)',
      [first,crypto.randomUUID(),'paid/'+charge]);
    modelDown = true;
    const beforeOutage=(await call('status')).data.usage.used;
    assert.equal((await call('step')).status,502);
    assert.equal((await call('status')).data.usage.used,beforeOutage);
    modelDown = false;
    for (let i=0;i<2;i++) assert.equal((await call('step')).data.answer.targetId,'target');
    const spent=(await call('status')).data;
    assert.equal(spent.usage.limit,4500); assert.equal(spent.usage.used,4496);
    assert.equal(spent.offer,null);
    assert.equal((await call('step')).data.quotaState,'insufficient_budget');
    // The positive balance above and zero spendable won have different user messages.
    await db.query('insert into yogi_private.api_charges values ($1,$2,$3,4800000,4800000)',
      [first,crypto.randomUUID(),'paid/'+charge]);
    assert.equal((await call('status')).data.usage.used,4500);
    assert.equal((await call('step')).data.quotaState,'pro_budget_exhausted');
    assert.equal((await call('step','second-session')).data.code,'setup');
    assert.deepEqual(modelCalls,Array(4).fill('gpt-6.2-sol'));
    assert.equal((await db.query('select * from yogi_private.billing_events')).rows.length,1);
    settings.YOGI_DEFAULT_MODEL='gpt-6.2-sol';
    const lastFreeTask=crypto.randomUUID();
    for (let i=1;i<=10;i++) {
      const start=await call('step','second-session',i===10 ? {taskId:lastFreeTask} : {});
      assert.equal(start.status,200);
    }
    assert.equal((await call('status','second-session')).data.usage.used,10);
    const denied=await call('step','second-session');
    assert.equal(denied.status,429);
    assert.equal(denied.data.quotaState,'free_exhausted');
    // A continuation is part of the tenth free task even during a burst.
    assert.equal((await call('step','second-session',{taskId:lastFreeTask})).status,200);
    assert.equal((await call('status','second-session')).data.usage.used,10);
    assert.equal(modelCalls.length,15);

    const activeSince = new Date(now.getTime()-10*86400_000);
    async function receipt(product, checkoutRef, amount, renewal=false) {
      const event=JSON.parse(body);
      event.id=crypto.randomUUID();
      const order=event.data.object;
      order.content.id=product;
      order.sellerReference=checkoutRef;
      order.pricing.finalAmount=amount;
      order.merchantUid=crypto.randomUUID();
      order.subscription.billingReason=renewal ? 'RENEWAL' : 'INITIAL';
      order.subscription.activatedAt=activeSince.toISOString();
      const sentAt=renewal ? now : activeSince;
      event.occurredAt=sentAt.toISOString();
      order.subscription.nextBillingDate=new Date(sentAt.getTime()+30*86400_000).toISOString().slice(0,10);
      const payload=JSON.stringify(event);
      const signature=createHmac('sha256',settings.GROBLE_WEBHOOK_SECRET).update(ts+'.'+payload).digest('hex');
      return (await post(signature,payload,crypto.randomUUID())).status;
    }
    assert.equal(await receipt('monthly',legacyRef,4900),400);
    assert.equal(await receipt('former-pro',legacyRef,4900),400);
    assert.equal(await receipt('monthly',ref,9900),400);
    assert.equal((await call('status','second-session')).data.plan,'free');
    assert.equal(await receipt('former-pro',legacyRef,9900),204);
    assert.equal(await receipt('former-pro',legacyRef,9900,true),204);
    const legacyAccount=(await call('status','second-session')).data;
    assert.equal(legacyAccount.plan,'pro');
    assert.equal(legacyAccount.usage.limit,4500);
    const amounts=await db.query("select amount_krw from yogi_private.billing_events where kind='paid' order by amount_krw");
    assert.deepEqual(amounts.rows.map(row=>row.amount_krw),[4900,9900,9900]);

    // Follow a separate annual purchase through the public status, checkout,
    // signed Groble notification, metered action, and refunded receipt paths.
    const yearlyUser=crypto.randomUUID();
    await db.query('insert into auth.users values ($1)',[yearlyUser]);
    sessions.set('Bearer yearly-session',yearlyUser);
    Object.assign(settings,{GROBLE_ANNUAL_PRICE_KRW:'53900',GROBLE_ANNUAL_PRODUCT_ID:'yearly',
      GROBLE_ANNUAL_CHECKOUT_URL:'https://www.groble.im/checkout/yearly',YOGI_PRO_MONTHLY_BUDGET_KRW:'4500'});
    const price=await call('status','yearly-session');
    assert.deepEqual(price.data.annualOffer,{intervalMonths:12,allowanceIntervalMonths:1,
      amount:53900,currency:'KRW',allowance:{unit:'krw',limit:4500}});
    const order=await call('checkout','yearly-session',{intervalMonths:12,expectedPriceKrw:53900});
    assert.equal(order.status,200,JSON.stringify(order));
    assert.equal(order.data.intervalMonths,12);
    const orderUrl=new URL(order.data.url);
    assert.equal(orderUrl.pathname,'/checkout/yearly');
    assert.equal((await call('status','yearly-session')).data.plan,'free');
    const annualEvent=JSON.parse(body), annual=annualEvent.data.object;
    const paidAt=new Date(now.getTime()-45*86400_000);
    const nextYear=new Date(paidAt.getTime()+9*3600_000);
    nextYear.setUTCFullYear(nextYear.getUTCFullYear()+1);
    annualEvent.id=crypto.randomUUID();
    annualEvent.occurredAt=paidAt.toISOString();
    annual.content.id='yearly';
    annual.merchantUid=crypto.randomUUID();
    annual.sellerReference=orderUrl.searchParams.get('ref');
    annual.pricing.finalAmount=53900;
    Object.assign(annual.subscription,{activatedAt:paidAt.toISOString(),billingCycleMonths:12,
      nextBillingDate:nextYear.toISOString().slice(0,10)});
    async function deliver(event,key=crypto.randomUUID()) {
      const payload=JSON.stringify(event);
      const signature=createHmac('sha256',settings.GROBLE_WEBHOOK_SECRET).update(ts+'.'+payload).digest('hex');
      return (await post(signature,payload,key)).status;
    }
    const wrongCycle=structuredClone(annualEvent);
    wrongCycle.data.object.subscription.billingCycleMonths=1;
    assert.equal(await deliver(wrongCycle),400);
    const wrongPrice=structuredClone(annualEvent);
    wrongPrice.data.object.pricing.finalAmount=4900;
    assert.equal(await deliver(wrongPrice),400);
    assert.equal((await call('status','yearly-session')).data.plan,'free');
    const annualDelivery=crypto.randomUUID();
    assert.equal(await deliver(annualEvent,annualDelivery),204);
    assert.equal(await deliver(annualEvent,annualDelivery),204);
    const entitlement=(await call('status','yearly-session')).data;
    assert.equal(entitlement.billingIntervalMonths,12);
    assert.equal(entitlement.usage.limit,4500);
    assert.equal(entitlement.usage.used,0);
    assert.ok(Date.parse(entitlement.usage.resetsAt)>now.getTime());
    assert.ok(Date.parse(entitlement.usage.resetsAt)<Date.parse(entitlement.proUntil));
    assert.equal((await call('step','yearly-session')).status,200);
    assert.ok((await call('status','yearly-session')).data.usage.used>0);
    assert.equal((await call('checkout','yearly-session')).data.code,'already_pro');
    delete settings.GROBLE_ANNUAL_PRODUCT_ID;
    const refundEvent=structuredClone(annualEvent);
    refundEvent.id=crypto.randomUUID(); refundEvent.occurredAt=now.toISOString();
    refundEvent.type='subscription_payment.refunded';
    refundEvent.data.object.refund={currency:'KRW',amount:53900};
    assert.equal(await deliver(refundEvent),204);
    assert.equal((await call('status','yearly-session')).data.usage.limit,0);
  } finally { await db.close(); }
});
