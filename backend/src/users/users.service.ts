import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, IsNull, Repository } from 'typeorm';
import * as bcrypt from 'bcryptjs';
import { User } from './entities/user.entity';
import { UserRoleAssignment } from './entities/user-role-assignment.entity';
import { Organisation } from '../organisations/entities/organisation.entity';
import { AuthUser } from '../common/decorators/current-user.decorator';
import { ScopeHelper } from '../common/helpers/scope.helper';
import { RealtimeInvalidationBus } from '../common/helpers/realtime-invalidation.bus';
import { RoleName } from '../common/enums/role.enum';
import { AuditLogsService } from '../audit-logs/audit-logs.service';
import { FirebaseService } from '../auth/firebase.service';
import { Builder } from '../builders/entities/builder.entity';
import { Society } from '../societies/entities/society.entity';
import { ResidentMembership } from '../residential/entities/resident-membership.entity';
import { Flat } from '../flats/entities/flat.entity';
import { Tower } from '../towers/entities/tower.entity';

@Injectable()
export class UsersService {
  constructor(
    @InjectRepository(User)
    private readonly repo: Repository<User>,
    @InjectRepository(UserRoleAssignment)
    private readonly assignmentRepo: Repository<UserRoleAssignment>,
    @InjectRepository(Organisation)
    private readonly organisationRepo: Repository<Organisation>,
    @InjectRepository(Builder)
    private readonly builderRepo: Repository<Builder>,
    @InjectRepository(Society)
    private readonly societyRepo: Repository<Society>,
    private readonly dataSource: DataSource,
    private readonly auditLogsService: AuditLogsService,
    @Optional()
    private readonly firebaseService?: FirebaseService,
  ) {
    // Support legacy 4-arg positional test construction: (userRepo, assignRepo, dataSource, auditLogsService)
    if (
      organisationRepo &&
      typeof (organisationRepo as unknown as DataSource).transaction === 'function' &&
      builderRepo &&
      typeof (builderRepo as unknown as AuditLogsService).log === 'function'
    ) {
      this.dataSource = organisationRepo as unknown as DataSource;
      this.auditLogsService = builderRepo as unknown as AuditLogsService;
      this.organisationRepo = undefined as unknown as Repository<Organisation>;
      this.builderRepo = undefined as unknown as Repository<Builder>;
    }
  }

  private sanitizeUser(u: User) {
    const { passwordHash, firebaseUid, ...rest } = u;
    return rest;
  }

