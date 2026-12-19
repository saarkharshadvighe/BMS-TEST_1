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
    const society = await this.socRepo.findOne({
      where: { id: tower.societyId, deletedAt: IsNull(), isEnabled: true },
    });
    if (!society) throw new NotFoundException('Society not found or inactive');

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

    const { flat, tower } = await this.validateFlatInSociety(
      dto.societyId,
      dto.towerId,
      dto.flatId,
    );

    const normalizedEmail = dto.email.trim().toLowerCase();
    const existingUser = await this.userRepo.findOne({
      where: { email: normalizedEmail, deletedAt: IsNull() },
    });

    let createdFirebaseUid: string | null = null;
    if (!existingUser) {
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

    try {
      return await this.dataSource.transaction(async (manager) => {
        let user = await manager.findOne(User, {
          where: { email: normalizedEmail, deletedAt: IsNull() },
        });
        if (!user) {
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

        try {
          await this.mail.sendResidentCode(user.email, code);
        } catch {
          throw new ServiceUnavailableException(
            'Verification email could not be delivered. Please try again later.',
          );
        }

        return {
          membershipId: mem.id,
          email: user.email,
          status: mem.status,
        };
      });
    } catch (err) {
      if (createdFirebaseUid) {
        await this.firebaseService.deleteUser(createdFirebaseUid).catch(() => undefined);
      }
      throw err;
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
    return toSafeMembership(saved);
  }
}
