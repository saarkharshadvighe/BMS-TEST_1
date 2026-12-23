import 'dart:async';
import 'dart:ui' show PointerDeviceKind;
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
  final ScrollController _scrollCtrl = ScrollController();

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted) _fetchHistory(scrollToEnd: true);
    });
    _refreshTimer = Timer.periodic(const Duration(seconds: 30), (_) {
      if (mounted && !_loading) {
        _fetchHistory(silent: true, scrollToEnd: false);
      }
    });
  }

  @override
  void didUpdateWidget(covariant TankHistoryChartWidget oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.deviceId != widget.deviceId || oldWidget.sensorSlot != widget.sensorSlot) {
      _fetchHistory(scrollToEnd: true);
    }
  }

  @override
  void dispose() {
    _refreshTimer?.cancel();
    _scrollCtrl.dispose();
    super.dispose();
  }

  /// For zoomed ranges (1h/6h/12h), fetch the full 2-day available dataset
  /// so the user can scroll left/right across earlier time windows.
  String get _apiRange {
    if (_range == '1h' || _range == '6h' || _range == '12h') {
      return 'available';
    }
    return _range;
  }

  int get _apiMaxPoints => (_apiRange == 'available' || _range == '24h') ? 500 : 240;

  void _jumpToLatest() {
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted && _scrollCtrl.hasClients) {
        _scrollCtrl.jumpTo(_scrollCtrl.position.maxScrollExtent);
      }
    });
  }

  void _scrollBy(double delta) {
    if (!_scrollCtrl.hasClients) return;
    final target = (_scrollCtrl.offset + delta)
        .clamp(0.0, _scrollCtrl.position.maxScrollExtent);
    _scrollCtrl.animateTo(
      target,
      duration: const Duration(milliseconds: 220),
      curve: Curves.easeOut,
    );
  }

  Future<void> _fetchHistory({bool silent = false, bool scrollToEnd = false}) async {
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
        '/devices/${widget.deviceId}/tanks/${widget.sensorSlot}/history?range=$_apiRange&maxPoints=$_apiMaxPoints',
      );
      if (!mounted) return;
      setState(() {
        _history = Map<String, dynamic>.from(res as Map);
        _error = null;
        _loading = false;
      });
      if (scrollToEnd) _jumpToLatest();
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

  double _windowHours() {
    switch (_range) {
      case '1h':
        return 1.0;
      case '6h':
        return 6.0;
      case '12h':
        return 12.0;
      case '24h':
        return 24.0;
      default:
        return 0.0; // fit viewport
    }
  }

  double _computeCanvasWidth(double viewportW, List<Map<String, dynamic>> points) {
    if (points.length < 2) return viewportW;
    final winHours = _windowHours();
    if (winHours <= 0) return viewportW;
    final firstTs = DateTime.tryParse(points.first['timestamp']?.toString() ?? '');
    final lastTs = DateTime.tryParse(points.last['timestamp']?.toString() ?? '');
    if (firstTs == null || lastTs == null) return viewportW;
    final totalHours = lastTs.difference(firstTs).inSeconds / 3600.0;
    if (totalHours <= winHours) return viewportW;
    final ratio = (totalHours / winHours).clamp(1.0, 24.0);
    return (viewportW * ratio).clamp(viewportW, 3600.0);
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
              onPressed: _loading ? null : () => _fetchHistory(scrollToEnd: true),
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
                  _fetchHistory(scrollToEnd: true);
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
                onPressed: () => _fetchHistory(scrollToEnd: true),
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
              const yAxisWidth = 28.0;
              final viewportW = (box.maxWidth - yAxisWidth).clamp(40.0, box.maxWidth);
              final canvasW = _computeCanvasWidth(viewportW, points);
              final isScrollable = canvasW > viewportW + 2;

              return Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  SizedBox(
                    height: 98,
                    child: Row(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: [
                        SizedBox(
                          width: yAxisWidth,
                          child: CustomPaint(painter: _YAxisPainter()),
                        ),
                        Expanded(
                          child: ScrollConfiguration(
                            behavior: ScrollConfiguration.of(ctx).copyWith(
                              dragDevices: {
                                PointerDeviceKind.touch,
                                PointerDeviceKind.mouse,
                                PointerDeviceKind.trackpad,
                              },
                            ),
                            child: Scrollbar(
                              controller: _scrollCtrl,
                              thumbVisibility: isScrollable,
                              thickness: 4,
                              child: SingleChildScrollView(
                                controller: _scrollCtrl,
                                scrollDirection: Axis.horizontal,
                                child: GestureDetector(
                                  onTapDown: (details) {
                                    if (points.isEmpty || canvasW <= 0) return;
                                    final nearest = _findNearestPointIndex(
                                      points,
                                      details.localPosition.dx,
                                      canvasW,
                                    );
                                    setState(() => _selectedIdx = nearest);
                                  },
                                  child: SizedBox(
                                    width: canvasW,
                                    height: 98,
                                    child: CustomPaint(
                                      painter: _GapAwareLinePainter(
                                        points: points,
                                        selectedIdx: _selectedIdx,
                                      ),
                                    ),
                                  ),
                                ),
                              ),
                            ),
                          ),
                        ),
                      ],
                    ),
                  ),
                  if (isScrollable)
                    Padding(
                      padding: const EdgeInsets.only(top: 2),
                      child: Row(
                        mainAxisAlignment: MainAxisAlignment.spaceBetween,
                        children: [
                          Text(
                            'Scroll / drag timeline (${_range.toUpperCase()} view)',
                            style: TextStyle(fontSize: 9.5, color: Colors.grey.shade600),
                          ),
                          Row(
                            mainAxisSize: MainAxisSize.min,
                            children: [
                              InkWell(
                                onTap: () => _scrollBy(-viewportW * 0.8),
                                child: Padding(
                                  padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                                  child: Icon(Icons.chevron_left, size: 16, color: Colors.grey.shade700),
                                ),
                              ),
                              InkWell(
                                onTap: () => _scrollBy(viewportW * 0.8),
                                child: Padding(
                                  padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                                  child: Icon(Icons.chevron_right, size: 16, color: Colors.grey.shade700),
                                ),
                              ),
                            ],
                          ),
                        ],
                      ),
                    ),
                ],
              );
            },
          ),
        ],
      ],
    );
  }

  static int _findNearestPointIndex(
    List<Map<String, dynamic>> points,
    double tapX,
    double width,
  ) {
    if (points.length <= 1) return 0;
    final firstTs = DateTime.tryParse(points.first['timestamp']?.toString() ?? '');
    final lastTs = DateTime.tryParse(points.last['timestamp']?.toString() ?? '');
    final totalMs = (firstTs != null && lastTs != null)
        ? lastTs.difference(firstTs).inMilliseconds
        : 0;
    const padRight = 8.0;
    final drawW = (width - padRight).clamp(10.0, width);

    int bestIdx = 0;
    double bestDist = double.infinity;
    for (int i = 0; i < points.length; i++) {
      final ts = DateTime.tryParse(points[i]['timestamp']?.toString() ?? '');
      final x = (totalMs > 0 && firstTs != null && ts != null)
          ? (ts.difference(firstTs).inMilliseconds / totalMs) * drawW
          : (i / (points.length - 1)) * drawW;
      final d = (x - tapX).abs();
      if (d < bestDist) {
        bestDist = d;
        bestIdx = i;
      }
    }
    return bestIdx;
  }
}

