#!/usr/bin/env node
// Idempotent operator script to restore v1 Groble Pro subscribers into Yogi v2 DB.
// Reads a local gitignored JSON snapshot and invokes public.yogi_restore_v1_subscription.
// Prints an anonymized restoration summary (zero emails or secrets written to git).
//
// Usage:
//   node scripts/restore_v1_subscribers.mjs <path-to-snapshot.json> [--via-cli]
//
// Snapshot JSON format:
//   [
//     {
//       "email": "subscriber@example.com",
//       "userId": "optional-uuid",
//       "orderRef": "optional-original-groble-sellerReference-uuid",
//       "productId": "f4T5ge",
//       "merchantUid": "groble-order-id",
//       "planTier": "pro",
//       "billingMonths": 1,
//       "priceKrw": 4900,
//       "monthlyBudgetKrw": 4500,
//       "activatedAt": "2026-11-30T00:00:00+09:00",
//       "endsAt": "2026-12-30T00:00:00+09:00",
//       "cancelAtPeriodEnd": false,
//       "usedMicroKrw": 0
//     }
//   ]

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

function anonymizeEmail(email) {
  if (!email || typeof email !== 'string' || !email.includes('@')) return '***';
  const [local, domain] = email.split('@');
  const head = local.slice(0, 2);
  return `${head}***@${domain}`;
}

function sqlLiteral(val) {
  if (val === null || val === undefined) return 'null';
  if (typeof val === 'boolean') return val ? 'true' : 'false';
  if (typeof val === 'number') return String(val);
  return `'${String(val).replace(/'/g, "''")}'`;
}

async function restoreViaRpc(supabaseUrl, serviceRoleKey, record) {
  const res = await fetch(`${supabaseUrl.replace(/\/+$/, '')}/rest/v1/rpc/yogi_restore_v1_subscription`, {
    method: 'POST',
    headers: {
      apikey: serviceRoleKey,
      authorization: `Bearer ${serviceRoleKey}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      p_email: record.email || null,
      p_user_id: record.userId || null,
      p_order_ref: record.orderRef || null,
      p_product_id: record.productId,
      p_merchant_uid: record.merchantUid,
      p_plan_tier: record.planTier || 'pro',
      p_billing_months: record.billingMonths ?? 1,
      p_price_krw: record.priceKrw ?? 4900,
      p_monthly_budget_krw: record.monthlyBudgetKrw ?? 4500,
      p_activated_at: record.activatedAt,
      p_ends_at: record.endsAt,
      p_cancel_at_period_end: Boolean(record.cancelAtPeriodEnd),
      p_used_micro_krw: record.usedMicroKrw ?? 0,
    }),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`RPC HTTP ${res.status}: ${text}`);
  return JSON.parse(text);
}

function restoreViaSupabaseCli(record) {
  const sql = `select public.yogi_restore_v1_subscription(
    p_email => ${sqlLiteral(record.email || null)},
    p_user_id => ${record.userId ? `${sqlLiteral(record.userId)}::uuid` : 'null'},
    p_order_ref => ${record.orderRef ? `${sqlLiteral(record.orderRef)}::uuid` : 'null'},
    p_product_id => ${sqlLiteral(record.productId)},
    p_merchant_uid => ${sqlLiteral(record.merchantUid)},
    p_plan_tier => ${sqlLiteral(record.planTier || 'pro')},
    p_billing_months => ${sqlLiteral(record.billingMonths ?? 1)},
    p_price_krw => ${sqlLiteral(record.priceKrw ?? 4900)},
    p_monthly_budget_krw => ${sqlLiteral(record.monthlyBudgetKrw ?? 4500)},
    p_activated_at => ${sqlLiteral(record.activatedAt)}::timestamptz,
    p_ends_at => ${sqlLiteral(record.endsAt)}::timestamptz,
    p_cancel_at_period_end => ${sqlLiteral(Boolean(record.cancelAtPeriodEnd))},
    p_used_micro_krw => ${sqlLiteral(record.usedMicroKrw ?? 0)}::bigint
  ) as result;`;

  const out = execFileSync('supabase', ['db', 'query', '--linked', '-o', 'json', sql], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const jsonStart = out.indexOf('{');
  const parsed = JSON.parse(out.slice(jsonStart));
  return parsed?.rows?.[0]?.result;
}

async function main() {
  const args = process.argv.slice(2);
  const viaCli = args.includes('--via-cli');
  const dryRun = args.includes('--dry-run');
  const snapshotPath = args.find((a) => !a.startsWith('--'));
  if (!snapshotPath) {
    console.error('Usage: node scripts/restore_v1_subscribers.mjs <snapshot.json> [--via-cli] [--dry-run]');
    process.exit(1);
  }

  const raw = fs.readFileSync(path.resolve(snapshotPath), 'utf8');
  const records = JSON.parse(raw);
  if (!Array.isArray(records)) {
    throw new Error('Snapshot JSON must be an array of subscriber objects.');
  }

  const supabaseUrl = process.env.SUPABASE_URL?.trim();
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  const useCli = viaCli || !(supabaseUrl && serviceRoleKey);

  console.log(`Restoring ${records.length} subscriber record(s) via ${dryRun ? 'DRY RUN' : (useCli ? 'Supabase CLI' : 'Supabase RPC')}...`);

  let restored = 0;
  let failed = 0;
  for (const rec of records) {
    const label = `${anonymizeEmail(rec.email)} [${rec.productId} / ${rec.billingMonths || 1}mo / ${rec.priceKrw} KRW]`;
    if (dryRun) {
      console.log(`  [DRY RUN] ${label} -> merchantUid=${rec.merchantUid} endsAt=${rec.endsAt}`);
      continue;
    }
    try {
      const res = useCli
        ? restoreViaSupabaseCli(rec)
        : await restoreViaRpc(supabaseUrl, serviceRoleKey, rec);
      if (res?.ok) {
        restored += 1;
        console.log(`  ✓ Restored ${label} -> plan=${res.status?.plan}, budget=${res.status?.usage?.limit} ${res.status?.usage?.unit}, orderRef=${res.orderRef}`);
      } else {
        failed += 1;
        console.error(`  ✗ Skipped ${label} -> reason=${res?.reason || 'unknown'}`);
      }
    } catch (err) {
      failed += 1;
      console.error(`  ✗ Failed ${label} -> ${err?.message || err}`);
    }
  }

  console.log(`\nSummary: ${restored} restored, ${failed} failed (total ${records.length}).`);
  if (failed > 0) process.exit(2);
}

main().catch((err) => {
  console.error(err?.message || err);
  process.exit(1);
});
