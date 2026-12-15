# SAARK BMS — Operational Runbook & Gate E2 Controlled Pilot Plan

## 1. Operational Runbook (Gate E1)

### 1.1 Starting & Stopping Supported Single-Engine Deployment
- **Start:** `docker compose -f docker-compose.prod.yml up -d --build` (never enable the `disabled-legacy` profile `iot-worker`).
- **Stop gracefully:** `docker compose -f docker-compose.prod.yml down` (`stop_grace_period: 15s` triggers NestJS `app.enableShutdownHooks()` -> `onModuleDestroy()` -> bounded SQLite flush + WS close + `SingleEngineLock` release).
- **Single-Engine Ownership:** `acquireSingleEngineLock()` creates an exclusive lockfile (`SINGLE_ENGINE_LOCK_PATH`), rejects live duplicate PIDs, rejects `MULTI_REPLICA=true` and `IOT_WORKER_ENABLED=true`, and recovers stale locks only when the owning PID is dead. Cross-host exclusivity requires deployment-level single-host pinning.

### 1.2 Database Migration Preflight, Backup & Restore
```powershell
# 1. Stop backend before schema operations
docker compose -f docker-compose.prod.yml stop backend
# 2. Take WAL-consistent VACUUM INTO backup & verify PRAGMA integrity_check = ok
# 3. Inspect & run migrations with NODE_ENV=production (synchronize=false)
cd backend
npm run build
npx typeorm migration:show -d dist/database/data-source.js
npx typeorm migration:run -d dist/database/data-source.js
```
- **Rollback:** Stop backend, restore verified `VACUUM INTO` backup (`restoreConsistentSqliteBackup()`), and check out previous release tag.

### 1.3 Health & Readiness Distinctions
- `GET /realtime/live`: Backend process alive.
- `GET /realtime/ready`: Hardware MQTT connected (`hardwareConnected`) or simulation mode active.
- `GET /realtime/health` (`SUPER_ADMIN` JWT): Exposes `hardwareConnected`, `readySubscriptions` / `pendingSubscriptions`, `pollsTimeout`, `lateRes`, `writesUncertain`, `databaseDegraded`, `authInvalidations`, `backpressureDrops`, and process memory/event-loop delay.
- **Truthful Semantics:** Backend alive != MQTT connected != Gateway `SUBACK READY` != Individual device responding != Register `FC03` verified != Physical actuator verified (`GA-LIMIT-02`).

---

## 2. Gate E2 Controlled Hardware Pilot Plan (Do Not Execute Without Owner + Operator Approval)

1. **Prerequisites:** Owner sign-off on `SEC-OPEN-01` (Git ancestor `saark_bms.sqlite.bak`), production `JWT_SECRET`, production TLS/WSS certificates, and on-site hardware operator presence.
2. **Broker & Transport Check:** Verify `network.saark.in:1884` credentials, topic ACLs, retained-message policy, and production HTTPS/WSS upgrade.
3. **Gateway Verification:** Confirm physical gateway `topicDeviceId` / MAC identity and serial parameters (`9600 8N1`).
4. **Read-Only Pilot Phase:** Enable `autoPolling` on one pilot gateway; verify `SUBACK READY`, `FC03` CRC-16 responses, per-register `registerObservedAtMs`, and SQLite persistence.
5. **Controlled Write Phase:** Execute operator-approved `FC06` writes with mandatory `FC03` read-back verification (`verified`) and independent physical confirmation of relay contact closure / motor rotation / water flow (`GA-LIMIT-02`).
6. **Emergency Stop & Rollback:** Hardware E-stop / breaker available locally; backend `disconnect()` + `docker compose down` + `VACUUM INTO` backup restore.
7. **Limitations Preserved:** `GA-LIMIT-01` (raw Modbus RTU `FC03` lacks wire transaction IDs) and `GA-LIMIT-02` (register verification != physical actuator feedback).
