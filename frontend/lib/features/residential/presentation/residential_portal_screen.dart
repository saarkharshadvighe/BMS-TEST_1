import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'package:saark_bms_frontend/features/auth/state/auth_provider.dart';
import 'package:saark_bms_frontend/core/network/api_client.dart';
import 'package:saark_bms_frontend/features/auth/presentation/forgot_password_screen.dart';
import 'join_society_wizard_screen.dart';

/// Resident-friendly text for a failed sign-in. The backend refuses pending and
/// rejected memberships with its own message; wrong credentials stay generic.
String residentLoginMessage(Object e) {
  final raw = e is ApiException ? e.message : e.toString().replaceFirst('Exception: ', '');
  final lower = raw.toLowerCase();
  if (lower.contains('pending email verification')) {
    return 'Please verify your email first. Use "New resident? Sign up" to finish verification.';
  }
  if (lower.contains('pending society head approval')) {
    return "Your registration is waiting for your Society Head's approval. You can sign in once it is approved.";
  }
  if (lower.contains('rejected')) {
    return 'Your registration was not approved. Please contact your society office.';
  }
  if (e is ApiException && (e.statusCode == 401 || e.statusCode == 400) &&
      (lower.contains('invalid') || lower.contains('credential') || lower.contains('password'))) {
    return 'Incorrect email or password.';
  }
  return raw;
}

class ResidentialPortalScreen extends StatefulWidget {
  const ResidentialPortalScreen({super.key});

  @override
  State<ResidentialPortalScreen> createState() =>
      _ResidentialPortalScreenState();
}

class _ResidentialPortalScreenState extends State<ResidentialPortalScreen> {
  final _emailCtrl = TextEditingController();
  final _passCtrl = TextEditingController();
  bool _obscure = true;
  bool _loading = false;
  String? _error;

  Future<void> _signIn() async {
    final email = _emailCtrl.text.trim();
    if (!RegExp(r'^[^\s@]+@[^\s@]+\.[^\s@]+$').hasMatch(email) || _passCtrl.text.isEmpty) {
      setState(() => _error = 'Enter your email address and password.');
      return;
    }
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      await context.read<AuthProvider>().login(
            _emailCtrl.text.trim(),
            _passCtrl.text,
            portal: 'residential',
          );
      if (mounted) Navigator.of(context).popUntil((r) => r.isFirst);
    } catch (e) {
      var errorMessage = residentLoginMessage(e);
      if (e is WorkspaceSelectionRequired && mounted) {
        final selectionError = e;
        final selected = await showDialog<String>(
          context: context,
          builder: (ctx) => SimpleDialog(
            title: const Text('Choose residential property'),
            children: selectionError.assignments.map((a) => SimpleDialogOption(
              onPressed: () => Navigator.pop(ctx, a['id']?.toString()),
              child: Text('Society ${a['societyId'] ?? ''} • Flat ${a['flatId'] ?? ''}'),
            )).toList(),
          ),
        );
        if (selected != null && mounted) {
          try {
            await context.read<AuthProvider>().login(
                _emailCtrl.text.trim(), _passCtrl.text,
                portal: 'residential', assignmentId: selected);
            if (mounted) Navigator.of(context).popUntil((r) => r.isFirst);
            return;
          } catch (retryError) {
            errorMessage = residentLoginMessage(retryError);
          }
        }
      }
      if (mounted) setState(() => _error = errorMessage);
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    const navy = Color(0xFF0D2432);
    const teal = Color(0xFF0D9488);

    return Scaffold(
      backgroundColor: const Color(0xFFEFF3F7),
      appBar: AppBar(
        backgroundColor: navy,
        foregroundColor: Colors.white,
        title: const Row(
          children: [
            Icon(Icons.home_rounded, color: Color(0xFF5EEAD4)),
            SizedBox(width: 10),
            Text('SAARK Living', style: TextStyle(fontWeight: FontWeight.bold)),
          ],
        ),
      ),
      body: Center(
        child: SingleChildScrollView(
          padding: const EdgeInsets.all(24),
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 440),
            child: Card(
              child: Padding(
                padding: const EdgeInsets.all(28),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    const Text('SAARK Living',
                        style: TextStyle(
                            fontSize: 24,
                            fontWeight: FontWeight.bold,
                            color: navy)),
                    const SizedBox(height: 4),
                    const Text('Stay connected to your home.',
                        style: TextStyle(color: Color(0xFF64748B))),
                    const SizedBox(height: 20),
                    TextField(
                      key: const ValueKey('resident-login-email'),
                      keyboardType: TextInputType.emailAddress,
                      controller: _emailCtrl,
                      decoration: const InputDecoration(
                        labelText: 'Registered email address',
                        border: OutlineInputBorder(),
                      ),
                    ),
                    const SizedBox(height: 14),
                    TextField(
                      key: const ValueKey('resident-login-password'),
                      controller: _passCtrl,
                      obscureText: _obscure,
                      decoration: InputDecoration(
                        labelText: 'Password',
                        border: const OutlineInputBorder(),
                        suffixIcon: IconButton(
                          icon: Icon(_obscure
                              ? Icons.visibility_off
                              : Icons.visibility),
                          onPressed: () =>
                              setState(() => _obscure = !_obscure),
                        ),
                      ),
                    ),
                    if (_error != null) ...[
                      const SizedBox(height: 10),
                      Text(_error!,
                          style:
                              const TextStyle(color: Colors.red, fontSize: 12)),
                    ],
                    const SizedBox(height: 18),
                    FilledButton(
                      style: FilledButton.styleFrom(
                        backgroundColor: teal,
                        padding: const EdgeInsets.symmetric(vertical: 14),
                      ),
                      onPressed: _loading ? null : _signIn,
                      child: Text(_loading ? 'Signing in...' : 'Sign in'),
                    ),
                    Align(
                      alignment: Alignment.centerRight,
                      child: TextButton(
                        key: const ValueKey('resident-forgot-password'),
                        onPressed: () => Navigator.of(context).push(MaterialPageRoute(
                          builder: (_) => ForgotPasswordScreen(initialEmail: _emailCtrl.text.trim()),
                        )),
                        child: const Text('Forgot password?'),
                      ),
                    ),
                    const SizedBox(height: 12),
                    OutlinedButton.icon(
                      onPressed: () {
                        Navigator.of(context).push(
                          MaterialPageRoute(
                            builder: (_) => const JoinSocietyWizardScreen(),
                          ),
                        );
                      },
                      icon: const Icon(Icons.group_add_outlined, size: 18),
                      label: const Text('New resident? Sign up'),
                    ),
                  ],
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}
