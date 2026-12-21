import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'package:saark_bms_frontend/features/auth/state/auth_provider.dart';
import 'package:saark_bms_frontend/shared/ui/status_badge.dart';
import 'package:saark_bms_frontend/features/users/presentation/invitations_screen.dart';

class ContextualUsersSheet extends StatefulWidget {
  final String entityTitle;
  final String scopeType; // distributor, organisation, society, tower
  final String? distributorId;
  final String? organisationId;
  final String? societyId;
  final String? towerId;

  const ContextualUsersSheet({
    super.key,
    required this.entityTitle,
    required this.scopeType,
    this.distributorId,
    this.organisationId,
    this.societyId,
    this.towerId,
  });

  @override
  State<ContextualUsersSheet> createState() => _ContextualUsersSheetState();
}

class _ContextualUsersSheetState extends State<ContextualUsersSheet> {
  List<dynamic> _users = [];
  bool _loading = true;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    if (!mounted) return;
    setState(() => _loading = true);
    try {
      final all = List<dynamic>.from(
        await context.read<AuthProvider>().api.get('/users'),
      );
      final filtered = all.where((u) {
        final assigns = (u['assignments'] as List<dynamic>?) ?? [];
        return assigns.any((a) {
          if (widget.towerId != null) return a['towerId'] == widget.towerId;
          if (widget.societyId != null) return a['societyId'] == widget.societyId;
          if (widget.organisationId != null) {
            return a['organisationId'] == widget.organisationId;
          }
          if (widget.distributorId != null) {
            return a['distributorId'] == widget.distributorId;
          }
          return false;
        });
      }).toList();
      if (mounted) setState(() => _users = filtered);
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _toggleStatus(Map<String, dynamic> user) async {
    final next = !(user['isEnabled'] == true);
    await context.read<AuthProvider>().api.patch('/users/${user['id']}/status', {
      'isEnabled': next,
    });
    _load();
  }

  @override
  Widget build(BuildContext context) {
    return Container(
      width: MediaQuery.of(context).size.width < 460
          ? MediaQuery.of(context).size.width * 0.92
          : 440,
      padding: const EdgeInsets.all(20),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text('Assigned Users',
                        style: Theme.of(context)
                            .textTheme
                            .titleLarge
                            ?.copyWith(fontWeight: FontWeight.bold)),
                    Text(
                      '${widget.scopeType.toUpperCase()}: ${widget.entityTitle}',
                      style: TextStyle(fontSize: 12, color: Colors.grey.shade600),
                      overflow: TextOverflow.ellipsis,
                    ),
                  ],
                ),
              ),
              IconButton(
                icon: const Icon(Icons.close),
                onPressed: () => Navigator.pop(context),
              ),
            ],
          ),
          const Divider(height: 24),
          Expanded(
            child: _loading
                ? const Center(child: CircularProgressIndicator())
                : _users.isEmpty
                    ? Center(
                        child: Text(
                          'No users assigned to ${widget.entityTitle} yet.',
                          style: TextStyle(color: Colors.grey.shade600),
                        ),
                      )
                    : ListView.builder(
                        itemCount: _users.length,
                        itemBuilder: (ctx, i) {
                          final u = Map<String, dynamic>.from(_users[i]);
                          final roles = ((u['assignments'] as List?) ?? [])
                              .map((a) => a['role'])
                              .join(', ');
                          final enabled = u['isEnabled'] == true;
                          return Card(
                            margin: const EdgeInsets.only(bottom: 10),
                            child: ListTile(
                              leading: const CircleAvatar(child: Icon(Icons.person)),
                              title: Text(u['fullName'] ?? '',
                                  style: const TextStyle(fontWeight: FontWeight.w600)),
                              subtitle: Text(
                                  '${u['email']}\n${u['contactNumber'] ?? '-'} • $roles'),
                              isThreeLine: true,
                              trailing: Row(
                                mainAxisSize: MainAxisSize.min,
                                children: [
                                  StatusBadge.enabled(enabled),
                                  IconButton(
                                    icon: Icon(enabled
                                        ? Icons.block_outlined
                                        : Icons.check_circle_outline),
                                    tooltip: enabled ? 'Deactivate' : 'Activate',
                                    onPressed: () => _toggleStatus(u),
                                  ),
                                ],
                              ),
                            ),
                          );
                        },
                      ),
          ),
        ],
      ),
    );
  }
}

Future<void> showAddUserWithScopeDialog(
  BuildContext context, {
  required String scopeLabel,
  String? distributorId,
  String? organisationId,
  String? societyId,
  String? towerId,
  VoidCallback? onCreated,
}) async {
  await showDialog(
    context: context,
    builder: (ctx) => AlertDialog(
      title: const Text('Secure administrator invitation'),
      content: Text(
          'Invite administrators from People & Access. Scope: $scopeLabel. Passwords are created by the invitee during secure activation.'),
      actions: [
        TextButton(onPressed: () => Navigator.pop(ctx), child: const Text('Close')),
        FilledButton(
          onPressed: () {
            Navigator.pop(ctx);
            Navigator.of(context).push(MaterialPageRoute(
              builder: (_) => Scaffold(appBar: AppBar(title: const Text('Invitations')), body: const InvitationsScreen()),
            ));
          },
          child: const Text('Open Invitations'),
        ),
      ],
    ),
  );
}
