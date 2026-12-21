import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:provider/provider.dart';

import 'package:saark_bms_frontend/core/network/api_client.dart';
import 'package:saark_bms_frontend/features/auth/state/auth_provider.dart';
import 'package:saark_bms_frontend/app/branding/branding_provider.dart';
import 'package:saark_bms_frontend/app/theme/theme_provider.dart';
import 'package:saark_bms_frontend/features/society/presentation/widgets/society_workspace_shell.dart';
import 'package:flutter/services.dart';

/// Test-only fixture API. Values are deliberately unlike the Stitch sample
/// data so the tests prove counts are derived from responses.
class _FakeApi extends ApiClient {
  final Set<String> failing;
  final List<String> posts = [];
  final List<String> gets = [];
  _FakeApi({this.failing = const {}});

  Map<String, dynamic> _flat(String id, String tower, int floor, String no, {int residents = 0, List<String> types = const [], String occupancy = 'Vacant'}) =>
      {'id': id, 'towerId': tower, 'floorNumber': floor, 'flatNumber': no, 'residentsCount': residents, 'residentTypes': types, 'occupancyStatus': occupancy, 'devicesCount': 0};

  @override
  Future<dynamic> get(String path) async {
    gets.add(path);
    for (final f in failing) {
      if (path.startsWith(f)) throw ApiException(500, 'fixture failure');
    }
    if (path == '/societies/soc-1') return {'id': 'soc-1', 'name': 'Fixture Heights', 'societyCode': 'SOC-FX-9', 'organisationId': 'org-1', 'builderId': null, 'distributorId': 'dist-1'};
    if (path == '/organisations/org-1') return {'id': 'org-1', 'name': 'Fixture Org', 'parentOrganisationId': null};
    if (path.startsWith('/towers?')) {
      return [
        {'id': 't-1', 'name': 'North Block', 'societyId': 'soc-1', 'floors': 2, 'flatsCount': 3, 'residentsCount': 3},
        {'id': 't-2', 'name': 'South Block', 'societyId': 'soc-1', 'floors': 1, 'flatsCount': 2, 'residentsCount': 1},
      ];
    }
    if (path == '/towers/t-1/overview') return {'occupiedFlats': 1, 'vacantFlats': 2};
    if (path == '/towers/t-2/overview') return {'occupiedFlats': 1, 'vacantFlats': 1};
    if (path.startsWith('/flats?towerId=t-1')) {
      return [
        _flat('f-101', 't-1', 1, 'N-101', residents: 3, types: ['Owner', 'Tenant'], occupancy: 'Occupied'),
        _flat('f-102', 't-1', 1, 'N-102'),
        _flat('f-201', 't-1', 2, 'N-201'),
      ];
    }
    if (path.startsWith('/flats?towerId=t-2')) {
      return [_flat('f-s1', 't-2', 1, 'S-11', residents: 1, types: ['Owner'], occupancy: 'Occupied'), _flat('f-s2', 't-2', 1, 'S-12')];
    }
    if (path == '/flats/f-s2') {
      return {'id': 'f-s2', 'towerId': 't-2', 'floorNumber': 1, 'flatNumber': 'S-12', 'towerName': 'South Block', 'societyName': 'Fixture Heights', 'occupancyStatus': 'Vacant', 'residents': [], 'devices': []};
    }
    if (path.startsWith('/devices')) {
      return [
        {'id': 'd-1', 'name': 'Fixture Pump', 'deviceType': 'Pump', 'towerId': 't-2', 'flatId': null, 'connectionStatus': 'Not Connected', 'locationLabel': 'Basement'},
        {'id': 'd-2', 'name': 'Fixture Tank Sensor', 'deviceType': 'Tank Level Sensor', 'towerId': 't-1', 'flatId': null, 'connectionStatus': 'Not Connected'},
      ];
    }
    if (path == '/residential/pending-approvals') {
      return [
        {'id': 'm-1', 'societyId': 'soc-1', 'towerId': 't-1', 'flatId': 'f-201', 'floorNumber': 2, 'flatNumber': 'N-201', 'towerName': 'North Block', 'fullName': 'Applicant One', 'email': 'a1@example.test', 'residentType': 'Owner', 'emailVerified': true, 'status': 'Pending Approval', 'createdAt': '2026-12-01T10:00:00Z'},
        {'id': 'm-x', 'societyId': 'other-soc', 'flatId': 'x', 'fullName': 'Other Society Applicant', 'emailVerified': true, 'status': 'Pending Approval'},
      ];
    }
    if (path.startsWith('/users/resident-count')) return {'count': 3, 'residents': 3, 'memberships': 4, 'occupiedFlats': 2, 'pendingApprovals': 1};
    if (path.startsWith('/staff')) return [{'id': 's1', 'isEnabled': true}, {'id': 's2', 'isEnabled': false}];
    if (path.startsWith('/complaints')) return [{'id': 'c1', 'status': 'Submitted', 'category': 'Plumbing'}, {'id': 'c2', 'status': 'Verified', 'category': 'Electrical'}];
    if (path.startsWith('/notices')) return [{'id': 'n1', 'title': 'Fixture notice', 'publishedAt': '2026-12-02T00:00:00Z'}];
    if (path.startsWith('/maintenance')) return [];
    if (path == '/societies/soc-1/head-status') {
      return {'status': 'Active', 'userId': 'head-1', 'fullName': 'Fixture Head', 'email': 'head@example.test', 'pendingReplacement': {'invitationId': 'inv-9', 'email': 'next@example.test', 'expiresAt': '2026-12-30T00:00:00Z', 'expired': false}};
    }
    if (path == '/societies/soc-1/head-history') {
      return [
        {'id': 'ap-2', 'userId': 'head-1', 'fullName': 'Fixture Head', 'email': 'head@example.test', 'status': 'Active', 'appointedAt': '2026-11-01T00:00:00Z', 'appointedByName': 'Fixture Appointer', 'invitationId': 'inv-1'},
        {'id': 'ap-1', 'userId': 'head-0', 'fullName': 'Earlier Head', 'email': 'earlier@example.test', 'status': 'Revoked', 'appointedAt': '2025-01-01T00:00:00Z', 'revokedAt': '2026-10-31T00:00:00Z', 'revokedByName': 'Fixture Revoker'},
      ];
    }
    return <dynamic>[];
  }

