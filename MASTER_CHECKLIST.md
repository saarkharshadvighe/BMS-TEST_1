# SAARK BMS master checklist

## Distributor onboards and oversees: Invite Administrator is the only way to add a business; view-only below (2026-12-19, newest)

- [x] Invite Administrator dialog: New business (default) | Existing business; 3 steps; type cards (pre-selected from the list pages); correct `create-business-with-admin` body; result text with Add another / Done. Widget-tested.
- [x] One entry point: no Add Organisation / Add Builder on the Distributor's Organisations, Builders or Overview pages; "Invite Administrator" there, on People & Access → Administrators and on Invitations. Widget-tested. `POST /organisations` and `POST /builders` return 403 for the Distributor. HTTP-tested.
- [x] Lists and Overview refresh after the dialog; "Invited · today" badge. Widget-tested.
- [x] Activation turns the business Active with the admin's name/email, invitation Accepted, hierarchy Active, no manual step; Overview 60 s refresh and refetch on focus; refresh buttons. Backend HTTP-tested (activation); refresh widget-tested via the dialog close.
- [x] Duplicate 409s: business name in network, pending email, existing account. HTTP-tested; dialog shows the message (widget-tested).
- [x] Distributor view-as is View only (banner; no add/edit/approve controls) and backend 403s on the listed create/edit endpoints; Org/Builder admins still 201/200. Widget- and HTTP-tested.
- [ ] Authenticated browser / Mailpit walkthrough of invite → activate → Active. Pending.

## Resident UI polish and society-code UX (2026-12-19)

- [x] Home/Water last cards scroll fully above the floating nav (nav height + 24 + inset). Widget-tested at 360×640 and 400×642.
- [x] One shared water source/feed per session; Home and Water show the same snapshot. Tested.
- [x] Resident's own tower name on Water and in the Report sensor hint. Tested.
- [x] Call society office shown only with a contact number; Report hint only after a category is picked. Tested.
- [x] Join hint "Society code (ask your Society Head)"; codes matched case-insensitively and trimmed (frontend + backend). Widget- and HTTP-tested.
- [x] Society code + Copy on society rows/cards, the overview page and the society workspace header. Implemented; overview, header and dialog widget-tested.
- [x] Add Resident popup picks the society and shows its code + Copy. Widget-tested.
- [x] Flat page "Approve pending request"; no-request message with code + Copy; Society Head "Add resident directly". Widget-tested.
- [ ] Authenticated browser / phone walkthrough. Pending.

## Remove / disable businesses and restored Network Hierarchy (2026-12-19, latest)

- [x] Resident redesign recovery check: already completed by a later agent; re-verified, nothing broken.
- [x] Disable / Enable Organisation, Builder and subs (authority per role, own business and outside branch refused). Disabled admins cannot sign in and existing sessions are rejected; "Disabled" badge. Implemented, backend- and widget-tested.
- [x] Remove (soft delete) only when no sub-businesses and no societies; blockers listed; type-the-name confirm; admin assignments disabled, pending invitations revoked, audit log, 5-child slot freed; hidden from lists, counts and hierarchy. Implemented, backend- and widget-tested.
- [x] ⋮ menu on cards and on the child-workspace (detail) top bar. Implemented and widget-tested (card); detail-view menu not widget-tested.
- [x] Original column Network Hierarchy restored for Distributor, Organisation and Builder using the scoped network tree, with "Open workspace". Implemented and widget-tested (Organisation scope).
- [ ] Authenticated browser walkthrough of remove/disable/hierarchy. Pending.

## Stage 2 • database stabilization and secure packaging (2026-12-19)

- [x] Ten ordered SQLite migrations with rollback on schema mismatch. Eight disposable upgrades preserved all existing records and passed repeat execution.
- [x] No automatic distributor during normal startup. Explicit development fixture and restart behavior tested.
- [x] Independent synthetic test databases. Backend build and two parallel runs passed 107/107 with zero skips. Flutter passed 117/117 and web built. Analyzer has 7 warnings and 157 info findings, zero errors.
- [x] Reviewed source allowlist and deterministic export validated. See [the runbook](docs/STAGE_2_OPERATIONS.md).
- [ ] Separate approval for live deployment, backup restore rehearsal, authenticated manual QA and historical exposure handling. Do not approve the existing synthetic application.

## Resident water and issue reporting (2026-12-19)

- [x] Resident Home, Water and Report: labelled demo source, missing/offline states, read-only pumps, reduced motion, gauge semantics, contrast checks and navigation at 360 and 430 px.
- [x] Latest report snapshot, category and location, Issues success path, scoped complaints and published notices. Resident device and simulation writes denied in HTTP tests.
- [x] Backend build and tests, Flutter analysis (zero errors), widget suite and web build. Browser reached Residential sign-in.
- [ ] Real-account browser walkthrough and physical phone dial/photo-picker checks remain unverified. Photo upload and live IoT integration are out of scope.

