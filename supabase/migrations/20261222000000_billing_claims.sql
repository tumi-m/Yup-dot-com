-- ============================================================
-- Billing: a payment is never lost between being claimed and applied.
--
-- Each Paystack event is recorded in billing_events before it is applied, so
-- a repeat changes nothing. An event recorded by a server that then stopped,
-- or lost the database, looked applied for ever: the customer had paid and
-- stayed on Free. An event now says it is being worked on (pending_since)
-- until the change it makes is saved, in the same transaction, and one left
-- unfinished is taken up again when Paystack resends it.
--
-- Run once in the Supabase SQL editor (schema.sql already includes it). Safe
-- to run again, and before or after deploying: events recorded without
-- pending_since count as applied, as they did.
-- ============================================================

alter table public.billing_events add column if not exists pending_since timestamptz;

-- Saves what an event changes on an account, and marks the event applied, all
-- or nothing. False, with nothing changed, when the account isn't as p_seen
-- says it was read: another payment was applied meanwhile, and the caller
-- works its change out again.
create or replace function public.apply_billing(
  p_user uuid,
  p_patch jsonb,
  p_seen jsonb default null,
  p_finish text[] default '{}',
  p_set_card boolean default false,
  p_card text default null,
  p_period text default null
) returns boolean
language plpgsql
set search_path = ''
as $$
declare
  r public.profiles%rowtype;
begin
  select * into r from public.profiles where id = p_user for update;
  if not found then
    raise exception 'apply_billing: no profile';
  end if;
  if p_seen is not null and (
       r.paid_until is distinct from (p_seen ->> 'paid_until')::timestamptz
    or r.prepaid_plan is distinct from (p_seen ->> 'prepaid_plan')
    or r.current_period_end is distinct from (p_seen ->> 'current_period_end')::timestamptz
    or r.subscription_plan is distinct from (p_seen ->> 'subscription_plan')
    or r.subscription_status is distinct from (p_seen ->> 'subscription_status')
    or r.paystack_subscription_code is distinct from (p_seen ->> 'paystack_subscription_code')
  ) then
    return false;
  end if;

  if p_period is not null then
    insert into public.subscription_periods (user_id, reference, updated_at) values (p_user, p_period, now())
      on conflict (user_id) do update set reference = excluded.reference, updated_at = excluded.updated_at;
  end if;
  if p_set_card and p_card is not null then
    insert into public.subscription_starts (user_id, authorization_hash, updated_at) values (p_user, p_card, now())
      on conflict (user_id) do update set authorization_hash = excluded.authorization_hash, updated_at = excluded.updated_at;
  elsif p_set_card then
    delete from public.subscription_starts where user_id = p_user;
  end if;

  update public.profiles set
    plan = case when p_patch ? 'plan' then p_patch ->> 'plan' else plan end,
    subscription_plan = case when p_patch ? 'subscription_plan' then p_patch ->> 'subscription_plan' else subscription_plan end,
    subscription_status = case when p_patch ? 'subscription_status' then p_patch ->> 'subscription_status' else subscription_status end,
    current_period_end = case when p_patch ? 'current_period_end' then (p_patch ->> 'current_period_end')::timestamptz else current_period_end end,
    prepaid_plan = case when p_patch ? 'prepaid_plan' then p_patch ->> 'prepaid_plan' else prepaid_plan end,
    paid_until = case when p_patch ? 'paid_until' then (p_patch ->> 'paid_until')::timestamptz else paid_until end,
    paystack_customer_code = case when p_patch ? 'paystack_customer_code' then p_patch ->> 'paystack_customer_code' else paystack_customer_code end,
    paystack_subscription_code = case when p_patch ? 'paystack_subscription_code' then p_patch ->> 'paystack_subscription_code' else paystack_subscription_code end,
    paystack_email_token = case when p_patch ? 'paystack_email_token' then p_patch ->> 'paystack_email_token' else paystack_email_token end
  where id = p_user;

  update public.billing_events set pending_since = null where id = any (p_finish);
  return true;
end;
$$;

revoke all on function public.apply_billing(uuid, jsonb, jsonb, text[], boolean, text, text) from public, anon, authenticated;
grant execute on function public.apply_billing(uuid, jsonb, jsonb, text[], boolean, text, text) to service_role;

-- PostgREST keeps the old column and function list until told.
notify pgrst, 'reload schema';
