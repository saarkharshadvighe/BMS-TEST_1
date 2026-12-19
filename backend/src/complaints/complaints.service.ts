import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, Repository } from 'typeorm';
import { Complaint } from './entities/complaint.entity';
import { AuthUser } from '../common/decorators/current-user.decorator';
import { AuditLogsService } from '../audit-logs/audit-logs.service';
import { Society } from '../societies/entities/society.entity';
import { Tower } from '../towers/entities/tower.entity';
import { Flat } from '../flats/entities/flat.entity';
import { ResidentMembership } from '../residential/entities/resident-membership.entity';
import { RoleName } from '../common/enums/role.enum';
import { ScopeHelper } from '../common/helpers/scope.helper';
import { UserRoleAssignment } from '../users/entities/user-role-assignment.entity';
import { StaffAssignment } from '../staff/entities/staff-assignment.entity';
import { businessScopeSql } from '../common/helpers/network.helper';

/** Where a resident's reported problem is (optional on the complaint). */
export const COMPLAINT_LOCATIONS = ['My flat', 'Common area'];

@Injectable()
export class ComplaintsService {
  constructor(
    @InjectRepository(Complaint)
    private readonly repo: Repository<Complaint>,
    @InjectRepository(Society)
    private readonly societyRepo: Repository<Society>,
    @InjectRepository(Tower)
    private readonly towerRepo: Repository<Tower>,
    @InjectRepository(Flat)
    private readonly flatRepo: Repository<Flat>,
    @InjectRepository(ResidentMembership)
    private readonly membershipRepo: Repository<ResidentMembership>,
    private readonly auditLogsService: AuditLogsService,
    @InjectRepository(UserRoleAssignment)
    private readonly assignmentRepo?: Repository<UserRoleAssignment>,
    @InjectRepository(StaffAssignment)
    private readonly staffRepo?: Repository<StaffAssignment>,
  ) {}

  async findAll(user: AuthUser, societyId?: string, status?: string) {
    const qb = this.repo
      .createQueryBuilder('c')
      .where('c.deletedAt IS NULL')
      .orderBy('c.createdAt', 'DESC');
    if (user.activeAssignment.role === RoleName.VIEWER) {
      const active = user.activeAssignment;
      if (!active.societyId || !active.flatId || (societyId && societyId !== active.societyId)) {
        throw new ForbiddenException('Access denied to this property');
      }
      qb.andWhere('c.residentId = :residentId', { residentId: user.userId })
        .andWhere('c.societyId = :societyId AND c.flatId = :flatId', {
          societyId: active.societyId, flatId: active.flatId,
        });
    } else if (user.activeAssignment.role === RoleName.SOCIETY_ADMIN) {
      const activeSocietyId = user.activeAssignment.societyId;
      if (societyId && societyId !== activeSocietyId) {
        throw new ForbiddenException('Access denied to this society');
      }
      qb.andWhere('c.societyId = :societyId', { societyId: activeSocietyId });
    } else if (user.activeAssignment.role === RoleName.STAFF || user.activeAssignment.role === RoleName.TECHNICIAN) {
      qb.andWhere('c.societyId = :staffSocietyId', { staffSocietyId: user.activeAssignment.societyId });
    } else if (societyId) {
      const society = await this.societyRepo.findOne({ where: { id: societyId, deletedAt: IsNull() } });
      if (!society) throw new NotFoundException('Society not found');
      ScopeHelper.assertSocietyAccess(user, society.id, society.organisationId, society.distributorId);
      qb.andWhere('c.societyId = :societyId', { societyId });
    } else if (!ScopeHelper.isSuperAdmin(user)) {
      // Own business and everything below it (Distributor: whole network by
      // real chain; Organisation: incl. its Builders' societies).
      const scope = businessScopeSql(user.activeAssignment);
      if (scope) qb.andWhere(`c.societyId IN (${scope.societies})`, scope.params);
      else qb.andWhere('1 = 0');
    }
    if (status) qb.andWhere('c.status = :status', { status });
    return qb.getMany();
  }

