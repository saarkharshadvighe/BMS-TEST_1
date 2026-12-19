# Developer setup (Windows)

This guide takes a fresh clone of SAARK BMS to a working local stack: backend API, Flutter web app, Mailpit inbox and your own Super Admin. Every developer gets their own local database and their own accounts. Nothing here needs another developer's database, email address or password.

On 2026-12-16 these steps were verified on a clean copy of the repository, with its own empty database, using Node.js 26.15, npm 11.21 and Flutter 3.50.3.

> **Never commit:** `backend/.env`, any `*.sqlite` file or backup, `backend/.demo-credentials*`, `node_modules/`, `dist/`, `build/` or `.dart_tool/`. All of these are already in `.gitignore`. Never paste passwords, activation links, tokens or verification codes into issues, commits or documentation.

## 1. Prerequisites

| Tool | Version | Notes |
|---|---|---|
| Git | any recent | |
| Node.js + npm | **20.6 or newer** | `npm run start:local` uses `node --env-file`. Check with `node --version`. |
| Flutter SDK | stable, 3.19 or newer | Check with `flutter --version` and `flutter doctor`. |
| Google Chrome | any recent | For `flutter run -d chrome`. |
| Mailpit | latest Windows release | Local SMTP catcher. Download `mailpit-windows-amd64.zip` from https://github.com/axllent/mailpit/releases and extract it anywhere, for example `C:\tools\mailpit\`. |

## 2. Clone and branch

```powershell
git clone https://github.com/saarkharshadvighe/BMS-TEST_1.git
cd BMS-TEST_1
git checkout bms-development-v2
git checkout -b feature/<your-area>     # see "Parallel development" below
```

## 3. Backend dependencies and environment

```powershell
cd backend
npm ci
Copy-Item .env.example .env
notepad .env        # set JWT_SECRET to your own long random value; keep the other defaults
```

The backend does **not** read `.env` by itself. `npm run start:local` loads it for you (`node --env-file=.env`). If you use another start command, set the variables in your shell first.

| Variable | Local default | Purpose |
|---|---|---|
| `PORT` | `3000` | API port. Swagger is at `http://localhost:3000/api/docs`. |
| `SQLITE_DB_PATH` | `saark_bms.sqlite` | Database file, relative to `backend/`. |
| `JWT_SECRET` | *(set your own)* | Token signing secret. The code falls back to a published development value if this is unset, so always set it. |
| `FRONTEND_URL` | `http://127.0.0.1:8080` | Base URL used in invitation and activation email links. It must match where the Flutter app runs. |
| `SMTP_HOST` / `SMTP_PORT` / `SMTP_SECURE` | `127.0.0.1` / `1025` / `false` | Mailpit. |
| `SMTP_USER` / `SMTP_PASS` | *(empty)* | Only for a real SMTP server. Never commit them. |
| `MAIL_FROM_ADDRESS` / `MAIL_FROM_NAME` | `no-reply@bms.local` / `SAARK BMS (Local)` | Sender shown in local emails. Always set `MAIL_FROM_ADDRESS`, so the code's built-in fallback sender is never used. |

CORS is open (`app.enableCors()`), so the Flutter dev server can call the API from any local port.

## 4. Create your own database and Super Admin

The application runs with `synchronize: false`, and the foundation migrations only alter an existing schema. A fresh clone must create its schema once with `db:init`. The script:

- refuses to run if the target database already contains tables, so it can never reset an existing database;
- refuses to run when `NODE_ENV=production`;
- builds the schema, applies and records the five foundation migrations, and adds their indexes;
- optionally creates your first Super Admin from environment variables. Nothing is stored in code, and nothing is printed.

```powershell
# still in backend\ — use your own email address and a password of at least 12 characters
$env:DEV_SUPERADMIN_EMAIL = "you@example.test"
$env:DEV_SUPERADMIN_PASSWORD = Read-Host "Choose a local Super Admin password"
npm run db:init
Remove-Item Env:DEV_SUPERADMIN_PASSWORD, Env:DEV_SUPERADMIN_EMAIL
```

Optional variables: `DEV_SUPERADMIN_USERNAME` (defaults to the part before `@`) and `DEV_SUPERADMIN_NAME`. If you set `SQLITE_DB_PATH` to something other than the default, set it in the same PowerShell session before running `db:init`.

> Don't copy another developer's `saark_bms.sqlite`. It contains their users and records.
> If you already have a database from an older checkout, don't run `db:init` on it. Back it up, then run `npm run migration:foundation`.

