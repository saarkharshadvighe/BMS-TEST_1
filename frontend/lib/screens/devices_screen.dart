import 'dart:async';
import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../providers/auth_provider.dart';
import '../services/realtime_service.dart';
import '../widgets/modbus_controller_dialog.dart';
import '../widgets/status_badge.dart';
import 'controller_tank_dashboard.dart';
import 'register_debug_screen.dart';

class DevicesScreen extends StatefulWidget {
  final bool readOnlyResidentMode;

  const DevicesScreen({super.key, this.readOnlyResidentMode = false});

  @override
  State<DevicesScreen> createState() => _DevicesScreenState();
}

class _DevicesScreenState extends State<DevicesScreen> {
  List<dynamic> _societies = [];
  List<dynamic> _towers = [];
  List<dynamic> _devices = [];
  bool _loading = true;

  String? _selectedSocietyFilterId;
  Map<String, dynamic>? _activeTower;
  Map<String, dynamic>? _activeController;
  Map<String, dynamic>? _debugController;
  Timer? _refreshTimer;
  StreamSubscription<String>? _wsSub;

  @override
  void initState() {
    super.initState();
    _load();
    _wsSub = RealtimeService.instance.onDeviceUpdate.listen((devId) {
      if (!mounted) return;
      final st = RealtimeService.instance.getDeviceState(devId);
      if (st == null) return;
      final idx = _devices.indexWhere((d) => d is Map && d['id'] == devId);
      if (idx != -1) {
        final devMap = Map<String, dynamic>.from(_devices[idx] as Map);
        final statusChanged = devMap['connectionStatus'] != st.connectionStatus;
        final nextLevels = _extractTankLevels(devMap, overrideRegs: st.registerValues);
        setState(() {
          _devices[idx] = {
            ...devMap,
            if (statusChanged) 'connectionStatus': st.connectionStatus,
            'tankLevels': nextLevels,
          };
        });
      }
    });
    _refreshTimer = Timer.periodic(const Duration(seconds: 4), (_) {
      if (mounted && _activeController == null && _debugController == null) {
        _load(silent: true);
      }
    });
  }

  @override
  void dispose() {
    _refreshTimer?.cancel();
    _wsSub?.cancel();
    super.dispose();
  }

  Future<void> _load({bool silent = false}) async {
    if (!silent) setState(() => _loading = true);
    try {
      final api = context.read<AuthProvider>().api;
      final results = await Future.wait([
        api.get('/societies'),
        api.get('/towers'),
        api.get('/devices'),
      ]);
      if (!mounted) return;
      setState(() {
        _societies = List<dynamic>.from(results[0]);
        _towers = List<dynamic>.from(results[1]);
        _devices = List<dynamic>.from(results[2]);
      });
    } catch (_) {
      // Keep existing state on silent background refresh error
    } finally {
      if (!silent && mounted) setState(() => _loading = false);
    }
  }

  List<Map<String, dynamic>> _extractTankLevels(
    Map<String, dynamic> device, {
    List<int>? overrideRegs,
  }) {
    final slots = _connectedSlotsOf(device);
    if (overrideRegs == null && device['tankLevels'] is List) {
      return (device['tankLevels'] as List)
          .whereType<Map>()
          .map((e) => Map<String, dynamic>.from(e))
          .toList();
    }
    final regs = overrideRegs ??
        ((device['holdingRegisters'] as List?)
                ?.map((e) => (e as num?)?.toInt() ?? 0)
                .toList() ??
            const <int>[]);
    return slots.map((s) {
      final slotNum = (s['slotNumber'] as num?)?.toInt() ?? 1;
      final pctAddr = 151 + (slotNum - 1) * 10 + 5;
      final raw = regs.length > pctAddr ? regs[pctAddr] : -1;
      final pct = (raw >= 0 && raw <= 100) ? raw : null;
      return {
        'slotNumber': slotNum,
        'tankName': s['tankName'] ?? 'Tank $slotNum',
        'levelPercent': pct,
      };
    }).toList();
  }

  List<Map<String, dynamic>> _connectedSlotsOf(Map<String, dynamic> device) {
    final raw = device['sensorSlots'];
    if (raw is! List) return [];
    return raw
        .whereType<Map>()
        .map((e) => Map<String, dynamic>.from(e))
        .where((s) => s['connected'] == true && s['sensorType'] != null)
        .toList();
  }

