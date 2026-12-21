import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:provider/provider.dart';
import 'package:saark_bms_frontend/core/network/api_client.dart';
import 'package:saark_bms_frontend/features/auth/state/auth_provider.dart';
import 'package:saark_bms_frontend/app/branding/branding_provider.dart';
import 'package:saark_bms_frontend/app/theme/theme_provider.dart';
import 'package:saark_bms_frontend/features/hierarchy/presentation/widgets/business_onboarding_dialog.dart';
import 'package:saark_bms_frontend/features/distribution/presentation/widgets/distributor_shell.dart';

/// Distributor-network API double. Shapes follow the real `/organisations` and
/// `/builders` responses (adminStatus, optional city, parent ids).
class _NetworkApi extends ApiClient {
  _NetworkApi({this.failOnboardingWith, int fillerOrganisations = 16}) {
    organisations.addAll([
      for (var i = 0; i < fillerOrganisations; i++)
        {'id': 'org-$i', 'name': 'Filler Org $i', 'city': null, 'adminStatus': 'none', 'parentOrganisationId': null},
    ]);
  }

  final ApiException? failOnboardingWith;
  final posts = <MapEntry<String, Map<String, dynamic>>>[];
  int organisationListCalls = 0;

  final organisations = <Map<String, dynamic>>[
    {'id': 'org-active', 'name': 'Alpha Org', 'city': 'Pune', 'adminStatus': 'active', 'parentOrganisationId': null},
    {'id': 'org-none', 'name': 'Beta Org', 'city': null, 'adminStatus': 'none', 'parentOrganisationId': null},
    {'id': 'org-sub', 'name': 'Gamma Sub', 'city': '', 'adminStatus': 'invited', 'parentOrganisationId': 'org-active', 'isSubOrganisation': true},
  ];
  final builders = <Map<String, dynamic>>[
    {'id': 'bld-lead', 'name': 'Delta Builders', 'city': 'Mumbai', 'adminStatus': 'replacement_pending', 'parentBuilderId': null},
    {'id': 'bld-sub', 'name': 'Epsilon Homes', 'city': 'Nashik', 'adminStatus': 'none', 'parentBuilderId': 'bld-lead'},
  ];

  @override
  Future<dynamic> get(String path) async {
    if (path == '/organisations') {
      organisationListCalls++;
      return organisations;
    }
    if (path == '/builders') return builders;
    if (path == '/admin/invitations/allowed-business-types') {
      return {
        'types': [
          {'type': 'ORGANISATION', 'label': 'Organisation', 'allowed': true},
          {'type': 'BUILDER', 'label': 'Builder', 'allowed': true},
        ],
      };
    }
    if (path.startsWith('/distributors/')) return {'id': 'dist-1', 'name': 'Network Brand'};
    return [];
  }

  @override
  Future<dynamic> post(String path, Map<String, dynamic> body) async {
    posts.add(MapEntry(path, body));
    if (path == '/organisations') {
      final created = {'id': 'org-new', 'adminStatus': 'none', 'parentOrganisationId': null, ...body};
      organisations.add(created);
      return created;
    }
    if (path == '/admin/invitations/create-business-with-admin') {
      if (failOnboardingWith != null) throw failOnboardingWith!;
      final business = Map<String, dynamic>.from(body['business'] as Map);
      final created = {
        'id': 'new-${organisations.length + builders.length}',
        'name': business['name'],
        'city': business['city'],
        'adminStatus': 'invited',
        'sentAt': DateTime.now().toIso8601String(),
        'inviteeEmail': (body['admin'] as Map)['email'],
        'parentOrganisationId': null,
        'parentBuilderId': null,
      };
      (body['businessType'] == 'BUILDER' ? builders : organisations).add(created);
      return {
        'business': created,
        'invitation': {'id': 'inv-new', 'status': 'Pending'},
        'invitationEmailStatus': 'sent',
      };
    }
    if (path == '/admin/invitations/invite-admin-to-existing-business') {
      return {
        'invitation': {'id': 'inv-1', 'status': 'Pending'},
        'invitationEmailStatus': 'sent',
      };
    }
    return {'id': 'x', ...body};
  }
}

class _DistributorAuth extends AuthProvider {
  _DistributorAuth(super.api);
  @override
  String? get activePortal => 'distributor';
  @override
  Map<String, dynamic>? get workspace =>
      {'portal': 'distributor', 'role': 'distributor_admin', 'distributorId': 'dist-1', 'assignmentId': 'a-1'};
  @override
  Map<String, dynamic>? get user => {'id': 'u-1', 'fullName': 'Distributor Admin'};
}