**What happens on first backend start:** the built-in `SeedService` adds the role rows. Because no Distributor exists yet, it also adds one sample network: a SAARK distributor, "ABC Organisation", "Green Valley Society", "Tower A" and one sample device. It does **not** create another Super Admin, because yours already exists.

### Optional: fictional demo data

To get ready-made Distributor, Organisation, Sub-organisation, Builder, Sub-builder, Society Head, staff and resident accounts:

```powershell
npm run seed:demo
```

This adds fictional demo networks, with all account emails on the non-routable `demo.saark.local` domain. It writes their logins to `backend/.demo-credentials-task0.md`, which is ignored by Git, and is safe to re-run. `npm run seed:demo:cleanup` removes only what the seed created.

Demo passwords are derived from a constant in the public script. Treat them as **local-only** and never reuse them anywhere else.

## 5. Start Mailpit

In a separate terminal:

```powershell
C:\tools\mailpit\mailpit.exe          # SMTP 127.0.0.1:1025, inbox http://127.0.0.1:8025
```

Mailpit must be running before you send any invitation or resident registration. If it isn't, those requests fail with "could not be delivered".

## 6. Start the backend

```powershell
cd backend
npm run build
npm run start:local        # loads backend\.env
```

You should see `SAARK BMS Backend running on http://localhost:3000`. If the log shows `SQLITE_ERROR: no such table`, you skipped step 4.

### Using PostgreSQL (optional)

The backend uses PostgreSQL when `DATABASE_URL` in `backend\.env` is a `postgres://` or `postgresql://` URL, and SQLite otherwise. Test runs always use SQLite.

On PostgreSQL:
- The schema comes only from migrations in `backend/src/database/migrations-postgres/`. `synchronize` is never used, and `DB_ALLOW_DEV_SYNC=true` is refused.
- IDs stay text UUIDs generated by the backend.
- Timestamps are stored as `timestamptz`.

Do these steps in order. Use a new, empty database, and do not start the backend against it before step 3: on boot the backend seeds default rows, and the copy then refuses a non-empty database.

```powershell
cd backend
# 1. Put DATABASE_URL=postgresql://USER:PASSWORD@HOST:5432/DBNAME in backend\.env
#    (add ?sslmode=require for managed providers). Never commit it.
npm run pg:migration:run              # 2. create the schema
npm run pg:copy-from-sqlite           # 3a. dry run: checks only, writes nothing
npm run pg:copy-from-sqlite -- --execute   # 3b. backs up the SQLite file, then copies in one transaction
npm run build; npm run start:local    # 4. start on PostgreSQL
```

The copy keeps every ID, timestamp and relationship. It stops without writing if any of these are true:
- Postgres has pending migrations or already contains rows.
- A foreign key points at a missing row.
- A value can't be converted.
- The SQLite schema and the entities disagree.

For a new database with no SQLite data, skip step 3. The first boot then creates the roles and, if `DEV_SUPERADMIN_PASSWORD` is set, the first Super Admin.

For schema changes on PostgreSQL, change the entity, then run `npm run pg:migration:generate -- src/database/migrations-postgres/<Name>` against a database that is up to date. Review the generated file, and apply it with `npm run pg:migration:run` (only after approval and a backup). `npm run pg:migration:show` lists applied and pending migrations. The SQLite-only scripts (`db:init`, `migration:foundation`, `seed:demo`) refuse to run while `DATABASE_URL` points at PostgreSQL.

## 7. Start the Flutter web app

In a separate terminal:

```powershell
cd frontend
flutter pub get
flutter run -d chrome --web-hostname 127.0.0.1 --web-port 8080
```

Port 8080 matches `FRONTEND_URL`, so activation links in Mailpit open your app. The app calls `http://localhost:3000` by default. For another API address, add `--dart-define=API_BASE_URL=http://127.0.0.1:<port>`.

Static alternative:

```powershell
flutter build web
python -m http.server 8080 --bind 127.0.0.1 --directory build/web
```

## 8. Sign in and onboard test accounts

| Who | Where on the login page | Backend portal |
|---|---|---|
| Super Admin | Home page form, under "Platform administrator sign-in" | `platform_admin` |
| Distributor admin | **Business → Distributor** | `distributor` |
| Organisation / Sub-organisation admin | **Business → Organisation** | `organisation` |
| Builder / Sub-builder admin | **Business → Builder** | `builder` |
| Society Head | **Operations** | `society_head` |
| Resident | **Residential** | `residential` |

A login is accepted only on the portal that matches the account's role assignment. Signing in to the wrong portal returns "not authorised for the selected portal". This is expected behaviour.

