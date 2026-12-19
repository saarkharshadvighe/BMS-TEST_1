# SAARK BMS IoT Production Layer — Progress Log

## Completed
- [x] **Phase 1 Audit**: `docs/history/SYSTEM_AUDIT.txt` & `D:\clint side\SYSTEM_AUDIT.txt` reviewed.
- [x] **Architecture Docs**: `docs/history/ARCHITECTURE_PROPOSAL_v2.txt`, `docs/history/ADDENDUM_v3.txt`, `docs/history/ADDENDUM_v4.txt`.
- [x] **STEP 0**: `docs/planning/PLAN.md`, `DECISIONS.md`, `docs/planning/PROGRESS.md`, `.env.example`.
- [x] **STEP 1**: `docker-compose.yml` (EMQX 5.8.1 local broker, Redis 7, PostgreSQL 16, API, scalable `iot-worker`, `simulator`, Prometheus), `Makefile`, root `package.json`.
- [x] **STEP 2**: `iot-stack/src/modbus-raw.ts` + `modbus-raw.test.ts` (7/7 unit tests passing).
- [x] **STEP 3**: `iot-stack/src/simulator.ts` (N devices, latency, packet loss %, offline %, flapping %, slow devices, half-duplex RS485 collision-drop toggle).
- [x] **STEP 4–5**: `iot-stack/src/worker.ts` (MQTT 3.1.1 client, `DEVICE_ID` single-flight priority queue, in-flight skip, offline backoff, topic+payload `slaveId` RES match, echo/foreign-REQ diagnostics, tiered polling + viewer fast-poll, monotonic `process.hrtime.bigint()` lease + quiet period + graceful release + rebalance + Redis-down safe halt).
- [x] **STEP 6–7**: `iot-stack/src/api.ts` (Redis Streams -> batched PG `register_history` partitioned table + `device_register_state` upserts, Socket.IO + `@socket.io/redis-adapter` + 250ms coalescing + immediate write-through, `Idempotency-Key`, offline write classes, `device_writes` status endpoint).
- [x] **STEP 8**: Hardened NestJS `backend/` (`RolesGuard(SUPER_ADMIN)` on `CommunicationController`, env `JWT_SECRET` check in production, env `CORS_ORIGINS`, role-based register write allowlist in `devices.service.ts`). `nest build` passing.
- [x] **STEP 11**: `docs/BROKER_FACTS_TO_REQUEST.md`, `docs/CUTOVER.md`, `docs/RUNBOOK.md`, `README.md` manual acceptance script.

## Blocked / Pending
- [ ] **STEP 9 (Flutter Socket.IO client)**: Listed target files (`api_client.dart`, `controller_tank_dashboard.dart`, `register_debug_screen.dart`, `tower_tank_viewer_screen.dart`, `app_shell.dart`); Flutter still uses REST polling until `socket_io_client` or WS client is wired.
- [ ] **STEP 10 (Live Docker Load/Stress Tests)**: Blocked because Docker Desktop Linux Engine (`//./pipe/dockerDesktopLinuxEngine`) is not running on this host. Ready to run `npm run up`, `npm run health`, and `npm run load-test` as soon as Docker Desktop starts.
- [ ] **GATE A / B / C**: Awaiting user approval & real-broker facts before any read-only test on `network.saark.in:1884`.
