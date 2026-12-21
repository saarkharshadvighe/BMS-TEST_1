import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import 'package:saark_bms_frontend/core/network/api_client.dart';
import 'package:saark_bms_frontend/features/auth/state/auth_provider.dart';
import 'package:saark_bms_frontend/features/society/presentation/widgets/appoint_society_head_dialog.dart' show generateTemporaryPassword, showTemporaryPasswordDialog;

/// Resident password rule (same as self-registration): 8–128 characters.
const int kResidentPasswordMin = 8;

/// Society Head only: create a resident account in one of the Society's flats
/// with a temporary password (the resident must change it at first sign-in).
/// Returns true when the resident was added.
Future<bool> showAddResidentDirectDialog(
  BuildContext context, {
  required String societyId,
  required String societyName,
}) async {
  final result = await showDialog<Map<String, dynamic>>(
    context: context,
    barrierDismissible: false,
    builder: (_) => AddResidentDirectDialog(societyId: societyId),
  );
  if (result == null || !context.mounted) return false;
  await showTemporaryPasswordDialog(
    context,
    title: 'Resident added',
    email: result['email']?.toString() ?? '',
    societyName: '$societyName • ${result['towerName'] ?? ''} • Flat ${result['flatNumber'] ?? ''}',
    temporaryPassword: result['temporaryPassword']?.toString() ?? '',
    emailSent: result['emailStatus']?.toString() == 'sent',
    recipient: 'resident',
  );
  return true;
}

class AddResidentDirectDialog extends StatefulWidget {
  const AddResidentDirectDialog({super.key, required this.societyId});

  final String societyId;

  @override
  State<AddResidentDirectDialog> createState() => _AddResidentDirectDialogState();
}

