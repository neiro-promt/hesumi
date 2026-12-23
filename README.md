# HESUMI

HESUMI is a Telegram Mini App social RPG built around individual player accounts, collectible characters, message-based progression, friends, rooms and mini-games.

The approved product rules are documented in [`docs/HESUMI_MASTER_SPEC.md`](docs/HESUMI_MASTER_SPEC.md). That document is the source of truth; the legacy pair-based game model is not the HESUMI product model.

## Current implementation status

This repository is in an active account-model migration. The current branch adds the first account-owned foundation while preserving all legacy pair tables and data.

Implemented:
- React + TypeScript + Vite account-first Mini App screen.
- Telegram Mini App `initData` verification and HMAC-signed 24-hour API sessions.
- Account-owned D1 schema for profile data, character collection, wallet/ledger, daily message usage, Telegram update deduplication and user blocks.
- Account block-list API and Mini App controls; stored blocks are the future mutual exclusion source for random matching and invitations.
- Allowlisted admin dashboard with account metrics, account listing and audited ban/unban controls.
- One-active-character-per-account database constraint.
- Free one-time starter selection: every new Telegram account chooses one of eight characters at Egg stage; the server persists the selection and acquisition history, and retries cannot replace it.
- Eight-card first-run selection UI with per-character personality, original crisp-edge SVG silhouette, emotion, interaction cue, evolution flavour and distinct idle motion.
- Eight original character sprite designs with stage-aware visual variants across Egg, Baby, Child, Teen and Adult.
- Individual character greeting interactions in onboarding and the active collection; these are cosmetic and do not change XP, Coins or progress.
- Approved catalog of eight characters, their traits, five stages and evolution prices.
- Pure, tested evolution decision logic and an idempotent account-owned evolution endpoint that atomically deducts approved Coins prices.
- Pure, tested Free/Plus usage-scope logic and DST-safe IANA timezone boundary calculation.
- Telegram webhook message counting for the approved user-message types, restricted to each account's selected primary group; atomic update/message deduplication and capped counter increments.
- Separate Free account counter (5,000/day) and shared Plus primary-group counter (7,500/day when at least one group member has a valid server-side Plus entitlement).
- Account timezone persistence, first-run device timezone detection, manual timezone editing, and administrator-verified group timezone settings through Telegram Bot API getChatMember.
- Server-side Plus entitlement lookup with expiry checks and unique payment/idempotency fields; no client-supplied Plus flag is trusted.
- One-time Telegram Stars checkout: authenticated 200 XTR invoice, pre-checkout validation, verified successful-payment activation, manual 30-day renewal, payment history and Telegram refund handling.
- Mini App Plus panel with server-derived status, expiry, payment history, checkout feedback and no automatic renewal.
- Authenticated `GET /api/account` for account profile, observed groups, character collection and wallet state.
- Authenticated active-character switching and an evolution control in the account UI.
- Authenticated `PUT /api/account/primary-group` for selecting a group already observed for that account.
- Secret-protected Telegram webhook that registers users and group membership, counts eligible messages without storing message content, and atomically updates usage/progress counters.
- Daily scheduled cleanup of Telegram update IDs older than two days and message deduplication rows older than 30 days.
- GitHub Actions validation for D1 migrations, TypeScript, Vitest and production build.

Not implemented yet:
- Message-to-XP/evolution conversion. Message counts update total/pending message counters only; no XP, Coins, ELO or achievements are granted because the base progress formula remains unapproved.
- Live Telegram Stars end-to-end testing against a real test bot and test D1 database. The checkout is implemented in code, but no real payment has yet been verified; do not sell Plus publicly until this test passes.
- Acquisition methods and prices for the remaining seven characters; no additional grant path is enabled.
- Wallet initialization and starting Coins. No wallet row or starting balance is invented.
- Market and item effects. The evolution endpoint is ready but cannot be used until an account has an owned active character and an initialized wallet.
- Friends, shared rooms, multiplayer, matchmaking and ELO under the new account model.
- Production Cloudflare deployment, production D1 migrations and Telegram webhook registration.

The previous pair-based pet API and migrations `0001`–`0010` remain in the repository as legacy code/data. They are not used by the new account-first entry screen and must not be treated as the current HESUMI rules. Do not reinterpret pair-owned pets, Coins or inventory as individual account assets.

## Product rules already approved

- Every player's progress belongs to their Telegram account, not to a group or a pair.
- Each player selects one primary group; only messages from that group count toward personal progress. The primary group may be changed at any time.
- Free: 5,000 messages per Telegram account per local day, resetting at 00:00 in the account's saved IANA timezone.
- Plus: 7,500 messages shared by the primary Telegram group per local day, resetting at 00:00 in the group's administrator-confirmed IANA timezone. Multiple Plus members do not multiply this shared pool.
- When a group has an active Plus member whose primary group is that group, all countable messages from that primary group use the shared group pool. Otherwise messages use each author's Free account pool.
- Changing a timezone preserves the currently consumed count and schedules the next reset at the next local midnight; DST 23/25-hour days are handled.
- Eight characters: kitten, dog, rabbit, dragon, slime, panda, ghost and turtle.
- Five stages: Egg → Baby → Child → Teen → Adult.
- Evolution prices: 100, 250, 500 and 1,000 Coins for the four transitions.
- Only one character is active at a time; the others remain in the account collection.
- Coins and inventory are account-owned and non-transferable. Match rewards do not grant Coins.
- The visual direction is 2D Tamagotchi + Pixel Art + Old-School RPG with soft blue, peach pink, matcha green and milk-chocolate colors.

