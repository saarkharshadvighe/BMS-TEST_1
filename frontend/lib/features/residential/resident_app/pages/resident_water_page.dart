import 'dart:async';

import 'package:flutter/material.dart';

import '../resident_api.dart';
import '../resident_theme.dart';
import '../widgets/water_visuals.dart';

/// How often the water page refreshes the readings from the backend.
const residentWaterRefresh = Duration(seconds: 15);

/// Colour and label for a resident tank status.
({Color color, String label, IconData icon}) residentTankStatusStyle(String status) {
  switch (status) {
    case 'Full':
      return (color: RColors.green, label: 'Full', icon: Icons.check_circle_outline);
    case 'Normal':
      return (color: RColors.teal, label: 'Normal', icon: Icons.water_drop_outlined);
    case 'Low':
      return (color: RColors.amber, label: 'Low water', icon: Icons.warning_amber_rounded);
    case 'Empty':
      return (color: RColors.alert, label: 'Empty', icon: Icons.error_outline);
    case 'Stale':
      return (color: RColors.amber, label: 'Not updating', icon: Icons.history);
    case 'Offline':
      return (color: RColors.muted, label: 'Offline', icon: Icons.cloud_off_outlined);
    case 'Unavailable':
      return (color: RColors.muted, label: 'Not available', icon: Icons.block);
    default:
      return (color: RColors.muted, label: 'No reading yet', icon: Icons.hourglass_empty);
  }
}

String residentLastUpdated(DateTime? t, {DateTime? now}) {
  if (t == null) return 'No reading received yet';
  final diff = (now ?? DateTime.now()).difference(t);
  if (diff.inSeconds < 60) return 'Updated just now';
  if (diff.inMinutes < 60) return 'Updated ${diff.inMinutes} min ago';
  if (diff.inHours < 24) return 'Updated ${diff.inHours} h ago';
  return 'Updated ${t.day}/${t.month}/${t.year} ${formatClock(t)}';
}

/// Water levels of the resident's own tower, from GET /residential/my-tanks.
class ResidentWaterPage extends StatefulWidget {
  const ResidentWaterPage({super.key, required this.api, this.refreshEvery = residentWaterRefresh});
  final ResidentApi api;
  final Duration refreshEvery;

  @override
  State<ResidentWaterPage> createState() => _ResidentWaterPageState();
}

class _ResidentWaterPageState extends State<ResidentWaterPage> {
  ResidentTanks? _data;
  bool _loading = true;
  String? _error;
  Timer? _timer;

  @override
  void initState() {
    super.initState();
    _load();
    _timer = Timer.periodic(widget.refreshEvery, (_) => _load(silent: true));
  }

  @override
  void dispose() {
    _timer?.cancel();
    super.dispose();
  }

