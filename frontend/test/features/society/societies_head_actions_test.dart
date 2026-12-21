import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:provider/provider.dart';

import 'package:saark_bms_frontend/core/network/api_client.dart';
import 'package:saark_bms_frontend/features/auth/state/auth_provider.dart';
import 'package:saark_bms_frontend/app/branding/branding_provider.dart';
import 'package:saark_bms_frontend/app/theme/theme_provider.dart';
import 'package:saark_bms_frontend/features/hierarchy/presentation/societies_screen.dart';
import 'package:flutter/services.dart';

/// Societies directory Society Head actions. Final onboarding rules: the
/// Organisation / Builder administrator appoints the Head with a temporary
/// password (shown once); the Distributor only views.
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

  /// Societies that already have an active Head: appoint-head answers 409
  /// HEAD_EXISTS unless the request confirms the replacement.
  final Set<String> occupied = {};

  @override
  Future<dynamic> post(String path, Map<String, dynamic> body) async {
    posts.add((path, body));
    final m = RegExp(r'^/societies/([^/]+)/appoint-head$').firstMatch(path);
    if (m != null && occupied.contains(m.group(1)) && body['replace'] != true) {
      throw ApiException(409, 'This society already has an active Society Head.', {'code': 'HEAD_EXISTS'});
    }
    if (path.endsWith('/head/reset-password')) {
      return {'email': 'head@example.test', 'emailStatus': 'sent', 'temporaryPassword': 'Reset-Temp-Pass-1'};
    }
    return {'email': body['email'], 'emailStatus': 'sent', 'replaced': body['replace'] == true};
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

Future<_Api> _pump(WidgetTester tester, Map<String, Map<String, dynamic>> heads, {String role = 'organisation_admin', Set<String> occupied = const {}}) async {
  tester.view.physicalSize = const Size(1600, 1000);
  tester.view.devicePixelRatio = 1;
  addTearDown(tester.view.reset);
  final api = _Api(heads)..occupied.addAll(occupied);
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

String? _clipboard;

void _mockClipboard(WidgetTester tester) {
  _clipboard = null;
  tester.binding.defaultBinaryMessenger.setMockMethodCallHandler(SystemChannels.platform, (call) async {
    if (call.method == 'Clipboard.setData') _clipboard = (call.arguments as Map)['text'] as String?;
    return null;
  });
  addTearDown(() => tester.binding.defaultBinaryMessenger.setMockMethodCallHandler(SystemChannels.platform, null));
}

Finder _field(String key) => find.byKey(ValueKey(key));

void main() {
  testWidgets('Appoint Head form validates, posts a temporary password and shows it once with Copy', (tester) async {
    _mockClipboard(tester);
    final api = await _pump(tester, {'soc-a': {'status': 'No Head appointed'}});
    expect(_button(tester, 'Appoint Head').onPressed, isNotNull);
    await tester.tap(find.text('Appoint Head'));
    await tester.pumpAndSettle();
    expect(find.text('Appoint Society Head'), findsOneWidget);
    expect(find.text('Society: Society soc-a'), findsOneWidget);

    // Empty form: every required field explains what is missing, nothing is sent.
    await tester.tap(_field('head-submit'));
    await tester.pumpAndSettle();
    expect(find.text('Enter the full name'), findsOneWidget);
    expect(find.text('Enter a valid email'), findsOneWidget);
    expect(find.text('Use at least 12 characters'), findsOneWidget);
    expect(api.posts, isEmpty);

    await tester.enterText(_field('head-name'), 'New Head');
    await tester.enterText(_field('head-email'), 'new.head@example.test');
    await tester.enterText(_field('head-mobile'), '9876543210');
    await tester.enterText(_field('head-password'), 'Short-1');
    await tester.enterText(_field('head-confirm'), 'Different-1');
    await tester.tap(_field('head-submit'));
    await tester.pumpAndSettle();
    expect(find.text('Use at least 12 characters'), findsOneWidget);
    expect(find.text('Passwords do not match'), findsOneWidget);
    expect(api.posts, isEmpty);

    // Generate fills both fields with a rule-compliant password.
    await tester.tap(_field('head-generate'));
    await tester.pumpAndSettle();
    final generated = tester.widget<TextFormField>(_field('head-password')).controller!.text;
    expect(generated.length, greaterThanOrEqualTo(12));
    expect(tester.widget<TextFormField>(_field('head-confirm')).controller!.text, generated);

    final statusLoadsBefore = api.gets.where((p) => p == '/societies/soc-a/head-status').length;
    await tester.tap(_field('head-submit'));
    await tester.pumpAndSettle();
    expect(api.posts.single.$1, '/societies/soc-a/appoint-head');
    expect(api.posts.single.$2['email'], 'new.head@example.test');
    expect(api.posts.single.$2['temporaryPassword'], generated);
    expect(api.posts.single.$2.containsKey('replace'), isFalse);

    // One-time password dialog with Copy.
    expect(find.text('Society Head appointed'), findsOneWidget);
    expect(tester.widget<SelectableText>(_field('one-time-password')).data, generated);
    await tester.tap(find.text('Copy'));
    await tester.pumpAndSettle();
    expect(_clipboard, generated);
    await tester.tap(find.text('Done'));
    await tester.pumpAndSettle();
    expect(find.byKey(const ValueKey('one-time-password')), findsNothing);
    expect(api.gets.where((p) => p == '/societies/soc-a/head-status').length, greaterThan(statusLoadsBefore));
  });

  testWidgets('One active Head: 409 HEAD_EXISTS asks "Replace current Head?" and resends with replace', (tester) async {
    final api = await _pump(tester, {'soc-a': {'status': 'No Head appointed'}}, occupied: {'soc-a'});
    await tester.tap(find.text('Appoint Head'));
    await tester.pumpAndSettle();
    await tester.enterText(_field('head-name'), 'Second Head');
    await tester.enterText(_field('head-email'), 'second@example.test');
    await tester.tap(_field('head-generate'));
    await tester.pumpAndSettle();
    await tester.tap(_field('head-submit'));
    await tester.pumpAndSettle();
    expect(find.text('Replace current Head?'), findsOneWidget);
    await tester.tap(find.widgetWithText(FilledButton, 'Replace'));
    await tester.pumpAndSettle();
    expect(api.posts.length, 2);
    expect(api.posts.last.$2['replace'], true);
    expect(find.text('Society Head replaced'), findsOneWidget);
  });

  testWidgets('Active Head offers Replace and Reset password; pending invitations block duplicates', (tester) async {
    final api = await _pump(tester, {
      'soc-a': {'status': 'Active', 'userId': 'head-1', 'fullName': 'Current Head', 'pendingReplacement': null},
      'soc-b': {'status': 'Invitation pending', 'invitationId': 'inv-b'},
      'soc-c': {'status': 'Active', 'userId': 'head-3', 'fullName': 'Other Head', 'pendingReplacement': {'invitationId': 'inv-c', 'expired': false}},
    });
    expect(_button(tester, 'Invitation Pending').onPressed, isNull);
    expect(_button(tester, 'Replacement Pending').onPressed, isNull);

    await tester.tap(find.text('Replace Head'));
    await tester.pumpAndSettle();
    expect(find.text('Replace Society Head'), findsOneWidget);
    await tester.enterText(_field('head-name'), 'Next Head');
    await tester.enterText(_field('head-email'), 'next@example.test');
    await tester.tap(_field('head-generate'));
    await tester.pumpAndSettle();
    await tester.tap(_field('head-submit'));
    await tester.pumpAndSettle();
    expect(api.posts.single.$1, '/societies/soc-a/appoint-head');
    expect(api.posts.single.$2['replace'], true);
    await tester.tap(find.text('Done'));
    await tester.pumpAndSettle();

    await tester.tap(find.byTooltip('Reset Society Head password').first);
    await tester.pumpAndSettle();
    await tester.tap(find.widgetWithText(FilledButton, 'Reset password'));
    await tester.pumpAndSettle();
    expect(api.posts.last.$1, '/societies/soc-a/head/reset-password');
    expect(find.text('Password reset'), findsOneWidget);
    expect(tester.widget<SelectableText>(_field('one-time-password')).data, 'Reset-Temp-Pass-1');
  });

  testWidgets('Revoke Head requires confirmation', (tester) async {
    // The owning Builder revokes; the Distributor only views Heads.
    final api = await _pump(tester, {'soc-a': {'status': 'Active', 'userId': 'head-1', 'fullName': 'Current Head'}}, role: 'builder_admin');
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

  testWidgets('Distributor only views Society Heads; Builder administrators appoint and replace', (tester) async {
    final heads = {'soc-a': {'status': 'No Head appointed'}, 'soc-b': {'status': 'Active', 'userId': 'head-1'}};
    await _pump(tester, heads, role: 'distributor_admin');
    expect(find.text('Appoint Head'), findsNothing);
    expect(find.text('Replace Head'), findsNothing);
    expect(find.byTooltip('Reset Society Head password'), findsNothing);
    expect(find.byTooltip('Revoke Society Head'), findsNothing);
    expect(find.text('Add Society'), findsNothing); // view only
    expect(find.text('Edit society'), findsNothing);

    await tester.pumpWidget(const SizedBox()); // fresh SocietiesScreen state for the next role
    await _pump(tester, heads, role: 'builder_admin');
    expect(find.text('Appoint Head'), findsOneWidget);
    expect(find.text('Replace Head'), findsOneWidget);
    expect(find.byTooltip('Reset Society Head password'), findsOneWidget);
  });
}
