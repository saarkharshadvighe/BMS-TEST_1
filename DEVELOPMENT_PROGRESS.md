# SAARK BMS — Development Progress

## Distributor activation flow verified (2026-12-21)

- Added `test/distributor-activation-e2e.test.cjs`; distributor approval email wording 24 hours -> 7 days (matches the invitation lifetime).
- Verification: `npm run build` clean; backend 197 tests, 193 passed, 0 failed, 4 skipped (separate engine lock path). Real SMTP not tested.

## Frontend .env backend selection (2026-12-21)

- Added `flutter_dotenv` ^6.0.2, `EnvironmentConfig`, `.env`/`.env.example`, test-wide dev configuration, 6 config tests; switched `ApiClient` and `RealtimeService` to it; removed `AppConstants.apiBaseUrl`.
- Verification: `flutter pub get` OK; `flutter analyze` 0 errors, 0 warnings (148 info); `flutter test` 147/147; `flutter build web` passed (no `192.168.1.16` in `main.dart.js`; `assets/.env` present); headless Chrome on the built app with all non-local requests blocked: `IS_PRODUCTION=false` -> `http://localhost:3000/invitations/verify`, `IS_PRODUCTION=true` -> `https://newbmsapi.saarkerp.cloud/invitations/verify`, invalid production LAN URL -> configuration error and no backend call. WebSocket URL checked by unit test only (no signed-in browser session). Live API responses not tested.

## Resident module (2026-12-21)

- Backend: new `password-reset.service.ts`, `password-reset-code.entity.ts`, resident and complaint DTOs, both ResidentModule migrations; changes in residential, auth, complaints, devices, mail and the public rate-limit guard. Two existing tests updated for the new rules (`auth-login-regression` provides the reset service; `society-residential-isolation` sends a title and resident category). New `test/resident-module.test.cjs` (13 tests).
- Frontend: new `resident_api.dart`, resident pages, `forgot_password_screen.dart`, `residents_issues_screen.dart`; rewritten shell and join wizard; login screen messages; Google onboarding asks for the society code. Tests: rewritten `resident_app_test.dart` and `society_code_join_test.dart`, new `residents_issues_screen_test.dart`, resident cases in `final_onboarding_rules_test.dart` updated from the demo home to the new shell.
- Verification: `npm run build` clean; backend 196 tests, 192 passed, 0 failed, 4 skipped (`--test-concurrency=1`, with a separate `SINGLE_ENGINE_LOCK_PATH` because a local backend was running); SQLite migration applied on scratch copies, second run applied 0; Postgres: all migrations on a fresh local embedded Postgres, second run "No migrations are pending", entity round trip OK; `flutter analyze` 0 errors, 0 warnings (148 info); `flutter test` 141/141 (was 149: obsolete demo-data resident tests removed, new ones added); `flutter build web` passed; `git diff --check` clean. Supabase (owner approved, same day): full `pg_dump` (PostgreSQL 17 client, certificate-verified TLS, 37 tables of data) taken first; `pg:migration:run` applied `ResidentModule1797800000000` and committed; columns, table and both indexes present; row counts before/after identical apart from the new empty table and the migration record. Not run: browser, Mailpit.

## bms-development-v4 UI merge (2026-12-21)

- 33 files added (25 lib, 8 tests) and 46 merged into the feature layout; 9 conflict hunks in 6 files resolved (ours kept on clash); 45 now-unused imports removed with `dart fix --code=unused_import`; `Firebase.apps` guard added to email login; 3 packages added.
- Verification: `flutter analyze` 0 errors, 0 warnings (145 info, was 105); `flutter test` 149/149 (was 64; new resident, onboarding, lifecycle, join tests included); `flutter build web` passed; `git diff --check` clean. Backend untouched and not rerun. Not verified in a browser; pages needing the missing backend APIs were not exercised end to end.

## Supabase SSL certificate verification (2026-12-19)

- Added `DB_SSL_CA_PATH` support in `postgres-config.ts` and documented it in `backend/.env.example`.
- Verification: `npm run build` clean; live check against the company Supabase pooler: with the CA, connected with full verification (PostgreSQL 17.12, 37 tables, read-only query); without the CA, correctly refused (`SELF_SIGNED_CERT_IN_CHAIN`). Backend 183 tests, 179 passed, 0 failed, 4 skipped; `git diff --check` clean. Flutter untouched, not rerun.

## Flutter and documentation reorganization (2026-12-19)

- Moved 102 library files, 16 Flutter tests and 8 documents. Added the [repository guide](docs/FOLDER_STRUCTURE.md) and [file map](docs/FOLDER_STRUCTURE.csv). Root tracking documents stay in place.
- Compared 120 Dart files to commit `1beddaf`. Only 364 local import and export paths changed. All mapped destinations were checked.
- `flutter test --no-pub` passed 64/64 before and after. `dart analyze lib test` showed no errors or warnings. Informational diagnostics fell from 113 to 105 as eight relative test imports were corrected. `flutter build web --no-pub --no-wasm-dry-run` passed. Backend and IoT sources were unchanged and their suites were not run.

## Devices / Device & Broker aligned with colleague branch @1b1ecda (2026-12-19)

- Took his `devices_screen.dart` (plus workspace-scope params, overflow fix, "—" for missing MAC, workspace-role read-only check) and `controller_tank_dashboard.dart`; 3-way merged his viewer-scope changes into `devices.service.ts` and `towers.service.ts`. Updated `society-residential-isolation.test.cjs` (society-wide resident rule, cross-society still rejected, +1 test) and replaced the Distributor equipment widget test with a drill-down test.
- Verification: `npm run build` clean; backend 183 tests, 179 passed, 0 failed, 4 skipped (one earlier full run had a timing flake in gate-a-db-authz, 3/3 passes alone and passed in the rerun); `flutter analyze` 0 errors/warnings (113 info); `flutter test` 64/64; `flutter build web` passed; `git diff --check` clean. Not verified in the browser or with hardware.

## Device communication engine merged (2026-12-19)

