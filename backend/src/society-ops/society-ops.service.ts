import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, IsNull, Repository } from 'typeorm';
import * as bcrypt from 'bcryptjs';
import { StaffMember } from './entities/staff-member.entity';
import { SocietyProblem } from './entities/society-problem.entity';
import { ChatMessage } from './entities/chat-message.entity';
import { ResidentRegistration } from './entities/resident-registration.entity';
import { Society } from '../societies/entities/society.entity';
import { Tower } from '../towers/entities/tower.entity';
import { Flat } from '../flats/entities/flat.entity';
import { Device } from '../devices/entities/device.entity';
import { User } from '../users/entities/user.entity';
import { UserRoleAssignment } from '../users/entities/user-role-assignment.entity';
import { AuthUser } from '../common/decorators/current-user.decorator';
import { ScopeHelper } from '../common/helpers/scope.helper';
import { RoleName } from '../common/enums/role.enum';
import { CommunicationService } from '../communication/communication.service';
import {
  isValidEmail,
  normalizeEmail,
  normalizeIndianMobile,
  normalizeUsername,
  validatePasswordPolicy,
  validatePersonName,
} from '../common/utils/input-validation';
import { PublicRegisterResidentDto } from './dto/public-register.dto';

@Injectable()
export class SocietyOpsService {
  constructor(
    @InjectRepository(StaffMember)
    private readonly staffRepo: Repository<StaffMember>,
    @InjectRepository(SocietyProblem)
    private readonly problemRepo: Repository<SocietyProblem>,
    @InjectRepository(ChatMessage)
    private readonly chatRepo: Repository<ChatMessage>,
    @InjectRepository(ResidentRegistration)
    private readonly regRepo: Repository<ResidentRegistration>,
    @InjectRepository(Society)
    private readonly socRepo: Repository<Society>,
    @InjectRepository(Tower)
    private readonly towerRepo: Repository<Tower>,
    @InjectRepository(Flat)
    private readonly flatRepo: Repository<Flat>,
    @InjectRepository(Device)
    private readonly deviceRepo: Repository<Device>,
    @InjectRepository(User)
    private readonly userRepo: Repository<User>,
    private readonly dataSource: DataSource,
    private readonly communicationService: CommunicationService,
  ) {}

  private async resolveSociety(user: AuthUser, requestedSocietyId?: string): Promise<Society> {
    let socId = requestedSocietyId?.trim();
    if (!socId) {
      socId = user.assignments.find((a) => a.societyId)?.societyId;
    }
    if (!socId && ScopeHelper.isSuperAdmin(user)) {
      const first = await this.socRepo.findOne({ where: { deletedAt: IsNull() } });
      socId = first?.id;
    }
    if (!socId) {
      throw new BadRequestException('societyId is required');
    }
    const soc = await this.socRepo.findOne({ where: { id: socId, deletedAt: IsNull() } });
    if (!soc) throw new NotFoundException('Society not found');
    ScopeHelper.assertSocietyAccess(user, soc.id, soc.organisationId, soc.distributorId);
    return soc;
  }

  private assertSocietyManager(user: AuthUser) {
    const allowed = [
      RoleName.SUPER_ADMIN,
      RoleName.DISTRIBUTOR_ADMIN,
      RoleName.ORGANISATION_ADMIN,
      RoleName.SOCIETY_ADMIN,
      RoleName.SOCIETY_HEAD,
    ];
    if (!user.assignments.some((a) => allowed.includes(a.role as RoleName))) {
      throw new ForbiddenException('Only Society Head or Admin can perform this action');
    }
  }

