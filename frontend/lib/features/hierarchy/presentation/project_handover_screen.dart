import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'package:saark_bms_frontend/features/auth/state/auth_provider.dart';
import 'package:saark_bms_frontend/shared/ui/directory_page_kit.dart';

/// Project Handover (redesign PDF page 2). Requests and acceptance keep the
/// existing transactional backend workflow (POST /project-handovers,
/// POST /project-handovers/:id/accept); only the presentation changed.
class ProjectHandoverScreen extends StatefulWidget {
  final String? builderId;
  final String? organisationId;
  const ProjectHandoverScreen({super.key, this.builderId, this.organisationId});
  @override
  State<ProjectHandoverScreen> createState() => _ProjectHandoverScreenState();
}

class _ProjectHandoverScreenState extends State<ProjectHandoverScreen> {
  List<dynamic> _items = [], _projects = [];
  bool _loading = true;
  bool _failed = false;
  String _tab = 'pending';
  final _targets = <String, String>{};
  final _names = <String, String>{};
  final _builderIds = <String>{};
  final _accepting = <String>{};

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    if (!mounted) return;
    final auth = context.read<AuthProvider>();
    final api = auth.api;
    setState(() { _loading = true; _failed = false; });
    try {
      final data = await Future.wait([
        api.get('/projects'),
        api.get('/project-handovers'),
        api.get('/builders'),
        if (auth.activePortal == 'distributor' || auth.isSuperAdmin) api.get('/organisations'),
      ]);
      if (!mounted) return;
      _projects = List.from(data[0]);
      _items = List.from(data[1]);
      _targets.clear();
      _names.clear();
      _builderIds.clear();
      for (final p in _projects) {
        _names[p['id'].toString()] = (p['name'] ?? p['id']).toString();
      }
      for (var i = 2; i < data.length; i++) {
        for (final item in data[i]) {
          final label = i == 2 ? 'Builder' : 'Organisation';
          final id = item['id'].toString();
          if (i == 2) _builderIds.add(id);
          final duplicate = (data[i] as List).where((other) => other['name'] == item['name']).length > 1;
          final suffix = duplicate ? " (${item['code'] ?? id})" : '';
          _targets['$label/$id'] = '$label - ${item['name'] ?? id}$suffix';
          _names[id] = (item['name'] ?? id).toString();
        }
      }
    } catch (_) {
      _failed = true;
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  /// Mirrors ProjectHandoverService.accept: the backend stays authoritative,
  /// but the button is only offered to an administrator it would accept.
  bool _canAccept(Map<String, dynamic> h) {
    if (h['status'] != 'Pending') return false;
    final auth = context.read<AuthProvider>();
    if (auth.isSuperAdmin) return true;
    final ws = auth.workspace ?? const {};
    final role = ws['role']?.toString();
    if (role == 'distributor_admin') return true; // list is already limited to this network
    if (role == 'organisation_admin') return h['targetOrganisationId'] != null && h['targetOrganisationId'].toString() == ws['organisationId']?.toString();
    if (role == 'builder_admin' || role == 'subbuilder_admin') return h['targetBuilderId'] != null && h['targetBuilderId'].toString() == ws['builderId']?.toString();
    return false;
  }

  String _name(Object? id) => id == null ? '—' : (_names[id.toString()] ?? dpShortId(id));

  Future<void> _accept(Map<String, dynamic> h) async {
    final ok = await dpConfirm(context,
        title: 'Accept project handover',
        message: 'Transfer ${_name(h['projectId'])} to ${_name(h['targetBuilderId'] ?? h['targetOrganisationId'])}? Only the project ownership changes; Societies, equipment and other records are not moved.',
        confirmLabel: 'Accept');
    if (!ok || !mounted) return;
    setState(() => _accepting.add(h['id'].toString()));
    try {
      await context.read<AuthProvider>().api.post('/project-handovers/${h['id']}/accept', {});
      if (mounted) dpSnack(context, 'Handover accepted');
      await _load();
    } catch (e) {
      if (mounted) dpSnack(context, e.toString(), error: true);
    } finally {
      if (mounted) setState(() => _accepting.remove(h['id'].toString()));
    }
  }

  Future<void> _request() async {
    String? projectId = _projects.isNotEmpty ? _projects.first['id']?.toString() : null;
    String? target;
    final reason = TextEditingController();
    bool sending = false;
    await showDialog(
        context: context,
        builder: (ctx) => StatefulBuilder(
            builder: (ctx, setDialog) => AlertDialog(
                    title: const Text('Request Project Handover'),
                    scrollable: true,
                    content: SizedBox(
                      width: 440,
                      child: Column(mainAxisSize: MainAxisSize.min, children: [
                        DropdownButtonFormField<String>(
                            isExpanded: true,
                            initialValue: projectId,
                            decoration: const InputDecoration(labelText: 'Project *'),
                            items: _projects.map((p) => DropdownMenuItem<String>(value: p['id']?.toString(), child: Text(p['name']?.toString() ?? '-', overflow: TextOverflow.ellipsis))).toList(),
                            onChanged: (v) => setDialog(() => projectId = v)),
                        DropdownButtonFormField<String>(
                            isExpanded: true,
                            initialValue: target,
                            decoration: const InputDecoration(labelText: 'Handover target *'),
                            items: _targets.entries.map((e) => DropdownMenuItem(value: e.key, child: Text(e.value, overflow: TextOverflow.ellipsis))).toList(),
                            onChanged: sending ? null : (v) => setDialog(() => target = v)),
                        TextField(controller: reason, decoration: const InputDecoration(labelText: 'Reason')),
                      ]),
                    ),
                    actions: [
                      TextButton(onPressed: () => Navigator.pop(ctx), child: const Text('Cancel')),
                      FilledButton(
                          onPressed: sending || target == null || projectId == null
                              ? null
                              : () async {
                                  setDialog(() => sending = true);
                                  try {
                                    await context.read<AuthProvider>().api.post('/project-handovers', {
                                      'projectId': projectId,
                                      if (target!.startsWith('Builder/')) 'targetBuilderId': target!.split('/').last else 'targetOrganisationId': target!.split('/').last,
                                      'reason': reason.text.trim(),
                                      'idempotencyKey': '${DateTime.now().microsecondsSinceEpoch}'
                                    });
                                    if (ctx.mounted) Navigator.pop(ctx);
                                    if (mounted) dpSnack(context, 'Handover requested');
                                    _load();
                                  } catch (e) {
                                    if (ctx.mounted) setDialog(() => sending = false);
                                    if (ctx.mounted) ScaffoldMessenger.of(ctx).showSnackBar(SnackBar(content: Text(e.toString())));
                                  }
                                },
                          child: const Text('Submit'))
                    ])));
    reason.dispose();
  }

  Widget _card(Map<String, dynamic> h) {
    final pending = h['status'] == 'Pending';
    final completed = h['status'] == 'Completed' || h['status'] == 'Accepted';
    final targetIsBuilder = h['targetBuilderId'] != null;
    final targetId = h['targetBuilderId'] ?? h['targetOrganisationId'];
    final sourceId = h['sourceBuilderId'] ?? h['sourceOrganisationId'];
    final accepting = _accepting.contains(h['id'].toString());
    Widget endpoint(IconData icon, Color bg, Color fg, String caption, String name, String? detail) => Row(mainAxisSize: MainAxisSize.min, children: [
          Container(width: 38, height: 38, decoration: BoxDecoration(color: bg, borderRadius: BorderRadius.circular(10)), child: Icon(icon, size: 18, color: fg)),
          const SizedBox(width: 12),
          Flexible(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, mainAxisSize: MainAxisSize.min, children: [
              Text(caption, style: const TextStyle(fontSize: 12, color: DpColors.muted)),
              Text(name, maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w700, color: DpColors.text)),
              if (detail != null) Text(detail, maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 11.5, color: DpColors.muted)),
            ]),
          ),
        ]);
    return Container(
      key: ValueKey('handover-${h['id']}'),
      margin: const EdgeInsets.only(bottom: 12),
      padding: const EdgeInsets.symmetric(horizontal: 18, vertical: 16),
      decoration: BoxDecoration(color: Colors.white, borderRadius: BorderRadius.circular(14), border: Border.all(color: DpColors.border)),
      child: Row(children: [
        Expanded(child: Row(children: [
        Flexible(child: endpoint(Icons.work_outline, DpColors.tealSoft, DpColors.teal, 'Project', _name(h['projectId']), sourceId == null ? null : 'From ${_name(sourceId)}')),
        const Padding(
          padding: EdgeInsets.symmetric(horizontal: 16),
          child: Row(mainAxisSize: MainAxisSize.min, children: [
            Text('- - - -', style: TextStyle(color: DpColors.faint, letterSpacing: 1)),
            Icon(Icons.arrow_forward, size: 15, color: DpColors.faint),
            Text('- - - -', style: TextStyle(color: DpColors.faint, letterSpacing: 1)),
          ]),
        ),
        Flexible(child: endpoint(targetIsBuilder ? Icons.domain_outlined : Icons.corporate_fare_outlined, DpColors.indigoSoft, DpColors.indigo, targetIsBuilder ? 'Target builder' : 'Target organisation', _name(targetId), h['requestedAt'] == null ? null : 'Requested ${dpTimestamp(h['requestedAt'])}')),
        ])),
        const SizedBox(width: 16),
        DpStatusPill(completed ? 'Accepted' : dpTitleCase(h['status']?.toString()), tone: pending ? DpTone.warning : completed ? DpTone.success : DpTone.neutral),
        if (_canAccept(h)) ...[
          const SizedBox(width: 12),
          SizedBox(
            height: 38,
            child: FilledButton.icon(
              onPressed: accepting ? null : () => _accept(h),
              icon: const Icon(Icons.check, size: 16),
              label: Text(accepting ? 'Accepting…' : 'Accept'),
              style: FilledButton.styleFrom(backgroundColor: DpColors.teal, shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10))),
            ),
          ),
        ],
      ]),
    );
  }

  @override
  Widget build(BuildContext context) {
    final items = _items.map((e) => Map<String, dynamic>.from(e as Map)).toList();
    final pending = items.where((h) => h['status'] == 'Pending').length;
    final accepted = items.where((h) => h['status'] == 'Completed' || h['status'] == 'Accepted').length;
    final visible = items.where((h) => _tab == 'all' || (_tab == 'pending' ? h['status'] == 'Pending' : (h['status'] == 'Completed' || h['status'] == 'Accepted'))).toList();
    return DpPage(
      eyebrow: 'Properties',
      title: 'Project Handover',
      subtitle: 'Transfer project ownership between businesses, with a clear approval trail',
      actions: [
        DpRefreshButton(onPressed: _loading ? null : _load),
        DpPrimaryButton(
          label: 'Request',
          icon: Icons.add,
          onPressed: _loading || _failed || _targets.isEmpty || _projects.isEmpty ? null : _request,
          disabledReason: 'A project and an eligible target business are required',
        ),
      ],
      children: [
        Align(
          alignment: Alignment.centerLeft,
          child: DpFilterTabs(
            tabs: [DpTab('pending', 'Pending', pending), DpTab('accepted', 'Accepted', accepted), DpTab('all', 'All requests', items.length)],
            selected: _tab,
            onChanged: (v) => setState(() => _tab = v),
          ),
        ),
        const SizedBox(height: 18),
        if (_loading)
          const DpLoading()
        else if (_failed)
          DpError(message: 'Could not load handovers.', onRetry: _load)
        else if (visible.isEmpty)
          Container(
            padding: const EdgeInsets.symmetric(vertical: 40),
            decoration: BoxDecoration(color: Colors.white, borderRadius: BorderRadius.circular(14), border: Border.all(color: DpColors.border)),
            child: DpEmpty(message: items.isEmpty ? 'No handover requests in this workspace.' : 'No ${_tab == 'pending' ? 'pending' : 'accepted'} handover requests.'),
          )
        else
          for (final h in visible) _card(h),
      ],
    );
  }
}
