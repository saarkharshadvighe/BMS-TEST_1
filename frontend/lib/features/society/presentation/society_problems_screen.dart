import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'package:saark_bms_frontend/features/auth/state/auth_provider.dart';
import 'package:saark_bms_frontend/shared/ui/responsive_form_page.dart';

class SocietyProblemsScreen extends StatefulWidget {
  final String? societyId;

  const SocietyProblemsScreen({super.key, this.societyId});

  @override
  State<SocietyProblemsScreen> createState() => _SocietyProblemsScreenState();
}

class _SocietyProblemsScreenState extends State<SocietyProblemsScreen> {
  List<Map<String, dynamic>> _problems = [];
  List<Map<String, dynamic>> _staff = [];
  List<Map<String, dynamic>> _towers = [];
  String _statusFilter = 'all';
  bool _loading = true;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() => _loading = true);
    try {
      final api = context.read<AuthProvider>().api;
      final q = widget.societyId != null ? '?societyId=${widget.societyId}' : '';
      final probs = List<dynamic>.from(await api.get('/society-ops/problems$q'));
      final staff = List<dynamic>.from(await api.get('/society-ops/staff$q'));
      final towers = List<dynamic>.from(await api.get('/towers$q'));
      if (!mounted) return;
      setState(() {
        _problems = probs.map((e) => Map<String, dynamic>.from(e)).toList();
        _staff = staff.map((e) => Map<String, dynamic>.from(e)).toList();
        _towers = towers.map((e) => Map<String, dynamic>.from(e)).toList();
        _loading = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() => _loading = false);
      ScaffoldMessenger.of(context)
          .showSnackBar(SnackBar(content: Text(e.toString())));
    }
  }

  Future<void> _openCreateProblemDialog() async {
    final formKey = GlobalKey<FormState>();
    final title = TextEditingController();
    final desc = TextEditingController();
    final flat = TextEditingController();
    String category = 'plumbing';
    String? towerId = _towers.isNotEmpty ? _towers.first['id']?.toString() : null;

    await showResponsiveForm(
      context: context,
      title: 'Report Society / Resident Issue',
      submitLabel: 'Submit Issue',
      maxWidth: 460,
      builder: (ctx, setDlgState, _) => Form(
        key: formKey,
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            TextFormField(
              controller: title,
              decoration: const InputDecoration(labelText: 'Issue Title *'),
              validator: (v) => (v == null || v.trim().isEmpty) ? 'Required' : null,
            ),
            const SizedBox(height: 10),
            DropdownButtonFormField<String>(
              initialValue: category,
              decoration: const InputDecoration(labelText: 'Category'),
              items: const [
                DropdownMenuItem(value: 'plumbing', child: Text('Plumbing')),
                DropdownMenuItem(value: 'water', child: Text('Water Supply')),
                DropdownMenuItem(value: 'electrical', child: Text('Electrical')),
                DropdownMenuItem(value: 'security', child: Text('Security')),
                DropdownMenuItem(value: 'cleanliness', child: Text('Cleanliness')),
                DropdownMenuItem(value: 'other', child: Text('Other')),
              ],
              onChanged: (v) => setDlgState(() => category = v ?? 'other'),
            ),
            const SizedBox(height: 10),
            if (_towers.isNotEmpty)
              DropdownButtonFormField<String>(
                initialValue: towerId,
                decoration: const InputDecoration(labelText: 'Tower'),
                items: _towers
                    .map((t) => DropdownMenuItem(
                          value: t['id'].toString(),
                          child: Text(t['name'] ?? 'Tower'),
                        ))
                    .toList(),
                onChanged: (v) => setDlgState(() => towerId = v),
              ),
            const SizedBox(height: 10),
            TextFormField(
              controller: flat,
              decoration: const InputDecoration(labelText: 'Flat Number (optional)'),
            ),
            const SizedBox(height: 10),
            TextFormField(
              controller: desc,
              maxLines: 3,
              decoration: const InputDecoration(labelText: 'Description *'),
              validator: (v) => (v == null || v.trim().isEmpty) ? 'Required' : null,
            ),
          ],
        ),
      ),
      onSubmit: (ctx) async {
        if (!formKey.currentState!.validate()) return;
        try {
          await context.read<AuthProvider>().api.post('/society-ops/problems', {
            if (widget.societyId != null) 'societyId': widget.societyId,
            'title': title.text.trim(),
            'description': desc.text.trim(),
            'category': category,
            'towerId': towerId,
            'flatNumber': flat.text.trim(),
          });
          if (ctx.mounted) Navigator.pop(ctx);
          _load();
        } catch (e) {
          if (ctx.mounted) {
            ScaffoldMessenger.of(ctx)
                .showSnackBar(SnackBar(content: Text(e.toString())));
          }
        }
      },
    );
  }

  Future<void> _doAction(String id, String action,
      {String? staffId, String? note}) async {
    try {
      await context.read<AuthProvider>().api.patch(
        '/society-ops/problems/$id/action',
        {
          'action': action,
          if (staffId != null) 'assignedStaffId': staffId,
          if (note != null) 'resolutionNote': note,
        },
      );
      _load();
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context)
          .showSnackBar(SnackBar(content: Text(e.toString())));
    }
  }

  Future<void> _assignStaffDialog(Map<String, dynamic> problem) async {
    if (_staff.isEmpty) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Please register staff first.')),
      );
      return;
    }
    String selectedStaffId = _staff.first['id'].toString();
    await showDialog(
      context: context,
      builder: (dCtx) => StatefulBuilder(
        builder: (ctx, setDlg) => AlertDialog(
          title: const Text('Assign Issue to Staff'),
          content: DropdownButtonFormField<String>(
            initialValue: selectedStaffId,
            items: _staff
                .map((s) => DropdownMenuItem(
                      value: s['id'].toString(),
                      child: Text('${s['fullName']} (${s['staffRole']})'),
                    ))
                .toList(),
            onChanged: (v) => setDlg(() => selectedStaffId = v ?? selectedStaffId),
          ),
          actions: [
            TextButton(
                onPressed: () => Navigator.pop(dCtx),
                child: const Text('Cancel')),
            FilledButton(
              onPressed: () {
                Navigator.pop(dCtx);
                _doAction(problem['id'], 'assign', staffId: selectedStaffId);
              },
              child: const Text('Assign'),
            ),
          ],
        ),
      ),
    );
  }

  Future<void> _noteDialog(String id, String action, String title) async {
    final noteCtrl = TextEditingController();
    await showDialog(
      context: context,
      builder: (dCtx) => AlertDialog(
        title: Text(title),
        content: TextField(
          controller: noteCtrl,
          maxLines: 2,
          decoration: const InputDecoration(labelText: 'Note / Reason (optional)'),
        ),
        actions: [
          TextButton(
              onPressed: () => Navigator.pop(dCtx), child: const Text('Cancel')),
          FilledButton(
            onPressed: () {
              Navigator.pop(dCtx);
              _doAction(id, action, note: noteCtrl.text.trim());
            },
            child: const Text('Confirm'),
          ),
        ],
      ),
    );
  }

  Color _statusColor(String st) {
    switch (st) {
      case 'verified':
        return Colors.blue;
      case 'assigned':
        return Colors.indigo;
      case 'solved':
        return Colors.green;
      case 'rejected':
        return Colors.red;
      case 'escalated_to_org':
        return Colors.purple;
      default:
        return Colors.orange;
    }
  }

  @override
  Widget build(BuildContext context) {
    final auth = context.watch<AuthProvider>();
    final canManage = auth.isSuperAdmin || auth.isSocietyManager;
    final filtered = _statusFilter == 'all'
        ? _problems
        : _problems.where((p) => p['status'] == _statusFilter).toList();

    return Column(
      children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(20, 16, 20, 8),
          child: Wrap(
            spacing: 12,
            runSpacing: 8,
            alignment: WrapAlignment.spaceBetween,
            crossAxisAlignment: WrapCrossAlignment.center,
            children: [
              Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text('Society Problems & Resident Issues',
                      style: Theme.of(context)
                          .textTheme
                          .headlineSmall
                          ?.copyWith(fontWeight: FontWeight.bold)),
                  Text(
                    'Verify resident issues, assign to staff, solve, reject, or pass to Organisation',
                    style: TextStyle(fontSize: 12, color: Colors.grey.shade600),
                  ),
                ],
              ),
              Row(
                mainAxisSize: MainAxisSize.min,
                children: [
                  IconButton(onPressed: _load, icon: const Icon(Icons.refresh)),
                  FilledButton.icon(
                    onPressed: _openCreateProblemDialog,
                    icon: const Icon(Icons.add_alert_outlined),
                    label: const Text('Report Issue'),
                  ),
                ],
              ),
            ],
          ),
        ),
        SingleChildScrollView(
          scrollDirection: Axis.horizontal,
          padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 4),
          child: Row(
            children: [
              'all',
              'pending',
              'verified',
              'assigned',
              'solved',
              'rejected',
              'escalated_to_org',
            ].map((st) {
              return Padding(
                padding: const EdgeInsets.only(right: 6),
                child: ChoiceChip(
                  label: Text(st.replaceAll('_', ' ').toUpperCase(),
                      style: const TextStyle(fontSize: 11)),
                  selected: _statusFilter == st,
                  onSelected: (_) => setState(() => _statusFilter = st),
                ),
              );
            }).toList(),
          ),
        ),
        Expanded(
          child: _loading
              ? const Center(child: CircularProgressIndicator())
              : filtered.isEmpty
                  ? const Center(child: Text('No society problems found.'))
                  : ListView.builder(
                      padding: const EdgeInsets.all(20),
                      itemCount: filtered.length,
                      itemBuilder: (ctx, i) {
                        final p = filtered[i];
                        final st = (p['status'] ?? 'pending').toString();
                        final col = _statusColor(st);
                        return Card(
                          margin: const EdgeInsets.only(bottom: 12),
                          child: Padding(
                            padding: const EdgeInsets.all(14),
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Row(
                                  mainAxisAlignment:
                                      MainAxisAlignment.spaceBetween,
                                  children: [
                                    Expanded(
                                      child: Text(
                                        p['title'] ?? '',
                                        style: const TextStyle(
                                            fontWeight: FontWeight.bold,
                                            fontSize: 15),
                                      ),
                                    ),
                                    Chip(
                                      label: Text(
                                        st.replaceAll('_', ' ').toUpperCase(),
                                        style: TextStyle(
                                            fontSize: 10,
                                            fontWeight: FontWeight.bold,
                                            color: col),
                                      ),
                                      backgroundColor:
                                          col.withValues(alpha: 0.12),
                                      side: BorderSide.none,
                                      visualDensity: VisualDensity.compact,
                                    ),
                                  ],
                                ),
                                const SizedBox(height: 4),
                                Text(p['description'] ?? ''),
                                const SizedBox(height: 6),
                                Text(
                                  'Category: ${p['category'] ?? 'other'}'
                                  '${p['towerName'] != null ? ' • Tower: ${p['towerName']}' : ''}'
                                  '${p['flatNumber'] != null && p['flatNumber'].toString().isNotEmpty ? ' • Flat: ${p['flatNumber']}' : ''}'
                                  ' • By: ${p['reportedByName'] ?? '-'}',
                                  style: TextStyle(
                                      fontSize: 11,
                                      color: Colors.grey.shade600),
                                ),
                                if (p['assignedStaffName'] != null) ...[
                                  const SizedBox(height: 4),
                                  Text(
                                    'Assigned Staff: ${p['assignedStaffName']}',
                                    style: const TextStyle(
                                        fontSize: 12,
                                        fontWeight: FontWeight.w600,
                                        color: Colors.indigo),
                                  ),
                                ],
                                if (p['resolutionNote'] != null &&
                                    p['resolutionNote'].toString().isNotEmpty) ...[
                                  const SizedBox(height: 4),
                                  Text(
                                    'Note: ${p['resolutionNote']}',
                                    style: TextStyle(
                                        fontSize: 12,
                                        color: Colors.grey.shade700),
                                  ),
                                ],
                                if (canManage) ...[
                                  const Divider(height: 16),
                                  Wrap(
                                    spacing: 8,
                                    runSpacing: 6,
                                    children: [
                                      if (st == 'pending')
                                        OutlinedButton.icon(
                                          onPressed: () =>
                                              _doAction(p['id'], 'verify'),
                                          icon: const Icon(
                                              Icons.verified_outlined,
                                              size: 16),
                                          label: const Text('Verify'),
                                        ),
                                      OutlinedButton.icon(
                                        onPressed: () => _assignStaffDialog(p),
                                        icon: const Icon(
                                            Icons.engineering_outlined,
                                            size: 16),
                                        label: const Text('Assign Staff'),
                                      ),
                                      FilledButton.icon(
                                        onPressed: () => _noteDialog(p['id'],
                                            'solve', 'Mark Issue Solved'),
                                        icon: const Icon(Icons.check, size: 16),
                                        label: const Text('Solve'),
                                      ),
                                      OutlinedButton.icon(
                                        style: OutlinedButton.styleFrom(
                                            foregroundColor: Colors.red),
                                        onPressed: () => _noteDialog(
                                            p['id'], 'reject', 'Reject Issue'),
                                        icon: const Icon(Icons.close, size: 16),
                                        label: const Text('Reject'),
                                      ),
                                      OutlinedButton.icon(
                                        style: OutlinedButton.styleFrom(
                                            foregroundColor: Colors.purple),
                                        onPressed: () => _noteDialog(
                                            p['id'],
                                            'escalate',
                                            'Pass to Organisation'),
                                        icon: const Icon(Icons.forward,
                                            size: 16),
                                        label: const Text('Pass to Org'),
                                      ),
                                    ],
                                  ),
                                ],
                              ],
                            ),
                          ),
                        );
                      },
                    ),
        ),
      ],
    );
  }
}
