import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../providers/auth_provider.dart';
import '../widgets/status_badge.dart';

class DistributorsScreen extends StatefulWidget {
  const DistributorsScreen({super.key});

  @override
  State<DistributorsScreen> createState() => _DistributorsScreenState();
}

class _DistributorsScreenState extends State<DistributorsScreen> {
  List<dynamic> _items = [];
  bool _loading = true;
  String _search = '';

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() => _loading = true);
    try {
      final q = _search.isNotEmpty ? '?search=${Uri.encodeComponent(_search)}' : '';
      final data = await context.read<AuthProvider>().api.get('/distributors$q');
      setState(() => _items = List<dynamic>.from(data));
    } finally {
      setState(() => _loading = false);
    }
  }

  Future<void> _openForm([Map<String, dynamic>? existing]) async {
    final formKey = GlobalKey<FormState>();
    final name = TextEditingController(text: existing?['name'] ?? '');
    final owner = TextEditingController(text: existing?['ownerName'] ?? '');
    final address = TextEditingController(text: existing?['address'] ?? '');
    final pincode = TextEditingController(text: existing?['pincode'] ?? '');
    final city = TextEditingController(text: existing?['city'] ?? '');
    final stateCtrl = TextEditingController(text: existing?['state'] ?? '');
    final logoUrl = TextEditingController(text: existing?['logoUrl'] ?? '');
    final theme = TextEditingController(text: existing?['theme'] ?? 'saark-navy');
    final otherTheme = TextEditingController(text: existing?['otherThemeUrl'] ?? '');
    final website = TextEditingController(text: existing?['website'] ?? '');
    final contactAdmin = TextEditingController(text: existing?['contactAdmin'] ?? '');
    final contactSupport = TextEditingController(text: existing?['contactSupport'] ?? '');
    final contactEmail = TextEditingController(text: existing?['contactEmail'] ?? '');
    final orgLimit = TextEditingController(
        text: (existing?['organisationsLimit'] ?? 10).toString());
    bool isEnabled = existing?['isEnabled'] ?? true;

    await showDialog(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setDlgState) => AlertDialog(
          title: Text(existing == null ? 'Add Distributor' : 'Edit Distributor'),
          content: SizedBox(
            width: 520,
            child: SingleChildScrollView(
              child: Form(
                key: formKey,
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    TextFormField(
                      controller: name,
                      decoration: const InputDecoration(labelText: 'Distributor Name *'),
                      validator: (v) => (v == null || v.isEmpty) ? 'Required' : null,
                    ),
                    const SizedBox(height: 10),
                    TextFormField(
                      controller: owner,
                      decoration: const InputDecoration(labelText: 'Owner Name *'),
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
                            controller: stateCtrl,
                            decoration: const InputDecoration(labelText: 'State'),
                          ),
                        ),
                        const SizedBox(width: 10),
                        Expanded(
                          child: TextFormField(
                            controller: pincode,
                            decoration: const InputDecoration(labelText: 'Pincode'),
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 10),
                    Row(
                      children: [
                        Expanded(
                          child: TextFormField(
                            controller: orgLimit,
                            keyboardType: TextInputType.number,
                            decoration: const InputDecoration(
                                labelText: 'Organisations Limit *'),
                            validator: (v) => (int.tryParse(v ?? '') ?? 0) <= 0
                                ? 'Must be > 0'
                                : null,
                          ),
                        ),
                        const SizedBox(width: 10),
                        Expanded(
                          child: SwitchListTile(
                            title: const Text('Is Enabled'),
                            value: isEnabled,
                            onChanged: (v) => setDlgState(() => isEnabled = v),
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 10),
                    TextFormField(
                      controller: logoUrl,
                      decoration: const InputDecoration(labelText: 'Logo URL'),
                    ),
                    const SizedBox(height: 10),
                    Row(
                      children: [
                        Expanded(
                          child: TextFormField(
                            controller: theme,
                            decoration: const InputDecoration(labelText: 'Theme'),
                          ),
                        ),
                        const SizedBox(width: 10),
                        Expanded(
                          child: TextFormField(
                            controller: otherTheme,
                            decoration:
                                const InputDecoration(labelText: 'Other Theme URL'),
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 10),
                    TextFormField(
                      controller: website,
                      decoration: const InputDecoration(labelText: 'Website'),
                    ),
                    const SizedBox(height: 10),
                    Row(
                      children: [
                        Expanded(
                          child: TextFormField(
                            controller: contactAdmin,
                            decoration:
                                const InputDecoration(labelText: 'Contact Admin'),
                          ),
                        ),
                        const SizedBox(width: 10),
                        Expanded(
                          child: TextFormField(
                            controller: contactSupport,
                            decoration:
                                const InputDecoration(labelText: 'Contact Support'),
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 10),
                    TextFormField(
                      controller: contactEmail,
                      decoration: const InputDecoration(labelText: 'Contact Email'),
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
                  'name': name.text.trim(),
                  'ownerName': owner.text.trim(),
                  'address': address.text.trim(),
                  'pincode': pincode.text.trim(),
                  'city': city.text.trim(),
                  'state': stateCtrl.text.trim(),
                  'isEnabled': isEnabled,
                  'logoUrl': logoUrl.text.trim(),
                  'theme': theme.text.trim(),
                  'otherThemeUrl': otherTheme.text.trim(),
                  'website': website.text.trim(),
                  'contactAdmin': contactAdmin.text.trim(),
                  'contactSupport': contactSupport.text.trim(),
                  'contactEmail': contactEmail.text.trim(),
                  'organisationsLimit': int.parse(orgLimit.text.trim()),
                };
                try {
                  final api = context.read<AuthProvider>().api;
                  if (existing == null) {
                    await api.post('/distributors', body);
                  } else {
                    await api.patch('/distributors/${existing['id']}', body);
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
    final isSuper = context.watch<AuthProvider>().isSuperAdmin;
    return Column(
      children: [
        Padding(
          padding: const EdgeInsets.all(16),
          child: Row(
            children: [
              Expanded(
                child: TextField(
                  decoration: const InputDecoration(
                    hintText: 'Search distributors...',
                    prefixIcon: Icon(Icons.search),
                  ),
                  onChanged: (v) {
                    _search = v;
                    _load();
                  },
                ),
              ),
              if (isSuper) ...[
                const SizedBox(width: 12),
                FilledButton.icon(
                  onPressed: () => _openForm(),
                  icon: const Icon(Icons.add),
                  label: const Text('Add Distributor'),
                ),
              ],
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
                    final d = Map<String, dynamic>.from(_items[i]);
                    final count = d['organisationsCount'] ?? 0;
                    final limit = d['organisationsLimit'] ?? 10;
                    return Card(
                      margin: const EdgeInsets.only(bottom: 10),
                      child: ListTile(
                        leading: const CircleAvatar(
                          backgroundColor: Color(0xFF0F172A),
                          child: Icon(Icons.business, color: Colors.white),
                        ),
                        title: Text(d['name'] ?? '',
                            style: const TextStyle(fontWeight: FontWeight.w600)),
                        subtitle: Text(
                            'Owner: ${d['ownerName'] ?? '-'} • $count of $limit organisations registered'),
                        trailing: Row(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            StatusBadge.enabled(d['isEnabled'] == true),
                            if (isSuper)
                              IconButton(
                                icon: const Icon(Icons.edit_outlined),
                                onPressed: () => _openForm(d),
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
