import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../providers/auth_provider.dart';
import '../providers/theme_provider.dart';

class SettingsScreen extends StatefulWidget {
  const SettingsScreen({super.key});

  @override
  State<SettingsScreen> createState() => _SettingsScreenState();
}

class _SettingsScreenState extends State<SettingsScreen> {
  bool _simulationMode = false;
  String _statusLabel = 'Not Connected';

  @override
  void initState() {
    super.initState();
    _loadComm();
  }

  Future<void> _loadComm() async {
    try {
      final res = await context.read<AuthProvider>().api.get('/communication/status');
      setState(() {
        _simulationMode = res['simulationMode'] == true;
        _statusLabel = res['statusLabel'] ?? 'Not Connected';
      });
    } catch (_) {}
  }

  Future<void> _toggleSimulation(bool val) async {
    final res = await context
        .read<AuthProvider>()
        .api
        .patch('/communication/simulation', {'enabled': val});
    setState(() {
      _simulationMode = res['simulationMode'] == true;
      _statusLabel = res['statusLabel'] ?? 'Not Connected';
    });
  }

  @override
  Widget build(BuildContext context) {
    final theme = context.watch<ThemeProvider>();
    return ListView(
      padding: const EdgeInsets.all(20),
      children: [
        Text('System & White-Label Settings',
            style: Theme.of(context).textTheme.headlineSmall),
        const SizedBox(height: 16),
        Card(
          child: SwitchListTile(
            title: const Text('Dark Mode'),
            subtitle: const Text('Toggle between light workspace and dark mode'),
            value: theme.isDark,
            onChanged: (_) => theme.toggleTheme(),
          ),
        ),
        const SizedBox(height: 12),
        Card(
          child: SwitchListTile(
            title: const Text('Hardware Simulation Mode'),
            subtitle: Text(
                'Hardware Status: $_statusLabel (MQTT / LoRaWAN / Modbus disabled in current phase)'),
            value: _simulationMode,
            onChanged: _toggleSimulation,
          ),
        ),
      ],
    );
  }
}
