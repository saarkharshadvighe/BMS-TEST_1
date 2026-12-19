import 'package:flutter/foundation.dart';

/// Pump state as shown to residents (read-only).
enum PumpStatus { running, standby, off, fault }

PumpStatus? pumpStatusFrom(String? value) => switch (value) {
      'running' => PumpStatus.running,
      'standby' => PumpStatus.standby,
      'off' => PumpStatus.off,
      'fault' => PumpStatus.fault,
      _ => null,
    };

@immutable
class PumpReading {
  const PumpReading({this.name, this.status, this.runningMinutes});

  final String? name;
  final PumpStatus? status;
  final int? runningMinutes;

  Map<String, dynamic> toJson() => {
        if (name != null) 'name': name,
        if (status != null) 'status': status!.name,
        if (runningMinutes != null) 'runningMinutes': runningMinutes,
      };
}

/// One reading of a tower's water system. EVERY field is optional: the UI
/// hides the piece that a missing field would fill (never "0" or a dash).
@immutable
class WaterSnapshot {
  const WaterSnapshot({
    this.towerTankPercent,
    this.towerTankCapacityLitres,
    this.towerTankName,
    this.sumpPercent,
    this.fillEtaMinutes,
    this.daysOfSupply,
    this.pressureBar,
    this.pressureStatus,
    this.supplyUntil,
    this.flatUsageTodayLitres,
    this.flatUsageVsUsualPercent,
    this.pumps,
    this.isLive,
    this.lastSeen,
  });

  /// 0–100.
  final double? towerTankPercent;
  final int? towerTankCapacityLitres;
  /// e.g. "Tower C".
  final String? towerTankName;
  /// 0–100.
  final double? sumpPercent;
  final int? fillEtaMinutes;
  final int? daysOfSupply;
  final double? pressureBar;
  /// 'normal' | 'low' | 'high'.
  final String? pressureStatus;
  final DateTime? supplyUntil;
  final int? flatUsageTodayLitres;
  /// Negative = less than usual.
  final int? flatUsageVsUsualPercent;
  final List<PumpReading>? pumps;
  final bool? isLive;
  final DateTime? lastSeen;

  /// Litres in the tower tank, when both the level and the capacity are known.
  int? get towerTankLitres => towerTankPercent == null || towerTankCapacityLitres == null
      ? null
      : (towerTankCapacityLitres! * towerTankPercent! / 100).round();

  /// The readings attached to a resident's issue report.
  Map<String, dynamic> toJson() => {
        if (towerTankPercent != null) 'towerTankPercent': towerTankPercent,
        if (towerTankCapacityLitres != null) 'towerTankCapacityLitres': towerTankCapacityLitres,
        if (towerTankName != null) 'towerTankName': towerTankName,
        if (sumpPercent != null) 'sumpPercent': sumpPercent,
        if (fillEtaMinutes != null) 'fillEtaMinutes': fillEtaMinutes,
        if (daysOfSupply != null) 'daysOfSupply': daysOfSupply,
        if (pressureBar != null) 'pressureBar': pressureBar,
        if (pressureStatus != null) 'pressureStatus': pressureStatus,
        if (supplyUntil != null) 'supplyUntil': supplyUntil!.toIso8601String(),
        if (flatUsageTodayLitres != null) 'flatUsageTodayLitres': flatUsageTodayLitres,
        if (flatUsageVsUsualPercent != null) 'flatUsageVsUsualPercent': flatUsageVsUsualPercent,
        if (pumps != null) 'pumps': pumps!.map((p) => p.toJson()).toList(),
        if (isLive != null) 'isLive': isLive,
        if (lastSeen != null) 'lastSeen': lastSeen!.toIso8601String(),
      };
}

/// Tower name shown to the resident: their own tower from the membership
/// first, then the data source's name, else null (the label is hidden).
String? residentTowerLabel(String? membershipTower, WaterSnapshot? s) {
  final own = membershipTower?.trim();
  if (own != null && own.isNotEmpty && own != '-') return own;
  final source = s?.towerTankName?.trim();
  return source == null || source.isEmpty ? null : source;
}
