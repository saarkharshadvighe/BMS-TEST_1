import 'dart:async';
import 'dart:convert';
import 'package:flutter_test/flutter_test.dart';
import 'package:saark_bms_frontend/core/realtime/realtime_service.dart';
import 'package:saark_bms_frontend/core/realtime/realtime_socket_stub.dart';

class _FakeSocketChannel implements RealtimeSocketChannel {
  final List<Map<String, dynamic>> sent = [];
  bool closed = false;
  late void Function(String) onMessage;
  late void Function(int?, String?) onClose;

  @override
  void sendText(String text) {
    sent.add(jsonDecode(text) as Map<String, dynamic>);
  }

  @override
  void close() {
    closed = true;
  }
}

void main() {
  test('RealtimeService: auth, ref-counted subscribe, snapshot, delta, resync & logout cleanup', () async {
    final fake = _FakeSocketChannel();
    RealtimeService.testConnectorOverride = (
      String url, {
      required void Function() onOpen,
      required void Function(String message) onMessage,
      required void Function(int? code, String? reason) onClose,
      required void Function(Object error) onError,
    }) async {
      fake.onMessage = onMessage;
      fake.onClose = onClose;
      Timer.run(onOpen);
      return fake;
    };

    final rt = RealtimeService.instance;
    final updatedIds = <String>[];
    final sub = rt.onDeviceUpdate.listen(updatedIds.add);

    try {
      rt.subscribeDevice('dev-1', token: 'jwt-test-token');
      rt.subscribeDevice('dev-1'); // refCount = 2
      await Future<void>.delayed(const Duration(milliseconds: 20));

      expect(fake.sent.any((m) => m['type'] == 'auth'), isTrue);
      fake.onMessage(jsonEncode({'type': 'auth:ack', 'userId': 'u1'}));
      expect(rt.isConnected, isTrue);
      expect(fake.sent.where((m) => m['type'] == 'device:subscribe').length, 1);

      fake.onMessage(jsonEncode({
        'type': 'device:snapshot',
        'deviceId': 'dev-1',
        'sessionEpoch': 1,
        'configGeneration': 1,
        'stateRevision': 1,
        'persistedRevision': 1,
        'availability': 'online',
        'connectionStatus': 'Connected',
        'lastSuccessAt': '2026-12-14T12:00:00Z',
        'isStale': false,
        'registerValues': List<int>.filled(200, 0)..[150] = 42,
      }));
      expect(rt.getDeviceState('dev-1')?.registerValues[150], 42);

      // Delta rev 2 applies cleanly
      fake.onMessage(jsonEncode({
        'type': 'device:delta',
        'deviceId': 'dev-1',
        'sessionEpoch': 1,
        'configGeneration': 1,
        'baseRevision': 1,
        'stateRevision': 2,
        'persistedRevision': 2,
        'availability': 'online',
        'observationAt': '2026-12-14T12:00:05Z',
        'changedRegisters': {'150': 88},
      }));
      expect(rt.getDeviceState('dev-1')?.registerValues[150], 88);
      expect(rt.getDeviceState('dev-1')?.stateRevision, 2);

      // Gap rev (baseRevision 5 > current 2) triggers automatic device:resync
      fake.onMessage(jsonEncode({
        'type': 'device:delta',
        'deviceId': 'dev-1',
        'sessionEpoch': 1,
        'configGeneration': 1,
        'baseRevision': 5,
        'stateRevision': 6,
        'persistedRevision': 6,
        'availability': 'online',
        'changedRegisters': {'150': 99},
      }));
      expect(fake.sent.any((m) => m['type'] == 'device:resync'), isTrue);

      // Ref-counted unsubscribe
      rt.unsubscribeDevice('dev-1');
      expect(fake.sent.where((m) => m['type'] == 'device:unsubscribe').length, 0);
      rt.unsubscribeDevice('dev-1');
      expect(fake.sent.where((m) => m['type'] == 'device:unsubscribe').length, 1);

      // Logout cleanup
      rt.disconnect();
      expect(rt.isConnected, isFalse);
      expect(rt.getDeviceState('dev-1'), isNull);
    } finally {
      await sub.cancel();
      rt.disconnect();
      RealtimeService.testConnectorOverride = null;
    }
  });

  test('Gate D RealtimeService: metadata-only updates, stale/offline preservation, desired isolation & auth revocation', () async {
    final fake = _FakeSocketChannel();
    RealtimeService.testConnectorOverride = (
      String url, {
      required void Function() onOpen,
      required void Function(String message) onMessage,
      required void Function(int? code, String? reason) onClose,
      required void Function(Object error) onError,
    }) async {
      fake.onMessage = onMessage;
      fake.onClose = onClose;
      Timer.run(onOpen);
      return fake;
    };

    final rt = RealtimeService.instance;
    try {
      rt.subscribeDevice('dev-m', token: 'jwt-d');
      await Future<void>.delayed(const Duration(milliseconds: 20));
      fake.onMessage(jsonEncode({'type': 'auth:ack', 'userId': 'u1'}));

      fake.onMessage(jsonEncode({
        'type': 'device:snapshot',
        'deviceId': 'dev-m',
        'sessionEpoch': 1,
        'configGeneration': 1,
        'streamSeq': 1,
        'stateRevision': 10,
        'metadataRevision': 1,
        'persistedRevision': 10,
        'availability': 'online',
        'connectionStatus': 'Connected',
        'lastSuccessAt': '2026-12-15T10:00:00Z',
        'isStale': false,
        'registerValues': List<int>.filled(260, 0)..[150] = 75,
        'desiredRegisters': {'251': 300},
      }));

      // Older snapshot must NOT overwrite newer state
      fake.onMessage(jsonEncode({
        'type': 'device:snapshot',
        'deviceId': 'dev-m',
        'sessionEpoch': 1,
        'configGeneration': 1,
        'streamSeq': 0,
        'stateRevision': 9,
        'metadataRevision': 1,
        'persistedRevision': 9,
        'availability': 'online',
        'connectionStatus': 'Connected',
        'isStale': false,
        'registerValues': List<int>.filled(260, 0)..[150] = 10,
      }));
      expect(rt.getDeviceState('dev-m')?.registerValues[150], 75);
      expect(rt.getDeviceState('dev-m')?.desiredRegisters[251], 300);

      // Metadata-only update (stateRevision unchanged=10, streamSeq=2) refreshes timestamp
      fake.onMessage(jsonEncode({
        'type': 'device:delta',
        'deviceId': 'dev-m',
        'sessionEpoch': 1,
        'configGeneration': 1,
        'streamSeq': 2,
        'baseRevision': 10,
        'stateRevision': 10,
        'metadataRevision': 2,
        'persistedRevision': 10,
        'availability': 'online',
        'connectionStatus': 'Connected',
        'isStale': false,
        'metadataOnly': true,
        'observationAt': '2026-12-15T10:01:00Z',
        'changedRegisters': {},
      }));
      expect(rt.getDeviceState('dev-m')?.lastSuccessAt, '2026-12-15T10:01:00Z');
      expect(rt.getDeviceState('dev-m')?.streamSeq, 2);

      // Duplicate streamSeq=2 ignored
      fake.onMessage(jsonEncode({
        'type': 'device:delta',
        'deviceId': 'dev-m',
        'sessionEpoch': 1,
        'configGeneration': 1,
        'streamSeq': 2,
        'baseRevision': 10,
        'stateRevision': 10,
        'metadataRevision': 2,
        'availability': 'offline',
        'isStale': true,
        'changedRegisters': {'150': 0},
      }));
      expect(rt.getDeviceState('dev-m')?.registerValues[150], 75);

      // Offline transition preserves last-known value 75 & sets isStale=true
      fake.onMessage(jsonEncode({
        'type': 'device:delta',
        'deviceId': 'dev-m',
        'sessionEpoch': 1,
        'configGeneration': 1,
        'streamSeq': 3,
        'baseRevision': 10,
        'stateRevision': 11,
        'metadataRevision': 2,
        'availability': 'offline',
        'connectionStatus': 'Not Connected',
        'isStale': true,
        'changedRegisters': {},
      }));
      expect(rt.getDeviceState('dev-m')?.isStale, isTrue);
      expect(rt.getDeviceState('dev-m')?.registerValues[150], 75);

      // Unauthorized device removal clears local state
      fake.onMessage(jsonEncode({
        'type': 'subscription:error',
        'deviceId': 'dev-m',
        'error': 'Device access revoked',
      }));
      expect(rt.getDeviceState('dev-m'), isNull);

      // Obsolete socket message after disconnect is ignored
      rt.disconnect();
      fake.onMessage(jsonEncode({
        'type': 'device:snapshot',
        'deviceId': 'dev-m',
        'sessionEpoch': 1,
        'configGeneration': 1,
        'stateRevision': 1,
        'persistedRevision': 1,
        'availability': 'online',
        'connectionStatus': 'Connected',
        'isStale': false,
        'registerValues': [99],
      }));
      expect(rt.getDeviceState('dev-m'), isNull);
    } finally {
      rt.disconnect();
      RealtimeService.testConnectorOverride = null;
    }
  });
}
