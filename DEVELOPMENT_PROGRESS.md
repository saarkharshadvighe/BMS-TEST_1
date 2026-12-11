# SAARK BMS — Development Progress

## Verified Working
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
