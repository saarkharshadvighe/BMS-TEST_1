# Broker Facts Required From `network.saark.in:1884` Owner

Before **GATE A** (read-only 1–2 device live verification), obtain and record these
facts from the owner/operator of `network.saark.in:1884`:

1. **Software & Version**: Broker product (e.g., EMQX, Mosquitto, VerneMQ) and exact version.
2. **Connection Limits**: Max concurrent TCP connections globally and per client IP.
3. **Subscription Limits**: Max topic subscriptions per client (`max_subscriptions`) — determines max owned devices per `iot-worker`.
4. **Rate & Bandwidth Limits**: Max incoming/outgoing messages/sec and bytes/sec per client or globally.
5. **Authentication & TLS**:
   - Are username/password credentials required or available for server-side `iot-worker` clients?
   - Is TLS (`mqtts://8883`) available for server-side links?
6. **Session & Queue Behavior**: Behavior for `clean: true` vs `clean: false` (`max_inflight`, `max_queued_messages`).
7. **Client ID Collision Policy**: Does connecting with an existing `clientId` kick the older session? (Our workers use unique `saark_worker_{workerId}`.)
8. **Shared Subscriptions (`$share`)**: Does the broker support `$share/{group}/{topic}` for MQTT 3.1.1 clients (`protocolVersion: 4`)? *(Do NOT enable `$share` in production until confirmed.)*
