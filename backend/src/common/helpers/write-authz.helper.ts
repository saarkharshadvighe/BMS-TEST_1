import { DataSource, IsNull } from 'typeorm';
import { AuthAssignment, AuthUser } from '../decorators/current-user.decorator';
import { RoleName } from '../enums/role.enum';
import { ScopeHelper } from './scope.helper';
import { User } from '../../users/entities/user.entity';
import { ResidentMembership } from '../../residential/entities/resident-membership.entity';
import { Device } from '../../devices/entities/device.entity';
import { Tower } from '../../towers/entities/tower.entity';
import { Society } from '../../societies/entities/society.entity';

/**
 * Revalidates user account status, active workspace/role assignment,
 * and (when deviceId is provided) fresh device + parent society scope
 * directly against the database immediately before hardware command dispatch.
 * Always fails closed on missing data or database errors.
 */
export async function resolveFreshDbAuthUser(params: {
  dataSource?: DataSource;
  user?: AuthUser;
}): Promise<AuthUser | null> {
  const { dataSource, user } = params;
  if (!dataSource || typeof dataSource.getRepository !== 'function' || !user?.userId) {
    return null;
  }

  try {
    const userRepo = dataSource.getRepository(User);
    const freshUser = await userRepo.findOne({
      where: { id: user.userId, deletedAt: IsNull() },
      relations: ['assignments'],
    });
    if (!freshUser || !freshUser.isEnabled) {
      return null;
    }

    const assignmentId = user.workspace?.assignmentId || user.activeAssignment?.id;
    const portal = user.workspace?.portal;
    const freshAssignment = (freshUser.assignments || [])
      .filter((a) => a.isEnabled && !a.deletedAt)
      .find((a) => (assignmentId ? a.id === assignmentId : true));

    if (!freshAssignment) {
      return null;
    }

    if (portal) {
      const matchesPortal =
        (portal === 'platform_admin' && freshAssignment.role === RoleName.SUPER_ADMIN) ||
        (portal === 'distributor' &&
          freshAssignment.role === RoleName.DISTRIBUTOR_ADMIN &&
          !!freshAssignment.distributorId) ||
        (portal === 'society_head' &&
          freshAssignment.role === RoleName.SOCIETY_ADMIN &&
          !!freshAssignment.societyId) ||
        (portal === 'residential' &&
          freshAssignment.role === RoleName.VIEWER &&
          !!freshAssignment.societyId &&
          !!freshAssignment.flatId);
      if (!matchesPortal) {
        return null;
      }
      if (portal === 'residential') {
        const memRepo = dataSource.getRepository(ResidentMembership);
        const approved = await memRepo.findOne({
          where: {
            userId: freshUser.id,
            societyId: freshAssignment.societyId,
            flatId: freshAssignment.flatId,
            status: 'Approved',
            emailVerified: true,
            deletedAt: IsNull(),
          },
        });
        if (!approved) return null;
      }
    }

    const activeAssignment: AuthAssignment = {
      id: freshAssignment.id,
      role: freshAssignment.role,
      distributorId: freshAssignment.distributorId,
      organisationId: freshAssignment.organisationId,
      builderId: freshAssignment.builderId ?? null,
      societyId: freshAssignment.societyId,
      towerId: freshAssignment.towerId,
      flatId: freshAssignment.flatId,
    };
    return {
      userId: freshUser.id,
      username: freshUser.username,
      email: freshUser.email,
      fullName: freshUser.fullName,
      workspace: portal
        ? {
            portal,
            assignmentId: freshAssignment.id,
            id: freshAssignment.id,
            role: freshAssignment.role,
            distributorId: freshAssignment.distributorId,
            organisationId: freshAssignment.organisationId,
            builderId: freshAssignment.builderId ?? null,
            societyId: freshAssignment.societyId,
            towerId: freshAssignment.towerId,
            flatId: freshAssignment.flatId,
          }
        : user.workspace,
      activeAssignment,
      assignments: [activeAssignment],
    };
  } catch {
    return null;
  }
}

