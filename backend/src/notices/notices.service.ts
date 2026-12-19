import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common'; import { InjectRepository } from '@nestjs/typeorm'; import { IsNull, Repository } from 'typeorm'; import { SocietyNotice } from './entities/society-notice.entity'; import { Society } from '../societies/entities/society.entity'; import { AuthUser } from '../common/decorators/current-user.decorator'; import { RoleName } from '../common/enums/role.enum'; import { ScopeHelper } from '../common/helpers/scope.helper'; import { AuditLogsService } from '../audit-logs/audit-logs.service';
@Injectable() export class NoticesService { constructor(@InjectRepository(SocietyNotice) private readonly repo: Repository<SocietyNotice>, @InjectRepository(Society) private readonly societies: Repository<Society>, private readonly audit: AuditLogsService) {}
  private async society(user: AuthUser, id: string) { const s = await this.societies.findOne({ where: { id, deletedAt: IsNull() } }); if (!s) throw new NotFoundException('Society not found'); ScopeHelper.assertSocietyAccess(user, id, s.organisationId, s.distributorId, s.builderId); return s; }
  async list(user: AuthUser, societyId: string) { if (user.activeAssignment.role === RoleName.VIEWER) {
      // Residential JWTs require an approved membership. Never widen the shared admin scope.
      if (!societyId || user.activeAssignment.societyId !== societyId || !user.activeAssignment.flatId) {
        throw new ForbiddenException('Access denied to this society');
      }
      return this.repo.createQueryBuilder('notice')
        .select(['notice.id', 'notice.title', 'notice.body', 'notice.publishedAt'])
        .where('notice.societyId = :societyId AND notice.deletedAt IS NULL', { societyId })
        .andWhere('notice.status = :status AND notice.publishedAt <= :now', { status: 'Published', now: new Date() })
        .andWhere('(notice.expiresAt IS NULL OR notice.expiresAt > :now)')
        .orderBy('notice.publishedAt', 'DESC').getMany();
    }
    const s = await this.society(user, societyId); const rows = await this.repo.find({ where: { societyId: s.id, deletedAt: IsNull(), status: 'Published' }, order: { publishedAt: 'DESC' } }); return rows; }
  async create(user: AuthUser, dto: any) { if (!dto.title || !dto.body || !dto.societyId) throw new BadRequestException('societyId, title and body are required'); const s = await this.society(user, dto.societyId); if ([RoleName.VIEWER, RoleName.STAFF, RoleName.TECHNICIAN].includes(user.activeAssignment.role as RoleName)) throw new ForbiddenException('This role cannot publish notices'); const row = await this.repo.save(this.repo.create({ societyId: s.id, authorUserId: user.userId, title: dto.title, body: dto.body, status: dto.status === 'Published' ? 'Published' : 'Draft', publishedAt: dto.status === 'Published' ? new Date() : null, expiresAt: dto.expiresAt ? new Date(dto.expiresAt) : null })); await this.audit.log({ userId: user.userId, userName: user.username, actionType: 'CREATE', entityType: 'society_notice', entityId: row.id, societyId: s.id, updatedValues: row }); return row; }
}
