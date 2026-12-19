import { omitFields } from '../common/helpers/body-fields.helper';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, Repository } from 'typeorm';
import { Flat } from './entities/flat.entity';
import { Tower } from '../towers/entities/tower.entity';
import { Society } from '../societies/entities/society.entity';
import { Device } from '../devices/entities/device.entity';
import { UserRoleAssignment } from '../users/entities/user-role-assignment.entity';
import { AuthUser } from '../common/decorators/current-user.decorator';
import { ScopeHelper } from '../common/helpers/scope.helper';
import { AuditLogsService } from '../audit-logs/audit-logs.service';
import { RoleName } from '../common/enums/role.enum';
import { ResidentMembership } from '../residential/entities/resident-membership.entity';
import { User } from '../users/entities/user.entity';
import { toSafeMembership } from '../residential/membership-response';

@Injectable()
export class FlatsService {
  constructor(
    @InjectRepository(Flat)
    private readonly repo: Repository<Flat>,
    @InjectRepository(Tower)
    private readonly towerRepo: Repository<Tower>,
    @InjectRepository(Society)
    private readonly socRepo: Repository<Society>,
    @InjectRepository(Device)
    private readonly deviceRepo: Repository<Device>,
    @InjectRepository(UserRoleAssignment)
    private readonly assignRepo: Repository<UserRoleAssignment>,
    @InjectRepository(ResidentMembership)
    private readonly membershipRepo: Repository<ResidentMembership>,
    @InjectRepository(User)
    private readonly userRepo: Repository<User>,
    private readonly auditLogsService: AuditLogsService,
  ) {}

  private async assertTowerAccess(user: AuthUser, towerId: string) {
    const tower = await this.towerRepo.findOne({
      where: { id: towerId, deletedAt: IsNull() },
    });
    if (!tower) throw new NotFoundException('Tower not found');
    const soc = await this.socRepo.findOne({
      where: { id: tower.societyId, deletedAt: IsNull() },
    });
    if (!soc) throw new NotFoundException('Parent society not found');
    ScopeHelper.assertSocietyAccess(user, soc.id, soc.organisationId, soc.distributorId, soc.builderId);
    return { tower, soc };
  }

  async findAll(
    user: AuthUser,
    towerId?: string,
    floorNumber?: number,
    search?: string,
  ) {
    if (!towerId) {
      throw new BadRequestException('towerId is required');
    }
    await this.assertTowerAccess(user, towerId);

    const qb = this.repo
      .createQueryBuilder('f')
      .where('f.towerId = :towerId', { towerId })
      .andWhere('f.deletedAt IS NULL')
      .orderBy('f.floorNumber', 'DESC')
      .addOrderBy('f.flatNumber', 'ASC');

    if (floorNumber !== undefined && !Number.isNaN(floorNumber)) {
      qb.andWhere('f.floorNumber = :floorNumber', { floorNumber });
    }
    if (search) {
      qb.andWhere('LOWER(f.flatNumber) LIKE LOWER(:q)', { q: `%${search}%` });
    }

    const list = await qb.getMany();
    const results = [];
    for (const f of list) {
      const devicesCount = await this.deviceRepo.count({
        where: { flatId: f.id, deletedAt: IsNull() },
      });
      // Same approved + verified definition as before; also expose stored relationship types (no personal data).
      const approved = await this.membershipRepo.find({
        where: { flatId: f.id, status: 'Approved', emailVerified: true, deletedAt: IsNull() },
        select: { id: true, residentType: true },
      });
      const residentsCount = approved.length;
      const residentTypes = [...new Set(approved.map((m) => m.residentType).filter((t) => !!t))];
      results.push({
        ...f,
        devicesCount,
        residentsCount,
        residentTypes,
      });
    }
    return results;
  }

  async findOne(user: AuthUser, id: string) {
    const flat = await this.repo.findOne({ where: { id, deletedAt: IsNull() } });
    if (!flat) throw new NotFoundException('Flat not found');
    const { tower, soc } = await this.assertTowerAccess(user, flat.towerId);
    const residents = await this.membershipRepo.find({ where: { flatId: flat.id, status: 'Approved', emailVerified: true, deletedAt: IsNull() } });
    const users = residents.length === 0
      ? []
      : await this.userRepo.find({ where: residents.map((resident) => ({ id: resident.userId, deletedAt: IsNull() })) });
    const userById = new Map(users.map((user) => [user.id, user]));
    const devices = await this.deviceRepo.find({ where: { flatId: flat.id, deletedAt: IsNull() } });
    return {
      ...flat,
      towerName: tower.name,
      societyId: soc.id,
      societyName: soc.name,
      residents: residents.map((resident) => ({
        ...toSafeMembership(resident),
        fullName: userById.get(resident.userId)?.fullName ?? '-',
        email: userById.get(resident.userId)?.email ?? '-',
        contactNumber: userById.get(resident.userId)?.contactNumber ?? '-',
      })),
      devices,
      residentsCount: residents.length,
      devicesCount: devices.length,
    };
  }

