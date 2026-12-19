import { ForbiddenException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, Repository } from 'typeorm';
import { Distributor } from '../distributors/entities/distributor.entity';
import { Organisation } from '../organisations/entities/organisation.entity';
import { Society } from '../societies/entities/society.entity';
import { Tower } from '../towers/entities/tower.entity';
import { Device } from '../devices/entities/device.entity';
import { User } from '../users/entities/user.entity';
import { UserRoleAssignment } from '../users/entities/user-role-assignment.entity';
import { Builder } from '../builders/entities/builder.entity';
import { Project } from '../projects/entities/project.entity';
import { RoleName } from '../common/enums/role.enum';
import { AuthUser } from '../common/decorators/current-user.decorator';
import { ScopeHelper } from '../common/helpers/scope.helper';
import { businessScopeSql } from '../common/helpers/network.helper';

@Injectable()
export class HierarchyService {
  constructor(
    @InjectRepository(Distributor) private readonly distRepo: Repository<Distributor>,
    @InjectRepository(Organisation) private readonly orgRepo: Repository<Organisation>,
    @InjectRepository(Society) private readonly socRepo: Repository<Society>,
    @InjectRepository(Tower) private readonly towerRepo: Repository<Tower>,
    @InjectRepository(Device) private readonly deviceRepo: Repository<Device>,
    @InjectRepository(User) private readonly userRepo: Repository<User>,
    @InjectRepository(UserRoleAssignment)
    private readonly assignmentRepo: Repository<UserRoleAssignment>,
    @InjectRepository(Builder) private readonly builderRepo: Repository<Builder>,
    @InjectRepository(Project) private readonly projectRepo: Repository<Project>,
  ) {}

  async getTree(user: AuthUser) {
    const isSuper = ScopeHelper.isSuperAdmin(user);
    const distIds = user.assignments.map((a) => a.distributorId).filter(Boolean);
    const orgIds = user.assignments.map((a) => a.organisationId).filter(Boolean);
    const socIds = user.assignments.map((a) => a.societyId).filter(Boolean);

    const distributors = await this.distRepo.find({
      where: { deletedAt: IsNull() },
      order: { createdAt: 'ASC' },
    });

    const filteredDists = isSuper
      ? distributors
      : distributors.filter((d) => distIds.includes(d.id));

    const tree = [];
    for (const d of filteredDists) {
      const orgs = await this.orgRepo.find({
        where: { distributorId: d.id, deletedAt: IsNull() },
        order: { createdAt: 'ASC' },
      });
      const filteredOrgs =
        isSuper || orgIds.length === 0
          ? orgs
          : orgs.filter((o) => orgIds.includes(o.id));

      const orgNodes = [];
      for (const o of filteredOrgs) {
        const socs = await this.socRepo.find({
          where: { organisationId: o.id, deletedAt: IsNull() },
          order: { createdAt: 'ASC' },
        });
        const filteredSocs =
          isSuper || socIds.length === 0
            ? socs
            : socs.filter((s) => socIds.includes(s.id));

        const socNodes = [];
        for (const s of filteredSocs) {
          const towers = await this.towerRepo.find({
            where: { societyId: s.id, deletedAt: IsNull() },
            order: { createdAt: 'ASC' },
          });
          const towerNodes = [];
          for (const t of towers) {
            const devices = await this.deviceRepo.find({
              where: { towerId: t.id, deletedAt: IsNull() },
              order: { createdAt: 'ASC' },
            });
            towerNodes.push({ ...t, type: 'tower', children: devices.map((dv) => ({ ...dv, type: 'device' })) });
          }
          socNodes.push({ ...s, type: 'society', children: towerNodes });
        }
        orgNodes.push({ ...o, type: 'organisation', children: socNodes });
      }
      tree.push({ ...d, type: 'distributor', children: orgNodes });
    }
    return tree;
  }

