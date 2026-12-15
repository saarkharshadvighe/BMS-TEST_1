import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, Repository } from 'typeorm';
import { Society } from './entities/society.entity';
import { Organisation } from '../organisations/entities/organisation.entity';
import { Tower } from '../towers/entities/tower.entity';
import { Device } from '../devices/entities/device.entity';
import { AuthUser } from '../common/decorators/current-user.decorator';
import { ScopeHelper } from '../common/helpers/scope.helper';
import { RealtimeInvalidationBus } from '../common/helpers/realtime-invalidation.bus';
import { AuditLogsService } from '../audit-logs/audit-logs.service';
import { Invitation } from '../distributor-applications/entities/invitation.entity';
import { MailService } from '../mail/mail.service';
import { RoleName } from '../common/enums/role.enum';
import * as crypto from 'crypto';

@Injectable()
export class SocietiesService {
  constructor(
    @InjectRepository(Society)
    private readonly repo: Repository<Society>,
    @InjectRepository(Organisation)
    private readonly orgRepo: Repository<Organisation>,
    @InjectRepository(Tower)
    private readonly towerRepo: Repository<Tower>,
    @InjectRepository(Device)
    private readonly deviceRepo: Repository<Device>,
    @InjectRepository(Invitation)
    private readonly invRepo: Repository<Invitation>,
    private readonly auditLogsService: AuditLogsService,
    private readonly mailService: MailService,
  ) {}

