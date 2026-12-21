# SAARK BMS — Development Progress

## Distributor onboards and oversees: Invite Administrator is the only way to add a business; view-only below (2026-12-19, newest)

The Distributor now adds an Organisation or Builder only through Invite Administrator (business + administrator together) and is view-only below its own businesses, enforced in the UI and at the HTTP layer. Activation already flipped the status automatically; the admin's name is now used for the new account. Duplicate checks return clear 409s. There was no migration. See PROJECT_HANDOVER.md for the files changed.

- Backend: `npm run build` passed; `node --test test/*.test.cjs`: 115 tests, 115 passed, 0 failed, 0 skipped (3 new in network-scope; Add-and-invite and creation e2e updated to the new rule).
- Frontend: `flutter analyze`: 0 errors, 169 info/warnings (7 warnings, all pre-existing). `flutter test`: 137 passed (new: dialog New business flow, Builders pre-selection, Overview, People & Access/Invitations entry points, Existing business tab, 409 in dialog, Add another, view-only workspace; updated: residents, towers, revoke-head, society workspace). `flutter build web`: passed.
- `git diff --check`: passed (line-ending notices only).
- Not verified: authenticated browser and Mailpit flows; the running :3000 backend needs a restart.

## Resident UI polish and society-code UX (2026-12-19)

