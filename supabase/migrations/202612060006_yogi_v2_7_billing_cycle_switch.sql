-- Yogi v2.7.0 Migration: Monthly <-> Annual Billing Cycle Switch Support
-- Allows active Pro/Max subscribers to switch billing_months (1 <-> 12) for their tier
-- when their current subscription is scheduled to cancel at period end OR after explicit
-- cycle-switch confirmation (p_allow_cycle_switch = true), while continuing to block
-- identical (tier, billing_months, budget) duplicate checkouts.

begin;

drop function if exists public.yogi_create_checkout(uuid, text, text, integer, integer, integer, text, text, integer);

create or replace function public.yogi_create_checkout(
  p_user_id uuid,
  p_tier text,
  p_product_id text,
  p_price_krw integer,
  p_monthly_budget_krw integer,
  p_billing_months integer,
  p_provider text default 'groble',
  p_currency text default 'KRW',
  p_price_minor integer default null,
  p_allow_cycle_switch boolean default false
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  win jsonb;
  ent yogi.entitlements%rowtype;
  existing_ref uuid;
  eff_provider text := coalesce(nullif(trim(p_provider), ''), 'groble');
  eff_currency text := coalesce(nullif(trim(p_currency), ''), 'KRW');
  eff_minor integer := coalesce(p_price_minor, p_price_krw);
  eff_product_id text := trim(coalesce(p_product_id, ''));
  is_paid boolean := false;
  current_plan text := 'free';
  current_budget integer := 0;
  current_months integer := 1;
  is_canceling boolean := false;
  is_cycle_switch boolean := false;
begin
  if p_user_id is null or p_tier not in ('pro', 'max') or p_billing_months not in (1, 12)
     or eff_provider not in ('groble', 'polar', 'stripe')
     or eff_currency not in ('KRW', 'USD')
     or coalesce(p_price_krw, 0) <= 0 or coalesce(p_monthly_budget_krw, 0) <= 0
     or coalesce(eff_minor, 0) <= 0
     or p_monthly_budget_krw > p_price_krw or nullif(eff_product_id, '') is null then
    return jsonb_build_object('error', 'invalid');
  end if;

  insert into yogi.accounts(user_id) values (p_user_id) on conflict do nothing;
  perform 1 from yogi.accounts where user_id = p_user_id for update;

  win := yogi.resolve_window(p_user_id, now());
  select * into ent from yogi.entitlements where user_id = p_user_id;

  is_paid := coalesce((win->>'isPaid')::boolean, false);
  current_plan := coalesce(win->>'plan', 'free');
  current_budget := coalesce((win->>'monthlyBudgetKrw')::integer, 0);
  current_months := coalesce((win->>'billingMonths')::integer, ent.billing_months, 1);
  is_canceling := coalesce((win->>'cancelAtPeriodEnd')::boolean, ent.cancel_at_period_end, false);
  is_cycle_switch := (
    current_plan in ('pro', 'max')
    and current_plan = p_tier
    and current_months <> p_billing_months
    and (is_canceling or coalesce(p_allow_cycle_switch, false))
  );

  if is_paid then
    if is_cycle_switch then
      null;
    elsif current_plan = 'max' then
      return jsonb_build_object('error', 'already_pro');
    elsif current_plan = p_tier and current_budget >= p_monthly_budget_krw then
      return jsonb_build_object('error', 'already_pro');
    end if;
  end if;

  select o.ref into existing_ref
  from yogi.billing_orders o
  where o.user_id = p_user_id
    and o.order_kind = 'subscription'
    and o.plan_tier = p_tier
    and o.product_id = eff_product_id
    and o.price_krw = p_price_krw
    and o.monthly_budget_krw = p_monthly_budget_krw
    and o.billing_months = p_billing_months
    and o.provider = eff_provider
    and o.currency = eff_currency
    and coalesce(o.price_minor, o.price_krw) = eff_minor
    and not exists (select 1 from yogi.billing_events e where e.order_ref = o.ref)
  order by o.created_at desc
  limit 1;

  if existing_ref is null then
    insert into yogi.billing_orders(
      user_id, plan_tier, product_id, price_krw, monthly_budget_krw, billing_months,
      provider, currency, price_minor, order_kind
    ) values (
      p_user_id, p_tier, eff_product_id, p_price_krw, p_monthly_budget_krw, p_billing_months,
      eff_provider, eff_currency, eff_minor, 'subscription'
    ) returning ref into existing_ref;
  end if;

  return jsonb_build_object('ref', existing_ref);
end;
$$;

revoke all on function
  public.yogi_create_checkout(uuid, text, text, integer, integer, integer, text, text, integer, boolean)
from public, anon, authenticated;

grant execute on function
  public.yogi_create_checkout(uuid, text, text, integer, integer, integer, text, text, integer, boolean)
to service_role;

commit;
