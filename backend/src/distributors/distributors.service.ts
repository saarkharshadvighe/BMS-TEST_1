import {
  ConflictException,
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, Repository } from 'typeorm';
import { Distributor } from './entities/distributor.entity';
import { Organisation } from '../organisations/entities/organisation.entity';
import { Society } from '../societies/entities/society.entity';
import { RoleName } from '../common/enums/role.enum';
import { AuthUser } from '../common/decorators/current-user.decorator';
import { resolveNetworkDistributorId } from '../common/helpers/network.helper';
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
    @InjectRepository(Society)
    private readonly societyRepo: Repository<Society>,
  ) {}

  private branding(dist: Distributor) {
    return { distributorId: dist.id, companyName: dist.name,
      bmsDisplayName: dist.bmsDisplayName?.trim() || `${dist.name} BMS`,
      logoUrl: dist.logoUrl || null, primaryColor: dist.primaryColor || null };
  }

  /** Distributor of an organisation, or of its parent organisation (sub-organisations). */
  private async organisationNetwork(organisationId?: string | null): Promise<string | null> {
    if (!organisationId) return null;
    const org = await this.orgRepo.findOne({ where: { id: organisationId, deletedAt: IsNull() } });
    if (!org) return null;
    if (org.distributorId) return org.distributorId;
    if (!org.parentOrganisationId) return null;
    const parent = await this.orgRepo.findOne({ where: { id: org.parentOrganisationId, deletedAt: IsNull() } });
    return parent?.distributorId ?? null;
  }

  async workspaceBranding(user: AuthUser) {
    if (ScopeHelper.isSuperAdmin(user)) return { distributorId: null, companyName: 'SAARK', bmsDisplayName: 'SAARK BMS', logoUrl: null, primaryColor: null };
    const a = user.activeAssignment;
    let distributorId: string | null = null;
    if (a.role === RoleName.DISTRIBUTOR_ADMIN && user.workspace.portal === 'distributor') {
      distributorId = a.distributorId;
    } else if (a.societyId) {
      const society = await this.societyRepo.findOne({ where: { id: a.societyId, deletedAt: IsNull() } });
      if (!society) throw new NotFoundException('Workspace society not found');
      // Societies sit under an Organisation/Sub-organisation OR a Builder/Sub-builder;
      // follow the real chain to the Distributor (null → independent → SAARK).
      distributorId = society.distributorId ?? (await resolveNetworkDistributorId(this.repo.manager, { societyId: society.id }));
    } else if (a.builderId) {
      // Builders and Sub-builders: own distributor, else the parent builder's,
      // else the owning organisation's (or its parent's). Independent → SAARK.
      const m = this.repo.manager;
      const builder: any = await m.findOne('Builder', { where: { id: a.builderId, deletedAt: IsNull() } });
      if (!builder) throw new NotFoundException('Workspace builder not found');
      const parent: any = !builder.distributorId && builder.parentBuilderId
        ? await m.findOne('Builder', { where: { id: builder.parentBuilderId, deletedAt: IsNull() } })
        : null;
      distributorId = builder.distributorId ?? parent?.distributorId ?? null;
      const orgId = builder.organisationId ?? parent?.organisationId ?? null;
      if (!distributorId && orgId) distributorId = await this.organisationNetwork(orgId);
    } else if (a.organisationId) {
      const org = await this.orgRepo.findOne({ where: { id: a.organisationId, deletedAt: IsNull() } });
      if (!org) throw new NotFoundException('Workspace organisation not found');
      distributorId = org.distributorId ?? (await this.organisationNetwork(org.parentOrganisationId));
    } else {
      throw new ForbiddenException('Workspace branding cannot be resolved');
    }
    if (!distributorId) return { distributorId: null, companyName: 'SAARK', bmsDisplayName: 'SAARK BMS', logoUrl: null, primaryColor: null };
    const dist = await this.repo.findOne({ where: { id: distributorId, deletedAt: IsNull() } });
    if (!dist) throw new NotFoundException('Workspace distributor not found');
    return this.branding(dist);
  }

  private validateBranding(dto: any) {
    for (const key of ['bmsDisplayName', 'logoUrl', 'primaryColor']) {
      if (!(key in dto)) continue;
      const value = dto[key];
      if (value !== null && typeof value !== 'string') throw new BadRequestException(`${key} must be a string or null`);
      if (typeof value === 'string') dto[key] = value.trim() || null;
    }
    if (dto.bmsDisplayName && dto.bmsDisplayName.length > 100) throw new BadRequestException('BMS display name must be at most 100 characters');
    if (dto.logoUrl) {
      if (dto.logoUrl.length > 2048) throw new BadRequestException('Logo URL is too long');
      try { const url = new URL(dto.logoUrl); if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw new Error(); }
      catch { throw new BadRequestException('Logo URL must be an HTTP or HTTPS URL'); }
    }
    if (dto.primaryColor && !/^#[0-9a-fA-F]{6}$/.test(dto.primaryColor)) throw new BadRequestException('Primary colour must be #RRGGBB');
  }

  async updateBranding(user: AuthUser, id: string, dto: any) {
    if (user.workspace.portal !== 'distributor' || user.activeAssignment.role !== RoleName.DISTRIBUTOR_ADMIN || user.activeAssignment.distributorId !== id) throw new ForbiddenException('Access denied to this distributor');
    if (!dto || typeof dto !== 'object' || Array.isArray(dto) || Object.keys(dto).some(k => !['bmsDisplayName', 'logoUrl', 'primaryColor'].includes(k))) throw new BadRequestException('Invalid branding fields');
    this.validateBranding(dto);
    const saved = await this.update(user, id, dto);
    return this.branding(saved);
  }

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
    this.validateBranding(dto);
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
