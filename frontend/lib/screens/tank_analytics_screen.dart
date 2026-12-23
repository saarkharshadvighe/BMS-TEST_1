import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../providers/auth_provider.dart';
import '../utils/ist_time.dart';
import '../widgets/tank_history_chart.dart';

class TankAnalyticsScreen extends StatefulWidget {
  const TankAnalyticsScreen({super.key});

  @override
  State<TankAnalyticsScreen> createState() => _TankAnalyticsScreenState();
}

class _TankAnalyticsScreenState extends State<TankAnalyticsScreen> {
  bool _loadingInit = true;
  bool _loadingTank = false;
  String? _error;

  List<Map<String, dynamic>> _societies = [];
  List<Map<String, dynamic>> _towers = [];
  List<Map<String, dynamic>> _devices = [];

  String? _selectedSocietyId;
  String? _selectedTankKey; // '$deviceId::$slot'

  Map<String, dynamic>? _selectedHistory;
  List<Map<String, dynamic>> _selectedAnomalies = [];
  final Map<String, Map<String, dynamic>> _tankOverviewCache = {};

  @override
  void initState() {
    super.initState();
    _loadInventory();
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
          'capacityLiters': (s['capacityLiters'] as num?)?.toInt(),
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
    // Load quick summary for all tanks in this society
    await Future.wait(tanks.map(_loadTankSummary));
    if (nextKey != null) {
      await _loadSelectedTankDetails(nextKey);
    } else {
      setState(() {
        _selectedHistory = null;
        _selectedAnomalies = [];
      });
    }
  }

  Future<void> _loadTankSummary(Map<String, dynamic> tank) async {
    final key = tank['key'] as String;
    final devId = tank['deviceId'] as String;
    final slot = tank['sensorSlot'] as int;
    try {
      final api = context.read<AuthProvider>().api;
      final res = await Future.wait([
        api.get('/devices/$devId/tanks/$slot/history?range=available&maxPoints=500'),
        api.get('/devices/$devId/tanks/$slot/anomalies?limit=200'),
      ]);
      if (!mounted) return;
      final hist = Map<String, dynamic>.from(res[0] as Map);
      final anom = (res[1] as List).map((e) => Map<String, dynamic>.from(e as Map)).toList();
      final pts = (hist['points'] as List?) ?? const [];
      final latest = pts.isNotEmpty ? Map<String, dynamic>.from(pts.last as Map) : null;
      setState(() {
        _tankOverviewCache[key] = {
          'sampleCount': hist['sampleCount'] ?? pts.length,
          'minPct': hist['minPct'],
          'avgPct': hist['avgPct'],
          'maxPct': hist['maxPct'],
          'latestPct': latest?['waterLevelPct'],
          'latestLiters': latest?['estimatedLiters'],
          'latestTimeIst': latest?['timestampIst'],
          'anomalyCount': anom.length,
        };
      });
    } catch (_) {
      // Keep UI resilient if one tank has no history yet
    }
  }