class _YAxisPainter extends CustomPainter {
  @override
  void paint(Canvas canvas, Size size) {
    const bottomPad = 18.0;
    final chartH = (size.height - bottomPad - 4).clamp(10.0, size.height);
    final axisPaint = Paint()
      ..color = Colors.grey.withValues(alpha: 0.28)
      ..strokeWidth = 1;
    canvas.drawLine(
      Offset(size.width - 1, 4),
      Offset(size.width - 1, chartH + 4),
      axisPaint,
    );

    void drawLabel(String text, double y) {
      final tp = TextPainter(
        text: TextSpan(text: text, style: TextStyle(fontSize: 8.5, color: Colors.grey.shade600)),
        textDirection: TextDirection.ltr,
      )..layout();
      tp.paint(canvas, Offset(0, y));
    }

    drawLabel('100%', 2);
    drawLabel('50%', chartH * 0.5 - 2);
    drawLabel('0%', chartH - 4);
  }

  @override
  bool shouldRepaint(covariant _YAxisPainter oldDelegate) => false;
}

class _GapAwareLinePainter extends CustomPainter {
  final List<Map<String, dynamic>> points;
  final int? selectedIdx;
  _GapAwareLinePainter({required this.points, this.selectedIdx});

  @override
  void paint(Canvas canvas, Size size) {
    if (points.isEmpty) return;
    const padRight = 8.0;
    const bottomPad = 18.0;
    final chartW = (size.width - padRight).clamp(10.0, size.width);
    final chartH = (size.height - bottomPad - 4).clamp(10.0, size.height);

    final gridPaint = Paint()
      ..color = Colors.grey.withValues(alpha: 0.22)
      ..strokeWidth = 1;
    canvas.drawLine(const Offset(0, 4), Offset(chartW, 4), gridPaint);
    canvas.drawLine(Offset(0, chartH * 0.5 + 4), Offset(chartW, chartH * 0.5 + 4), gridPaint);
    canvas.drawLine(Offset(0, chartH + 4), Offset(chartW, chartH + 4), gridPaint);

    void drawLabel(String text, Offset pos) {
      final tp = TextPainter(
        text: TextSpan(text: text, style: TextStyle(fontSize: 8.5, color: Colors.grey.shade600)),
        textDirection: TextDirection.ltr,
      )..layout();
      tp.paint(canvas, pos);
    }

    final firstTs = DateTime.tryParse(points.first['timestamp']?.toString() ?? '');
    final lastTs = DateTime.tryParse(points.last['timestamp']?.toString() ?? '');
    final totalMs = (firstTs != null && lastTs != null)
        ? lastTs.difference(firstTs).inMilliseconds
        : 0;

    // Draw periodic X-axis time ticks so scrolling always shows IST timestamps
    if (totalMs > 0 && firstTs != null) {
      final tickCount = (chartW / 76).floor().clamp(1, 30);
      for (int t = 0; t <= tickCount; t++) {
        final frac = tickCount == 0 ? 0.0 : t / tickCount;
        final x = (frac * chartW).clamp(0.0, chartW - 44);
        final tickDt = firstTs.add(Duration(milliseconds: (totalMs * frac).round()));
        final label = IstTime.formatShortTime12h(tickDt.toIso8601String());
        drawLabel(label, Offset(x, chartH + 6));
      }
    } else {
      drawLabel(IstTime.formatShortTime12h(points.first['timestamp']?.toString()), Offset(0, chartH + 6));
      if (points.length > 1) {
        drawLabel(
          IstTime.formatShortTime12h(points.last['timestamp']?.toString()),
          Offset((chartW - 44).clamp(0, chartW), chartH + 6),
        );
      }
    }

    final linePaint = Paint()
      ..color = const Color(0xFF0284C7)
      ..strokeWidth = 2
      ..style = PaintingStyle.stroke;
    final dotPaint = Paint()..color = const Color(0xFF0284C7);
    final selectedPaint = Paint()..color = const Color(0xFFF59E0B);

    Offset? prevOffset;
    DateTime? prevTime;
    for (int i = 0; i < points.length; i++) {
      final pct = ((points[i]['waterLevelPct'] as num?)?.toDouble() ?? 0).clamp(0, 100);
      final ts = DateTime.tryParse(points[i]['timestamp']?.toString() ?? '');
      final x = (totalMs > 0 && firstTs != null && ts != null)
          ? (ts.difference(firstTs).inMilliseconds / totalMs) * chartW
          : (points.length == 1 ? chartW / 2 : (i / (points.length - 1)) * chartW);
      final y = 4 + chartH - (pct / 100.0) * chartH;
      final pt = Offset(x, y);

      final isGap = prevTime != null && ts != null && ts.difference(prevTime).inMinutes > 2;
      if (prevOffset != null && !isGap) {
        canvas.drawLine(prevOffset, pt, linePaint);
      }
      if (selectedIdx == i) {
        canvas.drawCircle(pt, 4.2, selectedPaint);
      } else {
        canvas.drawCircle(pt, 2.2, dotPaint);
      }
      prevOffset = pt;
      prevTime = ts;
    }
  }

  @override
  bool shouldRepaint(covariant _GapAwareLinePainter oldDelegate) =>
      oldDelegate.points != points || oldDelegate.selectedIdx != selectedIdx;
}
