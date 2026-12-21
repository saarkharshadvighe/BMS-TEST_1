import 'dart:async';
import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'package:saark_bms_frontend/features/auth/state/auth_provider.dart';

class VerifyEmailCodeScreen extends StatefulWidget {
  final String? distributorName;
  final String? businessName;
  final bool pendingApproval;
  final VoidCallback onVerified;
  final VoidCallback onBackToSignIn;

  const VerifyEmailCodeScreen({
    super.key,
    required this.onVerified,
    required this.onBackToSignIn,
    this.distributorName,
    this.businessName,
    this.pendingApproval = false,
  });

  @override
  State<VerifyEmailCodeScreen> createState() => _VerifyEmailCodeScreenState();
}

class _VerifyEmailCodeScreenState extends State<VerifyEmailCodeScreen> {
  final _codeCtrl = TextEditingController();
  bool _loading = false;
  String? _error;
  int _cooldown = 60;
  Timer? _timer;

  @override
  void initState() {
    super.initState();
    _startCooldown();
  }

  @override
  void dispose() {
    _timer?.cancel();
    _codeCtrl.dispose();
    super.dispose();
  }

  void _startCooldown() {
    _timer?.cancel();
    setState(() => _cooldown = 60);
    _timer = Timer.periodic(const Duration(seconds: 1), (t) {
      if (!mounted) return;
      if (_cooldown <= 1) {
        t.cancel();
        setState(() => _cooldown = 0);
      } else {
        setState(() => _cooldown--);
      }
    });
  }

  Future<void> _verify() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      await context
          .read<AuthProvider>()
          .api
          .post('/auth/verify-email-code', {'code': _codeCtrl.text.trim()});
      if (!mounted) return;
      widget.onVerified();
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _error = e.toString();
        _loading = false;
      });
    }
  }

  Future<void> _resend() async {
    if (_cooldown > 0) return;
    setState(() => _error = null);
    try {
      await context.read<AuthProvider>().api.post('/auth/resend-email-code', {});
      _startCooldown();
    } catch (e) {
      if (mounted) setState(() => _error = e.toString());
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: const Color(0xFFF1F5F9),
      body: Center(
        child: Card(
          margin: const EdgeInsets.all(24),
          child: SizedBox(
            width: 420,
            child: Padding(
              padding: const EdgeInsets.all(24),
              child: widget.pendingApproval
                  ? Column(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        const Icon(Icons.hourglass_top, size: 44, color: Color(0xFFD97706)),
                        const SizedBox(height: 12),
                        Text(
                          'Waiting for ${widget.distributorName ?? 'Distributor'} to approve ${widget.businessName ?? 'your business'}.',
                          textAlign: TextAlign.center,
                          style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w600),
                        ),
                        const SizedBox(height: 16),
                        FilledButton(
                          onPressed: widget.onBackToSignIn,
                          child: const Text('Back to sign in'),
                        ),
                      ],
                    )
                  : Column(
                      mainAxisSize: MainAxisSize.min,
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: [
                        const Text('Verify your email',
                            style: TextStyle(fontSize: 20, fontWeight: FontWeight.bold)),
                        const SizedBox(height: 6),
                        const Text('Enter the 6-digit code sent to your email.',
                            style: TextStyle(fontSize: 13, color: Color(0xFF64748B))),
                        const SizedBox(height: 14),
                        if (_error != null)
                          Padding(
                            padding: const EdgeInsets.only(bottom: 10),
                            child: Text(_error!, style: const TextStyle(color: Colors.red)),
                          ),
                        TextField(
                          controller: _codeCtrl,
                          keyboardType: TextInputType.number,
                          maxLength: 6,
                          decoration: const InputDecoration(
                            labelText: '6-digit code',
                            border: OutlineInputBorder(),
                          ),
                        ),
                        const SizedBox(height: 10),
                        FilledButton(
                          onPressed: _loading ? null : _verify,
                          child: Text(_loading ? 'Verifying...' : 'Verify'),
                        ),
                        TextButton(
                          onPressed: _cooldown > 0 ? null : _resend,
                          child: Text(_cooldown > 0
                              ? 'Resend code (${_cooldown}s)'
                              : 'Resend code'),
                        ),
                      ],
                    ),
            ),
          ),
        ),
      ),
    );
  }
}
