import { EntityManager, IsNull } from 'typeorm';
import { ForbiddenException } from '@nestjs/common';

/**
 * Resolves the Distributor a business or society belongs to, walking the real
 * parent chain (society → builder → parent builder → organisation → parent
 * organisation). Returns null for independent (SAARK-direct) networks.
 * Never invents a parent: only stored relationships are followed.
 */
export async function resolveNetworkDistributorId(
  manager: EntityManager,
  start: { distributorId?: string | null; organisationId?: string | null; builderId?: string | null; societyId?: string | null },
): Promise<string | null> {
  if (start.distributorId) return start.distributorId;
  const find = async (entity: string, id?: string | null): Promise<any> =>
    id ? manager.findOne(entity, { where: { id, deletedAt: IsNull() } }) : null;

  let organisationId = start.organisationId ?? null;
  let builderId = start.builderId ?? null;
  if (start.societyId) {
    const society = await find('Society', start.societyId);
    if (society?.distributorId) return society.distributorId;
    builderId = builderId ?? society?.builderId ?? null;
    organisationId = organisationId ?? society?.organisationId ?? null;
  }
  if (builderId) {
    const builder = await find('Builder', builderId);
    if (builder?.distributorId) return builder.distributorId;
    const parent = builder?.parentBuilderId ? await find('Builder', builder.parentBuilderId) : null;
    if (parent?.distributorId) return parent.distributorId;
    organisationId = organisationId ?? builder?.organisationId ?? parent?.organisationId ?? null;
  }
  if (organisationId) {
    const org = await find('Organisation', organisationId);
    if (org?.distributorId) return org.distributorId;
    const parentOrg = org?.parentOrganisationId ? await find('Organisation', org.parentOrganisationId) : null;
    if (parentOrg?.distributorId) return parentOrg.distributorId;
  }
  return null;
}

/** The brand shown inside a network: the Distributor's display name, else its company name; SAARK BMS for independent networks. */
export async function resolveNetworkBrandName(
  manager: EntityManager,
  start: { distributorId?: string | null; organisationId?: string | null; builderId?: string | null; societyId?: string | null },
): Promise<{ distributorId: string | null; brandName: string }> {
  const distributorId = await resolveNetworkDistributorId(manager, start);
  if (!distributorId) return { distributorId: null, brandName: 'SAARK BMS' };
  const dist: any = await manager.findOne('Distributor', { where: { id: distributorId, deletedAt: IsNull() } });
  return { distributorId, brandName: dist?.bmsDisplayName || dist?.name || 'SAARK BMS' };
}

// ---------------------------------------------------------------------------
// Data scope as SQL sub-queries (ids), shared by the list endpoints so every
// page agrees on "own business and everything below it":
//   Distributor  → every Organisation/Sub-organisation/Builder/Sub-builder and
//                  Society whose real chain resolves to it;
//   Organisation → itself, its Sub-organisations, their Builders/Sub-builders
//                  and Societies (never siblings or other organisations);
//   Builder      → itself and its Sub-builders and their Societies;
//   Sub-builder  → itself and its Societies.
// Parameter name: :scopeId.
// ---------------------------------------------------------------------------

export interface ScopeAssignment {
  role: string;
  distributorId?: string | null;
  organisationId?: string | null;
  builderId?: string | null;
  societyId?: string | null;
}

const DIST_ORGS = `SELECT so1.id FROM organisations so1 WHERE so1.deleted_at IS NULL AND (so1.distributor_id = :scopeId OR so1.parent_organisation_id IN (SELECT so2.id FROM organisations so2 WHERE so2.deleted_at IS NULL AND so2.distributor_id = :scopeId))`;
const ORG_SUBTREE = `SELECT so3.id FROM organisations so3 WHERE so3.deleted_at IS NULL AND (so3.id = :scopeId OR so3.parent_organisation_id = :scopeId)`;
const buildersUnder = (orgs: string, alsoDistributor: boolean) =>
  `SELECT sb1.id FROM builders sb1 WHERE sb1.deleted_at IS NULL AND (${alsoDistributor ? 'sb1.distributor_id = :scopeId OR ' : ''}sb1.organisation_id IN (${orgs}) OR sb1.parent_builder_id IN (SELECT sb2.id FROM builders sb2 WHERE sb2.deleted_at IS NULL AND (${alsoDistributor ? 'sb2.distributor_id = :scopeId OR ' : ''}sb2.organisation_id IN (${orgs}))))`;
const BUILDER_SUBTREE = `SELECT sb3.id FROM builders sb3 WHERE sb3.deleted_at IS NULL AND (sb3.id = :scopeId OR sb3.parent_builder_id = :scopeId)`;

export interface ScopeSql {
  params: { scopeId: string };
  /** Organisation ids in scope (empty selection for builder roles). */
  organisations: string;
  builders: string;
  societies: string;
}