- Merged `origin/saark-bms-production-ready` device/tank/broker changes into the working tree (56 files taken whole, 18 three-way merged, deployment files skipped); added Postgres migration `1797700000000-DeviceCommunicationEngine`; registered `WriteCommand` in `entities.ts`; extended `scripts/migrate.ts` and `migration-runner.ts`; fixed one merged-code analyzer error in `broker_settings_screen.dart`.
- Verification: `npm run build` clean; backend suite 182 tests, 178 passed, 0 failed, 4 skipped (`--test-concurrency=1`); local embedded Postgres 16: both migrations applied, TypeORM schema diff 0, merged-device smoke 11/11 (controller ID, effectiveTiming, timing columns, write-command history, communication status); `flutter analyze` 0 errors/warnings (113 info); `flutter test` 64/64; `flutter build web` passed; `git diff --check` clean. Supabase (owner approved, later the same day): `pg:migration:run` applied `DeviceCommunicationEngine1797700000000` and committed; schema diff 0; existing rows unchanged. Not verified in the browser or with hardware.

## Device controller IDs accepted (2026-12-19)

- Relaxed the MAC-only check in `DevicesService` to also accept controller IDs; added a Topic Device ID check; validation also runs on update.
- Verification: `npm run build` clean; new test 3/3 passed; full backend suite 127 tests, 123 passed, 0 failed, 4 skipped (`--test-concurrency=1`). Frontend unchanged (its label already says "MAC Address / Controller ID"). Not verified in the browser.

## Supabase connection and pre-deployment hardening (2026-12-19)
- Firebase-optional accounts: without Firebase credentials, invitation activation and `withIdentity` account creation (users, staff, resident registration) now create backend-password-only accounts (`firebaseUid` null) instead of failing; the frontend falls back from Firebase email sign-in to `/auth/login` on provider-disabled/unknown-account codes. Verified: e2e with no credentials (application, approve, emailed token, activate, email login, wrong password 401, token reuse 400) passed; backend suite 124 tests, 120 passed, 0 failed, 4 skipped; Flutter tests 60/60.
- Startup resilience follow-up: a transient `ECONNRESET` from the Supabase pooler during `SeedService` aborted startup. Seeding now retries transient connection errors (3 retries, backoff) and still fails fast on other errors; the Postgres pool uses TCP keep-alive and recycles idle clients after 30 s (`DB_IDLE_TIMEOUT_MS`). Verified: simulated drop recovers; real start on Supabase serves 200/401 as expected; full suite 124 tests, 119 passed, 1 failed (gate-c-reliability GC-OPEN-02, timing), 4 skipped; that file rerun alone passed 6/6 twice.
- Follow-up verification: `npm run build` passed; startup with the direct Supabase host, an empty SQLite file, and a wrong pooler password each printed the matching explanation and exited 1; normal SQLite start served `/realtime/live` 200. Frontend after the Firebase config change: analyze clean on the file, `flutter test` 60/60.
- Changes: see the PROJECT_HANDOVER.md checkpoint of the same date.
- Verification:
  - `npm run build`: passed.
  - `node --test --test-concurrency=1 test/*.test.cjs` (SQLite): 124 tests, 119 passed, 1 failed, 4 skipped. The failure was `auth-login-regression` hitting the new rate limit (429); after disabling the limit in that test, it and `creation-workflow-e2e` passed (3/3). The two `creation-workflow-e2e` tests that failed before this task (missing developer database) now pass.
  - Throwaway local PostgreSQL 16 (embedded, temp folder): `pg:migration:run` applied the baseline; backend booted on PostgreSQL; end-to-end smoke 29/29 after correcting one test input: Super Admin bootstrap login, no seeded demo data, distributor/organisation/society/tower/flat/bulk-flat/device create, updates, 404 on malformed id, hierarchy tree/stats, audit logs, equipment history, body-id overwrite blocked, public application field whitelist, society code hidden, parent ids required, code lookup, 400 status lookup, org self-registration 403, security headers, CORS refusal, rate limit 429 after 10 attempts.
  - Supabase: direct host has only an AAAA record (unreachable here); eu-west-1 Session Pooler recognises the project but rejects the configured password. Nothing applied to Supabase.
  - `flutter analyze`: 0 errors, 0 warnings, 103 info (unchanged). `flutter test`: 60/60. `flutter build web`: passed.
  - `npm audit --omit=dev`: 24 remaining (1 critical, 9 high); all need major upgrades.
  - Not performed: authenticated browser and Mailpit checks; anything on the owner's Supabase.

## PostgreSQL support (2026-12-18)
- Added database selection (`database-config.ts`), Postgres options with central metadata adjustments (`postgres-config.ts`), a shared entity list, a generated Postgres baseline migration, the `pg:*` npm scripts, and the SQLite-to-Postgres copy script. Search is now case-insensitive on both databases, and SQLite-only scripts are guarded. Added the `pg` dependency.
- Verification:
  - `npm run build`: passed. `tsc` over `src` and `scripts`: 0 errors.
  - Throwaway Postgres (PGlite, temp folder):
    - Baseline migration generated and applied. A second `migration:generate` found no changes. The CLI refuses without a Postgres `DATABASE_URL`.
    - Copy dry run on a read-only snapshot of the dev SQLite: passed (no drift, no orphans).
    - `--execute`: 179 rows across 35 tables, counts verified. A re-run refused a non-empty target. A cell-by-cell comparison of 2,528 cells found 0 mismatches.
    - Runtime checks 8/8: IDs generated via save, insert and query-builder insert; case-insensitive search; `COUNT(DISTINCT)` raw select; non-UUID ID lookup returns null; legacy non-UUID role IDs preserved; timestamp round-trip.
    - Backend booted on Postgres. `/api/docs` returned 200, a public query endpoint returned the copied data, and a protected route without a token returned 401. No query errors in the log.
  - `node --test --test-concurrency=1 test/*.test.cjs` (SQLite):
    - First run: 119 passed, 1 failed. `distributor-branding` regex-parsed `app.module.ts` imports, and the fix makes it use `APP_ENTITIES`.
    - Rerun: 124 tests, 120 passed, 0 failed, 4 skipped (297 s).
  - `git diff --check`: passed.
  - Not performed: anything against the owner's real Postgres. Flutter checks were not rerun (no frontend change). No authenticated browser or Mailpit checks. No commit or push.

