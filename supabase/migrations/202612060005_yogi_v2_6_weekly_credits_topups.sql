-- Yogi v2.6.0 Migration: Universal Credits System, Pro/Max Weekly Caps (Inside Monthly Cap) & Tiered 1-Time Top-Up Packs
-- Additive migration on top of 202612060004_yogi_v2_4_bg_media_quotas.sql.
-- Preserves 100% exact OpenAI micro-credit settlement math (1 credit = 1 KRW internal cost = 1,000,000 micro-credits),
-- zero automatic overage, rollover extra credits, and zero scheduled-routine tables.

begin;

-- 1. Extra credit wallet on yogi.accounts, top-up metadata on yogi.billing_orders, dual-bucket holds on yogi.step_reservations
alter table yogi.accounts
  add column if not exists extra_credit_micro bigint not null default 0 check (extra_credit_micro >= 0),
  add column if not exists reserved_extra_micro bigint not null default 0 check (reserved_extra_micro >= 0);

alter table yogi.billing_orders
  add column if not exists order_kind text not null default 'subscription' check (order_kind in ('subscription', 'topup')),
  add column if not exists pack_id text,
  add column if not exists credit_grant_micro bigint check (credit_grant_micro is null or credit_grant_micro > 0);

alter table yogi.billing_orders drop constraint if exists billing_orders_plan_tier_check;
alter table yogi.billing_orders
  add constraint billing_orders_plan_tier_check check (plan_tier in ('free', 'pro', 'max'));

alter table yogi.step_reservations
  add column if not exists weekly_window_key text,
  add column if not exists plan_hold_micro bigint not null default 0 check (plan_hold_micro >= 0),
  add column if not exists extra_hold_micro bigint not null default 0 check (extra_hold_micro >= 0);

-- 2. One-time idempotent normalization: active UiUmxn (9,900 KRW paid, 4,500 -> 8,900 monthly credits / 2,225 weekly)
update yogi.billing_orders
set monthly_budget_krw = 8900
where product_id = 'UiUmxn'
  and price_krw = 9900
  and monthly_budget_krw = 4500;

update yogi.entitlements e
set monthly_budget_krw = 8900,
    updated_at = now()
where e.monthly_budget_krw = 4500
  and e.plan = 'pro'
  and (
    exists (
      select 1 from yogi.billing_orders o
      where o.ref = e.active_order_ref
        and o.product_id = 'UiUmxn'
        and o.price_krw = 9900
    )
    or (
      e.paid_amount_krw = 9900
      and exists (
        select 1 from auth.users u
        where u.id = e.user_id
          and lower(u.email) = 'harryjaewon@gmail.com'
      )
    )
  );

update yogi.usage_periods up
set limit_amount = 8900000000,
    updated_at = now()
where up.unit = 'krw'
  and up.limit_amount = 4500000000
  and up.resets_at > now()
  and exists (
    select 1 from yogi.entitlements e
    where e.user_id = up.user_id
      and e.monthly_budget_krw = 8900
      and (
        up.window_key = 'paid/' || e.active_merchant_uid
        or up.window_key like 'paid-yr/' || e.active_merchant_uid || '/%'
      )
  );

-- 3. Upgrade yogi.resolve_window with weekly (1/4) window inside monthly window + rollover extra credits
create or replace function yogi.resolve_window(p_user_id uuid, p_now timestamptz default now())
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  pol yogi.policy%rowtype;
  acct yogi.accounts%rowtype;
  ent yogi.entitlements%rowtype;
  tr yogi.trials%rowtype;
  prof yogi.user_profiles%rowtype;
  period yogi.usage_periods%rowtype;
  week_period yogi.usage_periods%rowtype;
  kst_now timestamp := p_now at time zone 'Asia/Seoul';
  kst_month_start date := date_trunc('month', kst_now)::date;
  kst_today date := kst_now::date;
  kst_today_key text := to_char(kst_today, 'YYYY-MM-DD');
  w_key text;
  w_week_key text := null;
  w_unit text;
  w_limit bigint;
  w_week_limit bigint := 0;
  w_resets timestamptz;
  w_week_resets timestamptz := null;
  m_start timestamptz;
  m_end timestamptz;
  week_idx integer := 0;
  w_plan text := 'free';
  w_period_label text := 'month';
  is_trial boolean := false;
  is_paid_active boolean := false;
  is_paid_or_trial boolean := false;
  eff_monthly_budget_krw integer := 0;
  legacy_pro_upgrade boolean := false;
  bg_used_today integer := 0;
  light_files_used integer := 0;
  sub_idx integer := 0;
  sub_start timestamptz;
  sub_end timestamptz;
  used_val bigint := 0;
  reserved_val bigint := 0;
  week_used_val bigint := 0;
  week_reserved_val bigint := 0;
  week_used_credits bigint := 0;
  week_limit_credits bigint := 0;
  month_used_credits bigint := 0;
  month_limit_credits bigint := 0;
  extra_avail_micro bigint := 0;
  extra_credits bigint := 0;
  conv_count integer := 0;
  max_calls integer;
  max_steps integer;
  max_concurrent integer;
  voice_caps jsonb;
  usage_json jsonb;
