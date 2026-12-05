import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../providers/auth_provider.dart';
import '../widgets/status_badge.dart';

class SocietiesScreen extends StatefulWidget {
  const SocietiesScreen({super.key});

  @override
  State<SocietiesScreen> createState() => _SocietiesScreenState();
}

class _SocietiesScreenState extends State<SocietiesScreen> {
  List<dynamic> _items = [];
  List<dynamic> _orgs = [];
  bool _loading = true;
  String? _selectedOrgId;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() => _loading = true);
    try {
      final api = context.read<AuthProvider>().api;
      final orgs = await api.get('/organisations');
      final q = _selectedOrgId != null ? '?organisationId=$_selectedOrgId' : '';
      final socs = await api.get('/societies$q');
      setState(() {
        _orgs = List<dynamic>.from(orgs);
        _items = List<dynamic>.from(socs);
      });
    } finally {
      setState(() => _loading = false);
    }
  }

  Future<void> _openForm([Map<String, dynamic>? existing]) async {
    final formKey = GlobalKey<FormState>();
    String? orgId = existing?['organisationId'] ??
        _selectedOrgId ??
        (_orgs.isNotEmpty ? _orgs.first['id'] : null);
    final name = TextEditingController(text: existing?['name'] ?? '');
    final address = TextEditingController(text: existing?['address'] ?? '');
    final city = TextEditingController(text: existing?['city'] ?? '');
    final postal = TextEditingController(text: existing?['postalCode'] ?? '');
    final contact = TextEditingController(text: existing?['contactNumber'] ?? '');
    final email = TextEditingController(text: existing?['email'] ?? '');
    final head = TextEditingController(text: existing?['headName'] ?? '');
    bool isEnabled = existing?['isEnabled'] ?? true;

    await showDialog(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setDlgState) => AlertDialog(
          title: Text(existing == null ? 'Add Society' : 'Edit Society'),
          content: SizedBox(
            width: 480,
            child: SingleChildScrollView(
              child: Form(
                key: formKey,
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    DropdownButtonFormField<String>(
                      value: orgId,
                      decoration: const InputDecoration(labelText: 'Parent Organisation *'),
                      items: _orgs
                          .map((o) => DropdownMenuItem<String>(
                                value: o['id'],
                                child: Text(o['name']),
                              ))
                          .toList(),
                      onChanged: (v) => setDlgState(() => orgId = v),
                      validator: (v) => v == null ? 'Required' : null,
                    ),
                    const SizedBox(height: 10),
                    TextFormField(
                      controller: name,
                      decoration: const InputDecoration(labelText: 'Society Name *'),
                      validator: (v) => (v == null || v.isEmpty) ? 'Required' : null,
                    ),
                    const SizedBox(height: 10),
                    TextFormField(
                      controller: address,
                      decoration: const InputDecoration(labelText: 'Address'),
                    ),
                    const SizedBox(height: 10),
                    Row(
                      children: [
                        Expanded(
                          child: TextFormField(
                            controller: city,
                            decoration: const InputDecoration(labelText: 'City'),
                          ),
                        ),
                        const SizedBox(width: 10),
                        Expanded(
                          child: TextFormField(
                            controller: postal,
                            decoration: const InputDecoration(labelText: 'Postal Code'),
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 10),
                    Row(
                      children: [
                        Expanded(
                          child: TextFormField(
                            controller: contact,
                            decoration:
                                const InputDecoration(labelText: 'Contact Number'),
                          ),
                        ),
                        const SizedBox(width: 10),
                        Expanded(
                          child: TextFormField(
                            controller: email,
                            decoration: const InputDecoration(labelText: 'Society Email'),
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 10),
                    TextFormField(
                      controller: head,
                      decoration: const InputDecoration(
                          labelText: 'Society Head / Administrator'),
                    ),
                    SwitchListTile(
                      title: const Text('Is Enabled'),
                      value: isEnabled,
                      onChanged: (v) => setDlgState(() => isEnabled = v),
                    ),
                  ],
                ),
              ),
            ),
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(ctx),
              child: const Text('Cancel'),
            ),
            FilledButton(
              onPressed: () async {
                if (!formKey.currentState!.validate()) return;
                final body = {
                  'organisationId': orgId,
                  'name': name.text.trim(),
                  'address': address.text.trim(),
                  'city': city.text.trim(),
                  'postalCode': postal.text.trim(),
                  'contactNumber': contact.text.trim(),
                  'email': email.text.trim(),
                  'headName': head.text.trim(),
                  'isEnabled': isEnabled,
                };
                try {
                  final api = context.read<AuthProvider>().api;
                  if (existing == null) {
                    await api.post('/societies', body);
                  } else {
                    await api.patch('/societies/${existing['id']}', body);
                  }
                  if (ctx.mounted) Navigator.pop(ctx);
                  _load();
                } catch (e) {
                  if (ctx.mounted) {
                    ScaffoldMessenger.of(ctx)
                        .showSnackBar(SnackBar(content: Text(e.toString())));
                  }
                }
              },
              child: const Text('Save'),
            ),
          ],
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    return Column(
      children: [
        Padding(
          padding: const EdgeInsets.all(16),
          child: Row(
            children: [
              Expanded(
                child: DropdownButtonFormField<String>(
                  value: _selectedOrgId,
                  decoration: const InputDecoration(labelText: 'Filter by Organisation'),
                  items: [
                    const DropdownMenuItem(value: null, child: Text('All Organisations')),
                    ..._orgs.map((o) => DropdownMenuItem<String>(
                          value: o['id'],
                          child: Text(o['name']),
                        )),
                  ],
                  onChanged: (v) {
                    _selectedOrgId = v;
                    _load();
                  },
                ),
              ),
              const SizedBox(width: 12),
              FilledButton.icon(
                onPressed: _orgs.isEmpty ? null : () => _openForm(),
                icon: const Icon(Icons.add),
                label: const Text('Add Society'),
              ),
            ],
          ),
        ),
        Expanded(
          child: _loading
              ? const Center(child: CircularProgressIndicator())
              : ListView.builder(
                  padding: const EdgeInsets.symmetric(horizontal: 16),
                  itemCount: _items.length,
                  itemBuilder: (ctx, i) {
                    final s = Map<String, dynamic>.from(_items[i]);
                    return Card(
                      margin: const EdgeInsets.only(bottom: 10),
                      child: ListTile(
                        leading: const CircleAvatar(
                          backgroundColor: Color(0xFF0D9488),
                          child: Icon(Icons.location_city, color: Colors.white),
                        ),
                        title: Text(s['name'] ?? '',
                            style: const TextStyle(fontWeight: FontWeight.w600)),
                        subtitle: Text(
                            '${s['city'] ?? '-'} • Towers: ${s['towersCount'] ?? 0} • Devices: ${s['devicesCount'] ?? 0}'),
                        trailing: Row(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            StatusBadge.enabled(s['isEnabled'] == true),
                            IconButton(
                              icon: const Icon(Icons.edit_outlined),
                              onPressed: () => _openForm(s),
                            ),
                          ],
                        ),
                      ),
                    );
                  },
                ),
        ),
      ],
    );
  }
}
