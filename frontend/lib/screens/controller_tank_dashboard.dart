import 'dart:async';
import 'dart:math' as math;
import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../providers/auth_provider.dart';
import '../services/realtime_service.dart';
import '../utils/write_result_helper.dart';
import '../widgets/status_badge.dart';
import '../widgets/tank_history_chart.dart';
import '../utils/ist_time.dart';
import 'tank_sensor_settings_screen.dart';
import 'register_debug_screen.dart';

class ControllerTankDashboard extends StatefulWidget {
  final String deviceId;
  final String? societyName;
  final String? towerName;
  final VoidCallback onBack;
  final Future<void> Function(Map<String, dynamic> device) onEditDevice;
  final bool readOnlyMode;

  const ControllerTankDashboard({
    super.key,
    required this.deviceId,
    this.societyName,
    this.towerName,
    required this.onBack,
    required this.onEditDevice,
    this.readOnlyMode = false,
  });

  @override
  State<ControllerTankDashboard> createState() =>
      _ControllerTankDashboardState();
}

class _ControllerTankDashboardState extends State<ControllerTankDashboard> {
  Map<String, dynamic>? _data;
  bool _loading = true;
  String? _error;
  Timer? _timer;
  StreamSubscription<String>? _wsSub;
  DateTime _lastWsRefresh = DateTime.fromMillisecondsSinceEpoch(0);
  Map<String, dynamic>? _selectedTankForSettings;
  bool _showRegisterDebug = false;
  int? _updatingSlot;

  @override
  void initState() {
    super.initState();
    _load();
    final token = context.read<AuthProvider>().token;
    RealtimeService.instance.subscribeDevice(widget.deviceId, token: token);
    _wsSub = RealtimeService.instance.onDeviceUpdate
        .where((id) => id == widget.deviceId)
        .listen((_) {
      if (!mounted) return;
      final now = DateTime.now();
      if (now.difference(_lastWsRefresh).inMilliseconds < 250) return;
      _lastWsRefresh = now;
      _load(silent: true);
    });
    _timer = Timer.periodic(const Duration(seconds: 3), (_) {
      if (!mounted) return;
      if (_data?['simulationMode'] == true) {
        _load(silent: true);
      } else if (!RealtimeService.instance.isConnected) {
        // Fallback REST refresh every ~15s only when WebSocket is offline
        if (DateTime.now().difference(_lastWsRefresh).inSeconds >= 15) {
          _lastWsRefresh = DateTime.now();
          _load(silent: true);
        }
      }
    });
  }

  @override
  void dispose() {
    _timer?.cancel();
    _wsSub?.cancel();
    RealtimeService.instance.unsubscribeDevice(widget.deviceId);
    super.dispose();
  }

  Future<void> _load({bool silent = false}) async {
    if (!silent) {
      setState(() {
        _loading = true;
        _error = null;
      });
    }
    try {
      final api = context.read<AuthProvider>().api;
      final res = await api.get('/devices/${widget.deviceId}/tanks');
      if (!mounted) return;
      setState(() {
        _data = Map<String, dynamic>.from(res);
        _loading = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _error = e.toString();
        _loading = false;
      });
    }
  }

