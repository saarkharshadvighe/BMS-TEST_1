import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../providers/auth_provider.dart';

String formatUserRoleLabel(String? role, {String? residentType}) {
  switch (role) {
    case 'super_admin':
      return 'Super Admin';
    case 'distributor_admin':
      return 'Distributor Admin';
    case 'organisation_admin':
      return 'Organisation Admin';
    case 'society_admin':
      return 'Society Admin';
    case 'society_head':
      return 'Society Head';
    case 'staff':
      return 'Staff / Technician';
    case 'viewer':
      final typeSuffix = (residentType != null && residentType.isNotEmpty)
          ? ' ($residentType)'
          : '';
      return 'Society Member$typeSuffix';
    default:
      return role?.isNotEmpty == true ? role! : 'User';
  }
}

String formatUserAssignmentSummary(dynamic raw) {
  if (raw is! Map) return '';
  final parts = <String>[
    formatUserRoleLabel(
      raw['role']?.toString(),
      residentType: raw['residentType']?.toString(),
    ),
  ];
  final soc = raw['societyName']?.toString();
  if (soc != null && soc.isNotEmpty) parts.add('Society: $soc');
  final tower = raw['towerName']?.toString();
  if (tower != null && tower.isNotEmpty) parts.add('Tower: $tower');
  final flat = raw['flatNumber']?.toString();
  if (flat != null && flat.isNotEmpty) parts.add('Flat: $flat');
  return parts.join(' • ');
}

List<String> formatAllUserAssignments(Map<String, dynamic> user) {
  final assignments = (user['assignments'] as List?) ?? [];
  return assignments
      .map(formatUserAssignmentSummary)
      .where((s) => s.isNotEmpty)
      .toList();
}

Future<void> showResetUserPasswordDialog(
  BuildContext context,
  Map<String, dynamic> user,
) async {
  final passCtrl = TextEditingController();
  final formKey = GlobalKey<FormState>();
  bool obscure = true;
  await showDialog<void>(
    context: context,
    builder: (ctx) => StatefulBuilder(
      builder: (ctx, setDlgState) => AlertDialog(
        title: Text('Reset Password • ${user['fullName'] ?? user['username']}'),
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
                    onPressed: () => setDlgState(() => obscure = !obscure),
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
                  '/users/${user['id']}/password',
                  {'newPassword': passCtrl.text},
                );
                if (ctx.mounted) Navigator.pop(ctx);
                if (context.mounted) {
                  ScaffoldMessenger.of(context).showSnackBar(
                    SnackBar(
                      content: Text(
                          'Password updated for ${user['fullName'] ?? user['email']}'),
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

Future<bool> confirmAndDeleteUser(
  BuildContext context,
  Map<String, dynamic> user,
) async {
  final confirmed = await showDialog<bool>(
    context: context,
    builder: (ctx) => AlertDialog(
      title: const Text('Delete User Account'),
      content: Text(
        'Delete ${user['fullName'] ?? user['email']} (${user['email']})? They will no longer be able to sign in.',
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
  if (confirmed != true || !context.mounted) return false;
  try {
    await context.read<AuthProvider>().api.delete('/users/${user['id']}');
    if (context.mounted) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text('Deleted ${user['fullName'] ?? user['email']}')),
      );
    }
    return true;
  } catch (e) {
    if (context.mounted) {
      ScaffoldMessenger.of(context)
          .showSnackBar(SnackBar(content: Text(e.toString())));
    }
    return false;
  }
}
