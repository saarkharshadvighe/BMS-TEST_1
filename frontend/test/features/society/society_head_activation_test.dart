// Regression: opening a Society Head invitation link ("…/#/activate-account?token=…")
// showed the previously signed-in user's ORGANISATION dashboard. On the web the
// browser path overrides initialRoute and includes the query string, which
// never matched the `routes` map, so Flutter fell back to "/" (the signed-in
// user's workspace). These tests cover the route parsing, the invited-role
// routing, the "signed in as …" prompt and the network brand.
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:provider/provider.dart';

import 'package:saark_bms_frontend/core/network/api_client.dart';
import 'package:saark_bms_frontend/main.dart' show activationRouteFor;
import 'package:saark_bms_frontend/features/auth/state/auth_provider.dart';
import 'package:saark_bms_frontend/app/branding/branding_provider.dart';
import 'package:saark_bms_frontend/app/theme/theme_provider.dart';
import 'package:saark_bms_frontend/features/auth/presentation/activate_invitation_screen.dart';
import 'package:saark_bms_frontend/features/distribution/presentation/distributor_portal_screen.dart';
import 'package:saark_bms_frontend/features/operations/presentation/operations_portal_screen.dart';
import 'package:saark_bms_frontend/features/hierarchy/presentation/organisation_portal_screen.dart';

class _Api extends ApiClient {
  _Api(this.verify);
  final Map<String, dynamic> verify;
  final List<MapEntry<String, dynamic>> posts = [];
  @override
  Future<dynamic> get(String path) async => <dynamic>[];
  @override
  Future<dynamic> post(String path, Map<String, dynamic> body) async {
    posts.add(MapEntry(path, body));
    if (path == '/invitations/verify') return verify;
    return <String, dynamic>{};
  }
}

/// Optionally signed in as a previous user (e.g. the Organisation admin who appointed the head).
class _Auth extends AuthProvider {
  _Auth(super.api, {String? signedInEmail}) : _email = signedInEmail;
  String? _email;
  bool loggedOut = false;
  @override
  bool get isAuthenticated => _email != null;
  @override
  Map<String, dynamic>? get user => _email == null ? null : {'id': 'u-prev', 'email': _email};
  @override
  Future<void> logout() async {
    _email = null;
    loggedOut = true;
    notifyListeners();
  }
}

const _previousWorkspace = 'PREVIOUS USER ORGANISATION DASHBOARD';

Map<String, dynamic> _headInvite({bool network = true, String? email}) => {
      'role': 'society_admin',
      'companyName': 'Head Person',
      'email': email ?? 'head@example.test',
      'societyId': 'soc-1',
      'inDistributorNetwork': network,
      'brandName': network ? 'Bajaj Industries' : 'SAARK BMS',
    };

/// The app's real routing: "/" is the (possibly signed-in) home, the email link
/// is the initial route with its query string.
Future<void> _pumpApp(WidgetTester tester, AuthProvider auth, {String initialRoute = '/activate-account?token=fixture'}) async {
  tester.view.physicalSize = const Size(1400, 1000);
  tester.view.devicePixelRatio = 1;
  addTearDown(tester.view.reset);
  await tester.pumpWidget(MultiProvider(
    providers: [
      ChangeNotifierProvider<AuthProvider>.value(value: auth),
      ChangeNotifierProvider<BrandingProvider>(create: (_) => BrandingProvider()),
      ChangeNotifierProvider<ThemeProvider>(create: (_) => ThemeProvider()),
    ],
    child: MaterialApp(
      initialRoute: initialRoute,
      onGenerateRoute: (s) => activationRouteFor(s),
      home: const Scaffold(body: Text(_previousWorkspace)),
    ),
  ));
  await tester.pumpAndSettle();
}

Future<void> _activate(WidgetTester tester) async {
  for (var i = 0; i < 2; i++) {
    await tester.enterText(find.byType(TextField).at(i), 'fixture-password');
  }
  await tester.tap(find.byType(CheckboxListTile));
  await tester.pumpAndSettle();
  await tester.tap(find.widgetWithText(FilledButton, 'Activate'));
  await tester.pumpAndSettle();
}