## Push-readiness fixes (2026-12-18)
- Fixed `frontend/test/app/widget_test.dart` (missing `BrandingProvider`) and `frontend/test/features/auth/business_login_flow_test.dart` (taps the new "Explore … Portals" link before choosing Distributor).
- `SocietiesService.create` now assigns a unique `SOC-XXXXXX` Society code. `POST /admin/invitations` now has `JwtAuthGuard` + `RolesGuard`.
- Verification:
  - `npm run build`: passed.
  - `node --test --test-concurrency=1 test/*.test.cjs`: 124 tests, 120 passed, 0 failed, 4 skipped (296 s).
  - `flutter analyze`: 0 errors, 103 infos (existing `material.dart` deprecation).
  - `flutter test`: 60 passed, 0 failed.
  - `flutter build web`: passed.
  - `git diff --check`: passed.
  - Not performed: authenticated browser and Mailpit checks. No commit or push.

## Backend editor diagnostic and flaky tests (2026-12-18)
- Removed unused, deprecated `baseUrl` from `backend/tsconfig.json`; backend test command now `node --test --test-concurrency=1 test/*.test.cjs` (shared MQTT broker on port 1884).
- Verification:
  - `npm run build`: passed. `tsc --noEmit`: 0 errors. `backend/scripts/*.ts` type check: 0 errors.
  - Parallel run (old command): 119 passed, 1 failed (`gate-d-realtime-security` GC-PENDING-02), 4 skipped; that file passed 3/3 alone.
  - Serial run (new command): 124 tests, 120 passed, 0 failed, 4 skipped (253 s).
  - VS Code Problems panel: no backend diagnostics.
  - `git diff --check`: passed. No commit or push.

## Push blockers resolved (2026-12-18)
- Untracked `backend/saark_bms.sqlite.bak`; seed Super Admin password now from `DEV_SUPERADMIN_PASSWORD`; sender fallback `no-reply@localhost`; old default password removed from Swagger example, `run.bat` and one report.
- Verification:
  - `npm run build`: passed. `tsc --noEmit`: 0 errors.
  - `node --test test/*.test.cjs`: 124 tests, 119 passed, 1 failed, 4 skipped. The failure was `gate-c-reliability` GC-OPEN-02/03 (`waitFor timed out after 1500ms`); it passed in the previous full run and 3/3 times when rerun alone (timing flake, unrelated code).
  - Repository scan: no tracked databases, `.env`, keys or service-account files; no hard-coded passwords left in source.
  - `git diff --check`: passed. No commit or push.

## Backend analysis and push-readiness check (2026-12-18)
- Removed one unused import and one unused variable in the backend.
- Verification:
  - `npm run build`: passed. `tsc --noEmit`: 0 errors. `backend/scripts/*.ts` type check: 0 errors.
  - `node --test test/*.test.cjs`: 124 tests, 120 passed, 0 failed, 4 skipped (73 s).
  - Tracked-file scan: `backend/saark_bms.sqlite.bak` is still tracked; no `.env`, keys or service-account files tracked.
  - `git diff --check`: passed. No commit or push.

## Frontend analyzer cleanup (2026-12-18)
- Cleared all code-level analyzer diagnostics in `frontend/` (dead code removal, `mounted` guards, `initialValue`, `withValues`, casts, braces, final fields, package imports). No dependency changes.
- Verification (Flutter 3.50.1):
  - `flutter analyze`: 0 errors, 0 warnings; 103 infos, all the `material.dart` to `material_ui` deprecation (was 143 issues).
  - `flutter test`: 58 passed, 2 failed (`widget_test.dart`, `business_login_flow_test.dart`); both fail the same way on a clean HEAD worktree.
  - `flutter build web`: passed.
  - `git diff --check`: passed.
  - Backend not touched or rebuilt. No commit or push.

## Pre-push readiness audit (2026-12-16)
- Reproduced a fresh clone in the scratchpad (tracked and unignored files only, `npm ci`, own database, port 3101) and confirmed it crashed with "no such table": the working tree uses `synchronize: false` and has no base-schema step.
- Added `backend/scripts/init-dev-db.ts` (`npm run db:init`, guarded), `npm run start:local`, a full `.env.example`, `DEVELOPER_SETUP.md` and README setup updates. Made `creation-workflow-e2e.test.cjs` self-contained. Redacted a personal email address in PROJECT_HANDOVER.md.
- Fresh-clone results:
  - Schema parity: 0 differences across 31 tables.
  - API workflow: 53/54 checks passed (the failure is the existing Society-code-at-startup bug).
  - Demo-seed logins: all 9 role groups passed.
  - Flutter UI logins: 4/4 passed.
  - Backend tests: 56 passed, 2 failed before `db:init`; 57 passed, 1 failed after `db:init` and before the test fix; 58 passed, 1 skipped after.
- Owner's repository:
  - Backend: build passed; tests 58 passed, 1 skipped.
  - Frontend: `flutter analyze` 0 errors (131 issues); `flutter test` 52/52; `flutter build web` passed.
  - Repository: `git diff --check` passed.
  - No commit or push.

## Distributor dashboard redesign — PDF pages 1-13 (2026-12-16)
- Redesigned the eleven Distributor pages in place, so the existing sidebar routes render the new widgets. Added an opt-in refined `BusinessWorkspaceShell` used only by `DistributorShell`, and the shared kit `directory_page_kit.dart`.
- Behaviour fixes:
  - Accurate project owner classification.
  - Handover Accept mirrors backend authority.
  - Resident total is the distinct approved and verified count.
  - Add Resident follows the real join flow.
  - Invite Administrator requires a role and target.
  - Staff and audit names are resolved.
  - Report counts are sourced from the directories, with unavailable states.
  - Audit details hide secrets.
  - Equipment details distinguish each lifecycle stage.
- Overflow fixes found by the new tests:
  - The Societies actions column, Equipment actions, the filter bar, the horizontal table scrollbar controller and the Reports card heights.
  - The Handover card layout was fixed after live screenshot review.
- Results:
  - Backend: build passed; tests 58 passed, 1 skipped (59).
  - Frontend: `flutter analyze` 0 errors (131 issues); `flutter test` 52/52; `flutter build web` passed.
  - Repository: `git diff --check` passed.
- Live: the obsolete :8080 dev server was stopped and the fresh build is served at http://127.0.0.1:8080 against the :3000 backend (project database). A headless Chrome DevTools-protocol script signed in with an existing demo Distributor login, without printing it, and opened all 11 pages at 1280, 1440 and 1920 px: 33 screenshots, no console errors. Open Workspace and Back to Distributor were verified live. No data was mutated.