export async function revalidateDbAuthorization(params: {
  dataSource?: DataSource;
  user?: AuthUser;
  deviceId?: string;
  expectedTowerId?: string;
  requireSuperAdmin?: boolean;
  registerAddress?: number;
}): Promise<boolean> {
  const { dataSource, user, deviceId, expectedTowerId, requireSuperAdmin, registerAddress } = params;
  if (!dataSource || typeof dataSource.getRepository !== 'function' || !user?.userId) {
    return false;
  }

  try {
    const userRepo = dataSource.getRepository(User);
    const freshUser = await userRepo.findOne({
      where: { id: user.userId, deletedAt: IsNull() },
      relations: ['assignments'],
    });
    if (!freshUser || !freshUser.isEnabled) {
      return false;
    }

    const assignmentId = user.workspace?.assignmentId || user.activeAssignment?.id;
    const portal = user.workspace?.portal;
    const freshAssignment = (freshUser.assignments || [])
      .filter((a) => a.isEnabled && !a.deletedAt)
      .find((a) => (assignmentId ? a.id === assignmentId : true));

    if (!freshAssignment) {
      return false;
    }

    if (portal) {
      const matchesPortal =
        (portal === 'platform_admin' && freshAssignment.role === RoleName.SUPER_ADMIN) ||
        (portal === 'distributor' &&
          freshAssignment.role === RoleName.DISTRIBUTOR_ADMIN &&
          !!freshAssignment.distributorId) ||
        (portal === 'society_head' &&
          freshAssignment.role === RoleName.SOCIETY_ADMIN &&
          !!freshAssignment.societyId) ||
        (portal === 'residential' &&
          freshAssignment.role === RoleName.VIEWER &&
          !!freshAssignment.societyId &&
          !!freshAssignment.flatId);
      if (!matchesPortal) {
        return false;
      }
      if (portal === 'residential') {
        const memRepo = dataSource.getRepository(ResidentMembership);
        const approved = await memRepo.findOne({
          where: {
            userId: freshUser.id,
            societyId: freshAssignment.societyId,
            flatId: freshAssignment.flatId,
            status: 'Approved',
            emailVerified: true,
            deletedAt: IsNull(),
          },
        });
        if (!approved) return false;
      }
    }

    if (requireSuperAdmin && freshAssignment.role !== RoleName.SUPER_ADMIN) {
      return false;
    }

    const activeAssignment: AuthAssignment = {
      id: freshAssignment.id,
      role: freshAssignment.role,
      distributorId: freshAssignment.distributorId,
      organisationId: freshAssignment.organisationId,
      builderId: freshAssignment.builderId ?? null,
      societyId: freshAssignment.societyId,
      towerId: freshAssignment.towerId,
      flatId: freshAssignment.flatId,
    };
    const freshAuthUser: AuthUser = {
      userId: freshUser.id,
      username: freshUser.username,
      email: freshUser.email,
      fullName: freshUser.fullName,
      workspace: portal
        ? {
            portal,
            assignmentId: freshAssignment.id,
            id: freshAssignment.id,
            role: freshAssignment.role,
            distributorId: freshAssignment.distributorId,
            organisationId: freshAssignment.organisationId,
            builderId: freshAssignment.builderId ?? null,
            societyId: freshAssignment.societyId,
            towerId: freshAssignment.towerId,
            flatId: freshAssignment.flatId,
          }
        : user.workspace,
      activeAssignment,
      assignments: [activeAssignment],
    };

    if (!deviceId) {
      return true;
    }

    const devRepo = dataSource.getRepository(Device);
    const freshDev = await devRepo.findOne({
      where: { id: deviceId, deletedAt: IsNull() },
    });
    if (!freshDev || freshDev.isEnabled === false) {
      return false;
    }
    if (expectedTowerId && freshDev.towerId !== expectedTowerId) {
      return false;
    }

    if (registerAddress !== undefined) {
      const customEntry = Array.isArray(freshDev.customRegisterBank)
        ? freshDev.customRegisterBank.find((c) => c.address === registerAddress)
        : undefined;
      const isReadOnly =
        customEntry?.access === 'ro' ||
        (customEntry?.access !== 'rw' &&
          ((registerAddress >= 28 && registerAddress <= 39) ||
            (registerAddress >= 101 && registerAddress <= 104) ||
            registerAddress === 378 ||
            (registerAddress >= 380 && registerAddress <= 382) ||
            (registerAddress >= 151 && registerAddress <= 228 && (registerAddress - 151) % 10 !== 6)));
      if (isReadOnly) {
        return false;
      }
      const isSystemComm =
        (registerAddress >= 336 && registerAddress <= 352) ||
        (registerAddress >= 375 && registerAddress <= 377) ||
        registerAddress === 401 ||
        registerAddress === 402;
      if (isSystemComm && freshAssignment.role !== RoleName.SUPER_ADMIN) {
        return false;
      }
    }

    const towerRepo = dataSource.getRepository(Tower);
    const freshTower = await towerRepo.findOne({
      where: { id: freshDev.towerId, deletedAt: IsNull() },
    });
    if (!freshTower) {
      return false;
    }

    const socRepo = dataSource.getRepository(Society);
    const freshSoc = await socRepo.findOne({
      where: { id: freshTower.societyId, deletedAt: IsNull() },
    });
    if (!freshSoc) {
      return false;
    }

    ScopeHelper.assertSocietyAccess(
      freshAuthUser,
      freshSoc.id,
      freshSoc.organisationId,
      freshSoc.distributorId,
    );
    return true;
  } catch {
    return false;
  }
}