  // ==================== 1. LIVE SOCIETY DASHBOARD (TOWER-WISE) ====================
  async getLiveDashboard(user: AuthUser, societyId?: string) {
    const soc = await this.resolveSociety(user, societyId);
    const towers = await this.towerRepo.find({
      where: { societyId: soc.id, deletedAt: IsNull() },
      order: { name: 'ASC' },
    });
    const comm = this.communicationService.getStatusSummary();
    const nowSec = Date.now() / 1000;

    const staffCount = await this.staffRepo.count({
      where: { societyId: soc.id, isActive: true },
    });
    const openProblems = await this.problemRepo.count({
      where: [
        { societyId: soc.id, status: 'pending' },
        { societyId: soc.id, status: 'verified' },
        { societyId: soc.id, status: 'assigned' },
        { societyId: soc.id, status: 'escalated_to_org' },
      ],
    });

    const towerViews = await Promise.all(
      towers.map(async (t) => {
        const flatsCount = await this.flatRepo.count({
          where: { towerId: t.id, deletedAt: IsNull() },
        });
        const devices = await this.deviceRepo.find({
          where: { towerId: t.id, deletedAt: IsNull() },
        });
        const tanks: any[] = [];
        for (const dev of devices) {
          const slots = Array.isArray(dev.sensorSlots) ? dev.sensorSlots : [];
          const idSeed = dev.id.split('').reduce((a, c) => a + c.charCodeAt(0), 0);
          for (const slot of slots) {
            if (!slot?.connected || !slot?.sensorType) continue;
            let levelPercent: number | null = null;
            if (comm.simulationMode) {
              const phase = (idSeed % 37) * 0.3 + (slot.slotNumber ?? 1) * 0.95;
              levelPercent = Math.round(52 + Math.sin(nowSec / 6 + phase) * 38);
            }
            tanks.push({
              deviceId: dev.id,
              deviceName: dev.name,
              slotNumber: slot.slotNumber,
              tankName: slot.tankName,
              sensorType: slot.sensorType,
              levelPercent,
              capacityLiters: slot.capacityLiters ?? 10000,
              status: levelPercent == null
                ? 'Offline'
                : levelPercent >= 85
                  ? 'Full'
                  : levelPercent <= 25
                    ? 'Low'
                    : 'Normal',
            });
          }
        }
        return {
          towerId: t.id,
          towerName: t.name,
          floorsCount: t.floors ?? 0,
          flatsCount,
          devicesCount: devices.length,
          onlineDevicesCount: devices.filter((d) => d.connectionStatus === 'online').length,
          tanks,
        };
      }),
    );

    return {
      society: soc,
      simulationMode: comm.simulationMode,
      staffCount,
      openProblems,
      towersCount: towers.length,
      towers: towerViews,
      updatedAt: new Date().toISOString(),
    };
  }

  // ==================== 2. STAFF & ROLES + REGISTRATION + CONTACTS ====================
  async listStaff(user: AuthUser, societyId?: string, towerId?: string) {
    const soc = await this.resolveSociety(user, societyId);
    const list = await this.staffRepo.find({
      where: { societyId: soc.id },
      order: { createdAt: 'DESC' },
    });
    const towers = await this.towerRepo.find({
      where: { societyId: soc.id, deletedAt: IsNull() },
    });
    const towerNameMap = new Map(towers.map((t) => [t.id, t.name]));

    const filtered = towerId
      ? list.filter(
          (s) =>
            s.assignmentScope === 'society' ||
            (Array.isArray(s.towerIds) && s.towerIds.includes(towerId)),
        )
      : list;

    return filtered.map((s) => ({
      ...s,
      towerNames:
        s.assignmentScope === 'society'
          ? ['Whole Society']
          : (s.towerIds ?? []).map((id) => towerNameMap.get(id) ?? id),
    }));
  }

