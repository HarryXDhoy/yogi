-- Yogi v2.1 Migration: v1 Subscriber Zero-Loss Recovery, Legacy Product Continuity, and Pro Multi-Task Concurrency
-- Additive migration on top of 202612050001_yogi_v2_clean_schema.sql.
-- Strictly preserves all KRW pricing, quotas, micro-won ledger guarantees, and zero scheduled-routine tables.

begin;

-- 1. Policy concurrency caps (Free: 1 concurrent task, Pro/Max: up to 4 concurrent tasks)
alter table yogi.policy
  add column if not exists free_max_concurrent_tasks integer not null default 1 check (free_max_concurrent_tasks > 0),
  add column if not exists pro_max_concurrent_tasks integer not null default 4 check (pro_max_concurrent_tasks > 0);

-- 2. Extend yogi.resolve_window to expose maxConcurrentTasks
create or replace function yogi.resolve_window(p_user_id uuid, p_now timestamptz default now())
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  pol yogi.policy%rowtype;
  ent yogi.entitlements%rowtype;
  tr yogi.trials%rowtype;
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
begin
  select * into pol from yogi.policy where singleton;
  select * into ent from yogi.entitlements where user_id = p_user_id;
  select * into tr from yogi.trials where user_id = p_user_id;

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

  return jsonb_build_object(
    'plan', w_plan,
    'isPaid', (w_plan in ('pro', 'max') and not is_trial),
    'trial', is_trial,
    'trialEligible', (tr.user_id is null),
    'billingMonths', case when (w_plan in ('pro', 'max') and not is_trial) then ent.billing_months else null end,
    'proUntil', case when (w_plan in ('pro', 'max') and not is_trial) then ent.period_ends_at
                     when is_trial then tr.ends_at else null end,
    'cancelAtPeriodEnd', coalesce(ent.cancel_at_period_end, false),
    'windowKey', w_key,
    'usagePeriod', w_period_label,
    'maxModelCalls', case when w_plan = 'free' then pol.free_max_model_calls else pol.pro_max_model_calls end,
    'maxSteps', case when w_plan = 'free' then 30 else pol.pro_max_steps end,
    'maxConcurrentTasks', case when w_plan = 'free' then pol.free_max_concurrent_tasks else pol.pro_max_concurrent_tasks end,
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

-- 3. Enforce per-tier concurrent task limit atomically in yogi_reserve_step
create or replace function public.yogi_reserve_step(
  p_user_id uuid,
  p_task_id uuid,
  p_observation_id uuid,
  p_goal_hash text,
  p_reserve_micro_krw bigint,
  p_min_micro_krw bigint default 1
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  win jsonb;
  w_key text;
  w_plan text;
  w_unit text;
  w_limit bigint;
  w_resets timestamptz;
  max_calls integer;
  max_concurrent integer;
  other_inflight integer;
  period yogi.usage_periods%rowtype;
  task_row yogi.tasks%rowtype;
  avail bigint;
  hold bigint := 0;
  new_task boolean := false;
begin
  if p_user_id is null or p_task_id is null or p_observation_id is null or nullif(p_goal_hash, '') is null then
    raise exception 'Invalid step reservation parameters' using errcode = '22023';
  end if;

  insert into yogi.accounts(user_id) values (p_user_id) on conflict do nothing;
  perform 1 from yogi.accounts where user_id = p_user_id for update;

  if exists (select 1 from yogi.step_reservations where observation_id = p_observation_id) then
    return jsonb_build_object('allowed', false, 'reason', 'duplicate');
  end if;

  win := yogi.resolve_window(p_user_id, now());
  w_key := win->>'windowKey';
  w_plan := win->>'plan';
  w_unit := win->'usage'->>'unit';
  w_resets := (win->'usage'->>'resetsAt')::timestamptz;
  max_calls := (win->>'maxModelCalls')::integer;
  max_concurrent := coalesce((win->>'maxConcurrentTasks')::integer, 1);
  w_limit := case when w_unit = 'krw'
    then (win->'usage'->>'limitMicroKrw')::bigint
    else (win->'usage'->>'limit')::bigint end;

  -- Enforce tier concurrent task cap across simultaneous in-flight steps
  select count(distinct task_id) into other_inflight
  from yogi.step_reservations
  where user_id = p_user_id
    and status = 'reserved'
    and created_at > now() - interval '90 seconds'
    and task_id <> p_task_id;

  if other_inflight >= max_concurrent then
    return jsonb_build_object(
      'allowed', false,
      'reason', 'concurrency_limit',
      'plan', w_plan,
      'maxConcurrentTasks', max_concurrent
    );
  end if;

  insert into yogi.usage_periods(user_id, window_key, unit, limit_amount, resets_at)
  values (p_user_id, w_key, w_unit, w_limit, w_resets)
  on conflict (user_id, window_key) do update set limit_amount = excluded.limit_amount, resets_at = excluded.resets_at;

  select * into period from yogi.usage_periods where user_id = p_user_id and window_key = w_key for update;

  select * into task_row from yogi.tasks where user_id = p_user_id and task_id = p_task_id for update;
  if found then
    if task_row.goal_hash <> p_goal_hash then
      return jsonb_build_object('allowed', false, 'reason', 'task_mismatch');
    end if;
    if (task_row.model_calls - task_row.failed_calls) >= max_calls then
      return jsonb_build_object('allowed', false, 'reason', 'task_limit');
    end if;
    new_task := not task_row.counted_as_task;
  else
    new_task := true;
  end if;

  if w_unit = 'tasks' then
    if new_task and period.used_amount >= period.limit_amount then
      return jsonb_build_object('allowed', false, 'reason', 'monthly_limit', 'plan', w_plan, 'usage', win->'usage', 'usagePeriod', win->>'usagePeriod');
    end if;
    if new_task then
      update yogi.usage_periods set used_amount = used_amount + 1, updated_at = now()
      where user_id = p_user_id and window_key = w_key;
    end if;
  else
    avail := period.limit_amount - period.used_amount - period.reserved_amount;
    if avail < greatest(coalesce(p_min_micro_krw, 1), 1) then
      return jsonb_build_object('allowed', false, 'reason', 'monthly_limit', 'plan', w_plan, 'usage', win->'usage', 'usagePeriod', win->>'usagePeriod');
    end if;
    hold := least(greatest(coalesce(p_reserve_micro_krw, p_min_micro_krw), p_min_micro_krw), avail);
    update yogi.usage_periods set reserved_amount = reserved_amount + hold, updated_at = now()
    where user_id = p_user_id and window_key = w_key;
  end if;

  insert into yogi.tasks(user_id, task_id, window_key, goal_hash, plan, model_calls, counted_as_task)
  values (p_user_id, p_task_id, w_key, p_goal_hash, w_plan, 1, (w_unit = 'tasks'))
  on conflict (user_id, task_id) do update
    set model_calls = yogi.tasks.model_calls + 1,
        counted_as_task = yogi.tasks.counted_as_task or (w_unit = 'tasks');

  insert into yogi.step_reservations(observation_id, user_id, task_id, window_key, plan, unit, reserved_micro_krw, status)
  values (p_observation_id, p_user_id, p_task_id, w_key, w_plan, w_unit, hold, 'reserved');

  return jsonb_build_object(
    'allowed', true,
    'plan', w_plan,
    'unit', w_unit,
    'windowKey', w_key,
    'reservedMicroKrw', hold,
    'maxSteps', (win->>'maxSteps')::integer,
    'maxModelCalls', max_calls,
    'maxConcurrentTasks', max_concurrent
  );
end;
$$;

-- 4. Recognize v1 legacy product UiUmxn alongside current Groble products
create or replace function public.yogi_known_product(p_product_id text)
returns boolean language sql security definer set search_path = '' as $$
  select p_product_id in ('f4T5ge', 'px5G39', 'UiUmxn')
      or exists (select 1 from yogi.billing_orders where product_id = p_product_id)
      or exists (select 1 from yogi.billing_events where product_id = p_product_id);
$$;

-- 5. Extend yogi_apply_groble_event with safe merchant_uid & restored-v1 email rebinding fallback
drop function if exists public.yogi_apply_groble_event(text, text, text, uuid, text, text, timestamptz, timestamptz, timestamptz, integer, integer);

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
    -- Fallback 1: match existing order by merchant_uid + product_id
    if not found and nullif(trim(p_merchant_uid), '') is not null then
      select o.* into ord
      from yogi.billing_events e
      join yogi.billing_orders o on o.ref = e.order_ref
      where e.merchant_uid = p_merchant_uid
        and o.product_id = p_product_id
      order by e.occurred_at desc
      limit 1;
    end if;
    -- Fallback 2: rebind original v1 sellerReference UUID for restored v1 subscriptions using verified purchaser email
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
          ref, user_id, plan_tier, product_id, price_krw, monthly_budget_krw, billing_months
        ) values (
          p_ref, ord.user_id, ord.plan_tier, ord.product_id, ord.price_krw, ord.monthly_budget_krw, ord.billing_months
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
    if p_kind = 'paid' and (p_amount <> ord.price_krw or p_billing_months <> ord.billing_months) then
      return 'mismatch';
    end if;
    target_user := ord.user_id;
  end if;

  insert into yogi.accounts(user_id) values (target_user) on conflict do nothing;
  perform 1 from yogi.accounts where user_id = target_user for update;

  insert into yogi.billing_events(
    event_id, delivery_key, kind, order_ref, user_id, product_id, merchant_uid,
    billing_months, amount_krw, activated_at, occurred_at, ends_at
  ) values (
    p_event_id, p_delivery_key, p_kind, ord.ref, target_user, p_product_id, p_merchant_uid,
    p_billing_months, p_amount, p_activated_at, p_occurred_at, p_ends_at
  );

  select * into ent from yogi.entitlements where user_id = target_user for update;

  if p_kind = 'paid' then
    insert into yogi.entitlements(
      user_id, plan, billing_months, monthly_budget_krw, paid_amount_krw, refunded_amount_krw,
      active_order_ref, active_merchant_uid, period_starts_at, original_ends_at, period_ends_at,
      cancel_at_period_end, updated_at
    ) values (
      target_user, ord.plan_tier, ord.billing_months, ord.monthly_budget_krw, p_amount, 0,
      ord.ref, p_merchant_uid, p_activated_at, p_ends_at, p_ends_at, false, now()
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

-- 6. Idempotent v1 subscriber restoration RPC (service_role only)
create or replace function public.yogi_restore_v1_subscription(
  p_email text default null,
  p_user_id uuid default null,
  p_order_ref uuid default null,
  p_product_id text default 'f4T5ge',
  p_merchant_uid text default null,
  p_plan_tier text default 'pro',
  p_billing_months integer default 1,
  p_price_krw integer default 4900,
  p_monthly_budget_krw integer default 4500,
  p_activated_at timestamptz default now(),
  p_ends_at timestamptz default (now() + interval '1 month'),
  p_cancel_at_period_end boolean default false,
  p_used_micro_krw bigint default 0
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  target_user uuid;
  eff_ref uuid;
  ev_id text;
  hex_hash text;
  win jsonb;
  w_key text;
  w_limit bigint;
  w_resets timestamptz;
begin
  if p_plan_tier not in ('pro', 'max') or p_billing_months not in (1, 12)
     or coalesce(p_price_krw, 0) <= 0 or coalesce(p_monthly_budget_krw, 0) <= 0
     or p_monthly_budget_krw > p_price_krw
     or nullif(trim(p_product_id), '') is null
     or nullif(trim(p_merchant_uid), '') is null then
    return jsonb_build_object('ok', false, 'reason', 'invalid_parameters');
  end if;

  if p_user_id is not null then
    select id into target_user from auth.users where id = p_user_id;
  elsif nullif(trim(p_email), '') is not null then
    select id into target_user
    from auth.users
    where lower(email) = lower(trim(p_email))
    order by created_at asc
    limit 1;
  end if;

  if target_user is null then
    return jsonb_build_object('ok', false, 'reason', 'user_not_found');
  end if;

  insert into yogi.accounts(user_id) values (target_user) on conflict do nothing;
  perform 1 from yogi.accounts where user_id = target_user for update;

  ev_id := 'v1_restore_' || trim(p_merchant_uid);

  if p_order_ref is not null then
    eff_ref := p_order_ref;
  else
    select order_ref into eff_ref from yogi.billing_events where event_id = ev_id;
    if eff_ref is null then
      -- Deterministic UUID derived from merchant_uid so re-running restoration is 100% idempotent
      hex_hash := md5('yogi-v1-restore:' || trim(p_merchant_uid));
      eff_ref := (
        substr(hex_hash, 1, 8) || '-' ||
        substr(hex_hash, 9, 4) || '-4' ||
        substr(hex_hash, 14, 3) || '-a' ||
        substr(hex_hash, 18, 3) || '-' ||
        substr(hex_hash, 21, 12)
      )::uuid;
    end if;
  end if;

  insert into yogi.billing_orders(
    ref, user_id, plan_tier, product_id, price_krw, monthly_budget_krw, billing_months
  ) values (
    eff_ref, target_user, p_plan_tier, trim(p_product_id), p_price_krw, p_monthly_budget_krw, p_billing_months
  ) on conflict (ref) do update set
    user_id = excluded.user_id,
    plan_tier = excluded.plan_tier,
    product_id = excluded.product_id,
    price_krw = excluded.price_krw,
    monthly_budget_krw = excluded.monthly_budget_krw,
    billing_months = excluded.billing_months;

  insert into yogi.billing_events(
    event_id, delivery_key, kind, order_ref, user_id, product_id, merchant_uid,
    billing_months, amount_krw, activated_at, occurred_at, ends_at
  ) values (
    ev_id, ev_id, 'paid', eff_ref, target_user, trim(p_product_id), trim(p_merchant_uid),
    p_billing_months, p_price_krw, p_activated_at, p_activated_at, p_ends_at
  ) on conflict (event_id) do update set
    order_ref = excluded.order_ref,
    user_id = excluded.user_id,
    product_id = excluded.product_id,
    merchant_uid = excluded.merchant_uid,
    billing_months = excluded.billing_months,
    amount_krw = excluded.amount_krw,
    activated_at = excluded.activated_at,
    occurred_at = excluded.occurred_at,
    ends_at = excluded.ends_at;

  insert into yogi.entitlements(
    user_id, plan, billing_months, monthly_budget_krw, paid_amount_krw, refunded_amount_krw,
    active_order_ref, active_merchant_uid, period_starts_at, original_ends_at, period_ends_at,
    cancel_at_period_end, updated_at
  ) values (
    target_user, p_plan_tier, p_billing_months, p_monthly_budget_krw, p_price_krw, 0,
    eff_ref, trim(p_merchant_uid), p_activated_at, p_ends_at, p_ends_at,
    coalesce(p_cancel_at_period_end, false), now()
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
    updated_at = now();

  win := yogi.resolve_window(target_user, now());
  if coalesce(p_used_micro_krw, 0) > 0 and win->'usage'->>'unit' = 'krw' then
    w_key := win->>'windowKey';
    w_limit := (win->'usage'->>'limitMicroKrw')::bigint;
    w_resets := (win->'usage'->>'resetsAt')::timestamptz;
    insert into yogi.usage_periods(user_id, window_key, unit, limit_amount, used_amount, reserved_amount, resets_at)
    values (target_user, w_key, 'krw', w_limit, least(p_used_micro_krw, w_limit), 0, w_resets)
    on conflict (user_id, window_key) do update set
      used_amount = greatest(yogi.usage_periods.used_amount, excluded.used_amount),
      updated_at = now();
    win := yogi.resolve_window(target_user, now());
  end if;

  return jsonb_build_object(
    'ok', true,
    'userId', target_user,
    'orderRef', eff_ref,
    'status', win
  );
end;
$$;

revoke all on function
  public.yogi_apply_groble_event(text, text, text, uuid, text, text, timestamptz, timestamptz, timestamptz, integer, integer, text),
  public.yogi_restore_v1_subscription(text, uuid, uuid, text, text, text, integer, integer, integer, timestamptz, timestamptz, boolean, bigint)
from public, anon, authenticated;

grant execute on function
  public.yogi_apply_groble_event(text, text, text, uuid, text, text, timestamptz, timestamptz, timestamptz, integer, integer, text),
  public.yogi_restore_v1_subscription(text, uuid, uuid, text, text, text, integer, integer, integer, timestamptz, timestamptz, boolean, bigint)
to service_role;

commit;
