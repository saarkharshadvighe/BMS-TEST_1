import 'dart:math' as math;

import 'package:flutter/material.dart';

import 'package:saark_bms_frontend/features/residential/resident_app/resident_theme.dart';

/// Repeats [controller] while motion is allowed; stops it (at a still frame)
/// when MediaQuery.disableAnimations is true.
mixin LoopingAnimation<T extends StatefulWidget> on State<T>, SingleTickerProviderStateMixin<T> {
  late final AnimationController controller = AnimationController(vsync: this, duration: loopDuration);

  Duration get loopDuration;
  bool get loopActive => true;

  void syncLoop() {
    if (!mounted) return;
    if (loopActive && !reduceMotion(context)) {
      if (!controller.isAnimating) controller.repeat();
    } else {
      controller.stop();
    }
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    syncLoop();
  }

  @override
  void didUpdateWidget(covariant T oldWidget) {
    super.didUpdateWidget(oldWidget);
    syncLoop();
  }

  @override
  void dispose() {
    controller.dispose();
    super.dispose();
  }
}

/// A tank with an animated water surface (one or two waves).
class TankGauge extends StatefulWidget {
  const TankGauge({
    super.key,
    required this.width,
    required this.height,
    required this.percent,
    required this.water,
    required this.semanticsLabel,
    this.waves = 1,
    this.label,
    this.radius = 14,
    this.frame = const Color(0xFF2A4A63),
    this.empty = const Color(0xFF13293D),
  });

  final double width;
  final double height;
  final double percent;
  final Color water;
  final String semanticsLabel;
  final int waves;
  final Widget? label;
  final double radius;
  final Color frame;
  final Color empty;

  @override
  State<TankGauge> createState() => _TankGaugeState();
}

class _TankGaugeState extends State<TankGauge> with SingleTickerProviderStateMixin, LoopingAnimation {
  @override
  Duration get loopDuration => const Duration(milliseconds: 2600);

  @override
  Widget build(BuildContext context) {
    return Semantics(
      container: true,
      label: widget.semanticsLabel,
      image: true,
      excludeSemantics: true,
      child: SizedBox(
        width: widget.width,
        height: widget.height,
        child: ClipRRect(
          borderRadius: BorderRadius.circular(widget.radius),
          child: DecoratedBox(
            decoration: BoxDecoration(
              color: widget.empty,
              border: Border.all(color: widget.frame, width: 1.5),
              borderRadius: BorderRadius.circular(widget.radius),
            ),
            child: Stack(fit: StackFit.expand, children: [
              AnimatedBuilder(
                animation: controller,
                builder: (_, __) => CustomPaint(
                  painter: _WavePainter(
                    level: (widget.percent / 100).clamp(0.0, 1.0),
                    phase: controller.value * 2 * math.pi,
                    color: widget.water,
                    waves: widget.waves,
                  ),
                ),
              ),
              if (widget.label != null) Center(child: widget.label!),
            ]),
          ),
        ),
      ),
    );
  }
}

class _WavePainter extends CustomPainter {
  _WavePainter({required this.level, required this.phase, required this.color, required this.waves});

  final double level;
  final double phase;
  final Color color;
  final int waves;

  Path _wave(Size size, double amp, double shift) {
    final top = size.height * (1 - level);
    final path = Path()..moveTo(0, size.height);
    for (double x = 0; x <= size.width; x += 2) {
      path.lineTo(x, top + math.sin((x / size.width) * 2 * math.pi + phase + shift) * amp);
    }
    return path
      ..lineTo(size.width, size.height)
      ..close();
  }

  @override
  void paint(Canvas canvas, Size size) {
    if (level <= 0) return;
    final amp = math.min(4.0, size.height * 0.03);
    if (waves > 1) {
      canvas.drawPath(_wave(size, amp * 1.2, math.pi), Paint()..color = color.withValues(alpha: 0.45));
    }
    canvas.drawPath(_wave(size, amp, 0), Paint()..color = color);
  }

  @override
  bool shouldRepaint(_WavePainter old) =>
      old.level != level || old.phase != phase || old.color != color || old.waves != waves;
}

/// Pump impeller: spins while [running].
class Impeller extends StatefulWidget {
  const Impeller({super.key, required this.running, this.size = 48, this.color = RColors.flow, this.background});

  final bool running;
  final double size;
  final Color color;
  final Color? background;

  @override
  State<Impeller> createState() => _ImpellerState();
}

class _ImpellerState extends State<Impeller> with SingleTickerProviderStateMixin, LoopingAnimation {
  @override
  Duration get loopDuration => const Duration(milliseconds: 1400);

  @override
  bool get loopActive => widget.running;

  @override
  Widget build(BuildContext context) {
    return Container(
      width: widget.size,
      height: widget.size,
      decoration: BoxDecoration(
        shape: BoxShape.circle,
        color: widget.background ?? RColors.darkCard,
        border: Border.all(color: widget.running ? widget.color : RColors.darkBorder, width: 1.5),
      ),
      child: RotationTransition(
        turns: controller,
        child: Icon(Icons.cyclone, color: widget.running ? widget.color : RColors.darkMuted, size: widget.size * 0.55),
      ),
    );
  }
}

/// Dashed connector whose dashes move while water flows.
class FlowLine extends StatefulWidget {
  const FlowLine({super.key, this.active = true, this.color = RColors.flow});

  final bool active;
  final Color color;

  @override
  State<FlowLine> createState() => _FlowLineState();
}

