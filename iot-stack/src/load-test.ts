import crypto from 'crypto';
import { io } from 'socket.io-client';

const API_URL = process.env.API_URL || 'http://localhost:3001';
const CLIENTS = Number(process.env.LOAD_CLIENTS || 20);
const DURATION_MS = Number(process.env.LOAD_DURATION_MS || 15000);
const TARGET_DEVICE = process.env.TARGET_DEVICE || 'WM_SIM_0001';

async function main() {
  console.log(
    `[LoadTest] Connecting ${CLIENTS} Socket.IO clients to ${API_URL} for ${DURATION_MS}ms...`,
  );

  const latencies: number[] = [];
  const sockets = Array.from({ length: CLIENTS }, (_, idx) => {
    const s = io(API_URL, { transports: ['websocket'] });
    s.on('connect', () => {
      const devNum = (idx % 10) + 1;
      const devId = `WM_SIM_${devNum.toString(16).toUpperCase().padStart(4, '0')}`;
      s.emit('subscribe:device', devId);
      if (idx === 0) s.emit('viewer:join', TARGET_DEVICE);
    });
    s.on('device:delta', (msg: any) => {
      if (msg.resEpochMs) {
        latencies.push(Math.max(0, Date.now() - Number(msg.resEpochMs)));
      }
    });
    return s;
  });

  // Test Idempotency-Key deduplication + write latency
  const idemKey = crypto.randomUUID();
  const t0 = Date.now();
  const [w1, w2] = await Promise.all([
    fetch(`${API_URL}/devices/${TARGET_DEVICE}/registers/251`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        'Idempotency-Key': idemKey,
      },
      body: JSON.stringify({ value: 320, verifyReadBack: true }),
    }).then((r) => r.json()),
    fetch(`${API_URL}/devices/${TARGET_DEVICE}/registers/251`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        'Idempotency-Key': idemKey,
      },
      body: JSON.stringify({ value: 320, verifyReadBack: true }),
    }).then((r) => r.json()),
  ]);
  const writeElapsedMs = Date.now() - t0;
  console.log(`[LoadTest] Write + Idempotency check (${writeElapsedMs}ms):`, { w1, w2 });

  await new Promise((r) => setTimeout(r, DURATION_MS));
  for (const s of sockets) s.disconnect();

  latencies.sort((a, b) => a - b);
  const p50 = latencies[Math.floor(latencies.length * 0.5)] ?? -1;
  const p95 = latencies[Math.floor(latencies.length * 0.95)] ?? -1;
  const p99 = latencies[Math.floor(latencies.length * 0.99)] ?? -1;

  console.log(
    `[LoadTest] Measured samples=${latencies.length} p50=${p50}ms p95=${p95}ms p99=${p99}ms`,
  );
}

main().catch((err) => {
  console.error('[LoadTest] FAILED:', err);
  process.exit(1);
});
