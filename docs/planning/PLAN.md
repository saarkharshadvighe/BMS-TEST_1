# SAARK BMS Production IoT Layer — Execution Plan

**Defaults Applied (per prompt):**
- Devices now: `50` | Target: `1,000`
- Hot polling interval: `10,000 ms` (`10s`) | Registers: `79` starting at `150` (`150..228`)
- Failover profile: `safe` (`LEASE_TTL_MS=15000`, `RENEW_INTERVAL_MS=4000`, `SAFETY_MARGIN_MS=6000`, `QUIET_PERIOD_MS=6000`)

## Repository Layout
- `backend/` — NestJS API + TypeORM + JWT/RBAC + Socket.IO Gateway (`@socket.io/redis-adapter`) + Async DB History Writer (PostgreSQL 16 + SQLite fallback for local unit tests).
- `iot-stack/` — Dedicated IoT Worker (`worker.ts`), Shared Modbus Codec (`modbus-raw.ts`), Simulator/Load Generator (`simulator.ts`), Prometheus Metrics (`metrics.ts`), Unit/Integration/Load Test Suite (`tests/`).
- `frontend/` — Flutter Web/Mobile App (minimal changes in STEP 9: Socket.IO client replacing REST polling, live Register Bank viewer presence, write status display, `system:degraded` banner).
- `docker-compose.yml` — Local-only test stack: `emqx:5.8.1`, `redis:7-alpine`, `postgres:16-alpine`, `api` (NestJS), `iot-worker` (scalable `N`), `simulator`, `prometheus:v2.55.1`.
- `docs/` — `ARCHITECTURE.md`, `RUNBOOK.md`, `BROKER_FACTS_TO_REQUEST.md`, `CUTOVER.md`.

## Steps & Test Strategy
- **STEP 0**: `docs/planning/PLAN.md`, `DECISIONS.md`, `docs/planning/PROGRESS.md`, `.env.example`.
- **STEP 1**: `docker-compose.yml` (local EMQX, Redis, Postgres 16, NestJS `api`, scalable `iot-worker`, `prometheus`), `.env.example`, one-command `up`/`reset`.
- **STEP 2**: Port & unit-test `modbus-raw.ts` (CRC-16/MODBUS, FC03, FC06, wireAddressingMode `zero-based`/`one-based`, exceptions, bad CRC, wrong slave, short frames).
- **STEP 3**: Simulator/load generator (`N` devices, configurable latency/loss/offline/flapping/slow, half-duplex bus collision-drop toggle).
- **STEP 4 & 5**: `iot-worker` (MQTT 3.1.1, `DEVICE_ID` single-flight priority queue, in-flight skip, offline backoff, topic+payload `slaveId` RES match, echo/foreign-REQ detection, tiered polling + viewer fast-poll, monotonic `process.hrtime.bigint()` lease + quiet period + graceful release + Redis-down halt).
- **STEP 6**: Ingestion pipeline (delta detection, Redis `dev:reg:{id}` Hash, `iot:history` Stream, batched PG writer 250ms/500 rows, `device_register_state` per-register upsert, partitioned `register_history`).
- **STEP 7 & 8**: NestJS Socket.IO Gateway (JWT handshake, `ScopeHelper` rooms, 250ms throttled deltas, immediate write-through/ACKs, viewer presence) + REST write path (allowlist, rate limit, `Idempotency-Key`, `device_writes` states, `AuditLog`, offline `pending_writes` policy) + Security (`JWT_SECRET` env, CORS env, `RolesGuard` on `CommunicationController`, `@nestjs/throttler`, chat pagination, PG migrations).
- **STEP 9**: Minimal Flutter changes (`socket_io_client` or WebSocket/Engine.IO, live delta updates, Register Bank viewer presence, write status UI, `system:degraded` banner).
- **STEP 10**: Local unit, integration, load (T1–T4 or host-adjusted), stress (1s x 1000, kill worker/Redis/broker/Postgres), write-under-load, fast-poll, and scaling (1 vs 2 vs 4 workers) benchmarks.
- **STEP 11**: `ARCHITECTURE.md`, `RUNBOOK.md`, `BROKER_FACTS_TO_REQUEST.md`, `CUTOVER.md`, `README.md` manual UI acceptance script.
- **GATES A, B, C**: Stop and ask user before any contact with `network.saark.in:1884`.
