-- Run in a disposable local Supabase database after migrations. Rolls back all data.
begin;
do $tests$
declare
  u uuid := gen_random_uuid();
  other_user uuid := gen_random_uuid();
  ref uuid;
  second_ref uuid;
  obs uuid := gen_random_uuid();
  first_seen timestamptz;
  started timestamptz := now() - interval '4 weeks';
  e jsonb;
  i integer;
  body text;
begin
  if has_function_privilege('anon', 'public.yogi_checkout(uuid,text,integer)', 'execute')
     or has_function_privilege('authenticated', 'public.yogi_existing_access(uuid)', 'execute')
     or has_function_privilege('anon', 'public.yogi_known_billing_product(text)', 'execute')
     or has_function_privilege('authenticated', 'public.yogi_access(uuid)', 'execute')
     or has_function_privilege('authenticated', 'public.yogi_apply_billing(text,text,text,uuid,text,text,timestamptz,timestamptz,timestamptz,integer)', 'execute')
     or has_function_privilege('anon', 'public.yogi_reserve_step(uuid,uuid)', 'execute')
     or has_function_privilege('anon', 'public.yogi_reserve_hosted_step(uuid,uuid,boolean,boolean)', 'execute')
     or has_function_privilege('authenticated', 'public.yogi_reserve_hosted_step(uuid,uuid,boolean,boolean)', 'execute')
     or has_schema_privilege('authenticated', 'yogi_private', 'usage') then
    raise exception 'a client role can access private entitlements';
  end if;
  insert into auth.users(id) values (u),(other_user);
  if public.yogi_existing_access(u) is not null or exists(select 1 from yogi_private.accounts where user_id = u) then
    raise exception 'reading status started a trial';
  end if;
  e := public.yogi_access(u);
  if e <> public.yogi_existing_access(u) then raise exception 'initialized entitlement differs'; end if;
  first_seen := (e->>'trialEndsAt')::timestamptz;
  if e->>'plan' <> 'trial' or first_seen <> now() + interval '336 hours' then raise exception 'wrong trial'; end if;
  e := public.yogi_access(u);
  if first_seen <> (e->>'trialEndsAt')::timestamptz then raise exception 'trial moved on next connection'; end if;
  update yogi_private.accounts set trial_ends_at = now() - interval '1 day' where user_id = u;
  if public.yogi_access(u)->>'plan' <> 'expired' or public.yogi_reserve_step(u,obs)->>'reason' <> 'expired' then
    raise exception 'expired trial was usable';
  end if;
  ref := (public.yogi_checkout(u,'product-1',9900)->>'ref')::uuid;
  if not public.yogi_known_billing_product('product-1') or public.yogi_known_billing_product('never-sold') then
    raise exception 'failed product history lookup';
  end if;
  if ref is null or (public.yogi_checkout(u,'product-1',9900)->>'ref')::uuid <> ref then
    raise exception 'duplicate pending checkout';
  end if;
  update yogi_private.checkouts set created_at = now() - interval '14 days' where user_id = u;
  if (public.yogi_checkout(u,'product-1',9900)->>'ref')::uuid <> ref then
    raise exception 'a later visit created another unpaid checkout for the same purchase';
  end if;
  if (public.yogi_checkout(u,'product-1',12900)->>'ref')::uuid = ref then
    raise exception 'a changed price reused a previously issued checkout';
  end if;
  body := public.yogi_apply_billing('wrong','key-wrong','paid',ref,'product-1','charge0',started,started,now()+interval '1 day',1);
  if body <> 'mismatch' then raise exception 'incorrect amount'; end if;
  body := public.yogi_apply_billing('foreign','key-foreign','paid',ref,'another product','charge0',started,started,now()+interval '1 day',9900);
  if body <> 'ignored' then raise exception 'incorrect product'; end if;
  body := public.yogi_apply_billing('orphan','key-orphan','paid',gen_random_uuid(),'product-1','charge0',started,started,now()+interval '1 day',9900);
  if body <> 'ignored' then raise exception 'unknown order'; end if;
  if public.yogi_access(u)->>'plan' <> 'expired' then raise exception 'mismatched payment unlocked Pro'; end if;

  -- Cancellation can arrive before the original paid event. Only the latter grants access.
  perform public.yogi_apply_billing('cancel','key-cancel','cancel',ref,'product-1','charge1',now(),started,now()+interval '3 days',null);
  if public.yogi_access(u)->>'plan' <> 'expired' then raise exception 'cancel granted unpaid access'; end if;
  body := public.yogi_apply_billing('paid','key-paid','paid',ref,'product-1','charge1',started,started,now()+interval '4 days',9900);
  if body <> 'applied' then raise exception 'first charge'; end if;
  e := public.yogi_access(u);
  if e->>'plan' <> 'pro' or (e->>'proUntil')::timestamptz <> now()+interval '3 days' then raise exception 'period end'; end if;
  if public.yogi_checkout(u,'product-1',9900)->>'error' <> 'already_pro' then raise exception 'duplicate checkout while pro'; end if;
  if public.yogi_access(other_user)->>'plan' <> 'trial' then raise exception 'cross-account access'; end if;
  body := public.yogi_apply_billing('paid','key-paid','paid',ref,'product-1','charge1',started,started,now()+interval '4 days',9900);
  if body <> 'duplicate' then raise exception 'event idempotency'; end if;
  body := public.yogi_apply_billing('different','delivery2','paid',ref,'product-1','charge1',started,started,now()+interval '4 days',9900);
  if body <> 'duplicate' then raise exception 'charge idempotency'; end if;
  body := public.yogi_apply_billing('different','delivery3','paid',ref,'product-1','charge1',started,started,now()+interval '9 days',9900);
  if body <> 'conflict' then raise exception 'conflicting charge silently accepted'; end if;
  second_ref := (public.yogi_checkout(other_user,'product-1',9900)->>'ref')::uuid;
  body := public.yogi_apply_billing('cross-user','key-cross-user','paid',second_ref,'product-1','charge1',started,started,now()+interval '4 days',9900);
  if body <> 'conflict' or public.yogi_existing_access(other_user)->>'plan' <> 'trial' then raise exception 'payment reused by another account'; end if;
  perform public.yogi_apply_billing('refund','key-refund','refund',null,'product-1','charge1',now(),started,null,1000);
  if public.yogi_access(u)->>'plan' <> 'pro' then raise exception 'round refund ended subscription'; end if;
  perform public.yogi_apply_billing('ended','key-ended','terminated',ref,'product-1','charge1',now(),started,now(),null);
  perform public.yogi_apply_billing('late-renew','key-renew','paid',ref,'product-1','charge2',now()-interval '5 hours',started,now()+interval '28 days',9900);
  if public.yogi_access(u)->>'plan' <> 'expired' then raise exception 'late payment resurrected ended subscription'; end if;

  second_ref := (public.yogi_checkout(u,'product-1',9900)->>'ref')::uuid;
  if ref = second_ref then raise exception 'checkout reference reused after termination'; end if;
  perform public.yogi_apply_billing('grace','key-grace','retry',second_ref,'product-1','charge3',now(),now()-interval '1 month',now()+interval '7 days',null);
  if public.yogi_access(u)->>'plan' <> 'expired' then raise exception 'failed charge alone granted Pro'; end if;
  perform public.yogi_apply_billing('other-paid','key-other-paid','paid',second_ref,'product-1','charge4',now()-interval '1 month',now()-interval '1 month',now(),9900);
  e := public.yogi_access(u);
  if e->>'plan' <> 'pro' or (e->>'proUntil')::timestamptz <> now()+interval '7 days' then raise exception 'failed renewal grace'; end if;

  if public.yogi_reserve_step(other_user,obs)->>'allowed' <> 'true' then raise exception 'trial model inaccessible'; end if;
  if public.yogi_reserve_step(other_user,obs)->>'reason' <> 'duplicate' then raise exception 'duplicate model call'; end if;
  for i in 1..9 loop
    if public.yogi_reserve_step(other_user,gen_random_uuid())->>'allowed' <> 'true' then raise exception 'minute limit early'; end if;
  end loop;
  if public.yogi_reserve_step(other_user,gen_random_uuid())->>'reason' <> 'limit' then raise exception 'minute limit'; end if;
  update yogi_private.model_steps set reserved_at=now()-interval '2 minutes' where user_id=other_user;
  insert into yogi_private.model_steps(user_id, observation_id, reserved_at)
    select other_user,gen_random_uuid(),now()-interval '1 hour' from generate_series(1,90);
  if public.yogi_reserve_step(other_user,gen_random_uuid())->>'reason' <> 'limit' then raise exception 'daily limit'; end if;
end $tests$;
rollback;
