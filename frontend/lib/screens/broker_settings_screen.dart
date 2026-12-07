import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../providers/auth_provider.dart';

class BrokerSettingsScreen extends StatefulWidget {
  const BrokerSettingsScreen({super.key});

  @override
  State<BrokerSettingsScreen> createState() => _BrokerSettingsScreenState();
}

class _BrokerSettingsScreenState extends State<BrokerSettingsScreen> {
  final _formKey = GlobalKey<FormState>();
  final _hostCtrl = TextEditingController(text: 'network.saark.in');
  final _portCtrl = TextEditingController(text: '1884');
  final _keepAliveCtrl = TextEditingController(text: '60');
  final _rootTopicCtrl = TextEditingController();
  final _rawFilterCtrl = TextEditingController(text: '+/MODBUS/#');

  String _wireAddressingMode = 'zero-based';
  bool _rawModbusDiagEnabled = true;
  String _clientId = 'SAARK_PLATFORM_21D3599C';
  bool _loading = true;
  bool _saving = false;

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    _hostCtrl.dispose();
    _portCtrl.dispose();
    _keepAliveCtrl.dispose();
    _rootTopicCtrl.dispose();
    _rawFilterCtrl.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    setState(() => _loading = true);
    try {
      final res = await context
          .read<AuthProvider>()
          .api
          .get('/communication/broker-settings');
      if (!mounted) return;
      setState(() {
        _hostCtrl.text = (res['mqttHost'] ?? 'network.saark.in').toString();
        _portCtrl.text = (res['mqttPort'] ?? 1884).toString();
        _keepAliveCtrl.text = (res['keepAliveSeconds'] ?? 60).toString();
        _rootTopicCtrl.text = (res['rootTopic'] ?? '').toString();
        _wireAddressingMode =
            (res['wireAddressingMode'] ?? 'zero-based').toString();
        _rawModbusDiagEnabled = res['rawModbusDiagEnabled'] != false;
        _rawFilterCtrl.text =
            (res['rawModbusTopicFilter'] ?? '+/MODBUS/#').toString();
        _clientId =
            (res['clientId'] ?? 'SAARK_PLATFORM_21D3599C').toString();
        _loading = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() => _loading = false);
      ScaffoldMessenger.of(context)
          .showSnackBar(SnackBar(content: Text(e.toString())));
    }
  }

