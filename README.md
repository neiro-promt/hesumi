# Hesumi

Hesumi is a Telegram Mini App social RPG about two people raising one shared companion. The repository is an independent project; it is not a fork of Pet Together.

## Current implementation

- React, TypeScript and Vite client with a Phaser companion scene.
- Telegram Mini Apps authentication using server-side validation of raw `initData`.
- HMAC-signed 24-hour API sessions.
- Cloudflare Worker API and D1 schema.
- Pair creation, one-time invitation codes, invitation renewal and acceptance.
- Shared pet care actions (feed, play, rest), XP, coins, server-side cooldown/daily limits and offline needs decay.
- Daily pair quests with action prerequisites and idempotent shared rewards.
- Server-side level progression and configurable egg → baby → child → teen → adult stage thresholds.
- Shared item catalog, coin purchases, inventory, pet equipment and room placement/theme storage.
- Pair-to-pair friend codes, incoming/outgoing requests and accepted friendships.
- Automatic pair achievements with one-time XP/coin rewards and a friends-only leaderboard.
- Server-side admin endpoints for item catalogs, progression rules, quest/achievement tuning, account moderation and audit history.
- GitHub Actions typecheck, unit tests and production build.

This is an actively developed MVP foundation, not a finished game. Telegram bot configuration and Cloudflare D1 provisioning are intentionally not performed automatically.

## Stack

- Frontend: React + TypeScript + Vite + Phaser 3
- Telegram: `@twa-dev/sdk`
- API: Cloudflare Workers
- Database: Cloudflare D1 / SQLite
- Tests: Vitest
- CI: GitHub Actions

All dependencies are open-source. The project is developed under a strict $0 budget. Do not enable paid services or automatic paid upgrades.

## Requirements

- Node.js 20+
- npm
- A Telegram bot token for real Telegram authentication
- A Cloudflare account with Workers and D1 free-tier access for a deployed environment

Local UI and API development can be run without deploying anything. The real Telegram auth endpoint requires secrets and a D1 database.

## Local development

Install dependencies:

```bash
npm install
```

Run the web client:

```bash
npm run dev
```

Run the Worker locally in a second terminal:

```bash
cp .dev.vars.example apps/api/.dev.vars
# Fill BOT_TOKEN and SESSION_SECRET only in this ignored local file.
npm run dev:api
```

The Vite dev server proxies `/api` to the local Worker. The API uses the D1 binding configured in `apps/api/wrangler.toml`; create a local D1 database and apply migrations before testing database-backed routes.

## Environment variables

Worker secrets (never expose them to the browser):

- `BOT_TOKEN`: Telegram bot token from BotFather.
- `SESSION_SECRET`: long random secret used to sign API sessions.
- `ADMIN_TELEGRAM_IDS` (optional): comma-separated Telegram user IDs allowed to call admin routes. Keep this as a server-side secret; never expose it to Vite or the browser.

The browser receives only the signed 24-hour session token after Telegram initData is verified. The Mini App keeps it in tab-scoped `sessionStorage` so reloads do not require a new Telegram handshake; it is cleared when the session is invalid. Do not put bot tokens or session secrets in `VITE_*` variables.

## Database migrations

Migrations live in `database/migrations` and are configured in `apps/api/wrangler.toml`.

1. Create a D1 database using the Cloudflare dashboard or Wrangler.
2. Replace the placeholder `database_id` in the Worker config with the actual database ID.
3. Apply migrations locally with Wrangler's local D1 mode.
4. Apply remote migrations only after reviewing free-tier limits and confirming the account will not incur charges.

Current migrations:

- `0001_initial.sql`: users, pairs, pair members, pets, wallets, ledger and quests.
- `0002_pair_invite_expiry.sql`: seven-day invitation expiry.
- `0003_pet_actions.sql`: idempotent pet-care activity log.
- `0004_daily_quests.sql`: daily care quests and reward prerequisites.
- `0005_evolution_stages.sql`: configurable evolution-stage thresholds.
- `0006_inventory_shop.sql`: item catalog, shared inventory, purchases, equipment and room layout/theme.
- `0007_pair_social.sql`: hashed friend codes and pair-to-pair friendship requests.
- `0008_achievements.sql`: achievement criteria, pair unlocks and milestone rewards.
- `0009_admin_moderation.sql`: account suspension fields and admin audit log.
- `0010_pet_needs_decay.sql`: timestamp for lazy offline pet needs updates.

## API overview

All pair and pet routes require `Authorization: Bearer <session>`.

