# SAARK BMS IoT Operations Runbook

## Local Commands (Local Broker Only)
- Start stack: `npm run up` (or `make up`)
- Stop stack: `npm run down` (or `make down`)
- Reset DB & volumes: `npm run reset` (or `make reset`)
- Run unit tests: `cd iot-stack; npm test`
- Run end-to-end health check: `npm run health`
- Scale IoT workers: `docker compose up -d --scale iot-worker=4`

## Key Environment Variables (`.env`)
| Variable | Default | Description |
|---|---|---|
| `FAILOVER_PROFILE` | `safe` | `safe` (TTL 15s, renew 4s, failover <=21s) or `fast` (TTL 7s, renew 2s, failover <=11s) |
| `MQTT_HOST` / `MQTT_PORT` | `emqx` / `1883` | Local EMQX for tests; `network.saark.in:1884` only after GATE A approval |
| `REDIS_URL` | `redis://redis:6379` | Redis 7 (Sentinel/managed HA in prod) |
| `DATABASE_URL` | `postgresql://...` | PostgreSQL 16 (`register_history` native range partitioned) |
| `GLOBAL_REQ_PER_SEC` | `200` | Worker outbound `MODBUS/REQ` token bucket cap |
| `FAST_POLL_GLOBAL_CAP` | `10` | Max concurrent viewer-driven fast-polled devices |
| `WS_THROTTLE_MS` | `250` | Socket.IO coalescing window (bypassed by write-through ACKs) |
| `JWT_SECRET` | (required in prod) | API fails fast on startup if missing in `NODE_ENV=production` |
| `CORS_ORIGINS` | `http://localhost:8085,...` | Allowed browser origins |

## Alert Thresholds (Prometheus `:9090`)
- `iot_mqtt_foreign_req_total > 0`: Rogue/legacy poller active on broker — halt polling for affected device.
- `iot_modbus_unmatched_res_total` rising: Check slaveId mismatch or bus noise.
- `iot_poll_results_total{status="timeout"}` spike across all devices: Suspect broker saturation or network drop.
- `nodejs_eventloop_lag_seconds > 0.05`: Shed viewer fast polling and scale `iot-worker`.