  Future<void> _saveAndReconnect() async {
    if (!_formKey.currentState!.validate()) return;
    setState(() => _saving = true);
    try {
      final res = await context
          .read<AuthProvider>()
          .api
          .patch('/communication/broker-settings', {
        'mqttHost': _hostCtrl.text.trim(),
        'mqttPort': int.parse(_portCtrl.text.trim()),
        'keepAliveSeconds': int.parse(_keepAliveCtrl.text.trim()),
        'rootTopic': _rootTopicCtrl.text.trim(),
        'wireAddressingMode': _wireAddressingMode,
        'rawModbusDiagEnabled': _rawModbusDiagEnabled,
        'rawModbusTopicFilter': _rawFilterCtrl.text.trim(),
      });
      if (!mounted) return;
      setState(() => _saving = false);
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(
              res['message']?.toString() ?? 'Broker settings saved & queued.'),
        ),
      );
    } catch (e) {
      if (!mounted) return;
      setState(() => _saving = false);
      ScaffoldMessenger.of(context)
          .showSnackBar(SnackBar(content: Text(e.toString())));
    }
  }

  @override
  Widget build(BuildContext context) {
    if (_loading) {
      return const Center(child: CircularProgressIndicator());
    }

    return SingleChildScrollView(
      padding: const EdgeInsets.all(28),
      child: Center(
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 860),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                'Device & Broker Settings',
                style: Theme.of(context)
                    .textTheme
                    .headlineSmall
                    ?.copyWith(fontWeight: FontWeight.bold),
              ),
              const SizedBox(height: 4),
              Text(
                'Configure MQTT 3.1.1 broker connectivity, Modbus addressing offset, and optional Raw Modbus diagnostics.',
                style: TextStyle(fontSize: 13, color: Colors.grey.shade600),
              ),
              const SizedBox(height: 20),
              Card(
                elevation: 1,
                shape: RoundedRectangleBorder(
                  borderRadius: BorderRadius.circular(14),
                  side: BorderSide(
                      color: Theme.of(context).dividerColor.withValues(alpha: 0.6)),
                ),
                child: Padding(
                  padding: const EdgeInsets.all(24),
                  child: Form(
                    key: _formKey,
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        // Row 1: MQTT Host | MQTT Port (TCP)
                        LayoutBuilder(
                          builder: (ctx, c) {
                            final hostField = _labeledField(
                              label: 'MQTT Host',
                              child: TextFormField(
                                controller: _hostCtrl,
                                decoration: const InputDecoration(
                                  isDense: true,
                                  hintText: 'network.saark.in',
                                ),
                                validator: (v) =>
                                    (v == null || v.trim().isEmpty)
                                        ? 'Required'
                                        : null,
                              ),
                            );
                            final portField = _labeledField(
                              label: 'MQTT Port (TCP)',
                              child: TextFormField(
                                controller: _portCtrl,
                                keyboardType: TextInputType.number,
                                decoration: const InputDecoration(
                                  isDense: true,
                                  hintText: '1884',
                                ),
                                validator: (v) {
                                  final n = int.tryParse((v ?? '').trim());
                                  if (n == null || n < 1 || n > 65535) {
                                    return 'Enter 1–65535';
                                  }
                                  return null;
                                },
                              ),
                            );
                            if (c.maxWidth < 520) {
                              return Column(
                                children: [
                                  hostField,
                                  const SizedBox(height: 14),
                                  portField,
                                ],
                              );
                            }
                            return Row(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Expanded(child: hostField),
                                const SizedBox(width: 16),
                                Expanded(child: portField),
                              ],
                            );
                          },
                        ),
                        const SizedBox(height: 16),

                        // Row 2: Keep Alive (seconds) | Root Topic
                        LayoutBuilder(
                          builder: (ctx, c) {
                            final keepField = _labeledField(
                              label: 'Keep Alive (seconds)',
                              child: TextFormField(
                                controller: _keepAliveCtrl,
                                keyboardType: TextInputType.number,
                                decoration: const InputDecoration(
                                  isDense: true,
                                  hintText: '60',
                                ),
                                validator: (v) {
                                  final n = int.tryParse((v ?? '').trim());
                                  if (n == null || n < 5 || n > 3600) {
                                    return 'Enter 5–3600';
                                  }
                                  return null;
                                },
                              ),
                            );
                            final rootField = _labeledField(
                              label:
                                  'Root Topic (leave empty for direct Device ID)',
                              child: TextFormField(
                                controller: _rootTopicCtrl,
                                decoration: const InputDecoration(
                                  isDense: true,
                                  hintText:
                                      '(Empty = direct root-level {DEVICE_ID}/...',
                                ),
                              ),
                            );
                            if (c.maxWidth < 520) {
                              return Column(
                                children: [
                                  keepField,
                                  const SizedBox(height: 14),
                                  rootField,
                                ],
                              );
                            }
                            return Row(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Expanded(child: keepField),
                                const SizedBox(width: 16),
                                Expanded(child: rootField),
                              ],
                            );
                          },
                        ),

                        const Divider(height: 32),

                        // Modbus Wire Addressing Mode
                        _labeledField(
                          label: 'Modbus Wire Addressing Mode',
                          child: DropdownButtonFormField<String>(
                            initialValue: _wireAddressingMode,
                            isDense: true,
                            decoration: const InputDecoration(isDense: true),
                            items: const [
                              DropdownMenuItem(
                                value: 'zero-based',
                                child: Text(
                                    'Zero-based (Holding_Reg[N] → Wire N)'),
                              ),
                              DropdownMenuItem(
                                value: 'one-based',
                                child: Text(
                                    'One-based (Holding_Reg[N] → Wire N-1)'),
                              ),
                            ],
                            onChanged: (v) => setState(() =>
                                _wireAddressingMode = v ?? 'zero-based'),
                          ),
                        ),

                        const Divider(height: 32),

                        // Enable Raw Modbus Diagnostic Subscription
                        InkWell(
                          onTap: () => setState(() =>
                              _rawModbusDiagEnabled = !_rawModbusDiagEnabled),
                          child: Row(
                            children: [
                              Checkbox(
                                value: _rawModbusDiagEnabled,
                                onChanged: (v) => setState(() =>
                                    _rawModbusDiagEnabled = v ?? true),
                              ),
                              const Text(
                                'Enable Raw Modbus Diagnostic Subscription',
                                style: TextStyle(
                                    fontSize: 14, fontWeight: FontWeight.w500),
                              ),
                            ],
                          ),
                        ),
                        const SizedBox(height: 10),

                        _labeledField(
                          label: 'Raw Modbus Topic Filter',
                          child: TextFormField(
                            controller: _rawFilterCtrl,
                            enabled: _rawModbusDiagEnabled,
                            decoration: const InputDecoration(
                              isDense: true,
                              hintText: '+/MODBUS/#',
                            ),
                          ),
                        ),
                        const SizedBox(height: 24),

                        // Footer: Client ID + Save & Reconnect
                        Wrap(
                          spacing: 12,
                          runSpacing: 10,
                          alignment: WrapAlignment.spaceBetween,
                          crossAxisAlignment: WrapCrossAlignment.center,
                          children: [
                            Text(
                              'Client ID: $_clientId',
                              style: TextStyle(
                                  fontSize: 12, color: Colors.grey.shade600),
                            ),
                            FilledButton.icon(
                              style: FilledButton.styleFrom(
                                backgroundColor: const Color(0xFF0284C7),
                                foregroundColor: Colors.white,
                                padding: const EdgeInsets.symmetric(
                                    horizontal: 18, vertical: 13),
                              ),
                              onPressed: _saving ? null : _saveAndReconnect,
                              icon: const Icon(Icons.save_outlined, size: 18),
                              label: Text(_saving
                                  ? 'Saving...'
                                  : 'Save & Reconnect'),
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
        ),
      ),
    );
  }

  Widget _labeledField({required String label, required Widget child}) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(
          label,
          style: TextStyle(
            fontSize: 12,
            fontWeight: FontWeight.w500,
            color: Colors.grey.shade700,
          ),
        ),
        const SizedBox(height: 6),
        child,
      ],
    );
  }
}
