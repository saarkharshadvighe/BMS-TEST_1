import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:provider/provider.dart';
import 'package:saark_bms_frontend/core/network/api_client.dart';
import 'package:saark_bms_frontend/features/auth/state/auth_provider.dart';
import 'package:saark_bms_frontend/app/branding/branding_provider.dart';
import 'package:saark_bms_frontend/app/theme/theme_provider.dart';
import 'package:saark_bms_frontend/features/hierarchy/presentation/organisations_screen.dart';
import 'package:saark_bms_frontend/features/hierarchy/presentation/widgets/business_lifecycle_actions.dart';

/// Synthetic network data only. The shape follows `/organisations`,
/// `/organisations/:id/removal-check` and the status/remove responses.
class _LifecycleApi extends ApiClient {
  _LifecycleApi({this.blocked = false});

  final bool blocked;
  final patches = <MapEntry<String, Map<String, dynamic>>>[];
  final deletes = <MapEntry<String, Map<String, dynamic>?>>[];

  final organisations = <Map<String, dynamic>>[
    {'id': 'org-a', 'name': 'Alpha Org', 'adminStatus': 'active', 'parentOrganisationId': null, 'isEnabled': true},
    {'id': 'org-b', 'name': 'Beta Org', 'adminStatus': 'none', 'parentOrganisationId': null, 'isEnabled': false},
  ];

  @override
  Future<dynamic> get(String path) async {
    if (path == '/organisations') return organisations;
    if (path.endsWith('/removal-check')) {
      return blocked
          ? {'canRemove': false, 'summary': '2 builders, 1 society with 20 residents', 'blockers': {}}
          : {'canRemove': true, 'summary': '', 'blockers': {}};
    }
    if (path == '/admin/invitations/allowed-business-types') return {'types': []};
    return [];
  }

  @override
  Future<dynamic> patch(String path, Map<String, dynamic> body) async {
    patches.add(MapEntry(path, body));
    return {'ok': true};
  }

  @override
  Future<dynamic> delete(String path, [Map<String, dynamic>? body]) async {
    deletes.add(MapEntry(path, body));
    organisations.removeWhere((o) => path.endsWith('/${o['id']}'));
    return {'removed': true};
  }
}

class _Auth extends AuthProvider {
  _Auth(super.api, this._ws);
  final Map<String, dynamic> _ws;
  @override
  String? get activePortal => _ws['portal']?.toString();
  @override
  Map<String, dynamic>? get workspace => _ws;
  @override
  Map<String, dynamic>? get user => {'id': 'u-1', 'fullName': 'Test Admin'};
}

const _distributorWs = {'portal': 'distributor', 'role': 'distributor_admin', 'distributorId': 'dist-1', 'assignmentId': 'a-1'};

Widget _app(ApiClient api, {Map<String, dynamic> ws = _distributorWs}) => MultiProvider(
      providers: [
        ChangeNotifierProvider<AuthProvider>.value(value: _Auth(api, ws)),
        ChangeNotifierProvider<BrandingProvider>(create: (_) => BrandingProvider()),
        ChangeNotifierProvider<ThemeProvider>(create: (_) => ThemeProvider()),
      ],
      child: const MaterialApp(home: Scaffold(body: OrganisationsScreen())),
    );

Future<void> _pump(WidgetTester tester, ApiClient api) async {
  tester.view.physicalSize = const Size(1400, 1000);
  tester.view.devicePixelRatio = 1;
  addTearDown(tester.view.reset);
  await tester.pumpWidget(_app(api));
  await tester.pumpAndSettle();
}

Future<void> _openMenuFor(WidgetTester tester, int index, String item) async {
  await tester.tap(find.byKey(const ValueKey('business-more')).at(index));
  await tester.pumpAndSettle();
  await tester.tap(find.text(item).last);
  await tester.pumpAndSettle();
}