  Future<void> _toggleSimulation(bool enabled) async {
    try {
      final api = context.read<AuthProvider>().api;
      await api.patch('/communication/simulation', {'enabled': enabled});
      await _load();
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context)
          .showSnackBar(SnackBar(content: Text(e.toString())));
    }
  }

  Future<void> _setRelayMode(int slotNumber, int mode) async {
    final regAddr =
        251 + (slotNumber - 1) * 10 + 4; // SET_RELAY_CONTROL_MODE_{s}
    setState(() => _updatingSlot = slotNumber);
    try {
      final api = context.read<AuthProvider>().api;
      final res =
          await api.patch('/devices/${widget.deviceId}/registers/$regAddr', {
        'value': mode,
      });
      await _load(silent: true);
      if (mounted) {
        final summary = WriteResultSummary.fromApiResponse(res,
            address: regAddr, value: mode);
        ScaffoldMessenger.of(context).showSnackBar(summary.toSnackBar());
      }
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context)
          .showSnackBar(SnackBar(content: Text(e.toString())));
    } finally {
      if (mounted) setState(() => _updatingSlot = null);
    }
  }

  Future<void> _setRelayCommand(int slotNumber, int cmd) async {
    final regAddr = 151 + (slotNumber - 1) * 10 + 6; // RELAY_ON_OFF_CMD_{s}
    setState(() => _updatingSlot = slotNumber);
    try {
      final api = context.read<AuthProvider>().api;
      final res =
          await api.patch('/devices/${widget.deviceId}/registers/$regAddr', {
        'value': cmd,
      });
      await _load(silent: true);
      if (mounted) {
        final summary = WriteResultSummary.fromApiResponse(res,
            address: regAddr, value: cmd);
        ScaffoldMessenger.of(context).showSnackBar(summary.toSnackBar());
      }
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context)
          .showSnackBar(SnackBar(content: Text(e.toString())));
    } finally {
      if (mounted) setState(() => _updatingSlot = null);
    }
  }

  @override
  Widget build(BuildContext context) {
    final simMode = _data?['simulationMode'] == true;
    final device = _data?['device'] as Map<String, dynamic>?;
    final tanks = List<Map<String, dynamic>>.from(
        (_data?['tanks'] as List<dynamic>? ?? [])
            .map((e) => Map<String, dynamic>.from(e)));
    final connectedCount = _data?['connectedSlotCount'] ?? tanks.length;
    return PopScope(
      canPop: false,
      onPopInvokedWithResult: (didPop, _) {
        if (didPop) return;
        if (_showRegisterDebug) {
          setState(() => _showRegisterDebug = false);
          _load();
        } else if (_selectedTankForSettings != null) {
          setState(() => _selectedTankForSettings = null);
          _load();
        } else {
          widget.onBack();
        }
      },
      child: _buildBody(context, simMode, device, tanks, connectedCount),
    );
  }

  Widget _buildBody(
    BuildContext context,
    bool simMode,
    Map<String, dynamic>? device,
    List<Map<String, dynamic>> tanks,
    dynamic connectedCount,
  ) {
    if (_showRegisterDebug) {
      return RegisterDebugScreen(
        deviceId: widget.deviceId,
        deviceName: (device?['name'] ?? 'Controller').toString(),
        onBack: () {
          setState(() => _showRegisterDebug = false);
          _load();
        },
      );
    }
    if (_selectedTankForSettings != null) {
      return TankSensorSettingsScreen(
        deviceId: widget.deviceId,
        tank: _selectedTankForSettings!,
        simulationMode: simMode,
        onBack: () {
          setState(() => _selectedTankForSettings = null);
          _load();
        },
      );
    }

    return Column(
      children: [
        // Compact top navigation & controller header (mobile & laptop responsive)
        Container(
          width: double.infinity,
          padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
          decoration: BoxDecoration(
            color: Theme.of(context).colorScheme.surface,
            border: Border(
              bottom: BorderSide(color: Theme.of(context).dividerColor),
            ),
          ),
          child: LayoutBuilder(
            builder: (ctx, box) {
              final isCompact = box.maxWidth < 680;
              final hwConnected = widget.readOnlyMode ||
                  _data?['connectionStatus'] == 'Connected' ||
                  device?['connectionStatus'] == 'Connected';
              final statusColor = simMode
                  ? Colors.teal
                  : hwConnected
                      ? const Color(0xFF16A34A)
                      : Colors.amber.shade800;
              final statusLabel = simMode
                  ? 'Sim • $connectedCount/8'
                  : hwConnected
                      ? 'Live • $connectedCount/8'
                      : 'Offline • $connectedCount/8';

              final titleBlock = Row(
                mainAxisSize: MainAxisSize.min,
                children: [
                  IconButton(
                    tooltip: 'Back to ${widget.towerName ?? 'Towers'}',
                    onPressed: widget.onBack,
                    icon: const Icon(Icons.arrow_back, size: 20),
                    visualDensity: VisualDensity.compact,
                    padding: EdgeInsets.zero,
                    constraints:
                        const BoxConstraints(minWidth: 34, minHeight: 34),
                  ),
                  const SizedBox(width: 4),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        Row(
                          children: [
                            Flexible(
                              child: Text(
                                device?['name'] ?? 'Controller Dashboard',
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                                style: Theme.of(context)
                                    .textTheme
                                    .titleSmall
                                    ?.copyWith(fontWeight: FontWeight.bold),
                              ),
                            ),
                            const SizedBox(width: 6),
                            Container(
                              padding: const EdgeInsets.symmetric(
                                  horizontal: 7, vertical: 2),
                              decoration: BoxDecoration(
                                color: statusColor.withValues(alpha: 0.12),
                                borderRadius: BorderRadius.circular(10),
                                border: Border.all(
                                    color: statusColor.withValues(alpha: 0.35)),
                              ),
                              child: Row(
                                mainAxisSize: MainAxisSize.min,
                                children: [
                                  Icon(Icons.circle,
                                      size: 7, color: statusColor),
                                  const SizedBox(width: 4),
                                  Text(
                                    statusLabel,
                                    style: TextStyle(
                                      fontSize: 10.5,
                                      fontWeight: FontWeight.w700,
                                      color: statusColor,
                                    ),
                                  ),
                                ],
                              ),
                            ),
                          ],
                        ),
                        Text(
                          [
                            if (widget.societyName != null) widget.societyName!,
                            if (widget.towerName != null) widget.towerName!,
                            if (device != null && !widget.readOnlyMode)
                              'S${device['slaveAddress']} · ${device['macAddress'] ?? device['masterAddress']}',
                          ].join(' • '),
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: TextStyle(
                            fontSize: 11,
                            color: Colors.grey.shade600,
                          ),
                        ),
                      ],
                    ),
                  ),
                ],
              );

              final actionsBlock = Wrap(
                spacing: 4,
                runSpacing: 4,
                crossAxisAlignment: WrapCrossAlignment.center,
                children: [
                  if (!widget.readOnlyMode)
                    Row(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        Text('Sim',
                            style: TextStyle(
                                fontSize: 11, color: Colors.grey.shade700)),
                        Transform.scale(
                          scale: 0.75,
                          child: Switch(
                            materialTapTargetSize:
                                MaterialTapTargetSize.shrinkWrap,
                            value: simMode,
                            onChanged: _toggleSimulation,
                          ),
                        ),
                      ],
                    ),
                  if (device != null && !widget.readOnlyMode) ...[
                    IconButton(
                      tooltip: 'Register Debug',
                      onPressed: () =>
                          setState(() => _showRegisterDebug = true),
                      icon: const Icon(Icons.bug_report_outlined, size: 18),
                      visualDensity: VisualDensity.compact,
                    ),
                    FilledButton.tonalIcon(
                      style: FilledButton.styleFrom(
                        visualDensity: VisualDensity.compact,
                        padding: const EdgeInsets.symmetric(
                            horizontal: 10, vertical: 6),
                        textStyle: const TextStyle(
                            fontSize: 11.5, fontWeight: FontWeight.w600),
                      ),
                      onPressed: () async {
                        await widget.onEditDevice(device);
                        await _load();
                      },
                      icon: const Icon(Icons.tune, size: 15),
                      label: const Text('8 Slots'),
                    ),
                  ],
                  IconButton(
                    tooltip: 'Refresh',
                    onPressed: _load,
                    icon: const Icon(Icons.refresh, size: 18),
                    visualDensity: VisualDensity.compact,
                  ),
                ],
              );

              if (isCompact) {
                return Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    titleBlock,
                    if (!widget.readOnlyMode) ...[
                      const SizedBox(height: 2),
                      Align(
                        alignment: Alignment.centerRight,
                        child: actionsBlock,
                      ),
                    ],
                  ],
                );
              }
              return Row(
                children: [
                  Expanded(child: titleBlock),
                  const SizedBox(width: 8),
                  actionsBlock,
                ],
              );
            },
          ),
        ),

        // Tanks grid
        Expanded(
          child: _loading
              ? const Center(child: CircularProgressIndicator())
              : _error != null
                  ? Center(child: Text('Error: $_error'))
                  : tanks.isEmpty
                      ? Center(
                          child: Column(
                            mainAxisSize: MainAxisSize.min,
                            children: [
                              const Icon(Icons.sensors_off,
                                  size: 56, color: Colors.grey),
                              const SizedBox(height: 12),
                              const Text(
                                'No sensors connected on this controller (0 / 8 slots).',
                                style: TextStyle(
                                    fontSize: 16, fontWeight: FontWeight.w600),
                              ),
                              const SizedBox(height: 6),
                              const Text(
                                'Configure Ultrasonic, Hydrostatic, or Float sensors in slots 1–8 to generate tanks.',
                              ),
                              const SizedBox(height: 14),
                              if (device != null)
                                FilledButton.icon(
                                  onPressed: () async {
                                    await widget.onEditDevice(device);
                                    await _load();
                                  },
                                  icon: const Icon(Icons.tune),
                                  label: const Text('Configure 8 Sensor Slots'),
                                ),
                            ],
                          ),
                        )
                      : LayoutBuilder(
                          builder: (ctx, constraints) {
                            final width = constraints.maxWidth;
                            if (width < 600) {
                              return ListView.separated(
                                padding: const EdgeInsets.all(12),
                                physics: const AlwaysScrollableScrollPhysics(),
                                cacheExtent: 600,
                                itemCount: tanks.length,
                                separatorBuilder: (_, __) =>
                                    const SizedBox(height: 12),
                                itemBuilder: (ctx, i) {
                                  final t = tanks[i];
                                  final slot =
                                      (t['slotNumber'] as num?)?.toInt() ??
                                          (i + 1);
                                  return RepaintBoundary(
                                    child: TankCardWidget(
                                      tank: t,
                                      deviceId: widget.deviceId,
                                      readOnlyMode: widget.readOnlyMode,
                                      scrollableBody: false,
                                      isUpdatingRelay: _updatingSlot == slot,
                                      onSetRelayMode: widget.readOnlyMode
                                          ? null
                                          : (mode) => _setRelayMode(slot, mode),
                                      onSetRelayCommand: widget.readOnlyMode
                                          ? null
                                          : (cmd) =>
                                              _setRelayCommand(slot, cmd),
                                      onOpenSettings: widget.readOnlyMode
                                          ? null
                                          : () => setState(() =>
                                              _selectedTankForSettings = t),
                                      onRenameTank: widget.readOnlyMode
                                          ? null
                                          : () => _renameTankDialog(
                                                slot,
                                                (t['tankName'] ?? 'Tank $slot')
                                                    .toString(),
                                                (t['capacityLiters'] as num?)
                                                    ?.toInt(),
                                              ),
                                    ),
                                  );
                                },
                              );
                            }
                            final crossAxisCount = width > 1100
                                ? 4
                                : width > 780
                                    ? 3
                                    : 2;
                            return GridView.builder(
                              padding: const EdgeInsets.all(16),
                              gridDelegate:
                                  SliverGridDelegateWithFixedCrossAxisCount(
                                crossAxisCount: crossAxisCount,
                                mainAxisSpacing: 12,
                                crossAxisSpacing: 12,
                                mainAxisExtent: 660,
                              ),
                              itemCount: tanks.length,
                              itemBuilder: (ctx, i) {
                                final t = tanks[i];
                                final slot =
                                    (t['slotNumber'] as num?)?.toInt() ??
                                        (i + 1);
                                return RepaintBoundary(
                                  child: TankCardWidget(
                                    tank: t,
                                    deviceId: widget.deviceId,
                                    readOnlyMode: widget.readOnlyMode,
                                    scrollableBody: true,
                                    isUpdatingRelay: _updatingSlot == slot,
                                    onSetRelayMode: widget.readOnlyMode
                                        ? null
                                        : (mode) => _setRelayMode(slot, mode),
                                    onSetRelayCommand: widget.readOnlyMode
                                        ? null
                                        : (cmd) => _setRelayCommand(slot, cmd),
                                    onOpenSettings: widget.readOnlyMode
                                        ? null
                                        : () => setState(
                                            () => _selectedTankForSettings = t),
                                    onRenameTank: widget.readOnlyMode
                                        ? null
                                        : () => _renameTankDialog(
                                            slot,
                                            (t['tankName'] ?? 'Tank $slot')
                                                .toString(),
                                            (t['capacityLiters'] as num?)
                                                ?.toInt(),
                                          ),
                                  ),
                                );
                              },
                            );
                          },
                        ),
        ),
      ],
    );
  }

  Future<void> _renameTankDialog(
    int slot,
    String currentName,
    int? currentCapacityLiters,
  ) async {
    final ctrl = TextEditingController(text: currentName);
    final capCtrl = TextEditingController(
      text: currentCapacityLiters != null && currentCapacityLiters > 0
          ? '$currentCapacityLiters'
          : '',
    );
    final result = await showDialog<Map<String, dynamic>>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text('Edit Tank (Slot #$slot)'),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            TextField(
              controller: ctrl,
              autofocus: true,
              maxLength: 80,
              decoration: const InputDecoration(
                labelText: 'Tank Display Name',
                hintText: 'e.g. Drinking Water, Overhead Tank',
                border: OutlineInputBorder(),
              ),
            ),
            const SizedBox(height: 10),
            TextField(
              controller: capCtrl,
              keyboardType: TextInputType.number,
              decoration: const InputDecoration(
                labelText: 'Tank Capacity (Liters)',
                hintText: 'e.g. 10000',
                suffixText: 'L',
                border: OutlineInputBorder(),
              ),
            ),
          ],
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx),
            child: const Text('Cancel'),
          ),
          ElevatedButton(
            onPressed: () {
              final v = ctrl.text.trim();
              final capText = capCtrl.text.trim();
              final cap = capText.isEmpty ? null : int.tryParse(capText);
              if (v.isNotEmpty) {
                Navigator.pop(ctx, {'name': v, 'capacityLiters': cap});
              }
            },
            child: const Text('Save'),
          ),
        ],
      ),
    );
    ctrl.dispose();
    capCtrl.dispose();
    if (result == null || !mounted) return;
    final newName = result['name'] as String;
    final newCap = result['capacityLiters'] as int?;
    if (newName == currentName && newCap == currentCapacityLiters) return;
    try {
      await context.read<AuthProvider>().api.patch(
        '/devices/${widget.deviceId}/tanks/$slot/name',
        {
          'tankName': newName,
          if (newCap != null && newCap > 0) 'capacityLiters': newCap,
        },
      );
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(
            newCap != null
                ? 'Saved "$newName" (${newCap} L)'
                : 'Tank renamed to "$newName"',
          ),
        ),
      );
      _load(silent: true);
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text('Update failed: $e'), backgroundColor: Colors.red),
      );
    }
  }
}

