import 'package:flutter/material.dart';
import 'package:google_fonts/google_fonts.dart';

/// Approved resident (SAARK Living) design tokens.
class RColors {
  RColors._();
  static const pageBg = Color(0xFFF2F4F3);
  static const ink = Color(0xFF0F1F1C);
  static const muted = Color(0xFF5B6B67);
  static const card = Colors.white;
  static const teal = Color(0xFF0F766E);

  static const iotDark = Color(0xFF0B1B2B);
  static const darkCard = Color(0xFF13293D);
  static const darkBorder = Color(0xFF2A4A63);
  static const darkMuted = Color(0xFF9FB3BF);
  static const live = Color(0xFF34D399);
  static const liveSoft = Color(0xFF6EE7B7);
  static const flow = Color(0xFF5EEAD4);
  static const waterHome = Color(0xFF1F78BE);
  static const waterDetail = Color(0xFF1D6FAF);
  static const amber = Color(0xFFB45309);
  /// Amber for text on the dark IoT surfaces (#B45309 is below 4.5:1 there).
  static const amberOnDark = Color(0xFFFBBF24);
  static const alert = Color(0xFFC2410C);
  static const green = Color(0xFF15803D);
}

class RSpace {
  RSpace._();
  static const side = 20.0;
  static const gap = 16.0;
  static const cardRadius = 20.0;
  static const heroRadius = 26.0;
  static const touch = 44.0;
}

/// Inter via google_fonts. Widget tests switch this off (no network there).
class RType {
  RType._();
  static bool useGoogleFonts = true;

  static TextStyle style(double size, FontWeight weight, Color color, {double? height}) {
    final base = TextStyle(fontSize: size, fontWeight: weight, color: color, height: height);
    return useGoogleFonts ? GoogleFonts.inter(textStyle: base) : base.copyWith(fontFamily: 'Inter');
  }
}

/// The brand accent: the distributor's colour when branding provides one.
Color residentAccent(Color? brandPrimary) {
  // Preserve the brand hue; darken only when white labels or tinted tabs
  // would fall below the required contrast.
  var color = brandPrimary ?? RColors.teal;
  while (true) {
    final tint = Color.alphaBlend(color.withValues(alpha: 0.12), Colors.white);
    if ((tint.computeLuminance() + 0.05) / (color.computeLuminance() + 0.05) >= 4.5) return color;
    color = Color.alphaBlend(const Color(0x10000000), color);
  }
}

/// True when the platform asks for reduced motion.
bool reduceMotion(BuildContext context) => MediaQuery.maybeOf(context)?.disableAnimations ?? false;

String formatClock(DateTime t) {
  final h = t.hour % 12 == 0 ? 12 : t.hour % 12;
  final suffix = t.hour < 12 ? 'AM' : 'PM';
  return t.minute == 0 ? '$h $suffix' : '$h:${t.minute.toString().padLeft(2, '0')} $suffix';
}

String formatLitres(int litres) {
  final s = litres.toString();
  final out = StringBuffer();
  for (var i = 0; i < s.length; i++) {
    if (i > 0 && (s.length - i) % 3 == 0) out.write(',');
    out.write(s[i]);
  }
  return out.toString();
}

String formatPercent(double value) => value.round().toString();
