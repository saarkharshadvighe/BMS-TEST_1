import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'package:saark_bms_frontend/features/auth/state/auth_provider.dart';

class DistributorApplicationWizard extends StatefulWidget {
  final String initialCompany;
  final String initialEmail;
  final String initialRegion;

  const DistributorApplicationWizard({
    super.key,
    this.initialCompany = '',
    this.initialEmail = '',
    this.initialRegion = '',
  });

  @override
  State<DistributorApplicationWizard> createState() =>
      _DistributorApplicationWizardState();
}

class _DistributorApplicationWizardState
    extends State<DistributorApplicationWizard> {
  int _step = 0;
  bool _submitting = false;
  Map<String, dynamic>? _submittedApp;

  late final TextEditingController _company;
  final _regNo = TextEditingController();
  final _gst = TextEditingController();
  final _city = TextEditingController();
  final _state = TextEditingController();

  final _contactName = TextEditingController();
  final _designation = TextEditingController();
  late final TextEditingController _email;
  final _mobile = TextEditingController();

  late final TextEditingController _region;
  final _experience = TextEditingController();
  final _reason = TextEditingController();

  @override
  void initState() {
    super.initState();
    _company = TextEditingController(text: widget.initialCompany);
    _email = TextEditingController(text: widget.initialEmail);
    _region = TextEditingController(text: widget.initialRegion);
  }

  Future<void> _submit() async {
    setState(() => _submitting = true);
    try {
      final res = await context.read<AuthProvider>().api.post(
        '/distributor-applications',
        {
          'companyName': _company.text.trim(),
          'registrationNumber': _regNo.text.trim(),
          'gstNumber': _gst.text.trim(),
          'city': _city.text.trim(),
          'state': _state.text.trim(),
          'contactName': _contactName.text.trim(),
          'designation': _designation.text.trim(),
          'contactEmail': _email.text.trim(),
          'contactMobile': _mobile.text.trim(),
          'operatingRegion': _region.text.trim(),
          'experience': _experience.text.trim(),
          'reason': _reason.text.trim(),
        },
      );
      if (!mounted) return;
      setState(() {
        _submittedApp = Map<String, dynamic>.from(res as Map);
        _submitting = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() => _submitting = false);
      ScaffoldMessenger.of(context)
          .showSnackBar(SnackBar(content: Text(e.toString())));
    }
  }

  @override
  Widget build(BuildContext context) {
    const navy = Color(0xFF0B202D);
    const teal = Color(0xFF0D9488);

    if (_submittedApp != null) {
      return Scaffold(
        backgroundColor: const Color(0xFFF1F5F9),
        appBar: AppBar(
          backgroundColor: navy,
          foregroundColor: Colors.white,
          title: const Text('Application Status'),
        ),
        body: Center(
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 520),
            child: Card(
              child: Padding(
                padding: const EdgeInsets.all(28),
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    const Icon(Icons.check_circle, color: teal, size: 42),
                    const SizedBox(height: 12),
                    const Text('Application Submitted',
                        style: TextStyle(
                            fontSize: 22, fontWeight: FontWeight.bold)),
                    const SizedBox(height: 8),
                    Text(
                        'Reference: ${_submittedApp!['referenceNumber'] ?? '-'}',
                        style: const TextStyle(fontWeight: FontWeight.w600)),
                    Text('Company: ${_submittedApp!['companyName'] ?? '-'}'),
                    Text('Status: ${_submittedApp!['status'] ?? 'Submitted'}'),
                    const SizedBox(height: 16),
                    const Text(
                      'Your application is pending SAARK administrator review. Once approved, you will receive an activation invitation.',
                      style: TextStyle(color: Color(0xFF64748B)),
                    ),
                    const SizedBox(height: 20),
                    FilledButton(
                      style: FilledButton.styleFrom(backgroundColor: teal),
                      onPressed: () =>
                          Navigator.of(context).popUntil((r) => r.isFirst),
                      child: const Text('Return to Login'),
                    ),
                  ],
                ),
              ),
            ),
          ),
        ),
      );
    }

    return Scaffold(
      backgroundColor: const Color(0xFFF1F5F9),
      appBar: AppBar(
        backgroundColor: navy,
        foregroundColor: Colors.white,
        title: const Text('Distributor Application'),
      ),
      body: Center(
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 720),
          child: Card(
            margin: const EdgeInsets.all(24),
            child: Stepper(
              currentStep: _step,
              onStepContinue: () {
                if (_step < 3) {
                  setState(() => _step++);
                } else {
                  _submit();
                }
              },
              onStepCancel: () {
                if (_step > 0) setState(() => _step--);
              },
              controlsBuilder: (ctx, details) => Padding(
                padding: const EdgeInsets.only(top: 16),
                child: Row(
                  children: [
                    FilledButton(
                      style: FilledButton.styleFrom(backgroundColor: teal),
                      onPressed: _submitting ? null : details.onStepContinue,
                      child: Text(_step == 3
                          ? (_submitting ? 'Submitting...' : 'Submit Application')
                          : 'Continue'),
                    ),
                    if (_step > 0) ...[
                      const SizedBox(width: 12),
                      TextButton(
                        onPressed: details.onStepCancel,
                        child: const Text('Back'),
                      ),
                    ],
                  ],
                ),
              ),
              steps: [
                Step(
                  title: const Text('Business Information'),
                  isActive: _step >= 0,
                  content: Column(
                    children: [
                      TextField(
                          controller: _company,
                          decoration: const InputDecoration(
                              labelText: 'Registered Company Name *')),
                      TextField(
                          controller: _regNo,
                          decoration: const InputDecoration(
                              labelText: 'Registration Number')),
                      TextField(
                          controller: _gst,
                          decoration:
                              const InputDecoration(labelText: 'GST Number')),
                      TextField(
                          controller: _city,
                          decoration: const InputDecoration(labelText: 'City')),
                      TextField(
                          controller: _state,
                          decoration:
                              const InputDecoration(labelText: 'State')),
                    ],
                  ),
                ),
                Step(
                  title: const Text('Contact Information'),
                  isActive: _step >= 1,
                  content: Column(
                    children: [
                      TextField(
                          controller: _contactName,
                          decoration: const InputDecoration(
                              labelText: 'Contact Person Name *')),
                      TextField(
                          controller: _designation,
                          decoration:
                              const InputDecoration(labelText: 'Designation')),
                      TextField(
                          controller: _email,
                          decoration: const InputDecoration(
                              labelText: 'Email Address *')),
                      TextField(
                          controller: _mobile,
                          decoration: const InputDecoration(
                              labelText: 'Mobile Number *')),
                    ],
                  ),
                ),
                Step(
                  title: const Text('Business Profile'),
                  isActive: _step >= 2,
                  content: Column(
                    children: [
                      TextField(
                          controller: _region,
                          decoration: const InputDecoration(
                              labelText: 'Preferred Operating Region *')),
                      TextField(
                          controller: _experience,
                          decoration: const InputDecoration(
                              labelText: 'Existing Business Experience')),
                      TextField(
                          controller: _reason,
                          decoration: const InputDecoration(
                              labelText: 'Reason for becoming a distributor')),
                    ],
                  ),
                ),
                Step(
                  title: const Text('Review & Submit'),
                  isActive: _step >= 3,
                  content: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text('Company: ${_company.text}'),
                      Text('Contact: ${_contactName.text} (${_email.text})'),
                      Text('Mobile: ${_mobile.text}'),
                      Text('Region: ${_region.text}'),
                      const SizedBox(height: 8),
                      const Text(
                        'By submitting, you confirm that the provided business details are accurate.',
                        style:
                            TextStyle(fontSize: 12, color: Color(0xFF64748B)),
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
