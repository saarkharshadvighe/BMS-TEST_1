import 'dart:async';
import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../providers/auth_provider.dart';
import '../services/realtime_service.dart';
import '../utils/write_result_helper.dart';

class TankSensorSettingsScreen extends StatefulWidget {
  final String deviceId;
  final Map<String, dynamic> tank;
  final bool simulationMode;
  final VoidCallback onBack;

  const TankSensorSettingsScreen({
    super.key,
    required this.deviceId,
    required this.tank,
    required this.simulationMode,
    required this.onBack,
  });

  @override
  State<TankSensorSettingsScreen> createState() =>
      _TankSensorSettingsScreenState();
}

class _TankSensorSettingsScreenState extends State<TankSensorSettingsScreen> {
  late int _slotNumber;
  late String _sensorType;
  late Map<String, dynamic> _liveSettings;
  bool _saving = false;
  bool _hardwareOnline = false;

  late final TextEditingController _tankNameCtrl;
  late final TextEditingController _tankHeightCtrl;
  late final TextEditingController _lowerLevelCtrl;
  late final TextEditingController _upperLevelCtrl;
  late final TextEditingController _sensorToTankCtrl;
  late final TextEditingController _sensorMaxLimitCtrl;
  int _relayMode = 0;
  int _sensorTypeCode = 0;
  String _commandStage = 'IDLE';
  String? _commandDetail;
  StreamSubscription<Map<String, dynamic>>? _cmdSub;

