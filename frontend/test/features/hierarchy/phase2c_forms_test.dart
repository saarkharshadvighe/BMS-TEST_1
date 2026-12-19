import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:provider/provider.dart';

import 'package:saark_bms_frontend/core/network/api_client.dart';
import 'package:saark_bms_frontend/features/auth/state/auth_provider.dart';
import 'package:saark_bms_frontend/features/hierarchy/presentation/builder_form_screen.dart';
import 'package:saark_bms_frontend/features/hierarchy/presentation/organisation_form_screen.dart';
import 'package:saark_bms_frontend/features/hierarchy/presentation/society_form_screen.dart';
import 'package:saark_bms_frontend/features/hierarchy/presentation/tower_form_screen.dart';

Widget _withAuth(Widget child) {
  return ChangeNotifierProvider<AuthProvider>.value(
    value: AuthProvider(ApiClient()),
    child: MaterialApp(home: child),
  );
}

void main() {
  testWidgets('organisation sub-form shows inherited parent and dedicated page',
      (tester) async {
    await tester.pumpWidget(_withAuth(const OrganisationFormScreen(
      lockedParentOrganisationId: 'org-1',
      lockedParentOrganisationName: 'Pharama info',
    )));
    expect(find.text('Create Sub-organisation'), findsWidgets);
    expect(find.text('Parent Organisation'), findsOneWidget);
    expect(find.text('Pharama info'), findsOneWidget);
  });

  testWidgets('sub-builder form shows inherited parent and correct action label',
      (tester) async {
    await tester.pumpWidget(_withAuth(const BuilderFormScreen(
      lockedParentBuilderId: 'builder-1',
      lockedParentBuilderName: 'Crest Developers 1',
      lockedOrganisationId: 'org-1',
      lockedOrganisationName: 'Pharama info',
    )));
    expect(find.text('Create Sub-builder'), findsWidgets);
    expect(find.text('Parent Builder'), findsOneWidget);
    expect(find.text('Crest Developers 1'), findsOneWidget);
    expect(find.text('Inherited Organisation'), findsOneWidget);
    expect(find.text('Pharama info'), findsOneWidget);
  });

  testWidgets('society form keeps the owning business locked', (tester) async {
    await tester.pumpWidget(_withAuth(const SocietyFormScreen(
      lockedOrganisationId: 'org-1',
      lockedOrganisationName: 'Pharama info',
    )));
    expect(find.text('Create Society'), findsWidgets);
    expect(find.text('Pharama info'), findsOneWidget);
    expect(find.text('Parent Organisation *'), findsNothing);
  });

  testWidgets('tower form keeps the selected society locked', (tester) async {
    await tester.pumpWidget(_withAuth(const TowerFormScreen(
      lockedSocietyId: 'soc-1',
      lockedSocietyName: 'Green Society',
    )));
    expect(find.text('Add Tower'), findsWidgets);
    expect(find.text('Green Society'), findsOneWidget);
    expect(find.text('Parent Society *'), findsNothing);
  });
}
