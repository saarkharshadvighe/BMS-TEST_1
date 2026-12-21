import 'package:flutter/material.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'dart:convert';
import 'package:http/http.dart' show ClientException;
import '../core/api_client.dart';

class WorkspaceSelectionRequired implements Exception {
  final List<dynamic> assignments;
  WorkspaceSelectionRequired(this.assignments);

  @override
  String toString() => 'Choose an authorised workspace';
}

class AuthProvider extends ChangeNotifier {
  final ApiClient api;
  Map<String, dynamic>? _user;
  Map<String, dynamic>? _workspace;
  String? get activePortal => _workspace?['portal']?.toString();
  Map<String, dynamic>? get workspace => _workspace;
  void setActivePortal(String? portal) {
    if (portal == null) _workspace = null;
  }
  String? _token;
  bool _loading = false;

  AuthProvider(this.api);

  Map<String, dynamic>? get user => _user;
  String? get token => _token;
  bool get isAuthenticated => _token != null && _user != null;
  bool get isLoading => _loading;

  /// True while the account still uses a temporary password set by an
  /// administrator (Society Head / directly added resident). The backend
  /// refuses every other call until it is changed.
  bool get mustChangePassword => _user?['mustChangePassword'] == true;

  /// Residents (viewer-only accounts) follow the 8-character rule; every
  /// administrator account follows the 12-character rule.
  int get passwordMinLength =>
      assignments.isNotEmpty && assignments.every((a) => a['role'] == 'viewer') ? 8 : 12;

  List<dynamic> get assignments => (_user?['assignments'] as List<dynamic>?) ?? [];

  String get primaryRole {
    if (assignments.isEmpty) return 'viewer';
    return assignments.first['role']?.toString() ?? 'viewer';
  }

  bool get isSuperAdmin =>
      activePortal == 'platform_admin' &&
      _workspace?['role'] == 'super_admin' &&
      assignments.any((a) =>
          a['id'] == _workspace?['assignmentId'] &&
          a['role'] == 'super_admin');

  /// The Distributor onboards and oversees: it reads its whole network but
  /// does not build below its own Organisations and Builders (no sub-business,
  /// society, tower, flat, Head or resident changes; the backend returns 403).
  /// Keyed on the active workspace role, never on the portal.
  bool get isDistributorOversight => workspace?['role'] == 'distributor_admin';

  Future<void> tryRestoreSession() async {
    final prefs = await SharedPreferences.getInstance();
    final savedToken = prefs.getString('saark_token');
    if (savedToken == null) return;
    api.setToken(savedToken);
    try {
      final me = await api.get('/auth/me');
      final rawWorkspace = prefs.getString('saark_workspace');
      final restored = rawWorkspace == null
          ? null
          : Map<String, dynamic>.from(jsonDecode(rawWorkspace) as Map);
      final serverWorkspace = me['workspace'] is Map
          ? Map<String, dynamic>.from(me['workspace'] as Map)
          : null;
      final assignments = (me['assignments'] as List<dynamic>?) ?? [];
      final assignmentId = restored?['assignmentId'];
      final valid = restored != null &&
          serverWorkspace != null &&
          assignmentId != null &&
          assignmentId == serverWorkspace['assignmentId'] &&
          restored['portal'] == serverWorkspace['portal'] &&
          assignments.any((a) => a['id'] == assignmentId && _portalRoleMatches(
              serverWorkspace['portal']?.toString(), a['role']?.toString()));
      if (!valid) {
        api.setToken(null);
        await prefs.remove('saark_token');
        await prefs.remove('saark_workspace');
        return;
      }
      _token = savedToken;
      _user = Map<String, dynamic>.from(me);
      _workspace = serverWorkspace;
      notifyListeners();
    } catch (_) {
      api.setToken(null);
      await prefs.remove('saark_token');
      await prefs.remove('saark_workspace');
    }
  }

  bool _portalRoleMatches(String? portal, String? role) {
    switch (portal) {
      case 'platform_admin': return role == 'super_admin';
      case 'distributor': return role == 'distributor_admin';
      case 'organisation': return role == 'organisation_admin';
      case 'builder': return role == 'builder_admin' || role == 'subbuilder_admin';
      case 'society_head': return role == 'society_admin';
      case 'residential': return role == 'viewer';
      case 'staff': return role == 'staff' || role == 'technician';
      default: return false;
    }
  }

  Future<void> login(String usernameOrEmail, String password,
      {required String portal, String? assignmentId}) async {
    _loading = true;
    _workspace = null;
    notifyListeners();
    try {
      final res = await api.post('/auth/login', {
        'usernameOrEmail': usernameOrEmail,
        'password': password,
        'portal': portal,
        if (assignmentId != null) 'assignmentId': assignmentId,
      });
      _token = res['accessToken'];
      _user = Map<String, dynamic>.from(res['user']);
      if (res['mustChangePassword'] == true) _user!['mustChangePassword'] = true;
      _workspace = Map<String, dynamic>.from(res['user']['workspace'] as Map);
      api.setToken(_token);
      final prefs = await SharedPreferences.getInstance();
      await prefs.setString('saark_token', _token!);
      await prefs.setString('saark_workspace', jsonEncode(_workspace));
    } catch (e) {
      _token = null;
      _user = null;
      _workspace = null;
      api.setToken(null);
      final prefs = await SharedPreferences.getInstance();
      await prefs.remove('saark_token');
      await prefs.remove('saark_workspace');
      if (e is ClientException) {
        throw ApiException(0, 'Cannot reach the sign-in server. Check your connection and try again.');
      }
      if (e is ApiException &&
          e.statusCode == 409 &&
          e.details is Map &&
          e.details['eligibleAssignments'] is List) {
        throw WorkspaceSelectionRequired(e.details['eligibleAssignments'] as List);
      }
      rethrow;
    } finally {
      _loading = false;
      notifyListeners();
    }
  }

  /// Replaces the temporary password; clears [mustChangePassword] on success.
  Future<void> changePassword(String currentPassword, String newPassword) async {
    await api.post('/auth/change-password', {
      'currentPassword': currentPassword,
      'newPassword': newPassword,
    });
    if (_user != null) {
      _user = {..._user!, 'mustChangePassword': false};
    }
    notifyListeners();
  }

  Future<void> logout() async {
    _token = null;
    _user = null;
    _workspace = null;
    api.setToken(null);
    final prefs = await SharedPreferences.getInstance();
    await prefs.remove('saark_token');
    await prefs.remove('saark_workspace');
    notifyListeners();
  }
}
