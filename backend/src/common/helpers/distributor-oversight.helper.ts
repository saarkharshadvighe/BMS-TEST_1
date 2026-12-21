import { ForbiddenException } from '@nestjs/common';
import { AuthUser } from '../decorators/current-user.decorator';
import { RoleName } from '../enums/role.enum';

/**
 * The Distributor onboards and oversees its network; it does not build it.
 * It adds Organisations and Builders only through Invite Administrator
 * (POST /admin/invitations/create-business-with-admin) and can edit only its
 * own top-level businesses. Everything below them (sub-businesses, builders
 * under an organisation, societies, towers, flats, Heads, residents) belongs
 * to the Organisation / Builder / Society Head that owns it.
 *
 * Applied at the HTTP layer (controllers and @Roles), so services keep their
 * own scope rules unchanged.
 */
export function isDistributorOversight(user: AuthUser | null | undefined): boolean {
  return user?.activeAssignment?.role === RoleName.DISTRIBUTOR_ADMIN;
}

export const DISTRIBUTOR_ADD_BUSINESS_MESSAGE =
  'The Distributor adds Organisations and Builders only through Invite Administrator (business and administrator together).';

export const DISTRIBUTOR_VIEW_ONLY_MESSAGE =
  'The Distributor has view-only access below its own Organisations and Builders. Their administrators manage this.';

export function assertDistributorMayCreateBusiness(user: AuthUser | null | undefined): void {
  if (isDistributorOversight(user)) throw new ForbiddenException(DISTRIBUTOR_ADD_BUSINESS_MESSAGE);
}