  async findAll(user: AuthUser, search?: string, towerId?: string, societyId?: string, excludeResidents = false) {
    const qb = this.repo
      .createQueryBuilder('u')
      .leftJoinAndSelect('u.assignments', 'a', 'a.deletedAt IS NULL')
      .where('u.deletedAt IS NULL')
      .orderBy('u.createdAt', 'DESC');

    if (search) {
      qb.andWhere('(LOWER(u.fullName) LIKE LOWER(:q) OR LOWER(u.email) LIKE LOWER(:q) OR LOWER(u.username) LIKE LOWER(:q))', {
        q: `%${search}%`,
      });
    }
    if (towerId) qb.andWhere('a.towerId = :towerId', { towerId });
    if (societyId) qb.andWhere('a.societyId = :societyId', { societyId });
    if (excludeResidents) qb.andWhere('a.role <> :residentRole', { residentRole: RoleName.VIEWER });

    if (!ScopeHelper.isSuperAdmin(user)) {
      if (user.activeAssignment.role === RoleName.VIEWER) {
        qb.andWhere('a.flatId = :activeFlatId', { activeFlatId: user.activeAssignment.flatId });
      } else {
      const distIds = user.assignments.map((a) => a.distributorId).filter(Boolean);
      const orgIds = user.assignments.map((a) => a.organisationId).filter(Boolean);
      const socIds = user.assignments.map((a) => a.societyId).filter(Boolean);
      const builderIds = user.assignments.map((a) => a.builderId).filter(Boolean);
      if (socIds.length > 0) {
        qb.andWhere('a.societyId IN (:...socIds)', { socIds });
      } else if (builderIds.length > 0) {
        qb.andWhere('a.builderId IN (:...builderIds)', { builderIds });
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

  /**
   * Resident metrics from resident memberships (not role assignments).
   * `count`/`residents` = distinct users with an Approved, email-verified, non-deleted
   * membership on a live flat; `memberships` = such memberships; `occupiedFlats` =
   * distinct flats holding one; `pendingApprovals` = verified requests awaiting approval.
   * Rejected, revoked/deleted and pending memberships never count as residents.
   * Scope follows the active workspace only; an explicit society/tower is access-checked.
   */
  async findResidentCount(user: AuthUser, societyId?: string, towerId?: string): Promise<{ count: number; residents: number; memberships: number; occupiedFlats: number; pendingApprovals: number }> {
    const empty = { count: 0, residents: 0, memberships: 0, occupiedFlats: 0, pendingApprovals: 0 };
    const base = () => this.dataSource.getRepository(ResidentMembership)
      .createQueryBuilder('m')
      .innerJoin(User, 'u', 'u.id = m.userId AND u.deletedAt IS NULL')
      .innerJoin(Society, 's', 's.id = m.societyId AND s.deletedAt IS NULL')
      .innerJoin(Flat, 'f', 'f.id = m.flatId AND f.deletedAt IS NULL')
      .where('m.deletedAt IS NULL')
      .andWhere('m.emailVerified = :verified', { verified: true });

    const scope: { clause: string; params: Record<string, unknown> } | null | 'none' = (() => {
      if (ScopeHelper.isSuperAdmin(user)) return null;
      const a = user.activeAssignment;
      switch (a.role) {
        case RoleName.DISTRIBUTOR_ADMIN:
          return a.distributorId ? {
            clause: '(s.distributorId = :scopeId OR s.organisationId IN (SELECT id FROM organisations WHERE distributor_id = :scopeId AND deleted_at IS NULL) OR s.builderId IN (SELECT id FROM builders WHERE distributor_id = :scopeId AND deleted_at IS NULL))',
            params: { scopeId: a.distributorId },
          } : 'none';
        case RoleName.ORGANISATION_ADMIN:
          return a.organisationId ? {
            clause: '(s.organisationId = :scopeId OR s.organisationId IN (SELECT id FROM organisations WHERE parent_organisation_id = :scopeId AND deleted_at IS NULL) OR s.builderId IN (SELECT id FROM builders WHERE deleted_at IS NULL AND (organisation_id = :scopeId OR organisation_id IN (SELECT id FROM organisations WHERE parent_organisation_id = :scopeId AND deleted_at IS NULL))))',
            params: { scopeId: a.organisationId },
          } : 'none';
        case RoleName.BUILDER_ADMIN:
        case RoleName.SUBBUILDER_ADMIN:
          return a.builderId ? {
            clause: '(s.builderId = :scopeId OR s.builderId IN (SELECT id FROM builders WHERE parent_builder_id = :scopeId AND deleted_at IS NULL))',
            params: { scopeId: a.builderId },
          } : 'none';
        default:
          return a.societyId ? { clause: 's.id = :scopeId', params: { scopeId: a.societyId } } : 'none';
      }
    })();
    if (scope === 'none') return empty;

    if (societyId) {
      const society = await this.dataSource.getRepository(Society).findOne({ where: { id: societyId, deletedAt: IsNull() } });
      if (!society) throw new NotFoundException('Society not found');
      ScopeHelper.assertSocietyAccess(user, society.id, society.organisationId, society.distributorId, society.builderId);
    }
    if (towerId) {
      const tower = await this.dataSource.getRepository(Tower).findOne({ where: { id: towerId, deletedAt: IsNull() } });
      if (!tower) throw new NotFoundException('Tower not found');
      const society = await this.dataSource.getRepository(Society).findOne({ where: { id: tower.societyId, deletedAt: IsNull() } });
      if (!society) throw new NotFoundException('Society not found');
      ScopeHelper.assertSocietyAccess(user, society.id, society.organisationId, society.distributorId, society.builderId);
    }

    const scoped = (status: string) => {
      const qb = base().andWhere('m.status = :status', { status });
      if (scope) qb.andWhere(scope.clause, scope.params);
      if (societyId) qb.andWhere('m.societyId = :requestedSocietyId', { requestedSocietyId: societyId });
      if (towerId) qb.andWhere('m.towerId = :requestedTowerId', { requestedTowerId: towerId });
      return qb;
    };

    const approved = await scoped('Approved')
      .select('COUNT(DISTINCT m.userId)', 'residents')
      .addSelect('COUNT(m.id)', 'memberships')
      .addSelect('COUNT(DISTINCT m.flatId)', 'occupiedFlats')
      .getRawOne<{ residents: string; memberships: string; occupiedFlats: string }>();
    const pending = await scoped('Pending Approval')
      .select('COUNT(m.id)', 'pending')
      .getRawOne<{ pending: string }>();
    const residents = Number(approved?.residents ?? 0);
    return {
      count: residents,
      residents,
      memberships: Number(approved?.memberships ?? 0),
      occupiedFlats: Number(approved?.occupiedFlats ?? 0),
      pendingApprovals: Number(pending?.pending ?? 0),
    };
  }

  async create(user: AuthUser, dto: any) {
    if (!dto.fullName || !dto.email || !dto.username || !dto.password || !dto.role) {
      throw new BadRequestException(
        'fullName, email, username, password, and role are required',
      );
    }

    ScopeHelper.assertCanAssignRole(user, dto.role as RoleName);

    let assignmentDistributorId = dto.distributorId || null;
    let assignmentOrganisationId = dto.organisationId || null;
    let assignmentBuilderId = dto.builderId || null;
    if (dto.role === RoleName.ORGANISATION_ADMIN) {
      if (!dto.organisationId) throw new BadRequestException('organisationId is required for organisation administrators');
      const organisation = await this.organisationRepo.findOne({
        where: { id: dto.organisationId, deletedAt: IsNull() },
      });
      if (!organisation) throw new NotFoundException('Organisation not found');
      if (!ScopeHelper.isSuperAdmin(user)) {
        if (user.activeAssignment.role === RoleName.DISTRIBUTOR_ADMIN &&
            organisation.distributorId !== user.activeAssignment.distributorId) {
          throw new ForbiddenException('Cannot assign an administrator outside the active distributor');
        }
        if (user.activeAssignment.role === RoleName.ORGANISATION_ADMIN &&
            organisation.id !== user.activeAssignment.organisationId &&
            organisation.parentOrganisationId !== user.activeAssignment.organisationId) {
          throw new ForbiddenException('Cannot assign an administrator outside the organisation network');
        }
      }
      if (dto.distributorId && dto.distributorId !== organisation.distributorId) {
        throw new ForbiddenException('Organisation administrator distributor scope is inconsistent');
      }
      assignmentDistributorId = organisation.distributorId;
    }
    if (dto.role === RoleName.BUILDER_ADMIN || dto.role === RoleName.SUBBUILDER_ADMIN) {
      if (!dto.builderId) throw new BadRequestException('builderId is required for builder administrators');
      const builder = await this.builderRepo.findOne({ where: { id: dto.builderId, deletedAt: IsNull() } });
      if (!builder) throw new NotFoundException('Builder not found');
      if (dto.role === RoleName.BUILDER_ADMIN && builder.parentBuilderId) throw new BadRequestException('builder_admin must belong to a lead Builder');
      if (dto.role === RoleName.SUBBUILDER_ADMIN && !builder.parentBuilderId) throw new BadRequestException('subbuilder_admin must belong to a Sub-builder');
      if (!ScopeHelper.isSuperAdmin(user)) {
        const allowed = (user.activeAssignment.role === RoleName.DISTRIBUTOR_ADMIN && user.activeAssignment.distributorId === builder.distributorId) ||
          (user.activeAssignment.role === RoleName.ORGANISATION_ADMIN && user.activeAssignment.organisationId === builder.organisationId) ||
          (user.activeAssignment.role === RoleName.BUILDER_ADMIN && builder.parentBuilderId === user.activeAssignment.builderId);
        if (!allowed) throw new ForbiddenException('Cannot assign a builder administrator outside the active network');
      }
      assignmentDistributorId = builder.distributorId;
      assignmentOrganisationId = builder.organisationId;
      assignmentBuilderId = builder.id;
    }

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
            distributorId: assignmentDistributorId,
            organisationId: assignmentOrganisationId,
            builderId: assignmentBuilderId,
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
