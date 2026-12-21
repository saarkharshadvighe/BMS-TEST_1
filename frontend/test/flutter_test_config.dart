import 'dart:async';

import 'package:saark_bms_frontend/core/config/environment_config.dart';

/// Runs before every test file: tests never read frontend/.env, they get a
/// fixed development configuration instead.
Future<void> testExecutable(FutureOr<void> Function() testMain) async {
  EnvironmentConfig.debugOverride(EnvironmentConfig.fromMap(const {
    'IS_PRODUCTION': 'false',
    'BASE_URL_PROD': 'https://api.example.test',
    'BASE_URL_DEV': 'http://localhost:3000',
  }));
  await testMain();
}
