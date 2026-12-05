import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../providers/auth_provider.dart';
import '../widgets/status_badge.dart';

class DevicesScreen extends StatefulWidget {
  const DevicesScreen({super.key});

  @override
  State<DevicesScreen> createState() => _DevicesScreenState();
}

class _DevicesScreenState extends State<DevicesScreen> {
  List<dynamic> _items = [];
  List<dynamic> _towers = [];
  bool _loading = true;
  String? _selectedTowerId;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() => _loading = true);
    try {
      final api = context.read<AuthProvider>().api;
      final towers = await api.get('/towers');
      final q = _selectedTowerId != null ? '?towerId=$_selectedTowerId' : '';
      final devs = await api.get('/devices$q');
      setState(() {
        _towers = List<dynamic>.from(towers);
        _items = List<dynamic>.from(devs);
      });
    } finally {
      setState(() => _loading = false);
    }
  }

  Future<void> _openDetails(String deviceId) async {
    final d = await context.read<AuthProvider>().api.get('/devices/$deviceId');
    if (!mounted) return;
    await showDialog(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text(d['name'] ?? 'Device Details'),
        content: SizedBox(
          width: 460,
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              _detailRow('Device ID', d['id']),
              _detailRow('Distributor', d['distributorName']),
              _detailRow('Organisation', d['organisationName']),
              _detailRow('Society', d['societyName']),
              _detailRow('Tower', d['towerName']),
              const Divider(),
              _detailRow('MAC Address', d['macAddress'] ?? d['masterAddress']),
              _detailRow('Slave Address', d['slaveAddress']),
              _detailRow('Fetching Interval',
                  '${d['fetchingInterval']} ${d['fetchingIntervalUnit']}'),
              _detailRow('Data Address', d['dataAddress']),
              _detailRow('Register Count', '${d['registerCount']}'),
              const Divider(),
              _detailRow('Configuration Status', d['configStatus']),
              _detailRow('Connection Status', d['connectionStatus']),
              _detailRow('Created By', d['createdBy']),
            ],
          ),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx),
            child: const Text('Close'),
          ),
        ],
      ),
    );
  }

  Widget _detailRow(String label, dynamic value) {
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 3),
      child: Row(
        mainAxisAlignment: MainAxisAlignment.spaceBetween,
        children: [
          Text(label, style: const TextStyle(fontWeight: FontWeight.w600)),
          Flexible(child: Text('${value ?? '-'}', overflow: TextOverflow.ellipsis)),
        ],
      ),
    );
  }

  Future<void> _openForm([Map<String, dynamic>? existing]) async {
    final formKey = GlobalKey<FormState>();
    String? towerId = existing?['towerId'] ??
        _selectedTowerId ??
        (_towers.isNotEmpty ? _towers.first['id'] : null);
    final name = TextEditingController(text: existing?['name'] ?? '');
    final deviceType = TextEditingController(text: existing?['deviceType'] ?? '');
    final masterAddr = TextEditingController(
        text: existing?['macAddress'] ?? existing?['masterAddress'] ?? '');
    final slaveAddr = TextEditingController(text: existing?['slaveAddress'] ?? '');
    final interval = TextEditingController(
        text: (existing?['fetchingInterval'] ?? 30).toString());
    String intervalUnit = existing?['fetchingIntervalUnit'] ?? 'seconds';
    final dataAddr = TextEditingController(text: existing?['dataAddress'] ?? '');
    final regCount =
        TextEditingController(text: (existing?['registerCount'] ?? 2).toString());
    final desc = TextEditingController(text: existing?['description'] ?? '');
    bool isEnabled = existing?['isEnabled'] ?? true;

    await showDialog(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setDlgState) => AlertDialog(
          title: Text(existing == null ? 'Add Device' : 'Edit Device Configuration'),
          content: SizedBox(
            width: 500,
            child: SingleChildScrollView(
              child: Form(
                key: formKey,
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    DropdownButtonFormField<String>(
                      value: towerId,
                      decoration: const InputDecoration(labelText: 'Parent Tower *'),
                      items: _towers
                          .map((t) => DropdownMenuItem<String>(
                                value: t['id'],
                                child: Text(t['name']),
                              ))
                          .toList(),
                      onChanged: (v) => setDlgState(() => towerId = v),
                      validator: (v) => v == null ? 'Required' : null,
                    ),
                    const SizedBox(height: 10),
                    TextFormField(
                      controller: name,
                      decoration: const InputDecoration(
                        labelText: '1. Device Name *',
                        helperText: 'Human-readable name of the device',
                      ),
                      validator: (v) => (v == null || v.isEmpty) ? 'Required' : null,
                    ),
                    const SizedBox(height: 10),
                    TextFormField(
                      controller: masterAddr,
                      decoration: const InputDecoration(
                        labelText: '2. MAC Address * (AA:BB:CC:DD:EE:FF)',
                        helperText: 'Identifier or address of the master controller',
                      ),
                      validator: (v) => (v == null || v.isEmpty) ? 'Required' : null,
                    ),
                    const SizedBox(height: 10),
                    TextFormField(
                      controller: slaveAddr,
                      decoration: const InputDecoration(
                        labelText: '3. Slave Address *',
                        helperText: 'Address of the slave controller',
                      ),
                      validator: (v) => (v == null || v.isEmpty) ? 'Required' : null,
                    ),
                    const SizedBox(height: 10),
                    Row(
                      children: [
                        Expanded(
                          child: TextFormField(
                            controller: interval,
                            keyboardType: TextInputType.number,
                            decoration: const InputDecoration(
                              labelText: '4. Fetching Interval *',
                              helperText: 'Polling frequency',
                            ),
                            validator: (v) => (int.tryParse(v ?? '') ?? 0) <= 0
                                ? 'Must be > 0'
                                : null,
                          ),
                        ),
                        const SizedBox(width: 10),
                        Expanded(
                          child: DropdownButtonFormField<String>(
                            value: intervalUnit,
                            decoration: const InputDecoration(labelText: 'Unit'),
                            items: const [
                              DropdownMenuItem(value: 'seconds', child: Text('Seconds')),
                              DropdownMenuItem(
                                  value: 'milliseconds', child: Text('Milliseconds')),
                            ],
                            onChanged: (v) =>
                                setDlgState(() => intervalUnit = v ?? 'seconds'),
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 10),
                    Row(
                      children: [
                        Expanded(
                          child: TextFormField(
                            controller: dataAddr,
                            decoration: const InputDecoration(
                              labelText: '5. Data Address *',
                              helperText: 'Starting register address',
                            ),
                            validator: (v) =>
                                (v == null || v.isEmpty) ? 'Required' : null,
                          ),
                        ),
                        const SizedBox(width: 10),
                        Expanded(
                          child: TextFormField(
                            controller: regCount,
                            keyboardType: TextInputType.number,
                            decoration: const InputDecoration(
                              labelText: '6. Register Count *',
                              helperText: 'Consecutive registers',
                            ),
                            validator: (v) => (int.tryParse(v ?? '') ?? 0) <= 0
                                ? 'Must be > 0'
                                : null,
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 10),
                    TextFormField(
                      controller: deviceType,
                      decoration: const InputDecoration(labelText: 'Device Type'),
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
                  'towerId': towerId,
                  'name': name.text.trim(),
                  'deviceType': deviceType.text.trim(),
                  'macAddress': masterAddr.text.trim(),
                  'slaveAddress': slaveAddr.text.trim(),
                  'fetchingInterval': int.parse(interval.text.trim()),
                  'fetchingIntervalUnit': intervalUnit,
                  'dataAddress': dataAddr.text.trim(),
                  'registerCount': int.parse(regCount.text.trim()),
                  'description': desc.text.trim(),
                  'isEnabled': isEnabled,
                };
                try {
                  final api = context.read<AuthProvider>().api;
                  if (existing == null) {
                    await api.post('/devices', body);
                  } else {
                    await api.patch('/devices/${existing['id']}', body);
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
                  value: _selectedTowerId,
                  decoration: const InputDecoration(labelText: 'Filter by Tower'),
                  items: [
                    const DropdownMenuItem(value: null, child: Text('All Towers')),
                    ..._towers.map((t) => DropdownMenuItem<String>(
                          value: t['id'],
                          child: Text(t['name']),
                        )),
                  ],
                  onChanged: (v) {
                    _selectedTowerId = v;
                    _load();
                  },
                ),
              ),
              const SizedBox(width: 12),
              FilledButton.icon(
                onPressed: _towers.isEmpty ? null : () => _openForm(),
                icon: const Icon(Icons.add),
                label: const Text('Add Device'),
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
                    final d = Map<String, dynamic>.from(_items[i]);
                    return Card(
                      margin: const EdgeInsets.only(bottom: 10),
                      child: ListTile(
                        onTap: () => _openDetails(d['id']),
                        leading: const CircleAvatar(
                          backgroundColor: Color(0xFFD97706),
                          child: Icon(Icons.sensors, color: Colors.white),
                        ),
                        title: Text(d['name'] ?? '',
                            style: const TextStyle(fontWeight: FontWeight.w600)),
                        subtitle: Text(
                            'MAC: ${d['macAddress'] ?? d['masterAddress']} • Slave: ${d['slaveAddress']} • Addr: ${d['dataAddress']} (${d['registerCount']} regs)'),
                        trailing: Row(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            StatusBadge.connection(
                                d['connectionStatus'] ?? 'Not Connected'),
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
