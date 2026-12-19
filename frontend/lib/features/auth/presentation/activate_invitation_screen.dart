import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'package:saark_bms_frontend/features/auth/state/auth_provider.dart';
import 'package:saark_bms_frontend/features/distribution/presentation/distributor_portal_screen.dart';
import 'package:saark_bms_frontend/features/operations/presentation/operations_portal_screen.dart';
import 'package:saark_bms_frontend/features/hierarchy/presentation/organisation_portal_screen.dart';

class ActivateInvitationScreen extends StatefulWidget {
  final String? initialToken;
  const ActivateInvitationScreen({super.key, this.initialToken});

  @override
  State<ActivateInvitationScreen> createState() =>
      _ActivateInvitationScreenState();
}

class _ActivateInvitationScreenState extends State<ActivateInvitationScreen> {
  final _tokenCtrl = TextEditingController();
  final _passCtrl = TextEditingController();
  final _confirmCtrl = TextEditingController();
  Map<String, dynamic>? _verified;
  bool _loading = false;
  bool _acceptedTerms = false;
  bool _activated = false;
  String? _error;

  String get _role => _verified?['role']?.toString() ?? '';
  String get _roleLabel => switch (_role) {
    'society_admin' => 'Society Head',
    'organisation_admin' => 'Organisation Administrator',
    'builder_admin' => 'Builder Administrator',
    'subbuilder_admin' => 'Sub-builder Administrator',
    'distributor_admin' => 'Distributor Administrator',
    _ => 'Business Administrator',
  };
  String get _agreementLabel => switch (_role) {
    'distributor_admin' => 'I accept the Distributor Agreement & Terms',
    'society_admin' => 'I accept the Society Head Terms',
    'organisation_admin' => 'I accept the Organisation Terms',
    'builder_admin' || 'subbuilder_admin' => 'I accept the Builder Network Terms',
    _ => 'I accept the SAARK Terms',
  };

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
        _error = e.toString();
        _loading = false;
      });
    }
  }

  Future<void> _activate() async {
    if (_passCtrl.text.length < 12) {
      setState(() => _error = 'Password must be at least 12 characters');
      return;
    }
    if (_passCtrl.text != _confirmCtrl.text) {
      setState(() => _error = 'Passwords do not match');
      return;
    }
    if (!_acceptedTerms) {
      setState(() => _error = 'Please accept the $_roleLabel terms');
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
        _error = e.toString();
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
        title: Text('Activate $_roleLabel Account'),
      ),
      body: Center(
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 440),
          child: Card(
            margin: const EdgeInsets.all(24),
            child: Padding(
              padding: const EdgeInsets.all(28),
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
                    if (_role == 'distributor_admin') Text('Distributor ID: ${_verified?['distributorId'] ?? '-'}'),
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
                        if (role != 'distributor_admin' && role != 'society_admin' && role != 'organisation_admin' && role != 'builder_admin' && role != 'subbuilder_admin') {
                          ScaffoldMessenger.of(context).showSnackBar(
                            const SnackBar(content: Text('This invitation role is not supported for sign-in.')),
                          );
                          return;
                        }
                        Navigator.of(context).pushAndRemoveUntil(
                          MaterialPageRoute(
                            builder: (_) => role == 'society_admin'
                                ? const OperationsPortalScreen()
                                : role == 'organisation_admin'
                                    ? const OrganisationPortalScreen()
                                    : role == 'builder_admin' || role == 'subbuilder_admin'
                                        ? const DistributorPortalScreen(forBuilder: true)
                                        : const DistributorPortalScreen(),
                          ),
                          (r) => r.isFirst,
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
                    Text('Role: $_roleLabel'),
                    const SizedBox(height: 14),
                    TextField(
                      controller: _passCtrl,
                      obscureText: true,
                      decoration: const InputDecoration(
                        labelText: 'Create Password',
                        border: OutlineInputBorder(),
                      ),
                    ),
                    const SizedBox(height: 12),
                    TextField(
                      controller: _confirmCtrl,
                      obscureText: true,
                      decoration: const InputDecoration(
                        labelText: 'Confirm Password',
                        border: OutlineInputBorder(),
                      ),
                    ),
                    const SizedBox(height: 12),
                    CheckboxListTile(
                      contentPadding: EdgeInsets.zero,
                      value: _acceptedTerms,
                      onChanged: (v) =>
                          setState(() => _acceptedTerms = v ?? false),
                        title: Text(
                        _agreementLabel,
                        style: const TextStyle(fontSize: 13),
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
    );
  }
}
