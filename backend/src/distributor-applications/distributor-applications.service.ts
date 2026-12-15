import {
  BadRequestException,
  ConflictException,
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
import { FirebaseService } from '../auth/firebase.service';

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
    private readonly firebaseService: FirebaseService,
  ) {}

  private hashToken(token: string): string {
    return crypto.createHash('sha256').update(token).digest('hex');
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

  async findAllAdmin() {
    return this.appRepo.find({
      where: { deletedAt: IsNull() },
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
      if (app.status === 'Approved' && app.distributorId) {
        throw new ConflictException('Application is already approved');
      }

      let savedDist = await manager.findOne(Distributor, {
        where: { name: app.companyName, deletedAt: IsNull() },
      });
      if (!savedDist) {
        const dist = manager.create(Distributor, {
          name: app.companyName,
          ownerName: app.contactName || app.companyName,
          address: app.address,
          city: app.city,
          state: app.state,
          pincode: app.pinCode,
          isEnabled: true,
          createdBy: user.username,
          updatedBy: user.username,
        });
        savedDist = await manager.save(dist);
      }

      app.status = 'Approved';
      app.distributorId = savedDist.id;
      app.adminRemarks = remarks ?? 'Approved by SAARK Administrator';
      app.updatedBy = user.username;
      await manager.save(app);

      const rawToken = crypto.randomBytes(24).toString('hex');
      const tokenHash = this.hashToken(rawToken);
      const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

      const inv = manager.create(Invitation, {
        tokenHash,
        email: app.contactEmail,
        mobile: app.contactMobile,
        distributorId: savedDist.id,
        companyName: app.companyName,
        role: RoleName.DISTRIBUTOR_ADMIN,
        expiresAt,
        createdBy: user.username,
      });
      await manager.save(inv);

      await this.auditLogsService.log({
        userId: user.userId,
        userName: user.username,
        actionType: 'APPROVE',
        entityType: 'distributor_application',
        entityId: app.id,
        distributorId: savedDist.id,
        updatedValues: {
          status: 'Approved',
          distributorId: savedDist.id,
        },
      });

      return {
        application: app,
        distributor: savedDist,
        rawToken,
      };
    }).then(async (result) => {
      const mailRes = await this.mailService.sendDistributorApprovalEmail({
        to: result.application.contactEmail,
        contactName: result.application.contactName,
        companyName: result.application.companyName,
        referenceNumber: result.application.referenceNumber,
        distributorId: result.distributor.id,
        token: result.rawToken,
      });
      return {
        application: result.application,
        distributor: result.distributor,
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
    if (inv.usedAt) throw new BadRequestException('Invitation already used');
    if (inv.expiresAt < new Date()) {
      throw new BadRequestException('Invitation has expired');
    }
    return {
      companyName: inv.companyName,
      email: inv.email,
      mobile: inv.mobile,
      role: inv.role,
      distributorId: inv.distributorId,
    };
  }

  async activateInvitation(token: string, password: string, authUser?: AuthUser | null) {
    if (!password || password.length < 6) {
      throw new BadRequestException('Password must be at least 6 characters');
    }
    const tokenHash = this.hashToken(token.trim());
    let createdFirebaseUid: string | null = null;
    const preInv = await this.invRepo.findOne({ where: { tokenHash, deletedAt: IsNull() } });
    if (preInv) {
      const existingUser = await this.dataSource.getRepository(User).findOne({
        where: { email: preInv.email, deletedAt: IsNull() },
      });
      if (!existingUser) {
        createdFirebaseUid = await this.firebaseService.createUser(
          preInv.email,
          password,
          preInv.companyName,
        );
      }
    }

    try {
      return await this.dataSource.transaction(async (manager) => {
        const inv = await manager.findOne(Invitation, {
          where: { tokenHash, deletedAt: IsNull() },
        });
        if (!inv) throw new NotFoundException('Invalid invitation token');
        if (inv.usedAt) throw new BadRequestException('Invitation already used');
        if (inv.expiresAt < new Date()) {
          throw new BadRequestException('Invitation has expired');
        }

        let user = await manager.findOne(User, {
          where: { email: inv.email, deletedAt: IsNull() },
        });
        if (!user) {
          const passwordHash = await bcrypt.hash(password, 10);
          user = manager.create(User, {
            fullName: inv.companyName,
            email: inv.email,
            contactNumber: inv.mobile,
            username: inv.email,
            passwordHash,
            firebaseUid: createdFirebaseUid,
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
      const existingAssign = await manager.findOne(UserRoleAssignment, {
        where: isSocAdmin
          ? {
              userId: user.id,
              societyId: inv.distributorId,
              role: inv.role,
              deletedAt: IsNull(),
            }
          : {
              userId: user.id,
              distributorId: inv.distributorId,
              role: inv.role,
              deletedAt: IsNull(),
            },
      });
      if (!existingAssign) {
        await manager.save(
          manager.create(UserRoleAssignment, {
            userId: user.id,
            role: inv.role,
            ...(isSocAdmin
              ? { societyId: inv.distributorId }
              : { distributorId: inv.distributorId }),
            isEnabled: true,
          }),
        );
      }

      inv.usedAt = new Date();
      await manager.save(inv);

      await this.auditLogsService.log({
        userId: user.id,
        userName: user.username,
        actionType: 'ACTIVATE',
        entityType: 'distributor',
        entityId: inv.distributorId,
        distributorId: inv.distributorId,
      });

      return {
        activated: true,
        email: user.email,
        companyName: inv.companyName,
      };
      });
    } catch (err) {
      if (createdFirebaseUid) {
        await this.firebaseService.deleteUser(createdFirebaseUid).catch(() => undefined);
      }
      throw err;
    }
  }
}
