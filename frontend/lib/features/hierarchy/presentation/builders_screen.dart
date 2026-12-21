import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'package:saark_bms_frontend/features/auth/state/auth_provider.dart';
import 'package:saark_bms_frontend/features/hierarchy/presentation/widgets/builder_shell.dart';
import 'package:saark_bms_frontend/shared/ui/business_dashboard_kit.dart';
import 'package:saark_bms_frontend/shared/ui/business_portfolio_kit.dart';
import 'builder_form_screen.dart';
import 'package:saark_bms_frontend/features/hierarchy/presentation/widgets/business_onboarding_dialog.dart';
import 'package:saark_bms_frontend/features/hierarchy/presentation/widgets/business_lifecycle_actions.dart';
import 'package:saark_bms_frontend/features/hierarchy/presentation/widgets/add_business_page.dart';
import 'package:saark_bms_frontend/shared/ui/refetch_on_resume.dart';

class BuildersScreen extends StatefulWidget {
  final String? organisationId;
  final String? organisationName;
  final String? parentBuilderId;
  final String? parentBuilderName;
  final bool showSubBuilders;
  const BuildersScreen({super.key, this.organisationId, this.organisationName, this.parentBuilderId, this.parentBuilderName, this.showSubBuilders = false});
  @override
  State<BuildersScreen> createState() => _BuildersScreenState();
}

class _BuildersScreenState extends State<BuildersScreen> with RefetchOnResume {
  List<dynamic> _builders = [];
  List<dynamic> _organisations = [];
  bool _loading = true;
  String? _error;
  String _search = '';
  String _typeFilter = 'all';
  final bool _gridView = true;

  @override
  void initState() { super.initState(); _load(); }

  @override
  Future<void> refetch() => _load();

  /// The Distributor's own top-level directory: it adds Builders only through
  /// Invite Administrator (business + administrator together).
  bool get _distributorDirectory =>
      context.read<AuthProvider>().isDistributorOversight &&
      widget.organisationId == null &&
      widget.parentBuilderId == null &&
      !widget.showSubBuilders;

  /// The Distributor viewing a business's own lists (Open workspace): view only.
  bool get _distributorViewOnly =>
      context.read<AuthProvider>().isDistributorOversight && !_distributorDirectory;

  /// A Builder directly under the Distributor (not under an Organisation).
  static bool _isTopLevel(Map<String, dynamic> b) => b['parentBuilderId'] == null && b['organisationId'] == null;

  Future<void> _inviteNewBuilder() async {
    await showInviteAdministratorDialog(context, businessType: 'BUILDER');
    if (mounted) await _load(); // refresh on any close: the dialog may have created records
  }

  Future<void> _load() async {
    if (!mounted) return;
    setState(() { _loading = true; _error = null; });
    try {
      final api = context.read<AuthProvider>().api;
      final query = widget.parentBuilderId != null
          ? '?parentBuilderId=${Uri.encodeQueryComponent(widget.parentBuilderId!)}'
          : widget.organisationId != null
              ? '?organisationId=${Uri.encodeQueryComponent(widget.organisationId!)}'
              : '';
      final values = await Future.wait([
        api.get('/builders$query'),
        context.read<AuthProvider>().activePortal == 'builder' ? Future.value(<dynamic>[]) : api.get('/organisations'),
        api.get('/societies'),
      ]);
      if (!mounted) return;
      final counts = <String, int>{};
      final devices = <String, int>{};
      for (final society in (values[2] as List).whereType<Map>()) {
        final id = society['builderId']?.toString();
        if (id == null) continue;
        counts[id] = (counts[id] ?? 0) + 1;
        devices[id] = (devices[id] ?? 0) + ((society['devicesCount'] as num?)?.toInt() ?? 0);
      }
      setState(() {
        _builders = (values[0] as List).whereType<Map>().map((b) => <String, dynamic>{
          ...Map<String, dynamic>.from(b),
          'societiesCount': counts[b['id']] ?? 0,
          'devicesCount': devices[b['id']] ?? 0,
        }).toList();
        _organisations = List<dynamic>.from(values[1] as List);
        _loading = false;
      });
    } catch (_) {
      if (mounted) setState(() { _error = 'Unable to load Builders from the backend.'; _loading = false; });
    }
  }

