import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, IsNull } from 'typeorm';
import { AuditLogsService } from '../audit-logs/audit-logs.service';
import { AuthUser } from '../common/decorators/current-user.decorator';
import {
  assertCanManageBusiness,
  blockersEmpty,
  BusinessKind,
  describeBlockers,
  removalBlockers,
} from '../common/helpers/business-lifecycle.helper';

const ENTITY: Record<BusinessKind, 'Organisation' | 'Builder'> = { organisation: 'Organisation', builder: 'Builder' };
const ADMIN_ROLES: Record<BusinessKind, string[]> = {
  organisation: ['organisation_admin'],
  builder: ['builder_admin', 'subbuilder_admin'],
};

/**
 * Disable / enable (reversible) and remove (soft delete) Organisations,
 * Sub-organisations, Builders and Sub-builders. Never hard-deletes.
 */
@Injectable()
export class BusinessLifecycleService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly audit: AuditLogsService,
  ) {}

  private async load(kind: BusinessKind, id: string): Promise<any> {
    const row = await this.dataSource.manager.findOne(ENTITY[kind], { where: { id, deletedAt: IsNull() } });
    if (!row) throw new NotFoundException(`${kind === 'organisation' ? 'Organisation' : 'Builder'} not found`);
    return row;
  }

  private label(kind: BusinessKind, row: any) {
    if (kind === 'organisation') return row.parentOrganisationId ? 'Sub-organisation' : 'Organisation';
    return row.parentBuilderId ? 'Sub-builder' : 'Builder';
  }

  /** What still sits under the business (for the Remove dialog). */
  async removalCheck(user: AuthUser, kind: BusinessKind, id: string) {
    const row = await this.load(kind, id);
    await assertCanManageBusiness(this.dataSource.manager, user, kind, row);
    const blockers = await removalBlockers(this.dataSource.manager, kind, id);
    return {
      id,
      name: row.name,
      type: this.label(kind, row),
      canRemove: blockersEmpty(blockers),
      blockers,
      summary: describeBlockers(blockers),
    };
  }

  async setEnabled(user: AuthUser, kind: BusinessKind, id: string, isEnabled: unknown) {
    if (typeof isEnabled !== 'boolean') throw new BadRequestException('isEnabled must be true or false');
    const row = await this.load(kind, id);
    await assertCanManageBusiness(this.dataSource.manager, user, kind, row);
    const previous = row.isEnabled !== false;
    if (previous !== isEnabled) {
      await this.dataSource.manager.update(ENTITY[kind], { id }, { isEnabled, updatedBy: user.username });
    }
    await this.audit.log({
      userId: user.userId,
      userName: user.username,
      actionType: isEnabled ? 'ENABLE_BUSINESS' : 'DISABLE_BUSINESS',
      entityType: kind,
      entityId: id,
      distributorId: row.distributorId ?? undefined,
      organisationId: kind === 'organisation' ? id : row.organisationId ?? undefined,
      previousValues: { isEnabled: previous },
      updatedValues: { isEnabled },
    });
    return { id, name: row.name, type: this.label(kind, row), isEnabled };
  }

  /**
   * Soft delete. Only when nothing active is under it. Disables its admin
   * assignments and revokes its pending invitations in the same transaction.
   */
  async remove(user: AuthUser, kind: BusinessKind, id: string, confirmName?: unknown) {
    const row = await this.load(kind, id);
    await assertCanManageBusiness(this.dataSource.manager, user, kind, row);
    if (typeof confirmName === 'string' && confirmName.trim() !== String(row.name).trim()) {
      throw new BadRequestException('The typed name does not match the business name');
    }
    const blockers = await removalBlockers(this.dataSource.manager, kind, id);
    if (!blockersEmpty(blockers)) {
      throw new ConflictException({
        code: 'HAS_CHILDREN',
        message: `Remove or move what is still under ${row.name} first: ${describeBlockers(blockers)}.`,
        blockers,
        summary: describeBlockers(blockers),
      });
    }
    const now = new Date();
    const scopeColumn = kind === 'organisation' ? 'organisation_id' : 'builder_id';
    const result = await this.dataSource.transaction(async (m) => {
      await m.update(ENTITY[kind], { id }, { deletedAt: now, isEnabled: false, updatedBy: user.username });
      const roles = ADMIN_ROLES[kind];
      const marks = roles.map(() => '?').join(',');
      const assignmentWhere = `${scopeColumn} = ? AND role IN (${marks}) AND is_enabled = 1 AND deleted_at IS NULL`;
      const invitationWhere = `${scopeColumn} = ? AND status = 'Pending' AND used_at IS NULL`;
      const count = async (table: string, where: string, params: unknown[]) =>
        Number((await m.query(`SELECT COUNT(*) AS c FROM ${table} WHERE ${where}`, params))?.[0]?.c ?? 0);
      const disabledAssignments = await count('user_role_assignments', assignmentWhere, [id, ...roles]);
      const revokedInvitations = await count('invitations', invitationWhere, [id]);
      await m.query(`UPDATE user_role_assignments SET is_enabled = 0, updated_at = ? WHERE ${assignmentWhere}`, [now.toISOString(), id, ...roles]);
      await m.query(
        `UPDATE invitations SET status = 'Revoked', revoked_at = ?, revoked_by_user_id = ? WHERE ${invitationWhere}`,
        [now.toISOString(), user.userId, id],
      );
      return { disabledAssignments, revokedInvitations };
    });
    // Devices are linked only through societies/towers; removal requires no
    // societies, so no equipment can still be assigned here (it stays with SAARK).
    await this.audit.log({
      userId: user.userId,
      userName: user.username,
      actionType: 'REMOVE_BUSINESS',
      entityType: kind,
      entityId: id,
      distributorId: row.distributorId ?? undefined,
      organisationId: kind === 'organisation' ? id : row.organisationId ?? undefined,
      previousValues: { name: row.name, isEnabled: row.isEnabled !== false },
      updatedValues: { deletedAt: now.toISOString(), ...result, devicesUnassigned: 0 },
    });
    return { id, name: row.name, type: this.label(kind, row), removed: true, ...result };
  }
}
