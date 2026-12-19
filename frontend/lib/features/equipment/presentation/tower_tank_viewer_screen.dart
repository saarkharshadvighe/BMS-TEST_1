import 'dart:async';
import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'package:saark_bms_frontend/features/auth/state/auth_provider.dart';
import 'package:saark_bms_frontend/core/realtime/realtime_service.dart';
import 'controller_tank_dashboard.dart';

class TowerTankViewerScreen extends StatefulWidget {
  final String towerId;

  const TowerTankViewerScreen({super.key, required this.towerId});

  @override
  State<TowerTankViewerScreen> createState() => _TowerTankViewerScreenState();
}

class _TowerTankViewerScreenState extends State<TowerTankViewerScreen> {
  String _towerName = 'My Tower';
  String? _societyName;
  bool _simulationMode = false;
  bool _loading = true;
  String? _error;
  List<Map<String, dynamic>> _tanks = [];
  Timer? _timer;
  StreamSubscription<String>? _wsSub;
  DateTime _lastWsRefresh = DateTime.fromMillisecondsSinceEpoch(0);

  @override
  void initState() {
    super.initState();
    _load();
    final token = context.read<AuthProvider>().token;
    RealtimeService.instance.subscribeScope(widget.towerId, token: token);
    _wsSub = RealtimeService.instance.onDeviceUpdate.listen((_) {
      if (!mounted) return;
      final now = DateTime.now();
      if (now.difference(_lastWsRefresh).inMilliseconds < 300) return;
      _lastWsRefresh = now;
      _load(silent: true);
    });
    _timer = Timer.periodic(const Duration(seconds: 3), (_) {
      if (!mounted) return;
      if (_simulationMode) {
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
    RealtimeService.instance.unsubscribeScope(widget.towerId);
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
      final towers = List<dynamic>.from(await api.get('/towers'));
      final tower = towers.cast<Map<String, dynamic>?>().firstWhere(
            (t) => t?['id'] == widget.towerId,
            orElse: () => towers.isNotEmpty
                ? Map<String, dynamic>.from(towers.first)
                : null,
          );

      final devices = List<dynamic>.from(
          await api.get('/devices?towerId=${widget.towerId}'));

      final List<Map<String, dynamic>> allTanks = [];
      bool sim = false;
      String? socName;

      for (final d in devices) {
        final res = await api.get('/devices/${d['id']}/tanks');
        if (res['simulationMode'] == true) sim = true;
        final dev = res['device'] as Map<String, dynamic>?;
        socName ??= dev?['societyName']?.toString();
        final tanks = (res['tanks'] as List<dynamic>? ?? [])
            .map((e) => Map<String, dynamic>.from(e));
        allTanks.addAll(tanks);
      }

      if (!mounted) return;
      setState(() {
        _towerName = (tower?['name'] ?? 'My Tower').toString();
        _societyName = socName;
        _simulationMode = sim;
        _tanks = allTanks;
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
    return Column(
      children: [
        // Clean Tower Header (No settings or admin controls)
        Container(
          width: double.infinity,
          padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 14),
          decoration: BoxDecoration(
            color: Theme.of(context).colorScheme.surface,
            border: Border(
              bottom: BorderSide(color: Theme.of(context).dividerColor),
            ),
          ),
          child: Row(
            children: [
              CircleAvatar(
                backgroundColor:
                    const Color(0xFF0D9488).withValues(alpha: 0.14),
                child: const Icon(Icons.domain, color: Color(0xFF0D9488)),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      _towerName,
                      style: Theme.of(context)
                          .textTheme
                          .titleLarge
                          ?.copyWith(fontWeight: FontWeight.bold),
                    ),
                    Text(
                      [
                        if (_societyName != null) _societyName!,
                        '${_tanks.length} Active Tank(s)',
                      ].join('  •  '),
                      style: Theme.of(context).textTheme.bodySmall,
                    ),
                  ],
                ),
              ),
              IconButton(
                tooltip: 'Refresh Tank Levels',
                onPressed: () => _load(),
                icon: const Icon(Icons.refresh),
              ),
            ],
          ),
        ),

        // Tanks Grid (Read-Only Tank Monitoring UI)
        Expanded(
          child: _loading
              ? const Center(child: CircularProgressIndicator())
              : _error != null
                  ? Center(child: Text('Error: $_error'))
                  : _tanks.isEmpty
                      ? const Center(
                          child: Column(
                            mainAxisSize: MainAxisSize.min,
                            children: [
                              Icon(Icons.water_drop_outlined,
                                  size: 56, color: Colors.grey),
                              SizedBox(height: 12),
                              Text(
                                'No tanks configured for this tower yet.',
                                style: TextStyle(
                                    fontSize: 16, fontWeight: FontWeight.w600),
                              ),
                            ],
                          ),
                        )
                      : LayoutBuilder(
                          builder: (ctx, constraints) {
                            final w = constraints.maxWidth;
                            final cols = w > 1100
                                ? 4
                                : w > 780
                                    ? 3
                                    : w > 500
                                        ? 2
                                        : 1;
                            return GridView.builder(
                              padding: const EdgeInsets.all(16),
                              gridDelegate:
                                  SliverGridDelegateWithFixedCrossAxisCount(
                                crossAxisCount: cols,
                                mainAxisSpacing: 12,
                                crossAxisSpacing: 12,
                                mainAxisExtent: 415,
                              ),
                              itemCount: _tanks.length,
                              itemBuilder: (ctx, i) => TankCardWidget(
                                tank: _tanks[i],
                                onOpenSettings: null,
                              ),
                            );
                          },
                        ),
        ),
      ],
    );
  }
}
