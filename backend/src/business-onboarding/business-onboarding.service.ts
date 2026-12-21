import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, IsNull, Repository } from 'typeorm';
import * as crypto from 'crypto';
import { AuthUser } from '../common/decorators/current-user.decorator';
import { RoleName } from '../common/enums/role.enum';
import { AuditLogsService } from '../audit-logs/audit-logs.service';
import { MailService } from '../mail/mail.service';
import { Organisation } from '../organisations/entities/organisation.entity';
import { Builder } from '../builders/entities/builder.entity';
import { Invitation } from '../distributor-applications/entities/invitation.entity';
import { UserRoleAssignment } from '../users/entities/user-role-assignment.entity';
import { User } from '../users/entities/user.entity';
import {
  CreateBusinessWithAdminDto,
  InviteAdminToExistingBusinessDto,
} from './dto/business-onboarding.dto';

/** Sub-organisations and Sub-builders are records managed by their parent: no administrator login. */
const SUB_BUSINESS_NO_LOGIN =
  'Sub-organisations and Sub-builders have no login: they are managed by their parent business. Invite an administrator for the lead Organisation or Builder instead.';

@Injectable()
export class BusinessOnboardingService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly auditLogsService: AuditLogsService,
    private readonly mailService: MailService,
    @InjectRepository(Organisation)
    private readonly organisationRepo: Repository<Organisation>,
    @InjectRepository(Builder)
    private readonly builderRepo: Repository<Builder>,
    @InjectRepository(Invitation)
    private readonly invRepo: Repository<Invitation>,
  ) {}

  async getAllowedBusinessTypes(user: AuthUser) {
    const active = user.activeAssignment;
    if (!active) throw new ForbiddenException('Active workspace required');
    if (active.role === RoleName.DISTRIBUTOR_ADMIN) {
      return {
        types: [
          { type: 'ORGANISATION', label: 'Organisation', allowed: true, used: null, limit: null },
          { type: 'BUILDER', label: 'Builder', allowed: true, used: null, limit: null },
        ],
      };
    }
    if (active.role === RoleName.ORGANISATION_ADMIN && active.organisationId) {
      const org = await this.organisationRepo.findOne({
        where: { id: active.organisationId, deletedAt: IsNull() },
      });
      if (!org) throw new NotFoundException('Organisation not found');
      const isSub = !!org.parentOrganisationId;
      const used = isSub
        ? 0
        : await this.organisationRepo.count({
            where: { parentOrganisationId: org.id, deletedAt: IsNull() },
          });
      return {
        types: [
          {
            type: 'SUB_ORGANISATION',
            label: 'Sub-organisation',
            allowed: !isSub && used < 5,
            used,
            limit: 5,
            reason: isSub
              ? 'Sub-organisations cannot create further sub-organisations'
              : used >= 5
                ? 'Maximum of 5 direct sub-organisations reached'
                : null,
          },
          { type: 'BUILDER', label: 'Builder', allowed: true, used: null, limit: null },
        ],
      };
    }
    if (active.role === RoleName.BUILDER_ADMIN && active.builderId) {
      const builder = await this.builderRepo.findOne({
        where: { id: active.builderId, deletedAt: IsNull() },
      });
      if (!builder) throw new NotFoundException('Builder not found');
      const isSub = !!builder.parentBuilderId;
      const used = isSub
        ? 0
        : await this.builderRepo.count({
            where: { parentBuilderId: builder.id, deletedAt: IsNull() },
          });
      return {
        types: [
          {
            type: 'SUB_BUILDER',
            label: 'Sub-builder',
            allowed: !isSub && used < 5,
            used,
            limit: 5,
            reason: isSub
              ? 'Sub-builders cannot create further sub-builders'
              : used >= 5
                ? 'Maximum of 5 direct sub-builders reached'
                : null,
          },
        ],
      };
    }
    throw new ForbiddenException('Not authorised to create child businesses');
  }

  /**
   * Business-creation part of onboarding, without any invitation. Creates the
   * Organisation / Sub-organisation / Builder / Sub-builder allowed for the
   * active workspace, inside the caller's transaction. Used by
   * createBusinessWithAdmin (which then invites the admin) and by join-request
   * approval (where the applicant already set a password).
   */
  async createBusinessRecord(
    manager: EntityManager,
    active: NonNullable<AuthUser['activeAssignment']>,
    businessType: CreateBusinessWithAdminDto['businessType'],
    business: CreateBusinessWithAdminDto['business'],
  ): Promise<{ savedBusiness: any; role: RoleName; distributorId: string | null; organisationId: string | null; builderId: string | null }> {
    const orgRepo = manager.getRepository(Organisation);
    const builderRepo = manager.getRepository(Builder);
    let savedBusiness: any;
    let role: RoleName;
    let distributorId: string | null = active.distributorId ?? null;
    let organisationId: string | null = null;
    let builderId: string | null = null;

    if (businessType === 'ORGANISATION' && active.role === RoleName.DISTRIBUTOR_ADMIN && active.distributorId) {
      role = RoleName.ORGANISATION_ADMIN;
      savedBusiness = await orgRepo.save(orgRepo.create({
        distributorId: active.distributorId,
        parentOrganisationId: null,
        name: business.name.trim(),
        email: business.email.trim().toLowerCase(),
        city: business.city.trim(),
        state: business.state.trim(),
        gstin: business.gstin?.trim() || null,
        address: business.address?.trim() || null,
        contact: business.phone.trim(),
        isEnabled: true,
      }));
      organisationId = savedBusiness.id;
    } else if (businessType === 'SUB_ORGANISATION' && active.role === RoleName.ORGANISATION_ADMIN && active.organisationId) {
      const parent = await orgRepo.findOne({ where: { id: active.organisationId, deletedAt: IsNull() } });
      if (!parent) throw new NotFoundException('Parent organisation not found');
      if (parent.parentOrganisationId) throw new ForbiddenException('Sub-organisations cannot create further sub-organisations');
      const count = await orgRepo.count({ where: { parentOrganisationId: parent.id, deletedAt: IsNull() } });
      if (count >= 5) throw new ConflictException('Maximum of 5 direct sub-organisations reached');
      role = RoleName.ORGANISATION_ADMIN;
      distributorId = parent.distributorId ?? null;
      savedBusiness = await orgRepo.save(orgRepo.create({
        distributorId,
        parentOrganisationId: parent.id,
        name: business.name.trim(),
        email: business.email.trim().toLowerCase(),
        city: business.city.trim(),
        state: business.state.trim(),
        gstin: business.gstin?.trim() || null,
        address: business.address?.trim() || null,
        contact: business.phone.trim(),
        isEnabled: true,
      }));
      organisationId = savedBusiness.id;
    } else if (businessType === 'BUILDER' && (active.role === RoleName.DISTRIBUTOR_ADMIN || active.role === RoleName.ORGANISATION_ADMIN)) {
      role = RoleName.BUILDER_ADMIN;
      if (active.role === RoleName.ORGANISATION_ADMIN && active.organisationId) {
        const parentOrg = await orgRepo.findOne({ where: { id: active.organisationId, deletedAt: IsNull() } });
        if (!parentOrg) throw new NotFoundException('Parent organisation not found');
        distributorId = parentOrg.distributorId ?? null;
        organisationId = parentOrg.id;
      }
      savedBusiness = await builderRepo.save(builderRepo.create({
        distributorId,
        organisationId,
        parentBuilderId: null,
        name: business.name.trim(),
        email: business.email.trim().toLowerCase(),
        city: business.city.trim(),
        state: business.state.trim(),
        address: business.address?.trim() || null,
        gstin: business.gstin?.trim() || null,
        rera: business.rera?.trim() || null,
        contact: business.phone.trim(),
      }));
      builderId = savedBusiness.id;
    } else if (businessType === 'SUB_BUILDER' && active.role === RoleName.BUILDER_ADMIN && active.builderId) {
      const parent = await builderRepo.findOne({ where: { id: active.builderId, deletedAt: IsNull() } });
      if (!parent) throw new NotFoundException('Parent builder not found');
      if (parent.parentBuilderId) throw new ForbiddenException('Sub-builders cannot create further sub-builders');
      const count = await builderRepo.count({ where: { parentBuilderId: parent.id, deletedAt: IsNull() } });
      if (count >= 5) throw new ConflictException('Maximum of 5 direct sub-builders reached');
      role = RoleName.SUBBUILDER_ADMIN;
      distributorId = parent.distributorId ?? null;
      organisationId = parent.organisationId ?? null;
      savedBusiness = await builderRepo.save(builderRepo.create({
        distributorId,
        organisationId,
        parentBuilderId: parent.id,
        name: business.name.trim(),
        email: business.email.trim().toLowerCase(),
        city: business.city.trim(),
        state: business.state.trim(),
        address: business.address?.trim() || null,
        gstin: business.gstin?.trim() || null,
        rera: business.rera?.trim() || null,
        contact: business.phone.trim(),
      }));
      builderId = savedBusiness.id;
    } else {
      throw new ForbiddenException('Not authorised to create this business type in the current workspace');
    }

    return { savedBusiness, role, distributorId, organisationId, builderId };
  }

  /**
   * Clear 409s before a new business + invitation is created: a business with
   * the same name already in this network, an email that already has a
   * pending invitation, or an email that already has an account.
   */
  private async assertNoDuplicates(
    active: NonNullable<AuthUser['activeAssignment']>,
    businessName: string,
    email: string,
  ): Promise<void> {
    let distributorId: string | null = active.distributorId ?? null;
    let organisationId: string | null = null;
    if (active.role === RoleName.ORGANISATION_ADMIN && active.organisationId) {
      const org = await this.organisationRepo.findOne({ where: { id: active.organisationId, deletedAt: IsNull() } });
      distributorId = org?.distributorId ?? null;
      organisationId = org?.id ?? null;
    }
    const name = businessName.trim().toLowerCase();
    const sameName = (alias: string) => `LOWER(TRIM(${alias}.name)) = :name AND ${alias}.deletedAt IS NULL`;
    let clash = 0;
    if (distributorId) {
      clash += await this.organisationRepo.createQueryBuilder('o')
        .where(sameName('o'), { name }).andWhere('o.distributorId = :distributorId', { distributorId }).getCount();
      clash += await this.builderRepo.createQueryBuilder('b')
        .where(sameName('b'), { name }).andWhere('b.distributorId = :distributorId', { distributorId }).getCount();
    } else if (organisationId) {
      clash += await this.organisationRepo.createQueryBuilder('o')
        .where(sameName('o'), { name })
        .andWhere('(o.id = :organisationId OR o.parentOrganisationId = :organisationId)', { organisationId }).getCount();
      clash += await this.builderRepo.createQueryBuilder('b')
        .where(sameName('b'), { name }).andWhere('b.organisationId = :organisationId', { organisationId }).getCount();
    }
    if (clash > 0) throw new ConflictException('A business with this name already exists in your network.');

    const now = Date.now();
    const pending = await this.invRepo.find({ where: { email, status: 'Pending', usedAt: IsNull(), deletedAt: IsNull() } });
    if (pending.some((i) => new Date(i.expiresAt).getTime() > now)) {
      throw new ConflictException('This email already has a pending invitation.');
    }
    const account = await this.dataSource.getRepository(User).findOne({ where: { email, deletedAt: IsNull() } });
    if (account) throw new ConflictException('An account with this email already exists.');
  }

  async createBusinessWithAdmin(user: AuthUser, dto: CreateBusinessWithAdminDto) {
    const active = user.activeAssignment;
    if (!active) throw new ForbiddenException('Active workspace required');
    const { businessType, business, admin } = dto;
    if (businessType === 'SUB_ORGANISATION' || businessType === 'SUB_BUILDER') {
      throw new BadRequestException(SUB_BUSINESS_NO_LOGIN);
    }
    if (
      businessType === 'ORGANISATION' &&
      business.rera?.trim()
    ) {
      throw new BadRequestException('RERA registration is only applicable to Builders');
    }

    const email = admin.email.trim().toLowerCase();
    const canCreate =
      (businessType === 'ORGANISATION' && active.role === RoleName.DISTRIBUTOR_ADMIN && !!active.distributorId) ||
      (businessType === 'BUILDER' && (active.role === RoleName.DISTRIBUTOR_ADMIN || active.role === RoleName.ORGANISATION_ADMIN));
    if (!canCreate) {
      throw new ForbiddenException('Not authorised to create this business type in the current workspace');
    }
    await this.assertNoDuplicates(active, business.name, email);
    const rawToken = crypto.randomBytes(32).toString('hex');
    const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

    const created = await this.dataSource.transaction(async (manager) => {
      const invRepo = manager.getRepository(Invitation);

      const { savedBusiness, role, distributorId, organisationId, builderId } =
        await this.createBusinessRecord(manager, active, businessType, business);

      const invitation = await invRepo.save(invRepo.create({
        email,
        mobile: admin.mobile.trim(),
        designation: admin.designation?.trim() || null,
        companyName: savedBusiness.name,
        role,
        distributorId: distributorId ?? '',
        organisationId,
        builderId,
        tokenHash,
        status: 'Pending',
        expiresAt,
      }));

      await this.auditLogsService.log({
        userId: user.userId,
        userName: user.username,
        actionType: 'CREATE_BUSINESS_WITH_ADMIN',
        entityType: builderId ? 'builder' : 'organisation',
        entityId: savedBusiness.id,
        distributorId: distributorId ?? undefined,
        organisationId: organisationId ?? undefined,
        // adminName + invitationId let activation name the new account after
        // the invited person (the invitations table has no name column).
        updatedValues: { businessName: savedBusiness.name, adminEmail: email, adminName: admin.fullName.trim(), invitationId: invitation.id, role },
      });

      return { savedBusiness, invitation, role };
    });

    const distId = created.invitation.distributorId;
    const dist = distId
        ? await this.dataSource.getRepository('Distributor').findOne({ where: { id: distId } })
        : null;
    const inviterBrand = (dist as any)?.bmsDisplayName || (dist as any)?.name || 'SAARK BMS';
    const mailRes = await this.mailService.sendOrganisationInvitationEmail({
      to: email,
      fullName: admin.fullName.trim(),
      organisationName: created.savedBusiness.name,
      workspaceName: created.savedBusiness.name,
      brandName: inviterBrand,
      role: created.role,
      token: rawToken,
    });
    const emailSendStatus = mailRes.sent ? 'sent' : 'failed';
    const lastSentAt = mailRes.sent ? new Date() : null;
    await this.invRepo.update(created.invitation.id, { emailSendStatus, lastSentAt });

    return {
      business: created.savedBusiness,
      invitation: {
        id: created.invitation.id,
        email: created.invitation.email,
        role: created.invitation.role,
        status: created.invitation.status,
        emailSendStatus,
        lastSentAt,
        expiresAt: created.invitation.expiresAt,
      },
      invitationEmailStatus: emailSendStatus,
    };
  }

  async inviteAdminToExistingBusiness(user: AuthUser, dto: InviteAdminToExistingBusinessDto) {
    const active = user.activeAssignment;
    if (!active) throw new ForbiddenException('Active workspace required');
    const { businessType, businessId, fullName, mobile } = dto;
    const email = dto.email.trim().toLowerCase();
    const replace = dto.replace === true;

    let companyName = '';
    let role: RoleName;
    let distributorId: string | undefined;
    let organisationId: string | undefined;
    let builderId: string | undefined;

    if (businessType === 'ORGANISATION') {
      const org = await this.organisationRepo.findOne({ where: { id: businessId, deletedAt: IsNull() } });
      if (!org) throw new NotFoundException('Organisation not found');
      if (org.parentOrganisationId) throw new BadRequestException(SUB_BUSINESS_NO_LOGIN);
      if (active.role === RoleName.DISTRIBUTOR_ADMIN && org.distributorId !== active.distributorId) {
        throw new ForbiddenException('Organisation is outside your distributor network');
      }
      if (active.role === RoleName.ORGANISATION_ADMIN && org.id !== active.organisationId && org.parentOrganisationId !== active.organisationId) {
        throw new ForbiddenException('Organisation is outside your scope');
      }
      if (active.role === RoleName.BUILDER_ADMIN) {
        throw new ForbiddenException('Organisation is outside your scope');
      }
      companyName = org.name;
      role = RoleName.ORGANISATION_ADMIN;
      distributorId = org.distributorId ?? undefined;
      organisationId = org.id;
    } else {
      const b = await this.builderRepo.findOne({ where: { id: businessId, deletedAt: IsNull() } });
      if (!b) throw new NotFoundException('Builder not found');
      if (b.parentBuilderId) throw new BadRequestException(SUB_BUSINESS_NO_LOGIN);
      if (active.role === RoleName.DISTRIBUTOR_ADMIN && b.distributorId !== active.distributorId) {
        throw new ForbiddenException('Builder is outside your distributor network');
      }
      if (active.role === RoleName.ORGANISATION_ADMIN) {
        // Own organisation or one of its sub-organisations only.
        const owner = b.organisationId
          ? await this.organisationRepo.findOne({ where: { id: b.organisationId } })
          : null;
        if (!owner || (owner.id !== active.organisationId && owner.parentOrganisationId !== active.organisationId)) {
          throw new ForbiddenException('Builder is outside your scope');
        }
      }
      if (active.role === RoleName.BUILDER_ADMIN && b.id !== active.builderId && b.parentBuilderId !== active.builderId) {
        throw new ForbiddenException('Builder is outside your scope');
      }
      companyName = b.name;
      role = b.parentBuilderId ? RoleName.SUBBUILDER_ADMIN : RoleName.BUILDER_ADMIN;
      distributorId = b.distributorId ?? undefined;
      organisationId = b.organisationId ?? undefined;
      builderId = b.id;
    }

    const dup = await this.invRepo.findOne({
      where: {
        email,
        status: 'Pending',
        usedAt: IsNull(),
        ...(builderId ? { builderId } : { organisationId }),
      },
    });
    if (dup) {
      throw new ConflictException('This email already has a pending invitation. Resend it instead.');
    }

    const activeAdmin = await this.dataSource.getRepository(UserRoleAssignment).findOne({
      where: {
        ...(builderId ? { builderId } : { organisationId }),
        role,
        isEnabled: true,
        deletedAt: IsNull(),
      },
    });
    if (activeAdmin && !replace) {
      throw new ConflictException('This business already has an active administrator. Set replace=true to invite a replacement.');
    }

    const rawToken = crypto.randomBytes(32).toString('hex');
    const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

    const inv = await this.invRepo.save(this.invRepo.create({
      email,
      mobile: mobile.trim(),
      companyName,
      role,
      distributorId: distributorId ?? '',
      organisationId: organisationId ?? null,
      builderId: builderId ?? null,
      tokenHash,
      status: 'Pending',
      isReplacement: replace,
      expiresAt,
    }));

    await this.auditLogsService.log({
      userId: user.userId,
      userName: user.username,
      actionType: replace ? 'REPLACE_BUSINESS_ADMIN' : 'INVITE_BUSINESS_ADMIN',
      entityType: builderId ? 'builder' : 'organisation',
      entityId: businessId,
      distributorId,
      organisationId,
      updatedValues: { adminEmail: email, adminName: fullName.trim(), invitationId: inv.id, role, replace },
    });

    const dist = distributorId
        ? await this.dataSource.getRepository('Distributor').findOne({ where: { id: distributorId } })
        : null;
    const inviterBrand = (dist as any)?.bmsDisplayName || (dist as any)?.name || 'SAARK BMS';
    const mailRes = await this.mailService.sendOrganisationInvitationEmail({
      to: email,
      fullName: fullName.trim(),
      organisationName: companyName,
      workspaceName: companyName,
      brandName: inviterBrand,
      role,
      token: rawToken,
    });

    return {
      invitation: {
        id: inv.id,
        email: inv.email,
        role: inv.role,
        status: inv.status,
        expiresAt: inv.expiresAt,
      },
      invitationEmailStatus: mailRes.sent ? 'sent' : 'failed',
    };
  }
}
