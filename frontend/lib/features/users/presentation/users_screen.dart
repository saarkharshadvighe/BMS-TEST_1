import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'package:saark_bms_frontend/features/auth/state/auth_provider.dart';
import 'package:saark_bms_frontend/shared/ui/directory_page_kit.dart';
import 'package:saark_bms_frontend/features/hierarchy/presentation/widgets/business_onboarding_dialog.dart';

/// Users & Role Assignments (redesign PDF page 7): a read-only identity and
/// role overview for the active workspace. Residents are excluded (as before)
/// and accounts are only ever created through secure invitation activation.
class UsersScreen extends StatefulWidget {
  const UsersScreen({super.key});

  @override
  State<UsersScreen> createState() => _UsersScreenState();
}

class _UsersScreenState extends State<UsersScreen> {
  List<Map<String, dynamic>> _users = [];
  final Map<String, String> _names = {}; // business / society id -> name
  bool _loading = true;
  String? _error;
  String _search = '';
  String _tab = 'all';

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    if (!mounted) return;
    setState(() { _loading = true; _error = null; });
    final api = context.read<AuthProvider>().api;
    Future<List<dynamic>> optional(String path) async { try { return List<dynamic>.from(await api.get(path)); } catch (_) { return const []; } }
    try {
      final data = await api.get('/users?excludeResidents=true');
      final lookups = await Future.wait([optional('/organisations'), optional('/builders'), optional('/societies')]);
      if (!mounted) return;
      setState(() {
        _users = List<dynamic>.from(data).whereType<Map>().map((e) => Map<String, dynamic>.from(e)).toList();
        _names.clear();
        for (final list in lookups) {
          for (final item in list.whereType<Map>()) {
            _names[item['id'].toString()] = item['name']?.toString() ?? '';
          }
        }
        _loading = false;
      });
    } catch (e) {
      if (mounted) setState(() { _error = 'Unable to load users. $e'; _loading = false; });
    }
  }

  List<Map<String, dynamic>> _assignments(Map<String, dynamic> u) =>
      ((u['assignments'] as List?) ?? const []).whereType<Map>().map((a) => Map<String, dynamic>.from(a)).where((a) => a['role'] != 'viewer').toList();

  /// admin | technician | staff | other, by the strongest assignment held.
  String _category(Map<String, dynamic> u) {
    final roles = _assignments(u).map((a) => a['role']?.toString() ?? '').toList();
    if (roles.any((r) => r.endsWith('_admin'))) return 'admin';
    if (roles.contains('technician')) return 'technician';
    if (roles.contains('staff')) return 'staff';
    return 'other';
  }

  String _primaryRole(Map<String, dynamic> u) {
    final roles = _assignments(u).map((a) => a['role']?.toString() ?? '').where((r) => r.isNotEmpty).toList();
    if (roles.isEmpty) return '—';
    final admin = roles.where((r) => r.endsWith('_admin'));
    final first = admin.isNotEmpty ? admin.first : roles.first;
    return roles.length > 1 ? '$first +${roles.length - 1}' : first;
  }

  String _scopeOf(Map<String, dynamic> a) {
    for (final (key, label) in [('societyId', 'Society'), ('builderId', 'Builder'), ('organisationId', 'Organisation'), ('distributorId', 'Distributor')]) {
      final id = a[key]?.toString();
      if (id != null && id.isNotEmpty) {
        final name = _names[id];
        return '$label: ${name == null || name.isEmpty ? dpShortId(id) : name}';
      }
    }
    return 'Workspace not recorded';
  }

  void _view(Map<String, dynamic> u) {
    final assignments = _assignments(u);
    dpShowDetails(context, title: u['fullName']?.toString() ?? 'User', subtitle: u['email']?.toString(), rows: [
      ('Account status', u['isEnabled'] == true ? 'Enabled' : 'Disabled'),
      ('Username', u['username']?.toString()),
      for (final a in assignments) (dpTitleCase(a['role']?.toString()), _scopeOf(a)),
      if (assignments.isEmpty) ('Assignments', 'No active role assignment'),
    ]);
  }

  (Color, Color) _avatar(String category) => switch (category) {
        'admin' => (DpColors.indigoSoft, DpColors.indigo),
        'technician' => (DpColors.tealSoft, DpColors.teal),
        _ => (const Color(0xFFF1F2F4), const Color(0xFF4B5563)),
      };

  DpTone _roleTone(String role) => role.endsWith('_admin') || role.contains('_admin ') ? DpTone.indigo : role.startsWith('technician') ? DpTone.success : DpTone.neutral;

  @override
  Widget build(BuildContext context) {
    final total = _users.length;
    int count(String c) => _users.where((u) => _category(u) == c).length;
    final q = _search.trim().toLowerCase();
    final visible = _users.where((u) {
      if (q.isNotEmpty && !'${u['fullName']} ${u['email']} ${u['username']}'.toLowerCase().contains(q)) return false;
      if (_tab != 'all' && _category(u) != _tab) return false;
      return true;
    }).toList();
    return DpPage(
      eyebrow: 'People & Access',
      title: 'Users & Role Assignments',
      subtitle: 'Everyone with access to this workspace and what they can do',
      actions: [
        DpRefreshButton(onPressed: _loading ? null : _load),
        // Only the Distributor (and Super Admin) invites administrators.
        if (canInviteAdministrators(context.watch<AuthProvider>()))
        DpPrimaryButton(
          key: const ValueKey('users-invite-administrator'),
          label: 'Invite Administrator',
          icon: Icons.mail_outline,
          onPressed: () async {
            await showInviteAdministratorDialog(context);
            if (mounted) _load(); // reload on any close: the dialog may have created records
          },
        ),
      ],
      children: [
        DpSummaryRow(cards: [
          DpSummaryCard(label: 'Users', value: _error == null ? total : null, color: DpColors.teal, progress: total == 0 ? 0 : 1),
          DpSummaryCard(label: 'Admins', value: _error == null ? count('admin') : null, color: DpColors.indigo, progress: total == 0 ? 0 : count('admin') / total),
          DpSummaryCard(label: 'Technicians', value: _error == null ? count('technician') : null, color: DpColors.sky, progress: total == 0 ? 0 : count('technician') / total),
          DpSummaryCard(label: 'Staff', value: _error == null ? count('staff') : null, color: DpColors.grey, progress: total == 0 ? 0 : count('staff') / total),
        ]),
        const SizedBox(height: 18),
        DpFilterBar(
          search: DpSearchField(hint: 'Search users or email', onChanged: (v) => setState(() => _search = v)),
          filters: [
            DpFilterTabs(
              tabs: [
                DpTab('all', 'All', total),
                DpTab('admin', 'Admins', count('admin')),
                DpTab('technician', 'Technicians', count('technician')),
                DpTab('staff', 'Staff', count('staff')),
                if (count('other') > 0 || _tab == 'other') DpTab('other', 'Other', count('other')),
              ],
              selected: _tab,
              onChanged: (v) => setState(() => _tab = v),
            ),
          ],
        ),
        const SizedBox(height: 18),
        if (_loading)
          const DpLoading()
        else if (_error != null)
          DpError(message: _error!, onRetry: _load)
        else
          DpTableCard(
            title: 'Administrators',
            shown: visible.length,
            total: total,
            minWidth: 680,
            empty: DpEmpty(message: total == 0 ? 'No users in this workspace.' : 'No users match the current filters.', icon: Icons.people_outline),
            onRowTap: [for (final u in visible) () => _view(u)],
            columns: const [
              DpColumn('User', flex: 5),
              DpColumn('Role', flex: 3),
              DpColumn('Status', flex: 2),
              DpColumn('View', width: 60, align: TextAlign.right),
            ],
            rows: [
              for (final u in visible)
                () {
                  final (bg, fg) = _avatar(_category(u));
                  final role = _primaryRole(u);
                  return <Widget>[
                    DpPersonCell(name: u['fullName']?.toString() ?? u['username']?.toString() ?? '—', subtitle: u['email']?.toString(), avatarBg: bg, avatarFg: fg),
                    DpChip(role, tone: _roleTone(role)),
                    DpStatusPill(u['isEnabled'] == true ? 'Enabled' : 'Disabled', tone: u['isEnabled'] == true ? DpTone.success : DpTone.neutral),
                    DpIconAction(icon: Icons.visibility_outlined, tooltip: 'View user', onPressed: () => _view(u)),
                  ];
                }(),
            ],
          ),
      ],
    );
  }
}
