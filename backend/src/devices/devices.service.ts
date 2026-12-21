import * as crypto from 'crypto';
import { omitFields } from '../common/helpers/body-fields.helper';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, IsNull, Repository } from 'typeorm';
import {
  CustomRegisterDef,
  Device,
  SensorSlotConfig,
  SensorType,
  TankSensorSettings,
} from './entities/device.entity';
import { MasterController } from './entities/master-controller.entity';
import { SlaveController } from './entities/slave-controller.entity';
import { Tower } from '../towers/entities/tower.entity';
import { Society } from '../societies/entities/society.entity';
import { Organisation } from '../organisations/entities/organisation.entity';
import { Distributor } from '../distributors/entities/distributor.entity';
import { Builder } from '../builders/entities/builder.entity';
import { AuthUser } from '../common/decorators/current-user.decorator';
import { RoleName } from '../common/enums/role.enum';
import { ScopeHelper } from '../common/helpers/scope.helper';
import { RealtimeInvalidationBus } from '../common/helpers/realtime-invalidation.bus';
import { revalidateDbAuthorization } from '../common/helpers/write-authz.helper';
import {
  assertRegisterWriteSafety,
  isHardBlockedRegister,
  isVerifiedWritableRegister,
} from '../common/helpers/register-safety.helper';
import {
  resolveEffectiveDeviceTiming,
  validateDeviceTimingInput,
} from '../communication/device-timing.helper';
import { AuditLogsService } from '../audit-logs/audit-logs.service';
import { isActuatorOrModeRegister } from '../communication/register-read-planner';
import { CommunicationService } from '../communication/communication.service';
import {
  resolveCanonicalBusKey,
  resolveCanonicalTopicId,
} from '../communication/device-runtime-state';

@Injectable()
export class DevicesService {
  private readonly deviceMutationQueue = new Map<string, Promise<unknown>>();

