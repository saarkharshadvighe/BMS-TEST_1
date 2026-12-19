import 'package:flutter/material.dart';

import 'resident_theme.dart';
import 'water/water_snapshot.dart';
import 'widgets/resident_nav.dart';
import 'widgets/water_visuals.dart';

/// Level word shown to residents.
String waterLevelWord(double percent) => percent < 5
    ? 'No water'
    : percent < 25
        ? 'Low water'
        : 'Water is available';

String pressureWord(String? status) => switch (status) {
      'low' => 'Low',
      'high' => 'High',
      'normal' => 'Normal',
      _ => '',
    };

/// Water (dark, full screen). Read-only: residents see levels and status
/// words, never pump controls, modes or electrical values.
class ResidentWaterScreen extends StatelessWidget {
  const ResidentWaterScreen({super.key, required this.snapshot, required this.isDemo, required this.onBack, this.towerName});

  final WaterSnapshot? snapshot;

  /// The resident's own tower (membership); preferred over the source's name.
  final String? towerName;
  final bool isDemo;
  final VoidCallback onBack;

  @override
  Widget build(BuildContext context) {
    final s = snapshot;
    final live = s?.isLive == true;
    return ListView(
      key: const Key('resident-water'),
      padding: EdgeInsets.fromLTRB(RSpace.side, 8, RSpace.side, residentNavClearance(context)),
      children: [
        Row(children: [
          Semantics(
            button: true,
            label: 'Back to Home',
            onTap: onBack,
            excludeSemantics: true,
            child: IconButton(
              key: const Key('water-back'),
              constraints: const BoxConstraints(minWidth: RSpace.touch, minHeight: RSpace.touch),
              onPressed: onBack,
              icon: const Icon(Icons.arrow_back, color: Colors.white),
            ),
          ),
          const SizedBox(width: 4),
          Expanded(child: Text('Water', style: RType.style(22, FontWeight.w700, Colors.white))),
          if (s != null && s.isLive != null) Flexible(child: LiveStatus(isLive: live, lastSeen: s.lastSeen, liveText: 'All sensors live')),
        ]),
        if (isDemo && s != null)
          Padding(
            padding: const EdgeInsets.only(left: 52),
            child: Text('Demo readings', style: RType.style(12, FontWeight.w500, RColors.darkMuted)),
          ),
        const SizedBox(height: RSpace.gap),
        if (s == null)
          _DarkCard(child: Text('Water readings are not available yet.', style: RType.style(14, FontWeight.w500, RColors.darkMuted)))
        else ...[
          if (s.towerTankPercent != null) ...[_TankCard(s: s, towerName: towerName), const SizedBox(height: RSpace.gap)],
          if (s.sumpPercent != null || s.pressureBar != null) ...[
            IntrinsicHeight(
              child: Row(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                if (s.sumpPercent != null) Expanded(child: _SumpCard(s: s)),
                if (s.sumpPercent != null && s.pressureBar != null) const SizedBox(width: 12),
                if (s.pressureBar != null) Expanded(child: _PressureCard(s: s)),
              ]),
            ),
            const SizedBox(height: RSpace.gap),
          ],
          if (s.pumps?.any((p) => p.status != null) == true) _PumpsCard(pumps: s.pumps!, live: live),
        ],
      ],
    );
  }
}

class _DarkCard extends StatelessWidget {
  const _DarkCard({required this.child});

  final Widget child;

  @override
  Widget build(BuildContext context) => Container(
        padding: const EdgeInsets.all(18),
        decoration: BoxDecoration(
          color: RColors.darkCard,
          borderRadius: BorderRadius.circular(RSpace.cardRadius),
          border: Border.all(color: RColors.darkBorder),
        ),
        child: child,
      );
}

class _TankCard extends StatelessWidget {
  const _TankCard({required this.s, this.towerName});

  final WaterSnapshot s;
  final String? towerName;

