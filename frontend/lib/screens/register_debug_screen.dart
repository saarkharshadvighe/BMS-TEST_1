import 'dart:async';
import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../providers/auth_provider.dart';
import '../services/realtime_service.dart';
import '../utils/write_result_helper.dart';

class _RegDef {
  final int address;
  final String name;
  final String group;
  final String? unit;
  final String access;
  final bool isCustom;
  final String dataType;

  const _RegDef(
    this.address,
    this.name,
    this.group, [
    this.unit,
    this.access = 'rw',
    this.isCustom = false,
    this.dataType = 'uint16',
  ]);

  int formatValue(int raw) {
    if (dataType == 'int16' && raw >= 32768) {
      return raw - 65536;
    }
    return raw;
  }
}

Map<int, _RegDef> _buildDataHMap() {
  final map = <int, _RegDef>{};
  void add(int addr, String name, String group, [String? unit]) {
    map[addr] = _RegDef(addr, name, group, unit);
  }

  // Hardware part
  for (var i = 1; i <= 4; i++) {
    add(27 + i, 'DIN_$i', 'Hardware I/O');
    add(31 + i, 'RL_$i', 'Hardware I/O');
    add(35 + i, 'AIN$i', 'Hardware I/O', 'raw');
  }

  // Software part
  for (var i = 1; i <= 4; i++) {
    add(100 + i, 'SENSOR_mA_VALUE$i', 'mA Sensors', 'x0.01 mA');
  }

  // Sensor 1..8 Live Telemetry
  add(150, 'SENSOR_ENABLE_MASK', 'Sensor 1–8 Live', 'mask');
  for (var s = 1; s <= 8; s++) {
    final base = 151 + (s - 1) * 10;
    add(base + 0, 'SENSOR${s}_VALUE1', 'Sensor 1–8 Live');
    add(base + 1, 'SENSOR${s}_FAULT', 'Sensor 1–8 Live');
    add(base + 2, 'SENSOR${s}_CONNECT', 'Sensor 1–8 Live');
    add(base + 3, 'Distance$s', 'Sensor 1–8 Live', 'cm');
    add(base + 4, 'Water_level_CM_$s', 'Sensor 1–8 Live', 'cm');
    add(base + 5, 'Water_level_PCT_$s', 'Sensor 1–8 Live', '%');
    add(base + 6, 'RELAY_ON_OFF_CMD_$s', 'Sensor 1–8 Live');
    add(base + 7, 'RELAY_ON_OFF_STATUS_$s', 'Sensor 1–8 Live');
  }

  // Settings Sensor 1..8
  for (var s = 1; s <= 8; s++) {
    final base = 251 + (s - 1) * 10;
    add(base + 0, 'SET_TANK_HEIGHT_$s', 'Sensor 1–8 Settings', 'cm');
    add(base + 1, 'SET_LOWER_LEVEL_TANK_$s', 'Sensor 1–8 Settings', '%/cm');
    add(base + 2, 'SET_UPPER_LEVEL_TANK_$s', 'Sensor 1–8 Settings', '%/cm');
    add(base + 3, 'SENSOR_TO_TANK_HEIGHT_CM_$s', 'Sensor 1–8 Settings', 'cm');
    add(base + 4, 'SET_RELAY_CONTROL_MODE_$s', 'Sensor 1–8 Settings');
    add(base + 5, 'SET_SENSOR_TYPE_$s', 'Sensor 1–8 Settings');
    add(base + 6, 'SENSOR_MAX_LIMIT_$s', 'Sensor 1–8 Settings', 'cm');
  }

  // Comm & System Config
  add(336, 'SlaveAddress_1', 'Comm & System');
  add(337, 'SlaveAddress_3', 'Comm & System');
  add(338, 'SlaveAddress_2', 'Comm & System');
  add(339, 'BAUDRATE1', 'Comm & System');
  add(340, 'PARITY1', 'Comm & System');
  add(341, 'BAUDRATE2', 'Comm & System');
  add(342, 'PARITY2', 'Comm & System');
  add(343, 'BAUDRATE3', 'Comm & System');
  add(344, 'PARITY3', 'Comm & System');
  add(345, 'default_setting', 'Comm & System');
  add(346, 'Communication_Auto_Rebbot', 'Comm & System');
  add(347, 'AutoRebootTimerIn10Min', 'Comm & System');
  add(348, 'modbus_watchdog_act', 'Comm & System');
  add(349, 'FLOAT_ACT', 'Comm & System');
  add(350, 'FLOAT_D', 'Comm & System');
  add(351, 'SENSRO_FILTER', 'Comm & System');
  add(352, 'PROGRAM_MODE', 'Comm & System');

  // Motor / DO Control
  add(375, 'DO_MOTOR_OFF', 'Motor / DO');
  add(376, 'DO_MOTOR_ON', 'Motor / DO');
  add(377, 'DO_MOTOR_ON_DELAY', 'Motor / DO');
  add(378, 'DO_MOTOR_ON_DELAY_REMAING', 'Motor / DO');
  add(379, 'DO_SENSRO_DEVIDER', 'Motor / DO');
  add(380, 'DO_Sensor_Connect', 'Motor / DO');
  add(381, 'DO_Sensor_reading', 'Motor / DO');
  add(382, 'Receive_mA_Value', 'Motor / DO');

  // Models & MB
  for (var i = 1; i <= 8; i++) {
    add(384 + i, 'MODEL_$i', 'Models & MB');
  }
  add(401, 'MB1_MASTER_SLAVE', 'Models & MB');
  add(402, 'MB2_MASTER_SLAVE', 'Models & MB');

  return map;
}

