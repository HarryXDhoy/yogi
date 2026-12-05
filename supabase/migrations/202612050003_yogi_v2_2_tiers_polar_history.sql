-- Yogi v2.2 Flagship Migration:
-- - Tiered Pro (2 tabs, ₩8,900 AI budget) & Max (6 tabs, ₩18,900 AI budget, 512 steps, 1024 calls)
-- - Provider-neutral billing (Korea Groble KRW + Global Polar.sh USD) with zero disruption to existing v1/v2.1 Groble subscribers
-- - Dynamic per-tier Realtime Voice caps (Free 4/20/100, Pro 6/40/200, Max 12/120/600; global guardrail preserved)
-- - Synced conversation history (yogi.conversations) & Superwall personalization profile (yogi.user_profiles)
-- - Zero scheduled-routine tables.

begin;

-- 1. Extend policy table with Max limits and update Pro concurrency to 2 (Free: 1, Pro: 2, Max: 6)
alter table yogi.policy
  add column if not exists max_max_concurrent_tasks integer not null default 6 check (max_max_concurrent_tasks > 0),
  add column if not exists max_max_steps integer not null default 512 check (max_max_steps > 0),
  add column if not exists max_max_model_calls integer not null default 1024 check (max_max_model_calls > 0);

update yogi.policy
set pro_max_concurrent_tasks = 2,
    max_max_concurrent_tasks = 6,
    max_max_steps = 512,
    max_max_model_calls = 1024
where singleton;

-- 2. Provider-neutral dual KRW / USD columns on billing & entitlements tables
alter table yogi.billing_orders
  add column if not exists provider text not null default 'groble' check (provider in ('groble', 'polar', 'stripe')),
  add column if not exists currency text not null default 'KRW' check (currency in ('KRW', 'USD')),
  add column if not exists price_minor integer check (price_minor is null or price_minor > 0);

alter table yogi.billing_events
  add column if not exists provider text not null default 'groble' check (provider in ('groble', 'polar', 'stripe')),
  add column if not exists currency text not null default 'KRW' check (currency in ('KRW', 'USD')),
  add column if not exists external_subscription_id text,
  add column if not exists price_minor integer check (price_minor is null or price_minor >= 0);

create index if not exists idx_yogi_billing_events_ext_sub
  on yogi.billing_events(external_subscription_id)
  where external_subscription_id is not null;

alter table yogi.entitlements
  add column if not exists provider text not null default 'groble' check (provider in ('groble', 'polar', 'stripe')),
  add column if not exists currency text not null default 'KRW' check (currency in ('KRW', 'USD')),
  add column if not exists external_subscription_id text,
  add column if not exists price_minor integer check (price_minor is null or price_minor >= 0);

create index if not exists idx_yogi_entitlements_ext_sub
  on yogi.entitlements(external_subscription_id)
  where external_subscription_id is not null;

-- 3. Superwall personalization profile & retention metadata
create table if not exists yogi.user_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  goal_tag text check (goal_tag is null or goal_tag in ('automation', 'research', 'study', 'guide')),
  completed_tasks_count integer not null default 0 check (completed_tasks_count >= 0),
  exit_offer_shown_at timestamptz,
  trial_reminder_dismissed_at timestamptz,
  character_name text,
  updated_at timestamptz not null default now()
);

alter table yogi.user_profiles enable row level security;
revoke all on table yogi.user_profiles from public, anon, authenticated;

-- 4. Persistent synced conversation history
create table if not exists yogi.conversations (
  user_id uuid not null references auth.users(id) on delete cascade,
  conversation_id uuid not null,
  title text not null default '',
  tab_url text not null default '',
  tab_title text not null default '',
  status text not null default 'done',
  summary text not null default '',
  messages jsonb not null default '[]'::jsonb,
  plan jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, conversation_id)
);

create index if not exists idx_yogi_conversations_user_updated
  on yogi.conversations(user_id, updated_at desc);

alter table yogi.conversations enable row level security;
revoke all on table yogi.conversations from public, anon, authenticated;

