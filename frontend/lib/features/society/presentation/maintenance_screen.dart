import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'package:saark_bms_frontend/features/auth/state/auth_provider.dart';

class MaintenanceScreen extends StatefulWidget {
  final String? societyId;
  final bool createOnOpen;
  final String? organisationId;
  final String? builderId;
  const MaintenanceScreen({super.key, this.createOnOpen = false, this.societyId, this.organisationId, this.builderId});
  @override State<MaintenanceScreen> createState() => _MaintenanceScreenState();
}

class _MaintenanceScreenState extends State<MaintenanceScreen> {
  List<dynamic> _tasks = [], _staff = [], _societies = [];
  String? _selectedSocietyId;
  bool _loading = true;
  String? _error;

  @override
  void initState() {
    super.initState();
    _load().then((_) {
      if (mounted && widget.createOnOpen && _error == null) _create();
    });
  }
  Future<void> _load() async {
    if (!mounted) return;
    setState(() { _loading = true; _error = null; });
    try {
      final api = context.read<AuthProvider>().api;
      final societies = await api.get(widget.builderId != null
          ? '/societies?builderId=${Uri.encodeQueryComponent(widget.builderId!)}'
          : widget.organisationId != null
              ? '/societies?organisationId=${Uri.encodeQueryComponent(widget.organisationId!)}'
              : '/societies');
      final rows = List<dynamic>.from(societies).where((s) => widget.societyId == null || s['id'] == widget.societyId).toList();
      _selectedSocietyId ??= widget.societyId ??
          (rows.isNotEmpty ? rows.first['id']?.toString() : null);
      if (_selectedSocietyId == null) throw StateError('No authorized society is available');
      final query = '?societyId=${Uri.encodeQueryComponent(_selectedSocietyId!)}';
      final tasks = await api.get('/maintenance$query');
      final staff = await api.get('/staff?societyId=${Uri.encodeQueryComponent(_selectedSocietyId!)}');
      if (mounted) setState(() { _societies = rows; _tasks = List<dynamic>.from(tasks); _staff = List<dynamic>.from(staff); _loading = false; });
    } catch (e) { if (mounted) setState(() { _error = e.toString(); _loading = false; }); }
  }

  Future<void> _create() async {
    final title = TextEditingController();
    final society = TextEditingController(text: _selectedSocietyId);
    String priority = 'Normal';
    await showDialog(context: context, builder: (ctx) => StatefulBuilder(builder: (ctx, setDialog) => AlertDialog(
      title: const Text('Create maintenance task'),
      content: Column(mainAxisSize: MainAxisSize.min, children: [
        DropdownButtonFormField<String>(initialValue: _selectedSocietyId, decoration: const InputDecoration(labelText: 'Society'), items: _societies.map((raw) { final s = Map<String, dynamic>.from(raw); return DropdownMenuItem<String>(value: s['id']?.toString(), child: Text(s['name']?.toString() ?? s['id'].toString())); }).toList(), onChanged: (v) { society.text = v ?? ''; setDialog(() => _selectedSocietyId = v); }),
        TextField(controller: title, decoration: const InputDecoration(labelText: 'Task title *')),
        DropdownButtonFormField<String>(initialValue: priority, decoration: const InputDecoration(labelText: 'Priority'), items: const [DropdownMenuItem(value: 'Low', child: Text('Low')), DropdownMenuItem(value: 'Normal', child: Text('Normal')), DropdownMenuItem(value: 'High', child: Text('High')), DropdownMenuItem(value: 'Urgent', child: Text('Urgent'))], onChanged: (v) => setDialog(() => priority = v ?? priority)),
      ]),
      actions: [TextButton(onPressed: () => Navigator.pop(ctx), child: const Text('Cancel')), FilledButton(onPressed: () async { try { await context.read<AuthProvider>().api.post('/maintenance', {'societyId': society.text.trim(), 'title': title.text.trim(), 'priority': priority}); if (ctx.mounted) Navigator.pop(ctx); _load(); } catch (e) { if (ctx.mounted) ScaffoldMessenger.of(ctx).showSnackBar(SnackBar(content: Text(e.toString()))); } }, child: const Text('Create'))],
    )));
  }

  Future<void> _assign(Map<String, dynamic> task) async {
    String? selected;
    await showDialog(context: context, builder: (ctx) => StatefulBuilder(builder: (ctx, setDialog) => AlertDialog(
      title: const Text('Assign task'),
      content: DropdownButtonFormField<String>(decoration: const InputDecoration(labelText: 'Staff / Technician'), items: _staff.map((raw) { final s = Map<String, dynamic>.from(raw); return DropdownMenuItem<String>(value: s['id']?.toString(), child: Text('${s['role'] ?? 'Staff'} — ${s['userId'] ?? '-'}')); }).toList(), onChanged: (v) => setDialog(() => selected = v)),
      actions: [TextButton(onPressed: () => Navigator.pop(ctx), child: const Text('Cancel')), FilledButton(onPressed: selected == null ? null : () async { try { await context.read<AuthProvider>().api.post('/maintenance/${task['id']}/assign', {'staffAssignmentId': selected}); if (ctx.mounted) Navigator.pop(ctx); _load(); } catch (e) { if (ctx.mounted) ScaffoldMessenger.of(ctx).showSnackBar(SnackBar(content: Text(e.toString()))); } }, child: const Text('Assign'))],
    )));
  }

