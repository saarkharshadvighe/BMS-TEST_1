import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../providers/auth_provider.dart';
import '../widgets/stat_card.dart';

class DashboardScreen extends StatefulWidget {
  final void Function(int navIndex) onNavigate;
  const DashboardScreen({super.key, required this.onNavigate});

  @override
  State<DashboardScreen> createState() => _DashboardScreenState();
}

class _DashboardScreenState extends State<DashboardScreen> {
  Map<String, dynamic>? _stats;
  List<dynamic> _recentLogs = [];
  bool _loading = true;
  String? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final api = context.read<AuthProvider>().api;
      final data = await api.get('/hierarchy/stats');
      final logs = await api.get('/audit-logs?limit=5');
      setState(() {
        _stats = Map<String, dynamic>.from(data);
        _recentLogs = List<dynamic>.from(logs);
      });
    } catch (e) {
      setState(() => _error = e.toString());
    } finally {
      setState(() => _loading = false);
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
            Text(_error!, style: const TextStyle(color: Colors.red)),
            const SizedBox(height: 12),
            ElevatedButton(onPressed: _load, child: const Text('Retry')),
          ],
        ),
      );
    }
    final s = _stats ?? {};
    final auth = context.watch<AuthProvider>();
    final width = MediaQuery.of(context).size.width;
    final crossAxisCount = width > 1100 ? 4 : (width > 700 ? 2 : 1);
    final totalDevices = (s['devices'] ?? 0) as int;
    final configuredDevices = (s['configuredDevices'] ?? 0) as int;
    final configRatio = totalDevices > 0 ? configuredDevices / totalDevices : 0.0;

    return RefreshIndicator(
      onRefresh: _load,
      child: ListView(
        padding: const EdgeInsets.all(20),
        children: [
          Container(
            padding: const EdgeInsets.all(20),
            decoration: BoxDecoration(
              color: const Color(0xFF0F172A),
              borderRadius: BorderRadius.circular(14),
            ),
            child: Row(
              children: [
                const CircleAvatar(
                  radius: 26,
                  backgroundColor: Color(0xFF0D9488),
                  child: Icon(Icons.apartment_rounded, color: Colors.white, size: 28),
                ),
                const SizedBox(width: 16),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        'Welcome back, ${auth.user?['fullName'] ?? 'Admin'}',
                        style: const TextStyle(
                            color: Colors.white,
                            fontSize: 18,
                            fontWeight: FontWeight.bold),
                      ),
                      const SizedBox(height: 4),
                      Text(
                        'SAARK BMS • Multi-Tenant Building Management Platform',
                        style: TextStyle(color: Colors.grey.shade300, fontSize: 13),
                      ),
                    ],
                  ),
                ),
                FilledButton.icon(
                  onPressed: () => widget.onNavigate(1),
                  icon: const Icon(Icons.account_tree_outlined),
                  label: const Text('Open Hierarchy Explorer'),
                  style: FilledButton.styleFrom(
                    backgroundColor: const Color(0xFF0D9488),
                  ),
                ),
              ],
            ),
          ),
          const SizedBox(height: 16),
          GridView.count(
            crossAxisCount: crossAxisCount,
            shrinkWrap: true,
            physics: const NeverScrollableScrollPhysics(),
            mainAxisSpacing: 12,
            crossAxisSpacing: 12,
            childAspectRatio: width > 700 ? 2.4 : 3.0,
            children: [
              StatCard(
                title: 'Distributors',
                value: '${s['distributors'] ?? 0}',
                icon: Icons.business,
                color: const Color(0xFF3B82F6),
                onTap: () => widget.onNavigate(1),
              ),
              StatCard(
                title: 'Organisations',
                value: '${s['organisations'] ?? 0}',
                icon: Icons.corporate_fare,
                color: const Color(0xFF0D9488),
                onTap: () => widget.onNavigate(1),
              ),
              StatCard(
                title: 'Societies',
                value: '${s['societies'] ?? 0}',
                icon: Icons.location_city,
                color: const Color(0xFFD97706),
                onTap: () => widget.onNavigate(1),
              ),
              StatCard(
                title: 'Towers',
                value: '${s['towers'] ?? 0}',
                icon: Icons.apartment,
                color: const Color(0xFF7C3AED),
                onTap: () => widget.onNavigate(1),
              ),
              StatCard(
                title: 'Devices',
                value: '$totalDevices',
                icon: Icons.sensors,
                color: const Color(0xFF10B981),
                onTap: () => widget.onNavigate(2),
              ),
              StatCard(
                title: 'Registered Users',
                value: '${s['users'] ?? 0}',
                icon: Icons.people,
                color: const Color(0xFF2563EB),
              ),
              StatCard(
                title: 'Configured Devices',
                value: '$configuredDevices',
                icon: Icons.check_circle_outline,
                color: Colors.green.shade700,
              ),
              StatCard(
                title: 'Enabled / Disabled',
                value: '${s['enabledEntities'] ?? 0} / ${s['disabledEntities'] ?? 0}',
                icon: Icons.toggle_on,
                color: Colors.teal.shade700,
              ),
            ],
          ),
          const SizedBox(height: 16),
          Card(
            child: Padding(
              padding: const EdgeInsets.all(16),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      const Text('Device Configuration Progress',
                          style: TextStyle(fontWeight: FontWeight.bold)),
                      Text('$configuredDevices / $totalDevices Configured'),
                    ],
                  ),
                  const SizedBox(height: 10),
                  LinearProgressIndicator(
                    value: configRatio,
                    minHeight: 8,
                    borderRadius: BorderRadius.circular(6),
                    color: const Color(0xFF10B981),
                  ),
                ],
              ),
            ),
          ),
          const SizedBox(height: 16),
          Card(
            child: Padding(
              padding: const EdgeInsets.all(16),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      const Text('Recent Administrative Activities',
                          style: TextStyle(fontWeight: FontWeight.bold, fontSize: 15)),
                      TextButton(
                        onPressed: () => widget.onNavigate(3),
                        child: const Text('View All'),
                      ),
                    ],
                  ),
                  const Divider(),
                  if (_recentLogs.isEmpty)
                    const Padding(
                      padding: EdgeInsets.all(12),
                      child: Text('No recent activity recorded.'),
                    )
                  else
                    ..._recentLogs.map((l) => ListTile(
                          dense: true,
                          leading: const Icon(Icons.history,
                              size: 18, color: Color(0xFF0D9488)),
                          title: Text(
                              '${l['actionType']} • ${l['entityType']} (${l['userName'] ?? 'system'})'),
                          subtitle: Text('${l['createdAt']}'),
                        )),
                ],
              ),
            ),
          ),
        ],
      ),
    );
  }
}
