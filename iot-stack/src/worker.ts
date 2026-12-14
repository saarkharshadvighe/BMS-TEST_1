import http from 'http';
import crypto from 'crypto';
import mqtt, { MqttClient } from 'mqtt';
import Redis from 'ioredis';
import { Pool } from 'pg';
import {
  buildModbusRtuReadBytes,
  buildModbusRtuWriteSingleBytes,
  computeRs485WireTimeMs,
  decodeModbusRtuResponse,
  matchModbusResponse,
} from './modbus-raw';
import {
  modbusQueueDepth,
  modbusQueueWaitMs,
  modbusRttMs,
  modbusUnmatchedResTotal,
  mqttForeignReqTotal,
  mqttMessagesTotal,
  mqttPublishErrorsTotal,
  mqttReconnectsTotal,
  ownershipChangesTotal,
  pollResultsTotal,
  registry,
} from './metrics';

const WORKER_ID =
  process.env.WORKER_ID || `w_${crypto.randomBytes(4).toString('hex')}`;
const MQTT_HOST = process.env.MQTT_HOST || 'emqx';
const MQTT_PORT = Number(process.env.MQTT_PORT || 1883);
const MQTT_USERNAME = process.env.MQTT_USERNAME || undefined;
const MQTT_PASSWORD = process.env.MQTT_PASSWORD || undefined;
const MQTT_TLS = process.env.MQTT_TLS === 'true';
const REDIS_URL = process.env.REDIS_URL || 'redis://redis:6379';
const PG_URL =
  process.env.DATABASE_URL ||
  'postgresql://saark:saark_local@postgres:5432/saark_bms';
const METRICS_PORT = Number(process.env.METRICS_PORT || 9101);

const PROFILE = (process.env.FAILOVER_PROFILE || 'safe').toLowerCase();
const LEASE_TTL_MS = Number(
  process.env.LEASE_TTL_MS || (PROFILE === 'fast' ? 7000 : 15000),
);
const RENEW_INTERVAL_MS = Number(
  process.env.RENEW_INTERVAL_MS || (PROFILE === 'fast' ? 2000 : 4000),
);
const SAFETY_MARGIN_MS = Number(
  process.env.SAFETY_MARGIN_MS || (PROFILE === 'fast' ? 4000 : 6000),
);
const QUIET_PERIOD_MS = Number(
  process.env.QUIET_PERIOD_MS || (PROFILE === 'fast' ? 4000 : 6000),
);
const POLL_TIMEOUT_MS = Number(
  process.env.POLL_TIMEOUT_MS || (PROFILE === 'fast' ? 2000 : 2500),
);
const WRITE_TIMEOUT_MS = Number(
  process.env.WRITE_TIMEOUT_MS || (PROFILE === 'fast' ? 3000 : 5000),
);
const GLOBAL_REQ_PER_SEC = Number(process.env.GLOBAL_REQ_PER_SEC || 200);
const FAST_POLL_GLOBAL_CAP = Number(process.env.FAST_POLL_GLOBAL_CAP || 10);
const WRITE_QUEUE_CAP = Number(process.env.WRITE_QUEUE_CAP || 16);
const ENABLE_FOREIGN_REQ_DIAG = process.env.ENABLE_FOREIGN_REQ_DIAG === 'true';

interface DeviceConfig {
  deviceId: string;
  slaveId: number;
  baudrate: number;
  dataBits: number;
  parity: number;
  stopBits: number;
  fetchingIntervalMs: number;
  dataAddress: number;
  registerCount: number;
  autoPolling: boolean;
}

interface PendingTx {
  fc: 3 | 6;
  slaveId: number;
  startAddr: number;
  qtyOrVal: number;
  sentAtNs: bigint;
  timer: NodeJS.Timeout;
  resolve: (res: { registers?: number[]; writeValue?: number; resAtNs: bigint }) => void;
  reject: (err: Error) => void;
}

interface WriteJob {
  correlationId: string;
  address: number;
  value: number;
  verifyReadBack: boolean;
  expiresAtMs: number;
  enqueuedAtNs: bigint;
}

interface OwnedDevice {
  cfg: DeviceConfig;
  localValidUntilNs: bigint;
  quietUntilNs: bigint;
  inFlight: PendingTx | null;
  writeQueue: WriteJob[];
  consecutiveTimeouts: number;
  backoffMultiplier: number;
  status: 'online' | 'offline';
  pollTimer: NodeJS.Timeout | null;
  bankSliceCursor: number; // 0..9 for 100-reg slices (0..999)
  interleaveTick: number;
  lastRegs: Map<number, number>;
  lastSeenMs: number;
}

