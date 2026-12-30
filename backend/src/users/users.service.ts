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
import { User } from './entities/user.entity';
import { UserRoleAssignment } from './entities/user-role-assignment.entity';
import { ResidentMembership } from '../residential/entities/resident-membership.entity';
import { AuthUser } from '../common/decorators/current-user.decorator';
import { ScopeHelper } from '../common/helpers/scope.helper';
import { RealtimeInvalidationBus } from '../common/helpers/realtime-invalidation.bus';
import { RoleName } from '../common/enums/role.enum';
import { AuditLogsService } from '../audit-logs/audit-logs.service';
import {
  isValidEmail,
  normalizeEmail,
  normalizeIndianMobile,
  normalizeUsername,
  validatePasswordPolicy,
  validatePersonName,
} from '../common/utils/input-validation';
import { AdminUpdateUserProfileDto, CreateUserDto, UpdateMeDto } from './dto/users.dto';

@Injectable()
export class UsersService {
  constructor(
    @InjectRepository(User)
    private readonly repo: Repository<User>,
    @InjectRepository(UserRoleAssignment)
    private readonly assignmentRepo: Repository<UserRoleAssignment>,
    private readonly dataSource: DataSource,
    private readonly auditLogsService: AuditLogsService,
  ) {}

  private sanitizeUser(u: User) {
    const { passwordHash, ...rest } = u;
    return rest;
  }

  async findAll(user: AuthUser, search?: string) {
    const qb = this.repo
      .createQueryBuilder('u')
      .leftJoinAndSelect('u.assignments', 'a', 'a.deletedAt IS NULL')
      .where('u.deletedAt IS NULL')
      .orderBy('u.createdAt', 'DESC');

    if (search) {
      qb.andWhere('(u.fullName LIKE :q OR u.email LIKE :q OR u.username LIKE :q)', {
        q: `%${search}%`,
      });
    }

    if (!ScopeHelper.isSuperAdmin(user)) {
      if (user.activeAssignment.role === RoleName.VIEWER) {
        qb.andWhere('a.flatId = :activeFlatId', { activeFlatId: user.activeAssignment.flatId });
      } else {
      const distIds = user.assignments.map((a) => a.distributorId).filter(Boolean);
      const orgIds = user.assignments.map((a) => a.organisationId).filter(Boolean);
      const socIds = user.assignments.map((a) => a.societyId).filter(Boolean);
      if (socIds.length > 0) {
        qb.andWhere('a.societyId IN (:...socIds)', { socIds });
      } else if (orgIds.length > 0) {
        qb.andWhere('a.organisationId IN (:...orgIds)', { orgIds });
      } else if (distIds.length > 0) {
        qb.andWhere('a.distributorId IN (:...distIds)', { distIds });
      } else {
        qb.andWhere('u.id = :uid', { uid: user.userId });
      }
      }
    }

    const list = await qb.getMany();
    const societyIds = Array.from(
      new Set(
        list.flatMap((u) => (u.assignments ?? []).map((a) => a.societyId).filter(Boolean) as string[]),
      ),
    );
    const towerIds = Array.from(
      new Set(
        list.flatMap((u) => (u.assignments ?? []).map((a) => a.towerId).filter(Boolean) as string[]),
      ),
    );
    const flatIds = Array.from(
      new Set(
        list.flatMap((u) => (u.assignments ?? []).map((a) => a.flatId).filter(Boolean) as string[]),
      ),
    );

    const societyNames = new Map<string, string>();
    if (societyIds.length > 0) {
      const placeholders = societyIds.map(() => '?').join(',');
      const rows = await this.dataSource.query(
        `SELECT id, name FROM societies WHERE id IN (${placeholders})`,
        societyIds,
      );
      for (const r of rows) societyNames.set(r.id, r.name);
    }

    const towerNames = new Map<string, string>();
    if (towerIds.length > 0) {
      const placeholders = towerIds.map(() => '?').join(',');
      const rows = await this.dataSource.query(
        `SELECT id, name FROM towers WHERE id IN (${placeholders})`,
        towerIds,
      );
      for (const r of rows) towerNames.set(r.id, r.name);
    }

    const flatNumbers = new Map<string, string>();
    if (flatIds.length > 0) {
      const placeholders = flatIds.map(() => '?').join(',');
      const rows = await this.dataSource.query(
        `SELECT id, flat_number AS flatNumber FROM flats WHERE id IN (${placeholders})`,
        flatIds,
      );
      for (const r of rows) flatNumbers.set(r.id, r.flatNumber);
    }

    return list.map((u) => {
      const sanitized = this.sanitizeUser(u);
      return {
        ...sanitized,
        assignments: (sanitized.assignments ?? []).map((a) => ({
          ...a,
          societyName: a.societyId ? (societyNames.get(a.societyId) ?? null) : null,
          towerName: a.towerId ? (towerNames.get(a.towerId) ?? null) : null,
          flatNumber: a.flatNumber ?? (a.flatId ? (flatNumbers.get(a.flatId) ?? null) : null),
        })),
      };
    });
  }

