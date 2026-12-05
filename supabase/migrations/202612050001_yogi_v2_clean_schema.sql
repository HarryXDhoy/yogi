-- Yogi v2 Clean-Slate Schema, Atomic Billing/Quota Ledger, and Voice Guardrails
-- Replaces all legacy yogi_private tables and public.yogi_* RPCs cleanly.
-- Strictly preserves KRW pricing & quotas:
--   Free: 0 KRW / 10 tasks per month (KST), max 33 model calls/task, max 20 rollbacks/24h
--   Pro Monthly: 4,900 KRW / 4,500 KRW monthly AI budget (4,500,000,000 micro-won), max 515 model calls/task
--   Pro Annual: 53,900 KRW / fresh 4,500 KRW monthly AI budget each month for 12 months, prorated partial refunds
--   Voice caps: per-user 4/min, 20/day, 100/month; global 20/min, 120/day, 2,000/month
--   Zero scheduled-work / routine tables.

begin;

-- 1. Clean drop of legacy schema & RPCs (safe on fresh or previously migrated DBs)
drop function if exists public.yogi_monthly_access(uuid, integer, integer) cascade;
drop function if exists public.yogi_monthly_checkout(uuid, text, integer, integer, integer, integer) cascade;
drop function if exists public.yogi_monthly_checkout(uuid, text, integer, integer, integer) cascade;
drop function if exists public.yogi_agent_checkout(uuid, text, text, integer, integer, integer) cascade;
drop function if exists public.yogi_start_agent_trial(uuid, text, integer, integer) cascade;
drop function if exists public.yogi_reserve_monthly_step(uuid, uuid, uuid, text, boolean, boolean, integer, integer, bigint) cascade;
drop function if exists public.yogi_begin_counted_step(uuid, uuid, uuid, text, boolean, boolean, integer, integer, bigint, bigint) cascade;
drop function if exists public.yogi_bound_counted_step(uuid, uuid, bigint) cascade;
drop function if exists public.yogi_settle_monthly_step(uuid, uuid, bigint) cascade;
drop function if exists public.yogi_fail_monthly_step(uuid, uuid) cascade;
drop function if exists public.yogi_reserve_speech(uuid, uuid, integer) cascade;
drop function if exists public.yogi_reserve_decision(uuid, uuid) cascade;
drop function if exists public.yogi_known_billing_product(text) cascade;
drop function if exists public.yogi_apply_billing(text, text, text, uuid, text, text, timestamptz, timestamptz, timestamptz, integer, integer) cascade;
drop function if exists public.yogi_sync_history(jsonb, uuid[], uuid[]) cascade;
drop schema if exists yogi_private cascade;
drop schema if exists yogi cascade;

-- 2. Clean dedicated schema (service_role only via SECURITY DEFINER RPCs)
create schema yogi;
revoke all on schema yogi from public, anon, authenticated;

-- 3. Policy singleton (server-configurable limits with preserved defaults)
create table yogi.policy (
  singleton boolean primary key default true check (singleton),
  free_monthly_tasks integer not null default 10 check (free_monthly_tasks > 0),
  free_daily_tasks integer check (free_daily_tasks is null or free_daily_tasks > 0),
  free_max_model_calls integer not null default 33 check (free_max_model_calls > 0),
  pro_max_steps integer not null default 256 check (pro_max_steps > 0),
  pro_max_model_calls integer not null default 515 check (pro_max_model_calls > 0),
  max_rollbacks_24h integer not null default 20 check (max_rollbacks_24h >= 0)
);
insert into yogi.policy default values;

