begin;

-- Keep the terms the customer saw even if the same product/price is sold later
-- with a different allowance. NULL represents a checkout from an older build.
alter table yogi_private.checkouts add column pro_task_limit integer
  check (pro_task_limit > 0),
  add column pro_budget_krw integer check (pro_budget_krw > 0 and pro_budget_krw <= price_krw),
  add check (num_nonnulls(pro_task_limit,pro_budget_krw) <= 1);

create table yogi_private.monthly_tasks (
  user_id uuid not null references yogi_private.accounts on delete cascade,
  task_id uuid not null,
  window_key text not null,
  goal_hash text not null check (goal_hash ~ '^[0-9a-f]{64}$'),
  step_count integer not null check (step_count between 1 and 33),
  primary key (user_id, task_id)
);
create index monthly_tasks_window on yogi_private.monthly_tasks(user_id, window_key);
alter table yogi_private.monthly_tasks enable row level security;
revoke all on yogi_private.monthly_tasks from public, anon, authenticated;

-- Financial reservations outlive the 24-hour throttle/idempotency window.
-- An unknown or interrupted provider response retains its full upper bound.
create table yogi_private.api_charges (
  user_id uuid not null references yogi_private.accounts on delete cascade,
  observation_id uuid not null,
  window_key text not null,
  reserved_micro_krw bigint not null check (reserved_micro_krw > 0),
  actual_micro_krw bigint check (actual_micro_krw between 0 and reserved_micro_krw),
  primary key (user_id,observation_id)
);
create index api_charges_window on yogi_private.api_charges(user_id,window_key);
alter table yogi_private.api_charges enable row level security;
revoke all on yogi_private.api_charges from public, anon, authenticated;

-- A free bucket opens on the first of the month in Korea. A paid bucket opens
-- only on a distinct verified charge, never on a retry or cancellation. Keep
-- the existing signed-event precedence when a webhook arrives late.
create function yogi_private.quota_window(p_user_id uuid, p_pro_limit integer,p_pro_budget_krw integer default 0)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  paid_ref uuid;
  charge_id text;
  charge_product text;
  paid_amount integer;
  period_end timestamptz;
  bucket text;
  task_limit integer;
  budget integer;
  actual_or_held bigint := 0;
  used integer;
  month_start timestamp;
  tier text;
begin
  with facts as (
    select e.*, min(e.ends_at) filter (where e.kind = 'terminated')
      over (partition by e.ref,e.activated_at) as final_end
    from yogi_private.checkouts c join yogi_private.billing_events e on e.ref=c.ref
    where c.user_id=p_user_id and e.kind <> 'refund' and e.occurred_at <= now() and e.activated_at <= now()
  ), coverage as (
    select distinct on (ref,activated_at) ref,activated_at,least(ends_at,final_end) as until
    from facts where ends_at is not null
    order by ref,activated_at,occurred_at desc,
      case kind when 'terminated' then 4 when 'cancel' then 3 when 'paid' then 2 else 1 end desc,event_id desc
  )
  select f.ref,f.merchant_uid,c.until,f.product_id,f.amount_krw into paid_ref,charge_id,period_end,charge_product,paid_amount
  from coverage c join facts f using(ref,activated_at)
  where c.until > now() and f.kind='paid'
  order by c.until desc, f.occurred_at desc, f.event_id desc limit 1;

  if paid_ref is null then
    tier := 'free';
    month_start := date_trunc('month',now() at time zone 'Asia/Seoul');
    bucket := 'free/' || to_char(month_start,'YYYY-MM');
    period_end := (month_start + interval '1 month') at time zone 'Asia/Seoul';
    task_limit := 10;
  else
    tier := 'pro';
    bucket := 'paid/' || charge_id;
    -- A pre-migration buyer has no quoted task count. Adopt the first
    -- configured allowance once; subsequent pricing changes cannot lower it.
    if (coalesce(p_pro_limit,0)>0) <> (coalesce(p_pro_budget_krw,0)>0) then
      update yogi_private.checkouts set
        pro_task_limit=nullif(p_pro_limit,0),pro_budget_krw=case when p_pro_budget_krw>0 then least(p_pro_budget_krw,price_krw) end
        where ref=paid_ref and pro_task_limit is null and pro_budget_krw is null;
    end if;
    select coalesce(pro_task_limit,0),pro_budget_krw into strict task_limit,budget
      from yogi_private.checkouts where ref=paid_ref;
  end if;
  if budget is not null then
    -- Refunds attach to a specific paid round, including those delivered before
    -- the payment. They reduce its spendable budget without erasing past usage
    -- or extending the subscription. An earlier charge never becomes current.
    select least(budget,greatest(0,paid_amount-coalesce(sum(e.amount_krw),0))) into budget
      from yogi_private.billing_events e
      where e.kind='refund' and e.merchant_uid=charge_id and e.product_id=charge_product;
    select coalesce(sum(coalesce(actual_micro_krw,reserved_micro_krw)),0) into actual_or_held
      from yogi_private.api_charges where user_id=p_user_id and window_key=bucket;
    used := ceil(actual_or_held/1000000.0)::integer;
  else
    select count(*) into used from yogi_private.monthly_tasks where user_id=p_user_id and window_key=bucket;
  end if;
  return jsonb_build_object('plan',tier,'windowKey',bucket,'microKrw',actual_or_held,
    'proUntil',case when tier='pro' then period_end end,
    'usage',jsonb_build_object('used',used,'limit',coalesce(budget,task_limit),'resetsAt',period_end,
      'unit',case when budget is not null then 'krw' else 'tasks' end));
