import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, IsNull, Repository } from 'typeorm';
import * as crypto from 'crypto';
import * as bcrypt from 'bcryptjs';
import { AuthUser } from '../common/decorators/current-user.decorator';
import { RoleName } from '../common/enums/role.enum';
import { AuditLogsService } from '../audit-logs/audit-logs.service';
import { MailService } from '../mail/mail.service';
import { Distributor } from '../distributors/entities/distributor.entity';
import { User } from '../users/entities/user.entity';
import { UserRoleAssignment } from '../users/entities/user-role-assignment.entity';
import { Invitation } from '../distributor-applications/entities/invitation.entity';
import { JoinRequest } from './entities/join-request.entity';
import { EmailVerificationCode } from './entities/email-verification-code.entity';
import { BusinessOnboardingService } from './business-onboarding.service';

@Injectable()
export class JoinRequestsService {
  private readonly rateMap = new Map<string, number[]>();

  constructor(
    private readonly dataSource: DataSource,
    private readonly auditLogsService: AuditLogsService,
    private readonly mailService: MailService,
    private readonly onboardingService: BusinessOnboardingService,
    @InjectRepository(JoinRequest)
    private readonly joinRepo: Repository<JoinRequest>,
    @InjectRepository(EmailVerificationCode)
    private readonly codeRepo: Repository<EmailVerificationCode>,
  ) {}

