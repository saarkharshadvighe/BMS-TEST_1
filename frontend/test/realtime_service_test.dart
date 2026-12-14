import 'dart:async';
import 'dart:convert';
import 'package:flutter_test/flutter_test.dart';
import '../lib/services/realtime_service.dart';
import '../lib/services/realtime_socket_stub.dart';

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
}