  Future<void> _confirmDeleteDevice(Map<String, dynamic> d) async {
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Delete Controller / Device'),
        content: Text(
          'Are you sure you want to delete "${d['name']}"? This will remove the controller and its sensor tank configuration.',
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx, false),
            child: const Text('Cancel'),
          ),
          FilledButton(
            style: FilledButton.styleFrom(backgroundColor: Colors.red),
            onPressed: () => Navigator.pop(ctx, true),
            child: const Text('Delete'),
          ),
        ],
      ),
    );
    if (confirmed != true || !mounted) return;
    try {
      await context.read<AuthProvider>().api.delete('/devices/${d['id']}');
      await _load();
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text('Deleted "${d['name']}"')),
        );
      }
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context)
            .showSnackBar(SnackBar(content: Text(e.toString())));
      }
    }
  }

  Future<void> _openDetails(String deviceId) async {
    final d = await context.read<AuthProvider>().api.get('/devices/$deviceId');
    if (!mounted) return;
    final connectedSlots = _connectedSlotsOf(Map<String, dynamic>.from(d));
    await showDialog(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text(d['name'] ?? 'Controller Details'),
        content: ConstrainedBox(
          constraints: BoxConstraints(
            maxWidth: MediaQuery.of(ctx).size.width * 0.92 < 480
                ? MediaQuery.of(ctx).size.width * 0.92
                : 480,
          ),
          child: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                _detailRow('Device ID', d['id']),
                _detailRow('Distributor', d['distributorName']),
                _detailRow('Organisation', d['organisationName']),
                _detailRow('Society', d['societyName']),
                _detailRow('Tower', d['towerName']),
                const Divider(),
                _detailRow('MAC ID', d['macAddress'] ?? d['masterAddress']),
                _detailRow('Slave Address', d['slaveAddress']),
                _detailRow('Fetching Interval',
                    '${d['fetchingInterval']} ${d['fetchingIntervalUnit']}'),
                _detailRow('Data Address', d['dataAddress']),
                _detailRow('Register Count', '${d['registerCount']}'),
                const Divider(),
                _detailRow('Configuration Status', d['configStatus']),
                _detailRow('Connection Status', d['connectionStatus']),
                _detailRow('Connected Sensors', '${connectedSlots.length} / 8'),
                if (connectedSlots.isNotEmpty) ...[
                  const SizedBox(height: 8),
                  Wrap(
                    spacing: 6,
                    runSpacing: 6,
                    children: connectedSlots
                        .map((s) => Chip(
                              label: Text(
                                'Slot ${s['slotNumber']}: ${s['sensorType']} (${s['tankName']})',
                                style: const TextStyle(fontSize: 12),
                              ),
                            ))
                        .toList(),
                  ),
                ],
              ],
            ),
          ),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx),
            child: const Text('Close'),
          ),
        ],
      ),
    );
  }

  Widget _detailRow(String label, dynamic value) {
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 3),
      child: Row(
        mainAxisAlignment: MainAxisAlignment.spaceBetween,
        children: [
          Text(label, style: const TextStyle(fontWeight: FontWeight.w600)),
          Flexible(
              child: Text('${value ?? '-'}', overflow: TextOverflow.ellipsis)),
        ],
      ),
    );
  }

  Future<void> _openForm(
      [Map<String, dynamic>? existing, String? presetTowerId]) async {
    final String? towerId = existing?['towerId'] ??
        presetTowerId ??
        _activeTower?['id'] ??
        (_towers.isNotEmpty ? _towers.first['id'] : null);
    if (towerId == null) return;
    final ok = await showModbusControllerDialog(
      context,
      towerId: towerId,
      existing: existing,
    );
    if (ok && mounted) {
      await _load();
    }
  }

  bool get _isViewerReadOnly {
    if (widget.readOnlyResidentMode) return true;
    final auth = context.read<AuthProvider>();
    return auth.activePortal == 'residential' ||
        (!auth.isSuperAdmin && auth.primaryRole == 'viewer');
  }

  @override
  Widget build(BuildContext context) {
    if (_loading) {
      return const Center(child: CircularProgressIndicator());
    }

    final hasSubView = _debugController != null ||
        _activeController != null ||
        (_activeTower != null && !_isViewerReadOnly);

    return PopScope(
      canPop: !hasSubView,
      onPopInvokedWithResult: (didPop, _) {
        if (didPop) return;
        if (_debugController != null) {
          setState(() => _debugController = null);
          _load();
        } else if (_activeController != null) {
          final readOnly = _isViewerReadOnly;
          setState(() {
            _activeController = null;
            if (readOnly) _activeTower = null;
          });
          _load();
        } else if (_activeTower != null) {
          setState(() => _activeTower = null);
        }
      },
      child: _buildCurrentLevel(),
    );
  }

  Widget _buildCurrentLevel() {
    if (_debugController != null && !_isViewerReadOnly) {
      return RegisterDebugScreen(
        deviceId: _debugController!['id'],
        deviceName: (_debugController!['name'] ?? 'Controller').toString(),
        onBack: () {
          setState(() => _debugController = null);
          _load();
        },
      );
    }

    // Level 3: Controller Real-Time Tank Dashboard
    if (_activeController != null) {
      final socName = _societies.cast<Map<String, dynamic>?>().firstWhere(
            (s) => s?['id'] == _activeTower?['societyId'],
            orElse: () => null,
          )?['name'];
      final readOnly = _isViewerReadOnly;
      return ControllerTankDashboard(
        deviceId: _activeController!['id'],
        societyName: socName?.toString(),
        towerName: _activeTower?['name']?.toString(),
        readOnlyMode: readOnly,
        onBack: () {
          setState(() {
            _activeController = null;
            if (readOnly) {
              _activeTower = null;
            }
          });
          _load();
        },
        onEditDevice: (dev) => _openForm(dev),
      );
    }

    // Level 2: Tower's Connected Controllers / Devices (admins/managers only)
    if (_activeTower != null && !_isViewerReadOnly) {
      return _buildTowerControllersView();
    }

    // Level 1: Societies & Tower Cards
    return _buildSocietyTowersView();
  }

  Widget _buildSocietyTowersView() {
    final filteredSocieties = _selectedSocietyFilterId == null
        ? _societies
        : _societies.where((s) => s['id'] == _selectedSocietyFilterId).toList();

    return Column(
      children: [
        if (!widget.readOnlyResidentMode)
          Padding(
            padding: const EdgeInsets.all(16),
            child: Row(
              children: [
                Expanded(
                  child: DropdownButtonFormField<String>(
                    initialValue: _selectedSocietyFilterId,
                    decoration:
                        const InputDecoration(labelText: 'Filter by Society'),
                    items: [
                      const DropdownMenuItem(
                          value: null, child: Text('All Societies')),
                      ..._societies.map((s) => DropdownMenuItem<String>(
                            value: s['id'],
                            child: Text(s['name'] ?? ''),
                          )),
                    ],
                    onChanged: (v) =>
                        setState(() => _selectedSocietyFilterId = v),
                  ),
                ),
              ],
            ),
          )
        else
          const SizedBox(height: 8),
        Expanded(
          child: filteredSocieties.isEmpty
              ? const Center(child: Text('No societies or towers found.'))
              : ListView.builder(
                  padding: const EdgeInsets.fromLTRB(16, 0, 16, 24),
                  itemCount: filteredSocieties.length,
                  itemBuilder: (ctx, idx) {
                    final soc =
                        Map<String, dynamic>.from(filteredSocieties[idx]);
                    final socTowers = _towers
                        .where((t) => t['societyId'] == soc['id'])
                        .map((t) => Map<String, dynamic>.from(t))
                        .toList();
                    final totalSocDevices = _devices
                        .where((d) =>
                            socTowers.any((t) => t['id'] == d['towerId']))
                        .length;

                    return Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Padding(
                          padding: const EdgeInsets.symmetric(vertical: 10),
                          child: Wrap(
                            spacing: 10,
                            runSpacing: 6,
                            crossAxisAlignment: WrapCrossAlignment.center,
                            children: [
                              Row(
                                mainAxisSize: MainAxisSize.min,
                                children: [
                                  const Icon(Icons.apartment, size: 22),
                                  const SizedBox(width: 8),
                                  Flexible(
                                    child: Text(
                                      soc['name'] ?? 'Society',
                                      style: Theme.of(context)
                                          .textTheme
                                          .titleLarge
                                          ?.copyWith(fontWeight: FontWeight.bold),
                                    ),
                                  ),
                                ],
                              ),
                              Chip(
                                label: Text(
                                    '${socTowers.length} Tower(s) • $totalSocDevices Controller(s)'),
                              ),
                            ],
                          ),
                        ),
                        if (socTowers.isEmpty)
                          const Padding(
                            padding: EdgeInsets.only(bottom: 16),
                            child: Text('No towers in this society yet.',
                                style: TextStyle(color: Colors.grey)),
                          )
                        else
                          LayoutBuilder(
                            builder: (ctx, constraints) {
                              final w = constraints.maxWidth;
                              final cols = w > 1100
                                  ? 4
                                  : w > 760
                                      ? 3
                                      : w > 480
                                          ? 2
                                          : 1;
                              return GridView.builder(
                                shrinkWrap: true,
                                physics: const NeverScrollableScrollPhysics(),
                                gridDelegate:
                                    SliverGridDelegateWithFixedCrossAxisCount(
                                  crossAxisCount: cols,
                                  mainAxisSpacing: 12,
                                  crossAxisSpacing: 12,
                                  mainAxisExtent: 210,
                                ),
                                itemCount: socTowers.length,
                                itemBuilder: (ctx, tIdx) {
                                  final tower = socTowers[tIdx];
                                  final towerDevices = _devices
                                      .where((d) => d['towerId'] == tower['id'])
                                      .map((d) => Map<String, dynamic>.from(d))
                                      .toList();
                                    final totalTanks = towerDevices.fold<int>(
                                      0,
                                      (sum, d) =>
                                          sum + _connectedSlotsOf(d).length,
                                    );
                                    final connectedCount = widget.readOnlyResidentMode
                                        ? towerDevices.length
                                        : towerDevices
                                            .where((d) =>
                                                d['connectionStatus'] ==
                                                'Connected')
                                            .length;
                                    final allConnected =
                                        towerDevices.isNotEmpty &&
                                            connectedCount ==
                                                towerDevices.length;
                                    final anyConnected = connectedCount > 0;

                                    return Card(
                                      elevation: 2,
                                      clipBehavior: Clip.antiAlias,
                                      child: InkWell(
                                        onTap: () {
                                          if (_isViewerReadOnly) {
                                            if (towerDevices.isEmpty) {
                                              ScaffoldMessenger.of(context)
                                                  .showSnackBar(
                                                const SnackBar(
                                                  content: Text(
                                                      'No tank controllers found for this tower.'),
                                                ),
                                              );
                                              return;
                                            }
                                            setState(() {
                                              _activeTower = tower;
                                              _activeController =
                                                  towerDevices.first;
                                            });
                                            return;
                                          }
                                          setState(() => _activeTower = tower);
                                        },
                                        child: Padding(
                                          padding: const EdgeInsets.all(16),
                                          child: Column(
                                            crossAxisAlignment:
                                                CrossAxisAlignment.start,
                                            mainAxisAlignment:
                                                MainAxisAlignment.spaceBetween,
                                            children: [
                                              Row(
                                                children: [
                                                  _StatusLightAvatar(
                                                    icon: Icons.domain,
                                                    hasDevices:
                                                        towerDevices.isNotEmpty,
                                                    isConnected: allConnected,
                                                    isPartial: !allConnected &&
                                                        anyConnected,
                                                  ),
                                                const SizedBox(width: 10),
                                                Expanded(
                                                  child: Column(
                                                    crossAxisAlignment:
                                                        CrossAxisAlignment
                                                            .start,
                                                    children: [
                                                      Text(
                                                        tower['name'] ?? '',
                                                        maxLines: 1,
                                                        overflow: TextOverflow
                                                            .ellipsis,
                                                        style: const TextStyle(
                                                          fontWeight:
                                                              FontWeight.bold,
                                                          fontSize: 16,
                                                        ),
                                                      ),
                                                      Text(
                                                        'Code: ${tower['code'] ?? '-'} • ${tower['floors'] ?? 0} Floors',
                                                        style: Theme.of(context)
                                                            .textTheme
                                                            .bodySmall,
                                                      ),
                                                    ],
                                                  ),
                                                ),
                                                const Icon(Icons.chevron_right),
                                              ],
                                            ),
                                            Builder(
                                              builder: (_) {
                                                final ringItems = <Map<String, dynamic>>[];
                                                for (final d in towerDevices) {
                                                  ringItems.addAll(_extractTankLevels(d));
                                                }
                                                if (ringItems.isEmpty) {
                                                  return const SizedBox.shrink();
                                                }
                                                return Center(
                                                  child: Wrap(
                                                    spacing: 14,
                                                    runSpacing: 8,
                                                    alignment: WrapAlignment.center,
                                                    children: ringItems.take(4).map((t) {
                                                      final pct = (t['levelPercent'] as num?)?.toInt();
                                                      final slotNum = (t['slotNumber'] as num?)?.toInt() ?? 1;
                                                      final Color ringColor;
                                                      if (pct == null) {
                                                        ringColor = Colors.grey.shade400;
                                                      } else if (pct >= 70) {
                                                        ringColor = const Color(0xFF16A34A);
                                                      } else if (pct >= 40) {
                                                        ringColor = const Color(0xFF0284C7);
                                                      } else if (pct >= 20) {
                                                        ringColor = const Color(0xFFEA580C);
                                                      } else {
                                                        ringColor = const Color(0xFFDC2626);
                                                      }
                                                      return Tooltip(
                                                        message: '${t['tankName'] ?? 'Tank $slotNum'}: ${pct != null ? '$pct%' : 'No Data'}',
                                                        child: Column(
                                                          mainAxisSize: MainAxisSize.min,
                                                          children: [
                                                            SizedBox(
                                                              width: 48,
                                                              height: 48,
                                                              child: Stack(
                                                                alignment: Alignment.center,
                                                                children: [
                                                                  SizedBox(
                                                                    width: 48,
                                                                    height: 48,
                                                                    child: CircularProgressIndicator(
                                                                      value: pct != null ? (pct / 100.0).clamp(0.0, 1.0) : 0.0,
                                                                      strokeWidth: 5.5,
                                                                      backgroundColor: ringColor.withValues(alpha: 0.16),
                                                                      valueColor: AlwaysStoppedAnimation<Color>(ringColor),
                                                                    ),
                                                                  ),
                                                                  Text(
                                                                    pct != null ? '$pct%' : '--',
                                                                    style: const TextStyle(
                                                                      fontSize: 12,
                                                                      fontWeight: FontWeight.w800,
                                                                    ),
                                                                  ),
                                                                ],
                                                              ),
                                                            ),
                                                            const SizedBox(height: 4),
                                                            Text(
                                                              '$slotNum',
                                                              style: const TextStyle(
                                                                fontSize: 11.5,
                                                                fontWeight: FontWeight.w700,
                                                              ),
                                                            ),
                                                          ],
                                                        ),
                                                      );
                                                    }).toList(),
                                                  ),
                                                );
                                              },
                                            ),
                                            Row(
                                              mainAxisAlignment:
                                                  MainAxisAlignment
                                                      .spaceBetween,
                                              children: [
                                                Container(
                                                  padding: const EdgeInsets
                                                      .symmetric(
                                                      horizontal: 10,
                                                      vertical: 5),
                                                  decoration: BoxDecoration(
                                                    color: Colors.teal
                                                        .withValues(
                                                            alpha: 0.12),
                                                    borderRadius:
                                                        BorderRadius.circular(
                                                            10),
                                                  ),
                                                  child: Text(
                                                    '${towerDevices.length} Controller(s)',
                                                    style: const TextStyle(
                                                      color: Colors.teal,
                                                      fontWeight:
                                                          FontWeight.w600,
                                                      fontSize: 12,
                                                    ),
                                                  ),
                                                ),
                                                Text(
                                                  '$totalTanks Tank(s)',
                                                  style: const TextStyle(
                                                    fontWeight: FontWeight.w600,
                                                    fontSize: 12,
                                                  ),
                                                ),
                                              ],
                                            ),
                                          ],
                                        ),
                                      ),
                                    ),
                                  );
                                },
                              );
                            },
                          ),
                        const SizedBox(height: 16),
                      ],
                    );
                  },
                ),
        ),
      ],
    );
  }

  Widget _buildTowerControllersView() {
    final tower = _activeTower!;
    final socName = _societies.cast<Map<String, dynamic>?>().firstWhere(
          (s) => s?['id'] == tower['societyId'],
          orElse: () => null,
        )?['name'];
    final towerDevices = _devices
        .where((d) => d['towerId'] == tower['id'])
        .map((d) => Map<String, dynamic>.from(d))
        .toList();

    return Column(
      children: [
        Padding(
          padding: const EdgeInsets.all(16),
          child: Row(
            children: [
              OutlinedButton.icon(
                onPressed: () => setState(() => _activeTower = null),
                icon: const Icon(Icons.arrow_back, size: 18),
                label: const Text('All Towers'),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      '${tower['name']} — Connected Controllers (${towerDevices.length})',
                      style: Theme.of(context)
                          .textTheme
                          .titleMedium
                          ?.copyWith(fontWeight: FontWeight.bold),
                    ),
                    if (socName != null)
                      Text(socName.toString(),
                          style: Theme.of(context).textTheme.bodySmall),
                  ],
                ),
              ),
              IconButton(
                tooltip: 'Refresh',
                icon: const Icon(Icons.refresh),
                onPressed: () => _load(),
              ),
            ],
          ),
        ),
        Expanded(
          child: towerDevices.isEmpty
              ? Center(
                  child: Column(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      const Icon(Icons.devices_other,
                          size: 56, color: Colors.grey),
                      const SizedBox(height: 12),
                      Text(
                        'No controllers connected to ${tower['name']} yet.',
                        style: const TextStyle(
                            fontSize: 16, fontWeight: FontWeight.w600),
                      ),
                      const SizedBox(height: 6),
                      const Text(
                        'Register new devices/controllers under this tower in Hierarchy Explorer.',
                        style: TextStyle(color: Colors.grey),
                      ),
                    ],
                  ),
                )
              : ListView.builder(
                  padding: const EdgeInsets.symmetric(horizontal: 16),
                  itemCount: towerDevices.length,
                  itemBuilder: (ctx, i) {
                    final d = towerDevices[i];
                    final connectedSlots = _connectedSlotsOf(d);
                    return Card(
                      margin: const EdgeInsets.only(bottom: 12),
                      clipBehavior: Clip.antiAlias,
                      child: InkWell(
                        onTap: () => setState(() => _activeController = d),
                        child: Padding(
                          padding: const EdgeInsets.all(14),
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Row(
                                children: [
                                  _StatusLightAvatar(
                                    icon: Icons.developer_board,
                                    hasDevices: true,
                                    isConnected: d['connectionStatus'] ==
                                        'Connected',
                                    isPartial: false,
                                  ),
                                  const SizedBox(width: 12),
                                  Expanded(
                                    child: Column(
                                      crossAxisAlignment:
                                          CrossAxisAlignment.start,
                                      children: [
                                        Text(
                                          d['name'] ?? '',
                                          style: const TextStyle(
                                              fontWeight: FontWeight.bold,
                                              fontSize: 16),
                                        ),
                                        Text(
                                          'MAC: ${d['macAddress']} • Slave: ${d['slaveAddress']} • Addr: ${d['dataAddress']} (${d['registerCount']} regs)',
                                          style: Theme.of(context)
                                              .textTheme
                                              .bodySmall,
                                        ),
                                      ],
                                    ),
                                  ),
                                  StatusBadge.connection(
                                      d['connectionStatus'] ?? 'Not Connected'),
                                ],
                              ),
                              const SizedBox(height: 10),
                              Wrap(
                                spacing: 8,
                                runSpacing: 8,
                                crossAxisAlignment: WrapCrossAlignment.center,
                                children: [
                                  IconButton(
                                    tooltip: 'Device Details',
                                    icon: const Icon(Icons.info_outline),
                                    onPressed: () => _openDetails(d['id']),
                                  ),
                                  IconButton(
                                    tooltip: 'Edit Controller & 8 Slots',
                                    icon: const Icon(Icons.edit_outlined),
                                    onPressed: () => _openForm(d),
                                  ),
                                  IconButton(
                                    tooltip: 'Delete Controller',
                                    icon: const Icon(Icons.delete_outline,
                                        color: Colors.redAccent),
                                    onPressed: () => _confirmDeleteDevice(d),
                                  ),
                                  OutlinedButton.icon(
                                    onPressed: () =>
                                        setState(() => _debugController = d),
                                    icon: const Icon(Icons.bug_report_outlined,
                                        size: 16),
                                    label: const Text('Debug'),
                                  ),
                                  FilledButton.icon(
                                    onPressed: () =>
                                        setState(() => _activeController = d),
                                    icon:
                                        const Icon(Icons.water_drop, size: 16),
                                    label: Text(
                                        'Tank Dashboard (${connectedSlots.length})'),
                                  ),
                                ],
                              ),
                              if (connectedSlots.isNotEmpty) ...[
                                const SizedBox(height: 10),
                                Wrap(
                                  spacing: 6,
                                  runSpacing: 6,
                                  children: connectedSlots
                                      .map((s) => Chip(
                                            visualDensity:
                                                VisualDensity.compact,
                                            avatar: const Icon(Icons.sensors,
                                                size: 14),
                                            label: Text(
                                              'S${s['slotNumber']}: ${s['sensorType']} • ${s['tankName']}',
                                              style:
                                                  const TextStyle(fontSize: 12),
                                            ),
                                          ))
                                      .toList(),
                                ),
                              ],
                            ],
                          ),
                        ),
                      ),
                    );
                  },
                ),
        ),
      ],
    );
  }
}