  private checkRateLimit(key: string, max = 10, windowMs = 60_000) {
    const now = Date.now();
    const hits = (this.rateMap.get(key) || []).filter((t) => now - t < windowMs);
    if (hits.length >= max) {
      throw new HttpException(
        'Too many attempts. Try again later.',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    hits.push(now);
    this.rateMap.set(key, hits);
  }

  async searchDistributors(q: string, ip = 'local') {
    this.checkRateLimit(`search:${ip}`, 30, 60_000);
    const term = (q || '').trim().toLowerCase();
    if (term.length < 3) return [];
    const rows = await this.dataSource
      .getRepository(Distributor)
      .createQueryBuilder('d')
      .where('d.isEnabled = true AND d.deletedAt IS NULL AND d.allowJoinRequests = true')
      .andWhere('(LOWER(d.name) LIKE :q OR LOWER(COALESCE(d.bmsDisplayName, \'\')) LIKE :q)', {
        q: `%${term}%`,
      })
      .take(20)
      .getMany();
    return rows.map((d) => ({
      id: d.id,
      displayName: d.bmsDisplayName || d.name,
      city: (d as any).city ?? null,
    }));
  }

  async submitJoinRequest(body: any, ip = 'local') {
    const email = String(body?.applicant?.email || '').trim().toLowerCase();
    this.checkRateLimit(`join:${ip}`, 10, 60_000);
    if (email) this.checkRateLimit(`join:${email}`, 5, 60_000);

    const distributorId = String(body?.distributorId || '').trim();
    const businessType = String(body?.businessType || '').toUpperCase();
    const business = body?.business || {};
    const applicant = body?.applicant || {};
    const password = String(body?.password || '');

    if (!distributorId || !['ORGANISATION', 'BUILDER'].includes(businessType)) {
      throw new BadRequestException('Valid distributorId and businessType are required');
    }
    if (!business?.name || !business?.email || !business?.phone || !business?.city || !business?.state) {
      throw new BadRequestException('Business name, email, phone, city, and state are required');
    }
    if (!applicant?.fullName || !email || !applicant?.mobile) {
      throw new BadRequestException('Applicant full name, email, and mobile are required');
    }
    if (password.length < 12) {
      throw new BadRequestException('Password must be at least 12 characters');
    }

    const dist = await this.dataSource.getRepository(Distributor).findOne({
      where: { id: distributorId, isEnabled: true, deletedAt: IsNull() },
    });
    if (!dist || !dist.allowJoinRequests) {
      throw new BadRequestException('Selected distributor is not accepting join requests');
    }
    const distName = dist.bmsDisplayName || dist.name;

    const existingUser = await this.dataSource.getRepository(User).findOne({
      where: { email, deletedAt: IsNull() },
    });
    if (existingUser) {
      throw new ConflictException(
        'This email is already registered. Sign in instead, or use a different email.',
      );
    }

    const pendingInv = await this.dataSource.getRepository(Invitation).findOne({
      where: { email, distributorId, status: 'Pending', usedAt: IsNull(), deletedAt: IsNull() },
    });
    if (pendingInv) {
      throw new ConflictException(
        `${distName} has already invited you. Check your email or use Activate invitation.`,
      );
    }

    const pendingReq = await this.joinRepo.findOne({
      where: { applicantEmail: email, distributorId, status: 'PENDING', deletedAt: IsNull() },
    });
    if (pendingReq) {
      throw new ConflictException(
        `You already have a pending request with ${distName}.`,
      );
    }

    const passwordHash = await bcrypt.hash(password, 10);
    const saved = await this.joinRepo.save(
      this.joinRepo.create({
        distributorId,
        businessType: businessType as 'ORGANISATION' | 'BUILDER',
        businessName: String(business.name).trim(),
        businessEmail: String(business.email).trim().toLowerCase(),
        businessPhone: String(business.phone).trim(),
        city: String(business.city).trim(),
        state: String(business.state).trim(),
        address: business.address?.trim() || null,
        gstin: business.gstin?.trim() || null,
        rera: businessType === 'BUILDER' ? business.rera?.trim() || null : null,
        applicantName: String(applicant.fullName).trim(),
        applicantEmail: email,
        applicantPhone: String(applicant.mobile).trim(),
        designation: applicant.designation?.trim() || null,
        passwordHash,
        status: 'PENDING',
      }),
    );

    return { id: saved.id, status: saved.status, distributorName: distName };
  }

  async listForDistributor(user: AuthUser) {
    const active = user.activeAssignment;
    if (!active?.distributorId) throw new ForbiddenException('Distributor workspace required');
    const rows = await this.joinRepo.find({
      where: { distributorId: active.distributorId, deletedAt: IsNull() },
      order: { createdAt: 'DESC' },
    });
    // Never send the applicant's password hash to the browser.
    return rows
      .sort((a, b) => (a.status === 'PENDING' ? -1 : b.status === 'PENDING' ? 1 : 0))
      .map(({ passwordHash: _omit, ...rest }) => rest);
  }

  async approve(user: AuthUser, id: string) {
    const active = user.activeAssignment;
    if (!active?.distributorId) throw new ForbiddenException('Distributor workspace required');
    const req = await this.joinRepo.findOne({
      where: { id, distributorId: active.distributorId, deletedAt: IsNull() },
    });
    if (!req) throw new NotFoundException('Join request not found');
    if (req.status !== 'PENDING') throw new ConflictException('Join request already decided');

    // The applicant already chose a password when requesting, so approval creates
    // the business, the user (from the stored hash) and the admin assignment
    // directly. No invitation row and no "Set up your account" email.
    const created = await this.dataSource.transaction(async (manager) => {
      const fresh = await manager.findOne(JoinRequest, { where: { id: req.id, deletedAt: IsNull() } });
      if (!fresh || fresh.status !== 'PENDING') throw new ConflictException('Join request already decided');

      const business = await this.onboardingService.createBusinessRecord(manager, active, req.businessType as any, {
        name: req.businessName ?? '',
        email: req.businessEmail ?? '',
        phone: req.businessPhone ?? '',
        city: req.city ?? '',
        state: req.state ?? '',
        address: req.address ?? undefined,
        gstin: req.gstin ?? undefined,
        rera: req.businessType === 'BUILDER' ? req.rera ?? undefined : undefined,
      } as any);

      const userRepo = manager.getRepository(User);
      let applicant = await userRepo.findOne({ where: { email: req.applicantEmail, deletedAt: IsNull() } });
      if (!applicant) {
        applicant = await userRepo.save(
          userRepo.create({
            username: req.applicantEmail,
            email: req.applicantEmail,
            passwordHash: req.passwordHash,
            fullName: req.applicantName,
            contactNumber: req.applicantPhone ?? null,
            isEnabled: true,
            emailVerified: false,
            createdBy: user.username,
            updatedBy: user.username,
          }),
        );
      }
      const assignRepo = manager.getRepository(UserRoleAssignment);
      await assignRepo.save(
        assignRepo.create({
          userId: applicant.id,
          role: business.role,
          distributorId: business.distributorId ?? req.distributorId,
          organisationId: business.organisationId,
          builderId: business.builderId,
          isEnabled: true,
          createdBy: user.username,
          updatedBy: user.username,
        }),
      );

      fresh.status = 'APPROVED';
      fresh.decidedAt = new Date();
      fresh.decidedByUserId = user.userId;
      fresh.createdBusinessId = business.savedBusiness.id;
      await manager.save(fresh);
      return { business: business.savedBusiness, userId: applicant.id };
    });

    await this.auditLogsService.log({
      userId: user.userId,
      userName: user.username,
      actionType: 'APPROVE_JOIN_REQUEST',
      entityType: req.businessType.toLowerCase(),
      entityId: created.business.id,
      distributorId: req.distributorId,
      updatedValues: { joinRequestId: req.id, businessName: req.businessName, applicantEmail: req.applicantEmail, adminUserId: created.userId },
    });

    // Tell the applicant, under the Distributor's own branding.
    const distributor = await this.dataSource.getRepository(Distributor).findOne({ where: { id: req.distributorId } });
    await this.mailService.sendJoinRequestApprovedEmail({
      to: req.applicantEmail,
      distributorName: distributor?.bmsDisplayName || distributor?.name || 'Your distributor',
      businessName: req.businessName,
    });

    return { approved: true, businessId: created.business.id };
  }

  async reject(user: AuthUser, id: string, reason?: string) {
    const active = user.activeAssignment;
    if (!active?.distributorId) throw new ForbiddenException('Distributor workspace required');
    const req = await this.joinRepo.findOne({
      where: { id, distributorId: active.distributorId, deletedAt: IsNull() },
    });
    if (!req) throw new NotFoundException('Join request not found');
    if (req.status !== 'PENDING') throw new ConflictException('Join request already decided');

    req.status = 'REJECTED';
    req.rejectionReason = reason?.trim() || null;
    req.decidedAt = new Date();
    req.decidedByUserId = user.userId;
    await this.joinRepo.save(req);

    await this.auditLogsService.log({
      userId: user.userId,
      userName: user.username,
      actionType: 'REJECT_JOIN_REQUEST',
      entityType: req.businessType.toLowerCase(),
      entityId: req.id,
      distributorId: req.distributorId,
      updatedValues: { reason: req.rejectionReason },
    });

    // "{Distributor} via SAARK BMS" — subject "Update on your request to join {Distributor}".
    const distributor = await this.dataSource.getRepository(Distributor).findOne({ where: { id: req.distributorId } });
    await this.mailService.sendJoinRequestRejectedEmail({
      to: req.applicantEmail,
      distributorName: distributor?.bmsDisplayName || distributor?.name || 'Your distributor',
      businessName: req.businessName,
      reason: req.rejectionReason,
    });

    return { rejected: true };
  }

  async verifyEmailCode(userId: string, code: string) {
    const record = await this.codeRepo.findOne({
      where: { userId, deletedAt: IsNull() },
      order: { createdAt: 'DESC' },
    });
    if (!record) throw new BadRequestException('No verification code found');
    if (record.expiresAt <= new Date()) throw new BadRequestException('Verification code expired');
    if (record.attempts >= 5) throw new BadRequestException('Too many failed attempts');

    const hash = crypto.createHash('sha256').update(code.trim()).digest('hex');
    if (hash !== record.codeHash) {
      record.attempts += 1;
      await this.codeRepo.save(record);
      throw new BadRequestException('Invalid verification code');
    }

    await this.dataSource.getRepository(User).update(userId, { emailVerified: true });
    await this.codeRepo.delete(record.id);
    return { verified: true };
  }
}
