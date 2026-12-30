import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../providers/auth_provider.dart';
import '../utils/form_validators.dart';
import '../widgets/status_badge.dart';
import 'devices_screen.dart';
import 'tank_analytics_screen.dart';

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
    const navy = Color(0xFF0D2432);
    const teal = Color(0xFF0D9488);
    final name = auth.user?['fullName'] ?? auth.user?['username'] ?? 'Resident';

    final societyName = _devices.isNotEmpty
        ? (_devices.first['societyName']?.toString() ?? 'Your Society')
        : 'Your Society';
    final towerGroups = <String, List<dynamic>>{};
    for (final d in _devices) {
      final tName = d['towerName']?.toString() ?? 'Tower';
      towerGroups.putIfAbsent(tName, () => []).add(d);
    }
    final towerNames = towerGroups.keys.toList()..sort();
    final onlineCount = _devices.length;

    return Scaffold(
      backgroundColor: const Color(0xFFF3F6F9),
      appBar: AppBar(
        backgroundColor: navy,
        foregroundColor: Colors.white,
        title: const Row(
          children: [
            Icon(Icons.apartment_rounded, color: Color(0xFF5EEAD4)),
            SizedBox(width: 8),
            Expanded(
              child: Text(
                'SAARK BMS • Resident Portal',
                overflow: TextOverflow.ellipsis,
                style: TextStyle(fontSize: 17, fontWeight: FontWeight.bold),
              ),
            ),
          ],
        ),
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
                  padding: const EdgeInsets.all(16),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Container(
                        width: double.infinity,
                        padding: const EdgeInsets.all(20),
                        decoration: BoxDecoration(
                          borderRadius: BorderRadius.circular(18),
                          gradient: const LinearGradient(
                            colors: [Color(0xFF0D2432), Color(0xFF134E5E)],
                            begin: Alignment.topLeft,
                            end: Alignment.bottomRight,
                          ),
                        ),
                        child: Row(
                          children: [
                            Expanded(
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Text(
                                    societyName,
                                    style: const TextStyle(
                                      color: Colors.white,
                                      fontSize: 22,
                                      fontWeight: FontWeight.bold,
                                    ),
                                  ),
                                  const SizedBox(height: 4),
                                  Text(
                                    'Welcome, $name',
                                    style: const TextStyle(
                                      color: Color(0xFFBDE1DE),
                                      fontSize: 13,
                                    ),
                                  ),
                                ],
                              ),
                            ),
                            Container(
                              padding: const EdgeInsets.all(12),
                              decoration: BoxDecoration(
                                color: Colors.white.withValues(alpha: 0.12),
                                borderRadius: BorderRadius.circular(14),
                              ),
                              child: const Icon(
                                Icons.location_city_rounded,
                                color: Color(0xFF5EEAD4),
                                size: 30,
                              ),
                            ),
                          ],
                        ),
                      ),
                      const SizedBox(height: 16),
                      Row(
                        children: [
                          Expanded(
                            child: _tile('Towers', '${towerNames.length}',
                                Icons.apartment_rounded, teal),
                          ),
                          const SizedBox(width: 12),
                          Expanded(
                            child: _tile('Controllers', '${_devices.length}',
                                Icons.memory_rounded, teal),
                          ),
                        ],
                      ),
                      const SizedBox(height: 12),
                      Row(
                        children: [
                          Expanded(
                            child: _tile(
                              'Connected',
                              '$onlineCount / ${_devices.length}',
                              Icons.wifi_rounded,
                              onlineCount > 0 ? Colors.green : Colors.orange,
                            ),
                          ),
                          const SizedBox(width: 12),
                          Expanded(
                            child: _tile(
                              'Complaints',
                              '${_complaints.length}',
                              Icons.report_problem_outlined,
                              Colors.redAccent,
                            ),
                          ),
                        ],
                      ),
                      const SizedBox(height: 20),
                      Row(
                        mainAxisAlignment: MainAxisAlignment.spaceBetween,
                        children: [
                          const Text(
                            'Tower Overview',
                            style: TextStyle(
                              fontSize: 17,
                              fontWeight: FontWeight.bold,
                              color: navy,
                            ),
                          ),
                          TextButton(
                            onPressed: () => setState(() => _tab = 1),
                            child: const Text('View All >'),
                          ),
                        ],
                      ),
                      const SizedBox(height: 8),
                      ...towerNames.take(5).map((tName) {
                        final devs = towerGroups[tName]!;
                        final connCount = devs.length;
                        return Card(
                          margin: const EdgeInsets.only(bottom: 10),
                          shape: RoundedRectangleBorder(
                            borderRadius: BorderRadius.circular(14),
                            side: const BorderSide(color: Color(0xFFE2E8F0)),
                          ),
                          child: ListTile(
                            onTap: () => setState(() => _tab = 1),
                            leading: Container(
                              padding: const EdgeInsets.all(10),
                              decoration: BoxDecoration(
                                color: (connCount > 0
                                        ? Colors.teal
                                        : Colors.redAccent)
                                    .withValues(alpha: 0.12),
                                borderRadius: BorderRadius.circular(10),
                              ),
                              child: Icon(
                                Icons.apartment,
                                color:
                                    connCount > 0 ? teal : Colors.redAccent,
                              ),
                            ),
                            title: Text(
                              tName,
                              style:
                                  const TextStyle(fontWeight: FontWeight.bold),
                            ),
                            subtitle: Text(
                              '${devs.length} Controller(s) • $connCount Connected',
                              style: const TextStyle(fontSize: 12),
                            ),
                            trailing: const Icon(Icons.chevron_right),
                          ),
                        );
                      }),
                    ],
                  ),
                ),
                const DevicesScreen(readOnlyResidentMode: true),
                const TankAnalyticsScreen(residentMode: true),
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
                SingleChildScrollView(
                  padding: const EdgeInsets.all(20),
                  child: Card(
                    elevation: 0,
                    shape: RoundedRectangleBorder(
                      borderRadius: BorderRadius.circular(14),
                      side: const BorderSide(color: Color(0xFFE2E8F0)),
                    ),
                    child: Padding(
                      padding: const EdgeInsets.all(20),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Row(
                            children: [
                              const CircleAvatar(
                                radius: 24,
                                backgroundColor: Color(0xFF0D2432),
                                child: Icon(Icons.person,
                                    color: Color(0xFF5EEAD4)),
                              ),
                              const SizedBox(width: 12),
                              Expanded(
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Text(
                                      name,
                                      style: const TextStyle(
                                          fontSize: 18,
                                          fontWeight: FontWeight.bold),
                                    ),
                                    Text(
                                      '${auth.user?['email'] ?? '-'}',
                                      style: TextStyle(
                                          fontSize: 13,
                                          color: Colors.grey.shade600),
                                    ),
                                  ],
                                ),
                              ),
                            ],
                          ),
                          const Divider(height: 24),
                          ListTile(
                            contentPadding: EdgeInsets.zero,
                            leading: const Icon(Icons.phone_outlined),
                            title: const Text('Mobile Number',
                                style: TextStyle(fontSize: 12)),
                            subtitle: Text(
                              (auth.user?['contactNumber'] ?? '')
                                      .toString()
                                      .trim()
                                      .isNotEmpty
                                  ? '${auth.user?['contactNumber']}'
                                  : 'Not set',
                              style: const TextStyle(
                                  fontSize: 15, fontWeight: FontWeight.w600),
                            ),
                          ),
                          const SizedBox(height: 12),
                          Wrap(
                            spacing: 10,
                            runSpacing: 10,
                            children: [
                              FilledButton.icon(
                                style: FilledButton.styleFrom(
                                    backgroundColor: teal),
                                onPressed: _editProfileDialog,
                                icon: const Icon(Icons.edit_outlined, size: 18),
                                label: const Text('Edit Profile'),
                              ),
                              OutlinedButton.icon(
                                onPressed: auth.logout,
                                icon: const Icon(Icons.logout, size: 18),
                                label: const Text('Logout'),
                              ),
                            ],
                          ),
                        ],
                      ),
                    ),
                  ),
                ),
              ],
            ),
      bottomNavigationBar: NavigationBar(
        selectedIndex: _tab,
        onDestinationSelected: (i) => setState(() => _tab = i),
        destinations: const [
          NavigationDestination(icon: Icon(Icons.home_outlined), label: 'Home'),
          NavigationDestination(
              icon: Icon(Icons.water_drop_outlined), label: 'Towers & Tanks'),
          NavigationDestination(
              icon: Icon(Icons.analytics_outlined), label: 'Tank Graphs'),
          NavigationDestination(
              icon: Icon(Icons.report_problem_outlined), label: 'Complaints'),
          NavigationDestination(
              icon: Icon(Icons.person_outline), label: 'Profile'),
        ],
      ),
    );
  }

  Future<void> _editProfileDialog() async {
    final auth = context.read<AuthProvider>();
    final nameCtrl = TextEditingController(
      text: (auth.user?['fullName'] ?? '').toString(),
    );
    final phoneCtrl = TextEditingController(
      text: (auth.user?['contactNumber'] ?? '').toString(),
    );
    final formKey = GlobalKey<FormState>();
    bool saving = false;
    String? err;

    await showDialog(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (dCtx, setDlg) => AlertDialog(
          title: const Text('Edit Profile'),
          content: SizedBox(
            width: 360,
            child: Form(
              key: formKey,
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  TextFormField(
                    controller: nameCtrl,
                    decoration: const InputDecoration(
                      labelText: 'Full Name',
                      border: OutlineInputBorder(),
                    ),
                    validator: (v) =>
                        AppValidators.personName(v, label: 'Full name'),
                  ),
                  const SizedBox(height: 12),
                  TextFormField(
                    controller: phoneCtrl,
                    keyboardType: TextInputType.phone,
                    decoration: const InputDecoration(
                      labelText: 'Mobile Number (10 digits)',
                      hintText: 'e.g. 9876543210',
                      border: OutlineInputBorder(),
                    ),
                    validator: (v) {
                      final trimmed = (v ?? '').trim();
                      if (trimmed.isEmpty) return null;
                      return AppValidators.indianMobile(trimmed);
                    },
                  ),
                  if (err != null) ...[
                    const SizedBox(height: 10),
                    Text(err!, style: const TextStyle(color: Colors.red, fontSize: 12)),
                  ],
                ],
              ),
            ),
          ),
          actions: [
            TextButton(
              onPressed: saving ? null : () => Navigator.pop(ctx),
              child: const Text('Cancel'),
            ),
            FilledButton(
              onPressed: saving
                  ? null
                  : () async {
                      if (!formKey.currentState!.validate()) return;
                      setDlg(() {
                        saving = true;
                        err = null;
                      });
                      try {
                        final cleanName = nameCtrl.text.trim();
                        final rawPhone = phoneCtrl.text.trim();
                        final cleanPhone = rawPhone.isEmpty
                            ? null
                            : (AppValidators.normalizeIndianMobile(rawPhone) ??
                                rawPhone);
                        await auth.api.patch('/users/me', {
                          'fullName': cleanName,
                          if (cleanPhone != null) 'contactNumber': cleanPhone,
                        });
                        auth.updateLocalUserProfile(
                          fullName: cleanName,
                          contactNumber: cleanPhone,
                        );
                        if (ctx.mounted) Navigator.pop(ctx);
                        if (mounted) {
                          ScaffoldMessenger.of(context).showSnackBar(
                            const SnackBar(
                              content: Text('Profile updated successfully'),
                            ),
                          );
                        }
                      } catch (e) {
                        setDlg(() {
                          saving = false;
                          err = ApiErrorMapper.format(e);
                        });
                      }
                    },
              child: Text(saving ? 'Saving...' : 'Save'),
            ),
          ],
        ),
      ),
    );
    nameCtrl.dispose();
    phoneCtrl.dispose();
  }

  Widget _tile(String label, String val, IconData icon, Color color) {
    return Container(
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(14),
        border: Border.all(color: const Color(0xFFE2E8F0)),
      ),
      child: Row(
        children: [
          Container(
            padding: const EdgeInsets.all(8),
            decoration: BoxDecoration(
              color: color.withValues(alpha: 0.12),
              borderRadius: BorderRadius.circular(10),
            ),
            child: Icon(icon, color: color, size: 20),
          ),
          const SizedBox(width: 10),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(val,
                    style: const TextStyle(
                        fontSize: 16, fontWeight: FontWeight.bold)),
                Text(label,
                    overflow: TextOverflow.ellipsis,
                    style: const TextStyle(
                        fontSize: 11, color: Color(0xFF64748B))),
              ],
            ),
          ),
        ],
      ),
    );
  }
}
