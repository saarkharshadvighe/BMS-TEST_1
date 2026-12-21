# SAARK BMS master checklist

## Distributor activation link flow (2026-12-21)

- [x] Implemented + Tested: approval -> email link -> verify -> set password -> sign in (HTTP e2e; one-time link; wrong password refused).
- [ ] Pending: real Azure SMTP send test; production `FRONTEND_URL` check.

## Frontend .env backend selection (2026-12-21)

- [x] Implemented + Tested: `EnvironmentConfig` from `frontend/.env`; all HTTP and WebSocket calls use it; validation and production guard (unit tests; headless Chrome confirmed dev -> localhost:3000 and prod -> newbmsapi.saarkerp.cloud with requests blocked before leaving the browser).
- [ ] Pending: confirm the production web server serves `/assets/.env` before the next deployment.

## Resident module (2026-12-21)

- [x] Implemented + Tested: resident signup with society search + code, email verification, resend code, Society Head notification and decision emails (backend 13 new tests; frontend wizard tests).
- [x] Implemented + Tested: forgot/reset password (backend + frontend tests).
- [x] Implemented + Tested: resident shell, real water levels from `/residential/my-tanks` (field stripping and tower scope tested), coming-soon sections, issue reporting.
- [x] Implemented + Tested: Society Head "Residents Issues" (server filters, pages, status + response).
- [x] Implemented + Tested (scratch SQLite + local Postgres): ResidentModule migrations, idempotent.
- [x] Done 2026-12-21 (owner approved): full backup, then `ResidentModule1797800000000` applied on Supabase; row counts unchanged.
- [ ] Pending: find and merge the source of `BusinessLookupIndexes1797800000000` (already applied on Supabase, not in this repository).
- [ ] Pending: browser and Mailpit end-to-end check; "resend notification" button in approvals panel; WebSocket push for residents; attachments.

## bms-development-v4 UI pages (2026-12-21)

- [x] Implemented + Tested: v4 UI pages placed in the feature layout and merged with ours (flutter analyze 0 errors/warnings; flutter test 149/149; web build OK).
- [ ] Pending: backend APIs those pages call (join requests, change password, business onboarding/lifecycle, Head reset password, network, direct resident add) and their migrations, incl. Postgres versions for Supabase.
- [ ] Pending: browser check of the resident app and new business pages.

## Supabase SSL certificate verification (2026-12-19)

- [x] Implemented + Tested: optional `DB_SSL_CA_PATH`; verified connection to the company Supabase project with `rejectUnauthorized=true`.
- [ ] Pending: include `backend/certs/` in the Hostinger deployment.

## Repository structure (2026-12-19)

- [x] Implemented feature folders for Flutter, corresponding test locations and documentation groups. See [file map](docs/FOLDER_STRUCTURE.csv).
- [x] Tested all 64 Flutter cases, checked all 120 Dart files against the previous version and built the web release. No feature completion statuses changed.

## Devices / Device & Broker aligned with colleague branch (2026-12-19)

- [x] Implemented + Tested: devices drill-down UI, resident read-only society tank view, tank dashboard readOnlyMode, viewer society-wide device/tower access (backend 179/183 pass, 4 skipped; Flutter 64/64).
- [ ] Pending (owner decision): equipment edit/delete for non-Super-Admin roles vs. the Super-Admin-only equipment rule.
- [ ] Pending: browser and hardware check of the new device screens.

## Device communication engine merge (2026-12-19)

- [x] Implemented + Tested: colleague's communication engine (write commands, per-slave timing, RTU parser, verification, tank dashboard, register debug) merged on top of Supabase/Firebase work; backend 178/182 pass (4 skipped), Flutter 64/64.
- [x] Implemented + Tested (local Postgres): `DeviceCommunicationEngine1797700000000` migration; schema matches entities with 0 differences; device smoke 11/11.
- [x] Done 2026-12-19 (owner approved): migration applied on Supabase; schema diff vs entities 0; existing rows untouched.
- [ ] Pending: authenticated browser check of tank dashboard / register debug against real hardware (GATE A).

## Device controller IDs (2026-12-19)

- [x] Implemented + Tested: device registration accepts hardware controller IDs (e.g. `SE-…`) as well as MAC addresses; MQTT-breaking characters are rejected (`device-controller-id.test.cjs`).
- [ ] Pending: live registration against the real broker (GATE A).

