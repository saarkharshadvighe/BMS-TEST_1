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
import { resolveNetworkBrandName } from '../common/helpers/network.helper';
import { ScopeHelper } from '../common/helpers/scope.helper';
import { AuditLogsService } from '../audit-logs/audit-logs.service';
import { Invitation } from '../distributor-applications/entities/invitation.entity';
import { MailService } from '../mail/mail.service';
import { RoleName } from '../common/enums/role.enum';
import { Builder } from '../builders/entities/builder.entity';
import { UserRoleAssignment } from '../users/entities/user-role-assignment.entity';
import { ResidentMembership } from '../residential/entities/resident-membership.entity';
import { Flat } from '../flats/entities/flat.entity';
import { User } from '../users/entities/user.entity';
import { SocietyHeadAppointment } from './entities/society-head-appointment.entity';
import { assertInBranch, assignmentCoversChain, businessScopeSql, resolveBranchChain } from '../common/helpers/network.helper';
import { ADMIN_PASSWORD_MIN, assertPasswordPolicy, generateTemporaryPassword } from '../common/helpers/password-policy';
import * as bcrypt from 'bcryptjs';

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
      qb.andWhere('(s.name LIKE :q OR s.city LIKE :q)', { q: `%${search}%` });
    }

    if (!ScopeHelper.isSuperAdmin(user)) {
      const socIds = user.assignments.map((a) => a.societyId).filter(Boolean);
      const scope = businessScopeSql(user.activeAssignment);
      if (socIds.length > 0) {
        qb.andWhere('s.id IN (:...socIds)', { socIds });
      } else if (scope) {
        // Own business and everything below it (Distributor: whole network by real chain).
        qb.andWhere(`s.id IN (${scope.societies})`, scope.params);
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
    await this.assertSocietyBranch(user, soc);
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
      // The parent may be the caller's own builder or any sub-business in its branch.
      await this.assertParentInBranch(user, { builderId: builder.id }, () =>
        ScopeHelper.assertBuilderAccess(user, builder.id, builder.distributorId, builder.organisationId, builder.parentBuilderId));
      const dup = await this.repo.findOne({ where: { builderId: builder.id, name: dto.name, deletedAt: IsNull() } });
      if (dup) throw new ConflictException(`Society "${dto.name}" already exists for this builder`);
      const saved = await this.repo.save(this.repo.create({ ...dto, organisationId: null, builderId: builder.id, distributorId: builder.distributorId, createdBy: user.username, updatedBy: user.username }));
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

    await this.assertParentInBranch(user, { organisationId: org.id }, () =>
      ScopeHelper.assertOrganisationNetworkAccess(user, org.id, org.parentOrganisationId, org.distributorId));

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
    await this.assertSocietyBranch(user, existing);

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
    Object.assign(existing, dto, { updatedBy: user.username });
    const saved = await this.repo.save(existing);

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

  /**
   * Society access for reads and edits: the caller's own branch (Distributor
   * network, Organisation incl. sub-organisations, their builders and
   * sub-builders, Builder incl. sub-builders) or the Society Head's own society.
   */
  private async assertSocietyBranch(user: AuthUser, soc: Society) {
    try {
      // Direct parent rules (unchanged).
      if (user.activeAssignment?.role === RoleName.SOCIETY_ADMIN) ScopeHelper.assertSocietyAccess(user, soc.id);
      else if (soc.builderId) {
        const b = await this.builderRepo.findOne({ where: { id: soc.builderId, deletedAt: IsNull() } });
        ScopeHelper.assertBuilderAccess(user, soc.builderId, b?.distributorId ?? soc.distributorId, b?.organisationId, b?.parentBuilderId);
      } else if (soc.organisationId) {
        const o = await this.orgRepo.findOne({ where: { id: soc.organisationId, deletedAt: IsNull() } });
        ScopeHelper.assertOrganisationNetworkAccess(user, soc.organisationId, o?.parentOrganisationId, soc.distributorId);
      } else {
        ScopeHelper.assertSocietyAccess(user, soc.id, undefined, soc.distributorId);
      }
    } catch (denied) {
      // Deeper branch: e.g. an Organisation admin and a society under a builder
      // of its sub-organisation, or under a sub-builder. Real stored chain only.
      const manager = (this.repo as any).manager;
      if (!manager) throw denied;
      const chain = await resolveBranchChain(manager, { societyId: soc.id });
      if (!assignmentCoversChain(user.activeAssignment, chain)) throw denied;
    }
  }

  /**
   * "Belongs to" for a new society: the caller itself or any of its subs.
   * Direct-parent rule first (unchanged), then the real stored branch chain.
   */
  private async assertParentInBranch(user: AuthUser, target: { organisationId?: string; builderId?: string }, direct: () => void) {
    try {
      direct();
    } catch (denied) {
      const manager = (this.repo as any).manager;
      if (!manager) throw denied;
      const chain = await resolveBranchChain(manager, target);
      if (!assignmentCoversChain(user.activeAssignment, chain)) throw denied;
    }
  }

  /**
   * Only Organisation admins (societies of itself, its sub-organisations, its
   * builders and their sub-builders), Builder admins (itself and its
   * sub-builders) and Super Admin appoint Society Heads.
   */
  private async assertCanAppointHead(user: AuthUser, soc: Society) {
    const role = user.activeAssignment?.role;
    if (![RoleName.SUPER_ADMIN, RoleName.ORGANISATION_ADMIN, RoleName.BUILDER_ADMIN].includes(role as RoleName)) {
      throw new ForbiddenException('Society Heads are appointed by the builder or organisation');
    }
    await assertInBranch(this.repo.manager, user, { societyId: soc.id }, 'This society is outside your branch');
  }

  /**
   * Appoints a Society Head with credentials (no invitation link): creates the
   * user with the given temporary password (hash only), a society_admin
   * assignment for THIS society only and mustChangePassword=true, then emails
   * the login email, temporary password, society name/code and login URL.
   * One active Head per society: an existing Head is only replaced when
   * `replace` is confirmed. The password is never logged or returned.
   */
  async appointHead(
    user: AuthUser,
    societyId: string,
    dto: { fullName?: string; email?: string; mobile?: string; temporaryPassword?: string; replace?: boolean },
  ) {
    const fullName = dto?.fullName?.trim();
    const email = dto?.email?.trim().toLowerCase();
    const mobile = dto?.mobile?.trim() ?? '';
    if (!fullName || !email) throw new BadRequestException('Full name and email are required');
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new BadRequestException('Enter a valid email address');
    if (mobile && !/^\d{10}$/.test(mobile)) throw new BadRequestException('Mobile must be 10 digits');
    assertPasswordPolicy(dto.temporaryPassword, ADMIN_PASSWORD_MIN);
    const soc = await this.repo.findOne({ where: { id: societyId, deletedAt: IsNull() } });
    if (!soc) throw new NotFoundException('Society not found');
    await this.assertCanAppointHead(user, soc);

    const activeHeads = await this.assignmentRepo.find({
      where: { societyId, role: RoleName.SOCIETY_ADMIN, isEnabled: true, deletedAt: IsNull() },
    });
    if (activeHeads.length && dto.replace !== true) {
      throw new ConflictException({
        statusCode: 409,
        code: 'HEAD_EXISTS',
        message: 'This society already has an active Society Head. Confirm to replace them.',
      });
    }
    if (await this.userRepo.findOne({ where: { email } })) {
      throw new ConflictException('An account with this email already exists. Use a different email for the Society Head.');
    }

    const passwordHash = await bcrypt.hash(dto.temporaryPassword, 10);
    const head = await this.repo.manager.transaction(async (m) => {
      const now = new Date();
      for (const old of activeHeads) {
        old.isEnabled = false;
        old.deletedAt = now;
        old.updatedBy = user.username;
        await m.save(old);
      }
      if (activeHeads.length) {
        await m.update(SocietyHeadAppointment, { societyId, status: 'Active' }, { status: 'Replaced', revokedByUserId: user.userId, revokedAt: now });
      }
      // Old invitation links for this society can no longer create a second Head.
      await m.update(
        Invitation,
        { societyId, role: RoleName.SOCIETY_ADMIN, status: 'Pending', usedAt: IsNull() },
        { status: 'Revoked', revokedAt: now, stateChangedAt: now, revokedByUserId: user.userId },
      );
      const created = await m.save(m.create(User, {
        fullName,
        email,
        username: email,
        contactNumber: mobile || null,
        passwordHash,
        emailVerified: true,
        mustChangePassword: true,
        isEnabled: true,
        createdBy: user.username,
        updatedBy: user.username,
      } as any));
      await m.save(m.create(UserRoleAssignment, {
        userId: (created as any).id,
        role: RoleName.SOCIETY_ADMIN,
        societyId: soc.id,
        distributorId: soc.distributorId,
        organisationId: soc.organisationId,
        builderId: soc.builderId,
        isEnabled: true,
        createdBy: user.username,
      } as any));
      await m.save(m.create(SocietyHeadAppointment, { societyId: soc.id, userId: (created as any).id, invitationId: null, status: 'Active', appointedByUserId: user.userId }));
      return created as unknown as User;
    });

    const mailRes = await this.sendHeadCredentials(soc, head, dto.temporaryPassword, false);
    await this.auditLogsService.log({
      userId: user.userId,
      userName: user.username,
      actionType: activeHeads.length ? 'REPLACE_SOCIETY_HEAD' : 'APPOINT_SOCIETY_HEAD',
      entityType: 'society',
      entityId: soc.id,
      distributorId: soc.distributorId ?? undefined,
      organisationId: soc.organisationId ?? undefined,
      societyId: soc.id,
      updatedValues: { headUserId: head.id, email, replacedHeads: activeHeads.length, emailStatus: mailRes.sent ? 'sent' : 'failed' },
    });
    return {
      societyId: soc.id,
      societyName: soc.name,
      societyCode: soc.societyCode ?? null,
      headUserId: head.id,
      fullName,
      email,
      replaced: activeHeads.length > 0,
      emailStatus: mailRes.sent ? 'sent' : 'failed',
      mailError: mailRes.error,
      loginUrl: this.mailService.societyHeadLoginUrl(),
    };
  }

  /**
   * Issues a new temporary password for the society's active Head, emails it
   * and sets mustChangePassword. The password is returned once, in this
   * response only (shown in a one-time dialog); it is never logged.
   */
  async resetHeadPassword(user: AuthUser, societyId: string) {
    const soc = await this.repo.findOne({ where: { id: societyId, deletedAt: IsNull() } });
    if (!soc) throw new NotFoundException('Society not found');
    await this.assertCanAppointHead(user, soc);
    const assignment = await this.assignmentRepo.findOne({ where: { societyId, role: RoleName.SOCIETY_ADMIN, isEnabled: true, deletedAt: IsNull() } });
    if (!assignment) throw new BadRequestException('This society has no active Society Head');
    const head = await this.userRepo.findOne({ where: { id: assignment.userId, deletedAt: IsNull() } });
    if (!head) throw new NotFoundException('Society Head account not found');
    const temporaryPassword = generateTemporaryPassword();
    head.passwordHash = await bcrypt.hash(temporaryPassword, 10);
    head.mustChangePassword = true;
    head.updatedBy = user.username;
    await this.userRepo.save(head);
    const mailRes = await this.sendHeadCredentials(soc, head, temporaryPassword, true);
    await this.auditLogsService.log({
      userId: user.userId,
      userName: user.username,
      actionType: 'RESET_SOCIETY_HEAD_PASSWORD',
      entityType: 'society',
      entityId: soc.id,
      distributorId: soc.distributorId ?? undefined,
      organisationId: soc.organisationId ?? undefined,
      societyId: soc.id,
      updatedValues: { headUserId: head.id, emailStatus: mailRes.sent ? 'sent' : 'failed' },
    });
    return {
      societyId: soc.id,
      headUserId: head.id,
      email: head.email,
      temporaryPassword,
      emailStatus: mailRes.sent ? 'sent' : 'failed',
      mailError: mailRes.error,
    };
  }

  private async sendHeadCredentials(soc: Society, head: User, temporaryPassword: string, reset: boolean) {
    // Inside a Distributor network the email carries only that Distributor's brand.
    const { brandName, distributorId } = await resolveNetworkBrandName(this.repo.manager, { societyId: soc.id });
    return this.mailService.sendSocietyHeadCredentialsEmail({
      to: head.email,
      fullName: head.fullName,
      societyName: soc.name,
      societyCode: soc.societyCode || '-',
      temporaryPassword,
      brandName: distributorId ? brandName : undefined,
      reset,
    });
  }

  async getHeadStatus(user: AuthUser, societyId: string) {
    const soc = await this.repo.findOne({ where: { id: societyId, deletedAt: IsNull() } });
    if (!soc) throw new NotFoundException('Society not found');
    await this.assertSocietyBranch(user, soc);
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

  /** Kept for older clients: same as appointHead with the replacement confirmed. */
  async replaceHead(user: AuthUser, societyId: string, dto: { fullName: string; email: string; mobile?: string; temporaryPassword?: string }) {
    return this.appointHead(user, societyId, { ...dto, replace: true });
  }
}
