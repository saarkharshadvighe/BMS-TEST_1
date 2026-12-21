import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:provider/provider.dart';

import 'package:saark_bms_frontend/core/network/api_client.dart';
import 'package:saark_bms_frontend/features/auth/state/auth_provider.dart';
import 'package:saark_bms_frontend/app/branding/branding_provider.dart';
import 'package:saark_bms_frontend/app/theme/theme_provider.dart';
import 'package:saark_bms_frontend/features/platform/presentation/audit_logs_screen.dart';
import 'package:saark_bms_frontend/features/equipment/presentation/devices_screen.dart';
import 'package:saark_bms_frontend/features/equipment/presentation/equipment_history_screen.dart';
import 'package:saark_bms_frontend/features/users/presentation/invitations_screen.dart';
import 'package:saark_bms_frontend/features/hierarchy/presentation/project_handover_screen.dart';
import 'package:saark_bms_frontend/features/hierarchy/presentation/projects_screen.dart';
import 'package:saark_bms_frontend/features/reports/presentation/reports_screen.dart';
import 'package:saark_bms_frontend/features/residential/presentation/residents_screen.dart';
import 'package:saark_bms_frontend/features/hierarchy/presentation/societies_screen.dart';
import 'package:saark_bms_frontend/features/users/presentation/staff_screen.dart';
import 'package:saark_bms_frontend/features/users/presentation/users_screen.dart';
import 'package:saark_bms_frontend/features/distribution/presentation/widgets/distributor_shell.dart';

/// Regression for the Distributor dashboard redesign (approved PDF pages 1-11):
/// every sidebar item renders the redesigned widget through the real shell,
/// lays out without overflow at 1280/1440/1920 px, and keeps role limits.
class _Api extends ApiClient {
  final Set<String> failing;
  final List<String> gets = [];
  _Api({this.failing = const {}});

