-- A G U DIGITAL | Atomic wallet posting engine
-- Apply ONLY to agu-digital-core after reviewing.
-- This RPC is callable only by service_role. Never expose service_role credentials.

create or replace function public.agu_post_wallet_transaction(
  p_wallet_id uuid,
  p_entry_type text,
  p_amount numeric,
  p_reference text,
  p_description text default null,
  p_metadata jsonb default '{}'::jsonb
)
returns table (
  ledger_id uuid,
  wallet_id uuid,
  user_id uuid,
  currency_code char(3),
  entry_type text,
  amount numeric,
  balance_after numeric,
  reference text,
  created_at timestamptz,
  replayed boolean
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_wallet public.wallets%rowtype;
  v_existing public.wallet_ledger%rowtype;
  v_new_balance numeric(20,2);
  v_ledger_id uuid;
  v_created_at timestamptz;
begin
  if coalesce(current_setting('request.jwt.claim.role', true), '') <> 'service_role' then
    raise exception 'service role required' using errcode = '42501';
  end if;

  if p_wallet_id is null then raise exception 'wallet_id is required' using errcode = '22023'; end if;
  if p_entry_type not in ('credit','debit','adjustment') then
    raise exception 'entry_type must be credit, debit, or adjustment' using errcode = '22023';
  end if;
  if p_amount is null or p_amount <= 0 or p_amount <> round(p_amount,2) then
    raise exception 'amount must be positive and have at most two decimal places' using errcode = '22023';
  end if;
  if p_reference is null or length(trim(p_reference)) < 8 or length(p_reference) > 120 then
    raise exception 'reference must be between 8 and 120 characters' using errcode = '22023';
  end if;

  -- Idempotency check first. A reused reference never posts twice.
  select * into v_existing
  from public.wallet_ledger
  where reference = p_reference;

  if found then
    if v_existing.wallet_id <> p_wallet_id
       or v_existing.entry_type <> p_entry_type
       or v_existing.amount <> p_amount then
      raise exception 'reference already used with different transaction details' using errcode = '23505';
    end if;
    return query select v_existing.id, v_existing.wallet_id, v_existing.user_id,
      v_existing.currency_code, v_existing.entry_type, v_existing.amount,
      v_existing.balance_after, v_existing.reference, v_existing.created_at, true;
    return;
  end if;

  select * into v_wallet
  from public.wallets
  where id = p_wallet_id
  for update;

  if not found then raise exception 'wallet not found' using errcode = 'P0002'; end if;
  if v_wallet.status <> 'active' then raise exception 'wallet is not active' using errcode = '55000'; end if;

  if p_entry_type = 'debit' then
    if v_wallet.balance < p_amount then
      raise exception 'insufficient funds' using errcode = '22003';
    end if;
    v_new_balance := v_wallet.balance - p_amount;
  else
    v_new_balance := v_wallet.balance + p_amount;
  end if;

  update public.wallets
  set balance = v_new_balance, updated_at = now()
  where id = p_wallet_id;

  insert into public.wallet_ledger(
    wallet_id,user_id,currency_code,entry_type,amount,balance_after,reference,description,metadata
  ) values (
    v_wallet.id,v_wallet.user_id,v_wallet.currency_code,p_entry_type,p_amount,
    v_new_balance,p_reference,p_description,coalesce(p_metadata,'{}'::jsonb)
  )
  returning id, public.wallet_ledger.created_at into v_ledger_id,v_created_at;

  return query select v_ledger_id,v_wallet.id,v_wallet.user_id,v_wallet.currency_code,
    p_entry_type,p_amount,v_new_balance,p_reference,v_created_at,false;
end;
$$;

revoke all on function public.agu_post_wallet_transaction(uuid,text,numeric,text,text,jsonb) from public, anon, authenticated;
grant execute on function public.agu_post_wallet_transaction(uuid,text,numeric,text,text,jsonb) to service_role;
