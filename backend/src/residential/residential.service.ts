import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  OnModuleInit,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, IsNull, Repository } from 'typeorm';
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
import {
  isValidEmail,
  normalizeEmail,
  normalizeIndianMobile,
  validatePasswordPolicy,
  validatePersonName,
} from '../common/utils/input-validation';
import { RegisterResidentDto } from './dto/residential.dto';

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

  async register(dto: RegisterResidentDto) {
    let fullName: string;
    try {
      fullName = validatePersonName(dto.fullName, 'Full name');
    } catch (err: any) {
      throw new BadRequestException(err?.message || 'Invalid full name');
    }

    if (!isValidEmail(dto.email)) {
      throw new BadRequestException('Please enter a valid email address');
    }
    const email = normalizeEmail(dto.email);

    const mobile = normalizeIndianMobile(dto.mobile);
    if (!mobile) {
      throw new BadRequestException(
        'Please enter a valid 10-digit Indian mobile number',
      );
    }

    const pwCheck = validatePasswordPolicy(dto.password);
    if (!pwCheck.valid) {
      throw new BadRequestException(pwCheck.reason);
    }
    if (dto.confirmPassword !== undefined && dto.password !== dto.confirmPassword) {
      throw new BadRequestException('Passwords do not match');
    }

    const society = await this.socRepo.findOne({
      where: { id: dto.societyId, deletedAt: IsNull(), isEnabled: true },
    });
    if (!society) throw new NotFoundException('Selected society not found or inactive');

    const tower = await this.towerRepo.findOne({
      where: { id: dto.towerId, societyId: dto.societyId, deletedAt: IsNull(), isEnabled: true },
    });
    if (!tower) throw new NotFoundException('Selected tower not found in society');

    return this.dataSource.transaction(async (manager) => {
      let flat: Flat | null = null;
      if (dto.flatId) {
        flat = await manager.findOne(Flat, {
          where: { id: dto.flatId, towerId: dto.towerId, deletedAt: IsNull(), isEnabled: true },
        });
        if (!flat) throw new NotFoundException('Selected flat not found in tower');
      } else {
        const requestedNum = (dto.flatNumber || '').trim() || 'Unit-1';
        flat = await manager.findOne(Flat, {
          where: { towerId: tower.id, flatNumber: requestedNum, deletedAt: IsNull() },
        });
        if (!flat) {
          flat = await manager.save(
            manager.create(Flat, {
              towerId: tower.id,
              floorNumber: 1,
              flatNumber: requestedNum,
              flatType: 'Residential',
              occupancyStatus: 'Occupied',
              isEnabled: true,
              createdBy: email,
            }),
          );
        }
      }
      let user = await manager
        .createQueryBuilder(User, 'u')
        .where('u.deleted_at IS NULL AND LOWER(TRIM(u.email)) = :email', { email })
        .getOne();
      if (!user) {
        const legacyDeleted = await manager
          .createQueryBuilder(User, 'u')
          .withDeleted()
          .where(
            'u.deleted_at IS NOT NULL AND (LOWER(TRIM(u.email)) = :email OR LOWER(TRIM(u.username)) = :email)',
            { email },
          )
          .getMany();
        for (const del of legacyDeleted) {
          const tag = `deleted_${del.id.slice(0, 8)}_${Date.now()}`;
          await manager.update(
            User,
            { id: del.id },
            {
              email: del.email.startsWith('deleted_') ? del.email : `${tag}__${del.email}`,
              username: del.username.startsWith('deleted_')
                ? del.username
                : `${tag}__${del.username}`,
            },
          );
        }

        const passwordHash = await bcrypt.hash(dto.password, 10);
        user = await manager.save(
          manager.create(User, {
            fullName,
            email,
            contactNumber: mobile,
            username: email,
            passwordHash,
            isEnabled: true,
          }),
        );
      } else {
        const samePassword = await bcrypt.compare(dto.password, user.passwordHash);
        if (!samePassword) {
          throw new ConflictException(
            'An account with this email already exists. Please sign in with your existing password, or use a new email address.',
          );
        }
      }

      const existingMem = await manager.findOne(ResidentMembership, {
        where: { userId: user.id, flatId: flat.id, deletedAt: IsNull() },
      });
      if (existingMem && existingMem.status !== 'Rejected') {
        throw new ConflictException(
          'A membership request already exists for this flat',
        );
      }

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
          status: 'Approved',
          reviewedAt: new Date(),
        }),
      );

      const existingAssign = await manager.findOne(UserRoleAssignment, {
        where: { userId: user.id, flatId: flat.id, deletedAt: IsNull() },
      });
      if (!existingAssign) {
        await manager.save(
          manager.create(UserRoleAssignment, {
            userId: user.id,
            role: RoleName.VIEWER,
            societyId: tower.societyId,
            towerId: tower.id,
            flatId: flat.id,
            floorNumber: flat.floorNumber,
            flatNumber: flat.flatNumber,
            residentType: dto.residentType || 'Owner',
            isEnabled: true,
            createdBy: user.username,
          }),
        );
      }

      return {
        membershipId: mem.id,
        email: user.email,
        status: mem.status,
        readyToLogin: true,
        message: 'Account created! You can sign in now using your email and password.',
      };
    });
  }

  async verifyEmail(email: string, code: string) {
    const user = await this.userRepo.findOne({
      where: { email: email.trim().toLowerCase(), deletedAt: IsNull() },
    });
    if (!user) throw new NotFoundException('Account not found');

    const mem = await this.memRepo.findOne({
      where: { userId: user.id, status: 'Pending Verification', deletedAt: IsNull() },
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
      ...mem,
      societyName: soc?.name ?? '-',
      towerName: tower?.name ?? '-',
    };
  }

  async getPendingApprovals(user: AuthUser) {
    const list = await this.memRepo.find({
      where: {
        status: 'Pending Approval',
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
        ...m,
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
        throw new ConflictException(
          'Membership requires verified email and Pending Approval status',
        );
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
        where: { userId: mem.userId, flatId: mem.flatId, deletedAt: IsNull() },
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

      return mem;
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
    await this.auditLogsService.log({
      userId: user.userId,
      userName: user.username,
      actionType: 'REJECT',
      entityType: 'resident_membership',
      entityId: saved.id,
      societyId: saved.societyId,
      updatedValues: { status: saved.status, rejectionReason: saved.rejectionReason },
    });
    return saved;
  }
}
