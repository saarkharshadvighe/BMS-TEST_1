import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'package:saark_bms_frontend/features/auth/state/auth_provider.dart';
import 'package:saark_bms_frontend/app/theme/theme_provider.dart';
import 'package:saark_bms_frontend/app/branding/branding_provider.dart';
import 'package:saark_bms_frontend/features/hierarchy/presentation/widgets/business_role_config.dart';

class SettingsScreen extends StatefulWidget {
  /// Workspace whose settings are shown. Only the Distributor may edit the
  /// network branding; Organisation/Builder workspaces see their business
  /// profile and the inherited branding read-only.
  final BusinessRole role;
  /// Organisation or Builder id for the business profile (child workspaces).
  final String? businessId;
  const SettingsScreen({super.key, this.role = BusinessRole.distributor, this.businessId});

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
  Map<String, dynamic>? _profile;
  bool _profileFailed = false;

  bool get _isDistributorWorkspace => widget.role == BusinessRole.distributor;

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
    if (!_isDistributorWorkspace) _loadProfile();
  }

  Future<void> _loadProfile() async {
    final id = widget.businessId;
    if (id == null || id.isEmpty) return;
    final path = widget.role.isBuilderBranch ? '/builders/$id' : '/organisations/$id';
    try {
      final res = await context.read<AuthProvider>().api.get(path);
      if (mounted && res is Map) setState(() => _profile = Map<String, dynamic>.from(res));
    } catch (_) {
      if (mounted) setState(() => _profileFailed = true);
    }
  }

  Widget _readOnlyRow(String label, Object? value) {
    final text = value == null || '$value'.trim().isEmpty ? '—' : '$value';
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 6),
      child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
        SizedBox(width: 170, child: Text(label, style: const TextStyle(color: Color(0xFF6B7280)))),
        Expanded(child: Text(text)),
      ]),
    );
  }

  List<Widget> _childWorkspaceCards(BuildContext context) {
    final brand = context.watch<BrandingProvider>();
    final p = _profile;
    return [
      Card(child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text('${widget.role.label} profile', style: Theme.of(context).textTheme.titleMedium),
          const SizedBox(height: 8),
          if (_profileFailed)
            const Text('Business profile is unavailable.')
          else if (p == null)
            const LinearProgressIndicator()
          else ...[
            _readOnlyRow('Business name', p['name']),
            _readOnlyRow('Business type', widget.role.label),
            _readOnlyRow('Email', p['email'] ?? p['contactEmail']),
            _readOnlyRow('Phone', p['phone'] ?? p['contact'] ?? p['contactNumber']),
            _readOnlyRow('City', p['city']),
            _readOnlyRow('State', p['state']),
            _readOnlyRow('Address', p['address']),
          ],
        ]),
      )),
      const SizedBox(height: 12),
      Card(child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text('Network branding', style: Theme.of(context).textTheme.titleMedium),
          const SizedBox(height: 4),
          const Text('Branding is managed by your network and is shown here read-only.',
              style: TextStyle(color: Color(0xFF6B7280))),
          const SizedBox(height: 8),
          _readOnlyRow('BMS display name', brand.displayName),
          _readOnlyRow('Primary colour', brand.primaryHex),
        ]),
      )),
      const SizedBox(height: 12),
    ];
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
        Text(_isDistributorWorkspace ? 'System & White-Label Settings' : '${widget.role.label} Settings',
            style: Theme.of(context).textTheme.headlineSmall),
        const SizedBox(height: 16),
        if (!_isDistributorWorkspace) ..._childWorkspaceCards(context),
        if (_isDistributorWorkspace && auth.activePortal == 'distributor') Card(child: Padding(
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
            // Hardware settings stay with the Distributor/Super Admin workspaces.
            onChanged: _isDistributorWorkspace ? _toggleSimulation : null,
          ),
        ),
      ],
    );
  }
}
