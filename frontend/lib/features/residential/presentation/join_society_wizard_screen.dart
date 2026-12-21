import 'dart:async';

import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'package:saark_bms_frontend/core/network/api_client.dart';
import 'package:saark_bms_frontend/features/auth/state/auth_provider.dart';

/// Same rules as the backend (RegisterResidentDto).
final residentEmailPattern = RegExp(r'^[^\s@]+@[^\s@]+\.[^\s@]+$');
final residentPasswordPattern = RegExp(r'^(?=.*[A-Za-z])(?=.*\d).{8,128}$');
const residentPasswordHint = 'At least 8 characters with a letter and a number';

String? validateResidentEmail(String? v) {
  final s = (v ?? '').trim();
  if (s.isEmpty) return 'Enter your email address';
  if (!residentEmailPattern.hasMatch(s)) return 'Enter a valid email address';
  return null;
}

String? validateResidentPassword(String? v) {
  if ((v ?? '').isEmpty) return 'Enter a password';
  if (!residentPasswordPattern.hasMatch(v!)) return residentPasswordHint;
  return null;
}

String _message(Object e) => e is ApiException ? e.message : e.toString().replaceFirst('Exception: ', '');

/// Resident sign-up: account → society (name search + society code) → tower and
/// flat → your details → email code → "pending approval". The account cannot sign
/// in until the Society Head approves the request.
class JoinSocietyWizardScreen extends StatefulWidget {
  const JoinSocietyWizardScreen({super.key, this.searchDebounce = const Duration(milliseconds: 350)});
  final Duration searchDebounce;

  @override
  State<JoinSocietyWizardScreen> createState() => _JoinSocietyWizardScreenState();
}

class _JoinSocietyWizardScreenState extends State<JoinSocietyWizardScreen> {
  int _step = 0;
  bool _loading = false;
  String? _error;

  // Step 0: account
  final _accountForm = GlobalKey<FormState>();
  final _emailCtrl = TextEditingController();
  final _passCtrl = TextEditingController();
  final _confirmCtrl = TextEditingController();
  bool _obscure = true;

  // Step 1: society
  final _searchCtrl = TextEditingController();
  final _codeCtrl = TextEditingController();
  Timer? _debounce;
  bool _searching = false;
  List<Map<String, dynamic>> _results = [];
  String _lastQuery = '';
  Map<String, dynamic>? _picked; // from name search
  Map<String, dynamic>? _society; // confirmed with the society code

  // Step 2: tower and flat
  List<dynamic> _towers = [];
  bool _loadingTowers = false;
  Map<String, dynamic>? _selTower;
  List<dynamic> _flats = [];
  bool _loadingFlats = false;
  int? _selFloor;
  Map<String, dynamic>? _selFlat;
  String _residentType = 'Owner';

  // Step 3: details
  final _detailsForm = GlobalKey<FormState>();
  final _nameCtrl = TextEditingController();
  final _mobileCtrl = TextEditingController();
  bool _confirmedResident = false;

  // Verification and result
  bool _awaitingVerification = false;
  bool _submitted = false;
  bool _emailDeliveryFailed = false;
  final _otpCtrl = TextEditingController();
  String? _membershipId;
  String? _info;

  AuthProvider get _auth => context.read<AuthProvider>();

  @override
  void dispose() {
    _debounce?.cancel();
    for (final c in [_emailCtrl, _passCtrl, _confirmCtrl, _searchCtrl, _codeCtrl, _nameCtrl, _mobileCtrl, _otpCtrl]) {
      c.dispose();
    }
    super.dispose();
  }

  // ---- Society search ---------------------------------------------------

  void _onSearchChanged(String value) {
    _debounce?.cancel();
    final q = value.trim();
    if (q.length < 2) {
      setState(() {
        _results = [];
        _lastQuery = q;
        _searching = false;
      });
      return;
    }
    setState(() => _searching = true);
    _debounce = Timer(widget.searchDebounce, () => _search(q));
  }

