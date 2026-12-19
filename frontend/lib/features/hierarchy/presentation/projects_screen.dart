import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'package:saark_bms_frontend/features/auth/state/auth_provider.dart';
import 'package:saark_bms_frontend/shared/ui/directory_page_kit.dart';

/// Projects directory (redesign PDF page 1). Shared by the Distributor,
/// Organisation and Builder workspaces; data is scoped by GET /projects.
class ProjectsScreen extends StatefulWidget {
  final String? organisationId;
  final String? builderId;
  const ProjectsScreen({super.key, this.organisationId, this.builderId});

  @override
  State<ProjectsScreen> createState() => _ProjectsScreenState();
}

class _ProjectsScreenState extends State<ProjectsScreen> {
  List<Map<String, dynamic>> _items = [];
  final Map<String, Map<String, dynamic>> _orgs = {};
  final Map<String, Map<String, dynamic>> _builders = {};
  bool _loading = true;
  String? _error;
  String _search = '';
  String? _parentType; // organisation | sub-organisation | builder | sub-builder
  String? _parentId;
  String _status = 'all';

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    if (!mounted) return;
    setState(() { _loading = true; _error = null; });
    final api = context.read<AuthProvider>().api;
    try {
      final params = <String>[
        if (widget.organisationId != null) 'organisationId=${Uri.encodeQueryComponent(widget.organisationId!)}',
        if (widget.builderId != null) 'builderId=${Uri.encodeQueryComponent(widget.builderId!)}',
      ];
      final data = await api.get('/projects${params.isEmpty ? '' : '?${params.join('&')}'}');
      // Owner names come from the caller's own scoped directories; a workspace
      // that cannot list one of them simply falls back to the owner type.
      Future<List<dynamic>> optional(String path) async { try { return List<dynamic>.from(await api.get(path)); } catch (_) { return const []; } }
      final parents = await Future.wait([optional('/organisations'), optional('/builders')]);
      if (!mounted) return;
      setState(() {
        _items = List<dynamic>.from(data).map((e) => Map<String, dynamic>.from(e as Map)).toList();
        _orgs..clear()..addEntries(parents[0].whereType<Map>().map((o) => MapEntry(o['id'].toString(), Map<String, dynamic>.from(o))));
        _builders..clear()..addEntries(parents[1].whereType<Map>().map((b) => MapEntry(b['id'].toString(), Map<String, dynamic>.from(b))));
        _loading = false;
      });
    } catch (e) {
      if (mounted) setState(() { _error = 'Unable to load projects. $e'; _loading = false; });
    }
  }

  /// Actual owner classification from the stored organisationId / builderId.
  (String type, String label, String? name) _owner(Map<String, dynamic> p) {
    final b = p['builderId']?.toString();
    final o = p['organisationId']?.toString();
    if (b != null && b.isNotEmpty) {
      final builder = _builders[b];
      final sub = builder?['parentBuilderId'] != null;
      return (sub ? 'sub-builder' : 'builder', sub ? 'Sub-builder' : 'Builder', builder?['name']?.toString());
    }
    if (o != null && o.isNotEmpty) {
      final org = _orgs[o];
      final sub = org?['parentOrganisationId'] != null;
      return (sub ? 'sub-organisation' : 'organisation', sub ? 'Sub-organisation' : 'Organisation', org?['name']?.toString());
    }
    return ('unknown', 'Unassigned owner', null);
  }

  String? _ownerId(Map<String, dynamic> p) => (p['builderId'] ?? p['organisationId'])?.toString();
  bool _active(Map<String, dynamic> p) => (p['status']?.toString() ?? 'Active').toLowerCase() == 'active';

  bool _canEdit(Map<String, dynamic> p) {
    final auth = context.read<AuthProvider>();
    if (auth.isSuperAdmin) return true;
    final ws = auth.workspace ?? const {};
    final role = ws['role']?.toString();
    switch (role) {
      case 'distributor_admin':
        return true; // GET /projects already limits rows to this network
      case 'organisation_admin':
        return p['organisationId'] != null && p['organisationId'].toString() == ws['organisationId']?.toString();
      case 'builder_admin':
      case 'subbuilder_admin':
        final own = ws['builderId']?.toString();
        final owner = p['builderId']?.toString();
        if (own == null || owner == null) return false;
        return owner == own || (role == 'builder_admin' && _builders[owner]?['parentBuilderId']?.toString() == own);
      default:
        return false;
    }
  }

  List<Map<String, dynamic>> get _visible => _items.where((p) {
        final q = _search.trim().toLowerCase();
        final owner = _owner(p);
        if (q.isNotEmpty && !'${p['name']} ${p['code']} ${owner.$3 ?? ''}'.toLowerCase().contains(q)) return false;
        if (_parentType != null && owner.$1 != _parentType) return false;
        if (_parentId != null && _ownerId(p) != _parentId) return false;
        if (_status == 'active' && !_active(p)) return false;
        if (_status == 'inactive' && _active(p)) return false;
        return true;
      }).toList();

  /// Creating still requires an explicit parent business, as before; the
  /// backend decides whether the active workspace may create under it.
  (String?, String?) get _createParent {
    if (widget.organisationId != null || widget.builderId != null) return (widget.organisationId, widget.builderId);
    if (_parentId == null) return (null, null);
    if (_builders.containsKey(_parentId)) return (null, _parentId);
    return (_parentId, null);
  }

  Future<void> _create() async {
    final (organisationId, builderId) = _createParent;
    if (organisationId == null && builderId == null) return;
    final name = TextEditingController();
    final code = TextEditingController();
    final formKey = GlobalKey<FormState>();
    final Object? parentName = builderId != null ? (_builders[builderId]?['name']) : (_orgs[organisationId]?['name']);
    await showDialog<void>(context: context, builder: (ctx) => AlertDialog(
      title: const Text('Create Project'),
      content: SizedBox(width: 420, child: Form(key: formKey, child: Column(mainAxisSize: MainAxisSize.min, children: [
        if (parentName != null) Align(alignment: Alignment.centerLeft, child: Text('Parent: $parentName', style: const TextStyle(color: DpColors.muted))),
        TextFormField(controller: name, decoration: const InputDecoration(labelText: 'Project name *'), validator: (v) => v == null || v.trim().isEmpty ? 'Required' : null),
        TextFormField(controller: code, decoration: const InputDecoration(labelText: 'Code')),
      ]))),
      actions: [
        TextButton(onPressed: () => Navigator.pop(ctx), child: const Text('Cancel')),
        FilledButton(onPressed: () async {
          if (!formKey.currentState!.validate()) return;
          try {
            await context.read<AuthProvider>().api.post('/projects', {'name': name.text.trim(), 'code': code.text.trim(), if (organisationId != null) 'organisationId': organisationId, if (builderId != null) 'builderId': builderId});
            if (ctx.mounted) Navigator.pop(ctx);
            if (mounted) dpSnack(context, 'Project created');
            _load();
          } catch (e) { if (ctx.mounted) ScaffoldMessenger.of(ctx).showSnackBar(SnackBar(content: Text(e.toString()))); }
        }, child: const Text('Create')),
      ],
    ));
    name.dispose(); code.dispose();
  }

  Future<void> _edit(Map<String, dynamic> project) async {
    final name = TextEditingController(text: project['name']?.toString() ?? '');
    final code = TextEditingController(text: project['code']?.toString() ?? '');
    final formKey = GlobalKey<FormState>();
    await showDialog<void>(context: context, builder: (ctx) => AlertDialog(
      title: const Text('Edit Project'),
      content: SizedBox(width: 420, child: Form(key: formKey, child: Column(mainAxisSize: MainAxisSize.min, children: [
        TextFormField(controller: name, validator: (v) => v == null || v.trim().isEmpty ? 'Required' : null, decoration: const InputDecoration(labelText: 'Project name *')),
        TextFormField(controller: code, decoration: const InputDecoration(labelText: 'Code')),
      ]))),
      actions: [TextButton(onPressed: () => Navigator.pop(ctx), child: const Text('Cancel')), FilledButton(onPressed: () async {
        if (!formKey.currentState!.validate()) return;
        try {
          await context.read<AuthProvider>().api.patch('/projects/${project['id']}', {'name': name.text.trim(), 'code': code.text.trim()});
          if (ctx.mounted) Navigator.pop(ctx);
          if (mounted) dpSnack(context, 'Project updated');
          _load();
        } catch (e) { if (ctx.mounted) ScaffoldMessenger.of(ctx).showSnackBar(SnackBar(content: Text(e.toString()))); }
      }, child: const Text('Save'))],
    ));
    name.dispose(); code.dispose();
  }

  void _view(Map<String, dynamic> p) {
    final owner = _owner(p);
    dpShowDetails(context, title: p['name']?.toString() ?? 'Project', subtitle: p['code']?.toString(), rows: [
      ('Status', p['status']?.toString() ?? 'Active'),
      ('Owner type', owner.$2),
      ('Owner', owner.$3 ?? 'Not visible in this workspace'),
      ('City', p['city']?.toString()),
      ('Address', p['address']?.toString()),
      ('Created', dpTimestamp(p['createdAt'])),
      ('Last updated', dpTimestamp(p['updatedAt'])),
    ]);
  }

  @override
  Widget build(BuildContext context) {
    final fixedScope = widget.organisationId != null || widget.builderId != null;
    final visible = _visible;
    final active = _items.where(_active).length;
    final total = _items.length;
    final typeOptions = <DpOption<String>>[
      const DpOption(null, 'All types'),
      const DpOption('organisation', 'Organisation'),
      const DpOption('sub-organisation', 'Sub-organisation'),
      const DpOption('builder', 'Builder'),
      const DpOption('sub-builder', 'Sub-builder'),
    ];
    // Parent businesses that actually own a project (optionally of the chosen type).
    final owners = <String, String>{};
    for (final p in _items) {
      final o = _owner(p);
      final id = _ownerId(p);
      if (id == null || (_parentType != null && o.$1 != _parentType)) continue;
      owners[id] = o.$3 ?? '${o.$2} ${dpShortId(id)}';
    }
    final (createOrg, createBuilder) = _createParent;
    final canCreate = createOrg != null || createBuilder != null;

    return DpPage(
      eyebrow: 'Properties',
      title: 'Projects',
      subtitle: 'Every project your organisations own, in one place',
      actions: [
        DpRefreshButton(onPressed: _loading ? null : _load),
        DpPrimaryButton(
          key: const ValueKey('projects-create'),
          label: 'New Project',
          icon: Icons.add,
          onPressed: canCreate && !_loading ? _create : null,
          disabledReason: 'Select a parent business to create a project under it',
        ),
      ],
      children: [
        DpSummaryRow(cards: [
          DpSummaryCard(label: 'Total projects', value: _error == null ? total : null, color: DpColors.teal, progress: total == 0 ? 0 : 1),
          DpSummaryCard(label: 'Active', value: _error == null ? active : null, color: DpColors.green, progress: total == 0 ? 0 : active / total),
          DpSummaryCard(label: 'Inactive', value: _error == null ? total - active : null, color: DpColors.grey, progress: total == 0 ? 0 : (total - active) / total),
        ]),
        const SizedBox(height: 18),
        DpFilterBar(
          search: DpSearchField(hint: 'Search projects', onChanged: (v) => setState(() => _search = v)),
          filters: [
            if (!fixedScope) ...[
              DpDropdown<String>(label: 'Parent type', value: _parentType, options: typeOptions, onChanged: (v) => setState(() { _parentType = v; _parentId = null; })),
              DpDropdown<String>(
                label: 'Parent business',
                value: _parentId,
                options: [const DpOption(null, 'All businesses'), ...owners.entries.map((e) => DpOption(e.key, e.value))],
                onChanged: (v) => setState(() => _parentId = v),
              ),
            ],
            DpFilterTabs(
              tabs: [DpTab('all', 'All', total), DpTab('active', 'Active', active), DpTab('inactive', 'Inactive', total - active)],
              selected: _status,
              onChanged: (v) => setState(() => _status = v),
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
            title: 'Projects',
            shown: visible.length,
            total: total,
            minWidth: 720,
            empty: DpEmpty(message: total == 0 ? 'No projects in this workspace yet.' : 'No projects match the current filters.'),
            columns: const [
              DpColumn('Project', flex: 5),
              DpColumn('Code', flex: 2),
              DpColumn('Status', flex: 2),
              DpColumn('Actions', width: 96, align: TextAlign.right),
            ],
            rows: [
              for (final p in visible)
                [
                  DpEntityCell(
                    icon: Icons.work_outline,
                    title: p['name']?.toString() ?? '—',
                    subtitle: () { final o = _owner(p); return 'Parent: ${o.$2}${o.$3 != null ? ' · ${o.$3}' : ''}'; }(),
                  ),
                  DpMono(p['code']?.toString().isNotEmpty == true ? p['code'].toString() : '—'),
                  DpStatusPill(_active(p) ? 'Active' : dpTitleCase(p['status']?.toString()), tone: _active(p) ? DpTone.success : DpTone.neutral),
                  Row(mainAxisSize: MainAxisSize.min, children: [
                    DpIconAction(icon: Icons.visibility_outlined, tooltip: 'View project', onPressed: () => _view(p)),
                    if (_canEdit(p)) DpIconAction(icon: Icons.edit_outlined, tooltip: 'Edit project', onPressed: () => _edit(p)),
                  ]),
                ],
            ],
          ),
      ],
    );
  }
}
