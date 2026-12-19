import { ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';

/** The only endpoints usable while a temporary password is still active. */
// Branding is read-only and lets the "Set your new password" screen show the right brand.
const PASSWORD_CHANGE_ALLOWED = new Set(['/auth/me', '/auth/change-password', '/distributors/workspace/branding']);

@Injectable()
export class JwtAuthGuard extends AuthGuard('jwt') {
  handleRequest<TUser = any>(err: any, user: any, info: any, context: ExecutionContext, status?: any): TUser {
    const authenticated = super.handleRequest(err, user, info, context, status) as any;
    if (authenticated?.mustChangePassword) {
      const req = context.switchToHttp().getRequest();
      const path = String(req?.originalUrl ?? req?.url ?? '').split('?')[0].replace(/\/+$/, '');
      if (!PASSWORD_CHANGE_ALLOWED.has(path)) {
        // Accounts created with a temporary password (Society Heads appointed
        // with credentials, residents added by a Society Head) must set their
        // own password first.
        throw new ForbiddenException({
          statusCode: 403,
          code: 'PASSWORD_CHANGE_REQUIRED',
          message: 'Set your new password before continuing.',
        });
      }
    }
    return authenticated;
  }
}
