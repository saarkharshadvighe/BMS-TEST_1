import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  OnModuleInit,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { MailService } from '../mail/mail.service';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, IsNull, Repository } from 'typeorm';
import { toSafeMembership } from './membership-response';
import * as crypto from 'crypto';
import * as bcrypt from 'bcryptjs';
import { ResidentMembership } from './entities/resident-membership.entity';
import { Society } from '../societies/entities/society.entity';
import { RealtimeInvalidationBus } from '../common/helpers/realtime-invalidation.bus';
import { Tower } from '../towers/entities/tower.entity';
import { Flat } from '../flats/entities/flat.entity';
import { User } from '../users/entities/user.entity';
import { UserRoleAssignment } from '../users/entities/user-role-assignment.entity';
import { RoleName } from '../common/enums/role.enum';
import { AuthUser } from '../common/decorators/current-user.decorator';
import { AuditLogsService } from '../audit-logs/audit-logs.service';
import { ScopeHelper } from '../common/helpers/scope.helper';
import { FirebaseService } from '../auth/firebase.service';
import { Organisation } from '../organisations/entities/organisation.entity';
import { Distributor } from '../distributors/entities/distributor.entity';

@Injectable()
export class ResidentialService implements OnModuleInit {
  constructor(
    @InjectRepository(ResidentMembership)
    private readonly memRepo: Repository<ResidentMembership>,
    @InjectRepository(Society)
    private readonly socRepo: Repository<Society>,
    @InjectRepository(Tower)
    private readonly towerRepo: Repository<Tower>,
    @InjectRepository(Flat)
    private readonly flatRepo: Repository<Flat>,
    @InjectRepository(User)
    private readonly userRepo: Repository<User>,
    private readonly dataSource: DataSource,
    private readonly auditLogsService: AuditLogsService,
    private readonly firebaseService: FirebaseService,
    private readonly mail: MailService,
  ) {}

