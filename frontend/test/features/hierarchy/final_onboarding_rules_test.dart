import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:provider/provider.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'package:saark_bms_frontend/core/network/api_client.dart';
import 'package:saark_bms_frontend/main.dart' show activationRouteFor;
import 'package:saark_bms_frontend/features/auth/state/auth_provider.dart';
import 'package:saark_bms_frontend/app/branding/branding_provider.dart';
import 'package:saark_bms_frontend/app/theme/theme_provider.dart';
import 'package:saark_bms_frontend/features/auth/presentation/force_password_change_screen.dart';
import 'package:saark_bms_frontend/features/users/presentation/invitations_screen.dart';
import 'package:saark_bms_frontend/features/operations/presentation/operations_portal_screen.dart';
import 'package:saark_bms_frontend/features/residential/presentation/residential_dashboard_screen.dart';
import 'package:saark_bms_frontend/features/residential/resident_app/resident_theme.dart';
import 'package:saark_bms_frontend/app/app_shell.dart';

/// Final onboarding rules (2026-12-19): forced password change on first
/// sign-in, the Society Head sign-in link and footer, the Invitations page
/// without a Material ancestor error, and the simplified resident home.
class _Api extends ApiClient {
  final Map<String, dynamic> responses;
  final gets = <String>[];
  final posts = <MapEntry<String, Map<String, dynamic>>>[];
  _Api([this.responses = const {}]);

  @override
  Future<dynamic> get(String path) async {
    gets.add(path);
    for (final e in responses.entries) {
      if (path.startsWith(e.key)) return e.value;
    }
    return <dynamic>[];
  }

  @override
  Future<dynamic> post(String path, Map<String, dynamic> body) async {
    posts.add(MapEntry(path, body));
    if (path == '/auth/login') {
      return {
        'accessToken': 'test-token',
        'mustChangePassword': true,
        'user': {
          'id': 'u-head',
          'fullName': 'Fixture Head',
          'mustChangePassword': true,
          'assignments': [
            {'id': 'a-1', 'role': 'society_admin', 'societyId': 's-1'},
          ],
          'workspace': {'portal': 'society_head', 'assignmentId': 'a-1', 'role': 'society_admin', 'societyId': 's-1'},
        },
      };
    }
    return {'changed': true, 'mustChangePassword': false};
  }
}

class _ResidentAuth extends AuthProvider {
  _ResidentAuth(super.api);
  @override
  bool get isAuthenticated => true;
  @override
  String? get activePortal => 'residential';
  @override
  Map<String, dynamic>? get user => {
        'id': 'u-res',
        'fullName': 'Fixture Resident',
        'assignments': [
          {'id': 'r-1', 'role': 'viewer', 'societyId': 's-1', 'flatId': 'f-1'},
        ],
      };
}

class _Brand extends BrandingProvider {
  _Brand({this.distributor = true});
  final bool distributor;
  @override
  bool get ready => true;
  @override
  String get companyName => distributor ? 'Bajaj Industries' : 'SAARK';
  @override
  String? get distributorId => distributor ? 'dist-1' : null;
}

Widget _host(AuthProvider auth, Widget home, {BrandingProvider? brand}) => MultiProvider(
      providers: [
        ChangeNotifierProvider<AuthProvider>.value(value: auth),
        ChangeNotifierProvider<BrandingProvider>.value(value: brand ?? BrandingProvider()),
        ChangeNotifierProvider<ThemeProvider>(create: (_) => ThemeProvider()),
      ],
      child: MaterialApp(home: home),
    );

