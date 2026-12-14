import http from 'http';
import crypto from 'crypto';
import express from 'express';
import Redis from 'ioredis';
import { Pool } from 'pg';
import { Server as SocketIOServer } from 'socket.io';
import { createAdapter } from '@socket.io/redis-adapter';
import {
  dbBatchWriteMs,
  registry,
  wsFanoutTotal,
  wsThrottledTotal,
} from './metrics';

const PORT = Number(process.env.PORT || 3000);
const REDIS_URL = process.env.REDIS_URL || 'redis://redis:6379';
const PG_URL =
  process.env.DATABASE_URL ||
  'postgresql://saark:saark_local@postgres:5432/saark_bms';
const WS_THROTTLE_MS = Number(process.env.WS_THROTTLE_MS || 250);

// Register classification per D13 & Addendum v4
function classifyRegister(addr: number): 'readonly' | 'control' | 'unverified_queue_disabled' | 'config' {
  if (addr === 150) return 'unverified_queue_disabled';
  if ((addr >= 28 && addr <= 39) || (addr >= 101 && addr <= 104) || addr === 378 || (addr >= 380 && addr <= 382)) {
    return 'readonly';
  }
  if (addr >= 151 && addr <= 228) {
    const offset = (addr - 151) % 10;
    return offset === 6 ? 'control' : 'readonly'; // +6 is RELAY_ON_OFF_CMD_{s}
  }
  if (addr >= 251 && addr <= 327) {
    const offset = (addr - 251) % 10;
    if (offset === 4) return 'control'; // SET_RELAY_CONTROL_MODE_{s}
    if (offset === 5) return 'unverified_queue_disabled'; // SET_SENSOR_TYPE_{s}
    if (offset >= 0 && offset <= 3 || offset === 6) return 'config';
  }
  if ((addr >= 336 && addr <= 348) || addr === 352 || (addr >= 375 && addr <= 377) || addr === 401 || addr === 402) {
    return 'control';
  }
  return 'config';
}

async function initSchema(pg: Pool) {
  await pg.query(`
    CREATE TABLE IF NOT EXISTS iot_devices (
      device_id TEXT PRIMARY KEY,
      slave_id INTEGER NOT NULL DEFAULT 1,
      baudrate INTEGER NOT NULL DEFAULT 9600,
      data_bits INTEGER NOT NULL DEFAULT 8,
      parity INTEGER NOT NULL DEFAULT 0,
      stop_bits INTEGER NOT NULL DEFAULT 1,
      fetching_interval_ms INTEGER NOT NULL DEFAULT 10000,
      data_address INTEGER NOT NULL DEFAULT 150,
      register_count INTEGER NOT NULL DEFAULT 79,
      auto_polling BOOLEAN NOT NULL DEFAULT true,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS device_register_state (
      device_id TEXT NOT NULL,
      address SMALLINT NOT NULL,
      value INTEGER NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (device_id, address)
    );
    CREATE TABLE IF NOT EXISTS register_history (
      ts TIMESTAMPTZ NOT NULL,
      device_id TEXT NOT NULL,
      address SMALLINT NOT NULL,
      value INTEGER NOT NULL
    ) PARTITION BY RANGE (ts);
    CREATE TABLE IF NOT EXISTS register_history_default
      PARTITION OF register_history DEFAULT;
    CREATE TABLE IF NOT EXISTS device_writes (
      correlation_id TEXT PRIMARY KEY,
      device_id TEXT NOT NULL,
      address SMALLINT NOT NULL,
      value INTEGER NOT NULL,
      status TEXT NOT NULL,
      user_id TEXT,
      user_role TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS pending_writes (
      device_id TEXT NOT NULL,
      address SMALLINT NOT NULL,
      value INTEGER NOT NULL,
      expires_at TIMESTAMPTZ NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (device_id, address)
    );
  `);
}

