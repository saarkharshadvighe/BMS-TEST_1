import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:provider/provider.dart';
import 'package:saark_bms_frontend/core/api_client.dart';
import 'package:saark_bms_frontend/providers/auth_provider.dart';
import 'package:saark_bms_frontend/providers/branding_provider.dart';
import 'package:saark_bms_frontend/providers/theme_provider.dart';
import 'package:saark_bms_frontend/screens/join_society_wizard_screen.dart';

/// Join page: the hint matches every code format and the code is sent trimmed
/// and upper-cased (the backend also matches without regard to case).
class _JoinApi extends ApiClient {
  final gets = <String>[];
  @override
  Future<dynamic> get(String path) async {
    gets.add(path);
    if (path.startsWith('/residential/society-lookup')) {
      return {'id': 's-1', 'societyCode': 'DEMO-012', 'name': 'Synthetic Society', 'city': 'Pune', 'towersCount': 1, 'flatsCount': 4};
    }
    return <dynamic>[];
  }
}

void main() {
  testWidgets('Join page asks for the society code and accepts any case with spaces', (tester) async {
    tester.view.physicalSize = const Size(1000, 900);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);
    final api = _JoinApi();
    await tester.pumpWidget(MultiProvider(
      providers: [
        ChangeNotifierProvider<AuthProvider>.value(value: AuthProvider(api)),
        ChangeNotifierProvider<BrandingProvider>(create: (_) => BrandingProvider()),
        ChangeNotifierProvider<ThemeProvider>(create: (_) => ThemeProvider()),
      ],
      child: const MaterialApp(home: JoinSocietyWizardScreen()),
    ));
    await tester.pumpAndSettle();

    expect(find.text('Society code (ask your Society Head)'), findsOneWidget);
    expect(find.textContaining('SOC-XXXXXX'), findsNothing);

    await tester.enterText(find.byKey(const ValueKey('join-society-code')), '  demo-012 ');
    await tester.tap(find.text('Verify'));
    await tester.pumpAndSettle();
    expect(api.gets, contains('/residential/society-lookup?code=DEMO-012'));
    expect(find.text('Synthetic Society'), findsOneWidget);
  });
}
