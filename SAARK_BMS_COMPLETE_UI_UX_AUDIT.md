# SAARK BMS — Complete Application UI/UX, Mobile Responsiveness & Stability Audit

**Audit Date:** 2026-12-19  
**Workspace Audited:** `D:\bms____1\BMS-TEST_1-reconciled`  
**Git Branch & Commit:** `saark-bms-production-ready` @ `1b1ecdaa5c56d15f56b7a3047e8b8f3419ba7843`  
**Audit Mode:** Strict Read-Only Codebase & Configuration Audit (zero source code, database, MQTT, or production server modifications performed)

---

## 1. Executive Summary

SAARK BMS is a multi-tenant Building Management System and Industrial IoT Water Level Monitoring & Control platform built with **Flutter 3.47.5 / Dart 3.13.4** (Web + Android) and a **NestJS / TypeScript / TypeORM / SQLite** backend communicating with physical Modbus RTU slave controllers over **MQTT** and pushing live state to clients via **WebSocket (`/realtime`)**.

### Key Audit Conclusions
1. **Rich Functional Core, Fragmented Mobile Shell & Dead Screens:** The Flutter codebase contains **63 Dart files** implementing **40+ distinct screens, modals, and sheets**. However, several screens exist in `frontend/lib/screens/` as **unmounted/dead code** (`OrganisationDashboardScreen`, `SocietyLiveDashboardScreen`, `SocietyProblemsScreen`, `SocietyStaffScreen`, `SocietyGroupChatScreen`, `DistributorsScreen`, `UsersScreen`, `DashboardScreen`), while active shells (`DistributorShell`, `SocietyHeadShell`) still use desktop-oriented horizontal `AppBar`/tab rows that overflow on 320–430 px mobile viewports.
2. **Critical Mobile Layout & Touch-Target Defects:** Multiple active screens (`SocietiesScreen`, `ResidentsScreen`, `ContextualUsersSheet`, `TowerWorkspaceSheet`, `SocietyHeadDashboardScreen`, `ControllerTankDashboard`, `HierarchyExplorerScreen`) exhibit `RenderFlex` overflows, fixed widths (`width: 420–760`, `width: 440`, `width: 260`), fixed card heights (`mainAxisExtent: 445`, `268`, `96`), or `ListTile.trailing` rows exceeding 200 px on narrow phones.
3. **Flutter Red Screen (`'_dependents.isEmpty': is not true`, `framework.dart:6281`) Root Causes Identified:** Source-code inspection reveals 4 concrete `InheritedElement` / `GlobalKey` / `Navigator` lifecycle hazards: (a) reparenting `GlobalKey<FormState>` across `MediaQuery > 820` rebuilds in `LoginScreen`, (b) concurrent `MaterialApp.home` root swap (`AuthProvider.notifyListeners()`) alongside `Navigator.popUntil` / `pushAndRemoveUntil` in portal screens and `ActivateInvitationScreen`, (c) unmounting shells on `auth.logout()` or `isMobile` transitions while `Drawer` / `PopupMenuButton` / `DropdownButton` overlays are open, and (d) unguarded async `setState` (`DistributorPortalScreen:79`) + undisposed `TextEditingController`s.
4. **Section 10 MQTT Broker vs. Device Health Discrepancy Explained:** `Broker status: Not Connected` can coexist with `Devices: 10 (On: 4, Deg: 5, Off: 1)` and `Avg RTT: 2502 ms, Pending: 0` because `CommunicationService.disconnectInternal()` clears `inFlight` and queues (making `Pending = 0`) and sets `mqttConnected = false`, **but does not clear or mark `this.deviceStates` disconnected**. `getStatusSummary()` continues computing `deviceOverview` and `averageRttMs` from stale in-memory `deviceStates`.
5. **APK Readiness:** Android APK builds (`app-debug.apk`, ~155.6 MB) succeed locally with `--dart-define=API_BASE_URL=http://72.61.242.187:3001`, `INTERNET` permission, and `usesCleartextTraffic="true"`. However, **production Play Store APK readiness is incomplete** because `buildTypes.release` uses debug signing, `AppConstants.apiBaseUrl` defaults to `http://localhost:3000`, `web_image_picker` is a no-op stub on Android, and Windows Smart App Control blocks `gen_snapshot.EXE` during `--release` AOT builds on the current host.

---

## 2. Application Architecture

| Layer | Verified Implementation | Source Reference |
|---|---|---|
| **Flutter / Dart SDK** | Flutter `3.47.5` (stable), Dart `3.13.4`, DevTools `2.60.0` | `flutter --version` |
| **State Management** | `provider: ^6.1.2` (`MultiProvider` at root with `AuthProvider` and `ThemeProvider`), plus `RealtimeService` singleton (`ChangeNotifier`) | `frontend/lib/main.dart:13-19`, `providers/auth_provider.dart:15`, `services/realtime_service.dart` |
| **Navigation / Routing** | Reactive `MaterialApp.home` switching on `Uri.base.fragment.startsWith('/activate-account')` or `auth.isAuthenticated`; imperative `Navigator.of(context).push` / `popUntil` / `pushAndRemoveUntil`; tab/drawer state inside role shells | `main.dart:38-58`, `widgets/app_shell.dart:9-73`, `widgets/super_admin_shell.dart:26-65` |
| **Authentication** | JWT Bearer token + active workspace (`portal`, `assignmentId`, `role`) persisted in `SharedPreferences` (`saark_token`, `saark_workspace`); restored via `GET /auth/me` on startup; HTTP `409` triggers `WorkspaceSelectionRequired` picker | `providers/auth_provider.dart:77-165` |
| **REST Client** | `ApiClient` wrapping `package:http` (`^1.2.1`) with `get`, `post`, `patch`, `delete`, `Bearer` header, and `AppConstants.apiBaseUrl` | `core/api_client.dart:15-71`, `core/constants.dart:1-8` |
| **WebSocket Client** | Conditional export (`realtime_socket.dart`) using `dart:html` WebSocket on Web and `dart:io` WebSocket on Android/iOS; connects to `/realtime`, sends `{'type':'auth','token':...}`, 25 s ping, 1–30 s exponential backoff | `services/realtime_service.dart`, `services/realtime_socket*.dart` |
| **Device State Store (Frontend)** | `RealtimeService` maintains `Map<String, DeviceRealtimeState>` keyed by `deviceId` with `streamSeq`, `stateRevision`, `sessionEpoch`, `availability`, `connectionStatus`, `isStale`, `registerValues` | `services/realtime_service.dart` |
| **Themes** | `ThemeProvider` (`lightTheme` and `darkTheme` using Material 3 `ColorScheme.fromSeed`, `#0F172A` primary, `#0D9488` accent, `#F8FAFC` / `#0B1120` backgrounds). *Note:* `DistributorShell` and `SocietyHeadShell` hardcode light colors and ignore `theme.isDark` | `providers/theme_provider.dart:1-72`, `widgets/distributor_shell.dart:99`, `widgets/society_head_shell.dart:75` |
| **Assets** | `assets/images/tank_shell.png` (372×512 tank graphic), `assets/images/saark_logo.png` (untracked local logo), `MaterialIcons` | `pubspec.yaml:22-24`, `controller_tank_dashboard.dart:920-945` |

---

## 3. APK and Platform Readiness

| Platform / Aspect | Current State | Evidence / Gap |
|---|---|---|
| **Flutter Web** | **Production Ready (Deployed)** | Built cleanly via `flutter build web --no-pub --no-web-resources-cdn` (`Built build\web`); served on Nginx port `8085` (`http://72.61.242.187:8085`) pointing to `http://72.61.242.187:3001`. |
| **Android APK (Debug)** | **Builds & Runs on Phone** | `app-debug.apk` (~155.6 MB) builds cleanly with `kotlin.incremental=false` (required because Pub Cache is on `C:` and workspace is on `D:`) and `--dart-define=API_BASE_URL=http://72.61.242.187:3001`. |
| **Android APK (Release)** | **Blocked on Current Host & Unsigned** | `flutter build apk --release` fails on host due to Windows Smart App Control / WDAC blocking `D:\saark\flutter\...\gen_snapshot.EXE`. `android/app/build.gradle.kts:32-37` still uses `signingConfigs.getByName("debug")`. |
| **Android Manifest** | **Configured for HTTP Testing** | `AndroidManifest.xml:2-7` has `INTERNET` permission, `android:label="SAARK BMS"`, `android:usesCleartextTraffic="true"`, `adjustResize`, and custom `mipmap-*` `ic_launcher.png`. |
| **Android `applicationId`** | `com.saark.bms.saark_bms_frontend` | `android/app/build.gradle.kts:8,19` (still carries template `TODO` comment). |
| **Mobile Image Upload** | **Not Implemented** | `utils/web_image_picker_stub.dart:1` returns `null` on Android/iOS; `pubspec.yaml` has no `image_picker` dependency. |
| **iOS** | **Untested / No Mac Build** | Standard `ios/` template only; not built or verified. |

---

## 4. User Roles and Permission Matrix

### Verified Portals & Roles (`auth_provider.dart:117-125`, `app_shell.dart:9-33`)
1. **`super_admin`** (`portal: 'platform_admin'`) → `SuperAdminShell`
2. **`distributor_admin`** (`portal: 'distributor'`) → `DistributorShell`
3. **`society_admin`** (`portal: 'society_head'`, requires `societyId != null`) → `SocietyHeadShell`
4. **`viewer`** (`portal: 'residential'`, requires `societyId != null && flatId != null`) → `ResidentialDashboardScreen`

*Unrouted / Partial Roles in Code:* `organisation_admin`, `society_head` (as distinct DB role vs `society_admin` portal), `staff` — referenced in `AuthProvider` helpers (`isSocietyHead`, `isStaff`) and user creation dropdowns, **but `AppShell.buildAuthorizedWorkspaceShell` does not route them to any shell**, showing `'Your selected workspace is no longer available.'` (`app_shell.dart:60-71`).

| Role | Default Landing | Navigation Menu | View | Create | Edit | Delete | Device Monitor | Device Control (Write/Relay) | Settings | Restricted / Blocked |
|---|---|---|---|---|---|---|---|---|---|---|
| **Super Admin** (`super_admin`) | `PlatformOverviewScreen` | Drawer (mobile) / Sidebar (desktop): 13 routes | All entities, users, devices, broker, logs | Distributors, Orgs, Societies, Towers, Flats, Devices, Users | All entities, device slots, registers, own profile | Devices, Towers, Users | Full live tanks, 1000-reg debug, MQTT/Modbus monitor | Full (FC06 allowed regs, Auto/Manual, Relay ON/OFF, Raw MQTT publish) | My Account, Dark Mode, Simulation, Broker Settings | `builders` route is placeholder; `UsersScreen` & `DistributorsScreen` unmounted |
| **Distributor Admin** (`distributor_admin`) | `DistributorDashboardScreen` | Horizontal tab bar + `More` menu (8 tabs) | Scoped Orgs, Societies, Towers, Devices, Hierarchy, Audit | Orgs, Societies, Towers, Devices, Users (scoped) | Scoped Orgs, Societies, Towers, Devices, own profile | Scoped Devices, Towers, Users | Scoped live tanks, 1000-reg debug | Scoped tank settings, Auto/Manual, Relay, Register writes | My Account, Dark Mode, Simulation | Cannot access `Approvals`, `Distributors`, `Device & Broker`; `builders` is placeholder |
| **Society Admin / Head** (`society_admin` on `society_head`) | `SocietyHeadDashboardScreen` | Horizontal tab bar (6 tabs: Overview, Towers, Residents, Equipment, Issues, Activity) | Scoped Society, Towers, Flats, Residents, Equipment, Complaints, Audit | Towers, Flats, Residents, Devices | Scoped Towers, Devices, Complaint status (`In Progress`/`Resolved`) | Scoped Towers, Devices, Residents | Scoped live tanks, Debug | Scoped tank settings, Auto/Manual, Relay, Register writes | None (no Settings tab in `SocietyHeadShell`) | Cannot manage Distributors/Orgs/Societies/Broker; `Staff` KPI card links to missing `'staff'` tab |
| **Resident** (`viewer` on `residential`) | `ResidentialDashboardScreen` (Home tab) | Bottom `NavigationBar` (4 tabs: Home, Towers & Tanks, Complaints, Profile) | Own Society Towers & Tanks (`readOnlyResidentMode: true`), own Complaints, Profile | Raise Complaint | None | None | Read-only Tank Dashboard (skips Controller list, no Debug, no 8 Slots, no Live Sim) | **Blocked** (`onOpenSettings: null`, mode/relay controls hidden/disabled) | None | Double-tap settings disabled; cannot view Broker, Audit, People, or other societies |
| **Organisation Admin / Staff / Builder** | *None (Blocked at `AppShell`)* | N/A | N/A | N/A | N/A | N/A | N/A | N/A | N/A | `AppShell` has no switch case for `organisation_admin`, `builder`, or `staff` |