  async findResidentCount(user: AuthUser): Promise<{ count: number }> {
    const qb = this.assignmentRepo
      .createQueryBuilder('a')
      .innerJoin(User, 'u', 'u.id = a.userId')
      .where('a.deletedAt IS NULL')
      .andWhere('u.deletedAt IS NULL')
      .andWhere('a.role = :role', { role: RoleName.VIEWER })
      .andWhere('(a.towerId IS NOT NULL OR a.flatId IS NOT NULL)');

    if (!ScopeHelper.isSuperAdmin(user)) {
      const distIds = user.assignments.map((a) => a.distributorId).filter(Boolean);
      const orgIds = user.assignments.map((a) => a.organisationId).filter(Boolean);
      const socIds = user.assignments.map((a) => a.societyId).filter(Boolean);
      if (user.activeAssignment.role === RoleName.DISTRIBUTOR_ADMIN && distIds.length === 1) {
        qb.andWhere(
          '(a.distributorId = :distributorId OR a.societyId IN (SELECT s.id FROM societies s LEFT JOIN organisations o ON o.id = s.organisation_id WHERE s.deleted_at IS NULL AND (s.distributor_id = :distributorId OR o.distributor_id = :distributorId)))',
          { distributorId: distIds[0] },
        );
      } else if (socIds.length > 0) {
        qb.andWhere('a.societyId IN (:...socIds)', { socIds });
      } else if (orgIds.length > 0) {
        qb.andWhere('a.organisationId IN (:...orgIds)', { orgIds });
      } else if (distIds.length > 0) {
        qb.andWhere('a.distributorId IN (:...distIds)', { distIds });
      } else {
        return { count: 0 };
      }
    }

    const result = await qb
      .select('COUNT(DISTINCT a.userId)', 'count')
      .getRawOne<{ count: string }>();
    return { count: Number(result?.count ?? 0) };
  }

