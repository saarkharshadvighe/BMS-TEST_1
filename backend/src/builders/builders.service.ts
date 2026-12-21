import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, Repository } from 'typeorm';
import { Builder } from './entities/builder.entity';
import { Society } from '../societies/entities/society.entity';
import { Tower } from '../towers/entities/tower.entity';
import { Flat } from '../flats/entities/flat.entity';
import { Device } from '../devices/entities/device.entity';
import { Project } from '../projects/entities/project.entity';
import { ResidentMembership } from '../residential/entities/resident-membership.entity';
import { Organisation } from '../organisations/entities/organisation.entity';
import { AuthUser } from '../common/decorators/current-user.decorator';
import { AuditLogsService } from '../audit-logs/audit-logs.service';
import { ScopeHelper } from '../common/helpers/scope.helper';
import { RoleName } from '../common/enums/role.enum';
import { computeBusinessAdminStatus } from '../common/helpers/admin-status.helper';
import { assertInBranch, businessScopeSql } from '../common/helpers/network.helper';
import { DISTRIBUTOR_VIEW_ONLY_MESSAGE, isDistributorOversight } from '../common/helpers/distributor-oversight.helper';
import { Invitation } from '../distributor-applications/entities/invitation.entity';
import { MailService } from '../mail/mail.service';
import * as crypto from 'crypto';

// Only these fields may come from the request body. Everything else
// (id, createdBy, deletedAt...) is controlled by the server.
const EDITABLE_FIELDS = ['name', 'code', 'city', 'state', 'contact'] as const;

@Injectable()
export class BuildersService {
  constructor(
    @InjectRepository(Builder)
    private readonly repo: Repository<Builder>,
    private readonly auditLogsService: AuditLogsService,
    @InjectRepository(Organisation)
    private readonly orgRepo?: Repository<Organisation>,
    @InjectRepository(Invitation)
    private readonly invitationRepo?: Repository<Invitation>,
    private readonly mailService?: MailService,
    @InjectRepository(Society) private readonly societyRepo?: Repository<Society>,
    @InjectRepository(Tower) private readonly towerRepo?: Repository<Tower>,
    @InjectRepository(Flat) private readonly flatRepo?: Repository<Flat>,
    @InjectRepository(Device) private readonly deviceRepo?: Repository<Device>,
    @InjectRepository(Project) private readonly projectRepo?: Repository<Project>,
    @InjectRepository(ResidentMembership) private readonly membershipRepo?: Repository<ResidentMembership>,
  ) {}

  async getOverview(user: AuthUser, id: string) {
    const builder = await this.findOne(user, id);
    const builderIds = [id, ...(await this.repo.find({ where: { parentBuilderId: id, deletedAt: IsNull() }, select: ['id'] })).map((b) => b.id)];
    const societies = await this.societyRepo!.count({ where: builderIds.map((builderId) => ({ builderId, deletedAt: IsNull() })) });
    const societyQ = this.societyRepo!.createQueryBuilder('s').select('s.id').where('s.builderId IN (:...builderIds)', { builderIds }).andWhere('s.deletedAt IS NULL');
    const towers = await this.towerRepo!.createQueryBuilder('t').innerJoin(Society, 's', 's.id = t.societyId AND s.deletedAt IS NULL').where('s.builderId IN (:...builderIds)', { builderIds }).andWhere('t.deletedAt IS NULL').getCount();
    const flats = await this.flatRepo!.createQueryBuilder('f').innerJoin(Tower, 't', 't.id = f.towerId AND t.deletedAt IS NULL').innerJoin(Society, 's', 's.id = t.societyId AND s.deletedAt IS NULL').where('s.builderId IN (:...builderIds)', { builderIds }).andWhere('f.deletedAt IS NULL').getCount();
    const equipment = await this.deviceRepo!.createQueryBuilder('d').innerJoin(Tower, 't', 't.id = d.towerId AND t.deletedAt IS NULL').innerJoin(Society, 's', 's.id = t.societyId AND s.deletedAt IS NULL').where('s.builderId IN (:...builderIds)', { builderIds }).andWhere('d.deletedAt IS NULL').getCount();
    const residentRow = await this.membershipRepo!.createQueryBuilder('m').where('m.societyId IN (' + societyQ.getQuery() + ')').andWhere('m.status = :status', { status: 'Approved' }).andWhere('m.emailVerified = :verified', { verified: true }).andWhere('m.deletedAt IS NULL').setParameters(societyQ.getParameters()).select('COUNT(DISTINCT m.userId)', 'count').getRawOne<{ count: string }>();
    return { builderId: id, builderName: builder.name, subBuilders: builderIds.length - 1, projects: await this.projectRepo!.count({ where: builderIds.map((builderId) => ({ builderId, deletedAt: IsNull() })) }), societies, towers, flats, equipment, residents: Number(residentRow?.count ?? 0) };
  }

