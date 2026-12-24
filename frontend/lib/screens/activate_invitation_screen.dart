import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../providers/auth_provider.dart';
import '../utils/form_validators.dart';
import '../widgets/validated_form_fields.dart';
import 'distributor_portal_screen.dart';
import 'operations_portal_screen.dart';

class ActivateInvitationScreen extends StatefulWidget {
  final String? initialToken;
  const ActivateInvitationScreen({super.key, this.initialToken});

  @override
  State<ActivateInvitationScreen> createState() =>
      _ActivateInvitationScreenState();
}

class _ActivateInvitationScreenState extends State<ActivateInvitationScreen> {
  final _formKey = GlobalKey<FormState>();
  final _tokenCtrl = TextEditingController();
  final _passCtrl = TextEditingController();
  final _confirmCtrl = TextEditingController();
  Map<String, dynamic>? _verified;
  bool _loading = false;
  bool _acceptedTerms = false;
  bool _activated = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    if (widget.initialToken != null && widget.initialToken!.isNotEmpty) {
      _tokenCtrl.text = widget.initialToken!;
      WidgetsBinding.instance.addPostFrameCallback((_) => _verify());
    }
  }

  Future<void> _verify() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final res = await context.read<AuthProvider>().api.post(
        '/invitations/verify',
        {'token': _tokenCtrl.text.trim()},
      );
      if (!mounted) return;
      setState(() {
        _verified = Map<String, dynamic>.from(res as Map);
        _loading = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _error = ApiErrorMapper.format(e);
        _loading = false;
      });
    }
  }

  Future<void> _activate() async {
    if (_loading) return;
    if (!(_formKey.currentState?.validate() ?? false)) return;
    if (!_acceptedTerms) {
      setState(() => _error = 'Please accept the distributor agreement');
      return;
    }
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      await context.read<AuthProvider>().api.post(
        '/invitations/activate',
        {
          'token': _tokenCtrl.text.trim(),
          'password': _passCtrl.text,
          'confirmPassword': _confirmCtrl.text,
        },
      );
      if (!mounted) return;
      setState(() {
        _activated = true;
        _loading = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _error = ApiErrorMapper.format(e);
        _loading = false;
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    const navy = Color(0xFF0B202D);
    const teal = Color(0xFF0D9488);
    return Scaffold(
      backgroundColor: const Color(0xFFF1F5F9),
      appBar: AppBar(
        backgroundColor: navy,
        foregroundColor: Colors.white,
        title: const Text('Activate Distributor Account'),
      ),
      body: Center(
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 440),
          child: Card(
            margin: const EdgeInsets.all(24),
            child: Padding(
              padding: const EdgeInsets.all(28),
              child: Form(
                key: _formKey,
                autovalidateMode: AutovalidateMode.onUserInteraction,
              child: Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  const Text('Account Activation',
                      style:
                          TextStyle(fontSize: 22, fontWeight: FontWeight.bold)),
                  const SizedBox(height: 12),
                  if (_activated) ...[
                    const Icon(Icons.check_circle, color: teal, size: 48),
                    const SizedBox(height: 12),
                    const Text('Account Activated Successfully',
                        style: TextStyle(
                            fontSize: 20, fontWeight: FontWeight.bold)),
                    const SizedBox(height: 8),
                    Text('Company: ${_verified?['companyName'] ?? '-'}'),
                    Text('Distributor ID: ${_verified?['distributorId'] ?? '-'}'),
                    const SizedBox(height: 16),
                    FilledButton(
                      style: FilledButton.styleFrom(backgroundColor: teal),
                      onPressed: () async {
                        final auth = context.read<AuthProvider>();
                        if (auth.isAuthenticated) {
                          await auth.logout();
                        }
                        if (!context.mounted) return;
                        final role = _verified?['role']?.toString();
                        if (role != 'distributor_admin' && role != 'society_admin') {
                          ScaffoldMessenger.of(context).showSnackBar(
                            const SnackBar(content: Text('This invitation role is not supported for sign-in.')),
                          );
                          return;
                        }
                        Navigator.of(context).pushAndRemoveUntil(
                          MaterialPageRoute(
                            builder: (_) => role == 'society_admin'
                                ? const OperationsPortalScreen()
                                : const DistributorPortalScreen(),
                          ),
                          (r) => false,
                        );
                      },
                      child: const Text('Continue to Sign In'),
                    ),
                  ] else if (_verified == null) ...[
                    TextField(
                      controller: _tokenCtrl,
                      decoration: const InputDecoration(
                        labelText: 'Invitation Token',
                        border: OutlineInputBorder(),
                      ),
                    ),
                    const SizedBox(height: 14),
                    FilledButton(
                      style: FilledButton.styleFrom(backgroundColor: teal),
                      onPressed: _loading ? null : _verify,
                      child: Text(_loading ? 'Verifying...' : 'Verify Token'),
                    ),
                  ] else ...[
                    Text('Company: ${_verified!['companyName']}'),
                    Text('Email: ${_verified!['email']}'),
                    Text('Role: ${_verified!['role']}'),
                    const SizedBox(height: 14),
                    AppPasswordField(
                      controller: _passCtrl,
                      label: 'Create Password *',
                      enabled: !_loading,
                    ),
                    const SizedBox(height: 12),
                    AppConfirmPasswordField(
                      controller: _confirmCtrl,
                      passwordController: _passCtrl,
                      enabled: !_loading,
                    ),
                    const SizedBox(height: 12),
                    CheckboxListTile(
                      contentPadding: EdgeInsets.zero,
                      value: _acceptedTerms,
                      onChanged: (v) =>
                          setState(() => _acceptedTerms = v ?? false),
                      title: const Text(
                        'I accept the SAARK Distributor Agreement & Terms',
                        style: TextStyle(fontSize: 13),
                      ),
                    ),
                    const SizedBox(height: 12),
                    FilledButton(
                      style: FilledButton.styleFrom(backgroundColor: teal),
                      onPressed: _loading ? null : _activate,
                      child:
                          Text(_loading ? 'Activating...' : 'Activate Account'),
                    ),
                  ],
                  if (_error != null) ...[
                    const SizedBox(height: 12),
                    Text(_error!,
                        style:
                            const TextStyle(color: Colors.red, fontSize: 12)),
                  ],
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
