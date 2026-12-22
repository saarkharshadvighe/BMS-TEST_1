import 'dart:async';
import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../providers/auth_provider.dart';

class PollingQueueScreen extends StatefulWidget {
  const PollingQueueScreen({super.key});

  @override
  State<PollingQueueScreen> createState() => _PollingQueueScreenState();
}

class _PollingQueueScreenState extends State<PollingQueueScreen>
    with SingleTickerProviderStateMixin {
  bool _loading = true;
  bool _busy = false;
  bool _autoRefresh = true;
  bool _showLiveFeed = true;
  String _dockTab = 'feed'; // 'feed' | 'unsolicited'
  int _refreshMs = 1500;
  String _filter = 'all'; // 'all' | 'queue' | 'issues' | 'paused'
  String? _error;
  Map<String, dynamic> _data = {};
  Map<String, dynamic> _learningData = {};
  bool _showLearning = true;
  bool _showAllMobileControllers = false;
  final Set<String> _selectedIds = {};
  final Set<String> _selectedLearningKeys = {};
  final TextEditingController _loraCtrl = TextEditingController(text: '250');
  Timer? _timer;
  late final AnimationController _pulseCtrl;

  @override
  void initState() {
    super.initState();
    _pulseCtrl = AnimationController(
      vsync: this,
      duration: const Duration(milliseconds: 900),
    )..repeat(reverse: true);
    _load();
    _startTimer();
  }

  void _startTimer() {
    _timer?.cancel();
    _timer = Timer.periodic(Duration(milliseconds: _refreshMs), (_) {
      if (mounted && _autoRefresh && !_busy) {
        _load(silent: true);
      }
    });
  }

  @override
  void dispose() {
    _timer?.cancel();
    _pulseCtrl.dispose();
    _loraCtrl.dispose();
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
      final res = await api.get('/communication/queue-diagnostics');
      Map<String, dynamic> learnMap = _learningData;
      try {
        final lres = await api.get('/communication/learning-status');
        if (lres is Map) learnMap = Map<String, dynamic>.from(lres);
      } catch (_) {}
      if (!mounted) return;
      final map = Map<String, dynamic>.from(res as Map);
      final lora = map['loraTurnaroundMs'] ?? 250;
      setState(() {
        _data = map;
        _learningData = learnMap;
        _loading = false;
        _error = null;
        if (!silent) {
          _loraCtrl.text = lora.toString();
        }
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _loading = false;
        _error = e.toString();
      });
    }
  }

  Future<void> _triggerRelearn(String deviceId, int slot) async {
    setState(() => _busy = true);
    try {
      await context.read<AuthProvider>().api.post(
        '/communication/learning-relearn',
        {'deviceId': deviceId, 'sensorSlot': slot},
      );
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text('Triggered relearn for Slot $slot')),
      );
      await _load(silent: true);
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text('Relearn failed: $e')),
      );
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _resetLearning({
    required String mode,
    List<Map<String, dynamic>>? sensors,
    String? label,
  }) async {
    final targetLabel = mode == 'all'
        ? 'ALL configured sensors'
        : (label ?? '${sensors?.length ?? 0} selected sensor(s)');
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Reset Sensor Learning'),
        content: Text(
          'Reset learned baseline & profile for $targetLabel?\n\n'
          'Use this when a physical sensor is replaced. Tank history is preserved and fresh 30-min learning will start.',
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(ctx).pop(false),
            child: const Text('Cancel'),
          ),
          FilledButton(
            style: FilledButton.styleFrom(backgroundColor: const Color(0xFFDC2626)),
            onPressed: () => Navigator.of(ctx).pop(true),
            child: const Text('Reset Learning'),
          ),
        ],
      ),
    );
    if (confirmed != true || !mounted) return;

    setState(() => _busy = true);
    try {
      final res = await context.read<AuthProvider>().api.post(
        '/communication/learning-reset',
        {
          'mode': mode,
          if (sensors != null) 'sensors': sensors,
        },
      );
      if (!mounted) return;
      final count = (res is Map ? res['resetCount'] : null) ?? sensors?.length ?? 0;
      if (mode == 'all') {
        _selectedLearningKeys.clear();
      } else if (sensors != null) {
        for (final s in sensors) {
          _selectedLearningKeys.remove('${s['deviceId']}::${s['sensorSlot']}');
        }
      }
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text('Reset learning for $count sensor(s)')),
      );
      await _load(silent: true);
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text('Reset learning failed: $e')),
      );
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _updateLoraGuard(int ms) async {
    final clamped = ms.clamp(0, 5000);
    setState(() => _busy = true);
    try {
      final res = await context
          .read<AuthProvider>()
          .api
          .patch('/communication/lora-guard', {'loraTurnaroundMs': clamped});
      if (!mounted) return;
      final updated = (res is Map ? res['loraTurnaroundMs'] : null) ?? clamped;
      _loraCtrl.text = updated.toString();
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text('LoRa turnaround hold set to ${updated}ms')),
      );
      await _load(silent: true);
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text('Failed to update LoRa hold: $e')),
      );
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _applyPollingSelection(
    String mode, {
    List<String>? deviceIds,
    bool? autoPolling,
  }) async {
    setState(() => _busy = true);
    try {
      final body = <String, dynamic>{'mode': mode};
      if (deviceIds != null) body['deviceIds'] = deviceIds;
      if (autoPolling != null) body['autoPolling'] = autoPolling;

      final res = await context
          .read<AuthProvider>()
          .api
          .post('/communication/polling-selection', body);
      if (!mounted) return;
      if (res is Map) {
        setState(() {
          _data = Map<String, dynamic>.from(res);
          _error = null;
        });
      } else {
        await _load(silent: true);
      }
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text('Polling update failed: $e')),
      );
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  List<Map<String, dynamic>> get _buses {
    final raw = _data['buses'];
    if (raw is! List) return const [];
    return raw.map((e) => Map<String, dynamic>.from(e as Map)).toList();
  }

  List<Map<String, dynamic>> get _devices {
    final raw = _data['devices'];
    if (raw is! List) return const [];
    return raw.map((e) => Map<String, dynamic>.from(e as Map)).toList();
  }

  List<Map<String, dynamic>> get _recentLogs {
    final raw = _data['recentLogs'];
    if (raw is! List) return const [];
    return raw.map((e) => Map<String, dynamic>.from(e as Map)).toList();
  }

  List<Map<String, dynamic>> get _unsolicitedResponses {
    final raw = _data['unsolicitedResponses'];
    if (raw is! List) return const [];
    return raw.map((e) => Map<String, dynamic>.from(e as Map)).toList();
  }

  String _formatDurationMs(dynamic value) {
    if (value == null) return '-';
    final ms = (value as num).toInt();
    if (ms <= 0) return 'Due';
    if (ms < 1000) return '${ms}ms';
    return '${(ms / 1000).toStringAsFixed(1)}s';
  }

  Color _availabilityColor(String status) {
    switch (status.toLowerCase()) {
      case 'online':
      case 'healthy':
        return const Color(0xFF16A34A);
      case 'stale':
      case 'degraded':
      case 'slow':
      case 'recovering':
        return const Color(0xFFD97706);
      case 'offline':
      case 'error':
        return const Color(0xFFDC2626);
      default:
        return const Color(0xFF64748B);
    }
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final isDark = theme.brightness == Brightness.dark;
    final cardColor = isDark ? const Color(0xFF131F2E) : Colors.white;
    final subSurface =
        isDark ? const Color(0xFF0E1824) : const Color(0xFFF8FAFC);
    final borderColor =
        isDark ? const Color(0xFF1E3246) : const Color(0xFFE2E8F0);
    final mqttConnected = _data['mqttConnected'] == true;
    final loraMs = (_data['loraTurnaroundMs'] as num?)?.toInt() ?? 250;
    final allDevices = _devices;
    final buses = _buses;

    final filteredDevices = allDevices.where((d) {
      final isInFlight = d['isInFlight'] == true;
      final autoPolling = d['autoPolling'] != false;
      final isEnabled = d['isEnabled'] != false;
      final avail = (d['availability'] ?? 'unknown').toString().toLowerCase();
      switch (_filter) {
        case 'queue':
          return isInFlight || (autoPolling && isEnabled);
        case 'issues':
          return avail == 'offline' ||
              avail == 'degraded' ||
              avail == 'stale' ||
              ((d['consecutiveTimeouts'] as num?) ?? 0) > 0;
        case 'paused':
          return !autoPolling || !isEnabled;
        default:
          return true;
      }
    }).toList()
      ..sort((a, b) {
        final sa = (a['slaveAddress'] as num?)?.toInt() ?? 0;
        final sb = (b['slaveAddress'] as num?)?.toInt() ?? 0;
        if (sa != sb) return sa.compareTo(sb);
        return (a['deviceId'] ?? '').toString().compareTo((b['deviceId'] ?? '').toString());
      });

    final queueOrdered = allDevices
        .where((d) =>
            d['isInFlight'] == true ||
            (d['isEnabled'] != false &&
                d['autoPolling'] != false &&
                d['queuePosition'] != null))
        .toList()
      ..sort((a, b) {
        final sa = (a['slaveAddress'] as num?)?.toInt() ?? 0;
        final sb = (b['slaveAddress'] as num?)?.toInt() ?? 0;
        if (sa != sb) return sa.compareTo(sb);
        return (a['deviceId'] ?? '').toString().compareTo((b['deviceId'] ?? '').toString());
      });

    return Column(
      children: [
        // PINNED TOP CONTROL BAR (always visible!)
        Container(
          width: double.infinity,
          padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
          decoration: BoxDecoration(
            color: cardColor,
            border: Border(bottom: BorderSide(color: borderColor)),
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              // Row 1: Title + MQTT + Bus Live Status + Refresh
              Wrap(
                spacing: 10,
                runSpacing: 8,
                alignment: WrapAlignment.spaceBetween,
                crossAxisAlignment: WrapCrossAlignment.center,
                children: [
                  Wrap(
                    spacing: 8,
                    runSpacing: 6,
                    crossAxisAlignment: WrapCrossAlignment.center,
                    children: [
                      const Icon(Icons.hub_outlined,
                          size: 20, color: Color(0xFF008C85)),
                      Text(
                        'Live Polling Control & Queue',
                        style: theme.textTheme.titleMedium?.copyWith(
                          fontWeight: FontWeight.w800,
                        ),
                      ),
                      _statusPill(
                        label: mqttConnected ? 'MQTT ON' : 'MQTT OFF',
                        color: mqttConnected
                            ? const Color(0xFF16A34A)
                            : const Color(0xFFDC2626),
                      ),
                      if (buses.isNotEmpty)
                        ...buses.map((b) {
                          final inFlight = b['inFlight'] as Map?;
                          final guardMs =
                              (b['guardRemainingMs'] as num?)?.toInt() ?? 0;
                          final label = inFlight != null
                              ? 'TX Slave ${inFlight['slaveId']} (${inFlight['elapsedMs']}ms)'
                              : (guardMs > 0
                                  ? 'LoRa Hold ${guardMs}ms'
                                  : 'Bus Idle');
                          final color = inFlight != null
                              ? const Color(0xFF00C49A)
                              : (guardMs > 0
                                  ? const Color(0xFFF59E0B)
                                  : const Color(0xFF16A34A));
                          return _statusPill(label: label, color: color);
                        }),
                    ],
                  ),
                  Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      DropdownButton<int>(
                        value: _refreshMs,
                        isDense: true,
                        underline: const SizedBox.shrink(),
                        items: const [
                          DropdownMenuItem(value: 1000, child: Text('1s')),
                          DropdownMenuItem(value: 1500, child: Text('1.5s')),
                          DropdownMenuItem(value: 2000, child: Text('2s')),
                          DropdownMenuItem(value: 5000, child: Text('5s')),
                        ],
                        onChanged: (v) {
                          if (v == null) return;
                          setState(() => _refreshMs = v);
                          _startTimer();
                        },
                      ),
                      Switch(
                        value: _autoRefresh,
                        onChanged: (v) => setState(() => _autoRefresh = v),
                      ),
                      IconButton(
                        tooltip: 'Refresh now',
                        visualDensity: VisualDensity.compact,
                        onPressed: _busy ? null : () => _load(),
                        icon: const Icon(Icons.refresh, size: 20),
                      ),
                    ],
                  ),
                ],
              ),
              const SizedBox(height: 8),
              // Row 2: LoRa Hold + Bulk Polling Controls
              Wrap(
                spacing: 6,
                runSpacing: 6,
                crossAxisAlignment: WrapCrossAlignment.center,
                children: [
                  Text('LoRa Hold:',
                      style: TextStyle(
                          fontSize: 12,
                          fontWeight: FontWeight.w700,
                          color: isDark ? Colors.white70 : Colors.black87)),
                  for (final preset in [0, 250, 500, 1000, 1500])
                    ChoiceChip(
                      visualDensity: VisualDensity.compact,
                      label: Text('${preset}ms',
                          style: const TextStyle(fontSize: 11)),
                      selected: loraMs == preset,
                      onSelected: _busy ? null : (_) => _updateLoraGuard(preset),
                    ),
                  SizedBox(
                    width: 72,
                    height: 30,
                    child: TextField(
                      controller: _loraCtrl,
                      keyboardType: TextInputType.number,
                      style: const TextStyle(fontSize: 12),
                      decoration: const InputDecoration(
                        contentPadding:
                            EdgeInsets.symmetric(horizontal: 8, vertical: 4),
                        border: OutlineInputBorder(),
                        isDense: true,
                      ),
                    ),
                  ),
                  SizedBox(
                    height: 30,
                    child: OutlinedButton(
                      style: OutlinedButton.styleFrom(
                          padding: const EdgeInsets.symmetric(horizontal: 10)),
                      onPressed: _busy
                          ? null
                          : () => _updateLoraGuard(
                              int.tryParse(_loraCtrl.text.trim()) ?? 250),
                      child: const Text('Set', style: TextStyle(fontSize: 11)),
                    ),
                  ),
                  const SizedBox(width: 8),
                  Container(width: 1, height: 22, color: borderColor),
                  const SizedBox(width: 4),
                  Text(
                    'Sel ${_selectedIds.length}/${allDevices.length}:',
                    style: const TextStyle(
                        fontSize: 12, fontWeight: FontWeight.w700),
                  ),
                  _compactBtn(
                    label: 'All',
                    onPressed: _busy || allDevices.isEmpty
                        ? null
                        : () => setState(() {
                              _selectedIds
                                ..clear()
                                ..addAll(allDevices
                                    .map((d) => d['deviceId'].toString()));
                            }),
                  ),
                  _compactBtn(
                    label: 'Clear',
                    onPressed: _busy || _selectedIds.isEmpty
                        ? null
                        : () => setState(() => _selectedIds.clear()),
                  ),
                  _compactBtn(
                    label: 'Poll Selected',
                    bg: const Color(0xFF008C85),
                    fg: Colors.white,
                    onPressed: _busy || _selectedIds.isEmpty
                        ? null
                        : () => _applyPollingSelection(
                              'only_selected',
                              deviceIds: _selectedIds.toList(),
                            ),
                  ),
                  _compactBtn(
                    label: 'Resume All',
                    bg: const Color(0xFF16A34A),
                    fg: Colors.white,
                    onPressed: _busy
                        ? null
                        : () => _applyPollingSelection('resume_all'),
                  ),
                  _compactBtn(
                    label: 'Pause All',
                    bg: const Color(0xFFD97706),
                    fg: Colors.white,
                    onPressed: _busy
                        ? null
                        : () => _applyPollingSelection('pause_all'),
                  ),
                ],
              ),
              const SizedBox(height: 8),
              // Row 3: Live Glowing Pipeline Strip + Filter Pills
              Row(
                children: [
                  Expanded(
                    child: Container(
                      padding: const EdgeInsets.symmetric(
                          horizontal: 10, vertical: 6),
                      decoration: BoxDecoration(
                        color: subSurface,
                        borderRadius: BorderRadius.circular(8),
                        border: Border.all(color: borderColor),
                      ),
                      child: SingleChildScrollView(
                        scrollDirection: Axis.horizontal,
                        child: Row(
                          children: [
                            const Text(
                              'QUEUE FLOW: ',
                              style: TextStyle(
                                fontSize: 11,
                                fontWeight: FontWeight.w800,
                                letterSpacing: 0.5,
                              ),
                            ),
                            if (queueOrdered.isEmpty)
                              Text(
                                'All polling paused',
                                style: TextStyle(
                                  fontSize: 11,
                                  color: isDark
                                      ? Colors.white54
                                      : Colors.black54,
                                ),
                              )
                            else
                              for (int i = 0; i < queueOrdered.length; i++) ...[
                                if (i > 0)
                                  Padding(
                                    padding: const EdgeInsets.symmetric(
                                        horizontal: 4),
                                    child: Icon(Icons.arrow_forward,
                                        size: 13,
                                        color: isDark
                                            ? Colors.white38
                                            : Colors.black38),
                                  ),
                                _pipelineNode(queueOrdered[i]),
                              ],
                          ],
                        ),
                      ),
                    ),
                  ),
                  const SizedBox(width: 10),
                  Wrap(
                    spacing: 4,
                    children: [
                      _filterChip('all', 'All (${allDevices.length})'),
                      _filterChip('queue', 'Active'),
                      _filterChip('issues', 'Issues'),
                      _filterChip('paused', 'Paused'),
                    ],
                  ),
                ],
              ),
            ],
          ),
        ),

        if (_error != null)
          Container(
            width: double.infinity,
            padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 8),
            color: const Color(0xFFDC2626).withValues(alpha: 0.12),
            child: Text(_error!,
                style: const TextStyle(color: Color(0xFFDC2626), fontSize: 12)),
          ),

        // COMPACT SINGLE-SCREEN GRID OF GLOWING DEVICE BOXES
        Expanded(
          child: _loading && allDevices.isEmpty
              ? const Center(child: CircularProgressIndicator())
              : SingleChildScrollView(
                  padding: const EdgeInsets.all(14),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      // Adaptive Sensor Learning Summary & Table
                      _buildAdaptiveLearningSection(isDark, cardColor, borderColor, isDark ? Colors.white60 : Colors.black54),
                      const SizedBox(height: 12),

                      // Legend
                      Padding(
                        padding: const EdgeInsets.only(bottom: 10),
                        child: Wrap(
                          spacing: 14,
                          runSpacing: 6,
                          children: [
                            _legendDot(const Color(0xFF00E5A3),
                                'Active Request (IN-FLIGHT Glow)'),
                            _legendDot(const Color(0xFFF59E0B),
                                'Next in Queue (#1 Glow)'),
                            _legendDot(const Color(0xFF16A34A), 'Online'),
                            _legendDot(const Color(0xFFDC2626), 'Offline / Timeout'),
                            _legendDot(const Color(0xFF64748B), 'Paused'),
                          ],
                        ),
                      ),
                      if (filteredDevices.isEmpty)
                        Container(
                          width: double.infinity,
                          padding: const EdgeInsets.all(24),
                          decoration: BoxDecoration(
                            color: cardColor,
                            borderRadius: BorderRadius.circular(12),
                            border: Border.all(color: borderColor),
                          ),
                          child: const Text(
                              'No devices match the selected filter.'),
                        )
                      else
                        LayoutBuilder(
                          builder: (context, constraints) {
                            final width = constraints.maxWidth;
                            final isPhone = width < 600;
                            int cols = 1;
                            if (width >= 1280) {
                              cols = 5;
                            } else if (width >= 1000) {
                              cols = 4;
                            } else if (width >= 720) {
                              cols = 3;
                            } else if (width >= 340) {
                              cols = 2;
                            }
                            final spacing = isPhone ? 8.0 : 10.0;
                            final cardW =
                                (width - (cols - 1) * spacing) / cols;
                            final visibleList = (isPhone &&
                                    !_showAllMobileControllers &&
                                    filteredDevices.length > 4)
                                ? filteredDevices.take(4).toList()
                                : filteredDevices;

                            return Column(
                              children: [
                                Wrap(
                                  spacing: spacing,
                                  runSpacing: spacing,
                                  children: visibleList.map((d) {
                                    return SizedBox(
                                      width: cardW,
                                      child: _buildCompactDeviceBox(
                                        d,
                                        cardColor: cardColor,
                                        subSurface: subSurface,
                                        borderColor: borderColor,
                                        isDark: isDark,
                                      ),
                                    );
                                  }).toList(),
                                ),
                                if (isPhone && filteredDevices.length > 4) ...[
                                  const SizedBox(height: 8),
                                  SizedBox(
                                    width: double.infinity,
                                    child: OutlinedButton.icon(
                                      onPressed: () => setState(() =>
                                          _showAllMobileControllers =
                                              !_showAllMobileControllers),
                                      icon: Icon(
                                        _showAllMobileControllers
                                            ? Icons.expand_less
                                            : Icons.expand_more,
                                        size: 18,
                                      ),
                                      label: Text(_showAllMobileControllers
                                          ? 'Show Fewer Controllers'
                                          : 'Show All Controllers (${filteredDevices.length})'),
                                    ),
                                  ),
                                ],
                              ],
                            );
                          },
                        ),
                    ],
                  ),
                ),
        ),
        _buildLiveTrafficDock(
          cardColor: cardColor,
          subSurface: subSurface,
          borderColor: borderColor,
          isDark: isDark,
        ),
      ],
    );
  }

  Widget _buildLiveTrafficDock({
    required Color cardColor,
    required Color subSurface,
    required Color borderColor,
    required bool isDark,
  }) {
    final logs = _recentLogs;
    final unsolicited = _unsolicitedResponses;
    return Container(
      width: double.infinity,
      decoration: BoxDecoration(
        color: cardColor,
        border: Border(top: BorderSide(color: borderColor, width: 1.2)),
      ),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 6),
            child: Row(
              children: [
                ChoiceChip(
                  visualDensity: VisualDensity.compact,
                  label: Text(
                    'Live REQ / RES (${logs.length})',
                    style: const TextStyle(fontSize: 11, fontWeight: FontWeight.w700),
                  ),
                  selected: _dockTab == 'feed',
                  onSelected: (_) => setState(() {
                    _dockTab = 'feed';
                    _showLiveFeed = true;
                  }),
                ),
                const SizedBox(width: 8),
                ChoiceChip(
                  visualDensity: VisualDensity.compact,
                  selectedColor: const Color(0xFFD97706).withValues(alpha: 0.2),
                  label: Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      if (unsolicited.isNotEmpty)
                        Container(
                          width: 7,
                          height: 7,
                          margin: const EdgeInsets.only(right: 5),
                          decoration: const BoxDecoration(
                            shape: BoxShape.circle,
                            color: Color(0xFFDC2626),
                          ),
                        ),
                      Text(
                        'No-REQ / Unsolicited (${unsolicited.length})',
                        style: TextStyle(
                          fontSize: 11,
                          fontWeight: FontWeight.w700,
                          color: unsolicited.isNotEmpty
                              ? const Color(0xFFD97706)
                              : null,
                        ),
                      ),
                    ],
                  ),
                  selected: _dockTab == 'unsolicited',
                  onSelected: (_) => setState(() {
                    _dockTab = 'unsolicited';
                    _showLiveFeed = true;
                  }),
                ),
                const Spacer(),
                IconButton(
                  visualDensity: VisualDensity.compact,
                  tooltip: _showLiveFeed ? 'Collapse' : 'Expand',
                  onPressed: () =>
                      setState(() => _showLiveFeed = !_showLiveFeed),
                  icon: Icon(
                    _showLiveFeed
                        ? Icons.keyboard_arrow_down
                        : Icons.keyboard_arrow_up,
                    size: 18,
                  ),
                ),
              ],
            ),
          ),
          if (_showLiveFeed && _dockTab == 'unsolicited')
            Container(
              height: 165,
              width: double.infinity,
              color: subSurface,
              child: unsolicited.isEmpty
                  ? Center(
                      child: Text(
                        'No unsolicited responses detected (all polling traffic matched a request).',
                        style: TextStyle(
                          fontSize: 12,
                          color: isDark ? Colors.white54 : Colors.black54,
                        ),
                      ),
                    )
                  : ListView.separated(
                      padding: const EdgeInsets.symmetric(
                          horizontal: 12, vertical: 6),
                      itemCount: unsolicited.length,
                      separatorBuilder: (_, __) =>
                          Divider(height: 1, color: borderColor),
                      itemBuilder: (context, idx) {
                        final u = unsolicited[idx];
                        final ts = (u['ts'] ?? '').toString();
                        final shortTs =
                            ts.length >= 19 ? ts.substring(11, 19) : ts;
                        return Padding(
                          padding: const EdgeInsets.symmetric(vertical: 4),
                          child: Row(
                            children: [
                              Text(
                                shortTs,
                                style: TextStyle(
                                  fontSize: 10,
                                  fontFamily: 'monospace',
                                  color: isDark
                                      ? Colors.white54
                                      : Colors.black54,
                                ),
                              ),
                              const SizedBox(width: 8),
                              Container(
                                padding: const EdgeInsets.symmetric(
                                    horizontal: 6, vertical: 2),
                                decoration: BoxDecoration(
                                  color: const Color(0xFFD97706)
                                      .withValues(alpha: 0.16),
                                  borderRadius: BorderRadius.circular(5),
                                ),
                                child: Text(
                                  'SLAVE ${u['slaveId']} • FC0${u['fc']}',
                                  style: const TextStyle(
                                    fontSize: 10,
                                    fontWeight: FontWeight.w800,
                                    color: Color(0xFFD97706),
                                  ),
                                ),
                              ),
                              const SizedBox(width: 8),
                              Expanded(
                                flex: 3,
                                child: Text(
                                  '${u['registersCount']} regs (${u['byteCount']}B) • ${u['reason']}',
                                  maxLines: 1,
                                  overflow: TextOverflow.ellipsis,
                                  style: const TextStyle(
                                    fontSize: 11,
                                    fontWeight: FontWeight.w600,
                                  ),
                                ),
                              ),
                              const SizedBox(width: 10),
                              Expanded(
                                flex: 2,
                                child: Text(
                                  (u['hex'] ?? '').toString(),
                                  maxLines: 1,
                                  overflow: TextOverflow.ellipsis,
                                  textAlign: TextAlign.right,
                                  style: TextStyle(
                                    fontSize: 10,
                                    fontFamily: 'monospace',
                                    color: isDark
                                        ? Colors.white70
                                        : Colors.black87,
                                  ),
                                ),
                              ),
                            ],
                          ),
                        );
                      },
                    ),
            ),
          if (_showLiveFeed && _dockTab == 'feed')
            Container(
              height: 165,
              width: double.infinity,
              color: subSurface,
              child: logs.isEmpty
                  ? Center(
                      child: Text(
                        'Waiting for MODBUS REQ/RES packets...',
                        style: TextStyle(
                          fontSize: 12,
                          color: isDark ? Colors.white54 : Colors.black54,
                        ),
                      ),
                    )
                  : ListView.separated(
                      padding: const EdgeInsets.symmetric(
                          horizontal: 12, vertical: 6),
                      itemCount: logs.length,
                      separatorBuilder: (_, __) =>
                          Divider(height: 1, color: borderColor),
                      itemBuilder: (context, idx) {
                        final l = logs[idx];
                        final dir = (l['direction'] ?? '').toString();
                        final kind = (l['kind'] ?? '').toString();
                        final isOut = dir == 'OUT';
                        final isErr = kind == 'ERR';
                        final badgeColor = isErr
                            ? const Color(0xFFDC2626)
                            : (isOut
                                ? const Color(0xFF2563EB)
                                : const Color(0xFF16A34A));
                        final ts = (l['ts'] ?? '').toString();
                        final shortTs = ts.length >= 19
                            ? ts.substring(11, 19)
                            : ts;
                        final rtt = l['rttMs'];
                        final hex = (l['hex'] ?? '').toString();
                        final summary = (l['decodedSummary'] ?? '').toString();
                        return Padding(
                          padding: const EdgeInsets.symmetric(vertical: 4),
                          child: Row(
                            children: [
                              Text(
                                shortTs,
                                style: TextStyle(
                                  fontSize: 10,
                                  fontFamily: 'monospace',
                                  color: isDark
                                      ? Colors.white54
                                      : Colors.black54,
                                ),
                              ),
                              const SizedBox(width: 8),
                              Container(
                                padding: const EdgeInsets.symmetric(
                                    horizontal: 6, vertical: 2),
                                decoration: BoxDecoration(
                                  color: badgeColor.withValues(alpha: 0.14),
                                  borderRadius: BorderRadius.circular(5),
                                ),
                                child: Text(
                                  '$dir•$kind',
                                  style: TextStyle(
                                    fontSize: 10,
                                    fontWeight: FontWeight.w800,
                                    color: badgeColor,
                                  ),
                                ),
                              ),
                              const SizedBox(width: 8),
                              Expanded(
                                flex: 3,
                                child: Text(
                                  summary.isNotEmpty
                                      ? summary
                                      : (l['topic'] ?? '').toString(),
                                  maxLines: 1,
                                  overflow: TextOverflow.ellipsis,
                                  style: const TextStyle(
                                    fontSize: 11,
                                    fontWeight: FontWeight.w600,
                                  ),
                                ),
                              ),
                              if (rtt != null) ...[
                                const SizedBox(width: 8),
                                Text(
                                  '${rtt}ms',
                                  style: const TextStyle(
                                    fontSize: 11,
                                    fontWeight: FontWeight.w700,
                                    color: Color(0xFF008C85),
                                  ),
                                ),
                              ],
                              const SizedBox(width: 10),
                              Expanded(
                                flex: 2,
                                child: Text(
                                  hex,
                                  maxLines: 1,
                                  overflow: TextOverflow.ellipsis,
                                  textAlign: TextAlign.right,
                                  style: TextStyle(
                                    fontSize: 10,
                                    fontFamily: 'monospace',
                                    color: isDark
                                        ? Colors.white70
                                        : Colors.black87,
                                  ),
                                ),
                              ),
                            ],
                          ),
                        );
                      },
                    ),
            ),
        ],
      ),
    );
  }

  Widget _pipelineNode(Map<String, dynamic> d) {
    final isInFlight = d['isInFlight'] == true;
    final qPos = (d['queuePosition'] as num?)?.toInt();
    final isNext = !isInFlight && qPos == 1;
    final color = isInFlight
        ? const Color(0xFF00E5A3)
        : (isNext ? const Color(0xFFF59E0B) : const Color(0xFF3B82F6));
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 3),
      decoration: BoxDecoration(
        color: color.withValues(alpha: isInFlight ? 0.22 : 0.12),
        borderRadius: BorderRadius.circular(6),
        border: Border.all(color: color.withValues(alpha: 0.7)),
        boxShadow: isInFlight || isNext
            ? [
                BoxShadow(
                  color: color.withValues(alpha: 0.45),
                  blurRadius: 8,
                  spreadRadius: 0.5,
                ),
              ]
            : null,
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Container(
            width: 7,
            height: 7,
            decoration: BoxDecoration(shape: BoxShape.circle, color: color),
          ),
          const SizedBox(width: 5),
          Text(
            isInFlight
                ? 'S${d['slaveAddress']} TX'
                : (isNext
                    ? 'S${d['slaveAddress']} NEXT'
                    : 'S${d['slaveAddress']} #$qPos'),
            style: TextStyle(
              fontSize: 11,
              fontWeight: FontWeight.w800,
              color: color,
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildCompactDeviceBox(
    Map<String, dynamic> d, {
    required Color cardColor,
    required Color subSurface,
    required Color borderColor,
    required bool isDark,
  }) {
    final id = d['deviceId'].toString();
    final isSelected = _selectedIds.contains(id);
    final isInFlight = d['isInFlight'] == true;
    final autoPolling = d['autoPolling'] != false;
    final isEnabled = d['isEnabled'] != false;
    final qPos = (d['queuePosition'] as num?)?.toInt();
    final isNext = !isInFlight && autoPolling && isEnabled && qPos == 1;
    final availability = (d['availability'] ?? 'unknown').toString();
    final availColor = _availabilityColor(availability);
    final offlineReason = d['offlineReason']?.toString();
    final lastError = d['lastError']?.toString();
    final timeouts = (d['consecutiveTimeouts'] as num?)?.toInt() ?? 0;

    // Distinct glow colors:
    // 1) Active IN-FLIGHT = bright teal/emerald glow
    // 2) Next in Queue (#1) = distinct amber/gold glow
    final Color? glowColor = isInFlight
        ? const Color(0xFF00E5A3)
        : (isNext ? const Color(0xFFF59E0B) : null);

    String roleLabel;
    Color roleColor;
    if (isInFlight) {
      roleLabel = 'REQ ACTIVE';
      roleColor = const Color(0xFF00C49A);
    } else if (!isEnabled || !autoPolling) {
      roleLabel = 'PAUSED';
      roleColor = const Color(0xFF64748B);
    } else if (isNext) {
      roleLabel = 'NEXT #1';
      roleColor = const Color(0xFFD97706);
    } else if (qPos != null) {
      roleLabel = 'QUEUE #$qPos';
      roleColor = const Color(0xFF2563EB);
    } else {
      roleLabel = 'WAIT';
      roleColor = const Color(0xFF64748B);
    }

    final diagText = offlineReason ?? lastError ?? 'Healthy';

    return AnimatedBuilder(
      animation: _pulseCtrl,
      builder: (context, child) {
        final pulse = isInFlight ? (0.45 + 0.45 * _pulseCtrl.value) : 0.42;
        return AnimatedContainer(
          duration: const Duration(milliseconds: 220),
          padding: const EdgeInsets.all(10),
          decoration: BoxDecoration(
            color: cardColor,
            borderRadius: BorderRadius.circular(12),
            border: Border.all(
              color: glowColor ?? borderColor,
              width: glowColor != null ? 1.8 : 1,
            ),
            boxShadow: glowColor != null
                ? [
                    BoxShadow(
                      color: glowColor.withValues(alpha: pulse * 0.55),
                      blurRadius: isInFlight ? 16 : 11,
                      spreadRadius: isInFlight ? 2 : 1,
                    ),
                  ]
                : null,
          ),
          child: child,
        );
      },
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          // Top row: Checkbox + Glowing LED + Slave Title + Poll Switch
          Row(
            children: [
              SizedBox(
                width: 24,
                height: 24,
                child: Checkbox(
                  value: isSelected,
                  materialTapTargetSize: MaterialTapTargetSize.shrinkWrap,
                  onChanged: (v) {
                    setState(() {
                      if (v == true) {
                        _selectedIds.add(id);
                      } else {
                        _selectedIds.remove(id);
                      }
                    });
                  },
                ),
              ),
              const SizedBox(width: 6),
              // Glowing LED dot
              Container(
                width: 11,
                height: 11,
                decoration: BoxDecoration(
                  shape: BoxShape.circle,
                  color: glowColor ?? availColor,
                  boxShadow: [
                    BoxShadow(
                      color: (glowColor ?? availColor).withValues(alpha: 0.8),
                      blurRadius: glowColor != null ? 10 : 4,
                      spreadRadius: glowColor != null ? 2 : 0.5,
                    ),
                  ],
                ),
              ),
              const SizedBox(width: 7),
              Expanded(
                child: Text(
                  'Slave ${d['slaveAddress']}',
                  overflow: TextOverflow.ellipsis,
                  style: const TextStyle(
                    fontWeight: FontWeight.w800,
                    fontSize: 14,
                  ),
                ),
              ),
              IconButton(
                tooltip: 'Set Polling & Timeout',
                padding: EdgeInsets.zero,
                constraints: const BoxConstraints(minWidth: 26, minHeight: 26),
                iconSize: 16,
                onPressed: _busy ? null : () => _openTimingDialog(d),
                icon: const Icon(Icons.tune, color: Color(0xFF008C85)),
              ),
              Transform.scale(
                scale: 0.78,
                child: Switch(
                  value: autoPolling,
                  materialTapTargetSize: MaterialTapTargetSize.shrinkWrap,
                  onChanged: _busy
                      ? null
                      : (val) => _applyPollingSelection(
                            'set_devices',
                            deviceIds: [id],
                            autoPolling: val,
                          ),
                ),
              ),
            ],
          ),
          const SizedBox(height: 6),
          // Badges row: Queue Role + Availability
          Row(
            children: [
              Container(
                padding:
                    const EdgeInsets.symmetric(horizontal: 7, vertical: 2),
                decoration: BoxDecoration(
                  color: roleColor.withValues(alpha: 0.14),
                  borderRadius: BorderRadius.circular(6),
                ),
                child: Text(
                  roleLabel,
                  style: TextStyle(
                    fontSize: 10,
                    fontWeight: FontWeight.w800,
                    color: roleColor,
                  ),
                ),
              ),
              const SizedBox(width: 6),
              Container(
                padding:
                    const EdgeInsets.symmetric(horizontal: 7, vertical: 2),
                decoration: BoxDecoration(
                  color: availColor.withValues(alpha: 0.12),
                  borderRadius: BorderRadius.circular(6),
                ),
                child: Text(
                  availability.toUpperCase(),
                  style: TextStyle(
                    fontSize: 10,
                    fontWeight: FontWeight.w700,
                    color: availColor,
                  ),
                ),
              ),
            ],
          ),
          const SizedBox(height: 8),
          // Compact metrics row
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              Text(
                'Next: ${autoPolling && isEnabled ? _formatDurationMs(d['nextPollInMs']) : 'Off'}',
                style: const TextStyle(fontSize: 11),
              ),
              Text(
                'RTT: ${d['lastRttMs'] != null ? '${d['lastRttMs']}ms' : '-'}',
                style: const TextStyle(fontSize: 11),
              ),
              Text(
                'TO: $timeouts',
                style: TextStyle(
                  fontSize: 11,
                  fontWeight: timeouts > 0 ? FontWeight.w800 : FontWeight.w500,
                  color: timeouts > 0 ? const Color(0xFFDC2626) : null,
                ),
              ),
            ],
          ),
          const SizedBox(height: 4),
          // Configured per-device timing summary (tap to edit)
          InkWell(
            onTap: _busy ? null : () => _openTimingDialog(d),
            child: Text(
              'Poll: ${_formatDurationMs(d['pollingIntervalMs'] ?? d['effectiveIntervalMs'])} • Timeout: ${_formatDurationMs(d['pollResponseTimeoutMs'])} • Grace: ${_formatDurationMs(d['lateResponseGraceMs'])}',
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: TextStyle(
                fontSize: 10,
                fontWeight: FontWeight.w600,
                color: isDark ? Colors.white60 : Colors.black54,
              ),
            ),
          ),
          const SizedBox(height: 6),
          // Compact 1-line diagnosis pill
          Tooltip(
            message: diagText,
            child: Container(
              width: double.infinity,
              padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 5),
              decoration: BoxDecoration(
                color: subSurface,
                borderRadius: BorderRadius.circular(6),
                border: Border.all(
                  color: (offlineReason != null || lastError != null)
                      ? availColor.withValues(alpha: 0.35)
                      : borderColor,
                ),
              ),
              child: Text(
                diagText,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: TextStyle(
                  fontSize: 11,
                  color: isDark ? Colors.white70 : Colors.black87,
                ),
              ),
            ),
          ),
        ],
      ),
    );
  }

  Future<void> _openTimingDialog(Map<String, dynamic> d) async {
    final id = d['deviceId'].toString();
    final slave = d['slaveAddress'];
    final initPoll = ((d['pollingIntervalMs'] ?? d['effectiveIntervalMs'] ?? 20000) as num).toInt();
    final initTimeout = ((d['pollResponseTimeoutMs'] ?? 6000) as num).toInt();
    final initGrace = ((d['lateResponseGraceMs'] ?? 5000) as num).toInt();

    final pollCtrl = TextEditingController(text: initPoll.toString());
    final timeoutCtrl = TextEditingController(text: initTimeout.toString());
    final graceCtrl = TextEditingController(text: initGrace.toString());
    bool saving = false;

    await showDialog<void>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setDlgState) => AlertDialog(
          title: Text('Slave $slave — Polling & Timeout'),
          content: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Text('Polling Interval (ms)',
                    style: TextStyle(fontWeight: FontWeight.w700, fontSize: 12)),
                const SizedBox(height: 6),
                Wrap(
                  spacing: 6,
                  runSpacing: 6,
                  children: [5000, 10000, 15000, 20000, 30000, 60000]
                      .map((ms) => ActionChip(
                            label: Text('${ms ~/ 1000}s',
                                style: const TextStyle(fontSize: 11)),
                            onPressed: () => setDlgState(() => pollCtrl.text = '$ms'),
                          ))
                      .toList(),
                ),
                const SizedBox(height: 6),
                TextField(
                  controller: pollCtrl,
                  keyboardType: TextInputType.number,
                  decoration: const InputDecoration(
                    labelText: 'Polling Interval (ms, 1000–3600000)',
                    isDense: true,
                    border: OutlineInputBorder(),
                  ),
                ),
                const SizedBox(height: 14),
                const Text('Response Timeout (ms)',
                    style: TextStyle(fontWeight: FontWeight.w700, fontSize: 12)),
                const SizedBox(height: 6),
                Wrap(
                  spacing: 6,
                  runSpacing: 6,
                  children: [3000, 6000, 8000, 10000, 15000]
                      .map((ms) => ActionChip(
                            label: Text('${ms ~/ 1000}s',
                                style: const TextStyle(fontSize: 11)),
                            onPressed: () =>
                                setDlgState(() => timeoutCtrl.text = '$ms'),
                          ))
                      .toList(),
                ),
                const SizedBox(height: 6),
                TextField(
                  controller: timeoutCtrl,
                  keyboardType: TextInputType.number,
                  decoration: const InputDecoration(
                    labelText: 'Response Timeout (ms, 500–60000)',
                    isDense: true,
                    border: OutlineInputBorder(),
                  ),
                ),
                const SizedBox(height: 14),
                const Text('Late Response Grace (ms)',
                    style: TextStyle(fontWeight: FontWeight.w700, fontSize: 12)),
                const SizedBox(height: 6),
                Wrap(
                  spacing: 6,
                  runSpacing: 6,
                  children: [0, 3000, 5000, 8000]
                      .map((ms) => ActionChip(
                            label: Text('${ms ~/ 1000}s',
                                style: const TextStyle(fontSize: 11)),
                            onPressed: () => setDlgState(() => graceCtrl.text = '$ms'),
                          ))
                      .toList(),
                ),
                const SizedBox(height: 6),
                TextField(
                  controller: graceCtrl,
                  keyboardType: TextInputType.number,
                  decoration: const InputDecoration(
                    labelText: 'Late Grace (ms, 0–30000)',
                    isDense: true,
                    border: OutlineInputBorder(),
                  ),
                ),
              ],
            ),
          ),
          actions: [
            TextButton(
              onPressed: saving ? null : () => Navigator.of(ctx).pop(),
              child: const Text('Cancel'),
            ),
            ElevatedButton(
              onPressed: saving
                  ? null
                  : () async {
                      final p = int.tryParse(pollCtrl.text.trim());
                      final t = int.tryParse(timeoutCtrl.text.trim());
                      final g = int.tryParse(graceCtrl.text.trim());
                      if (p == null || t == null || g == null) {
                        ScaffoldMessenger.of(context).showSnackBar(
                          const SnackBar(
                              content: Text('Please enter valid integer ms values')),
                        );
                        return;
                      }
                      setDlgState(() => saving = true);
                      try {
                        await context.read<AuthProvider>().api.patch(
                          '/devices/$id',
                          {
                            'timingConfigurationMode': 'custom',
                            'pollingIntervalMs': p,
                            'fetchingInterval': p,
                            'fetchingIntervalUnit': 'milliseconds',
                            'pollResponseTimeoutMs': t,
                            'lateResponseGraceMs': g,
                          },
                        );
                        if (ctx.mounted) Navigator.of(ctx).pop();
                        if (!mounted) return;
                        ScaffoldMessenger.of(context).showSnackBar(
                          SnackBar(
                            content: Text(
                                'Slave $slave timing updated (Poll ${p}ms, Timeout ${t}ms, Grace ${g}ms)'),
                          ),
                        );
                        await _load(silent: true);
                      } catch (e) {
                        setDlgState(() => saving = false);
                        if (mounted) {
                          ScaffoldMessenger.of(context).showSnackBar(
                            SnackBar(content: Text('Failed: $e')),
                          );
                        }
                      }
                    },
              child: saving
                  ? const SizedBox(
                      width: 16,
                      height: 16,
                      child: CircularProgressIndicator(strokeWidth: 2),
                    )
                  : const Text('Save'),
            ),
          ],
        ),
      ),
    );
    pollCtrl.dispose();
    timeoutCtrl.dispose();
    graceCtrl.dispose();
  }

  Widget _statusPill({required String label, required Color color}) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
      decoration: BoxDecoration(
        color: color.withValues(alpha: 0.14),
        borderRadius: BorderRadius.circular(14),
        border: Border.all(color: color.withValues(alpha: 0.4)),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Container(
            width: 7,
            height: 7,
            decoration: BoxDecoration(shape: BoxShape.circle, color: color),
          ),
          const SizedBox(width: 5),
          Text(
            label,
            style: TextStyle(
              fontSize: 11,
              fontWeight: FontWeight.w700,
              color: color,
            ),
          ),
        ],
      ),
    );
  }

  Widget _compactBtn({
    required String label,
    required VoidCallback? onPressed,
    Color? bg,
    Color? fg,
  }) {
    return SizedBox(
      height: 30,
      child: bg != null
          ? ElevatedButton(
              style: ElevatedButton.styleFrom(
                backgroundColor: bg,
                foregroundColor: fg,
                padding: const EdgeInsets.symmetric(horizontal: 10),
              ),
              onPressed: onPressed,
              child: Text(label, style: const TextStyle(fontSize: 11)),
            )
          : OutlinedButton(
              style: OutlinedButton.styleFrom(
                padding: const EdgeInsets.symmetric(horizontal: 10),
              ),
              onPressed: onPressed,
              child: Text(label, style: const TextStyle(fontSize: 11)),
            ),
    );
  }

  Widget _learningKpiPill(String label, dynamic count, Color color, bool isDark) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
      decoration: BoxDecoration(
        color: color.withValues(alpha: isDark ? 0.18 : 0.10),
        borderRadius: BorderRadius.circular(8),
        border: Border.all(color: color.withValues(alpha: 0.35)),
      ),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          Text(label, style: TextStyle(fontSize: 10, color: color, fontWeight: FontWeight.w600)),
          const SizedBox(height: 2),
          Text('$count', style: TextStyle(fontSize: 14, fontWeight: FontWeight.w800, color: color)),
        ],
      ),
    );
  }

  Widget _buildAdaptiveLearningSection(
      bool isDark, Color cardBg, Color borderColor, Color mutedColor) {
    final sensors = (_learningData['sensors'] as List?) ?? const [];
    final total = _learningData['totalSensors'] ?? sensors.length;
    final learned = _learningData['learnedCount'] ?? 0;
    final initLearn = _learningData['initialLearningCount'] ?? 0;
    final recLearn = _learningData['recoveryLearningCount'] ?? 0;
    final insuff = _learningData['insufficientCount'] ?? 0;
    final offline = _learningData['offlineCount'] ?? 0;

    return Container(
      width: double.infinity,
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        color: cardBg,
        borderRadius: BorderRadius.circular(10),
        border: Border.all(color: borderColor),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              const Icon(Icons.psychology_outlined, size: 18, color: Color(0xFF0284C7)),
              const SizedBox(width: 6),
              const Expanded(
                child: Text(
                  'Adaptive Sensor Learning (IST)',
                  style: TextStyle(fontSize: 13, fontWeight: FontWeight.w700),
                ),
              ),
              IconButton(
                icon: Icon(_showLearning ? Icons.expand_less : Icons.expand_more, size: 18),
                onPressed: () => setState(() => _showLearning = !_showLearning),
                tooltip: 'Toggle Adaptive Sensor Learning',
              ),
            ],
          ),
          const SizedBox(height: 6),
          Wrap(
            spacing: 8,
            runSpacing: 8,
            children: [
              _learningKpiPill('Total', total, const Color(0xFF475569), isDark),
              _learningKpiPill('Learned', learned, const Color(0xFF16A34A), isDark),
              _learningKpiPill('Initial', initLearn, const Color(0xFF0284C7), isDark),
              _learningKpiPill('Recovery', recLearn, const Color(0xFFF59E0B), isDark),
              _learningKpiPill('Insufficient', insuff, const Color(0xFFD97706), isDark),
              _learningKpiPill('Offline', offline, const Color(0xFFDC2626), isDark),
            ],
          ),
          if (_showLearning && sensors.isNotEmpty) ...[
            const SizedBox(height: 10),
            Wrap(
              spacing: 6,
              runSpacing: 6,
              crossAxisAlignment: WrapCrossAlignment.center,
              children: [
                TextButton(
                  onPressed: _busy
                      ? null
                      : () => setState(() {
                            for (final s in sensors) {
                              final m = s as Map;
                              _selectedLearningKeys.add('${m['deviceId']}::${m['sensorSlot']}');
                            }
                          }),
                  style: TextButton.styleFrom(visualDensity: VisualDensity.compact),
                  child: const Text('Select All', style: TextStyle(fontSize: 11)),
                ),
                TextButton(
                  onPressed: _busy || _selectedLearningKeys.isEmpty
                      ? null
                      : () => setState(() => _selectedLearningKeys.clear()),
                  style: TextButton.styleFrom(visualDensity: VisualDensity.compact),
                  child: const Text('Clear', style: TextStyle(fontSize: 11)),
                ),
                OutlinedButton.icon(
                  onPressed: _busy || _selectedLearningKeys.isEmpty
                      ? null
                      : () {
                          final list = _selectedLearningKeys
                              .map((k) {
                                final parts = k.split('::');
                                return {
                                  'deviceId': parts[0],
                                  'sensorSlot': int.tryParse(parts[1]) ?? 1,
                                };
                              })
                              .toList();
                          _resetLearning(mode: 'selected', sensors: list);
                        },
                  icon: const Icon(Icons.restart_alt, size: 14),
                  label: Text(
                    'Reset Selected (${_selectedLearningKeys.length})',
                    style: const TextStyle(fontSize: 11),
                  ),
                  style: OutlinedButton.styleFrom(
                    visualDensity: VisualDensity.compact,
                    foregroundColor: const Color(0xFFD97706),
                  ),
                ),
                OutlinedButton.icon(
                  onPressed: _busy ? null : () => _resetLearning(mode: 'all'),
                  icon: const Icon(Icons.delete_sweep_outlined, size: 14),
                  label: const Text('Reset All', style: TextStyle(fontSize: 11)),
                  style: OutlinedButton.styleFrom(
                    visualDensity: VisualDensity.compact,
                    foregroundColor: const Color(0xFFDC2626),
                  ),
                ),
              ],
            ),
            const SizedBox(height: 8),
            LayoutBuilder(
              builder: (ctx, box) {
                if (box.maxWidth < 720) {
                  return Column(
                    children: sensors.map((s) {
                      final m = Map<String, dynamic>.from(s as Map);
                      final devId = m['deviceId']?.toString() ?? '';
                      final slot = (m['sensorSlot'] as num?)?.toInt() ?? 1;
                      final selKey = '$devId::$slot';
                      final isSel = _selectedLearningKeys.contains(selKey);
                      final pct = ((m['progressPct'] as num?)?.toDouble() ?? 0).clamp(0, 100);
                      return Container(
                        margin: const EdgeInsets.only(bottom: 8),
                        padding: const EdgeInsets.all(10),
                        decoration: BoxDecoration(
                          borderRadius: BorderRadius.circular(8),
                          border: Border.all(
                            color: isSel ? const Color(0xFFD97706) : borderColor,
                          ),
                        ),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Row(
                              children: [
                                SizedBox(
                                  width: 24,
                                  height: 24,
                                  child: Checkbox(
                                    value: isSel,
                                    visualDensity: VisualDensity.compact,
                                    onChanged: (v) => setState(() {
                                      if (v == true) {
                                        _selectedLearningKeys.add(selKey);
                                      } else {
                                        _selectedLearningKeys.remove(selKey);
                                      }
                                    }),
                                  ),
                                ),
                                const SizedBox(width: 4),
                                Expanded(
                                  child: Text(
                                    '${m['towerName'] ?? ''} · S${m['slaveAddress'] ?? ''} – ${m['tankName'] ?? ''} (S$slot)',
                                    style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w700),
                                    overflow: TextOverflow.ellipsis,
                                  ),
                                ),
                                TextButton(
                                  onPressed: _busy ? null : () => _triggerRelearn(devId, slot),
                                  style: TextButton.styleFrom(
                                    visualDensity: VisualDensity.compact,
                                    padding: const EdgeInsets.symmetric(horizontal: 6),
                                    minimumSize: Size.zero,
                                  ),
                                  child: const Text('Relearn', style: TextStyle(fontSize: 11)),
                                ),
                                TextButton(
                                  onPressed: _busy
                                      ? null
                                      : () => _resetLearning(
                                            mode: 'selected',
                                            sensors: [
                                              {'deviceId': devId, 'sensorSlot': slot}
                                            ],
                                            label: '${m['towerName'] ?? ''} S${m['slaveAddress'] ?? ''} Slot $slot',
                                          ),
                                  style: TextButton.styleFrom(
                                    visualDensity: VisualDensity.compact,
                                    foregroundColor: const Color(0xFFDC2626),
                                    padding: const EdgeInsets.symmetric(horizontal: 6),
                                    minimumSize: Size.zero,
                                  ),
                                  child: const Text('Reset', style: TextStyle(fontSize: 11)),
                                ),
                              ],
                            ),
                            Wrap(
                              spacing: 8,
                              runSpacing: 4,
                              crossAxisAlignment: WrapCrossAlignment.center,
                              children: [
                                Text('${m['connectivity'] ?? ''} · ${m['quality'] ?? ''}', style: TextStyle(fontSize: 11, color: mutedColor)),
                                Container(
                                  padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                                  decoration: BoxDecoration(
                                    color: const Color(0xFF0284C7).withValues(alpha: 0.12),
                                    borderRadius: BorderRadius.circular(4),
                                  ),
                                  child: Text('${m['learningState'] ?? ''}', style: const TextStyle(fontSize: 10.5, fontWeight: FontWeight.w600, color: Color(0xFF0284C7))),
                                ),
                                Text('${m['qualifiedObservations'] ?? 0} ok / ${m['rejectedObservations'] ?? 0} rej', style: TextStyle(fontSize: 11, color: mutedColor)),
                                Text('Raw ${m['lastRawPct'] ?? '-'}% · LKG ${m['lastKnownGoodPct'] ?? '-'}%', style: const TextStyle(fontSize: 11, fontWeight: FontWeight.w600)),
                              ],
                            ),
                            const SizedBox(height: 6),
                            Row(
                              children: [
                                Expanded(
                                  child: ClipRRect(
                                    borderRadius: BorderRadius.circular(4),
                                    child: LinearProgressIndicator(value: pct / 100.0, minHeight: 5),
                                  ),
                                ),
                                const SizedBox(width: 8),
                                Text('${pct.toInt()}%', style: const TextStyle(fontSize: 11, fontWeight: FontWeight.w600)),
                              ],
                            ),
                          ],
                        ),
                      );
                    }).toList(),
                  );
                }
                return SingleChildScrollView(
                  scrollDirection: Axis.horizontal,
                  child: DataTable(
                    headingRowHeight: 30,
                    dataRowMinHeight: 30,
                    dataRowMaxHeight: 36,
                    columnSpacing: 14,
                    columns: const [
                      DataColumn(label: Text('Sel', style: TextStyle(fontSize: 11, fontWeight: FontWeight.bold))),
                      DataColumn(label: Text('Tower', style: TextStyle(fontSize: 11, fontWeight: FontWeight.bold))),
                      DataColumn(label: Text('Slave', style: TextStyle(fontSize: 11, fontWeight: FontWeight.bold))),
                      DataColumn(label: Text('Tank (Slot)', style: TextStyle(fontSize: 11, fontWeight: FontWeight.bold))),
                      DataColumn(label: Text('Conn', style: TextStyle(fontSize: 11, fontWeight: FontWeight.bold))),
                      DataColumn(label: Text('Quality', style: TextStyle(fontSize: 11, fontWeight: FontWeight.bold))),
                      DataColumn(label: Text('Learning', style: TextStyle(fontSize: 11, fontWeight: FontWeight.bold))),
                      DataColumn(label: Text('Samples', style: TextStyle(fontSize: 11, fontWeight: FontWeight.bold))),
                      DataColumn(label: Text('Progress', style: TextStyle(fontSize: 11, fontWeight: FontWeight.bold))),
                      DataColumn(label: Text('Raw / LKG %', style: TextStyle(fontSize: 11, fontWeight: FontWeight.bold))),
                      DataColumn(label: Text('Last Valid (IST)', style: TextStyle(fontSize: 11, fontWeight: FontWeight.bold))),
                      DataColumn(label: Text('Action', style: TextStyle(fontSize: 11, fontWeight: FontWeight.bold))),
                    ],
                    rows: sensors.map((s) {
                      final m = Map<String, dynamic>.from(s as Map);
                      final devId = m['deviceId']?.toString() ?? '';
                      final slot = (m['sensorSlot'] as num?)?.toInt() ?? 1;
                      final selKey = '$devId::$slot';
                      final isSel = _selectedLearningKeys.contains(selKey);
                      return DataRow(cells: [
                        DataCell(Checkbox(
                          value: isSel,
                          visualDensity: VisualDensity.compact,
                          onChanged: (v) => setState(() {
                            if (v == true) {
                              _selectedLearningKeys.add(selKey);
                            } else {
                              _selectedLearningKeys.remove(selKey);
                            }
                          }),
                        )),
                        DataCell(Text('${m['towerName'] ?? ''}', style: const TextStyle(fontSize: 11))),
                        DataCell(Text('${m['slaveAddress'] ?? ''}', style: const TextStyle(fontSize: 11))),
                        DataCell(Text('${m['tankName'] ?? ''} (S$slot)', style: const TextStyle(fontSize: 11))),
                        DataCell(Text('${m['connectivity'] ?? ''}', style: const TextStyle(fontSize: 11))),
                        DataCell(Text('${m['quality'] ?? ''}', style: const TextStyle(fontSize: 11))),
                        DataCell(Text('${m['learningState'] ?? ''}', style: const TextStyle(fontSize: 11, fontWeight: FontWeight.w600))),
                        DataCell(Text('${m['qualifiedObservations'] ?? 0} ok / ${m['rejectedObservations'] ?? 0} rej', style: const TextStyle(fontSize: 11))),
                        DataCell(Text('${m['progressPct'] ?? 0}%', style: const TextStyle(fontSize: 11))),
                        DataCell(Text('${m['lastRawPct'] ?? '-'}% / ${m['lastKnownGoodPct'] ?? '-'}%', style: const TextStyle(fontSize: 11))),
                        DataCell(Text('${m['lastValidAtIst'] ?? '--'}', style: const TextStyle(fontSize: 11))),
                        DataCell(Row(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            TextButton(
                              onPressed: _busy ? null : () => _triggerRelearn(devId, slot),
                              style: TextButton.styleFrom(visualDensity: VisualDensity.compact),
                              child: const Text('Relearn', style: TextStyle(fontSize: 11)),
                            ),
                            TextButton(
                              onPressed: _busy
                                  ? null
                                  : () => _resetLearning(
                                        mode: 'selected',
                                        sensors: [
                                          {'deviceId': devId, 'sensorSlot': slot}
                                        ],
                                        label: '${m['towerName'] ?? ''} S${m['slaveAddress'] ?? ''} Slot $slot',
                                      ),
                              style: TextButton.styleFrom(
                                visualDensity: VisualDensity.compact,
                                foregroundColor: const Color(0xFFDC2626),
                              ),
                              child: const Text('Reset', style: TextStyle(fontSize: 11)),
                            ),
                          ],
                        )),
                      ]);
                    }).toList(),
                  ),
                );
              },
            ),
          ],
        ],
      ),
    );
  }

  Widget _filterChip(String key, String label) {
    final selected = _filter == key;
    return ChoiceChip(
      visualDensity: VisualDensity.compact,
      label: Text(label, style: const TextStyle(fontSize: 11)),
      selected: selected,
      onSelected: (_) => setState(() => _filter = key),
    );
  }

  Widget _legendDot(Color color, String text) {
    return Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        Container(
          width: 9,
          height: 9,
          decoration: BoxDecoration(
            shape: BoxShape.circle,
            color: color,
            boxShadow: [
              BoxShadow(color: color.withValues(alpha: 0.7), blurRadius: 5),
            ],
          ),
        ),
        const SizedBox(width: 5),
        Text(text, style: const TextStyle(fontSize: 11)),
      ],
    );
  }
}