## Dashboard rendering root-cause investigation (2026-12-16)
- Evidence: the running `flutter run` dev server on :8080 served a partially reloaded snapshot (it held the 09:29:34 `distributor_shell` change but not the 09:29:46 `societies_screen` or 09:30:26 `residents_screen` changes). The dev server, not the browser cache, determines what :8080 shows. Navigation also never pointed the Distributor-wide menus at the per-Society redesigned screens, and a Society-selection pop-up had been added.
- Fixed navigation in `distributor_shell.dart`, `societies_screen.dart`, `towers_screen.dart`, `residents_screen.dart` and `society_workspace_shell.dart`, and added `test/features/distribution/distributor_navigation_routing_test.dart` (3 tests).
- Results: backend 58 passed/1 skipped; Flutter 39/39; analyze 0 errors; web build and `git diff --check` passed. The fresh build is served at http://127.0.0.1:8090 and its content was verified over HTTP. Live click-through and screenshots were not performed (no browser automation).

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

## Society and Property workspace — final stabilization (2026-12-15)
- Fixed the Societies directory Society Head button, which returned a closure instead of opening the dialog. Added role-gated Appoint/Replace/Resend/Revoke actions, disabled pending states, confirmations and a status refresh.
- Added the `toSafeMembership` allow-list serializer and applied it to flat detail, pending approvals, my-membership, approve and reject responses.
- Rebuilt `/users/resident-count` on approved, verified memberships with active-workspace scope plus optional society/tower access checks. Tower resident counts are now distinct. The Operations Centre uses the society-wide distinct metric.
- Tests: new `backend/test/resident-data-hardening.test.cjs` (9) and `frontend/test/features/society/societies_head_actions_test.dart` (4); the old resident-count test was updated to the new contract. Results: backend 56 passed/1 skipped; Flutter 25/25; analyze 0 errors; web build and `git diff --check` passed. Real SQL was validated on a disposable database copy only.

## Distributor Society workspace — four-screen UI (2026-12-15)
- Added `SocietyWorkspaceShell` and four high-fidelity screens (Operations Centre, Towers & Flats, Flat Details, Head & Resident Approvals) built from the approved Stitch references and the specified colour system. They are opened from the Distributor Societies directory and Global Search. Existing Equipment/Staff/Maintenance/Complaints/Notices/Activity screens and the Tower form are reused.
- Backend: additive response fields on head-status, head-history and the flat list, with regression tests in `backend/test/society-workspace-screens.test.cjs`. No migration, seed or reset was run, and the database was not modified.
- Verification: `npm.cmd run build` passed; `node --test test/*.test.cjs` 47 passed, 1 skipped; `flutter analyze` 0 errors (132 issues, existing categories); `flutter test` 21/21; `flutter build web` passed; `git diff --check` passed. Authenticated browser and visual-parity checks were not performed (no browser automation; backend not started to avoid startup writes).

## README credential redaction (2026-12-15)
- Removed the demo Super Admin password from README.md and replaced it with a pointer to the ignored local credentials reference.
- Verification: `git grep` confirms that no tracked Markdown file contains the value. Three source files and two historical commits still contain it and were deliberately left unchanged (see PROJECT_HANDOVER.md). Documentation-only change, so no build or tests were run. Nothing was committed or pushed.

## AI-assisted development setup (2026-12-15)
- Created a root `CLAUDE.md` and appended the current stage and documentation workflow to `AGENTS.md`. Created `design_references/` with six role folders, each with a README. Recorded the current stage: Distributor functionality and approved UI come before independent downstream roles.
- Verification: only documentation files were added or changed (no source, config, dependency or database files). No build or tests were needed. The design_references files are not ignored by `.gitignore`. Nothing was committed or pushed.

## Phase 4 Distributor functional-gap closure checkpoint (2026-12-15)
- Corrected Distributor dashboard partial-failure display, safe audit activity text, equipment issue navigation, global-search destination routing and missing Project Handover shell navigation.
- Corrected sub-builder handover acceptance authorization, Builder-owned equipment context/registration handling and the Administrators endpoint/UI so resident accounts remain in Residents rather than People & Access.
- Added the consolidated [Phase 5 Distributor manual testing checklist](./docs/PHASE_5_DISTRIBUTOR_MANUAL_TESTING_CHECKLIST.md). No dashboard redesign, database reset, unapproved migration, commit or push was performed.

## Phase 3 property and residential management checkpoint (2026-12-15)
- Added dedicated Society and Tower full-page forms. Organisation/Sub-organisation and Builder/Sub-builder workflows pass locked parent identifiers and display parent names; edits cannot silently re-parent through the UI, and backend ownership checks remain authoritative.
- Completed Society Head pending-invitation management and appointment-history display. Replacement activation now revokes prior active assignment/history rows only inside the successful activation transaction.
- Improved Tower/Flat navigation and detail data, including actual Society/Tower identity, approved residents and assigned equipment. Society-scoped Residents now exposes pending membership approvals and supports approve/reject actions.
- Corrected selected-Society resident count queries and added duplicate-safe flat-generation regression coverage. Existing equipment registration/configuration restrictions and honest unavailable telemetry states remain unchanged.
- Verification: backend build passed; 40 backend tests passed with 1 intentional skip; Flutter tests passed 13/13; Flutter web build passed; `git diff --check` passed. Flutter analyze reports no compile errors but retains existing diagnostics. Manual browser/Mailpit testing is still required.

## Phase 2 invitation-only distributor onboarding checkpoint (2026-12-15)
- Removed Distributor Business Applications from the shell and dashboard, while retaining historical application code/data for Super Admin history. Distributor-targeted public application profile and submission now return HTTP 410.
- Completed the invitation path for Distributor-managed Organisation/Builder administration with full-page forms, server-side duplicate checks, correct Distributor/Organisation/Builder invitation scope, role-aware mail copy and role-specific activation terms.
- Preserved SAARK-level Distributor approval, independent Organisation/Builder onboarding, Society Head/resident workflows and existing dynamic branding resolution. No migration, reset, redesign, commit or push was performed.
- Verification passed: backend build; 39 backend tests with 1 intentional skip; Flutter tests 11/11; Flutter web build; `git diff --check`. Manual authenticated browser and Mailpit testing is still required.

