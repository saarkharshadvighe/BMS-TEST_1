import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import * as bcrypt from 'bcryptjs';
import { Distributor } from '../distributors/entities/distributor.entity';
import { Organisation } from '../organisations/entities/organisation.entity';
import { Society } from '../societies/entities/society.entity';
import { Tower } from '../towers/entities/tower.entity';
import { Device } from '../devices/entities/device.entity';
import { User } from '../users/entities/user.entity';
import { Role } from '../users/entities/role.entity';
import { UserRoleAssignment } from '../users/entities/user-role-assignment.entity';
import { RoleName } from '../common/enums/role.enum';

@Injectable()
export class SeedService implements OnApplicationBootstrap {
  private readonly logger = new Logger(SeedService.name);

  constructor(
    @InjectRepository(Distributor) private readonly distRepo: Repository<Distributor>,
    @InjectRepository(Organisation) private readonly orgRepo: Repository<Organisation>,
    @InjectRepository(Society) private readonly socRepo: Repository<Society>,
    @InjectRepository(Tower) private readonly towerRepo: Repository<Tower>,
    @InjectRepository(Device) private readonly deviceRepo: Repository<Device>,
    @InjectRepository(User) private readonly userRepo: Repository<User>,
    @InjectRepository(Role) private readonly roleRepo: Repository<Role>,
    @InjectRepository(UserRoleAssignment)
    private readonly assignmentRepo: Repository<UserRoleAssignment>,
  ) { }

  async onApplicationBootstrap() {
    for (const roleName of Object.values(RoleName)) {
      const exists = await this.roleRepo.findOne({ where: { name: roleName } });
      if (!exists) {
        await this.roleRepo.save(
          this.roleRepo.create({
            name: roleName,
            description: `SAARK BMS ${roleName.replace('_', ' ')} role`,
          }),
        );
      }
    }

    const userCount = await this.userRepo.count();
    // The first Super Admin's password comes from the environment, never from source.
    const bootstrapPassword = process.env.DEV_SUPERADMIN_PASSWORD;
    if (userCount === 0 && !bootstrapPassword) {
      this.logger.warn(
        'No users exist and DEV_SUPERADMIN_PASSWORD is not set; no Super Admin was created. See DEVELOPER_SETUP.md (npm run db:init).',
      );
    }
    if (userCount === 0 && bootstrapPassword) {
      const passwordHash = await bcrypt.hash(bootstrapPassword, 10);
      const superAdmin = await this.userRepo.save(
        this.userRepo.create({
          fullName: 'SAARK Super Admin',
          email: 'superadmin@saark.in',
          username: 'superadmin',
          contactNumber: '+91-9000000000',
          passwordHash,
          isEnabled: true,
          createdBy: 'system',
          updatedBy: 'system',
        }),
      );
      await this.assignmentRepo.save(
        this.assignmentRepo.create({
          userId: superAdmin.id,
          role: RoleName.SUPER_ADMIN,
          createdBy: 'system',
          updatedBy: 'system',
        }),
      );
    }

    const distCount = await this.distRepo.count();
    if (distCount === 0) {
      const saark = await this.distRepo.save(
        this.distRepo.create({
          name: 'Saark Exploration Private Limited',
          ownerName: 'SAARK Administration',
          address: 'SAARK Tech Park',
          city: 'Pune',
          state: 'Maharashtra',
          pincode: '411001',
          isEnabled: true,
          organisationsLimit: 25,
          primaryColor: '#0F172A',
          secondaryColor: '#0D9488',
          theme: 'saark-navy',
          website: 'https://saark.in',
          contactAdmin: '+91-9000000001',
          contactSupport: '+91-9000000002',
          contactEmail: 'support@saark.in',
          createdBy: 'system',
          updatedBy: 'system',
        }),
      );

      const org = await this.orgRepo.save(
        this.orgRepo.create({
          distributorId: saark.id,
          name: 'ABC Organisation',
          address: '100 Business Bay, Pune',
          pincode: '411002',
          contact: '+91-9888888888',
          deviceLimit: 100,
          isEnabled: true,
          isPaid: true,
          createdBy: 'system',
          updatedBy: 'system',
        }),
      );

      const soc = await this.socRepo.save(
        this.socRepo.create({
          distributorId: saark.id,
          organisationId: org.id,
          name: 'Green Valley Society',
          address: 'Baner Road',
          city: 'Pune',
          postalCode: '411045',
          contactNumber: '+91-9777777777',
          email: 'admin@greenvalley.in',
          headName: 'Rajesh Sharma',
          isEnabled: true,
          createdBy: 'system',
          updatedBy: 'system',
        }),
      );

      const towerA = await this.towerRepo.save(
        this.towerRepo.create({
          societyId: soc.id,
          name: 'Tower A',
          code: 'TWR-A',
          floors: 12,
          flats: 48,
          description: 'Primary Residential Wing',
          isEnabled: true,
          createdBy: 'system',
          updatedBy: 'system',
        }),
      );

      await this.deviceRepo.save(
        this.deviceRepo.create({
          towerId: towerA.id,
          name: 'Water Level Sensor',
          deviceType: 'Ultrasonic Level Sensor',
          macAddress: 'MC-001',
          slaveAddress: 'SLV-01',
          fetchingInterval: 30,
          fetchingIntervalUnit: 'seconds',
          dataAddress: '40001',
          registerCount: 2,
          description: 'Overhead tank water level monitor',
          configStatus: 'Configured',
          connectionStatus: 'Not Connected',
          sensorSlots: [
            { slotNumber: 1, connected: true, sensorType: 'Ultrasonic', tankName: 'Overhead Tank 1', capacityLiters: 10000 },
            { slotNumber: 2, connected: false, sensorType: null, tankName: 'Tank 2', capacityLiters: 10000 },
            { slotNumber: 3, connected: false, sensorType: null, tankName: 'Tank 3', capacityLiters: 10000 },
            { slotNumber: 4, connected: false, sensorType: null, tankName: 'Tank 4', capacityLiters: 10000 },
            { slotNumber: 5, connected: false, sensorType: null, tankName: 'Tank 5', capacityLiters: 10000 },
            { slotNumber: 6, connected: false, sensorType: null, tankName: 'Tank 6', capacityLiters: 10000 },
            { slotNumber: 7, connected: false, sensorType: null, tankName: 'Tank 7', capacityLiters: 10000 },
            { slotNumber: 8, connected: false, sensorType: null, tankName: 'Tank 8', capacityLiters: 10000 },
          ],
          isEnabled: true,
          createdBy: 'system',
          updatedBy: 'system',
        }),
      );
    }
  }
}