---

## 5. Complete Screen Inventory

| Screen ID | Screen Name | Widget / Class | Source File | Mount / Reachability |
|---|---|---|---|---|
| **SCR-001** | Login | `LoginScreen` | `screens/login_screen.dart` | Root when `!isAuthenticated` (`main.dart:57`) |
| **SCR-002** | Business Category Selector | `BusinessCategoryScreen` | `screens/business_category_screen.dart` | Pushed from `SCR-001` (`Business` chip) |
| **SCR-003** | Distributor Portal (Sign In & Apply) | `DistributorPortalScreen` | `screens/distributor_portal_screen.dart` | Pushed from `SCR-002` |
| **SCR-004** | Distributor Application Wizard | `DistributorApplicationWizard` | `screens/distributor_application_wizard.dart` | Standalone / legacy wizard (reachable if pushed) |
| **SCR-005** | Operations Portal | `OperationsPortalScreen` | `screens/operations_portal_screen.dart` | Pushed from `SCR-001` (`Operations` chip) |
| **SCR-006** | Residential Portal (SAARK Living) | `ResidentialPortalScreen` | `screens/residential_portal_screen.dart` | Pushed from `SCR-001` (`Residential` chip) |
| **SCR-007** | Join Your Society (Resident Signup) | `JoinSocietyWizardScreen` | `screens/join_society_wizard_screen.dart` | Pushed from `SCR-006` (`Join your society`) |
| **SCR-008** | Resident Register (Legacy) | `ResidentRegisterScreen` | `screens/resident_register_screen.dart` | Unmounted / legacy standalone screen |
| **SCR-009** | Activate Invitation | `ActivateInvitationScreen` | `screens/activate_invitation_screen.dart` | Deep link `#/activate-account?token=...` (`main.dart:55`) |
| **SCR-010** | Super Admin Shell | `SuperAdminShell` | `widgets/super_admin_shell.dart` | `AppShell` (`platform_admin` + `super_admin`) |
| **SCR-011** | Distributor Shell | `DistributorShell` | `widgets/distributor_shell.dart` | `AppShell` (`distributor` + `distributor_admin`) |
| **SCR-012** | Society Head Shell | `SocietyHeadShell` | `widgets/society_head_shell.dart` | `AppShell` (`society_head` + `society_admin`) |
| **SCR-013** | Unavailable Workspace Fallback | `AppShell` (fallback `Scaffold`) | `widgets/app_shell.dart:60-71` | Shown when workspace/role unrouted |
| **SCR-014** | Platform Admin Overview | `PlatformOverviewScreen` | `screens/admin/platform_overview_screen.dart` | `SCR-010` (`overview`) |
| **SCR-015** | Distributor Approvals | `ApprovalsScreen` | `screens/admin/approvals_screen.dart` | `SCR-010` (`approvals`) |
| **SCR-016** | Distributors Directory (Read-Only) | `DistributorsDirectoryScreen` | `screens/admin/distributors_directory_screen.dart` | `SCR-010` (`distributors`) |
| **SCR-017** | Distributors CRUD (Unmounted) | `DistributorsScreen` | `screens/distributors_screen.dart` | **Dead / Unmounted** |
| **SCR-018** | Organisations Management | `OrganisationsScreen` | `screens/organisations_screen.dart` | `SCR-010`, `SCR-011` (`organisations`) |
| **SCR-019** | Societies Management | `SocietiesScreen` | `screens/societies_screen.dart` | `SCR-010`, `SCR-011` (`societies`/`properties`) |
| **SCR-020** | Towers & Flats Management | `TowersScreen` | `screens/towers_screen.dart` | `SCR-010` (`towers`), `SCR-012` (`towers`) |
| **SCR-021** | Tower Details (5-Tab Workspace) | `TowerDetailsScreen` | `screens/tower_details_screen.dart` | Pushed from `SCR-020` & `SCR-026` |
| **SCR-022** | Devices / Towers & Controllers | `DevicesScreen` | `screens/devices_screen.dart` | `SCR-010`, `SCR-011`, `SCR-012`, `SCR-033` |
| **SCR-023** | Controller Tank Dashboard | `ControllerTankDashboard` | `screens/controller_tank_dashboard.dart` | Level 3 inside `SCR-022` |
| **SCR-024** | Tank Sensor Settings | `TankSensorSettingsScreen` | `screens/tank_sensor_settings_screen.dart` | Pushed/opened from `SCR-023` (non-readonly) |
| **SCR-025** | Register Debug (1000 Registers) | `RegisterDebugScreen` | `screens/register_debug_screen.dart` | Opened from `SCR-022` / `SCR-023` |
| **SCR-026** | Hierarchy Explorer | `HierarchyExplorerScreen` | `screens/hierarchy_explorer_screen.dart` | `SCR-010`, `SCR-011` (`hierarchy`) |
| **SCR-027** | Device & Broker Settings / Monitor | `BrokerSettingsScreen` | `screens/broker_settings_screen.dart` | `SCR-010` (`broker`) |
| **SCR-028** | Residents Directory (`People`) | `ResidentsScreen` | `screens/residents_screen.dart` | `SCR-010` (`people`), `SCR-012` (`residents`) |
| **SCR-029** | Users & Role Assignments (Unmounted) | `UsersScreen` | `screens/users_screen.dart` | **Dead / Unmounted** |
| **SCR-030** | Activity & Audit Logs | `AuditLogsScreen` | `screens/audit_logs_screen.dart` | `SCR-010`, `SCR-011`, `SCR-012` (`activity`) |
| **SCR-031** | System & Account Settings | `SettingsScreen` | `screens/settings_screen.dart` | `SCR-010`, `SCR-011` (`settings`) |
| **SCR-032** | Distributor Control Centre | `DistributorDashboardScreen` | `screens/distributor_dashboard_screen.dart` | `SCR-011` (`overview`) |
| **SCR-033** | Resident Portal Dashboard (4 Tabs) | `ResidentialDashboardScreen` | `screens/residential_dashboard_screen.dart` | `AppShell` (`residential` + `viewer`) |
| **SCR-034** | Society Head Overview | `SocietyHeadDashboardScreen` | `screens/society_head_dashboard_screen.dart` | `SCR-012` (`overview`) |
| **SCR-035** | Operations Complaints Workspace | `OperationsDashboardScreen` | `screens/operations_dashboard_screen.dart` | `SCR-012` (`issues`) |
| **SCR-036** | Organisation Dashboard (Unmounted) | `OrganisationDashboardScreen` | `screens/organisation_dashboard_screen.dart` | **Dead / Unmounted** |
| **SCR-037** | Society Dashboard (Unmounted) | `DashboardScreen` | `screens/dashboard_screen.dart` | **Dead / Unmounted** |
| **SCR-038** | Society Live Dashboard (Unmounted) | `SocietyLiveDashboardScreen` | `screens/society_live_dashboard_screen.dart` | **Dead / Unmounted** |
| **SCR-039** | Society Problems (Unmounted) | `SocietyProblemsScreen` | `screens/society_problems_screen.dart` | **Dead / Unmounted** |
| **SCR-040** | Society Staff (Unmounted) | `SocietyStaffScreen` | `screens/society_staff_screen.dart` | **Dead / Unmounted** |
| **SCR-041** | Society Group Chat (Unmounted) | `SocietyGroupChatScreen` | `screens/society_group_chat_screen.dart` | **Dead / Unmounted** |
| **SCR-042** | Resident Verifications (Unmounted) | `ResidentVerificationsScreen` | `screens/resident_verifications_screen.dart` | **Dead / Unmounted** |
| **SCR-043** | Tower Tank Viewer (Unmounted) | `TowerTankViewerScreen` | `screens/tower_tank_viewer_screen.dart` | **Dead / Unmounted** |
| **SCR-044** | Add/Edit Modbus Controller Form | `showModbusControllerDialog` | `widgets/modbus_controller_dialog.dart` | Modal/Full-screen from `SCR-022`, `SCR-023`, `SCR-026` |
| **SCR-045** | Contextual Users Side Sheet | `ContextualUsersSheet` | `widgets/contextual_users_sheet.dart` | Side sheet from `SCR-026` |
| **SCR-046** | Tower Workspace Side Sheet | `TowerWorkspaceSheet` | `widgets/tower_workspace_sheet.dart` | Side sheet (`SCR-026` / optional) |
| **SCR-047** | Responsive Form Modal / Page | `showResponsiveForm` | `widgets/responsive_form_page.dart` | Shared form wrapper (`SCR-017`, `SCR-029`, `SCR-039`, `SCR-040`, `SCR-045`) |
| **SCR-048** | Reset Password & Delete Dialogs | `showResetUserPasswordDialog` / `confirmAndDeleteUser` | `widgets/user_assignment_helper.dart` | Modal dialogs from `SCR-028`, `SCR-029`, `SCR-045` |

---

## 6. Detailed Screen-by-Screen Audit

### SCR-001 — Login (`screens/login_screen.dart`)
- **A. Identity:** `LoginScreen` (`_LoginScreenState`), root when unauthenticated (`main.dart:57`), all unauthenticated users. Children: `SCR-002`, `SCR-005`, `SCR-006`.
- **B. UI Structure:** Split view when `width > 820` (`:59`): dark navy `#0B202D` `leftPanel` (`_BuildingOutlinePainter` + feature card) + `rightPanel` (`SingleChildScrollView` on mobile). Portal switcher (`Business`, `Residential`, `Operations`), `Form(_formKey)`, username/email, password with eye toggle, `Remember me` checkbox (not wired), `Sign in` button.
- **C. Components:** `_portalBtn('Business'|'Residential'|'Operations')` (`:241-293`), `TextFormField` Username/Email (`:166-175`), `TextFormField` Password (`:176-192`), `CheckboxListTile` (`:194-199`), `FilledButton('Sign in')` (`:207-218`).
- **D. Forms & Validation:** Empty defaults (`login_screen.dart:17-18`); required validators (`:172-173`, `:188-189`); `_submit()` hardcodes `portal: 'platform_admin'` (`:46`).
- **E. States:** `_loading` spinner on button, `_error` red text.
- **F. Mobile Problems:**
  1. `rightPanel` uses `padding: EdgeInsets.all(40)` (`:129`), leaving only `280 px` width on `360 px` phones (**P2**).
  2. `GlobalKey<FormState>` reparented across `wide > 820` (`:16, 59, 134, 224-231`) — Red Screen risk (**P0**).
  3. `_userCtrl`, `_passCtrl` never disposed (`:17-18`) (**P2**).

### SCR-002 — Business Category Selector (`screens/business_category_screen.dart`)
- **A. Identity:** `BusinessCategoryScreen`, pushed from `SCR-001`. Child: `SCR-003`.
- **B. UI Structure:** `AppBar('Business Portal')`, `SingleChildScrollView(padding: 24)` -> `ConstrainedBox(maxWidth: 920)` -> 3 cards (`Distributor`, `Organisation`, `Builder`).
- **C. Components:** 3 `_CategoryCard`s all pushing `DistributorPortalScreen()` (`:55, 68, 81`).
- **D–E. Forms / States:** Static selection screen; no forms or loading states.
- **F. Mobile Problems:** None (`wide > 700` stacks cleanly into `Column` on mobile).

### SCR-003 — Distributor Portal (`screens/distributor_portal_screen.dart`)
- **A. Identity:** `DistributorPortalScreen`, pushed from `SCR-002`. Signs in (`portal: 'distributor'`) or submits distributor application.
- **B. UI Structure:** Split screen (`wide > 820`, `:87`). `TabBar` (`Sign in`, `Apply`) + `TabBarView` inside `SizedBox(height: 340)` (`:188-305`).
- **C. Components:** Sign-in `TextField`s (Email/Username, Password), `Sign in` button, 409 workspace chooser `SimpleDialog`; Apply `TextField`s (Company Name, Contact Name, Business Email, Phone, City, State), `Submit Application` button (`POST /public/distributor-applications`).
- **D. Forms & Validation:** Plain `TextField`s with no client validators; `Apply` shows `Application Submitted` `AlertDialog` with reference number.
- **E. States:** `_loading`, `_error` red text.
- **F. Mobile Problems:**
  1. `TabBarView` inside fixed `SizedBox(height: 340)` (`:188-305`) overflows vertically on `Apply` tab or when `_error != null` or OS font scale > 1.0 (**P1**).
  2. `setState(() => _error = errorMessage)` at `:79` lacks `if (mounted)` guard (**P1**).

