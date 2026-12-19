import 'dart:async';
import 'dart:math';

import 'water_snapshot.dart';

/// Where the resident app gets water/pump readings for one tower.
///
/// DEVICE TEAM: implement this (e.g. `ApiWaterDataSource`) and return it from
/// `selectWaterDataSource()` in `water_source_provider.dart`. Nothing else in
/// the resident app needs to change. Leave any field you cannot measure null:
/// the UI hides that piece.
abstract class WaterDataSource {
  Stream<WaterSnapshot> watch(String societyId, String towerId);

  /// True only for [DemoWaterDataSource]; the UI then labels readings "Demo".
  bool get isDemo => false;
}

/// DEMO readings until the IoT integration is ready. Emits immediately and
/// then every [interval] with a tiny random variation. Not real telemetry.
///
/// One feed per tower is shared by every listener: a screen that starts
/// listening gets the same latest snapshot the other screens are showing,
/// never a fresh random one.
class DemoWaterDataSource extends WaterDataSource {
  DemoWaterDataSource({this.interval = const Duration(seconds: 10), Random? random})
      : _random = random ?? Random();

  final Duration interval;
  final Random _random;
  final _feeds = <String, _DemoFeed>{};

  @override
  bool get isDemo => true;

  @override
  Stream<WaterSnapshot> watch(String societyId, String towerId) {
    final feed = _feeds.putIfAbsent('$societyId/$towerId', () => _DemoFeed(interval, _next));
    late final StreamController<WaterSnapshot> controller;
    controller = StreamController<WaterSnapshot>(
      onListen: () => feed.add(controller),
      onCancel: () => feed.remove(controller),
    );
    return controller.stream;
  }

  double _jitter(double value, double spread) => value + (_random.nextDouble() * 2 - 1) * spread;

  WaterSnapshot _next() {
    final now = DateTime.now();
    final tank = _jitter(91, 0.6).clamp(0, 100).toDouble();
    return WaterSnapshot(
      towerTankPercent: double.parse(tank.toStringAsFixed(0)),
      towerTankCapacityLitres: 10000,
      sumpPercent: double.parse(_jitter(68, 0.6).toStringAsFixed(0)),
      fillEtaMinutes: 15,
      daysOfSupply: 2,
      pressureBar: double.parse(_jitter(2.4, 0.04).toStringAsFixed(1)),
      pressureStatus: 'normal',
      supplyUntil: DateTime(now.year, now.month, now.day, 21),
      flatUsageTodayLitres: 320 + _random.nextInt(3),
      flatUsageVsUsualPercent: -12,
      pumps: const [
        PumpReading(name: 'Pump 1', status: PumpStatus.standby),
        PumpReading(name: 'Pump 2', status: PumpStatus.standby),
        PumpReading(name: 'Pump 3', status: PumpStatus.running, runningMinutes: 17),
      ],
      isLive: true,
      lastSeen: now,
    );
  }
}

/// Shared demo readings for one tower. The timer runs only while someone
/// listens; the latest snapshot is kept so a returning screen shows it.
class _DemoFeed {
  _DemoFeed(this.interval, this.next);

  final Duration interval;
  final WaterSnapshot Function() next;
  final _listeners = <StreamController<WaterSnapshot>>{};
  WaterSnapshot? _latest;
  Timer? _timer;

  void add(StreamController<WaterSnapshot> c) {
    _listeners.add(c);
    c.add(_latest ??= next());
    _timer ??= Timer.periodic(interval, (_) {
      final s = _latest = next();
      for (final l in _listeners.toList()) {
        l.add(s);
      }
    });
  }

  void remove(StreamController<WaterSnapshot> c) {
    _listeners.remove(c);
    if (_listeners.isEmpty) {
      _timer?.cancel();
      _timer = null;
    }
  }
}