## Final onboarding rules (2026-12-19, final)

- [x] Only the Distributor invites administrators; Organisation/Builder workspaces have no invite buttons, Invite Admin action, Administrators/Invitations menu or "awaiting administrator" row; backend 403 for org/builder callers. Implemented, backend- and widget-tested.
- [x] Sub-organisations / Sub-builders have no login: invites return 400, no new sub admin accounts; parents add/edit subs and their societies (Belongs to dropdown, `PATCH /builders/:id`, branch checks). Implemented and backend-tested.
- [x] Society Head appointed with name, email, mobile and temporary password (Generate + confirm); one-time password dialog with Copy; credentials email with login URL; one active Head (Replace confirm); Reset password. Implemented, backend- and widget-tested.
- [x] Forced "Set your new password" on first sign-in; backend 403 until changed (migration 1710000008000). Implemented and tested.
- [x] Society Head adds a resident directly with a temporary password. Implemented and backend-tested (UI not widget-tested).
- [x] Resident home: My Flat, Motors & Pumps (read-only), Raise an Issue, My Issues, Profile/Logout; distributor brand or SAARK Living. Implemented and widget-tested.
- [x] Invitations page "No Material widget found" fixed; admin/invite action removed from tower/flat screens; sub cards hide the Sub-builders stat. Implemented and tested.
- [ ] Superseded: the earlier Invite Administrator item listing Sub-organisations/Sub-builders (now lead businesses only).
- [ ] Authenticated browser and Mailpit verification of the full click path. Pending.

## Add / invite Organisation and Builder blocker (2026-12-19, later)

- [x] Invite Administrator: selectable rows with visible selection, all own Organisations, Sub-organisations, Builders and Sub-builders with type labels, type filter, search, plain status words, automatic replacement note and flag. Implemented and widget-tested.
- [x] Add Organisation / Builder / Sub-organisation / Sub-builder: success snackbar, list refresh, "Invite administrator now" with pre-selection, server error shown next to Save. Implemented and widget-tested.
- [x] Backend create (Distributor, Org admin, Builder admin) and invite for each business type return 201 using the in-memory mail transport. Out-of-scope invites are refused. Implemented and backend-tested.
- [ ] Authenticated browser and Mailpit verification. Pending.

## Full-page Add, network scope, Society Head activation, test mail (2026-12-19)

- [x] Add Sub-organisation / Builder / Sub-builder use the Distributor's full-page form from both list pages and Quick Actions; parent locked and read-only; usage line; disabled at limit. Implemented and widget-tested.
- [x] Fixed-type dialog mode removed; Invite Administrator unchanged. Implemented.
- [x] Backend own-scope creation (parent from JWT, 403 for other parents, limit 5). Implemented and backend-tested.
- [x] Distributor sees its whole network by real chain; Organisation sees its own branch incl. its Builders' societies; other Distributors see nothing (societies, towers, complaints, users, resident counts, audit logs). Implemented and backend-tested.
- [x] `GET /hierarchy/network` tree with counts; Network Hierarchy page with node detail; Overview breakdown table. Implemented and tested.
- [x] Role-fitting titles, counts and chips on the Sub-organisations, Builders and Sub-builders pages. Implemented and widget-tested.
- [x] Society Head activation link opens the activation page and routes to the Society Head portal; no way back into the previous user's workspace. Implemented and regression-tested.
- [x] Society Head email, activation page and workspace branding follow the Distributor network. Implemented and tested.
- [x] Backend tests use an in-memory mail transport (nothing reaches Mailpit). Implemented and tested.
- [ ] Authenticated browser and Mailpit verification of the above. Pending.

## Directory Add buttons (2026-12-18)

- [x] Own Sub-organisations / Builders / Sub-builders lists: Add opens the fixed-type onboarding dialog and the list reloads on close. Implemented and widget-tested.
- [x] At the limit, Add is disabled with a reason tooltip. Implemented.
- [ ] Authenticated browser verification. Pending.

## Org/Builder white-label and menus (2026-12-18)
- [x] A–D sidebar header shows the Distributor's brand (network) or SAARK BMS (independent) with "{Business} · {Type}".
- [x] Workspace branding resolves for Builders, Sub-builders and parent-linked Sub-organisations (backend test).
- [x] Projects, Project Handover and Invitations removed from A–D menus, quick actions, stat cards and Attention rows; direct routes redirect to Overview.
- [x] Onboarding dialog: fixed type for "Add …" actions with limit line; disabled at the limit with the reason; Invite Administrator is existing-business only.
- [ ] Authenticated browser check with a real distributor logo and colour.

