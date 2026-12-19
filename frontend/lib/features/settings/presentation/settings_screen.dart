import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'package:saark_bms_frontend/features/auth/state/auth_provider.dart';
import 'package:saark_bms_frontend/app/theme/theme_provider.dart';
import 'package:saark_bms_frontend/app/branding/branding_provider.dart';

class SettingsScreen extends StatefulWidget {
  const SettingsScreen({super.key});

  @override
  State<SettingsScreen> createState() => _SettingsScreenState();
}

class _SettingsScreenState extends State<SettingsScreen> {
  bool _simulationMode = false;
  String _statusLabel = 'Not Connected';
  final _display = TextEditingController();
  final _logo = TextEditingController();
  final _colour = TextEditingController();
  bool _initialisedBrand = false;
  bool _saving = false;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (!_initialisedBrand) {
      final brand = context.read<BrandingProvider>();
      _display.text = brand.displayName;
      _logo.text = brand.logoUrl ?? '';
      _colour.text = brand.primaryHex ?? '';
      _initialisedBrand = true;
    }
  }

  @override
  void dispose() {
    _display.dispose(); _logo.dispose(); _colour.dispose();
    super.dispose();
  }

  Future<void> _saveBranding() async {
    final brand = context.read<BrandingProvider>();
    final id = brand.distributorId;
    if (id == null) return;
    setState(() => _saving = true);
    try {
      await context.read<AuthProvider>().api.patch('/distributors/$id/branding', {
        'bmsDisplayName': _display.text.trim(),
        'logoUrl': _logo.text.trim(),
        'primaryColor': _colour.text.trim(),
      });
      await brand.refresh();
      if (mounted) ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('Branding saved')));
    } catch (e) {
      if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('Could not save branding: $e')));
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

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
    final auth = context.watch<AuthProvider>();
    return ListView(
      padding: const EdgeInsets.all(20),
      children: [
        Text('System & White-Label Settings',
            style: Theme.of(context).textTheme.headlineSmall),
        const SizedBox(height: 16),
        if (auth.activePortal == 'distributor') Card(child: Padding(
          padding: const EdgeInsets.all(16),
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text('Distributor branding', style: Theme.of(context).textTheme.titleMedium),
            const SizedBox(height: 12),
            TextField(controller: _display, maxLength: 100, decoration: const InputDecoration(labelText: 'BMS display name', helperText: 'Leave blank to use the company name followed by BMS')),
            const SizedBox(height: 12),
            TextField(controller: _logo, decoration: const InputDecoration(labelText: 'Logo URL', helperText: 'Optional HTTP or HTTPS image URL')),
            const SizedBox(height: 12),
            TextField(controller: _colour, decoration: const InputDecoration(labelText: 'Primary colour', helperText: 'Optional #RRGGBB')),
            const SizedBox(height: 12),
            FilledButton(onPressed: _saving ? null : _saveBranding, child: Text(_saving ? 'Saving…' : 'Save branding')),
          ]),
        )),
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
