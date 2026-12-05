import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../providers/auth_provider.dart';
import '../widgets/status_badge.dart';

class TowersScreen extends StatefulWidget {
  const TowersScreen({super.key});

  @override
  State<TowersScreen> createState() => _TowersScreenState();
}

class _TowersScreenState extends State<TowersScreen> {
  List<dynamic> _items = [];
  List<dynamic> _societies = [];
  bool _loading = true;
  String? _selectedSocietyId;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() => _loading = true);
    try {
      final api = context.read<AuthProvider>().api;
      final socs = await api.get('/societies');
      final q = _selectedSocietyId != null ? '?societyId=$_selectedSocietyId' : '';
      final towers = await api.get('/towers$q');
      setState(() {
        _societies = List<dynamic>.from(socs);
        _items = List<dynamic>.from(towers);
      });
    } finally {
      setState(() => _loading = false);
    }
  }

  Future<void> _openForm([Map<String, dynamic>? existing]) async {
    final formKey = GlobalKey<FormState>();
    String? socId = existing?['societyId'] ??
        _selectedSocietyId ??
        (_societies.isNotEmpty ? _societies.first['id'] : null);
    final name = TextEditingController(text: existing?['name'] ?? '');
    final code = TextEditingController(text: existing?['code'] ?? '');
    final floors =
        TextEditingController(text: existing?['floors']?.toString() ?? '');
    final flats = TextEditingController(text: existing?['flats']?.toString() ?? '');
    final desc = TextEditingController(text: existing?['description'] ?? '');
    bool isEnabled = existing?['isEnabled'] ?? true;

    await showDialog(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setDlgState) => AlertDialog(
          title: Text(existing == null ? 'Add Tower' : 'Edit Tower'),
          content: SizedBox(
            width: 440,
            child: SingleChildScrollView(
              child: Form(
                key: formKey,
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    DropdownButtonFormField<String>(
                      value: socId,
                      decoration: const InputDecoration(labelText: 'Parent Society *'),
                      items: _societies
                          .map((s) => DropdownMenuItem<String>(
                                value: s['id'],
                                child: Text(s['name']),
                              ))
                          .toList(),
                      onChanged: (v) => setDlgState(() => socId = v),
                      validator: (v) => v == null ? 'Required' : null,
                    ),
                    const SizedBox(height: 10),
                    TextFormField(
                      controller: name,
                      decoration: const InputDecoration(labelText: 'Tower Name *'),
                      validator: (v) => (v == null || v.isEmpty) ? 'Required' : null,
                    ),
                    const SizedBox(height: 10),
                    TextFormField(
                      controller: code,
                      decoration:
                          const InputDecoration(labelText: 'Tower Code / Identifier'),
                    ),
                    const SizedBox(height: 10),
                    Row(
                      children: [
                        Expanded(
                          child: TextFormField(
                            controller: floors,
                            keyboardType: TextInputType.number,
                            decoration: const InputDecoration(labelText: 'Floors'),
                          ),
                        ),
                        const SizedBox(width: 10),
                        Expanded(
                          child: TextFormField(
                            controller: flats,
                            keyboardType: TextInputType.number,
                            decoration: const InputDecoration(labelText: 'Flats'),
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 10),
                    TextFormField(
                      controller: desc,
                      decoration: const InputDecoration(labelText: 'Description'),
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
                  'societyId': socId,
                  'name': name.text.trim(),
                  'code': code.text.trim(),
                  if (floors.text.isNotEmpty) 'floors': int.tryParse(floors.text),
                  if (flats.text.isNotEmpty) 'flats': int.tryParse(flats.text),
                  'description': desc.text.trim(),
                  'isEnabled': isEnabled,
                };
                try {
                  final api = context.read<AuthProvider>().api;
                  if (existing == null) {
                    await api.post('/towers', body);
                  } else {
                    await api.patch('/towers/${existing['id']}', body);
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
                  value: _selectedSocietyId,
                  decoration: const InputDecoration(labelText: 'Filter by Society'),
                  items: [
                    const DropdownMenuItem(value: null, child: Text('All Societies')),
                    ..._societies.map((s) => DropdownMenuItem<String>(
                          value: s['id'],
                          child: Text(s['name']),
                        )),
                  ],
                  onChanged: (v) {
                    _selectedSocietyId = v;
                    _load();
                  },
                ),
              ),
              const SizedBox(width: 12),
              FilledButton.icon(
                onPressed: _societies.isEmpty ? null : () => _openForm(),
                icon: const Icon(Icons.add),
                label: const Text('Add Tower'),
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
                    final t = Map<String, dynamic>.from(_items[i]);
                    return Card(
                      margin: const EdgeInsets.only(bottom: 10),
                      child: ListTile(
                        leading: const CircleAvatar(
                          backgroundColor: Color(0xFF7C3AED),
                          child: Icon(Icons.apartment, color: Colors.white),
                        ),
                        title: Text(t['name'] ?? '',
                            style: const TextStyle(fontWeight: FontWeight.w600)),
                        subtitle: Text(
                            'Devices: ${t['devicesCount'] ?? 0} (${t['configuredCount'] ?? 0} configured) • ${t['connectionStatus'] ?? 'Not Connected'}'),
                        trailing: Row(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            StatusBadge.enabled(t['isEnabled'] == true),
                            IconButton(
                              icon: const Icon(Icons.edit_outlined),
                              onPressed: () => _openForm(t),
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
