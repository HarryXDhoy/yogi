-- Operator-funded Decisions overhead; deliberately independent of paid Sol
-- accounting and speech. Apply ONLY this new migration for this feature.
begin;
create schema if not exists yogi_private;

create table yogi_private.decision_counters (
  scope text primary key,
  user_id uuid unique references auth.users(id) on delete cascade,
  minute_at timestamptz not null,
  minute_requests integer not null default 0 check (minute_requests>=0),
  utc_day date not null,
  day_requests integer not null default 0 check (day_requests>=0),
  utc_month date not null,
  month_requests integer not null default 0 check (month_requests>=0),
  constraint decision_scope_owner check (
    (scope='global' and user_id is null) or (user_id is not null and scope=user_id::text)
  )
);
-- Permanent accepted request IDs: replay stays rejected across day/month rolls.
-- No goal, screen, action, text, image, key or provider response is stored.
create table yogi_private.decision_requests (
  user_id uuid not null references auth.users(id) on delete cascade,
  request_id uuid not null,
  reserved_at timestamptz not null default clock_timestamp(),
  primary key(user_id,request_id)
);
alter table yogi_private.decision_counters enable row level security;
alter table yogi_private.decision_requests enable row level security;
revoke all on yogi_private.decision_counters, yogi_private.decision_requests from public,anon,authenticated;

create function public.yogi_reserve_decision(p_user_id uuid,p_request_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  stamp timestamptz;
  today date;
  this_month date;
  scope_key text;
  counts yogi_private.decision_counters%rowtype;
  is_global boolean;
begin
  if p_user_id is null or p_request_id is null then
    raise exception 'Invalid decision reservation' using errcode='22023';
  end if;
  if not exists (select 1 from auth.identities where user_id=p_user_id and provider='google') then
    raise insufficient_privilege;
  end if;
  -- Same global lock order on every worker; check both scopes before charging.
  -- Timestamp AFTER acquiring the lock, so queued requests cannot use stale windows.
  perform pg_advisory_xact_lock(hashtextextended('yogi:decisions:global',0));
  stamp:=clock_timestamp();
  today:=(stamp at time zone 'UTC')::date;
  this_month:=date_trunc('month',stamp at time zone 'UTC')::date;
  if exists (select 1 from yogi_private.decision_requests where user_id=p_user_id and request_id=p_request_id) then
    return jsonb_build_object('allowed',false,'reason','duplicate');
  end if;
  foreach scope_key in array array['global',p_user_id::text] loop
    is_global:=scope_key='global';
    insert into yogi_private.decision_counters(scope,user_id,minute_at,utc_day,utc_month)
      values(scope_key,case when is_global then null else p_user_id end,stamp,today,this_month)
      on conflict(scope) do nothing;
    select * into counts from yogi_private.decision_counters where scope=scope_key for update;
    -- First-accepted-request minute window, not a wall-clock minute boundary.
    if counts.minute_at<=stamp-interval '1 minute' then
      counts.minute_at:=stamp; counts.minute_requests:=0;
    end if;
    if counts.utc_day<>today then
      counts.utc_day:=today; counts.day_requests:=0;
    end if;
    if counts.utc_month<>this_month then
      counts.utc_month:=this_month; counts.month_requests:=0;
    end if;
    if counts.minute_requests >= (case when is_global then 60 else 12 end) or
       counts.day_requests >= (case when is_global then 1500 else 120 end) or
       counts.month_requests >= (case when is_global then 12000 else 1000 end) then
      return jsonb_build_object('allowed',false,'reason','decision_limit');
    end if;
    -- Persist resets, but debit neither account nor global until BOTH pass.
    update yogi_private.decision_counters set minute_at=counts.minute_at,minute_requests=counts.minute_requests,
      utc_day=counts.utc_day,day_requests=counts.day_requests,
      utc_month=counts.utc_month,month_requests=counts.month_requests where scope=scope_key;
  end loop;
  insert into yogi_private.decision_requests(user_id,request_id,reserved_at) values(p_user_id,p_request_id,stamp);
  update yogi_private.decision_counters set minute_requests=minute_requests+1,
    day_requests=day_requests+1,month_requests=month_requests+1 where scope in ('global',p_user_id::text);
  return jsonb_build_object('allowed',true);
end;
$$;
revoke all on function public.yogi_reserve_decision(uuid,uuid) from public,anon,authenticated;
grant execute on function public.yogi_reserve_decision(uuid,uuid) to service_role;
comment on function public.yogi_reserve_decision(uuid,uuid) is
  'Server-only operator-funded Decisions attempts: account 12/minute,120/day,1000/month; global 60/minute,1500/day,12000/month. UTC days/months. Accepted IDs never refunded; failures/cancellation count.';
commit;
