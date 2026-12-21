import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:provider/provider.dart';

import 'package:saark_bms_frontend/core/network/api_client.dart';
import 'package:saark_bms_frontend/features/auth/state/auth_provider.dart';
import 'package:saark_bms_frontend/app/branding/branding_provider.dart';
import 'package:saark_bms_frontend/app/theme/theme_provider.dart';
import 'package:saark_bms_frontend/features/auth/presentation/activate_invitation_screen.dart';
import 'package:saark_bms_frontend/features/users/presentation/invitations_screen.dart';
import 'package:saark_bms_frontend/features/hierarchy/presentation/organisation_portal_screen.dart';
import 'package:saark_bms_frontend/features/hierarchy/presentation/widgets/business_onboarding_dialog.dart';
import 'package:saark_bms_frontend/features/hierarchy/presentation/widgets/business_role_config.dart';
import 'package:saark_bms_frontend/features/distribution/presentation/widgets/distributor_shell.dart';

class _Api extends ApiClient {
  _Api({this.pendingJoin = 0, this.verify});
  int pendingJoin;
  final Map<String, dynamic>? verify;
  final List<String> gets = [];
  final List<String> posts = [];

  @override
  Future<dynamic> get(String path) async {
    gets.add(path);
    if (path == '/distributor/join-requests') {
      return [
        for (var i = 0; i < pendingJoin; i++)
          {'id': 'jr-$i', 'status': 'PENDING', 'businessType': 'ORGANISATION', 'businessName': 'Joining Org $i', 'city': 'Pune', 'applicantName': 'Applicant', 'applicantEmail': 'applicant@example.test', 'applicantPhone': '0000000000'},
        {'id': 'jr-old', 'status': 'APPROVED', 'businessType': 'BUILDER', 'businessName': 'Old Builder', 'city': 'Pune', 'applicantName': 'Applicant', 'applicantEmail': 'old@example.test', 'applicantPhone': '0000000000'},
      ];
    }
    if (path.startsWith('/admin/invitations/allowed-business-types')) return ['ORGANISATION', 'BUILDER'];
    return <dynamic>[];
  }

  @override
  Future<dynamic> post(String path, Map<String, dynamic> body) async {
    posts.add(path);
    if (path.endsWith('/approve')) {
      pendingJoin = 0;
      return {'approved': true};
    }
    if (path == '/invitations/verify') return verify;
    return <String, dynamic>{};
  }
}

class _Auth extends AuthProvider {
  _Auth(super.api, [this._ws]);
  final Map<String, dynamic>? _ws;
  @override
  String? get activePortal => _ws?['portal']?.toString();
  @override
  Map<String, dynamic>? get workspace => _ws;
  @override
  Map<String, dynamic>? get user => _ws == null ? null : {'id': 'u-1', 'fullName': 'Test Admin'};
}

Future<void> _pump(WidgetTester tester, AuthProvider auth, Widget home) async {
  tester.view.physicalSize = const Size(1600, 1100);
  tester.view.devicePixelRatio = 1;
  addTearDown(tester.view.reset);
  await tester.pumpWidget(MultiProvider(
    providers: [
      ChangeNotifierProvider<AuthProvider>.value(value: auth),
      ChangeNotifierProvider<BrandingProvider>(create: (_) => BrandingProvider()),
      ChangeNotifierProvider<ThemeProvider>(create: (_) => ThemeProvider()),
    ],
    child: MaterialApp(home: home),
  ));
  await tester.pumpAndSettle();
}

const _distributorWs = {'portal': 'distributor', 'role': 'distributor_admin', 'distributorId': 'dist-1'};

