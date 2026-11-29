// From the repo root: deno test --node-modules-dir=none --no-lock --allow-read --allow-env supabase/tests/hosted-lifecycle.test.mjs
// Real Postgres (WASM), migrations, service role, Edge handlers and HMAC. The
// only external dependencies simulated here are Auth's user endpoint and the model.
import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import {PGlite} from 'npm:@electric-sql/pglite@0.3.14';
import {createHandler} from '../functions/yogi-api/api.mjs';
import {createWebhook} from '../functions/groble-webhook/webhook.mjs';
import {createSupabase} from '../functions/_shared/supabase.mjs';

Deno.test('a trial can start only on a configured service, and only a verified subscriber regains access after expiry', async () => {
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
      YOGI_DEFAULT_MODEL:'trial-model', YOGI_PRO_MODEL:'pro-model', GROBLE_PRICE_KRW:'4900', GROBLE_PRODUCT_ID:'monthly',
      GROBLE_CHECKOUT_URL:'https://www.groble.im/checkout/yogi', GROBLE_WEBHOOK_SECRET:crypto.randomUUID(),
    };
    const env = name => settings[name];
    const rpcs = new Set(['yogi_access','yogi_existing_access','yogi_checkout','yogi_reserve_hosted_step','yogi_apply_billing']);
    const modelCalls = [];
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
      assert.equal(url.href,'https://api.openai.com/v1/chat/completions');
      const input = JSON.parse(body);
      assert.equal(headers.authorization, 'Bearer private-model-key');
      const observation = JSON.parse(input.messages[1].content);
      modelCalls.push(input.model);
      const answer = {observationId:observation.observationId, action:'click', targetId:'target', value:'',
        guide:'도움말을 열어요.', reason:'도움말에서 다음 단계를 확인해요.'};
      return Response.json({choices:[{message:{content:JSON.stringify(answer)}}]});
    };
    const handler = createHandler(env,send), service = createSupabase(env,send);
    const webhook = createWebhook({env,apply:args=>service.rpc('yogi_apply_billing',args)});
    const call = async (action, session = 'first-session', fields = {}) => {
      const payload = {goal:'도움말 열기',observationId:crypto.randomUUID(),observation:[],history:[],
        candidates:[{id:'target',name:'도움말',role:'button',actions:['click']}]};
      const result = await handler(new Request('https://project.invalid/functions/v1/yogi-api', {
        method:'POST',headers:{authorization:'Bearer '+session},
        body:JSON.stringify({action,...(action==='status' ? {} : {includedAI:true}),...(action==='step' ? {payload} : {}),...fields}),
      }));
      return {status:result.status, data:await result.json()};
    };
    assert.equal((await call('status','unknown')).status,401);
    for (const action of ['status','step','checkout']) assert.equal((await call(action)).data.code,'setup');
    assert.equal((await db.query('select * from yogi_private.accounts')).rows.length,0);
    settings.YOGI_MODEL_API_KEY = 'private-model-key';
    const trial=(await call('status')).data;
    assert.equal(trial.plan,'trial');
    assert.equal(trial.includedAI,true);
    assert.equal(trial.defaultModel,'trial-model');
    assert.deepEqual(trial.offer,{amount:4900,currency:'KRW',intervalMonths:1});
    assert.equal((await call('status','second-session')).data.plan,'trial');
    assert.equal((await call('step')).data.answer.targetId,'target');
    assert.equal((await call('step','first-session',{plan:'pro',model:'pro-model'})).status,400);
    // Simulate elapsed time on both accounts. The rest of this test uses only
    // the public request handlers for all plan transitions and model decisions.
    await db.exec("update yogi_private.accounts set trial_ends_at=now()-interval '1 second'");
    assert.equal((await call('checkout','first-session',{includedAI:undefined,expectedPriceKrw:trial.offer.amount})).data.code,'update_required');
    assert.equal((await db.query('select * from yogi_private.checkouts')).rows.length,0);
    assert.equal((await call('checkout','first-session',{expectedPriceKrw:1})).data.code,'price_changed');
    const checkout = await call('checkout','first-session',{expectedPriceKrw:trial.offer.amount});
    assert.equal(checkout.status,200);
    const ref = new URL(checkout.data.url).searchParams.get('ref');
    assert.equal((await call('step')).data.code,'expired');

    const now = new Date();
    const body = JSON.stringify({id:crypto.randomUUID(),type:'subscription_payment.completed',occurredAt:now.toISOString(),
      data:{object:{content:{id:'monthly',paymentType:'SUBSCRIPTION'}, merchantUid:crypto.randomUUID(), sellerReference:ref,
        pricing:{currency:'KRW',finalAmount:4900}, subscription:{status:'ACTIVE',billingReason:'INITIAL',billingCycleMonths:1,
          activatedAt:now.toISOString(),nextBillingDate:new Date(now.getTime()+30*86400_000).toISOString().slice(0,10)}}}});
    const ts = String(Math.floor(now.getTime()/1000)), delivery = crypto.randomUUID();
    const post = sig => webhook(new Request('https://project.invalid/functions/v1/groble-webhook',{method:'POST',body,
      headers:{'x-groble-timestamp':ts,'x-groble-idempotency-key':delivery,'x-groble-signature':sig}}));
    assert.equal((await post('00'.repeat(32))).status,401);
    assert.equal((await call('status')).data.plan,'expired');
    const sig = createHmac('sha256',settings.GROBLE_WEBHOOK_SECRET).update(ts+'.'+body).digest('hex');
    assert.equal((await post(sig)).status,204);
    assert.equal((await post(sig)).status,204);
    const pro = (await call('status')).data;
    assert.equal(pro.plan,'pro');
    assert.equal(pro.includedAI,true);
    assert.equal(pro.defaultModel,'pro-model');
    delete settings.YOGI_PRO_MODEL;
    assert.equal((await call('step')).data.code,'setup');
    assert.equal((await call('checkout','second-session')).data.code,'setup');
    assert.equal((await db.query('select * from yogi_private.model_steps')).rows.length,1);
    settings.YOGI_PRO_MODEL='pro-model';
    delete settings.YOGI_DEFAULT_MODEL;
    assert.equal((await call('step')).data.answer.targetId,'target');
    assert.equal((await call('step','second-session')).data.code,'expired');
    assert.deepEqual(modelCalls,['trial-model','pro-model']);
    assert.equal((await db.query('select * from yogi_private.billing_events')).rows.length,1);
  } finally { await db.close(); }
});
