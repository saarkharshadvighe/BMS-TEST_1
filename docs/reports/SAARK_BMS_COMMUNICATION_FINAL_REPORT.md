# SAARK BMS — Master Communication Redesign Final Report (Phases A–I)

**Date:** 2026-12-19  
**Worktree:** `D:\bms____1\BMS-TEST_1-reconciled`  
**Branch:** `harshad-reconciled` (branched from verified industrial commit `efe2eff1ccb218fe80c6973edbd79c858b7a86dd`)  
**Software Validation Verdict:** **PASS (Ready for Controlled Hardware Validation; NOT yet tested against live physical hardware in this phase)**

---

## 1. Executive Summary & Phase D–I Verdicts

All phases **A–I** have been sequentially implemented, verified, and checkpointed in `harshad-reconciled` under strict production isolation (zero connections to `network.saark.in:1884`, zero production DB mutations, zero pushes to GitHub, and original worktree `D:\bms____1\BMS-TEST_1` untouched).

| Phase | Scope | Tag | Commit | Verdict |
|---|---|---|---|---|
| **A-R** | Branch reconciliation (`efe2eff`), `topicSlave` logs, adapted tests | `phase-a-r-checkpoint` | `e356987` | **PASS** |
| **B & C** | CRC/parser gate, monotonic `performance.now()` deadlines, `verificationReservation` (`RC-04`) | `phase-b-c-complete` | `015b6a7` | **PASS** |
| **D** | Rolling RTT P50/P95/P99/max (`recordDeviceRttSample`), `computeGatewayCapacity()`, adaptive spacing | `phase-d-complete` | `35ce5e9` | **PASS** |
| **E** | Throttled steady-state SQLite timestamp persistence (`STEADY_STATE_FLUSH_MS`, `RC-03`) | `phase-e-complete` | `d6e8252` | **PASS** |
| **F** | Stale pre-write `FC03` read protection (`lastWriteSeq` guard) | `phase-f-complete` | `c613f0b` | **PASS** |
| **G** | Flutter last-known level & water fill preservation (`NO DATA` vs `Stale`, `RC-02`) | `phase-g-complete` | `5d97dcf` | **PASS** |
| **H** | Full regression (`135/137`, `0` fail), 60s stress (`2/2`), 600s SQLite soak (`1/1`), Flutter web build | `phase-h-complete` | `5d97dcf` | **PASS** |
| **I** | Final code audit, hardware config table & release readiness | `communication-redesign-complete` | *(this commit)* | **PASS** |

---

## 2. Exact Modified & Added Files (Phases A–I on `harshad-reconciled`)

- `backend/src/communication/communication.service.ts` — `topicSlave` mismatch logs, monotonic `sentMonoMs`/`deadlineMonoMs`/`guardUntilMonoMs`/`expiresMonoMs`, `bus.verificationReservation`, `capacity` in `getStatusSummary()`, `recordDeviceRttSample()`, stale pre-write `FC03` guard (`lastWriteSeq`).
- `backend/src/communication/bus-scheduler.ts` — `computeGatewayCapacity()`, bounded adaptive interval spacing in `computeNextDueTimeMs()`.
- `backend/src/communication/device-runtime-state.ts` — bounded 20-sample `rttSamplesMs` + `p50RttMs`/`p95RttMs`/`p99RttMs`/`maxRttMs` + `recordDeviceRttSample()`.
- `backend/src/communication/device-state.store.ts` — `flushAllDirtyOnShutdown()` `raceTimer` cleanup (`finally`), throttled steady-state observation persistence (`STEADY_STATE_FLUSH_MS`, default `60000 ms`).
- `frontend/lib/features/equipment/presentation/controller_tank_dashboard.dart` — `hasLevel = !isInvalid && levelPercent != null`; `_Animated3DTank` renders last-known `%` and water fill with amber `Stale` styling instead of overwriting with `NO DATA`.
- Added Tests: `req-res-mismatch-architecture.test.cjs`, `scalable-multi-slave-timeouts.test.cjs`, `phase-b-c-transaction-hardening.test.cjs`, `phase-d-capacity-adaptive.test.cjs`, `phase-e-steady-state-persistence.test.cjs`, `phase-f-write-verification.test.cjs`, and expanded `frontend/test/app/gate_f_ui_test.dart`.

