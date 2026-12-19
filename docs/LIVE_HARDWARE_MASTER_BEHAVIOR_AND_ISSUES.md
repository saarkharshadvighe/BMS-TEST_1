# SAARK BMS — Live Hardware Master/Slave Behavior, Observed Issues & Multi-Gateway Scaling Notes

**Date:** 2026-12-16  
**Observed Live Gateway (Master):** `SE-2026120105` (MQTT Broker: `network.saark.in:1884`)  
**Observed Live Slaves:**
- `I` (`macAddress: 202612001003`, `topicDeviceId: SE-2026120105`, `slaveAddress: 09`) — `9600/8/0/1`
- `h` (`macAddress: SE-20261112001`, `topicDeviceId: SE-2026120105`, `slaveAddress: 10`) — `9600/8/0/1`
- `H Wing` (`macAddress: 20261112001`, `slaveAddress: 08`) — No RS485 response observed (hardware offline / wrong ID / wiring)

---

## 1. Observed Live Master Gateway Behavior (`SE-2026120105`)

1. **Master-to-Slave Identity Model:**
   - The **Master** (`SE-2026120105`) owns the MQTT connection and subscribes/publishes on `{MASTER_TOPIC_ID}/MODBUS/REQ|RES/{slave}/{baud}/{bits}/{parity}/{stop}`.
   - Slaves behind the Master (`09`, `10`, `08`) have their own controller MAC/serial numbers (`202612001003`, `20261111031`, `20261112001`), which **do not** appear on MQTT.
   - Therefore, in SAARK BMS:
     - `topicDeviceId` **must** be the **Master Gateway ID** (`SE-2026120105`).
     - `macAddress` stores the **Slave Controller ID**.
     - `slaveAddress` stores the **RS485 Modbus Slave ID** (`8`, `9`, `10`).

2. **Real-World Round-Trip Latency (RTT):**
   - Observed `lastRttMs` on `SE-2026120105` over live network + RS485 was **`2,331 ms`** and occasionally **`> 4,500 ms`**.
   - The original `POLL_TIMEOUT_MS = 2500` caused ~40–50% false timeouts, triggering offline backoff and `Not Connected` flickering.
   - Raising `POLL_TIMEOUT_MS` default to **`6000 ms`** resolved Slave `09` and Slave `10` discovery/stability, though aggressive `fetchingInterval` (`100 ms` / `500 ms`) still causes frequent bus contention.

3. **Critical Gateway Firmware Quirk — `RES` Topic Slave Overwrite:**
   - Observed in live logs:
     - Server sent `REQ/8` (`08 03 ...`) while Slave `9`'s delayed response was still returning → Gateway published **`09 03 C8 ...`** on topic `SE-2026120105/MODBUS/RES/8/9600/8/0/1`.
     - Server sent `REQ/9` (`09 03 ...`) while Slave `10`'s delayed response was still returning → Gateway published **`0A 03 9E ...`** on topic `SE-2026120105/MODBUS/RES/9/9600/8/0/1`.
   - **Root Cause (External Gateway Firmware):** The gateway overwrites its internal "current slave ID" variable with the latest `REQ`'s topic slave segment, so any late RS485 response still arriving from the previous slave is published under the *new* slave's `RES` topic.
   - **Impact:** Strict topic-slave matching (`topicSlaveId === expectedSlaveId`) safely prevented cross-slave data corruption, but discarded the valid late response and caused the *next* slave's transaction to collide on RS485.

4. **Raw Binary Modbus RTU Format:**
   - All `REQ` and `RES` payloads are **raw binary Modbus RTU frames + CRC-16** (not ASCII/plaintext).
   - Testing via MQTTX requires `Payload = Hex` (never `Plaintext`).

5. **Aggressive Polling Starving Manual Reads & Writes:**
   - Devices configured with `fetchingInterval = 100 ms` or `500 ms` keep `bus.inFlight` busy continuously across a `2.3s–4.5s` RS485 bus, causing manual `POST /communication/modbus-command` calls to hit `400 RS485 bus busy (in-flight request)` or `RS485 bus in post-timeout recovery guard`.

6. **Settings Write (`FC06`) + Read-Back (`FC03`) Behavior:**
   - Direct `FC06` write to `Reg[251] = 200` (`0A 06 00 FB 00 C8 F8 D6`) succeeded on hardware (`LIVE HW Reg[251..257] = 200, 50, 90, 20, 0, 0, 500`), though `FC03` read-back timing under heavy polling occasionally produced `writesUncertain` / `writesMismatch`.

---

## 2. Issues Fixed During Live Hardware Testing (2026-12-15 to 2026-12-16)

