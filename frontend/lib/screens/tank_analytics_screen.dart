import 'dart:async';
import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../providers/auth_provider.dart';
import '../utils/ist_time.dart';
import '../widgets/tank_history_chart.dart';

class TankAnalyticsScreen extends StatefulWidget {
  final bool residentMode;
  const TankAnalyticsScreen({super.key, this.residentMode = false});

  @override
  State<TankAnalyticsScreen> createState() => _TankAnalyticsScreenState();
}

class _TankAnalyticsScreenState extends State<TankAnalyticsScreen> {
  bool _loadingInit = true;
  bool _loadingTank = false;
  String? _error;
  Timer? _autoRefreshTimer;

  List<Map<String, dynamic>> _societies = [];
  List<Map<String, dynamic>> _towers = [];
  List<Map<String, dynamic>> _devices = [];

  String? _selectedSocietyId;
  String? _selectedTankKey; // '$deviceId::$slot'

  Map<String, dynamic>? _selectedHistory;
  List<Map<String, dynamic>> _selectedAnomalies = [];

  @override
  void initState() {
    super.initState();
    _loadInventory();
    _autoRefreshTimer = Timer.periodic(const Duration(seconds: 5), (_) {
      if (mounted && _selectedTankKey != null && !_loadingTank) {
        _loadSelectedTankDetails(_selectedTankKey!, silent: true);
      }
    });
  }

  @override
  void dispose() {
    _autoRefreshTimer?.cancel();
    super.dispose();
  }