-- 5. Upgrade yogi.resolve_window to expose v2.2 Pro/Max limits, voice caps, custom pets gating & profile stats
create or replace function yogi.resolve_window(p_user_id uuid, p_now timestamptz default now())
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  pol yogi.policy%rowtype;
  ent yogi.entitlements%rowtype;
  tr yogi.trials%rowtype;
  prof yogi.user_profiles%rowtype;
  period yogi.usage_periods%rowtype;
  kst_now timestamp := p_now at time zone 'Asia/Seoul';
  kst_month_start date := date_trunc('month', kst_now)::date;
  kst_today date := kst_now::date;
  w_key text;
  w_unit text;
  w_limit bigint;
  w_resets timestamptz;
  w_plan text := 'free';
  w_period_label text := 'month';
  is_trial boolean := false;
  sub_idx integer := 0;
  sub_start timestamptz;
  sub_end timestamptz;
  used_val bigint := 0;
  reserved_val bigint := 0;
  conv_count integer := 0;
  max_calls integer;
  max_steps integer;
  max_concurrent integer;
  voice_caps jsonb;
begin
  select * into pol from yogi.policy where singleton;
  select * into ent from yogi.entitlements where user_id = p_user_id;
  select * into tr from yogi.trials where user_id = p_user_id;
  select * into prof from yogi.user_profiles where user_id = p_user_id;
  select count(*) into conv_count from yogi.conversations where user_id = p_user_id;

  -- Active paid entitlement (Pro / Max)
  if ent.user_id is not null and ent.plan in ('pro', 'max')
     and ent.period_ends_at is not null and ent.period_ends_at > p_now
     and ent.monthly_budget_krw > 0 and ent.active_merchant_uid is not null then
    w_plan := ent.plan;
    w_unit := 'krw';
    w_limit := ent.monthly_budget_krw::bigint * 1000000;

    if ent.billing_months = 12 and ent.period_starts_at is not null then
      sub_idx := 0;
      loop
        sub_start := ent.period_starts_at + make_interval(months => sub_idx);
        sub_end := least(ent.period_starts_at + make_interval(months => sub_idx + 1), ent.period_ends_at);
        exit when p_now < sub_end or sub_idx >= 11 or sub_end >= ent.period_ends_at;
        sub_idx := sub_idx + 1;
      end loop;
      w_key := 'paid-yr/' || ent.active_merchant_uid || '/' || sub_idx;
      w_resets := sub_end;
    else
      w_key := 'paid/' || ent.active_merchant_uid;
      w_resets := ent.period_ends_at;
    end if;
  elsif tr.user_id is not null and tr.ends_at > p_now then
    w_plan := tr.tier;
    is_trial := true;
    w_unit := 'tasks';
    w_limit := tr.task_limit::bigint;
    w_key := 'trial/' || p_user_id::text;
    w_resets := tr.ends_at;
    w_period_label := 'trial';
  else
    w_plan := 'free';
    w_unit := 'tasks';
    if pol.free_daily_tasks is not null then
      w_key := 'free-day/' || to_char(kst_today, 'YYYY-MM-DD');
      w_limit := pol.free_daily_tasks::bigint;
      w_resets := (kst_today + 1)::timestamp at time zone 'Asia/Seoul';
      w_period_label := 'day';
    else
      w_key := 'free-month/' || to_char(kst_month_start, 'YYYY-MM');
      w_limit := pol.free_monthly_tasks::bigint;
      w_resets := (kst_month_start + interval '1 month')::timestamp at time zone 'Asia/Seoul';
      w_period_label := 'month';
    end if;
  end if;

  select * into period from yogi.usage_periods where user_id = p_user_id and window_key = w_key;
  if found then
    used_val := period.used_amount;
    reserved_val := period.reserved_amount;
  end if;

  if w_plan = 'max' then
    max_calls := pol.max_max_model_calls;
    max_steps := pol.max_max_steps;
    max_concurrent := pol.max_max_concurrent_tasks;
    voice_caps := jsonb_build_object('perMinute', 12, 'perDay', 120, 'perMonth', 600);
  elsif w_plan = 'pro' then
    max_calls := pol.pro_max_model_calls;
    max_steps := pol.pro_max_steps;
    max_concurrent := pol.pro_max_concurrent_tasks;
    voice_caps := jsonb_build_object('perMinute', 6, 'perDay', 40, 'perMonth', 200);
  else
    max_calls := pol.free_max_model_calls;
    max_steps := 30;
    max_concurrent := pol.free_max_concurrent_tasks;
    voice_caps := jsonb_build_object('perMinute', 4, 'perDay', 20, 'perMonth', 100);
  end if;

  return jsonb_build_object(
    'plan', w_plan,
    'isPaid', (w_plan in ('pro', 'max') and not is_trial),
    'trial', is_trial,
    'trialEligible', (tr.user_id is null),
    'billingMonths', case when (w_plan in ('pro', 'max') and not is_trial) then ent.billing_months else null end,
    'provider', case when (w_plan in ('pro', 'max') and not is_trial) then ent.provider else null end,
    'currency', case when (w_plan in ('pro', 'max') and not is_trial) then ent.currency else null end,
    'proUntil', case when (w_plan in ('pro', 'max') and not is_trial) then ent.period_ends_at
                     when is_trial then tr.ends_at else null end,
    'cancelAtPeriodEnd', coalesce(ent.cancel_at_period_end, false),
    'customPetsEnabled', (w_plan in ('pro', 'max')),
    'windowKey', w_key,
    'usagePeriod', w_period_label,
    'maxModelCalls', max_calls,
    'maxSteps', max_steps,
    'maxConcurrentTasks', max_concurrent,
    'voiceCaps', voice_caps,
    'profile', jsonb_build_object(
      'goalTag', prof.goal_tag,
      'completedTasksCount', coalesce(prof.completed_tasks_count, 0),
      'exitOfferShownAt', prof.exit_offer_shown_at,
      'trialReminderDismissedAt', prof.trial_reminder_dismissed_at,
      'characterName', prof.character_name,
      'savedConversationsCount', conv_count
    ),
    'usage', jsonb_build_object(
      'unit', w_unit,
      'used', case when w_unit = 'krw' then ceil((used_val + reserved_val)::numeric / 1000000)::bigint else used_val end,
      'limit', case when w_unit = 'krw' then (w_limit / 1000000)::bigint else w_limit end,
      'usedMicroKrw', case when w_unit = 'krw' then used_val else null end,
      'reservedMicroKrw', case when w_unit = 'krw' then reserved_val else null end,
      'limitMicroKrw', case when w_unit = 'krw' then w_limit else null end,
      'resetsAt', w_resets
    )
  );