  async create(user: AuthUser, dto: Partial<Complaint> & { sensorSnapshot?: unknown }) {
    if (!dto.category || !dto.description) {
      throw new BadRequestException('Category and description are required');
    }
    const location = dto.location == null || dto.location === '' ? null : String(dto.location);
    if (location !== null && !COMPLAINT_LOCATIONS.includes(location)) {
      throw new BadRequestException(`Location must be one of: ${COMPLAINT_LOCATIONS.join(', ')}`);
    }
    let sensorSnapshot: string | null = null;
    if (dto.sensorSnapshot != null) {
      const raw = dto.sensorSnapshot;
      if (typeof raw !== 'object' || Array.isArray(raw)) {
        throw new BadRequestException('sensorSnapshot must be a JSON object');
      }
      sensorSnapshot = JSON.stringify(raw);
      if (sensorSnapshot.length > 4000) throw new BadRequestException('sensorSnapshot is too large');
    }
    let property = {
      societyId: dto.societyId ?? null,
      towerId: dto.towerId ?? null,
      flatId: dto.flatId ?? null,
    };
    if (user.activeAssignment.role === RoleName.VIEWER) {
      const a = user.activeAssignment;
      if (!a.societyId || !a.towerId || !a.flatId) {
        throw new ForbiddenException('Residential workspace has no complete property scope');
      }
      const membership = await this.membershipRepo.findOne({
        where: { userId: user.userId, societyId: a.societyId, flatId: a.flatId, status: 'Approved', emailVerified: true, deletedAt: IsNull() },
      });
      if (!membership) throw new ForbiddenException('Residential membership is no longer approved');
      property = { societyId: a.societyId, towerId: a.towerId, flatId: a.flatId };
    }
    await this.assertPropertyAccess(user, property.societyId, property.towerId, property.flatId);
    // Only client-settable fields; status, assignment and escalation are server-owned.
    const entity = this.repo.create({
      category: dto.category,
      description: dto.description,
      priority: dto.priority ?? 'Normal',
      location,
      sensorSnapshot,
      ...property,
      residentId: user.userId,
      residentName: user.username,
      status: 'Submitted',
      escalationLevel: 'Society',
      createdBy: user.username,
      updatedBy: user.username,
    });
    const saved = await this.repo.save(entity);
    await this.auditLogsService.log({
      userId: user.userId,
      userName: user.username,
      actionType: 'CREATE',
      entityType: 'complaint',
      entityId: saved.id,
      societyId: saved.societyId ?? undefined,
      updatedValues: { category: saved.category, status: saved.status },
    });
    return saved;
  }

  async updateStatus(
    user: AuthUser,
    id: string,
    status: string,
    resolutionNotes?: string,
    assignedToUserId?: string,
  ) {
    if (user.activeAssignment.role === RoleName.VIEWER) {
      throw new ForbiddenException('Residents cannot change complaint status');
    }
    const allowedStatuses = ['Submitted', 'Under review', 'Assigned', 'In Progress', 'In progress', 'Escalated', 'Resolved', 'Verified', 'Rejected', 'Closed'];
    if (!allowedStatuses.includes(status)) throw new BadRequestException(`Unsupported complaint status: ${status}`);
    const c = await this.repo.findOne({ where: { id, deletedAt: IsNull() } });
    if (!c) throw new NotFoundException('Complaint not found');
    await this.assertComplaintAccess(user, c);
    if (status === 'Verified') {
      if (c.status !== 'Resolved') throw new BadRequestException('Only resolved complaints can be verified');
      if (![RoleName.SOCIETY_ADMIN, RoleName.ORGANISATION_ADMIN, RoleName.BUILDER_ADMIN, RoleName.SUBBUILDER_ADMIN, RoleName.DISTRIBUTOR_ADMIN, RoleName.SUPER_ADMIN].includes(user.activeAssignment.role as RoleName)) {
        throw new ForbiddenException('Only an authorized administrator may verify a resolution');
      }
    }
    if (assignedToUserId !== undefined && assignedToUserId !== null) {
      if (!this.assignmentRepo) throw new ForbiddenException('Staff assignment repository is unavailable');
      const target = await this.assignmentRepo.findOne({ where: { userId: assignedToUserId, societyId: c.societyId ?? undefined, deletedAt: IsNull(), isEnabled: true, role: RoleName.STAFF } });
      const technician = await this.assignmentRepo.findOne({ where: { userId: assignedToUserId, societyId: c.societyId ?? undefined, deletedAt: IsNull(), isEnabled: true, role: RoleName.TECHNICIAN } });
      if (!target && !technician) throw new ForbiddenException('Assigned user is not authorized for this Society');
    }
    const prev = c.status;
    c.status = status;
    if (resolutionNotes !== undefined) c.resolutionNotes = resolutionNotes;
    if (assignedToUserId !== undefined) c.assignedToUserId = assignedToUserId;
    c.updatedBy = user.username;
    const saved = await this.repo.save(c);
    await this.auditLogsService.log({
      userId: user.userId,
      userName: user.username,
      actionType: 'UPDATE_STATUS',
      entityType: 'complaint',
      entityId: saved.id,
      previousValues: { status: prev },
      updatedValues: { status: saved.status },
    });
    return saved;
  }