class RegisterDebugScreen extends StatefulWidget {
  final String deviceId;
  final String deviceName;
  final VoidCallback onBack;

  const RegisterDebugScreen({
    super.key,
    required this.deviceId,
    required this.deviceName,
    required this.onBack,
  });

  @override
  State<RegisterDebugScreen> createState() => _RegisterDebugScreenState();
}

class _RegisterDebugScreenState extends State<RegisterDebugScreen> {
  static final Map<int, _RegDef> _baseRegMap = _buildDataHMap();
  Map<int, _RegDef> _regMap = Map<int, _RegDef>.from(_baseRegMap);
  List<Map<String, dynamic>> _customBank = [];
  static const List<String> _groups = [
    'Live Queue',
    'All Named (DATA.h)',
    'Custom',
    'Hardware I/O',
    'mA Sensors',
    'Sensor 1–8 Live',
    'Sensor 1–8 Settings',
    'Comm & System',
    'Motor / DO',
    'Models & MB',
    'All 1000 (0–999)',
  ];

  List<int> _registers = List<int>.filled(1000, 0);
  List<int> _prevRegisters = List<int>.filled(1000, 0);
  bool _loading = true;
  bool _autoRefresh = true;
  bool _rangePollActive = false;
  int _pollStart = 150;
  int _pollCount = 100;
  int _rangeStart = 0;
  int _rangeCount = 200;
  int _rangeIntervalMs = 2000;
  int _rangeTotalChunks = 2;
  String? _rangeLastError;
  bool _simulationMode = false;
  String _selectedGroup = 'Live Queue';
  int _bankPage = 0; // 0..4 for 200-register slices in All 1000 view
  final TextEditingController _searchCtrl = TextEditingController();
  Timer? _timer;
  String? _updatedAt;
  StreamSubscription<String>? _wsSub;

  @override
  void initState() {
    super.initState();
    _load();
    final token = context.read<AuthProvider>().token;
    RealtimeService.instance.subscribeDevice(widget.deviceId, token: token);
    _wsSub = RealtimeService.instance.onDeviceUpdate
        .where((id) => id == widget.deviceId)
        .listen((_) {
      if (!mounted || !_autoRefresh) return;
      final st = RealtimeService.instance.getDeviceState(widget.deviceId);
      if (st == null || st.registerValues.isEmpty) return;
      final next = List<int>.generate(
        1000,
        (i) => i < st.registerValues.length ? st.registerValues[i] : 0,
      );
      setState(() {
        _prevRegisters = _registers;
        _registers = next;
        if (st.lastSuccessAt != null) _updatedAt = st.lastSuccessAt;
      });
    });
    _timer = Timer.periodic(const Duration(seconds: 2), (_) {
      if (mounted && _autoRefresh) {
        _load(silent: true);
      }
    });
  }

  @override
  void dispose() {
    _timer?.cancel();
    _wsSub?.cancel();
    RealtimeService.instance.unsubscribeDevice(widget.deviceId);
    _searchCtrl.dispose();
    super.dispose();
  }

