import 'dart:async';
import 'dart:math';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:provider/provider.dart';

import 'package:saark_bms_frontend/core/api_client.dart';
import 'package:saark_bms_frontend/providers/auth_provider.dart';
import 'package:saark_bms_frontend/providers/branding_provider.dart';
import 'package:saark_bms_frontend/providers/theme_provider.dart';
import 'package:saark_bms_frontend/resident/resident_report_screen.dart';
import 'package:saark_bms_frontend/resident/resident_shell.dart';
import 'package:saark_bms_frontend/resident/resident_theme.dart';
import 'package:saark_bms_frontend/resident/water/water_data_source.dart';
import 'package:saark_bms_frontend/resident/water/water_snapshot.dart';
import 'package:saark_bms_frontend/resident/water/water_source_provider.dart';

/// Resident app redesign (2026-12-19): Home, Water, Report an issue.

class _Api extends ApiClient {
  _Api({this.contact = '020 1234 5678', this.complaints, this.notices});

  final String? contact;
  final List<Map<String, dynamic>>? complaints;
  final List<Map<String, dynamic>>? notices;
  final posts = <MapEntry<String, Map<String, dynamic>>>[];

  @override
  Future<dynamic> get(String path) async {
    if (path == '/residential/my-membership') {
      return {
        'societyId': 's-1',
        'towerId': 't-1',
        'flatNumber': '101',
        'societyName': 'Green Park',
        'towerName': 'Tower B-3',
        'residentType': 'Owner',
        'status': 'Approved',
        'societyContactNumber': contact,
      };
    }
    if (path == '/complaints') {
      return complaints ??
          [
            {'id': 'c-1', 'category': 'Low pressure', 'status': 'In progress', 'description': 'Weak flow in the kitchen', 'createdAt': '2026-12-18T10:00:00Z'},
            {'id': 'c-0', 'category': 'Leakage', 'status': 'Resolved', 'description': 'Fixed', 'createdAt': '2026-12-01T10:00:00Z'},
          ];
    }
    if (path.startsWith('/notices')) {
      if (notices == null) throw ApiException(403, 'Access denied to this society'); // unavailable notices
      return notices;
    }
    return <dynamic>[];
  }

  @override
  Future<dynamic> post(String path, Map<String, dynamic> body) async {
    posts.add(MapEntry(path, body));
    return {'id': 'c-new', ...body, 'status': 'Submitted'};
  }
}

class _Auth extends AuthProvider {
  _Auth(super.api);
  @override
  bool get isAuthenticated => true;
  @override
  String? get activePortal => 'residential';
  @override
  Map<String, dynamic>? get workspace => {'portal': 'residential', 'assignmentId': 'r-1', 'role': 'viewer'};
  @override
  Map<String, dynamic>? get user => {
        'id': 'u-res',
        'fullName': 'Asha Kulkarni',
        'email': 'resident@example.test',
        'assignments': [
          {'id': 'r-1', 'role': 'viewer', 'societyId': 's-1', 'towerId': 't-1', 'flatId': 'f-1'},
        ],
      };
}

class _Brand extends BrandingProvider {
  _Brand({this.distributor = true});
  final bool distributor;
  @override
  bool get ready => true;
  @override
  String get companyName => distributor ? 'Bajaj Industries' : 'SAARK';
  @override
  String? get distributorId => distributor ? 'dist-1' : null;
}

/// Random that always lands in the middle: demo jitter becomes zero.
class _MidRandom implements Random {
  @override
  double nextDouble() => 0.5;
  @override
  int nextInt(int max) => 0;
  @override
  bool nextBool() => false;
}

class _ChangingSource extends WaterDataSource {
  final readings = StreamController<WaterSnapshot>();
  @override
  bool get isDemo => true;
  @override
  Stream<WaterSnapshot> watch(String societyId, String towerId) => readings.stream;
}

class _FixedSource extends WaterDataSource {
  _FixedSource(this.snapshot);
  final WaterSnapshot snapshot;
  @override
  Stream<WaterSnapshot> watch(String societyId, String towerId) => Stream.value(snapshot);
}

