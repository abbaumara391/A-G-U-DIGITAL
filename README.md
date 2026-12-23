# A G U DIGITAL

### ONE WORLD. ONE WALLET. UNLIMITED POSSIBILITIES.

A G U DIGITAL is an international digital-services platform under controlled development.

## Current frontend

- Responsive authentication and customer dashboard
- Supabase authentication and profile handling
- NGN wallet overview and transaction history
- Flutterwave hosted checkout integration in **sandbox/testing mode**
- Customer bank-account management and administrator review modules
- Progressive Web App support

## Payment status

Flutterwave is the configured wallet-funding provider. The Supabase project currently registers Flutterwave as `environment=sandbox` and `status=testing`.

The frontend calls these authenticated Supabase Edge Functions:

- `flutterwave-initialize` — creates a server-side payment attempt and hosted checkout.
- `flutterwave-verify` — independently verifies the provider transaction and asks the database's atomic wallet-posting routine to complete the deposit.
- `flutterwave-webhook` — validates the webhook hash and records the notification. It does not independently credit wallets.

Wallet crediting must remain server-side and idempotent. Never credit a wallet based only on a browser redirect or unverified webhook payload.

**Do not accept live customer deposits until Flutterwave live credentials, webhook configuration, production approval, security checks and end-to-end tests have been completed.** The sandbox status is not a live-money activation.

## Supabase project

Project reference: `hltlwfnnzcqujdsvufuk`

The frontend configuration contains only the Supabase URL and publishable key. Never commit any Supabase secret/service-role key, Flutterwave secret key, webhook hash, database password or private cryptographic key.

Required server-side secret names used by the inspected functions:

- `FLW_SECRET_KEY`
- `FLW_WEBHOOK_SECRET_HASH`
- `AGU_SUPABASE_SECRET_KEY`

Do not put secret values in frontend files or share them in chat.

## Existing wallet and bank functionality

Keep the existing wallet tables, ledger, transaction records, bank account verification, audit history and disabled withdrawal controls intact during this migration. Withdrawal initiation must remain disabled until its provider, controls and regulatory requirements are reviewed.

## Hosting

The current repository is published using GitHub Pages. Preserve the repository's existing deployment configuration and Supabase authentication redirect URLs.

## Release notes

- Rebranded the browser application and PWA from A G U GLOBAL DIGITAL to A G U DIGITAL.
- Migrated wallet-funding frontend calls from Paystack function names to the existing Flutterwave sandbox functions.
- Bumped the service-worker cache namespace to `agu-digital-v4`.
- Preserved bank-management scripts and wallet data structures.
