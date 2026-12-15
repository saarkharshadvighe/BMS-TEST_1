import 'package:firebase_auth/firebase_auth.dart';
import 'package:flutter/material.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'dart:convert';
import '../core/api_client.dart';
import '../services/realtime_service.dart';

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
      case 'society_head': return role == 'society_admin';
      case 'residential': return role == 'viewer';
      default: return false;
    }
  }

  Future<void> login(String usernameOrEmail, String password,
      {required String portal, String? assignmentId}) async {
    _loading = true;
    _workspace = null;
    notifyListeners();
    try {
      Map<String, dynamic> res;
      final trimmed = usernameOrEmail.trim();
      if (trimmed.contains('@')) {
        final cred = await FirebaseAuth.instance.signInWithEmailAndPassword(
          email: trimmed,
          password: password,
        );
        final idToken = await cred.user?.getIdToken();
        if (idToken == null) {
          throw Exception('Unable to obtain Firebase token');
        }
        res = await api.post('/auth/firebase-login', {
          'idToken': idToken,
          'portal': portal,
          if (assignmentId != null) 'assignmentId': assignmentId,
        });
      } else {
        res = await api.post('/auth/login', {
          'usernameOrEmail': trimmed,
          'password': password,
          'portal': portal,
          if (assignmentId != null) 'assignmentId': assignmentId,
        });
      }
      _token = res['accessToken'];
      _user = Map<String, dynamic>.from(res['user']);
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

  Future<void> logout() async {
    RealtimeService.instance.disconnect();
    try {
      await FirebaseAuth.instance.signOut();
    } catch (_) {}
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
