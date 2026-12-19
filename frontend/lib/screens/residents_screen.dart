import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../providers/auth_provider.dart';
import '../widgets/contextual_users_sheet.dart';
import '../widgets/status_badge.dart';
import '../widgets/user_assignment_helper.dart';

class ResidentsScreen extends StatefulWidget {
  const ResidentsScreen({super.key});

  @override
  State<ResidentsScreen> createState() => _ResidentsScreenState();
}

class _ResidentsScreenState extends State<ResidentsScreen> {
  bool _loading = true;
  List<dynamic> _residents = [];
  List<dynamic> _towers = [];
  String _search = '';
  String? _selectedTowerId;
  String _statusFilter = 'All';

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
        api.get('/users${_selectedTowerId != null ? '?towerId=$_selectedTowerId' : ''}'),
        api.get('/towers'),
      ]);
      if (!mounted) return;
      setState(() {
        _residents = (results[0] as List<dynamic>)
            .where((u) {
              final assignments =
                  (u['assignments'] as List<dynamic>?) ?? [];
              return assignments.any((a) =>
                  a['role'] == 'viewer' &&
                  (a['towerId'] != null || a['flatId'] != null));
            })
            .toList();
        _towers = results[1] as List<dynamic>;
        _loading = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() => _loading = false);
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text('Failed to load residents: $e')),
      );
    }
  }

  List<Map<String, dynamic>> get _filtered {
    return _residents.map((e) => Map<String, dynamic>.from(e)).where((r) {
      if (_search.isNotEmpty) {
        final q = _search.toLowerCase();
        final name = (r['fullName'] ?? '').toString().toLowerCase();
        final email = (r['email'] ?? '').toString().toLowerCase();
        final phone = (r['contactNumber'] ?? '').toString().toLowerCase();
        if (!name.contains(q) && !email.contains(q) && !phone.contains(q)) {
          return false;
        }
      }
      if (_statusFilter == 'Active' && r['isEnabled'] != true) return false;
      if (_statusFilter == 'Inactive' && r['isEnabled'] == true) return false;
      return true;
    }).toList();
  }

  void _openProfile(Map<String, dynamic> r) {
    showDialog(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Row(
          children: [
            CircleAvatar(
              backgroundColor: const Color(0xFF0D9488),
              child: Text(
                (r['fullName'] ?? 'R')[0].toUpperCase(),
                style: const TextStyle(color: Colors.white),
              ),
            ),
            const SizedBox(width: 12),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(r['fullName'] ?? 'Resident',
                      style: const TextStyle(fontSize: 16)),
                  Text(r['email'] ?? '',
                      style:
                          TextStyle(fontSize: 12, color: Colors.grey.shade500)),
                ],
              ),
            ),
          ],
        ),
        content: SizedBox(
          width: 400,
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              _infoRow('Username', r['username'] ?? '-'),
              _infoRow('Mobile', r['contactNumber'] ?? '-'),
              _infoRow('Status', r['isEnabled'] == true ? 'Active' : 'Inactive'),
            ],
          ),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx),
            child: const Text('Close'),
          ),
        ],
      ),
    );
  }

  Widget _infoRow(String k, String v) {
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 6),
      child: Row(
        children: [
          SizedBox(
              width: 100,
              child: Text(k,
                  style: TextStyle(
                      fontWeight: FontWeight.w600,
                      color: Colors.grey.shade600))),
          Expanded(child: Text(v)),
        ],
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final filtered = _filtered;
    final activeCount =
        _residents.where((r) => r['isEnabled'] == true).length;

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
                    const Text('Residents Directory',
                        style: TextStyle(
                            fontSize: 22, fontWeight: FontWeight.bold)),
                    const SizedBox(height: 4),
                    Text(
                      'Manage society residents, tower assignments, and account status',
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
                onPressed: _towers.isEmpty
                    ? null
                    : () async {
                        final t = _selectedTowerId != null
                            ? _towers.firstWhere(
                                (e) => e['id'] == _selectedTowerId,
                                orElse: () => _towers.first)
                            : _towers.first;
                        await showAddUserWithScopeDialog(
                          context,
                          scopeLabel: t['name'] ?? 'Tower',
                          towerId: t['id'],
                          societyId: t['societyId'],
                        );
                        _load();
                      },
                icon: const Icon(Icons.person_add, size: 18),
                label: const Text('Add Resident'),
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
              _pill('Total Residents', '${_residents.length}', Icons.people,
                  const Color(0xFF2563EB)),
              _pill('Active', '$activeCount', Icons.check_circle, Colors.green),
              _pill('Towers', '${_towers.length}', Icons.apartment,
                  const Color(0xFF7C3AED)),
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
              SizedBox(
                width: 260,
                child: TextField(
                  decoration: const InputDecoration(
                    hintText: 'Search name, email, or phone...',
                    prefixIcon: Icon(Icons.search, size: 18),
                    isDense: true,
                    border: OutlineInputBorder(),
                  ),
                  onChanged: (v) => setState(() => _search = v),
                ),
              ),
              SizedBox(
                width: 210,
                child: DropdownButtonFormField<String>(
                  value: _selectedTowerId,
                  decoration: const InputDecoration(
                    labelText: 'Tower',
                    isDense: true,
                    border: OutlineInputBorder(),
                  ),
                  items: [
                    const DropdownMenuItem(
                        value: null, child: Text('All Towers')),
                    ..._towers.map((t) => DropdownMenuItem<String>(
                          value: t['id'],
                          child: Text(t['name']),
                        )),
                  ],
                  onChanged: (v) {
                    _selectedTowerId = v;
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
            ],
          ),
        ),
        Expanded(
          child: _loading
              ? const Center(child: CircularProgressIndicator())
              : filtered.isEmpty
                  ? const Center(child: Text('No residents found.'))
                  : Container(
                      margin: const EdgeInsets.fromLTRB(24, 4, 24, 24),
                      decoration: BoxDecoration(
                        color: isDark ? const Color(0xFF1E293B) : Colors.white,
                        borderRadius: BorderRadius.circular(12),
                        border: Border.all(
                            color: isDark
                                ? Colors.white12
                                : const Color(0xFFE2E8F0)),
                      ),
                      child: ListView.separated(
                        itemCount: filtered.length,
                        separatorBuilder: (_, __) => const Divider(height: 1),
                        itemBuilder: (_, i) {
                          final r = filtered[i];
                          final assignmentLines = formatAllUserAssignments(r);
                          return ListTile(
                            onTap: () => _openProfile(r),
                            leading: CircleAvatar(
                              backgroundColor: const Color(0xFF0D9488)
                                  .withValues(alpha: 0.15),
                              child: Text(
                                (r['fullName'] ?? 'R')[0].toUpperCase(),
                                style: const TextStyle(
                                    color: Color(0xFF0D9488),
                                    fontWeight: FontWeight.bold),
                              ),
                            ),
                            title: Text(r['fullName'] ?? '',
                                style: const TextStyle(
                                    fontWeight: FontWeight.w600)),
                            subtitle: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(
                                    '${r['email'] ?? ''} • ${r['contactNumber'] ?? '-'}'),
                                if (assignmentLines.isNotEmpty)
                                  Text(
                                    assignmentLines.join(' | '),
                                    style: const TextStyle(
                                      fontSize: 12,
                                      color: Color(0xFF0D9488),
                                      fontWeight: FontWeight.w500,
                                    ),
                                  ),
                              ],
                            ),
                            isThreeLine: assignmentLines.isNotEmpty,
                            trailing: Row(
                              mainAxisSize: MainAxisSize.min,
                              children: [
                                StatusBadge.enabled(r['isEnabled'] == true),
                                const SizedBox(width: 4),
                                IconButton(
                                  icon: const Icon(Icons.lock_reset, size: 18),
                                  onPressed: () =>
                                      showResetUserPasswordDialog(context, r),
                                  tooltip: 'Reset Password',
                                ),
                                IconButton(
                                  icon: const Icon(Icons.delete_outline,
                                      size: 18, color: Colors.red),
                                  onPressed: () async {
                                    final deleted =
                                        await confirmAndDeleteUser(context, r);
                                    if (deleted) _load();
                                  },
                                  tooltip: 'Delete Resident',
                                ),
                                IconButton(
                                  icon: const Icon(Icons.visibility_outlined,
                                      size: 18),
                                  onPressed: () => _openProfile(r),
                                  tooltip: 'View Profile',
                                ),
                              ],
                            ),
                          );
                        },
                      ),
                    ),
        ),
      ],
    );
  }

  Widget _pill(String label, String value, IconData icon, Color color) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
      decoration: BoxDecoration(
        color: isDark ? const Color(0xFF1E293B) : Colors.white,
        borderRadius: BorderRadius.circular(10),
        border: Border.all(
            color: isDark ? Colors.white12 : const Color(0xFFE2E8F0)),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Icon(icon, size: 18, color: color),
          const SizedBox(width: 8),
          Text(value,
              style:
                  const TextStyle(fontWeight: FontWeight.bold, fontSize: 15)),
          const SizedBox(width: 6),
          Text(label,
              style: TextStyle(fontSize: 12, color: Colors.grey.shade500)),
        ],
      ),
    );
  }
}
