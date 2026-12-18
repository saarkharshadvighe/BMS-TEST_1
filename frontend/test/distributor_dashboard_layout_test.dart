import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:provider/provider.dart';

import 'package:saark_bms_frontend/core/api_client.dart';
import 'package:saark_bms_frontend/providers/auth_provider.dart';
import 'package:saark_bms_frontend/providers/branding_provider.dart';
import 'package:saark_bms_frontend/providers/theme_provider.dart';
import 'package:saark_bms_frontend/widgets/distributor_shell.dart';

Widget _app() {
  final auth = AuthProvider(ApiClient());
  return MultiProvider(
    providers: [
      ChangeNotifierProvider<AuthProvider>.value(value: auth),
      ChangeNotifierProvider<BrandingProvider>(
        create: (_) => BrandingProvider(),
      ),
      ChangeNotifierProvider<ThemeProvider>(
        create: (_) => ThemeProvider(),
      ),
    ],
    child: MaterialApp(
      theme: ThemeProvider().lightTheme,
      home: const DistributorShell(),
    ),
  );
}

void _assertNoLayoutException(WidgetTester tester) {
  final exception = tester.takeException();
  expect(exception, isNull,
      reason: 'Distributor dashboard must lay out without exceptions');
  expect(find.text('Distributor Control Centre'), findsOneWidget);
  expect(find.text('Quick Actions'), findsOneWidget);
  expect(find.text('Business Network Overview'), findsOneWidget);
  expect(find.text('Equipment Distribution'), findsOneWidget);
  expect(find.text('Recent Activity'), findsOneWidget);
  expect(find.text('Organisations Portfolio'), findsOneWidget);
}

void main() {
  testWidgets('Overview renders all five dashboard rows on desktop',
      (tester) async {
    tester.view.devicePixelRatio = 1;
    tester.view.physicalSize = const Size(1440, 1024);
    addTearDown(() => tester.view.resetPhysicalSize());
    await tester.pumpWidget(_app());
    await tester.pump(const Duration(milliseconds: 300));
    _assertNoLayoutException(tester);
  });

  testWidgets('Overview renders without layout exceptions on mobile',
      (tester) async {
    tester.view.devicePixelRatio = 1;
    tester.view.physicalSize = const Size(390, 844);
    addTearDown(() => tester.view.resetPhysicalSize());
    await tester.pumpWidget(_app());
    await tester.pump(const Duration(milliseconds: 300));
    _assertNoLayoutException(tester);
  });
}
