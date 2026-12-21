import 'package:flutter_dotenv/flutter_dotenv.dart';

/// Raised when `frontend/.env` is missing or holds an unusable value.
class EnvironmentConfigError extends Error {
  EnvironmentConfigError(this.message);
  final String message;

  @override
  String toString() => 'Environment configuration error: $message';
}

/// The one place the frontend learns which backend to call.
///
/// Values come from `frontend/.env` (bundled as an asset, so it is public in
/// web builds: only URLs and other non-secret settings belong there):
///
///   IS_PRODUCTION=false
///   BASE_URL_PROD=https://newbmsapi.saarkerp.cloud
///   BASE_URL_DEV=http://localhost:3000
///
/// `IS_PRODUCTION=true` selects BASE_URL_PROD, `false` selects BASE_URL_DEV.
/// Call [load] before any API or WebSocket client is used.
class EnvironmentConfig {
  EnvironmentConfig._({
    required this.isProduction,
    required this.baseUrlProd,
    required this.baseUrlDev,
  });

  final bool isProduction;
  final String baseUrlProd;
  final String baseUrlDev;

  /// The backend URL every request uses, without a trailing slash.
  String get baseUrl => isProduction ? baseUrlProd : baseUrlDev;

  static EnvironmentConfig? _current;

  static EnvironmentConfig get current {
    final c = _current;
    if (c == null) {
      throw EnvironmentConfigError(
        'EnvironmentConfig.load() must run before any backend request is made.',
      );
    }
    return c;
  }

  static bool get isLoaded => _current != null;
  static bool get isProductionMode => current.isProduction;
  static String get selectedBaseUrl => current.baseUrl;

  /// Reads `.env` from the app assets and validates it.
  static Future<EnvironmentConfig> load({String fileName = '.env'}) async {
    try {
      await dotenv.load(fileName: fileName);
    } catch (e) {
      throw EnvironmentConfigError(
        'Could not read "$fileName". Copy frontend/.env.example to frontend/.env and set the values. ($e)',
      );
    }
    return _current = fromMap(dotenv.env);
  }

  /// Validates raw values. Used by [load] and by tests.
  static EnvironmentConfig fromMap(Map<String, String> env) {
    final rawFlag = (env['IS_PRODUCTION'] ?? '').trim().toLowerCase();
    if (rawFlag != 'true' && rawFlag != 'false') {
      throw EnvironmentConfigError(
        'IS_PRODUCTION must be "true" or "false" (found "${env['IS_PRODUCTION'] ?? ''}").',
      );
    }
    final isProduction = rawFlag == 'true';
    final prod = _clean(env['BASE_URL_PROD']);
    final dev = _clean(env['BASE_URL_DEV']);
    final key = isProduction ? 'BASE_URL_PROD' : 'BASE_URL_DEV';
    final selected = isProduction ? prod : dev;

    if (selected.isEmpty) {
      throw EnvironmentConfigError('$key is empty but IS_PRODUCTION=$rawFlag selects it.');
    }
    final uri = Uri.tryParse(selected);
    if (uri == null || !(uri.scheme == 'http' || uri.scheme == 'https') || uri.host.isEmpty) {
      throw EnvironmentConfigError('$key must be a full http(s) URL such as https://api.example.com (found "$selected").');
    }
    if (isProduction) {
      if (uri.scheme != 'https') {
        throw EnvironmentConfigError('BASE_URL_PROD must use https.');
      }
      if (isLocalOrPrivateHost(uri.host)) {
        throw EnvironmentConfigError(
          'BASE_URL_PROD points to a local or private address (${uri.host}); production must use the public API.',
        );
      }
    }
    return EnvironmentConfig._(isProduction: isProduction, baseUrlProd: prod, baseUrlDev: dev);
  }

  /// Sets the configuration directly (tests only).
  static void debugOverride(EnvironmentConfig? config) => _current = config;

  /// localhost, loopback and RFC 1918 / link-local IPv4 addresses.
  static bool isLocalOrPrivateHost(String host) {
    final h = host.toLowerCase();
    if (h == 'localhost' || h.endsWith('.localhost') || h == '::1' || h == '[::1]' || h == '0.0.0.0') return true;
    final p = h.split('.').map(int.tryParse).toList();
    if (p.length != 4 || p.any((n) => n == null)) return false;
    final a = p[0]!, b = p[1]!;
    return a == 127 || a == 10 || (a == 172 && b >= 16 && b <= 31) || (a == 192 && b == 168) || (a == 169 && b == 254);
  }

  static String _clean(String? v) {
    var s = (v ?? '').trim();
    while (s.endsWith('/')) {
      s = s.substring(0, s.length - 1);
    }
    return s;
  }
}
