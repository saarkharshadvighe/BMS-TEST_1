import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../providers/auth_provider.dart';
import '../widgets/directory_page_kit.dart';
import '../widgets/society_workspace_shell.dart';
import 'society_form_screen.dart';

class SocietiesScreen extends StatefulWidget {
  final String? builderId;
  final String? organisationId;
  final bool allowCreation;
  const SocietiesScreen({super.key, this.builderId, this.organisationId, this.allowCreation = true});

  @override
  State<SocietiesScreen> createState() => _SocietiesScreenState();
}

class _SocietiesScreenState extends State<SocietiesScreen> {
  List<dynamic> _items = [];
  List<dynamic> _orgs = [];
  List<dynamic> _builders = [];
  bool _loading = true;
  bool _loadFailed = false;
  int _request = 0;
  String? _selectedOrgId;
  final Map<String, dynamic> _headStatuses = {};
  String _search = '';
  String _headFilter = 'all';
  String _builderName(String? id) { for (final raw in _builders) { final b = Map<String, dynamic>.from(raw as Map); if (b['id']?.toString() == id) return b['name']?.toString() ?? 'Selected Builder'; } return 'Selected Builder'; }

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    if (!mounted) return;
    final request = ++_request;
    setState(() { _loading = true; _loadFailed = false; });
    try {
      final auth = context.read<AuthProvider>();
      final api = auth.api;
      final orgs = auth.activePortal == 'builder' ? <dynamic>[] : await api.get('/organisations');
      final builders = widget.builderId != null ? await api.get('/builders') : <dynamic>[];
      final q = widget.builderId != null
          ? '?builderId=${Uri.encodeQueryComponent(widget.builderId!)}'
          : _selectedOrgId != null
              ? '?organisationId=${Uri.encodeQueryComponent(_selectedOrgId!)}'
              : widget.organisationId != null
                  ? '?organisationId=${Uri.encodeQueryComponent(widget.organisationId!)}'
                  : '';
      final socs = await api.get('/societies$q');
      final societyRows = List<dynamic>.from(socs);
      final statusResults = await Future.wait(societyRows.map((s) async {
        try { return await api.get('/societies/${s['id']}/head-status'); } catch (_) { return null; }
      }));
      final distributorId = auth.activePortal == 'distributor'
          ? auth.workspace == null
              ? null
              : auth.workspace!['distributorId']?.toString()
          : null;
      if (!mounted || request != _request) return;
      setState(() {
        _orgs = List<dynamic>.from(orgs)
            .where((organisation) =>
                distributorId == null ||
                organisation['distributorId']?.toString() == distributorId)
            .toList();
        _builders = List<dynamic>.from(builders);
        _items = societyRows;
        _headStatuses
          ..clear()
          ..addEntries(List.generate(societyRows.length, (index) => MapEntry(societyRows[index]['id'].toString(), statusResults[index])));
      });
    } catch (_) {
      if (mounted && request == _request) _loadFailed = true;
    } finally {
      if (mounted && request == _request) setState(() => _loading = false);
    }
  }

  Future<void> _openForm([Map<String, dynamic>? existing]) async {
    final formKey = GlobalKey<FormState>();
    final auth = context.read<AuthProvider>();
    final distributorId = auth.activePortal == 'distributor'
        ? auth.workspace == null
            ? null
            : auth.workspace!['distributorId']?.toString()
        : null;
    final availableOrganisations = _orgs
        .where((organisation) =>
            distributorId == null ||
            organisation['distributorId']?.toString() == distributorId)
        .toList();
    String? orgId = existing?['organisationId'] ??
        _selectedOrgId ??
        (availableOrganisations.isNotEmpty
            ? availableOrganisations.first['id']
            : null);
    final builderId = existing?['builderId']?.toString() ?? widget.builderId;
    final name = TextEditingController(text: existing?['name'] ?? '');
    final address = TextEditingController(text: existing?['address'] ?? '');
    final city = TextEditingController(text: existing?['city'] ?? '');
    final postal = TextEditingController(text: existing?['postalCode'] ?? '');
    final contact =
        TextEditingController(text: existing?['contactNumber'] ?? '');
    final email = TextEditingController(text: existing?['email'] ?? '');
    final head = TextEditingController(text: existing?['headName'] ?? '');
    bool isEnabled = existing?['isEnabled'] ?? true;

    await showDialog(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setDlgState) => AlertDialog(
          title: Text(existing == null ? 'Add Society' : 'Edit Society'),
          content: SizedBox(
            width: 480,
            child: SingleChildScrollView(
              child: Form(
                key: formKey,
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    if (builderId == null) DropdownButtonFormField<String>(
                      value: orgId,
                      decoration: const InputDecoration(
                          labelText: 'Parent Organisation *'),
                      items: availableOrganisations
                          .map((o) => DropdownMenuItem<String>(
                                value: o['id'],
                                child: Text(o['name']),
                              ))
                          .toList(),
                      onChanged: (v) => setDlgState(() => orgId = v),
                      validator: (v) => builderId == null && v == null ? 'Required' : null,
                    ),
                    if (builderId != null)
                      InputDecorator(decoration: const InputDecoration(labelText: 'Parent Builder'), child: Text(existing?['parentBuilderName']?.toString() ?? _builderName(builderId))),
                    const SizedBox(height: 10),
                    TextFormField(
                      controller: name,
                      decoration:
                          const InputDecoration(labelText: 'Society Name *'),
                      validator: (v) =>
                          (v == null || v.isEmpty) ? 'Required' : null,
                    ),
                    const SizedBox(height: 10),
                    TextFormField(
                      controller: address,
                      decoration: const InputDecoration(labelText: 'Address'),
                    ),
                    const SizedBox(height: 10),
                    Row(
                      children: [
                        Expanded(
                          child: TextFormField(
                            controller: city,
                            decoration:
                                const InputDecoration(labelText: 'City'),
                          ),
                        ),
                        const SizedBox(width: 10),
                        Expanded(
                          child: TextFormField(
                            controller: postal,
                            decoration:
                                const InputDecoration(labelText: 'Postal Code'),
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 10),
                    Row(
                      children: [
                        Expanded(
                          child: TextFormField(
                            controller: contact,
                            decoration: const InputDecoration(
                                labelText: 'Contact Number'),
                          ),
                        ),
                        const SizedBox(width: 10),
                        Expanded(
                          child: TextFormField(
                            controller: email,
                            decoration: const InputDecoration(
                                labelText: 'Society Email'),
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 10),
                    TextFormField(
                      controller: head,
                      decoration: const InputDecoration(
                          labelText: 'Society Head / Administrator'),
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
                final body = <String, dynamic>{
                  if (builderId != null) 'builderId': builderId,
                  if (builderId == null) 'organisationId': orgId,
                  'name': name.text.trim(),
                  'address': address.text.trim(),
                  'city': city.text.trim(),
                  'postalCode': postal.text.trim(),
                  'contactNumber': contact.text.trim(),
                  'email': email.text.trim(),
                  'headName': head.text.trim(),
                  'isEnabled': isEnabled,
                };
                try {
                  final api = context.read<AuthProvider>().api;
                  if (existing == null) {
                    await api.post('/societies', body);
                  } else {
                    await api.patch('/societies/${existing['id']}', body);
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

  Future<void> _openFullForm([Map<String, dynamic>? existing]) async {
    final auth = context.read<AuthProvider>();
    final lockedOrganisationId = widget.organisationId ?? existing?['organisationId']?.toString();
    final lockedOrganisationName = existing?['parentOrganisationName']?.toString() ??
        _orgs.whereType<Map>().cast<Map<String, dynamic>?>().firstWhere(
          (org) => org?['id']?.toString() == lockedOrganisationId,
          orElse: () => null,
        )?['name']?.toString();
    final saved = await Navigator.of(context).push<bool>(MaterialPageRoute(builder: (_) => SocietyFormScreen(
      existing: existing,
      organisations: _orgs,
      builderId: widget.builderId ?? existing?['builderId']?.toString(),
      builderName: existing?['parentBuilderName']?.toString() ?? _builderName(widget.builderId),
      lockedOrganisationId: lockedOrganisationId,
      lockedOrganisationName: lockedOrganisationName,
    )));
    if (saved == true && mounted) await _load();
    // Keep the authenticated workspace; the form only returns a success flag.
    assert(auth.isAuthenticated);
  }

  String _headState(Map<String, dynamic>? head) {
    final status = head?['status']?.toString();
    if (head == null) return 'unavailable';
    if (status == 'Active') return 'assigned';
    if (status == 'Invitation pending') return 'pending';
    if (status == 'Invitation expired') return 'expired';
    return 'none';
  }

  Map<String, dynamic>? _head(Map<String, dynamic> s) {
    final h = _headStatuses[s['id']?.toString()];
    return h is Map ? Map<String, dynamic>.from(h) : null;
  }

  Widget _headCell(Map<String, dynamic>? head) {
    switch (_headState(head)) {
      case 'assigned':
        final replacement = head!['pendingReplacement'] is Map;
        return Column(crossAxisAlignment: CrossAxisAlignment.start, mainAxisSize: MainAxisSize.min, children: [
          DpChip(head['fullName']?.toString() ?? head['email']?.toString() ?? 'Society Head'),
          if (replacement) const Padding(padding: EdgeInsets.only(top: 3), child: Text('Replacement invited', style: TextStyle(fontSize: 11, color: Color(0xFFB45309)))),
        ]);
      case 'pending':
        return const DpStatusPill('Invitation pending', tone: DpTone.info);
      case 'expired':
        return const DpStatusPill('Invitation expired', tone: DpTone.warning);
      case 'none':
        return const DpStatusPill('No head appointed', tone: DpTone.neutral);
      default:
        return const Text('Unavailable', style: TextStyle(fontSize: 12.5, color: DpColors.muted));
    }
  }

  @override
  Widget build(BuildContext context) {
    final rows = _items.map((e) => Map<String, dynamic>.from(e as Map)).toList();
    final states = {for (final s in rows) s['id']?.toString(): _headState(_head(s))};
    int count(String state) => states.values.where((v) => v == state).length;
    final q = _search.trim().toLowerCase();
    final visible = rows.where((s) {
      if (q.isNotEmpty && !'${s['name']} ${s['societyCode']} ${s['city']}'.toLowerCase().contains(q)) return false;
      if (_headFilter != 'all' && states[s['id']?.toString()] != _headFilter) return false;
      return true;
    }).toList();
    final total = rows.length;
    final canAdd = widget.allowCreation && (widget.builderId != null || widget.organisationId != null || _orgs.isNotEmpty);
    return DpPage(
      eyebrow: 'Properties',
      title: 'Societies',
      subtitle: 'Housing societies, their heads and installed devices',
      actions: [
        DpRefreshButton(onPressed: _loading ? null : _load),
        if (widget.allowCreation)
          DpPrimaryButton(label: 'Add Society', icon: Icons.add, onPressed: canAdd ? () => _openFullForm() : null, disabledReason: 'An Organisation or Builder is required first'),
      ],
      children: [
        DpSummaryRow(cards: [
          DpSummaryCard(label: 'Societies', value: _loadFailed ? null : total, color: DpColors.teal, progress: total == 0 ? 0 : 1),
          DpSummaryCard(label: 'Head assigned', value: _loadFailed ? null : count('assigned'), color: DpColors.green, progress: total == 0 ? 0 : count('assigned') / total),
          DpSummaryCard(label: 'Invitation expired', value: _loadFailed ? null : count('expired'), color: DpColors.amber, progress: total == 0 ? 0 : count('expired') / total),
        ]),
        const SizedBox(height: 18),
        DpFilterBar(
          search: DpSearchField(hint: 'Search societies, codes or cities', onChanged: (v) => setState(() => _search = v)),
          filters: [
            if (widget.builderId == null && widget.organisationId == null && _orgs.isNotEmpty)
              DpDropdown<String>(
                label: 'Organisation',
                value: _selectedOrgId,
                options: [const DpOption(null, 'All Organisations'), ..._orgs.map((o) => DpOption(o['id']?.toString(), o['name']?.toString() ?? 'Organisation'))],
                onChanged: (v) { _selectedOrgId = v; _load(); },
              ),
            DpFilterTabs(
              tabs: [
                DpTab('all', 'All', total),
                DpTab('assigned', 'Head assigned', count('assigned')),
                if (count('pending') > 0 || _headFilter == 'pending') DpTab('pending', 'Pending', count('pending')),
                DpTab('expired', 'Invitation expired', count('expired')),
                if (count('none') > 0 || _headFilter == 'none') DpTab('none', 'No head', count('none')),
              ],
              selected: _headFilter,
              onChanged: (v) => setState(() => _headFilter = v),
            ),
          ],
        ),
        const SizedBox(height: 18),
        if (_loading)
          const DpLoading()
        else if (_loadFailed)
          DpError(message: 'Could not load societies. Check your connection or sign in again.', onRetry: _load)
        else
          DpTableCard(
            title: 'Societies',
            shown: visible.length,
            total: total,
            minWidth: 1060,
            empty: DpEmpty(message: total == 0 ? 'No societies in this selection.' : 'No societies match the current filters.'),
            columns: const [
              DpColumn('Society', flex: 4),
              DpColumn('Society head', flex: 3),
              DpColumn('City', flex: 2),
              DpColumn('Towers', width: 64, align: TextAlign.right),
              DpColumn('Devices', width: 66, align: TextAlign.right),
              DpColumn('Status', width: 96),
              DpColumn('Actions', width: 356, align: TextAlign.right),
            ],
            rows: [
              for (final s in visible)
                [
                  DpEntityCell(
                    icon: Icons.apartment_outlined,
                    title: s['name']?.toString() ?? '—',
                    subtitle: s['societyCode']?.toString() ?? '—',
                    onTitleTap: () => _openWorkspace(s),
                  ),
                  _headCell(_head(s)),
                  Text(s['city']?.toString().isNotEmpty == true ? s['city'].toString() : '—', maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 13.5, color: DpColors.text)),
                  Text('${s['towersCount'] ?? 0}', style: const TextStyle(fontSize: 13.5, fontWeight: FontWeight.w600)),
                  Text('${s['devicesCount'] ?? 0}', style: const TextStyle(fontSize: 13.5, fontWeight: FontWeight.w600)),
                  DpStatusPill(s['isEnabled'] == true ? 'Enabled' : 'Disabled', tone: s['isEnabled'] == true ? DpTone.success : DpTone.neutral),
                  FittedBox(fit: BoxFit.scaleDown, alignment: Alignment.centerRight, child: Row(mainAxisSize: MainAxisSize.min, children: [
                    ..._headActions(s, _head(s)),
                    DpIconAction(key: ValueKey('open-workspace-${s['id']}'), icon: Icons.open_in_new, tooltip: 'Open Workspace', color: DpColors.teal, onPressed: () => _openWorkspace(s)),
                    PopupMenuButton<String>(
                      tooltip: 'More actions',
                      icon: const Icon(Icons.more_vert, size: 18, color: Color(0xFF4B5563)),
                      padding: EdgeInsets.zero,
                      onSelected: (v) {
                        if (v == 'history') _showHeadHistory(s);
                        if (v == 'edit') _openFullForm(s);
                        if (v == 'open') _openWorkspace(s);
                      },
                      itemBuilder: (_) => [
                        const PopupMenuItem(value: 'open', child: Text('Open Workspace')),
                        const PopupMenuItem(value: 'history', child: Text('Society Head history')),
                        if (widget.allowCreation) const PopupMenuItem(value: 'edit', child: Text('Edit society')),
                      ],
                    ),
                  ])),
                ],
            ],
          ),
      ],
    );
  }

  void _openSocietyDetails(Map<String, dynamic> s) {
    showDialog(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text(s['name'] ?? 'Society Details'),
        content: SizedBox(
          width: 440,
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text('Joining Code: ${s['societyCode'] ?? '-'}',
                  style: const TextStyle(fontWeight: FontWeight.bold)),
              Text('City: ${s['city'] ?? '-'}'),
              Text('Towers: ${s['towersCount'] ?? 0}'),
              Text('Devices: ${s['devicesCount'] ?? 0}'),
            ],
          ),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx),
            child: const Text('Close'),
          ),
          FilledButton.icon(
            style: FilledButton.styleFrom(
                backgroundColor: const Color(0xFF0D9488)),
            onPressed: () {
              Navigator.pop(ctx);
              _openAppointHeadDialog(s);
            },
            icon: const Icon(Icons.person_add_alt_1, size: 16),
            label: const Text('Appoint Society Head'),
          ),
        ],
      ),
    );
  }

  /// Society Head controls for one directory row. Visibility mirrors the backend
  /// @Roles contracts (SocietyPermissions); the backend remains authoritative and
  /// also rejects duplicate pending invitations.
  List<Widget> _headActions(Map<String, dynamic> s, Map<String, dynamic>? head) {
    final auth = context.read<AuthProvider>();
    final perms = SocietyPermissions(auth.workspace?['role']?.toString() ?? '');
    final status = head?['status']?.toString();
    final replacement = head?['pendingReplacement'] is Map ? Map<String, dynamic>.from(head!['pendingReplacement'] as Map) : null;
    final replacementLive = replacement != null && replacement['expired'] != true;
    final isSelf = head?['userId'] != null && head!['userId'].toString() == auth.user?['id']?.toString();
    final active = status == 'Active';
    final invitePending = status == 'Invitation pending';
    final inviteId = invitePending || status == 'Invitation expired' ? head!['invitationId']?.toString() : replacement?['invitationId']?.toString();

    final String? label;
    VoidCallback? onPressed;
    if (active) {
      label = !perms.replaceOrRevokeHead || isSelf ? null : replacementLive ? 'Replacement Pending' : 'Replace Head';
      if (!replacementLive) onPressed = () => _openAppointHeadDialog(s, replace: true);
    } else if (invitePending) {
      label = perms.appointHead || perms.manageInvitations ? 'Invitation Pending' : null; // duplicate appointment blocked
    } else if (head != null) {
      label = perms.appointHead ? 'Appoint Head' : null; // unassigned or invitation expired
      onPressed = () => _openAppointHeadDialog(s);
    } else {
      label = null; // status unavailable: do not offer an action that may duplicate an invitation
    }
    return [
      if (label != null)
        FilledButton.tonalIcon(
          onPressed: onPressed,
          style: dpRowButtonStyle(),
          icon: Icon(active ? Icons.swap_horiz : Icons.person_add_alt_1, size: 15),
          label: Text(label),
        ),
      if (perms.manageInvitations && inviteId != null && (invitePending || status == 'Invitation expired' || replacement != null)) ...[
        DpIconAction(tooltip: replacement != null && active ? 'Resend replacement invitation' : 'Resend Society Head invitation', icon: Icons.mail_outline, onPressed: () => _resendHeadInvitation(inviteId)),
        DpIconAction(tooltip: replacement != null && active ? 'Revoke replacement invitation' : 'Revoke Society Head invitation', icon: Icons.highlight_off, onPressed: () => _confirmThen('Revoke invitation', 'Revoke this pending Society Head invitation? Its activation link will stop working.', () => _revokeHeadInvitation(inviteId))),
      ],
      if (active && perms.replaceOrRevokeHead && !isSelf)
        DpIconAction(
          tooltip: 'Revoke Society Head',
          icon: Icons.person_remove_outlined,
          onPressed: () => _confirmThen('Revoke Society Head', 'Revoke ${head?['fullName'] ?? 'the current Society Head'}? Their Society workspace access ends immediately; appointment history is preserved.', () => _revokeHead(s)),
        ),
    ];
  }

  Future<void> _confirmThen(String title, String message, Future<void> Function() action) async {
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text(title),
        content: SizedBox(width: 420, child: Text(message)),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Cancel')),
          FilledButton(style: FilledButton.styleFrom(backgroundColor: const Color(0xFFBA1A1A)), onPressed: () => Navigator.pop(ctx, true), child: const Text('Revoke')),
        ],
      ),
    );
    if (ok == true) await action();
  }

  /// Opens the selected Society's redesigned workspace (Operations Centre,
  /// Towers & Flats, Flat Details, Head & Resident Approvals) and refreshes
  /// the directory afterwards so counts and Head status are current.
  Future<void> _openWorkspace(Map<String, dynamic> s) async {
    await Navigator.of(context).push(MaterialPageRoute(builder: (_) => SocietyWorkspaceShell(societyId: s['id'].toString())));
    if (mounted) await _load();
  }

  Future<void> _revokeHead(Map<String, dynamic> s) async {
    try {
      await context.read<AuthProvider>().api.post('/societies/${s['id']}/revoke-head', {});
      if (mounted) { await _load(); ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('Society Head revoked'))); }
    } catch (e) { if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('Failed: $e'))); }
  }

  Future<void> _resendHeadInvitation(String? id) async {
    if (id == null || id.isEmpty) return;
    try { await context.read<AuthProvider>().api.post('/admin/invitations/$id/resend', {}); await _load(); if (mounted) ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('Invitation resent'))); }
    catch (e) { if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('Could not resend invitation: $e'))); }
  }

  Future<void> _showHeadHistory(Map<String, dynamic> society) async {
    try {
      final result = await context.read<AuthProvider>().api.get('/societies/${society['id']}/head-history');
      if (!mounted) return;
      final entries = List<dynamic>.from(result as List);
      await showDialog<void>(context: context, builder: (ctx) => AlertDialog(title: Text('${society['name']} Head history'), content: SizedBox(width: 520, child: entries.isEmpty ? const Text('No appointment history.') : ListView(shrinkWrap: true, children: entries.map((raw) { final e = Map<String, dynamic>.from(raw); return ListTile(title: Text(e['fullName']?.toString() ?? '-'), subtitle: Text('${e['email'] ?? '-'} • ${e['status'] ?? '-'}'), trailing: Text(e['appointedAt']?.toString().split('T').first ?? '-')); }).toList())), actions: [TextButton(onPressed: () => Navigator.pop(ctx), child: const Text('Close'))]));
    } catch (e) { if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('Could not load history: $e'))); }
  }

  Future<void> _revokeHeadInvitation(String? id) async {
    if (id == null || id.isEmpty) return;
    try { await context.read<AuthProvider>().api.post('/admin/invitations/$id/revoke', {}); await _load(); if (mounted) ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('Invitation revoked'))); }
    catch (e) { if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('Could not revoke invitation: $e'))); }
  }

  void _openAppointHeadDialog(Map<String, dynamic> s, {bool replace = false}) {
    final nameCtrl = TextEditingController();
    final emailCtrl = TextEditingController();
    final mobileCtrl = TextEditingController();
    bool sending = false;

    showDialog(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setDlg) => AlertDialog(
          title: Text(replace ? 'Replace Society Head' : 'Appoint Society Head'),
          content: SizedBox(
            width: 440,
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text('Assigned Society: ${s['name']}',
                    style: const TextStyle(fontWeight: FontWeight.w600)),
                const Text('Assigned Role: Society Head',
                    style: TextStyle(color: Color(0xFF0D9488))),
                const SizedBox(height: 14),
                TextField(
                  controller: nameCtrl,
                  decoration: const InputDecoration(
                    labelText: 'Full Name *',
                    border: OutlineInputBorder(),
                  ),
                ),
                const SizedBox(height: 10),
                TextField(
                  controller: emailCtrl,
                  decoration: const InputDecoration(
                    labelText: 'Personal Login Email *',
                    border: OutlineInputBorder(),
                  ),
                ),
                const SizedBox(height: 10),
                TextField(
                  controller: mobileCtrl,
                  decoration: const InputDecoration(
                    labelText: 'Mobile Number',
                    border: OutlineInputBorder(),
                  ),
                ),
              ],
            ),
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(ctx),
              child: const Text('Cancel'),
            ),
            FilledButton(
              style: FilledButton.styleFrom(
                  backgroundColor: const Color(0xFF0D9488)),
              onPressed: sending
                  ? null
                  : () async {
                      setDlg(() => sending = true);
                      try {
                        final res = await context
                            .read<AuthProvider>()
                            .api
                            .post('/societies/${s['id']}/${replace ? 'replace-head' : 'appoint-head'}', {
                          'fullName': nameCtrl.text.trim(),
                          'email': emailCtrl.text.trim(),
                          'mobile': mobileCtrl.text.trim(),
                        });
                        if (ctx.mounted) Navigator.pop(ctx);
                        if (mounted) await _load(); // refresh Head status for the directory row
                        if (mounted) {
                          ScaffoldMessenger.of(context).showSnackBar(
                            SnackBar(
                              content: Text(
                                'Invitation sent (${(res as Map)['invitationStatus']}). Check Mailpit at http://127.0.0.1:8025',
                              ),
                            ),
                          );
                        }
                      } catch (e) {
                        setDlg(() => sending = false);
                        if (ctx.mounted) {
                          ScaffoldMessenger.of(ctx).showSnackBar(
                            SnackBar(
                                content: Text('Failed: $e'),
                                backgroundColor: Colors.red),
                          );
                        }
                      }
                    },
              child: Text(sending ? 'Sending...' : 'Send Invitation'),
            ),
          ],
        ),
      ),
    );
  }
}
