const CONTROL_CHARS_RE = /[\u0000-\u001F\u007F]/;
const EMAIL_RE =
  /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)+$/;
const INDIAN_MOBILE_10_RE = /^[6-9]\d{9}$/;
const PIN_CODE_RE = /^[1-9]\d{5}$/;

const COMMON_PASSWORDS = new Set([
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
]);

export function normalizeEmail(raw: string): string {
  return raw.trim().toLowerCase();
}

export function isValidEmail(raw: string): boolean {
  if (typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 254) return false;
  if (CONTROL_CHARS_RE.test(trimmed) || /\s/.test(trimmed)) return false;
  const parts = trimmed.split('@');
  if (parts.length !== 2) return false;
  const [local, domain] = parts;
  if (!local || local.length > 64 || !domain || domain.length > 253) return false;
  if (local.startsWith('.') || local.endsWith('.') || local.includes('..')) return false;
  if (domain.includes('..')) return false;
  const tld = domain.split('.').pop() || '';
  if (tld.length < 2) return false;
  return EMAIL_RE.test(trimmed);
}

/**
 * Normalizes an Indian mobile number to canonical "+91XXXXXXXXXX" format.
 * Returns null if invalid (wrong length, non-digit, invalid prefix, all zeros, etc.).
 */
export function normalizeIndianMobile(raw: string): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.startsWith('-') || CONTROL_CHARS_RE.test(trimmed)) return null;
  if (/[a-zA-Z]/.test(trimmed) || trimmed.includes('.')) return null;

  // Allow only digits, spaces, hyphens, parentheses, and a single leading '+'
  if (!/^\+?[\d\s\-()]+$/.test(trimmed)) return null;
  const digits = trimmed.replace(/\D/g, '');

  let national = digits;
  if (digits.length === 12 && digits.startsWith('91')) {
    national = digits.slice(2);
  } else if (digits.length === 11 && digits.startsWith('0')) {
    national = digits.slice(1);
  }

  if (national.length !== 10) return null;
  if (/^(\d)\1{9}$/.test(national)) return null; // reject all-same digits e.g. 0000000000
  if (!INDIAN_MOBILE_10_RE.test(national)) return null;

  return `+91${national}`;
}

export function validatePersonName(raw: string, label = 'Full name'): string {
  if (typeof raw !== 'string') {
    throw new Error(`${label} is required`);
  }
  const trimmed = raw.trim().replace(/\s+/g, ' ');
  if (trimmed.length < 2) {
    throw new Error(`${label} must be at least 2 characters`);
  }
  if (trimmed.length > 100) {
    throw new Error(`${label} must not exceed 100 characters`);
  }
  if (CONTROL_CHARS_RE.test(trimmed)) {
    throw new Error(`${label} contains invalid control characters`);
  }
  if (/^\d+$/.test(trimmed)) {
    throw new Error(`${label} cannot consist only of numbers`);
  }
  return trimmed;
}

export function normalizeUsername(raw: string): string {
  if (typeof raw !== 'string') {
    throw new Error('Username is required');
  }
  const trimmed = raw.trim();
  if (trimmed.length < 3 || trimmed.length > 50) {
    throw new Error('Username must be between 3 and 50 characters');
  }
  if (CONTROL_CHARS_RE.test(trimmed) || /\s/.test(trimmed)) {
    throw new Error('Username cannot contain spaces or control characters');
  }
  return trimmed.toLowerCase();
}

/**
 * Modern password policy:
 * - Minimum 10 characters, supports spaces and Unicode passphrases
 * - Maximum 72 UTF-8 bytes (respects bcrypt's 72-byte limit without silent truncation)
 * - Rejects common/compromised passwords
 */
export function validatePasswordPolicy(raw: string): { valid: boolean; reason?: string } {
  if (typeof raw !== 'string' || raw.length === 0) {
    return { valid: false, reason: 'Password is required' };
  }
  if (CONTROL_CHARS_RE.test(raw)) {
    return { valid: false, reason: 'Password contains invalid control characters' };
  }
  if (raw.trim().length < 10) {
    return { valid: false, reason: 'Password must be at least 10 characters' };
  }
  if (Buffer.byteLength(raw, 'utf8') > 72) {
    return { valid: false, reason: 'Password must not exceed 72 bytes' };
  }
  const normalized = raw.trim().toLowerCase();
  if (COMMON_PASSWORDS.has(normalized)) {
    return { valid: false, reason: 'This password is too common. Choose a stronger passphrase' };
  }
  return { valid: true };
}

export function isValidIndianPinCode(raw: string): boolean {
  if (typeof raw !== 'string') return false;
  return PIN_CODE_RE.test(raw.trim());
}
