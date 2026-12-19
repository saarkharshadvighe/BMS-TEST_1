import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'package:saark_bms_frontend/features/auth/state/auth_provider.dart';

class AdministratorInvitationScreen extends StatefulWidget {
  final String workspaceName;
  final String endpoint;
  final String roleLabel;

  const AdministratorInvitationScreen({super.key, required this.workspaceName, required this.endpoint, required this.roleLabel});

  @override
  State<AdministratorInvitationScreen> createState() => _AdministratorInvitationScreenState();
}

class _AdministratorInvitationScreenState extends State<AdministratorInvitationScreen> {
  final _formKey = GlobalKey<FormState>();
  final _name = TextEditingController();
  final _email = TextEditingController();
  final _mobile = TextEditingController();
  bool _submitting = false;
  String? _error;

  @override
  void dispose() { _name.dispose(); _email.dispose(); _mobile.dispose(); super.dispose(); }

  Future<void> _submit() async {
    if (!_formKey.currentState!.validate() || _submitting) return;
    setState(() { _submitting = true; _error = null; });
    try {
      await context.read<AuthProvider>().api.post(widget.endpoint, {'fullName': _name.text.trim(), 'email': _email.text.trim(), 'mobile': _mobile.text.trim()});
      if (mounted) Navigator.of(context).pop(true);
    } catch (_) {
      if (mounted) setState(() { _submitting = false; _error = 'Unable to send this invitation. Check the details and try again.'; });
    }
  }

  String? _required(String? value) => value == null || value.trim().isEmpty ? 'Required' : null;

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: Text('Invite ${widget.roleLabel}')),
      body: Center(
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 620),
          child: SingleChildScrollView(
            padding: const EdgeInsets.all(24),
            child: Form(
              key: _formKey,
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Text('Invite ${widget.roleLabel} to ${widget.workspaceName}', style: Theme.of(context).textTheme.headlineSmall),
                  const SizedBox(height: 8),
                  const Text('The recipient will receive a secure activation link for this workspace.'),
                  const SizedBox(height: 24),
                  TextFormField(controller: _name, validator: _required, decoration: const InputDecoration(labelText: 'Full name *', border: OutlineInputBorder())),
                  const SizedBox(height: 14),
                  TextFormField(controller: _email, validator: (value) => _required(value) ?? (!(value ?? '').contains('@') ? 'Enter a valid email' : null), decoration: const InputDecoration(labelText: 'Email *', border: OutlineInputBorder())),
                  const SizedBox(height: 14),
                  TextFormField(controller: _mobile, decoration: const InputDecoration(labelText: 'Contact number', border: OutlineInputBorder())),
                  if (_error != null) ...[
                    const SizedBox(height: 14),
                    Text(_error!, style: const TextStyle(color: Colors.red)),
                  ],
                  const SizedBox(height: 24),
                  FilledButton(onPressed: _submitting ? null : _submit, child: Text(_submitting ? 'Sending...' : 'Send invitation')),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}
