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
- Pure, tested daily message allowance logic and a Moscow-time usage-date function; the webhook does not apply the limits until countability rules are finalized.
- Authenticated `GET /api/account` for account profile, observed groups, character collection and wallet state.
- Authenticated active-character switching and an evolution control in the account UI.
- Authenticated `PUT /api/account/primary-group` for selecting a group already observed for that account.
- Secret-protected Telegram webhook that registers users and group membership without storing message content.
- Daily scheduled cleanup of Telegram update IDs older than two days.
- GitHub Actions validation for D1 migrations, TypeScript, Vitest and production build.

Not implemented yet:
- Message counting, daily cap enforcement and message-to-progress conversion. The exact definition of a countable message and the base progress formula remain unresolved in the Master Spec.
- Acquisition methods and prices for the remaining seven characters; no additional grant path is enabled.
- Wallet initialization and starting Coins. No wallet row or starting balance is invented.
- Market, item effects, Plus entitlements or payment processing. The evolution endpoint is ready but cannot be used until an account has an owned active character and an initialized wallet.
- Friends, shared rooms, multiplayer, matchmaking and ELO under the new account model.
- Production Cloudflare deployment, production D1 migrations and Telegram webhook registration.

The previous pair-based pet API and migrations `0001`–`0010` remain in the repository as legacy code/data. They are not used by the new account-first entry screen and must not be treated as the current HESUMI rules. Do not reinterpret pair-owned pets, Coins or inventory as individual account assets.

## Product rules already approved

- Every player's progress belongs to their Telegram account, not to a group or a pair.
- Each player selects one primary group; only messages from that group count toward personal progress. The primary group may be changed at any time.
- Daily message limits are 5,000 without Plus and 7,500 with Plus, resetting at 00:00 Moscow time. These limits are documented but not yet enforced because message-counting rules are not finalized.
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
- `ADMIN_TELEGRAM_IDS` (optional): comma-separated Telegram user IDs allowed to call legacy admin endpoints.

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

Migrations `0011`–`0014` are additive. No legacy tables or rows are deleted or reinterpreted. The Worker config still contains a placeholder D1 database ID; no production D1 resource has been configured or migrated by this development task. Back up any live database before applying schema changes.

## Current API

| Method | Route | Purpose |
| --- | --- | --- |
| GET | `/api/health` | Health check |
| POST | `/api/auth/telegram` | Verify Telegram initData, create the account profile if needed and issue a session |
| GET | `/api/account` | Read the authenticated account, known groups, character collection and wallet state |
| PUT | `/api/account/primary-group` | Select a group already observed for the authenticated account |
| PUT | `/api/characters/active` | Activate a character already owned by the account |
| POST | `/api/characters/choose-starter` | Grant one free active Egg-stage starter character exactly once |
| POST | `/api/characters/evolve` | Evolve the authenticated account's active character with an idempotent Coins transaction |
| GET | `/api/security/blocks` | List accounts blocked by the current user |
| POST | `/api/security/block` | Block an existing account by Telegram ID |
| POST | `/api/security/unblock` | Remove a block created by the current user |
| GET | `/api/admin/overview` | Admin-only operational metrics for legacy and account-owned data |
| GET | `/api/admin/accounts` | Admin-only account list with moderation state |
| POST | `/api/admin/users/ban` | Admin-only audited ban/unban action |
| POST | `/api/telegram/webhook` | Validate Telegram webhook secret and register group membership |

The webhook currently accepts group/supergroup `message` updates only. It registers the sender and group, stores Telegram update IDs for deduplication, and does not persist message text or media. A daily Cron Trigger removes update IDs older than two days. The webhook does not count messages or award progress yet.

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

1. Finalize the countable-message definition and base message-to-progress formula before enabling progress awards.
2. Finalize the countable-message definition and base message-to-progress formula, then implement message progress and daily limits.
3. Define account XP/level progression, achievements and tasks where rules remain open.
4. Define acquisition methods for the remaining seven characters without changing the free starter choice.
5. Build the account-owned Market, inventory and room systems after item categories/effects are finalized.
6. Implement friends, rooms and multiplayer; add ELO only after the remaining rating rules are finalized.
7. Refine the original eight SVG character sprites into polished pixel-art sprite sheets, richer frame-by-frame stage animations and interactive expression states.
8. Prepare and verify the zero-cost Cloudflare deployment, then complete BotFather and webhook setup.

Do not claim HESUMI is deployed or launch-ready until the Worker, D1 database, Telegram bot, webhook and production user flows have all been configured and tested.
