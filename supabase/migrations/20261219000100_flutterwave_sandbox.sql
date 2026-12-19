-- A G U DIGITAL | Flutterwave sandbox payment foundation
-- Apply to agu-digital-core only after reviewing.
-- Does not enable live payments.

insert into public.payment_providers(provider_code,display_name,environment,status)
values ('flutterwave','Flutterwave','sandbox','testing')
on conflict (provider_code) do update
set display_name = excluded.display_name,
    environment = 'sandbox',
    status = 'testing',
    updated_at = now();

create or replace function public.agu_complete_flutterwave_deposit(
  p_reference text,
  p_provider_transaction_id text,
  p_verified_amount numeric,
  p_verified_currency text,
  p_verified_status text,
  p_provider_reference text default null,
  p_provider_payload jsonb default '{}'::jsonb
)
returns table (
  payment_reference text,
  payment_status text,
  wallet_id uuid,
  new_balance numeric,
  replayed boolean
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_attempt public.payment_attempts%rowtype;
  v_wallet public.wallets%rowtype;
  v_transaction public.transactions%rowtype;
  v_new_balance numeric(20,2);
  v_ledger_reference text;
begin
  if coalesce(current_setting('request.jwt.claim.role', true), '') <> 'service_role' then
    raise exception 'service role required' using errcode = '42501';
  end if;

  if p_reference is null or length(trim(p_reference)) < 8 then
    raise exception 'valid payment reference required' using errcode = '22023';
  end if;

  select * into v_attempt
  from public.payment_attempts
  where reference = p_reference
    and provider_code = 'flutterwave'
  for update;

  if not found then
    raise exception 'Flutterwave payment attempt not found' using errcode = 'P0002';
  end if;

  if v_attempt.status = 'successful' then
    select * into v_wallet from public.wallets where id = v_attempt.wallet_id;
    return query select v_attempt.reference, v_attempt.status,
      v_attempt.wallet_id, v_wallet.balance, true;
    return;
  end if;

  if v_attempt.status not in ('initiated','pending') then
    raise exception 'payment attempt is not eligible for completion' using errcode = '55000';
  end if;

  if lower(coalesce(p_verified_status,'')) <> 'successful'
     or upper(coalesce(p_verified_currency,'')) <> v_attempt.currency_code
     or p_verified_amount is null
     or p_verified_amount <> v_attempt.amount then
    raise exception 'verified payment details do not match expected amount, currency or status' using errcode = '22023';
  end if;

  select * into v_wallet
  from public.wallets
  where id = v_attempt.wallet_id
    and user_id = v_attempt.user_id
    and currency_code = v_attempt.currency_code
  for update;

  if not found then
    raise exception 'customer wallet not found' using errcode = 'P0002';
  end if;

  if v_wallet.status <> 'active' then
    raise exception 'customer wallet is not active' using errcode = '55000';
  end if;

  v_new_balance := v_wallet.balance + v_attempt.amount;
  v_ledger_reference := 'FLW-WALLET-CREDIT:' || v_attempt.reference;

  update public.wallets
  set balance = v_new_balance, updated_at = now()
  where id = v_wallet.id;

  insert into public.wallet_ledger(
    wallet_id,user_id,currency_code,entry_type,amount,balance_after,
    reference,description,metadata
  ) values (
    v_wallet.id,v_attempt.user_id,v_attempt.currency_code,'credit',
    v_attempt.amount,v_new_balance,v_ledger_reference,
    'Flutterwave wallet deposit',
    jsonb_build_object(
      'provider','flutterwave',
      'payment_reference',v_attempt.reference,
      'provider_transaction_id',p_provider_transaction_id
    )
  );

  update public.payment_attempts
  set status = 'successful',
      provider_reference = coalesce(p_provider_reference, p_provider_transaction_id),
      verified_at = now(),
      provider_payload = coalesce(p_provider_payload,'{}'::jsonb),
      updated_at = now()
  where id = v_attempt.id;

  update public.transactions
  set status = 'successful',
      provider_reference = coalesce(p_provider_reference, p_provider_transaction_id),
      updated_at = now()
  where reference = v_attempt.reference
    and user_id = v_attempt.user_id;

  select * into v_transaction
  from public.transactions
  where reference = v_attempt.reference
    and user_id = v_attempt.user_id;

  if found then
    insert into public.transaction_events(
      transaction_id,event_type,old_status,new_status,source,details
    ) values (
      v_transaction.id,'payment_verified',v_transaction.status,'successful',
      'flutterwave_verify',
      jsonb_build_object('provider_transaction_id',p_provider_transaction_id)
    );
  end if;

  update public.payment_webhooks
  set processing_status = 'processed', processed_at = now()
  where provider_code = 'flutterwave'
    and payload ->> 'tx_ref' = v_attempt.reference
    and processing_status = 'received';

  return query select v_attempt.reference,'successful'::text,
    v_wallet.id,v_new_balance,false;
end;
$$;

revoke all on function public.agu_complete_flutterwave_deposit(text,text,numeric,text,text,text,jsonb)
from public, anon, authenticated;
grant execute on function public.agu_complete_flutterwave_deposit(text,text,numeric,text,text,text,jsonb)
to service_role;
