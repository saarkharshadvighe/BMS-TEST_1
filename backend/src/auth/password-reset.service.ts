import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, Repository } from 'typeorm';
import * as bcrypt from 'bcryptjs';
import * as crypto from 'crypto';
import { User } from '../users/entities/user.entity';
import { UserRoleAssignment } from '../users/entities/user-role-assignment.entity';
import { PasswordResetCode } from './entities/password-reset-code.entity';
import { MailService } from '../mail/mail.service';
import { FirebaseService } from './firebase.service';
import { AuditLogsService } from '../audit-logs/audit-logs.service';
import { RoleName } from '../common/enums/role.enum';
import { RESIDENT_PASSWORD_MESSAGE, RESIDENT_PASSWORD_RULE } from '../residential/dto/resident.dto';

export const RESET_CODE_TTL_MS = 15 * 60 * 1000;
export const RESET_MAX_ATTEMPTS = 5;
const ADMIN_PASSWORD_MIN = 12;

/**
 * Forgot password with an emailed 6-digit code (same approach as resident email
 * verification). Codes are stored hashed, expire after 15 minutes, allow 5 attempts
 * and are single use. Responses never reveal whether an email address has an account.
 */
@Injectable()
export class PasswordResetService {
  private readonly logger = new Logger(PasswordResetService.name);

  constructor(
    @InjectRepository(User) private readonly users: Repository<User>,
    @InjectRepository(PasswordResetCode) private readonly codes: Repository<PasswordResetCode>,
    @InjectRepository(UserRoleAssignment) private readonly assignments: Repository<UserRoleAssignment>,
    private readonly mail: MailService,
    private readonly firebase: FirebaseService,
    private readonly audit: AuditLogsService,
  ) {}

  static hash(code: string) {
    return crypto.createHash('sha256').update(String(code).trim()).digest('hex');
  }

  async requestReset(email: string) {
    const generic = {
      message: 'If an account exists for this email, a reset code has been sent. It expires in 15 minutes.',
    };
    const normalized = (email ?? '').trim().toLowerCase();
    if (!normalized) return generic;
    const user = await this.users.findOne({ where: { email: normalized, deletedAt: IsNull() } });
    if (!user || !user.isEnabled) return generic;

    // Only the newest code is valid.
    const open = await this.codes.find({ where: { userId: user.id, usedAt: IsNull(), deletedAt: IsNull() } });
    for (const c of open) {
      c.usedAt = new Date();
      await this.codes.save(c);
    }
    const code = crypto.randomInt(100000, 1000000).toString();
    await this.codes.save(
      this.codes.create({
        userId: user.id,
        codeHash: PasswordResetService.hash(code),
        expiresAt: new Date(Date.now() + RESET_CODE_TTL_MS),
        attempts: 0,
        usedAt: null,
        createdBy: 'password-reset',
      }),
    );
    const result = await this.mail.sendPasswordResetCode({ to: user.email, code });
    await this.safeAudit(user, 'PASSWORD_RESET_REQUESTED', { emailDelivery: result.sent ? 'sent' : 'failed' });
    return generic;
  }

  async resetPassword(email: string, code: string, newPassword: string) {
    const invalid = new BadRequestException('The reset code is invalid or has expired');
    const normalized = (email ?? '').trim().toLowerCase();
    const user = normalized
      ? await this.users.findOne({ where: { email: normalized, deletedAt: IsNull() } })
      : null;
    if (!user || !user.isEnabled) throw invalid;

    const entry = await this.codes.findOne({
      where: { userId: user.id, usedAt: IsNull(), deletedAt: IsNull() },
      order: { createdAt: 'DESC' },
    });
    if (!entry || new Date(entry.expiresAt).getTime() < Date.now() || entry.attempts >= RESET_MAX_ATTEMPTS) {
      throw invalid;
    }
    const given = Buffer.from(PasswordResetService.hash(code));
    const expected = Buffer.from(entry.codeHash);
    if (given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) {
      entry.attempts += 1;
      if (entry.attempts >= RESET_MAX_ATTEMPTS) entry.usedAt = new Date();
      await this.codes.save(entry);
      throw invalid;
    }

    await this.assertPasswordPolicy(user.id, newPassword);

    // Consume the code first so it can never be reused, even if a later step fails.
    entry.usedAt = new Date();
    await this.codes.save(entry);
    user.passwordHash = await bcrypt.hash(newPassword, 10);
    await this.users.save(user);
    if (user.firebaseUid) {
      try {
        await this.firebase.updatePassword(user.firebaseUid, newPassword);
      } catch (err: any) {
        // The backend password is already changed; email login falls back to it.
        this.logger.warn(`Firebase password update failed: ${err?.code || 'unknown'}`);
      }
    }
    await this.safeAudit(user, 'PASSWORD_RESET_COMPLETED', {});
    return { reset: true, message: 'Your password has been changed. You can now sign in.' };
  }

  /** Residents: 8+ characters with a letter and a number. Administrators: 12+ characters. */
  private async assertPasswordPolicy(userId: string, password: string) {
    const roles = await this.assignments.find({ where: { userId, deletedAt: IsNull() } });
    const isAdmin = roles.some((r) => r.role !== RoleName.VIEWER);
    if (isAdmin) {
      if (typeof password !== 'string' || password.length < ADMIN_PASSWORD_MIN || password.length > 128) {
        throw new BadRequestException(`Password must be ${ADMIN_PASSWORD_MIN}–128 characters`);
      }
      return;
    }
    if (typeof password !== 'string' || !RESIDENT_PASSWORD_RULE.test(password)) {
      throw new BadRequestException(RESIDENT_PASSWORD_MESSAGE);
    }
  }

  private async safeAudit(user: User, actionType: string, values: Record<string, unknown>) {
    try {
      await this.audit.log({
        userId: user.id,
        userName: user.username,
        actionType,
        entityType: 'user',
        entityId: user.id,
        updatedValues: values,
      } as any);
    } catch {
      // Audit failures must not block a password reset.
    }
  }
}
