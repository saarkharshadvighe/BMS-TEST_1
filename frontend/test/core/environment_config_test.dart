import 'dart:io';

import 'package:flutter_dotenv/flutter_dotenv.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:saark_bms_frontend/core/config/environment_config.dart';
import 'package:saark_bms_frontend/core/realtime/realtime_service.dart';

/// Frontend .env selection (2026-12-21).
void main() {
  const prod = 'https://newbmsapi.saarkerp.cloud';
  const dev = 'http://localhost:3000';
  Map<String, String> env(String flag, {String p = prod, String d = dev}) =>
      {'IS_PRODUCTION': flag, 'BASE_URL_PROD': p, 'BASE_URL_DEV': d};

  late EnvironmentConfig? saved;
  setUp(() => saved = EnvironmentConfig.current);
  tearDown(() => EnvironmentConfig.debugOverride(saved));

  test('IS_PRODUCTION=false selects BASE_URL_DEV', () {
    final c = EnvironmentConfig.fromMap(env('false'));
    expect(c.isProduction, isFalse);
    expect(c.baseUrl, dev);
  });

  test('IS_PRODUCTION=true selects BASE_URL_PROD; flag is case-insensitive and trailing slashes are dropped', () {
    final c = EnvironmentConfig.fromMap(env(' TRUE ', p: '$prod/'));
    expect(c.isProduction, isTrue);
    expect(c.baseUrl, prod);
  });

  test('invalid or missing values give a clear error', () {
    expect(() => EnvironmentConfig.fromMap(env('yes')), throwsA(isA<EnvironmentConfigError>()));
    expect(() => EnvironmentConfig.fromMap(const {}), throwsA(isA<EnvironmentConfigError>()));
    expect(() => EnvironmentConfig.fromMap(env('false', d: '')), throwsA(isA<EnvironmentConfigError>()));
    expect(() => EnvironmentConfig.fromMap(env('true', p: '  ')), throwsA(isA<EnvironmentConfigError>()));
    expect(() => EnvironmentConfig.fromMap(env('false', d: 'localhost:3000')), throwsA(isA<EnvironmentConfigError>()));
    // An empty unused URL is fine.
    expect(EnvironmentConfig.fromMap(env('false', p: '')).baseUrl, dev);
  });

  test('production never points to localhost, a LAN address or plain http', () {
    for (final bad in ['https://localhost:3000', 'https://192.168.1.16:3000', 'https://10.0.0.5', 'https://127.0.0.1', 'http://newbmsapi.saarkerp.cloud']) {
      expect(() => EnvironmentConfig.fromMap(env('true', p: bad)), throwsA(isA<EnvironmentConfigError>()), reason: bad);
    }
    // A LAN address is allowed for development.
    expect(EnvironmentConfig.fromMap(env('false', d: 'http://192.168.1.16:3000')).baseUrl, 'http://192.168.1.16:3000');
  });

  test('WebSocket URL follows the selected environment', () {
    EnvironmentConfig.debugOverride(EnvironmentConfig.fromMap(env('false')));
    expect(RealtimeService.buildWebSocketUrl(), 'ws://localhost:3000/realtime');
    EnvironmentConfig.debugOverride(EnvironmentConfig.fromMap(env('true')));
    expect(RealtimeService.buildWebSocketUrl(), 'wss://newbmsapi.saarkerp.cloud/realtime');
  });

  test('frontend/.env.example and frontend/.env parse', () {
    for (final name in ['.env.example', '.env']) {
      final file = File(name);
      if (!file.existsSync()) continue; // .env is git-ignored
      dotenv.loadFromString(envString: file.readAsStringSync());
      final c = EnvironmentConfig.fromMap(dotenv.env);
      expect(c.baseUrlProd, prod, reason: name);
      expect(Uri.parse(c.baseUrl).hasScheme, isTrue, reason: name);
    }
  });
}