See the Master Spec for all approved game rules and unresolved decisions.

## Stack

- Frontend: React + TypeScript + Vite
- Telegram Mini Apps: `@twa-dev/sdk`
- API: Cloudflare Workers
- Database: Cloudflare D1 / SQLite
- Character/game domain: TypeScript
- Tests: Vitest + in-memory SQLite migration/integration checks
- CI: GitHub Actions

The project budget is strictly $0. Do not enable paid services, paid APIs, automatic paid upgrades, paid broadcasts or payment providers without separate approval. Free tiers have quotas; do not describe them as unlimited.

## Requirements

- Node.js 24 (Wrangler 4 also requires a recent Node 22 release).
- npm.
- A Telegram bot token for real Mini App authentication.
- A Cloudflare account with Workers/D1 free-tier access for a deployed environment.

## Local development

Install dependencies:

```sh
npm install
```

Copy the local environment template and fill it only on your machine:

```sh
cp .dev.vars.example apps/api/.dev.vars
```

Run the web client:

```sh
npm run dev
```

Run the Worker locally in a second terminal:

```sh
npm run dev:api
```

The Vite dev server proxies `/api` to the local Worker. The local D1 database must be created and migrations applied before using database-backed endpoints.

## Environment variables

Keep real values out of Git and out of `VITE_*` browser variables.

- `BOT_TOKEN`: Telegram bot token from BotFather.
- `SESSION_SECRET`: at least 32 random bytes for signed API sessions.
- `TELEGRAM_WEBHOOK_SECRET`: at least 32 random bytes used to validate Telegram's webhook header.
- `ADMIN_TELEGRAM_IDS` (optional): comma-separated Telegram user IDs allowed to call admin endpoints.
- `TELEGRAM_API_MODE` (optional): `production` by default; set to `test` only for a bot created in Telegram's dedicated test environment.
- `SUPPORT_CONTACT` (recommended before public sales): support Telegram username or contact text shown by `/paysupport`.
- `WEB_APP_ORIGINS`: comma-separated exact HTTPS origins of the deployed Mini App frontend; required for browser CORS when Pages and Worker use different domains.

For deployed Workers, configure secrets interactively with Wrangler after signing into the intended Cloudflare account:

```sh
npx wrangler secret put BOT_TOKEN --config apps/api/wrangler.toml
npx wrangler secret put SESSION_SECRET --config apps/api/wrangler.toml
npx wrangler secret put TELEGRAM_WEBHOOK_SECRET --config apps/api/wrangler.toml
```

Never commit `.dev.vars`, bot tokens, session secrets or webhook secrets.

## Database migrations

Migrations live in `database/migrations` and are configured in `apps/api/wrangler.toml`.

- `0001`–`0010`: legacy pair-owned pet, shared Coins, pair inventory, social and achievements schema.
- `0011_account_owned_foundation.sql`: account profiles, account-owned character collection, account wallet/ledger, daily message usage and Telegram update IDs.
- `0012_telegram_group_memberships.sql`: groups observed for each Telegram account.
- `0013_account_blocks.sql`: personal account block list.
- `0014_character_acquisition_history.sql`: extensible account-owned character acquisition provenance, idempotency keys and one-starter-per-account constraint.
- `0015_message_counting_timezones_plus.sql`: account/group timezone settings, current Free/Plus usage states, message deduplication and server-owned Plus subscription records.
- `0016_telegram_stars_checkout.sql`: one-time Stars orders, pre-checkout approvals and unique payment ledger.
- `0017_telegram_star_single_use_precheckout.sql`: at most one approved pre-checkout per invoice order.
- `0017_telegram_star_single_use_precheckout.sql`: only one approved pre-checkout can consume an invoice order.

Migrations `0011`–`0017` are additive. No legacy tables or rows are deleted or reinterpreted. The Worker config still contains a placeholder D1 database ID; no production D1 resource has been configured or migrated by this development task. The Telegram webhook endpoint and Bot API admin check are implemented in code but not deployed or registered with Telegram. Back up any live database before applying schema changes.

## Current API