  Future<void> _search(String q) async {
    try {
      final res = await _auth.api.get('/residential/societies/search?q=${Uri.encodeQueryComponent(q)}');
      if (!mounted || _searchCtrl.text.trim() != q) return;
      setState(() {
        _results = (res is List ? res : const []).whereType<Map>().map((m) => Map<String, dynamic>.from(m)).toList();
        _lastQuery = q;
        _searching = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _results = [];
        _lastQuery = q;
        _searching = false;
        _error = _message(e);
      });
    }
  }

  void _pickSociety(Map<String, dynamic> s) {
    setState(() {
      _picked = s;
      _searchCtrl.text = '${s['name']}';
      _results = [];
      _clearSociety();
    });
  }

  void _clearSociety() {
    _society = null;
    _towers = [];
    _selTower = null;
    _flats = [];
    _selFloor = null;
    _selFlat = null;
  }

  Future<void> _verifyCode() async {
    final code = _codeCtrl.text.trim().toUpperCase();
    if (code.isEmpty) {
      setState(() => _error = 'Enter the society code from your Society Head');
      return;
    }
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final res = await _auth.api.get('/residential/society-lookup?code=${Uri.encodeQueryComponent(code)}');
      final soc = Map<String, dynamic>.from(res as Map);
      if (_picked != null && _picked!['id'] != soc['id']) {
        throw Exception('This code belongs to a different society than the one you selected.');
      }
      if (!mounted) return;
      setState(() {
        _clearSociety();
        _society = soc;
        _picked ??= {'id': soc['id'], 'name': soc['name'], 'city': soc['city']};
        _searchCtrl.text = '${soc['name']}';
      });
      await _loadTowers();
    } catch (e) {
      if (!mounted) return;
      setState(() => _error = _message(e));
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  // ---- Tower and flat ---------------------------------------------------

  Future<void> _loadTowers() async {
    final id = _society?['id'];
    if (id == null) return;
    setState(() => _loadingTowers = true);
    try {
      final res = await _auth.api.get('/residential/towers?societyId=${Uri.encodeQueryComponent('$id')}');
      if (!mounted || _society?['id'] != id) return;
      setState(() => _towers = (res as List).where((t) => t is Map && t['societyId'] == id).toList());
    } catch (e) {
      if (mounted) setState(() => _error = _message(e));
    } finally {
      if (mounted) setState(() => _loadingTowers = false);
    }
  }

  Future<void> _selectTower(String? towerId) async {
    final t = _towers.cast<Map>().where((x) => x['id'] == towerId).map((x) => Map<String, dynamic>.from(x)).firstOrNull;
    setState(() {
      _selTower = t;
      _selFloor = null;
      _selFlat = null;
      _flats = [];
      _loadingFlats = t != null;
    });
    if (t == null) return;
    try {
      final res = await _auth.api.get('/residential/flats?towerId=${Uri.encodeQueryComponent('${t['id']}')}');
      if (!mounted || _selTower?['id'] != t['id']) return;
      setState(() => _flats = (res as List).where((f) => f is Map && f['towerId'] == t['id']).toList());
    } catch (e) {
      if (mounted) setState(() => _error = _message(e));
    } finally {
      if (mounted) setState(() => _loadingFlats = false);
    }
  }

  // ---- Submit and verify ---------------------------------------------------

  void _continue() {
    setState(() => _error = null);
    switch (_step) {
      case 0:
        if (_accountForm.currentState?.validate() ?? false) setState(() => _step = 1);
        break;
      case 1:
        if (_society == null) {
          setState(() => _error = 'Select your society and confirm it with the society code');
        } else {
          setState(() => _step = 2);
        }
        break;
      case 2:
        if (_selTower == null) {
          setState(() => _error = 'Select your tower / building');
        } else if (_selFlat == null) {
          setState(() => _error = 'Select your flat');
        } else {
          setState(() => _step = 3);
        }
        break;
      case 3:
        _register();
        break;
    }
  }

  Future<void> _register() async {
    if (!(_detailsForm.currentState?.validate() ?? false)) return;
    if (!_confirmedResident) {
      setState(() => _error = 'Please confirm that you live in this flat');
      return;
    }
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final res = await _auth.api.post('/residential/register', {
        'societyId': _society!['id'],
        'societyCode': _codeCtrl.text.trim().toUpperCase(),
        'towerId': _selTower!['id'],
        'flatId': _selFlat!['id'],
        'residentType': _residentType,
        'fullName': _nameCtrl.text.trim(),
        'email': _emailCtrl.text.trim(),
        'mobile': _mobileCtrl.text.trim(),
        'password': _passCtrl.text,
      });
      if (!mounted) return;
      final m = Map<String, dynamic>.from(res as Map);
      setState(() {
        _awaitingVerification = true;
        _membershipId = m['membershipId']?.toString();
        _emailDeliveryFailed = m['emailDelivery'] == 'failed';
      });
    } catch (e) {
      if (mounted) setState(() => _error = _message(e));
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _resendCode() async {
    setState(() {
      _loading = true;
      _error = null;
      _info = null;
    });
    try {
      await _auth.api.post('/residential/resend-code', {'email': _emailCtrl.text.trim()});
      if (mounted) {
        setState(() {
          _emailDeliveryFailed = false;
          _info = 'A new code has been sent. It expires in 30 minutes.';
        });
      }
    } catch (e) {
      if (mounted) setState(() => _error = _message(e));
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _verifyEmail() async {
    if (!RegExp(r'^\d{6}$').hasMatch(_otpCtrl.text.trim())) {
      setState(() => _error = 'Enter the 6-digit code');
      return;
    }
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      await _auth.api.post('/residential/verify-email', {
        'email': _emailCtrl.text.trim(),
        'code': _otpCtrl.text.trim(),
        if (_membershipId != null) 'membershipId': _membershipId,
      });
      if (mounted) setState(() => _submitted = true);
    } catch (e) {
      if (mounted) setState(() => _error = _message(e));
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  // ---- UI -------------------------------------------------------------------

  static const _navy = Color(0xFF0D2432);
  static const _teal = Color(0xFF0D9488);

  Widget _errorText() => _error == null
      ? const SizedBox.shrink()
      : Padding(
          padding: const EdgeInsets.only(top: 8),
          child: Text(_error!, key: const ValueKey('join-error'), style: const TextStyle(color: Colors.red)),
        );

  Scaffold _page(String title, Widget child, {double maxWidth = 480}) => Scaffold(
        backgroundColor: const Color(0xFFEFF3F7),
        appBar: AppBar(backgroundColor: _navy, foregroundColor: Colors.white, title: Text(title)),
        body: Center(
          child: SingleChildScrollView(
            padding: const EdgeInsets.all(20),
            child: ConstrainedBox(
              constraints: BoxConstraints(maxWidth: maxWidth),
              child: Card(child: Padding(padding: const EdgeInsets.all(28), child: child)),
            ),
          ),
        ),
      );

  @override
  Widget build(BuildContext context) {
    if (_submitted) return _pendingScreen();
    if (_awaitingVerification) return _verificationScreen();

    return Scaffold(
      backgroundColor: const Color(0xFFEFF3F7),
      appBar: AppBar(backgroundColor: _navy, foregroundColor: Colors.white, title: const Text('Resident Sign Up')),
      body: Center(
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 720),
          child: Card(
            margin: const EdgeInsets.all(20),
            child: Stepper(
              currentStep: _step,
              onStepContinue: _loading ? null : _continue,
              onStepCancel: _step > 0 ? () => setState(() {
                    _error = null;
                    _step--;
                  }) : null,
              controlsBuilder: (context, details) => Padding(
                padding: const EdgeInsets.only(top: 12),
                child: Row(
                  children: [
                    FilledButton(
                      key: const ValueKey('join-continue'),
                      style: FilledButton.styleFrom(backgroundColor: _teal),
                      onPressed: details.onStepContinue,
                      child: Text(_step == 3 ? (_loading ? 'Signing up…' : 'Sign up') : 'Continue'),
                    ),
                    const SizedBox(width: 8),
                    if (details.onStepCancel != null)
                      TextButton(onPressed: details.onStepCancel, child: const Text('Back')),
                  ],
                ),
              ),
              steps: [
                Step(title: const Text('Email and password'), isActive: _step >= 0, content: _accountStep()),
                Step(title: const Text('Society'), isActive: _step >= 1, content: _societyStep()),
                Step(title: const Text('Tower and flat'), isActive: _step >= 2, content: _flatStep()),
                Step(title: const Text('Your details'), isActive: _step >= 3, content: _detailsStep()),
              ],
            ),
          ),
        ),
      ),
    );
  }

  Widget _accountStep() {
    return Form(
      key: _accountForm,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          TextFormField(
            key: const ValueKey('join-email'),
            controller: _emailCtrl,
            keyboardType: TextInputType.emailAddress,
            autofillHints: const [AutofillHints.email],
            decoration: const InputDecoration(labelText: 'Email address *', border: OutlineInputBorder()),
            validator: validateResidentEmail,
          ),
          const SizedBox(height: 12),
          TextFormField(
            key: const ValueKey('join-password'),
            controller: _passCtrl,
            obscureText: _obscure,
            decoration: InputDecoration(
              labelText: 'Password *',
              helperText: residentPasswordHint,
              border: const OutlineInputBorder(),
              suffixIcon: IconButton(
                icon: Icon(_obscure ? Icons.visibility_off : Icons.visibility),
                onPressed: () => setState(() => _obscure = !_obscure),
              ),
            ),
            validator: validateResidentPassword,
          ),
          const SizedBox(height: 12),
          TextFormField(
            key: const ValueKey('join-confirm'),
            controller: _confirmCtrl,
            obscureText: _obscure,
            decoration: const InputDecoration(labelText: 'Confirm password *', border: OutlineInputBorder()),
            validator: (v) => v != _passCtrl.text ? 'Passwords do not match' : null,
          ),
          _errorText(),
        ],
      ),
    );
  }

  Widget _societyStep() {
    final q = _searchCtrl.text.trim();
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        TextField(
          key: const ValueKey('join-society-search'),
          controller: _searchCtrl,
          onChanged: (v) {
            if (_picked != null && v != '${_picked!['name']}') {
              setState(() {
                _picked = null;
                _clearSociety();
              });
            }
            _onSearchChanged(v);
          },
          decoration: InputDecoration(
            labelText: 'Search your society by name',
            border: const OutlineInputBorder(),
            prefixIcon: const Icon(Icons.search),
            suffixIcon: _searching
                ? const Padding(
                    padding: EdgeInsets.all(12),
                    child: SizedBox(width: 16, height: 16, child: CircularProgressIndicator(strokeWidth: 2)),
                  )
                : null,
          ),
        ),
        if (_picked == null && !_searching && q.length >= 2 && _lastQuery == q && _results.isEmpty)
          const Padding(
            padding: EdgeInsets.only(top: 8),
            child: Text('No societies found', key: ValueKey('join-no-results'), style: TextStyle(color: Color(0xFF64748B))),
          ),
        if (_picked == null && _results.isNotEmpty)
          Container(
            margin: const EdgeInsets.only(top: 4),
            constraints: const BoxConstraints(maxHeight: 240),
            decoration: BoxDecoration(border: Border.all(color: const Color(0xFFE2E8F0)), borderRadius: BorderRadius.circular(8)),
            child: ListView(
              shrinkWrap: true,
              children: [
                for (final s in _results)
                  ListTile(
                    dense: true,
                    leading: const Icon(Icons.apartment, size: 20),
                    title: Text('${s['name']}'),
                    subtitle: (s['city'] ?? '').toString().isEmpty ? null : Text('${s['city']}'),
                    onTap: () => _pickSociety(s),
                  ),
              ],
            ),
          ),
        const SizedBox(height: 16),
        Row(
          children: [
            Expanded(
              child: TextField(
                key: const ValueKey('join-society-code'),
                controller: _codeCtrl,
                textCapitalization: TextCapitalization.characters,
                decoration: const InputDecoration(
                  labelText: 'Society code (ask your Society Head)',
                  border: OutlineInputBorder(),
                ),
              ),
            ),
            const SizedBox(width: 10),
            FilledButton(
              style: FilledButton.styleFrom(backgroundColor: _teal),
              onPressed: _loading ? null : _verifyCode,
              child: const Text('Verify'),
            ),
          ],
        ),
        const SizedBox(height: 4),
        const Text(
          'The society code confirms you belong to this society.',
          style: TextStyle(fontSize: 12, color: Color(0xFF64748B)),
        ),
        _errorText(),
        if (_society != null) ...[
          const SizedBox(height: 12),
          ListTile(
            tileColor: _teal.withValues(alpha: 0.08),
            leading: const Icon(Icons.verified, color: _teal),
            title: Text('${_society!['name']}'),
            subtitle: Text([
              if ((_society!['city'] ?? '').toString().isNotEmpty) '${_society!['city']}',
              if (_society!['towersCount'] != null) '${_society!['towersCount']} towers',
            ].join(' • ')),
          ),
        ],
      ],
    );
  }

  Widget _flatStep() {
    final floors = _flats.map((f) => (f['floorNumber'] as num).toInt()).toSet().toList()..sort();
    final floorFlats = _selFloor == null ? const [] : _flats.where((f) => f['floorNumber'] == _selFloor).toList();
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        if (_loadingTowers)
          const LinearProgressIndicator()
        else if (_towers.isEmpty)
          const Text('This society has no towers available for sign-up yet.')
        else
          DropdownButtonFormField<String>(
            key: ValueKey('join-tower-${_society?['id']}'),
            initialValue: _selTower?['id']?.toString(),
            isExpanded: true,
            decoration: const InputDecoration(labelText: 'Tower / building *', border: OutlineInputBorder()),
            items: [
              for (final t in _towers)
                DropdownMenuItem(value: '${t['id']}', child: Text('${t['name']}')),
            ],
            onChanged: _selectTower,
          ),
        if (_loadingFlats) const Padding(padding: EdgeInsets.only(top: 12), child: LinearProgressIndicator()),
        if (_selTower != null && !_loadingFlats && _flats.isEmpty)
          const Padding(padding: EdgeInsets.only(top: 12), child: Text('No flats are listed for this tower yet.')),
        if (floors.isNotEmpty) ...[
          const SizedBox(height: 12),
          DropdownButtonFormField<int>(
            key: ValueKey('join-floor-${_selTower?['id']}'),
            initialValue: _selFloor,
            decoration: const InputDecoration(labelText: 'Floor *', border: OutlineInputBorder()),
            items: [for (final fl in floors) DropdownMenuItem(value: fl, child: Text('Floor $fl'))],
            onChanged: (v) => setState(() {
              _selFloor = v;
              _selFlat = null;
            }),
          ),
        ],
        if (floorFlats.isNotEmpty) ...[
          const SizedBox(height: 12),
          Wrap(
            spacing: 8,
            runSpacing: 8,
            children: [
              for (final f in floorFlats)
                ChoiceChip(
                  label: Text('Flat ${f['flatNumber']}'),
                  selected: _selFlat?['id'] == f['id'],
                  onSelected: (_) => setState(() => _selFlat = Map<String, dynamic>.from(f)),
                ),
            ],
          ),
        ],
        const SizedBox(height: 12),
        DropdownButtonFormField<String>(
          initialValue: _residentType,
          decoration: const InputDecoration(labelText: 'I am the', border: OutlineInputBorder()),
          items: const [
            DropdownMenuItem(value: 'Owner', child: Text('Owner')),
            DropdownMenuItem(value: 'Tenant', child: Text('Tenant')),
            DropdownMenuItem(value: 'Family Member', child: Text('Family Member')),
          ],
          onChanged: (v) => setState(() => _residentType = v ?? 'Owner'),
        ),
        _errorText(),
      ],
    );
  }

  Widget _detailsStep() {
    return Form(
      key: _detailsForm,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          TextFormField(
            key: const ValueKey('join-name'),
            controller: _nameCtrl,
            decoration: const InputDecoration(labelText: 'Full name *', border: OutlineInputBorder()),
            validator: (v) => (v ?? '').trim().isEmpty ? 'Enter your full name' : null,
          ),
          const SizedBox(height: 12),
          TextFormField(
            key: const ValueKey('join-mobile'),
            controller: _mobileCtrl,
            keyboardType: TextInputType.phone,
            decoration: const InputDecoration(labelText: 'Mobile number *', border: OutlineInputBorder()),
            validator: (v) => RegExp(r'^[0-9+\-\s()]{7,20}$').hasMatch((v ?? '').trim()) ? null : 'Enter a valid mobile number',
          ),
          CheckboxListTile(
            key: const ValueKey('join-confirm-resident'),
            contentPadding: EdgeInsets.zero,
            value: _confirmedResident,
            onChanged: (v) => setState(() => _confirmedResident = v ?? false),
            title: Text(
              'I confirm that I live in ${_selTower?['name'] ?? 'the selected tower'}, flat ${_selFlat?['flatNumber'] ?? ''}.',
            ),
          ),
          _errorText(),
        ],
      ),
    );
  }

  Widget _verificationScreen() {
    return _page(
      'Verify Your Email',
      Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          const Text('Verify your email', style: TextStyle(fontSize: 20, fontWeight: FontWeight.bold)),
          const SizedBox(height: 8),
          Text(_emailDeliveryFailed
              ? 'Your request is saved, but we could not send the code to ${_emailCtrl.text.trim()}. Tap "Send a new code".'
              : 'Enter the 6-digit code sent to ${_emailCtrl.text.trim()}.'),
          const SizedBox(height: 14),
          TextField(
            key: const ValueKey('join-otp'),
            controller: _otpCtrl,
            keyboardType: TextInputType.number,
            maxLength: 6,
            decoration: const InputDecoration(labelText: '6-digit verification code', border: OutlineInputBorder()),
          ),
          if (_info != null) Text(_info!, style: const TextStyle(color: _teal)),
          _errorText(),
          const SizedBox(height: 12),
          FilledButton(
            style: FilledButton.styleFrom(backgroundColor: _teal),
            onPressed: _loading ? null : _verifyEmail,
            child: const Text('Verify email'),
          ),
          TextButton(onPressed: _loading ? null : _resendCode, child: const Text('Send a new code')),
        ],
      ),
    );
  }

  Widget _pendingScreen() {
    return _page(
      'Registration Submitted',
      Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          const Icon(Icons.hourglass_top_rounded, color: _teal, size: 44),
          const SizedBox(height: 12),
          const Text('Your registration request has been submitted successfully.',
              style: TextStyle(fontSize: 20, fontWeight: FontWeight.bold)),
          const SizedBox(height: 10),
          const Text(
            'Your society head will verify your details. Once your registration is approved, '
            'you will be able to log in to your SAARK BMS Resident account.',
          ),
          const SizedBox(height: 14),
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
            decoration: BoxDecoration(color: const Color(0xFFFEF3C7), borderRadius: BorderRadius.circular(20)),
            child: const Text('Status: Pending Approval',
                key: ValueKey('join-pending-status'),
                style: TextStyle(color: Color(0xFF92400E), fontWeight: FontWeight.w700)),
          ),
          const SizedBox(height: 14),
          Text('Society: ${_society?['name'] ?? '-'}'),
          Text('Tower: ${_selTower?['name'] ?? '-'} • Flat: ${_selFlat?['flatNumber'] ?? '-'}'),
          const SizedBox(height: 18),
          FilledButton(
            style: FilledButton.styleFrom(backgroundColor: _teal),
            onPressed: () => Navigator.pop(context),
            child: const Text('Back to sign in'),
          ),
        ],
      ),
    );
  }
}
