import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, Repository } from 'typeorm';
import { Tower } from './entities/tower.entity';
import { Society } from '../societies/entities/society.entity';
import { Device } from '../devices/entities/device.entity';
import { AuthUser } from '../common/decorators/current-user.decorator';
import { ScopeHelper } from '../common/helpers/scope.helper';
import { AuditLogsService } from '../audit-logs/audit-logs.service';

@Injectable()
export class TowersService {
  constructor(
    @InjectRepository(Tower)
    private readonly repo: Repository<Tower>,
    @InjectRepository(Society)
    private readonly socRepo: Repository<Society>,
    @InjectRepository(Device)
    private readonly deviceRepo: Repository<Device>,
    private readonly auditLogsService: AuditLogsService,
  ) {}

  async findAll(user: AuthUser, societyId?: string, search?: string) {
    const qb = this.repo
      .createQueryBuilder('t')
      .innerJoin(Society, 's', 's.id = t.societyId AND s.deletedAt IS NULL')
      .where('t.deletedAt IS NULL')
      .orderBy('t.createdAt', 'ASC');

    if (societyId) {
      qb.andWhere('t.societyId = :societyId', { societyId });
    }
    if (search) {
      qb.andWhere('(t.name LIKE :q OR t.code LIKE :q)', { q: `%${search}%` });
    }

    if (!ScopeHelper.isSuperAdmin(user)) {
      const distIds = user.assignments.map((a) => a.distributorId).filter(Boolean);
      const orgIds = user.assignments.map((a) => a.organisationId).filter(Boolean);
      const socIds = user.assignments.map((a) => a.societyId).filter(Boolean);
      if (socIds.length > 0) {
        qb.andWhere('s.id IN (:...socIds)', { socIds });
      } else if (orgIds.length > 0) {
        qb.andWhere('s.organisationId IN (:...orgIds)', { orgIds });
      } else if (distIds.length > 0) {
        qb.andWhere('s.distributorId IN (:...distIds)', { distIds });
      } else {
        return [];
      }
    }

    const list = await qb.getMany();
    const results = [];
    for (const t of list) {
      const devicesCount = await this.deviceRepo.count({
        where: { towerId: t.id, deletedAt: IsNull() },
      });
      const configuredCount = await this.deviceRepo.count({
        where: { towerId: t.id, configStatus: 'Configured', deletedAt: IsNull() },
      });
      results.push({
        ...t,
        devicesCount,
        configuredCount,
        connectionStatus: 'Not Connected',
      });
    }
    return results;
  }

  async findOne(user: AuthUser, id: string) {
    const tower = await this.repo.findOne({ where: { id, deletedAt: IsNull() } });
    if (!tower) throw new NotFoundException('Tower not found');
    const soc = await this.socRepo.findOne({
      where: { id: tower.societyId, deletedAt: IsNull() },
    });
    if (!soc) throw new NotFoundException('Parent society not found');
    ScopeHelper.assertSocietyAccess(user, soc.id, soc.organisationId, soc.distributorId);

    const devicesCount = await this.deviceRepo.count({
      where: { towerId: tower.id, deletedAt: IsNull() },
    });
    return { ...tower, devicesCount, connectionStatus: 'Not Connected' };
  }

  async create(user: AuthUser, dto: Partial<Tower>) {
    if (!dto.societyId) {
      throw new BadRequestException('societyId is required');
    }
    const soc = await this.socRepo.findOne({
      where: { id: dto.societyId, deletedAt: IsNull() },
    });
    if (!soc) throw new NotFoundException('Parent society not found');
    if (!soc.isEnabled) throw new BadRequestException('Parent society is disabled');

    ScopeHelper.assertSocietyAccess(user, soc.id, soc.organisationId, soc.distributorId);

    const dup = await this.repo.findOne({
      where: { societyId: soc.id, name: dto.name, deletedAt: IsNull() },
    });
    if (dup) {
      throw new ConflictException(`Tower "${dto.name}" already exists in this society`);
    }

    const entity = this.repo.create({
      ...dto,
      createdBy: user.username,
      updatedBy: user.username,
    });
    const saved = await this.repo.save(entity);

    await this.auditLogsService.log({
      userId: user.userId,
      userName: user.username,
      actionType: 'CREATE',
      entityType: 'tower',
      entityId: saved.id,
      distributorId: soc.distributorId,
      organisationId: soc.organisationId,
      societyId: soc.id,
      updatedValues: saved,
    });
    return { ...saved, devicesCount: 0, configuredCount: 0, connectionStatus: 'Not Connected' };
  }

  async update(user: AuthUser, id: string, dto: Partial<Tower>) {
    const existing = await this.repo.findOne({ where: { id, deletedAt: IsNull() } });
    if (!existing) throw new NotFoundException('Tower not found');
    const soc = await this.socRepo.findOne({
      where: { id: existing.societyId, deletedAt: IsNull() },
    });
    if (soc) {
      ScopeHelper.assertSocietyAccess(user, soc.id, soc.organisationId, soc.distributorId);
    }

    const prev = { ...existing };
    Object.assign(existing, dto, { updatedBy: user.username });
    const saved = await this.repo.save(existing);

    await this.auditLogsService.log({
      userId: user.userId,
      userName: user.username,
      actionType: 'UPDATE',
      entityType: 'tower',
      entityId: saved.id,
      distributorId: soc?.distributorId,
      organisationId: soc?.organisationId,
      societyId: soc?.id,
      previousValues: prev,
      updatedValues: saved,
    });
    return saved;
  }
}
