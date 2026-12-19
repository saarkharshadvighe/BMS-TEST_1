import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'package:saark_bms_frontend/features/auth/state/auth_provider.dart';

class BusinessApplicationScreen extends StatefulWidget {
  final String distributorId;
  const BusinessApplicationScreen({super.key, required this.distributorId});
  @override
  State<BusinessApplicationScreen> createState() => _BusinessApplicationScreenState();
}

class _BusinessApplicationScreenState extends State<BusinessApplicationScreen> {
  final _formKey = GlobalKey<FormState>();
  final _business = TextEditingController();
  final _admin = TextEditingController();
  final _email = TextEditingController();
  final _phone = TextEditingController();
  final _region = TextEditingController();
  final _registration = TextEditingController();
  final _address = TextEditingController();
  String _type = 'organisation';
  Map<String, dynamic>? _profile, _submitted;
  bool _loading = true, _submitting = false;
  String? _error;

  @override
  void initState() { super.initState(); _loadProfile(); }

  Future<void> _loadProfile() async {
    try {
      final result = await context.read<AuthProvider>().api.get('/public/distributors/${widget.distributorId}/business-application-profile');
      if (mounted) setState(() { _profile = Map<String, dynamic>.from(result as Map); _loading = false; });
    } catch (e) { if (mounted) setState(() { _error = e.toString(); _loading = false; }); }
  }

  Future<void> _submit() async {
    if (!_formKey.currentState!.validate() || _submitting) return;
    setState(() { _submitting = true; _error = null; });
    try {
      final result = await context.read<AuthProvider>().api.post('/public/business-applications', {
        'distributorId': widget.distributorId, 'businessType': _type,
        'companyName': _business.text.trim(), 'contactName': _admin.text.trim(),
        'contactEmail': _email.text.trim(), 'contactMobile': _phone.text.trim(),
        'operatingRegion': _region.text.trim(), 'registrationNumber': _registration.text.trim(),
        'address': _address.text.trim(),
      });
      if (mounted) setState(() { _submitted = Map<String, dynamic>.from(result as Map); _submitting = false; });
    } catch (e) { if (mounted) setState(() { _error = e.toString(); _submitting = false; }); }
  }

  String? _required(String? value) => value == null || value.trim().isEmpty ? 'Required' : null;

  @override
  Widget build(BuildContext context) {
    const navy = Color(0xFF0B202D), teal = Color(0xFF0D9488);
    if (_loading) return const Scaffold(body: Center(child: CircularProgressIndicator()));
    if (_profile == null) return Scaffold(body: Center(child: Text(_error ?? 'Application link unavailable')));
    final brand = _profile!['displayName'] ?? 'Distributor';
    if (_submitted != null) {
      return Scaffold(appBar: AppBar(title: Text('$brand application')), body: Center(child: Card(child: Padding(padding: const EdgeInsets.all(28), child: Column(mainAxisSize: MainAxisSize.min, children: [
        const Icon(Icons.check_circle, color: teal, size: 48), const SizedBox(height: 12),
        const Text('Application submitted', style: TextStyle(fontSize: 22, fontWeight: FontWeight.bold)),
        const SizedBox(height: 8), Text('Reference: ${_submitted!['referenceNumber'] ?? '-'}'),
        const SizedBox(height: 8), const Text('The Distributor will review your application. Approved administrators will receive an activation invitation.'),
        const SizedBox(height: 16), FilledButton(onPressed: () => Navigator.of(context).pop(), child: const Text('Done')),
      ])))));
    }
    final form = Form(key: _formKey, child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      Text('Apply to join $brand', style: Theme.of(context).textTheme.headlineSmall), const SizedBox(height: 8),
      const Text('Submit an Organisation or Builder application for Distributor review.'), const SizedBox(height: 20),
      DropdownButtonFormField<String>(initialValue: _type, decoration: const InputDecoration(labelText: 'Business type', border: OutlineInputBorder()), items: const [DropdownMenuItem(value: 'organisation', child: Text('Organisation')), DropdownMenuItem(value: 'builder', child: Text('Builder'))], onChanged: (value) => setState(() => _type = value!)), const SizedBox(height: 12),
      TextFormField(controller: _business, validator: _required, decoration: const InputDecoration(labelText: 'Business name *', border: OutlineInputBorder())), const SizedBox(height: 12),
      TextFormField(controller: _admin, validator: _required, decoration: const InputDecoration(labelText: 'Administrator name *', border: OutlineInputBorder())), const SizedBox(height: 12),
      TextFormField(controller: _email, validator: (value) => _required(value) ?? (!(value ?? '').contains('@') ? 'Enter a valid email' : null), decoration: const InputDecoration(labelText: 'Administrator email *', border: OutlineInputBorder())), const SizedBox(height: 12),
      TextFormField(controller: _phone, validator: _required, decoration: const InputDecoration(labelText: 'Phone *', border: OutlineInputBorder())), const SizedBox(height: 12),
      TextFormField(controller: _region, validator: _required, decoration: const InputDecoration(labelText: 'Operating region *', border: OutlineInputBorder())), const SizedBox(height: 12),
      TextFormField(controller: _registration, decoration: const InputDecoration(labelText: 'Registration number', border: OutlineInputBorder())), const SizedBox(height: 12),
      TextFormField(controller: _address, maxLines: 2, decoration: const InputDecoration(labelText: 'Business address', border: OutlineInputBorder())),
      if (_error != null) Padding(padding: const EdgeInsets.only(top: 12), child: Text(_error!, style: const TextStyle(color: Colors.red))), const SizedBox(height: 20),
      FilledButton(style: FilledButton.styleFrom(backgroundColor: teal), onPressed: _submitting ? null : _submit, child: Text(_submitting ? 'Submitting...' : 'Submit application')),
    ]));
    return Scaffold(
      backgroundColor: const Color(0xFFF1F5F9),
      appBar: AppBar(backgroundColor: navy, foregroundColor: Colors.white, title: Text('$brand business application')),
      body: Center(child: SingleChildScrollView(padding: const EdgeInsets.all(24), child: ConstrainedBox(
        constraints: const BoxConstraints(maxWidth: 680),
        child: Card(child: Padding(padding: const EdgeInsets.all(24), child: form)),
      ))),
    );
  }
}
