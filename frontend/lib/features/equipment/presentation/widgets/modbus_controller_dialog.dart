import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'package:saark_bms_frontend/features/auth/state/auth_provider.dart';
import 'sensor_slots_picker.dart';

Future<bool> showModbusControllerDialog(
  BuildContext context, {
  required String towerId,
  String? locationBreadcrumb,
  Map<String, dynamic>? existing,
}) async {
  final isMobile = MediaQuery.of(context).size.width < 640;

  if (isMobile) {
    final res = await Navigator.of(context).push<bool>(
      MaterialPageRoute(
        fullscreenDialog: true,
        builder: (ctx) => Scaffold(
          appBar: AppBar(
            title: Text(
              existing == null
                  ? 'Add Modbus Controller'
                  : 'Edit Modbus Controller',
              style: const TextStyle(fontSize: 17, fontWeight: FontWeight.bold),
            ),
          ),
          body: _ModbusControllerFormBody(
            towerId: towerId,
            locationBreadcrumb: locationBreadcrumb,
            existing: existing,
            isFullPage: true,
          ),
        ),
      ),
    );
    return res == true;
  }

  final res = await showDialog<bool>(
    context: context,
    builder: (ctx) => Dialog(
      insetPadding: const EdgeInsets.symmetric(horizontal: 20, vertical: 24),
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
      child: ConstrainedBox(
        constraints: const BoxConstraints(maxWidth: 680),
        child: _ModbusControllerFormBody(
          towerId: towerId,
          locationBreadcrumb: locationBreadcrumb,
          existing: existing,
          isFullPage: false,
        ),
      ),
    ),
  );
  return res == true;
}

class _ModbusControllerFormBody extends StatefulWidget {
  final String towerId;
  final String? locationBreadcrumb;
  final Map<String, dynamic>? existing;
  final bool isFullPage;

  const _ModbusControllerFormBody({
    required this.towerId,
    this.locationBreadcrumb,
    this.existing,
    required this.isFullPage,
  });

  @override
  State<_ModbusControllerFormBody> createState() =>
      _ModbusControllerFormBodyState();
}

class _ModbusControllerFormBodyState extends State<_ModbusControllerFormBody> {
  final _formKey = GlobalKey<FormState>();
  late final TextEditingController _macCtrl;
  late final TextEditingController _topicCtrl;
  late final TextEditingController _nameCtrl;
  late final TextEditingController _slaveCtrl;
  late final TextEditingController _intervalCtrl;
  late final TextEditingController _dataAddrCtrl;
  late final TextEditingController _regCountCtrl;
  late final TextEditingController _baudCtrl;
  late final TextEditingController _dataBitsCtrl;
  late final TextEditingController _parityCtrl;
  late final TextEditingController _stopBitsCtrl;
  late final TextEditingController _pollTimeoutSecCtrl;
  late final TextEditingController _lateGraceSecCtrl;
  late final TextEditingController _pollingIntervalMsCtrl;
  late final TextEditingController _offlineRecoveryMsCtrl;
  late final TextEditingController _manualReadTimeoutSecCtrl;
  late final TextEditingController _writeAckTimeoutSecCtrl;
  late final TextEditingController _writeVerifyTimeoutSecCtrl;
  late final TextEditingController _failThreshCtrl;
  late final TextEditingController _maxOfflineMsCtrl;
  late final TextEditingController _staleAfterMsCtrl;
  late final TextEditingController _recovSuccessThreshCtrl;

  late bool _autoPolling;
  late List<Map<String, dynamic>> _slots;
  bool _submitting = false;
  late String _initialMac;
  late String _initialTopic;

