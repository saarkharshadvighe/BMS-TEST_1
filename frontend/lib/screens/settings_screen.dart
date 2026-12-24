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
  final _nameCtrl = TextEditingController();
  final _usernameCtrl = TextEditingController();
  final _currPassCtrl = TextEditingController();
  final _newPassCtrl = TextEditingController();
  bool _savingProfile = false;
  bool _obscureCurr = true;
  bool _obscureNew = true;

  @override
  void initState() {
    super.initState();
    final user = context.read<AuthProvider>().user;
    _nameCtrl.text = user?['fullName']?.toString() ?? '';
    _usernameCtrl.text = user?['username']?.toString() ?? '';
    _loadComm();
  }

  @override
  void dispose() {
    _nameCtrl.dispose();
    _usernameCtrl.dispose();
    _currPassCtrl.dispose();
    _newPassCtrl.dispose();
    super.dispose();
  }

  Future<void> _saveMyCredentials() async {
    final fullName = _nameCtrl.text.trim();
    final username = _usernameCtrl.text.trim();
    final currPass = _currPassCtrl.text;
    final newPass = _newPassCtrl.text;
    if (fullName.isEmpty || username.length < 3) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
            content: Text('Name and username (min 3 chars) are required')),
      );
      return;
    }
    if (newPass.isNotEmpty && newPass.length < 8) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
            content: Text('New password must be at least 8 characters')),
      );
      return;
    }
    if (newPass.isNotEmpty && currPass.isEmpty) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
            content: Text('Enter your current password to change password')),
      );
      return;
    }
    setState(() => _savingProfile = true);
    try {
      final auth = context.read<AuthProvider>();
      final updated = await auth.api.patch('/users/me', {
        'fullName': fullName,
        'username': username,
        if (newPass.isNotEmpty) 'currentPassword': currPass,
        if (newPass.isNotEmpty) 'newPassword': newPass,
      });
      auth.updateLocalUserProfile(
        fullName: updated['fullName']?.toString() ?? fullName,
        username: updated['username']?.toString() ?? username,
      );
      _currPassCtrl.clear();
      _newPassCtrl.clear();
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('Account details updated')),
        );
      }
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context)
            .showSnackBar(SnackBar(content: Text(e.toString())));
      }
    } finally {
      if (mounted) setState(() => _savingProfile = false);
    }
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
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text('My Account (Name, Username & Password)',
                    style: Theme.of(context).textTheme.titleMedium),
                const SizedBox(height: 12),
                TextFormField(
                  controller: _nameCtrl,
                  decoration: const InputDecoration(
                    labelText: 'Full Name',
                    border: OutlineInputBorder(),
                  ),
                ),
                const SizedBox(height: 10),
                TextFormField(
                  controller: _usernameCtrl,
                  decoration: const InputDecoration(
                    labelText: 'Login Username',
                    border: OutlineInputBorder(),
                  ),
                ),
                const SizedBox(height: 10),
                TextFormField(
                  controller: _currPassCtrl,
                  obscureText: _obscureCurr,
                  decoration: InputDecoration(
                    labelText: 'Current Password (only if changing password)',
                    border: const OutlineInputBorder(),
                    suffixIcon: IconButton(
                      icon: Icon(_obscureCurr
                          ? Icons.visibility_off
                          : Icons.visibility),
                      onPressed: () =>
                          setState(() => _obscureCurr = !_obscureCurr),
                    ),
                  ),
                ),
                const SizedBox(height: 10),
                TextFormField(
                  controller: _newPassCtrl,
                  obscureText: _obscureNew,
                  decoration: InputDecoration(
                    labelText: 'New Password (min 10 chars, optional)',
                    border: const OutlineInputBorder(),
                    suffixIcon: IconButton(
                      icon: Icon(_obscureNew
                          ? Icons.visibility_off
                          : Icons.visibility),
                      onPressed: () =>
                          setState(() => _obscureNew = !_obscureNew),
                    ),
                  ),
                ),
                const SizedBox(height: 12),
                FilledButton.icon(
                  onPressed: _savingProfile ? null : _saveMyCredentials,
                  icon: _savingProfile
                      ? const SizedBox(
                          width: 16,
                          height: 16,
                          child: CircularProgressIndicator(
                              strokeWidth: 2, color: Colors.white),
                        )
                      : const Icon(Icons.save),
                  label: const Text('Save Account Changes'),
                ),
              ],
            ),
          ),
        ),
        const SizedBox(height: 12),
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