---

## 3. Confirmed Defects & Corrections

- **RC-01 (Concatenated RTU frames):** Handled by `extractModbusRtuFrames()` (`modbus-raw.ts:243-355`, `VALID_MULTI_FRAME_PAYLOAD`, independent per-frame CRC-16).
- **RC-02 (False `NO DATA` on Stale/Offline tanks):** Fixed in `controller_tank_dashboard.dart` (`hasLevel`, `_Animated3DTank.hasData`, amber `Stale` border). Verified by `gate_f_ui_test.dart`.
- **RC-03 (Unchanged steady-state freshness not persisted):** Fixed in `device-state.store.ts` (`steadyTimestampDue` with `STEADY_STATE_FLUSH_MS=60000`, max crash freshness loss window = `60s`). Verified by `phase-e-steady-state-persistence.test.cjs`.
- **RC-04 (`FC06` timeout verification bus race):** Fixed in `communication.service.ts` via atomic `bus.verificationReservation` acquired in `releaseInFlight()` and enforced in `scheduleDispatch()`, `runBusPollTick()`, and `readRegisters()`. Verified by `phase-b-c-transaction-hardening.test.cjs`.
- **RC-05 (`single-engine-lock.ts`):** Already present on `efe2eff`.
- **RC-06 (`gate-c-reliability.test.cjs`):** Already passing 6/6 on `efe2eff`.
- **RC-07 (Gateway capacity overload undetected):** Fixed via `computeGatewayCapacity()` (`bus-scheduler.ts`) + `capacity` telemetry in `getStatusSummary()`. Verified by `phase-d-capacity-adaptive.test.cjs`.
- **RC-08 (Cross-MQTT-packet fragmentation):** **Remains Conditional / Unverified** — no raw gateway capture shows split frames across separate MQTT messages, so no speculative cross-packet buffering was added.
- **Additional Test/Teardown Fixes:** Fixed infinite `10ms` `MockMqttBroker` `RES` loop in `phase-b-c-transaction-hardening.test.cjs` and un-cleared `raceTimer` in `DeviceStateStore.flushAllDirtyOnShutdown()`.

---

## 4. Final Architecture, Timing & Capacity Semantics

- **Single Bus Invariant:** Strictly **1 active transaction per `physicalBusKey`** (`bus.inFlight`), with bounded concurrency across independent gateways.
- **Monotonic Deadlines:** `performance.now()` governs all transaction deadlines, `guardUntilMonoMs`, queue deadlines, and `expiresMonoMs`; `Date.now()` is reserved strictly for wall-clock logs/DB timestamps.
- **Completion-Based Scheduling:** `computeNextDueTimeMs()` schedules `nextPollAtMs = nowMs + effectiveDelay`. Effective start-to-start interval = `queueWait + serviceTime + completionDelay`.
- **Capacity Model:** $U = \sum \frac{\text{serviceMs}_i}{\text{interval}_i}$ with `0.70` initial target utilization (30% headroom reserved for manual reads, `FC06` writes, verification, and retries).
  - For 10 slaves on `SE-2026120105` with `~2.3s` live RTT + `0.3s` gap = `~2.6s`/slave (`26.0s` cycle): `20s` fetching runs at `~130%` (overloaded), whereas **`45,000 ms`** runs at **`~57.8%`** (`<= 70%` target).

---

## 5. Provisional Recommended Hardware Config (`SE-2026120105`, Slaves 1–10)

*(Provisional engineering starting recommendations pending controlled live hardware validation — not measured final constants for every individual slave.)*

| Slave Group | Fetching Interval | Read Timeout | Late Grace | Write ACK / Verify | Offline Threshold | Recovery Backoff |
|---|---:|---:|---:|---:|---:|---|
| **Healthy Online Slaves** | `45000 ms` | `6000 ms` | `2500 ms` | `8000 / 8000 ms` | `3` | `120000 – 300000 ms` |
| **Confirmed Slow Slaves** | `60000 ms` | `10000 ms` | `3000 ms` | `10000 / 10000 ms` | `3` | `120000 – 300000 ms` |
| **`dataStaleAfterMs`** | `120000 – 150000 ms` | — | — | — | — | — |

