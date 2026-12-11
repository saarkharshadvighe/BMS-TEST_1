import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../providers/auth_provider.dart';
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
    await showDialog(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setDlgState) => AlertDialog(
          title: const Text('Add User'),
          content: SizedBox(
            width: 460,
            child: SingleChildScrollView(
              child: Form(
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
                      value: role,
                      decoration: const InputDecoration(labelText: 'Assigned Role *'),
                      items: const [
                        DropdownMenuItem(
                            value: 'distributor_admin',
                            child: Text('Distributor Admin')),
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
                      value: distId,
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
                        value: orgId,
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
                        value: socId,
                        decoration:
                            const InputDecoration(labelText: 'Assigned Society'),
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
              child: const Text('Create User'),
            ),
          ],
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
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
                    final roles = ((u['assignments'] as List?) ?? [])
                        .map((a) => a['role'])
                        .join(', ');
                    return Card(
                      margin: const EdgeInsets.only(bottom: 10),
                      child: ListTile(
                        leading: const CircleAvatar(child: Icon(Icons.person)),
                        title: Text(u['fullName'] ?? '',
                            style: const TextStyle(fontWeight: FontWeight.w600)),
                        subtitle: Text('${u['email']} • Role: $roles'),
                        trailing: StatusBadge.enabled(u['isEnabled'] == true),
                      ),
                    );
                  },
                ),
        ),
      ],
    );
  }
}
