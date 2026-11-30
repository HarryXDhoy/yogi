-- Disposable database only. A month is based on the Korea-local paid date,
-- not the date the payment webhook reached Yogi or the database session timezone.
begin;
set local time zone 'America/Los_Angeles';
do $test$
declare
  u uuid := gen_random_uuid();
  other_u uuid := gen_random_uuid();
  ref uuid;
  month_ref uuid;
  activation timestamptz := now() - interval '3 months 5 days';
  renewal_ref uuid;
  first_sale timestamptz := activation - interval '1 year';
  paid_end timestamptz := ((activation at time zone 'Asia/Seoul')::date+interval '12 months') at time zone 'Asia/Seoul';
  checkout_price integer := 53900;
  task uuid := gen_random_uuid();
  obs uuid := gen_random_uuid();
  old_obs uuid := gen_random_uuid();
  goal text := repeat('e',64);
  r jsonb;
  bucket text;
  calendar record;
begin
  if has_function_privilege('authenticated','public.yogi_monthly_checkout(uuid,text,int,int,int,int)','execute') or
    has_function_privilege('anon','public.yogi_apply_billing(text,text,text,uuid,text,text,timestamptz,timestamptz,timestamptz,int,int)','execute') or
    has_function_privilege('authenticated','yogi_private.quota_window(uuid,int,int)','execute') or
    not has_function_privilege('service_role','public.yogi_monthly_checkout(uuid,text,int,int,int,int)','execute') then
    raise exception 'annual billing RPC permissions';
  end if;

  -- Clip in February and return to the original day of month in March.
  for calendar in select * from (values
    ('2024-01-31 16:00+09'::timestamptz,0,'2024-02-29 00:00+09'::timestamptz),
    ('2024-02-28 23:59:59.999999+09',0,'2024-02-29 00:00+09'),
    ('2024-02-29 00:00+09',1,'2024-03-31 00:00+09'),
    ('2024-03-31 00:00+09',2,'2024-04-30 00:00+09'),
    ('2025-01-30 23:59:59.999999+09',11,'2025-01-31 00:00+09')
  ) t(stamp,i,resets) loop
    if not exists (select 1 from yogi_private.annual_allowance_window('2024-01-31 16:00+09','2025-01-31 00:00+09',calendar.stamp)
      where month_index=calendar.i and resets_at=calendar.resets) then raise exception 'wrong annual anniversary %',calendar; end if;
  end loop;
  if exists(select 1 from yogi_private.annual_allowance_window('2024-01-31 16:00+09','2025-01-31 00:00+09','2024-01-31 10:00+09')) or
    exists(select 1 from yogi_private.annual_allowance_window('2024-01-31 16:00+09','2025-01-31 00:00+09','2025-01-31 00:00+09')) or
    (select month_index from yogi_private.annual_allowance_window('2024-01-31 16:00+09','2025-02-04 00:00+09','2025-02-01 00:00+09'))<>11 then
    raise exception 'entitlement before payment, beyond expiry, or a thirteenth allowance in grace';
  end if;
  -- Leap-day anniversary and an early end are independent of the session timezone.
  if (select resets_at from yogi_private.annual_allowance_window('2024-02-29 23:10+09','2025-02-28 00:00+09','2025-01-29 00:00+09'))
      is distinct from '2025-02-28 00:00+09'::timestamptz or
     (select resets_at from yogi_private.annual_allowance_window('2025-01-31 00:00+09','2025-02-12 09:00+09','2025-02-03 09:00+09'))
      is distinct from '2025-02-12 09:00+09'::timestamptz then raise exception 'incorrect clipped annual boundary'; end if;

  insert into auth.users(id) values(u),(other_u);
  r := public.yogi_monthly_access(u,0,4500);
  if not r ? 'billingMonths' or r->>'billingMonths' is not null then raise exception 'free annual readiness %',r; end if;
  month_ref := (public.yogi_monthly_checkout(u,'example-product',checkout_price,0,4500)->>'ref')::uuid;
  ref := (public.yogi_monthly_checkout(u,'example-product',checkout_price,0,4500,12)->>'ref')::uuid;
  if ref=month_ref or ref is null or
    (public.yogi_monthly_checkout(u,'example-product',checkout_price,0,4500,12)->>'ref')::uuid is distinct from ref then
    raise exception 'interval-specific quote reuse';
  end if;
  if public.yogi_monthly_checkout(u,'annual',checkout_price,12,0,12)->>'error' is distinct from 'unconfigured' or
     public.yogi_monthly_checkout(u,'annual',checkout_price,0,4500,6)->>'error' is distinct from 'unconfigured' then
    raise exception 'unsupported annual quote';
  end if;
  if public.yogi_apply_billing('a-bad','a-bad','paid',ref,'example-product','a-charge',activation,activation,paid_end,checkout_price)<>'mismatch' or
     public.yogi_apply_billing('a-bad','a-bad','paid',month_ref,'example-product','a-charge',activation,activation,paid_end,checkout_price,12)<>'mismatch' or
     public.yogi_apply_billing('a-bad','a-bad','paid',ref,'example-product','a-charge',activation,activation,paid_end,4900,12)<>'mismatch' or
     public.yogi_apply_billing('a-bad','a-bad','paid',ref,'example-product','a-charge',activation,activation,paid_end+interval '1 year',checkout_price,12)<>'mismatch'
  then raise exception 'invalid annual payment accepted'; end if;

  if public.yogi_apply_billing('a-paid','a-paid','paid',ref,'example-product','a-charge',activation,activation,paid_end,checkout_price,12)<>'applied' or
    public.yogi_apply_billing('a-paid','a-retry','paid',ref,'example-product','a-charge',activation,activation,paid_end,checkout_price,12)<>'duplicate'
  then raise exception 'annual payment delivery'; end if;
  r := public.yogi_monthly_access(u,0,999);
  if r->>'plan' is distinct from 'pro' or r->>'billingMonths' is distinct from '12' or
    (r->>'proUntil')::timestamptz is distinct from paid_end or
    (r#>>'{usage,resetsAt}')::timestamptz is distinct from
      (((activation at time zone 'Asia/Seoul')::date+interval '4 months') at time zone 'Asia/Seoul') or
    r#>>'{usage,limit}' is distinct from '4500' or r#>>'{usage,used}' is distinct from '0' then
    raise exception 'annual entitlement or first available monthly balance %',r;
  end if;
  if public.yogi_monthly_checkout(u,'annual',checkout_price,0,4500,12)->>'error' is distinct from 'already_pro' then
    raise exception 'active subscriber checkout'; end if;

  -- A previous month's held charge does not spend the new allowance.
  insert into yogi_private.api_charges(user_id,observation_id,window_key,reserved_micro_krw)
    values(u,old_obs,'annual/a-charge/2',4500000000);
  r := public.yogi_reserve_monthly_step(u,task,obs,goal,true,true,0,900,4500000000);
  if r->>'allowed' is distinct from 'true' or r#>>'{usage,used}' is distinct from '4500' then raise exception 'new allowance unavailable %',r; end if;
  select window_key into strict bucket from yogi_private.api_charges where user_id=u and observation_id=obs;
  if bucket<>'annual/a-charge/3' or public.yogi_reserve_monthly_step(u,gen_random_uuid(),gen_random_uuid(),goal,true,true,0,4500,1)->>'reason' is distinct from 'monthly_limit' then
    raise exception 'wrong window or cap';
  end if;
  if public.yogi_settle_monthly_step(u,old_obs,4500000000)->>'settled'<>'true' or
    public.yogi_settle_monthly_step(u,obs,600000000)->>'settled'<>'true' or
    public.yogi_monthly_access(u,0,4500)#>>'{usage,used}' is distinct from '600' then raise exception 'late settlement affected new window'; end if;

  perform public.yogi_apply_billing('a-cancel','a-cancel','cancel',ref,'example-product','a-charge',now()-interval '1 second',activation,paid_end,null,null);
  if public.yogi_monthly_access(u,0,4500)#>>'{usage,used}' is distinct from '600' then raise exception 'cancellation changed current window'; end if;
  perform public.yogi_apply_billing('a-refund','a-refund','refund',null,'example-product','a-charge',now(),activation,null,48510,null);
  r := public.yogi_monthly_access(u,0,4500);
  if r#>>'{usage,limit}' is distinct from '900' or r#>>'{usage,used}' is distinct from '600' then raise exception 'refund reused past funds %',r; end if;
  perform public.yogi_apply_billing('a-refund-rest','a-refund-rest','refund',null,'example-product','a-charge',now(),activation,null,5390,null);
  if public.yogi_monthly_access(u,0,4500)#>>'{usage,limit}' is distinct from '0' then raise exception 'full refund'; end if;
  perform public.yogi_apply_billing('a-end','a-end','terminated',ref,'example-product','a-charge',now(),activation,now(),null,null);
  if public.yogi_monthly_access(u,0,4500)->>'plan' is distinct from 'free' or public.yogi_monthly_access(other_u,0,4500)->>'plan' is distinct from 'free' then
    raise exception 'terminated or unrelated entitlement'; end if;

  -- An out-of-order annual renewal has its own money, even if the older
  -- receipt, refund and cancellation are delivered after the renewal.
  renewal_ref := (public.yogi_monthly_checkout(other_u,'annual-only',checkout_price,0,4500,12)->>'ref')::uuid;
  perform public.yogi_apply_billing('renew-year2','renew-year2','paid',renewal_ref,'annual-only','renew-charge2',
    activation,first_sale,paid_end,checkout_price,12);
  perform public.yogi_apply_billing('renew-year1','renew-year1','paid',renewal_ref,'annual-only','renew-charge1',
    first_sale,first_sale,activation,checkout_price,12);
  perform public.yogi_apply_billing('renew-refund1','renew-refund1','refund',null,'annual-only','renew-charge1',
    now(),first_sale,null,checkout_price,null);
  perform public.yogi_apply_billing('renew-cancel1','renew-cancel1','cancel',renewal_ref,'annual-only','renew-charge1',
    activation-interval '1 day',first_sale,activation,null,null);
  insert into yogi_private.api_charges(user_id,observation_id,window_key,reserved_micro_krw)
    values(other_u,gen_random_uuid(),'annual/renew-charge1/3',4500000000);
  r := yogi_private.quota_window(other_u,0,4500);
  if r->>'windowKey' is distinct from 'annual/renew-charge2/3' or r->>'billingMonths' is distinct from '12' or
    r#>>'{usage,used}' is distinct from '0' or r#>>'{usage,limit}' is distinct from '4500' then
    raise exception 'late previous-year events changed annual renewal %',r; end if;
end $test$;
rollback;
