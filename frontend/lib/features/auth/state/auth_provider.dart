import 'package:firebase_auth/firebase_auth.dart';
import 'package:firebase_core/firebase_core.dart' show Firebase;
import 'package:flutter/foundation.dart' show kIsWeb;
import 'package:flutter/material.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'dart:convert';
import 'package:http/http.dart' show ClientException;
import 'package:saark_bms_frontend/core/network/api_client.dart';
import 'package:saark_bms_frontend/core/realtime/realtime_service.dart';

class WorkspaceSelectionRequired implements Exception {
  final List<dynamic> assignments;
  WorkspaceSelectionRequired(this.assignments);

  @override
  String toString() => 'Choose an authorised workspace';
}

class GoogleOnboardingRequired implements Exception {
  final String idToken;
  final String email;
  final String displayName;
  final String status;
  final String selectedCategory;
  final List<Map<String, dynamic>> eligibleWorkspaces;
  final List<Map<String, dynamic>> pendingMemberships;
  final List<Map<String, dynamic>> pendingInvitations;

  GoogleOnboardingRequired({
    required this.idToken,
    required this.email,
    required this.displayName,
    required this.status,
    required this.selectedCategory,
    required this.eligibleWorkspaces,
    required this.pendingMemberships,
    required this.pendingInvitations,
  });

  factory GoogleOnboardingRequired.fromResolution(
    Map<String, dynamic> res, {
    required String idToken,
    required String selectedCategory,
  }) {
    List<Map<String, dynamic>> toList(dynamic raw) {
      if (raw is! List) return const [];
      return raw
          .whereType<Map>()
          .map((e) => Map<String, dynamic>.from(e))
          .toList();
    }

    return GoogleOnboardingRequired(
      idToken: idToken,
      email: (res['email'] ?? '').toString(),
      displayName: (res['displayName'] ?? res['email'] ?? '').toString(),
      status: (res['status'] ?? 'unregistered').toString(),
      selectedCategory: selectedCategory,
      eligibleWorkspaces: toList(res['eligibleWorkspaces']),
      pendingMemberships: toList(res['pendingMemberships']),
      pendingInvitations: toList(res['pendingInvitations']),
    );
  }

  @override
  String toString() => status == 'unregistered'
      ? 'No BMS workspace is linked to $email yet.'
      : 'Choose a workspace or review your pending account status.';
}

class AuthProvider extends ChangeNotifier {
  /// Firebase email sign-in failures that mean "this account is not a Firebase
  /// email/password account": the login then checks the backend password instead.
  /// Network, rate-limit and disabled-account errors are not in this list.
  static const Set<String> _passwordLoginFallbackCodes = {
    'operation-not-allowed',
    'user-not-found',
    'invalid-credential',
    'wrong-password',
    'invalid-login-credentials',
    'configuration-not-found',
  };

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

  Future<void> _completeSessionLogin(Map<String, dynamic> res) async {
    _token = res['accessToken'];
    _user = Map<String, dynamic>.from(res['user']);
    if (res['mustChangePassword'] == true) _user!['mustChangePassword'] = true;
    _workspace = Map<String, dynamic>.from(res['user']['workspace'] as Map);
    api.setToken(_token);
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString('saark_token', _token!);
    await prefs.setString('saark_workspace', jsonEncode(_workspace));
  }

  Future<Never> _handleLoginFailure(Object e) async {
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
    throw e;
  }

  Future<String> _obtainFreshIdToken({
    User? user,
    String? fallback,
    bool forceRefresh = false,
  }) async {
    User? current = user;
    if (current == null) {
      try {
        current = FirebaseAuth.instance.currentUser;
      } catch (_) {}
    }
    if (current != null) {
      final token = await current.getIdToken(forceRefresh);
      if (token != null && token.isNotEmpty) return token;
    }
    if (fallback != null && fallback.isNotEmpty) return fallback;
    throw Exception('Unable to obtain Firebase token');
  }

  Future<T> _withFreshFirebaseToken<T>({
    User? user,
    String? fallback,
    bool forceRefreshFirst = true,
    required Future<T> Function(String idToken) action,
  }) async {
    var token = await _obtainFreshIdToken(
      user: user,
      fallback: fallback,
      forceRefresh: forceRefreshFirst,
    );
    try {
      return await action(token);
    } on ApiException catch (e) {
      final msg = e.message.toLowerCase();
      if (e.statusCode == 401 && msg.contains('expir')) {
        token = await _obtainFreshIdToken(
          user: user,
          fallback: fallback,
          forceRefresh: true,
        );
        return await action(token);
      }
      rethrow;
    }
  }