  async getStats(user: AuthUser) {
    const tree = await this.getTree(user);
    let distributors = 0;
    let organisations = 0;
    let societies = 0;
    let towers = 0;
    let devices = 0;
    let enabledEntities = 0;
    let disabledEntities = 0;
    let configuredDevices = 0;
    let unconfiguredDevices = 0;

    for (const d of tree) {
      distributors++;
      d.isEnabled ? enabledEntities++ : disabledEntities++;
      for (const o of d.children) {
        organisations++;
        o.isEnabled ? enabledEntities++ : disabledEntities++;
        for (const s of o.children) {
          societies++;
          s.isEnabled ? enabledEntities++ : disabledEntities++;
          for (const t of s.children) {
            towers++;
            t.isEnabled ? enabledEntities++ : disabledEntities++;
            for (const dev of t.children) {
              devices++;
              dev.isEnabled ? enabledEntities++ : disabledEntities++;
              dev.configStatus === 'Configured'
                ? configuredDevices++
                : unconfiguredDevices++;
            }
          }
        }
      }
    }

    let users: number;
    if (user.activeAssignment.role === 'distributor_admin') {
      const distributorId = user.activeAssignment.distributorId;
      if (!distributorId) {
        users = 0;
      } else {
        const childOrganisationIds = tree.flatMap((d) => d.children.map((o) => o.id));
        const childSocietyIds = tree.flatMap((d) =>
          d.children.flatMap((o) => o.children.map((s) => s.id)),
        );
        const qb = this.assignmentRepo
          .createQueryBuilder('a')
          .innerJoin(User, 'u', 'u.id = a.userId AND u.deletedAt IS NULL')
          .where('a.deletedAt IS NULL');
        const scopeConditions = ['a.distributorId = :distributorId'];
        const parameters: Record<string, unknown> = { distributorId };
        if (childOrganisationIds.length) {
          scopeConditions.push('a.organisationId IN (:...childOrganisationIds)');
          parameters.childOrganisationIds = childOrganisationIds;
        }
        if (childSocietyIds.length) {
          scopeConditions.push('a.societyId IN (:...childSocietyIds)');
          parameters.childSocietyIds = childSocietyIds;
        }
        const result = await qb
          .andWhere(`(${scopeConditions.join(' OR ')})`, parameters)
          .select('COUNT(DISTINCT a.userId)', 'count')
          .getRawOne<{ count: string }>();
        users = Number(result?.count ?? 0);
      }
    } else {
      users = await this.userRepo.count({ where: { deletedAt: IsNull() } });
    }

    return {
      distributors,
      organisations,
      societies,
      towers,
      devices,
      users,
      enabledEntities,
      disabledEntities,
      configuredDevices,
      unconfiguredDevices,
    };
  }

  async exportJson(user: AuthUser) {
    const tree = await this.getTree(user);
    return {
      exportedAt: new Date().toISOString(),
      exportedBy: user.username,
      note: 'Sensitive credentials and password hashes are excluded.',
      hierarchy: tree,
    };
  }

  async search(user: AuthUser, query: string) {
    const q = (query ?? '').trim().toLowerCase();
    if (q.length < 2) return [];
    const tree = await this.getTree(user);
    const results: Array<{ type: string; id: string; name: string; parentName?: string }> = [];
    const walk = (node: any, parentName?: string) => {
      const name = String(node.name ?? node.serialNumber ?? node.code ?? '');
      if (name.toLowerCase().includes(q)) results.push({ type: node.type ?? 'entity', id: node.id, name, parentName });
      for (const child of node.children ?? []) walk(child, name || parentName);
    };
    tree.forEach((root: any) => walk(root));
    const assignment = user.activeAssignment;
    const builders = await this.builderRepo.find({ where: { deletedAt: IsNull() }, order: { createdAt: 'ASC' } });
    const visibleBuilders = builders.filter((b) => {
      if (ScopeHelper.isSuperAdmin(user)) return true;
      if (assignment.role === RoleName.DISTRIBUTOR_ADMIN) return b.distributorId === assignment.distributorId;
      if (assignment.role === RoleName.ORGANISATION_ADMIN) return b.organisationId === assignment.organisationId;
      if (assignment.role === RoleName.BUILDER_ADMIN || assignment.role === RoleName.SUBBUILDER_ADMIN) {
        return b.id === assignment.builderId || b.parentBuilderId === assignment.builderId;
      }
      return false;
    });
    visibleBuilders.forEach((b) => {
      if (b.name.toLowerCase().includes(q)) {
        results.push({ type: b.parentBuilderId ? 'sub-builder' : 'builder', id: b.id, name: b.name });
      }
    });
    const visibleBuilderIds = new Set(visibleBuilders.map((b) => b.id));
    const projects = await this.projectRepo.find({ where: { deletedAt: IsNull() }, order: { createdAt: 'ASC' } });
    projects.forEach((p) => {
      const visible = ScopeHelper.isSuperAdmin(user) ||
        (assignment.role === RoleName.DISTRIBUTOR_ADMIN && visibleBuilders.some((b) => b.id === p.builderId)) ||
        (assignment.role === RoleName.ORGANISATION_ADMIN && (p.organisationId === assignment.organisationId || (!!p.builderId && visibleBuilderIds.has(p.builderId)))) ||
        ((assignment.role === RoleName.BUILDER_ADMIN || assignment.role === RoleName.SUBBUILDER_ADMIN) && !!p.builderId && visibleBuilderIds.has(p.builderId));
      if (visible && p.name.toLowerCase().includes(q)) results.push({ type: 'project', id: p.id, name: p.name });
    });
    return results.slice(0, 100);
  }

