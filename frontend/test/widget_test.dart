import 'package:flutter_test/flutter_test.dart';
import 'package:provider/provider.dart';

import 'package:saark_bms_frontend/core/api_client.dart';
import 'package:saark_bms_frontend/main.dart';
import 'package:saark_bms_frontend/providers/auth_provider.dart';
import 'package:saark_bms_frontend/providers/theme_provider.dart';
import 'package:saark_bms_frontend/screens/login_screen.dart';

void main() {
  testWidgets('SaarkBmsApp renders LoginScreen when unauthenticated', (
    WidgetTester tester,
  ) async {
    await tester.pumpWidget(
      MultiProvider(
        providers: [
          ChangeNotifierProvider(create: (_) => AuthProvider(ApiClient())),
          ChangeNotifierProvider(create: (_) => ThemeProvider()),
        ],
        child: const SaarkBmsApp(),
      ),
    );

    expect(find.byType(LoginScreen), findsOneWidget);
  });
}
