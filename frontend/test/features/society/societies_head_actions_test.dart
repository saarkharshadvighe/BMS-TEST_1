import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:provider/provider.dart';

import 'package:saark_bms_frontend/core/network/api_client.dart';
import 'package:saark_bms_frontend/features/auth/state/auth_provider.dart';
import 'package:saark_bms_frontend/app/branding/branding_provider.dart';
import 'package:saark_bms_frontend/app/theme/theme_provider.dart';
import 'package:saark_bms_frontend/features/hierarchy/presentation/societies_screen.dart';

/// Regression for the Societies directory Society Head button, which
/// previously returned a closure instead of opening the appointment dialog.
class _Api extends ApiClient {
  final Map<String, Map<String, dynamic>> heads;
  final List<String> gets = [];
  final List<(String, Map<String, dynamic>)> posts = [];
  _Api(this.heads);

  @override
  Future<dynamic> get(String path) async {
    gets.add(path);
    if (path.startsWith('/organisations')) return [{'id': 'org-1', 'name': 'Fixture Org', 'distributorId': 'dist-1'}];
    if (path.startsWith('/societies?') || path == '/societies') {
      return [for (final id in heads.keys) {'id': id, 'name': 'Society $id', 'organisationId': 'org-1', 'isEnabled': true}];
    }
    final m = RegExp(r'^/societies/([^/]+)/head-status$').firstMatch(path);
    if (m != null) return heads[m.group(1)];
    return <dynamic>[];
  }

  @override
  Future<dynamic> post(String path, Map<String, dynamic> body) async {
    posts.add((path, body));
    return {'invitationStatus': 'Pending'};
  }
}

class _Auth extends AuthProvider {
  final String role;
  _Auth(super.api, this.role);
  @override
  String? get activePortal => 'distributor';
  @override
  Map<String, dynamic>? get workspace => {'portal': 'distributor', 'role': role, 'distributorId': 'dist-1'};
  @override
  Map<String, dynamic>? get user => {'id': 'u-1', 'fullName': 'Fixture Admin'};
}

Future<_Api> _pump(WidgetTester tester, Map<String, Map<String, dynamic>> heads, {String role = 'distributor_admin'}) async {
  tester.view.physicalSize = const Size(1600, 1000);
  tester.view.devicePixelRatio = 1;
  addTearDown(tester.view.reset);
  final api = _Api(heads);
  await tester.pumpWidget(MultiProvider(
    providers: [
      ChangeNotifierProvider<AuthProvider>.value(value: _Auth(api, role)),
      ChangeNotifierProvider<BrandingProvider>(create: (_) => BrandingProvider()),
      ChangeNotifierProvider<ThemeProvider>(create: (_) => ThemeProvider()),
    ],
    child: const MaterialApp(home: Scaffold(body: SocietiesScreen())),
  ));
  await tester.pumpAndSettle();
  return api;
}

FilledButton _button(WidgetTester tester, String label) => tester.widget<FilledButton>(find.ancestor(of: find.text(label), matching: find.byWidgetPredicate((w) => w is FilledButton)).first);

void main() {
  testWidgets('Appoint Head opens the dialog, posts the selected society and refreshes status', (tester) async {
    final api = await _pump(tester, {'soc-a': {'status': 'No Head appointed'}});
    expect(_button(tester, 'Appoint Head').onPressed, isNotNull);
    await tester.tap(find.text('Appoint Head'));
    await tester.pumpAndSettle();
    expect(find.text('Appoint Society Head'), findsOneWidget);
    expect(find.text('Assigned Society: Society soc-a'), findsOneWidget);

    final statusLoadsBefore = api.gets.where((p) => p == '/societies/soc-a/head-status').length;
    await tester.enterText(find.widgetWithText(TextField, 'Full Name *'), 'New Head');
    await tester.enterText(find.widgetWithText(TextField, 'Personal Login Email *'), 'new.head@example.test');
    await tester.tap(find.text('Send Invitation'));
    await tester.pumpAndSettle();
    expect(api.posts.single.$1, '/societies/soc-a/appoint-head');
    expect(api.posts.single.$2['email'], 'new.head@example.test');
    expect(api.gets.where((p) => p == '/societies/soc-a/head-status').length, greaterThan(statusLoadsBefore));
  });

  testWidgets('Active Head offers Replace (replace-head endpoint) and pending states block duplicates', (tester) async {
    final api = await _pump(tester, {
      'soc-a': {'status': 'Active', 'userId': 'head-1', 'fullName': 'Current Head', 'pendingReplacement': null},
      'soc-b': {'status': 'Invitation pending', 'invitationId': 'inv-b'},
      'soc-c': {'status': 'Active', 'userId': 'head-3', 'fullName': 'Other Head', 'pendingReplacement': {'invitationId': 'inv-c', 'expired': false}},
    });
    expect(_button(tester, 'Invitation Pending').onPressed, isNull);
    expect(_button(tester, 'Replacement Pending').onPressed, isNull);
    expect(find.byTooltip('Resend replacement invitation'), findsOneWidget);
    expect(find.byTooltip('Resend Society Head invitation'), findsOneWidget);

    await tester.tap(find.text('Replace Head'));
    await tester.pumpAndSettle();
    expect(find.text('Replace Society Head'), findsOneWidget);
    await tester.enterText(find.widgetWithText(TextField, 'Full Name *'), 'Next Head');
    await tester.enterText(find.widgetWithText(TextField, 'Personal Login Email *'), 'next@example.test');
    await tester.tap(find.text('Send Invitation'));
    await tester.pumpAndSettle();
    expect(api.posts.single.$1, '/societies/soc-a/replace-head');
  });

  testWidgets('Revoke Head requires confirmation', (tester) async {
    final api = await _pump(tester, {'soc-a': {'status': 'Active', 'userId': 'head-1', 'fullName': 'Current Head'}});
    await tester.tap(find.byTooltip('Revoke Society Head'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Cancel'));
    await tester.pumpAndSettle();
    expect(api.posts, isEmpty);
    await tester.tap(find.byTooltip('Revoke Society Head'));
    await tester.pumpAndSettle();
    await tester.tap(find.widgetWithText(FilledButton, 'Revoke'));
    await tester.pumpAndSettle();
    expect(api.posts.single.$1, '/societies/soc-a/revoke-head');
  });

  testWidgets('Builder administrators cannot appoint (backend contract) but may replace/revoke', (tester) async {
    await _pump(tester, {'soc-a': {'status': 'No Head appointed'}, 'soc-b': {'status': 'Active', 'userId': 'head-1'}}, role: 'builder_admin');
    expect(find.text('Appoint Head'), findsNothing);
    expect(find.text('Replace Head'), findsOneWidget);
    expect(find.byTooltip('Revoke Society Head'), findsOneWidget);
  });
}