  @override
  void initState() {
    super.initState();
    final e = widget.existing;
    _initialMac = (e?['macAddress'] ?? e?['masterAddress'] ?? '').toString().trim();
    _initialTopic = (e?['topicDeviceId'] ?? '').toString().trim();
    _macCtrl = TextEditingController(text: _initialMac);
    _topicCtrl = TextEditingController(text: _initialTopic);
    _nameCtrl = TextEditingController(text: (e?['name'] ?? '').toString());
    _slaveCtrl =
        TextEditingController(text: (e?['slaveAddress'] ?? '1').toString());
    _intervalCtrl = TextEditingController(
        text: (e?['fetchingInterval'] ?? 10000).toString());
    _dataAddrCtrl =
        TextEditingController(text: (e?['dataAddress'] ?? '150').toString());
    _regCountCtrl =
        TextEditingController(text: (e?['registerCount'] ?? 79).toString());
    _baudCtrl =
        TextEditingController(text: (e?['baudrate'] ?? 9600).toString());
    _dataBitsCtrl =
        TextEditingController(text: (e?['dataBits'] ?? 8).toString());
    _parityCtrl = TextEditingController(text: (e?['parity'] ?? 0).toString());
    _stopBitsCtrl =
        TextEditingController(text: (e?['stopBits'] ?? 1).toString());
    String msToSecText(dynamic msVal) {
      final n = (msVal as num?)?.toDouble();
      if (n == null) return '';
      final sec = n / 1000.0;
      return sec == sec.roundToDouble() ? sec.toInt().toString() : sec.toStringAsFixed(1);
    }
    _pollTimeoutSecCtrl = TextEditingController(text: msToSecText(e?['pollResponseTimeoutMs']));
    _lateGraceSecCtrl = TextEditingController(text: msToSecText(e?['lateResponseGraceMs']));
    _pollingIntervalMsCtrl = TextEditingController(text: e?['pollingIntervalMs']?.toString() ?? '');
    _offlineRecoveryMsCtrl = TextEditingController(text: e?['offlineRecoveryIntervalMs']?.toString() ?? '');
    _manualReadTimeoutSecCtrl = TextEditingController(text: msToSecText(e?['manualReadTimeoutMs']));
    _writeAckTimeoutSecCtrl = TextEditingController(text: msToSecText(e?['writeAckTimeoutMs']));
    _writeVerifyTimeoutSecCtrl = TextEditingController(text: msToSecText(e?['writeVerificationTimeoutMs']));
    _failThreshCtrl = TextEditingController(text: e?['offlineFailureThreshold']?.toString() ?? '');
    _maxOfflineMsCtrl = TextEditingController(text: e?['maxOfflineRecoveryIntervalMs']?.toString() ?? '');
    _staleAfterMsCtrl = TextEditingController(text: e?['dataStaleAfterMs']?.toString() ?? '');
    _recovSuccessThreshCtrl = TextEditingController(text: e?['recoverySuccessThreshold']?.toString() ?? '');
    _autoPolling = e?['autoPolling'] ?? true;
    _slots = SensorSlotsHelper.defaultEightSlots(e?['sensorSlots']);
  }

