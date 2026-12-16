import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, IsNull, Repository } from 'typeorm';
import { Device } from './entities/device.entity';
import { MasterController } from './entities/master-controller.entity';
import { SlaveController } from './entities/slave-controller.entity';
import { Tower } from '../towers/entities/tower.entity';
import { Society } from '../societies/entities/society.entity';
import { Organisation } from '../organisations/entities/organisation.entity';
import { Distributor } from '../distributors/entities/distributor.entity';
import { Builder } from '../builders/entities/builder.entity';
import { AuthUser } from '../common/decorators/current-user.decorator';
import { ScopeHelper } from '../common/helpers/scope.helper';
import { AuditLogsService } from '../audit-logs/audit-logs.service';

@Injectable()
export class DevicesService {
  constructor(
    @InjectRepository(Device)
    private readonly repo: Repository<Device>,
    @InjectRepository(Tower)
    private readonly towerRepo: Repository<Tower>,
    @InjectRepository(Society)
    private readonly socRepo: Repository<Society>,
    @InjectRepository(Organisation)
    private readonly orgRepo: Repository<Organisation>,
    @InjectRepository(Distributor)
    private readonly distRepo: Repository<Distributor>,
    @InjectRepository(Builder)
    private readonly builderRepo: Repository<Builder>,
    private readonly dataSource: DataSource,
    private readonly auditLogsService: AuditLogsService,
  ) {}

  async findAll(user: AuthUser, towerId?: string, search?: string, societyId?: string, organisationId?: string, builderId?: string) {
    const qb = this.repo
      .createQueryBuilder('dev')
      .innerJoin(Tower, 't', 't.id = dev.towerId AND t.deletedAt IS NULL')
      .innerJoin(Society, 's', 's.id = t.societyId AND s.deletedAt IS NULL')
      .where('dev.deletedAt IS NULL')
      .orderBy('dev.createdAt', 'ASC');

    if (towerId) {
      qb.andWhere('dev.towerId = :towerId', { towerId });
    }
    if (societyId) qb.andWhere('s.id = :societyId', { societyId });
    if (organisationId) {
      qb.andWhere(
        '(s.organisationId = :organisationId OR s.organisationId IN (SELECT id FROM organisations WHERE parent_organisation_id = :organisationId AND deleted_at IS NULL))',
        { organisationId },
      );
    }
    if (builderId) {
      qb.andWhere(
        '(s.builderId = :builderId OR s.builderId IN (SELECT id FROM builders WHERE parent_builder_id = :builderId AND deleted_at IS NULL))',
        { builderId },
      );
    }
    if (search) {
      qb.andWhere(
        '(dev.name LIKE :q OR dev.macAddress LIKE :q OR dev.masterAddress LIKE :q OR dev.slaveAddress LIKE :q)',
        { q: `%${search}%` },
      );
    }

    if (user.activeAssignment.role === 'viewer') {
      if (!user.activeAssignment.flatId) return [];
      qb.andWhere('dev.flatId = :residentFlatId', {
        residentFlatId: user.activeAssignment.flatId,
      });
    } else if (!ScopeHelper.isSuperAdmin(user)) {
      const distIds = user.assignments.map((a) => a.distributorId).filter(Boolean);
      const orgIds = user.assignments.map((a) => a.organisationId).filter(Boolean);
      const builderIds = user.assignments.map((a) => a.builderId).filter(Boolean);
      const socIds = user.assignments.map((a) => a.societyId).filter(Boolean);
      if (socIds.length > 0) {
        qb.andWhere('s.id IN (:...socIds)', { socIds });
      } else if (builderIds.length > 0) {
        qb.andWhere(user.activeAssignment.role === 'builder_admin'
          ? '(s.builderId IN (:...builderIds) OR s.builderId IN (SELECT id FROM builders WHERE parent_builder_id IN (:...builderIds) AND deleted_at IS NULL))'
          : 's.builderId IN (:...builderIds)', { builderIds });
      } else if (orgIds.length > 0) {
        qb.andWhere(
          '(s.organisationId IN (:...orgIds) OR s.organisationId IN (SELECT id FROM organisations WHERE parent_organisation_id IN (:...orgIds) AND deleted_at IS NULL))',
          { orgIds },
        );
      } else if (distIds.length > 0) {
        qb.andWhere('s.distributorId IN (:...distIds)', { distIds });
      } else {
        return [];
      }
    }

    const rows = await qb.getMany();
    return Promise.all(rows.map(async (device) => {
      const tower = await this.towerRepo.findOne({ where: { id: device.towerId, deletedAt: IsNull() } });
      const society = tower
        ? await this.socRepo.findOne({ where: { id: tower.societyId, deletedAt: IsNull() } })
        : null;
      return {
        ...device,
        societyId: society?.id ?? null,
        organisationId: society?.organisationId ?? null,
        builderId: society?.builderId ?? null,
        assigned: device.flatId != null || !!device.locationLabel,
      };
    }));
  }

