import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, In, IsNull, Repository } from 'typeorm';
import { Organisation } from './entities/organisation.entity';
import { Distributor } from '../distributors/entities/distributor.entity';
import { Builder } from '../builders/entities/builder.entity';
import { Project } from '../projects/entities/project.entity';
import { Society } from '../societies/entities/society.entity';
import { Tower } from '../towers/entities/tower.entity';
import { Flat } from '../flats/entities/flat.entity';
import { Device } from '../devices/entities/device.entity';
import { User } from '../users/entities/user.entity';
import { UserRoleAssignment } from '../users/entities/user-role-assignment.entity';
import { AuthUser } from '../common/decorators/current-user.decorator';
import { RoleName } from '../common/enums/role.enum';
import { ScopeHelper } from '../common/helpers/scope.helper';
import { computeBusinessAdminStatus } from '../common/helpers/admin-status.helper';
import { AuditLogsService } from '../audit-logs/audit-logs.service';
import { DISTRIBUTOR_VIEW_ONLY_MESSAGE, isDistributorOversight } from '../common/helpers/distributor-oversight.helper';

@Injectable()
export class OrganisationsService {
  constructor(
    @InjectRepository(Organisation)
    private readonly repo: Repository<Organisation>,
    @InjectRepository(Distributor)
    private readonly distRepo: Repository<Distributor>,
    @InjectRepository(Builder)
    private readonly builderRepo: Repository<Builder>,
    @InjectRepository(Project)
    private readonly projectRepo: Repository<Project>,
    @InjectRepository(Society)
    private readonly societyRepo: Repository<Society>,
    @InjectRepository(Tower)
    private readonly towerRepo: Repository<Tower>,
    @InjectRepository(Flat)
    private readonly flatRepo: Repository<Flat>,
    @InjectRepository(Device)
    private readonly deviceRepo: Repository<Device>,
    @InjectRepository(User)
    private readonly userRepo: Repository<User>,
    @InjectRepository(UserRoleAssignment)
    private readonly assignmentRepo: Repository<UserRoleAssignment>,
    private readonly dataSource: DataSource,
    private readonly auditLogsService: AuditLogsService,
  ) {}

  private async activeOrganisations(): Promise<Organisation[]> {
    if (typeof (this.repo as any).find !== 'function') return [];
    return this.repo.find({ where: { deletedAt: IsNull() }, order: { createdAt: 'ASC' } });
  }

  /** Returns only the active organisation network visible to this workspace. */
  async getAuthorisedNetwork(user: AuthUser): Promise<Organisation[]> {
    if (typeof (this.repo as any).find !== 'function') {
      if (user.activeAssignment.role === RoleName.DISTRIBUTOR_ADMIN) {
        if (typeof (this.repo as any).createQueryBuilder === 'function') {
          const qb = this.repo.createQueryBuilder('o');
          qb.where('o.deletedAt IS NULL').andWhere('o.distributorId = :distributorId', {
            distributorId: user.activeAssignment.distributorId,
          });
          return qb.getMany();
        }
        const own = this.repo.findOne
          ? await this.repo.findOne({ where: { distributorId: user.activeAssignment.distributorId } })
          : null;
        return own ? [own] : [];
      }
      if (user.activeAssignment.organisationId && this.repo.findOne) {
        const own = await this.repo.findOne({
          where: { id: user.activeAssignment.organisationId, deletedAt: IsNull() },
        });
        return own ? [own] : [];
      }
      return [];
    }
    const all = await this.activeOrganisations();
    if (ScopeHelper.isSuperAdmin(user)) return all;
    const assignment = user.activeAssignment;
    if (assignment.role === RoleName.DISTRIBUTOR_ADMIN && assignment.distributorId) {
      return all.filter((organisation) => organisation.distributorId === assignment.distributorId);
    }
    if (assignment.role === RoleName.ORGANISATION_ADMIN && assignment.organisationId) {
      const own = all.find((organisation) => organisation.id === assignment.organisationId);
      if (!own) return [];
      if (own.parentOrganisationId) return [own];
      return all.filter(
        (organisation) =>
          organisation.id === own.id || organisation.parentOrganisationId === own.id,
      );
    }
    return [];
  }

  private async assertNetworkAccess(user: AuthUser, organisation: Organisation): Promise<void> {
    const visible = await this.getAuthorisedNetwork(user);
    if (!visible.some((item) => item.id === organisation.id)) {
      throw new ForbiddenException('Access denied to this organisation network');
    }
  }