  Future<void> login(String usernameOrEmail, String password,
      {required String portal, String? assignmentId}) async {
    return _performLogin(
      usernameOrEmail,
      password,
      portal: portal,
      assignmentId: assignmentId,
    );
  }

  Future<void> loginWithCategory(
    String usernameOrEmail,
    String password, {
    required String portal,
    required String category,
    String? assignmentId,
  }) async {
    return _performLogin(
      usernameOrEmail,
      password,
      portal: portal,
      category: category,
      assignmentId: assignmentId,
    );
  }

  Future<void> _performLogin(
    String usernameOrEmail,
    String password, {
    required String portal,
    String? category,
    String? assignmentId,
  }) async {
    _loading = true;
    _workspace = null;
    notifyListeners();
    try {
      Map<String, dynamic> res;
      final trimmed = usernameOrEmail.trim();
      UserCredential? cred;
      // Without an initialised Firebase app (no Firebase config, or tests), sign in
      // through the backend directly instead of failing with core/no-app.
      if (trimmed.contains('@') && Firebase.apps.isNotEmpty) {
        try {
          cred = await FirebaseAuth.instance.signInWithEmailAndPassword(
            email: trimmed,
            password: password,
          );
        } on FirebaseAuthException catch (e) {
          // Accounts created while Firebase was unavailable (or with the Email/Password
          // provider disabled) exist only in the backend: verify the same password there.
          if (!_passwordLoginFallbackCodes.contains(e.code)) rethrow;
          cred = null;
        }
      }
      if (cred != null) {
        res = await _withFreshFirebaseToken(
          user: cred.user,
          forceRefreshFirst: true,
          action: (idToken) async {
            if (category != null && assignmentId == null) {
              return _resolveAndExchangeToken(
                idToken: idToken,
                category: category,
              );
            }
            final raw = await api.post('/auth/firebase-login', {
              'idToken': idToken,
              'portal': portal,
              if (assignmentId != null) 'assignmentId': assignmentId,
            });
            return Map<String, dynamic>.from(raw as Map);
          },
        );
      } else {
        final raw = await api.post('/auth/login', {
          'usernameOrEmail': trimmed,
          'password': password,
          'portal': portal,
          if (assignmentId != null) 'assignmentId': assignmentId,
        });
        res = Map<String, dynamic>.from(raw as Map);
      }
      await _completeSessionLogin(res);
    } catch (e) {
      if (e is GoogleOnboardingRequired) {
        rethrow;
      }
      await _handleLoginFailure(e);
    } finally {
      _loading = false;
      notifyListeners();
    }
  }

  Future<Map<String, dynamic>> _resolveAndExchangeToken({
    required String idToken,
    required String category,
  }) async {
    final resolution = await api.post('/auth/firebase-workspaces', {
      'idToken': idToken,
    });
    final status = resolution['status']?.toString() ?? 'unregistered';
    if (status == 'disabled') {
      throw ApiException(
        401,
        resolution['message']?.toString() ??
            'Your BMS account is disabled. Contact your administrator.',
      );
    }
    final allWorkspaces = (resolution['eligibleWorkspaces'] as List<dynamic>? ?? [])
        .whereType<Map>()
        .map((w) => Map<String, dynamic>.from(w))
        .toList();
    final matching = allWorkspaces
        .where((w) => w['category']?.toString() == category)
        .toList();

    if (matching.length == 1) {
      final ws = matching.first;
      final res = await api.post('/auth/firebase-login', {
        'idToken': idToken,
        'portal': ws['portal'],
        if (ws['assignmentId'] != null) 'assignmentId': ws['assignmentId'],
      });
      return Map<String, dynamic>.from(res as Map);
    }

    throw GoogleOnboardingRequired.fromResolution(
      Map<String, dynamic>.from(resolution),
      idToken: idToken,
      selectedCategory: category,
    );
  }

  Future<void> enterFirebaseWorkspace({
    required String idToken,
    required String portal,
    String? assignmentId,
  }) async {
    _loading = true;
    _workspace = null;
    notifyListeners();
    try {
      final res = await _withFreshFirebaseToken(
        fallback: idToken,
        forceRefreshFirst: true,
        action: (freshToken) async {
          final raw = await api.post('/auth/firebase-login', {
            'idToken': freshToken,
            'portal': portal,
            if (assignmentId != null) 'assignmentId': assignmentId,
          });
          return Map<String, dynamic>.from(raw as Map);
        },
      );
      await _completeSessionLogin(res);
    } catch (e) {
      await _handleLoginFailure(e);
    } finally {
      _loading = false;
      notifyListeners();
    }
  }