## Supabase and pre-deployment hardening (2026-12-19)
- [x] Supabase Session Pooler identified (direct host is IPv6-only); `.env.example` documents the pooler format.
- [ ] Supabase migration and first Super Admin applied (blocked: pooler rejects the configured password).
- [x] No fictional seed hierarchy on production/PostgreSQL (opt-in `SEED_DEMO_HIERARCHY` on local SQLite only).
- [x] Strong `JWT_SECRET` enforced in production and on PostgreSQL.
- [x] Public organisation self-registration disabled when deployed unless explicitly allowed.
- [x] Rate limit on public login/registration/code/invitation endpoints.
- [x] Security headers, Swagger off in production, CORS refusal without 500, WebSocket origins follow CORS in production.
- [x] Public `GET /residential/societies` no longer exposes Society codes; towers/flats require a parent id.
- [x] Application status lookup returns 400 instead of 500.
- [x] Mass-assignment guard: bodies cannot set ids, audit fields, or (public application) status/remarks/scope.
- [x] `creation-workflow-e2e` no longer depends on a developer database.
- [ ] Major upgrades for remaining npm audit findings (NestJS 12, sqlite3 6).
- [ ] class-validator DTOs for untyped request bodies.

## PostgreSQL support (2026-12-18)
- [x] `DATABASE_URL` (postgres://) selects PostgreSQL; SQLite stays the default; tests always SQLite.
- [x] Postgres baseline migration (35 tables, 8 FKs); no schema drift on regenerate.
- [x] `varchar` IDs generated by the app, and `timestamptz` dates on Postgres (SQLite unchanged).
- [x] SQLite-to-Postgres copy script (dry run by default, backup first, single transaction, counts verified).
- [x] Case-insensitive search on both databases.
- [x] Verified on a throwaway Postgres: copy of a snapshot (179 rows, 2,528 cells identical), runtime checks, app boot.
- [ ] Apply the migration and data copy to the owner's real Postgres (needs `DATABASE_URL` saved and owner approval).
- [ ] Automated Postgres test run in the normal suite / CI.
- [ ] Postgres demo seed; `iot-stack`/docker-compose wiring (not started).

## Push-readiness fixes (2026-12-18)
- [x] `widget_test.dart` and `business_login_flow_test.dart` fixed; full Flutter suite 60/60.
- [x] Society code generated at Society creation (no restart needed).
- [x] `POST /admin/invitations` guarded with JWT and roles.
- [ ] Restore Super-Admin-only equipment create/update/delete lost in merge `38ab36d` (needs owner and hardware-developer decision; affects `gate-b` fixtures).
- [ ] Public `GET /residential/societies` exposes every Society code (owner decision; Google onboarding uses it).
- [ ] Remove or lock down legacy public `society-ops/public/*` resident sign-up.

## Backend editor diagnostic and flaky tests (2026-12-18)
- [x] Deprecated `baseUrl` removed from `backend/tsconfig.json` (VS Code error cleared).
- [x] Backend tests run serially; full suite 120 passed, 0 failed, 4 skipped.

## Push blockers resolved (2026-12-18)
- [x] `backend/saark_bms.sqlite.bak` untracked (still in older pushed history).
- [x] Default Super Admin password removed from source; seed reads `DEV_SUPERADMIN_PASSWORD`.
- [x] Personal sender-address fallback replaced with `no-reply@localhost`.

## Backend analysis and push-readiness check (2026-12-18)
- [x] Backend build, `tsc --noEmit` and scripts type check clean; two unused declarations removed.
- [x] Backend test suite: 120 passed, 0 failed, 4 skipped.
- [x] Remove the tracked `backend/saark_bms.sqlite.bak`, the default Super Admin password and the personal sender fallback (done 2026-12-18).
- [ ] `iot-stack/` not analysed.

## Frontend analyzer cleanup (2026-12-18)
- [x] Code-level `flutter analyze` diagnostics cleared (40 warnings/infos: unused elements, unnecessary casts, async `BuildContext`, deprecated `value`/`withOpacity`, braces, final fields, relative test imports).
- [ ] Migrate `package:flutter/material.dart` imports to `material_ui` (103 infos; new dependency, pending approval).
- [x] Fix pre-existing failing tests `widget_test.dart` and `business_login_flow_test.dart` (done 2026-12-18).

## Pre-push readiness audit (2026-12-16)
- [x] Fresh-clone reproduction in isolation (no owner database used); root causes confirmed (missing schema bootstrap, local-only accounts and demo data, undocumented environment and Mailpit, machine-specific test fixture).
- [x] `npm run db:init` safe initialiser (new databases only; Super Admin from environment variables); schema parity with the migrated database verified.
- [x] `npm run start:local`, complete `.env.example`, `DEVELOPER_SETUP.md` and README setup section.
- [x] Fresh-clone API workflow: distributor approval, organisation, sub-organisation, builder and sub-builder invitations, resend and revoke, Society Head, resident verification and approval (53/54 passed).
- [x] Fresh-clone UI logins (Super Admin, Distributor, Organisation, Builder) and demo-seed logins for every role.
- [x] `creation-workflow-e2e` test made portable (own fixtures); backend suite passes on a fresh clone (58 passed, 1 skipped).
- [x] Society code is generated only at backend start (new Societies cannot be looked up until restart); fixed 2026-12-18.
- [x] Remove the tracked `backend/saark_bms.sqlite.bak`, the default Super Admin password in `seed.service.ts`, and the personal sender fallback (done 2026-12-18; development-only JWT fallback kept, production requires `JWT_SECRET`).
- [ ] Society Head and Resident Flutter UI sign-in, and browser Mailpit click-through, not repeated in this audit.

## Distributor dashboard redesign — PDF pages 1-13 (2026-12-16)
- [x] Refined Distributor shell (sidebar and header per PDF pages 12-13), opt-in so the Organisation and Builder shells are unchanged.
- [x] Projects, Project Handover, Societies, Residents Directory redesigned and connected to live data (Batch 1).
- [x] Registered Equipment and Lifecycle History redesigned; equipment stays read-only for non-Super-Admin; no invented telemetry (Batch 2).
- [x] Users & Role Assignments, Administrator Invitations and Staff & Technicians redesigned; Invite Administrator requires a role and exact target; staff names are resolved (Batch 3).
- [x] Workspace Reports (counts agree with directories; unavailable states) and Activity & Audit Logs (read-only, secrets hidden) redesigned (Batch 4).
- [x] Live authenticated click-through of all 11 pages from the real sidebar at 1280, 1440 and 1920 px, with screenshots; Open Workspace → Society Operations Centre → Back verified live.
- [x] Tests: Flutter 52/52 (13 new redesign regressions), backend 58 passed/1 skipped, analyze 0 errors, web build and `git diff --check` passed.
- [ ] Mutating actions (handover accept, invitation send/resend/revoke, staff assign/revoke, Head appoint/replace) not exercised live; covered by existing backend tests and widget tests only.
- [ ] Mailpit delivery for invitations not re-verified in this task.
- [ ] Backend `/hierarchy/reports/summary` omits Builder-owned Societies (the frontend no longer relies on it for those counts); backend fix pending approval.

## Dashboard rendering root-cause checkpoint (2026-12-16)
- [x] Root cause evidenced: the :8080 `flutter run` dev server serves its last-reloaded snapshot (probe showed a mid-edit mix), not saved source or `build/web`.
- [x] Distributor *Towers & Flats* / *Residents* open full-page directories (Society-selection pop-up removed); Residents gains a Society filter.
- [x] Societies directory has an explicit **Open Workspace** action; Distributor *Manage Tower* opens the redesigned Towers & Flats page on that tower.
- [x] Fresh build served and content-verified at http://127.0.0.1:8090; Flutter 39/39, backend 58 passed/1 skipped, analyze 0 errors.
- [ ] Live authenticated click-through, Stitch comparison and screenshots: sign in at :8090 as a Distributor administrator, then Societies → Open Workspace → all four screens → Back to Distributor; Towers & Flats → Manage Tower; Residents → Society filter. Not performed (no browser automation).
- [ ] Hot-restart (`R`) or restart the :8080 dev server before using that port.
- [ ] Distributor-wide Projects, Project Handover, Societies, Towers & Flats and Residents directories, Registered Equipment and Lifecycle History have not been redesigned (no references supplied).

## 2026-12-15 - Shared Society workspace and lifecycle verification

- The Society Head login now opens the assigned Society ID in SocietyWorkspaceShell. Parent administrators enter via a society row. Distributor Towers & Flats and Residents also offer a society picker and retain the full directory option. Role labels and permissions come from the active workspace.
- Adjusted the four Society layouts to match the supplied desktop references, with a compact navigation drawer on narrow screens. Added scoped search, direct maintenance and notice forms, verified-request selection and confirmed membership revocation. Membership changes preserve other flats and roles.
- Resident registration now requires an SMTP transport and returns no verification code. Head activation resolves the issuer username to a user ID for appointment history. No schema changes. The local preview uses a temporary database snapshot, localhost SMTP on port 1025 and a separate frontend/build/preview output. From backend run npm run preview:local, then open http://localhost:3001/. This supersedes the port 3000 preview instructions below.
- Verification passed for 36 Flutter tests, 59 backend tests including the copy-only check, and both builds. From backend run node scripts/check-society-workflow.cjs after building to exercise login, Head history, both handover types, resident registration, approval, rejection, revocation, replacement activation and invalidation of former access. The script requires local demo fixtures and uses a disposable SQLite snapshot with an in-memory mail transport. External email delivery is unverified.

## 2026-12-15 - Distributor browser verification and local preview

- The existing 8080 tab served an older Flutter app even after a hard reload. Its login API was unreachable during the initial check. From backend, run npm run preview:local with Node 26 and Flutter installed to rebuild both parts and serve the preview at http://localhost:3000/ with a new temporary SQLite snapshot. Port 3000 must be free. Preview changes stay in the copy. The command prints its location.
- Fixed activation navigation, Builder routing, prefilled platform credentials, misleading sign-in labels and empty submission, mobile overflow, refresh, Society errors, tower resident totals, Builder directory counts, handover target selection and handover workspace checks. npm test now runs the Node tests after a backend build.
- Passed both builds, 29 Flutter tests and 59 backend tests including the isolated schema check. Browser verified demo Distributor login, refresh, restored session, logout, the main navigation, all four Society views, flat return, Replace Head cancellation and Organisation target selection. No real invitation, approval or ownership transfer was submitted. The latest Society screens open by selecting a society under Properties / Societies.
- Follow-up checks include pending resident decisions, actual email delivery, completed handovers and distinguishing same-name targets. Resident registration still includes a development verification code in its response. Keep testing local.

## Distributor Society workspace — four-screen UI checkpoint (2026-12-15)
- [x] Distributor-context Society workspace shell: real Society/parent/branding/user identity, Distributor View badge, Back to Distributor, role-gated navigation. Real Society Head shell unchanged.
- [x] Screen 1 Society Operations Centre: six scoped counts, Water Infrastructure (honest connectivity), Towers Portfolio, pending approvals, complaints/maintenance and notices panels.
- [x] Screen 2 Towers & Flats: dynamic tower selection, floor-grouped flat cards, Occupied/Vacant/Unknown per the approved-membership definition, selection kept after Flat Details.
- [x] Screen 3 Flat Details: approved memberships table, shared tower vs flat-assigned equipment, flat complaints and Society notices.
- [x] Screen 4 Head & Resident Approvals: Head lifecycle including pending replacement, history with actor names, searchable/filterable membership review using the existing approve/reject endpoints.
- [x] Additive backend fields (`pendingReplacement`, `appointedByName`/`revokedByName`, `residentTypes`) with 6 regression tests; scope enforcement unchanged.
- [x] Backend 47 passed/1 skipped; Flutter 21/21; analyze 0 errors; web build and diff check passed.
- [ ] Authenticated browser rendering and visual comparison against the Stitch references (needs a live session).
- [ ] Bundle Libre Franklin / Source Sans 3 / Source Code Pro font files (currently default-font fallback).
- [x] Fixed 2026-12-15 (final stabilization): Societies directory Appoint/Replace Head button, with role gating, duplicate-invitation blocking, confirmations and refresh; verification secrets removed from all membership responses through `toSafeMembership`; resident metrics now count distinct approved, verified memberships in the active scope, with memberships, occupied flats and pending approvals reported separately. Backend 56 passed/1 skipped, Flutter 25/25.
- [ ] Gate or remove `devVerificationCode` in the residential registration response (allows skipping email verification), pending a separate approved task.
- [ ] Existing Distributor Towers screen total can double-count a resident across towers (it sums per-tower distinct counts).
- [ ] Membership revocation endpoint (needed before a Revoke action can be offered on Flat Details).

## AI-assisted development setup checkpoint (2026-12-15)
- [x] Root CLAUDE.md created, holding permanent instructions, architecture, hierarchy, restrictions, verification commands and references to the authoritative documents.
- [x] AGENTS.md extended with the current stage, the end-of-task documentation rule and the no-secrets rule for Codex/Antigravity.
- [x] `design_references/` created with distributor, organisation, builder, society_head, tower_flat and resident folders.
- [x] Current stage recorded: complete Distributor functionality and approved UI before starting independent downstream roles.
- [ ] Approved Distributor design assets (Stitch HTML, screenshot, fonts, illustrations) still need to be added to `design_references/distributor/`.
- [x] Demo login password removed from README.md (2026-12-15). README now refers to the ignored local credentials reference.
- [ ] The same demo value is still hardcoded in three source files (Swagger example, initial seed, login form prefill) and in commits `f0a778d` and `46f277d`. Code and history were left unchanged on owner instruction; remediation needs a separate approved task.
- [x] No application code, database, dependencies or existing Git changes were modified. Nothing was committed or pushed.

## Phase 4 Distributor functional-gap closure checkpoint (2026-12-15)
- [x] Distributor source-failure metrics, safe activity rendering, equipment issue action, search destinations and Project Handover navigation corrected.
- [x] Sub-builder handover acceptance, Builder-owned equipment detail/registration scope and Administrator resident exclusion corrected server-side.
- [x] Consolidated [Phase 5 Distributor manual testing checklist](./docs/PHASE_5_DISTRIBUTOR_MANUAL_TESTING_CHECKLIST.md) prepared; authenticated browser/Mailpit execution remains pending.
- [x] No database reset, unapproved migration, commit or push performed.

## Phase 3 property and residential management checkpoint (2026-12-15)
- [x] Society creation/editing under Organisation/Sub-organisation and Builder/Sub-builder uses locked parent context and dedicated full-page forms.
- [x] Society Head pending invitation management, replacement/revocation lifecycle, activation scope and appointment history are connected and server-authorized.
- [x] Tower creation/editing, Society parent retention, floor/flat generation, duplicate protection and Tower/Flat detail navigation are connected.
- [x] Resident approval actions, Society-scoped resident counts, approved resident/equipment Flat details and read-only equipment boundaries are covered.
- [x] Backend build/tests, Flutter tests/web build and diff validation passed. Flutter analyze has no compile errors; existing diagnostics remain. Browser/Mailpit verification remains pending.

## Phase 2 invitation-only distributor onboarding checkpoint (2026-12-15)
- [x] Distributor-managed public business applications disabled for the current release with HTTP 410 responses; historical application implementation and records retained for Super Admin use.
- [x] Distributor-facing Business Applications navigation, dashboard count/action and approval/rejection UI removed without changing SAARK-level Distributor approval.
- [x] Organisation/Builder administrator invitations use full-page forms, duplicate pending invites are rejected, and Distributor plus Organisation/Builder/Builder scope is persisted and authorized server-side.
- [x] Invitation activation requires a 12-character password and role-specific terms; existing independent onboarding, Society Head, resident and admin invitation paths remain connected.
- [x] Backend build/tests, Flutter tests/web build and diff validation passed; authenticated browser/Mailpit verification remains pending.

## Phase 7 integration checkpoint (2026-12-14)
- [x] Global Search result navigation connected to authorized Distributor directories/hierarchy context.
- [x] Distributor Staff network-wide listing and Audit search integration verified by focused Flutter tests.
- [x] Sequential backend build/tests and Flutter tests/web build passed; no database reset, migration, commit or push performed.
- [ ] Authenticated browser/Mailpit activation matrix remains pending; live telemetry, notifications, project-property relationships and full reporting/export remain documented limitations.

Status meanings: **Implemented** = code exists; **Tested** = verified by an automated or isolated runtime check; **Partial** = some workflow exists but gaps remain; **Pending** = not in scope or not verified.

## Platform and business administration

- [x] Controlled Builder/Society foundation migration — Isolated-copy test, live backup, repeatability, integrity and foreign-key checks passed.
- [x] Builder/Sub-builder backend scope foundation — Roles, assignment validation, Builder-owned Societies, invitations/activation and Distributor-targeted Builder application approval implemented.
- [ ] Builder/Sub-builder complete workflow and browser verification — UI creation, all self-application variants, Mailpit click-through, screenshots and responsive QA remain pending.

- [x] Development demo data seed — Implemented and executed transactionally with marked, repeat-safe rows; backup, integrity, counts and Distributor scope smoke checks passed. Builder/Society direct relationship and unsupported account roles remain documented limitations.
- [x] Development demo cleanup safety — Validated against a temporary database copy; live demo data was not removed.

- [x] Super Admin authentication and active platform workspace — Implemented, Tested by existing regression suites.
- [x] Distributor registration, approval, activation and login — Implemented; existing regression coverage and Mailpit flow available.
- [x] Distributor branding settings and descendant branding service — Implemented, Tested in focused branding/isolation suites.
- [x] Independent Organisation registration and Organisation Admin login — Implemented, Tested in isolated end-to-end smoke test.
- [x] Distributor-managed Organisation administrator invitation and activation — Implemented, Tested through isolated Mailpit smoke test.
- [x] Sub-organisation maximum five and one-level restriction — Implemented, Tested in Phase 3A tests.
- [x] Active workspace, role and descendant isolation — Implemented, Tested in active-workspace, distributor, organisation and residential suites.
- [x] Distributor, Organisation and Builder dashboard UI shells — Implemented using shared `BusinessWorkspaceShell` and dynamic branding; Flutter web compilation passed. Workspace identity header, readable role labels, relationship breadcrumbs, sub-level detection and honest sub-level restrictions added 2026-12-12.
- [x] Distributor → Organisations Directory → selected Organisation workspace — Implemented and wired with selected Organisation ID; browser verification pending.
- [x] Distributor/Organisation → Builders Directory → selected Builder workspace — Implemented with scoped list, Add Builder form and selected project filtering; browser verification pending.
- [ ] Organisation dashboard navigation and complete management workflows — Partial; reusable shell/overview and sub-org navigation implemented, detailed forms and Invitations/Builder workflows remain.
- [ ] Builder and sub-builder implementation — Partial; Builder directory, creation and shell exist, while sub-builders and complete Builder workflows remain pending.
- [ ] Projects end-to-end workflow — Partial; scoped backend/list support exists, full business workflow pending.

## Residential and society administration

- [x] Society, tower, flat and resident membership foundations — Implemented, Tested in focused backend suites.
- [x] Society Head invitation, approval and scoped workspace — Implemented, Tested in isolation suites.
- [x] Residential registration, verification, approval and flat-scoped access — Implemented, Tested in focused suites.
- [ ] Household/member policy and legacy flat reconciliation — Partial; policy and historical data review remain.
- [ ] Final Society Head and Residential browser regression — Pending manual browser testing.

## Operations and equipment

- [x] Device/entity foundation and scoped reads — Partial; access scoping is implemented and tested.
- [ ] Equipment ownership, installation and transfer history — Partial/Pending end-to-end verification.
- [ ] Infrastructure dashboard and equipment lifecycle — Partial.
- [ ] Hardware communication integration, telemetry and safe controls — Pending; do not fabricate telemetry or controls.
- [ ] Operations staff/technician roles and workflows — Pending.
- [ ] Complaints and escalation lifecycle — Partial; scoped resident/admin paths exist, full workflow pending.

## Data, security and delivery

- [x] SQLite integrity and foreign-key checks — Tested; current live database and isolated copies pass.
- [x] TypeORM compatibility verification — Tested; current live schema has zero pending DDL and no rebuild/drop operation is required.
- [x] Central audit logging for significant administrative changes — Implemented; coverage is still expanding.
- [ ] Production migration strategy and PostgreSQL/TimescaleDB work — Pending and out of current scope.
- [ ] Complete automated regression and browser matrix — Partial; backend suites pass, final UI matrix pending.
- [ ] Final responsive UI, accessibility and visual QA — Pending; focused analysis has no errors, but authenticated browser visual/navigation verification and screenshots were not completed because the existing 8080 process exposed no authenticated dashboard session.
- [ ] Deployment, monitoring, backup/restore and operational runbooks — Pending.

## Final release gate

### Master task continuation checkpoint 9 (2026-12-12)

- [x] Global hierarchy search now includes scoped Builders, Sub-builders and Projects.
- [x] Maintenance worker scoping resolves the Society StaffAssignment by authenticated user.
- [x] Backend build and regression suite pass: 35 passed, 1 intentionally skipped.
- [x] Flutter web build regenerated successfully for static verification on port 8081.
- [ ] Authenticated browser workflows, screenshots, Mailpit activation and responsive visual QA remain unverified.
- [ ] Maintenance assignment controls and dedicated equipment-history UI remain thinner than the backend APIs.

### Master task continuation checkpoint 10 (2026-12-12)

- [x] Maintenance UI now loads actual Society-scoped Staff/Technician records and supports task creation, assignment, progress updates and verification.
- [x] Equipment lifecycle history screen added and connected to secured APIs.
- [x] Society notice management supports administrator publishing and published-only resident retrieval.
- [x] Staff portal login regression passed with Society-scoped technician workspace claims.
- [x] Demo counts audited: 7 distributors, 18 organisations, 7 sub-organisations, 21 builders, 9 sub-builders, 17 societies, 32 towers, 640 flats, 103 memberships, 10 projects, 15 staff assignments, 15 maintenance tasks/assignments, 15 notices, 17 complaints, 31 devices, 30 lifecycle records, 22 invitations and 150 audit records.
- [x] Full Flutter suite still contains the pre-existing broken `test/app/widget_test.dart`; focused workspace/branding tests pass. (Fixed 2026-12-18; full suite 60/60.)
- [ ] Authenticated browser screenshots and Mailpit click-through remain unavailable.

### Master task continuation checkpoint 11 (2026-12-12)

- [x] Repeat-safe showcase seeding includes Pending and Completed Project Handover requests with history, all five complaint stages, and Open/Assigned/Completed/Verified maintenance examples.
- [x] Demo invitations include Accepted, Expired and Revoked examples alongside Pending and Legacy Unknown records.
- [x] Obsolete Flutter widget test replaced; complete Flutter test suite passes 5/5.
- [x] Backend build/tests and Flutter web build pass. No telemetry or schema migration was added.

## Master task continuation checkpoint 4 (2026-12-12)

- [x] Invitation lifecycle migration prepared, isolated-tested, and applied live after explicit approval and a timestamped backup; integrity, foreign keys and repeat execution passed.
- [x] People & Access scoped invitation list/resend/revoke UI and APIs implemented; legacy direct-password form is no longer the primary administrator action.
- [x] Society Head status, revoke and replacement endpoints implemented; browser verification pending.
- [x] Complaint status validation and authorized Society assignment checks implemented.
- [ ] Staff/Technician onboarding — blocked by missing approved role and assignment schema.
- [ ] Reports, complete hierarchy search/audit coverage and authenticated browser regression — partial/unverified.
- [ ] Project Handover — secure contract documented for approval; ownership-changing operation not implemented.

### Master task continuation checkpoint 5 (2026-12-12)

- [x] InvitationState migration applied to the live SQLite database after approved backup; existing rows remain conservatively classified as Legacy Unknown where `used_at` was ambiguous.
- [x] Combined Staff/Technician and Project Handover foundation migration prepared and tested on an isolated copy only; live application remains pending approval.
- [x] Direct-password administrator entry points now route to secure Invitations; contextual legacy form is unreachable pending cleanup/refactor.
- [ ] Staff/Technician workflow, complaint assignment UI, reports, global backend search, and authenticated browser regression remain incomplete or blocked by the unapproved foundation schema/browser session.

### Master task continuation checkpoint 6 (2026-12-12)

- [x] Fresh backup created; combined Staff/Handover migration applied live; row counts preserved, integrity passed, foreign-key check returned 0, and repeat migration applied 0 migrations.
- [x] Staff/Technician roles, scoped staff assignments, assignment/revocation APIs, staff portal validation and complaint Society isolation implemented.
- [x] Complaint verification now requires Resolved state and authorized administrator permission.
- [x] Project Handover request, exact target acceptance, transactional ownership update, idempotency, history and audit logging implemented.
- [x] Society Head replacement/revocation controls added to the Society directory UI.
- [x] Scoped hierarchy search, summary reports and entity/Organisation audit filters added.
- [x] Demo seed enriched repeat-safely with 15 Society-scoped Staff/Technician accounts and assignments.
- [ ] Staff invitation scope remains incomplete because the existing invitations table has no societyId field; an additional migration is required for secure Society-scoped invitations.
- [ ] Authenticated browser verification remains blocked by the shared page's refused DWDS WebSocket.

### Master task continuation checkpoint 7 (2026-12-12)

- [x] Audited remaining schema requirements together: invitation Society scope, maintenance tasks, assignments, progress, completion/verification, Society Head appointment history, Society notices, and equipment lifecycle history.
- [x] Prepared combined migration `1710000004000-OperationsAndInvitationScopeFoundation` and tested it on an isolated copy; integrity, foreign keys and repeatability passed. It is not registered or applied live.
- [x] Added frontend Staff, Reports, Global Search and Project Handover screens and connected them to scoped backend APIs; replaced Operations/Reports placeholder states in Distributor, Organisation and Builder shells.
- [x] Added targeted workflow tests: 4 new tests pass on the isolated proposed-migration copy; full backend suite now reports 32 passed and 1 intentionally skipped without the isolated-copy environment variable.
- [x] Compiled Flutter web build loads through a static local HTTP server on port 8081; the development-server DWDS WebSocket is not required by that build.
- [ ] Remaining migration approval is required before live invitation Society scope, maintenance, notices, appointment-history and equipment-history tables are applied.
- [ ] Authenticated browser actions, screenshots and full responsive QA remain unverified.

### Master task continuation checkpoint 8 (2026-12-12)

- [x] Approved migration `1710000004000` registered and applied live after fresh backup; existing counts preserved, integrity and foreign keys passed, repeat migration was a no-op.
- [x] Society-scoped Staff/Technician invitations now carry `societyId`, support secure activation and staff portal login.
- [x] Maintenance task backend supports creation, Society-scoped assignment, progress history, completion and administrator verification.
- [x] Society Head appointment history, Society notices, and equipment lifecycle history persistence/API foundations implemented.
- [x] Demo seed now repeat-safely includes 10 projects, 15 maintenance tasks/assignments, 15 notices, 30 equipment lifecycle records, 17 complaints, 22 invitations and 150 audit records.
- [x] Targeted workflow tests expanded to Staff, complaints, Project Handover, maintenance, notices and equipment authorization.
- [ ] Full authenticated browser actions and screenshots remain unverified; compiled static build and backend API connectivity were verified.

## Master task continuation checkpoint 3 (2026-12-12)

- [x] Scoped administrator invitation management foundation — role/scope-checked list, resend and token invalidation endpoints plus Organisation/Builder invitation UI.
- [ ] Full Society Head replacement/revocation UI and explicit invitation status history — pending; current schema uses `usedAt` for consumed and revoked tokens, so an explicit status field would require migration approval.

## Master task continuation checkpoint (2026-12-12)

- [x] Organisation/Sub-organisation backend isolation and overview statistics — existing scoped APIs retained and regression-tested; selected workspace UI wiring remains browser-unverified.
- [x] Sub-organisation and Sub-builder creation restrictions — five-child and one-level rules enforced; nested Sub-builder API regression added and passed.
- [x] Resident count reconciliation foundation — Tower and Flat counts now use approved, email-verified memberships and distinct occupied flats; Society list exposes scoped resident/flat counts.
- [x] Society Head appointment safeguards — duplicate active/pending appointments rejected; scoped head-status endpoint added.
- [ ] People & Access invitation UI, replacement/revoke lifecycle, onboarding matrix, Projects/Handover, Staff Operations, reports and authenticated browser regression — remain partial or unverified.
- [x] Basic scoped Project directory and creation — wired to selected Organisation/Builder IDs; Project Handover and edit/delete lifecycle remain pending.

## Workspace navigation bug-fix status (2026-12-12)

- [x] Selected Organisation/Sub-organisation and Builder/Sub-builder directory filtering, child limits and workspace navigation implemented.
- [x] Selected Society → Tower → Flat navigation and Society-scoped resident/device/complaint/activity requests implemented.
- [x] Backend build and CommonJS regression suite: 28/28 passed; focused Flutter tests: 4/4 passed; Flutter web build passed.
- [ ] Authenticated browser matrix, screenshots, responsive overflow verification and Mailpit click-through remain pending because the shared browser page had no readable authenticated session.

- [ ] Super Admin, Distributor, Organisation, Society Head and Residential browser flows tested with isolated accounts.
- [ ] Distributor branding verified in customer workspaces and emails; SAARK branding verified in independent networks.
- [ ] Cross-network reads and mutations rejected for every entity endpoint.
- [ ] Equipment provenance and hardware integration signed off by the responsible owner.
- [ ] Final UI testing complete and release approval recorded.
## Phase 1 stabilization checkpoint (2026-12-15)

- [x] Explicit child classification, parent retention, one-level depth and five-child limits are enforced for Organisation and Builder creation.
- [x] Organisation-admin direct-child scoping is reconciled across Builders, Projects, Towers and Equipment reads.
- [x] Society Head status/resend handling excludes revoked invitations and preserves Society scope.
- [x] Organisation overview exposes parent identity for correct Sub-organisation dashboard behavior.
- [x] Backend build/tests: 38 passed, 1 intentional skip; Flutter tests: 12/12; web build passed; no compile errors.
- [ ] Authenticated browser, Mailpit delivery/activation and live mutation click-through remain pending manual verification.
