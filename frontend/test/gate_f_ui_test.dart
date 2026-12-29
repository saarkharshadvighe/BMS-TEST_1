import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:provider/provider.dart';
import '../lib/core/api_client.dart';
import '../lib/providers/auth_provider.dart';
import '../lib/screens/controller_tank_dashboard.dart';

class _FakeTankApi extends ApiClient {
  final Map<String, dynamic> payload;
  _FakeTankApi(this.payload);

  @override
  Future<dynamic> get(String path) async {
    if (path.endsWith('/tanks')) return payload;
    return {};
  }
}

void main() {
  testWidgets('F13-F25 & F-PRE-03: ControllerTankDashboard preserves measured distance and shows NO DATA / Invalid Data / Stale accurately', (tester) async {
    tester.view.physicalSize = const Size(1280, 900);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(tester.view.reset);

    final api = _FakeTankApi({
      'connectionStatus': 'Connected',
      'tanks': [
        {
          'slotNumber': 1,
          'tankName': 'Measured Tank',
          'sensorType': 'Ultrasonic',
          'capacityLiters': 10000,
          'levelPercent': 60,
          'measuredWaterLevelCm': 180,
          'measuredDistanceCm': 123,
          'isOnline': true,
          'isStale': false,
          'dataQuality': 'VALID',
          'faultState': 'NO_FAULT',
          'sensorConnectState': 'CONNECTED',
          'relayControlMode': 0,
          'relayOn': true,
          'settings': {'tankHeightCm': 300, 'lowerLevel': 20, 'upperLevel': 90},
        },
        {
          'slotNumber': 2,
          'tankName': 'Unknown Tank',
          'sensorType': 'Ultrasonic',
          'capacityLiters': 10000,
          'levelPercent': null,
          'isOnline': false,
          'isStale': false,
          'dataQuality': 'UNKNOWN',
          'faultState': 'UNKNOWN',
          'sensorConnectState': 'UNKNOWN',
          'relayControlMode': 0,
          'relayOn': null,
        },
        {
          'slotNumber': 3,
          'tankName': 'Invalid Tank',
          'sensorType': 'Ultrasonic',
          'capacityLiters': 10000,
          'levelPercent': null,
          'rawLevelPercent': 150,
          'isOnline': false,
          'isStale': false,
          'dataQuality': 'INVALID',
          'faultState': 'UNKNOWN',
          'sensorConnectState': 'UNKNOWN',
          'relayControlMode': 0,
          'relayOn': null,
        },
      ],
    });

    await tester.pumpWidget(
      ChangeNotifierProvider<AuthProvider>(
        create: (_) => AuthProvider(api),
        child: MaterialApp(
          home: Scaffold(
            body: ControllerTankDashboard(
              deviceId: 'dev-f1',
              societyName: 'Soc',
              towerName: 'Wing A',
              onBack: () {},
              onEditDevice: (_) async {},
            ),
          ),
        ),
      ),
    );
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 100));

    // Water level 180 cm shown; Distance/Fault clutter hidden on tank card
    expect(find.text('180 cm'), findsOneWidget);
    expect(find.text('Distance'), findsNothing);
    expect(find.text('No Fault'), findsNothing);
    // Unknown and Invalid tanks render accurately
    expect(find.text('No Data'), findsOneWidget);
    expect(find.text('Invalid Data'), findsOneWidget);
    expect(tester.takeException(), isNull);
  });

  testWidgets('Phase G (RC-02): Offline/Stale tank with valid stored level displays % + Stale instead of NO DATA', (tester) async {
    tester.view.physicalSize = const Size(1280, 900);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(tester.view.reset);

    final api = _FakeTankApi({
      'connectionStatus': 'Not Connected',
      'tanks': [
        {
          'slotNumber': 1,
          'tankName': 'Stale Tank',
          'sensorType': 'Ultrasonic',
          'capacityLiters': 10000,
          'levelPercent': 45,
          'measuredWaterLevelCm': 135,
          'measuredDistanceCm': 165,
          'isOnline': false,
          'isStale': true,
          'dataQuality': 'STALE',
          'faultState': 'NO_FAULT',
          'sensorConnectState': 'CONNECTED',
          'relayControlMode': 0,
          'relayOn': false,
        },
        {
          'slotNumber': 2,
          'tankName': 'Zero Tank',
          'sensorType': 'Ultrasonic',
          'capacityLiters': 10000,
          'levelPercent': 0,
          'measuredWaterLevelCm': 0,
          'measuredDistanceCm': 300,
          'isOnline': true,
          'isStale': false,
          'dataQuality': 'LIVE',
          'faultState': 'NO_FAULT',
          'sensorConnectState': 'CONNECTED',
          'relayControlMode': 0,
          'relayOn': false,
        },
      ],
    });

    await tester.pumpWidget(
      ChangeNotifierProvider<AuthProvider>(
        create: (_) => AuthProvider(api),
        child: MaterialApp(
          home: Scaffold(
            body: ControllerTankDashboard(
              deviceId: 'dev-g1',
              societyName: 'Soc',
              towerName: 'Wing B',
              onBack: () {},
              onEditDevice: (_) async {},
            ),
          ),
        ),
      ),
    );
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 100));

    expect(find.text('45%'), findsOneWidget);
    expect(find.text('0%'), findsOneWidget);
    expect(find.text('Stale'), findsOneWidget);
    expect(find.text('NO DATA'), findsNothing);
    expect(tester.takeException(), isNull);
  });
}
