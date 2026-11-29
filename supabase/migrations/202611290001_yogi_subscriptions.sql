-- Only verified Edge Functions can call the public RPCs. No browser role may
-- read the ledger, start a trial for another user, or set its own plan.
begin;

create schema yogi_private;
revoke all on schema yogi_private from public, anon, authenticated;

create table yogi_private.accounts (
  user_id uuid primary key references auth.users(id) on delete cascade,
  trial_ends_at timestamptz not null default (now() + interval '336 hours')
);
create table yogi_private.checkouts (
  ref uuid primary key default gen_random_uuid(),
  user_id uuid not null references yogi_private.accounts on delete cascade,
  product_id text not null check (length(product_id) between 1 and 256),
  price_krw integer not null check (price_krw > 0),
  created_at timestamptz not null default now()
);
create index on yogi_private.checkouts (user_id, created_at desc);

-- Store normalized facts only. The provider's raw body can contain buyer and
-- payment details. merchant_uid identifies one charge, ref identifies checkout,
-- and activated_at distinguishes subscriptions to the same checkout.
create table yogi_private.billing_events (
  event_id text primary key,
  delivery_key text not null unique,
  kind text not null check (kind in ('paid', 'retry', 'cancel', 'terminated', 'refund')),
  ref uuid references yogi_private.checkouts on delete cascade,
  product_id text not null,
  merchant_uid text not null,
  occurred_at timestamptz not null,
  activated_at timestamptz not null,
  ends_at timestamptz,
  amount_krw integer,
  check (ref is not null or kind = 'refund')
);
create unique index yogi_paid_merchant on yogi_private.billing_events (merchant_uid) where kind = 'paid';
create index on yogi_private.billing_events (ref, activated_at, occurred_at desc);
create index on yogi_private.billing_events (merchant_uid) where kind = 'refund';

create table yogi_private.model_steps (
  user_id uuid not null references yogi_private.accounts on delete cascade,
  observation_id uuid not null,
  reserved_at timestamptz not null default now(),
  primary key (user_id, observation_id)
);
create index on yogi_private.model_steps (user_id, reserved_at);

alter table yogi_private.accounts enable row level security;
alter table yogi_private.checkouts enable row level security;
alter table yogi_private.billing_events enable row level security;
alter table yogi_private.model_steps enable row level security;
revoke all on all tables in schema yogi_private from public, anon, authenticated;

