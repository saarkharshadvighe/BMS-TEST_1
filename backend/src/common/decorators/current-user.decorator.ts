import { createParamDecorator, ExecutionContext } from '@nestjs/common';

export interface AuthUser {
  userId: string;
  username: string;
  email: string;
  fullName: string;
  /** The only assignment effective for this authenticated request/session. */
  activeAssignment: AuthAssignment;
  /** Kept as a compatibility alias; contains the active assignment only. */
  assignments: AuthAssignment[];
  workspace: AuthWorkspace;
}

export interface AuthAssignment {
  id: string;
  role: string;
  distributorId: string | null;
  organisationId: string | null;
  builderId: string | null;
  societyId: string | null;
  towerId: string | null;
  flatId: string | null;
}

export interface AuthWorkspace extends AuthAssignment {
  portal: 'platform_admin' | 'distributor' | 'organisation' | 'builder' | 'society_head' | 'residential' | 'staff';
  assignmentId: string;
}

export const CurrentUser = createParamDecorator(
  (data: unknown, ctx: ExecutionContext): AuthUser => {
    const request = ctx.switchToHttp().getRequest();
    return request.user;
  },
);
