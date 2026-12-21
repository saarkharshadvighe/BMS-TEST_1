import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'package:saark_bms_frontend/features/auth/state/auth_provider.dart';
import 'package:saark_bms_frontend/shared/ui/business_dashboard_kit.dart';

class JoinRequestsScreen extends StatefulWidget {
  /// Called with the number of PENDING requests after every (re)load, so the
  /// sidebar badge and Overview stay in step after Approve / Reject.
  final ValueChanged<int>? onPendingCount;
  const JoinRequestsScreen({super.key, this.onPendingCount});

  @override
  State<JoinRequestsScreen> createState() => _JoinRequestsScreenState();
}

class _JoinRequestsScreenState extends State<JoinRequestsScreen> {
  List<Map<String, dynamic>> _items = [];
  bool _loading = true;
  String? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final res = await context.read<AuthProvider>().api.get('/distributor/join-requests');
      if (!mounted) return;
      setState(() {
        _items = List<Map<String, dynamic>>.from(
          (res as List? ?? []).map((e) => Map<String, dynamic>.from(e as Map)),
        );
        _loading = false;
      });
      widget.onPendingCount?.call(_items.where((r) => r['status']?.toString().toUpperCase() == 'PENDING').length);
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _error = e.toString();
        _loading = false;
      });
    }
  }

  Future<void> _approve(String id, String businessName) async {
    try {
      await context.read<AuthProvider>().api.post('/distributor/join-requests/$id/approve', {});
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text('$businessName approved.')),
      );
      _load();
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.toString())));
      }
    }
  }

  Future<void> _reject(String id, String businessName) async {
    final reasonCtrl = TextEditingController();
    final confirm = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text('Reject $businessName'),
        content: TextField(
          controller: reasonCtrl,
          decoration: const InputDecoration(
            labelText: 'Reason (optional)',
            border: OutlineInputBorder(),
          ),
        ),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Cancel')),
          FilledButton(
            onPressed: () => Navigator.pop(ctx, true),
            child: const Text('Reject'),
          ),
        ],
      ),
    );
    if (confirm != true) {
      reasonCtrl.dispose();
      return;
    }
    try {
      await context.read<AuthProvider>().api.post(
        '/distributor/join-requests/$id/reject',
        {'reason': reasonCtrl.text.trim()},
      );
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text('$businessName rejected.')),
      );
      _load();
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.toString())));
      }
    } finally {
      reasonCtrl.dispose();
    }
  }

  @override
  Widget build(BuildContext context) {
    if (_loading) return const Center(child: CircularProgressIndicator());
    if (_error != null) {
      return BmsHonestState(
        icon: Icons.error_outline,
        title: 'Unable to load join requests',
        message: _error!,
      );
    }
    if (_items.isEmpty) {
      return const BmsHonestState(
        icon: Icons.inbox_outlined,
        title: 'No Join Requests',
        message: 'No businesses have requested to join your network yet.',
      );
    }

    return ListView.builder(
      padding: const EdgeInsets.all(16),
      itemCount: _items.length,
      itemBuilder: (_, i) {
        final r = _items[i];
        final pending = r['status'] == 'PENDING';
        return Card(
          margin: const EdgeInsets.only(bottom: 10),
          child: ListTile(
            title: Text(
              '${r['businessName']} (${r['businessType'] == 'BUILDER' ? 'Builder' : 'Organisation'})',
              style: const TextStyle(fontWeight: FontWeight.w600),
            ),
            subtitle: Text(
              '${r['city']} • ${r['applicantName']} (${r['applicantEmail']}, ${r['applicantPhone']})',
            ),
            trailing: pending
                ? Wrap(
                    spacing: 8,
                    children: [
                      OutlinedButton(
                        onPressed: () => _reject(r['id'].toString(), r['businessName'].toString()),
                        child: const Text('Reject'),
                      ),
                      FilledButton(
                        onPressed: () => _approve(r['id'].toString(), r['businessName'].toString()),
                        child: const Text('Approve'),
                      ),
                    ],
                  )
                : BmsStatusBadge.fromStatus(r['status'].toString()),
          ),
        );
      },
    );
  }
}
