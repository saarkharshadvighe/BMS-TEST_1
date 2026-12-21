import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'package:saark_bms_frontend/core/network/api_client.dart';
import 'package:saark_bms_frontend/features/auth/state/auth_provider.dart';

/// Forgot password: email → 6-digit code by email → new password.
/// The backend answers the same way whether or not the email has an account.
class ForgotPasswordScreen extends StatefulWidget {
  const ForgotPasswordScreen({super.key, this.initialEmail});
  final String? initialEmail;

  @override
  State<ForgotPasswordScreen> createState() => _ForgotPasswordScreenState();
}

class _ForgotPasswordScreenState extends State<ForgotPasswordScreen> {
  late final _email = TextEditingController(text: widget.initialEmail ?? '');
  final _code = TextEditingController();
  final _password = TextEditingController();
  final _confirm = TextEditingController();
  final _formKey = GlobalKey<FormState>();
  bool _codeSent = false;
  bool _done = false;
  bool _loading = false;
  bool _obscure = true;
  String? _error;
  String? _info;

  @override
  void dispose() {
    for (final c in [_email, _code, _password, _confirm]) {
      c.dispose();
    }
    super.dispose();
  }

  String _msg(Object e) => e is ApiException ? e.message : 'Something went wrong. Try again.';

  Future<void> _requestCode() async {
    final email = _email.text.trim();
    if (!RegExp(r'^[^\s@]+@[^\s@]+\.[^\s@]+$').hasMatch(email)) {
      setState(() => _error = 'Enter a valid email address');
      return;
    }
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final res = await context.read<AuthProvider>().api.post('/auth/forgot-password', {'email': email});
      if (!mounted) return;
      setState(() {
        _codeSent = true;
        _info = (res is Map ? res['message'] : null)?.toString() ??
            'If an account exists for this email, a reset code has been sent.';
      });
    } catch (e) {
      if (mounted) setState(() => _error = _msg(e));
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _reset() async {
    if (!(_formKey.currentState?.validate() ?? false)) return;
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      await context.read<AuthProvider>().api.post('/auth/reset-password', {
        'email': _email.text.trim(),
        'code': _code.text.trim(),
        'newPassword': _password.text,
      });
      if (mounted) setState(() => _done = true);
    } catch (e) {
      if (mounted) setState(() => _error = _msg(e));
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    const teal = Color(0xFF0D9488);
    return Scaffold(
      backgroundColor: const Color(0xFFEFF3F7),
      appBar: AppBar(
        backgroundColor: const Color(0xFF0D2432),
        foregroundColor: Colors.white,
        title: const Text('Reset password'),
      ),
      body: Center(
        child: SingleChildScrollView(
          padding: const EdgeInsets.all(24),
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 440),
            child: Card(
              child: Padding(
                padding: const EdgeInsets.all(28),
                child: _done
                    ? Column(
                        mainAxisSize: MainAxisSize.min,
                        crossAxisAlignment: CrossAxisAlignment.stretch,
                        children: [
                          const Icon(Icons.check_circle, color: teal, size: 44),
                          const SizedBox(height: 12),
                          const Text('Your password has been changed.',
                              style: TextStyle(fontSize: 18, fontWeight: FontWeight.bold)),
                          const SizedBox(height: 6),
                          const Text('Sign in with your new password.'),
                          const SizedBox(height: 18),
                          FilledButton(
                            style: FilledButton.styleFrom(backgroundColor: teal),
                            onPressed: () => Navigator.pop(context),
                            child: const Text('Back to sign in'),
                          ),
                        ],
                      )
                    : Form(
                        key: _formKey,
                        child: Column(
                          mainAxisSize: MainAxisSize.min,
                          crossAxisAlignment: CrossAxisAlignment.stretch,
                          children: [
                            const Text('Forgot your password?',
                                style: TextStyle(fontSize: 20, fontWeight: FontWeight.bold)),
                            const SizedBox(height: 6),
                            const Text('We will email you a 6-digit code to set a new password.'),
                            const SizedBox(height: 16),
                            TextFormField(
                              key: const ValueKey('reset-email'),
                              controller: _email,
                              enabled: !_codeSent,
                              keyboardType: TextInputType.emailAddress,
                              decoration: const InputDecoration(labelText: 'Email address', border: OutlineInputBorder()),
                            ),
                            if (_codeSent) ...[
                              const SizedBox(height: 12),
                              TextFormField(
                                key: const ValueKey('reset-code'),
                                controller: _code,
                                keyboardType: TextInputType.number,
                                maxLength: 6,
                                decoration: const InputDecoration(labelText: '6-digit code', border: OutlineInputBorder()),
                                validator: (v) => RegExp(r'^\d{6}$').hasMatch((v ?? '').trim()) ? null : 'Enter the 6-digit code',
                              ),
                              TextFormField(
                                key: const ValueKey('reset-password'),
                                controller: _password,
                                obscureText: _obscure,
                                decoration: InputDecoration(
                                  labelText: 'New password',
                                  helperText: 'At least 8 characters with a letter and a number',
                                  border: const OutlineInputBorder(),
                                  suffixIcon: IconButton(
                                    icon: Icon(_obscure ? Icons.visibility_off : Icons.visibility),
                                    onPressed: () => setState(() => _obscure = !_obscure),
                                  ),
                                ),
                                validator: (v) => (v ?? '').length < 8 ? 'Use at least 8 characters' : null,
                              ),
                              const SizedBox(height: 12),
                              TextFormField(
                                key: const ValueKey('reset-confirm'),
                                controller: _confirm,
                                obscureText: _obscure,
                                decoration: const InputDecoration(labelText: 'Confirm new password', border: OutlineInputBorder()),
                                validator: (v) => v != _password.text ? 'Passwords do not match' : null,
                              ),
                            ],
                            if (_info != null) ...[
                              const SizedBox(height: 10),
                              Text(_info!, style: const TextStyle(color: teal)),
                            ],
                            if (_error != null) ...[
                              const SizedBox(height: 10),
                              Text(_error!, style: const TextStyle(color: Colors.red)),
                            ],
                            const SizedBox(height: 16),
                            FilledButton(
                              style: FilledButton.styleFrom(backgroundColor: teal, padding: const EdgeInsets.symmetric(vertical: 14)),
                              onPressed: _loading ? null : (_codeSent ? _reset : _requestCode),
                              child: Text(_codeSent ? 'Set new password' : 'Send code'),
                            ),
                            if (_codeSent)
                              TextButton(
                                onPressed: _loading ? null : _requestCode,
                                child: const Text('Send a new code'),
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
