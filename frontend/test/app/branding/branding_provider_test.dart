import 'dart:async';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:saark_bms_frontend/core/network/api_client.dart';
import 'package:saark_bms_frontend/features/auth/state/auth_provider.dart';
import 'package:saark_bms_frontend/app/branding/branding_provider.dart';

class FakeApi extends ApiClient {
  String current = 'a';
  final pending = <String, Completer<dynamic>>{};
  @override
  Future<dynamic> post(String path, Map<String, dynamic> body) async {
    final id = current;
    return {'accessToken': id, 'user': {'assignments': [{'id': id, 'role': 'distributor_admin'}], 'workspace': {'portal': 'distributor', 'assignmentId': id}}};
  }
  @override
  Future<dynamic> get(String path) async {
    if (path == '/auth/me') {
      return {'assignments': [{'id': current, 'role': 'distributor_admin'}], 'workspace': {'portal': 'distributor', 'assignmentId': current}};
    }
    return pending.putIfAbsent(current, () => Completer<dynamic>()).future;
  }
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  test('switching workspace and logout clear branding and ignore late responses', () async {
    SharedPreferences.setMockInitialValues({});
    final api = FakeApi();
    final auth = AuthProvider(api);
    final brand = BrandingProvider();
    await auth.login('u', 'p', portal: 'distributor');
    brand.bind(auth);
    await Future<void>.delayed(Duration.zero);
    api.current = 'b';
    await auth.login('u', 'p', portal: 'distributor');
    brand.bind(auth);
    expect(brand.ready, false);
    await Future<void>.delayed(Duration.zero);
    api.pending['b']!.complete({'companyName':'B', 'bmsDisplayName':'B BMS', 'distributorId':'b'});
    await Future<void>.delayed(Duration.zero);
    expect(brand.displayName, 'B BMS');
    api.pending['a']!.complete({'companyName':'A', 'bmsDisplayName':'A BMS', 'distributorId':'a'});
    await Future<void>.delayed(Duration.zero);
    expect(brand.displayName, 'B BMS');
    await auth.logout();
    brand.bind(auth);
    expect(brand.ready, false);
    expect(brand.displayName, isEmpty);
  });

  test('restored and subsequent logins reload workspace branding', () async {
    SharedPreferences.setMockInitialValues({});
    final api = FakeApi();
    final auth = AuthProvider(api);
    await auth.login('u', 'p', portal: 'distributor');
    final first = BrandingProvider()..bind(auth);
    await Future<void>.delayed(Duration.zero);
    api.pending['a']!.complete({'companyName':'A', 'bmsDisplayName':'Custom', 'distributorId':'a'});
    await Future<void>.delayed(Duration.zero);
    expect(first.displayName, 'Custom');
    final restoredAuth = AuthProvider(api);
    await restoredAuth.tryRestoreSession();
    final restored = BrandingProvider()..bind(restoredAuth);
    await Future<void>.delayed(Duration.zero);
    await Future<void>.delayed(Duration.zero);
    expect(restored.displayName, 'Custom');
    await restoredAuth.logout();
    restored.bind(restoredAuth);
    await restoredAuth.login('u', 'p', portal: 'distributor');
    restored.bind(restoredAuth);
    await Future<void>.delayed(Duration.zero);
    await Future<void>.delayed(Duration.zero);
    expect(restored.displayName, 'Custom');
  });
}
