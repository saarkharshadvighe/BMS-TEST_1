import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../providers/auth_provider.dart';

class OrganisationDashboardScreen extends StatefulWidget {
  final void Function(String tabKey) onNavigateTab;
  const OrganisationDashboardScreen({super.key, required this.onNavigateTab});

  @override
  State<OrganisationDashboardScreen> createState() =>
      _OrganisationDashboardScreenState();
}

class _OrganisationDashboardScreenState
    extends State<OrganisationDashboardScreen> {
  bool _loading = true;
  int _builders = 0;
  int _projects = 0;
  int _societies = 0;
  int _towers = 0;
  int _residents = 0;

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
        api.get('/builders'),
        api.get('/projects'),
        api.get('/societies'),
        api.get('/towers'),
        api.get('/users'),
      ]);
      if (!mounted) return;
      setState(() {
        _builders = (results[0] as List).length;
        _projects = (results[1] as List).length;
        _societies = (results[2] as List).length;
        _towers = (results[3] as List).length;
        _residents = (results[4] as List).length;
        _loading = false;
      });
    } catch (_) {
      if (mounted) setState(() => _loading = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final auth = context.watch<AuthProvider>();
    const teal = Color(0xFF0D9488);
    const navy = Color(0xFF0D2432);
    const quickBg = Color(0xFF103C46);
    final name =
        auth.user?['fullName'] ?? auth.user?['username'] ?? 'Organisation';

    if (_loading) return const Center(child: CircularProgressIndicator());

    return Container(
      color: const Color(0xFFEFF3F7),
      child: SingleChildScrollView(
        padding: const EdgeInsets.all(24),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text('Welcome, $name',
                          style: const TextStyle(
                              fontSize: 21,
                              fontWeight: FontWeight.bold,
                              color: navy)),
                      const Text('Organisation control centre',
                          style: TextStyle(
                              fontSize: 13, color: Color(0xFF64748B))),
                    ],
                  ),
                ),
                OutlinedButton.icon(
                  onPressed: _load,
                  icon: const Icon(Icons.refresh, size: 16),
                  label: const Text('Refresh'),
                ),
              ],
            ),
            const SizedBox(height: 16),
            GridView.count(
              crossAxisCount: MediaQuery.of(context).size.width > 1050 ? 6 : 3,
              shrinkWrap: true,
              physics: const NeverScrollableScrollPhysics(),
              crossAxisSpacing: 12,
              mainAxisSpacing: 12,
              mainAxisExtent: 96,
              children: [
                _card('Sub-organisations', '0 / 10', Icons.corporate_fare, teal),
                _card('Builders', '$_builders', Icons.engineering_outlined, teal),
                _card('Projects', '$_projects', Icons.folder_outlined, teal),
                _card('Societies', '$_societies', Icons.location_city, teal),
                _card('Towers', '$_towers', Icons.apartment, teal),
                _card('Residents', '$_residents', Icons.people_outline, teal),
              ],
            ),
            const SizedBox(height: 16),
            Container(
              width: double.infinity,
              padding: const EdgeInsets.all(18),
              decoration: BoxDecoration(
                color: quickBg,
                borderRadius: BorderRadius.circular(12),
              ),
              child: Wrap(
                spacing: 12,
                runSpacing: 10,
                children: [
                  FilledButton.icon(
                    style: FilledButton.styleFrom(backgroundColor: teal),
                    onPressed: () => widget.onNavigateTab('builders'),
                    icon: const Icon(Icons.engineering_outlined, size: 16),
                    label: const Text('Add builder'),
                  ),
                  FilledButton.icon(
                    style: FilledButton.styleFrom(backgroundColor: teal),
                    onPressed: () => widget.onNavigateTab('properties'),
                    icon: const Icon(Icons.location_city, size: 16),
                    label: const Text('Add society'),
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _card(String label, String value, IconData icon, Color color) {
    return Container(
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(10),
        border: Border.all(color: const Color(0xFFE2E8F0)),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        mainAxisAlignment: MainAxisAlignment.spaceBetween,
        children: [
          Icon(icon, color: color, size: 18),
          Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(value,
                  style: const TextStyle(
                      fontSize: 19,
                      fontWeight: FontWeight.bold,
                      color: Color(0xFF0D2432))),
              Text(label,
                  style:
                      const TextStyle(fontSize: 11, color: Color(0xFF64748B))),
            ],
          ),
        ],
      ),
    );
  }
}
