import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../providers/auth_provider.dart';

class JoinSocietyWizardScreen extends StatefulWidget {
  const JoinSocietyWizardScreen({super.key});

  @override
  State<JoinSocietyWizardScreen> createState() =>
      _JoinSocietyWizardScreenState();
}

class _JoinSocietyWizardScreenState extends State<JoinSocietyWizardScreen> {
  int _step = 0;
  bool _loading = false;
  String? _error;

  // Step 1
  List<Map<String, dynamic>> _societies = [];
  bool _loadingSocieties = true;
  String? _selectedSocietyId;
  Map<String, dynamic>? _society;

  // Step 2
  List<dynamic> _towers = [];
  Map<String, dynamic>? _selTower;
  List<dynamic> _flats = [];
  int? _selFloor;
  Map<String, dynamic>? _selFlat;
  String _residentType = 'Owner';

  // Step 3
  final _nameCtrl = TextEditingController();
  final _flatNumCtrl = TextEditingController();
  final _emailCtrl = TextEditingController();
  final _mobileCtrl = TextEditingController();
  final _passCtrl = TextEditingController();
  final _confirmCtrl = TextEditingController();
  bool _confirmedResident = true;
  bool _obscurePass = true;

  // Verification
  bool _awaitingVerification = false;
  bool _submitted = false;
  final _otpCtrl = TextEditingController();
  String? _devCode;

  @override
  void initState() {
    super.initState();
    _loadSocieties();
  }

  Future<void> _loadSocieties() async {
    try {
      final api = context.read<AuthProvider>().api;
      final list = List<dynamic>.from(
        await api.get('/society-ops/public/societies'),
      );
      if (!mounted) return;
      final parsed = list.map((e) => Map<String, dynamic>.from(e)).toList();
      setState(() {
        _societies = parsed;
        _loadingSocieties = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _error = e.toString();
        _loadingSocieties = false;
      });
    }
  }

