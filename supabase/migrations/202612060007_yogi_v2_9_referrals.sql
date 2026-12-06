-- Yogi v2.9.0 Migration: Unlimited Paid Referral Program & Credit Milestones
-- Additive migration on top of 202612060006_yogi_v2_7_billing_cycle_switch.sql.
-- Preserves 100% of existing weekly/monthly credit buckets, top-up packs, and billing cycle switch behavior.
-- Referral credit rewards grant directly into Yogi's rollover extra credit wallet (yogi.accounts.extra_credit_micro),
-- which yogi.resolve_window / yogi_reserve_step / yogi_settle_step consume seamlessly with zero expiration.
-- Zero scheduled-routine tables.

begin;

-- 1. Referral tables in yogi schema (strict RLS: service_role RPC access only, zero client policies)
create table if not exists yogi.referral_codes (
  user_id uuid primary key references auth.users(id) on delete cascade,
  code text not null unique check (code ~ '^[A-Z2-9]{6,16}$'),
  created_at timestamptz not null default now()
);

create table if not exists yogi.referrals (
  id uuid primary key default gen_random_uuid(),
  referrer_user_id uuid not null references auth.users(id) on delete cascade,
  referred_user_id uuid not null unique references auth.users(id) on delete cascade,
  code text not null,
  status text not null default 'attributed' check (status in ('attributed', 'qualified', 'revoked')),
  qualified_event_id text unique,
  qualified_plan_tier text check (qualified_plan_tier is null or qualified_plan_tier in ('pro', 'max')),
  attributed_at timestamptz not null default now(),
  qualified_at timestamptz,
  constraint yogi_no_self_referral check (referrer_user_id <> referred_user_id)
);

create index if not exists idx_yogi_referrals_referrer_status
  on yogi.referrals(referrer_user_id, status);

create table if not exists yogi.referral_rewards (
  id uuid primary key default gen_random_uuid(),
  referrer_user_id uuid not null references auth.users(id) on delete cascade,
  referred_user_id uuid references auth.users(id) on delete set null,
  reward_key text not null unique,
  reward_kind text not null check (reward_kind in ('pro_month', 'max_month_milestone', 'max_year_milestone')),
  credits_micro_krw bigint not null check (credits_micro_krw > 0),
  source_event_id text,
  created_at timestamptz not null default now()
);

create index if not exists idx_yogi_referral_rewards_referrer
  on yogi.referral_rewards(referrer_user_id, created_at desc);

alter table yogi.referral_codes enable row level security;
alter table yogi.referrals enable row level security;
alter table yogi.referral_rewards enable row level security;

revoke all on table yogi.referral_codes, yogi.referrals, yogi.referral_rewards
  from public, anon, authenticated;

-- 2. RPC: Get or create collision-safe referral code & live milestone summary
create or replace function public.yogi_get_or_create_referral_summary(p_user_id uuid)
returns jsonb language plpgsql security definer set search_path = public, yogi as $$
declare
  c_alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  c_byte_indices constant integer[] := array[0, 1, 2, 3, 4, 5, 7, 9];
  v_code text;
  v_candidate text;
  v_raw bytea;
  v_attempt integer;
  v_pos integer;
  v_idx integer;
  v_qualified_count integer := 0;
  v_pending_count integer := 0;
  v_total_earned_micro bigint := 0;
  v_total_earned_credits bigint := 0;
  v_referred_by_code text := null;
  v_five_reached boolean := false;
  v_ten_reached boolean := false;
  v_next_milestone jsonb := null;