### SCR-004 — Distributor Application Wizard (`screens/distributor_application_wizard.dart`)
- **A. Identity:** `DistributorApplicationWizard`, unmounted/standalone onboarding wizard.
- **B. UI Structure:** `AppBar('Distributor Partner Application')`, 4-step `Stepper` (`Company`, `Address`, `Primary Contact`, `Business & Review`) or `_submittedApp` summary `Card`.
- **C–D. Components & Forms:** 12 `TextEditingController`s (`:28-41`), zero step validation on `onStepContinue` (`:153-159`), submits `POST /public/distributor-applications`.
- **E. States:** `_submitting`, `_submittedApp != null`, `_error`.
- **F. Mobile Problems:** `_submittedApp` view (`:97-135`) lacks `SingleChildScrollView`; 12 controllers never disposed (**P2**).

### SCR-005 — Operations Portal (`screens/operations_portal_screen.dart`)
- **A. Identity:** `OperationsPortalScreen`, pushed from `SCR-001`. Signs in with `portal: 'society_head'`.
- **B. UI Structure:** Role picker (`Society Head`, `Worker / Staff`) or centered login `Card`.
- **C–D. Components & Forms:** Plain `TextField`s (`Email / Username`, `Password`), `Sign in`, `Back to roles`. Both role cards sign in identically with `portal: 'society_head'`.
- **E. States:** `_loading`, `_error`, 409 workspace `SimpleDialog`.
- **F. Mobile Problems:** `_showLogin` view (`:81-155`) uses `Center -> Card` **without `SingleChildScrollView`**, overflowing when keyboard opens (**P1**). Controllers never disposed (`:14-15`).

### SCR-006 — Residential Portal (`screens/residential_portal_screen.dart`)
- **A. Identity:** `ResidentialPortalScreen` (`SAARK Living`), pushed from `SCR-001`. Child: `SCR-007`.
- **B. UI Structure:** `AppBar('SAARK Living')`, `Center -> SingleChildScrollView(padding: 24) -> Card`.
- **C–D. Components & Forms:** `TextFormField`s (Email, Password with `FocusNode`, Clear `✕`, Eye toggle), `Sign in` (`portal: 'residential'`), `Join your society` button.
- **E. States:** `_loading`, `_error`, 409 property chooser `SimpleDialog`.
- **F. Mobile Problems:** Minor — `TextFormField`s are not inside a `Form` widget (no client-side empty check before API call).

### SCR-007 — Join Your Society (`screens/join_society_wizard_screen.dart`)
- **A. Identity:** `JoinSocietyWizardScreen`, pushed from `SCR-006`.
- **B. UI Structure:** Single-page `SingleChildScrollView` `Card` (or `_submitted` confirmation `Card`).
- **C–D. Components & Forms:** `1. Select Society Name *` (`GET /society-ops/public/societies`), `2. Select Tower / Wing *` `ChoiceChip`s (`GET /residential/towers`), optional `Flat / Unit Number` or Floor/Flat selector (`GET /residential/flats`), `Resident Type` (`Owner`, `Tenant`, `Family Member`), `Full Name *`, `Email Address *`, `Mobile Number *`, `Password (min 8 chars) *` (with Clear & Eye), `Create Account` (`POST /residential/register`). Manual validation in `_register()` (`:133-150`).
- **E. States:** `_loadingSocieties`, `_loading`, `_error`, `_submitted`.
- **F. Mobile Problems:**
  1. Society `DropdownButtonFormField` (`:286-301`) lacks `isExpanded: true` and `TextOverflow.ellipsis` — long society names overflow horizontally (**P2**).
  2. `_submitted` view (`:198-237`) lacks `SingleChildScrollView` (**P2**).
  3. `_selectTower` (`:125-129`) has no `try/catch` (**P1**).

### SCR-008 — Resident Register (Legacy, `screens/resident_register_screen.dart`)
- **A. Identity:** `ResidentRegisterScreen`, unmounted legacy screen.
- **B–D. UI / Forms:** Navy-to-teal gradient `Scaffold`, `Card(elevation: 12)` with `Form(_formKey)`, Society & Tower dropdowns, Full Name, Email, Username, Contact, Password, `Register & Access Dashboard`.
- **E. States:** `_loading`, `_loadingTowers`, `_error`.
- **F. Mobile Problems:** Society/Tower dropdown items (`:204-210, 232-237`) lack `isExpanded: true`; `initialValue` on Tower dropdown does not reset on society change (**P2**).

### SCR-009 — Activate Invitation (`screens/activate_invitation_screen.dart`)
- **A. Identity:** `ActivateInvitationScreen`, deep-link route `#/activate-account?token=...` (`main.dart:55-56`).
- **B–D. UI / Forms:** Token verify card (`POST /auth/verify-invitation-token`), Password setup (`>= 12` chars + match + terms checkbox, `POST /auth/activate-invitation`), and `_activated` card (`Go to Sign in` via `pushAndRemoveUntil`).
- **E. States:** `_loading`, `_error`, `_verified`, `_activated`.
- **F. Mobile Problems:** `body: Center(child: ConstrainedBox(...))` (`:109-225`) lacks `SingleChildScrollView` -> overflows on keyboard open (**P1**); 3 controllers never disposed (**P2**); `pushAndRemoveUntil` conflicts with `MaterialApp.home` (**P0**).

### SCR-010, SCR-011, SCR-012, SCR-013 — Role Shells (`widgets/*_shell.dart`, `app_shell.dart`)
- **`SCR-010` (`SuperAdminShell`):** Responsive `Drawer` (`width < 768`), collapsible desktop sidebar, `Flexible` `AppBar` title. Dark mode supported. Placeholder `'builders'` route (`:42`).
- **`SCR-011` (`DistributorShell`):** `AppBar` + horizontal tab strip + `More` popup. **P1 Mobile Overflow:** `AppBar` title `Row` (`:103-113`) lacks `Flexible`/`ellipsis` on `• $companyName`; ignores `theme.isDark`.
- **`SCR-012` (`SocietyHeadShell`):** `AppBar` + horizontal 6-tab strip. **P2 Mobile Overflow Risk:** `AppBar` title `Row` (`:79-88`) lacks `Flexible`; ignores `theme.isDark`; `'staff'` route missing.
- **`SCR-013` (`AppShell` Fallback):** Shown for `organisation_admin`, `staff`, or mismatched workspace; offers only `'Sign out'`.

### SCR-014 — Platform Overview (`screens/admin/platform_overview_screen.dart`)
- **A–E:** `SuperAdmin` landing screen inside `SCR-010`. Header, welcome banner (`Review Applications`), 6 KPI cards (`GridView.count` `cols: 2` < 750, `aspectRatio: 1.65`), `Network Growth` placeholder, `Action Centre`, `Latest Activity`.
- **F. Mobile Problems:** `_statCard` inside `childAspectRatio: 1.65` (`:159-171`) is ~95 px tall on 320–360 px phones and clips/overflows if OS text scale > 1.0 (**P2**).

### SCR-015 — Distributor Approvals (`screens/admin/approvals_screen.dart`)
- **A–E:** `SuperAdmin` screen (`SCR-010`). Search + status filter dropdown + list of applications (`Review` -> `AlertDialog` with `Approve & Invite`, `Reject`, `Resend Invitation`).
- **F. Mobile Problems:** `ListTile.trailing` `Row` (`StatusBadge` + `Review` button, `:339-356`) squeezes/overflows on <380 px phones (**P1**); `_showApprovalResultDialog` title `Row` (`:54-59`) lacks `Expanded` (**P2**).

### SCR-016 & SCR-017 — Distributors Directory & CRUD (`distributors_directory_screen.dart`, `distributors_screen.dart`)
- **`SCR-016` (`DistributorsDirectoryScreen`):** Mounted in `SCR-010`. **P1 Mobile Overflow:** Header `Row` (`:54-81`) puts `Expanded` title next to fixed `SizedBox(width: 240)` search field.
- **`SCR-017` (`DistributorsScreen`):** Unmounted CRUD screen with 15-field `showResponsiveForm`. Missing empty state & error catch (`:27-33`); top `Row` (`:272-295`) tight on <360 px phones (**P2**).

### SCR-018 — Organisations (`screens/organisations_screen.dart`)
- **A–E:** Mounted in `SCR-010`, `SCR-011`. Filter by Distributor + `Add Organisation` + `Card` list. Add/Edit `AlertDialog` (10 fields).
- **F. Mobile Problems:** Top `Row` (`:215-246`) overflows on <380 px (**P1**); `AlertDialog` uses `SizedBox(width: 480)` and side-by-side `Row`s instead of `showResponsiveForm` (**P2**); missing empty state & `catch` (`:27-42`).

### SCR-019 — Societies (`screens/societies_screen.dart`)
- **A–E:** Mounted in `SCR-010`, `SCR-011`. Filter by Org + `Add Society` + list with `StatusBadge`, `Appoint Head`, `Edit`.
- **F. Mobile Problems:** `ListTile.trailing` (`StatusBadge` + `Appoint Head` + `Edit`, `:274-290`) >240 px wide — **Critical overflow on <500 px phones (P1)**; top `Row` (`:223-251`) overflows on <380 px (**P1**); `_openAppointHeadDialog` (`:352-385`) lacks `SingleChildScrollView` (**P2**).

### SCR-020 & SCR-021 — Towers & Tower Details (`towers_screen.dart`, `tower_details_screen.dart`)
- **`SCR-020` (`TowersScreen`):** Mounted in `SCR-010`, `SCR-012`. Search/Society/Status/Sort filters + `GridView` (`mainAxisExtent: 268`, `:674`) of tower cards + `Add Tower` card. **Mobile Problems:** Fixed `mainAxisExtent: 268` overflows vertically if font scale > 1.15x (**P2**).
- **`SCR-021` (`TowerDetailsScreen`):** Pushed full-page 5-tab workspace (`Overview`, `Floors & Flats`, `Residents`, `Devices`, `Activity`). **Mobile Problems:** `AppBar.title` `Row` (`:114-126`) lacks `Expanded` on `Column` (**P1**); Flats header `Row` (`:302-312`) tight on <360 px (**P2**); `width: 210` stat cards leave dead space on 360 px screens (**P3**).

### SCR-022 — Devices / Towers & Controllers (`screens/devices_screen.dart`)
- **A–E:** Mounted in `SCR-010`, `SCR-011`, `SCR-012`, `SCR-033`. 3-level drill-down (Society/Towers -> Tower Controllers -> `SCR-023` or `SCR-025`). Residents (`_isViewerReadOnly`) skip Level 2 straight to `SCR-023` in `readOnlyMode`.
- **F. Mobile Problems:** Tower `GridView` uses fixed `childAspectRatio: 1.55` (`:395`) (**P3**); Level 2 uses `Wrap` (`:670`) cleanly.

### SCR-023 — Controller Tank Dashboard (`screens/controller_tank_dashboard.dart`)
- **A–E:** Level 3 inside `SCR-022`. Header `Wrap` (Back, Title, `StatusBadge`, `Live Sim`, `Debug`, `8 Slots`), status banner, `GridView` of `TankCardWidget` (`_Animated3DTank` + metrics + `Mode` + `Relay ON/OFF`).
- **F. Mobile Problems:** `GridView` uses fixed `mainAxisExtent: 445` (`:419`). On <380 px phones or scaled fonts, wrapped footer controls (`Mode` + `Relay` + timestamp, `:743-889`) risk vertical overflow inside the 445 px card (**P2**).

### SCR-024 — Tank Sensor Settings (`screens/tank_sensor_settings_screen.dart`)
- **A–E:** Pushed from `SCR-023` (admins/managers only). 7 register parameter cards (`base+0..6`), per-field `Save` (`PATCH /devices/:id/slots/:slot/settings`), `Reset`, WS `command:status` lifecycle chip (`QUEUED` -> `WRITING` -> `VERIFYING` -> `VERIFIED_SUCCESS`/`FAILED`).
- **F. Mobile Problems:** Clean 1-col `ListView` on `<=760 px`; minor risk if `_liveBadge` text is long (`:662-681`) (**P3**).

