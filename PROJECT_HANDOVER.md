# SAARK BMS handover

## Distributor onboards and oversees: Invite Administrator is the only way to add a business; view-only below (2026-12-19, newest)

**Goal:** the Distributor onboards and oversees; it does not build. It adds an Organisation or Builder only through Invite Administrator (business + administrator together).

**1. Invite Administrator = add new business + invite (Distributor)**
- `BusinessOnboardingDialog` opens on a "New business" (default) | "Existing business" switch. New business: Step 1, type chosen from two choice cards (Organisation / Builder; required; pre-selected when opened from the Organisations or Builders page), business name, email, phone (10 digits), city, state, then optional office address, GSTIN and RERA (Builder only). Step 2: administrator full name, work email, mobile (10 digits), optional designation. Step 3: Review, then "Add business and send invite" (existing `POST /admin/invitations/create-business-with-admin`). The Existing business list (search, filters, plain status words, replacement note) is unchanged.
- Result: "Invitation sent to <email>. <Business> will become Active when <name> sets up their account." with "Add another" (keeps the type) and "Done".
- One shared opener, `showInviteAdministratorDialog`, used by: the Organisations and Builders list pages (type pre-selected), the Overview "Invite Administrator" quick action, People & Access → Administrators, and the Invitations page. Super Admin keeps the existing-business-only dialog. Organisation/Builder workspaces still never see it (the Administrators button is now also hidden unless the workspace may invite).

**2. One entry point**
- The Distributor's Organisations and Builders pages show "Invite Administrator" instead of "Add Organisation"/"Add Builder". The Overview quick actions no longer have Add Organisation/Add Builder (now: Invite Administrator, Explore Network, View Equipment, Report Equipment Issue). The Distributor can no longer reach the full-page create form; Edit stays for its own top-level businesses. The form is still used by Super Admin and by Organisation/Builder admins for their own branch.
- Backend: `POST /organisations` and `POST /builders` return 403 for `distributor_admin` ("…only through Invite Administrator…").

**3/4. After sending, and automatic update on acceptance**
- Lists and Overview counts reload when the dialog closes; the new business shows "Invited · today" (existing badge).
- `adminStatus` is computed live from the role assignment and the pending invitation, and activation already sets the invitation to Accepted and creates the admin assignment, so the business turns Active on every Distributor page with no manual step. Fixed: activation named the new account after the business. It now uses the invited person's name, recorded with the invite in the audit log (`adminName` and `invitationId` in `updated_values`; no schema change). Older invitations keep the previous behaviour.
- Organisations, Builders and Overview refetch when opened and when the app or tab regains focus (`RefetchOnResume`), and have a refresh button. The Overview also refreshes silently every 60 s while open. The Invitations and Hierarchy pages already had refresh buttons.

