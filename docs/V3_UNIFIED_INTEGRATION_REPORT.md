# V3 Unified Integration Report: Firebase Authentication + Combined SAARK BMS V3

## 1. Source Commits & Common Ancestor
- **Workspace**: `C:\MOTOROLA\harshad\BMS-V3-INTEGRATED`
- **Branch**: `integration/firebase-v3` (merge in progress, uncommitted for final review)
- **Current Firebase-integrated baseline (`HEAD`)**: `a872f4e3759d0c3866c871433f8ba0b29e853476`
- **Incoming Siddhi V3 (`MERGE_HEAD`, `origin/bms-development-v3`)**: `15627e74add1478624840f3ad7245f8d1a7e68ff`
- **Harshad's verified architecture baseline**: `9e33908`
- **Common ancestor (`git merge-base HEAD MERGE_HEAD`)**: `e1032ab339173b1473ef104c71c562041d5d8559`
- **Protected recovery tag / untouched workspaces**: `firebase-unified-working-v1`, `BMS-INTEGRATED`, and `BMS-TEST_1` were not modified.

## 2. All 17 Conflicts & Resolutions Implemented

### Backend (11)
1. **`backend/src/app.module.ts`**: Retained `buildSqliteTypeOrmOptions(...)` from `HEAD` and registered all 10 new V3 entities (`StaffAssignment`, `ProjectHandoverRequest`, `ProjectHandoverHistory`, `MaintenanceTask`, `MaintenanceTaskAssignment`, `MaintenanceTaskProgress`, `MaintenanceTaskCompletion`, `SocietyHeadAppointment`, `SocietyNotice`, `EquipmentLifecycleHistory`).
2. **`backend/src/common/enums/role.enum.ts`**: Retained `SOCIETY_HEAD` alongside V3's `BUILDER_ADMIN`, `SUBBUILDER_ADMIN`, and `TECHNICIAN` with their `ROLE_HIERARCHY` weights.
3. **`backend/src/devices/devices.controller.ts`**: Preserved all Gate A–D tank, register bank, and range-polling endpoints while merging V3's `societyId`, `organisationId`, and `builderId` filters on `GET /devices`.
4. **`backend/src/devices/devices.service.ts`**: Combined V3's `normalizeMacAddress` validation with `HEAD`'s `serializeDeviceMutation` and `ScopeHelper.assertSocietyAccess` safeguards; made `@Optional() builderRepo` the final constructor parameter so positional unit tests remain compatible.
5. **`backend/src/distributor-applications/distributor-applications.module.ts`**: Combined `AuthModule` (`FirebaseService`) with V3's `Organisation`, `Builder`, `Society`, and `SocietyHeadAppointment` repositories.
6. **`backend/src/distributor-applications/distributor-applications.service.ts`**: Merged V3's invitation state checks (`Accepted`, `Revoked`, `Expired`), `SocietyHeadAppointment` tracking, and `Organisation`/`Builder`/`Society` scoped activation with `HEAD`'s Firebase user provisioning and transaction rollback.
7. **`backend/src/flats/flats.controller.ts`**: Combined `SOCIETY_HEAD` with V3's `BUILDER_ADMIN` and `SUBBUILDER_ADMIN` on `@Roles(...)`.
8. **`backend/src/residential/residential.service.ts`**: Combined `HEAD`'s `FirebaseService` provisioning + rollback with V3's `MailService.sendResidentCode`, `crypto.randomInt` verification code generation, and expired/revoked membership handling.
9. **`backend/src/towers/towers.service.ts`**: Combined `HEAD`'s `towerIds` scope filter with V3's `builderIds` and sub-organisation hierarchy filters.
10. **`backend/src/users/users.module.ts`**: Combined `AuthModule` with V3's `Organisation`, `Builder`, and `Society` repositories.
11. **`backend/src/users/users.service.ts`**: Combined `FirebaseService.withIdentity` + `firebaseUid` sanitization with V3's `builderId`/`societyId` resolution; added constructor adapter supporting both V3's 6/7-arg tests and Gate D's legacy 4-arg positional tests.

### Frontend (6)
1. **`frontend/lib/features/equipment/presentation/devices_screen.dart`**: Adopted V3's `DirectoryPageKit` equipment UI (`_items`, tower/type/installation filters, `dpShowDetails`, equipment complaint reporting) while keeping `ModbusControllerDialog`, `ControllerTankDashboard`, and `RegisterDebugScreen` wired into details/edit flows.
2. **`frontend/lib/features/hierarchy/presentation/hierarchy_explorer_screen.dart`**: Adopted V3's `clamp(0, 5)` mobile breadcrumb depth for the 6-level hierarchy including Builders.
3. **`frontend/lib/features/auth/presentation/login_screen.dart`**: Retained V3's portal-routed login UI (Business / Residential / Operations + Platform Admin form) without prefilled default credentials.
4. **`frontend/lib/features/users/presentation/users_screen.dart`**: Adopted V3's read-only `DirectoryPageKit` directory + `InvitationsScreen` workflow (excluding residents, creating admins via secure activation).
5. **`frontend/lib/features/users/presentation/widgets/contextual_users_sheet.dart`**: Adopted V3's invitation redirect dialog (`InvitationsScreen`) so admin credentials are set securely by the invitee during activation (which provisions Firebase).
6. **`frontend/test/app/widget_test.dart`**: Reconciled both `SaarkBmsApp` + `AuthProvider`/`ThemeProvider` smoke test and V3's root portal test.