### SCR-025 — Register Debug (`screens/register_debug_screen.dart`)
- **A–E:** Opened from `SCR-022` / `SCR-023`. 1000-register grid, `DATA.h` map, `customRegisterBank`, `Live Sim`, `Auto Range` 100-reg poller, `Add Register`, `Read Now`, `Write Value`.
- **F. Mobile Problems:** Search `Row` (`:971-1006`) squeezes `TextField` next to `Chip` + `Add Register` on <420 px (**P2**); `_RegisterMiniCard` (`:1203-1223`) 5-digit `fontSize: 20` value + unit can clip on 2-col narrow phones (**P2**).

### SCR-026 — Hierarchy Explorer (`screens/hierarchy_explorer_screen.dart`)
- **A–E:** Mounted in `SCR-010`, `SCR-011`. 5-level Miller columns (single-column drill-down `<700 px`) + side drawers (`SCR-045`, Device Details).
- **F. Mobile Problems:** Device Details drawer hardcodes `width: 440` (`:200`) — overflows <440 px phones (**P1**); header/row `IconButton`s have `EdgeInsets.zero` / `4px` padding (`:499-521, 618-619, 714-726`) creating **<26 px touch targets** (**P1**).

### SCR-027 — Device & Broker Settings (`screens/broker_settings_screen.dart`)
- **A–E:** Mounted in `SCR-010`. MQTT Connection status + Connect/Disconnect, Broker Settings form (`Save & Reconnect`), Command Console (`Modbus` vs `MQTTX`), Live MQTT & Modbus RTU Monitor (`Auto 2s`, 15 metric chips, 30 packet logs).
- **F. Mobile Problems:** 3-segment `SegmentedButton` (`My Added Devices`, `Single Device`, `All Broker (+/MODBUS/#)`, `:921-938`) wraps/clips on <380 px phones (**P2**).

### SCR-028 & SCR-029 — Residents Directory & Users CRUD (`residents_screen.dart`, `users_screen.dart`)
- **`SCR-028` (`ResidentsScreen`):** Mounted in `SCR-010` (`people`) & `SCR-012` (`residents`). **P1 Mobile Overflow:** `ListTile.trailing` (`StatusBadge` + 3 `IconButton`s, `:324-352`) >210 px wide, severely squeezing name/email on <450 px phones.
- **`SCR-029` (`UsersScreen`):** Unmounted; `ListTile.trailing` (`StatusBadge` + 2 `IconButton`s, `:264-287`) ~180 px wide (**P1**); header `Row` tight on <360 px (**P2**).

### SCR-030 & SCR-031 — Audit Logs & Settings (`audit_logs_screen.dart`, `settings_screen.dart`)
- **`SCR-030` (`AuditLogsScreen`):** Mounted in `SCR-010`, `SCR-011`, `SCR-012`. Missing empty state & `catch` (`:24-29`); header `Text` lacks `Expanded` (`:38-45`) (**P3**).
- **`SCR-031` (`SettingsScreen`):** Mounted in `SCR-010`, `SCR-011`. `My Account` (`PATCH /users/me`), `Dark Mode`, `Simulation Mode`. Scrolls cleanly on mobile (**OK**).

### SCR-032 — Distributor Dashboard (`screens/distributor_dashboard_screen.dart`)
- **A–E:** Mounted in `SCR-011` (`overview`). 6 KPI cards (`Builders` hardcoded `'0'`), Quick Actions, Action Centre (`'–'`), Network Activity, Footer.
- **F. Mobile Problems:** Footer `Row` with `Spacer()` (`:410-425`) can overflow <340 px (**P2**); `mainAxisExtent: 96` (`:183`) tight with font scaling (**P2**).

### SCR-033 — Resident Dashboard (`screens/residential_dashboard_screen.dart`)
- **A–E:** Mounted in `AppShell` (`residential`). 4-tab `NavigationBar` (`Home` with Hero Card + 2×2 KPIs + Tower Overview, `Towers & Tanks` -> `SCR-022`, `Complaints`, `Profile`).
- **F. Mobile Problems:** Complaints header `Row` (`:296-309`) lacks `Flexible` on title (**P2**); `_submitComplaint()` has no validation or `try/catch` and leaks controllers (`:47-84`) (**P1**); no empty state on Complaints tab (**P3**).

### SCR-034 & SCR-035 — Society Head & Operations Dashboards (`society_head_dashboard_screen.dart`, `operations_dashboard_screen.dart`)
- **`SCR-034` (`SocietyHeadDashboardScreen`):** Mounted in `SCR-012`. **P1 Mobile Overflow:** Identity `Row` (`:95-131`) puts `Copy Code` + `Refresh` buttons alongside text without wrapping; 3-col KPI grid (`:136`, `mainAxisExtent: 86`) cramped on mobile (**P1**); `'Staff'` card navigates to non-existent `'staff'` tab (**P2**).
- **`SCR-035` (`OperationsDashboardScreen`):** Mounted in `SCR-012` (`issues`). Renders **nested `Scaffold` + `AppBar`** inside `SCR-012` (duplicate AppBar & Logout, `:51-101`, **P1**); no empty state (`:64-100`).

### SCR-036 through SCR-043 — Unmounted / Dead Screens
- **`SCR-036` (`OrganisationDashboardScreen`):** 3-col grid on mobile (`:98`) cramps text (**P2**).
- **`SCR-037` (`DashboardScreen`):** Quick Actions `onNavigate(6)` mismatches `View All` `onNavigate(5)` (**P3**); tight 2-col KPI cards on <360 px (**P2**).
- **`SCR-038` (`SocietyLiveDashboardScreen`):** Fixed `width: 210` KPIs & `width: 220` tank cards leave dead space on 360 px phones (**P2**).
- **`SCR-039` (`SocietyProblemsScreen`):** `_assignStaffDialog` dropdown lacks `isExpanded: true` (**P2**); leaks controllers.
- **`SCR-040` (`SocietyStaffScreen`):** `ListTile` title `Row` (`fullName` + `Chip` + `Switch`, `:351-362`) overflows on mobile (**P1**); leaks controllers.
- **`SCR-041` (`SocietyGroupChatScreen`):** No `SafeArea` on bottom input bar (`:283-316`) (**P2**); image attach broken on Android/iOS (**P1**).
- **`SCR-042` (`ResidentVerificationsScreen`):** `ListTile.trailing` `Wrap` + unexpanded title `Row` (`:200-242`) overflows on mobile (**P1**); dialog lacks `SingleChildScrollView` (**P2**).
- **`SCR-043` (`TowerTankViewerScreen`):** Fixed `mainAxisExtent: 415` (`:203`) (**P2**).

### SCR-044 through SCR-048 — Shared Modals, Sheets & Helpers
- **`SCR-044` (`showModbusControllerDialog`):** Full-screen `<640 px` (`:6-56`); `SensorSlotsPicker` 2-col grid (`aspectRatio: 1.75`) tight on <340 px (**P2**).
- **`SCR-045` (`ContextualUsersSheet`):** `ListTile.trailing` (`StatusBadge` + 3 `IconButton`s, `:138-166`) overflows inside 92%-width sheet (**P1**); no `SafeArea` (**P3**).
- **`SCR-046` (`TowerWorkspaceSheet`):** **Critical:** `clamp(420.0, 760.0)` (`:105`) overflows every phone <420 px wide (**P1**); 3-col Overview grid (`:225-231`) overflows vertically (**P1**).
- **`SCR-047` (`showResponsiveForm`):** Clean adaptive modal/page; lacks `SafeArea` bottom padding on mobile (**P3**).
- **`SCR-048` (`user_assignment_helper.dart`):** Clean dialogs; no mobile issues.

---

## 7. Navigation and User Flow

```mermaid
flowchart TD
    START["App Launch (main.dart)"] -->|"Fragment: /activate-account?token=..."| ACT["SCR-009 ActivateInvitationScreen"]
    START -->|"tryRestoreSession() valid"| SHELL["AppShell (widgets/app_shell.dart)"]
    START -->|"Unauthenticated"| LOGIN["SCR-001 LoginScreen"]

    LOGIN -->|"Sign in (platform_admin)"| SHELL
    LOGIN -->|"Business"| BIZ["SCR-002 BusinessCategoryScreen"] --> DISTP["SCR-003 DistributorPortalScreen"]
    LOGIN -->|"Operations"| OPP["SCR-005 OperationsPortalScreen"]
    LOGIN -->|"Residential"| RESP["SCR-006 ResidentialPortalScreen"] --> JOIN["SCR-007 JoinSocietyWizardScreen"]

    DISTP -->|"Sign in (distributor) / 409 Picker"| SHELL
    OPP -->|"Sign in (society_head) / 409 Picker"| SHELL
    RESP -->|"Sign in (residential) / 409 Picker"| SHELL

    SHELL -->|"super_admin + platform_admin"| SA["SCR-010 SuperAdminShell"]
    SHELL -->|"distributor_admin + distributor"| DA["SCR-011 DistributorShell"]
    SHELL -->|"society_admin + society_head"| SH["SCR-012 SocietyHeadShell"]
    SHELL -->|"viewer + residential"| RES["SCR-033 ResidentialDashboardScreen"]
    SHELL -->|"Unrouted role / stale workspace"| FALLBACK["SCR-013 Unavailable Workspace + Sign out"]

    SA -->|"Overview"| SA_OV["SCR-014 PlatformOverview"]
    SA -->|"Hierarchy"| HIER["SCR-026 HierarchyExplorer"] -->|"Tower Workspace"| TD["SCR-021 TowerDetails"]
    SA -->|"Towers / Wings"| TOW["SCR-020 TowersScreen"] --> TD
    SA -->|"Devices"| DEV["SCR-022 DevicesScreen"]
    SA -->|"Device & Broker"| BRK["SCR-027 BrokerSettingsScreen"]

    DEV -->|"Level 1: Society & Towers -> Level 2: Controllers"| TANK["SCR-023 ControllerTankDashboard"]
    DEV -->|"Debug button"| DBG["SCR-025 RegisterDebugScreen"]
    DEV -->|"Add / Edit Controller"| MODBUS["SCR-044 ModbusControllerDialog"]
    TANK -->|"Settings (non-readonly)"| TSET["SCR-024 TankSensorSettingsScreen"]
    TANK -->|"Debug"| DBG

    RES -->|"Tab 0: Home / View All"| RES_TOW["Tab 1: SCR-022 (readOnlyResidentMode: true)"]
    RES_TOW -->|"Tap Tower -> Skips Controller List"| TANK_RO["SCR-023 (readOnlyMode: true)"]
```

### Role-Specific Navigation Differences
- **Super Admin:** Uses `Drawer` (`<768 px`) or collapsible Sidebar (`>=768 px`) with 13 routes; can drill into `DevicesScreen` Level 1 -> Level 2 -> Level 3 (`ControllerTankDashboard` with `Live Sim`, `Debug`, `8 Slots`, `Mode`/`Relay` controls, `TankSensorSettingsScreen`).
- **Distributor Admin:** Uses top horizontal tab strip + `More` menu (`8` tabs); scoped to own distributor's Orgs/Societies/Towers/Devices; no `Approvals`, `Distributors`, or `Broker`.
- **Society Admin / Head:** Uses top horizontal 6-tab strip; scoped to own society; `Issues` tab embeds `OperationsDashboardScreen` (with duplicate `AppBar`).
- **Resident (`viewer`):** Uses bottom 4-tab `NavigationBar`; `Towers & Tanks` tab mounts `DevicesScreen(readOnlyResidentMode: true)` which **skips Level 2** directly to `ControllerTankDashboard(readOnlyMode: true)` with `onOpenSettings: null` and all write/debug/simulation controls hidden.

---

## 8. Industrial IoT UI Functionality

