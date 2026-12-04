-- Run only on a disposable database. All changes roll back.
begin;
set local time zone 'America/Los_Angeles';
do $test$
declare
  u uuid:=gen_random_uuid(); other_u uuid:=gen_random_uuid(); nongoogle uuid:=gen_random_uuid();
  request_id uuid:=gen_random_uuid(); r jsonb; baseline integer;
begin
  if has_function_privilege('anon','public.yogi_reserve_speech(uuid,uuid,integer)','execute') or
     has_function_privilege('authenticated','public.yogi_reserve_speech(uuid,uuid,integer)','execute') or
     not has_function_privilege('service_role','public.yogi_reserve_speech(uuid,uuid,integer)','execute') or
     has_table_privilege('authenticated','yogi_private.speech_counters','select') or
     not (select relrowsecurity from pg_class where oid='yogi_private.speech_counters'::regclass) then
    raise exception 'speech permissions';
  end if;
  insert into auth.users(id) values(u),(other_u),(nongoogle);
  insert into auth.identities(id,user_id,provider_id,provider,identity_data)
    values(gen_random_uuid(),u,u::text,'google','{}'),(gen_random_uuid(),other_u,other_u::text,'google','{}');
  begin
    perform public.yogi_reserve_speech(nongoogle,gen_random_uuid(),10);
    raise exception 'non-Google accepted';
  exception when insufficient_privilege then null; end;
  begin
    perform public.yogi_reserve_speech(u,gen_random_uuid(),601);
    raise exception 'oversized accepted';
  exception when invalid_parameter_value then null; end;

  if public.yogi_reserve_speech(u,request_id,20)->>'allowed'<>'true' then raise exception 'first call'; end if;
  if public.yogi_reserve_speech(u,request_id,20)->>'reason'<>'duplicate' then raise exception 'duplicate accepted'; end if;
  if (select day_requests from yogi_private.speech_counters where scope='global')<>1 then raise exception 'duplicate debited'; end if;
  for i in 1..3 loop perform public.yogi_reserve_speech(u,gen_random_uuid(),20); end loop;
  if public.yogi_reserve_speech(u,gen_random_uuid(),20)->>'reason'<>'speech_limit' then raise exception 'minute limit'; end if;
  if (select day_requests from yogi_private.speech_counters where scope='global')<>4 then raise exception 'account denial debited global'; end if;
  if public.yogi_reserve_speech(other_u,gen_random_uuid(),20)->>'allowed'<>'true' then raise exception 'separate account'; end if;

  update yogi_private.speech_counters set minute_at=clock_timestamp()-interval '2 minutes';
  if public.yogi_reserve_speech(u,gen_random_uuid(),20)->>'allowed'<>'true' then raise exception 'minute expiry'; end if;
  update yogi_private.speech_counters set day_requests=20 where user_id=u;
  if public.yogi_reserve_speech(u,gen_random_uuid(),20)->>'reason'<>'speech_limit' then raise exception 'day cap'; end if;
  update yogi_private.speech_counters set utc_day=current_date-2,minute_at=clock_timestamp()-interval '2 minutes';
  if public.yogi_reserve_speech(u,gen_random_uuid(),20)->>'allowed'<>'true' then raise exception 'UTC day reset'; end if;
  if exists(select 1 from yogi_private.speech_counters where scope in ('global',u::text) and utc_day<>(clock_timestamp() at time zone 'UTC')::date) then raise exception 'timezone dependent day'; end if;

  update yogi_private.speech_counters set month_requests=100 where user_id=u;
  if public.yogi_reserve_speech(u,gen_random_uuid(),20)->>'reason'<>'speech_limit' then raise exception 'month cap'; end if;
  update yogi_private.speech_counters set utc_month='2000-01-01',minute_at=clock_timestamp()-interval '2 minutes';
  if public.yogi_reserve_speech(u,request_id,20)->>'allowed'<>'true' then raise exception 'month reset'; end if;
  if (select cardinality(request_ids) from yogi_private.speech_counters where user_id=u)<>1 then raise exception 'old ids retained'; end if;
  update yogi_private.speech_counters set day_characters=9999 where user_id=u;
  if public.yogi_reserve_speech(u,gen_random_uuid(),20)->>'reason'<>'speech_limit' then raise exception 'character day cap'; end if;
  update yogi_private.speech_counters set day_characters=0,month_characters=49999 where user_id=u;
  if public.yogi_reserve_speech(u,gen_random_uuid(),20)->>'reason'<>'speech_limit' then raise exception 'character month cap'; end if;

  select day_requests into baseline from yogi_private.speech_counters where user_id=other_u;
  update yogi_private.speech_counters set minute_requests=20 where scope='global';
  if public.yogi_reserve_speech(other_u,gen_random_uuid(),20)->>'reason'<>'speech_limit' then raise exception 'global minute'; end if;
  update yogi_private.speech_counters set minute_requests=0,day_requests=120 where scope='global';
  if public.yogi_reserve_speech(other_u,gen_random_uuid(),20)->>'reason'<>'speech_limit' then raise exception 'global day'; end if;
  update yogi_private.speech_counters set day_requests=0,month_requests=2000 where scope='global';
  if public.yogi_reserve_speech(other_u,gen_random_uuid(),20)->>'reason'<>'speech_limit' then raise exception 'global month'; end if;
  if (select day_requests from yogi_private.speech_counters where user_id=other_u)<>baseline then raise exception 'global denial debited account'; end if;
  delete from auth.users where id=u;
  if exists(select 1 from yogi_private.speech_counters where user_id=u) then raise exception 'deleted account retained'; end if;
end;
$test$;
rollback;
