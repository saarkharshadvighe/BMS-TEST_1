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
  final double chartHeight;
  final bool inlineRangeChips;
  final bool showQuality;

  const TankHistoryChartWidget({
    super.key,
    required this.deviceId,
    required this.sensorSlot,
    this.tankName,
    this.chartHeight = 98,
    this.inlineRangeChips = false,
    this.showQuality = true,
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
    _refreshTimer = Timer.periodic(const Duration(seconds: 5), (_) {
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

  String get _apiRange {
    if (_range == '1h' || _range == '6h' || _range == '12h') {
      return '24h';
    }
    return _range;
  }

  int get _apiMaxPoints => (_apiRange == 'available' || _apiRange == '24h') ? 1500 : 1440;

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
        return 0.0;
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

  Widget _buildRangeChips({bool compact = true}) {
    return Wrap(
      spacing: compact ? 4 : 6,
      runSpacing: compact ? 4 : 6,
      children: [
        for (final entry in _ranges)
          ChoiceChip(
            label: Text(
              entry.value,
              style: TextStyle(
                fontSize: compact ? 10 : 11,
                fontWeight: _range == entry.key ? FontWeight.w700 : FontWeight.w500,
                color: _range == entry.key ? Colors.white : null,
              ),
            ),
            selected: _range == entry.key,
            selectedColor: const Color(0xFF0D9488),
            checkmarkColor: Colors.white,
            visualDensity: VisualDensity.compact,
            onSelected: (_) {
              setState(() => _range = entry.key);
              _fetchHistory(scrollToEnd: true);
            },
          ),
      ],
    );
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
        if (widget.inlineRangeChips)
          Wrap(
            spacing: 10,
            runSpacing: 8,
            alignment: WrapAlignment.spaceBetween,
            crossAxisAlignment: WrapCrossAlignment.center,
            children: [
              Row(
                mainAxisSize: MainAxisSize.min,
                children: [
                  const Icon(Icons.trending_up, size: 18, color: Color(0xFF0D9488)),
                  const SizedBox(width: 6),
                  Text(
                    title,
                    style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w700),
                  ),
                  IconButton(
                    tooltip: 'Refresh history',
                    visualDensity: VisualDensity.compact,
                    onPressed: _loading ? null : () => _fetchHistory(scrollToEnd: true),
                    icon: Icon(Icons.refresh, size: 16, color: Colors.grey.shade600),
                  ),
                ],
              ),
              _buildRangeChips(compact: false),
            ],
          )
        else ...[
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
          _buildRangeChips(compact: true),
        ],
        const SizedBox(height: 6),
        if (_loading)
          const Padding(
            padding: EdgeInsets.symmetric(vertical: 12),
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
              child: Container(
                padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
                decoration: BoxDecoration(
                  color: const Color(0xFF0F2937),
                  borderRadius: BorderRadius.circular(6),
                ),
                child: Text(
                  widget.showQuality
                      ? '${selected['timestampIst'] ?? IstTime.formatDateTime12h(selected['timestamp']?.toString())} IST  ·  Level: ${selected['waterLevelPct']}%  ·  ${selected['quality']}'
                      : '${selected['timestampIst'] ?? IstTime.formatDateTime12h(selected['timestamp']?.toString())} IST  ·  Level: ${selected['waterLevelPct']}%',
                  style: const TextStyle(fontSize: 11, fontWeight: FontWeight.w600, color: Colors.white),
                ),
              ),
            ),
          LayoutBuilder(
            builder: (ctx, box) {
              const yAxisWidth = 34.0;
              final viewportW = (box.maxWidth - yAxisWidth).clamp(40.0, box.maxWidth);
              final canvasW = _computeCanvasWidth(viewportW, points);
              final isScrollable = canvasW > viewportW + 2;
              final h = widget.chartHeight;

              return Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  SizedBox(
                    height: h,
                    child: Row(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: [
                        SizedBox(
                          width: yAxisWidth,
                          child: CustomPaint(
                            painter: _YAxisPainter(detailedTicks: h >= 160),
                          ),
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
                                    height: h,
                                    child: CustomPaint(
                                      painter: _GapAwareLinePainter(
                                        points: points,
                                        selectedIdx: _selectedIdx,
                                        detailedTicks: h >= 160,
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
                      padding: const EdgeInsets.only(top: 4),
                      child: Row(
                        mainAxisAlignment: MainAxisAlignment.spaceBetween,
                        children: [
                          Text(
                            'Scroll / drag timeline (${_range.toUpperCase()} view)',
                            style: TextStyle(fontSize: 10, color: Colors.grey.shade600),
                          ),
                          Row(
                            mainAxisSize: MainAxisSize.min,
                            children: [
                              InkWell(
                                onTap: () => _scrollBy(-viewportW * 0.8),
                                child: Padding(
                                  padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                                  child: Icon(Icons.chevron_left, size: 18, color: Colors.grey.shade700),
                                ),
                              ),
                              InkWell(
                                onTap: () => _scrollBy(viewportW * 0.8),
                                child: Padding(
                                  padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                                  child: Icon(Icons.chevron_right, size: 18, color: Colors.grey.shade700),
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
    const padRight = 10.0;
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
  final bool detailedTicks;
  _YAxisPainter({this.detailedTicks = false});

  @override
  void paint(Canvas canvas, Size size) {
    const bottomPad = 20.0;
    final chartH = (size.height - bottomPad - 6).clamp(10.0, size.height);
    final axisPaint = Paint()
      ..color = Colors.grey.withValues(alpha: 0.25)
      ..strokeWidth = 1;
    canvas.drawLine(
      Offset(size.width - 1, 6),
      Offset(size.width - 1, chartH + 6),
      axisPaint,
    );

    void drawLabel(String text, double y) {
      final tp = TextPainter(
        text: TextSpan(text: text, style: TextStyle(fontSize: 9, color: Colors.grey.shade600)),
        textDirection: TextDirection.ltr,
      )..layout();
      tp.paint(canvas, Offset(0, y));
    }

    final steps = detailedTicks ? [100, 80, 60, 40, 20, 0] : [100, 50, 0];
    for (final pct in steps) {
      final y = 6 + chartH - (pct / 100.0) * chartH - 5;
      drawLabel('$pct%', y.clamp(0.0, chartH));
    }
  }

  @override
  bool shouldRepaint(covariant _YAxisPainter oldDelegate) =>
      oldDelegate.detailedTicks != detailedTicks;
}

class _GapAwareLinePainter extends CustomPainter {
  final List<Map<String, dynamic>> points;
  final int? selectedIdx;
  final bool detailedTicks;
  _GapAwareLinePainter({
    required this.points,
    this.selectedIdx,
    this.detailedTicks = false,
  });

  @override
  void paint(Canvas canvas, Size size) {
    if (points.isEmpty) return;
    const padRight = 10.0;
    const bottomPad = 20.0;
    final chartW = (size.width - padRight).clamp(10.0, size.width);
    final chartH = (size.height - bottomPad - 6).clamp(10.0, size.height);

    final gridPaint = Paint()
      ..color = Colors.grey.withValues(alpha: 0.18)
      ..strokeWidth = 1;
    final steps = detailedTicks ? [100, 80, 60, 40, 20, 0] : [100, 50, 0];
    for (final pct in steps) {
      final y = 6 + chartH - (pct / 100.0) * chartH;
      canvas.drawLine(Offset(0, y), Offset(chartW, y), gridPaint);
    }

    void drawLabel(String text, Offset pos) {
      final tp = TextPainter(
        text: TextSpan(text: text, style: TextStyle(fontSize: 9, color: Colors.grey.shade600)),
        textDirection: TextDirection.ltr,
      )..layout();
      tp.paint(canvas, pos);
    }

    final firstTs = DateTime.tryParse(points.first['timestamp']?.toString() ?? '');
    final lastTs = DateTime.tryParse(points.last['timestamp']?.toString() ?? '');
    final totalMs = (firstTs != null && lastTs != null)
        ? lastTs.difference(firstTs).inMilliseconds
        : 0;

    if (totalMs > 0 && firstTs != null) {
      final tickCount = (chartW / 80).floor().clamp(1, 30);
      for (int t = 0; t <= tickCount; t++) {
        final frac = tickCount == 0 ? 0.0 : t / tickCount;
        final x = (frac * chartW).clamp(0.0, chartW - 46);
        final tickDt = firstTs.add(Duration(milliseconds: (totalMs * frac).round()));
        final label = IstTime.formatShortTime12h(tickDt.toIso8601String());
        drawLabel(label, Offset(x, chartH + 8));
      }
    } else {
      drawLabel(IstTime.formatShortTime12h(points.first['timestamp']?.toString()), Offset(0, chartH + 8));
      if (points.length > 1) {
        drawLabel(
          IstTime.formatShortTime12h(points.last['timestamp']?.toString()),
          Offset((chartW - 46).clamp(0, chartW), chartH + 8),
        );
      }
    }

    final linePaint = Paint()
      ..color = const Color(0xFF0D9488)
      ..strokeWidth = 2.2
      ..style = PaintingStyle.stroke;
    final dotPaint = Paint()..color = const Color(0xFF0D9488);
    final selectedPaint = Paint()..color = const Color(0xFF0F2937);

    // Adaptive gap threshold: 1-min data uses 5 min; downsampled multi-day views scale with average step
    final avgStepMinutes = (totalMs > 0 && points.length > 1)
        ? (totalMs / (points.length - 1)) / 60000.0
        : 1.0;
    final gapThresholdMinutes = (avgStepMinutes * 2.5).clamp(5.0, 60.0);

    // Build gap-aware segments for both line & soft gradient fill
    final segments = <List<Offset>>[];
    List<Offset> currentSeg = [];
    DateTime? prevTime;
    final allPts = <Offset>[];

    for (int i = 0; i < points.length; i++) {
      final pct = ((points[i]['waterLevelPct'] as num?)?.toDouble() ?? 0).clamp(0, 100);
      final ts = DateTime.tryParse(points[i]['timestamp']?.toString() ?? '');
      final x = (totalMs > 0 && firstTs != null && ts != null)
          ? (ts.difference(firstTs).inMilliseconds / totalMs) * chartW
          : (points.length == 1 ? chartW / 2 : (i / (points.length - 1)) * chartW);
      final y = 6 + chartH - (pct / 100.0) * chartH;
      final pt = Offset(x, y);
      allPts.add(pt);

      final isGap = prevTime != null &&
          ts != null &&
          ts.difference(prevTime).inSeconds > (gapThresholdMinutes * 60);
      if (isGap && currentSeg.isNotEmpty) {
        segments.add(currentSeg);
        currentSeg = [];
      }
      currentSeg.add(pt);
      prevTime = ts;
    }
    if (currentSeg.isNotEmpty) segments.add(currentSeg);

    final baseY = 6 + chartH;
    final fillShader = LinearGradient(
      begin: Alignment.topCenter,
      end: Alignment.bottomCenter,
      colors: [
        const Color(0xFF0D9488).withValues(alpha: 0.24),
        const Color(0xFF0D9488).withValues(alpha: 0.02),
      ],
    ).createShader(Rect.fromLTWH(0, 6, chartW, chartH));
    final fillPaint = Paint()..shader = fillShader;

    final isolatedPoints = <Offset>[];
    for (final seg in segments) {
      if (seg.length >= 2) {
        final fillPath = Path()..moveTo(seg.first.dx, baseY);
        final linePath = Path()..moveTo(seg.first.dx, seg.first.dy);
        for (final p in seg) {
          fillPath.lineTo(p.dx, p.dy);
          linePath.lineTo(p.dx, p.dy);
        }
        fillPath.lineTo(seg.last.dx, baseY);
        fillPath.close();
        canvas.drawPath(fillPath, fillPaint);
        canvas.drawPath(linePath, linePaint);
      } else if (seg.length == 1) {
        isolatedPoints.add(seg.first);
      }
    }

    for (final pt in isolatedPoints) {
      canvas.drawCircle(pt, 2.5, dotPaint);
    }

    for (int i = 0; i < allPts.length; i++) {
      final pt = allPts[i];
      if (selectedIdx == i) {
        final dashPaint = Paint()
          ..color = const Color(0xFF0D9488).withValues(alpha: 0.45)
          ..strokeWidth = 1.2;
        for (double dy = 6; dy < baseY; dy += 6) {
          canvas.drawLine(Offset(pt.dx, dy), Offset(pt.dx, (dy + 3).clamp(6, baseY)), dashPaint);
        }
        canvas.drawCircle(pt, 5.2, Paint()..color = Colors.white);
        canvas.drawCircle(pt, 3.8, selectedPaint);
      } else if (allPts.length <= 120) {
        canvas.drawCircle(pt, 2.3, dotPaint);
      }
    }
  }

  @override
  bool shouldRepaint(covariant _GapAwareLinePainter oldDelegate) =>
      oldDelegate.points != points ||
      oldDelegate.selectedIdx != selectedIdx ||
      oldDelegate.detailedTicks != detailedTicks;
}