class TankCardWidget extends StatelessWidget {
  final Map<String, dynamic> tank;
  final String? deviceId;
  final bool readOnlyMode;
  final VoidCallback? onOpenSettings;
  final VoidCallback? onRenameTank;
  final ValueChanged<int>? onSetRelayMode;
  final ValueChanged<int>? onSetRelayCommand;
  final bool isUpdatingRelay;
  final bool scrollableBody;

  const TankCardWidget({
    super.key,
    required this.tank,
    this.deviceId,
    this.readOnlyMode = true,
    this.onOpenSettings,
    this.onRenameTank,
    this.onSetRelayMode,
    this.onSetRelayCommand,
    this.isUpdatingRelay = false,
    this.scrollableBody = true,
  });

  String _formatTime(String? iso) {
    if (iso == null || iso.isEmpty) return '--';
    return IstTime.formatTime12h(iso);
  }

  @override
  Widget build(BuildContext context) {
    final slotNumber = tank['slotNumber'] ?? 1;
    final tankName = (tank['tankName'] ?? 'Tank $slotNumber').toString();
    final sensorType = (tank['sensorType'] ?? 'Ultrasonic').toString();
    final int? levelPercent = tank['levelPercent'] != null
        ? (tank['levelPercent'] as num).toInt()
        : null;
    final status = (tank['status'] ?? 'NO DATA').toString();
    final isSimulated = tank['isSimulated'] == true;
    final bool isInvalid = !isSimulated && tank['dataQuality'] == 'INVALID';
    final bool isStale = !isSimulated &&
        (tank['isStale'] == true || tank['dataQuality'] == 'STALE');
    final bool isOnline = isSimulated
        ? (levelPercent != null && status != 'Not Connected')
        : (tank['isOnline'] == true &&
            !isStale &&
            !isInvalid &&
            levelPercent != null);
    final bool hasLevel = !isInvalid && levelPercent != null;

    final settings = tank['settings'] as Map<String, dynamic>?;
    final int? tankHeightCm = (settings?['tankHeightCm'] as num?)?.toInt();
    final int lowerLevel = (settings?['lowerLevel'] as num?)?.toInt() ?? 20;
    final int upperLevel = (settings?['upperLevel'] as num?)?.toInt() ?? 90;

    final int? measuredWaterCm =
        (tank['measuredWaterLevelCm'] as num?)?.toInt();
    final int? measuredDistCm =
        (tank['measuredDistanceCm'] as num?)?.toInt();
    final bool inconsistentWaterCm =
        levelPercent == 0 && measuredWaterCm != null && measuredWaterCm > 0;
    final bool unverifiedZeroDist =
        measuredDistCm == 0 && levelPercent != null && levelPercent < 100;
    final int? calcWaterCm = (hasLevel && tankHeightCm != null && tankHeightCm > 0)
        ? ((tankHeightCm * levelPercent) / 100).round()
        : null;
    final int? waterLevelCm = hasLevel
        ? (inconsistentWaterCm ? null : (measuredWaterCm ?? calcWaterCm))
        : null;
    final int? distanceCm = hasLevel
        ? (unverifiedZeroDist
            ? null
            : (measuredDistCm ??
                (calcWaterCm != null && tankHeightCm != null
                    ? (tankHeightCm - calcWaterCm).clamp(0, 9999)
                    : null)))
        : null;

    final int relayControlMode = (tank['relayControlMode'] as num?)?.toInt() ??
        (settings?['relayControlMode'] as num?)?.toInt() ??
        0;
    final bool isManualMode = relayControlMode == 0;
    final int? relayCmd = (tank['relayCmd'] as num?)?.toInt();
    final bool? relayOn = tank['relayOn'] is bool
        ? tank['relayOn'] as bool
        : (isSimulated
            ? ((tank['relayCmd'] as num?)?.toInt() == 1 ||
                (isOnline && !isManualMode && levelPercent <= lowerLevel))
            : null);
    final String faultState =
        (tank['faultState'] ?? (isSimulated ? 'NO_FAULT' : 'UNKNOWN'))
            .toString();
    final String sensorConnState =
        (tank['sensorConnectState'] ?? (isSimulated ? 'CONNECTED' : 'UNKNOWN'))
            .toString();
    final int modeRegAddr = (tank['relayModeRegAddress'] as num?)?.toInt() ??
        (251 + ((slotNumber as num).toInt() - 1) * 10 + 4);
    final int cmdRegAddr = (tank['relayCmdRegAddress'] as num?)?.toInt() ??
        (151 + ((slotNumber as num).toInt() - 1) * 10 + 6);
    final String rightMetricTitle = sensorType == 'Hydrostatic'
        ? 'Pressure'
        : sensorType == 'Float'
            ? 'Switch'
            : 'Distance';
    final String rightMetricValue = !hasLevel
        ? '--'
        : sensorType == 'Hydrostatic'
            ? '${(levelPercent * 0.0045).toStringAsFixed(2)} bar'
            : sensorType == 'Float'
                ? (levelPercent >= 78
                    ? 'HIGH'
                    : levelPercent <= 30
                        ? 'LOW'
                        : 'NORMAL')
                : (distanceCm != null ? '$distanceCm cm' : '--');

    final content = Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
            // Header: Tank Name + Sensor Type subtitle + Settings icon
            Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        tankName,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: const TextStyle(
                            fontWeight: FontWeight.bold, fontSize: 16),
                      ),
                      const SizedBox(height: 2),
                      Text(
                        '$sensorType Sensor • Slot #$slotNumber',
                        style: TextStyle(
                            fontSize: 12, color: Colors.grey.shade600),
                      ),
                    ],
                  ),
                ),
                if (onRenameTank != null) ...[
                  IconButton(
                    tooltip: 'Rename Tank $slotNumber',
                    icon: Icon(Icons.edit_outlined,
                        size: 18, color: Colors.grey.shade600),
                    padding: EdgeInsets.zero,
                    constraints: const BoxConstraints(),
                    onPressed: onRenameTank,
                  ),
                  const SizedBox(width: 8),
                ],
                if (onOpenSettings != null)
                  IconButton(
                    tooltip: 'Tank $slotNumber Settings',
                    icon:
                        Icon(Icons.tune, size: 19, color: Colors.grey.shade600),
                    padding: EdgeInsets.zero,
                    constraints: const BoxConstraints(),
                    onPressed: onOpenSettings,
                  ),
              ],
            ),
            const SizedBox(height: 10),

            // 3D Cylindrical Tank Graphic (fixed height so all tanks stay uniform size)
            Center(
              child: Tooltip(
                message: onOpenSettings != null
                    ? 'Double-click % / status to open Tank $slotNumber settings'
                    : '$tankName ($sensorType)',
                child: GestureDetector(
                  onDoubleTap: onOpenSettings,
                  child: MouseRegion(
                    cursor: onOpenSettings != null
                        ? SystemMouseCursors.click
                        : SystemMouseCursors.basic,
                    child: RepaintBoundary(
                      child: SizedBox(
                        width: 156,
                        height: 205,
                        child: _Animated3DTank(
                          fillFraction: hasLevel
                              ? (levelPercent.clamp(0, 100) / 100.0)
                              : 0.0,
                          upperFraction: (upperLevel.clamp(0, 100) / 100.0),
                          lowerFraction: (lowerLevel.clamp(0, 100) / 100.0),
                          isOnline: isOnline,
                          hasData: hasLevel,
                          isStale: isStale || (!isOnline && hasLevel),
                        ),
                      ),
                    ),
                  ),
                ),
              ),
            ),
            const SizedBox(height: 10),

            // Telemetry Summary
            Builder(
              builder: (_) {
                final capacityLiters =
                    (tank['capacityLiters'] as num?)?.toInt();
                final currentLiters =
                    (tank['currentLiters'] as num?)?.toInt() ??
                        (capacityLiters != null &&
                                capacityLiters > 0 &&
                                hasLevel
                            ? ((capacityLiters * levelPercent) / 100).round()
                            : null);
                if (readOnlyMode) {
                  return Row(
                    children: [
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text('Water Volume',
                                style: TextStyle(
                                    fontSize: 11, color: Colors.grey.shade600)),
                            const SizedBox(height: 2),
                            Text(
                              currentLiters != null
                                  ? (capacityLiters != null &&
                                          capacityLiters > 0
                                      ? '$currentLiters L / $capacityLiters L'
                                      : '$currentLiters L')
                                  : '-- L',
                              style: const TextStyle(
                                  fontWeight: FontWeight.bold, fontSize: 13),
                            ),
                          ],
                        ),
                      ),
                    ],
                  );
                }
                return Row(
                  children: [
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text('Water Level',
                              style: TextStyle(
                                  fontSize: 11, color: Colors.grey.shade600)),
                          const SizedBox(height: 2),
                          Text(
                            waterLevelCm != null ? '$waterLevelCm cm' : '-- cm',
                            style: const TextStyle(
                                fontWeight: FontWeight.bold, fontSize: 13),
                          ),
                        ],
                      ),
                    ),
                    if (capacityLiters != null && capacityLiters > 0)
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text('Volume',
                                style: TextStyle(
                                    fontSize: 11, color: Colors.grey.shade600)),
                            const SizedBox(height: 2),
                            Text(
                              currentLiters != null
                                  ? '$currentLiters / $capacityLiters L'
                                  : '-- / $capacityLiters L',
                              style: const TextStyle(
                                  fontWeight: FontWeight.bold, fontSize: 13),
                            ),
                          ],
                        ),
                      )
                    else if (rightMetricTitle != 'Distance')
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(rightMetricTitle,
                                style: TextStyle(
                                    fontSize: 11, color: Colors.grey.shade600)),
                            const SizedBox(height: 2),
                            Text(
                              rightMetricValue,
                              style: const TextStyle(
                                  fontWeight: FontWeight.bold, fontSize: 13),
                            ),
                          ],
                        ),
                      ),
                  ],
                );
              },
            ),
            const Divider(height: 18),

            // Register-wise Auto / Manual Mode + Manual ON/OFF Control
            SizedBox(
              width: double.infinity,
              child: Wrap(
                alignment: WrapAlignment.spaceBetween,
                crossAxisAlignment: WrapCrossAlignment.center,
                spacing: 6,
                runSpacing: 6,
                children: [
                Tooltip(
                  message: readOnlyMode
                      ? 'Relay Control Mode'
                      : 'SET_RELAY_CONTROL_MODE_$slotNumber (Holding_Reg[$modeRegAddr])',
                  child: Text(
                    readOnlyMode ? 'Mode' : 'Mode (Reg $modeRegAddr)',
                    style: TextStyle(
                      fontSize: 11,
                      fontWeight: FontWeight.w500,
                      color: Colors.grey.shade600,
                    ),
                  ),
                ),
                if (onSetRelayMode != null)
                  Container(
                    decoration: BoxDecoration(
                      color: Colors.grey.withValues(alpha: 0.12),
                      borderRadius: BorderRadius.circular(8),
                    ),
                    padding: const EdgeInsets.all(2),
                    child: Row(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        _ModeChip(
                          label: 'Auto',
                          selected: relayControlMode == 1,
                          activeColor: const Color(0xFF0284C7),
                          onTap:
                              isUpdatingRelay ? null : () => onSetRelayMode!(1),
                        ),
                        const SizedBox(width: 2),
                        _ModeChip(
                          label: 'Manual',
                          selected: isManualMode,
                          activeColor: const Color(0xFFD97706),
                          onTap:
                              isUpdatingRelay ? null : () => onSetRelayMode!(0),
                        ),
                      ],
                    ),
                  )
                else
                  Text(
                    isManualMode
                        ? 'Manual'
                        : relayControlMode == 1
                            ? 'Auto'
                            : 'Timer',
                    style: TextStyle(
                      fontSize: 11,
                      fontWeight: FontWeight.w600,
                      color: isManualMode
                          ? const Color(0xFFD97706)
                          : const Color(0xFF0284C7),
                    ),
                  ),
              ],
              ),
            ),
            const SizedBox(height: 8),

            // Footer: Relay status + Manual ON/OFF buttons + Timestamp
            SizedBox(
              width: double.infinity,
              child: Wrap(
                alignment: WrapAlignment.spaceBetween,
                crossAxisAlignment: WrapCrossAlignment.center,
                spacing: 6,
                runSpacing: 6,
                children: [
                Container(
                  padding:
                      const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
                  decoration: BoxDecoration(
                    color: relayOn == true
                        ? const Color(0xFF10B981).withValues(alpha: 0.14)
                        : Colors.grey.withValues(alpha: 0.12),
                    borderRadius: BorderRadius.circular(14),
                  ),
                  child: Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Icon(
                        Icons.power_settings_new,
                        size: 13,
                        color: relayOn == true
                            ? const Color(0xFF059669)
                            : Colors.grey.shade600,
                      ),
                      const SizedBox(width: 4),
                      Text(
                        relayOn == null
                            ? 'Relay: —'
                            : (relayOn ? 'Relay: ON' : 'Relay: OFF'),
                        style: TextStyle(
                          fontSize: 11,
                          fontWeight: FontWeight.w600,
                          color: relayOn == true
                              ? const Color(0xFF059669)
                              : Colors.grey.shade600,
                        ),
                      ),
                    ],
                  ),
                ),
                if (onSetRelayCommand != null) ...[
                  const SizedBox(width: 6),
                  Tooltip(
                    message: isManualMode
                        ? 'Turn ON (RELAY_ON_OFF_CMD_$slotNumber, Reg $cmdRegAddr)'
                        : 'Switch to Manual mode to enable ON/OFF',
                    child: _RelayCmdButton(
                      label: 'ON',
                      enabled: isManualMode && !isUpdatingRelay,
                      active: isManualMode && relayCmd == 1,
                      activeColor: const Color(0xFF059669),
                      onPressed: () => onSetRelayCommand!(1),
                    ),
                  ),
                  const SizedBox(width: 4),
                  Tooltip(
                    message: isManualMode
                        ? 'Turn OFF (RELAY_ON_OFF_CMD_$slotNumber, Reg $cmdRegAddr)'
                        : 'Switch to Manual mode to enable ON/OFF',
                    child: _RelayCmdButton(
                      label: 'OFF',
                      enabled: isManualMode && !isUpdatingRelay,
                      active: isManualMode && relayCmd == 0,
                      activeColor: const Color(0xFFDC2626),
                      onPressed: () => onSetRelayCommand!(0),
                    ),
                  ),
                ],
                Text(
                  _formatTime(tank['updatedAt']?.toString()),
                  style: TextStyle(fontSize: 10, color: Colors.grey.shade500),
                ),
              ],
              ),
            ),
            if (tank['rejectionReason'] != null) ...[
              const SizedBox(height: 6),
              Container(
                width: double.infinity,
                padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 5),
                decoration: BoxDecoration(
                  color: Colors.orange.withValues(alpha: 0.12),
                  borderRadius: BorderRadius.circular(6),
                  border: Border.all(color: Colors.orange.withValues(alpha: 0.4)),
                ),
                child: Text(
                  'Held last good (${tank['sensorQuality'] ?? 'SUSPECT'}): ${tank['rejectionReason']}',
                  style: TextStyle(fontSize: 10.5, color: Colors.orange.shade800),
                ),
              ),
            ],
            if (!readOnlyMode && !isSimulated) ...[
              const SizedBox(height: 4),
              Text(
                'Raw V1: ${tank['latestRawValue1'] ?? '-'} · Raw %: ${tank['latestRawPct'] ?? '-'} · Quality: ${tank['sensorQuality'] ?? tank['dataQuality'] ?? 'UNKNOWN'}',
                style: TextStyle(fontSize: 10, color: Colors.grey.shade600),
              ),
            ],
            if (deviceId != null) ...[
              const Divider(height: 14),
              TankHistoryChartWidget(
                deviceId: deviceId!,
                sensorSlot: (slotNumber as num).toInt(),
                tankName: tankName,
                showQuality: !readOnlyMode,
              ),
            ],
          ],
    );

    return Card(
      elevation: 1.5,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(14),
        side: BorderSide(
          color: Theme.of(context).dividerColor.withValues(alpha: 0.45),
        ),
      ),
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: scrollableBody
            ? SingleChildScrollView(child: content)
            : content,
      ),
    );
  }
}