final _morning = DateTime(2026, 12, 19, 9, 30);

Future<_Api> _pumpShell(
  WidgetTester tester, {
  WaterDataSource? source,
  _Api? api,
  double width = 390,
  double height = 860,
  bool reduceMotion = true,
  BrandingProvider? brand,
  List<Uri>? calls,
}) async {
  tester.view.physicalSize = Size(width, height);
  tester.view.devicePixelRatio = 1;
  addTearDown(tester.view.reset);
  final a = api ?? _Api();
  await tester.pumpWidget(MultiProvider(
    providers: [
      ChangeNotifierProvider<AuthProvider>.value(value: _Auth(a)),
      ChangeNotifierProvider<BrandingProvider>.value(value: brand ?? _Brand()),
      ChangeNotifierProvider<ThemeProvider>(create: (_) => ThemeProvider()),
      Provider<WaterDataSource?>.value(value: source ?? DemoWaterDataSource(random: _MidRandom())),
    ],
    child: MaterialApp(
      builder: (ctx, child) => MediaQuery(data: MediaQuery.of(ctx).copyWith(disableAnimations: reduceMotion), child: child!),
      home: ResidentShell(
        now: () => _morning,
        launcher: (uri) async {
          calls?.add(uri);
          return true;
        },
      ),
    ),
  ));
  if (reduceMotion) {
    await tester.pumpAndSettle(); // settles only because every loop stops under reduced motion
  } else {
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 100));
    await tester.pump(const Duration(milliseconds: 100));
  }
  return a;
}

