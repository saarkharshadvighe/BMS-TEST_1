import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:provider/provider.dart';
import 'package:saark_bms_frontend/core/network/api_client.dart';
import 'package:saark_bms_frontend/features/auth/state/auth_provider.dart';
import 'package:saark_bms_frontend/features/society/presentation/residents_issues_screen.dart';

/// Society Head "Residents Issues" (2026-12-21): server-side filters, pages
/// and status updates with a response. Synthetic data only.
class _Api extends ApiClient {
  final gets = <String>[];
  final patches = <MapEntry<String, Map<String, dynamic>>>[];
  @override
  Future<dynamic> get(String path) async {
    gets.add(path);
    if (path.startsWith('/towers')) {
      return [
        {'id': 't-1', 'name': 'Tower A'},
      ];
    }
    final page = Uri.parse(path).queryParameters['page'] ?? '1';
    return {
      'items': [
        {
          'id': 'c-$page', 'title': 'Issue on page $page', 'category': 'Water Supply', 'status': 'Submitted',
          'description': 'No water', 'residentEmail': 'resident@example.test', 'towerName': 'Tower A',
          'flatNumber': '101', 'societyName': 'Test Society', 'createdAt': '2026-12-01T10:00:00Z',
        },
      ],
      'total': 3,
      'page': int.parse(page),
      'limit': 2,
    };
  }

  @override
  Future<dynamic> patch(String path, Map<String, dynamic> body) async {
    patches.add(MapEntry(path, body));
    return {'id': 'c-1', ...body};
  }
}

void main() {
  testWidgets('Lists, filters, pages and updates resident issues', (tester) async {
    tester.view.physicalSize = const Size(1300, 900);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);
    final api = _Api();
    await tester.pumpWidget(ChangeNotifierProvider<AuthProvider>.value(
      value: AuthProvider(api),
      child: const MaterialApp(home: Scaffold(body: ResidentsIssuesScreen(societyId: 's-1', pageSize: 2))),
    ));
    await tester.pumpAndSettle();

    expect(find.text('Residents Issues'), findsOneWidget);
    expect(find.text('Issue on page 1'), findsOneWidget);
    expect(api.gets.last, contains('societyId=s-1'));
    expect(find.textContaining('page 1 of 2'), findsOneWidget);

    await tester.tap(find.byTooltip('Next page'));
    await tester.pumpAndSettle();
    expect(find.text('Issue on page 2'), findsOneWidget);

    await tester.enterText(find.byKey(const ValueKey('issues-search')), 'resident@');
    await tester.pump(const Duration(milliseconds: 500));
    await tester.pumpAndSettle();
    expect(api.gets.last, contains('search=resident%40'));
    expect(api.gets.last, contains('page=1'));

    await tester.tap(find.text('Issue on page 1'));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const ValueKey('issue-status')));
    await tester.pumpAndSettle();
    await tester.tap(find.text('In progress').last);
    await tester.pumpAndSettle();
    await tester.enterText(find.byKey(const ValueKey('issue-response')), 'Plumber booked');
    await tester.tap(find.text('Save'));
    await tester.pumpAndSettle();
    final p = api.patches.single;
    expect(p.key, '/complaints/c-1/status');
    expect(p.value['status'], 'In Progress');
    expect(p.value['resolutionNotes'], 'Plumber booked');
  });
}