Onboarding from an empty database (every email arrives in Mailpit at http://127.0.0.1:8025):

1. **Distributor:**
   - Go to Business → Distributor → **Apply** and submit an application with a fictional email.
   - Sign in as Super Admin, open the Distributor applications and choose **Approve & Invite**.
   - In Mailpit, open the invitation, follow the activation link, set a password (12 characters minimum), then sign in through Business → Distributor.
2. **Organisation / Builder administrators:** create the Organisation or Builder from the Distributor workspace, then use **Invite Administrator**. Activate from Mailpit as above. An Organisation admin can add up to 5 Sub-organisations; a Builder admin can add up to 5 Sub-builders. Each is invited the same way.
3. **Society Head:** create a Society and a Tower, then **Appoint Head** on the Society. Activate from Mailpit and sign in through Operations.
4. **Resident:**
   - Restart the backend once after creating a new Society (see Known issues), then read the Society code from the Societies page.
   - Go to Residential, use the code, choose a tower and flat, and register. Enter the 6-digit code from Mailpit.
   - The Society Head approves the request from the Society workspace's pending approvals. The resident can then sign in.

Invitation **resend** and **revoke** are on the Invitations page. A revoked link can no longer be activated. Business accounts below the Distributor are invitation-only; public business applications return HTTP 410.

## 9. Run the checks

Run these one after another, never in parallel:

```powershell
cd backend;  npm run build; node --test --test-concurrency=1 test/*.test.cjs
cd ..\frontend; flutter analyze; flutter test; flutter build web
cd ..; git diff --check
```

Backend tests run against temporary databases. Only `creation-workflow-e2e.test.cjs` copies `backend/saark_bms.sqlite`, and it never modifies the original file, so complete step 4 first.

## 10. Known issues and troubleshooting

| Symptom | Cause / fix |
|---|---|
| `SQLITE_ERROR: no such table` on start | No schema. Run `npm run db:init` (step 4). |
| `relation "..." does not exist` on start (PostgreSQL) | Schema not created. Run `npm run pg:migration:run`. |
| `pg:copy-from-sqlite` says a table "already has rows" | The backend was started against the empty database first and seeded it. Use a new empty database, run migrations, then copy. |
| `db:init` says "Refusing to initialise" | The database already exists. This is intentional; use `npm run migration:foundation` for an existing one. |
| Login returns 401 for a valid account | Wrong portal for that role (see the table in step 8), or the account is not activated yet. |
| Activation link opens the wrong host or port | `FRONTEND_URL` doesn't match where Flutter runs. Restart the backend after changing it. |
| "could not be delivered" on invite or registration | Mailpit isn't running on 1025. |
| `.env` values seem ignored | Start with `npm run start:local`, not `npm run start:prod`. |
| New Society shows Society code "-" | Known bug: codes are generated only at backend start. Restart the backend. |
| npm warns that sqlite3 install scripts are "not yet covered by allowScripts" | Harmless with the prebuilt binary. If `require('sqlite3')` fails, run `npm rebuild sqlite3`. |

## 11. Parallel development

- **Baseline:** both developers branch from the same reviewed commit on `bms-development-v2`, then work on separate branches:
  - `feature/super-admin-*` (Developer 2): Super Admin module.
  - `feature/distributor-*` (Developer 1): Distributor descendant workflows.
- **Integration:** merge back through pull requests with review. Rebase or merge `bms-development-v2` into your branch often.
- **Separate local state:** each developer keeps their own `backend/saark_bms.sqlite`, `.env` and Mailpit. Never share database files through Git.
- **Coordinate before editing these shared files**, which are used by both modules:
  - Authentication and scope: `backend/src/auth/*`, `backend/src/common/**`, `frontend/lib/features/auth/state/auth_provider.dart`.
  - Roles and entities: `backend/src/common/enums/role.enum.ts`, `backend/src/**/entities/*`, `backend/src/app.module.ts`, `backend/src/database/**`. Schema changes need an explicit, approved migration.
  - Invitations and mail: `backend/src/distributor-applications/*`, `backend/src/mail/mail.service.ts`.
  - Routing and shells: `frontend/lib/main.dart`, `frontend/lib/app/app_shell.dart`, `frontend/lib/shared/ui/business_dashboard_kit.dart`, `frontend/lib/core/*`.
  - Project rules and tracking: `CLAUDE.md`, `AGENTS.md`, `PROJECT_HANDOVER.md`, `MASTER_CHECKLIST.md`, `DEVELOPMENT_PROGRESS.md`. Add new checkpoints at the top; expect merge conflicts there and resolve them by keeping both entries.
