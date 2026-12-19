import 'package:flutter/material.dart';

class ThemeProvider extends ChangeNotifier {
  bool _isDark = false;
  Color _primaryColor = const Color(0xFF0F172A);
  Color _accentColor = const Color(0xFF0D9488);
  String _brandName = 'SAARK BMS';

  bool get isDark => _isDark;
  Color get primaryColor => _primaryColor;
  Color get accentColor => _accentColor;
  String get brandName => _brandName;

  void toggleTheme() {
    _isDark = !_isDark;
    notifyListeners();
  }

  void applyBranding({String? brandName, String? primaryHex, String? secondaryHex}) {
    if (brandName != null && brandName.isNotEmpty) _brandName = brandName;
    if (primaryHex != null && primaryHex.startsWith('#') && primaryHex.length == 7) {
      _primaryColor = Color(int.parse(primaryHex.substring(1), radix: 16) + 0xFF000000);
    }
    if (secondaryHex != null && secondaryHex.startsWith('#') && secondaryHex.length == 7) {
      _accentColor = Color(int.parse(secondaryHex.substring(1), radix: 16) + 0xFF000000);
    }
    notifyListeners();
  }

  ThemeData get lightTheme => ThemeData(
        useMaterial3: true,
        brightness: Brightness.light,
        colorScheme: ColorScheme.fromSeed(
          seedColor: _accentColor,
          primary: _primaryColor,
          secondary: _accentColor,
        ),
        scaffoldBackgroundColor: const Color(0xFFF8FAFC),
        cardTheme: CardThemeData(
          elevation: 0,
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(12),
            side: const BorderSide(color: Color(0xFFE2E8F0)),
          ),
          color: Colors.white,
        ),
        inputDecorationTheme: InputDecorationTheme(
          border: OutlineInputBorder(borderRadius: BorderRadius.circular(10)),
          filled: true,
          fillColor: Colors.white,
          contentPadding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
        ),
      );

  ThemeData get darkTheme => ThemeData(
        useMaterial3: true,
        brightness: Brightness.dark,
        colorScheme: ColorScheme.fromSeed(
          seedColor: _accentColor,
          brightness: Brightness.dark,
        ),
        scaffoldBackgroundColor: const Color(0xFF0B1120),
        cardTheme: CardThemeData(
          elevation: 0,
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(12),
            side: const BorderSide(color: Color(0xFF1E293B)),
          ),
          color: const Color(0xFF0F172A),
        ),
      );
}
