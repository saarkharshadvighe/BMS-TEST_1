import 'package:flutter/material.dart';
import 'package:saark_bms_frontend/features/auth/state/auth_provider.dart';

/// Branding belongs to the verified active workspace, never to a user account.
class BrandingProvider extends ChangeNotifier {
  AuthProvider? _auth;
  String? _key;
  int _generation = 0;
  Map<String, dynamic>? _data;
  bool _loading = false;
  bool _error = false;

  bool get loading => _loading;
  bool get hasError => _error;
  bool get ready => _data != null;
  String get companyName => _data?['companyName']?.toString() ?? '';
  String get displayName => _data?['bmsDisplayName']?.toString() ?? '';
  String? get distributorId => _data?['distributorId']?.toString();
  String? get logoUrl => _data?['logoUrl']?.toString();
  String? get primaryHex => _data?['primaryColor']?.toString();
  Color? get primaryColor {
    final s = primaryHex;
    if (s == null || !RegExp(r'^#[0-9a-fA-F]{6}$').hasMatch(s)) return null;
    return Color(0xff000000 | int.parse(s.substring(1), radix: 16));
  }

  void bind(AuthProvider auth) {
    _auth = auth;
    final next = auth.isAuthenticated && auth.workspace != null
        ? '${auth.token}:${auth.workspace!['assignmentId']}:${auth.activePortal}'
        : null;
    if (next == _key) return;
    _key = next;
    _generation++;
    _data = null;
    _error = false;
    _loading = next != null;
    if (next != null) Future.microtask(() => _load(_generation));
  }

  Future<void> refresh() async {
    if (_key == null) return;
    _generation++;
    _loading = true;
    _error = false;
    notifyListeners();
    await _load(_generation);
  }

  Future<void> _load(int generation) async {
    try {
      final value = await _auth!.api.get('/distributors/workspace/branding');
      if (generation != _generation || _key == null) return;
      _data = Map<String, dynamic>.from(value as Map);
      _error = false;
    } catch (_) {
      if (generation != _generation || _key == null) return;
      _data = null;
      _error = true;
    }
    _loading = false;
    notifyListeners();
  }
}
