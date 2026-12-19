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
  ) {}

  /**
   * First Super Admin for an EMPTY database only. The password is never in
   * source: it comes from DEV_SUPERADMIN_PASSWORD (see .env.example). Without
   * it, seeding is refused with a clear message and no account is created.
   */
  private async seedSuperAdmin() {
    const password = process.env.DEV_SUPERADMIN_PASSWORD;
    if (!password || password.length < 12) {
      this.logger.error(
        'Refusing to seed the first Super Admin: set DEV_SUPERADMIN_PASSWORD (at least 12 characters) ' +
          'in backend/.env (see .env.example), or create one with `npm run db:init`. No account was created.',
      );
      return;
    }
    const email = process.env.DEV_SUPERADMIN_EMAIL?.trim().toLowerCase() || 'superadmin@saark.in';
    const username = process.env.DEV_SUPERADMIN_USERNAME?.trim() || 'superadmin';
    const passwordHash = await bcrypt.hash(password, 10);
    const superAdmin = await this.userRepo.save(
      this.userRepo.create({
        fullName: process.env.DEV_SUPERADMIN_NAME?.trim() || 'SAARK Super Admin',
        email,
        username,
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
    this.logger.log('Seeded the first Super Admin from DEV_SUPERADMIN_* environment variables.');
  }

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
    if (userCount === 0) {
      await this.seedSuperAdmin();
    }

    // Standalone demo-data scripts remain opt-in. Never populate a real network at startup.
    if (process.env.NODE_ENV !== 'development' || process.env.ENABLE_DEMO_FIXTURES !== 'true') return;
    const distCount = await this.distRepo.count();
    if (distCount === 0) {
      const demoDistributor = await this.distRepo.save(
        this.distRepo.create({
          name: 'Sample Facilities Demo',
          ownerName: 'Demo Administrator',
          address: 'Demo Tech Park',
          city: 'Pune',
          state: 'Maharashtra',
          pincode: '411001',
          isEnabled: true,
          organisationsLimit: 25,
          primaryColor: '#0F172A',
          secondaryColor: '#0D9488',
          theme: 'demo-navy',
          website: 'https://demo.invalid',
          contactAdmin: '+91-9000000001',
          contactSupport: '+91-9000000002',
          contactEmail: 'support@demo.invalid',
          createdBy: 'system',
          updatedBy: 'system',
        }),
      );

      const org = await this.orgRepo.save(
        this.orgRepo.create({
          distributorId: demoDistributor.id,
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
          distributorId: demoDistributor.id,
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
          masterAddress: 'MC-001',
          slaveAddress: 'SLV-01',
          fetchingInterval: 30,
          fetchingIntervalUnit: 'seconds',
          dataAddress: '40001',
          registerCount: 2,
          description: 'Overhead tank water level monitor',
          configStatus: 'Configured',
          connectionStatus: 'Not Connected',
          isEnabled: true,
          createdBy: 'system',
          updatedBy: 'system',
        }),
      );
    }
  }
}
