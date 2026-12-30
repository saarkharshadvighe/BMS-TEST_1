import {
  BadRequestException,
  ConflictException,
  Injectable,
  Optional,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, IsNull, Repository } from 'typeorm';
import * as bcrypt from 'bcryptjs';
import * as crypto from 'crypto';
import { User } from '../users/entities/user.entity';
import { AuditLogsService } from '../audit-logs/audit-logs.service';
import { ResidentMembership } from '../residential/entities/resident-membership.entity';
import { PasswordResetToken } from './entities/password-reset-token.entity';
import { RoleName } from '../common/enums/role.enum';
import { AuthUser } from '../common/decorators/current-user.decorator';
import { LoginAttemptTracker } from '../common/guards/rate-limit.guard';
import { RealtimeInvalidationBus } from '../common/helpers/realtime-invalidation.bus';
import { validatePasswordPolicy } from '../common/utils/input-validation';

export type PasswordResetDeliveryAdapter = (info: {
  email: string;
  username: string;
  resetToken: string;
  expiresAt: Date;
}) => Promise<void>;

@Injectable()
export class AuthService {
  private readonly loginTracker = new LoginAttemptTracker();
  private resetDeliveryAdapter: PasswordResetDeliveryAdapter | null = null;

  constructor(
    @InjectRepository(User)
    private readonly userRepo: Repository<User>,
    private readonly jwtService: JwtService,
    private readonly auditLogsService: AuditLogsService,
    @InjectRepository(ResidentMembership)
    private readonly membershipRepo: Repository<ResidentMembership>,
    @InjectRepository(PasswordResetToken)
    private readonly resetTokenRepo: Repository<PasswordResetToken>,
    @Optional()
    private readonly dataSource?: DataSource,
  ) {}

  setPasswordResetDeliveryAdapter(adapter: PasswordResetDeliveryAdapter | null) {
    this.resetDeliveryAdapter = adapter;
  }

  async login(
    usernameOrEmail: string,
    password: string,
    portal: string,
    assignmentId?: string,
  ) {
    const normalizedId = String(usernameOrEmail || '').trim().toLowerCase();
    if (!normalizedId || !password) {
      throw new UnauthorizedException('Invalid login credentials');
    }

    this.loginTracker.assertNotRateLimited(normalizedId);

    const qb = this.userRepo
      .createQueryBuilder('user')
      .leftJoinAndSelect('user.assignments', 'assignments')
      .where('(LOWER(TRIM(user.username)) = :ue OR LOWER(TRIM(user.email)) = :ue)', {
        ue: normalizedId,
      })
      .andWhere('user.deletedAt IS NULL');

    const candidates =
      typeof (qb as any).getMany === 'function'
        ? await qb.getMany()
        : [await qb.getOne()].filter((u): u is User => Boolean(u));

    if (candidates.length > 1) {
      throw new ConflictException(
        'Multiple accounts match this identifier. Please sign in with your unique username.',
      );
    }
    const user = candidates[0];

    if (!user || !user.isEnabled) {
      this.loginTracker.recordFailure(normalizedId);
      throw new UnauthorizedException('Invalid credentials or account disabled');
    }

    const valid = await bcrypt.compare(password, user.passwordHash);
    if (!valid) {
      this.loginTracker.recordFailure(normalizedId);
      throw new UnauthorizedException('Invalid credentials');
    }

    this.loginTracker.clearFailures(normalizedId);

    const assignments = (user.assignments || [])
      .filter((a) => a.isEnabled && !a.deletedAt)
      .map((a) => ({
        id: a.id,
        role: a.role,
        distributorId: a.distributorId,
        organisationId: a.organisationId,
        societyId: a.societyId,
        towerId: a.towerId,
        flatId: a.flatId,
      }));

    let eligible = assignments;
    if (portal === 'platform_admin') {
      eligible = assignments.filter((a) => a.role === RoleName.SUPER_ADMIN);
    } else if (portal === 'distributor') {
      eligible = assignments.filter((a) => a.role === RoleName.DISTRIBUTOR_ADMIN);
    } else if (portal === 'society_head') {
      eligible = assignments.filter((a) => a.role === RoleName.SOCIETY_ADMIN && !!a.societyId);
    } else if (portal === 'residential') {
      const approved = await this.membershipRepo.find({
        where: {
          userId: user.id,
          status: 'Approved',
          emailVerified: true,
          deletedAt: IsNull(),
        },
      });
      const approvedKeys = new Set(approved.map((m) => `${m.societyId}:${m.flatId}`));
      eligible = assignments.filter(
        (a) =>
          a.role === RoleName.VIEWER &&
          !!a.societyId &&
          !!a.flatId &&
          approvedKeys.has(`${a.societyId}:${a.flatId}`),
      );
    } else {
      throw new ConflictException('This portal is not implemented for authentication');
    }

    if (eligible.length === 0) {
      if (portal === 'residential') {
        const latest = await this.membershipRepo.findOne({
          where: { userId: user.id, deletedAt: IsNull() },
          order: { createdAt: 'DESC' },
        });
        if (latest?.status === 'Pending Verification') {
          throw new UnauthorizedException('Residential membership is pending email verification');
        }
        if (latest?.status === 'Pending Approval') {
          throw new UnauthorizedException('Residential membership is pending Society Head approval');
        }
        if (latest?.status === 'Rejected') {
          throw new UnauthorizedException('Residential membership was rejected');
        }
      }
      throw new UnauthorizedException(
        portal === 'residential'
          ? 'Residential access requires an approved membership'
          : 'This account is not authorised for the selected portal',
      );
    }
    const selected = assignmentId
      ? eligible.find((a) => a.id === assignmentId)
      : eligible.length === 1 || portal === 'residential'
        ? eligible[0]
        : undefined;
    if (!selected) {
      throw new ConflictException({
        message: 'Multiple authorised workspaces exist; choose an assignment',
        eligibleAssignments: eligible,
      });
    }

    const payload = {
      sub: user.id,
      username: user.username,
      email: user.email,
      fullName: user.fullName,
      tokenVersion: user.tokenVersion ?? 0,
      workspace: { portal, assignmentId: selected.id, ...selected },
    };

    const accessToken = this.jwtService.sign(payload);

    await this.auditLogsService.log({
      userId: user.id,
      userName: user.username,
      actionType: 'LOGIN',
      entityType: 'user',
      entityId: user.id,
      updatedValues: { username: user.username },
    });

    return {
      accessToken,
      user: {
        id: user.id,
        fullName: user.fullName,
        email: user.email,
        username: user.username,
        contactNumber: user.contactNumber,
        assignments,
        workspace: payload.workspace,
      },
    };
  }