void main() {
  test('canManageBusiness mirrors the backend authority rules', () {
    final api = ApiClient();
    bool can(Map<String, dynamic> ws, BusinessKind kind, Map<String, dynamic> item) =>
        canManageBusiness(_Auth(api, ws), kind, item);
    const orgWs = {'role': 'organisation_admin', 'organisationId': 'org-1'};
    const builderWs = {'role': 'builder_admin', 'builderId': 'b-1'};

    expect(can(_distributorWs, BusinessKind.organisation, {'id': 'org-1'}), isTrue);
    // Organisation admin: its own sub-organisations, never itself or a sibling.
    expect(can(orgWs, BusinessKind.organisation, {'id': 'org-2', 'parentOrganisationId': 'org-1'}), isTrue);
    expect(can(orgWs, BusinessKind.organisation, {'id': 'org-1'}), isFalse);
    expect(can(orgWs, BusinessKind.organisation, {'id': 'org-3', 'parentOrganisationId': 'org-9'}), isFalse);
    expect(can(orgWs, BusinessKind.builder, {'id': 'b-5'}), isTrue);
    // Builder admin: only its sub-builders.
    expect(can(builderWs, BusinessKind.builder, {'id': 'b-2', 'parentBuilderId': 'b-1'}), isTrue);
    expect(can(builderWs, BusinessKind.builder, {'id': 'b-1'}), isFalse);
    expect(can(builderWs, BusinessKind.organisation, {'id': 'org-1'}), isFalse);
    expect(can({'role': 'society_head'}, BusinessKind.builder, {'id': 'b-2'}), isFalse);
  });

  testWidgets('cards show a Disabled badge and a More actions menu', (tester) async {
    await _pump(tester, _LifecycleApi());
    expect(find.byKey(const ValueKey('business-more')), findsNWidgets(2));
    expect(find.byKey(const ValueKey('business-disabled-badge')), findsOneWidget);

    await tester.tap(find.byKey(const ValueKey('business-more')).first);
    await tester.pumpAndSettle();
    expect(find.text('Disable'), findsOneWidget);
    expect(find.text('Remove'), findsOneWidget);
  });

  testWidgets('Disable asks for confirmation and sends isEnabled false', (tester) async {
    final api = _LifecycleApi();
    await _pump(tester, api);
    await _openMenuFor(tester, 0, 'Disable');
    expect(find.byKey(const ValueKey('business-status-confirm')), findsOneWidget);
    await tester.tap(find.byKey(const ValueKey('business-status-confirm')));
    await tester.pumpAndSettle();
    expect(api.patches.single.key, '/organisations/org-a/status');
    expect(api.patches.single.value, {'isEnabled': false});
  });

  testWidgets('Remove is blocked and lists what is still under the business', (tester) async {
    final api = _LifecycleApi(blocked: true);
    await _pump(tester, api);
    await _openMenuFor(tester, 0, 'Remove');
    expect(find.byKey(const ValueKey('business-remove-blockers')), findsOneWidget);
    expect(find.textContaining('2 builders, 1 society with 20 residents'), findsOneWidget);
    expect(find.byKey(const ValueKey('business-remove-name')), findsNothing);
    expect(api.deletes, isEmpty);
  });

  testWidgets('Remove requires typing the exact business name', (tester) async {
    final api = _LifecycleApi();
    await _pump(tester, api);
    await _openMenuFor(tester, 0, 'Remove');

    final confirm = find.byKey(const ValueKey('business-remove-confirm'));
    await tester.enterText(find.byKey(const ValueKey('business-remove-name')), 'alpha');
    await tester.pump();
    expect(tester.widget<ButtonStyleButton>(confirm).onPressed, isNull);

    await tester.enterText(find.byKey(const ValueKey('business-remove-name')), 'Alpha Org');
    await tester.pump();
    expect(tester.widget<ButtonStyleButton>(confirm).onPressed, isNotNull);
    await tester.tap(confirm);
    await tester.pumpAndSettle();

    expect(api.deletes.single.key, '/organisations/org-a');
    expect(api.deletes.single.value, {'confirmName': 'Alpha Org'});
    expect(find.text('Alpha Org'), findsNothing);
  });
}