void main() {
  group('Join requests for the Distributor', () {
    testWidgets('sidebar item with pending badge, Overview row, Approve refreshes the count', (tester) async {
      final api = _Api(pendingJoin: 1);
      await _pump(tester, _Auth(api, _distributorWs), const DistributorShell());
      if (find.byKey(const ValueKey('nav-join_requests')).evaluate().isEmpty) {
        await tester.tap(find.text('Business Network'));
        await tester.pumpAndSettle();
      }

      expect(find.byKey(const ValueKey('nav-join_requests')), findsOneWidget);
      expect(find.descendant(of: find.byKey(const ValueKey('nav-badge-join_requests')), matching: find.text('1')), findsOneWidget);
      expect(find.text('Join requests (1)'), findsOneWidget);

      await tester.tap(find.byKey(const ValueKey('attention-join-requests')));
      await tester.pumpAndSettle();
      expect(find.text('Joining Org 0 (Organisation)'), findsOneWidget);
      expect(find.widgetWithText(FilledButton, 'Approve'), findsOneWidget);
      expect(find.text('Reject'), findsWidgets);

      await tester.tap(find.widgetWithText(FilledButton, 'Approve'));
      await tester.pumpAndSettle();
      expect(api.posts, contains('/distributor/join-requests/jr-0/approve'));
      expect(find.byKey(const ValueKey('nav-badge-join_requests')), findsNothing);
    });

    testWidgets('Overview shows "Join requests (0)" even when nothing is pending', (tester) async {
      await _pump(tester, _Auth(_Api(), _distributorWs), const DistributorShell());
      expect(find.text('Join requests (0)'), findsOneWidget);
      expect(find.byKey(const ValueKey('nav-badge-join_requests')), findsNothing);
    });

    test('Join requests are not in any Organisation/Builder menu', () {
      expect(businessTabsFor(BusinessRole.distributor), contains('join_requests'));
      for (final role in [BusinessRole.organisation, BusinessRole.subOrganisation, BusinessRole.builder, BusinessRole.subBuilder]) {
        expect(businessTabsFor(role), isNot(contains('join_requests')), reason: '$role');
      }
    });
  });

  group('Activation "Sign in" sends each business to the right portal', () {
    for (final (role, network, expected) in [
      ('organisation_admin', true, 'Distributor portal'),
      ('organisation_admin', false, 'SAARK Organisation Portal'),
      ('builder_admin', true, 'Distributor portal'),
      ('subbuilder_admin', false, 'Builder Portal'),
    ]) {
      testWidgets('$role, network=$network → $expected', (tester) async {
        final api = _Api(verify: {'role': role, 'companyName': 'Biz', 'inDistributorNetwork': network});
        await _pump(tester, _Auth(api), const ActivateInvitationScreen(initialToken: 'fixture'));
        for (var i = 0; i < 2; i++) {
          await tester.enterText(find.byType(TextField).at(i), 'fixture-password');
        }
        await tester.tap(find.byType(CheckboxListTile));
        await tester.pumpAndSettle();
        await tester.tap(find.widgetWithText(FilledButton, 'Activate'));
        await tester.pumpAndSettle();
        await tester.tap(find.widgetWithText(FilledButton, 'Sign in'));
        await tester.pumpAndSettle();
        expect(find.text(expected), findsOneWidget);
      });
    }
  });

  testWidgets('Organisation sign-up shows plain validation messages and never calls the API', (tester) async {
    final api = _Api();
    await _pump(tester, _Auth(api), const OrganisationPortalScreen());
    await tester.tap(find.text('Sign up'));
    await tester.pumpAndSettle();
    Finder field(String label) => find.widgetWithText(TextField, label);
    Future<void> submit() async {
      await tester.ensureVisible(find.widgetWithText(FilledButton, 'Create Organisation'));
      await tester.pumpAndSettle();
      await tester.tap(find.widgetWithText(FilledButton, 'Create Organisation'));
      await tester.pumpAndSettle();
    }

    await submit();
    expect(find.text('Enter the organisation name'), findsOneWidget);
    await tester.enterText(field('Organisation name'), 'Acme');
    await submit();
    expect(find.text('Enter your full name'), findsOneWidget);
    await tester.enterText(field('Administrator full name'), 'Test Person');
    await tester.enterText(field('Email'), 'not-an-email');
    await submit();
    expect(find.text('Enter a valid email'), findsOneWidget);
    await tester.enterText(field('Email'), 'person@example.test');
    await tester.enterText(field('Username'), 'has space');
    await submit();
    expect(find.text("Username can't contain spaces"), findsOneWidget);
    await tester.enterText(field('Username'), 'person');
    await tester.enterText(field('Password (12+ characters)'), 'short');
    await submit();
    expect(find.text('Password must be at least 12 characters'), findsOneWidget);
    expect(api.posts, isEmpty);
  });

  testWidgets('Invitations list reloads when the onboarding dialog closes without a result', (tester) async {
    final api = _Api();
    await _pump(tester, _Auth(api, _distributorWs), const Scaffold(body: InvitationsScreen()));
    final before = api.gets.where((p) => p.startsWith('/admin/invitations') && !p.contains('allowed')).length;
    await tester.tap(find.byKey(const ValueKey('invite-administrator')));
    await tester.pumpAndSettle();
    expect(find.byType(BusinessOnboardingDialog), findsOneWidget);
    Navigator.of(tester.element(find.byType(BusinessOnboardingDialog))).pop();
    await tester.pumpAndSettle();
    final after = api.gets.where((p) => p.startsWith('/admin/invitations') && !p.contains('allowed')).length;
    expect(after, greaterThan(before));
  });
}