  async registerStaff(user: AuthUser, dto: any) {
    this.assertSocietyManager(user);
    const soc = await this.resolveSociety(user, dto.societyId);

    if (!dto.fullName || !dto.staffRole) {
      throw new BadRequestException('fullName and staffRole are required');
    }

    const slug = dto.fullName
      .toString()
      .toLowerCase()
      .replace(/[^a-z0-9]/g, '')
      .slice(0, 10) || 'staff';
    const rand = Math.floor(100 + Math.random() * 900);
    const username = (dto.username?.toString().trim() || `${slug}${rand}`).toLowerCase();
    const email = (dto.email?.toString().trim() || `${username}@saarkbms.local`).toLowerCase();
    const password = dto.password?.toString().trim() || `Staff@${rand}9`;

    const existing = await this.userRepo.findOne({
      where: [{ email }, { username }],
    });
    if (existing) {
      throw new ConflictException('Username or email already exists');
    }

    const towerIds: string[] = Array.isArray(dto.towerIds)
      ? dto.towerIds.map((x: unknown) => String(x)).filter(Boolean)
      : [];
    const assignmentScope =
      dto.assignmentScope === 'towers' && towerIds.length > 0 ? 'towers' : 'society';

    const passwordHash = await bcrypt.hash(password, 10);

    const result = await this.dataSource.transaction(async (manager) => {
      const createdUser = await manager.save(
        User,
        manager.create(User, {
          fullName: dto.fullName.toString().trim(),
          email,
          contactNumber: dto.contactNumber?.toString().trim() || null,
          username,
          passwordHash,
          isEnabled: true,
          createdBy: user.username,
          updatedBy: user.username,
        }),
      );

      if (assignmentScope === 'towers') {
        for (const tid of towerIds) {
          await manager.save(
            UserRoleAssignment,
            manager.create(UserRoleAssignment, {
              userId: createdUser.id,
              role: RoleName.STAFF,
              distributorId: soc.distributorId,
              organisationId: soc.organisationId,
              societyId: soc.id,
              towerId: tid,
              createdBy: user.username,
              updatedBy: user.username,
            }),
          );
        }
      } else {
        await manager.save(
          UserRoleAssignment,
          manager.create(UserRoleAssignment, {
            userId: createdUser.id,
            role: RoleName.STAFF,
            distributorId: soc.distributorId,
            organisationId: soc.organisationId,
            societyId: soc.id,
            towerId: null,
            createdBy: user.username,
            updatedBy: user.username,
          }),
        );
      }

      const staff = await manager.save(
        StaffMember,
        manager.create(StaffMember, {
          societyId: soc.id,
          userId: createdUser.id,
          fullName: dto.fullName.toString().trim(),
          staffRole: dto.staffRole.toString().trim().toLowerCase(),
          contactNumber: dto.contactNumber?.toString().trim() || null,
          email,
          username,
          assignmentScope,
          towerIds: assignmentScope === 'towers' ? towerIds : [],
          isActive: true,
        }),
      );

      return {
        staff,
        credentials: {
          username,
          password,
          email,
          role: RoleName.STAFF,
        },
      };
    });

    return result;
  }

  async updateStaff(user: AuthUser, id: string, dto: any) {
    this.assertSocietyManager(user);
    const staff = await this.staffRepo.findOne({ where: { id } });
    if (!staff) throw new NotFoundException('Staff member not found');
    await this.resolveSociety(user, staff.societyId);

    if (dto.staffRole !== undefined) staff.staffRole = String(dto.staffRole).toLowerCase();
    if (dto.contactNumber !== undefined) staff.contactNumber = dto.contactNumber;
    if (dto.isActive !== undefined) staff.isActive = Boolean(dto.isActive);
    if (dto.assignmentScope !== undefined || dto.towerIds !== undefined) {
      const towerIds: string[] = Array.isArray(dto.towerIds)
        ? dto.towerIds.map((x: unknown) => String(x)).filter(Boolean)
        : staff.towerIds;
      const scope =
        (dto.assignmentScope ?? staff.assignmentScope) === 'towers' && towerIds.length > 0
          ? 'towers'
          : 'society';
      staff.assignmentScope = scope;
      staff.towerIds = scope === 'towers' ? towerIds : [];
    }

    return this.staffRepo.save(staff);
  }

