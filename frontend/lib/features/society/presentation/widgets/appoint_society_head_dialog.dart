import 'dart:math';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:provider/provider.dart';

import 'package:saark_bms_frontend/core/network/api_client.dart';
import 'package:saark_bms_frontend/features/auth/state/auth_provider.dart';

/// Administrator password rule (same as account activation): 12–128 chars.
const int kHeadPasswordMin = 12;

/// Random temporary password using the platform's secure generator. Avoids
/// look-alike characters so it can be read out or typed from the dialog.
String generateTemporaryPassword({int length = 14}) {
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const lower = 'abcdefghijkmnpqrstuvwxyz';
  const digits = '23456789';
  const symbols = '!@#%*-_?';
  const all = upper + lower + digits + symbols;
  final rnd = Random.secure();
  String pick(String set) => set[rnd.nextInt(set.length)];
  final chars = [pick(upper), pick(lower), pick(digits), pick(symbols)];
  while (chars.length < length) {
    chars.add(pick(all));
  }
  chars.shuffle(rnd);
  return chars.join();
}

/// Opens the "Appoint Society Head" form (name, email, mobile, temporary
/// password + confirm). On success the temporary password is shown once in a
/// dialog with Copy. When the Society already has an active Head the backend
/// answers 409 HEAD_EXISTS and the user is asked to confirm the replacement.
/// Returns true when a Head was appointed.
Future<bool> showAppointSocietyHeadDialog(
  BuildContext context, {
  required String societyId,
  required String societyName,
  bool replace = false,
}) async {
  final result = await showDialog<Map<String, dynamic>>(
    context: context,
    barrierDismissible: false,
    builder: (_) => AppointSocietyHeadDialog(
      societyId: societyId,
      societyName: societyName,
      replace: replace,
    ),
  );
  if (result == null || !context.mounted) return false;
  await showTemporaryPasswordDialog(
    context,
    title: result['replaced'] == true ? 'Society Head replaced' : 'Society Head appointed',
    email: result['email']?.toString() ?? '',
    societyName: societyName,
    temporaryPassword: result['temporaryPassword']?.toString() ?? '',
    emailSent: result['emailStatus']?.toString() == 'sent',
  );
  return true;
}

/// Issues a new temporary password for the current Head (they must change it
/// at next sign-in) and shows it once.
Future<bool> resetSocietyHeadPassword(
  BuildContext context, {
  required String societyId,
  required String societyName,
  String? headName,
}) async {
  final ok = await showDialog<bool>(
    context: context,
    builder: (ctx) => AlertDialog(
      title: const Text('Reset Society Head password'),
      content: SizedBox(
        width: 420,
        child: Text(
          'Issue a new temporary password for ${headName ?? 'the Society Head'} of $societyName? '
          'Their current password stops working and they must set a new one at next sign-in.',
        ),
      ),
      actions: [
        TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Cancel')),
        FilledButton(onPressed: () => Navigator.pop(ctx, true), child: const Text('Reset password')),
      ],
    ),
  );
  if (ok != true || !context.mounted) return false;
  try {
    final res = Map<String, dynamic>.from(
      await context.read<AuthProvider>().api.post('/societies/$societyId/head/reset-password', {}) as Map,
    );
    if (!context.mounted) return false;
    await showTemporaryPasswordDialog(
      context,
      title: 'Password reset',
      email: res['email']?.toString() ?? '',
      societyName: societyName,
      temporaryPassword: res['temporaryPassword']?.toString() ?? '',
      emailSent: res['emailStatus']?.toString() == 'sent',
    );
    return true;
  } catch (e) {
    if (context.mounted) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text('Could not reset the password: ${e is ApiException ? e.message : e}')),
      );
    }
    return false;
  }
}

