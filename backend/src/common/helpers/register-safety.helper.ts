import { BadRequestException, ForbiddenException } from '@nestjs/common';

export interface RegisterSafetyResult {
  allowed: boolean;
  reason?: string;
  code?: 'INVALID_REGISTER' | 'INVALID_VALUE' | 'ACCESS_DENIED';
}

/**
 * Explicit verified writable register allowlist (B-FOLLOWUP-04 / Section 15).
 * Only Tank 1..8 settings registers (251..327, offsets 0..6) are hardware-verified writable.
 * Register 157 (RELAY_ON_OFF_CMD_1) and all unverified relay/motor/comm registers stay blocked.
 * Custom register definitions (customRegisterBank access='rw') CANNOT bypass this allowlist.
 */
export function isVerifiedWritableRegister(address: number): boolean {
  if (!Number.isInteger(address) || address < 0 || address >= 1000) {
    return false;
  }
  return address >= 251 && address <= 327 && (address - 251) % 10 <= 6;
}

export function validateRegisterWriteSafety(
  address: number,
  rawValue: unknown,
  customAccess?: 'ro' | 'rw',
): { ok: true; address: number; value: number } | { ok: false; code: 'INVALID_REGISTER' | 'INVALID_VALUE'; reason: string } {
  if (!Number.isInteger(address) || address < 0 || address >= 1000) {
    return {
      ok: false,
      code: 'INVALID_REGISTER',
      reason: 'Register address must be an integer between 0 and 999',
    };
  }

  const num = Number(rawValue);
  if (!Number.isFinite(num) || !Number.isInteger(num) || num < 0 || num > 65535) {
    return {
      ok: false,
      code: 'INVALID_VALUE',
      reason: 'Register value must be an integer between 0 and 65535',
    };
  }

  if (customAccess === 'ro' || !isVerifiedWritableRegister(address)) {
    return {
      ok: false,
      code: 'INVALID_REGISTER',
      reason: `Register ${address} is read-only or unverified pending hardware confirmation`,
    };
  }

  // Domain-specific range validation for verified Tank 1..8 settings (251..327, offset 0..6)
  const offset = (address - 251) % 10;
  if (offset === 0 && (num < 1 || num > 2000)) {
    return {
      ok: false,
      code: 'INVALID_VALUE',
      reason: `Tank height register ${address} must be between 1 and 2000 cm`,
    };
  }
  if ((offset === 1 || offset === 2) && (num < 0 || num > 2000)) {
    return {
      ok: false,
      code: 'INVALID_VALUE',
      reason: `Threshold register ${address} must be between 0 and 2000`,
    };
  }
  if (offset === 3 && (num < 0 || num > 500)) {
    return {
      ok: false,
      code: 'INVALID_VALUE',
      reason: `Sensor-to-tank height register ${address} must be between 0 and 500 cm`,
    };
  }
  if (offset === 4 && (num < 0 || num > 2)) {
    return {
      ok: false,
      code: 'INVALID_VALUE',
      reason: `Relay control mode register ${address} must be 0, 1, or 2`,
    };
  }
  if (offset === 5 && (num < 0 || num > 3)) {
    return {
      ok: false,
      code: 'INVALID_VALUE',
      reason: `Sensor type register ${address} must be between 0 and 3`,
    };
  }
  if (offset === 6 && (num < 1 || num > 2000)) {
    return {
      ok: false,
      code: 'INVALID_VALUE',
      reason: `Sensor max limit register ${address} must be between 1 and 2000 cm`,
    };
  }

  return { ok: true, address, value: num };
}

export function assertRegisterWriteSafety(
  address: number,
  rawValue: unknown,
  customAccess?: 'ro' | 'rw',
): number {
  const res = validateRegisterWriteSafety(address, rawValue, customAccess);
  if (res.ok === false) {
    if (res.code === 'INVALID_VALUE') {
      throw new BadRequestException(res.reason);
    }
    throw new ForbiddenException(res.reason);
  }
  return res.value;
}