  /// Fixed business type when the signed-in admin owns this list: an
  /// Organisation admin's Builders, or a lead Builder admin's Sub-builders.
  /// Adding then pushes the full-page Add flow (same as the Quick Actions).
  String? get _ownListType {
    final ws = context.read<AuthProvider>().workspace;
    final role = ws?['role'];
    if (role == 'organisation_admin' &&
        widget.parentBuilderId == null &&
        widget.organisationId != null &&
        ws?['organisationId']?.toString() == widget.organisationId) {
      return 'BUILDER';
    }
    if (role == 'builder_admin' &&
        widget.parentBuilderId != null &&
        ws?['builderId']?.toString() == widget.parentBuilderId) {
      return 'SUB_BUILDER';
    }
    return null;
  }

  Future<void> _add() async {
    final type = _ownListType;
    if (type != null) {
      final created = await openAddBusinessPage(context, type);
      if (created && mounted) _load();
      return;
    }
    // Distributor / Super Admin directories (and a parent viewing a child
    // workspace) keep the directory form with its parent choices.
    await _openForm();
  }

  /// Edit, and Add from the Distributor / Super Admin directories.
  Future<void> _openForm([Map<String, dynamic>? existing]) async {
    final leadBuilders = _builders
        .whereType<Map>()
        .where((b) => b['parentBuilderId'] == null)
        .where((b) => _builders.where((child) => child is Map && child['parentBuilderId']?.toString() == b['id']?.toString()).length < 5)
        .toList();

    final messenger = ScaffoldMessenger.maybeOf(context);
    final navigator = Navigator.of(context);
    final saved = await navigator.push<Object?>(
      MaterialPageRoute(
        builder: (_) => BuilderFormScreen(
          existing: existing,
          organisations: _organisations,
          leadBuilders: leadBuilders,
          lockedOrganisationId: widget.organisationId,
          lockedParentBuilderId: widget.parentBuilderId,
          lockedOrganisationName: widget.organisationName,
          lockedParentBuilderName: widget.parentBuilderName,
          requireParentBuilder: widget.showSubBuilders,
        ),
      ),
    );
    if (saved == null || saved == false || !mounted) return;
    if (existing == null) showBusinessCreated(navigator, messenger, saved);
    _load();
  }

  /// Only the Distributor workspace (and Super Admin) invites administrators.
  bool get _canInviteAdministrators {
    final auth = context.read<AuthProvider>();
    return auth.isSuperAdmin || auth.workspace?['role'] == 'distributor_admin';
  }

