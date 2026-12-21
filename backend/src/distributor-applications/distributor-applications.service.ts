import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  GoneException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, IsNull, Repository } from 'typeorm';
import * as crypto from 'crypto';
import * as bcrypt from 'bcryptjs';
import { DistributorApplication } from './entities/distributor-application.entity';
import { Invitation } from './entities/invitation.entity';
import { Distributor } from '../distributors/entities/distributor.entity';
import { User } from '../users/entities/user.entity';
import { UserRoleAssignment } from '../users/entities/user-role-assignment.entity';
import { RoleName } from '../common/enums/role.enum';
import { AuthUser } from '../common/decorators/current-user.decorator';
import { AuditLogsService } from '../audit-logs/audit-logs.service';
import { MailService } from '../mail/mail.service';
import { Builder } from '../builders/entities/builder.entity';
import { Organisation } from '../organisations/entities/organisation.entity';
import { ScopeHelper } from '../common/helpers/scope.helper';
import { Society } from '../societies/entities/society.entity';
import { SocietyHeadAppointment } from '../societies/entities/society-head-appointment.entity';
import { resolveNetworkBrandName } from '../common/helpers/network.helper';
import { AuditLog } from '../audit-logs/entities/audit-log.entity';

@Injectable()
export class DistributorApplicationsService {
  constructor(
    @InjectRepository(DistributorApplication)
    private readonly appRepo: Repository<DistributorApplication>,
    @InjectRepository(Invitation)
    private readonly invRepo: Repository<Invitation>,
    private readonly dataSource: DataSource,
    private readonly auditLogsService: AuditLogsService,
    private readonly mailService: MailService,
    @InjectRepository(Organisation) private readonly organisationRepo: Repository<Organisation>,
    @InjectRepository(Builder) private readonly builderRepo: Repository<Builder>,
    @InjectRepository(Society) private readonly societyRepo: Repository<Society>,
    @InjectRepository(SocietyHeadAppointment) private readonly appointmentRepo: Repository<SocietyHeadAppointment>,
  ) {}

  private async assertInvitationAccess(user: AuthUser, invitation: Invitation) {
    if (ScopeHelper.isSuperAdmin(user)) return;
    const a = user.activeAssignment;
    if (invitation.societyId) {
      const society = await this.societyRepo.findOne({ where: { id: invitation.societyId, deletedAt: IsNull() } });
      if (!society) throw new UnauthorizedException('Invitation Society no longer exists');
      ScopeHelper.assertSocietyAccess(user, society.id, society.organisationId, society.distributorId, society.builderId);
      return;
    }
    const invitationOrganisationId = invitation.organisationId ??
      (invitation.role === RoleName.ORGANISATION_ADMIN ? invitation.distributorId : null);
    if (a.role === RoleName.DISTRIBUTOR_ADMIN) {
      if (invitation.role === RoleName.ORGANISATION_ADMIN) {
        const org = await this.organisationRepo.findOne({ where: { id: invitationOrganisationId!, deletedAt: IsNull() } });
        if (!org || org.distributorId !== a.distributorId) throw new UnauthorizedException('Invitation is outside the active Distributor');
      } else if (invitation.distributorId !== a.distributorId) throw new UnauthorizedException('Invitation is outside the active Distributor');
      return;
    }
    if (a.role === RoleName.ORGANISATION_ADMIN) {
      if (invitation.role !== RoleName.ORGANISATION_ADMIN) throw new UnauthorizedException('Invitation is outside the active Organisation');
      const orgs = await this.organisationRepo.find({ where: [{ id: a.organisationId, deletedAt: IsNull() }, { parentOrganisationId: a.organisationId, deletedAt: IsNull() }] });
      if (!orgs.some((org) => org.id === invitationOrganisationId)) throw new UnauthorizedException('Invitation is outside the active Organisation');
      return;
    }
    if ((a.role === RoleName.BUILDER_ADMIN || a.role === RoleName.SUBBUILDER_ADMIN) && invitation.builderId === a.builderId) return;
    throw new UnauthorizedException('Invitation is outside the active workspace');
  }