Widget _app(ApiClient api, Widget home) => MultiProvider(
      providers: [
        ChangeNotifierProvider<AuthProvider>.value(value: _DistributorAuth(api)),
        ChangeNotifierProvider<BrandingProvider>(create: (_) => BrandingProvider()),
        ChangeNotifierProvider<ThemeProvider>(create: (_) => ThemeProvider()),
      ],
      child: MaterialApp(home: home),
    );

Future<void> _openInviteDialog(WidgetTester tester, ApiClient api, {String? initialId}) async {
  tester.view.physicalSize = const Size(1400, 1000);
  tester.view.devicePixelRatio = 1;
  addTearDown(tester.view.reset);
  await tester.pumpWidget(_app(
    api,
    Scaffold(
      body: Builder(
        builder: (c) => TextButton(
          onPressed: () => showDialog(
            context: c,
            builder: (_) => BusinessOnboardingDialog(existingOnly: true, initialExistingBusinessId: initialId),
          ),
          child: const Text('open'),
        ),
      ),
    ),
  ));
  await tester.pumpAndSettle();
  await tester.tap(find.text('open'));
  await tester.pumpAndSettle();
}

void main() {
  group('Invite Administrator dialog', () {
    testWidgets('tapping a row selects it and Continue reaches step 2, then review and send', (tester) async {
      final api = _NetworkApi();
      await _openInviteDialog(tester, api);

      expect(find.byKey(const ValueKey('invite-business-radio-org-none-off')), findsOneWidget);
      await tester.tap(find.byKey(const ValueKey('invite-business-org-none')));
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('invite-business-radio-org-none-on')), findsOneWidget);

      await tester.tap(find.text('Continue'));
      await tester.pumpAndSettle();
      expect(find.text('Select a business'), findsNothing);
      expect(find.text('Full name *'), findsOneWidget);

      await tester.enterText(find.widgetWithText(TextField, 'Full name *'), 'New Admin');
      await tester.enterText(find.widgetWithText(TextField, 'Work email *'), 'admin@example.test');
      await tester.enterText(find.widgetWithText(TextField, 'Mobile * (10 digits)'), '9000000000');
      await tester.tap(find.text('Continue'));
      await tester.pumpAndSettle();
      expect(find.text('Name: Beta Org'), findsOneWidget);

      await tester.tap(find.text('Send invite'));
      await tester.pumpAndSettle();
      final invite = api.posts.singleWhere((p) => p.key == '/admin/invitations/invite-admin-to-existing-business');
      expect(invite.value['businessType'], 'ORGANISATION');
      expect(invite.value['businessId'], 'org-none');
      expect(invite.value.containsKey('replace'), isFalse);
      expect(find.text('Invitation sent to admin@example.test.'), findsOneWidget);
      expect(find.text('Beta Org will become Active when New Admin sets up their account.'), findsOneWidget);
    });

    testWidgets('Continue without a selection explains what is missing', (tester) async {
      await _openInviteDialog(tester, _NetworkApi());
      await tester.tap(find.text('Continue'));
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('invite-business-error')), findsOneWidget);
      expect(find.text('Full name *'), findsNothing);
    });

    testWidgets('lead builders are listed with type labels; sub-builders have no login and are not listed', (tester) async {
      await _openInviteDialog(tester, _NetworkApi());
      expect(find.text('Builders (1)'), findsOneWidget);
      await tester.tap(find.byKey(const ValueKey('invite-filter-BUILDER')));
      await tester.pumpAndSettle();
      expect(find.text('Delta Builders'), findsOneWidget);
      expect(find.text('Builder · Mumbai'), findsOneWidget);
      expect(find.text('Epsilon Homes'), findsNothing);
      expect(find.text('Sub-builder · Nashik'), findsNothing);
      expect(find.text('Alpha Org'), findsNothing);
    });

    testWidgets('status labels read as plain words and missing cities show no dash', (tester) async {
      await _openInviteDialog(tester, _NetworkApi());
      // 16 filler + Alpha + Beta; the sub-organisation Gamma has no login.
      expect(find.text('Organisations (18)'), findsOneWidget);
      expect(find.text('Organisation · Pune'), findsOneWidget);
      // Beta Org has no city: only the type is shown.
      expect(find.descendant(of: find.byKey(const ValueKey('invite-business-org-none')), matching: find.text('Organisation')), findsOneWidget);
      expect(find.textContaining('—'), findsNothing);
      expect(find.text('Administrator active'), findsOneWidget);
      expect(find.text('No administrator'), findsWidgets);
      expect(find.text('active'), findsNothing);
      expect(find.text('none'), findsNothing);
      await tester.enterText(find.byKey(const ValueKey('invite-business-search')), 'gamma');
      await tester.pumpAndSettle();
      expect(find.text('Gamma Sub'), findsNothing); // sub-organisations are never offered
      expect(find.text('invited'), findsNothing);
      expect(businessAdminStatusLabel('invited'), 'Invite pending');
      expect(businessAdminStatusLabel('replacement_pending'), 'Replacement pending');
      expect(businessAdminStatusLabel('pending'), 'Invite pending');
      expect(businessAdminStatusLabel('none'), 'No administrator');
      expect(businessAdminStatusLabel(null), 'No administrator');
    });

    testWidgets('search filters the list', (tester) async {
      await _openInviteDialog(tester, _NetworkApi());
      await tester.enterText(find.byKey(const ValueKey('invite-business-search')), 'mumbai');
      await tester.pumpAndSettle();
      expect(find.text('Delta Builders'), findsOneWidget);
      expect(find.text('Alpha Org'), findsNothing);
      await tester.enterText(find.byKey(const ValueKey('invite-business-search')), 'zzz');
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('invite-business-empty')), findsOneWidget);
    });

    testWidgets('a business with an active administrator shows the replacement note and sends replace', (tester) async {
      final api = _NetworkApi();
      await _openInviteDialog(tester, api, initialId: 'org-active');
      expect(find.byKey(const ValueKey('invite-business-radio-org-active-on')), findsOneWidget);
      expect(find.text('This will replace the current administrator after the new one activates.'), findsOneWidget);
      await tester.tap(find.text('Continue'));
      await tester.pumpAndSettle();
      await tester.enterText(find.widgetWithText(TextField, 'Full name *'), 'Next Admin');
      await tester.enterText(find.widgetWithText(TextField, 'Work email *'), 'next@example.test');
      await tester.enterText(find.widgetWithText(TextField, 'Mobile * (10 digits)'), '9000000001');
      await tester.tap(find.text('Continue'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Send invite'));
      await tester.pumpAndSettle();
      final invite = api.posts.singleWhere((p) => p.key == '/admin/invitations/invite-admin-to-existing-business');
      expect(invite.value['replace'], isTrue);
    });
  });

  group('Invite Administrator = add new business + invite (Distributor)', () {
    Future<void> openShell(WidgetTester tester, _NetworkApi api) async {
      tester.view.physicalSize = const Size(1600, 1200);
      tester.view.devicePixelRatio = 1;
      addTearDown(tester.view.reset);
      await tester.pumpWidget(_app(api, const DistributorShell()));
      await tester.pumpAndSettle();
    }

    Future<void> openNav(WidgetTester tester, String key) async {
      if (find.byKey(ValueKey('nav-$key')).evaluate().isEmpty) {
        await tester.tap(find.text('Business Network'));
        await tester.pumpAndSettle();
      }
      await tester.tap(find.byKey(ValueKey('nav-$key')));
      await tester.pumpAndSettle();
    }

    Future<void> fillNewBusiness(WidgetTester tester, {required String name}) async {
      await tester.enterText(find.widgetWithText(TextField, 'Business name *'), name);
      await tester.enterText(find.widgetWithText(TextField, 'Business email *'), 'office@zeta.test');
      await tester.enterText(find.widgetWithText(TextField, 'Business phone * (10 digits)'), '9000000010');
      await tester.enterText(find.widgetWithText(TextField, 'City *'), 'Pune');
      await tester.tap(find.text('Continue'));
      await tester.pumpAndSettle();
      await tester.enterText(find.widgetWithText(TextField, 'Full name *'), 'Zara Admin');
      await tester.enterText(find.widgetWithText(TextField, 'Work email *'), 'zara@zeta.test');
      await tester.enterText(find.widgetWithText(TextField, 'Mobile * (10 digits)'), '9000000011');
      await tester.tap(find.text('Continue'));
      await tester.pumpAndSettle();
    }

    testWidgets('Organisations page: no Add Organisation; Invite Administrator opens on New business with Organisation pre-selected, 3 steps, correct POST, result, list refresh', (tester) async {
      final api = _NetworkApi(fillerOrganisations: 0);
      await openShell(tester, api);
      await openNav(tester, 'organisations');
      expect(find.byKey(const ValueKey('directory-add')), findsNothing);
      expect(find.text('Add Organisation'), findsNothing);
      final listCallsBefore = api.organisationListCalls;

      await tester.tap(find.byKey(const ValueKey('directory-invite-admin')));
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('onboarding-title')), findsOneWidget);
      final mode = tester.widget<SegmentedButton<bool>>(find.byKey(const ValueKey('onboarding-mode')));
      expect(mode.selected, {true}, reason: 'opens on New business');
      expect(find.byKey(const ValueKey('onboarding-type-radio-ORGANISATION-on')), findsOneWidget);
      expect(find.byKey(const ValueKey('onboarding-type-radio-BUILDER-off')), findsOneWidget);
      expect(find.text('RERA registration · Optional'), findsNothing, reason: 'RERA is Builder only');

      // Step 1 → 2 → 3 (Review) → send.
      await fillNewBusiness(tester, name: 'Zeta Org');
      expect(find.text('Name: Zeta Org'), findsOneWidget);
      expect(find.text('Role: Organisation administrator'), findsOneWidget);
      await tester.tap(find.text('Add business and send invite'));
      await tester.pumpAndSettle();

      final post = api.posts.singleWhere((p) => p.key == '/admin/invitations/create-business-with-admin');
      expect(post.value['businessType'], 'ORGANISATION');
      expect(post.value['business'], {
        'name': 'Zeta Org', 'email': 'office@zeta.test', 'phone': '9000000010', 'city': 'Pune', 'state': 'Maharashtra',
      });
      expect(post.value['admin'], {'fullName': 'Zara Admin', 'email': 'zara@zeta.test', 'mobile': '9000000011'});
      expect(api.posts.where((p) => p.key == '/organisations'), isEmpty, reason: 'never created without an invite');

      expect(find.text('Invitation sent to zara@zeta.test.'), findsOneWidget);
      expect(find.text('Zeta Org will become Active when Zara Admin sets up their account.'), findsOneWidget);
      expect(find.byKey(const ValueKey('onboarding-add-another')), findsOneWidget);
      await tester.tap(find.byKey(const ValueKey('onboarding-done')));
      await tester.pumpAndSettle();

      expect(api.organisationListCalls, greaterThan(listCallsBefore), reason: 'the list refreshed when the dialog closed');
      expect(find.text('Zeta Org'), findsWidgets);
      expect(find.text('Invited · today'), findsOneWidget);
    });

    testWidgets('Builders page: no Add Builder; Invite Administrator pre-selects Builder and offers RERA', (tester) async {
      final api = _NetworkApi(fillerOrganisations: 0);
      await openShell(tester, api);
      await openNav(tester, 'builders');
      expect(find.byKey(const ValueKey('directory-add')), findsNothing);
      expect(find.text('Add Builder'), findsNothing);
      await tester.tap(find.byKey(const ValueKey('directory-invite-admin')));
      await tester.pumpAndSettle();
      expect(tester.widget<SegmentedButton<bool>>(find.byKey(const ValueKey('onboarding-mode'))).selected, {true});
      expect(find.byKey(const ValueKey('onboarding-type-radio-BUILDER-on')), findsOneWidget);
      expect(find.text('RERA registration · Optional'), findsOneWidget);
      await tester.enterText(find.widgetWithText(TextField, 'RERA registration · Optional'), 'P5210001');
      await fillNewBusiness(tester, name: 'Zeta Homes');
      await tester.tap(find.text('Add business and send invite'));
      await tester.pumpAndSettle();
      final post = api.posts.singleWhere((p) => p.key == '/admin/invitations/create-business-with-admin');
      expect(post.value['businessType'], 'BUILDER');
      expect((post.value['business'] as Map)['rera'], 'P5210001');
      expect(api.posts.where((p) => p.key == '/builders'), isEmpty);
    });

    testWidgets('Overview: no Add Organisation / Add Builder; Invite Administrator opens on New business and the type is a required choice', (tester) async {
      final api = _NetworkApi(fillerOrganisations: 0);
      await openShell(tester, api);
      expect(find.byKey(const ValueKey('quick-add_organisation')), findsNothing);
      expect(find.byKey(const ValueKey('quick-add_builder')), findsNothing);
      expect(find.text('Add Organisation'), findsNothing);
      expect(find.text('Add Builder'), findsNothing);
      await tester.tap(find.byKey(const ValueKey('quick-invite_admin')));
      await tester.pumpAndSettle();
      expect(tester.widget<SegmentedButton<bool>>(find.byKey(const ValueKey('onboarding-mode'))).selected, {true});
      expect(find.byKey(const ValueKey('onboarding-type-radio-ORGANISATION-off')), findsOneWidget);
      expect(find.byKey(const ValueKey('onboarding-type-radio-BUILDER-off')), findsOneWidget);
      await tester.tap(find.text('Continue'));
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('onboarding-type-error')), findsOneWidget);
      expect(find.text('Full name *'), findsNothing);
      await tester.tap(find.byKey(const ValueKey('onboarding-type-BUILDER')));
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('onboarding-type-error')), findsNothing);
      expect(find.byKey(const ValueKey('onboarding-type-radio-BUILDER-on')), findsOneWidget);
    });

    testWidgets('People & Access → Administrators and the Invitations page open the same dialog on New business', (tester) async {
      final api = _NetworkApi(fillerOrganisations: 0);
      await openShell(tester, api);
      for (final (nav, button) in const [('users', 'users-invite-administrator'), ('invitations', 'invite-administrator')]) {
        if (find.byKey(ValueKey('nav-$nav')).evaluate().isEmpty) {
          await tester.tap(find.text('People & Access'));
          await tester.pumpAndSettle();
        }
        await tester.tap(find.byKey(ValueKey('nav-$nav')));
        await tester.pumpAndSettle();
        await tester.tap(find.byKey(ValueKey(button)));
        await tester.pumpAndSettle();
        expect(tester.widget<SegmentedButton<bool>>(find.byKey(const ValueKey('onboarding-mode'))).selected, {true}, reason: nav);
        await tester.tap(find.text('Cancel'));
        await tester.pumpAndSettle();
      }
    });

    testWidgets('the Existing business tab still re-invites from the list', (tester) async {
      final api = _NetworkApi();
      await openShell(tester, api);
      await tester.tap(find.byKey(const ValueKey('quick-invite_admin')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('onboarding-mode-existing')));
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('invite-business-search')), findsOneWidget);
      expect(find.text('Organisations (18)'), findsOneWidget);
      await tester.tap(find.byKey(const ValueKey('invite-business-org-active')));
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('invite-replace-note')), findsOneWidget);
      await tester.tap(find.text('Continue'));
      await tester.pumpAndSettle();
      await tester.enterText(find.widgetWithText(TextField, 'Full name *'), 'Next Admin');
      await tester.enterText(find.widgetWithText(TextField, 'Work email *'), 'next@example.test');
      await tester.enterText(find.widgetWithText(TextField, 'Mobile * (10 digits)'), '9000000001');
      await tester.tap(find.text('Continue'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Send invite'));
      await tester.pumpAndSettle();
      final invite = api.posts.singleWhere((p) => p.key == '/admin/invitations/invite-admin-to-existing-business');
      expect(invite.value['businessId'], 'org-active');
      expect(invite.value['replace'], isTrue);
      expect(api.posts.where((p) => p.key == '/admin/invitations/create-business-with-admin'), isEmpty);
    });

    testWidgets('a duplicate (409) is shown in the dialog, which stays on Review', (tester) async {
      final api = _NetworkApi(
        fillerOrganisations: 0,
        failOnboardingWith: ApiException(409, 'A business with this name already exists in your network.'),
      );
      await openShell(tester, api);
      await openNav(tester, 'organisations');
      await tester.tap(find.byKey(const ValueKey('directory-invite-admin')));
      await tester.pumpAndSettle();
      await fillNewBusiness(tester, name: 'Alpha Org');
      await tester.tap(find.text('Add business and send invite'));
      await tester.pumpAndSettle();
      expect(find.text('A business with this name already exists in your network.'), findsOneWidget);
      expect(find.text('Add business and send invite'), findsOneWidget);
      expect(find.byKey(const ValueKey('onboarding-result-title')), findsNothing);
    });

    testWidgets('Add another returns to step 1 with the type kept and the form cleared', (tester) async {
      final api = _NetworkApi(fillerOrganisations: 0);
      await openShell(tester, api);
      await openNav(tester, 'organisations');
      await tester.tap(find.byKey(const ValueKey('directory-invite-admin')));
      await tester.pumpAndSettle();
      await fillNewBusiness(tester, name: 'Zeta Org');
      await tester.tap(find.text('Add business and send invite'));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('onboarding-add-another')));
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('onboarding-type-radio-ORGANISATION-on')), findsOneWidget);
      expect(tester.widget<TextField>(find.widgetWithText(TextField, 'Business name *')).controller!.text, isEmpty);
    });
  });
}
