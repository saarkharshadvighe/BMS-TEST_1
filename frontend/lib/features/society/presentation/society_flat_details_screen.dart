import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'package:saark_bms_frontend/features/auth/state/auth_provider.dart';
import 'package:saark_bms_frontend/features/society/presentation/widgets/society_workspace_kit.dart';
import 'package:saark_bms_frontend/features/society/presentation/widgets/society_workspace_shell.dart';
import 'society_operations_centre_screen.dart' show swIsConnected, swIsOpenComplaint, swEquipmentIcon;
import 'society_towers_flats_screen.dart' show FlatState;
import 'package:saark_bms_frontend/features/residential/presentation/widgets/add_resident_direct_dialog.dart';
import 'package:saark_bms_frontend/features/society/presentation/widgets/society_code_copy.dart';

/// Screen 3 — Individual Flat Details inside the Society workspace.
class SocietyFlatDetailsScreen extends StatefulWidget {
  final String flatId;
  final Map<String, dynamic> society;
  final SocietyPermissions perms;
  final VoidCallback onBack;
  final ValueChanged<String> onNavigate;
  const SocietyFlatDetailsScreen({super.key, required this.flatId, required this.society, required this.perms, required this.onBack, required this.onNavigate});

  @override
  State<SocietyFlatDetailsScreen> createState() => _SocietyFlatDetailsScreenState();
}

class _SocietyFlatDetailsScreenState extends State<SocietyFlatDetailsScreen> {
  bool _loading = true;
  bool _busy = false;
  bool _pendingUnavailable = false;