| Method | Route | Purpose |
| --- | --- | --- |
| GET | `/api/health` | Health check |
| POST | `/api/auth/telegram` | Verify Telegram initData and issue a session |
| POST | `/api/pairs` | Create a pending pair and invitation code |
| POST | `/api/pairs/invite` | Renew a pending pair invitation |
| POST | `/api/pairs/accept` | Accept an invitation |
| GET | `/api/pairs/me` | Read the current pair, members, pet and wallet |
| POST | `/api/pet/care` | Feed, play with or rest the shared pet |
| GET | `/api/quests` | List daily pair quests and readiness |
| POST | `/api/quests/complete` | Claim a daily quest reward once per pair and UTC day |
| GET | `/api/shop` | Read the active catalog and pair ownership |
| POST | `/api/shop/purchase` | Buy an item with shared coins using an idempotency key |
| GET | `/api/wardrobe` | Read owned wearable items and equipment |
| POST | `/api/wardrobe/equip` | Equip an owned clothing/accessory item |
| POST | `/api/wardrobe/unequip` | Remove an equipped slot item |
| GET | `/api/room` | Read shared room furniture and theme |
| POST | `/api/room/place` | Place or reposition owned furniture on the room grid |
| POST | `/api/room/remove` | Remove a furniture placement |
| POST | `/api/room/theme` | Set or clear an owned wallpaper/flooring item |
| GET | `/api/social` | Read friends and pending requests |
| POST | `/api/social/code` | Generate or rotate a pair friend code |
| POST | `/api/social/request` | Send a pair-to-pair friend request |
| POST | `/api/social/respond` | Accept or reject an incoming request |
| GET | `/api/achievements` | Read achievement progress and unlocked rewards |
| GET | `/api/leaderboard` | Rank the current pair and accepted friends |
| GET | `/api/admin/overview` | Admin-only service statistics |
| GET | `/api/admin/config` | Admin-only evolution, quest and achievement settings |
| GET/POST | `/api/admin/items` | Read or save catalog items |
| POST | `/api/admin/evolution-stage` | Change a species evolution threshold |
| POST | `/api/admin/quest` | Tune quest text, rewards and availability |
| POST | `/api/admin/achievement` | Tune achievement thresholds and rewards |
| POST | `/api/admin/users/ban` | Suspend or restore a user account |
| GET | `/api/admin/audit` | Read recent admin audit events |

Invitation codes are random, stored only as SHA-256 hashes, and expire after seven days. The plaintext code is returned only when created or renewed.

Pet-care requests require an idempotency UUID. The server enforces a 30-second per-action cooldown and a 20-action daily pair limit. When the pet is next viewed or cared for, elapsed whole hours are applied once: hunger decreases by 4/hour, happiness by 1/hour and energy recovers by 2/hour. XP, coins and pet stats are changed only on the server. Daily quests are shared by both pair members, require the matching care action, and can be claimed only once per pair per UTC day. Shop purchases validate the active pair, catalog price, available balance and ownership on the server; inventory, wallet and ledger updates are idempotent and transactional. Wearable equipment and room decorations must already exist in the shared inventory. Room furniture uses a bounded 10×10 grid with four layers and right-angle rotation. Pair friend codes are random, stored as hashes, and invalidated when rotated; friendship requests are unique per unordered pair. Achievements unlock from server-measured care, quests, friendships and pet levels, and their rewards are granted once. The leaderboard is limited to the current pair and accepted friends. Admin endpoints are disabled unless `ADMIN_TELEGRAM_IDS` is configured, compare against verified Telegram identities, and write audit records. Suspended accounts are denied access to protected APIs.

## Security notes

- The server validates Telegram's HMAC signature and `auth_date`; client-provided Telegram IDs are never trusted.
- Sessions are HMAC-signed, expire after 24 hours and are validated on every protected API request.
- Pair membership is unique per user. Pair-scoped data is loaded through the authenticated user's membership.
- Pair creation and invite acceptance use D1 batches to keep related writes atomic.
- Pet rewards are server-authoritative and idempotent; client UI cannot choose reward amounts. Pet level and evolution stage are derived from XP on the server. Current stage thresholds are provisional data values; final character forms and stage artwork remain subject to visual approval.
- Secrets belong in Worker secret bindings or ignored local `.dev.vars`, never in source control.

Telegram bots do not have unrestricted access to arbitrary group chat history. Any future group-activity features must use only updates legitimately delivered to the bot and respect Telegram privacy settings.

## Quality checks

```bash
npm run typecheck
npm run test
npm run build
# or all three:
npm run check
python3 scripts/validate_d1.py
```

GitHub Actions runs the same check suite on pushes and pull requests.

## Roadmap

1. Complete pair onboarding and pet-care flow.
2. Add evolution and progression rules.
3. Add wardrobe, equipment and room customization.
4. Add quests, achievements and a balanced economy.
5. Add social discovery and friendship between pairs.
6. Add moderation/admin tooling, analytics and abuse prevention.
7. Polish mobile UX, accessibility and performance.

Visual decisions that materially change character species, evolution silhouettes, clothing collections, interiors or overall art direction remain subject to the project owner's approval. The item catalog is intentionally unseeded until wearable and furniture artwork is approved.
