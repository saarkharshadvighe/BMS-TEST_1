import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'package:saark_bms_frontend/features/auth/state/auth_provider.dart';
import 'package:saark_bms_frontend/shared/ui/directory_page_kit.dart';
import 'package:saark_bms_frontend/features/society/presentation/widgets/society_workspace_shell.dart';
import 'package:saark_bms_frontend/features/society/presentation/widgets/society_code_copy.dart';
import 'package:saark_bms_frontend/features/residential/presentation/widgets/add_resident_direct_dialog.dart';

class ResidentsScreen extends StatefulWidget {
  final String? societyId;
  const ResidentsScreen({super.key, this.societyId});

  @override
  State<ResidentsScreen> createState() => _ResidentsScreenState();
}

class _ResidentsScreenState extends State<ResidentsScreen> {
  bool _loading = true;
  List<dynamic> _residents = [];
  List<dynamic> _towers = [];
  List<dynamic> _pendingApprovals = [];
  String _search = '';
  String? _selectedTowerId;
  String _statusFilter = 'All';
  // Distributor-wide directory: optional Society filter (fixed when embedded in a Society).
  List<dynamic> _societies = [];
  String? _selectedSocietyId;
  String? get _societyId => widget.societyId ?? _selectedSocietyId;
  int? _residentCount; // distinct approved, email-verified residents (membership based)
  bool _failed = false;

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
      final societyId = _societyId;
      final results = await Future.wait([
        api.get('/users?${[
          if (societyId != null) 'societyId=${Uri.encodeQueryComponent(societyId)}',
          if (_selectedTowerId != null) 'towerId=${Uri.encodeQueryComponent(_selectedTowerId!)}',
        ].join('&')}'),
        api.get(societyId == null
            ? '/towers'
            : '/towers?societyId=${Uri.encodeQueryComponent(societyId)}'),
        societyId != null ? api.get('/residential/pending-approvals') : Future.value(<dynamic>[]),
        widget.societyId == null ? api.get('/societies') : Future.value(<dynamic>[]),
      ]);
      int? residentCount;
      try {
        final metrics = await api.get('/users/resident-count?${[
          if (societyId != null) 'societyId=${Uri.encodeQueryComponent(societyId)}',
          if (_selectedTowerId != null) 'towerId=${Uri.encodeQueryComponent(_selectedTowerId!)}',
        ].join('&')}');
        residentCount = (metrics is Map && metrics['count'] is num) ? (metrics['count'] as num).toInt() : null;
      } catch (_) {
        residentCount = null; // shown as unavailable, never as a false zero
      }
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
        // The endpoint returns every request in the caller's scope; keep only the selected Society's.
        _pendingApprovals = societyId != null
            ? List<dynamic>.from(results[2] as List<dynamic>).where((m) => m['societyId']?.toString() == societyId).toList()
            : [];
        if (widget.societyId == null) _societies = List<dynamic>.from(results[3] as List<dynamic>);
        _residentCount = residentCount;
        _failed = false;
        _loading = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() { _loading = false; _failed = true; });
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text('Failed to load residents: $e')),
      );
    }
  }

  Future<void> _reviewPendingApprovals() async {
    await showDialog<void>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text('Pending resident approvals (${_pendingApprovals.length})'),
        content: SizedBox(
          width: 520,
          child: _pendingApprovals.isEmpty
              ? const Text('No pending approvals.')
              : ListView(
                  shrinkWrap: true,
                  children: _pendingApprovals.map((raw) {
                    final item = Map<String, dynamic>.from(raw);
                    return ListTile(
                      title: Text(item['fullName']?.toString() ?? '-'),
                      subtitle: Text('${item['email'] ?? '-'} • ${item['towerName'] ?? '-'} • Flat ${item['flatNumber'] ?? '-'}'),
                      // The Distributor sees requests; the Society Head decides.
                      trailing: context.read<AuthProvider>().isDistributorOversight
                          ? const Text('View only', style: TextStyle(fontSize: 12, color: DpColors.muted))
                          : Wrap(children: [
                        IconButton(tooltip: 'Approve', icon: const Icon(Icons.check, color: Colors.green), onPressed: () async {
                          await context.read<AuthProvider>().api.post('/residential/approvals/${item['id']}/approve', {});
                          if (ctx.mounted) Navigator.pop(ctx);
                          await _load();
                        }),
                        IconButton(tooltip: 'Reject', icon: const Icon(Icons.close, color: Colors.red), onPressed: () async {
                          await context.read<AuthProvider>().api.post('/residential/approvals/${item['id']}/reject', {'reason': 'Rejected by Society Head'});
                          if (ctx.mounted) Navigator.pop(ctx);
                          await _load();
                        }),
                      ]),
                    );
                  }).toList(),
                ),
        ),
        actions: [TextButton(onPressed: () => Navigator.pop(ctx), child: const Text('Close'))],
      ),
    );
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

  String _towerName(Object? id) {
    for (final t in _towers) {
      if (t['id']?.toString() == id?.toString()) return t['name']?.toString() ?? 'Tower';
    }
    return 'Tower';
  }

  void _openProfile(Map<String, dynamic> r) {
    final residentAssignments = ((r['assignments'] as List?) ?? const [])
        .whereType<Map>()
        .where((a) => a['role'] == 'viewer' && (a['towerId'] != null || a['flatId'] != null))
        .toList();
    dpShowDetails(context, title: r['fullName']?.toString() ?? 'Resident', subtitle: r['email']?.toString(), rows: [
      ('Account status', r['isEnabled'] == true ? 'Enabled' : 'Disabled'),
      // Resident access is granted only after email verification and Society Head approval.
      ('Membership', residentAssignments.isEmpty ? 'No approved membership' : 'Approved (${residentAssignments.length} flat${residentAssignments.length == 1 ? '' : 's'})'),
      ('Email verification', residentAssignments.isEmpty ? 'Not confirmed' : 'Verified before approval'),
      ('Towers', residentAssignments.map((a) => _towerName(a['towerId'])).toSet().join(', ')),
      ('Mobile', r['contactNumber']?.toString()),
      ('Username', r['username']?.toString()),
    ]);
  }

  /// Residents are never created directly. The supported onboarding is the
  /// public join flow: Society code -> email verification -> Head approval.
  /// The popup lets the administrator pick the society and copy its code.
  Future<void> _addResident() async {
    final fixedSocietyId = widget.societyId;
    final options = <Map<String, dynamic>>[
      for (final soc in _societies)
        if (soc is Map && soc['id'] != null) Map<String, dynamic>.from(soc),
    ];
    final details = <String, Map<String, dynamic>>{for (final o in options) o['id'].toString(): o};
    Future<Map<String, dynamic>?> load(String id) async {
      final known = details[id];
      if (known != null && known['societyCode'] != null) return known;
      try {
        final soc = await context.read<AuthProvider>().api.get('/societies/$id');
        if (soc is Map) return details[id] = Map<String, dynamic>.from(soc);
      } catch (_) {}
      return known;
    }

    String? selectedId = fixedSocietyId ?? _societyId ?? (options.length == 1 ? options.first['id'].toString() : null);
    if (selectedId != null) await load(selectedId);
    if (!mounted) return;
    final isDistributor = context.read<AuthProvider>().isDistributorOversight;
    final isSocietyHead = context.read<AuthProvider>().activePortal == 'society_head';
    await showDialog<void>(
      context: context,
      builder: (ctx) => StatefulBuilder(builder: (ctx, setDialog) {
        final societyId = selectedId;
        final soc = societyId == null ? null : details[societyId];
        final name = soc?['name']?.toString();
        final code = soc?['societyCode']?.toString();
        return AlertDialog(
          title: Text(isDistributor ? 'Share the society code' : 'Add a resident'),
          content: SizedBox(
            width: 460,
            child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(isSocietyHead
                  ? 'Residents can join their flat themselves (you approve the request), or you can add them directly with a temporary password.'
                  : 'Residents join an existing flat themselves, so their identity and email are verified:'),
              const SizedBox(height: 10),
              const Text('1.  Open "Join a Society" on the sign-in page.\n2.  Enter the Society joining code, then choose tower and flat.\n3.  Verify the email address with the code sent by email.\n4.  The Society Head approves the request.', style: TextStyle(height: 1.5)),
              const SizedBox(height: 14),
              if (fixedSocietyId == null && options.isNotEmpty) ...[
                DropdownButtonFormField<String>(
                  key: const ValueKey('residents-add-society'),
                  initialValue: societyId,
                  isExpanded: true,
                  decoration: const InputDecoration(labelText: 'Society', border: OutlineInputBorder(), isDense: true),
                  items: [
                    for (final o in options)
                      DropdownMenuItem(value: o['id'].toString(), child: Text(o['name']?.toString() ?? 'Society', overflow: TextOverflow.ellipsis)),
                  ],
                  onChanged: (v) async {
                    if (v == null) return;
                    setDialog(() => selectedId = v);
                    await load(v);
                    if (ctx.mounted) setDialog(() {});
                  },
                ),
                const SizedBox(height: 12),
              ],
              if (societyId == null)
                Text(options.isEmpty ? 'No society is available in your scope yet.' : 'Pick a society to see its joining code.',
                    style: const TextStyle(color: DpColors.muted))
              else
                Container(
                  padding: const EdgeInsets.all(12),
                  decoration: BoxDecoration(color: DpColors.tealSoft, borderRadius: BorderRadius.circular(10)),
                  child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    Text(name ?? 'Selected Society', style: const TextStyle(fontWeight: FontWeight.w600)),
                    const SizedBox(height: 8),
                    if (hasSocietyCode(code))
                      SocietyCodeBadge(code: code, label: 'Joining code')
                    else
                      const Text('Code unavailable', style: TextStyle(color: DpColors.muted)),
                  ]),
                ),
            ]),
          ),
          actions: [
            TextButton(onPressed: () => Navigator.pop(ctx), child: const Text('Close')),
            if (societyId != null && isSocietyHead)
              FilledButton.icon(
                key: const ValueKey('residents-add-direct'),
                icon: const Icon(Icons.person_add_alt_1, size: 16),
                label: const Text('Add resident directly'),
                onPressed: () async {
                  Navigator.pop(ctx);
                  final added = await showAddResidentDirectDialog(context, societyId: societyId, societyName: name ?? 'Society');
                  if (added && mounted) _load();
                },
              ),
            if (societyId != null && isDistributor && widget.societyId == null)
              FilledButton(
                onPressed: () async {
                  Navigator.pop(ctx);
                  await Navigator.of(context).push(MaterialPageRoute(builder: (_) => SocietyWorkspaceShell(societyId: societyId, initialTab: 'residents')));
                  if (mounted) _load();
                },
                child: const Text('View requests'),
              ),
          ],
        );
      }),
    );
  }

  @override
  Widget build(BuildContext context) {
    final filtered = _filtered;
    final activeCount = _residents.where((r) => r['isEnabled'] == true).length;
    final listed = _residents.length;
    final towersCount = _towers.length;
    return DpPage(
      eyebrow: 'Properties',
      title: 'Residents Directory',
      subtitle: 'Manage society residents, tower assignments and account status',
      actions: [
        DpRefreshButton(onPressed: _loading ? null : _load),
        if (_societyId != null)
          OutlinedButton.icon(
            onPressed: _reviewPendingApprovals,
            style: OutlinedButton.styleFrom(minimumSize: const Size(0, 40), backgroundColor: Colors.white, side: const BorderSide(color: DpColors.border), shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10))),
            icon: const Icon(Icons.how_to_reg_outlined, size: 17),
            label: Text('Pending approvals (${_pendingApprovals.length})'),
          ),
        if (widget.societyId == null && _selectedSocietyId != null)
          OutlinedButton.icon(
            key: const ValueKey('residents-open-workspace'),
            style: OutlinedButton.styleFrom(minimumSize: const Size(0, 40), foregroundColor: DpColors.teal, backgroundColor: Colors.white, side: const BorderSide(color: DpColors.border), shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10))),
            onPressed: () async {
              await Navigator.of(context).push(MaterialPageRoute(builder: (_) => SocietyWorkspaceShell(societyId: _selectedSocietyId!, initialTab: 'residents')));
              if (mounted) _load();
            },
            icon: const Icon(Icons.open_in_new, size: 16),
            label: const Text('Open Society Workspace'),
          ),
        // The Distributor does not add residents: it can share a society's
        // joining code (same popup, no add or approve actions).
        DpPrimaryButton(
          key: const ValueKey('residents-add'),
          label: context.watch<AuthProvider>().isDistributorOversight ? 'Share society code' : 'Add Resident',
          icon: context.watch<AuthProvider>().isDistributorOversight ? Icons.qr_code_2_outlined : Icons.person_add_alt_1_outlined,
          onPressed: _loading ? null : _addResident,
        ),
      ],
      children: [
        DpSummaryRow(cards: [
          DpSummaryCard(label: 'Total residents', value: _failed ? null : _residentCount, color: DpColors.indigo, progress: (_residentCount ?? 0) > 0 ? 1 : 0),
          DpSummaryCard(label: 'Active', value: _failed ? null : activeCount, color: DpColors.green, progress: listed == 0 ? 0 : activeCount / listed),
          DpSummaryCard(label: 'Towers', value: _failed ? null : towersCount, color: DpColors.teal, progress: towersCount == 0 ? 0 : 1),
        ]),
        const SizedBox(height: 18),
        DpFilterBar(
          search: DpSearchField(hint: 'Search name, email or phone', onChanged: (v) => setState(() => _search = v)),
          filters: [
            if (widget.societyId == null)
              DpDropdown<String>(
                boxKey: const ValueKey('residents-society-filter'),
                label: 'Society',
                value: _selectedSocietyId,
                maxValueWidth: 150,
                options: [const DpOption(null, 'All Societies'), ..._societies.map((soc) => DpOption(soc['id']?.toString(), soc['name']?.toString() ?? 'Society'))],
                onChanged: (v) {
                  _selectedSocietyId = v;
                  _selectedTowerId = null; // towers belong to the selected Society
                  _load();
                },
              ),
            DpDropdown<String>(
              label: 'Tower',
              value: _selectedTowerId,
              maxValueWidth: 150,
              options: [
                const DpOption(null, 'All Towers'),
                // Tower names repeat across Societies; qualify them in the network-wide view.
                ..._towers.map((t) => DpOption(t['id']?.toString(), _societyId == null && t['societyName'] != null ? '${t['name']} · ${t['societyName']}' : '${t['name']}')),
              ],
              onChanged: (v) {
                _selectedTowerId = v;
                _load();
              },
            ),
            DpFilterTabs(
              tabs: [DpTab('All', 'All', listed), DpTab('Active', 'Active', activeCount), DpTab('Inactive', 'Inactive', listed - activeCount)],
              selected: _statusFilter,
              onChanged: (v) => setState(() => _statusFilter = v),
            ),
          ],
        ),
        const SizedBox(height: 18),
        if (_loading)
          const DpLoading()
        else if (_failed)
          DpError(message: 'Failed to load residents.', onRetry: _load)
        else
          DpTableCard(
            title: 'Residents',
            shown: filtered.length,
            total: listed,
            minWidth: 680,
            empty: DpEmpty(message: listed == 0 ? 'No approved residents in this selection.' : 'No residents match the current filters.'),
            onRowTap: [for (final r in filtered) () => _openProfile(r)],
            columns: const [
              DpColumn('Resident', flex: 5),
              DpColumn('Phone', flex: 3),
              DpColumn('Status', flex: 2),
              DpColumn('View', width: 60, align: TextAlign.right),
            ],
            rows: [
              for (final r in filtered)
                [
                  DpPersonCell(name: r['fullName']?.toString() ?? 'Resident', subtitle: r['email']?.toString()),
                  DpMono(r['contactNumber']?.toString().isNotEmpty == true ? r['contactNumber'].toString() : '—'),
                  DpStatusPill(r['isEnabled'] == true ? 'Enabled' : 'Disabled', tone: r['isEnabled'] == true ? DpTone.success : DpTone.neutral),
                  DpIconAction(icon: Icons.visibility_outlined, tooltip: 'View Profile', onPressed: () => _openProfile(r)),
                ],
            ],
          ),
      ],
    );
  }
}
