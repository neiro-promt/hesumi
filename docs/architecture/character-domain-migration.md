# Legacy schema compatibility: character and account model

**Scope:** read-only assessment of the existing D1 migrations and API routes against `docs/HESUMI_MASTER_SPEC.md`.

**Status:** assessment only. No schema has been altered, no rows have been migrated, and no legacy endpoint has been deleted.

## Findings

### Identity and authentication that can be retained

- `users` in migration `0001_initial.sql` already has a stable internal ID and unique `telegram_id`. This is a suitable account identity anchor for the HESUMI personal-account model.
- The Telegram Mini App `initData` signature verification and signed API session helpers in `apps/api/src/index.ts` are technically independent of the pair model and can be retained, subject to their existing tests and security review.
- `admin_audit_log` and the ban-related fields on `users` are account-scoped rather than pair-scoped. They may be retained if the moderation policy remains applicable, but their API behavior should be reviewed as the account API is redesigned.

### Pair-scoped tables and routes that must not become the new personal model

| Existing table(s) | Current ownership | HESUMI compatibility |
|---|---|---|
| `pairs`, `pair_members` | One pair links two Telegram accounts | Conflicts with one independent personal game profile per Telegram account. Do not use a pair as the owner of progress. |
| `pets` | One pet per pair | Conflicts with the eight-character collection and one active character per account. Keep as legacy data only. |
| `wallets`, `ledger` | Coins and transactions belong to a pair | Conflicts with account-owned, non-transferable Coins. Create an account-owned wallet/ledger model; do not copy pair balances to both members. |
| `pet_actions`, `quests`, `quest_completions` | Shared pet care and pair quest completion | Not equivalent to message-based evolution progress. XP/reward rules also remain unresolved. Do not reuse as the message-progress pipeline. |
| `evolution_stages` | Species-specific minimum levels | Does not represent the approved fixed Coins cost per stage. The approved stage sequence and prices belong in the character domain model; do not use legacy level thresholds as the cost rule. |
| `items` | Global catalog with prices, categories, rarity, and asset metadata; not directly owned by a user | May be a source for a future Market catalog only after item categories, effects, and purchase rules are approved. Existing furniture/consumable categories are not automatically approved HESUMI features. |\n| `pair_inventory`, `shop_purchases`, `pet_equipment` | Items are owned/equipped by pair | Conflicts with account-owned items and gifts that must be purchased through Market. Redesign ownership and purchase records around accounts. |
| `room_placements`, `room_settings` | Room layout belongs to pair | No approved rule currently defines room ownership or furniture behavior. Defer reuse until the room/arena design is decided. |
| `pair_friend_codes`, `pair_friendships` | Social graph links pairs | HESUMI friends are individual player accounts, so the pair-keyed relationship model cannot be used unchanged. |
| `pair_achievements` | Achievements unlocked by pair | HESUMI achievement and task rules are not fully specified. Keep this legacy subsystem isolated until those rules are approved. |

The migration set `0001`–`0010` is built around the pair-owned pet, pair wallet, care actions, pair quests, pair inventory, pair social graph, and pair achievements. Migration `0010` only adds a needs-decay timestamp to the legacy pet model.

### Existing API surface that is coupled to the pair model

The current API handlers require an active pair for most gameplay operations. This includes:

- `/api/pairs`, `/api/pairs/accept`, `/api/pairs/invite`, `/api/pairs/me`
- `/api/pet/care`
- `/api/quests`, `/api/quests/complete`
- `/api/shop`, `/api/shop/purchase`
- `/api/wardrobe`, `/api/wardrobe/equip`, `/api/wardrobe/unequip`
- `/api/room` and its placement/theme routes
- `/api/social` and its friend-code/request/response routes
- `/api/achievements`, `/api/leaderboard` (currently ranks pairs by pet level/XP, not players by ELO)

These routes should be replaced or redesigned around account ownership in later milestones. Do not silently reinterpret pair IDs as Telegram user IDs.

### Telegram Bot API gap

The current Worker has Mini App `initData` authentication, but no incoming Telegram Bot API webhook/update handler for group messages was found in the inspected API entry point. The current bot token is used for Mini App signature verification; this does not implement group message ingestion. Group message counting, primary-group selection, deduplication, and daily caps are separate future work.

The precise definition of a countable message and the base message-to-progress formula are still unresolved in the Master Specification. Therefore, no message-counting or progress-awarding webhook should be implemented until those decisions are approved.

## Safe migration sequence

1. **Establish whether any production D1 data exists.** The repository's placeholder D1 database ID does not prove that a live database exists. Do not assume either an empty or populated production database.
2. **If a live database exists, take and verify a backup before any schema or deployment change.** No table drops, destructive renames, or in-place reinterpretation of pair-owned records.
3. **Add a new account-owned schema alongside the legacy schema.** New character ownership, active-character selection, account Coins, and account inventory must reference `users.id`, not `pairs.id`. Keep the old tables intact during the transition.
4. **Use the pure character domain module as the source for the eight character definitions, stage order, and fixed evolution prices.** Do not derive those prices from legacy `evolution_stages`.
5. **Implement and test new account-scoped API handlers and Mini App screens.** Keep legacy handlers isolated until the new path is independently verified.
6. **Do not automatically split shared legacy assets.** A pair pet, pair Coins balance, pair inventory, pair achievements, and shared room have no approved deterministic ownership mapping to the two individual accounts. If real data exists, ask for an explicit migration policy; otherwise preserve it as legacy/archive data.
7. **Only after the new account path is verified and any data policy is approved, plan retirement of legacy endpoints and tables as a separate reviewed migration.** No legacy table should be dropped as part of the initial character-domain foundation.

## Explicit non-actions

- No D1 migration was created or applied.
- No existing table, route, or row was deleted or modified.
- No pair-owned Coins or items were assigned to individual users.
- No Plus billing, payment, Telegram group webhook, ELO, or message-progress formula was introduced.
- No Cloudflare resource was provisioned and no paid service was enabled.