## Join request decisions (2026-12-18)
- [x] Approve: no invitation row or invitation email; user created from the stored password hash; approval email sent.
- [x] Reject: rejection email with business name and reason, under the Distributor brand.
- [ ] Pending invitation rows from approvals made before this fix remain (clean-up needs approval).

## Portal separation and join requests (2026-12-18)
- [x] Organisation/Builder portals only for independent businesses; network members refused with the Distributor message (resolved through parents).
- [x] Activation "Sign in" routes network businesses to the Distributor portal, independent ones to their own portal.
- [x] Distributor "Join requests" sidebar item with pending badge; Overview "Join requests (N)" (shown at 0); not visible to Org/Builder admins.
- [x] Approve sends the approval email; join request list no longer exposes password hashes.
- [x] Lists reload after any close of BusinessOnboardingDialog (7 call sites).
- [x] Organisation sign-up plain validation messages; sign-up form no longer clipped.
- [ ] Join rejection email not sent (not requested).
- [ ] Browser/Mailpit verification of approve → email → sign-in.

## Pre-push safety (2026-12-18, approved)
- [x] `backend/saark_bms.sqlite.bak` untracked (local file kept); `.gitignore` covers `*.sqlite`, `*.sqlite.bak`, `*.bak`, `.env`.
- [x] No default Super Admin password in source; seed refused without `DEV_SUPERADMIN_PASSWORD`; Swagger example cleaned.
- [x] `JWT_SECRET` and `MAIL_FROM_ADDRESS` required (fail fast, no fallbacks); documented in `.env.example` and `DEVELOPER_SETUP.md`.
- [x] Society code generated on creation (works immediately); test added.
- [x] Login-flow tests updated to the approved Builder portal and 3-tab Distributor portal; post-activation sign-in returns to the workspace again.
- [ ] Owner: create `backend/.env` from `.env.example` before restarting the backend.
- [ ] `.bak` file still exists in earlier Git history (no history rewrite).

## Organisation / Builder role dashboards (2026-12-18)
- [x] Single role config (`business_role_config.dart`) drives sidebar, allowed tabs and quick actions for Distributor, Organisation, Sub-organisation, Builder and Sub-builder.
- [x] A–D use the refined Distributor-style shell and Overview (hero, stat cards, Quick Actions, Attention Required), scoped to their own subtree.
- [x] Header "Partner of {Parent}" for own admin; "Viewing … as …" banner when opened by a parent; readable role labels.
- [x] A–D Settings: read-only business profile and branding; Reports hide the Distributors total.
- [x] Network admin sign-in via the Distributor portal issues the role's own portal (fixes 401 on every call).
- [x] Complaints scoped for Builder/Sub-builder and Organisation sub-tree.
- [x] Backend authority test: A–D refused distributor-only and equipment-write endpoints and other businesses (5/5).
- [x] DB-writing test suites isolated to a temporary database copy.
- [ ] Administrators, Staff, Lifecycle History, Residents and Reports are not filtered to the child when a parent views a child workspace.
- [ ] Clean-up of earlier test rows in the developer database (needs approval and a backup).
- [x] `business_login_flow_test.dart` updated to the approved portals (all Flutter tests pass).
- [ ] Authenticated browser verification for each role (Incognito) and Mailpit.

## Pre-push readiness audit (2026-12-16)
- [x] Fresh-clone reproduction in isolation (no owner database used); root causes confirmed (missing schema bootstrap, local-only accounts and demo data, undocumented environment and Mailpit, machine-specific test fixture).
- [x] `npm run db:init` safe initialiser (new databases only; Super Admin from environment variables); schema parity with the migrated database verified.
- [x] `npm run start:local`, complete `.env.example`, `DEVELOPER_SETUP.md` and README setup section.
- [x] Fresh-clone API workflow: distributor approval, organisation, sub-organisation, builder and sub-builder invitations, resend and revoke, Society Head, resident verification and approval (53/54 passed).
- [x] Fresh-clone UI logins (Super Admin, Distributor, Organisation, Builder) and demo-seed logins for every role.
- [x] `creation-workflow-e2e` test made portable (own fixtures); backend suite passes on a fresh clone (58 passed, 1 skipped).
- [ ] Society code is generated only at backend start (new Societies cannot be looked up until restart); fix pending approval.
- [ ] Remove the tracked `backend/saark_bms.sqlite.bak`, the default Super Admin password in `seed.service.ts`, and the JWT secret and personal sender fallbacks (pending approval).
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
- [ ] Full Flutter suite still contains the pre-existing broken `test/widget_test.dart`; focused workspace/branding tests pass.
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
