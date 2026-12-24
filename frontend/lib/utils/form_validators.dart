import 'dart:convert';

import 'package:flutter/services.dart';

class AppValidators {
  static final RegExp _controlCharsRe = RegExp(r'[\u0000-\u001F\u007F]');
  static final RegExp _emailRe = RegExp(
    r"^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)+$",
  );
  static final RegExp _indianMobile10Re = RegExp(r'^[6-9]\d{9}$');
  static final RegExp _pinCodeRe = RegExp(r'^[1-9]\d{5}$');

  static const Set<String> _commonPasswords = {
    'password',
    'password1',
    'password12',
    'password123',
    'password@123',
    '12345678',
    '123456789',
    '1234567890',
    '123456789012',
    'qwerty123',
    'qwerty1234',
    'qwertyuiop',
    'admin123',
    'admin1234',
    'admin@123',
    'admin@1234',
    'saark@123',
    'saark@1234',
    'saark12345',
    'welcome123',
    'letmein123',
    'iloveyou123',
    'abc1234567',
    '0000000000',
    '1111111111',
  };

  static List<TextInputFormatter> get indianMobileInputFormatters => [
        FilteringTextInputFormatter.allow(RegExp(r'[\d+\s\-()]')),
        LengthLimitingTextInputFormatter(18),
      ];

  static String normalizeEmail(String raw) => raw.trim().toLowerCase();

  static String? email(String? value, {bool required = true}) {
    final trimmed = (value ?? '').trim();
    if (trimmed.isEmpty) {
      return required ? 'Email address is required' : null;
    }
    if (trimmed.length > 254) {
      return 'Email address must not exceed 254 characters';
    }
    if (_controlCharsRe.hasMatch(trimmed) || RegExp(r'\s').hasMatch(trimmed)) {
      return 'Email address cannot contain spaces';
    }
    final parts = trimmed.split('@');
    if (parts.length != 2) {
      return 'Please enter a valid email address';
    }
    final local = parts[0];
    final domain = parts[1];
    if (local.isEmpty || local.length > 64 || domain.isEmpty || domain.length > 253) {
      return 'Please enter a valid email address';
    }
    if (local.startsWith('.') ||
        local.endsWith('.') ||
        local.contains('..') ||
        domain.contains('..')) {
      return 'Please enter a valid email address';
    }
    final tld = domain.split('.').last;
    if (tld.length < 2) {
      return 'Please enter a valid email domain';
    }
    if (!_emailRe.hasMatch(trimmed)) {
      return 'Please enter a valid email address';
    }
    return null;
  }

  /// Normalizes an Indian mobile number to canonical "+91XXXXXXXXXX" format.
  /// Returns null if invalid.
  static String? normalizeIndianMobile(String raw) {
    final trimmed = raw.trim();
    if (trimmed.isEmpty ||
        trimmed.startsWith('-') ||
        _controlCharsRe.hasMatch(trimmed)) {
      return null;
    }
    if (RegExp(r'[a-zA-Z]').hasMatch(trimmed) || trimmed.contains('.')) {
      return null;
    }
    if (!RegExp(r'^\+?[\d\s\-()]+$').hasMatch(trimmed)) return null;
    final digits = trimmed.replaceAll(RegExp(r'\D'), '');

    var national = digits;
    if (digits.length == 12 && digits.startsWith('91')) {
      national = digits.substring(2);
    } else if (digits.length == 11 && digits.startsWith('0')) {
      national = digits.substring(1);
    }

    if (national.length != 10) return null;
    if (RegExp(r'^(\d)\1{9}$').hasMatch(national)) return null;
    if (!_indianMobile10Re.hasMatch(national)) return null;

    return '+91$national';
  }

  static String? indianMobile(String? value, {bool required = true}) {
    final trimmed = (value ?? '').trim();
    if (trimmed.isEmpty) {
      return required ? 'Mobile number is required' : null;
    }
    if (normalizeIndianMobile(trimmed) == null) {
      return 'Enter a valid 10-digit Indian mobile number';
    }
    return null;
  }

