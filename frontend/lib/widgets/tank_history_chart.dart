import 'dart:async';
import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../providers/auth_provider.dart';
import '../utils/ist_time.dart';

class TankHistoryChartWidget extends StatefulWidget {
  final String deviceId;
  final int sensorSlot;
  final String? tankName;

  const TankHistoryChartWidget({
    super.key,
    required this.deviceId,
    required this.sensorSlot,
    this.tankName,
  });

  @override
  State<TankHistoryChartWidget> createState() => _TankHistoryChartWidgetState();
}

class _TankHistoryChartWidgetState extends State<TankHistoryChartWidget> {
  static const List<MapEntry<String, String>> _ranges = [
    MapEntry('1h', '1h'),
    MapEntry('6h', '6h'),
    MapEntry('12h', '12h'),
    MapEntry('24h', '24h'),
    MapEntry('today', 'Today'),
    MapEntry('yesterday', 'Yesterday'),
    MapEntry('available', 'Available'),
  ];

  String _range = '24h';
  bool _loading = false;
  String? _error;
  Map<String, dynamic>? _history;
  int? _selectedIdx;
  Timer? _refreshTimer;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted) _fetchHistory();
    });
    _refreshTimer = Timer.periodic(const Duration(seconds: 30), (_) {
      if (mounted && !_loading) {
        _fetchHistory(silent: true);
      }
    });
  }

  @override
  void didUpdateWidget(covariant TankHistoryChartWidget oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.deviceId != widget.deviceId || oldWidget.sensorSlot != widget.sensorSlot) {
      _fetchHistory();
    }
  }

  @override
  void dispose() {
    _refreshTimer?.cancel();
    super.dispose();
  }

  Future<void> _fetchHistory({bool silent = false}) async {
    if (!mounted) return;
    if (!silent) {
      setState(() {
        _loading = true;
        _error = null;
        _selectedIdx = null;
      });
    }
    try {
      final api = context.read<AuthProvider>().api;
      final res = await api.get(
        '/devices/${widget.deviceId}/tanks/${widget.sensorSlot}/history?range=$_range&maxPoints=240',
      );
      if (!mounted) return;
      setState(() {
        _history = Map<String, dynamic>.from(res as Map);
        _error = null;
        _loading = false;
      });
    } catch (e) {
      if (!mounted) return;
      if (!silent) {
        setState(() {
          _error = 'History unavailable';
          _loading = false;
        });
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final points = (_history?['points'] as List?)
            ?.map((e) => Map<String, dynamic>.from(e as Map))
            .toList() ??
        const <Map<String, dynamic>>[];
    final minPct = _history?['minPct'];
    final maxPct = _history?['maxPct'];
    final avgPct = _history?['avgPct'];
    final selected = (_selectedIdx != null && _selectedIdx! < points.length)
        ? points[_selectedIdx!]
        : null;
    final title = widget.tankName != null && widget.tankName!.isNotEmpty
        ? '${widget.tankName} History (IST)'
        : 'Tank ${widget.sensorSlot} History (IST)';

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Row(
          children: [
            Icon(Icons.show_chart, size: 15, color: Theme.of(context).colorScheme.primary),
            const SizedBox(width: 5),
            Expanded(
              child: Text(
                title,
                style: TextStyle(
                  fontSize: 11.5,
                  fontWeight: FontWeight.w600,
                  color: Theme.of(context).colorScheme.primary,
                ),
                overflow: TextOverflow.ellipsis,
              ),
            ),
            if (minPct != null && maxPct != null)
              Text(
                'Min $minPct% · Avg ${avgPct ?? '-'}% · Max $maxPct%',
                style: TextStyle(fontSize: 10, color: Colors.grey.shade600),
              ),
            IconButton(
              tooltip: 'Refresh history',
              visualDensity: VisualDensity.compact,
              padding: EdgeInsets.zero,
              constraints: const BoxConstraints(minWidth: 24, minHeight: 24),
              onPressed: _loading ? null : () => _fetchHistory(),
              icon: Icon(Icons.refresh, size: 14, color: Colors.grey.shade600),
            ),
          ],
        ),
        const SizedBox(height: 6),
        Wrap(
          spacing: 4,
          runSpacing: 4,
          children: [
            for (final entry in _ranges)
              ChoiceChip(
                label: Text(entry.value, style: const TextStyle(fontSize: 10)),
                selected: _range == entry.key,
                visualDensity: VisualDensity.compact,
                onSelected: (_) {
                  setState(() => _range = entry.key);
                  _fetchHistory();
                },
              ),
          ],
        ),
        const SizedBox(height: 6),
        if (_loading)
          const Padding(
            padding: EdgeInsets.symmetric(vertical: 14),
            child: Center(child: LinearProgressIndicator(minHeight: 2)),
          )
        else if (_error != null)
          Row(
            children: [
              Expanded(child: Text(_error!, style: const TextStyle(fontSize: 11, color: Colors.red))),
              TextButton.icon(
                onPressed: _fetchHistory,
                icon: const Icon(Icons.refresh, size: 14),
                label: const Text('Retry', style: TextStyle(fontSize: 11)),
              ),
            ],
          )
        else if (points.isEmpty)
          Text(
            'No validated 1-min observations in this 2-day window.',
            style: TextStyle(fontSize: 11, color: Colors.grey.shade600),
          )
        else ...[
          if (selected != null)
            Padding(
              padding: const EdgeInsets.only(bottom: 4),
              child: Text(
                '${selected['timestampIst'] ?? IstTime.formatDateTime12h(selected['timestamp']?.toString())} IST · ${selected['waterLevelPct']}%'
                '${selected['estimatedLiters'] != null ? ' (${selected['estimatedLiters']} L)' : ''} · ${selected['quality']}',
                style: const TextStyle(fontSize: 10.5, fontWeight: FontWeight.w600),
              ),
            ),
          LayoutBuilder(
            builder: (ctx, box) {
              return GestureDetector(
                onTapDown: (details) {
                  if (points.isEmpty || box.maxWidth <= 0) return;
                  final idx = ((details.localPosition.dx / box.maxWidth) * (points.length - 1))
                      .round()
                      .clamp(0, points.length - 1);
                  setState(() => _selectedIdx = idx);
                },
                child: SizedBox(
                  height: 92,
                  width: double.infinity,
                  child: CustomPaint(
                    painter: _GapAwareLinePainter(points: points),
                  ),
                ),
              );
            },
          ),
        ],
      ],
    );
  }
}

