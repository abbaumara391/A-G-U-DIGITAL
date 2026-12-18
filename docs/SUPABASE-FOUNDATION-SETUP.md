# A G U DIGITAL — Supabase foundation setup

This folder contains the first database migration and authenticated wallet overview function for the NEW Supabase project.

## Safety boundary
- Do not apply this migration to the legacy Supabase project.
- Do not put database passwords, service-role keys, provider secret keys, or private keys in GitHub.
- Wallet balances are read-only to browser clients. Only trusted server-side functions may perform financial writes.
- Paystack, VTpass, withdrawals, international transfers, and crypto are not activated by this foundation.

## Apply the database migration
1. Create the NEW Supabase project under the A G U DIGITAL organization.
2. Open that new project's SQL Editor.
3. Open `supabase/migrations/20261218000100_agu_digital_core.sql` from this branch.
4. Review the entire SQL file and run it once in the NEW project only.
5. In Table Editor, confirm that the core tables exist and that Row Level Security is enabled.
6. Confirm the NGN currency and Paystack sandbox/testing provider reference rows exist.

Do not run the migration against the old project. Do not paste credentials into SQL or repository files.

## Deploy wallet overview
Using Supabase CLI from the repository root:

```bash
supabase login
supabase link --project-ref YOUR_NEW_PROJECT_REF
supabase functions deploy wallet-overview
```

Supabase supplies `SUPABASE_URL` and `SUPABASE_ANON_KEY` to hosted Edge Functions. The function uses the caller's bearer token and RLS; it does not use a service-role key.

## Verification
- Register a test user in the NEW project.
- Confirm the auth trigger creates one profile and one NGN wallet.
- Sign in as that user and invoke `wallet-overview`.
- Confirm the response only contains that user's wallet(s).
- Confirm unauthenticated requests return HTTP 401.
- Confirm the browser cannot insert or update wallets, ledger entries, payment attempts, or transactions.

## Not included yet
Payment initialization and verification, webhook signature verification, ledger posting, service fulfilment, bank withdrawals, admin actions, and crypto functions must be implemented and reviewed separately before any test or live activation.
