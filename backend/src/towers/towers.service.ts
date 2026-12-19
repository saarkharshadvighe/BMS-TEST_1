import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, Repository } from 'typeorm';
import { Tower } from './entities/tower.entity';
import { Society } from '../societies/entities/society.entity';
import { Device } from '../devices/entities/device.entity';
import { Flat } from '../flats/entities/flat.entity';
import { UserRoleAssignment } from '../users/entities/user-role-assignment.entity';
import { AuditLog } from '../audit-logs/entities/audit-log.entity';
import { RealtimeInvalidationBus } from '../common/helpers/realtime-invalidation.bus';
import { AuthUser } from '../common/decorators/current-user.decorator';
import { ScopeHelper } from '../common/helpers/scope.helper';
import { AuditLogsService } from '../audit-logs/audit-logs.service';
import { RoleName } from '../common/enums/role.enum';

@Injectable()
export class TowersService {
  constructor(
    @InjectRepository(Tower)
    private readonly repo: Repository<Tower>,
    @InjectRepository(Society)
    private readonly socRepo: Repository<Society>,
    @InjectRepository(Device)
    private readonly deviceRepo: Repository<Device>,
    @InjectRepository(Flat)
    private readonly flatRepo: Repository<Flat>,
    @InjectRepository(UserRoleAssignment)
    private readonly assignRepo: Repository<UserRoleAssignment>,
    @InjectRepository(AuditLog)
    private readonly auditRepo: Repository<AuditLog>,
    private readonly auditLogsService: AuditLogsService,
  ) {}

  async findAll(user: AuthUser, societyId?: string, search?: string) {
    const qb = this.repo
      .createQueryBuilder('t')
      .innerJoin(Society, 's', 's.id = t.societyId AND s.deletedAt IS NULL')
      .where('t.deletedAt IS NULL')
      .orderBy('t.createdAt', 'ASC');

    if (societyId) {
      qb.andWhere('t.societyId = :societyId', { societyId });
    }
    if (search) {
      qb.andWhere('(t.name LIKE :q OR t.code LIKE :q)', { q: `%${search}%` });
    }

    if (user.activeAssignment?.role === RoleName.VIEWER) {
      if (!user.activeAssignment.societyId) return [];
      qb.andWhere('s.id = :viewerSocId', {
        viewerSocId: user.activeAssignment.societyId,
      });
    } else if (!ScopeHelper.isSuperAdmin(user)) {
      const distIds = user.assignments.map((a) => a.distributorId).filter(Boolean);
      const orgIds = user.assignments.map((a) => a.organisationId).filter(Boolean);
      const socIds = user.assignments.map((a) => a.societyId).filter(Boolean);
      const towerIds = user.assignments.map((a) => a.towerId).filter(Boolean);
      if (towerIds.length > 0) {
        qb.andWhere('t.id IN (:...towerIds)', { towerIds });
      } else if (socIds.length > 0) {
        qb.andWhere('s.id IN (:...socIds)', { socIds });
      } else if (orgIds.length > 0) {
        qb.andWhere('s.organisationId IN (:...orgIds)', { orgIds });
      } else if (distIds.length > 0) {
        qb.andWhere('s.distributorId IN (:...distIds)', { distIds });
      } else {
        return [];
      }
    }

    const list = await qb.getMany();
    const results = [];
    for (const t of list) {
      const devicesCount = await this.deviceRepo.count({
        where: { towerId: t.id, deletedAt: IsNull() },
      });
      const configuredCount = await this.deviceRepo.count({
        where: { towerId: t.id, configStatus: 'Configured', deletedAt: IsNull() },
      });
      const residentsCount = await this.assignRepo.count({
        where: { towerId: t.id, role: RoleName.VIEWER, deletedAt: IsNull() },
      });
      const flatsCount = await this.flatRepo.count({
        where: { towerId: t.id, deletedAt: IsNull() },
      });
      results.push({
        ...t,
        devicesCount,
        configuredCount,
        residentsCount,
        flatsCount,
        connectionStatus: 'Not Connected',
      });
    }
    return results;
  }

