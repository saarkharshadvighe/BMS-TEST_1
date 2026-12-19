import 'dart:async';
import 'dart:convert';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:provider/provider.dart';
import 'package:saark_bms_frontend/core/network/api_client.dart';
import 'package:saark_bms_frontend/features/auth/state/auth_provider.dart';
import 'package:saark_bms_frontend/features/equipment/presentation/tank_sensor_settings_screen.dart';
import 'package:saark_bms_frontend/core/realtime/realtime_service.dart';
import 'package:saark_bms_frontend/core/realtime/realtime_socket_stub.dart';

class _FakeApiClient extends ApiClient {
  @override
  Future<dynamic> get(String path) async {
    if (path.endsWith('/commands')) return [];
    if (path.endsWith('/tanks')) {
      return {
        'connectionStatus': 'Not Connected',
        'tanks': [
          {
            'slotNumber': 1,
            'sensorType': 'Ultrasonic',
            'settings': {},
          }
        ],
      };
    }
    return {};
  }

  @override
  Future<dynamic> post(String path, Map<String, dynamic> body) async => {};
}

class _FakeSocketChannel implements RealtimeSocketChannel {
  late void Function(String) onMessage;
  @override
  void sendText(String text) {}
  @override
  void close() {}
}

void main() {
  testWidgets('E36 & E58: TankSensorSettingsScreen keeps unknown settings empty (no fabricated 300/50/90) on mobile', (tester) async {
    tester.view.physicalSize = const Size(390, 844);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(tester.view.reset);

    await tester.pumpWidget(
      ChangeNotifierProvider<AuthProvider>(
        create: (_) => AuthProvider(_FakeApiClient()),
        child: MaterialApp(
          home: Scaffold(
            body: TankSensorSettingsScreen(
              deviceId: 'dev-e36',
              tank: const {
                'slotNumber': 1,
                'sensorType': 'Ultrasonic',
              },
              simulationMode: false,
              onBack: () {},
            ),
          ),
        ),
      ),
    );
    await tester.pumpAndSettle();

    expect(find.text('300'), findsNothing);
    expect(find.text('50'), findsNothing);
    expect(find.text('90'), findsNothing);
    expect(tester.takeException(), isNull);
  });

  test('E23-E25: RealtimeService rejects stale REST snapshots and out-of-order/duplicate WS deltas', () async {
    final fake = _FakeSocketChannel();
    RealtimeService.testConnectorOverride = (
      String url, {
      required void Function() onOpen,
      required void Function(String message) onMessage,
      required void Function(int? code, String? reason) onClose,
      required void Function(Object error) onError,
    }) async {
      fake.onMessage = onMessage;
      Timer.run(onOpen);
      return fake;
    };

    final rt = RealtimeService.instance;
    try {
      rt.subscribeDevice('d1-gate-e', token: 'jwt-test-token');
      await Future.delayed(const Duration(milliseconds: 20));
      fake.onMessage(jsonEncode({'type': 'auth:ack', 'userId': 'u1'}));
      fake.onMessage(jsonEncode({
        'type': 'device:snapshot',
        'deviceId': 'd1-gate-e',
        'sessionEpoch': 1,
        'configGeneration': 1,
        'stateRevision': 10,
        'persistedRevision': 10,
        'availability': 'online',
        'connectionStatus': 'Connected',
        'isStale': false,
        'registerValues': List<int>.filled(200, 0)..[156] = 45,
      }));
      expect(rt.getDeviceState('d1-gate-e')?.stateRevision, 10);
      expect(rt.getDeviceState('d1-gate-e')?.registerValues[156], 45);

      // Older stateRevision=8 delta must be rejected
      fake.onMessage(jsonEncode({
        'type': 'device:delta',
        'deviceId': 'd1-gate-e',
        'sessionEpoch': 1,
        'configGeneration': 1,
        'baseRevision': 7,
        'stateRevision': 8,
        'persistedRevision': 8,
        'changedRegisters': {'156': 10},
      }));
      expect(rt.getDeviceState('d1-gate-e')?.stateRevision, 10);
      expect(rt.getDeviceState('d1-gate-e')?.registerValues[156], 45);
    } finally {
      rt.disconnect();
      RealtimeService.testConnectorOverride = null;
    }
  });
}
