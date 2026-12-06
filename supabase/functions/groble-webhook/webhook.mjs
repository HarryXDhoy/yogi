// Groble webhook receiver: HMAC-SHA256 verification & idempotent subscription lifecycle.
const encoder = new TextEncoder();
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_BYTES = 256 * 1024;
const EVENT_KINDS = new Map([
  ['subscription_payment.completed', 'paid'],
  ['subscription_payment.refunded', 'refund'],
  ['subscription_payment.failed', 'retry'],
  ['subscription.cancel_requested', 'cancel'],
  ['subscription.terminated', 'terminated'],
  ['payment.completed', 'paid'],
  ['payment.refunded', 'refund'],
  ['PAYMENT_COMPLETED', 'paid'],
  ['PAYMENT_REFUNDED', 'refund'],
  ['one_time_payment.completed', 'paid'],
  ['one_time_payment.refunded', 'refund'],
]);

function bad() {
  throw new Error('invalid_event');
}

function checkedId(value) {
  if (typeof value !== 'string' || value.length < 1 || value.length > 256 || /[\x00-\x1f\x7f]/.test(value)) bad();
  return value;
}

function checkedTimestamp(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/i.test(value)) bad();
  const ms = Date.parse(value);
  if (!Number.isFinite(ms)) bad();
  const day = value.slice(0, 10);
  if (new Date(day + 'T00:00:00Z').toISOString().slice(0, 10) !== day) bad();
  const micros = /\.(\d+)/.exec(value)?.[1].slice(3, 6) || '';
  return new Date(ms).toISOString().replace('Z', micros + 'Z');
}

function checkedInteger(value, min = 0) {
  if (!Number.isInteger(value) || value < min || value > 2_147_483_647) bad();
  return value;
}

function checkedNextBilling(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(value)) bad();
  return checkedTimestamp(value + 'T00:00:00+09:00');
}

async function readBodyBytes(request) {
  if (Number(request.headers.get('content-length')) > MAX_BYTES) return null;
  const reader = request.body?.getReader();
  if (!reader) return new Uint8Array();
  const chunks = [];
  let total = 0;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_BYTES) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.length;
  }
  return out;
}

export async function verifyGrobleSignature(headers, bodyBytes, secret, nowMs = Date.now()) {
  const ts = headers.get('x-groble-timestamp');
  const currentSig = headers.get('x-groble-signature');
  if (!ts || !/^\d{10}$/.test(ts) || Math.abs(Number(ts) - nowMs / 1000) > 300 || !currentSig) return false;

  const prefix = encoder.encode(ts + '.');
  const payload = new Uint8Array(prefix.length + bodyBytes.length);
  payload.set(prefix);
  payload.set(bodyBytes, prefix.length);

  const key = await crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify']);
  for (const sig of [currentSig, headers.get('x-groble-signature-previous')]) {
    if (!sig || !/^[0-9a-f]{64}$/i.test(sig)) continue;
    const sigBytes = Uint8Array.from(sig.match(/../g), (pair) => parseInt(pair, 16));
    if (await crypto.subtle.verify('HMAC', key, sigBytes, payload)) return true;
  }
  return false;
}

function getConfiguredTopupIds(env) {
  return [
    env('GROBLE_TOPUP_SMALL_PRODUCT_ID')?.trim(),
    env('GROBLE_TOPUP_LARGE_PRODUCT_ID')?.trim(),
    env('GROBLE_TOPUP_FREE_SMALL_PRODUCT_ID')?.trim(),
    env('GROBLE_TOPUP_FREE_LARGE_PRODUCT_ID')?.trim(),
  ].filter(Boolean);
}