  Future<void> _loadInventory() async {
    setState(() {
      _loadingInit = true;
      _error = null;
    });
    try {
      final api = context.read<AuthProvider>().api;
      final res = await Future.wait([
        api.get('/societies'),
        api.get('/towers'),
        api.get('/devices'),
      ]);
      if (!mounted) return;
      final societies = (res[0] as List).map((e) => Map<String, dynamic>.from(e as Map)).toList();
      final towers = (res[1] as List).map((e) => Map<String, dynamic>.from(e as Map)).toList();
      final devices = (res[2] as List).map((e) => Map<String, dynamic>.from(e as Map)).toList();

      String? socId = _selectedSocietyId;
      if (socId == null || !societies.any((s) => s['id'] == socId)) {
        socId = societies.isNotEmpty ? societies.first['id']?.toString() : null;
      }

      setState(() {
        _societies = societies;
        _towers = towers;
        _devices = devices;
        _selectedSocietyId = socId;
        _loadingInit = false;
      });
      await _onSocietyChanged(socId);
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _error = 'Failed to load societies & tanks: $e';
        _loadingInit = false;
      });
    }
  }

  List<Map<String, dynamic>> _tanksForSociety(String? societyId) {
    if (societyId == null) return const [];
    final towerMap = <String, Map<String, dynamic>>{};
    for (final t in _towers) {
      if (t['societyId'] == societyId) {
        towerMap[t['id'].toString()] = t;
      }
    }
    final list = <Map<String, dynamic>>[];
    for (final d in _devices) {
      final tower = towerMap[d['towerId']?.toString() ?? ''];
      if (tower == null) continue;
      final slots = (d['sensorSlots'] as List?) ?? const [];
      for (final rawSlot in slots) {
        final s = Map<String, dynamic>.from(rawSlot as Map);
        if (s['connected'] != true) continue;
        final slotNum = (s['slotNumber'] as num?)?.toInt() ?? 1;
        final devId = d['id'].toString();
        list.add({
          'key': '$devId::$slotNum',
          'deviceId': devId,
          'slaveAddress': d['slaveAddress']?.toString() ?? '',
          'towerName': tower['name']?.toString() ?? '',
          'sensorSlot': slotNum,
          'tankName': (s['tankName']?.toString().trim().isNotEmpty == true)
              ? s['tankName'].toString().trim()
              : 'Tank $slotNum',
        });
      }
    }
    list.sort((a, b) {
      final cmp = (a['towerName'] as String).compareTo(b['towerName'] as String);
      if (cmp != 0) return cmp;
      return (a['sensorSlot'] as int).compareTo(b['sensorSlot'] as int);
    });
    return list;
  }

  Future<void> _onSocietyChanged(String? socId) async {
    final tanks = _tanksForSociety(socId);
    final nextKey = (tanks.any((t) => t['key'] == _selectedTankKey))
        ? _selectedTankKey
        : (tanks.isNotEmpty ? tanks.first['key'] as String : null);
    setState(() {
      _selectedSocietyId = socId;
      _selectedTankKey = nextKey;
    });
    if (nextKey != null) {
      await _loadSelectedTankDetails(nextKey);
    } else {
      setState(() {
        _selectedHistory = null;
        _selectedAnomalies = [];
      });
    }
  }

  Future<void> _loadSelectedTankDetails(String key, {bool silent = false}) async {
    final parts = key.split('::');
    if (parts.length != 2) return;
    final devId = parts[0];
    final slot = int.tryParse(parts[1]) ?? 1;
    if (!silent) {
      setState(() {
        _selectedTankKey = key;
        _loadingTank = true;
      });
    }
    try {
      final api = context.read<AuthProvider>().api;
      if (widget.residentMode) {
        final hist = await api.get(
          '/devices/$devId/tanks/$slot/history?range=available&maxPoints=1500',
        );
        if (!mounted) return;
        setState(() {
          _selectedHistory = Map<String, dynamic>.from(hist as Map);
          _selectedAnomalies = const [];
          _loadingTank = false;
        });
      } else {
        final res = await Future.wait([
          api.get('/devices/$devId/tanks/$slot/history?range=available&maxPoints=1500'),
          api.get('/devices/$devId/tanks/$slot/anomalies?limit=200'),
        ]);
        if (!mounted) return;
        setState(() {
          _selectedHistory = Map<String, dynamic>.from(res[0] as Map);
          _selectedAnomalies =
              (res[1] as List).map((e) => Map<String, dynamic>.from(e as Map)).toList();
          _loadingTank = false;
        });
      }
    } catch (e) {
      if (!mounted) return;
      if (!silent) setState(() => _loadingTank = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final cardColor = isDark ? const Color(0xFF1E293B) : Colors.white;
    final borderColor = isDark ? Colors.white12 : const Color(0xFFE2E8F0);
    final tanks = _tanksForSociety(_selectedSocietyId);
    final selectedTank = tanks.cast<Map<String, dynamic>?>().firstWhere(
          (t) => t?['key'] == _selectedTankKey,
          orElse: () => null,
        );

    if (_loadingInit) {
      return const Center(child: CircularProgressIndicator());
    }
    if (_error != null) {
      return Center(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Text(_error!, style: const TextStyle(color: Colors.red)),
            const SizedBox(height: 10),
            FilledButton.icon(
              onPressed: _loadInventory,
              icon: const Icon(Icons.refresh),
              label: const Text('Retry'),
            ),
          ],
        ),
      );
    }

    final histPoints = (_selectedHistory?['points'] as List?)
            ?.map((e) => Map<String, dynamic>.from(e as Map))
            .toList() ??
        const <Map<String, dynamic>>[];
    final latestPoint = histPoints.isNotEmpty ? histPoints.last : null;
    final latestPct = latestPoint?['waterLevelPct'];
    final latestQuality = latestPoint?['quality']?.toString() ?? 'NO_DATA';

    final typeCounts = <String, int>{};
    for (final a in _selectedAnomalies) {
      final t = a['anomalyType']?.toString() ?? 'ANOMALY';
      typeCounts[t] = (typeCounts[t] ?? 0) + 1;
    }

    return RefreshIndicator(
      onRefresh: _loadInventory,
      child: SingleChildScrollView(
        physics: const AlwaysScrollableScrollPhysics(),
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            // Top Title + Society & Particular Tank Selectors (matching mockup)
            LayoutBuilder(
              builder: (ctx, box) {
                final isWide = box.maxWidth > 820;
                final headerTitle = Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Container(
                      padding: const EdgeInsets.all(8),
                      decoration: BoxDecoration(
                        color: const Color(0xFF0D9488).withValues(alpha: 0.12),
                        borderRadius: BorderRadius.circular(10),
                      ),
                      child: const Icon(Icons.trending_up, color: Color(0xFF0D9488), size: 22),
                    ),
                    const SizedBox(width: 10),
                    Flexible(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            widget.residentMode
                                ? 'Society Tank Graphs'
                                : 'Society Tank Graphs & Fluctuations',
                            style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w800),
                          ),
                          Text(
                            widget.residentMode
                                ? 'Live water level & history for your society'
                                : 'Real-time tank level, history and sensor analysis',
                            style: TextStyle(fontSize: 12, color: Colors.grey.shade600),
                          ),
                        ],
                      ),
                    ),
                  ],
                );

                final socDrop = Container(
                  padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                  decoration: BoxDecoration(
                    color: cardColor,
                    borderRadius: BorderRadius.circular(10),
                    border: Border.all(color: borderColor),
                  ),
                  child: DropdownButtonFormField<String>(
                    initialValue: _selectedSocietyId,
                    isExpanded: true,
                    decoration: const InputDecoration(
                      labelText: 'Society',
                      prefixIcon: Icon(Icons.apartment, size: 18),
                      border: InputBorder.none,
                      isDense: true,
                    ),
                    items: _societies
                        .map((s) => DropdownMenuItem<String>(
                              value: s['id']?.toString(),
                              child: Text(s['name']?.toString() ?? 'Society'),
                            ))
                        .toList(),
                    onChanged: (v) => _onSocietyChanged(v),
                  ),
                );

                final tankDrop = Container(
                  padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                  decoration: BoxDecoration(
                    color: cardColor,
                    borderRadius: BorderRadius.circular(10),
                    border: Border.all(color: borderColor),
                  ),
                  child: DropdownButtonFormField<String>(
                    initialValue: _selectedTankKey,
                    isExpanded: true,
                    decoration: const InputDecoration(
                      labelText: 'Particular Tank',
                      prefixIcon: Icon(Icons.water_damage_outlined, size: 18, color: Color(0xFF0D9488)),
                      border: InputBorder.none,
                      isDense: true,
                    ),
                    items: tanks
                        .map((t) => DropdownMenuItem<String>(
                              value: t['key'] as String,
                              child: Text(
                                widget.residentMode
                                    ? '${t['towerName']} · ${t['tankName']}'
                                    : '${t['towerName']} · ${t['tankName']} (S${t['slaveAddress']} Slot ${t['sensorSlot']})',
                                overflow: TextOverflow.ellipsis,
                              ),
                            ))
                        .toList(),
                    onChanged: (v) {
                      if (v != null) _loadSelectedTankDetails(v);
                    },
                  ),
                );

                if (isWide) {
                  return Row(
                    children: [
                      Expanded(flex: 4, child: headerTitle),
                      if (!widget.residentMode) ...[
                        const SizedBox(width: 12),
                        Expanded(flex: 3, child: socDrop),
                      ],
                      const SizedBox(width: 10),
                      Expanded(flex: 3, child: tankDrop),
                    ],
                  );
                }
                return Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    headerTitle,
                    const SizedBox(height: 12),
                    if (!widget.residentMode) ...[
                      socDrop,
                      const SizedBox(height: 8),
                    ],
                    tankDrop,
                  ],
                );
              },
            ),
            const SizedBox(height: 14),

            if (selectedTank == null)
              Container(
                width: double.infinity,
                padding: const EdgeInsets.all(24),
                decoration: BoxDecoration(
                  color: cardColor,
                  borderRadius: BorderRadius.circular(12),
                  border: Border.all(color: borderColor),
                ),
                child: const Text('No configured tanks found in this society.'),
              )
            else ...[
              // KPI Cards Row
              LayoutBuilder(
                builder: (ctx, box) {
                  final cols = widget.residentMode
                      ? (box.maxWidth > 600 ? 2 : 2)
                      : (box.maxWidth > 860 ? 4 : 2);
                  const spacing = 10.0;
                  final cardW = (box.maxWidth - spacing * (cols - 1)) / cols;
                  return Wrap(
                    spacing: spacing,
                    runSpacing: spacing,
                    children: [
                      if (!widget.residentMode) ...[
                        _statCard(
                          width: cardW,
                          cardColor: cardColor,
                          borderColor: borderColor,
                          icon: Icons.storage_rounded,
                          iconColor: const Color(0xFF0284C7),
                          label: 'Stored Samples (2d)',
                          value: '${_selectedHistory?['sampleCount'] ?? histPoints.length}',
                        ),
                        _statCard(
                          width: cardW,
                          cardColor: cardColor,
                          borderColor: borderColor,
                          icon: Icons.monitor_heart_outlined,
                          iconColor: _selectedAnomalies.isNotEmpty
                              ? const Color(0xFFD97706)
                              : const Color(0xFF0D9488),
                          label: 'Sensor Fluctuations',
                          value: '${_selectedAnomalies.length}',
                        ),
                      ],
                      _statCard(
                        width: cardW,
                        cardColor: cardColor,
                        borderColor: borderColor,
                        icon: Icons.bar_chart_rounded,
                        iconColor: const Color(0xFF475569),
                        label: 'Min / Avg / Max',
                        value:
                            '${_selectedHistory?['minPct'] ?? '-'}% / ${_selectedHistory?['avgPct'] ?? '-'}% / ${_selectedHistory?['maxPct'] ?? '-'}%',
                      ),
                      _statCard(
                        width: cardW,
                        cardColor: cardColor,
                        borderColor: borderColor,
                        icon: Icons.water_drop_outlined,
                        iconColor: const Color(0xFF0D9488),
                        label: 'Current Level',
                        value: latestPct != null ? '$latestPct%' : '--',
                        trailingBadge: widget.residentMode
                            ? null
                            : _qualityBadge(latestQuality),
                      ),
                    ],
                  );
                },
              ),
              const SizedBox(height: 14),

              // Main Tall Graph Card
              Container(
                width: double.infinity,
                padding: const EdgeInsets.all(16),
                decoration: BoxDecoration(
                  color: cardColor,
                  borderRadius: BorderRadius.circular(12),
                  border: Border.all(color: borderColor),
                ),
                child: TankHistoryChartWidget(
                  key: ValueKey('analytics_${selectedTank['key']}'),
                  deviceId: selectedTank['deviceId'] as String,
                  sensorSlot: selectedTank['sensorSlot'] as int,
                  tankName: selectedTank['tankName'] as String,
                  chartHeight: 200,
                  inlineRangeChips: true,
                  showQuality: !widget.residentMode,
                ),
              ),
              if (!widget.residentMode) ...[
              const SizedBox(height: 14),

              if (_loadingTank)
                const LinearProgressIndicator(minHeight: 2)
              else
                LayoutBuilder(
                  builder: (ctx, box) {
                    final isTwoCol = box.maxWidth > 860;
                    final fluctuationsCard = _buildFluctuationsCard(
                      cardColor,
                      borderColor,
                      typeCounts,
                    );
                    final readingsCard = _buildReadingsCard(
                      cardColor,
                      borderColor,
                      histPoints,
                    );

                    if (isTwoCol) {
                      return Row(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Expanded(child: fluctuationsCard),
                          const SizedBox(width: 14),
                          Expanded(child: readingsCard),
                        ],
                      );
                    }
                    return Column(
                      children: [
                        fluctuationsCard,
                        const SizedBox(height: 14),
                        readingsCard,
                      ],
                    );
                  },
                ),
              ],
            ],
          ],
        ),
      ),
    );
  }

  Widget _statCard({
    required double width,
    required Color cardColor,
    required Color borderColor,
    required IconData icon,
    required Color iconColor,
    required String label,
    required String value,
    Widget? trailingBadge,
  }) {
    return Container(
      width: width,
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        color: cardColor,
        borderRadius: BorderRadius.circular(12),
        border: Border.all(color: borderColor),
      ),
      child: Row(
        children: [
          Container(
            padding: const EdgeInsets.all(8),
            decoration: BoxDecoration(
              color: iconColor.withValues(alpha: 0.12),
              borderRadius: BorderRadius.circular(10),
            ),
            child: Icon(icon, color: iconColor, size: 20),
          ),
          const SizedBox(width: 10),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  label,
                  style: TextStyle(fontSize: 11, color: Colors.grey.shade600),
                  overflow: TextOverflow.ellipsis,
                ),
                const SizedBox(height: 2),
                Text(
                  value,
                  style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w800),
                  overflow: TextOverflow.ellipsis,
                ),
              ],
            ),
          ),
          if (trailingBadge != null) trailingBadge,
        ],
      ),
    );
  }

  Widget _qualityBadge(String quality) {
    final isValid = quality.toUpperCase() == 'VALID';
    final color = isValid ? const Color(0xFF16A34A) : const Color(0xFFD97706);
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
      decoration: BoxDecoration(
        color: color.withValues(alpha: 0.14),
        borderRadius: BorderRadius.circular(12),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Icon(isValid ? Icons.check : Icons.info_outline, size: 12, color: color),
          const SizedBox(width: 3),
          Text(
            quality,
            style: TextStyle(fontSize: 10.5, fontWeight: FontWeight.w700, color: color),
          ),
        ],
      ),
    );
  }

  Widget _buildFluctuationsCard(
    Color cardColor,
    Color borderColor,
    Map<String, int> typeCounts,
  ) {
    return Container(
      width: double.infinity,
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: cardColor,
        borderRadius: BorderRadius.circular(12),
        border: Border.all(color: borderColor),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              const Icon(Icons.monitor_heart_outlined, size: 18, color: Color(0xFF0D9488)),
              const SizedBox(width: 6),
              Expanded(
                child: Text(
                  'Sensor Fluctuations & Anomaly Events (${_selectedAnomalies.length})',
                  style: const TextStyle(fontSize: 13.5, fontWeight: FontWeight.w700),
                ),
              ),
            ],
          ),
          if (typeCounts.isNotEmpty) ...[
            const SizedBox(height: 8),
            Wrap(
              spacing: 6,
              runSpacing: 6,
              children: typeCounts.entries
                  .map((e) => Chip(
                        visualDensity: VisualDensity.compact,
                        label: Text('${e.key}: ${e.value}', style: const TextStyle(fontSize: 10.5)),
                      ))
                  .toList(),
            ),
          ],
          const SizedBox(height: 10),
          if (_selectedAnomalies.isEmpty)
            Padding(
              padding: const EdgeInsets.symmetric(vertical: 28),
              child: Center(
                child: Column(
                  children: [
                    Container(
                      padding: const EdgeInsets.all(12),
                      decoration: BoxDecoration(
                        color: const Color(0xFF0D9488).withValues(alpha: 0.10),
                        borderRadius: BorderRadius.circular(12),
                      ),
                      child: const Icon(Icons.assignment_turned_in_outlined,
                          size: 28, color: Color(0xFF0D9488)),
                    ),
                    const SizedBox(height: 10),
                    Text(
                      'No sensor fluctuations or anomalies\nrecorded for this tank yet.',
                      textAlign: TextAlign.center,
                      style: TextStyle(fontSize: 12, color: Colors.grey.shade600),
                    ),
                  ],
                ),
              ),
            )
          else
            ConstrainedBox(
              constraints: const BoxConstraints(maxHeight: 260),
              child: ListView.separated(
                shrinkWrap: true,
                itemCount: _selectedAnomalies.length > 40 ? 40 : _selectedAnomalies.length,
                separatorBuilder: (_, __) => Divider(height: 10, color: borderColor),
                itemBuilder: (_, idx) {
                  final a = _selectedAnomalies[idx];
                  final ts = a['detectedAtIst']?.toString() ??
                      IstTime.formatDateTime12h(a['detectedAtUtc']?.toString());
                  return Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Row(
                        children: [
                          Container(
                            padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                            decoration: BoxDecoration(
                              color: const Color(0xFFD97706).withValues(alpha: 0.14),
                              borderRadius: BorderRadius.circular(4),
                            ),
                            child: Text(
                              '${a['anomalyType'] ?? 'ANOMALY'} (${a['severity'] ?? ''})',
                              style: const TextStyle(
                                fontSize: 10.5,
                                fontWeight: FontWeight.w700,
                                color: Color(0xFFD97706),
                              ),
                            ),
                          ),
                          const SizedBox(width: 8),
                          Expanded(
                            child: Text(
                              '$ts IST',
                              style: TextStyle(fontSize: 11, color: Colors.grey.shade600),
                              overflow: TextOverflow.ellipsis,
                            ),
                          ),
                        ],
                      ),
                      const SizedBox(height: 3),
                      Text(
                        'Raw: ${a['rawPct'] ?? '-'}% (V1: ${a['rawValue1'] ?? '-'}) → Trusted Held: ${a['acceptedPct'] ?? '-'}%',
                        style: const TextStyle(fontSize: 11.5, fontWeight: FontWeight.w600),
                      ),
                      if (a['reason'] != null)
                        Text(
                          '${a['reason']}',
                          style: TextStyle(fontSize: 11, color: Colors.grey.shade600),
                        ),
                    ],
                  );
                },
              ),
            ),
        ],
      ),
    );
  }

  Widget _buildReadingsCard(
    Color cardColor,
    Color borderColor,
    List<Map<String, dynamic>> histPoints,
  ) {
    return Container(
      width: double.infinity,
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: cardColor,
        borderRadius: BorderRadius.circular(12),
        border: Border.all(color: borderColor),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          const Row(
            children: [
              Icon(Icons.article_outlined, size: 18, color: Color(0xFF0D9488)),
              SizedBox(width: 6),
              Expanded(
                child: Text(
                  'Recent 1-Minute Validated Readings (Latest 30)',
                  style: TextStyle(fontSize: 13.5, fontWeight: FontWeight.w700),
                ),
              ),
            ],
          ),
          const SizedBox(height: 8),
          if (histPoints.isEmpty)
            Padding(
              padding: const EdgeInsets.symmetric(vertical: 20),
              child: Text(
                'No validated 1-minute readings stored yet.',
                style: TextStyle(fontSize: 12, color: Colors.grey.shade600),
              ),
            )
          else
            ConstrainedBox(
              constraints: const BoxConstraints(maxHeight: 260),
              child: SingleChildScrollView(
                child: SingleChildScrollView(
                  scrollDirection: Axis.horizontal,
                  child: DataTable(
                    headingRowHeight: 30,
                    dataRowMinHeight: 30,
                    dataRowMaxHeight: 36,
                    columnSpacing: 18,
                    columns: const [
                      DataColumn(label: Text('Time (IST)', style: TextStyle(fontSize: 11, fontWeight: FontWeight.bold))),
                      DataColumn(label: Text('Level %', style: TextStyle(fontSize: 11, fontWeight: FontWeight.bold))),
                      DataColumn(label: Text('Raw V1', style: TextStyle(fontSize: 11, fontWeight: FontWeight.bold))),
                      DataColumn(label: Text('Quality', style: TextStyle(fontSize: 11, fontWeight: FontWeight.bold))),
                    ],
                    rows: histPoints.reversed.take(30).map((p) {
                      return DataRow(cells: [
                        DataCell(Text('${p['timestampIst'] ?? ''}', style: const TextStyle(fontSize: 11))),
                        DataCell(Text('${p['waterLevelPct'] ?? '-'}%', style: const TextStyle(fontSize: 11, fontWeight: FontWeight.w700))),
                        DataCell(Text('${p['value1'] ?? '-'}', style: const TextStyle(fontSize: 11))),
                        DataCell(_qualityBadge('${p['quality'] ?? ''}')),
                      ]);
                    }).toList(),
                  ),
                ),
              ),
            ),
        ],
      ),
    );
  }
}
