import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../providers/auth_provider.dart';
import '../utils/form_validators.dart';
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
      final auth = context.read<AuthProvider>();
      final api = auth.api;
      final orgs = await api.get('/organisations');
      final q = _selectedOrgId != null ? '?organisationId=$_selectedOrgId' : '';
      final socs = await api.get('/societies$q');
      final distributorId = auth.activePortal == 'distributor'
          ? auth.workspace == null
              ? null
              : auth.workspace!['distributorId']?.toString()
          : null;
      setState(() {
        _orgs = List<dynamic>.from(orgs)
            .where((organisation) =>
                distributorId == null ||
                organisation['distributorId']?.toString() == distributorId)
            .toList();
        _items = List<dynamic>.from(socs);
      });
    } finally {
      setState(() => _loading = false);
    }
  }

  Future<void> _openForm([Map<String, dynamic>? existing]) async {
    final formKey = GlobalKey<FormState>();
    final auth = context.read<AuthProvider>();
    final distributorId = auth.activePortal == 'distributor'
        ? auth.workspace == null
            ? null
            : auth.workspace!['distributorId']?.toString()
        : null;
    final availableOrganisations = _orgs
        .where((organisation) =>
            distributorId == null ||
            organisation['distributorId']?.toString() == distributorId)
        .toList();
    String? orgId = existing?['organisationId'] ??
        _selectedOrgId ??
        (availableOrganisations.isNotEmpty
            ? availableOrganisations.first['id']
            : null);
    final name = TextEditingController(text: existing?['name'] ?? '');
    final address = TextEditingController(text: existing?['address'] ?? '');
    final city = TextEditingController(text: existing?['city'] ?? '');
    final postal = TextEditingController(text: existing?['postalCode'] ?? '');
    final contact =
        TextEditingController(text: existing?['contactNumber'] ?? '');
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
                      decoration: const InputDecoration(
                          labelText: 'Parent Organisation *'),
                      items: availableOrganisations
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
                      decoration:
                          const InputDecoration(labelText: 'Society Name *'),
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
                            controller: city,
                            decoration:
                                const InputDecoration(labelText: 'City'),
                          ),
                        ),
                        const SizedBox(width: 10),
                        Expanded(
                          child: TextFormField(
                            controller: postal,
                            keyboardType: TextInputType.number,
                            decoration:
                                const InputDecoration(labelText: 'Postal Code'),
                            validator: (v) =>
                                AppValidators.pinCode(v, required: false),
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
                            keyboardType: TextInputType.phone,
                            inputFormatters:
                                AppValidators.indianMobileInputFormatters,
                            decoration: const InputDecoration(
                              labelText: 'Contact Number',
                              prefixText: '+91 ',
                            ),
                            validator: (v) =>
                                AppValidators.indianMobile(v, required: false),
                          ),
                        ),
                        const SizedBox(width: 10),
                        Expanded(
                          child: TextFormField(
                            controller: email,
                            keyboardType: TextInputType.emailAddress,
                            decoration: const InputDecoration(
                                labelText: 'Society Email'),
                            validator: (v) =>
                                AppValidators.email(v, required: false),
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
                  decoration: const InputDecoration(
                      labelText: 'Filter by Organisation'),
                  items: [
                    const DropdownMenuItem(
                        value: null, child: Text('All Organisations')),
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
                        onTap: () => _openSocietyDetails(s),
                        leading: const CircleAvatar(
                          backgroundColor: Color(0xFF0D9488),
                          child: Icon(Icons.location_city, color: Colors.white),
                        ),
                        title: Text(s['name'] ?? '',
                            style:
                                const TextStyle(fontWeight: FontWeight.w600)),
                        subtitle: Text(
                            'Code: ${s['societyCode'] ?? '-'} • ${s['city'] ?? '-'} • Towers: ${s['towersCount'] ?? 0} • Devices: ${s['devicesCount'] ?? 0}'),
                        trailing: Row(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            StatusBadge.enabled(s['isEnabled'] == true),
                            const SizedBox(width: 8),
                            FilledButton.tonalIcon(
                              onPressed: () => _openAppointHeadDialog(s),
                              icon:
                                  const Icon(Icons.person_add_alt_1, size: 15),
                              label: const Text('Appoint Head'),
                            ),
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

  void _openSocietyDetails(Map<String, dynamic> s) {
    showDialog(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text(s['name'] ?? 'Society Details'),
        content: SizedBox(
          width: 440,
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text('Joining Code: ${s['societyCode'] ?? '-'}',
                  style: const TextStyle(fontWeight: FontWeight.bold)),
              Text('City: ${s['city'] ?? '-'}'),
              Text('Towers: ${s['towersCount'] ?? 0}'),
              Text('Devices: ${s['devicesCount'] ?? 0}'),
            ],
          ),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx),
            child: const Text('Close'),
          ),
          FilledButton.icon(
            style: FilledButton.styleFrom(
                backgroundColor: const Color(0xFF0D9488)),
            onPressed: () {
              Navigator.pop(ctx);
              _openAppointHeadDialog(s);
            },
            icon: const Icon(Icons.person_add_alt_1, size: 16),
            label: const Text('Appoint Society Head'),
          ),
        ],
      ),
    );
  }

  void _openAppointHeadDialog(Map<String, dynamic> s) {
    final nameCtrl = TextEditingController();
    final emailCtrl = TextEditingController();
    final mobileCtrl = TextEditingController();
    bool sending = false;

    showDialog(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setDlg) => AlertDialog(
          title: const Text('Appoint Society Head'),
          content: SizedBox(
            width: 440,
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text('Assigned Society: ${s['name']}',
                    style: const TextStyle(fontWeight: FontWeight.w600)),
                const Text('Assigned Role: Society Head',
                    style: TextStyle(color: Color(0xFF0D9488))),
                const SizedBox(height: 14),
                TextField(
                  controller: nameCtrl,
                  decoration: const InputDecoration(
                    labelText: 'Full Name *',
                    border: OutlineInputBorder(),
                  ),
                ),
                const SizedBox(height: 10),
                TextField(
                  controller: emailCtrl,
                  decoration: const InputDecoration(
                    labelText: 'Personal Login Email *',
                    border: OutlineInputBorder(),
                  ),
                ),
                const SizedBox(height: 10),
                TextField(
                  controller: mobileCtrl,
                  decoration: const InputDecoration(
                    labelText: 'Mobile Number',
                    border: OutlineInputBorder(),
                  ),
                ),
              ],
            ),
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(ctx),
              child: const Text('Cancel'),
            ),
            FilledButton(
              style: FilledButton.styleFrom(
                  backgroundColor: const Color(0xFF0D9488)),
              onPressed: sending
                  ? null
                  : () async {
                      setDlg(() => sending = true);
                      try {
                        final res = await context
                            .read<AuthProvider>()
                            .api
                            .post('/societies/${s['id']}/appoint-head', {
                          'fullName': nameCtrl.text.trim(),
                          'email': emailCtrl.text.trim(),
                          'mobile': mobileCtrl.text.trim(),
                        });
                        if (ctx.mounted) Navigator.pop(ctx);
                        if (mounted) {
                          ScaffoldMessenger.of(context).showSnackBar(
                            SnackBar(
                              content: Text(
                                'Invitation sent (${(res as Map)['invitationStatus']}). Check Mailpit at http://127.0.0.1:8025',
                              ),
                            ),
                          );
                        }
                      } catch (e) {
                        setDlg(() => sending = false);
                        if (ctx.mounted) {
                          ScaffoldMessenger.of(ctx).showSnackBar(
                            SnackBar(
                                content: Text('Failed: $e'),
                                backgroundColor: Colors.red),
                          );
                        }
                      }
                    },
              child: Text(sending ? 'Sending...' : 'Send Invitation'),
            ),
          ],
        ),
      ),
    );
  }
}