  Future<void> _load({bool silent = false}) async {
    if (!silent) setState(() => _loading = true);
    try {
      final api = context.read<AuthProvider>().api;
      final res = await api.get('/devices/${widget.deviceId}/registers');
      if (!mounted) return;
      final rawList = (res['registers'] as List?) ?? [];
      final next = List<int>.generate(
        1000,
        (i) => i < rawList.length ? (rawList[i] as num).toInt() : 0,
      );
      final rawBank = (res['customRegisterBank'] as List?) ?? [];
      final customList = rawBank
          .whereType<Map>()
          .map((e) => Map<String, dynamic>.from(e))
          .toList();
      final merged = Map<int, _RegDef>.from(_baseRegMap);
      for (final c in customList) {
        final addr = (c['address'] as num?)?.toInt();
        final name = (c['name'] ?? '').toString().trim();
        if (addr == null || addr < 0 || addr >= 1000 || name.isEmpty) continue;
        merged[addr] = _RegDef(
          addr,
          name,
          (c['group'] ?? 'Custom').toString(),
          c['unit']?.toString(),
          (c['access'] ?? 'rw').toString(),
          true,
          (c['dataType'] == 'int16') ? 'int16' : 'uint16',
        );
      }
      final devMap = res['device'] as Map?;
      final devStart = int.tryParse('${devMap?['dataAddress'] ?? ''}');
      final devCount = (devMap?['registerCount'] as num?)?.toInt();
      setState(() {
        _prevRegisters = _registers;
        _registers = next;
        _customBank = customList;
        _regMap = merged;
        if (devStart != null && devStart >= 0 && devStart < 1000) {
          _pollStart = devStart;
        }
        if (devCount != null && devCount > 0) {
          _pollCount = devCount.clamp(1, 1000 - _pollStart);
        }
        _simulationMode = res['simulationMode'] == true;
        _updatedAt = res['updatedAt']?.toString();
        _loading = false;
      });
      try {
        final rp = await api.get('/devices/${widget.deviceId}/registers/range-poll/status');
        if (mounted && rp is Map) {
          setState(() {
            _rangePollActive = rp['active'] == true;
            if (_rangePollActive) {
              _rangeStart = (rp['startAddress'] as num?)?.toInt() ?? _rangeStart;
              _rangeCount = (rp['count'] as num?)?.toInt() ?? _rangeCount;
              _rangeIntervalMs = (rp['intervalMs'] as num?)?.toInt() ?? _rangeIntervalMs;
              _rangeTotalChunks = (rp['totalChunks'] as num?)?.toInt() ??
                  ((_rangeCount + 99) ~/ 100);
            }
            _rangeLastError = rp['lastError']?.toString();
          });
        }
      } catch (_) {}
    } catch (e) {
      if (!mounted) return;
      setState(() => _loading = false);
      if (!silent) {
        ScaffoldMessenger.of(context)
            .showSnackBar(SnackBar(content: Text(e.toString())));
      }
    }
  }

