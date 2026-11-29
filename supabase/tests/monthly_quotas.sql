-- Disposable DB, after applying all migrations. No production customers or model calls.
begin;
do $test$
declare
  u uuid := gen_random_uuid();
  other_u uuid := gen_random_uuid();
  cash_u uuid := gen_random_uuid();
  ref uuid;
  cash_ref uuid;
  t uuid := gen_random_uuid();
  obs uuid := gen_random_uuid();
  renew_obs uuid := gen_random_uuid();
  goal text := repeat('a',64);
  r jsonb;
  activation timestamptz := now()-interval '5 days';
  renewed timestamptz := now()-interval '1 day';
  hold bigint := 4900000000;
begin
  insert into auth.users values(u),(other_u),(cash_u);
  if has_function_privilege('service_role','public.yogi_reserve_step(uuid,uuid)','execute')
    or has_function_privilege('service_role','public.yogi_reserve_hosted_step(uuid,uuid,boolean,boolean)','execute')
    or has_function_privilege('service_role','public.yogi_checkout(uuid,text,integer)','execute')
    or has_function_privilege('anon','public.yogi_monthly_access(uuid,integer,integer)','execute')
    or has_function_privilege('authenticated','public.yogi_monthly_checkout(uuid,text,integer,integer,integer)','execute')
    or has_function_privilege('authenticated','public.yogi_reserve_monthly_step(uuid,uuid,uuid,text,boolean,boolean,integer,integer,bigint)','execute')
    or has_function_privilege('authenticated','public.yogi_settle_monthly_step(uuid,uuid,bigint)','execute') then
    raise exception 'unmetered or unauthorized RPC available';
  end if;
  r := public.yogi_monthly_access(u,0);
  if r->>'plan'<>'free' or r#>>'{usage,limit}'<>'10' or r#>>'{usage,unit}'<>'tasks'
    or (r#>>'{usage,resetsAt}')::timestamptz <>
      (date_trunc('month',now() at time zone 'Asia/Seoul')+interval '1 month') at time zone 'Asia/Seoul'
    then raise exception 'incorrect free view %',r; end if;

  r := public.yogi_reserve_monthly_step(u,t,obs,goal,true,false,0);
  if r#>>'{usage,used}'<>'1' or r->>'allowed'<>'true' then raise exception 'first request %',r; end if;
  if public.yogi_reserve_monthly_step(u,t,obs,goal,true,false,0)->>'reason'<>'duplicate' or
     public.yogi_reserve_monthly_step(u,t,gen_random_uuid(),repeat('b',64),true,false,0)->>'reason'<>'task_mismatch'
    then raise exception 'task replay or goal change'; end if;
  r := public.yogi_reserve_monthly_step(u,t,gen_random_uuid(),goal,true,false,0);
  if r#>>'{usage,used}'<>'1' or r->>'allowed'<>'true' then raise exception 'continuation overcharged %',r; end if;
  for i in 2..10 loop
    r := public.yogi_reserve_monthly_step(u,gen_random_uuid(),gen_random_uuid(),goal,true,false,0);
    if (r#>>'{usage,used}')::int<>i or r->>'allowed'<>'true' then raise exception 'free task %: %',i,r; end if;
  end loop;
  r := public.yogi_reserve_monthly_step(u,gen_random_uuid(),gen_random_uuid(),goal,true,false,1000);
  if r->>'reason'<>'monthly_limit' or r#>>'{usage,used}'<>'10' then raise exception 'free cap bypass %',r; end if;
  r := public.yogi_reserve_monthly_step(u,t,gen_random_uuid(),goal,true,false,0);
  if r->>'allowed'<>'true' or r#>>'{usage,used}'<>'10' then raise exception 'already metered task denied %',r; end if;
  update yogi_private.monthly_tasks set step_count=33 where user_id=u and task_id=t;
  if public.yogi_reserve_monthly_step(u,t,gen_random_uuid(),goal,true,false,0)->>'reason'<>'task_limit'
    then raise exception 'per-task cap bypass'; end if;
  if public.yogi_monthly_access(other_u,0)#>>'{usage,used}'<>'0' then raise exception 'cross-account leak'; end if;
  update yogi_private.accounts set trial_ends_at=now()-interval '2 years' where user_id=u;
  update yogi_private.monthly_tasks set window_key='free/old-month' where user_id=u;
  if public.yogi_monthly_access(u,0)->>'plan'<>'free' or public.yogi_monthly_access(u,0)#>>'{usage,used}'<>'0'
    then raise exception 'expired former trial or previous month not reset'; end if;

  -- New buyers own the promise at checkout. A later setting with the same
  -- price must neither reuse the checkout nor change an existing allowance.
  ref := (public.yogi_monthly_checkout(other_u,'monthly',4900,2)->>'ref')::uuid;
  if (public.yogi_monthly_checkout(other_u,'monthly',4900,2)->>'ref')::uuid<>ref or
     (public.yogi_monthly_checkout(other_u,'monthly',4900,100)->>'ref')::uuid=ref then
    raise exception 'wrong quote reuse'; end if;
  perform public.yogi_apply_billing('monthly-count','monthly-count','paid',ref,'monthly','charge-count',
    activation,activation,now()+interval '25 days',4900);
  r := public.yogi_monthly_access(other_u,33);
  if r->>'plan'<>'pro' or r#>>'{usage,limit}'<>'2' then raise exception 'purchased quota lost: %',r; end if;
  for i in 1..2 loop
    r := public.yogi_reserve_monthly_step(other_u,gen_random_uuid(),gen_random_uuid(),goal,true,true,33);
    if r->>'allowed'<>'true' then raise exception 'Pro task failed %',r; end if;
  end loop;
  if public.yogi_reserve_monthly_step(other_u,gen_random_uuid(),gen_random_uuid(),goal,true,true,33)->>'reason'<>'monthly_limit'
    then raise exception 'Pro task cap bypass'; end if;
  perform public.yogi_apply_billing('monthly-grace','monthly-grace','retry',ref,'monthly','grace',
    renewed,activation,now()+interval '26 days',null);
  if public.yogi_monthly_access(other_u,12)#>>'{usage,used}'<>'2' then raise exception 'retry granted allowance'; end if;
  perform public.yogi_apply_billing('monthly-renew','monthly-renew','paid',ref,'monthly','charge-count-2',
    now(),activation,now()+interval '1 month',4900);
  r := public.yogi_monthly_access(other_u,0);
  if r#>>'{usage,used}'<>'0' or r#>>'{usage,limit}'<>'2' then raise exception 'wrong renewal window %',r; end if;

  -- KRW mode: hold a safe upper bound before each call, including two steps
  -- for the same task. Reconcile known provider costs to one millionth of a won.
  cash_ref := (public.yogi_monthly_checkout(cash_u,'monthly',4900,0,4900)->>'ref')::uuid;
  perform public.yogi_apply_billing('cash-initial','cash-initial','paid',cash_ref,'monthly','cash-charge',
    activation,activation,now()+interval '20 days',4900);
  if public.yogi_monthly_access(cash_u,0,500)#>>'{usage,limit}'<>'4900' then raise exception 'cash quote changed'; end if;
  if public.yogi_reserve_monthly_step(cash_u,t,obs,goal,true,true,0,500,0)->>'reason'<>'unconfigured'
    then raise exception 'unpriced call dispatched'; end if;
  r := public.yogi_reserve_monthly_step(cash_u,t,obs,goal,true,true,0,500,hold);
  if r->>'allowed'<>'true' or r#>>'{usage,used}'<>'4900' or r#>>'{usage,unit}'<>'krw' then raise exception 'reserve %',r; end if;
  if public.yogi_reserve_monthly_step(cash_u,t,gen_random_uuid(),goal,true,true,0,500,1)->>'reason'<>'monthly_limit'
    then raise exception 'budget overrun'; end if;
  if public.yogi_settle_monthly_step(other_u,obs,1)->>'settled'<>'false' or
     public.yogi_settle_monthly_step(cash_u,obs,hold+1)->>'settled'<>'false' or
     public.yogi_settle_monthly_step(cash_u,obs,1250000)->>'settled'<>'true' or
     public.yogi_settle_monthly_step(cash_u,obs,1250000)->>'settled'<>'true' or
     public.yogi_settle_monthly_step(cash_u,obs,1)->>'settled'<>'false'
    then raise exception 'unsafe settlement'; end if;
  if public.yogi_monthly_access(cash_u,200,0)#>>'{usage,used}'<>'2' then raise exception 'fractional costs lost'; end if;
  r := public.yogi_reserve_monthly_step(cash_u,t,renew_obs,goal,true,true,0,500,hold-1250000);
  if r->>'allowed'<>'true' or r#>>'{usage,used}'<>'4900' then raise exception 'precise remaining budget wrong %',r; end if;
  -- Each refund only changes the matched charge/product; past usage is kept.
  perform public.yogi_monthly_checkout(u,'other-product',4900,0,4900);
  perform public.yogi_apply_billing('cash-wrong-product','cash-wrong-product','refund',null,'other-product','cash-charge',
    renewed,activation,null,4900);
  if public.yogi_monthly_access(cash_u,0,4900)#>>'{usage,limit}'<>'4900' then raise exception 'wrong product refund applied'; end if;
  perform public.yogi_apply_billing('cash-partial','cash-partial','refund',null,'monthly','cash-charge',
    renewed,activation,null,900);
  if public.yogi_apply_billing('cash-partial','cash-partial','refund',null,'monthly','cash-charge',
    renewed,activation,null,900) <> 'duplicate' then raise exception 'refund replay accepted'; end if;
  r := public.yogi_monthly_access(cash_u,0,4900);
  if r#>>'{usage,limit}'<>'4000' or r#>>'{usage,used}'<>'4900' then raise exception 'partial refund or usage erased %',r; end if;
  perform public.yogi_apply_billing('cash-full','cash-full','refund',null,'monthly','cash-charge',
    renewed,activation,null,4000);
  -- Distinct provider events can share a merchant UID for partial refunds.
  -- Even excess reported refunds must not create a balance or affect renewal.
  perform public.yogi_apply_billing('cash-excess','cash-excess','refund',null,'monthly','cash-charge',
    renewed,activation,null,4000);
  r := public.yogi_reserve_monthly_step(cash_u,t,gen_random_uuid(),goal,true,true,0,4900,1);
  if r->>'reason'<>'monthly_limit' or r#>>'{usage,limit}'<>'0' or r->>'plan'<>'pro' then raise exception 'full refund enabled spend %',r; end if;

  -- A refunded future renewal must not deduct from another round, and must
  -- already be reflected when the matching signed payment arrives.
  perform public.yogi_apply_billing('cash-before-paid','cash-before-paid','refund',null,'monthly','cash-charge-2',
    renewed,activation,null,1000);
  perform public.yogi_apply_billing('cash-next','cash-next','paid',cash_ref,'monthly','cash-charge-2',
    renewed,activation,now()+interval '29 days',4900);
  r := public.yogi_monthly_access(cash_u,0,700);
  if r#>>'{usage,used}'<>'0' or r#>>'{usage,limit}'<>'3900' then raise exception 'old charge carried %',r; end if;
  perform public.yogi_settle_monthly_step(cash_u,renew_obs,0);
  if public.yogi_monthly_access(cash_u,0,700)#>>'{usage,used}'<>'0' then raise exception 'settled to wrong period'; end if;
  perform public.yogi_apply_billing('cash-end','cash-end','terminated',cash_ref,'monthly','cash-charge-2',
    now(),activation,now(),null);
  if public.yogi_monthly_access(cash_u,0,0)->>'plan'<>'free' then raise exception 'lapsed customer not free'; end if;
end;
$test$;
do $counted$
declare
  customer uuid:=gen_random_uuid(); other_user uuid:=gen_random_uuid(); ref uuid;
  obs uuid:=gen_random_uuid(); task uuid:=gen_random_uuid(); goal text:=repeat('b',64);
  activation timestamptz:=now()-interval '1 minute';
  r jsonb;
begin
  if has_function_privilege('authenticated','public.yogi_begin_counted_step(uuid,uuid,uuid,text,boolean,boolean,integer,integer,bigint,bigint)','execute')
    or has_function_privilege('anon','public.yogi_bound_counted_step(uuid,uuid,bigint)','execute') then
    raise exception 'public client can alter counted holds';
  end if;
  insert into auth.users values(customer),(other_user);
  ref := (public.yogi_monthly_checkout(customer,'sol',9900,0,4500)->>'ref')::uuid;
  if public.yogi_apply_billing('wrong-price','wrong-price','paid',ref,'sol','new-charge',
      activation,activation,now()+interval '1 month',4900)<>'mismatch' then raise exception 'old price paid new contract'; end if;
  perform public.yogi_apply_billing('new-sale','new-sale','paid',ref,'sol','new-charge',
    activation,activation,now()+interval '1 month',9900);
  r:=public.yogi_begin_counted_step(customer,task,obs,goal,true,true,0,4500,5000000000,1000000);
  if r->>'allowed'<>'true' or (r->>'reservedMicroKrw')::bigint<>4500000000 then raise exception 'unclamped hold %',r; end if;
  if public.yogi_begin_counted_step(customer,task,gen_random_uuid(),goal,true,true,0,4500,5000000000,1000000)->>'reason'<>'monthly_limit' then
    raise exception 'other request exceeded remaining balance'; end if;
  if public.yogi_bound_counted_step(other_user,obs,1000000)->>'allowed'<>'false' or
    public.yogi_bound_counted_step(customer,obs,4500000001)->>'allowed'<>'false' then raise exception 'invalid shrink'; end if;
  -- If the worker disappears before generation, the next status releases its unused hold.
  update yogi_private.api_charges set count_pending_until=now()-interval '1 minute' where user_id=customer and observation_id=obs;
  if public.yogi_monthly_access(customer,0,4500)#>>'{usage,used}'<>'0' or
    public.yogi_bound_counted_step(customer,obs,1)->>'allowed'<>'false' then raise exception 'stale generation possible'; end if;
  obs:=gen_random_uuid();
  perform public.yogi_begin_counted_step(customer,task,obs,goal,true,true,0,4500,5000000000,1000000);
  if public.yogi_bound_counted_step(customer,obs,3000000)->>'allowed'<>'true' or
    public.yogi_bound_counted_step(customer,obs,1000000)->>'allowed'<>'false' then raise exception 'accepted repeated generation'; end if;
  if public.yogi_settle_monthly_step(customer,obs,3000001)->>'settled'<>'false' or
    public.yogi_settle_monthly_step(customer,obs,1500000)->>'settled'<>'true' then raise exception 'invalid cost settlement'; end if;
  obs:=gen_random_uuid();
  perform public.yogi_begin_counted_step(customer,task,obs,goal,true,true,0,4500,5000000000,1000000);
  perform public.yogi_apply_billing('deduct-sale','deduct-sale','refund',null,'sol','new-charge',
    now(),activation,null,9900);
  if public.yogi_bound_counted_step(customer,obs,1000000)->>'reason'<>'monthly_limit' then raise exception 'refund ignored during count'; end if;
  if public.yogi_settle_monthly_step(customer,obs,0)->>'settled'<>'true' then raise exception 'failed to release unused hold'; end if;
end;
$counted$;
do $busy_customer$
declare
  customer uuid:=gen_random_uuid(); receipt uuid; ref uuid; task uuid; goal text:=repeat('c',64);
  activation timestamptz:=now()-interval '1 day';
  step_cost constant bigint:=5830000; -- 100 completed steps total 583 KRW.
  r jsonb;
begin
  insert into auth.users values(customer);
  ref:=(public.yogi_monthly_checkout(customer,'busy-plan',9900,0,4500)->>'ref')::uuid;
  perform public.yogi_apply_billing('busy-sale','busy-sale','paid',ref,'busy-plan','busy-round',
    activation,activation,now()+interval '29 days',9900);
  for i in 1..100 loop
    if (i-1)%25=0 then task:=gen_random_uuid(); end if;
    receipt:=gen_random_uuid();
    r:=public.yogi_begin_counted_step(customer,task,receipt,goal,true,true,0,4500,step_cost,1);
    if r->>'allowed'<>'true' then raise exception 'Pro step % with funds denied: %',i,r; end if;
    if public.yogi_bound_counted_step(customer,receipt,step_cost)->>'allowed'<>'true' or
      public.yogi_settle_monthly_step(customer,receipt,step_cost)->>'settled'<>'true' then
      raise exception 'Pro step % did not settle',i;
    end if;
  end loop;
  r:=public.yogi_monthly_access(customer,0,4500);
  if r#>>'{usage,limit}'<>'4500' or r#>>'{usage,used}'<>'583' then raise exception 'wrong balance %',r; end if;
  if public.yogi_begin_counted_step(customer,task,receipt,goal,true,true,0,4500,step_cost,1)->>'reason'<>'duplicate'
    then raise exception 'replay charged twice'; end if;
  r:=public.yogi_begin_counted_step(customer,task,gen_random_uuid(),goal,true,true,0,4500,4500000000,1);
  if r->>'allowed'<>'true' or r->>'reservedMicroKrw'<>'3917000000' then
    raise exception 'step 101 could not use the remaining 3,917 won: %',r;
  end if;
  if public.yogi_begin_counted_step(customer,task,gen_random_uuid(),goal,true,true,0,4500,1,1)->>'reason'<>'monthly_limit'
    then raise exception 'overlapping reservations exceeded budget'; end if;
end;
$busy_customer$;
do $failed$
declare
  u uuid:=gen_random_uuid(); other_u uuid:=gen_random_uuid(); buyer uuid:=gen_random_uuid(); ref uuid;
  t uuid:=gen_random_uuid(); last_t uuid:=gen_random_uuid(); obs uuid; ok_obs uuid; goal text:=repeat('c',64);
  r jsonb;
begin
  if has_function_privilege('anon','public.yogi_fail_monthly_step(uuid,uuid)','execute')
    or has_function_privilege('authenticated','public.yogi_fail_monthly_step(uuid,uuid)','execute')
    or not has_function_privilege('service_role','public.yogi_fail_monthly_step(uuid,uuid)','execute') then
    raise exception 'public client can return its own requests';
  end if;
  insert into auth.users values(u),(other_u),(buyer);
  obs:=gen_random_uuid();
  perform public.yogi_reserve_monthly_step(u,t,obs,goal,true,false,0);
  if public.yogi_monthly_access(u,0)#>>'{usage,used}'<>'1' then raise exception 'in-flight request not held'; end if;
  if public.yogi_fail_monthly_step(other_u,obs)->>'released'<>'false' or
    public.yogi_fail_monthly_step(u,gen_random_uuid())->>'released'<>'false' then raise exception 'foreign release'; end if;
  if public.yogi_fail_monthly_step(u,obs)->>'released'<>'true' or
    public.yogi_fail_monthly_step(u,obs)->>'released'<>'false' then raise exception 'release not idempotent'; end if;
  if public.yogi_monthly_access(u,0)#>>'{usage,used}'<>'0' then raise exception 'failed request deducted'; end if;
  if public.yogi_reserve_monthly_step(u,t,obs,goal,true,false,0)->>'reason'<>'duplicate' then
    raise exception 'failed observation replayed'; end if;

  -- Retrying the same task counts once; a later failure cannot undo its success.
  ok_obs:=gen_random_uuid();
  r:=public.yogi_reserve_monthly_step(u,t,ok_obs,goal,true,false,0);
  if r#>>'{usage,used}'<>'1' then raise exception 'retry not counted %',r; end if;
  obs:=gen_random_uuid();
  perform public.yogi_reserve_monthly_step(u,t,obs,goal,true,false,0);
  perform public.yogi_fail_monthly_step(u,obs);
  perform public.yogi_fail_monthly_step(u,obs);
  if public.yogi_monthly_access(u,0)#>>'{usage,used}'<>'1' then raise exception 'successful request returned'; end if;
  if (select step_count from yogi_private.monthly_tasks where user_id=u and task_id=t)<>3 then
    raise exception 'failures escaped the per-task cap'; end if;

  -- A released tenth task has no reserved slot once another task takes it.
  for i in 2..9 loop
    perform public.yogi_reserve_monthly_step(u,gen_random_uuid(),gen_random_uuid(),goal,true,false,0);
  end loop;
  obs:=gen_random_uuid();
  r:=public.yogi_reserve_monthly_step(u,last_t,obs,goal,true,false,0);
  if r#>>'{usage,used}'<>'10' then raise exception 'tenth %',r; end if;
  if public.yogi_reserve_monthly_step(u,gen_random_uuid(),gen_random_uuid(),goal,true,false,0)->>'reason'<>'monthly_limit' then
    raise exception 'concurrent request passed the cap'; end if;
  perform public.yogi_fail_monthly_step(u,obs);
  r:=public.yogi_reserve_monthly_step(u,gen_random_uuid(),gen_random_uuid(),goal,true,false,0);
  if r->>'allowed'<>'true' or r#>>'{usage,used}'<>'10' then raise exception 'returned slot unusable %',r; end if;
  if public.yogi_reserve_monthly_step(u,last_t,gen_random_uuid(),goal,true,false,0)->>'reason'<>'monthly_limit' then
    raise exception 'released task bypassed the cap'; end if;

  -- Failed calls can still cost the operator, so refunds are bounded per account.
  -- Ordinary admission is not: the request still runs, and counts as usual.
  for i in 1..20 loop
    obs:=gen_random_uuid();
    perform public.yogi_reserve_monthly_step(other_u,gen_random_uuid(),obs,goal,true,false,0);
    if public.yogi_fail_monthly_step(other_u,obs)->>'released'<>'true' then raise exception 'refund % denied',i; end if;
  end loop;
  obs:=gen_random_uuid();
  r:=public.yogi_reserve_monthly_step(other_u,gen_random_uuid(),obs,goal,true,false,0);
  if r->>'allowed'<>'true' or r#>>'{usage,used}'<>'1' then raise exception 'refunds throttled a request %',r; end if;
  if public.yogi_fail_monthly_step(other_u,obs)->>'released'<>'false' or
    public.yogi_monthly_access(other_u,0)#>>'{usage,used}'<>'1' then raise exception 'unlimited refunds'; end if;
  for i in 2..10 loop
    perform public.yogi_reserve_monthly_step(other_u,gen_random_uuid(),gen_random_uuid(),goal,true,false,0);
  end loop;
  if public.yogi_reserve_monthly_step(other_u,gen_random_uuid(),gen_random_uuid(),goal,true,false,0)->>'reason'<>'monthly_limit' then
    raise exception 'refunds bypassed the monthly cap'; end if;
  update yogi_private.model_steps set reserved_at=now()-interval '25 hours' where user_id=other_u and failed;
  if public.yogi_fail_monthly_step(other_u,obs)->>'released'<>'true' then raise exception 'refund window never reopened'; end if;

  -- Pro sold by task count gives failed requests back too.
  ref:=(public.yogi_monthly_checkout(buyer,'count',4900,2)->>'ref')::uuid;
  perform public.yogi_apply_billing('fail-sale','fail-sale','paid',ref,'count','fail-charge',
    now()-interval '1 minute',now()-interval '1 minute',now()+interval '1 month',4900);
  obs:=gen_random_uuid();
  perform public.yogi_reserve_monthly_step(buyer,t,obs,goal,true,true,2);
  perform public.yogi_fail_monthly_step(buyer,obs);
  if public.yogi_monthly_access(buyer,2)#>>'{usage,used}'<>'0' then raise exception 'failed Pro request deducted'; end if;
end;
$failed$;
rollback;