  @override
  void initState() {
    super.initState();
    _slotNumber = (widget.tank['slotNumber'] as num?)?.toInt() ?? 1;
    _sensorType = (widget.tank['sensorType'] ?? 'Ultrasonic').toString();
    final initial = widget.tank['settings'] is Map
        ? Map<String, dynamic>.from(widget.tank['settings'] as Map)
        : <String, dynamic>{};
    _liveSettings = initial;

    _tankNameCtrl = TextEditingController(
        text: (widget.tank['tankName'] ?? 'Tank $_slotNumber').toString());
    _tankHeightCtrl = TextEditingController(
        text: initial['tankHeightCm'] != null ? '${initial['tankHeightCm']}' : '');
    _lowerLevelCtrl = TextEditingController(
        text: initial['lowerLevel'] != null ? '${initial['lowerLevel']}' : '');
    _upperLevelCtrl = TextEditingController(
        text: initial['upperLevel'] != null ? '${initial['upperLevel']}' : '');
    _sensorToTankCtrl = TextEditingController(
        text: initial['sensorToTankHeightCm'] != null
            ? '${initial['sensorToTankHeightCm']}'
            : '');
    _sensorMaxLimitCtrl = TextEditingController(
        text: initial['sensorMaxLimitCm'] != null
            ? '${initial['sensorMaxLimitCm']}'
            : '');
    _relayMode = (initial['relayControlMode'] as num?)?.toInt() ?? 0;
    _sensorTypeCode = (initial['sensorTypeCode'] as num?)?.toInt() ??
        _codeFromType(_sensorType);
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted) _refresh();
    });
    _cmdSub = RealtimeService.instance.onCommandStatus.listen((event) {
      if (!mounted) return;
      if (event['deviceId']?.toString() != widget.deviceId) return;
      final state = event['state']?.toString() ?? '';
      String mapped;
      switch (state) {
        case 'QUEUED':
          mapped = 'QUEUED';
          break;
        case 'DISPATCHED':
        case 'WAITING_FOR_ACK':
          mapped = 'WRITING';
          break;
        case 'VERIFYING':
          mapped = 'VERIFYING';
          break;
        case 'VERIFIED_SUCCESS':
          mapped = 'VERIFIED_SUCCESS';
          break;
        case 'STATE_UNCERTAIN':
          mapped = 'STATE_UNCERTAIN';
          break;
        case 'PARTIAL_SUCCESS':
          mapped = 'PARTIAL_SUCCESS';
          break;
        default:
          mapped = 'FAILED';
      }
      final reg = event['registerAddress'];
      final reqVal = event['requestedValue'];
      final reason = event['failureReason']?.toString();
      setState(() {
        _commandStage = mapped;
        _commandDetail = reason != null && reason.isNotEmpty
            ? 'Reg $reg -> $reqVal: $reason'
            : 'Reg $reg -> $reqVal ($mapped)';
      });
    });
  }

  @override
  void dispose() {
    _cmdSub?.cancel();
    _tankHeightCtrl.dispose();
    _lowerLevelCtrl.dispose();
    _upperLevelCtrl.dispose();
    _sensorToTankCtrl.dispose();
    _sensorMaxLimitCtrl.dispose();
    super.dispose();
  }

  int _codeFromType(String t) {
    switch (t) {
      case 'Ultrasonic':
        return 1;
      case 'Hydrostatic':
        return 2;
      case 'Float':
        return 3;
      default:
        return 0;
    }
  }

  String _shortType() {
    switch (_sensorTypeCode) {
      case 1:
        return 'US';
      case 2:
        return 'HS';
      case 3:
        return 'FL';
      default:
        switch (_sensorType) {
          case 'Hydrostatic':
            return 'HS';
          case 'Float':
            return 'FL';
          default:
            return 'US';
        }
    }
  }

  Map<String, dynamic> _defaultSettings() => {
        'tankHeightCm': 300,
        'lowerLevel': 50,
        'upperLevel': 90,
        'sensorToTankHeightCm': 20,
        'relayControlMode': 0,
        'sensorTypeCode': _codeFromType(_sensorType),
        'sensorMaxLimitCm': 500,
      };

  Future<void> _refresh() async {
    try {
      final api = context.read<AuthProvider>().api;
      if (!widget.simulationMode) {
        final baseReg = 251 + (_slotNumber - 1) * 10;
        try {
          await api.post('/communication/modbus-command', {
            'deviceId': widget.deviceId,
            'fc': 3,
            'address': baseReg,
            'qtyOrValue': 7,
          });
        } catch (_) {}
      }
      final res = await api.get('/devices/${widget.deviceId}/tanks');
      final isOnline = res['connectionStatus']?.toString() == 'Connected';
      final tanks = List<Map<String, dynamic>>.from(
          (res['tanks'] as List? ?? [])
              .map((e) => Map<String, dynamic>.from(e)));
      final found = tanks.cast<Map<String, dynamic>?>().firstWhere(
            (t) => (t?['slotNumber'] as num?)?.toInt() == _slotNumber,
            orElse: () => null,
          );
      if (mounted) {
        setState(() => _hardwareOnline = isOnline);
      }
      if (found != null && found['settings'] is Map && mounted) {
        final s = Map<String, dynamic>.from(found['settings'] as Map);
        setState(() {
          _liveSettings = s;
          _tankHeightCtrl.text =
              s['tankHeightCm'] != null ? '${s['tankHeightCm']}' : '';
          _lowerLevelCtrl.text =
              s['lowerLevel'] != null ? '${s['lowerLevel']}' : '';
          _upperLevelCtrl.text =
              s['upperLevel'] != null ? '${s['upperLevel']}' : '';
          _sensorToTankCtrl.text = s['sensorToTankHeightCm'] != null
              ? '${s['sensorToTankHeightCm']}'
              : '';
          _sensorMaxLimitCtrl.text =
              s['sensorMaxLimitCm'] != null ? '${s['sensorMaxLimitCm']}' : '';
          _relayMode = (s['relayControlMode'] as num?)?.toInt() ?? 0;
          _sensorTypeCode = (s['sensorTypeCode'] as num?)?.toInt() ?? 0;
        });
      }
      // Recover recent durable command status after navigation/reconnect/restart
      try {
        final cmds = await api.get('/devices/${widget.deviceId}/commands');
        if (cmds is List && cmds.isNotEmpty && mounted) {
          final latest = Map<String, dynamic>.from(cmds.first as Map);
          setState(() {
            _commandStage = (latest['state'] ?? 'IDLE').toString();
            _commandDetail = latest['failureReason']?.toString();
          });
        }
      } catch (_) {}
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context)
          .showSnackBar(SnackBar(content: Text(e.toString())));
    }
  }

  Future<void> _saveField(Map<String, dynamic> patch, String label) async {
    if (_saving) return;
    setState(() {
      _saving = true;
      _commandStage = 'QUEUED';
      _commandDetail = 'Submitting $label...';
    });
    try {
      final api = context.read<AuthProvider>().api;
      final updatedSlot = await api.patch(
        '/devices/${widget.deviceId}/slots/$_slotNumber/settings',
        {
          ...patch,
          'idempotencyKey':
              'ui-${widget.deviceId}-$_slotNumber-${DateTime.now().microsecondsSinceEpoch}',
        },
      );
      if (!mounted) return;
      setState(() {
        if (updatedSlot is Map && updatedSlot['settings'] is Map) {
          _liveSettings =
              Map<String, dynamic>.from(updatedSlot['settings'] as Map);
        }
        if (updatedSlot is Map && updatedSlot['sensorType'] != null) {
          _sensorType = updatedSlot['sensorType'].toString();
        }
        _saving = false;
      });
      final writeResults =
          (updatedSlot is Map && updatedSlot['writeResults'] is List)
              ? (updatedSlot['writeResults'] as List)
              : const [];
      final batchStatus =
          updatedSlot is Map ? updatedSlot['batchStatus']?.toString() : null;
      if (writeResults.isNotEmpty) {
        final first = writeResults.first;
        final wr = first is Map ? first['writeResult'] : null;
        final summary = WriteResultSummary.fromApiResponse(
          wr ?? const {},
          address: first is Map ? (first['address'] as num?)?.toInt() : null,
        );
        if (mounted) {
          setState(() {
            _commandStage = batchStatus == 'PARTIAL_SUCCESS'
                ? 'PARTIAL_SUCCESS'
                : summary.lifecycleStage.toUpperCase();
            _commandDetail = summary.message;
          });
        }
        final prefix =
            batchStatus == 'PARTIAL_SUCCESS' ? 'Partial success: ' : '';
        if (!mounted) return;
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text('$prefix${summary.message}'),
            backgroundColor:
                (summary.isWarning || batchStatus == 'PARTIAL_SUCCESS')
                    ? Colors.orange.shade800
                    : null,
            duration: Duration(seconds: summary.isWarning ? 4 : 2),
          ),
        );
      } else {
        if (!mounted) return;
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text(
                '$label saved as local configuration (awaiting hardware verification)'),
            backgroundColor: Colors.orange.shade800,
            duration: const Duration(seconds: 3),
          ),
        );
      }
      await _refresh();
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context)
          .showSnackBar(SnackBar(content: Text(e.toString())));
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  Future<void> _saveTankName() async {
    final name = _tankNameCtrl.text.trim();
    if (name.isEmpty) return;
    setState(() => _saving = true);
    try {
      final api = context.read<AuthProvider>().api;
      await api.patch(
        '/devices/${widget.deviceId}/tanks/$_slotNumber/name',
        {'tankName': name},
      );
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text('Tank display name updated to "$name"')),
      );
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text('Rename failed: $e'), backgroundColor: Colors.red),
      );
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  Future<void> _resetDefaults() async {
    final defaults = _defaultSettings();
    await _saveField(defaults, 'Default settings');
    if (!mounted) return;
    setState(() {
      _tankHeightCtrl.text = '${defaults['tankHeightCm']}';
      _lowerLevelCtrl.text = '${defaults['lowerLevel']}';
      _upperLevelCtrl.text = '${defaults['upperLevel']}';
      _sensorToTankCtrl.text = '${defaults['sensorToTankHeightCm']}';
      _sensorMaxLimitCtrl.text = '${defaults['sensorMaxLimitCm']}';
      _relayMode = defaults['relayControlMode'] as int;
      _sensorTypeCode = defaults['sensorTypeCode'] as int;
    });
  }

  @override
  Widget build(BuildContext context) {
    final baseReg = 251 + (_slotNumber - 1) * 10;
    final endReg = baseReg + 6;
    final isDark = Theme.of(context).brightness == Brightness.dark;

    return Column(
      children: [
        // Header bar matching reference (responsive Wrap for phone view)
        Container(
          width: double.infinity,
          padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 14),
          decoration: BoxDecoration(
            color: Theme.of(context).colorScheme.surface,
            border: Border(
              bottom: BorderSide(color: Theme.of(context).dividerColor),
            ),
          ),
          child: Wrap(
            spacing: 12,
            runSpacing: 10,
            crossAxisAlignment: WrapCrossAlignment.center,
            alignment: WrapAlignment.spaceBetween,
            children: [
              Row(
                mainAxisSize: MainAxisSize.min,
                children: [
                  OutlinedButton(
                    style: OutlinedButton.styleFrom(
                      minimumSize: const Size(42, 42),
                      padding: EdgeInsets.zero,
                      shape: RoundedRectangleBorder(
                          borderRadius: BorderRadius.circular(10)),
                    ),
                    onPressed: widget.onBack,
                    child: const Icon(Icons.arrow_back, size: 18),
                  ),
                  const SizedBox(width: 12),
                  Flexible(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          'Tank $_slotNumber Settings — ${_shortType()}',
                          style: Theme.of(context)
                              .textTheme
                              .titleLarge
                              ?.copyWith(fontWeight: FontWeight.bold),
                        ),
                        Text(
                          'Dedicated registers Holding_Reg[$baseReg..$endReg]',
                          style: Theme.of(context).textTheme.bodySmall,
                        ),
                      ],
                    ),
                  ),
                ],
              ),
              Wrap(
                spacing: 8,
                runSpacing: 8,
                crossAxisAlignment: WrapCrossAlignment.center,
                children: [
                  if (_commandStage != 'IDLE')
                    Chip(
                      label: Text(
                        _commandDetail != null
                            ? '$_commandStage: $_commandDetail'
                            : _commandStage,
                        style: const TextStyle(fontSize: 11),
                      ),
                      visualDensity: VisualDensity.compact,
                    ),
                  Container(
                    padding:
                        const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
                    decoration: BoxDecoration(
                      color: widget.simulationMode
                          ? Colors.teal.withValues(alpha: 0.14)
                          : _hardwareOnline
                              ? Colors.green.withValues(alpha: 0.12)
                              : Colors.red.withValues(alpha: 0.10),
                      borderRadius: BorderRadius.circular(20),
                      border: Border.all(
                        color: widget.simulationMode
                            ? Colors.teal.withValues(alpha: 0.4)
                            : _hardwareOnline
                                ? Colors.green.withValues(alpha: 0.4)
                                : Colors.red.withValues(alpha: 0.35),
                      ),
                    ),
                    child: Row(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        Icon(
                          Icons.circle,
                          size: 8,
                          color: widget.simulationMode
                              ? Colors.teal
                              : _hardwareOnline
                                  ? Colors.green
                                  : Colors.red,
                        ),
                        const SizedBox(width: 6),
                        Text(
                          widget.simulationMode
                              ? 'Simulated'
                              : _hardwareOnline
                                  ? 'Live'
                                  : 'Offline',
                          style: TextStyle(
                            fontSize: 12,
                            fontWeight: FontWeight.w600,
                            color: widget.simulationMode
                                ? Colors.teal
                                : _hardwareOnline
                                    ? Colors.green.shade700
                                    : Colors.red.shade700,
                          ),
                        ),
                      ],
                    ),
                  ),
                  OutlinedButton.icon(
                    onPressed: _saving ? null : _refresh,
                    icon: const Icon(Icons.refresh, size: 16),
                    label: const Text('Refresh'),
                  ),
                  OutlinedButton.icon(
                    style: OutlinedButton.styleFrom(
                      foregroundColor: Colors.red.shade600,
                      side:
                          BorderSide(color: Colors.red.withValues(alpha: 0.35)),
                    ),
                    onPressed: _saving ? null : _resetDefaults,
                    icon: const Icon(Icons.restart_alt, size: 16),
                    label: const Text('Reset'),
                  ),
                ],
              ),
            ],
          ),
        ),

        // 2-column grid of 7 parameter cards
        Expanded(
          child: Container(
            color: isDark ? null : const Color(0xFFF8FAFC),
            child: LayoutBuilder(
              builder: (ctx, constraints) {
                final twoCols = constraints.maxWidth > 760;
                final cards = <Widget>[
                  _buildNameCard(
                    currentName: (widget.tank['tankName'] ?? 'Tank $_slotNumber').toString(),
                  ),
                  _buildNumberCard(
                    title: 'Tank Height',
                    reg: 'SET_TANK_HEIGHT_$_slotNumber (Holding_Reg[$baseReg])',
                    liveText:
                        'Live: ${_liveSettings['tankHeightCm'] ?? 300} cm',
                    controller: _tankHeightCtrl,
                    onSave: () {
                      final val = int.tryParse(_tankHeightCtrl.text.trim());
                      if (val == null || val <= 0) return;
                      _saveField({'tankHeightCm': val}, 'Tank Height');
                    },
                  ),
                  _buildNumberCard(
                    title: 'Lower Level',
                    reg:
                        'SET_LOWER_LEVEL_TANK_$_slotNumber (Holding_Reg[${baseReg + 1}])',
                    liveText:
                        'Live: ${_liveSettings['lowerLevel'] ?? 50} % / cm',
                    controller: _lowerLevelCtrl,
                    onSave: () {
                      final val = int.tryParse(_lowerLevelCtrl.text.trim());
                      if (val == null || val < 0) return;
                      _saveField({'lowerLevel': val}, 'Lower Level');
                    },
                  ),
                  _buildNumberCard(
                    title: 'Upper Level',
                    reg:
                        'SET_UPPER_LEVEL_TANK_$_slotNumber (Holding_Reg[${baseReg + 2}])',
                    liveText:
                        'Live: ${_liveSettings['upperLevel'] ?? 90} % / cm',
                    controller: _upperLevelCtrl,
                    onSave: () {
                      final val = int.tryParse(_upperLevelCtrl.text.trim());
                      if (val == null || val < 0) return;
                      _saveField({'upperLevel': val}, 'Upper Level');
                    },
                  ),
                  _buildNumberCard(
                    title: 'Sensor-to-Tank Height',
                    reg:
                        'SENSOR_TO_TANK_HEIGHT_CM_$_slotNumber (Holding_Reg[${baseReg + 3}])',
                    liveText:
                        'Live: ${_liveSettings['sensorToTankHeightCm'] ?? 20} cm',
                    controller: _sensorToTankCtrl,
                    onSave: () {
                      final val = int.tryParse(_sensorToTankCtrl.text.trim());
                      if (val == null || val < 0) return;
                      _saveField({'sensorToTankHeightCm': val},
                          'Sensor-to-Tank Height');
                    },
                  ),
                  _buildDropdownCard(
                    title: 'Relay Control Mode',
                    reg:
                        'SET_RELAY_CONTROL_MODE_$_slotNumber (Holding_Reg[${baseReg + 4}])',
                    liveText: 'Live: ${_liveSettings['relayControlMode'] ?? 0}',
                    note:
                        'Placeholder mode codes pending firmware confirmation',
                    value: _relayMode,
                    items: const [
                      DropdownMenuItem(
                          value: 0,
                          child: Text('0 — Manual (Placeholder)',
                              overflow: TextOverflow.ellipsis)),
                      DropdownMenuItem(
                          value: 1,
                          child: Text('1 — Auto (Lower / Upper)',
                              overflow: TextOverflow.ellipsis)),
                      DropdownMenuItem(
                          value: 2,
                          child: Text('2 — Timer',
                              overflow: TextOverflow.ellipsis)),
                    ],
                    onChanged: (v) => setState(() => _relayMode = v ?? 0),
                    onSave: () => _saveField(
                        {'relayControlMode': _relayMode}, 'Relay Control Mode'),
                  ),
                  _buildDropdownCard(
                    title: 'Sensor Type',
                    reg:
                        'SET_SENSOR_TYPE_$_slotNumber (Holding_Reg[${baseReg + 5}])',
                    liveText: 'Live: ${_liveSettings['sensorTypeCode'] ?? 0}',
                    note:
                        'Placeholder sensor type codes pending firmware confirmation',
                    value: _sensorTypeCode,
                    items: const [
                      DropdownMenuItem(
                          value: 0,
                          child: Text('0 — None / Not Connected',
                              overflow: TextOverflow.ellipsis)),
                      DropdownMenuItem(
                          value: 1,
                          child: Text('1 — Ultrasonic',
                              overflow: TextOverflow.ellipsis)),
                      DropdownMenuItem(
                          value: 2,
                          child: Text('2 — Hydrostatic',
                              overflow: TextOverflow.ellipsis)),
                      DropdownMenuItem(
                          value: 3,
                          child: Text('3 — Float',
                              overflow: TextOverflow.ellipsis)),
                    ],
                    onChanged: (v) => setState(() => _sensorTypeCode = v ?? 0),
                    onSave: () => _saveField(
                        {'sensorTypeCode': _sensorTypeCode}, 'Sensor Type'),
                  ),
                  _buildNumberCard(
                    title: 'Sensor Maximum Limit',
                    reg:
                        'SENSOR_MAX_LIMIT_$_slotNumber (Holding_Reg[${baseReg + 6}])',
                    liveText:
                        'Live: ${_liveSettings['sensorMaxLimitCm'] ?? 500} cm',
                    controller: _sensorMaxLimitCtrl,
                    onSave: () {
                      final val = int.tryParse(_sensorMaxLimitCtrl.text.trim());
                      if (val == null || val <= 0) return;
                      _saveField(
                          {'sensorMaxLimitCm': val}, 'Sensor Maximum Limit');
                    },
                  ),
                ];

                if (!twoCols) {
                  return ListView.separated(
                    padding: const EdgeInsets.all(20),
                    itemCount: cards.length,
                    separatorBuilder: (_, __) => const SizedBox(height: 14),
                    itemBuilder: (_, i) => cards[i],
                  );
                }

                // 2-column rows
                final rows = <Widget>[];
                for (var i = 0; i < cards.length; i += 2) {
                  rows.add(
                    Padding(
                      padding: const EdgeInsets.only(bottom: 14),
                      child: Row(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Expanded(child: cards[i]),
                          const SizedBox(width: 14),
                          Expanded(
                            child: i + 1 < cards.length
                                ? cards[i + 1]
                                : const SizedBox.shrink(),
                          ),
                        ],
                      ),
                    ),
                  );
                }
                return ListView(
                  padding: const EdgeInsets.all(20),
                  children: rows,
                );
              },
            ),
          ),
        ),
      ],
    );
  }

  Widget _buildNumberCard({
    required String title,
    required String reg,
    required String liveText,
    required TextEditingController controller,
    required VoidCallback onSave,
  }) {
    return Card(
      elevation: 1,
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(title,
                          style: const TextStyle(
                              fontWeight: FontWeight.bold, fontSize: 15)),
                      const SizedBox(height: 2),
                      Text(reg,
                          style: TextStyle(
                              fontSize: 12, color: Colors.grey.shade600)),
                    ],
                  ),
                ),
                _liveBadge(liveText),
              ],
            ),
            const SizedBox(height: 14),
            const Text('New Value',
                style: TextStyle(fontSize: 12, fontWeight: FontWeight.w500)),
            const SizedBox(height: 6),
            Row(
              children: [
                Expanded(
                  child: TextFormField(
                    controller: controller,
                    keyboardType: TextInputType.number,
                    decoration: const InputDecoration(
                      isDense: true,
                      contentPadding:
                          EdgeInsets.symmetric(horizontal: 12, vertical: 11),
                    ),
                  ),
                ),
                const SizedBox(width: 10),
                _saveButton(onSave),
              ],
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildNameCard({required String currentName}) {
    return Card(
      elevation: 1,
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text('Tank Display Name',
                          style: TextStyle(fontWeight: FontWeight.bold, fontSize: 15)),
                      SizedBox(height: 2),
                      Text('Metadata (No Modbus Write)',
                          style: TextStyle(fontSize: 12, color: Colors.grey)),
                    ],
                  ),
                ),
                _liveBadge('Current: $currentName'),
              ],
            ),
            const SizedBox(height: 12),
            const Text('Edit Tank Name',
                style: TextStyle(fontSize: 12, fontWeight: FontWeight.w500)),
            const SizedBox(height: 6),
            Row(
              children: [
                Expanded(
                  child: TextField(
                    controller: _tankNameCtrl,
                    decoration: const InputDecoration(
                      border: OutlineInputBorder(),
                      isDense: true,
                      contentPadding: EdgeInsets.symmetric(horizontal: 10, vertical: 10),
                    ),
                  ),
                ),
                const SizedBox(width: 8),
                OutlinedButton(
                  onPressed: _saving
                      ? null
                      : () => setState(() => _tankNameCtrl.text = currentName),
                  child: const Text('Cancel'),
                ),
                const SizedBox(width: 8),
                ElevatedButton(
                  style: ElevatedButton.styleFrom(
                    backgroundColor: const Color(0xFF059669),
                    foregroundColor: Colors.white,
                  ),
                  onPressed: _saving ? null : _saveTankName,
                  child: const Text('Save'),
                ),
              ],
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildDropdownCard({
    required String title,
    required String reg,
    required String liveText,
    required String note,
    required int value,
    required List<DropdownMenuItem<int>> items,
    required ValueChanged<int?> onChanged,
    required VoidCallback onSave,
  }) {
    return Card(
      elevation: 1,
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(title,
                          style: const TextStyle(
                              fontWeight: FontWeight.bold, fontSize: 15)),
                      const SizedBox(height: 2),
                      Text(reg,
                          style: TextStyle(
                              fontSize: 12, color: Colors.grey.shade600)),
                    ],
                  ),
                ),
                _liveBadge(liveText),
              ],
            ),
            const SizedBox(height: 6),
            Text(
              note,
              style: TextStyle(fontSize: 11, color: Colors.orange.shade700),
            ),
            const SizedBox(height: 10),
            const Text('New Value',
                style: TextStyle(fontSize: 12, fontWeight: FontWeight.w500)),
            const SizedBox(height: 6),
            Row(
              children: [
                Expanded(
                  child: DropdownButtonFormField<int>(
                    initialValue: value,
                    isDense: true,
                    isExpanded: true,
                    decoration: const InputDecoration(
                      isDense: true,
                      contentPadding:
                          EdgeInsets.symmetric(horizontal: 12, vertical: 10),
                    ),
                    items: items,
                    onChanged: onChanged,
                  ),
                ),
                const SizedBox(width: 10),
                _saveButton(onSave),
              ],
            ),
          ],
        ),
      ),
    );
  }

  Widget _liveBadge(String text) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
      decoration: BoxDecoration(
        color: const Color(0xFF0EA5E9).withValues(alpha: 0.12),
        borderRadius: BorderRadius.circular(8),
        border:
            Border.all(color: const Color(0xFF0EA5E9).withValues(alpha: 0.35)),
      ),
      child: Text(
        text,
        style: const TextStyle(
          color: Color(0xFF0284C7),
          fontWeight: FontWeight.w600,
          fontSize: 12,
        ),
      ),
    );
  }

  Widget _saveButton(VoidCallback onSave) {
    return FilledButton.icon(
      style: FilledButton.styleFrom(
        backgroundColor: const Color(0xFF60A5FA),
        foregroundColor: Colors.white,
        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
      ),
      onPressed: _saving ? null : onSave,
      icon: const Icon(Icons.save_outlined, size: 16),
      label: const Text('Save'),
    );
  }
}
