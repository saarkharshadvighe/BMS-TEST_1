import { io } from 'socket.io-client';

const API_URL = process.env.API_URL || 'http://localhost:3001';
const WORKER_METRICS_URL =
  process.env.WORKER_METRICS_URL || 'http://localhost:9101/metrics';
const TARGET_DEVICE = process.env.TARGET_DEVICE || 'WM_SIM_0001';
const SAMPLES = Number(process.env.SAMPLES || 5);

async function main() {
  console.log(`[HealthCheck] Connecting Socket.IO to ${API_URL} for ${TARGET_DEVICE}...`);
  const socket = io(API_URL, { transports: ['websocket'] });

  const latenciesMs: number[] = [];

  await new Promise<void>((resolve, reject) => {
    const timeout = setTimeout(() => {
      reject(new Error('Timed out waiting for end-to-end device:delta events'));
    }, 30000);

    socket.on('connect', () => {
      socket.emit('subscribe:device', TARGET_DEVICE);
    });

    socket.on('device:delta', (msg: any) => {
      const recvMs = Date.now();
      const resMs = Number(msg.resEpochMs || recvMs);
      const e2eMs = Math.max(0, recvMs - resMs);
      latenciesMs.push(e2eMs);
      console.log(
        `  Sample ${latenciesMs.length}/${SAMPLES}: device=${msg.deviceId} tankPct=${msg.tankPct}% changedKeys=${Object.keys(msg.changed || {}).length} res_to_ui_ms=${e2eMs}`,
      );
      if (latenciesMs.length >= SAMPLES) {
        clearTimeout(timeout);
        resolve();
      }
    });
  });

  socket.disconnect();

  const sorted = [...latenciesMs].sort((a, b) => a - b);
  const p50 = sorted[Math.floor(sorted.length * 0.5)];
  const p95 = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))];
  console.log(
    `\n[HealthCheck] Measured RES -> Redis -> Socket.IO latency (ms): min=${sorted[0]} p50=${p50} p95=${p95} max=${sorted[sorted.length - 1]}`,
  );

  const apiMetrics = await fetch(`${API_URL}/metrics`).then((r) => r.text());
  const workerMetrics = await fetch(WORKER_METRICS_URL).then((r) => r.text());
  console.log(
    `[HealthCheck] API /metrics lines=${apiMetrics.split('\n').length}, Worker /metrics lines=${workerMetrics.split('\n').length}`,
  );
  for (const line of workerMetrics.split('\n')) {
    if (
      line.startsWith('iot_poll_results_total') ||
      line.startsWith('iot_mqtt_messages_total') ||
      line.startsWith('iot_ownership_changes_total')
    ) {
      console.log('  ' + line);
    }
  }
}

main().catch((err) => {
  console.error('[HealthCheck] FAILED:', err);
  process.exit(1);
});
