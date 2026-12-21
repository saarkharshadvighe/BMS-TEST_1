import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'package:saark_bms_frontend/features/auth/state/auth_provider.dart';

class JoinDistributorForm extends StatefulWidget {
  final VoidCallback onBackToSignIn;
  const JoinDistributorForm({super.key, required this.onBackToSignIn});

  @override
  State<JoinDistributorForm> createState() => _JoinDistributorFormState();
}

class _JoinDistributorFormState extends State<JoinDistributorForm> {
  final _distSearchCtrl = TextEditingController();
  List<Map<String, dynamic>> _distResults = [];
  Map<String, dynamic>? _selectedDist;
  String _businessType = 'ORGANISATION';

  final _bizName = TextEditingController();
  final _bizEmail = TextEditingController();
  final _bizPhone = TextEditingController();
  final _bizCity = TextEditingController();
  String _bizState = 'Maharashtra';
  final _bizAddress = TextEditingController();
  final _bizGstin = TextEditingController();
  final _bizRera = TextEditingController();

  final _appName = TextEditingController();
  final _appEmail = TextEditingController();
  final _appMobile = TextEditingController();
  final _appDesig = TextEditingController();
  final _password = TextEditingController();
  final _confirm = TextEditingController();

  final Map<String, String?> _errors = {};
  String? _serverError;
  bool _submitting = false;
  bool _submitted = false;

  static const _states = [
    'Maharashtra',
    'Karnataka',
    'Gujarat',
    'Delhi',
    'Tamil Nadu',
    'Telangana',
    'Uttar Pradesh',
    'West Bengal',
    'Rajasthan',
    'Madhya Pradesh',
  ];

  @override
  void dispose() {
    for (final c in [
      _distSearchCtrl,
      _bizName,
      _bizEmail,
      _bizPhone,
      _bizCity,
      _bizAddress,
      _bizGstin,
      _bizRera,
      _appName,
      _appEmail,
      _appMobile,
      _appDesig,
      _password,
      _confirm,
    ]) {
      c.dispose();
    }
    super.dispose();
  }

  Future<void> _searchDist(String q) async {
    if (q.trim().length < 3) {
      setState(() => _distResults = []);
      return;
    }
    try {
      final res = await context
          .read<AuthProvider>()
          .api
          .get('/public/distributors/search?q=${Uri.encodeQueryComponent(q.trim())}');
      if (!mounted) return;
      setState(() {
        _distResults = List<Map<String, dynamic>>.from(
          (res as List? ?? []).map((e) => Map<String, dynamic>.from(e as Map)),
        );
      });
    } catch (_) {}
  }

  bool _isEmail(String v) => RegExp(r'^[^@\s]+@[^@\s]+\.[^@\s]+$').hasMatch(v.trim());
  bool _isPhone(String v) => RegExp(r'^\d{10}$').hasMatch(v.trim());

