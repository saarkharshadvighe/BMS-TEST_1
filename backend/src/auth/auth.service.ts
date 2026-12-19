import { BadRequestException, ConflictException, ForbiddenException, Injectable, UnauthorizedException } from '@nestjs/common';
import { ADMIN_PASSWORD_MIN, RESIDENT_PASSWORD_MIN, assertPasswordPolicy } from '../common/helpers/password-policy';
import { JwtService } from '@nestjs/jwt';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import * as bcrypt from 'bcryptjs';
import { User } from '../users/entities/user.entity';
import { AuditLogsService } from '../audit-logs/audit-logs.service';
import { ResidentMembership } from '../residential/entities/resident-membership.entity';
import { RoleName } from '../common/enums/role.enum';
import { BUSINESS_DISABLED_CODE, businessAccessBlock } from '../common/helpers/business-lifecycle.helper';
import { IsNull } from 'typeorm';

const BUSINESS_ADMIN_ROLES: string[] = [
  RoleName.ORGANISATION_ADMIN,
  RoleName.BUILDER_ADMIN,
  RoleName.SUBBUILDER_ADMIN,
];

@Injectable()
export class AuthService {
  constructor(
    @InjectRepository(User)
    private readonly userRepo: Repository<User>,
    private readonly jwtService: JwtService,
    private readonly auditLogsService: AuditLogsService,
    @InjectRepository(ResidentMembership)
    private readonly membershipRepo: Repository<ResidentMembership>,
  ) {}