async function main() {
  const app = express();
  app.use(express.json({ limit: '256kb' }));

  const pg = new Pool({ connectionString: PG_URL });
  await initSchema(pg);

  const pubClient = new Redis(REDIS_URL, { maxRetriesPerRequest: 1 });
  const subClient = pubClient.duplicate();
  const deltaSub = pubClient.duplicate();
  const streamClient = pubClient.duplicate();
  const ackSub = pubClient.duplicate();

  let redisHealthy = false;
  pubClient.on('ready', () => {
    redisHealthy = true;
  });
  pubClient.on('error', () => {
    if (redisHealthy) {
      redisHealthy = false;
      io.emit('system:degraded', { reason: 'redis_unavailable', ts: Date.now() });
    }
  });

  const server = http.createServer(app);
  const io = new SocketIOServer(server, {
    cors: { origin: '*' },
    transports: ['websocket', 'polling'],
  });
  io.adapter(createAdapter(pubClient, subClient));

  io.on('connection', (socket) => {
    socket.on('subscribe:device', (deviceId: string) => {
      if (deviceId) socket.join(`device:${deviceId}`);
    });
    socket.on('unsubscribe:device', (deviceId: string) => {
      if (deviceId) socket.leave(`device:${deviceId}`);
    });
    socket.on('viewer:join', async (deviceId: string) => {
      if (!deviceId || !redisHealthy) return;
      await pubClient.zadd(`viewers:${deviceId}`, Date.now() + 30000, socket.id);
    });
    socket.on('viewer:heartbeat', async (deviceId: string) => {
      if (!deviceId || !redisHealthy) return;
      await pubClient.zremrangebyscore(`viewers:${deviceId}`, '-inf', Date.now());
      await pubClient.zadd(`viewers:${deviceId}`, Date.now() + 30000, socket.id);
    });
    socket.on('viewer:leave', async (deviceId: string) => {
      if (!deviceId || !redisHealthy) return;
      await pubClient.zrem(`viewers:${deviceId}`, socket.id);
    });
  });

  // Coalescing delta buffer (WS_THROTTLE_MS, bypassed for immediate writes)
  const pendingDeltas = new Map<string, any>();
  setInterval(() => {
    for (const [devId, payload] of pendingDeltas.entries()) {
      pendingDeltas.delete(devId);
      payload.apiEmitEpochMs = Date.now();
      io.to(`device:${devId}`).emit('device:delta', payload);
      wsFanoutTotal.inc();
    }
  }, WS_THROTTLE_MS);

  await deltaSub.subscribe('iot:delta');
  deltaSub.on('message', (_channel, raw) => {
    try {
      const payload = JSON.parse(raw);
      if (payload.immediate) {
        payload.apiEmitEpochMs = Date.now();
        io.to(`device:${payload.deviceId}`).emit('device:delta', payload);
        wsFanoutTotal.inc();
        return;
      }
      const existing = pendingDeltas.get(payload.deviceId);
      if (existing) {
        wsThrottledTotal.inc();
        existing.changed = { ...(existing.changed || {}), ...(payload.changed || {}) };
        existing.ts = payload.ts;
        existing.resEpochMs = payload.resEpochMs;
        existing.tankPct = payload.tankPct;
        existing.status = payload.status;
      } else {
        pendingDeltas.set(payload.deviceId, payload);
      }
    } catch {}
  });

  // Async batched Redis Stream -> PostgreSQL history + device_register_state writer
  const STREAM_KEY = 'iot:history';
  const GROUP = 'db-writers';
  const CONSUMER = `writer_${process.pid}`;
  try {
    await streamClient.xgroup('CREATE', STREAM_KEY, GROUP, '$', 'MKSTREAM');
  } catch {}

  let draining = false;
  setInterval(async () => {
    if (draining || !redisHealthy) return;
    draining = true;
    try {
      const res = await (streamClient as any).xreadgroup(
        'GROUP',
        GROUP,
        CONSUMER,
        'COUNT',
        500,
        'STREAMS',
        STREAM_KEY,
        '>',
      );
      if (!res || res.length === 0) return;
      const entries = res[0][1] as Array<[string, string[]]>;
      if (!entries || entries.length === 0) return;

      const t0 = process.hrtime.bigint();
      const histValues: any[] = [];
      const histPlaceholders: string[] = [];
      const latestMap = new Map<string, { deviceId: string; addr: number; val: number; ts: Date }>();
      const ackIds: string[] = [];
      let p = 1;

      for (const [id, fields] of entries) {
        ackIds.push(id);
        const obj: Record<string, string> = {};
        for (let i = 0; i < fields.length; i += 2) {
          obj[fields[i]] = fields[i + 1];
        }
        const ts = new Date(Number(obj.ts || Date.now()));
        const changed = JSON.parse(obj.changed || '{}') as Record<string, number>;
        for (const [addrStr, val] of Object.entries(changed)) {
          const addr = Number(addrStr);
          histPlaceholders.push(`($${p++}, $${p++}, $${p++}, $${p++})`);
          histValues.push(ts, obj.deviceId, addr, Number(val));
          latestMap.set(`${obj.deviceId}:${addr}`, {
            deviceId: obj.deviceId,
            addr,
            val: Number(val),
            ts,
          });
        }
      }

      if (histPlaceholders.length > 0) {
        await pg.query(
          `INSERT INTO register_history (ts, device_id, address, value) VALUES ${histPlaceholders.join(',')}`,
          histValues,
        );
      }
      if (latestMap.size > 0) {
        const upVals: any[] = [];
        const upPh: string[] = [];
        let u = 1;
        for (const item of latestMap.values()) {
          upPh.push(`($${u++}, $${u++}, $${u++}, $${u++})`);
          upVals.push(item.deviceId, item.addr, item.val, item.ts);
        }
        await pg.query(
          `INSERT INTO device_register_state (device_id, address, value, updated_at)
           VALUES ${upPh.join(',')}
           ON CONFLICT (device_id, address)
           DO UPDATE SET value = EXCLUDED.value, updated_at = EXCLUDED.updated_at`,
          upVals,
        );
      }

      await streamClient.xack(STREAM_KEY, GROUP, ...ackIds);
      dbBatchWriteMs.observe(Number(process.hrtime.bigint() - t0) / 1e6);
    } catch {} finally {
      draining = false;
    }
  }, 250);

  app.get('/health', async (_req, res) => {
    res.json({ ok: true, service: 'saark-iot-api', redisHealthy });
  });

  app.get('/devices', async (_req, res) => {
    const { rows } = await pg.query('SELECT * FROM iot_devices ORDER BY device_id ASC');
    res.json(rows);
  });

  app.get('/devices/:id/registers', async (req, res) => {
    const deviceId = req.params.id;
    if (redisHealthy) {
      const raw = await pubClient.hgetall(`dev:reg:${deviceId}`);
      const meta = await pubClient.hgetall(`dev:meta:${deviceId}`);
      res.json({ deviceId, stale: false, status: meta.status || 'unknown', registers: raw });
      return;
    }
    const { rows } = await pg.query(
      'SELECT address, value FROM device_register_state WHERE device_id = $1',
      [deviceId],
    );
    const registers: Record<string, number> = {};
    for (const r of rows) registers[String(r.address)] = r.value;
    res.json({ deviceId, stale: true, status: 'degraded', registers });
  });

  app.patch('/devices/:id/registers/:address', async (req, res) => {
    const deviceId = req.params.id;
    const address = Number(req.params.address);
    const value = Number(req.body?.value);
    const verifyReadBack = Boolean(req.body?.verifyReadBack);
    const idempotencyKey = req.header('Idempotency-Key');

    if (!Number.isInteger(address) || address < 0 || address >= 1000) {
      res.status(400).json({ message: 'Address must be 0..999' });
      return;
    }
    if (!Number.isInteger(value) || value < 0 || value > 65535) {
      res.status(400).json({ message: 'Value must be 0..65535' });
      return;
    }

    const regClass = classifyRegister(address);
    if (regClass === 'readonly') {
      res.status(403).json({ message: `Register ${address} is read-only` });
      return;
    }

    if (!redisHealthy) {
      res.status(503).json({ message: 'Redis unavailable; writes paused for safety' });
      return;
    }

    const ownerWorker = await pubClient.get(`lock:poller:${deviceId}`);
    const meta = await pubClient.hgetall(`dev:meta:${deviceId}`);
    const isOffline = !ownerWorker || meta.status === 'offline';

    if (isOffline) {
      if (regClass === 'config') {
        await pg.query(
          `INSERT INTO pending_writes (device_id, address, value, expires_at, updated_at)
           VALUES ($1, $2, $3, NOW() + INTERVAL '24 hours', NOW())
           ON CONFLICT (device_id, address) DO UPDATE SET value = EXCLUDED.value, expires_at = EXCLUDED.expires_at, updated_at = NOW()`,
          [deviceId, address, value],
        );
        res.status(202).json({ queuedOffline: true, deviceId, address, value });
        return;
      }
      res.status(409).json({
        message: `Device ${deviceId} is offline; control/unverified register ${address} (${regClass}) rejected`,
      });
      return;
    }

    const correlationId = crypto.randomUUID();
    if (idempotencyKey) {
      const locked = await pubClient.set(
        `idem:${deviceId}:${idempotencyKey}`,
        correlationId,
        'PX',
        60000,
        'NX',
      );
      if (locked !== 'OK') {
        const existingCorr = await pubClient.get(`idem:${deviceId}:${idempotencyKey}`);
        if (existingCorr) {
          const st = await pubClient.hgetall(`cmd:status:${existingCorr}`);
          res.status(200).json({ deduplicated: true, correlationId: existingCorr, ...st });
          return;
        }
      }
    }

    await pubClient.hset(`cmd:status:${correlationId}`, 'status', 'queued', 'deviceId', deviceId);
    await pubClient.expire(`cmd:status:${correlationId}`, 300);
    await pg.query(
      `INSERT INTO device_writes (correlation_id, device_id, address, value, status) VALUES ($1, $2, $3, $4, 'queued')`,
      [correlationId, deviceId, address, value],
    );

    const ackPromise = new Promise<any>((resolve) => {
      const ch = `cmd:ack:${correlationId}`;
      const timer = setTimeout(() => {
        ackSub.unsubscribe(ch).catch(() => {});
        resolve({ timeout: true, correlationId, status: 'unknown' });
      }, 7000);

      const handler = (channel: string, msg: string) => {
        if (channel !== ch) return;
        const parsed = JSON.parse(msg);
        if (parsed.status === 'sent') return; // wait for terminal acked/unknown/failed
        clearTimeout(timer);
        ackSub.removeListener('message', handler);
        ackSub.unsubscribe(ch).catch(() => {});
        resolve(parsed);
      };
      ackSub.subscribe(ch).then(() => ackSub.on('message', handler));
    });

    await pubClient.rpush(
      `cmd:worker:${ownerWorker}`,
      JSON.stringify({
        correlationId,
        deviceId,
        address,
        value,
        verifyReadBack,
        expiresAtMs: Date.now() + 15000,
      }),
    );

    const result = await ackPromise;
    await pg.query(
      `UPDATE device_writes SET status = $2, updated_at = NOW() WHERE correlation_id = $1`,
      [correlationId, result.status || 'unknown'],
    );
    if (result.timeout) {
      res.status(202).json(result);
      return;
    }
    res.json(result);
  });

  app.get('/writes/:correlationId', async (req, res) => {
    const cid = req.params.correlationId;
    if (redisHealthy) {
      const st = await pubClient.hgetall(`cmd:status:${cid}`);
      if (st && st.status) {
        res.json({ correlationId: cid, ...st });
        return;
      }
    }
    const { rows } = await pg.query('SELECT * FROM device_writes WHERE correlation_id = $1', [cid]);
    if (rows.length === 0) {
      res.status(404).json({ message: 'Write correlationId not found' });
      return;
    }
    res.json(rows[0]);
  });

  app.get('/metrics', async (_req, res) => {
    res.setHeader('Content-Type', registry.contentType);
    res.end(await registry.metrics());
  });

  server.listen(PORT, () => {
    console.log(`[API] Listening on :${PORT} (REST + Socket.IO + /metrics)`);
  });
}

main().catch((err) => {
  console.error('[API] Fatal:', err);
  process.exit(1);
});