  async logout(user: AuthUser) {
    await this.userRepo.increment({ id: user.userId }, 'tokenVersion', 1);
    await RealtimeInvalidationBus.invalidateUser(user.userId);
    await this.auditLogsService.log({
      userId: user.userId,
      userName: user.username,
      actionType: 'LOGOUT',
      entityType: 'user',
      entityId: user.userId,
    });
    return { ok: true };
  }

  async requestPasswordReset(emailOrUsername: string) {
    const enabled =
      process.env.PASSWORD_RESET_ENABLED === 'true' || Boolean(this.resetDeliveryAdapter);
    if (!enabled) {
      throw new ServiceUnavailableException(
        'Self-service password recovery is disabled until an approved email delivery service is configured. Contact your administrator.',
      );
    }

    const genericMsg =
      'If an active account matches that identifier, password reset instructions have been sent.';
    const normalized = String(emailOrUsername || '').trim().toLowerCase();
    if (!normalized) return { ok: true, message: genericMsg };

    const user = await this.userRepo
      .createQueryBuilder('u')
      .where('(LOWER(TRIM(u.email)) = :id OR LOWER(TRIM(u.username)) = :id)', { id: normalized })
      .andWhere('u.deletedAt IS NULL')
      .getOne();

    if (!user || !user.isEnabled) {
      return { ok: true, message: genericMsg };
    }

    const rawToken = crypto.randomBytes(32).toString('hex');
    const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
    const expiresAt = new Date(Date.now() + 15 * 60 * 1000);

    await this.resetTokenRepo.save(
      this.resetTokenRepo.create({
        userId: user.id,
        tokenHash,
        expiresAt,
        usedAt: null,
      }),
    );

    if (this.resetDeliveryAdapter) {
      await this.resetDeliveryAdapter({
        email: user.email,
        username: user.username,
        resetToken: rawToken,
        expiresAt,
      });
    }

    await this.auditLogsService.log({
      userId: user.id,
      userName: user.username,
      actionType: 'PASSWORD_RESET_REQUESTED',
      entityType: 'user',
      entityId: user.id,
    });

    return { ok: true, message: genericMsg };
  }

  async confirmPasswordReset(
    rawToken: string,
    newPassword: string,
    confirmPassword?: string,
  ) {
    if (confirmPassword !== undefined && newPassword !== confirmPassword) {
      throw new BadRequestException('Passwords do not match');
    }
    const policy = validatePasswordPolicy(newPassword);
    if (!policy.valid) {
      throw new BadRequestException(policy.reason);
    }
    const tokenHash = crypto
      .createHash('sha256')
      .update(String(rawToken || '').trim())
      .digest('hex');

    const runTx = async (manager: any) => {
      const rec = await manager.findOne(PasswordResetToken, {
        where: { tokenHash },
      });
      if (!rec || rec.usedAt || new Date(rec.expiresAt) < new Date()) {
        throw new BadRequestException('Invalid or expired password reset token');
      }
      const user = await manager.findOne(User, {
        where: { id: rec.userId, deletedAt: IsNull() },
      });
      if (!user || !user.isEnabled) {
        throw new BadRequestException('Account is disabled or unavailable');
      }
      user.passwordHash = await bcrypt.hash(newPassword, 10);
      user.tokenVersion = (user.tokenVersion ?? 0) + 1;
      await manager.save(User, user);

      rec.usedAt = new Date();
      await manager.save(PasswordResetToken, rec);
      return user;
    };

    const updatedUser = this.dataSource
      ? await this.dataSource.transaction(runTx)
      : await runTx(this.userRepo.manager);

    await RealtimeInvalidationBus.invalidateUser(updatedUser.id);
    await this.auditLogsService.log({
      userId: updatedUser.id,
      userName: updatedUser.username,
      actionType: 'PASSWORD_RESET_COMPLETED',
      entityType: 'user',
      entityId: updatedUser.id,
    });

    return { ok: true };
  }
}
