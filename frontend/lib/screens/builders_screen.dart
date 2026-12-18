import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../providers/auth_provider.dart';
import '../widgets/builder_shell.dart';
import '../widgets/business_dashboard_kit.dart';
import '../widgets/business_portfolio_kit.dart';
import 'builder_form_screen.dart';
import 'administrator_invitation_screen.dart';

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

class _BuildersScreenState extends State<BuildersScreen> {
  List<dynamic> _builders = [];
  List<dynamic> _organisations = [];
  bool _loading = true;
  String? _error;
  String _search = '';
  String _typeFilter = 'all';
  bool _gridView = true;

  @override
  void initState() { super.initState(); _load(); }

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

  Future<void> _openForm([Map<String, dynamic>? existing]) async {
    final auth = context.read<AuthProvider>();
    final isOrganisationWorkspace = auth.activePortal == 'organisation';
    final workspace = auth.workspace;
    final workspaceOrganisationId = workspace == null
        ? null
        : workspace['organisationId']?.toString();
    final lockedOrgId = widget.organisationId ??
        (isOrganisationWorkspace
            ? workspaceOrganisationId
            : null);
    final leadBuilders = _builders
        .whereType<Map>()
        .where((b) => b['parentBuilderId'] == null)
        .where((b) => _builders.where((child) => child is Map && child['parentBuilderId']?.toString() == b['id']?.toString()).length < 5)
        .toList();

    final saved = await Navigator.of(context).push<bool>(
      MaterialPageRoute(
        builder: (_) => BuilderFormScreen(
          existing: existing,
          organisations: _organisations,
          leadBuilders: leadBuilders,
          lockedOrganisationId: lockedOrgId,
          lockedParentBuilderId: widget.parentBuilderId,
          lockedOrganisationName: widget.organisationName,
          lockedParentBuilderName: widget.parentBuilderName,
          requireParentBuilder: widget.showSubBuilders,
        ),
      ),
    );
    if (saved == true && mounted) {
      _load();
    }
  }

  Widget _field(TextEditingController controller, String label, {bool required = false}) => Padding(padding: const EdgeInsets.only(bottom: 10), child: TextFormField(controller: controller, decoration: InputDecoration(labelText: label), validator: required ? (v) => v == null || v.trim().isEmpty ? 'Required' : null : null));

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
                              ? 'Sub-builders Directory'
                              : 'Builders Directory',
                          style: const TextStyle(
                            fontSize: 18,
                            fontWeight: FontWeight.w700,
                            color: BmsColors.primaryText,
                          ),
                        ),
                        const SizedBox(height: 2),
                        const Text(
                          'Manage builders and sub-builders.',
                          style: TextStyle(
                              fontSize: 12.5, color: BmsColors.secondaryText),
                        ),
                      ],
                    ),
                  ),
                  if (canCreate)
                    FilledButton.icon(
                      onPressed: canCreate && parentHasCapacity ? _openForm : null,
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
                    ),
                ],
              ),
              const SizedBox(height: 12),
              Row(
                children: [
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
                  ChoiceChip(
                    label: const Text('All', style: TextStyle(fontSize: 11.5)),
                    selected: _typeFilter == 'all',
                    onSelected: (_) => setState(() => _typeFilter = 'all'),
                  ),
                  ChoiceChip(
                    label: const Text('Builders',
                        style: TextStyle(fontSize: 11.5)),
                    selected: _typeFilter == 'parent',
                    onSelected: (_) => setState(() => _typeFilter = 'parent'),
                  ),
                  ChoiceChip(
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
                          ),
                          onInvite: () => _invite(b),
                          onEdit: () => _openForm(b),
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

  Future<void> _invite(Map<String, dynamic> builder) async {
    final sent = await Navigator.of(context).push<bool>(MaterialPageRoute(builder: (_) => AdministratorInvitationScreen(
      workspaceName: builder['name']?.toString() ?? 'Builder',
      roleLabel: builder['parentBuilderId'] != null ? 'Sub-builder Administrator' : 'Builder Administrator',
      endpoint: '/builders/${builder['id']}/invite-administrator',
    )));
    if (sent == true && mounted) ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('Invitation sent')));
  }
}
