import { BadRequestException } from '@nestjs/common';
import * as crypto from 'crypto';

/** Existing rules: administrator accounts 12+ characters (invitation activation), residents 8+ (self-registration). */
export const ADMIN_PASSWORD_MIN = 12;
export const RESIDENT_PASSWORD_MIN = 8;

export function assertPasswordPolicy(password: unknown, min: number): asserts password is string {
  if (typeof password !== 'string' || password.length < min) {
    throw new BadRequestException(`Password must be at least ${min} characters`);
  }
  if (password.length > 128) throw new BadRequestException('Password must be at most 128 characters');
}

/** A random temporary password (14 characters, mixed case, digits and a symbol). Never logged. */
export function generateTemporaryPassword(length = 14): string {
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const lower = 'abcdefghijkmnpqrstuvwxyz';
  const digits = '23456789';
  const symbols = '!@#$%*?';
  const all = upper + lower + digits + symbols;
  const pick = (set: string) => set[crypto.randomInt(set.length)];
  const chars = [pick(upper), pick(lower), pick(digits), pick(symbols)];
  while (chars.length < length) chars.push(pick(all));
  for (let i = chars.length - 1; i > 0; i -= 1) {
    const j = crypto.randomInt(i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join('');
}
