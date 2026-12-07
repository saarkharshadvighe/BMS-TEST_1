import 'dart:async';
import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../providers/auth_provider.dart';

class _RegDef {
  final int address;
  final String name;
  final String group;
  final String? unit;

  const _RegDef(this.address, this.name, this.group, [this.unit]);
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
  static final Map<int, _RegDef> _regMap = _buildDataHMap();
  static const List<String> _groups = [
    'All Named (DATA.h)',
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
  bool _simulationMode = false;
  String _selectedGroup = 'All Named (DATA.h)';
  int _bankPage = 0; // 0..4 for 200-register slices in All 1000 view
  final TextEditingController _searchCtrl = TextEditingController();
  Timer? _timer;
  String? _updatedAt;

  @override
  void initState() {
    super.initState();
    _load();
    _timer = Timer.periodic(const Duration(seconds: 2), (_) {
      if (mounted && _autoRefresh) {
        _load(silent: true);
      }
    });
  }

  @override
  void dispose() {
    _timer?.cancel();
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
      setState(() {
        _prevRegisters = _registers;
        _registers = next;
        _simulationMode = res['simulationMode'] == true;
        _updatedAt = res['updatedAt']?.toString();
        _loading = false;
      });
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

  Future<void> _editRegister(int address, String name) async {
    final ctrl = TextEditingController(text: '${_registers[address]}');
    final formKey = GlobalKey<FormState>();

    await showDialog(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text('Edit Holding_Reg[$address]'),
        content: SizedBox(
          width: 360,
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
                  'Current Value: ${_registers[address]}',
                  style: TextStyle(fontSize: 12, color: Colors.grey.shade600),
                ),
                const SizedBox(height: 12),
                TextFormField(
                  controller: ctrl,
                  autofocus: true,
                  keyboardType: const TextInputType.numberWithOptions(signed: true),
                  decoration: const InputDecoration(
                    labelText: 'New Register Value (Integer)',
                  ),
                  validator: (v) =>
                      int.tryParse((v ?? '').trim()) == null ? 'Enter an integer' : null,
                ),
              ],
            ),
          ),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx),
            child: const Text('Cancel'),
          ),
          FilledButton.icon(
            onPressed: () async {
              if (!formKey.currentState!.validate()) return;
              final newVal = int.parse(ctrl.text.trim());
              try {
                await context.read<AuthProvider>().api.patch(
                  '/devices/${widget.deviceId}/registers/$address',
                  {'value': newVal},
                );
                if (ctx.mounted) Navigator.pop(ctx);
                await _load(silent: true);
                if (mounted) {
                  ScaffoldMessenger.of(context).showSnackBar(
                    SnackBar(
                      content: Text('Holding_Reg[$address] updated to $newVal'),
                      duration: const Duration(seconds: 2),
                    ),
                  );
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
    );
  }

  List<_RegDef> _visibleRegisters() {
    final q = _searchCtrl.text.trim().toLowerCase();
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
                            'Holding_Reg[0..999]${_updatedAt != null ? ' • Live' : ''}',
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
                      const Text('Auto (2s)', style: TextStyle(fontSize: 12)),
                      Switch(
                        value: _autoRefresh,
                        onChanged: (v) => setState(() => _autoRefresh = v),
                      ),
                    ],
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
                ],
              ),
              const SizedBox(height: 10),
              SingleChildScrollView(
                scrollDirection: Axis.horizontal,
                child: Row(
                  children: _groups.map((g) {
                    final selected = _selectedGroup == g;
                    return Padding(
                      padding: const EdgeInsets.only(right: 8),
                      child: ChoiceChip(
                        label: Text(g),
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
                        final val = _registers[def.address];
                        final changed = _prevRegisters[def.address] != val;
                        final isReserved = def.group == 'Future / Reserved';

                        return _RegisterMiniCard(
                          address: def.address,
                          name: def.name,
                          group: def.group,
                          unit: def.unit,
                          value: val,
                          changed: changed,
                          isReserved: isReserved,
                          onTap: () => _editRegister(def.address, def.name),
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