  async listInvitations(user: AuthUser, selectedOrganisationId?: string, selectedBuilderId?: string) {
    const invitations = await this.invRepo.find({ where: { deletedAt: IsNull() }, order: { createdAt: 'DESC' } });
    const visible: any[] = [];
    for (const invitation of invitations) {
      try { await this.assertInvitationAccess(user, invitation); } catch (_) { continue; }
      const expired = invitation.expiresAt < new Date();
      const status = invitation.status && invitation.status !== 'Legacy Unknown'
        ? invitation.status
        : invitation.usedAt ? 'Legacy Unknown' : expired ? 'Expired' : 'Pending';
      const organisationId = invitation.role === RoleName.ORGANISATION_ADMIN
        ? invitation.organisationId ?? invitation.distributorId
        : invitation.organisationId;
      if (selectedOrganisationId && organisationId !== selectedOrganisationId) continue;
      if (selectedBuilderId && invitation.builderId !== selectedBuilderId) continue;
      visible.push({ id: invitation.id, email: invitation.email, role: invitation.role, companyName: invitation.companyName, organisationId, builderId: invitation.builderId, societyId: invitation.societyId, createdAt: invitation.createdAt, expiresAt: invitation.expiresAt, status });
    }
    return visible;
  }

  async createManagedInvitation(user: AuthUser, dto: any) {
    if (![RoleName.STAFF, RoleName.TECHNICIAN].includes(dto.role as RoleName)) throw new BadRequestException('Only Staff or Technician invitations are created here');
    if (!dto.email || !dto.societyId) throw new BadRequestException('email and societyId are required');
    const society = await this.societyRepo.findOne({ where: { id: dto.societyId, deletedAt: IsNull() } });
    if (!society) throw new NotFoundException('Society not found');
    ScopeHelper.assertSocietyAccess(user, society.id, society.organisationId, society.distributorId, society.builderId);
    if ([RoleName.VIEWER, RoleName.STAFF, RoleName.TECHNICIAN].includes(user.activeAssignment.role as RoleName)) throw new UnauthorizedException('This workspace cannot send invitations');
    const existing = await this.invRepo.findOne({ where: { email: dto.email.trim().toLowerCase(), societyId: society.id, role: dto.role, status: 'Pending', deletedAt: IsNull() } });
    if (existing) throw new ConflictException('An active invitation already exists for this Society assignment');
    const rawToken = crypto.randomBytes(24).toString('hex');
    const invitation = await this.invRepo.save(this.invRepo.create({ tokenHash: this.hashToken(rawToken), email: dto.email.trim(), mobile: dto.mobile, distributorId: society.distributorId, organisationId: society.organisationId, builderId: society.builderId, societyId: society.id, companyName: society.name, role: dto.role, expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000), createdBy: user.username }));
    const mailRes = await this.mailService.sendOrganisationInvitationEmail({ to: invitation.email, fullName: dto.fullName ?? invitation.email, organisationName: society.name, workspaceName: society.name, role: dto.role, token: rawToken });
    await this.auditLogsService.log({ userId: user.userId, userName: user.username, actionType: 'CREATE_INVITATION', entityType: 'invitation', entityId: invitation.id, distributorId: society.distributorId ?? undefined, organisationId: society.organisationId ?? undefined, societyId: society.id, updatedValues: { role: dto.role, email: invitation.email } });
    return { id: invitation.id, email: invitation.email, role: invitation.role, societyId: society.id, status: mailRes.sent ? 'Captured in Test Inbox' : 'Delivery Failed', mailError: mailRes.error };
  }

  async revokeInvitation(user: AuthUser, id: string) {
    const invitation = await this.invRepo.findOne({ where: { id, deletedAt: IsNull() } });
    if (!invitation) throw new NotFoundException('Invitation not found');
    await this.assertInvitationAccess(user, invitation);
    if (invitation.usedAt || invitation.status === 'Accepted' || invitation.status === 'Revoked') throw new BadRequestException('Invitation is no longer pending');
    invitation.status = 'Revoked';
    invitation.revokedAt = new Date();
    invitation.stateChangedAt = invitation.revokedAt;
    invitation.revokedByUserId = user.userId;
    const saved = await this.invRepo.save(invitation);
    await this.auditLogsService.log({ userId: user.userId, userName: user.username, actionType: 'REVOKE_INVITATION', entityType: 'invitation', entityId: id, distributorId: invitation.distributorId, organisationId: invitation.role === RoleName.ORGANISATION_ADMIN ? invitation.organisationId ?? invitation.distributorId : invitation.organisationId ?? undefined, updatedValues: { status: 'Revoked' } });
    return { id: saved.id, status: 'Revoked' };
  }

  async resendManagedInvitation(user: AuthUser, id: string) {
    const invitation = await this.invRepo.findOne({ where: { id, deletedAt: IsNull() } });
    if (!invitation) throw new NotFoundException('Invitation not found');
    await this.assertInvitationAccess(user, invitation);
    if (invitation.usedAt || invitation.status === 'Accepted' || invitation.status === 'Revoked') throw new BadRequestException('Only pending invitations can be resent');
    // Organisation / Builder workspaces do not invite anyone except their own
    // Staff & Technicians; administrator invitations come from the Distributor.
    if ([RoleName.ORGANISATION_ADMIN, RoleName.BUILDER_ADMIN, RoleName.SUBBUILDER_ADMIN].includes(user.activeAssignment?.role as RoleName)
      && ![RoleName.STAFF, RoleName.TECHNICIAN].includes(invitation.role as RoleName)) {
      throw new ForbiddenException('Only the Distributor workspace sends administrator invitations');
    }
    invitation.status = 'Revoked';
    invitation.revokedAt = new Date();
    invitation.stateChangedAt = invitation.revokedAt;
    invitation.revokedByUserId = user.userId;
    await this.invRepo.save(invitation);
    const rawToken = crypto.randomBytes(24).toString('hex');
    const next = this.invRepo.create({ tokenHash: this.hashToken(rawToken), email: invitation.email, mobile: invitation.mobile, distributorId: invitation.distributorId, organisationId: invitation.organisationId, builderId: invitation.builderId, societyId: invitation.societyId, companyName: invitation.companyName, role: invitation.role, expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000), createdBy: user.username });
    await this.invRepo.save(next);
    const dist = next.distributorId
        ? await this.dataSource.getRepository(Distributor).findOne({ where: { id: next.distributorId } })
        : null;
    const inviterBrand = dist?.bmsDisplayName || dist?.name || 'SAARK BMS';
    const mailRes = await this.mailService.sendOrganisationInvitationEmail({ to: next.email, fullName: next.companyName, organisationName: next.companyName, workspaceName: next.companyName, brandName: inviterBrand, role: next.role, token: rawToken });
    const emailSendStatus = mailRes.sent ? 'sent' : 'failed';
    const lastSentAt = mailRes.sent ? new Date() : null;
    await this.invRepo.update(next.id, { emailSendStatus, lastSentAt });
    return { id: next.id, email: next.email, role: next.role, emailSendStatus, lastSentAt, status: mailRes.sent ? 'Captured in Test Inbox' : 'Delivery Failed', mailError: mailRes.error };
  }

  private hashToken(token: string): string {
    return crypto.createHash('sha256').update(token).digest('hex');
  }

  async publicDistributorProfile(distributorId: string) {
    throw new GoneException('Distributor-managed business applications are invitation-only');
    /* istanbul ignore next -- retained below for historical read-only compatibility */
    const distributor = await this.dataSource.getRepository(Distributor).findOne({
      where: { id: distributorId, isEnabled: true, deletedAt: IsNull() },
    });
    if (!distributor) throw new NotFoundException('Distributor application link is invalid or inactive');
    return {
      id: distributor.id,
      name: distributor.name,
      displayName: distributor.bmsDisplayName || distributor.name,
      logoUrl: distributor.logoUrl,
      primaryColor: distributor.primaryColor,
      secondaryColor: distributor.secondaryColor,
    };
  }

  async submitBusinessApplication(dto: Partial<DistributorApplication>) {
    throw new GoneException('Distributor-managed business applications are invitation-only');
    /* istanbul ignore next -- historical application records and service logic are retained */
    const businessType = dto.businessType?.toLowerCase();
    if (!['organisation', 'builder'].includes(businessType ?? '')) {
      throw new BadRequestException('businessType must be organisation or builder');
    }
    if (!dto.distributorId) throw new BadRequestException('A target Distributor is required');
    await this.publicDistributorProfile(dto.distributorId);
    const email = dto.contactEmail?.trim().toLowerCase();
    if (!dto.companyName?.trim() || !dto.contactName?.trim() || !email || !dto.contactMobile?.trim() || !dto.operatingRegion?.trim()) {
      throw new BadRequestException('Business name, administrator name, email, phone, and operating region are required');
    }
    const existing = await this.appRepo.find({ where: { distributorId: dto.distributorId, deletedAt: IsNull() } });
    const duplicate = existing.find((app) =>
      !['Rejected'].includes(app.status) &&
      (app.contactEmail.trim().toLowerCase() === email || app.companyName.trim().toLowerCase() === dto.companyName!.trim().toLowerCase()),
    );
    if (duplicate) throw new ConflictException('An active application already exists for this business or administrator email');
    return this.submit({ ...dto, businessType, contactEmail: email, companyName: dto.companyName.trim(), contactName: dto.contactName.trim(), contactMobile: dto.contactMobile.trim(), operatingRegion: dto.operatingRegion.trim() });
  }

  async submit(dto: Partial<DistributorApplication>) {
    if (
      !dto.companyName ||
      !dto.contactName ||
      !dto.contactEmail ||
      !dto.contactMobile ||
      !dto.operatingRegion
    ) {
      throw new BadRequestException(
        'Company name, contact name, email, mobile, and operating region are required',
      );
    }

    const referenceNumber = `APP-${Date.now().toString(36).toUpperCase()}`;
    const entity = this.appRepo.create({
      ...dto,
      referenceNumber,
      status: 'Submitted',
    });
    const saved = await this.appRepo.save(entity);

    await this.auditLogsService.log({
      actionType: 'CREATE',
      entityType: 'distributor_application',
      entityId: saved.id,
      updatedValues: {
        referenceNumber: saved.referenceNumber,
        companyName: saved.companyName,
        status: saved.status,
      },
    });

    return saved;
  }

  async findByReference(referenceNumber: string, contact: string) {
    const app = await this.appRepo.findOne({
      where: { referenceNumber: referenceNumber.trim(), deletedAt: IsNull() },
    });
    if (!app) throw new NotFoundException('Application not found');
    const c = contact.trim().toLowerCase();
    if (
      app.contactEmail.toLowerCase() !== c &&
      app.contactMobile.toLowerCase() !== c
    ) {
      throw new NotFoundException('Application not found for provided contact');
    }
    return {
      id: app.id,
      referenceNumber: app.referenceNumber,
      companyName: app.companyName,
      status: app.status,
      adminRemarks: app.adminRemarks,
      createdAt: app.createdAt,
      updatedAt: app.updatedAt,
    };
  }

  async findAllAdmin(user: AuthUser) {
    const where: any = { deletedAt: IsNull() };
    if (!ScopeHelper.isSuperAdmin(user)) where.distributorId = user.activeAssignment.distributorId;
    return this.appRepo.find({
      where,
      order: { createdAt: 'DESC' },
    });
  }

  async updateStatus(
    user: AuthUser,
    id: string,
    status: string,
    remarks?: string,
  ) {
    const app = await this.appRepo.findOne({
      where: { id, deletedAt: IsNull() },
    });
    if (!app) throw new NotFoundException('Application not found');
    app.status = status;
    if (remarks !== undefined) app.adminRemarks = remarks;
    app.updatedBy = user.username;
    return this.appRepo.save(app);
  }

  async approve(user: AuthUser, id: string, remarks?: string) {
    return this.dataSource.transaction(async (manager) => {
      const app = await manager.findOne(DistributorApplication, {
        where: { id, deletedAt: IsNull() },
      });
      if (!app) throw new NotFoundException('Application not found');
      if (user.activeAssignment.role === RoleName.DISTRIBUTOR_ADMIN && app.distributorId !== user.activeAssignment.distributorId) {
        throw new UnauthorizedException('Application is outside the active Distributor network');
      }
      if (user.activeAssignment.role === RoleName.DISTRIBUTOR_ADMIN && !app.distributorId) {
        throw new UnauthorizedException('Only the targeted Distributor may approve this application');
      }
      if (['Approved', 'Rejected'].includes(app.status)) {
        throw new ConflictException(`Application is already ${app.status.toLowerCase()}`);
      }

      if (app.businessType?.toLowerCase() === 'builder') {
        if (!app.distributorId) throw new BadRequestException('Builder application must target a Distributor network');
        const distributor = await manager.findOne(Distributor, { where: { id: app.distributorId, deletedAt: IsNull() } });
        if (!distributor) throw new NotFoundException('Target Distributor not found');
        const builder = await manager.save(Builder, manager.create(Builder, {
          name: app.companyName, distributorId: distributor.id, organisationId: null,
          city: app.city, state: app.state, contact: app.contactMobile, createdBy: user.username, updatedBy: user.username,
        }));
        app.status = 'Approved'; app.adminRemarks = remarks ?? 'Approved by Distributor administrator'; app.updatedBy = user.username; await manager.save(app);
        const rawToken = crypto.randomBytes(24).toString('hex');
        await manager.save(Invitation, manager.create(Invitation, {
          tokenHash: this.hashToken(rawToken), email: app.contactEmail, mobile: app.contactMobile,
          distributorId: distributor.id, organisationId: null, builderId: builder.id, companyName: builder.name,
          role: RoleName.BUILDER_ADMIN, expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000), createdBy: user.username,
        }));
        const mailRes = await this.mailService.sendOrganisationInvitationEmail({ to: app.contactEmail, fullName: app.contactName, organisationName: builder.name, workspaceName: builder.name, role: RoleName.BUILDER_ADMIN, token: rawToken });
        return { application: app, builder, invitationStatus: mailRes.sent ? 'Captured in Test Inbox' : 'Delivery Failed', mailError: mailRes.error };
      }

      if (!app.businessType || app.businessType.toLowerCase() !== 'organisation') {
        let savedDist = await manager.findOne(Distributor, { where: { name: app.companyName, deletedAt: IsNull() } });
        if (!savedDist) savedDist = await manager.save(manager.create(Distributor, {
          name: app.companyName, ownerName: app.contactName || app.companyName, address: app.address,
          city: app.city, state: app.state, pincode: app.pinCode, isEnabled: true,
          createdBy: user.username, updatedBy: user.username,
        }));
        app.status = 'Approved'; app.distributorId = savedDist.id; app.adminRemarks = remarks ?? 'Approved by SAARK Administrator'; app.updatedBy = user.username; await manager.save(app);
        const rawToken = crypto.randomBytes(24).toString('hex');
        await manager.save(Invitation, manager.create(Invitation, {
          tokenHash: this.hashToken(rawToken), email: app.contactEmail, mobile: app.contactMobile,
          distributorId: savedDist.id, companyName: app.companyName, role: RoleName.DISTRIBUTOR_ADMIN,
          expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000), createdBy: user.username,
        }));
        return { application: app, distributor: savedDist, rawToken };
      }
      if (!app.distributorId) throw new BadRequestException('Business application must target a Distributor network');
      const distributor = await manager.findOne(Distributor, { where: { id: app.distributorId, deletedAt: IsNull() } });
      if (!distributor) throw new NotFoundException('Target Distributor not found');
      const organisation = await manager.save(Organisation, manager.create(Organisation, {
        name: app.companyName, distributorId: distributor.id, address: app.address,
        pincode: app.pinCode, contact: app.contactMobile, isEnabled: true,
        createdBy: user.username, updatedBy: user.username,
      }));
      app.status = 'Approved'; app.adminRemarks = remarks ?? 'Approved by Distributor administrator'; app.updatedBy = user.username; await manager.save(app);
      const rawToken = crypto.randomBytes(24).toString('hex');
      await manager.save(Invitation, manager.create(Invitation, {
        tokenHash: this.hashToken(rawToken), email: app.contactEmail, mobile: app.contactMobile,
          distributorId: distributor.id, organisationId: organisation.id, companyName: organisation.name, role: RoleName.ORGANISATION_ADMIN,
        expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000), createdBy: user.username,
      }));
      const mailRes = await this.mailService.sendOrganisationInvitationEmail({ to: app.contactEmail, fullName: app.contactName, organisationName: organisation.name, workspaceName: organisation.name, role: RoleName.ORGANISATION_ADMIN, token: rawToken });
      await this.auditLogsService.log({ userId: user.userId, userName: user.username, actionType: 'APPROVE', entityType: 'organisation_application', entityId: app.id, distributorId: distributor.id, organisationId: organisation.id, updatedValues: { status: 'Approved', organisationId: organisation.id } });
      return { application: app, organisation, invitationStatus: mailRes.sent ? 'Captured in Test Inbox' : 'Delivery Failed', mailError: mailRes.error };
    }).then(async (result) => {
      if ((result as any).invitationStatus) return result;
      const distributorResult = result as any;
      const mailRes = await this.mailService.sendDistributorApprovalEmail({
        to: distributorResult.application.contactEmail,
        contactName: distributorResult.application.contactName,
        companyName: distributorResult.application.companyName,
        referenceNumber: distributorResult.application.referenceNumber,
        distributorId: distributorResult.distributor.id,
        token: distributorResult.rawToken,
      });
      return {
        application: distributorResult.application,
        distributor: distributorResult.distributor,
        invitationStatus: mailRes.sent ? 'Captured in Test Inbox' : 'Delivery Failed',
        mailError: mailRes.error,
      };
    });
  }

  async resendInvitation(user: AuthUser, id: string) {
    const app = await this.appRepo.findOne({
      where: { id, deletedAt: IsNull() },
    });
    if (!app) throw new NotFoundException('Application not found');
    if (app.status !== 'Approved' || !app.distributorId) {
      throw new BadRequestException('Only approved applications can resend invitations');
    }

    // Invalidate previous unused invitations
    await this.invRepo
      .createQueryBuilder()
      .update(Invitation)
      .set({ usedAt: new Date() })
      .where('distributor_id = :distId AND used_at IS NULL', {
        distId: app.distributorId,
      })
      .execute();

    const rawToken = crypto.randomBytes(24).toString('hex');
    const tokenHash = this.hashToken(rawToken);
    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);

    await this.invRepo.save(
      this.invRepo.create({
        tokenHash,
        email: app.contactEmail,
        mobile: app.contactMobile,
        distributorId: app.distributorId,
        companyName: app.companyName,
        role: RoleName.DISTRIBUTOR_ADMIN,
        expiresAt,
        createdBy: user.username,
      }),
    );

    const mailRes = await this.mailService.sendDistributorApprovalEmail({
      to: app.contactEmail,
      contactName: app.contactName,
      companyName: app.companyName,
      referenceNumber: app.referenceNumber,
      distributorId: app.distributorId,
      token: rawToken,
    });

    await this.auditLogsService.log({
      userId: user.userId,
      userName: user.username,
      actionType: 'RESEND_INVITATION',
      entityType: 'distributor_application',
      entityId: app.id,
      distributorId: app.distributorId,
      updatedValues: {
        invitationStatus: mailRes.sent ? 'Captured in Test Inbox' : 'Delivery Failed',
      },
    });

    return {
      application: app,
      invitationStatus: mailRes.sent ? 'Captured in Test Inbox' : 'Delivery Failed',
      mailError: mailRes.error,
    };
  }

  async reject(user: AuthUser, id: string, remarks: string) {
    const app = await this.appRepo.findOne({
      where: { id, deletedAt: IsNull() },
    });
    if (!app) throw new NotFoundException('Application not found');
    if (!ScopeHelper.isSuperAdmin(user) && app.distributorId !== user.activeAssignment.distributorId) {
      throw new UnauthorizedException('Application is outside the active Distributor network');
    }
    if (['Approved', 'Rejected'].includes(app.status)) throw new ConflictException(`Application is already ${app.status.toLowerCase()}`);
    app.status = 'Rejected';
    app.adminRemarks = remarks || 'Rejected by SAARK Administrator';
    app.updatedBy = user.username;
    const saved = await this.appRepo.save(app);

    await this.auditLogsService.log({
      userId: user.userId,
      userName: user.username,
      actionType: 'REJECT',
      entityType: 'distributor_application',
      entityId: app.id,
      updatedValues: { status: 'Rejected', remarks: app.adminRemarks },
    });

    return saved;
  }

  async verifyInvitation(token: string) {
    const tokenHash = this.hashToken(token.trim());
    const inv = await this.invRepo.findOne({
      where: { tokenHash, deletedAt: IsNull() },
    });
    if (!inv) throw new NotFoundException('Invalid invitation token');
    if (inv.usedAt || inv.status === 'Accepted') throw new BadRequestException('Invitation already used');
    if (inv.status === 'Revoked') throw new BadRequestException('Invitation has been revoked');
    if (inv.expiresAt < new Date()) {
      if (inv.status !== 'Expired') { inv.status = 'Expired'; inv.expiredAt = inv.expiresAt; inv.stateChangedAt = inv.expiresAt; await this.invRepo.save(inv); }
      throw new BadRequestException('Invitation has expired');
    }
    const network = await this.invitationNetwork(inv);
    return {
      companyName: inv.companyName,
      email: inv.email,
      mobile: inv.mobile,
      role: inv.role,
      distributorId: inv.distributorId,
      organisationId: inv.role === RoleName.ORGANISATION_ADMIN ? inv.organisationId ?? inv.distributorId : undefined,
      builderId: inv.builderId ?? undefined,
      societyId: (inv.role === RoleName.SOCIETY_ADMIN ? inv.societyId ?? inv.distributorId : inv.societyId) ?? undefined,
      // Lets the activation page send network businesses to the Distributor
      // portal and independent ones to the Organisation/Builder portal, and
      // show the network's brand (the Distributor's, or SAARK BMS).
      inDistributorNetwork: !!network.distributorId,
      brandName: network.brandName,
    };
  }

  /** Distributor network and brand of the invited workspace, resolved through its real parent chain. */
  private async invitationNetwork(inv: Invitation): Promise<{ distributorId: string | null; brandName: string }> {
    const m = this.dataSource.manager;
    const role = inv.role as RoleName;
    // Society Head invitations historically store the target society in distributorId.
    const start = role === RoleName.SOCIETY_ADMIN
      ? { societyId: inv.societyId ?? inv.distributorId }
      : role === RoleName.STAFF || role === RoleName.TECHNICIAN
        ? { societyId: inv.societyId, builderId: inv.builderId, organisationId: inv.organisationId }
        : role === RoleName.ORGANISATION_ADMIN
          ? { organisationId: inv.organisationId ?? inv.distributorId }
          : role === RoleName.BUILDER_ADMIN || role === RoleName.SUBBUILDER_ADMIN
            ? { builderId: inv.builderId, organisationId: inv.organisationId }
            : {};
    const resolved = await resolveNetworkBrandName(m, start);
    if (resolved.distributorId || !inv.distributorId || role === RoleName.SOCIETY_ADMIN) return resolved;
    // Otherwise distributorId names the Distributor itself (if such a Distributor exists).
    return resolveNetworkBrandName(m, { distributorId: (await m.findOne(Distributor, { where: { id: inv.distributorId } }))?.id ?? null });
  }

  /**
   * The invited administrator's own name, recorded with the invite in the
   * audit log (Organisation / Builder invites). Null when not recorded, e.g.
   * older invitations; activation then keeps the previous behaviour.
   */
  private async invitedPersonName(manager: import('typeorm').EntityManager, inv: Invitation): Promise<string | null> {
    try {
      const rows = await manager.getRepository(AuditLog)
        .createQueryBuilder('l')
        .where('l.actionType IN (:...types)', { types: ['CREATE_BUSINESS_WITH_ADMIN', 'INVITE_BUSINESS_ADMIN', 'REPLACE_BUSINESS_ADMIN'] })
        .andWhere('l.updatedValues LIKE :needle', { needle: `%"invitationId":"${inv.id}"%` })
        .orderBy('l.createdAt', 'DESC')
        .limit(1)
        .getMany();
      const name = rows[0]?.updatedValues ? JSON.parse(rows[0].updatedValues)?.adminName : null;
      return typeof name === 'string' && name.trim() ? name.trim() : null;
    } catch {
      return null;
    }
  }

  async activateInvitation(token: string, password: string, authUser?: AuthUser | null) {
    if (!password || password.length < 12) {
      throw new BadRequestException('Password must be at least 12 characters');
    }
    const tokenHash = this.hashToken(token.trim());
    return this.dataSource.transaction(async (manager) => {
      const inv = await manager.findOne(Invitation, {
        where: { tokenHash, deletedAt: IsNull() },
      });
      if (!inv) throw new NotFoundException('Invalid invitation token');
      if (inv.usedAt || inv.status === 'Accepted') throw new BadRequestException('Invitation already used');
      if (inv.status === 'Revoked') throw new BadRequestException('Invitation has been revoked');
      if (inv.expiresAt < new Date()) {
        inv.status = 'Expired'; inv.expiredAt = inv.expiresAt; inv.stateChangedAt = inv.expiresAt; await manager.save(inv);
        throw new BadRequestException('Invitation has expired');
      }

      let user = await manager.findOne(User, {
        where: { email: inv.email, deletedAt: IsNull() },
      });
      if (!user) {
        const passwordHash = await bcrypt.hash(password, 10);
        user = manager.create(User, {
          fullName: (await this.invitedPersonName(manager, inv)) ?? inv.companyName,
          email: inv.email,
          contactNumber: inv.mobile,
          username: inv.email,
          passwordHash,
          isEnabled: true,
        });
        user = await manager.save(user);
      } else {
        if (!authUser || authUser.userId !== user.id || authUser.email !== user.email) {
          throw new UnauthorizedException(
            'This invitation belongs to an existing account. Sign in as that account before activation.',
          );
        }
        if (!user.isEnabled) {
          throw new UnauthorizedException('The existing account is disabled');
        }
      }

      const isSocAdmin = inv.role === RoleName.SOCIETY_ADMIN;
      const isOrgAdmin = inv.role === RoleName.ORGANISATION_ADMIN;
      const isBuilderAdmin = inv.role === RoleName.BUILDER_ADMIN || inv.role === RoleName.SUBBUILDER_ADMIN;
      const isStaff = inv.role === RoleName.STAFF || inv.role === RoleName.TECHNICIAN;
      const targetSocietyId = inv.societyId ?? inv.distributorId;
      const targetOrganisationId = inv.organisationId ?? inv.distributorId;
      const society = isSocAdmin && targetSocietyId
        ? await manager.findOne(Society, { where: { id: targetSocietyId, deletedAt: IsNull() } })
        : null;
      if (isSocAdmin && !society) throw new NotFoundException('Invited society not found');
      // Invitation audit fields historically store usernames. Appointment rows require the user ID.
      const issuer = isSocAdmin && inv.createdBy
        ? await manager.findOne(User, { where: [{ username: inv.createdBy }, { id: inv.createdBy }] })
        : null;
      if (isSocAdmin && !issuer) throw new ConflictException('Invitation issuer unavailable. Request a new invitation.');
      const existingAssign = await manager.findOne(UserRoleAssignment, {
        where: isSocAdmin
          ? {
              userId: user.id,
              societyId: targetSocietyId,
              role: inv.role,
              deletedAt: IsNull(),
            }
          : isOrgAdmin
          ? {
              userId: user.id,
              organisationId: targetOrganisationId,
              role: inv.role,
              deletedAt: IsNull(),
            }
          : isBuilderAdmin
          ? { userId: user.id, builderId: inv.builderId, role: inv.role, deletedAt: IsNull() }
          : isStaff
          ? { userId: user.id, societyId: inv.societyId, role: inv.role, deletedAt: IsNull() }
          : {
              userId: user.id,
              distributorId: inv.distributorId,
              role: inv.role,
              deletedAt: IsNull(),
            },
      });
      let replacedHeadCount = 0;
      if (isSocAdmin) {
        const activeHeads = await manager.find(UserRoleAssignment, {
          where: { societyId: targetSocietyId, role: RoleName.SOCIETY_ADMIN, deletedAt: IsNull() },
        });
        for (const activeHead of activeHeads) {
          if (activeHead.userId === user.id) continue;
          activeHead.deletedAt = new Date();
          activeHead.isEnabled = false;
          activeHead.updatedBy = user.username;
          await manager.save(activeHead);
          replacedHeadCount++;
        }
        if (replacedHeadCount > 0) {
          await manager.update(
            SocietyHeadAppointment,
            { societyId: targetSocietyId, status: 'Active' },
            { status: 'Revoked', revokedByUserId: user.id, revokedAt: new Date() },
          );
        }
      }
      if (!existingAssign) {
        await manager.save(
          manager.create(UserRoleAssignment, {
            userId: user.id,
            role: inv.role,
            ...(isSocAdmin
              ? { societyId: targetSocietyId, distributorId: society.distributorId, organisationId: society.organisationId, builderId: society.builderId }
              : isOrgAdmin
              ? { organisationId: targetOrganisationId }
              : isBuilderAdmin
              ? { distributorId: inv.distributorId, organisationId: inv.organisationId, builderId: inv.builderId }
              : isStaff
              ? { distributorId: inv.distributorId, organisationId: inv.organisationId, builderId: inv.builderId, societyId: inv.societyId }
              : { distributorId: inv.distributorId }),
            isEnabled: true,
          }),
        );
      }

      if (isSocAdmin) {
        await manager.save(manager.create(SocietyHeadAppointment, { societyId: targetSocietyId, userId: user.id, invitationId: inv.id, status: 'Active', appointedByUserId: issuer.id }));
      }
      if (inv.isReplacement && isOrgAdmin && targetOrganisationId) {
        await manager
          .getRepository(UserRoleAssignment)
          .createQueryBuilder()
          .update(UserRoleAssignment)
          .set({ isEnabled: false })
          .where('organisation_id = :orgId AND role = :role AND user_id != :userId AND is_enabled = true AND deleted_at IS NULL', {
            orgId: targetOrganisationId,
            role: inv.role,
            userId: user.id,
          })
          .execute();
      }
      if (inv.isReplacement && isBuilderAdmin && inv.builderId) {
        await manager
          .getRepository(UserRoleAssignment)
          .createQueryBuilder()
          .update(UserRoleAssignment)
          .set({ isEnabled: false })
          .where('builder_id = :builderId AND role = :role AND user_id != :userId AND is_enabled = true AND deleted_at IS NULL', {
            builderId: inv.builderId,
            role: inv.role,
            userId: user.id,
          })
          .execute();
      }
      inv.usedAt = new Date();
      inv.status = 'Accepted';
      inv.acceptedAt = inv.usedAt;
      inv.stateChangedAt = inv.usedAt;
      await manager.save(inv);

      await this.auditLogsService.log({
        userId: user.id,
        userName: user.username,
        actionType: 'ACTIVATE',
        entityType: isSocAdmin ? 'society' : isOrgAdmin ? 'organisation' : isBuilderAdmin ? 'builder' : 'distributor',
        entityId: isSocAdmin ? targetSocietyId : inv.distributorId,
        distributorId: isSocAdmin ? society.distributorId : isOrgAdmin ? undefined : inv.distributorId,
        organisationId: isOrgAdmin ? targetOrganisationId : undefined,
        societyId: isSocAdmin ? targetSocietyId : undefined,
        updatedValues: { builderId: inv.builderId ?? undefined, replacedHeadCount },
      });

      return {
        activated: true,
        email: user.email,
        companyName: inv.companyName,
        role: inv.role,
        organisationId: isOrgAdmin ? targetOrganisationId : undefined,
        societyId: isSocAdmin ? targetSocietyId : undefined,
      };
    });
  }

}
