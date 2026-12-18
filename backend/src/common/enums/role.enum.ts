export enum RoleName {
  SUPER_ADMIN = 'super_admin',
  DISTRIBUTOR_ADMIN = 'distributor_admin',
  ORGANISATION_ADMIN = 'organisation_admin',
  BUILDER_ADMIN = 'builder_admin',
  SUBBUILDER_ADMIN = 'subbuilder_admin',
  SOCIETY_ADMIN = 'society_admin',
  SOCIETY_HEAD = 'society_head',
  TECHNICIAN = 'technician',
  STAFF = 'staff',
  VIEWER = 'viewer',
}

export const ROLE_HIERARCHY: Record<RoleName, number> = {
  [RoleName.SUPER_ADMIN]: 100,
  [RoleName.DISTRIBUTOR_ADMIN]: 80,
  [RoleName.ORGANISATION_ADMIN]: 60,
  [RoleName.BUILDER_ADMIN]: 55,
  [RoleName.SUBBUILDER_ADMIN]: 45,
  [RoleName.SOCIETY_ADMIN]: 40,
  [RoleName.SOCIETY_HEAD]: 40,
  [RoleName.TECHNICIAN]: 25,
  [RoleName.STAFF]: 20,
  [RoleName.VIEWER]: 10,
};
