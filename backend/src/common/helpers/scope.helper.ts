import { ForbiddenException } from '@nestjs/common';
import { AuthUser } from '../decorators/current-user.decorator';
import { RoleName, ROLE_HIERARCHY } from '../enums/role.enum';

export class ScopeHelper {
  static isSuperAdmin(user: AuthUser): boolean {
    return user.assignments.some((a) => a.role === RoleName.SUPER_ADMIN);
  }

  static getHighestRoleRank(user: AuthUser): number {
    return Math.max(
      ...user.assignments.map((a) => ROLE_HIERARCHY[a.role as RoleName] ?? 0),
      0,
    );
  }

  static assertCanAssignRole(user: AuthUser, targetRole: RoleName): void {
    if (this.isSuperAdmin(user)) return;
    const myRank = this.getHighestRoleRank(user);
    const targetRank = ROLE_HIERARCHY[targetRole] ?? 0;
    if (targetRank >= myRank) {
      throw new ForbiddenException(
        'Cannot assign a role equal to or higher than your own authority',
      );
    }
  }

  static assertDistributorAccess(user: AuthUser, distributorId: string): void {
    if (this.isSuperAdmin(user)) return;
    const ok = user.assignments.some((a) => a.distributorId === distributorId);
    if (!ok) {
      throw new ForbiddenException('Access denied to this distributor');
    }
  }

  static assertOrganisationAccess(
    user: AuthUser,
    organisationId: string,
    distributorId?: string,
  ): void {
    if (this.isSuperAdmin(user)) return;
    const ok = user.assignments.some(
      (a) =>
        (a.role === RoleName.DISTRIBUTOR_ADMIN &&
          distributorId &&
          a.distributorId === distributorId) ||
        a.organisationId === organisationId,
    );
    if (!ok) {
      throw new ForbiddenException('Access denied to this organisation');
    }
  }

  static assertSocietyAccess(
    user: AuthUser,
    societyId: string,
    organisationId?: string,
    distributorId?: string,
  ): void {
    if (this.isSuperAdmin(user)) return;
    const ok = user.assignments.some(
      (a) =>
        (a.role === RoleName.DISTRIBUTOR_ADMIN &&
          distributorId &&
          a.distributorId === distributorId) ||
        (a.role === RoleName.ORGANISATION_ADMIN &&
          organisationId &&
          a.organisationId === organisationId) ||
        a.societyId === societyId,
    );
    if (!ok) {
      throw new ForbiddenException('Access denied to this society');
    }
  }

  static assertTowerAccess(
    user: AuthUser,
    towerId: string,
    societyId?: string,
    organisationId?: string,
    distributorId?: string,
  ): void {
    if (this.isSuperAdmin(user)) return;
    const ok = user.assignments.some(
      (a) =>
        (a.role === RoleName.DISTRIBUTOR_ADMIN &&
          distributorId &&
          a.distributorId === distributorId) ||
        (a.role === RoleName.ORGANISATION_ADMIN &&
          organisationId &&
          a.organisationId === organisationId) ||
        ((a.role === RoleName.SOCIETY_ADMIN ||
          a.role === RoleName.SOCIETY_HEAD) &&
          societyId &&
          a.societyId === societyId) ||
        (a.towerId == null && societyId && a.societyId === societyId) ||
        a.towerId === towerId,
    );
    if (!ok) {
      throw new ForbiddenException('Access denied to this tower');
    }
  }
}
