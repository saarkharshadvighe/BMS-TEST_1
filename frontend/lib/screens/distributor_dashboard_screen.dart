import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../providers/auth_provider.dart';

class DistributorDashboardScreen extends StatefulWidget {
  final void Function(String tabKey) onNavigateTab;
  const DistributorDashboardScreen({super.key, required this.onNavigateTab});

  @override
  State<DistributorDashboardScreen> createState() =>
      _DistributorDashboardScreenState();
}

class _DistributorDashboardScreenState
    extends State<DistributorDashboardScreen> {
  bool _loading = true;
  int _orgs = 0;
  int _societies = 0;
  int _towers = 0;
  int _devices = 0;
  int _residents = 0;
  bool _actionModulesConnected = true;
  String _workspaceStatus = 'Unknown';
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
        api.get('/organisations'),
        api.get('/societies'),
        api.get('/towers'),
        api.get('/devices'),
        api.get('/users/resident-count'),
        api.get('/audit-logs?limit=3'),
        api.get('/distributors'),
      ]);
      if (!mounted) return;
      final residentResult = results[4] as Map<String, dynamic>;
      final distributors = results[6] as List<dynamic>;
      final activeDistributorId =
          context.read<AuthProvider>().workspace?['distributorId']?.toString();
      String status = 'Unknown';
      for (final distributor in distributors) {
        final id = distributor['id']?.toString();
        if (id == activeDistributorId) {
          status = distributor['isEnabled'] == true ? 'Active' : 'Inactive';
          break;
        }
      }

      setState(() {
        _orgs = (results[0] as List).length;
        _societies = (results[1] as List).length;
        _towers = (results[2] as List).length;
        _devices = (results[3] as List).length;
        _residents = (residentResult['count'] as num?)?.toInt() ?? 0;
        _logs = results[5] as List<dynamic>;
        _actionModulesConnected = false;
        _workspaceStatus = status;
        _loading = false;
      });
    } catch (_) {
      if (mounted) setState(() => _loading = false);
    }
  }

  String _humanizeAction(Map<String, dynamic> log) {
    final action = (log['actionType'] ?? '').toString().toUpperCase();
    final entity = (log['entityType'] ?? '').toString().toLowerCase();
    if (action == 'ACTIVATE' && entity == 'distributor') {
      return 'Distributor account activated';
    }
    if (action == 'RESEND_INVITATION') {
      return 'Activation invitation resent';
    }
    if (action == 'APPROVE') {
      return 'Distributor application approved';
    }
    if (action == 'CREATE') {
      return 'New $entity created';
    }
    return '$action $entity';
  }

  String _relativeTime(dynamic iso) {
    if (iso == null) return 'Recently';
    final dt = DateTime.tryParse(iso.toString());
    if (dt == null) return 'Recently';
    final diff = DateTime.now().difference(dt.toLocal());
    if (diff.inMinutes < 1) return 'Just now';
    if (diff.inMinutes < 60) return '${diff.inMinutes}m ago';
    if (diff.inHours < 24) return '${diff.inHours}h ago';
    return '${diff.inDays}d ago';
  }

  IconData _activityIcon(dynamic action, String entity) {
    final type = (action ?? '').toString().toUpperCase();
    final entityType = entity.toLowerCase();
    if (type == 'ACTIVATE') return Icons.verified_outlined;
    if (type == 'RESEND_INVITATION') return Icons.mark_email_read_outlined;
    if (type == 'APPROVE') return Icons.check_circle_outline;
    if (type == 'UPDATE') return Icons.edit_outlined;
    if (type == 'CREATE') return Icons.add_circle_outline;
    if (entityType.contains('complaint')) return Icons.report_problem_outlined;
    if (entityType.contains('device')) return Icons.sensors;
    return Icons.history;
  }

  @override
  Widget build(BuildContext context) {
    final auth = context.watch<AuthProvider>();
    const teal = Color(0xFF0D9488);
    const navy = Color(0xFF0D2432);
    const quickBg = Color(0xFF103C46);
    const quickBtnBg = Color(0xFF20505B);
    final companyName =
        auth.user?['fullName'] ?? auth.user?['username'] ?? 'Distributor';

    if (_loading) {
      return const Center(child: CircularProgressIndicator());
    }

    return Container(
      color: const Color(0xFFEFF3F7),
      child: SingleChildScrollView(
        padding: const EdgeInsets.fromLTRB(24, 18, 24, 18),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            // Row 3: Welcome + Refresh
            Row(
              children: [
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        'Welcome, $companyName',
                        style: const TextStyle(
                            fontSize: 21,
                            fontWeight: FontWeight.bold,
                            color: navy),
                      ),
                      const SizedBox(height: 2),
                      const Text(
                        'Distributor control centre',
                        style:
                            TextStyle(fontSize: 13, color: Color(0xFF64748B)),
                      ),
                    ],
                  ),
                ),
                OutlinedButton.icon(
                  onPressed: _load,
                  icon: const Icon(Icons.refresh, size: 16),
                  label: const Text('Refresh'),
                ),
              ],
            ),
            const SizedBox(height: 16),

            // Row 4: 6 Compact Statistics Cards in a single row on desktop
            LayoutBuilder(builder: (ctx, c) {
              final cols = c.maxWidth > 1050
                  ? 6
                  : c.maxWidth > 680
                      ? 3
                      : 2;
              return GridView.count(
                crossAxisCount: cols,
                shrinkWrap: true,
                physics: const NeverScrollableScrollPhysics(),
                crossAxisSpacing: 12,
                mainAxisSpacing: 12,
                mainAxisExtent: 96,
                children: [
                  _statCard('Organisations', '$_orgs', Icons.corporate_fare,
                      'organisations'),
                  _statCard(
                      'Builders', '0', Icons.engineering_outlined, 'builders'),
                  _statCard('Societies', '$_societies', Icons.location_city,
                      'properties'),
                  _statCard(
                      'Towers', '$_towers', Icons.apartment, 'properties'),
                  _statCard('Equipment', '$_devices', Icons.sensors,
                      'infrastructure'),
                  _statCard('Residents', '$_residents', Icons.people_outline,
                      'properties'),
                ],
              );
            }),
            const SizedBox(height: 16),

            // Row 5: Three Equal-Width Panels Side by Side
            LayoutBuilder(builder: (ctx, c) {
              final wide = c.maxWidth > 960;

              final quickPanel = Container(
                padding: const EdgeInsets.all(18),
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
                            fontSize: 15,
                            fontWeight: FontWeight.bold)),
                    const SizedBox(height: 12),
                    _quickActionBtn(
                      'Add organisation',
                      Icons.add_business,
                      quickBtnBg,
                      () => widget.onNavigateTab('organisations'),
                    ),
                    const SizedBox(height: 8),
                    _quickActionBtn(
                      'Add builder',
                      Icons.engineering_outlined,
                      quickBtnBg,
                      () => widget.onNavigateTab('builders'),
                    ),
                    const SizedBox(height: 8),
                    _quickActionBtn(
                      'Invite administrator',
                      Icons.person_add_outlined,
                      quickBtnBg,
                      () => widget.onNavigateTab('organisations'),
                    ),
                    const SizedBox(height: 8),
                    _quickActionBtn(
                      'Explore hierarchy',
                      Icons.account_tree_outlined,
                      quickBtnBg,
                      () => widget.onNavigateTab('hierarchy'),
                    ),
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
                            fontSize: 15,
                            fontWeight: FontWeight.bold,
                            color: navy)),
                    const SizedBox(height: 8),
                    _actionRow(Icons.pending_actions, 'Pending approvals', '–',
                        showIntegrationStatus: !_actionModulesConnected),
                    const Divider(height: 1),
                    _actionRow(
                        Icons.report_problem_outlined, 'Escalated issues', '–',
                        showIntegrationStatus: true),
                    const Divider(height: 1),
                    _actionRow(Icons.notifications_active_outlined,
                        'Critical alerts', '–',
                        showIntegrationStatus: true),
                    const Divider(height: 1),
                    _actionRow(
                        Icons.how_to_reg_outlined, 'Pending onboarding', '–',
                        showIntegrationStatus: !_actionModulesConnected),
                    const SizedBox(height: 10),
                    Align(
                      alignment: Alignment.centerLeft,
                      child: TextButton(
                        onPressed: () => widget.onNavigateTab('activity'),
                        child: const Text('View Action Centre',
                            style: TextStyle(color: teal)),
                      ),
                    ),
                  ],
                ),
              );

              final networkActivity = Container(
                padding: const EdgeInsets.all(16),
                decoration: BoxDecoration(
                  color: Colors.white,
                  borderRadius: BorderRadius.circular(12),
                  border: Border.all(color: const Color(0xFFE2E8F0)),
                ),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    const Text('Network Activity',
                        style: TextStyle(
                            fontSize: 15,
                            fontWeight: FontWeight.bold,
                            color: navy)),
                    const SizedBox(height: 8),
                    if (_logs.isEmpty)
                      const Padding(
                        padding: EdgeInsets.symmetric(vertical: 28),
                        child: Text('No network activity recorded yet.',
                            style: TextStyle(color: Color(0xFF64748B))),
                      )
                    else
                      ..._logs.take(3).map((l) {
                        final m = Map<String, dynamic>.from(l);
                        final entity = (m['entityType'] ?? '').toString();
                        final icon = _activityIcon(m['actionType'], entity);
                        return Padding(
                          padding: const EdgeInsets.symmetric(vertical: 4),
                          child: Row(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Container(
                                width: 30,
                                height: 30,
                                decoration: BoxDecoration(
                                  color: teal.withValues(alpha: 0.10),
                                  borderRadius: BorderRadius.circular(8),
                                ),
                                child: Icon(icon, size: 16, color: teal),
                              ),
                              const SizedBox(width: 10),
                              Expanded(
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Text(_humanizeAction(m),
                                        maxLines: 1,
                                        overflow: TextOverflow.ellipsis,
                                        style: const TextStyle(
                                            fontSize: 12,
                                            fontWeight: FontWeight.w600)),
                                    const SizedBox(height: 2),
                                    Text(
                                      '${m['userName'] ?? 'System'} • ${_relativeTime(m['createdAt'])}',
                                      maxLines: 1,
                                      overflow: TextOverflow.ellipsis,
                                      style: const TextStyle(
                                          fontSize: 10,
                                          color: Color(0xFF64748B)),
                                    ),
                                  ],
                                ),
                              ),
                            ],
                          ),
                        );
                      }),
                    const SizedBox(height: 10),
                    Align(
                      alignment: Alignment.centerLeft,
                      child: TextButton(
                        onPressed: () => widget.onNavigateTab('activity'),
                        child: const Text('View Complete Activity',
                            style: TextStyle(color: teal)),
                      ),
                    ),
                  ],
                ),
              );

              if (wide) {
                return IntrinsicHeight(
                  child: Row(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      Expanded(child: quickPanel),
                      const SizedBox(width: 14),
                      Expanded(child: actionCentre),
                      const SizedBox(width: 14),
                      Expanded(child: networkActivity),
                    ],
                  ),
                );
              }
              return Column(
                children: [
                  quickPanel,
                  const SizedBox(height: 14),
                  actionCentre,
                  const SizedBox(height: 14),
                  networkActivity,
                ],
              );
            }),
            const SizedBox(height: 16),

            // Row 6: Compact Workspace Footer
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 10),
              decoration: BoxDecoration(
                color: Colors.white,
                borderRadius: BorderRadius.circular(10),
                border: Border.all(color: const Color(0xFFE2E8F0)),
              ),
              child: Row(
                children: [
                  const Icon(Icons.shield_outlined, size: 16, color: teal),
                  const SizedBox(width: 8),
                  const Text('Network administration',
                      style: TextStyle(
                          fontSize: 12,
                          fontWeight: FontWeight.w600,
                          color: navy)),
                  const Spacer(),
                  Text('Workspace Status: $_workspaceStatus',
                      style: const TextStyle(
                          fontSize: 12,
                          fontWeight: FontWeight.w600,
                          color: teal)),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _statCard(String label, String value, IconData icon, String tabKey) {
    const teal = Color(0xFF0D9488);
    return InkWell(
      borderRadius: BorderRadius.circular(10),
      onTap: () => widget.onNavigateTab(tabKey),
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
        decoration: BoxDecoration(
          color: Colors.white,
          borderRadius: BorderRadius.circular(10),
          border: Border.all(color: const Color(0xFFE2E8F0)),
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          mainAxisAlignment: MainAxisAlignment.spaceBetween,
          children: [
            Icon(icon, color: teal, size: 18),
            Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(value,
                    style: const TextStyle(
                        fontSize: 20,
                        fontWeight: FontWeight.bold,
                        color: Color(0xFF0D2432))),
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

  Widget _quickActionBtn(
      String label, IconData icon, Color bg, VoidCallback onTap) {
    return InkWell(
      borderRadius: BorderRadius.circular(8),
      onTap: onTap,
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
        decoration: BoxDecoration(
          color: bg,
          borderRadius: BorderRadius.circular(8),
        ),
        child: Row(
          children: [
            Icon(icon, size: 17, color: const Color(0xFF5EEAD4)),
            const SizedBox(width: 10),
            Expanded(
              child: Text(label,
                  style: const TextStyle(
                      color: Colors.white,
                      fontSize: 13,
                      fontWeight: FontWeight.w500)),
            ),
            const Icon(Icons.chevron_right, size: 18, color: Colors.white70),
          ],
        ),
      ),
    );
  }

  Widget _actionRow(
    IconData icon,
    String label,
    String count, {
    bool showIntegrationStatus = false,
  }) {
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 10),
      child: Row(
        children: [
          Icon(icon, size: 17, color: const Color(0xFF0D9488)),
          const SizedBox(width: 10),
          Expanded(
            child: Text(label,
                style: const TextStyle(fontSize: 13, color: Color(0xFF0D2432))),
          ),
          Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              if (showIntegrationStatus)
                Container(
                  width: 6,
                  height: 6,
                  margin: const EdgeInsets.only(right: 6),
                  decoration: const BoxDecoration(
                    color: Color(0xFFF59E0B),
                    shape: BoxShape.circle,
                  ),
                ),
              Text(count,
                  style: const TextStyle(
                      fontSize: 13,
                      fontWeight: FontWeight.bold,
                      color: Color(0xFF64748B))),
            ],
          ),
        ],
      ),
    );
  }
}
