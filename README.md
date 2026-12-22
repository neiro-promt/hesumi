# Hesumi

**A tiny shared world for two people.** Hesumi is a Telegram Mini App social RPG where a pair raises one shared pixel-art companion.

This repository is a clean, independent project. It is not a fork or a rebrand of Pet Together.

## Product principles

- One companion belongs to exactly one pair of two Telegram users.
- Both partners contribute to care, quests, progression, and the shared home.
- The server is authoritative for identity, progression, inventory, and currency.
- Telegram authentication is verified on the server using the raw `initData` string.
- Demo mode, when added, must remain explicitly separate from Telegram authentication.
- The MVP must be operable on free tiers only. No paid services or automatic paid-plan upgrades.

## Stack

- React, TypeScript, Vite
- Telegram Mini Apps SDK (`@twa-dev/sdk`)
- Phaser 3 for the pixel-art companion scene
- Cloudflare Workers + D1
- Vitest and GitHub Actions

## Repository layout

- `apps/web` — Telegram Mini App frontend
- `apps/api` — Cloudflare Worker API
- `packages/shared` — shared API contracts and validation
- `database/migrations` — D1 schema migrations
- `.github/workflows` — CI

## Local development

Requirements: Node.js 20+ and npm.

```bash
npm install
npm run dev
```

The frontend runs on Vite. The API is developed separately with Wrangler:

```bash
npm run dev:api
```

Copy `.dev.vars.example` to `apps/api/.dev.vars` and provide local-only secrets. Never commit real bot tokens or session secrets.

## Environment

Frontend:
- `VITE_API_BASE_URL` — API base URL (empty means same-origin)
- `VITE_DEMO_MODE` — reserved for a future isolated demo; defaults to false

Worker secrets:
- `BOT_TOKEN` — Telegram bot token, stored as a Worker secret
- `SESSION_SECRET` — high-entropy secret used to sign app sessions

Worker bindings:
- `DB` — Cloudflare D1 database

## Security notes

- Never trust `initDataUnsafe`, user IDs, pair IDs, or balances supplied independently by the browser.
- Verify Telegram `initData` HMAC-SHA-256 and reject stale `auth_date` values.
- Only grant a session after successful server-side verification.
- Every pair-scoped query must enforce membership on the server.
- Reward and wallet mutations must be transactional/idempotent and reject negative balances.
- Telegram bots do not provide arbitrary historical chat access. Any future group activity integration must only process updates actually delivered to the bot under Telegram privacy/admin settings.

## Status

Initial repository scaffold. Product features are being built incrementally; deployment is intentionally not configured until the free-tier setup and secrets are reviewed.
