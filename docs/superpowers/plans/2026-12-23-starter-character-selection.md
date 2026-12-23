# HESUMI Starter Character Selection Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let every new Telegram account choose one of eight free starter characters exactly once, with server-owned persistence and an auditable acquisition record.

**Architecture:** Add an append-only acquisition-history table and an authenticated, idempotent D1 transaction. Render a first-run selection screen only when the server reports an empty collection; the server remains authoritative after refreshes and across devices.

**Tech Stack:** Existing React + TypeScript + Vite, Cloudflare Workers + D1, Vitest and GitHub Actions. No new dependencies or paid services.

**Spec:** `docs/superpowers/specs/2026-12-23-starter-character-selection-design.md`

## Global Constraints

- Progress and character ownership belong to the Telegram account, not a group or pair.
- The first character is free and chosen from all eight approved characters.
- The first character starts at Egg and becomes active.
- The five approved stages and evolution prices remain unchanged.
- Do not invent Coins, wallets, acquisition prices or future acquisition methods.
- Existing account-owned and legacy pair-owned data must not be deleted or rewritten.
- Budget is $0; do not add dependencies, paid services or payment APIs.
- Keep PR #10 open and unmerged; work only on `hesumi/master-document-alignment`.

## Review Focus

- Two concurrent first-choice requests for the same account must never create two characters or two starter-history records.
- A second request with a different character must never replace the first choice.
- An account that already owns a character without starter provenance must not receive a second free starter.
- A client must not choose a character for another Telegram account by supplying a user ID.
- A retry after a successful server write but before the client receives the response must return the original choice without creating another record.

---

### Task 1: Acquisition history and server-authoritative starter endpoint

**Files:**
- Create: `database/migrations/0014_character_acquisition_history.sql`
- Modify: `apps/api/src/index.ts`
- Test: `apps/api/src/account.test.ts`
- Modify: `scripts/validate_d1.py`

**Interfaces:**
- Consumes: authenticated `Session`, `Env.DB`, and the eight IDs from `apps/api/src/domain/characters.ts`.
- Produces: `POST /api/characters/choose-starter` accepting `{ characterId: string }`; `GET /api/account` adds `characterAcquisitions`.

- [x] **Step 1: Write failing API tests** for valid first issuance, free active Egg, same-choice retry, different-choice conflict, invalid ID, unauthenticated request, existing collection conflict and account isolation.
- [x] **Step 2: Run the focused API tests** and confirm they fail because the endpoint/history is missing.
- [x] **Step 3: Add migration 0014** with account-owned acquisition history, unique idempotency keys, a one-starter-per-account partial unique index, and a restrictive composite FK to the owned character instance.
- [x] **Step 4: Implement the authenticated endpoint** using an atomic D1 batch; derive the owner from the verified session; reject an account with an existing collection and no starter history; return the original record for same-character retries; reject different-character retries.
- [x] **Step 5: Extend account overview** to return acquisition history without exposing another account's records.
- [x] **Step 6: Extend D1 validation** for foreign keys, source uniqueness, idempotency uniqueness and preservation of the existing account-character constraints.
- [x] **Step 7: Run focused API tests and D1 validation**, then commit the server implementation.

### Task 2: First-run character selection UI

**Files:**
- Create: `apps/web/src/CharacterSprite.tsx`
- Create: `apps/web/src/CharacterSprite.test.tsx`
- Create: `apps/web/src/character-interactions.ts`
- Create: `apps/web/src/character-interactions.test.ts`
- Modify: `apps/web/src/AccountApp.tsx`
- Modify: `apps/web/src/account.css`
- Modify: `vitest.config.ts`

**Interfaces:**
- Consumes: `AccountData.characters`, `AccountData.characterAcquisitions`, and `POST /api/characters/choose-starter`.
- Produces: an explicit eight-card selection state shown only to an authenticated account with an empty collection; after selection, refresh account data from the server.

