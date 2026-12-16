import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, IsNull, Repository } from 'typeorm';
import { randomUUID } from 'crypto';
import { Project } from './entities/project.entity';
import { ProjectHandoverRequest } from './entities/project-handover-request.entity';
import { ProjectHandoverHistory } from './entities/project-handover-history.entity';
import { Organisation } from '../organisations/entities/organisation.entity';
import { Builder } from '../builders/entities/builder.entity';
import { AuthUser } from '../common/decorators/current-user.decorator';
import { RoleName } from '../common/enums/role.enum';
import { ScopeHelper } from '../common/helpers/scope.helper';
import { AuditLogsService } from '../audit-logs/audit-logs.service';

@Injectable()
export class ProjectHandoverService {
  constructor(
    @InjectRepository(ProjectHandoverRequest) private readonly requests: Repository<ProjectHandoverRequest>,
    @InjectRepository(ProjectHandoverHistory) private readonly history: Repository<ProjectHandoverHistory>,
    @InjectRepository(Project) private readonly projects: Repository<Project>,
    @InjectRepository(Organisation) private readonly organisations: Repository<Organisation>,
    @InjectRepository(Builder) private readonly builders: Repository<Builder>,
    private readonly dataSource: DataSource,
    private readonly audit: AuditLogsService,
  ) {}

  private async project(id: string) {
    const p = await this.projects.findOne({ where: { id, deletedAt: IsNull() } });
    if (!p) throw new NotFoundException('Project not found');
    return p;
  }

  private async owner(user: AuthUser, p: Project) {
    if (ScopeHelper.isSuperAdmin(user)) return;
    const a = user.activeAssignment;
    if (a.role === RoleName.DISTRIBUTOR_ADMIN) {
      const owner = p.builderId
        ? await this.builders.findOne({ where: { id: p.builderId, deletedAt: IsNull() } })
        : p.organisationId
          ? await this.organisations.findOne({ where: { id: p.organisationId, deletedAt: IsNull() } })
          : null;
      if (!a.distributorId || owner?.distributorId !== a.distributorId)
        throw new ForbiddenException('Project is outside the network');
      return;
    }
    const allowed =
      (a.role === RoleName.ORGANISATION_ADMIN && p.organisationId === a.organisationId) ||
      ((a.role === RoleName.BUILDER_ADMIN || a.role === RoleName.SUBBUILDER_ADMIN) && p.builderId === a.builderId);
    if (!allowed) throw new ForbiddenException('Only the current project owner may request handover');
  }

  private async targetNetwork(user: AuthUser, organisationId?: string, builderId?: string) {
    if ((organisationId ? 1 : 0) + (builderId ? 1 : 0) !== 1) throw new BadRequestException('Exactly one target Organisation or Builder is required');
    if (organisationId) {
      const org = await this.organisations.findOne({ where: { id: organisationId, deletedAt: IsNull() } });
      if (!org) throw new NotFoundException('Target Organisation not found');
      if (!ScopeHelper.isSuperAdmin(user) && user.activeAssignment.role !== RoleName.DISTRIBUTOR_ADMIN) throw new ForbiddenException('Target selection requires a parent administrator');
      if (!ScopeHelper.isSuperAdmin(user) && org.distributorId !== user.activeAssignment.distributorId) throw new ForbiddenException('Target is outside the network');
      return { type: 'organisation', id: org.id, distributorId: org.distributorId };
    }
    const builder = await this.builders.findOne({ where: { id: builderId!, deletedAt: IsNull() } });
    if (!builder) throw new NotFoundException('Target Builder not found');
    if (!ScopeHelper.isSuperAdmin(user) && builder.distributorId !== user.activeAssignment.distributorId && builder.id !== user.activeAssignment.builderId) throw new ForbiddenException('Target is outside the network');
    return { type: 'builder', id: builder.id, distributorId: builder.distributorId };
  }

  async list(user: AuthUser, projectId?: string) {
    if (projectId) await this.owner(user, await this.project(projectId));
    const qb = this.requests.createQueryBuilder('r').where('1 = 1').orderBy('r.createdAt', 'DESC');
    if (!ScopeHelper.isSuperAdmin(user)) {
      const a = user.activeAssignment;
      if (a.role === RoleName.DISTRIBUTOR_ADMIN && a.distributorId) {
        qb.leftJoin(Organisation, 'so', 'so.id = r.sourceOrganisationId AND so.deletedAt IS NULL')
          .leftJoin(Organisation, 'destOrg', 'destOrg.id = r.targetOrganisationId AND destOrg.deletedAt IS NULL')
          .leftJoin(Builder, 'sb', 'sb.id = r.sourceBuilderId AND sb.deletedAt IS NULL')
          .leftJoin(Builder, 'destBuilder', 'destBuilder.id = r.targetBuilderId AND destBuilder.deletedAt IS NULL')
          .andWhere('(so.distributorId = :network OR sb.distributorId = :network) AND (destOrg.distributorId = :network OR destBuilder.distributorId = :network)', { network: a.distributorId });
      } else if (a.role === RoleName.ORGANISATION_ADMIN && a.organisationId) {
        qb.andWhere('(r.sourceOrganisationId = :org OR r.targetOrganisationId = :org)', { org: a.organisationId });
      } else if ((a.role === RoleName.BUILDER_ADMIN || a.role === RoleName.SUBBUILDER_ADMIN) && a.builderId) {
        qb.andWhere('(r.sourceBuilderId = :builder OR r.targetBuilderId = :builder)', { builder: a.builderId });
      } else {
        throw new ForbiddenException('No active handover workspace');
      }
    }
    if (projectId) qb.andWhere('r.projectId = :projectId', { projectId });
    return qb.getMany();
  }

