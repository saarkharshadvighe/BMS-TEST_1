import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'package:saark_bms_frontend/features/auth/state/auth_provider.dart';
import 'package:saark_bms_frontend/features/users/presentation/widgets/contextual_users_sheet.dart';
import 'package:saark_bms_frontend/shared/ui/status_badge.dart';

class TowerWorkspaceSheet extends StatefulWidget {
  final Map<String, dynamic> tower;
  final Map<String, dynamic>? society;
  final Map<String, dynamic>? organisation;
  final Map<String, dynamic>? distributor;
  final VoidCallback? onChanged;

  const TowerWorkspaceSheet({
    super.key,
    required this.tower,
    this.society,
    this.organisation,
    this.distributor,
    this.onChanged,
  });

  @override
  State<TowerWorkspaceSheet> createState() => _TowerWorkspaceSheetState();
}

class _TowerWorkspaceSheetState extends State<TowerWorkspaceSheet>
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
        SnackBar(content: Text('Failed to load tower workspace: $e')),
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
      widget.onChanged?.call();
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context)
          .showSnackBar(SnackBar(content: Text(e.toString())));
    }
  }

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final accent = const Color(0xFF7C3AED);
    return Container(
      width: MediaQuery.of(context).size.width.clamp(420.0, 760.0),
      color: isDark ? const Color(0xFF0F172A) : Colors.white,
      child: Column(
        children: [
          Container(
            padding: const EdgeInsets.fromLTRB(20, 18, 16, 12),
            decoration: BoxDecoration(
              color: accent.withValues(alpha: 0.08),
              border: Border(
                bottom: BorderSide(
                  color: isDark ? Colors.white12 : Colors.grey.shade200,
                ),
              ),
            ),
            child: Row(
              children: [
                Container(
                  padding: const EdgeInsets.all(10),
                  decoration: BoxDecoration(
                    color: accent.withValues(alpha: 0.15),
                    borderRadius: BorderRadius.circular(10),
                  ),
                  child: Icon(Icons.apartment, color: accent, size: 22),
                ),
                const SizedBox(width: 12),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        widget.tower['name'] ?? 'Tower Workspace',
                        style: const TextStyle(
                            fontSize: 18, fontWeight: FontWeight.bold),
                      ),
                      Text(
                        '${widget.society?['name'] ?? ''} • ${widget.tower['floors'] ?? 0} Floors • ${widget.tower['flats'] ?? _flats.length} Flats',
                        style: TextStyle(
                            fontSize: 12, color: Colors.grey.shade600),
                      ),
                    ],
                  ),
                ),
                IconButton(
                  icon: const Icon(Icons.refresh),
                  onPressed: _loadAll,
                  tooltip: 'Refresh',
                ),
                IconButton(
                  icon: const Icon(Icons.close),
                  onPressed: () => Navigator.pop(context),
                ),
              ],
            ),
          ),
          TabBar(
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
          Expanded(
            child: _loading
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
          ),
        ],
      ),
    );
  }

  Widget _statTile(String label, String value, IconData icon, Color color) {
    return Container(
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        borderRadius: BorderRadius.circular(10),
        border: Border.all(color: color.withValues(alpha: 0.25)),
        color: color.withValues(alpha: 0.05),
      ),
      child: Row(
        children: [
          Icon(icon, color: color, size: 22),
          const SizedBox(width: 10),
          Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(value,
                  style: const TextStyle(
                      fontSize: 18, fontWeight: FontWeight.bold)),
              Text(label,
                  style: TextStyle(fontSize: 11, color: Colors.grey.shade600)),
            ],
          ),
        ],
      ),
    );
  }

  Widget _buildOverviewTab() {
    final o = _overview ?? {};
    return SingleChildScrollView(
      padding: const EdgeInsets.all(20),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          GridView.count(
            crossAxisCount: 3,
            shrinkWrap: true,
            physics: const NeverScrollableScrollPhysics(),
            mainAxisSpacing: 12,
            crossAxisSpacing: 12,
            childAspectRatio: 2.2,
            children: [
              _statTile('Floors', '${o['floors'] ?? 0}', Icons.layers,
                  const Color(0xFF7C3AED)),
              _statTile('Total Flats', '${o['totalFlats'] ?? 0}', Icons.door_front_door,
                  const Color(0xFF0D9488)),
              _statTile('Occupied', '${o['occupiedFlats'] ?? 0}', Icons.check_circle,
                  Colors.green),
              _statTile('Vacant', '${o['vacantFlats'] ?? 0}', Icons.home_outlined,
                  Colors.orange),
              _statTile('Residents', '${o['registeredResidents'] ?? 0}', Icons.people,
                  const Color(0xFF2563EB)),
              _statTile('Devices', '${o['registeredDevices'] ?? 0}', Icons.sensors,
                  const Color(0xFF10B981)),
            ],
          ),
          const SizedBox(height: 20),
          const Text('Tower Details',
              style: TextStyle(fontWeight: FontWeight.bold, fontSize: 14)),
          const SizedBox(height: 8),
          Text(
            widget.tower['description']?.toString().isNotEmpty == true
                ? widget.tower['description']
                : 'No description provided.',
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
          padding: const EdgeInsets.all(14),
          child: Row(
            children: [
              const Text('Floor-wise Flat Grid',
                  style: TextStyle(fontWeight: FontWeight.bold)),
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
                      const Icon(Icons.grid_view, size: 40, color: Colors.grey),
                      const SizedBox(height: 8),
                      const Text('No flats configured yet.'),
                      const SizedBox(height: 12),
                      OutlinedButton.icon(
                        onPressed: _autoGenerateFlats,
                        icon: const Icon(Icons.auto_awesome),
                        label: const Text('Generate Flats from Tower Config'),
                      ),
                    ],
                  ),
                )
              : ListView.builder(
                  padding: const EdgeInsets.symmetric(horizontal: 14),
                  itemCount: floors.length,
                  itemBuilder: (_, idx) {
                    final fl = floors[idx];
                    final items = byFloor[fl]!;
                    return Padding(
                      padding: const EdgeInsets.only(bottom: 14),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text('Floor $fl',
                              style: const TextStyle(
                                  fontWeight: FontWeight.w600, fontSize: 13)),
                          const SizedBox(height: 6),
                          Wrap(
                            spacing: 8,
                            runSpacing: 8,
                            children: items.map((flat) {
                              final occupied =
                                  flat['occupancyStatus'] == 'Occupied';
                              final devCount = flat['devicesCount'] ?? 0;
                              final resCount = flat['residentsCount'] ?? 0;
                              return Container(
                                width: 110,
                                padding: const EdgeInsets.all(10),
                                decoration: BoxDecoration(
                                  borderRadius: BorderRadius.circular(8),
                                  border: Border.all(
                                    color: occupied
                                        ? Colors.teal
                                        : Colors.grey.shade300,
                                  ),
                                  color: occupied
                                      ? Colors.teal.withValues(alpha: 0.08)
                                      : Colors.transparent,
                                ),
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Text(flat['flatNumber'] ?? '',
                                        style: const TextStyle(
                                            fontWeight: FontWeight.bold)),
                                    const SizedBox(height: 2),
                                    Text(
                                      '$resCount res • $devCount dev',
                                      style: TextStyle(
                                          fontSize: 10,
                                          color: Colors.grey.shade600),
                                    ),
                                  ],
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
          padding: const EdgeInsets.all(14),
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
              const SizedBox(width: 10),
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
                  widget.onChanged?.call();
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
                  itemCount: filtered.length,
                  separatorBuilder: (_, __) => const Divider(height: 1),
                  itemBuilder: (_, i) {
                    final u = filtered[i];
                    return ListTile(
                      leading: CircleAvatar(
                        child: Text((u['fullName'] ?? 'U')[0].toUpperCase()),
                      ),
                      title: Text(u['fullName'] ?? ''),
                      subtitle: Text('${u['email'] ?? ''} • ${u['contactNumber'] ?? '-'}'),
                      trailing: StatusBadge(
                          label: u['isEnabled'] == true ? 'Active' : 'Disabled',
                          color: u['isEnabled'] == true ? Colors.green : Colors.grey),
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
      padding: const EdgeInsets.all(14),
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
              color: d['connectionStatus'] == 'Connected' ? Colors.green : Colors.orange),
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
      padding: const EdgeInsets.all(14),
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