## Phase 7 Distributor final integration checkpoint (2026-12-14)
- Fixed Global Search result navigation: results now open the relevant Distributor directory and carry Organisation/Builder context where supported; results without safe parent context route to authorized hierarchy view.
- Fixed Distributor Staff loading to use the network-wide scoped endpoint, and retained audit search/read-only behavior.
- Required verification completed sequentially: Flutter tests 12/12, Flutter web build passed, backend build passed, backend tests 38 passed with 1 intentional skip, and `git diff --check` passed. The first parallel backend test run was discarded because it raced the build and saw missing `dist` modules.
- Remaining limitations are documented: authenticated browser, Mailpit/live activation, live telemetry, backend notifications, full project-property relationships and complete export/report coverage.
- Manual-testing fixes: activation titles/terms are role-aware, Builder activation returns to generic business login, login form vertical whitespace is reduced, Distributor-level Projects now loads explicit Organisation/Builder parent selectors, Sub-builder Society forms resolve the parent business name, equipment details distinguish allocation from confirmed commissioning and use unavailable labels, and header search passes/executes its query with loading/empty/error states.

## Phase 6 Distributor supporting administration checkpoint (2026-12-14)
- Distributor Staff & Technicians now load the complete authorized network when no society is selected instead of silently showing only the first society; search and readable role/society/status details are available. Society-scoped management behavior remains unchanged.
- Activity & Audit now has local search over action, entity, actor and ID while retaining backend read-only scope filtering.
- Existing Reports, Global Search, Notifications header, Settings, Invitations, Maintenance and Project Handover routes remain connected; no fake notification/statistic source was introduced.
- Verification: backend build passed; backend tests passed 38 with 1 intentional skip; focused Flutter tests passed 5/5. Authenticated browser verification of network staff, issue/maintenance filters, search navigation and settings persistence remains unavailable.

## Phase 5 Distributor equipment monitoring checkpoint (2026-12-14)
- Distributor equipment inventory now has local search and type/installation filters and shows hierarchy/location and registered-versus-allocated state in details. Existing scoped `/devices` and lifecycle-history reads remain authoritative.
- Closed the hardware-authority gap: device registration/configuration and lifecycle-event recording now reject non-Super-Admin users at the backend service layer. Distributor UI remains read-only.
- Existing lifecycle history and downstream issue/maintenance routes remain connected; no telemetry or synthetic readings were added.
- Verification: backend build passed; backend tests passed 38 with 1 intentional skip; focused Flutter tests passed 5/5. Authenticated browser equipment inspection and issue-reporting click-through remain unverified.

## Phase 4 Distributor property management checkpoint (2026-12-14)
- Connected project search and edit actions to the existing scoped project API; added backend project updates with immutable ownership and active-workspace authorization.
- Corrected tower creation payload mapping from `flats` to the backend-supported `flatsPerFloor`, restoring automatic floor/flat generation and keeping duplicate tower/flat checks server-authoritative.
- Existing scoped Society, Society Head, Tower Details, Floors & Flats, Residents, equipment and Project Handover screens remain connected through their existing workspace routes.
- Verification: backend build passed; backend tests passed 38 with 1 intentional skip; focused Flutter layout/navigation tests passed 5/5. Authenticated browser creation/count refresh and live handover acceptance were not available for manual verification.

## Phase 3 distributor onboarding/access checkpoint (2026-12-14)
- Added the Distributor Business Applications review route with Pending/Approved/Rejected/All filters, search, details, approval and reason-required rejection. Distributor listings and rejection/approval authorization are network-scoped, and terminal applications cannot be processed twice.
- Added Distributor dashboard loading/count integration for pending business applications and connected Review Applications to the new route.
- Preserved the existing Distributor-application approval path while adding targeted Organisation and Builder provisioning branches that create the scoped business and administrator invitation.
- Administrator invitation views now exclude staff/technician invitations; Organisation and Builder invitation dialogs collect contact number, and duplicate active administrator invitations are rejected server-side.
- Verification: backend build passed; backend tests passed 38 with 1 intentional skip; focused Flutter dashboard/navigation tests passed 5/5. Full Flutter analysis still exits on 114 existing info/warning diagnostics, with no reported Dart compile errors. Authenticated browser, Mailpit delivery and activation/login click-through remain unverified because the shared browser is unavailable/unauthenticated.
- Completed the outstanding public business application flow during Phase 3; Phase 2 subsequently disabled new Distributor-targeted public profile/submission requests with HTTP 410 while retaining the historical implementation and records.

## Distributor dashboard visual recreation (2026-12-14)
- Implemented the approved five-row native Flutter distributor control-centre structure with responsive cards, scoped metrics/activity, hierarchy connectors, donut chart, portfolio cards, and functional navigation callbacks.
- Set distributor sidebar width to 260px and added an honest unavailable state for distributor business-application review, which has no existing scoped route.
- `flutter test` passed 5/5 and `flutter build web` passed. The Stitch HTML, screenshot, exact fonts, and architectural assets are not present in the workspace, so authenticated pixel comparison and original-asset parity remain pending.
- Follow-up blank-screen fix: removed the unbounded dashboard row stretch, bounded metric cards, made hierarchy branches responsive, and wrapped sidebar footer ListTiles in Material. Added shell-level desktop/mobile layout regression tests; full Flutter tests pass 7/7.
- Final visual refinement: compacted the welcome/quick-action and metric proportions while retaining bounded constraints; added scoped equipment category breakdowns and percentages, meaningful audit descriptions, direct/sub-entity hierarchy counts, portfolio sub-entity/property/equipment summaries, and an account menu for Settings/Logout. Stitch source assets remain unavailable.

## Phase 2B compilation and runtime stabilization (2026-12-14)
- Fixed the `builders_screen.dart` conditional expression by extracting the nullable selected workspace map before reading `organisationId`; workspace scoping and locked parent selection remain active.
- Corrected the distributor invitation request from unsupported `/invitations` to authorized `/admin/invitations`, filtered the dashboard count to pending administrator roles, and show an em dash when that endpoint fails rather than an incorrect zero.
- Added a transparent `Material` ancestor around the Organisation dashboard society `ListTile` to resolve the background/ink-splash assertion without changing its styling.
- Verification: Flutter analysis has no errors; Flutter tests pass 7/7; Flutter web build output exists; backend build passes; backend CommonJS tests pass 36/36 with one intentional migration-check skip. The first backend test attempt was run concurrently with the build and failed due to a transient missing generated module; the sequential rerun passed.

