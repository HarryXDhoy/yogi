begin;

-- A crash during counting cannot have generated any tokens. A bound hold has
-- no expiry: once inference may have started, only a verified receipt can release it.
alter table yogi_private.api_charges add column count_pending_until timestamptz;

create function yogi_private.expire_counts(p_user_id uuid) returns void
language sql security definer set search_path = '' as $$
  update yogi_private.api_charges set actual_micro_krw=0,count_pending_until=null
  where user_id=p_user_id and actual_micro_krw is null and count_pending_until<=clock_timestamp();
$$;
revoke all on function yogi_private.expire_counts(uuid) from public,anon,authenticated,service_role;

create or replace function public.yogi_monthly_access(p_user_id uuid,p_pro_limit integer,p_pro_budget_krw integer default 0)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from yogi_private.accounts where user_id=p_user_id for update;
  perform yogi_private.expire_counts(p_user_id);
  return yogi_private.quota_window(p_user_id,p_pro_limit,p_pro_budget_krw) - 'windowKey' - 'microKrw';
end;
$$;

-- Claim a step before contacting the token counter. A caller with no usable
-- credit, a repeated observation, or a throttled account never reaches OpenAI.
-- The step is initially authorized for at most the available balance. The
-- exact request bound replaces this provisional hold before any generation.
create function public.yogi_begin_counted_step(
  p_user_id uuid,p_task_id uuid,p_observation_id uuid,p_goal_hash text,
  p_free_ready boolean,p_pro_ready boolean,p_pro_limit integer,p_pro_budget_krw integer,
  p_reserve_micro_krw bigint,p_minimum_micro_krw bigint
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  view jsonb;
  remaining bigint;
  hold bigint := 0;
  result jsonb;
begin
  insert into yogi_private.accounts(user_id) values(p_user_id) on conflict do nothing;
  perform 1 from yogi_private.accounts where user_id=p_user_id for update;
  perform yogi_private.expire_counts(p_user_id);
  view := yogi_private.quota_window(p_user_id,p_pro_limit,p_pro_budget_krw);
  if view#>>'{usage,unit}'='krw' then
    if p_minimum_micro_krw is null or p_minimum_micro_krw<1 or p_reserve_micro_krw is null or p_reserve_micro_krw<p_minimum_micro_krw then
      return jsonb_build_object('allowed',false,'reason','unconfigured','plan',view->>'plan','usage',view->'usage');
    end if;
    remaining := (view#>>'{usage,limit}')::bigint*1000000-(view->>'microKrw')::bigint;
    if remaining<p_minimum_micro_krw then
      return jsonb_build_object('allowed',false,'reason','monthly_limit','plan',view->>'plan','usage',view->'usage');
    end if;
    hold := least(remaining,p_reserve_micro_krw);
  end if;
  result := public.yogi_reserve_monthly_step(p_user_id,p_task_id,p_observation_id,p_goal_hash,
    p_free_ready,p_pro_ready,p_pro_limit,p_pro_budget_krw,hold);
  if result->>'allowed'='true' and hold>0 then
    update yogi_private.api_charges set count_pending_until=clock_timestamp()+interval '1 minute'
      where user_id=p_user_id and observation_id=p_observation_id;
  end if;
  return result || jsonb_build_object('reservedMicroKrw',hold);
end;
$$;

create function public.yogi_bound_counted_step(
  p_user_id uuid,p_observation_id uuid,p_bound_micro_krw bigint
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  charge yogi_private.api_charges;
  view jsonb;
begin
  perform 1 from yogi_private.accounts where user_id=p_user_id for update;
  perform yogi_private.expire_counts(p_user_id);
  select * into charge from yogi_private.api_charges where user_id=p_user_id and observation_id=p_observation_id;
  if not found or charge.actual_micro_krw is not null or charge.count_pending_until is null or
      p_bound_micro_krw is null or p_bound_micro_krw not between 1 and charge.reserved_micro_krw then
    return jsonb_build_object('allowed',false,'reason','stale');
  end if;
  view := yogi_private.quota_window(p_user_id,0,0);
  -- Refunds, cancellation and renewal can all arrive while the counter runs.
  if view->>'windowKey'<>charge.window_key or
      p_bound_micro_krw>(view#>>'{usage,limit}')::bigint*1000000-(view->>'microKrw')::bigint+charge.reserved_micro_krw then
    return jsonb_build_object('allowed',false,'reason','monthly_limit');
  end if;
  update yogi_private.api_charges set reserved_micro_krw=p_bound_micro_krw,count_pending_until=null
    where user_id=p_user_id and observation_id=p_observation_id;
  return jsonb_build_object('allowed',true);
end;
$$;

revoke all on function public.yogi_begin_counted_step(uuid,uuid,uuid,text,boolean,boolean,integer,integer,bigint,bigint),
  public.yogi_bound_counted_step(uuid,uuid,bigint) from public,anon,authenticated;
grant execute on function public.yogi_begin_counted_step(uuid,uuid,uuid,text,boolean,boolean,integer,integer,bigint,bigint),
  public.yogi_bound_counted_step(uuid,uuid,bigint) to service_role;

commit;