  async create(user: AuthUser, dto: CreateUserDto) {
    let cleanName: string;
    let cleanUsername: string;
    try {
      cleanName = validatePersonName(dto.fullName, 'Full name');
      cleanUsername = normalizeUsername(dto.username);
    } catch (e: any) {
      throw new BadRequestException(e?.message || 'Invalid name or username');
    }

    if (!isValidEmail(dto.email)) {
      throw new BadRequestException('Please enter a valid email address');
    }
    const cleanEmail = normalizeEmail(dto.email);

    let cleanPhone: string | undefined;
    if (dto.contactNumber !== undefined && dto.contactNumber.trim() !== '') {
      const normalized = normalizeIndianMobile(dto.contactNumber);
      if (!normalized) {
        throw new BadRequestException('Enter a valid 10-digit Indian mobile number');
      }
      cleanPhone = normalized;
    }

    const pwCheck = validatePasswordPolicy(dto.password);
    if (!pwCheck.valid) {
      throw new BadRequestException(pwCheck.reason);
    }

    ScopeHelper.assertCanAssignRole(user, dto.role as RoleName);

    const existing = await this.repo
      .createQueryBuilder('u')
      .where('(LOWER(TRIM(u.email)) = :email OR LOWER(TRIM(u.username)) = :username)', {
        email: cleanEmail,
        username: cleanUsername,
      })
      .getOne();
    if (existing) {
      throw new ConflictException('Email or username already exists');
    }

    const passwordHash = await bcrypt.hash(dto.password, 10);

    const saved = await this.dataSource.transaction(async (manager) => {
      const legacyDeleted = await manager
        .createQueryBuilder(User, 'u')
        .withDeleted()
        .where(
          'u.deleted_at IS NOT NULL AND (LOWER(TRIM(u.email)) = :email OR LOWER(TRIM(u.username)) = :username)',
          { email: cleanEmail, username: cleanUsername },
        )
        .getMany();
      for (const del of legacyDeleted) {
        const tag = `deleted_${del.id.slice(0, 8)}_${Date.now()}`;
        await manager.update(
          User,
          { id: del.id },
          {
            email: del.email.startsWith('deleted_') ? del.email : `${tag}__${del.email}`,
            username: del.username.startsWith('deleted_')
              ? del.username
              : `${tag}__${del.username}`,
          },
        );
      }

      const newUser = manager.create(User, {
        fullName: cleanName,
        email: cleanEmail,
        contactNumber: cleanPhone,
        username: cleanUsername,
        passwordHash,
        isEnabled: dto.isEnabled ?? true,
        createdBy: user.username,
        updatedBy: user.username,
      });
      const createdUser = await manager.save(User, newUser);

      const assignment = manager.create(UserRoleAssignment, {
        userId: createdUser.id,
        role: dto.role,
        distributorId: dto.distributorId || null,
        organisationId: dto.organisationId || null,
        societyId: dto.societyId || null,
        towerId: dto.towerId || null,
        flatId: dto.flatId || null,
        createdBy: user.username,
        updatedBy: user.username,
      });
      const createdAssignment = await manager.save(UserRoleAssignment, assignment);
      createdUser.assignments = [createdAssignment];
      return createdUser;
    });

    await this.auditLogsService.log({
      userId: user.userId,
      userName: user.username,
      actionType: 'CREATE',
      entityType: 'user',
      entityId: saved.id,
      distributorId: dto.distributorId,
      organisationId: dto.organisationId,
      societyId: dto.societyId,
      updatedValues: {
        id: saved.id,
        username: saved.username,
        email: saved.email,
        role: dto.role,
      },
    });

    return this.sanitizeUser(saved);
  }

  private async assertCanManageUser(user: AuthUser, id: string): Promise<User> {
    if (user.activeAssignment.role === RoleName.VIEWER) {
      throw new ForbiddenException('Residents cannot manage user accounts');
    }
    const existing = await this.repo.findOne({ where: { id, deletedAt: IsNull() } });
    if (!existing) throw new NotFoundException('User not found');
    const targetAssignments = await this.assignmentRepo.find({
      where: { userId: id, deletedAt: IsNull() },
    });
    if (
      !ScopeHelper.isSuperAdmin(user) &&
      !targetAssignments.some((a) => {
        try {
          ScopeHelper.assertSocietyAccess(user, a.societyId || '', a.organisationId, a.distributorId);
          return true;
        } catch (_) {
          return false;
        }
      })
    ) {
      throw new ForbiddenException('Access denied to this user');
    }
    return existing;
  }

  async updateStatus(user: AuthUser, id: string, isEnabled: boolean) {
    const existing = await this.assertCanManageUser(user, id);

    const prev = { isEnabled: existing.isEnabled };
    existing.isEnabled = isEnabled;
    if (!isEnabled) {
      existing.tokenVersion = (existing.tokenVersion ?? 0) + 1;
    }
    existing.updatedBy = user.username;
    const saved = await this.repo.save(existing);
    if (!isEnabled) {
      await RealtimeInvalidationBus.invalidateUser(saved.id);
    }

    await this.auditLogsService.log({
      userId: user.userId,
      userName: user.username,
      actionType: isEnabled ? 'ACTIVATE' : 'DEACTIVATE',
      entityType: 'user',
      entityId: saved.id,
      previousValues: prev,
      updatedValues: { isEnabled: saved.isEnabled },
    });

    return this.sanitizeUser(saved);
  }