  @override
  Future<dynamic> post(String path, Map<String, dynamic> body) async {
    posts.add(path);
    return {};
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
  Map<String, dynamic>? get user => {'id': 'u-1', 'fullName': 'Fixture Distributor Admin'};
}

Future<_FakeApi> _pump(WidgetTester tester, {double width = 1440, Set<String> failing = const {}, String role = 'distributor_admin', String tab = 'overview'}) async {
  tester.view.physicalSize = Size(width, 1000);
  tester.view.devicePixelRatio = 1;
  addTearDown(tester.view.reset);
  final api = _FakeApi(failing: failing);
  await tester.pumpWidget(MultiProvider(
    providers: [
      ChangeNotifierProvider<AuthProvider>.value(value: _Auth(api, role)),
      ChangeNotifierProvider<BrandingProvider>(create: (_) => BrandingProvider()),
      ChangeNotifierProvider<ThemeProvider>(create: (_) => ThemeProvider()),
    ],
    child: MaterialApp(home: SocietyWorkspaceShell(societyId: 'soc-1', initialTab: tab)),
  ));
  await tester.pumpAndSettle();
  return api;
}

String _statValue(WidgetTester tester, String label) {
  final card = find.ancestor(of: find.text(label), matching: find.byType(InkWell)).first;
  final texts = tester.widgetList<Text>(find.descendant(of: card, matching: find.byType(Text))).map((t) => t.data).toList();
  return texts.last ?? '';
}

void main() {
  testWidgets('Operations Centre shows real society context and scoped counts', (tester) async {
    await _pump(tester);
    expect(find.text('Society Operations Centre'), findsOneWidget);
    expect(find.text('Fixture Heights'), findsWidgets);
    expect(find.text('Fixture Org'), findsOneWidget);
    expect(find.text('Distributor View · View only'), findsOneWidget);
    expect(find.text('Fixture Distributor Admin'), findsOneWidget);
    expect(find.text('Back to Distributor'), findsOneWidget);
    expect(_statValue(tester, 'TOWERS'), '2');
    expect(_statValue(tester, 'TOTAL FLATS'), '5');
    expect(_statValue(tester, 'APPROVED RESIDENTS'), '3'); // distinct residents from /users/resident-count, not the per-tower sum (4)
    expect(_statValue(tester, 'PENDING APPROVALS'), '1'); // other society's request excluded
    expect(_statValue(tester, 'ACTIVE STAFF'), '1');
    expect(_statValue(tester, 'OPEN COMPLAINTS'), '1'); // Verified is not open
    expect(find.text('North Block'), findsOneWidget);
    expect(find.text('South Block'), findsOneWidget);
    expect(find.textContaining('Telemetry unavailable'), findsWidgets);
    expect(find.text('Connected'), findsNothing); // no fabricated connectivity
  });

  testWidgets('A failed source renders unavailable instead of zero', (tester) async {
    await _pump(tester, failing: {'/complaints'});
    expect(_statValue(tester, 'OPEN COMPLAINTS'), '—');
    expect(_statValue(tester, 'TOWERS'), '2');
    expect(find.text('Complaints are unavailable.'), findsOneWidget);
  });

  for (final width in [390.0, 774.0]) {
    for (final tab in ['overview', 'towers', 'residents']) {
      testWidgets('Compact $tab at $width', (tester) async {
        await _pump(tester, width: width, tab: tab);
        expect(find.byType(DrawerButton), findsOneWidget);
      });
    }
  }

  for (final width in [1152.0, 1280.0, 1440.0, 1920.0]) {
    testWidgets('Overview, towers and approvals lay out without exceptions at ${width.toInt()}px', (tester) async {
      await _pump(tester, width: width);
      expect(tester.takeException(), isNull);
      await tester.tap(find.text('Towers & Flats').first);
      await tester.pumpAndSettle();
      expect(tester.takeException(), isNull);
      await tester.tap(find.text('Residents / Approvals'));
      await tester.pumpAndSettle();
      expect(tester.takeException(), isNull);
    });
  }

  testWidgets('Tower selection loads its floors and flat navigation keeps the selected tower', (tester) async {
    final api = await _pump(tester, tab: 'towers');
    expect(find.text('Towers & Flats Management'), findsOneWidget);
    expect(find.text('North Block Floor Stack'), findsOneWidget);
    expect(find.text('FLOOR 2'), findsOneWidget);
    expect(find.text('Owner / Tenant • 3 residents'), findsOneWidget);
    expect(find.text('Pending approval'), findsOneWidget); // N-201 has a pending request → Unknown, not Vacant
    expect(find.text('No active membership'), findsOneWidget);

    await tester.tap(find.byKey(const ValueKey('tower-card-t-2')));
    await tester.pumpAndSettle();
    expect(api.gets, contains('/flats?towerId=t-2'));
    expect(find.text('South Block Floor Stack'), findsOneWidget);
    expect(find.text('S-12'), findsOneWidget);

    await tester.tap(find.byKey(const ValueKey('flat-card-f-s2')));
    await tester.pumpAndSettle();
    expect(find.text('Flat S-12'), findsOneWidget);
    expect(find.text('Approved Resident Memberships (0)'), findsOneWidget);
    expect(find.text('Shared Tower Water Infrastructure'), findsOneWidget);
    expect(find.text('Fixture Pump'), findsOneWidget);
    // The Distributor views the flat: no approve / add / revoke controls.
    expect(find.text('Approve pending request'), findsNothing);
    expect(find.byKey(const ValueKey('flat-add-direct')), findsNothing);
    expect(find.text('Edit Tower'), findsNothing);

    await tester.tap(find.text('Back to South Block'));
    await tester.pumpAndSettle();
    expect(find.text('South Block Floor Stack'), findsOneWidget);
  });

  testWidgets('Society Head: flat with no requests offers "Add resident directly"; header shows the code', (tester) async {
    await _pump(tester, tab: 'towers', role: 'society_admin');
    expect(find.byKey(const ValueKey('society-code-badge')), findsOneWidget);
    await tester.tap(find.byKey(const ValueKey('tower-card-t-2')));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const ValueKey('flat-card-f-s2')));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Approve pending request'));
    await tester.pumpAndSettle();
    // No requests: share the code (with Copy); the Society Head can also add directly.
    expect(find.byKey(const ValueKey('flat-no-requests')), findsOneWidget);
    expect(find.text('No one has requested this flat yet. Share the society code SOC-FX-9 with the resident.'), findsOneWidget);
    expect(find.descendant(of: find.byType(AlertDialog), matching: find.byKey(const ValueKey('society-code-copy'))), findsOneWidget);
    expect(find.byKey(const ValueKey('flat-add-direct')), findsOneWidget);
  });

  testWidgets('Overview shows the society code with Copy', (tester) async {
    String? copied;
    tester.binding.defaultBinaryMessenger.setMockMethodCallHandler(SystemChannels.platform, (call) async {
      if (call.method == 'Clipboard.setData') copied = (call.arguments as Map)['text'] as String?;
      return null;
    });
    addTearDown(() => tester.binding.defaultBinaryMessenger.setMockMethodCallHandler(SystemChannels.platform, null));
    await _pump(tester);
    expect(find.text('Society code for residents'), findsOneWidget);
    final badge = find.ancestor(of: find.text('Society code for residents'), matching: find.byKey(const ValueKey('society-code-badge')));
    await tester.tap(find.descendant(of: badge, matching: find.byKey(const ValueKey('society-code-copy'))));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 500));
    expect(copied, 'SOC-FX-9');
    expect(find.text('Copied society code SOC-FX-9'), findsOneWidget);
  });

  testWidgets('Head lifecycle, history and membership review use existing endpoints', (tester) async {
    final api = await _pump(tester, tab: 'residents');
    expect(find.text('Head & Resident Approvals'), findsOneWidget);
    expect(find.text('Fixture Head'), findsWidgets);
    expect(find.textContaining('Replacement invitation pending for next@example.test'), findsOneWidget);
    expect(find.text('Replace Head'), findsNothing); // a replacement is already pending
    expect(find.text('Fixture Revoker'), findsOneWidget);
    expect(find.text('Applicant One'), findsOneWidget);
    expect(find.text('Other Society Applicant'), findsNothing);
    // The Distributor sees the request but the decision is the owner's.
    expect(find.byKey(const ValueKey('approval-view-only')), findsOneWidget);
    expect(find.text('Approve'), findsNothing);
    expect(find.text('Reject'), findsNothing);

    await tester.pumpWidget(const SizedBox());
    final owner = await _pump(tester, tab: 'residents', role: 'organisation_admin');
    await tester.tap(find.text('Approve'));
    await tester.pumpAndSettle();
    await tester.tap(find.widgetWithText(FilledButton, 'Approve').last);
    await tester.pumpAndSettle();
    expect(owner.posts, contains('/residential/approvals/m-1/approve'));
    expect(api.posts, isEmpty);
  });

  testWidgets('Roles without backend membership/appointment permission see no decision controls', (tester) async {
    final api = await _pump(tester, tab: 'residents', role: 'builder_admin');
    expect(find.text('Resident membership review is not available for your role.'), findsOneWidget);
    expect(find.text('Approve'), findsNothing);
    expect(api.gets, isNot(contains('/residential/pending-approvals')));
    expect(find.text('Revoke Assignment'), findsOneWidget); // builder_admin may revoke per backend contract
  });
}
