export enum RoleName {
  SUPER_ADMIN = 'super_admin',
  DISTRIBUTOR_ADMIN = 'distributor_admin',
  ORGANISATION_ADMIN = 'organisation_admin',
  SOCIETY_ADMIN = 'society_admin',
  VIEWER = 'viewer',
}

export const ROLE_HIERARCHY: Record<RoleName, number> = {
  [RoleName.SUPER_ADMIN]: 100,
  [RoleName.DISTRIBUTOR_ADMIN]: 80,
  [RoleName.ORGANISATION_ADMIN]: 60,
  [RoleName.SOCIETY_ADMIN]: 40,
  [RoleName.VIEWER]: 10,
};
