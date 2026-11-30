begin;

-- Quotes are immutable. All checkouts made by earlier workers sold a single month.
alter table yogi_private.checkouts add column billing_months integer not null default 1
  check (billing_months in (1,12)),
  add check (billing_months=1 or pro_budget_krw is not null);

create function public.yogi_monthly_checkout(
  p_user_id uuid,p_product_id text,p_amount integer,p_pro_limit integer,p_pro_budget_krw integer,p_billing_months integer
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  result_ref uuid;
begin
  if p_billing_months is null or p_billing_months not in (1,12) or
     (p_billing_months=12 and coalesce(p_pro_budget_krw,0)<=0) or
     (coalesce(p_pro_limit,0)>0) = (coalesce(p_pro_budget_krw,0)>0) or
     p_pro_budget_krw>p_amount or p_pro_limit<0 or p_pro_budget_krw<0 then
    return jsonb_build_object('error','unconfigured');
  end if;
  insert into yogi_private.accounts(user_id) values (p_user_id) on conflict do nothing;
  perform 1 from yogi_private.accounts where user_id=p_user_id for update;
  if yogi_private.quota_window(p_user_id,p_pro_limit,p_pro_budget_krw)->>'plan' = 'pro' then
    return jsonb_build_object('error','already_pro');
  end if;
  select c.ref into result_ref from yogi_private.checkouts c where
    c.user_id=p_user_id and c.product_id=p_product_id and c.price_krw=p_amount and c.billing_months=p_billing_months
    and c.pro_task_limit is not distinct from nullif(p_pro_limit,0) and c.pro_budget_krw is not distinct from nullif(p_pro_budget_krw,0)
    and not exists(select 1 from yogi_private.billing_events e where e.ref=c.ref)
    order by c.created_at desc limit 1;
  if result_ref is null then
    insert into yogi_private.checkouts(user_id,product_id,price_krw,pro_task_limit,pro_budget_krw,billing_months)
    values(p_user_id,p_product_id,p_amount,nullif(p_pro_limit,0),nullif(p_pro_budget_krw,0),p_billing_months)
    returning ref into result_ref;
  end if;
  return jsonb_build_object('ref',result_ref);
end;
$$;

-- The older API's five-argument quote and ten-argument receipt always mean monthly.
create or replace function public.yogi_monthly_checkout(
  p_user_id uuid,p_product_id text,p_amount integer,p_pro_limit integer,p_pro_budget_krw integer default 0
) returns jsonb language sql security definer set search_path = '' as $$
  select public.yogi_monthly_checkout(p_user_id,p_product_id,p_amount,p_pro_limit,p_pro_budget_krw,1);
$$;

create function public.yogi_apply_billing(
  p_event_id text,p_delivery_key text,p_kind text,p_ref uuid,p_product_id text,p_merchant_uid text,
  p_occurred_at timestamptz,p_activated_at timestamptz,p_ends_at timestamptz,p_amount integer,p_billing_months integer
) returns text language plpgsql security definer set search_path = '' as $$
begin
  if p_kind in ('refund','paid') then
    perform pg_advisory_xact_lock(hashtextextended(p_merchant_uid,0));
    if p_kind='paid' then
      if p_billing_months=12 and (p_ends_at<=p_occurred_at or
          p_ends_at > (date_trunc('day',p_occurred_at at time zone 'Asia/Seoul') + interval '12 months 1 day') at time zone 'Asia/Seoul') then
        return 'mismatch';
      end if;
      if exists(select 1 from yogi_private.checkouts where ref=p_ref and billing_months is distinct from p_billing_months) then
        return 'mismatch';
      end if;
    else
      perform 1 from yogi_private.accounts a
        join yogi_private.checkouts c on a.user_id=c.user_id
        join yogi_private.billing_events e on e.ref=c.ref
        where e.kind='paid' and e.merchant_uid=p_merchant_uid and e.product_id=p_product_id
        for update of a;
    end if;
  end if;
  return yogi_private.yogi_apply_billing(p_event_id,p_delivery_key,p_kind,p_ref,p_product_id,p_merchant_uid,
    p_occurred_at,p_activated_at,p_ends_at,p_amount);
end;
$$;

create or replace function public.yogi_apply_billing(
  p_event_id text,p_delivery_key text,p_kind text,p_ref uuid,p_product_id text,p_merchant_uid text,
  p_occurred_at timestamptz,p_activated_at timestamptz,p_ends_at timestamptz,p_amount integer
) returns text language sql security definer set search_path = '' as $$
  select public.yogi_apply_billing(p_event_id,p_delivery_key,p_kind,p_ref,p_product_id,p_merchant_uid,
    p_occurred_at,p_activated_at,p_ends_at,p_amount,case when p_kind='paid' then 1 end);
$$;

-- Groble uses Korea-local billing dates. Calculate each anniversary from the
-- paid date so a Jan 31 purchase resets on Feb 28/29 and then on Mar 31.
-- Grace or retry can extend access but never create a thirteenth allowance.
create function yogi_private.annual_allowance_window(p_paid_at timestamptz,p_until timestamptz,p_at timestamptz)
returns table (month_index integer,resets_at timestamptz) language sql stable set search_path = '' as $$
  with starts as (
    select n,(date_trunc('day',p_paid_at at time zone 'Asia/Seoul')+make_interval(months=>n))
      at time zone 'Asia/Seoul' as starts_at
    from generate_series(0,11) as months(n)
  ), windows as (
    select n,starts_at,least(lead(starts_at) over (order by n),p_until) as ends_at from starts
  )
  select n,ends_at from windows where p_at>=p_paid_at and p_at>=starts_at and p_at<ends_at;
$$;

-- Keep the installed metering policy for monthly and free accounts, including
-- preexisting reservations and the deployment's handling of failed free tasks.
alter function yogi_private.quota_window(uuid,integer,integer) rename to quota_window_before_annual;
create function yogi_private.quota_window(p_user_id uuid,p_pro_limit integer,p_pro_budget_krw integer default 0)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  view jsonb;
  charge_id text;
  charge_product text;
  paid_amount integer;
  budget integer;
  paid_at timestamptz;
  coverage_end timestamptz;
  period_end timestamptz;
  month_index integer;
  bucket text;
  refunded bigint;
  other_months_micro numeric;
  actual_or_held bigint;
begin
  view := yogi_private.quota_window_before_annual(p_user_id,p_pro_limit,p_pro_budget_krw);
  if view->>'plan'='free' then
    return view || jsonb_build_object('billingMonths',null);
  end if;
  -- The original function resolves out-of-order payment, retry, cancellation,
  -- and termination facts to one paid order. A paid merchant UID is unique.
  charge_id := substr(view->>'windowKey',length('paid/')+1);
  select e.product_id,e.amount_krw,e.occurred_at,c.pro_budget_krw into charge_product,paid_amount,paid_at,budget
    from yogi_private.billing_events e join yogi_private.checkouts c on c.ref=e.ref
    where e.kind='paid' and e.merchant_uid=charge_id and c.user_id=p_user_id and c.billing_months=12;
  if not found then
    return view || jsonb_build_object('billingMonths',1);
  end if;

  coverage_end := (view->>'proUntil')::timestamptz;
  select a.month_index,a.resets_at into strict month_index,period_end
    from yogi_private.annual_allowance_window(paid_at,coverage_end,now()) a;
  bucket := 'annual/' || charge_id || '/' || month_index;
  select coalesce(sum(e.amount_krw),0) into refunded from yogi_private.billing_events e
    where e.kind='refund' and e.merchant_uid=charge_id and e.product_id=charge_product;
  if refunded>0 then
    -- A refund reduces the funded fraction of all twelve allowances. Subtract
    -- actual and reserved costs from other months so refund credit is not reused.
    select coalesce(sum(coalesce(actual_micro_krw,reserved_micro_krw)),0) into other_months_micro
      from yogi_private.api_charges where user_id=p_user_id and window_key in (
        select 'annual/' || charge_id || '/' || n from generate_series(0,11) n where n<>month_index
      );
    budget := least(budget,greatest(0,floor(budget::numeric*12*greatest(0,paid_amount-refunded)/paid_amount
        - other_months_micro/1000000)));
  end if;
  select coalesce(sum(coalesce(actual_micro_krw,reserved_micro_krw)),0) into actual_or_held
    from yogi_private.api_charges where user_id=p_user_id and window_key=bucket;
  return view || jsonb_build_object('billingMonths',12,'windowKey',bucket,'microKrw',actual_or_held,
    'usage',jsonb_build_object('used',ceil(actual_or_held/1000000.0)::integer,'limit',budget,'resetsAt',period_end,'unit','krw'));
end;
$$;

revoke all on function public.yogi_monthly_checkout(uuid,text,integer,integer,integer,integer),
  public.yogi_apply_billing(text,text,text,uuid,text,text,timestamptz,timestamptz,timestamptz,integer,integer),
  yogi_private.annual_allowance_window(timestamptz,timestamptz,timestamptz),
  yogi_private.quota_window(uuid,integer,integer) from public,anon,authenticated;
grant execute on function public.yogi_monthly_checkout(uuid,text,integer,integer,integer,integer),
  public.yogi_apply_billing(text,text,text,uuid,text,text,timestamptz,timestamptz,timestamptz,integer,integer) to service_role;

commit;
