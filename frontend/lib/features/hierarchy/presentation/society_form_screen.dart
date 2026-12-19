import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'package:saark_bms_frontend/features/auth/state/auth_provider.dart';
import 'package:saark_bms_frontend/shared/ui/business_dashboard_kit.dart';

class SocietyFormScreen extends StatefulWidget {
  final Map<String, dynamic>? existing;
  final List<dynamic> organisations;
  final String? builderId;
  final String? builderName;
  final String? lockedOrganisationId;
  final String? lockedOrganisationName;

  const SocietyFormScreen({
    super.key,
    this.existing,
    this.organisations = const [],
    this.builderId,
    this.builderName,
    this.lockedOrganisationId,
    this.lockedOrganisationName,
  });

  @override
  State<SocietyFormScreen> createState() => _SocietyFormScreenState();
}

class _SocietyFormScreenState extends State<SocietyFormScreen> {
  final _key = GlobalKey<FormState>();
  late final TextEditingController _name, _address, _city, _postal, _contact, _email;
  String? _organisationId;
  bool _enabled = true;
  bool _saving = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    final e = widget.existing;
    _name = TextEditingController(text: e?['name']?.toString() ?? '');
    _address = TextEditingController(text: e?['address']?.toString() ?? '');
    _city = TextEditingController(text: e?['city']?.toString() ?? '');
    _postal = TextEditingController(text: e?['postalCode']?.toString() ?? '');
    _contact = TextEditingController(text: e?['contactNumber']?.toString() ?? '');
    _email = TextEditingController(text: e?['email']?.toString() ?? '');
    _organisationId = widget.lockedOrganisationId ?? e?['organisationId']?.toString();
    _enabled = e?['isEnabled'] != false;
  }

  @override
  void dispose() {
    for (final c in [_name, _address, _city, _postal, _contact, _email]) {
      c.dispose();
    }
    super.dispose();
  }

  Future<void> _submit() async {
    if (!_key.currentState!.validate()) return;
    if (widget.existing == null && widget.builderId == null && _organisationId == null) {
      setState(() => _error = 'Select a parent Organisation.');
      return;
    }
    setState(() { _saving = true; _error = null; });
    final body = <String, dynamic>{
      if (widget.existing == null && widget.builderId != null) 'builderId': widget.builderId,
      if (widget.existing == null && widget.builderId == null) 'organisationId': _organisationId,
      'name': _name.text.trim(), 'address': _address.text.trim(), 'city': _city.text.trim(),
      'postalCode': _postal.text.trim(), 'contactNumber': _contact.text.trim(),
      'email': _email.text.trim(), 'isEnabled': _enabled,
    };
    try {
      final api = context.read<AuthProvider>().api;
      if (widget.existing == null) {
        await api.post('/societies', body);
      } else {
        await api.patch('/societies/${widget.existing!['id']}', body);
      }
      if (mounted) Navigator.of(context).pop(true);
    } catch (e) {
      if (mounted) setState(() { _error = e.toString(); _saving = false; });
    }
  }

  @override
  Widget build(BuildContext context) {
    final editing = widget.existing != null;
    final parentLabel = widget.builderId != null
        ? (widget.builderName ?? widget.builderId!)
        : (widget.lockedOrganisationName ?? _organisationId ?? '');
    return Scaffold(
      backgroundColor: BmsColors.pageBg,
      appBar: AppBar(title: Text(editing ? 'Edit Society' : 'Create Society'), elevation: 0),
      body: SingleChildScrollView(
        padding: const EdgeInsets.fromLTRB(32, 28, 32, 40),
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 760),
          child: Form(
            key: _key,
            child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
              Text(editing ? 'Update Society' : 'Create Society', style: const TextStyle(fontSize: 24, fontWeight: FontWeight.w700)),
              const SizedBox(height: 6),
              Text(editing ? 'Update society details without changing its owning business.' : 'Create a society under the authorized Organisation or Builder workspace.', style: const TextStyle(color: BmsColors.secondaryText)),
              if (_error != null) Padding(padding: const EdgeInsets.symmetric(vertical: 12), child: Text(_error!, style: const TextStyle(color: BmsColors.errorText))),
              const SizedBox(height: 18),
              if (editing || widget.builderId != null || widget.lockedOrganisationId != null)
                InputDecorator(decoration: const InputDecoration(labelText: 'Owning business', border: OutlineInputBorder()), child: Text(parentLabel)),
              if (!editing && widget.builderId == null && widget.lockedOrganisationId == null) ...[
                DropdownButtonFormField<String>(
                  initialValue: _organisationId,
                  decoration: const InputDecoration(labelText: 'Parent Organisation *', border: OutlineInputBorder()),
                  items: widget.organisations.map((o) => DropdownMenuItem<String>(value: o['id']?.toString(), child: Text(o['name']?.toString() ?? ''))).toList(),
                  onChanged: (v) => setState(() => _organisationId = v),
                  validator: (v) => v == null ? 'Required' : null,
                ),
                const SizedBox(height: 12),
              ],
              const SizedBox(height: 12),
              TextFormField(controller: _name, decoration: const InputDecoration(labelText: 'Society Name *', border: OutlineInputBorder()), validator: (v) => v == null || v.trim().isEmpty ? 'Required' : null),
              const SizedBox(height: 12),
              TextFormField(controller: _address, decoration: const InputDecoration(labelText: 'Address', border: OutlineInputBorder())),
              const SizedBox(height: 12),
              LayoutBuilder(builder: (_, c) => c.maxWidth >= 600
                  ? Row(children: [Expanded(child: TextFormField(controller: _city, decoration: const InputDecoration(labelText: 'City', border: OutlineInputBorder()))), const SizedBox(width: 12), Expanded(child: TextFormField(controller: _postal, decoration: const InputDecoration(labelText: 'Postal Code', border: OutlineInputBorder())))])
                  : Column(children: [TextFormField(controller: _city, decoration: const InputDecoration(labelText: 'City', border: OutlineInputBorder())), const SizedBox(height: 12), TextFormField(controller: _postal, decoration: const InputDecoration(labelText: 'Postal Code', border: OutlineInputBorder()))])),
              const SizedBox(height: 12),
              LayoutBuilder(builder: (_, c) => c.maxWidth >= 600
                  ? Row(children: [Expanded(child: TextFormField(controller: _contact, decoration: const InputDecoration(labelText: 'Contact Number', border: OutlineInputBorder()))), const SizedBox(width: 12), Expanded(child: TextFormField(controller: _email, decoration: const InputDecoration(labelText: 'Society Email', border: OutlineInputBorder())))])
                  : Column(children: [TextFormField(controller: _contact, decoration: const InputDecoration(labelText: 'Contact Number', border: OutlineInputBorder())), const SizedBox(height: 12), TextFormField(controller: _email, decoration: const InputDecoration(labelText: 'Society Email', border: OutlineInputBorder()))])),
              Material(color: Colors.transparent, child: SwitchListTile(contentPadding: EdgeInsets.zero, title: const Text('Enabled'), value: _enabled, onChanged: (v) => setState(() => _enabled = v))),
              const SizedBox(height: 12),
              Row(mainAxisAlignment: MainAxisAlignment.end, children: [OutlinedButton(onPressed: _saving ? null : () => Navigator.pop(context), child: const Text('Cancel')), const SizedBox(width: 10), FilledButton(onPressed: _saving ? null : _submit, child: Text(_saving ? 'Saving…' : editing ? 'Save Changes' : 'Create Society'))]),
            ]),
          ),
        ),
      ),
    );
  }
}