## Phase 2C business network functionality (2026-12-14)
- Replaced the remaining Organisation Add/Edit modal with the dedicated [OrganisationFormScreen](./frontend/lib/features/hierarchy/presentation/organisation_form_screen.dart). Distributor-directory parent selection remains available; Organisation workspaces pass a locked parent ID and display the parent name read-only. Existing Builder/Sub-builder forms now display inherited parent Builder and Organisation context and retain duplicate-submit protection.
- Child workspace navigation now passes selected organisation/builder IDs to projects, societies, towers, equipment and maintenance screens. Maintenance loads an authorized society selector before listing or creating tasks, removing the `societyId is required` failure. Tower society/sort dropdowns are expanded to avoid narrow-layout overflow.
- Backend selected-scope filters now include direct child organisation networks, builder-owned descendants, audit records and device ownership metadata resolved through Tower → Society → Organisation/Builder. Equipment aggregation distinguishes flat/location-assigned devices from merely registered devices.
- Network Hierarchy now includes a Builders/Sub-builders drill-down and can initialize from a selected Organisation or Builder workspace without requiring a second login. Added focused form and selected-scope regression coverage.
- Verification: Flutter tests pass 9/9; backend CommonJS tests pass 37/37 with one intentional skip; backend build passes; Flutter analysis has no errors (only existing informational/deprecation diagnostics). Authenticated browser workflow and live database persistence remain unverified because the shared browser session is unauthenticated and no live DB mutation was authorized.

## Phase 2D sub-business workspaces and registration workflows (2026-12-14)
- Corrected direct Organisation versus Sub-organisation and Builder versus Sub-builder creation context. Parent IDs are locked and inherited in child workspaces, parent names are displayed read-only, five-child capacity is guarded in the UI and backend, and duplicate builder creation is rejected server-side.
- Removed same-type child navigation/actions from Sub-organisation and Sub-builder shells. Child dashboards continue to reuse the existing Organisation/Builder dashboards with selected IDs and scoped directories.
- Converted the dedicated business forms from centered floating cards into responsive full-page content with integrated page titles/descriptions, inherited network fields, responsive field rows, and bottom actions. Existing supported fields and validation were retained.
- Added parent-name relationship data to organisation list responses, selected-business invitation filters, selected Organisation audit filtering, and Builder/Sub-builder hierarchy navigation. Existing device ownership is derived through actual Tower/Society relationships; no schema changes or record changes were made.
- Verification completed: `flutter analyze` has no errors, `flutter test` passes 9/9, `flutter build web` passes, `npm.cmd run build` passes, and backend tests pass 37 with 1 intentional skip. Authenticated browser and live persistence checks remain unverified.

## Verified Working
- Invitation lifecycle migration was tested on an isolated backup copy and then applied live after explicit approval and a timestamped backup; live integrity and foreign-key checks passed and repeat execution was a no-op.
- Society Head status/revoke/replace endpoints and complaint workflow validation are implemented; browser verification remains pending.
- Combined Staff/Technician and Project Handover migration was isolated-tested and is now applied live after explicit approval; Staff assignment, complaint assignment checks and ownership transfer implementation followed.
- Combined Staff/Technician and Project Handover migration is now applied live after a fresh backup; integrity, foreign keys, row preservation and repeatability passed. Staff assignments, staff portal validation, complaint assignment checks, transactional Project Handover and scoped search/report/audit APIs are implemented.

## Master continuation checkpoint 6 — 2026-12-12

- Live backup and migration verification completed before Staff/Handover implementation. Demo seed repeat run added no duplicates and now includes 15 Society-scoped Staff/Technician assignments.
- Backend build passed; CommonJS regression suite passed 29/29; focused Flutter tests passed 4/4; Flutter web output is present.
- Flutter analysis has no errors; remaining diagnostics are framework deprecations/style warnings and one unused Society details helper.
- Browser remains blocked by `ws://127.0.0.1:8080/$dwdsSseHandler` returning `ERR_CONNECTION_REFUSED`; authenticated navigation and screenshots remain manual verification.
- Staff invitation activation remains incomplete because the existing invitation schema lacks `society_id`; this is the remaining schema dependency for the requested Staff invitation path.

## Master continuation checkpoint 7 — 2026-12-12

- Remaining schema audit completed and consolidated into the unregistered [1710000004000-OperationsAndInvitationScopeFoundation.ts](./backend/src/database/migrations/1710000004000-OperationsAndInvitationScopeFoundation.ts).
- Isolated migration verification passed: all proposed tables/columns created, integrity `ok`, foreign-key violations `0`, repeat migration `0`.
- Added frontend Staff, Reports, Global Search and Project Handover screens and connected existing workspace shells to backend endpoints.
- Added [remaining-workflows.test.cjs](./backend/test/remaining-workflows.test.cjs): isolated schema check, Staff cross-network rejection, complaint verification precondition, and Project Handover foreign-target rejection. Four tests pass when run against the isolated proposed-migration copy; the schema test is skipped in ordinary runs without that copy.
- Static web build served successfully on port 8081 with HTTP 200, isolating the DWDS failure to the Flutter development server. Authenticated browser flows remain unverified.

## Master continuation checkpoint 8 — 2026-12-12

- Approved Operations/Invitation migration applied live after backup and count preservation checks.
- Staff invitation activation, maintenance task lifecycle, Society notices, Society Head appointment history and equipment lifecycle APIs are implemented.
- Demo enrichment is repeat-safe: 10 projects, 15 tasks, 15 task assignments, 15 notices, 30 equipment lifecycle records, 17 complaints, 22 invitations and 150 audit records.
- Targeted test suite now reports 35 passed and 1 intentionally skipped without an isolated migration-copy variable. Flutter analysis has no errors; web build output is present.
- Browser/API status: backend docs endpoint returns HTTP 200 and static web port 8081 returns HTTP 200. Authenticated interaction remains blocked by the browser accessibility surface; manual testing is still required.

