import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'package:saark_bms_frontend/features/auth/state/auth_provider.dart';
import 'package:saark_bms_frontend/shared/ui/directory_page_kit.dart';
import 'administrator_invitation_screen.dart';
import 'package:saark_bms_frontend/features/hierarchy/presentation/widgets/business_onboarding_dialog.dart';

/// Starts the existing full-page administrator invitation workflow after the
/// inviter picks an eligible role and the exact target business. Targets come
/// from the caller's own scoped /organisations and /builders lists, and the
/// backend invite endpoints re-check authority. Super Admin roles are never
/// offered.
Future<bool> startAdministratorInvitation(BuildContext context) async {
  final api = context.read<AuthProvider>().api;
  Future<List<Map<String, dynamic>>> optional(String path) async {
    try {
      return List<dynamic>.from(await api.get(path)).whereType<Map>().map((e) => Map<String, dynamic>.from(e)).toList();
    } catch (_) {
      return const [];
    }
  }

  final lists = await Future.wait([optional('/organisations'), optional('/builders')]);
  if (!context.mounted) return false;
  final targets = <(String, String, String, String)>[]; // (key, label, roleLabel, endpoint)
  for (final o in lists[0]) {
    final sub = o['parentOrganisationId'] != null;
    targets.add(('o-${o['id']}', '${o['name'] ?? 'Organisation'}', sub ? 'Sub-organisation Administrator' : 'Organisation Administrator', '/organisations/${o['id']}/invite-administrator'));
  }
  for (final b in lists[1]) {
    final sub = b['parentBuilderId'] != null;
    targets.add(('b-${b['id']}', '${b['name'] ?? 'Builder'}', sub ? 'Sub-builder Administrator' : 'Builder Administrator', '/builders/${b['id']}/invite-administrator'));
  }
  String? role;
  String? target;
  final roles = targets.map((t) => t.$3).toSet().toList();
  final chosen = await showDialog<(String, String, String, String)>(
    context: context,
    builder: (ctx) => StatefulBuilder(
      builder: (ctx, setDialog) {
        final eligible = targets.where((t) => t.$3 == role).toList();
        return AlertDialog(
          title: const Text('Invite Administrator'),
          content: SizedBox(
            width: 440,
            child: targets.isEmpty
                ? const Text('No Organisation or Builder in this workspace can receive an administrator invitation yet.')
                : Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
                    const Text('Choose the role and the exact business the new administrator will manage. They set their own password through a secure activation link.'),
                    const SizedBox(height: 14),
                    DropdownButtonFormField<String>(
                      key: const ValueKey('invite-role'),
                      isExpanded: true,
                      initialValue: role,
                      decoration: const InputDecoration(labelText: 'Role *', border: OutlineInputBorder()),
                      items: [for (final r in roles) DropdownMenuItem(value: r, child: Text(r))],
                      onChanged: (v) => setDialog(() { role = v; target = null; }),
                    ),
                    const SizedBox(height: 12),
                    DropdownButtonFormField<String>(
                      key: const ValueKey('invite-target'),
                      isExpanded: true,
                      initialValue: target,
                      decoration: const InputDecoration(labelText: 'Target workspace *', border: OutlineInputBorder()),
                      items: [for (final t in eligible) DropdownMenuItem(value: t.$1, child: Text(t.$2, overflow: TextOverflow.ellipsis))],
                      onChanged: role == null ? null : (v) => setDialog(() => target = v),
                    ),
                  ]),
          ),
          actions: [
            TextButton(onPressed: () => Navigator.pop(ctx), child: const Text('Cancel')),
            FilledButton(
              onPressed: target == null ? null : () => Navigator.pop(ctx, targets.firstWhere((t) => t.$1 == target)),
              child: const Text('Continue'),
            ),
          ],
        );
      },
    ),
  );
  if (chosen == null || !context.mounted) return false;
  final sent = await Navigator.of(context).push<bool>(MaterialPageRoute(
    builder: (_) => AdministratorInvitationScreen(workspaceName: chosen.$2, roleLabel: chosen.$3, endpoint: chosen.$4),
  ));
  if (sent == true && context.mounted) dpSnack(context, 'Invitation sent');
  return sent == true;
}

