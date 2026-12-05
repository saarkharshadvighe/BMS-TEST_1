import { createParamDecorator, ExecutionContext } from '@nestjs/common';

export interface AuthUser {
  userId: string;
  username: string;
  email: string;
  fullName: string;
  assignments: {
    id: string;
    role: string;
    distributorId: string | null;
    organisationId: string | null;
    societyId: string | null;
    towerId: string | null;
  }[];
}

export const CurrentUser = createParamDecorator(
  (data: unknown, ctx: ExecutionContext): AuthUser => {
    const request = ctx.switchToHttp().getRequest();
    return request.user;
  },
);