  Future<void> _loadSelectedTankDetails(String key) async {
    final parts = key.split('::');
    if (parts.length != 2) return;
    final devId = parts[0];
    final slot = int.tryParse(parts[1]) ?? 1;
    setState(() {
      _selectedTankKey = key;
      _loadingTank = true;
    });
    try {
      final api = context.read<AuthProvider>().api;
      final res = await Future.wait([
        api.get('/devices/$devId/tanks/$slot/history?range=available&maxPoints=500'),
        api.get('/devices/$devId/tanks/$slot/anomalies?limit=200'),
      ]);
      if (!mounted) return;
      setState(() {
        _selectedHistory = Map<String, dynamic>.from(res[0] as Map);
        _selectedAnomalies =
            (res[1] as List).map((e) => Map<String, dynamic>.from(e as Map)).toList();
        _loadingTank = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() => _loadingTank = false);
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

    final typeCounts = <String, int>{};
    for (final a in _selectedAnomalies) {
      final t = a['anomalyType']?.toString() ?? 'ANOMALY';
      typeCounts[t] = (typeCounts[t] ?? 0) + 1;
    }

    return RefreshIndicator(
      onRefresh: _loadInventory,
      child: SingleChildScrollView(
        physics: const AlwaysScrollableScrollPhysics(),
        padding: const EdgeInsets.all(14),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            // Header & Society Selector
            Container(
              width: double.infinity,
              padding: const EdgeInsets.all(12),
              decoration: BoxDecoration(
                color: cardColor,
                borderRadius: BorderRadius.circular(10),
                border: Border.all(color: borderColor),
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      const Icon(Icons.analytics_outlined, color: Color(0xFF0284C7), size: 20),
                      const SizedBox(width: 8),
                      const Expanded(
                        child: Text(
                          'Society Tank Graphs & Fluctuations',
                          style: TextStyle(fontSize: 15, fontWeight: FontWeight.w800),
                        ),
                      ),
                      IconButton(
                        tooltip: 'Refresh all',
                        onPressed: _loadInventory,
                        icon: const Icon(Icons.refresh, size: 20),
                      ),
                    ],
                  ),
                  const SizedBox(height: 10),
                  LayoutBuilder(
                    builder: (ctx, box) {
                      final isWide = box.maxWidth > 600;
                      final socDrop = DropdownButtonFormField<String>(
                        initialValue: _selectedSocietyId,
                        isExpanded: true,
                        decoration: const InputDecoration(
                          labelText: 'Society',
                          isDense: true,
                          border: OutlineInputBorder(),
                        ),
                        items: _societies
                            .map((s) => DropdownMenuItem<String>(
                                  value: s['id']?.toString(),
                                  child: Text(s['name']?.toString() ?? 'Society'),
                                ))
                            .toList(),
                        onChanged: (v) => _onSocietyChanged(v),
                      );
                      final tankDrop = DropdownButtonFormField<String>(
                        initialValue: _selectedTankKey,
                        isExpanded: true,
                        decoration: const InputDecoration(
                          labelText: 'Particular Tank',
                          isDense: true,
                          border: OutlineInputBorder(),
                        ),
                        items: tanks
                            .map((t) => DropdownMenuItem<String>(
                                  value: t['key'] as String,
                                  child: Text(
                                    '${t['towerName']} · ${t['tankName']} (S${t['slaveAddress']} Slot ${t['sensorSlot']})',
                                    overflow: TextOverflow.ellipsis,
                                  ),
                                ))
                            .toList(),
                        onChanged: (v) {
                          if (v != null) _loadSelectedTankDetails(v);
                        },
                      );
                      if (isWide) {
                        return Row(
                          children: [
                            Expanded(child: socDrop),
                            const SizedBox(width: 12),
                            Expanded(child: tankDrop),
                          ],
                        );
                      }
                      return Column(
                        children: [
                          socDrop,
                          const SizedBox(height: 10),
                          tankDrop,
                        ],
                      );
                    },
                  ),
                ],
              ),
            ),
            const SizedBox(height: 12),

            // Society-wise Tank Summary Grid
            if (tanks.isEmpty)
              Container(
                width: double.infinity,
                padding: const EdgeInsets.all(20),
                decoration: BoxDecoration(
                  color: cardColor,
                  borderRadius: BorderRadius.circular(10),
                  border: Border.all(color: borderColor),
                ),
                child: const Text('No configured tanks found in this society.'),
              )
            else ...[
              Text(
                'All Tanks in Society (${tanks.length})',
                style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w700),
              ),
              const SizedBox(height: 8),
              LayoutBuilder(
                builder: (ctx, box) {
                  final cols = box.maxWidth > 1000
                      ? 4
                      : (box.maxWidth > 680 ? 3 : (box.maxWidth > 420 ? 2 : 1));
                  final spacing = 8.0;
                  final cardW = (box.maxWidth - spacing * (cols - 1)) / cols;
                  return Wrap(
                    spacing: spacing,
                    runSpacing: spacing,
                    children: tanks.map((t) {
                      final key = t['key'] as String;
                      final isSel = key == _selectedTankKey;
                      final ov = _tankOverviewCache[key];
                      final anomCnt = (ov?['anomalyCount'] as int?) ?? 0;
                      return InkWell(
                        onTap: () => _loadSelectedTankDetails(key),
                        borderRadius: BorderRadius.circular(10),
                        child: Container(
                          width: cardW,
                          padding: const EdgeInsets.all(10),
                          decoration: BoxDecoration(
                            color: cardColor,
                            borderRadius: BorderRadius.circular(10),
                            border: Border.all(
                              color: isSel ? const Color(0xFF0284C7) : borderColor,
                              width: isSel ? 1.8 : 1,
                            ),
                          ),
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Row(
                                children: [
                                  Expanded(
                                    child: Text(
                                      '${t['towerName']} · ${t['tankName']}',
                                      style: const TextStyle(fontSize: 12.5, fontWeight: FontWeight.w700),
                                      overflow: TextOverflow.ellipsis,
                                    ),
                                  ),
                                  Container(
                                    padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                                    decoration: BoxDecoration(
                                      color: (anomCnt > 0 ? const Color(0xFFD97706) : const Color(0xFF16A34A))
                                          .withValues(alpha: 0.14),
                                      borderRadius: BorderRadius.circular(10),
                                    ),
                                    child: Text(
                                      '$anomCnt fluc',
                                      style: TextStyle(
                                        fontSize: 10,
                                        fontWeight: FontWeight.w700,
                                        color: anomCnt > 0 ? const Color(0xFFD97706) : const Color(0xFF16A34A),
                                      ),
                                    ),
                                  ),
                                ],
                              ),
                              const SizedBox(height: 4),
                              Text(
                                ov == null
                                    ? 'Loading...'
                                    : 'Now: ${ov['latestPct'] ?? '-'}%${ov['latestLiters'] != null ? ' (${ov['latestLiters']} L)' : ''}',
                                style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w600),
                              ),
                              const SizedBox(height: 2),
                              Text(
                                ov == null
                                    ? 'Samples: --'
                                    : '${ov['sampleCount'] ?? 0} pts · Min ${ov['minPct'] ?? '-'}% · Max ${ov['maxPct'] ?? '-'}%',
                                style: TextStyle(fontSize: 10.5, color: Colors.grey.shade600),
                              ),
                            ],
                          ),
                        ),
                      );
                    }).toList(),
                  );
                },
              ),
            ],

            // Selected Tank Deep Dive: Scrollable Graph + Fluctuation Count + History Table
            if (selectedTank != null) ...[
              const SizedBox(height: 14),
              Container(
                width: double.infinity,
                padding: const EdgeInsets.all(14),
                decoration: BoxDecoration(
                  color: cardColor,
                  borderRadius: BorderRadius.circular(10),
                  border: Border.all(color: borderColor),
                ),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      '${selectedTank['towerName']} · ${selectedTank['tankName']} (Slave ${selectedTank['slaveAddress']}, Slot ${selectedTank['sensorSlot']})',
                      style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w800),
                    ),
                    const SizedBox(height: 10),
                    Wrap(
                      spacing: 8,
                      runSpacing: 8,
                      children: [
                        _kpiBox('Stored Samples (2d)', '${_selectedHistory?['sampleCount'] ?? histPoints.length}',
                            const Color(0xFF0284C7), isDark),
                        _kpiBox('Sensor Fluctuations', '${_selectedAnomalies.length}',
                            _selectedAnomalies.isNotEmpty ? const Color(0xFFD97706) : const Color(0xFF16A34A), isDark),
                        _kpiBox('Min / Avg / Max',
                            '${_selectedHistory?['minPct'] ?? '-'}% / ${_selectedHistory?['avgPct'] ?? '-'}% / ${_selectedHistory?['maxPct'] ?? '-'}%',
                            const Color(0xFF475569), isDark),
                        if (selectedTank['capacityLiters'] != null)
                          _kpiBox('Tank Capacity', '${selectedTank['capacityLiters']} L',
                              const Color(0xFF0D9488), isDark),
                      ],
                    ),
                    const SizedBox(height: 12),
                    TankHistoryChartWidget(
                      key: ValueKey('analytics_${selectedTank['key']}'),
                      deviceId: selectedTank['deviceId'] as String,
                      sensorSlot: selectedTank['sensorSlot'] as int,
                      tankName: selectedTank['tankName'] as String,
                    ),
                    const SizedBox(height: 14),
                    if (_loadingTank)
                      const LinearProgressIndicator(minHeight: 2)
                    else ...[
                      Row(
                        children: [
                          const Icon(Icons.warning_amber_rounded, size: 17, color: Color(0xFFD97706)),
                          const SizedBox(width: 6),
                          Expanded(
                            child: Text(
                              'Sensor Fluctuations & Anomaly Events (${_selectedAnomalies.length})',
                              style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w700),
                            ),
                          ),
                        ],
                      ),
                      if (typeCounts.isNotEmpty) ...[
                        const SizedBox(height: 6),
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
                      const SizedBox(height: 8),
                      if (_selectedAnomalies.isEmpty)
                        Text(
                          'No sensor fluctuations or anomalies recorded for this tank yet.',
                          style: TextStyle(fontSize: 12, color: Colors.grey.shade600),
                        )
                      else
                        ListView.separated(
                          shrinkWrap: true,
                          physics: const NeverScrollableScrollPhysics(),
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
                      const SizedBox(height: 14),
                      const Text(
                        'Recent 1-Minute Validated Readings (Latest 30)',
                        style: TextStyle(fontSize: 13, fontWeight: FontWeight.w700),
                      ),
                      const SizedBox(height: 6),
                      if (histPoints.isEmpty)
                        Text(
                          'No validated 1-minute readings stored yet.',
                          style: TextStyle(fontSize: 12, color: Colors.grey.shade600),
                        )
                      else
                        SingleChildScrollView(
                          scrollDirection: Axis.horizontal,
                          child: DataTable(
                            headingRowHeight: 30,
                            dataRowMinHeight: 28,
                            dataRowMaxHeight: 34,
                            columnSpacing: 16,
                            columns: const [
                              DataColumn(label: Text('Time (IST)', style: TextStyle(fontSize: 11, fontWeight: FontWeight.bold))),
                              DataColumn(label: Text('Level %', style: TextStyle(fontSize: 11, fontWeight: FontWeight.bold))),
                              DataColumn(label: Text('Litres', style: TextStyle(fontSize: 11, fontWeight: FontWeight.bold))),
                              DataColumn(label: Text('Raw V1', style: TextStyle(fontSize: 11, fontWeight: FontWeight.bold))),
                              DataColumn(label: Text('Quality', style: TextStyle(fontSize: 11, fontWeight: FontWeight.bold))),
                            ],
                            rows: histPoints.reversed.take(30).map((p) {
                              return DataRow(cells: [
                                DataCell(Text('${p['timestampIst'] ?? ''}', style: const TextStyle(fontSize: 11))),
                                DataCell(Text('${p['waterLevelPct'] ?? '-'}%', style: const TextStyle(fontSize: 11, fontWeight: FontWeight.w600))),
                                DataCell(Text('${p['estimatedLiters'] ?? '--'} L', style: const TextStyle(fontSize: 11))),
                                DataCell(Text('${p['value1'] ?? '-'}', style: const TextStyle(fontSize: 11))),
                                DataCell(Text('${p['quality'] ?? ''}', style: const TextStyle(fontSize: 11))),
                              ]);
                            }).toList(),
                          ),
                        ),
                    ],
                  ],
                ),
              ),
            ],
          ],
        ),
      ),
    );
  }

  Widget _kpiBox(String label, String value, Color color, bool isDark) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 7),
      decoration: BoxDecoration(
        color: color.withValues(alpha: isDark ? 0.18 : 0.09),
        borderRadius: BorderRadius.circular(8),
        border: Border.all(color: color.withValues(alpha: 0.35)),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        mainAxisSize: MainAxisSize.min,
        children: [
          Text(label, style: TextStyle(fontSize: 10, color: color, fontWeight: FontWeight.w600)),
          const SizedBox(height: 2),
          Text(value, style: TextStyle(fontSize: 13, color: color, fontWeight: FontWeight.w800)),
        ],
      ),
    );
  }
}
