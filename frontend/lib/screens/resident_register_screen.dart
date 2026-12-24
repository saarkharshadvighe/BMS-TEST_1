import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../providers/auth_provider.dart';
import '../utils/form_validators.dart';
import '../widgets/validated_form_fields.dart';

class ResidentRegisterScreen extends StatefulWidget {
  const ResidentRegisterScreen({super.key});

  @override
  State<ResidentRegisterScreen> createState() => _ResidentRegisterScreenState();
}

class _ResidentRegisterScreenState extends State<ResidentRegisterScreen> {
  final _formKey = GlobalKey<FormState>();
  final _fullName = TextEditingController();
  final _email = TextEditingController();
  final _contact = TextEditingController();
  final _username = TextEditingController();
  final _password = TextEditingController();
  final _confirmPassword = TextEditingController();
  final _flatNumber = TextEditingController();

  List<Map<String, dynamic>> _societies = [];
  Map<String, dynamic>? _selectedSociety;
  String? _selectedTowerId;
  bool _loadingSocieties = true;
  bool _submitting = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    _loadSocieties();
  }

  @override
  void dispose() {
    _fullName.dispose();
    _email.dispose();
    _contact.dispose();
    _username.dispose();
    _password.dispose();
    _confirmPassword.dispose();
    _flatNumber.dispose();
    super.dispose();
  }

  Future<void> _loadSocieties() async {
    try {
      final api = context.read<AuthProvider>().api;
      final list = List<dynamic>.from(await api.get('/society-ops/public/societies'));
      if (!mounted) return;
      final parsed = list.map((e) => Map<String, dynamic>.from(e)).toList();
      setState(() {
        _societies = parsed;
        if (parsed.isNotEmpty) {
          _selectedSociety = parsed.first;
          final towers = (_selectedSociety!['towers'] as List?) ?? [];
          _selectedTowerId =
              towers.isNotEmpty ? towers.first['id']?.toString() : null;
        }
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

  Future<void> _submit() async {
    if (_submitting) return;
    if (!_formKey.currentState!.validate()) return;
    if (_selectedSociety == null) return;
    setState(() {
      _submitting = true;
      _error = null;
    });
    try {
      final api = context.read<AuthProvider>().api;
      final normalizedMobile = _contact.text.trim().isEmpty
          ? null
          : (AppValidators.normalizeIndianMobile(_contact.text) ??
              _contact.text.trim());
      final res = await api.post('/society-ops/public/register', {
        'fullName': _fullName.text.trim(),
        'email': AppValidators.normalizeEmail(_email.text),
        if (normalizedMobile != null) 'contactNumber': normalizedMobile,
        'username': _username.text.trim(),
        'password': _password.text,
        'confirmPassword': _confirmPassword.text,
        'societyId': _selectedSociety!['id'],
        if (_selectedTowerId != null) 'requestedTowerId': _selectedTowerId,
        'flatNumber': _flatNumber.text.trim(),
      });
      if (!mounted) return;
      await showDialog(
        context: context,
        builder: (dCtx) => AlertDialog(
          title: const Row(
            children: [
              Icon(Icons.hourglass_top, color: Color(0xFF0D9488)),
              SizedBox(width: 8),
              Text('Registration Submitted'),
            ],
          ),
          content: Text(
            res['message']?.toString() ??
                'Your profile is pending Society Head verification and email ownership verification (temporarily unavailable until email delivery is configured).',
          ),
          actions: [
            FilledButton(
              onPressed: () => Navigator.pop(dCtx),
              child: const Text('Back to Login'),
            ),
          ],
        ),
      );
      if (mounted) Navigator.pop(context);
    } catch (e) {
      if (!mounted) return;
      setState(() => _error = e.toString().replaceFirst('Exception: ', ''));
    } finally {
      if (mounted) setState(() => _submitting = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final towers = List<Map<String, dynamic>>.from(
      ((_selectedSociety?['towers'] as List?) ?? [])
          .map((e) => Map<String, dynamic>.from(e)),
    );

    return Scaffold(
      body: Container(
        decoration: const BoxDecoration(
          gradient: LinearGradient(
            colors: [Color(0xFF0F172A), Color(0xFF134E4A)],
            begin: Alignment.topLeft,
            end: Alignment.bottomRight,
          ),
        ),
        child: Center(
          child: SingleChildScrollView(
            padding: const EdgeInsets.all(20),
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 460),
              child: Card(
                elevation: 12,
                shape: RoundedRectangleBorder(
                    borderRadius: BorderRadius.circular(16)),
                child: Padding(
                  padding: const EdgeInsets.all(24),
                  child: _loadingSocieties
                      ? const Center(
                          child: Padding(
                            padding: EdgeInsets.all(24),
                            child: CircularProgressIndicator(),
                          ),
                        )
                      : Form(
                          key: _formKey,
                          autovalidateMode: AutovalidateMode.onUserInteraction,
                          child: Column(
                            mainAxisSize: MainAxisSize.min,
                            crossAxisAlignment: CrossAxisAlignment.stretch,
                            children: [
                              Row(
                                children: [
                                  IconButton(
                                    onPressed: () => Navigator.pop(context),
                                    icon: const Icon(Icons.arrow_back),
                                  ),
                                  const SizedBox(width: 4),
                                  const Expanded(
                                    child: Text(
                                      'Resident Registration',
                                      style: TextStyle(
                                          fontSize: 20,
                                          fontWeight: FontWeight.bold),
                                    ),
                                  ),
                                ],
                              ),
                              Text(
                                'Create your account. Society Head will verify your profile and assign your tower.',
                                style: TextStyle(
                                    fontSize: 12, color: Colors.grey.shade600),
                              ),
                              const SizedBox(height: 16),
                              if (_error != null)
                                Container(
                                  padding: const EdgeInsets.all(10),
                                  margin: const EdgeInsets.only(bottom: 12),
                                  decoration: BoxDecoration(
                                    color: Colors.red.shade50,
                                    borderRadius: BorderRadius.circular(8),
                                  ),
                                  child: Text(_error!,
                                      style: TextStyle(
                                          color: Colors.red.shade700,
                                          fontSize: 12)),
                                ),
                              DropdownButtonFormField<String>(
                                initialValue: _selectedSociety?['id']?.toString(),
                                decoration: const InputDecoration(
                                  labelText: 'Select Society *',
                                  border: OutlineInputBorder(),
                                  isDense: true,
                                ),
                                items: _societies
                                    .map((s) => DropdownMenuItem(
                                          value: s['id'].toString(),
                                          child: Text(
                                              '${s['name']} (${s['city'] ?? ''})'),
                                        ))
                                    .toList(),
                                onChanged: (val) {
                                  final found = _societies.firstWhere(
                                      (s) => s['id'].toString() == val);
                                  final tList = (found['towers'] as List?) ?? [];
                                  setState(() {
                                    _selectedSociety = found;
                                    _selectedTowerId = tList.isNotEmpty
                                        ? tList.first['id']?.toString()
                                        : null;
                                  });
                                },
                              ),
                              const SizedBox(height: 10),
                              if (towers.isNotEmpty) ...[
                                DropdownButtonFormField<String>(
                                  initialValue: _selectedTowerId,
                                  decoration: const InputDecoration(
                                    labelText: 'Tower (for verification)',
                                    border: OutlineInputBorder(),
                                    isDense: true,
                                  ),
                                  items: towers
                                      .map((t) => DropdownMenuItem(
                                            value: t['id'].toString(),
                                            child: Text(t['name'] ?? 'Tower'),
                                          ))
                                      .toList(),
                                  onChanged: (v) =>
                                      setState(() => _selectedTowerId = v),
                                ),
                                const SizedBox(height: 10),
                              ],
                              TextFormField(
                                controller: _flatNumber,
                                decoration: const InputDecoration(
                                  labelText: 'Flat Number (e.g. A-402)',
                                  border: OutlineInputBorder(),
                                  isDense: true,
                                ),
                              ),
                              const SizedBox(height: 10),
                              TextFormField(
                                controller: _fullName,
                                textCapitalization: TextCapitalization.words,
                                textInputAction: TextInputAction.next,
                                decoration: const InputDecoration(
                                  labelText: 'Full Name *',
                                  border: OutlineInputBorder(),
                                  isDense: true,
                                ),
                                validator: (v) =>
                                    AppValidators.personName(v, label: 'Full Name'),
                              ),
                              const SizedBox(height: 10),
                              TextFormField(
                                controller: _email,
                                keyboardType: TextInputType.emailAddress,
                                textInputAction: TextInputAction.next,
                                autocorrect: false,
                                decoration: const InputDecoration(
                                  labelText: 'Email *',
                                  border: OutlineInputBorder(),
                                  isDense: true,
                                ),
                                validator: (v) => AppValidators.email(v),
                              ),
                              const SizedBox(height: 10),
                              TextFormField(
                                controller: _contact,
                                keyboardType: TextInputType.phone,
                                textInputAction: TextInputAction.next,
                                inputFormatters:
                                    AppValidators.indianMobileInputFormatters,
                                decoration: const InputDecoration(
                                  labelText: 'Mobile Number (optional)',
                                  prefixText: '+91 ',
                                  border: OutlineInputBorder(),
                                  isDense: true,
                                ),
                                validator: (v) => AppValidators.indianMobile(v,
                                    required: false),
                              ),
                              const SizedBox(height: 10),
                              TextFormField(
                                controller: _username,
                                textInputAction: TextInputAction.next,
                                autocorrect: false,
                                decoration: const InputDecoration(
                                  labelText: 'Username *',
                                  border: OutlineInputBorder(),
                                  isDense: true,
                                ),
                                validator: (v) => AppValidators.username(v),
                              ),
                              const SizedBox(height: 10),
                              AppPasswordField(
                                controller: _password,
                                label: 'Password *',
                                enabled: !_submitting,
                              ),
                              const SizedBox(height: 10),
                              AppConfirmPasswordField(
                                controller: _confirmPassword,
                                passwordController: _password,
                                enabled: !_submitting,
                                onFieldSubmitted: (_) =>
                                    _submitting ? null : _submit(),
                              ),
                              const SizedBox(height: 16),
                              FilledButton(
                                onPressed: _submitting ? null : _submit,
                                child: _submitting
                                    ? const SizedBox(
                                        height: 18,
                                        width: 18,
                                        child: CircularProgressIndicator(
                                            strokeWidth: 2,
                                            color: Colors.white),
                                      )
                                    : const Text('Submit Registration'),
                              ),
                            ],
                          ),
                        ),
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}
