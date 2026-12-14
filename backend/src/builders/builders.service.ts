import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, Repository } from 'typeorm';
import { Builder } from './entities/builder.entity';
import { Organisation } from '../organisations/entities/organisation.entity';
import { AuthUser } from '../common/decorators/current-user.decorator';
import { AuditLogsService } from '../audit-logs/audit-logs.service';
import { ScopeHelper } from '../common/helpers/scope.helper';
import { RoleName } from '../common/enums/role.enum';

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
  ) {}

  /** Lists builders visible to the active workspace only. */
  async findAll(user: AuthUser, distributorId?: string, organisationId?: string) {
    const qb = this.repo
      .createQueryBuilder('b')
      .where('b.deletedAt IS NULL')
      .orderBy('b.createdAt', 'DESC');

    if (!ScopeHelper.isSuperAdmin(user)) {
      const a = user.activeAssignment;
      if (a.role === RoleName.DISTRIBUTOR_ADMIN && a.distributorId) {
        qb.andWhere('b.distributorId = :scopeDist', { scopeDist: a.distributorId });
      } else if (a.role === RoleName.ORGANISATION_ADMIN && a.organisationId) {
        qb.andWhere('b.organisationId = :scopeOrg', { scopeOrg: a.organisationId });
      } else {
        throw new ForbiddenException('Access denied to builders');
      }
    }
    // Optional filters narrow the result further; they can never widen it.
    if (distributorId) qb.andWhere('b.distributorId = :distributorId', { distributorId });
    if (organisationId) qb.andWhere('b.organisationId = :organisationId', { organisationId });
    return qb.getMany();
  }

  /** Creates a builder inside the active workspace's network. */
  async create(user: AuthUser, dto: Partial<Builder>) {
    if (!dto?.name?.trim()) throw new BadRequestException('Builder name is required');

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
        if (organisationId && organisationId !== a.organisationId) {
          throw new ForbiddenException('Cannot create a builder outside your organisation');
        }
        organisationId = a.organisationId;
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
      if (!isSuper) {
        const sameNetwork =
          (a.role === RoleName.DISTRIBUTOR_ADMIN && parent.distributorId === a.distributorId) ||
          (a.role === RoleName.ORGANISATION_ADMIN && parent.organisationId === a.organisationId);
        if (!sameNetwork) {
          throw new ForbiddenException('Parent builder is outside your network');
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
}