begin
  if p_user_id is null then
    raise exception 'Invalid user_id' using errcode = '22023';
  end if;

  insert into yogi.accounts(user_id) values (p_user_id) on conflict do nothing;

  select rc.code into v_code
  from yogi.referral_codes rc
  where rc.user_id = p_user_id;

  if v_code is null then
    for v_attempt in 1..24 loop
      v_raw := decode(replace(gen_random_uuid()::text, '-', ''), 'hex');
      v_candidate := '';
      for v_pos in 1..8 loop
        v_idx := (get_byte(v_raw, c_byte_indices[v_pos]) % 32) + 1;
        v_candidate := v_candidate || substr(c_alphabet, v_idx, 1);
      end loop;

      insert into yogi.referral_codes(user_id, code)
      values (p_user_id, v_candidate)
      on conflict do nothing;

      select rc.code into v_code
      from yogi.referral_codes rc
      where rc.user_id = p_user_id;

      exit when v_code is not null;
    end loop;

    if v_code is null then
      raise exception 'Failed to generate unique referral code' using errcode = '55000';
    end if;
  end if;

  select
    count(*) filter (where r.status = 'qualified')::integer,
    count(*) filter (where r.status = 'attributed')::integer
  into v_qualified_count, v_pending_count
  from yogi.referrals r
  where r.referrer_user_id = p_user_id;

  select coalesce(sum(rw.credits_micro_krw), 0)::bigint
  into v_total_earned_micro
  from yogi.referral_rewards rw
  where rw.referrer_user_id = p_user_id;

  v_total_earned_credits := floor(v_total_earned_micro::numeric / 1000000)::bigint;

  select r.code into v_referred_by_code
  from yogi.referrals r
  where r.referred_user_id = p_user_id
    and r.status in ('attributed', 'qualified')
  limit 1;

  v_five_reached := (v_qualified_count >= 5) or exists (
    select 1 from yogi.referral_rewards rw
    where rw.reward_key = 'ref_milestone_5:' || p_user_id::text
  );

  v_ten_reached := (v_qualified_count >= 10) or exists (
    select 1 from yogi.referral_rewards rw
    where rw.reward_key = 'ref_milestone_10:' || p_user_id::text
  );

  if v_qualified_count < 5 then
    v_next_milestone := jsonb_build_object(
      'target', 5,
      'rewardCredits', 18900,
      'remaining', 5 - v_qualified_count
    );
  elsif v_qualified_count < 10 then
    v_next_milestone := jsonb_build_object(
      'target', 10,
      'rewardCredits', 226800,
      'remaining', 10 - v_qualified_count
    );
  else
    v_next_milestone := null;
  end if;

  return jsonb_build_object(
    'code', v_code,
    'inviteUrl', 'https://yogi-yogi.vercel.app/?ref=' || v_code,
    'qualifiedCount', v_qualified_count,
    'pendingCount', v_pending_count,
    'totalEarnedCredits', v_total_earned_credits,
    'nextMilestone', v_next_milestone,
    'milestones', jsonb_build_object(
      'fiveReached', v_five_reached,
      'tenReached', v_ten_reached
    ),
    'referredByCode', v_referred_by_code
  );
end;
$$;

-- 3. RPC: Claim a friend's referral code before first paid Pro/Max subscription
create or replace function public.yogi_claim_referral(
  p_referred_user_id uuid,
  p_code text
) returns jsonb language plpgsql security definer set search_path = public, yogi as $$
declare
  v_code text := upper(trim(coalesce(p_code, '')));
  v_referrer_user_id uuid;
begin
  if p_referred_user_id is null then
    return jsonb_build_object('ok', false, 'error', 'invalid_user');
  end if;

  if v_code !~ '^[A-Z2-9]{6,16}$' then
    return jsonb_build_object('ok', false, 'error', 'invalid_code');
  end if;

  insert into yogi.accounts(user_id) values (p_referred_user_id) on conflict do nothing;
  perform 1 from yogi.accounts where user_id = p_referred_user_id for update;

  select rc.user_id into v_referrer_user_id
  from yogi.referral_codes rc
  where rc.code = v_code;

  if v_referrer_user_id is null then
    return jsonb_build_object('ok', false, 'error', 'invalid_code');
  end if;

  if v_referrer_user_id = p_referred_user_id then
    return jsonb_build_object('ok', false, 'error', 'self_referral');
  end if;

  if exists (select 1 from yogi.referrals r where r.referred_user_id = p_referred_user_id) then
    return jsonb_build_object('ok', false, 'error', 'already_claimed');
  end if;

  if exists (
    select 1 from yogi.entitlements e
    where e.user_id = p_referred_user_id
      and (e.plan in ('pro', 'max') or e.paid_amount_krw > 0)
  ) or exists (
    select 1
    from yogi.billing_events be
    left join yogi.billing_orders bo on bo.ref = be.order_ref
    where be.user_id = p_referred_user_id
      and be.kind = 'paid'
      and coalesce(bo.order_kind, 'subscription') = 'subscription'
      and coalesce(bo.plan_tier, 'pro') in ('pro', 'max')
  ) then
    return jsonb_build_object('ok', false, 'error', 'already_paid');
  end if;

  insert into yogi.referrals(referrer_user_id, referred_user_id, code, status)
  values (v_referrer_user_id, p_referred_user_id, v_code, 'attributed')
  on conflict (referred_user_id) do nothing;

  if not found then
    return jsonb_build_object('ok', false, 'error', 'already_claimed');
  end if;

  return jsonb_build_object(
    'ok', true,
    'claimed', true,
    'code', v_code
  );