  async request(user: AuthUser, dto: any) {
    const p = await this.project(dto.projectId); await this.owner(user, p);
    const target = await this.targetNetwork(user, dto.targetOrganisationId, dto.targetBuilderId);
    const existing = await this.requests.findOne({ where: { idempotencyKey: dto.idempotencyKey } });
    if (existing) {
      if (existing.requestedByUserId !== user.userId || existing.projectId !== p.id ||
          existing.targetOrganisationId !== (dto.targetOrganisationId ?? null) ||
          existing.targetBuilderId !== (dto.targetBuilderId ?? null))
        throw new ConflictException('Request key already used');
      return existing;
    }
    const sameCurrent = (target.type === 'organisation' && p.organisationId === target.id) || (target.type === 'builder' && p.builderId === target.id);
    if (sameCurrent) throw new ConflictException('Project already belongs to the target owner');
    return this.requests.save(this.requests.create({ projectId: p.id, sourceOrganisationId: p.organisationId, sourceBuilderId: p.builderId, targetOrganisationId: target.type === 'organisation' ? target.id : null, targetBuilderId: target.type === 'builder' ? target.id : null, requestedByUserId: user.userId, status: 'Pending', reason: dto.reason ?? null, idempotencyKey: dto.idempotencyKey, createdBy: user.username, updatedBy: user.username }));
  }

  async accept(user: AuthUser, id: string) {
    return this.dataSource.transaction(async manager => {
      const request = await manager.findOne(ProjectHandoverRequest, { where: { id } });
      if (!request) throw new NotFoundException('Handover request not found');
      if (request.status !== 'Pending') throw new ConflictException('Handover request is no longer pending');
      const p = await manager.findOne(Project, { where: { id: request.projectId, deletedAt: IsNull() } });
      if (!p) throw new NotFoundException('Project not found');
      const targetOrg = request.targetOrganisationId ? await manager.findOne(Organisation, { where: { id: request.targetOrganisationId, deletedAt: IsNull() } }) : null;
      const targetBuilder = request.targetBuilderId ? await manager.findOne(Builder, { where: { id: request.targetBuilderId, deletedAt: IsNull() } }) : null;
      if (!targetOrg && !targetBuilder) throw new NotFoundException('Handover target not found');
      if (!ScopeHelper.isSuperAdmin(user) && user.activeAssignment.role !== RoleName.DISTRIBUTOR_ADMIN && user.activeAssignment.role !== RoleName.ORGANISATION_ADMIN && user.activeAssignment.role !== RoleName.BUILDER_ADMIN && user.activeAssignment.role !== RoleName.SUBBUILDER_ADMIN) throw new ForbiddenException('Only an authorized target administrator may accept');
      if (!ScopeHelper.isSuperAdmin(user) && user.activeAssignment.distributorId !== (targetOrg?.distributorId ?? targetBuilder?.distributorId)) throw new ForbiddenException('Target is outside the active network');
      if (!ScopeHelper.isSuperAdmin(user) && targetOrg && user.activeAssignment.role === RoleName.ORGANISATION_ADMIN && user.activeAssignment.organisationId !== targetOrg.id) throw new ForbiddenException('Only the target Organisation administrator may accept');
      if (!ScopeHelper.isSuperAdmin(user) && targetBuilder && (user.activeAssignment.role === RoleName.BUILDER_ADMIN || user.activeAssignment.role === RoleName.SUBBUILDER_ADMIN) && user.activeAssignment.builderId !== targetBuilder.id) throw new ForbiddenException('Only the target Builder administrator may accept');
      if (p.organisationId !== request.sourceOrganisationId || p.builderId !== request.sourceBuilderId)
        throw new ConflictException('The project owner has changed');
      if (!ScopeHelper.isSuperAdmin(user)) {
        const a = user.activeAssignment;
        if (a.role === RoleName.DISTRIBUTOR_ADMIN) await this.owner(user, p);
        if (a.role === RoleName.ORGANISATION_ADMIN && !targetOrg)
          throw new ForbiddenException('Only the target administrator may accept');
        if ((a.role === RoleName.BUILDER_ADMIN || a.role === RoleName.SUBBUILDER_ADMIN) && !targetBuilder)
          throw new ForbiddenException('Only the target administrator may accept');
      }
      const before = { organisationId: p.organisationId, builderId: p.builderId };
      p.organisationId = request.targetOrganisationId; p.builderId = request.targetBuilderId; p.updatedBy = user.username;
      await manager.save(p);
      request.acceptedByUserId = user.userId; request.acceptedAt = new Date(); request.completedAt = request.acceptedAt; request.status = 'Completed'; request.updatedBy = user.username;
      await manager.save(request);
      await manager.save(manager.create(ProjectHandoverHistory, { id: randomUUID(), handoverRequestId: request.id, entityType: 'project', entityId: p.id, beforeOwnerType: before.organisationId ? 'organisation' : 'builder', beforeOwnerId: before.organisationId ?? before.builderId, afterOwnerType: request.targetOrganisationId ? 'organisation' : 'builder', afterOwnerId: request.targetOrganisationId ?? request.targetBuilderId, changedByUserId: user.userId, auditSnapshot: JSON.stringify({ before, after: { organisationId: p.organisationId, builderId: p.builderId } }) }));
      await this.audit.log({ userId: user.userId, userName: user.username, actionType: 'PROJECT_HANDOVER_COMPLETED', entityType: 'project', entityId: p.id, organisationId: p.organisationId ?? undefined, updatedValues: { requestId: request.id, before, after: { organisationId: p.organisationId, builderId: p.builderId } } });
      return { request, project: p };
    });
  }
}