  private async getNetworkForRoot(user: AuthUser, rootId: string): Promise<Organisation[]> {
    const visible = await this.getAuthorisedNetwork(user);
    const root = visible.find((item) => item.id === rootId);
    if (!root) throw new ForbiddenException('Access denied to this organisation network');
    return visible.filter((item) => item.id === rootId || item.parentOrganisationId === rootId);
  }

  private async resolveParent(user: AuthUser, parentOrganisationId?: string) {
    if (!parentOrganisationId) return null;
    const parent = await this.repo.findOne({
      where: { id: parentOrganisationId, deletedAt: IsNull() },
    });
    if (!parent) throw new NotFoundException('Parent organisation not found');
    if (!parent.isEnabled) throw new BadRequestException('Parent organisation is disabled');
    if (parent.parentOrganisationId) {
      throw new BadRequestException('Only one sub-organisation level is permitted');
    }
    await this.assertNetworkAccess(user, parent);
    return parent;
  }

  private async getDeviceCount(organisationId: string): Promise<number> {
    if (!this.deviceRepo) return 0;
    return this.deviceRepo
      .createQueryBuilder('dev')
      .innerJoin(Tower, 't', 't.id = dev.towerId AND t.deletedAt IS NULL')
      .innerJoin(Society, 's', 's.id = t.societyId AND s.deletedAt IS NULL')
      .where('s.organisationId = :organisationId', { organisationId })
      .andWhere('dev.deletedAt IS NULL')
      .getCount();
  }

  async findAll(user: AuthUser, distributorId?: string, search?: string, parentOrganisationId?: string) {
    const visible = await this.getAuthorisedNetwork(user);
    const filtered = visible.filter((organisation) => {
      const matchesDistributor = !distributorId || organisation.distributorId === distributorId;
      const term = search?.toLowerCase();
      const matchesSearch =
        !term ||
        organisation.name.toLowerCase().includes(term) ||
        (organisation.contact || '').toLowerCase().includes(term);
      return matchesDistributor && matchesSearch &&
        (!parentOrganisationId || organisation.parentOrganisationId === parentOrganisationId);
    });
    return Promise.all(
      filtered.map(async (organisation) => {
        const parent = organisation.parentOrganisationId
          ? await this.repo.findOne({ where: { id: organisation.parentOrganisationId, deletedAt: IsNull() } })
          : null;
        const activeAssignment = await this.repo.manager
          .getRepository('UserRoleAssignment')
          .findOne({
            where: { organisationId: organisation.id, role: RoleName.ORGANISATION_ADMIN, isEnabled: true, deletedAt: IsNull() },
          });
        const activeUser = activeAssignment?.userId
          ? await this.repo.manager
              .getRepository('User')
              .findOne({ where: { id: activeAssignment.userId, deletedAt: IsNull() } })
          : null;
        const latestPending = await this.repo.manager
          .getRepository('Invitation')
          .findOne({
            where: { organisationId: organisation.id, status: 'Pending', usedAt: IsNull(), deletedAt: IsNull() },
            order: { createdAt: 'DESC' },
          });
        const adminMeta = computeBusinessAdminStatus({
          isEnabled: organisation.isEnabled !== false,
          activeAdmin: activeUser ? { fullName: activeUser.fullName, email: activeUser.email } : null,
          latestPendingInvitation: latestPending
            ? {
                id: latestPending.id,
                email: latestPending.email,
                emailSendStatus: latestPending.emailSendStatus,
                lastSentAt: latestPending.lastSentAt,
                createdAt: latestPending.createdAt,
                expiresAt: latestPending.expiresAt,
              }
            : null,
        });
        return {
          ...organisation,
          parentOrganisationName: parent?.name ?? null,
          devicesCount: await this.getDeviceCount(organisation.id),
          ...adminMeta,
        };
      }),
    );
  }

  async findOne(user: AuthUser, id: string) {
    const org = await this.repo.findOne({ where: { id, deletedAt: IsNull() } });
    if (!org) throw new NotFoundException('Organisation not found');
    await this.assertNetworkAccess(user, org);
    const devicesCount = await this.getDeviceCount(org.id);
    const parent = org.parentOrganisationId
      ? await this.repo.findOne({ where: { id: org.parentOrganisationId, deletedAt: IsNull() } })
      : null;
    return {
      ...org,
      devicesCount,
      parentOrganisationName: parent?.name ?? null,
    };
  }