class _StatusLightAvatar extends StatefulWidget {
  final IconData icon;
  final bool hasDevices;
  final bool isConnected;
  final bool isPartial;

  const _StatusLightAvatar({
    required this.icon,
    required this.hasDevices,
    required this.isConnected,
    required this.isPartial,
  });

  @override
  State<_StatusLightAvatar> createState() => _StatusLightAvatarState();
}

class _StatusLightAvatarState extends State<_StatusLightAvatar>
    with SingleTickerProviderStateMixin {
  late final AnimationController _ctrl;

  @override
  void initState() {
    super.initState();
    _ctrl = AnimationController(
      vsync: this,
      duration: const Duration(milliseconds: 900),
    );
    if (widget.isConnected || widget.isPartial) {
      _ctrl.repeat(reverse: true);
    }
  }

  @override
  void didUpdateWidget(covariant _StatusLightAvatar oldWidget) {
    super.didUpdateWidget(oldWidget);
    final shouldBlink = widget.isConnected || widget.isPartial;
    if (shouldBlink && !_ctrl.isAnimating) {
      _ctrl.repeat(reverse: true);
    } else if (!shouldBlink && _ctrl.isAnimating) {
      _ctrl.stop();
      _ctrl.value = 0;
    }
  }

  @override
  void dispose() {
    _ctrl.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    if (!widget.hasDevices) {
      return CircleAvatar(
        backgroundColor: Colors.grey.shade200,
        child: Icon(widget.icon, color: Colors.grey.shade600),
      );
    }

    final Color baseColor = widget.isConnected
        ? const Color(0xFF16A34A)
        : widget.isPartial
            ? const Color(0xFFD97706)
            : const Color(0xFFDC2626);

    return AnimatedBuilder(
      animation: _ctrl,
      builder: (context, _) {
        final blink = (widget.isConnected || widget.isPartial)
            ? (0.35 + 0.65 * _ctrl.value)
            : 1.0;
        return Stack(
          clipBehavior: Clip.none,
          children: [
            CircleAvatar(
              backgroundColor: baseColor.withValues(alpha: 0.14),
              child: Icon(widget.icon, color: baseColor),
            ),
            Positioned(
              right: -1,
              bottom: -1,
              child: Container(
                width: 13,
                height: 13,
                decoration: BoxDecoration(
                  shape: BoxShape.circle,
                  color: baseColor.withValues(alpha: blink),
                  border: Border.all(color: Colors.white, width: 2),
                  boxShadow: (widget.isConnected || widget.isPartial)
                      ? [
                          BoxShadow(
                            color: baseColor.withValues(alpha: 0.55 * blink),
                            blurRadius: 6,
                            spreadRadius: 1,
                          ),
                        ]
                      : null,
                ),
              ),
            ),
          ],
        );
      },
    );
  }
}
