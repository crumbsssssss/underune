---
tags: [learning, contributing]
---
# How to Add New Features

Example: "show the total play time of an instance".

1. **Shared contract** — add the method to `UnderuneApi` in `src/shared/ipc.ts` (name, arguments, return type) and any new types in `types.ts`.
2. **Service** — implement it in the right service in `src/main/` (here `launch/launcher.ts`, which owns the `launches` table). Throw `UnderuneError(code, message, { hint })` for expected problems.
3. **Database** — if you need new columns, add a **new migration** in `db/migrations.ts`.
4. **Handler** — add one line in `ipc/handlers.ts` mapping the method to the service.
5. **UI** — call `api('yourMethod', …)` from a page/component; put long-lived data in the store and refresh it from an event if it changes.
6. **Styles** — use tokens only, so it works in all five themes. Check Purple, Cherry Blossom and Crimson at least.
7. **Tests** — a unit/integration test with temp-folder fixtures (`tests/helpers/fixtures.ts`), and an E2E step if it is a user flow.
8. **Check** — `npm run typecheck`, `npm test`, `npm run build`, `npm run test:e2e`.
9. **Document** — update the feature note, add a [[Development Journal]] entry, and an ADR if you made a design decision.

## Rules that must not be broken
Never write to the Steam installation · never run mod content · never log secrets · never show invented numbers. See [[Security Architecture]].

---

*Made by Crumbs + 21kid*
