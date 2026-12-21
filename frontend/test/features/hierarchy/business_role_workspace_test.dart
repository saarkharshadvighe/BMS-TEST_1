import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:provider/provider.dart';

import 'package:saark_bms_frontend/core/network/api_client.dart';
import 'package:saark_bms_frontend/features/auth/state/auth_provider.dart';
import 'package:saark_bms_frontend/app/branding/branding_provider.dart';
import 'package:saark_bms_frontend/app/theme/theme_provider.dart';
import 'package:saark_bms_frontend/features/hierarchy/presentation/widgets/builder_shell.dart';
import 'package:saark_bms_frontend/shared/ui/business_dashboard_kit.dart';
import 'package:saark_bms_frontend/features/hierarchy/presentation/builder_form_screen.dart';
import 'package:saark_bms_frontend/features/hierarchy/presentation/organisation_form_screen.dart';
import 'package:saark_bms_frontend/features/hierarchy/presentation/widgets/business_onboarding_dialog.dart';
import 'package:saark_bms_frontend/features/hierarchy/presentation/hierarchy_explorer_screen.dart';
import 'package:saark_bms_frontend/features/hierarchy/presentation/widgets/business_role_config.dart';
import 'package:saark_bms_frontend/features/hierarchy/presentation/widgets/organisation_shell.dart';

Set<String> _navKeys(BusinessRole role) {
  final keys = <String>{};
  void walk(List<BmsNavItem> items) {
    for (final i in items) {
      keys.add(i.key);
      walk(i.children);
    }
  }

  walk(businessNavFor(role));
  return keys;
}

List<String> _actions(BusinessRole role) =>
    businessQuickActionsFor(role).map((a) => a.label).toList();

const _childRoles = [
  BusinessRole.organisation,
  BusinessRole.subOrganisation,
  BusinessRole.builder,
  BusinessRole.subBuilder,
];

class _ScopedApi extends ApiClient {
  _ScopedApi({this.subOrgsUsed = 0});
  final int subOrgsUsed;
  final List<String> calls = [];
  final List<MapEntry<String, dynamic>> posts = [];
  @override
  Future<dynamic> post(String path, Map<String, dynamic> body) async {
    posts.add(MapEntry(path, body));
    return <String, dynamic>{'id': 'new-1', ...body};
  }

  @override
  Future<dynamic> get(String path) async {
    calls.add(path);
    if (path == '/builders/b-1') {
      return <String, dynamic>{'id': 'b-1', 'name': 'Lead Builder', 'parentBuilderId': null, 'organisationId': 'org-1'};
    }
    if (path == '/hierarchy/network') {
      Map<String, dynamic> n(String type, String id, String name, Map<String, int> c, [List<Map<String, dynamic>> ch = const []]) =>
          {'type': type, 'id': id, 'name': name, 'isEnabled': true, 'adminStatus': type == 'organisation' ? null : 'Active', 'counts': c, 'children': ch};
      return n('organisation', 'org-1', 'Acme Org', {'subBusinesses': 1, 'societies': 1, 'towers': 1, 'flats': 4, 'residents': 3, 'devices': 2, 'openIssues': 1}, [
        n('builder', 'b-1', 'Lead Builder', {'subBusinesses': 0, 'societies': 1, 'towers': 1, 'flats': 4, 'residents': 3, 'devices': 2, 'openIssues': 1}, [
          n('society', 'soc-1', 'Palm Society', {'towers': 1, 'flats': 4, 'residents': 3, 'devices': 2, 'openIssues': 1}),
        ]),
      ]);
    }
    if (path == '/organisations/org-1') {
      return <String, dynamic>{'id': 'org-1', 'name': 'Acme Org', 'distributorId': 'dist-1', 'parentOrganisationId': null};
    }
    if (path == '/organisations/ind-1') {
      return <String, dynamic>{'id': 'ind-1', 'name': 'Solo Org', 'distributorId': null, 'parentOrganisationId': null};
    }
    if (path == '/builders/b-2') {
      return <String, dynamic>{'id': 'b-2', 'name': 'Child Builder', 'parentBuilderId': 'b-1', 'parentBuilderName': 'Lead Builder'};
    }
    if (path == '/admin/invitations/allowed-business-types') {
      return {
        'types': [
          {'type': 'SUB_ORGANISATION', 'label': 'Sub-organisation', 'allowed': subOrgsUsed < 5, 'used': subOrgsUsed, 'limit': 5, 'reason': subOrgsUsed >= 5 ? 'Maximum of 5 direct sub-organisations reached' : null},
          {'type': 'BUILDER', 'label': 'Builder', 'allowed': true, 'used': null, 'limit': null},
        ],
      };
    }
    if (path.startsWith('/organisations?parentOrganisationId=')) {
      return [for (var i = 0; i < subOrgsUsed; i++) {'id': 's-$i', 'name': 'Sub $i', 'parentOrganisationId': 'org-1', 'adminStatus': i == 0 ? 'expired' : 'active'}];
    }
    if (path == '/organisations' || path == '/builders') {
      return [
        {'id': 'org-1', 'name': 'Acme Org', 'adminStatus': 'active'},
      ];
    }
    return <dynamic>[];
  }
}