  Future<void> _toggleSimulation(bool enabled) async {
    try {
      await context
          .read<AuthProvider>()
          .api
          .patch('/communication/simulation', {'enabled': enabled});
      await _load();
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context)
          .showSnackBar(SnackBar(content: Text(e.toString())));
    }
  }

  Future<void> _onAutoRangeSwitch(bool enable) async {
    if (!enable) {
      try {
        await context
            .read<AuthProvider>()
            .api
            .post('/devices/${widget.deviceId}/registers/range-poll/stop', {});
        if (!mounted) return;
        setState(() {
          _rangePollActive = false;
          _rangeLastError = null;
        });
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(
            content: Text('Auto Range Poll OFF — default system polling resumed'),
          ),
        );
      } catch (e) {
        if (!mounted) return;
        ScaffoldMessenger.of(context)
            .showSnackBar(SnackBar(content: Text(e.toString())));
      }
      return;
    }

    await _openRangePollDialog();
  }

  Future<void> _openRangePollDialog() async {
    final startCtrl = TextEditingController(text: '$_rangeStart');
    final countCtrl = TextEditingController(text: '$_rangeCount');
    final intervalCtrl = TextEditingController(text: '$_rangeIntervalMs');
    final formKey = GlobalKey<FormState>();

    await showDialog(
      context: context,
      builder: (dCtx) => StatefulBuilder(
        builder: (dCtx, setDlg) {
          final s = int.tryParse(startCtrl.text.trim()) ?? 0;
          final c = int.tryParse(countCtrl.text.trim()) ?? 0;
          final clampedS = s.clamp(0, 999);
          final clampedC = c.clamp(0, 1000 - clampedS);
          final pkts = clampedC > 0 ? ((clampedC + 99) ~/ 100) : 0;
          final endReg = clampedC > 0 ? (clampedS + clampedC - 1) : clampedS;

          return AlertDialog(
            title: const Text('Auto Range Poll (100/pkt Loop)'),
            content: SizedBox(
              width: 400,
              child: Form(
                key: formKey,
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      'Default polling pauses while custom range loop runs. Turn Auto OFF to restore default system polling.',
                      style: TextStyle(fontSize: 12, color: Colors.grey.shade700),
                    ),
                    const SizedBox(height: 12),
                    Row(
                      children: [
                        Expanded(
                          child: TextFormField(
                            controller: startCtrl,
                            keyboardType: TextInputType.number,
                            onChanged: (_) => setDlg(() {}),
                            decoration: const InputDecoration(
                              labelText: 'Start Register (0–999)',
                              hintText: '0',
                            ),
                            validator: (v) {
                              final n = int.tryParse((v ?? '').trim());
                              if (n == null || n < 0 || n > 999) {
                                return '0..999';
                              }
                              return null;
                            },
                          ),
                        ),
                        const SizedBox(width: 10),
                        Expanded(
                          child: TextFormField(
                            controller: countCtrl,
                            keyboardType: TextInputType.number,
                            onChanged: (_) => setDlg(() {}),
                            decoration: const InputDecoration(
                              labelText: 'Register Count',
                              hintText: '200',
                            ),
                            validator: (v) {
                              final n = int.tryParse((v ?? '').trim());
                              final st = int.tryParse(startCtrl.text.trim()) ?? 0;
                              if (n == null || n < 1 || st + n > 1000) {
                                return '1..${1000 - st.clamp(0, 999)}';
                              }
                              return null;
                            },
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 10),
                    TextFormField(
                      controller: intervalCtrl,
                      keyboardType: TextInputType.number,
                      decoration: const InputDecoration(
                        labelText: 'Loop Interval (ms)',
                        hintText: '2000',
                      ),
                      validator: (v) {
                        final n = int.tryParse((v ?? '').trim());
                        if (n == null || n < 500 || n > 60000) {
                          return '500..60000 ms';
                        }
                        return null;
                      },
                    ),
                    const SizedBox(height: 12),
                    Container(
                      width: double.infinity,
                      padding: const EdgeInsets.all(10),
                      decoration: BoxDecoration(
                        color: Colors.teal.withValues(alpha: 0.08),
                        borderRadius: BorderRadius.circular(8),
                        border: Border.all(
                          color: Colors.teal.withValues(alpha: 0.35),
                        ),
                      ),
                      child: Text(
                        clampedC > 100
                            ? 'Range: Reg[$clampedS..$endReg] ($clampedC regs) → split into $pkts packets (100/pkt) in loop'
                            : 'Range: Reg[$clampedS..$endReg] ($clampedC regs) → 1 packet in loop',
                        style: const TextStyle(
                          fontSize: 12,
                          fontWeight: FontWeight.w600,
                          color: Colors.teal,
                        ),
                      ),
                    ),
                  ],
                ),
              ),
            ),
            actions: [
              TextButton(
                onPressed: () => Navigator.pop(dCtx),
                child: const Text('Cancel'),
              ),
              FilledButton.icon(
                onPressed: () async {
                  if (!formKey.currentState!.validate()) return;
                  final start = int.parse(startCtrl.text.trim());
                  final count = int.parse(countCtrl.text.trim());
                  final intervalMs = int.parse(intervalCtrl.text.trim());
                  Navigator.pop(dCtx);
                  try {
                    final res = await context.read<AuthProvider>().api.post(
                      '/devices/${widget.deviceId}/registers/range-poll/start',
                      {
                        'startAddress': start,
                        'count': count,
                        'intervalMs': intervalMs,
                      },
                    );
                    if (!mounted) return;
                    setState(() {
                      _rangePollActive = true;
                      _autoRefresh = true;
                      _rangeStart = start;
                      _rangeCount = count;
                      _rangeIntervalMs = intervalMs;
                      _rangeTotalChunks = (res['totalChunks'] as num?)?.toInt() ??
                          ((count + 99) ~/ 100);
                      _rangeLastError = null;
                    });
                    ScaffoldMessenger.of(context).showSnackBar(
                      SnackBar(
                        content: Text(
                          'Auto Range Poll ON: Reg[$start..${start + count - 1}] ($_rangeTotalChunks pkt × ≤100)',
                        ),
                      ),
                    );
                  } catch (e) {
                    if (!mounted) return;
                    ScaffoldMessenger.of(context)
                        .showSnackBar(SnackBar(content: Text(e.toString())));
                  }
                },
                icon: const Icon(Icons.play_arrow, size: 18),
                label: const Text('Start Loop'),
              ),
            ],
          );
        },
      ),
    );
  }

  Future<void> _saveCustomBank(List<Map<String, dynamic>> nextBank) async {
    try {
      await context.read<AuthProvider>().api.patch(
        '/devices/${widget.deviceId}/register-bank',
        {'customRegisterBank': nextBank},
      );
      await _load();
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Device register bank updated')),
      );
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context)
          .showSnackBar(SnackBar(content: Text(e.toString())));
    }
  }

  Future<void> _openCustomizeRegisterDialog({_RegDef? existing}) async {
    final addrCtrl = TextEditingController(
        text: existing != null ? '${existing.address}' : '');
    final nameCtrl = TextEditingController(text: existing?.name ?? '');
    final unitCtrl = TextEditingController(text: existing?.unit ?? '');
    String group = existing?.group ?? 'Custom';
    if (!_groups.contains(group)) group = 'Custom';
    String access = existing?.access ?? 'rw';
    String dataType = existing?.dataType ?? 'uint16';
    final formKey = GlobalKey<FormState>();

    await showDialog(
      context: context,
      builder: (dCtx) => StatefulBuilder(
        builder: (ctx, setDlg) => AlertDialog(
          title: Text(existing != null
              ? 'Customize Reg[${existing.address}]'
              : 'Add Register to Device Bank'),
          content: SizedBox(
            width: 380,
            child: Form(
              key: formKey,
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  TextFormField(
                    controller: addrCtrl,
                    enabled: existing == null,
                    keyboardType: TextInputType.number,
                    decoration: const InputDecoration(
                      labelText: 'Register Address (0–999) *',
                    ),
                    validator: (v) {
                      final n = int.tryParse((v ?? '').trim());
                      if (n == null || n < 0 || n >= 1000) {
                        return 'Enter 0..999';
                      }
                      return null;
                    },
                  ),
                  const SizedBox(height: 10),
                  TextFormField(
                    controller: nameCtrl,
                    decoration: const InputDecoration(
                      labelText: 'Register Name * (e.g. PUMP_2_CURRENT)',
                    ),
                    validator: (v) =>
                        (v == null || v.trim().isEmpty) ? 'Required' : null,
                  ),
                  const SizedBox(height: 10),
                  DropdownButtonFormField<String>(
                    initialValue: group,
                    decoration: const InputDecoration(labelText: 'Group'),
                    items: _groups
                        .where((g) =>
                            g != 'All Named (DATA.h)' &&
                            g != 'All 1000 (0–999)')
                        .map((g) => DropdownMenuItem(value: g, child: Text(g)))
                        .toList(),
                    onChanged: (v) => setDlg(() => group = v ?? 'Custom'),
                  ),
                  const SizedBox(height: 10),
                  Row(
                    children: [
                      Expanded(
                        child: TextFormField(
                          controller: unitCtrl,
                          decoration: const InputDecoration(
                              labelText: 'Unit (cm, %, mA)'),
                        ),
                      ),
                      const SizedBox(width: 10),
                      Expanded(
                        child: DropdownButtonFormField<String>(
                          initialValue: access,
                          decoration: const InputDecoration(labelText: 'Access'),
                          items: const [
                            DropdownMenuItem(
                                value: 'rw', child: Text('Read / Write')),
                            DropdownMenuItem(
                                value: 'ro', child: Text('Read Only')),
                          ],
                          onChanged: (v) => setDlg(() => access = v ?? 'rw'),
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 10),
                  DropdownButtonFormField<String>(
                    initialValue: dataType,
                    decoration: const InputDecoration(labelText: 'Data Type'),
                    items: const [
                      DropdownMenuItem(
                          value: 'uint16', child: Text('uint16 (0..65535)')),
                      DropdownMenuItem(
                          value: 'int16', child: Text('int16 (-32768..32767)')),
                    ],
                    onChanged: (v) => setDlg(() => dataType = v ?? 'uint16'),
                  ),
                ],
              ),
            ),
          ),
          actions: [
            if (existing != null && existing.isCustom)
              TextButton(
                onPressed: () {
                  Navigator.pop(dCtx);
                  final next = _customBank
                      .where((c) => (c['address'] as num?)?.toInt() != existing.address)
                      .toList();
                  _saveCustomBank(next);
                },
                child: const Text('Reset Default',
                    style: TextStyle(color: Colors.red)),
              ),
            TextButton(
              onPressed: () => Navigator.pop(dCtx),
              child: const Text('Cancel'),
            ),
            FilledButton(
              onPressed: () {
                if (!formKey.currentState!.validate()) return;
                final addr = int.parse(addrCtrl.text.trim());
                final next = _customBank
                    .where((c) => (c['address'] as num?)?.toInt() != addr)
                    .toList();
                next.add({
                  'address': addr,
                  'name': nameCtrl.text.trim(),
                  'group': group,
                  'unit': unitCtrl.text.trim(),
                  'access': access,
                  'dataType': dataType,
                });
                Navigator.pop(dCtx);
                _saveCustomBank(next);
              },
              child: const Text('Save Register'),
            ),
          ],
        ),
      ),
    );
  }

  Future<void> _editRegister(_RegDef def) async {
    final address = def.address;
    final name = def.name;
    final displayVal = def.formatValue(_registers[address]);
    final ctrl = TextEditingController(text: '$displayVal');
    final formKey = GlobalKey<FormState>();
    bool reading = false;

    await showDialog(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (dCtx, setDlg) => AlertDialog(
          title: Text('Holding_Reg[$address] (${def.access.toUpperCase()})'),
          content: SizedBox(
            width: 380,
            child: Form(
              key: formKey,
              child: Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    name,
                    style: const TextStyle(
                        fontWeight: FontWeight.bold, fontSize: 14),
                  ),
                  const SizedBox(height: 4),
                  Text(
                    'Current Value: ${def.formatValue(_registers[address])} (${def.dataType})',
                    style: TextStyle(fontSize: 12, color: Colors.grey.shade600),
                  ),
                  const SizedBox(height: 12),
                  TextFormField(
                    controller: ctrl,
                    autofocus: true,
                    enabled: def.access != 'ro',
                    keyboardType:
                        const TextInputType.numberWithOptions(signed: true),
                    decoration: InputDecoration(
                      labelText: def.dataType == 'int16'
                          ? 'New Value (int16: -32768..32767)'
                          : 'New Value (uint16: 0..65535)',
                    ),
                    validator: (v) {
                      final n = int.tryParse((v ?? '').trim());
                      if (n == null) return 'Enter an integer';
                      if (def.dataType == 'int16') {
                        if (n < -32768 || n > 32767) return 'Range -32768..32767';
                      } else {
                        if (n < 0 || n > 65535) return 'Range 0..65535';
                      }
                      return null;
                    },
                  ),
                ],
              ),
            ),
          ),
          actions: [
            TextButton.icon(
              onPressed: reading
                  ? null
                  : () async {
                      setDlg(() => reading = true);
                      try {
                        final res = await context.read<AuthProvider>().api.post(
                          '/devices/${widget.deviceId}/registers/read',
                          {'startAddress': address, 'count': 1},
                        );
                        final regs = (res['registers'] as List?) ?? [];
                        if (regs.isNotEmpty) {
                          final raw = (regs.first as num).toInt();
                          ctrl.text = '${def.formatValue(raw)}';
                        }
                        await _load(silent: true);
                        if (mounted) {
                          ScaffoldMessenger.of(context).showSnackBar(
                            SnackBar(
                              content: Text(
                                'Read Reg[$address] = ${ctrl.text}',
                              ),
                            ),
                          );
                        }
                      } catch (e) {
                        if (dCtx.mounted) {
                          ScaffoldMessenger.of(dCtx).showSnackBar(
                            SnackBar(content: Text('Read failed: $e')),
                          );
                        }
                      } finally {
                        if (dCtx.mounted) setDlg(() => reading = false);
                      }
                    },
              icon: const Icon(Icons.sync, size: 16),
              label: Text(reading ? 'Reading...' : 'Read Now'),
            ),
            TextButton.icon(
              onPressed: () {
                Navigator.pop(ctx);
                _openCustomizeRegisterDialog(existing: def);
              },
              icon: const Icon(Icons.edit_note, size: 18),
              label: const Text('Rename / Edit Def'),
            ),
            TextButton(
              onPressed: () => Navigator.pop(ctx),
              child: const Text('Cancel'),
            ),
            if (def.access != 'ro')
              FilledButton.icon(
                onPressed: () async {
                  if (!formKey.currentState!.validate()) return;
                  final newVal = int.parse(ctrl.text.trim());
                  try {
                    final res = await context.read<AuthProvider>().api.patch(
                      '/devices/${widget.deviceId}/registers/$address',
                      {'value': newVal},
                    );
                    if (ctx.mounted) Navigator.pop(ctx);
                    await _load(silent: true);
                    if (mounted) {
                      final summary = WriteResultSummary.fromApiResponse(
                        res,
                        address: address,
                        value: newVal,
                      );
                      ScaffoldMessenger.of(context)
                          .showSnackBar(summary.toSnackBar());
                    }
                  } catch (e) {
                    if (ctx.mounted) {
                      ScaffoldMessenger.of(ctx)
                          .showSnackBar(SnackBar(content: Text(e.toString())));
                    }
                  }
                },
                icon: const Icon(Icons.save, size: 16),
                label: const Text('Write Value'),
              ),
          ],
        ),
      ),
    );
  }

  List<_RegDef> _visibleRegisters() {
    final q = _searchCtrl.text.trim().toLowerCase();
    if (_selectedGroup == 'Live Queue') {
      final start = _pollStart.clamp(0, 999);
      final count = _pollCount.clamp(1, 1000 - start);
      final list = <_RegDef>[];
      for (var i = 0; i < count; i++) {
        final addr = start + i;
        final def =
            _regMap[addr] ?? _RegDef(addr, 'HOLDING_REG_$addr', 'Live Queue');
        if (q.isEmpty ||
            '${def.address}'.contains(q) ||
            def.name.toLowerCase().contains(q) ||
            'holding_reg[${def.address}]'.contains(q)) {
          list.add(def);
        }
      }
      return list;
    }
    if (_selectedGroup == 'All 1000 (0–999)') {
      if (q.isNotEmpty) {
        final list = <_RegDef>[];
        for (var i = 0; i < 1000; i++) {
          final def = _regMap[i] ?? _RegDef(i, 'RESERVED_$i', 'Future / Reserved');
          if ('${def.address}'.contains(q) ||
              def.name.toLowerCase().contains(q) ||
              'holding_reg[${def.address}]'.contains(q)) {
            list.add(def);
          }
        }
        return list;
      }
      final start = _bankPage * 200;
      final end = start + 200;
      return List.generate(
        200,
        (idx) {
          final addr = start + idx;
          if (addr >= end) return _RegDef(addr, 'RESERVED_$addr', 'Future');
          return _regMap[addr] ?? _RegDef(addr, 'RESERVED_$addr', 'Future / Reserved');
        },
      );
    }

    final named = _regMap.values.toList()
      ..sort((a, b) => a.address.compareTo(b.address));
    return named.where((def) {
      if (_selectedGroup != 'All Named (DATA.h)' &&
          def.group != _selectedGroup) {
        return false;
      }
      if (q.isEmpty) return true;
      return '${def.address}'.contains(q) ||
          def.name.toLowerCase().contains(q) ||
          def.group.toLowerCase().contains(q);
    }).toList();
  }

  @override
  Widget build(BuildContext context) {
    final visible = _visibleRegisters();

    return Column(
      children: [
        // Header Bar
        Container(
          padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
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
              ConstrainedBox(
                constraints: const BoxConstraints(maxWidth: 460),
                child: Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    OutlinedButton.icon(
                      onPressed: widget.onBack,
                      icon: const Icon(Icons.arrow_back, size: 18),
                      label: const Text('Back'),
                    ),
                    const SizedBox(width: 10),
                    Flexible(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            '${widget.deviceName} — Register Debug (1000)',
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: Theme.of(context)
                                .textTheme
                                .titleMedium
                                ?.copyWith(fontWeight: FontWeight.bold),
                          ),
                          Text(
                            'Queue: Reg $_pollStart–${_pollStart + _pollCount - 1} ($_pollCount)${_updatedAt != null ? ' • Live' : ''}',
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: Theme.of(context).textTheme.bodySmall,
                          ),
                        ],
                      ),
                    ),
                  ],
                ),
              ),
              Wrap(
                spacing: 8,
                runSpacing: 6,
                crossAxisAlignment: WrapCrossAlignment.center,
                children: [
                  Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      const Text('Live Sim', style: TextStyle(fontSize: 12)),
                      Switch(
                        value: _simulationMode,
                        onChanged: _toggleSimulation,
                      ),
                    ],
                  ),
                  Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Text(
                        _rangePollActive
                            ? 'Auto Range'
                            : 'Auto (${(_rangeIntervalMs / 1000).round()}s)',
                        style: const TextStyle(fontSize: 12),
                      ),
                      Switch(
                        value: _rangePollActive,
                        onChanged: _onAutoRangeSwitch,
                      ),
                    ],
                  ),
                  if (_rangePollActive)
                    InkWell(
                      onTap: _openRangePollDialog,
                      borderRadius: BorderRadius.circular(16),
                      child: Container(
                        padding: const EdgeInsets.symmetric(
                            horizontal: 10, vertical: 5),
                        decoration: BoxDecoration(
                          color: _rangeLastError != null
                              ? Colors.orange.withValues(alpha: 0.14)
                              : Colors.teal.withValues(alpha: 0.14),
                          borderRadius: BorderRadius.circular(16),
                          border: Border.all(
                            color: _rangeLastError != null
                                ? Colors.orange
                                : Colors.teal,
                          ),
                        ),
                        child: Text(
                          'Reg $_rangeStart..${_rangeStart + _rangeCount - 1} (100/pkt × $_rangeTotalChunks)',
                          style: TextStyle(
                            fontSize: 11,
                            fontWeight: FontWeight.w600,
                            color: _rangeLastError != null
                                ? Colors.orange.shade800
                                : Colors.teal.shade800,
                          ),
                        ),
                      ),
                    ),
                  OutlinedButton.icon(
                    onPressed: () => _load(),
                    icon: const Icon(Icons.refresh, size: 16),
                    label: const Text('Refresh'),
                  ),
                ],
              ),
            ],
          ),
        ),

        // Search & Group Filter Chips
        Padding(
          padding: const EdgeInsets.fromLTRB(16, 12, 16, 8),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                children: [
                  Expanded(
                    child: TextField(
                      controller: _searchCtrl,
                      onChanged: (_) => setState(() {}),
                      decoration: InputDecoration(
                        hintText:
                            'Search register by name or address (e.g. 156, Water_level_PCT, RL_1, 750)...',
                        prefixIcon: const Icon(Icons.search),
                        suffixIcon: _searchCtrl.text.isNotEmpty
                            ? IconButton(
                                icon: const Icon(Icons.clear),
                                onPressed: () {
                                  _searchCtrl.clear();
                                  setState(() {});
                                },
                              )
                            : null,
                        isDense: true,
                      ),
                    ),
                  ),
                  const SizedBox(width: 8),
                  Chip(
                    avatar: const Icon(Icons.memory, size: 16),
                    label: Text('${visible.length}/1000'),
                  ),
                  const SizedBox(width: 8),
                  FilledButton.icon(
                    onPressed: () => _openCustomizeRegisterDialog(),
                    icon: const Icon(Icons.add, size: 16),
                    label: const Text('Add Register'),
                  ),
                ],
              ),
              const SizedBox(height: 10),
              SingleChildScrollView(
                scrollDirection: Axis.horizontal,
                child: Row(
                  children: _groups.map((g) {
                    final selected = _selectedGroup == g;
                    final chipLabel = g == 'Live Queue'
                        ? 'Live Queue ($_pollStart–${_pollStart + _pollCount - 1})'
                        : g;
                    return Padding(
                      padding: const EdgeInsets.only(right: 8),
                      child: ChoiceChip(
                        label: Text(chipLabel),
                        selected: selected,
                        onSelected: (_) => setState(() => _selectedGroup = g),
                      ),
                    );
                  }).toList(),
                ),
              ),
              if (_selectedGroup == 'All 1000 (0–999)' &&
                  _searchCtrl.text.trim().isEmpty) ...[
                const SizedBox(height: 8),
                Wrap(
                  spacing: 8,
                  children: List.generate(5, (p) {
                    final start = p * 200;
                    final end = start + 199;
                    return ChoiceChip(
                      label: Text('Reg $start–$end'),
                      selected: _bankPage == p,
                      onSelected: (_) => setState(() => _bankPage = p),
                    );
                  }),
                ),
              ],
            ],
          ),
        ),

        // Register Small Cards Grid
        Expanded(
          child: _loading
              ? const Center(child: CircularProgressIndicator())
              : LayoutBuilder(
                  builder: (ctx, constraints) {
                    final w = constraints.maxWidth;
                    final cols = w > 1250
                        ? 6
                        : w > 980
                            ? 5
                            : w > 760
                                ? 4
                                : w > 520
                                    ? 3
                                    : 2;
                    return GridView.builder(
                      padding: const EdgeInsets.fromLTRB(16, 4, 16, 20),
                      gridDelegate: SliverGridDelegateWithFixedCrossAxisCount(
                        crossAxisCount: cols,
                        mainAxisSpacing: 10,
                        crossAxisSpacing: 10,
                        childAspectRatio: w < 520 ? 1.35 : 1.55,
                      ),
                      itemCount: visible.length,
                      itemBuilder: (ctx, i) {
                        final def = visible[i];
                        final val = def.formatValue(_registers[def.address]);
                        final changed = _prevRegisters[def.address] != _registers[def.address];
                        final isReserved = def.group == 'Future / Reserved';

                        return _RegisterMiniCard(
                          address: def.address,
                          name: def.name,
                          group: def.group,
                          unit: def.unit,
                          value: val,
                          changed: changed,
                          isReserved: isReserved,
                          onTap: () => _editRegister(def),
                        );
                      },
                    );
                  },
                ),
        ),
      ],
    );
  }
}

