import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:provider/provider.dart';
import 'package:saark_bms_frontend/features/auth/state/auth_provider.dart';

class SocietyHeadDashboardScreen extends StatefulWidget {
  final void Function(String tabKey) onNavigateTab;
  final String? societyId;
  const SocietyHeadDashboardScreen({super.key, required this.onNavigateTab, this.societyId});

  @override
  State<SocietyHeadDashboardScreen> createState() =>
      _SocietyHeadDashboardScreenState();
}

class _SocietyHeadDashboardScreenState
    extends State<SocietyHeadDashboardScreen> {
  bool _loading = true;
  Map<String, dynamic>? _society;
  int _towers = 0;
  int _flats = 0;
  int _residents = 0;
  int _devices = 0;
  int _staff = 0;
  int _issues = 0;
  int _pendingApprovals = 0;
  List<dynamic> _logs = [];

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    if (!mounted) return;
    setState(() => _loading = true);
    final api = context.read<AuthProvider>().api;
    try {
      final results = await Future.wait([
        api.get('/societies'),
        api.get(widget.societyId == null ? '/towers' : '/towers?societyId=${Uri.encodeQueryComponent(widget.societyId!)}'),
        api.get(widget.societyId == null ? '/devices' : '/devices?societyId=${Uri.encodeQueryComponent(widget.societyId!)}'),
        api.get('/complaints'),
        api.get('/residential/pending-approvals'),
        api.get('/audit-logs?limit=3'),
        api.get('/users/resident-count${widget.societyId == null ? '' : '?societyId=${Uri.encodeQueryComponent(widget.societyId!)}'}'),
        api.get('/staff${widget.societyId == null ? '' : '?societyId=${Uri.encodeQueryComponent(widget.societyId!)}'}'),
      ]);
      if (!mounted) return;
      final socs = results[0] as List<dynamic>;
      final towers = results[1] as List<dynamic>;
      final approvals = results[4] as List<dynamic>;
      final totalFlats = towers.fold<int>(
          0, (s, t) => s + ((t['flatsCount'] ?? t['flats'] ?? 0) as num).toInt());
      setState(() {
        final societyId = context.read<AuthProvider>().workspace?['societyId'];
        final match = socs.cast<Map>().where((s) => s['id']?.toString() == (widget.societyId ?? societyId)?.toString()).toList();
        _society = match.isNotEmpty
            ? Map<String, dynamic>.from(match.first)
            : null;
        _towers = towers.length;
        _flats = totalFlats;
        _residents = ((results[6] as Map)['count'] as num?)?.toInt() ?? 0;
        _pendingApprovals =
            approvals.where((a) => a['status'] == 'Pending Approval').length;
        _devices = (results[2] as List).length;
        _staff = (results[7] as List).length;
        _issues = (results[3] as List).length;
        _logs = results[5] as List<dynamic>;
        _loading = false;
      });
    } catch (_) {
      if (mounted) setState(() => _loading = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final auth = context.watch<AuthProvider>();
    const teal = Color(0xFF0D9488);
    const navy = Color(0xFF0D2432);
    const quickBg = Color(0xFF103C46);
    const quickBtnBg = Color(0xFF20505B);
    final headName =
        auth.user?['fullName'] ?? auth.user?['username'] ?? 'Society Head';
    final socName = _society?['name'] ?? 'Assigned Society';
    final socCode = _society?['societyCode'] ?? '-';

    if (_loading) return const Center(child: CircularProgressIndicator());

    return Container(
      color: const Color(0xFFEFF3F7),
      child: SingleChildScrollView(
        padding: const EdgeInsets.fromLTRB(24, 16, 24, 16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            // Society Identity Row
            Row(
              children: [
                const Icon(Icons.location_city, color: teal, size: 28),
                const SizedBox(width: 10),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(socName,
                          style: const TextStyle(
                              fontSize: 20,
                              fontWeight: FontWeight.bold,
                              color: navy)),
                      Text('Welcome, $headName • Code: $socCode',
                          style: const TextStyle(
                              fontSize: 12, color: Color(0xFF64748B))),
                    ],
                  ),
                ),
                OutlinedButton.icon(
                  onPressed: () {
                    Clipboard.setData(ClipboardData(text: socCode.toString()));
                    ScaffoldMessenger.of(context).showSnackBar(
                      SnackBar(content: Text('Copied Society Code: $socCode')),
                    );
                  },
                  icon: const Icon(Icons.copy, size: 15),
                  label: const Text('Copy Code'),
                ),
                const SizedBox(width: 8),
                OutlinedButton.icon(
                  onPressed: _load,
                  icon: const Icon(Icons.refresh, size: 15),
                  label: const Text('Refresh'),
                ),
              ],
            ),
            const SizedBox(height: 14),

            // 6 Statistics Cards in one row
            LayoutBuilder(builder: (ctx, c) {
              final cols = c.maxWidth > 1050 ? 6 : 3;
              return GridView.count(
                crossAxisCount: cols,
                shrinkWrap: true,
                physics: const NeverScrollableScrollPhysics(),
                crossAxisSpacing: 10,
                mainAxisSpacing: 10,
                mainAxisExtent: 86,
                children: [
                  _stat('Towers', '$_towers', Icons.apartment, 'towers'),
                  _stat('Flats', '$_flats', Icons.door_front_door, 'towers'),
                  _stat('Residents', '$_residents', Icons.people, 'residents'),
                  _stat('Equipment', '$_devices', Icons.sensors, 'equipment'),
                  _stat('Staff', '$_staff', Icons.engineering, 'staff'),
                  _stat('Open Issues', '$_issues', Icons.report_problem, 'issues'),
                ],
              );
            }),
            const SizedBox(height: 14),

            // Water Infrastructure Row (4 cards)
            LayoutBuilder(builder: (ctx, c) {
              final cols = c.maxWidth > 900 ? 4 : 2;
              return GridView.count(
                crossAxisCount: cols,
                shrinkWrap: true,
                physics: const NeverScrollableScrollPhysics(),
                crossAxisSpacing: 10,
                mainAxisSpacing: 10,
                mainAxisExtent: 98,
                children: [
                  _infraCard('Overhead Tank', '--%', Icons.water_drop_outlined),
                  _infraCard('Underground Tank', '--%', Icons.waves_outlined),
                  _infraCard('Booster Pump', 'Awaiting data', Icons.settings_input_component),
                  _infraCard('Water Pressure', '-- bar', Icons.speed),
                ],
              );
            }),
            const SizedBox(height: 14),

            // Three Equal-Width Management Panels
            LayoutBuilder(builder: (ctx, c) {
              final wide = c.maxWidth > 960;
              final quick = Container(
                padding: const EdgeInsets.all(16),
                decoration: BoxDecoration(
                  color: quickBg,
                  borderRadius: BorderRadius.circular(12),
                ),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    const Text('Quick Actions',
                        style: TextStyle(
                            color: Colors.white,
                            fontSize: 14,
                            fontWeight: FontWeight.bold)),
                    const SizedBox(height: 10),
                    _qBtn('Add tower', Icons.add_business, quickBtnBg,
                        () => widget.onNavigateTab('towers')),
                    const SizedBox(height: 6),
                    _qBtn('Manage flats', Icons.grid_view, quickBtnBg,
                        () => widget.onNavigateTab('towers')),
                    const SizedBox(height: 6),
                    _qBtn('Resident approvals', Icons.how_to_reg, quickBtnBg,
                        () => widget.onNavigateTab('residents')),
                    const SizedBox(height: 6),
                    _qBtn('View equipment', Icons.sensors, quickBtnBg,
                        () => widget.onNavigateTab('equipment')),
                  ],
                ),
              );

              final actionCentre = Container(
                padding: const EdgeInsets.all(16),
                decoration: BoxDecoration(
                  color: Colors.white,
                  borderRadius: BorderRadius.circular(12),
                  border: Border.all(color: const Color(0xFFE2E8F0)),
                ),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    const Text('Action Centre',
                        style: TextStyle(
                            fontSize: 14,
                            fontWeight: FontWeight.bold,
                            color: navy)),
                    const SizedBox(height: 8),
                    _aRow('Resident approvals', '$_pendingApprovals'),
                    const Divider(height: 1),
                    _aRow('Open complaints', '$_issues'),
                    const Divider(height: 1),
                    _aRow('Pending staff tasks', '–'),
                    const Divider(height: 1),
                    _aRow('Equipment alerts', '–'),
                  ],
                ),
              );

              final recentActivity = Container(
                padding: const EdgeInsets.all(16),
                decoration: BoxDecoration(
                  color: Colors.white,
                  borderRadius: BorderRadius.circular(12),
                  border: Border.all(color: const Color(0xFFE2E8F0)),
                ),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    const Text('Recent Activity',
                        style: TextStyle(
                            fontSize: 14,
                            fontWeight: FontWeight.bold,
                            color: navy)),
                    const SizedBox(height: 8),
                    if (_logs.isEmpty)
                      const Text('No recent activity.')
                    else
                      ..._logs.take(3).map((l) => Padding(
                            padding: const EdgeInsets.only(bottom: 6),
                            child: Text(
                              '• ${l['actionType']} ${l['entityType']} by ${l['userName'] ?? 'system'}',
                              style: const TextStyle(fontSize: 12),
                              overflow: TextOverflow.ellipsis,
                            ),
                          )),
                  ],
                ),
              );

              if (wide) {
                return IntrinsicHeight(
                  child: Row(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      Expanded(child: quick),
                      const SizedBox(width: 12),
                      Expanded(child: actionCentre),
                      const SizedBox(width: 12),
                      Expanded(child: recentActivity),
                    ],
                  ),
                );
              }
              return Column(children: [
                quick,
                const SizedBox(height: 12),
                actionCentre,
                const SizedBox(height: 12),
                recentActivity,
              ]);
            }),
          ],
        ),
      ),
    );
  }

  Widget _stat(String label, String val, IconData icon, String tabKey) {
    return InkWell(
      onTap: () => widget.onNavigateTab(tabKey),
      child: Container(
        padding: const EdgeInsets.all(12),
        decoration: BoxDecoration(
          color: Colors.white,
          borderRadius: BorderRadius.circular(10),
          border: Border.all(color: const Color(0xFFE2E8F0)),
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          mainAxisAlignment: MainAxisAlignment.spaceBetween,
          children: [
            Icon(icon, color: const Color(0xFF0D9488), size: 17),
            Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(val,
                    style: const TextStyle(
                        fontSize: 18, fontWeight: FontWeight.bold)),
                Text(label,
                    style: const TextStyle(
                        fontSize: 11, color: Color(0xFF64748B))),
              ],
            ),
          ],
        ),
      ),
    );
  }

  Widget _infraCard(String name, String val, IconData icon) {
    return InkWell(
      onTap: () => widget.onNavigateTab('equipment'),
      child: Container(
        padding: const EdgeInsets.all(12),
        decoration: BoxDecoration(
          color: Colors.white,
          borderRadius: BorderRadius.circular(10),
          border: Border.all(color: const Color(0xFFE2E8F0)),
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          mainAxisAlignment: MainAxisAlignment.spaceBetween,
          children: [
            Row(
              children: [
                Icon(icon, color: const Color(0xFF0D9488), size: 18),
                const SizedBox(width: 6),
                Expanded(
                  child: Text(name,
                      style: const TextStyle(
                          fontSize: 12, fontWeight: FontWeight.w600),
                      overflow: TextOverflow.ellipsis),
                ),
              ],
            ),
            Text(val,
                style: const TextStyle(
                    fontSize: 16,
                    fontWeight: FontWeight.bold,
                    color: Color(0xFF0D2432))),
            const Text('Awaiting data',
                style: TextStyle(fontSize: 10, color: Color(0xFF64748B))),
          ],
        ),
      ),
    );
  }

  Widget _qBtn(String label, IconData icon, Color bg, VoidCallback onTap) {
    return InkWell(
      onTap: onTap,
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 9),
        decoration:
            BoxDecoration(color: bg, borderRadius: BorderRadius.circular(8)),
        child: Row(
          children: [
            Icon(icon, size: 16, color: const Color(0xFF5EEAD4)),
            const SizedBox(width: 8),
            Expanded(
              child: Text(label,
                  style: const TextStyle(color: Colors.white, fontSize: 12)),
            ),
            const Icon(Icons.chevron_right, size: 16, color: Colors.white70),
          ],
        ),
      ),
    );
  }

  Widget _aRow(String label, String val) {
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 8),
      child: Row(
        children: [
          Expanded(child: Text(label, style: const TextStyle(fontSize: 12))),
          Text(val,
              style:
                  const TextStyle(fontSize: 12, fontWeight: FontWeight.bold)),
        ],
      ),
    );
  }
}