class _AdminAuth extends AuthProvider {
  final Map<String, dynamic> _ws;
  _AdminAuth(super.api, this._ws);
  @override
  String? get activePortal => _ws['portal']?.toString();
  @override
  Map<String, dynamic>? get workspace => _ws;
}

/// Branding as the backend resolves it for the active workspace.
class _Brand extends BrandingProvider {
  _Brand({this.distributor = true});
  final bool distributor;
  @override
  bool get ready => true;
  @override
  String get companyName => distributor ? 'Bajaj Industries' : 'SAARK';
  @override
  String get displayName => distributor ? 'Bajaj Industries BMS' : 'SAARK BMS';
  @override
  String? get distributorId => distributor ? 'dist-1' : null;
  @override
  String? get logoUrl => null;
  @override
  String? get primaryHex => distributor ? '#1D4ED8' : null;
}

Widget _host(AuthProvider auth, Widget child, {BrandingProvider? brand}) => MultiProvider(
      providers: [
        ChangeNotifierProvider<AuthProvider>.value(value: auth),
        ChangeNotifierProvider<BrandingProvider>.value(value: brand ?? BrandingProvider()),
        ChangeNotifierProvider<ThemeProvider>(create: (_) => ThemeProvider()),
      ],
      child: MaterialApp(home: child),
    );

Future<void> _wide(WidgetTester tester) async {
  tester.view.physicalSize = const Size(1600, 1200);
  tester.view.devicePixelRatio = 1;
  addTearDown(tester.view.reset);
}

const _orgAdmin = {'portal': 'organisation', 'role': 'organisation_admin', 'organisationId': 'org-1', 'distributorId': 'dist-1'};