  async create(user: AuthUser, dto: Partial<Flat>) {
    if (!dto.towerId || !dto.flatNumber) {
      throw new BadRequestException('towerId and flatNumber are required');
    }
    await this.assertTowerAccess(user, dto.towerId);

    const dup = await this.repo.findOne({
      where: {
        towerId: dto.towerId,
        flatNumber: dto.flatNumber.trim(),
        deletedAt: IsNull(),
      },
    });
    if (dup) {
      throw new ConflictException(
        `Flat "${dto.flatNumber}" already exists in this tower`,
      );
    }

    const entity = this.repo.create({
      ...omitFields(dto),
      flatNumber: dto.flatNumber.trim(),
      floorNumber: dto.floorNumber ?? 1,
      flatType: dto.flatType ?? 'Residential',
      occupancyStatus: dto.occupancyStatus ?? 'Vacant',
      createdBy: user.username,
      updatedBy: user.username,
    });
    const saved = await this.repo.save(entity);

    await this.auditLogsService.log({
      userId: user.userId,
      userName: user.username,
      actionType: 'CREATE',
      entityType: 'flat',
      entityId: saved.id,
      updatedValues: saved,
    });

    return saved;
  }

  async bulkGenerate(
    user: AuthUser,
    dto: { towerId: string; floors: number; flatsPerFloor: number },
  ) {
    if (!dto.towerId || !dto.floors || !dto.flatsPerFloor) {
      throw new BadRequestException(
        'towerId, floors, and flatsPerFloor are required',
      );
    }
    await this.assertTowerAccess(user, dto.towerId);

    let createdCount = 0;
    for (let floor = 1; floor <= dto.floors; floor++) {
      for (let unit = 1; unit <= dto.flatsPerFloor; unit++) {
        const flatNumber = `${floor}${unit.toString().padStart(2, '0')}`;
        const existing = await this.repo.findOne({
          where: { towerId: dto.towerId, flatNumber, deletedAt: IsNull() },
        });
        if (!existing) {
          await this.repo.save(
            this.repo.create({
              towerId: dto.towerId,
              floorNumber: floor,
              flatNumber,
              flatType: 'Residential',
              occupancyStatus: 'Vacant',
              createdBy: user.username,
              updatedBy: user.username,
            }),
          );
          createdCount++;
        }
      }
    }

    return { createdCount, message: `Generated ${createdCount} flats` };
  }

  async update(user: AuthUser, id: string, dto: Partial<Flat>) {
    const flat = await this.repo.findOne({ where: { id, deletedAt: IsNull() } });
    if (!flat) throw new NotFoundException('Flat not found');
    await this.assertTowerAccess(user, flat.towerId);

    Object.assign(flat, omitFields(dto), { updatedBy: user.username });
    const saved = await this.repo.save(flat);

    await this.auditLogsService.log({
      userId: user.userId,
      userName: user.username,
      actionType: 'UPDATE',
      entityType: 'flat',
      entityId: saved.id,
      updatedValues: saved,
    });

    return saved;
  }

  async remove(user: AuthUser, id: string) {
    const flat = await this.repo.findOne({ where: { id, deletedAt: IsNull() } });
    if (!flat) throw new NotFoundException('Flat not found');
    await this.assertTowerAccess(user, flat.towerId);

    const devicesCount = await this.deviceRepo.count({
      where: { flatId: id, deletedAt: IsNull() },
    });
    const residentsCount = await this.assignRepo.count({
      where: { flatId: id, role: RoleName.VIEWER, deletedAt: IsNull() },
    });
    if (devicesCount > 0 || residentsCount > 0) {
      throw new ConflictException(
        `Cannot delete flat "${flat.flatNumber}": it has ${residentsCount} resident(s) and ${devicesCount} device(s) assigned.`,
      );
    }

    flat.deletedAt = new Date();
    flat.isEnabled = false;
    flat.updatedBy = user.username;
    await this.repo.save(flat);
    return { deleted: true, id };
  }
}
