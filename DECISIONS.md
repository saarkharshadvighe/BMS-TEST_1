# SAARK BMS — Architectural Decisions Log

## D1. Separate `iot-worker` Service from NestJS API/Gateway
- **Options**: (A) Run MQTT + polling inside NestJS API process; (B) Separate `iot-worker` process pool.
- **Evidence**: System 1 ran MQTT + Express + Socket.IO + sync JSON disk I/O in one Node event loop (`D:\clint side\SYSTEM_AUDIT.txt:340-342`), causing HTTP/disk stalls to delay Modbus timeouts.
- **Choice**: Separate `iot-worker` pool (`iot-stack/`). Isolates real-time Modbus/MQTT timing from HTTP/WebSocket traffic and allows independent horizontal scaling.

## D2. Redis + PostgreSQL 16 (Native Range Partitioning)
- **Options**: (A) SQLite; (B) Firestore; (C) Supabase TimescaleDB; (D) PostgreSQL 16 native range partitioning + Redis 7.
- **Evidence**:
  - SQLite (`backend/src/app.module.ts:34`) is single-writer and blocks multi-instance scaling.
  - Firestore (`https://firebase.google.com/docs/firestore/quotas`) incurs single-doc contention & 500 writes/sec sequential timestamp index hotspot, plus metered Blaze cost (`https://firebase.google.com/pricing`).
  - Supabase deprecated `timescaledb` starting in Postgres 17 and recommends native partitioning + `pg_partman` (`https://supabase.com/docs/guides/database/extensions/timescaledb`).
- **Choice**: PostgreSQL 16 with `PARTITION BY RANGE (ts)` (`register_history`) behind repository interfaces + Redis 7 for hot latest-state (`HSET`), Streams (`iot:history`), Pub/Sub (`iot:delta`), and leases.

## D3. Owned-Device MQTT Subscriptions (No `$share` in Prod)
- **Options**: (A) `$share/iot-workers/+/MODBUS/RES/#`; (B) Each worker subscribes only to `{ownedDeviceId}/MODBUS/RES/#`.
- **Evidence**: `network.saark.in:1884` software/version and MQTT 3.1.1 `$share` support are `UNVERIFIED`. Mosquitto only supports `$share` in MQTT v5.0 (`https://mosquitto.org/man/mosquitto-conf-5.html`).
- **Choice**: Owned-device subscriptions only (batched `SUBSCRIBE`), minimizing broker load and avoiding unverified `$share` dependency.

## D4. Monotonic Redis Lease Ownership (`process.hrtime.bigint()`)
- **Options**: (A) Static hash sharding; (B) Redis `SET NX PX` lease + monotonic local validity check + takeover quiet period.
- **Evidence**: Static hashing risks dual-polling during membership changes. Wall-clock `Date.now()` is vulnerable to NTP jumps (`https://nodejs.org/api/process.html#processhrtimebigint`).
- **Choice**: Redis `SET NX PX` lease anchored to `process.hrtime.bigint()` at `renewSentNs`, refusing `publish` if remaining local validity < `safetyMarginMs`, plus `quietPeriodMs` on ungraceful takeover.

## D5. Offline Write Policy & QoS Split
- **Options**: (A) Queue all offline writes; (B) Reject control/system/unverified writes (`409`), queue only confirmed geometry/threshold settings with expiry.
- **Evidence**: `RELAY_ON_OFF_CMD_1` (`157`) and enum codes for `SENSOR_ENABLE_MASK`/`SET_SENSOR_TYPE` are marked `unverified`/`placeholder` (`D:\clint side\SYSTEM_AUDIT.txt:305-310`). Replaying stale relay/motor writes on reconnect is unsafe.
- **Choice**: `FC03` polls QoS 0; `FC06` writes QoS 1 with no blind retry (`queued -> sent -> acked | unknown | failed | expired` + `FC03` read-back on `unknown`); reject control/system/unverified writes offline (`409`); 24h latest-wins `pending_writes` only for confirmed geometry/threshold regs.

## D6. Socket.IO Transport & Scaling
- **Options**: (A) HTTP long-polling + sticky sessions; (B) `websocket`-only transport + `@socket.io/redis-adapter`.
- **Evidence**: Official Socket.IO v4 docs (`https://socket.io/docs/v4/using-multiple-nodes/`) confirm `transports: ['websocket']` eliminates the sticky-session requirement on L7 load balancers, while `@socket.io/redis-adapter` synchronizes room broadcasts across API replicas.
- **Choice**: Support `websocket` primary (zero sticky-session requirement) and document sticky-session config if polling fallback is enabled.