Estimated healthy 10-slave utilization at `45000 ms`: **`~58%`** (`<= 70%` target).

---

## 6. Complete Validation & Stress / Soak Results

All tests executed on `D:\bms____1\BMS-TEST_1-reconciled` under `NODE_ENV=test`, `MQTT_TEST_ISOLATED=true`:

| Suite / Build | Result | Key Metrics / Notes |
|---|---|---|
| `npm run build` (`nest build`) | **PASS** | `0` TS errors |
| Complete Backend Suite (`44` `.test.cjs` files excl. 600s soak) | **135 PASS, 0 FAIL, 2 SKIP** | `338.38s`, natural exit; skips = env-gated 60s stress tests run separately below |
| `RUN_LONG_STRESS=true` (`acceptance-combined-60s` + `phase6-long-realtime`) | **2/2 PASS** | `125.2s`: 100x100 `reqOut=1800 (30/s)`, `writesOk=110`, `wsDeltas=17508`, `heapMb=75.0`; Phase 6 `reqOut=1800`, `writesOk=106`, `wsDeltas=8811`, `heapMb=78.8` |
| `RUN_SOAK_600S=true` (`acceptance-soak-600s.test.cjs`, file-backed SQLite) | **1/1 PASS** | `603.54s`: `reqOut=18025`, `timeouts=23`, `writesOk=281`, `dirty=0`, `wsClients=25`, `deltas=100902`, `loopP99Ms=35.03 ms`, `heapMb=43.7 MB`, Post-Drain `wsClients=0, rooms=0, batches=0` |
| `flutter analyze` (`controller_tank_dashboard.dart`, `gate_f_ui_test.dart`) | **0 errors** | `3` pre-existing relative-import infos in test file |
| `flutter test` | **10/10 PASS** | Includes new `Phase G (RC-02)` widget test (`45%` + `Stale`, `0%`, no false `NO DATA`) |
| `flutter build web --no-pub --no-web-resources-cdn` | **PASS** | `94.3s`, exit code `0` |

---

## 7. Remaining Limitations, Isolation & Rollback

- **Modbus RTU Protocol Limitation:** Raw Modbus RTU has no wire transaction ID; two `FC03` requests to the same slave with identical `qty` and different `startAddr` produce indistinguishable headers. Fail-closed quarantine rejects ambiguous late responses.
- **Controlled Hardware Validation Pending:** All Phase A–I tests used `MockMqttBroker` + `PassiveModbusSlave` + isolated `:memory:` / temp file-backed SQLite. Physical hardware validation on `SE-2026120105` must follow the checklist below.
- **Production Isolation Verified:** Zero connections to `network.saark.in:1884`, zero production DB writes, zero GitHub pushes.
- **Rollback:** `git -C D:\bms____1\BMS-TEST_1-reconciled checkout phase-a-r-checkpoint` (or return to untouched original worktree `D:\bms____1\BMS-TEST_1`).

---

## 8. Controlled Real Hardware Validation Checklist (Post-Approval)

1. Confirm only ONE backend process runs (`single-engine-lock.ts`).
2. Update Slaves `1–10` in UI to `45000 ms` (`60000 ms` for slow), `dataStaleAfterMs = 120000 ms`.
3. Connect to broker and observe `Device & Broker` for 5 minutes: confirm `capacity.overloaded === false`, `crcFailures === 0`, and `Mismatched RES` behavior.
4. Power-cycle/disconnect 1 slave: verify Tank Dashboard preserves last `%` with amber `Stale` indicator (no `NO DATA`).
5. Perform controlled `Reg[251]` write on test slot: verify `FC06` + `FC03` read-back `VERIFIED_SUCCESS`.

**STOPPED AT PHASE I.** Awaiting your explicit approval before GitHub push, deployment, or live hardware validation.