begin
  select * into pol from yogi.policy where singleton;
  select * into acct from yogi.accounts where user_id = p_user_id;
  select * into ent from yogi.entitlements where user_id = p_user_id;
  select * into tr from yogi.trials where user_id = p_user_id;
  select * into prof from yogi.user_profiles where user_id = p_user_id;
  select count(*) into conv_count from yogi.conversations where user_id = p_user_id;

  extra_avail_micro := greatest(0, coalesce(acct.extra_credit_micro, 0) - coalesce(acct.reserved_extra_micro, 0));
  extra_credits := floor(extra_avail_micro::numeric / 1000000)::bigint;

  -- Active paid entitlement (Pro / Max): weekly cap (1/4) nested inside monthly billing window
  if ent.user_id is not null and ent.plan in ('pro', 'max')
     and ent.period_ends_at is not null and ent.period_ends_at > p_now
     and ent.monthly_budget_krw > 0 and ent.active_merchant_uid is not null then
    w_plan := ent.plan;
    w_unit := 'credits';
    w_limit := ent.monthly_budget_krw::bigint * 1000000;
    w_week_limit := floor(w_limit::numeric / 4)::bigint;
    is_paid_active := true;
    eff_monthly_budget_krw := ent.monthly_budget_krw;
    w_period_label := 'week';

    if ent.billing_months = 12 and ent.period_starts_at is not null then
      sub_idx := 0;
      loop
        sub_start := ent.period_starts_at + make_interval(months => sub_idx);
        sub_end := least(ent.period_starts_at + make_interval(months => sub_idx + 1), ent.period_ends_at);
        exit when p_now < sub_end or sub_idx >= 11 or sub_end >= ent.period_ends_at;
        sub_idx := sub_idx + 1;
      end loop;
      w_key := 'paid-yr/' || ent.active_merchant_uid || '/' || sub_idx;
      m_start := sub_start;
      m_end := sub_end;
      w_resets := sub_end;
    else
      w_key := 'paid/' || ent.active_merchant_uid;
      m_end := ent.period_ends_at;
      m_start := coalesce(ent.period_starts_at, ent.period_ends_at - interval '1 month');
      w_resets := ent.period_ends_at;
    end if;

    week_idx := greatest(0, floor(extract(epoch from (p_now - m_start)) / 604800)::integer);
    w_week_key := w_key || '/w/' || week_idx;
    w_week_resets := least(m_start + ((week_idx + 1) * interval '7 days'), m_end);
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
      w_key := 'free-day/' || kst_today_key;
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

  is_paid_or_trial := (w_plan in ('pro', 'max') or is_trial);
  legacy_pro_upgrade := (w_plan = 'pro' and not is_trial and eff_monthly_budget_krw > 0 and eff_monthly_budget_krw < 8900);

  if prof.user_id is not null then
    bg_used_today := case when prof.bg_day_key = kst_today_key then coalesce(prof.bg_day_count, 0) else 0 end;
    light_files_used := coalesce(prof.free_files_created, 0);
  end if;

  select * into period from yogi.usage_periods where user_id = p_user_id and window_key = w_key;
  if found then
    used_val := period.used_amount;
    reserved_val := period.reserved_amount;
  end if;

  if is_paid_active and w_week_key is not null then
    select * into week_period from yogi.usage_periods where user_id = p_user_id and window_key = w_week_key;
    if found then
      week_used_val := week_period.used_amount;
      week_reserved_val := week_period.reserved_amount;
    end if;

    week_used_credits := ceil((week_used_val + week_reserved_val)::numeric / 1000000)::bigint;
    week_limit_credits := (w_week_limit / 1000000)::bigint;
    month_used_credits := ceil((used_val + reserved_val)::numeric / 1000000)::bigint;
    month_limit_credits := (w_limit / 1000000)::bigint;

    usage_json := jsonb_build_object(
      'unit', 'credits',
      'used', week_used_credits,
      'limit', week_limit_credits,
      'resetsAt', w_week_resets,
      'period', 'week',
      'weekly', jsonb_build_object(
        'used', week_used_credits,
        'limit', week_limit_credits,
        'resetsAt', w_week_resets,
        'usedMicroKrw', week_used_val,
        'reservedMicroKrw', week_reserved_val,
        'limitMicroKrw', w_week_limit
      ),
      'monthly', jsonb_build_object(
        'used', month_used_credits,
        'limit', month_limit_credits,
        'resetsAt', m_end,
        'usedMicroKrw', used_val,
        'reservedMicroKrw', reserved_val,
        'limitMicroKrw', w_limit
      ),
      'extraCredits', extra_credits,
      'extraCreditMicro', extra_avail_micro,
      'usedMicroKrw', week_used_val,
      'reservedMicroKrw', week_reserved_val,
      'limitMicroKrw', w_week_limit
    );
  else
    usage_json := jsonb_build_object(
      'unit', 'tasks',
      'used', used_val,
      'limit', w_limit,
      'resetsAt', w_resets,
      'period', w_period_label,
      'extraCredits', extra_credits,
      'extraCreditMicro', extra_avail_micro,
      'usedMicroKrw', null,
      'reservedMicroKrw', null,
      'limitMicroKrw', null
    );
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
    'isPaid', is_paid_active,
    'trial', is_trial,
    'trialEligible', (tr.user_id is null),
    'billingMonths', case when is_paid_active then ent.billing_months else null end,
    'provider', case when is_paid_active then ent.provider else null end,
    'currency', case when is_paid_active then ent.currency else null end,
    'proUntil', case when is_paid_active then ent.period_ends_at
                     when is_trial then tr.ends_at else null end,
    'cancelAtPeriodEnd', coalesce(ent.cancel_at_period_end, false),
    'customPetsEnabled', is_paid_or_trial,
    'monthlyBudgetKrw', eff_monthly_budget_krw,
    'legacyProUpgradeAvailable', legacy_pro_upgrade,
    'extraCredits', extra_credits,
    'extraCreditMicro', extra_avail_micro,
    'quotas', jsonb_build_object(
      'backgroundUsedToday', bg_used_today,
      'backgroundDailyLimit', case when is_paid_or_trial then null else 1 end,
      'lightFilesUsed', light_files_used,
      'lightFilesLimit', case when is_paid_or_trial then null else 1 end,
      'imageGenAllowed', is_paid_or_trial,
      'codeInterpreterAllowed', is_paid_or_trial
    ),
    'windowKey', w_key,
    'weeklyWindowKey', w_week_key,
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
    'usage', usage_json
  );
