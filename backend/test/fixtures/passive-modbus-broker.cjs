// Passive Modbus RTU over MQTT test fixture (in-memory, zero network sockets).
// Simulates passive RS485 slaves that respond ONLY to valid server FC03/FC06 requests.
const { EventEmitter } = require('events');
const {
  computeModbusCrc16,
  decodeModbusRtuResponse,
} = require('../../dist/communication/modbus-raw');

class PassiveModbusSlave {
  constructor({
    topicDeviceId,
    slaveId = 1,
    delayMs = 5,
    offline = false,
    badCrc = false,
    duplicateCount = 1,
    exceptionCode = null,
  }) {
    this.topicDeviceId = topicDeviceId;
    this.slaveId = Number(slaveId);
    this.delayMs = delayMs;
    this.offline = offline;
    this.badCrc = badCrc;
    this.duplicateCount = duplicateCount;
    this.exceptionCode = exceptionCode;
    this.registers = new Array(1000).fill(0);
    this.reqCount = 0;
    this.resCount = 0;
  }

  handleFrame(topic, buf, publishFn) {
    const parts = topic.split('/');
    const modbusIdx = parts.indexOf('MODBUS');
    if (modbusIdx < 1 || parts[modbusIdx + 1] !== 'REQ') return;
    if (parts[modbusIdx - 1] !== this.topicDeviceId) return;
    const topicSlave = Number(parts[modbusIdx + 2] || 0);
    if (topicSlave !== this.slaveId) return;

    if (buf.length < 8) return;
    const expectedCrc = computeModbusCrc16(buf.subarray(0, buf.length - 2));
    const actualCrc = buf[buf.length - 2] | (buf[buf.length - 1] << 8);
    if (expectedCrc !== actualCrc) return;

    const frameSlave = buf[0];
    const fc = buf[1];
    if (frameSlave !== this.slaveId) return;

    this.reqCount += 1;
    if (this.offline) return;

    const baud = parts[modbusIdx + 3] || '9600';
    const bits = parts[modbusIdx + 4] || '8';
    const parity = parts[modbusIdx + 5] || '0';
    const stop = parts[modbusIdx + 6] || '1';
    const resTopic = `${this.topicDeviceId}/MODBUS/RES/${this.slaveId}/${baud}/${bits}/${parity}/${stop}`;

    let resPayload = null;
    if (this.exceptionCode !== null) {
      const frame = [this.slaveId & 0xff, (fc | 0x80) & 0xff, this.exceptionCode & 0xff];
      const crc = computeModbusCrc16(frame);
      frame.push(crc & 0xff, (crc >> 8) & 0xff);
      resPayload = Buffer.from(frame);
    } else if (fc === 3) {
      const startAddr = (buf[2] << 8) | buf[3];
      const qty = (buf[4] << 8) | buf[5];
      const frame = [this.slaveId & 0xff, 0x03, (qty * 2) & 0xff];
      for (let i = 0; i < qty; i++) {
        const val = this.registers[startAddr + i] ?? 0;
        frame.push((val >> 8) & 0xff, val & 0xff);
      }
      const crc = computeModbusCrc16(frame);
      frame.push(
        this.badCrc ? ((crc ^ 0xff) & 0xff) : (crc & 0xff),
        (crc >> 8) & 0xff,
      );
      resPayload = Buffer.from(frame);
    } else if (fc === 6) {
      const addr = (buf[2] << 8) | buf[3];
      const val = (buf[4] << 8) | buf[5];
      if (addr >= 0 && addr < 1000) {
        this.registers[addr] = val;
      }
      const frame = [
        this.slaveId & 0xff,
        0x06,
        (addr >> 8) & 0xff,
        addr & 0xff,
        (val >> 8) & 0xff,
        val & 0xff,
      ];
      const crc = computeModbusCrc16(frame);
      frame.push(
        this.badCrc ? ((crc ^ 0xff) & 0xff) : (crc & 0xff),
        (crc >> 8) & 0xff,
      );
      resPayload = Buffer.from(frame);
    }

    if (!resPayload) return;

    const sendCount = Math.max(1, this.duplicateCount);
    setTimeout(() => {
      for (let i = 0; i < sendCount; i++) {
        this.resCount += 1;
        publishFn(resTopic, resPayload);
      }
    }, this.delayMs);
  }
}

function topicMatches(filter, topic) {
  const fParts = filter.split('/');
  const tParts = topic.split('/');
  for (let i = 0; i < fParts.length; i++) {
    if (fParts[i] === '#') return true;
    if (i >= tParts.length) return false;
    if (fParts[i] !== '+' && fParts[i] !== tParts[i]) return false;
  }
  return fParts.length === tParts.length;
}

class MockMqttBroker extends EventEmitter {
  constructor() {
    super();
    this.slaves = [];
    this.publishedMessages = [];
    this.clients = new Set();
  }

  addSlave(slave) {
    this.slaves.push(slave);
    return slave;
  }

  createClient() {
    const client = new MockMqttClient(this);
    this.clients.add(client);
    return client;
  }

  dispatchPublish(topic, payload) {
    const buf = Buffer.isBuffer(payload) ? payload : Buffer.from(payload);
    this.publishedMessages.push({ topic, buf, ts: Date.now() });

    for (const c of this.clients) {
      if (!c.connected) continue;
      for (const sub of c.subscriptions) {
        if (topicMatches(sub, topic)) {
          setImmediate(() => c.emit('message', topic, buf));
          break;
        }
      }
    }

    for (const s of this.slaves) {
      s.handleFrame(topic, buf, (resTopic, resBuf) => {
        this.dispatchPublish(resTopic, resBuf);
      });
    }
  }
}

class MockMqttClient extends EventEmitter {
  constructor(broker) {
    super();
    this.broker = broker;
    this.connected = false;
    this.subscriptions = new Set();
    setImmediate(() => {
      this.connected = true;
      this.emit('connect');
    });
  }

  subscribe(topics, _opts, cb) {
    const list = Array.isArray(topics) ? topics : [topics];
    for (const t of list) this.subscriptions.add(t);
    if (typeof cb === 'function') cb(null, []);
  }

  unsubscribe(topics, cb) {
    const list = Array.isArray(topics) ? topics : [topics];
    for (const t of list) this.subscriptions.delete(t);
    if (typeof cb === 'function') cb(null);
  }

  publish(topic, payload, _opts, cb) {
    if (!this.connected) {
      const err = new Error('Mock client disconnected');
      if (typeof cb === 'function') cb(err);
      return;
    }
    this.broker.dispatchPublish(topic, payload);
    if (typeof cb === 'function') cb(null);
  }

  end(_force) {
    this.connected = false;
    this.emit('close');
  }
}

module.exports = {
  MockMqttBroker,
  MockMqttClient,
  PassiveModbusSlave,
  decodeModbusRtuResponse,
};
