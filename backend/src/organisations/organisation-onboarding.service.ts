import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, IsNull, Repository } from 'typeorm';
import * as bcrypt from 'bcryptjs';
import * as crypto from 'crypto';
import { Organisation } from './entities/organisation.entity';
import { User } from '../users/entities/user.entity';
import { UserRoleAssignment } from '../users/entities/user-role-assignment.entity';
import { Invitation } from '../distributor-applications/entities/invitation.entity';
import { RoleName } from '../common/enums/role.enum';
import { AuthUser } from '../common/decorators/current-user.decorator';
import { ScopeHelper } from '../common/helpers/scope.helper';
import { AuditLogsService } from '../audit-logs/audit-logs.service';
import { MailService } from '../mail/mail.service';

@Injectable()
export class OrganisationOnboardingService {
  constructor(
    @InjectRepository(Organisation) private readonly orgRepo: Repository<Organisation>,
    @InjectRepository(User) private readonly userRepo: Repository<User>,
    @InjectRepository(UserRoleAssignment) private readonly assignmentRepo: Repository<UserRoleAssignment>,
    @InjectRepository(Invitation) private readonly invitationRepo: Repository<Invitation>,
    private readonly dataSource: DataSource,
    private readonly auditLogsService: AuditLogsService,
    private readonly mailService: MailService,
  ) {}

  /**
   * Public self-registration creates an enabled Organisation Admin with no approval step, so a
   * deployed backend (production or PostgreSQL) refuses it unless explicitly allowed.
   */
  private publicRegistrationAllowed(): boolean {
    const flag = process.env.ALLOW_PUBLIC_ORGANISATION_REGISTRATION;
    if (flag === 'true') return true;
    if (flag === 'false') return false;
    const deployed =
      process.env.NODE_ENV === 'production' ||
      /^postgres(ql)?:\/\//i.test((process.env.DATABASE_URL || '').trim());
    return !deployed;
  }

  async registerIndependent(dto: any) {
    if (!this.publicRegistrationAllowed()) {
      throw new ForbiddenException(
        'Public organisation registration is disabled. Ask SAARK for an invitation.',
      );
    }
    const name = dto?.name?.trim();
    const fullName = dto?.fullName?.trim();
    const email = dto?.email?.trim().toLowerCase();
    const username = (dto?.username || email)?.trim().toLowerCase();
    if (!name || !fullName || !email || !username || !dto?.password || dto.password.length < 12) {
      throw new BadRequestException('name, fullName, email, username and a 12-character password are required');
    }
    const existing = await this.userRepo.findOne({ where: [{ email }, { username }] });
    if (existing) throw new ConflictException('Email or username already exists');
    const duplicateOrg = await this.orgRepo.findOne({ where: { name, parentOrganisationId: null, deletedAt: IsNull() } });
    if (duplicateOrg) throw new ConflictException('Organisation already exists');
    return this.dataSource.transaction(async (manager) => {
      const org = await manager.save(Organisation, manager.create(Organisation, {
        name, distributorId: null, parentOrganisationId: null, contact: dto.contact?.trim() || null,
        address: dto.address?.trim() || null, pincode: dto.pincode?.trim() || null,
        createdBy: username, updatedBy: username,
      }));
      const user = await manager.save(User, manager.create(User, {
        fullName, email, username, contactNumber: dto.contact?.trim() || null,
        passwordHash: await bcrypt.hash(dto.password, 10), isEnabled: true,
        createdBy: username, updatedBy: username,
      }));
      await manager.save(UserRoleAssignment, manager.create(UserRoleAssignment, {
        userId: user.id, role: RoleName.ORGANISATION_ADMIN, organisationId: org.id,
        distributorId: null, createdBy: username, updatedBy: username,
      }));
      await this.auditLogsService.log({ userId: user.id, userName: username, actionType: 'CREATE', entityType: 'organisation', entityId: org.id, organisationId: org.id, updatedValues: { name, independent: true } });
      return { registered: true, organisationId: org.id, email, username };
    });
  }

  async inviteAdministrator(user: AuthUser, organisationId: string, dto: any) {
    if (![RoleName.SUPER_ADMIN, RoleName.DISTRIBUTOR_ADMIN, RoleName.ORGANISATION_ADMIN].includes(user.activeAssignment.role as RoleName)) {
      throw new ForbiddenException('Only an authorised organisation administrator may send invitations');
    }
    const org = await this.orgRepo.findOne({ where: { id: organisationId, deletedAt: IsNull() } });
    if (!org) throw new NotFoundException('Organisation not found');
    if (!ScopeHelper.isSuperAdmin(user)) {
      if (user.activeAssignment.role === RoleName.DISTRIBUTOR_ADMIN && org.distributorId !== user.activeAssignment.distributorId) throw new ForbiddenException('Organisation is outside the active distributor');
      if (user.activeAssignment.role === RoleName.ORGANISATION_ADMIN && org.id !== user.activeAssignment.organisationId && org.parentOrganisationId !== user.activeAssignment.organisationId) throw new ForbiddenException('Organisation is outside your organisation network');
    }
    const email = dto?.email?.trim().toLowerCase();
    const fullName = dto?.fullName?.trim();
    if (!email || !fullName) throw new BadRequestException('Full name and email are required');
    const existing = await this.userRepo.findOne({ where: { email, deletedAt: IsNull() } });
    if (existing) throw new ConflictException('An account already exists for this email; sign in before accepting an additional assignment');
    const activeInvite = await this.invitationRepo.findOne({ where: { email, role: RoleName.ORGANISATION_ADMIN, status: 'Pending', deletedAt: IsNull() } });
    if (activeInvite && (activeInvite.organisationId === org.id || activeInvite.distributorId === org.id)) throw new ConflictException('An active administrator invitation already exists for this organisation');
    const rawToken = crypto.randomBytes(24).toString('hex');
    await this.invitationRepo.save(this.invitationRepo.create({
      tokenHash: crypto.createHash('sha256').update(rawToken).digest('hex'),
      email, mobile: dto.mobile?.trim() || '', distributorId: org.distributorId, organisationId: org.id, companyName: org.name,
      role: RoleName.ORGANISATION_ADMIN, expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
      createdBy: user.username,
    }));
    const mailRes = await this.mailService.sendOrganisationInvitationEmail({ to: email, fullName, organisationName: org.name, workspaceName: org.name, role: RoleName.ORGANISATION_ADMIN, token: rawToken });
    await this.auditLogsService.log({ userId: user.userId, userName: user.username, actionType: 'INVITE', entityType: 'organisation', entityId: org.id, distributorId: org.distributorId ?? undefined, organisationId: org.id, updatedValues: { email, invitationStatus: mailRes.sent ? 'Captured in Test Inbox' : 'Delivery Failed' } });
    return { organisationId: org.id, organisationName: org.name, email, invitationStatus: mailRes.sent ? 'Captured in Test Inbox' : 'Delivery Failed', mailError: mailRes.error };
  }
}