class _FlowLineState extends State<FlowLine> with SingleTickerProviderStateMixin, LoopingAnimation {
  @override
  Duration get loopDuration => const Duration(milliseconds: 900);

  @override
  bool get loopActive => widget.active;

  @override
  Widget build(BuildContext context) {
    return SizedBox(
      height: 4,
      child: AnimatedBuilder(
        animation: controller,
        builder: (_, __) => CustomPaint(
          painter: _DashPainter(offset: controller.value, color: widget.active ? widget.color : RColors.darkBorder),
        ),
      ),
    );
  }
}

class _DashPainter extends CustomPainter {
  _DashPainter({required this.offset, required this.color});

  final double offset;
  final Color color;

  @override
  void paint(Canvas canvas, Size size) {
    const dash = 6.0, gap = 4.0;
    final paint = Paint()
      ..color = color
      ..strokeWidth = 2
      ..strokeCap = StrokeCap.round;
    final y = size.height / 2;
    var x = -((dash + gap) * (1 - offset));
    while (x < size.width) {
      final start = math.max(0.0, x);
      final end = math.min(size.width, x + dash);
      if (end > start) canvas.drawLine(Offset(start, y), Offset(end, y), paint);
      x += dash + gap;
    }
  }

  @override
  bool shouldRepaint(_DashPainter old) => old.offset != offset || old.color != color;
}

/// Semicircle pressure gauge (0–[maxBar] bar).
class PressureGauge extends StatelessWidget {
  const PressureGauge({super.key, required this.bar, required this.semanticsLabel, this.maxBar = 4, this.size = 120, this.color = RColors.flow});

  final double bar;
  final double maxBar;
  final double size;
  final Color color;
  final String semanticsLabel;

  @override
  Widget build(BuildContext context) => Semantics(
        container: true,
        label: semanticsLabel,
        image: true,
        excludeSemantics: true,
        child: SizedBox(
          width: size,
          height: size / 2 + 6,
          child: CustomPaint(painter: _GaugePainter(fraction: (bar / maxBar).clamp(0.0, 1.0), color: color)),
        ),
      );
}

class _GaugePainter extends CustomPainter {
  _GaugePainter({required this.fraction, required this.color});

  final double fraction;
  final Color color;

  @override
  void paint(Canvas canvas, Size size) {
    const stroke = 10.0;
    final rect = Rect.fromLTWH(stroke / 2, stroke / 2, size.width - stroke, size.width - stroke);
    final track = Paint()
      ..color = RColors.darkBorder
      ..style = PaintingStyle.stroke
      ..strokeWidth = stroke
      ..strokeCap = StrokeCap.round;
    canvas.drawArc(rect, math.pi, math.pi, false, track);
    canvas.drawArc(rect, math.pi, math.pi * fraction, false, track..color = color);
    final angle = math.pi + math.pi * fraction;
    final c = rect.center;
    final r = rect.width / 2;
    canvas.drawCircle(Offset(c.dx + r * math.cos(angle), c.dy + r * math.sin(angle)), stroke / 2 + 2, Paint()..color = Colors.white);
  }

  @override
  bool shouldRepaint(_GaugePainter old) => old.fraction != fraction || old.color != color;
}

/// Green pulsing "Live" pill, or the amber paused line when [isLive] is false.
class LiveStatus extends StatelessWidget {
  const LiveStatus({super.key, required this.isLive, this.lastSeen, this.liveText = 'Live'});

  final bool isLive;
  final DateTime? lastSeen;
  final String liveText;

  @override
  Widget build(BuildContext context) {
    if (!isLive) {
      final seen = lastSeen == null ? '' : ' · last seen ${formatClock(lastSeen!)}';
      return Semantics(
        liveRegion: true,
        child: Text(
          'Live data paused$seen',
          key: const Key('water-paused'),
          style: RType.style(12, FontWeight.w600, RColors.amberOnDark),
        ),
      );
    }
    return Container(
      key: const Key('water-live-pill'),
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
      decoration: BoxDecoration(
        color: RColors.live.withValues(alpha: 0.14),
        borderRadius: BorderRadius.circular(999),
        border: Border.all(color: RColors.live.withValues(alpha: 0.4)),
      ),
      child: Row(mainAxisSize: MainAxisSize.min, children: [
        const _PulseDot(),
        const SizedBox(width: 6),
        Flexible(
          child: Text(liveText, maxLines: 1, overflow: TextOverflow.ellipsis, style: RType.style(12, FontWeight.w600, RColors.liveSoft)),
        ),
      ]),
    );
  }
}

class _PulseDot extends StatefulWidget {
  const _PulseDot();

  @override
  State<_PulseDot> createState() => _PulseDotState();
}

class _PulseDotState extends State<_PulseDot> with SingleTickerProviderStateMixin, LoopingAnimation {
  @override
  Duration get loopDuration => const Duration(milliseconds: 1600);

  @override
  Widget build(BuildContext context) => SizedBox(
        width: 10,
        height: 10,
        child: AnimatedBuilder(
          animation: controller,
          builder: (_, __) {
            final t = controller.value;
            return Stack(alignment: Alignment.center, children: [
              Container(
                width: 6 + 4 * t,
                height: 6 + 4 * t,
                decoration: BoxDecoration(shape: BoxShape.circle, color: RColors.live.withValues(alpha: 0.35 * (1 - t))),
              ),
              Container(width: 6, height: 6, decoration: const BoxDecoration(shape: BoxShape.circle, color: RColors.live)),
            ]);
          },
        ),
      );
}