  /**
   * Aggregate network tree for the active business workspace, rooted at the
   * signed-in business: Distributor → Organisations → Sub-organisations /
   * Builders → Sub-builders → Societies → Towers. Every node carries counts
   * (sub-businesses, societies, towers, flats, residents, devices, open issues)
   * and, for businesses and societies, the administrator status. Scope is the
   * same as the list endpoints (businessScopeSql); no personal data is returned.
   */
  async getNetwork(user: AuthUser) {
    const a = user.activeAssignment;
    const scope = businessScopeSql(a);
    if (!scope) throw new ForbiddenException('The network tree is available to business workspaces');
    const m = this.orgRepo.manager;

    const orgs = a.role === RoleName.DISTRIBUTOR_ADMIN || a.role === RoleName.ORGANISATION_ADMIN
      ? await this.orgRepo.createQueryBuilder('o').where(`o.id IN (${scope.organisations})`, scope.params).orderBy('o.createdAt', 'ASC').getMany()
      : [];
    const builders = await this.builderRepo.createQueryBuilder('b').where(`b.id IN (${scope.builders})`, scope.params).orderBy('b.createdAt', 'ASC').getMany();
    const societies = await this.socRepo.createQueryBuilder('s').where(`s.id IN (${scope.societies})`, scope.params).orderBy('s.createdAt', 'ASC').getMany();
    const socIds = societies.map((x) => x.id);
    const towers = socIds.length
      ? await this.towerRepo.createQueryBuilder('t').where('t.societyId IN (:...socIds)', { socIds }).andWhere('t.deletedAt IS NULL').orderBy('t.createdAt', 'ASC').getMany()
      : [];
    const towerIds = towers.map((t) => t.id);
    const marks = (ids: string[]) => ids.map(() => '?').join(',');
    const countBy = async (sql: string, ids: string[]): Promise<Map<string, number>> => {
      const out = new Map<string, number>();
      if (!ids.length) return out;
      for (const row of await m.query(sql.replace('$IDS', marks(ids)), ids)) out.set(String(row.k), Number(row.c));
      return out;
    };
    const flatsByTower = await countBy('SELECT tower_id k, COUNT(*) c FROM flats WHERE deleted_at IS NULL AND tower_id IN ($IDS) GROUP BY tower_id', towerIds);
    const devicesByTower = await countBy('SELECT tower_id k, COUNT(*) c FROM devices WHERE deleted_at IS NULL AND tower_id IN ($IDS) GROUP BY tower_id', towerIds);
    const residentsBySociety = await countBy("SELECT society_id k, COUNT(DISTINCT user_id) c FROM resident_memberships WHERE deleted_at IS NULL AND status = 'Approved' AND email_verified = 1 AND society_id IN ($IDS) GROUP BY society_id", socIds);
    const issuesBySociety = await countBy("SELECT society_id k, COUNT(*) c FROM complaints WHERE deleted_at IS NULL AND status NOT IN ('Resolved','Verified','Rejected','Closed') AND society_id IN ($IDS) GROUP BY society_id", socIds);

    // Administrator status: Active (enabled assignment), Invited (pending invitation) or Not appointed.
    const businessIds = [...orgs.map((o) => o.id), ...builders.map((b) => b.id), ...socIds];
    const active = new Set<string>();
    const invited = new Set<string>();
    if (businessIds.length) {
      const ids = marks(businessIds);
      for (const r of await m.query(`SELECT organisation_id o, builder_id b, society_id s, role FROM user_role_assignments WHERE deleted_at IS NULL AND is_enabled = 1 AND role IN ('organisation_admin','builder_admin','subbuilder_admin','society_admin') AND (organisation_id IN (${ids}) OR builder_id IN (${ids}) OR society_id IN (${ids}))`, [...businessIds, ...businessIds, ...businessIds])) {
        active.add(String(r.role === 'organisation_admin' ? r.o : r.role === 'society_admin' ? r.s : r.b));
      }
      for (const r of await m.query(`SELECT organisation_id o, builder_id b, society_id s, distributor_id d, role FROM invitations WHERE deleted_at IS NULL AND status = 'Pending' AND used_at IS NULL AND expires_at > ? AND role IN ('organisation_admin','builder_admin','subbuilder_admin','society_admin')`, [new Date().toISOString().replace('T', ' ').replace('Z', '')])) { // stored as 'YYYY-MM-DD HH:MM:SS.SSS' (UTC)
        const target = r.role === 'organisation_admin' ? r.o ?? r.d : r.role === 'society_admin' ? r.s ?? r.d : r.b;
        if (target) invited.add(String(target));
      }
    }
    const adminStatus = (id: string) => (active.has(id) ? 'Active' : invited.has(id) ? 'Invited' : 'Not appointed');

    type Counts = { subBusinesses: number; societies: number; towers: number; flats: number; residents: number; devices: number; openIssues: number };
    const zero = (): Counts => ({ subBusinesses: 0, societies: 0, towers: 0, flats: 0, residents: 0, devices: 0, openIssues: 0 });
    const towerNode = (t: Tower) => ({
      type: 'tower', id: t.id, name: t.name, isEnabled: t.isEnabled,
      counts: { ...zero(), flats: flatsByTower.get(t.id) ?? 0, devices: devicesByTower.get(t.id) ?? 0 },
      children: [] as any[],
    });
    const societyNode = (x: Society) => {
      const children = towers.filter((t) => t.societyId === x.id).map(towerNode);
      return {
        type: 'society', id: x.id, name: x.name, isEnabled: x.isEnabled, societyCode: (x as any).societyCode ?? null,
        adminStatus: adminStatus(x.id),
        counts: {
          ...zero(),
          towers: children.length,
          flats: children.reduce((n, c) => n + c.counts.flats, 0),
          devices: children.reduce((n, c) => n + c.counts.devices, 0),
          residents: residentsBySociety.get(x.id) ?? 0,
          openIssues: issuesBySociety.get(x.id) ?? 0,
        },
        children,
      };
    };
    const rollUp = (node: any) => {
      const c = zero();
      for (const ch of node.children) {
        const isBusiness = ch.type !== 'society' && ch.type !== 'tower';
        if (isBusiness) c.subBusinesses += 1 + ch.counts.subBusinesses;
        c.societies += ch.type === 'society' ? 1 : ch.counts.societies;
        for (const k of ['towers', 'flats', 'residents', 'devices', 'openIssues'] as const) c[k] += ch.counts[k];
      }
      node.counts = c;
      return node;
    };
    const builderNode = (b: Builder): any => rollUp({
      type: b.parentBuilderId ? 'sub_builder' : 'builder', id: b.id, name: b.name, isEnabled: (b as any).isEnabled ?? true,
      adminStatus: adminStatus(b.id),
      children: [
        ...builders.filter((c) => c.parentBuilderId === b.id).map(builderNode),
        ...societies.filter((x) => x.builderId === b.id).map(societyNode),
      ],
    });
    const orgNode = (o: Organisation): any => rollUp({
      type: o.parentOrganisationId ? 'sub_organisation' : 'organisation', id: o.id, name: o.name, isEnabled: o.isEnabled,
      adminStatus: adminStatus(o.id),
      children: [
        ...orgs.filter((c) => c.parentOrganisationId === o.id).map(orgNode),
        ...builders.filter((b) => b.organisationId === o.id && !b.parentBuilderId).map(builderNode),
        ...societies.filter((x) => x.organisationId === o.id).map(societyNode),
      ],
    });

    if (a.role === RoleName.DISTRIBUTOR_ADMIN) {
      const dist = await this.distRepo.findOne({ where: { id: a.distributorId!, deletedAt: IsNull() } });
      const orgIds = new Set(orgs.map((o) => o.id));
      const builderIds = new Set(builders.map((b) => b.id));
      return rollUp({
        type: 'distributor', id: a.distributorId, name: dist?.name ?? 'Distributor', isEnabled: dist?.isEnabled ?? true,
        children: [
          ...orgs.filter((o) => !o.parentOrganisationId || !orgIds.has(o.parentOrganisationId)).map(orgNode),
          ...builders.filter((b) => (!b.organisationId || !orgIds.has(b.organisationId)) && (!b.parentBuilderId || !builderIds.has(b.parentBuilderId))).map(builderNode),
          ...societies.filter((x) => !(x.organisationId && orgIds.has(x.organisationId)) && !(x.builderId && builderIds.has(x.builderId))).map(societyNode),
        ],
      });
    }
    if (a.role === RoleName.ORGANISATION_ADMIN) {
      const own = orgs.find((o) => o.id === a.organisationId);
      if (!own) throw new ForbiddenException('Organisation workspace has no authorised scope');
      return orgNode(own);
    }
    const ownBuilder = builders.find((b) => b.id === a.builderId);
    if (!ownBuilder) throw new ForbiddenException('Builder workspace has no authorised scope');
    return builderNode(ownBuilder);
  }

}
