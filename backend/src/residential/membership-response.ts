import { ResidentMembership } from './entities/resident-membership.entity';

/**
 * Explicit, allow-listed membership fields for API responses.
 * Never spread a ResidentMembership entity into a response: it carries
 * email-verification secrets (code hash and expiry) and audit internals.
 */
export function toSafeMembership(m: ResidentMembership) {
  return {
    id: m.id,
    userId: m.userId,
    societyId: m.societyId,
    towerId: m.towerId,
    flatId: m.flatId,
    floorNumber: m.floorNumber,
    flatNumber: m.flatNumber,
    residentType: m.residentType,
    emailVerified: m.emailVerified,
    status: m.status,
    approvedBy: m.approvedBy ?? null,
    approvedAt: m.approvedAt ?? null,
    rejectionReason: m.rejectionReason ?? null,
    createdAt: m.createdAt,
    updatedAt: m.updatedAt,
  };
}

export type SafeMembership = ReturnType<typeof toSafeMembership>;
