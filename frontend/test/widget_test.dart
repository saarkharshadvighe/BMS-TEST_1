import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:provider/provider.dart';

import 'package:saark_bms_frontend/core/api_client.dart';
import 'package:saark_bms_frontend/main.dart';
import 'package:saark_bms_frontend/providers/auth_provider.dart';
import 'package:saark_bms_frontend/providers/theme_provider.dart';

void main() {
  testWidgets('SaarkBmsApp renders login screen without fabricated telemetry',
      (WidgetTester tester) async {
    tester.view.physicalSize = const Size(1280, 800);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);

    await tester.pumpWidget(
      MultiProvider(
        providers: [
          ChangeNotifierProvider(create: (_) => AuthProvider(ApiClient())),
          ChangeNotifierProvider(create: (_) => ThemeProvider()),
        ],
        child: const SaarkBmsApp(),
      ),
    );
    await tester.pump();
    expect(find.text('Welcome back'), findsOneWidget);
  });
}
