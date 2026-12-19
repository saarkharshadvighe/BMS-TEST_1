import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'package:saark_bms_frontend/features/auth/state/auth_provider.dart';

class PlatformOverviewScreen extends StatefulWidget {
  final void Function(String routeKey) onNavigate;
  const PlatformOverviewScreen({super.key, required this.onNavigate});

  @override
  State<PlatformOverviewScreen> createState() => _PlatformOverviewScreenState();
}

class _PlatformOverviewScreenState extends State<PlatformOverviewScreen> {
  bool _loading = true;
  int _distributors = 0;
  int _organisations = 0;
  int _societies = 0;
  int _towers = 0;
  int _devices = 0;
  int _pendingApps = 0;
  int _pendingDevices = 0;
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
        api.get('/distributors'),
        api.get('/organisations'),
        api.get('/societies'),
        api.get('/towers'),
        api.get('/devices'),
        api.get('/admin/distributor-applications'),
        api.get('/audit-logs?limit=5'),
      ]);
      if (!mounted) return;
      final apps = results[5] as List<dynamic>;
      final devs = results[4] as List<dynamic>;
      setState(() {
        _distributors = (results[0] as List).length;
        _organisations = (results[1] as List).length;
        _societies = (results[2] as List).length;
        _towers = (results[3] as List).length;
        _devices = devs.length;
        _pendingDevices =
            devs.where((d) => d['configStatus'] != 'Configured').length;
        _pendingApps = apps
            .where((a) =>
                a['status'] == 'Submitted' || a['status'] == 'Under Review')
            .length;
        _logs = results[6] as List<dynamic>;
        _loading = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() => _loading = false);
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text('Failed to load platform overview: $e')),
      );
    }
  }

  @override
  Widget build(BuildContext context) {
    const bannerColor = Color(0xFF103B46);
    const teal = Color(0xFF0D9488);
    const primaryText = Color(0xFF183743);

    return _loading
        ? const Center(child: CircularProgressIndicator())
        : SingleChildScrollView(
            padding: const EdgeInsets.all(24),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  children: [
                    const Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text('Platform Overview',
                              style: TextStyle(
                                  fontSize: 22,
                                  fontWeight: FontWeight.bold,
                                  color: primaryText)),
                          SizedBox(height: 4),
                          Text(
                            'Monitor business network growth, approvals, and infrastructure across SAARK.',
                            style: TextStyle(
                                fontSize: 13, color: Color(0xFF64748B)),
                          ),
                        ],
                      ),
                    ),
                    IconButton(
                      icon: const Icon(Icons.refresh),
                      onPressed: _load,
                      tooltip: 'Refresh',
                    ),
                  ],
                ),
                const SizedBox(height: 16),

                // Welcome Banner
                Container(
                  padding: const EdgeInsets.all(24),
                  decoration: BoxDecoration(
                    color: bannerColor,
                    borderRadius: BorderRadius.circular(14),
                  ),
                  child: Row(
                    children: [
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            const Text(
                              'Welcome back, Admin.',
                              style: TextStyle(
                                  color: Colors.white,
                                  fontSize: 22,
                                  fontWeight: FontWeight.bold),
                            ),
                            const SizedBox(height: 6),
                            Text(
                              'You have $_pendingApps pending distributor application(s) awaiting review.',
                              style: const TextStyle(
                                  color: Color(0xFFBDE1DE), fontSize: 14),
                            ),
                            const SizedBox(height: 16),
                            FilledButton.icon(
                              style:
                                  FilledButton.styleFrom(backgroundColor: teal),
                              onPressed: () => widget.onNavigate('approvals'),
                              icon: const Icon(Icons.fact_check_outlined,
                                  size: 18),
                              label: const Text('Review Applications'),
                            ),
                          ],
                        ),
                      ),
                      const SizedBox(width: 24),
                      const Icon(Icons.apartment_rounded,
                          size: 72, color: Color(0xFF5EEAD4)),
                    ],
                  ),
                ),
                const SizedBox(height: 20),

                // 6 Network Summary Cards
                LayoutBuilder(builder: (ctx, c) {
                  final cols = c.maxWidth > 1100
                      ? 6
                      : c.maxWidth > 750
                          ? 3
                          : 2;
                  return GridView.count(
                    crossAxisCount: cols,
                    shrinkWrap: true,
                    physics: const NeverScrollableScrollPhysics(),
                    crossAxisSpacing: 12,
                    mainAxisSpacing: 12,
                    childAspectRatio: 1.65,
                    children: [
                      _statCard('Distributors', '$_distributors',
                          Icons.hub_outlined, teal, 'distributors'),
                      _statCard('Organisations', '$_organisations',
                          Icons.corporate_fare, const Color(0xFF2563EB), 'organisations'),
                      _statCard('Builders', '0', Icons.engineering_outlined,
                          const Color(0xFF7C3AED), 'builders'),
                      _statCard('Societies', '$_societies',
                          Icons.location_city, Colors.orange, 'societies'),
                      _statCard('Towers', '$_towers', Icons.apartment,
                          const Color(0xFF0D9488), 'towers'),
                      _statCard('Devices', '$_devices', Icons.sensors,
                          const Color(0xFF10B981), 'devices'),
                    ],
                  );
                }),
                const SizedBox(height: 20),

                // Growth Chart + Action Centre & Latest Activity
                LayoutBuilder(builder: (ctx, c) {
                  final wide = c.maxWidth > 950;
                  final chartCard = Container(
                    height: 320,
                    padding: const EdgeInsets.all(20),
                    decoration: BoxDecoration(
                      color: Colors.white,
                      borderRadius: BorderRadius.circular(12),
                      border: Border.all(color: const Color(0xFFE0E7EC)),
                    ),
                    child: const Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text('Network Growth',
                            style: TextStyle(
                                fontSize: 16,
                                fontWeight: FontWeight.bold,
                                color: primaryText)),
                        SizedBox(height: 4),
                        Text('Property & business registration trends',
                            style: TextStyle(
                                fontSize: 12, color: Color(0xFF64748B))),
                        Expanded(
                          child: Center(
                            child: Column(
                              mainAxisSize: MainAxisSize.min,
                              children: [
                                Icon(Icons.bar_chart_rounded,
                                    size: 48, color: Color(0xFFBDE1DE)),
                                SizedBox(height: 8),
                                Text(
                                  'Historical analytics API not yet connected.',
                                  style: TextStyle(color: Color(0xFF64748B)),
                                ),
                              ],
                            ),
                          ),
                        ),
                      ],
                    ),
                  );

                  final rightCol = Column(
                    children: [
                      Container(
                        padding: const EdgeInsets.all(18),
                        decoration: BoxDecoration(
                          color: Colors.white,
                          borderRadius: BorderRadius.circular(12),
                          border: Border.all(color: const Color(0xFFE0E7EC)),
                        ),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            const Text('Action Centre',
                                style: TextStyle(
                                    fontSize: 16,
                                    fontWeight: FontWeight.bold,
                                    color: primaryText)),
                            const SizedBox(height: 12),
                            ListTile(
                              contentPadding: EdgeInsets.zero,
                              leading: const Icon(Icons.pending_actions,
                                  color: Colors.orange),
                              title: Text(
                                  '$_pendingApps Pending Distributor Application(s)'),
                              trailing: const Icon(Icons.chevron_right),
                              onTap: () => widget.onNavigate('approvals'),
                            ),
                            ListTile(
                              contentPadding: EdgeInsets.zero,
                              leading: const Icon(Icons.sensors_off,
                                  color: Color(0xFF64748B)),
                              title: Text(
                                  '$_pendingDevices Device(s) Awaiting Configuration'),
                              trailing: const Icon(Icons.chevron_right),
                              onTap: () => widget.onNavigate('devices'),
                            ),
                          ],
                        ),
                      ),
                      const SizedBox(height: 16),
                      Container(
                        padding: const EdgeInsets.all(18),
                        decoration: BoxDecoration(
                          color: Colors.white,
                          borderRadius: BorderRadius.circular(12),
                          border: Border.all(color: const Color(0xFFE0E7EC)),
                        ),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Row(
                              children: [
                                const Text('Latest Activity',
                                    style: TextStyle(
                                        fontSize: 16,
                                        fontWeight: FontWeight.bold,
                                        color: primaryText)),
                                const Spacer(),
                                TextButton(
                                  onPressed: () =>
                                      widget.onNavigate('activity'),
                                  child: const Text('View All Activity'),
                                ),
                              ],
                            ),
                            if (_logs.isEmpty)
                              const Text('No recent activity.')
                            else
                              ..._logs.take(5).map((l) => Padding(
                                    padding: const EdgeInsets.only(top: 8),
                                    child: Text(
                                      '• ${l['actionType']} ${l['entityType']} by ${l['userName'] ?? 'system'}',
                                      style: const TextStyle(fontSize: 12),
                                      overflow: TextOverflow.ellipsis,
                                    ),
                                  )),
                          ],
                        ),
                      ),
                    ],
                  );

                  if (wide) {
                    return Row(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Expanded(flex: 3, child: chartCard),
                        const SizedBox(width: 16),
                        Expanded(flex: 2, child: rightCol),
                      ],
                    );
                  }
                  return Column(
                    children: [
                      chartCard,
                      const SizedBox(height: 16),
                      rightCol,
                    ],
                  );
                }),
              ],
            ),
          );
  }

  Widget _statCard(
      String label, String value, IconData icon, Color color, String routeKey) {
    return InkWell(
      borderRadius: BorderRadius.circular(12),
      onTap: () => widget.onNavigate(routeKey),
      child: Container(
        padding: const EdgeInsets.all(14),
        decoration: BoxDecoration(
          color: Colors.white,
          borderRadius: BorderRadius.circular(12),
          border: Border.all(color: const Color(0xFFE0E7EC)),
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          mainAxisAlignment: MainAxisAlignment.spaceBetween,
          children: [
            Icon(icon, color: color, size: 22),
            Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(value,
                    style: const TextStyle(
                        fontSize: 20,
                        fontWeight: FontWeight.bold,
                        color: Color(0xFF183743))),
                Text(label,
                    style: const TextStyle(
                        fontSize: 12, color: Color(0xFF64748B))),
              ],
            ),
          ],
        ),
      ),
    );
  }
}
