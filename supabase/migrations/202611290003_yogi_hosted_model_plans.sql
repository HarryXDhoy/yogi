begin;

-- Authorize the model tier in the same transaction that consumes a step.
-- Billing webhooks and concurrent reservations take this same account lock.
create function public.yogi_reserve_hosted_step(
  p_user_id uuid, p_observation_id uuid, p_trial_ready boolean, p_pro_ready boolean
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  account_plan text;
  recent integer;
  daily integer;
begin
  if p_trial_ready then
    insert into yogi_private.accounts(user_id) values (p_user_id) on conflict do nothing;
  end if;
  perform 1 from yogi_private.accounts where user_id = p_user_id for update;
  if not found then
    return jsonb_build_object('allowed', false, 'reason', 'unconfigured', 'plan', 'trial');
  end if;
  account_plan := public.yogi_existing_access(p_user_id)->>'plan';
  if account_plan = 'expired' then
    return jsonb_build_object('allowed', false, 'reason', 'expired');
  end if;
  if not (case account_plan when 'trial' then p_trial_ready when 'pro' then p_pro_ready else false end is true) then
    return jsonb_build_object('allowed', false, 'reason', 'unconfigured', 'plan', account_plan);
  end if;

  delete from yogi_private.model_steps where user_id = p_user_id and reserved_at <= now() - interval '24 hours';
  if exists (select 1 from yogi_private.model_steps where user_id = p_user_id and observation_id = p_observation_id) then
    return jsonb_build_object('allowed', false, 'reason', 'duplicate');
  end if;
  select count(*) filter (where reserved_at > now() - interval '1 minute'), count(*) into recent, daily
    from yogi_private.model_steps where user_id = p_user_id;
  if recent >= 10 or daily >= 100 then
    return jsonb_build_object('allowed', false, 'reason', 'limit');
  end if;
  insert into yogi_private.model_steps(user_id, observation_id) values (p_user_id, p_observation_id);
  return jsonb_build_object('allowed', true, 'plan', account_plan);
end;
$$;

revoke all on function public.yogi_reserve_hosted_step(uuid,uuid,boolean,boolean) from public, anon, authenticated;
grant execute on function public.yogi_reserve_hosted_step(uuid,uuid,boolean,boolean) to service_role;

-- Keep the previously deployed Edge function compatible during upgrades.
create or replace function public.yogi_reserve_step(p_user_id uuid, p_observation_id uuid) returns jsonb
language sql security definer set search_path = '' as $$
  select public.yogi_reserve_hosted_step(p_user_id, p_observation_id, true, true);
$$;

commit;