void main() {
  test('the email link path matches with or without a query string; other paths do not', () {
    final route = activationRouteFor(const RouteSettings(name: '/activate-account?token=abc123'));
    expect(route, isNotNull);
    expect(activationRouteFor(const RouteSettings(name: '/activate?token=abc123')), isNotNull);
    expect(activationRouteFor(const RouteSettings(name: '/')), isNull);
    expect(activationRouteFor(const RouteSettings(name: '/organisation')), isNull);
  });

  testWidgets('the invitation link opens the activation page (with its token), not the signed-in home', (tester) async {
    final api = _Api(_headInvite());
    await _pumpApp(tester, _Auth(api));
    expect(find.byType(ActivateInvitationScreen), findsOneWidget);
    expect(find.text(_previousWorkspace), findsNothing);
    expect(api.posts.first.key, '/invitations/verify');
    expect(api.posts.first.value['token'], 'fixture');
  });

  testWidgets('Society Head in a Distributor network → Society Head portal, never the Organisation/Distributor portal', (tester) async {
    final api = _Api(_headInvite(network: true));
    await _pumpApp(tester, _Auth(api));
    await _activate(tester);
    await tester.tap(find.widgetWithText(FilledButton, 'Sign in'));
    await tester.pumpAndSettle();
    expect(find.byType(OperationsPortalScreen), findsOneWidget);
    expect(find.byType(OrganisationPortalScreen), findsNothing);
    expect(find.byType(DistributorPortalScreen), findsNothing);
    expect(find.text(_previousWorkspace), findsNothing);
  });

  testWidgets('another user signed in: "continue as new user" prompt with no way back to their workspace', (tester) async {
    final api = _Api(_headInvite());
    final auth = _Auth(api, signedInEmail: 'org-admin@example.test');
    await _pumpApp(tester, auth);
    expect(find.byKey(const ValueKey('activation-signed-in-as')), findsOneWidget);
    expect(find.text('Cancel'), findsNothing);
    expect(find.text(_previousWorkspace), findsNothing);

    await tester.tap(find.byKey(const ValueKey('activation-continue-as-new-user')));
    await tester.pumpAndSettle();
    expect(auth.loggedOut, isTrue);
    await _activate(tester);
    await tester.tap(find.widgetWithText(FilledButton, 'Sign in'));
    await tester.pumpAndSettle();
    expect(find.byType(OperationsPortalScreen), findsOneWidget);
  });

  testWidgets('the invited account itself may stay signed in (existing-account activation)', (tester) async {
    final api = _Api(_headInvite(email: 'head@example.test'));
    await _pumpApp(tester, _Auth(api, signedInEmail: 'HEAD@example.test'));
    expect(find.byKey(const ValueKey('activation-signed-in-as')), findsNothing);
    expect(find.widgetWithText(FilledButton, 'Activate'), findsOneWidget);
  });

  testWidgets('Distributor-network society: the Distributor brand on the activation page', (tester) async {
    await _pumpApp(tester, _Auth(_Api(_headInvite(network: true))));
    expect(tester.widget<Text>(find.byKey(const ValueKey('activation-brand-panel'))).data, 'Set up your\nBajaj Industries account.');
    expect(find.text("You're joining Bajaj Industries as Society Head of Head Person"), findsOneWidget);
  });

  testWidgets('independent society: SAARK BMS brand on the activation page', (tester) async {
    await _pumpApp(tester, _Auth(_Api(_headInvite(network: false))));
    expect(tester.widget<Text>(find.byKey(const ValueKey('activation-brand-panel'))).data, 'Set up your\nSAARK BMS account.');
  });

  testWidgets('Staff/Technician invites (no portal yet) return to the start page, not a business portal', (tester) async {
    final api = _Api({'role': 'technician', 'companyName': 'Tech', 'email': 't@example.test', 'inDistributorNetwork': true, 'brandName': 'Bajaj Industries'});
    await _pumpApp(tester, _Auth(api));
    await _activate(tester);
    await tester.tap(find.widgetWithText(FilledButton, 'Sign in'));
    await tester.pumpAndSettle();
    expect(find.byType(DistributorPortalScreen), findsNothing);
    expect(find.byType(OrganisationPortalScreen), findsNothing);
    expect(find.text(_previousWorkspace), findsOneWidget); // the root (signed out) page
  });
}
