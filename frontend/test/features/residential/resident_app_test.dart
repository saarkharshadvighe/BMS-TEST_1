import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:provider/provider.dart';

import 'package:saark_bms_frontend/core/network/api_client.dart';
import 'package:saark_bms_frontend/features/auth/state/auth_provider.dart';
import 'package:saark_bms_frontend/app/branding/branding_provider.dart';
import 'package:saark_bms_frontend/app/theme/theme_provider.dart';
import 'package:saark_bms_frontend/features/residential/resident_app/resident_api.dart';
import 'package:saark_bms_frontend/features/residential/resident_app/resident_shell.dart';
import 'package:saark_bms_frontend/features/residential/resident_app/pages/resident_water_page.dart';
import 'package:saark_bms_frontend/features/residential/presentation/residential_portal_screen.dart';

/// Resident module (2026-12-21): shell navigation, real water levels from
/// /residential/my-tanks, coming-soon sections and issue reporting.
/// All data below is synthetic test data.

class _Api extends ApiClient {
  _Api({this.tanks, this.complaints});

  final List<Map<String, dynamic>>? tanks;
  final List<Map<String, dynamic>>? complaints;

  final gets = <String>[];
  final posts = <MapEntry<String, Map<String, dynamic>>>[];

  @override
  Future<dynamic> get(String path) async {
    gets.add(path);
    if (path == '/residential/my-membership') {
      return {
        'societyId': 's-1',
        'towerId': 't-1',
        'flatNumber': '101',
        'societyName': 'Test Society',
        'towerName': 'Tower A',
        'residentType': 'Owner',
        'status': 'Approved',
      };
    }
    if (path == '/residential/my-tanks') {

      return {
        'societyName': 'Test Society',
        'towerName': 'Tower A',
        'thresholds': {'fullPercent': 85, 'lowPercent': 25},
        'tanks': tanks ?? const [],
      };
    }
    if (path == '/complaints') return complaints ?? const [];
    if (path.startsWith('/notices')) return const [];
    return const [];
  }

  @override
  Future<dynamic> post(String path, Map<String, dynamic> body) async {
    posts.add(MapEntry(path, body));
    return {'id': 'c-new', ...body, 'status': 'Submitted'};
  }
}

Map<String, dynamic> _tank(String key, String name, {int? level, int? capacity, int? available, String status = 'Normal', bool stale = false}) => {
      'key': key,
      'name': name,
      'location': 'Terrace',
      'capacityLiters': capacity,
      'levelPercent': level,
      'availableLiters': available,
      'status': status,
      'isStale': stale,
      'lastUpdated': DateTime.now().subtract(const Duration(minutes: 2)).toIso8601String(),
    };

/// [settle] is false when a page has the endlessly animated tank gauge.
Future<void> _pump(WidgetTester tester, ApiClient api, Widget home, {Size size = const Size(1300, 900), bool settle = true}) async {
  tester.view.physicalSize = size;
  tester.view.devicePixelRatio = 1;
  addTearDown(tester.view.reset);
  await tester.pumpWidget(MultiProvider(
    providers: [
      ChangeNotifierProvider<AuthProvider>.value(value: AuthProvider(api)),
      ChangeNotifierProvider<BrandingProvider>(create: (_) => BrandingProvider()),
      ChangeNotifierProvider<ThemeProvider>(create: (_) => ThemeProvider()),
    ],
    child: MaterialApp(home: home),
  ));
  if (settle) {
    await tester.pumpAndSettle();
  } else {
    for (var i = 0; i < 5; i++) {
      await tester.pump(const Duration(milliseconds: 100));
    }
  }
}