  @override
  Widget build(BuildContext context) {
    final pct = s.towerTankPercent!;
    final litres = s.towerTankLitres;
    final usage = s.flatUsageTodayLitres;
    final vs = s.flatUsageVsUsualPercent;
    final level = waterLevelWord(pct);
    final levelColor = pct < 25 ? RColors.amberOnDark : RColors.liveSoft;
    return _DarkCard(
      child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
        TankGauge(
          key: const Key('water-tower-tank'),
          width: 132,
          height: 176,
          waves: 2,
          radius: 18,
          percent: pct,
          water: RColors.waterDetail,
          empty: RColors.iotDark,
          semanticsLabel: 'Tower tank ${formatPercent(pct)} percent',
          label: Column(mainAxisSize: MainAxisSize.min, children: [
            Text('${formatPercent(pct)}%', style: RType.style(36, FontWeight.w700, Colors.white)),
            if (litres != null) Text('≈ ${formatLitres(litres)} L', style: RType.style(13, FontWeight.w600, Colors.white)),
          ]),
        ),
        const SizedBox(width: 16),
        Expanded(
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            if (residentTowerLabel(towerName, s) != null)
              Text('${residentTowerLabel(towerName, s)} overhead tank', style: RType.style(13, FontWeight.w600, RColors.darkMuted)),
            const SizedBox(height: 6),
            Text(level, key: const Key('water-level-word'), style: RType.style(18, FontWeight.w700, levelColor)),
            if (s.fillEtaMinutes != null && pct < 100) ...[
              const SizedBox(height: 6),
              Text('Full in about ${s.fillEtaMinutes} min', style: RType.style(13, FontWeight.w500, Colors.white)),
            ],
            if (usage != null) ...[
              const Padding(padding: EdgeInsets.symmetric(vertical: 12), child: Divider(color: RColors.darkBorder, height: 1)),
              Text('Your flat used today', style: RType.style(12, FontWeight.w500, RColors.darkMuted)),
              const SizedBox(height: 2),
              Text('${formatLitres(usage)} L', style: RType.style(18, FontWeight.w700, Colors.white)),
              if (vs != null && vs != 0)
                Text(
                  '${vs.abs()}% ${vs < 0 ? 'less' : 'more'} than usual',
                  key: const Key('water-usage-compare'),
                  style: RType.style(12, FontWeight.w600, vs < 0 ? RColors.liveSoft : RColors.amberOnDark),
                ),
            ],
          ]),
        ),
      ]),
    );
  }
}

class _SumpCard extends StatelessWidget {
  const _SumpCard({required this.s});

  final WaterSnapshot s;

  @override
  Widget build(BuildContext context) {
    final pct = s.sumpPercent!;
    return _DarkCard(
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Text('Underground sump', style: RType.style(13, FontWeight.w600, RColors.darkMuted)),
        const SizedBox(height: 12),
        Row(children: [
          TankGauge(
            width: 44,
            height: 56,
            radius: 10,
            percent: pct,
            water: RColors.waterDetail,
            empty: RColors.iotDark,
            semanticsLabel: 'Sump ${formatPercent(pct)} percent',
          ),
          const SizedBox(width: 12),
          Flexible(child: Text('${formatPercent(pct)}%', style: RType.style(24, FontWeight.w700, Colors.white))),
        ]),
        if (s.daysOfSupply != null) ...[
          const SizedBox(height: 10),
          Text('Enough for ${s.daysOfSupply} ${s.daysOfSupply == 1 ? 'day' : 'days'}',
              style: RType.style(13, FontWeight.w500, Colors.white)),
        ],
      ]),
    );
  }
}

class _PressureCard extends StatelessWidget {
  const _PressureCard({required this.s});

  final WaterSnapshot s;