  /** Lists builders visible to the active workspace only. */
  async findAll(user: AuthUser, distributorId?: string, organisationId?: string, parentBuilderId?: string) {
    const qb = this.repo
      .createQueryBuilder('b')
      .where('b.deletedAt IS NULL')
      .orderBy('b.createdAt', 'DESC');

    if (!ScopeHelper.isSuperAdmin(user)) {
      const a = user.activeAssignment;
      if (a.role === RoleName.DISTRIBUTOR_ADMIN && a.distributorId) {
        qb.andWhere('b.distributorId = :scopeDist', { scopeDist: a.distributorId });
      } else if (a.role === RoleName.ORGANISATION_ADMIN && a.organisationId) {
        // Own organisation, its sub-organisations, their builders and those
        // builders' sub-builders (same subtree as the societies list).
        const scope = businessScopeSql(a)!;
        qb.andWhere(`b.id IN (${scope.builders.replace(/:scopeId/g, ':scopeOrg')})`, { scopeOrg: a.organisationId });
      } else if ((a.role === RoleName.BUILDER_ADMIN || a.role === RoleName.SUBBUILDER_ADMIN) && a.builderId) {
        if (a.role === RoleName.BUILDER_ADMIN) {
          qb.andWhere('(b.id = :scopeBuilder OR b.parentBuilderId = :scopeBuilder)', { scopeBuilder: a.builderId });
        } else {
          qb.andWhere('b.id = :scopeBuilder', { scopeBuilder: a.builderId });
        }
      } else {
        throw new ForbiddenException('Access denied to builders');
      }
    }
    // Optional filters narrow the result further; they can never widen it.
    if (distributorId) qb.andWhere('b.distributorId = :distributorId', { distributorId });
    if (organisationId) {
      qb.andWhere(
        '(b.organisationId = :organisationId OR b.organisationId IN (SELECT id FROM organisations WHERE parent_organisation_id = :organisationId AND deleted_at IS NULL))',
        { organisationId },
      );
    }
    if (parentBuilderId) qb.andWhere('b.parentBuilderId = :parentBuilderId', { parentBuilderId });
    const builders = await qb.getMany();
    return Promise.all(builders.map(async (builder) => {
      const parent = builder.parentBuilderId
        ? await this.repo.findOne({ where: { id: builder.parentBuilderId, deletedAt: IsNull() } })
        : null;
      const organisation = builder.organisationId && this.orgRepo
        ? await this.orgRepo.findOne({ where: { id: builder.organisationId, deletedAt: IsNull() } })
        : null;
      const role = builder.parentBuilderId ? RoleName.SUBBUILDER_ADMIN : RoleName.BUILDER_ADMIN;
      const activeAssignment = await this.repo.manager
        .getRepository('UserRoleAssignment')
        .findOne({
          where: { builderId: builder.id, role, isEnabled: true, deletedAt: IsNull() },
        });
      const activeUser = activeAssignment?.userId
        ? await this.repo.manager
            .getRepository('User')
            .findOne({ where: { id: activeAssignment.userId, deletedAt: IsNull() } })
        : null;
      const latestPending = await this.repo.manager
        .getRepository('Invitation')
        .findOne({
          where: { builderId: builder.id, status: 'Pending', usedAt: IsNull(), deletedAt: IsNull() },
          order: { createdAt: 'DESC' },
        });
      const adminMeta = computeBusinessAdminStatus({
        isEnabled: (builder as any).isEnabled !== false,
        activeAdmin: activeUser ? { fullName: activeUser.fullName, email: activeUser.email } : null,
        latestPendingInvitation: latestPending
          ? {
              id: latestPending.id,
              email: latestPending.email,
              emailSendStatus: latestPending.emailSendStatus,
              lastSentAt: latestPending.lastSentAt,
              createdAt: latestPending.createdAt,
              expiresAt: latestPending.expiresAt,
            }
          : null,
      });
      return {
        ...builder,
        parentBuilderName: parent?.name ?? null,
        organisationName: organisation?.name ?? null,
        ...adminMeta,
      };
    }));
  }

  async findOne(user: AuthUser, id: string) {
    const builder = await this.repo.findOne({ where: { id, deletedAt: IsNull() } });
    if (!builder) throw new NotFoundException('Builder not found');
    const parent = builder.parentBuilderId
      ? await this.repo.findOne({ where: { id: builder.parentBuilderId, deletedAt: IsNull() } })
      : null;
    ScopeHelper.assertBuilderAccess(user, builder.id, builder.distributorId, builder.organisationId, builder.parentBuilderId);
    return { ...builder, parentBuilderName: parent?.name ?? null };
  }

