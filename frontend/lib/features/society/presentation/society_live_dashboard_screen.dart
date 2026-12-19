import 'dart:async';
import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'package:saark_bms_frontend/features/auth/state/auth_provider.dart';
import 'package:saark_bms_frontend/core/realtime/realtime_service.dart';

class SocietyLiveDashboardScreen extends StatefulWidget {
  final String? societyId;
  final void Function(int navIndex)? onNavigate;

  const SocietyLiveDashboardScreen({
    super.key,
    this.societyId,
    this.onNavigate,
  });

  @override
  State<SocietyLiveDashboardScreen> createState() =>
      _SocietyLiveDashboardScreenState();
}

class _SocietyLiveDashboardScreenState
    extends State<SocietyLiveDashboardScreen> {
  Map<String, dynamic>? _data;
  bool _loading = true;
  String? _error;
  Timer? _timer;
  StreamSubscription<String>? _wsSub;
  DateTime _lastWsRefresh = DateTime.fromMillisecondsSinceEpoch(0);
  final Set<String> _subscribedDevices = {};

  @override
  void initState() {
    super.initState();
    _load();
    final token = context.read<AuthProvider>().token;
    RealtimeService.instance.ensureConnected(token);
    _wsSub = RealtimeService.instance.onDeviceUpdate.listen((deviceId) {
      if (!mounted || !_subscribedDevices.contains(deviceId)) return;
      final now = DateTime.now();
      if (now.difference(_lastWsRefresh).inMilliseconds < 300) return;
      _lastWsRefresh = now;
      _load(silent: true);
    });
    _timer = Timer.periodic(const Duration(seconds: 3), (_) {
      if (!mounted) return;
      if (_data?['simulationMode'] == true) {
        _load(silent: true);
      } else if (!RealtimeService.instance.isConnected &&
          DateTime.now().difference(_lastWsRefresh).inSeconds >= 15) {
        _lastWsRefresh = DateTime.now();
        _load(silent: true);
      }
    });
  }

  @override
  void dispose() {
    _timer?.cancel();
    _wsSub?.cancel();
    for (final id in _subscribedDevices) {
      RealtimeService.instance.unsubscribeDevice(id);
    }
    _subscribedDevices.clear();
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
      final api = context.read<AuthProvider>().api;
      final q = widget.societyId != null ? '?societyId=${widget.societyId}' : '';
      final res = await api.get('/society-ops/dashboard$q');
      if (!mounted) return;
      final token = context.read<AuthProvider>().token;
      final tanks = (res['tanks'] as List<dynamic>?) ?? const [];
      for (final t in tanks) {
        if (t is Map && t['deviceId'] != null) {
          final id = t['deviceId'].toString();
          if (_subscribedDevices.add(id)) {
            RealtimeService.instance.subscribeDevice(id, token: token);
          }
        }
      }
      setState(() {
        _data = Map<String, dynamic>.from(res);
        _loading = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _error = e.toString();
        _loading = false;
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    if (_loading) return const Center(child: CircularProgressIndicator());
    if (_error != null) {
      return Center(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Text('Error: $_error'),
            const SizedBox(height: 8),
            FilledButton(onPressed: _load, child: const Text('Retry')),
          ],
        ),
      );
    }

    final society = _data?['society'] as Map<String, dynamic>?;
    final simMode = _data?['simulationMode'] == true;
    final towers = List<Map<String, dynamic>>.from(
      (_data?['towers'] as List? ?? []).map((e) => Map<String, dynamic>.from(e)),
    );

    return RefreshIndicator(
      onRefresh: _load,
      child: ListView(
        padding: const EdgeInsets.all(20),
        children: [
          Wrap(
            spacing: 12,
            runSpacing: 10,
            alignment: WrapAlignment.spaceBetween,
            crossAxisAlignment: WrapCrossAlignment.center,
            children: [
              Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    '${society?['name'] ?? 'Society'} — Live Dashboard',
                    style: Theme.of(context)
                        .textTheme
                        .headlineSmall
                        ?.copyWith(fontWeight: FontWeight.bold),
                  ),
                  Text(
                    simMode
                        ? 'Realtime tower-wise telemetry (3s auto-refresh)'
                        : 'Tower-wise overview of your society',
                    style: TextStyle(fontSize: 13, color: Colors.grey.shade600),
                  ),
                ],
              ),
              Row(
                mainAxisSize: MainAxisSize.min,
                children: [
                  Chip(
                    avatar: Icon(
                      Icons.circle,
                      size: 10,
                      color: simMode ? Colors.teal : Colors.orange,
                    ),
                    label: Text(simMode ? 'Live Sim ON' : 'Hardware Mode'),
                  ),
                  const SizedBox(width: 8),
                  IconButton(
                    tooltip: 'Refresh',
                    onPressed: _load,
                    icon: const Icon(Icons.refresh),
                  ),
                ],
              ),
            ],
          ),
          const SizedBox(height: 16),

          // Summary KPIs
          Wrap(
            spacing: 12,
            runSpacing: 12,
            children: [
              _kpiCard(context, 'Towers', '${_data?['towersCount'] ?? 0}',
                  Icons.apartment, const Color(0xFF7C3AED)),
              _kpiCard(context, 'Active Staff', '${_data?['staffCount'] ?? 0}',
                  Icons.badge_outlined, const Color(0xFF0D9488)),
              _kpiCard(
                  context,
                  'Open Problems',
                  '${_data?['openProblems'] ?? 0}',
                  Icons.report_problem_outlined,
                  const Color(0xFFD97706)),
            ],
          ),
          const SizedBox(height: 20),

          Text(
            'Tower-wise Realtime View',
            style: Theme.of(context)
                .textTheme
                .titleMedium
                ?.copyWith(fontWeight: FontWeight.bold),
          ),
          const SizedBox(height: 12),

          if (towers.isEmpty)
            const Card(
              child: Padding(
                padding: EdgeInsets.all(24),
                child: Center(
                    child: Text('No towers created in this society yet.')),
              ),
            )
          else
            ...towers.map((t) => _buildTowerCard(context, t)),
        ],
      ),
    );
  }

  Widget _kpiCard(BuildContext context, String label, String value,
      IconData icon, Color color) {
    return SizedBox(
      width: 210,
      child: Card(
        child: Padding(
          padding: const EdgeInsets.all(16),
          child: Row(
            children: [
              CircleAvatar(
                backgroundColor: color.withValues(alpha: 0.14),
                child: Icon(icon, color: color),
              ),
              const SizedBox(width: 12),
              Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(value,
                      style: const TextStyle(
                          fontSize: 22, fontWeight: FontWeight.bold)),
                  Text(label,
                      style:
                          TextStyle(fontSize: 12, color: Colors.grey.shade600)),
                ],
              ),
            ],
          ),
        ),
      ),
    );
  }

  Widget _buildTowerCard(BuildContext context, Map<String, dynamic> t) {
    final tanks = List<Map<String, dynamic>>.from(
      (t['tanks'] as List? ?? []).map((e) => Map<String, dynamic>.from(e)),
    );
    return Card(
      margin: const EdgeInsets.only(bottom: 14),
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Wrap(
              spacing: 12,
              runSpacing: 8,
              alignment: WrapAlignment.spaceBetween,
              crossAxisAlignment: WrapCrossAlignment.center,
              children: [
                Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    const Icon(Icons.apartment, color: Color(0xFF7C3AED)),
                    const SizedBox(width: 8),
                    Text(
                      t['towerName'] ?? 'Tower',
                      style: const TextStyle(
                          fontSize: 16, fontWeight: FontWeight.bold),
                    ),
                  ],
                ),
                Wrap(
                  spacing: 8,
                  children: [
                    Chip(label: Text('${t['floorsCount'] ?? 0} Floors')),
                    Chip(label: Text('${t['flatsCount'] ?? 0} Flats')),
                    Chip(
                      label: Text(
                          '${t['onlineDevicesCount'] ?? 0}/${t['devicesCount'] ?? 0} Devices'),
                    ),
                  ],
                ),
              ],
            ),
            const SizedBox(height: 12),
            if (tanks.isEmpty)
              Text('No tank sensors connected in this tower.',
                  style: TextStyle(fontSize: 12, color: Colors.grey.shade600))
            else
              Wrap(
                spacing: 12,
                runSpacing: 12,
                children: tanks.map((tk) {
                  final pct = (tk['levelPercent'] as num?)?.toInt();
                  final status = (tk['status'] ?? 'Offline').toString();
                  final color = pct == null
                      ? Colors.grey
                      : pct >= 80
                          ? const Color(0xFF059669)
                          : pct <= 25
                              ? const Color(0xFFDC2626)
                              : const Color(0xFF0284C7);
                  return Container(
                    width: 220,
                    padding: const EdgeInsets.all(12),
                    decoration: BoxDecoration(
                      borderRadius: BorderRadius.circular(10),
                      border: Border.all(color: Theme.of(context).dividerColor),
                    ),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Row(
                          mainAxisAlignment: MainAxisAlignment.spaceBetween,
                          children: [
                            Expanded(
                              child: Text(
                                tk['tankName'] ?? 'Tank ${tk['slotNumber']}',
                                style: const TextStyle(
                                    fontWeight: FontWeight.w600, fontSize: 13),
                                overflow: TextOverflow.ellipsis,
                              ),
                            ),
                            Text(
                              pct != null ? '$pct%' : 'OFFLINE',
                              style: TextStyle(
                                  fontWeight: FontWeight.bold,
                                  fontSize: 13,
                                  color: color),
                            ),
                          ],
                        ),
                        const SizedBox(height: 6),
                        LinearProgressIndicator(
                          value: pct != null ? (pct.clamp(0, 100) / 100.0) : 0,
                          color: color,
                          backgroundColor: color.withValues(alpha: 0.15),
                          minHeight: 7,
                          borderRadius: BorderRadius.circular(4),
                        ),
                        const SizedBox(height: 6),
                        Text(
                          '${tk['sensorType']} • $status',
                          style: TextStyle(
                              fontSize: 11, color: Colors.grey.shade600),
                        ),
                      ],
                    ),
                  );
                }).toList(),
              ),
          ],
        ),
      ),
    );
  }
}