  async findOne(user: AuthUser, id: string) {
    const tower = await this.repo.findOne({ where: { id, deletedAt: IsNull() } });
    if (!tower) throw new NotFoundException('Tower not found');
    const soc = await this.socRepo.findOne({
      where: { id: tower.societyId, deletedAt: IsNull() },
    });
    if (!soc) throw new NotFoundException('Parent society not found');
    ScopeHelper.assertSocietyAccess(user, soc.id, soc.organisationId, soc.distributorId);

    const devicesCount = await this.deviceRepo.count({
      where: { towerId: tower.id, deletedAt: IsNull() },
    });
    return { ...tower, devicesCount, connectionStatus: 'Not Connected' };
  }

  async create(user: AuthUser, dto: Partial<Tower>) {
    if (!dto.societyId) {
      throw new BadRequestException('societyId is required');
    }
    const soc = await this.socRepo.findOne({
      where: { id: dto.societyId, deletedAt: IsNull() },
    });
    if (!soc) throw new NotFoundException('Parent society not found');
    if (!soc.isEnabled) throw new BadRequestException('Parent society is disabled');

    ScopeHelper.assertSocietyAccess(user, soc.id, soc.organisationId, soc.distributorId);

    const dup = await this.repo.findOne({
      where: { societyId: soc.id, name: dto.name, deletedAt: IsNull() },
    });
    if (dup) {
      throw new ConflictException(`Tower "${dto.name}" already exists in this society`);
    }

    const entity = this.repo.create({
      ...dto,
      createdBy: user.username,
      updatedBy: user.username,
    });
    const saved = await this.repo.save(entity);

    // Auto-generate flat records if floors and flatsPerFloor are provided
    const numFloors = Number(dto.floors ?? 0);
    const numFlatsPerFloor = Number(dto.flatsPerFloor ?? 0);
    if (numFloors > 0 && numFlatsPerFloor > 0) {
      for (let floor = 1; floor <= numFloors; floor++) {
        for (let unit = 1; unit <= numFlatsPerFloor; unit++) {
          const flatNumber = `${floor}${unit.toString().padStart(2, '0')}`;
          await this.flatRepo.save(
            this.flatRepo.create({
              towerId: saved.id,
              floorNumber: floor,
              flatNumber,
              flatType: 'Residential',
              occupancyStatus: 'Vacant',
              createdBy: user.username,
              updatedBy: user.username,
            }),
          );
        }
      }
    }

    await this.auditLogsService.log({
      userId: user.userId,
      userName: user.username,
      actionType: 'CREATE',
      entityType: 'tower',
      entityId: saved.id,
      distributorId: soc.distributorId,
      organisationId: soc.organisationId,
      societyId: soc.id,
      updatedValues: saved,
    });
    return { ...saved, devicesCount: 0, configuredCount: 0, connectionStatus: 'Not Connected' };
  }

  async update(user: AuthUser, id: string, dto: Partial<Tower>) {
    const existing = await this.repo.findOne({ where: { id, deletedAt: IsNull() } });
    if (!existing) throw new NotFoundException('Tower not found');
    const soc = await this.socRepo.findOne({
      where: { id: existing.societyId, deletedAt: IsNull() },
    });
    if (!soc) throw new NotFoundException('Parent society not found');
    ScopeHelper.assertSocietyAccess(user, soc.id, soc.organisationId, soc.distributorId);
    if (dto.societyId !== undefined && dto.societyId !== existing.societyId) {
      if (!ScopeHelper.isSuperAdmin(user)) {
        throw new ForbiddenException('Cannot move a tower outside the active workspace');
      }
      const parent = await this.socRepo.findOne({
        where: { id: dto.societyId, deletedAt: IsNull() },
      });
      if (!parent) throw new NotFoundException('Parent society not found');
      if (!parent.isEnabled) throw new BadRequestException('Parent society is disabled');
    }

    const prev = { ...existing };
    Object.assign(existing, dto, { updatedBy: user.username });
    const saved = await this.repo.save(existing);

    await this.auditLogsService.log({
      userId: user.userId,
      userName: user.username,
      actionType: 'UPDATE',
      entityType: 'tower',
      entityId: saved.id,
      distributorId: soc?.distributorId,
      organisationId: soc?.organisationId,
      societyId: soc?.id,
      previousValues: prev,
      updatedValues: saved,
    });
    return saved;
  }