/** Scope sub-queries for a business administrator's active assignment, or null for other roles. */
export function businessScopeSql(a: ScopeAssignment): ScopeSql | null {
  const none = 'SELECT NULL WHERE 1 = 0';
  if (a.role === 'distributor_admin' && a.distributorId) {
    const builders = buildersUnder(DIST_ORGS, true);
    return {
      params: { scopeId: a.distributorId },
      organisations: DIST_ORGS,
      builders,
      societies: `SELECT ss1.id FROM societies ss1 WHERE ss1.deleted_at IS NULL AND (ss1.distributor_id = :scopeId OR ss1.organisation_id IN (${DIST_ORGS}) OR ss1.builder_id IN (${builders}))`,
    };
  }
  if (a.role === 'organisation_admin' && a.organisationId) {
    const builders = buildersUnder(ORG_SUBTREE, false);
    return {
      params: { scopeId: a.organisationId },
      organisations: ORG_SUBTREE,
      builders,
      societies: `SELECT ss2.id FROM societies ss2 WHERE ss2.deleted_at IS NULL AND (ss2.organisation_id IN (${ORG_SUBTREE}) OR ss2.builder_id IN (${builders}))`,
    };
  }
  if ((a.role === 'builder_admin' || a.role === 'subbuilder_admin') && a.builderId) {
    return {
      params: { scopeId: a.builderId },
      organisations: none,
      builders: BUILDER_SUBTREE,
      societies: `SELECT ss3.id FROM societies ss3 WHERE ss3.deleted_at IS NULL AND ss3.builder_id IN (${BUILDER_SUBTREE})`,
    };
  }
  return null;
}

// ---------------------------------------------------------------------------
// Branch membership: is a target business/society inside the caller's own
// branch? Walks the real stored chain (society → builder → parent builder →
// organisation → parent organisation → distributor), never invents parents.
//   Distributor admin → anything whose chain reaches its distributor;
//   Organisation admin → its organisation, sub-organisations, their builders,
//                        sub-builders and societies;
//   Builder admin     → its builder, its sub-builders and their societies;
//   Society admin     → its own society only.
// ---------------------------------------------------------------------------
export interface BranchChain {
  distributorId: string | null;
  organisationIds: string[];
  builderIds: string[];
  societyId: string | null;
}

export async function resolveBranchChain(
  manager: EntityManager,
  start: { organisationId?: string | null; builderId?: string | null; societyId?: string | null },
): Promise<BranchChain> {
  const find = async (entity: string, id?: string | null): Promise<any> =>
    id ? manager.findOne(entity, { where: { id, deletedAt: IsNull() } }) : null;
  const chain: BranchChain = { distributorId: null, organisationIds: [], builderIds: [], societyId: null };
  let organisationId = start.organisationId ?? null;
  let builderId = start.builderId ?? null;
  if (start.societyId) {
    const society = await find('Society', start.societyId);
    if (society) {
      chain.societyId = society.id;
      chain.distributorId = society.distributorId ?? null;
      builderId = builderId ?? society.builderId ?? null;
      organisationId = organisationId ?? society.organisationId ?? null;
    }
  }
  for (let i = 0; builderId && i < 3; i += 1) {
    const builder = await find('Builder', builderId);
    if (!builder) break;
    chain.builderIds.push(builder.id);
    chain.distributorId = chain.distributorId ?? builder.distributorId ?? null;
    organisationId = organisationId ?? builder.organisationId ?? null;
    builderId = builder.parentBuilderId ?? null;
  }
  for (let i = 0; organisationId && i < 3; i += 1) {
    const org = await find('Organisation', organisationId);
    if (!org) break;
    chain.organisationIds.push(org.id);
    chain.distributorId = chain.distributorId ?? org.distributorId ?? null;
    organisationId = org.parentOrganisationId ?? null;
  }
  return chain;
}

export function assignmentCoversChain(
  assignment: { role?: string; distributorId?: string | null; organisationId?: string | null; builderId?: string | null; societyId?: string | null } | undefined,
  chain: BranchChain,
): boolean {
  if (!assignment) return false;
  switch (assignment.role) {
    case 'super_admin':
      return true;
    case 'distributor_admin':
      return !!assignment.distributorId && chain.distributorId === assignment.distributorId;
    case 'organisation_admin':
      return !!assignment.organisationId && chain.organisationIds.includes(assignment.organisationId);
    case 'builder_admin':
    case 'subbuilder_admin':
      return !!assignment.builderId && chain.builderIds.includes(assignment.builderId);
    case 'society_admin':
      return !!assignment.societyId && chain.societyId === assignment.societyId;
    default:
      return false;
  }
}

/** Throws 403 unless the target lies inside the caller's own branch (scope from the JWT). */
export async function assertInBranch(
  manager: EntityManager,
  user: { activeAssignment?: any },
  target: { organisationId?: string | null; builderId?: string | null; societyId?: string | null },
  message = 'This record is outside your branch',
): Promise<BranchChain> {
  const chain = await resolveBranchChain(manager, target);
  if (!assignmentCoversChain(user.activeAssignment, chain)) throw new ForbiddenException(message);
  return chain;
}
