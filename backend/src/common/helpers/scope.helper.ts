import { ForbiddenException } from '@nestjs/common';
import { AuthUser } from '../decorators/current-user.decorator';
import { RoleName, ROLE_HIERARCHY } from '../enums/role.enum';

export class ScopeHelper {
  static isSuperAdmin(user: AuthUser): boolean {
    return (
      user.workspace?.portal === 'platform_admin' &&
      user.activeAssignment?.role === RoleName.SUPER_ADMIN &&
      user.workspace.assignmentId === user.activeAssignment.id
    );
  }

  static getHighestRoleRank(user: AuthUser): number {
    return ROLE_HIERARCHY[user.activeAssignment.role as RoleName] ?? 0;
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
    const active = user.activeAssignment;
    const ok = active.distributorId === distributorId;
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
    const a = user.activeAssignment;
    const ok =
        (a.role === RoleName.DISTRIBUTOR_ADMIN &&
          distributorId &&
          a.distributorId === distributorId) ||
        a.role === RoleName.ORGANISATION_ADMIN &&
        a.organisationId === organisationId;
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
    const a = user.activeAssignment;
    const ok =
        (a.role === RoleName.DISTRIBUTOR_ADMIN &&
          distributorId &&
          a.distributorId === distributorId) ||
        (a.role === RoleName.ORGANISATION_ADMIN &&
          organisationId &&
          a.organisationId === organisationId) ||
        (a.role === RoleName.SOCIETY_ADMIN && a.societyId === societyId);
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