  async adminUpdateProfile(
    user: AuthUser,
    id: string,
    dto: AdminUpdateUserProfileDto,
  ) {
    const existing = await this.assertCanManageUser(user, id);
    const prev = {
      fullName: existing.fullName,
      email: existing.email,
      contactNumber: existing.contactNumber,
      username: existing.username,
    };

    if (typeof dto.fullName === 'string') {
      try {
        existing.fullName = validatePersonName(dto.fullName, 'Full name');
      } catch (e: any) {
        throw new BadRequestException(e?.message || 'Invalid full name');
      }
    }
    if (typeof dto.email === 'string') {
      if (!isValidEmail(dto.email)) {
        throw new BadRequestException('Please enter a valid email address');
      }
      const cleanEmail = normalizeEmail(dto.email);
      if (cleanEmail !== existing.email.toLowerCase()) {
        const conflict = await this.repo
          .createQueryBuilder('u')
          .where('LOWER(TRIM(u.email)) = :email', { email: cleanEmail })
          .andWhere('u.id != :id', { id: existing.id })
          .getOne();
        if (conflict) throw new ConflictException('Email is already in use');
      }
      existing.email = cleanEmail;
    }
    if (typeof dto.contactNumber === 'string') {
      const trimmed = dto.contactNumber.trim();
      if (trimmed === '') {
        existing.contactNumber = null as any;
      } else {
        const normalized = normalizeIndianMobile(trimmed);
        if (!normalized) {
          throw new BadRequestException('Enter a valid 10-digit Indian mobile number');
        }
        existing.contactNumber = normalized;
      }
    }
    if (typeof dto.username === 'string') {
      let cleanUsername: string;
      try {
        cleanUsername = normalizeUsername(dto.username);
      } catch (e: any) {
        throw new BadRequestException(e?.message || 'Invalid username');
      }
      const conflict = await this.repo
        .createQueryBuilder('u')
        .where('LOWER(TRIM(u.username)) = :username', { username: cleanUsername })
        .andWhere('u.id != :id', { id: existing.id })
        .getOne();
      if (conflict) throw new ConflictException('Username is already taken');
      existing.username = cleanUsername;
    }

    existing.updatedBy = user.username;
    const saved = await this.repo.save(existing);

    await this.auditLogsService.log({
      userId: user.userId,
      userName: user.username,
      actionType: 'ADMIN_UPDATE_PROFILE',
      entityType: 'user',
      entityId: saved.id,
      previousValues: prev,
      updatedValues: {
        fullName: saved.fullName,
        email: saved.email,
        contactNumber: saved.contactNumber,
        username: saved.username,
      },
    });

    return this.sanitizeUser(saved);
  }