end;
$$;

-- 4. Internal atomic helper: qualify pending referral & grant rollover credits on first paid Pro/Max subscription
create or replace function yogi.grant_referral_rewards_for_paid_sub(
  p_referred_user_id uuid,
  p_plan_tier text,
  p_event_id text
) returns jsonb language plpgsql security definer set search_path = public, yogi as $$
declare
  v_ref yogi.referrals%rowtype;
  v_reward_id uuid;
  v_qualified_count integer := 0;
  v_total_grant bigint := 0;
  v_base_key text;
  v_m5_key text;
  v_m10_key text;
begin
  if p_referred_user_id is null
     or p_plan_tier not in ('pro', 'max')
     or nullif(trim(coalesce(p_event_id, '')), '') is null then
    return jsonb_build_object('granted', false, 'reason', 'ineligible');
  end if;

  -- Lock pending attributed referral row; renewals will not match because status is already 'qualified'
  select * into v_ref
  from yogi.referrals r
  where r.referred_user_id = p_referred_user_id
    and r.status = 'attributed'
  for update;

  if not found then
    return jsonb_build_object('granted', false, 'reason', 'no_pending_referral');
  end if;

  if v_ref.referrer_user_id = p_referred_user_id then
    return jsonb_build_object('granted', false, 'reason', 'self_referral');
  end if;

  -- Serialize milestone threshold checks per referrer across concurrent paid webhooks
  perform 1 from yogi.referral_codes rc
  where rc.user_id = v_ref.referrer_user_id
  for update;

  update yogi.referrals
  set status = 'qualified',
      qualified_at = now(),
      qualified_plan_tier = p_plan_tier,
      qualified_event_id = p_event_id
  where id = v_ref.id
    and status = 'attributed';

  if not found then
    return jsonb_build_object('granted', false, 'reason', 'already_qualified');
  end if;

  -- Base reward: +8,900 credits (Pro 1 month = 8,900,000,000 micro_krw), unlimited per unique referred user
  v_base_key := 'ref_base:' || p_referred_user_id::text;
  insert into yogi.referral_rewards(
    referrer_user_id, referred_user_id, reward_key, reward_kind, credits_micro_krw, source_event_id
  ) values (
    v_ref.referrer_user_id, p_referred_user_id, v_base_key, 'pro_month', 8900000000, p_event_id
  )
  on conflict (reward_key) do nothing
  returning id into v_reward_id;

  if v_reward_id is not null then
    v_total_grant := v_total_grant + 8900000000;
  end if;

  select count(*)::integer into v_qualified_count
  from yogi.referrals r
  where r.referrer_user_id = v_ref.referrer_user_id
    and r.status = 'qualified';

  -- Milestone 5: +18,900 credits (Max 1 month = 18,900,000,000 micro_krw), awarded once per referrer
  if v_qualified_count >= 5 then
    v_reward_id := null;
    v_m5_key := 'ref_milestone_5:' || v_ref.referrer_user_id::text;
    insert into yogi.referral_rewards(
      referrer_user_id, referred_user_id, reward_key, reward_kind, credits_micro_krw, source_event_id
    ) values (
      v_ref.referrer_user_id, p_referred_user_id, v_m5_key, 'max_month_milestone', 18900000000, p_event_id
    )
    on conflict (reward_key) do nothing
    returning id into v_reward_id;

    if v_reward_id is not null then
      v_total_grant := v_total_grant + 18900000000;
    end if;
  end if;

  -- Milestone 10: +226,800 credits (Max 1 year = 226,800,000,000 micro_krw), awarded once per referrer
  if v_qualified_count >= 10 then
    v_reward_id := null;
    v_m10_key := 'ref_milestone_10:' || v_ref.referrer_user_id::text;
    insert into yogi.referral_rewards(
      referrer_user_id, referred_user_id, reward_key, reward_kind, credits_micro_krw, source_event_id
    ) values (
      v_ref.referrer_user_id, p_referred_user_id, v_m10_key, 'max_year_milestone', 226800000000, p_event_id
    )
    on conflict (reward_key) do nothing
    returning id into v_reward_id;

    if v_reward_id is not null then
      v_total_grant := v_total_grant + 226800000000;
    end if;
  end if;

  -- Credit referrer's rollover extra credit wallet atomically (yogi.accounts.extra_credit_micro)
  if v_total_grant > 0 then
    insert into yogi.accounts(user_id, extra_credit_micro)
    values (v_ref.referrer_user_id, v_total_grant)
    on conflict (user_id) do update
      set extra_credit_micro = yogi.accounts.extra_credit_micro + excluded.extra_credit_micro;
  end if;

  return jsonb_build_object(
    'granted', (v_total_grant > 0),
    'referrerUserId', v_ref.referrer_user_id,
    'qualifiedCount', v_qualified_count,
    'grantedMicroKrw', v_total_grant
  );
