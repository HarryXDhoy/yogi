// Polar.sh Standard Webhooks receiver: HMAC-SHA256 verification & idempotent USD subscription + one-time top-up lifecycle.
// Maps USD Pro ($7.99 / $79.90), Max ($15.99 / $159.90), and extra credit packs ($3.99 / $7.99) into Yogi's unified credit ledger.
const encoder = new TextEncoder();
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_BYTES = 256 * 1024;
const KRW_PER_USD = 1400;

const EVENT_KINDS = new Map([
  ['order.paid', 'paid'],
  ['order.refunded', 'refund'],
  ['subscription.active', 'paid'],
  ['subscription.updated', 'updated'],
  ['subscription.uncanceled', 'updated'],
  ['subscription.canceled', 'cancel'],
  ['subscription.revoked', 'terminated'],
]);

function decodeBase64(b64) {
  try {
    const clean = b64.replace(/-/g, '+').replace(/_/g, '/');
    const pad = '='.repeat((4 - (clean.length % 4)) % 4);
    const bin = atob(clean + pad);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  } catch {
    return null;
  }
}

function candidateSecretKeys(secret) {
  const keys = [encoder.encode(secret)];
  for (const prefix of ['whsec_', 'polar_whs_']) {
    if (secret.startsWith(prefix)) {
      const stripped = secret.slice(prefix.length);
      const decoded = decodeBase64(stripped);
      if (decoded && decoded.length > 0) keys.push(decoded);
      keys.push(encoder.encode(stripped));
    }
  }
  return keys;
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

export async function verifyPolarSignature(headers, bodyBytes, secret, nowMs = Date.now()) {
  const id = headers.get('webhook-id')?.trim();
  const ts = headers.get('webhook-timestamp')?.trim();
  const sigHeader = headers.get('webhook-signature')?.trim();
  if (!id || !ts || !/^\d{9,12}$/.test(ts) || !sigHeader) return false;
  if (Math.abs(Number(ts) - nowMs / 1000) > 300) return false;

  const prefix = encoder.encode(`${id}.${ts}.`);
  const payload = new Uint8Array(prefix.length + bodyBytes.length);
  payload.set(prefix);
  payload.set(bodyBytes, prefix.length);

  const signatures = sigHeader
    .split(/\s+/)
    .map((part) => part.trim())
    .filter((part) => part.startsWith('v1,'))
    .map((part) => decodeBase64(part.slice(3)))
    .filter(Boolean);

  if (!signatures.length) return false;

  for (const keyBytes of candidateSecretKeys(secret)) {
    const key = await crypto.subtle.importKey('raw', keyBytes, { name: 'HMAC', hash: 'SHA-256' }, false, ['verify']);
    for (const sigBytes of signatures) {
      if (await crypto.subtle.verify('HMAC', key, sigBytes, payload)) {
        return true;
      }
    }
  }
  return false;
}

function resolvePolarProductCatalog(env) {
  const map = new Map();
  const add = (id, tier, months, priceMinor, budgetKrw) => {
    const clean = id?.trim();
    if (!clean) return;
    map.set(clean, { orderKind: 'subscription', tier, months, priceMinor, monthlyBudgetKrw: budgetKrw });
  };
  const addTopup = (id, packId, priceMinor, credits) => {
    const clean = id?.trim();
    if (!clean) return;
    if (!map.has(clean)) {
      map.set(clean, {
        orderKind: 'topup',
        packId,
        tier: packId.startsWith('free_') ? 'free' : 'pro',
        months: 1,
        priceMinor,
        monthlyBudgetKrw: credits,
        creditGrantMicro: credits * 1_000_000,
      });
    }
  };
  add(env('POLAR_PRO_MONTHLY_PRODUCT_ID'), 'pro', 1, 799, 8900);
  add(env('POLAR_PRO_ANNUAL_PRODUCT_ID'), 'pro', 12, 7990, 8900);
  add(env('POLAR_MAX_MONTHLY_PRODUCT_ID'), 'max', 1, 1599, 18900);
  add(env('POLAR_MAX_ANNUAL_PRODUCT_ID'), 'max', 12, 15990, 18900);
  addTopup(env('POLAR_TOPUP_SMALL_PRODUCT_ID'), 'pro_s', 399, 4500);
  addTopup(env('POLAR_TOPUP_LARGE_PRODUCT_ID'), 'pro_l', 799, 9500);
  addTopup(env('POLAR_TOPUP_FREE_SMALL_PRODUCT_ID'), 'free_s', 399, 1500);
  addTopup(env('POLAR_TOPUP_FREE_LARGE_PRODUCT_ID'), 'free_l', 799, 3500);
  return map;
}

function safeIso(val, fallbackIso) {
  if (typeof val === 'string' && Number.isFinite(Date.parse(val))) {
    return new Date(val).toISOString();
  }
  return fallbackIso;
}

function parsePolarEvent(event, kind, webhookId, env) {
  const data = event?.data;
  if (!data || typeof data !== 'object') throw new Error('invalid_event');

  const sub = data.subscription && typeof data.subscription === 'object' ? data.subscription : data;
  const subMeta = sub.metadata && typeof sub.metadata === 'object' ? sub.metadata : {};
  const dataMeta = data.metadata && typeof data.metadata === 'object' ? data.metadata : {};
  const meta = { ...subMeta, ...dataMeta };
  const productId = String(
    data.product_id || data.product?.id || sub.product_id || data.items?.[0]?.product_id || ''
  ).trim();
  if (!productId) throw new Error('missing_product_id');

  const catalog = resolvePolarProductCatalog(env);
  const spec = catalog.get(productId);
  if (catalog.size > 0 && !spec) {
    return null;
  }
  const isTopup = spec?.orderKind === 'topup'
    || String(meta.yogi_order_kind || meta.order_kind || '').toLowerCase() === 'topup';
  const interval = String(data.recurring_interval || sub.recurring_interval || '').toLowerCase();
  const packId = isTopup
    ? (String(meta.yogi_pack_id || meta.pack_id || spec?.packId || 'pro_s').trim() || 'pro_s')
    : null;
  const rawGrantMicro = Number(meta.yogi_credit_grant_micro ?? meta.credit_grant_micro);
  const creditGrantMicro = isTopup
    ? (Number.isSafeInteger(rawGrantMicro) && rawGrantMicro > 0
        ? rawGrantMicro
        : (spec?.creditGrantMicro || 1_500_000_000))
    : null;
  const tier = isTopup
    ? (packId?.startsWith('free_') ? 'free' : 'pro')
    : (spec?.tier || (String(meta.yogi_tier || '').toLowerCase() === 'max' ? 'max' : 'pro'));
  const months = isTopup ? 1 : (spec?.months || (interval === 'year' ? 12 : 1));
  const monthlyBudgetKrw = isTopup
    ? Math.max(1, Math.floor(creditGrantMicro / 1_000_000))
    : (spec?.monthlyBudgetKrw || (tier === 'max' ? 18900 : 8900));

  const rawRef = typeof meta.yogi_order_ref === 'string' && UUID_RE.test(meta.yogi_order_ref) ? meta.yogi_order_ref : null;
  const candidateUserId = meta.yogi_user_id
    || data.customer?.external_id
    || data.external_customer_id
    || sub.customer?.external_id
    || null;
  const rawUserId = typeof candidateUserId === 'string' && UUID_RE.test(candidateUserId) ? candidateUserId : null;

  const rawEmail = data.customer?.email || sub.customer?.email || data.user?.email || null;
  const buyerEmail = typeof rawEmail === 'string' && rawEmail.includes('@') && rawEmail.length <= 254
    ? rawEmail.trim().toLowerCase()
    : null;

  const nowIso = new Date().toISOString();
  const occurredAt = safeIso(event.timestamp || data.modified_at || data.created_at, nowIso);
  const activatedAt = safeIso(sub.current_period_start || sub.started_at || data.created_at, occurredAt);

  const fallbackEnd = new Date(Date.parse(activatedAt) + months * 31 * 86400_000).toISOString();
  const endsAt = isTopup ? null : safeIso(sub.current_period_end || sub.ends_at || sub.ended_at, fallbackEnd);

  const fallbackPriceMinor = spec?.priceMinor ?? (
    isTopup
      ? (packId?.endsWith('_l') ? 799 : 399)
      : (months === 12 ? (tier === 'max' ? 15990 : 7990) : (tier === 'max' ? 1599 : 799))
  );
  const rawAmountMinor = kind === 'refund'
    ? Number(data.refunded_amount ?? data.total_amount ?? data.net_amount ?? data.amount ?? fallbackPriceMinor)
    : Number(data.total_amount ?? data.net_amount ?? data.amount ?? fallbackPriceMinor);
  const priceMinor = Number.isFinite(rawAmountMinor) && rawAmountMinor > 0 ? Math.round(rawAmountMinor) : fallbackPriceMinor;
  const priceKrw = Math.max(Math.round((priceMinor / 100) * KRW_PER_USD), kind === 'refund' ? 1 : monthlyBudgetKrw);

  const externalSubId = isTopup
    ? null
    : (String(data.subscription_id || (event.type.startsWith('subscription.') ? data.id : '') || sub.id || '').trim() || null);
  const periodMarker = activatedAt.slice(0, 10);
  const merchantUid = !isTopup && externalSubId
    ? `polar_sub_${externalSubId}_${periodMarker}`
    : `polar_ord_${String(data.id || webhookId)}`;

  return {
    p_event_id: `polar_${webhookId}`,
    p_delivery_key: `polar_${webhookId}`,
    p_kind: kind,
    p_ref: rawRef,
    p_user_id: rawUserId,
    p_product_id: productId,
    p_external_subscription_id: externalSubId,
    p_merchant_uid: merchantUid,
    p_plan_tier: tier,
    p_billing_months: months,
    p_price_minor: priceMinor,
    p_price_krw: priceKrw,
    p_monthly_budget_krw: monthlyBudgetKrw,
    p_activated_at: activatedAt,
    p_occurred_at: occurredAt,
    p_ends_at: endsAt,
    p_cancel_at_period_end: isTopup ? false : Boolean(sub.cancel_at_period_end || kind === 'cancel'),
    p_buyer_email: buyerEmail,
    p_order_kind: isTopup ? 'topup' : 'subscription',
    p_pack_id: packId,
    p_credit_grant_micro: creditGrantMicro,
  };
}

export function createPolarWebhook({ env, apply, now = Date.now }) {
  return async (request) => {
    if (request.method !== 'POST') return new Response(null, { status: 405, headers: { Allow: 'POST' } });
    const secret = env('POLAR_WEBHOOK_SECRET')?.trim();
    if (!secret) return new Response('Polar webhook not configured', { status: 503 });

    const body = await readBodyBytes(request);
    if (!body) return new Response(null, { status: 413 });
    if (!(await verifyPolarSignature(request.headers, body, secret, now()))) {
      return new Response(null, { status: 401 });
    }

    let event, kind;
    try {
      event = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(body));
      kind = EVENT_KINDS.get(event?.type);
      if (!kind) return new Response(null, { status: 204 });
    } catch {
      return new Response('Invalid Polar event', { status: 400 });
    }

    const webhookId = request.headers.get('webhook-id')?.trim() || '';
    let args;
    try {
      args = parsePolarEvent(event, kind, webhookId, env);
    } catch {
      return new Response('Invalid Polar event payload', { status: 400 });
    }
    if (!args) return new Response(null, { status: 204 });

    try {
      const result = await apply(args);
      if (result === 'mismatch') {
        return new Response('Polar billing event could not be matched to a Yogi account', { status: 400 });
      }
      if (!['applied', 'duplicate', 'ignored'].includes(result)) {
        throw new Error('uncommitted');
      }
      return new Response(null, { status: 204 });
    } catch {
      return new Response('Temporarily unavailable', { status: 503 });
    }
  };
}