void main() {
  testWidgets('Sidebar shows every resident section and coming-soon pages', (tester) async {
    await _pump(tester, _Api(), const ResidentShell());
    for (final label in ['Dashboard', 'Water Levels', 'Parking System', 'Fire System', 'Home Automation', 'Report Issues', 'Logout']) {
      expect(find.text(label), findsWidgets, reason: label);
    }
    await tester.tap(find.text('Parking System').first);
    await tester.pumpAndSettle();
    expect(find.text('Parking System – Coming Soon'), findsOneWidget);
    await tester.tap(find.text('Fire System').first);
    await tester.pumpAndSettle();
    expect(find.text('Fire System – Coming Soon'), findsOneWidget);
    await tester.tap(find.text('Home Automation').first);
    await tester.pumpAndSettle();
    expect(find.text('Home Automation – Coming Soon'), findsOneWidget);
  });

  testWidgets('Logout asks for confirmation first', (tester) async {
    await _pump(tester, _Api(), const ResidentShell());
    await tester.tap(find.text('Logout').first);
    await tester.pumpAndSettle();
    expect(find.text('Log out?'), findsOneWidget);
    await tester.tap(find.text('Cancel'));
    await tester.pumpAndSettle();
    expect(find.text('Log out?'), findsNothing);
  });

  testWidgets('Water page shows only resident fields from the backend', (tester) async {
    final api = _Api(tanks: [
      _tank('k1', 'Overhead Tank 1', level: 72, capacity: 10000, available: 7200),
      _tank('k2', 'Sump', level: 20, capacity: 20000, available: 4000, status: 'Low'),
      _tank('k3', 'Overhead Tank 2', status: 'Offline'),
    ]);
    await _pump(tester, api, ResidentWaterPage(api: ResidentApi(api), refreshEvery: const Duration(hours: 1)), settle: false);
    expect(api.gets, contains('/residential/my-tanks'));
    expect(find.text('Overhead Tank 1'), findsOneWidget);
    expect(find.textContaining('7,200 L').evaluate().isNotEmpty || find.textContaining('7200 L').evaluate().isNotEmpty, isTrue);
    expect(find.text('Low water'), findsWidgets);
    expect(find.text('Offline'), findsWidgets);
    // Technical device details never reach the resident screen.
    expect(find.textContaining('MAC'), findsNothing);
    expect(find.textContaining('sensor', findRichText: true), findsNothing);
  });

  testWidgets('Water page has a clear empty state', (tester) async {
    final api = _Api(tanks: const []);
    await _pump(tester, api, ResidentWaterPage(api: ResidentApi(api), refreshEvery: const Duration(hours: 1)));
    expect(find.text('No water tanks are connected for your tower yet'), findsOneWidget);
  });

  testWidgets('Report Issues sends title, category and description', (tester) async {
    final api = _Api(complaints: [
      {
        'id': 'c-1', 'title': 'Leak in lobby', 'category': 'Maintenance', 'description': 'Water on floor',
        'status': 'Resolved', 'resolutionNotes': 'Fixed by plumber', 'createdAt': '2026-12-01T10:00:00Z',
      },
    ]);
    await _pump(tester, api, const ResidentShell(initialSection: ResidentSection.issues));
    expect(find.text('Leak in lobby'), findsOneWidget);
    expect(find.textContaining('Fixed by plumber'), findsOneWidget);

    await tester.enterText(find.byKey(const ValueKey('issue-title')), 'No water in flat');
    await tester.tap(find.byKey(const ValueKey('issue-category')));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Water Supply').last);
    await tester.pumpAndSettle();
    await tester.enterText(find.byKey(const ValueKey('issue-description')), 'No supply since morning');
    final submit = find.text('Submit issue');
    await tester.ensureVisible(submit);
    await tester.tap(submit);
    await tester.pumpAndSettle();

    final sent = api.posts.singleWhere((p) => p.key == '/complaints').value;
    expect(sent['title'], 'No water in flat');
    expect(sent['category'], 'Water Supply');
    expect(sent['description'], 'No supply since morning');
    expect(sent.containsKey('societyId'), isFalse, reason: 'scope comes from the approved membership');
  });

  test('Issue status labels are resident friendly', () {
    expect(residentIssueStatusLabel('Submitted'), 'Open');
    expect(residentIssueStatusLabel('In Progress'), 'In progress');
    expect(residentIssueStatusLabel('Closed'), 'Resolved');
    expect(residentIssueStatusLabel('Rejected'), 'Rejected');
  });

  test('Login messages explain pending and rejected registrations', () {
    expect(residentLoginMessage(ApiException(401, 'Membership is pending email verification')), contains('verify your email'));
    expect(residentLoginMessage(ApiException(401, 'Membership is pending society head approval')), contains('waiting for your Society Head'));
    expect(residentLoginMessage(ApiException(401, 'Membership was rejected')), contains('not approved'));
    expect(residentLoginMessage(ApiException(401, 'Invalid credentials')), 'Incorrect email or password.');
  });
}
