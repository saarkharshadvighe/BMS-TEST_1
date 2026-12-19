# SAARK BMS — Multi-Tenant Building Management System

Developed for **Saark Exploration Private Limited**.

See the [repository layout](docs/FOLDER_STRUCTURE.md) for current file locations and the [architecture guide](docs/ARCHITECTURE.md) for the ERD and RBAC matrix.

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

---

## 5. Production IoT Layer (Local Docker Test Stack)

See [docs/RUNBOOK.md](docs/RUNBOOK.md), [docs/CUTOVER.md](docs/CUTOVER.md), and [docs/BROKER_FACTS_TO_REQUEST.md](docs/BROKER_FACTS_TO_REQUEST.md).

```powershell
# 1. Start local EMQX, Redis 7, PostgreSQL 16, API (:3001), iot-worker, simulator, Prometheus (:9091)
npm run up

# 2. Run Modbus unit tests
cd iot-stack; npm test

# 3. Run end-to-end health check (RES -> Redis -> Socket.IO delta)
npm run health

# 4. Reset volumes & restart
npm run reset
```

### Final Acceptance (Manual UI Test Script)
1. Start the local stack (`npm run up`) and log in to the Flutter Web UI (`http://localhost:8085`).
2. Add a simulated device on the local broker (then, only after **GATE A** approval, a real device on `network.saark.in:1884` with System 1 backend & Flutter stopped).
3. Verify:
   - Device shows `online` within one poll interval.
   - Tank and register values update live via push (no page refresh).
   - Opening **Register Bank** (`RegisterDebugScreen`) triggers viewer-driven fast polling and relaxes back when closed.
   - Stopping/blocking the device marks it `offline` with exponential backoff.
   - Permitted register write transitions `queued -> sent -> acked` with an `AuditLog` entry.
   - Duplicate write with the same `Idempotency-Key` transmits only one `FC06` frame.
   - Killing one `iot-worker` moves ownership to another worker with `0` duplicate polls.
4. Inspect Prometheus (`http://localhost:9090`) for `iot_modbus_rtt_ms`, `iot_modbus_queue_wait_ms`, `iot_e2e_res_to_client_ms`, and `iot_mqtt_foreign_req_total`.