end;
$$;

-- 5. Hook yogi_apply_groble_event (exact signature & logic from 202612060005 preserved verbatim + referral hook on paid subscription)
create or replace function public.yogi_apply_groble_event(
  p_event_id text,
  p_delivery_key text,
  p_kind text,
  p_ref uuid,
  p_product_id text,
  p_merchant_uid text,
  p_activated_at timestamptz,
  p_occurred_at timestamptz,
  p_ends_at timestamptz,
  p_amount integer,
  p_billing_months integer,
  p_buyer_email text default null,
  p_order_kind text default null
) returns text language plpgsql security definer set search_path = '' as $$
declare
  ord yogi.billing_orders%rowtype;
  ent yogi.entitlements%rowtype;
  paid_ev yogi.billing_events%rowtype;
  target_user uuid;
  total_refunded integer;
  keep_ratio numeric;
  new_end timestamptz;
  is_topup boolean := false;
  grant_micro bigint := 0;
  deduct_micro bigint := 0;
begin
  if exists (select 1 from yogi.billing_events where event_id = p_event_id or delivery_key = p_delivery_key) then
    return 'duplicate';
  end if;

  if p_kind = 'refund' then
    select * into paid_ev from yogi.billing_events
    where merchant_uid = p_merchant_uid and kind = 'paid'
    order by occurred_at desc limit 1;
    if not found then
      return 'ignored';
    end if;
    target_user := paid_ev.user_id;
    select * into ord from yogi.billing_orders where ref = paid_ev.order_ref;
    is_topup := (coalesce(ord.order_kind, p_order_kind, 'subscription') = 'topup');
  else
    select * into ord from yogi.billing_orders where ref = p_ref;
    if not found and nullif(trim(p_merchant_uid), '') is not null then
      select o.* into ord
      from yogi.billing_events e
      join yogi.billing_orders o on o.ref = e.order_ref
      where e.merchant_uid = p_merchant_uid
        and o.product_id = p_product_id
      order by e.occurred_at desc
      limit 1;
    end if;
    if not found and nullif(trim(p_buyer_email), '') is not null then
      select o.* into ord
      from auth.users u
      join yogi.billing_orders o on o.user_id = u.id
      where lower(u.email) = lower(trim(p_buyer_email))
        and o.product_id = p_product_id
        and o.order_kind = 'subscription'
        and exists (
          select 1 from yogi.billing_events e
          where e.order_ref = o.ref and e.event_id like 'v1_restore_%'
        )
      order by o.created_at desc
      limit 1;

      if found and p_ref is not null then
        insert into yogi.billing_orders(
          ref, user_id, plan_tier, product_id, price_krw, monthly_budget_krw, billing_months, provider, currency, price_minor, order_kind
        ) values (
          p_ref, ord.user_id, ord.plan_tier, ord.product_id, ord.price_krw, ord.monthly_budget_krw, ord.billing_months, 'groble', 'KRW', ord.price_krw, 'subscription'
        ) on conflict (ref) do nothing;
        select * into ord from yogi.billing_orders where ref = p_ref;
        update yogi.entitlements
        set active_order_ref = p_ref, updated_at = now()
        where user_id = ord.user_id;
      end if;
    end if;
    if not found then
      return 'mismatch';
    end if;
    if ord.product_id <> p_product_id then
      return 'mismatch';
    end if;

    is_topup := (coalesce(ord.order_kind, p_order_kind, 'subscription') = 'topup');
    if is_topup then
      if p_kind = 'paid' and (coalesce(p_amount, 0) <= 0 or p_amount > ord.price_krw) then
        return 'mismatch';
      end if;
    else
      if p_kind = 'paid' and (coalesce(p_amount, 0) <= 0 or p_amount > ord.price_krw or p_billing_months <> ord.billing_months) then
        return 'mismatch';
      end if;
    end if;
    target_user := ord.user_id;
  end if;

  insert into yogi.accounts(user_id) values (target_user) on conflict do nothing;
  perform 1 from yogi.accounts where user_id = target_user for update;

  insert into yogi.billing_events(
    event_id, delivery_key, kind, order_ref, user_id, product_id, merchant_uid,
    billing_months, amount_krw, activated_at, occurred_at, ends_at, provider, currency, price_minor
  ) values (
    p_event_id, p_delivery_key, p_kind, ord.ref, target_user, p_product_id, p_merchant_uid,
    case when is_topup then 1 else p_billing_months end,
    p_amount, p_activated_at, p_occurred_at, p_ends_at, 'groble', 'KRW', p_amount
  );

  -- One-time extra credit top-up fulfillment: credit/debit yogi.accounts.extra_credit_micro WITHOUT touching yogi.entitlements or referrals
  if is_topup then
    grant_micro := coalesce(ord.credit_grant_micro, ord.monthly_budget_krw::bigint * 1000000, 0);
    if p_kind = 'paid' and grant_micro > 0 then
      update yogi.accounts
      set extra_credit_micro = extra_credit_micro + grant_micro
      where user_id = target_user;
    elsif p_kind = 'refund' and grant_micro > 0 then
      if coalesce(ord.price_krw, 0) > 0 and coalesce(p_amount, 0) > 0 and p_amount < ord.price_krw then
        deduct_micro := floor((grant_micro::numeric * p_amount::numeric) / ord.price_krw::numeric)::bigint;
      else
        deduct_micro := grant_micro;
      end if;
      update yogi.accounts
      set extra_credit_micro = greatest(0, extra_credit_micro - deduct_micro)
      where user_id = target_user;
    end if;
    return 'applied';
  end if;

  select * into ent from yogi.entitlements where user_id = target_user for update;

  if p_kind = 'paid' then
    insert into yogi.entitlements(
      user_id, plan, billing_months, monthly_budget_krw, paid_amount_krw, refunded_amount_krw,
      active_order_ref, active_merchant_uid, period_starts_at, original_ends_at, period_ends_at,
      cancel_at_period_end, provider, currency, price_minor, updated_at
    ) values (
      target_user, ord.plan_tier, ord.billing_months, ord.monthly_budget_krw, p_amount, 0,
      ord.ref, p_merchant_uid, p_activated_at, p_ends_at, p_ends_at, false, 'groble', 'KRW', p_amount, now()
    ) on conflict (user_id) do update set
      plan = excluded.plan,
      billing_months = excluded.billing_months,
      monthly_budget_krw = excluded.monthly_budget_krw,
      paid_amount_krw = excluded.paid_amount_krw,
      refunded_amount_krw = 0,
      active_order_ref = excluded.active_order_ref,
      active_merchant_uid = excluded.active_merchant_uid,
      period_starts_at = excluded.period_starts_at,
      original_ends_at = excluded.original_ends_at,
      period_ends_at = excluded.period_ends_at,
      cancel_at_period_end = false,
      provider = 'groble',
      currency = 'KRW',
      price_minor = excluded.price_minor,
      updated_at = now();

    if not is_topup and ord.plan_tier in ('pro', 'max') then
      perform yogi.grant_referral_rewards_for_paid_sub(target_user, ord.plan_tier, p_event_id);
    end if;

  elsif p_kind = 'cancel' then
    if found and ent.active_order_ref = ord.ref then
      update yogi.entitlements
      set cancel_at_period_end = true,
          period_ends_at = coalesce(p_ends_at, period_ends_at),
          updated_at = now()
      where user_id = target_user;
    end if;

  elsif p_kind = 'retry' then
    if found and ent.active_order_ref = ord.ref and p_ends_at is not null then
      update yogi.entitlements
      set period_ends_at = greatest(coalesce(period_ends_at, p_ends_at), p_ends_at),
          updated_at = now()
      where user_id = target_user;
    end if;

  elsif p_kind = 'terminated' then
    if found and ent.active_order_ref = ord.ref then
      update yogi.entitlements
      set plan = 'free',
          period_ends_at = least(coalesce(period_ends_at, p_ends_at), coalesce(p_ends_at, now())),
          cancel_at_period_end = true,
          updated_at = now()
      where user_id = target_user;
    end if;

  elsif p_kind = 'refund' then
    if found and ent.active_merchant_uid = p_merchant_uid and ent.paid_amount_krw > 0 then
      total_refunded := least(ent.paid_amount_krw, ent.refunded_amount_krw + coalesce(p_amount, 0));
      if total_refunded >= ent.paid_amount_krw then
        update yogi.entitlements
        set plan = 'free',
            refunded_amount_krw = total_refunded,
            period_ends_at = least(coalesce(period_ends_at, now()), now()),
            cancel_at_period_end = true,
            updated_at = now()
        where user_id = target_user;
      else
        keep_ratio := (ent.paid_amount_krw - total_refunded)::numeric / ent.paid_amount_krw::numeric;
        new_end := ent.period_starts_at + ((ent.original_ends_at - ent.period_starts_at) * keep_ratio);
        update yogi.entitlements
        set refunded_amount_krw = total_refunded,
            period_ends_at = least(coalesce(period_ends_at, new_end), new_end),
            plan = case when least(coalesce(period_ends_at, new_end), new_end) <= now() then 'free' else plan end,
            updated_at = now()
        where user_id = target_user;
      end if;
    end if;
  end if;

  return 'applied';