  @override
  Future<dynamic> get(String path) async {
    gets.add(path);
    for (final f in failing) {
      if (path.startsWith(f)) throw Exception('simulated failure');
    }
    if (path.startsWith('/projects')) {
      return [
        {'id': 'p-1', 'name': 'Riverfront Project', 'code': 'RF-001', 'status': 'Active', 'organisationId': 'org-1', 'builderId': null},
        {'id': 'p-2', 'name': 'Crest Project', 'code': 'CR-002', 'status': 'Inactive', 'organisationId': null, 'builderId': 'b-2'},
      ];
    }
    if (path.startsWith('/project-handovers')) {
      return [
        {'id': 'h-1', 'projectId': 'p-1', 'sourceOrganisationId': 'org-1', 'targetBuilderId': 'b-1', 'status': 'Pending', 'requestedAt': '2026-12-14T10:00:00Z'},
        {'id': 'h-2', 'projectId': 'p-2', 'sourceBuilderId': 'b-2', 'targetOrganisationId': 'org-1', 'status': 'Completed'},
      ];
    }
    if (path.startsWith('/organisations')) return [{'id': 'org-1', 'name': 'Renewables Org', 'distributorId': 'dist-1', 'isEnabled': true}];
    if (path.startsWith('/builders')) {
      return [
        {'id': 'b-1', 'name': 'Crest Estates', 'distributorId': 'dist-1', 'isEnabled': true},
        {'id': 'b-2', 'name': 'Crest Partner', 'parentBuilderId': 'b-1', 'distributorId': 'dist-1', 'isEnabled': true},
      ];
    }
    if (RegExp(r'^/societies/[^/]+/head-status').hasMatch(path)) return {'status': 'Invitation expired', 'invitationId': 'inv-9', 'email': 'x@example.test'};
    if (path.startsWith('/societies/')) return {'id': 'soc-1', 'name': 'Lakeview', 'societyCode': 'SOC-CODE'};
    if (path.startsWith('/societies')) return [{'id': 'soc-1', 'name': 'Lakeview', 'societyCode': 'SOC-CODE', 'city': 'Pune', 'towersCount': 2, 'devicesCount': 1, 'isEnabled': true, 'organisationId': 'org-1'}];
    if (path.startsWith('/towers')) return [{'id': 't-1', 'name': 'Tower A', 'societyId': 'soc-1', 'societyName': 'Lakeview', 'isEnabled': true}];
    if (path.startsWith('/devices')) {
      return [
        {'id': 'd-1', 'name': 'Main Pump', 'deviceType': 'Pump', 'slaveAddress': 'SLV-001', 'macAddress': null, 'dataAddress': '40001', 'registerCount': 2, 'connectionStatus': 'Not Connected', 'configStatus': 'Pending', 'towerId': 't-1', 'societyId': 'soc-1', 'isEnabled': true},
        {'id': 'd-2', 'name': 'Roof Tank', 'deviceType': 'Tank', 'slaveAddress': 'SLV-002', 'dataAddress': '40001', 'registerCount': 2, 'connectionStatus': 'Not Connected', 'configStatus': 'Configured', 'towerId': 't-1', 'societyId': 'soc-1', 'isEnabled': true},
      ];
    }
    if (path.startsWith('/equipment-history')) return [{'id': 'e-1', 'deviceId': 'd-1', 'eventType': 'REGISTERED', 'notes': 'Development registration; no telemetry generated.', 'createdAt': '2026-12-12T10:24:56Z', 'performedByUserId': 'u-9'}];
    if (path.startsWith('/users/resident-count')) return {'count': 7, 'residents': 7, 'memberships': 9, 'occupiedFlats': 6, 'pendingApprovals': 0};
    if (path.startsWith('/users')) {
      return [
        {'id': 'u-2', 'fullName': 'Field Tech', 'email': 'tech@example.test', 'isEnabled': true, 'assignments': [{'role': 'technician', 'societyId': 'soc-1'}]},
        {'id': 'u-3', 'fullName': 'Org Admin', 'email': 'org@example.test', 'isEnabled': true, 'assignments': [{'role': 'organisation_admin', 'organisationId': 'org-1'}]},
        {'id': 'u-4', 'fullName': 'Resident One', 'email': 'r1@example.test', 'isEnabled': true, 'assignments': [{'role': 'viewer', 'societyId': 'soc-1', 'towerId': 't-1', 'flatId': 'f-1'}]},
      ];
    }
    if (path.startsWith('/residential/pending-approvals')) return [];
    if (path.startsWith('/admin/invitations')) {
      return [
        {'id': 'i-1', 'email': 'accepted@example.test', 'role': 'organisation_admin', 'companyName': 'Renewables Org', 'status': 'Accepted', 'expiresAt': '2026-12-01T00:00:00Z'},
        {'id': 'i-2', 'email': 'pending@example.test', 'role': 'builder_admin', 'companyName': 'Crest Estates', 'status': 'Pending', 'expiresAt': '2099-01-01T00:00:00Z'},
        {'id': 'i-3', 'email': 'head@example.test', 'role': 'society_admin', 'companyName': 'Lakeview', 'status': 'Pending', 'expiresAt': '2099-01-01T00:00:00Z'},
      ];
    }
    if (path.startsWith('/staff')) return [{'id': 's-1', 'userId': 'u-2', 'societyId': 'soc-1', 'role': 'technician', 'responsibilities': 'Equipment maintenance', 'isEnabled': true}];
    if (path.startsWith('/hierarchy/reports/summary')) return {'distributors': 1, 'users': 12};
    if (path.startsWith('/audit-logs')) {
      return [
        {'id': 'a-1', 'actionType': 'CREATE', 'entityType': 'society', 'entityId': 'soc-1', 'userName': 'distributor1', 'createdAt': '2026-12-14T12:03:04Z', 'updatedValues': '{"name":"Lakeview","tokenHash":"secret-value"}'},
        {'id': 'a-2', 'actionType': 'REVOKE_STAFF', 'entityType': 'staff_assignment', 'entityId': 'abcdef0123456789', 'userName': 'distributor1', 'createdAt': '2026-12-14T12:13:12Z'},
      ];
    }
    return <dynamic>[];
  }
}

class _Auth extends AuthProvider {
  final Map<String, dynamic> ws;
  _Auth(super.api, this.ws);
  @override
  String? get activePortal => ws['portal']?.toString();
  @override
  Map<String, dynamic>? get workspace => ws;
  @override
  bool get isSuperAdmin => false;
  @override
  Map<String, dynamic>? get user => {'id': 'u-1', 'fullName': 'Network Admin'};
}

const _distributor = {'portal': 'distributor', 'role': 'distributor_admin', 'distributorId': 'dist-1'};