  static String? personName(
    String? value, {
    String label = 'Full name',
    bool required = true,
  }) {
    final trimmed = (value ?? '').trim().replaceAll(RegExp(r'\s+'), ' ');
    if (trimmed.isEmpty) {
      return required ? '$label is required' : null;
    }
    if (trimmed.length < 2) {
      return '$label must be at least 2 characters';
    }
    if (trimmed.length > 100) {
      return '$label must not exceed 100 characters';
    }
    if (_controlCharsRe.hasMatch(trimmed)) {
      return '$label contains invalid characters';
    }
    if (RegExp(r'^\d+$').hasMatch(trimmed)) {
      return '$label cannot consist only of numbers';
    }
    return null;
  }

  static String? username(String? value, {bool required = true}) {
    final trimmed = (value ?? '').trim();
    if (trimmed.isEmpty) {
      return required ? 'Username is required' : null;
    }
    if (trimmed.length < 3 || trimmed.length > 50) {
      return 'Username must be between 3 and 50 characters';
    }
    if (_controlCharsRe.hasMatch(trimmed) || RegExp(r'\s').hasMatch(trimmed)) {
      return 'Username cannot contain spaces';
    }
    return null;
  }

  static String? loginIdentifier(String? value) {
    final trimmed = (value ?? '').trim();
    if (trimmed.isEmpty) {
      return 'Username or email is required';
    }
    if (trimmed.length > 254) {
      return 'Username or email is too long';
    }
    if (_controlCharsRe.hasMatch(trimmed) || RegExp(r'\s').hasMatch(trimmed)) {
      return 'Username or email cannot contain spaces';
    }
    return null;
  }

  static String? password(String? value, {bool required = true}) {
    final raw = value ?? '';
    if (raw.isEmpty) {
      return required ? 'Password is required' : null;
    }
    if (_controlCharsRe.hasMatch(raw)) {
      return 'Password contains invalid characters';
    }
    if (raw.trim().length < 10) {
      return 'Password must be at least 10 characters';
    }
    if (utf8.encode(raw).length > 72) {
      return 'Password must not exceed 72 bytes';
    }
    if (_commonPasswords.contains(raw.trim().toLowerCase())) {
      return 'This password is too common. Choose a stronger passphrase';
    }
    return null;
  }

  static String? confirmPassword(String? value, String password) {
    final raw = value ?? '';
    if (raw.isEmpty) {
      return 'Please confirm your password';
    }
    if (raw != password) {
      return 'Passwords do not match';
    }
    return null;
  }

  static String? pinCode(String? value, {bool required = false}) {
    final trimmed = (value ?? '').trim();
    if (trimmed.isEmpty) {
      return required ? 'PIN code is required' : null;
    }
    if (!_pinCodeRe.hasMatch(trimmed)) {
      return 'Enter a valid 6-digit Indian PIN code';
    }
    return null;
  }

  static String? requiredText(
    String? value,
    String label, {
    int minLength = 1,
    int maxLength = 250,
  }) {
    final trimmed = (value ?? '').trim();
    if (trimmed.isEmpty) {
      return '$label is required';
    }
    if (trimmed.length < minLength) {
      return '$label must be at least $minLength characters';
    }
    if (trimmed.length > maxLength) {
      return '$label must not exceed $maxLength characters';
    }
    return null;
  }
}

class ApiErrorMapper {
  static String format(Object error) {
    var msg = error.toString().trim();
    if (msg.startsWith('Exception: ')) {
      msg = msg.substring('Exception: '.length).trim();
    }
    if (msg.startsWith('ApiException')) {
      final idx = msg.indexOf(':');
      if (idx != -1 && idx + 1 < msg.length) {
        msg = msg.substring(idx + 1).trim();
      }
    }
    if (msg.startsWith('{') && msg.endsWith('}')) {
      try {
        final decoded = jsonDecode(msg);
        if (decoded is Map<String, dynamic>) {
          final m = decoded['message'];
          if (m is List && m.isNotEmpty) {
            return m.first.toString();
          }
          if (m is String && m.trim().isNotEmpty) {
            return m.trim();
          }
        }
      } catch (_) {}
    }
    final lower = msg.toLowerCase();
    if (lower.contains('socketexception') ||
        lower.contains('failed host lookup') ||
        lower.contains('connection refused')) {
      return 'Unable to reach server. Please check your connection and try again.';
    }
    if (lower.contains('too many')) {
      return msg;
    }
    if (msg.isEmpty) {
      return 'Something went wrong. Please try again.';
    }
    return msg;
  }
}
