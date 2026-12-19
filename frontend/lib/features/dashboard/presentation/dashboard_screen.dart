import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'package:saark_bms_frontend/features/auth/state/auth_provider.dart';
import 'package:saark_bms_frontend/shared/ui/status_badge.dart';

class DashboardScreen extends StatefulWidget {
  final void Function(int navIndex) onNavigate;
  const DashboardScreen({super.key, required this.onNavigate});

  @override
  State<DashboardScreen> createState() => _DashboardScreenState();
}

class _DashboardScreenState extends State<DashboardScreen> {
  bool _loading = true;
  List<dynamic> _societies = [];
  String? _selectedSocietyId;
  List<dynamic> _towers = [];
  List<dynamic> _devices = [];
  List<dynamic> _residents = [];
  List<dynamic> _logs = [];

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() => _loading = true);
    final api = context.read<AuthProvider>().api;
    try {
      final results = await Future.wait([
        api.get('/societies'),
        api.get('/towers${_selectedSocietyId != null ? '?societyId=$_selectedSocietyId' : ''}'),
        api.get('/devices'),
        api.get('/users'),
        api.get('/audit-logs?limit=8'),
      ]);
      if (!mounted) return;
      setState(() {
        _societies = results[0] as List<dynamic>;
        _towers = results[1] as List<dynamic>;
        _devices = results[2] as List<dynamic>;
        _residents = (results[3] as List<dynamic>)
            .where((u) => (u['username'] ?? '') != 'superadmin')
            .toList();
        _logs = results[4] as List<dynamic>;
        _loading = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() => _loading = false);
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text('Failed to load dashboard: $e')),
      );
    }
  }

  Widget _kpiCard(String label, String value, IconData icon, Color color,
      {VoidCallback? onTap}) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    return InkWell(
      borderRadius: BorderRadius.circular(12),
      onTap: onTap,
      child: Container(
        padding: const EdgeInsets.all(16),
        decoration: BoxDecoration(
          color: isDark ? const Color(0xFF1E293B) : Colors.white,
          borderRadius: BorderRadius.circular(12),
          border: Border.all(
              color: isDark ? Colors.white12 : const Color(0xFFE2E8F0)),
        ),
        child: Row(
          children: [
            Container(
              padding: const EdgeInsets.all(10),
              decoration: BoxDecoration(
                color: color.withValues(alpha: 0.12),
                borderRadius: BorderRadius.circular(10),
              ),
              child: Icon(icon, color: color, size: 22),
            ),
            const SizedBox(width: 12),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                mainAxisAlignment: MainAxisAlignment.center,
                children: [
                  Text(value,
                      style: const TextStyle(
                          fontSize: 20, fontWeight: FontWeight.bold)),
                  Text(label,
                      style:
                          TextStyle(fontSize: 12, color: Colors.grey.shade500),
                      overflow: TextOverflow.ellipsis),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final auth = context.watch<AuthProvider>();
    final isDark = Theme.of(context).brightness == Brightness.dark;
    const teal = Color(0xFF0D9488);
    const navy = Color(0xFF0F172A);

    final totalFlats = _towers.fold<int>(
        0, (s, t) => s + ((t['flats'] ?? 0) as num).toInt());
    final configuredDevices =
        _devices.where((d) => d['configStatus'] == 'Configured').length;
    final pendingDevices = _devices.length - configuredDevices;

    final selectedSoc = _societies.cast<Map<String, dynamic>?>().firstWhere(
          (s) => s?['id'] == _selectedSocietyId,
          orElse: () => _societies.isNotEmpty
              ? Map<String, dynamic>.from(_societies.first)
              : null,
        );

    return _loading
        ? const Center(child: CircularProgressIndicator())
        : SingleChildScrollView(
            padding: const EdgeInsets.all(24),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                // Welcome & Society Context Header
                Container(
                  padding: const EdgeInsets.all(18),
                  decoration: BoxDecoration(
                    color: navy,
                    borderRadius: BorderRadius.circular(14),
                  ),
                  child: LayoutBuilder(
                    builder: (ctx, c) {
                      final isNarrow = c.maxWidth < 560;
                      final headerRow = Row(
                        children: [
                          Container(
                            padding: const EdgeInsets.all(12),
                            decoration: BoxDecoration(
                              color: teal.withValues(alpha: 0.2),
                              borderRadius: BorderRadius.circular(12),
                            ),
                            child: const Icon(Icons.location_city,
                                color: teal, size: 28),
                          ),
                          const SizedBox(width: 14),
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(
                                  selectedSoc?['name'] ??
                                      'SAARK BMS Control Centre',
                                  style: TextStyle(
                                      color: Colors.white,
                                      fontSize: isNarrow ? 17 : 20,
                                      fontWeight: FontWeight.bold),
                                ),
                                const SizedBox(height: 4),
                                Text(
                                  'Welcome, ${auth.user?['fullName'] ?? auth.user?['username'] ?? 'Admin'} • ${selectedSoc?['city'] ?? 'Multi-Tenant Platform'}',
                                  style: TextStyle(
                                      color: Colors.grey.shade300,
                                      fontSize: 13),
                                ),
                              ],
                            ),
                          ),
                        ],
                      );

                      final socDropdown = _societies.isEmpty
                          ? const SizedBox.shrink()
                          : Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              mainAxisSize: MainAxisSize.min,
                              children: [
                                Text(
                                  'Society Context',
                                  style: TextStyle(
                                    color: Colors.grey.shade300,
                                    fontSize: 11,
                                    fontWeight: FontWeight.w500,
                                  ),
                                ),
                                const SizedBox(height: 5),
                                Container(
                                  padding: const EdgeInsets.symmetric(
                                      horizontal: 12, vertical: 2),
                                  decoration: BoxDecoration(
                                    color: const Color(0xFF1E293B),
                                    borderRadius: BorderRadius.circular(10),
                                    border:
                                        Border.all(color: Colors.grey.shade600),
                                  ),
                                  child: DropdownButtonHideUnderline(
                                    child: DropdownButton<String?>(
                                      value: _selectedSocietyId,
                                      dropdownColor: const Color(0xFF1E293B),
                                      iconEnabledColor: Colors.white70,
                                      isExpanded: true,
                                      style: const TextStyle(
                                          color: Colors.white, fontSize: 14),
                                      items: [
                                        const DropdownMenuItem<String?>(
                                            value: null,
                                            child: Text('All Societies',
                                                style: TextStyle(
                                                    color: Colors.white))),
                                        ..._societies.map((s) =>
                                            DropdownMenuItem<String?>(
                                              value: s['id']?.toString(),
                                              child: Text(
                                                s['name']?.toString() ?? '',
                                                overflow: TextOverflow.ellipsis,
                                                style: const TextStyle(
                                                    color: Colors.white),
                                              ),
                                            )),
                                      ],
                                      onChanged: (v) {
                                        _selectedSocietyId = v;
                                        _load();
                                      },
                                    ),
                                  ),
                                ),
                              ],
                            );

                      if (isNarrow) {
                        return Column(
                          crossAxisAlignment: CrossAxisAlignment.stretch,
                          children: [
                            headerRow,
                            if (_societies.isNotEmpty) ...[
                              const SizedBox(height: 14),
                              socDropdown,
                            ],
                          ],
                        );
                      }

                      return Row(
                        children: [
                          Expanded(child: headerRow),
                          if (_societies.isNotEmpty) ...[
                            const SizedBox(width: 16),
                            SizedBox(width: 220, child: socDropdown),
                          ],
                        ],
                      );
                    },
                  ),
                ),
                const SizedBox(height: 20),

                // KPI Cards
                LayoutBuilder(builder: (ctx, c) {
                  final cols = c.maxWidth > 1100
                      ? 5
                      : c.maxWidth > 700
                          ? 3
                          : 2;
                  return GridView.count(
                    crossAxisCount: cols,
                    shrinkWrap: true,
                    physics: const NeverScrollableScrollPhysics(),
                    crossAxisSpacing: 14,
                    mainAxisSpacing: 14,
                    childAspectRatio: c.maxWidth < 550 ? 1.5 : 2.3,
                    children: [
                      _kpiCard('Towers', '${_towers.length}', Icons.apartment,
                          const Color(0xFF7C3AED),
                          onTap: () => widget.onNavigate(2)),
                      _kpiCard('Total Flats', '$totalFlats',
                          Icons.door_front_door, teal,
                          onTap: () => widget.onNavigate(2)),
                      _kpiCard('Residents', '${_residents.length}',
                          Icons.people, const Color(0xFF2563EB),
                          onTap: () => widget.onNavigate(3)),
                      _kpiCard('Configured Devices', '$configuredDevices',
                          Icons.sensors, const Color(0xFF10B981),
                          onTap: () => widget.onNavigate(4)),
                      _kpiCard('Pending Devices', '$pendingDevices',
                          Icons.pending_actions, Colors.orange,
                          onTap: () => widget.onNavigate(4)),
                    ],
                  );
                }),
                const SizedBox(height: 20),

                // Quick Actions
                Wrap(
                  spacing: 12,
                  runSpacing: 10,
                  children: [
                    FilledButton.icon(
                      style: FilledButton.styleFrom(backgroundColor: teal),
                      onPressed: () => widget.onNavigate(2),
                      icon: const Icon(Icons.add_business, size: 16),
                      label: const Text('Manage Towers & Flats'),
                    ),
                    OutlinedButton.icon(
                      onPressed: () => widget.onNavigate(3),
                      icon: const Icon(Icons.person_add_outlined, size: 16),
                      label: const Text('Manage Residents'),
                    ),
                    OutlinedButton.icon(
                      onPressed: () => widget.onNavigate(4),
                      icon: const Icon(Icons.sensors, size: 16),
                      label: const Text('Device Management'),
                    ),
                    OutlinedButton.icon(
                      onPressed: () => widget.onNavigate(6),
                      icon: const Icon(Icons.history, size: 16),
                      label: const Text('View Activity Logs'),
                    ),
                  ],
                ),
                const SizedBox(height: 24),

                // Tower Overview + Recent Activity
                LayoutBuilder(builder: (ctx, c) {
                  final wide = c.maxWidth > 900;
                  final towerPanel = Container(
                    padding: const EdgeInsets.all(18),
                    decoration: BoxDecoration(
                      color: isDark ? const Color(0xFF1E293B) : Colors.white,
                      borderRadius: BorderRadius.circular(12),
                      border: Border.all(
                          color: isDark
                              ? Colors.white12
                              : const Color(0xFFE2E8F0)),
                    ),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Row(
                          children: [
                            const Text('Tower Overview',
                                style: TextStyle(
                                    fontSize: 16, fontWeight: FontWeight.bold)),
                            const Spacer(),
                            TextButton(
                              onPressed: () => widget.onNavigate(2),
                              child: const Text('View All'),
                            ),
                          ],
                        ),
                        const SizedBox(height: 10),
                        if (_towers.isEmpty)
                          const Padding(
                            padding: EdgeInsets.all(20),
                            child: Text('No towers configured yet.'),
                          )
                        else
                          ..._towers.take(4).map((t) => Padding(
                                padding: const EdgeInsets.only(bottom: 10),
                                child: Row(
                                  children: [
                                    const Icon(Icons.apartment_rounded,
                                        color: Color(0xFF7C3AED), size: 20),
                                    const SizedBox(width: 10),
                                    Expanded(
                                      child: Column(
                                        crossAxisAlignment:
                                            CrossAxisAlignment.start,
                                        children: [
                                          Text(t['name'] ?? '',
                                              style: const TextStyle(
                                                  fontWeight: FontWeight.w600)),
                                          Text(
                                            '${t['floors'] ?? 0} Floors • ${t['flats'] ?? 0} Flats • ${t['residentsCount'] ?? 0} Residents',
                                            style: TextStyle(
                                                fontSize: 12,
                                                color: Colors.grey.shade500),
                                          ),
                                        ],
                                      ),
                                    ),
                                    StatusBadge.enabled(t['isEnabled'] == true),
                                  ],
                                ),
                              )),
                      ],
                    ),
                  );

                  final activityPanel = Container(
                    padding: const EdgeInsets.all(18),
                    decoration: BoxDecoration(
                      color: isDark ? const Color(0xFF1E293B) : Colors.white,
                      borderRadius: BorderRadius.circular(12),
                      border: Border.all(
                          color: isDark
                              ? Colors.white12
                              : const Color(0xFFE2E8F0)),
                    ),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Row(
                          children: [
                            const Text('Recent Activities',
                                style: TextStyle(
                                    fontSize: 16, fontWeight: FontWeight.bold)),
                            const Spacer(),
                            TextButton(
                              onPressed: () => widget.onNavigate(5),
                              child: const Text('View All'),
                            ),
                          ],
                        ),
                        const SizedBox(height: 10),
                        if (_logs.isEmpty)
                          const Padding(
                            padding: EdgeInsets.all(20),
                            child: Text('No recent activity recorded.'),
                          )
                        else
                          ..._logs.take(5).map((l) => Padding(
                                padding: const EdgeInsets.only(bottom: 10),
                                child: Row(
                                  children: [
                                    const Icon(Icons.history,
                                        size: 16, color: teal),
                                    const SizedBox(width: 10),
                                    Expanded(
                                      child: Text(
                                        '${l['actionType']} • ${l['entityType']} by ${l['userName'] ?? 'system'}',
                                        style: const TextStyle(fontSize: 13),
                                        overflow: TextOverflow.ellipsis,
                                      ),
                                    ),
                                  ],
                                ),
                              )),
                      ],
                    ),
                  );

                  if (wide) {
                    return Row(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Expanded(child: towerPanel),
                        const SizedBox(width: 16),
                        Expanded(child: activityPanel),
                      ],
                    );
                  }
                  return Column(
                    children: [
                      towerPanel,
                      const SizedBox(height: 16),
                      activityPanel,
                    ],
                  );
                }),
              ],
            ),
          );
  }
}
