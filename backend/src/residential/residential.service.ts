import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  OnModuleInit,
  ServiceUnavailableException,
} from '@nestjs/common';
import { MailService } from '../mail/mail.service';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, IsNull, Repository } from 'typeorm';
import { toSafeMembership } from './membership-response';
import * as crypto from 'crypto';
import * as bcrypt from 'bcryptjs';
import { ResidentMembership } from './entities/resident-membership.entity';
import { Society, generateSocietyCode } from '../societies/entities/society.entity';
import { Tower } from '../towers/entities/tower.entity';
import { Flat } from '../flats/entities/flat.entity';
import { User } from '../users/entities/user.entity';
import { UserRoleAssignment } from '../users/entities/user-role-assignment.entity';
import { RoleName } from '../common/enums/role.enum';
import { AuthUser } from '../common/decorators/current-user.decorator';
import { AuditLogsService } from '../audit-logs/audit-logs.service';
import { ScopeHelper } from '../common/helpers/scope.helper';
import { RESIDENT_PASSWORD_MIN, assertPasswordPolicy } from '../common/helpers/password-policy';
import { resolveNetworkBrandName } from '../common/helpers/network.helper';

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
    private readonly mail: MailService,
  ) {}

  async onModuleInit() {
    const societies = await this.socRepo.find({ where: { deletedAt: IsNull() } });
    for (const s of societies) {
      if (!s.societyCode) {
        s.societyCode = generateSocietyCode();
        await this.socRepo.save(s);
      }
    }
  }

  private hashCode(code: string): string {
    return crypto.createHash('sha256').update(code.trim()).digest('hex');
  }

  async lookupSociety(code: string) {
    if (!code || !code.trim()) {
      throw new BadRequestException('Society code is required');
    }
    // Case-insensitive and trimmed: existing societies use several code
    // formats (SOC-XXXXXX, DEMO-012, ...), stored in any case.
    const soc = await this.socRepo
      .createQueryBuilder('s')
      .where('UPPER(TRIM(s.societyCode)) = :code', { code: code.trim().toUpperCase() })
      .andWhere('s.deletedAt IS NULL')
      .andWhere('s.isEnabled = :enabled', { enabled: true })
      .getOne();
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
    return this.towerRepo.find({
      where: { societyId, deletedAt: IsNull(), isEnabled: true },
      order: { name: 'ASC' },
      select: ['id', 'name', 'floors', 'flats', 'societyId'],
    });
  }

  async getPublicFlats(towerId: string) {
    return this.flatRepo.find({
      where: { towerId, deletedAt: IsNull(), isEnabled: true },
      order: { floorNumber: 'ASC', flatNumber: 'ASC' },
      select: ['id', 'towerId', 'floorNumber', 'flatNumber', 'flatType'],
    });
  }

  async register(dto: {
    societyId: string;
    towerId: string;
    flatId: string;
    residentType: string;
    fullName: string;
    email: string;
    mobile: string;
    password: string;
  }) {
    if (!dto.fullName || !dto.email || !dto.mobile || !dto.password || !dto.flatId) {
      throw new BadRequestException('All registration fields are required');
    }
    if (dto.password.length < 8) {
      throw new BadRequestException('Password must be at least 8 characters');
    }

    const flat = await this.flatRepo.findOne({
      where: { id: dto.flatId, towerId: dto.towerId, deletedAt: IsNull() },
    });
    if (!flat) throw new NotFoundException('Selected flat not found in tower');

    const tower = await this.towerRepo.findOne({
      where: { id: dto.towerId, societyId: dto.societyId, deletedAt: IsNull() },
    });
    if (!tower) throw new NotFoundException('Selected tower not found in society');

    return this.dataSource.transaction(async (manager) => {
      let user = await manager.findOne(User, {
        where: { email: dto.email.trim().toLowerCase(), deletedAt: IsNull() },
      });
      if (!user) {
        const passwordHash = await bcrypt.hash(dto.password, 10);
        user = await manager.save(
          manager.create(User, {
            fullName: dto.fullName.trim(),
            email: dto.email.trim().toLowerCase(),
            contactNumber: dto.mobile.trim(),
            username: dto.email.trim().toLowerCase(),
            passwordHash,
            isEnabled: true,
          }),
        );
      }

      const existingMem = await manager.findOne(ResidentMembership, {
        where: { userId: user.id, flatId: flat.id, deletedAt: IsNull() },
        order: { createdAt: 'DESC' },
      });
      if (existingMem && !['Rejected', 'Revoked'].includes(existingMem.status) && !(existingMem.status === 'Pending Verification' && existingMem.verificationExpiresAt && existingMem.verificationExpiresAt <= new Date())) {
        throw new ConflictException(
          'A membership request already exists for this flat',
        );
      }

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

      try {
        await this.mail.sendResidentCode(user.email, code);
      } catch {
        throw new ServiceUnavailableException('Verification email could not be delivered. Please try again later.');
      }
      return {
        membershipId: mem.id,
        email: user.email,
        status: mem.status,
      };
    });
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

    return { verified: true, status: mem.status, membershipId: mem.id };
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
      // The society office number for the resident's "Call society office" button.
      societyContactNumber: soc?.contactNumber?.trim() || null,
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
    await this.auditLogsService.log({
      userId: user.userId,
      userName: user.username,
      actionType: 'REJECT',
      entityType: 'resident_membership',
      entityId: saved.id,
      societyId: saved.societyId,
      updatedValues: { status: saved.status, rejectionReason: saved.rejectionReason },
    });
    return toSafeMembership(saved);
  }

  /**
   * Society Head adds a resident directly to a flat of its OWN society: creates
   * the account with a temporary password (hash only, mustChangePassword=true),
   * an approved membership and the resident assignment, then emails the login
   * details. Self-registration with the society code is unchanged.
   */
  async addResidentDirect(
    user: AuthUser,
    dto: { fullName?: string; email?: string; mobile?: string; flatId?: string; residentType?: string; temporaryPassword?: string },
  ) {
    const societyId = user.activeAssignment?.role === RoleName.SOCIETY_ADMIN ? user.activeAssignment.societyId : null;
    if (!societyId) throw new ForbiddenException('Only the Society Head adds residents directly');
    const fullName = dto?.fullName?.trim();
    const email = dto?.email?.trim().toLowerCase();
    const mobile = dto?.mobile?.trim() ?? '';
    if (!fullName || !email || !dto?.flatId) throw new BadRequestException('Full name, email and flat are required');
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new BadRequestException('Enter a valid email address');
    if (!/^\d{10}$/.test(mobile)) throw new BadRequestException('Mobile must be 10 digits');
    assertPasswordPolicy(dto.temporaryPassword, RESIDENT_PASSWORD_MIN);
    const residentType = ['Owner', 'Tenant', 'Family Member'].includes(dto.residentType ?? '') ? dto.residentType! : 'Owner';

    const flat = await this.flatRepo.findOne({ where: { id: dto.flatId, deletedAt: IsNull() } });
    const tower = flat ? await this.towerRepo.findOne({ where: { id: flat.towerId, deletedAt: IsNull() } }) : null;
    if (!flat || !tower || tower.societyId !== societyId) throw new ForbiddenException('This flat is not in your society');
    const society = await this.socRepo.findOne({ where: { id: societyId, deletedAt: IsNull() } });
    if (!society) throw new NotFoundException('Society not found');
    if (await this.userRepo.findOne({ where: { email } })) {
      throw new ConflictException('An account with this email already exists. Ask the resident to join with the society code instead.');
    }

    const passwordHash = await bcrypt.hash(dto.temporaryPassword, 10);
    const created = await this.dataSource.transaction(async (m) => {
      const resident = await m.save(m.create(User, {
        fullName, email, username: email, contactNumber: mobile, passwordHash,
        emailVerified: true, mustChangePassword: true, isEnabled: true,
        createdBy: user.username, updatedBy: user.username,
      } as any)) as unknown as User;
      const membership = await m.save(m.create(ResidentMembership, {
        userId: resident.id, societyId, towerId: tower.id, flatId: flat.id,
        floorNumber: flat.floorNumber, flatNumber: flat.flatNumber, residentType,
        emailVerified: true, status: 'Approved', approvedBy: user.username, approvedAt: new Date(),
        createdBy: user.username,
      } as any)) as unknown as ResidentMembership;
      await m.save(m.create(UserRoleAssignment, {
        userId: resident.id, role: RoleName.VIEWER, societyId, towerId: tower.id, flatId: flat.id,
        floorNumber: flat.floorNumber, flatNumber: flat.flatNumber, residentType, isEnabled: true,
      } as any));
      await m.update(Flat, { id: flat.id }, { occupancyStatus: 'Occupied' });
      return { resident, membership };
    });

    const { brandName, distributorId } = await resolveNetworkBrandName(this.dataSource.manager, { societyId });
    const mailRes = await this.mail.sendResidentCredentialsEmail({
      to: email,
      fullName,
      societyName: society.name,
      flatLabel: `${tower.name} · Flat ${flat.flatNumber}`,
      temporaryPassword: dto.temporaryPassword,
      brandName: distributorId ? brandName : 'SAARK Living',
    });
    await this.auditLogsService.log({
      userId: user.userId,
      userName: user.username,
      actionType: 'ADD_RESIDENT',
      entityType: 'resident_membership',
      entityId: created.membership.id,
      societyId,
      updatedValues: { residentUserId: created.resident.id, flatId: flat.id, residentType, emailStatus: mailRes.sent ? 'sent' : 'failed' },
    });
    return {
      membershipId: created.membership.id,
      residentUserId: created.resident.id,
      fullName,
      email,
      flatId: flat.id,
      flatNumber: flat.flatNumber,
      towerName: tower.name,
      emailStatus: mailRes.sent ? 'sent' : 'failed',
    };
  }
}
