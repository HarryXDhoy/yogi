-- Yogi v2.10.0 Migration: Accurate Weekly-vs-Monthly Limiting Bucket + One-Time Onboarding Welcome Bonus (+300 cr)
-- Preserves all v2.6 dual-bucket accounting, v2.7 billing-cycle switching, and v2.9 referral rewards.

-- 1. One-time onboarding welcome bonus ledger (strictly idempotent per user_id; no separate paid ticket currency)
create table if not exists yogi.onboarding_bonuses (
  user_id uuid primary key references auth.users(id) on delete cascade,
  credits_micro_krw bigint not null check (credits_micro_krw > 0),
  granted_at timestamptz not null default now()
);

alter table yogi.onboarding_bonuses enable row level security;

-- 2. Atomic one-time onboarding welcome bonus RPC (+300 credits into rollover extra_credit_micro)
create or replace function public.yogi_claim_onboarding_bonus(p_user_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  bonus_micro constant bigint := 300000000;
  bonus_credits constant integer := 300;
  inserted_user uuid;
begin
  if p_user_id is null then
    raise exception 'Invalid onboarding bonus user' using errcode = '22023';
  end if;

  insert into yogi.accounts(user_id) values (p_user_id) on conflict do nothing;
  perform 1 from yogi.accounts where user_id = p_user_id for update;

  if not exists (
    select 1 from yogi.tasks
    where user_id = p_user_id and (model_calls - failed_calls) > 0
  ) then
    return jsonb_build_object(
      'granted', false,
      'bonusCredits', 0,
      'alreadyClaimed', false,
      'reason', 'first_task_required'
    );
  end if;

  insert into yogi.onboarding_bonuses(user_id, credits_micro_krw)
  values (p_user_id, bonus_micro)
  on conflict (user_id) do nothing
  returning user_id into inserted_user;

  if inserted_user is null then
    return jsonb_build_object(
      'granted', false,
      'bonusCredits', 0,
      'alreadyClaimed', true
    );
  end if;

  update yogi.accounts
  set extra_credit_micro = coalesce(extra_credit_micro, 0) + bonus_micro
  where user_id = p_user_id;

  return jsonb_build_object(
    'granted', true,
    'bonusCredits', bonus_credits,
    'bonusMicroKrw', bonus_micro,
    'alreadyClaimed', false
  );
end;
$$;

-- 3. Dual-bucket atomic reservation with explicit limitingBucket ('week' vs 'month') and accurate weekly/monthly reset timestamps
create or replace function public.yogi_reserve_step(
  p_user_id uuid,
  p_task_id uuid,
  p_observation_id uuid,
  p_goal_hash text,
  p_reserve_micro_krw bigint default 0,
  p_min_micro_krw bigint default 1
)
returns jsonb language plpgsql security definer set search_path = '' as $$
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
  limiting_bucket text := 'month';
  effective_resets timestamptz;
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
    limiting_bucket := case when month_avail <= week_avail then 'month' else 'week' end;
    effective_resets := case when limiting_bucket = 'week' then w_week_resets else w_resets end;

    if avail < min_req then
      deny_reason := case
        when month_avail < min_req and month_avail <= week_avail then 'monthly_limit'
        else 'weekly_limit'
      end;
      deny_resets := case when deny_reason = 'monthly_limit' then w_resets else w_week_resets end;
      return jsonb_build_object(
        'allowed', false,
        'reason', deny_reason,
        'plan', w_plan,
        'limitingBucket', case when deny_reason = 'monthly_limit' then 'month' else 'week' end,
        'usagePeriod', case when deny_reason = 'monthly_limit' then 'month' else 'week' end,
        'resetsAt', deny_resets,
        'weeklyResetsAt', w_week_resets,
        'monthlyResetsAt', w_resets,
        'weeklyRemainingMicroKrw', week_avail,
        'monthlyRemainingMicroKrw', month_avail,
        'topupEligible', true,
        'extraCredits', floor(extra_avail::numeric / 1000000)::bigint,
        'usage', win->'usage'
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
    w_week_resets := null;
    limiting_bucket := coalesce(win->>'usagePeriod', 'month');
    effective_resets := w_resets;

    insert into yogi.usage_periods(user_id, window_key, unit, limit_amount, resets_at)
    values (p_user_id, w_key, 'tasks', w_limit, w_resets)
    on conflict (user_id, window_key) do update set limit_amount = excluded.limit_amount, resets_at = excluded.resets_at;

    select * into period from yogi.usage_periods where user_id = p_user_id and window_key = w_key for update;

    if new_task and period.used_amount >= period.limit_amount then
      if extra_avail < min_req then
        return jsonb_build_object(
          'allowed', false,
          'reason', 'monthly_limit',
          'plan', w_plan,
          'limitingBucket', limiting_bucket,
          'usagePeriod', limiting_bucket,
          'resetsAt', w_resets,
          'monthlyResetsAt', w_resets,
          'topupEligible', true,
          'extraCredits', floor(extra_avail::numeric / 1000000)::bigint,
          'usage', win->'usage'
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
    'limitingBucket', limiting_bucket,
    'usagePeriod', limiting_bucket,
    'resetsAt', effective_resets,
    'weeklyResetsAt', w_week_resets,
    'monthlyResetsAt', w_resets,
    'weeklyRemainingMicroKrw', week_avail,
    'monthlyRemainingMicroKrw', month_avail,
    'maxSteps', (win->>'maxSteps')::integer,
    'maxModelCalls', max_calls,
    'maxConcurrentTasks', max_concurrent
  );
end;
$$;

-- 4. Dual-bucket tighten hold with accurate weekly_limit vs monthly_limit denial reporting
create or replace function public.yogi_bound_step(p_user_id uuid, p_observation_id uuid, p_bound_micro_krw bigint)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  res yogi.step_reservations%rowtype;
  month_period yogi.usage_periods%rowtype;
  week_period yogi.usage_periods%rowtype;
  month_avail bigint := 0;
  week_avail bigint := 0;
  is_weekly_limit boolean := false;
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
    select * into month_period from yogi.usage_periods where user_id = p_user_id and window_key = res.window_key;
    month_avail := greatest(0, coalesce(month_period.limit_amount, 0) - coalesce(month_period.used_amount, 0) - coalesce(month_period.reserved_amount, 0));

    if res.weekly_window_key is not null then
      select * into week_period from yogi.usage_periods where user_id = p_user_id and window_key = res.weekly_window_key;
      week_avail := greatest(0, coalesce(week_period.limit_amount, 0) - coalesce(week_period.used_amount, 0) - coalesce(week_period.reserved_amount, 0));
      is_weekly_limit := (week_avail <= month_avail) and (month_avail > 0 or week_avail = 0 and coalesce(month_period.limit_amount, 0) > coalesce(month_period.used_amount, 0) + coalesce(month_period.reserved_amount, 0));
    end if;

    return jsonb_build_object(
      'allowed', false,
      'reason', case when is_weekly_limit then 'weekly_limit' else 'monthly_limit' end,
      'limitingBucket', case when is_weekly_limit then 'week' else 'month' end,
      'usagePeriod', case when is_weekly_limit then 'week' else 'month' end,
      'resetsAt', case when is_weekly_limit then week_period.resets_at else month_period.resets_at end,
      'weeklyResetsAt', week_period.resets_at,
      'monthlyResetsAt', month_period.resets_at
    );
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

-- 5. Lock down RPC execution strictly to service_role
revoke all on function public.yogi_claim_onboarding_bonus(uuid) from public, anon, authenticated;
grant execute on function public.yogi_claim_onboarding_bonus(uuid) to service_role;
revoke all on function public.yogi_reserve_step(uuid, uuid, uuid, text, bigint, bigint) from public, anon, authenticated;
grant execute on function public.yogi_reserve_step(uuid, uuid, uuid, text, bigint, bigint) to service_role;
revoke all on function public.yogi_bound_step(uuid, uuid, bigint) from public, anon, authenticated;
grant execute on function public.yogi_bound_step(uuid, uuid, bigint) to service_role;
