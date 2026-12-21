import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'package:saark_bms_frontend/features/auth/state/auth_provider.dart';
import 'package:saark_bms_frontend/shared/ui/business_dashboard_kit.dart';
import 'package:saark_bms_frontend/shared/ui/business_portfolio_kit.dart';
import 'package:saark_bms_frontend/features/hierarchy/presentation/widgets/organisation_shell.dart';
import 'organisation_form_screen.dart';
import 'package:saark_bms_frontend/features/users/presentation/administrator_invitation_screen.dart';
import 'package:saark_bms_frontend/features/hierarchy/presentation/widgets/business_lifecycle_actions.dart';
import 'package:saark_bms_frontend/features/hierarchy/presentation/widgets/add_business_page.dart';
import 'package:saark_bms_frontend/features/hierarchy/presentation/widgets/business_onboarding_dialog.dart';
import 'package:saark_bms_frontend/shared/ui/refetch_on_resume.dart';

class OrganisationsScreen extends StatefulWidget {
  final String? parentOrganisationId;
  final String? parentOrganisationName;
  final bool showSubOrganisations;
  const OrganisationsScreen({super.key, this.parentOrganisationId, this.parentOrganisationName, this.showSubOrganisations = false});

  @override
  State<OrganisationsScreen> createState() => _OrganisationsScreenState();
}

class _OrganisationsScreenState extends State<OrganisationsScreen> with RefetchOnResume {
  List<dynamic> _items = [];
  List<dynamic> _distributors = [];
  bool _loading = true;
  String? _selectedDistId;
  String _search = '';
  String _typeFilter = 'all';
  bool _gridView = true;

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  Future<void> refetch() => _load();

  /// The Distributor's own top-level directory: it adds Organisations only
  /// through Invite Administrator (business + administrator together).
  bool get _distributorDirectory =>
      context.read<AuthProvider>().isDistributorOversight &&
      widget.parentOrganisationId == null &&
      !widget.showSubOrganisations;

  /// The Distributor viewing a business's own lists (Open workspace): view only.
  bool get _distributorViewOnly =>
      context.read<AuthProvider>().isDistributorOversight && !_distributorDirectory;

  Future<void> _inviteNewOrganisation() async {
    await showInviteAdministratorDialog(context, businessType: 'ORGANISATION');
    if (mounted) await _load(); // refresh on any close: the dialog may have created records
  }

