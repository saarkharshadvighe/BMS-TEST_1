import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../providers/auth_provider.dart';
import 'responsive_form_page.dart';
import 'status_badge.dart';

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
      setState(() => _users = filtered);
    } finally {
      setState(() => _loading = false);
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
  final formKey = GlobalKey<FormState>();
  final fullName = TextEditingController();
  final email = TextEditingController();
  final username = TextEditingController();
  final contact = TextEditingController();
  final password = TextEditingController();
  String role = towerId != null
      ? 'viewer'
      : (societyId != null
          ? 'society_admin'
          : (organisationId != null ? 'organisation_admin' : 'distributor_admin'));

  await showResponsiveForm(
    context: context,
    title: 'Add User',
    submitLabel: 'Create User',
    maxWidth: 460,
    builder: (ctx, setDlgState, isMobile) => Form(
      key: formKey,
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Container(
            padding: const EdgeInsets.all(10),
            decoration: BoxDecoration(
              color: const Color(0xFF0D9488).withValues(alpha: 0.1),
              borderRadius: BorderRadius.circular(8),
            ),
            child: Row(
              children: [
                const Icon(Icons.account_tree, size: 16, color: Color(0xFF0D9488)),
                const SizedBox(width: 8),
                Expanded(
                  child: Text('Scope: $scopeLabel',
                      style: const TextStyle(
                          fontSize: 12, fontWeight: FontWeight.w600)),
                ),
              ],
            ),
          ),
          const SizedBox(height: 12),
          TextFormField(
            controller: fullName,
            decoration: const InputDecoration(labelText: 'Full Name *'),
            validator: (v) => (v == null || v.isEmpty) ? 'Required' : null,
          ),
          const SizedBox(height: 10),
          TextFormField(
            controller: email,
            decoration: const InputDecoration(labelText: 'Email Address *'),
            validator: (v) => (v == null || v.isEmpty) ? 'Required' : null,
          ),
          const SizedBox(height: 10),
          if (isMobile) ...[
            TextFormField(
              controller: username,
              decoration: const InputDecoration(labelText: 'Username *'),
              validator: (v) => (v == null || v.isEmpty) ? 'Required' : null,
            ),
            const SizedBox(height: 10),
            TextFormField(
              controller: contact,
              decoration: const InputDecoration(labelText: 'Contact Number'),
            ),
          ] else
            Row(
              children: [
                Expanded(
                  child: TextFormField(
                    controller: username,
                    decoration: const InputDecoration(labelText: 'Username *'),
                    validator: (v) =>
                        (v == null || v.isEmpty) ? 'Required' : null,
                  ),
                ),
                const SizedBox(width: 10),
                Expanded(
                  child: TextFormField(
                    controller: contact,
                    decoration:
                        const InputDecoration(labelText: 'Contact Number'),
                  ),
                ),
              ],
            ),
          const SizedBox(height: 10),
          TextFormField(
            controller: password,
            obscureText: true,
            decoration: const InputDecoration(labelText: 'Password *'),
            validator: (v) =>
                (v == null || v.length < 6) ? 'Min 6 characters' : null,
          ),
          const SizedBox(height: 10),
          DropdownButtonFormField<String>(
            initialValue: role,
            decoration: const InputDecoration(labelText: 'Assigned Role *'),
            items: const [
              DropdownMenuItem(
                  value: 'distributor_admin', child: Text('Distributor Admin')),
              DropdownMenuItem(
                  value: 'organisation_admin',
                  child: Text('Organisation Admin')),
              DropdownMenuItem(
                  value: 'society_admin', child: Text('Society Admin')),
              DropdownMenuItem(
                  value: 'viewer', child: Text('Viewer (Tower Tank Only)')),
            ],
            onChanged: (v) => setDlgState(() => role = v ?? 'viewer'),
          ),
        ],
      ),
    ),
    onSubmit: (ctx) async {
      if (!formKey.currentState!.validate()) return;
      try {
        await context.read<AuthProvider>().api.post('/users', {
          'fullName': fullName.text.trim(),
          'email': email.text.trim(),
          'username': username.text.trim(),
          'contactNumber': contact.text.trim(),
          'password': password.text,
          'role': role,
          'distributorId': distributorId,
          'organisationId': organisationId,
          'societyId': societyId,
          'towerId': towerId,
        });
        if (ctx.mounted) Navigator.pop(ctx);
        onCreated?.call();
      } catch (e) {
        if (ctx.mounted) {
          ScaffoldMessenger.of(ctx)
              .showSnackBar(SnackBar(content: Text(e.toString())));
        }
      }
    },
  );
}
