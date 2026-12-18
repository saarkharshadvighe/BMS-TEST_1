import { ConflictException, Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, In, IsNull, Repository } from 'typeorm';
import * as bcrypt from 'bcryptjs';
import { User } from '../users/entities/user.entity';
import { AuditLogsService } from '../audit-logs/audit-logs.service';
import { ResidentMembership } from '../residential/entities/resident-membership.entity';
import { Invitation } from '../distributor-applications/entities/invitation.entity';
import { Society } from '../societies/entities/society.entity';
import { Organisation } from '../organisations/entities/organisation.entity';
import { Distributor } from '../distributors/entities/distributor.entity';
import { Builder } from '../builders/entities/builder.entity';
import { RoleName } from '../common/enums/role.enum';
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
    private readonly dataSource: DataSource,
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

  private mapFirebaseTokenError(err: any): UnauthorizedException {
    const code = err?.code?.toString() ?? '';
    if (code === 'auth/id-token-expired') {
      return new UnauthorizedException('Firebase token expired. Please try again.');
    }
    if (code === 'auth/id-token-revoked') {
      return new UnauthorizedException('Firebase session was revoked. Please sign in again.');
    }
    return new UnauthorizedException('Invalid or expired Firebase token');
  }

  async firebaseLogin(idToken: string, portal: string, assignmentId?: string) {
    let decoded;
    try {
      decoded = await this.firebaseService.verifyToken(idToken);
    } catch (err) {
      throw this.mapFirebaseTokenError(err);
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

  private async nameMap<T extends { id: string; name: string }>(
    entity: new () => T,
    ids: (string | null | undefined)[],
  ): Promise<Map<string, string>> {
    const clean = Array.from(new Set(ids.filter((x): x is string => Boolean(x))));
    if (clean.length === 0) return new Map();
    const rows = await this.dataSource.getRepository(entity).find({
      where: { id: In(clean), deletedAt: IsNull() } as any,
    });
    return new Map(rows.map((r) => [r.id, r.name]));
  }

  async resolveFirebaseWorkspaces(idToken: string) {
    let decoded: any;
    try {
      decoded = await this.firebaseService.verifyToken(idToken);
    } catch (err) {
      throw this.mapFirebaseTokenError(err);
    }

    const email = decoded.email ? String(decoded.email).trim().toLowerCase() : '';
    const emailVerified = decoded.email_verified === true;
    const displayName = decoded.name ? String(decoded.name).trim() : email;

    const pendingInvitations =
      email && emailVerified
        ? (
            await this.dataSource
              .getRepository(Invitation)
              .createQueryBuilder('inv')
              .where('LOWER(inv.email) = :email', { email })
              .andWhere('inv.deletedAt IS NULL')
              .andWhere('inv.usedAt IS NULL')
              .andWhere("inv.status = 'Pending'")
              .andWhere('inv.expiresAt > :now', { now: new Date() })
              .orderBy('inv.createdAt', 'DESC')
              .getMany()
          ).map((inv) => ({
            id: inv.id,
            companyName: inv.companyName,
            role: inv.role,
            expiresAt: inv.expiresAt,
          }))
        : [];

    const user = await this.userRepo
      .createQueryBuilder('user')
      .leftJoinAndSelect('user.assignments', 'assignments')
      .where('user.firebaseUid = :uid', { uid: decoded.uid })
      .andWhere('user.deletedAt IS NULL')
      .getOne();

    if (!user) {
      return {
        status: 'unregistered',
        email,
        emailVerified,
        displayName,
        eligibleWorkspaces: [],
        pendingMemberships: [],
        pendingInvitations,
      };
    }

    if (!user.isEnabled) {
      return {
        status: 'disabled',
        email: user.email,
        emailVerified,
        displayName: user.fullName || displayName,
        message: 'Your BMS account is disabled. Contact your administrator.',
        eligibleWorkspaces: [],
        pendingMemberships: [],
        pendingInvitations: [],
      };
    }

    const activeAssignments = (user.assignments || []).filter(
      (a) => a.isEnabled && !a.deletedAt,
    );
    const memberships = await this.membershipRepo.find({
      where: { userId: user.id, deletedAt: IsNull() },
      order: { createdAt: 'DESC' },
    });

    const [societyNames, orgNames, distNames, builderNames] = await Promise.all([
      this.nameMap(Society, [
        ...activeAssignments.map((a) => a.societyId),
        ...memberships.map((m) => m.societyId),
      ]),
      this.nameMap(
        Organisation,
        activeAssignments.map((a) => a.organisationId),
      ),
      this.nameMap(
        Distributor,
        activeAssignments.map((a) => a.distributorId),
      ),
      this.nameMap(
        Builder,
        activeAssignments.map((a) => a.builderId),
      ),
    ]);

    const approvedKeys = new Set(
      memberships
        .filter((m) => m.status === 'Approved' && m.emailVerified)
        .map((m) => `${m.societyId}:${m.flatId}`),
    );

    const eligibleWorkspaces: Array<{
      portal: string;
      category: 'business' | 'residential' | 'operations';
      role: string;
      roleLabel: string;
      assignmentId: string;
      label: string;
    }> = [];

    for (const a of activeAssignments) {
      if (a.role === RoleName.SUPER_ADMIN) {
        eligibleWorkspaces.push({
          portal: 'platform_admin',
          category: 'business',
          role: a.role,
          roleLabel: 'Platform Admin',
          assignmentId: a.id,
          label: 'Platform Admin · SAARK Cloud',
        });
      } else if (a.role === RoleName.DISTRIBUTOR_ADMIN) {
        eligibleWorkspaces.push({
          portal: 'distributor',
          category: 'business',
          role: a.role,
          roleLabel: 'Distributor Admin',
          assignmentId: a.id,
          label: `Distributor · ${distNames.get(a.distributorId || '') ?? 'Partner Network'}`,
        });
      } else if (a.role === RoleName.ORGANISATION_ADMIN && a.organisationId) {
        eligibleWorkspaces.push({
          portal: 'organisation',
          category: 'business',
          role: a.role,
          roleLabel: 'Organisation Admin',
          assignmentId: a.id,
          label: `Organisation · ${orgNames.get(a.organisationId) ?? 'Organisation'}`,
        });
      } else if (
        (a.role === RoleName.BUILDER_ADMIN || a.role === RoleName.SUBBUILDER_ADMIN) &&
        a.builderId
      ) {
        eligibleWorkspaces.push({
          portal: 'builder',
          category: 'business',
          role: a.role,
          roleLabel:
            a.role === RoleName.BUILDER_ADMIN ? 'Builder Admin' : 'Sub-builder Admin',
          assignmentId: a.id,
          label: `Builder · ${builderNames.get(a.builderId) ?? 'Builder Project'}`,
        });
      } else if (a.role === RoleName.SOCIETY_ADMIN && a.societyId) {
        eligibleWorkspaces.push({
          portal: 'society_head',
          category: 'operations',
          role: a.role,
          roleLabel: 'Society Head',
          assignmentId: a.id,
          label: `Society Head · ${societyNames.get(a.societyId) ?? 'Society'}`,
        });
      } else if (
        (a.role === RoleName.STAFF || a.role === RoleName.TECHNICIAN) &&
        a.societyId
      ) {
        const prefix = a.role === RoleName.TECHNICIAN ? 'Technician' : 'Facility Staff';
        eligibleWorkspaces.push({
          portal: 'staff',
          category: 'operations',
          role: a.role,
          roleLabel: prefix,
          assignmentId: a.id,
          label: `${prefix} · ${societyNames.get(a.societyId) ?? 'Society'}`,
        });
      } else if (
        a.role === RoleName.VIEWER &&
        a.societyId &&
        a.flatId &&
        approvedKeys.has(`${a.societyId}:${a.flatId}`)
      ) {
        const socLabel = societyNames.get(a.societyId) ?? 'Society';
        const flatLabel = a.flatNumber ? ` · Flat ${a.flatNumber}` : '';
        eligibleWorkspaces.push({
          portal: 'residential',
          category: 'residential',
          role: a.role,
          roleLabel: 'Resident',
          assignmentId: a.id,
          label: `${socLabel}${flatLabel}`,
        });
      }
    }

    const pendingMemberships = memberships
      .filter((m) => m.status !== 'Approved' && m.status !== 'Revoked')
      .map((m) => ({
        id: m.id,
        societyId: m.societyId,
        societyName: societyNames.get(m.societyId) ?? 'Society',
        flatNumber: m.flatNumber,
        residentType: m.residentType,
        status: m.status,
        emailVerified: m.emailVerified,
        rejectionReason: m.rejectionReason,
      }));

    return {
      status: 'active',
      email: user.email,
      emailVerified,
      displayName: user.fullName || displayName,
      eligibleWorkspaces,
      pendingMemberships,
      pendingInvitations,
    };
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
        builderId: a.builderId,
        societyId: a.societyId,
        towerId: a.towerId,
        flatId: a.flatId,
      }));

    let eligible = assignments;
    if (portal === 'platform_admin') {
      eligible = assignments.filter((a) => a.role === RoleName.SUPER_ADMIN);
    } else if (portal === 'distributor') {
      eligible = assignments.filter((a) => a.role === RoleName.DISTRIBUTOR_ADMIN);
    } else if (portal === 'organisation') {
      eligible = assignments.filter((a) => a.role === RoleName.ORGANISATION_ADMIN && !!a.organisationId);
    } else if (portal === 'builder') {
      eligible = assignments.filter((a) =>
        (a.role === RoleName.BUILDER_ADMIN || a.role === RoleName.SUBBUILDER_ADMIN) && !!a.builderId,
      );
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
    } else if (portal === 'staff') {
      eligible = assignments.filter((a) =>
        (a.role === RoleName.STAFF || a.role === RoleName.TECHNICIAN) && !!a.societyId,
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
