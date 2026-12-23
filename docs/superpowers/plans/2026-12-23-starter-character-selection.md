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

- [ ] **Step 1: Write failing API tests** for valid first issuance, free active Egg, same-choice retry, different-choice conflict, invalid ID, unauthenticated request, existing collection conflict and account isolation.
- [ ] **Step 2: Run the focused API tests** and confirm they fail because the endpoint/history is missing.
- [ ] **Step 3: Add migration 0014** with account-owned acquisition history, unique idempotency keys, a one-starter-per-account partial unique index, and a restrictive composite FK to the owned character instance.
- [ ] **Step 4: Implement the authenticated endpoint** using an atomic D1 batch; derive the owner from the verified session; reject an account with an existing collection and no starter history; return the original record for same-character retries; reject different-character retries.
- [ ] **Step 5: Extend account overview** to return acquisition history without exposing another account's records.
- [ ] **Step 6: Extend D1 validation** for foreign keys, source uniqueness, idempotency uniqueness and preservation of the existing account-character constraints.
- [ ] **Step 7: Run focused API tests and D1 validation**, then commit the server implementation.

### Task 2: First-run character selection UI

**Files:**
- Modify: `apps/web/src/AccountApp.tsx`
- Modify: `apps/web/src/account.css`

**Interfaces:**
- Consumes: `AccountData.characters`, `AccountData.characterAcquisitions`, and `POST /api/characters/choose-starter`.
- Produces: an explicit eight-card selection state shown only to an authenticated account with an empty collection; after selection, refresh account data from the server.

- [ ] **Step 1: Implement the selection action** with busy/error states and a server reload after success.
- [ ] **Step 2: Replace the empty-collection placeholder** with eight selectable cards using the approved display names and traits.
- [ ] **Step 3: Keep the normal collection UI** for any account that already owns characters; never infer or persist ownership in browser storage.
- [ ] **Step 4: Run TypeScript checks and production build**, then commit the UI.

### Task 3: Documentation and full verification

**Files:**
- Modify: `docs/HESUMI_MASTER_SPEC.md`
- Modify: `docs/architecture/account-owned-foundation.md`
- Modify: `README.md`
- Create: `docs/superpowers/plans/2026-12-23-starter-character-selection.md`

- [ ] **Step 1: Record the approved starter-selection rule** and technical implementation status; remove the now-resolved open-policy statement.
- [ ] **Step 2: Document the new endpoint, migration, idempotency and history behavior.**
- [ ] **Step 3: Run `npm run check` and `python3 scripts/validate_d1.py`.**
- [ ] **Step 4: Inspect the final diff and CI result; confirm PR #10 remains open and unmerged.**
- [ ] **Step 5: Record the execution result and remaining manual launch blockers.**

## Execution notes

- The plan is executed natively in the existing remote branch using GitHub repository operations because no local checkout/network is available in this session.
- Do not apply D1 migrations to a production database or deploy the Worker.
- Do not create a new PR; update the existing PR #10 only if its description needs to reflect this work.
