begin;

-- Read-only status is also used while the hosted model is unconfigured.
-- A status check must never start a new user's trial in that case.
create function public.yogi_existing_access(p_user_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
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
  ), coverage as (
    select max(until) as pro_until from latest
  )
  select jsonb_build_object(
    'plan', case when pro_until > now() then 'pro' when trial_ends_at > now() then 'trial' else 'expired' end,
    'trialEndsAt', trial_ends_at, 'proUntil', pro_until
  ) from yogi_private.accounts cross join coverage where user_id = p_user_id;
$$;

create or replace function public.yogi_access(p_user_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  insert into yogi_private.accounts(user_id) values (p_user_id) on conflict do nothing;
  return public.yogi_existing_access(p_user_id);
end;
$$;

create or replace function public.yogi_checkout(p_user_id uuid, p_product_id text, p_amount integer) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  result_ref uuid;
begin
  insert into yogi_private.accounts(user_id) values (p_user_id) on conflict do nothing;
  perform 1 from yogi_private.accounts where user_id = p_user_id for update;
  if public.yogi_existing_access(p_user_id)->>'plan' = 'pro' then
    return jsonb_build_object('error', 'already_pro');
  end if;
  -- Groble's purchase link remains valid when reopened later. A day boundary
  -- cannot invalidate an outstanding ref, and never requires another order.
  select c.ref into result_ref from yogi_private.checkouts c
    where c.user_id = p_user_id and c.product_id = p_product_id and c.price_krw = p_amount
      and not exists (select 1 from yogi_private.billing_events e where e.ref = c.ref)
    order by c.created_at desc limit 1;
  if result_ref is null then
    insert into yogi_private.checkouts(user_id, product_id, price_krw) values (p_user_id, p_product_id, p_amount)
      returning ref into result_ref;
  end if;
  return jsonb_build_object('ref', result_ref);
end;
$$;

create index yogi_checkouts_product on yogi_private.checkouts(product_id);
create function public.yogi_known_billing_product(p_product_id text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from yogi_private.checkouts where product_id = p_product_id);
$$;

create or replace function public.yogi_apply_billing(
  p_event_id text, p_delivery_key text, p_kind text, p_ref uuid, p_product_id text,
  p_merchant_uid text, p_occurred_at timestamptz, p_activated_at timestamptz,
  p_ends_at timestamptz, p_amount integer
) returns text language plpgsql security definer set search_path = '' as $$
declare
  checkout yogi_private.checkouts;
  inserted_id text;
begin
  if p_kind = 'refund' then
    if not public.yogi_known_billing_product(p_product_id) then return 'ignored'; end if;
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
  if inserted_id is not null then return 'applied'; end if;

  -- A replay must identify the same checkout, round and entitlement facts.
  -- A reused delivery key or charge ID for a different order needs attention
  -- in the seller dashboard, even though neither order is mutated here.
  if exists (
    select 1 from yogi_private.billing_events e
    where (e.event_id = p_event_id or e.delivery_key = p_delivery_key
      or (p_kind = 'paid' and e.kind = 'paid' and e.merchant_uid = p_merchant_uid))
      and (e.kind, e.ref, e.product_id, e.merchant_uid, e.occurred_at, e.activated_at, e.ends_at, e.amount_krw)
        is distinct from (p_kind, p_ref, p_product_id, p_merchant_uid, p_occurred_at, p_activated_at, p_ends_at, p_amount)
  ) then return 'conflict'; end if;
  return 'duplicate';
end;
$$;

revoke all on function public.yogi_existing_access(uuid), public.yogi_known_billing_product(text)
  from public, anon, authenticated;
grant execute on function public.yogi_existing_access(uuid), public.yogi_known_billing_product(text) to service_role;
commit;