  Future<void> _selectSociety(String? societyId) async {
    if (societyId == null) return;
    final picked = _societies.cast<Map<String, dynamic>?>().firstWhere(
      (s) => s?['id']?.toString() == societyId,
      orElse: () => null,
    );
    if (picked == null) return;
    setState(() {
      _selectedSocietyId = societyId;
      _loading = true;
      _error = null;
    });
    try {
      final api = context.read<AuthProvider>().api;
      final towers = await api.get(
        '/residential/towers?societyId=${picked['id']}',
      );
      final towerList = towers as List<dynamic>;
      if (!mounted) return;
      setState(() {
        _society = {...picked, 'towersCount': towerList.length};
        _towers = towerList;
        _selTower = null;
        _flats = [];
        _selFloor = null;
        _selFlat = null;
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

  Future<void> _selectTower(Map<String, dynamic> t) async {
    setState(() {
      _selTower = t;
      _selFloor = null;
      _selFlat = null;
      _flats = [];
    });
    final res = await context.read<AuthProvider>().api.get(
      '/residential/flats?towerId=${t['id']}',
    );
    if (!mounted) return;
    setState(() => _flats = res as List<dynamic>);
  }

  Future<void> _register() async {
    if (_passCtrl.text != _confirmCtrl.text) {
      setState(() => _error = 'Passwords do not match');
      return;
    }
    if (!_confirmedResident) {
      setState(() => _error = 'Please confirm that you reside in this flat');
      return;
    }
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final res = await context.read<AuthProvider>().api.post(
        '/residential/register',
        {
          'societyId': _society!['id'],
          'towerId': _selTower!['id'],
          if (_selFlat?['id'] != null) 'flatId': _selFlat!['id'],
          if (_flatNumCtrl.text.trim().isNotEmpty)
            'flatNumber': _flatNumCtrl.text.trim(),
          'residentType': _residentType,
          'fullName': _nameCtrl.text.trim(),
          'email': _emailCtrl.text.trim(),
          'mobile': _mobileCtrl.text.trim(),
          'password': _passCtrl.text,
        },
      );
      if (!mounted) return;
      setState(() {
        _submitted = true;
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

  Future<void> _verifyEmail() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      await context.read<AuthProvider>().api.post('/residential/verify-email', {
        'email': _emailCtrl.text.trim(),
        'code': _otpCtrl.text.trim(),
      });
      if (!mounted) return;
      setState(() {
        _submitted = true;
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
    const navy = Color(0xFF0D2432);
    const teal = Color(0xFF0D9488);

    if (_submitted) {
      return Scaffold(
        backgroundColor: const Color(0xFFEFF3F7),
        appBar: AppBar(
          backgroundColor: navy,
          foregroundColor: Colors.white,
          title: const Text('Registration Submitted'),
        ),
        body: Center(
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 480),
            child: Card(
              child: Padding(
                padding: const EdgeInsets.all(28),
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    const Icon(Icons.check_circle, color: teal, size: 44),
                    const SizedBox(height: 12),
                    const Text(
                      'Account created!',
                      style: TextStyle(
                        fontSize: 22,
                        fontWeight: FontWeight.bold,
                      ),
                    ),
                    const Text(
                      'Your resident account is active. You can Sign In now using your email and password.',
                    ),
                    const SizedBox(height: 12),
                    Text('Society: ${_society?['name']}'),
                    Text(
                      'Tower: ${_selTower?['name']} • Flat: ${_selFlat?['flatNumber'] ?? (_flatNumCtrl.text.trim().isNotEmpty ? _flatNumCtrl.text.trim() : 'Unit-1')}',
                    ),
                    Text('Resident Type: $_residentType'),
                    const SizedBox(height: 18),
                    FilledButton(
                      style: FilledButton.styleFrom(backgroundColor: teal),
                      onPressed: () => Navigator.pop(context),
                      child: const Text('Back to Sign In'),
                    ),
                  ],
                ),
              ),
            ),
          ),
        ),
      );
    }

    if (_awaitingVerification) {
      return Scaffold(
        backgroundColor: const Color(0xFFEFF3F7),
        appBar: AppBar(
          backgroundColor: navy,
          foregroundColor: Colors.white,
          title: const Text('Verify Your Email'),
        ),
        body: Center(
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 440),
            child: Card(
              child: Padding(
                padding: const EdgeInsets.all(28),
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    const Text(
                      'Verify your email',
                      style: TextStyle(
                        fontSize: 20,
                        fontWeight: FontWeight.bold,
                      ),
                    ),
                    const SizedBox(height: 8),
                    Text('Enter the 6-digit code sent to ${_emailCtrl.text}'),
                    if (_devCode != null)
                      Padding(
                        padding: const EdgeInsets.only(top: 6),
                        child: Text(
                          'Dev Code: $_devCode',
                          style: const TextStyle(
                            color: teal,
                            fontWeight: FontWeight.bold,
                          ),
                        ),
                      ),
                    const SizedBox(height: 14),
                    TextField(
                      controller: _otpCtrl,
                      decoration: const InputDecoration(
                        labelText: '6-digit verification code',
                        border: OutlineInputBorder(),
                      ),
                    ),
                    if (_error != null) ...[
                      const SizedBox(height: 8),
                      Text(_error!, style: const TextStyle(color: Colors.red)),
                    ],
                    const SizedBox(height: 16),
                    FilledButton(
                      style: FilledButton.styleFrom(backgroundColor: teal),
                      onPressed: _loading ? null : _verifyEmail,
                      child: const Text('Verify Email'),
                    ),
                  ],
                ),
              ),
            ),
          ),
        ),
      );
    }

    final floors =
        _flats.map((f) => (f['floorNumber'] as num).toInt()).toSet().toList()
          ..sort();
    final floorFlats = _selFloor == null
        ? []
        : _flats.where((f) => f['floorNumber'] == _selFloor).toList();

    return Scaffold(
      backgroundColor: const Color(0xFFEFF3F7),
      appBar: AppBar(
        backgroundColor: navy,
        foregroundColor: Colors.white,
        title: const Text('Join Your Society'),
      ),
      body: Center(
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 720),
          child: Card(
            margin: const EdgeInsets.all(20),
            child: Stepper(
              currentStep: _step,
              onStepContinue: () {
                if (_step == 0 && _society != null) {
                  setState(() => _step = 1);
                } else if (_step == 1 &&
                    _selTower != null &&
                    (_flats.isEmpty || _selFlat != null)) {
                  setState(() => _step = 2);
                } else if (_step == 2) {
                  _register();
                }
              },
              onStepCancel: () {
                if (_step > 0) setState(() => _step--);
              },
              steps: [
                Step(
                  title: const Text('Society'),
                  isActive: _step >= 0,
                  content: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      if (_loadingSocieties)
                        const Padding(
                          padding: EdgeInsets.symmetric(vertical: 8),
                          child: LinearProgressIndicator(),
                        )
                      else
                        DropdownButtonFormField<String>(
                          value: _selectedSocietyId,
                          decoration: const InputDecoration(
                            labelText: 'Select Society Name',
                            border: OutlineInputBorder(),
                          ),
                          items: _societies
                              .map(
                                (s) => DropdownMenuItem<String>(
                                  value: s['id']?.toString(),
                                  child: Text((s['name'] ?? '').toString()),
                                ),
                              )
                              .toList(),
                          onChanged: _loading ? null : _selectSociety,
                        ),
                      if (_error != null) ...[
                        const SizedBox(height: 8),
                        Text(
                          _error!,
                          style: const TextStyle(color: Colors.red),
                        ),
                      ],
                      if (_society != null) ...[
                        const SizedBox(height: 12),
                        ListTile(
                          tileColor: teal.withValues(alpha: 0.08),
                          leading: const Icon(Icons.verified, color: teal),
                          title: Text(_society!['name']),
                          subtitle: Text(
                            '${_society!['city'] ?? ''} • ${_society!['towersCount'] ?? _towers.length} towers',
                          ),
                        ),
                      ],
                    ],
                  ),
                ),
                Step(
                  title: const Text('Your Flat'),
                  isActive: _step >= 1,
                  content: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Wrap(
                        spacing: 8,
                        runSpacing: 8,
                        children: _towers.map((t) {
                          final sel = _selTower?['id'] == t['id'];
                          final floorsLabel = t['floors'] != null
                              ? ' (${t['floors']}F)'
                              : '';
                          return ChoiceChip(
                            label: Text('${t['name']}$floorsLabel'),
                            selected: sel,
                            onSelected: (_) =>
                                _selectTower(Map<String, dynamic>.from(t)),
                          );
                        }).toList(),
                      ),
                      if (_selTower != null && _flats.isEmpty) ...[
                        const SizedBox(height: 12),
                        TextField(
                          controller: _flatNumCtrl,
                          decoration: const InputDecoration(
                            labelText: 'Flat / Unit Number (optional)',
                            hintText: 'e.g. 101',
                            border: OutlineInputBorder(),
                          ),
                        ),
                      ],
                      if (floors.isNotEmpty) ...[
                        const SizedBox(height: 12),
                        DropdownButtonFormField<int>(
                          value: _selFloor,
                          decoration: const InputDecoration(
                            labelText: 'Select Floor',
                            border: OutlineInputBorder(),
                          ),
                          items: floors
                              .map(
                                (fl) => DropdownMenuItem(
                                  value: fl,
                                  child: Text('Floor $fl'),
                                ),
                              )
                              .toList(),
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
                          children: floorFlats.map((f) {
                            final sel = _selFlat?['id'] == f['id'];
                            return ChoiceChip(
                              label: Text('Flat ${f['flatNumber']}'),
                              selected: sel,
                              onSelected: (_) => setState(
                                () => _selFlat = Map<String, dynamic>.from(f),
                              ),
                            );
                          }).toList(),
                        ),
                      ],
                      const SizedBox(height: 12),
                      DropdownButtonFormField<String>(
                        value: _residentType,
                        decoration: const InputDecoration(
                          labelText: 'Resident Type',
                          border: OutlineInputBorder(),
                        ),
                        items: const [
                          DropdownMenuItem(
                            value: 'Owner',
                            child: Text('Owner'),
                          ),
                          DropdownMenuItem(
                            value: 'Tenant',
                            child: Text('Tenant'),
                          ),
                          DropdownMenuItem(
                            value: 'Family Member',
                            child: Text('Family Member'),
                          ),
                        ],
                        onChanged: (v) =>
                            setState(() => _residentType = v ?? 'Owner'),
                      ),
                    ],
                  ),
                ),
                Step(
                  title: const Text('Your Account'),
                  isActive: _step >= 2,
                  content: Column(
                    children: [
                      TextField(
                        controller: _nameCtrl,
                        decoration: const InputDecoration(
                          labelText: 'Full Name *',
                        ),
                      ),
                      TextField(
                        controller: _emailCtrl,
                        decoration: const InputDecoration(
                          labelText: 'Email Address *',
                        ),
                      ),
                      TextField(
                        controller: _mobileCtrl,
                        decoration: const InputDecoration(
                          labelText: 'Mobile Number *',
                        ),
                      ),
                      TextField(
                        controller: _passCtrl,
                        obscureText: _obscurePass,
                        enableSuggestions: false,
                        autocorrect: false,
                        autofillHints: const <String>[],
                        decoration: InputDecoration(
                          labelText: 'Password (min 8 chars) *',
                          suffixIcon: Row(
                            mainAxisSize: MainAxisSize.min,
                            children: [
                              IconButton(
                                tooltip: 'Clear password',
                                icon: const Icon(Icons.clear, size: 18),
                                onPressed: () => _passCtrl.clear(),
                              ),
                              IconButton(
                                icon: Icon(_obscurePass
                                    ? Icons.visibility_off
                                    : Icons.visibility),
                                onPressed: () => setState(
                                    () => _obscurePass = !_obscurePass),
                              ),
                            ],
                          ),
                        ),
                      ),
                      TextField(
                        controller: _confirmCtrl,
                        obscureText: _obscurePass,
                        enableSuggestions: false,
                        autocorrect: false,
                        autofillHints: const <String>[],
                        decoration: InputDecoration(
                          labelText: 'Confirm Password *',
                          suffixIcon: IconButton(
                            tooltip: 'Clear confirm password',
                            icon: const Icon(Icons.clear, size: 18),
                            onPressed: () => _confirmCtrl.clear(),
                          ),
                        ),
                      ),
                      CheckboxListTile(
                        contentPadding: EdgeInsets.zero,
                        value: _confirmedResident,
                        onChanged: (v) =>
                            setState(() => _confirmedResident = v ?? false),
                        title: const Text(
                          'I confirm that I am a resident of the selected flat.',
                        ),
                      ),
                    ],
                  ),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}
