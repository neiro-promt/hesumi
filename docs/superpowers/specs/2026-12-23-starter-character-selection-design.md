# HESUMI starter character selection — design

**Status:** approved by the project owner on 2026-12-23. This document records the user's explicit product decision; it does not introduce new acquisition prices or methods.

## Intent

On the first authenticated Mini App visit, an account with no owned characters can choose one of the eight approved starter characters for free. The selected character becomes the account's first active pet. The choice is stored against the Telegram account, survives refreshes and new sessions, and cannot be replaced by replaying the onboarding request.

## Approved character catalogue

| ID | Display name | Trait |
|---|---|---|
| kitten | Котёнок | Любопытный |
| dog | Собачка | Преданная |
| rabbit | Зайчик | Застенчивый |
| dragon | Дракончик | Смелый |
| slime | Слайм | Игривый |
| panda | Панда | Спокойная |
| ghost | Призрак | Озорной |
| turtle | Черепашка | Мудрая |

Each character keeps the already-approved five-stage progression: Яйцо → Малыш → Ребёнок → Подросток → Взрослый. Stage costs, Coins, multipliers and all other progression rules remain unchanged.

## Goals

- Display all eight choices to a newly authenticated account with an empty collection.
- Issue exactly one free starter character, at stage `egg`, as the active character.
- Persist the ownership and acquisition history on the server.
- Make the server authoritative; client state and refreshes cannot reset or replace the selection.
- Make repeated requests safe and idempotent, including concurrent first-launch requests.
- Keep future acquisition sources extensible without implementing or pricing them now.
- Preserve all existing account-owned and legacy data.

## Non-goals

- Do not implement ways to obtain the other seven characters.
- Do not add a starter fee, wallet, Coins transaction or payment.
- Do not change evolution stages, costs, multipliers, message progress or Plus.
- Do not import or rewrite legacy pair-owned pets.
- Do not claim emoji are final pixel-art assets.

## Approach

1. **Server-authoritative one-time endpoint (chosen):** an authenticated endpoint creates the active egg and an acquisition-history record in one atomic D1 batch, protected by a unique per-account starter-source constraint. Retries return the same choice; a different second choice is rejected. This is the safest fit for account-owned state and the existing Cloudflare Workers/D1 stack.
2. **Client-only persistence (rejected):** local/session storage cannot protect ownership across devices, be trusted, or prevent replayed requests.
3. **Seed a default character at authentication (rejected):** this would skip the user's choice and would create an automatic assignment that the owner explicitly did not request.

## Data and API

- Add an additive migration for `account_character_acquisitions`. Each record identifies the owning account, character instance, character ID, source, optional source reference, idempotency key and acquisition timestamp. The account is foreign-keyed; the character-instance ID is retained as a provenance reference without a cascading foreign key so future inventory lifecycle changes cannot erase the acquisition history.
- Add a unique partial index allowing at most one `starter_selection` record per account. Keep the source column extensible; do not activate any future source.
- Add authenticated `POST /api/characters/choose-starter` with `{ characterId }`. The server validates the ID against the approved eight-character catalogue.
- If the account already has a starter record for the same character, return it as already selected. If it has a different starter or any pre-existing owned character without starter provenance, return conflict; never replace or reinterpret existing ownership.
- On first success, insert an `egg` character with `is_active = 1` and its history record in the same D1 batch. No wallet or ledger row is created.
- Extend `GET /api/account` with acquisition history.

## Interface

- When the authenticated collection is empty, show a dedicated selection screen with all eight cards, their display name and personality, and an explicit choose action.
- After success, reload the account from the server and show the selected character as active.
- On refresh/re-authentication, render the server's saved character and do not show onboarding again.
- Use the existing pastel Tamagotchi / pixel-RPG direction. The first implementation uses eight original crisp-edge SVG silhouettes with stage-aware variants and distinct CSS idle motions. Richer frame-by-frame sprite sheets, expression states and bespoke interaction animations remain a separate polish task.

## Security and integrity

- All writes are scoped to the authenticated `users.id`, never to a client-supplied user ID.
- The API validates the character ID and rejects malformed JSON.
- Database uniqueness is the final concurrency guard; the endpoint is idempotent on retry.
- The first choice does not modify wallets, ledger, messages, progress or legacy tables.
- Existing characters are never deleted or replaced.

## Verification

- API tests cover each approved ID, invalid IDs, unauthenticated calls, free issuance, active egg stage, same-choice retries, different-choice conflicts, pre-existing collection conflicts and account isolation.
- Migration validation checks the acquisition history foreign key, unique idempotency key and one-starter-per-account constraint.
- Frontend typecheck/build and the full Vitest suite must pass.