| Method | Route | Purpose |
| --- | --- | --- |
| GET | `/api/health` | Health check |
| POST | `/api/auth/telegram` | Verify Telegram initData, create the account profile if needed and issue a session |
| GET | `/api/account` | Read the authenticated account, known groups, character collection and wallet state |
| PUT | `/api/account/primary-group` | Select a group already observed for the authenticated account |
| PUT | `/api/account/timezone` | Save the account's IANA timezone; preserves the current usage count |
| PUT | `/api/groups/timezone` | Save a group's IANA timezone after Telegram confirms the requester is an administrator |
| PUT | `/api/characters/active` | Activate a character already owned by the account |
| POST | `/api/characters/choose-starter` | Grant one free active Egg-stage starter character exactly once |
| POST | `/api/characters/evolve` | Evolve the authenticated account's active character with an idempotent Coins transaction |
| POST | `/api/plus/invoice` | Create a one-time 200 XTR / 30-day Plus invoice for the authenticated account |
| POST | `/api/admin/plus/refund` | Admin-only Telegram Stars refund and local entitlement reconciliation |
| GET | `/api/security/blocks` | List accounts blocked by the current user |
| POST | `/api/security/block` | Block an existing account by Telegram ID |
| POST | `/api/security/unblock` | Remove a block created by the current user |
| GET | `/api/admin/overview` | Admin-only operational metrics for legacy and account-owned data |
| GET | `/api/admin/accounts` | Admin-only account list with moderation state |
| POST | `/api/admin/users/ban` | Admin-only audited ban/unban action |
| POST | `/api/telegram/webhook` | Validate Telegram webhook secret, register group membership and count eligible messages atomically |

The webhook accepts group/supergroup `message` updates, registers real senders, and counts only messages in the sender's selected primary group. It stores no message text, captions, file IDs or media metadata. It deduplicates both update IDs and chat/message IDs. Free uses a 5,000/day account counter; an active server-side Plus entitlement in the group switches all messages in that primary group to one shared 7,500/day counter. Counted messages update total/pending message progress only; no XP/Coins formula is applied.

Blocking is stored per account. When matchmaking and invitation flows are implemented, either-direction blocks must exclude both accounts from random pairing and mutual invitations. The matchmaking engine is not implemented yet.

The admin panel appears only for Telegram IDs listed in the server-side `ADMIN_TELEGRAM_IDS` secret. It shows account-owned counts and account moderation state; admin accounts themselves cannot be banned through the moderation endpoint.

The legacy pair/pet routes remain in `apps/api/src/index.ts` for migration reference but are not part of the current account-first UI. Do not use them as a substitute for account-owned features.

## Telegram setup

The owner must perform the following steps after deployment:
1. Create/configure the bot through BotFather.
2. Disable BotFather privacy mode if the bot must receive ordinary group messages.
3. Add the bot to the required groups.
4. Configure the Worker secrets.
5. Apply D1 migrations after reviewing the target database and taking a backup.
6. Register `https://YOUR-WORKER-DOMAIN/api/telegram/webhook` with Telegram's `setWebhook`, using the same webhook secret.

Detailed instructions and current limitations: [`docs/operations/telegram-webhook.md`](docs/operations/telegram-webhook.md).

## Quality checks

```sh
npm run typecheck
npm run test
npm run build
npm run check
python3 scripts/validate_d1.py
```

GitHub Actions runs the migration validator, dependency audit, TypeScript checks, tests and production build.

## Next development milestones

1. Approve the base message-to-XP/evolution formula before converting pending message counts into XP or stage progress.
2. Test the implemented Telegram Stars flow end-to-end with a Telegram test bot and non-production D1 database before public launch.
3. Define account XP/level progression, achievements and tasks where rules remain open.
4. Define acquisition methods for the remaining seven characters without changing the free starter choice.
5. Build the account-owned Market, inventory and room systems after item categories/effects are finalized.
6. Implement friends, rooms and multiplayer; add ELO only after the remaining rating rules are finalized.
7. Refine the original eight SVG character sprites into polished pixel-art sprite sheets, richer frame-by-frame stage animations and interactive expression states.
8. Prepare and verify the zero-cost Cloudflare deployment, then complete BotFather and webhook setup.

Do not claim HESUMI is deployed or launch-ready until the Worker, D1 database, Telegram bot, webhook and production user flows have all been configured and tested.


## Message counting and launch checklist

- Counted message payload types and exclusions are specified in docs/architecture/telegram-message-counting.md.
- Webhook counts only Telegram updates actually delivered after the bot joins; it never imports chat history.
- Set BotFather Privacy Mode to Disabled (or grant the bot administrator rights), then re-add the bot to the group.
- Ensure the bot is an administrator when group timezone confirmation is needed, because the Worker verifies the requesting user's status with getChatMember.
- Configure TELEGRAM_WEBHOOK_SECRET and register the HTTPS Worker URL using Telegram setWebhook with allowed_updates containing both message and pre_checkout_query.
- Choose the primary group in the Mini App. The group timezone must be confirmed by one of that group's Telegram administrators before a Plus pool can count.
- User timezone is detected once from the Mini App device; the user can edit the IANA identifier in account settings.
- Plus becomes active only after a Telegram successful_payment update passes server-side order, account, amount, currency, charge-ID and approved-pre-checkout checks. The code path is implemented but still requires real test-bot verification.
- Do not apply migrations 0015–0017 to production until a backup and explicit deployment approval exist.
