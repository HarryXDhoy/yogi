const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createHmac, randomUUID } = require('node:crypto');

const modulePromise = import('../supabase/functions/groble-webhook/webhook.mjs');
const instant = Date.parse('2026-10-15T23:00:00Z');
const timestamp = String(instant / 1000);
const testSecret = randomUUID();
const checkout = randomUUID();
const date = '2026-10-16T08:00:00+09:00';

function payment(type = 'subscription_payment.completed') {
  return {
    id: 'event_' + randomUUID(), type, occurredAt: date, version: '2026-04-30',
    data: { object: {
      content: { id: 'product1', paymentType: 'SUBSCRIPTION' },
      sellerReference: checkout, merchantUid: 'charge-one',
      pricing: { currency: 'KRW', finalAmount: 9900 },
      buyer: {displayName: 'private buyer'},
      subscription: { billingReason:'INITIAL', billingCycleMonths:1, status:'ACTIVE',
        currentRound:1, activatedAt:date, nextBillingDate:'2026-11-16' }
    } },
  };
}
function request(event, options = {}) {
  const body = options.body ?? JSON.stringify(event, null, 2);
  const ts = options.ts || timestamp;
  const signature = createHmac('sha256', testSecret).update(ts + '.').update(body).digest('hex');
  const headers = {
    'Content-Type': 'application/json', 'X-Groble-Signature': signature,
    'X-Groble-Timestamp': ts, 'X-Groble-Idempotency-Key': randomUUID(), ...options.headers,
  };
  if (options.rotate) {
    headers['X-Groble-Signature-Previous'] = signature;
    headers['X-Groble-Signature'] = '00'.repeat(32);
  }
  return new Request('https://service.invalid/groble-webhook', {method:'POST', headers, body:options.delivered ?? body});
}
async function fixture(result = 'applied', knowsProduct = () => false) {
  const { createWebhook } = await modulePromise;
  const calls = [];
  const handle = createWebhook({
    env: name => ({GROBLE_WEBHOOK_SECRET:testSecret, GROBLE_PRODUCT_ID:'product1', GROBLE_ANNUAL_PRODUCT_ID:'annual'})[name],
    now: () => instant, knowsProduct,
    apply(args) { calls.push(args); if (result instanceof Error) throw result; return result; },
  });
  return { handle, calls };
}

test('authenticates exact bytes and normalizes a monthly charge without forwarding buyer details', async () => {
  const {handle,calls} = await fixture();
  const event = payment();
  const req = request(event);
  assert.equal((await handle(req)).status, 204);
  assert.deepEqual(calls, [{
    p_event_id:event.id, p_delivery_key:req.headers.get('X-Groble-Idempotency-Key'),
    p_kind:'paid',p_ref:checkout,p_product_id:'product1',p_merchant_uid:'charge-one',
    p_activated_at:new Date(date).toISOString(),p_occurred_at:new Date(date).toISOString(),
    p_ends_at:'2026-11-15T15:00:00.000Z',p_amount:9900,p_billing_months:1,
  }]);
});

test('authenticates before JSON, rejects tampering, stale or future timestamps; accepts key rotation', async () => {
  const {handle,calls} = await fixture();
  const event = payment();
  assert.equal((await handle(request(event,{body:'{broken',headers:{'X-Groble-Signature':'bad'}}))).status,401);
  assert.equal((await handle(request(event,{delivered:JSON.stringify(event)}))).status,401);
  for (const seconds of [-301,301]) {
    assert.equal((await handle(request(event,{ts:String(Number(timestamp)+seconds)}))).status,401);
  }
  assert.equal((await handle(request(event,{body:'{broken'}))).status,400);
  assert.equal(calls.length,0);
  assert.equal((await handle(request(event,{rotate:true}))).status,204);
  assert.equal(calls.length,1);
});

test('one-time sales, unrelated orders and invalid currency or billing cycle cannot grant service', async () => {
  const {handle,calls} = await fixture();
  const event = payment('payment.completed');
  assert.equal((await handle(request(event))).status,204);
  const absent = payment(); delete absent.data.object.sellerReference;
  assert.equal((await handle(request(absent))).status,400);
  const bad = payment(); bad.data.object.pricing.currency='USD';
  assert.equal((await handle(request(bad))).status,400);
  const other = payment(); other.data.object.subscription.billingCycleMonths=6;
  assert.equal((await handle(request(other))).status,400);
  assert.equal(calls.length,0);
});