## Master task continuation checkpoint 9 — 2026-12-12

- Expanded hierarchy search with authorized Builder, Sub-builder and Project results.
- Corrected Maintenance worker authorization to use the authenticated user's Society-scoped StaffAssignment.
- Backend build and regression suite passed (35 passed, 1 intentionally skipped); Flutter web build passed.
- Browser interaction remains blocked by the shared unauthenticated accessibility placeholder. Remaining UI gaps are the maintenance assignment dialog and dedicated equipment-history screen.

## Master task continuation checkpoint 10 — 2026-12-12

- Completed maintenance assignment/progress/verification UI using Society-scoped StaffAssignment records.
- Added Society equipment lifecycle history UI and administrator notice publishing; resident visibility remains published-only and scoped.
- Added staff portal login regression coverage; backend suite is 36 passed, 1 skipped. The skipped test checks isolated migration tables only when `REMAINING_FOUNDATION_DB` is supplied.
- Demo audit counts: 7 distributors, 18 organisations, 7 sub-organisations, 21 builders, 9 sub-builders, 17 societies, 32 towers, 640 flats, 103 memberships, 10 projects, 15 staff assignments, 15 maintenance tasks, 15 notices, 17 complaints, 31 devices, 30 equipment history rows, 22 invitations and 150 audit rows.
- Focused Flutter tests pass and the web build passes. Full Flutter test execution still hits the pre-existing broken widget test; analysis has no code errors.

## Master task continuation checkpoint 11 — 2026-12-12

- Showcase seed enrichment completed repeat-safely: handover `Pending`/`Completed`, complaints across five valid workflow stages, maintenance `Open`/`Assigned`/`Completed`/`Verified`, and invitation `Accepted`/`Expired`/`Revoked` examples.
- Replaced the obsolete widget test. Complete Flutter tests now pass 5/5; backend tests pass 36 with 1 isolated-schema test skipped by design.
- No new migration, telemetry, dashboard redesign, commit or push was performed.
- Latest checkpoint: scoped administrator invitation listing, resend and token invalidation endpoints are implemented and backend-authorized; Organisation/Builder shells expose invitation management.
- Scoped administrator invitation listing, resend and revocation endpoints are implemented and backend-authorized. Organisation/Builder shells expose the invitation directory; browser verification remains pending.
- **Backend Build & Server**: `nest build` passes (`exit code 0`); NestJS running on `http://localhost:3000`.
- **Mailpit**: Running on `127.0.0.1:1025` (SMTP) and `http://127.0.0.1:8025` (Web UI).
- **Super Admin Login & Platform Overview**: `super_admin` routes to `SuperAdminShell` → `PlatformOverviewScreen`.
- **Distributor Onboarding & Approval**: Application submission, Super Admin `Approve & Invite`, Mailpit email delivery, `/#/activate-account?token=...` hash-route activation, and `distributor_admin` login → `DistributorShell` → `DistributorDashboardScreen`.

## Implemented But Untested
- **Organisation & Builder Portals / Dashboards**: `BuildersModule`, `ProjectsModule`, `OrganisationDashboardScreen` (`frontend/lib/features/hierarchy/presentation/organisation_dashboard_screen.dart`).
- **Residential & Operations Workspaces**: `ComplaintsModule`, `ResidentialDashboardScreen`, `OperationsDashboardScreen`, and `AppShell` role routing (`viewer` / `staff` / `technician`).

## Incomplete
- **Organisation & Builder Dedicated Portals**: Currently `BusinessCategoryScreen` routes Organisation/Builder to `DistributorPortalScreen` rather than dedicated Organisation/Builder application forms.
- **Sub-organisation & Sub-builder UI Directories**: Backend entities/limits exist (`10` sub-orgs, `5` sub-builders), but dedicated UI directories are not yet wired.
- **Hardware Telemetry**: Displays honest `Awaiting data` / `Not Connected` states until MQTT/Modbus/LoRaWAN ingestion is integrated.

## Master functional-foundation follow-up — 2026-12-12
- Fixed Distributor Administrator Society creation authorization while retaining backend parent/network validation.
- Added selected Builder overview aggregation for Sub-builders, Projects, Societies, Towers, Flats, equipment and approved verified residents.
- Removed Distributor-root Society creation from the UI; creation remains available from selected Organisation/Builder workspaces.
- Verification: backend build and 28/28 CommonJS regression tests passed; focused Flutter analysis has no errors. Authenticated browser verification remains blocked by the unavailable shared Flutter session.

## Master task continuation — 2026-12-12
- Resident occupancy reconciliation now uses approved, verified memberships and distinct occupied flats in Tower/Flat responses.
- Nested Sub-builder creation is rejected at the backend; Society Head duplicate active/pending appointments are rejected and scoped head status is available.
- Added a scoped basic Project directory/create screen for Organisation and Builder workspaces.
- Verification: backend build and 29/29 CommonJS tests passed; focused Flutter analysis has no errors. Browser remains unavailable at the shared 8080 page.


## High-Fidelity Business Dashboard Implementation — 2026-12-12

- Implemented the three approved business dashboard designs (Distributor Network Control Centre, Organisation Business Management Centre, Builder Property & Infrastructure Management) using shared `BusinessWorkspaceShell` and `BmsColors` in `frontend/lib/shared/ui/business_dashboard_kit.dart`.
- Connected all three dashboards to existing functional screens (`OrganisationsScreen`, `BuildersScreen`, `ProjectsScreen`, `SocietiesScreen`, `TowersScreen`, `DevicesScreen`, `EquipmentHistoryScreen`, `ResidentsScreen`, `MaintenanceScreen`, `InvitationsScreen`, `StaffScreen`, `ProjectHandoverScreen`, `HierarchyExplorerScreen`, `ReportsScreen`, `AuditLogsScreen`, `GlobalSearchScreen`, `SettingsScreen`) and honest awaiting-telemetry states.
- Flutter CLI checks and browser verification remain pending in an environment with Flutter in `PATH` and browser automation available.


## Phase 1 — Distributor Foundation, Navigation and Dynamic Data Accuracy (2026-12-14)

