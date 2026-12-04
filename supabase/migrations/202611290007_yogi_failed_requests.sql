begin;

-- A task occupies one monthly slot while any of its steps is in flight or has
-- succeeded. Steps that the server saw fail are counted separately, so a task
-- with no successful step leaves the total. step_count itself never decreases:
-- failures still use the per-task step limit.
alter table yogi_private.monthly_tasks add column failed_steps integer not null default 0,
  add check (failed_steps between 0 and step_count);

-- Ties a failure to its own reservation and makes the report idempotent.
-- Rows from before this migration have no task and can never be released.
alter table yogi_private.model_steps add column task_id uuid,
  add column failed boolean not null default false;

-- A database with annual billing already installed has the monthly logic under
-- quota_window_before_annual. Update that function in place so its annual
-- wrapper, including existing billing windows and reservations, stays live.
do $install$
declare
  monthly_function name := 'quota_window';
begin
  if to_regprocedure('yogi_private.quota_window_before_annual(uuid,integer,integer)') is not null then
    monthly_function := 'quota_window_before_annual';
  end if;
  execute format('create or replace function yogi_private.%I',monthly_function) || $definition$(p_user_id uuid, p_pro_limit integer,p_pro_budget_krw integer default 0)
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
    select count(*) into used from yogi_private.monthly_tasks
      where user_id=p_user_id and window_key=bucket and step_count>failed_steps;
  end if;
  return jsonb_build_object('plan',tier,'windowKey',bucket,'microKrw',actual_or_held,
    'proUntil',case when tier='pro' then period_end end,
    'usage',jsonb_build_object('used',used,'limit',coalesce(budget,task_limit),'resetsAt',period_end,
      'unit',case when budget is not null then 'krw' else 'tasks' end));
end;
$$;
$definition$;
end;
$install$;

create or replace function public.yogi_reserve_monthly_step(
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
  counted boolean;
  rejection text;
begin
  insert into yogi_private.accounts(user_id) values(p_user_id) on conflict do nothing;
  perform 1 from yogi_private.accounts where user_id=p_user_id for update;
  view := yogi_private.quota_window(p_user_id,p_pro_limit,p_pro_budget_krw);
  bucket := view->>'windowKey';
  tier := view->>'plan';
  usage := view->'usage';

  select * into task from yogi_private.monthly_tasks where user_id=p_user_id and task_id=p_task_id;
  -- A task whose every step failed gave its slot back, so retrying it claims one again.
  counted := task.task_id is not null and task.step_count>task.failed_steps;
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
  elsif usage->>'unit' = 'tasks' and not counted and (usage->>'used')::integer >= (usage->>'limit')::integer then
    rejection := 'monthly_limit';
  end if;
  if rejection is not null then
    return jsonb_build_object('allowed',false,'reason',rejection,'plan',tier,'usage',usage);
  end if;

  -- Retain recent observation IDs for replay protection. Paid reservation IDs
  -- remain recorded in api_charges for settlement across billing periods.
  delete from yogi_private.model_steps where user_id=p_user_id and reserved_at <= now()-interval '24 hours';

  if task.task_id is null then
    insert into yogi_private.monthly_tasks(user_id,task_id,window_key,goal_hash,step_count)
      values(p_user_id,p_task_id,bucket,p_goal_hash,1);
  else
    update yogi_private.monthly_tasks set step_count=step_count+1 where user_id=p_user_id and task_id=p_task_id;
  end if;
  if usage->>'unit'='tasks' and not counted then
    usage := jsonb_set(usage,'{used}',to_jsonb((usage->>'used')::integer+1));
  end if;
  if usage->>'unit'='krw' then
    insert into yogi_private.api_charges(user_id,observation_id,window_key,reserved_micro_krw)
      values(p_user_id,p_observation_id,bucket,p_reserve_micro_krw);
    usage := jsonb_set(usage,'{used}',to_jsonb(ceil(((view->>'microKrw')::bigint+p_reserve_micro_krw)/1000000.0)::integer));
  end if;
  insert into yogi_private.model_steps(user_id,observation_id,task_id) values(p_user_id,p_observation_id,p_task_id);
  return jsonb_build_object('allowed',true,'plan',tier,'usage',usage);
end;
$$;

-- Only the worker that owns the reservation calls this, after the step failed
-- and before any answer left the server. A crash keeps the slot occupied.
create function public.yogi_fail_monthly_step(p_user_id uuid,p_observation_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  failed_task uuid;
begin
  perform 1 from yogi_private.accounts where user_id=p_user_id for update;
  -- A failed call can still cost the operator (an invalid or late answer), and
  -- admission has no short-term limit. Bound refunds, not requests.
  if (select count(*) from yogi_private.model_steps
      where user_id=p_user_id and failed and reserved_at>now()-interval '24 hours') >= 20 then
    return jsonb_build_object('released',false);
  end if;
  update yogi_private.model_steps set failed=true
    where user_id=p_user_id and observation_id=p_observation_id and task_id is not null and not failed
    returning task_id into failed_task;
  if failed_task is null then return jsonb_build_object('released',false); end if;
  update yogi_private.monthly_tasks set failed_steps=failed_steps+1
    where user_id=p_user_id and task_id=failed_task;
  return jsonb_build_object('released',true);
end;
$$;
revoke all on function public.yogi_fail_monthly_step(uuid,uuid) from public,anon,authenticated;
grant execute on function public.yogi_fail_monthly_step(uuid,uuid) to service_role;

commit;
