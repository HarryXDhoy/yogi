-- Run on a disposable Supabase database after migrations. No model or payment calls.
begin;
create temporary table history_test_users as select gen_random_uuid() as a, gen_random_uuid() as b, gen_random_uuid() as guest;
insert into auth.users(id) select a from history_test_users union all select b from history_test_users union all select guest from history_test_users;
insert into auth.identities (user_id, provider_id, provider, identity_data)
  select id, id::text, 'google', jsonb_build_object('sub',id::text)
  from (select a as id from history_test_users union all select b from history_test_users) u;
grant select on history_test_users to authenticated;

create function pg_temp.assume_user(uid uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', uid::text, true);
  perform set_config('request.jwt.claims', jsonb_build_object('sub',uid,'role','authenticated')::text, true);
end; $$;
create function pg_temp.run(i uuid, th uuid, t bigint, q text) returns jsonb language sql as $$
  select jsonb_build_object('id',i,'threadId',th,'at',t,'question',q,'replies','[]'::jsonb,'outcome','');
$$;
create function pg_temp.check_true(ok boolean, msg text) returns void language plpgsql as $$
begin
  if ok is distinct from true then raise exception 'Failed: %', msg; end if;
end; $$;

set local role authenticated;
do $test$
declare
  u record;
  root_id uuid := gen_random_uuid();
  child_id uuid := gen_random_uuid();
  r1 jsonb := jsonb_build_object('id',gen_random_uuid(),'guide','A','reason','R','draft','D');
  r2 jsonb := jsonb_build_object('id',gen_random_uuid(),'guide','B','reason','R','action','blocked');
  row_a jsonb := pg_temp.run(root_id,root_id,100,'원래 질문');
  row_b jsonb := pg_temp.run(child_id,root_id,200,'다음 질문');
  data jsonb;
  batch jsonb;
  oldest jsonb;
  temp_id uuid;
  saved uuid;
  pages jsonb;
begin
  select * into u from history_test_users;
  perform pg_temp.assume_user(u.guest);
  begin
    perform public.yogi_sync_history();
    raise exception 'A non-Google account could use history';
  exception when insufficient_privilege then null; end;
  perform pg_temp.assume_user(u.a);
  perform pg_temp.check_true(not has_schema_privilege('authenticated','yogi_private','USAGE'), 'no private schema access');
  perform pg_temp.check_true(not has_function_privilege('anon','public.yogi_sync_history(jsonb,uuid[],uuid[])','EXECUTE'), 'no public RPC');
  data := public.yogi_sync_history(jsonb_build_array(row_a || jsonb_build_object('replies',jsonb_build_array(r1))));
  perform pg_temp.check_true(jsonb_array_length(data->'items') = 1, 'first upload');
  data := public.yogi_sync_history(jsonb_build_array(row_b,
    row_a || jsonb_build_object('question','changed','at',999,'threadId',child_id,'replies',jsonb_build_array(r2),'outcome','완료 · 끝')));
  perform pg_temp.check_true(data#>>'{items,0,id}'=child_id::text and data#>>'{items,1,threadId}'=root_id::text and
    data#>>'{items,1,question}'='원래 질문' and data#>>'{items,1,at}'='100','immutable identity, order, grouping');
  perform pg_temp.check_true(data#>>'{items,1,replies,0,guide}'='A' and data#>>'{items,1,replies,1,guide}'='B'
    and data#>>'{items,1,replies,1,action}'='blocked','independent replies merge in order');
  data := public.yogi_sync_history(jsonb_build_array(row_a || jsonb_build_object('replies',jsonb_build_array(r1,r2),'outcome','멈춤')));
  perform pg_temp.check_true(data#>>'{items,1,outcome}'='완료 · 끝' and jsonb_array_length(data#>'{items,1,replies}')=2,'retry and stale outcome');
  perform pg_temp.assume_user(u.b);
  perform pg_temp.check_true(public.yogi_sync_history()->'items'='[]'::jsonb,'owners isolated');
  perform public.yogi_sync_history(jsonb_build_array(row_a));
  perform pg_temp.assume_user(u.a);
  data := public.yogi_sync_history(p_deleted_runs=>array[child_id]);
  perform pg_temp.check_true(jsonb_array_length(data->'items')=1 and data#>>'{items,0,id}'=root_id::text,'delete individual turn');
  data := public.yogi_sync_history(jsonb_build_array(row_b));
  perform pg_temp.check_true(jsonb_array_length(data->'items')=1,'offline turn cannot resurrect');
  data := public.yogi_sync_history(jsonb_build_array(row_a),p_deleted_threads=>array[root_id]);
  perform pg_temp.check_true(data->'items'='[]'::jsonb,'same-batch deletion wins');
  data := public.yogi_sync_history(jsonb_build_array(row_a,row_b,pg_temp.run(gen_random_uuid(),root_id,300,'늦게 도착한 후속 질문')));
  perform pg_temp.check_true(data->'items'='[]'::jsonb,'deleted thread blocks stale snapshots and unseen children');
  perform pg_temp.assume_user(u.b);
  perform pg_temp.check_true(public.yogi_sync_history()#>>'{items,0,id}'=root_id::text,'deletion does not cross account');
  perform pg_temp.assume_user(u.a);
  select jsonb_agg(pg_temp.run(id,id,n,'Q') order by n) into batch from (select n,gen_random_uuid() as id from generate_series(1,30) n) s;
  oldest := batch->0;
  perform public.yogi_sync_history(batch);
  data := public.yogi_sync_history(jsonb_build_array(pg_temp.run(gen_random_uuid(),root_id,300,'deleted'),pg_temp.run(child_id,child_id,310,'deleted'),
    pg_temp.run(gen_random_uuid(),gen_random_uuid(),300,'new')));
  perform pg_temp.check_true(jsonb_array_length(data->'items')=30 and data#>>'{items,0,question}'='new','count-based eviction');
  data := public.yogi_sync_history(jsonb_build_array(oldest || jsonb_build_object('at',9999)));
  perform pg_temp.check_true(not (data->'items' @> jsonb_build_array(jsonb_build_object('id',oldest->>'id'))),'evicted run cannot return');
  temp_id := gen_random_uuid();
  perform public.yogi_sync_history(p_deleted_threads=>array[temp_id]);
  data := public.yogi_sync_history(jsonb_build_array(pg_temp.run(gen_random_uuid(),temp_id,400,'오프라인에서 생성')));
  perform pg_temp.check_true(not (data->'items' @> jsonb_build_array(jsonb_build_object('threadId',temp_id))),
    'offline deletion arriving before first upload wins');
  for i in 1..3 loop
    temp_id := gen_random_uuid();
    if i=1 then saved := temp_id; end if;
    select jsonb_agg(jsonb_build_object('id',gen_random_uuid(),'guide','G','reason','R','draft',repeat('한',6000))) into pages
      from generate_series(1,25);
    data := public.yogi_sync_history(jsonb_build_array(pg_temp.run(temp_id,temp_id,400+i,'내용') || jsonb_build_object('replies',pages)));
  end loop;
  perform pg_temp.check_true(jsonb_array_length(data->'items')=2 and octet_length(data::text)<=1048576,'byte limit uses UTF-8 bytes');
  data := public.yogi_sync_history(jsonb_build_array(pg_temp.run(saved,saved,999,'되살리기')));
  perform pg_temp.check_true(not (data->'items' @> jsonb_build_array(jsonb_build_object('id',saved))),
    'byte-based evictions cannot be replayed');
  begin
    perform public.yogi_sync_history(p_deleted_runs=>array(select gen_random_uuid() from generate_series(1,501)));
    raise exception 'Large delete array was accepted';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.yogi_sync_history(jsonb_build_array(oldest || jsonb_build_object('question',repeat('x',1001))));
    raise exception 'Long question was accepted';
  exception when invalid_parameter_value then null; end;
end;
$test$;
reset role;
-- Exhaust newly created IDs, then check that deleting known conversations, read
-- access and idempotent deletes are still available.
update yogi_private.conversation_writes set new_ids=1500 where owner_id=(select b from history_test_users);
set local role authenticated;
do $test$
declare
  known uuid;
begin
  perform pg_temp.assume_user((select b from history_test_users));
  known := (public.yogi_sync_history()#>>'{items,0,id}')::uuid;
  begin
    perform public.yogi_sync_history(p_deleted_threads=>array[gen_random_uuid()]);
    raise exception 'Unknown deletion markers were unbounded';
  exception when sqlstate 'PT429' then null; end;
  perform public.yogi_sync_history(p_deleted_threads=>array[known]);
  perform public.yogi_sync_history(p_deleted_threads=>array[known]);
  perform pg_temp.check_true(public.yogi_sync_history()->'items'='[]'::jsonb, 'delete known rows at rate limit');
end;
$test$;
reset role;
rollback;
