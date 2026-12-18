import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, Repository } from 'typeorm';
import { StaffAssignment } from './entities/staff-assignment.entity';
import { User } from '../users/entities/user.entity';
import { Society } from '../societies/entities/society.entity';
import { AuthUser } from '../common/decorators/current-user.decorator';
import { RoleName } from '../common/enums/role.enum';
import { ScopeHelper } from '../common/helpers/scope.helper';
import { AuditLogsService } from '../audit-logs/audit-logs.service';

@Injectable()
export class StaffService {
  constructor(
    @InjectRepository(StaffAssignment) private readonly repo: Repository<StaffAssignment>,
    @InjectRepository(User) private readonly userRepo: Repository<User>,
    @InjectRepository(Society) private readonly societyRepo: Repository<Society>,
    private readonly audit: AuditLogsService,
  ) {}

  private async society(id: string) {
    const value = await this.societyRepo.findOne({ where: { id, deletedAt: IsNull() } });
    if (!value) throw new NotFoundException('Society not found');
    return value;
  }

  private async assertManage(user: AuthUser, societyId: string) {
    const society = await this.society(societyId);
    if (user.activeAssignment.role === RoleName.SOCIETY_ADMIN && user.activeAssignment.societyId === societyId) return society;
    ScopeHelper.assertSocietyAccess(user, society.id, society.organisationId, society.distributorId, society.builderId);
    if (user.activeAssignment.role === RoleName.VIEWER || user.activeAssignment.role === RoleName.STAFF || user.activeAssignment.role === RoleName.TECHNICIAN) throw new ForbiddenException('Staff cannot manage staff assignments');
    return society;
  }

  async list(user: AuthUser, societyId?: string) {
    const selected = societyId ?? user.activeAssignment.societyId;
    if (selected) {
      await this.assertManage(user, selected);
      return this.repo.find({ where: { societyId: selected, deletedAt: IsNull() }, order: { createdAt: 'DESC' } });
    }
    if (user.activeAssignment.role === RoleName.DISTRIBUTOR_ADMIN && user.activeAssignment.distributorId) {
      return this.repo.createQueryBuilder('a')
        .innerJoin(Society, 's', 's.id = a.societyId AND s.deletedAt IS NULL')
        .where('a.deletedAt IS NULL')
        .andWhere('s.distributorId = :distributorId', { distributorId: user.activeAssignment.distributorId })
        .orderBy('a.createdAt', 'DESC')
        .getMany();
    }
    throw new BadRequestException('societyId is required for this workspace');
  }

  async assign(user: AuthUser, dto: { userId: string; societyId: string; role: string; responsibilities?: string }) {
    if (![RoleName.STAFF, RoleName.TECHNICIAN].includes(dto.role as RoleName)) throw new BadRequestException('role must be staff or technician');
    const society = await this.assertManage(user, dto.societyId);
    const target = await this.userRepo.findOne({ where: { id: dto.userId, deletedAt: IsNull() } });
    if (!target) throw new NotFoundException('User not found');
    const existing = await this.repo.findOne({ where: { userId: dto.userId, societyId: dto.societyId, role: dto.role, deletedAt: IsNull() } });
    if (existing) return existing;
    const saved = await this.repo.save(this.repo.create({ userId: dto.userId, societyId: dto.societyId, role: dto.role, responsibilities: dto.responsibilities ?? null, createdBy: user.username, updatedBy: user.username }));
    await this.audit.log({ userId: user.userId, userName: user.username, actionType: 'ASSIGN_STAFF', entityType: 'staff_assignment', entityId: saved.id, societyId: society.id, updatedValues: { userId: target.id, role: saved.role } });
    return saved;
  }

  async revoke(user: AuthUser, id: string) {
    const current = await this.repo.findOne({ where: { id, deletedAt: IsNull() } });
    if (!current) throw new NotFoundException('Staff assignment not found');
    await this.assertManage(user, current.societyId);
    current.deletedAt = new Date(); current.isEnabled = false; current.updatedBy = user.username;
    const saved = await this.repo.save(current);
    await this.audit.log({ userId: user.userId, userName: user.username, actionType: 'REVOKE_STAFF', entityType: 'staff_assignment', entityId: id, societyId: current.societyId });
    return saved;
  }
}
