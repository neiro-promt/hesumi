# Account-owned foundation implementation

## Scope

This milestone introduces the first additive data/API layer for HESUMI's account-owned model. It does not reinterpret or migrate legacy pair-owned data.

## Additive D1 schema

- `account_profiles`: one row per Telegram account; primary group selection and account-level message counters.
- `account_characters`: account-owned character collection; only approved character IDs and five approved stages are accepted. A partial unique index prevents more than one active character per account. The first character is chosen by the user for free at Egg stage and becomes active.
- `account_coin_wallets` and `account_coin_ledger`: account-owned wallet/ledger. Wallet rows are not seeded and have no implicit starting balance.
- `account_daily_message_usage`: account/date-scoped daily counted-message totals.
- `telegram_processed_updates`: unique Telegram update IDs for idempotent processing.
- `telegram_group_memberships`: groups observed for an individual Telegram account.

Migrations `0011_account_owned_foundation.sql`, `0012_telegram_group_memberships.sql`, `0013_account_blocks.sql` and `0014_character_acquisition_history.sql` are additive. Existing pair tables and rows remain untouched.

## API

### Account blocks

- `GET /api/security/blocks` lists accounts blocked by the current user.
- `POST /api/security/block` creates an idempotent block by Telegram ID; self-blocking is rejected.
- `POST /api/security/unblock` removes only a block created by the authenticated account.

Storage is directional, but future random matchmaking and mutual-invitation checks must treat a block in either direction as an exclusion. The matchmaking/invitation engine is not implemented yet.

### `GET /api/account`

Returns the authenticated account profile, known groups, owned character collection, and wallet state. If no wallet row exists, `wallet` is `null`; the API does not invent starting Coins.

### `PUT /api/account/primary-group`

Accepts `{"chatId":"-1001234567890"}`. The group must already have been observed for that Telegram account. There is no cooldown on changing the primary group.

### `POST /api/telegram/webhook`

- Requires `X-Telegram-Bot-Api-Secret-Token` matching the Worker secret `TELEGRAM_WEBHOOK_SECRET`.
- Accepts group/supergroup `message` updates.
- Registers the sender account and the sender's group membership.
- Uses unique `update_id` records to identify duplicate deliveries.
- Does not persist message text, captions, media, or other message content.
- Ignores private messages and bot senders.

The webhook currently does not increment message counters, award progress, or enforce daily caps. Those behaviors remain disabled until the exact countable-message definition and base message-to-progress formula are approved.

## Daily message allowance domain

`apps/api/src/domain/message-limits.ts` implements the approved 5,000/7,500 daily account limits and derives the usage-date bucket in `Europe/Moscow` time. It is a pure helper only: it does not decide which Telegram updates are countable and is not yet wired into the webhook.

## Administration

The existing server-side Telegram ID allowlist protects the admin API. `GET /api/admin/overview` now includes account-owned metrics; `GET /api/admin/accounts` lists account state; existing audited `POST /api/admin/users/ban` supports ban/unban. The Mini App displays this dashboard only when both admin endpoints confirm access. Admin IDs are identified in the account list and cannot be moderated through the endpoint.

## Starter character selection and acquisition history

`POST /api/characters/choose-starter` accepts one of the eight approved character IDs. It derives the user from the authenticated Telegram session, creates an active Egg-stage character, and writes a `starter_selection` provenance row in one D1 batch. No Coins, wallet or ledger record is created. The deterministic per-account idempotency key and unique partial index prevent repeat grants; the same choice is returned on retry and a different choice receives `409 Conflict`. Accounts with an existing collection but no starter history are not modified.

`account_character_acquisitions` stores the owning account, character instance, character ID, extensible source, optional source reference, idempotency key and timestamp. The source column is intentionally open to future acquisition channels; no future grant methods or prices are enabled. `GET /api/account` returns the acquisition history.

## Evolution domain and transaction API

`apps/api/src/domain/evolution.ts` provides a pure, side-effect-free decision function for the approved stage prices. It validates the supplied balance and returns the next stage and remaining balance.

`PUT /api/characters/active` switches the active character only among records already owned by the authenticated account; the D1 batch deactivates the current character before activating the selected one.

`POST /api/characters/evolve` evolves only the authenticated account's active, owned character. It re-checks character stage and wallet balance in an idempotent D1 batch, writes a negative account ledger entry, deducts the approved price and updates the stage. Repeated requests with the same idempotency key return the prior result. Missing wallets are not created automatically and no starting Coins are granted.

## Intentionally not implemented yet

- Acquisition methods and prices for the remaining seven characters are not yet specified; no such methods are enabled.
- Starting Coins and wallet creation policy.
- Message countability, progress formula, and daily cap enforcement.
- Plus entitlements and payment processing.
- Production D1 migrations, Worker deployment, and Telegram webhook registration.

## Verification

The CI migration validator runs all SQL migrations against an in-memory SQLite database and checks account isolation, character active-state uniqueness, wallet non-negativity, per-day usage, unique update IDs, group membership, and foreign keys. API tests cover authenticated account reads, absent wallet behavior, primary group selection, webhook secret validation, duplicate updates, group registration, and private-message ignoring.
