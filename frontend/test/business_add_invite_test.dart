import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:provider/provider.dart';
import 'package:saark_bms_frontend/core/api_client.dart';
import 'package:saark_bms_frontend/providers/auth_provider.dart';
import 'package:saark_bms_frontend/providers/branding_provider.dart';
import 'package:saark_bms_frontend/providers/theme_provider.dart';
import 'package:saark_bms_frontend/widgets/business_onboarding_dialog.dart';
import 'package:saark_bms_frontend/widgets/distributor_shell.dart';

/// Distributor-network API double. Shapes follow the real `/organisations` and
/// `/builders` responses (adminStatus, optional city, parent ids).
class _NetworkApi extends ApiClient {
  _NetworkApi({this.failCreateWith, int fillerOrganisations = 16}) {
    organisations.addAll([
      for (var i = 0; i < fillerOrganisations; i++)
        {'id': 'org-$i', 'name': 'Filler Org $i', 'city': null, 'adminStatus': 'none', 'parentOrganisationId': null},
    ]);
  }

  final ApiException? failCreateWith;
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
      if (failCreateWith != null) throw failCreateWith!;
      final created = {'id': 'org-new', 'adminStatus': 'none', 'parentOrganisationId': null, ...body};
      organisations.add(created);
      return created;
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
      expect(find.text('Invitation sent to New Admin'), findsOneWidget);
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

  group('Distributor Add Organisation page', () {
    Future<void> openAddPage(WidgetTester tester, _NetworkApi api) async {
      tester.view.physicalSize = const Size(1600, 1200);
      tester.view.devicePixelRatio = 1;
      addTearDown(tester.view.reset);
      await tester.pumpWidget(_app(api, const DistributorShell()));
      await tester.pumpAndSettle();
      if (find.byKey(const ValueKey('nav-organisations')).evaluate().isEmpty) {
        await tester.tap(find.text('Business Network'));
        await tester.pumpAndSettle();
      }
      await tester.tap(find.byKey(const ValueKey('nav-organisations')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('directory-add')));
      await tester.pumpAndSettle();
      await tester.enterText(find.widgetWithText(TextFormField, 'Organisation Name *'), 'Zeta Org');
      final submit = find.byKey(const ValueKey('form-submit'));
      await tester.ensureVisible(submit);
      await tester.tap(submit);
      await tester.pumpAndSettle();
    }

    testWidgets('saves, returns to the refreshed list and offers to invite the administrator', (tester) async {
      final api = _NetworkApi(fillerOrganisations: 0);
      await openAddPage(tester, api);
      final create = api.posts.singleWhere((p) => p.key == '/organisations');
      expect(create.value['name'], 'Zeta Org');
      expect(create.value['distributorId'], 'dist-1');
      expect(create.value.containsKey('parentOrganisationId'), isFalse);

      expect(find.byKey(const ValueKey('form-submit')), findsNothing, reason: 'the page closed');
      expect(api.organisationListCalls, greaterThanOrEqualTo(2), reason: 'the list reloaded');
      expect(find.text('Zeta Org'), findsWidgets);
      expect(find.text('Organisation "Zeta Org" created'), findsOneWidget);

      await tester.tap(find.text('Invite administrator now'));
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('onboarding-title')), findsOneWidget);
      expect(find.byKey(const ValueKey('invite-business-radio-org-new-on')), findsOneWidget);
    });

    testWidgets('an API failure is shown on the form and the page stays open', (tester) async {
      final api = _NetworkApi(
        failCreateWith: ApiException(409, 'An organisation with this name already exists'),
      );
      await openAddPage(tester, api);
      expect(find.byKey(const ValueKey('form-submit')), findsOneWidget);
      expect(
        find.descendant(
          of: find.byKey(const ValueKey('form-error')),
          matching: find.text('An organisation with this name already exists'),
        ),
        findsOneWidget,
      );
    });
  });
}
