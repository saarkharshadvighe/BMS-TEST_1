import { Injectable, CanActivate, ExecutionContext, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ROLES_KEY } from '../decorators/roles.decorator';
import { RoleName } from '../enums/role.enum';
import { AuthUser } from '../decorators/current-user.decorator';

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const requiredRoles = this.reflector.getAllAndOverride<RoleName[]>(ROLES_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!requiredRoles || requiredRoles.length === 0) {
      return true;
    }
    const { user } = context.switchToHttp().getRequest<{ user: AuthUser }>();
    if (
      !user?.activeAssignment ||
      !user.workspace ||
      user.workspace.assignmentId !== user.activeAssignment.id ||
      user.workspace.role !== user.activeAssignment.role
    ) {
      throw new ForbiddenException('Access denied: no validated active workspace found');
    }

    const activeRole = user.activeAssignment.role as RoleName;
    if (
      activeRole === RoleName.SUPER_ADMIN &&
      user.workspace.portal === 'platform_admin'
    ) {
      return true;
    }
    const hasRole = requiredRoles.includes(activeRole);
    if (!hasRole) {
      throw new ForbiddenException('Insufficient role permissions');
    }
    return true;
  }
}