  Future<void> activateInvitationWithGoogle({
    required String idToken,
    required String token,
  }) async {
    _loading = true;
    _workspace = null;
    notifyListeners();
    try {
      final res = await _withFreshFirebaseToken(
        fallback: idToken,
        forceRefreshFirst: true,
        action: (freshToken) async {
          final activated = await api.post('/invitations/activate-firebase', {
            'idToken': freshToken,
            'token': token.trim(),
          });
          final resolution = await api.post('/auth/firebase-workspaces', {
            'idToken': freshToken,
          });
          final workspaces =
              (resolution['eligibleWorkspaces'] as List<dynamic>? ?? [])
                  .whereType<Map>()
                  .map((w) => Map<String, dynamic>.from(w))
                  .toList();
          final activatedRole = activated['role']?.toString();
          final target = workspaces.firstWhere(
            (w) => w['role']?.toString() == activatedRole,
            orElse: () =>
                workspaces.isNotEmpty ? workspaces.first : <String, dynamic>{},
          );
          if (target['portal'] == null) {
            throw Exception(
                'Account activated cleanly. Please sign in to continue.');
          }
          final loginRaw = await api.post('/auth/firebase-login', {
            'idToken': freshToken,
            'portal': target['portal'],
            if (target['assignmentId'] != null)
              'assignmentId': target['assignmentId'],
          });
          return Map<String, dynamic>.from(loginRaw as Map);
        },
      );
      await _completeSessionLogin(res);
    } catch (e) {
      if (e is ClientException) {
        throw ApiException(
            0, 'Cannot reach the server. Check your connection and try again.');
      }
      rethrow;
    } finally {
      _loading = false;
      notifyListeners();
    }
  }

  Future<Map<String, dynamic>> registerResidentWithGoogle({
    required String idToken,
    required String societyId,
    required String societyCode,
    required String towerId,
    required String flatId,
    required String residentType,
    required String fullName,
    required String mobile,
  }) async {
    return _withFreshFirebaseToken(
      fallback: idToken,
      forceRefreshFirst: true,
      action: (freshToken) async {
        final res = await api.post('/residential/google-register', {
          'idToken': freshToken,
          'societyId': societyId,
          'societyCode': societyCode,
          'towerId': towerId,
          'flatId': flatId,
          'residentType': residentType,
          'fullName': fullName.trim(),
          'mobile': mobile.trim(),
        });
        return Map<String, dynamic>.from(res as Map);
      },
    );
  }

  Future<void> cancelPendingFirebaseSession() async {
    try {
      await FirebaseAuth.instance.signOut();
    } catch (_) {}
  }

  Future<void> signInWithGoogle({
    String? category,
    String? portal,
    String? assignmentId,
  }) async {
    _loading = true;
    _workspace = null;
    notifyListeners();
    try {
      User? firebaseUser;
      if (assignmentId != null) {
        firebaseUser = FirebaseAuth.instance.currentUser;
      }
      if (firebaseUser == null) {
        final provider = GoogleAuthProvider()
          ..addScope('email')
          ..setCustomParameters({'prompt': 'select_account'});
        final cred = kIsWeb
            ? await FirebaseAuth.instance.signInWithPopup(provider)
            : await FirebaseAuth.instance.signInWithProvider(provider);
        firebaseUser = cred.user;
      }
      final res = await _withFreshFirebaseToken(
        user: firebaseUser,
        forceRefreshFirst: true,
        action: (idToken) async {
          if (portal != null) {
            final raw = await api.post('/auth/firebase-login', {
              'idToken': idToken,
              'portal': portal,
              if (assignmentId != null) 'assignmentId': assignmentId,
            });
            return Map<String, dynamic>.from(raw as Map);
          }
          return _resolveAndExchangeToken(
            idToken: idToken,
            category: category ?? 'business',
          );
        },
      );
      await _completeSessionLogin(res);
    } catch (e) {
      if (e is GoogleOnboardingRequired) {
        rethrow;
      }
      if (e is! ApiException || e.statusCode != 409) {
        try {
          await FirebaseAuth.instance.signOut();
        } catch (_) {}
      }
      await _handleLoginFailure(e);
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
