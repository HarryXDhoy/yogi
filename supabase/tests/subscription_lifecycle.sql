-- Run after migrations on a disposable Supabase database. For the five signed
-- billing facts below every delivery order (5! = 120) is equally possible.
begin;
do $test$
declare
  delivered integer[];
  seen integer[];
  step integer;
  u uuid;
  ref uuid;
  activation timestamptz := now() - interval '1 month 2 days';
  kind text[] := array['paid', 'retry', 'paid', 'cancel', 'terminated'];
  occurred timestamptz[] := array[activation, now() - interval '2 days', now() - interval '1 day',
    now() - interval '2 hours', now() - interval '1 hour'];
  coverage timestamptz[] := array[now() - interval '2 days', now() + interval '5 days', now() + interval '26 days',
    now() + interval '26 days', now() - interval '1 hour'];
  -- A failed renewal has its own merchant ID. A manually recovered payment
  -- gets another, reused by its cancellation and termination events.
  charge text[] := array['first', 'failed-renewal', 'second', 'second', 'second'];
  expected_end timestamptz;
  access jsonb;
  runs integer := 0;
begin
  for delivered in
    with recursive orders(path) as (
      select array[]::integer[]
      union all
      select path || i from orders, generate_series(1,5) as i where not i = any(path)
    ) select path from orders where cardinality(path) = 5
  loop
    runs := runs + 1;
    u := gen_random_uuid();
    insert into auth.users(id) values(u);
    ref := (public.yogi_checkout(u,'monthly',9900)->>'ref')::uuid;
    update yogi_private.accounts set trial_ends_at = now() - interval '1 day' where user_id = u;
    seen := array[]::integer[];
    foreach step in array delivered loop
      perform public.yogi_apply_billing(u::text || '-evt-' || step, u::text || '-key-' || step, kind[step], ref, 'monthly',
        u::text || charge[step], occurred[step], activation, coverage[step], case when kind[step] = 'paid' then 9900 end);
      seen := seen || step;
      expected_end := case
        when not (1 = any(seen) or 3 = any(seen)) then null
        when 5 = any(seen) then coverage[5]
        when 4 = any(seen) then coverage[4]
        when 3 = any(seen) then coverage[3]
        when 2 = any(seen) then coverage[2]
        else coverage[1]
      end;
      access := public.yogi_existing_access(u);
      if (access->>'proUntil')::timestamptz is distinct from expected_end
        or access->>'plan' <> (case when expected_end > now() then 'pro' else 'expired' end) then
        raise exception 'Incorrect coverage after events %, got %, expected %', seen, access, expected_end;
      end if;
    end loop;

    -- Repurchasing via a bookmarked checkout can reuse its ref. Groble gives
    -- the fresh subscription a new activation time. Old events stay attached
    -- to the previous activation, even when they are replayed later.
    perform public.yogi_apply_billing(u::text || '-new',u::text || '-new-key','paid',ref,'monthly',u::text || 'third',
      now(),now(),now() + interval '1 month',9900);
    perform public.yogi_apply_billing(u::text || '-evt-5',u::text || '-key-5','terminated',ref,'monthly',
      u::text || charge[5],occurred[5],activation,coverage[5],null);
    if public.yogi_existing_access(u)->>'plan' <> 'pro' then raise exception 'old termination closed a new subscription'; end if;
  end loop;
  if runs <> 120 then raise exception 'unexpected number of delivery orders %', runs; end if;
end $test$;
rollback;