  @override
  void dispose() {
    _macCtrl.dispose();
    _topicCtrl.dispose();
    _nameCtrl.dispose();
    _slaveCtrl.dispose();
    _intervalCtrl.dispose();
    _dataAddrCtrl.dispose();
    _regCountCtrl.dispose();
    _baudCtrl.dispose();
    _dataBitsCtrl.dispose();
    _parityCtrl.dispose();
    _stopBitsCtrl.dispose();
    _pollTimeoutSecCtrl.dispose();
    _lateGraceSecCtrl.dispose();
    _pollingIntervalMsCtrl.dispose();
    _offlineRecoveryMsCtrl.dispose();
    _manualReadTimeoutSecCtrl.dispose();
    _writeAckTimeoutSecCtrl.dispose();
    _writeVerifyTimeoutSecCtrl.dispose();
    _failThreshCtrl.dispose();
    _maxOfflineMsCtrl.dispose();
    _staleAfterMsCtrl.dispose();
    _recovSuccessThreshCtrl.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    if (!_formKey.currentState!.validate()) return;
    setState(() => _submitting = true);
    final nextMac = _macCtrl.text.trim();
    final rawTopic = _topicCtrl.text.trim();
    final effectiveTopic = rawTopic.isEmpty ||
            (widget.existing != null &&
                rawTopic == _initialTopic &&
                _initialTopic == _initialMac &&
                nextMac != _initialMac)
        ? nextMac
        : rawTopic;
    int? parseSecToMs(TextEditingController c) {
      final raw = c.text.trim();
      if (raw.isEmpty) return null;
      final sec = double.tryParse(raw);
      if (sec == null) return null;
      return (sec * 1000).round();
    }
    int? parseOptInt(TextEditingController c) {
      final raw = c.text.trim();
      if (raw.isEmpty) return null;
      return int.tryParse(raw);
    }
    final body = {
      'towerId': widget.towerId,
      'name': _nameCtrl.text.trim(),
      'deviceType': 'Modbus Controller',
      'macAddress': nextMac,
      'topicDeviceId': effectiveTopic,
      'slaveAddress': _slaveCtrl.text.trim(),
      'fetchingInterval': int.parse(_intervalCtrl.text.trim()),
      'fetchingIntervalUnit': 'milliseconds',
      'dataAddress': _dataAddrCtrl.text.trim(),
      'registerCount': int.parse(_regCountCtrl.text.trim()),
      'baudrate': int.tryParse(_baudCtrl.text.trim()) ?? 9600,
      'dataBits': int.tryParse(_dataBitsCtrl.text.trim()) ?? 8,
      'parity': int.tryParse(_parityCtrl.text.trim()) ?? 0,
      'stopBits': int.tryParse(_stopBitsCtrl.text.trim()) ?? 1,
      'pollResponseTimeoutMs': parseSecToMs(_pollTimeoutSecCtrl),
      'lateResponseGraceMs': parseSecToMs(_lateGraceSecCtrl),
      'pollingIntervalMs': parseOptInt(_pollingIntervalMsCtrl),
      'offlineRecoveryIntervalMs': parseOptInt(_offlineRecoveryMsCtrl),
      'manualReadTimeoutMs': parseSecToMs(_manualReadTimeoutSecCtrl),
      'writeAckTimeoutMs': parseSecToMs(_writeAckTimeoutSecCtrl),
      'writeVerificationTimeoutMs': parseSecToMs(_writeVerifyTimeoutSecCtrl),
      'offlineFailureThreshold': parseOptInt(_failThreshCtrl),
      'maxOfflineRecoveryIntervalMs': parseOptInt(_maxOfflineMsCtrl),
      'dataStaleAfterMs': parseOptInt(_staleAfterMsCtrl),
      'recoverySuccessThreshold': parseOptInt(_recovSuccessThreshCtrl),
      'autoPolling': _autoPolling,
      'sensorSlots': SensorSlotsHelper.buildPayload(_slots),
      'isEnabled': true,
    };
    try {
      final api = context.read<AuthProvider>().api;
      if (widget.existing == null) {
        await api.post('/devices', body);
      } else {
        await api.patch('/devices/${widget.existing!['id']}', body);
      }
      if (mounted) Navigator.pop(context, true);
    } catch (e) {
      if (mounted) {
        setState(() => _submitting = false);
        ScaffoldMessenger.of(context)
            .showSnackBar(SnackBar(content: Text(e.toString())));
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final intervalText = _intervalCtrl.text.trim().isEmpty
        ? '10000'
        : _intervalCtrl.text.trim();
    final isMobile = widget.isFullPage;

    final macField = _labeledField(
      label: 'MAC Address / Controller ID *',
      child: TextFormField(
        controller: _macCtrl,
        decoration: const InputDecoration(
          hintText: 'SE-20261008001 or AA:BB:CC:DD:EE:FF',
          isDense: true,
        ),
        validator: (v) => (v == null || v.trim().isEmpty) ? 'Required' : null,
      ),
    );
    final topicField = _labeledField(
      label: 'Topic Device ID (optional)',
      child: TextFormField(
        controller: _topicCtrl,
        decoration: const InputDecoration(
          hintText: 'Auto from MAC if empty',
          isDense: true,
        ),
      ),
    );
    final nameField = _labeledField(
      label: 'Device Name *',
      child: TextFormField(
        controller: _nameCtrl,
        decoration: const InputDecoration(
          hintText: 'Water Meter 01',
          isDense: true,
        ),
        validator: (v) => (v == null || v.trim().isEmpty) ? 'Required' : null,
      ),
    );
    final slaveField = _labeledField(
      label: 'Slave Address (1–247) *',
      child: TextFormField(
        controller: _slaveCtrl,
        keyboardType: TextInputType.number,
        decoration: const InputDecoration(isDense: true),
        validator: (v) {
          final n = int.tryParse((v ?? '').trim());
          if (n == null || n < 1 || n > 247) return 'Enter 1–247';
          return null;
        },
      ),
    );
    final intervalField = _labeledField(
      label: 'Fetching Interval (ms) *',
      child: TextFormField(
        controller: _intervalCtrl,
        keyboardType: TextInputType.number,
        onChanged: (_) => setState(() {}),
        decoration: const InputDecoration(isDense: true),
        validator: (v) =>
            (int.tryParse((v ?? '').trim()) ?? 0) <= 0 ? 'Must be > 0' : null,
      ),
    );
    final dataAddrField = _labeledField(
      label: 'Data Address *',
      child: TextFormField(
        controller: _dataAddrCtrl,
        keyboardType: TextInputType.number,
        decoration: const InputDecoration(isDense: true),
        validator: (v) => (v == null || v.trim().isEmpty) ? 'Required' : null,
      ),
    );
    final regCountField = _labeledField(
      label: 'Register Count *',
      child: TextFormField(
        controller: _regCountCtrl,
        keyboardType: TextInputType.number,
        decoration: const InputDecoration(isDense: true),
        validator: (v) =>
            (int.tryParse((v ?? '').trim()) ?? 0) <= 0 ? 'Must be > 0' : null,
      ),
    );

    return SingleChildScrollView(
      padding: EdgeInsets.all(isMobile ? 16 : 24),
      child: Form(
        key: _formKey,
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            if (!isMobile) ...[
              Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          widget.existing == null
                              ? 'Add Modbus Controller Device'
                              : 'Edit Modbus Controller Device',
                          style: Theme.of(context)
                              .textTheme
                              .titleLarge
                              ?.copyWith(fontWeight: FontWeight.bold),
                        ),
                        const SizedBox(height: 4),
                        Text(
                          'Configure MAC/Device ID, Slave Address, Master Polling Interval, and 8-Channel Sensors.',
                          style: TextStyle(
                              fontSize: 12, color: Colors.grey.shade600),
                        ),
                      ],
                    ),
                  ),
                  IconButton(
                    onPressed: () => Navigator.pop(context, false),
                    icon: const Icon(Icons.close),
                  ),
                ],
              ),
              const SizedBox(height: 10),
            ] else ...[
              Text(
                'Configure MAC/Device ID, Slave Address, Master Polling Interval, and 8-Channel Sensors.',
                style: TextStyle(fontSize: 12, color: Colors.grey.shade600),
              ),
              const SizedBox(height: 10),
            ],

            if (widget.locationBreadcrumb != null) ...[
              Container(
                padding:
                    const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
                decoration: BoxDecoration(
                  color: const Color(0xFF10B981).withValues(alpha: 0.10),
                  borderRadius: BorderRadius.circular(8),
                ),
                child: Row(
                  children: [
                    const Icon(Icons.location_on_outlined,
                        size: 16, color: Color(0xFF10B981)),
                    const SizedBox(width: 8),
                    Expanded(
                      child: Text(
                        widget.locationBreadcrumb!,
                        style: const TextStyle(
                            fontSize: 12, fontWeight: FontWeight.w600),
                      ),
                    ),
                  ],
                ),
              ),
              const SizedBox(height: 14),
            ],

            if (isMobile) ...[
              macField,
              const SizedBox(height: 12),
              topicField,
              const SizedBox(height: 12),
              nameField,
              const SizedBox(height: 12),
              Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Expanded(child: slaveField),
                  const SizedBox(width: 12),
                  Expanded(child: intervalField),
                ],
              ),
              const SizedBox(height: 12),
              Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Expanded(child: dataAddrField),
                  const SizedBox(width: 12),
                  Expanded(child: regCountField),
                ],
              ),
            ] else ...[
              Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Expanded(child: macField),
                  const SizedBox(width: 14),
                  Expanded(child: topicField),
                ],
              ),
              const SizedBox(height: 12),
              Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Expanded(child: nameField),
                  const SizedBox(width: 14),
                  Expanded(child: slaveField),
                ],
              ),
              const SizedBox(height: 12),
              Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Expanded(flex: 2, child: intervalField),
                  const SizedBox(width: 12),
                  Expanded(child: dataAddrField),
                  const SizedBox(width: 12),
                  Expanded(child: regCountField),
                ],
              ),
            ],
            const SizedBox(height: 14),

            // Serial Settings Box
            Container(
              padding: const EdgeInsets.all(12),
              decoration: BoxDecoration(
                color: Theme.of(context)
                    .colorScheme
                    .surfaceContainerHighest
                    .withValues(alpha: 0.45),
                borderRadius: BorderRadius.circular(10),
              ),
              child: isMobile
                  ? Column(
                      children: [
                        Row(children: [
                          Expanded(
                            child: _labeledField(
                              label: 'Baudrate',
                              small: true,
                              child: TextFormField(
                                controller: _baudCtrl,
                                keyboardType: TextInputType.number,
                                decoration:
                                    const InputDecoration(isDense: true),
                              ),
                            ),
                          ),
                          const SizedBox(width: 10),
                          Expanded(
                            child: _labeledField(
                              label: 'Data Bits',
                              small: true,
                              child: TextFormField(
                                controller: _dataBitsCtrl,
                                keyboardType: TextInputType.number,
                                decoration:
                                    const InputDecoration(isDense: true),
                              ),
                            ),
                          ),
                        ]),
                        const SizedBox(height: 10),
                        Row(children: [
                          Expanded(
                            child: _labeledField(
                              label: 'Parity',
                              small: true,
                              child: TextFormField(
                                controller: _parityCtrl,
                                keyboardType: TextInputType.number,
                                decoration:
                                    const InputDecoration(isDense: true),
                              ),
                            ),
                          ),
                          const SizedBox(width: 10),
                          Expanded(
                            child: _labeledField(
                              label: 'Stop Bits',
                              small: true,
                              child: TextFormField(
                                controller: _stopBitsCtrl,
                                keyboardType: TextInputType.number,
                                decoration:
                                    const InputDecoration(isDense: true),
                              ),
                            ),
                          ),
                        ]),
                      ],
                    )
                  : Row(
                      children: [
                        Expanded(
                          child: _labeledField(
                            label: 'Baudrate',
                            small: true,
                            child: TextFormField(
                              controller: _baudCtrl,
                              keyboardType: TextInputType.number,
                              decoration: const InputDecoration(isDense: true),
                            ),
                          ),
                        ),
                        const SizedBox(width: 10),
                        Expanded(
                          child: _labeledField(
                            label: 'Data Bits',
                            small: true,
                            child: TextFormField(
                              controller: _dataBitsCtrl,
                              keyboardType: TextInputType.number,
                              decoration: const InputDecoration(isDense: true),
                            ),
                          ),
                        ),
                        const SizedBox(width: 10),
                        Expanded(
                          child: _labeledField(
                            label: 'Parity',
                            small: true,
                            child: TextFormField(
                              controller: _parityCtrl,
                              keyboardType: TextInputType.number,
                              decoration: const InputDecoration(isDense: true),
                            ),
                          ),
                        ),
                        const SizedBox(width: 10),
                        Expanded(
                          child: _labeledField(
                            label: 'Stop Bits',
                            small: true,
                            child: TextFormField(
                              controller: _stopBitsCtrl,
                              keyboardType: TextInputType.number,
                              decoration: const InputDecoration(isDense: true),
                            ),
                          ),
                        ),
                      ],
                    ),
            ),
            const SizedBox(height: 10),

            // Auto Polling checkbox
            InkWell(
              onTap: () => setState(() => _autoPolling = !_autoPolling),
              child: Row(
                children: [
                  Checkbox(
                    value: _autoPolling,
                    onChanged: (v) =>
                        setState(() => _autoPolling = v ?? true),
                  ),
                  Expanded(
                    child: Text(
                      'Enable Automatic Modbus Master Polling (sends FC03 every $intervalText ms)',
                      style: const TextStyle(
                          fontSize: 13, fontWeight: FontWeight.w500),
                    ),
                  ),
                ],
              ),
            ),
            const SizedBox(height: 12),

            // Per-Slave Communication Timing (Basic + Advanced)
            Builder(
              builder: (context) {
                final eff = widget.existing?['effectiveTiming'] as Map?;
                final effPollMs = (eff?['pollResponseTimeoutMs'] as num?)?.toInt() ?? 10000;
                final effGraceMs = (eff?['lateResponseGraceMs'] as num?)?.toInt() ?? 2000;
                final customPollMs = double.tryParse(_pollTimeoutSecCtrl.text.trim()) != null
                    ? (double.parse(_pollTimeoutSecCtrl.text.trim()) * 1000).round()
                    : effPollMs;
                final customGraceMs = double.tryParse(_lateGraceSecCtrl.text.trim()) != null
                    ? (double.parse(_lateGraceSecCtrl.text.trim()) * 1000).round()
                    : effGraceMs;
                final maxWaitSec = ((customPollMs + customGraceMs) / 1000.0).toStringAsFixed(1);
                return Container(
                  padding: const EdgeInsets.all(12),
                  decoration: BoxDecoration(
                    color: Colors.blueGrey.withValues(alpha: 0.05),
                    borderRadius: BorderRadius.circular(10),
                    border: Border.all(color: Colors.blueGrey.withValues(alpha: 0.25)),
                  ),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Row(
                        children: [
                          const Expanded(
                            child: Text(
                              'Communication Timing (Per-Slave)',
                              style: TextStyle(fontSize: 13, fontWeight: FontWeight.bold),
                            ),
                          ),
                          TextButton(
                            onPressed: () => setState(() {
                              _pollTimeoutSecCtrl.clear();
                              _lateGraceSecCtrl.clear();
                              _pollingIntervalMsCtrl.clear();
                              _offlineRecoveryMsCtrl.clear();
                              _manualReadTimeoutSecCtrl.clear();
                              _writeAckTimeoutSecCtrl.clear();
                              _writeVerifyTimeoutSecCtrl.clear();
                              _failThreshCtrl.clear();
                              _maxOfflineMsCtrl.clear();
                              _staleAfterMsCtrl.clear();
                              _recovSuccessThreshCtrl.clear();
                            }),
                            child: const Text('Restore Inherited', style: TextStyle(fontSize: 12)),
                          ),
                        ],
                      ),
                      const SizedBox(height: 6),
                      _labeledField(
                        label: 'Request Response Timeout (seconds, blank = inherited ${(effPollMs / 1000).toStringAsFixed(1)}s)',
                        small: true,
                        child: TextFormField(
                          controller: _pollTimeoutSecCtrl,
                          keyboardType: const TextInputType.numberWithOptions(decimal: true),
                          onChanged: (_) => setState(() {}),
                          decoration: InputDecoration(
                            hintText: 'Inherited: ${(effPollMs / 1000).toStringAsFixed(1)} s',
                            isDense: true,
                          ),
                          validator: (v) {
                            if (v == null || v.trim().isEmpty) return null;
                            final s = double.tryParse(v.trim());
                            if (s == null || s < 0.5 || s > 60) return '0.5–60 s';
                            return null;
                          },
                        ),
                      ),
                      const SizedBox(height: 6),
                      Text(
                        'Normal Deadline: ${(customPollMs / 1000).toStringAsFixed(1)}s • Grace: ${(customGraceMs / 1000).toStringAsFixed(1)}s • Max Waiting Window: ${maxWaitSec}s',
                        style: TextStyle(fontSize: 11, color: Colors.grey.shade700),
                      ),
                      ExpansionTile(
                        tilePadding: EdgeInsets.zero,
                        title: const Text('Advanced Timing Overrides', style: TextStyle(fontSize: 12, fontWeight: FontWeight.w600)),
                        children: [
                          Row(
                            children: [
                              Expanded(
                                child: _labeledField(
                                  label: 'Late Grace (s)',
                                  small: true,
                                  child: TextFormField(
                                    controller: _lateGraceSecCtrl,
                                    keyboardType: const TextInputType.numberWithOptions(decimal: true),
                                    onChanged: (_) => setState(() {}),
                                    decoration: InputDecoration(hintText: (effGraceMs / 1000).toStringAsFixed(1), isDense: true),
                                    validator: (v) {
                                      if (v == null || v.trim().isEmpty) return null;
                                      final s = double.tryParse(v.trim());
                                      if (s == null || s < 0 || s > 15) return '0–15 s';
                                      return null;
                                    },
                                  ),
                                ),
                              ),
                              const SizedBox(width: 8),
                              Expanded(
                                child: _labeledField(
                                  label: 'Manual Read (s)',
                                  small: true,
                                  child: TextFormField(
                                    controller: _manualReadTimeoutSecCtrl,
                                    keyboardType: const TextInputType.numberWithOptions(decimal: true),
                                    decoration: const InputDecoration(hintText: 'Inherited', isDense: true),
                                    validator: (v) {
                                      if (v == null || v.trim().isEmpty) return null;
                                      final s = double.tryParse(v.trim());
                                      if (s == null || s < 0.5 || s > 60) return '0.5–60 s';
                                      return null;
                                    },
                                  ),
                                ),
                              ),
                            ],
                          ),
                          const SizedBox(height: 8),
                          Row(
                            children: [
                              Expanded(
                                child: _labeledField(
                                  label: 'Write ACK (s)',
                                  small: true,
                                  child: TextFormField(
                                    controller: _writeAckTimeoutSecCtrl,
                                    keyboardType: const TextInputType.numberWithOptions(decimal: true),
                                    decoration: const InputDecoration(hintText: 'Inherited', isDense: true),
                                    validator: (v) {
                                      if (v == null || v.trim().isEmpty) return null;
                                      final s = double.tryParse(v.trim());
                                      if (s == null || s < 0.5 || s > 60) return '0.5–60 s';
                                      return null;
                                    },
                                  ),
                                ),
                              ),
                              const SizedBox(width: 8),
                              Expanded(
                                child: _labeledField(
                                  label: 'Write Verify (s)',
                                  small: true,
                                  child: TextFormField(
                                    controller: _writeVerifyTimeoutSecCtrl,
                                    keyboardType: const TextInputType.numberWithOptions(decimal: true),
                                    decoration: const InputDecoration(hintText: 'Inherited', isDense: true),
                                    validator: (v) {
                                      if (v == null || v.trim().isEmpty) return null;
                                      final s = double.tryParse(v.trim());
                                      if (s == null || s < 0.5 || s > 60) return '0.5–60 s';
                                      return null;
                                    },
                                  ),
                                ),
                              ),
                            ],
                          ),
                          const SizedBox(height: 8),
                          Row(
                            children: [
                              Expanded(
                                child: _labeledField(
                                  label: 'Polling Interval (ms)',
                                  small: true,
                                  child: TextFormField(
                                    controller: _pollingIntervalMsCtrl,
                                    keyboardType: TextInputType.number,
                                    decoration: const InputDecoration(hintText: 'Inherited', isDense: true),
                                    validator: (v) {
                                      if (v == null || v.trim().isEmpty) return null;
                                      final n = int.tryParse(v.trim());
                                      if (n == null || n < 100 || n > 300000) return '100–300000';
                                      return null;
                                    },
                                  ),
                                ),
                              ),
                              const SizedBox(width: 8),
                              Expanded(
                                child: _labeledField(
                                  label: 'Offline Recovery (ms)',
                                  small: true,
                                  child: TextFormField(
                                    controller: _offlineRecoveryMsCtrl,
                                    keyboardType: TextInputType.number,
                                    decoration: const InputDecoration(hintText: '15000', isDense: true),
                                    validator: (v) {
                                      if (v == null || v.trim().isEmpty) return null;
                                      final n = int.tryParse(v.trim());
                                      if (n == null || n < 1000 || n > 300000) return '1000–300000';
                                      return null;
                                    },
                                  ),
                                ),
                              ),
                            ],
                          ),
                          const SizedBox(height: 8),
                          Row(
                            children: [
                              Expanded(
                                child: _labeledField(
                                  label: 'Offline Failures',
                                  small: true,
                                  child: TextFormField(
                                    controller: _failThreshCtrl,
                                    keyboardType: TextInputType.number,
                                    decoration: const InputDecoration(hintText: '3', isDense: true),
                                    validator: (v) {
                                      if (v == null || v.trim().isEmpty) return null;
                                      final n = int.tryParse(v.trim());
                                      if (n == null || n < 1 || n > 20) return '1–20';
                                      return null;
                                    },
                                  ),
                                ),
                              ),
                              const SizedBox(width: 8),
                              Expanded(
                                child: _labeledField(
                                  label: 'Max Recovery (ms)',
                                  small: true,
                                  child: TextFormField(
                                    controller: _maxOfflineMsCtrl,
                                    keyboardType: TextInputType.number,
                                    decoration: const InputDecoration(hintText: '120000', isDense: true),
                                    validator: (v) {
                                      if (v == null || v.trim().isEmpty) return null;
                                      final n = int.tryParse(v.trim());
                                      if (n == null || n < 5000 || n > 600000) return '5000–600000';
                                      return null;
                                    },
                                  ),
                                ),
                              ),
                            ],
                          ),
                          const SizedBox(height: 8),
                          Row(
                            children: [
                              Expanded(
                                child: _labeledField(
                                  label: 'Freshness / Stale (ms)',
                                  small: true,
                                  child: TextFormField(
                                    controller: _staleAfterMsCtrl,
                                    keyboardType: TextInputType.number,
                                    decoration: const InputDecoration(hintText: '30000', isDense: true),
                                    validator: (v) {
                                      if (v == null || v.trim().isEmpty) return null;
                                      final n = int.tryParse(v.trim());
                                      if (n == null || n < 2000 || n > 600000) return '2000–600000';
                                      return null;
                                    },
                                  ),
                                ),
                              ),
                              const SizedBox(width: 8),
                              Expanded(
                                child: _labeledField(
                                  label: 'Recovery Successes',
                                  small: true,
                                  child: TextFormField(
                                    controller: _recovSuccessThreshCtrl,
                                    keyboardType: TextInputType.number,
                                    decoration: const InputDecoration(hintText: '1', isDense: true),
                                    validator: (v) {
                                      if (v == null || v.trim().isEmpty) return null;
                                      final n = int.tryParse(v.trim());
                                      if (n == null || n < 1 || n > 10) return '1–10';
                                      return null;
                                    },
                                  ),
                                ),
                              ),
                            ],
                          ),
                        ],
                      ),
                    ],
                  ),
                );
              },
            ),
            const SizedBox(height: 12),

            // 8-Channel Sensor Configuration
            SensorSlotsPicker(
              slots: _slots,
              onChanged: () => setState(() {}),
            ),
            const SizedBox(height: 20),

            // Responsive Footer Buttons (never clips on mobile)
            SizedBox(
              width: double.infinity,
              child: Wrap(
                spacing: 10,
                runSpacing: 10,
                alignment:
                    isMobile ? WrapAlignment.start : WrapAlignment.end,
                children: [
                  if (isMobile) ...[
                    SizedBox(
                      width: double.infinity,
                      child: FilledButton(
                        style: FilledButton.styleFrom(
                          backgroundColor: const Color(0xFF0284C7),
                          foregroundColor: Colors.white,
                          padding: const EdgeInsets.symmetric(vertical: 14),
                        ),
                        onPressed: _submitting ? null : _submit,
                        child: Text(
                          _submitting
                              ? 'Saving...'
                              : (widget.existing == null
                                  ? 'Save & Start Master Polling'
                                  : 'Save & Update Controller'),
                        ),
                      ),
                    ),
                    SizedBox(
                      width: double.infinity,
                      child: OutlinedButton(
                        style: OutlinedButton.styleFrom(
                          padding: const EdgeInsets.symmetric(vertical: 13),
                        ),
                        onPressed: () => Navigator.pop(context, false),
                        child: const Text('Cancel'),
                      ),
                    ),
                  ] else ...[
                    OutlinedButton(
                      onPressed: () => Navigator.pop(context, false),
                      child: const Text('Cancel'),
                    ),
                    FilledButton(
                      style: FilledButton.styleFrom(
                        backgroundColor: const Color(0xFF0284C7),
                        foregroundColor: Colors.white,
                        padding: const EdgeInsets.symmetric(
                            horizontal: 18, vertical: 12),
                      ),
                      onPressed: _submitting ? null : _submit,
                      child: Text(
                        _submitting
                            ? 'Saving...'
                            : (widget.existing == null
                                ? 'Save & Start Master Polling'
                                : 'Save & Update Controller'),
                      ),
                    ),
                  ],
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}

Widget _labeledField({
  required String label,
  required Widget child,
  bool small = false,
}) {
  return Column(
    crossAxisAlignment: CrossAxisAlignment.start,
    children: [
      Text(
        label,
        style: TextStyle(
          fontSize: small ? 11 : 12,
          fontWeight: FontWeight.w500,
          color: Colors.grey.shade700,
        ),
      ),
      const SizedBox(height: 5),
      child,
    ],
  );
}