  // ==================== 3. SOCIETY PROBLEMS / RESIDENT ISSUES ====================
  async listProblems(user: AuthUser, societyId?: string) {
    const soc = await this.resolveSociety(user, societyId);
    return this.problemRepo.find({
      where: { societyId: soc.id },
      order: { createdAt: 'DESC' },
    });
  }

  async createProblem(user: AuthUser, dto: any) {
    const soc = await this.resolveSociety(user, dto.societyId);
    if (!dto.title || !dto.description) {
      throw new BadRequestException('title and description are required');
    }
    let towerName: string | null = null;
    if (dto.towerId) {
      const t = await this.towerRepo.findOne({ where: { id: dto.towerId, societyId: soc.id } });
      towerName = t?.name ?? null;
    }

    const problem = this.problemRepo.create({
      societyId: soc.id,
      towerId: dto.towerId || null,
      towerName,
      flatNumber: dto.flatNumber || null,
      title: String(dto.title).trim(),
      description: String(dto.description).trim(),
      category: (dto.category || 'other').toString().toLowerCase(),
      status: 'pending',
      reportedByUserId: user.userId,
      reportedByName: user.username,
    });
    return this.problemRepo.save(problem);
  }

  async handleProblemAction(user: AuthUser, id: string, dto: any) {
    this.assertSocietyManager(user);
    const problem = await this.problemRepo.findOne({ where: { id } });
    if (!problem) throw new NotFoundException('Problem not found');
    await this.resolveSociety(user, problem.societyId);

    const action = (dto.action || '').toString().toLowerCase();
    if (action === 'verify') {
      problem.status = 'verified';
    } else if (action === 'assign') {
      if (!dto.assignedStaffId) {
        throw new BadRequestException('assignedStaffId is required to assign');
      }
      const staff = await this.staffRepo.findOne({
        where: { id: dto.assignedStaffId, societyId: problem.societyId },
      });
      if (!staff) throw new NotFoundException('Staff member not found');
      problem.assignedStaffId = staff.id;
      problem.assignedStaffName = `${staff.fullName} (${staff.staffRole})`;
      problem.status = 'assigned';
    } else if (action === 'solve') {
      problem.status = 'solved';
    } else if (action === 'reject') {
      problem.status = 'rejected';
    } else if (action === 'escalate') {
      problem.status = 'escalated_to_org';
    } else {
      throw new BadRequestException(
        'action must be one of: verify, assign, solve, reject, escalate',
      );
    }

    if (dto.resolutionNote !== undefined) {
      problem.resolutionNote = String(dto.resolutionNote).trim() || null;
    }
    return this.problemRepo.save(problem);
  }

  // ==================== 4. GROUP CHAT (SOCIETY + TOWER GROUPS, TEXT & IMAGES) ====================
  async getChatChannels(user: AuthUser, societyId?: string) {
    const soc = await this.resolveSociety(user, societyId);
    const towers = await this.towerRepo.find({
      where: { societyId: soc.id, deletedAt: IsNull() },
      order: { name: 'ASC' },
    });

    // Filter to Main Society Group + user's own Tower Group if restricted to a tower (End User)
    const isManager =
      ScopeHelper.isSuperAdmin(user) ||
      user.assignments.some((a) =>
        [
          RoleName.DISTRIBUTOR_ADMIN,
          RoleName.ORGANISATION_ADMIN,
          RoleName.SOCIETY_ADMIN,
          RoleName.SOCIETY_HEAD,
        ].includes(a.role as RoleName),
      );
    const assignedTowerIds = user.assignments
      .map((a) => a.towerId)
      .filter((x): x is string => Boolean(x));

    const visibleTowers =
      !isManager && assignedTowerIds.length > 0
        ? towers.filter((t) => assignedTowerIds.includes(t.id))
        : towers;

    return {
      societyId: soc.id,
      societyName: soc.name,
      channels: [
        {
          id: 'society',
          channelType: 'society',
          towerId: null,
          name: `${soc.name} (Main Society Group)`,
        },
        ...visibleTowers.map((t) => ({
          id: t.id,
          channelType: 'tower',
          towerId: t.id,
          name: `${t.name} Group`,
        })),
      ],
    };
  }

