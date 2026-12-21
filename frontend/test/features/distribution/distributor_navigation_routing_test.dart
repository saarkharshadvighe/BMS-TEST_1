import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:provider/provider.dart';

import 'package:saark_bms_frontend/core/network/api_client.dart';
import 'package:saark_bms_frontend/features/auth/state/auth_provider.dart';
import 'package:saark_bms_frontend/app/branding/branding_provider.dart';
import 'package:saark_bms_frontend/app/theme/theme_provider.dart';
import 'package:saark_bms_frontend/features/residential/presentation/residents_screen.dart';
import 'package:saark_bms_frontend/features/hierarchy/presentation/societies_screen.dart';
import 'package:saark_bms_frontend/features/hierarchy/presentation/towers_screen.dart';
import 'package:saark_bms_frontend/features/distribution/presentation/widgets/distributor_shell.dart';
import 'package:saark_bms_frontend/features/society/presentation/widgets/society_workspace_shell.dart';

/// Regression for the 2026-12-16 routing investigation: Distributor-wide menus
/// open full-page directories (no Society-selection pop-up), and the redesigned
/// Society workspace is reachable from explicit directory actions.
class _Api extends ApiClient {
  @override
  Future<dynamic> get(String path) async {
    if (path == '/societies/soc-1') return {'id': 'soc-1', 'name': 'Route Society', 'organisationId': null, 'builderId': null, 'distributorId': 'dist-1'};
    if (path.startsWith('/societies/soc-1/head-status')) return {'status': 'No Head appointed'};
    if (path.startsWith('/societies')) return [{'id': 'soc-1', 'name': 'Route Society', 'societyCode': 'SOC-R1', 'distributorId': 'dist-1', 'isEnabled': true}];
    if (path.startsWith('/towers/') && path.endsWith('/overview')) return {'occupiedFlats': 0, 'vacantFlats': 2};
    if (path.startsWith('/towers')) return [{'id': 't-9', 'name': 'Route Tower', 'societyId': 'soc-1', 'societyName': 'Route Society', 'floors': 1, 'flats': 2, 'flatsCount': 2, 'residentsCount': 0, 'isEnabled': true}];
    if (path.startsWith('/flats')) return [];
    if (path.startsWith('/users/resident-count')) return {'count': 0, 'residents': 0, 'memberships': 0, 'occupiedFlats': 0, 'pendingApprovals': 0};
    return <dynamic>[];
  }
}

class _Auth extends AuthProvider {
  _Auth() : super(_Api());
  @override
  String? get activePortal => 'distributor';
  @override
  Map<String, dynamic>? get workspace => {'portal': 'distributor', 'role': 'distributor_admin', 'distributorId': 'dist-1'};
  @override
  Map<String, dynamic>? get user => {'id': 'u-1', 'fullName': 'Route Admin'};
}

Future<void> _pump(WidgetTester tester) async {
  tester.view.physicalSize = const Size(1600, 1000);
  tester.view.devicePixelRatio = 1;
  addTearDown(tester.view.reset);
  await tester.pumpWidget(MultiProvider(
    providers: [
      ChangeNotifierProvider<AuthProvider>.value(value: _Auth()),
      ChangeNotifierProvider<BrandingProvider>(create: (_) => BrandingProvider()),
      ChangeNotifierProvider<ThemeProvider>(create: (_) => ThemeProvider()),
    ],
    child: const MaterialApp(home: DistributorShell()),
  ));
  await tester.pumpAndSettle();
}

Future<void> _menu(WidgetTester tester, String label) async {
  if (find.text(label).evaluate().isEmpty) {
    await tester.tap(find.text('Properties'));
    await tester.pumpAndSettle();
  }
  await tester.tap(find.text(label).first);
  await tester.pumpAndSettle();
}

void main() {
  testWidgets('Towers & Flats and Residents open full-page directories without a pop-up', (tester) async {
    await _pump(tester);
    await _menu(tester, 'Towers & Flats');
    expect(find.byType(AlertDialog), findsNothing);
    expect(find.byType(TowersScreen), findsOneWidget);
    expect(find.byType(SocietyWorkspaceShell), findsNothing);

    await _menu(tester, 'Residents');
    expect(find.byType(AlertDialog), findsNothing);
    expect(find.byType(ResidentsScreen), findsOneWidget);
    expect(find.byKey(const ValueKey('residents-society-filter')), findsOneWidget);
  });

  testWidgets('Societies directory Open Workspace opens the redesigned Society Operations Centre', (tester) async {
    await _pump(tester);
    await _menu(tester, 'Societies');
    expect(find.byType(SocietiesScreen), findsOneWidget);
    await tester.tap(find.byKey(const ValueKey('open-workspace-soc-1')));
    await tester.pumpAndSettle();
    expect(find.byType(SocietyWorkspaceShell), findsOneWidget);
    expect(find.text('Society Operations Centre'), findsOneWidget);
    expect(find.text('Back to Distributor'), findsOneWidget);

    await tester.tap(find.text('Back to Distributor'));
    await tester.pumpAndSettle();
    expect(find.byType(SocietyWorkspaceShell), findsNothing);
    expect(find.byType(SocietiesScreen), findsOneWidget);
  });

  testWidgets('Distributor-wide View Tower opens the redesigned Towers & Flats page on that tower (view only: no Add/Edit/Delete)', (tester) async {
    await _pump(tester);
    await _menu(tester, 'Towers & Flats');
    // The Distributor views towers; their owners add, edit and delete them.
    expect(find.byKey(const ValueKey('towers-add')), findsNothing);
    expect(find.byTooltip('Edit Tower'), findsNothing);
    expect(find.byTooltip('Delete Tower'), findsNothing);
    await tester.tap(find.text('View Tower'));
    await tester.pumpAndSettle();
    expect(find.text('Towers & Flats Management'), findsOneWidget);
    expect(find.text('Route Tower Floor Stack'), findsOneWidget);
  });
}
