import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'package:saark_bms_frontend/features/auth/state/auth_provider.dart';
import 'package:saark_bms_frontend/features/users/presentation/widgets/contextual_users_sheet.dart';
import 'package:saark_bms_frontend/shared/ui/status_badge.dart';
import 'flat_details_screen.dart';

class TowerDetailsScreen extends StatefulWidget {
  final Map<String, dynamic> tower;
  final Map<String, dynamic>? society;
  final Map<String, dynamic>? organisation;
  final Map<String, dynamic>? distributor;

  const TowerDetailsScreen({
    super.key,
    required this.tower,
    this.society,
    this.organisation,
    this.distributor,
  });

  @override
  State<TowerDetailsScreen> createState() => _TowerDetailsScreenState();
}

class _TowerDetailsScreenState extends State<TowerDetailsScreen>
    with SingleTickerProviderStateMixin {
  late TabController _tabCtrl;
  bool _loading = true;
  Map<String, dynamic>? _overview;
  List<dynamic> _flats = [];
  List<dynamic> _residents = [];
  List<dynamic> _devices = [];
  String _residentSearch = '';

  @override
  void initState() {
    super.initState();
    _tabCtrl = TabController(length: 5, vsync: this);
    _loadAll();
  }

  @override
  void dispose() {
    _tabCtrl.dispose();
    super.dispose();
  }

  Future<void> _loadAll() async {
    if (!mounted) return;
    setState(() => _loading = true);
    final api = context.read<AuthProvider>().api;
    final towerId = widget.tower['id'];
    try {
      final results = await Future.wait([
        api.get('/towers/$towerId/overview'),
        api.get('/flats?towerId=$towerId'),
        api.get('/users?towerId=$towerId'),
        api.get('/devices?towerId=$towerId'),
      ]);
      if (!mounted) return;
      setState(() {
        _overview = Map<String, dynamic>.from(results[0] as Map);
        _flats = results[1] as List<dynamic>;
        _residents = results[2] as List<dynamic>;
        _devices = results[3] as List<dynamic>;
        _loading = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() => _loading = false);
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text('Failed to load tower details: $e')),
      );
    }
  }

  Future<void> _autoGenerateFlats() async {
    final floors = widget.tower['floors'] ?? 4;
    final flatsPerFloor = widget.tower['flatsPerFloor'] ?? 4;
    try {
      await context.read<AuthProvider>().api.post('/flats/bulk', {
        'towerId': widget.tower['id'],
        'floors': floors,
        'flatsPerFloor': flatsPerFloor,
      });
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text('Generated flats for $floors floors')),
      );
      _loadAll();
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context)
          .showSnackBar(SnackBar(content: Text(e.toString())));
    }
  }

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    const accent = Color(0xFF0D9488);
    return Scaffold(
      appBar: AppBar(
        title: Row(
          children: [
            Container(
              padding: const EdgeInsets.all(6),
              decoration: BoxDecoration(
                color: accent.withValues(alpha: 0.15),
                borderRadius: BorderRadius.circular(8),
              ),
              child: const Icon(Icons.apartment_rounded, color: accent, size: 20),
            ),
            const SizedBox(width: 10),
            Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  widget.tower['name'] ?? 'Tower Details',
                  style: const TextStyle(fontSize: 16, fontWeight: FontWeight.bold),
                ),
                Text(
                  '${widget.society?['name'] ?? 'Society'} • ${widget.tower['floors'] ?? 0} Floors • ${_flats.isNotEmpty ? _flats.length : (widget.tower['flats'] ?? 0)} Flats',
                  style: TextStyle(fontSize: 11, color: Colors.grey.shade500),
                ),
              ],
            ),
          ],
        ),
        actions: [
          IconButton(
            icon: const Icon(Icons.refresh),
            onPressed: _loadAll,
            tooltip: 'Refresh',
          ),
          const SizedBox(width: 8),
        ],
        bottom: TabBar(
          controller: _tabCtrl,
          isScrollable: true,
          labelColor: accent,
          indicatorColor: accent,
          tabs: [
            const Tab(text: 'Overview'),
            Tab(text: 'Floors & Flats (${_flats.length})'),
            Tab(text: 'Residents (${_residents.length})'),
            Tab(text: 'Devices (${_devices.length})'),
            const Tab(text: 'Activity'),
          ],
        ),
      ),
      backgroundColor: isDark ? const Color(0xFF0B1120) : const Color(0xFFF8FAFC),
      body: _loading
          ? const Center(child: CircularProgressIndicator())
          : TabBarView(
              controller: _tabCtrl,
              children: [
                _buildOverviewTab(),
                _buildFlatsTab(),
                _buildResidentsTab(),
                _buildDevicesTab(),
                _buildActivityTab(),
              ],
            ),
    );
  }

  Widget _statCard(String label, String value, IconData icon, Color color) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    return Container(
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
          Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            mainAxisAlignment: MainAxisAlignment.center,
            children: [
              Text(value,
                  style: const TextStyle(
                      fontSize: 20, fontWeight: FontWeight.bold)),
              Text(label,
                  style: TextStyle(fontSize: 12, color: Colors.grey.shade500)),
            ],
          ),
        ],
      ),
    );
  }

  Widget _buildOverviewTab() {
    final o = _overview ?? {};
    return SingleChildScrollView(
      padding: const EdgeInsets.all(24),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Wrap(
            spacing: 16,
            runSpacing: 16,
            children: [
              SizedBox(
                  width: 210,
                  child: _statCard('Floors', '${o['floors'] ?? 0}',
                      Icons.layers, const Color(0xFF7C3AED))),
              SizedBox(
                  width: 210,
                  child: _statCard('Total Flats', '${o['totalFlats'] ?? 0}',
                      Icons.door_front_door, const Color(0xFF0D9488))),
              SizedBox(
                  width: 210,
                  child: _statCard('Occupied', '${o['occupiedFlats'] ?? 0}',
                      Icons.check_circle, Colors.green)),
              SizedBox(
                  width: 210,
                  child: _statCard('Vacant', '${o['vacantFlats'] ?? 0}',
                      Icons.home_outlined, Colors.orange)),
              SizedBox(
                  width: 210,
                  child: _statCard(
                      'Residents',
                      '${_residents.length}',
                      Icons.people,
                      const Color(0xFF2563EB))),
              SizedBox(
                  width: 210,
                  child: _statCard(
                      'Devices',
                      '${_devices.length}',
                      Icons.sensors,
                      const Color(0xFF10B981))),
            ],
          ),
          const SizedBox(height: 24),
          const Text('Quick Actions',
              style: TextStyle(fontWeight: FontWeight.bold, fontSize: 15)),
          const SizedBox(height: 10),
          Wrap(
            spacing: 12,
            runSpacing: 10,
            children: [
              FilledButton.icon(
                onPressed: () => _tabCtrl.animateTo(1),
                icon: const Icon(Icons.grid_view, size: 16),
                label: Text(_flats.isEmpty
                    ? 'Generate Flats'
                    : 'View Floors & Flats (${_flats.length})'),
              ),
              OutlinedButton.icon(
                onPressed: () => _tabCtrl.animateTo(2),
                icon: const Icon(Icons.people_outline, size: 16),
                label: Text('Manage Residents (${_residents.length})'),
              ),
              OutlinedButton.icon(
                onPressed: () => _tabCtrl.animateTo(3),
                icon: const Icon(Icons.sensors, size: 16),
                label: Text('View Devices (${_devices.length})'),
              ),
            ],
          ),
          const SizedBox(height: 24),
          const Text('Tower Description',
              style: TextStyle(fontWeight: FontWeight.bold, fontSize: 15)),
          const SizedBox(height: 8),
          Text(
            widget.tower['description']?.toString().isNotEmpty == true
                ? widget.tower['description']
                : 'No description provided for this tower.',
            style: TextStyle(color: Colors.grey.shade600),
          ),
        ],
      ),
    );
  }

  Widget _buildFlatsTab() {
    final Map<int, List<Map<String, dynamic>>> byFloor = {};
    for (final f in _flats) {
      final m = Map<String, dynamic>.from(f);
      final floor = (m['floorNumber'] as num?)?.toInt() ?? 1;
      byFloor.putIfAbsent(floor, () => []).add(m);
    }
    final floors = byFloor.keys.toList()..sort((a, b) => b.compareTo(a));

    return Column(
      children: [
        Padding(
          padding: const EdgeInsets.all(20),
          child: Row(
            children: [
              const Text('Floor-wise Flat Grid',
                  style: TextStyle(fontWeight: FontWeight.bold, fontSize: 16)),
              const Spacer(),
              FilledButton.icon(
                onPressed: _autoGenerateFlats,
                icon: const Icon(Icons.auto_awesome, size: 16),
                label: const Text('Auto-Generate Flats'),
              ),
            ],
          ),
        ),
        Expanded(
          child: _flats.isEmpty
              ? Center(
                  child: Column(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      const Icon(Icons.grid_view, size: 48, color: Colors.grey),
                      const SizedBox(height: 12),
                      const Text('No flats configured yet.'),
                      const SizedBox(height: 12),
                      FilledButton.icon(
                        onPressed: _autoGenerateFlats,
                        icon: const Icon(Icons.auto_awesome),
                        label: const Text('Generate Flats from Tower Config'),
                      ),
                    ],
                  ),
                )
              : ListView.builder(
                  padding: const EdgeInsets.symmetric(horizontal: 20),
                  itemCount: floors.length,
                  itemBuilder: (_, idx) {
                    final fl = floors[idx];
                    final items = byFloor[fl]!;
                    return Padding(
                      padding: const EdgeInsets.only(bottom: 18),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text('Floor $fl',
                              style: const TextStyle(
                                  fontWeight: FontWeight.w600, fontSize: 14)),
                          const SizedBox(height: 8),
                          Wrap(
                            spacing: 10,
                            runSpacing: 10,
                            children: items.map((flat) {
                              final occupied =
                                  flat['occupancyStatus'] == 'Occupied';
                              final devCount = flat['devicesCount'] ?? 0;
                              final resCount = flat['residentsCount'] ?? 0;
                              return Container(
                                width: 124,
                                padding: const EdgeInsets.all(12),
                                decoration: BoxDecoration(
                                  borderRadius: BorderRadius.circular(10),
                                  border: Border.all(
                                    color: occupied
                                        ? const Color(0xFF0D9488)
                                        : Colors.grey.shade300,
                                  ),
                                  color: occupied
                                      ? const Color(0xFF0D9488)
                                          .withValues(alpha: 0.08)
                                      : Colors.transparent,
                                ),
                                child: InkWell(
                                  onTap: () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => FlatDetailsScreen(flat: flat))),
                                  child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Text(flat['flatNumber'] ?? '',
                                        style: const TextStyle(
                                            fontWeight: FontWeight.bold,
                                            fontSize: 14)),
                                    const SizedBox(height: 4),
                                    Text(
                                      '$resCount res • $devCount dev',
                                      style: TextStyle(
                                          fontSize: 11,
                                          color: Colors.grey.shade600),
                                    ),
                                  ],
                                ),
                              ),
                              );
                            }).toList(),
                          ),
                        ],
                      ),
                    );
                  },
                ),
        ),
      ],
    );
  }

  Widget _buildResidentsTab() {
    final filtered = _residents.where((r) {
      if (_residentSearch.isEmpty) return true;
      final q = _residentSearch.toLowerCase();
      return (r['fullName'] ?? '').toString().toLowerCase().contains(q) ||
          (r['email'] ?? '').toString().toLowerCase().contains(q);
    }).toList();

    return Column(
      children: [
        Padding(
          padding: const EdgeInsets.all(20),
          child: Row(
            children: [
              Expanded(
                child: TextField(
                  decoration: const InputDecoration(
                    hintText: 'Search tower residents...',
                    prefixIcon: Icon(Icons.search, size: 18),
                    isDense: true,
                    border: OutlineInputBorder(),
                  ),
                  onChanged: (v) => setState(() => _residentSearch = v),
                ),
              ),
              const SizedBox(width: 12),
              FilledButton.icon(
                onPressed: () async {
                  await showAddUserWithScopeDialog(
                    context,
                    scopeLabel:
                        '${widget.society?['name'] ?? ''} > ${widget.tower['name']}',
                    distributorId: widget.distributor?['id'],
                    organisationId: widget.organisation?['id'],
                    societyId: widget.society?['id'],
                    towerId: widget.tower['id'],
                  );
                  _loadAll();
                },
                icon: const Icon(Icons.person_add, size: 16),
                label: const Text('Add Resident'),
              ),
            ],
          ),
        ),
        Expanded(
          child: filtered.isEmpty
              ? const Center(child: Text('No residents in this tower yet.'))
              : ListView.separated(
                  padding: const EdgeInsets.symmetric(horizontal: 20),
                  itemCount: filtered.length,
                  separatorBuilder: (_, __) => const Divider(height: 1),
                  itemBuilder: (_, i) {
                    final u = filtered[i];
                    return ListTile(
                      leading: CircleAvatar(
                        child: Text((u['fullName'] ?? 'U')[0].toUpperCase()),
                      ),
                      title: Text(u['fullName'] ?? ''),
                      subtitle: Text(
                          '${u['email'] ?? ''} • ${u['contactNumber'] ?? '-'}'),
                      trailing: StatusBadge(
                          label: u['isEnabled'] == true ? 'Active' : 'Disabled',
                          color: u['isEnabled'] == true
                              ? Colors.green
                              : Colors.grey),
                    );
                  },
                ),
        ),
      ],
    );
  }

  Widget _buildDevicesTab() {
    if (_devices.isEmpty) {
      return const Center(child: Text('No devices registered in this tower.'));
    }
    return ListView.separated(
      padding: const EdgeInsets.all(20),
      itemCount: _devices.length,
      separatorBuilder: (_, __) => const Divider(height: 1),
      itemBuilder: (_, i) {
        final d = _devices[i];
        return ListTile(
          leading: const Icon(Icons.sensors, color: Color(0xFF10B981)),
          title: Text(d['name'] ?? ''),
          subtitle: Text(
              'MAC: ${d['macAddress'] ?? d['masterAddress'] ?? '-'} • Slave: ${d['slaveAddress'] ?? '-'}'),
          trailing: StatusBadge(
              label: d['connectionStatus'] ?? 'Not Connected',
              color: d['connectionStatus'] == 'Connected'
                  ? Colors.green
                  : Colors.orange),
        );
      },
    );
  }

  Widget _buildActivityTab() {
    final logs = (_overview?['recentActivities'] as List<dynamic>?) ?? [];
    if (logs.isEmpty) {
      return const Center(child: Text('No recent activity recorded.'));
    }
    return ListView.separated(
      padding: const EdgeInsets.all(20),
      itemCount: logs.length,
      separatorBuilder: (_, __) => const Divider(height: 1),
      itemBuilder: (_, i) {
        final l = logs[i];
        return ListTile(
          leading: const Icon(Icons.history, size: 18),
          title: Text('${l['actionType']} • ${l['entityType']}'),
          subtitle: Text('By ${l['userName'] ?? 'system'}'),
        );
      },
    );
  }
}