  async escalate(user: AuthUser, id: string, level: string) {
    if (user.activeAssignment.role === RoleName.VIEWER) {
      throw new ForbiddenException('Residents cannot escalate complaints');
    }
    const c = await this.repo.findOne({ where: { id, deletedAt: IsNull() } });
    if (!c) throw new NotFoundException('Complaint not found');
    await this.assertComplaintAccess(user, c);
    c.status = 'Escalated';
    c.escalationLevel = level || 'SAARK';
    c.updatedBy = user.username;
    const saved = await this.repo.save(c);
    await this.auditLogsService.log({
      userId: user.userId,
      userName: user.username,
      actionType: 'ESCALATE',
      entityType: 'complaint',
      entityId: saved.id,
      updatedValues: { status: saved.status, escalationLevel: saved.escalationLevel },
    });
    return saved;
  }

  private async assertPropertyAccess(
    user: AuthUser,
    societyId: string | null,
    towerId: string | null,
    flatId: string | null,
  ) {
    if (!societyId || !towerId || !flatId) {
      throw new BadRequestException('societyId, towerId, and flatId are required');
    }
    const tower = await this.towerRepo.findOne({ where: { id: towerId, societyId, deletedAt: IsNull() } });
    const flat = await this.flatRepo.findOne({ where: { id: flatId, towerId, deletedAt: IsNull() } });
    const society = await this.societyRepo.findOne({ where: { id: societyId, deletedAt: IsNull() } });
    if (!tower || !flat || !society) throw new BadRequestException('Complaint property relationship is invalid');
    if (user.activeAssignment.role === RoleName.VIEWER) {
      if (
        user.activeAssignment.societyId !== societyId ||
        user.activeAssignment.towerId !== towerId ||
        user.activeAssignment.flatId !== flatId
      ) {
        throw new ForbiddenException('Access denied to this property');
      }
      return;
    }
    ScopeHelper.assertSocietyAccess(user, society.id, society.organisationId, society.distributorId);
  }

  private async assertComplaintAccess(user: AuthUser, complaint: Complaint) {
    if (user.activeAssignment.role === RoleName.VIEWER) {
      if (complaint.residentId !== user.userId) throw new ForbiddenException('Access denied to this complaint');
      return;
    }
    if (!complaint.societyId) throw new ForbiddenException('Complaint has no society scope');
    if ((user.activeAssignment.role === RoleName.STAFF || user.activeAssignment.role === RoleName.TECHNICIAN) && user.activeAssignment.societyId !== complaint.societyId) {
      throw new ForbiddenException('Access denied to this Society complaint');
    }
    if (user.activeAssignment.role === RoleName.STAFF || user.activeAssignment.role === RoleName.TECHNICIAN) {
      if (!this.staffRepo) throw new ForbiddenException('Staff assignment repository is unavailable');
      const assignment = await this.staffRepo.findOne({ where: { userId: user.userId, societyId: complaint.societyId, role: user.activeAssignment.role, isEnabled: true, deletedAt: IsNull() } });
      if (!assignment) throw new ForbiddenException('Staff assignment is inactive');
      return;
    }
    const society = await this.societyRepo.findOne({ where: { id: complaint.societyId, deletedAt: IsNull() } });
    if (!society) throw new NotFoundException('Complaint society not found');
    ScopeHelper.assertSocietyAccess(user, society.id, society.organisationId, society.distributorId);
  }
}
