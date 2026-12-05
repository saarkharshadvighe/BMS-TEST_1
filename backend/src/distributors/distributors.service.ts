import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, Repository } from 'typeorm';
import { Distributor } from './entities/distributor.entity';
import { Organisation } from '../organisations/entities/organisation.entity';
import { AuthUser } from '../common/decorators/current-user.decorator';
import { ScopeHelper } from '../common/helpers/scope.helper';
import { AuditLogsService } from '../audit-logs/audit-logs.service';

@Injectable()
export class DistributorsService {
  constructor(
    @InjectRepository(Distributor)
    private readonly repo: Repository<Distributor>,
    @InjectRepository(Organisation)
    private readonly orgRepo: Repository<Organisation>,
    private readonly auditLogsService: AuditLogsService,
  ) {}

  async findAll(user: AuthUser, search?: string) {
    const qb = this.repo
      .createQueryBuilder('d')
      .where('d.deletedAt IS NULL')
      .orderBy('d.createdAt', 'ASC');

    if (search) {
      qb.andWhere('(d.name LIKE :s OR d.city LIKE :s OR d.ownerName LIKE :s)', {
        s: `%${search}%`,
      });
    }

    if (!ScopeHelper.isSuperAdmin(user)) {
      const distIds = user.assignments.map((a) => a.distributorId).filter(Boolean);
      if (distIds.length === 0) return [];
      qb.andWhere('d.id IN (:...distIds)', { distIds });
    }

    const list = await qb.getMany();
    const results = [];
    for (const d of list) {
      const organisationsCount = await this.orgRepo.count({
        where: { distributorId: d.id, deletedAt: IsNull() },
      });
      results.push({ ...d, organisationsCount });
    }
    return results;
  }

  async findOne(user: AuthUser, id: string) {
    ScopeHelper.assertDistributorAccess(user, id);
    const dist = await this.repo.findOne({ where: { id, deletedAt: IsNull() } });
    if (!dist) throw new NotFoundException('Distributor not found');
    const organisationsCount = await this.orgRepo.count({
      where: { distributorId: dist.id, deletedAt: IsNull() },
    });
    return { ...dist, organisationsCount };
  }

  async create(user: AuthUser, dto: Partial<Distributor>) {
    const existing = await this.repo.findOne({
      where: { name: dto.name, deletedAt: IsNull() },
    });
    if (existing) {
      throw new ConflictException(`Distributor "${dto.name}" already exists`);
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
      entityType: 'distributor',
      entityId: saved.id,
      distributorId: saved.id,
      updatedValues: saved,
    });
    return { ...saved, organisationsCount: 0 };
  }

  async update(user: AuthUser, id: string, dto: Partial<Distributor>) {
    ScopeHelper.assertDistributorAccess(user, id);
    const existing = await this.repo.findOne({ where: { id, deletedAt: IsNull() } });
    if (!existing) throw new NotFoundException('Distributor not found');

    if (dto.name && dto.name !== existing.name) {
      const dup = await this.repo.findOne({
        where: { name: dto.name, deletedAt: IsNull() },
      });
      if (dup) throw new ConflictException(`Distributor "${dto.name}" already exists`);
    }

    const prev = { ...existing };
    Object.assign(existing, dto, { updatedBy: user.username });
    const saved = await this.repo.save(existing);

    await this.auditLogsService.log({
      userId: user.userId,
      userName: user.username,
      actionType: 'UPDATE',
      entityType: 'distributor',
      entityId: saved.id,
      distributorId: saved.id,
      previousValues: prev,
      updatedValues: saved,
    });
    return saved;
  }
}