end;
$$;

create or replace function public.yogi_status(p_user_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if p_user_id is null then
    raise exception 'Invalid user_id' using errcode = '22023';
  end if;
  insert into yogi.accounts(user_id) values (p_user_id) on conflict do nothing;
  return yogi.resolve_window(p_user_id, now());
end;
$$;

-- 4. Atomic dual-bucket pre-step reservation (Weekly + Monthly plan cap + Rollover extra credits; Free spillover)
create or replace function public.yogi_reserve_step(
  p_user_id uuid,
  p_task_id uuid,
  p_observation_id uuid,
  p_goal_hash text,
  p_reserve_micro_krw bigint,
  p_min_micro_krw bigint default 1
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  acct yogi.accounts%rowtype;
  win jsonb;
  w_key text;
  w_week_key text;
  w_plan text;
  w_unit text;
  w_is_paid boolean := false;
  w_limit bigint;
  w_week_limit bigint := 0;
  w_resets timestamptz;
  w_week_resets timestamptz;
  max_calls integer;
  max_concurrent integer;
  other_inflight integer;
  period yogi.usage_periods%rowtype;
  week_period yogi.usage_periods%rowtype;
  task_row yogi.tasks%rowtype;
  month_avail bigint := 0;
  week_avail bigint := 0;
  plan_avail bigint := 0;
  extra_avail bigint := 0;
  avail bigint := 0;
  min_req bigint := greatest(coalesce(p_min_micro_krw, 1), 1);
  hold bigint := 0;
  plan_hold bigint := 0;
  extra_hold bigint := 0;
  new_task boolean := false;
  counted_flag boolean := false;
  res_db_unit text := 'tasks';
  res_out_unit text := 'tasks';
  deny_reason text;
  deny_resets timestamptz;
begin
  if p_user_id is null or p_task_id is null or p_observation_id is null or nullif(p_goal_hash, '') is null then
    raise exception 'Invalid step reservation parameters' using errcode = '22023';
  end if;

  insert into yogi.accounts(user_id) values (p_user_id) on conflict do nothing;
  select * into acct from yogi.accounts where user_id = p_user_id for update;

  if exists (select 1 from yogi.step_reservations where observation_id = p_observation_id) then
    return jsonb_build_object('allowed', false, 'reason', 'duplicate');
  end if;

  win := yogi.resolve_window(p_user_id, now());
  w_key := win->>'windowKey';
  w_week_key := win->>'weeklyWindowKey';
  w_plan := win->>'plan';
  w_unit := win->'usage'->>'unit';
  w_is_paid := coalesce((win->>'isPaid')::boolean, false);
  max_calls := (win->>'maxModelCalls')::integer;
  max_concurrent := coalesce((win->>'maxConcurrentTasks')::integer, 1);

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

  extra_avail := greatest(0, coalesce(acct.extra_credit_micro, 0) - coalesce(acct.reserved_extra_micro, 0));

  if w_is_paid and w_unit in ('credits', 'krw') then
    w_limit := (win->'usage'->'monthly'->>'limitMicroKrw')::bigint;
    w_resets := (win->'usage'->'monthly'->>'resetsAt')::timestamptz;
    w_week_limit := (win->'usage'->'weekly'->>'limitMicroKrw')::bigint;
    w_week_resets := (win->'usage'->'weekly'->>'resetsAt')::timestamptz;

    insert into yogi.usage_periods(user_id, window_key, unit, limit_amount, resets_at)
    values (p_user_id, w_key, 'krw', w_limit, w_resets)
    on conflict (user_id, window_key) do update set limit_amount = excluded.limit_amount, resets_at = excluded.resets_at;

    insert into yogi.usage_periods(user_id, window_key, unit, limit_amount, resets_at)
    values (p_user_id, w_week_key, 'krw', w_week_limit, w_week_resets)
    on conflict (user_id, window_key) do update set limit_amount = excluded.limit_amount, resets_at = excluded.resets_at;

    select * into period from yogi.usage_periods where user_id = p_user_id and window_key = w_key for update;
    select * into week_period from yogi.usage_periods where user_id = p_user_id and window_key = w_week_key for update;

    month_avail := greatest(0, period.limit_amount - period.used_amount - period.reserved_amount);
    week_avail := greatest(0, week_period.limit_amount - week_period.used_amount - week_period.reserved_amount);
    plan_avail := least(week_avail, month_avail);
    avail := plan_avail + extra_avail;

    if avail < min_req then
      deny_reason := case when month_avail < min_req then 'monthly_limit' else 'weekly_limit' end;
      deny_resets := case when deny_reason = 'monthly_limit' then w_resets else w_week_resets end;
      return jsonb_build_object(
        'allowed', false,
        'reason', deny_reason,
        'plan', w_plan,
        'resetsAt', deny_resets,
        'weeklyResetsAt', w_week_resets,
        'monthlyResetsAt', w_resets,
        'topupEligible', true,
        'extraCredits', floor(extra_avail::numeric / 1000000)::bigint,
        'usage', win->'usage',
        'usagePeriod', case when deny_reason = 'monthly_limit' then 'month' else 'week' end
      );
    end if;

    hold := least(greatest(coalesce(p_reserve_micro_krw, min_req), min_req), avail);
    plan_hold := least(hold, plan_avail);
    extra_hold := hold - plan_hold;

    if plan_hold > 0 then
      update yogi.usage_periods
      set reserved_amount = reserved_amount + plan_hold, updated_at = now()
      where user_id = p_user_id and window_key in (w_key, w_week_key);
    end if;

    if extra_hold > 0 then
      update yogi.accounts
      set reserved_extra_micro = reserved_extra_micro + extra_hold
      where user_id = p_user_id;
    end if;

    res_db_unit := 'krw';
    res_out_unit := 'credits';
    counted_flag := false;
  else
    -- Free / Trial task ledger with rollover extra-credit spillover after free task limit
    w_limit := (win->'usage'->>'limit')::bigint;
    w_resets := (win->'usage'->>'resetsAt')::timestamptz;
    w_week_key := null;

    insert into yogi.usage_periods(user_id, window_key, unit, limit_amount, resets_at)
    values (p_user_id, w_key, 'tasks', w_limit, w_resets)
    on conflict (user_id, window_key) do update set limit_amount = excluded.limit_amount, resets_at = excluded.resets_at;

    select * into period from yogi.usage_periods where user_id = p_user_id and window_key = w_key for update;

    if new_task and period.used_amount >= period.limit_amount then
      -- Exhausted free tasks: allow continuation via purchased extra credit wallet
      if extra_avail < min_req then
        return jsonb_build_object(
          'allowed', false,
          'reason', 'monthly_limit',
          'plan', w_plan,
          'resetsAt', w_resets,
          'topupEligible', true,
          'extraCredits', floor(extra_avail::numeric / 1000000)::bigint,
          'usage', win->'usage',
          'usagePeriod', win->>'usagePeriod'
        );
      end if;

      hold := least(greatest(coalesce(p_reserve_micro_krw, min_req), min_req), extra_avail);
      plan_hold := 0;
      extra_hold := hold;

      update yogi.accounts
      set reserved_extra_micro = reserved_extra_micro + extra_hold
      where user_id = p_user_id;

      res_db_unit := 'krw';
      res_out_unit := 'credits';
      counted_flag := false;
    else
      if new_task then
        update yogi.usage_periods
        set used_amount = used_amount + 1, updated_at = now()
        where user_id = p_user_id and window_key = w_key;
      end if;
      res_db_unit := 'tasks';
      res_out_unit := 'tasks';
      counted_flag := true;
    end if;
  end if;

  insert into yogi.tasks(user_id, task_id, window_key, goal_hash, plan, model_calls, counted_as_task)
  values (p_user_id, p_task_id, w_key, p_goal_hash, w_plan, 1, counted_flag)
  on conflict (user_id, task_id) do update
    set model_calls = yogi.tasks.model_calls + 1,
        counted_as_task = yogi.tasks.counted_as_task or counted_flag;

  insert into yogi.step_reservations(
    observation_id, user_id, task_id, window_key, weekly_window_key, plan, unit,
    reserved_micro_krw, plan_hold_micro, extra_hold_micro, status
  ) values (
    p_observation_id, p_user_id, p_task_id, w_key, w_week_key, w_plan, res_db_unit,
    hold, plan_hold, extra_hold, 'reserved'
  );

  return jsonb_build_object(
    'allowed', true,
    'plan', w_plan,
    'unit', res_out_unit,
    'windowKey', w_key,
    'weeklyWindowKey', w_week_key,
    'reservedMicroKrw', hold,
    'planHoldMicro', plan_hold,
    'extraHoldMicro', extra_hold,
    'usingExtraCredits', (extra_hold > 0),
    'maxSteps', (win->>'maxSteps')::integer,
    'maxModelCalls', max_calls,
    'maxConcurrentTasks', max_concurrent
  );
end;
$$;

-- 5. Dual-bucket tighten hold after exact token bound (releases extra hold first so plan credits spend before rollover credits)
create or replace function public.yogi_bound_step(p_user_id uuid, p_observation_id uuid, p_bound_micro_krw bigint)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  res yogi.step_reservations%rowtype;
  eff_plan_hold bigint;
  eff_extra_hold bigint;
  new_plan_hold bigint;
  new_extra_hold bigint;
  plan_release bigint;
  extra_release bigint;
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

  eff_plan_hold := case
    when res.plan_hold_micro = 0 and res.extra_hold_micro = 0 and res.reserved_micro_krw > 0 then res.reserved_micro_krw
    else res.plan_hold_micro
  end;
  eff_extra_hold := res.extra_hold_micro;

  new_plan_hold := least(eff_plan_hold, p_bound_micro_krw);
  new_extra_hold := p_bound_micro_krw - new_plan_hold;
  plan_release := eff_plan_hold - new_plan_hold;
  extra_release := eff_extra_hold - new_extra_hold;

  if plan_release > 0 then
    update yogi.usage_periods
    set reserved_amount = greatest(0, reserved_amount - plan_release), updated_at = now()
    where user_id = p_user_id and window_key = res.window_key;

    if res.weekly_window_key is not null then
      update yogi.usage_periods
      set reserved_amount = greatest(0, reserved_amount - plan_release), updated_at = now()
      where user_id = p_user_id and window_key = res.weekly_window_key;
    end if;
  end if;

  if extra_release > 0 then
    update yogi.accounts
    set reserved_extra_micro = greatest(0, reserved_extra_micro - extra_release)
    where user_id = p_user_id;
  end if;

  update yogi.step_reservations
  set reserved_micro_krw = p_bound_micro_krw,
      plan_hold_micro = new_plan_hold,
      extra_hold_micro = new_extra_hold
  where observation_id = p_observation_id;

  return jsonb_build_object(
    'allowed', true,
    'reservedMicroKrw', p_bound_micro_krw,
    'planHoldMicro', new_plan_hold,
    'extraHoldMicro', new_extra_hold
  );
end;
$$;

-- 6. Dual-bucket atomic settlement (spends plan bucket first across weekly & monthly windows, then spills to extra credits)
create or replace function public.yogi_settle_step(p_user_id uuid, p_observation_id uuid, p_actual_micro_krw bigint)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  res yogi.step_reservations%rowtype;
  eff_plan_hold bigint;
  eff_extra_hold bigint;
  actual bigint;
  plan_actual bigint;
  extra_actual bigint;
begin
  perform 1 from yogi.accounts where user_id = p_user_id for update;
  select * into res from yogi.step_reservations
  where observation_id = p_observation_id and user_id = p_user_id for update;

  if not found or res.status <> 'reserved' then
    return false;
  end if;

  if res.unit = 'krw' or res.plan_hold_micro > 0 or res.extra_hold_micro > 0 then
    eff_plan_hold := case
      when res.plan_hold_micro = 0 and res.extra_hold_micro = 0 and res.reserved_micro_krw > 0 then res.reserved_micro_krw
      else res.plan_hold_micro
    end;
    eff_extra_hold := res.extra_hold_micro;

    actual := least(greatest(coalesce(p_actual_micro_krw, 0), 0), res.reserved_micro_krw);
    plan_actual := least(actual, eff_plan_hold);
    extra_actual := greatest(0, actual - plan_actual);

    if eff_plan_hold > 0 then
      update yogi.usage_periods
      set reserved_amount = greatest(0, reserved_amount - eff_plan_hold),
          used_amount = used_amount + plan_actual,
          updated_at = now()
      where user_id = p_user_id and window_key = res.window_key;

      if res.weekly_window_key is not null then
        update yogi.usage_periods
        set reserved_amount = greatest(0, reserved_amount - eff_plan_hold),
            used_amount = used_amount + plan_actual,
            updated_at = now()
        where user_id = p_user_id and window_key = res.weekly_window_key;
      end if;
    end if;

    if eff_extra_hold > 0 or extra_actual > 0 then
      update yogi.accounts
      set reserved_extra_micro = greatest(0, reserved_extra_micro - eff_extra_hold),
          extra_credit_micro = greatest(0, extra_credit_micro - extra_actual)
      where user_id = p_user_id;
    end if;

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

-- 7. Dual-bucket atomic rollback on verified server/5xx error (releases both plan & extra reservations with zero charge)
create or replace function public.yogi_rollback_step(p_user_id uuid, p_observation_id uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  pol yogi.policy%rowtype;
  res yogi.step_reservations%rowtype;
  task_row yogi.tasks%rowtype;
  recent_rollbacks integer;
  eff_plan_hold bigint;
  eff_extra_hold bigint;
begin
  perform 1 from yogi.accounts where user_id = p_user_id for update;
  select * into pol from yogi.policy where singleton;
  select * into res from yogi.step_reservations
  where observation_id = p_observation_id and user_id = p_user_id for update;

  if not found or res.status <> 'reserved' then
    return false;
  end if;

  if res.unit = 'krw' or res.plan_hold_micro > 0 or res.extra_hold_micro > 0 then
    eff_plan_hold := case
      when res.plan_hold_micro = 0 and res.extra_hold_micro = 0 and res.reserved_micro_krw > 0 then res.reserved_micro_krw
      else res.plan_hold_micro
    end;
    eff_extra_hold := res.extra_hold_micro;

    if eff_plan_hold > 0 then
      update yogi.usage_periods
      set reserved_amount = greatest(0, reserved_amount - eff_plan_hold), updated_at = now()
      where user_id = p_user_id and window_key = res.window_key;

      if res.weekly_window_key is not null then
        update yogi.usage_periods
        set reserved_amount = greatest(0, reserved_amount - eff_plan_hold), updated_at = now()
        where user_id = p_user_id and window_key = res.weekly_window_key;
      end if;
    end if;

    if eff_extra_hold > 0 then
      update yogi.accounts
      set reserved_extra_micro = greatest(0, reserved_extra_micro - eff_extra_hold)
      where user_id = p_user_id;
    end if;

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

-- 8. Keep subscription checkout strictly scoped to order_kind = 'subscription'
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
  current_budget integer := 0;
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
  current_budget := coalesce((win->>'monthlyBudgetKrw')::integer, 0);
  if (win->>'isPaid')::boolean and (
    (win->>'plan') = 'max'
    or ((win->>'plan') = p_tier and current_budget >= p_monthly_budget_krw)
  ) then
    return jsonb_build_object('error', 'already_pro');
  end if;

  select o.ref into existing_ref
  from yogi.billing_orders o
  where o.user_id = p_user_id
    and o.order_kind = 'subscription'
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
      provider, currency, price_minor, order_kind
    ) values (
      p_user_id, p_tier, p_product_id, p_price_krw, p_monthly_budget_krw, p_billing_months,
      eff_provider, eff_currency, eff_minor, 'subscription'
    ) returning ref into existing_ref;
  end if;

  return jsonb_build_object('ref', existing_ref);
end;
$$;

-- 9. One-time top-up pack checkout RPC (works for ANY signed-in user: Free, Trial, Pro, Max without blocking already_pro)
create or replace function public.yogi_create_topup_checkout(
  p_user_id uuid,
  p_pack_id text,
  p_product_id text,
  p_price_krw integer,
  p_credit_grant_micro bigint,
  p_provider text default 'groble',
  p_currency text default 'KRW',
  p_price_minor integer default null
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  existing_ref uuid;
  eff_provider text := coalesce(nullif(trim(p_provider), ''), 'groble');
  eff_currency text := coalesce(nullif(trim(p_currency), ''), 'KRW');
  eff_minor integer := coalesce(p_price_minor, p_price_krw);
  grant_credits integer;
  eff_tier text;
begin
  if p_user_id is null
     or p_pack_id not in ('pro_s', 'pro_l', 'free_s', 'free_l')
     or eff_provider not in ('groble', 'polar', 'stripe')
     or eff_currency not in ('KRW', 'USD')
     or coalesce(p_price_krw, 0) <= 0
     or coalesce(eff_minor, 0) <= 0
     or coalesce(p_credit_grant_micro, 0) <= 0
     or nullif(trim(p_product_id), '') is null then
    return jsonb_build_object('error', 'invalid');
  end if;

  grant_credits := greatest(1, floor(p_credit_grant_micro::numeric / 1000000)::integer);
  if grant_credits > p_price_krw then
    return jsonb_build_object('error', 'invalid');
  end if;

  eff_tier := case when p_pack_id like 'free_%' then 'free' else 'pro' end;

  insert into yogi.accounts(user_id) values (p_user_id) on conflict do nothing;
  perform 1 from yogi.accounts where user_id = p_user_id for update;

  select o.ref into existing_ref
  from yogi.billing_orders o
  where o.user_id = p_user_id
    and o.order_kind = 'topup'
    and o.pack_id = p_pack_id
    and o.product_id = trim(p_product_id)
    and o.price_krw = p_price_krw
    and o.credit_grant_micro = p_credit_grant_micro
    and o.provider = eff_provider
    and o.currency = eff_currency
    and coalesce(o.price_minor, o.price_krw) = eff_minor
    and not exists (select 1 from yogi.billing_events e where e.order_ref = o.ref)
  order by o.created_at desc
  limit 1;

  if existing_ref is null then
    insert into yogi.billing_orders(
      user_id, plan_tier, product_id, price_krw, monthly_budget_krw, billing_months,
      provider, currency, price_minor, order_kind, pack_id, credit_grant_micro
    ) values (
      p_user_id, eff_tier, trim(p_product_id), p_price_krw, grant_credits, 1,
      eff_provider, eff_currency, eff_minor, 'topup', p_pack_id, p_credit_grant_micro
    ) returning ref into existing_ref;
  end if;

  return jsonb_build_object('ref', existing_ref);
end;
$$;

-- 10. Extend yogi_apply_groble_event to fulfill one-time top-up packs idempotently without modifying yogi.entitlements
drop function if exists public.yogi_apply_groble_event(text, text, text, uuid, text, text, timestamptz, timestamptz, timestamptz, integer, integer, text);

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

  -- One-time extra credit top-up fulfillment: credit/debit yogi.accounts.extra_credit_micro WITHOUT touching yogi.entitlements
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

-- 11. Extend yogi_apply_polar_event to fulfill USD one-time top-up packs idempotently without modifying yogi.entitlements
drop function if exists public.yogi_apply_polar_event(text, text, text, uuid, uuid, text, text, text, text, integer, integer, integer, integer, timestamptz, timestamptz, timestamptz, boolean, text);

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

  -- One-time extra credit top-up fulfillment: credit/debit yogi.accounts.extra_credit_micro WITHOUT touching yogi.entitlements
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

-- 12. Restrict all updated/added functions strictly to service_role
revoke all on function
  yogi.resolve_window(uuid, timestamptz),
  public.yogi_status(uuid),
  public.yogi_reserve_step(uuid, uuid, uuid, text, bigint, bigint),
  public.yogi_bound_step(uuid, uuid, bigint),
  public.yogi_settle_step(uuid, uuid, bigint),
  public.yogi_rollback_step(uuid, uuid),
  public.yogi_create_checkout(uuid, text, text, integer, integer, integer, text, text, integer),
  public.yogi_create_topup_checkout(uuid, text, text, integer, bigint, text, text, integer),
  public.yogi_apply_groble_event(text, text, text, uuid, text, text, timestamptz, timestamptz, timestamptz, integer, integer, text, text),
  public.yogi_apply_polar_event(text, text, text, uuid, uuid, text, text, text, text, integer, integer, integer, integer, timestamptz, timestamptz, timestamptz, boolean, text, text, text, bigint)
from public, anon, authenticated;

grant execute on function
  public.yogi_status(uuid),
  public.yogi_reserve_step(uuid, uuid, uuid, text, bigint, bigint),
  public.yogi_bound_step(uuid, uuid, bigint),
  public.yogi_settle_step(uuid, uuid, bigint),
  public.yogi_rollback_step(uuid, uuid),
  public.yogi_create_checkout(uuid, text, text, integer, integer, integer, text, text, integer),
  public.yogi_create_topup_checkout(uuid, text, text, integer, bigint, text, text, integer),
  public.yogi_apply_groble_event(text, text, text, uuid, text, text, timestamptz, timestamptz, timestamptz, integer, integer, text, text),
  public.yogi_apply_polar_event(text, text, text, uuid, uuid, text, text, text, text, integer, integer, integer, integer, timestamptz, timestamptz, timestamptz, boolean, text, text, text, bigint)
to service_role;

commit;
