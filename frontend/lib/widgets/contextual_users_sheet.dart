import 'dart:math' as math;
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:provider/provider.dart';
import '../providers/auth_provider.dart';
import 'responsive_form_page.dart';
import 'status_badge.dart';
import 'user_assignment_helper.dart';
import '../utils/form_validators.dart';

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
                          final assignmentLines = formatAllUserAssignments(u);
                          final enabled = u['isEnabled'] == true;
                          return Card(
                            margin: const EdgeInsets.only(bottom: 10),
                            child: ListTile(
                              leading: const CircleAvatar(child: Icon(Icons.person)),
                              title: Text(u['fullName'] ?? '',
                                  style: const TextStyle(fontWeight: FontWeight.w600)),
                              subtitle: Text(
                                  '${u['email']}\n${u['contactNumber'] ?? '-'}${assignmentLines.isNotEmpty ? '\n${assignmentLines.join(' | ')}' : ''}'),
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
                                  IconButton(
                                    icon: const Icon(Icons.lock_reset, size: 18),
                                    tooltip: 'Reset Password',
                                    onPressed: () =>
                                        showResetUserPasswordDialog(context, u),
                                  ),
                                  IconButton(
                                    icon: const Icon(Icons.delete_outline,
                                        size: 18, color: Colors.red),
                                    tooltip: 'Delete User',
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
          ? 'society_head'
          : (organisationId != null ? 'organisation_admin' : 'distributor_admin'));

  void generateCredentials() {
    final slug = scopeLabel
        .split('>')
        .last
        .toLowerCase()
        .replaceAll(RegExp(r'[^a-z0-9]'), '');
    final prefix = slug.isEmpty ? 'soc' : slug.substring(0, math.min(6, slug.length));
    final num = 100 + math.Random().nextInt(899);
    final roleTag = role == 'society_head' ? 'head' : (role == 'staff' ? 'staff' : 'usr');
    final genUser = '${prefix}_${roleTag}_$num';
    final genPass = 'Saark@${num}9';
    if (fullName.text.trim().isEmpty) {
      fullName.text = role == 'society_head'
          ? '${scopeLabel.split('>').last.trim()} Head'
          : '${scopeLabel.split('>').last.trim()} User';
    }
    username.text = genUser;
    if (email.text.trim().isEmpty) {
      email.text = '$genUser@saarkbms.local';
    }
    password.text = genPass;
  }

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
          Row(
            children: [
              Expanded(
                child: Text(
                  role == 'society_head'
                      ? 'Generates Society Head login for this society'
                      : 'Fill details or auto-generate login',
                  style: TextStyle(fontSize: 11, color: Colors.grey.shade600),
                ),
              ),
              TextButton.icon(
                onPressed: () => setDlgState(generateCredentials),
                icon: const Icon(Icons.auto_awesome, size: 15),
                label: const Text('Generate Login'),
              ),
            ],
          ),
          const SizedBox(height: 6),
          TextFormField(
            controller: fullName,
            decoration: const InputDecoration(labelText: 'Full Name *'),
            validator: (v) => AppValidators.personName(v, label: 'Full Name'),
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
              validator: (v) => AppValidators.indianMobile(v, required: false),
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
                    inputFormatters: AppValidators.indianMobileInputFormatters,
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
                  value: 'society_head',
                  child: Text('Society Head (Own Society)')),
              DropdownMenuItem(
                  value: 'society_admin', child: Text('Society Admin')),
              DropdownMenuItem(
                  value: 'staff', child: Text('Society Staff')),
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
        final createdUsername = username.text.trim();
        final createdPassword = password.text;
        final createdRole = role;
        if (ctx.mounted) Navigator.pop(ctx);
        if (context.mounted) {
          await showDialog(
            context: context,
            builder: (dCtx) => AlertDialog(
              title: Row(
                children: [
                  const Icon(Icons.verified_user, color: Color(0xFF0D9488)),
                  const SizedBox(width: 8),
                  Text(createdRole == 'society_head'
                      ? 'Society Head Login Created'
                      : 'User Login Created'),
                ],
              ),
              content: Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text('Scope: $scopeLabel',
                      style: const TextStyle(fontSize: 12, color: Colors.grey)),
                  const SizedBox(height: 10),
                  SelectableText('Username: $createdUsername',
                      style: const TextStyle(fontWeight: FontWeight.w600)),
                  const SizedBox(height: 4),
                  SelectableText('Password: $createdPassword',
                      style: const TextStyle(fontWeight: FontWeight.w600)),
                  const SizedBox(height: 4),
                  Text('Role: ${createdRole.replaceAll('_', ' ').toUpperCase()}',
                      style: const TextStyle(fontSize: 12)),
                ],
              ),
              actions: [
                TextButton.icon(
                  onPressed: () {
                    Clipboard.setData(ClipboardData(
                        text: 'Username: $createdUsername\nPassword: $createdPassword'));
                    ScaffoldMessenger.of(context).showSnackBar(
                      const SnackBar(content: Text('Credentials copied!')),
                    );
                  },
                  icon: const Icon(Icons.copy, size: 16),
                  label: const Text('Copy'),
                ),
                FilledButton(
                  onPressed: () => Navigator.pop(dCtx),
                  child: const Text('Done'),
                ),
              ],
            ),
          );
        }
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
