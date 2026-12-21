import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'package:saark_bms_frontend/features/auth/state/auth_provider.dart';
import 'package:saark_bms_frontend/features/distribution/presentation/distributor_portal_screen.dart';
import 'package:saark_bms_frontend/features/operations/presentation/operations_portal_screen.dart';
import 'package:saark_bms_frontend/features/hierarchy/presentation/organisation_portal_screen.dart';
import 'package:saark_bms_frontend/core/network/api_client.dart';
import 'package:saark_bms_frontend/features/hierarchy/presentation/builder_portal_screen.dart';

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
  String _verifyState = 'idle'; // idle | valid | used | expired | invalid | network | existing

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
      final data = Map<String, dynamic>.from(res as Map);
      setState(() {
        _verified = data;
        _verifyState = data['existingAccount'] == true ? 'existing' : 'valid';
        _loading = false;
      });
    } on ApiException catch (e) {
      if (!mounted) return;
      final msg = e.message.toLowerCase();
      final nextState = msg.contains('already') || msg.contains('used')
          ? 'used'
          : msg.contains('expir')
              ? 'expired'
              : 'invalid';
      setState(() {
        _verifyState = nextState;
        _error = e.message;
        _loading = false;
      });
    } catch (_) {
      if (!mounted) return;
      setState(() {
        _verifyState = 'network';
        _error = "Couldn't check this link. Try again.";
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

  void _goToSignIn() async {
    final auth = context.read<AuthProvider>();
    if (auth.isAuthenticated) {
      await auth.logout();
    }
    if (!mounted) return;
    final role = _verified?['role']?.toString();
    // Businesses inside a Distributor network sign in from the Distributor
    // portal; the Organisation/Builder portals are for independent businesses.
    final inNetwork = _verified?['inDistributorNetwork'] == true ||
        (_verified?['inDistributorNetwork'] == null &&
            (_verified?['distributorId']?.toString().isNotEmpty ?? false));
    // Staff/Technician accounts have no sign-in portal in this app yet: return
    // to the start page (now signed out) rather than a business portal.
    if (role == 'staff' || role == 'technician') {
      Navigator.of(context).popUntil((r) => r.isFirst);
      return;
    }
    // Route by the INVITED role only (never by the inviter or a previous
    // session): a Society Head always signs in to the Society Head portal,
    // which opens that society's workspace.
    final target = switch (role) {
      'society_admin' => const OperationsPortalScreen(),
      'organisation_admin' when !inNetwork => const OrganisationPortalScreen(),
      'builder_admin' || 'subbuilder_admin' when !inNetwork => const BuilderPortalScreen(),
      _ => const DistributorPortalScreen(),
    };
    // Keep the auth-aware root (main.dart) beneath the portal so a successful
    // sign-in pops back to it and opens the workspace; drop the activation page.
    Navigator.of(context).pushAndRemoveUntil(
      MaterialPageRoute(builder: (_) => target),
      (r) => r.isFirst,
    );
  }

  @override
  Widget build(BuildContext context) {
    final auth = context.watch<AuthProvider>();
    const navy = Color(0xFF0B202D);
    const teal = Color(0xFF0D9488);
    final wide = MediaQuery.of(context).size.width >= 900;
    final brandName = _verified?['brandName']?.toString() ?? 'SAARK BMS';
    final workspaceName = _verified?['companyName']?.toString() ??
        _verified?['workspaceName']?.toString() ??
        'your business';

    // Someone else is signed in in this browser: never show their workspace.
    // The invited account itself (an existing user) may stay signed in, since
    // activating an existing account requires that session.
    final signedInEmail = auth.user?['email']?.toString() ?? 'another user';
    final invitedEmail = _verified?['email']?.toString().toLowerCase();
    final sameAccount = invitedEmail != null && signedInEmail.toLowerCase() == invitedEmail;
    if (auth.isAuthenticated && !_activated && !sameAccount) {
      return Scaffold(
        backgroundColor: const Color(0xFFF1F5F9),
        appBar: AppBar(
          backgroundColor: navy,
          foregroundColor: Colors.white,
          title: const Text('Account Activation'),
        ),
        body: Center(
          child: Card(
            margin: const EdgeInsets.all(24),
            child: Padding(
              padding: const EdgeInsets.all(24),
              child: ConstrainedBox(
                constraints: const BoxConstraints(maxWidth: 420),
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Text(
                      "You're signed in as $signedInEmail.",
                      key: const ValueKey('activation-signed-in-as'),
                      textAlign: TextAlign.center,
                      style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w600),
                    ),
                    const SizedBox(height: 6),
                    const Text(
                      'This invitation is for a different account. Continue as the new user to activate it; you will be signed out of the current account.',
                      textAlign: TextAlign.center,
                      style: TextStyle(fontSize: 13),
                    ),
                    const SizedBox(height: 16),
                    // No "Cancel" back to the page underneath: that is the
                    // previous user's workspace.
                    FilledButton(
                      key: const ValueKey('activation-continue-as-new-user'),
                      style: FilledButton.styleFrom(backgroundColor: teal),
                      onPressed: () => auth.logout(),
                      child: const Text('Continue as new user'),
                    ),
                  ],
                ),
              ),
            ),
          ),
        ),
      );
    }

    final formCard = Center(
      child: SingleChildScrollView(
        padding: EdgeInsets.symmetric(horizontal: wide ? 32 : 20, vertical: 24),
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 440),
          child: Card(
            child: Padding(
              padding: const EdgeInsets.all(24),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  const Text('Account Activation',
                      style: TextStyle(fontSize: 22, fontWeight: FontWeight.bold)),
                  const SizedBox(height: 12),
                  if (_loading)
                    const Center(
                      child: Padding(
                        padding: EdgeInsets.symmetric(vertical: 24),
                        child: CircularProgressIndicator(),
                      ),
                    )
                  else if (_activated) ...[
                    const Icon(Icons.check_circle, color: teal, size: 48),
                    const SizedBox(height: 12),
                    const Text('Account Activated Successfully',
                        style: TextStyle(fontSize: 20, fontWeight: FontWeight.bold)),
                    const SizedBox(height: 8),
                    Text('Company: $workspaceName'),
                    const SizedBox(height: 16),
                    FilledButton(
                      style: FilledButton.styleFrom(backgroundColor: teal),
                      onPressed: _goToSignIn,
                      child: const Text('Sign in'),
                    ),
                  ] else if (_verifyState == 'used') ...[
                    const Text('Your account is already set up.',
                        style: TextStyle(fontSize: 15)),
                    const SizedBox(height: 16),
                    FilledButton(
                      style: FilledButton.styleFrom(backgroundColor: teal),
                      onPressed: _goToSignIn,
                      child: const Text('Sign in'),
                    ),
                  ] else if (_verifyState == 'expired') ...[
                    Text(
                      'This invitation has expired. Ask $brandName to resend it.',
                      style: const TextStyle(fontSize: 15),
                    ),
                  ] else if (_verifyState == 'invalid') ...[
                    const Text("This link isn't valid.",
                        style: TextStyle(fontSize: 15)),
                    const SizedBox(height: 16),
                    FilledButton(
                      style: FilledButton.styleFrom(backgroundColor: teal),
                      onPressed: _goToSignIn,
                      child: const Text('Sign in'),
                    ),
                  ] else if (_verifyState == 'network') ...[
                    const Text("Couldn't check this link. Try again.",
                        style: TextStyle(fontSize: 15)),
                    const SizedBox(height: 16),
                    FilledButton(
                      style: FilledButton.styleFrom(backgroundColor: teal),
                      onPressed: _verify,
                      child: const Text('Retry'),
                    ),
                  ] else if (_verifyState == 'existing') ...[
                    Text(
                      "You're joining $brandName as $_roleLabel of $workspaceName.",
                      style: const TextStyle(fontSize: 14),
                    ),
                    const SizedBox(height: 8),
                    const Text('Sign in to accept this invitation.',
                        style: TextStyle(fontSize: 14, fontWeight: FontWeight.w600)),
                    const SizedBox(height: 16),
                    FilledButton(
                      style: FilledButton.styleFrom(backgroundColor: teal),
                      onPressed: _goToSignIn,
                      child: const Text('Sign in to accept'),
                    ),
                  ] else if (_verifyState == 'valid') ...[
                    Text(
                      "You're joining $brandName as $_roleLabel of $workspaceName",
                      style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w600),
                    ),
                    const SizedBox(height: 16),
                    if (_error != null)
                      Padding(
                        padding: const EdgeInsets.only(bottom: 12),
                        child: Text(_error!, style: const TextStyle(color: Colors.red)),
                      ),
                    TextField(
                      controller: _passCtrl,
                      obscureText: true,
                      decoration: const InputDecoration(
                        labelText: 'Password (12+ characters)',
                        border: OutlineInputBorder(),
                      ),
                    ),
                    const SizedBox(height: 12),
                    TextField(
                      controller: _confirmCtrl,
                      obscureText: true,
                      decoration: const InputDecoration(
                        labelText: 'Confirm password',
                        border: OutlineInputBorder(),
                      ),
                    ),
                    const SizedBox(height: 8),
                    CheckboxListTile(
                      contentPadding: EdgeInsets.zero,
                      value: _acceptedTerms,
                      onChanged: (v) => setState(() => _acceptedTerms = v ?? false),
                      title: Text(_agreementLabel, style: const TextStyle(fontSize: 12.5)),
                    ),
                    const SizedBox(height: 12),
                    FilledButton(
                      style: FilledButton.styleFrom(backgroundColor: teal),
                      onPressed: _activate,
                      child: const Text('Activate'),
                    ),
                  ] else ...[
                    TextField(
                      controller: _tokenCtrl,
                      decoration: const InputDecoration(
                        labelText: 'Invitation token',
                        border: OutlineInputBorder(),
                      ),
                    ),
                    const SizedBox(height: 12),
                    FilledButton(
                      style: FilledButton.styleFrom(backgroundColor: teal),
                      onPressed: _verify,
                      child: const Text('Verify Invitation'),
                    ),
                  ],
                ],
              ),
            ),
          ),
        ),
      ),
    );

    return Scaffold(
      backgroundColor: const Color(0xFFF1F5F9),
      appBar: AppBar(
        backgroundColor: navy,
        foregroundColor: Colors.white,
        title: Text('Activate $_roleLabel Account'),
      ),
      body: wide
          ? Row(
              children: [
                Expanded(
                  flex: 4,
                  child: Container(
                    color: navy,
                    padding: const EdgeInsets.all(40),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      mainAxisAlignment: MainAxisAlignment.center,
                      children: [
                        const Icon(Icons.apartment_rounded, color: Color(0xFF5EEAD4), size: 36),
                        const SizedBox(height: 16),
                        Text(
                          'Set up your\n$brandName account.',
                          key: const ValueKey('activation-brand-panel'),
                          style: const TextStyle(
                            color: Colors.white,
                            fontSize: 28,
                            fontWeight: FontWeight.bold,
                            height: 1.2,
                          ),
                        ),
                      ],
                    ),
                  ),
                ),
                Expanded(flex: 6, child: formCard),
              ],
            )
          : formCard,
    );
  }
}
