import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, IsNull, Repository } from 'typeorm';
import * as bcrypt from 'bcryptjs';
import { User } from './entities/user.entity';
import { UserRoleAssignment } from './entities/user-role-assignment.entity';
import { AuthUser } from '../common/decorators/current-user.decorator';
import { ScopeHelper } from '../common/helpers/scope.helper';
import { RealtimeInvalidationBus } from '../common/helpers/realtime-invalidation.bus';
import { RoleName } from '../common/enums/role.enum';
import { AuditLogsService } from '../audit-logs/audit-logs.service';
import { FirebaseService } from '../auth/firebase.service';

@Injectable()
export class UsersService {
  constructor(
    @InjectRepository(User)
    private readonly repo: Repository<User>,
    @InjectRepository(UserRoleAssignment)
    private readonly assignmentRepo: Repository<UserRoleAssignment>,
    private readonly dataSource: DataSource,
    private readonly auditLogsService: AuditLogsService,
    private readonly firebaseService: FirebaseService,
  ) {}

  private sanitizeUser(u: User) {
    const { passwordHash, ...rest } = u;
    return rest;
  }

  async findAll(user: AuthUser, search?: string) {
    const qb = this.repo
      .createQueryBuilder('u')
      .leftJoinAndSelect('u.assignments', 'a', 'a.deletedAt IS NULL')
      .where('u.deletedAt IS NULL')
      .orderBy('u.createdAt', 'DESC');

    if (search) {
      qb.andWhere('(u.fullName LIKE :q OR u.email LIKE :q OR u.username LIKE :q)', {
        q: `%${search}%`,
      });
    }

    if (!ScopeHelper.isSuperAdmin(user)) {
      if (user.activeAssignment.role === RoleName.VIEWER) {
        qb.andWhere('a.flatId = :activeFlatId', { activeFlatId: user.activeAssignment.flatId });
      } else {
      const distIds = user.assignments.map((a) => a.distributorId).filter(Boolean);
      const orgIds = user.assignments.map((a) => a.organisationId).filter(Boolean);
      const socIds = user.assignments.map((a) => a.societyId).filter(Boolean);
      if (socIds.length > 0) {
        qb.andWhere('a.societyId IN (:...socIds)', { socIds });
      } else if (orgIds.length > 0) {
        qb.andWhere('a.organisationId IN (:...orgIds)', { orgIds });
      } else if (distIds.length > 0) {
        qb.andWhere('a.distributorId IN (:...distIds)', { distIds });
      } else {
        qb.andWhere('u.id = :uid', { uid: user.userId });
      }
      }
    }

    const list = await qb.getMany();
    return list.map((u) => this.sanitizeUser(u));
  }

  async findResidentCount(user: AuthUser): Promise<{ count: number }> {
    const qb = this.assignmentRepo
      .createQueryBuilder('a')
      .innerJoin(User, 'u', 'u.id = a.userId')
      .where('a.deletedAt IS NULL')
      .andWhere('u.deletedAt IS NULL')
      .andWhere('a.role = :role', { role: RoleName.VIEWER })
      .andWhere('(a.towerId IS NOT NULL OR a.flatId IS NOT NULL)');

    if (!ScopeHelper.isSuperAdmin(user)) {
      const distIds = user.assignments.map((a) => a.distributorId).filter(Boolean);
      const orgIds = user.assignments.map((a) => a.organisationId).filter(Boolean);
      const socIds = user.assignments.map((a) => a.societyId).filter(Boolean);
      if (user.activeAssignment.role === RoleName.DISTRIBUTOR_ADMIN && distIds.length === 1) {
        qb.andWhere(
          '(a.distributorId = :distributorId OR a.societyId IN (SELECT s.id FROM societies s LEFT JOIN organisations o ON o.id = s.organisation_id WHERE s.deleted_at IS NULL AND (s.distributor_id = :distributorId OR o.distributor_id = :distributorId)))',
          { distributorId: distIds[0] },
        );
      } else if (socIds.length > 0) {
        qb.andWhere('a.societyId IN (:...socIds)', { socIds });
      } else if (orgIds.length > 0) {
        qb.andWhere('a.organisationId IN (:...orgIds)', { orgIds });
      } else if (distIds.length > 0) {
        qb.andWhere('a.distributorId IN (:...distIds)', { distIds });
      } else {
        return { count: 0 };
      }
    }

    const result = await qb
      .select('COUNT(DISTINCT a.userId)', 'count')
      .getRawOne<{ count: string }>();
    return { count: Number(result?.count ?? 0) };
  }

