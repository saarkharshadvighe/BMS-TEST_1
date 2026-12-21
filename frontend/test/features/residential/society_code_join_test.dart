import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:provider/provider.dart';
import 'package:saark_bms_frontend/core/network/api_client.dart';
import 'package:saark_bms_frontend/features/auth/state/auth_provider.dart';
import 'package:saark_bms_frontend/app/branding/branding_provider.dart';
import 'package:saark_bms_frontend/app/theme/theme_provider.dart';
import 'package:saark_bms_frontend/features/residential/presentation/join_society_wizard_screen.dart';
import 'package:saark_bms_frontend/features/auth/presentation/forgot_password_screen.dart';

/// Resident sign-up (2026-12-21): email/password, then society name search
/// confirmed by the society code, then tower and flat. Synthetic data only.
class _JoinApi extends ApiClient {
  final gets = <String>[];
  final posts = <MapEntry<String, Map<String, dynamic>>>[];
  @override
  Future<dynamic> get(String path) async {
    gets.add(path);
    if (path.startsWith('/residential/societies/search')) {
      if (path.contains('zzz')) return <dynamic>[];
      return [
        {'id': 's-1', 'name': 'Synthetic Society', 'city': 'Pune'},
      ];
    }
    if (path.startsWith('/residential/society-lookup')) {
      if (path.contains('OTHER-1')) return {'id': 's-9', 'name': 'Elsewhere'};
      return {'id': 's-1', 'societyCode': 'DEMO-012', 'name': 'Synthetic Society', 'city': 'Pune', 'towersCount': 1};
    }
    if (path.startsWith('/residential/towers')) {
      return [
        {'id': 't-1', 'name': 'Tower A', 'societyId': 's-1'},
        {'id': 't-x', 'name': 'Foreign Tower', 'societyId': 's-2'},
      ];
    }
    return <dynamic>[];
  }

  @override
  Future<dynamic> post(String path, Map<String, dynamic> body) async {
    posts.add(MapEntry(path, body));
    return {'message': 'ok'};
  }
}

Future<_JoinApi> _pump(WidgetTester tester, Widget home) async {
  tester.view.physicalSize = const Size(1000, 1100);
  tester.view.devicePixelRatio = 1;
  addTearDown(tester.view.reset);
  final api = _JoinApi();
  await tester.pumpWidget(MultiProvider(
    providers: [
      ChangeNotifierProvider<AuthProvider>.value(value: AuthProvider(api)),
      ChangeNotifierProvider<BrandingProvider>(create: (_) => BrandingProvider()),
      ChangeNotifierProvider<ThemeProvider>(create: (_) => ThemeProvider()),
    ],
    child: MaterialApp(home: home),
  ));
  await tester.pumpAndSettle();
  return api;
}

Future<void> _passAccountStep(WidgetTester tester) async {
  await tester.enterText(find.byKey(const ValueKey('join-email')), 'resident@example.test');
  await tester.enterText(find.byKey(const ValueKey('join-password')), 'abcd1234');
  await tester.enterText(find.byKey(const ValueKey('join-confirm')), 'abcd1234');
  await tester.tap(find.byKey(const ValueKey('join-continue')).hitTestable().first);
  await tester.pumpAndSettle();
}

void main() {
  test('Email and password validation', () {
    expect(validateResidentEmail('not-an-email'), isNotNull);
    expect(validateResidentEmail('a@b.co'), isNull);
    expect(validateResidentPassword('short1'), isNotNull);
    expect(validateResidentPassword('lettersonly'), isNotNull);
    expect(validateResidentPassword('abcd1234'), isNull);
  });

  testWidgets('Account step blocks invalid email and mismatched passwords', (tester) async {
    await _pump(tester, const JoinSocietyWizardScreen(searchDebounce: Duration.zero));
    await tester.enterText(find.byKey(const ValueKey('join-email')), 'bad');
    await tester.enterText(find.byKey(const ValueKey('join-password')), 'abcd1234');
    await tester.enterText(find.byKey(const ValueKey('join-confirm')), 'abcd9999');
    await tester.tap(find.byKey(const ValueKey('join-continue')).hitTestable().first);
    await tester.pumpAndSettle();
    expect(find.text('Passwords do not match'), findsOneWidget);
    expect(find.byKey(const ValueKey('join-society-search')), findsOneWidget); // step content exists but not advanced
    expect(find.text('Search your society by name').hitTestable(), findsNothing);
  });

  testWidgets('Society search, code check and tower list scoped to the society', (tester) async {
    final api = await _pump(tester, const JoinSocietyWizardScreen(searchDebounce: Duration.zero));
    await _passAccountStep(tester);

    await tester.enterText(find.byKey(const ValueKey('join-society-search')), 'zzz');
    await tester.pumpAndSettle();
    expect(find.byKey(const ValueKey('join-no-results')), findsOneWidget);

    await tester.enterText(find.byKey(const ValueKey('join-society-search')), 'synth');
    await tester.pumpAndSettle();
    expect(api.gets, contains('/residential/societies/search?q=synth'));
    await tester.tap(find.text('Synthetic Society').last);
    await tester.pumpAndSettle();

    // A code from another society is refused.
    await tester.enterText(find.byKey(const ValueKey('join-society-code')), 'other-1');
    await tester.tap(find.text('Verify'));
    await tester.pumpAndSettle();
    expect(find.textContaining('different society').hitTestable(), findsOneWidget);

    await tester.enterText(find.byKey(const ValueKey('join-society-code')), '  demo-012 ');
    await tester.tap(find.text('Verify'));
    await tester.pumpAndSettle();
    expect(api.gets, contains('/residential/society-lookup?code=DEMO-012'));
    expect(api.gets, contains('/residential/towers?societyId=s-1'));

    await tester.tap(find.byKey(const ValueKey('join-continue')).hitTestable().first);
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const ValueKey('join-tower-s-1')));
    await tester.pumpAndSettle();
    expect(find.text('Tower A').last, findsOneWidget);
    expect(find.text('Foreign Tower'), findsNothing);
  });

  testWidgets('Forgot password sends a code, then resets with code and new password', (tester) async {
    final api = await _pump(tester, const ForgotPasswordScreen());
    await tester.enterText(find.byKey(const ValueKey('reset-email')), 'resident@example.test');
    await tester.tap(find.byType(FilledButton).first);
    await tester.pumpAndSettle();
    expect(api.posts.first.key, '/auth/forgot-password');

    await tester.enterText(find.byKey(const ValueKey('reset-code')), '123456');
    await tester.enterText(find.byKey(const ValueKey('reset-password')), 'newpass123');
    await tester.enterText(find.byKey(const ValueKey('reset-confirm')), 'newpass123');
    await tester.tap(find.byType(FilledButton).first);
    await tester.pumpAndSettle();
    final reset = api.posts.singleWhere((p) => p.key == '/auth/reset-password').value;
    expect(reset['email'], 'resident@example.test');
    expect(reset['newPassword'], 'newpass123');
    expect(find.text('Your password has been changed.'), findsOneWidget);
  });
}
