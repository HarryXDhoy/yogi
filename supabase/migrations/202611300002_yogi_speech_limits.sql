-- Operator-funded speech is a separate, bounded benefit, not a paid task.
-- Self-contained: does not change plan/billing tables or require failed-step migration.
begin;
create schema if not exists yogi_private;

create table yogi_private.speech_counters (
  scope text primary key,
  user_id uuid unique references auth.users(id) on delete cascade,
  minute_at timestamptz not null,
  minute_requests integer not null default 0 check (minute_requests>=0),
  utc_day date not null,
  day_requests integer not null default 0 check (day_requests>=0),
  day_characters integer not null default 0 check (day_characters>=0),
  utc_month date not null,
  month_requests integer not null default 0 check (month_requests>=0),
  month_characters integer not null default 0 check (month_characters>=0),
  request_ids uuid[] not null default '{}',
  constraint speech_scope_owner check (
    (scope='global' and user_id is null) or (user_id is not null and scope=user_id::text)
  )
);
alter table yogi_private.speech_counters enable row level security;
revoke all on yogi_private.speech_counters from public, anon, authenticated;

create function public.yogi_reserve_speech(p_user_id uuid,p_request_id uuid,p_characters integer)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  stamp timestamptz := clock_timestamp();
  utc_day date := (stamp at time zone 'UTC')::date;
  utc_month date := date_trunc('month',stamp at time zone 'UTC')::date;
  scope_key text;
  counts yogi_private.speech_counters%rowtype;
  is_global boolean;
begin
  if p_user_id is null or p_request_id is null or p_characters is null or
     p_characters<1 or p_characters>600 then
    raise exception 'Invalid speech reservation' using errcode='22023';
  end if;
  if not exists (select 1 from auth.identities where user_id=p_user_id and provider='google') then
    raise insufficient_privilege;
  end if;
  -- Global before account: concurrent edge workers cannot overspend either cap.
  -- The transaction ends before any provider request is made.
  perform pg_advisory_xact_lock(hashtextextended('yogi:speech:global',0));
  foreach scope_key in array array['global',p_user_id::text] loop
    is_global := scope_key='global';
    insert into yogi_private.speech_counters(scope,user_id,minute_at,utc_day,utc_month)
      values(scope_key,case when is_global then null else p_user_id end,stamp,utc_day,utc_month)
      on conflict(scope) do nothing;
    select * into counts from yogi_private.speech_counters where scope=scope_key for update;
    -- Fixed minute window anchored at the first accepted request, never reset
    -- merely because the wall clock crosses a minute boundary.
    if counts.minute_at<=stamp-interval '1 minute' then
      counts.minute_at:=stamp; counts.minute_requests:=0;
    end if;
    if counts.utc_day<>utc_day then
      counts.utc_day:=utc_day; counts.day_requests:=0; counts.day_characters:=0;
    end if;
    if counts.utc_month<>utc_month then
      counts.utc_month:=utc_month; counts.month_requests:=0; counts.month_characters:=0; counts.request_ids:='{}';
    end if;
    if not is_global and p_request_id=any(counts.request_ids) then
      return jsonb_build_object('allowed',false,'reason','duplicate');
    end if;
    if counts.minute_requests >= (case when is_global then 20 else 4 end) or
       counts.day_requests >= (case when is_global then 120 else 20 end) or
       counts.month_requests >= (case when is_global then 2000 else 100 end) or
       counts.day_characters+p_characters > (case when is_global then 72000 else 10000 end) or
       counts.month_characters+p_characters > (case when is_global then 1200000 else 50000 end) then
      return jsonb_build_object('allowed',false,'reason','speech_limit');
    end if;
    -- Persist window rollovers here, but debit neither scope until both pass.
    update yogi_private.speech_counters set minute_at=counts.minute_at,minute_requests=counts.minute_requests,
      utc_day=counts.utc_day,day_requests=counts.day_requests,day_characters=counts.day_characters,
      utc_month=counts.utc_month,month_requests=counts.month_requests,month_characters=counts.month_characters,
      request_ids=counts.request_ids where scope=scope_key;
  end loop;
  update yogi_private.speech_counters set minute_requests=minute_requests+1,day_requests=day_requests+1,
    day_characters=day_characters+p_characters,month_requests=month_requests+1,month_characters=month_characters+p_characters,
    request_ids=case when scope='global' then '{}'::uuid[] else array_append(request_ids,p_request_id) end
    where scope in ('global',p_user_id::text);
  return jsonb_build_object('allowed',true);
end;
$$;
revoke all on function public.yogi_reserve_speech(uuid,uuid,integer) from public,anon,authenticated;
grant execute on function public.yogi_reserve_speech(uuid,uuid,integer) to service_role;
comment on function public.yogi_reserve_speech(uuid,uuid,integer) is
  'Server-only atomic speech caps. No text/audio stored. Failed/cancelled attempts stay counted. UTC day/month resets.';
commit;
