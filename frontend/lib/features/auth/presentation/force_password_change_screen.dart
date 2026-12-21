import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'package:saark_bms_frontend/core/network/api_client.dart';
import 'package:saark_bms_frontend/features/auth/state/auth_provider.dart';

/// Shown on the first sign-in of an account created with a temporary
/// password (Society Head appointed by its builder/organisation, or a
/// resident added directly by the Society Head). The backend refuses every
/// other call with PASSWORD_CHANGE_REQUIRED until this succeeds.
class ForcePasswordChangeScreen extends StatefulWidget {
  const ForcePasswordChangeScreen({super.key});

  @override
  State<ForcePasswordChangeScreen> createState() => _ForcePasswordChangeScreenState();
}

class _ForcePasswordChangeScreenState extends State<ForcePasswordChangeScreen> {
  final _formKey = GlobalKey<FormState>();
  final _current = TextEditingController();
  final _next = TextEditingController();
  final _confirm = TextEditingController();
  bool _saving = false;
  bool _obscure = true;
  String? _error;

  @override
  void dispose() {
    _current.dispose();
    _next.dispose();
    _confirm.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    if (!_formKey.currentState!.validate()) return;
    setState(() {
      _saving = true;
      _error = null;
    });
    try {
      await context.read<AuthProvider>().changePassword(_current.text, _next.text);
    } on ApiException catch (e) {
      if (mounted) setState(() => _error = e.message);
    } catch (_) {
      if (mounted) setState(() => _error = 'Could not change the password. Try again.');
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final auth = context.watch<AuthProvider>();
    final min = auth.passwordMinLength;
    final theme = Theme.of(context);
    return Scaffold(
      body: Center(
        child: SingleChildScrollView(
          padding: const EdgeInsets.all(24),
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 440),
            child: Card(
              child: Padding(
                padding: const EdgeInsets.all(24),
                child: Form(
                  key: _formKey,
                  child: Column(
                    mainAxisSize: MainAxisSize.min,
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      Icon(Icons.lock_reset, size: 40, color: theme.colorScheme.primary),
                      const SizedBox(height: 12),
                      Text('Set your new password',
                          textAlign: TextAlign.center, style: theme.textTheme.headlineSmall),
                      const SizedBox(height: 8),
                      Text(
                        'You signed in with a temporary password. Choose your own password '
                        '($min or more characters) to continue.',
                        textAlign: TextAlign.center,
                        style: theme.textTheme.bodyMedium,
                      ),
                      const SizedBox(height: 20),
                      TextFormField(
                        key: const Key('force-current'),
                        controller: _current,
                        obscureText: _obscure,
                        decoration: const InputDecoration(labelText: 'Temporary password'),
                        validator: (v) => (v == null || v.isEmpty) ? 'Enter the temporary password' : null,
                      ),
                      const SizedBox(height: 12),
                      TextFormField(
                        key: const Key('force-new'),
                        controller: _next,
                        obscureText: _obscure,
                        decoration: InputDecoration(
                          labelText: 'New password',
                          helperText: 'At least $min characters',
                          suffixIcon: IconButton(
                            tooltip: _obscure ? 'Show passwords' : 'Hide passwords',
                            icon: Icon(_obscure ? Icons.visibility : Icons.visibility_off),
                            onPressed: () => setState(() => _obscure = !_obscure),
                          ),
                        ),
                        validator: (v) {
                          if (v == null || v.length < min) return 'Use at least $min characters';
                          if (v.length > 128) return 'Use at most 128 characters';
                          if (v == _current.text) return 'Choose a different password';
                          return null;
                        },
                      ),
                      const SizedBox(height: 12),
                      TextFormField(
                        key: const Key('force-confirm'),
                        controller: _confirm,
                        obscureText: _obscure,
                        decoration: const InputDecoration(labelText: 'Confirm new password'),
                        validator: (v) => v != _next.text ? 'Passwords do not match' : null,
                      ),
                      if (_error != null) ...[
                        const SizedBox(height: 12),
                        Text(_error!, style: TextStyle(color: theme.colorScheme.error)),
                      ],
                      const SizedBox(height: 20),
                      FilledButton(
                        onPressed: _saving ? null : _submit,
                        child: _saving
                            ? const SizedBox(height: 18, width: 18, child: CircularProgressIndicator(strokeWidth: 2))
                            : const Text('Save and continue'),
                      ),
                      TextButton(
                        onPressed: _saving ? null : () => context.read<AuthProvider>().logout(),
                        child: const Text('Sign out'),
                      ),
                    ],
                  ),
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}