  async create(user: AuthUser, dto: any) {
    if (!dto.fullName || !dto.email || !dto.username || !dto.password || !dto.role) {
      throw new BadRequestException(
        'fullName, email, username, password, and role are required',
      );
    }

    ScopeHelper.assertCanAssignRole(user, dto.role as RoleName);

    const existing = await this.repo.findOne({
      where: [{ email: dto.email }, { username: dto.username }],
    });
    if (existing) {
      throw new ConflictException('Email or username already exists');
    }

    const passwordHash = await bcrypt.hash(dto.password, 10);

    const saved = await this.firebaseService.withIdentity(
      dto.email.toString().trim().toLowerCase(),
      dto.password.toString(),
      dto.fullName.toString().trim(),
      async (firebaseUid) =>
        this.dataSource.transaction(async (manager) => {
          const newUser = manager.create(User, {
            fullName: dto.fullName,
            email: dto.email.toString().trim().toLowerCase(),
            contactNumber: dto.contactNumber,
            username: dto.username,
            passwordHash,
            firebaseUid,
            isEnabled: dto.isEnabled ?? true,
            createdBy: user.username,
            updatedBy: user.username,
          });
          const createdUser = await manager.save(User, newUser);

          const assignment = manager.create(UserRoleAssignment, {
            userId: createdUser.id,
            role: dto.role,
            distributorId: dto.distributorId || null,
            organisationId: dto.organisationId || null,
            societyId: dto.societyId || null,
            towerId: dto.towerId || null,
            createdBy: user.username,
            updatedBy: user.username,
          });
          const createdAssignment = await manager.save(UserRoleAssignment, assignment);
          createdUser.assignments = [createdAssignment];
          return createdUser;
        }),
    );

    await this.auditLogsService.log({
      userId: user.userId,
      userName: user.username,
      actionType: 'CREATE',
      entityType: 'user',
      entityId: saved.id,
      distributorId: dto.distributorId,
      organisationId: dto.organisationId,
      societyId: dto.societyId,
      updatedValues: {
        id: saved.id,
        username: saved.username,
        email: saved.email,
        role: dto.role,
      },
    });

    return this.sanitizeUser(saved);
  }

  async updateStatus(user: AuthUser, id: string, isEnabled: boolean) {
    if (user.activeAssignment.role === RoleName.VIEWER) {
      throw new ForbiddenException('Residents cannot manage user accounts');
    }
    const existing = await this.repo.findOne({ where: { id, deletedAt: IsNull() } });
    if (!existing) throw new NotFoundException('User not found');
    const targetAssignments = await this.assignmentRepo.find({
      where: { userId: id, deletedAt: IsNull() },
    });
    if (!ScopeHelper.isSuperAdmin(user) && !targetAssignments.some((a) => {
      try {
        ScopeHelper.assertSocietyAccess(user, a.societyId || '', a.organisationId, a.distributorId);
        return true;
      } catch (_) {
        return false;
      }
    })) {
      throw new ForbiddenException('Access denied to this user');
    }

    const prev = { isEnabled: existing.isEnabled };
    existing.isEnabled = isEnabled;
    existing.updatedBy = user.username;
    const saved = await this.repo.save(existing);
    if (!isEnabled) {
      await RealtimeInvalidationBus.invalidateUser(saved.id);
    }

    await this.auditLogsService.log({
      userId: user.userId,
      userName: user.username,
      actionType: isEnabled ? 'ACTIVATE' : 'DEACTIVATE',
      entityType: 'user',
      entityId: saved.id,
      previousValues: prev,
      updatedValues: { isEnabled: saved.isEnabled },
    });

    return this.sanitizeUser(saved);
  }
}