| Concept | Exact UI Field / Label | Register / Protocol Source | API / WebSocket Event | Permission |
|---|---|---|---|---|
| **Device Identity** | `Device Name`, `MAC / Controller ID`, `Topic Device ID`, `Slave Address (1-247)` | `device.name`, `macAddress`, `topicDeviceId`, `slaveAddress` | `GET /devices`, `POST /devices`, `PATCH /devices/:id` | Admin/Manager (View: Resident) |
| **Tank Slot & Sensor Type** | `S1`–`S8`, `None` / `Ultrasonic` / `Hydrostatic` / `Float`, `Tank Name`, `Capacity (L)` | `Reg[150]` (`SENSOR_ENABLE_MASK`), `Reg[151+i*10+2]` (`SENSOR{i}_CONNECT`) | `PATCH /devices/:id` (`sensorSlots`) | Admin/Manager |
| **Water % / Level / Distance** | `XX%`, `Water Level (cm)`, `Distance (cm)` / `Pressure (bar)` / `Switch` | `Reg[liveBase+5]` (`%`), `Reg[liveBase+4]` (`cm`), `Reg[liveBase+3]` (`dist`), fallback `tankHeightCm * pct / 100` | `GET /devices/:id/tanks`, `device:snapshot`, `device:delta` | All scoped roles |
| **Sensor Fault & Connect** | `Fault` / `No Fault` / `Unknown`; `Connected` / `Disconnected` | `Reg[liveBase+1]` (`faultState`), `Reg[liveBase+2]` (`sensorConnectState`) | `GET /devices/:id/tanks` | All scoped roles |
| **Freshness & Last Update** | `STALE` / `NO DATA` / `INVALID`, timestamp `_formatTime(updatedAt)` | `isStale` (`dataAgeMs > expectedStaleAfterMs`, default `30000 ms`), `dataQuality` | `DeviceStateStore.getDeviceSnapshot`, WS `device:delta` | All scoped roles |
| **Auto/Manual Mode & Relay** | `Mode (Reg 253+)` `Auto`/`Manual`, `Relay: ON`/`OFF`, `ON`/`OFF` buttons | `Reg[251+(s-1)*10+4]` (Mode), `Reg[151+(s-1)*10+6]` (Cmd), `+7` (Status) | `PATCH /devices/:id/registers/:addr` (FC06 + FC03 verify) | Admin/Manager only (hidden in `readOnlyMode`) |
| **Tank Sensor Settings (7 fields)** | `Tank Height`, `Lower Level`, `Upper Level`, `Sensor-to-Tank Height`, `Relay Control Mode`, `Sensor Type`, `Sensor Max Limit` | `Holding_Reg[base..base+6]` (`251..327` for slots 1–8) | `PATCH /devices/:id/slots/:slot/settings`, WS `command:status`, `GET /devices/:id/commands` | Admin/Manager only |
| **Command Lifecycle** | `QUEUED`, `WRITING`, `VERIFYING`, `VERIFIED_SUCCESS`, `STATE_UNCERTAIN`, `PARTIAL_SUCCESS`, `FAILED` | Backend `WriteCommandService` + `WriteResultSummary` | WS `command:status`, `WriteResultSummary.fromApiResponse` | Admin/Manager |
| **Debug & Raw Modbus** | 1000-register grid, `DATA.h` map, `customRegisterBank`, `Auto Range` (100/pkt), `Read Now`, `Write Value` | FC03 / FC06, `customRegisterBank` | `POST /devices/:id/registers/read`, `PATCH /devices/:id/registers/:addr`, `POST /communication/modbus-command` | Admin/Manager (Broker raw publish: `super_admin` only) |
| **Polling & Timing** | `Fetching Interval (ms)`, `pollResponseTimeoutMs`, `lateResponseGraceMs`, `Advanced Timing Overrides` | Per-device `BusScheduler` & `DeviceBusState` timing | `POST /devices`, `PATCH /devices/:id` | Admin/Manager |
| **MQTT & Simulation** | `Connect`/`Disconnect`, `Save & Reconnect`, `Live Sim` switch | `CommunicationService` (`mqttConnected`, `brokerState`, `simulationMode`) | `GET /communication/status`, `POST /communication/connect|disconnect`, `PATCH /communication/simulation` | `super_admin` (Simulation blocked in prod) |

### Tank Visualization Architecture (`controller_tank_dashboard.dart:897-1210`)
`_Animated3DTank` renders `Image.asset('assets/images/tank_shell.png')` (372×512 PNG) underneath a `CustomPaint(_TankWaterWindowPainter)` clipped to the tank window. `TweenAnimationBuilder` interpolates the fill fraction over 900 ms, painting dual sine/cosine water waves, vertical glass shimmer, 12 rising bubbles, dashed cyan `upperFraction` and amber `lowerFraction` threshold lines, and a centered percentage/`NO DATA` pill badge (amber-bordered when `isStale`).

---

## 9. Mobile Responsiveness Findings

### Reference Viewport Audit (`320, 360, 375, 390, 412, 430, 480` | `600, 768, 1024` | `1366, 1920`)
*(Verified via static layout tree inspection + user-supplied 360–412 px Android APK screenshots; automated multi-viewport browser run was not executed in this read-only phase.)*

| Screen ID | Mobile (`320–480 px`) | Tablet (`600–1024 px`) | Desktop (`1366–1920 px`) | Overflow / Nav / Usability Defects | Severity | Recommended Layout Change |
|---|---|---|---|---|---|---|
| **SCR-001** | Tight (`padding: 40`) | OK | OK | `padding: 40` on 320–360 px; `GlobalKey<FormState>` reparenting at `820 px` | **P0 / P2** | Use `padding: 20` on `<600 px`; keep single `Form` key |
| **SCR-003** | **Overflow** | OK | OK | `TabBarView` fixed `height: 340` clips `Apply` form & errors | **P1** | Replace fixed `SizedBox(height: 340)` with intrinsic/scrollable layout |
| **SCR-005** | **Overflow (KB)** | OK | OK | Login `Card` lacks `SingleChildScrollView` when keyboard opens | **P1** | Wrap `Center -> Card` in `SingleChildScrollView` |
| **SCR-007** | **Overflow Risk** | OK | OK | Society dropdown lacks `isExpanded: true`; `_submitted` lacks scroll | **P2** | Add `isExpanded: true` + `ellipsis`; wrap `_submitted` in scroll |
| **SCR-009** | **Overflow (KB)** | OK | OK | No `SingleChildScrollView` when keyboard opens in password step | **P1** | Wrap body in `SingleChildScrollView` |
| **SCR-010** | OK (Fixed) | OK | OK | Fixed locally (`Drawer` `<768 px`, `Flexible` `AppBar`); previously broke 360 px phones | **Resolved locally** | Keep `Drawer` `<768 px` |
| **SCR-011** | **Overflow** | Tight | OK | `AppBar` title `Row` lacks `Flexible` (`• $companyName`); ignores dark theme | **P1** | Wrap title in `Expanded`/`Flexible` + `ellipsis`; wire `ThemeProvider` |
| **SCR-012** | **Overflow Risk** | OK | OK | `AppBar` title `Row` lacks `Flexible`; ignores dark theme | **P2** | Wrap title in `Flexible`; wire `ThemeProvider` |
| **SCR-014** | Tight (`<360 px`) | OK | OK | 2-col KPI `childAspectRatio: 1.65` ~95 px tall can clip scaled text | **P2** | Use `mainAxisExtent: 108` or intrinsic height cards |
| **SCR-015** | **Overflow (`<380 px`)** | OK | OK | `ListTile.trailing` `Row` (`StatusBadge` + `Review`) squeezes text | **P1** | Move actions/badge below subtitle or use `Wrap` |
| **SCR-016** | **Overflow (`<400 px`)** | OK | OK | Header `Row` pairs title with fixed `width: 240` search box | **P1** | Use `Column` or `Wrap` on `<600 px` |
| **SCR-018** | **Overflow (`<380 px`)** | OK | OK | Top `Row` (`Dropdown` + `Add Organisation`); `AlertDialog` `width: 480` | **P1** | Stack filter + button on mobile; use `showResponsiveForm` |
| **SCR-019** | **Critical Overflow** | Tight | OK | `ListTile.trailing` (`StatusBadge` + `Appoint Head` + `Edit`) >240 px | **P1** | Move `Appoint Head` + `Edit` into card footer `Wrap` |
| **SCR-020** | Tight (`fontScale`) | OK | OK | `mainAxisExtent: 268` clips if font scale > 1.15x | **P2** | Increase `mainAxisExtent` or use intrinsic `Wrap`/cards |
| **SCR-021** | **Overflow** | OK | OK | `AppBar.title` `Row` lacks `Expanded`; `width: 210` cards leave dead space | **P1** | Add `Expanded` to `AppBar` title; use 2-col fluid grid |
| **SCR-022** | OK | OK | OK | `childAspectRatio: 1.55` slightly tight at 320 px | **P3** | Adjust aspect ratio to `1.4` on `<360 px` |
| **SCR-023** | **Overflow Risk** | OK | OK | `TankCardWidget` `mainAxisExtent: 445` can overflow when footer `Wrap`s | **P2** | Increase `mainAxisExtent` to `480+` on `<420 px` or use intrinsic height |
| **SCR-025** | **Tight (`<420 px`)** | OK | OK | Search `Row` squeezes input; 5-digit `fontSize: 20` value clips in 2-col card | **P2** | Use `Wrap` for search bar; `FittedBox`/`Flexible` in mini-card |
| **SCR-026** | **Overflow + Tiny Targets** | OK | OK | Device drawer fixed `width: 440`; `<26 px` icon buttons (`EdgeInsets.zero`) | **P1** | Clamp drawer to `screenWidth * 0.92`; enforce `48x48` tap targets |
| **SCR-027** | **Tight (`<380 px`)** | OK | OK | 3-segment `SegmentedButton` labels wrap/clip on narrow phones | **P2** | Shorten mobile labels or use scrollable `ChoiceChip`s |
| **SCR-028** | **Critical Overflow** | Tight | OK | `ListTile.trailing` (`StatusBadge` + 3 `IconButton`s, >210 px) squeezes text | **P1** | Move Reset/Delete/View icons to bottom action bar on `<600 px` |
| **SCR-033** | Tight (`<340 px`) | OK | OK | Complaints header `Row` lacks `Flexible`; `_submitComplaint` lacks validation | **P1 / P2** | Add `Flexible` on header; add form validation + `try/catch` |
| **SCR-034** | **Critical Overflow** | OK | OK | Identity `Row` + 2 buttons overflows; 3-col KPI grid (`extent: 86`) cramped | **P1** | Stack buttons under identity on `<600 px`; use 2-col grid |
| **SCR-035** | **Duplicate AppBar** | Same | Same | Nested `Scaffold` + `AppBar` inside `SCR-012` | **P1** | Remove inner `Scaffold`/`AppBar` |
| **SCR-045** | **Overflow** | OK | OK | `ListTile.trailing` (`StatusBadge` + 3 icons) inside 92% sheet | **P1** | Move actions below subtitle; add `SafeArea` |
| **SCR-046** | **Critical Overflow** | OK | OK | `clamp(420.0, 760.0)` overflows all phones `<420 px`; 3-col grid overflows | **P1** | Clamp min to `screenWidth * 0.94`; 2-col grid on mobile |

---

## 10. Flutter Red Screen Root-Cause Analysis

**Target Assertion:**  
`'package:flutter/src/widgets/framework.dart': Failed assertion: line 6281 pos 12: '_dependents.isEmpty': is not true`  
**Associated SDK:** Flutter `3.47.5` (stable, Dart `3.13.4`).

*Note on Verification:* No live crash stack trace was reproduced during this read-only static audit. However, source-code inspection confirms **4 concrete architectural patterns** that directly cause `InheritedElement.unmount()` to encounter non-empty `_dependents`:

1. **Reparenting `GlobalKey<FormState>` across `MediaQuery` breakpoint (`frontend/lib/screens/login_screen.dart:16, 59, 134, 224-231`):**
   - `_formKey = GlobalKey<FormState>()` is attached to `Form` inside `rightPanel`. When `MediaQuery.of(context).size.width > 820` flips (e.g., browser resize, virtual keyboard/rotation, or split-screen), `rightPanel` moves between `Row -> Expanded` and `SingleChildScrollView`. Reparenting a `GlobalKey` holding a `_FormScope` (`InheritedWidget`) depended on by `TextFormField`s leaves stale dependents on the deactivated `_FormScope`.
2. **Concurrent `MaterialApp.home` replacement + Imperative `Navigator` pop/reset (`main.dart:47, 57`, `auth_provider.dart:163`, `distributor_portal_screen.dart:53, 72`, `operations_portal_screen.dart:32, 51`, `residential_portal_screen.dart:41, 61`, `activate_invitation_screen.dart:138-156`):**
   - `AuthProvider.login` notifies `SaarkBmsApp` (`MaterialApp.home` swaps `LoginScreen` -> `AppShell`) **while** the calling portal screen immediately invokes `Navigator.of(context).popUntil((r) => r.isFirst)`. Similarly, `ActivateInvitationScreen` (mounted as `MaterialApp.home`) calls `pushAndRemoveUntil(..., (r) => false)`, tearing down routes whose `_ModalScopeStatus` / `Theme` / `FocusScope` dependents are still active.
