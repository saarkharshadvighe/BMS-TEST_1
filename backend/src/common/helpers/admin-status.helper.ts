export interface AdminStatusResult {
  adminStatus:
    | 'disabled'
    | 'replacement_pending'
    | 'active'
    | 'not_sent'
    | 'invited'
    | 'expired'
    | 'none';
  sentAt?: Date | null;
  adminName?: string | null;
  adminEmail?: string | null;
  inviteeEmail?: string | null;
  latestInvitationId?: string | null;
}

export function computeBusinessAdminStatus(params: {
  isEnabled: boolean;
  activeAdmin?: { fullName?: string | null; email?: string | null } | null;
  latestPendingInvitation?: {
    id?: string | null;
    email?: string | null;
    emailSendStatus?: string | null;
    lastSentAt?: Date | null;
    createdAt?: Date | null;
    expiresAt: Date;
  } | null;
  now?: Date;
}): AdminStatusResult {
  const { isEnabled, activeAdmin, latestPendingInvitation, now = new Date() } = params;
  if (!isEnabled) {
    return { adminStatus: 'disabled' };
  }
  if (activeAdmin && latestPendingInvitation) {
    return {
      adminStatus: 'replacement_pending',
      adminName: activeAdmin.fullName ?? null,
      adminEmail: activeAdmin.email ?? null,
      inviteeEmail: latestPendingInvitation.email ?? null,
    };
  }
  if (activeAdmin) {
    return {
      adminStatus: 'active',
      adminName: activeAdmin.fullName ?? null,
      adminEmail: activeAdmin.email ?? null,
    };
  }
  if (latestPendingInvitation) {
    if (latestPendingInvitation.emailSendStatus === 'failed') {
      return {
        adminStatus: 'not_sent',
        inviteeEmail: latestPendingInvitation.email ?? null,
        latestInvitationId: latestPendingInvitation.id ?? null,
      };
    }
    if (new Date(latestPendingInvitation.expiresAt) > now) {
      return {
        adminStatus: 'invited',
        sentAt: latestPendingInvitation.lastSentAt ?? latestPendingInvitation.createdAt ?? null,
        inviteeEmail: latestPendingInvitation.email ?? null,
        latestInvitationId: latestPendingInvitation.id ?? null,
      };
    }
    return {
      adminStatus: 'expired',
      inviteeEmail: latestPendingInvitation.email ?? null,
      latestInvitationId: latestPendingInvitation.id ?? null,
    };
  }
  return { adminStatus: 'none' };
}
