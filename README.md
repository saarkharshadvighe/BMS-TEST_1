# SAARK BMS — Multi-Tenant Building Management System

Developed for **Saark Exploration Private Limited**.

For full architecture, ERD, RBAC matrix, and screen structure, see [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

---

## 1. Prerequisites

- **Node.js** v20+ & **npm**
- **Flutter SDK** 3.19+ & **Dart** 3.3+ (for Flutter Web & Android builds)

---

## 2. Backend Setup (NestJS + SQLite + Swagger)

```bash
cd backend
npm install
npm run build
npm run start:prod
```

- **API Base URL**: `http://localhost:3000`
- **Swagger / OpenAPI Docs**: `http://localhost:3000/api/docs`
- **SQLite Database**: `backend/saark_bms.sqlite` (auto-created and seeded on first boot)

### Demo Login Credentials

- **Username**: `superadmin` (or `superadmin@saark.in`)
- **Password**: `Saark@123`

On first startup, the backend automatically seeds:
- Default Distributor: **Saark Exploration Private Limited**
- Sample Organisation: **ABC Organisation**
- Sample Society: **Green Valley Society**
- Sample Tower: **Tower A**
- Sample Device: **Water Level Sensor** (`Connection Status: Not Connected`)

---

## 3. Frontend Setup (Flutter Web & Android)

```bash
cd frontend
flutter pub get
flutter run -d chrome
# Or for Android:
flutter run -d android
```

---

## 4. Testing Procedures

1. Start the backend (`npm run start:prod` in `backend/`).
2. Open Swagger at `http://localhost:3000/api/docs` or launch the Flutter Web app.
3. Log in with `superadmin` / `Saark@123`.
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