test('filters other store products, accepts a previously sold Yogi product, and surfaces unmatched live orders', async () => {
  const lookedUp = [];
  const { handle, calls } = await fixture('applied', product => {
    lookedUp.push(product);
    return product === 'old-plan';
  });
  const store = payment();
  store.data.object.content.id = 'other-product';
  store.data.object.subscription.billingCycleMonths = 12;
  store.data.object.sellerReference = 'unrelated-store-ref';
  assert.equal((await handle(request(store))).status,204);
  assert.equal(calls.length,0);
  const renewal = payment();
  renewal.data.object.content.id = 'old-plan';
  renewal.data.object.subscription.billingReason = 'RENEWAL';
  assert.equal((await handle(request(renewal))).status,204);
  assert.equal(calls[0].p_product_id, 'old-plan');
  assert.deepEqual(lookedUp, ['other-product', 'old-plan']);

  for (const invalid of [null, 'invalid', 123]) {
    const unmatched = payment();
    unmatched.data.object.sellerReference = invalid;
    const response = await handle(request(unmatched));
    assert.equal(response.status,400);
    assert.match(await response.text(), /checkout reference/);
  }
  const down = await fixture('applied', () => { throw Error('database unavailable'); });
  assert.equal((await down.handle(request(renewal))).status,503);
  assert.equal(down.calls.length,0);
});

test('preserves ordering precision and rejects impossible billing dates', async () => {
  const { handle, calls } = await fixture();
  const event = payment();
  event.occurredAt = '2026-10-16T08:00:00.123854+09:00';
  event.data.object.subscription.activatedAt = '2026-10-16T08:00:00.123012+09:00';
  assert.equal((await handle(request(event))).status,204);
  assert.equal(calls[0].p_occurred_at,'2026-10-15T23:00:00.123854Z');
  assert.equal(calls[0].p_activated_at,'2026-10-15T23:00:00.123012Z');
  event.data.object.subscription.nextBillingDate = '2027-02-30';
  assert.equal((await handle(request(event))).status,400);
  assert.equal(calls.length,1);
});

test('a signed dashboard test cannot grant a matching checkout', async () => {
  const { handle, calls } = await fixture();
  const event = payment();
  event.id = 'evt_test_b1c2d3e4f5a60718293b4c5d';
  assert.equal((await handle(request(event))).status, 204);
  assert.equal(calls.length, 0);
});

test('keeps round refunds separate from termination and preserves the paid cancellation period and retry grace', async () => {
  const {handle,calls} = await fixture();
  const refund = payment('subscription_payment.refunded');
  delete refund.data.object.sellerReference;
  refund.data.object.refund = {amount:9900,currency:'KRW'};
  await handle(request(refund));
  const cancel = payment('subscription.cancel_requested');
  cancel.data.object.serviceEndsAt = date;
  await handle(request(cancel));
  const customerCancel = payment('subscription.cancel_requested');
  await handle(request(customerCancel));
  const terminated = payment('subscription.terminated');
  terminated.data.object.termination = {terminatedAt:date};
  await handle(request(terminated));
  const failed = payment('subscription_payment.failed');
  failed.data.object.subscription.billingReason='RENEWAL';
  failed.data.object.failure = {isFinal:true,gracePeriodEndsAt:'2026-10-24T00:00:00+09:00'};
  await handle(request(failed));
  const [a,b,c,d,e] = calls;
  assert.deepEqual([a.p_kind,a.p_ref,a.p_ends_at],['refund',null,null]);
  assert.deepEqual([b.p_kind,b.p_ends_at],['cancel',new Date(date).toISOString()]);
  assert.equal(c.p_ends_at,'2026-11-15T15:00:00.000Z');
  assert.deepEqual([d.p_kind,d.p_ends_at],['terminated',new Date(date).toISOString()]);
  assert.deepEqual([e.p_kind,e.p_ends_at],['retry','2026-10-23T15:00:00.000Z']);
});

test('acknowledges only committed results, retries unavailable storage and rejects nonmatching orders', async () => {
  for (const [result,status] of [['duplicate',204],['ignored',400],['mismatch',400],['conflict',400],['invalid-result',503],[new Error('timeout'),503]]) {
    const {handle} = await fixture(result);
    assert.equal((await handle(request(payment()))).status,status);
  }
  const {handle,calls} = await fixture();
  assert.equal((await handle(request(payment(), {body:' '.repeat(256*1024+1)}))).status,413);
  assert.equal(calls.length,0);
});