void main() {
  group('business_role_config', () {
    test('Distributor sidebar is unchanged and keeps network directories, projects and invitations', () {
      final keys = _navKeys(BusinessRole.distributor);
      expect(keys, containsAll(['organisations', 'builders', 'join_requests', 'hierarchy', 'projects', 'project_handover', 'invitations', 'devices', 'settings']));
    });

    test('A-D: no network directories, join requests, projects, handover, administrators or invitations list', () {
      for (final role in _childRoles) {
        final tabs = businessTabsFor(role);
        // Final onboarding rules: only the Distributor invites administrators.
        for (final hidden in ['organisations', 'join_requests', 'projects', 'project_handover', 'invitations', 'users']) {
          expect(tabs, isNot(contains(hidden)), reason: '$role must not have $hidden');
        }
        expect(_navKeys(role), containsAll(['overview', 'hierarchy', 'societies', 'towers_flats', 'residential', 'devices', 'equipment_history', 'staff', 'reports', 'activity', 'settings']), reason: '$role');
      }
    });

    test('Business Network children per role', () {
      expect(_navKeys(BusinessRole.organisation), containsAll(['sub_organisations', 'builders']));
      expect(_navKeys(BusinessRole.subOrganisation), allOf(contains('builders'), isNot(contains('sub_organisations'))));
      expect(_navKeys(BusinessRole.builder), allOf(contains('sub_builders'), isNot(contains('builders'))));
      expect(_navKeys(BusinessRole.subBuilder), allOf(isNot(contains('sub_builders')), isNot(contains('builders'))));
    });

    test('quick actions per role: no project or handover actions', () {
      // Organisation / Builder workspaces never invite administrators.
      expect(_actions(BusinessRole.organisation), ['Add Sub-organisation', 'Add Builder', 'Add Society', 'Report Equipment Issue']);
      expect(_actions(BusinessRole.subOrganisation), ['Add Builder', 'Add Society', 'Report Equipment Issue']);
      expect(_actions(BusinessRole.builder), ['Add Sub-builder', 'Add Society', 'Report Equipment Issue']);
      expect(_actions(BusinessRole.subBuilder), ['Add Society', 'Report Equipment Issue']);
      for (final role in _childRoles) {
        expect(_actions(role), isNot(anyOf(contains('Create Project'), contains('Initiate Handover'), contains('Add Organisation'))), reason: '$role');
        for (final a in businessQuickActionsFor(role)) {
          expect(businessTabsFor(role), contains(a.tab), reason: '$role ${a.key} falls back to an allowed tab');
        }
      }
    });

    test('role labels are readable, never raw keys', () {
      expect(businessRoleLabel('organisation_admin'), 'Organisation admin');
      expect(businessRoleLabel('subbuilder_admin'), 'Sub-builder admin');
      expect(businessRoleLabel('anything_else'), 'Administrator');
    });
  });

  testWidgets('Network Organisation admin: Distributor white-label sidebar, scoped dashboard, no project items', (tester) async {
    await _wide(tester);
    final api = _ScopedApi();
    await tester.pumpWidget(_host(_AdminAuth(api, _orgAdmin), const OrganisationShell(), brand: _Brand()));
    await tester.pumpAndSettle();

    // Sidebar header: the Distributor's brand, then "{Business} · Organisation".
    expect(tester.widget<Text>(find.byKey(const ValueKey('sidebar-brand-title'))).data, 'Bajaj Industries');
    expect(tester.widget<Text>(find.byKey(const ValueKey('sidebar-brand-subtitle'))).data, 'Acme Org · Organisation');
    final logo = tester.widget<Container>(find.byKey(const ValueKey('sidebar-brand-logo')));
    expect((logo.decoration as BoxDecoration).color, const Color(0xFF1D4ED8));
    expect(find.text('SAARK BMS'), findsNothing);
    // Top bar keeps "{Business} · Partner of {Distributor}".
    expect(find.text('Acme Org · Partner of Bajaj Industries'), findsOneWidget);

    expect(find.text('0 of 5'), findsOneWidget);
    expect(find.text('Add Sub-organisation'), findsOneWidget);
    for (final gone in ['Projects', 'Project Handover', 'Invitations', 'Create Project', 'Initiate Handover', 'Pending Project Handovers', 'Pending Administrator Invitations', 'Organisations', 'Join requests', 'Invite Administrator', 'Administrators', 'Businesses awaiting an administrator']) {
      expect(find.text(gone), findsNothing, reason: gone);
    }
    expect(find.byKey(const ValueKey('viewing-as-banner')), findsNothing);
    // Data is requested for the organisation's subtree only, and never projects/handovers/invitations.
    expect(api.calls, contains('/organisations?parentOrganisationId=org-1'));
    expect(api.calls.where((c) => c.startsWith('/projects') || c.startsWith('/project-handovers') || c.startsWith('/admin/invitations?')), isEmpty);
    expect(api.calls.where((c) => c == '/organisations' || c == '/builders' || c == '/devices'), isEmpty);
  });

  testWidgets('Independent Organisation keeps SAARK BMS branding with the same subtitle style', (tester) async {
    await _wide(tester);
    final api = _ScopedApi();
    final auth = _AdminAuth(api, {'portal': 'organisation', 'role': 'organisation_admin', 'organisationId': 'ind-1'});
    await tester.pumpWidget(_host(auth, const OrganisationShell(), brand: _Brand(distributor: false)));
    await tester.pumpAndSettle();
    expect(tester.widget<Text>(find.byKey(const ValueKey('sidebar-brand-title'))).data, 'SAARK BMS');
    expect(tester.widget<Text>(find.byKey(const ValueKey('sidebar-brand-subtitle'))).data, 'Solo Org · Organisation');
    expect(find.textContaining('Partner of'), findsNothing);
  });

  testWidgets('Distributor opening a child keeps the banner and its own white-label brand', (tester) async {
    await _wide(tester);
    final api = _ScopedApi();
    final auth = _AdminAuth(api, {'portal': 'distributor', 'role': 'distributor_admin', 'distributorId': 'dist-1'});
    await tester.pumpWidget(_host(auth, Builder(builder: (context) => Scaffold(body: Center(child: FilledButton(
      onPressed: () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => const OrganisationShell(organisationId: 'org-1', organisationName: 'Acme Org'))),
      child: const Text('open'),
    )))), brand: _Brand()));
    await tester.tap(find.text('open'));
    await tester.pumpAndSettle();
    expect(find.byKey(const ValueKey('viewing-as-banner')), findsOneWidget);
    expect(tester.widget<Text>(find.byKey(const ValueKey('sidebar-brand-title'))).data, 'Bajaj Industries');
    expect(tester.widget<Text>(find.byKey(const ValueKey('sidebar-brand-subtitle'))).data, 'Acme Org · Organisation');
  });

  testWidgets('Distributor view-as workspace is View only: no add / edit / approve controls; lists, counts and hierarchy stay visible', (tester) async {
    await _wide(tester);
    final api = _ScopedApi(subOrgsUsed: 2);
    final auth = _AdminAuth(api, {'portal': 'distributor', 'role': 'distributor_admin', 'distributorId': 'dist-1'});
    await tester.pumpWidget(_host(auth, Builder(builder: (context) => Scaffold(body: Center(child: FilledButton(
      onPressed: () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => const OrganisationShell(organisationId: 'org-1', organisationName: 'Acme Org'))),
      child: const Text('open'),
    )))), brand: _Brand()));
    await tester.tap(find.text('open'));
    await tester.pumpAndSettle();

    expect(find.textContaining('Viewing Acme Org as Bajaj Industries · View only'), findsOneWidget);
    // Overview: counts and the network breakdown stay; building actions are gone.
    expect(find.text('Quick Actions'), findsOneWidget);
    expect(find.text('Report Equipment Issue'), findsOneWidget);
    for (final gone in ['Add Sub-organisation', 'Add Builder', 'Add Society', 'Add Sub-builder']) {
      expect(find.text(gone), findsNothing, reason: gone);
    }

    Future<void> open(String group, String key) async {
      if (find.byKey(ValueKey('nav-$key')).evaluate().isEmpty) {
        await tester.tap(find.text(group));
        await tester.pumpAndSettle();
      }
      await tester.tap(find.byKey(ValueKey('nav-$key')));
      await tester.pumpAndSettle();
    }

    await open('Business Network', 'sub_organisations');
    expect(find.text('Sub 0'), findsOneWidget, reason: 'lists stay visible');
    expect(find.byKey(const ValueKey('directory-add')), findsNothing);
    expect(find.byKey(const ValueKey('directory-invite-admin')), findsNothing);
    expect(find.byTooltip('Edit'), findsNothing);
    // Only the header menu of Acme Org itself (its own top-level business);
    // no disable / remove on the Sub-organisation cards below it.
    expect(find.byTooltip('More actions'), findsOneWidget);

    await open('Business Network', 'builders');
    expect(find.byKey(const ValueKey('directory-add')), findsNothing);
    expect(find.text('Add Builder'), findsNothing);

    await open('Properties', 'societies');
    expect(find.text('Add Society'), findsNothing);
    expect(find.text('Edit society'), findsNothing);

    await open('Properties', 'towers_flats');
    expect(find.byKey(const ValueKey('towers-add')), findsNothing);

    await open('Properties', 'residential');
    expect(find.text('Share society code'), findsOneWidget);
    expect(find.text('Add Resident'), findsNothing);

    await open('Business Network', 'hierarchy');
    expect(find.text('Acme Org'), findsWidgets, reason: 'Network Hierarchy stays visible');
    expect(api.posts, isEmpty);
  });

  testWidgets('Sub-builder admin: no Sub-builders, Add Sub-builder, projects or handover', (tester) async {
    await _wide(tester);
    final api = _ScopedApi();
    final auth = _AdminAuth(api, {'portal': 'builder', 'role': 'subbuilder_admin', 'builderId': 'b-2'});
    await tester.pumpWidget(_host(auth, const BuilderShell(builderId: 'b-2', isSubBuilder: true, standalone: true), brand: _Brand()));
    await tester.pumpAndSettle();

    expect(tester.widget<Text>(find.byKey(const ValueKey('sidebar-brand-subtitle'))).data, 'Child Builder · Sub-builder');
    expect(find.text('Child Builder · Partner of Lead Builder'), findsOneWidget);
    for (final gone in ['Sub-builders', 'Add Sub-builder', 'Builders', 'Initiate Handover', 'Create Project', 'Projects', 'Invitations']) {
      expect(find.text(gone), findsNothing, reason: gone);
    }
    expect(find.text('Invite Administrator'), findsNothing);
    expect(api.calls.any((c) => c.startsWith('/builders?')), isFalse);
  });

  testWidgets('A removed route opened directly redirects to Overview', (tester) async {
    await _wide(tester);
    final api = _ScopedApi();
    await tester.pumpWidget(_host(_AdminAuth(api, _orgAdmin), const OrganisationShell(), brand: _Brand()));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const ValueKey('nav-societies')));
    await tester.pumpAndSettle();
    final shell = tester.widget<BusinessWorkspaceShell>(find.byType(BusinessWorkspaceShell));
    expect(shell.selectedKey, 'societies');
    for (final removed in ['projects', 'project_handover', 'invitations']) {
      shell.onSelectTab(removed);
      await tester.pumpAndSettle();
      expect(tester.widget<BusinessWorkspaceShell>(find.byType(BusinessWorkspaceShell)).selectedKey, 'overview', reason: removed);
      tester.widget<BusinessWorkspaceShell>(find.byType(BusinessWorkspaceShell)).onSelectTab('societies');
      await tester.pumpAndSettle();
    }
  });

  group('BusinessOnboardingDialog entry points', () {
    testWidgets('"Add Sub-organisation" quick action pushes the full-page form, locked to the own organisation', (tester) async {
      await _wide(tester);
      final api = _ScopedApi(subOrgsUsed: 2);
      await tester.pumpWidget(_host(_AdminAuth(api, _orgAdmin), const OrganisationShell(), brand: _Brand()));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('quick-add_sub_organisation')));
      await tester.pumpAndSettle();

      // A pushed page (the Distributor's form), not a popup.
      expect(find.byType(OrganisationFormScreen), findsOneWidget);
      expect(find.byType(BusinessOnboardingDialog), findsNothing);
      expect(find.byType(Dialog), findsNothing);
      expect(find.text('Create Sub-organisation'), findsWidgets);
      expect(tester.widget<Text>(find.byKey(const ValueKey('form-usage-line'))).data, '2 of 5 sub-organisations used');
      expect(tester.widget<Text>(find.byKey(const ValueKey('form-scope-line'))).data, 'Under Acme Org · Bajaj Industries network');
      // No parent/distributor dropdown, type chooser or new/existing toggle.
      expect(find.byType(DropdownButtonFormField<String?>), findsNothing);
      expect(find.byType(SegmentedButton<bool>), findsNothing);
      expect(find.byType(ChoiceChip), findsNothing);

      final before = api.calls.where((c) => c == '/admin/invitations/allowed-business-types').length;
      await tester.enterText(find.widgetWithText(TextFormField, 'Organisation Name *'), 'Fresh Sub-org');
      await tester.tap(find.byKey(const ValueKey('form-submit')));
      await tester.pumpAndSettle();
      expect(api.posts.single.key, '/organisations');
      expect(api.posts.single.value['parentOrganisationId'], 'org-1');
      expect(api.posts.single.value['isSubOrganisation'], true);
      expect(find.byType(OrganisationFormScreen), findsNothing); // back on the dashboard
      expect(api.calls.where((c) => c == '/admin/invitations/allowed-business-types').length, greaterThan(before)); // refreshed
    });

    testWidgets('limit reached: Add Sub-organisation is disabled with the reason', (tester) async {
      await _wide(tester);
      final api = _ScopedApi(subOrgsUsed: 5);
      await tester.pumpWidget(_host(_AdminAuth(api, _orgAdmin), const OrganisationShell(), brand: _Brand()));
      await tester.pumpAndSettle();
      final button = tester.widget<OutlinedButton>(find.byKey(const ValueKey('quick-add_sub_organisation')));
      expect(button.onPressed, isNull);
      expect(find.byTooltip('Maximum of 5 direct sub-organisations reached'), findsOneWidget);
      await tester.tap(find.byKey(const ValueKey('quick-add_sub_organisation')), warnIfMissed: false);
      await tester.pumpAndSettle();
      expect(find.byType(BusinessOnboardingDialog), findsNothing);
    });

    testWidgets('Organisation and Builder workspaces have no Invite buttons', (tester) async {
      await _wide(tester);
      final api = _ScopedApi();
      await tester.pumpWidget(_host(_AdminAuth(api, _orgAdmin), const OrganisationShell(), brand: _Brand()));
      await tester.pumpAndSettle();
      Future<void> expectNoInvite(String where) async {
        expect(find.byKey(const ValueKey('quick-invite_admin')), findsNothing, reason: where);
        expect(find.textContaining(RegExp('Invite [Aa]dministrator')), findsNothing, reason: where);
        expect(find.byTooltip('Invite Administrator'), findsNothing, reason: where);
        expect(find.byKey(const ValueKey('nav-invitations')), findsNothing, reason: where);
        expect(find.byKey(const ValueKey('nav-users')), findsNothing, reason: where);
      }
      await expectNoInvite('organisation overview');

      await tester.pumpWidget(_host(_AdminAuth(api, {'portal': 'builder', 'role': 'builder_admin', 'builderId': 'b-1'}),
          const BuilderShell(builderId: 'b-1', standalone: true), brand: _Brand()));
      await tester.pumpAndSettle();
      await expectNoInvite('builder overview');
    });

    testWidgets('generic entry point keeps the New business | Existing business switch and type choice cards', (tester) async {
      await _wide(tester);
      final api = _ScopedApi();
      await tester.pumpWidget(_host(_AdminAuth(api, _orgAdmin), const Scaffold(body: BusinessOnboardingDialog()), brand: _Brand()));
      await tester.pumpAndSettle();
      expect(find.text('New business'), findsOneWidget);
      expect(find.text('Existing business'), findsOneWidget);
      expect(find.byKey(const ValueKey('onboarding-type-SUB_ORGANISATION')), findsOneWidget);
    });
  });

  group('Directory "Add …" buttons push the full-page form', () {
    Future<void> openNav(WidgetTester tester, String key) async {
      if (find.byKey(ValueKey('nav-$key')).evaluate().isEmpty) {
        await tester.tap(find.text('Business Network'));
        await tester.pumpAndSettle();
      }
      await tester.tap(find.byKey(ValueKey('nav-$key')));
      await tester.pumpAndSettle();
    }

    testWidgets('Organisation admin: Sub-organisations list → "Create Sub-organisation" page; saving returns and refreshes the list', (tester) async {
      await _wide(tester);
      final api = _ScopedApi(subOrgsUsed: 1);
      await tester.pumpWidget(_host(_AdminAuth(api, _orgAdmin), const OrganisationShell(), brand: _Brand()));
      await tester.pumpAndSettle();
      await openNav(tester, 'sub_organisations');
      final before = api.calls.where((c) => c == '/organisations?parentOrganisationId=org-1').length;

      await tester.tap(find.byKey(const ValueKey('directory-add')));
      await tester.pumpAndSettle();
      expect(find.byType(OrganisationFormScreen), findsOneWidget);
      expect(find.byType(BusinessOnboardingDialog), findsNothing);
      expect(tester.widget<Text>(find.byKey(const ValueKey('form-usage-line'))).data, '1 of 5 sub-organisations used');
      expect(tester.widget<Text>(find.byKey(const ValueKey('form-scope-line'))).data, 'Under Acme Org · Bajaj Industries network');

      await tester.enterText(find.widgetWithText(TextFormField, 'Organisation Name *'), 'Fresh Sub-org');
      await tester.tap(find.byKey(const ValueKey('form-submit')));
      await tester.pumpAndSettle();
      expect(find.byType(OrganisationFormScreen), findsNothing);
      expect(api.calls.where((c) => c == '/organisations?parentOrganisationId=org-1').length, greaterThan(before));
    });

    testWidgets('Sub-organisations page fits the role: title, "X of 5" count, no Organisations chip', (tester) async {
      await _wide(tester);
      final api = _ScopedApi(subOrgsUsed: 2);
      await tester.pumpWidget(_host(_AdminAuth(api, _orgAdmin), const OrganisationShell(), brand: _Brand()));
      await tester.pumpAndSettle();
      await openNav(tester, 'sub_organisations');
      expect(tester.widget<Text>(find.byKey(const ValueKey('directory-title'))).data, 'Sub-organisations');
      expect(tester.widget<Text>(find.byKey(const ValueKey('directory-count'))).data, '2 of 5 sub-organisations');
      expect(find.widgetWithText(ChoiceChip, 'Organisations'), findsNothing);
      expect(find.textContaining('Organisations: 0'), findsNothing);
    });

    testWidgets('at the limit the list-page Add is disabled with the reason', (tester) async {
      await _wide(tester);
      final api = _ScopedApi(subOrgsUsed: 5);
      await tester.pumpWidget(_host(_AdminAuth(api, _orgAdmin), const OrganisationShell(), brand: _Brand()));
      await tester.pumpAndSettle();
      await openNav(tester, 'sub_organisations');
      expect(tester.widget<FilledButton>(find.byKey(const ValueKey('directory-add'))).onPressed, isNull);
      expect(find.byTooltip('Maximum of 5 direct sub-organisations reached'), findsOneWidget);
    });

    testWidgets('Organisation admin: Builders list → "Create Builder" page locked to the own organisation', (tester) async {
      await _wide(tester);
      final api = _ScopedApi();
      await tester.pumpWidget(_host(_AdminAuth(api, _orgAdmin), const OrganisationShell(), brand: _Brand()));
      await tester.pumpAndSettle();
      await openNav(tester, 'builders');
      expect(tester.widget<Text>(find.byKey(const ValueKey('directory-title'))).data, 'Builders');
      await tester.tap(find.byKey(const ValueKey('directory-add')));
      await tester.pumpAndSettle();
      expect(find.byType(BuilderFormScreen), findsOneWidget);
      expect(tester.widget<Text>(find.byKey(const ValueKey('form-scope-line'))).data, 'Under Acme Org · Bajaj Industries network');
      expect(find.byType(DropdownButtonFormField<String?>), findsNothing);
      await tester.enterText(find.widgetWithText(TextFormField, 'Builder Name *'), 'Fresh Builder');
      await tester.tap(find.byKey(const ValueKey('form-submit')));
      await tester.pumpAndSettle();
      expect(api.posts.single.value['organisationId'], 'org-1');
      expect(find.byType(BuilderFormScreen), findsNothing);
    });

    testWidgets('Builder admin: Sub-builders list → "Create Sub-builder" page; page has no Builders card or chips', (tester) async {
      await _wide(tester);
      final api = _ScopedApi();
      final auth = _AdminAuth(api, {'portal': 'builder', 'role': 'builder_admin', 'builderId': 'b-1'});
      await tester.pumpWidget(_host(auth, const BuilderShell(builderId: 'b-1', standalone: true), brand: _Brand()));
      await tester.pumpAndSettle();
      await openNav(tester, 'sub_builders');
      expect(tester.widget<Text>(find.byKey(const ValueKey('directory-title'))).data, 'Sub-builders');
      expect(find.widgetWithText(ChoiceChip, 'Builders'), findsNothing);
      await tester.tap(find.byKey(const ValueKey('directory-add')));
      await tester.pumpAndSettle();
      expect(find.byType(BuilderFormScreen), findsOneWidget);
      expect(find.text('Create Sub-builder'), findsWidgets);
      expect(tester.widget<Text>(find.byKey(const ValueKey('form-scope-line'))).data, 'Under Lead Builder · Bajaj Industries network');
      await tester.enterText(find.widgetWithText(TextFormField, 'Builder Name *'), 'Fresh Sub-builder');
      await tester.tap(find.byKey(const ValueKey('form-submit')));
      await tester.pumpAndSettle();
      expect(api.posts.single.value['parentBuilderId'], 'b-1');
      expect(api.posts.single.value['isSubBuilder'], true);
    });
  });

  group('Network hierarchy and breakdown', () {
    testWidgets('Network Hierarchy uses the original column explorer with the scoped own-branch tree', (tester) async {
      await _wide(tester);
      final api = _ScopedApi();
      await tester.pumpWidget(_host(_AdminAuth(api, _orgAdmin), const Scaffold(body: HierarchyExplorerScreen(networkScoped: true)), brand: _Brand()));
      await tester.pumpAndSettle();
      // Rooted at the Organisation: no Distributor column, branch data only.
      expect(find.text('DISTRIBUTORS (1)'), findsNothing);
      expect(find.text('ORGANISATIONS (1)'), findsOneWidget);
      expect(find.text('BUILDERS (1)'), findsOneWidget);
      expect(find.text('SOCIETIES (1)'), findsOneWidget);
      expect(find.text('Lead Builder'), findsOneWidget);
      expect(find.text('Builder • 1 societies • 4 flats'), findsOneWidget);
      // "Open workspace" below the root only; no device registration.
      expect(find.byKey(const ValueKey('hierarchy-open-org-1')), findsNothing);
      expect(find.byKey(const ValueKey('hierarchy-open-b-1')), findsOneWidget);
      expect(find.byKey(const ValueKey('hierarchy-open-soc-1')), findsOneWidget);
      await tester.tap(find.text('Palm Society'));
      await tester.pumpAndSettle();
      expect(api.calls, contains('/towers?societyId=soc-1'));
      expect(api.calls, contains('/hierarchy/network'));
      expect(api.calls.where((c) => c.startsWith('/distributors') || c.startsWith('/organisations?distributorId')), isEmpty);
      expect(find.widgetWithText(FilledButton, 'Device'), findsNothing);
    });

    testWidgets('Overview shows totals and a per-business breakdown table', (tester) async {
      await _wide(tester);
      final api = _ScopedApi();
      await tester.pumpWidget(_host(_AdminAuth(api, _orgAdmin), const OrganisationShell(), brand: _Brand()));
      await tester.pumpAndSettle();
      await tester.scrollUntilVisible(find.byKey(const ValueKey('network-breakdown')), 300, scrollable: find.byType(Scrollable).first);
      expect(find.byKey(const ValueKey('network-totals')), findsOneWidget);
      final table = tester.widget<DataTable>(find.byKey(const ValueKey('network-breakdown')));
      expect(table.rows.length, 1);
      expect(find.text('Lead Builder'), findsWidgets);
    });
  });

}