class _Animated3DTank extends StatefulWidget {
  final double fillFraction;
  final double upperFraction;
  final double lowerFraction;
  final bool isOnline;
  final bool hasData;
  final bool isStale;

  const _Animated3DTank({
    required this.fillFraction,
    required this.upperFraction,
    required this.lowerFraction,
    required this.isOnline,
    this.hasData = false,
    this.isStale = false,
  });

  @override
  State<_Animated3DTank> createState() => _Animated3DTankState();
}

class _Animated3DTankState extends State<_Animated3DTank>
    with SingleTickerProviderStateMixin {
  late final AnimationController _waveCtrl;

  @override
  void initState() {
    super.initState();
    _waveCtrl = AnimationController(
      vsync: this,
      duration: const Duration(milliseconds: 2800),
    )..repeat();
  }

  @override
  void dispose() {
    _waveCtrl.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return TweenAnimationBuilder<double>(
      tween: Tween<double>(end: widget.fillFraction.clamp(0.0, 1.0)),
      duration: const Duration(milliseconds: 900),
      curve: Curves.easeInOutCubic,
      builder: (context, animatedFill, _) {
        final displayPct = (animatedFill * 100).round();
        return Center(
          child: AspectRatio(
            aspectRatio: 372 / 512,
            child: LayoutBuilder(
              builder: (context, box) {
                final w = box.maxWidth;
                final h = box.maxHeight;
                return Stack(
                  alignment: Alignment.center,
                  children: [
                    // Base 3D ribbed tank shell
                    Image.asset(
                      'assets/images/tank_shell.png',
                      width: w,
                      height: h,
                      fit: BoxFit.contain,
                    ),
                    // Animated water, waves, bubbles & threshold lines inside cutaway window
                    Positioned.fill(
                      child: AnimatedBuilder(
                        animation: _waveCtrl,
                        builder: (context, _) {
                          return CustomPaint(
                            painter: _TankWaterWindowPainter(
                              fillFraction: animatedFill,
                              upperFraction: widget.upperFraction,
                              lowerFraction: widget.lowerFraction,
                              wavePhase: _waveCtrl.value,
                              isOnline: widget.hasData || widget.isOnline,
                            ),
                          );
                        },
                      ),
                    ),
                    // Dark navy pill badge inside upper-middle of cutaway window
                    Positioned(
                      top: h * 0.315,
                      child: Container(
                        padding: const EdgeInsets.symmetric(
                            horizontal: 11, vertical: 4),
                        decoration: BoxDecoration(
                          color:
                              const Color(0xFF0F172A).withValues(alpha: 0.92),
                          borderRadius: BorderRadius.circular(8),
                          border: Border.all(
                            color: widget.hasData && widget.isStale
                                ? const Color(0xFFF59E0B)
                                : Colors.white.withValues(alpha: 0.85),
                            width: 1.2,
                          ),
                          boxShadow: [
                            BoxShadow(
                              color: Colors.black.withValues(alpha: 0.25),
                              blurRadius: 6,
                              offset: const Offset(0, 2),
                            ),
                          ],
                        ),
                        child: Text(
                          widget.hasData ? '$displayPct%' : 'NO DATA',
                          style: TextStyle(
                            color: widget.hasData && widget.isStale
                                ? const Color(0xFFFCD34D)
                                : Colors.white,
                            fontWeight: FontWeight.bold,
                            fontSize: widget.hasData ? 13 : 10,
                            letterSpacing: widget.hasData ? 0.2 : 0.6,
                          ),
                        ),
                      ),
                    ),
                  ],
                );
              },
            ),
          ),
        );
      },
    );
  }
}

