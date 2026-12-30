import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../providers/auth_provider.dart';
import '../widgets/responsive_form_page.dart';
import '../widgets/status_badge.dart';
import '../widgets/user_assignment_helper.dart';
import '../utils/form_validators.dart';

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
              validator: (v) =>
                  AppValidators.personName(v, label: 'Full Name'),
            ),
            const SizedBox(height: 10),
            TextFormField(
              controller: email,
              keyboardType: TextInputType.emailAddress,
              decoration: const InputDecoration(labelText: 'Email Address *'),
              validator: (v) => AppValidators.email(v),
            ),
            const SizedBox(height: 10),
            if (isMobile) ...[
              TextFormField(
                controller: username,
                decoration: const InputDecoration(labelText: 'Username *'),
                validator: (v) => AppValidators.username(v),
              ),
              const SizedBox(height: 10),
              TextFormField(
                controller: contact,
                keyboardType: TextInputType.phone,
                inputFormatters: AppValidators.indianMobileInputFormatters,
                decoration: const InputDecoration(
                  labelText: 'Contact Number',
                  prefixText: '+91 ',
                ),
                validator: (v) =>
                    AppValidators.indianMobile(v, required: false),
              ),
            ] else
              Row(
                children: [
                  Expanded(
                    child: TextFormField(
                      controller: username,
                      decoration: const InputDecoration(labelText: 'Username *'),
                      validator: (v) => AppValidators.username(v),
                    ),
                  ),
                  const SizedBox(width: 10),
                  Expanded(
                    child: TextFormField(
                      controller: contact,
                      keyboardType: TextInputType.phone,
                      inputFormatters:
                          AppValidators.indianMobileInputFormatters,
                      decoration: const InputDecoration(
                        labelText: 'Contact Number',
                        prefixText: '+91 ',
                      ),
                      validator: (v) =>
                          AppValidators.indianMobile(v, required: false),
                    ),
                  ),
                ],
              ),
            const SizedBox(height: 10),
            TextFormField(
              controller: password,
              obscureText: true,
              decoration: const InputDecoration(
                labelText: 'Password *',
                helperText: 'Minimum 10 characters',
              ),
              validator: (v) => AppValidators.password(v),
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
          final normalizedContact = contact.text.trim().isEmpty
              ? ''
              : (AppValidators.normalizeIndianMobile(contact.text) ??
                  contact.text.trim());
          await api.post('/users', {
            'fullName': fullName.text.trim(),
            'email': AppValidators.normalizeEmail(email.text),
            'username': username.text.trim(),
            'contactNumber': normalizedContact,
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
            ScaffoldMessenger.of(ctx).showSnackBar(
                SnackBar(content: Text(ApiErrorMapper.format(e))));
          }
        }
      },
    );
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
                    final assignmentLines = formatAllUserAssignments(u);
                    final rawAssignments = (u['assignments'] as List?) ?? const [];
                    final isMultiAccount = rawAssignments.length > 1;
                    final isSelf = currentUserId != null &&
                        u['id']?.toString() == currentUserId;
                    return Card(
                      margin: const EdgeInsets.only(bottom: 10),
                      child: ListTile(
                        leading: const CircleAvatar(child: Icon(Icons.person)),
                        title: Wrap(
                          spacing: 8,
                          runSpacing: 4,
                          crossAxisAlignment: WrapCrossAlignment.center,
                          children: [
                            Text(
                              '${u['fullName'] ?? ''} (${u['username'] ?? ''})',
                              style: const TextStyle(fontWeight: FontWeight.w600),
                            ),
                            if (isMultiAccount)
                              Container(
                                padding: const EdgeInsets.symmetric(
                                    horizontal: 8, vertical: 2),
                                decoration: BoxDecoration(
                                  color: Colors.amber.shade100,
                                  borderRadius: BorderRadius.circular(10),
                                  border: Border.all(
                                      color: Colors.amber.shade700, width: 0.8),
                                ),
                                child: Text(
                                  '${rawAssignments.length} Accounts / Flats',
                                  style: TextStyle(
                                    fontSize: 11,
                                    fontWeight: FontWeight.w700,
                                    color: Colors.amber.shade900,
                                  ),
                                ),
                              ),
                          ],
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
                              onPressed: () =>
                                  showResetUserPasswordDialog(context, u),
                            ),
                            if (!isSelf)
                              IconButton(
                                tooltip: 'Delete User',
                                icon: const Icon(Icons.delete_outline,
                                    color: Colors.red),
                                onPressed: () async {
                                  final deleted =
                                      await confirmAndDeleteUser(context, u);
                                  if (deleted) _load();
                                },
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
