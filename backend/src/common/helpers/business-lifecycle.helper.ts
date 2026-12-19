import { ForbiddenException } from '@nestjs/common';
import { EntityManager, IsNull } from 'typeorm';
import { resolveBranchChain } from './network.helper';

/** Organisation / Builder administrator roles whose sign-in depends on the business. */
const BUSINESS_ROLES = ['organisation_admin', 'builder_admin', 'subbuilder_admin'];

export const BUSINESS_DISABLED_CODE = 'BUSINESS_DISABLED';

/**
 * Why an Organisation/Builder administrator may not use their workspace, or
 * null when it is fine. Blocked when the assignment's business, or any
 * business above it (parent organisation / parent builder), is disabled or
 * removed. Other roles (Super Admin, Distributor, Society Head, residents,
 * staff) are never blocked here.
 */
export async function businessAccessBlock(
  manager: EntityManager | undefined,
  assignment: { role?: string | null; organisationId?: string | null; builderId?: string | null } | undefined,
): Promise<string | null> {
  if (!manager || !assignment || !BUSINESS_ROLES.includes(assignment.role ?? '')) return null;
  // Read rows even when soft-deleted: a removed business must block too.
  const read = async (entity: string, id?: string | null): Promise<any> => (id ? manager.findOne(entity, { where: { id } }) : null);
  const chain: Array<{ name?: string; isEnabled?: boolean; deletedAt?: Date | null }> = [];
  let builderId = assignment.role === 'organisation_admin' ? null : assignment.builderId ?? null;
  let organisationId = assignment.role === 'organisation_admin' ? assignment.organisationId ?? null : null;
  for (let i = 0; builderId && i < 3; i += 1) {
    const b = await read('Builder', builderId);
    if (!b) break;
    chain.push(b);
    organisationId = organisationId ?? b.organisationId ?? null;
    builderId = b.parentBuilderId ?? null;
  }
  for (let i = 0; organisationId && i < 3; i += 1) {
    const o = await read('Organisation', organisationId);
    if (!o) break;
    chain.push(o);
    organisationId = o.parentOrganisationId ?? null;
  }
  const removed = chain.find((b) => !!b.deletedAt);
  if (removed) return `${removed.name ?? 'This business'} has been removed. Contact your distributor or SAARK.`;
  const disabled = chain.find((b) => b.isEnabled === false);
  if (disabled) return `${disabled.name ?? 'This business'} is disabled. Contact your distributor or SAARK to enable it again.`;
  return null;
}

export type BusinessKind = 'organisation' | 'builder';

/**
 * Who may disable, enable or remove an Organisation / Builder:
 *  - Super Admin: any;
 *  - Distributor: any business in its own network;
 *  - Organisation admin: its sub-organisations, its builders (also those under
 *    its sub-organisations) and their sub-builders;
 *  - Builder admin: its sub-builders.
 * Never one's own business. Scope comes from the JWT assignment.
 */
export async function assertCanManageBusiness(
  manager: EntityManager,
  user: { activeAssignment?: { role?: string; distributorId?: string | null; organisationId?: string | null; builderId?: string | null } },
  kind: BusinessKind,
  target: { id: string; parentOrganisationId?: string | null; parentBuilderId?: string | null },
): Promise<void> {
  const a = user.activeAssignment;
  const deny = (msg = 'You cannot manage this business') => {
    throw new ForbiddenException(msg);
  };
  if (!a) deny();
  if (a!.role === 'super_admin') return;
  if ((kind === 'organisation' && a!.organisationId === target.id && a!.role === 'organisation_admin') ||
      (kind === 'builder' && a!.builderId === target.id && (a!.role === 'builder_admin' || a!.role === 'subbuilder_admin'))) {
    deny('You cannot disable or remove your own business');
  }
  const chain = await resolveBranchChain(manager, kind === 'organisation' ? { organisationId: target.id } : { builderId: target.id });
  switch (a!.role) {
    case 'distributor_admin':
      if (a!.distributorId && chain.distributorId === a!.distributorId) return;
      break;
    case 'organisation_admin':
      if (!a!.organisationId) break;
      if (kind === 'organisation' && target.parentOrganisationId === a!.organisationId) return;
      if (kind === 'builder' && chain.organisationIds.includes(a!.organisationId)) return;
      break;
    case 'builder_admin':
      if (kind === 'builder' && a!.builderId && target.parentBuilderId === a!.builderId) return;
      break;
  }
  deny();
}

export interface RemovalBlockers {
  subOrganisations: number;
  builders: number;
  subBuilders: number;
  societies: number;
  residents: number;
}

export function blockersEmpty(b: RemovalBlockers) {
  return b.subOrganisations + b.builders + b.subBuilders + b.societies === 0;
}

/** Plain summary, e.g. "2 sub-builders, 1 society with 20 residents". */
export function describeBlockers(b: RemovalBlockers): string {
  const n = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;
  const parts: string[] = [];
  if (b.subOrganisations) parts.push(n(b.subOrganisations, 'sub-organisation', 'sub-organisations'));
  if (b.builders) parts.push(n(b.builders, 'builder', 'builders'));
  if (b.subBuilders) parts.push(n(b.subBuilders, 'sub-builder', 'sub-builders'));
  if (b.societies) {
    parts.push(`${n(b.societies, 'society', 'societies')}${b.residents ? ` with ${n(b.residents, 'resident', 'residents')}` : ''}`);
  }
  return parts.join(', ');
}

/** Active (not removed) things directly under the business that block removal. */
export async function removalBlockers(manager: EntityManager, kind: BusinessKind, id: string): Promise<RemovalBlockers> {
  const count = (entity: string, where: Record<string, unknown>) => manager.count(entity, { where: { ...where, deletedAt: IsNull() } });
  const societyWhere = kind === 'organisation' ? { organisationId: id } : { builderId: id };
  const societies: Array<{ id: string }> = await manager.find('Society', { where: { ...societyWhere, deletedAt: IsNull() }, select: ['id'] } as any);
  let residents = 0;
  if (societies.length) {
    const rows = await manager.query(
      `SELECT COUNT(*) AS c FROM resident_memberships WHERE deleted_at IS NULL AND status = 'Approved' AND society_id IN (${societies.map(() => '?').join(',')})`,
      societies.map((s) => s.id),
    );
    residents = Number(rows?.[0]?.c ?? 0);
  }
  return {
    subOrganisations: kind === 'organisation' ? await count('Organisation', { parentOrganisationId: id }) : 0,
    builders: kind === 'organisation' ? await count('Builder', { organisationId: id, parentBuilderId: IsNull() }) : 0,
    subBuilders: kind === 'builder' ? await count('Builder', { parentBuilderId: id }) : 0,
    societies: societies.length,
    residents,
  };
}
