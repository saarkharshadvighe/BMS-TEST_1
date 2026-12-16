# SAARK BMS — Multi-Tenant Building Management System

Developed for **Saark Exploration Private Limited**.

For full architecture, ERD, RBAC matrix, and screen structure, see [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

---

## 1. Prerequisites

- **Node.js** v20.6+ & **npm**
- **Mailpit** (local SMTP inbox)
- **Flutter SDK** 3.19+ & **Dart** 3.3+ (for Flutter Web & Android builds)

---

## 2. Setup

**Follow [DEVELOPER_SETUP.md](DEVELOPER_SETUP.md)** for the exact Windows steps:
- dependencies and `backend/.env` from `.env.example`;
- creating your own database and Super Admin with `npm run db:init`;
- optional fictional demo data (`npm run seed:demo`);
- Mailpit, backend and Flutter startup;
- onboarding test accounts.

Short version, after the prerequisites:

```powershell
cd backend
npm ci
Copy-Item .env.example .env          # then set JWT_SECRET
$env:DEV_SUPERADMIN_EMAIL = "you@example.test"
$env:DEV_SUPERADMIN_PASSWORD = Read-Host "Local Super Admin password"
npm run db:init                      # creates a NEW database only; refuses existing ones
Remove-Item Env:DEV_SUPERADMIN_PASSWORD, Env:DEV_SUPERADMIN_EMAIL
npm run build
npm run start:local                  # loads backend/.env
```

- **API Base URL**: `http://localhost:3000`
- **Swagger / OpenAPI Docs**: `http://localhost:3000/api/docs`
- **SQLite Database**: `backend/saark_bms.sqlite`. Each developer creates their own with `npm run db:init`; it is never committed or shared.
- **Mailpit**: SMTP `127.0.0.1:1025`, inbox `http://127.0.0.1:8025`.

### Accounts

No passwords are stored in code or tracked documentation for normal setup. Your first Super Admin comes from your own `DEV_SUPERADMIN_*` environment variables during `db:init`. All other business accounts are onboarded through invitations, which arrive in Mailpit. Optional demo accounts come from `npm run seed:demo`, whose local logins are written to the ignored `backend/.demo-credentials-task0.md`.

Never copy passwords, activation tokens or verification codes into README, handover or checklist files, commits or issue trackers.

---

## 3. Frontend Setup (Flutter)

```powershell
cd frontend
flutter pub get
flutter run -d chrome --web-hostname 127.0.0.1 --web-port 8080
```

Port 8080 matches `FRONTEND_URL`, so activation links in Mailpit open the app.

---

## 4. Testing Procedures

1. Start Mailpit and the backend (`npm run start:local` in `backend/`).
2. Open Swagger at `http://localhost:3000/api/docs` or launch the Flutter Web app.
3. Sign in as the Super Admin you created with `npm run db:init`.
4. Verify dynamic dashboard counts, Hierarchy Explorer tree, Distributor/Organisation limit enforcement, and Device configuration (`Not Connected` hardware status).