function parseEventArgs(event, kind, deliveryKey, env) {
  const obj = event?.data?.object;
  if (!obj) bad();

  const productId = checkedId(obj.content?.id);
  const topupIds = getConfiguredTopupIds(env);
  const paymentType = String(obj.content?.paymentType || '').toUpperCase();
  const isTopup = topupIds.includes(productId)
    || paymentType === 'ONE_TIME'
    || paymentType === 'SINGLE'
    || paymentType === 'GENERAL'
    || String(obj.metadata?.order_kind || '').toLowerCase() === 'topup'
    || String(event?.type || '').startsWith('payment.')
    || String(event?.type || '').startsWith('one_time_payment.')
    || String(event?.type || '').toUpperCase().startsWith('PAYMENT_');

  const rawEmail = obj.purchaser?.email || obj.buyer?.email || obj.purchaserEmail || null;
  const buyerEmail = typeof rawEmail === 'string' && rawEmail.includes('@') && rawEmail.length <= 254
    ? rawEmail.trim().toLowerCase()
    : null;

  if (isTopup) {
    let amount = null;
    if (kind === 'paid') {
      if (obj.pricing?.currency !== 'KRW') bad();
      amount = checkedInteger(obj.pricing.finalAmount, 1);
    } else if (kind === 'refund') {
      if (obj.refund?.currency !== 'KRW') bad();
      amount = checkedInteger(obj.refund.amount, 1);
    }
    const activatedRaw = obj.paidAt || obj.createdAt || event.occurredAt;
    return {
      p_event_id: checkedId(event.id),
      p_delivery_key: checkedId(deliveryKey),
      p_kind: kind,
      p_ref: kind === 'refund' ? null : obj.sellerReference,
      p_product_id: productId,
      p_merchant_uid: checkedId(obj.merchantUid),
      p_activated_at: checkedTimestamp(activatedRaw),
      p_occurred_at: checkedTimestamp(event.occurredAt),
      p_ends_at: null,
      p_amount: amount,
      p_billing_months: null,
      p_buyer_email: buyerEmail,
      p_order_kind: 'topup',
    };
  }

  if (obj.content?.paymentType !== 'SUBSCRIPTION') bad();
  const sub = obj.subscription;
  if (!sub) bad();

  let endsAt = null;
  let amount = null;
  if (kind === 'paid') {
    if (sub.status !== 'ACTIVE' || !['INITIAL', 'RENEWAL'].includes(sub.billingReason) ||
        ![1, 12].includes(sub.billingCycleMonths) || obj.pricing?.currency !== 'KRW') bad();
    amount = checkedInteger(obj.pricing.finalAmount, 1);
    endsAt = checkedNextBilling(sub.nextBillingDate);
  } else if (kind === 'retry') {
    if (sub.billingReason !== 'RENEWAL' || typeof obj.failure?.isFinal !== 'boolean') bad();
    endsAt = checkedTimestamp(obj.failure.isFinal ? obj.failure.gracePeriodEndsAt : obj.failure.nextRetryAt);
  } else if (kind === 'cancel') {
    if (obj.serviceEndsAt != null) endsAt = checkedTimestamp(obj.serviceEndsAt);
    else if (sub.nextBillingDate != null) endsAt = checkedNextBilling(sub.nextBillingDate);
  } else if (kind === 'terminated') {
    endsAt = checkedTimestamp(obj.termination?.terminatedAt);
  } else if (kind === 'refund') {
    if (obj.refund?.currency !== 'KRW') bad();
    amount = checkedInteger(obj.refund.amount, 1);
  }

  return {
    p_event_id: checkedId(event.id),
    p_delivery_key: checkedId(deliveryKey),
    p_kind: kind,
    p_ref: kind === 'refund' ? null : obj.sellerReference,
    p_product_id: productId,
    p_merchant_uid: checkedId(obj.merchantUid),
    p_activated_at: checkedTimestamp(sub.activatedAt),
    p_occurred_at: checkedTimestamp(event.occurredAt),
    p_ends_at: endsAt,
    p_amount: amount,
    p_billing_months: kind === 'paid' ? sub.billingCycleMonths : null,
    p_buyer_email: buyerEmail,
    p_order_kind: 'subscription',
  };
}

export function createWebhook({ env, knowsProduct, apply, now = Date.now }) {
  return async (request) => {
    if (request.method !== 'POST') return new Response(null, { status: 405, headers: { Allow: 'POST' } });
    const secret = env('GROBLE_WEBHOOK_SECRET')?.trim();
    if (!secret) return new Response('Webhook not configured', { status: 503 });

    const body = await readBodyBytes(request);
    if (!body) return new Response(null, { status: 413 });
    if (!(await verifyGrobleSignature(request.headers, body, secret, now()))) {
      return new Response(null, { status: 401 });
    }

    let event, kind, productId;
    try {
      event = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(body));
      kind = EVENT_KINDS.get(event?.type);
      if (!kind || checkedId(event.id).startsWith('evt_test_')) return new Response(null, { status: 204 });
      productId = checkedId(event.data?.object?.content?.id);
    } catch {
      return new Response('Invalid event', { status: 400 });
    }

    try {
      const configuredIds = [
        env('GROBLE_PRODUCT_ID')?.trim(),
        env('GROBLE_ANNUAL_PRODUCT_ID')?.trim(),
        env('GROBLE_PRO_MONTHLY_PRODUCT_ID')?.trim(),
        env('GROBLE_PRO_ANNUAL_PRODUCT_ID')?.trim(),
        env('GROBLE_MAX_MONTHLY_PRODUCT_ID')?.trim(),
        env('GROBLE_MAX_ANNUAL_PRODUCT_ID')?.trim(),
        ...getConfiguredTopupIds(env),
        'f4T5ge',
        'px5G39',
        'UiUmxn',
      ].filter(Boolean);
      if (!configuredIds.includes(productId) && !(await knowsProduct(productId))) {
        return new Response(null, { status: 204 });
      }
    } catch {
      return new Response('Product lookup unavailable', { status: 503 });
    }

    const ref = event.data.object.sellerReference;
    if (kind !== 'refund' && (typeof ref !== 'string' || !UUID_RE.test(ref))) {
      return new Response('Missing or invalid Yogi checkout reference', { status: 400 });
    }

    let args;
    try {
      args = parseEventArgs(event, kind, request.headers.get('x-groble-idempotency-key'), env);
    } catch {
      return new Response('Invalid event', { status: 400 });
    }

    try {
      const result = await apply(args);
      if (result === 'mismatch' || result === 'conflict' || (result === 'ignored' && kind !== 'refund')) {
        return new Response('Billing event did not match Yogi checkout', { status: 400 });
      }
      if (!['applied', 'duplicate', 'ignored'].includes(result)) throw new Error('uncommitted');
      return new Response(null, { status: 204 });
    } catch {
      return new Response('Temporarily unavailable', { status: 503 });
    }
  };
}