  async inviteAdministrator(user: AuthUser, id: string, dto: any) {
    const builder = await this.repo.findOne({ where: { id, deletedAt: IsNull() } });
    if (!builder) throw new NotFoundException('Builder not found');
    ScopeHelper.assertBuilderAccess(user, builder.id, builder.distributorId, builder.organisationId, builder.parentBuilderId);
    if (builder.parentBuilderId) {
      throw new BadRequestException('Sub-builders have no login: they are managed by their parent builder.');
    }
    if (!dto?.email || !dto?.fullName) throw new BadRequestException('Full name and email are required');
    const email = dto.email.trim().toLowerCase();
    const activeInvite = await this.invitationRepo!.findOne({ where: { email, builderId: builder.id, status: 'Pending', deletedAt: IsNull() } });
    if (activeInvite) throw new ConflictException('An active administrator invitation already exists for this builder');
    const role = builder.parentBuilderId ? RoleName.SUBBUILDER_ADMIN : RoleName.BUILDER_ADMIN;
    const rawToken = crypto.randomBytes(24).toString('hex');
    await this.invitationRepo!.save(this.invitationRepo!.create({
      tokenHash: crypto.createHash('sha256').update(rawToken).digest('hex'), email, mobile: dto.mobile?.trim() || '',
      distributorId: builder.distributorId!, organisationId: builder.organisationId, builderId: builder.id, companyName: builder.name, role,
      expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000), createdBy: user.username,
    }));
    const mailRes = await this.mailService!.sendOrganisationInvitationEmail({ to: email, fullName: dto.fullName.trim(), organisationName: builder.name, workspaceName: builder.name, role, token: rawToken });
    return { builderId: builder.id, builderName: builder.name, role, email, invitationStatus: mailRes.sent ? 'Captured in Test Inbox' : 'Delivery Failed', mailError: mailRes.error };
  }

  /** Creates a builder inside the active workspace's network. */
  async create(user: AuthUser, dto: Partial<Builder>) {
    if (!dto?.name?.trim()) throw new BadRequestException('Builder name is required');
    // A lead Builder admin always creates direct Sub-builders of its own builder
    // (scope from the JWT); a different parent is refused below with 403.
    if (user.activeAssignment?.role === RoleName.BUILDER_ADMIN && !ScopeHelper.isSuperAdmin(user) && !dto.parentBuilderId) {
      dto = { ...dto, parentBuilderId: user.activeAssignment.builderId, isSubBuilder: true } as any;
    }
    const wantsSubBuilder = (dto as any).isSubBuilder === true;
    if (wantsSubBuilder && !dto.parentBuilderId) {
      throw new BadRequestException('A parent builder is required to create a sub-builder');
    }
    if (!wantsSubBuilder && dto.parentBuilderId) {
      throw new BadRequestException('A parent builder requires sub-builder classification');
    }

    let distributorId: string | null = dto.distributorId ?? null;
    let organisationId: string | null = dto.organisationId ?? null;
    let parentBuilderId: string | null = dto.parentBuilderId ?? null;
    const isSuper = ScopeHelper.isSuperAdmin(user);
    const a = user.activeAssignment;

    if (!isSuper) {
      if (a.role === RoleName.DISTRIBUTOR_ADMIN) {
        if (distributorId && distributorId !== a.distributorId) {
          throw new ForbiddenException('Cannot create a builder outside your network');
        }
        distributorId = a.distributorId; // always the active distributor
      } else if (a.role === RoleName.ORGANISATION_ADMIN) {
        // Own organisation or one of its sub-organisations (scope from the JWT).
        if (organisationId && organisationId !== a.organisationId) {
          const target = await this.orgRepo?.findOne({ where: { id: organisationId, deletedAt: IsNull() } });
          if (!target || target.parentOrganisationId !== a.organisationId) {
            throw new ForbiddenException('Cannot create a builder outside your organisation');
          }
        }
        organisationId = organisationId ?? a.organisationId;
      } else if (a.role === RoleName.BUILDER_ADMIN) {
        if (!parentBuilderId || parentBuilderId !== a.builderId) {
          throw new ForbiddenException('Builder administrators may only create direct sub-builders');
        }
      } else if (a.role === RoleName.SUBBUILDER_ADMIN) {
        throw new ForbiddenException('Sub-builders cannot create further sub-builders');
      } else {
        throw new ForbiddenException('Access denied to builders');
      }
    }

    // A chosen organisation must exist and belong to the same distributor.
    if (organisationId) {
      const org = await this.orgRepo?.findOne({
        where: { id: organisationId, deletedAt: IsNull() },
      });
      if (!org) throw new NotFoundException('Parent organisation not found');
      if (distributorId && org.distributorId !== distributorId) {
        throw new ForbiddenException('Organisation belongs to a different distributor');
      }
      distributorId = org.distributorId ?? distributorId;
    }

    // A sub-builder inherits its parent's network and must stay inside it.
    if (parentBuilderId) {
      const parent = await this.repo.findOne({
        where: { id: parentBuilderId, deletedAt: IsNull() },
      });
      if (!parent) throw new NotFoundException('Parent builder not found');
      if (parent.parentBuilderId) {
        throw new BadRequestException('Only one Sub-builder level is permitted');
      }
      if (!isSuper) {
        if (a.role === RoleName.ORGANISATION_ADMIN) {
          await assertInBranch(this.repo.manager, user, { builderId: parent.id }, 'Parent builder is outside your network');
        } else {
          const sameNetwork =
            (a.role === RoleName.DISTRIBUTOR_ADMIN && parent.distributorId === a.distributorId) ||
            (a.role === RoleName.BUILDER_ADMIN && parent.id === a.builderId);
          if (!sameNetwork) {
            throw new ForbiddenException('Parent builder is outside your network');
          }
        }
      }
      const count = await this.repo.count({
        where: { parentBuilderId, deletedAt: IsNull() },
      });
      if (count >= 5) {
        throw new BadRequestException(
          'Maximum limit of 5 direct sub-builders reached for this builder',
        );
      }
      distributorId = parent.distributorId;
      organisationId = parent.organisationId;
    }

    const safe: Partial<Builder> = {};
    for (const f of EDITABLE_FIELDS) if (dto[f] !== undefined) (safe as any)[f] = dto[f];

    if (typeof (this.repo as any).findOne === 'function') {
      const duplicate = await this.repo.findOne({
        where: { name: dto.name.trim(), parentBuilderId, deletedAt: IsNull() },
      });
      if (duplicate) throw new ConflictException('Builder already exists at this hierarchy level');
    }

    const entity = this.repo.create({
      ...safe,
      distributorId,
      organisationId,
      parentBuilderId,
      createdBy: user.username,
      updatedBy: user.username,
    });
    const saved = await this.repo.save(entity);
    await this.auditLogsService.log({
      userId: user.userId,
      userName: user.username,
      actionType: 'CREATE',
      entityType: 'builder',
      entityId: saved.id,
      distributorId: saved.distributorId ?? undefined,
      organisationId: saved.organisationId ?? undefined,
      updatedValues: saved,
    });
    return saved;
  }

  /**
   * Edits a builder's details. The caller must own the builder's branch: the
   * Distributor (its network), an Organisation admin (builders under itself
   * or its sub-organisations, and their sub-builders) or a Builder admin
   * (itself and its sub-builders). The hierarchy itself is not changed here.
   */
  /**
   * HTTP-layer oversight rule: the Distributor edits only its own top-level
   * Builders, never a Builder under an Organisation or a Sub-builder.
   */
  async assertDistributorMayEdit(user: AuthUser, id: string): Promise<void> {
    if (!isDistributorOversight(user)) return;
    const b = await this.repo.findOne({ where: { id, deletedAt: IsNull() } });
    if (b && (b.parentBuilderId || b.organisationId)) throw new ForbiddenException(DISTRIBUTOR_VIEW_ONLY_MESSAGE);
  }

  async update(user: AuthUser, id: string, dto: any) {
    const existing = await this.repo.findOne({ where: { id, deletedAt: IsNull() } });
    if (!existing) throw new NotFoundException('Builder not found');
    await assertInBranch(this.repo.manager, user, { builderId: existing.id }, 'Builder is outside your branch');
    for (const field of ['distributorId', 'organisationId', 'parentBuilderId'] as const) {
      if (dto?.[field] !== undefined && dto[field] !== (existing as any)[field]) {
        throw new ForbiddenException('A builder\'s parent cannot be changed here');
      }
    }
    if (dto?.name !== undefined && !String(dto.name).trim()) throw new BadRequestException('Builder name is required');
    const prev = { ...existing };
    for (const f of EDITABLE_FIELDS) if (dto?.[f] !== undefined) (existing as any)[f] = typeof dto[f] === 'string' ? dto[f].trim() : dto[f];
    existing.updatedBy = user.username;
    const saved = await this.repo.save(existing);
    await this.auditLogsService.log({
      userId: user.userId,
      userName: user.username,
      actionType: 'UPDATE',
      entityType: 'builder',
      entityId: saved.id,
      distributorId: saved.distributorId ?? undefined,
      organisationId: saved.organisationId ?? undefined,
      previousValues: prev,
      updatedValues: saved,
    });
    return saved;
  }
}
