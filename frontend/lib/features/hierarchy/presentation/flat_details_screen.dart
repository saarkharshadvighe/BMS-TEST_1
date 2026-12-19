import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'package:saark_bms_frontend/features/auth/state/auth_provider.dart';

class FlatDetailsScreen extends StatefulWidget {
  final Map<String, dynamic> flat;
  const FlatDetailsScreen({super.key, required this.flat});
  @override
  State<FlatDetailsScreen> createState() => _FlatDetailsScreenState();
}

class _FlatDetailsScreenState extends State<FlatDetailsScreen> {
  Map<String, dynamic>? _details;
  bool _loading = true;
  @override
  void initState() { super.initState(); _load(); }
  Future<void> _load() async {
    try {
      final data = await context.read<AuthProvider>().api.get('/flats/${widget.flat['id']}');
      if (mounted) setState(() { _details = Map<String, dynamic>.from(data as Map); _loading = false; });
    } catch (_) { if (mounted) setState(() => _loading = false); }
  }
  @override
  Widget build(BuildContext context) {
    final d = _details ?? widget.flat;
    final residents = (d['residents'] as List<dynamic>?) ?? const [];
    final devices = (d['devices'] as List<dynamic>?) ?? const [];
    return Scaffold(appBar: AppBar(title: Text('Flat ${d['flatNumber'] ?? ''}')), body: _loading ? const Center(child: CircularProgressIndicator()) : ListView(padding: const EdgeInsets.all(24), children: [Text('Flat ${d['flatNumber'] ?? '-'}', style: Theme.of(context).textTheme.headlineSmall), const SizedBox(height: 8), Text('Floor: ${d['floorNumber'] ?? '-'}'), Text('Tower: ${d['towerName'] ?? '-'}'), Text('Society: ${d['societyName'] ?? '-'}'), Text('Occupancy: ${d['occupancyStatus'] ?? '-'}'), const SizedBox(height: 20), const Text('Approved residents', style: TextStyle(fontWeight: FontWeight.bold)), if (residents.isEmpty) const Text('No approved residents.') else ...residents.map((r) => ListTile(leading: const Icon(Icons.person_outline), title: Text(r['fullName']?.toString() ?? '-'), subtitle: Text('${r['email'] ?? '-'} • ${r['residentType'] ?? '-'}'))), const SizedBox(height: 12), const Text('Installed equipment', style: TextStyle(fontWeight: FontWeight.bold)), if (devices.isEmpty) const Text('No equipment assigned to this flat.') else ...devices.map((device) => ListTile(leading: const Icon(Icons.sensors_outlined), title: Text(device['name']?.toString() ?? '-'), subtitle: Text('Monitoring: ${device['connectionStatus'] ?? 'Not Connected'}')))]));
  }
}