These were small fixes to the resident screens (nav clearance, a shared water feed, the resident's own tower name) and to the society-code workflow (Join hint, case-insensitive lookup, code + Copy across society pages, the Add Resident society picker, and the flat-page "Approve pending request"). See PROJECT_HANDOVER.md for the files changed. There was no migration.

- Backend: `npm run build` passed; `node --test test/*.test.cjs`: 112 tests, 112 passed, 0 failed, 0 skipped (lookup test extended).
- Frontend: `flutter analyze`: 0 errors, 169 info/warnings (7 warnings, all pre-existing). `flutter test`: 131 passed. `flutter build web`: passed.
- `git diff --check`: passed.
- Not verified: authenticated browser and physical-phone flows.

## Remove / disable businesses and restored Network Hierarchy look (2026-12-19, latest)

Step 0: confirmed that the resident redesign was completed by a later agent, so no new resident code was added. Task A: added business disable/enable/remove endpoints, login and session blocking for disabled or removed businesses, the UI ⋮ menu on cards and the detail view, and type-the-name confirmation. Task B: the Distributor, Organisation and Builder Network Hierarchy pages again use the original column explorer, fed by the scoped `/hierarchy/network` tree. No migration and no database changes. See PROJECT_HANDOVER.md for the files changed.

- Backend: `npm run build` passed; `node --test test/*.test.cjs`: 112 tests, 112 passed, 0 failed, 0 skipped (5 new in business-removal.test.cjs).
- Frontend: `flutter analyze`: 0 errors, 167 info/warnings (all non-blocking). `flutter test`: 122 passed (5 new lifecycle tests, hierarchy test updated). `flutter build web`: passed.
- `git diff --check`: passed (line-ending notices only).
- Not verified: authenticated browser or Mailpit flows. The running :3000 backend needs a restart to pick up the new endpoints.

## Stage 2 • database stabilization and secure packaging (2026-12-19)

Replaced divergent migration lists with a transactional registry. Restored missing Join audit fields and foundation constraints. Fresh CLI initialization recorded ten entries. Both migration aliases subsequently applied zero. Disposable copies with 2, 3, 4, 5, 7, 8, 9 and 10 prior ledger entries converged to the same normalized schema and retained prior history and row values. Versions 2 and 3 here refer to ledger counts. Their historical staff migration added two missing role definitions without changing assignments. A deliberately incompatible column caused rollback.

The startup sample network is now opt-in for development. Test fixtures no longer copy or inherit a developer database. Backend build passed and 107 tests passed twice, with an explicit parent path and without one. Flutter tests passed 117/117, analyzer reported 0 errors, 7 warnings and 157 info findings, and the isolated web build passed. Two allowlisted exports were byte-identical and contained 246 entries. Unsafe path and digest tests rejected the test inputs. No original database migration, staging, commit, branch change, push, credential rotation or history rewrite was performed.

## Resident water and issue reporting (2026-12-19)

Completed resident UI integration, live/null handling, accessible navigation and gauges, session notice indicator, report freshness and scoped backend access. Updated obsolete resident dashboard expectations. No database migration run.

- Nest build passed. Node tests: 103 total, 102 passed, 0 failed, 1 skipped (isolated proposed-migration copy test). Authenticated HTTP tests used a temporary database copy.
- Flutter analyze --no-pub: 0 errors, 164 info/warnings. Flutter test --no-pub: 117 passed. Flutter web release build passed using local web resources. Git diff --check passed.
- Widget tests used fixture APIs, including stream changes at 360/430 px, navigation, paused readings, reduced motion and semantics. Browser smoke check: local web root 200, Residential sign-in opened, unauthenticated complaints returned 401. No real-account browser submission, physical phone actions, photo upload or hardware control.

## Final onboarding rules: credentials-based Society Heads, parent-managed subs, simplified resident app (2026-12-19, final)

**Changes:** see PROJECT_HANDOVER.md (same date) for the full list:
- invite endpoints restricted to Super Admin / Distributor;
- sub-business invites return 400;
- branch resolver and `PATCH /builders/:id`;
- Society Head credentials appointment, replace and reset;
- `must_change_password` with `POST /auth/change-password` and guard enforcement;
- `POST /residential/residents`;
- frontend forced password screen, Appoint Head dialog, Belongs-to dropdown, direct resident add, resident home, `#/society-head` route and footer;
- Material/invite/stat bug fixes.

**Migration:** `UserMustChangePassword1710000008000` applied to the local dev DB after a backup, and recorded in `migrations`.

**Verification (sequential):**
- `backend: npm.cmd run build`: OK.
- `node --test test/*.test.cjs`: 102 tests, 101 pass, 0 fail, 1 skipped (already skipped before). This includes 7 new tests in `society-head-credentials.test.cjs`.
- `frontend: flutter analyze`: 0 errors (157 info/warnings; the 7 warnings were all there before).
- `flutter test`: 104/104 pass, including 5 new tests in `final_onboarding_rules_test.dart` and the rewritten `societies_head_actions_test.dart` (5).
- `flutter build web`: OK.
- `git diff --check`: clean (line-ending notices only).
- Not verified: an authenticated browser session and the Mailpit inbox.

## Distributor add / invite blocker fix (2026-12-19, later)

**Reproduction:** real HTTP against a temporary copy of the database, with app-minted sessions for the Bajaj Distributor, an Organisation admin and a Builder admin. Every create and invite endpoint returned 201. The root causes were in the UI (see PROJECT_HANDOVER.md).

**Changes:**
- Invite dialog step 1 redesign.
- Add-form error placement, plus a success snackbar with "Invite administrator now".
- Readable ApiClient validation messages.
- Scope checks added to invites to existing businesses for Organisation and Builder admins.

**Verification (sequential):**
- `backend: npm.cmd run build`: OK.
- `node --test test/*.test.cjs`: 95 tests, 94 pass, 0 fail, 1 skipped.
- `frontend: flutter analyze`: 0 errors (149 existing info/warnings).
- `flutter test`: 98/98 pass, including 8 new tests in `business_add_invite_test.dart`.
- `flutter build web`: OK.
- `git diff --check`: clean.
- Not verified: an authenticated browser session and the Mailpit inbox.

## Full-page Add flow, network scope and tree, Society Head activation fix, no test emails (2026-12-19)

- Add flows: `openAddBusinessPage` pushes `OrganisationFormScreen` / `BuilderFormScreen` (new `scopeLine`, `usageLine` and `blockedReason` parameters). It is wired into the list pages, the Quick Actions and the legacy Organisation/Builder dashboards. Dialog fixed-type code removed. `POST /builders` defaults a lead Builder admin's parent from the JWT.
- Scope: `businessScopeSql` is used by the societies, towers, complaints, users, resident-count and audit-log lists. New `GET /hierarchy/network`. Frontend `NetworkTreeScreen`, `NetworkNodeDetail` and `NetworkBreakdownTable`. Role-fitting list titles and chips.
- Bug fix: activation route matched by path (`activationRouteFor`); prompt without Cancel; routing by invited role; network brand on the activation page, the Society Head email and Society Head workspace branding (Builder societies).
- Test mail: `MAIL_TRANSPORT=test` in-memory transport, forced by `test-env.cjs` in every backend test file.
- Tests added: backend `network-scope.test.cjs` (8); frontend `society_head_activation_test.dart` (8) and rewritten/added Add-page, title and network tests in `business_role_workspace_test.dart` (21 total). One backend expectation was updated on purpose: an Organisation now sees its Builders' equipment issues.
- Verification:
  - `npm.cmd run build`: OK.
  - `node --test test/*.test.cjs`: 94 tests, 93 pass, 0 fail, 1 skipped.
  - `flutter analyze`: 0 errors (148 info/warning issues).
  - `flutter test`: 90/90 passed.
  - `flutter build web`: OK.
  - `git diff --check`: clean.
  - No browser or Mailpit verification.

## Directory "Add …" buttons use the onboarding dialog (2026-12-18)

- In the Organisation and Builder workspaces, Add on the admin's own Sub-organisations, Builders and Sub-builders lists now opens `BusinessOnboardingDialog(fixedBusinessType: …)`, and the list reloads on close. Edit, Distributor/Super Admin directories and parent-view still use the existing form screens.
- Removed the old org-workspace create-form derivation, the dead `_field` helper and an unused import from `builders_screen.dart`.
- Tests: 3 new widget tests in `business_role_workspace_test.dart` (Sub-organisation with limit text and reload; Builder with reload; Sub-builder).
- Verification: `flutter analyze` 0 errors (144 existing info/warning issues); `flutter test` 78/78 passed; `git diff --check` clean. Backend not changed or re-run. No browser or Mailpit verification.

## Org/Builder white-label sidebar, trimmed menus, focused onboarding dialog (2026-12-18)
- Frontend changes:
  - `business_dashboard_kit.dart`: white-label header params.
  - `business_role_shell.dart`: brand resolution and Overview redirect; removed screens are no longer routed.
  - `business_role_config.dart`: child properties/people groups without projects, handover or invitations; quick actions; type titles.
  - `distributor_dashboard_screen.dart`: child paths, stat cards, attention rows, quick actions with limits and dialog modes.
  - `business_onboarding_dialog.dart`: `fixedBusinessType`/`existingOnly` modes.
  - `builders_screen.dart`, `invitations_screen.dart`, `users_screen.dart`, legacy org/builder dashboards: dialog modes.
  - `test/business_role_workspace_test.dart` rewritten (14 tests).
- Backend changes:
  - `distributors.service.ts`: branding resolution for builders and sub-organisations.
  - `test/business-role-authority.test.cjs`: branding checks.
- Verification:
  - Frontend: `flutter analyze` 0 errors (147 info/warning); `flutter test` 75/75 passed.
  - Backend: `node --test test/*.test.cjs`: 86 tests, 85 passed, 0 failed, 1 skipped.
  - No commit or push.

## Join request approve without invitation; rejection email (2026-12-18)
- Changes:
  - `business-onboarding.service.ts`: `createBusinessRecord` extracted.
  - `join-requests.service.ts`: transactional approve without invitation; rejection email.
  - `test/join-requests.test.cjs`: extended, plus a new reject test.
- Verification: backend `node --test test/*.test.cjs`: 85 tests, 84 passed, 0 failed, 1 skipped. `git diff --check` passed. No commit or push.

## Portal separation, join requests, list refresh, sign-up validation (2026-12-18)
- Backend changes:
  - `auth.service.ts`: `networkOf` resolver; independent-only Organisation/Builder portals; Distributor portal uses the same resolver.
  - `distributor-applications.service.ts`: `inDistributorNetwork` in the verify response.
  - `join-requests.service.ts`: password hash stripped from the list; approval email sent.
- Backend tests:
  - `business-role-authority.test.cjs`: new portal-separation test.
  - `join-requests.test.cjs`: list without hash; approval email; business and admin created.
  - `pre-push-safety.test.cjs`: network admin signs in via Distributor.
- Frontend changes:
  - `business_role_config.dart`: `join_requests` nav item, Distributor only.
  - `business_dashboard_kit.dart`: `navBadges`.
  - `distributor_shell.dart`: pending count and badge.
  - `join_requests_screen.dart`: `onPendingCount`.
  - `distributor_dashboard_screen.dart`: Join requests attention row.
  - `activate_invitation_screen.dart`: network-aware sign-in routing.
  - 6 screens: reload after any dialog close.
  - `organisation_portal_screen.dart`: validation and layout.
  - New `test/distributor_join_and_portals_test.dart` (9 tests).
- Verification:
  - Backend: build passed; `node --test test/*.test.cjs`: 84 tests, 83 passed, 0 failed, 1 skipped.
  - Frontend: `flutter analyze` 0 errors (147 info/warning); `flutter test` 68/68 passed; `flutter build web` passed.
  - Repository: `git diff --check` passed.
  - No commit or push.

## Pre-push safety and login-flow test update (2026-12-18)
- Frontend:
  - `business_login_flow_test.dart` rewritten for the approved Builder portal and 3-tab Distributor portal.
  - `activate_invitation_screen.dart` keeps the root route after activation (defect found by the updated test).
  - `business_role_workspace_test.dart` lint fix.
- Backend:
  - New `src/common/config/required-env.ts`.
  - `JWT_SECRET` and `MAIL_FROM_ADDRESS` fallbacks removed (`jwt.strategy.ts`, `auth.module.ts`, `mail.service.ts`); startup check in `main.ts`.
  - `seed.service.ts` reads `DEV_SUPERADMIN_*` and refuses without a password.
  - Swagger password example removed.
  - `Society` `@BeforeInsert` code generation; `residential.service.ts` uses the shared generator.
  - New `test/helpers/test-env.cjs` (wired into the isolated-db helper and 3 suites) and `test/pre-push-safety.test.cjs`.
- Repository:
  - `git rm --cached backend/saark_bms.sqlite.bak`.
  - `.gitignore` additions.
  - `.env.example` and `DEVELOPER_SETUP.md` updated.
- Verification:
  - Backend: build passed; `node --test test/*.test.cjs`: 83 tests, 82 passed, 0 failed, 1 skipped.
  - Frontend:
    - `flutter analyze`: 0 errors (146 issues: info/warning only).
    - `flutter test`: 59/59 passed.
    - `flutter build web`: passed.
  - Repository: `git diff --check` passed. No `.env`, `.sqlite` or `.bak` file is tracked or untracked-unignored.
  - No commit or push.

## Organisation / Builder role dashboards (2026-12-18)
- Pre-task checks:
  - `flutter analyze`: 0 errors (143 issues).
  - Backend: 1 failure (`SQLITE_BUSY`) from suites writing to the live developer database. Fixed with `test/helpers/isolated-db.cjs`.
- Backend changes:
  - `auth.service.ts`: issued portal for network admins.
  - `complaints.service.ts`: builder and sub-organisation scope.
  - New `test/business-role-authority.test.cjs`.
- Frontend changes:
  - New `business_role_config.dart` and `business_role_shell.dart`.
  - `organisation_shell.dart` and `builder_shell.dart` are now wrappers.
  - `distributor_shell.dart` uses the config and pushes child workspaces from search.
  - Role-aware `distributor_dashboard_screen.dart` and `settings_screen.dart`; `reports_screen.dart` gains `distributorScope`.
  - `business_dashboard_kit.dart`: banner, Partner-of line, role label.
  - New `test/business_role_workspace_test.dart`.
- Verification:
  - Backend: `npm run build` passed; `node --test test/*.test.cjs`: 80 tests, 79 passed, 0 failed, 1 skipped.
  - Frontend:
    - `flutter analyze`: 0 errors (145 issues; the 2 new ones are the repo-wide `material.dart` deprecation info).
    - `flutter test`: 57 passed, 2 failed (`business_login_flow_test.dart`; resolved in the follow-up checkpoint above).
    - `flutter build web`: passed.
  - Repository: `git diff --check` passed.
  - Not performed: authenticated browser and Mailpit checks. No commit or push.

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
- Fixed navigation in `distributor_shell.dart`, `societies_screen.dart`, `towers_screen.dart`, `residents_screen.dart` and `society_workspace_shell.dart`, and added `test/distributor_navigation_routing_test.dart` (3 tests).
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
- Tests: new `backend/test/resident-data-hardening.test.cjs` (9) and `frontend/test/societies_head_actions_test.dart` (4); the old resident-count test was updated to the new contract. Results: backend 56 passed/1 skipped; Flutter 25/25; analyze 0 errors; web build and `git diff --check` passed. Real SQL was validated on a disposable database copy only.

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
- Replaced the remaining Organisation Add/Edit modal with the dedicated [OrganisationFormScreen](./frontend/lib/screens/organisation_form_screen.dart). Distributor-directory parent selection remains available; Organisation workspaces pass a locked parent ID and display the parent name read-only. Existing Builder/Sub-builder forms now display inherited parent Builder and Organisation context and retain duplicate-submit protection.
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
- **Organisation & Builder Portals / Dashboards**: `BuildersModule`, `ProjectsModule`, `OrganisationDashboardScreen` (`frontend/lib/screens/organisation_dashboard_screen.dart`).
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

- Implemented the three approved business dashboard designs (Distributor Network Control Centre, Organisation Business Management Centre, Builder Property & Infrastructure Management) using shared `BusinessWorkspaceShell` and `BmsColors` in `frontend/lib/widgets/business_dashboard_kit.dart`.
- Connected all three dashboards to existing functional screens (`OrganisationsScreen`, `BuildersScreen`, `ProjectsScreen`, `SocietiesScreen`, `TowersScreen`, `DevicesScreen`, `EquipmentHistoryScreen`, `ResidentsScreen`, `MaintenanceScreen`, `InvitationsScreen`, `StaffScreen`, `ProjectHandoverScreen`, `HierarchyExplorerScreen`, `ReportsScreen`, `AuditLogsScreen`, `GlobalSearchScreen`, `SettingsScreen`) and honest awaiting-telemetry states.
- Flutter CLI checks and browser verification remain pending in an environment with Flutter in `PATH` and browser automation available.


## Phase 1 — Distributor Foundation, Navigation and Dynamic Data Accuracy (2026-12-14)

- **Root causes fixed in `frontend/lib/screens/distributor_dashboard_screen.dart`:**
  1. `assigned()` previously checked only `societyId` and `assignedTo`, omitting `organisationId`, `builderId`, `towerId`, and `flatId` allocations (causing `0 assigned · 12 unassigned` while portfolio cards showed assigned equipment).
  2. `Organisations Portfolio` and `Builders Portfolio` summed `societiesCount`/`devicesCount` from list items instead of aggregating from the scoped `societies` and `devices` lists, causing `0 properties` on both cards.
  3. `load()` used a single `Future.wait` that aborted all sections on any single endpoint failure (e.g., unauthenticated HTTP 400/401 in layout tests); replaced with per-endpoint `safeGet` so partial failures do not blank out available sections.
- **Verification status:** Implemented; `flutter analyze`, `flutter test`, `flutter build web`, and browser verification remain pending in an environment with Flutter in `PATH` and an active browser/DWDS session.


## Phase 1B — Equipment Management Business Rule Correction (2026-12-14)

- **Permanent business rule:** Only authorised SAARK platform administrators (`super_admin`) may register, configure, edit, assign, transfer, commission, or decommission equipment. Distributors and downstream business/operational roles have read-only equipment access and may only report issues.
- **Backend (`backend/src/devices/devices.controller.ts`):** Restricted `POST /devices` and `PATCH /devices/:id` to `@Roles(RoleName.SUPER_ADMIN)` only; preserved scoped `GET` read access.
- **Distributor Dashboard (`frontend/lib/screens/distributor_dashboard_screen.dart`):** Replaced `Register Equipment` and `Assign Equipment` Quick Actions with `View Equipment` and `Report Equipment Issue` (honest unavailable state), and replaced welcome banner `Assign Equipment` with `View Installed Equipment`.
- **Equipment Inventory (`frontend/lib/screens/devices_screen.dart`):** Hid `Add Device` and `Edit` controls for non-`super_admin` workspaces, providing read-only access to scoped equipment.
- **Verification status:** Implemented; `npm.cmd run build`, `node --test`, `flutter analyze`, `flutter test`, and `flutter build web` remain pending in an environment with Node and Flutter in `PATH`.


## Phase 2 — Distributor Business Network Management (2026-12-14)

- **Organisations Directory (`frontend/lib/screens/organisations_screen.dart`):**
  - Default `All` view groups Sub-organisations under their lead Organisations without duplicate child cards.
  - Added optional `Parent Organisation` selector in `_openForm()` for Distributor/SuperAdmin creation of Sub-organisations (while preventing re-parenting on Edit).
  - Added `_invite(org)` action (`POST /organisations/:id/invite-administrator`) on `BusinessPortfolioCard`.
- **Builders Directory (`frontend/lib/screens/builders_screen.dart`):**
  - Extended `_openForm([existing])` to support editing existing Builders (`PATCH /builders/:id`) and creating direct Distributor-managed Builders, Organisation-managed Builders, or Sub-builders under an eligible parent Builder.
  - Wired `onEdit` on `BusinessPortfolioCard`.
- **Verification status:** Implemented; `flutter analyze`, `flutter test`, `flutter build web`, `npm.cmd run build`, and browser verification remain pending in an environment with Flutter/Node in `PATH` and browser automation available.


## Phase 2B — Workspace Scoping and Business Network Functional Corrections (2026-12-14)

- **Selected-workspace scoping:** Updated `OrganisationShell` and `BuilderShell` to pass `organisationId`/`parentOrganisationId` and `builderId`/`parentBuilderId` to child directories; updated `OrganisationsScreen._load()` to filter to `parentOrganisationId` when opened inside an Organisation workspace; updated `BuilderDashboardScreen` to pass `builderId` to `/societies`, `/towers`, and `/devices`.
- **Dedicated full-page forms:** Created `frontend/lib/screens/organisation_form_screen.dart` and `frontend/lib/screens/builder_form_screen.dart` (replacing popup dialogs in `BuildersScreen`; `OrganisationsScreen` import added).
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