create function public.yogi_access(p_user_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  trial_end timestamptz;
  pro_end timestamptz;
begin
  insert into yogi_private.accounts(user_id) values (p_user_id) on conflict do nothing;
  select trial_ends_at into strict trial_end from yogi_private.accounts where user_id = p_user_id;
  -- Fold immutable signed events by their occurrence time, never delivery
  -- order. Only subscriptions with a verified paid round can grant service.
  with timeline as (
    select e.ref, e.activated_at, e.kind, e.ends_at, e.occurred_at, e.event_id,
      bool_or(e.kind = 'paid') over sub as has_payment,
      min(e.ends_at) filter (where e.kind = 'terminated') over sub as final_end
    from yogi_private.billing_events e join yogi_private.checkouts c on c.ref = e.ref
    where c.user_id = p_user_id and e.kind <> 'refund'
    window sub as (partition by e.ref, e.activated_at)
  ), latest as (
    select distinct on (ref, activated_at) least(ends_at, final_end) as until
    from timeline where has_payment and ends_at is not null
    order by ref, activated_at, occurred_at desc,
      case kind when 'terminated' then 4 when 'cancel' then 3 when 'paid' then 2 else 1 end desc,
      event_id desc
  ) select max(until) into pro_end from latest;
  return jsonb_build_object(
    'plan', case when pro_end > now() then 'pro' when trial_end > now() then 'trial' else 'expired' end,
    'trialEndsAt', trial_end, 'proUntil', pro_end
  );
end;
$$;

create function public.yogi_checkout(p_user_id uuid, p_product_id text, p_amount integer) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  result_ref uuid;
begin
  insert into yogi_private.accounts(user_id) values (p_user_id) on conflict do nothing;
  perform 1 from yogi_private.accounts where user_id = p_user_id for update;
  if public.yogi_access(p_user_id)->>'plan' = 'pro' then
    return jsonb_build_object('error', 'already_pro');
  end if;
  select c.ref into result_ref from yogi_private.checkouts c
    where c.user_id = p_user_id and c.product_id = p_product_id and c.price_krw = p_amount
      and c.created_at > now() - interval '1 day'
      and not exists (select 1 from yogi_private.billing_events e where e.ref = c.ref)
    order by c.created_at desc limit 1;
  if result_ref is null then
    insert into yogi_private.checkouts(user_id, product_id, price_krw) values (p_user_id, p_product_id, p_amount)
      returning ref into result_ref;
  end if;
  return jsonb_build_object('ref', result_ref);
end;
$$;

create function public.yogi_reserve_step(p_user_id uuid, p_observation_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  recent integer;
  daily integer;
begin
  insert into yogi_private.accounts(user_id) values (p_user_id) on conflict do nothing;
  perform 1 from yogi_private.accounts where user_id = p_user_id for update;
  if public.yogi_access(p_user_id)->>'plan' = 'expired' then
    return jsonb_build_object('allowed', false, 'reason', 'expired');
  end if;
  -- Keep only the rolling 24h window for accounts that continue to use the service.
  delete from yogi_private.model_steps where user_id = p_user_id and reserved_at <= now() - interval '24 hours';
  if exists (select 1 from yogi_private.model_steps where user_id = p_user_id and observation_id = p_observation_id) then
    return jsonb_build_object('allowed', false, 'reason', 'duplicate');
  end if;
  select count(*) filter (where reserved_at > now() - interval '1 minute'), count(*) into recent, daily
    from yogi_private.model_steps where user_id = p_user_id;
  if recent >= 10 or daily >= 100 then
    return jsonb_build_object('allowed', false, 'reason', 'limit');
  end if;
  insert into yogi_private.model_steps(user_id, observation_id) values (p_user_id, p_observation_id);
  return jsonb_build_object('allowed', true);
end;
$$;

create function public.yogi_apply_billing(
  p_event_id text, p_delivery_key text, p_kind text, p_ref uuid, p_product_id text,
  p_merchant_uid text, p_occurred_at timestamptz, p_activated_at timestamptz,
  p_ends_at timestamptz, p_amount integer
) returns text language plpgsql security definer set search_path = '' as $$
declare
  checkout yogi_private.checkouts;
  inserted_id text;
begin
  if p_kind = 'refund' then
    -- No sellerReference on round refunds. Keep its merchant UID for a join
    -- even when it precedes payment. Groble specifies that a round refund
    -- does not end an otherwise active subscription.
    if not exists (select 1 from yogi_private.checkouts where product_id = p_product_id) then return 'ignored'; end if;
  else
    select * into checkout from yogi_private.checkouts where ref = p_ref;
    if not found or checkout.product_id <> p_product_id then return 'ignored'; end if;
    if p_kind = 'paid' and (p_amount is distinct from checkout.price_krw or p_ends_at is null) then return 'mismatch'; end if;
    perform 1 from yogi_private.accounts where user_id = checkout.user_id for update;
  end if;
  insert into yogi_private.billing_events(event_id, delivery_key, kind, ref, product_id,
    merchant_uid, occurred_at, activated_at, ends_at, amount_krw)
  values (p_event_id, p_delivery_key, p_kind, p_ref, p_product_id,
    p_merchant_uid, p_occurred_at, p_activated_at, p_ends_at, p_amount)
  on conflict do nothing returning event_id into inserted_id;
  if inserted_id is null then return 'duplicate'; end if;
  return 'applied';
end;
$$;

revoke all on function public.yogi_access(uuid), public.yogi_checkout(uuid,text,integer),
  public.yogi_reserve_step(uuid,uuid), public.yogi_apply_billing(text,text,text,uuid,text,text,timestamptz,timestamptz,timestamptz,integer)
  from public, anon, authenticated;
grant execute on function public.yogi_access(uuid), public.yogi_checkout(uuid,text,integer),
  public.yogi_reserve_step(uuid,uuid), public.yogi_apply_billing(text,text,text,uuid,text,text,timestamptz,timestamptz,timestamptz,integer)
  to service_role;
commit;
