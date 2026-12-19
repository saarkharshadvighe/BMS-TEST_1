import 'dart:async';
import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'package:saark_bms_frontend/features/auth/state/auth_provider.dart';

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
  bool _togglingConn = false;
  bool _autoRefreshLogs = true;
  bool _connected = false;
  String? _mqttError;
  Map<String, dynamic> _metrics = {};
  Map<String, dynamic> _deviceOverview = {};
  Map<String, dynamic> _realtimeHealth = {};
  List<Map<String, dynamic>> _logs = [];
  List<Map<String, dynamic>> _devices = [];
  String _monitorScope = 'registered'; // 'registered' | 'single' | 'all'
  String? _filterTopicDeviceId;
  String? _cmdDeviceId;

  // MQTTX / Quick Modbus Command Console
  String _cmdTab = 'modbus'; // 'modbus' | 'mqttx'
  int _modbusFc = 3; // 3 = FC03 Read, 6 = FC06 Write
  final _modbusAddrCtrl = TextEditingController(text: '150');
  final _modbusValCtrl = TextEditingController(text: '79');
  final _mqttTopicCtrl = TextEditingController();
  final _mqttPayloadCtrl = TextEditingController(text: '01 03 00 96 00 4F');
  String _mqttFormat = 'hex'; // 'hex' | 'json' | 'text'
  int _mqttQos = 0;
  bool _mqttRetain = false;
  bool _sendingCmd = false;
  String? _cmdResultText;

  Timer? _logsTimer;

  @override
  void initState() {
    super.initState();
    _load();
    _logsTimer = Timer.periodic(const Duration(seconds: 2), (_) {
      if (mounted && _autoRefreshLogs) {
        _loadLogs();
      }
    });
  }

  @override
  void dispose() {
    _logsTimer?.cancel();
    _hostCtrl.dispose();
    _portCtrl.dispose();
    _keepAliveCtrl.dispose();
    _rootTopicCtrl.dispose();
    _rawFilterCtrl.dispose();
    _modbusAddrCtrl.dispose();
    _modbusValCtrl.dispose();
    _mqttTopicCtrl.dispose();
    _mqttPayloadCtrl.dispose();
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
      await _loadLogs();
    } catch (e) {
      if (!mounted) return;
      setState(() => _loading = false);
      ScaffoldMessenger.of(context)
          .showSnackBar(SnackBar(content: Text(e.toString())));
    }
  }

  Future<void> _loadLogs() async {
    try {
      final scopeParam = _monitorScope == 'all' ? 'all' : 'registered';
      final devParam =
          (_monitorScope == 'single' && _filterTopicDeviceId != null)
              ? '&topicDeviceId=${Uri.encodeComponent(_filterTopicDeviceId!)}'
              : '';
      final auth = context.read<AuthProvider>();
      final res = await auth.api.get('/communication/logs?scope=$scopeParam$devParam');
      if (!mounted) return;
      Map<String, dynamic>? healthRes;
      try {
        if (auth.isSuperAdmin) {
          final h = await auth.api.get('/realtime/health');
          if (h is Map) healthRes = Map<String, dynamic>.from(h);
        }
      } catch (_) {}
      if (!mounted) return;
      final status = res['status'] as Map<String, dynamic>? ?? {};
      final rawLogs = (res['logs'] as List?) ?? [];
      final rawDevices = (res['devices'] as List?) ?? [];
      final parsedDevices = rawDevices
          .whereType<Map>()
          .map((e) => Map<String, dynamic>.from(e))
          .toList();
      setState(() {
        _connected = status['hardwareConnected'] == true;
        _mqttError = status['mqttError']?.toString();
        _metrics = Map<String, dynamic>.from(
            (status['metrics'] as Map?) ?? <String, dynamic>{});
        _deviceOverview = Map<String, dynamic>.from(
            (status['deviceOverview'] as Map?) ?? <String, dynamic>{});
        if (healthRes != null) _realtimeHealth = healthRes;
        _devices = parsedDevices;
        if (_devices.isNotEmpty) {
          _filterTopicDeviceId ??= _devices.first['topicDeviceId']?.toString();
          if (_cmdDeviceId == null) {
            _cmdDeviceId = _devices.first['id']?.toString();
            _syncTopicFromDevice(_devices.first);
          }
        }
        _logs = rawLogs
            .whereType<Map>()
            .map((e) => Map<String, dynamic>.from(e))
            .toList();
      });
    } catch (_) {}
  }

  void _syncTopicFromDevice(Map<String, dynamic> d) {
    final tid = d['topicDeviceId'] ?? d['macAddress'] ?? d['id'];
    final slave = d['slaveAddress'] ?? '1';
    final baud = d['baudrate'] ?? 9600;
    final bits = d['dataBits'] ?? 8;
    final parity = d['parity'] ?? 0;
    final stop = d['stopBits'] ?? 1;
    _mqttTopicCtrl.text = '$tid/MODBUS/REQ/$slave/$baud/$bits/$parity/$stop';
  }

  Future<void> _sendQuickModbus() async {
    if (_cmdDeviceId == null) return;
    final addr = int.tryParse(_modbusAddrCtrl.text.trim());
    final val = int.tryParse(_modbusValCtrl.text.trim());
    if (addr == null || val == null) {
      ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('Enter valid integer address and value')));
      return;
    }
    setState(() {
      _sendingCmd = true;
      _cmdResultText = null;
    });
    try {
      final res = await context.read<AuthProvider>().api.post(
        '/communication/modbus-command',
        {
          'deviceId': _cmdDeviceId,
          'fc': _modbusFc,
          'address': addr,
          'qtyOrValue': val,
        },
      );
      if (!mounted) return;
      setState(() => _cmdResultText = res.toString());
      await _loadLogs();
    } catch (e) {
      if (!mounted) return;
      setState(() => _cmdResultText = 'Error: $e');
    } finally {
      if (mounted) setState(() => _sendingCmd = false);
    }
  }

  Future<void> _publishRawMqttx() async {
    setState(() {
      _sendingCmd = true;
      _cmdResultText = null;
    });
    try {
      final res = await context.read<AuthProvider>().api.post(
        '/communication/publish',
        {
          'topic': _mqttTopicCtrl.text.trim(),
          'payload': _mqttPayloadCtrl.text,
          'format': _mqttFormat,
          'qos': _mqttQos,
          'retain': _mqttRetain,
        },
      );
      if (!mounted) return;
      setState(() => _cmdResultText = 'Published: $res');
      await _loadLogs();
    } catch (e) {
      if (!mounted) return;
      setState(() => _cmdResultText = 'Error: $e');
    } finally {
      if (mounted) setState(() => _sendingCmd = false);
    }
  }

  Future<void> _waitForConnectionState({required bool targetConnected}) async {
    for (int i = 0; i < 12; i++) {
      await _loadLogs();
      if (!mounted) return;
      if (_connected == targetConnected) return;
      if (targetConnected && _mqttError != null && _mqttError!.isNotEmpty) return;
      await Future<void>.delayed(const Duration(milliseconds: 250));
    }
  }


  Future<void> _toggleConnection() async {
    final connecting = !_connected;
    setState(() => _togglingConn = true);
    try {
      final api = context.read<AuthProvider>().api;
      await api.post(
          connecting ? '/communication/connect' : '/communication/disconnect',
          {});
      await _waitForConnectionState(targetConnected: connecting);
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context)
          .showSnackBar(SnackBar(content: Text(e.toString())));
    } finally {
      if (mounted) setState(() => _togglingConn = false);
    }
  }

  Future<void> _clearLogs() async {
    try {
      await context.read<AuthProvider>().api.delete('/communication/logs');
      await _loadLogs();
    } catch (_) {}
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
      await _waitForConnectionState(targetConnected: true);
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
              Wrap(
                spacing: 12,
                runSpacing: 10,
                alignment: WrapAlignment.spaceBetween,
                crossAxisAlignment: WrapCrossAlignment.center,
                children: [
                  Column(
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
                        'Configure MQTT 3.1.1 broker connectivity, Modbus addressing offset, and live packet diagnostics.',
                        style: TextStyle(
                            fontSize: 13, color: Colors.grey.shade600),
                      ),
                    ],
                  ),
                  Wrap(
                    spacing: 8,
                    crossAxisAlignment: WrapCrossAlignment.center,
                    children: [
                      Container(
                        padding: const EdgeInsets.symmetric(
                            horizontal: 12, vertical: 7),
                        decoration: BoxDecoration(
                          color: _connected
                              ? const Color(0xFF10B981).withValues(alpha: 0.14)
                              : Colors.red.withValues(alpha: 0.10),
                          borderRadius: BorderRadius.circular(20),
                          border: Border.all(
                            color: _connected
                                ? const Color(0xFF10B981).withValues(alpha: 0.5)
                                : Colors.red.withValues(alpha: 0.35),
                          ),
                        ),
                        child: Row(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            Icon(
                              Icons.circle,
                              size: 9,
                              color: _connected
                                  ? const Color(0xFF059669)
                                  : Colors.red.shade600,
                            ),
                            const SizedBox(width: 6),
                            Text(
                              _connected
                                  ? 'Connected: ${_hostCtrl.text}:${_portCtrl.text}'
                                  : 'Not Connected (${_hostCtrl.text}:${_portCtrl.text})',
                              style: TextStyle(
                                fontSize: 12,
                                fontWeight: FontWeight.w600,
                                color: _connected
                                    ? const Color(0xFF059669)
                                    : Colors.red.shade700,
                              ),
                            ),
                          ],
                        ),
                      ),
                      OutlinedButton.icon(
                        onPressed: _togglingConn ? null : _toggleConnection,
                        icon: Icon(
                          _connected ? Icons.link_off : Icons.link,
                          size: 16,
                        ),
                        label: Text(_togglingConn
                            ? '...'
                            : (_connected ? 'Disconnect' : 'Connect')),
                      ),
                    ],
                  ),
                ],
              ),
              if (_mqttError != null && !_connected) ...[
                const SizedBox(height: 8),
                Text(
                  'Broker Error: $_mqttError',
                  style: TextStyle(fontSize: 12, color: Colors.red.shade700),
                ),
              ],
              const SizedBox(height: 16),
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
              const SizedBox(height: 20),
              // MQTTX & Modbus Command Console
              Card(
                elevation: 1,
                shape: RoundedRectangleBorder(
                  borderRadius: BorderRadius.circular(14),
                  side: BorderSide(
                      color:
                          Theme.of(context).dividerColor.withValues(alpha: 0.6)),
                ),
                child: Padding(
                  padding: const EdgeInsets.all(20),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Wrap(
                        spacing: 10,
                        runSpacing: 8,
                        alignment: WrapAlignment.spaceBetween,
                        crossAxisAlignment: WrapCrossAlignment.center,
                        children: [
                          const Text(
                            'Send Command to Device (Modbus / MQTTX)',
                            style: TextStyle(
                                fontWeight: FontWeight.bold, fontSize: 16),
                          ),
                          SegmentedButton<String>(
                            segments: const [
                              ButtonSegment(
                                  value: 'modbus',
                                  label: Text('Modbus Read/Write')),
                              ButtonSegment(
                                  value: 'mqttx',
                                  label: Text('MQTTX (Hex / JSON / Text)')),
                            ],
                            selected: {_cmdTab},
                            onSelectionChanged: (s) =>
                                setState(() => _cmdTab = s.first),
                          ),
                        ],
                      ),
                      const SizedBox(height: 12),
                      if (_devices.isNotEmpty)
                        DropdownButtonFormField<String>(
                          initialValue: _cmdDeviceId,
                          decoration: const InputDecoration(
                            labelText: 'Select Device (MAC / Topic ID)',
                            border: OutlineInputBorder(),
                            isDense: true,
                          ),
                          items: _devices
                              .map((d) => DropdownMenuItem(
                                    value: d['id'].toString(),
                                    child: Text(
                                        '${d['name']} (${d['topicDeviceId']} • Slave ${d['slaveAddress']})'),
                                  ))
                              .toList(),
                          onChanged: (val) {
                            final found = _devices.firstWhere(
                                (d) => d['id'].toString() == val);
                            setState(() {
                              _cmdDeviceId = val;
                              _syncTopicFromDevice(found);
                            });
                          },
                        ),
                      const SizedBox(height: 12),
                      if (_cmdTab == 'modbus') ...[
                        Wrap(
                          spacing: 10,
                          runSpacing: 10,
                          crossAxisAlignment: WrapCrossAlignment.center,
                          children: [
                            SizedBox(
                              width: 220,
                              child: DropdownButtonFormField<int>(
                                initialValue: _modbusFc,
                                decoration: const InputDecoration(
                                  labelText: 'Modbus Function',
                                  border: OutlineInputBorder(),
                                  isDense: true,
                                ),
                                items: const [
                                  DropdownMenuItem(
                                      value: 3,
                                      child: Text('FC03 — Read Registers')),
                                  DropdownMenuItem(
                                      value: 6,
                                      child: Text('FC06 — Write Register')),
                                ],
                                onChanged: (v) =>
                                    setState(() => _modbusFc = v ?? 3),
                              ),
                            ),
                            SizedBox(
                              width: 150,
                              child: TextField(
                                controller: _modbusAddrCtrl,
                                keyboardType: TextInputType.number,
                                decoration: const InputDecoration(
                                  labelText: 'Start / Reg Addr',
                                  border: OutlineInputBorder(),
                                  isDense: true,
                                ),
                              ),
                            ),
                            SizedBox(
                              width: 150,
                              child: TextField(
                                controller: _modbusValCtrl,
                                keyboardType: TextInputType.number,
                                decoration: InputDecoration(
                                  labelText: _modbusFc == 3
                                      ? 'Register Count'
                                      : 'Write Value',
                                  border: const OutlineInputBorder(),
                                  isDense: true,
                                ),
                              ),
                            ),
                            FilledButton.icon(
                              onPressed: _sendingCmd ? null : _sendQuickModbus,
                              icon: const Icon(Icons.send, size: 16),
                              label: Text(_sendingCmd
                                  ? 'Sending...'
                                  : (_modbusFc == 3
                                      ? 'Read FC03'
                                      : 'Write FC06')),
                            ),
                          ],
                        ),
                      ] else ...[
                        TextField(
                          controller: _mqttTopicCtrl,
                          decoration: const InputDecoration(
                            labelText: 'MQTT Topic',
                            border: OutlineInputBorder(),
                            isDense: true,
                          ),
                        ),
                        const SizedBox(height: 10),
                        Wrap(
                          spacing: 10,
                          runSpacing: 8,
                          crossAxisAlignment: WrapCrossAlignment.center,
                          children: [
                            SegmentedButton<String>(
                              segments: const [
                                ButtonSegment(value: 'hex', label: Text('Hex')),
                                ButtonSegment(value: 'json', label: Text('JSON')),
                                ButtonSegment(
                                    value: 'text', label: Text('Plain Text')),
                              ],
                              selected: {_mqttFormat},
                              onSelectionChanged: (s) {
                                final fmt = s.first;
                                setState(() {
                                  _mqttFormat = fmt;
                                  if (fmt == 'json') {
                                    _mqttPayloadCtrl.text =
                                        '{"action":"READ_SETTINGS","sensor_id":1}';
                                  } else if (fmt == 'hex') {
                                    _mqttPayloadCtrl.text = '01 03 00 96 00 4F';
                                  } else {
                                    _mqttPayloadCtrl.text = 'PING';
                                  }
                                });
                              },
                            ),
                            DropdownButton<int>(
                              value: _mqttQos,
                              items: const [
                                DropdownMenuItem(value: 0, child: Text('QoS 0')),
                                DropdownMenuItem(value: 1, child: Text('QoS 1')),
                              ],
                              onChanged: (v) =>
                                  setState(() => _mqttQos = v ?? 0),
                            ),
                            Row(
                              mainAxisSize: MainAxisSize.min,
                              children: [
                                Checkbox(
                                  value: _mqttRetain,
                                  onChanged: (v) =>
                                      setState(() => _mqttRetain = v ?? false),
                                ),
                                const Text('Retain',
                                    style: TextStyle(fontSize: 12)),
                              ],
                            ),
                          ],
                        ),
                        const SizedBox(height: 10),
                        TextField(
                          controller: _mqttPayloadCtrl,
                          maxLines: 3,
                          style: const TextStyle(
                              fontFamily: 'monospace', fontSize: 12),
                          decoration: InputDecoration(
                            labelText:
                                'Payload (${_mqttFormat.toUpperCase()})',
                            border: const OutlineInputBorder(),
                          ),
                        ),
                        const SizedBox(height: 10),
                        Align(
                          alignment: Alignment.centerRight,
                          child: FilledButton.icon(
                            onPressed: _sendingCmd ? null : _publishRawMqttx,
                            icon: const Icon(Icons.publish, size: 16),
                            label: Text(_sendingCmd ? 'Publishing...' : 'Publish'),
                          ),
                        ),
                      ],
                      if (_cmdResultText != null) ...[
                        const SizedBox(height: 10),
                        Container(
                          width: double.infinity,
                          padding: const EdgeInsets.all(10),
                          decoration: BoxDecoration(
                            color: Colors.teal.withValues(alpha: 0.08),
                            borderRadius: BorderRadius.circular(8),
                          ),
                          child: SelectableText(
                            _cmdResultText!,
                            style: const TextStyle(
                                fontFamily: 'monospace', fontSize: 11),
                          ),
                        ),
                      ],
                    ],
                  ),
                ),
              ),
              const SizedBox(height: 20),
              // Live MQTT & Binary Modbus RTU Packet Monitor
              Card(
                elevation: 1,
                shape: RoundedRectangleBorder(
                  borderRadius: BorderRadius.circular(14),
                  side: BorderSide(
                      color:
                          Theme.of(context).dividerColor.withValues(alpha: 0.6)),
                ),
                child: Padding(
                  padding: const EdgeInsets.all(20),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Wrap(
                        spacing: 10,
                        runSpacing: 8,
                        alignment: WrapAlignment.spaceBetween,
                        crossAxisAlignment: WrapCrossAlignment.center,
                        children: [
                          Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              const Text(
                                'Live MQTT & Modbus RTU Command Monitor',
                                style: TextStyle(
                                    fontWeight: FontWeight.bold, fontSize: 16),
                              ),
                              Text(
                                'Topic: {DEVICE_ID}/MODBUS/REQ|RES/{slave}/{baud}/{bits}/{parity}/{stop} • Payload: Raw Binary Modbus RTU + CRC16',
                                style: TextStyle(
                                    fontSize: 11, color: Colors.grey.shade600),
                              ),
                            ],
                          ),
                          Row(
                            mainAxisSize: MainAxisSize.min,
                            children: [
                              const Text('Auto 2s',
                                  style: TextStyle(fontSize: 12)),
                              Switch(
                                value: _autoRefreshLogs,
                                onChanged: (v) =>
                                    setState(() => _autoRefreshLogs = v),
                              ),
                              IconButton(
                                tooltip: 'Refresh Logs',
                                onPressed: _loadLogs,
                                icon: const Icon(Icons.refresh, size: 18),
                              ),
                              IconButton(
                                tooltip: 'Clear Logs',
                                onPressed: _clearLogs,
                                icon: const Icon(Icons.delete_outline,
                                    size: 18),
                              ),
                            ],
                          ),
                        ],
                      ),
                      const SizedBox(height: 10),
                      Wrap(
                        spacing: 10,
                        runSpacing: 8,
                        crossAxisAlignment: WrapCrossAlignment.center,
                        children: [
                          SegmentedButton<String>(
                            segments: const [
                              ButtonSegment(
                                  value: 'registered',
                                  label: Text('My Added Devices')),
                              ButtonSegment(
                                  value: 'single',
                                  label: Text('Single Device')),
                              ButtonSegment(
                                  value: 'all',
                                  label: Text('All Broker (+/MODBUS/#)')),
                            ],
                            selected: {_monitorScope},
                            onSelectionChanged: (s) {
                              setState(() => _monitorScope = s.first);
                              _loadLogs();
                            },
                          ),
                          if (_monitorScope == 'single' && _devices.isNotEmpty)
                            SizedBox(
                              width: 260,
                              child: DropdownButtonFormField<String>(
                                initialValue: _filterTopicDeviceId,
                                decoration: const InputDecoration(
                                  labelText: 'Filter Device',
                                  border: OutlineInputBorder(),
                                  isDense: true,
                                ),
                                items: _devices
                                    .map((d) => DropdownMenuItem(
                                          value: d['topicDeviceId'].toString(),
                                          child: Text(
                                              '${d['name']} (${d['topicDeviceId']})',
                                              overflow: TextOverflow.ellipsis),
                                        ))
                                    .toList(),
                                onChanged: (v) {
                                  setState(() => _filterTopicDeviceId = v);
                                  _loadLogs();
                                },
                              ),
                            ),
                        ],
                      ),
                      const SizedBox(height: 10),
                      Wrap(
                        spacing: 8,
                        runSpacing: 6,
                        children: [
                          Chip(
                            label: Text('REQ Out: ${_metrics['reqOut'] ?? 0}',
                                style: const TextStyle(fontSize: 11)),
                            visualDensity: VisualDensity.compact,
                          ),
                          Chip(
                            label: Text('RES In: ${_metrics['resIn'] ?? 0}',
                                style: const TextStyle(fontSize: 11)),
                            visualDensity: VisualDensity.compact,
                          ),
                          Chip(
                            label: Text(
                                'Timeouts: ${_metrics['pollsTimeout'] ?? 0}',
                                style: const TextStyle(fontSize: 11)),
                            visualDensity: VisualDensity.compact,
                          ),
                          Chip(
                            label: Text(
                                'Last RTT: ${_metrics['lastRttMs'] ?? 0} ms',
                                style: const TextStyle(fontSize: 11)),
                            visualDensity: VisualDensity.compact,
                          ),
                          if (_realtimeHealth.isNotEmpty) ...[
                            Chip(
                              label: Text(
                                  'WS Clients: ${(_realtimeHealth['realtime'] as Map?)?['connectedClients'] ?? 0}',
                                  style: const TextStyle(fontSize: 11)),
                              visualDensity: VisualDensity.compact,
                            ),
                            Chip(
                              label: Text(
                                  'WS Deltas: ${(_realtimeHealth['realtime'] as Map?)?['deltasSent'] ?? 0}',
                                  style: const TextStyle(fontSize: 11)),
                              visualDensity: VisualDensity.compact,
                            ),
                            Chip(
                              label: Text(
                                  'Heap: ${(_realtimeHealth['process'] as Map?)?['heapUsedMb'] ?? 0} MB',
                                  style: const TextStyle(fontSize: 11)),
                              visualDensity: VisualDensity.compact,
                            ),
                            Chip(
                              label: Text(
                                  'Loop P99: ${(_realtimeHealth['process'] as Map?)?['eventLoopDelayP99Ms'] ?? 0} ms',
                                  style: const TextStyle(fontSize: 11)),
                              visualDensity: VisualDensity.compact,
                            ),
                          ],
                          Chip(
                            label: Text(
                                'Foreign REQ: ${_metrics['foreignReq'] ?? 0}',
                                style: const TextStyle(fontSize: 11)),
                            visualDensity: VisualDensity.compact,
                          ),
                          Chip(
                            label: Text(
                                'Frames: ${_metrics['extractedFrames'] ?? 0} • Multi: ${_metrics['concatenatedPayloads'] ?? 0}',
                                style: const TextStyle(fontSize: 11)),
                            visualDensity: VisualDensity.compact,
                          ),
                          Chip(
                            label: Text(
                                'CRC Err: ${_metrics['crcFailures'] ?? 0} • Trunc: ${_metrics['truncatedFrames'] ?? 0}',
                                style: const TextStyle(fontSize: 11)),
                            visualDensity: VisualDensity.compact,
                          ),
                          Chip(
                            label: Text(
                                'Late OK: ${_metrics['acceptedLateResponses'] ?? 0} • Ambig: ${_metrics['ambiguousLateResponses'] ?? 0}',
                                style: const TextStyle(fontSize: 11)),
                            visualDensity: VisualDensity.compact,
                          ),
                          Chip(
                            label: Text(
                                'Soft/Hard TO: ${_metrics['softTimeouts'] ?? 0}/${_metrics['hardTimeouts'] ?? 0}',
                                style: const TextStyle(fontSize: 11)),
                            visualDensity: VisualDensity.compact,
                          ),
                          if (_deviceOverview.isNotEmpty) ...[
                            Chip(
                              label: Text(
                                  'Devices: ${_deviceOverview['totalDevices'] ?? 0} (On: ${_deviceOverview['onlineDevices'] ?? 0}, Slow: ${_deviceOverview['slowDevices'] ?? 0}, Deg: ${_deviceOverview['degradedDevices'] ?? 0}, Off: ${_deviceOverview['offlineDevices'] ?? 0})',
                                  style: const TextStyle(fontSize: 11)),
                              visualDensity: VisualDensity.compact,
                            ),
                            Chip(
                              label: Text(
                                  'Avg RTT: ${_deviceOverview['averageRttMs'] ?? 0} ms • Pending: ${_deviceOverview['pendingRequests'] ?? 0}',
                                  style: const TextStyle(fontSize: 11)),
                              visualDensity: VisualDensity.compact,
                            ),
                          ],
                        ],
                      ),
                      const SizedBox(height: 12),
                      if (_logs.isEmpty)
                        Container(
                          width: double.infinity,
                          padding: const EdgeInsets.all(20),
                          decoration: BoxDecoration(
                            color: Colors.grey.withValues(alpha: 0.06),
                            borderRadius: BorderRadius.circular(10),
                          ),
                          child: Text(
                            _connected
                                ? 'Connected to ${_hostCtrl.text}:${_portCtrl.text}. Waiting for MODBUS/REQ or MODBUS/RES traffic (add/poll a device or send a register read/write)...'
                                : 'Broker is disconnected. Click Connect above to monitor live MQTT/Modbus frames.',
                            style: TextStyle(
                                fontSize: 12, color: Colors.grey.shade600),
                          ),
                        )
                      else
                        ListView.separated(
                          shrinkWrap: true,
                          physics: const NeverScrollableScrollPhysics(),
                          itemCount: _logs.length > 30 ? 30 : _logs.length,
                          separatorBuilder: (_, __) => const Divider(height: 1),
                          itemBuilder: (ctx, i) {
                            final l = _logs[i];
                            final isOut = l['direction'] == 'OUT';
                            final kind = (l['kind'] ?? '').toString();
                            final badgeColor = kind == 'FOREIGN_REQ'
                                ? Colors.purple
                                : (isOut
                                    ? const Color(0xFF0284C7)
                                    : const Color(0xFF059669));
                            return Padding(
                              padding: const EdgeInsets.symmetric(vertical: 8),
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Row(
                                    children: [
                                      Container(
                                        padding: const EdgeInsets.symmetric(
                                            horizontal: 6, vertical: 2),
                                        decoration: BoxDecoration(
                                          color: badgeColor.withValues(
                                              alpha: 0.14),
                                          borderRadius:
                                              BorderRadius.circular(4),
                                        ),
                                        child: Text(
                                          '${l['direction']} • $kind',
                                          style: TextStyle(
                                            fontSize: 10,
                                            fontWeight: FontWeight.bold,
                                            color: badgeColor,
                                          ),
                                        ),
                                      ),
                                      const SizedBox(width: 8),
                                      Expanded(
                                        child: Text(
                                          (l['topic'] ?? '').toString(),
                                          style: const TextStyle(
                                            fontFamily: 'monospace',
                                            fontSize: 11,
                                            fontWeight: FontWeight.w600,
                                          ),
                                          overflow: TextOverflow.ellipsis,
                                        ),
                                      ),
                                      if (l['rttMs'] != null)
                                        Text(
                                          '${l['rttMs']} ms',
                                          style: const TextStyle(
                                              fontSize: 11,
                                              fontWeight: FontWeight.w600,
                                              color: Color(0xFF059669)),
                                        ),
                                    ],
                                  ),
                                  const SizedBox(height: 4),
                                  Text(
                                    (l['decodedSummary'] ?? '').toString(),
                                    style: const TextStyle(fontSize: 12),
                                  ),
                                  const SizedBox(height: 2),
                                  SelectableText(
                                    'HEX: ${l['hex'] ?? ''}',
                                    style: TextStyle(
                                      fontFamily: 'monospace',
                                      fontSize: 11,
                                      color: Colors.grey.shade600,
                                    ),
                                  ),
                                  if (l['textPreview'] != null)
                                    SelectableText(
                                      'TEXT/JSON: ${l['textPreview']}',
                                      style: TextStyle(
                                        fontFamily: 'monospace',
                                        fontSize: 11,
                                        color: Colors.teal.shade700,
                                      ),
                                    ),
                                ],
                              ),
                            );
                          },
                        ),
                    ],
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