/// Administrator Invitations (redesign PDF page 8). Uses GET /admin/invitations
/// and the existing resend / revoke endpoints; tokens are never shown.
class InvitationsScreen extends StatefulWidget {
  final String? organisationId;
  final String? builderId;
  const InvitationsScreen({super.key, this.organisationId, this.builderId});
  @override
  State<InvitationsScreen> createState() => _InvitationsScreenState();
}

class _InvitationsScreenState extends State<InvitationsScreen> {
  List<Map<String, dynamic>> _items = [];
  bool _loading = true;
  String? _error;
  String _search = '';
  String _tab = 'all';
  final _busy = <String>{};

  static const _administratorRoles = {'distributor_admin', 'organisation_admin', 'builder_admin', 'subbuilder_admin'};

  @override
  void initState() { super.initState(); _load(); }

  Future<void> _load() async {
    if (!mounted) return;
    setState(() { _loading = true; _error = null; });
    try {
      final params = <String>[
        if (widget.organisationId != null) 'organisationId=${Uri.encodeQueryComponent(widget.organisationId!)}',
        if (widget.builderId != null) 'builderId=${Uri.encodeQueryComponent(widget.builderId!)}',
      ];
      final data = await context.read<AuthProvider>().api.get('/admin/invitations${params.isEmpty ? '' : '?${params.join('&')}'}');
      if (!mounted) return;
      setState(() {
        _items = List<dynamic>.from(data).whereType<Map>().map((e) => Map<String, dynamic>.from(e)).where((item) => _administratorRoles.contains(item['role']?.toString())).toList();
        _loading = false;
      });
    } catch (e) { if (mounted) setState(() { _error = 'Unable to load invitations. $e'; _loading = false; }); }
  }

  /// A stored "Pending" invitation past its expiry is shown as Expired.
  String _state(Map<String, dynamic> i) {
    final status = i['status']?.toString() ?? 'Pending';
    if (status == 'Pending') {
      final exp = DateTime.tryParse(i['expiresAt']?.toString() ?? '');
      if (exp != null && exp.isBefore(DateTime.now())) return 'Expired';
    }
    return status;
  }

  Future<void> _action(Map<String, dynamic> item, String action) async {
    if (action == 'revoke') {
      final ok = await dpConfirm(context, title: 'Revoke invitation', message: 'Revoke the invitation for ${item['email']}? Its activation link stops working immediately.', confirmLabel: 'Revoke', destructive: true);
      if (!ok || !mounted) return;
    }
    final id = item['id'].toString();
    setState(() => _busy.add(id));
    try {
      await context.read<AuthProvider>().api.post('/admin/invitations/$id/$action', {});
      if (mounted) dpSnack(context, action == 'resend' ? 'Invitation resent' : 'Invitation revoked');
      await _load();
    } catch (e) {
      if (mounted) dpSnack(context, e.toString(), error: true);
    } finally {
      if (mounted) setState(() => _busy.remove(id));
    }
  }

  void _view(Map<String, dynamic> i) {
    dpShowDetails(context, title: i['email']?.toString() ?? 'Invitation', subtitle: i['companyName']?.toString(), rows: [
      ('Role', dpTitleCase(i['role']?.toString())),
      ('Target workspace', i['companyName']?.toString()),
      ('Status', _state(i)),
      ('Sent', dpTimestamp(i['createdAt'])),
      ('Expires', dpTimestamp(i['expiresAt'])),
    ]);
  }

  (String, DpTone) _pill(String state) => switch (state) {
        'Accepted' => ('Accepted', DpTone.success),
        'Pending' => ('Pending', DpTone.warning),
        'Expired' => ('Expired', DpTone.danger),
        'Revoked' => ('Revoked', DpTone.neutral),
        _ => (state, DpTone.neutral),
      };

