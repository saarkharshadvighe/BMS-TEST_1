import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'package:saark_bms_frontend/features/auth/state/auth_provider.dart';
import 'package:saark_bms_frontend/features/society/presentation/widgets/society_workspace_kit.dart';
import 'package:saark_bms_frontend/features/society/presentation/widgets/society_workspace_shell.dart';

/// Normalised Society Head lifecycle derived from the existing head-status API.
enum HeadState { active, pendingReplace, pendingInvite, expired, unassigned }

HeadState headStateOf(Map? s) {
  final status = s?['status']?.toString();
  if (status == 'Active') {
    final r = s?['pendingReplacement'];
    return (r is Map && r['expired'] != true) ? HeadState.pendingReplace : HeadState.active;
  }
  if (status == 'Invitation pending') return HeadState.pendingInvite;
  if (status == 'Invitation expired') return HeadState.expired;
  return HeadState.unassigned;
}

/// Screen 4 — Society Head Appointment & Resident Approvals.
class SocietyHeadApprovalsScreen extends StatefulWidget {
  final String societyId;
  final Map<String, dynamic> society;
  final SocietyPermissions perms;
  const SocietyHeadApprovalsScreen({super.key, required this.societyId, required this.society, required this.perms});

  @override
  State<SocietyHeadApprovalsScreen> createState() => _SocietyHeadApprovalsScreenState();
}

