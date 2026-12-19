import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'package:saark_bms_frontend/features/auth/state/auth_provider.dart';
import 'package:saark_bms_frontend/app/branding/branding_provider.dart';
import 'package:saark_bms_frontend/app/branding/workspace_brand.dart';
import 'package:saark_bms_frontend/shared/ui/status_badge.dart';

class ResidentialDashboardScreen extends StatefulWidget {
  const ResidentialDashboardScreen({super.key});

  @override
  State<ResidentialDashboardScreen> createState() =>
      _ResidentialDashboardScreenState();
}

class _ResidentialDashboardScreenState
    extends State<ResidentialDashboardScreen> {
  int _tab = 0; // 0: Home, 1: Equipment, 2: Complaints, 3: Profile
  bool _loading = true;
  List<dynamic> _devices = [];
  List<dynamic> _complaints = [];

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() => _loading = true);
    final api = context.read<AuthProvider>().api;
    try {
      final results = await Future.wait([
        api.get('/devices'),
        api.get('/complaints'),
      ]);
      if (!mounted) return;
      setState(() {
        _devices = results[0] as List<dynamic>;
        _complaints = results[1] as List<dynamic>;
        _loading = false;
      });
    } catch (_) {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _submitComplaint() async {
    final catCtrl = TextEditingController(text: 'Water Supply');
    final descCtrl = TextEditingController();
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Raise Complaint'),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            TextField(
                controller: catCtrl,
                decoration: const InputDecoration(labelText: 'Category')),
            const SizedBox(height: 10),
            TextField(
                controller: descCtrl,
                decoration: const InputDecoration(labelText: 'Description'),
                maxLines: 3),
          ],
        ),
        actions: [
          TextButton(
              onPressed: () => Navigator.pop(ctx, false),
              child: const Text('Cancel')),
          FilledButton(
              onPressed: () => Navigator.pop(ctx, true),
              child: const Text('Submit')),
        ],
      ),
    );
    if (ok != true || !mounted) return;
    await context.read<AuthProvider>().api.post('/complaints', {
      'category': catCtrl.text.trim(),
      'description': descCtrl.text.trim(),
      'priority': 'Normal',
    });
    _load();
  }

  @override
  Widget build(BuildContext context) {
    final auth = context.watch<AuthProvider>();
    final navy = context.watch<BrandingProvider>().primaryColor ?? const Color(0xFF0D2432);
    const teal = Color(0xFF0D9488);
    final name = auth.user?['fullName'] ?? auth.user?['username'] ?? 'Resident';

    return Scaffold(
      backgroundColor: const Color(0xFFEFF3F7),
      appBar: AppBar(
        backgroundColor: navy,
        foregroundColor: Colors.white,
        title: const Row(children: [Flexible(child: WorkspaceBrand()), SizedBox(width: 10), Text('• Resident Portal')]),
        actions: [
          IconButton(icon: const Icon(Icons.refresh), onPressed: _load),
          IconButton(icon: const Icon(Icons.logout), onPressed: auth.logout),
        ],
      ),
      body: _loading
          ? const Center(child: CircularProgressIndicator())
          : IndexedStack(
              index: _tab,
              children: [
                SingleChildScrollView(
                  padding: const EdgeInsets.all(20),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text('Welcome, $name',
                          style: TextStyle(
                              fontSize: 22,
                              fontWeight: FontWeight.bold,
                              color: navy)),
                      const SizedBox(height: 16),
                      Wrap(
                        spacing: 12,
                        runSpacing: 12,
                        children: [
                          _tile('Water Usage', 'Awaiting data',
                              Icons.water_drop_outlined, teal),
                          _tile('Electricity', 'Awaiting data',
                              Icons.bolt_outlined, Colors.orange),
                          _tile('My Equipment', '${_devices.length}',
                              Icons.sensors, teal),
                          _tile('Active Complaints', '${_complaints.length}',
                              Icons.report_problem_outlined, Colors.redAccent),
                        ],
                      ),
                    ],
                  ),
                ),
                ListView.builder(
                  padding: const EdgeInsets.all(20),
                  itemCount: _devices.length,
                  itemBuilder: (_, i) {
                    final d = _devices[i];
                    return Card(
                      child: ListTile(
                        leading: const Icon(Icons.sensors, color: teal),
                        title: Text(d['name'] ?? ''),
                        subtitle: Text(
                            'Status: ${d['connectionStatus'] ?? 'Not Connected'}'),
                      ),
                    );
                  },
                ),
                Column(
                  children: [
                    Padding(
                      padding: const EdgeInsets.all(16),
                      child: Row(
                        children: [
                          const Text('My Complaints',
                              style: TextStyle(
                                  fontSize: 18, fontWeight: FontWeight.bold)),
                          const Spacer(),
                          FilledButton.icon(
                            style: FilledButton.styleFrom(backgroundColor: teal),
                            onPressed: _submitComplaint,
                            icon: const Icon(Icons.add),
                            label: const Text('Raise Complaint'),
                          ),
                        ],
                      ),
                    ),
                    Expanded(
                      child: ListView.builder(
                        padding: const EdgeInsets.symmetric(horizontal: 16),
                        itemCount: _complaints.length,
                        itemBuilder: (_, i) {
                          final c = _complaints[i];
                          return Card(
                            child: ListTile(
                              title: Text(c['category'] ?? ''),
                              subtitle: Text(c['description'] ?? ''),
                              trailing: StatusBadge(
                                label: c['status'] ?? 'Submitted',
                                color: c['status'] == 'Resolved'
                                    ? Colors.green
                                    : Colors.orange,
                              ),
                            ),
                          );
                        },
                      ),
                    ),
                  ],
                ),
                Padding(
                  padding: const EdgeInsets.all(24),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text('Name: $name',
                          style: const TextStyle(fontSize: 16)),
                      Text('Email: ${auth.user?['email'] ?? '-'}'),
                      const SizedBox(height: 16),
                      FilledButton(
                          onPressed: auth.logout, child: const Text('Logout')),
                    ],
                  ),
                ),
              ],
            ),
      bottomNavigationBar: NavigationBar(
        selectedIndex: _tab,
        onDestinationSelected: (i) => setState(() => _tab = i),
        destinations: const [
          NavigationDestination(icon: Icon(Icons.home_outlined), label: 'Home'),
          NavigationDestination(icon: Icon(Icons.sensors), label: 'Equipment'),
          NavigationDestination(
              icon: Icon(Icons.report_problem_outlined), label: 'Complaints'),
          NavigationDestination(
              icon: Icon(Icons.person_outline), label: 'Profile'),
        ],
      ),
    );
  }

  Widget _tile(String label, String val, IconData icon, Color color) {
    return Container(
      width: 180,
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(12),
        border: Border.all(color: const Color(0xFFE2E8F0)),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Icon(icon, color: color),
          const SizedBox(height: 8),
          Text(val,
              style:
                  const TextStyle(fontSize: 18, fontWeight: FontWeight.bold)),
          Text(label,
              style: const TextStyle(fontSize: 12, color: Color(0xFF64748B))),
        ],
      ),
    );
  }
}
