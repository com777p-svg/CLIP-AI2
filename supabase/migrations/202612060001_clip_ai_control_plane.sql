-- CLIP AI control plane: account-linked wallet and immutable coin ledger.
-- Apply this migration to a Supabase project before setting Netlify environment variables.
create extension if not exists pgcrypto;

create table if not exists public.clipai_wallets (
  user_id uuid primary key references auth.users(id) on delete cascade,
  yellow_balance bigint not null default 0,
  blue_balance bigint not null default 0 check (blue_balance >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.clipai_coin_ledger (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  currency text not null check (currency in ('yellow','blue')),
  amount bigint not null check (amount <> 0),
  reason text not null,
  idempotency_key text not null,
  expires_at timestamptz,
  created_at timestamptz not null default now(),
  unique (user_id, idempotency_key)
);
create index if not exists clipai_ledger_user_created on public.clipai_coin_ledger(user_id, created_at desc);

create table if not exists public.clipai_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  plan_code text not null default 'creator_monthly',
  status text not null check (status in ('pending','active','past_due','cancelled','expired')),
  price_usd numeric(8,2) not null default 7.00 check (price_usd = 7.00),
  daily_yellow_coins integer not null default 500 check (daily_yellow_coins = 500),
  daily_blue_coins integer not null default 200 check (daily_blue_coins = 200),
  started_at timestamptz,
  period_ends_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists clipai_subscriptions_user_status on public.clipai_subscriptions(user_id, status);

create or replace function public.clipai_create_wallet_for_new_user()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  insert into public.clipai_wallets(user_id) values (new.id) on conflict do nothing;
  return new;
end;
$$;
drop trigger if exists clipai_auth_user_wallet on auth.users;
create trigger clipai_auth_user_wallet after insert on auth.users
for each row execute procedure public.clipai_create_wallet_for_new_user();

create or replace function public.clipai_wallet_snapshot()
returns jsonb language plpgsql security definer set search_path = public
as $$
declare uid uuid := auth.uid(); w public.clipai_wallets%rowtype; s public.clipai_subscriptions%rowtype;
begin
  if uid is null then raise exception 'Authentication required'; end if;
  insert into public.clipai_wallets(user_id) values(uid) on conflict do nothing;
  select * into w from public.clipai_wallets where user_id = uid;
  select * into s from public.clipai_subscriptions where user_id = uid and status = 'active' order by created_at desc limit 1;
  return jsonb_build_object(
    'yellow', w.yellow_balance, 'blue', w.blue_balance,
    'subscription', case when s.id is null then jsonb_build_object('active', false) else
      jsonb_build_object('active', true, 'plan', s.plan_code, 'price_usd', s.price_usd, 'period_ends_at', s.period_ends_at) end
  );
end;
$$;

create or replace function public.clipai_spend_coins(p_action text, p_duration_seconds integer, p_idempotency_key text)
returns jsonb language plpgsql security definer set search_path = public
as $$
declare uid uuid := auth.uid(); currency_name text; cost bigint; y bigint; b bigint; inserted integer;
begin
  if uid is null then raise exception 'Authentication required'; end if;
  if p_idempotency_key is null or length(p_idempotency_key) < 12 or length(p_idempotency_key) > 120 then raise exception 'Invalid idempotency key'; end if;
  if p_action = 'create_clip' then
    if p_duration_seconds <> 10 then raise exception 'Creation is charged per 10-second clip'; end if;
    currency_name := 'yellow'; cost := 100;
  elsif p_action = 'remove_watermark' then
    if p_duration_seconds < 1 or p_duration_seconds > 900 then raise exception 'Invalid duration'; end if;
    currency_name := 'blue'; cost := ceil(p_duration_seconds * 2.0)::bigint;
  else raise exception 'Unsupported wallet action'; end if;

  insert into public.clipai_wallets(user_id) values(uid) on conflict do nothing;
  if exists(select 1 from public.clipai_coin_ledger where user_id=uid and idempotency_key=p_idempotency_key) then
    select yellow_balance, blue_balance into y,b from public.clipai_wallets where user_id=uid;
    return jsonb_build_object('yellow',y,'blue',b,'duplicate',true);
  end if;

  update public.clipai_wallets
    set yellow_balance = case when currency_name='yellow' then yellow_balance-cost else yellow_balance end,
        blue_balance = case when currency_name='blue' then blue_balance-cost else blue_balance end,
        updated_at = now()
    where user_id=uid and ((currency_name='yellow' and yellow_balance >= cost) or (currency_name='blue' and blue_balance >= cost))
    returning yellow_balance, blue_balance into y,b;
  if not found then raise exception 'Insufficient coin balance'; end if;
  insert into public.clipai_coin_ledger(user_id,currency,amount,reason,idempotency_key)
    values(uid,currency_name,-cost,p_action,p_idempotency_key);
  return jsonb_build_object('yellow',y,'blue',b,'duplicate',false);
end;
$$;

-- Server-only grant entry point. Negative yellow adjustments are permitted for verified
-- reward reversals; blue balances may never become negative.
create or replace function public.clipai_grant_coins(
  p_user_id uuid, p_currency text, p_amount bigint, p_reason text,
  p_idempotency_key text, p_expires_at timestamptz default null
) returns jsonb language plpgsql security definer set search_path = public
as $$
declare y bigint; b bigint;
begin
  if auth.role() <> 'service_role' then raise exception 'Service role required'; end if;
  if p_currency not in ('yellow','blue') or p_amount = 0 or abs(p_amount) > 1000000 then raise exception 'Invalid grant'; end if;
  if p_idempotency_key is null or length(p_idempotency_key) < 12 or length(p_idempotency_key) > 160 then raise exception 'Invalid idempotency key'; end if;
  if p_currency='blue' and p_amount < 0 then raise exception 'Blue balance cannot be reversed below zero'; end if;
  insert into public.clipai_wallets(user_id) values(p_user_id) on conflict do nothing;
  if exists(select 1 from public.clipai_coin_ledger where user_id=p_user_id and idempotency_key=p_idempotency_key) then
    select yellow_balance,blue_balance into y,b from public.clipai_wallets where user_id=p_user_id;
    return jsonb_build_object('yellow',y,'blue',b,'duplicate',true);
  end if;
  update public.clipai_wallets set
    yellow_balance = case when p_currency='yellow' then yellow_balance+p_amount else yellow_balance end,
    blue_balance = case when p_currency='blue' then blue_balance+p_amount else blue_balance end,
    updated_at=now()
    where user_id=p_user_id
    returning yellow_balance,blue_balance into y,b;
  if p_currency='blue' and b < 0 then raise exception 'Blue balance cannot be negative'; end if;
  insert into public.clipai_coin_ledger(user_id,currency,amount,reason,idempotency_key,expires_at)
    values(p_user_id,p_currency,p_amount,p_reason,p_idempotency_key,p_expires_at);
  return jsonb_build_object('yellow',y,'blue',b,'duplicate',false);
end;
$$;

alter table public.clipai_wallets enable row level security;
alter table public.clipai_coin_ledger enable row level security;
alter table public.clipai_subscriptions enable row level security;
drop policy if exists clipai_wallet_read_own on public.clipai_wallets;
create policy clipai_wallet_read_own on public.clipai_wallets for select to authenticated using (user_id = auth.uid());
drop policy if exists clipai_ledger_read_own on public.clipai_coin_ledger;
create policy clipai_ledger_read_own on public.clipai_coin_ledger for select to authenticated using (user_id = auth.uid());
drop policy if exists clipai_subscription_read_own on public.clipai_subscriptions;
create policy clipai_subscription_read_own on public.clipai_subscriptions for select to authenticated using (user_id = auth.uid());
revoke all on public.clipai_wallets, public.clipai_coin_ledger, public.clipai_subscriptions from anon, authenticated;
grant select on public.clipai_wallets, public.clipai_coin_ledger, public.clipai_subscriptions to authenticated;
revoke all on function public.clipai_grant_coins(uuid,text,bigint,text,text,timestamptz) from public, anon, authenticated;
grant execute on function public.clipai_grant_coins(uuid,text,bigint,text,text,timestamptz) to service_role;
revoke all on function public.clipai_spend_coins(text,integer,text) from public, anon;
grant execute on function public.clipai_spend_coins(text,integer,text) to authenticated;
revoke all on function public.clipai_wallet_snapshot() from public, anon;
grant execute on function public.clipai_wallet_snapshot() to authenticated;