  /// Approve a pending join request for this flat. With no requests, show the
  /// society code to share and (Society Head only) "Add resident directly".
  Future<void> _review() async {
    final code = widget.society['societyCode']?.toString();
    final isSocietyHead = context.read<AuthProvider>().workspace?['role']?.toString() == 'society_admin';
    final noRequests = !_pendingUnavailable && _pending.isEmpty;
    final selected = await showDialog<Object>(
      context: context, builder: (ctx) => AlertDialog(
        title: Text('Approve pending request · Flat ${_flat?['flatNumber'] ?? ''}'),
        scrollable: true,
        content: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
          if (_pendingUnavailable)
            const Text('Requests could not be loaded. Reopen this flat to retry.')
          else if (_pending.isEmpty) ...[
            Text(
              hasSocietyCode(code)
                  ? 'No one has requested this flat yet. Share the society code $code with the resident.'
                  : 'No one has requested this flat yet. Share the society code with the resident.',
              key: const ValueKey('flat-no-requests'),
            ),
            if (hasSocietyCode(code)) ...[
              const SizedBox(height: 12),
              SocietyCodeBadge(code: code),
            ],
          ] else
            for (final m in _pending)
              ListTile(title: Text(m['fullName'] ?? ''), subtitle: Text("${m['email']} - ${m['residentType']}"),
                onTap: m['emailVerified'] == true ? () => Navigator.pop(ctx, m) : null),
        ]),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx), child: const Text('Cancel')),
          if (noRequests && isSocietyHead)
            FilledButton.icon(
              key: const ValueKey('flat-add-direct'),
              icon: const Icon(Icons.person_add_alt_1, size: 16),
              label: const Text('Add resident directly'),
              onPressed: () => Navigator.pop(ctx, 'direct'),
            ),
        ],
      ));
    if (!mounted || selected == null) return;
    if (selected == 'direct') {
      final added = await showAddResidentDirectDialog(context,
          societyId: widget.society['id'].toString(), societyName: widget.society['name']?.toString() ?? 'Society');
      if (added && mounted) await _load();
      return;
    }
    if (selected is Map<String, dynamic>) await _changeMembership(selected, false);
  }

  Future<void> _changeMembership(Map<String,dynamic> member, bool revoke) async {
    if (_busy || member['id'] == null) return;
    final action = revoke ? 'Revoke' : 'Approve';
    final ok = await showDialog<bool>(context: context, builder: (ctx) => AlertDialog(
      title: Text('$action membership?'),
      content: Text("${member['fullName']} - Flat ${_flat?['flatNumber']}\n${member['email']}"),
      actions: [
        TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Cancel')),
        FilledButton(onPressed: () => Navigator.pop(ctx, true), child: Text(action)),
      ]));
    if (ok != true || !mounted || _busy) return;
    setState(() => _busy = true);
    try {
      final id = member['id'];
      await context.read<AuthProvider>().api.post(revoke
        ? '/residential/memberships/$id/revoke' : '/residential/approvals/$id/approve', {});
      if (mounted) await _load();
    } catch (e) {
      if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.toString())));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }
  String? _error;
  Map<String, dynamic>? _flat;
  List<Map<String, dynamic>>? _towerDevices;
  List<Map<String, dynamic>>? _complaints;
  List<Map<String, dynamic>>? _notices;
  List<Map<String, dynamic>> _pending = [];

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<List<Map<String, dynamic>>?> _list(String path) async {
    try {
      return (await context.read<AuthProvider>().api.get(path) as List).map((e) => Map<String, dynamic>.from(e as Map)).toList();
    } catch (_) {
      return null;
    }
  }

  Future<void> _load() async {
    setState(() { _loading = true; _error = null; });
    try {
      final flat = Map<String, dynamic>.from(await context.read<AuthProvider>().api.get('/flats/${widget.flatId}') as Map);
      final sid = Uri.encodeQueryComponent(widget.society['id'].toString());
      final results = await Future.wait([
        _list('/devices?towerId=${Uri.encodeQueryComponent(flat['towerId'].toString())}'),
        _list('/complaints?societyId=$sid'),
        _list('/notices?societyId=$sid'),
        widget.perms.viewPendingApprovals ? _list('/residential/pending-approvals') : Future.value(<Map<String, dynamic>>[]),
      ]);
      if (!mounted) return;
      setState(() {
        _flat = flat;
        _towerDevices = results[0];
        _complaints = results[1]?.where((c) => c['flatId']?.toString() == widget.flatId).toList();
        _notices = results[2];
        _pendingUnavailable = results[3] == null;
        _pending = (results[3] ?? const []).where((m) => m['flatId']?.toString() == widget.flatId).toList();
        _loading = false;
      });
    } catch (e) {
      if (mounted) setState(() { _error = e.toString(); _loading = false; });
    }
  }

  @override
  Widget build(BuildContext context) {
    final f = _flat;
    final residents = ((f?['residents'] as List?) ?? const []).map((e) => Map<String, dynamic>.from(e as Map)).toList();
    final state = f == null ? null : FlatState.of({...f, 'residentsCount': residents.length, 'residentTypes': residents.map((r) => r['residentType']).toSet().toList()}, hasPending: _pending.isNotEmpty);
    final floor = f?['floorNumber'];
    final flatNo = f?['flatNumber']?.toString() ?? '';
    final towerName = f?['towerName']?.toString() ?? 'Tower';

    return Column(children: [
      // Contextual header (replaces the shell header while a flat is open).
      Container(
        height: 56,
        padding: const EdgeInsets.symmetric(horizontal: 22),
        decoration: const BoxDecoration(color: Colors.white, border: Border(bottom: BorderSide(color: SwColors.divider))),
        child: Row(children: [
          SwOutlineButton(label: 'Back to $towerName', icon: Icons.arrow_back, onPressed: widget.onBack),
          const SizedBox(width: 14),
          Expanded(
            child: Text.rich(
              TextSpan(children: [
                TextSpan(text: '${f?['societyName'] ?? widget.society['name'] ?? 'Society'} / $towerName / ${floor == null ? 'Floor' : 'Floor $floor'} / '),
                TextSpan(text: flatNo, style: SwText.monoText.copyWith(fontSize: 12, fontWeight: FontWeight.w600)),
              ]),
              maxLines: 1, overflow: TextOverflow.ellipsis, style: SwText.secondary.copyWith(fontSize: 12.5),
            ),
          ),
          if (state != null) SwBadge(state.label, tone: state.tone),
        ]),
      ),
      Expanded(
        child: _loading
            ? const SwLoading()
            : _error != null
                ? Padding(padding: const EdgeInsets.all(24), child: Column(children: [SwMessage('This flat could not be loaded: $_error', error: true, onRetry: _load)]))
                : SingleChildScrollView(
                    padding: const EdgeInsets.fromLTRB(24, 22, 24, 28),
                    child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                      Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                        Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                          Text('Flat $flatNo', style: SwText.pageTitle),
                          const SizedBox(height: 6),
                          Text('${floor == null ? '' : 'Floor $floor • '}$towerName • ${f?['societyName'] ?? widget.society['name'] ?? ''}', style: SwText.secondary),
                        ])),
                        if (widget.perms.reviewMembership)
                          SwPrimaryButton(label: 'Approve pending request', icon: Icons.how_to_reg_outlined, onPressed: _busy ? null : _review),
                      ]),
                      const SizedBox(height: 20),
                      _membershipsPanel(residents),
                      const SizedBox(height: 18),
                      LayoutBuilder(builder: (context, c) {
                        final a = _equipmentPanel(towerName, flatNo);
                        final b = _complaintsPanel(flatNo);
                        if (c.maxWidth < 810) return Column(children: [a, const SizedBox(height: 16), b]);
                        return IntrinsicHeight(child: Row(crossAxisAlignment: CrossAxisAlignment.stretch, children: [Expanded(child: a), const SizedBox(width: 18), Expanded(child: b)]));
                      }),
                    ]),
                  ),
      ),
    ]);
  }

  Widget _membershipsPanel(List<Map<String, dynamic>> residents) => SwPanel(
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text('Approved Resident Memberships (${residents.length})', style: SwText.panelTitle),
          const SizedBox(height: 14),
          if (residents.isEmpty)
            const SwMessage('No approved, email-verified memberships for this flat.', icon: Icons.person_off_outlined)
          else
            SwTable(
              columns: ['RESIDENT', 'ROLE', 'EMAIL VERIFICATION', 'APPROVED ON', if (widget.perms.reviewMembership) 'ACTIONS'],
              flex: [5, 2, 3, 2, if (widget.perms.reviewMembership) 2],
              rows: [
                for (final r in residents)
                  [
                    SwPersonCell(r['fullName']?.toString() ?? '—', detail: r['email']?.toString()),
                    SwBadge(r['residentType']?.toString() ?? '—', tone: SwTone.info),
                    SwBadge(r['emailVerified'] == true ? 'Verified' : 'Unverified', tone: r['emailVerified'] == true ? SwTone.success : SwTone.warning),
                    Text(swDate(r['approvedAt']), style: SwText.secondary.copyWith(color: SwColors.text)),
                    if (widget.perms.reviewMembership)
                      TextButton(onPressed: _busy || r['id'] == null || r['userId'] == context.read<AuthProvider>().user?['id']
                        ? null : () => _changeMembership(r, true),
                        child: const Text('Revoke', style: TextStyle(color: SwColors.error))),
                  ],
              ],
            ),
          if (_pending.isNotEmpty) ...[
            const SizedBox(height: 14),
            SwMessage('${_pending.length} membership request${_pending.length == 1 ? ' is' : 's are'} awaiting approval for this flat. They are not counted as residents until approved.', icon: Icons.hourglass_top_outlined),
          ],
        ]),
      );

  Widget _equipmentPanel(String towerName, String flatNo) {
    final all = _towerDevices;
    final own = ((_flat?['devices'] as List?) ?? const []).map((e) => Map<String, dynamic>.from(e as Map)).toList();
    final shared = all?.where((d) => d['flatId'] == null).toList();
    return SwPanel(
      padding: const EdgeInsets.fromLTRB(22, 20, 22, 16),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, mainAxisSize: MainAxisSize.min, children: [
        Row(children: [
          const Expanded(child: Text('Shared Tower Water Infrastructure', style: SwText.panelTitle)),
          SwBadge('Shared ($towerName)', outlined: true),
        ]),
        const SizedBox(height: 8),
        Text('These devices serve all flats in $towerName and are not exclusive to Flat $flatNo.', style: SwText.secondary),
        const SizedBox(height: 10),
        if (shared == null)
          SwMessage('Tower equipment is unavailable.', error: true, onRetry: _load)
        else if (shared.isEmpty)
          const SwMessage('No shared equipment is registered for this tower.', icon: Icons.sensors_off_outlined)
        else
          for (final d in shared) _deviceRow(d),
        if (own.isNotEmpty) ...[
          const SizedBox(height: 12),
          const Text('ASSIGNED TO THIS FLAT', style: SwText.label),
          const SizedBox(height: 4),
          for (final d in own) _deviceRow(d),
        ],
      ]),
    );
  }

  Widget _deviceRow(Map<String, dynamic> d) {
    final ident = [
      if ((d['macAddress'] ?? '').toString().isNotEmpty) d['macAddress'].toString() else d['deviceType']?.toString() ?? 'Type not recorded',
      if ((d['locationLabel'] ?? '').toString().isNotEmpty) d['locationLabel'].toString() else 'Location not recorded',
    ].join(' • ');
    final status = (d['connectionStatus'] ?? '').toString();
    return Container(
      padding: const EdgeInsets.symmetric(vertical: 10),
      decoration: const BoxDecoration(border: Border(top: BorderSide(color: SwColors.divider))),
      child: Row(children: [
        Icon(swEquipmentIcon(d), size: 16, color: SwColors.primary),
        const SizedBox(width: 10),
        Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text(d['name']?.toString() ?? 'Equipment', maxLines: 1, overflow: TextOverflow.ellipsis, style: SwText.bodyText.copyWith(fontWeight: FontWeight.w600)),
          const SizedBox(height: 2),
          Text(ident, maxLines: 1, overflow: TextOverflow.ellipsis, style: SwText.monoText.copyWith(fontSize: 11, color: SwColors.textSecondary)),
        ])),
        SwBadge(status.isEmpty ? 'Unknown' : status, tone: swIsConnected(d) ? SwTone.success : SwTone.neutral),
      ]),
    );
  }

  Widget _complaintsPanel(String flatNo) {
    final complaints = _complaints;
    final open = complaints?.where(swIsOpenComplaint).toList();
    final resolved = complaints?.where((c) => !swIsOpenComplaint(c)).toList()
      ?..sort((a, b) => (b['updatedAt'] ?? '').toString().compareTo((a['updatedAt'] ?? '').toString()));
    return SwPanel(
      padding: const EdgeInsets.fromLTRB(22, 20, 22, 16),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, mainAxisSize: MainAxisSize.min, children: [
        Row(children: [
          const Expanded(child: Text('Flat Complaints & Notices', style: SwText.panelTitle)),
          TextButton(onPressed: () => widget.onNavigate('complaints'), style: TextButton.styleFrom(foregroundColor: SwColors.primary), child: const Text('View All', style: TextStyle(fontFamily: SwText.body, fontWeight: FontWeight.w700, fontSize: 12.5))),
        ]),
        const SizedBox(height: 10),
        if (complaints == null)
          SwMessage('Complaints are unavailable.', error: true, onRetry: _load)
        else if (open!.isEmpty)
          Container(
            width: double.infinity,
            padding: const EdgeInsets.all(14),
            decoration: BoxDecoration(color: SwColors.subtle, borderRadius: BorderRadius.circular(8), border: Border.all(color: SwColors.divider)),
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text('No open complaints for Flat $flatNo.', style: SwText.bodyText.copyWith(fontWeight: FontWeight.w600)),
              if (resolved!.isNotEmpty) ...[
                const SizedBox(height: 4),
                Text('Last ${resolved.first['status']?.toString().toLowerCase() ?? 'closed'} ticket: ${resolved.first['category'] ?? 'Complaint'}${(resolved.first['description'] ?? '').toString().isEmpty ? '' : ' — ${resolved.first['description']}'} (${swDate(resolved.first['updatedAt'])}).', style: SwText.secondary),
              ],
            ]),
          )
        else
          for (final c in open.take(4))
            Container(
              padding: const EdgeInsets.symmetric(vertical: 9),
              decoration: const BoxDecoration(border: Border(top: BorderSide(color: SwColors.divider))),
              child: Row(children: [
                Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Text(c['category']?.toString() ?? 'Complaint', style: SwText.bodyText.copyWith(fontWeight: FontWeight.w600)),
                  Text('${c['description'] ?? ''} • ${swDate(c['createdAt'])}', maxLines: 1, overflow: TextOverflow.ellipsis, style: SwText.secondary.copyWith(fontSize: 11.5)),
                ])),
                SwBadge.status(c['status']?.toString()),
              ]),
            ),
        const SizedBox(height: 14),
        const Text('SOCIETY NOTICES', style: SwText.label),
        const SizedBox(height: 6),
        if (_notices == null)
          const SwMessage('Notices are unavailable.', error: true)
        else if (_notices!.isEmpty)
          const Text('No published notices for this Society.', style: SwText.secondary)
        else
          for (final n in _notices!.take(2))
            Padding(
              padding: const EdgeInsets.only(bottom: 6),
              child: Row(children: [
                const Icon(Icons.campaign_outlined, size: 15, color: SwColors.textSecondary),
                const SizedBox(width: 8),
                Expanded(child: Text(n['title']?.toString() ?? 'Notice', maxLines: 1, overflow: TextOverflow.ellipsis, style: SwText.bodyText)),
                Text(swDate(n['publishedAt'] ?? n['createdAt']), style: SwText.secondary),
              ]),
            ),
      ]),
    );
  }
}
