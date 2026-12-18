-- A G U DIGITAL | Core schema v2
-- Apply ONLY to the new Supabase project after reviewing the SQL.
-- This migration does not activate payment providers, withdrawals or crypto.

create extension if not exists pgcrypto;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null default '',
  phone text,
  country_code char(2),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.user_roles (
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('customer','agent','admin','super_admin')),
  assigned_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  primary key (user_id, role)
);

create table if not exists public.countries (
  iso2 char(2) primary key,
  iso3 char(3) unique,
  name text not null,
  calling_code text,
  enabled boolean not null default false,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists public.currencies (
  code char(3) primary key,
  name text not null,
  symbol text,
  decimals smallint not null default 2 check (decimals between 0 and 8),
  enabled boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists public.country_currencies (
  country_iso2 char(2) not null references public.countries(iso2),
  currency_code char(3) not null references public.currencies(code),
  is_primary boolean not null default false,
  enabled boolean not null default false,
  primary key (country_iso2,currency_code)
);

create table if not exists public.wallets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete restrict,
  currency_code char(3) not null references public.currencies(code),
  balance numeric(20,2) not null default 0 check (balance >= 0),
  status text not null default 'active' check (status in ('active','frozen','closed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(user_id,currency_code),
  unique(id,user_id,currency_code)
);

-- Append-only ledger: no client write policies are granted.
create table if not exists public.wallet_ledger (
  id uuid primary key default gen_random_uuid(),
  wallet_id uuid not null references public.wallets(id),
  user_id uuid not null references auth.users(id),
  currency_code char(3) not null references public.currencies(code),
  entry_type text not null check (entry_type in ('credit','debit','hold','release','reversal','adjustment')),
  amount numeric(20,2) not null check (amount > 0),
  balance_after numeric(20,2) check (balance_after >= 0),
  reference text not null unique,
  description text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists public.wallet_holds (
  id uuid primary key default gen_random_uuid(),
  wallet_id uuid not null references public.wallets(id),
  user_id uuid not null references auth.users(id),
  currency_code char(3) not null references public.currencies(code),
  amount numeric(20,2) not null check (amount > 0),
  reference text not null unique,
  status text not null default 'active' check (status in ('active','released','captured','expired')),
  expires_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id),
  wallet_id uuid references public.wallets(id),
  reference text not null unique,
  service_type text not null,
  amount numeric(20,2) not null check (amount >= 0),
  currency char(3) not null references public.currencies(code),
  status text not null default 'pending' check (status in ('pending','processing','successful','failed','reversed','cancelled','requires_review')),
  provider_reference text,
  description text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.transaction_events (
  id uuid primary key default gen_random_uuid(),
  transaction_id uuid not null references public.transactions(id),
  event_type text not null,
  old_status text,
  new_status text,
  source text not null,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists public.payment_providers (
  provider_code text primary key,
  display_name text not null,
  environment text not null default 'sandbox' check (environment in ('sandbox','live')),
  status text not null default 'disabled' check (status in ('disabled','testing','pending_approval','active','suspended')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.payment_attempts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id),
  wallet_id uuid not null references public.wallets(id),
  provider_code text not null references public.payment_providers(provider_code),
  reference text not null unique,
  amount numeric(20,2) not null check (amount > 0),
  currency_code char(3) not null references public.currencies(code),
  status text not null default 'initiated' check (status in ('initiated','pending','successful','failed','expired','requires_review')),
  provider_reference text,
  checkout_url text,
  verified_at timestamptz,
  provider_payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.payment_webhooks (
  id uuid primary key default gen_random_uuid(),
  provider_code text not null,
  event_id text not null,
  event_type text not null,
  signature_valid boolean not null default false,
  processing_status text not null default 'received' check (processing_status in ('received','processed','ignored','failed')),
  payload jsonb not null default '{}'::jsonb,
  processed_at timestamptz,
  created_at timestamptz not null default now(),
  unique(provider_code,event_id)
);

create table if not exists public.service_categories (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  name text not null,
  description text,
  enabled boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists public.service_providers (
  id uuid primary key default gen_random_uuid(),
  provider_code text not null unique,
  name text not null,
  country_iso2 char(2) references public.countries(iso2),
  status text not null default 'disabled' check (status in ('disabled','sandbox','pending_approval','active','suspended')),
  created_at timestamptz not null default now()
);

create table if not exists public.services (
  id uuid primary key default gen_random_uuid(),
  category_id uuid not null references public.service_categories(id),
  provider_id uuid references public.service_providers(id),
  service_code text not null unique,
  name text not null,
  country_iso2 char(2) references public.countries(iso2),
  currency_code char(3) references public.currencies(code),
  status text not null default 'planned' check (status in ('planned','testing','pending_approval','active','disabled')),
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists public.service_orders (
  id uuid primary key default gen_random_uuid(),
  transaction_id uuid not null unique references public.transactions(id),
  user_id uuid not null references auth.users(id),
  service_id uuid not null references public.services(id),
  provider_reference text,
  request_data jsonb not null default '{}'::jsonb,
  response_data jsonb not null default '{}'::jsonb,
  fulfilment_status text not null default 'pending' check (fulfilment_status in ('pending','processing','fulfilled','failed','reversed','manual_review')),
  created_at timestamptz not null default now()
);

create table if not exists public.agents (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references auth.users(id),
  agent_code text not null unique,
  status text not null default 'pending' check (status in ('pending','active','suspended','rejected')),
  commission_rate numeric(7,4) not null default 0 check (commission_rate between 0 and 100),
  created_at timestamptz not null default now()
);

create table if not exists public.referrals (
  id uuid primary key default gen_random_uuid(),
  referrer_user_id uuid not null references auth.users(id),
  referred_user_id uuid not null unique references auth.users(id),
  referral_code text not null,
  status text not null default 'pending' check (status in ('pending','qualified','paid','cancelled')),
  created_at timestamptz not null default now(),
  check(referrer_user_id <> referred_user_id)
);

create table if not exists public.commissions (
  id uuid primary key default gen_random_uuid(),
  agent_user_id uuid not null references auth.users(id),
  transaction_id uuid references public.transactions(id),
  amount numeric(20,2) not null check (amount >= 0),
  currency_code char(3) not null references public.currencies(code),
  status text not null default 'pending' check (status in ('pending','approved','paid','reversed')),
  created_at timestamptz not null default now()
);

create table if not exists public.admin_audit_logs (
  id uuid primary key default gen_random_uuid(),
  actor_user_id uuid references auth.users(id),
  action text not null,
  target_table text,
  target_id text,
  reason text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists public.system_settings (
  setting_key text primary key,
  setting_value jsonb not null,
  description text,
  updated_at timestamptz not null default now()
);

create index if not exists idx_wallets_user on public.wallets(user_id);
create index if not exists idx_ledger_user_date on public.wallet_ledger(user_id,created_at desc);
create index if not exists idx_transactions_user_date on public.transactions(user_id,created_at desc);
create index if not exists idx_transactions_status_date on public.transactions(status,created_at desc);
create index if not exists idx_payment_attempts_user_date on public.payment_attempts(user_id,created_at desc);
create index if not exists idx_service_orders_user_date on public.service_orders(user_id,created_at desc);

-- Provision a profile and NGN wallet for each newly created auth user.
create or replace function public.agu_handle_new_user()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.profiles(id,full_name,phone)
  values(new.id,coalesce(new.raw_user_meta_data ->> 'full_name',''),nullif(new.raw_user_meta_data ->> 'phone',''))
  on conflict(id) do nothing;
  insert into public.wallets(user_id,currency_code)
  values(new.id,'NGN')
  on conflict(user_id,currency_code) do nothing;
  return new;
end;
$$;

drop trigger if exists agu_on_auth_user_created on auth.users;
create trigger agu_on_auth_user_created after insert on auth.users
for each row execute function public.agu_handle_new_user();

-- RLS enabled on every exposed application table.
do $$
declare t text;
begin
  foreach t in array array[
    'profiles','user_roles','countries','currencies','country_currencies',
    'wallets','wallet_ledger','wallet_holds','transactions','transaction_events',
    'payment_providers','payment_attempts','payment_webhooks','service_categories',
    'service_providers','services','service_orders','agents','referrals',
    'commissions','admin_audit_logs','system_settings'
  ] loop
    execute format('alter table public.%I enable row level security',t);
  end loop;
end $$;

create policy profiles_read_own on public.profiles for select to authenticated using (id = (select auth.uid()));
create policy profiles_update_own on public.profiles for update to authenticated using (id = (select auth.uid())) with check (id = (select auth.uid()));
create policy roles_read_own on public.user_roles for select to authenticated using (user_id = (select auth.uid()));
create policy countries_read on public.countries for select to authenticated using (enabled = true);
create policy currencies_read on public.currencies for select to authenticated using (enabled = true);
create policy country_currencies_read on public.country_currencies for select to authenticated using (enabled = true);
create policy wallets_read_own on public.wallets for select to authenticated using (user_id = (select auth.uid()));
create policy ledger_read_own on public.wallet_ledger for select to authenticated using (user_id = (select auth.uid()));
create policy holds_read_own on public.wallet_holds for select to authenticated using (user_id = (select auth.uid()));
create policy transactions_read_own on public.transactions for select to authenticated using (user_id = (select auth.uid()));
create policy transaction_events_read_own on public.transaction_events for select to authenticated using (
  exists(select 1 from public.transactions x where x.id = transaction_id and x.user_id = (select auth.uid()))
);
create policy payment_attempts_read_own on public.payment_attempts for select to authenticated using (user_id = (select auth.uid()));
create policy service_categories_read on public.service_categories for select to authenticated using (enabled = true);
create policy services_read on public.services for select to authenticated using (status = 'active');
create policy service_orders_read_own on public.service_orders for select to authenticated using (user_id = (select auth.uid()));
create policy agents_read_own on public.agents for select to authenticated using (user_id = (select auth.uid()));
create policy referrals_read_participant on public.referrals for select to authenticated using (referrer_user_id = (select auth.uid()) or referred_user_id = (select auth.uid()));
create policy commissions_read_own on public.commissions for select to authenticated using (agent_user_id = (select auth.uid()));

-- Intentionally no client-side write policies for balances, ledger, payments, providers,
-- orders, commissions, audit logs or settings. Trusted Edge Functions only.
insert into public.currencies(code,name,symbol,decimals,enabled) values('NGN','Nigerian Naira','₦',2,true)
on conflict(code) do nothing;
insert into public.payment_providers(provider_code,display_name,environment,status)
values('paystack','Paystack','sandbox','testing')
on conflict(provider_code) do nothing;
