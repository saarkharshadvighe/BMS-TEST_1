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
    private readonly dataSource: DataSource,
    private readonly auditLogsService: AuditLogsService,
  ) {}

  async findAll(user: AuthUser, towerId?: string, search?: string) {
    const qb = this.repo
      .createQueryBuilder('dev')
      .innerJoin(Tower, 't', 't.id = dev.towerId AND t.deletedAt IS NULL')
      .innerJoin(Society, 's', 's.id = t.societyId AND s.deletedAt IS NULL')
      .where('dev.deletedAt IS NULL')
      .orderBy('dev.createdAt', 'ASC');

    if (towerId) {
      qb.andWhere('dev.towerId = :towerId', { towerId });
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
      const socIds = user.assignments.map((a) => a.societyId).filter(Boolean);
      if (socIds.length > 0) {
        qb.andWhere('s.id IN (:...socIds)', { socIds });
      } else if (orgIds.length > 0) {
        qb.andWhere('s.organisationId IN (:...orgIds)', { orgIds });
      } else if (distIds.length > 0) {
        qb.andWhere('s.distributorId IN (:...distIds)', { distIds });
      } else {
        return [];
      }
    }

    return qb.getMany();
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
    const distributor = organisation
      ? await this.distRepo.findOne({ where: { id: organisation.distributorId } })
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
    );

    return {
      ...dev,
      towerName: tower?.name ?? null,
      societyId: society?.id ?? null,
      societyName: society?.name ?? null,
      organisationId: organisation?.id ?? null,
      organisationName: organisation?.name ?? null,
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

      ScopeHelper.assertSocietyAccess(user, soc.id, soc.organisationId, soc.distributorId);

      const org = await manager.findOne(Organisation, {
        where: { id: soc.organisationId, deletedAt: IsNull() },
      });
      if (!org) throw new NotFoundException('Parent organisation not found');

      const currentDeviceCount = await manager
        .createQueryBuilder(Device, 'd')
        .innerJoin(Tower, 't', 't.id = d.towerId AND t.deletedAt IS NULL')
        .innerJoin(Society, 's', 's.id = t.societyId AND s.deletedAt IS NULL')
        .where('s.organisationId = :orgId', { orgId: org.id })
        .andWhere('d.deletedAt IS NULL')
        .getCount();

      if (currentDeviceCount >= org.deviceLimit) {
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
    const existing = await this.repo.findOne({ where: { id, deletedAt: IsNull() } });
    if (!existing) throw new NotFoundException('Device not found');

    const tower = await this.towerRepo.findOne({ where: { id: existing.towerId } });
    const soc = tower
      ? await this.socRepo.findOne({ where: { id: tower.societyId } })
      : null;
    if (!tower || !soc) throw new NotFoundException('Device parent scope not found');
    ScopeHelper.assertSocietyAccess(user, soc.id, soc.organisationId, soc.distributorId);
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
