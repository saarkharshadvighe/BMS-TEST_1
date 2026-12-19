import 'dart:math' as math;
import 'package:flutter/material.dart';
import 'login_theme.dart';

class GoogleSignInButton extends StatefulWidget {
  final bool isLoading;
  final bool isDisabled;
  final String semanticsLabel;
  final VoidCallback onPressed;

  const GoogleSignInButton({
    super.key,
    required this.isLoading,
    required this.isDisabled,
    required this.semanticsLabel,
    required this.onPressed,
  });

  @override
  State<GoogleSignInButton> createState() => _GoogleSignInButtonState();
}

class _GoogleSignInButtonState extends State<GoogleSignInButton> {
  bool _hovered = false;

  @override
  Widget build(BuildContext context) {
    final blocked = widget.isLoading || widget.isDisabled;

    return Semantics(
      button: true,
      enabled: !blocked,
      label: widget.semanticsLabel,
      child: MouseRegion(
        cursor: blocked ? SystemMouseCursors.basic : SystemMouseCursors.click,
        onEnter: (_) => setState(() => _hovered = true),
        onExit: (_) => setState(() => _hovered = false),
        child: AnimatedContainer(
          duration: const Duration(milliseconds: 160),
          height: 52,
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(14),
            boxShadow: !blocked && _hovered
                ? [
                    BoxShadow(
                      color: LoginPalette.textDark.withValues(alpha: 0.07),
                      blurRadius: 12,
                      offset: const Offset(0, 4),
                    ),
                  ]
                : null,
          ),
          child: OutlinedButton(
            onPressed: blocked ? null : widget.onPressed,
            style: OutlinedButton.styleFrom(
              backgroundColor: Colors.white,
              disabledBackgroundColor: LoginPalette.surfaceLight,
              foregroundColor: LoginPalette.textDark,
              minimumSize: const Size(double.infinity, 52),
              padding: const EdgeInsets.symmetric(horizontal: 16),
              side: BorderSide(
                color: !blocked && _hovered
                    ? const Color(0xFF94A3B8)
                    : LoginPalette.borderHover,
                width: 1,
              ),
              shape: RoundedRectangleBorder(
                borderRadius: BorderRadius.circular(14),
              ),
              elevation: 0,
            ),
            child: widget.isLoading
                ? Row(
                    mainAxisSize: MainAxisSize.min,
                    mainAxisAlignment: MainAxisAlignment.center,
                    children: [
                      const SizedBox(
                        width: 18,
                        height: 18,
                        child: CircularProgressIndicator(
                          strokeWidth: 2,
                          valueColor: AlwaysStoppedAnimation<Color>(
                            LoginPalette.tealPrimary,
                          ),
                        ),
                      ),
                      const SizedBox(width: 12),
                      Flexible(
                        child: Text(
                          'Connecting to Google...',
                          overflow: TextOverflow.ellipsis,
                          style: LoginTypography.body(
                            14.5,
                            weight: FontWeight.w500,
                            color: LoginPalette.textDark,
                          ),
                        ),
                      ),
                    ],
                  )
                : Row(
                    mainAxisSize: MainAxisSize.min,
                    mainAxisAlignment: MainAxisAlignment.center,
                    children: [
                      const SizedBox(
                        width: 20,
                        height: 20,
                        child: CustomPaint(painter: _GoogleLogoPainter()),
                      ),
                      const SizedBox(width: 12),
                      Flexible(
                        child: Text(
                          'Continue with Google',
                          overflow: TextOverflow.ellipsis,
                          style: LoginTypography.body(
                            14.5,
                            weight: FontWeight.w500,
                            color: blocked
                                ? LoginPalette.textMuted
                                : LoginPalette.textDark,
                          ),
                        ),
                      ),
                    ],
                  ),
          ),
        ),
      ),
    );
  }
}

/// Official 4-color Google "G" mark drawn cleanly without external SVG/network assets.
class _GoogleLogoPainter extends CustomPainter {
  const _GoogleLogoPainter();

  @override
  void paint(Canvas canvas, Size size) {
    final s = math.min(size.width, size.height);
    final center = Offset(size.width / 2, size.height / 2);
    final outerRadius = s * 0.48;
    final strokeWidth = s * 0.19;
    final arcRect = Rect.fromCircle(
      center: center,
      radius: outerRadius - strokeWidth / 2,
    );

    Paint arcPaint(Color color) => Paint()
      ..color = color
      ..style = PaintingStyle.stroke
      ..strokeWidth = strokeWidth
      ..strokeCap = StrokeCap.butt;

    // Red top-left arc (-145 deg to -35 deg)
    canvas.drawArc(
      arcRect,
      _deg(-148),
      _deg(112),
      false,
      arcPaint(const Color(0xFFEA4335)),
    );

    // Yellow left arc (155 deg to 215 deg)
    canvas.drawArc(
      arcRect,
      _deg(152),
      _deg(62),
      false,
      arcPaint(const Color(0xFFFBBC05)),
    );

    // Green bottom arc (35 deg to 155 deg)
    canvas.drawArc(
      arcRect,
      _deg(36),
      _deg(118),
      false,
      arcPaint(const Color(0xFF34A853)),
    );

    // Blue right lower arc (-5 deg to 42 deg)
    canvas.drawArc(
      arcRect,
      _deg(-6),
      _deg(46),
      false,
      arcPaint(const Color(0xFF4285F4)),
    );

    // Blue horizontal crossbar of the "G"
    final barPaint = Paint()
      ..color = const Color(0xFF4285F4)
      ..style = PaintingStyle.fill;
    final barHeight = strokeWidth * 0.96;
    canvas.drawRect(
      Rect.fromLTWH(
        center.dx - s * 0.02,
        center.dy - barHeight / 2,
        outerRadius + s * 0.01,
        barHeight,
      ),
      barPaint,
    );
  }

  double _deg(double d) => d * math.pi / 180.0;

  @override
  bool shouldRepaint(covariant CustomPainter oldDelegate) => false;
}
