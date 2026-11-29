-- Account history is visible only through the RPC. No client-supplied owner.
begin;

create table yogi_private.conversation_runs (
  owner_id uuid not null references auth.users(id) on delete cascade,
  id uuid not null,
  thread_id uuid not null,
  started_at bigint not null,
  item jsonb not null,
  primary key (owner_id, id)
);

-- Keep only opaque IDs after deletion. An offline installation can return
-- much later with a pre-deletion snapshot or a new turn in the deleted thread.
create table yogi_private.conversation_deletions (
  owner_id uuid not null references auth.users(id) on delete cascade,
  id uuid not null,
  is_thread boolean not null,
  primary key (owner_id, id, is_thread)
);
-- The RPC is callable by signed-in clients outside the Chrome UI. Bound how
-- quickly one account can create durable UUIDs, including speculative deletes.
create table yogi_private.conversation_writes (
  owner_id uuid primary key references auth.users(id) on delete cascade,
  utc_day date not null,
  new_ids integer not null
);
alter table yogi_private.conversation_writes enable row level security;
alter table yogi_private.conversation_runs enable row level security;
alter table yogi_private.conversation_deletions enable row level security;
revoke all on yogi_private.conversation_runs, yogi_private.conversation_deletions, yogi_private.conversation_writes from public, anon, authenticated;

