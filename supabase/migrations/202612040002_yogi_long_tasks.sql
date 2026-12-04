begin;

alter table yogi_private.monthly_tasks drop constraint monthly_tasks_step_count_check,
  add constraint monthly_tasks_step_count_check check (step_count between 1 and 515);

-- Keep the original account lock, immutable task identity, balance and duplicate-observation checks.
-- Both yogi-api and yogi-assess reserve through this function before calling the provider.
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
  -- The paid runner can make 256 actions plus a final observation. An intent
  -- or result assessment can accompany each iteration, including the first.
  elsif task.step_count >= (case when tier='pro' then 515 else 33 end) then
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

commit;