void main() {
  setUp(() => RType.useGoogleFonts = false);

  test('Resident text and tinted status chips meet 4.5:1 contrast', () {
    double contrast(Color dark, Color light) =>
        (light.computeLuminance() + .05) / (dark.computeLuminance() + .05);
    expect(residentAccent(null), RColors.teal);
    for (final color in [RColors.teal, residentAccent(Colors.yellow), RColors.green, RColors.amber, RColors.alert]) {
      expect(contrast(color, Color.alphaBlend(color.withValues(alpha: .06), Colors.white)), greaterThanOrEqualTo(4.5));
    }
    for (final color in [RColors.waterHome, RColors.waterDetail]) {
      expect(contrast(color, Colors.white), greaterThanOrEqualTo(4.5));
    }
    expect(contrast(RColors.muted, RColors.pageBg), greaterThanOrEqualTo(4.5));
    expect(contrast(RColors.darkCard, RColors.darkMuted), greaterThanOrEqualTo(4.5));
  });

  testWidgets('Home renders every section with demo data at 360 and 430 px', (tester) async {
    for (final width in [360.0, 430.0]) {
      final calls = <Uri>[];
      await _pumpShell(tester, width: width, calls: calls);
      expect(tester.takeException(), isNull, reason: 'no overflow at $width px');

      expect(find.text('Bajaj Industries'), findsOneWidget);
      expect(find.byTooltip('Notices'), findsNothing); // Semantics label, not a tooltip
      expect(find.bySemanticsLabel('Notices'), findsOneWidget);
      expect(find.byKey(const Key('home-bell-dot')), findsNothing); // no notices returned
      expect(find.text('Good morning, Asha'), findsOneWidget);
      expect(find.text('Green Park · Tower B-3 · Flat 101'), findsOneWidget);

      expect(find.text('Your water, live'), findsOneWidget);
      expect(find.byKey(const Key('water-live-pill')), findsOneWidget);
      for (final node in ['Sump', 'Pump', 'Tower tank', 'Your flat']) {
        expect(find.text(node), findsOneWidget, reason: node);
      }
      expect(find.bySemanticsLabel('Tower tank 91 percent'), findsOneWidget);
      expect(find.text('91%'), findsOneWidget);
      expect(find.text('2.4 bar'), findsOneWidget);
      expect(find.text('9 PM'), findsOneWidget);
      expect(find.text('320 L'), findsOneWidget);
      expect(find.text('Demo readings'), findsOneWidget);

      expect(find.text('Report an issue'), findsOneWidget);
      expect(find.text('Call society office'), findsOneWidget);
      expect(find.byKey(const Key('home-open-issue')), findsOneWidget);
      expect(find.descendant(of: find.byKey(const Key('home-open-issue')), matching: find.text('Low pressure')), findsOneWidget);
      expect(find.text('Weak flow in the kitchen'), findsOneWidget);
      expect(find.byKey(const Key('home-notice')), findsNothing);
      expect(tester.getSize(find.byKey(const Key('resident-nav'))).height, lessThan(90)); // floats, never covers the page
      for (final tab in ['Home', 'Water', 'Issues', 'Profile']) {
        expect(find.descendant(of: find.byKey(const Key('resident-nav')), matching: find.text(tab)), findsOneWidget);
      }

      await tester.tap(find.text('Call society office'));
      await tester.pump();
      expect(calls.single.toString(), 'tel:02012345678');

      // Tapping the hero card opens Water.
      await tester.tap(find.text('Your water, live'));
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('resident-water')), findsOneWidget);
      await tester.drag(find.byKey(const Key('resident-water')), const Offset(0, -550));
      await tester.pumpAndSettle();
      expect(find.text('Managed by your society'), findsOneWidget);
      expect(tester.takeException(), isNull);
      await tester.pumpWidget(const SizedBox());
    }
  });

  testWidgets('a null field hides its piece; no number hides Call; independent brand is SAARK Living', (tester) async {
    await _pumpShell(
      tester,
      brand: _Brand(distributor: false),
      api: _Api(contact: null, complaints: const []),
      source: _FixedSource(WaterSnapshot(
        towerTankPercent: 64,
        supplyUntil: DateTime(2026, 12, 19, 21),
        isLive: true,
      )),
    );
    expect(find.text('SAARK Living'), findsOneWidget);
    expect(find.text('64%'), findsOneWidget);
    expect(find.byKey(const Key('stat-supply')), findsOneWidget);
    for (final key in ['stat-pressure', 'stat-today']) {
      expect(find.byKey(Key(key)), findsNothing, reason: key);
    }
    expect(find.text('Sump'), findsNothing);
    expect(find.text('Pump'), findsNothing);
    expect(find.text('Demo readings'), findsNothing);
    expect(find.text('Call society office'), findsNothing);
    expect(find.byKey(const Key('home-open-issue')), findsNothing);
    expect(find.textContaining(RegExp(r'^0 |—')), findsNothing);

    await tester.tap(find.byKey(const Key('resident-nav-water')));
    await tester.pumpAndSettle();
    expect(find.text('Underground sump'), findsNothing);
    expect(find.text('Water pressure'), findsNothing);
    expect(find.text('Society pumps'), findsNothing);
    expect(find.textContaining('≈'), findsNothing); // no capacity, no litres
  });

  for (final (w, h) in [(360.0, 640.0), (400.0, 642.0)]) {
    testWidgets('last cards scroll fully above the floating nav at ${w.toInt()}x${h.toInt()}', (tester) async {
      await _pumpShell(tester, width: w, height: h);
      final navTop = tester.getRect(find.byKey(const Key('resident-nav'))).top;
      await tester.drag(find.byKey(const Key('resident-home')), const Offset(0, -4000));
      await tester.pumpAndSettle();
      expect(tester.getRect(find.byKey(const Key('home-open-issue'))).bottom, lessThanOrEqualTo(navTop - 24));

      await tester.tap(find.byKey(const Key('resident-nav-water')));
      await tester.pumpAndSettle();
      await tester.drag(find.byKey(const Key('resident-water')), const Offset(0, -4000));
      await tester.pumpAndSettle();
      expect(tester.getRect(find.byKey(const Key('water-pumps'))).bottom, lessThanOrEqualTo(navTop - 24));
      expect(tester.takeException(), isNull);
    });
  }

  test('one demo feed per tower: every listener sees the same snapshot', () async {
    final source = DemoWaterDataSource(interval: const Duration(hours: 1));
    final a = await source.watch('s-1', 't-1').first;
    final b = await source.watch('s-1', 't-1').first; // later screen: same latest reading
    expect(b.toJson(), a.toJson());
    expect(identical(selectWaterDataSource(), selectWaterDataSource()), isTrue);
  });

  testWidgets('Home and Water show the same reading from the shared source', (tester) async {
    await _pumpShell(tester, source: DemoWaterDataSource()); // real jitter
    final home = tester.widget<Semantics>(find.descendant(of: find.byKey(const Key('home-tower-tank')), matching: find.byType(Semantics)).first).properties.label;
    await tester.tap(find.byKey(const Key('resident-nav-water')));
    await tester.pumpAndSettle();
    final water = tester.widget<Semantics>(find.descendant(of: find.byKey(const Key('water-tower-tank')), matching: find.byType(Semantics)).first).properties.label;
    expect(water, home);
  });

  testWidgets('Call society office shows with a contact number and hides without one', (tester) async {
    final calls = <Uri>[];
    await _pumpShell(tester, calls: calls);
    expect(find.byKey(const Key('home-call')), findsOneWidget);
    await tester.tap(find.byKey(const Key('home-call')));
    await tester.pumpAndSettle();
    expect(calls.single.scheme, 'tel');

    await tester.pumpWidget(const SizedBox()); // fresh shell state per case
    await _pumpShell(tester, api: _Api(contact: '  '));
    expect(find.byKey(const Key('home-call')), findsNothing);
    await tester.pumpWidget(const SizedBox());
    await _pumpShell(tester, api: _Api(contact: null));
    expect(find.byKey(const Key('home-call')), findsNothing);
  });

  test('sensor hint uses the resident tower name over the source name', () {
    const s = WaterSnapshot(pressureBar: 2.4, pressureStatus: 'normal', towerTankName: 'Tower C', isLive: true);
    expect(sensorHint('Low pressure', s, towerName: 'Tower B-3'), startsWith('Tower B-3 pressure'));
    expect(sensorHint('Low pressure', s), startsWith('Tower C pressure'));
    expect(sensorHint('Low pressure', const WaterSnapshot(pressureBar: 2.4, isLive: true)), startsWith('Your tower pressure'));
  });

  testWidgets('Unknown sensor status does not imply live, normal or stopped', (tester) async {
    const reading = WaterSnapshot(pressureBar: 1.2, pumps: [PumpReading()]);
    await _pumpShell(tester, source: _FixedSource(reading));
    expect(find.byKey(const Key('water-live-pill')), findsNothing);
    expect(find.text('Pump'), findsNothing);
    expect(sensorHint('Low pressure', reading), isNot(contains('normal')));
    expect(sensorHint('Pump noise', reading), isNull);
    await tester.tap(find.byKey(const Key('resident-nav-water')));
    await tester.pumpAndSettle();
    expect(find.text('All sensors live'), findsNothing);
    expect(find.text('Society pumps'), findsNothing);
  });

  testWidgets('offline shows the amber paused banner instead of the live pill', (tester) async {
    await _pumpShell(
      tester,
      source: _FixedSource(WaterSnapshot(towerTankPercent: 80, isLive: false, lastSeen: DateTime(2026, 12, 19, 10, 42))),
    );
    expect(find.byKey(const Key('water-live-pill')), findsNothing);
    expect(find.text('Live data paused · last seen 10:42 AM'), findsOneWidget);
    await tester.tap(find.byKey(const Key('resident-nav-water')));
    await tester.pumpAndSettle();
    expect(find.text('All sensors live'), findsNothing);
    expect(find.text('Live data paused · last seen 10:42 AM'), findsOneWidget);
  });

  testWidgets('Water shows levels and status words but no pump controls', (tester) async {
    await _pumpShell(tester);
    await tester.tap(find.byKey(const Key('resident-nav-water')));
    await tester.pumpAndSettle();
    expect(tester.takeException(), isNull);
    expect(find.text('Water'), findsWidgets);
    expect(find.text('All sensors live'), findsOneWidget);
    expect(find.bySemanticsLabel('Tower tank 91 percent'), findsOneWidget);
    expect(find.text('≈ 9,100 L'), findsOneWidget);
    expect(find.text('Tower B-3 overhead tank'), findsOneWidget); // the resident's own tower
    expect(find.text('Water is available'), findsOneWidget);
    expect(find.text('Full in about 15 min'), findsOneWidget);
    expect(find.text('12% less than usual'), findsOneWidget);
    expect(find.text('Enough for 2 days'), findsOneWidget);
    expect(find.bySemanticsLabel('Water pressure 2.4 bar, Normal'), findsOneWidget);
    expect(find.text('bar · Normal'), findsOneWidget);
    expect(find.text('Society pumps'), findsOneWidget);
    expect(find.text('Running for 17 min'), findsOneWidget);
    expect(find.text('Standby'), findsOneWidget);
    expect(find.text('Pump 1, Pump 2'), findsOneWidget);
    expect(find.text('Managed by your society'), findsOneWidget);

    final pumps = find.byKey(const Key('water-pumps'));
    expect(find.descendant(of: pumps, matching: find.byType(Switch)), findsNothing);
    expect(find.descendant(of: pumps, matching: find.byType(ButtonStyleButton)), findsNothing);
    expect(find.descendant(of: pumps, matching: find.byType(IconButton)), findsNothing);
    for (final word in ['Auto', 'Manual', 'Start', 'Stop', 'Volt', 'Amp', 'Current', 'kW']) {
      expect(find.textContaining(word), findsNothing, reason: word);
    }
    await tester.tap(find.byKey(const Key('water-back')));
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('resident-home')), findsOneWidget);
  });

  testWidgets('the selected category changes the sensor hint', (tester) async {
    const snapshot = WaterSnapshot(
      towerTankName: 'Tower C',
      towerTankPercent: 91,
      pressureBar: 2.4,
      pressureStatus: 'normal',
      flatUsageTodayLitres: 320,
      flatUsageVsUsualPercent: -12,
      pumps: [PumpReading(name: 'Pump 3', status: PumpStatus.running, runningMinutes: 17)],
    );
    expect(sensorHint('Low pressure', snapshot),
        'Tower C pressure reads 2.4 bar right now. That is normal for the tower, so the issue may be on your floor line. We add this reading to your report.');
    expect(sensorHint('Pump noise', snapshot), contains('Pump 3 has been running for 17 min'));
    expect(sensorHint('Low pressure', const WaterSnapshot(towerTankPercent: 50)), isNull);
    expect(sensorHint('Leakage', null), isNull);

    await _pumpShell(tester);
    await tester.tap(find.text('Report an issue'));
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('report-sensor-hint')), findsNothing); // nothing chosen yet
    await tester.tap(find.byKey(const Key('report-category-Low pressure')));
    await tester.pumpAndSettle();
    expect(find.textContaining('Tower B-3 pressure reads 2.4 bar right now. That is normal for the tower'), findsOneWidget);
    await tester.tap(find.byKey(const Key('report-category-Pump noise')));
    await tester.pumpAndSettle();
    expect(find.textContaining('pressure reads'), findsNothing);
    expect(find.textContaining('Pump 3 has been running for 17 min'), findsOneWidget);
  });

  testWidgets('Report sends category, location and sensorSnapshot, then opens Issues', (tester) async {
    final api = await _pumpShell(tester);
    await tester.tap(find.text('Report an issue'));
    await tester.pumpAndSettle();
    expect(find.text("What's wrong?"), findsOneWidget);
    expect(find.text('Send to Green Park'), findsOneWidget);

    await tester.tap(find.byKey(const Key('report-send')));
    await tester.pumpAndSettle();
    expect(find.text('Choose what is wrong.'), findsOneWidget);
    expect(api.posts, isEmpty);

    await tester.tap(find.byKey(const Key('report-category-Low pressure')));
    await tester.tap(find.text('Common area'));
    await tester.enterText(find.byKey(const Key('report-details')), 'Weak flow on the 4th floor corridor tap');
    await tester.pumpAndSettle();
    await tester.scrollUntilVisible(find.byKey(const Key('report-send')), 140, scrollable: find.byType(Scrollable).first);
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('report-send')));
    await tester.pumpAndSettle();

    final post = api.posts.single;
    expect(post.key, '/complaints');
    expect(post.value['category'], 'Low pressure');
    expect(post.value['location'], 'Common area');
    expect(post.value['description'], 'Weak flow on the 4th floor corridor tap');
    final snap = post.value['sensorSnapshot'] as Map;
    expect(snap['pressureBar'], 2.4);
    expect(snap['towerTankPercent'], 91);
    expect(snap['source'], 'demo');

    expect(find.byKey(const Key('resident-issues')), findsOneWidget);
    expect(find.textContaining('Sent to Green Park'), findsOneWidget);
  });

  for (final width in [360.0, 430.0]) {
    testWidgets('Report tracks updates while open and sends latest reading at $width', (tester) async {
      final source = _ChangingSource();
      addTearDown(source.readings.close);
      source.readings.add(const WaterSnapshot(pressureBar: 2.4));
      final api = await _pumpShell(tester, width: width, source: source);
      await tester.tap(find.byKey(const Key('home-report')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const Key('report-category-Low pressure')));
      await tester.pumpAndSettle();
      source.readings.add(const WaterSnapshot(pressureBar: 1.1, pressureStatus: 'low'));
      await tester.pumpAndSettle();
      await tester.scrollUntilVisible(find.byKey(const Key('report-send')), 120, scrollable: find.byType(Scrollable).first);
      await tester.pumpAndSettle();
      expect(find.textContaining('1.1 bar'), findsOneWidget);
      expect(tester.getSize(find.byKey(const Key('report-send'))).height, greaterThanOrEqualTo(44));
      await tester.tap(find.byKey(const Key('report-send')));
      await tester.pumpAndSettle();
      expect(api.posts.single.value['sensorSnapshot'], {'pressureBar': 1.1, 'pressureStatus': 'low', 'source': 'demo'});
      expect(find.byKey(const Key('resident-issues')), findsOneWidget);
      expect(tester.takeException(), isNull);
    });
  }

  testWidgets('optional details: the description falls back to category and location', (tester) async {
    final api = await _pumpShell(tester, source: _FixedSource(const WaterSnapshot()));
    await tester.tap(find.text('Report an issue'));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('report-category-No water')));
    await tester.pumpAndSettle();
    await tester.scrollUntilVisible(find.byKey(const Key('report-send')), 140, scrollable: find.byType(Scrollable).first);
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('report-send')));
    await tester.pumpAndSettle();
    expect(api.posts.single.value.containsKey('sensorSnapshot'), isFalse);
    expect(api.posts.single.value['description'], 'No water (My flat)');
    expect(api.posts.single.value['location'], 'My flat');
  });

  testWidgets('Profile holds My household and Log out; notices come from the bell', (tester) async {
    await _pumpShell(tester, api: _Api(notices: [
      {'title': 'Tank cleaning on Sunday', 'body': 'Water off 10 AM to 1 PM.'},
    ]));
    expect(find.byKey(const Key('home-bell-dot')), findsOneWidget);
    await tester.scrollUntilVisible(find.text('All notices'), 120);
    await tester.pumpAndSettle();
    expect(find.text('Tank cleaning on Sunday'), findsOneWidget);
    await tester.tap(find.text('All notices'));
    await tester.pumpAndSettle();
    expect(find.text('Water off 10 AM to 1 PM.'), findsOneWidget);
    await tester.tapAt(const Offset(10, 10));
    await tester.pumpAndSettle();

    await tester.drag(find.byKey(const Key('resident-home')), const Offset(0, 600));
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('home-bell-dot')), findsNothing);
    await tester.tap(find.byKey(const Key('resident-nav-profile')));
    await tester.pumpAndSettle();
    expect(find.text('My household'), findsOneWidget);
    expect(find.text('Owner'), findsOneWidget);
    expect(find.byKey(const Key('resident-logout')), findsOneWidget);
  });

  testWidgets('animations run normally and stop under reduced motion', (tester) async {
    await _pumpShell(tester, reduceMotion: false);
    expect(tester.binding.hasScheduledFrame, isTrue); // waves, flow and impeller are looping
    await tester.pumpWidget(const SizedBox());
    await _pumpShell(tester, reduceMotion: true);
    expect(tester.binding.hasScheduledFrame, isFalse);
  });
}
