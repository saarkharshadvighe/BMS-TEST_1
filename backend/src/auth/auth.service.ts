import { ConflictException, Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import * as bcrypt from 'bcryptjs';
import { User } from '../users/entities/user.entity';
import { AuditLogsService } from '../audit-logs/audit-logs.service';
import { ResidentMembership } from '../residential/entities/resident-membership.entity';
import { RoleName } from '../common/enums/role.enum';
import { IsNull } from 'typeorm';
import { FirebaseService } from './firebase.service';

@Injectable()
export class AuthService {
  constructor(
    @InjectRepository(User)
    private readonly userRepo: Repository<User>,
    private readonly jwtService: JwtService,
    private readonly auditLogsService: AuditLogsService,
    @InjectRepository(ResidentMembership)
    private readonly membershipRepo: Repository<ResidentMembership>,
    private readonly firebaseService: FirebaseService,
  ) {}

  async login(
    usernameOrEmail: string,
    password: string,
    portal: string,
    assignmentId?: string,
  ) {
    const user = await this.userRepo
      .createQueryBuilder('user')
      .leftJoinAndSelect('user.assignments', 'assignments')
      .where('user.username = :ue OR user.email = :ue', { ue: usernameOrEmail })
      .andWhere('user.deletedAt IS NULL')
      .getOne();

    if (!user || !user.isEnabled) {
      throw new UnauthorizedException('Invalid credentials or account disabled');
    }

    const valid = await bcrypt.compare(password, user.passwordHash);
    if (!valid) {
      throw new UnauthorizedException('Invalid credentials');
    }

    return this.issuePortalSession(user, portal, assignmentId);
  }

  async firebaseLogin(idToken: string, portal: string, assignmentId?: string) {
    let decoded;
    try {
      decoded = await this.firebaseService.verifyToken(idToken);
    } catch {
      throw new UnauthorizedException('Invalid or expired Firebase token');
    }

    const user = await this.userRepo
      .createQueryBuilder('user')
      .leftJoinAndSelect('user.assignments', 'assignments')
      .where('user.firebaseUid = :uid', { uid: decoded.uid })
      .andWhere('user.deletedAt IS NULL')
      .getOne();

    if (!user || !user.isEnabled) {
      throw new UnauthorizedException('Account not mapped or disabled');
    }

    return this.issuePortalSession(user, portal, assignmentId);
  }

  private async issuePortalSession(
    user: User,
    portal: string,
    assignmentId?: string,
  ) {

    const assignments = (user.assignments || [])
      .filter((a) => a.isEnabled && !a.deletedAt)
      .map((a) => ({
        id: a.id,
        role: a.role,
        distributorId: a.distributorId,
        organisationId: a.organisationId,
        societyId: a.societyId,
        towerId: a.towerId,
        flatId: a.flatId,
      }));

    let eligible = assignments;
    if (portal === 'platform_admin') {
      eligible = assignments.filter((a) => a.role === RoleName.SUPER_ADMIN);
    } else if (portal === 'distributor') {
      eligible = assignments.filter((a) => a.role === RoleName.DISTRIBUTOR_ADMIN);
    } else if (portal === 'society_head') {
      eligible = assignments.filter((a) => a.role === RoleName.SOCIETY_ADMIN && !!a.societyId);
    } else if (portal === 'residential') {
      const approved = await this.membershipRepo.find({
        where: {
          userId: user.id,
          status: 'Approved',
          emailVerified: true,
          deletedAt: IsNull(),
        },
      });
      const approvedKeys = new Set(approved.map((m) => `${m.societyId}:${m.flatId}`));
      eligible = assignments.filter(
        (a) =>
          a.role === RoleName.VIEWER &&
          !!a.societyId &&
          !!a.flatId &&
          approvedKeys.has(`${a.societyId}:${a.flatId}`),
      );
    } else {
      throw new ConflictException('This portal is not implemented for authentication');
    }

    if (eligible.length === 0) {
      if (portal === 'residential') {
        const latest = await this.membershipRepo.findOne({
          where: { userId: user.id, deletedAt: IsNull() },
          order: { createdAt: 'DESC' },
        });
        if (latest?.status === 'Pending Verification') {
          throw new UnauthorizedException('Residential membership is pending email verification');
        }
        if (latest?.status === 'Pending Approval') {
          throw new UnauthorizedException('Residential membership is pending Society Head approval');
        }
        if (latest?.status === 'Rejected') {
          throw new UnauthorizedException('Residential membership was rejected');
        }
      }
      throw new UnauthorizedException(
        portal === 'residential'
          ? 'Residential access requires an approved membership'
          : 'This account is not authorised for the selected portal',
      );
    }
    const selected = assignmentId
      ? eligible.find((a) => a.id === assignmentId)
      : eligible.length === 1
        ? eligible[0]
        : undefined;
    if (!selected) {
      throw new ConflictException({
        message: 'Multiple authorised workspaces exist; choose an assignment',
        eligibleAssignments: eligible,
      });
    }

    const payload = {
      sub: user.id,
      username: user.username,
      email: user.email,
      fullName: user.fullName,
      workspace: { portal, assignmentId: selected.id, ...selected },
    };

    const accessToken = this.jwtService.sign(payload);

    await this.auditLogsService.log({
      userId: user.id,
      userName: user.username,
      actionType: 'LOGIN',
      entityType: 'user',
      entityId: user.id,
      updatedValues: { username: user.username },
    });

    return {
      accessToken,
      user: {
        id: user.id,
        fullName: user.fullName,
        email: user.email,
        username: user.username,
        contactNumber: user.contactNumber,
        // Login response may describe other eligible portals to the client;
        // the JWT request context is later reduced to its validated workspace.
        assignments,
        workspace: payload.workspace,
      },
    };
  }
}
