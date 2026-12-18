import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, Repository } from 'typeorm';
import { Project } from './entities/project.entity';
import { Organisation } from '../organisations/entities/organisation.entity';
import { Builder } from '../builders/entities/builder.entity';
import { AuthUser } from '../common/decorators/current-user.decorator';
import { AuditLogsService } from '../audit-logs/audit-logs.service';
import { ScopeHelper } from '../common/helpers/scope.helper';
import { RoleName } from '../common/enums/role.enum';

const EDITABLE_FIELDS = [
  'name', 'code', 'description', 'address', 'city', 'state', 'pinCode', 'status',
] as const;

@Injectable()
export class ProjectsService {
  constructor(
    @InjectRepository(Project)
    private readonly repo: Repository<Project>,
    private readonly auditLogsService: AuditLogsService,
    @InjectRepository(Organisation)
    private readonly orgRepo?: Repository<Organisation>,
    @InjectRepository(Builder)
    private readonly builderRepo?: Repository<Builder>,
  ) {}

  /** Lists projects whose owning organisation or builder is in the active scope. */
  async findAll(user: AuthUser, organisationId?: string, builderId?: string) {
    const qb = this.repo
      .createQueryBuilder('p')
      .leftJoin(Organisation, 'o', 'o.id = p.organisationId')
      .leftJoin(Builder, 'b', 'b.id = p.builderId')
      .where('p.deletedAt IS NULL')
      .orderBy('p.createdAt', 'DESC');

    if (!ScopeHelper.isSuperAdmin(user)) {
      const a = user.activeAssignment;
      if (a.role === RoleName.DISTRIBUTOR_ADMIN && a.distributorId) {
        qb.andWhere('(o.distributorId = :scopeDist OR b.distributorId = :scopeDist)', {
          scopeDist: a.distributorId,
        });
      } else if (a.role === RoleName.ORGANISATION_ADMIN && a.organisationId) {
        qb.andWhere('(p.organisationId = :scopeOrg OR p.organisationId IN (SELECT id FROM organisations WHERE parent_organisation_id = :scopeOrg AND deleted_at IS NULL) OR b.organisationId = :scopeOrg OR b.organisationId IN (SELECT id FROM organisations WHERE parent_organisation_id = :scopeOrg AND deleted_at IS NULL))', {
          scopeOrg: a.organisationId,
        });
      } else if ((a.role === RoleName.BUILDER_ADMIN || a.role === RoleName.SUBBUILDER_ADMIN) && a.builderId) {
        qb.andWhere(a.role === RoleName.BUILDER_ADMIN
          ? '(p.builderId = :scopeBuilder OR p.builderId IN (SELECT id FROM builders WHERE parent_builder_id = :scopeBuilder AND deleted_at IS NULL))'
          : 'p.builderId = :scopeBuilder', { scopeBuilder: a.builderId });
      } else {
        throw new ForbiddenException('Access denied to projects');
      }
    }
    if (organisationId) {
      qb.andWhere(
        '(p.organisationId = :organisationId OR p.organisationId IN (SELECT id FROM organisations WHERE parent_organisation_id = :organisationId AND deleted_at IS NULL))',
        { organisationId },
      );
    }
    if (builderId) qb.andWhere('p.builderId = :builderId', { builderId });
    return qb.getMany();
  }

  /** Creates a project under an organisation and/or builder the user may manage. */
  async create(user: AuthUser, dto: Partial<Project>) {
    if (!dto?.name?.trim()) throw new BadRequestException('Project name is required');
    const organisationId = dto.organisationId ?? null;
    const builderId = dto.builderId ?? null;
    if (!organisationId && !builderId) {
      throw new BadRequestException('A project must belong to an organisation or a builder');
    }

    const org = organisationId
      ? await this.orgRepo?.findOne({ where: { id: organisationId, deletedAt: IsNull() } })
      : null;
    if (organisationId && !org) throw new NotFoundException('Organisation not found');
    const builder = builderId
      ? await this.builderRepo?.findOne({ where: { id: builderId, deletedAt: IsNull() } })
      : null;
    if (builderId && !builder) throw new NotFoundException('Builder not found');

    if (!ScopeHelper.isSuperAdmin(user)) {
      const a = user.activeAssignment;
      const inScope = (distId?: string | null, orgId?: string | null, targetBuilderId?: string | null, parentBuilderId?: string | null) =>
        (a.role === RoleName.DISTRIBUTOR_ADMIN && !!distId && distId === a.distributorId) ||
        (a.role === RoleName.ORGANISATION_ADMIN && !!orgId && orgId === a.organisationId) ||
        ((a.role === RoleName.BUILDER_ADMIN || a.role === RoleName.SUBBUILDER_ADMIN) && (targetBuilderId === a.builderId || (a.role === RoleName.BUILDER_ADMIN && parentBuilderId === a.builderId)));
      if (org && !inScope(org.distributorId, org.id)) {
        throw new ForbiddenException('Organisation is outside your network');
      }
      if (builder && !inScope(builder.distributorId, builder.organisationId, builder.id, builder.parentBuilderId)) {
        throw new ForbiddenException('Builder is outside your network');
      }
    }

    const safe: Partial<Project> = {};
    for (const f of EDITABLE_FIELDS) if (dto[f] !== undefined) (safe as any)[f] = dto[f];

    const entity = this.repo.create({
      ...safe,
      organisationId,
      builderId,
      createdBy: user.username,
      updatedBy: user.username,
    });
    const saved = await this.repo.save(entity);
    await this.auditLogsService.log({
      userId: user.userId,
      userName: user.username,
      actionType: 'CREATE',
      entityType: 'project',
      entityId: saved.id,
      organisationId: saved.organisationId ?? undefined,
      distributorId: org?.distributorId ?? builder?.distributorId ?? undefined,
      updatedValues: saved,
    });
    return saved;
  }

  async update(user: AuthUser, id: string, dto: Partial<Project>) {
    const existing = await this.repo.findOne({ where: { id, deletedAt: IsNull() } });
    if (!existing) throw new NotFoundException('Project not found');
    const ownerChanged = dto.organisationId !== undefined && dto.organisationId !== existing.organisationId || dto.builderId !== undefined && dto.builderId !== existing.builderId;
    if (ownerChanged) throw new ForbiddenException('Project ownership cannot be changed after creation');
    const org = existing.organisationId ? await this.orgRepo?.findOne({ where: { id: existing.organisationId, deletedAt: IsNull() } }) : null;
    const builder = existing.builderId ? await this.builderRepo?.findOne({ where: { id: existing.builderId, deletedAt: IsNull() } }) : null;
    if (!ScopeHelper.isSuperAdmin(user)) {
      const a = user.activeAssignment;
      const allowed = a.role === RoleName.DISTRIBUTOR_ADMIN && ((org?.distributorId ?? builder?.distributorId) === a.distributorId) ||
        a.role === RoleName.ORGANISATION_ADMIN && org?.id === a.organisationId ||
        (a.role === RoleName.BUILDER_ADMIN || a.role === RoleName.SUBBUILDER_ADMIN) && (builder?.id === a.builderId || (a.role === RoleName.BUILDER_ADMIN && builder?.parentBuilderId === a.builderId));
      if (!allowed) throw new ForbiddenException('Project is outside your active workspace');
    }
    for (const field of EDITABLE_FIELDS) if (dto[field] !== undefined) (existing as any)[field] = dto[field];
    existing.updatedBy = user.username;
    return this.repo.save(existing);
  }
}