  @override
  Widget build(BuildContext context) {
    final bar = s.pressureBar!;
    final word = pressureWord(s.pressureStatus);
    final color = s.pressureStatus == null || s.pressureStatus == 'normal' ? RColors.flow : RColors.amberOnDark;
    return _DarkCard(
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Text('Water pressure', style: RType.style(13, FontWeight.w600, RColors.darkMuted)),
        const SizedBox(height: 12),
        Center(
          child: FittedBox(
            fit: BoxFit.scaleDown,
            child: PressureGauge(
              key: const Key('water-pressure-gauge'),
              bar: bar,
              size: 110,
              color: color,
              semanticsLabel: 'Water pressure ${bar.toStringAsFixed(1)} bar${word.isEmpty ? '' : ', $word'}',
            ),
          ),
        ),
        const SizedBox(height: 6),
        Center(child: Text(bar.toStringAsFixed(1), style: RType.style(22, FontWeight.w700, Colors.white))),
        Center(
          child: Text(word.isEmpty ? 'bar' : 'bar · $word', style: RType.style(12, FontWeight.w600, color)),
        ),
      ]),
    );
  }
}

class _PumpsCard extends StatelessWidget {
  const _PumpsCard({required this.pumps, required this.live});

  final List<PumpReading> pumps;
  final bool live;

  String _names(Iterable<PumpReading> list) => list.map((p) => p.name ?? 'Pump').join(', ');

  @override
  Widget build(BuildContext context) {
    final running = pumps.where((p) => p.status == PumpStatus.running).toList();
    final standby = pumps.where((p) => p.status == PumpStatus.standby);
    final off = pumps.where((p) => p.status == PumpStatus.off);
    final fault = pumps.where((p) => p.status == PumpStatus.fault).toList();
    return _DarkCard(
      child: Column(key: const Key('water-pumps'), crossAxisAlignment: CrossAxisAlignment.start, children: [
        Text('Society pumps', style: RType.style(16, FontWeight.w700, Colors.white)),
        const SizedBox(height: 12),
        for (final p in running)
          Padding(
            padding: const EdgeInsets.only(bottom: 10),
            child: Row(children: [
              Semantics(label: '${p.name ?? 'Pump'} running', child: Impeller(running: live, size: 40, background: RColors.iotDark)),
              const SizedBox(width: 12),
              Expanded(
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Text(p.name ?? 'Pump', style: RType.style(15, FontWeight.w700, Colors.white)),
                  if (p.runningMinutes != null)
                    Text('Running for ${p.runningMinutes} min', style: RType.style(12, FontWeight.w500, RColors.darkMuted)),
                ]),
              ),
              const _Pill(text: 'Running', color: RColors.flow),
            ]),
          ),
        for (final p in fault)
          Padding(
            padding: const EdgeInsets.only(bottom: 10),
            child: Row(children: [
              Expanded(child: Text(p.name ?? 'Pump', style: RType.style(15, FontWeight.w700, Colors.white))),
              const _Pill(text: 'Fault', color: RColors.alert, filled: true),
            ]),
          ),
        if (standby.isNotEmpty) _GroupLine(label: 'Standby', names: _names(standby)),
        if (off.isNotEmpty) _GroupLine(label: 'Off', names: _names(off)),
        const SizedBox(height: 8),
        Text('Managed by your society', style: RType.style(12, FontWeight.w500, RColors.darkMuted)),
      ]),
    );
  }
}

class _GroupLine extends StatelessWidget {
  const _GroupLine({required this.label, required this.names});

  final String label;
  final String names;

  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.only(bottom: 6),
        child: Row(children: [
          _Pill(text: label, color: RColors.darkMuted),
          const SizedBox(width: 10),
          Expanded(child: Text(names, style: RType.style(13, FontWeight.w500, Colors.white))),
        ]),
      );
}

class _Pill extends StatelessWidget {
  const _Pill({required this.text, required this.color, this.filled = false});

  final String text;
  final Color color;
  final bool filled;

  @override
  Widget build(BuildContext context) => Container(
        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
        decoration: BoxDecoration(
          color: filled ? color : color.withValues(alpha: 0.14),
          borderRadius: BorderRadius.circular(999),
          border: filled ? null : Border.all(color: color.withValues(alpha: 0.5)),
        ),
        child: Text(text, style: RType.style(12, FontWeight.w700, filled ? Colors.white : color)),
      );
}
