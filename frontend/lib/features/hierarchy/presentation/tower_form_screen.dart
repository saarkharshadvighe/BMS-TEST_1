import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'package:saark_bms_frontend/features/auth/state/auth_provider.dart';

class TowerFormScreen extends StatefulWidget {
  final Map<String, dynamic>? existing;
  final List<dynamic> societies;
  final String? lockedSocietyId;
  final String? lockedSocietyName;

  const TowerFormScreen({super.key, this.existing, this.societies = const [], this.lockedSocietyId, this.lockedSocietyName});

  @override
  State<TowerFormScreen> createState() => _TowerFormScreenState();
}

class _TowerFormScreenState extends State<TowerFormScreen> {
  final _key = GlobalKey<FormState>();
  late final TextEditingController _name, _code, _floors, _flats, _description;
  String? _societyId;
  bool _enabled = true;
  bool _saving = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    final e = widget.existing;
    _name = TextEditingController(text: e?['name']?.toString() ?? '');
    _code = TextEditingController(text: e?['code']?.toString() ?? '');
    _floors = TextEditingController(text: e?['floors']?.toString() ?? '');
    _flats = TextEditingController(text: e?['flatsPerFloor']?.toString() ?? '');
    _description = TextEditingController(text: e?['description']?.toString() ?? '');
    _societyId = widget.lockedSocietyId ?? e?['societyId']?.toString();
    _enabled = e?['isEnabled'] != false;
  }

  @override
  void dispose() {
    for (final controller in [_name, _code, _floors, _flats, _description]) {
      controller.dispose();
    }
    super.dispose();
  }

  Future<void> _submit() async {
    if (!_key.currentState!.validate()) return;
    if (widget.existing == null && _societyId == null) {
      setState(() => _error = 'Select a parent Society.');
      return;
    }
    setState(() { _saving = true; _error = null; });
    final body = <String, dynamic>{
      if (widget.existing == null) 'societyId': _societyId,
      'name': _name.text.trim(),
      'code': _code.text.trim(),
      if (_floors.text.trim().isNotEmpty) 'floors': int.tryParse(_floors.text.trim()),
      if (_flats.text.trim().isNotEmpty) 'flatsPerFloor': int.tryParse(_flats.text.trim()),
      'description': _description.text.trim(),
      'isEnabled': _enabled,
    };
    try {
      final api = context.read<AuthProvider>().api;
      if (widget.existing == null) {
        await api.post('/towers', body);
      } else {
        await api.patch('/towers/${widget.existing!['id']}', body);
      }
      if (mounted) Navigator.pop(context, true);
    } catch (e) {
      if (mounted) setState(() { _error = e.toString(); _saving = false; });
    }
  }

  @override
  Widget build(BuildContext context) {
    final editing = widget.existing != null;
    final parentName = widget.lockedSocietyName ?? widget.existing?['societyName']?.toString() ?? 'Assigned Society';
    return Scaffold(
      appBar: AppBar(title: Text(editing ? 'Edit Tower / Wing' : 'Add Tower / Wing')),
      body: SingleChildScrollView(
        padding: const EdgeInsets.all(32),
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 720),
          child: Form(
            key: _key,
            child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
              Text(editing ? 'Edit Tower' : 'Add Tower', style: const TextStyle(fontSize: 24, fontWeight: FontWeight.w700)),
              const SizedBox(height: 8),
              const Text('Configure the existing tower floor and flat-generation fields.'),
              if (_error != null) Padding(padding: const EdgeInsets.symmetric(vertical: 12), child: Text(_error!, style: const TextStyle(color: Colors.red))),
              const SizedBox(height: 18),
              if (editing || widget.lockedSocietyId != null) InputDecorator(decoration: const InputDecoration(labelText: 'Parent Society', border: OutlineInputBorder()), child: Text(parentName)),
              if (!editing && widget.lockedSocietyId == null) DropdownButtonFormField<String>(
                initialValue: _societyId,
                decoration: const InputDecoration(labelText: 'Parent Society *', border: OutlineInputBorder()),
                items: widget.societies.map((s) => DropdownMenuItem<String>(value: s['id']?.toString(), child: Text(s['name']?.toString() ?? ''))).toList(),
                onChanged: (v) => setState(() => _societyId = v),
                validator: (v) => v == null ? 'Required' : null,
              ),
              const SizedBox(height: 12),
              TextFormField(controller: _name, decoration: const InputDecoration(labelText: 'Tower Name *', border: OutlineInputBorder()), validator: (v) => v == null || v.trim().isEmpty ? 'Required' : null),
              const SizedBox(height: 12),
              TextFormField(controller: _code, decoration: const InputDecoration(labelText: 'Tower Code / Identifier', border: OutlineInputBorder())),
              const SizedBox(height: 12),
              LayoutBuilder(builder: (_, constraints) => constraints.maxWidth >= 600
                  ? Row(children: [Expanded(child: _numberField(_floors, 'Floors')), const SizedBox(width: 12), Expanded(child: _numberField(_flats, 'Flats per floor'))])
                  : Column(children: [_numberField(_floors, 'Floors'), const SizedBox(height: 12), _numberField(_flats, 'Flats per floor')])),
              const SizedBox(height: 12),
              TextFormField(controller: _description, decoration: const InputDecoration(labelText: 'Description', border: OutlineInputBorder())),
              Material(color: Colors.transparent, child: SwitchListTile(contentPadding: EdgeInsets.zero, title: const Text('Enabled'), value: _enabled, onChanged: (v) => setState(() => _enabled = v))),
              const SizedBox(height: 12),
              Row(mainAxisAlignment: MainAxisAlignment.end, children: [OutlinedButton(onPressed: _saving ? null : () => Navigator.pop(context), child: const Text('Cancel')), const SizedBox(width: 10), FilledButton(onPressed: _saving ? null : _submit, child: Text(_saving ? 'Saving…' : editing ? 'Save Changes' : 'Create Tower'))]),
            ]),
          ),
        ),
      ),
    );
  }

  Widget _numberField(TextEditingController controller, String label) => TextFormField(
    controller: controller,
    keyboardType: TextInputType.number,
    decoration: InputDecoration(labelText: label, border: const OutlineInputBorder()),
    validator: (value) {
      if (value == null || value.trim().isEmpty) return null;
      final number = int.tryParse(value.trim());
      return number == null || number < 0 ? 'Enter a valid number' : null;
    },
  );
}
