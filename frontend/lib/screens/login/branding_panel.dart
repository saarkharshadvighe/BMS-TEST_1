import 'dart:ui';
import 'package:flutter/material.dart';
import 'login_theme.dart';

class BrandingPanel extends StatelessWidget {
  final bool compact;

  const BrandingPanel({
    super.key,
    this.compact = false,
  });

  @override
  Widget build(BuildContext context) {
    if (compact) {
      return _buildCompactBanner();
    }
    return _buildDesktopPanel();
  }

  Widget _buildDesktopPanel() {
    return Container(
      decoration: const BoxDecoration(
        gradient: LinearGradient(
          begin: Alignment.topLeft,
          end: Alignment.bottomRight,
          colors: [
            LoginPalette.navyDark,
            LoginPalette.navyMid,
            LoginPalette.navyLight,
          ],
          stops: [0.0, 0.52, 1.0],
        ),
      ),
      child: Stack(
        children: [
          Positioned.fill(
            child: CustomPaint(painter: _SubtleGridPainter()),
          ),
          Positioned(
            left: -80,
            top: -80,
            child: Container(
              width: 320,
              height: 320,
              decoration: BoxDecoration(
                shape: BoxShape.circle,
                gradient: RadialGradient(
                  colors: [
                    LoginPalette.tealPrimary.withValues(alpha: 0.18),
                    Colors.transparent,
                  ],
                ),
              ),
            ),
          ),
          LayoutBuilder(
            builder: (context, constraints) {
              final horizPad = constraints.maxWidth < 520 ? 36.0 : 52.0;
              return SingleChildScrollView(
                padding:
                    EdgeInsets.symmetric(horizontal: horizPad, vertical: 44),
                child: ConstrainedBox(
                  constraints: BoxConstraints(
                    minHeight: (constraints.maxHeight - 88).clamp(0.0, 2000.0),
                  ),
                  child: Column(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      _buildLogoHeader(),
                      Padding(
                        padding: const EdgeInsets.symmetric(vertical: 28),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            Container(
                              padding: const EdgeInsets.symmetric(
                                horizontal: 12,
                                vertical: 6,
                              ),
                              decoration: BoxDecoration(
                                color: LoginPalette.tealBright
                                    .withValues(alpha: 0.10),
                                borderRadius: BorderRadius.circular(999),
                                border: Border.all(
                                  color: LoginPalette.tealBright
                                      .withValues(alpha: 0.28),
                                ),
                              ),
                              child: Row(
                                mainAxisSize: MainAxisSize.min,
                                children: [
                                  Container(
                                    width: 7,
                                    height: 7,
                                    decoration: const BoxDecoration(
                                      color: LoginPalette.tealBright,
                                      shape: BoxShape.circle,
                                    ),
                                  ),
                                  const SizedBox(width: 8),
                                  Flexible(
                                    child: Text(
                                      'SMART INFRASTRUCTURE PLATFORM',
                                      overflow: TextOverflow.ellipsis,
                                      style: LoginTypography.body(
                                        11,
                                        weight: FontWeight.w600,
                                        color: LoginPalette.tealBright,
                                        letterSpacing: 1.0,
                                      ),
                                    ),
                                  ),
                                ],
                              ),
                            ),
                            const SizedBox(height: 20),
                            Text(
                              'Intelligent buildings.\nConnected communities.',
                              style: LoginTypography.display(
                                36,
                                weight: FontWeight.w700,
                                color: Colors.white,
                                height: 1.15,
                                letterSpacing: -0.8,
                              ),
                            ),
                            const SizedBox(height: 14),
                            ConstrainedBox(
                              constraints: const BoxConstraints(maxWidth: 440),
                              child: Text(
                                'Unify telemetry, asset health, society operations, and resident experiences across every tower in real time.',
                                style: LoginTypography.body(
                                  15,
                                  color: LoginPalette.slateLight,
                                  height: 1.55,
                                ),
                              ),
                            ),
                            const SizedBox(height: 28),
                            Stack(
                              alignment: Alignment.center,
                              children: [
                                Container(
                                  height: 170,
                                  width: double.infinity,
                                  decoration: BoxDecoration(
                                    gradient: RadialGradient(
                                      center: const Alignment(0, 0.2),
                                      radius: 0.85,
                                      colors: [
                                        LoginPalette.tealAccent
                                            .withValues(alpha: 0.16),
                                        Colors.transparent,
                                      ],
                                    ),
                                  ),
                                ),
                                SizedBox(
                                  height: 165,
                                  width: double.infinity,
                                  child: CustomPaint(
                                    painter: _ArchitecturalSkylinePainter(),
                                  ),
                                ),
                              ],
                            ),
                            const SizedBox(height: 24),
                            _buildGlassFeatureStrip(),
                          ],
                        ),
                      ),
                      _buildFooter(),
                    ],
                  ),
                ),
              );
            },
          ),
        ],
      ),
    );
  }

  Widget _buildCompactBanner() {
    return Container(
      width: double.infinity,
      decoration: const BoxDecoration(
        gradient: LinearGradient(
          begin: Alignment.topLeft,
          end: Alignment.bottomRight,
          colors: [
            LoginPalette.navyDark,
            LoginPalette.navyLight,
          ],
        ),
      ),
      child: Stack(
        children: [
          Positioned.fill(
            child: CustomPaint(painter: _SubtleGridPainter()),
          ),
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 24, vertical: 22),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                _buildLogoHeader(),
                const SizedBox(height: 14),
                Text(
                  'Intelligent buildings. Connected communities.',
                  style: LoginTypography.display(
                    20,
                    weight: FontWeight.w700,
                    color: Colors.white,
                    height: 1.25,
                    letterSpacing: -0.3,
                  ),
                ),
                const SizedBox(height: 6),
                Text(
                  'Unified automation, telemetry, and community operations.',
                  style: LoginTypography.body(
                    13,
                    color: LoginPalette.slateLight,
                  ),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildLogoHeader() {
    return Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        Container(
          width: 40,
          height: 40,
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(11),
            gradient: const LinearGradient(
              begin: Alignment.topLeft,
              end: Alignment.bottomRight,
              colors: [
                LoginPalette.tealAccent,
                LoginPalette.tealDeep,
              ],
            ),
            boxShadow: [
              BoxShadow(
                color: LoginPalette.tealPrimary.withValues(alpha: 0.35),
                blurRadius: 14,
                offset: const Offset(0, 4),
              ),
            ],
          ),
          child: const Icon(
            Icons.apartment_rounded,
            color: Colors.white,
            size: 22,
          ),
        ),
        const SizedBox(width: 12),
        Flexible(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            mainAxisSize: MainAxisSize.min,
            children: [
              Text(
                'SAARK BMS',
                overflow: TextOverflow.ellipsis,
                style: LoginTypography.display(
                  18,
                  weight: FontWeight.w700,
                  color: Colors.white,
                  letterSpacing: -0.2,
                ),
              ),
              Text(
                'BUILDING MANAGEMENT SUITE',
                overflow: TextOverflow.ellipsis,
                style: LoginTypography.body(
                  10,
                  weight: FontWeight.w600,
                  color: LoginPalette.tealBright.withValues(alpha: 0.85),
                  letterSpacing: 1.1,
                ),
              ),
            ],
          ),
        ),
      ],
    );
  }

  Widget _buildGlassFeatureStrip() {
    const items = [
      (Icons.shield_outlined, 'Secure', 'Role & Firebase TLS'),
      (Icons.hub_outlined, 'Scalable', 'Multi-tenant hierarchy'),
      (Icons.bolt_outlined, 'Connected', 'Live telemetry sync'),
    ];

    return ClipRRect(
      borderRadius: BorderRadius.circular(16),
      child: BackdropFilter(
        filter: ImageFilter.blur(sigmaX: 10, sigmaY: 10),
        child: Container(
          padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 14),
          decoration: BoxDecoration(
            color: Colors.white.withValues(alpha: 0.05),
            borderRadius: BorderRadius.circular(16),
            border: Border.all(
              color: LoginPalette.tealBright.withValues(alpha: 0.20),
            ),
          ),
          child: Row(
            children: [
              for (var i = 0; i < items.length; i++) ...[
                if (i > 0)
                  Container(
                    width: 1,
                    height: 30,
                    margin: const EdgeInsets.symmetric(horizontal: 10),
                    color: Colors.white.withValues(alpha: 0.12),
                  ),
                Expanded(
                  child: Row(
                    children: [
                      Container(
                        padding: const EdgeInsets.all(7),
                        decoration: BoxDecoration(
                          color:
                              LoginPalette.tealBright.withValues(alpha: 0.12),
                          borderRadius: BorderRadius.circular(9),
                        ),
                        child: Icon(
                          items[i].$1,
                          size: 16,
                          color: LoginPalette.tealBright,
                        ),
                      ),
                      const SizedBox(width: 9),
                      Flexible(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            Text(
                              items[i].$2,
                              overflow: TextOverflow.ellipsis,
                              style: LoginTypography.body(
                                12.5,
                                weight: FontWeight.w600,
                                color: Colors.white,
                              ),
                            ),
                            Text(
                              items[i].$3,
                              overflow: TextOverflow.ellipsis,
                              style: LoginTypography.body(
                                10.5,
                                color: LoginPalette.slateLight,
                              ),
                            ),
                          ],
                        ),
                      ),
                    ],
                  ),
                ),
              ],
            ],
          ),
        ),
      ),
    );
  }

  Widget _buildFooter() {
    return Row(
      mainAxisAlignment: MainAxisAlignment.spaceBetween,
      children: [
        Flexible(
          child: Text(
            'Powered by SAARK Exploration Pvt. Ltd.',
            overflow: TextOverflow.ellipsis,
            style: LoginTypography.body(
              12,
              color: LoginPalette.slateLight.withValues(alpha: 0.75),
            ),
          ),
        ),
        const SizedBox(width: 12),
        Container(
          padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
          decoration: BoxDecoration(
            color: Colors.white.withValues(alpha: 0.05),
            borderRadius: BorderRadius.circular(999),
            border: Border.all(color: Colors.white.withValues(alpha: 0.1)),
          ),
          child: Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              Container(
                width: 6,
                height: 6,
                decoration: const BoxDecoration(
                  color: Color(0xFF34D399),
                  shape: BoxShape.circle,
                ),
              ),
              const SizedBox(width: 6),
              Text(
                'v3 Platform',
                style: LoginTypography.body(
                  11,
                  weight: FontWeight.w500,
                  color: LoginPalette.slateLight,
                ),
              ),
            ],
          ),
        ),
      ],
    );
  }
}