const RENEW_LUA = `
local cur = redis.call("GET", KEYS[1])
if cur == ARGV[1] then
  return redis.call("PEXPIRE", KEYS[1], ARGV[2])
end
return 0
`;

const RELEASE_LUA = `
local cur = redis.call("GET", KEYS[1])
if cur == ARGV[1] then
  return redis.call("DEL", KEYS[1])
end
return 0
`;

async function main() {
  const redis = new Redis(REDIS_URL, {
    maxRetriesPerRequest: 1,
    enableReadyCheck: true,
  });
  const cmdRedis = redis.duplicate();
  let redisHealthy = false;
  redis.on('ready', () => {
    redisHealthy = true;
  });
  redis.on('error', () => {
    redisHealthy = false;
  });
  redis.on('close', () => {
    redisHealthy = false;
  });

  const pg = new Pool({ connectionString: PG_URL });

  const protocol = MQTT_TLS ? 'mqtts' : 'mqtt';
  const mqttClient: MqttClient = mqtt.connect(`${protocol}://${MQTT_HOST}:${MQTT_PORT}`, {
    clientId: `saark_worker_${WORKER_ID}`,
    protocolVersion: 4,
    clean: true,
    reconnectPeriod: 3000,
    resubscribe: true,
    queueQoSZero: false,
    username: MQTT_USERNAME,
    password: MQTT_PASSWORD,
  });

  mqttClient.on('reconnect', () => mqttReconnectsTotal.inc());
  mqttClient.on('connect', () => {
    if (ENABLE_FOREIGN_REQ_DIAG) {
      mqttClient.subscribe('+/MODBUS/REQ/#', { qos: 0 });
    }
  });

  const owned = new Map<string, OwnedDevice>();
  // Bounded echo suppression map: key -> expiryMs (max 500 entries)
  const recentSentReqKeys = new Map<string, number>();

  // Global REQ/s token bucket
  let tokens = GLOBAL_REQ_PER_SEC;
  let lastRefillMs = Date.now();
  function takeToken(): boolean {
    const now = Date.now();
    const elapsedSec = (now - lastRefillMs) / 1000;
    if (elapsedSec > 0) {
      tokens = Math.min(GLOBAL_REQ_PER_SEC, tokens + elapsedSec * GLOBAL_REQ_PER_SEC);
      lastRefillMs = now;
    }
    if (tokens < 1) return false;
    tokens -= 1;
    return true;
  }

  function recordSentEcho(topic: string, frame: Buffer) {
    const key = `${topic}|${frame.toString('hex')}`;
    if (recentSentReqKeys.size >= 500) {
      const oldest = recentSentReqKeys.keys().next().value;
      if (oldest) recentSentReqKeys.delete(oldest);
    }
    recentSentReqKeys.set(key, Date.now() + 30000);
  }

  function totalQueueDepth(): number {
    let sum = 0;
    for (const d of owned.values()) {
      sum += d.writeQueue.length + (d.inFlight ? 1 : 0);
    }
    return sum;
  }

  function hasValidLocalLease(d: OwnedDevice): boolean {
    if (!redisHealthy || !mqttClient.connected) return false;
    const nowNs = process.hrtime.bigint();
    return nowNs < d.localValidUntilNs && nowNs >= d.quietUntilNs;
  }

  function reqTopic(cfg: DeviceConfig): string {
    return `${cfg.deviceId}/MODBUS/REQ/${cfg.slaveId}/${cfg.baudrate}/${cfg.dataBits}/${cfg.parity}/${cfg.stopBits}`;
  }

  async function publishChanges(
    d: OwnedDevice,
    startAddr: number,
    registers: number[],
    resAtNs: bigint,
    immediate: boolean,
  ) {
    if (!redisHealthy) return;
    const changed: Record<string, number> = {};
    const hsetArgs: (string | number)[] = [];
    for (let i = 0; i < registers.length; i++) {
      const addr = startAddr + i;
      const val = registers[i];
      if (d.lastRegs.get(addr) !== val || immediate) {
        d.lastRegs.set(addr, val);
        changed[String(addr)] = val;
        hsetArgs.push(String(addr), val);
      }
    }
    const resTsMs = Date.now();
    d.lastSeenMs = resTsMs;
    d.status = 'online';

    await redis.hset(
      `dev:meta:${d.cfg.deviceId}`,
      'status',
      'online',
      'lastSeenMs',
      String(resTsMs),
      'ownerWorker',
      WORKER_ID,
    );

    if (hsetArgs.length > 0) {
      await redis.hset(`dev:reg:${d.cfg.deviceId}`, ...hsetArgs);
      await redis.xadd(
        'iot:history',
        'MAXLEN',
        '~',
        '100000',
        '*',
        'deviceId',
        d.cfg.deviceId,
        'ts',
        String(resTsMs),
        'changed',
        JSON.stringify(changed),
      );
    }

    await redis.publish(
      'iot:delta',
      JSON.stringify({
        deviceId: d.cfg.deviceId,
        ts: resTsMs,
        resEpochMs: resTsMs,
        resAtNs: resAtNs.toString(),
        immediate,
        status: 'online',
        changed,
        tankPct: d.lastRegs.get(156) ?? 0,
      }),
    );
  }

  async function runSingleRead(
    d: OwnedDevice,
    startAddr: number,
    qty: number,
    immediate = false,
  ): Promise<boolean> {
    if (d.inFlight || !hasValidLocalLease(d) || !takeToken()) {
      pollResultsTotal.inc({ status: 'skipped_inflight' });
      return false;
    }

    const frame = buildModbusRtuReadBytes(d.cfg.slaveId, 3, startAddr, qty);
    const topic = reqTopic(d.cfg);
    recordSentEcho(topic, frame);
    const sentAtNs = process.hrtime.bigint();

    return new Promise<boolean>((resolve) => {
      const timer = setTimeout(async () => {
        if (d.inFlight?.timer === timer) {
          d.inFlight = null;
          d.consecutiveTimeouts += 1;
          if (d.consecutiveTimeouts >= 3) {
            d.backoffMultiplier = Math.min(8, d.backoffMultiplier * 2);
            if (d.status !== 'offline') {
              d.status = 'offline';
              if (redisHealthy) {
                await redis
                  .hset(`dev:meta:${d.cfg.deviceId}`, 'status', 'offline')
                  .catch(() => {});
                await redis
                  .publish(
                    'iot:delta',
                    JSON.stringify({
                      deviceId: d.cfg.deviceId,
                      ts: Date.now(),
                      status: 'offline',
                      changed: {},
                    }),
                  )
                  .catch(() => {});
              }
            }
          }
          pollResultsTotal.inc({ status: 'timeout' });
        }
        modbusQueueDepth.set(totalQueueDepth());
        resolve(false);
      }, POLL_TIMEOUT_MS);

      d.inFlight = {
        fc: 3,
        slaveId: d.cfg.slaveId,
        startAddr,
        qtyOrVal: qty,
        sentAtNs,
        timer,
        resolve: async ({ registers, resAtNs }) => {
          d.consecutiveTimeouts = 0;
          d.backoffMultiplier = 1;
          pollResultsTotal.inc({ status: 'ok' });
          if (registers) {
            await publishChanges(d, startAddr, registers, resAtNs, immediate);
          }
          resolve(true);
        },
        reject: () => {
          pollResultsTotal.inc({ status: 'err' });
          resolve(false);
        },
      };
      modbusQueueDepth.set(totalQueueDepth());

      mqttMessagesTotal.inc({ direction: 'out', type: 'REQ' });
      mqttClient.publish(topic, frame, { qos: 0 }, (err) => {
        if (err && d.inFlight?.timer === timer) {
          clearTimeout(timer);
          d.inFlight = null;
          mqttPublishErrorsTotal.inc();
          pollResultsTotal.inc({ status: 'err' });
          resolve(false);
        }
      });
    });
  }

  async function processWriteQueue(d: OwnedDevice) {
    while (d.writeQueue.length > 0 && !d.inFlight) {
      const job = d.writeQueue.shift()!;
      modbusQueueDepth.set(totalQueueDepth());
      if (Date.now() > job.expiresAtMs) {
        await publishWriteAck(job.correlationId, d.cfg.deviceId, 'expired');
        continue;
      }
      if (!hasValidLocalLease(d)) {
        await publishWriteAck(job.correlationId, d.cfg.deviceId, 'failed', 'Lease unavailable');
        continue;
      }

      const waitMs = Number(process.hrtime.bigint() - job.enqueuedAtNs) / 1e6;
      modbusQueueWaitMs.observe(waitMs);

      const frame = buildModbusRtuWriteSingleBytes(
        d.cfg.slaveId,
        job.address,
        job.value,
      );
      const topic = reqTopic(d.cfg);
      recordSentEcho(topic, frame);
      const sentAtNs = process.hrtime.bigint();

      await publishWriteAck(job.correlationId, d.cfg.deviceId, 'sent');

      const outcome = await new Promise<'acked' | 'unknown' | 'failed'>((resolve) => {
        const timer = setTimeout(() => {
          if (d.inFlight?.timer === timer) {
            d.inFlight = null;
          }
          modbusQueueDepth.set(totalQueueDepth());
          resolve('unknown');
        }, WRITE_TIMEOUT_MS);

        d.inFlight = {
          fc: 6,
          slaveId: d.cfg.slaveId,
          startAddr: job.address,
          qtyOrVal: job.value,
          sentAtNs,
          timer,
          resolve: async ({ resAtNs }) => {
            await publishChanges(d, job.address, [job.value], resAtNs, true);
            resolve('acked');
          },
          reject: () => resolve('failed'),
        };
        modbusQueueDepth.set(totalQueueDepth());

        mqttMessagesTotal.inc({ direction: 'out', type: 'REQ' });
        mqttClient.publish(topic, frame, { qos: 1 }, (err) => {
          if (err && d.inFlight?.timer === timer) {
            clearTimeout(timer);
            d.inFlight = null;
            mqttPublishErrorsTotal.inc();
            resolve('failed');
          }
        });
      });

      let finalStatus: string = outcome;
      // Never auto-retry FC06 on 'unknown': run 1 FC03 read-back instead
      if (outcome === 'unknown' || (outcome === 'acked' && job.verifyReadBack)) {
        const ok = await runSingleRead(d, job.address, 1, true);
        if (ok && d.lastRegs.get(job.address) === job.value) {
          finalStatus = 'acked';
        }
      }
      await publishWriteAck(job.correlationId, d.cfg.deviceId, finalStatus);
    }
  }

  async function publishWriteAck(
    correlationId: string,
    deviceId: string,
    status: string,
    error?: string,
  ) {
    if (!redisHealthy) return;
    await redis.hset(`cmd:status:${correlationId}`, 'status', status, 'updatedAt', String(Date.now()));
    await redis.expire(`cmd:status:${correlationId}`, 300);
    await redis.publish(
      `cmd:ack:${correlationId}`,
      JSON.stringify({ correlationId, deviceId, status, error, ts: Date.now() }),
    );
  }

  async function hasActiveViewers(deviceId: string): Promise<boolean> {
    if (!redisHealthy) return false;
    try {
      const count = await redis.zcard(`viewers:${deviceId}`);
      if (count <= 0) return false;
      const activeTotal = await redis.zcard('fast_poll:active');
      if (activeTotal < FAST_POLL_GLOBAL_CAP) {
        await redis.zadd('fast_poll:active', Date.now(), deviceId);
        return true;
      }
      const rank = await redis.zrank('fast_poll:active', deviceId);
      return rank !== null && rank < FAST_POLL_GLOBAL_CAP;
    } catch {
      return false;
    }
  }

  function schedulePollLoop(d: OwnedDevice) {
    if (d.pollTimer) clearTimeout(d.pollTimer);
    const run = async () => {
      if (d.writeQueue.length > 0) {
        await processWriteQueue(d);
      } else if (d.cfg.autoPolling) {
        const viewing = await hasActiveViewers(d.cfg.deviceId);
        if (viewing && d.interleaveTick % 2 === 1) {
          // Interleave 100-register bank slice (0..999) 1:1 with hot poll
          const sliceStart = d.bankSliceCursor * 100;
          await runSingleRead(d, sliceStart, 100, false);
          d.bankSliceCursor = (d.bankSliceCursor + 1) % 10;
        } else {
          await runSingleRead(d, d.cfg.dataAddress, d.cfg.registerCount, false);
        }
        d.interleaveTick += 1;
      }

      if (!owned.has(d.cfg.deviceId)) return;
      const wireFloor = Math.ceil(
        computeRs485WireTimeMs(
          8,
          3 + d.cfg.registerCount * 2 + 2,
          d.cfg.baudrate,
          d.cfg.dataBits,
          d.cfg.parity,
          d.cfg.stopBits,
        ) + 50,
      );
      const viewing = await hasActiveViewers(d.cfg.deviceId);
      const baseInterval = viewing
        ? Math.max(500, wireFloor)
        : Math.max(wireFloor, d.cfg.fetchingIntervalMs);
      const delay = Math.min(60000, baseInterval * d.backoffMultiplier);
      d.pollTimer = setTimeout(run, delay);
    };
    const jitter = Math.floor(Math.random() * Math.min(500, d.cfg.fetchingIntervalMs));
    d.pollTimer = setTimeout(run, jitter);
  }

  mqttClient.on('message', (topic, buf) => {
    const resAtNs = process.hrtime.bigint();
    const parts = topic.split('/');
    const modbusIdx = parts.indexOf('MODBUS');
    if (modbusIdx < 1) return;
    const deviceId = parts[modbusIdx - 1];
    const kind = parts[modbusIdx + 1];
    const topicSlave = Number(parts[modbusIdx + 2] || 0);

    if (kind === 'REQ') {
      const echoKey = `${topic}|${buf.toString('hex')}`;
      const exp = recentSentReqKeys.get(echoKey);
      if (exp && exp > Date.now()) {
        recentSentReqKeys.delete(echoKey);
        return;
      }
      mqttForeignReqTotal.inc();
      console.warn(`[Worker ${WORKER_ID}] Foreign MODBUS/REQ detected on ${topic}`);
      return;
    }

    mqttMessagesTotal.inc({ direction: 'in', type: 'RES' });
    if (kind !== 'RES') return;

    const d = owned.get(deviceId);
    if (!d || !d.inFlight) {
      modbusUnmatchedResTotal.inc();
      return;
    }

    const decoded = decodeModbusRtuResponse(buf);
    const tx = d.inFlight;
    const expectedWireAddr = tx.fc === 6 ? tx.startAddr : undefined;
    if (
      !matchModbusResponse(topicSlave, decoded, {
        slaveId: tx.slaveId,
        functionCode: tx.fc,
        quantityOrValue: tx.qtyOrVal,
        expectedWriteAddress: expectedWireAddr,
      })
    ) {
      modbusUnmatchedResTotal.inc();
      return;
    }

    clearTimeout(tx.timer);
    d.inFlight = null;
    modbusQueueDepth.set(totalQueueDepth());
    const rttMs = Number(resAtNs - tx.sentAtNs) / 1e6;
    modbusRttMs.observe(rttMs);

    tx.resolve({
      registers: decoded.registers,
      writeValue: decoded.writeValue,
      resAtNs,
    });
  });

  // Command consumer for FC06 writes routed from API
  async function consumeCommands() {
    while (true) {
      if (!redisHealthy) {
        await new Promise((r) => setTimeout(r, 500));
        continue;
      }
      try {
        const res = await cmdRedis.blpop(`cmd:worker:${WORKER_ID}`, 2);
        if (!res) continue;
        const job = JSON.parse(res[1]) as WriteJob & { deviceId: string };
        const d = owned.get(job.deviceId);
        if (!d) {
          await publishWriteAck(job.correlationId, job.deviceId, 'failed', 'Worker no longer owns device');
          continue;
        }
        if (d.writeQueue.length >= WRITE_QUEUE_CAP) {
          await publishWriteAck(job.correlationId, job.deviceId, 'failed', 'Per-device write queue full');
          continue;
        }
        d.writeQueue.push({
          ...job,
          enqueuedAtNs: process.hrtime.bigint(),
        });
        modbusQueueDepth.set(totalQueueDepth());
        if (!d.inFlight) {
          processWriteQueue(d).catch(() => {});
        }
      } catch {
        await new Promise((r) => setTimeout(r, 500));
      }
    }
  }
  consumeCommands().catch(() => {});

  // Periodic device discovery, rebalance & Redis lease renewal
  async function syncOwnership() {
    if (!redisHealthy) return;
    try {
      await redis.set(`worker:alive:${WORKER_ID}`, '1', 'PX', LEASE_TTL_MS);
      const workerKeys = await redis.keys('worker:alive:*');
      const activeWorkers = Math.max(1, workerKeys.length);

      const { rows } = await pg.query(`
        SELECT device_id, slave_id, baudrate, data_bits, parity, stop_bits,
               fetching_interval_ms, data_address, register_count, auto_polling
        FROM iot_devices
      `);
      const targetMax = Math.ceil(rows.length / activeWorkers);

      // Graceful release if overloaded compared to targetMax
      if (owned.size > targetMax) {
        for (const [devId, d] of owned.entries()) {
          if (owned.size <= targetMax) break;
          if (!d.inFlight && d.writeQueue.length === 0) {
            if (d.pollTimer) clearTimeout(d.pollTimer);
            mqttClient.unsubscribe(`${devId}/MODBUS/RES/#`);
            await redis.eval(RELEASE_LUA, 1, `lock:poller:${devId}`, WORKER_ID);
            ownershipChangesTotal.inc({ event: 'release' });
            owned.delete(devId);
          }
        }
      }

      for (const r of rows) {
        const cfg: DeviceConfig = {
          deviceId: r.device_id,
          slaveId: r.slave_id,
          baudrate: r.baudrate,
          dataBits: r.data_bits,
          parity: r.parity,
          stopBits: r.stop_bits,
          fetchingIntervalMs: r.fetching_interval_ms,
          dataAddress: r.data_address,
          registerCount: r.register_count,
          autoPolling: r.auto_polling,
        };
        const lockKey = `lock:poller:${cfg.deviceId}`;
        const existing = owned.get(cfg.deviceId);
        const sentNs = process.hrtime.bigint();

        if (existing) {
          existing.cfg = cfg;
          const ok = await redis.eval(RENEW_LUA, 1, lockKey, WORKER_ID, LEASE_TTL_MS);
          if (ok === 1) {
            existing.localValidUntilNs =
              sentNs + BigInt(LEASE_TTL_MS - SAFETY_MARGIN_MS) * 1_000_000n;
          } else {
            ownershipChangesTotal.inc({ event: 'renew_fail' });
            if (existing.pollTimer) clearTimeout(existing.pollTimer);
            mqttClient.unsubscribe(`${cfg.deviceId}/MODBUS/RES/#`);
            owned.delete(cfg.deviceId);
          }
        } else if (owned.size < targetMax) {
          const acquired = await redis.set(
            lockKey,
            WORKER_ID,
            'PX',
            LEASE_TTL_MS,
            'NX',
          );
          if (acquired === 'OK') {
            ownershipChangesTotal.inc({ event: 'acquire' });
            const d: OwnedDevice = {
              cfg,
              localValidUntilNs:
                sentNs + BigInt(LEASE_TTL_MS - SAFETY_MARGIN_MS) * 1_000_000n,
              quietUntilNs: sentNs + BigInt(QUIET_PERIOD_MS) * 1_000_000n,
              inFlight: null,
              writeQueue: [],
              consecutiveTimeouts: 0,
              backoffMultiplier: 1,
              status: 'offline',
              pollTimer: null,
              bankSliceCursor: 0,
              interleaveTick: 0,
              lastRegs: new Map(),
              lastSeenMs: 0,
            };
            owned.set(cfg.deviceId, d);
            mqttClient.subscribe(`${cfg.deviceId}/MODBUS/RES/#`, { qos: 0 });
            schedulePollLoop(d);
          }
        }
      }
    } catch {
      // Safe: if PG or Redis errors, renew fails and localValidUntil expires
    }
  }

  const syncTimer = setInterval(syncOwnership, RENEW_INTERVAL_MS);
  setTimeout(syncOwnership, 300);

  const server = http.createServer(async (req, res) => {
    if (req.url === '/metrics') {
      res.setHeader('Content-Type', registry.contentType);
      res.end(await registry.metrics());
      return;
    }
    if (req.url === '/health') {
      res.setHeader('Content-Type', 'application/json');
      res.end(
        JSON.stringify({
          ok: redisHealthy && mqttClient.connected,
          workerId: WORKER_ID,
          profile: PROFILE,
          ownedDevices: owned.size,
          mqttConnected: mqttClient.connected,
          redisHealthy,
        }),
      );
      return;
    }
    res.statusCode = 404;
    res.end('Not found');
  });
  server.listen(METRICS_PORT, () => {
    console.log(`[Worker ${WORKER_ID}] profile=${PROFILE} metrics=:${METRICS_PORT}`);
  });

  async function shutdown() {
    clearInterval(syncTimer);
    for (const d of owned.values()) {
      if (d.pollTimer) clearTimeout(d.pollTimer);
      try {
        await redis.eval(RELEASE_LUA, 1, `lock:poller:${d.cfg.deviceId}`, WORKER_ID);
        ownershipChangesTotal.inc({ event: 'release' });
      } catch {}
    }
    mqttClient.end(true);
    redis.disconnect();
    cmdRedis.disconnect();
    await pg.end();
    server.close();
    process.exit(0);
  }

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((err) => {
  console.error('[Worker] Fatal:', err);
  process.exit(1);
});
