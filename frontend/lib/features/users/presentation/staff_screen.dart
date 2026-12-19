import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'package:saark_bms_frontend/features/auth/state/auth_provider.dart';
import 'package:saark_bms_frontend/shared/ui/directory_page_kit.dart';

/// Staff & Technicians (redesign PDF page 9). Assignment records come from
/// GET /staff; user and Society names are resolved from the caller's own
/// scoped /users and /societies responses, with shortened IDs only as a
/// fallback. Assigning always needs one authorised Society context.
class StaffScreen extends StatefulWidget {
  final String? societyId;
  const StaffScreen({super.key, this.societyId});
  @override
  State<StaffScreen> createState() => _StaffScreenState();
}

class _StaffScreenState extends State<StaffScreen> {
  List<Map<String, dynamic>> _staff = [];
  List<dynamic> _societies = [];
  List<Map<String, dynamic>> _users = [];
  final Map<String, String> _societyNames = {};
  String? _selectedSociety;
  bool _loading = true;
  String? _error;
  String _search = '';
  String _tab = 'all';

  bool get _network => widget.societyId == null && context.read<AuthProvider>().activePortal == 'distributor';

  @override
  void initState() {
    super.initState();
    _selectedSociety = widget.societyId;
    _load();
  }

  Future<void> _load() async {
    if (!mounted) return;
    setState(() { _loading = true; _error = null; });
    final api = context.read<AuthProvider>().api;
    Future<List<dynamic>> optional(String path) async { try { return List<dynamic>.from(await api.get(path)); } catch (_) { return const []; } }
    try {
      if (widget.societyId == null && _societies.isEmpty) {
        _societies = await optional('/societies');
        // Non-distributor workspaces list staff per Society (backend requirement).
        if (!_network && _selectedSociety == null && _societies.isNotEmpty) _selectedSociety = _societies.first['id']?.toString();
      }
      final query = _selectedSociety == null ? '/staff' : '/staff?societyId=${Uri.encodeQueryComponent(_selectedSociety!)}';
      final staff = List<dynamic>.from(await api.get(query)).whereType<Map>().map((e) => Map<String, dynamic>.from(e)).toList();
      final users = await optional('/users?excludeResidents=true');
      if (widget.societyId != null && _societyNames[widget.societyId!] == null) {
        try {
          final soc = await api.get('/societies/${widget.societyId}');
          if (soc is Map) _societyNames[widget.societyId!] = soc['name']?.toString() ?? '';
        } catch (_) {}
      }
      if (!mounted) return;
      setState(() {
        _staff = staff;
        _users = users.whereType<Map>().map((e) => Map<String, dynamic>.from(e)).toList();
        for (final s in _societies.whereType<Map>()) {
          _societyNames[s['id'].toString()] = s['name']?.toString() ?? '';
        }
        _loading = false;
      });
    } catch (e) {
      if (mounted) setState(() { _error = 'Could not load staff assignments. $e'; _loading = false; });
    }
  }

  Map<String, dynamic>? _user(Object? id) => _users.where((u) => u['id']?.toString() == id?.toString()).firstOrNull;
  String _userName(Object? id) => _user(id)?['fullName']?.toString() ?? dpShortId(id);
  String _societyName(Object? id) {
    final n = _societyNames[id?.toString()];
    return n == null || n.isEmpty ? dpShortId(id) : n;
  }

  Future<void> _revoke(Map<String, dynamic> s) async {
    final ok = await dpConfirm(context, title: 'Revoke assignment', message: 'Remove ${_userName(s['userId'])} as ${dpTitleCase(s['role']?.toString())} for ${_societyName(s['societyId'])}? The assignment history is kept.', confirmLabel: 'Revoke', destructive: true);
    if (!ok || !mounted) return;
    try {
      await context.read<AuthProvider>().api.delete('/staff/${s['id']}');
      if (mounted) dpSnack(context, 'Assignment revoked');
      _load();
    } catch (e) {
      if (mounted) dpSnack(context, e.toString(), error: true);
    }
  }