end;
$$;

-- 6. Upgrade public.yogi_reserve_voice to scale user caps by Free / Pro / Max while keeping global guardrail
create or replace function public.yogi_reserve_voice(p_user_id uuid, p_session_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  stamp timestamptz := clock_timestamp();
  u_day date := (stamp at time zone 'UTC')::date;
  u_month date := date_trunc('month', stamp at time zone 'UTC')::date;
  win jsonb;
  w_plan text := 'free';
  user_min_cap integer := 4;
  user_day_cap integer := 20;
  user_month_cap integer := 100;
  scope_key text;
  row_val yogi.voice_usage%rowtype;
  is_global boolean;
begin
  if p_user_id is null or p_session_id is null then
    raise exception 'Invalid voice reservation' using errcode = '22023';
  end if;

  win := yogi.resolve_window(p_user_id, stamp);
  w_plan := coalesce(win->>'plan', 'free');
  if w_plan = 'max' then
    user_min_cap := 12;
    user_day_cap := 120;
    user_month_cap := 600;
  elsif w_plan = 'pro' then
    user_min_cap := 6;
    user_day_cap := 40;
    user_month_cap := 200;
  end if;

  perform pg_advisory_xact_lock(hashtextextended('yogi:v2:voice:global', 0));
  foreach scope_key in array array['global', p_user_id::text] loop
    is_global := (scope_key = 'global');
    insert into yogi.voice_usage(scope, user_id, minute_at, utc_day, utc_month)
    values (scope_key, case when is_global then null else p_user_id end, stamp, u_day, u_month)
    on conflict (scope) do nothing;

    select * into row_val from yogi.voice_usage where scope = scope_key for update;

    if row_val.minute_at <= stamp - interval '1 minute' then
      row_val.minute_at := stamp;
      row_val.minute_requests := 0;
    end if;
    if row_val.utc_day <> u_day then
      row_val.utc_day := u_day;
      row_val.day_requests := 0;
    end if;
    if row_val.utc_month <> u_month then
      row_val.utc_month := u_month;
      row_val.month_requests := 0;
      row_val.session_ids := '{}';
    end if;

    if not is_global and p_session_id = any(row_val.session_ids) then
      return jsonb_build_object('allowed', false, 'reason', 'duplicate');
    end if;

    if row_val.minute_requests >= (case when is_global then 20 else user_min_cap end)
       or row_val.day_requests >= (case when is_global then 120 else user_day_cap end)
       or row_val.month_requests >= (case when is_global then 2000 else user_month_cap end) then
      return jsonb_build_object('allowed', false, 'reason', 'voice_limit', 'plan', w_plan);
    end if;

    update yogi.voice_usage
    set minute_at = row_val.minute_at,
        minute_requests = row_val.minute_requests,
        utc_day = row_val.utc_day,
        day_requests = row_val.day_requests,
        utc_month = row_val.utc_month,
        month_requests = row_val.month_requests,
        session_ids = row_val.session_ids
    where scope = scope_key;
  end loop;

  update yogi.voice_usage
  set minute_requests = minute_requests + 1,
      day_requests = day_requests + 1,
      month_requests = month_requests + 1,
      session_ids = case when scope = 'global' then '{}'::uuid[] else array_append(session_ids, p_session_id) end
  where scope in ('global', p_user_id::text);

  return jsonb_build_object('allowed', true, 'plan', w_plan);
end;
$$;

-- 7. Provider-neutral yogi_create_checkout (supports Groble KRW + Polar USD + Pro -> Max upgrades)
drop function if exists public.yogi_create_checkout(uuid, text, text, integer, integer, integer);

create or replace function public.yogi_create_checkout(
  p_user_id uuid,
  p_tier text,
  p_product_id text,
  p_price_krw integer,
  p_monthly_budget_krw integer,
  p_billing_months integer,
  p_provider text default 'groble',
  p_currency text default 'KRW',
  p_price_minor integer default null
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  win jsonb;
  existing_ref uuid;
  eff_provider text := coalesce(nullif(trim(p_provider), ''), 'groble');
  eff_currency text := coalesce(nullif(trim(p_currency), ''), 'KRW');
  eff_minor integer := coalesce(p_price_minor, p_price_krw);
begin
  if p_user_id is null or p_tier not in ('pro', 'max') or p_billing_months not in (1, 12)
     or eff_provider not in ('groble', 'polar', 'stripe')
     or eff_currency not in ('KRW', 'USD')
     or coalesce(p_price_krw, 0) <= 0 or coalesce(p_monthly_budget_krw, 0) <= 0
     or p_monthly_budget_krw > p_price_krw or nullif(trim(p_product_id), '') is null then
    return jsonb_build_object('error', 'invalid');
  end if;

  insert into yogi.accounts(user_id) values (p_user_id) on conflict do nothing;
  perform 1 from yogi.accounts where user_id = p_user_id for update;

  win := yogi.resolve_window(p_user_id, now());
  if (win->>'isPaid')::boolean and ((win->>'plan') = p_tier or (win->>'plan') = 'max') then
    return jsonb_build_object('error', 'already_pro');
  end if;

  select o.ref into existing_ref
  from yogi.billing_orders o
  where o.user_id = p_user_id
    and o.plan_tier = p_tier
    and o.product_id = p_product_id
    and o.price_krw = p_price_krw
    and o.monthly_budget_krw = p_monthly_budget_krw
    and o.billing_months = p_billing_months
    and o.provider = eff_provider
    and o.currency = eff_currency
    and coalesce(o.price_minor, o.price_krw) = eff_minor
    and not exists (select 1 from yogi.billing_events e where e.order_ref = o.ref)
  order by o.created_at desc
  limit 1;

  if existing_ref is null then
    insert into yogi.billing_orders(
      user_id, plan_tier, product_id, price_krw, monthly_budget_krw, billing_months,
      provider, currency, price_minor
    ) values (
      p_user_id, p_tier, p_product_id, p_price_krw, p_monthly_budget_krw, p_billing_months,
      eff_provider, eff_currency, eff_minor
    ) returning ref into existing_ref;
  end if;

  return jsonb_build_object('ref', existing_ref);
end;
$$;

-- 8. Allow authorized Groble store coupons (discounted finalAmount <= price_krw) in yogi_apply_groble_event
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
  p_buyer_email text default null
) returns text language plpgsql security definer set search_path = '' as $$
declare
  ord yogi.billing_orders%rowtype;
  ent yogi.entitlements%rowtype;
  paid_ev yogi.billing_events%rowtype;
  target_user uuid;
  total_refunded integer;
  keep_ratio numeric;
  new_end timestamptz;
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
        and exists (
          select 1 from yogi.billing_events e
          where e.order_ref = o.ref and e.event_id like 'v1_restore_%'
        )
      order by o.created_at desc
      limit 1;

      if found and p_ref is not null then
        insert into yogi.billing_orders(
          ref, user_id, plan_tier, product_id, price_krw, monthly_budget_krw, billing_months, provider, currency, price_minor
        ) values (
          p_ref, ord.user_id, ord.plan_tier, ord.product_id, ord.price_krw, ord.monthly_budget_krw, ord.billing_months, 'groble', 'KRW', ord.price_krw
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
    -- Permit store-verified coupons (finalAmount > 0 and <= ord.price_krw) while enforcing exact billing_months
    if p_kind = 'paid' and (coalesce(p_amount, 0) <= 0 or p_amount > ord.price_krw or p_billing_months <> ord.billing_months) then
      return 'mismatch';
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
    p_billing_months, p_amount, p_activated_at, p_occurred_at, p_ends_at, 'groble', 'KRW', p_amount
  );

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

-- 9. Idempotent Polar.sh USD webhook processor mapping into unified micro-won AI budget ledger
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
  p_buyer_email text default null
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

    eff_tier := coalesce(nullif(p_plan_tier, ''), ord.plan_tier, 'pro');
    eff_months := coalesce(p_billing_months, ord.billing_months, 1);
    eff_budget := coalesce(p_monthly_budget_krw, ord.monthly_budget_krw, case when eff_tier = 'max' then 18900 else 8900 end);
    eff_price_krw := greatest(coalesce(p_price_krw, ord.price_krw, eff_budget), eff_budget);

    if ord.ref is not null then
      eff_ref := ord.ref;
    else
      eff_ref := coalesce(p_ref, gen_random_uuid());
      insert into yogi.billing_orders(
        ref, user_id, plan_tier, product_id, price_krw, monthly_budget_krw, billing_months,
        provider, currency, price_minor
      ) values (
        eff_ref, target_user, eff_tier, p_product_id, eff_price_krw, eff_budget, eff_months,
        'polar', 'USD', greatest(coalesce(p_price_minor, 1), 1)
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
    coalesce(p_billing_months, ord.billing_months, 1),
    coalesce(p_price_krw, ord.price_krw, 0),
    coalesce(p_activated_at, p_occurred_at, now()),
    coalesce(p_occurred_at, now()),
    p_ends_at,
    'polar', 'USD', nullif(trim(p_external_subscription_id), ''), coalesce(p_price_minor, 0)
  );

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

-- 10. Synced Conversation History RPCs (service_role only)
create or replace function public.yogi_list_conversations(
  p_user_id uuid,
  p_limit integer default 50,
  p_query text default null
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  eff_limit integer := least(greatest(coalesce(p_limit, 50), 1), 100);
  q text := nullif(lower(trim(coalesce(p_query, ''))), '');
  rows_json jsonb;
begin
  if p_user_id is null then
    raise exception 'Invalid user_id' using errcode = '22023';
  end if;

  select coalesce(jsonb_agg(item order by (item->>'updatedAt') desc), '[]'::jsonb)
  into rows_json
  from (
    select jsonb_build_object(
      'id', c.conversation_id,
      'title', c.title,
      'tabUrl', c.tab_url,
      'tabTitle', c.tab_title,
      'status', c.status,
      'summary', c.summary,
      'messages', c.messages,
      'plan', c.plan,
      'createdAt', (extract(epoch from c.created_at) * 1000)::bigint,
      'updatedAt', (extract(epoch from c.updated_at) * 1000)::bigint
    ) as item
    from yogi.conversations c
    where c.user_id = p_user_id
      and (
        q is null
        or lower(c.title) like '%' || q || '%'
        or lower(c.summary) like '%' || q || '%'
        or lower(c.tab_title) like '%' || q || '%'
        or lower(c.messages::text) like '%' || q || '%'
      )
    order by c.updated_at desc
    limit eff_limit
  ) sub;

  return rows_json;
end;
$$;

create or replace function public.yogi_upsert_conversation(
  p_user_id uuid,
  p_conversation_id uuid,
  p_title text,
  p_tab_url text,
  p_tab_title text,
  p_status text,
  p_summary text,
  p_messages jsonb,
  p_plan jsonb default null
) returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if p_user_id is null or p_conversation_id is null then
    raise exception 'Invalid conversation parameters' using errcode = '22023';
  end if;

  insert into yogi.accounts(user_id) values (p_user_id) on conflict do nothing;

  insert into yogi.conversations(
    user_id, conversation_id, title, tab_url, tab_title, status, summary, messages, plan, created_at, updated_at
  ) values (
    p_user_id,
    p_conversation_id,
    left(coalesce(p_title, ''), 140),
    left(coalesce(p_tab_url, ''), 500),
    left(coalesce(p_tab_title, ''), 140),
    coalesce(nullif(p_status, ''), 'done'),
    left(coalesce(p_summary, ''), 600),
    coalesce(p_messages, '[]'::jsonb),
    p_plan,
    now(),
    now()
  ) on conflict (user_id, conversation_id) do update set
    title = excluded.title,
    tab_url = excluded.tab_url,
    tab_title = excluded.tab_title,
    status = excluded.status,
    summary = excluded.summary,
    messages = excluded.messages,
    plan = excluded.plan,
    updated_at = now();

  -- Keep at most 100 latest conversations per user
  delete from yogi.conversations
  where user_id = p_user_id
    and conversation_id in (
      select conversation_id from yogi.conversations
      where user_id = p_user_id
      order by updated_at desc
      offset 100
    );

  return jsonb_build_object('ok', true, 'id', p_conversation_id);
end;
$$;

create or replace function public.yogi_delete_conversation(
  p_user_id uuid,
  p_conversation_id uuid
) returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if p_user_id is null or p_conversation_id is null then
    return false;
  end if;
  delete from yogi.conversations
  where user_id = p_user_id and conversation_id = p_conversation_id;
  return found;
end;
$$;

-- 11. User Profile / Superwall Personalization RPC
create or replace function public.yogi_update_profile(
  p_user_id uuid,
  p_goal_tag text default null,
  p_mark_exit_offer boolean default false,
  p_dismiss_trial_reminder boolean default false,
  p_increment_completed boolean default false,
  p_character_name text default null
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  prof yogi.user_profiles%rowtype;
begin
  if p_user_id is null then
    raise exception 'Invalid user_id' using errcode = '22023';
  end if;

  insert into yogi.accounts(user_id) values (p_user_id) on conflict do nothing;
  insert into yogi.user_profiles(user_id) values (p_user_id) on conflict do nothing;

  update yogi.user_profiles
  set goal_tag = case when p_goal_tag in ('automation', 'research', 'study', 'guide') then p_goal_tag else goal_tag end,
      exit_offer_shown_at = case when coalesce(p_mark_exit_offer, false) then now() else exit_offer_shown_at end,
      trial_reminder_dismissed_at = case when coalesce(p_dismiss_trial_reminder, false) then now() else trial_reminder_dismissed_at end,
      completed_tasks_count = completed_tasks_count + (case when coalesce(p_increment_completed, false) then 1 else 0 end),
      character_name = case when p_character_name is not null then left(trim(p_character_name), 24) else character_name end,
      updated_at = now()
  where user_id = p_user_id
  returning * into prof;

  return jsonb_build_object(
    'goalTag', prof.goal_tag,
    'completedTasksCount', prof.completed_tasks_count,
    'exitOfferShownAt', prof.exit_offer_shown_at,
    'trialReminderDismissedAt', prof.trial_reminder_dismissed_at,
    'characterName', prof.character_name
  );
end;
$$;

revoke all on function
  public.yogi_create_checkout(uuid, text, text, integer, integer, integer, text, text, integer),
  public.yogi_apply_polar_event(text, text, text, uuid, uuid, text, text, text, text, integer, integer, integer, integer, timestamptz, timestamptz, timestamptz, boolean, text),
  public.yogi_list_conversations(uuid, integer, text),
  public.yogi_upsert_conversation(uuid, uuid, text, text, text, text, text, jsonb, jsonb),
  public.yogi_delete_conversation(uuid, uuid),
  public.yogi_update_profile(uuid, text, boolean, boolean, boolean, text)
from public, anon, authenticated;

grant execute on function
  public.yogi_create_checkout(uuid, text, text, integer, integer, integer, text, text, integer),
  public.yogi_apply_polar_event(text, text, text, uuid, uuid, text, text, text, text, integer, integer, integer, integer, timestamptz, timestamptz, timestamptz, boolean, text),
  public.yogi_list_conversations(uuid, integer, text),
  public.yogi_upsert_conversation(uuid, uuid, text, text, text, text, text, jsonb, jsonb),
  public.yogi_delete_conversation(uuid, uuid),
  public.yogi_update_profile(uuid, text, boolean, boolean, boolean, text)
to service_role;

commit;