  Future<void> _submit() async {
    final errs = <String, String?>{};
    if (_selectedDist == null) errs['dist'] = 'Select a Distributor';
    if (_bizName.text.trim().isEmpty) errs['bizName'] = 'Business name is required';
    if (!_isEmail(_bizEmail.text)) errs['bizEmail'] = 'Valid business email is required';
    if (!_isPhone(_bizPhone.text)) errs['bizPhone'] = '10-digit phone is required';
    if (_bizCity.text.trim().isEmpty) errs['bizCity'] = 'City is required';
    if (_appName.text.trim().isEmpty) errs['appName'] = 'Full name is required';
    if (!_isEmail(_appEmail.text)) errs['appEmail'] = 'Valid email is required';
    if (!_isPhone(_appMobile.text)) errs['appMobile'] = '10-digit mobile is required';
    if (_password.text.length < 12) errs['password'] = 'Password must be at least 12 characters';
    if (_password.text != _confirm.text) errs['confirm'] = 'Passwords do not match';

    setState(() {
      _errors
        ..clear()
        ..addAll(errs);
      _serverError = null;
    });
    if (errs.isNotEmpty) return;

    setState(() => _submitting = true);
    try {
      await context.read<AuthProvider>().api.post('/public/join-requests', {
        'distributorId': _selectedDist!['id'],
        'businessType': _businessType,
        'business': {
          'name': _bizName.text.trim(),
          'email': _bizEmail.text.trim(),
          'phone': _bizPhone.text.trim(),
          'city': _bizCity.text.trim(),
          'state': _bizState,
          if (_bizAddress.text.trim().isNotEmpty) 'address': _bizAddress.text.trim(),
          if (_bizGstin.text.trim().isNotEmpty) 'gstin': _bizGstin.text.trim(),
          if (_businessType == 'BUILDER' && _bizRera.text.trim().isNotEmpty)
            'rera': _bizRera.text.trim(),
        },
        'applicant': {
          'fullName': _appName.text.trim(),
          'email': _appEmail.text.trim(),
          'mobile': _appMobile.text.trim(),
          if (_appDesig.text.trim().isNotEmpty) 'designation': _appDesig.text.trim(),
        },
        'password': _password.text,
      });
      if (!mounted) return;
      setState(() {
        _submitted = true;
        _submitting = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _serverError = e.toString();
        _submitting = false;
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final distName = _selectedDist?['displayName']?.toString() ?? 'Distributor';
    if (_submitted) {
      return Center(
        child: Padding(
          padding: const EdgeInsets.all(20),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              const Icon(Icons.check_circle, color: Color(0xFF0D9488), size: 48),
              const SizedBox(height: 12),
              Text(
                "Request sent to $distName. We'll email you when it's approved. Then sign in here with this email and password.",
                textAlign: TextAlign.center,
                style: const TextStyle(fontSize: 14),
              ),
              const SizedBox(height: 16),
              FilledButton(
                onPressed: widget.onBackToSignIn,
                child: const Text('Back to sign in'),
              ),
            ],
          ),
        ),
      );
    }

    return SingleChildScrollView(
      padding: const EdgeInsets.only(top: 8, bottom: 16),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          const Text(
            'For Organisations and Builders who want to work under an existing Distributor.',
            style: TextStyle(fontSize: 12.5, color: Color(0xFF64748B)),
          ),
          const SizedBox(height: 10),
          if (_serverError != null)
            Container(
              margin: const EdgeInsets.only(bottom: 10),
              padding: const EdgeInsets.all(10),
              decoration: BoxDecoration(
                color: const Color(0xFFFCE5E5),
                borderRadius: BorderRadius.circular(6),
              ),
              child: Text(_serverError!,
                  style: const TextStyle(color: Color(0xFFB42318), fontSize: 12)),
            ),
          TextField(
            controller: _distSearchCtrl,
            onChanged: _searchDist,
            decoration: InputDecoration(
              labelText: 'Search Distributor (min 3 characters) *',
              prefixIcon: const Icon(Icons.search),
              border: const OutlineInputBorder(),
              isDense: true,
              errorText: _errors['dist'],
            ),
          ),
          if (_distResults.isNotEmpty)
            Container(
              constraints: const BoxConstraints(maxHeight: 140),
              margin: const EdgeInsets.only(top: 4),
              decoration: BoxDecoration(
                border: Border.all(color: const Color(0xFFCBD5E1)),
                borderRadius: BorderRadius.circular(6),
              ),
              child: ListView.builder(
                shrinkWrap: true,
                itemCount: _distResults.length,
                itemBuilder: (_, i) {
                  final d = _distResults[i];
                  return ListTile(
                    dense: true,
                    title: Text(
                      d['city'] != null
                          ? '${d['displayName']} — ${d['city']}'
                          : '${d['displayName']}',
                    ),
                    onTap: () => setState(() {
                      _selectedDist = d;
                      _distResults = [];
                      _distSearchCtrl.text = d['displayName']?.toString() ?? '';
                      _errors.remove('dist');
                    }),
                  );
                },
              ),
            ),
          if (_selectedDist != null) ...[
            const SizedBox(height: 6),
            Align(
              alignment: Alignment.centerLeft,
              child: Chip(label: Text('Joining $distName')),
            ),
          ],
          const SizedBox(height: 10),
          const Text('I am joining as', style: TextStyle(fontWeight: FontWeight.w600, fontSize: 13)),
          const SizedBox(height: 6),
          Row(
            children: [
              Expanded(
                child: ChoiceChip(
                  label: const Text('Organisation'),
                  selected: _businessType == 'ORGANISATION',
                  onSelected: (_) => setState(() => _businessType = 'ORGANISATION'),
                ),
              ),
              const SizedBox(width: 8),
              Expanded(
                child: ChoiceChip(
                  label: const Text('Builder'),
                  selected: _businessType == 'BUILDER',
                  onSelected: (_) => setState(() => _businessType = 'BUILDER'),
                ),
              ),
            ],
          ),
          const SizedBox(height: 10),
          _field(_bizName, 'Business name *', 'bizName'),
          _field(_bizEmail, 'Business email *', 'bizEmail'),
          _field(_bizPhone, 'Business phone * (10 digits)', 'bizPhone'),
          _field(_bizCity, 'City *', 'bizCity'),
          Padding(
            padding: const EdgeInsets.only(bottom: 10),
            child: DropdownButtonFormField<String>(
              value: _bizState,
              decoration: const InputDecoration(
                labelText: 'State *',
                border: OutlineInputBorder(),
                isDense: true,
              ),
              items: _states.map((s) => DropdownMenuItem(value: s, child: Text(s))).toList(),
              onChanged: (v) => setState(() => _bizState = v ?? _bizState),
            ),
          ),
          _field(_bizAddress, 'Office address · Optional', null),
          _field(_bizGstin, 'GSTIN · Optional', null),
          if (_businessType == 'BUILDER') _field(_bizRera, 'RERA registration · Optional', null),
          const Divider(height: 20),
          _field(_appName, 'Your full name *', 'appName'),
          _field(_appEmail, 'Your email *', 'appEmail'),
          _field(_appMobile, 'Your mobile * (10 digits)', 'appMobile'),
          _field(_appDesig, 'Designation · Optional', null),
          _field(_password, 'Password (12+ characters) *', 'password', obscure: true),
          _field(_confirm, 'Confirm password *', 'confirm', obscure: true),
          const SizedBox(height: 8),
          FilledButton(
            onPressed: _submitting ? null : _submit,
            child: Text(_submitting ? 'Sending...' : 'Send request to $distName'),
          ),
        ],
      ),
    );
  }

  Widget _field(TextEditingController c, String label, String? key, {bool obscure = false}) {
    return Padding(
      padding: const EdgeInsets.only(bottom: 10),
      child: TextField(
        controller: c,
        obscureText: obscure,
        onChanged: key == null
            ? null
            : (_) {
                if (_errors[key] != null) setState(() => _errors.remove(key));
              },
        decoration: InputDecoration(
          labelText: label,
          border: const OutlineInputBorder(),
          isDense: true,
          errorText: key != null ? _errors[key] : null,
        ),
      ),
    );
  }
}