  void _view(Map<String, dynamic> s) {
    final u = _user(s['userId']);
    dpShowDetails(context, title: _userName(s['userId']), subtitle: u?['email']?.toString(), rows: [
      ('Role', dpTitleCase(s['role']?.toString())),
      ('Responsibilities', s['responsibilities']?.toString() ?? 'None recorded'),
      ('Society', _societyName(s['societyId'])),
      ('Status', s['isEnabled'] == false ? 'Disabled' : 'Enabled'),
      ('Assigned', dpTimestamp(s['createdAt'])),
      ('Assigned by', s['createdBy']?.toString()),
    ]);
  }

  Future<void> _assign() async {
    final societyId = _selectedSociety;
    if (societyId == null) return;
    final responsibility = TextEditingController();
    final manualUser = TextEditingController();
    String role = 'technician';
    String? userId;
    // Activated operational accounts in scope; others can still be entered by ID.
    final candidates = _users.where((u) => ((u['assignments'] as List?) ?? const []).whereType<Map>().any((a) => a['role'] == 'staff' || a['role'] == 'technician')).toList();
    await showDialog(context: context, builder: (ctx) => StatefulBuilder(builder: (ctx, setDialog) => AlertDialog(
      title: const Text('Assign Staff / Technician'),
      content: SizedBox(width: 440, child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
        Text('Society: ${_societyName(societyId)}', style: const TextStyle(fontWeight: FontWeight.w600)),
        const SizedBox(height: 12),
        if (candidates.isNotEmpty)
          DropdownButtonFormField<String>(
            isExpanded: true,
            initialValue: userId,
            decoration: const InputDecoration(labelText: 'Activated user', border: OutlineInputBorder()),
            items: [for (final u in candidates) DropdownMenuItem(value: u['id'].toString(), child: Text('${u['fullName'] ?? '—'} · ${u['email'] ?? ''}', overflow: TextOverflow.ellipsis))],
            onChanged: (v) => setDialog(() => userId = v),
          ),
        if (candidates.isEmpty) TextField(controller: manualUser, decoration: const InputDecoration(labelText: 'Activated user ID *')),
        const SizedBox(height: 12),
        DropdownButtonFormField<String>(initialValue: role, decoration: const InputDecoration(labelText: 'Role', border: OutlineInputBorder()), items: const [DropdownMenuItem(value: 'staff', child: Text('Staff')), DropdownMenuItem(value: 'technician', child: Text('Technician'))], onChanged: (v) => setDialog(() => role = v ?? role)),
        const SizedBox(height: 12),
        TextField(controller: responsibility, decoration: const InputDecoration(labelText: 'Responsibilities', border: OutlineInputBorder())),
      ])),
      actions: [
        TextButton(onPressed: () => Navigator.pop(ctx), child: const Text('Cancel')),
        FilledButton(onPressed: () async {
          final target = userId ?? manualUser.text.trim();
          if (target.isEmpty) return;
          try {
            await context.read<AuthProvider>().api.post('/staff/assign', {'userId': target, 'societyId': societyId, 'role': role, 'responsibilities': responsibility.text.trim()});
            if (ctx.mounted) Navigator.pop(ctx);
            if (mounted) dpSnack(context, 'Assignment saved');
            _load();
          } catch (e) { if (ctx.mounted) ScaffoldMessenger.of(ctx).showSnackBar(SnackBar(content: Text(e.toString()))); }
        }, child: const Text('Assign')),
      ],
    )));
    responsibility.dispose();
    manualUser.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final total = _staff.length;
    int count(String role) => _staff.where((s) => s['role'] == role).length;
    final q = _search.trim().toLowerCase();
    final visible = _staff.where((s) {
      if (q.isNotEmpty && !'${_userName(s['userId'])} ${s['role']} ${s['responsibilities']} ${_societyName(s['societyId'])}'.toLowerCase().contains(q)) return false;
      if (_tab != 'all' && s['role'] != _tab) return false;
      return true;
    }).toList();
    return DpPage(
      eyebrow: 'People & Access',
      title: 'Staff & Technicians',
      subtitle: 'Role assignments for society staff and field technicians',
      actions: [
        DpRefreshButton(onPressed: _loading ? null : _load),
        DpPrimaryButton(key: const ValueKey('staff-assign'), label: 'Assign', icon: Icons.person_add_alt_1_outlined, onPressed: _selectedSociety == null || _loading ? null : _assign, disabledReason: 'Select a Society to assign staff to it'),
      ],
      children: [
        DpSummaryRow(cards: [
          DpSummaryCard(label: 'Assignments', value: _error == null ? total : null, color: DpColors.teal, progress: total == 0 ? 0 : 1),
          DpSummaryCard(label: 'Staff', value: _error == null ? count('staff') : null, color: DpColors.grey, progress: total == 0 ? 0 : count('staff') / total),
          DpSummaryCard(label: 'Technicians', value: _error == null ? count('technician') : null, color: DpColors.sky, progress: total == 0 ? 0 : count('technician') / total),
        ]),
        const SizedBox(height: 18),
        DpFilterBar(
          search: DpSearchField(hint: 'Search staff or role', onChanged: (v) => setState(() => _search = v)),
          filters: [
            if (widget.societyId == null && _societies.isNotEmpty)
              DpDropdown<String>(
                label: 'Society',
                value: _selectedSociety,
                maxValueWidth: 150,
                options: [if (_network) const DpOption(null, 'All Societies'), ..._societies.map((s) => DpOption(s['id']?.toString(), s['name']?.toString() ?? 'Society'))],
                onChanged: (v) { _selectedSociety = v; _load(); },
              ),
            DpFilterTabs(
              tabs: [DpTab('all', 'All', total), DpTab('staff', 'Staff', count('staff')), DpTab('technician', 'Technician', count('technician'))],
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
            title: 'Staff & Technicians',
            shown: visible.length,
            total: total,
            minWidth: 760,
            empty: DpEmpty(message: total == 0 ? 'No Staff or Technicians are assigned in this selection.' : 'No assignments match the current filters.', icon: Icons.badge_outlined),
            columns: const [
              DpColumn('Role', flex: 5),
              DpColumn('User', flex: 3),
              DpColumn('Society', flex: 3),
              DpColumn('Status', flex: 2),
              DpColumn('Actions', width: 84, align: TextAlign.right),
            ],
            rows: [
              for (final s in visible)
                [
                  Row(children: [
                    CircleAvatar(radius: 16, backgroundColor: s['role'] == 'technician' ? DpColors.tealSoft : const Color(0xFFF1F2F4), child: Text(s['role'] == 'technician' ? 'T' : 'S', style: TextStyle(fontSize: 11.5, fontWeight: FontWeight.w700, color: s['role'] == 'technician' ? DpColors.teal : const Color(0xFF4B5563)))),
                    const SizedBox(width: 12),
                    Flexible(child: Column(crossAxisAlignment: CrossAxisAlignment.start, mainAxisSize: MainAxisSize.min, children: [
                      Text(dpTitleCase(s['role']?.toString()), style: const TextStyle(fontSize: 13.5, fontWeight: FontWeight.w600, color: DpColors.text)),
                      Text(s['responsibilities']?.toString().isNotEmpty == true ? s['responsibilities'].toString() : 'No responsibilities recorded', maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 12, color: DpColors.muted)),
                    ])),
                  ]),
                  _user(s['userId']) != null
                      ? Text(_userName(s['userId']), maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 13.5, color: DpColors.text))
                      : DpMono(dpShortId(s['userId'])),
                  _societyNames[s['societyId']?.toString()]?.isNotEmpty == true
                      ? Text(_societyName(s['societyId']), maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 13.5, color: DpColors.text))
                      : DpMono(dpShortId(s['societyId'])),
                  DpStatusPill(s['isEnabled'] == false ? 'Disabled' : 'Enabled', tone: s['isEnabled'] == false ? DpTone.neutral : DpTone.success),
                  Row(mainAxisSize: MainAxisSize.min, children: [
                    DpIconAction(icon: Icons.visibility_outlined, tooltip: 'View assignment', onPressed: () => _view(s)),
                    DpIconAction(icon: Icons.person_remove_outlined, tooltip: 'Revoke assignment', onPressed: () => _revoke(s)),
                  ]),
                ],
            ],
          ),
      ],
    );
  }
}
