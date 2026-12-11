import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../providers/auth_provider.dart';
import '../widgets/status_badge.dart';

class OrganisationsScreen extends StatefulWidget {
  const OrganisationsScreen({super.key});

  @override
  State<OrganisationsScreen> createState() => _OrganisationsScreenState();
}

class _OrganisationsScreenState extends State<OrganisationsScreen> {
  List<dynamic> _items = [];
  List<dynamic> _distributors = [];
  bool _loading = true;
  String? _selectedDistId;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() => _loading = true);
    try {
      final auth = context.read<AuthProvider>();
      final api = auth.api;
      final dists = await api.get('/distributors');
      final isPlatformAdmin = auth.isSuperAdmin;
      final q = isPlatformAdmin && _selectedDistId != null
          ? '?distributorId=$_selectedDistId'
          : '';
      final orgs = await api.get('/organisations$q');
      setState(() {
        _distributors = List<dynamic>.from(dists);
        _items = List<dynamic>.from(orgs);
      });
    } finally {
      setState(() => _loading = false);
    }
  }

  Future<void> _openForm([Map<String, dynamic>? existing]) async {
    final formKey = GlobalKey<FormState>();
    final auth = context.read<AuthProvider>();
    final isDistributorWorkspace = auth.activePortal == 'distributor';
    final activeDistributorId = auth.workspace?['distributorId']?.toString();
    String? distId = (isDistributorWorkspace ? activeDistributorId : null) ??
        existing?['distributorId'] ??
        _selectedDistId ??
        (_distributors.isNotEmpty ? _distributors.first['id'] : null);
    final name = TextEditingController(text: existing?['name'] ?? '');
    final address = TextEditingController(text: existing?['address'] ?? '');
    final pincode = TextEditingController(text: existing?['pincode'] ?? '');
    final contact = TextEditingController(text: existing?['contact'] ?? '');
    final deviceLimit = TextEditingController(
        text: (existing?['deviceLimit'] ?? 100).toString());
    final logoUrl = TextEditingController(text: existing?['logoUrl'] ?? '');
    final themeUrl = TextEditingController(text: existing?['themeUrl'] ?? '');
    bool isEnabled = existing?['isEnabled'] ?? true;
    bool isPaid = existing?['isPaid'] ?? false;

    await showDialog(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setDlgState) => AlertDialog(
          title:
              Text(existing == null ? 'Add Organisation' : 'Edit Organisation'),
          content: SizedBox(
            width: 480,
            child: SingleChildScrollView(
              child: Form(
                key: formKey,
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    if (!isDistributorWorkspace) ...[
                      DropdownButtonFormField<String>(
                        value: distId,
                        decoration: const InputDecoration(
                            labelText: 'Parent Distributor *'),
                        items: _distributors
                            .map((d) => DropdownMenuItem<String>(
                                  value: d['id'],
                                  child: Text(d['name']),
                                ))
                            .toList(),
                        onChanged: (v) => setDlgState(() => distId = v),
                        validator: (v) => v == null ? 'Required' : null,
                      ),
                      const SizedBox(height: 10),
                    ],
                    TextFormField(
                      controller: name,
                      decoration: const InputDecoration(
                          labelText: 'Organisation Name *'),
                      validator: (v) =>
                          (v == null || v.isEmpty) ? 'Required' : null,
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
                            controller: pincode,
                            decoration:
                                const InputDecoration(labelText: 'Pincode'),
                          ),
                        ),
                        const SizedBox(width: 10),
                        Expanded(
                          child: TextFormField(
                            controller: contact,
                            decoration:
                                const InputDecoration(labelText: 'Contact'),
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 10),
                    TextFormField(
                      controller: deviceLimit,
                      keyboardType: TextInputType.number,
                      decoration:
                          const InputDecoration(labelText: 'Device Limit *'),
                      validator: (v) => (int.tryParse(v ?? '') ?? 0) <= 0
                          ? 'Must be > 0'
                          : null,
                    ),
                    const SizedBox(height: 10),
                    TextFormField(
                      controller: logoUrl,
                      decoration: const InputDecoration(
                          labelText: 'Organisation Logo URL'),
                    ),
                    const SizedBox(height: 10),
                    TextFormField(
                      controller: themeUrl,
                      decoration: const InputDecoration(
                          labelText: 'Organisation Theme URL'),
                    ),
                    SwitchListTile(
                      title: const Text('Is Enabled'),
                      value: isEnabled,
                      onChanged: (v) => setDlgState(() => isEnabled = v),
                    ),
                    SwitchListTile(
                      title: const Text('Is Paid (Manual Subscription Status)'),
                      value: isPaid,
                      onChanged: (v) => setDlgState(() => isPaid = v),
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
                  'distributorId': distId,
                  'name': name.text.trim(),
                  'address': address.text.trim(),
                  'pincode': pincode.text.trim(),
                  'contact': contact.text.trim(),
                  'deviceLimit': int.parse(deviceLimit.text.trim()),
                  'logoUrl': logoUrl.text.trim(),
                  'themeUrl': themeUrl.text.trim(),
                  'isEnabled': isEnabled,
                  'isPaid': isPaid,
                };
                try {
                  final api = context.read<AuthProvider>().api;
                  if (existing == null) {
                    await api.post('/organisations', body);
                  } else {
                    await api.patch('/organisations/${existing['id']}', body);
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
    final isPlatformAdmin = context.watch<AuthProvider>().isSuperAdmin;
    return Column(
      children: [
        Padding(
          padding: const EdgeInsets.all(16),
          child: Row(
            children: [
              if (isPlatformAdmin) ...[
                Expanded(
                  child: DropdownButtonFormField<String>(
                    value: _selectedDistId,
                    decoration: const InputDecoration(
                      labelText: 'Filter by Distributor',
                    ),
                    items: [
                      const DropdownMenuItem(
                          value: null, child: Text('All Distributors')),
                      ..._distributors.map((d) => DropdownMenuItem<String>(
                            value: d['id'],
                            child: Text(d['name']),
                          )),
                    ],
                    onChanged: (v) {
                      _selectedDistId = v;
                      _load();
                    },
                  ),
                ),
                const SizedBox(width: 12),
              ],
              FilledButton.icon(
                onPressed: _distributors.isEmpty ? null : () => _openForm(),
                icon: const Icon(Icons.add),
                label: const Text('Add Organisation'),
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
                    final o = Map<String, dynamic>.from(_items[i]);
                    final devCount = o['devicesCount'] ?? 0;
                    final devLimit = o['deviceLimit'] ?? 100;
                    return Card(
                      margin: const EdgeInsets.only(bottom: 10),
                      child: ListTile(
                        leading: const CircleAvatar(
                          backgroundColor: Color(0xFF0284C7),
                          child:
                              Icon(Icons.corporate_fare, color: Colors.white),
                        ),
                        title: Text(o['name'] ?? '',
                            style:
                                const TextStyle(fontWeight: FontWeight.w600)),
                        subtitle: Text(
                            'Devices: $devCount / $devLimit • Paid: ${o['isPaid'] == true ? 'Yes' : 'No'}'),
                        trailing: Row(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            StatusBadge.enabled(o['isEnabled'] == true),
                            IconButton(
                              icon: const Icon(Icons.edit_outlined),
                              onPressed: () => _openForm(o),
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