class _SubtleGridPainter extends CustomPainter {
  @override
  void paint(Canvas canvas, Size size) {
    final gridPaint = Paint()
      ..color = Colors.white.withValues(alpha: 0.035)
      ..strokeWidth = 1;

    const step = 42.0;
    for (double x = 0; x < size.width; x += step) {
      canvas.drawLine(Offset(x, 0), Offset(x, size.height), gridPaint);
    }
    for (double y = 0; y < size.height; y += step) {
      canvas.drawLine(Offset(0, y), Offset(size.width, y), gridPaint);
    }
  }

  @override
  bool shouldRepaint(covariant CustomPainter oldDelegate) => false;
}

class _ArchitecturalSkylinePainter extends CustomPainter {
  @override
  void paint(Canvas canvas, Size size) {
    final w = size.width;
    final h = size.height;

    final basePaint = Paint()
      ..color = LoginPalette.tealBright.withValues(alpha: 0.35)
      ..strokeWidth = 1.2;
    canvas.drawLine(Offset(0, h - 1), Offset(w, h - 1), basePaint);

    final fillPaint = Paint()
      ..shader = LinearGradient(
        begin: Alignment.topCenter,
        end: Alignment.bottomCenter,
        colors: [
          LoginPalette.tealAccent.withValues(alpha: 0.16),
          LoginPalette.navyDark.withValues(alpha: 0.02),
        ],
      ).createShader(Rect.fromLTWH(0, 0, w, h));

    final strokePaint = Paint()
      ..color = LoginPalette.tealBright.withValues(alpha: 0.55)
      ..style = PaintingStyle.stroke
      ..strokeWidth = 1.4;

    final windowPaint = Paint()
      ..color = LoginPalette.tealBright.withValues(alpha: 0.22)
      ..strokeWidth = 1.0;

    final buildings = [
      Rect.fromLTWH(w * 0.04, h * 0.42, w * 0.17, h * 0.58 - 1),
      Rect.fromLTWH(w * 0.24, h * 0.22, w * 0.20, h * 0.78 - 1),
      Rect.fromLTWH(w * 0.47, h * 0.10, w * 0.23, h * 0.90 - 1),
      Rect.fromLTWH(w * 0.73, h * 0.30, w * 0.20, h * 0.70 - 1),
    ];

    for (final b in buildings) {
      final rrect = RRect.fromRectAndCorners(
        b,
        topLeft: const Radius.circular(5),
        topRight: const Radius.circular(5),
      );
      canvas.drawRRect(rrect, fillPaint);
      canvas.drawRRect(rrect, strokePaint);

      // Architectural floor slats
      final floors = (b.height / 18).floor();
      for (int f = 1; f < floors; f++) {
        final y = b.top + f * 18.0;
        canvas.drawLine(
          Offset(b.left + 8, y),
          Offset(b.right - 8, y),
          windowPaint,
        );
      }
    }

    // Telemetry mesh nodes above towers
    final nodes = [
      Offset(buildings[0].center.dx, buildings[0].top - 16),
      Offset(buildings[1].center.dx, buildings[1].top - 16),
      Offset(buildings[2].center.dx, buildings[2].top - 14),
      Offset(buildings[3].center.dx, buildings[3].top - 16),
    ];

    final linkPaint = Paint()
      ..color = LoginPalette.tealBright.withValues(alpha: 0.50)
      ..strokeWidth = 1.3;

    final dropPaint = Paint()
      ..color = LoginPalette.tealBright.withValues(alpha: 0.30)
      ..strokeWidth = 1.0;

    for (int i = 0; i < nodes.length; i++) {
      canvas.drawLine(
        nodes[i],
        Offset(nodes[i].dx, buildings[i].top),
        dropPaint,
      );
      if (i < nodes.length - 1) {
        canvas.drawLine(nodes[i], nodes[i + 1], linkPaint);
      }
    }

    final glowPaint = Paint()
      ..color = LoginPalette.tealBright.withValues(alpha: 0.24)
      ..maskFilter = const MaskFilter.blur(BlurStyle.normal, 7);

    final nodeCorePaint = Paint()
      ..color = LoginPalette.tealBright
      ..style = PaintingStyle.fill;

    final nodeInnerPaint = Paint()
      ..color = LoginPalette.navyDark
      ..style = PaintingStyle.fill;

    for (int i = 0; i < nodes.length; i++) {
      final radius = i == 2 ? 5.5 : 4.2;
      canvas.drawCircle(nodes[i], radius * 2.2, glowPaint);
      canvas.drawCircle(nodes[i], radius, nodeCorePaint);
      canvas.drawCircle(nodes[i], radius * 0.42, nodeInnerPaint);
    }
  }

  @override
  bool shouldRepaint(covariant CustomPainter oldDelegate) => false;
}
