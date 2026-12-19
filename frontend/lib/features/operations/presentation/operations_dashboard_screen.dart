import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'package:saark_bms_frontend/features/auth/state/auth_provider.dart';
import 'package:saark_bms_frontend/shared/ui/status_badge.dart';

class OperationsDashboardScreen extends StatefulWidget {
  final String? societyId;
  const OperationsDashboardScreen({super.key, this.societyId});

  @override
  State<OperationsDashboardScreen> createState() =>
      _OperationsDashboardScreenState();
}

class _OperationsDashboardScreenState extends State<OperationsDashboardScreen> {
  bool _loading = true;
  List<dynamic> _tasks = [];

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    if (!mounted) return;
    setState(() => _loading = true);
    try {
      final res = await context.read<AuthProvider>().api.get(
          widget.societyId == null
              ? '/complaints'
              : '/complaints?societyId=${widget.societyId}');
      if (!mounted) return;
      setState(() {
        _tasks = res as List<dynamic>;
        _loading = false;
      });
    } catch (_) {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _updateStatus(String id, String status) async {
    await context.read<AuthProvider>().api.patch('/complaints/$id/status', {
      'status': status,
    });
    _load();
  }

  @override
  Widget build(BuildContext context) {
    final auth = context.watch<AuthProvider>();
    const navy = Color(0xFF0D2432);
    const teal = Color(0xFF0D9488);

    return Scaffold(
      backgroundColor: const Color(0xFFEFF3F7),
      appBar: AppBar(
        backgroundColor: navy,
        foregroundColor: Colors.white,
        title: const Text('SAARK BMS • Operations Workspace'),
        actions: [
          IconButton(icon: const Icon(Icons.refresh), onPressed: _load),
          IconButton(icon: const Icon(Icons.logout), onPressed: auth.logout),
        ],
      ),
      body: _loading
          ? const Center(child: CircularProgressIndicator())
          : ListView.builder(
              padding: const EdgeInsets.all(20),
              itemCount: _tasks.length,
              itemBuilder: (_, i) {
                final t = _tasks[i];
                return Card(
                  margin: const EdgeInsets.only(bottom: 10),
                  child: ListTile(
                    leading: const Icon(Icons.build_outlined, color: teal),
                    title: Text('${t['category']} (${t['priority']})'),
                    subtitle: Text(t['description'] ?? ''),
                    trailing: Row(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        StatusBadge(
                          label: t['status'] ?? 'Submitted',
                          color: t['status'] == 'Resolved'
                              ? Colors.green
                              : Colors.orange,
                        ),
                        const SizedBox(width: 8),
                        PopupMenuButton<String>(
                          onSelected: (s) => _updateStatus(t['id'], s),
                          itemBuilder: (_) => const [
                            PopupMenuItem(
                                value: 'In progress',
                                child: Text('Mark In Progress')),
                            PopupMenuItem(
                                value: 'Resolved', child: Text('Mark Resolved')),
                          ],
                        ),
                      ],
                    ),
                  ),
                );
              },
            ),
    );
  }
}