class _TankWaterWindowPainter extends CustomPainter {
  final double fillFraction;
  final double upperFraction;
  final double lowerFraction;
  final double wavePhase;
  final bool isOnline;

  _TankWaterWindowPainter({
    required this.fillFraction,
    required this.upperFraction,
    required this.lowerFraction,
    required this.wavePhase,
    required this.isOnline,
  });

  static const List<List<double>> _bubbles = [
    [0.22, 0.15, 2.2, 1.0],
    [0.38, 0.42, 1.6, 1.4],
    [0.54, 0.28, 2.6, 0.9],
    [0.70, 0.65, 1.8, 1.3],
    [0.82, 0.35, 1.5, 1.6],
    [0.31, 0.78, 2.4, 1.1],
    [0.62, 0.84, 1.7, 1.5],
    [0.46, 0.56, 2.9, 0.85],
    [0.16, 0.62, 1.4, 1.2],
    [0.76, 0.18, 2.1, 1.35],
    [0.50, 0.10, 1.8, 1.15],
    [0.41, 0.90, 2.0, 1.25],
  ];

  @override
  void paint(Canvas canvas, Size size) {
    // Cutaway window bounds aligned to tank_shell.png (372x512)
    final winLeft = size.width * 0.212;
    final winRight = size.width * 0.788;
    final winTop = size.height * 0.255;
    final winBottom = size.height * 0.870;
    final winWidth = winRight - winLeft;
    final winRect = Rect.fromLTRB(winLeft, winTop, winRight, winBottom);
    final winRRect = RRect.fromRectAndRadius(
      winRect,
      Radius.circular(winWidth * 0.085),
    );

    // Scale 0%..100% aligned to the printed 0% and 100% tick marks
    final scaleBottom = size.height * 0.848;
    final scaleTop = size.height * 0.285;
    final scaleRange = scaleBottom - scaleTop;

    canvas.save();
    canvas.clipRRect(winRRect);

    if (isOnline && fillFraction > 0.002) {
      final waterTopY = scaleBottom - scaleRange * fillFraction.clamp(0.0, 1.0);
      final twoPi = math.pi * 2.0;

      // Back wave (deeper blue)
      final backWave = Path()..moveTo(winLeft, winBottom);
      for (double x = winLeft; x <= winRight; x += 2.0) {
        final nx = (x - winLeft) / winWidth;
        final dy = math.sin(nx * twoPi * 1.4 - wavePhase * twoPi + 1.2) * 2.4;
        backWave.lineTo(x, waterTopY + dy);
      }
      backWave
        ..lineTo(winRight, winBottom)
        ..close();
      canvas.drawPath(
        backWave,
        Paint()..color = const Color(0xFF0369A1).withValues(alpha: 0.55),
      );

      // Front animated water body with rich translucent blue gradient
      final frontWave = Path()..moveTo(winLeft, winBottom);
      for (double x = winLeft; x <= winRight; x += 2.0) {
        final nx = (x - winLeft) / winWidth;
        final dy = math.sin(nx * twoPi * 1.8 + wavePhase * twoPi) * 2.6 +
            math.cos(nx * twoPi * 3.1 - wavePhase * twoPi) * 0.9;
        frontWave.lineTo(x, waterTopY + dy);
      }
      frontWave
        ..lineTo(winRight, winBottom)
        ..close();

      final waterPaint = Paint()
        ..shader = LinearGradient(
          begin: Alignment.topCenter,
          end: Alignment.bottomCenter,
          colors: [
            const Color(0xFF38BDF8).withValues(alpha: 0.72),
            const Color(0xFF0284C7).withValues(alpha: 0.82),
            const Color(0xFF075985).withValues(alpha: 0.88),
          ],
        ).createShader(Rect.fromLTRB(winLeft, waterTopY, winRight, winBottom));
      canvas.drawPath(frontWave, waterPaint);

      // Subtle vertical glass shimmer inside water
      canvas.drawRect(
        Rect.fromLTRB(winLeft + winWidth * 0.08, waterTopY,
            winLeft + winWidth * 0.22, winBottom),
        Paint()
          ..shader = LinearGradient(
            begin: Alignment.centerLeft,
            end: Alignment.centerRight,
            colors: [
              Colors.white.withValues(alpha: 0.0),
              Colors.white.withValues(alpha: 0.14),
              Colors.white.withValues(alpha: 0.0),
            ],
          ).createShader(winRect),
      );

      // Bright surface meniscus line
      final crest = Path();
      for (double x = winLeft; x <= winRight; x += 2.0) {
        final nx = (x - winLeft) / winWidth;
        final dy = math.sin(nx * twoPi * 1.8 + wavePhase * twoPi) * 2.6 +
            math.cos(nx * twoPi * 3.1 - wavePhase * twoPi) * 0.9;
        if (x == winLeft) {
          crest.moveTo(x, waterTopY + dy);
        } else {
          crest.lineTo(x, waterTopY + dy);
        }
      }
      canvas.drawPath(
        crest,
        Paint()
          ..color = const Color(0xFFE0F2FE).withValues(alpha: 0.92)
          ..style = PaintingStyle.stroke
          ..strokeWidth = 1.6,
      );

      // Rising animated bubbles inside the water column
      final waterHeight =
          (winBottom - waterTopY).clamp(0.0, winBottom - winTop);
      if (waterHeight > 12) {
        final bubbleFill = Paint()
          ..color = const Color(0xFFBAE6FD).withValues(alpha: 0.45);
        final bubbleRim = Paint()
          ..color = Colors.white.withValues(alpha: 0.65)
          ..style = PaintingStyle.stroke
          ..strokeWidth = 0.7;
        for (final b in _bubbles) {
          final bx = winLeft +
              b[0] * winWidth +
              math.sin(wavePhase * twoPi + b[1] * 6.0) * 2.0;
          final progress = (b[1] + wavePhase * b[3]) % 1.0;
          final by = winBottom - progress * (waterHeight - 6) - 3;
          if (by > waterTopY + 3 && by < winBottom - 2) {
            final r = b[2];
            canvas.drawCircle(Offset(bx, by), r, bubbleFill);
            canvas.drawCircle(Offset(bx, by), r, bubbleRim);
          }
        }
      }
    }

    // Upper & Lower threshold dashed guide lines
    void drawDashed(double frac, Color color) {
      final y = scaleBottom - scaleRange * frac.clamp(0.0, 1.0);
      final p = Paint()
        ..color = color.withValues(alpha: 0.8)
        ..strokeWidth = 1.2;
      double x = winLeft + 4;
      while (x < winRight - 4) {
        canvas.drawLine(
            Offset(x, y), Offset((x + 5).clamp(winLeft, winRight - 4), y), p);
        x += 8;
      }
    }

    drawDashed(upperFraction, const Color(0xFF38BDF8));
    drawDashed(lowerFraction, const Color(0xFFF59E0B));

    canvas.restore();
  }