  Future<void> _load({bool silent = false}) async {
    if (!silent) {
      setState(() {
        _loading = true;
        _error = null;
      });
    }
    try {
      final data = await widget.api.tanks();
      if (!mounted) return;
      setState(() {
        _data = data;
        _error = null;
        _loading = false;
      });
    } catch (_) {
      if (!mounted) return;
      setState(() {
        // Keep the last readings on screen if a background refresh fails.
        if (!silent || _data == null) _error = 'Could not load water levels.';
        _loading = false;
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    if (_loading && _data == null) return const Center(child: CircularProgressIndicator());
    if (_error != null && _data == null) {
      return _Message(
        icon: Icons.cloud_off_outlined,
        title: _error!,
        action: OutlinedButton(onPressed: _load, child: const Text('Try again')),
      );
    }
    final data = _data!;
    if (data.tanks.isEmpty) {
      return _Message(
        icon: Icons.water_drop_outlined,
        title: 'No water tanks are connected for your tower yet',
        subtitle: 'Tanks appear here once your society connects them.',
        action: OutlinedButton(onPressed: _load, child: const Text('Refresh')),
      );
    }
    return RefreshIndicator(
      onRefresh: _load,
      child: ListView(
        padding: const EdgeInsets.all(RSpace.side),
        children: [
          Row(
            children: [
              Expanded(
                child: Text(
                  data.towerName == null ? 'Your tanks' : 'Tanks for ${data.towerName}',
                  style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w700, color: RColors.ink),
                ),
              ),
              IconButton(tooltip: 'Refresh', onPressed: _load, icon: const Icon(Icons.refresh)),
            ],
          ),
          Text(
            'Low below ${data.lowPercent}% · Full from ${data.fullPercent}% · refreshes every ${widget.refreshEvery.inSeconds} s',
            style: const TextStyle(color: RColors.muted, fontSize: 12),
          ),
          const SizedBox(height: RSpace.gap),
          Wrap(
            spacing: RSpace.gap,
            runSpacing: RSpace.gap,
            children: [for (final t in data.tanks) ResidentTankCard(tank: t)],
          ),
        ],
      ),
    );
  }
}

class ResidentTankCard extends StatelessWidget {
  const ResidentTankCard({super.key, required this.tank, this.width = 300});
  final ResidentTank tank;
  final double width;

  @override
  Widget build(BuildContext context) {
    final style = residentTankStatusStyle(tank.status);
    final level = tank.levelPercent;
    return Container(
      key: ValueKey('tank-${tank.key}'),
      width: width,
      padding: const EdgeInsets.all(18),
      decoration: BoxDecoration(
        color: RColors.iotDark,
        borderRadius: BorderRadius.circular(RSpace.cardRadius),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Expanded(
                child: Text(tank.name,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w700, fontSize: 16)),
              ),
              _StatusChip(label: style.label, color: style.color, icon: style.icon),
            ],
          ),
          if (tank.location != null)
            Text(tank.location!, style: const TextStyle(color: RColors.darkMuted, fontSize: 12)),
          const SizedBox(height: 14),
          Row(
            crossAxisAlignment: CrossAxisAlignment.end,
            children: [
              TankGauge(
                width: 86,
                height: 120,
                percent: (level ?? 0).toDouble(),
                water: level == null ? RColors.darkBorder : (tank.isStale ? RColors.darkMuted : RColors.waterHome),
                semanticsLabel: level == null ? '${tank.name}: no reading' : '${tank.name}: $level percent',
              ),
              const SizedBox(width: 16),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(level == null ? '—' : '$level%',
                        style: const TextStyle(color: Colors.white, fontSize: 32, fontWeight: FontWeight.w800)),
                    const SizedBox(height: 4),
                    if (tank.availableLiters != null)
                      Text('${formatLitres(tank.availableLiters!)} L available',
                          style: const TextStyle(color: RColors.liveSoft, fontSize: 13)),
                    Text(
                      tank.capacityLiters == null ? 'Capacity not set' : 'Capacity ${formatLitres(tank.capacityLiters!)} L',
                      style: const TextStyle(color: RColors.darkMuted, fontSize: 12),
                    ),
                  ],
                ),
              ),
            ],
          ),
          const SizedBox(height: 12),
          Text(
            tank.isStale ? 'Last known level · ${residentLastUpdated(tank.lastUpdated)}' : residentLastUpdated(tank.lastUpdated),
            style: TextStyle(color: tank.isStale ? RColors.amberOnDark : RColors.darkMuted, fontSize: 12),
          ),
        ],
      ),
    );
  }
}

class _StatusChip extends StatelessWidget {
  const _StatusChip({required this.label, required this.color, required this.icon});
  final String label;
  final Color color;
  final IconData icon;

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
      decoration: BoxDecoration(color: Colors.white, borderRadius: BorderRadius.circular(20)),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Icon(icon, size: 14, color: color),
          const SizedBox(width: 4),
          Text(label, style: TextStyle(color: color, fontWeight: FontWeight.w700, fontSize: 12)),
        ],
      ),
    );
  }
}

class _Message extends StatelessWidget {
  const _Message({required this.icon, required this.title, this.subtitle, this.action});
  final IconData icon;
  final String title;
  final String? subtitle;
  final Widget? action;

  @override
  Widget build(BuildContext context) {
    return Center(
      child: Padding(
        padding: const EdgeInsets.all(24),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Icon(icon, size: 44, color: RColors.muted),
            const SizedBox(height: 10),
            Text(title, textAlign: TextAlign.center, style: const TextStyle(fontWeight: FontWeight.w700, color: RColors.ink)),
            if (subtitle != null) ...[
              const SizedBox(height: 4),
              Text(subtitle!, textAlign: TextAlign.center, style: const TextStyle(color: RColors.muted)),
            ],
            if (action != null) ...[const SizedBox(height: 12), action!],
          ],
        ),
      ),
    );
  }
}
