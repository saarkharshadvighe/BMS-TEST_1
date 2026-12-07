import 'package:flutter/material.dart';
import 'package:shared_preferences/shared_preferences.dart';
import '../core/api_client.dart';

class AuthProvider extends ChangeNotifier {
  final ApiClient api;
  Map<String, dynamic>? _user;
  String? _token;
  bool _loading = false;

  AuthProvider(this.api);

  Map<String, dynamic>? get user => _user;
  String? get token => _token;
  bool get isAuthenticated => _token != null && _user != null;
  bool get isLoading => _loading;

  List<dynamic> get assignments => (_user?['assignments'] as List<dynamic>?) ?? [];

  String get primaryRole {
    if (assignments.isEmpty) return 'viewer';
    return assignments.first['role']?.toString() ?? 'viewer';
  }

  bool get isSuperAdmin =>
      assignments.any((a) => a['role'] == 'super_admin');

  bool get isSocietyHead =>
      assignments.any((a) => a['role'] == 'society_head');

  bool get isSocietyManager => assignments.any(
      (a) => a['role'] == 'society_head' || a['role'] == 'society_admin');

  bool get isStaff => assignments.any((a) => a['role'] == 'staff');

  String? get assignedSocietyId {
    for (final a in assignments) {
      if (a is Map && a['societyId'] != null) {
        return a['societyId'].toString();
      }
    }
    return null;
  }

  String? get assignedTowerId {
    for (final a in assignments) {
      if (a is Map && a['towerId'] != null) {
        return a['towerId'].toString();
      }
    }
    return null;
  }

  bool get isTowerViewer =>
      !isSuperAdmin && primaryRole == 'viewer' && assignedTowerId != null;

  Future<void> tryRestoreSession() async {
    final prefs = await SharedPreferences.getInstance();
    final savedToken = prefs.getString('saark_token');
    if (savedToken == null) return;
    api.setToken(savedToken);
    try {
      final me = await api.get('/auth/me');
      _token = savedToken;
      _user = Map<String, dynamic>.from(me);
      notifyListeners();
    } catch (_) {
      api.setToken(null);
      await prefs.remove('saark_token');
    }
  }

  Future<void> login(String usernameOrEmail, String password) async {
    _loading = true;
    notifyListeners();
    try {
      final res = await api.post('/auth/login', {
        'usernameOrEmail': usernameOrEmail,
        'password': password,
      });
      _token = res['accessToken'];
      _user = Map<String, dynamic>.from(res['user']);
      api.setToken(_token);
      final prefs = await SharedPreferences.getInstance();
      await prefs.setString('saark_token', _token!);
    } finally {
      _loading = false;
      notifyListeners();
    }
  }

  Future<void> logout() async {
    _token = null;
    _user = null;
    api.setToken(null);
    final prefs = await SharedPreferences.getInstance();
    await prefs.remove('saark_token');
    notifyListeners();
  }
}