  @override
  Widget build(BuildContext context) {
    final total = _items.length;
    int count(String s) => _items.where((i) => _state(i) == s).length;
    final q = _search.trim().toLowerCase();
    final visible = _items.where((i) {
      if (q.isNotEmpty && !'${i['email']} ${i['companyName']} ${i['role']}'.toLowerCase().contains(q)) return false;
      if (_tab != 'all' && _state(i).toLowerCase() != _tab) return false;
      return true;
    }).toList();
    return DpPage(
      eyebrow: 'People & Access',
      title: 'Administrator Invitations',
      subtitle: 'Invitations sent to new administrators and their status',
      actions: [
        DpRefreshButton(onPressed: _loading ? null : _load),
        DpPrimaryButton(
          key: const ValueKey('invite-administrator'),
          label: 'Invite Administrator',
          icon: Icons.mail_outline,
          onPressed: () async {
            // Distributor: opens on "New business" (business + administrator).
            await showInviteAdministratorDialog(context);
            if (mounted) _load(); // reload on any close: the dialog may have created records
          },
        ),
      ],
      children: [
        DpSummaryRow(cards: [
          DpSummaryCard(label: 'Invitations', value: _error == null ? total : null, color: DpColors.teal, progress: total == 0 ? 0 : 1),
          DpSummaryCard(label: 'Accepted', value: _error == null ? count('Accepted') : null, color: DpColors.green, progress: total == 0 ? 0 : count('Accepted') / total),
          DpSummaryCard(label: 'Pending', value: _error == null ? count('Pending') : null, color: DpColors.amber, progress: total == 0 ? 0 : count('Pending') / total),
        ]),
        const SizedBox(height: 18),
        DpFilterBar(
          search: DpSearchField(hint: 'Search invitations', onChanged: (v) => setState(() => _search = v)),
          filters: [
            DpFilterTabs(
              tabs: [
                DpTab('all', 'All', total),
                DpTab('accepted', 'Accepted', count('Accepted')),
                DpTab('pending', 'Pending', count('Pending')),
                if (count('Expired') > 0 || _tab == 'expired') DpTab('expired', 'Expired', count('Expired')),
                if (count('Revoked') > 0 || _tab == 'revoked') DpTab('revoked', 'Revoked', count('Revoked')),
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
            title: 'Invitations',
            shown: visible.length,
            total: total,
            minWidth: 700,
            empty: DpEmpty(message: total == 0 ? 'No invitations in this workspace.' : 'No invitations match the current filters.', icon: Icons.mark_email_unread_outlined),
            columns: const [
              DpColumn('Invitee', flex: 5),
              DpColumn('Role', flex: 3),
              DpColumn('Status', flex: 2),
              DpColumn('View', width: 120, align: TextAlign.right),
            ],
            rows: [
              for (final i in visible)
                () {
                  final state = _state(i);
                  final (label, tone) = _pill(state);
                  final busy = _busy.contains(i['id'].toString());
                  return <Widget>[
                    DpPersonCell(name: i['email']?.toString() ?? '—', subtitle: i['companyName']?.toString(), avatarBg: DpColors.indigoSoft, avatarFg: DpColors.indigo),
                    DpChip(
                      switch (i['role']?.toString()) {
                        'organisation_admin' => 'Organisation administrator',
                        'builder_admin' => 'Builder administrator',
                        'subbuilder_admin' => 'Sub-builder administrator',
                        'distributor_admin' => 'Distributor administrator',
                        _ => 'Business administrator',
                      },
                      tone: DpTone.indigo,
                    ),
                    DpStatusPill(label, tone: tone),
                    Row(mainAxisSize: MainAxisSize.min, children: [
                      // Accepted and revoked invitations can never be resent.
                      if (state == 'Pending' || state == 'Expired') DpIconAction(icon: Icons.forward_to_inbox_outlined, tooltip: 'Resend', onPressed: busy ? null : () => _action(i, 'resend')),
                      if (state == 'Pending' || state == 'Expired') DpIconAction(icon: Icons.block, tooltip: 'Revoke', onPressed: busy ? null : () => _action(i, 'revoke')),
                      DpIconAction(icon: Icons.visibility_outlined, tooltip: 'View invitation', onPressed: () => _view(i)),
                    ]),
                  ];
                }(),
            ],
          ),
      ],
    );
  }
}