/// One-time display of a temporary password. It is not stored anywhere in
/// the app and cannot be shown again after closing.
Future<void> showTemporaryPasswordDialog(
  BuildContext context, {
  required String title,
  required String email,
  required String societyName,
  required String temporaryPassword,
  required bool emailSent,
  String recipient = 'Society Head',
}) {
  return showDialog<void>(
    context: context,
    barrierDismissible: false,
    builder: (ctx) => AlertDialog(
      title: Text(title),
      content: SizedBox(
        width: 440,
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text('Society: $societyName'),
            if (email.isNotEmpty) Text('Login email: $email'),
            const SizedBox(height: 12),
            const Text('Temporary password', style: TextStyle(fontWeight: FontWeight.w600)),
            const SizedBox(height: 6),
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
              decoration: BoxDecoration(
                border: Border.all(color: Theme.of(ctx).dividerColor),
                borderRadius: BorderRadius.circular(8),
              ),
              child: Row(
                children: [
                  Expanded(
                    child: SelectableText(
                      temporaryPassword,
                      key: const Key('one-time-password'),
                      style: const TextStyle(fontFamily: 'monospace', fontSize: 16),
                    ),
                  ),
                  TextButton.icon(
                    icon: const Icon(Icons.copy, size: 16),
                    label: const Text('Copy'),
                    onPressed: () async {
                      await Clipboard.setData(ClipboardData(text: temporaryPassword));
                      if (ctx.mounted) {
                        ScaffoldMessenger.maybeOf(ctx)?.showSnackBar(
                          const SnackBar(content: Text('Password copied')),
                        );
                      }
                    },
                  ),
                ],
              ),
            ),
            const SizedBox(height: 12),
            Text(
              emailSent
                  ? 'The login details were emailed to the $recipient. This password is shown only once.'
                  : 'The email could not be sent. Share this password with the $recipient securely; it is shown only once.',
              style: const TextStyle(fontSize: 12),
            ),
            const SizedBox(height: 4),
            const Text(
              'They must set their own password at first sign-in.',
              style: TextStyle(fontSize: 12),
            ),
          ],
        ),
      ),
      actions: [
        FilledButton(onPressed: () => Navigator.pop(ctx), child: const Text('Done')),
      ],
    ),
  );
}

class AppointSocietyHeadDialog extends StatefulWidget {
  const AppointSocietyHeadDialog({
    super.key,
    required this.societyId,
    required this.societyName,
    this.replace = false,
  });

  final String societyId;
  final String societyName;
  final bool replace;

  @override
  State<AppointSocietyHeadDialog> createState() => _AppointSocietyHeadDialogState();
}

class _AppointSocietyHeadDialogState extends State<AppointSocietyHeadDialog> {
  final _formKey = GlobalKey<FormState>();
  final _name = TextEditingController();
  final _email = TextEditingController();
  final _mobile = TextEditingController();
  final _password = TextEditingController();
  final _confirm = TextEditingController();
  bool _obscure = true;
  bool _saving = false;
  String? _error;

  @override
  void dispose() {
    for (final c in [_name, _email, _mobile, _password, _confirm]) {
      c.dispose();
    }
    super.dispose();
  }

  void _generate() {
    final pw = generateTemporaryPassword();
    setState(() {
      _password.text = pw;
      _confirm.text = pw;
      _obscure = false;
    });
  }