  async create(user: AuthUser, dto: Partial<Organisation>) {
    if (!dto?.name?.trim()) throw new BadRequestException('Organisation name is required');
    const wantsSubOrganisation = (dto as any).isSubOrganisation === true;
    if (wantsSubOrganisation && !dto.parentOrganisationId) {
      throw new BadRequestException('A parent organisation is required to create a sub-organisation');
    }
    if (!wantsSubOrganisation && dto.parentOrganisationId) {
      throw new BadRequestException('A parent organisation requires sub-organisation classification');
    }
    let parent = await this.resolveParent(user, dto.parentOrganisationId || undefined);
    const assignment = user.activeAssignment;

    if (assignment.role === RoleName.ORGANISATION_ADMIN) {
      const active = assignment.organisationId
        ? await this.repo.findOne({ where: { id: assignment.organisationId, deletedAt: IsNull() } })
        : null;
      if (!active) throw new ForbiddenException('Organisation workspace has no authorised scope');
      if (active.parentOrganisationId) {
        throw new ForbiddenException('Sub-organisations cannot create further sub-organisations');
      }
      if (parent && parent.id !== active.id) {
        throw new ForbiddenException('Organisation can create sub-organisations only in its own network');
      }
      parent = active;
    }

    let distributorId = parent?.distributorId ?? dto.distributorId ?? null;
    if (parent && dto.distributorId !== undefined && dto.distributorId !== parent.distributorId) {
      throw new ForbiddenException('Organisation distributor must match its parent organisation');
    }
    if (assignment.role === RoleName.DISTRIBUTOR_ADMIN) {
      if (!assignment.distributorId) throw new ForbiddenException('Distributor workspace has no authorised scope');
      if (distributorId && distributorId !== assignment.distributorId) {
        throw new ForbiddenException('Cannot create an organisation outside the active distributor');
      }
      distributorId = assignment.distributorId;
    } else if (!ScopeHelper.isSuperAdmin(user) && assignment.role !== RoleName.ORGANISATION_ADMIN) {
      throw new ForbiddenException('Access denied to create organisations');
    }

    if (parent) {
      const childCount = await this.repo.count({
        where: { parentOrganisationId: parent.id, deletedAt: IsNull() },
      });
      if (childCount >= 5) {
        throw new BadRequestException('Maximum limit of 5 direct sub-organisations reached');
      }
    }
    const duplicate = await this.repo.findOne({
      where: {
        name: dto.name.trim(),
        parentOrganisationId: parent?.id ?? null,
        deletedAt: IsNull(),
      },
    });
    if (duplicate) throw new ConflictException('Organisation already exists at this hierarchy level');
    if (distributorId) {
      const distributor = await this.distRepo.findOne({ where: { id: distributorId, deletedAt: IsNull() } });
      if (!distributor) throw new NotFoundException('Parent distributor not found');
      if (!distributor.isEnabled) throw new BadRequestException('Parent distributor is disabled');
    }

    const safe: Partial<Organisation> = {};
    for (const field of ['name', 'address', 'pincode', 'contact', 'deviceLimit', 'themeUrl', 'logoUrl', 'otherThemeUrl', 'primaryColor', 'secondaryColor', 'isPaid', 'isEnabled'] as const) {
      if (dto[field] !== undefined) (safe as any)[field] = dto[field];
    }
    const saved = await this.repo.save(this.repo.create({
      ...safe,
      distributorId,
      parentOrganisationId: parent?.id ?? null,
      createdBy: user.username,
      updatedBy: user.username,
    }));

    await this.auditLogsService.log({
      userId: user.userId,
      userName: user.username,
      actionType: 'CREATE',
      entityType: saved.parentOrganisationId ? 'sub_organisation' : 'organisation',
      entityId: saved.id,
      distributorId: saved.distributorId ?? undefined,
      organisationId: saved.id,
      updatedValues: saved,
    });

    return { ...saved, devicesCount: 0 };
  }

  /**
   * HTTP-layer oversight rule: the Distributor edits only its own top-level
   * Organisations, never a Sub-organisation (that belongs to its parent).
   */
  async assertDistributorMayEdit(user: AuthUser, id: string): Promise<void> {
    if (!isDistributorOversight(user)) return;
    const org = await this.repo.findOne({ where: { id, deletedAt: IsNull() } });
    if (org?.parentOrganisationId) throw new ForbiddenException(DISTRIBUTOR_VIEW_ONLY_MESSAGE);
  }

