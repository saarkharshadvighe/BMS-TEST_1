import 'dart:convert';
import 'package:http/http.dart' as http;
import 'package:saark_bms_frontend/core/config/environment_config.dart';

class ApiException implements Exception {
  final int statusCode;
  final String message;
  final dynamic details;
  ApiException(this.statusCode, this.message, [this.details]);

  @override
  String toString() => message;
}

class ApiClient {
  String? _token;

  void setToken(String? token) {
    _token = token;
  }

  Map<String, String> get _headers => {
        'Content-Type': 'application/json',
        if (_token != null) 'Authorization': 'Bearer $_token',
      };

  Future<dynamic> get(String path) async {
    final res = await http.get(
      Uri.parse('${EnvironmentConfig.selectedBaseUrl}$path'),
      headers: _headers,
    );
    return _handleResponse(res);
  }

  Future<dynamic> post(String path, Map<String, dynamic> body) async {
    final res = await http.post(
      Uri.parse('${EnvironmentConfig.selectedBaseUrl}$path'),
      headers: _headers,
      body: jsonEncode(body),
    );
    return _handleResponse(res);
  }

  Future<dynamic> patch(String path, Map<String, dynamic> body) async {
    final res = await http.patch(
      Uri.parse('${EnvironmentConfig.selectedBaseUrl}$path'),
      headers: _headers,
      body: jsonEncode(body),
    );
    return _handleResponse(res);
  }

  Future<dynamic> delete(String path, [Map<String, dynamic>? body]) async {
    final res = await http.delete(
      Uri.parse('${EnvironmentConfig.selectedBaseUrl}$path'),
      headers: _headers,
      body: body == null ? null : jsonEncode(body),
    );
    return _handleResponse(res);
  }

  dynamic _handleResponse(http.Response res) {
    dynamic decoded;
    try {
      decoded = res.body.isNotEmpty ? jsonDecode(res.body) : null;
    } on FormatException {
      if (res.statusCode >= 200 && res.statusCode < 300) rethrow;
      decoded = null;
    }
    if (res.statusCode >= 200 && res.statusCode < 300) {
      return decoded;
    }
    final raw = decoded is Map ? decoded['message'] : null;
    // Validation errors arrive as a list of messages.
    final msg = raw is List && raw.isNotEmpty
        ? raw.join('. ')
        : (raw != null && raw.toString().isNotEmpty
            ? raw.toString()
            : 'Request failed (${res.statusCode})');
    throw ApiException(res.statusCode, msg, decoded);
  }
}