end;
$$;

-- 6. Hook yogi_apply_polar_event (exact signature & logic from 202612060005 preserved verbatim + referral hook on paid subscription)
create or replace function public.yogi_apply_polar_event(
  p_event_id text,
  p_delivery_key text,
  p_kind text,
  p_ref uuid,
  p_user_id uuid,
  p_product_id text,
  p_external_subscription_id text,
  p_merchant_uid text,
  p_plan_tier text,
  p_billing_months integer,
  p_price_minor integer,
  p_price_krw integer,
  p_monthly_budget_krw integer,
  p_activated_at timestamptz,
  p_occurred_at timestamptz,
  p_ends_at timestamptz,
  p_cancel_at_period_end boolean default false,
  p_buyer_email text default null,
  p_order_kind text default null,
  p_pack_id text default null,
  p_credit_grant_micro bigint default null
) returns text language plpgsql security definer set search_path = '' as $$
declare
  ord yogi.billing_orders%rowtype;
  ent yogi.entitlements%rowtype;
  paid_ev yogi.billing_events%rowtype;
  target_user uuid;
  eff_ref uuid;
  eff_tier text;
  eff_months integer;
  eff_budget integer;
  eff_price_krw integer;
  eff_order_kind text;
  eff_pack_id text;
  grant_micro bigint := 0;
  deduct_micro bigint := 0;
  total_refunded integer;
  keep_ratio numeric;
  new_end timestamptz;