  // ==================== 5. PUBLIC RESIDENT REGISTRATION & SOCIETY HEAD VERIFICATION ====================
  async getPublicSocieties() {
    const societies = await this.socRepo.find({
      where: { deletedAt: IsNull() },
      order: { name: 'ASC' },
    });
    const result = await Promise.all(
      societies.map(async (s) => {
        const towers = await this.towerRepo.find({
          where: { societyId: s.id, deletedAt: IsNull() },
          order: { name: 'ASC' },
        });
        return {
          id: s.id,
          name: s.name,
          city: s.city,
          towers: towers.map((t) => ({ id: t.id, name: t.name })),
        };
      }),
    );
    return result;
  }

  async publicRegisterResident(dto: PublicRegisterResidentDto) {
    let fullName: string;
    let username: string;
    try {
      fullName = validatePersonName(dto.fullName, 'Full name');
      username = normalizeUsername(dto.username);
    } catch (err: any) {
      throw new BadRequestException(err?.message || 'Invalid name or username');
    }

    if (!isValidEmail(dto.email)) {
      throw new BadRequestException('Please enter a valid email address');
    }
    const email = normalizeEmail(dto.email);

    const rawMobile = dto.contactNumber ?? dto.mobile;
    let contactNumber: string | null = null;
    if (rawMobile && rawMobile.trim().length > 0) {
      contactNumber = normalizeIndianMobile(rawMobile);
      if (!contactNumber) {
        throw new BadRequestException(
          'Please enter a valid 10-digit Indian mobile number',
        );
      }
    }

    const pwCheck = validatePasswordPolicy(dto.password);
    if (!pwCheck.valid) {
      throw new BadRequestException(pwCheck.reason);
    }
    if (dto.confirmPassword !== undefined && dto.password !== dto.confirmPassword) {
      throw new BadRequestException('Passwords do not match');
    }

    const soc = await this.socRepo.findOne({
      where: { id: dto.societyId, deletedAt: IsNull(), isEnabled: true },
    });
    if (!soc) throw new NotFoundException('Selected society not found or inactive');

    const existing = await this.userRepo
      .createQueryBuilder('u')
      .where(
        'u.deleted_at IS NULL AND (LOWER(TRIM(u.email)) = :email OR LOWER(TRIM(u.username)) = :username)',
        { email, username },
      )
      .getOne();
    if (existing) {
      throw new ConflictException('Username or email already exists');
    }

    let requestedTowerName: string | null = null;
    if (dto.requestedTowerId) {
      const t = await this.towerRepo.findOne({
        where: { id: dto.requestedTowerId, societyId: soc.id, deletedAt: IsNull() },
      });
      if (!t) {
        throw new BadRequestException('Selected tower does not belong to this society');
      }
      requestedTowerName = t.name;
    }

    const passwordHash = await bcrypt.hash(dto.password, 10);

    const registration = await this.dataSource.transaction(async (manager) => {
      const createdUser = await manager.save(
        User,
        manager.create(User, {
          fullName,
          email,
          contactNumber,
          username,
          passwordHash,
          isEnabled: false, // Pending verification by Society Head
          createdBy: username,
          updatedBy: username,
        }),
      );

      await manager.save(
        UserRoleAssignment,
        manager.create(UserRoleAssignment, {
          userId: createdUser.id,
          role: RoleName.VIEWER,
          distributorId: soc.distributorId,
          organisationId: soc.organisationId,
          societyId: soc.id,
          towerId: null, // Assigned by Society Head upon verification
          createdBy: username,
          updatedBy: username,
        }),
      );

      return manager.save(
        ResidentRegistration,
        manager.create(ResidentRegistration, {
          userId: createdUser.id,
          societyId: soc.id,
          requestedTowerId: dto.requestedTowerId || null,
          requestedTowerName,
          flatNumber: dto.flatNumber?.toString().trim() || null,
          fullName: dto.fullName.toString().trim(),
          email,
          contactNumber: dto.contactNumber?.toString().trim() || null,
          username,
          status: 'pending',
        }),
      );
    });

    return {
      message:
        'Registration submitted! Your profile is visible to the Society Head for verification and tower assignment.',
      registration,
    };
  }

