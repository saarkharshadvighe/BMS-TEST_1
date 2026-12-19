import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AuditLog } from './entities/audit-log.entity';
import { AuthUser } from '../common/decorators/current-user.decorator';
import { ScopeHelper } from '../common/helpers/scope.helper';
import { businessScopeSql } from '../common/helpers/network.helper';

@Injectable()
export class AuditLogsService {
  constructor(
    @InjectRepository(AuditLog)
    private readonly repo: Repository<AuditLog>,
  ) {}

  private sanitize(obj: unknown): string | null {
    if (!obj) return null;
    const sensitive = ['password', 'passwordHash', 'token', 'secret', 'accessToken'];
    const clone = JSON.parse(JSON.stringify(obj));
    const strip = (node: any) => {
      if (node && typeof node === 'object') {
        for (const key of Object.keys(node)) {
          if (sensitive.includes(key)) {
            delete node[key];
          } else {
            strip(node[key]);
          }
        }
      }
    };
    strip(clone);
    return JSON.stringify(clone);
  }

  async log(params: {
    userId?: string;
    userName?: string;
    actionType: string;
    entityType: string;
    entityId?: string;
    distributorId?: string;
    organisationId?: string;
    societyId?: string;
    previousValues?: unknown;
    updatedValues?: unknown;
  }): Promise<AuditLog> {
    const entry = this.repo.create({
      userId: params.userId,
      userName: params.userName,
      actionType: params.actionType,
      entityType: params.entityType,
      entityId: params.entityId,
      distributorId: params.distributorId,
      organisationId: params.organisationId,
      societyId: params.societyId,
      previousValues: this.sanitize(params.previousValues),
      updatedValues: this.sanitize(params.updatedValues),
    });
    return this.repo.save(entry);
  }

  async findAll(user: AuthUser, entityType?: string, limit = 100, societyId?: string, organisationId?: string, entityId?: string): Promise<AuditLog[]> {
    const qb = this.repo.createQueryBuilder('log').orderBy('log.createdAt', 'DESC').take(limit);
    if (entityType) {
      qb.andWhere('log.entityType = :entityType', { entityType });
    }
    if (societyId) {
      qb.andWhere('log.societyId = :selectedSocietyId', { selectedSocietyId: societyId });
    }
    if (organisationId) {
      qb.andWhere(
        '(log.organisationId = :selectedOrganisationId OR log.organisationId IN (SELECT id FROM organisations WHERE parent_organisation_id = :selectedOrganisationId AND deleted_at IS NULL))',
        { selectedOrganisationId: organisationId },
      );
    }
    if (entityId) qb.andWhere('log.entityId = :selectedEntityId', { selectedEntityId: entityId });
    if (!ScopeHelper.isSuperAdmin(user)) {
      const distIds = user.assignments.map((a) => a.distributorId).filter(Boolean);
      const orgIds = user.assignments.map((a) => a.organisationId).filter(Boolean);
      const socIds = user.assignments.map((a) => a.societyId).filter(Boolean);
      if (user.activeAssignment.role === 'viewer') {
        qb.andWhere('log.userId = :uid OR (log.entityType = :complaintType AND log.entityId IN (SELECT c.id FROM complaints c WHERE c.resident_id = :uid AND c.deleted_at IS NULL))', {
          uid: user.userId,
          complaintType: 'complaint',
        });
      } else if (businessScopeSql(user.activeAssignment)) {
        // Business administrators: activity anywhere in their own branch (the
        // Distributor's whole network by real chain), never siblings. A builder
        // admin's assignment also carries organisationId, which previously
        // exposed the whole organisation's activity.
        const scope = businessScopeSql(user.activeAssignment)!;
        const distributorClause = user.activeAssignment.role === 'distributor_admin' ? 'log.distributorId = :scopeId OR ' : '';
        qb.andWhere(
          `(${distributorClause}log.organisationId IN (${scope.organisations}) OR log.societyId IN (${scope.societies}) OR log.entityId IN (${scope.builders}))`,
          scope.params,
        );
      } else if (socIds.length > 0) {
        qb.andWhere('log.societyId IN (:...socIds)', { socIds });
      } else if (orgIds.length > 0) {
        qb.andWhere('log.organisationId IN (:...orgIds)', { orgIds });
      } else if (distIds.length > 0) {
        qb.andWhere('log.distributorId IN (:...distIds)', { distIds });
      } else {
        qb.andWhere('log.userId = :uid', { uid: user.userId });
      }
    }
    return qb.getMany();
  }
}
