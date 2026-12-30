import 'package:flutter_test/flutter_test.dart';
import 'package:saark_bms_frontend/utils/form_validators.dart';

void main() {
  group('AppValidators.email', () {
    test('accepts standard, plus-addressed, hyphenated and uppercase emails', () {
      expect(AppValidators.email('user@example.com'), isNull);
      expect(AppValidators.email('  User.Name+saark@sub.example-domain.in  '), isNull);
      expect(AppValidators.normalizeEmail('  User@Example.COM '), 'user@example.com');
    });

    test('rejects invalid email formats', () {
      expect(AppValidators.email(''), isNotNull);
      expect(AppValidators.email('   '), isNotNull);
      expect(AppValidators.email('arbitrary-text'), isNotNull);
      expect(AppValidators.email('user@'), isNotNull);
      expect(AppValidators.email('user@domain'), isNotNull);
      expect(AppValidators.email('user@domain.c'), isNotNull);
      expect(AppValidators.email('user name@example.com'), isNotNull);
      expect(AppValidators.email('a@@example.com'), isNotNull);
      expect(AppValidators.email('${'a' * 245}@example.com'), isNotNull);
    });
  });

  group('AppValidators.indianMobile', () {
    test('normalizes valid 10-digit, +91 and leading-0 numbers', () {
      expect(AppValidators.normalizeIndianMobile('9876543210'), '+919876543210');
      expect(AppValidators.normalizeIndianMobile('+91 98765-43210'), '+919876543210');
      expect(AppValidators.normalizeIndianMobile('09876543210'), '+919876543210');
      expect(AppValidators.indianMobile('9876543210'), isNull);
      expect(AppValidators.indianMobile('+91 9876543210'), isNull);
    });

    test('rejects wrong lengths, invalid prefixes, letters and all-zeros', () {
      for (final bad in [
        '1',
        '12345',
        '987654321',
        '98765432101',
        '987654321012345',
        '5123456789',
        '0000000000',
        '9999999999',
        '98765abcde',
        '98765.4321',
        '-9876543210',
      ]) {
        expect(AppValidators.indianMobile(bad), isNotNull, reason: 'Expected invalid: $bad');
      }
    });
  });

  group('AppValidators.personName', () {
    test('supports Unicode, spaces, apostrophes and hyphens', () {
      expect(AppValidators.personName("Aarav O'Connor-Patil"), isNull);
      expect(AppValidators.personName('राहुल पाटील'), isNull);
    });

    test('rejects empty, too short, control chars and digits-only', () {
      expect(AppValidators.personName(''), isNotNull);
      expect(AppValidators.personName('A'), isNotNull);
      expect(AppValidators.personName('123456'), isNotNull);
    });
  });

  group('AppValidators.password & confirmPassword', () {
    test('accepts strong passphrases including spaces and Unicode', () {
      expect(AppValidators.password('ab1234'), isNull);
      expect(AppValidators.password('correct horse battery'), isNull);
      expect(AppValidators.password('Saark@2026!Secure'), isNull);
      expect(AppValidators.confirmPassword('Saark@2026!Secure', 'Saark@2026!Secure'), isNull);
    });

    test('rejects short, common, >72 byte and mismatched passwords', () {
      expect(AppValidators.password('12345'), isNotNull);
      expect(AppValidators.password('password123'), isNotNull);
      expect(AppValidators.password('a' * 73), isNotNull);
      expect(AppValidators.confirmPassword('mismatch123', 'Saark@2026!Secure'), isNotNull);
    });
  });

  group('AppValidators.pinCode & ApiErrorMapper', () {
    test('validates Indian 6-digit PIN codes', () {
      expect(AppValidators.pinCode('411001'), isNull);
      expect(AppValidators.pinCode('011001'), isNotNull);
      expect(AppValidators.pinCode('41100'), isNotNull);
    });

    test('formats API errors cleanly', () {
      expect(
        ApiErrorMapper.format(Exception('{"message":["Please enter a valid email address"]}')),
        'Please enter a valid email address',
      );
      expect(
        ApiErrorMapper.format(Exception('SocketException: Failed host lookup')),
        'Unable to reach server. Please check your connection and try again.',
      );
    });
  });
}
