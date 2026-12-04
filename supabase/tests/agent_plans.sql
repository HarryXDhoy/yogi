begin;
do $$
declare
  u uuid := gen_random_uuid();
  buyer uuid := gen_random_uuid();
  observed uuid := gen_random_uuid();
  task uuid := gen_random_uuid();
  result jsonb;
  ref uuid;
  turn integer;
begin
  insert into auth.users(id) values(u),(buyer);
  if has_function_privilege('authenticated','public.yogi_start_agent_trial(uuid,text,int,int)','execute') or
     has_function_privilege('anon','public.yogi_agent_checkout(uuid,text,text,int,int,int)','execute') then raise exception 'untrusted grants'; end if;
  result := public.yogi_monthly_access(u,0,0);
  if result ? 'usagePeriod' or result#>>'{usage,limit}'<>'10' or (result#>>'{usage,resetsAt}')::timestamptz <>
      (date_trunc('month',now() at time zone 'Asia/Seoul')+interval '1 month') at time zone 'Asia/Seoul'
    then raise exception 'unconfigured daily policy replaced legacy contract %',result; end if;
  update yogi_private.agent_policy set free_daily_tasks=1;
  result := public.yogi_monthly_access(u,0,0);
  if result->>'usagePeriod'<>'day' or result#>>'{usage,limit}'<>'1' or (result#>>'{usage,resetsAt}')::timestamptz <>
      ((now() at time zone 'Asia/Seoul')::date+1)::timestamp at time zone 'Asia/Seoul' then raise exception 'daily window %',result; end if;
  result := public.yogi_reserve_monthly_step(u,task,observed,repeat('a',64),true,true,0,0,0);
  if result->>'allowed'<>'true' then raise exception 'first task denied'; end if;
  result := public.yogi_reserve_monthly_step(u,gen_random_uuid(),gen_random_uuid(),repeat('b',64),true,true,0,0,0);
  if result->>'reason'<>'monthly_limit' or result#>>'{usage,period}'<>'day' then raise exception 'daily limit %',result; end if;
  if not public.yogi_start_agent_trial(u,'max',2,3) or public.yogi_start_agent_trial(u,'pro',4,5) then raise exception 'trial reuse';end if;
  result := public.yogi_monthly_access(u,0,0);
  if result->>'tier'<>'max' or result->>'trial'<>'true' or result#>>'{usage,limit}'<>'3' then raise exception 'trial terms %',result;end if;
  update yogi_private.agent_trials set ends_at=now()-interval '1 day' where user_id=u;
  if public.yogi_monthly_access(u,0,0)->>'tier'<>'free' or public.yogi_start_agent_trial(u,'max',1,3) then raise exception 'expired trial';end if;
  ref := (public.yogi_agent_checkout(buyer,'max','test_max',400,200,1)->>'ref')::uuid;
  if public.yogi_monthly_access(buyer,0,0)->>'tier'<>'free' then raise exception 'unpaid checkout';end if;
  perform public.yogi_apply_billing('e_paid','d_paid','paid',ref,'test_max','order/with/slashes',
    now()-interval '1 hour',now()-interval '2 hours',now()+interval '1 month',400,1);
  result := public.yogi_monthly_access(buyer,0,0);
  if result->>'tier'<>'max' or result->>'plan'<>'pro' or result#>>'{usage,limit}'<>'200' then raise exception 'paid contract %',result;end if;
  task := gen_random_uuid();
  for turn in 1..40 loop
    observed := gen_random_uuid();
    result := public.yogi_begin_counted_step(buyer,task,observed,repeat('a',64),true,true,0,0,1000000,1000);
    if result->>'allowed'<>'true' or result->>'plan'<>'pro' then raise exception 'paid continuation stopped at %: %',turn,result; end if;
    if public.yogi_bound_counted_step(buyer,observed,100000)->>'allowed'<>'true' then raise exception 'lost reservation'; end if;
    perform public.yogi_settle_monthly_step(buyer,observed,10000);
  end loop;
  result := public.yogi_monthly_access(buyer,0,0);
  if result#>>'{usage,used}'<>'1' then raise exception 'settlement lost %',result;end if;
  if public.yogi_begin_counted_step(buyer,task,observed,repeat('a',64),true,true,0,0,1000000,1000)->>'reason'<>'duplicate' then
    raise exception 'long task replay';end if;
  update yogi_private.monthly_tasks set step_count=515 where user_id=buyer and task_id=task;
  if public.yogi_begin_counted_step(buyer,task,gen_random_uuid(),repeat('a',64),true,true,0,0,1000000,1000)->>'reason'<>'task_limit' then
    raise exception 'long task cap';end if;
end;
$$;
rollback;
