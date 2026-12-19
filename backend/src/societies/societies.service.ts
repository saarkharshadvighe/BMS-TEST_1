import { omitFields } from '../common/helpers/body-fields.helper';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, MoreThan, Repository } from 'typeorm';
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
import { Builder } from '../builders/entities/builder.entity';
import * as crypto from 'crypto';
import { UserRoleAssignment } from '../users/entities/user-role-assignment.entity';
import { ResidentMembership } from '../residential/entities/resident-membership.entity';
import { Flat } from '../flats/entities/flat.entity';
import { User } from '../users/entities/user.entity';
import { SocietyHeadAppointment } from './entities/society-head-appointment.entity';

@Injectable()
export class SocietiesService {
  constructor(
    @InjectRepository(Society)
    private readonly repo: Repository<Society>,
    @InjectRepository(Organisation)
    private readonly orgRepo: Repository<Organisation>,
    @InjectRepository(Builder)
    private readonly builderRepo: Repository<Builder>,
    @InjectRepository(Tower)
    private readonly towerRepo: Repository<Tower>,
    @InjectRepository(Device)
    private readonly deviceRepo: Repository<Device>,
    @InjectRepository(Invitation)
    private readonly invRepo: Repository<Invitation>,
    private readonly auditLogsService: AuditLogsService,
    private readonly mailService: MailService,
    @InjectRepository(UserRoleAssignment)
    private readonly assignmentRepo: Repository<UserRoleAssignment>,
    @InjectRepository(ResidentMembership)
    private readonly membershipRepo: Repository<ResidentMembership>,
    @InjectRepository(Flat)
    private readonly flatRepo: Repository<Flat>,
    @InjectRepository(User)
    private readonly userRepo: Repository<User>,
    @InjectRepository(SocietyHeadAppointment)
    private readonly appointmentRepo: Repository<SocietyHeadAppointment>,
  ) {}

