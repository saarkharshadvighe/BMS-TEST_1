import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../providers/auth_provider.dart';
import '../widgets/responsive_form_page.dart';
import '../widgets/status_badge.dart';

class UsersScreen extends StatefulWidget {
  const UsersScreen({super.key});

  @override
  State<UsersScreen> createState() => _UsersScreenState();
}

class _UsersScreenState extends State<UsersScreen> {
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
      final data = await context.read<AuthProvider>().api.get('/users');
      setState(() => _users = List<dynamic>.from(data));
    } finally {
      setState(() => _loading = false);
    }
  }

  Future<void> _openForm() async {
    final formKey = GlobalKey<FormState>();
    final fullName = TextEditingController();
    final email = TextEditingController();
    final username = TextEditingController();
    final contact = TextEditingController();
    final password = TextEditingController();
    String role = 'viewer';

    final api = context.read<AuthProvider>().api;
    final dists = List<dynamic>.from(await api.get('/distributors'));
    final orgs = List<dynamic>.from(await api.get('/organisations'));
    final socs = List<dynamic>.from(await api.get('/societies'));
    String? distId = dists.isNotEmpty ? dists.first['id'] : null;
    String? orgId;
    String? socId;

    if (!mounted) return;
    await showResponsiveForm(
      context: context,
      title: 'Add User',
      submitLabel: 'Create User',
      maxWidth: 460,
      builder: (ctx, setDlgState, isMobile) => Form(
        key: formKey,
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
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
                  (v == null || v.length < 6) ? 'Min 6 chars' : null,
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
                DropdownMenuItem(value: 'viewer', child: Text('Viewer')),
              ],
              onChanged: (v) => setDlgState(() => role = v ?? 'viewer'),
            ),
            const SizedBox(height: 10),
            DropdownButtonFormField<String>(
              initialValue: distId,
              decoration:
                  const InputDecoration(labelText: 'Assigned Distributor'),
              items: dists
                  .map((d) => DropdownMenuItem<String>(
                        value: d['id'],
                        child: Text(d['name']),
                      ))
                  .toList(),
              onChanged: (v) => setDlgState(() => distId = v),
            ),
            if (role == 'organisation_admin' ||
                role == 'society_admin' ||
                role == 'viewer') ...[
              const SizedBox(height: 10),
              DropdownButtonFormField<String>(
                initialValue: orgId,
                decoration:
                    const InputDecoration(labelText: 'Assigned Organisation'),
                items: orgs
                    .map((o) => DropdownMenuItem<String>(
                          value: o['id'],
                          child: Text(o['name']),
                        ))
                    .toList(),
                onChanged: (v) => setDlgState(() => orgId = v),
              ),
            ],
            if (role == 'society_admin' || role == 'viewer') ...[
              const SizedBox(height: 10),
              DropdownButtonFormField<String>(
                initialValue: socId,
                decoration: const InputDecoration(labelText: 'Assigned Society'),
                items: socs
                    .map((s) => DropdownMenuItem<String>(
                          value: s['id'],
                          child: Text(s['name']),
                        ))
                    .toList(),
                onChanged: (v) => setDlgState(() => socId = v),
              ),
            ],
          ],
        ),
      ),
      onSubmit: (ctx) async {
        if (!formKey.currentState!.validate()) return;
        try {
          await api.post('/users', {
            'fullName': fullName.text.trim(),
            'email': email.text.trim(),
            'username': username.text.trim(),
            'contactNumber': contact.text.trim(),
            'password': password.text,
            'role': role,
            'distributorId': distId,
            'organisationId': orgId,
            'societyId': socId,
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

  Future<void> _openResetPassword(Map<String, dynamic> u) async {
    final passCtrl = TextEditingController();
    final formKey = GlobalKey<FormState>();
    bool obscure = true;
    await showDialog<void>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setDlgState) => AlertDialog(
          title: Text('Reset Password • ${u['fullName'] ?? u['username']}'),
          content: Form(
            key: formKey,
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  'Passwords are stored encrypted (bcrypt) and cannot be viewed in plain text. Set a new password below:',
                  style: Theme.of(ctx).textTheme.bodySmall,
                ),
                const SizedBox(height: 12),
                TextFormField(
                  controller: passCtrl,
                  obscureText: obscure,
                  decoration: InputDecoration(
                    labelText: 'New Password (min 8 chars) *',
                    border: const OutlineInputBorder(),
                    suffixIcon: IconButton(
                      icon: Icon(
                          obscure ? Icons.visibility_off : Icons.visibility),
                      onPressed: () =>
                          setDlgState(() => obscure = !obscure),
                    ),
                  ),
                  validator: (v) =>
                      (v == null || v.length < 8) ? 'Min 8 characters' : null,
                ),
              ],
            ),
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(ctx),
              child: const Text('Cancel'),
            ),
            FilledButton(
              onPressed: () async {
                if (!formKey.currentState!.validate()) return;
                try {
                  await context.read<AuthProvider>().api.patch(
                    '/users/${u['id']}/password',
                    {'newPassword': passCtrl.text},
                  );
                  if (ctx.mounted) Navigator.pop(ctx);
                  if (mounted) {
                    ScaffoldMessenger.of(context).showSnackBar(
                      SnackBar(
                        content: Text(
                            'Password updated for ${u['fullName'] ?? u['email']}'),
                      ),
                    );
                  }
                } catch (e) {
                  if (ctx.mounted) {
                    ScaffoldMessenger.of(ctx)
                        .showSnackBar(SnackBar(content: Text(e.toString())));
                  }
                }
              },
              child: const Text('Save Password'),
            ),
          ],
        ),
      ),
    );
    passCtrl.dispose();
  }

  Future<void> _confirmDeleteUser(Map<String, dynamic> u) async {
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Delete User'),
        content: Text(
          'Delete ${u['fullName'] ?? u['email']} (${u['email']})? They will no longer be able to sign in.',
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx, false),
            child: const Text('Cancel'),
          ),
          FilledButton(
            style: FilledButton.styleFrom(backgroundColor: Colors.red),
            onPressed: () => Navigator.pop(ctx, true),
            child: const Text('Delete'),
          ),
        ],
      ),
    );
    if (confirmed != true || !mounted) return;
    try {
      await context.read<AuthProvider>().api.delete('/users/${u['id']}');
      _load();
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text('Deleted ${u['fullName'] ?? u['email']}')),
        );
      }
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context)
            .showSnackBar(SnackBar(content: Text(e.toString())));
      }
    }
  }

  String _formatAssignment(dynamic raw) {
    if (raw is! Map) return '';
    final parts = <String>[];
    final role = raw['role']?.toString();
    if (role != null && role.isNotEmpty) parts.add(role);
    final soc = raw['societyName']?.toString();
    if (soc != null && soc.isNotEmpty) parts.add('Society: $soc');
    final tower = raw['towerName']?.toString();
    if (tower != null && tower.isNotEmpty) parts.add('Tower: $tower');
    final flat = raw['flatNumber']?.toString();
    if (flat != null && flat.isNotEmpty) parts.add('Flat: $flat');
    final resType = raw['residentType']?.toString();
    if (resType != null && resType.isNotEmpty) parts.add(resType);
    return parts.join(' • ');
  }

  @override
  Widget build(BuildContext context) {
    final currentUserId = context.read<AuthProvider>().user?['id']?.toString();
    return Column(
      children: [
        Padding(
          padding: const EdgeInsets.all(16),
          child: Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              Text('Users & Role Assignments',
                  style: Theme.of(context).textTheme.titleLarge),
              FilledButton.icon(
                onPressed: _openForm,
                icon: const Icon(Icons.person_add),
                label: const Text('Add User'),
              ),
            ],
          ),
        ),
        Expanded(
          child: _loading
              ? const Center(child: CircularProgressIndicator())
              : ListView.builder(
                  padding: const EdgeInsets.symmetric(horizontal: 16),
                  itemCount: _users.length,
                  itemBuilder: (ctx, i) {
                    final u = Map<String, dynamic>.from(_users[i]);
                    final assignments = (u['assignments'] as List?) ?? [];
                    final assignmentLines = assignments
                        .map(_formatAssignment)
                        .where((s) => s.isNotEmpty)
                        .toList();
                    final isSelf = currentUserId != null &&
                        u['id']?.toString() == currentUserId;
                    return Card(
                      margin: const EdgeInsets.only(bottom: 10),
                      child: ListTile(
                        leading: const CircleAvatar(child: Icon(Icons.person)),
                        title: Text(
                          '${u['fullName'] ?? ''} (${u['username'] ?? ''})',
                          style: const TextStyle(fontWeight: FontWeight.w600),
                        ),
                        subtitle: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              '${u['email'] ?? ''}${(u['contactNumber'] ?? '').toString().isNotEmpty ? ' • ${u['contactNumber']}' : ''}',
                            ),
                            if (assignmentLines.isNotEmpty)
                              Padding(
                                padding: const EdgeInsets.only(top: 4),
                                child: Text(
                                  assignmentLines.join('\n'),
                                  style: TextStyle(
                                    fontSize: 12,
                                    color: Theme.of(ctx).colorScheme.primary,
                                    fontWeight: FontWeight.w500,
                                  ),
                                ),
                              ),
                          ],
                        ),
                        isThreeLine: assignmentLines.isNotEmpty,
                        trailing: Row(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            StatusBadge.enabled(u['isEnabled'] == true),
                            const SizedBox(width: 4),
                            IconButton(
                              tooltip: 'Reset Password',
                              icon: const Icon(Icons.lock_reset),
                              onPressed: () => _openResetPassword(u),
                            ),
                            if (!isSelf)
                              IconButton(
                                tooltip: 'Delete User',
                                icon: const Icon(Icons.delete_outline,
                                    color: Colors.red),
                                onPressed: () => _confirmDeleteUser(u),
                              ),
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