3. **Unmounting Shells (`auth.logout()` / `isMobile` flip) while overlays (`Drawer`, `PopupMenuButton`, `DropdownButton`, `Dialog`) are open (`super_admin_shell.dart:70-74, 203, 210-215`, `distributor_shell.dart:143`, `app_shell.dart:45-57`):**
   - Calling `setState(() => _route = key)` together with `Navigator.pop(context)` inside `Drawer` or firing `auth.logout()` while a `DropdownButton` / `Dialog` overlay route is open unmounts the ancestor `InheritedElement` while overlay dependents remain mounted.
4. **Unguarded async `setState` & leaked `TextEditingController`s (`distributor_portal_screen.dart:79`, `login_screen.dart:17-18`, `operations_portal_screen.dart:14-15`, `activate_invitation_screen.dart:17-19`, `distributor_application_wizard.dart:28-41`):**
   - Calling `setState` after widget disposal or leaking listeners across route rebuilds compounds lifecycle assertions.

**Recommended Fix & Regression Test (for future implementation phase):**
- Separate `MaterialApp` navigation using named routes / `Navigator` stack instead of mutating `MaterialApp.home` concurrently with `popUntil`; avoid moving `GlobalKey<FormState>` across conditional parent widgets; guard all `setState` calls with `if (!mounted) return;`; dispose all controllers; add a widget test toggling `width` across `820 px`, `768 px`, and logging in/out with open `Drawer`/`DropdownButton`.

---

## 11. Server, MQTT and WebSocket Findings

**Investigated Historical Observation:** `MQTT Host: network.saark.in`, `Port: 1884`, `Broker status: Not Connected`, `Total devices: 10`, `Healthy: 4`, `Degraded: 5`, `Offline: 1`, `Avg RTT: ~2502 ms`, `Pending: 0`.

### Layer-by-Layer Separation of Root Causes
1. **Backend (`backend/src/communication/communication.service.ts`):**
   - `getStatusSummary()` (`:626`) sets `hardwareConnected: this.mqttConnected`.
   - When MQTT disconnects or errors (`client.on('close')` `:1643-1646`, `client.on('error')` `:1648-1651`, `disconnectInternal()` `:1660-1726`), `mqttConnected` becomes `false` and `inFlight` + `readQueue`/`writeQueue` are cleared (`Pending = 0` at `:622`).
   - **Confirmed Defect:** `this.deviceStates` is **never cleared or transitioned to `offline`/`stale`** on MQTT disconnect. `getStatusSummary()` (`:607-624`) continues aggregating `deviceOverview` (`On: 4, Deg: 5, Off: 1`) and `averageRttMs` (`2502 ms`) from **stale in-memory `deviceStates`**!
   - **Secondary Defect (`:3643-3645`):** `updateBrokerSettings` only calls `this.connect()` `if (this.mqttConnected)` — so clicking **"Save & Reconnect"** while disconnected saves to DB without reconnecting.
2. **Frontend (`broker_settings_screen.dart:136, 367-369`):**
   - Displays `'Not Connected (host:port)'` solely from `status['hardwareConnected'] != true` without showing `brokerState` (`DISCONNECTED` / `RECONNECTING` / `CONNECTING` / `ERROR`) or warning that `Devices` / `Avg RTT` metrics are historical pre-disconnect values.
   - `TankCardWidget` (`controller_tank_dashboard.dart:488-497`) and `DevicesService.getTanksDashboard` (`devices.service.ts:704-708`) properly require `comm.hardwareConnected && snap?.availability === 'online' && !snap?.isStale` for live tank status, so tank cards do not fabricate online status when MQTT is down.
3. **WebSocket (`realtime_service.dart`):**
   - `/realtime` pushes `device:snapshot` and `device:delta` independently of `BrokerSettingsScreen` (which polls `/communication/logs` & `/realtime/health` every 2 s when `Auto 2s` is enabled).
4. **MQTT & Hardware:**
   - Average RTT of ~2502 ms reflects genuine physical RS485-over-MQTT gateway round-trip latency on `SE-2026120105`, not a frontend bug. Preserving the existing `BusScheduler` / per-slave timeout engine is essential.

---

## 12. Existing Design System

| Token | Verified Value(s) | Source |
|---|---|---|
| **Primary / Navy** | `#0F172A`, `#0D2432` (Shell AppBars), `#0B202D` (Auth left panels) | `theme_provider.dart:5`, `super_admin_shell.dart:204`, `login_screen.dart:57` |
| **Accent Teal** | `#0D9488` (CTAs, active tabs), `#5EEAD4` (brand icons), `#21515B` (active sidebar bg), `#134E4A` / `#134E5E` (gradients) | `theme_provider.dart:6`, `super_admin_shell.dart:80`, `residential_dashboard_screen.dart:144` |
| **Backgrounds (Light)** | `#F8FAFC` (`ThemeProvider`), `#F4F6F8` (`SuperAdminShell`), `#EFF3F7` (`SocietyHeadShell`, `ResidentialPortal`), `#F1F5F9` (`LoginScreen`), `#F3F6F9` (`ResidentialDashboard`) | `theme_provider.dart:38`, `residential_dashboard_screen.dart:109` |
| **Backgrounds (Dark)** | `#0B1120` (Scaffold), `#0F172A` (Cards), `#1E293B` (Borders) | `theme_provider.dart:62-69` |
| **Status Colors** | Connected/Online: `Colors.green` / `#10B981`; Stale/Degraded/Slow: `Colors.amber` / `Colors.orange`; Offline/Fault/Error: `Colors.red` / `Colors.redAccent`; Unknown: `Colors.grey` | `status_badge.dart`, `controller_tank_dashboard.dart`, `devices_screen.dart` |
| **Typography** | Default Material 3 system font (no custom `fontFamily`); Headers `20–32 px w700`, Body `13–15 px`, Captions `10–12 px` | All screens |
| **Radii & Borders** | `18 px` (Hero banner), `14–16 px` (Dashboard/Register cards), `12 px` (Theme default cards), `10 px` (Inputs), `8 px` (Nav items); `1 px` border `#E2E8F0` (light) / `#1E293B` (dark) | `theme_provider.dart:40-52`, `residential_dashboard_screen.dart:141` |
| **Elevation / Shadows** | `elevation: 0` bordered flat cards everywhere except `ResidentRegisterScreen` (`elevation: 12`) | `theme_provider.dart:40`, `resident_register_screen.dart:143` |
| **Inconsistencies** | 5 different light scaffold hexes (`#F8FAFC`, `#F4F6F8`, `#EFF3F7`, `#F1F5F9`, `#F3F6F9`); 3 different navy hexes (`#0F172A`, `#0D2432`, `#0B202D`); `DistributorShell` & `SocietyHeadShell` ignore dark mode | Multiple files |

**Unified Mobile Design Direction (Recommendation Only):** Standardize on `#0D2432` (AppBar/Header), `#0D9488` (Primary Accent), `#F3F6F9` (Light Scaffold), `#0B1120` (Dark Scaffold), `14 px` card radius with `#E2E8F0` 1 px border, `48×48 dp` minimum touch targets, bottom `NavigationBar` or `Drawer` navigation (no desktop sidebars or overflowing `AppBar` rows on `<768 px`), and card footer action `Wrap`s instead of crowded `ListTile.trailing` rows.

---

## 13. Complete Mobile UI Design Handoff (390 × 844 Logical px Reference)

All specifications below target a **390 × 844 px** mobile viewport using the unified `#0D2432` Navy + `#0D9488` Teal + `#F3F6F9` Light Surface system, preserving 100% of existing backend fields, permissions, and safety constraints.

### Global Mobile Handoff Rules (Apply to All Screens)
- **Must Preserve:** All role-gating, nullable telemetry (`NO DATA` / `STALE` / `INVALID` vs `0%`), `saark_logo.png`, `tank_shell.png`, and `48×48 dp` minimum touch targets.
- **Must Not Add Without Approval:** Fake telemetry (`63%`, `107 cm`, `No Fault`), fake `Connected` badges, unverified motor/relay controls for residents, or pre-filled `superadmin` credentials.

---

### Auth & Onboarding Briefs (`SCR-001` – `SCR-009`)
- **SCR-001 — Login (`All Unauthenticated`):**
  - *Mockups Needed:* (1) Main mobile login, (2) Error state (`Invalid credentials`).
  - *Layout:* Full-width `SingleChildScrollView` (`20 px` padding); top brand header (`SAARK BMS` + `saark_logo.png`); 3-tab portal pill (`Business`, `Residential`, `Operations`); empty `Username / Email` & `Password` (eye toggle) inputs; `Remember me` checkbox; full-width teal `Sign in` button.
  - *Must Not Add:* Pre-filled `superadmin` / `Saark@123`.
- **SCR-002 — Business Category Selector (`Unauthenticated`):**
  - *Layout:* `AppBar('Business Portal')`; vertical stack of 3 cards (`Distributor`, `Organisation`, `Builder`) with icon, title, subtitle, chevron `>`.
- **SCR-003 — Distributor Portal (`Distributor`):**
  - *Mockups Needed:* (1) `Sign in` tab, (2) `Apply` tab, (3) `Application Submitted` confirmation dialog, (4) 409 Workspace picker dialog.
  - *Layout:* `AppBar('Distributor Portal')`; `TabBar` (`Sign in`, `Apply`); scrollable form (no fixed `340 px` height). `Apply` fields: `Company Name *`, `Contact Name *`, `Business Email *`, `Phone *`, `City`, `State`, `Submit Application`.
- **SCR-004 — Distributor Application Wizard (`Legacy/Unmounted`):**
  - *Layout:* `AppBar('Distributor Partner Application')`; 4-step vertical form (`Company`, `Address`, `Primary Contact`, `Business & Review`) + scrollable `Submitted` summary card.
- **SCR-005 — Operations Portal (`Society Head / Staff`):**
  - *Mockups Needed:* (1) Role selection (`Society Head`, `Worker / Staff`), (2) Scrollable login card.
  - *Layout:* `AppBar('Operations Portal')`; `SingleChildScrollView` wrapping `Email / Username`, `Password`, `Sign in`, `Back to roles`.
- **SCR-006 — Residential Portal (`SAARK Living`):**
  - *Mockups Needed:* (1) Main login, (2) 409 Property picker dialog.
  - *Layout:* `AppBar('SAARK Living')`; `Registered email address`, `Password` (with Clear `✕` + Eye), `Sign in`, `Join your society` outlined button.
- **SCR-007 — Join Your Society (`Resident Signup`):**
  - *Mockups Needed:* (1) Main single-page signup form, (2) `Account created!` confirmation card.
  - *Layout:* `AppBar('Join Your Society')`; `1. Select Society Name *` (`isExpanded: true` dropdown, sample: `Tamarind Park`), `2. Select Tower / Wing *` `ChoiceChip`s (`A`–`J`), optional `Flat / Unit Number` or Floor/Flat selector, `Resident Type` (`Owner`/`Tenant`/`Family Member`), `Full Name *`, `Email Address *`, `Mobile Number *`, `Password (min 8 chars) *` (Clear + Eye), `Create Account`.
- **SCR-008 — Resident Register (`Legacy/Unmounted`):** Navy-to-teal gradient card with Society/Tower expanded dropdowns, Full Name, Email, Username, Contact, Password, `Register & Access Dashboard`.
- **SCR-009 — Activate Invitation (`Deep Link`):**
  - *Mockups Needed:* (1) Token verification card, (2) Set password (`>=12` chars) + terms checkbox inside `SingleChildScrollView`, (3) Activated confirmation.

---

### Role Shells & Dashboards (`SCR-010` – `SCR-014`, `SCR-032` – `SCR-038`)
- **SCR-010 — Super Admin Shell:** `AppBar` (`☰`, `SAARK BMS • Platform Admin`, Dark Mode, Logout) + slide-out `Drawer` (13 items: `Overview`, `Approvals`, `Distributors`, `Organisations`, `Builders`, `Societies`, `Towers / Wings`, `Devices`, `Device & Broker`, `People`, `Hierarchy`, `Activity & Audit`, `Settings`).
- **SCR-011 — Distributor Shell:** `AppBar` (`☰` Drawer on `<768 px` or scrollable tabs, `SAARK BMS • <Company>`, Dark Mode, Logout) supporting dark theme.
- **SCR-012 — Society Head Shell:** `AppBar` (`☰` Drawer or scrollable 6-tab bar: `Overview`, `Towers`, `Residents`, `Equipment`, `Issues`, `Activity`, Dark Mode, Logout).
- **SCR-013 — Unavailable Workspace Fallback:** Centered card (`Your selected workspace is no longer available.`, `Sign out` button).
- **SCR-014 — Platform Overview (`Super Admin`):**
  - *Layout:* Header (`Platform Overview` + Refresh); Navy-to-Teal Welcome Banner (`Review Applications` CTA); 2×3 KPI grid (`Distributors`, `Organisations`, `Builders`, `Societies`, `Towers`, `Devices`, min height `108 px`); `Action Centre` card; `Latest Activity` card (`View All Activity`).