class _RegisterMiniCard extends StatelessWidget {
  final int address;
  final String name;
  final String group;
  final String? unit;
  final int value;
  final bool changed;
  final bool isReserved;
  final VoidCallback onTap;

  const _RegisterMiniCard({
    required this.address,
    required this.name,
    required this.group,
    required this.unit,
    required this.value,
    required this.changed,
    required this.isReserved,
    required this.onTap,
  });

  Color _groupColor() {
    switch (group) {
      case 'Hardware I/O':
        return const Color(0xFFD97706);
      case 'mA Sensors':
        return const Color(0xFF7C3AED);
      case 'Sensor 1–8 Live':
        return const Color(0xFF0284C7);
      case 'Sensor 1–8 Settings':
        return const Color(0xFF0D9488);
      case 'Comm & System':
        return const Color(0xFF4F46E5);
      case 'Motor / DO':
        return const Color(0xFFDC2626);
      case 'Models & MB':
        return const Color(0xFF059669);
      default:
        return Colors.grey;
    }
  }

  @override
  Widget build(BuildContext context) {
    final gColor = _groupColor();

    return Card(
      elevation: changed ? 3 : 1,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(10),
        side: BorderSide(
          color: changed
              ? Colors.teal
              : isReserved
                  ? Theme.of(context).dividerColor.withValues(alpha: 0.5)
                  : gColor.withValues(alpha: 0.35),
          width: changed ? 1.8 : 1,
        ),
      ),
      clipBehavior: Clip.antiAlias,
      child: InkWell(
        onTap: onTap,
        child: Padding(
          padding: const EdgeInsets.all(10),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  Container(
                    padding:
                        const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                    decoration: BoxDecoration(
                      color: gColor.withValues(alpha: 0.12),
                      borderRadius: BorderRadius.circular(6),
                    ),
                    child: Text(
                      'Reg[$address]',
                      style: TextStyle(
                        fontSize: 11,
                        fontWeight: FontWeight.bold,
                        color: isReserved ? Colors.grey : gColor,
                      ),
                    ),
                  ),
                  Icon(
                    Icons.edit_outlined,
                    size: 14,
                    color: Colors.grey.shade500,
                  ),
                ],
              ),
              Text(
                name,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: TextStyle(
                  fontSize: 12,
                  fontWeight: FontWeight.w600,
                  color: isReserved ? Colors.grey : null,
                ),
              ),
              Row(
                crossAxisAlignment: CrossAxisAlignment.baseline,
                textBaseline: TextBaseline.alphabetic,
                children: [
                  Text(
                    '$value',
                    style: TextStyle(
                      fontSize: 20,
                      fontWeight: FontWeight.bold,
                      color: changed
                          ? Colors.teal
                          : isReserved
                              ? Colors.grey.shade600
                              : null,
                    ),
                  ),
                  if (unit != null) ...[
                    const SizedBox(width: 4),
                    Text(
                      unit!,
                      style:
                          TextStyle(fontSize: 11, color: Colors.grey.shade600),
                    ),
                  ],
                ],
              ),
            ],
          ),
        ),
      ),
    );
  }
}