**5. Duplicate checks (409, before anything is created)**
- "A business with this name already exists in your network." (case- and space-insensitive, Organisations and Builders in the same distributor network, or in the organisation's branch for an independent Organisation).
- "This email already has a pending invitation." / "An account with this email already exists." The existing-business invite duplicate message now reads "This email already has a pending invitation. Resend it instead."

**6. Distributor view-as is read-only**
- Backend (HTTP layer, `@Roles` and controllers; services unchanged): `distributor_admin` gets 403 on creating Sub-organisations, Builders under an organisation and Sub-builders; editing Sub-organisations, Builders under an organisation or Sub-builders; creating or editing societies; tower and flat create, edit, delete and bulk generation; Head appoint, replace, reset and revoke (revoke was added for consistency); adding residents; and resident approve, reject and revoke. Kept: create through Invite Administrator, join-request approve/reject, admin invite/replace/resend/revoke, disable/enable/remove, editing its own top-level Organisations and Builders, and every read.
- Frontend: `AuthProvider.isDistributorOversight` (active workspace role, never the portal). The view-as banner reads "Viewing X as Y · View only · Back to Y", and the society workspace badge reads "Distributor View · View only". Hidden for the Distributor: Add Sub-organisation, Add Builder and Add Sub-builder (list buttons and Overview quick actions); Add Society and Edit society; Add, Edit and Delete Tower ("Manage Tower" becomes "View Tower"); Appoint, Replace, Reset and Revoke Head; Approve/Reject and Revoke on residents (requests and counts stay visible, marked "View only"); Add resident (the Residents Directory button becomes "Share society code"); Add User in the hierarchy explorer; and edit, disable and remove on businesses below its own. `SocietyPermissions` gained `viewPendingApprovals` (read) separate from `reviewMembership` (decide).
- Org/Builder admins and Society Heads keep all their actions (HTTP-tested).

**Files:** backend `src/common/helpers/distributor-oversight.helper.ts` (new), `organisations/organisations.controller.ts`, `organisations/organisations.service.ts`, `builders/builders.controller.ts`, `builders/builders.service.ts`, `societies/societies.controller.ts`, `towers/towers.controller.ts`, `flats/flats.controller.ts`, `residential/residential.controller.ts`, `business-onboarding/business-onboarding.service.ts`, `distributor-applications/distributor-applications.service.ts`; tests `network-scope.test.cjs` (Add-and-invite test now uses the invite endpoint; three new tests), `creation-workflow-e2e.test.cjs` (child creation now by the owning Organisation admin; Distributor 403s added). Frontend `providers/auth_provider.dart`, `widgets/business_onboarding_dialog.dart`, `widgets/refetch_on_resume.dart` (new), `widgets/business_role_config.dart`, `widgets/business_role_shell.dart`, `widgets/business_dashboard_kit.dart`, `widgets/society_workspace_shell.dart`, `screens/organisations_screen.dart`, `screens/builders_screen.dart`, `screens/distributor_dashboard_screen.dart`, `screens/invitations_screen.dart`, `screens/users_screen.dart`, `screens/societies_screen.dart`, `screens/towers_screen.dart`, `screens/residents_screen.dart`, `screens/hierarchy_explorer_screen.dart`, `screens/society_head_approvals_screen.dart`, `screens/society_operations_centre_screen.dart`, `screens/society_towers_flats_screen.dart`, `screens/society_flat_details_screen.dart`; tests `business_add_invite_test.dart`, `business_role_workspace_test.dart`, `society_workspace_screens_test.dart`, `societies_head_actions_test.dart`, `distributor_navigation_routing_test.dart`, `distributor_redesign_screens_test.dart`.

**No migration, no data changes.** Not done / limits: no authenticated browser or Mailpit walkthrough. The backend already running on :3000 has older code and must be restarted. The Distributor's lifecycle endpoints (disable/remove) for businesses below its own were left as they are in the backend (only hidden in view-as). The invitations table still has no name column; a proper `invitee_name` column would need an approved migration. Protected flows (category page, independent portals, Distributor Apply, resident registration, password rules, equipment) were not touched.

## Resident UI polish and society-code UX (2026-12-19)

**A. Resident UI polish (small fixes in `frontend/lib/resident`)**
- Home and Water scroll views now end with bottom padding = floating-nav height + 24 px + safe-area inset (`residentNavClearance` in `widgets/resident_nav.dart`), so the open-issue card and Society pumps scroll fully above the nav (tested at 360×640 and 400×642).
- One water source per app session (`selectWaterDataSource()` caches its instance), and the demo source shares one feed per tower: every screen, including one that starts listening later, gets the same latest snapshot. The 92%/67% vs 91%/68% difference came from the demo's 10-second jitter between visits; screens now always show the current shared reading.
- The tower label comes from the resident's membership (`residentTowerLabel`): "Tower B-3 overhead tank" on Water and in the Report sensor hint. The demo source no longer names a tower.
- "Call society office" was already shown only with a non-empty contact number; tests added for both cases. The Report sensor hint already appeared only after a category was picked (no gap) and updated on change; covered by tests.

**B. Society code UX**
- Join page hint: "Society code (ask your Society Head)". The code is trimmed and upper-cased in the app, and the backend lookup now matches `UPPER(TRIM(society_code))`, so any stored format/case (SOC-XXXXXX, DEMO-012, …) works.
- New `widgets/society_code_copy.dart` (code + Copy). Shown on society rows (Societies table, Builder and Organisation dashboard society cards), the society overview page (Society Operations Centre) and the society workspace header (Society Head dashboard header and parents opening a society).
- Residents Directory "Add Resident" popup: pick the society inside the popup, then see its code with Copy.
- Flat page: "Add Approved Resident" renamed to "Approve pending request". With no requests: "No one has requested this flat yet. Share the society code <code> with the resident." with Copy; a Society Head also gets "Add resident directly" there (existing dialog).

**Files:** frontend `resident/resident_shell.dart`, `resident/resident_home_screen.dart`, `resident/resident_water_screen.dart`, `resident/resident_report_screen.dart`, `resident/widgets/resident_nav.dart`, `resident/water/water_data_source.dart`, `resident/water/water_source_provider.dart`, `resident/water/water_snapshot.dart`, `widgets/society_code_copy.dart` (new), `widgets/society_workspace_shell.dart`, `widgets/directory_page_kit.dart` (optional `subtitleTrailing`), `screens/join_society_wizard_screen.dart`, `screens/societies_screen.dart`, `screens/society_operations_centre_screen.dart`, `screens/builder_dashboard_screen.dart`, `screens/organisation_dashboard_screen.dart`, `screens/residents_screen.dart`, `screens/society_flat_details_screen.dart`; tests `resident_app_test.dart`, `society_workspace_screens_test.dart`, `distributor_redesign_screens_test.dart`, `society_code_join_test.dart` (new). Backend `residential/residential.service.ts` (lookup) and `test/pre-push-safety.test.cjs`.

**No migration, no data changes.** Not verified: authenticated browser walkthrough and real-phone checks; the running :3000 backend needs a restart for the case-insensitive lookup.

## Remove / disable businesses and restored Network Hierarchy look (2026-12-19, latest)

**Step 0 (recovery check):** the interrupted resident redesign had already been completed by a later agent (see "Resident water and issue reporting" below). Re-verified: nothing broken, every resident spec item present, no duplicate implementation added.

**Task A: Disable / Enable / Remove Organisations, Builders and their subs**
- Authority (backend `assertCanManageBusiness`, mirrored in the UI by `canManageBusiness`): Super Admin anything; Distributor anything in its own network; Organisation admin its sub-organisations and builders/sub-builders in its branch; Builder admin its sub-builders. Never one's own business, never outside the branch (403).
- New endpoints on `organisations` and `builders`: `GET :id/removal-check`, `PATCH :id/status {isEnabled}`, `DELETE :id {confirmName}`.
- Disable is reversible. The administrator cannot sign in: login returns 403 `BUSINESS_DISABLED` with a clear message, and the JWT strategy rejects existing sessions. Disabling an organisation also blocks builder admins under it. Cards show a "Disabled" badge.
- Remove is a soft delete (`deleted_at`, `is_enabled=0`), allowed only with no active sub-businesses and no societies; otherwise 409 `HAS_CHILDREN` with a summary such as "1 society with 20 residents". The user must type the exact business name. On remove: the business's admin role assignments are disabled, pending invitations are revoked, an audit log (`REMOVE_BUSINESS`) is written and the 5-child slot is freed. Devices attach only to towers under societies, so a removable business has no devices to unassign (recorded as `devicesUnassigned: 0`).
- Lists, counts, capacity bars, dropdowns and `/hierarchy/network` already filter `deleted_at IS NULL`, so removed businesses disappear everywhere.
- UI: a ⋮ "More actions" menu next to the edit pencil on Organisation/Builder cards, and in the top bar of a child workspace opened by a parent (the detail view). Lists reload after returning from a detail view.
- Files: backend `src/common/helpers/business-lifecycle.helper.ts` (new), `src/business-lifecycle/*` (new), `organisations.controller.ts`, `builders.controller.ts`, `organisations.module.ts`, `builders.module.ts`, `auth.service.ts`, `jwt.strategy.ts`, `test/business-removal.test.cjs` (new). Frontend `core/api_client.dart` (DELETE with body), `widgets/business_lifecycle_actions.dart` (new), `widgets/business_portfolio_kit.dart`, `widgets/business_dashboard_kit.dart` (`headerActions` slot), `widgets/business_role_shell.dart`, `screens/organisations_screen.dart`, `screens/builders_screen.dart`, `test/business_lifecycle_actions_test.dart` (new).
- **No migration** (`is_enabled` and `deleted_at` already exist on both tables).

**Task B: original Network Hierarchy look restored**
- Distributor, Organisation and Builder workspaces show the original column explorer (`HierarchyExplorerScreen`, the Super Admin one) again, in a new `networkScoped` mode that reads the scoped `GET /hierarchy/network` tree instead of the Super Admin list endpoints. The Distributor sees its whole network; Organisation/Builder admins see only their branch (columns above the root are hidden); removed businesses are not returned. Towers and devices still load from their existing endpoints. Rows show real counts and "Disabled" where applicable, and businesses/societies below the root have an "Open workspace" button. The "Device" add button is shown only to Super Admin (equipment authority).
- `network_tree.dart` is still used by the workspace overview (totals and breakdown table), so it was kept; the old tree/detail screen classes were removed from it. Test updated in `business_role_workspace_test.dart`.

**Not done / limits:** no authenticated browser or Mailpit walkthrough; the backend already running on :3000 runs older code and must be restarted to serve the new endpoints. Dev-data cleanup remains on hold.

## Stage 2 • database stabilization and secure packaging (2026-12-19)

The ten SQLite migrations now share backend/src/database/migration-registry.ts. Fresh creation and upgrades verify schema and history before commit. Existing rows and credentials were preserved in disposable rehearsals. Normal startup no longer creates a distributor. The sample network requires both development mode and explicit fixture opt-in. Existing records are untouched. Use [the Stage 2 runbook](docs/STAGE_2_OPERATIONS.md) for migrations, isolated tests and reviewed source exports.

Backend build passed, 107/107 backend tests passed twice with parallel workers, Flutter tests passed 117/117, and web build passed. Analysis reported 0 errors, 7 warnings and 157 info findings. Source ZIP verification included all ten migrations and ten Resident source files. No live upgrade was performed. Exclude the existing synthetic application from all approvals. Authenticated Mailpit and device walkthroughs are still pending. Login, onboarding, hierarchy, approval, role permissions, dashboards and telemetry were unchanged.

## Resident water and issue reporting (2026-12-19)

Continued the existing Flutter resident Home, Water and Report screens. The single demo switch is selectWaterDataSource() in frontend/lib/resident/water/water_source_provider.dart. Only water and pump readings are simulated. Membership, profile, office contact, published notices and complaints use existing services. Reports follow stream changes while open and include the latest available nonempty snapshot, category and location. Demo snapshots are explicitly marked. No controls or hardware integration.

Updated resident shell, home, water, report, theme, navigation and gauge semantics; adjusted resident and onboarding widget tests. Backend complaints now filter by active society, flat and resident; notices permit only published, current notices in the resident's own society. Residents cannot toggle shared simulation. Extended society-head-credentials HTTP tests. No new migration, login, registration, other dashboard or development data changes.

Photo selection is local only, not uploaded. Notice read state lasts for the session. Browser verified through Residential sign-in only; authenticated flows tested separately with widgets and isolated HTTP tests. See DEVELOPMENT_PROGRESS.md for results.

## Final onboarding rules: credential-based Society Heads, parent-managed subs, simplified resident app (2026-12-19, final)

**What changed and why (owner's final onboarding rules A–F):**
- **Only the Distributor invites administrators.** Organisation/Builder workspaces no longer have invite buttons, person-add icons, the Invite Admin quick action, the "Businesses awaiting an administrator" row or the Administrators/Invitations menu entries (Staff & Technicians stay). Backend: the invite endpoints (`organisations|builders/:id/invite-administrator`, `admin/invitations/create-business-with-admin`, `invite-admin-to-existing-business`) accept only Super Admin / Distributor; org/builder callers get 403. Resending admin invitations is refused to org/builder callers.
- **Sub-organisations and Sub-builders have no login.** New invites for them return 400 ("no login"); `POST /users` refuses new sub-builder admins and admins for sub-organisations. Existing sub admin accounts were left untouched. The Invite dialog lists lead Organisations/Builders only, and sub cards hide the administrator badge, invite actions and the empty "Sub-builders/Sub-orgs" stat.
- **Parents manage their subs.** New branch resolver (`resolveBranchChain`/`assertInBranch` in `network.helper.ts`) walks society → builder → parent builder → organisation → parent organisation → distributor. Org admin may create Builders under its sub-organisations and Societies under any sub; Builder admin under its sub-builders. New `PATCH /builders/:id` (branch-checked; parent changes refused). The org admin's builder list now covers the whole subtree (incl. sub-builders). The Add Society form has a **Belongs to** dropdown (own business + subs).
- **Society Head appointed with credentials.** `POST /societies/:id/appoint-head` (Super Admin, Organisation admin, Builder admin; branch-checked; Distributor only views) takes name, email, mobile and a temporary password (12+), creates the user and `society_admin` assignment, sets `mustChangePassword`, revokes old pending Head invitations, and emails login email + temporary password + society name/code + `#/society-head` login URL (distributor brand in a network, else SAARK BMS). One active Head per society: 409 `HEAD_EXISTS` unless `replace: true` (old assignment disabled, history kept). New `POST /societies/:id/head/reset-password`. The password is never logged, audited or returned by list APIs; the UI shows it once with Copy.
- **Forced password change.** New `users.must_change_password` column; `POST /auth/change-password`; `JwtAuthGuard` returns 403 `PASSWORD_CHANGE_REQUIRED` on every route except `/auth/me`, `/auth/change-password` and the branding endpoint until it is changed. Frontend shows "Set your new password" before any workspace.
- **Society Head workspace:** "Add resident directly" (`POST /residential/residents`, Society Head only, own society's flats; temporary password 8+, must change at first sign-in). Equipment stays read-only; complaints keep Submitted → In progress → Resolved.
- **Resident app:** four large cards (My Flat, Motors & Pumps read-only, Raise an Issue, My Issues) plus Profile/Logout; brand = distributor name in a network, otherwise "SAARK Living". Self-registration with society code + Head approval is unchanged.
- **Bugs:** (1) "No Material widget found" on Invitations: `DpPage` now provides a `Material`, and the tower/flat sheet pushes Invitations inside a `Scaffold`. (2) The admin/invite action was removed from the tower/flat screens. (3) Sub-level cards hide the "Sub-builders/Sub-orgs" stat.
- Society Head login page: `#/society-head` opens the sign-in form directly; footer now reads "Your login is provided by your builder or organisation. Contact them if you can't sign in."; the form scrolls on short screens.

**Migration:** `1710000008000-UserMustChangePassword` (idempotent; adds `users.must_change_password boolean NOT NULL DEFAULT 0`). Applied to the local dev DB after a backup (`backend/saark_bms.sqlite.pre-must-change-password-20261219.bak`, byte-identical copy). It is recorded in the `migrations` table, and all existing users have 0. No records were deleted or reseeded.

**Files:**
- Backend: `common/helpers/network.helper.ts`, `common/helpers/password-policy.ts` (new), `common/guards/jwt-auth.guard.ts`, `database/migrations/1710000008000-UserMustChangePassword.ts` (new), `scripts/init-dev-db.ts`, `users/entities/user.entity.ts`, `users/users.service.ts`, `auth/auth.service.ts`, `auth/auth.controller.ts`, `auth/jwt.strategy.ts`, `mail/mail.service.ts`, `societies/societies.service.ts`, `societies/societies.controller.ts`, `builders/builders.service.ts`, `builders/builders.controller.ts`, `organisations/organisations.controller.ts`, `organisations/organisation-onboarding.service.ts`, `business-onboarding/business-onboarding.controller.ts`, `business-onboarding/business-onboarding.service.ts`, `distributor-applications/distributor-applications.service.ts`, `residential/residential.service.ts`, `residential/residential.controller.ts`.
- Backend tests: `test/society-head-credentials.test.cjs` (new); updated `network-scope`, `creation-workflow-e2e`, `business-onboarding`.
- Frontend: `main.dart`, `providers/auth_provider.dart`, `widgets/app_shell.dart`, `screens/force_password_change_screen.dart` (new), `widgets/appoint_society_head_dialog.dart` (new), `widgets/add_resident_direct_dialog.dart` (new), `screens/societies_screen.dart`, `screens/society_head_approvals_screen.dart`, `widgets/society_workspace_shell.dart`, `screens/society_form_screen.dart`, `screens/residents_screen.dart`, `screens/residential_dashboard_screen.dart`, `screens/operations_portal_screen.dart`, `screens/distributor_dashboard_screen.dart`, `widgets/business_role_config.dart`, `widgets/business_portfolio_kit.dart`, `screens/organisations_screen.dart`, `screens/builders_screen.dart`, `widgets/business_onboarding_dialog.dart`, `widgets/directory_page_kit.dart`, `widgets/contextual_users_sheet.dart`, `screens/tower_details_screen.dart`, `widgets/tower_workspace_sheet.dart`, `screens/builder_dashboard_screen.dart`, `screens/organisation_dashboard_screen.dart`.
- Frontend tests: `test/final_onboarding_rules_test.dart` (new); updated `societies_head_actions_test`, `business_role_workspace_test`, `business_add_invite_test`.

**Remaining limitations / not done:**
- No authenticated browser or Mailpit verification was done. The backend on :3000 that was already running uses the old code; restart it to pick up these changes (the migration is already applied).
- Old Society Head activation links that were already sent still work. Sub admin accounts that already exist were not disabled.
- Complaints start as "Submitted" (shown as open); the status names were not changed.
- `builder_dashboard_screen.dart` / `organisation_dashboard_screen.dart` are not constructed anywhere; only their invite buttons were removed.
- The dev-data cleanup (inventory step) is still on hold; nothing was deleted.

## Distributor cannot add or invite Organisation/Builder: blocker fix (2026-12-19, later)

**Reproduced first.** All endpoints were called on a temporary copy of the development database, as the Bajaj Distributor admin, a Bajaj Organisation admin and a Builder admin. Every call returned 201: Distributor create Organisation and create Builder, Org admin create Sub-organisation and create Builder, Builder admin create Sub-builder, and invite to an existing business. The backend was not the cause. The causes were in the Flutter UI:

- **Invite Administrator dialog (step 1):**
  - The list sat in a 220 px box with all organisations first, so builders were below the fold and looked missing.
  - A selected row only changed text colour.
  - Status showed raw values (`active`, `invited`, `none`), and a "—" appeared for every missing city.
  - Selecting a business that already had an administrator required a hidden "Replace the current administrator" checkbox. Without it, Continue stayed blocked with a validation error.
  - The row tap itself worked in widget tests. The "Select a business" report could not be reproduced outside these causes.
- **Add Organisation / Builder pages:**
  - Save had no success feedback.
  - A server error (for example, a duplicate name) appeared only at the top of a long form, usually off-screen. That looked like a silent failure.
  - List-shaped validation messages were shown as `[a, b]`.

**Changes:**

- **Dialog:**
  - Selectable rows: full-row tap, teal border and fill, radio icon.
  - Type labels: Organisation, Sub-organisation, Builder, Sub-builder.
  - The city is shown only when present.
  - Plain status labels: Administrator active, Invite pending, Replacement pending, No administrator.
  - Rows are sorted by type then name, with All / Organisations / Builders filter chips that show counts.
  - The list is taller, search covers name and city, and an empty-result message is shown.
  - For a business with an administrator, the note "This will replace the current administrator after the new one activates." appears and `replace: true` is sent automatically.
- **Add forms:**
  - The server message is shown next to Save (`form-error`) plus a SnackBar.
  - A create pops the new record. The caller reloads the list and shows "Organisation "X" created" with an **Invite administrator now** action, which opens the invite dialog with the new business pre-selected.
  - This applies to directory Add buttons, Quick Actions and the Org/Builder own-scope Add.
- **ApiClient:** list-shaped validation messages are joined into a readable sentence, and a non-JSON error body no longer crashes.
- **Backend security fix in `invite-admin-to-existing-business`:**
  - An Organisation admin can invite only to builders under its own organisation or sub-organisations.
  - A Builder admin can invite only to its own builder or its sub-builders, and never to organisations.
  - Before this fix those cases had no scope check.

**Files:**
- `frontend/lib/widgets/business_onboarding_dialog.dart`
- `frontend/lib/widgets/add_business_page.dart`
- `frontend/lib/screens/organisation_form_screen.dart`
- `frontend/lib/screens/builder_form_screen.dart`
- `frontend/lib/screens/organisations_screen.dart`
- `frontend/lib/screens/builders_screen.dart`
- `frontend/lib/core/api_client.dart`
- `backend/src/business-onboarding/business-onboarding.service.ts`
- Tests:
  - new `frontend/test/business_add_invite_test.dart`
  - one new test in `backend/test/network-scope.test.cjs`

**Not done / limitations:**
- Authenticated browser and Mailpit verification was not performed.
- No database, migration, authentication or protected-flow changes.
- The separate Invitations-page invite (dropdown-based) is unchanged.

## Full-page Add flow, network scope and tree, Society Head activation fix, no test emails (2026-12-19)

**What changed and why**
- **Add Sub-organisation / Builder / Sub-builder:** the popup is replaced by the Distributor's full-page form (`OrganisationFormScreen` / `BuilderFormScreen`), opened with `Navigator.push` from both the list-page Add buttons and the Overview Quick Actions (`widgets/add_business_page.dart`). In Organisation/Builder workspaces the parent is locked to the admin's own business and shown as read-only text ("Under {business} · {Distributor} network"), with "X of 5 … used" when a limit applies. At the limit, Add is disabled and a tooltip gives the reason. After saving, the page pops and the list or dashboard reloads. The Distributor Quick Actions use the same pages. `BusinessOnboardingDialog` fixed-type mode was removed. Invite Administrator (existing businesses) is unchanged. The Distributor form has no administrator section, so none was added: administrators are still invited afterwards with Invite Administrator.
- **Backend creation scope:** `POST /organisations` already forced an Organisation admin's parent to its own organisation (403 for another parent or distributor, 400 at 5). `POST /builders` now defaults a lead Builder admin's parent to its own builder (from the JWT); other parents get 403, sub-builder admins get 403, and the limit is 5. Builders under an organisation have no limit (unchanged).
- **Data scope:** a new shared helper `common/helpers/network.helper.ts` (`businessScopeSql`, `resolveNetworkDistributorId`, `resolveNetworkBrandName`) drives the societies, towers, complaints, users, resident counts and audit-log lists:
  - Distributor: everything whose real chain (org → sub-org → builder → sub-builder) resolves to it.
  - Organisation: itself, its Sub-organisations, and their Builders and Sub-builders, including those Builders' societies (previously missed).
  - Builder: itself and its Sub-builders.
  - Fixed: a Builder admin no longer sees its whole organisation's activity log. The assignment's `organisationId` used to be used for that.
- **Aggregate tree:** new `GET /hierarchy/network`. It returns a tree rooted at the signed-in business, with counts per node (sub-businesses, societies, towers, flats, residents, devices, open issues) and administrator status (Active / Invited / Not appointed). No personal data.
- **Frontend network views:**
  - New `widgets/network_tree.dart`: Network Hierarchy page with a tree and per-node counts. Selecting a node shows its detail (status, administrator, counts, recent activity, Open workspace). Used by the Distributor and Organisation/Builder workspaces; Super Admin keeps `HierarchyExplorerScreen`.
  - The Overview now shows network totals and a per-business breakdown table.
  - The Sub-organisations, Builders and Sub-builders pages have role-fitting titles and counts ("X of 5 sub-organisations"), and inapplicable chips and stat cards were removed.
- **Bug (Society Head activation opened the Organisation dashboard), root cause:** the invitation link is `…/#/activate-account?token=…`. On Flutter web the browser path overrides `initialRoute` and keeps the query string. It never matched the `routes` key `/activate-account`, so Flutter fell back to `/` (home), which showed whoever was already signed in, for example the Organisation admin who appointed the head.
  - Fix: `onGenerateRoute` matches on the path (`activationRouteFor` in `main.dart`).
  - The "signed in as …" prompt now only offers "Continue as new user" (signs out). The old Cancel returned to the previous user's workspace. The invited account itself may stay signed in.
  - Routing after activation is by the invited role only: Society Head goes to the Society Head portal. Staff/Technician (no portal yet) return to the start page instead of the Distributor portal. Residents don't use this screen.
- **Society Head branding:**
  - `/invitations/verify` returns `brandName` and a correct `inDistributorNetwork`. Society Head invites store the society id in `distributorId`, which previously always meant "network".
  - The Society Head email uses the Distributor brand inside a network (subject, header, "{Distributor} via SAARK BMS"); independent networks keep SAARK BMS.
  - Workspace branding for a Society Head of a Builder society previously failed with "hierarchy is inconsistent" (it looked up a null organisation). It now follows the chain.
- **Tests never send email:** `MAIL_TRANSPORT=test` (forced by `backend/test/helpers/test-env.cjs`, which every backend test file now loads) gives MailService an in-memory transport. Nothing reaches SMTP or Mailpit. Dev and production are unchanged (variable unset).

**Files:**
- Backend:
  - New: `src/common/helpers/network.helper.ts`, `test/network-scope.test.cjs` (8 tests).
  - Changed: `src/mail/mail.service.ts`, `src/distributor-applications/distributor-applications.service.ts`, `src/societies/societies.service.ts`, `src/distributors/distributors.service.ts`, `src/builders/builders.service.ts`, `src/towers/towers.service.ts`, `src/complaints/complaints.service.ts`, `src/users/users.service.ts`, `src/audit-logs/audit-logs.service.ts`, `src/hierarchy/hierarchy.service.ts`, `src/hierarchy/hierarchy.controller.ts`, `test/helpers/test-env.cjs`, `test/business-role-authority.test.cjs`, plus a `test-env` require at the top of every `test/*.test.cjs`.
- Frontend:
  - New: `lib/widgets/add_business_page.dart`, `lib/widgets/network_tree.dart`, `test/society_head_activation_test.dart` (8 tests).
  - Changed: `lib/main.dart`, `lib/screens/activate_invitation_screen.dart`, `lib/screens/organisation_form_screen.dart`, `lib/screens/builder_form_screen.dart`, `lib/screens/organisations_screen.dart`, `lib/screens/builders_screen.dart`, `lib/screens/distributor_dashboard_screen.dart`, `lib/screens/organisation_dashboard_screen.dart`, `lib/screens/builder_dashboard_screen.dart`, `lib/widgets/business_onboarding_dialog.dart`, `lib/widgets/distributor_shell.dart`, `lib/widgets/business_role_shell.dart`, `test/business_role_workspace_test.dart`.

**Limitations / not done**
- No authenticated browser or Mailpit verification was done.
- Detail endpoints (`/societies/:id` and others) still check the stored `distributorId`. A read-only check of the dev DB found 0 rows where it differs from the chain. No data was changed.
- Flats and residents are reached through the society workspace (Open workspace); the tree stops at towers and shows flat and resident counts.
- Old Pending invitation rows and the existing dev-DB test records are untouched.

## Directory "Add …" buttons use the onboarding dialog (2026-12-18)

- **What changed:** In the Organisation and Builder workspaces, the Add button on the admin's own Sub-organisations, Builders and Sub-builders list pages now opens `BusinessOnboardingDialog` in fixed-type mode (`SUB_ORGANISATION` / `BUILDER` / `SUB_BUILDER`), the same dialog the Quick Actions use. The list reloads whenever the dialog closes. When the 5-child limit is reached the button is disabled and a tooltip gives the reason.
- **Why:** There should be one create flow, with the same limits and copy as the Quick Actions.
- **Files:** `frontend/lib/screens/organisations_screen.dart`, `frontend/lib/screens/builders_screen.dart` (old org-workspace create-form logic, a dead `_field` helper and an unused import removed), `frontend/test/business_role_workspace_test.dart` (3 new tests).
- **Deliberately kept:** `OrganisationFormScreen` / `BuilderFormScreen` are still used for Edit, for the Distributor and Super Admin directories, and when a parent admin views a child's lists. The dialog creates with the signed-in admin's own authority, so it cannot create under someone else's business.
- **Limitations:** No browser or Mailpit verification was done.

## Organisation/Builder white-label sidebar, trimmed menus, focused onboarding dialog (2026-12-18)
- **Sidebar header (A–D):**
  - Inside a Distributor network: the Distributor's brand (its display name if set, otherwise its company name; its logo and colour), with the subtitle "{Business} · {Organisation|Sub-organisation|Builder|Sub-builder}".
  - Independent businesses: "SAARK BMS" with the same subtitle.
  - The top-bar "Partner of" line and the Open Workspace banner are unchanged. The Distributor's own header is unchanged (opt-in `sidebarTitle`/`sidebarSubtitle`/`sidebarLogoUrl`/`sidebarAccent` on `BusinessWorkspaceShell`).
  - **Backend fix needed for this:** `/distributors/workspace/branding` failed for Builder/Sub-builder admins and returned SAARK for sub-organisations linked only through their parent. It now resolves the distributor through the builder, parent builder, organisation and parent organisation chain (`distributors.service.ts`).
- **Removed from A–D (navigation only; screens and endpoints kept for the Distributor):**
  - Projects, Project Handover and Invitations sidebar items.
  - Create Project and Initiate Handover quick actions.
  - Project, handover and invitation-list stat cards and Attention rows. A new "Businesses awaiting an administrator" row counts child businesses whose admin is invited, expired, not sent or missing, and opens their list (pills and Resend).
  - The dashboard no longer fetches projects, handovers or invitations for A–D.
  - A removed route opened directly goes to Overview.
- **BusinessOnboardingDialog:**
  - `fixedBusinessType` (all "Add …" quick actions, Distributor included): new-business form only, no toggle or chips, title "Add {Type}", limit line such as "0 of 5 sub-organisations used".
  - At the limit, the quick action is disabled with the backend's reason as a tooltip.
  - `existingOnly` (every "Invite Administrator", including the Invitations and Users pages and the list-row invite): existing businesses only.
  - The generic constructor still shows the toggle and chips; no screen currently uses it. Each data source loads independently, so Sub-builder admins (no creatable types) can open Invite Administrator.
- **Not done:**
  - The directory pages' own "Add Sub-organisation" create form (separate from the dialog) is unchanged.
  - The legacy `OrganisationDashboardScreen` and `BuilderDashboardScreen` (unused by the shells) were only switched to the fixed-type dialog.
  - Browser check of real distributor logos not performed.

## Join request approve without invitation; rejection email (2026-12-18)
- Approve no longer creates an invitation row or sends the "Set up your account" email.
- In one transaction, approve now:
  - creates the business through `BusinessOnboardingService.createBusinessRecord` (the business-creation part, newly extracted; `createBusinessWithAdmin` reuses it unchanged);
  - creates the user from the stored password hash (`emailVerified=false`; an existing account is reused);
  - creates the admin assignment and marks the request APPROVED.
- It then writes the audit entry and sends the approval email.
- Reject now sends the existing rejection email ("Update on your request to join {Distributor}", from "{Distributor} via SAARK BMS", with the business name and the reason if given).
- Earlier approvals: requests approved before this change already have Pending invitation rows. They were left untouched (no data mutation without approval).
- Tests: `backend/test/join-requests.test.cjs` (approve assertions extended; new reject test).

## Portal separation, Distributor join requests, list refresh, sign-up validation (2026-12-18)
- **A. Independent vs network portals (corrects the earlier rule):**
  - The Organisation and Builder portals now accept only INDEPENDENT businesses. A business is in a network when the assignment, the business, its parent organisation, its parent builder or its owning organisation has a distributor (`auth.service.ts` `networkOf`).
  - Network members are refused with "Your business is part of {Distributor}'s network. Sign in from Distributor on the business category page."
  - The Distributor portal uses the same resolver, so businesses linked only through a parent are now accepted there too. The independent refusal message is unchanged.
  - `/invitations/verify` returns `inDistributorNetwork`. The activation "Sign in" button sends network businesses to the Distributor portal and independent ones to the Organisation or Builder portal; Society Head is unchanged.
  - Independent sign-up and apply logic were not changed.
- **B. Join requests:**
  - Distributor-only sidebar item under Business Network, with a pending-count badge, opening `JoinRequestsScreen`. The badge updates after Approve or Reject.
  - Overview Attention Required shows "Join requests (N)", including when N is 0.
  - Approve already created the business and the admin assignment. It now also sends the existing join-approval email under the distributor's branding; it was never called before.
  - **Security fix:** the list endpoint returned each applicant's password hash to the browser. It is now stripped.
  - The dev database holds 3 PENDING requests (read-only count), some of which may be test rows.
- **C.** All 7 places that open `BusinessOnboardingDialog` reload their data whenever the dialog closes, not only when it returns `true`.
- **D. Organisation sign-up:**
  - Plain frontend messages for name, full name, email, username spaces and password length; network errors show a plain sentence. Backend rules are unchanged.
  - The sign-up form overflowed its fixed 360px panel and clipped the Create button. The panel is now 410px and the card scrolls when the keyboard is open.
- **Not done:**
  - Join rejection emails are still not sent; only approval was requested.
  - Approve also sends the standard invitation email from `createBusinessWithAdmin` (existing behaviour).
  - Authenticated browser and Mailpit checks not performed. No commit or push.

## Pre-push safety and login-flow test update (2026-12-18, approved)
- **Why:** the owner approved the pending pre-push fixes and confirmed that the Builder portal and the 3-tab Distributor portal are intended behaviour.
- **Login flow (`frontend/test/business_login_flow_test.dart`):**
  - Updated to the approved behaviour: the Builder card opens the independent `BuilderPortalScreen` (sign-in only, no Apply or Join tabs), and the Distributor portal shows Sign in | Apply | Join a Distributor.
  - The update exposed a real defect. After activation, "Sign in" replaced the entire route stack, including the app's auth-aware root, so a newly activated administrator who signed in stayed on the portal screen. `activate_invitation_screen.dart` now keeps the root route (`(r) => r.isFirst`) and still removes the activation page. The test guards this.
- **Repository hygiene:**
  - `backend/saark_bms.sqlite.bak` removed from tracking with `git rm --cached`. The local file is kept.
  - `.gitignore` now also covers `*.bak`, `*.sqlite.bak` and SQLite journal/WAL/SHM files.
  - The file remains in earlier commits; history was not rewritten.
- **No default credentials or secret fallbacks:**
  - `seed.service.ts` no longer contains a password. The first Super Admin is seeded only into an empty database, from `DEV_SUPERADMIN_PASSWORD` (12+ characters; optional `DEV_SUPERADMIN_EMAIL`/`USERNAME`/`NAME`, same names as `db:init`). Otherwise it logs a clear refusal and creates nothing.
  - The Swagger login example no longer shows a password.
  - New `backend/src/common/config/required-env.ts`. `JWT_SECRET` and `MAIL_FROM_ADDRESS` are required with no fallback. `main.ts` fails fast at startup naming the missing variables. The JWT module reads the secret at module creation. The personal sender fallback was removed from every mail function.
  - `.env.example` and `DEVELOPER_SETUP.md` document the required variables.
  - **Owner action:** no `backend/.env` exists on this machine, so the currently running backend uses the old fallbacks. Before the next restart, copy `.env.example` to `.env`, set `JWT_SECRET` and `MAIL_FROM_ADDRESS`, and start with `npm run start:local`. The new secret signs everyone out once.
  - Tests use `backend/test/helpers/test-env.cjs` (test-only values; real values are never used).
- **Society code on creation:** `Society` has a `@BeforeInsert` hook (shared `generateSocietyCode()`, same `SOC-XXXXXX` format), so every new Society is immediately usable for resident lookup. The startup backfill for old rows is unchanged.
- **New test:** `backend/test/pre-push-safety.test.cjs` covers:
  - creating a Society over real HTTP, then resident lookup without a restart;
  - required secrets with no fallback;
  - seed refusal and no password literal.
- **Not done / limitations:**
  - `POST /societies` still accepts a client-supplied `societyCode` (existing `dto: any`). The hook only fills a missing code.
  - Authenticated browser and Mailpit checks not performed. No commit or push.

## Organisation / Builder role dashboards with limited authority (2026-12-18)
- **Why:** Organisation, Sub-organisation, Builder and Sub-builder administrators should get the same dashboard UI as the Distributor (dark grouped sidebar, top bar, hero card, stat cards, Quick Actions, Attention Required), limited to their own subtree.
- **Fixed first (found by the pre-task checks):**
  - `business-onboarding`, `join-requests` and `scope` test suites booted the app against the real developer database. They wrote test rows into it and failed with `SQLITE_BUSY` while a local backend held it open. New `backend/test/helpers/isolated-db.cjs` gives each suite a temporary copy. Rows those suites wrote earlier (test users, organisations, invitations and audit entries with `@test.local` / `RUN` markers) remain in the developer database. **They were not deleted;** clean-up needs owner approval and a backup.
  - **Auth:** a network Organisation or Builder admin signing in through the Distributor portal got a token stamped `portal: distributor`. The JWT strategy rejects that token, so every API call returned 401. `auth.service.ts` now stamps the role's own portal (`organisation` / `builder`); the JWT strategy is unchanged.
  - **Complaints scope:** Builder and Sub-builder admins saw no equipment issues, and Organisation admins missed their sub-organisations' Societies. `complaints.service.ts` now scopes to the admin's own subtree.
- **Changes:**
  - `frontend/lib/widgets/business_role_config.dart` (new) is the single role config: sidebar per role, allowed tabs, quick actions and readable role labels. The Distributor nav is identical to before.
  - `frontend/lib/widgets/business_role_shell.dart` (new) is the refined shell for A–D. `OrganisationShell` and `BuilderShell` are now thin wrappers with their constructors unchanged, so every Open Workspace call site keeps working. Tab selection is guarded by the config.
  - `distributor_dashboard_screen.dart` is now role-aware: subtree-filtered data, per-role stat cards ("X of 5" for sub-entities), quick actions, and Attention Required (pending, expired and not-sent invitations, open equipment issues, pending handovers). The Distributor view is unchanged.
  - Header: "{Business} · Partner of {Parent}" for the business's own admin; the amber "Viewing {Child} as {Parent}" banner when a parent opens the workspace. Readable role label, never the raw key.
  - Settings: A–D see a read-only business profile and read-only network branding. Branding edit is Distributor-only.
  - Reports: the Distributors total is hidden for A–D.
  - DistributorShell now uses the config. A search result for an organisation or builder opens the child workspace full-screen, so shells are no longer nested.
- **Backend proof:** `backend/test/business-role-authority.test.cjs` (new, isolated DB, real HTTP) shows that A–D:
  - get 403 on join requests (list, approve, reject), distributor branding, "Allow join requests", and device create/edit;
  - get 403 or 404 on sibling, foreign and parent businesses;
  - see only their own subtree in directories and complaints.
- **Limitations, deliberately not done:**
  - Administrators, Staff, Lifecycle History, Residents and Reports have no organisation/builder filter. When a parent opens a child workspace, those pages show the parent's own scope. The child's own admin is scoped by the backend.
  - The old Org/Builder "Operations" (Maintenance) menu is not in the approved sidebar and was dropped from these shells. `OrganisationDashboardScreen` and `BuilderDashboardScreen` are no longer used by the shells but were not deleted.
  - When a parent opens a child, onboarding quick actions open the child's directory instead of the dialog, because the dialog acts with the signed-in role's authority.
  - The two `business_login_flow_test.dart` failures reported at first were resolved in the follow-up above (tests updated to the approved portals, and a root-route defect fixed).
  - Authenticated browser and Mailpit verification not performed.

## Pre-push readiness audit and fresh-clone setup (2026-12-16)
- **Why:** a second developer cloned the pushed branch and couldn't sign in, reach Business Portal workspaces or test invitations. This audit reproduced a fresh clone in isolation (copy of tracked and unignored files, `npm ci`, its own empty SQLite database, separate port) without touching the owner's database.
- **Confirmed root causes:**
  - **No way to create a schema on the proposed push.** The working tree runs with `synchronize: false`, the five foundation migrations only alter existing tables, and no base-schema step existed. A fresh clone crashed at boot with `SQLITE_ERROR: no such table`, and `migration:foundation` aborted. The currently pushed commit (`e1032ab`) still used `synchronize: true`, so this would have broken every new clone after the next push.
  - **Accounts and data existed only on the owner's machine.**
    - The demo accounts (and the ignored `.demo-credentials-task0.md`) were never pushed.
    - `seed-demo-data.ts` was not in the pushed commit.
    - A fresh database held only the boot-seeded Super Admin, whose default password sits in source. No Distributor, Organisation or Builder logins existed, so no Business Portal workspace could open.
  - **Undocumented environment.**
    - `.env.example` listed only `FRONTEND_URL`.
    - The backend never loads `.env`; there is no dotenv or config module.
    - Mailpit was a manually downloaded executable with no setup instructions.
    - Without Mailpit, invitation and resident-registration sends fail.
    - Activation links depend on `FRONTEND_URL` matching the port Flutter is served on.
  - **Machine-specific test fixture.** `creation-workflow-e2e.test.cjs` copied the local database and hard-coded four record IDs that exist only there, so the suite failed on any other computer (2 failures without a database, 1 with a new one).
  - **Portal routing is strict** (by design). A valid login on the wrong portal returns 401, which looks like "cannot log in" without the portal map.
- **Changes (no auth, password, schema or existing-data changes):**
  - New `backend/scripts/init-dev-db.ts` and `npm run db:init`:
    - Creates the schema in a **new or empty** SQLite file only. It refuses any file that already has tables, and refuses production.
    - Applies and records the foundation migrations and adds their indexes. The resulting schema matched the owner's migrated database on all 31 tables, columns and indexes (read-only comparison).
    - Optionally creates the first Super Admin from local `DEV_SUPERADMIN_*` variables, never printed.
  - New `npm run start:local` (`node --env-file=.env dist/main.js`).
  - `backend/.env.example` documents every variable with placeholders.
  - `creation-workflow-e2e.test.cjs` now inserts its own fixtures into its temporary copy; assertions are unchanged.
  - New `DEVELOPER_SETUP.md`; `README.md` setup and accounts sections rewritten.
  - A personal email address was redacted from an older checkpoint in this file.
- **Fresh-clone verification (performed, isolated):**
  - Dependencies: `npm ci` (778 packages) and `nest build` passed; `flutter pub get` and `flutter build web` passed.
  - `db:init` refused a populated database and created a new one; a second run was refused.
  - API workflow against Mailpit, 53/54 checks passed:
    - Super Admin login, wrong-password and wrong-portal rejections.
    - Distributor application, approval, email, activation and login.
    - Organisation, Sub-organisation, Builder and Sub-builder admin invitations, activation and logins.
    - Invitation resend and revoke; a revoked link can't activate.
    - Society, Tower, Society Head appointment, activation and login.
    - Resident registration, emailed code, verification, blocked-before-approval, Head approval and login.
    - Society Head scope.
    - The one failure is the Society-code issue below.
  - `seed:demo` on the fresh database: one Distributor, Organisation, Sub-organisation, Builder, Sub-builder, Society Head, staff, technician and resident login per role all passed.
  - The real Flutter login screens in headless Chrome signed in Super Admin, Distributor, Organisation and Builder, each opening its dashboard.
  - Backend tests in the clone: 58 passed, 1 skipped, after `db:init`.
- **Still open / not changed:**
  - **Society code missing until restart (bug):** a Society created while the backend runs has no Society code until restart, because codes are generated only in `ResidentialService.onModuleInit`. Residents can't look up a new Society until then. The fix is pending approval.
  - **Secrets in source and history:**
    - `seed.service.ts` (and the `auth.controller.ts` Swagger example) contain the default Super Admin password, which Git history also holds.
    - `jwt.strategy.ts` falls back to a published JWT secret.
    - `mail.service.ts` falls back to a personal sender address.
    - `backend/saark_bms.sqlite.bak` (2 user rows with password hashes) is tracked from an older commit.
    - Recommendations: `git rm --cached` the backup, rotate the default password on any real deployment, and remove the code fallbacks. All need approval.
  - **First-boot sample network:** `SeedService` still adds a SAARK-named sample Distributor network with a "Configured" sample device on the first boot of an empty database, which conflicts with "SAARK is never a distributor". Left unchanged.
  - **Public endpoints:** the Organisation portal still shows a public "Sign up" tab (`POST /organisations/register`), and the Distributor portal has the intended public "Apply". Public business applications for descendants correctly return 410.
  - **Not performed:** the owner's Mailpit and the backend on :3000 had stopped when the session ended (not stopped by this task). Society Head and Resident sign-in through the Flutter UI and the authenticated Mailpit click-through in a browser were not repeated (they were covered by the API).
- **Verification (owner's repository):**
  - Backend: `npm run build` passed; `node --test` 58 passed, 1 skipped.
  - Frontend: `flutter analyze` 0 errors (131 existing issues); `flutter test` 52/52; `flutter build web` passed.
  - Repository: `git diff --check` passed.
  - Nothing was committed or pushed.

## Distributor dashboard redesign checkpoint — PDF pages 1-13 (2026-12-16)
- **What changed:** the eleven Distributor pages now follow the approved "Bajaj Industries BMS dashboard redesign.pdf" (pages 1-11), and the Distributor shell follows the sidebar and header references (pages 12-13).
  - The existing screen widgets were redesigned in place, so the sidebar routes in `distributor_shell.dart` are unchanged and no parallel screens exist.
  - The pages are Projects, Project Handover, Societies, Residents Directory, Registered Equipment, Lifecycle History, Users & Role Assignments, Administrator Invitations, Staff & Technicians, Workspace Reports and Activity & Audit Logs.
- **Shell:** `BusinessWorkspaceShell` gained an opt-in `refined` mode.
  - Only `DistributorShell` enables it, so the Organisation and Builder shells are unchanged.
  - It provides the dark sidebar, the "BMS · Distributor" subtitle, a WORKSPACE section label and collapsible groups with an active highlight; Settings and Logout sit in the footer.
  - The header shows a breadcrumb, the branded workspace name with a DISTRIBUTOR badge, workspace search, notifications (no invented unread count), the theme toggle and an account menu with initials.
  - The Distributor name comes from `BrandingProvider`; nothing is hard-coded.
- **Shared kit:** `frontend/lib/widgets/directory_page_kit.dart` is presentation only. It provides page header, summary cards (a failed source shows "—", never 0), search, popup dropdowns, filter tabs with counts, an overflow-safe table card and states (loading, empty, error with retry, confirmation). Wide tables scroll sideways only when the viewport is narrower than the table.
- **Behaviour corrections made while redesigning:**
  - **Projects:** the owner is classified from the stored IDs as Organisation, Sub-organisation, Builder or Sub-builder; Organisation is no longer assumed. Edit appears only where `ProjectsService.update` would allow it, and New Project still requires an explicit parent.
  - **Project Handover:** cards show readable source and target names. Accept mirrors `ProjectHandoverService.accept`: a Distributor in its network, or the exact target Organisation or Builder administrator. It asks for confirmation and states that only project ownership moves.
  - **Societies:**
    - Head states are Assigned, Pending, Expired and No head.
    - The existing Appoint, Replace, Resend and Revoke logic and tooltips are unchanged.
    - Open Workspace is available from the Society name, a row icon and the ⋮ menu.
    - Head history and Edit moved into the ⋮ menu.
  - **Residents:**
    - *Total residents* uses `/users/resident-count`: distinct approved, email-verified residents.
    - The View dialog separates account status, membership and email verification.
    - Add Resident no longer opens the administrator-invitation dialog. It explains the supported join flow (Society code, email verification, Head approval), shows the selected Society's code and links to the Society approvals.
  - **Registered Equipment:**
    - Type tabs (Pumps, Controllers, Tanks), an Installation filter based on the stored allocation and a Tower filter.
    - A missing MAC shows "—" and connection status is never invented.
    - Details list Registration, Allocation, Installation, Configuration and Connection separately, with telemetry marked "Awaiting data".
    - Add and edit remain Super Admin only. The warning icon is the Report Equipment Issue action, not an alert feed.
  - **Lifecycle History:** split view. Only recorded events are shown, newest first, with Society and Tower names resolved. "Show raw event" lists allow-listed fields only.
  - **Users & Role Assignments:** residents are still excluded. Cards show Users, Admins, Technicians and Staff. View lists each role with its workspace name.
  - **Invite Administrator** (Users and Invitations): pick the role and the exact Organisation or Builder (Sub-organisation and Sub-builder labelled), then the existing full-page `AdministratorInvitationScreen` opens. Super Admin is never offered.
  - **Administrator Invitations:** pending invitations past expiry show as Expired. Resend and revoke are offered only for pending or expired invitations; revoke asks for confirmation. Society Head invitations stay excluded, as before.
  - **Staff & Technicians:** user and Society names are resolved from scoped `/users` and `/societies`, with short IDs only as a fallback. Assign needs a selected Society and offers activated staff/technician accounts. Revoke asks for confirmation.
  - **Workspace Reports:**
    - Organisations, Societies, Towers, Devices and Users come from the same scoped endpoints as their directories, so the numbers agree.
    - `/hierarchy/reports/summary` only walks Organisation → Society, so it omitted Builder-owned Societies. It is now used only for the Distributor count.
    - The device donut has a Count/Share toggle and an empty state when there are no devices. Unavailable sources show "Unavailable".
  - **Activity & Audit:** read-only, newest first. Record names are resolved where the workspace can already see them. Details hide keys that look like tokens, hashes, passwords, secrets, OTPs, verification fields or codes.
- **Files:**
  - New: `frontend/lib/widgets/directory_page_kit.dart` and `frontend/test/distributor_redesign_screens_test.dart`.
  - Modified widgets: `business_dashboard_kit.dart` (refined shell, `BmsNavItem.sectionBefore`) and `distributor_shell.dart`.
  - Modified screens: `projects_screen.dart`, `project_handover_screen.dart`, `societies_screen.dart`, `residents_screen.dart`, `devices_screen.dart`, `equipment_history_screen.dart`, `users_screen.dart`, `invitations_screen.dart`, `staff_screen.dart`, `reports_screen.dart` and `audit_logs_screen.dart`.
  - No backend, schema, migration, seed or dependency changes.
- **APIs used (existing):** `/projects`, `/project-handovers` (+ `/:id/accept`), `/organisations`, `/builders`, `/societies` (+ head-status, head-history, appoint-head, replace-head, revoke-head), `/towers`, `/users`, `/users/resident-count`, `/residential/pending-approvals`, `/devices`, `/equipment-history`, `/admin/invitations` (+ resend, revoke), `/organisations/:id/invite-administrator`, `/builders/:id/invite-administrator`, `/staff` (+ assign, delete), `/hierarchy/reports/summary`, `/audit-logs` and `/complaints`.
- **Live verification (performed):**
  - **Setup:**
    - The obsolete `flutter run` dev server on :8080 was stopped, as the task authorised. So was this session's earlier :8090 static server.
    - The fresh `build/web` is now served at **http://127.0.0.1:8080**.
    - The backend on :3000, started by someone else, was left untouched and uses the project database.
  - **Click-through:**
    - Headless Chrome, driven over the DevTools protocol, signed in through the existing `/auth/login` endpoint with an existing demo Distributor login from the ignored local credentials file. No credential was printed.
    - It opened all eleven pages from the real sidebar at 1280, 1440 and 1920 px: 33 screenshots, every page opened, no console errors.
  - **Workspace check:** the Societies → Open Workspace action opened the redesigned Society Operations Centre with the Distributor identity retained, and Back to Distributor returned.
  - **Read-only:** no mutating action (accept, invite, revoke, assign) was submitted.
- **Differences from the PDF:**
  - New Project, Pending approvals, Open Society Workspace, Add Device (Super Admin only) and extra filter tabs (Pending, No head, Expired, Revoked, Other) appear only where real states or existing workflows require them.
  - Head action labels keep "Replace Head" / "Appoint Head" capitalisation because existing tests depend on it.
  - At 1280 px the Societies table scrolls sideways, as it does in the PDF.
  - Users counts the non-resident directory: 25 live, against 66 accounts including residents in the old summary.
  - Business Network keeps its Organisations, Builders and Network Hierarchy children, collapsed by default.
- **Not done or limitations:**
  - The Overview, Organisations, Builders, Hierarchy, Towers & Flats directory, Settings and other-role dashboards were not redesigned, as instructed.
  - The shared directory pages now show the new look inside the Organisation and Builder shells too; their behaviour and parameters are unchanged.
  - `/hierarchy/reports/summary` still omits Builder-owned Societies for other callers (backend not changed).
  - `POST /residential/register` returning a development verification code (noted earlier) is still outside scope.
- **Verification:**
  - Backend: build passed; tests 58 passed, 1 skipped.
  - Frontend: `flutter analyze` 0 errors (131 issues, all existing categories); `flutter test` 52/52 (13 new); `flutter build web` passed.
  - Repository: `git diff --check` passed.

## Dashboard rendering root-cause investigation checkpoint (2026-12-16)
- **Primary root cause: a stale `flutter run` development server on :8080, with evidence.** The dev server (dartvm `flutter run -d chrome --web-port 8080`, started 09:28:43) compiles source at launch and at each hot reload/restart and serves per-library modules, not `build/web`. Probing its served modules showed a mid-edit snapshot: `distributor_shell.dart.lib.js` contained a 09:29:34 change, but `societies_screen.dart.lib.js` lacked the 09:29:46 "Open Workspace" change and `residents_screen.dart.lib.js` lacked the 09:30:26 Society filter. What :8080 shows therefore depends on when that server last reloaded, not on saved files. On 2026-12-15 the earlier :8080 dev server's build cache dated from 14-12, before the four Society screens existed. Passing tests and `flutter build web` never update a running dev server. The `build/web` service worker is Flutter's self-unregistering stub, so there is no evidence of service-worker caching. Nothing was listening on :3001 during the investigation, so no evidence was collected about that preview.
- **Contributing cause: navigation.**
  - Distributor sidebar *Towers & Flats* and *Residents* open the Distributor-wide `TowersScreen`/`ResidentsScreen` directories. These were never redesigned, by design; the four redesigned screens live only inside the per-Society workspace.
  - A later edit had made those two menu items show a Society-selection pop-up.
  - The Societies directory opened a workspace only through an unlabelled row tap.
  - The Towers directory's *Manage Tower* opened the old `TowerDetailsScreen` → `FlatDetailsScreen`.
- **Fixes:**
  - [distributor_shell.dart](./frontend/lib/widgets/distributor_shell.dart): pop-up removed, so menus open full-page directories; a `_openSocietyWorkspace` helper is used for search results; unused import removed.
  - [societies_screen.dart](./frontend/lib/screens/societies_screen.dart): explicit **Open Workspace** button per row (the row tap also works), with a reload on return.
  - [towers_screen.dart](./frontend/lib/screens/towers_screen.dart): for the Distributor portal, *Manage Tower* opens the redesigned Towers & Flats page on that tower. Other portals are unchanged.
  - [residents_screen.dart](./frontend/lib/screens/residents_screen.dart): Society filter. Tower names are qualified by Society in the network-wide view, pending approvals are limited to the selected Society, and an **Open Society Workspace** button is added.
  - [society_workspace_shell.dart](./frontend/lib/widgets/society_workspace_shell.dart): optional `initialTowerId`.
  - Regression test: [distributor_navigation_routing_test.dart](./frontend/test/distributor_navigation_routing_test.dart).
- **Runtime state at hand-off:**
  - Port 3000 runs a backend started by someone else; a public society-code lookup confirmed it uses the project database. My own backend launch failed with EADDRINUSE and nothing was killed.
  - Port 8080 runs someone else's `flutter run` dev server, left running. Press `R` (hot restart) in its terminal, or restart it, to load the current source.
  - **http://127.0.0.1:8090** serves the freshly built `build/web` (verified to contain every change, without the pop-up); it was started in this session.
  - Backend startup was confirmed write-free for the current data: all roles exist, users and distributors exist, and no Society lacks a code.
- **Not verified live:** no browser automation was available, so the authenticated click-through, comparison with the Stitch references and screenshots are still outstanding. Manual steps are in the report and the checklist.
- **Not redesigned (no Stitch references supplied):** Distributor-wide Projects, Project Handover, Societies directory, Towers & Flats directory, Residents directory, Registered Equipment, Lifecycle History, plus Tower Details and Flat Details on non-Distributor paths. These are existing functional screens.
- **Verification:** backend build passed; backend tests 58 passed, 1 skipped (59 total; the suite grew outside this task); `flutter analyze` 0 errors (140 issues, existing categories); `flutter test` 39/39 (3 new); `flutter build web` passed; `git diff --check` passed.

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

## Society and Property workspace — final stabilization checkpoint (2026-12-15)
Resolved the three issues recorded in the four-screen checkpoint below. The four new screens' designs are unchanged.
1. **Societies directory Society Head button.** Root cause: `onPressed: () => cond ? null : () => _openAppointHeadDialog(...)` passed a callback that only *returned* the dialog function, so it never opened, and it never evaluated to null, so it looked enabled while an invitation was pending. Fix in [societies_screen.dart](./frontend/lib/screens/societies_screen.dart) `_headActions`:
   - Appoint Head appears only for super, distributor and organisation administrators. Replace and Revoke also appear for builder and sub-builder administrators, mirroring the backend `@Roles`.
   - "Invitation Pending" and "Replacement Pending" are shown disabled, so a duplicate invitation cannot be started. The backend still rejects duplicates.
   - Resend and revoke act on the pending or replacement invitation. Revoking a Head or an invitation now asks for confirmation.
   - Nobody can act on their own Head assignment.
   - The directory reloads after a successful appointment. The dialog still posts the selected Society ID to the existing appoint-head or replace-head endpoint.
   - Replacement continuity (the active Head stays until the replacement activates) is backend behaviour and was not modified.
2. **Membership responses leaked verification secrets.** Root cause: `...membership` entity spreads. New allow-list serializer [membership-response.ts](./backend/src/residential/membership-response.ts) (`toSafeMembership`) is now used by `GET /flats/:id` residents, `GET /residential/pending-approvals`, `GET /residential/my-membership`, and the approve and reject responses. These responses no longer return `verificationCodeHash`, `verificationExpiresAt`, `deletedAt`, `createdBy` or `updatedBy`. User data in these paths was already reduced to explicit name/email/contact fields. Verification, activation and authentication logic is unchanged.
3. **Resident counts.** Root cause: `GET /users/resident-count` counted `viewer` role assignments, used the union of *all* of the caller's assignments rather than the active workspace, and ignored builder-owned societies. The Operations Centre summed per-tower counts, which could double-count a resident with flats in two towers.
   - [users.service.ts](./backend/src/users/users.service.ts) now counts from resident memberships. `count`/`residents` = distinct users with an Approved, email-verified, non-deleted membership on a live flat in a live society. It also returns `memberships`, `occupiedFlats` and `pendingApprovals`.
   - Scope comes from the active workspace (distributor → its organisations, builders and societies; organisation → itself, its sub-organisations and their builders; builder → itself and its sub-builders; society roles → their society). The optional `societyId`/`towerId` parameters are access-checked with `ScopeHelper.assertSocietyAccess`.
   - Tower list `residentsCount` and overview `registeredResidents` are now distinct residents, with `membershipsCount`/`approvedMemberships` reported separately.
   - The Operations Centre "Approved Residents" card uses the society-wide distinct metric. Screens reload when reopened, and the Approvals screen reloads after approve/reject.
   - Verified with the real SQL on a disposable copy of the database: the service result matched a hand-written SQL count. The copy was deleted, and the live database was never opened by the application.
- **Still noted, not changed (out of scope by instruction):** `POST /residential/register` returns `devVerificationCode` in its response, which lets a registrant skip the email step. Gate it to development or remove it in a separate approved task. The existing Distributor `towers_screen.dart` total sums per-tower residents and can still double-count a resident across towers.
- **Verification:** backend build passed; backend tests 56 passed, 1 intentional skip (9 new; the old resident-count test was updated to the membership-based contract); `flutter analyze` 0 errors (133 issues; +1 is the Material-import notice on the new test file); `flutter test` 25/25 (4 new); `flutter build web` passed; `git diff --check` passed. No migration, seed, reset, dependency or authentication change; the backend was not started.

## Distributor Society workspace — four-screen UI checkpoint (2026-12-15)
- **Scope:** implemented the four approved Stitch references as native Flutter screens inside a new Distributor-context Society workspace: Society Operations Centre, Towers & Flats Management, Individual Flat Details, and Head & Resident Approvals. Reference images live in `design_references/` (owner to add the originals). Distributor Overview, directories, Organisation/Builder dashboards, Hierarchy Explorer, login/activation and the real Society Head, Staff and Resident workflows were not changed.
- **Shell:** [SocietyWorkspaceShell](./frontend/lib/widgets/society_workspace_shell.dart) is opened when `activePortal == 'distributor'` from the [Societies directory](./frontend/lib/screens/societies_screen.dart) and from Distributor Global Search society results (now a full-screen route in [DistributorShell](./frontend/lib/widgets/distributor_shell.dart), avoiding a nested sidebar). Other portals still open the unchanged `SocietyHeadShell`. The shell shows the real Society, its parent Organisation/Builder, the Distributor branding name, the signed-in user's own name/role, a "Distributor View" badge and a Back to Distributor control. It never assumes the Society Head role. Controls are gated by `SocietyPermissions`, which mirrors the backend `@Roles` contracts; the backend remains authoritative.
- **Screens:** [Operations Centre](./frontend/lib/screens/society_operations_centre_screen.dart), [Towers & Flats](./frontend/lib/screens/society_towers_flats_screen.dart), [Flat Details](./frontend/lib/screens/society_flat_details_screen.dart), [Head & Resident Approvals](./frontend/lib/screens/society_head_approvals_screen.dart), with shared tokens in [society_workspace_kit.dart](./frontend/lib/widgets/society_workspace_kit.dart). Equipment, Staff, Maintenance, Complaints, Notices and Activity reuse the existing screens with the selected `societyId`. Add/Edit Tower reuse the existing full-page `TowerFormScreen` with the Society locked.
- **Data definitions:** Approved Residents = sum of tower `residentsCount` (approved + email-verified memberships). Occupied flats = tower overview `occupiedFlats` (distinct flats with an approved, verified membership). Per flat: Occupied if it has an approved membership; Unknown if it only has a pending request or a legacy occupancy flag without an approved membership; otherwise Vacant. Open complaints exclude Resolved/Verified/Closed/Rejected. Active staff = enabled Society staff assignments. Failed sources render "—"/unavailable, never zero. Equipment shows stored `connectionStatus` (currently "Not Connected" for every device) and "Telemetry unavailable"; no readings, timestamps or connectivity are invented.
- **Narrow backend corrections (additive, regression-tested):** `GET /societies/:id/head-status` adds `pendingReplacement` while a Head is Active (the `status` value is unchanged, so revoke/replace logic is unaffected). `GET /societies/:id/head-history` adds `appointedByName`/`revokedByName` (names only, no contact details). `GET /flats?towerId=` adds `residentTypes` (distinct stored relationship types of approved, verified memberships; no names). Scope checks are unchanged. Tests: [society-workspace-screens.test.cjs](./backend/test/society-workspace-screens.test.cjs).
- **Deliberately not added:** "Add Approved Resident" (it would bypass registration, email verification and approval; replaced by a Membership Review action), and membership Revoke (no backend endpoint exists). No header search box, because there is no Society-scoped search endpoint. No migration, seed, reset, dependency or authentication change.
- **Pre-existing issues found (not fixed, outside this task):** (1) In `societies_screen.dart` the Appoint/Replace Head button's `onPressed` returns a closure instead of invoking it, so that directory button does nothing; the new Approvals screen provides working actions. (2) `GET /flats/:id` and `GET /residential/pending-approvals` spread whole membership rows, including `verificationCodeHash`, to administrators. The UI never displays it, but the API should strip it. (3) `GET /users/resident-count` counts viewer assignments rather than approved memberships, so it can disagree with membership-based counts.
- **Fonts:** Libre Franklin, Source Sans 3 and Source Code Pro are requested by family name but are not bundled. Flutter uses its default fonts until the font files are added to `pubspec.yaml`.
- **Verification:** backend build passed; backend tests 47 passed, 1 intentional skip (6 new); `flutter analyze` 0 errors (132 info/warnings; the 7 new are the project-wide Material import deprecation notice); `flutter test` 21/21 (8 new, including layout at 1280/1440/1920 px); `flutter build web` passed; `git diff --check` passed. **Not verified:** authenticated browser rendering against live data and side-by-side visual comparison with the references. No browser automation was available, and the backend was not started because its startup seeding/backfill could write to the database.

## README credential redaction checkpoint (2026-12-15)
- With owner approval, removed the exposed demo Super Admin password from [README.md](./README.md), in both the credentials section and the testing steps. README now directs developers to the ignored local credentials reference `backend/.demo-credentials-task0.md` and forbids recording secrets in documentation.
- Scan of tracked files: no other tracked Markdown documentation contains the value. It remains hardcoded in `backend/src/auth/auth.controller.ts` (Swagger example), `backend/src/database/seed.service.ts` (initial seed hash input) and `frontend/lib/screens/login_screen.dart` (password field prefill). It also remains in Git history in commits `f0a778d` and `46f277d`.
- On owner instruction, no source code, authentication behaviour, stored password or Git history was changed. Recommended follow-up, needing separate approval: remove the login prefill and Swagger example, move the seed password to an environment variable, and rotate the password on any environment that has used the default.

## AI-assisted development setup checkpoint (2026-12-15)
- Added a root [CLAUDE.md](./CLAUDE.md) for Claude Code. It summarises the product purpose, architecture, owner-approved hierarchy, equipment authority, branding, development restrictions, sequential verification commands and the end-of-task documentation rule, and links to the authoritative documents. [AGENTS.md](./AGENTS.md) remains the cross-tool source for Codex and Antigravity, and it gained a short section with the current stage, the documentation workflow and the no-secrets rule.
- Added [design_references/](./design_references/README.md) with per-role folders: distributor, organisation, builder, society_head, tower_flat and resident. Each folder has a README for its approved assets. The Distributor dashboard's missing Stitch HTML, screenshot, fonts and illustrations should be placed in `design_references/distributor/`.
- **Current stage:** complete Distributor functionality and the approved Distributor UI, including the Phase 5 manual testing gate, before starting independent downstream role development.
- Observation: [README.md](./README.md) still lists a demo login password. It was left unchanged to preserve existing documentation, and redaction needs owner approval.
- Documentation-only change. No application code, database, dependencies or existing staged/unstaged changes were modified, and nothing was committed or pushed.

## Phase 4 Distributor functional-gap closure checkpoint (2026-12-15)
- Distributor dashboard source failures now render an unavailable state instead of misleading zero counts, activity rendering is safe for incomplete audit rows, and the equipment issue quick action opens the existing issue workflow.
- Distributor search now opens authorized Organisation/Sub-organisation, Builder/Sub-builder and Society workspaces; Project Handover is visible in the Distributor property navigation. Sub-builder administrators may accept handovers addressed to their exact Builder scope.
- Builder-owned equipment details resolve Builder/Distributor context, and SAARK-only equipment registration no longer incorrectly requires an Organisation for a Builder-owned Society. Distributor Administrators now exclude resident/viewer accounts through an explicit scoped API query.
- No dashboard redesign, downstream independent development, database reset, unapproved migration, commit or push was performed. See [Phase 5 Distributor manual testing checklist](./docs/PHASE_5_DISTRIBUTOR_MANUAL_TESTING_CHECKLIST.md) for the final authenticated browser/Mailpit gate.

## Phase 3 property and residential management checkpoint (2026-12-15)
- Society creation now uses a dedicated full-page form for Organisation/Sub-organisation and Builder/Sub-builder workspaces; parent ownership is displayed by name, locked during edits, and remains server-authoritative. Tower creation/editing likewise uses a dedicated full-page form with locked Society context and the existing `floors`/`flatsPerFloor` contract.
- Society Head lifecycle now exposes pending-invitation resend/revoke actions and appointment history. Replacement activation keeps the existing Head until successful activation, then transactionally revokes prior active assignments and appointment-history rows. Revoked assignments remain auditable and fail JWT workspace validation.
- Tower/Flat detail paths now expose actual Society/Tower context, approved residents and assigned equipment. Resident approvals are reachable from the Society-scoped Residents screen, and resident counts can be queried for the selected Society instead of using an unrelated parent-network total.
- Flat bulk generation remains duplicate-safe and does not delete existing records. No Floor entity, fake property records, telemetry, remote control, database reset, unapproved migration, commit or push was introduced.
- Verification: backend build passed; backend tests passed 40 with 1 intentional skip; Flutter tests passed 13/13; Flutter web build passed; `git diff --check` passed. `flutter analyze` has no compile errors but exits on the existing 125 informational/warning diagnostics. Browser/Mailpit click-through remains pending manual testing.

## Phase 2 invitation-only distributor onboarding checkpoint (2026-12-15)
- Distributor-managed Organisation/Builder onboarding is now invitation-only for the current release. Distributor Business Applications navigation, dashboard count/action and approval UI were removed; historical application modules, routes, records and tables remain retained for Super Admin history. New Distributor-targeted public application profile/submission endpoints return HTTP 410.
- Existing SAARK-level Distributor approval, independent Organisation/Builder onboarding, Society Head, resident and administrator invitation flows remain enabled. Organisation/Builder administrator invitations now use dedicated full-page forms, reject duplicate pending invitations, preserve Distributor plus Organisation/Builder scope metadata, and send role/workspace-specific email copy.
- Invitation activation now requires a 12-character password and role-specific terms copy. Existing scoped backend authorization and dynamic branding paths were reused; no schema migration, database reset, redesign, commit or push was performed.
- Verification: backend build passed; backend tests passed 39 with 1 intentional skip; Flutter tests passed 11/11; Flutter web build passed; `git diff --check` passed. Authenticated browser and Mailpit click-through remain pending manual testing.

## Phase 7 Distributor final integration checkpoint (2026-12-14)
- [GlobalSearchScreen](./frontend/lib/screens/global_search_screen.dart) now exposes selectable results; [DistributorShell](./frontend/lib/widgets/distributor_shell.dart) routes them to the authorized Organisation, Builder, Society or Hierarchy destination and carries supported context.
- Distributor Staff uses the network-wide scoped list when no society is selected; Audit Logs supports local search and remains read-only.
- Sequential verification passed: Flutter tests 12/12, Flutter web build, backend build, backend tests 38 passed/1 skipped, and diff validation. A parallel backend test invocation was invalidated because it raced `nest build` and loaded incomplete `dist` output.
- Remaining limitations: authenticated browser/Mailpit/live activation unavailable; live telemetry and backend notification source absent; project-to-property relationships and full report/export coverage remain partial.
- Manual bug fixes completed: role-aware activation copy/terms and Builder sign-in routing, reduced login whitespace, explicit Distributor project parent selection, Sub-builder Society parent-name resolution, equipment allocation/commissioning/unavailable labels, and header Global Search query handoff with automatic execution and explicit loading/empty/error states.

## Phase 6 Distributor supporting administration checkpoint (2026-12-14)
- [StaffService](./backend/src/staff/staff.service.ts) now supports a Distributor network-wide list when no society is selected; [StaffScreen](./frontend/lib/screens/staff_screen.dart) no longer defaults Distributor users to the first society and adds search/readable role, society and status details.
- [AuditLogsScreen](./frontend/lib/screens/audit_logs_screen.dart) supports local search while the existing scoped audit API remains read-only.
- Existing Reports, Global Search, Settings, Invitations, Maintenance, Project Handover and shell routes were reused without adding fabricated notifications or statistics.
- Verification: `npm.cmd run build` passed; `node --test test/*.test.cjs` passed 38 with 1 intentional skip; focused Flutter tests passed 5/5. Authenticated browser verification of network staff, issue/maintenance filtering, search navigation and settings persistence remains unverified.

## Phase 5 Distributor equipment monitoring checkpoint (2026-12-14)
- [DevicesScreen](./frontend/lib/screens/devices_screen.dart) now supports inventory search, equipment-type filtering, installation-state filtering, and hierarchy/location detail display while retaining Distributor read-only behavior.
- [DevicesService](./backend/src/devices/devices.service.ts) rejects Distributor/Organisation/Builder hardware registration and configuration; [EquipmentHistoryService](./backend/src/equipment-history/equipment-history.service.ts) rejects lifecycle-history writes for non-SAARK personnel. Scoped reads continue through existing authorization.
- Existing equipment history, tower/society property context, complaint and maintenance workflows were reused; no fake telemetry, hardware integration, migration or schema changes were introduced.
- Verification: `npm.cmd run build` passed; `node --test test/*.test.cjs` passed 38 with 1 intentional skip; focused Flutter tests passed 5/5. Authenticated browser inventory/detail/issue verification remains unverified.

## Phase 4 Distributor property management checkpoint (2026-12-14)
- Projects now support scoped search and editing from the Distributor directory. Backend updates reject ownership changes and enforce the authenticated Distributor/Organisation/Builder scope.
- Tower creation now sends `flatsPerFloor`, matching the existing backend auto-generation contract. Existing duplicate tower and flat safeguards remain active.
- Society directories, Society Head appointment/replacement/history, Tower Details, Floors & Flats, Residents and Project Handover continue to use existing scoped routes and downstream workspaces; no new property schema or handover architecture was introduced.
- Verification: `npm.cmd run build` passed; `node --test test/*.test.cjs` passed 38 with 1 intentional skip; focused Flutter tests passed 5/5. Authenticated browser workflows, live count refresh, and end-to-end handover acceptance remain unverified.

## Phase 3 distributor onboarding/access checkpoint (2026-12-14)
- Added [BusinessApplicationsScreen](./frontend/lib/screens/business_applications_screen.dart) to the Distributor Business Network sidebar and dashboard Review Applications action. It supports scoped Pending/Approved/Rejected/All filtering, search, details, approval, and reason-required rejection.
- Distributor application listing, approval and rejection now enforce the active Distributor network; repeated terminal approval/rejection is rejected. Existing Super Admin Distributor approval behavior remains intact, while targeted Organisation and Builder applications provision the correct scoped business and administrator invitation.
- Administrator invitation records shown in the Distributor invitation view are limited to administrator roles. Organisation/Builder direct invitation dialogs include contact number, and duplicate active administrator invitations are rejected.
- Verification: `npm.cmd run build` passed; `node --test test/*.test.cjs` passed 38 with 1 intentional skip; focused Flutter dashboard/navigation tests passed 5/5. `flutter analyze` has no compile errors but exits on existing diagnostics. Authenticated browser, Mailpit, activation and role/branding click-through were not verifiable because the shared browser was unavailable/unauthenticated.
- The targeted public flow was implemented at `#/apply-business?distributor=<Distributor-ID>` during Phase 3, then disabled by the Phase 2 invitation-only release. Its historical implementation and records remain retained; new Distributor-targeted profile/submission requests return HTTP 410.

## Distributor dashboard visual recreation (2026-12-14)

- Replaced the distributor dashboard's list-heavy overview with a native Flutter five-row control-centre composition: welcome/quick actions, four metrics, business network/attention, equipment distribution/recent activity, and organisation/builder portfolio cards.
- Added scoped API-backed counts and activity data, responsive desktop/tablet/mobile layout behavior, native hierarchy connector painting, equipment donut painting, navigation callbacks, and an honest unavailable state for distributor business-application review because no distributor review screen/backend route exists.
- Set the distributor shell sidebar width to 260px to match the approved specification.
- Validation: targeted analysis has no errors; `flutter test` passed 5/5; `flutter build web` passed; local browser reached the sign-in surface at `http://127.0.0.1:8080`.
- The named Stitch HTML, approved screenshot, Libre Franklin/Source Sans 3 font files, and architectural illustration assets were not present in the repository or supplied as readable workspace files. Authenticated same-viewport visual comparison and exact original-asset parity remain pending; no substitute is claimed as exact.
- Follow-up rendering blocker fixed: the first exception was an infinite-height `Row` caused by `CrossAxisAlignment.stretch` with `Expanded` children inside the dashboard's vertical `SingleChildScrollView`. Metric grid cards also had insufficient fixed height, hierarchy branch nodes overflowed on mobile, and sidebar footer `ListTile`s lacked a local `Material`. Desktop/mobile shell-level regression tests now pass with no layout exceptions.
- Final refinement kept the working constraint model and added compact bounded row proportions, direct/sub-entity hierarchy counts, supported equipment category grouping and assigned percentages, human-readable audit descriptions, richer portfolio summaries, and a functional account menu. Original Stitch HTML, fonts and illustrations remain missing from the workspace.

## Phase 2B compilation and runtime stabilization (2026-12-14)

- The only Flutter compilation blocker was the nullable workspace map expression in [builders_screen.dart](./frontend/lib/screens/builders_screen.dart); explicit extraction of `auth.workspace` now preserves selected-workspace organisation locking and parent-builder logic.
- The dashboard now calls the backend’s guarded [admin/invitations route](./backend/src/distributor-applications/distributor-applications.controller.ts), not the unsupported `/invitations` route. Counts include only pending roles containing `admin`; invitation request failure is rendered as unavailable rather than zero.
- The Organisation dashboard society list now has a local transparent `Material` ancestor, addressing the ListTile ink/background assertion while preserving the existing visual treatment.
- Verification completed: `flutter analyze` has no errors, `flutter test` passes 7/7, `flutter build web` generated the web output, `npm.cmd run build` passes, and sequential `node --test test/*.test.cjs` passes 36 tests with one intentional skip. The initial backend test failure was caused by running it concurrently with the build before generated audit-log output existed; the rerun after build completion passed.
- Authenticated browser verification remains unavailable: the shared page is unauthenticated and the local Flutter development server’s DWDS WebSocket is refused, so no claim is made for logged-in click-through verification. No database reset, migration, commit, push, or Phase 3 work was performed.

## Phase 2C business network functionality (2026-12-14)

- [OrganisationsScreen](./frontend/lib/screens/organisations_screen.dart) no longer opens an Add/Edit Organisation modal; all create/edit operations use [OrganisationFormScreen](./frontend/lib/screens/organisation_form_screen.dart). Parent organisation selection is available in the Distributor directory, while Organisation workspaces lock the selected parent ID and show its name read-only.
- [BuilderFormScreen](./frontend/lib/screens/builder_form_screen.dart) remains the single Builder/Sub-builder create/edit path. Builder workspace navigation passes the selected parent Builder and inherited Organisation metadata, and the form uses the correct Add Sub-builder label and locked IDs.
- Selected workspace scope is now carried through OrganisationShell/BuilderShell to Projects, Societies, Towers, Devices, Maintenance, Audit and Hierarchy screens. Backend list queries narrow distributor-authorized results to the requested selected root and its permitted direct descendants; authorization still comes from the authenticated assignment.
- Device list responses now expose derived Society/Organisation/Builder ownership and an explicit flat/location assignment flag. Distributor equipment totals therefore distinguish registered devices from assigned/installed devices without treating every device as a controller or inventing telemetry.
- Hierarchy Explorer includes Builders/Sub-builders as a drill-down level and initializes from selected child workspaces. Maintenance now selects an authorized Society before listing or creating tasks; Tower dropdowns use expanded layouts.
- Added [phase2c_forms_test.dart](./frontend/test/phase2c_forms_test.dart) and selected organisation scope assertions in [builders-projects-scope.test.cjs](./backend/test/builders-projects-scope.test.cjs). Verification passed: Flutter 9/9, backend 37 passed/1 skipped, backend build passed, Flutter analysis no errors.
- Actual database-specific Pharama/Crest counts, successful live create persistence, and authenticated browser click-through remain unverified because the current session has no authenticated browser state and no live record mutation was authorized. No database reset, reseed, migration, commit or push was performed.

## Phase 2D sub-business workspaces and registration workflows (2026-12-14)

- Direct Organisation and Sub-organisation creation now use distinct locked-parent modes in [OrganisationFormScreen](./frontend/lib/screens/organisation_form_screen.dart). Direct Distributor creation remains parentless at the organisation level; child creation carries the selected parent Organisation ID/name and cannot silently fall back to a lead Organisation.
- Direct Builder and Sub-builder creation now use distinct locked-parent modes in [BuilderFormScreen](./frontend/lib/screens/builder_form_screen.dart). Sub-builder creation carries the selected parent Builder and inherited Organisation, with the correct Create Sub-builder label.
- [OrganisationShell](./frontend/lib/widgets/organisation_shell.dart) hides Sub-organisations for Sub-organisation workspaces; [BuilderShell](./frontend/lib/widgets/builder_shell.dart) hides Sub-builders for Sub-builder workspaces. Existing dashboard quick actions already suppress prohibited same-type child creation and continue to reuse the existing dashboards.
- Full-page forms now use responsive content rather than centered floating cards. Parent breadcrumbs and entity relationship names are populated from backend list data where available. Child workspace projects, societies, towers, equipment, maintenance, invitations, audit and hierarchy views receive the selected entity ID.
- Hierarchy Explorer now includes a Builder/Sub-builder drill-down and selected child initialization. Device ownership metadata is derived from actual Tower/Society relationships, preserving read-only equipment authority for business workspaces.
- Verification: Flutter analysis no errors, Flutter tests 9/9, Flutter web build passed, backend build passed, backend tests 37 passed/1 skipped. Authenticated browser verification, duplicate-record investigation in the live database, and actual create/reload persistence remain outstanding because no authenticated browser or mutation-authorized live DB session was available. No Phase 3 work, migration, reset, reseed, commit or push was performed.

## Owner-confirmed future hierarchy requirements (2026-12-11)

- A lead organisation may have at most five direct sub-organisations; a lead builder may have at most five direct sub-builders. Only one sub-level is permitted: sub-organisations and sub-builders cannot create further sub-entities. Creating sub-entities is optional.
- Independent organisations and builders do not require a distributor. Distributor-managed and independent businesses use reusable dashboards with their respective branding and authorised data scopes. Flat users are residents.
- These are requirements for future implementation, not a claim that the current schema or permissions support them. The five sub-organisation limit supersedes earlier ten-limit guidance in this handover; the existing hierarchy implementation has not been changed by this documentation note.

## Distributor workspace branding (2026-12-11)

- Branding is resolved from the validated active workspace: platform administrators receive SAARK branding; distributors receive their own settings; Society Head and Residential workspaces resolve through the stored society and organisation relationship. The distributor name supplies the default BMS name, and missing logo and colour use neutral UI fallbacks. Distributor administrators can update only their own branding; changes are audited.
- Independent organisations and builders, Builder/operations workspaces and their descendant inheritance cannot yet be fully verified or supported because their hierarchy and active-workspace authentication are incomplete. No unrelated hierarchy changes were made. Other distributor-managed screens and emails require a separate end-to-end branding review.
- The restored development database already contained the nullable `bms_display_name` column when checked; it matched the entity. Integrity and foreign-key checks passed, existing rows matched the earlier backup, a fresh timestamped backup was created, and the TypeORM schema plan was empty. No table rebuild or live ALTER was executed in this task.

## Purpose and scope

SAARK Exploration manufactures and distributes equipment. The application should retain manufacturer and distribution provenance, track ownership and installation, and eventually monitor equipment across flexible business networks. Society, resident and staff features are supporting workflows. Hardware communication is owned by another developer.

This handover reflects a focused static inspection on 2026-12-10, not a runtime or security audit. Existing README.md, DEVELOPMENT_PROGRESS.md and docs/ARCHITECTURE.md contain additional context; their historical claims and fixed hierarchy should not be taken as current verified behavior. No services, tests or database were started or modified during this inspection.

## Environment and working tree

- Git branch: `bms-development`, tracking `origin/bms-development`; the working tree already contains numerous modified and untracked application files and an untracked DEVELOPMENT_PROGRESS.md. Preserve all of them. Recent commits: `46f277d` distributor onboarding; `5f01f4b` tower and resident functionality; `f0a778d` initial implementation for review.
- NestJS/TypeScript REST backend with TypeORM SQLite configuration in `backend/src/app.module.ts`; Flutter frontend with provider and HTTP client. JWT authentication and role assignments are shared. Mailpit is documented for local mail; current service availability was not checked.
- TypeORM has `synchronize: true`, and residential module initialization can populate missing society codes. Do not start the backend casually during read-only investigations: startup may change the database.

## Observed implementation and gaps

- Distributor application, approval, invitation, activation and login code exists. DEVELOPMENT_PROGRESS.md reports prior successful end-to-end testing, but it was not independently retested here.
- Society, tower, flat, user, device, audit, builder, project, complaint and residential modules and corresponding screens exist to varying degrees. A screen or endpoint is not evidence of a complete or secure workflow. Organisation and builder onboarding/dashboards, staff workflows, equipment provenance and hardware integration remain incomplete or unverified.
- `backend/src/organisations/entities/organisation.entity.ts` requires a distributor; `backend/src/societies/entities/society.entity.ts` requires distributor and organisation and has no builder/project fields. This conflicts with independent entities and optional hierarchy levels. Builder and project entities exist, but their end-to-end associations and descendant scope need investigation. The proposed sub-entity limits and recursive depth require verification.
- `backend/src/common/enums/role.enum.ts` defines super, distributor, organisation and society admin plus viewer; no builder, staff or technician enum roles exist, although frontend routing checks staff/technician. Assignments are strings with distributor/organisation/society/tower/flat scope fields. `backend/src/common/helpers/scope.helper.ts` models only part of the desired hierarchy.
- `frontend/lib/providers/auth_provider.dart` uses the first assignment as primary role, stores the token, and keeps active portal in memory. `frontend/lib/widgets/app_shell.dart` prioritizes super admin, then selected society/distributor portal, then distributor before society and viewer. Multi-role routing can therefore favor distributor over residential; the reported symptom needs reproduction and session/entry-point tracing.
- `backend/src/auth/auth.service.ts` creates authentication payloads from assignments; `backend/src/auth/jwt.strategy.ts`, guards and `backend/src/users/entities/user-role-assignment.entity.ts` are starting points for freshness and scope analysis. Do not expose credentials, token values or personal data in investigation output.
- Residential registration in `backend/src/residential/residential.service.ts` validates the flat/tower relationship, creates a user only when email is new, and creates a pending-verification membership. It returns a development verification code; verification changes status to pending approval. Existing email does not overwrite a password in this path, but secure account ownership handling and actual mail delivery are not established. Approval adds a viewer assignment and occupancy status, but the approval flow requires testing.
- Important isolation concern: residential pending-approval listing reads all non-deleted memberships without using the supplied user scope; approve/reject methods shown do not check the membership's society against the actor. Controller role guards alone do not establish per-society isolation. Approval also does not require pending-approval/verified status. Investigate and address in the separately requested scope task, without assuming runtime exploitability has been tested.
- Tower creation generates flats from `floors` and `flatsPerFloor`; the separate flat generation path skips existing flat numbers. The reported 10-floor/50-flat discrepancy, idempotence under concurrency, and resident counts require tracing and tests; the cause is not established. Tower list counts viewer assignments rather than directly counting memberships.
- Device/controller/reading entities and placeholders exist; full provenance, transfers, real telemetry and safe controls are not established. Complaint entities/services exist, but the complete assignment and escalation lifecycle is unverified. Audit infrastructure exists; coverage and immutability are not verified.

## Reported symptoms awaiting verification

Residential users sometimes reach the distributor dashboard; a Society Head greeting can show a distributor name; overlapping roles and stale sessions may affect routing; Tower Management shows an All Societies filter; flat counts and resident counts differ; legacy residents may lack flat associations; email delivery and approval-to-login are unverified; forgot password, staff navigation and other features are incomplete; activity labels, tower sorting overflow and dashboard visual differences remain. These are user-reported observations, not independently reproduced conclusions.

## Relevant source map

- Authentication: `backend/src/auth/`, `backend/src/common/guards/`, `backend/src/common/decorators/`, `backend/src/common/enums/role.enum.ts`, `backend/src/common/helpers/scope.helper.ts`, `backend/src/users/entities/`, `frontend/lib/providers/auth_provider.dart`, `frontend/lib/core/api_client.dart`, `frontend/lib/main.dart`, `frontend/lib/widgets/app_shell.dart`, portal/login screens.
- Hierarchy: `backend/src/{distributors,organisations,builders,projects,societies,towers,flats}/` and `backend/src/hierarchy/`.
- Residential: `backend/src/residential/`, `frontend/lib/screens/join_society_wizard_screen.dart`, `frontend/lib/screens/residential_portal_screen.dart`, `frontend/lib/screens/residential_dashboard_screen.dart`.
- Appointments/invitations: `backend/src/societies/`, `backend/src/distributor-applications/`, `backend/src/mail/`, `frontend/lib/screens/activate_invitation_screen.dart`.
- Equipment, audit and issues: `backend/src/devices/`, `backend/src/communication/`, `backend/src/audit-logs/`, `backend/src/complaints/`.

## Agreed sequence

1. Read-only authentication and role assignment investigation: trace portal selection, login, token contents and refresh behavior, assignment ordering and shell routing for single/multiple roles; inspect existing test coverage without exposing secrets or mutating data.
2. Authentication, session and dashboard routing fixes.
3. Society permissions and backend isolation.
4. Tower/floor/flat generation consistency and preservation of existing associations.
5. Residential registration and property membership mapping.
6. Email verification and pending Society Head approval.

Resident approval, Residential login, dashboard synchronization and audit integration follow separately. Do not implement these stages together; wait for individual instructions. Never reset the database or alter existing records as a shortcut.

## Task 2 progress (authentication/session/routing)

Implemented in the current working tree:

- Login now carries an explicit portal (`platform_admin`, `distributor`, `society_head`, or `residential`) and optional assignment ID. The backend rejects unsupported or unauthorised portal requests and returns eligible assignments for a minimal selection dialog instead of silently choosing one.
- Residential login requires an enabled `viewer` assignment matching an `Approved` resident membership and its society/flat. Pending verification, pending approval and rejected membership states return distinct authentication messages.
- Workspace assignment and portal are persisted with the token, restored only when the assignment still exists and matches the selected portal, and cleared on failed login, invalid restoration and logout. Current JWT validation reloads the enabled user and assignments from the database rather than trusting stale assignment claims.
- Society Head dashboard selection uses the explicitly authorised society assignment rather than the first society returned by the API.
- Society invitation activation now preserves the appointed name for new accounts, does not overwrite existing passwords or identities, rejects disabled existing accounts, requires the existing account's authenticated session before adding an invitation assignment, and rejects unsupported post-activation roles instead of defaulting to Distributor.

Validation completed: `npm.cmd run build` in `backend` passed. Targeted Flutter analysis of the changed authentication files reports no errors; it reports existing deprecation/info warnings. Whole-project Flutter analysis remains non-zero because the pre-existing `frontend/test/widget_test.dart` references missing `material_ui`/`MyApp` symbols. No runtime workflow or database-backed integration test was run because starting the development backend can synchronize or seed SQLite.

Remaining manual/runtime validation: exercise each portal with isolated test data, approved/pending/rejected membership states, multi-role and multi-society accounts, refresh/logout, invitation activation for new and existing accounts, disabled users and revoked assignments. Historical users whose stored full name is already a society/company name require a separate data-correction decision; this task does not rewrite them. No database migration was added, but the existing TypeORM `synchronize` configuration should be reviewed before deployment.

## Task 2 final routing fix and local development test account (2026-12-10)

- Fixed `frontend/lib/widgets/app_shell.dart`: dashboard selection now requires the backend-issued active `assignmentId` to match an enabled assignment returned for the authenticated user, and routes by the selected portal/role pair. The former unconditional `isSuperAdmin` branch caused every multi-role Super Admin session to open the platform shell. Missing or mismatched workspaces now fail closed with sign-out rather than falling through to another role. Backend eligibility and residential approval checks were not changed.
- Added `frontend/test/auth_workspace_routing_test.dart`: verifies all four portal routes for a multi-role account and rejects mismatched, missing, and residential assignments without a flat scope.
- Created one local SQLite development account `tester@saark.test` using bcryptjs (same existing hashing mechanism and cost); password is intentionally not recorded here. Setup was guarded to the local development DB and skipped existing user/assignment rows on re-entry. It was not added to application code, seed files, or documentation beyond the email/scope status here.
- Enabled assignments: `super_admin` (platform), `distributor_admin` scoped to Siddhi Industries (`d8a2542b-faaf-4117-8dc0-39851e6b7160`), `society_admin` scoped to Desitiny (`dc557b30-1607-4151-b730-6e4e0efbba3c`), and `viewer` scoped to Desitiny / Tower A / Flat 101 (`3cecba06-0d02-45d7-8979-ca4d67f54654`). Desitiny's existing distributor parent remains SAARK, not Siddhi Industries.
- Flat 101 was Vacant and had no membership before setup. The existing registration endpoint created a Pending Verification membership; email verification transitioned it to Pending Approval; an authenticated Society Admin session approved it through the existing approval endpoint, which created the viewer assignment and set the flat to Occupied. Membership status is Approved and emailVerified is true. The setup approval was performed by this test account's assigned Desitiny Society Admin role; there is no separate independent reviewer recorded for this test membership.
- A fresh SQLite backup was created at `backend/saark_bms.sqlite.task2-test-account-20261210-110601.bak`. SQLite integrity, schema, table counts and all row contents matched immediately before setup. Comparing the backup to the live DB afterward found no deleted pre-existing rows; the only pre-existing row changed was Flat 101's occupancy status through approval. New rows are one user, four assignments, one approved membership, and ten expected authentication audit entries from API/browser login tests. Existing email (a personal address, redacted) remains present. Inspected mail call sites address applicant/appointed-person email parameters; they do not dynamically enumerate Super Admin accounts. No mail, SMTP, or approval-recipient code was changed.
- Backend build passed. The isolated backend login regression test passed (1/1). Flutter routing test passed (2/2). Targeted Flutter analysis reported no errors; it retained a Flutter material deprecation info. Isolated startup against a copy of the DB completed with no schema or record changes.
- Runtime API checks through the local backend passed for all four test-account portals and returned the expected role/scope assignment each time; the registration, verification and approval state transitions also passed. In a real Flutter web browser session, Super Admin, Distributor, Society Head (Desitiny identity/scope visible), and Residential dashboards opened correctly; refresh restored the selected residential, distributor, society, and platform workspaces; logout returned to the portal login screen and switching from Residential to Distributor, Society Head, then Platform Admin did not retain the prior dashboard. Existing Super Admin and Distributor passwords were unavailable for credential-based login verification; their records were preserved, but those legacy logins are not claimed tested. Mail/approval recipient source paths were unchanged; invitation workflows were not exercised in this run. Flutter emitted a pre-existing `ListTile` decoration assertion on the Platform Admin dashboard; it was not changed as part of this task.
- Local backend, Flutter web, and Mailpit services are running on ports 3000, 8080, and 8025 (SMTP 1025); each HTTP UI/API endpoint returned 200. No Task 3 society-level permission changes were made.

## Task 3A — active workspace authorization foundation (2026-12-10)

- Root cause confirmed: the login token carried a selected workspace, but `JwtStrategy.validate` discarded it and repopulated `request.user.assignments` with every current assignment. `RolesGuard` and `ScopeHelper.isSuperAdmin` treated any `super_admin` assignment as global, so non-platform sessions inherited platform authorization. Scope helpers likewise considered all user assignments.
- `JwtStrategy` now requires a signed portal and assignment ID, reloads the enabled account/assignment, validates the role-to-portal mapping and required scope, and for Residential rechecks an email-verified Approved membership for that exact society/flat. Role and scope values in token workspace are ignored; the workspace is reconstructed from current database assignment state. Invalid, disabled, revoked, portal-mismatched, or missing workspaces are unauthorized.
- The request `AuthUser` now exposes an explicit `activeAssignment` and `workspace`; its compatibility `assignments` list contains only that active assignment. The login response may still show the account's assignments for portal choice, but JWT claims no longer carry the assignment list. `RolesGuard` checks the active role only and grants its global bypass only to a validated `platform_admin` / `super_admin` workspace. `ScopeHelper` uses the active assignment and retains role-based descendant checks for Distributor and Organisation parent scopes.
- `frontend/lib/providers/auth_provider.dart` now restores only the server-returned workspace from `/auth/me` after verifying it matches the persisted portal and assignment ID. Its `isSuperAdmin` UI predicate is true only for the exact active Platform Admin assignment; client-side visibility remains presentation only, with backend checks authoritative.
- Added `backend/test/active-workspace-authz.test.cjs` for global-vs-scoped role behavior, parent-child distributor scope, portal-role isolation, forged scope claims, absent/invalid/disabled assignments, and revoked Residential approval.
- Validation: `npm.cmd run build` passed; `node --test test/active-workspace-authz.test.cjs` passed (1/1); `node --test test/auth-login-regression.test.cjs` passed (1/1), covering four-portal login and selection behavior. Backend restarted with the compiled authorization changes and `/api/docs` returned HTTP 200. No automated browser testing was performed, per request.
- Targeted `flutter analyze lib/providers/auth_provider.dart --no-fatal-infos --no-fatal-warnings` reported no errors; one existing Flutter Material deprecation info remains.
- Endpoint-specific isolation remains for the next task: Residential `pending-approvals` currently queries all memberships, and approval/rejection service methods do not constrain the membership to the actor's society or enforce the exact pending status. Residential device listing currently scopes by society, not the viewer's flat, so it can expose devices elsewhere in that society. Other dashboard aggregation/list endpoints (including tower/flat counts and Society Head filters) still require endpoint-by-endpoint validation and were not rewritten here.
- No database entities, schema, hierarchy, existing credentials, roles, or mail configuration were changed.

## Task 3B — distributor workspace isolation (2026-12-10)

- Distributor-scoped organisation, society, tower, device, audit activity, resident-count and hierarchy statistics queries now use the active validated distributor workspace and its descendants. Platform Admin retains global visibility.
- Organisation creation in a Distributor workspace forces the active distributor ID; the Distributor UI no longer exposes a parent-distributor selector. Society creation derives the distributor from the selected parent organisation, and the Distributor UI limits parent organisations to the active network.
- Backend mutations reject foreign entity IDs and parent IDs, including attempted re-parenting of organisations, societies, towers and devices from manually modified requests. Required parent records are also validated before access checks and audit logging.
- Society Head appointment uses the existing invitation flow and records the target society assignment; it is scope-checked and exposed only to authorised administrative roles. Existing-account activation remains protected by the authenticated-account check from Task 2.
- Added `backend/test/distributor-network-isolation.test.cjs` covering list filtering, foreign-parent mutation rejection, resident counts and hierarchy statistics. Backend build passed; the distributor isolation and active-workspace suites passed (7/7); the existing Flutter workspace-routing suite passed (2/2). Focused analysis of the distributor dashboard, organisation and society screens reported no errors, with only existing Flutter deprecation infos.

## Tasks 3C and 3D — Society Head and Residential workspace isolation (2026-12-10)

- Society Head requests now remain constrained to the active society through the existing scope helper across societies, towers, flats, devices, residents, complaints and audit activity. Tower management hides the `All Societies` selector and uses the assigned society for listing and creation; the existing dashboard layout is preserved.
- Pending resident approvals now return only verified `Pending Approval` memberships within the Society Head's society. Approval and rejection validate actor scope, society/tower/flat relationships and the exact pending state; repeated approval side effects are rejected, existing assignments are reused rather than duplicated, occupancy history is preserved, and rejection is audited.
- Residential device reads are limited to the active approved flat. Residential resident-directory reads are limited to the active flat/household scope. Complaint reads are limited to the resident's own complaints; complaint creation derives the approved membership's society, tower and flat instead of trusting frontend IDs. Residents cannot change complaint status or escalate complaints, while administrative status changes are scope-checked.
- The Society Head dashboard now gets resident totals from the scoped resident-count endpoint because the approval endpoint intentionally returns pending requests only. Authorization-related count discrepancies are addressed; configured-versus-generated flat capacity remains deferred to the dedicated tower/flat phase.
- Added `backend/test/society-residential-isolation.test.cjs` covering Society Head cross-society approval rejection, invalid approval state rejection, Residential flat-level device isolation and complaint property derivation. Backend build passed; the combined active-workspace, Distributor, Society Head and Residential suites passed (11/11). Targeted Flutter analysis passed with no errors; existing Flutter deprecation and async-gap infos remain.
- Remaining blockers: no database-backed runtime or browser test was run; manual verification is still needed with the existing test account and isolated cross-society/cross-flat records. Structural flat-count reconciliation, broader household policy decisions, hardware controls/telemetry, hierarchy expansion and branding remain out of scope.

## Step 1 — verification and Builder/Project authorization (2026-12-10)

- Baseline before changes: backend build passed; all existing suites passed (12/12).
- Root cause: `builders` and `projects` controllers had no `@Roles`, and `RolesGuard` allows any authenticated session when no roles are declared; services applied no scope. Any session, including Residential, could list or create builders/projects.
- Changed: `backend/src/builders/{builders.controller,builders.service,builders.module}.ts`, `backend/src/projects/{projects.controller,projects.service,projects.module}.ts`. Access limited to Super Admin, Distributor Admin and Organisation Admin; lists and creation are constrained to the active distributor/organisation; parent organisation, parent builder and project owners are validated; request bodies are whitelisted; sub-builder limit (5) retained. Sub-organisation inheritance and a Builder role are deferred to Step 2.
- Added `backend/test/builders-projects-scope.test.cjs` (6 tests). Result: 18/18 suites' tests passed. Boot against a database copy succeeded; unauthenticated `/builders` and `/projects` return 401. The real SQLite file was not modified.
- Recorded the owner-confirmed hierarchy and branding rule in AGENTS.md. Known from screen recording: Add Tower sends a total `flats` value instead of `flatsPerFloor` (cause of 50 configured vs 40 generated flats); scheduled for the tower/flat phase.

## Phase 3A — Organisation backend and hierarchy (2026-12-11)

- Organisation ownership now supports distributor-managed organisations, independent organisations with a nullable distributor, and one optional child level through the self-referential `parent_organisation_id` relationship. A root organisation may create at most five direct sub-organisations; nested sub-organisations and child-created sub-organisations are rejected.
- Added organisation network scoping for Super Admin, Distributor Admin and the prepared `organisation` workspace portal. Parent organisation workspaces can monitor their direct descendants; sub-organisation workspaces remain limited to themselves. Organisation-admin assignments validate the target organisation and inherit its distributor scope.
- Extended the existing Organisation API with `GET /organisations/:id/overview` and `GET /organisations/:id/hierarchy`. Overview counts use scoped records for sub-organisations, builders, projects, societies, towers, flats, equipment and residents. Existing create/list/detail/update endpoints now support independent and sub-organisations without dummy distributors.
- Direct Society access accepts parent-organisation monitoring for the permitted one-level descendant network, while Society Head, Residential and Distributor scope rules remain backend-authoritative. Distributor workspace isolation and existing active-workspace authentication were retained.
- Existing branding resolution is reused: organisation workspaces inherit distributor branding when `distributorId` is present and resolve to SAARK branding when independent. Significant organisation and sub-organisation creation/update actions use the central audit log with actor and network scope.
- Added `backend/test/organisation-phase3a.test.cjs` covering independent and distributor-managed creation, five-child limit, nested-child rejection, parent/child and cross-network isolation, overview counts, organisation workspace validation and branding inheritance. Build plus focused Phase 3A and existing authentication/distributor/builder suites passed (21/21). TypeORM synchronization passed against a temporary database copy; the live SQLite database hash was unchanged.
- No live schema synchronization or migration was applied. The entity changes require deployment schema review before production use; the live database was preserved.

## Phase 3B — Organisation onboarding and authentication (2026-12-11)

- Reconfirmed the live SQLite schema against the compiled TypeORM entities before starting the updated backend. The schema snapshot was unchanged after an isolated `synchronize: true` run (`pendingDdl: true`); no `ALTER`, table rebuild or `DROP TABLE` operation was required.
- Added a public independent Organisation registration endpoint: `POST /organisations/register`. It creates a real distributor-null Organisation, an Organisation Admin user and an enabled Organisation assignment in one transaction. It does not create a dummy Distributor or require SAARK approval.
- Added Organisation administrator invitations: `POST /organisations/:id/invite-administrator`. Distributor and authorised Organisation administrators are scope-checked; invitations use the existing hashed-token invitation table and Mailpit-compatible mail service. Activation reuses `POST /invitations/verify` and `POST /invitations/activate`, creates an Organisation assignment, preserves existing credentials and supports child Organisation administrators.
- Added a dedicated Organisation portal and workspace route in Flutter. Organisation login now validates `portal: organisation`, restores the active assignment, resolves SAARK branding for independent networks, inherits Distributor branding for managed networks and uses scoped Organisation overview counts.
- Added the five-direct-child/single-level rules to the onboarding path by reusing the Phase 3A Organisation service. Organisation admins may create children only from a lead Organisation; child workspaces cannot create further children. Parent, child, sibling and cross-network access remains backend-authoritative.
- Verification: backend build passed; all backend regression tests passed (28/28); isolated end-to-end smoke test passed for independent registration, Organisation login, child creation, Mailpit invitation, activation, child login, scoped overview, duplicate registration rejection (409) and invalid credentials (401). Focused Flutter analysis reported no errors, with existing Material deprecation/const infos only. Live SQLite integrity check returned `ok` and foreign-key check returned no rows after the authorised backend restart.
- Remaining limitations: browser-based manual testing is still required for responsive Organisation portal flows, invitation-link navigation, refresh/logout/session restoration and distributor-branded Organisation mail/workspaces. Builder implementation, full dashboard completion, hardware integration and final UI testing remain pending.

## Dashboard verification phase — 2026-12-11

- Read-only dashboard requirements were reconciled with the existing Antigravity changes. The shared `BusinessWorkspaceShell` now supplies the dark independently scrolling sidebar, responsive drawer, dynamic workspace branding, authenticated identity and parent back navigation for Distributor, Organisation and Builder shells.
- Distributor and Organisation dashboards use backend-backed overview metrics, scoped quick-action destinations and explicit unavailable states for workflows that do not yet have a supported backend implementation. Organisation directory selection opens the selected Organisation shell without changing the authenticated Distributor workspace.
- Added a functional scoped Builder directory and Add Builder form using `GET /builders` and `POST /builders`. Selecting a Builder opens the reusable Builder shell. Selected Builder project counts use `GET /projects?builderId=...`; society, tower, flat, equipment and resident metrics remain unavailable where the current schema has no Builder relationship, rather than displaying unrelated totals.
- Verification completed: focused Flutter analysis has no errors; `flutter build web` passed; focused authentication/branding Flutter tests passed (4/4); backend regression status remains 28/28 from Phase 3B. The repository's unrelated legacy `frontend/test/widget_test.dart` still has missing `material_ui`/`MyApp` symbols in whole-project analysis.
- Remaining dashboard limitations: Invitations, Approvals, Projects, Operations, Reports, Sub-builders, Project Handover and full Builder-specific hierarchy screens remain honest incomplete states; browser navigation, screenshots, two-distributor branding comparison and final responsive UI QA still require manual verification.


## Master workflow correction — Business portal routing & Organisation navigation (2026-12-11)

- Fixed `frontend/lib/screens/business_category_screen.dart`: Distributor card now opens `DistributorPortalScreen`, and Organisation card now opens `OrganisationPortalScreen` (previously swapped). Builder card still routes to `DistributorPortalScreen` until a dedicated Builder portal is implemented.
- Fixed `frontend/lib/screens/organisations_screen.dart`: removed the `_distributors.isEmpty` gate on the Add Organisation button so independent Organisation admins can create Sub-organisations (`parentOrganisationId` set from active workspace; `Parent Distributor` hidden in Organisation workspace and optional for Super Admin). Added `onTap` on Organisation list items to open `OrganisationShell(organisationId, organisationName)`.
- Updated `frontend/lib/widgets/organisation_shell.dart` and `frontend/lib/screens/organisation_dashboard_screen.dart` to accept optional `organisationId` and `organisationName` for reusable parent-to-child navigation with back-button support.
- Verification status: Implemented, not browser-verified or CLI-tested in this session (`flutter`, `node`, `npm`, and `git` were not in the sandboxed PATH, and `chrome_devtools` MCP server was unavailable).
- Exact next task: Run `flutter analyze`, `flutter test`, `npm.cmd run build`, and `node --test` in an environment with Flutter/Node in PATH, and verify Business portal routing and Distributor-to-Organisation navigation in the browser at `http://127.0.0.1:8080`.


## Distributor, Organisation and Builder Dashboard UI Implementation (2026-12-11)

- Created shared reusable dashboard kit in `frontend/lib/widgets/business_dashboard_kit.dart`: `BusinessWorkspaceShell` (responsive dark navy `#0D2432` sidebar, dynamic `BrandingProvider` logo/title, collapsible nav groups, top header with workspace name/type badge, search, notifications, theme toggle, user profile/role, logout, and optional back button), `BmsStatCard`, `BmsSectionCard`, `BmsQuickActionButton`, and `BmsHonestState`.
- Updated `frontend/lib/widgets/distributor_shell.dart` and `frontend/lib/screens/distributor_dashboard_screen.dart` to use the shared design system, full Distributor sidebar navigation, clickable stats, Quick Actions, Approval Centre, Infrastructure Summary, and Network Activity.
- Updated `frontend/lib/widgets/organisation_shell.dart` and `frontend/lib/screens/organisation_dashboard_screen.dart` to use the shared design system, Invitations instead of Approvals, Sub-organisation capacity/1-level limit indicators, and reusable `organisationId`/`organisationName` parent-to-child navigation.
- Created `frontend/lib/widgets/builder_shell.dart` and `frontend/lib/screens/builder_dashboard_screen.dart` using the shared design system, Invitations instead of Approvals, Sub-builder capacity/1-level limit indicators, and honest unavailable states for pending Builder-specific APIs.
- Verification status: Implemented in Flutter; `flutter analyze`, `flutter build`, and browser verification at `http://127.0.0.1:8080` remain blocked in this sandboxed session because `flutter` is not in `PATH` and the `chrome_devtools` MCP server is unavailable.

## Dashboard workspace identification follow-up (2026-12-12)

- Extended the existing `business_dashboard_kit.dart` shell with a prominent workspace identity header: selected name, type-specific icon and colour, readable authenticated role label, parent label and compact breadcrumbs. Distributor branding remains the sidebar/header branding source; workspace colours are limited to the identity marker.
- Organisation shells now resolve `Organisation` versus `Sub-organisation` from the real `parentOrganisationId`. Builder shells resolve `Builder` versus `Sub-builder` from the real `parentBuilderId`; parent and organisation breadcrumb targets use existing authorised workspace screens. Sub-workspaces no longer present child-creation actions and explain the one-level restriction.
- Existing organisation and builder read responses now include computed parent/organisation names for the header context. No authentication role, hierarchy rule, database record, migration or workflow was changed. Builder administrator authentication remains outside the current backend capability; Builder dashboards continue to use honest unavailable metrics where no scoped API exists.
- Distributor activity preview now formats audit actions into readable descriptions and local relative/date timestamps, including an affected name when present in `updatedValues`.
- Verification: backend `npm.cmd run build` passed; focused Flutter analysis reported no errors (only existing Flutter Material deprecation/info diagnostics and minor style warnings); focused Flutter tests passed 4/4 (`branding_provider_test.dart`, `auth_workspace_routing_test.dart`); `flutter build web` passed.
- Browser status: `http://127.0.0.1:8080` loaded with page title `BMS`, but an existing process already owned port 8080 and the available page showed only the accessibility control without an authenticated session. Distributor → Organisation → Builder navigation, inherited branding, sub-organisation/sub-builder fixtures, screenshots and responsive visual QA remain manual follow-up items. Do not treat compilation as visual verification.

## Task 0 — development demo data setup (2026-12-12)

- Added the explicit manual seed command `npm.cmd run seed:demo` in `backend/package.json`, implemented by `backend/scripts/seed-demo-data.ts`. It uses TypeORM with `synchronize: false`, refuses `NODE_ENV=production`, runs in a transaction, marks generated rows with `demo-seed-task0-v1`, and is repeat-safe. Cleanup is explicit only: `npm.cmd run seed:demo:cleanup`; it targets marked rows and aborts on later non-demo foreign-key dependants.
- Backup created before insertion: `backend/saark_bms.sqlite.task0-pre-seed-20261212-104243.bak`. Live and backup were both 282,624 bytes and SHA-256 matched (`8B42B3659784C43CFCEFF8FA5C033EAF7A2471A9655B793286CB3BDECF8416D5`). The live SQLite file is ignored by Git; the legacy `.bak` file is tracked, while this new backup is ignored by the existing backup pattern.
- Generated demo rows: 3 Distributors (Bajaj Industries, Meridian Water Systems, Aranya Infrastructure), 8 lead Organisations, 6 Sub-organisations, 10 Builders, 8 Sub-builders, 15 Societies, 30 Towers, 150 represented Floors (5 `Tower.floors` values per tower), 600 Flats, 100 approved Resident memberships/users, 15 Society Head users/assignments, and 30 registered Devices marked `Not Connected`. The current database totals are 7 distributors, 17 organisations, 19 builders, 17 societies, 32 towers, 640 flats, 140 users, 143 assignments and 31 devices because existing records were preserved.
- Generated accounts use existing bcrypt hashing and assignment mechanisms. The ignored local credentials reference is `backend/.demo-credentials-task0.md`; it is not committed and is preserved on repeat runs. No existing account password or role was modified.
- Verification: second seed execution completed without changing counts; SQLite `integrity_check` returned `ok`; `foreign_key_check` returned 0 rows; all pre-seed row counts for distributors, organisations, builders, societies, towers, flats, users, assignments, devices and memberships match the backup. A Distributor API smoke check logged in as `distributor1@demo.saark.local`, returned only Bajaj Industries, and returned scoped counts of 5 organisations, 7 builders, 6 societies, 12 towers, 12 devices and 40 residents. A cross-network Organisation read returned HTTP 403.
- Unsupported and intentionally unseeded: Staff/technician roles (not present in `RoleName`), separate Floor entities (floors remain tower columns plus flat floor numbers), projects, live telemetry, readings, controller connections and hardware status. Builder/Sub-builder administrator scopes and Builder/Sub-builder-owned Societies were added in the approved foundation phase below.
- Cleanup validation: `npm.cmd run seed:demo:cleanup` was executed against a temporary copy only; it removed marked demo rows and left the copied database's pre-existing counts at 4 distributors, 3 organisations, 1 builder, 2 societies, 2 towers, 40 flats, 8 users, 1 device and 3 memberships. The live database still contains all 14 demo organisations after this dry-run.

## Approved builder/Society foundation and scoped onboarding (2026-12-12)

- Fresh pre-foundation backup: `backend/saark_bms.sqlite.pre-foundation-20261212-113428.bak`; SHA-256 `B7E81E7B71B977D2AD6DDEC7678E7CFBFF87E1D05DC4231CC3266435678CDC43`.
- Controlled migrations `1710000000000-BuilderSocietyFoundation` and `1710000001000-InvitationBuilderScope` were tested on an isolated copy before live application. They add nullable Builder scope to Societies, role assignments and invitations, make Society Organisation ownership nullable, add Builder roles, validate exactly one active Society parent, and add indexes/foreign keys. TypeORM `synchronize` is disabled.
- Isolated migration repeatability, SQLite integrity, foreign-key checks and pre-migration row counts passed. Live migration and repeat seed integrity checks passed.
- Backend now supports scoped Builder/Sub-builder roles, direct administrator creation, hashed Builder invitations, activation/password creation, Builder/Sub-builder-owned Societies, project scope and Distributor-targeted Builder application approval. Existing Organisation-owned Societies remain unchanged.
- Demo seed now adds valid Builder/Sub-builder Society parents plus 10 `builder_admin` and 8 `subbuilder_admin` assignments without resetting existing rows.
- Backend build passes. Flutter web compilation produced `frontend/build/web/index.html`. Whole Flutter analysis/tests retain the pre-existing broken `frontend/test/widget_test.dart`; existing CommonJS backend tests expect a legacy `dist/` layout while Nest outputs `dist/src/`.
- Authenticated API smoke testing against the running backend passed for `builder1@demo.saark.local` (`builder_admin`, active Builder workspace, two visible builders) and `subbuilder1@demo.saark.local` (`subbuilder_admin`, one visible Builder). Passwords remain only in the ignored local credentials reference.
- Remaining limitations: complete self-application variants for every possible parent selection, Sub-builder UI creation, authenticated browser/Mailpit click-through, screenshots and final responsive QA remain pending. No dashboard redesign was performed in this phase.

## Workspace navigation and selected-scope bug fixes (2026-12-12)

## Master functional-foundation follow-up (2026-12-12)

## Master task continuation checkpoint 2 (2026-12-12)

## Master task continuation checkpoint 4 (2026-12-12)

### Project Handover contract proposed for approval

No ownership-changing endpoint has been implemented. Proposed contract: a transaction creates an immutable handover request containing source owner, target owner, selected Society/Project IDs, reason, requested-by, approved-by, requested/approved/completed timestamps and an idempotency key. The source owner must authorize the transfer, the target owner must be an existing same-network authorized Organisation or Builder, and the target must explicitly accept before ownership changes. The transaction must lock and validate every selected Society, Tower, Flat and Device; transfer only ownership fields approved by the request; preserve resident memberships, device manufacturer provenance, installation/transfer history and IDs; write before/after audit records; reject cross-network, partial, duplicate or already-completed requests; and provide no destructive rollback that erases history. This requires owner approval and likely a new handover-request/history schema before implementation.

- Prepared migration `backend/src/database/migrations/1710000002000-InvitationState.ts` to add explicit `Pending`, `Accepted`, `Expired` and `Revoked` lifecycle fields plus `accepted_at`, `revoked_at`, `expired_at`, `state_changed_at` and `revoked_by_user_id`.
- Conservative backfill deliberately preserves all existing non-null `used_at` rows as `Legacy Unknown`; it does not guess Accepted versus Revoked. Unused future invitations become Pending and unused expired invitations become Expired.
- Current live backup before application: `backend/saark_bms.sqlite.pre-approved-invitation-state-20261212-145608.bak`, 704,512 bytes, SHA-256 `4AE6928B9B8ECC8269F1C30D61712CAB667840D090A3301611D7F77836575325`.
- Isolated copy migration passed: one migration applied, SQLite integrity `ok`, foreign-key check 0 rows, six Legacy Unknown and one Pending invitation; repeat execution applied 0 migrations. After explicit approval, the same migration was applied live; live integrity is `ok`, foreign-key check is 0 rows, and repeat execution applied 0 migrations.
- Added scoped administrator invitation list/resend/revoke APIs and Organisation/Builder invitation UI. Added Society Head status, revoke and replacement endpoints. Complaint status validation and authorized Society assignment checks are implemented.
- Staff onboarding remains blocked until the prepared Staff/Technician role and assignment schema is approved and applied. Project Handover remains documentation-only pending approval of the transfer contract.

### Combined Staff/Technician and Project Handover schema proposal

- Prepared, but not registered in the live migration runner: `backend/src/database/migrations/1710000003000-StaffAndProjectHandoverFoundation.ts`.
- Staff foundation: additive `staff_assignments` with user, Society, role (`staff` or `technician`), responsibilities, enabled/deleted audit fields and foreign keys. The migration also inserts the two role catalogue rows only when absent.
- Handover foundation: `project_handover_requests` with source/target Organisation or Builder, requester/acceptor, lifecycle timestamps, reason and unique idempotency key; `project_handover_history` preserves before/after ownership snapshots and the actor. No ownership-changing operation is included.
- Isolated test command: copy the current backup, set `SQLITE_DB_PATH` to that copy, then run `npx.cmd ts-node scripts/test-proposed-foundation.ts`. Tested twice on an isolated copy: first run applied 1 migration, roles count 9, all new tables 0 rows, SQLite integrity `ok`, foreign-key check 0; second run applied 0 migrations and passed the same checks.
- This migration is now applied live after explicit approval. The remaining Staff invitation limitation is the separate missing societyId field in invitations; no code fabricates that scope.

### Master continuation checkpoint 6 — implementation after approval

- Fresh live backup before migration: `backend/saark_bms.sqlite.pre-staff-handover-20261212-150921.bak`, 704,512 bytes, SHA-256 `714DD201D75124FCFA87C0C81D3D773C44AD9C8567CCC5FB10BCB8FA70B9662C`.
- Pre-migration counts were preserved exactly after application: distributors 7, organisations 18, builders 21, societies 17, towers 32, flats 640, users 158, role assignments 161, devices 31, memberships 103, invitations 7, audit logs 135 and complaints 2. Integrity `ok`, foreign-key check 0, repeat migration 0.
- Staff/Technician backend implementation includes scoped assignments, role validation, staff portal JWT validation and complaint assignment authorization. Demo seed now creates 15 repeat-safe Society-scoped assignments (7 staff, 8 technicians).
- Project Handover now has request/list/accept endpoints. Acceptance validates the exact target administrator, changes project ownership and completes the request in one transaction, writes history and an audit event, and preserves unrelated resident/device records.
- `GET /hierarchy/search?q=` searches the caller's scoped hierarchy tree. `GET /hierarchy/reports/summary` returns database-backed summary statistics. Audit filters now support `organisationId` and `entityId`.
- Society Head directory UI now exposes Replace Head and Revoke Head. The backend keeps the current active Head until replacement activation.
- Remaining schema blocker: `invitations` has no nullable `society_id`; secure Society-scoped Staff/Technician invitations require an additional migration. The current Staff assignment endpoint is intentionally separate and does not fabricate invitation scope.

### Remaining combined schema audit — checkpoint 7

- The current schema audit identified these missing requirements and consolidated them in `backend/src/database/migrations/1710000004000-OperationsAndInvitationScopeFoundation.ts`: nullable `invitations.society_id`; `maintenance_tasks`; `maintenance_task_assignments`; `maintenance_task_progress`; `maintenance_task_completions`; `society_head_appointments`; `society_notices`; and `equipment_lifecycle_history`.
- Maintenance schema supports Society/property/device scope, priority, status, percentage progress, due dates, assignment to an existing StaffAssignment, progress history, completion, and separate administrator verification.
- Appointment history preserves Society Head appointment/revocation records independently of current role assignments. Notices are Society-scoped and auditable through their author. Equipment history preserves device movement, manufacturer/serial metadata when available, source/target property, actor and notes without fabricating telemetry.
- Isolated command: copy the current live database to a temporary SQLite file, set `SQLITE_DB_PATH`, and run `npx.cmd ts-node scripts/test-remaining-foundation.ts`. Result: 1 migration applied, all new table counts 0, integrity `ok`, foreign-key check 0; repeat applied 0. Live database was not changed.
- Frontend additions: `frontend/lib/screens/staff_screen.dart`, `reports_screen.dart`, `global_search_screen.dart`, and `project_handover_screen.dart`; connected through the existing workspace shells with selected workspace API scope.
- Static Flutter verification: `flutter build web` output was served with Python `http.server` at `http://127.0.0.1:8081/` and returned HTTP 200. The page loaded without relying on DWDS. The existing shared 8080 page remains a Flutter accessibility placeholder and cannot be authenticated through the browser tool.

### Master continuation checkpoint 10 — final functional-gap pass

- Maintenance UI now selects actual Society-scoped Staff/Technician assignments from `/staff?societyId=...` and calls secured assign, progress and verify endpoints. Creation includes Society and priority.
- Added `EquipmentHistoryScreen`, wired from the Society workspace, using scoped `/devices` and `/equipment-history` requests.
- Notices UI now publishes administrator-authored notices through `POST /notices`; `GET /notices` remains published-only and scoped.
- Added staff portal login coverage. Backend suite reports 36 passed and 1 intentionally skipped. The skipped test is only the isolated migration-schema check when `REMAINING_FOUNDATION_DB` is absent.
- Demo counts: 7 distributors, 18 organisations, 7 sub-organisations, 21 builders, 9 sub-builders, 17 societies, 32 towers, 640 flats, 103 memberships, 10 projects, 15 staff assignments, 15 maintenance tasks/assignments, 15 notices, 17 complaints, 31 devices, 30 lifecycle records, 22 invitations and 150 audit records.
- Focused Flutter tests pass 4/4 and web build passes. Full Flutter testing remains affected by the pre-existing `test/widget_test.dart` dependency/obsolete `MyApp` test.

### Master continuation checkpoint 11 — showcase preparation

- Repeat-safe seed now provides Project Handover `Pending` and `Completed` records with history, complaints in `Submitted`, `Assigned`, `In Progress`, `Resolved` and `Verified` states, and maintenance `Open`, `Assigned`, `Completed` and `Verified` examples.
- Invitation showcase states include one each of `Accepted`, `Expired` and `Revoked`.
- Replaced the obsolete widget test; complete Flutter suite passes 5/5. Backend build/tests and web build pass. No telemetry or migration was added.

### Master continuation checkpoint 9 — post-approval completion pass

- Global search now includes authorized Builder, Sub-builder and Project records, and Maintenance worker authorization resolves the authenticated user's Society-scoped StaffAssignment.
- Backend build passed; 35 tests passed and 1 isolated-schema test was intentionally skipped without its environment variable. Flutter web build passed.
- Authenticated browser/Mailpit click-through remains unavailable through the shared accessibility surface. Maintenance UI still lacks a full assignment dialog and equipment lifecycle has API coverage but no dedicated history screen.

### Master continuation checkpoint 8 — approved operations foundation

- Fresh live backup before applying migration `1710000004000`: `backend/saark_bms.sqlite.pre-operations-scope-20261212-154504.bak`, 733,184 bytes, SHA-256 `160D766902C7EC2283BA6A13231843BED83CFAC73991D0EFB95013E85901B970`.
- Pre-existing counts were preserved: distributors 7, organisations 18, builders 21, societies 17, towers 32, flats 640, users 173, role assignments 176, devices 31, memberships 103, projects 0, invitations 7, audit logs 135, complaints 2, staff assignments 15, handover requests/history 0. After application: integrity `ok`, foreign-key check 0, repeat migration 0.
- Staff invitations now use `invitations.society_id`; activation creates a Society-scoped staff/technician role assignment and staff portal login validates both the JWT assignment and active StaffAssignment.
- Maintenance endpoints: `GET/POST /maintenance`, `POST /maintenance/:id/assign`, `PATCH /maintenance/:id/progress`, `POST /maintenance/:id/complete`, `POST /maintenance/:id/verify`.
- Notices endpoints: `GET/POST /notices`, always scoped through Society authorization. Equipment history endpoints: `GET/POST /equipment-history`, and both delegate device access validation to the existing scoped DevicesService.
- Seed enrichment is repeat-safe and now produces 10 projects, 15 tasks and task assignments, 15 notices, 30 equipment lifecycle entries, 17 complaints, 22 invitations and 150 audit records without telemetry.
- Backend API smoke availability: `http://127.0.0.1:3000/api/docs-json` returned HTTP 200; CORS remains enabled. Static Flutter build at port 8081 returned HTTP 200.

- Standardized Tower and Flat occupancy/resident calculations on approved, email-verified memberships. Occupied flats count distinct qualifying `flatId` values; vacant flats are derived from actual flat records. No records were changed.
- Added backend rejection for nested Sub-builder parents, scoped Society Head status (`Active`, `Invitation pending`, `Invitation expired`, `No Head appointed`) and duplicate appointment protection.
- Added the basic scoped Project directory/create screen for Organisation and Builder workspaces. Project Handover remains deferred because no safe transfer contract is confirmed by the current schema.
- Added functional local Builder directory search and recorded the selected workspace scope in all Project requests.
- Verification: backend build passed; CommonJS tests passed 29/29; focused Flutter tests passed 4/4; `flutter build web --no-pub --no-wasm-dry-run` passed. Browser page remains limited to the Flutter accessibility placeholder; clicking it timed out because the element is outside the viewport, so authenticated manual flows are unverified.

- New audit evidence confirmed that Society creation was blocked at the controller role guard for Distributor administrators even though `SocietiesService` already validated selected Builder descendant access. `DISTRIBUTOR_ADMIN` is now accepted for Society creation; the service still requires exactly one Organisation or Builder parent and rejects foreign parents.
- Builder workspace overview metrics now use `GET /builders/:id/overview` and aggregate only the selected Builder plus its direct Sub-builders. The response includes projects, Societies, Towers, Flats, equipment and approved verified residents; the Flutter Builder dashboard maps these values instead of displaying unavailable dashes.
- Distributor-root Society creation is hidden in the Flutter directory. Organisation and Builder workspace creation retains the selected parent context. No database migration or live data mutation was performed.
- Verification after these changes: backend build passed; CommonJS regression tests passed 28/28; focused Flutter analysis reported no errors. Browser remains blocked because the shared page is not an authenticated running Flutter session.

- Organisation directories now send `parentOrganisationId`; Builder directories send `parentBuilderId` or the selected `organisationId`. The Sub-builder directory is functional, supports creation/invitation/counts, enforces the five-child limit and blocks a second sub-builder level.
- Society and Tower directories now use the selected Builder, Organisation or Society query scope. Society records open the existing Society workspace with the actual `societyId`; Towers open selected Tower details and Flats open selected Flat details. Builder-owned Societies do not require an Organisation parent.
- Resident tower statistics now count approved, email-verified ResidentMembership rows for the selected Tower. Residents, Devices, Complaints and Activity in a selected Society workspace also receive the selected Society ID, preventing stale or unrelated records from being displayed.
- Added mounted-state guards to shared asynchronous loaders. This addresses callbacks attempting to update disposed workspace widgets; the `_dependents.isEmpty` assertion was not reproduced from the supplied browser page because the shared page exposed no authenticated session, so repeated authenticated navigation still requires manual verification.
- Backend verification: build passed; CommonJS regression suite passed 28/28; no migration or database reset was performed. Flutter focused analysis reported no errors (41 existing deprecation/style infos/warnings); focused workspace/branding tests passed 4/4; `flutter build web --no-pub` passed.
- Browser verification: not completed. The shared browser page could not be read/authenticated, so screenshot evidence, authenticated Distributor → Organisation → Builder → Society → Tower → Flat navigation, login matrix, responsive overflow checks and Mailpit click-through remain pending. Use the running app at `http://127.0.0.1:8080` with the ignored local credentials reference for manual verification.


## High-Fidelity Business Dashboard Implementation (2026-12-12)

- Enhanced `frontend/lib/widgets/business_dashboard_kit.dart` with the approved reference palette (`#0B2535` sidebar, `#008B8B` active teal, `#E5EDF4` page background, `#1761C5` primary blue, `#6941A5` purple accents), collapsible sidebar, breadcrumb/parent-workspace header, `BmsStatCard`, `BmsSectionCard`, `BmsStatusBadge`, `BmsCapacityBar`, and `BmsQuickActionButton`.
- Updated `frontend/lib/widgets/distributor_shell.dart` and `frontend/lib/screens/distributor_dashboard_screen.dart` to match the Distributor Network Control Centre reference: 7-group sidebar, 5-card top stats row, 72:28 Business Network Explorer expandable tree-table with `Open Workspace` navigation, and 5 stacked right-side panels (Equipment Distribution, Network Health, Business Administrator Invitations, Recent Network Activity, Quick Actions).
- Updated `frontend/lib/widgets/organisation_shell.dart` and `frontend/lib/screens/organisation_dashboard_screen.dart` to match the Organisation Business Management Centre reference: 6-section horizontal stats strip with 5-segment Sub-organisation capacity bar, 68:32 Business Portfolio (purple-accented Sub-organisation cards) & Associated Builders, and 4 lower panels (Property Portfolio with Directly Managed / Builder-Managed tabs, Water & Equipment Health, Invitations & Activity Feed, Quick Actions Panel).
- Updated `frontend/lib/widgets/builder_shell.dart` and `frontend/lib/screens/builder_dashboard_screen.dart` to match the Builder Property & Infrastructure Management reference: 8-section horizontal stats strip, 64:36 Property Portfolio & Sub-builder Network on the left, Installed Infrastructure, Project Handover, Administrator Invitations, and Quick Actions on the right.
- Verification status: Implemented in Flutter; `flutter analyze`, `flutter test`, `flutter build web`, and browser verification remain pending in an environment with Flutter in `PATH` and an active browser/DWDS session.


## Phase 1 — Distributor Foundation, Navigation and Dynamic Data Accuracy (2026-12-14)

- Fixed equipment assignment counting (`assigned()`) and portfolio property/equipment aggregation in `frontend/lib/screens/distributor_dashboard_screen.dart`.
- Hardened `load()` with per-endpoint `safeGet` so individual non-critical API failures do not block the entire Distributor dashboard.
- Remaining dependencies for later phases: Business application review workflow (Phase 2+), hardware telemetry integration (later phase).
- Verification: `flutter` CLI and `chrome_devtools` MCP are unavailable in this sandboxed session; run `flutter analyze`, `flutter test`, and `flutter build web` locally.


## Phase 1B — Equipment Management Business Rule Correction (2026-12-14)

- Enforced SAARK-only (`super_admin`) equipment mutation authority on `POST /devices` and `PATCH /devices/:id` in `backend/src/devices/devices.controller.ts`.
- Updated `frontend/lib/screens/distributor_dashboard_screen.dart` and `frontend/lib/screens/devices_screen.dart` to remove equipment creation/edit/assignment controls from Distributor and downstream workspaces.


## Phase 2 — Distributor Business Network Management (2026-12-14)

- Completed Organisation and Builder directory grouping, Sub-organisation/Sub-builder creation selectors, Builder editing, and Organisation administrator invitation wiring in `frontend/lib/screens/organisations_screen.dart` and `frontend/lib/screens/builders_screen.dart`.


## Phase 2B — Workspace Scoping and Business Network Functional Corrections (2026-12-14)

- Scoped `OrganisationShell`, `BuilderShell`, `OrganisationsScreen`, and `BuilderDashboardScreen` to the selected entity ID.
- Added dedicated full-page forms (`organisation_form_screen.dart`, `builder_form_screen.dart`).
- Removed `Assign Equipment` from `OrganisationDashboardScreen` and `BuilderDashboardScreen`.
- Remaining items for verification: `MaintenanceScreen` `societyId` pre-selection, `Towers & Flats` dropdown overflow, `flutter analyze`/`flutter test`/`flutter build web`, and browser testing.
## Phase 3 checkpoint — Distributor business onboarding and access (2026-12-14)
- Added the Distributor Business Applications route and dashboard Review Applications navigation. The review screen supports scoped listing, search, status filters, application details, approval confirmation and rejection reasons.
- Distributor application administration now filters by the authenticated Distributor, permits Distributor rejection, blocks repeated terminal decisions, and provisions targeted Organisation applications as Organisations with Organisation Administrator invitations. Existing Distributor approval flow remains preserved for applications without the Organisation/Builder business type.
- Administrator invitation listing excludes Staff/Technician roles; direct Organisation and Builder invitation services now reject duplicate active administrator invitations.
- Backend build and full CommonJS regression suite pass (38 passed, 1 intentional skip). Targeted Flutter dashboard and organisation navigation tests pass. Browser authentication, Mailpit and activation-token flows remain unverified in this session.

## Phase 1 stabilization checkpoint (2026-12-15)

- Explicit hierarchy classification is now required when a create request includes a parent: `isSubOrganisation`/`isSubBuilder` must be true. Parent, depth and five-child limits remain backend-enforced.
- Organisation overview responses now include `parentOrganisationId`, and Organisation-admin read scopes for Builders, Projects, Towers and Equipment include permitted direct Sub-organisations.
- Society Head status checks ignore revoked invitations; managed resend preserves `societyId`; activation audit/response data identifies the Society target.
- Verification: backend build/tests pass (38 passed, 1 intentional skip); Flutter tests pass (12/12) and web build passes. Browser, Mailpit and live mutation click-through remain manual verification items. No migration, database reset, commit or push was performed.