  Future<void> _load() async {
    setState(() => _loading = true);
    try {
      final auth = context.read<AuthProvider>();
      final api = auth.api;
      final dists = await api.get('/distributors');
      final isPlatformAdmin = auth.isSuperAdmin;
      final q = widget.parentOrganisationId != null
          ? '?parentOrganisationId=${Uri.encodeQueryComponent(widget.parentOrganisationId!)}'
          : isPlatformAdmin && _selectedDistId != null
          ? '?distributorId=$_selectedDistId'
          : '';
      final orgs = await api.get('/organisations$q');
      if (!mounted) return;
      final orgList = List<dynamic>.from(orgs);
      setState(() {
        _distributors = List<dynamic>.from(dists);
        _items = widget.parentOrganisationId != null
            ? orgList
                .where((o) =>
                    o is Map &&
                    o['parentOrganisationId']?.toString() ==
                        widget.parentOrganisationId)
                .toList()
            : orgList;
      });
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  /// The signed-in Organisation admin's own Sub-organisations list: adding
  /// pushes the full-page Add flow (same as the Quick Action).
  bool get _ownSubOrganisationList {
    final ws = context.read<AuthProvider>().workspace;
    return ws?['role'] == 'organisation_admin' &&
        widget.parentOrganisationId != null &&
        ws?['organisationId']?.toString() == widget.parentOrganisationId;
  }

  Future<void> _add() async {
    if (_ownSubOrganisationList) {
      final created = await openAddBusinessPage(context, 'SUB_ORGANISATION');
      if (created && mounted) await _load();
      return;
    }
    // Distributor / Super Admin directories (and a parent viewing a child
    // workspace) keep the directory form with its parent choices.
    await _openForm();
  }

  /// Edit, and Add from the Distributor / Super Admin directories.
  Future<void> _openForm([Map<String, dynamic>? existing]) async {
    final auth = context.read<AuthProvider>();
    final isDistributorWorkspace = auth.activePortal == 'distributor';
    final activeDistributorId = auth.workspace?['distributorId']?.toString();
    final leadOrgs = _items
        .whereType<Map>()
        .where((o) => o['parentOrganisationId'] == null)
        .where((o) => _items.where((child) => child is Map && child['parentOrganisationId']?.toString() == o['id']?.toString()).length < 5)
        .toList();
    final parentId = existing?['parentOrganisationId']?.toString() ??
        widget.parentOrganisationId;
    final parent = parentId == null
        ? null
        : _items.whereType<Map>().cast<Map<String, dynamic>?>().firstWhere(
              (o) => o?['id']?.toString() == parentId,
              orElse: () => null,
            );
    final messenger = ScaffoldMessenger.maybeOf(context);
    final navigator = Navigator.of(context);
    final saved = await navigator.push<Object?>(
      MaterialPageRoute(
        builder: (_) => OrganisationFormScreen(
          existing: existing,
          distributors: _distributors,
          leadOrganisations: leadOrgs,
          lockedParentOrganisationId: existing == null ? parentId : null,
          lockedParentOrganisationName:
              parent?['name']?.toString() ?? widget.parentOrganisationName,
          defaultDistributorId: (isDistributorWorkspace ? activeDistributorId : null) ??
              existing?['distributorId']?.toString() ?? _selectedDistId,
          requireParentOrganisation:
              widget.showSubOrganisations || widget.parentOrganisationId != null,
        ),
      ),
    );
    if (saved == null || saved == false || !mounted) return;
    if (existing == null) showBusinessCreated(navigator, messenger, saved);
    await _load();
  }

  /// Only the Distributor workspace (and Super Admin) invites administrators.
  bool get _canInviteAdministrators {
    final auth = context.read<AuthProvider>();
    return auth.isSuperAdmin || auth.workspace?['role'] == 'distributor_admin';
  }

  @override
  Widget build(BuildContext context) {
    final auth = context.watch<AuthProvider>();
    final isPlatformAdmin = auth.isSuperAdmin;
    final filtered = _items.where((raw) {
      final o = raw as Map<String, dynamic>;
      final name = (o['name'] ?? '').toString().toLowerCase();
      if (_search.isNotEmpty && !name.contains(_search.toLowerCase())) {
        return false;
      }
      final isSub = o['parentOrganisationId'] != null;
      if (_typeFilter == 'parent' && isSub) return false;
      if (_typeFilter == 'sub' && !isSub) return false;
      return true;
    }).toList();

    final parentCount =
        _items.where((o) => o is Map && o['parentOrganisationId'] == null).length;
    final subCount = _items.length - parentCount;
    final canAdd = (auth.activePortal == 'organisation' &&
            auth.workspace?['organisationId'] == null &&
            widget.parentOrganisationId == null) ||
        (auth.activePortal == 'organisation' &&
            auth.workspace?['organisationId'] != null &&
            widget.showSubOrganisations) ||
        auth.activePortal == 'distributor' ||
        isPlatformAdmin;
    // Inside an Organisation workspace this page lists one type only.
    final subOnly = widget.showSubOrganisations || widget.parentOrganisationId != null;
    final parentHasCapacity = widget.parentOrganisationId == null ||
        _items.where((o) => o is Map && o['parentOrganisationId']?.toString() == widget.parentOrganisationId).length < 5;

    return Column(
      children: [
        Container(
          margin: const EdgeInsets.fromLTRB(16, 16, 16, 12),
          padding: const EdgeInsets.all(14),
          decoration: BoxDecoration(
            color: BmsColors.cardBg,
            borderRadius: BorderRadius.circular(8),
            border: Border.all(color: BmsColors.border),
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                children: [
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          subOnly ? 'Sub-organisations' : 'Business Portfolio Explorer — Organisations',
                          key: const ValueKey('directory-title'),
                          style: const TextStyle(
                            fontSize: 16,
                            fontWeight: FontWeight.w700,
                            color: BmsColors.primaryText,
                          ),
                        ),
                        const SizedBox(height: 2),
                        Text(
                          subOnly
                              ? '${_items.length} of 5 sub-organisations'
                              : 'Total: ${_items.length} • Organisations: $parentCount • Sub-organisations: $subCount',
                          key: const ValueKey('directory-count'),
                          style: const TextStyle(
                              fontSize: 12, color: BmsColors.secondaryText),
                        ),
                      ],
                    ),
                  ),
                  IconButton(
                    key: const ValueKey('directory-refresh'),
                    icon: const Icon(Icons.refresh),
                    tooltip: 'Refresh',
                    onPressed: _loading ? null : _load,
                  ),
                  IconButton(
                    icon: Icon(_gridView ? Icons.view_list : Icons.grid_view),
                    tooltip: _gridView ? 'List View' : 'Grid View',
                    onPressed: () => setState(() => _gridView = !_gridView),
                  ),
                  const SizedBox(width: 8),
                  if (_distributorDirectory)
                    FilledButton.icon(
                      key: const ValueKey('directory-invite-admin'),
                      onPressed: _inviteNewOrganisation,
                      style: FilledButton.styleFrom(
                        backgroundColor: BmsColors.activeTeal,
                        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(6)),
                      ),
                      icon: const Icon(Icons.mail_outline, size: 17),
                      label: const Text('Invite Administrator'),
                    )
                  else if (!_distributorViewOnly)
                  Tooltip(
                    message: parentHasCapacity ? '' : 'Maximum of 5 direct sub-organisations reached',
                    child: FilledButton.icon(
                    key: const ValueKey('directory-add'),
                    onPressed: canAdd && parentHasCapacity ? _add : null,
                    style: FilledButton.styleFrom(
                      backgroundColor: BmsColors.activeTeal,
                      shape: RoundedRectangleBorder(
                        borderRadius: BorderRadius.circular(6),
                      ),
                    ),
                    icon: const Icon(Icons.add, size: 17),
                    label: Text(widget.parentOrganisationId != null ||
                            auth.activePortal == 'organisation'
                        ? 'Add Sub-organisation'
                        : 'Add Organisation'),
                  )),
                ],
              ),
              const SizedBox(height: 10),
              Wrap(
                spacing: 8,
                runSpacing: 8,
                crossAxisAlignment: WrapCrossAlignment.center,
                children: [
                  SizedBox(
                    width: 240,
                    height: 34,
                    child: TextField(
                      onChanged: (v) => setState(() => _search = v),
                      decoration: InputDecoration(
                        hintText: subOnly ? 'Search sub-organisations...' : 'Search organisations...',
                        hintStyle: const TextStyle(fontSize: 12),
                        prefixIcon: const Icon(Icons.search, size: 16),
                        contentPadding:
                            const EdgeInsets.symmetric(horizontal: 10),
                        border: OutlineInputBorder(
                          borderRadius: BorderRadius.circular(6),
                          borderSide: const BorderSide(color: BmsColors.border),
                        ),
                      ),
                    ),
                  ),
                  if (!subOnly) ChoiceChip(
                    label: const Text('All', style: TextStyle(fontSize: 11.5)),
                    selected: _typeFilter == 'all',
                    onSelected: (_) => setState(() => _typeFilter = 'all'),
                  ),
                  if (!subOnly) ChoiceChip(
                    label: const Text('Organisations',
                        style: TextStyle(fontSize: 11.5)),
                    selected: _typeFilter == 'parent',
                    onSelected: (_) => setState(() => _typeFilter = 'parent'),
                  ),
                  if (!subOnly) ChoiceChip(
                    label: const Text('Sub-organisations',
                        style: TextStyle(fontSize: 11.5)),
                    selected: _typeFilter == 'sub',
                    onSelected: (_) => setState(() => _typeFilter = 'sub'),
                  ),
                  if (isPlatformAdmin && widget.parentOrganisationId == null)
                    SizedBox(
                      width: 210,
                      height: 34,
                      child: DropdownButtonFormField<String?>(
                        initialValue: _selectedDistId,
                        decoration: const InputDecoration(
                          contentPadding: EdgeInsets.symmetric(horizontal: 10),
                          border: OutlineInputBorder(),
                        ),
                        items: [
                          const DropdownMenuItem(
                              value: null, child: Text('All Distributors')),
                          ..._distributors.map((d) => DropdownMenuItem<String>(
                                value: d['id'],
                                child: Text(d['name']),
                              )),
                        ],
                        onChanged: (v) {
                          _selectedDistId = v;
                          _load();
                        },
                      ),
                    ),
                ],
              ),
            ],
          ),
        ),
        Expanded(
          child: _loading
              ? const Center(child: CircularProgressIndicator())
              : filtered.isEmpty
                  ? BmsHonestState(
                      icon: Icons.corporate_fare_outlined,
                      title: subOnly ? 'No Sub-organisations Yet' : 'No Organisations Found',
                      message: subOnly
                          ? 'Sub-organisations you add appear here (up to 5).'
                          : 'No organisations match your current filter.',
                    )
                  : LayoutBuilder(
                      builder: (ctx, constraints) {
                        final cols = !_gridView
                            ? 1
                            : (constraints.maxWidth >= 1100
                                ? 3
                                : (constraints.maxWidth >= 720 ? 2 : 1));
                        return GridView.builder(
                          padding: const EdgeInsets.fromLTRB(16, 0, 16, 16),
                          gridDelegate:
                              SliverGridDelegateWithFixedCrossAxisCount(
                            crossAxisCount: cols,
                            crossAxisSpacing: 12,
                            mainAxisSpacing: 12,
                            mainAxisExtent: _gridView ? 332 : 280,
                          ),
                          itemCount: filtered.length,
                          itemBuilder: (ctx, i) {
                            final o = Map<String, dynamic>.from(filtered[i]);
                            final id = o['id']?.toString() ?? '';
                            final isSub = o['parentOrganisationId'] != null;
                            final children = _items
                                .whereType<Map>()
                                .where((c) => c['parentOrganisationId'] == id)
                                .map((c) => Map<String, dynamic>.from(c))
                                .toList();
                            return BusinessPortfolioCard(
                              name: o['name']?.toString() ?? 'Organisation',
                              entityType:
                                  isSub ? 'Sub-organisation' : 'Organisation',
                              parentName: o['parentOrganisationName']?.toString() ??
                                  o['distributorName']?.toString(),
                              isEnabled: o['isEnabled'] == true,
                              // Only the Distributor (or Super Admin) invites administrators,
                              // and only lead businesses have a login.
                              showAdministrator: _canInviteAdministrators && !isSub,
                              adminStatus: o['adminStatus']?.toString(),
                              adminName: o['adminName']?.toString(),
                              adminEmail: o['adminEmail']?.toString(),
                              inviteeEmail: o['inviteeEmail']?.toString(),
                              sentAt: o['sentAt']?.toString(),
                              isChildEntity: isSub,
                              variant: i,
                              childCount: children.length,
                              societiesCount:
                                  (o['societiesCount'] as num?)?.toInt() ?? 0,
                              equipmentCount:
                                  (o['devicesCount'] as num?)?.toInt() ?? 0,
                              childrenList: children,
                              onOpenWorkspace: () => Navigator.of(context).push(
                                MaterialPageRoute(
                                  builder: (_) => OrganisationShell(
                                    organisationId: id,
                                    organisationName: o['name']?.toString(),
                                    parentName: o['parentOrganisationName']?.toString(),
                                    isSubOrganisation: isSub,
                                  ),
                                ),
                              ).then((_) => _load()),
                              // The Distributor edits only its own top-level Organisations.
                              onEdit: _distributorViewOnly || (_distributorDirectory && isSub) ? null : () => _openForm(o),
                              onToggleEnabled: !_distributorViewOnly && canManageBusiness(context.read<AuthProvider>(), BusinessKind.organisation, o)
                                  ? () async {
                                      if (await toggleBusinessEnabled(context, kind: BusinessKind.organisation, item: o)) await _load();
                                    }
                                  : null,
                              onRemove: !_distributorViewOnly && canManageBusiness(context.read<AuthProvider>(), BusinessKind.organisation, o)
                                  ? () async {
                                      if (await removeBusiness(context, kind: BusinessKind.organisation, item: o)) await _load();
                                    }
                                  : null,
                              onInvite: () => _invite(o),
                              onResend: o['latestInvitationId'] != null
                                  ? () => _resend(
                                        o['latestInvitationId'].toString(),
                                        o['inviteeEmail']?.toString() ?? '',
                                      )
                                  : null,
                              onOpenChild: (child) => Navigator.of(context).push(
                                MaterialPageRoute(
                                  builder: (_) => OrganisationShell(
                                    organisationId: child['id']?.toString(),
                                    organisationName: child['name']?.toString(),
                                    parentName: o['name']?.toString(),
                                    isSubOrganisation: true,
                                  ),
                                ),
                              ),
                            );
                          },
                        );
                      },
                    ),
        ),
      ],
    );
  }

  Future<void> _resend(String invitationId, String email) async {
    try {
      final res = await context
          .read<AuthProvider>()
          .api
          .post('/admin/invitations/$invitationId/resend', {});
      if (!mounted) return;
      final sent = (res as Map)['emailSendStatus'] == 'sent';
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(sent
              ? 'Invitation sent to $email.'
              : ((res['mailError']?.toString()) ?? 'Failed to resend invitation.')),
        ),
      );
      _load();
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.toString())));
      }
    }
  }

  Future<void> _invite(Map<String, dynamic> org) async {
    final sent = await Navigator.of(context).push<bool>(MaterialPageRoute(builder: (_) => AdministratorInvitationScreen(
      workspaceName: org['name']?.toString() ?? 'Organisation',
      roleLabel: 'Organisation Administrator',
      endpoint: '/organisations/${org['id']}/invite-administrator',
    )));
    if (sent == true && mounted) ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('Invitation sent')));
  }
}