  async getOverview(user: AuthUser, id: string) {
    const tower = await this.repo.findOne({ where: { id, deletedAt: IsNull() } });
    if (!tower) throw new NotFoundException('Tower not found');
    const soc = await this.socRepo.findOne({
      where: { id: tower.societyId, deletedAt: IsNull() },
    });
    if (!soc) throw new NotFoundException('Parent society not found');
    ScopeHelper.assertSocietyAccess(user, soc.id, soc.organisationId, soc.distributorId);

    const totalFlats = await this.flatRepo.count({
      where: { towerId: id, deletedAt: IsNull() },
    });
    const occupiedFlats = await this.flatRepo.count({
      where: { towerId: id, occupancyStatus: 'Occupied', deletedAt: IsNull() },
    });
    const vacantFlats = await this.flatRepo.count({
      where: { towerId: id, occupancyStatus: 'Vacant', deletedAt: IsNull() },
    });
    const registeredResidents = await this.assignRepo.count({
      where: { towerId: id, role: RoleName.VIEWER, deletedAt: IsNull() },
    });
    const registeredDevices = await this.deviceRepo.count({
      where: { towerId: id, deletedAt: IsNull() },
    });
    const assignedDevices = await this.deviceRepo
      .createQueryBuilder('d')
      .where('d.towerId = :id', { id })
      .andWhere('d.deletedAt IS NULL')
      .andWhere('(d.flatId IS NOT NULL OR d.locationLabel IS NOT NULL)')
      .getCount();
    const unassignedDevices = Math.max(0, registeredDevices - assignedDevices);

    const recentActivities = await this.auditRepo.find({
      where: { societyId: soc.id },
      order: { createdAt: 'DESC' },
      take: 10,
    });

    return {
      tower,
      floors: tower.floors ?? 0,
      totalFlats: totalFlats > 0 ? totalFlats : (tower.flats ?? 0),
      occupiedFlats,
      vacantFlats,
      registeredResidents,
      registeredDevices,
      assignedDevices,
      unassignedDevices,
      recentActivities,
    };
  }

  async remove(user: AuthUser, id: string, force = false) {
    const existing = await this.repo.findOne({ where: { id, deletedAt: IsNull() } });
    if (!existing) throw new NotFoundException('Tower not found');
    const soc = await this.socRepo.findOne({
      where: { id: existing.societyId, deletedAt: IsNull() },
    });
    if (!soc) throw new NotFoundException('Parent society not found');
    ScopeHelper.assertSocietyAccess(user, soc.id, soc.organisationId, soc.distributorId);

    const residentsCount = await this.assignRepo.count({
      where: { towerId: id, role: RoleName.VIEWER, deletedAt: IsNull() },
    });
    const flatsCount = await this.flatRepo.count({
      where: { towerId: id, deletedAt: IsNull() },
    });
    const devicesCount = await this.deviceRepo.count({
      where: { towerId: id, deletedAt: IsNull() },
    });

    if (!force && (residentsCount > 0 || flatsCount > 0 || devicesCount > 0)) {
      throw new ConflictException({
        message: `Tower "${existing.name}" has ${residentsCount} resident(s), ${flatsCount} flat(s), and ${devicesCount} device(s).`,
        residentsCount,
        flatsCount,
        devicesCount,
      });
    }

    existing.deletedAt = new Date();
    existing.isEnabled = false;
    existing.updatedBy = user.username;
    await this.repo.save(existing);
    await RealtimeInvalidationBus.invalidateAll();

    await this.auditLogsService.log({
      userId: user.userId,
      userName: user.username,
      actionType: 'DELETE',
      entityType: 'tower',
      entityId: existing.id,
      distributorId: soc.distributorId,
      organisationId: soc.organisationId,
      societyId: soc.id,
      previousValues: existing,
    });

    return { deleted: true, id };
  }
}