-- 4. Accounts lock anchor
create table yogi.accounts (
  user_id uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

-- 5. Active user entitlement
create table yogi.entitlements (
  user_id uuid primary key references auth.users(id) on delete cascade,
  plan text not null default 'free' check (plan in ('free', 'pro', 'max')),
  billing_months integer check (billing_months is null or billing_months in (1, 12)),
  monthly_budget_krw integer not null default 0 check (monthly_budget_krw >= 0),
  paid_amount_krw integer not null default 0 check (paid_amount_krw >= 0),
  refunded_amount_krw integer not null default 0 check (refunded_amount_krw >= 0),
  active_order_ref uuid,
  active_merchant_uid text,
  period_starts_at timestamptz,
  original_ends_at timestamptz,
  period_ends_at timestamptz,
  cancel_at_period_end boolean not null default false,
  updated_at timestamptz not null default now()
);

-- 6. One-time optional promotional trials
create table yogi.trials (
  user_id uuid primary key references auth.users(id) on delete cascade,
  tier text not null check (tier in ('pro', 'max')),
  ends_at timestamptz not null,
  task_limit integer not null check (task_limit > 0),
  created_at timestamptz not null default now()
);

-- 7. Groble checkout orders & idempotent webhook events
create table yogi.billing_orders (
  ref uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  plan_tier text not null check (plan_tier in ('pro', 'max')),
  product_id text not null,
  price_krw integer not null check (price_krw > 0),
  monthly_budget_krw integer not null check (monthly_budget_krw > 0 and monthly_budget_krw <= price_krw),
  billing_months integer not null check (billing_months in (1, 12)),
  created_at timestamptz not null default now()
);
create index idx_yogi_billing_orders_user on yogi.billing_orders(user_id, created_at desc);
create index idx_yogi_billing_orders_product on yogi.billing_orders(product_id);

create table yogi.billing_events (
  event_id text primary key,
  delivery_key text unique not null,
  kind text not null check (kind in ('paid', 'refund', 'retry', 'cancel', 'terminated')),
  order_ref uuid references yogi.billing_orders(ref) on delete set null,
  user_id uuid references auth.users(id) on delete set null,
  product_id text not null,
  merchant_uid text not null,
  billing_months integer check (billing_months is null or billing_months in (1, 12)),
  amount_krw integer check (amount_krw is null or amount_krw >= 0),
  activated_at timestamptz not null,
  occurred_at timestamptz not null,
  ends_at timestamptz,
  created_at timestamptz not null default now()
);
create index idx_yogi_billing_events_merchant on yogi.billing_events(merchant_uid, occurred_at desc);
create index idx_yogi_billing_events_product on yogi.billing_events(product_id);

-- 8. Usage periods & atomic micro-won / task ledger
create table yogi.usage_periods (
  user_id uuid not null references auth.users(id) on delete cascade,
  window_key text not null,
  unit text not null check (unit in ('tasks', 'krw')),
  limit_amount bigint not null check (limit_amount >= 0),
  used_amount bigint not null default 0 check (used_amount >= 0),
  reserved_amount bigint not null default 0 check (reserved_amount >= 0),
  resets_at timestamptz not null,
  updated_at timestamptz not null default now(),
  primary key (user_id, window_key)
);

create table yogi.tasks (
  user_id uuid not null references auth.users(id) on delete cascade,
  task_id uuid not null,
  window_key text not null,
  goal_hash text not null,
  plan text not null check (plan in ('free', 'pro', 'max')),
  model_calls integer not null default 0 check (model_calls >= 0),
  failed_calls integer not null default 0 check (failed_calls >= 0),
  counted_as_task boolean not null default false,
  created_at timestamptz not null default now(),
  primary key (user_id, task_id)
);
create index idx_yogi_tasks_window on yogi.tasks(user_id, window_key);

create table yogi.step_reservations (
  observation_id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  task_id uuid not null,
  window_key text not null,
  plan text not null check (plan in ('free', 'pro', 'max')),
  unit text not null check (unit in ('tasks', 'krw')),
  reserved_micro_krw bigint not null default 0 check (reserved_micro_krw >= 0),
  actual_micro_krw bigint check (actual_micro_krw is null or actual_micro_krw >= 0),
  status text not null default 'reserved' check (status in ('reserved', 'settled', 'rolled_back')),
  created_at timestamptz not null default now(),
  settled_at timestamptz
);
create index idx_yogi_step_reservations_rollback on yogi.step_reservations(user_id, status, settled_at desc);

-- 9. Atomic OpenAI Realtime Voice rate guardrails (global + per-user)
create table yogi.voice_usage (
  scope text primary key,
  user_id uuid unique references auth.users(id) on delete cascade,
  minute_at timestamptz not null,
  minute_requests integer not null default 0 check (minute_requests >= 0),
  utc_day date not null,
  day_requests integer not null default 0 check (day_requests >= 0),
  utc_month date not null,
  month_requests integer not null default 0 check (month_requests >= 0),
  session_ids uuid[] not null default '{}',
  constraint voice_scope_owner check (
    (scope = 'global' and user_id is null) or (user_id is not null and scope = user_id::text)
  )
);

-- Enable RLS & revoke direct client access on every table
alter table yogi.policy enable row level security;
alter table yogi.accounts enable row level security;
alter table yogi.entitlements enable row level security;
alter table yogi.trials enable row level security;
alter table yogi.billing_orders enable row level security;
alter table yogi.billing_events enable row level security;
alter table yogi.usage_periods enable row level security;
alter table yogi.tasks enable row level security;
alter table yogi.step_reservations enable row level security;
alter table yogi.voice_usage enable row level security;

revoke all on all tables in schema yogi from public, anon, authenticated;

-- 10. Internal helper: resolve active quota window for a user
create function yogi.resolve_window(p_user_id uuid, p_now timestamptz default now())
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
      -- Annual plan: fresh monthly AI budget (4,500 KRW) each calendar month within entitlement window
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

-- 11. Public RPC: account status
create function public.yogi_status(p_user_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if p_user_id is null then
    raise exception 'Invalid user_id' using errcode = '22023';
  end if;
  insert into yogi.accounts(user_id) values (p_user_id) on conflict do nothing;
  return yogi.resolve_window(p_user_id, now());
end;
$$;

-- 12. Public RPC: create idempotent Groble checkout reference
create function public.yogi_create_checkout(
  p_user_id uuid,
  p_tier text,
  p_product_id text,
  p_price_krw integer,
  p_monthly_budget_krw integer,
  p_billing_months integer
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  win jsonb;
  existing_ref uuid;
begin
  if p_user_id is null or p_tier not in ('pro', 'max') or p_billing_months not in (1, 12)
     or coalesce(p_price_krw, 0) <= 0 or coalesce(p_monthly_budget_krw, 0) <= 0
     or p_monthly_budget_krw > p_price_krw or nullif(trim(p_product_id), '') is null then
    return jsonb_build_object('error', 'invalid');
  end if;

  insert into yogi.accounts(user_id) values (p_user_id) on conflict do nothing;
  perform 1 from yogi.accounts where user_id = p_user_id for update;

  win := yogi.resolve_window(p_user_id, now());
  if (win->>'isPaid')::boolean then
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
    and not exists (select 1 from yogi.billing_events e where e.order_ref = o.ref)
  order by o.created_at desc
  limit 1;

  if existing_ref is null then
    insert into yogi.billing_orders(user_id, plan_tier, product_id, price_krw, monthly_budget_krw, billing_months)
    values (p_user_id, p_tier, p_product_id, p_price_krw, p_monthly_budget_krw, p_billing_months)
    returning ref into existing_ref;
  end if;

  return jsonb_build_object('ref', existing_ref);
end;
$$;

-- 13. Public RPC: start one-time trial
create function public.yogi_start_trial(p_user_id uuid, p_tier text, p_days integer, p_tasks integer)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  win jsonb;
begin
  if p_user_id is null or p_tier not in ('pro', 'max') or coalesce(p_days, 0) <= 0 or coalesce(p_tasks, 0) <= 0 then
    return false;
  end if;
  insert into yogi.accounts(user_id) values (p_user_id) on conflict do nothing;
  perform 1 from yogi.accounts where user_id = p_user_id for update;
  win := yogi.resolve_window(p_user_id, now());
  if win->>'plan' <> 'free' then
    return false;
  end if;
  insert into yogi.trials(user_id, tier, ends_at, task_limit)
  values (p_user_id, p_tier, now() + make_interval(days => p_days), p_tasks)
  on conflict do nothing;
  return found;
end;
$$;

-- 14. Public RPC: atomic pre-step reservation (free task credit OR micro-won budget hold)
create function public.yogi_reserve_step(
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
  w_limit := case when w_unit = 'krw'
    then (win->'usage'->>'limitMicroKrw')::bigint
    else (win->'usage'->>'limit')::bigint end;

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
    -- Paid KRW micro-won ledger: zero overage guarantee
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
    'maxModelCalls', max_calls
  );
end;
$$;

-- 15. Public RPC: tighten pre-step hold after exact OpenAI input_tokens count
create function public.yogi_bound_step(p_user_id uuid, p_observation_id uuid, p_bound_micro_krw bigint)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  res yogi.step_reservations%rowtype;
  diff bigint;
begin
  perform 1 from yogi.accounts where user_id = p_user_id for update;
  select * into res from yogi.step_reservations
  where observation_id = p_observation_id and user_id = p_user_id for update;

  if not found or res.status <> 'reserved' or res.unit <> 'krw' then
    return jsonb_build_object('allowed', false, 'reason', 'invalid');
  end if;
  if p_bound_micro_krw is null or p_bound_micro_krw < 0 or p_bound_micro_krw > res.reserved_micro_krw then
    return jsonb_build_object('allowed', false, 'reason', 'monthly_limit');
  end if;

  diff := res.reserved_micro_krw - p_bound_micro_krw;
  if diff > 0 then
    update yogi.usage_periods
    set reserved_amount = greatest(0, reserved_amount - diff), updated_at = now()
    where user_id = p_user_id and window_key = res.window_key;
    update yogi.step_reservations
    set reserved_micro_krw = p_bound_micro_krw
    where observation_id = p_observation_id;
  end if;

  return jsonb_build_object('allowed', true, 'reservedMicroKrw', p_bound_micro_krw);
end;
$$;

-- 16. Public RPC: idempotent settlement of actual token cost
create function public.yogi_settle_step(p_user_id uuid, p_observation_id uuid, p_actual_micro_krw bigint)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  res yogi.step_reservations%rowtype;
  actual bigint;
begin
  perform 1 from yogi.accounts where user_id = p_user_id for update;
  select * into res from yogi.step_reservations
  where observation_id = p_observation_id and user_id = p_user_id for update;

  if not found or res.status <> 'reserved' then
    return false;
  end if;

  if res.unit = 'krw' then
    actual := least(greatest(coalesce(p_actual_micro_krw, 0), 0), res.reserved_micro_krw);
    update yogi.usage_periods
    set reserved_amount = greatest(0, reserved_amount - res.reserved_micro_krw),
        used_amount = used_amount + actual,
        updated_at = now()
    where user_id = p_user_id and window_key = res.window_key;
    update yogi.step_reservations
    set actual_micro_krw = actual, status = 'settled', settled_at = now()
    where observation_id = p_observation_id;
  else
    update yogi.step_reservations
    set actual_micro_krw = 0, status = 'settled', settled_at = now()
    where observation_id = p_observation_id;
  end if;

  return true;
end;
$$;

-- 17. Public RPC: rollback verified server-error step (capped at 20 rollbacks / 24h on free tasks)
create function public.yogi_rollback_step(p_user_id uuid, p_observation_id uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  pol yogi.policy%rowtype;
  res yogi.step_reservations%rowtype;
  task_row yogi.tasks%rowtype;
  recent_rollbacks integer;
begin
  perform 1 from yogi.accounts where user_id = p_user_id for update;
  select * into pol from yogi.policy where singleton;
  select * into res from yogi.step_reservations
  where observation_id = p_observation_id and user_id = p_user_id for update;

  if not found or res.status <> 'reserved' then
    return false;
  end if;

  if res.unit = 'krw' then
    update yogi.usage_periods
    set reserved_amount = greatest(0, reserved_amount - res.reserved_micro_krw), updated_at = now()
    where user_id = p_user_id and window_key = res.window_key;

    update yogi.tasks set failed_calls = failed_calls + 1
    where user_id = p_user_id and task_id = res.task_id;

    update yogi.step_reservations
    set actual_micro_krw = 0, status = 'rolled_back', settled_at = now()
    where observation_id = p_observation_id;
    return true;
  end if;

  -- Free/task rollback cap: max 20 rollbacks in 24h per user
  select count(*) into recent_rollbacks
  from yogi.step_reservations
  where user_id = p_user_id and unit = 'tasks' and status = 'rolled_back'
    and settled_at > now() - interval '24 hours';

  if recent_rollbacks >= pol.max_rollbacks_24h then
    update yogi.step_reservations set status = 'settled', settled_at = now() where observation_id = p_observation_id;
    return false;
  end if;

  update yogi.tasks set failed_calls = failed_calls + 1
  where user_id = p_user_id and task_id = res.task_id
  returning * into task_row;

  -- If no successful calls remain on this task, refund the 1 task credit too
  if task_row.counted_as_task and task_row.failed_calls >= task_row.model_calls then
    update yogi.tasks set counted_as_task = false where user_id = p_user_id and task_id = res.task_id;
    update yogi.usage_periods set used_amount = greatest(0, used_amount - 1), updated_at = now()
    where user_id = p_user_id and window_key = res.window_key;
  end if;

  update yogi.step_reservations
  set actual_micro_krw = 0, status = 'rolled_back', settled_at = now()
  where observation_id = p_observation_id;

  return true;
end;
$$;

-- 18. Public RPC: atomic Realtime Voice session guardrails (4/min, 20/day, 100/mo user; 20/min, 120/day, 2,000/mo global)
create function public.yogi_reserve_voice(p_user_id uuid, p_session_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  stamp timestamptz := clock_timestamp();
  u_day date := (stamp at time zone 'UTC')::date;
  u_month date := date_trunc('month', stamp at time zone 'UTC')::date;
  scope_key text;
  row_val yogi.voice_usage%rowtype;
  is_global boolean;
begin
  if p_user_id is null or p_session_id is null then
    raise exception 'Invalid voice reservation' using errcode = '22023';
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

    if row_val.minute_requests >= (case when is_global then 20 else 4 end)
       or row_val.day_requests >= (case when is_global then 120 else 20 end)
       or row_val.month_requests >= (case when is_global then 2000 else 100 end) then
      return jsonb_build_object('allowed', false, 'reason', 'voice_limit');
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

  return jsonb_build_object('allowed', true);
end;
$$;

-- 19. Public RPC: known Groble product check
create function public.yogi_known_product(p_product_id text)
returns boolean language sql security definer set search_path = '' as $$
  select exists (select 1 from yogi.billing_orders where product_id = p_product_id)
      or exists (select 1 from yogi.billing_events where product_id = p_product_id);
$$;

-- 20. Public RPC: idempotent Groble subscription webhook processor
create function public.yogi_apply_groble_event(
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
  p_billing_months integer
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
  -- Idempotency check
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
        -- Full refund: revoke immediately
        update yogi.entitlements
        set plan = 'free',
            refunded_amount_krw = total_refunded,
            period_ends_at = least(coalesce(period_ends_at, now()), now()),
            cancel_at_period_end = true,
            updated_at = now()
        where user_id = target_user;
      else
        -- Partial refund: prorate entitlement period proportionally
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

-- Restrict every RPC to service_role only
revoke all on function
  yogi.resolve_window(uuid, timestamptz),
  public.yogi_status(uuid),
  public.yogi_create_checkout(uuid, text, text, integer, integer, integer),
  public.yogi_start_trial(uuid, text, integer, integer),
  public.yogi_reserve_step(uuid, uuid, uuid, text, bigint, bigint),
  public.yogi_bound_step(uuid, uuid, bigint),
  public.yogi_settle_step(uuid, uuid, bigint),
  public.yogi_rollback_step(uuid, uuid),
  public.yogi_reserve_voice(uuid, uuid),
  public.yogi_known_product(text),
  public.yogi_apply_groble_event(text, text, text, uuid, text, text, timestamptz, timestamptz, timestamptz, integer, integer)
from public, anon, authenticated;

grant execute on function
  public.yogi_status(uuid),
  public.yogi_create_checkout(uuid, text, text, integer, integer, integer),
  public.yogi_start_trial(uuid, text, integer, integer),
  public.yogi_reserve_step(uuid, uuid, uuid, text, bigint, bigint),
  public.yogi_bound_step(uuid, uuid, bigint),
  public.yogi_settle_step(uuid, uuid, bigint),
  public.yogi_rollback_step(uuid, uuid),
  public.yogi_reserve_voice(uuid, uuid),
  public.yogi_known_product(text),
  public.yogi_apply_groble_event(text, text, text, uuid, text, text, timestamptz, timestamptz, timestamptz, integer, integer)
to service_role;

commit;
