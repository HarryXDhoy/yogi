-- Yogi v2.4 Migration:
-- - Per-user background task daily quota (KST) & Free lightweight file quota tracking on yogi.user_profiles
-- - Atomic feature quota RPC: yogi.consume_feature_quota + public.yogi_consume_feature_quota (service_role only)
-- - Extended yogi.resolve_window & public.yogi_status exposing monthlyBudgetKrw, legacyProUpgradeAvailable, and quotas
-- - Legacy v1 Pro (4,500 KRW budget) preserved untouched while enabling seamless next-cycle upgrade checkout to new Pro (8,900 KRW)
-- - Strictly on-demand quota counters only.

begin;

-- 1. Extend yogi.user_profiles with daily background counter & Free light file creation counter
alter table yogi.user_profiles
  add column if not exists bg_day_key text,
  add column if not exists bg_day_count integer not null default 0 check (bg_day_count >= 0),
  add column if not exists free_files_created integer not null default 0 check (free_files_created >= 0);

-- 2. Upgrade yogi.resolve_window to expose monthlyBudgetKrw, legacyProUpgradeAvailable, and v2.4 feature quotas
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
  kst_today_key text := to_char(kst_today, 'YYYY-MM-DD');
  w_key text;
  w_unit text;
  w_limit bigint;
  w_resets timestamptz;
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
    is_paid_active := true;
    eff_monthly_budget_krw := ent.monthly_budget_krw;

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
    'quotas', jsonb_build_object(
      'backgroundUsedToday', bg_used_today,
      'backgroundDailyLimit', case when is_paid_or_trial then null else 1 end,
      'lightFilesUsed', light_files_used,
      'lightFilesLimit', case when is_paid_or_trial then null else 1 end,
      'imageGenAllowed', is_paid_or_trial,
      'codeInterpreterAllowed', is_paid_or_trial
    ),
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

-- 3. Ensure public.yogi_status delegates to updated yogi.resolve_window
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

-- 4. Atomic feature quota checker & consumer (background_task, light_file, rich_file, image_generation)
create or replace function yogi.consume_feature_quota(
  p_user_id uuid,
  p_feature text,
  p_consume boolean default true,
  p_now timestamptz default now()
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  eff_now timestamptz := coalesce(p_now, now());
  eff_consume boolean := coalesce(p_consume, true);
  today_key text := to_char(eff_now at time zone 'Asia/Seoul', 'YYYY-MM-DD');
  win jsonb;
  w_plan text := 'free';
  is_trial boolean := false;
  prof yogi.user_profiles%rowtype;
  cur_count integer := 0;
  new_count integer := 0;
begin
  if p_user_id is null then
    raise exception 'Invalid user_id' using errcode = '22023';
  end if;

  if p_feature is null or p_feature not in ('background_task', 'light_file', 'rich_file', 'image_generation') then
    raise exception 'Invalid feature' using errcode = '22023';
  end if;

  insert into yogi.accounts(user_id) values (p_user_id) on conflict do nothing;
  perform 1 from yogi.accounts where user_id = p_user_id for update;

  win := yogi.resolve_window(p_user_id, eff_now);
  w_plan := coalesce(win->>'plan', 'free');
  is_trial := coalesce((win->>'trial')::boolean, false);

  -- Pro, Max, and active 7-day Trial have unlimited access (budget-metered / trial-metered)
  if w_plan in ('pro', 'max') or is_trial then
    return jsonb_build_object(
      'allowed', true,
      'plan', w_plan,
      'feature', p_feature,
      'reason', null,
      'used', 0,
      'limit', null
    );
  end if;

  -- Free plan feature gating & atomic counters
  if p_feature in ('rich_file', 'image_generation') then
    return jsonb_build_object(
      'allowed', false,
      'plan', 'free',
      'feature', p_feature,
      'reason', 'pro_feature_required',
      'used', 0,
      'limit', 0
    );
  end if;

  insert into yogi.user_profiles(user_id) values (p_user_id) on conflict do nothing;
  select * into prof from yogi.user_profiles where user_id = p_user_id for update;

  if p_feature = 'background_task' then
    cur_count := case when prof.bg_day_key = today_key then coalesce(prof.bg_day_count, 0) else 0 end;
    if cur_count >= 1 then
      return jsonb_build_object(
        'allowed', false,
        'plan', 'free',
        'feature', 'background_task',
        'reason', 'background_daily_limit',
        'used', cur_count,
        'limit', 1
      );
    end if;

    if eff_consume then
      new_count := cur_count + 1;
      update yogi.user_profiles
      set bg_day_key = today_key,
          bg_day_count = new_count,
          updated_at = now()
      where user_id = p_user_id;
    else
      new_count := cur_count;
    end if;

    return jsonb_build_object(
      'allowed', true,
      'plan', 'free',
      'feature', 'background_task',
      'reason', null,
      'used', new_count,
      'limit', 1
    );
  end if;

  -- p_feature = 'light_file' (1 free taste download)
  cur_count := coalesce(prof.free_files_created, 0);
  if cur_count >= 1 then
    return jsonb_build_object(
      'allowed', false,
      'plan', 'free',
      'feature', 'light_file',
      'reason', 'free_light_file_limit',
      'used', cur_count,
      'limit', 1
    );
  end if;

  if eff_consume then
    new_count := cur_count + 1;
    update yogi.user_profiles
    set free_files_created = new_count,
        updated_at = now()
    where user_id = p_user_id;
  else
    new_count := cur_count;
  end if;

  return jsonb_build_object(
    'allowed', true,
    'plan', 'free',
    'feature', 'light_file',
    'reason', null,
    'used', new_count,
    'limit', 1
  );
end;
$$;

-- 5. Public service_role wrapper for feature quota RPC
create or replace function public.yogi_consume_feature_quota(
  p_user_id uuid,
  p_feature text,
  p_consume boolean default true,
  p_now timestamptz default now()
) returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  return yogi.consume_feature_quota(p_user_id, p_feature, p_consume, p_now);
end;
$$;

-- 6. Permit legacy v1 Pro subscribers (4,500 KRW budget) to checkout the upgraded v2.2 Pro tier (8,900 KRW budget)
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

revoke all on function
  yogi.resolve_window(uuid, timestamptz),
  yogi.consume_feature_quota(uuid, text, boolean, timestamptz),
  public.yogi_status(uuid),
  public.yogi_consume_feature_quota(uuid, text, boolean, timestamptz),
  public.yogi_create_checkout(uuid, text, text, integer, integer, integer, text, text, integer)
from public, anon, authenticated;

grant execute on function
  public.yogi_status(uuid),
  public.yogi_consume_feature_quota(uuid, text, boolean, timestamptz),
  public.yogi_create_checkout(uuid, text, text, integer, integer, integer, text, text, integer)
to service_role;

commit;
