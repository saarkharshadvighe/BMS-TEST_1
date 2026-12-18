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

  static assertOrganisationNetworkAccess(
    user: AuthUser,
    organisationId: string,
    parentOrganisationId: string | null | undefined,
    distributorId?: string | null,
  ): void {
    if (this.isSuperAdmin(user)) return;
    const a = user.activeAssignment;
    const ok =
      (a.role === RoleName.DISTRIBUTOR_ADMIN && !!distributorId && a.distributorId === distributorId) ||
      (a.role === RoleName.ORGANISATION_ADMIN &&
        (a.organisationId === organisationId || a.organisationId === parentOrganisationId));
    if (!ok) throw new ForbiddenException('Access denied to this organisation network');
  }

  static assertBuilderAccess(
    user: AuthUser,
    builderId: string,
    distributorId?: string | null,
    organisationId?: string | null,
    parentBuilderId?: string | null,
  ): void {
    if (this.isSuperAdmin(user)) return;
    const a = user.activeAssignment;
    const sameNetwork = !!distributorId && a.distributorId === distributorId;
    const sameOrganisation = !!organisationId && a.organisationId === organisationId;
    const ownBuilder = a.builderId === builderId;
    const directChild = a.role === RoleName.BUILDER_ADMIN && parentBuilderId === a.builderId;
    const ok =
      (a.role === RoleName.DISTRIBUTOR_ADMIN && sameNetwork) ||
      (a.role === RoleName.ORGANISATION_ADMIN && sameOrganisation) ||
      ((a.role === RoleName.BUILDER_ADMIN || a.role === RoleName.SUBBUILDER_ADMIN) && (ownBuilder || directChild));
    if (!ok) throw new ForbiddenException('Access denied to this builder workspace');
  }

  static assertSocietyAccess(
    user: AuthUser,
    societyId: string,
    organisationId?: string,
    distributorId?: string,
    builderId?: string,
    parentBuilderId?: string | null,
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
        ((a.role === RoleName.BUILDER_ADMIN || a.role === RoleName.SUBBUILDER_ADMIN) &&
          builderId && (a.builderId === builderId || (a.role === RoleName.BUILDER_ADMIN && parentBuilderId === a.builderId))) ||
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
