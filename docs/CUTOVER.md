# Production Cutover Plan (`network.saark.in:1884`)

**Hard Safety Rule:** Never run System 1 (`D:\clint side`) backend or System 1 Flutter
polling against the same `DEVICE_ID` simultaneously with System 2 `iot-worker`.
Concurrent pollers on half-duplex RS485 cause bus collisions and wrong-RES matches.

## Pre-Cutover Checklist
1. Complete local Phase B–D load/failover verification against local EMQX (`docker compose`).
2. Obtain broker facts in `docs/BROKER_FACTS_TO_REQUEST.md`.
3. Stop System 1 backend (`D:\clint side\stop.bat`) and confirm all System 1 Flutter desktop/mobile apps are closed.

## Gate A — Read-Only Verification (1–2 Real Devices)
1. Enable `ENABLE_FOREIGN_REQ_DIAG=true` on a single `iot-worker` pointing to `network.saark.in:1884` (using `.env` credentials).
2. Configure allowlist for **1–2 test devices** only, `FC03` read-only at `10s` interval (`auto_polling=true`, writes disabled).
3. Measure actual `iot_modbus_rtt_ms`, confirm `wireAddressingMode` (`zero-based` vs `one-based`), and verify `MODBUS/RES` parsing.
4. Confirm `iot_mqtt_foreign_req_total == 0`. If `> 0`, halt immediately and locate the rogue poller.

## Gate B — First Controlled Write
1. With explicit user approval, issue **one** `FC06` write to a single agreed, reversible config register (e.g. `SET_TANK_HEIGHT_1`) with `verifyReadBack=true`.
2. Never write relay (`157..227`), motor (`375..377`), or comm (`336..352`) registers without explicit approval.

## Gate C — Device-by-Device Rollout
1. Expand the System 2 `iot_devices` allowlist in small batches (e.g., 10 -> 50 -> 200 -> all).
2. Continuously monitor `iot_mqtt_foreign_req_total`, `iot_modbus_unmatched_res_total`, and `iot_poll_results_total{status="timeout"}`.
3. If foreign `REQ`s appear for any `DEVICE_ID`, pause polling for that device and alert the operator.
