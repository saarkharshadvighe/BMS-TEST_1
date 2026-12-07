import 'dart:async';
import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../providers/auth_provider.dart';
import '../widgets/status_badge.dart';
import 'tank_sensor_settings_screen.dart';
import 'register_debug_screen.dart';

class ControllerTankDashboard extends StatefulWidget {
  final String deviceId;
  final String? societyName;
  final String? towerName;
  final VoidCallback onBack;
  final Future<void> Function(Map<String, dynamic> device) onEditDevice;

  const ControllerTankDashboard({
    super.key,
    required this.deviceId,
    this.societyName,
    this.towerName,
    required this.onBack,
    required this.onEditDevice,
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
  Map<String, dynamic>? _selectedTankForSettings;
  bool _showRegisterDebug = false;
  int? _updatingSlot;

  @override
  void initState() {
    super.initState();
    _load();
    _timer = Timer.periodic(const Duration(seconds: 3), (_) {
      if (mounted && _data?['simulationMode'] == true) {
        _load(silent: true);
      }
    });
  }

  @override
  void dispose() {
    _timer?.cancel();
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
    final regAddr = 251 + (slotNumber - 1) * 10 + 4; // SET_RELAY_CONTROL_MODE_{s}
    setState(() => _updatingSlot = slotNumber);
    try {
      final api = context.read<AuthProvider>().api;
      await api.patch('/devices/${widget.deviceId}/registers/$regAddr', {
        'value': mode,
      });
      await _load(silent: true);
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
      await api.patch('/devices/${widget.deviceId}/registers/$regAddr', {
        'value': cmd,
      });
      await _load(silent: true);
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

    final tanks = List<Map<String, dynamic>>.from(
        (_data?['tanks'] as List<dynamic>? ?? [])
            .map((e) => Map<String, dynamic>.from(e)));
    final connectedCount = _data?['connectedSlotCount'] ?? tanks.length;

    return Column(
      children: [
        // Top navigation & controller header (mobile-safe, zero clipping)
        Container(
          width: double.infinity,
          padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
          decoration: BoxDecoration(
            color: Theme.of(context).colorScheme.surface,
            border: Border(
              bottom: BorderSide(color: Theme.of(context).dividerColor),
            ),
          ),
          child: Wrap(
            spacing: 10,
            runSpacing: 8,
            crossAxisAlignment: WrapCrossAlignment.center,
            alignment: WrapAlignment.spaceBetween,
            children: [
              ConstrainedBox(
                constraints: const BoxConstraints(maxWidth: 460),
                child: Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    OutlinedButton.icon(
                      style: OutlinedButton.styleFrom(
                        padding: const EdgeInsets.symmetric(
                            horizontal: 10, vertical: 8),
                      ),
                      onPressed: widget.onBack,
                      icon: const Icon(Icons.arrow_back, size: 16),
                      label: Text(
                        widget.towerName ?? 'Back',
                        overflow: TextOverflow.ellipsis,
                      ),
                    ),
                    const SizedBox(width: 10),
                    Flexible(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            device?['name'] ?? 'Controller Dashboard',
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: Theme.of(context)
                                .textTheme
                                .titleMedium
                                ?.copyWith(fontWeight: FontWeight.bold),
                          ),
                          Text(
                            [
                              if (widget.societyName != null)
                                widget.societyName!,
                              if (widget.towerName != null) widget.towerName!,
                              if (device != null)
                                'MAC: ${device['macAddress'] ?? device['masterAddress']} • Slave: ${device['slaveAddress']}',
                            ].join('  •  '),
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
                runSpacing: 8,
                crossAxisAlignment: WrapCrossAlignment.center,
                children: [
                  if (device != null)
                    StatusBadge.connection(
                        device['connectionStatus'] ?? 'Not Connected'),
                  Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      const Text('Live Sim', style: TextStyle(fontSize: 12)),
                      const SizedBox(width: 4),
                      Switch(
                        value: simMode,
                        onChanged: _toggleSimulation,
                      ),
                    ],
                  ),
                  if (device != null) ...[
                    OutlinedButton.icon(
                      onPressed: () =>
                          setState(() => _showRegisterDebug = true),
                      icon: const Icon(Icons.bug_report_outlined, size: 16),
                      label: const Text('Debug'),
                    ),
                    FilledButton.icon(
                      onPressed: () async {
                        await widget.onEditDevice(device);
                        await _load();
                      },
                      icon: const Icon(Icons.tune, size: 16),
                      label: const Text('8 Slots'),
                    ),
                  ],
                ],
              ),
            ],
          ),
        ),

        // Info bar
        Padding(
          padding: const EdgeInsets.fromLTRB(12, 8, 12, 4),
          child: Card(
            color: simMode
                ? Colors.teal.withValues(alpha: 0.08)
                : Colors.amber.withValues(alpha: 0.10),
            child: Padding(
              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
              child: Row(
                children: [
                  Icon(
                    simMode ? Icons.water_drop : Icons.info_outline,
                    size: 18,
                    color: simMode ? Colors.teal : Colors.amber.shade800,
                  ),
                  const SizedBox(width: 8),
                  Expanded(
                    child: Text(
                      simMode
                          ? 'Simulation ON — $connectedCount/8 tank(s) live (3s).'
                          : 'Hardware Not Connected — $connectedCount tank(s). Toggle "Live Sim" to preview.',
                      style: const TextStyle(fontSize: 12),
                    ),
                  ),
                  IconButton(
                    tooltip: 'Refresh',
                    onPressed: _load,
                    icon: const Icon(Icons.refresh, size: 18),
                    visualDensity: VisualDensity.compact,
                  ),
                ],
              ),
            ),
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
                            final crossAxisCount = width > 1100
                                ? 4
                                : width > 780
                                    ? 3
                                    : width > 500
                                        ? 2
                                        : 1;
                            return GridView.builder(
                              padding: const EdgeInsets.all(16),
                              gridDelegate:
                                  SliverGridDelegateWithFixedCrossAxisCount(
                                crossAxisCount: crossAxisCount,
                                mainAxisSpacing: 12,
                                crossAxisSpacing: 12,
                                mainAxisExtent: 445,
                              ),
                              itemCount: tanks.length,
                              itemBuilder: (ctx, i) {
                                final t = tanks[i];
                                final slot = (t['slotNumber'] as num?)?.toInt() ?? (i + 1);
                                return TankCardWidget(
                                  tank: t,
                                  isUpdatingRelay: _updatingSlot == slot,
                                  onSetRelayMode: (mode) => _setRelayMode(slot, mode),
                                  onSetRelayCommand: (cmd) => _setRelayCommand(slot, cmd),
                                  onOpenSettings: () => setState(
                                      () => _selectedTankForSettings = t),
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

class TankCardWidget extends StatelessWidget {
  final Map<String, dynamic> tank;
  final VoidCallback? onOpenSettings;
  final ValueChanged<int>? onSetRelayMode;
  final ValueChanged<int>? onSetRelayCommand;
  final bool isUpdatingRelay;

  const TankCardWidget({
    super.key,
    required this.tank,
    this.onOpenSettings,
    this.onSetRelayMode,
    this.onSetRelayCommand,
    this.isUpdatingRelay = false,
  });

  String _formatTime(String? iso) {
    final dt = iso != null ? DateTime.tryParse(iso)?.toLocal() : DateTime.now();
    final t = dt ?? DateTime.now();
    final hour12 = t.hour == 0 ? 12 : (t.hour > 12 ? t.hour - 12 : t.hour);
    final ampm = t.hour >= 12 ? 'PM' : 'AM';
    final mm = t.minute.toString().padLeft(2, '0');
    final ss = t.second.toString().padLeft(2, '0');
    final hh = hour12.toString().padLeft(2, '0');
    return '$hh:$mm:$ss $ampm';
  }

  @override
  Widget build(BuildContext context) {
    final slotNumber = tank['slotNumber'] ?? 1;
    final tankName = (tank['tankName'] ?? 'Tank $slotNumber').toString();
    final sensorType = (tank['sensorType'] ?? 'Ultrasonic').toString();
    final int? levelPercent = tank['levelPercent'] != null
        ? (tank['levelPercent'] as num).toInt()
        : null;
    final status = (tank['status'] ?? 'Not Connected').toString();
    final isSimulated = tank['isSimulated'] == true;
    final isOnline = levelPercent != null && status != 'Not Connected';

    final settings = tank['settings'] as Map<String, dynamic>?;
    final int tankHeightCm =
        (settings?['tankHeightCm'] as num?)?.toInt() ?? 300;
    final int lowerLevel = (settings?['lowerLevel'] as num?)?.toInt() ?? 20;
    final int upperLevel = (settings?['upperLevel'] as num?)?.toInt() ?? 90;

    final int? waterLevelCm = isOnline
        ? ((tankHeightCm * levelPercent) / 100).round()
        : null;
    final int? distanceCm =
        waterLevelCm != null ? (tankHeightCm - waterLevelCm).clamp(0, 9999) : null;

    final int relayControlMode = (tank['relayControlMode'] as num?)?.toInt() ??
        (settings?['relayControlMode'] as num?)?.toInt() ??
        0;
    final bool isManualMode = relayControlMode == 0;
    final int relayCmd = (tank['relayCmd'] as num?)?.toInt() ?? 0;
    final bool relayOn = tank['relayOn'] is bool
        ? tank['relayOn'] as bool
        : (isManualMode
            ? relayCmd == 1
            : (isOnline && levelPercent <= lowerLevel));
    final int modeRegAddr = (tank['relayModeRegAddress'] as num?)?.toInt() ??
        (251 + ((slotNumber as num).toInt() - 1) * 10 + 4);
    final int cmdRegAddr = (tank['relayCmdRegAddress'] as num?)?.toInt() ??
        (151 + ((slotNumber as num).toInt() - 1) * 10 + 6);
    final String rightMetricTitle = sensorType == 'Hydrostatic'
        ? 'Pressure'
        : sensorType == 'Float'
            ? 'Switch'
            : 'Distance';
    final String rightMetricValue = !isOnline
        ? '--'
        : sensorType == 'Hydrostatic'
            ? '${(levelPercent * 0.0045).toStringAsFixed(2)} bar'
            : sensorType == 'Float'
                ? (levelPercent >= 78
                    ? 'HIGH'
                    : levelPercent <= 30
                        ? 'LOW'
                        : 'NORMAL')
                : '${distanceCm ?? 0} cm';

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
        child: Column(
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
                if (onOpenSettings != null)
                  IconButton(
                    tooltip: 'Tank $slotNumber Settings',
                    icon: Icon(Icons.tune, size: 19, color: Colors.grey.shade600),
                    padding: EdgeInsets.zero,
                    constraints: const BoxConstraints(),
                    onPressed: onOpenSettings,
                  ),
              ],
            ),
            const SizedBox(height: 10),

            // 3D Cylindrical Tank Graphic (double-click %/OFFLINE to open settings if permitted)
            Expanded(
              child: Center(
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
                      child: SizedBox(
                        width: 150,
                        height: 190,
                        child: Stack(
                          alignment: Alignment.center,
                          children: [
                            CustomPaint(
                              size: const Size(140, 185),
                              painter: _CylinderTankPainter(
                                fillFraction: isOnline
                                    ? (levelPercent.clamp(0, 100) / 100.0)
                                    : 0.0,
                                upperFraction:
                                    (upperLevel.clamp(0, 100) / 100.0),
                                lowerFraction:
                                    (lowerLevel.clamp(0, 100) / 100.0),
                                isOnline: isOnline,
                              ),
                            ),
                            Container(
                              padding: const EdgeInsets.symmetric(
                                  horizontal: 14, vertical: 6),
                              decoration: BoxDecoration(
                                color: Colors.white,
                                borderRadius: BorderRadius.circular(10),
                                boxShadow: [
                                  BoxShadow(
                                    color: Colors.black.withValues(alpha: 0.14),
                                    blurRadius: 8,
                                    offset: const Offset(0, 2),
                                  ),
                                ],
                              ),
                              child: Text(
                                isOnline ? '$levelPercent%' : 'OFFLINE',
                                style: TextStyle(
                                  color: isOnline
                                      ? const Color(0xFF0F172A)
                                      : const Color(0xFF334155),
                                  fontWeight: FontWeight.bold,
                                  fontSize: isOnline ? 16 : 12,
                                  letterSpacing: isOnline ? 0 : 0.6,
                                ),
                              ),
                            ),
                          ],
                        ),
                      ),
                    ),
                  ),
                ),
              ),
            ),
            const SizedBox(height: 10),

            // 2x2 Telemetry Grid
            Row(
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
            ),
            const SizedBox(height: 8),
            Row(
              children: [
                Expanded(
                  child: Row(
                    children: [
                      Icon(
                        Icons.power_outlined,
                        size: 14,
                        color: isOnline
                            ? const Color(0xFF059669)
                            : Colors.grey.shade500,
                      ),
                      const SizedBox(width: 4),
                      Flexible(
                        child: Text(
                          isSimulated
                              ? 'Connected (Sim)'
                              : (isOnline ? 'Connected' : 'Not Connected'),
                          overflow: TextOverflow.ellipsis,
                          style: TextStyle(
                            fontSize: 12,
                            fontWeight: FontWeight.w600,
                            color: isOnline
                                ? const Color(0xFF059669)
                                : Colors.grey.shade600,
                          ),
                        ),
                      ),
                    ],
                  ),
                ),
                Expanded(
                  child: Text(
                    isOnline ? 'No Fault' : 'Offline',
                    style: TextStyle(
                      fontSize: 12,
                      fontWeight: FontWeight.w600,
                      color: isOnline
                          ? const Color(0xFF059669)
                          : Colors.grey.shade600,
                    ),
                  ),
                ),
              ],
            ),
            const Divider(height: 18),

            // Register-wise Auto / Manual Mode + Manual ON/OFF Control
            Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                Tooltip(
                  message: 'SET_RELAY_CONTROL_MODE_$slotNumber (Holding_Reg[$modeRegAddr])',
                  child: Text(
                    'Mode (Reg $modeRegAddr)',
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
                          onTap: isUpdatingRelay
                              ? null
                              : () => onSetRelayMode!(1),
                        ),
                        const SizedBox(width: 2),
                        _ModeChip(
                          label: 'Manual',
                          selected: isManualMode,
                          activeColor: const Color(0xFFD97706),
                          onTap: isUpdatingRelay
                              ? null
                              : () => onSetRelayMode!(0),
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
            const SizedBox(height: 8),

            // Footer: Relay status + Manual ON/OFF buttons + Timestamp
            Row(
              children: [
                Container(
                  padding:
                      const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
                  decoration: BoxDecoration(
                    color: relayOn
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
                        color: relayOn
                            ? const Color(0xFF059669)
                            : Colors.grey.shade600,
                      ),
                      const SizedBox(width: 4),
                      Text(
                        relayOn ? 'Relay: ON' : 'Relay: OFF',
                        style: TextStyle(
                          fontSize: 11,
                          fontWeight: FontWeight.w600,
                          color: relayOn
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
                const Spacer(),
                Text(
                  _formatTime(tank['updatedAt']?.toString()),
                  style: TextStyle(fontSize: 10, color: Colors.grey.shade500),
                ),
              ],
            ),
          ],
        ),
      ),
    );
  }
}

class _CylinderTankPainter extends CustomPainter {
  final double fillFraction;
  final double upperFraction;
  final double lowerFraction;
  final bool isOnline;

  _CylinderTankPainter({
    required this.fillFraction,
    required this.upperFraction,
    required this.lowerFraction,
    required this.isOnline,
  });

  @override
  void paint(Canvas canvas, Size size) {
    final left = 8.0;
    final right = size.width - 8.0;
    final top = 10.0;
    final bottom = size.height - 12.0;
    final tankRect = Rect.fromLTRB(left, top, right, bottom);

    // Bottom drop shadow
    final shadowPaint = Paint()
      ..color = Colors.black.withValues(alpha: 0.10)
      ..maskFilter = const MaskFilter.blur(BlurStyle.normal, 6);
    canvas.drawOval(
      Rect.fromCenter(
        center: Offset(size.width / 2, bottom + 4),
        width: tankRect.width * 0.85,
        height: 10,
      ),
      shadowPaint,
    );

    // Tank body metallic gradient
    final bodyRRect = RRect.fromRectAndCorners(
      tankRect,
      topLeft: const Radius.circular(16),
      topRight: const Radius.circular(16),
      bottomLeft: const Radius.circular(18),
      bottomRight: const Radius.circular(18),
    );

    final bodyPaint = Paint()
      ..shader = const LinearGradient(
        begin: Alignment.centerLeft,
        end: Alignment.centerRight,
        colors: [
          Color(0xFFDCE3EC),
          Color(0xFFF3F6FA),
          Color(0xFFB8C4D4),
          Color(0xFF94A3B8),
        ],
        stops: [0.0, 0.25, 0.72, 1.0],
      ).createShader(tankRect);

    canvas.drawRRect(bodyRRect, bodyPaint);

    // Water fill clipped inside cylinder body
    final innerTop = top + 14;
    final innerBottom = bottom - 4;
    final innerHeight = innerBottom - innerTop;

    canvas.save();
    canvas.clipRRect(bodyRRect);

    if (isOnline && fillFraction > 0) {
      final waterTop = innerBottom - (innerHeight * fillFraction);
      final waterRect = Rect.fromLTRB(left, waterTop, right, bottom);
      final waterPaint = Paint()
        ..shader = const LinearGradient(
          begin: Alignment.topCenter,
          end: Alignment.bottomCenter,
          colors: [
            Color(0xFF38BDF8),
            Color(0xFF0284C7),
          ],
        ).createShader(waterRect);
      canvas.drawRect(waterRect, waterPaint);
    }

    // Dashed Upper (blue) and Lower (orange) threshold lines
    void drawDashedLine(double frac, Color color) {
      final y = innerBottom - (innerHeight * frac);
      final p = Paint()
        ..color = color
        ..strokeWidth = 1.4;
      const dashW = 4.0;
      const gapW = 3.0;
      var x = left + 2;
      while (x < right - 2) {
        final x2 = (x + dashW).clamp(left + 2, right - 2);
        canvas.drawLine(Offset(x, y), Offset(x2, y), p);
        x += dashW + gapW;
      }
    }

    drawDashedLine(upperFraction, const Color(0xFF0EA5E9));
    drawDashedLine(lowerFraction, const Color(0xFFF59E0B));

    canvas.restore();

    // Top rim ellipse
    final rimRect = Rect.fromLTWH(left + 1, top, tankRect.width - 2, 16);
    final rimPaint = Paint()
      ..shader = const LinearGradient(
        begin: Alignment.topCenter,
        end: Alignment.bottomCenter,
        colors: [Color(0xFFFFFFFF), Color(0xFFCBD5E1)],
      ).createShader(rimRect);
    canvas.drawOval(rimRect, rimPaint);
    canvas.drawOval(
      rimRect,
      Paint()
        ..style = PaintingStyle.stroke
        ..strokeWidth = 1
        ..color = const Color(0xFF94A3B8),
    );

    // Cylinder outline
    canvas.drawRRect(
      bodyRRect,
      Paint()
        ..style = PaintingStyle.stroke
        ..strokeWidth = 1.2
        ..color = const Color(0xFF94A3B8),
    );

    // Scale labels 100, 75, 50, 25, 0 on left inside tank
    const labels = [100, 75, 50, 25, 0];
    for (final pct in labels) {
      final y = innerBottom - (innerHeight * (pct / 100.0));
      final tp = TextPainter(
        text: TextSpan(
          text: '$pct',
          style: const TextStyle(
            fontSize: 9,
            fontWeight: FontWeight.w600,
            color: Color(0xFF475569),
          ),
        ),
        textDirection: TextDirection.ltr,
      )..layout();
      tp.paint(canvas, Offset(left + 6, y - tp.height / 2));
    }
  }

  @override
  bool shouldRepaint(covariant _CylinderTankPainter oldDelegate) =>
      oldDelegate.fillFraction != fillFraction ||
      oldDelegate.upperFraction != upperFraction ||
      oldDelegate.lowerFraction != lowerFraction ||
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
