begin;

-- Commercial quantities are set by the operator. Existing paid contracts keep their quoted allowance.
create table yogi_private.agent_policy (
  singleton boolean primary key default true check (singleton),
  free_daily_tasks integer check (free_daily_tasks > 0)
);
insert into yogi_private.agent_policy default values;
alter table yogi_private.checkouts add column plan_tier text not null default 'pro' check (plan_tier in ('pro','max'));
create table yogi_private.agent_trials (
  user_id uuid primary key references auth.users(id) on delete cascade,
  tier text not null check (tier in ('pro','max')),
  ends_at timestamptz not null,
  task_limit integer not null check (task_limit > 0)
);
revoke all on yogi_private.agent_policy,yogi_private.agent_trials from public,anon,authenticated;

alter function yogi_private.quota_window(uuid,integer,integer) rename to quota_window_before_agent;
create function yogi_private.quota_window(p_user_id uuid,p_pro_limit integer,p_pro_budget_krw integer default 0)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  result jsonb;
  trial yogi_private.agent_trials;
  paid_tier text;
  receipt text;
  bucket text;
  allowance integer;
  used_count integer;
  resets timestamptz;
  today date := (now() at time zone 'Asia/Seoul')::date;
begin
  result := yogi_private.quota_window_before_agent(p_user_id,p_pro_limit,p_pro_budget_krw);
  if result->>'plan'='pro' then
    -- Merchant IDs can contain slashes. Only strip the generated prefix and month index.
    receipt := case when result->>'billingMonths'='12'
      then regexp_replace(substr(result->>'windowKey',8),'/[0-9]+$','') else substr(result->>'windowKey',6) end;
    select c.plan_tier into strict paid_tier from yogi_private.checkouts c join yogi_private.billing_events e on e.ref=c.ref
      where c.user_id=p_user_id and e.kind='paid' and e.merchant_uid=receipt limit 1;
    return result || jsonb_build_object('tier',paid_tier);
  end if;

  select * into trial from yogi_private.agent_trials where user_id=p_user_id;
  result := result || jsonb_build_object('tier','free','trialEligible',trial.user_id is null);
  if trial.ends_at>now() then
    -- All metering functions use the existing paid/free model classes. The worker exposes the finer tier.
    bucket := 'trial/' || trial.user_id;
    resets := trial.ends_at;
    allowance := trial.task_limit;
    result := result || jsonb_build_object('plan','pro','tier',trial.tier,'trial',true,'proUntil',resets);
  else
    select free_daily_tasks into allowance from yogi_private.agent_policy where singleton;
    -- Keep the existing contract until an operator chooses a daily allowance.
    if allowance is null then return result; end if;
    bucket := 'free-day/' || today;
    resets := (today + 1)::timestamp at time zone 'Asia/Seoul';
    result := result || jsonb_build_object('usagePeriod','day');
  end if;
  select count(*) into used_count from yogi_private.monthly_tasks
    where user_id=p_user_id and window_key=bucket and step_count>failed_steps;
  return result || jsonb_build_object('windowKey',bucket,'usage',jsonb_build_object(
    'used',used_count,'limit',allowance,'unit','tasks','resetsAt',resets,'period',result->>'usagePeriod'));
end;
$$;

create function public.yogi_start_agent_trial(p_user_id uuid,p_tier text,p_days integer,p_tasks integer)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if p_tier is null or p_tier not in ('pro','max') or coalesce(p_days,0)<=0 or coalesce(p_tasks,0)<=0 then return false; end if;
  insert into yogi_private.accounts(user_id) values(p_user_id) on conflict do nothing;
  perform 1 from yogi_private.accounts where user_id=p_user_id for update;
  if yogi_private.quota_window(p_user_id,0,0)->>'plan'<>'free' then return false; end if;
  insert into yogi_private.agent_trials(user_id,tier,ends_at,task_limit)
    values(p_user_id,p_tier,now()+make_interval(days=>p_days),p_tasks) on conflict do nothing;
  return found;
end;
$$;

create function public.yogi_agent_checkout(p_user_id uuid,p_tier text,p_product_id text,p_amount integer,p_budget integer,p_months integer)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare result_ref uuid;
begin
  if p_tier is null or p_tier not in ('pro','max') or p_months is null or p_months not in (1,12) or
     coalesce(p_budget,0)<=0 or coalesce(p_amount,0)<p_budget or nullif(p_product_id,'') is null then
    return jsonb_build_object('error','unconfigured');
  end if;
  insert into yogi_private.accounts(user_id) values(p_user_id) on conflict do nothing;
  perform 1 from yogi_private.accounts where user_id=p_user_id for update;
  if yogi_private.quota_window_before_agent(p_user_id,0,0)->>'plan'='pro' then
    return jsonb_build_object('error','already_pro');
  end if;
  select c.ref into result_ref from yogi_private.checkouts c where c.user_id=p_user_id and c.plan_tier=p_tier
    and c.product_id=p_product_id and c.price_krw=p_amount and c.billing_months=p_months and c.pro_budget_krw=p_budget
    and not exists(select 1 from yogi_private.billing_events e where e.ref=c.ref) order by c.created_at desc limit 1;
  if result_ref is null then
    insert into yogi_private.checkouts(user_id,plan_tier,product_id,price_krw,pro_budget_krw,billing_months)
      values(p_user_id,p_tier,p_product_id,p_amount,p_budget,p_months) returning ref into result_ref;
  end if;
  return jsonb_build_object('ref',result_ref);
end;
$$;
revoke all on function yogi_private.quota_window(uuid,integer,integer),
  public.yogi_start_agent_trial(uuid,text,integer,integer),public.yogi_agent_checkout(uuid,text,text,integer,integer,integer)
  from public,anon,authenticated;
grant execute on function public.yogi_start_agent_trial(uuid,text,integer,integer),public.yogi_agent_checkout(uuid,text,text,integer,integer,integer)
  to service_role;

commit;
