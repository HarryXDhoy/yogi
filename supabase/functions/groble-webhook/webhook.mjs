// Groble signs the exact request bytes (including JSON whitespace).
// https://www.groble.im/help/guides/webhook
// https://www.groble.im/help/guides/webhook-events
const encoder = new TextEncoder();
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_BYTES = 256 * 1024;
const KINDS = new Map([
  ['subscription_payment.completed', 'paid'],
  ['subscription_payment.refunded', 'refund'],
  ['subscription_payment.failed', 'retry'],
  ['subscription.cancel_requested', 'cancel'],
  ['subscription.terminated', 'terminated'],
]);

function bad() { throw new Error('invalid_event'); }
function id(value) {
  if (typeof value !== 'string' || value.length < 1 || value.length > 256 || /[\x00-\x1f\x7f]/.test(value)) bad();
  return value;
}
function stamp(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/i.test(value)) bad();
  const ms = Date.parse(value);
  if (!Number.isFinite(ms)) bad();
  const day = value.slice(0, 10);
  if (new Date(day + 'T00:00:00Z').toISOString().slice(0, 10) !== day) bad();
  // PostgreSQL can order events at microsecond precision. Date.toISOString()
  // alone would collapse distinct activation or occurrence timestamps.
  const micros = /\.(\d+)/.exec(value)?.[1].slice(3, 6) || '';
  return new Date(ms).toISOString().replace('Z', micros + 'Z');
}
function integer(value, min = 0) {
  if (!Number.isInteger(value) || value < min || value > 2147483647) bad();
  return value;
}
function nextBilling(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(value)) bad();
  return stamp(value + 'T00:00:00+09:00');
}
async function readBody(request) {
  if (Number(request.headers.get('content-length')) > MAX_BYTES) return null;
  const reader = request.body?.getReader();
  if (!reader) return new Uint8Array();
  const chunks = [];
  let total = 0;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_BYTES) { await reader.cancel(); return null; }
    chunks.push(value);
  }
  const body = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) { body.set(chunk, offset); offset += chunk.length; }
  return body;
}
async function verify(headers, body, secret, now) {
  const ts = headers.get('x-groble-timestamp');
  const currentSignature = headers.get('x-groble-signature');
  if (!ts || !/^\d{10}$/.test(ts) || Math.abs(Number(ts) - now / 1000) > 300 || !currentSignature) return false;
  const prefix = encoder.encode(ts + '.');
  const data = new Uint8Array(prefix.length + body.length);
  data.set(prefix); data.set(body, prefix.length);
  const key = await crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify']);
  // During rotation Groble sends both signatures. The receiver only needs to
  // store its current secret. The previous header disappears after 24 hours.
  for (const sig of [currentSignature, headers.get('x-groble-signature-previous')]) {
    if (!sig || !/^[0-9a-f]{64}$/i.test(sig)) continue;
    const bytes = Uint8Array.from(sig.match(/../g), (pair) => parseInt(pair, 16));
    if (await crypto.subtle.verify('HMAC', key, bytes, data)) return true;
  }
  return false;
}

// Keep only facts needed to verify and deliver access; no buyer information,
// survey answers, original raw payload or credentials are sent to the database.
function eventArgs(event, kind, deliveryKey) {
  const o = event.data?.object;
  if (!o || o.content?.paymentType !== 'SUBSCRIPTION') bad();
  const subscription = o.subscription;
  const ref = o.sellerReference;
  if (!subscription) bad();
  let end = null;
  let amount = null;
  if (kind === 'paid') {
    if (subscription.status !== 'ACTIVE' || !['INITIAL', 'RENEWAL'].includes(subscription.billingReason) ||
        ![1,12].includes(subscription.billingCycleMonths) || o.pricing?.currency !== 'KRW') bad();
    amount = integer(o.pricing.finalAmount);
    end = nextBilling(subscription.nextBillingDate);
  } else if (kind === 'retry') {
    if (subscription.billingReason !== 'RENEWAL' || typeof o.failure?.isFinal !== 'boolean') bad();
    end = stamp(o.failure.isFinal ? o.failure.gracePeriodEndsAt : o.failure.nextRetryAt);
  } else if (kind === 'cancel') {
    if (o.serviceEndsAt != null) end = stamp(o.serviceEndsAt);
    else if (subscription.nextBillingDate != null) end = nextBilling(subscription.nextBillingDate);
  } else if (kind === 'terminated') {
    end = stamp(o.termination?.terminatedAt);
  } else if (kind === 'refund') {
    if (o.refund?.currency !== 'KRW') bad();
    amount = integer(o.refund.amount);
  }
  return {
    p_event_id: id(event.id), p_delivery_key: id(deliveryKey), p_kind: kind,
    p_ref: kind === 'refund' ? null : ref, p_product_id: id(o.content.id),
    p_merchant_uid: id(o.merchantUid), p_activated_at: stamp(subscription.activatedAt),
    p_occurred_at: stamp(event.occurredAt), p_ends_at: end, p_amount: amount,
    p_billing_months: kind === 'paid' ? subscription.billingCycleMonths : null,
  };
}

export function createWebhook({ env, knowsProduct, apply, now = Date.now }) {
  return async (request) => {
    if (request.method !== 'POST') return new Response(null, { status: 405, headers: { Allow: 'POST' } });
    const secret = env('GROBLE_WEBHOOK_SECRET');
    if (!secret) return new Response('Webhook not configured', { status: 503 });
    const body = await readBody(request);
    if (!body) return new Response(null, { status: 413 });
    if (!await verify(request.headers, body, secret, now())) return new Response(null, { status: 401 });
    let event, kind, product;
    try {
      event = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(body));
      kind = KINDS.get(event?.type);
      if (!kind || id(event.id).startsWith('evt_test_')) return new Response(null, { status: 204 });
      product = id(event.data?.object?.content?.id);
    } catch { return new Response('Invalid event', { status: 400 }); }
    // A store endpoint can receive the seller's other products, with different
    // billing cycles and reference formats. Keep accepting former Yogi plans
    // after the configured sale product changes.
    try {
      if (product !== env('GROBLE_PRODUCT_ID')?.trim() && product !== env('GROBLE_ANNUAL_PRODUCT_ID')?.trim() &&
          !await knowsProduct(product)) {
        return new Response(null, { status: 204 });
      }
    } catch { return new Response('Product lookup unavailable', { status: 503 }); }
    const ref = event.data.object.sellerReference;
    if (kind !== 'refund' && (typeof ref !== 'string' || !UUID.test(ref))) {
      // Groble can charge successfully even when it discards an invalid ref.
      // Surface the unmatched sale in the seller's delivery history.
      return new Response('Missing or invalid Yogi checkout reference', { status: 400 });
    }
    let args;
    try {
      args = eventArgs(event, kind, request.headers.get('x-groble-idempotency-key'));
    } catch { return new Response('Invalid event', { status: 400 }); }
    try {
      const result = await apply(args);
      if (result === 'mismatch' || result === 'conflict' || (result === 'ignored' && kind !== 'refund')) {
        return new Response('Billing event did not match Yogi checkout or prior receipt', { status: 400 });
      }
      if (!['applied', 'duplicate', 'ignored'].includes(result)) throw new Error('uncommitted');
      return new Response(null, { status: 204 });
    } catch { return new Response('Temporarily unavailable', { status: 503 }); }
  };
}