Future<_Api> _pump(WidgetTester tester, Widget home, {double width = 1440, Map<String, dynamic> ws = _distributor, Set<String> failing = const {}}) async {
  tester.view.physicalSize = Size(width, 1000);
  tester.view.devicePixelRatio = 1;
  addTearDown(tester.view.reset);
  final api = _Api(failing: failing);
  await tester.pumpWidget(MultiProvider(
    providers: [
      ChangeNotifierProvider<AuthProvider>.value(value: _Auth(api, ws)),
      ChangeNotifierProvider<BrandingProvider>(create: (_) => BrandingProvider()),
      ChangeNotifierProvider<ThemeProvider>(create: (_) => ThemeProvider()),
    ],
    child: MaterialApp(home: home),
  ));
  await tester.pumpAndSettle();
  return api;
}

Future<void> _nav(WidgetTester tester, String key) async {
  await tester.tap(find.byKey(ValueKey('nav-$key')));
  await tester.pumpAndSettle();
}

void main() {
  const menu = <(String, String, Type)>[
    ('projects', 'Projects', ProjectsScreen),
    ('project_handover', 'Project Handover', ProjectHandoverScreen),
    ('societies', 'Societies', SocietiesScreen),
    ('residential', 'Residents Directory', ResidentsScreen),
    ('devices', 'Registered Equipment', DevicesScreen),
    ('equipment_history', 'Lifecycle History', EquipmentHistoryScreen),
    ('users', 'Users & Role Assignments', UsersScreen),
    ('invitations', 'Administrator Invitations', InvitationsScreen),
    ('staff', 'Staff & Technicians', StaffScreen),
    ('reports', 'Workspace Reports', ReportsScreen),
    ('activity', 'Activity & Audit Logs', AuditLogsScreen),
  ];

  for (final width in [1280.0, 1440.0, 1920.0]) {
    testWidgets('Every redesigned page opens from the real Distributor sidebar at ${width.toInt()}px', (tester) async {
      await _pump(tester, const DistributorShell(), width: width);
      // PDF pages 12-13 shell: workspace section, Settings + Logout in the footer.
      expect(find.text('WORKSPACE'), findsOneWidget);
      expect(find.byKey(const ValueKey('nav-settings')), findsOneWidget);
      expect(find.byKey(const ValueKey('nav-logout')), findsOneWidget);
      expect(find.text('DISTRIBUTOR'), findsOneWidget);
      for (final (key, title, type) in menu) {
        await _nav(tester, key);
        expect(find.byType(type), findsOneWidget, reason: key);
        expect(find.text(title), findsWidgets, reason: key);
        expect(tester.takeException(), isNull, reason: '$key at $width');
      }
    });
  }

  testWidgets('Projects show actual owner classification and filter by status', (tester) async {
    await _pump(tester, const Scaffold(body: ProjectsScreen()));
    expect(find.text('Riverfront Project'), findsOneWidget);
    expect(find.textContaining('Parent: Organisation · Renewables Org'), findsOneWidget);
    expect(find.textContaining('Parent: Sub-builder · Crest Partner'), findsOneWidget);
    await tester.tap(find.byKey(const ValueKey('dp-tab-inactive')));
    await tester.pumpAndSettle();
    expect(find.text('Riverfront Project'), findsNothing);
    expect(find.text('Crest Project'), findsOneWidget);
  });

  testWidgets('Handover Accept is offered only to an administrator the backend would accept', (tester) async {
    await _pump(tester, const Scaffold(body: ProjectHandoverScreen()));
    expect(find.widgetWithText(FilledButton, 'Accept'), findsOneWidget); // distributor: pending in own network
    expect(find.text('Crest Estates'), findsOneWidget); // readable target name, not an id
  });

  testWidgets('An unrelated Organisation administrator gets no Accept action', (tester) async {
    await _pump(tester, const Scaffold(body: ProjectHandoverScreen()), ws: {'portal': 'organisation', 'role': 'organisation_admin', 'organisationId': 'org-other'});
    expect(find.widgetWithText(FilledButton, 'Accept'), findsNothing);
  });

  // 2026-12-19: Devices uses the society -> tower -> controller -> tank drill-down from
  // saark-bms-production-ready. It must still never invent MAC or connection data.
  testWidgets('Equipment drill-down shows towers and controllers without inventing MAC or connection data', (tester) async {
    await _pump(tester, const Scaffold(body: DevicesScreen()));
    expect(find.text('Lakeview'), findsWidgets);
    expect(find.text('Tower A'), findsOneWidget);
    expect(find.text('2 Controller(s)'), findsOneWidget);
    expect(find.text('null'), findsNothing);
    await tester.tap(find.text('Tower A'));
    await tester.pumpAndSettle();
    expect(find.text('Tower A — Connected Controllers (2)'), findsOneWidget);
    expect(find.text('Main Pump'), findsOneWidget);
    expect(find.text('Roof Tank'), findsOneWidget);
    expect(find.textContaining('MAC: null'), findsNothing);
    expect(find.textContaining('MAC: —'), findsWidgets);
    expect(find.text('Connected'), findsNothing);
    expect(tester.takeException(), isNull);
  });

  testWidgets('Lifecycle history shows only the recorded event', (tester) async {
    await _pump(tester, const Scaffold(body: EquipmentHistoryScreen()));
    expect(find.text('Registered'), findsOneWidget);
    expect(find.text('Show raw event'), findsOneWidget);
    await tester.tap(find.text('Show raw event'));
    await tester.pumpAndSettle();
    expect(find.textContaining('eventType: REGISTERED'), findsOneWidget);
  });

  testWidgets('Residents total uses the distinct membership count and Add Resident never creates an account', (tester) async {
    final api = await _pump(tester, const Scaffold(body: ResidentsScreen()));
    expect(api.gets.any((p) => p.startsWith('/users/resident-count')), isTrue);
    expect(find.text('7'), findsOneWidget);
    expect(find.text('Resident One'), findsOneWidget);
    expect(find.text('Org Admin'), findsNothing); // only resident memberships are listed
    await tester.tap(find.byKey(const ValueKey('residents-add')));
    await tester.pumpAndSettle();
    // The Distributor does not add residents: it shares the society code.
    expect(find.text('Share society code'), findsOneWidget);
    expect(find.text('Share the society code'), findsOneWidget);
    expect(find.byKey(const ValueKey('residents-add-direct')), findsNothing);
    expect(find.byType(TextField), findsOneWidget); // only the page search; no account form
    // The society is picked inside the popup; its joining code has a Copy button.
    expect(find.byKey(const ValueKey('residents-add-society')), findsOneWidget);
    final dialog = find.byType(AlertDialog);
    expect(find.descendant(of: dialog, matching: find.text('SOC-CODE')), findsOneWidget);
    expect(find.descendant(of: dialog, matching: find.byKey(const ValueKey('society-code-copy'))), findsOneWidget);
    expect(find.textContaining('Select a Society to see its joining code'), findsNothing);
  });

  testWidgets('Invitations hide Society Head invitations and never offer resend for accepted ones', (tester) async {
    await _pump(tester, const Scaffold(body: InvitationsScreen()));
    expect(find.text('head@example.test'), findsNothing);
    expect(find.byTooltip('Resend'), findsOneWidget); // only the pending one
    expect(find.byTooltip('Revoke'), findsOneWidget);
  });

  testWidgets('Staff assignments resolve user and Society names instead of raw ids', (tester) async {
    await _pump(tester, const Scaffold(body: StaffScreen()));
    expect(find.text('Field Tech'), findsOneWidget);
    expect(find.text('Lakeview'), findsWidgets);
    expect(find.text('u-2'), findsNothing);
  });

  testWidgets('Reports use directory counts and show unavailable instead of a false zero', (tester) async {
    await _pump(tester, const Scaffold(body: ReportsScreen()), failing: {'/towers'});
    expect(find.text('Unavailable'), findsWidgets);
    expect(find.text('1/2'), findsOneWidget); // one of two devices configured
    expect(find.text('Entity data is unavailable right now.'), findsOneWidget);
  });

  testWidgets('Audit details never show secret-like fields', (tester) async {
    await _pump(tester, const Scaffold(body: AuditLogsScreen()));
    expect(find.text('Lakeview'), findsOneWidget); // record name resolved
    expect(find.text('abcdef01…6789'), findsOneWidget); // shortened fallback id
    await tester.tap(find.byTooltip('View event').last);
    await tester.pumpAndSettle();
    expect(find.textContaining('name: Lakeview'), findsOneWidget);
    expect(find.textContaining('secret-value'), findsNothing);
  });
}