| Area | Issue Observed | Fix Applied | Files |
| :--- | :--- | :--- | :--- |
| **SQLite Startup** | Legacy `saark_bms.sqlite` missed Gate B columns, causing `500` on `/devices` and `/communication/logs`. | Backed up & migrated `saark_bms.sqlite`; enabled `DB_RUN_MIGRATIONS=true` in `run.bat`. | `run.bat`, `saark_bms.sqlite` |
| **Broker Connect UI** | Clicking `Connect` stayed `Not Connected` because `_loadLogs()` ran before MQTT `CONNACK`. | Added `_waitForConnectionState()` polling up to 3s on connect/save-reconnect. | `frontend/lib/features/equipment/presentation/broker_settings_screen.dart` |
| **MAC Edit Sync** | Editing a device's `macAddress` left old `topicDeviceId` unchanged. | Sync `topicDeviceId` automatically when it previously mirrored old `macAddress`. | `frontend/lib/features/equipment/presentation/widgets/modbus_controller_dialog.dart` |
| **Tower Delete** | Towers with flats/devices returned `409 Conflict` with no Force Delete UI. | Added Force Delete confirmation (`?force=true`). | `frontend/lib/features/hierarchy/presentation/towers_screen.dart` |
| **Live Tank Settings** | `ensureRegisterBank()` overwrote `251..257` with defaults (`300`, `1`) in `/tanks` and `/registers`. | Preserved `rawRegs[251..327]` whenever validity is `observed` or `persisted`. | `backend/src/devices/devices.service.ts` |
| **Settings FC06 Write** | `Tank Settings -> Save` only wrote SQLite JSON, never sending `FC06` to hardware. | Wired `updateSlotSettings()` to `updateRegisterValue()` (`FC06` + `FC03` read-back) when connected. | `backend/src/devices/devices.service.ts`, `frontend/lib/features/equipment/presentation/tank_sensor_settings_screen.dart` |
| **UI Status Badges** | `Tank Settings` hardcoded `'Offline'`; `Tank Dashboard` banner hardcoded `'Hardware Not Connected'`; `_saving` could stay disabled. | Wired real `connectionStatus`, added `finally` + auto `_refresh()`. | `frontend/lib/features/equipment/presentation/tank_sensor_settings_screen.dart`, `frontend/lib/features/equipment/presentation/controller_tank_dashboard.dart` |
| **Poll Timeout** | `2500ms` timeout caused ~50% timeouts against `2.3s–4.5s` live RTT. | Raised default `POLL_TIMEOUT_MS` to `6000ms`. | `backend/src/communication/communication.service.ts` |
| **Windows Scripts** | `stop.bat` left Windows Terminal `cmd /k` tabs open. | Switched `run.bat` to `cmd /c` and enhanced `stop.bat` to terminate parent `cmd.exe` + lockfile. | `run.bat`, `stop.bat` |

---

## 3. Requirements & Action Plan for Multi-Master × Multi-Slave Production Scale

When multiple Masters (`SE-2026120105`, `SE-2026120106`, ...) each have multiple Slaves (`8`, `9`, `10`, ...):

1. **Per-Master Bus Isolation (Already Implemented, Must Preserve):**
   - `resolvePhysicalBusKey()` groups slaves strictly by `topicDeviceId` (Master ID), allowing independent Masters to poll in parallel while serializing slaves sharing one Master's RS485 bus.

2. **Preventing Master Topic-Slave Overlap (Required Hardening):**
   - **Adaptive Per-Bus Timeout + Post-Timeout Cooldown:** Do not fire the next slave's `REQ` immediately after a timeout if the gateway may still have an RS485 frame in flight; enforce a `500–1000ms` post-timeout quiet window on that Master's bus so late responses do not get tagged with the next slave's topic.
   - **Minimum Safe Polling Interval:** Enforce/recommend `fetchingInterval >= 3000ms` (or `N_slaves * 2500ms`) per slave on shared RS485 buses so auto-polling does not starve other slaves or manual writes.

3. **Queuing Manual Reads Instead of Failing Immediately (`RS485 bus busy`):**
   - Today, `POST /communication/modbus-command` and `readRegisters()` immediately throw `400 RS485 bus busy` if auto-polling is in flight.
   - For multi-slave Masters, manual/UI register reads (e.g., opening `Tank Settings` or `Register Debug`) should **wait/queue briefly behind the active bus transaction** (just like `writeRegister()` does) instead of failing with `400`.

4. **Verify `FC06` Write Reliability Across Slaves:**
   - Ensure `writeRegister()` waits an adequate settle window (`verifyDelayMs`) after `FC06` ACK before `FC03` read-back so slow controllers have time to commit to EEPROM/RAM before verification runs.

5. **Device Form Clarity (Preventing Misconfiguration):**
   - Label **Master / Gateway Topic ID** (`topicDeviceId`) separately from **Slave Controller MAC ID** (`macAddress`) in `ModbusControllerDialog` so installers never accidentally enter a Slave MAC into `Topic Device ID`.