begin
  if exists (select 1 from yogi.billing_events where event_id = p_event_id or delivery_key = p_delivery_key) then
    return 'duplicate';
  end if;

  if p_kind = 'refund' then
    select * into paid_ev from yogi.billing_events
    where provider = 'polar'
      and ((merchant_uid = p_merchant_uid and kind = 'paid')
        or (p_external_subscription_id is not null and external_subscription_id = p_external_subscription_id and kind = 'paid'))
    order by occurred_at desc limit 1;
    if not found then
      return 'ignored';
    end if;
    target_user := paid_ev.user_id;
    select * into ord from yogi.billing_orders where ref = paid_ev.order_ref;
    eff_ref := ord.ref;
    eff_order_kind := coalesce(ord.order_kind, p_order_kind, 'subscription');
  else
    if p_ref is not null then
      select * into ord from yogi.billing_orders where ref = p_ref;
    end if;
    if not found and nullif(trim(p_external_subscription_id), '') is not null then
      select * into ent from yogi.entitlements where external_subscription_id = trim(p_external_subscription_id);
      if found then
        target_user := ent.user_id;
        if ent.active_order_ref is not null then
          select * into ord from yogi.billing_orders where ref = ent.active_order_ref;
        end if;
      end if;
    end if;
    if target_user is null and ord.user_id is not null then
      target_user := ord.user_id;
    end if;
    if target_user is null and p_user_id is not null then
      select id into target_user from auth.users where id = p_user_id;
    end if;
    if target_user is null and nullif(trim(p_buyer_email), '') is not null then
      select id into target_user
      from auth.users
      where lower(email) = lower(trim(p_buyer_email))
      order by created_at asc
      limit 1;
    end if;

    if target_user is null then
      return 'mismatch';
    end if;

    eff_order_kind := coalesce(ord.order_kind, nullif(trim(p_order_kind), ''), 'subscription');
    eff_pack_id := coalesce(ord.pack_id, nullif(trim(p_pack_id), ''));

    if eff_order_kind = 'topup' then
      grant_micro := coalesce(ord.credit_grant_micro, p_credit_grant_micro, greatest(coalesce(p_monthly_budget_krw, 1500), 1)::bigint * 1000000);
      eff_tier := coalesce(ord.plan_tier, case when eff_pack_id like 'free_%' then 'free' else 'pro' end);
      eff_months := 1;
      eff_budget := greatest(1, floor(grant_micro::numeric / 1000000)::integer);
      eff_price_krw := greatest(coalesce(p_price_krw, ord.price_krw, eff_budget), eff_budget);
    else
      eff_tier := coalesce(nullif(p_plan_tier, ''), ord.plan_tier, 'pro');
      eff_months := coalesce(p_billing_months, ord.billing_months, 1);
      eff_budget := coalesce(p_monthly_budget_krw, ord.monthly_budget_krw, case when eff_tier = 'max' then 18900 else 8900 end);
      eff_price_krw := greatest(coalesce(p_price_krw, ord.price_krw, eff_budget), eff_budget);
    end if;

    if ord.ref is not null then
      eff_ref := ord.ref;
    else
      eff_ref := coalesce(p_ref, gen_random_uuid());
      insert into yogi.billing_orders(
        ref, user_id, plan_tier, product_id, price_krw, monthly_budget_krw, billing_months,
        provider, currency, price_minor, order_kind, pack_id, credit_grant_micro
      ) values (
        eff_ref, target_user, eff_tier, p_product_id, eff_price_krw, eff_budget, eff_months,
        'polar', 'USD', greatest(coalesce(p_price_minor, 1), 1), eff_order_kind,
        case when eff_order_kind = 'topup' then eff_pack_id else null end,
        case when eff_order_kind = 'topup' then grant_micro else null end
      ) on conflict (ref) do nothing;
      select * into ord from yogi.billing_orders where ref = eff_ref;
    end if;
  end if;

  insert into yogi.accounts(user_id) values (target_user) on conflict do nothing;
  perform 1 from yogi.accounts where user_id = target_user for update;

  insert into yogi.billing_events(
    event_id, delivery_key, kind, order_ref, user_id, product_id, merchant_uid,
    billing_months, amount_krw, activated_at, occurred_at, ends_at,
    provider, currency, external_subscription_id, price_minor
  ) values (
    p_event_id, p_delivery_key,
    case when p_kind = 'updated' then 'retry' else p_kind end,
    eff_ref, target_user, p_product_id, p_merchant_uid,
    case when eff_order_kind = 'topup' then 1 else coalesce(p_billing_months, ord.billing_months, 1) end,
    coalesce(p_price_krw, ord.price_krw, 0),
    coalesce(p_activated_at, p_occurred_at, now()),
    coalesce(p_occurred_at, now()),
    case when eff_order_kind = 'topup' then null else p_ends_at end,
    'polar', 'USD',
    case when eff_order_kind = 'topup' then null else nullif(trim(p_external_subscription_id), '') end,
    coalesce(p_price_minor, 0)
  );

  -- One-time extra credit top-up fulfillment: credit/debit yogi.accounts.extra_credit_micro WITHOUT touching yogi.entitlements or referrals
  if eff_order_kind = 'topup' then
    grant_micro := coalesce(ord.credit_grant_micro, p_credit_grant_micro, ord.monthly_budget_krw::bigint * 1000000, 0);
    if p_kind = 'paid' and grant_micro > 0 then
      update yogi.accounts
      set extra_credit_micro = extra_credit_micro + grant_micro
      where user_id = target_user;
    elsif p_kind = 'refund' and grant_micro > 0 then
      if coalesce(ord.price_minor, 0) > 0 and coalesce(p_price_minor, 0) > 0 and p_price_minor < ord.price_minor then
        deduct_micro := floor((grant_micro::numeric * p_price_minor::numeric) / ord.price_minor::numeric)::bigint;
      else
        deduct_micro := grant_micro;
      end if;
      update yogi.accounts
      set extra_credit_micro = greatest(0, extra_credit_micro - deduct_micro)
      where user_id = target_user;
    end if;
    return 'applied';
  end if;

  select * into ent from yogi.entitlements where user_id = target_user for update;

  if p_kind = 'paid' then
    insert into yogi.entitlements(
      user_id, plan, billing_months, monthly_budget_krw, paid_amount_krw, refunded_amount_krw,
      active_order_ref, active_merchant_uid, period_starts_at, original_ends_at, period_ends_at,
      cancel_at_period_end, provider, currency, external_subscription_id, price_minor, updated_at
    ) values (
      target_user, eff_tier, eff_months, eff_budget, eff_price_krw, 0,
      eff_ref, p_merchant_uid, coalesce(p_activated_at, now()), p_ends_at, p_ends_at,
      coalesce(p_cancel_at_period_end, false), 'polar', 'USD',
      nullif(trim(p_external_subscription_id), ''), coalesce(p_price_minor, 0), now()
    ) on conflict (user_id) do update set
      plan = excluded.plan,
      billing_months = excluded.billing_months,
      monthly_budget_krw = excluded.monthly_budget_krw,
      paid_amount_krw = excluded.paid_amount_krw,
      refunded_amount_krw = 0,
      active_order_ref = excluded.active_order_ref,
      active_merchant_uid = excluded.active_merchant_uid,
      period_starts_at = excluded.period_starts_at,
      original_ends_at = excluded.original_ends_at,
      period_ends_at = excluded.period_ends_at,
      cancel_at_period_end = excluded.cancel_at_period_end,
      provider = 'polar',
      currency = 'USD',
      external_subscription_id = coalesce(excluded.external_subscription_id, yogi.entitlements.external_subscription_id),
      price_minor = excluded.price_minor,
      updated_at = now();

    if eff_order_kind = 'subscription' and eff_tier in ('pro', 'max') then
      perform yogi.grant_referral_rewards_for_paid_sub(target_user, eff_tier, p_event_id);
    end if;

  elsif p_kind = 'updated' then
    if found and (ent.provider = 'polar' or ent.active_order_ref = eff_ref) then
      update yogi.entitlements
      set plan = coalesce(eff_tier, plan),
          billing_months = coalesce(eff_months, billing_months),
          monthly_budget_krw = coalesce(eff_budget, monthly_budget_krw),
          period_ends_at = coalesce(p_ends_at, period_ends_at),
          cancel_at_period_end = coalesce(p_cancel_at_period_end, cancel_at_period_end),
          external_subscription_id = coalesce(nullif(trim(p_external_subscription_id), ''), external_subscription_id),
          updated_at = now()
      where user_id = target_user;
    end if;

  elsif p_kind = 'cancel' then
    if found and ent.provider = 'polar' then
      update yogi.entitlements
      set cancel_at_period_end = true,
          period_ends_at = coalesce(p_ends_at, period_ends_at),
          updated_at = now()
      where user_id = target_user;
    end if;

  elsif p_kind = 'terminated' then
    if found and ent.provider = 'polar' then
      update yogi.entitlements
      set plan = 'free',
          period_ends_at = least(coalesce(period_ends_at, p_ends_at), coalesce(p_ends_at, now())),
          cancel_at_period_end = true,
          updated_at = now()
      where user_id = target_user;
    end if;

  elsif p_kind = 'refund' then
    if found and ent.provider = 'polar' and ent.paid_amount_krw > 0 then
      total_refunded := least(ent.paid_amount_krw, ent.refunded_amount_krw + coalesce(p_price_krw, ent.paid_amount_krw));
      if total_refunded >= ent.paid_amount_krw then
        update yogi.entitlements
        set plan = 'free',
            refunded_amount_krw = total_refunded,
            period_ends_at = least(coalesce(period_ends_at, now()), now()),
            cancel_at_period_end = true,
            updated_at = now()
        where user_id = target_user;
      else
        keep_ratio := (ent.paid_amount_krw - total_refunded)::numeric / ent.paid_amount_krw::numeric;
        new_end := ent.period_starts_at + ((ent.original_ends_at - ent.period_starts_at) * keep_ratio);
        update yogi.entitlements
        set refunded_amount_krw = total_refunded,
            period_ends_at = least(coalesce(period_ends_at, new_end), new_end),
            plan = case when least(coalesce(period_ends_at, new_end), new_end) <= now() then 'free' else plan end,
            updated_at = now()
        where user_id = target_user;
      end if;
    end if;
  end if;

  return 'applied';
end;
$$;

-- 7. Restrict all referral & updated webhook functions strictly to service_role
revoke all on function
  public.yogi_get_or_create_referral_summary(uuid),
  public.yogi_claim_referral(uuid, text),
  yogi.grant_referral_rewards_for_paid_sub(uuid, text, text),
  public.yogi_apply_groble_event(text, text, text, uuid, text, text, timestamptz, timestamptz, timestamptz, integer, integer, text, text),
  public.yogi_apply_polar_event(text, text, text, uuid, uuid, text, text, text, text, integer, integer, integer, integer, timestamptz, timestamptz, timestamptz, boolean, text, text, text, bigint)
from public, anon, authenticated;

grant execute on function
  public.yogi_get_or_create_referral_summary(uuid),
  public.yogi_claim_referral(uuid, text),
  yogi.grant_referral_rewards_for_paid_sub(uuid, text, text),
  public.yogi_apply_groble_event(text, text, text, uuid, text, text, timestamptz, timestamptz, timestamptz, integer, integer, text, text),
  public.yogi_apply_polar_event(text, text, text, uuid, uuid, text, text, text, text, integer, integer, integer, integer, timestamptz, timestamptz, timestamptz, boolean, text, text, text, bigint)
to service_role;

commit;
