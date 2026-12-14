import mqtt, { MqttClient } from 'mqtt';
import { Pool } from 'pg';
import { computeModbusCrc16 } from './modbus-raw';

const SIM_DEVICES = Number(process.env.SIM_DEVICES || 50);
const MQTT_HOST = process.env.MQTT_HOST || 'emqx';
if (MQTT_HOST.toLowerCase().includes('saark.in')) {
  throw new Error(`Refusing to run simulator against production broker: ${MQTT_HOST}`);
}
const MQTT_PORT = Number(process.env.MQTT_PORT || 1883);
const PG_URL =
  process.env.DATABASE_URL ||
  'postgresql://saark:saark_local@postgres:5432/saark_bms';

const BASE_LATENCY_MS = Number(process.env.SIM_LATENCY_MS || 15);
const PACKET_LOSS_PCT = Number(process.env.SIM_PACKET_LOSS_PCT || 0);
const OFFLINE_PCT = Number(process.env.SIM_OFFLINE_PCT || 0);
const FLAPPING_PCT = Number(process.env.SIM_FLAPPING_PCT || 0);
const SLOW_PCT = Number(process.env.SIM_SLOW_PCT || 0);
const SLOW_LATENCY_MS = Number(process.env.SIM_SLOW_LATENCY_MS || 3500);
const HALF_DUPLEX_DROP = process.env.SIM_HALF_DUPLEX_DROP !== 'false';

class SimDevice {
  readonly deviceId: string;
  readonly slaveId = 1;
  private client: MqttClient | null = null;
  private regs = new Uint16Array(1000);
  private levelPct = 40 + Math.floor(Math.random() * 40);
  private dir = 1;
  private isOffline = false;
  private isFlapping = false;
  private isSlow = false;
  private busBusy = false;
  public collisionDrops = 0;
  private timer: NodeJS.Timeout | null = null;

  constructor(index: number) {
    const hex = index.toString(16).toUpperCase().padStart(4, '0');
    this.deviceId = `WM_SIM_${hex}`;
    this.isOffline = Math.random() * 100 < OFFLINE_PCT;
    this.isFlapping = !this.isOffline && Math.random() * 100 < FLAPPING_PCT;
    this.isSlow = !this.isOffline && Math.random() * 100 < SLOW_PCT;

    // Seed realistic tank registers 150..228
    this.regs[150] = 1;
    this.regs[153] = 1; // SENSOR1_CONNECT
    this.regs[251] = 300; // SET_TANK_HEIGHT_1
    this.regs[252] = 20;  // SET_LOWER_LEVEL_TANK_1
    this.regs[253] = 90;  // SET_UPPER_LEVEL_TANK_1
    this.regs[255] = 1;   // SET_RELAY_CONTROL_MODE_1 (Auto)
    this.updateLevel();
  }

  private updateLevel() {
    this.levelPct += this.dir * 2;
    if (this.levelPct >= 95) this.dir = -1;
    if (this.levelPct <= 15) this.dir = 1;
    const cm = Math.round((300 * this.levelPct) / 100);
    this.regs[154] = 300 - cm; // Distance1
    this.regs[155] = cm;       // Water_level_CM_1
    this.regs[156] = this.levelPct; // Water_level_PCT_1
    this.regs[158] = this.levelPct <= 20 ? 1 : 0; // RELAY_ON_OFF_STATUS_1
  }

  start(): Promise<void> {
    return new Promise((resolve) => {
      this.client = mqtt.connect(`mqtt://${MQTT_HOST}:${MQTT_PORT}`, {
        clientId: `sim_${this.deviceId}`,
        protocolVersion: 4,
        clean: true,
        reconnectPeriod: 3000,
      });

      this.client.on('connect', () => {
        this.client!.subscribe(`${this.deviceId}/MODBUS/REQ/#`, { qos: 0 }, () => {
          resolve();
        });
      });

      this.client.on('message', (topic, buf) => {
        if (this.isOffline) return;
        if (Math.random() * 100 < PACKET_LOSS_PCT) return;

        if (HALF_DUPLEX_DROP && this.busBusy) {
          this.collisionDrops += 1;
          return;
        }
        this.busBusy = true;
        const delay = this.isSlow ? SLOW_LATENCY_MS : BASE_LATENCY_MS;
        setTimeout(() => {
          try {
            this.handleReq(topic, buf);
          } finally {
            this.busBusy = false;
          }
        }, delay);
      });

      this.timer = setInterval(() => {
        this.updateLevel();
        if (this.isFlapping && Math.random() < 0.2) {
          this.isOffline = !this.isOffline;
        }
      }, 2000);
    });
  }