  /**
   * For each Organisation/Builder admin assignment, the Distributor network its
   * business belongs to (directly, or through its parent organisation / parent
   * builder / owning organisation), or null when the business is independent.
   */
  private async networkOf(
    assignments: Array<{ id: string; role: string; distributorId?: string | null; organisationId?: string | null; builderId?: string | null }>,
  ): Promise<Map<string, { id: string; name: string | null } | null>> {
    const result = new Map<string, { id: string; name: string | null } | null>();
    const manager = (this.userRepo as any).manager;
    const find = async (entity: string, id?: string | null): Promise<any> =>
      id && manager ? manager.findOne(entity, { where: { id } }) : null;
    for (const a of assignments) {
      if (!BUSINESS_ADMIN_ROLES.includes(a.role)) continue;
      let distributorId = a.distributorId ?? null;
      if (!distributorId) {
        let organisationId = a.organisationId ?? null;
        if (a.builderId) {
          const builder = await find('Builder', a.builderId);
          const parent = builder && !builder.distributorId ? await find('Builder', builder.parentBuilderId) : null;
          distributorId = builder?.distributorId ?? parent?.distributorId ?? null;
          organisationId = builder?.organisationId ?? parent?.organisationId ?? organisationId;
        }
        if (!distributorId && organisationId) {
          const org = await find('Organisation', organisationId);
          const parentOrg = org && !org.distributorId ? await find('Organisation', org.parentOrganisationId) : null;
          distributorId = org?.distributorId ?? parentOrg?.distributorId ?? null;
        }
      }
      const distributor = distributorId ? await find('Distributor', distributorId) : null;
      result.set(a.id, distributorId ? { id: distributorId, name: distributor?.name ?? null } : null);
    }
    return result;
  }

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
      // Distributor admins, plus Organisation/Builder admins whose business is
      // inside a Distributor network (directly or through its parent).
      const network = await this.networkOf(assignments);
      eligible = assignments.filter(
        (a) => a.role === RoleName.DISTRIBUTOR_ADMIN || (BUSINESS_ADMIN_ROLES.includes(a.role) && !!network.get(a.id)),
      );
      if (eligible.length === 0 && assignments.some((a) => BUSINESS_ADMIN_ROLES.includes(a.role) && !network.get(a.id))) {
        throw new ForbiddenException(
          'Your business works directly with SAARK. Sign in from Organisation (or Builder) on the business category page.',
        );
      }
    } else if (portal === 'organisation' || portal === 'builder') {
      // The Organisation and Builder portals are for INDEPENDENT businesses only.
      const roles: string[] = portal === 'organisation'
        ? [RoleName.ORGANISATION_ADMIN]
        : [RoleName.BUILDER_ADMIN, RoleName.SUBBUILDER_ADMIN];
      const candidates = assignments.filter((a) =>
        roles.includes(a.role) && !!(portal === 'organisation' ? a.organisationId : a.builderId),
      );
      const network = await this.networkOf(candidates);
      eligible = candidates.filter((a) => !network.get(a.id));
      const member = candidates.find((a) => network.get(a.id));
      if (eligible.length === 0 && member) {
        const name = network.get(member.id)?.name;
        throw new ForbiddenException(
          `Your business is part of ${name ? `${name}'s` : "a Distributor's"} network. Sign in from Distributor on the business category page.`,
        );
      }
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

    // A disabled or removed Organisation/Builder (or one above it) cannot be used.
    if (eligible.length > 0) {
      const allowed: typeof eligible = [];
      let blockedMessage: string | null = null;
      for (const a of eligible) {
        const block = await businessAccessBlock((this.userRepo as any).manager, a);
        if (block) blockedMessage = blockedMessage ?? block;
        else allowed.push(a);
      }
      if (allowed.length === 0 && blockedMessage) {
        throw new ForbiddenException({ code: BUSINESS_DISABLED_CODE, message: blockedMessage });
      }
      eligible = allowed;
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

    // A network Organisation/Builder administrator may sign in from the
    // Distributor portal, but the token carries the portal that matches the
    // selected assignment's role, so JwtStrategy keeps its strict
    // portal-to-role check and the client opens that role's workspace.
    const issuedPortal =
      portal === 'distributor' && selected.role === RoleName.ORGANISATION_ADMIN
        ? 'organisation'
        : portal === 'distributor' &&
            (selected.role === RoleName.BUILDER_ADMIN || selected.role === RoleName.SUBBUILDER_ADMIN)
          ? 'builder'
          : portal;

    const payload = {
      sub: user.id,
      username: user.username,
      email: user.email,
      fullName: user.fullName,
      workspace: { portal: issuedPortal, assignmentId: selected.id, ...selected },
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
        // First sign-in with a temporary password: the client must show
        // "Set your new password"; every other endpoint returns 403 until then.
        mustChangePassword: user.mustChangePassword === true,
      },
      mustChangePassword: user.mustChangePassword === true,
    };
  }

  /**
   * Replaces the signed-in user's password. Administrator accounts follow the
   * 12-character rule, resident-only accounts the 8-character rule. Clears the
   * temporary-password flag. The password itself is never logged.
   */
  async changePassword(userId: string, currentPassword: string, newPassword: string) {
    const user = await this.userRepo.findOne({ where: { id: userId, deletedAt: IsNull() }, relations: ['assignments'] });
    if (!user || !user.isEnabled) throw new UnauthorizedException('Account is disabled or unavailable');
    if (!(await bcrypt.compare(currentPassword || '', user.passwordHash))) {
      throw new BadRequestException('Current password is incorrect');
    }
    const residentOnly = (user.assignments || [])
      .filter((a) => a.isEnabled && !a.deletedAt)
      .every((a) => a.role === RoleName.VIEWER);
    assertPasswordPolicy(newPassword, residentOnly ? RESIDENT_PASSWORD_MIN : ADMIN_PASSWORD_MIN);
    if (await bcrypt.compare(newPassword, user.passwordHash)) {
      throw new BadRequestException('Choose a new password that is different from the temporary one');
    }
    user.passwordHash = await bcrypt.hash(newPassword, 10);
    user.mustChangePassword = false;
    user.updatedBy = user.username;
    await this.userRepo.save(user);
    await this.auditLogsService.log({
      userId: user.id,
      userName: user.username,
      actionType: 'CHANGE_PASSWORD',
      entityType: 'user',
      entityId: user.id,
      updatedValues: { mustChangePassword: false },
    });
    return { changed: true, mustChangePassword: false };
  }
}
