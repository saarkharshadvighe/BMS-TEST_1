import client from 'prom-client';

export const registry = new client.Registry();
client.collectDefaultMetrics({ register: registry });

export const modbusRttMs = new client.Histogram({
  name: 'iot_modbus_rtt_ms',
  help: 'Modbus REQ to RES round-trip latency in ms',
  buckets: [5, 10, 25, 50, 100, 250, 500, 1000, 2500, 5000],
  registers: [registry],
});

export const modbusQueueWaitMs = new client.Histogram({
  name: 'iot_modbus_queue_wait_ms',
  help: 'Time spent waiting in per-device queue before publish in ms',
  buckets: [1, 5, 10, 25, 50, 100, 250, 500, 1000],
  registers: [registry],
});

export const modbusQueueDepth = new client.Gauge({
  name: 'iot_modbus_queue_depth',
  help: 'Total queued requests across owned devices on this worker',
  registers: [registry],
});

export const mqttMessagesTotal = new client.Counter({
  name: 'iot_mqtt_messages_total',
  help: 'Total MQTT messages in/out',
  labelNames: ['direction', 'type'] as const,
  registers: [registry],
});

export const pollResultsTotal = new client.Counter({
  name: 'iot_poll_results_total',
  help: 'Modbus poll outcomes',
  labelNames: ['status'] as const,
  registers: [registry],
});

export const ownershipChangesTotal = new client.Counter({
  name: 'iot_ownership_changes_total',
  help: 'Redis lease ownership changes',
  labelNames: ['event'] as const,
  registers: [registry],
});

export const dbBatchWriteMs = new client.Histogram({
  name: 'iot_db_batch_write_ms',
  help: 'PostgreSQL batch write duration in ms',
  buckets: [1, 5, 10, 25, 50, 100, 250, 500],
  registers: [registry],
});

export const wsFanoutTotal = new client.Counter({
  name: 'iot_ws_fanout_total',
  help: 'Socket.IO delta emissions to rooms',
  registers: [registry],
});

export const wsThrottledTotal = new client.Counter({
  name: 'iot_ws_throttled_total',
  help: 'Coalesced/throttled Socket.IO updates',
  registers: [registry],
});

export const modbusUnmatchedResTotal = new client.Counter({
  name: 'iot_modbus_unmatched_res_total',
  help: 'Unmatched or invalid MODBUS/RES frames discarded',
  registers: [registry],
});

export const mqttForeignReqTotal = new client.Counter({
  name: 'iot_mqtt_foreign_req_total',
  help: 'MODBUS/REQ frames seen on broker not published by this worker',
  registers: [registry],
});

export const mqttReconnectsTotal = new client.Counter({
  name: 'iot_mqtt_reconnects_total',
  help: 'MQTT broker reconnect events',
  registers: [registry],
});

export const mqttPublishErrorsTotal = new client.Counter({
  name: 'iot_mqtt_publish_errors_total',
  help: 'MQTT publish errors',
  registers: [registry],
});

export const e2eResToClientMs = new client.Histogram({
  name: 'iot_e2e_res_to_client_ms',
  help: 'End-to-end latency from device RES received to Socket.IO client receive',
  buckets: [1, 5, 10, 25, 50, 100, 250, 500, 1000],
  registers: [registry],
});
