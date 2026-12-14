import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, IsNull, Repository } from 'typeorm';
import { Organisation } from './entities/organisation.entity';
import { Distributor } from '../distributors/entities/distributor.entity';
import { Society } from '../societies/entities/society.entity';
import { Tower } from '../towers/entities/tower.entity';
import { Device } from '../devices/entities/device.entity';
import { AuthUser } from '../common/decorators/current-user.decorator';
import { ScopeHelper } from '../common/helpers/scope.helper';
import { AuditLogsService } from '../audit-logs/audit-logs.service';

@Injectable()
export class OrganisationsService {
  constructor(
    @InjectRepository(Organisation)
    private readonly repo: Repository<Organisation>,
    @InjectRepository(Distributor)
    private readonly distRepo: Repository<Distributor>,
    @InjectRepository(Device)
    private readonly deviceRepo: Repository<Device>,
    private readonly dataSource: DataSource,
    private readonly auditLogsService: AuditLogsService,
  ) {}

  private async getDeviceCount(organisationId: string): Promise<number> {
    return this.deviceRepo
      .createQueryBuilder('dev')
      .innerJoin(Tower, 't', 't.id = dev.towerId AND t.deletedAt IS NULL')
      .innerJoin(Society, 's', 's.id = t.societyId AND s.deletedAt IS NULL')
      .where('s.organisationId = :organisationId', { organisationId })
      .andWhere('dev.deletedAt IS NULL')
      .getCount();
  }

  async findAll(user: AuthUser, distributorId?: string, search?: string) {
    const qb = this.repo
      .createQueryBuilder('o')
      .where('o.deletedAt IS NULL')
      .orderBy('o.createdAt', 'ASC');

    if (distributorId) {
      qb.andWhere('o.distributorId = :distributorId', { distributorId });
    }
    if (search) {
      qb.andWhere('(o.name LIKE :s OR o.contact LIKE :s)', { s: `%${search}%` });
    }

    if (!ScopeHelper.isSuperAdmin(user)) {
      const distIds = user.assignments.map((a) => a.distributorId).filter(Boolean);
      const orgIds = user.assignments.map((a) => a.organisationId).filter(Boolean);
      if (orgIds.length > 0) {
        qb.andWhere('o.id IN (:...orgIds)', { orgIds });
      } else if (distIds.length > 0) {
        qb.andWhere('o.distributorId IN (:...distIds)', { distIds });
      } else {
        return [];
      }
    }

    const list = await qb.getMany();
    const results = [];
    for (const o of list) {
      const devicesCount = await this.getDeviceCount(o.id);
      results.push({ ...o, devicesCount });
    }
    return results;
  }

  async findOne(user: AuthUser, id: string) {
    const org = await this.repo.findOne({ where: { id, deletedAt: IsNull() } });
    if (!org) throw new NotFoundException('Organisation not found');
    ScopeHelper.assertOrganisationAccess(user, org.id, org.distributorId);
    const devicesCount = await this.getDeviceCount(org.id);
    return { ...org, devicesCount };
  }

  async create(user: AuthUser, dto: Partial<Organisation>) {
    const requestedDistributorId = dto.distributorId;
    if (user.activeAssignment.role === 'distributor_admin') {
      const activeDistributorId = user.activeAssignment.distributorId;
      if (!activeDistributorId) {
        throw new ForbiddenException('Distributor workspace has no authorised scope');
      }
      if (requestedDistributorId && requestedDistributorId !== activeDistributorId) {
        throw new ForbiddenException('Cannot create an organisation outside the active distributor');
      }
      dto = { ...dto, distributorId: activeDistributorId };
    }
    if (!dto.distributorId) {
      throw new BadRequestException('distributorId is required');
    }
    ScopeHelper.assertDistributorAccess(user, dto.distributorId);

    const saved = await this.dataSource.transaction(async (manager) => {
      const dist = await manager.findOne(Distributor, {
        where: { id: dto.distributorId, deletedAt: IsNull() },
      });
      if (!dist) throw new NotFoundException('Parent distributor not found');
      if (!dist.isEnabled) {
        throw new BadRequestException('Parent distributor is disabled');
      }

      const currentCount = await manager.count(Organisation, {
        where: { distributorId: dist.id, deletedAt: IsNull() },
      });
      if (currentCount >= dist.organisationsLimit) {
        throw new BadRequestException(
          `Organisation limit reached (${currentCount}/${dist.organisationsLimit}) for ${dist.name}`,
        );
      }

      const dup = await manager.findOne(Organisation, {
        where: { distributorId: dist.id, name: dto.name, deletedAt: IsNull() },
      });
      if (dup) {
        throw new ConflictException(`Organisation "${dto.name}" already exists under this distributor`);
      }

      const entity = manager.create(Organisation, {
        ...dto,
        createdBy: user.username,
        updatedBy: user.username,
      });
      return manager.save(Organisation, entity);
    });

    await this.auditLogsService.log({
      userId: user.userId,
      userName: user.username,
      actionType: 'CREATE',
      entityType: 'organisation',
      entityId: saved.id,
      distributorId: saved.distributorId,
      organisationId: saved.id,
      updatedValues: saved,
    });

    return { ...saved, devicesCount: 0 };
  }

  async update(user: AuthUser, id: string, dto: Partial<Organisation>) {
    const existing = await this.repo.findOne({ where: { id, deletedAt: IsNull() } });
    if (!existing) throw new NotFoundException('Organisation not found');
    ScopeHelper.assertOrganisationAccess(user, existing.id, existing.distributorId);

    if (dto.distributorId !== undefined && dto.distributorId !== existing.distributorId) {
      if (!ScopeHelper.isSuperAdmin(user)) {
        throw new ForbiddenException('Cannot change an organisation parent outside the active workspace');
      }
      if (!dto.distributorId) throw new BadRequestException('distributorId is required');
      const distributor = await this.distRepo.findOne({
        where: { id: dto.distributorId, deletedAt: IsNull() },
      });
      if (!distributor) throw new NotFoundException('Parent distributor not found');
      if (!distributor.isEnabled) throw new BadRequestException('Parent distributor is disabled');
    }

    const prev = { ...existing };
    Object.assign(existing, dto, { updatedBy: user.username });
    const saved = await this.repo.save(existing);

    await this.auditLogsService.log({
      userId: user.userId,
      userName: user.username,
      actionType: 'UPDATE',
      entityType: 'organisation',
      entityId: saved.id,
      distributorId: saved.distributorId,
      organisationId: saved.id,
      previousValues: prev,
      updatedValues: saved,
    });
    return saved;
  }
}