  Future<void> _progress(Map<String, dynamic> task) async {
    final value = TextEditingController(text: '${task['progressPercent'] ?? 0}');
    String status = task['status']?.toString() ?? 'In Progress';
    await showDialog(context: context, builder: (ctx) => StatefulBuilder(builder: (ctx, setDialog) => AlertDialog(
      title: const Text('Update task progress'),
      content: Column(mainAxisSize: MainAxisSize.min, children: [TextField(controller: value, keyboardType: TextInputType.number, decoration: const InputDecoration(labelText: 'Progress (0–100)')), DropdownButtonFormField<String>(initialValue: status, items: const [DropdownMenuItem(value: 'Assigned', child: Text('Assigned')), DropdownMenuItem(value: 'In Progress', child: Text('In Progress')), DropdownMenuItem(value: 'Completed', child: Text('Completed'))], onChanged: (v) => setDialog(() => status = v ?? status))]),
      actions: [TextButton(onPressed: () => Navigator.pop(ctx), child: const Text('Cancel')), FilledButton(onPressed: () async { try { await context.read<AuthProvider>().api.patch('/maintenance/${task['id']}/progress', {'status': status, 'progressPercent': int.parse(value.text)}); if (ctx.mounted) Navigator.pop(ctx); _load(); } catch (e) { if (ctx.mounted) ScaffoldMessenger.of(ctx).showSnackBar(SnackBar(content: Text(e.toString()))); } }, child: const Text('Save'))],
    )));
  }

  Future<void> _verify(Map<String, dynamic> task, bool approved) async { try { await context.read<AuthProvider>().api.post('/maintenance/${task['id']}/verify', {'approved': approved}); _load(); } catch (e) { if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.toString()))); } }

  @override Widget build(BuildContext context) => Column(children: [
    Padding(
      padding: const EdgeInsets.all(16),
      child: Wrap(
        spacing: 10,
        runSpacing: 10,
        crossAxisAlignment: WrapCrossAlignment.center,
        children: [
          Text('Maintenance Tasks', style: Theme.of(context).textTheme.titleLarge),
          if (_societies.isNotEmpty)
            SizedBox(
              width: 240,
              child: DropdownButtonFormField<String>(
                isExpanded: true,
                key: ValueKey(_selectedSocietyId),
                initialValue: _selectedSocietyId,
                decoration: const InputDecoration(
                  labelText: 'Society',
                  isDense: true,
                  border: OutlineInputBorder(),
                ),
                items: _societies.map((raw) {
                  final s = Map<String, dynamic>.from(raw);
                  return DropdownMenuItem<String>(
                    value: s['id']?.toString(),
                    child: Text(
                      s['name']?.toString() ?? s['id'].toString(),
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                    ),
                  );
                }).toList(),
                onChanged: (v) {
                  if (v == null || v == _selectedSocietyId) return;
                  setState(() => _selectedSocietyId = v);
                  _load();
                },
              ),
            ),
          IconButton(onPressed: _load, icon: const Icon(Icons.refresh)),
          FilledButton.icon(
            onPressed: _selectedSocietyId == null ? null : _create,
            icon: const Icon(Icons.add),
            label: const Text('Create Task'),
          ),
        ],
      ),
    ),
    if (_error != null)
      Expanded(
        child: Center(
          child: Padding(
            padding: const EdgeInsets.all(24),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                Text(_error!, style: const TextStyle(color: Colors.red), textAlign: TextAlign.center),
                const SizedBox(height: 12),
                OutlinedButton.icon(onPressed: _load, icon: const Icon(Icons.refresh), label: const Text('Retry')),
              ],
            ),
          ),
        ),
      )
    else
      Expanded(child: _loading ? const Center(child: CircularProgressIndicator()) : _tasks.isEmpty ? const Center(child: Text('No maintenance tasks.')) : ListView.builder(padding: const EdgeInsets.symmetric(horizontal: 16), itemCount: _tasks.length, itemBuilder: (_, i) { final t = Map<String, dynamic>.from(_tasks[i]); final completed = t['status'] == 'Completed'; return Card(child: ListTile(leading: const Icon(Icons.build_outlined), title: Text(t['title']?.toString() ?? '-'), subtitle: Text('${t['status']} • ${t['priority']} • ${t['progressPercent'] ?? 0}%'), trailing: Wrap(spacing: 2, children: [IconButton(tooltip: 'Assign', onPressed: _staff.isEmpty ? null : () => _assign(t), icon: const Icon(Icons.person_add_alt_1)), IconButton(tooltip: 'Progress', onPressed: () => _progress(t), icon: const Icon(Icons.percent)), if (completed) IconButton(tooltip: 'Verify', onPressed: () => _verify(t, true), icon: const Icon(Icons.verified_outlined))]))); }))
  ]);
}