  async findOne(user: AuthUser, id: string) {
    const dev = await this.repo.findOne({ where: { id, deletedAt: IsNull() } });
    if (!dev) throw new NotFoundException('Device not found');

    const tower = await this.towerRepo.findOne({ where: { id: dev.towerId } });
    const society = tower
      ? await this.socRepo.findOne({ where: { id: tower.societyId } })
      : null;
    const organisation = society
      ? await this.orgRepo.findOne({ where: { id: society.organisationId } })
      : null;
    const builder = society?.builderId
      ? await this.builderRepo.findOne({ where: { id: society.builderId } })
      : null;
    const distributor = organisation
      ? await this.distRepo.findOne({ where: { id: organisation.distributorId } })
      : builder?.distributorId
        ? await this.distRepo.findOne({ where: { id: builder.distributorId } })
        : null;

    if (!tower || !society) throw new NotFoundException('Device parent scope not found');
    if (
      user.activeAssignment.role === 'viewer' &&
      dev.flatId !== user.activeAssignment.flatId
    ) {
      throw new ForbiddenException('Access denied to this device');
    }
    ScopeHelper.assertSocietyAccess(
      user,
      society.id,
      society.organisationId,
      society.distributorId,
      society.builderId,
    );

    return {
      ...dev,
      towerName: tower?.name ?? null,
      societyId: society?.id ?? null,
      societyName: society?.name ?? null,
      organisationId: organisation?.id ?? null,
      organisationName: organisation?.name ?? null,
      builderId: builder?.id ?? society?.builderId ?? null,
      builderName: builder?.name ?? null,
      distributorId: distributor?.id ?? null,
      distributorName: distributor?.name ?? null,
    };
  }

  private normalizeMacAddress(raw?: string): string {
    if (!raw) return '';
    const trimmed = raw.trim().toUpperCase().replace(/-/g, ':');
    const macRegex = /^([0-9A-F]{2}:){5}[0-9A-F]{2}$/;
    if (!macRegex.test(trimmed)) {
      throw new BadRequestException(
        'Invalid MAC Address format. Expected XX:XX:XX:XX:XX:XX (e.g. AA:BB:CC:DD:EE:FF)',
      );
    }
    return trimmed;
  }

  async create(user: AuthUser, dto: Partial<Device>) {
    if (!ScopeHelper.isSuperAdmin(user)) throw new ForbiddenException('Only authorized SAARK personnel may register equipment');
    if (!dto.towerId) throw new BadRequestException('towerId is required');
    const rawMac = dto.macAddress || dto.masterAddress;
    if (!dto.name || !rawMac || !dto.slaveAddress || !dto.dataAddress) {
      throw new BadRequestException(
        'Device Name, MAC Address, Slave Address, and Data Address are required',
      );
    }
    const normalizedMac = this.normalizeMacAddress(rawMac);
    dto.macAddress = normalizedMac;
    dto.masterAddress = normalizedMac;
    if (!dto.fetchingInterval || Number(dto.fetchingInterval) <= 0) {
      throw new BadRequestException('Fetching Interval must be a positive number');
    }
    if (!dto.registerCount || Number(dto.registerCount) <= 0) {
      throw new BadRequestException('Register Count must be a positive number');
    }

    const saved = await this.dataSource.transaction(async (manager) => {
      const tower = await manager.findOne(Tower, {
        where: { id: dto.towerId, deletedAt: IsNull() },
      });
      if (!tower) throw new NotFoundException('Parent tower not found');
      if (!tower.isEnabled) throw new BadRequestException('Parent tower is disabled');

      const soc = await manager.findOne(Society, {
        where: { id: tower.societyId, deletedAt: IsNull() },
      });
      if (!soc) throw new NotFoundException('Parent society not found');

      ScopeHelper.assertSocietyAccess(user, soc.id, soc.organisationId, soc.distributorId, soc.builderId);

      const org = await manager.findOne(Organisation, {
        where: { id: soc.organisationId, deletedAt: IsNull() },
      });
      const builder = soc.builderId
        ? await manager.findOne(Builder, { where: { id: soc.builderId, deletedAt: IsNull() } })
        : null;
      if (!org && !builder) throw new NotFoundException('Parent organisation or builder not found');

      const currentDeviceCount = org ? await manager
        .createQueryBuilder(Device, 'd')
        .innerJoin(Tower, 't', 't.id = d.towerId AND t.deletedAt IS NULL')
        .innerJoin(Society, 's', 's.id = t.societyId AND s.deletedAt IS NULL')
        .where('s.organisationId = :orgId', { orgId: org.id })
        .andWhere('d.deletedAt IS NULL')
        .getCount() : 0;

      if (org && currentDeviceCount >= org.deviceLimit) {
        throw new BadRequestException(
          `Device limit reached (${currentDeviceCount}/${org.deviceLimit}) for ${org.name}`,
        );
      }

      const conflict = await manager.findOne(Device, {
        where: {
          towerId: tower.id,
          masterAddress: dto.masterAddress,
          slaveAddress: dto.slaveAddress,
          dataAddress: dto.dataAddress,
          deletedAt: IsNull(),
        },
      });
      if (conflict) {
        throw new ConflictException(
          'A device with this Master Address, Slave Address, and Data Address already exists in this tower',
        );
      }

      // Ensure Master & Slave controller references exist
      const existingMaster = await manager.findOne(MasterController, {
        where: { address: dto.masterAddress, deletedAt: IsNull() },
      });
      if (!existingMaster) {
        await manager.save(
          MasterController,
          manager.create(MasterController, {
            address: dto.masterAddress,
            name: `Master ${dto.masterAddress}`,
            status: 'Not Connected',
            createdBy: user.username,
            updatedBy: user.username,
          }),
        );
      }

      const existingSlave = await manager.findOne(SlaveController, {
        where: {
          masterAddress: dto.masterAddress,
          address: dto.slaveAddress,
          deletedAt: IsNull(),
        },
      });
      if (!existingSlave) {
        await manager.save(
          SlaveController,
          manager.create(SlaveController, {
            masterAddress: dto.masterAddress,
            address: dto.slaveAddress,
            name: `Slave ${dto.slaveAddress}`,
            status: 'Not Connected',
            createdBy: user.username,
            updatedBy: user.username,
          }),
        );
      }

      const entity = manager.create(Device, {
        ...dto,
        fetchingInterval: Number(dto.fetchingInterval),
        registerCount: Number(dto.registerCount),
        configStatus: 'Configured',
        connectionStatus: 'Not Connected',
        createdBy: user.username,
        updatedBy: user.username,
      });
      const result = await manager.save(Device, entity);

      await this.auditLogsService.log({
        userId: user.userId,
        userName: user.username,
        actionType: 'CREATE',
        entityType: 'device',
        entityId: result.id,
        distributorId: soc.distributorId,
        organisationId: soc.organisationId,
        societyId: soc.id,
        updatedValues: result,
      });

      return result;
    });

    return saved;
  }