  async onModuleInit() {
    const societies = await this.socRepo.find({ where: { deletedAt: IsNull() } });
    for (const s of societies) {
      if (!s.societyCode) {
        s.societyCode = `SOC-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
        await this.socRepo.save(s);
      }
    }
  }

  private hashCode(code: string): string {
    return crypto.createHash('sha256').update(code.trim()).digest('hex');
  }

  async listPublicSocieties() {
    return this.socRepo.find({
      where: { deletedAt: IsNull(), isEnabled: true },
      order: { name: 'ASC' },
      // societyCode is the resident join secret: never list it publicly.
      select: ['id', 'name', 'city'],
    });
  }

  async lookupSociety(code: string) {
    if (!code || !code.trim()) {
      throw new BadRequestException('Society code is required');
    }
    const soc = await this.socRepo.findOne({
      where: { societyCode: code.trim().toUpperCase(), deletedAt: IsNull(), isEnabled: true },
    });
    if (!soc) throw new NotFoundException('Invalid or inactive society code');

    const towersCount = await this.towerRepo.count({
      where: { societyId: soc.id, deletedAt: IsNull(), isEnabled: true },
    });
    const flatsCount = await this.flatRepo
      .createQueryBuilder('f')
      .innerJoin(Tower, 't', 't.id = f.towerId AND t.deletedAt IS NULL')
      .where('t.societyId = :socId', { socId: soc.id })
      .andWhere('f.deletedAt IS NULL')
      .getCount();

    return {
      id: soc.id,
      societyCode: soc.societyCode,
      name: soc.name,
      city: soc.city,
      towersCount,
      flatsCount,
    };
  }

  async getPublicTowers(societyId: string) {
    if (!societyId?.trim()) throw new BadRequestException('societyId is required');
    return this.towerRepo.find({
      where: { societyId, deletedAt: IsNull(), isEnabled: true },
      order: { name: 'ASC' },
      select: ['id', 'name', 'floors', 'flats', 'societyId'],
    });
  }

  async getPublicFlats(towerId: string) {
    if (!towerId?.trim()) throw new BadRequestException('towerId is required');
    return this.flatRepo.find({
      where: { towerId, deletedAt: IsNull(), isEnabled: true },
      order: { floorNumber: 'ASC', flatNumber: 'ASC' },
      select: ['id', 'towerId', 'floorNumber', 'flatNumber', 'flatType'],
    });
  }

  private async validateFlatInSociety(societyId: string, towerId: string, flatId: string) {
    const flat = await this.flatRepo.findOne({
      where: { id: flatId, towerId, deletedAt: IsNull() },
    });
    if (!flat) throw new NotFoundException('Selected flat not found in tower');

    const tower = await this.towerRepo.findOne({
      where: { id: towerId, societyId, deletedAt: IsNull() },
    });
    if (!tower) throw new NotFoundException('Selected tower not found in society');

    return { flat, tower };
  }

  private async ensureNoActiveMembership(manager: any, userId: string, flatId: string) {
    const existingMem = await manager.findOne(ResidentMembership, {
      where: { userId, flatId, deletedAt: IsNull() },
      order: { createdAt: 'DESC' },
    });
    if (
      existingMem &&
      !['Rejected', 'Revoked'].includes(existingMem.status) &&
      !(
        existingMem.status === 'Pending Verification' &&
        existingMem.verificationExpiresAt &&
        existingMem.verificationExpiresAt <= new Date()
      )
    ) {
      throw new ConflictException(
        'A membership request already exists for this flat',
      );
    }
  }

  async registerWithGoogle(dto: {
    idToken: string;
    societyId: string;
    towerId: string;
    flatId: string;
    residentType?: string;
    fullName: string;
    mobile: string;
  }) {
    if (!dto.idToken || !dto.societyId || !dto.towerId || !dto.flatId || !dto.fullName?.trim() || !dto.mobile?.trim()) {
      throw new BadRequestException('Google identity, society, tower, flat, full name, and mobile are required');
    }
    let decoded: any;
    try {
      decoded = await this.firebaseService.verifyToken(dto.idToken);
    } catch {
      throw new UnauthorizedException('Invalid or expired Firebase token');
    }
    const email = decoded.email ? String(decoded.email).trim().toLowerCase() : '';
    if (!email || decoded.email_verified !== true) {
      throw new UnauthorizedException('A verified Google email address is required');
    }

    const { flat, tower } = await this.validateFlatInSociety(
      dto.societyId,
      dto.towerId,
      dto.flatId,
    );
    const society = await this.assertSocietyCode(tower.societyId, (dto as any).societyCode);

    return this.dataSource.transaction(async (manager) => {
      let user = await manager.findOne(User, {
        where: [
          { firebaseUid: decoded.uid, deletedAt: IsNull() },
          { email, deletedAt: IsNull() },
        ],
      });
      if (!user) {
        const passwordHash = await bcrypt.hash(
          crypto.randomBytes(24).toString('hex'),
          10,
        );
        user = await manager.save(
          manager.create(User, {
            fullName: dto.fullName.trim(),
            email,
            contactNumber: dto.mobile.trim(),
            username: email,
            passwordHash,
            firebaseUid: decoded.uid,
            isEnabled: true,
          }),
        );
      } else {
        if (!user.isEnabled) {
          throw new UnauthorizedException('Account is disabled');
        }
        if (user.firebaseUid && user.firebaseUid !== decoded.uid) {
          throw new ConflictException(
            'This email is already linked to a different Firebase account.',
          );
        }
        if (!user.firebaseUid) {
          const assignments = await manager.find(UserRoleAssignment, {
            where: { userId: user.id, deletedAt: IsNull() },
          });
          if (assignments.some((a) => a.role !== RoleName.VIEWER)) {
            throw new ConflictException(
              'An existing operational account uses this email. Contact your administrator.',
            );
          }
          user.firebaseUid = decoded.uid;
          user = await manager.save(user);
        }
      }

      await this.ensureNoActiveMembership(manager, user.id, flat.id);

      const mem = await manager.save(
        manager.create(ResidentMembership, {
          userId: user.id,
          societyId: tower.societyId,
          towerId: tower.id,
          flatId: flat.id,
          floorNumber: flat.floorNumber,
          flatNumber: flat.flatNumber,
          residentType: dto.residentType || 'Owner',
          emailVerified: true,
          verificationCodeHash: null,
          verificationExpiresAt: null,
          status: 'Pending Approval',
        }),
      );

      await this.auditLogsService.log({
        userId: user.id,
        userName: user.username,
        actionType: 'REGISTER_GOOGLE_RESIDENT',
        entityType: 'resident_membership',
        entityId: mem.id,
        societyId: tower.societyId,
        updatedValues: { flatNumber: flat.flatNumber, status: mem.status },
      });

      return {
        membershipId: mem.id,
        email: user.email,
        status: mem.status,
        societyName: society.name,
        flatNumber: flat.flatNumber,
      };
    });
  }

  async register(dto: {
    societyId: string;
    societyCode?: string;
    towerId: string;
    flatId: string;
    residentType?: string;
    fullName: string;
    email: string;
    mobile: string;
    password: string;
  }) {
    if (!dto.fullName?.trim() || !dto.email?.trim() || !dto.mobile?.trim() || !dto.password || !dto.flatId) {
      throw new BadRequestException('All registration fields are required');
    }
    if (dto.password.length < 8) {
      throw new BadRequestException('Password must be at least 8 characters');
    }

    const { flat, tower } = await this.validateFlatInSociety(
      dto.societyId,
      dto.towerId,
      dto.flatId,
    );
    const society = await this.assertSocietyCode(tower.societyId, dto.societyCode);

    const normalizedEmail = dto.email.trim().toLowerCase();
    const existingUser = await this.userRepo.findOne({
      where: { email: normalizedEmail, deletedAt: IsNull() },
    });

    let createdFirebaseUid: string | null = null;
    if (!existingUser && this.firebaseService.isConfigured?.()) {
      try {
        createdFirebaseUid = await this.firebaseService.createUser(
          normalizedEmail,
          dto.password,
          dto.fullName.trim(),
        );
      } catch (e: any) {
        if (e?.code === 'auth/email-already-exists') {
          throw new ConflictException('An account with this email already exists');
        }
        throw new BadRequestException(
          e?.message || 'Failed to provision Firebase identity',
        );
      }
    }

    let created: { membershipId: string; email: string; status: string; code: string };
    try {
      created = await this.dataSource.transaction(async (manager) => {
        let user = await manager.findOne(User, {
          where: { email: normalizedEmail, deletedAt: IsNull() },
        });
        if (user) {
          // An existing account may add a flat only when it is a resident account and the
          // password matches; this blocks taking over someone else's email address.
          const assignments = await manager.find(UserRoleAssignment, {
            where: { userId: user.id, deletedAt: IsNull() },
          });
          if (assignments.some((a) => a.role !== RoleName.VIEWER)) {
            throw new ConflictException(
              'An existing operational account uses this email. Contact your administrator.',
            );
          }
          const ok = user.passwordHash ? await bcrypt.compare(dto.password, user.passwordHash) : false;
          if (!ok) {
            throw new ConflictException('An account with this email already exists. Sign in or reset your password.');
          }
        } else {
          const passwordHash = await bcrypt.hash(dto.password, 10);
          user = await manager.save(
            manager.create(User, {
              fullName: dto.fullName.trim(),
              email: normalizedEmail,
              contactNumber: dto.mobile.trim(),
              username: normalizedEmail,
              passwordHash,
              firebaseUid: createdFirebaseUid,
              isEnabled: true,
            }),
          );
        }

        await this.ensureNoActiveMembership(manager, user.id, flat.id);

        const code = crypto.randomInt(100000, 1000000).toString();
        const mem = await manager.save(
          manager.create(ResidentMembership, {
            userId: user.id,
            societyId: tower.societyId,
            towerId: tower.id,
            flatId: flat.id,
            floorNumber: flat.floorNumber,
            flatNumber: flat.flatNumber,
            residentType: dto.residentType || 'Owner',
            emailVerified: false,
            verificationCodeHash: this.hashCode(code),
            verificationExpiresAt: new Date(Date.now() + 30 * 60 * 1000),
            status: 'Pending Verification',
          }),
        );

        return { membershipId: mem.id, email: user.email, status: mem.status, code };
      });
    } catch (err) {
      if (createdFirebaseUid) {
        await this.firebaseService.deleteUser(createdFirebaseUid).catch(() => undefined);
      }
      throw err;
    }

    // Sent after the transaction commits: a mail failure must not undo the saved request.
    // The resident can ask for a new code with POST /residential/resend-code.
    const emailDelivery = await this.sendVerificationCode(created.email, created.code);
    await this.safeAudit({
      userId: created.membershipId,
      userName: created.email,
      actionType: 'REGISTER_RESIDENT',
      entityType: 'resident_membership',
      entityId: created.membershipId,
      societyId: society.id,
      updatedValues: { flatNumber: flat.flatNumber, status: created.status, emailDelivery },
    });

    return {
      membershipId: created.membershipId,
      email: created.email,
      status: created.status,
      emailDelivery,
    };
  }

  /** Society name search for the sign-up form: active societies only, no society code. */
  async searchSocieties(query: string) {
    const q = (query ?? '').trim().toLowerCase();
    if (q.length < 2) return [];
    const escaped = q.replace(/[\\%_]/g, (m) => '\\' + m);
    return this.socRepo
      .createQueryBuilder('s')
      .select(['s.id', 's.name', 's.city'])
      .where('s.deletedAt IS NULL')
      .andWhere('s.isEnabled = :enabled', { enabled: true })
      .andWhere("LOWER(s.name) LIKE :q ESCAPE '\\'", { q: `%${escaped}%` })
      .orderBy('s.name', 'ASC')
      .limit(20)
      .getMany();
  }

  /** Confirms the society is active and that the given join code belongs to it. */
  private async assertSocietyCode(societyId: string, code?: string) {
    const society = await this.socRepo.findOne({
      where: { id: societyId, deletedAt: IsNull(), isEnabled: true },
    });
    if (!society) throw new NotFoundException('Society not found or inactive');
    const given = (code ?? '').trim().toUpperCase();
    const expected = (society.societyCode ?? '').trim().toUpperCase();
    const a = Buffer.from(given);
    const b = Buffer.from(expected);
    if (!given || !expected || a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      throw new BadRequestException('The society code does not match the selected society');
    }
    return society;
  }

  private async sendVerificationCode(email: string, code: string): Promise<'sent' | 'failed'> {
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        await this.mail.sendResidentCode(email, code);
        return 'sent';
      } catch {
        if (attempt < 2) await new Promise((r) => setTimeout(r, 500 * (attempt + 1)));
      }
    }
    return 'failed';
  }

  private async safeAudit(entry: Record<string, any>) {
    try {
      await this.auditLogsService?.log?.(entry as any);
    } catch {
      // Audit failures must not break the resident flow.
    }
  }

  /** Brand shown in resident emails: the distributor's name inside a distributor network. */
  private async brandNameFor(society: { distributorId?: string | null; organisationId?: string | null } | null) {
    try {
      let distributorId = society?.distributorId ?? null;
      if (!distributorId && society?.organisationId) {
        const org = await this.dataSource.getRepository(Organisation).findOne({ where: { id: society.organisationId } });
        distributorId = org?.distributorId ?? null;
      }
      if (distributorId) {
        const dist = await this.dataSource.getRepository(Distributor).findOne({ where: { id: distributorId } });
        if (dist?.name) return String(dist.name);
      }
    } catch {
      // Fall back to the default brand.
    }
    return process.env.MAIL_FROM_NAME || 'SAARK BMS';
  }

  /** Re-sends a verification code. Always answers the same way so emails cannot be probed. */
  async resendVerificationCode(email: string) {
    const generic = { message: 'If a registration is waiting for email verification, a new code has been sent.' };
    const normalized = (email ?? '').trim().toLowerCase();
    if (!normalized) return generic;
    const user = await this.userRepo.findOne({ where: { email: normalized, deletedAt: IsNull() } });
    if (!user) return generic;
    const mem = await this.memRepo.findOne({
      where: { userId: user.id, status: 'Pending Verification', deletedAt: IsNull() },
      order: { createdAt: 'DESC' },
    });
    if (!mem) return generic;
    const code = crypto.randomInt(100000, 1000000).toString();
    mem.verificationCodeHash = this.hashCode(code);
    mem.verificationExpiresAt = new Date(Date.now() + 30 * 60 * 1000);
    await this.memRepo.save(mem);
    await this.sendVerificationCode(user.email, code);
    return generic;
  }

  /** Emails every Society Head of the request's society. Failures are logged, never thrown. */
  private async notifySocietyHeads(mem: ResidentMembership): Promise<{ notified: number; failed: number }> {
    let notified = 0;
    let failed = 0;
    try {
      const society = await this.socRepo.findOne({ where: { id: mem.societyId, deletedAt: IsNull() } });
      const tower = await this.towerRepo.findOne({ where: { id: mem.towerId, deletedAt: IsNull() } });
      const resident = await this.userRepo.findOne({ where: { id: mem.userId, deletedAt: IsNull() } });
      if (!society || !resident) return { notified, failed };
      const heads = await this.dataSource.getRepository(UserRoleAssignment).find({
        where: { societyId: mem.societyId, role: RoleName.SOCIETY_ADMIN, isEnabled: true, deletedAt: IsNull() },
      });
      const brandName = await this.brandNameFor(society);
      const seen = new Set<string>();
      for (const head of heads) {
        const headUser = await this.userRepo.findOne({ where: { id: head.userId, deletedAt: IsNull() } });
        if (!headUser?.email || !headUser.isEnabled || seen.has(headUser.email)) continue;
        seen.add(headUser.email);
        const result = await this.mail.sendResidentApprovalRequest({
          to: headUser.email,
          brandName,
          residentEmail: resident.email,
          societyName: society.name,
          towerName: tower?.name ?? '-',
          flatNumber: mem.flatNumber,
          requestId: mem.id,
          requestedAt: mem.createdAt ?? new Date(),
        });
        if (result?.sent) notified++;
        else failed++;
      }
      await this.safeAudit({
        userId: mem.userId,
        userName: resident.email,
        actionType: 'NOTIFY_SOCIETY_HEAD',
        entityType: 'resident_membership',
        entityId: mem.id,
        societyId: mem.societyId,
        updatedValues: { notified, failed, heads: seen.size },
      });
    } catch {
      failed++;
    }
    return { notified, failed };
  }

  /** Admin/Society Head retry for a request whose notification email failed. */
  async resendApprovalNotification(user: AuthUser, id: string) {
    const mem = await this.memRepo.findOne({ where: { id, deletedAt: IsNull() } });
    if (!mem) throw new NotFoundException('Membership request not found');
    const society = await this.socRepo.findOne({ where: { id: mem.societyId, deletedAt: IsNull() } });
    if (!society) throw new NotFoundException('Membership society not found');
    ScopeHelper.assertSocietyAccess(user, society.id, society.organisationId, society.distributorId);
    if (mem.status !== 'Pending Approval' || !mem.emailVerified) {
      throw new ConflictException('Membership is not awaiting approval');
    }
    return this.notifySocietyHeads(mem);
  }

  private async sendDecisionEmail(mem: ResidentMembership, approved: boolean): Promise<'sent' | 'failed'> {
    try {
      const resident = await this.userRepo.findOne({ where: { id: mem.userId, deletedAt: IsNull() } });
      const society = await this.socRepo.findOne({ where: { id: mem.societyId, deletedAt: IsNull() } });
      if (!resident?.email || !society) return 'failed';
      const result = await this.mail.sendResidentDecision({
        to: resident.email,
        brandName: await this.brandNameFor(society),
        approved,
        societyName: society.name,
        flatNumber: mem.flatNumber,
        reason: approved ? null : mem.rejectionReason,
      });
      return result?.sent ? 'sent' : 'failed';
    } catch {
      return 'failed';
    }
  }

  async verifyEmail(email: string, code: string, membershipId?: string) {
    const user = await this.userRepo.findOne({
      where: { email: email.trim().toLowerCase(), deletedAt: IsNull() },
    });
    if (!user) throw new NotFoundException('Account not found');

    const mem = await this.memRepo.findOne({
      where: { ...(membershipId ? { id: membershipId } : {}), userId: user.id, status: 'Pending Verification', deletedAt: IsNull() },
      order: { createdAt: 'DESC' },
    });
    if (!mem) throw new NotFoundException('No pending verification found');
    if (mem.verificationExpiresAt && mem.verificationExpiresAt < new Date()) {
      throw new BadRequestException('Verification code expired');
    }
    if (mem.verificationCodeHash !== this.hashCode(code)) {
      throw new BadRequestException('Invalid verification code');
    }

    mem.emailVerified = true;
    mem.verificationCodeHash = null;
    mem.status = 'Pending Approval';
    await this.memRepo.save(mem);

    // The request is saved before any email goes out; a failed notification can be
    // re-sent from the approval panel (POST /residential/approvals/:id/notify).
    const notification = await this.notifySocietyHeads(mem);
    return {
      verified: true,
      status: mem.status,
      membershipId: mem.id,
      societyHeadNotified: notification.notified > 0,
    };
  }

  async getMyMembership(user: AuthUser) {
    const mem = await this.memRepo.findOne({
      where: {
        userId: user.userId,
        ...(user.activeAssignment.flatId
          ? { societyId: user.activeAssignment.societyId, flatId: user.activeAssignment.flatId }
          : {}),
        deletedAt: IsNull(),
      },
      order: { createdAt: 'DESC' },
    });
    if (!mem) return null;
    const soc = await this.socRepo.findOne({ where: { id: mem.societyId } });
    const tower = await this.towerRepo.findOne({ where: { id: mem.towerId } });
    return {
      ...toSafeMembership(mem),
      societyName: soc?.name ?? '-',
      towerName: tower?.name ?? '-',
    };
  }

  async getPendingApprovals(user: AuthUser) {
    const list = await this.memRepo.find({
      where: {
        status: 'Pending Approval',
        emailVerified: true,
        ...(user.activeAssignment.role === RoleName.SOCIETY_ADMIN
          ? { societyId: user.activeAssignment.societyId }
          : {}),
        deletedAt: IsNull(),
      },
      order: { createdAt: 'DESC' },
    });
    const results = [];
    for (const m of list) {
      const u = await this.userRepo.findOne({ where: { id: m.userId } });
      const s = await this.socRepo.findOne({ where: { id: m.societyId } });
      const t = await this.towerRepo.findOne({ where: { id: m.towerId } });
      if (!s || !t || t.societyId !== m.societyId) continue;
      if (user.activeAssignment.role !== RoleName.SOCIETY_ADMIN) {
        try {
          ScopeHelper.assertSocietyAccess(user, s.id, s.organisationId, s.distributorId);
        } catch (error) {
          if (error instanceof ForbiddenException) continue;
          throw error;
        }
      }
      results.push({
        ...toSafeMembership(m),
        fullName: u?.fullName ?? '-',
        email: u?.email ?? '-',
        contactNumber: u?.contactNumber ?? '-',
        societyName: s?.name ?? '-',
        towerName: t?.name ?? '-',
      });
    }
    return results;
  }

  async approveMembership(user: AuthUser, id: string) {
    const approved = await this.approveMembershipTx(user, id);
    const emailDelivery = await this.sendDecisionEmail(approved as any, true);
    return { ...approved, emailDelivery };
  }

  private async approveMembershipTx(user: AuthUser, id: string) {
    return this.dataSource.transaction(async (manager) => {
      const mem = await manager.findOne(ResidentMembership, {
        where: { id, deletedAt: IsNull() },
      });
      if (!mem) throw new NotFoundException('Membership request not found');
      if (mem.status !== 'Pending Approval' || !mem.emailVerified) {
        throw new ConflictException('Membership is not awaiting approval');
      }

      const tower = await manager.findOne(Tower, {
        where: { id: mem.towerId, societyId: mem.societyId, deletedAt: IsNull() },
      });
      const flat = await manager.findOne(Flat, {
        where: { id: mem.flatId, towerId: mem.towerId, deletedAt: IsNull() },
      });
      if (!tower || !flat || flat.floorNumber !== mem.floorNumber || flat.flatNumber !== mem.flatNumber) {
        throw new BadRequestException('Membership property relationship is invalid');
      }
      const society = await manager.findOne(Society, {
        where: { id: mem.societyId, deletedAt: IsNull() },
      });
      if (!society) throw new NotFoundException('Membership society not found');
      ScopeHelper.assertSocietyAccess(
        user,
        society.id,
        society.organisationId,
        society.distributorId,
      );

      mem.status = 'Approved';
      mem.approvedBy = user.username;
      mem.approvedAt = new Date();
      await manager.save(mem);

      await manager.update(Flat, { id: flat.id }, { occupancyStatus: 'Occupied' });

      const existingAssign = await manager.findOne(UserRoleAssignment, {
        where: { userId: mem.userId, flatId: mem.flatId, role: RoleName.VIEWER, deletedAt: IsNull() },
      });
      if (!existingAssign) {
        await manager.save(
          manager.create(UserRoleAssignment, {
            userId: mem.userId,
            role: RoleName.VIEWER,
            societyId: mem.societyId,
            towerId: mem.towerId,
            flatId: mem.flatId,
            floorNumber: mem.floorNumber,
            flatNumber: mem.flatNumber,
            residentType: mem.residentType,
            isEnabled: true,
          }),
        );
      }

      await this.auditLogsService.log({
        userId: user.userId,
        userName: user.username,
        actionType: 'APPROVE',
        entityType: 'resident_membership',
        entityId: mem.id,
        societyId: mem.societyId,
        updatedValues: { status: 'Approved', flatNumber: mem.flatNumber },
      });

      return toSafeMembership(mem);
    });
  }

  async revokeMembership(user: AuthUser, id: string) {
    return this.dataSource.transaction(async manager => {
      const mem = await manager.findOne(ResidentMembership, { where: { id, deletedAt: IsNull() } });
      if (!mem) throw new NotFoundException('Membership not found');
      const society = await manager.findOne(Society, { where: { id: mem.societyId, deletedAt: IsNull() } });
      if (!society) throw new NotFoundException('Society not found');
      ScopeHelper.assertSocietyAccess(user, society.id, society.organisationId, society.distributorId);
      if (mem.userId === user.userId) throw new ForbiddenException('Cannot revoke your own membership');
      if (mem.status !== 'Approved' || !mem.emailVerified) throw new ConflictException('Membership is not approved');
      const tower = await manager.findOne(Tower, { where: { id: mem.towerId, societyId: society.id, deletedAt: IsNull() } });
      const flat = await manager.findOne(Flat, { where: { id: mem.flatId, towerId: mem.towerId, deletedAt: IsNull() } });
      if (!tower || !flat) throw new BadRequestException('Invalid property relationship');
      mem.status = 'Revoked';
      mem.updatedBy = user.username;
      await manager.save(mem);
      const active = { flatId: flat.id, societyId: society.id, status: 'Approved', emailVerified: true, deletedAt: IsNull() };
      if (!await manager.count(ResidentMembership, { where: { ...active, userId: mem.userId } })) {
        await manager.update(UserRoleAssignment, {
          userId: mem.userId, flatId: flat.id, societyId: society.id, role: RoleName.VIEWER, deletedAt: IsNull(),
        }, { isEnabled: false, deletedAt: new Date(), updatedBy: user.username });
      }
      if (!await manager.count(ResidentMembership, { where: active })) {
        await manager.update(Flat, { id: flat.id }, { occupancyStatus: 'Vacant' });
      }
      await this.auditLogsService.log({
        userId: user.userId, userName: user.username, actionType: 'REVOKE',
        entityType: 'resident_membership', entityId: mem.id, societyId: society.id,
        updatedValues: { status: mem.status, flatId: flat.id },
      });
      return toSafeMembership(mem);
    });
  }

  async rejectMembership(user: AuthUser, id: string, reason: string) {
    const mem = await this.memRepo.findOne({
      where: { id, deletedAt: IsNull() },
    });
    if (!mem) throw new NotFoundException('Membership request not found');
    if (mem.status !== 'Pending Approval' || !mem.emailVerified) {
      throw new ConflictException('Membership is not awaiting approval');
    }
    const tower = await this.towerRepo.findOne({
      where: { id: mem.towerId, deletedAt: IsNull() },
    });
    const flat = await this.flatRepo.findOne({
      where: { id: mem.flatId, towerId: mem.towerId, deletedAt: IsNull() },
    });
    if (!tower || tower.societyId !== mem.societyId || !flat || flat.floorNumber !== mem.floorNumber || flat.flatNumber !== mem.flatNumber) {
      throw new BadRequestException('Membership property relationship is invalid');
    }
    const society = await this.socRepo.findOne({ where: { id: mem.societyId, deletedAt: IsNull() } });
    if (!society) throw new NotFoundException('Membership society not found');
    ScopeHelper.assertSocietyAccess(user, society.id, society.organisationId, society.distributorId);
    mem.status = 'Rejected';
    mem.rejectionReason = reason || 'Rejected by Society Head';
    mem.approvedBy = user.username;
    const saved = await this.memRepo.save(mem);
    await RealtimeInvalidationBus.invalidateUser(saved.userId);
    const emailDelivery = await this.sendDecisionEmail(saved, false);
    await this.auditLogsService.log({
      userId: user.userId,
      userName: user.username,
      actionType: 'REJECT',
      entityType: 'resident_membership',
      entityId: saved.id,
      societyId: saved.societyId,
      updatedValues: { status: saved.status, rejectionReason: saved.rejectionReason },
    });
    return { ...toSafeMembership(saved), emailDelivery };
  }
}