  async findAll(user: AuthUser, organisationId?: string, search?: string) {
    const qb = this.repo
      .createQueryBuilder('s')
      .where('s.deletedAt IS NULL')
      .orderBy('s.createdAt', 'ASC');

    if (organisationId) {
      qb.andWhere('s.organisationId = :organisationId', { organisationId });
    }
    if (search) {
      qb.andWhere('(s.name LIKE :q OR s.city LIKE :q)', { q: `%${search}%` });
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
    for (const s of list) {
      const towersCount = await this.towerRepo.count({
        where: { societyId: s.id, deletedAt: IsNull() },
      });
      const devicesCount = await this.deviceRepo
        .createQueryBuilder('dev')
        .innerJoin(Tower, 't', 't.id = dev.towerId AND t.deletedAt IS NULL')
        .where('t.societyId = :sid', { sid: s.id })
        .andWhere('dev.deletedAt IS NULL')
        .getCount();
      results.push({ ...s, towersCount, devicesCount });
    }
    return results;
  }

  async findOne(user: AuthUser, id: string) {
    const soc = await this.repo.findOne({ where: { id, deletedAt: IsNull() } });
    if (!soc) throw new NotFoundException('Society not found');
    ScopeHelper.assertSocietyAccess(user, soc.id, soc.organisationId, soc.distributorId);
    const towersCount = await this.towerRepo.count({
      where: { societyId: soc.id, deletedAt: IsNull() },
    });
    const devicesCount = await this.deviceRepo
      .createQueryBuilder('dev')
      .innerJoin(Tower, 't', 't.id = dev.towerId AND t.deletedAt IS NULL')
      .where('t.societyId = :sid', { sid: soc.id })
      .andWhere('dev.deletedAt IS NULL')
      .getCount();
    return { ...soc, towersCount, devicesCount };
  }

  async create(user: AuthUser, dto: Partial<Society>) {
    if (!dto.organisationId) {
      throw new BadRequestException('organisationId is required');
    }
    const org = await this.orgRepo.findOne({
      where: { id: dto.organisationId, deletedAt: IsNull() },
    });
    if (!org) throw new NotFoundException('Parent organisation not found');
    if (!org.isEnabled) throw new BadRequestException('Parent organisation is disabled');

    if (dto.distributorId && dto.distributorId !== org.distributorId) {
      throw new ForbiddenException('Society distributor must match its parent organisation');
    }

    ScopeHelper.assertOrganisationAccess(user, org.id, org.distributorId);

    const dup = await this.repo.findOne({
      where: { organisationId: org.id, name: dto.name, deletedAt: IsNull() },
    });
    if (dup) {
      throw new ConflictException(`Society "${dto.name}" already exists in this organisation`);
    }

    const entity = this.repo.create({
      ...dto,
      distributorId: org.distributorId,
      organisationId: org.id,
      createdBy: user.username,
      updatedBy: user.username,
    });
    const saved = await this.repo.save(entity);

    await this.auditLogsService.log({
      userId: user.userId,
      userName: user.username,
      actionType: 'CREATE',
      entityType: 'society',
      entityId: saved.id,
      distributorId: saved.distributorId,
      organisationId: saved.organisationId,
      societyId: saved.id,
      updatedValues: saved,
    });
    return { ...saved, towersCount: 0, devicesCount: 0 };
  }

  async update(user: AuthUser, id: string, dto: Partial<Society>) {
    const existing = await this.repo.findOne({ where: { id, deletedAt: IsNull() } });
    if (!existing) throw new NotFoundException('Society not found');
    ScopeHelper.assertSocietyAccess(
      user,
      existing.id,
      existing.organisationId,
      existing.distributorId,
    );

    const parentChanged =
      (dto.organisationId !== undefined && dto.organisationId !== existing.organisationId) ||
      (dto.distributorId !== undefined && dto.distributorId !== existing.distributorId);
    if (parentChanged && !ScopeHelper.isSuperAdmin(user)) {
      throw new ForbiddenException('Cannot change a society parent outside the active workspace');
    }

    if (parentChanged && ScopeHelper.isSuperAdmin(user)) {
      if (!dto.organisationId) throw new BadRequestException('organisationId is required');
      const parent = await this.orgRepo.findOne({
        where: { id: dto.organisationId, deletedAt: IsNull() },
      });
      if (!parent) throw new NotFoundException('Parent organisation not found');
      if (!parent.isEnabled) throw new BadRequestException('Parent organisation is disabled');
      if (dto.distributorId && dto.distributorId !== parent.distributorId) {
        throw new ForbiddenException('Society distributor must match its parent organisation');
      }
      dto = { ...dto, distributorId: parent.distributorId };
    }

    const prev = { ...existing };
    Object.assign(existing, dto, { updatedBy: user.username });
    const saved = await this.repo.save(existing);
    if (
      dto.organisationId !== undefined ||
      dto.distributorId !== undefined ||
      dto.isEnabled !== undefined
    ) {
      await RealtimeInvalidationBus.invalidateAll();
    }

    await this.auditLogsService.log({
      userId: user.userId,
      userName: user.username,
      actionType: 'UPDATE',
      entityType: 'society',
      entityId: saved.id,
      distributorId: saved.distributorId,
      organisationId: saved.organisationId,
      societyId: saved.id,
      previousValues: prev,
      updatedValues: saved,
    });
    return saved;
  }

  async appointHead(
    user: AuthUser,
    societyId: string,
    dto: { fullName: string; email: string; mobile?: string },
  ) {
    if (!dto.fullName || !dto.email) {
      throw new BadRequestException('Full name and email are required');
    }
    const soc = await this.repo.findOne({
      where: { id: societyId, deletedAt: IsNull() },
    });
    if (!soc) throw new NotFoundException('Society not found');
    ScopeHelper.assertSocietyAccess(user, soc.id, soc.organisationId, soc.distributorId);

    const rawToken = crypto.randomBytes(24).toString('hex');
    const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);

    await this.invRepo.save(
      this.invRepo.create({
        tokenHash,
        email: dto.email.trim().toLowerCase(),
        mobile: dto.mobile?.trim() ?? '',
        distributorId: soc.id, // stores target societyId for SOCIETY_ADMIN
        companyName: dto.fullName.trim(),
        role: RoleName.SOCIETY_ADMIN,
        expiresAt,
        createdBy: user.username,
      }),
    );

    const mailRes = await this.mailService.sendSocietyHeadInvitationEmail({
      to: dto.email.trim().toLowerCase(),
      fullName: dto.fullName.trim(),
      societyName: soc.name,
      societyCode: soc.societyCode || '-',
      token: rawToken,
    });

    await this.auditLogsService.log({
      userId: user.userId,
      userName: user.username,
      actionType: 'APPOINT_SOCIETY_HEAD',
      entityType: 'society',
      entityId: soc.id,
      societyId: soc.id,
      updatedValues: {
        email: dto.email.trim().toLowerCase(),
        invitationStatus: mailRes.sent ? 'Captured in Test Inbox' : 'Delivery Failed',
      },
    });

    return {
      societyId: soc.id,
      societyName: soc.name,
      email: dto.email.trim().toLowerCase(),
      invitationStatus: mailRes.sent ? 'Captured in Test Inbox' : 'Delivery Failed',
      mailError: mailRes.error,
    };
  }
}