end;
$$;

create function public.yogi_monthly_access(p_user_id uuid, p_pro_limit integer,p_pro_budget_krw integer default 0)
returns jsonb language sql security definer set search_path = '' as $$
  select yogi_private.quota_window(p_user_id,p_pro_limit,p_pro_budget_krw) - 'windowKey' - 'microKrw';
$$;

create function public.yogi_monthly_checkout(
  p_user_id uuid,p_product_id text,p_amount integer,p_pro_limit integer,p_pro_budget_krw integer default 0
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  result_ref uuid;
begin
  if (coalesce(p_pro_limit,0)>0) = (coalesce(p_pro_budget_krw,0)>0)
    or p_pro_budget_krw>p_amount or p_pro_limit<0 or p_pro_budget_krw<0 then
    return jsonb_build_object('error','unconfigured');
  end if;
  insert into yogi_private.accounts(user_id) values (p_user_id) on conflict do nothing;
  perform 1 from yogi_private.accounts where user_id=p_user_id for update;
  if yogi_private.quota_window(p_user_id,p_pro_limit,p_pro_budget_krw)->>'plan' = 'pro' then
    return jsonb_build_object('error','already_pro');
  end if;
  select c.ref into result_ref from yogi_private.checkouts c where
    c.user_id=p_user_id and c.product_id=p_product_id and c.price_krw=p_amount and c.pro_task_limit is not distinct from nullif(p_pro_limit,0)
    and c.pro_budget_krw is not distinct from nullif(p_pro_budget_krw,0)
    and not exists(select 1 from yogi_private.billing_events e where e.ref=c.ref)
    order by c.created_at desc limit 1;
  if result_ref is null then
    insert into yogi_private.checkouts(user_id, product_id, price_krw, pro_task_limit,pro_budget_krw)
    values(p_user_id,p_product_id,p_amount,nullif(p_pro_limit,0),nullif(p_pro_budget_krw,0)) returning ref into result_ref;
  end if;
  return jsonb_build_object('ref',result_ref);
end;
$$;

create function public.yogi_reserve_monthly_step(
  p_user_id uuid, p_task_id uuid, p_observation_id uuid, p_goal_hash text,
  p_free_ready boolean, p_pro_ready boolean, p_pro_limit integer,
  p_pro_budget_krw integer default 0,p_reserve_micro_krw bigint default 0
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  view jsonb;
  bucket text;
  tier text;
  usage jsonb;
  task yogi_private.monthly_tasks;
  recent integer;
  daily integer;
  rejection text;
begin
  insert into yogi_private.accounts(user_id) values(p_user_id) on conflict do nothing;
  perform 1 from yogi_private.accounts where user_id=p_user_id for update;
  view := yogi_private.quota_window(p_user_id,p_pro_limit,p_pro_budget_krw);
  bucket := view->>'windowKey';
  tier := view->>'plan';
  usage := view->'usage';

  select * into task from yogi_private.monthly_tasks where user_id=p_user_id and task_id=p_task_id;
  if (case tier when 'pro' then p_pro_ready else p_free_ready end) is not true or (usage->>'unit'='tasks' and (usage->>'limit')::integer=0) then
    rejection := 'unconfigured';
  elsif p_task_id is null or p_observation_id is null or p_goal_hash is null or p_goal_hash !~ '^[0-9a-f]{64}$' then
    rejection := 'task_mismatch';
  elsif task.task_id is not null and (task.goal_hash<>p_goal_hash or task.window_key<>bucket) then
    -- A new period or different goal needs a fresh task. Never silently bill the same ID twice.
    rejection := 'task_mismatch';
  elsif exists(select 1 from yogi_private.api_charges where user_id=p_user_id and observation_id=p_observation_id)
    or exists(select 1 from yogi_private.model_steps where user_id=p_user_id and observation_id=p_observation_id) then
    rejection := 'duplicate';
  elsif task.step_count >= 33 then
    rejection := 'task_limit';
  elsif usage->>'unit' = 'krw' and coalesce(p_reserve_micro_krw,0) <= 0 then
    rejection := 'unconfigured';
  elsif usage->>'unit' = 'krw' and
      p_reserve_micro_krw > (usage->>'limit')::bigint*1000000 - (view->>'microKrw')::bigint then
    rejection := 'monthly_limit';
  elsif usage->>'unit' = 'tasks' and task.task_id is null and (usage->>'used')::integer >= (usage->>'limit')::integer then
    rejection := 'monthly_limit';
  else
    delete from yogi_private.model_steps where user_id=p_user_id and reserved_at <= now()-interval '24 hours';
    select count(*) filter(where reserved_at>now()-interval '1 minute'),count(*) into recent,daily
      from yogi_private.model_steps where user_id=p_user_id;
    if recent>=10 or daily>=100 then rejection:='limit'; end if;
  end if;
  if rejection is not null then
    return jsonb_build_object('allowed',false,'reason',rejection,'plan',tier,'usage',usage);
  end if;

  if task.task_id is null then
    insert into yogi_private.monthly_tasks(user_id,task_id,window_key,goal_hash,step_count)
      values(p_user_id,p_task_id,bucket,p_goal_hash,1);
    if usage->>'unit'='tasks' then
      usage := jsonb_set(usage,'{used}',to_jsonb((usage->>'used')::integer+1));
    end if;
  else
    update yogi_private.monthly_tasks set step_count=step_count+1 where user_id=p_user_id and task_id=p_task_id;
  end if;
  if usage->>'unit'='krw' then
    insert into yogi_private.api_charges(user_id,observation_id,window_key,reserved_micro_krw)
      values(p_user_id,p_observation_id,bucket,p_reserve_micro_krw);
    usage := jsonb_set(usage,'{used}',to_jsonb(ceil(((view->>'microKrw')::bigint+p_reserve_micro_krw)/1000000.0)::integer));
  end if;
  insert into yogi_private.model_steps(user_id,observation_id) values(p_user_id,p_observation_id);
  return jsonb_build_object('allowed',true,'plan',tier,'usage',usage);
end;
$$;

-- Settlements apply to the original reservation, even after renewal or cancellation.
-- The same answer may be retried; a later report cannot change a settled charge.
create function public.yogi_settle_monthly_step(p_user_id uuid,p_observation_id uuid,p_actual_micro_krw bigint)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  charge yogi_private.api_charges;
begin
  perform 1 from yogi_private.accounts where user_id=p_user_id for update;
  select * into charge from yogi_private.api_charges where user_id=p_user_id and observation_id=p_observation_id;
  if not found or p_actual_micro_krw is null or p_actual_micro_krw not between 0 and charge.reserved_micro_krw then
    return jsonb_build_object('settled',false);
  end if;
  if charge.actual_micro_krw is null then
    update yogi_private.api_charges set actual_micro_krw=p_actual_micro_krw
      where user_id=p_user_id and observation_id=p_observation_id;
  elsif charge.actual_micro_krw <> p_actual_micro_krw then
    return jsonb_build_object('settled',false);
  end if;
  return jsonb_build_object('settled',true);
end;
$$;

-- A refund does not carry the checkout ref. Serialize it with the matching
-- payment, then with the account's in-flight reservations when the payer is
-- known. A refund delivered first is already visible by the time the paid round
-- opens. Keep the signature and idempotency of the original event writer.
alter function public.yogi_apply_billing(text,text,text,uuid,text,text,timestamptz,timestamptz,timestamptz,integer)
  set schema yogi_private;
revoke all on function yogi_private.yogi_apply_billing(text,text,text,uuid,text,text,timestamptz,timestamptz,timestamptz,integer)
  from public,anon,authenticated,service_role;
create function public.yogi_apply_billing(
  p_event_id text,p_delivery_key text,p_kind text,p_ref uuid,p_product_id text,p_merchant_uid text,
  p_occurred_at timestamptz,p_activated_at timestamptz,p_ends_at timestamptz,p_amount integer
) returns text language plpgsql security definer set search_path = '' as $$
begin
  if p_kind in ('refund','paid') then
    perform pg_advisory_xact_lock(hashtextextended(p_merchant_uid,0));
    if p_kind='refund' then
      perform 1 from yogi_private.accounts a
        join yogi_private.checkouts c on a.user_id=c.user_id
        join yogi_private.billing_events e on e.ref=c.ref
        where e.kind='paid' and e.merchant_uid=p_merchant_uid and e.product_id=p_product_id
        for update of a;
    end if;
  end if;
  return yogi_private.yogi_apply_billing(p_event_id,p_delivery_key,p_kind,p_ref,p_product_id,p_merchant_uid,
    p_occurred_at,p_activated_at,p_ends_at,p_amount);
end;
$$;
revoke all on function public.yogi_apply_billing(text,text,text,uuid,text,text,timestamptz,timestamptz,timestamptz,integer)
  from public,anon,authenticated;
grant execute on function public.yogi_apply_billing(text,text,text,uuid,text,text,timestamptz,timestamptz,timestamptz,integer)
  to service_role;

revoke all on function yogi_private.quota_window(uuid,integer,integer),
  public.yogi_monthly_access(uuid,integer,integer), public.yogi_monthly_checkout(uuid,text,integer,integer,integer),
  public.yogi_settle_monthly_step(uuid,uuid,bigint), public.yogi_reserve_monthly_step(uuid,uuid,uuid,text,boolean,boolean,integer,integer,bigint)
  from public, anon, authenticated;
grant execute on function public.yogi_monthly_access(uuid,integer,integer), public.yogi_monthly_checkout(uuid,text,integer,integer,integer),
  public.yogi_settle_monthly_step(uuid,uuid,bigint), public.yogi_reserve_monthly_step(uuid,uuid,uuid,text,boolean,boolean,integer,integer,bigint) to service_role;

-- Older deployed workers may not send a task ID or quote an allowance. Their
-- direct RPCs must not be able to start an unmetered call or a new checkout.
revoke execute on function public.yogi_reserve_step(uuid,uuid),
  public.yogi_reserve_hosted_step(uuid,uuid,boolean,boolean),public.yogi_checkout(uuid,text,integer)
  from service_role;

commit;