void main() {
  setUp(() => SharedPreferences.setMockInitialValues({}));

  testWidgets('first sign-in with a temporary password shows "Set your new password" before any workspace', (tester) async {
    final api = _Api();
    final auth = AuthProvider(api);
    await auth.login('head@example.test', 'temporary-pass', portal: 'society_head');
    expect(auth.mustChangePassword, isTrue);
    expect(auth.passwordMinLength, 12); // administrator rule

    await tester.pumpWidget(_host(auth, const AppShell()));
    await tester.pump();
    expect(find.byType(ForcePasswordChangeScreen), findsOneWidget);
    expect(find.text('Set your new password'), findsOneWidget);

    await tester.enterText(find.byKey(const Key('force-current')), 'temporary-pass');
    await tester.enterText(find.byKey(const Key('force-new')), 'short');
    await tester.enterText(find.byKey(const Key('force-confirm')), 'other');
    await tester.tap(find.text('Save and continue'));
    await tester.pump();
    expect(find.text('Use at least 12 characters'), findsOneWidget);
    expect(find.text('Passwords do not match'), findsOneWidget);
    expect(api.posts.where((p) => p.key == '/auth/change-password'), isEmpty);

    await tester.enterText(find.byKey(const Key('force-new')), 'A-much-longer-new-pass');
    await tester.enterText(find.byKey(const Key('force-confirm')), 'A-much-longer-new-pass');
    await tester.tap(find.text('Save and continue'));
    await tester.pump();
    await tester.pump();
    final change = api.posts.singleWhere((p) => p.key == '/auth/change-password');
    expect(change.value['currentPassword'], 'temporary-pass');
    expect(change.value['newPassword'], 'A-much-longer-new-pass');
    expect(auth.mustChangePassword, isFalse);
    expect(find.byType(ForcePasswordChangeScreen), findsNothing);
  });

  testWidgets('Society Head sign-in link opens the login form with the new footer', (tester) async {
    final route = activationRouteFor(const RouteSettings(name: '/society-head'));
    expect(route, isA<MaterialPageRoute<void>>());

    await tester.pumpWidget(_host(AuthProvider(_Api()), const OperationsPortalScreen(startAtLogin: true)));
    await tester.pumpAndSettle();
    expect(find.text('Society Head Login'), findsWidgets); // app bar title and form heading
    expect(find.text('Sign in'), findsOneWidget);
    expect(find.text("Your login is provided by your builder or organisation. Contact them if you can't sign in."), findsOneWidget);
    expect(find.textContaining('Invitation-only'), findsNothing);
  });

  testWidgets('Invitations page renders its text fields without a Material ancestor error', (tester) async {
    tester.view.physicalSize = const Size(1500, 1000);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);
    // Pushed without a Scaffold, the way the tower/flat sheets used to open it.
    await tester.pumpWidget(_host(_ResidentAuth(_Api()), const InvitationsScreen(), brand: _Brand()));
    await tester.pumpAndSettle();
    expect(tester.takeException(), isNull);
    expect(find.byType(TextField), findsWidgets);
  });

  group('Resident home', () {
    setUp(() {
      RType.useGoogleFonts = false;
      addTearDown(() => RType.useGoogleFonts = true);
    });
    const dashboard = MediaQuery(
      data: MediaQueryData(disableAnimations: true),
      child: ResidentialDashboardScreen(),
    );
    final api = _Api({
      '/residential/my-tanks': {'towerName': 'Tower A', 'thresholds': {'fullPercent': 85, 'lowPercent': 25}, 'tanks': []},
      '/residential/my-membership': {'societyId': 's', 'towerId': 't', 'societyName': 'Fixture Society', 'towerName': 'Tower A', 'flatNumber': '101', 'status': 'Approved'},
      '/notices?societyId=s': [],
      '/complaints': [
        {'category': 'Water Supply', 'description': 'Low pressure', 'status': 'In progress'},
      ],
    });

    // 2026-12-21: the demo-data resident home was replaced by the resident
    // module shell, which only shows backend data for the resident's own flat.
    testWidgets('shows resident sections and own home without business data', (tester) async {
      tester.view.physicalSize = const Size(420, 900); // phone
      tester.view.devicePixelRatio = 1;
      addTearDown(tester.view.reset);
      await tester.pumpWidget(_host(_ResidentAuth(api), dashboard, brand: _Brand()));
      await tester.pumpAndSettle();

      expect(find.text('Fixture Society'), findsWidgets);
      expect(find.text('Tower A'), findsWidgets);
      expect(find.textContaining('101'), findsWidgets);
      expect(find.text('Demo readings'), findsNothing);
      // Nothing about the business network or other flats.
      for (final gone in ['Organisation', 'Builder', 'Distributor', 'Water Usage', 'Electricity', 'Equipment', 'Complaints']) {
        expect(find.textContaining(gone), findsNothing, reason: gone);
      }
      // Distributor network: the distributor's name is the brand.
      await tester.tap(find.byTooltip('Open navigation menu'));
      await tester.pumpAndSettle();
      expect(find.text('Bajaj Industries'), findsWidgets);
      for (final label in ['Water Levels', 'Parking System', 'Fire System', 'Home Automation', 'Report Issues', 'Logout']) {
        expect(find.text(label), findsWidgets, reason: label);
      }
    });

    testWidgets('independent network uses the SAARK Living brand; water view has no controls', (tester) async {
      await tester.pumpWidget(_host(_ResidentAuth(api), dashboard, brand: _Brand(distributor: false)));
      await tester.pumpAndSettle();
      await tester.tap(find.byTooltip('Open navigation menu'));
      await tester.pumpAndSettle();
      expect(find.text('SAARK Living'), findsWidgets);
      expect(find.text('Bajaj Industries'), findsNothing);
      await tester.tap(find.text('Water Levels').first);
      await tester.pumpAndSettle();
      expect(find.text('No water tanks are connected for your tower yet'), findsOneWidget);
      expect(find.byType(Switch), findsNothing);
    });
  });
}
