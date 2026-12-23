# HESUMI account-owned foundation — execution record

**Status:** completed for the currently specified account foundation.  
**Branch:** `hesumi/master-document-alignment`  
**Pull Request:** [#10](https://github.com/neiro-promt/hesumi/pull/10)  
**Source of truth:** `docs/HESUMI_MASTER_SPEC.md`

## Completed

- [x] Add the approved Master Spec and legacy pair-model migration audit.
- [x] Add account-owned D1 migrations `0011`–`0013` without deleting or rewriting legacy tables.
- [x] Add account profiles, character collection, wallet/ledger, daily usage, Telegram update deduplication, observed group memberships and account blocks.
- [x] Enforce at most one active character per account with a partial unique index.
- [x] Implement Telegram Mini App account authentication and account profile creation.
- [x] Implement `GET /api/account`, primary-group selection, active-character switching and idempotent evolution transaction APIs.
- [x] Implement the Telegram webhook with secret-header validation, group membership registration and no message-content persistence.
- [x] Add a daily Cron Trigger to remove Telegram update IDs older than two days.
- [x] Implement the approved 5,000/7,500 daily allowance helper and Moscow-time usage-date calculation, without enabling message counting.
- [x] Implement account block/unblock APIs and Mini App controls.
- [x] Implement allowlisted admin metrics, account listing and audited ban/unban controls.
- [x] Replace the pair-pet entry screen with an account-first Mini App screen.
- [x] Document the manual Telegram and Cloudflare setup steps.
- [x] Validate migrations, API behavior, TypeScript, tests, production build and dependency audit.

## Latest confirmed verification

GitHub Actions run [CI #211](https://github.com/neiro-promt/hesumi/actions/runs/51369717632) completed successfully:

- TypeScript: passed.
- Vitest: 72/72 tests passed.
- D1/config validation: passed across 13 migrations, account-owned constraints, evolution transaction behavior, block constraints and Worker Cron configuration.
- Production build: passed; main JS bundle 296.23 kB (88.20 kB gzip).
- npm audit: 0 vulnerabilities.

## Product blockers — do not invent rules

1. **Message progress:** countable-message definition and base message-to-progress formula are unresolved. The webhook registers groups only; it does not count messages or award progress.
2. **First character:** initial character grant/selection policy is unresolved. The account does not receive a character automatically.
3. **Starting Coins:** wallet initialization and starting balance are unresolved. No wallet row or balance is invented.
4. **Multiplier:** duplicate/reselected character handling and the multiplier cap behavior remain open.
5. **Plus:** final price and payment provider are unresolved. No payments or paid services are connected.
6. **Social/gameplay:** friend discovery rules, shared room behavior, full game mode list, XP/level formula, achievements/tasks, ELO formula and item categories/effects remain incomplete in the Master Spec.
7. **Visual assets:** exact HEX tokens, final character sprites and five-stage artwork remain open. Current emoji are placeholders; CSS colors are provisional values in the approved pastel direction.

## Manual launch blockers

- Cloudflare account access, actual D1 database ID, Worker secrets and deployment.
- BotFather privacy-mode configuration, adding the bot to target groups and registering the HTTPS webhook.
- Production D1 migrations must be applied only after reviewing the target database and taking a backup.

Detailed Telegram steps: `docs/operations/telegram-webhook.md`.

## Safety record

- No production D1 migration was applied.
- No existing legacy table or row was deleted or rewritten.
- No Cloudflare resource was provisioned or deployed.
- No Telegram setting, BotFather configuration, group membership or webhook was changed.
- No paid service, API, payment provider, card or auto-upgrade was connected.
- `main` remains unchanged; PR #10 is open and unmerged.