  async update(user: AuthUser, id: string, dto: Partial<Device>) {
    if (!ScopeHelper.isSuperAdmin(user)) throw new ForbiddenException('Only authorized SAARK personnel may configure equipment');
    const existing = await this.repo.findOne({ where: { id, deletedAt: IsNull() } });
    if (!existing) throw new NotFoundException('Device not found');

    const tower = await this.towerRepo.findOne({ where: { id: existing.towerId } });
    const soc = tower
      ? await this.socRepo.findOne({ where: { id: tower.societyId } })
      : null;
    if (!tower || !soc) throw new NotFoundException('Device parent scope not found');
    ScopeHelper.assertSocietyAccess(user, soc.id, soc.organisationId, soc.distributorId, soc.builderId);
    if (dto.towerId !== undefined && dto.towerId !== existing.towerId) {
      const targetTower = await this.towerRepo.findOne({
        where: { id: dto.towerId, deletedAt: IsNull() },
      });
      if (!targetTower) throw new NotFoundException('Target tower not found');
      const targetSociety = await this.socRepo.findOne({
        where: { id: targetTower.societyId, deletedAt: IsNull() },
      });
      if (!targetSociety) throw new NotFoundException('Target tower society not found');
      if (!ScopeHelper.isSuperAdmin(user)) {
        throw new ForbiddenException('Cannot move a device outside the active workspace');
      }
      ScopeHelper.assertSocietyAccess(
        user,
        targetSociety.id,
        targetSociety.organisationId,
        targetSociety.distributorId,
        targetSociety.builderId,
      );
    }

    if (dto.fetchingInterval !== undefined && Number(dto.fetchingInterval) <= 0) {
      throw new BadRequestException('Fetching Interval must be positive');
    }
    if (dto.registerCount !== undefined && Number(dto.registerCount) <= 0) {
      throw new BadRequestException('Register Count must be positive');
    }

    const prev = { ...existing };
    Object.assign(existing, dto, {
      connectionStatus: 'Not Connected',
      updatedBy: user.username,
    });
    const saved = await this.repo.save(existing);

    await this.auditLogsService.log({
      userId: user.userId,
      userName: user.username,
      actionType: 'UPDATE',
      entityType: 'device',
      entityId: saved.id,
      distributorId: soc.distributorId,
      organisationId: soc.organisationId,
      societyId: soc.id,
      previousValues: prev,
      updatedValues: saved,
    });

    return saved;
  }
}