  @override
  bool shouldRepaint(covariant _TankWaterWindowPainter oldDelegate) =>
      oldDelegate.fillFraction != fillFraction ||
      oldDelegate.upperFraction != upperFraction ||
      oldDelegate.lowerFraction != lowerFraction ||
      oldDelegate.wavePhase != wavePhase ||
      oldDelegate.isOnline != isOnline;
}

class _ModeChip extends StatelessWidget {
  final String label;
  final bool selected;
  final Color activeColor;
  final VoidCallback? onTap;

  const _ModeChip({
    required this.label,
    required this.selected,
    required this.activeColor,
    required this.onTap,
  });

  @override
  Widget build(BuildContext context) {
    return InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(6),
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
        decoration: BoxDecoration(
          color: selected ? activeColor : Colors.transparent,
          borderRadius: BorderRadius.circular(6),
        ),
        child: Text(
          label,
          style: TextStyle(
            fontSize: 11,
            fontWeight: FontWeight.w600,
            color: selected ? Colors.white : Colors.grey.shade700,
          ),
        ),
      ),
    );
  }
}

class _RelayCmdButton extends StatelessWidget {
  final String label;
  final bool enabled;
  final bool active;
  final Color activeColor;
  final VoidCallback onPressed;

  const _RelayCmdButton({
    required this.label,
    required this.enabled,
    required this.active,
    required this.activeColor,
    required this.onPressed,
  });

  @override
  Widget build(BuildContext context) {
    final Color bg = !enabled
        ? Colors.grey.withValues(alpha: 0.08)
        : active
            ? activeColor
            : activeColor.withValues(alpha: 0.10);
    final Color fg = !enabled
        ? Colors.grey.shade400
        : active
            ? Colors.white
            : activeColor;
    final Color border = !enabled
        ? Colors.grey.withValues(alpha: 0.25)
        : activeColor.withValues(alpha: 0.5);

    return Material(
      color: bg,
      borderRadius: BorderRadius.circular(6),
      child: InkWell(
        onTap: enabled ? onPressed : null,
        borderRadius: BorderRadius.circular(6),
        child: Container(
          padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 4),
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(6),
            border: Border.all(color: border),
          ),
          child: Text(
            label,
            style: TextStyle(
              fontSize: 11,
              fontWeight: FontWeight.bold,
              color: fg,
            ),
          ),
        ),
      ),
    );
  }
}