  @override
  Widget build(BuildContext context) {
    if (_loading) return const Center(child: CircularProgressIndicator());
    final auth = context.read<AuthProvider>();
    final canCreate = auth.activePortal != 'builder' ||
        (auth.workspace?['builderId']?.toString() == widget.parentBuilderId &&
            auth.workspace?['role'] != 'subbuilder_admin');
    final parentHasCapacity = !widget.showSubBuilders || _builders.length < 5;

    final visible = _builders.where((item) {
      final b = item as Map<String, dynamic>;
      final name = (b['name'] ?? '').toString().toLowerCase();
      final code = (b['code'] ?? '').toString().toLowerCase();
      if (_search.isNotEmpty &&
          !name.contains(_search) &&
          !code.contains(_search)) {
        return false;
      }
      final isSub = b['parentBuilderId'] != null;
      if (_typeFilter == 'parent' && isSub) return false;
      if (_typeFilter == 'sub' && !isSub) return false;
      return true;
    }).toList();

    final parentCount =
        _builders.where((b) => b is Map && b['parentBuilderId'] == null).length;
    final subCount = _builders.length - parentCount;
    final totalSocieties = _builders.fold<int>(
      0,
      (sum, b) => sum + ((b is Map ? (b['societiesCount'] as num?)?.toInt() : 0) ?? 0),
    );

    return Column(
      children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(16, 16, 16, 10),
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
                          widget.showSubBuilders
                              ? 'Sub-builders'
                              : widget.organisationId != null
                                  ? 'Builders'
                                  : 'Builders Directory',
                          key: const ValueKey('directory-title'),
                          style: const TextStyle(
                            fontSize: 18,
                            fontWeight: FontWeight.w700,
                            color: BmsColors.primaryText,
                          ),
                        ),
                        const SizedBox(height: 2),
                        Text(
                          widget.showSubBuilders
                              ? '${_builders.length} of 5 sub-builders'
                              : 'Manage builders and sub-builders.',
                          key: const ValueKey('directory-count'),
                          style: const TextStyle(
                              fontSize: 12.5, color: BmsColors.secondaryText),
                        ),
                      ],
                    ),
                  ),
                  IconButton(
                    key: const ValueKey('directory-refresh'),
                    icon: const Icon(Icons.refresh),
                    tooltip: 'Refresh',
                    onPressed: _load,
                  ),
                  const SizedBox(width: 4),
                  if (_distributorDirectory)
                    FilledButton.icon(
                      key: const ValueKey('directory-invite-admin'),
                      onPressed: _inviteNewBuilder,
                      style: FilledButton.styleFrom(
                        backgroundColor: BmsColors.activeTeal,
                        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(6)),
                      ),
                      icon: const Icon(Icons.mail_outline, size: 17),
                      label: const Text('Invite Administrator'),
                    )
                  else if (canCreate && !_distributorViewOnly)
                    Tooltip(
                      message: parentHasCapacity ? '' : 'Maximum of 5 direct sub-builders reached',
                      child: FilledButton.icon(
                      key: const ValueKey('directory-add'),
                      onPressed: canCreate && parentHasCapacity ? _add : null,
                      style: FilledButton.styleFrom(
                        backgroundColor: BmsColors.activeTeal,
                        shape: RoundedRectangleBorder(
                          borderRadius: BorderRadius.circular(6),
                        ),
                      ),
                      icon: const Icon(Icons.add, size: 17),
                      label: Text(widget.showSubBuilders
                          ? 'Add Sub-builder'
                          : 'Add Builder'),
                    )),
                ],
              ),
              const SizedBox(height: 12),
              Row(
                children: [
                  // A Sub-builders page lists one type: no "Builders: 0" card.
                  if (!widget.showSubBuilders) ...[
                    Expanded(
                      child: SizedBox(
                        height: 76,
                        child: BmsStatCard(
                          label: 'Builders',
                          value: '$parentCount',
                        ),
                      ),
                    ),
                    const SizedBox(width: 10),
                  ],
                  Expanded(
                    child: SizedBox(
                      height: 76,
                      child: BmsStatCard(
                        label: 'Sub-builders',
                        value: '$subCount',
                      ),
                    ),
                  ),
                  const SizedBox(width: 10),
                  Expanded(
                    child: SizedBox(
                      height: 76,
                      child: BmsStatCard(
                        label: 'Societies',
                        value: '$totalSocieties',
                      ),
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 12),
              Wrap(
                spacing: 8,
                runSpacing: 8,
                crossAxisAlignment: WrapCrossAlignment.center,
                children: [
                  SizedBox(
                    width: 240,
                    height: 34,
                    child: TextField(
                      onChanged: (value) =>
                          setState(() => _search = value.trim().toLowerCase()),
                      decoration: InputDecoration(
                        hintText: 'Search builders...',
                        hintStyle: const TextStyle(fontSize: 12),
                        prefixIcon: const Icon(Icons.search, size: 16),
                        filled: true,
                        fillColor: Colors.white,
                        contentPadding:
                            const EdgeInsets.symmetric(horizontal: 10),
                        border: OutlineInputBorder(
                          borderRadius: BorderRadius.circular(6),
                          borderSide: const BorderSide(color: BmsColors.border),
                        ),
                      ),
                    ),
                  ),
                  if (!widget.showSubBuilders) ChoiceChip(
                    label: const Text('All', style: TextStyle(fontSize: 11.5)),
                    selected: _typeFilter == 'all',
                    onSelected: (_) => setState(() => _typeFilter = 'all'),
                  ),
                  if (!widget.showSubBuilders) ChoiceChip(
                    label: const Text('Builders',
                        style: TextStyle(fontSize: 11.5)),
                    selected: _typeFilter == 'parent',
                    onSelected: (_) => setState(() => _typeFilter = 'parent'),
                  ),
                  if (!widget.showSubBuilders) ChoiceChip(
                    label: const Text('Sub-builders',
                        style: TextStyle(fontSize: 11.5)),
                    selected: _typeFilter == 'sub',
                    onSelected: (_) => setState(() => _typeFilter = 'sub'),
                  ),
                ],
              ),
            ],
          ),
        ),
        if (_error != null)
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 16),
            child: Align(
              alignment: Alignment.centerLeft,
              child: Text(_error!, style: const TextStyle(color: Colors.red)),
            ),
          ),
        Expanded(
          child: visible.isEmpty
              ? BmsHonestState(
                  icon: Icons.engineering_outlined,
                  title: 'No Builders Found',
                  message: _search.isEmpty
                      ? 'No Builders are available in this authorised network.'
                      : 'No builders match "$_search".',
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
                      gridDelegate: SliverGridDelegateWithFixedCrossAxisCount(
                        crossAxisCount: cols,
                        crossAxisSpacing: 12,
                        mainAxisSpacing: 12,
                        mainAxisExtent: _gridView ? 332 : 280,
                      ),
                      itemCount: visible.length,
                      itemBuilder: (ctx, index) {
                        final b = Map<String, dynamic>.from(visible[index] as Map);
                        final id = b['id']?.toString() ?? '';
                        final isSub = b['parentBuilderId'] != null;
                        final children = _builders
                            .whereType<Map>()
                            .where((c) => c['parentBuilderId'] == id)
                            .map((c) => Map<String, dynamic>.from(c))
                            .toList();
                        return BusinessPortfolioCard(
                          name: b['name']?.toString() ?? 'Builder',
                          entityType: isSub ? 'Sub-builder' : 'Builder',
                          parentName: b['parentBuilderName']?.toString() ??
                              b['organisationName']?.toString(),
                          isEnabled: b['isEnabled'] == true,
                          // Only the Distributor (or Super Admin) invites administrators,
                          // and only lead businesses have a login.
                          showAdministrator: _canInviteAdministrators && !isSub,
                          adminStatus: b['adminStatus']?.toString(),
                          adminName: b['adminName']?.toString(),
                          adminEmail: b['adminEmail']?.toString(),
                          inviteeEmail: b['inviteeEmail']?.toString(),
                          sentAt: b['sentAt']?.toString(),
                          isBuilder: true,
                          isChildEntity: isSub,
                          variant: index,
                          childCount: children.length,
                          societiesCount:
                              (b['societiesCount'] as num?)?.toInt() ?? 0,
                          equipmentCount:
                              (b['devicesCount'] as num?)?.toInt() ?? 0,
                          childrenList: children,
                          onOpenWorkspace: () => Navigator.of(context).push(
                            MaterialPageRoute(
                              builder: (_) => BuilderShell(
                                builderId: id,
                                builderName: b['name']?.toString(),
                                organisationId: b['organisationId']?.toString(),
                                organisationName: b['organisationName']?.toString(),
                                parentName: b['parentBuilderName']?.toString() ??
                                    b['organisationName']?.toString(),
                                isSubBuilder: isSub,
                              ),
                            ),
                          ).then((_) => _load()),
                          onInvite: () => _invite(b),
                          onResend: b['latestInvitationId'] != null
                              ? () => _resend(
                                    b['latestInvitationId'].toString(),
                                    b['inviteeEmail']?.toString() ?? '',
                                  )
                              : null,
                          // The Distributor edits only Builders directly under it.
                          onEdit: _distributorViewOnly || (_distributorDirectory && !_isTopLevel(b)) ? null : () => _openForm(b),
                          onToggleEnabled: !_distributorViewOnly && canManageBusiness(context.read<AuthProvider>(), BusinessKind.builder, b)
                              ? () async {
                                  if (await toggleBusinessEnabled(context, kind: BusinessKind.builder, item: b)) await _load();
                                }
                              : null,
                          onRemove: !_distributorViewOnly && canManageBusiness(context.read<AuthProvider>(), BusinessKind.builder, b)
                              ? () async {
                                  if (await removeBusiness(context, kind: BusinessKind.builder, item: b)) await _load();
                                }
                              : null,
                          onOpenChild: (child) => Navigator.of(context).push(
                            MaterialPageRoute(
                              builder: (_) => BuilderShell(
                                builderId: child['id']?.toString(),
                                builderName: child['name']?.toString(),
                                organisationId: child['organisationId']?.toString(),
                                organisationName: child['organisationName']?.toString(),
                                parentName: b['name']?.toString(),
                                isSubBuilder: true,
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

  Future<void> _invite(Map<String, dynamic> builder) async {
    await showInviteAdministratorDialog(context, existingBusinessId: builder['id']?.toString());
    if (mounted) _load(); // reload on any close: the dialog may have created records
  }
}
