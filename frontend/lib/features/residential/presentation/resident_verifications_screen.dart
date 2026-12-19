import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'package:saark_bms_frontend/features/auth/state/auth_provider.dart';

class ResidentVerificationsScreen extends StatefulWidget {
  final String? societyId;

  const ResidentVerificationsScreen({super.key, this.societyId});

  @override
  State<ResidentVerificationsScreen> createState() =>
      _ResidentVerificationsScreenState();
}

class _ResidentVerificationsScreenState
    extends State<ResidentVerificationsScreen> {
  List<Map<String, dynamic>> _regs = [];
  List<Map<String, dynamic>> _towers = [];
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
      final regs =
          List<dynamic>.from(await api.get('/society-ops/registrations$q'));
      final towers = List<dynamic>.from(await api.get('/towers$q'));
      if (!mounted) return;
      setState(() {
        _regs = regs.map((e) => Map<String, dynamic>.from(e)).toList();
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

  Future<void> _verifyAndAssignDialog(Map<String, dynamic> reg) async {
    if (_towers.isEmpty) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Please create a Tower first.')),
      );
      return;
    }
    String selectedTowerId =
        reg['requestedTowerId']?.toString() ?? _towers.first['id'].toString();
    if (!_towers.any((t) => t['id'].toString() == selectedTowerId)) {
      selectedTowerId = _towers.first['id'].toString();
    }
    final flatCtrl =
        TextEditingController(text: reg['flatNumber']?.toString() ?? '');

    await showDialog(
      context: context,
      builder: (dCtx) => StatefulBuilder(
        builder: (ctx, setDlg) => AlertDialog(
          title: const Text('Verify Resident & Assign Tower'),
          content: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text('Resident: ${reg['fullName']} (@${reg['username']})',
                  style: const TextStyle(fontWeight: FontWeight.bold)),
              Text('Email: ${reg['email']}',
                  style: const TextStyle(fontSize: 12)),
              const SizedBox(height: 12),
              DropdownButtonFormField<String>(
                initialValue: selectedTowerId,
                decoration: const InputDecoration(
                  labelText: 'Assign Tower *',
                  border: OutlineInputBorder(),
                ),
                items: _towers
                    .map((t) => DropdownMenuItem(
                          value: t['id'].toString(),
                          child: Text(t['name'] ?? 'Tower'),
                        ))
                    .toList(),
                onChanged: (v) =>
                    setDlg(() => selectedTowerId = v ?? selectedTowerId),
              ),
              const SizedBox(height: 10),
              TextField(
                controller: flatCtrl,
                decoration: const InputDecoration(
                  labelText: 'Flat Number',
                  border: OutlineInputBorder(),
                ),
              ),
            ],
          ),
          actions: [
            TextButton(
                onPressed: () => Navigator.pop(dCtx),
                child: const Text('Cancel')),
            FilledButton(
              onPressed: () async {
                Navigator.pop(dCtx);
                await _submitVerify(
                    reg['id'], 'verify', selectedTowerId, flatCtrl.text.trim());
              },
              child: const Text('Verify & Activate'),
            ),
          ],
        ),
      ),
    );
  }

  Future<void> _submitVerify(
      String id, String action, String? towerId, String? flatNumber) async {
    try {
      await context.read<AuthProvider>().api.patch(
        '/society-ops/registrations/$id/verify',
        {
          'action': action,
          if (towerId != null) 'towerId': towerId,
          if (flatNumber != null && flatNumber.isNotEmpty)
            'flatNumber': flatNumber,
        },
      );
      _load();
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context)
          .showSnackBar(SnackBar(content: Text(e.toString())));
    }
  }

  @override
  Widget build(BuildContext context) {
    return Column(
      children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(20, 16, 20, 8),
          child: Row(
            children: [
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text('Resident Registrations & Verifications',
                        style: Theme.of(context)
                            .textTheme
                            .headlineSmall
                            ?.copyWith(fontWeight: FontWeight.bold)),
                    Text(
                      'Verify new resident profiles and assign their related tower',
                      style:
                          TextStyle(fontSize: 12, color: Colors.grey.shade600),
                    ),
                  ],
                ),
              ),
              IconButton(onPressed: _load, icon: const Icon(Icons.refresh)),
            ],
          ),
        ),
        Expanded(
          child: _loading
              ? const Center(child: CircularProgressIndicator())
              : _regs.isEmpty
                  ? const Center(child: Text('No resident registrations yet.'))
                  : ListView.builder(
                      padding: const EdgeInsets.all(20),
                      itemCount: _regs.length,
                      itemBuilder: (ctx, i) {
                        final r = _regs[i];
                        final st = (r['status'] ?? 'pending').toString();
                        final col = st == 'verified'
                            ? Colors.green
                            : st == 'rejected'
                                ? Colors.red
                                : Colors.orange;
                        return Card(
                          margin: const EdgeInsets.only(bottom: 10),
                          child: ListTile(
                            leading: CircleAvatar(
                              backgroundColor: col.withValues(alpha: 0.15),
                              child: Icon(
                                st == 'verified'
                                    ? Icons.verified_user
                                    : st == 'rejected'
                                        ? Icons.block
                                        : Icons.person_search,
                                color: col,
                              ),
                            ),
                            title: Row(
                              children: [
                                Text(r['fullName'] ?? '',
                                    style: const TextStyle(
                                        fontWeight: FontWeight.bold)),
                                const SizedBox(width: 8),
                                Chip(
                                  label: Text(st.toUpperCase(),
                                      style: TextStyle(
                                          fontSize: 10,
                                          fontWeight: FontWeight.bold,
                                          color: col)),
                                  backgroundColor: col.withValues(alpha: 0.12),
                                  side: BorderSide.none,
                                  visualDensity: VisualDensity.compact,
                                ),
                              ],
                            ),
                            subtitle: Text(
                              'Username: ${r['username']} • Email: ${r['email']} • Phone: ${r['contactNumber'] ?? '-'}\n'
                              'Flat: ${r['flatNumber'] ?? '-'} • '
                              '${st == 'verified' ? 'Assigned Tower: ${r['assignedTowerName'] ?? '-'}' : 'Requested Tower: ${r['requestedTowerName'] ?? '-'}'}',
                            ),
                            isThreeLine: true,
                            trailing: st == 'pending'
                                ? Wrap(
                                    spacing: 6,
                                    children: [
                                      FilledButton(
                                        onPressed: () =>
                                            _verifyAndAssignDialog(r),
                                        child: const Text('Verify & Assign'),
                                      ),
                                      OutlinedButton(
                                        style: OutlinedButton.styleFrom(
                                            foregroundColor: Colors.red),
                                        onPressed: () => _submitVerify(
                                            r['id'], 'reject', null, null),
                                        child: const Text('Reject'),
                                      ),
                                    ],
                                  )
                                : null,
                          ),
                        );
                      },
                    ),
        ),
      ],
    );
  }
}
