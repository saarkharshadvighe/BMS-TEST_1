import { Injectable } from '@nestjs/common';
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
}