class _GapAwareLinePainter extends CustomPainter {
  final List<Map<String, dynamic>> points;
  _GapAwareLinePainter({required this.points});

  @override
  void paint(Canvas canvas, Size size) {
    if (points.isEmpty) return;
    const leftPad = 28.0;
    const bottomPad = 14.0;
    final chartW = (size.width - leftPad - 4).clamp(10.0, size.width);
    final chartH = (size.height - bottomPad - 4).clamp(10.0, size.height);

    final gridPaint = Paint()
      ..color = Colors.grey.withValues(alpha: 0.22)
      ..strokeWidth = 1;
    canvas.drawLine(Offset(leftPad, 4), Offset(leftPad, chartH + 4), gridPaint);
    canvas.drawLine(Offset(leftPad, chartH * 0.5 + 4), Offset(leftPad + chartW, chartH * 0.5 + 4), gridPaint);
    canvas.drawLine(Offset(leftPad, chartH + 4), Offset(leftPad + chartW, chartH + 4), gridPaint);

    void drawLabel(String text, Offset pos) {
      final tp = TextPainter(
        text: TextSpan(text: text, style: TextStyle(fontSize: 8.5, color: Colors.grey.shade600)),
        textDirection: TextDirection.ltr,
      )..layout();
      tp.paint(canvas, pos);
    }

    drawLabel('100%', const Offset(0, 2));
    drawLabel('50%', Offset(2, chartH * 0.5 - 2));
    drawLabel('0%', Offset(6, chartH - 4));

    final firstLabel = IstTime.formatShortTime12h(points.first['timestamp']?.toString());
    final lastLabel = IstTime.formatShortTime12h(points.last['timestamp']?.toString());
    drawLabel(firstLabel, Offset(leftPad, chartH + 5));
    if (points.length > 1) {
      drawLabel(lastLabel, Offset(leftPad + chartW - 42, chartH + 5));
    }

    final linePaint = Paint()
      ..color = const Color(0xFF0284C7)
      ..strokeWidth = 2
      ..style = PaintingStyle.stroke;
    final dotPaint = Paint()..color = const Color(0xFF0284C7);

    Offset? prevOffset;
    DateTime? prevTime;
    for (int i = 0; i < points.length; i++) {
      final pct = ((points[i]['waterLevelPct'] as num?)?.toDouble() ?? 0).clamp(0, 100);
      final ts = DateTime.tryParse(points[i]['timestamp']?.toString() ?? '');
      final x = leftPad + (points.length == 1 ? chartW / 2 : (i / (points.length - 1)) * chartW);
      final y = 4 + chartH - (pct / 100.0) * chartH;
      final pt = Offset(x, y);

      // Do not interpolate across gaps > 2 minutes (1-minute resolution)
      final isGap = prevTime != null && ts != null && ts.difference(prevTime).inMinutes > 2;
      if (prevOffset != null && !isGap) {
        canvas.drawLine(prevOffset, pt, linePaint);
      }
      canvas.drawCircle(pt, 2.2, dotPaint);
      prevOffset = pt;
      prevTime = ts;
    }
  }

  @override
  bool shouldRepaint(covariant _GapAwareLinePainter oldDelegate) => oldDelegate.points != points;
}