class _AddResidentDirectDialogState extends State<AddResidentDirectDialog> {
  final _formKey = GlobalKey<FormState>();
  final _name = TextEditingController();
  final _email = TextEditingController();
  final _mobile = TextEditingController();
  final _password = TextEditingController();
  final _confirm = TextEditingController();
  List<Map<String, dynamic>> _towers = const [];
  List<Map<String, dynamic>> _flats = const [];
  String? _towerId;
  String? _flatId;
  String _type = 'Owner';
  bool _obscure = true;
  bool _saving = false;
  bool _loadingFlats = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    _loadTowers();
  }

  @override
  void dispose() {
    for (final c in [_name, _email, _mobile, _password, _confirm]) {
      c.dispose();
    }
    super.dispose();
  }

  Future<void> _loadTowers() async {
    try {
      final res = await context.read<AuthProvider>().api.get('/towers?societyId=${Uri.encodeQueryComponent(widget.societyId)}');
      if (!mounted) return;
      setState(() => _towers = (res as List).whereType<Map>().map((t) => Map<String, dynamic>.from(t)).toList());
    } catch (e) {
      if (mounted) setState(() => _error = 'Could not load towers: ${e is ApiException ? e.message : e}');
    }
  }

  Future<void> _loadFlats(String towerId) async {
    setState(() {
      _towerId = towerId;
      _flatId = null;
      _flats = const [];
      _loadingFlats = true;
    });
    try {
      final res = await context.read<AuthProvider>().api.get('/flats?towerId=${Uri.encodeQueryComponent(towerId)}');
      if (!mounted) return;
      setState(() => _flats = (res as List).whereType<Map>().map((f) => Map<String, dynamic>.from(f)).toList());
    } catch (e) {
      if (mounted) setState(() => _error = 'Could not load flats: ${e is ApiException ? e.message : e}');
    } finally {
      if (mounted) setState(() => _loadingFlats = false);
    }
  }

  void _generate() {
    final pw = generateTemporaryPassword(length: 12);
    setState(() {
      _password.text = pw;
      _confirm.text = pw;
      _obscure = false;
    });
  }

  Future<void> _submit() async {
    if (!_formKey.currentState!.validate()) return;
    setState(() {
      _saving = true;
      _error = null;
    });
    final temp = _password.text;
    try {
      final res = Map<String, dynamic>.from(await context.read<AuthProvider>().api.post('/residential/residents', {
        'fullName': _name.text.trim(),
        'email': _email.text.trim(),
        'mobile': _mobile.text.trim(),
        'flatId': _flatId,
        'residentType': _type,
        'temporaryPassword': temp,
      }) as Map);
      if (mounted) Navigator.pop(context, {...res, 'temporaryPassword': temp});
    } on ApiException catch (e) {
      if (mounted) setState(() => _error = e.message);
    } catch (_) {
      if (mounted) setState(() => _error = 'Could not add the resident. Try again.');
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    const gap = SizedBox(height: 10);
    return AlertDialog(
      title: const Text('Add resident directly'),
      content: SizedBox(
        width: 460,
        child: Form(
          key: _formKey,
          child: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                const Text(
                  'The resident signs in with this email and the temporary password, then sets their own password.',
                  style: TextStyle(fontSize: 12),
                ),
                const SizedBox(height: 14),
                DropdownButtonFormField<String>(
                  key: const Key('resident-tower'),
                  value: _towerId,
                  isExpanded: true,
                  decoration: const InputDecoration(labelText: 'Tower / wing *', border: OutlineInputBorder()),
                  items: _towers
                      .map((t) => DropdownMenuItem<String>(value: t['id']?.toString(), child: Text(t['name']?.toString() ?? 'Tower')))
                      .toList(),
                  onChanged: (v) => v == null ? null : _loadFlats(v),
                  validator: (v) => v == null ? 'Select a tower' : null,
                ),
                gap,
                DropdownButtonFormField<String>(
                  key: const Key('resident-flat'),
                  value: _flatId,
                  isExpanded: true,
                  decoration: InputDecoration(
                    labelText: 'Flat *',
                    border: const OutlineInputBorder(),
                    helperText: _loadingFlats ? 'Loading flats…' : null,
                  ),
                  items: _flats
                      .map((f) => DropdownMenuItem<String>(
                            value: f['id']?.toString(),
                            child: Text('Flat ${f['flatNumber'] ?? ''}${f['floorNumber'] != null ? ' • Floor ${f['floorNumber']}' : ''}'),
                          ))
                      .toList(),
                  onChanged: (v) => setState(() => _flatId = v),
                  validator: (v) => v == null ? 'Select a flat' : null,
                ),
                gap,
                DropdownButtonFormField<String>(
                  value: _type,
                  decoration: const InputDecoration(labelText: 'Resident type', border: OutlineInputBorder()),
                  items: const ['Owner', 'Tenant', 'Family Member']
                      .map((t) => DropdownMenuItem<String>(value: t, child: Text(t)))
                      .toList(),
                  onChanged: (v) => setState(() => _type = v ?? 'Owner'),
                ),
                gap,
                TextFormField(
                  key: const Key('resident-name'),
                  controller: _name,
                  decoration: const InputDecoration(labelText: 'Full name *', border: OutlineInputBorder()),
                  validator: (v) => (v == null || v.trim().length < 2) ? 'Enter the full name' : null,
                ),
                gap,
                TextFormField(
                  key: const Key('resident-email'),
                  controller: _email,
                  keyboardType: TextInputType.emailAddress,
                  decoration: const InputDecoration(labelText: 'Login email *', border: OutlineInputBorder()),
                  validator: (v) =>
                      RegExp(r'^[^@\s]+@[^@\s]+\.[^@\s]+$').hasMatch(v?.trim() ?? '') ? null : 'Enter a valid email',
                ),
                gap,
                TextFormField(
                  key: const Key('resident-mobile'),
                  controller: _mobile,
                  keyboardType: TextInputType.phone,
                  decoration: const InputDecoration(labelText: 'Mobile (10 digits) *', border: OutlineInputBorder()),
                  validator: (v) => RegExp(r'^\d{10}$').hasMatch(v?.trim() ?? '') ? null : 'Enter a 10-digit mobile number',
                ),
                gap,
                Row(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Expanded(
                      child: TextFormField(
                        key: const Key('resident-password'),
                        controller: _password,
                        obscureText: _obscure,
                        decoration: InputDecoration(
                          labelText: 'Temporary password *',
                          helperText: 'At least $kResidentPasswordMin characters',
                          border: const OutlineInputBorder(),
                          suffixIcon: IconButton(
                            tooltip: _obscure ? 'Show password' : 'Hide password',
                            icon: Icon(_obscure ? Icons.visibility : Icons.visibility_off),
                            onPressed: () => setState(() => _obscure = !_obscure),
                          ),
                        ),
                        validator: (v) {
                          if (v == null || v.length < kResidentPasswordMin) return 'Use at least $kResidentPasswordMin characters';
                          if (v.length > 128) return 'Use at most 128 characters';
                          return null;
                        },
                      ),
                    ),
                    const SizedBox(width: 8),
                    Padding(
                      padding: const EdgeInsets.only(top: 6),
                      child: OutlinedButton.icon(
                        onPressed: _saving ? null : _generate,
                        icon: const Icon(Icons.auto_fix_high, size: 16),
                        label: const Text('Generate'),
                      ),
                    ),
                  ],
                ),
                gap,
                TextFormField(
                  key: const Key('resident-confirm'),
                  controller: _confirm,
                  obscureText: _obscure,
                  decoration: const InputDecoration(labelText: 'Confirm temporary password *', border: OutlineInputBorder()),
                  validator: (v) => v != _password.text ? 'Passwords do not match' : null,
                ),
                if (_error != null) ...[
                  gap,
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
          key: const Key('resident-submit'),
          onPressed: _saving ? null : _submit,
          child: Text(_saving ? 'Saving...' : 'Add resident'),
        ),
      ],
    );
  }
}
