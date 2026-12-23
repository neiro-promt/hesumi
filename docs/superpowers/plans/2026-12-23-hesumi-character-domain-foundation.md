# HESUMI Character Domain Foundation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a small, tested domain layer for HESUMI's eight approved characters, five life stages, and fixed evolution prices without carrying over the incompatible shared-pet mechanics.

**Architecture:** Keep character definitions and stage/evolution rules in a pure TypeScript domain module under the API source tree. Do not couple the module to Telegram, D1, HTTP handlers, Coins persistence, or UI; later milestones can consume this stable domain contract.

**Tech Stack:** TypeScript 5.7, Vitest 4, existing npm scripts.

**Spec:** `docs/HESUMI_MASTER_SPEC.md`

## Global Constraints

- Preserve the existing `main` branch; all work stays on `hesumi/master-document-alignment` until reviewed.
- Budget is $0; do not add paid services, paid APIs, subscriptions, or paid dependencies.
- Do not use Lovable.
- Do not store Telegram tokens, API keys, or other secrets in Git.
- The eight character names, traits, five stages, and evolution prices must match the Master Specification exactly.
- Do not invent initial Coins, initial character ownership, message-to-progress formulas, or payment behavior.
- Do not implement the legacy shared-pet, shared-Coins, or pair-task mechanics.

## Review Focus

- Unknown character IDs must not silently resolve to a different character.
- The adult stage must have no next stage and no evolution price.
- The cost lookup must use the current stage as the source stage: Egg→Baby costs 100, Baby→Child 250, Child→Teen 500, Teen→Adult 1,000.
- Character definitions must be immutable at the type level so callers cannot accidentally mutate shared catalog data.
- The module must remain independent of Telegram, D1, and UI code.

---

### Task 1: Add the approved character catalog and evolution rules

**Files:**
- Create: `apps/api/src/domain/characters.ts`
- Test: `apps/api/src/domain/characters.test.ts`

**Interfaces:**
- Produces:
  - `CharacterId`: union of `kitten | dog | rabbit | dragon | slime | panda | ghost | turtle`.
  - `CharacterStage`: union of `egg | baby | child | teen | adult`.
  - `CharacterDefinition`: readonly `id`, `name`, and `trait` fields.
  - `CHARACTERS`: readonly catalog containing all eight approved definitions.
  - `EVOLUTION_COSTS`: readonly mapping from current stage to next-stage cost.
  - `getNextStage(stage: CharacterStage): CharacterStage | null`.
  - `getEvolutionCost(stage: CharacterStage): number | null`.
  - `getCharacter(id: string): CharacterDefinition | undefined`.

- [x] **Step 1: Write failing tests** for all eight exact name/trait pairs, the five-stage progression, the four exact prices, adult-stage terminal behavior, and unknown character lookup.
- [x] **Step 2: Verify RED before implementation.** An isolated Node test harness failed with `ERR_MODULE_NOT_FOUND` because `characters.js` did not exist, and branch CI typecheck failed with `TS2307` for the missing `./characters` module.
- [x] **Step 3: Implement** the readonly catalog and pure lookup/progression functions in `apps/api/src/domain/characters.ts`. Use the English stage IDs above only as internal stable identifiers; user-facing labels remain a presentation concern.
- [x] **Step 4: Verify GREEN.** Full branch CI Vitest run passed all 12 character-domain tests; the complete suite passed 20 tests.
- [x] **Step 5: Run repository checks** with `npm run check`; expect typecheck, all Vitest tests, and Vite build to pass.
- [x] **Step 6: Commit** the catalog and tests with message `feat: add approved HESUMI character domain`.

### Task 2: Review compatibility boundaries before persistence work

**Files:**
- Review only: `apps/api/src/index.ts`, existing `database/migrations/`, and current API tests.
- No deletions or rewrites in this task.

**Interfaces:**
- Consumes: the pure domain exports from Task 1.
- Produces: a short compatibility note in `docs/architecture/character-domain-migration.md` identifying legacy shared-pet tables/routes that conflict with the Master Specification and the exact safe migration sequence.

- [x] **Step 1: Inspect** current D1 migrations and API routes for shared-pet ownership, shared Coins, pair tasks, and any user/account identity model.
- [x] **Step 2: Document** which existing tables and routes can be reused, which are incompatible, and which require data-preserving migration. Do not drop or rename tables.
- [x] **Step 3: Verify** that the note does not introduce new gameplay rules or presume production data exists.
- [x] **Step 4: Commit** the compatibility note separately with message `docs: map legacy schema to HESUMI character model`.

### Deferred until explicit rules are available

- Message ingestion and progress: the precise definition of a countable Telegram message and base message-to-progress formula are unresolved.
- Initial character ownership and starting Coins: not specified in the approved rules.
- Wallet transactions, purchases, Plus billing, and payment-provider integration: do not implement before their remaining rules and a zero-cost-safe deployment path are agreed.
- ELO formula, game matchmaking, penalties, and account XP: formulas or edge cases remain unresolved.


## Execution record

- Branch: `hesumi/master-document-alignment`; `main` was not modified.
- Task 1 RED evidence: before `characters.ts` existed, the isolated Node test harness failed with `ERR_MODULE_NOT_FOUND`; CI typecheck also failed with `TS2307` on the test import.
- Task 1 GREEN evidence: the isolated Node harness passed 2/2 behavior groups; final CI Vitest run passed 12 character tests and 8 existing authentication tests (20/20 total).
- Final CI run: [GitHub Actions run 51259837574](https://github.com/neiro-promt/hesumi/actions/runs/51259837574), using Node.js 24. Dependency audit passed with zero reported vulnerabilities; D1 migration validation passed; typecheck, Vitest, and Vite production build passed.
- Final self-review: `self-review (no subagent tool)`. No Critical or Important findings. The implementation is isolated, readonly at the type level, matches the approved character names/traits/stages/prices, and introduces no persistence or Telegram coupling.
- Deferred minor: the existing Phaser `PetScene` bundle is 1,482.99 kB minified (340.52 kB gzip), exceeding Vite's 500 kB chunk warning threshold. This predates and is outside the character-domain change; consider code-splitting during a later UI performance milestone.
- No D1 migration was applied, no Cloudflare resource was provisioned, no production data was changed, and no paid service was enabled.