  Future<void> _submit({bool replace = false}) async {
    if (!_formKey.currentState!.validate()) return;
    setState(() {
      _saving = true;
      _error = null;
    });
    final api = context.read<AuthProvider>().api;
    final temp = _password.text;
    try {
      final res = Map<String, dynamic>.from(await api.post('/societies/${widget.societyId}/appoint-head', {
        'fullName': _name.text.trim(),
        'email': _email.text.trim(),
        if (_mobile.text.trim().isNotEmpty) 'mobile': _mobile.text.trim(),
        'temporaryPassword': temp,
        if (replace || widget.replace) 'replace': true,
      }) as Map);
      if (mounted) Navigator.pop(context, {...res, 'temporaryPassword': temp});
    } on ApiException catch (e) {
      final code = e.details is Map ? (e.details as Map)['code'] : null;
      if (e.statusCode == 409 && code == 'HEAD_EXISTS' && !replace && mounted) {
        setState(() => _saving = false);
        final confirmed = await showDialog<bool>(
          context: context,
          builder: (ctx) => AlertDialog(
            title: const Text('Replace current Head?'),
            content: SizedBox(
              width: 400,
              child: Text(
                '${widget.societyName} already has an active Society Head. '
                'Replacing them ends their access immediately; their history is kept.',
              ),
            ),
            actions: [
              TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Cancel')),
              FilledButton(onPressed: () => Navigator.pop(ctx, true), child: const Text('Replace')),
            ],
          ),
        );
        if (confirmed == true && mounted) await _submit(replace: true);
        return;
      }
      if (mounted) setState(() => _error = e.message);
    } catch (e) {
      if (mounted) setState(() => _error = 'Could not appoint the Society Head. Try again.');
    } finally {
      if (mounted && _saving) setState(() => _saving = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return AlertDialog(
      title: Text(widget.replace ? 'Replace Society Head' : 'Appoint Society Head'),
      content: SizedBox(
        width: 460,
        child: Form(
          key: _formKey,
          child: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Text('Society: ${widget.societyName}', style: const TextStyle(fontWeight: FontWeight.w600)),
                const SizedBox(height: 4),
                const Text(
                  'The Society Head signs in with this email and the temporary password, '
                  'then sets their own password.',
                  style: TextStyle(fontSize: 12),
                ),
                const SizedBox(height: 14),
                TextFormField(
                  key: const Key('head-name'),
                  controller: _name,
                  decoration: const InputDecoration(labelText: 'Full name *', border: OutlineInputBorder()),
                  validator: (v) => (v == null || v.trim().length < 2) ? 'Enter the full name' : null,
                ),
                const SizedBox(height: 10),
                TextFormField(
                  key: const Key('head-email'),
                  controller: _email,
                  keyboardType: TextInputType.emailAddress,
                  decoration: const InputDecoration(labelText: 'Login email *', border: OutlineInputBorder()),
                  validator: (v) {
                    final t = v?.trim() ?? '';
                    return RegExp(r'^[^@\s]+@[^@\s]+\.[^@\s]+$').hasMatch(t) ? null : 'Enter a valid email';
                  },
                ),
                const SizedBox(height: 10),
                TextFormField(
                  key: const Key('head-mobile'),
                  controller: _mobile,
                  keyboardType: TextInputType.phone,
                  decoration: const InputDecoration(labelText: 'Mobile', border: OutlineInputBorder()),
                  validator: (v) {
                    final t = v?.trim() ?? '';
                    if (t.isEmpty) return null;
                    return RegExp(r'^\+?[0-9 ]{7,15}$').hasMatch(t) ? null : 'Enter a valid mobile number';
                  },
                ),
                const SizedBox(height: 10),
                Row(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Expanded(
                      child: TextFormField(
                        key: const Key('head-password'),
                        controller: _password,
                        obscureText: _obscure,
                        decoration: InputDecoration(
                          labelText: 'Temporary password *',
                          helperText: 'At least $kHeadPasswordMin characters',
                          border: const OutlineInputBorder(),
                          suffixIcon: IconButton(
                            tooltip: _obscure ? 'Show password' : 'Hide password',
                            icon: Icon(_obscure ? Icons.visibility : Icons.visibility_off),
                            onPressed: () => setState(() => _obscure = !_obscure),
                          ),
                        ),
                        validator: (v) {
                          if (v == null || v.length < kHeadPasswordMin) return 'Use at least $kHeadPasswordMin characters';
                          if (v.length > 128) return 'Use at most 128 characters';
                          return null;
                        },
                      ),
                    ),
                    const SizedBox(width: 8),
                    Padding(
                      padding: const EdgeInsets.only(top: 6),
                      child: OutlinedButton.icon(
                        key: const Key('head-generate'),
                        onPressed: _saving ? null : _generate,
                        icon: const Icon(Icons.auto_fix_high, size: 16),
                        label: const Text('Generate'),
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 10),
                TextFormField(
                  key: const Key('head-confirm'),
                  controller: _confirm,
                  obscureText: _obscure,
                  decoration: const InputDecoration(labelText: 'Confirm temporary password *', border: OutlineInputBorder()),
                  validator: (v) => v != _password.text ? 'Passwords do not match' : null,
                ),
                if (_error != null) ...[
                  const SizedBox(height: 10),
                  Text(_error!, style: TextStyle(color: Theme.of(context).colorScheme.error)),
                ],
              ],
            ),
          ),
        ),
      ),
      actions: [
        TextButton(onPressed: _saving ? null : () => Navigator.pop(context), child: const Text('Cancel')),
        FilledButton(
          key: const Key('head-submit'),
          onPressed: _saving ? null : () => _submit(),
          child: Text(_saving ? 'Saving...' : (widget.replace ? 'Replace Head' : 'Appoint Head')),
        ),
      ],
    );
  }
}