- **SCR-032 — Distributor Control Centre:** Header (`Welcome, <Company>`, Refresh); 2×3 KPI grid (`Organisations`, `Builders`, `Societies`, `Towers`, `Equipment`, `Residents`); `Quick Actions`, `Action Centre`, `Network Activity` cards; wrapped footer (`Network administration` + `Workspace Status`).
- **SCR-033 — Resident Portal Dashboard (`Resident`):**
  - *Mockups Needed:* (1) `Home` tab (Society Hero Banner `Tamarind Park`, 2×2 KPIs `Towers`/`Controllers`/`Connected`/`Complaints`, `Tower Overview` list + `View All >`), (2) `Towers & Tanks` tab (`SCR-022`), (3) `Complaints` tab + `Raise Complaint` dialog + empty state, (4) `Profile` tab (`Name`, `Email`, `Logout`).
  - *Bottom Nav:* `NavigationBar` (`Home`, `Towers & Tanks`, `Complaints`, `Profile`).
- **SCR-034 — Society Head Overview:** Stacked Society Identity card (`socName`, `Code: ...`, `Copy Code` + `Refresh` wrapped below on mobile); 2×3 KPI grid (`Towers`, `Flats`, `Residents`, `Equipment`, `Staff`, `Open Issues`); 2×2 Water Infra grid (`--%` / `Awaiting data`); Quick Actions, Action Centre, Recent Activity.
- **SCR-035 — Operations Complaints Workspace:** Single outer shell `AppBar` (remove nested `AppBar`); `ListView` of complaint cards (`Category (Priority)`, `Description`, `StatusBadge`, `PopupMenu` `Mark In Progress` / `Mark Resolved`); empty state `'No complaints found.'`.
- **SCR-036 / SCR-037 / SCR-038 (`Unmounted Dashboards`):** Responsive 2-col KPI cards (`OrganisationDashboard`, `DashboardScreen`, `SocietyLiveDashboard`) with full-width tank status cards on `390 px` mobile.

---

### Management & Directory Screens (`SCR-015` – `SCR-021`, `SCR-026`, `SCR-028` – `SCR-031`, `SCR-039` – `SCR-043`)
- **SCR-015 — Distributor Approvals:**
  - *Mockups Needed:* (1) Main list with stacked search + status dropdown (`All`, `Submitted`, `Approved`, `Rejected`) and card footer `StatusBadge` + `Review`, (2) Review dialog (`Approve & Invite`, `Reject` with required remarks, `Resend Invitation`), (3) Approval success dialog.
- **SCR-016 / SCR-017 — Distributors Directory & CRUD:** Stacked header + full-width search (`Search distributors...`); card list (`StatusBadge` + `Edit` in footer); `SCR-017` 15-field `showResponsiveForm`.
- **SCR-018 — Organisations Management:** Stacked `Filter by Distributor` + `Add Organisation`; card list (`StatusBadge` + `Edit`); full-screen mobile `showResponsiveForm` for Add/Edit (10 fields, `Device Limit *`, `Is Enabled`, `Is Paid`).
- **SCR-019 — Societies Management:**
  - *Mockups Needed:* (1) Main list (card footer row with `StatusBadge`, `Appoint Head`, `Edit`), (2) Add/Edit Society full-screen form, (3) `Appoint Society Head` scrollable modal (`Full Name *`, `Personal Login Email *`, `Mobile Number`), (4) Society details modal.
- **SCR-020 — Towers & Flats Management:** Stacked header (`Towers & Flats`, `Add Tower`), summary `Wrap` pills, search + Society/Status/Sort filters, 1-col (`<500 px`) intrinsic-height Tower cards (`Floors`, `Flats`, `Residents`, `Devices`, `Manage Tower`, `Edit`, `Delete`), Add/Edit form, Delete / Force-Delete confirmation.
- **SCR-021 — Tower Details (5-Tab Workspace):** `AppBar` with `Expanded` title + scrollable 5-tab bar (`Overview`, `Floors & Flats`, `Residents`, `Devices`, `Activity`); 2-col Overview KPIs; floor-grouped flat tiles + `Auto-Generate Flats`; Residents search + `Add Resident`.
- **SCR-026 — Hierarchy Explorer:** Breadcrumb bar + single-column drill-down (`DISTRIBUTORS` -> `ORGANISATIONS` -> `SOCIETIES` -> `TOWERS` -> `DEVICES`) with `48×48 dp` action icons; clamped (`92%` width) `ContextualUsersSheet` & Device Details drawer.
- **SCR-028 / SCR-029 — Residents Directory & Users CRUD:**
  - *Mockups Needed:* (1) Main list with `Name (username)`, `Email • Phone`, highlighted `Role • Society • Tower • Flat` badge line, and footer action bar (`StatusBadge`, `Reset Password` 🔒, `Delete` 🗑️, `View` 👁️), (2) `Add Resident` / `Add User` form, (3) `Reset Password` & `Delete` confirmation dialogs, (4) Resident Profile dialog.
- **SCR-030 — Activity & Audit Logs:** Header + refresh + chronological audit cards (`actionType`, `entityType`, `userName`, timestamp) + empty state.
- **SCR-031 — System & Account Settings:** `My Account` card (`Full Name`, `Login Username`, `Current Password`, `New Password`, `Save Account Changes`), `Dark Mode` switch, `Hardware Simulation Mode` switch.
- **SCR-039 / SCR-040 / SCR-041 / SCR-042 / SCR-043 (`Unmounted Ops/Viewer Screens`):**
  - `SCR-039` (`SocietyProblemsScreen`): Status `ChoiceChip`s + problem cards + `Report Issue` form + `Assign Staff` expanded dropdown.
  - `SCR-040` (`SocietyStaffScreen`): Staff cards (`Name`, `Role` chip below name, `Phone`, `Scope`, `Switch`) + `Register Staff` form + Credentials copy dialog.
  - `SCR-041` (`SocietyGroupChatScreen`): Channel `ChoiceChip`s + message bubbles + `SafeArea` bottom input bar (`Attach`, `Message...`, `Send`).
  - `SCR-042` (`ResidentVerificationsScreen`): Registration cards with `PENDING`/`VERIFIED`/`REJECTED` chip + footer `Verify & Assign` / `Reject` buttons + scrollable assign dialog.
  - `SCR-043` (`TowerTankViewerScreen`): Read-only tower header + 1-col tank grid.

---

### Industrial IoT & Shared Modal Briefs (`SCR-022` – `SCR-025`, `SCR-027`, `SCR-044` – `SCR-048`)
- **SCR-022 — Devices / Towers & Controllers (`Admin & Resident`):**
  - *Mockups Needed:* (1) Level 1 Society & Tower grid (`Tamarind Park`, towers `A`–`J` with blinking green/amber/red status dot, `1 Controller(s) • X Tank(s)`), (2) Level 2 Tower Controllers list (Admin only: `MAC`, `Slave`, `Addr`, `StatusBadge`, `Info`, `Edit`, `Delete`, `Debug`, `Tank Dashboard`), (3) Empty tower state.
  - *Permission Rule:* Residents tap a tower in Level 1 and jump directly to `SCR-023` (`readOnlyMode: true`).
- **SCR-023 — Controller Tank Dashboard:**
  - *Mockups Needed:* (1) Live Connected Tank card (`_Animated3DTank` with `tank_shell.png` + animated water + `XX%` pill, `Water Level cm`, `Distance cm` / `Pressure bar` / `Switch`, `Status`, `Fault`, `Mode Auto/Manual`, `Relay ON/OFF`, timestamp), (2) `NO DATA` / `Not Connected` / `STALE` tank state, (3) Resident read-only variant (no `Live Sim`, no `Debug`, no `8 Slots`, no `Mode`/`Relay` buttons, no `Live Sim` banner hint).
  - *Sample Safe Data:* `Tower B`, `Controller #1`, `MAC: SE-2026120105`, `Slave: 02`, `Hardware Connected` or `Hardware Not Connected — 0 tank(s).`
- **SCR-024 — Tank Sensor Settings (`Admin/Manager`):**
  - *Mockups Needed:* (1) 1-col list of 7 parameter cards (`Tank Height`, `Lower Level`, `Upper Level`, `Sensor-to-Tank Height`, `Relay Control Mode`, `Sensor Type`, `Sensor Maximum Limit`) each with `Holding_Reg[addr]`, live badge, input/dropdown, and `Save` button, (2) Pending command lifecycle chip (`QUEUED` -> `WRITING` -> `VERIFYING` -> `VERIFIED_SUCCESS` / `STATE_UNCERTAIN` / `FAILED`), (3) `Reset` confirmation.
- **SCR-025 — Register Debug (`Admin/Manager`):**
  - *Mockups Needed:* (1) Top switches (`Live Sim`, `Auto Range`), wrapped search + `X/1000` chip + `Add Register`, group `ChoiceChip`s, 2-col `_RegisterMiniCard` grid (`Reg #`, name, value, unit), (2) Tap register dialog (`Read Now`, `Rename / Edit Def`, `Write Value`), (3) `Auto Range` poll dialog.
- **SCR-027 — Device & Broker Settings (`Super Admin`):**
  - *Mockups Needed:* (1) Connection header (`Connected` / `Not Connected`, `Connect` / `Disconnect`) + Broker Settings form (`mqttHost: network.saark.in`, `mqttPort: 1884`, `keepAlive`, `rootTopic`, `wireAddressingMode`, `Save & Reconnect`), (2) Command Console (`Modbus` FC03/FC06 vs `MQTTX` Raw), (3) Live MQTT & Modbus RTU Monitor (`Auto 2s`, scope chips, 15 metric chips, packet log cards `OUT • REQ` / `IN • RES`).
- **SCR-044 — Add/Edit Modbus Controller Form:** Full-screen mobile `Scaffold` with MAC/Topic/Name/Slave (1–247)/Interval/DataAddr/RegCount, Serial settings, Per-Slave Timing + expandable `Advanced Timing Overrides`, and 2-col `SensorSlotsPicker` (`S1`–`S8`).
- **SCR-045 / SCR-046 / SCR-047 / SCR-048 (`Shared Sheets & Modals`):** Clamped `92–94%` mobile sheets with `SafeArea`, action bars below list subtitles, and clean `Reset Password` / `Delete User` confirmation dialogs.

---

## 14. Screenshot Index

| Screenshot / Reference | Screen ID | Source / Capture Method | Notes |
|---|---|---|---|
| `media_1797664084182_58b48cdc.jpg` | `SCR-010` + `SCR-014` | User-captured Android APK (360 px) | Confirmed permanent `230 px` sidebar squeezing `Platform Overview` into `W e l c o m e` and `AppBar` `OVERFLOWED` (since fixed locally in `super_admin_shell.dart`) |
| `media_1797664100605_9a77c98f.jpg` | `SCR-010` + `SCR-022` | User-captured Android APK (360 px) | Confirmed collapsed `64 px` sidebar squeezing tower cards |
| `media_1797658563681_78027055.png` | `SCR-033` -> `SCR-023` | User-captured Flutter Web (Desktop) | Historical evidence of fixed `Access denied to this society` & `Live Sim` hint |
| `media_1797660730774_d8aa6da4.png` | `SCR-027` | User-captured Flutter Web | Live MQTT & Modbus RTU Command Monitor (`REQ Out: 91`, `RES In: 60`, `Devices: 10`) |
| `media_1797664354244_cd66ae62.jpg` | `SCR-033`, `SCR-022`, `SCR-023` | User-supplied UI design target mockup | Target mobile aesthetic (390×844) used for Section 13 handoff |
| *Remaining Screens (`SCR-001`–`SCR-048`)* | All | *Not captured automatically* | Automated browser/emulator screenshot capture was skipped to keep the audit strictly read-only without launching test servers; complete source-derived component inventories and 390×844 design briefs are provided in Sections 6 & 13 |

---

## 15. Prioritized Issue Register