## 3. Auto-Merged Files Reviewed & Reconciled
- **Auth & RBAC**: Verified `auth.controller.ts`, `auth.module.ts`, `auth.service.ts`, `jwt.strategy.ts`, `firebase.service.ts`, `user.entity.ts`, and `scope.helper.ts` retain `POST /auth/firebase-login`, `verifyIdToken(..., true)`, `firebase_uid`, `JWT_SECRET` enforcement, and `builderId`/`portal`/`ResidentMembership` checks.
- **`backend/src/common/helpers/write-authz.helper.ts`**: Added `builderId: freshAssignment.builderId ?? null` to match V3's updated `AuthAssignment` interface.
- **Frontend**: Verified `main.dart` (`Firebase.initializeApp` + `BrandingProvider`), `auth_provider.dart` (email logins via Firebase + `POST /auth/firebase-login`, username fallback via `POST /auth/login`, `FirebaseAuth.signOut` on `logout()`), and `api_client.dart`.

## 4. Database & Migration Compatibility
- Registered all 10 V3 entities in `backend/src/database/data-source.ts` (`APP_ENTITIES`) and auto-included `Builder` in `buildSqliteTypeOrmOptions` whenever `Society` is present.
- Added idempotent migration `backend/src/database/migrations/1710000005000-AddUserFirebaseUid.ts` (registered in `backend/scripts/migrate.ts`) to ensure `users.firebase_uid` and its unique index exist when migrating existing V2/BMS-INTEGRATED databases.
- Verified `npm run db:init` + `npm run migration:foundation` on an isolated temp SQLite database (`saark_v3_mig_test.sqlite`) and on `BMS-V3-INTEGRATED/backend/saark_bms.sqlite` (5 foundation migrations + 1 Firebase UID migration applied cleanly).

## 5. Build & Test Results
- **`git diff --name-only --diff-filter=U`**: 0 unresolved files.
- **Backend `npm run build`**: Passed (`nest build`, exit code 0).
- **Backend `npm test` (`node --test test/*.test.cjs`)**:
  - Full parallel run: `119/120` executed tests passed (`4` stress/soak/manual tests skipped by design), with `1` parallel timing flake in `gate-c-reliability.test.cjs` (`waitFor timed out after 1500ms`).
  - Standalone `node --test test/gate-c-reliability.test.cjs`: **6/6 passed** (`0` failures).
- **Isolated Firebase Auth (`AuthService.firebaseLogin`)**: Verified valid token → JWT + `platform_admin` workspace, invalid token rejection, unmapped UID rejection, and disabled user rejection against in-memory SQLite (`APP_ENTITIES`).
- **Frontend `flutter pub get`**: Passed.
- **Frontend `flutter analyze`**: **0 errors** (`137` pre-existing deprecation/lint `info`/`warning` notices).
- **Frontend `flutter build web`**: Passed (`√ Built build\web`, exit code 0).
- **Frontend `flutter test`**: Blocked in this environment by local Dart test-runner WebSocket HTTP `403` on `127.0.0.1` (`Connection closed before test suite loaded`).

## 6. Remaining Defects / Blockers
- **`flutter test`** requires a local environment where loopback WebSocket upgrades for `flutter_tester` are permitted.
- **Live browser E2E against Firebase Auth**: Requires `GOOGLE_APPLICATION_CREDENTIALS` pointing to an external Firebase Admin SDK JSON and running `start-v3-auth.ps1`.
- **Staging note**: Additional compatibility fixes (`write-authz.helper.ts`, `data-source.ts`, `sqlite-config.ts`, `migrate.ts`, `1710000005000-AddUserFirebaseUid.ts`, `devices.service.ts`, `users.service.ts`, `.env.example`, `start-v3-auth.ps1`, and test fixtures) are present in the working tree / staged for review before committing.

## 7. Startup Instructions
1. Keep your Firebase Admin SDK JSON outside the repo (e.g., `C:\MOTOROLA\secrets\firebase-service-account.json`).
2. Copy `backend/.env.example` to `backend/.env` or run `./start-v3-auth.ps1` from `C:\MOTOROLA\harshad\BMS-V3-INTEGRATED`.
3. `start-v3-auth.ps1` verifies the `integration/firebase-v3` branch, validates Firebase Admin connectivity, compiles NestJS, runs `npm run migration:foundation`, waits for `POST /auth/firebase-login` in Swagger, and launches Flutter Web (`chrome`).

## 8. Rollback Instructions
To abort or reset the merge in `C:\MOTOROLA\harshad\BMS-V3-INTEGRATED` without affecting `BMS-INTEGRATED`, `BMS-TEST_1`, or `firebase-unified-working-v1`:
```powershell
git -C C:\MOTOROLA\harshad\BMS-V3-INTEGRATED merge --abort
```
(Or after committing, `git reset --hard a872f4e`).