  private serializeDeviceMutation<T>(deviceId: string, fn: () => Promise<T>): Promise<T> {
    const prev = this.deviceMutationQueue.get(deviceId) ?? Promise.resolve();
    const next = prev.catch(() => undefined).then(fn);
    const tail = next.catch(() => undefined);
    this.deviceMutationQueue.set(deviceId, tail);
    void tail.finally(() => {
      if (this.deviceMutationQueue.get(deviceId) === tail) {
        this.deviceMutationQueue.delete(deviceId);
      }
    });
    return next;
  }
  private readonly simulatedRegistersByDevice = new Map<string, number[]>();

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
    private readonly communicationService: CommunicationService,
    @Optional()
    @InjectRepository(Builder)
    private readonly builderRepo?: Repository<Builder>,
  ) { }

  private defaultSlotSettings(sensorType: SensorType | null): TankSensorSettings {
    const code =
      sensorType === 'Ultrasonic'
        ? 1
        : sensorType === 'Hydrostatic'
          ? 2
          : sensorType === 'Float'
            ? 3
            : 0;
    return {
      tankHeightCm: 300,
      lowerLevel: 50,
      upperLevel: 90,
      sensorToTankHeightCm: 20,
      relayControlMode: 0,
      sensorTypeCode: code,
      sensorMaxLimitCm: 500,
    };
  }

  private normalizeSlotSettings(
    raw: unknown,
    sensorType: SensorType | null,
  ): TankSensorSettings {
    const defaults = this.defaultSlotSettings(sensorType);
    if (!raw || typeof raw !== 'object') return defaults;
    const r = raw as Record<string, unknown>;
    const num = (val: unknown, fallback: number) => {
      const n = Number(val);
      return Number.isFinite(n) ? n : fallback;
    };
    return {
      tankHeightCm: num(r.tankHeightCm, defaults.tankHeightCm),
      lowerLevel: num(r.lowerLevel, defaults.lowerLevel),
      upperLevel: num(r.upperLevel, defaults.upperLevel),
      sensorToTankHeightCm: num(
        r.sensorToTankHeightCm,
        defaults.sensorToTankHeightCm,
      ),
      relayControlMode: num(r.relayControlMode, defaults.relayControlMode),
      sensorTypeCode: num(r.sensorTypeCode, defaults.sensorTypeCode),
      sensorMaxLimitCm: num(r.sensorMaxLimitCm, defaults.sensorMaxLimitCm),
    };
  }

  private ensureRegisterBank(
    raw: number[] | null | undefined,
    slots: SensorSlotConfig[],
  ): number[] {
    const regs = new Array<number>(1000).fill(0);
    if (Array.isArray(raw)) {
      for (let i = 0; i < Math.min(raw.length, 1000); i++) {
        const n = Number(raw[i]);
        regs[i] = Number.isFinite(n) ? Math.trunc(n) : 0;
      }
    }
    let mask = 0;
    for (const s of slots) {
      const idx = s.slotNumber - 1;
      const liveBase = 151 + idx * 10;
      const setBase = 251 + idx * 10;
      if (s.connected) {
        mask |= 1 << idx;
        regs[liveBase + 2] = 1; // SENSOR{i}_CONNECT
      } else {
        regs[liveBase + 2] = 0;
      }
      const st = s.settings ?? this.defaultSlotSettings(s.sensorType);
      regs[setBase + 0] = st.tankHeightCm;
      regs[setBase + 1] = st.lowerLevel;
      regs[setBase + 2] = st.upperLevel;
      regs[setBase + 3] = st.sensorToTankHeightCm;
      regs[setBase + 4] = st.relayControlMode;
      regs[setBase + 5] = st.sensorTypeCode;
      regs[setBase + 6] = st.sensorMaxLimitCm;
    }
    regs[150] = mask; // SENSOR_ENABLE_MASK
    return regs;
  }

  private normalizeSensorSlots(rawSlots?: unknown): SensorSlotConfig[] {
    const validTypes: SensorType[] = ['Ultrasonic', 'Hydrostatic', 'Float'];
    const inputList = Array.isArray(rawSlots) ? rawSlots : [];
    const bySlot = new Map<number, Record<string, unknown>>();
    for (const item of inputList) {
      if (item && typeof item === 'object') {
        const rec = item as Record<string, unknown>;
        const num = Number(rec.slotNumber);
        if (Number.isInteger(num) && num >= 1 && num <= 8) {
          bySlot.set(num, rec);
        }
      }
    }

    const result: SensorSlotConfig[] = [];
    for (let slot = 1; slot <= 8; slot++) {
      const rec = bySlot.get(slot);
      const connected = rec?.connected === true;
      const rawType = typeof rec?.sensorType === 'string' ? rec.sensorType : null;
      if (connected && (!rawType || !validTypes.includes(rawType as SensorType))) {
        throw new BadRequestException(
          `Slot ${slot}: sensorType must be Ultrasonic, Hydrostatic, or Float when connected`,
        );
      }
      const rawName = typeof rec?.tankName === 'string' ? rec.tankName.trim() : '';
      const rawCap = Number(rec?.capacityLiters);
      const resolvedType = connected ? (rawType as SensorType) : null;
      result.push({
        slotNumber: slot,
        connected,
        sensorType: resolvedType,
        tankName: rawName || `Tank ${slot}`,
        capacityLiters: Number.isFinite(rawCap) && rawCap > 0 ? rawCap : null,
        settings: this.normalizeSlotSettings(rec?.settings, resolvedType),
      });
    }
    return result;
  }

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
        '(LOWER(dev.name) LIKE LOWER(:q) OR LOWER(dev.macAddress) LIKE LOWER(:q) OR LOWER(dev.masterAddress) LIKE LOWER(:q) OR LOWER(dev.slaveAddress) LIKE LOWER(:q))',
        { q: `%${search}%` },
      );
    }

    if (user.activeAssignment.role === 'viewer') {
      if (user.activeAssignment.societyId) {
        qb.andWhere('s.id = :viewerSocietyId', {
          viewerSocietyId: user.activeAssignment.societyId,
        });
      } else if (user.activeAssignment.flatId) {
        qb.andWhere('dev.flatId = :residentFlatId', {
          residentFlatId: user.activeAssignment.flatId,
        });
      } else {
        return [];
      }
    } else if (!ScopeHelper.isSuperAdmin(user)) {
      const distIds = user.assignments.map((a) => a.distributorId).filter(Boolean);
      const orgIds = user.assignments.map((a) => a.organisationId).filter(Boolean);
      const builderIds = user.assignments.map((a) => a.builderId).filter(Boolean);
      const socIds = user.assignments.map((a) => a.societyId).filter(Boolean);
      const towerIds = user.assignments.map((a) => a.towerId).filter(Boolean);
      if (towerIds.length > 0) {
        qb.andWhere('dev.towerId IN (:...towerIds)', { towerIds });
      } else if (socIds.length > 0) {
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
      const snap = this.communicationService?.getAuthoritativeSnapshot?.(device);
      const effectiveTiming = resolveEffectiveDeviceTiming(device);
      return {
        ...device,
        connectionStatus: snap?.connectionStatus ?? device.connectionStatus,
        effectiveTiming,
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
    if (user.activeAssignment.role === 'viewer') {
      const sameSociety =
        Boolean(user.activeAssignment.societyId) &&
        society.id === user.activeAssignment.societyId;
      const sameFlat =
        Boolean(user.activeAssignment.flatId) &&
        dev.flatId === user.activeAssignment.flatId;
      if (!sameSociety && !sameFlat) {
        throw new ForbiddenException('Access denied to this device');
      }
    } else {
      ScopeHelper.assertSocietyAccess(
        user,
        society.id,
        society.organisationId,
        society.distributorId,
        society.builderId,
      );
    }

    const snap = this.communicationService?.getAuthoritativeSnapshot?.(dev);
    return {
      ...dev,
      connectionStatus: snap?.connectionStatus ?? dev.connectionStatus,
      effectiveTiming: resolveEffectiveDeviceTiming(dev),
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

  /**
   * Accepts either a MAC address (normalised to AA:BB:CC:DD:EE:FF) or a
   * hardware controller ID such as `SE-2026120105`, which the gateway uses as
   * its MQTT topic root (`<id>/MODBUS/RES`). Controller IDs keep their case
   * because MQTT topics are case-sensitive; characters that would break the
   * topic (`/`, `+`, `#`, spaces) are rejected.
   */
  private normalizeMacAddress(raw?: string): string {
    if (!raw) return '';
    const trimmed = raw.trim();
    const macCandidate = trimmed.toUpperCase().replace(/-/g, ':');
    if (/^([0-9A-F]{2}:){5}[0-9A-F]{2}$/.test(macCandidate)) {
      return macCandidate;
    }
    if (DevicesService.CONTROLLER_ID_PATTERN.test(trimmed)) {
      return trimmed;
    }
    throw new BadRequestException(
      'Invalid MAC Address / Controller ID. Use a MAC like AA:BB:CC:DD:EE:FF or a controller ID like SE-2026120105 (3-64 letters, digits, "-", "_" or "."; no spaces, "/", "+" or "#").',
    );
  }

  private static readonly CONTROLLER_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{2,63}$/;

  private normalizeTopicDeviceId(raw?: string | null): string | undefined {
    if (raw === undefined || raw === null) return undefined;
    const trimmed = String(raw).trim();
    if (!trimmed) return '';
    if (!DevicesService.CONTROLLER_ID_PATTERN.test(trimmed)) {
      throw new BadRequestException(
        'Invalid Topic Device ID. Use 3-64 letters, digits, "-", "_" or "." (no spaces, "/", "+" or "#").',
      );
    }
    return trimmed;
  }

  async create(user: AuthUser, dto: Partial<Device> & { masterAddress?: string }) {
    const rawMac = (dto.macAddress || dto.masterAddress || '').trim();
    const macAddress = rawMac ? this.normalizeMacAddress(rawMac) : '';
    const topicId = this.normalizeTopicDeviceId(dto.topicDeviceId);
    if (topicId !== undefined) dto.topicDeviceId = topicId || undefined;
    if (!dto.towerId) throw new BadRequestException('towerId is required');
    if (!dto.name || !macAddress || !dto.slaveAddress || !dto.dataAddress) {
      throw new BadRequestException(
        'Device Name, MAC Address, Slave Address, and Data Address are required',
      );
    }
    dto.macAddress = macAddress;
    dto.masterAddress = macAddress;
    if (!dto.fetchingInterval || Number(dto.fetchingInterval) <= 0) {
      throw new BadRequestException('Fetching Interval must be a positive number');
    }
    if (!dto.registerCount || Number(dto.registerCount) <= 0) {
      throw new BadRequestException('Register Count must be a positive number');
    }
    const timingInput = validateDeviceTimingInput(dto as Record<string, any>);
    for (const [k, v] of Object.entries(timingInput)) {
      if (v !== undefined) (dto as any)[k] = v;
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
          macAddress: dto.macAddress,
          slaveAddress: dto.slaveAddress,
          dataAddress: dto.dataAddress,
          deletedAt: IsNull(),
        },
      });
      if (conflict) {
        throw new ConflictException(
          'A device with this MAC Address, Slave Address, and Data Address already exists in this tower',
        );
      }

      const candidateBusKey = resolveCanonicalBusKey(
        dto.topicDeviceId,
        dto.macAddress,
        '',
      );
      const candidateSlave = Number(dto.slaveAddress) || 1;
      if (typeof manager.find === 'function') {
        const allActive = await manager.find(Device, { where: { deletedAt: IsNull() } });
        const physicalDup = allActive.find(
          (d) =>
            resolveCanonicalBusKey(d.topicDeviceId, d.macAddress, d.id) === candidateBusKey &&
            (Number(d.slaveAddress) || 1) === candidateSlave,
        );
        if (physicalDup) {
          throw new ConflictException(
            'A device with this physical gateway and slave address is already registered',
          );
        }
      }

      // Ensure Master & Slave controller references exist
      const existingMaster = await manager.findOne(MasterController, {
        where: { address: dto.macAddress, deletedAt: IsNull() },
      });
      if (!existingMaster) {
        await manager.save(
          MasterController,
          manager.create(MasterController, {
            address: dto.macAddress,
            name: `Master ${dto.macAddress}`,
            status: 'Not Connected',
            createdBy: user.username,
            updatedBy: user.username,
          }),
        );
      }

      const existingSlave = await manager.findOne(SlaveController, {
        where: {
          macAddress: dto.macAddress,
          address: dto.slaveAddress,
          deletedAt: IsNull(),
        },
      });
      if (!existingSlave) {
        await manager.save(
          SlaveController,
          manager.create(SlaveController, {
            macAddress: dto.macAddress,
            address: dto.slaveAddress,
            name: `Slave ${dto.slaveAddress}`,
            status: 'Not Connected',
            createdBy: user.username,
            updatedBy: user.username,
          }),
        );
      }

      const normalizedSlots = this.normalizeSensorSlots(dto.sensorSlots);
      const normalizedTopicId = resolveCanonicalTopicId(
        dto.topicDeviceId,
        dto.macAddress,
        '',
      );
      const entity = manager.create(Device, {
        ...omitFields(dto),
        topicDeviceId: normalizedTopicId || dto.macAddress,
        fetchingInterval: Number(dto.fetchingInterval),
        fetchingIntervalUnit: dto.fetchingIntervalUnit || 'milliseconds',
        registerCount: Number(dto.registerCount),
        baudrate: dto.baudrate !== undefined ? Number(dto.baudrate) : 9600,
        dataBits: dto.dataBits !== undefined ? Number(dto.dataBits) : 8,
        parity: dto.parity !== undefined ? Number(dto.parity) : 0,
        stopBits: dto.stopBits !== undefined ? Number(dto.stopBits) : 1,
        autoPolling: dto.autoPolling !== undefined ? Boolean(dto.autoPolling) : true,
        sensorSlots: normalizedSlots,
        holdingRegisters: this.ensureRegisterBank(null, normalizedSlots),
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

    this.communicationService?.onDeviceUpserted?.(saved);
    return saved;
  }

  async update(user: AuthUser, id: string, dto: Partial<Device>) {
    return this.serializeDeviceMutation(id, () => this.updateSerialized(user, id, dto));
  }

  private async updateSerialized(user: AuthUser, id: string, dto: Partial<Device>) {
    const existing = await this.repo.findOne({ where: { id, deletedAt: IsNull() } });
    if (!existing) throw new NotFoundException('Device not found');
    if (typeof dto.macAddress === 'string' && dto.macAddress.trim()) {
      dto.macAddress = this.normalizeMacAddress(dto.macAddress);
    }
    if (dto.topicDeviceId !== undefined && dto.topicDeviceId !== null) {
      dto.topicDeviceId = this.normalizeTopicDeviceId(dto.topicDeviceId) as string;
    }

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
    const normalizedSlots =
      dto.sensorSlots !== undefined
        ? this.normalizeSensorSlots(dto.sensorSlots)
        : existing.sensorSlots ?? this.normalizeSensorSlots([]);

    const nextTopicId =
      dto.topicDeviceId !== undefined
        ? dto.topicDeviceId
        : existing.topicDeviceId;
    const nextMac = dto.macAddress !== undefined ? dto.macAddress : existing.macAddress;
    const nextSlave = Number(dto.slaveAddress !== undefined ? dto.slaveAddress : existing.slaveAddress) || 1;
    const nextBusKey = resolveCanonicalBusKey(nextTopicId, nextMac, existing.id);
    if (typeof this.repo.find === 'function') {
      const allActive = await this.repo.find({ where: { deletedAt: IsNull() } });
      const physicalDup = allActive.find(
        (d) =>
          d.id !== existing.id &&
          resolveCanonicalBusKey(d.topicDeviceId, d.macAddress, d.id) === nextBusKey &&
          (Number(d.slaveAddress) || 1) === nextSlave,
      );
      if (physicalDup) {
        throw new ConflictException(
          'A device with this physical gateway and slave address is already registered',
        );
      }
    }

    const {
      holdingRegisters: _ignoredRegs,
      connectionStatus: _ignoredConn,
      desiredRegisters: _ignoredDesired,
      effectiveTiming: _ignoredTiming,
      ...allowedDto
    } = dto as any;
    const timingPatch = validateDeviceTimingInput(allowedDto);
    for (const [k, v] of Object.entries(timingPatch)) {
      if (v !== undefined) allowedDto[k] = v;
    }
    const hwIdentityOrConfigChanged =
      (dto.topicDeviceId !== undefined && dto.topicDeviceId !== existing.topicDeviceId) ||
      (dto.macAddress !== undefined && dto.macAddress !== existing.macAddress) ||
      (dto.slaveAddress !== undefined && String(dto.slaveAddress) !== String(existing.slaveAddress)) ||
      (dto.baudrate !== undefined && dto.baudrate !== existing.baudrate) ||
      (dto.dataBits !== undefined && dto.dataBits !== existing.dataBits) ||
      (dto.parity !== undefined && dto.parity !== existing.parity) ||
      (dto.stopBits !== undefined && dto.stopBits !== existing.stopBits) ||
      (dto.dataAddress !== undefined && String(dto.dataAddress) !== String(existing.dataAddress)) ||
      (dto.registerCount !== undefined && dto.registerCount !== existing.registerCount) ||
      (dto.towerId !== undefined && dto.towerId !== existing.towerId) ||
      (dto.isEnabled !== undefined && dto.isEnabled !== existing.isEnabled);

    const metadataPatch: Record<string, any> = {
      ...allowedDto,
      topicDeviceId:
        dto.topicDeviceId !== undefined || dto.macAddress !== undefined
          ? resolveCanonicalTopicId(nextTopicId, nextMac, existing.id)
          : existing.topicDeviceId,
      sensorSlots: normalizedSlots,
      updatedBy: user.username,
    };
    if (typeof this.repo.createQueryBuilder === 'function') {
      const setPayload: Record<string, any> = { ...metadataPatch };
      if (hwIdentityOrConfigChanged) {
        setPayload.configGeneration = () => 'config_generation + 1';
      }
      await this.repo
        .createQueryBuilder()
        .update(Device)
        .set(setPayload)
        .where('id = :id AND deleted_at IS NULL', { id: existing.id })
        .execute();
    } else if (typeof this.repo.update === 'function') {
      if (hwIdentityOrConfigChanged) {
        metadataPatch.configGeneration = (Number(existing.configGeneration) || 1) + 1;
      }
      await this.repo.update(existing.id, metadataPatch);
    } else {
      if (hwIdentityOrConfigChanged) {
        metadataPatch.configGeneration = (Number(existing.configGeneration) || 1) + 1;
      }
      Object.assign(existing, metadataPatch);
      await this.repo.save(existing);
    }
    const saved =
      (await this.repo.findOne({ where: { id: existing.id, deletedAt: IsNull() } })) ??
      ({ ...existing, ...metadataPatch } as Device);
    this.communicationService?.onDeviceUpserted?.(saved);
    if (
      (dto.towerId !== undefined && dto.towerId !== existing.towerId) ||
      (dto.flatId !== undefined && dto.flatId !== existing.flatId) ||
      saved.isEnabled === false
    ) {
      await RealtimeInvalidationBus.invalidateDevice(saved.id);
    }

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

  async getTanksDashboard(user: AuthUser, id: string) {
    const dev = await this.findOne(user, id);
    const comm = this.communicationService.getStatusSummary();
    const slots = this.normalizeSensorSlots(dev.sensorSlots);
    const connectedSlots = slots.filter((s) => s.connected && s.sensorType);

    const nowSec = Date.now() / 1000;
    const idSeed = id
      .split('')
      .reduce((acc, ch) => acc + ch.charCodeAt(0), 0);

    const snap = this.communicationService?.getAuthoritativeSnapshot?.(dev);
    const rawRegs = Array.isArray(snap?.registers)
      ? snap.registers
      : Array.isArray(dev.holdingRegisters)
        ? dev.holdingRegisters
        : [];
    const regs = comm.simulationMode
      ? this.ensureRegisterBank(rawRegs, slots)
      : (() => {
          const out = new Array<number>(1000).fill(0);
          for (let i = 0; i < Math.min(rawRegs.length, 1000); i++) {
            const n = Number(rawRegs[i]);
            out[i] = Number.isFinite(n) ? Math.trunc(n) : 0;
          }
          return out;
        })();

    const tanks = connectedSlots.map((slot) => {
      const idx = slot.slotNumber - 1;
      const liveBase = 151 + idx * 10;
      const setBase = 251 + idx * 10;
      const baseSettings = slot.settings ?? this.defaultSlotSettings(slot.sensorType);
      const hasLiveSettings =
        !comm.simulationMode &&
        (snap?.validity?.[setBase] === 'observed' ||
          snap?.validity?.[setBase] === 'persisted');
      const liveNum = (offset: number, fallback: number) => {
        const n = Number(rawRegs[setBase + offset]);
        return Number.isFinite(n) ? Math.trunc(n) : fallback;
      };
      const settings: TankSensorSettings | null = hasLiveSettings
        ? {
            tankHeightCm: liveNum(0, baseSettings.tankHeightCm),
            lowerLevel: liveNum(1, baseSettings.lowerLevel),
            upperLevel: liveNum(2, baseSettings.upperLevel),
            sensorToTankHeightCm: liveNum(3, baseSettings.sensorToTankHeightCm),
            relayControlMode: liveNum(4, baseSettings.relayControlMode),
            sensorTypeCode: liveNum(5, baseSettings.sensorTypeCode),
            sensorMaxLimitCm: liveNum(6, baseSettings.sensorMaxLimitCm),
          }
        : comm.simulationMode
          ? baseSettings
          : null;
      const relayControlMode = settings?.relayControlMode ?? null;
      const relayCmd =
        snap?.validity?.[liveBase + 6] === 'observed'
          ? regs[liveBase + 6] !== 0
            ? 1
            : 0
          : null;

      if (!comm.simulationMode) {
        const pctV = snap?.validity?.[liveBase + 5] ?? 'unknown';
        const waterCmV = snap?.validity?.[liveBase + 4] ?? 'unknown';
        const distV = snap?.validity?.[liveBase + 3] ?? 'unknown';
        const relayV = snap?.validity?.[liveBase + 7] ?? 'unknown';
        const faultV = snap?.validity?.[liveBase + 1] ?? 'unknown';
        const connV = snap?.validity?.[liveBase + 2] ?? 'unknown';
        const hasObserved =
          pctV === 'observed' || pctV === 'stale' || pctV === 'persisted';
        const isDeviceOnline =
          comm.hardwareConnected &&
          snap?.availability === 'online' &&
          !snap?.isStale &&
          pctV === 'observed';

        if (!hasObserved) {
          return {
            slotNumber: slot.slotNumber,
            tankName: slot.tankName,
            sensorType: slot.sensorType,
            capacityLiters: slot.capacityLiters,
            levelPercent: null,
            calculatedVolumeLiters: null,
            currentLiters: null,
            metricLabel: null,
            status: comm.hardwareConnected ? 'NO DATA' : 'Not Connected',
            isOnline: false,
            isStale: false,
            dataQuality: 'UNKNOWN',
            faultState: 'UNKNOWN',
            sensorConnectState: 'UNKNOWN',
            isSimulated: false,
            settings,
            relayControlMode,
            relayCmd,
            relayOn: null,
            relayModeRegAddress: setBase + 4,
            relayCmdRegAddress: liveBase + 6,
            relayStatusRegAddress: liveBase + 7,
            updatedAt: null,
          };
        }

        const rawPct = regs[liveBase + 5];
        const isRawPctValid = Number.isFinite(rawPct) && rawPct >= 0 && rawPct <= 100;
        const hwPct = isRawPctValid ? rawPct : null;
        const hasDist =
          distV === 'observed' || distV === 'stale' || distV === 'persisted';
        const hwDist = hasDist ? regs[liveBase + 3] : null;
        const hasWaterCm =
          waterCmV === 'observed' || waterCmV === 'stale' || waterCmV === 'persisted';
        const hwWaterCm = hasWaterCm ? regs[liveBase + 4] : null;
        const hasRelay =
          relayV === 'observed' || relayV === 'stale' || relayV === 'persisted';
        const relayOn = hasRelay ? regs[liveBase + 7] !== 0 : null;
        const hasFault =
          faultV === 'observed' || faultV === 'stale' || faultV === 'persisted';
        const faultState = hasFault
          ? regs[liveBase + 1] !== 0
            ? 'FAULT'
            : 'NO_FAULT'
          : 'UNKNOWN';
        const hasConn =
          connV === 'observed' || connV === 'stale' || connV === 'persisted';
        const sensorConnectState = hasConn
          ? regs[liveBase + 2] !== 0
            ? 'CONNECTED'
            : 'DISCONNECTED'
          : 'UNKNOWN';
        const dataQuality = !isRawPctValid ? 'INVALID' : isDeviceOnline ? 'VALID' : 'STALE';
        const validCapacity = Number(slot.capacityLiters) > 0 ? Number(slot.capacityLiters) : null;
        const validTankHeight =
          settings?.tankHeightCm != null && Number(settings.tankHeightCm) > 0
            ? Number(settings.tankHeightCm)
            : null;
        const calculatedWaterLevelCm =
          hwPct !== null && validTankHeight !== null
            ? Math.round((validTankHeight * hwPct) / 100)
            : null;
        const calculatedVolumeLiters =
          hwPct !== null && validCapacity !== null
            ? Math.round((validCapacity * hwPct) / 100)
            : null;

        return {
          slotNumber: slot.slotNumber,
          tankName: slot.tankName,
          sensorType: slot.sensorType,
          capacityLiters: slot.capacityLiters,
          registerProfileId: 'saark-wlm-std',
          registerProfileVersion: '1.0.0',
          levelPercent: hwPct,
          rawLevelPercent: rawPct,
          measuredLevelPercent: hwPct,
          measuredWaterLevelCm: hwWaterCm,
          measuredDistanceCm: hwDist,
          calculatedWaterLevelCm,
          calculatedVolumeLiters,
          currentLiters: calculatedVolumeLiters,
          metricLabel:
            slot.sensorType === 'Ultrasonic'
              ? (hwDist !== null ? `Distance: ${hwDist} cm` : 'Distance: —')
              : hwPct !== null
                ? `Pressure: ${(hwPct * 0.0045).toFixed(2)} bar`
                : 'Pressure: —',
          status: !isRawPctValid
            ? 'Invalid'
            : isDeviceOnline
              ? (hwPct >= 85 ? 'Full' : hwPct <= 25 ? 'Low' : 'Normal')
              : 'Stale',
          isOnline: isDeviceOnline && isRawPctValid,
          isStale: !isDeviceOnline,
          dataQuality,
          faultState,
          sensorConnectState,
          motorStatus: 'UNKNOWN',
          isSimulated: false,
          settings,
          relayControlMode,
          relayCmd,
          relayOn,
          relayModeRegAddress: setBase + 4,
          relayCmdRegAddress: liveBase + 6,
          relayStatusRegAddress: liveBase + 7,
          updatedAt: snap?.lastSuccessAtMs
            ? new Date(snap.lastSuccessAtMs).toISOString()
            : null,
        };
      }

      // Deterministic smooth real-time simulation per device + slot
      const phase = (idSeed % 37) * 0.3 + slot.slotNumber * 0.95;
      const wave = Math.sin(nowSec / 6 + phase);
      const basePercent = Math.round(52 + wave * 38); // 14% .. 90%

      if (slot.sensorType === 'Float') {
        const state =
          basePercent >= 78 ? 'HIGH (Full)' : basePercent <= 30 ? 'LOW (Empty)' : 'NORMAL';
        const floatPct = basePercent >= 78 ? 95 : basePercent <= 30 ? 15 : 60;
        const autoRelayOn = floatPct <= (settings.lowerLevel ?? 50);
        const relayOn = relayControlMode === 0 ? relayCmd === 1 : autoRelayOn;
        return {
          slotNumber: slot.slotNumber,
          tankName: slot.tankName,
          sensorType: slot.sensorType,
          capacityLiters: slot.capacityLiters,
          levelPercent: floatPct,
          currentLiters: Math.round((slot.capacityLiters * floatPct) / 100),
          metricLabel: `Switch: ${state}`,
          status: basePercent >= 78 ? 'Full' : basePercent <= 30 ? 'Low' : 'Normal',
          isSimulated: true,
          settings,
          relayControlMode,
          relayCmd,
          relayOn,
          relayModeRegAddress: setBase + 4,
          relayCmdRegAddress: liveBase + 6,
          relayStatusRegAddress: liveBase + 7,
          updatedAt: new Date().toISOString(),
        };
      }

      const currentLiters = Math.round((slot.capacityLiters * basePercent) / 100);
      const metricLabel =
        slot.sensorType === 'Ultrasonic'
          ? `Distance: ${Math.round((100 - basePercent) * 2.5)} cm`
          : `Pressure: ${(basePercent * 0.0045).toFixed(2)} bar`;
      const autoRelayOn = basePercent <= (settings.lowerLevel ?? 50);
      const relayOn = relayControlMode === 0 ? relayCmd === 1 : autoRelayOn;

      return {
        slotNumber: slot.slotNumber,
        tankName: slot.tankName,
        sensorType: slot.sensorType,
        capacityLiters: slot.capacityLiters,
        levelPercent: basePercent,
        currentLiters,
        metricLabel,
        status: basePercent >= 85 ? 'Full' : basePercent <= 25 ? 'Low' : 'Normal',
        isSimulated: true,
        settings,
        relayControlMode,
        relayCmd,
        relayOn,
        relayModeRegAddress: setBase + 4,
        relayCmdRegAddress: liveBase + 6,
        relayStatusRegAddress: liveBase + 7,
        updatedAt: new Date().toISOString(),
      };
    });

    return {
      device: {
        ...dev,
        connectionStatus: snap?.connectionStatus ?? dev.connectionStatus,
      },
      simulationMode: comm.simulationMode,
      connectionStatus: snap?.connectionStatus ?? dev.connectionStatus,
      connectedSlotCount: connectedSlots.length,
      totalSlots: 8,
      tanks,
      stateRevision: snap?.stateRevision ?? 1,
      sessionEpoch: snap?.sessionEpoch ?? null,
      lastSuccessAt: snap?.lastSuccessAtMs ? new Date(snap.lastSuccessAtMs).toISOString() : null,
      dataAgeMs: snap?.dataAgeMs ?? null,
      isStale: snap?.isStale ?? false,
      availability: snap?.availability ?? 'initializing',
      persistedRevision: snap?.persistedRevision ?? 1,
      persistencePending: snap?.persistencePending ?? false,
    };
  }

  async updateSlotSettings(
    user: AuthUser,
    id: string,
    slotNumber: number,
    dto: Partial<TankSensorSettings>,
  ) {
    if (!Number.isInteger(slotNumber) || slotNumber < 1 || slotNumber > 8) {
      throw new BadRequestException('slotNumber must be between 1 and 8');
    }
    const existing = await this.repo.findOne({ where: { id, deletedAt: IsNull() } });
    if (!existing) throw new NotFoundException('Device not found');

    const tower = await this.towerRepo.findOne({ where: { id: existing.towerId } });
    const soc = tower
      ? await this.socRepo.findOne({ where: { id: tower.societyId } })
      : null;
    if (soc) {
      ScopeHelper.assertSocietyAccess(user, soc.id, soc.organisationId, soc.distributorId);
    }

    const slots = this.normalizeSensorSlots(existing.sensorSlots);
    const target = slots.find((s) => s.slotNumber === slotNumber);
    if (!target) throw new NotFoundException('Slot not found');

    const comm = this.communicationService?.getStatusSummary?.();
    if (comm?.hardwareConnected && !comm?.simulationMode) {
      const setBase = 251 + (slotNumber - 1) * 10;
      const snap = this.communicationService?.getAuthoritativeSnapshot?.(existing);
      const curRegs = snap?.registers ?? existing.holdingRegisters ?? [];
      const curSettings = target.settings ?? this.defaultSlotSettings(target.sensorType);
      const proposedLower =
        dto.lowerLevel !== undefined ? Number(dto.lowerLevel) : (curRegs[setBase + 1] ?? curSettings.lowerLevel);
      const proposedUpper =
        dto.upperLevel !== undefined ? Number(dto.upperLevel) : (curRegs[setBase + 2] ?? curSettings.upperLevel);
      const proposedHeight =
        dto.tankHeightCm !== undefined ? Number(dto.tankHeightCm) : (curRegs[setBase] ?? curSettings.tankHeightCm);
      const proposedOffset =
        dto.sensorToTankHeightCm !== undefined
          ? Number(dto.sensorToTankHeightCm)
          : (curRegs[setBase + 3] ?? curSettings.sensorToTankHeightCm);

      if (
        Number.isFinite(proposedLower) &&
        Number.isFinite(proposedUpper) &&
        proposedUpper > 0 &&
        proposedLower >= proposedUpper
      ) {
        throw new BadRequestException(
          `Invalid threshold configuration: lowerLevel (${proposedLower}) must be less than upperLevel (${proposedUpper})`,
        );
      }
      if (
        Number.isFinite(proposedOffset) &&
        Number.isFinite(proposedHeight) &&
        proposedHeight > 0 &&
        proposedOffset >= proposedHeight
      ) {
        throw new BadRequestException(
          `Invalid tank geometry: sensorToTankHeightCm (${proposedOffset}) must be less than tankHeightCm (${proposedHeight})`,
        );
      }

      // Safe write order: geometry & limits first, then sensor type, then thresholds, then control mode
      const fieldOffsets: Array<[keyof TankSensorSettings, number]> = [
        ['tankHeightCm', 0],
        ['sensorMaxLimitCm', 6],
        ['sensorToTankHeightCm', 3],
        ['sensorTypeCode', 5],
        ['lowerLevel', 1],
        ['upperLevel', 2],
        ['relayControlMode', 4],
      ];

      // Pre-validate every proposed register change before dispatching any hardware write
      const pendingChanges: Array<{ key: keyof TankSensorSettings; address: number; value: number }> = [];
      for (const [key, offset] of fieldOffsets) {
        if (dto[key] !== undefined && dto[key] !== null) {
          const addr = setBase + offset;
          const validated = assertRegisterWriteSafety(addr, dto[key]);
          const curVal = curRegs[addr];
          if (curVal === validated && snap?.validity?.[addr] === 'observed') {
            continue;
          }
          pendingChanges.push({ key, address: addr, value: validated });
        }
      }

      const writeResults: any[] = [];
      let verifiedCount = 0;
      let failedCount = 0;
      for (const ch of pendingChanges) {
        const res = await this.updateRegisterValue(
          user,
          id,
          ch.address,
          ch.value,
        );
        if (res?.writeResult?.verified) verifiedCount += 1;
        else failedCount += 1;
        writeResults.push({
          field: ch.key,
          address: ch.address,
          writeResult: res?.writeResult,
        });
      }

      let reconciledRegisters: number[] | null = null;
      let batchStatus: 'VERIFIED_SUCCESS' | 'PARTIAL_SUCCESS' | 'FAILED' = 'VERIFIED_SUCCESS';
      if (failedCount > 0 && verifiedCount > 0) {
        batchStatus = 'PARTIAL_SUCCESS';
        try {
          reconciledRegisters = await this.communicationService.readRegisters(existing, setBase, 7, {
            purpose: 'manual_read',
            queueIfBusy: true,
          });
        } catch {
          reconciledRegisters = null;
        }
      } else if (failedCount > 0) {
        batchStatus = 'FAILED';
      }

      const refreshed = await this.repo.findOne({
        where: { id, deletedAt: IsNull() },
      });
      const refreshedSlots = this.normalizeSensorSlots(refreshed?.sensorSlots);
      const refreshedTarget =
        refreshedSlots.find((s) => s.slotNumber === slotNumber) ?? target;
      return { ...refreshedTarget, batchStatus, writeResults, reconciledRegisters };
    }

    const codeToType: Record<number, SensorType | null> = {
      0: null,
      1: 'Ultrasonic',
      2: 'Hydrostatic',
      3: 'Float',
    };
    if (dto.sensorTypeCode !== undefined && dto.sensorTypeCode in codeToType) {
      const mapped = codeToType[Number(dto.sensorTypeCode)];
      target.sensorType = mapped;
      target.connected = mapped !== null;
    }

    target.settings = this.normalizeSlotSettings(
      { ...(target.settings ?? this.defaultSlotSettings(target.sensorType)), ...dto },
      target.sensorType,
    );

    const prev = { ...existing };
    if (typeof this.repo.update === 'function') {
      await this.repo.update(existing.id, {
        sensorSlots: slots,
        updatedBy: user.username,
      });
    } else {
      existing.sensorSlots = slots;
      existing.updatedBy = user.username;
      await this.repo.save(existing);
    }
    const saved =
      (await this.repo.findOne({ where: { id: existing.id, deletedAt: IsNull() } })) ??
      ({ ...existing, sensorSlots: slots, updatedBy: user.username } as Device);

    await this.auditLogsService.log({
      userId: user.userId,
      userName: user.username,
      actionType: 'UPDATE',
      entityType: 'device_slot_settings',
      entityId: saved.id,
      distributorId: soc?.distributorId,
      organisationId: soc?.organisationId,
      societyId: soc?.id,
      previousValues: prev,
      updatedValues: { slotNumber, settings: target.settings },
    });

    return target;
  }

  async getRegistersDebug(user: AuthUser, id: string) {
    const dev = await this.findOne(user, id);
    const comm = this.communicationService.getStatusSummary();
    const slots = this.normalizeSensorSlots(dev.sensorSlots);
    const snap = this.communicationService?.getAuthoritativeSnapshot?.(dev);
    const rawRegs = Array.isArray(snap?.registers)
      ? snap.registers
      : Array.isArray(dev.holdingRegisters)
        ? dev.holdingRegisters
        : [];
    const regs = comm.simulationMode
      ? this.ensureRegisterBank(rawRegs, slots)
      : (() => {
          const out = new Array<number>(1000).fill(0);
          for (let i = 0; i < Math.min(rawRegs.length, 1000); i++) {
            const n = Number(rawRegs[i]);
            out[i] = Number.isFinite(n) ? Math.trunc(n) : 0;
          }
          return out;
        })();

    if (comm.simulationMode) {
      const simStored = this.simulatedRegistersByDevice.get(id);
      if (simStored) {
        for (let k = 0; k < Math.min(simStored.length, regs.length); k++) {
          regs[k] = simStored[k];
        }
      }
      const nowSec = Date.now() / 1000;
      const idSeed = id.split('').reduce((acc, ch) => acc + ch.charCodeAt(0), 0);

      for (const s of slots) {
        if (!s.connected) continue;
        const idx = s.slotNumber - 1;
        const liveBase = 151 + idx * 10;
        const phase = (idSeed % 37) * 0.3 + s.slotNumber * 0.95;
        const wave = Math.sin(nowSec / 6 + phase);
        const pct = Math.round(52 + wave * 38); // 14..90
        const tankHeight = s.settings?.tankHeightCm ?? 300;
        const levelCm = Math.round((tankHeight * pct) / 100);
        const distCm = Math.max(0, tankHeight - levelCm);
        const mA = Math.round(400 + (pct / 100) * 1600); // 4.00..20.00 mA * 100

        regs[liveBase + 0] = mA; // SENSOR{i}_VALUE1
        regs[liveBase + 1] = 0; // SENSOR{i}_FAULT
        regs[liveBase + 2] = 1; // SENSOR{i}_CONNECT
        regs[liveBase + 3] = distCm; // Distance{i}
        regs[liveBase + 4] = levelCm; // Water_level_CM_{i}
        regs[liveBase + 5] = pct; // Water_level_PCT_{i}
        const mode = s.settings?.relayControlMode ?? 0;
        regs[liveBase + 7] =
          mode === 0
            ? regs[liveBase + 6] !== 0
              ? 1
              : 0
            : pct <= (s.settings?.lowerLevel ?? 50)
              ? 1
              : 0; // RELAY_ON_OFF_STATUS_{i}

        if (s.slotNumber <= 4) {
          regs[100 + s.slotNumber] = mA; // SENSOR_mA_VALUE1..4
          regs[35 + s.slotNumber] = Math.round((pct / 100) * 4095); // AIN1..4
          regs[31 + s.slotNumber] = regs[liveBase + 7]; // RL_1..4
        }
      }
    }

    return {
      device: dev,
      simulationMode: comm.simulationMode,
      connectionStatus: snap?.connectionStatus ?? dev.connectionStatus,
      totalRegisters: 1000,
      registers: regs,
      desiredRegisters: snap?.desiredRegisters ?? dev.desiredRegisters ?? {},
      registerValidity: snap?.validity ?? null,
      validity: snap?.validity,
      stateRevision: snap?.stateRevision ?? 1,
      sessionEpoch: snap?.sessionEpoch ?? null,
      lastSuccessAt: snap?.lastSuccessAtMs ? new Date(snap.lastSuccessAtMs).toISOString() : null,
      dataAgeMs: snap?.dataAgeMs ?? null,
      isStale: snap?.isStale ?? false,
      availability: snap?.availability ?? 'initializing',
      persistedRevision: snap?.persistedRevision ?? 1,
      persistencePending: snap?.persistencePending ?? false,
      customRegisterBank: Array.isArray(dev.customRegisterBank)
        ? dev.customRegisterBank
        : [],
      updatedAt: new Date().toISOString(),
    };
  }

  async updateCustomRegisterBank(
    user: AuthUser,
    id: string,
    rawBank: unknown,
  ) {
    if (!Array.isArray(rawBank)) {
      throw new BadRequestException('customRegisterBank must be an array');
    }
    const existing = await this.repo.findOne({ where: { id, deletedAt: IsNull() } });
    if (!existing) throw new NotFoundException('Device not found');

    const tower = await this.towerRepo.findOne({ where: { id: existing.towerId } });
    const soc = tower
      ? await this.socRepo.findOne({ where: { id: tower.societyId } })
      : null;
    if (soc) {
      ScopeHelper.assertSocietyAccess(user, soc.id, soc.organisationId, soc.distributorId);
    }

    const byAddr = new Map<number, CustomRegisterDef>();
    for (const item of rawBank) {
      if (!item || typeof item !== 'object') continue;
      const rec = item as Record<string, unknown>;
      const addr = Number(rec.address);
      const name = String(rec.name ?? '').trim();
      if (!Number.isInteger(addr) || addr < 0 || addr >= 1000 || !name) {
        continue;
      }
      const access = rec.access === 'ro' ? 'ro' : 'rw';
      if (access === 'rw') {
        if (isHardBlockedRegister(addr)) {
          throw new ForbiddenException(
            `Custom register ${addr} cannot be marked writable ('rw'); register is unverified or read-only`,
          );
        }
        if (!isVerifiedWritableRegister(addr) && !ScopeHelper.isSuperAdmin(user)) {
          throw new ForbiddenException(
            `Custom register ${addr} cannot be marked writable ('rw'); SUPER_ADMIN role required`,
          );
        }
      }
      const dataType = rec.dataType === 'int16' ? 'int16' : 'uint16';
      byAddr.set(addr, {
        address: addr,
        name,
        group: String(rec.group ?? 'Custom').trim() || 'Custom',
        unit: rec.unit ? String(rec.unit).trim() : undefined,
        access,
        dataType,
        note: rec.note ? String(rec.note).trim() : undefined,
      });
    }

    const prev = existing.customRegisterBank ?? [];
    const normalized = Array.from(byAddr.values()).sort(
      (a, b) => a.address - b.address,
    );
    if (typeof this.repo.update === 'function') {
      await this.repo.update(existing.id, {
        customRegisterBank: normalized,
        updatedBy: user.username,
      });
    } else {
      existing.customRegisterBank = normalized;
      existing.updatedBy = user.username;
      await this.repo.save(existing);
    }
    const updatedDev =
      (await this.repo.findOne({ where: { id: existing.id, deletedAt: IsNull() } })) ??
      ({ ...existing, customRegisterBank: normalized } as Device);
    this.communicationService?.onDeviceUpserted?.(updatedDev);

    await this.auditLogsService.log({
      userId: user.userId,
      userName: user.username,
      actionType: 'UPDATE',
      entityType: 'device_register_bank',
      entityId: existing.id,
      distributorId: soc?.distributorId,
      organisationId: soc?.organisationId,
      societyId: soc?.id,
      previousValues: prev,
      updatedValues: normalized,
    });

    return {
      deviceId: existing.id,
      macAddress: existing.macAddress,
      customRegisterBank: normalized,
    };
  }

  async readRegistersLive(
    user: AuthUser,
    id: string,
    startAddress = 150,
    count = 79,
  ) {
    const dev = await this.findOne(user, id);
    const qty = Math.min(125, Math.max(1, Math.trunc(count)));
    const start = Math.min(999, Math.max(0, Math.trunc(startAddress)));
    const regs = await this.communicationService.readRegisters(dev, start, qty);
    return {
      deviceId: dev.id,
      startAddress: start,
      count: regs.length,
      registers: regs,
      updatedAt: new Date().toISOString(),
    };
  }

  async getRangePollingStatus(user: AuthUser, id: string) {
    const dev = await this.findOne(user, id);
    return this.communicationService.getRangePollingStatus(dev.id);
  }

  async startRangePolling(
    user: AuthUser,
    id: string,
    startAddress = 0,
    count = 100,
    intervalMs = 2000,
  ) {
    const dev = await this.findOne(user, id);
    return this.communicationService.startRangePolling(
      dev,
      startAddress,
      count,
      intervalMs,
    );
  }

  async stopRangePolling(user: AuthUser, id: string) {
    const dev = await this.findOne(user, id);
    return this.communicationService.stopRangePolling(dev);
  }

  async updateRegisterValue(
    user: AuthUser,
    id: string,
    address: number,
    rawValue: unknown,
    opts?: { idempotencyKey?: string; expectedStateRevision?: number },
  ) {
    const existing = await this.repo.findOne({ where: { id, deletedAt: IsNull() } });
    if (!existing) throw new NotFoundException('Device not found');

    const customEntry = Array.isArray(existing.customRegisterBank)
      ? existing.customRegisterBank.find((c) => c.address === address)
      : undefined;

    const intVal = assertRegisterWriteSafety(
      address,
      rawValue,
      customEntry?.access,
      customEntry?.dataType,
    );
    const isSystemComm =
      (address >= 336 && address <= 352) ||
      (address >= 375 && address <= 377) ||
      address === 401 ||
      address === 402 ||
      (customEntry?.access === 'rw' && !isVerifiedWritableRegister(address));
    if (isSystemComm && !ScopeHelper.isSuperAdmin(user)) {
      throw new ForbiddenException(
        `Register ${address} requires SUPER_ADMIN role`,
      );
    }

    const tower = await this.towerRepo.findOne({ where: { id: existing.towerId } });
    const soc = tower
      ? await this.socRepo.findOne({ where: { id: tower.societyId } })
      : null;
    if (soc) {
      ScopeHelper.assertSocietyAccess(user, soc.id, soc.organisationId, soc.distributorId);
    }

    const hwConnected = Boolean(this.communicationService?.isHardwareConnected?.());
    const simMode = Boolean(this.communicationService?.getStatusSummary?.()?.simulationMode);

    if (!hwConnected && !simMode && isActuatorOrModeRegister(address)) {
      throw new BadRequestException(
        'Controller is offline / MQTT disconnected; hardware actuator command rejected',
      );
    }

    const slots = this.normalizeSensorSlots(existing.sensorSlots);
    const snap = this.communicationService?.getAuthoritativeSnapshot?.(existing);
    const regs = this.ensureRegisterBank(snap?.registers ?? existing.holdingRegisters, slots);
    const prevVal = regs[address];
    const localPatches: Record<number, number> = { [address]: intVal };

    // Sync Settings Sensor 1..8 (251..327) back into sensorSlots if edited directly
    for (let i = 0; i < 8; i++) {
      const setBase = 251 + i * 10;
      if (address >= setBase && address <= setBase + 6) {
        const s = slots[i];
        const st = s.settings ?? this.defaultSlotSettings(s.sensorType);
        const offset = address - setBase;
        if (offset === 0) st.tankHeightCm = intVal;
        if (offset === 1) st.lowerLevel = intVal;
        if (offset === 2) st.upperLevel = intVal;
        if (offset === 3) st.sensorToTankHeightCm = intVal;
        if (offset === 4) {
          st.relayControlMode = intVal;
          // Only simulate feedback registers in explicit simulation mode (never fabricate real hardware state)
          if (simMode && !hwConnected && intVal === 0) {
            const liveBase = 151 + i * 10;
            const cmdVal = regs[liveBase + 6] !== 0 ? 1 : 0;
            localPatches[liveBase + 7] = cmdVal;
            if (s.slotNumber <= 4) {
              localPatches[31 + s.slotNumber] = cmdVal;
            }
          }
        }
        if (offset === 5) {
          st.sensorTypeCode = intVal;
          const codeToType: Record<number, SensorType | null> = {
            0: null,
            1: 'Ultrasonic',
            2: 'Hydrostatic',
            3: 'Float',
          };
          if (intVal in codeToType) {
            s.sensorType = codeToType[intVal];
            s.connected = s.sensorType !== null;
          }
        }
        if (offset === 6) st.sensorMaxLimitCm = intVal;
        s.settings = st;
      }

      // Only simulate RELAY_ON_OFF_STATUS / RL_* in explicit simulation mode
      if (simMode) {
        const liveBase = 151 + i * 10;
        if (address === liveBase + 6) {
          const s = slots[i];
          const mode = s.settings?.relayControlMode ?? 0;
          if (mode === 0) {
            const statusVal = intVal !== 0 ? 1 : 0;
            localPatches[liveBase + 7] = statusVal;
            if (s.slotNumber <= 4) {
              localPatches[31 + s.slotNumber] = statusVal;
            }
          }
        }
      }
    }

    let hwWriteStatus = 'saved_local_config';
    let writeResult: any = null;
    let persistenceStatus: 'persisted' | 'error' | 'not_applicable' = 'not_applicable';
    let persistenceError: string | null = null;
    if (simMode) {
      // Simulation mode NEVER transmits hardware commands even if MQTT is connected,
      // and NEVER overwrites DeviceStateStore / SQLite observed hardware state.
      hwWriteStatus = 'simulated';
      const simBank = this.simulatedRegistersByDevice.get(existing.id) ?? [...regs];
      for (const [k, v] of Object.entries(localPatches)) {
        const addr = Number(k);
        if (addr >= 0 && addr < simBank.length) simBank[addr] = v;
      }
      this.simulatedRegistersByDevice.set(existing.id, simBank);
    } else if (hwConnected) {
      const res = await this.communicationService.writeRegister(
        existing,
        address,
        intVal,
        true,
        {
          userId: user.userId,
          username: user.username,
          previousConfirmedValue: prevVal,
          idempotencyKey: opts?.idempotencyKey ?? null,
          expectedStateRevision: opts?.expectedStateRevision ?? null,
          authorizeBeforeDispatch: () =>
            revalidateDbAuthorization({
              dataSource: this.dataSource,
              user,
              deviceId: existing.id,
              expectedTowerId: existing.towerId,
              registerAddress: address,
              requireSuperAdmin: isSystemComm,
            }),
        },
      );
      writeResult = res;
      hwWriteStatus = res.status;
      if (res.verified) {
        try {
          if (typeof this.repo.update === 'function') {
            await this.repo.update(existing.id, {
              sensorSlots: slots,
              updatedBy: user.username,
            });
          }
          await this.communicationService.flushDeviceState?.(existing.id);
          persistenceStatus = 'persisted';
          if (res.commandId) {
            this.communicationService.writeCommands?.markPersistenceResult(res.commandId, 'persisted');
          }
        } catch (dbErr: any) {
          persistenceStatus = 'error';
          persistenceError = dbErr?.message || 'SQLite persistence failed';
          if (res.commandId) {
            this.communicationService.writeCommands?.markPersistenceResult(
              res.commandId,
              'failed',
              persistenceError,
            );
          }
        }
      } else {
        await this.communicationService.flushDeviceState?.(existing.id);
      }
    } else {
      this.communicationService?.applyLocalRegisterPatch?.(existing, localPatches);
      if (typeof this.repo.update === 'function') {
        await this.repo.update(existing.id, {
          sensorSlots: slots,
          updatedBy: user.username,
        });
      }
      await this.communicationService?.flushDeviceState?.(existing.id);
      persistenceStatus = 'persisted';
    }

    await this.auditLogsService.log({
      userId: user.userId,
      userName: user.username,
      actionType: 'UPDATE',
      entityType: 'device_register',
      entityId: existing.id,
      distributorId: soc?.distributorId,
      organisationId: soc?.organisationId,
      societyId: soc?.id,
      previousValues: { address, value: prevVal },
      updatedValues: { address, value: intVal, hwWriteStatus, persistenceStatus },
    });

    return { address, value: intVal, hwWriteStatus, persistenceStatus, persistenceError, writeResult };
  }

  async getDeviceCommands(user: AuthUser, id: string) {
    const dev = await this.findOne(user, id);
    return this.communicationService?.getDeviceWriteCommands?.(dev.id) ?? [];
  }

  async getDeviceCommand(user: AuthUser, id: string, commandId: string) {
    const dev = await this.findOne(user, id);
    const cmd = this.communicationService?.getWriteCommand?.(commandId);
    if (!cmd || cmd.deviceId !== dev.id) {
      throw new NotFoundException('Write command not found for this device');
    }
    return cmd;
  }

  async remove(user: AuthUser, id: string) {
    const existing = await this.repo.findOne({ where: { id, deletedAt: IsNull() } });
    if (!existing) throw new NotFoundException('Device not found');

    const tower = await this.towerRepo.findOne({ where: { id: existing.towerId } });
    const soc = tower
      ? await this.socRepo.findOne({ where: { id: tower.societyId } })
      : null;
    if (soc) {
      ScopeHelper.assertSocietyAccess(user, soc.id, soc.organisationId, soc.distributorId);
    }

    const prev = { ...existing };
    const deletedAt = new Date();
    if (typeof this.repo.update === 'function') {
      await this.repo.update(existing.id, {
        deletedAt,
        isEnabled: false,
        updatedBy: user.username,
      });
    } else {
      existing.deletedAt = deletedAt;
      existing.isEnabled = false;
      existing.updatedBy = user.username;
      await this.repo.save(existing);
    }
    this.communicationService?.onDeviceRemoved?.(existing.id);
    await RealtimeInvalidationBus.invalidateDevice(existing.id);

    await this.auditLogsService.log({
      userId: user.userId,
      userName: user.username,
      actionType: 'DELETE',
      entityType: 'device',
      entityId: existing.id,
      distributorId: soc?.distributorId,
      organisationId: soc?.organisationId,
      societyId: soc?.id,
      previousValues: prev,
    });

    return { deleted: true, id: existing.id };
  }

  // ---------------------------------------------------------------------------
  // Resident water levels. Residents get only resident-facing tank fields for the
  // tanks of their own tower (tower-wide equipment plus equipment of their own flat).
  // No MAC address, controller/topic ID, slave address, register or device ID leaves
  // this method; the only key is an opaque hash used to keep list order stable.
  // ---------------------------------------------------------------------------

  /** Level thresholds already used by the admin tank dashboard (getTanksDashboard). */
  static readonly RESIDENT_FULL_PERCENT = 85;
  static readonly RESIDENT_LOW_PERCENT = 25;

  async getResidentTanks(user: AuthUser) {
    const a = user?.activeAssignment;
    if (!a || a.role !== RoleName.VIEWER) {
      throw new ForbiddenException('This view is only for residents');
    }
    if (!a.societyId || !a.towerId || !a.flatId) {
      throw new ForbiddenException('Residential workspace has no complete property scope');
    }
    const tower = await this.towerRepo.findOne({
      where: { id: a.towerId, societyId: a.societyId, deletedAt: IsNull() },
    });
    const society = tower
      ? await this.socRepo.findOne({ where: { id: a.societyId, deletedAt: IsNull() } })
      : null;
    if (!tower || !society) throw new ForbiddenException('Residential property scope not found');

    const devices = await this.repo
      .createQueryBuilder('dev')
      .where('dev.towerId = :towerId', { towerId: tower.id })
      .andWhere('dev.deletedAt IS NULL')
      .andWhere('dev.isEnabled = :enabled', { enabled: true })
      .andWhere('(dev.flatId IS NULL OR dev.flatId = :flatId)', { flatId: a.flatId })
      .orderBy('dev.createdAt', 'ASC')
      .getMany();

    const tanks: ResidentTankView[] = [];
    for (const dev of devices) {
      let dash: any;
      try {
        dash = await this.getTanksDashboard(user, dev.id);
      } catch {
        continue;
      }
      for (const tank of dash?.tanks ?? []) {
        tanks.push(DevicesService.toResidentTank(dev, tank, dash));
      }
    }
    return {
      societyName: society.name,
      towerName: tower.name,
      generatedAt: new Date().toISOString(),
      thresholds: {
        fullPercent: DevicesService.RESIDENT_FULL_PERCENT,
        lowPercent: DevicesService.RESIDENT_LOW_PERCENT,
      },
      tanks,
    };
  }

  static toResidentTank(dev: { id: string; locationLabel?: string | null }, tank: any, dash: any): ResidentTankView {
    const simulated = tank?.isSimulated === true;
    const rawLevel = Number(tank?.levelPercent);
    const level = !simulated && tank?.levelPercent !== null && tank?.levelPercent !== undefined && Number.isFinite(rawLevel)
      ? Math.max(0, Math.min(100, Math.round(rawLevel)))
      : null;
    const capacity = Number(tank?.capacityLiters) > 0 ? Math.round(Number(tank.capacityLiters)) : null;
    const connected = String(dash?.connectionStatus ?? '').toLowerCase() === 'connected';
    const fresh = tank?.isOnline === true && tank?.isStale !== true;
    const lastUpdated = simulated ? null : (tank?.updatedAt ?? dash?.lastSuccessAt ?? null);

    let status: ResidentTankView['status'];
    if (simulated) status = 'Unavailable';
    else if (level === null) status = connected ? 'No data' : 'Offline';
    else if (!fresh) status = connected ? 'Stale' : 'Offline';
    else if (level <= 0) status = 'Empty';
    else if (level >= DevicesService.RESIDENT_FULL_PERCENT) status = 'Full';
    else if (level <= DevicesService.RESIDENT_LOW_PERCENT) status = 'Low';
    else status = 'Normal';

    return {
      key: crypto.createHash('sha256').update(`${dev.id}:${tank?.slotNumber}`).digest('hex').slice(0, 16),
      name: String(tank?.tankName || 'Water tank'),
      location: dev.locationLabel ? String(dev.locationLabel) : null,
      capacityLiters: capacity,
      levelPercent: level,
      availableLiters: level !== null && capacity !== null ? Math.round((capacity * level) / 100) : null,
      status,
      isStale: !simulated && level !== null && !fresh,
      lastUpdated,
    };
  }

}

export type ResidentTankView = {
  key: string;
  name: string;
  location: string | null;
  capacityLiters: number | null;
  levelPercent: number | null;
  availableLiters: number | null;
  status: 'Normal' | 'Low' | 'Full' | 'Empty' | 'Stale' | 'Offline' | 'No data' | 'Unavailable';
  isStale: boolean;
  lastUpdated: string | null;
};