  async updateMe(user: AuthUser, dto: UpdateMeDto) {
    const existing = await this.repo.findOne({
      where: { id: user.userId, deletedAt: IsNull() },
    });
    if (!existing) throw new NotFoundException('User not found');

    const prev = {
      fullName: existing.fullName,
      username: existing.username,
      contactNumber: existing.contactNumber,
    };

    if (typeof dto.fullName === 'string') {
      try {
        existing.fullName = validatePersonName(dto.fullName, 'Full name');
      } catch (e: any) {
        throw new BadRequestException(e?.message || 'Full name is invalid');
      }
    }

    if (typeof dto.contactNumber === 'string') {
      const trimmed = dto.contactNumber.trim();
      if (trimmed !== '') {
        const normalized = normalizeIndianMobile(trimmed);
        if (!normalized) {
          throw new BadRequestException('Enter a valid 10-digit Indian mobile number');
        }
        existing.contactNumber = normalized;
      }
    }

    if (typeof dto.username === 'string') {
      let cleanUsername: string;
      try {
        cleanUsername = normalizeUsername(dto.username);
      } catch (e: any) {
        throw new BadRequestException(e?.message || 'Username is invalid');
      }
      if (cleanUsername !== existing.username.toLowerCase()) {
        const conflict = await this.repo
          .createQueryBuilder('u')
          .where('LOWER(TRIM(u.username)) = :username', { username: cleanUsername })
          .andWhere('u.deletedAt IS NULL')
          .getOne();
        if (conflict && conflict.id !== existing.id) {
          throw new ConflictException('Username is already taken');
        }
        existing.username = cleanUsername;
      }
    }

    let passwordChanged = false;
    if (typeof dto.newPassword === 'string' && dto.newPassword.length > 0) {
      const pwCheck = validatePasswordPolicy(dto.newPassword);
      if (!pwCheck.valid) {
        throw new BadRequestException(pwCheck.reason);
      }
      if (!dto.currentPassword) {
        throw new BadRequestException('Current password is required to set a new password');
      }
      const valid = await bcrypt.compare(dto.currentPassword, existing.passwordHash);
      if (!valid) {
        throw new BadRequestException('Current password is incorrect');
      }
      existing.passwordHash = await bcrypt.hash(dto.newPassword, 10);
      existing.tokenVersion = (existing.tokenVersion ?? 0) + 1;
      passwordChanged = true;
    }

    existing.updatedBy = existing.username;
    const saved = await this.repo.save(existing);
    if (passwordChanged) {
      await RealtimeInvalidationBus.invalidateUser(saved.id);
    }

    await this.auditLogsService.log({
      userId: saved.id,
      userName: saved.username,
      actionType: 'UPDATE_SELF_CREDENTIALS',
      entityType: 'user',
      entityId: saved.id,
      previousValues: prev,
      updatedValues: {
        fullName: saved.fullName,
        username: saved.username,
        passwordChanged,
      },
    });

    return this.sanitizeUser(saved);
  }

  async resetPassword(user: AuthUser, id: string, newPassword: string) {
    const existing = await this.assertCanManageUser(user, id);
    const pwCheck = validatePasswordPolicy(newPassword);
    if (!pwCheck.valid) {
      throw new BadRequestException(pwCheck.reason);
    }
    existing.passwordHash = await bcrypt.hash(newPassword, 10);
    existing.tokenVersion = (existing.tokenVersion ?? 0) + 1;
    existing.updatedBy = user.username;
    const saved = await this.repo.save(existing);
    if (saved.id !== user.userId) {
      await RealtimeInvalidationBus.invalidateUser(saved.id);
    }

    await this.auditLogsService.log({
      userId: user.userId,
      userName: user.username,
      actionType: 'RESET_PASSWORD',
      entityType: 'user',
      entityId: saved.id,
      updatedValues: { passwordReset: true },
    });

    return { ok: true, id: saved.id };
  }

  async remove(user: AuthUser, id: string) {
    if (id === user.userId) {
      throw new BadRequestException('Cannot delete your own active account');
    }
    const existing = await this.assertCanManageUser(user, id);
    const now = new Date();

    await this.dataSource.transaction(async (manager) => {
      await manager.update(
        UserRoleAssignment,
        { userId: existing.id, deletedAt: IsNull() },
        { deletedAt: now, isEnabled: false, updatedBy: user.username },
      );
      await manager.update(
        ResidentMembership,
        { userId: existing.id, deletedAt: IsNull() },
        { deletedAt: now },
      );
      const tag = `deleted_${existing.id.slice(0, 8)}_${now.getTime()}`;
      await manager.update(
        User,
        { id: existing.id, deletedAt: IsNull() },
        {
          deletedAt: now,
          isEnabled: false,
          email: existing.email.startsWith('deleted_')
            ? existing.email
            : `${tag}__${existing.email}`,
          username: existing.username.startsWith('deleted_')
            ? existing.username
            : `${tag}__${existing.username}`,
          updatedBy: user.username,
        },
      );
    });

    await RealtimeInvalidationBus.invalidateUser(existing.id);

    await this.auditLogsService.log({
      userId: user.userId,
      userName: user.username,
      actionType: 'DELETE',
      entityType: 'user',
      entityId: existing.id,
      previousValues: {
        username: existing.username,
        email: existing.email,
      },
    });

    return { ok: true, id: existing.id };
  }
}
