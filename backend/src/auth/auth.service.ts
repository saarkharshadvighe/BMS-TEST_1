import { Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import * as bcrypt from 'bcryptjs';
import { User } from '../users/entities/user.entity';
import { AuditLogsService } from '../audit-logs/audit-logs.service';

@Injectable()
export class AuthService {
  constructor(
    @InjectRepository(User)
    private readonly userRepo: Repository<User>,
    private readonly jwtService: JwtService,
    private readonly auditLogsService: AuditLogsService,
  ) {}

  async login(usernameOrEmail: string, password: string) {
    const user = await this.userRepo
      .createQueryBuilder('user')
      .leftJoinAndSelect('user.assignments', 'assignments')
      .where('user.username = :ue OR user.email = :ue', { ue: usernameOrEmail })
      .andWhere('user.deletedAt IS NULL')
      .getOne();

    if (!user || !user.isEnabled) {
      throw new UnauthorizedException('Invalid credentials or account disabled');
    }

    const valid = await bcrypt.compare(password, user.passwordHash);
    if (!valid) {
      throw new UnauthorizedException('Invalid credentials');
    }

    const payload = {
      sub: user.id,
      username: user.username,
      email: user.email,
      fullName: user.fullName,
      assignments: (user.assignments || [])
        .filter((a) => a.isEnabled && !a.deletedAt)
        .map((a) => ({
          id: a.id,
          role: a.role,
          distributorId: a.distributorId,
          organisationId: a.organisationId,
          societyId: a.societyId,
          towerId: a.towerId,
        })),
    };

    const accessToken = this.jwtService.sign(payload);

    await this.auditLogsService.log({
      userId: user.id,
      userName: user.username,
      actionType: 'LOGIN',
      entityType: 'user',
      entityId: user.id,
      updatedValues: { username: user.username },
    });

    return {
      accessToken,
      user: {
        id: user.id,
        fullName: user.fullName,
        email: user.email,
        username: user.username,
        contactNumber: user.contactNumber,
        assignments: payload.assignments,
      },
    };
  }
}
