# Repository layout

Use the [file map](FOLDER_STRUCTURE.csv) to look up the old and new paths of all 126 files moved from commit `1beddaf`. Paths in the map are relative to the repository root. The root is also where the launch scripts, workspace package and Compose file live.

## Flutter

Start at [main.dart](../frontend/lib/main.dart). Keep [firebase_options.dart](../frontend/lib/firebase_options.dart) where the Firebase configuration expects it.

| Under `frontend/lib/` | What belongs here |
| --- | --- |
| [app](../frontend/lib/app/) | The app shell, workspace branding and theme providers |
| [core](../frontend/lib/core/) | API client, configuration, platform adapters and realtime connections |
| [shared/ui](../frontend/lib/shared/ui/) | Controls used across workspaces, including the business dashboard and portfolio widgets |
| [features/auth](../frontend/lib/features/auth/) | Sign-in, Google onboarding, invitation activation and session state |
| [features/equipment](../frontend/lib/features/equipment/) | Device history, device and broker screens, diagnostics, tanks and sensors |
| [features/hierarchy](../frontend/lib/features/hierarchy/) | Organisation and builder shells, projects, property hierarchy and forms |
| [features/distribution](../frontend/lib/features/distribution/) | Distributor workspace, business applications and onboarding |
| [features/platform](../frontend/lib/features/platform/) | Platform administration, approvals, distributor directory and audit logs |
| [features/society](../frontend/lib/features/society/) | Society Head workspace, approvals, maintenance, notices, staff and society dashboards |
| [features/residential](../frontend/lib/features/residential/) | Resident registration, membership and resident workspace |
| [features/users](../frontend/lib/features/users/) | Users, staff directory and administrator invitations |
| [features/operations](../frontend/lib/features/operations/) | Operations portal and dashboard |
| [features/dashboard](../frontend/lib/features/dashboard/), [reports](../frontend/lib/features/reports/), [search](../frontend/lib/features/search/), [settings](../frontend/lib/features/settings/) | General dashboard, reporting, search and settings |

Keep feature-specific screens, widgets and helpers under the owning feature's `presentation/` directory. Use package imports across folders. Keep conditional exports with their web, IO and stub implementations. [Tests](../frontend/test/) follow the app, core and feature folders. A single test can be run from `frontend/` with `flutter test test/features/auth/login_screen_test.dart`.

## Other project areas

| Location | Purpose |
| --- | --- |
| [backend/src](../backend/src/) | NestJS domain modules and shared authentication. SQLite and PostgreSQL migrations remain separate under `database/`. |
| [backend/scripts](../backend/scripts/) and [backend/test](../backend/test/) | Existing tooling, fixtures and backend regression tests |
| [iot-stack](../iot-stack/) | Separate worker package, protocol implementation and monitoring configuration |
| [design_references](../design_references/) | Approved designs by role |
| [postman](../postman/) and `.postman/` | API collections and workspace configuration |
| [public/docs](../public/docs/) | Published reference documents |
| [history](history/), [planning](planning/) and [reports](reports/) | Historical proposals and audit, planning records, and the communication report. Historical source citations may use earlier paths. |

Keep [PROJECT_HANDOVER.md](../PROJECT_HANDOVER.md), [MASTER_CHECKLIST.md](../MASTER_CHECKLIST.md) and [DEVELOPMENT_PROGRESS.md](../DEVELOPMENT_PROGRESS.md) at the root for the team's checkpoint workflow. See [DEVELOPER_SETUP.md](../DEVELOPER_SETUP.md) for the setup procedure.
