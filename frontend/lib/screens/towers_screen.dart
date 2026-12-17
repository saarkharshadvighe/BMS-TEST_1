import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../providers/auth_provider.dart';
import '../widgets/status_badge.dart';
import 'tower_details_screen.dart';

class TowersScreen extends StatefulWidget {
  const TowersScreen({super.key});

  @override
  State<TowersScreen> createState() => _TowersScreenState();
}

class _TowersScreenState extends State<TowersScreen> {
  List<dynamic> _items = [];
  List<dynamic> _societies = [];
  bool _loading = true;
  String? _selectedSocietyId;
  String _search = '';
  String _statusFilter = 'All'; // 'All' | 'Active' | 'Inactive'
  String _sortBy = 'name'; // 'name' | 'flats' | 'residents'

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() => _loading = true);
    try {
      final api = context.read<AuthProvider>().api;
      final socs = await api.get('/societies');
      final auth = context.read<AuthProvider>();
      final isSocietyHead = auth.activePortal == 'society_head';
      final assignedSocietyId = auth.workspace?['societyId']?.toString();
      if (isSocietyHead) _selectedSocietyId = assignedSocietyId;
      final querySocietyId = isSocietyHead ? assignedSocietyId : _selectedSocietyId;
      final q = querySocietyId != null ? '?societyId=$querySocietyId' : '';
      final towers = await api.get('/towers$q');
      setState(() {
        _societies = List<dynamic>.from(socs).where((s) =>
            !isSocietyHead || s['id']?.toString() == assignedSocietyId).toList();
        _items = List<dynamic>.from(towers);
      });
    } finally {
      setState(() => _loading = false);
    }
  }

  Future<void> _openForm([Map<String, dynamic>? existing]) async {
    final formKey = GlobalKey<FormState>();
    String? socId = existing?['societyId'] ??
        _selectedSocietyId ??
        (_societies.isNotEmpty ? _societies.first['id'] : null);
    final name = TextEditingController(text: existing?['name'] ?? '');
    final code = TextEditingController(text: existing?['code'] ?? '');
    final floors =
        TextEditingController(text: existing?['floors']?.toString() ?? '');
    final flats = TextEditingController(text: existing?['flats']?.toString() ?? '');
    final desc = TextEditingController(text: existing?['description'] ?? '');
    bool isEnabled = existing?['isEnabled'] ?? true;

    await showDialog(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setDlgState) => AlertDialog(
          title: Text(existing == null ? 'Add Tower' : 'Edit Tower'),
          content: SizedBox(
            width: 440,
            child: SingleChildScrollView(
              child: Form(
                key: formKey,
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    if (context.read<AuthProvider>().activePortal == 'society_head')
                      InputDecorator(
                        decoration: const InputDecoration(labelText: 'Assigned Society'),
                        child: Text(_societies.firstWhere(
                          (s) => s['id']?.toString() == socId,
                          orElse: () => {'name': 'Assigned Society'},
                        )['name'].toString()),
                      )
                    else
                      DropdownButtonFormField<String>(
                        value: socId,
                        decoration: const InputDecoration(labelText: 'Parent Society *'),
                        items: _societies
                            .map((s) => DropdownMenuItem<String>(
                                  value: s['id'],
                                  child: Text(s['name']),
                                ))
                            .toList(),
                        onChanged: (v) => setDlgState(() => socId = v),
                        validator: (v) => v == null ? 'Required' : null,
                      ),
                    const SizedBox(height: 10),
                    TextFormField(
                      controller: name,
                      decoration: const InputDecoration(labelText: 'Tower Name *'),
                      validator: (v) => (v == null || v.isEmpty) ? 'Required' : null,
                    ),
                    const SizedBox(height: 10),
                    TextFormField(
                      controller: code,
                      decoration:
                          const InputDecoration(labelText: 'Tower Code / Identifier'),
                    ),
                    const SizedBox(height: 10),
                    Row(
                      children: [
                        Expanded(
                          child: TextFormField(
                            controller: floors,
                            keyboardType: TextInputType.number,
                            decoration: const InputDecoration(labelText: 'Floors'),
                          ),
                        ),
                        const SizedBox(width: 10),
                        Expanded(
                          child: TextFormField(
                            controller: flats,
                            keyboardType: TextInputType.number,
                            decoration: const InputDecoration(labelText: 'Flats'),
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 10),
                    TextFormField(
                      controller: desc,
                      decoration: const InputDecoration(labelText: 'Description'),
                    ),
                    SwitchListTile(
                      title: const Text('Is Enabled'),
                      value: isEnabled,
                      onChanged: (v) => setDlgState(() => isEnabled = v),
                    ),
                  ],
                ),
              ),
            ),
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(ctx),
              child: const Text('Cancel'),
            ),
            FilledButton(
              onPressed: () async {
                if (!formKey.currentState!.validate()) return;
                final body = {
                  'societyId': socId,
                  'name': name.text.trim(),
                  'code': code.text.trim(),
                  if (floors.text.isNotEmpty) 'floors': int.tryParse(floors.text),
                  if (flats.text.isNotEmpty) 'flats': int.tryParse(flats.text),
                  'description': desc.text.trim(),
                  'isEnabled': isEnabled,
                };
                try {
                  final api = context.read<AuthProvider>().api;
                  if (existing == null) {
                    await api.post('/towers', body);
                  } else {
                    await api.patch('/towers/${existing['id']}', body);
                  }
                  if (ctx.mounted) Navigator.pop(ctx);
                  _load();
                } catch (e) {
                  if (ctx.mounted) {
                    ScaffoldMessenger.of(ctx)
                        .showSnackBar(SnackBar(content: Text(e.toString())));
                  }
                }
              },
              child: const Text('Save'),
            ),
          ],
        ),
      ),
    );
  }

  Future<void> _confirmDeleteTower(Map<String, dynamic> t) async {
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text('Delete ${t['name']}?'),
        content: Text(
          'This will deactivate and remove "${t['name']}". '
          'If it has active residents, flats, or devices, deletion will be blocked unless forced.',
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx, false),
            child: const Text('Cancel'),
          ),
          FilledButton(
            style: FilledButton.styleFrom(backgroundColor: Colors.red),
            onPressed: () => Navigator.pop(ctx, true),
            child: const Text('Delete'),
          ),
        ],
      ),
    );
    if (confirmed != true || !mounted) return;
    try {
      await context.read<AuthProvider>().api.delete('/towers/${t['id']}');
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text('Tower "${t['name']}" deleted')),
      );
      _load();
    } catch (e) {
      if (!mounted) return;
      final msg = e.toString();
      if (msg.contains('resident(s)') ||
          msg.contains('flat(s)') ||
          msg.contains('device(s)') ||
          msg.contains('409')) {
        final forceConfirmed = await showDialog<bool>(
          context: context,
          builder: (ctx) => AlertDialog(
            title: Text('Force delete ${t['name']}?'),
            content: Text(
              '$msg\n\nDo you still want to force-delete this tower?',
            ),
            actions: [
              TextButton(
                onPressed: () => Navigator.pop(ctx, false),
                child: const Text('Cancel'),
              ),
              FilledButton(
                style: FilledButton.styleFrom(backgroundColor: Colors.red),
                onPressed: () => Navigator.pop(ctx, true),
                child: const Text('Force Delete'),
              ),
            ],
          ),
        );
        if (forceConfirmed == true && mounted) {
          try {
            await context
                .read<AuthProvider>()
                .api
                .delete('/towers/${t['id']}?force=true');
            if (!mounted) return;
            ScaffoldMessenger.of(context).showSnackBar(
              SnackBar(content: Text('Tower "${t['name']}" force-deleted')),
            );
            _load();
            return;
          } catch (fe) {
            if (!mounted) return;
            ScaffoldMessenger.of(context).showSnackBar(
              SnackBar(content: Text('Cannot force-delete tower: $fe')),
            );
            return;
          }
        }
        return;
      }
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text('Cannot delete tower: $e')),
      );
    }
  }

  List<Map<String, dynamic>> get _filteredItems {
    final list = _items.map((e) => Map<String, dynamic>.from(e)).where((t) {
      if (_search.isNotEmpty) {
        final q = _search.toLowerCase();
        final name = (t['name'] ?? '').toString().toLowerCase();
        final code = (t['code'] ?? '').toString().toLowerCase();
        if (!name.contains(q) && !code.contains(q)) return false;
      }
      if (_statusFilter == 'Active' && t['isEnabled'] != true) return false;
      if (_statusFilter == 'Inactive' && t['isEnabled'] == true) return false;
      return true;
    }).toList();

    list.sort((a, b) {
      if (_sortBy == 'flats') {
        return ((b['flats'] ?? 0) as num).compareTo((a['flats'] ?? 0) as num);
      }
      if (_sortBy == 'residents') {
        return ((b['residentsCount'] ?? 0) as num)
            .compareTo((a['residentsCount'] ?? 0) as num);
      }
      return (a['name'] ?? '').toString().compareTo((b['name'] ?? '').toString());
    });
    return list;
  }

  Widget _summaryPill(String label, String value, IconData icon, Color color) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
      decoration: BoxDecoration(
        color: isDark ? const Color(0xFF1E293B) : Colors.white,
        borderRadius: BorderRadius.circular(10),
        border: Border.all(
          color: isDark ? Colors.white12 : const Color(0xFFE2E8F0),
        ),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Icon(icon, size: 18, color: color),
          const SizedBox(width: 8),
          Text(value,
              style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 15)),
          const SizedBox(width: 6),
          Text(label,
              style: TextStyle(fontSize: 12, color: Colors.grey.shade500)),
        ],
      ),
    );
  }

  Widget _buildTowerCard(Map<String, dynamic> t) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    const accent = Color(0xFF0D9488);
    final floors = (t['floors'] ?? 0) as num;
    final flats = (t['flats'] ?? t['flatsCount'] ?? 0) as num;
    final residents = (t['residentsCount'] ?? 0) as num;
    final devices = (t['devicesCount'] ?? 0) as num;
    final isEnabled = t['isEnabled'] == true;

    return Container(
      decoration: BoxDecoration(
        color: isDark ? const Color(0xFF1E293B) : Colors.white,
        borderRadius: BorderRadius.circular(14),
        border: Border.all(
          color: isDark ? Colors.white12 : const Color(0xFFE2E8F0),
        ),
        boxShadow: isDark
            ? null
            : [
                BoxShadow(
                  color: Colors.black.withValues(alpha: 0.03),
                  blurRadius: 10,
                  offset: const Offset(0, 4),
                ),
              ],
      ),
      padding: const EdgeInsets.all(18),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Container(
                width: 48,
                height: 48,
                decoration: BoxDecoration(
                  color: const Color(0xFF7C3AED).withValues(alpha: 0.12),
                  borderRadius: BorderRadius.circular(12),
                ),
                child: const Icon(Icons.apartment_rounded,
                    color: Color(0xFF7C3AED), size: 26),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      t['name'] ?? 'Tower',
                      style: const TextStyle(
                          fontSize: 16, fontWeight: FontWeight.bold),
                      overflow: TextOverflow.ellipsis,
                    ),
                    const SizedBox(height: 2),
                    Text(
                      t['code']?.toString().isNotEmpty == true
                          ? 'Code: ${t['code']}'
                          : 'Residential Tower',
                      style:
                          TextStyle(fontSize: 12, color: Colors.grey.shade500),
                    ),
                  ],
                ),
              ),
              StatusBadge.enabled(isEnabled),
            ],
          ),
          const SizedBox(height: 16),
          Row(
            children: [
              _miniStat('Floors', '$floors', Icons.layers_outlined),
              const SizedBox(width: 12),
              _miniStat('Flats', '$flats', Icons.door_front_door_outlined),
            ],
          ),
          const SizedBox(height: 10),
          Row(
            children: [
              _miniStat('Residents', '$residents', Icons.people_outline),
              const SizedBox(width: 12),
              _miniStat('Devices', '$devices', Icons.sensors_outlined),
            ],
          ),
          const Spacer(),
          const Divider(height: 20),
          Row(
            children: [
              Expanded(
                child: FilledButton.icon(
                  style: FilledButton.styleFrom(
                    backgroundColor: accent,
                    padding: const EdgeInsets.symmetric(vertical: 10),
                  ),
                  onPressed: () {
                    Navigator.of(context)
                        .push(
                          MaterialPageRoute(
                            builder: (_) => TowerDetailsScreen(tower: t),
                          ),
                        )
                        .then((_) => _load());
                  },
                  icon: const Icon(Icons.open_in_new, size: 15),
                  label: const Text('Manage Tower'),
                ),
              ),
              const SizedBox(width: 8),
              IconButton(
                icon: const Icon(Icons.edit_outlined, size: 20),
                onPressed: () => _openForm(t),
                tooltip: 'Edit Tower',
              ),
              IconButton(
                icon: const Icon(Icons.delete_outline,
                    size: 20, color: Colors.redAccent),
                onPressed: () => _confirmDeleteTower(t),
                tooltip: 'Delete Tower',
              ),
            ],
          ),
        ],
      ),
    );
  }

  Widget _miniStat(String label, String value, IconData icon) {
    return Expanded(
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
        decoration: BoxDecoration(
          color: Colors.grey.withValues(alpha: 0.06),
          borderRadius: BorderRadius.circular(8),
        ),
        child: Row(
          children: [
            Icon(icon, size: 15, color: Colors.grey.shade600),
            const SizedBox(width: 6),
            Text(value,
                style:
                    const TextStyle(fontWeight: FontWeight.bold, fontSize: 13)),
            const SizedBox(width: 4),
            Flexible(
              child: Text(label,
                  style: TextStyle(fontSize: 11, color: Colors.grey.shade600),
                  overflow: TextOverflow.ellipsis),
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildAddTowerCard() {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    return InkWell(
      borderRadius: BorderRadius.circular(14),
      onTap: _societies.isEmpty ? null : () => _openForm(),
      child: Container(
        decoration: BoxDecoration(
          borderRadius: BorderRadius.circular(14),
          border: Border.all(
            color: const Color(0xFF0D9488).withValues(alpha: 0.45),
            width: 1.5,
          ),
          color: isDark
              ? const Color(0xFF0D9488).withValues(alpha: 0.06)
              : const Color(0xFF0D9488).withValues(alpha: 0.03),
        ),
        padding: const EdgeInsets.all(20),
        child: Column(
          mainAxisAlignment: MainAxisAlignment.center,
          children: [
            Container(
              padding: const EdgeInsets.all(14),
              decoration: BoxDecoration(
                color: const Color(0xFF0D9488).withValues(alpha: 0.12),
                shape: BoxShape.circle,
              ),
              child: const Icon(Icons.add_business_rounded,
                  color: Color(0xFF0D9488), size: 28),
            ),
            const SizedBox(height: 12),
            const Text('Add New Tower',
                style: TextStyle(
                    fontSize: 15,
                    fontWeight: FontWeight.bold,
                    color: Color(0xFF0D9488))),
            const SizedBox(height: 4),
            Text(
              'Configure floors, flats & residents',
              textAlign: TextAlign.center,
              style: TextStyle(fontSize: 12, color: Colors.grey.shade600),
            ),
          ],
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final filtered = _filteredItems;
    final totalFlats = _items.fold<int>(
        0, (sum, t) => sum + ((t['flats'] ?? 0) as num).toInt());
    final totalResidents = _items.fold<int>(
        0, (sum, t) => sum + ((t['residentsCount'] ?? 0) as num).toInt());
    final totalDevices = _items.fold<int>(
        0, (sum, t) => sum + ((t['devicesCount'] ?? 0) as num).toInt());

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(24, 20, 24, 12),
          child: Row(
            children: [
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    const Text('Towers & Flats',
                        style: TextStyle(
                            fontSize: 22, fontWeight: FontWeight.bold)),
                    const SizedBox(height: 4),
                    Text(
                      'Manage residential towers, floor layouts, and occupancy',
                      style:
                          TextStyle(fontSize: 13, color: Colors.grey.shade600),
                    ),
                  ],
                ),
              ),
              FilledButton.icon(
                style: FilledButton.styleFrom(
                  backgroundColor: const Color(0xFF0D9488),
                  padding:
                      const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
                ),
                onPressed: _societies.isEmpty ? null : () => _openForm(),
                icon: const Icon(Icons.add, size: 18),
                label: const Text('Add Tower'),
              ),
            ],
          ),
        ),
        Padding(
          padding: const EdgeInsets.symmetric(horizontal: 24),
          child: Wrap(
            spacing: 12,
            runSpacing: 8,
            children: [
              _summaryPill('Towers', '${_items.length}', Icons.apartment,
                  const Color(0xFF7C3AED)),
              _summaryPill('Total Flats', '$totalFlats', Icons.door_front_door,
                  const Color(0xFF0D9488)),
              _summaryPill('Residents', '$totalResidents', Icons.people,
                  const Color(0xFF2563EB)),
              _summaryPill('Devices', '$totalDevices', Icons.sensors,
                  const Color(0xFF10B981)),
            ],
          ),
        ),
        Padding(
          padding: const EdgeInsets.fromLTRB(24, 16, 24, 12),
          child: Wrap(
            spacing: 12,
            runSpacing: 10,
            crossAxisAlignment: WrapCrossAlignment.center,
            children: [
               if (context.watch<AuthProvider>().activePortal != 'society_head') SizedBox(
                width: 240,
                child: TextField(
                  decoration: const InputDecoration(
                    hintText: 'Search towers...',
                    prefixIcon: Icon(Icons.search, size: 18),
                    isDense: true,
                    border: OutlineInputBorder(),
                  ),
                  onChanged: (v) => setState(() => _search = v),
                ),
              ),
              SizedBox(
                width: 220,
                child: DropdownButtonFormField<String>(
                  value: _selectedSocietyId,
                  decoration: const InputDecoration(
                    labelText: 'Society',
                    isDense: true,
                    border: OutlineInputBorder(),
                  ),
                  items: [
                    const DropdownMenuItem(
                        value: null, child: Text('All Societies')),
                    ..._societies.map((s) => DropdownMenuItem<String>(
                          value: s['id'],
                          child: Text(s['name']),
                        )),
                  ],
                  onChanged: (v) {
                    _selectedSocietyId = v;
                    _load();
                  },
                ),
              ),
              SegmentedButton<String>(
                segments: const [
                  ButtonSegment(value: 'All', label: Text('All')),
                  ButtonSegment(value: 'Active', label: Text('Active')),
                  ButtonSegment(value: 'Inactive', label: Text('Inactive')),
                ],
                selected: {_statusFilter},
                onSelectionChanged: (s) =>
                    setState(() => _statusFilter = s.first),
              ),
              SizedBox(
                width: 170,
                child: DropdownButtonFormField<String>(
                  value: _sortBy,
                  decoration: const InputDecoration(
                    labelText: 'Sort by',
                    isDense: true,
                    border: OutlineInputBorder(),
                  ),
                  items: const [
                    DropdownMenuItem(value: 'name', child: Text('Name (A–Z)')),
                    DropdownMenuItem(value: 'flats', child: Text('Most Flats')),
                    DropdownMenuItem(
                        value: 'residents', child: Text('Most Residents')),
                  ],
                  onChanged: (v) => setState(() => _sortBy = v ?? 'name'),
                ),
              ),
            ],
          ),
        ),
        Expanded(
          child: _loading
              ? const Center(child: CircularProgressIndicator())
              : LayoutBuilder(
                  builder: (ctx, constraints) {
                    final cols = constraints.maxWidth > 1100
                        ? 3
                        : constraints.maxWidth > 700
                            ? 2
                            : 1;
                    return GridView.builder(
                      padding: const EdgeInsets.fromLTRB(24, 8, 24, 24),
                      gridDelegate: SliverGridDelegateWithFixedCrossAxisCount(
                        crossAxisCount: cols,
                        crossAxisSpacing: 16,
                        mainAxisSpacing: 16,
                        mainAxisExtent: 268,
                      ),
                      itemCount: filtered.length + 1,
                      itemBuilder: (ctx, i) {
                        if (i == filtered.length) {
                          return _buildAddTowerCard();
                        }
                        return _buildTowerCard(filtered[i]);
                      },
                    );
                  },
                ),
        ),
      ],
    );
  }
}
