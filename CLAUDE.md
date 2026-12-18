# CLAUDE.md — SAARK BMS

Permanent instructions for AI-assisted development (Claude Code; Codex and Antigravity read [AGENTS.md](AGENTS.md)). Keep this file and AGENTS.md consistent. If they ever disagree, follow AGENTS.md and the owner-approved hierarchy, then fix the drift.

## Authoritative documentation

| Document | Purpose |
|---|---|
| [AGENTS.md](AGENTS.md) | Cross-tool project rules, confirmed hierarchy, branding rule |
| [PROJECT_HANDOVER.md](PROJECT_HANDOVER.md) | Current findings, reported symptoms, source map, agreed sequence, checkpoint history (newest first) |
| [MASTER_CHECKLIST.md](MASTER_CHECKLIST.md) | Feature status: Implemented / Tested / Partial / Pending |
| [DEVELOPMENT_PROGRESS.md](DEVELOPMENT_PROGRESS.md) | Chronological record of each task's changes and verification results |
| [docs/PHASE_5_DISTRIBUTOR_MANUAL_TESTING_CHECKLIST.md](docs/PHASE_5_DISTRIBUTOR_MANUAL_TESTING_CHECKLIST.md) | Final authenticated browser/Mailpit gate for Distributor |
| [design_references/](design_references/) | Approved UI designs per role (see its README) |

[README.md](README.md) and [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) are historical. Where they conflict with the documents above (fixed hierarchy, ten sub-organisation limit, seeded SAARK distributor), the documents above win.

## Current development stage

**Completing Distributor functionality and approved UI before starting independent downstream roles.**

- In scope now: Distributor workspace, its network (Organisation, Sub-organisation, Builder, Sub-builder, Society, Tower, Flat as reached from the Distributor), approved Distributor UI, and the Phase 5 manual testing gate.
- Not yet: independent Organisation, Builder, Society Head, Tower/Flat and Resident role development as standalone work. Fix them only where a Distributor workflow depends on them.
- Check the newest checkpoint at the top of PROJECT_HANDOVER.md before starting. Authenticated browser and Mailpit verification is still outstanding.

## Product

SAARK Exploration manufactures and distributes equipment. The main product is equipment-centric monitoring and product provenance across distribution, ownership and installation. Residential and society administration support that goal. Hardware communication is owned by another developer.

## Architecture

- **Backend:** NestJS/TypeScript REST API in `backend/`, using TypeORM. A `postgres://` `DATABASE_URL` selects PostgreSQL (schema only from `backend/src/database/migrations-postgres/` via `npm run pg:migration:run`, never `synchronize`); otherwise SQLite (`SQLITE_DB_PATH`, default `saark_bms.sqlite`, `synchronize: false`, migrations in `backend/src/database/migrations/` via `npm run migration:foundation`). Tests always use SQLite. Database selection lives in `backend/src/database/database-config.ts`. Schema changes go through explicit migrations and only after approval. Swagger is at `/api/docs`. Modules: auth, users, distributors, distributor-applications, organisations, builders, projects, societies, towers, flats, residential, hierarchy, devices, equipment-history, communication, complaints, maintenance, notices, staff, audit-logs, mail.
- **Auth:** shared JWT with scoped role assignments and an active-workspace `assignmentId`. Authorization is enforced in backend services and guards (`backend/src/common/`), never only by portal selection.
- **Frontend:** a single Flutter Web/Android app in `frontend/lib/` (`core/`, `providers/`, `screens/`, `widgets/`). Distributor, Organisation and Builder workspaces share `BusinessWorkspaceShell` and the business dashboard kit. Branding is resolved dynamically from the root network.
- **Local mail:** Mailpit (SMTP 1025, UI 8025).
- **Out of scope until explicitly approved:** TimescaleDB, IoT ingestion, real controls and deployment. (PostgreSQL support was approved by the owner on 2026-12-18; see DEVELOPER_SETUP.md "Using PostgreSQL".)

## Business hierarchy (owner-approved 2026-12-10)

SAARK Super Admin has exactly three branches (`*` = optional):

- **Distributor network:** Distributor → Organisation → Sub-organisation* → Builder → Sub-builder* → Society → Tower → Flat
- **Independent Organisation:** Organisation → Sub-organisation* → Builder → Sub-builder* → Society → Tower → Flat
- **Independent Builder:** Builder → Sub-builder* → Society → Tower → Flat

Rules:

- Projects and sub-entities are optional.
- A lead organisation or builder may have at most **5** direct children. There is only one sub-level: sub-entities cannot create further sub-entities.
- SAARK is never modelled as a distributor.
- Never invent parent entities. Preserve real relationships and history.
- Administrators access only their own scope and its permitted descendants.
- Society Heads are appointed by authorised administrators and limited to their assigned societies.
- Residents join an existing flat through the society code, email verification and pending Society Head approval. A flat can have multiple memberships.
- **Equipment authority:** only `super_admin` registers, configures, assigns, transfers, commissions or decommissions equipment. Every other role has read-only access and may report issues.
- **Branding:** everything inside a distributor network (screens and emails) shows only that distributor's branding, never SAARK's. Independent networks show SAARK branding. Manufacturer provenance stays SAARK in data and Super Admin views.

## Development restrictions

- Inspect the existing implementation first. Reuse services, endpoints and widgets, and do not create duplicate projects or parallel implementations.
- Never reset or delete the database or business records, reseed over real data, hardcode hierarchy IDs, overwrite passwords or roles, or discard user changes.
- Back up the database and get approval before any live migration or data mutation.
- Never fabricate telemetry or statistics. Never enable real controls. Keep "unassigned" distinct from "awaiting data".
- Audit important administrative actions and preserve historical records.
- Do not add dependencies without need. Do not scan `node_modules/`, `dist/`, `build/`, `.dart_tool/` or other generated directories.
- Never commit, push, checkout or switch branches without explicit approval.
- Work only on the requested task.
- **Never put passwords, credentials, activation/JWT tokens, verification codes or private resident information** (personal names, phone numbers, emails, flat occupancy) in documentation, commits, logs or summaries.

## Verification

Run these sequentially. A parallel run races `nest build` and loads incomplete `dist/` output. Backend test files also run one at a time (`--test-concurrency=1`) because the MQTT tests share one broker on port 1884.

```
cd backend   && npm.cmd run build && node --test --test-concurrency=1 test/*.test.cjs
cd frontend  && flutter analyze && flutter test && flutter build web
git diff --check
```

`flutter analyze` currently reports existing info/warning diagnostics. Only new errors are blocking. Report actual results, including failures, skips and anything you could not verify (for example, authenticated browser or Mailpit checks).

## End of every development task

Update all three, adding a dated checkpoint at the **top** of each (newest first), with no secrets:

1. **PROJECT_HANDOVER.md**: what changed, why, files touched, remaining limitations and what was deliberately not done.
2. **MASTER_CHECKLIST.md**: tick or untick the affected items, keeping the Implemented / Tested / Partial / Pending meanings.
3. **DEVELOPMENT_PROGRESS.md**: changes and exact verification results.