class _SocietyHeadApprovalsScreenState extends State<SocietyHeadApprovalsScreen> {
  bool _loading = true;
  Map<String, dynamic>? _status;
  String? _statusError;
  List<Map<String, dynamic>>? _history;
  List<Map<String, dynamic>>? _pending;
  String _search = '';
  String _type = 'All';
  bool _busy = false;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() => _loading = true);
    final api = context.read<AuthProvider>().api;
    final id = widget.societyId;
    Map<String, dynamic>? status;
    String? statusError;
    List<Map<String, dynamic>>? history;
    List<Map<String, dynamic>>? pending;
    await Future.wait([
      () async { try { status = Map<String, dynamic>.from(await api.get('/societies/$id/head-status') as Map); } catch (e) { statusError = e.toString(); } }(),
      () async { try { history = (await api.get('/societies/$id/head-history') as List).map((e) => Map<String, dynamic>.from(e as Map)).toList(); } catch (_) {} }(),
      () async {
        if (!widget.perms.reviewMembership) return;
        try { pending = (await api.get('/residential/pending-approvals') as List).map((e) => Map<String, dynamic>.from(e as Map)).where((m) => m['societyId']?.toString() == id).toList(); } catch (_) {}
      }(),
    ]);
    if (!mounted) return;
    setState(() { _status = status; _statusError = statusError; _history = history; _pending = pending; _loading = false; });
  }

  Future<void> _run(Future<void> Function() action, String success) async {
    if (_busy) return;
    setState(() => _busy = true);
    try {
      await action();
      if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(success)));
    } catch (e) {
      if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('$e'), backgroundColor: SwColors.error));
    } finally {
      if (mounted) setState(() => _busy = false);
      await _load();
    }
  }

  Future<bool> _confirm(String title, String message, String action, {bool danger = false}) async =>
      await showDialog<bool>(
        context: context,
        builder: (ctx) => AlertDialog(
          title: Text(title),
          content: SizedBox(width: 420, child: Text(message)),
          actions: [
            TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Cancel')),
            FilledButton(style: FilledButton.styleFrom(backgroundColor: danger ? SwColors.error : SwColors.primary), onPressed: () => Navigator.pop(ctx, true), child: Text(action)),
          ],
        ),
      ) ==
      true;

  Future<void> _appointDialog({required bool replace}) async {
    final name = TextEditingController(), email = TextEditingController(), mobile = TextEditingController();
    final formKey = GlobalKey<FormState>();
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text(replace ? 'Replace Society Head' : 'Appoint Society Head'),
        content: SizedBox(
          width: 440,
          child: Form(
            key: formKey,
            child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text('Society: ${widget.society['name'] ?? ''}', style: const TextStyle(fontWeight: FontWeight.w600)),
              if (replace) const Padding(padding: EdgeInsets.only(top: 6), child: Text('The current Head stays active until the replacement activates their account.', style: SwText.secondary)),
              const SizedBox(height: 14),
              TextFormField(controller: name, decoration: const InputDecoration(labelText: 'Full name *', border: OutlineInputBorder()), validator: (v) => (v ?? '').trim().isEmpty ? 'Required' : null),
              const SizedBox(height: 10),
              TextFormField(controller: email, decoration: const InputDecoration(labelText: 'Personal login email *', border: OutlineInputBorder()), validator: (v) => RegExp(r'^[^@\s]+@[^@\s]+\.[^@\s]+$').hasMatch((v ?? '').trim()) ? null : 'Enter a valid email'),
              const SizedBox(height: 10),
              TextFormField(controller: mobile, decoration: const InputDecoration(labelText: 'Mobile number', border: OutlineInputBorder())),
            ]),
          ),
        ),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Cancel')),
          FilledButton(style: FilledButton.styleFrom(backgroundColor: SwColors.primary), onPressed: () { if (formKey.currentState!.validate()) Navigator.pop(ctx, true); }, child: const Text('Send Invitation')),
        ],
      ),
    );
    if (ok != true) return;
    await _run(() => context.read<AuthProvider>().api.post('/societies/${widget.societyId}/${replace ? 'replace-head' : 'appoint-head'}', {
          'fullName': name.text.trim(), 'email': email.text.trim(), if (mobile.text.trim().isNotEmpty) 'mobile': mobile.text.trim(),
        }), replace ? 'Replacement invitation sent' : 'Society Head invitation sent');
  }

  Future<void> _reject(Map<String, dynamic> m) async {
    final reason = TextEditingController();
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Reject membership request'),
        content: SizedBox(width: 420, child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text('${m['fullName'] ?? 'Applicant'} • ${m['towerName'] ?? ''} • Flat ${m['flatNumber'] ?? ''}'),
          const SizedBox(height: 12),
          TextField(controller: reason, maxLines: 3, decoration: const InputDecoration(labelText: 'Reason *', border: OutlineInputBorder())),
        ])),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Cancel')),
          FilledButton(style: FilledButton.styleFrom(backgroundColor: SwColors.error), onPressed: () { if (reason.text.trim().isNotEmpty) Navigator.pop(ctx, true); }, child: const Text('Reject')),
        ],
      ),
    );
    if (ok != true) return;
    await _run(() => context.read<AuthProvider>().api.post('/residential/approvals/${m['id']}/reject', {'reason': reason.text.trim()}), 'Membership rejected');
  }

  @override
  Widget build(BuildContext context) {
    return SingleChildScrollView(
      padding: const EdgeInsets.fromLTRB(24, 22, 24, 28),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
          const Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text('Head & Resident Approvals', style: SwText.pageTitle),
            SizedBox(height: 6),
            Text('Manage Society Head appointment continuity and review resident flat membership requests.', style: SwText.secondary),
          ])),
          SwOutlineButton(label: 'Refresh Status', icon: Icons.refresh, onPressed: _loading ? null : _load),
        ]),
        const SizedBox(height: 20),
        if (_loading) const SwLoading() else ...[
          _headPanel(),
          const SizedBox(height: 20),
          _membershipPanel(),
        ],
      ]),
    );
  }

  // ---------------------------------------------------------------- Head ---
  Widget _headPanel() {
    final s = _status;
    final state = headStateOf(s);
    final selfId = context.read<AuthProvider>().user?['id']?.toString();
    final isSelf = s?['userId'] != null && s?['userId']?.toString() == selfId;
    final activeRecord = _history?.where((h) => h['status'] == 'Active').firstOrNull;
    return SwPanel(
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        const SwPanelHeader(title: 'Society Head Appointment', subtitle: 'A replacement invitation keeps the current active Head in place until the invited administrator activates their account.'),
        const SizedBox(height: 14),
        _stateSegments(s == null ? null : state),
        const SizedBox(height: 16),
        const Divider(height: 1, color: SwColors.divider),
        const SizedBox(height: 16),
        if (s == null)
          SwMessage('Society Head status is unavailable: ${_statusError ?? 'unknown error'}', error: true, onRetry: _load)
        else ...[
          if (state == HeadState.active || state == HeadState.pendingReplace)
            _activeHead(s, activeRecord, canAct: !isSelf)
          else if (state == HeadState.pendingInvite || state == HeadState.expired)
            _invitationRow(s, expired: state == HeadState.expired)
          else
            _unassigned(),
          if (s['pendingReplacement'] is Map) ...[
            const SizedBox(height: 12),
            _replacementRow(Map<String, dynamic>.from(s['pendingReplacement'] as Map)),
          ],
        ],
        const SizedBox(height: 22),
        const Text('Appointment History', style: SwText.cardTitle),
        const SizedBox(height: 10),
        if (_history == null)
          SwMessage('Appointment history is unavailable.', error: true, onRetry: _load)
        else if (_history!.isEmpty)
          const SwMessage('No Society Head appointments have been recorded.', icon: Icons.history)
        else
          SwTable(
            columns: const ['Administrator', 'Email', 'Status', 'Effective Period', 'Updated By'],
            flex: const [3, 4, 2, 3, 3],
            rows: [
              for (final h in _history!)
                [
                  Text(h['fullName']?.toString() ?? '—', maxLines: 1, overflow: TextOverflow.ellipsis, style: SwText.bodyText.copyWith(fontWeight: FontWeight.w700)),
                  Text(h['email']?.toString() ?? '—', maxLines: 1, overflow: TextOverflow.ellipsis, style: SwText.secondary),
                  SwBadge.status(h['status']?.toString()),
                  Text('${swDate(h['appointedAt'])} – ${h['status'] == 'Active' ? 'Present' : swDate(h['revokedAt'])}', style: SwText.bodyText.copyWith(fontSize: 12.5)),
                  Text((h['revokedByName'] ?? h['appointedByName'])?.toString() ?? '—', maxLines: 1, overflow: TextOverflow.ellipsis, style: SwText.secondary),
                ],
            ],
          ),
      ]),
    );
  }

  Widget _stateSegments(HeadState? current) {
    const items = [(HeadState.active, 'Active'), (HeadState.pendingReplace, 'Pending Replace'), (HeadState.pendingInvite, 'Pending Invite'), (HeadState.expired, 'Expired'), (HeadState.unassigned, 'Unassigned')];
    return Container(
      padding: const EdgeInsets.all(3),
      decoration: BoxDecoration(color: SwColors.subtle, borderRadius: BorderRadius.circular(7), border: Border.all(color: SwColors.divider)),
      child: Wrap(spacing: 2, children: [
        for (final (state, label) in items)
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
            decoration: BoxDecoration(color: state == current ? SwColors.primary : Colors.transparent, borderRadius: BorderRadius.circular(5)),
            child: Text(label, style: TextStyle(fontFamily: SwText.body, fontSize: 12, fontWeight: state == current ? FontWeight.w700 : FontWeight.w600, color: state == current ? Colors.white : SwColors.textSecondary)),
          ),
      ]),
    );
  }

  Widget _avatar(String? name) => CircleAvatar(radius: 22, backgroundColor: SwColors.selectedBg, child: Text(swInitials(name), style: const TextStyle(fontFamily: SwText.heading, color: SwColors.primary, fontWeight: FontWeight.w700)));

  Widget _activeHead(Map<String, dynamic> s, Map<String, dynamic>? record, {required bool canAct}) {
    final p = widget.perms;
    final hasReplacement = s['pendingReplacement'] is Map && (s['pendingReplacement'] as Map)['expired'] != true;
    final assigned = record == null ? null : 'Assigned ${swDate(record['appointedAt'])}${record['appointedByName'] == null ? '' : ' by ${record['appointedByName']}'}';
    final scope = 'Scope: ${widget.society['name'] ?? 'Society'}${widget.society['societyCode'] == null ? '' : ' (${widget.society['societyCode']})'}${record?['invitationId'] != null ? ' • Activated via invitation' : ''}';
    return LayoutBuilder(builder: (context, c) {
      final info = Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
        _avatar(s['fullName']?.toString()),
        const SizedBox(width: 14),
        Flexible(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Wrap(spacing: 10, crossAxisAlignment: WrapCrossAlignment.center, children: [
            Text(s['fullName']?.toString() ?? '—', style: SwText.cardTitle.copyWith(fontSize: 16)),
            const SwBadge('Active Head', tone: SwTone.success),
          ]),
          const SizedBox(height: 4),
          Text([s['email']?.toString() ?? '—', if (assigned != null) assigned].join(' • '), style: SwText.secondary.copyWith(fontSize: 12.5)),
          const SizedBox(height: 2),
          Text(scope, style: SwText.secondary),
        ])),
      ]);
      final actions = Wrap(spacing: 8, runSpacing: 8, children: [
        if (p.replaceOrRevokeHead && canAct && !hasReplacement) SwPrimaryButton(label: 'Replace Head', icon: Icons.swap_horiz, onPressed: _busy ? null : () => _appointDialog(replace: true)),
        if (p.replaceOrRevokeHead && canAct)
          SwOutlineButton(label: 'Revoke Assignment', color: SwColors.error, onPressed: _busy ? null : () async {
            if (await _confirm('Revoke Society Head', 'Revoke ${s['fullName'] ?? 'this administrator'} as Society Head? Their Society workspace access ends immediately. The appointment history is preserved.', 'Revoke', danger: true)) {
              await _run(() => context.read<AuthProvider>().api.post('/societies/${widget.societyId}/revoke-head', {}), 'Society Head assignment revoked');
            }
          }),
      ]);
      if (c.maxWidth < 760) return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [info, const SizedBox(height: 12), actions]);
      return Row(crossAxisAlignment: CrossAxisAlignment.start, children: [Expanded(child: info), const SizedBox(width: 12), actions]);
    });
  }

  Widget _invitationActions(String? invitationId) => Wrap(spacing: 8, runSpacing: 8, children: [
        if (widget.perms.manageInvitations && invitationId != null) ...[
          SwOutlineButton(label: 'Resend Invitation', icon: Icons.forward_to_inbox_outlined, onPressed: _busy ? null : () => _run(() => context.read<AuthProvider>().api.post('/admin/invitations/$invitationId/resend', {}), 'Invitation resent')),
          SwOutlineButton(label: 'Revoke Invitation', color: SwColors.error, onPressed: _busy ? null : () async {
            if (await _confirm('Revoke invitation', 'Revoke this pending Society Head invitation? The activation link will stop working.', 'Revoke', danger: true)) {
              await _run(() => context.read<AuthProvider>().api.post('/admin/invitations/$invitationId/revoke', {}), 'Invitation revoked');
            }
          }),
        ],
      ]);

  Widget _invitationRow(Map<String, dynamic> s, {required bool expired}) => Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
        _avatar(s['email']?.toString()),
        const SizedBox(width: 14),
        Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Wrap(spacing: 10, crossAxisAlignment: WrapCrossAlignment.center, children: [
            Text(s['email']?.toString() ?? 'Invited administrator', style: SwText.cardTitle.copyWith(fontSize: 16)),
            SwBadge(expired ? 'Invitation expired' : 'Invitation pending', tone: expired ? SwTone.error : SwTone.warning),
          ]),
          const SizedBox(height: 4),
          Text('${expired ? 'Expired' : 'Expires'} ${swDate(s['expiresAt'])} • No active Head until the invitation is activated', style: SwText.secondary),
        ])),
        _invitationActions(s['invitationId']?.toString()),
        if (expired && widget.perms.appointHead) ...[const SizedBox(width: 8), SwPrimaryButton(label: 'Appoint Head', icon: Icons.person_add_alt_1, onPressed: _busy ? null : () => _appointDialog(replace: false))],
      ]);

  Widget _replacementRow(Map<String, dynamic> r) => Container(
        padding: const EdgeInsets.all(12),
        decoration: BoxDecoration(color: r['expired'] == true ? SwColors.errorBg : SwColors.warningBg, borderRadius: BorderRadius.circular(8)),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Row(children: [
          Icon(Icons.swap_horiz, size: 18, color: r['expired'] == true ? SwColors.error : SwColors.warning),
          const SizedBox(width: 10),
          Expanded(child: Text(
            r['expired'] == true
                ? 'Replacement invitation to ${r['email'] ?? '—'} expired ${swDate(r['expiresAt'])}. The current Head remains active.'
                : 'Replacement invitation pending for ${r['email'] ?? '—'} (expires ${swDate(r['expiresAt'])}). The current Head remains active until it is accepted.',
            style: SwText.bodyText.copyWith(fontSize: 12.5),
          )),
          ]),
          const SizedBox(height: 8),
          _invitationActions(r['invitationId']?.toString()),
        ]),
      );

  Widget _unassigned() => Row(children: [
        Expanded(child: SwMessage(widget.perms.appointHead ? 'No Society Head is appointed. Invite an administrator to manage this Society.' : 'No Society Head is appointed. Your role cannot appoint a Society Head.', icon: Icons.person_off_outlined)),
        if (widget.perms.appointHead) ...[const SizedBox(width: 12), SwPrimaryButton(label: 'Appoint Head', icon: Icons.person_add_alt_1, onPressed: _busy ? null : () => _appointDialog(replace: false))],
      ]);

  // ---------------------------------------------------------- Membership ---
  Widget _membershipPanel() {
    final all = _pending;
    final types = {...?all?.map((m) => m['residentType']?.toString() ?? '').where((t) => t.isNotEmpty)}.toList()..sort();
    final q = _search.toLowerCase();
    final rows = all?.where((m) {
      if (_type != 'All' && m['residentType'] != _type) return false;
      if (q.isEmpty) return true;
      return ['fullName', 'email', 'flatNumber', 'towerName'].any((k) => (m[k] ?? '').toString().toLowerCase().contains(q));
    }).toList();
    return SwPanel(
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        LayoutBuilder(builder: (context, c) {
          final title = Wrap(spacing: 10, crossAxisAlignment: WrapCrossAlignment.center, children: [
            const Text('Resident Membership Review', style: SwText.panelTitle),
            if (all != null) SwBadge('${all.length} Pending', tone: SwTone.warning),
          ]);
          final filters = Wrap(spacing: 10, runSpacing: 8, children: [
            SizedBox(
              width: 230, height: 40,
              child: TextField(
                onChanged: (v) => setState(() => _search = v),
                style: SwText.bodyText,
                decoration: InputDecoration(
                  hintText: 'Search name or flat…', hintStyle: SwText.secondary,
                  prefixIcon: const Icon(Icons.search, size: 18), isDense: true, contentPadding: const EdgeInsets.symmetric(vertical: 10),
                  enabledBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(6), borderSide: const BorderSide(color: SwColors.border)),
                  focusedBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(6), borderSide: const BorderSide(color: SwColors.primary)),
                ),
              ),
            ),
            Container(
              height: 40, padding: const EdgeInsets.symmetric(horizontal: 10),
              decoration: BoxDecoration(color: Colors.white, borderRadius: BorderRadius.circular(6), border: Border.all(color: SwColors.border)),
              child: DropdownButtonHideUnderline(
                child: DropdownButton<String>(
                  value: _type == 'All' || types.contains(_type) ? _type : 'All',
                  style: SwText.bodyText,
                  items: [const DropdownMenuItem(value: 'All', child: Text('All Resident Types')), for (final t in types) DropdownMenuItem(value: t, child: Text(t))],
                  onChanged: (v) => setState(() => _type = v ?? 'All'),
                ),
              ),
            ),
          ]);
          if (c.maxWidth < 760) return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [title, const SizedBox(height: 10), filters]);
          return Row(children: [Expanded(child: title), filters]);
        }),
        const SizedBox(height: 16),
        if (!widget.perms.reviewMembership)
          const SwMessage('Resident membership review is not available for your role.', icon: Icons.lock_outline)
        else if (all == null)
          SwMessage('Pending memberships are unavailable.', error: true, onRetry: _load)
        else if (all.isEmpty)
          const SwMessage('No email-verified membership requests are awaiting approval.', icon: Icons.how_to_reg_outlined)
        else if (rows!.isEmpty)
          const SwMessage('No requests match the current search or filter.')
        else
          SwTable(
            columns: const ['Applicant', 'Requested Flat', 'Resident Type', 'Email Verification', 'Submitted', 'Status', 'Decision'],
            flex: const [4, 3, 2, 2, 2, 2, 3],
            align: const [TextAlign.left, TextAlign.left, TextAlign.left, TextAlign.left, TextAlign.left, TextAlign.left, TextAlign.right],
            rows: [
              for (final m in rows)
                [
                  SwPersonCell(m['fullName']?.toString() ?? '—', detail: m['email']?.toString()),
                  SwPersonCell('Flat ${m['flatNumber'] ?? '—'}', detail: '${m['towerName'] ?? 'Tower'} • Floor ${m['floorNumber'] ?? '—'}'),
                  SwBadge(m['residentType']?.toString() ?? '—', tone: SwTone.info),
                  SwBadge(m['emailVerified'] == true ? 'Verified' : 'Unverified', tone: m['emailVerified'] == true ? SwTone.success : SwTone.warning),
                  Text(swDate(m['createdAt']), style: SwText.bodyText.copyWith(fontSize: 12.5)),
                  SwBadge.status(m['status']?.toString()),
                  Wrap(spacing: 6, children: [
                    FilledButton(
                      onPressed: _busy || m['emailVerified'] != true ? null : () async {
                        if (await _confirm('Approve membership', 'Approve ${m['fullName'] ?? 'this applicant'} as ${m['residentType'] ?? 'resident'} of ${m['towerName'] ?? ''} Flat ${m['flatNumber'] ?? ''}?', 'Approve')) {
                          await _run(() => context.read<AuthProvider>().api.post('/residential/approvals/${m['id']}/approve', {}), 'Membership approved');
                        }
                      },
                      style: FilledButton.styleFrom(backgroundColor: SwColors.primary, padding: const EdgeInsets.symmetric(horizontal: 12), minimumSize: const Size(0, 32), shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(6))),
                      child: const Text('Approve', style: TextStyle(fontSize: 12, fontWeight: FontWeight.w700)),
                    ),
                    OutlinedButton(
                      onPressed: _busy ? null : () => _reject(m),
                      style: OutlinedButton.styleFrom(foregroundColor: SwColors.error, side: const BorderSide(color: SwColors.error), padding: const EdgeInsets.symmetric(horizontal: 12), minimumSize: const Size(0, 32), shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(6))),
                      child: const Text('Reject', style: TextStyle(fontSize: 12, fontWeight: FontWeight.w700)),
                    ),
                  ]),
                ],
            ],
          ),
      ]),
    );
  }
}
