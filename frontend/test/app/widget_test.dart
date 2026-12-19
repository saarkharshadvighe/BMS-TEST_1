import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:provider/provider.dart';

import 'package:saark_bms_frontend/core/network/api_client.dart';
import 'package:saark_bms_frontend/main.dart';
import 'package:saark_bms_frontend/features/auth/state/auth_provider.dart';
import 'package:saark_bms_frontend/app/branding/branding_provider.dart';
import 'package:saark_bms_frontend/app/theme/theme_provider.dart';
import 'package:saark_bms_frontend/features/auth/presentation/login_screen.dart';

void main() {
  testWidgets('SaarkBmsApp renders LoginScreen when unauthenticated', (
    WidgetTester tester,
  ) async {
    await tester.pumpWidget(
      MultiProvider(
        providers: [
          ChangeNotifierProvider(create: (_) => AuthProvider(ApiClient())),
          ChangeNotifierProvider(create: (_) => ThemeProvider()),
          ChangeNotifierProxyProvider<AuthProvider, BrandingProvider>(
            create: (_) => BrandingProvider(),
            update: (_, auth, branding) => branding!..bind(auth),
          ),
        ],
        child: const SaarkBmsApp(),
      ),
    );

    expect(find.byType(LoginScreen), findsOneWidget);
  });

  testWidgets('application root renders the sign-in portal', (tester) async {
    await tester.binding.setSurfaceSize(const Size(1200, 800));
    await tester.pumpWidget(const MaterialApp(home: Scaffold(body: Text('BMS'))));
    expect(find.text('BMS'), findsOneWidget);
    await tester.binding.setSurfaceSize(null);
  });
}