  async listRegistrations(user: AuthUser, societyId?: string) {
    this.assertSocietyManager(user);
    const soc = await this.resolveSociety(user, societyId);
    return this.regRepo.find({
      where: { societyId: soc.id },
      order: { createdAt: 'DESC' },
    });
  }

  async verifyRegistration(user: AuthUser, id: string, dto: any) {
    this.assertSocietyManager(user);
    const reg = await this.regRepo.findOne({ where: { id } });
    if (!reg) throw new NotFoundException('Registration not found');
    await this.resolveSociety(user, reg.societyId);

    const action = (dto.action || 'verify').toString().toLowerCase();
    if (action === 'reject') {
      await this.dataSource.transaction(async (manager) => {
        await manager.update(User, { id: reg.userId }, { isEnabled: false });
        reg.status = 'rejected';
        reg.verifiedBy = user.username;
        reg.verifiedAt = new Date();
        await manager.save(ResidentRegistration, reg);
      });
      return reg;
    }

    const towerId = dto.towerId?.toString().trim();
    if (!towerId) {
      throw new BadRequestException('Please select a Tower to assign to this resident');
    }
    const tower = await this.towerRepo.findOne({
      where: { id: towerId, societyId: reg.societyId, deletedAt: IsNull() },
    });
    if (!tower) throw new NotFoundException('Selected tower not found in this society');

    await this.dataSource.transaction(async (manager) => {
      await manager.update(
        User,
        { id: reg.userId },
        { isEnabled: true, updatedBy: user.username },
      );
      await manager.update(
        UserRoleAssignment,
        { userId: reg.userId, societyId: reg.societyId },
        { towerId: tower.id, updatedBy: user.username },
      );

      reg.status = 'verified';
      reg.assignedTowerId = tower.id;
      reg.assignedTowerName = tower.name;
      if (dto.flatNumber !== undefined && String(dto.flatNumber).trim()) {
        reg.flatNumber = String(dto.flatNumber).trim();
      }
      reg.verifiedBy = user.username;
      reg.verifiedAt = new Date();
      await manager.save(ResidentRegistration, reg);
    });

    return reg;
  }

  async getMessages(user: AuthUser, societyId?: string, towerId?: string) {
    const soc = await this.resolveSociety(user, societyId);
    if (towerId) {
      return this.chatRepo.find({
        where: { societyId: soc.id, channelType: 'tower', towerId },
        order: { createdAt: 'ASC' },
      });
    }
    return this.chatRepo.find({
      where: { societyId: soc.id, channelType: 'society' },
      order: { createdAt: 'ASC' },
    });
  }

  async sendMessage(user: AuthUser, dto: any) {
    const soc = await this.resolveSociety(user, dto.societyId);
    const text = dto.text?.toString().trim() || null;
    const imageDataUrl = dto.imageDataUrl?.toString().trim() || null;
    if (!text && !imageDataUrl) {
      throw new BadRequestException('Either text or imageDataUrl is required');
    }

    const towerId = dto.towerId?.toString().trim() || null;
    const primaryRole = user.assignments[0]?.role ?? 'viewer';

    const msg = this.chatRepo.create({
      societyId: soc.id,
      channelType: towerId ? 'tower' : 'society',
      towerId,
      senderUserId: user.userId,
      senderName: user.username,
      senderRole: primaryRole,
      text,
      imageDataUrl,
    });
    return this.chatRepo.save(msg);
  }
}