  private handleReq(topic: string, buf: Buffer) {
    if (!this.client?.connected || buf.length < 8) return;
    const expectedCrc = computeModbusCrc16(buf.subarray(0, buf.length - 2));
    const actualCrc = buf[buf.length - 2] | (buf[buf.length - 1] << 8);
    if (expectedCrc !== actualCrc) return;

    const slaveId = buf[0];
    const fc = buf[1];
    const resTopic = topic.replace('/MODBUS/REQ/', '/MODBUS/RES/');

    if (fc === 0x03) {
      const startAddr = (buf[2] << 8) | buf[3];
      const qty = (buf[4] << 8) | buf[5];
      const out = [slaveId, 0x03, qty * 2];
      for (let i = 0; i < qty; i++) {
        const v = this.regs[startAddr + i] ?? 0;
        out.push((v >> 8) & 0xff, v & 0xff);
      }
      const crc = computeModbusCrc16(out);
      out.push(crc & 0xff, (crc >> 8) & 0xff);
      this.client.publish(resTopic, Buffer.from(out), { qos: 0 });
    } else if (fc === 0x06) {
      const addr = (buf[2] << 8) | buf[3];
      const val = (buf[4] << 8) | buf[5];
      this.regs[addr] = val;
      this.client.publish(resTopic, buf, { qos: 1 });
    }
  }

  stop() {
    if (this.timer) clearInterval(this.timer);
    this.client?.end(true);
  }
}

async function seedDevices(devs: SimDevice[]) {
  const pool = new Pool({ connectionString: PG_URL });
  await pool.query(`
    CREATE TABLE IF NOT EXISTS iot_devices (
      device_id TEXT PRIMARY KEY,
      slave_id INTEGER NOT NULL DEFAULT 1,
      baudrate INTEGER NOT NULL DEFAULT 9600,
      data_bits INTEGER NOT NULL DEFAULT 8,
      parity INTEGER NOT NULL DEFAULT 0,
      stop_bits INTEGER NOT NULL DEFAULT 1,
      fetching_interval_ms INTEGER NOT NULL DEFAULT 5000,
      data_address INTEGER NOT NULL DEFAULT 150,
      register_count INTEGER NOT NULL DEFAULT 79,
      auto_polling BOOLEAN NOT NULL DEFAULT true,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);
  const intervalMs = Number(process.env.SIM_POLL_INTERVAL_MS || 2000);
  for (const d of devs) {
    await pool.query(
      `INSERT INTO iot_devices (device_id, slave_id, fetching_interval_ms, data_address, register_count, auto_polling)
       VALUES ($1, $2, $3, 150, 79, true)
       ON CONFLICT (device_id) DO UPDATE SET fetching_interval_ms = EXCLUDED.fetching_interval_ms, updated_at = NOW()`,
      [d.deviceId, d.slaveId, intervalMs],
    );
  }
  await pool.end();
}

async function main() {
  const devs: SimDevice[] = [];
  for (let i = 1; i <= SIM_DEVICES; i++) {
    devs.push(new SimDevice(i));
  }
  await seedDevices(devs);
  await Promise.all(devs.map((d) => d.start()));
  console.log(
    `[Simulator] ${devs.length} simulated ESP32 devices connected to ${MQTT_HOST}:${MQTT_PORT} (latency=${BASE_LATENCY_MS}ms, loss=${PACKET_LOSS_PCT}%, offline=${OFFLINE_PCT}%)`,
  );

  process.on('SIGINT', () => {
    devs.forEach((d) => d.stop());
    process.exit(0);
  });
}

main().catch((err) => {
  console.error('[Simulator] Fatal:', err);
  process.exit(1);
});
