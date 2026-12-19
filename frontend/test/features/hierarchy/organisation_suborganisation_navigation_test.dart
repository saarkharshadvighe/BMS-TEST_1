import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:provider/provider.dart';

import 'package:saark_bms_frontend/core/network/api_client.dart';
import 'package:saark_bms_frontend/features/auth/state/auth_provider.dart';
import 'package:saark_bms_frontend/app/branding/branding_provider.dart';
import 'package:saark_bms_frontend/app/theme/theme_provider.dart';
import 'package:saark_bms_frontend/features/hierarchy/presentation/organisations_screen.dart';
import 'package:saark_bms_frontend/features/hierarchy/presentation/widgets/organisation_shell.dart';

class _OrganisationNavigationApi extends ApiClient {
  @override
  Future<dynamic> get(String path) async {
    if (path.contains('/overview')) {
      return <String, dynamic>{
        'subOrganisations': 0,
        'builders': 0,
        'societies': 0,
        'towers': 0,
        'flats': 0,
        'equipment': 0,
        'parentOrganisationId': null,
      };
    }
    if (path.startsWith('/audit-logs')) return <dynamic>[];
    if (path.startsWith('/distributors')) return <dynamic>[];
    if (path.startsWith('/organisations')) {
      return <dynamic>[
        <String, dynamic>{
          'id': 'child-1',
          'name': 'Existing Child',
          'parentOrganisationId': 'org-1',
        },
      ];
    }
    if (path.startsWith('/builders') ||
        path.startsWith('/societies') ||
        path.startsWith('/projects')) {
      return <dynamic>[];
    }
    return <dynamic>[];
  }
}

class _DistributorAuthProvider extends AuthProvider {
  _DistributorAuthProvider() : super(_OrganisationNavigationApi());

  @override
  String? get activePortal => 'distributor';

  @override
  Map<String, dynamic>? get workspace => <String, dynamic>{
        'portal': 'distributor',
        'distributorId': 'dist-1',
      };
}

Widget _host(Widget child) {
  final auth = _DistributorAuthProvider();
  return MultiProvider(
    providers: [
      ChangeNotifierProvider<AuthProvider>.value(value: auth),
      ChangeNotifierProvider<BrandingProvider>(create: (_) => BrandingProvider()),
      ChangeNotifierProvider<ThemeProvider>(create: (_) => ThemeProvider()),
    ],
    child: MaterialApp(home: child),
  );
}

void main() {
  testWidgets('dashboard quick action carries organisation parent context',
      (tester) async {
    await tester.pumpWidget(_host(const OrganisationShell(
      organisationId: 'org-1',
      organisationName: 'Pharama info',
    )));
    await tester.pumpAndSettle();

    final dashboardAction = find.text('Add Sub-organisation').first;
    await tester.ensureVisible(dashboardAction);
    await tester.tap(dashboardAction);
    await tester.pumpAndSettle();
    final directoryAction = find.widgetWithText(FilledButton, 'Add Sub-organisation');
    await tester.ensureVisible(directoryAction);
    await tester.tap(directoryAction);
    await tester.pumpAndSettle();

    expect(find.text('Create Sub-organisation'), findsWidgets);
    expect(find.text('Pharama info'), findsOneWidget);
  });

  testWidgets('sub-organisations directory carries organisation parent context',
      (tester) async {
    await tester.pumpWidget(_host(const Scaffold(
      body: OrganisationsScreen(
        parentOrganisationId: 'org-1',
        parentOrganisationName: 'Pharama info',
        showSubOrganisations: true,
      ),
    )));
    await tester.pumpAndSettle();

    final directoryAction = find.widgetWithText(FilledButton, 'Add Sub-organisation');
    await tester.ensureVisible(directoryAction);
    await tester.tap(directoryAction);
    await tester.pumpAndSettle();

    expect(find.text('Create Sub-organisation'), findsWidgets);
    expect(find.text('Pharama info'), findsOneWidget);
  });
}