- [x] **Step 1: Implement the selection action** with busy/error states and a server reload after success.
- [x] **Step 2: Replace the empty-collection placeholder** with eight selectable cards using the approved display names and traits.
- [x] **Step 2a: Add eight individual SVG silhouettes** with stage-aware visual variants and character-specific idle motion; add React server-rendered component tests and include TSX tests in Vitest.
- [x] **Step 2b: Add a distinct cosmetic greeting for each character**, accessible from the first-run cards and the active collection; greetings do not touch XP, Coins or progress.
- [x] **Step 3: Keep the normal collection UI** for any account that already owns characters; never infer or persist ownership in browser storage.
- [x] **Step 4: Run TypeScript checks and production build**, then commit the UI.

### Task 3: Documentation and full verification

**Files:**
- Modify: `docs/HESUMI_MASTER_SPEC.md`
- Modify: `docs/architecture/account-owned-foundation.md`
- Modify: `README.md`
- Create: `docs/superpowers/plans/2026-12-23-starter-character-selection.md`

- [x] **Step 1: Record the approved starter-selection rule** and technical implementation status; remove the now-resolved open-policy statement.
- [x] **Step 2: Document the new endpoint, migration, idempotency and history behavior.**
- [x] **Step 3: Run `npm run check` and `python3 scripts/validate_d1.py`.**
- [x] **Step 4: Inspect the final diff and CI result; confirm PR #10 remains open and unmerged.**
- [x] **Step 5: Record the execution result and remaining manual launch blockers.**

## Execution record

- **TDD RED:** CI run for the initial API tests failed with the expected `404 Not Found` because `POST /api/characters/choose-starter` did not exist.
- **TDD GREEN:** after implementation and correction of the test fake's character-instance lookup, CI run [51372077526](https://github.com/neiro-promt/hesumi/actions/runs/51372077526) passed with 79/79 tests, 14-migration D1 validation, TypeScript checks, production build and npm audit with zero vulnerabilities.
- A separate name-catalog test was changed first to require the user's approved display names `Зайчик` and `Черепашка`; the production catalog was then aligned.
- **Ruling:** acquisition history is linked to the account but deliberately not FK-cascaded to the character instance. The API writes the character and history atomically; keeping the provenance record independent means a future inventory-lifecycle change cannot erase the acquisition audit. Cost if this ruling is wrong: a manual database edit could leave a history row pointing to a missing character; no application delete path exists.
- The API creates the starter character and acquisition history atomically; the migration and endpoint preserve existing character collections and do not touch wallets or Coins.
- The UI displays eight free starter cards only for an account whose server-owned collection and starter history are both empty.
- `CharacterSprite` provides eight original crisp-edge SVG silhouettes with stage-aware variants across all five approved stages; the selection and collection use these sprites with eight distinct idle motions. Vitest now includes TSX tests, with 9 sprite-rendering assertions.
- `character-interactions.ts` provides eight unique, cosmetic character greetings; users can preview them during selection and greet their active character from the collection. No progress, XP or Coins are awarded.
- **TDD RED:** a database-write failure regression test demonstrated that a failed D1 batch was incorrectly returned as `409 Conflict`.
- **TDD GREEN:** the handler now returns `500` when the atomic write fails without an existing winner, while preserving `200`/`409` for same/different concurrent selections.
- Latest confirmed code CI: [51375434318](https://github.com/neiro-promt/hesumi/actions/runs/51375434318) — 101/101 tests passed across 7 test files, all 14 D1 migrations/config checks passed, TypeScript and production build passed, npm audit reported 0 vulnerabilities.
- The final sprite, greeting-interaction and Vitest configuration commits passed CI in [51375434318](https://github.com/neiro-promt/hesumi/actions/runs/51375434318), with 101/101 tests.

## Execution notes

- The plan is executed natively in the existing remote branch using GitHub repository operations because no local checkout/network is available in this session.
- Do not apply D1 migrations to a production database or deploy the Worker.
- Do not create a new PR; update the existing PR #10 only if its description needs to reflect this work.