create function public.yogi_sync_history(
  p_items jsonb default '[]',
  p_deleted_runs uuid[] default '{}',
  p_deleted_threads uuid[] default '{}'
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  entry jsonb;
  reply jsonb;
  replies jsonb;
  old_item jsonb;
  run_id uuid;
  thread_id uuid;
  reply_id uuid;
  started bigint;
  outcome text;
  growth integer := 0;
  result jsonb;
begin
  if uid is null or not exists (
    select 1 from auth.identities i where i.user_id = uid and i.provider = 'google'
  ) then raise insufficient_privilege; end if;
  if jsonb_typeof(p_items) is distinct from 'array' or
     p_deleted_runs is null or p_deleted_threads is null then
    raise exception 'Invalid history request' using errcode='22023';
  end if;
  if jsonb_array_length(p_items) > 30 or octet_length(p_items::text) > 1572864 or
     cardinality(p_deleted_runs) > 500 or cardinality(p_deleted_threads) > 500 or
     coalesce(array_ndims(p_deleted_runs),1) <> 1 or coalesce(array_ndims(p_deleted_threads),1) <> 1 or
     array_position(p_deleted_runs, null) is not null or array_position(p_deleted_threads, null) is not null then
    raise exception 'Invalid history limits' using errcode='22023';
  end if;

  -- Serialize reads and writes for this owner, including their first upload.
  perform pg_advisory_xact_lock(hashtextextended('yogi:history:' || uid::text, 0));
  if cardinality(p_deleted_runs) + cardinality(p_deleted_threads) > 0 then
    with markers as (
      insert into yogi_private.conversation_deletions (owner_id, id, is_thread)
        select uid, unnest(p_deleted_runs), false
        union all select uid, unnest(p_deleted_threads), true
        on conflict do nothing returning id, is_thread
    )
    select count(*) into growth from markers m where not exists (
      select 1 from yogi_private.conversation_runs r where r.owner_id = uid
        and (case when m.is_thread then r.thread_id else r.id end) = m.id
    );
    with removed as (
      delete from yogi_private.conversation_runs r where r.owner_id = uid
        and (r.id = any(p_deleted_runs) or r.thread_id = any(p_deleted_threads))
        returning r.id
    )
    insert into yogi_private.conversation_deletions (owner_id, id, is_thread)
      select uid, id, false from removed on conflict do nothing;
  end if;

  for entry in select value from jsonb_array_elements(p_items) loop
    if jsonb_typeof(entry) is distinct from 'object' or
       jsonb_typeof(entry->'id') is distinct from 'string' or
       jsonb_typeof(entry->'at') is distinct from 'number' or
       (entry->>'at') !~ '^[1-9][0-9]{0,15}$' or
       jsonb_typeof(entry->'question') is distinct from 'string' or
       btrim(entry->>'question') = '' or length(entry->>'question') > 1000 or
       (entry ? 'outcome' and jsonb_typeof(entry->'outcome') <> 'string') or length(entry->>'outcome') > 640 or
       (entry ? 'replies' and jsonb_typeof(entry->'replies') <> 'array') then
      raise exception 'Invalid conversation item' using errcode='22023';
    end if;
    run_id := (entry->>'id')::uuid;
    thread_id := coalesce((entry->>'threadId')::uuid, run_id);
    started := least((entry->>'at')::bigint, floor(extract(epoch from now())*1000)::bigint);
    outcome := coalesce(entry->>'outcome','');
    if jsonb_array_length(entry->'replies') > 32 then
      raise exception 'Too many replies' using errcode='22023';
    end if;
    if exists (select 1 from yogi_private.conversation_deletions d where d.owner_id = uid
               and (d.id = run_id or (d.is_thread and d.id = thread_id))) then
      continue;
    end if;

    select r.item into old_item from yogi_private.conversation_runs r where r.owner_id = uid and r.id = run_id;
    replies := coalesce(old_item->'replies','[]'::jsonb);
    for reply in select value from jsonb_array_elements(entry->'replies') loop
      if jsonb_typeof(reply->'id') is distinct from 'string' or
         jsonb_typeof(reply->'guide') is distinct from 'string' or length(reply->>'guide') > 320 or
         jsonb_typeof(reply->'reason') is distinct from 'string' or length(reply->>'reason') > 320 or
         (reply ? 'draft' and jsonb_typeof(reply->'draft') <> 'string') or length(reply->>'draft') > 6000 then
        raise exception 'Invalid conversation reply' using errcode='22023';
      end if;
      reply_id := (reply->>'id')::uuid;
      if jsonb_array_length(replies) < 32 and not (replies @> jsonb_build_array(jsonb_build_object('id',reply_id))) then
        replies := replies || jsonb_build_array(jsonb_build_object('id',reply_id,'guide',reply->>'guide',
          'reason',reply->>'reason','draft',coalesce(reply->>'draft','')) ||
          case when reply->>'action' = 'blocked' then '{"action":"blocked"}'::jsonb else '{}'::jsonb end);
      end if;
    end loop;
    -- A stale device can add missing replies but cannot reset a completed
    -- outcome, rename a question, move its thread or change its order.
    if old_item is not null then
      if outcome = '' or old_item->>'outcome' like '완료 · %' then outcome := old_item->>'outcome'; end if;
      update yogi_private.conversation_runs r set item = old_item || jsonb_build_object('replies',replies,'outcome',outcome)
        where r.owner_id = uid and r.id = run_id;
    else
      growth := growth + 1;
      insert into yogi_private.conversation_runs values (uid,run_id,thread_id,started,
        jsonb_build_object('id',run_id,'threadId',thread_id,'at',started,'question',entry->>'question','replies',replies,'outcome',outcome));
    end if;
  end loop;

  if growth > 0 then
    insert into yogi_private.conversation_writes as w values (uid,(now() at time zone 'UTC')::date,growth)
      on conflict (owner_id) do update set utc_day = excluded.utc_day,
        new_ids = excluded.new_ids + case when w.utc_day = excluded.utc_day then w.new_ids else 0 end
      where w.utc_day <> excluded.utc_day or w.new_ids + excluded.new_ids <= 1500;
    if not found then raise exception 'History write limit' using errcode='PT429'; end if;
  end if;
  if jsonb_array_length(p_items) > 0 then
    with ranked as (
      select r.id, row_number() over recent as n, sum(octet_length(r.item::text)) over recent as bytes
      from yogi_private.conversation_runs r where r.owner_id = uid
      window recent as (order by r.started_at desc, r.id desc rows unbounded preceding)
    ), evicted as (
      delete from yogi_private.conversation_runs r using ranked
        where r.owner_id = uid and r.id = ranked.id and (ranked.n > 30 or ranked.bytes > 1048576)
        returning r.id
    )
    insert into yogi_private.conversation_deletions (owner_id, id, is_thread)
      select uid, id, false from evicted on conflict do nothing;
  end if;
  select coalesce(jsonb_agg(r.item order by r.started_at desc, r.id desc), '[]'::jsonb)
    into result from yogi_private.conversation_runs r where r.owner_id = uid;
  return jsonb_build_object('items',result);
end;
$$;
revoke all on function public.yogi_sync_history(jsonb,uuid[],uuid[]) from public, anon, service_role;
grant execute on function public.yogi_sync_history(jsonb,uuid[],uuid[]) to authenticated;
commit;
