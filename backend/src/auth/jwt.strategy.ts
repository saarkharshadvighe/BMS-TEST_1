import { Injectable, UnauthorizedException } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, Repository } from 'typeorm';
import { User } from '../users/entities/user.entity';
import { ResidentMembership } from '../residential/entities/resident-membership.entity';
import { StaffAssignment } from '../staff/entities/staff-assignment.entity';
import { RoleName } from '../common/enums/role.enum';
import {
  AuthAssignment,
  AuthWorkspace,
} from '../common/decorators/current-user.decorator';

export const JWT_SECRET = (() => {
  const secret = (process.env.JWT_SECRET || '').trim();
  // A deployed backend (production, or any PostgreSQL database) must never fall back to the
  // public development secret: anyone who knows it could forge tokens.
  const deployed =
    process.env.NODE_ENV === 'production' ||
    /^postgres(ql)?:\/\//i.test((process.env.DATABASE_URL || '').trim());
  if (deployed) {
    if (!secret) {
      throw new Error('JWT_SECRET is required in production and with a PostgreSQL DATABASE_URL');
    }
    if (secret.length < 32 || /replace-with|saark-bms-dev-secret/i.test(secret)) {
      throw new Error('JWT_SECRET must be a unique random value of at least 32 characters');
    }
  }
  return secret || 'saark-bms-dev-secret-2026';
})();

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(
    @InjectRepository(User) private readonly userRepo: Repository<User>,
    @InjectRepository(ResidentMembership)
    private readonly membershipRepo: Repository<ResidentMembership>,
    @InjectRepository(StaffAssignment)
    private readonly staffRepo: Repository<StaffAssignment>,
  ) {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: JWT_SECRET,
    });
  }

  async validate(payload: any) {
    const portal = payload?.workspace?.portal;
    const assignmentId = payload?.workspace?.assignmentId;
    if (
      !['platform_admin', 'distributor', 'organisation', 'builder', 'society_head', 'residential', 'staff'].includes(portal) ||
      typeof assignmentId !== 'string' ||
      !assignmentId
    ) {
      throw new UnauthorizedException(
        'Authenticated workspace is missing or invalid; sign in again',
      );
    }

    const user = await this.userRepo.findOne({
      where: { id: payload.sub, deletedAt: IsNull() },
      relations: ['assignments'],
    });
    if (!user || !user.isEnabled) {
      throw new UnauthorizedException('Account is disabled or unavailable');
    }

    const assignment = (user.assignments || [])
      .filter((a) => a.isEnabled && !a.deletedAt)
      .find((a) => a.id === assignmentId);
    if (!assignment) {
      throw new UnauthorizedException(
        'Workspace assignment is invalid, disabled, or revoked',
      );
    }

    const assignmentMatchesPortal =
      (portal === 'platform_admin' && assignment.role === RoleName.SUPER_ADMIN) ||
      (portal === 'distributor' &&
        assignment.role === RoleName.DISTRIBUTOR_ADMIN &&
        !!assignment.distributorId) ||
      (portal === 'organisation' &&
        assignment.role === RoleName.ORGANISATION_ADMIN &&
        !!assignment.organisationId) ||
      (portal === 'builder' &&
        (assignment.role === RoleName.BUILDER_ADMIN || assignment.role === RoleName.SUBBUILDER_ADMIN) &&
        !!assignment.builderId) ||
      (portal === 'society_head' &&
        assignment.role === RoleName.SOCIETY_ADMIN &&
        !!assignment.societyId) ||
      (portal === 'residential' &&
        assignment.role === RoleName.VIEWER &&
        !!assignment.societyId &&
        !!assignment.flatId) ||
      (portal === 'staff' &&
        (assignment.role === RoleName.STAFF || assignment.role === RoleName.TECHNICIAN) &&
        !!assignment.societyId);
    if (!assignmentMatchesPortal) {
      throw new UnauthorizedException(
        'Workspace assignment is not authorised for this portal',
      );
    }

    if (portal === 'residential') {
      const approvedMembership = await this.membershipRepo.findOne({
        where: {
          userId: user.id,
          societyId: assignment.societyId,
          flatId: assignment.flatId,
          status: 'Approved',
          emailVerified: true,
          deletedAt: IsNull(),
        },
      });
      if (!approvedMembership) {
        throw new UnauthorizedException(
          'Residential membership is no longer approved',
        );
      }
    }
    if (portal === 'staff') {
      const staffAssignment = await this.staffRepo.findOne({ where: { userId: user.id, societyId: assignment.societyId!, isEnabled: true, deletedAt: IsNull() } });
      if (!staffAssignment) throw new UnauthorizedException('Staff assignment is no longer active');
    }

    // Request identity carries only the server-revalidated active assignment.
    // The signed token's copied role/scope claims and other user assignments are
    // deliberately not promoted into request authorization context.
    const activeAssignment: AuthAssignment = {
      id: assignment.id,
      role: assignment.role,
      distributorId: assignment.distributorId,
      organisationId: assignment.organisationId,
      builderId: assignment.builderId,
      societyId: assignment.societyId,
      towerId: assignment.towerId,
      flatId: assignment.flatId,
    };
    const workspace: AuthWorkspace = {
      ...activeAssignment,
      portal,
      assignmentId: assignment.id,
    };

    return {
      userId: user.id,
      username: user.username,
      email: user.email,
      fullName: user.fullName,
      activeAssignment,
      assignments: [activeAssignment],
      workspace,
    };
  }
}