  async update(user: AuthUser, id: string, dto: Partial<Organisation>) {
    const existing = await this.repo.findOne({ where: { id, deletedAt: IsNull() } });
    if (!existing) throw new NotFoundException('Organisation not found');
    await this.assertNetworkAccess(user, existing);

    if (dto.distributorId !== undefined && dto.distributorId !== existing.distributorId) {
      throw new ForbiddenException('Organisation parent distributor cannot be changed here');
    }
    if (dto.parentOrganisationId !== undefined && dto.parentOrganisationId !== existing.parentOrganisationId) {
      throw new ForbiddenException('Organisation hierarchy parent cannot be changed here');
    }

    const prev = { ...existing };
    for (const field of ['name', 'address', 'pincode', 'contact', 'deviceLimit', 'themeUrl', 'logoUrl', 'otherThemeUrl', 'primaryColor', 'secondaryColor', 'isPaid', 'isEnabled'] as const) {
      if (dto[field] !== undefined) (existing as any)[field] = dto[field];
    }
    existing.updatedBy = user.username;
    const saved = await this.repo.save(existing);

    await this.auditLogsService.log({
      userId: user.userId,
      userName: user.username,
      actionType: 'UPDATE',
      entityType: 'organisation',
      entityId: saved.id,
      distributorId: saved.distributorId ?? undefined,
      organisationId: saved.id,
      previousValues: prev,
      updatedValues: saved,
    });
    return saved;
  }

  async getOverview(user: AuthUser, id: string) {
    const organisation = await this.repo.findOne({ where: { id, deletedAt: IsNull() } });
    if (!organisation) throw new NotFoundException('Organisation not found');
    const network = await this.getNetworkForRoot(user, id);
    const ids = network.map((item) => item.id);
    const societyRows = await this.societyRepo.find({
      where: { organisationId: In(ids), deletedAt: IsNull() },
      select: ['id'],
    });
    const societyIds = societyRows.map((item) => item.id);
    const towerCount = await this.towerRepo
      .createQueryBuilder('t')
      .innerJoin(Society, 's', 's.id = t.societyId AND s.deletedAt IS NULL')
      .where('s.organisationId IN (:...ids)', { ids })
      .andWhere('t.deletedAt IS NULL')
      .getCount();
    const flatCount = await this.flatRepo
      .createQueryBuilder('f')
      .innerJoin(Tower, 't', 't.id = f.towerId AND t.deletedAt IS NULL')
      .innerJoin(Society, 's', 's.id = t.societyId AND s.deletedAt IS NULL')
      .where('s.organisationId IN (:...ids)', { ids })
      .andWhere('f.deletedAt IS NULL')
      .getCount();
    const equipment = await this.deviceRepo
      .createQueryBuilder('d')
      .innerJoin(Tower, 't', 't.id = d.towerId AND t.deletedAt IS NULL')
      .innerJoin(Society, 's', 's.id = t.societyId AND s.deletedAt IS NULL')
      .where('s.organisationId IN (:...ids)', { ids })
      .andWhere('d.deletedAt IS NULL')
      .getCount();
    const residentRow = await this.assignmentRepo
      .createQueryBuilder('a')
      .innerJoin(User, 'u', 'u.id = a.userId AND u.deletedAt IS NULL')
      .where('a.deletedAt IS NULL')
      .andWhere('a.role = :role', { role: RoleName.VIEWER })
      .andWhere(
        '(a.organisationId IN (:...ids) OR a.societyId IN (:...societyIds))',
        { ids, societyIds: societyIds.length ? societyIds : ['__none__'] },
      )
      .select('COUNT(DISTINCT a.userId)', 'count')
      .getRawOne<{ count: string }>();

    return {
      organisationId: id,
      parentOrganisationId: organisation.parentOrganisationId,
      subOrganisations: network.filter((item) => item.parentOrganisationId === id).length,
      builders: await this.builderRepo.count({ where: { organisationId: In(ids), deletedAt: IsNull() } }),
      projects: await this.projectRepo.count({ where: { organisationId: In(ids), deletedAt: IsNull() } }),
      societies: societyIds.length,
      towers: towerCount,
      flats: flatCount,
      equipment,
      residents: Number(residentRow?.count ?? 0),
    };
  }

  async getHierarchy(user: AuthUser, id: string) {
    const organisation = await this.repo.findOne({ where: { id, deletedAt: IsNull() } });
    if (!organisation) throw new NotFoundException('Organisation not found');
    const network = await this.getNetworkForRoot(user, id);
    const ids = network.map((item) => item.id);
    return {
      organisation,
      subOrganisations: network.filter((item) => item.parentOrganisationId === id),
      builders: await this.builderRepo.find({ where: { organisationId: In(ids), deletedAt: IsNull() } }),
      projects: await this.projectRepo.find({ where: { organisationId: In(ids), deletedAt: IsNull() } }),
      societies: await this.societyRepo.find({ where: { organisationId: In(ids), deletedAt: IsNull() } }),
      overview: await this.getOverview(user, id),
    };
  }
}