  /**
   * Residents join through the Society code, so every new Society gets one at
   * creation (same format as the ResidentialService start-up backfill).
   */
  private async generateSocietyCode(): Promise<string> {
    for (let attempt = 0; attempt < 10; attempt++) {
      const code = `SOC-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
      const taken = await this.repo.findOne({ where: { societyCode: code } });
      if (!taken) return code;
    }
    throw new ConflictException('Could not allocate a unique Society code; please retry');
  }

  async findAll(user: AuthUser, organisationId?: string, search?: string, builderId?: string) {
    const qb = this.repo
      .createQueryBuilder('s')
      .where('s.deletedAt IS NULL')
      .orderBy('s.createdAt', 'ASC');

    if (organisationId) {
      qb.andWhere(
        '(s.organisationId = :organisationId OR s.organisationId IN (SELECT id FROM organisations WHERE parent_organisation_id = :organisationId AND deleted_at IS NULL))',
        { organisationId },
      );
    }
    if (builderId) qb.andWhere('(s.builderId = :builderId OR s.builderId IN (SELECT id FROM builders WHERE parent_builder_id = :builderId AND deleted_at IS NULL))', { builderId });
    if (search) {
      qb.andWhere('(LOWER(s.name) LIKE LOWER(:q) OR LOWER(s.city) LIKE LOWER(:q))', { q: `%${search}%` });
    }

    if (!ScopeHelper.isSuperAdmin(user)) {
      const distIds = user.assignments.map((a) => a.distributorId).filter(Boolean);
      const orgIds = user.assignments.map((a) => a.organisationId).filter(Boolean);
      const socIds = user.assignments.map((a) => a.societyId).filter(Boolean);
      const builderIds = user.assignments.map((a) => a.builderId).filter(Boolean);
      if (socIds.length > 0) {
        qb.andWhere('s.id IN (:...socIds)', { socIds });
      } else if (builderIds.length > 0) {
        if (user.activeAssignment.role === RoleName.BUILDER_ADMIN) {
          qb.andWhere('(s.builderId IN (:...builderIds) OR s.builderId IN (SELECT id FROM builders WHERE parent_builder_id IN (:...builderIds) AND deleted_at IS NULL))', { builderIds });
        } else {
          qb.andWhere('s.builderId IN (:...builderIds)', { builderIds });
        }
      } else if (orgIds.length > 0) {
        const activeOrg = await this.orgRepo.findOne({
          where: { id: orgIds[0], deletedAt: IsNull() },
        });
        if (activeOrg?.parentOrganisationId) {
          qb.andWhere('s.organisationId IN (:...orgIds)', { orgIds });
        } else {
          qb.andWhere(
            '(s.organisationId IN (:...orgIds) OR s.organisationId IN (SELECT id FROM organisations WHERE parent_organisation_id IN (:...orgIds) AND deleted_at IS NULL))',
            { orgIds },
          );
        }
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
      const flatsCount = await this.flatRepo
        .createQueryBuilder('f')
        .innerJoin(Tower, 't', 't.id = f.towerId AND t.deletedAt IS NULL')
        .where('t.societyId = :societyId', { societyId: s.id })
        .andWhere('f.deletedAt IS NULL')
        .getCount();
      const residentsCount = await this.membershipRepo
        .createQueryBuilder('m')
        .where('m.societyId = :societyId', { societyId: s.id })
        .andWhere('m.status = :status', { status: 'Approved' })
        .andWhere('m.emailVerified = :verified', { verified: true })
        .andWhere('m.deletedAt IS NULL')
        .getCount();
      const parentOrganisation = s.organisationId
        ? await this.orgRepo.findOne({ where: { id: s.organisationId, deletedAt: IsNull() } })
        : null;
      const parentBuilder = s.builderId
        ? await this.builderRepo.findOne({ where: { id: s.builderId, deletedAt: IsNull() } })
        : null;
      results.push({
        ...s,
        parentOrganisationName: parentOrganisation?.name ?? null,
        parentBuilderName: parentBuilder?.name ?? null,
        towersCount,
        flatsCount,
        residentsCount,
        devicesCount,
      });
    }
    return results;
  }

  async findOne(user: AuthUser, id: string) {
    const soc = await this.repo.findOne({ where: { id, deletedAt: IsNull() } });
    if (!soc) throw new NotFoundException('Society not found');
    const socOrg = soc.organisationId ? await this.orgRepo.findOne({
      where: { id: soc.organisationId, deletedAt: IsNull() },
    }) : null;
    const socBuilder = soc.builderId ? await this.builderRepo.findOne({ where: { id: soc.builderId, deletedAt: IsNull() } }) : null;
    if (user.activeAssignment?.role === RoleName.SOCIETY_ADMIN) {
      ScopeHelper.assertSocietyAccess(user, soc.id);
    } else if (socBuilder) {
      ScopeHelper.assertBuilderAccess(user, socBuilder.id, socBuilder.distributorId, socBuilder.organisationId, socBuilder.parentBuilderId);
    } else if (soc.organisationId) {
      ScopeHelper.assertOrganisationNetworkAccess(user, soc.organisationId, socOrg?.parentOrganisationId, soc.distributorId);
    } else {
      ScopeHelper.assertSocietyAccess(user, soc.id, undefined, soc.distributorId);
    }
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
    if (!!dto.organisationId === !!dto.builderId) throw new BadRequestException('Exactly one of organisationId or builderId is required');
    if (dto.builderId) {
      const builder = await this.builderRepo.findOne({ where: { id: dto.builderId, deletedAt: IsNull() } });
      if (!builder) throw new NotFoundException('Parent builder not found');
      ScopeHelper.assertBuilderAccess(user, builder.id, builder.distributorId, builder.organisationId, builder.parentBuilderId);
      const dup = await this.repo.findOne({ where: { builderId: builder.id, name: dto.name, deletedAt: IsNull() } });
      if (dup) throw new ConflictException(`Society "${dto.name}" already exists for this builder`);
      const saved = await this.repo.save(this.repo.create({ ...omitFields(dto, ['societyCode']), societyCode: await this.generateSocietyCode(), organisationId: null, builderId: builder.id, distributorId: builder.distributorId, createdBy: user.username, updatedBy: user.username }));
      await this.auditLogsService.log({ userId: user.userId, userName: user.username, actionType: 'CREATE', entityType: 'society', entityId: saved.id, distributorId: saved.distributorId, societyId: saved.id, updatedValues: saved });
      return { ...saved, towersCount: 0, devicesCount: 0 };
    }
    const org = await this.orgRepo.findOne({
      where: { id: dto.organisationId, deletedAt: IsNull() },
    });
    if (!org) throw new NotFoundException('Parent organisation not found');
    if (!org.isEnabled) throw new BadRequestException('Parent organisation is disabled');

    if (dto.distributorId && dto.distributorId !== org.distributorId) {
      throw new ForbiddenException('Society distributor must match its parent organisation');
    }

    ScopeHelper.assertOrganisationNetworkAccess(
      user,
      org.id,
      org.parentOrganisationId,
      org.distributorId,
    );

    const dup = await this.repo.findOne({
      where: { organisationId: org.id, name: dto.name, deletedAt: IsNull() },
    });
    if (dup) {
      throw new ConflictException(`Society "${dto.name}" already exists in this organisation`);
    }

    const entity = this.repo.create({
      ...omitFields(dto, ['societyCode']),
      societyCode: await this.generateSocietyCode(),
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
    const existingOrg = existing.organisationId ? await this.orgRepo.findOne({
      where: { id: existing.organisationId, deletedAt: IsNull() },
    }) : null;
    const existingBuilder = existing.builderId ? await this.builderRepo.findOne({ where: { id: existing.builderId, deletedAt: IsNull() } }) : null;
    if (existingBuilder) ScopeHelper.assertBuilderAccess(user, existingBuilder.id, existingBuilder.distributorId, existingBuilder.organisationId, existingBuilder.parentBuilderId);
    else if (existing.organisationId) ScopeHelper.assertOrganisationNetworkAccess(user, existing.organisationId, existingOrg?.parentOrganisationId, existing.distributorId);

    const parentChanged =
      (dto.organisationId !== undefined && dto.organisationId !== existing.organisationId) ||
      (dto.builderId !== undefined && dto.builderId !== existing.builderId) ||
      (dto.distributorId !== undefined && dto.distributorId !== existing.distributorId);
    if (parentChanged && !ScopeHelper.isSuperAdmin(user)) {
      throw new ForbiddenException('Cannot change a society parent outside the active workspace');
    }

    if (parentChanged && ScopeHelper.isSuperAdmin(user)) {
      if (!!dto.organisationId === !!dto.builderId) throw new BadRequestException('Exactly one of organisationId or builderId is required');
      if (dto.builderId) {
        const parentBuilder = await this.builderRepo.findOne({ where: { id: dto.builderId, deletedAt: IsNull() } });
        if (!parentBuilder) throw new NotFoundException('Parent builder not found');
        dto = { ...dto, organisationId: null, distributorId: parentBuilder.distributorId };
      } else {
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
    }

    const prev = { ...existing };
    Object.assign(existing, omitFields(dto), { updatedBy: user.username });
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
    allowReplacement = false,
  ) {
    if (!dto.fullName || !dto.email) {
      throw new BadRequestException('Full name and email are required');
    }
    const soc = await this.repo.findOne({
      where: { id: societyId, deletedAt: IsNull() },
    });
    if (!soc) throw new NotFoundException('Society not found');
    const activeHead = await this.assignmentRepo.findOne({
      where: { societyId, role: RoleName.SOCIETY_ADMIN, deletedAt: IsNull() },
    });
    if (activeHead && !allowReplacement) throw new ConflictException('This Society already has an active Society Head');
    const pendingInvitation = await this.invRepo.findOne({
      where: { distributorId: societyId, role: RoleName.SOCIETY_ADMIN, status: 'Pending', usedAt: IsNull(), expiresAt: MoreThan(new Date()) },
      order: { createdAt: 'DESC' },
    });
    if (pendingInvitation) throw new ConflictException('A Society Head invitation is already pending');
    const socOrg = soc.organisationId ? await this.orgRepo.findOne({
      where: { id: soc.organisationId, deletedAt: IsNull() },
    }) : null;
    const socBuilder = soc.builderId ? await this.builderRepo.findOne({ where: { id: soc.builderId, deletedAt: IsNull() } }) : null;
    if (socBuilder) ScopeHelper.assertBuilderAccess(user, socBuilder.id, socBuilder.distributorId, socBuilder.organisationId, socBuilder.parentBuilderId);
    else if (soc.organisationId) ScopeHelper.assertOrganisationNetworkAccess(user, soc.organisationId, socOrg?.parentOrganisationId, soc.distributorId);

    const rawToken = crypto.randomBytes(24).toString('hex');
    const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);

    await this.invRepo.save(
      this.invRepo.create({
        tokenHash,
        email: dto.email.trim().toLowerCase(),
        mobile: dto.mobile?.trim() ?? '',
        distributorId: soc.id, // stores target societyId for SOCIETY_ADMIN
        societyId: soc.id,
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

  async getHeadStatus(user: AuthUser, societyId: string) {
    const soc = await this.repo.findOne({ where: { id: societyId, deletedAt: IsNull() } });
    if (!soc) throw new NotFoundException('Society not found');
    const socOrg = soc.organisationId ? await this.orgRepo.findOne({ where: { id: soc.organisationId, deletedAt: IsNull() } }) : null;
    const socBuilder = soc.builderId ? await this.builderRepo.findOne({ where: { id: soc.builderId, deletedAt: IsNull() } }) : null;
    if (user.activeAssignment?.role === RoleName.SOCIETY_ADMIN) {
      ScopeHelper.assertSocietyAccess(user, soc.id);
    } else if (socBuilder) {
      ScopeHelper.assertBuilderAccess(user, socBuilder.id, socBuilder.distributorId, socBuilder.organisationId, socBuilder.parentBuilderId);
    } else if (soc.organisationId) {
      ScopeHelper.assertOrganisationNetworkAccess(user, soc.organisationId, socOrg?.parentOrganisationId, soc.distributorId);
    } else {
      ScopeHelper.assertSocietyAccess(user, soc.id, undefined, soc.distributorId);
    }
    const assignment = await this.assignmentRepo.findOne({ where: { societyId, role: RoleName.SOCIETY_ADMIN, deletedAt: IsNull() } });
    if (assignment) {
      const head = await this.userRepo.findOne({ where: { id: assignment.userId, deletedAt: IsNull() } });
      // Additive: a replacement invitation keeps the active Head in place, so expose it without changing `status`.
      const replacement = await this.invRepo.findOne({ where: { distributorId: societyId, role: RoleName.SOCIETY_ADMIN, status: 'Pending', usedAt: IsNull() }, order: { createdAt: 'DESC' } });
      const pendingReplacement = replacement
        ? { invitationId: replacement.id, email: replacement.email, expiresAt: replacement.expiresAt, expired: !(replacement.expiresAt > new Date()) }
        : null;
      return { status: 'Active', userId: head?.id ?? assignment.userId, fullName: head?.fullName ?? null, email: head?.email ?? null, pendingReplacement };
    }
    const invitation = await this.invRepo.findOne({ where: { distributorId: societyId, role: RoleName.SOCIETY_ADMIN, status: 'Pending', usedAt: IsNull() }, order: { createdAt: 'DESC' } });
    if (invitation && invitation.expiresAt > new Date()) return { status: 'Invitation pending', invitationId: invitation.id, email: invitation.email, expiresAt: invitation.expiresAt };
    if (invitation) return { status: 'Invitation expired', invitationId: invitation.id, email: invitation.email, expiresAt: invitation.expiresAt };
    return { status: 'No Head appointed' };
  }

  async revokeHead(user: AuthUser, societyId: string) {
    const status = await this.getHeadStatus(user, societyId);
    if (status.status !== 'Active') throw new BadRequestException('No active Society Head to revoke');
    const assignment = await this.assignmentRepo.findOne({ where: { societyId, role: RoleName.SOCIETY_ADMIN, deletedAt: IsNull() } });
    if (!assignment) throw new NotFoundException('Active Society Head assignment not found');
    assignment.deletedAt = new Date();
    assignment.isEnabled = false;
    assignment.updatedBy = user.username;
    await this.assignmentRepo.save(assignment);
    await this.appointmentRepo.update({ societyId, userId: assignment.userId, status: 'Active' }, { status: 'Revoked', revokedByUserId: user.userId, revokedAt: new Date() });
    await this.auditLogsService.log({ userId: user.userId, userName: user.username, actionType: 'REVOKE_SOCIETY_HEAD', entityType: 'society', entityId: societyId, societyId, updatedValues: { assignmentId: assignment.id, status: 'Revoked' } });
    return { societyId, status: 'Revoked' };
  }

  async getHeadHistory(user: AuthUser, societyId: string) {
    await this.getHeadStatus(user, societyId);
    const appointments = await this.appointmentRepo.find({ where: { societyId }, order: { appointedAt: 'DESC' } });
    const userIds = [...new Set(appointments.map((appointment) => appointment.userId))];
    const users = userIds.length === 0 ? [] : await this.userRepo.find({ where: userIds.map((id) => ({ id, deletedAt: IsNull() })) });
    const names = new Map(users.map((item) => [item.id, { fullName: item.fullName, email: item.email }]));
    // Additive: resolve recorded actor IDs to display names only (no contact details) for the history table.
    const actorIds = [...new Set(appointments.flatMap((appointment) => [appointment.appointedByUserId, appointment.revokedByUserId]).filter((id): id is string => !!id))];
    const actors = actorIds.length === 0 ? [] : await this.userRepo.find({ where: actorIds.map((id) => ({ id })) });
    const actorNames = new Map(actors.map((item) => [item.id, item.fullName || item.username]));
    return appointments.map((appointment) => ({
      ...appointment,
      ...(names.get(appointment.userId) ?? { fullName: '-', email: '-' }),
      appointedByName: appointment.appointedByUserId ? actorNames.get(appointment.appointedByUserId) ?? null : null,
      revokedByName: appointment.revokedByUserId ? actorNames.get(appointment.revokedByUserId) ?? null : null,
    }));
  }

  async replaceHead(user: AuthUser, societyId: string, dto: { fullName: string; email: string; mobile?: string }) {
    const status = await this.getHeadStatus(user, societyId);
    if (status.status === 'Invitation pending') throw new ConflictException('A replacement invitation is already pending');
    // Keep the current Head active until the replacement accepts the invitation.
    return this.appointHead(user, societyId, dto, true);
  }
}
