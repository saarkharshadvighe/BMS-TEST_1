import { BadRequestException, ForbiddenException } from '@nestjs/common';

export interface RegisterSafetyResult {
  allowed: boolean;
  reason?: string;
  code?: 'INVALID_REGISTER' | 'INVALID_VALUE' | 'ACCESS_DENIED';
}

/**
 * Registers that are strictly blocked from writes even if marked 'rw' in customRegisterBank
 * (unverified relay/motor commands pending hardware verification).
 */
export function isHardBlockedRegister(address: number): boolean {
  if (!Number.isInteger(address) || address < 0 || address >= 1000) {
    return true;
  }
  if (address >= 151 && address <= 228 && (address - 151) % 10 === 6) {
    return true; // RELAY_ON_OFF_CMD_1..8 (includes 157)
  }
  if (address >= 375 && address <= 377) {
    return true; // DO_MOTOR_OFF / ON / DELAY
  }
  return false;
}

/**
 * Explicit verified writable register allowlist (B-FOLLOWUP-04 / Section 15).
 * Only Tank 1..8 settings registers (251..327, offsets 0..6) are hardware-verified writable.
 * Register 157 (RELAY_ON_OFF_CMD_1) and all unverified relay/motor/comm registers stay blocked
 * unless explicitly added to device.customRegisterBank (access='rw') by SUPER_ADMIN and not hard-blocked.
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
  dataType: 'uint16' | 'int16' = 'uint16',
): { ok: true; address: number; value: number } | { ok: false; code: 'INVALID_REGISTER' | 'INVALID_VALUE'; reason: string } {
  if (!Number.isInteger(address) || address < 0 || address >= 1000) {
    return {
      ok: false,
      code: 'INVALID_REGISTER',
      reason: 'Register address must be an integer between 0 and 999',
    };
  }

  const num = Number(rawValue);
  if (dataType === 'int16') {
    if (!Number.isFinite(num) || !Number.isInteger(num) || num < -32768 || num > 32767) {
      return {
        ok: false,
        code: 'INVALID_VALUE',
        reason: 'Signed int16 register value must be an integer between -32768 and 32767',
      };
    }
  } else if (!Number.isFinite(num) || !Number.isInteger(num) || num < 0 || num > 65535) {
    return {
      ok: false,
      code: 'INVALID_VALUE',
      reason: 'Register value must be an integer between 0 and 65535',
    };
  }

  const wireValue = num < 0 ? (num & 0xffff) : num;

  if (isHardBlockedRegister(address)) {
    return {
      ok: false,
      code: 'INVALID_REGISTER',
      reason: `Register ${address} is read-only or unverified pending hardware confirmation`,
    };
  }

  const verifiedStd = isVerifiedWritableRegister(address);
  const customWritable = customAccess === 'rw';
  if (customAccess === 'ro' || (!verifiedStd && !customWritable)) {
    return {
      ok: false,
      code: 'INVALID_REGISTER',
      reason: `Register ${address} is read-only or unverified pending hardware confirmation`,
    };
  }

  if (verifiedStd) {
    // Domain-specific range validation for verified Tank 1..8 settings (251..327, offset 0..6)
    const offset = (address - 251) % 10;
    if (offset === 0 && (wireValue < 1 || wireValue > 2000)) {
      return {
        ok: false,
        code: 'INVALID_VALUE',
        reason: `Tank height register ${address} must be between 1 and 2000 cm`,
      };
    }
    if ((offset === 1 || offset === 2) && (wireValue < 0 || wireValue > 2000)) {
      return {
        ok: false,
        code: 'INVALID_VALUE',
        reason: `Threshold register ${address} must be between 0 and 2000`,
      };
    }
    if (offset === 3 && (wireValue < 0 || wireValue > 500)) {
      return {
        ok: false,
        code: 'INVALID_VALUE',
        reason: `Sensor-to-tank height register ${address} must be between 0 and 500 cm`,
      };
    }
    if (offset === 4 && (wireValue < 0 || wireValue > 2)) {
      return {
        ok: false,
        code: 'INVALID_VALUE',
        reason: `Relay control mode register ${address} must be 0, 1, or 2`,
      };
    }
    if (offset === 5 && (wireValue < 0 || wireValue > 3)) {
      return {
        ok: false,
        code: 'INVALID_VALUE',
        reason: `Sensor type register ${address} must be between 0 and 3`,
      };
    }
    if (offset === 6 && (wireValue < 1 || wireValue > 2000)) {
      return {
        ok: false,
        code: 'INVALID_VALUE',
        reason: `Sensor max limit register ${address} must be between 1 and 2000 cm`,
      };
    }
  }

  return { ok: true, address, value: wireValue };
}

export function assertRegisterWriteSafety(
  address: number,
  rawValue: unknown,
  customAccess?: 'ro' | 'rw',
  dataType: 'uint16' | 'int16' = 'uint16',
): number {
  const res = validateRegisterWriteSafety(address, rawValue, customAccess, dataType);
  if (res.ok === false) {
    if (res.code === 'INVALID_VALUE') {
      throw new BadRequestException(res.reason);
    }
    throw new ForbiddenException(res.reason);
  }
  return res.value;
}