| Issue ID | Screen ID | Description | Category | Severity | Evidence / File & Line | Confidence | Recommended Solution | Dependencies | Regression Risk |
|---|---|---|---|---|---|---|---|---|---|
| **ISS-001** | `SCR-001`, `SCR-003`, `SCR-005`, `SCR-006`, `SCR-009`, `SCR-010` | `_dependents.isEmpty` (`framework.dart:6281`) triggers from `GlobalKey<FormState>` reparenting, concurrent `MaterialApp.home` swap + `popUntil`/`pushAndRemoveUntil`, and shell unmount with open overlays | Stability / Crash | **P0** | `login_screen.dart:16,59,134,224-231`; `main.dart:47,57`; `activate_invitation_screen.dart:138-156`; `super_admin_shell.dart:70-74,203` | Confirmed (code) | Replace `MaterialApp.home` swap + `popUntil` with unified `Navigator`/route table; keep single `Form` parent; close overlays before shell unmount | `AuthProvider`, `AppShell` | Medium |
| **ISS-002** | `AppShell` (`SCR-013`) | `organisation_admin`, `builder`, and `staff` roles have no route in `buildAuthorizedWorkspaceShell` and fall into `Unavailable Workspace` | Auth / Routing | **P1** | `widgets/app_shell.dart:9-33, 60-71` | Confirmed | Add shell routes for `organisation_admin` (`OrganisationDashboardScreen` / scoped shell) and `staff` | Backend login portals | Low |
| **ISS-003** | `SCR-027` | `Broker status: Not Connected` coexists with stale `Devices: 10 (On: 4, Deg: 5, Off: 1)` & `Avg RTT: 2502 ms`; `Save & Reconnect` skips reconnect when disconnected | IoT / Status | **P1** | `communication.service.ts:607-626, 1643-1726, 3643-3645`; `broker_settings_screen.dart:136,367` | Confirmed | Mark `deviceStates` stale/offline or surface explicit `Last Pre-Disconnect` label; trigger `connect()` in `updateBrokerSettings` | `CommunicationService` | Medium |
| **ISS-004** | `SCR-019`, `SCR-028`, `SCR-045`, `SCR-015` | `ListTile.trailing` packs 180–240+ px of badges/buttons (`Appoint Head`, 3 `IconButton`s, `Review`) causing severe horizontal overflow on phones `<450 px` | Mobile Layout | **P1** | `societies_screen.dart:274-290`; `residents_screen.dart:324-352`; `contextual_users_sheet.dart:138-166`; `approvals_screen.dart:339-356` | Confirmed | Move secondary actions into a card footer `Wrap` below subtitle on `<600 px` | Shared card widget | Low |
| **ISS-005** | `SCR-046`, `SCR-026` | `TowerWorkspaceSheet` clamps width to `420–760 px` (overflows `<420 px` phones) & 3-col grid overflows; `HierarchyExplorerScreen` drawer hardcodes `width: 440` & `<26 px` touch targets | Mobile Layout | **P1** | `tower_workspace_sheet.dart:105,225-231`; `hierarchy_explorer_screen.dart:200,499-521,714-726` | Confirmed | Clamp sheet width to `screenWidth * 0.94`; use 2-col grid on mobile; enforce `48×48 dp` icon touch targets | None | Low |
| **ISS-006** | `SCR-034`, `SCR-011`, `SCR-016`, `SCR-018`, `SCR-021` | Unwrapped header/`AppBar` `Row`s overflow horizontally on 320–412 px phones (`SocietyHeadDashboard`, `DistributorShell`, `DistributorsDirectory`, `Organisations`, `TowerDetails`) | Mobile Layout | **P1** | `society_head_dashboard_screen.dart:95-131`; `distributor_shell.dart:103-113`; `distributors_directory_screen.dart:54-81`; `organisations_screen.dart:215-246`; `tower_details_screen.dart:114-126` | Confirmed | Use `Expanded`/`Flexible` on `AppBar` titles and `Wrap`/`Column` for mobile headers | None | Low |
| **ISS-007** | `SCR-003`, `SCR-005`, `SCR-009` | Keyboard/form overflow: `DistributorPortal` `SizedBox(height: 340)` clips `Apply` & errors; `OperationsPortal` & `ActivateInvitation` lack `SingleChildScrollView` | Mobile Layout | **P1** | `distributor_portal_screen.dart:188-305`; `operations_portal_screen.dart:81-155`; `activate_invitation_screen.dart:109-225` | Confirmed | Remove fixed `340 px` height; wrap centered auth cards in `SingleChildScrollView` | None | Low |
| **ISS-008** | `SCR-035` | `OperationsDashboardScreen` renders nested `Scaffold` + `AppBar` inside `SocietyHeadShell` (duplicate `AppBar` and `Logout`) | Navigation / UI | **P1** | `operations_dashboard_screen.dart:51-101`; `society_head_shell.dart:34,74` | Confirmed | Remove inner `Scaffold`/`AppBar` from `OperationsDashboardScreen` | `SocietyHeadShell` | Low |
| **ISS-009** | `SCR-041` / APK | `web_image_picker_stub.dart` returns `null` on Android/iOS; `buildTypes.release` uses debug signing; `constants.dart` defaults to `localhost:3000` | Platform / APK | **P1** | `web_image_picker_stub.dart:1`; `build.gradle.kts:32-37`; `constants.dart:4-7` | Confirmed | Add `image_picker` for native if chat is enabled; configure release keystore; build with `--dart-define=API_BASE_URL` | `pubspec.yaml`, Gradle | Low |
| **ISS-010** | `SCR-003`, `SCR-007`, `SCR-033`, `SCR-040`, `SCR-042` | Missing `mounted` check (`distributor_portal:79`), missing `try/catch` (`_selectTower`, `_submitComplaint`), and `ListTile` row overflow (`SocietyStaff`, `ResidentVerifications`) | Stability / UX | **P1** | `distributor_portal_screen.dart:79`; `join_society_wizard_screen.dart:125-129`; `residential_dashboard_screen.dart:47-84`; `society_staff_screen.dart:351-362`; `resident_verifications_screen.dart:200-242` | Confirmed | Add `if (!mounted)` & `try/catch`; add form validation; stack badges/buttons on mobile | None | Low |
| **ISS-011** | `SCR-014`, `SCR-020`, `SCR-023`, `SCR-025`, `SCR-027`, `SCR-032`, `SCR-036` | Fixed `mainAxisExtent`/`childAspectRatio` (`445`, `268`, `96`, `1.65`), `RegisterDebug` squeezed search & 5-digit text, `SegmentedButton` clipping on `<380 px` | Mobile Layout | **P2** | `controller_tank_dashboard.dart:419`; `towers_screen.dart:674`; `platform_overview_screen.dart:159`; `register_debug_screen.dart:971,1203`; `broker_settings_screen.dart:921` | Confirmed | Use intrinsic-height cards or larger extents on `<420 px`, `Wrap` search bars, `FittedBox` for 5-digit values | None | Low |
| **ISS-012** | `SCR-001`, `SCR-004`, `SCR-005`, `SCR-009`, `SCR-033`, `SCR-039`, `SCR-040` | Undisposed `TextEditingController`s across multiple screens and dialogs | Memory Leak | **P2** | `login_screen.dart:17-18`; `operations_portal_screen.dart:14-15`; `activate_invitation_screen.dart:17-19`; `distributor_application_wizard.dart:28-41`; `residential_dashboard_screen.dart:48-49` | Confirmed | Dispose all `TextEditingController`s in `dispose()` or after dialog close | None | Low |
| **ISS-013** | `SCR-007`, `SCR-008`, `SCR-039` | `DropdownButtonFormField` lacks `isExpanded: true` & `ellipsis` (horizontal overflow on long society/tower/staff names) | Mobile Layout | **P2** | `join_society_wizard_screen.dart:286-301`; `resident_register_screen.dart:204-237`; `society_problems_screen.dart:169-180` | Confirmed | Add `isExpanded: true` and `TextOverflow.ellipsis` | None | Low |
| **ISS-014** | `SCR-011`, `SCR-012`, `SCR-030`, `SCR-033`, `SCR-041`, `SCR-047` | Design-system inconsistencies (5 light bg hexes, dark mode ignored in 2 shells, missing empty states, missing `SafeArea` on bottom bars/sheets) | Consistency | **P3** | `distributor_shell.dart:99`; `society_head_shell.dart:75`; `audit_logs_screen.dart`; `society_group_chat_screen.dart:283`; `responsive_form_page.dart:86` | Confirmed | Standardize theme tokens, add `SafeArea` & consistent empty/error states | `ThemeProvider` | Low |

---

## 16. Recommended Implementation Roadmap

1. **Phase 1 — Stability & Red Screen (`P0`):** Refactor `SaarkBmsApp` / `LoginScreen` / `ActivateInvitationScreen` navigation so `MaterialApp.home` and `Navigator.popUntil` do not collide and `GlobalKey<FormState>` is never reparented; add `mounted` guards and `dispose()` cleanup across all screens.
2. **Phase 2 — Mobile Shell & Overflow Containment (`P1`):** Convert `DistributorShell` and `SocietyHeadShell` to mobile `Drawer`s + `ThemeProvider` support; fix `AppBar` `Flexible` titles; remove nested `Scaffold` in `OperationsDashboardScreen`; move crowded `ListTile.trailing` actions into card footers; clamp `TowerWorkspaceSheet` and `HierarchyExplorer` drawers to `<= 94%` screen width; fix auth/scroll in `DistributorPortal`, `OperationsPortal`, `ActivateInvitation`.
3. **Phase 3 — MQTT/Status Honesty & Role Routing (`P1`):** Update `CommunicationService` to reflect stale/disconnected device state when MQTT drops and reconnect on `Save & Reconnect`; route `organisation_admin` and `staff` in `AppShell`; clean up or wire dead screens (`SCR-036`–`SCR-043`).
4. **Phase 4 — Unified Mobile UI Polish & Release APK (`P2–P3`):** Apply external designer's 390×844 mockups across all screens; configure Android release signing keystore and build release APK on a host/CI environment without WDAC `gen_snapshot.EXE` blocking.

---

## 17. Test Evidence and Limitations

- **Verified Commands Observed Prior to This Audit (on commit `1b1ecda` + local APK edits):**
  - `flutter --version`: `Flutter 3.47.5 • channel stable • Dart 3.13.4` (exit code `0`).
  - `flutter analyze` (with local APK edits): `0 errors`, `26` pre-existing `info`/`warning` lints.
  - `flutter test` (10 unit/widget tests in `frontend/test/`): `10/10 All tests passed!` (`auth_workspace_routing_test.dart`, `gate_e_ui_test.dart`, `gate_f_ui_test.dart`, `widget_test.dart`).
- **Audit Limitations:**
  - **Read-Only Static Audit:** No automated Playwright/emulator multi-viewport (`320`–`1920 px`) live render sweep or live Red Screen reproduction script was executed during this audit phase, as no code or test servers were modified/started.
  - **Live Hardware / Production Isolation:** Per rules, no live MQTT requests, Modbus writes, or production database mutations were performed.

---

## 18. Audit Completion Checklist & Git Verification

- [x] Every implemented route and shell inspected (`main.dart`, `app_shell.dart`, `super_admin_shell.dart`, `distributor_shell.dart`, `society_head_shell.dart`).
- [x] Every user role documented (`super_admin`, `distributor_admin`, `society_admin`, `viewer`, plus unrouted `organisation_admin`, `builder`, `staff`).
- [x] Every screen assigned a unique Screen ID (`SCR-001` through `SCR-048`, including unmounted/dead screens and modals/sheets).
- [x] Every screen audited for structure, components, forms, states, and mobile layout defects.
- [x] Mobile UI Design Handoff Brief (390×844) created for every screen.
- [x] Flutter Red Screen (`_dependents.isEmpty`, `framework.dart:6281`) root-cause patterns documented with exact files and line numbers.
- [x] Server / MQTT / WebSocket status discrepancy analyzed across backend and frontend.
- [x] Zero application source files, database files, or production configurations modified during this audit.

### Git Working-Tree Status (Initial vs. Final — Identical)
- **Branch / HEAD:** `saark-bms-production-ready` @ `1b1ecdaa5c56d15f56b7a3047e8b8f3419ba7843`
- **Pre-existing local APK-build modifications preserved untouched:**
  - `M frontend/.metadata`
  - `M frontend/analysis_options.yaml`
  - `M frontend/lib/screens/login_screen.dart`
  - `M frontend/lib/screens/residential_dashboard_screen.dart`
  - `M frontend/lib/widgets/super_admin_shell.dart`
  - `M frontend/pubspec.lock`
  - `?? frontend/android/`
  - `?? frontend/assets/images/saark_logo.png`
- **New audit deliverable added:** `?? SAARK_BMS_COMPLETE_UI_UX_AUDIT.md`
