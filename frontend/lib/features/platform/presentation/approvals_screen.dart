import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:provider/provider.dart';
import 'package:saark_bms_frontend/features/auth/state/auth_provider.dart';
import 'package:saark_bms_frontend/shared/ui/status_badge.dart';

class ApprovalsScreen extends StatefulWidget {
  const ApprovalsScreen({super.key});

  @override
  State<ApprovalsScreen> createState() => _ApprovalsScreenState();
}

class _ApprovalsScreenState extends State<ApprovalsScreen> {
  bool _loading = true;
  List<dynamic> _apps = [];
  String _search = '';
  String _statusFilter = 'All';

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() => _loading = true);
    try {
      final res = await context
          .read<AuthProvider>()
          .api
          .get('/admin/distributor-applications');
      if (!mounted) return;
      setState(() {
        _apps = res as List<dynamic>;
        _loading = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() => _loading = false);
      ScaffoldMessenger.of(context)
          .showSnackBar(SnackBar(content: Text('Error: $e')));
    }
  }

  void _showApprovalResultDialog({
    required String companyName,
    required String distributorId,
    required String email,
    required String invitationStatus,
    String? devActivationToken,
  }) {
    showDialog(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Row(
          children: [
            Icon(Icons.check_circle, color: Color(0xFF0D9488)),
            SizedBox(width: 8),
            Text('Application Approved Successfully'),
          ],
        ),
        content: SizedBox(
          width: 440,
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text('Company: $companyName'),
              Text('Distributor ID: $distributorId'),
              Text('Registered Email: $email'),
              const Text('Account Status: Pending Activation'),
              Text('Invitation Status: $invitationStatus'),
              if (devActivationToken != null && devActivationToken.isNotEmpty) ...[
                const SizedBox(height: 12),
                const Text(
                  'Activation Token (use in Activate Invitation to set password & create Firebase login):',
                  style: TextStyle(fontSize: 12, fontWeight: FontWeight.w600),
                ),
                const SizedBox(height: 6),
                Container(
                  padding: const EdgeInsets.all(8),
                  decoration: BoxDecoration(
                    color: const Color(0xFFF1F5F9),
                    borderRadius: BorderRadius.circular(6),
                  ),
                  child: Row(
                    children: [
                      Expanded(
                        child: SelectableText(
                          devActivationToken,
                          style: const TextStyle(
                              fontFamily: 'monospace', fontSize: 12),
                        ),
                      ),
                      IconButton(
                        tooltip: 'Copy Token',
                        icon: const Icon(Icons.copy, size: 16),
                        onPressed: () {
                          Clipboard.setData(
                              ClipboardData(text: devActivationToken));
                          ScaffoldMessenger.of(context).showSnackBar(
                            const SnackBar(
                                content: Text('Activation token copied!')),
                          );
                        },
                      ),
                    ],
                  ),
                ),
              ],
              const SizedBox(height: 12),
              const Text(
                'Test Inbox URL: http://localhost:8025',
                style: TextStyle(fontSize: 12, color: Color(0xFF64748B)),
              ),
            ],
          ),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx),
            child: const Text('Done'),
          ),
        ],
      ),
    );
  }

  void _openReview(Map<String, dynamic> app) {
    final remarksCtrl = TextEditingController(text: app['adminRemarks'] ?? '');
    showDialog(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text('Review: ${app['companyName']}'),
        content: SizedBox(
          width: 480,
          child: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text('Reference: ${app['referenceNumber'] ?? '-'}',
                    style: const TextStyle(fontWeight: FontWeight.bold)),
                const SizedBox(height: 8),
                Text('Contact: ${app['contactName']} (${app['contactEmail']})'),
                Text('Mobile: ${app['contactMobile']}'),
                Text('Region: ${app['operatingRegion']}'),
                Text('Status: ${app['status']}'),
                if ((app['gstNumber'] ?? '').toString().isNotEmpty)
                  Text('GST: ${app['gstNumber']}'),
                const SizedBox(height: 14),
                TextField(
                  controller: remarksCtrl,
                  decoration: const InputDecoration(
                    labelText: 'Administrator Remarks / Rejection Reason',
                    border: OutlineInputBorder(),
                  ),
                  maxLines: 2,
                ),
              ],
            ),
          ),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx),
            child: const Text('Close'),
          ),
          if (app['status'] == 'Approved')
            FilledButton.icon(
              style: FilledButton.styleFrom(
                  backgroundColor: const Color(0xFF0D9488)),
              onPressed: () async {
                try {
                  final res = await context.read<AuthProvider>().api.post(
                    '/admin/distributor-applications/${app['id']}/resend-invitation',
                    {},
                  );
                  if (ctx.mounted) Navigator.pop(ctx);
                  _load();
                  if (mounted && res is Map) {
                    _showApprovalResultDialog(
                      companyName: app['companyName'] ?? '-',
                      distributorId:
                          (app['distributorId'] ?? '-').toString(),
                      email: app['contactEmail'] ?? '-',
                      invitationStatus:
                          (res['invitationStatus'] ?? 'Captured in Test Inbox')
                              .toString(),
                      devActivationToken:
                          res['devActivationToken']?.toString(),
                    );
                  }
                } catch (e) {
                  if (ctx.mounted) {
                    ScaffoldMessenger.of(ctx).showSnackBar(
                      SnackBar(
                          content: Text('Resend failed: $e'),
                          backgroundColor: Colors.red),
                    );
                  }
                }
              },
              icon: const Icon(Icons.forward_to_inbox, size: 16),
              label: const Text('Resend Invitation'),
            ),
          if (app['status'] != 'Approved' && app['status'] != 'Rejected') ...[
            OutlinedButton(
              style: OutlinedButton.styleFrom(foregroundColor: Colors.red),
              onPressed: () async {
                if (remarksCtrl.text.trim().isEmpty) {
                  ScaffoldMessenger.of(context).showSnackBar(
                    const SnackBar(
                        content: Text('Please enter a rejection reason')),
                  );
                  return;
                }
                await context.read<AuthProvider>().api.post(
                  '/admin/distributor-applications/${app['id']}/reject',
                  {'remarks': remarksCtrl.text.trim()},
                );
                if (ctx.mounted) Navigator.pop(ctx);
                _load();
              },
              child: const Text('Reject'),
            ),
            FilledButton(
              style: FilledButton.styleFrom(
                  backgroundColor: const Color(0xFF0D9488)),
              onPressed: () async {
                final confirmed = await showDialog<bool>(
                  context: ctx,
                  builder: (c2) => AlertDialog(
                    title: const Text('Confirm Distributor Approval'),
                    content: Text(
                      'Approving "${app['companyName']}" will:\n'
                      '• Provision a Distributor workspace\n'
                      '• Generate a secure activation invitation for ${app['contactEmail']}\n'
                      '• Allow the distributor to create their own password.',
                    ),
                    actions: [
                      TextButton(
                        onPressed: () => Navigator.pop(c2, false),
                        child: const Text('Cancel'),
                      ),
                      FilledButton(
                        style: FilledButton.styleFrom(
                            backgroundColor: const Color(0xFF0D9488)),
                        onPressed: () => Navigator.pop(c2, true),
                        child: const Text('Confirm Approval'),
                      ),
                    ],
                  ),
                );
                if (confirmed != true) return;
                if (!mounted) return;
                try {
                  final res = await context.read<AuthProvider>().api.post(
                    '/admin/distributor-applications/${app['id']}/approve',
                    {'remarks': remarksCtrl.text.trim()},
                  );
                  if (ctx.mounted) Navigator.pop(ctx);
                  _load();
                  if (mounted && res is Map) {
                  final distId = res['distributor']?['id'] ?? '-';
                  final invStatus =
                      res['invitationStatus'] ?? 'Captured in Test Inbox';
                  _showApprovalResultDialog(
                    companyName: app['companyName'] ?? '-',
                    distributorId: distId.toString(),
                    email: app['contactEmail'] ?? '-',
                    invitationStatus: invStatus.toString(),
                    devActivationToken:
                        res['devActivationToken']?.toString(),
                  );
                }
                } catch (e) {
                  if (ctx.mounted) {
                    ScaffoldMessenger.of(ctx).showSnackBar(
                      SnackBar(
                        content: Text('Approval failed: $e'),
                        backgroundColor: Colors.red,
                      ),
                    );
                  }
                }
              },
              child: const Text('Approve & Invite'),
            ),
          ],
        ],
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final filtered = _apps.where((a) {
      if (_statusFilter != 'All' && a['status'] != _statusFilter) return false;
      if (_search.isNotEmpty) {
        final q = _search.toLowerCase();
        return (a['companyName'] ?? '').toString().toLowerCase().contains(q) ||
            (a['referenceNumber'] ?? '').toString().toLowerCase().contains(q);
      }
      return true;
    }).toList();

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(24, 20, 24, 12),
          child: Row(
            children: [
              const Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text('Distributor Approvals',
                        style: TextStyle(
                            fontSize: 22, fontWeight: FontWeight.bold)),
                    Text('Review and approve incoming distributor applications',
                        style: TextStyle(color: Color(0xFF64748B))),
                  ],
                ),
              ),
              IconButton(icon: const Icon(Icons.refresh), onPressed: _load),
            ],
          ),
        ),
        Padding(
          padding: const EdgeInsets.symmetric(horizontal: 24, vertical: 8),
          child: Wrap(
            spacing: 12,
            runSpacing: 8,
            children: [
              SizedBox(
                width: 260,
                child: TextField(
                  decoration: const InputDecoration(
                    hintText: 'Search company or reference...',
                    prefixIcon: Icon(Icons.search, size: 18),
                    isDense: true,
                    border: OutlineInputBorder(),
                  ),
                  onChanged: (v) => setState(() => _search = v),
                ),
              ),
              DropdownButton<String>(
                value: _statusFilter,
                items: const [
                  DropdownMenuItem(value: 'All', child: Text('All Statuses')),
                  DropdownMenuItem(value: 'Submitted', child: Text('Submitted')),
                  DropdownMenuItem(value: 'Approved', child: Text('Approved')),
                  DropdownMenuItem(value: 'Rejected', child: Text('Rejected')),
                ],
                onChanged: (v) => setState(() => _statusFilter = v ?? 'All'),
              ),
            ],
          ),
        ),
        Expanded(
          child: _loading
              ? const Center(child: CircularProgressIndicator())
              : filtered.isEmpty
                  ? const Center(child: Text('No distributor applications found.'))
                  : ListView.separated(
                      padding: const EdgeInsets.all(24),
                      itemCount: filtered.length,
                      separatorBuilder: (_, __) => const Divider(height: 1),
                      itemBuilder: (_, i) {
                        final a = Map<String, dynamic>.from(filtered[i]);
                        return ListTile(
                          leading: const CircleAvatar(
                            backgroundColor: Color(0xFF0D9488),
                            child: Icon(Icons.hub_outlined, color: Colors.white),
                          ),
                          title: Text(a['companyName'] ?? '',
                              style:
                                  const TextStyle(fontWeight: FontWeight.w600)),
                          subtitle: Text(
                              '${a['referenceNumber']} • ${a['contactName']} • ${a['operatingRegion']}'),
                          trailing: Row(
                            mainAxisSize: MainAxisSize.min,
                            children: [
                              StatusBadge(
                                label: a['status'] ?? 'Submitted',
                                color: a['status'] == 'Approved'
                                    ? Colors.green
                                    : a['status'] == 'Rejected'
                                        ? Colors.red
                                        : Colors.orange,
                              ),
                              const SizedBox(width: 10),
                              FilledButton.tonal(
                                onPressed: () => _openReview(a),
                                child: const Text('Review'),
                              ),
                            ],
                          ),
                        );
                      },
                    ),
        ),
      ],
    );
  }
}