- **Root causes fixed in `frontend/lib/features/distribution/presentation/distributor_dashboard_screen.dart`:**
  1. `assigned()` previously checked only `societyId` and `assignedTo`, omitting `organisationId`, `builderId`, `towerId`, and `flatId` allocations (causing `0 assigned · 12 unassigned` while portfolio cards showed assigned equipment).
  2. `Organisations Portfolio` and `Builders Portfolio` summed `societiesCount`/`devicesCount` from list items instead of aggregating from the scoped `societies` and `devices` lists, causing `0 properties` on both cards.
  3. `load()` used a single `Future.wait` that aborted all sections on any single endpoint failure (e.g., unauthenticated HTTP 400/401 in layout tests); replaced with per-endpoint `safeGet` so partial failures do not blank out available sections.
- **Verification status:** Implemented; `flutter analyze`, `flutter test`, `flutter build web`, and browser verification remain pending in an environment with Flutter in `PATH` and an active browser/DWDS session.


## Phase 1B — Equipment Management Business Rule Correction (2026-12-14)

- **Permanent business rule:** Only authorised SAARK platform administrators (`super_admin`) may register, configure, edit, assign, transfer, commission, or decommission equipment. Distributors and downstream business/operational roles have read-only equipment access and may only report issues.
- **Backend (`backend/src/devices/devices.controller.ts`):** Restricted `POST /devices` and `PATCH /devices/:id` to `@Roles(RoleName.SUPER_ADMIN)` only; preserved scoped `GET` read access.
- **Distributor Dashboard (`frontend/lib/features/distribution/presentation/distributor_dashboard_screen.dart`):** Replaced `Register Equipment` and `Assign Equipment` Quick Actions with `View Equipment` and `Report Equipment Issue` (honest unavailable state), and replaced welcome banner `Assign Equipment` with `View Installed Equipment`.
- **Equipment Inventory (`frontend/lib/features/equipment/presentation/devices_screen.dart`):** Hid `Add Device` and `Edit` controls for non-`super_admin` workspaces, providing read-only access to scoped equipment.
- **Verification status:** Implemented; `npm.cmd run build`, `node --test`, `flutter analyze`, `flutter test`, and `flutter build web` remain pending in an environment with Node and Flutter in `PATH`.


## Phase 2 — Distributor Business Network Management (2026-12-14)

- **Organisations Directory (`frontend/lib/features/hierarchy/presentation/organisations_screen.dart`):**
  - Default `All` view groups Sub-organisations under their lead Organisations without duplicate child cards.
  - Added optional `Parent Organisation` selector in `_openForm()` for Distributor/SuperAdmin creation of Sub-organisations (while preventing re-parenting on Edit).
  - Added `_invite(org)` action (`POST /organisations/:id/invite-administrator`) on `BusinessPortfolioCard`.
- **Builders Directory (`frontend/lib/features/hierarchy/presentation/builders_screen.dart`):**
  - Extended `_openForm([existing])` to support editing existing Builders (`PATCH /builders/:id`) and creating direct Distributor-managed Builders, Organisation-managed Builders, or Sub-builders under an eligible parent Builder.
  - Wired `onEdit` on `BusinessPortfolioCard`.
- **Verification status:** Implemented; `flutter analyze`, `flutter test`, `flutter build web`, `npm.cmd run build`, and browser verification remain pending in an environment with Flutter/Node in `PATH` and browser automation available.


## Phase 2B — Workspace Scoping and Business Network Functional Corrections (2026-12-14)

- **Selected-workspace scoping:** Updated `OrganisationShell` and `BuilderShell` to pass `organisationId`/`parentOrganisationId` and `builderId`/`parentBuilderId` to child directories; updated `OrganisationsScreen._load()` to filter to `parentOrganisationId` when opened inside an Organisation workspace; updated `BuilderDashboardScreen` to pass `builderId` to `/societies`, `/towers`, and `/devices`.
- **Dedicated full-page forms:** Created `frontend/lib/features/hierarchy/presentation/organisation_form_screen.dart` and `frontend/lib/features/hierarchy/presentation/builder_form_screen.dart` (replacing popup dialogs in `BuildersScreen`; `OrganisationsScreen` import added).
- **SAARK equipment authority:** Replaced `Assign Equipment` Quick Actions in `OrganisationDashboardScreen` and `BuilderDashboardScreen` with `View Equipment` / `View Installed Equipment`.
- **Portfolio card overflow:** Increased `BusinessPortfolioCard` `mainAxisExtent` to `332` in `OrganisationsScreen` and `BuildersScreen` to resolve the 31px bottom overflow.
- **Verification status:** `flutter`, `node`, and `chrome_devtools` MCP are unavailable in this sandboxed session; local `flutter analyze`, `flutter test`, `flutter build web`, and browser verification remain required.
## Phase 3 â€” Distributor business onboarding and access (2026-12-14)
- Connected the Distributor Business Network sidebar and dashboard Review Applications action to a scoped Business Applications screen with Pending, Approved, Rejected and All filters, search, detail review, approval confirmation and rejection reasons.
- Distributor application listing and rejection are now authorization-scoped; repeated approval/rejection is rejected. Business Organisation applications targeted at a Distributor provision an Organisation and Organisation Administrator invitation; Builder applications retain Builder provisioning. Existing distributor applications remain supported.
- Distributor Invitations now list administrator roles separately from Staff/Technician invitations. Direct Organisation/Builder administrator invitations reject duplicate active invitations and preserve automatic Organisation/Sub-builder role scoping.
- Verification: backend build passed; backend regression suite remains 38 passed with 1 intentional skip; targeted Flutter dashboard/navigation tests passed. Authenticated browser, Mailpit delivery and end-to-end activation were not available for live verification.

## Phase 1 stabilization (2026-12-15)

- Corrected explicit parent-bearing child creation contracts for Organisations and Builders and added HTTP regression coverage for unsafe unclassified requests.
- Corrected Sub-organisation overview identity and Organisation-admin descendant read scoping for Builders, Projects, Towers and Equipment.
- Corrected Society Head invitation status handling so revoked invitations do not block appointment or appear pending; resend retains Society scope and activation reports Society audit context.
- Verification: backend build/tests passed 38 with 1 intentional skip; `flutter analyze` completed with no compile errors; `flutter test` passed 12/12; `flutter build web` passed. Browser/Mailpit/live mutation verification remains pending.
