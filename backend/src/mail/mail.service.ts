import { Injectable, Logger } from '@nestjs/common';
import * as nodemailer from 'nodemailer';

@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);
  private readonly transporter: nodemailer.Transporter;

  private getFrontendUrl(): string {
    return (process.env.FRONTEND_URL || 'http://127.0.0.1:8080').replace(/\/+$/, '');
  }

  constructor() {
    const host = process.env.SMTP_HOST || '127.0.0.1';
    const port = Number(process.env.SMTP_PORT || 1025);
    const secure = process.env.SMTP_SECURE === 'true';

    this.transporter = nodemailer.createTransport({
      host,
      port,
      secure,
      ...(process.env.SMTP_USER && process.env.SMTP_PASS
        ? {
            auth: {
              user: process.env.SMTP_USER,
              pass: process.env.SMTP_PASS,
            },
          }
        : {}),
    });
  }

  async sendResidentCode(email: string, code: string) {
    const delivery = await this.transporter.sendMail({
      from: { name: 'Resident verification', address: process.env.MAIL_FROM_ADDRESS || 'no-reply@localhost' },
      to: { name: '', address: email },
      subject: 'Verify your resident membership',
      text: 'Your verification code is ' + code + '. It expires in 30 minutes. If you did not request this, ignore this message.',
    });
    if (!delivery.accepted?.length) throw new Error('Verification mail not accepted');
  }

  // ---------------------------------------------------------------------------
  // Resident module notifications. Every call retries (3 attempts) and returns a
  // result instead of throwing, so a mail failure never undoes saved data.
  // ---------------------------------------------------------------------------

  static escape(value: unknown): string {
    return String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  private async deliverWithRetry(
    message: { to: string; subject: string; html: string; text: string; brandName?: string },
    attempts = 3,
  ): Promise<{ sent: boolean; error?: string }> {
    const fromAddr = process.env.MAIL_FROM_ADDRESS || 'no-reply@localhost';
    const fromName = (message.brandName || process.env.MAIL_FROM_NAME || 'SAARK BMS').replace(/"/g, '');
    let lastError = 'SMTP delivery failed';
    for (let i = 0; i < attempts; i++) {
      try {
        const delivery = await this.transporter.sendMail({
          from: `"${fromName}" <${fromAddr}>`,
          to: message.to,
          subject: message.subject,
          html: message.html,
          text: message.text,
        });
        if (delivery.accepted?.length) return { sent: true };
        lastError = 'Mail not accepted by the server';
      } catch (err: any) {
        lastError = err?.message || lastError;
      }
      if (i < attempts - 1) await new Promise((r) => setTimeout(r, 500 * (i + 1)));
    }
    // Log the failure without the recipient address or message content.
    this.logger.error(`Mail delivery failed after ${attempts} attempts: ${message.subject} (${lastError})`);
    return { sent: false, error: lastError };
  }

  private layout(brandName: string, heading: string, bodyHtml: string, action?: { label: string; url: string }) {
    const e = MailService.escape;
    return `<!DOCTYPE html>
<html><body style="margin:0;padding:0;background:#F1F5F9;font-family:Arial,Helvetica,sans-serif;">
<table width="100%" cellpadding="0" cellspacing="0" style="padding:24px 12px;"><tr><td align="center">
<table width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#FFFFFF;border-radius:12px;overflow:hidden;border:1px solid #E2E8F0;">
<tr><td style="background:#0B202D;padding:20px 28px;color:#FFFFFF;"><h1 style="margin:0;font-size:20px;color:#5EEAD4;">${e(brandName)}</h1></td></tr>
<tr><td style="padding:28px;color:#1E293B;font-size:14px;line-height:1.6;">
<h2 style="margin-top:0;color:#0B202D;font-size:18px;">${e(heading)}</h2>
${bodyHtml}
${action ? `<p style="text-align:center;margin:28px 0;"><a href="${e(action.url)}" style="background:#0D9488;color:#FFFFFF;text-decoration:none;padding:12px 28px;border-radius:8px;font-weight:bold;display:inline-block;">${e(action.label)}</a></p>` : ''}
<p style="font-size:12px;color:#64748B;">This is an automated message. Please do not reply.</p>
</td></tr></table></td></tr></table></body></html>`;
  }

  /** New resident request → Society Head. Links to the signed-in approval panel only. */
  async sendResidentApprovalRequest(params: {
    to: string;
    brandName: string;
    residentEmail: string;
    societyName: string;
    towerName: string;
    flatNumber: string;
    requestId: string;
    requestedAt: Date;
  }) {
    const e = MailService.escape;
    const url = `${this.getFrontendUrl()}/#/society-head`;
    const rows: Array<[string, string]> = [
      ['Resident email', params.residentEmail],
      ['Society', params.societyName],
      ['Tower / building', params.towerName],
      ['Flat', params.flatNumber],
      ['Request ID', params.requestId],
      ['Registration date', params.requestedAt.toISOString().replace('T', ' ').slice(0, 16) + ' UTC'],
    ];
    const table = `<table cellpadding="6" style="border-collapse:collapse;font-size:14px;">${rows
      .map(([k, v]) => `<tr><td style="color:#64748B;">${e(k)}</td><td><strong>${e(v)}</strong></td></tr>`)
      .join('')}</table>`;
    const html = this.layout(
      params.brandName,
      'New resident registration',
      `<p>A new resident has verified their email and requested access to <strong>${e(params.societyName)}</strong>.</p>${table}
<p>Sign in to the Society Head panel to approve or reject this request. For security, requests can only be decided after signing in.</p>`,
      { label: 'Open approval panel', url },
    );
    const text = `A new resident has requested access to ${params.societyName}.\n${rows.map(([k, v]) => `${k}: ${v}`).join('\n')}\nSign in to approve or reject: ${url}`;
    return this.deliverWithRetry({
      to: params.to,
      brandName: params.brandName,
      subject: `New Resident Registration Approval Required – ${params.brandName}`,
      html,
      text,
    });
  }

  /** Approval or rejection → resident. */
  async sendResidentDecision(params: {
    to: string;
    brandName: string;
    approved: boolean;
    societyName: string;
    flatNumber: string;
    reason?: string | null;
  }) {
    const e = MailService.escape;
    const url = `${this.getFrontendUrl()}/#/`;
    const body = params.approved
      ? `<p>Your registration for flat <strong>${e(params.flatNumber)}</strong> at <strong>${e(params.societyName)}</strong> has been approved.</p><p>You can now sign in to your resident account with your email and password.</p>`
      : `<p>Your registration for flat <strong>${e(params.flatNumber)}</strong> at <strong>${e(params.societyName)}</strong> was not approved.</p>${
          params.reason ? `<p><strong>Reason:</strong> ${e(params.reason)}</p>` : ''
        }<p>If you think this is a mistake, please contact your society office.</p>`;
    const html = this.layout(
      params.brandName,
      params.approved ? 'Registration approved' : 'Registration not approved',
      body,
      params.approved ? { label: 'Sign in', url } : undefined,
    );
    const text = params.approved
      ? `Your registration for flat ${params.flatNumber} at ${params.societyName} has been approved. Sign in: ${url}`
      : `Your registration for flat ${params.flatNumber} at ${params.societyName} was not approved.${params.reason ? ` Reason: ${params.reason}` : ''}`;
    return this.deliverWithRetry({
      to: params.to,
      brandName: params.brandName,
      subject: params.approved
        ? `Your resident registration is approved – ${params.brandName}`
        : `Your resident registration was not approved – ${params.brandName}`,
      html,
      text,
    });
  }

  /** Forgot password → one-time code. */
  async sendPasswordResetCode(params: { to: string; code: string; brandName?: string }) {
    const brandName = params.brandName || process.env.MAIL_FROM_NAME || 'SAARK BMS';
    const e = MailService.escape;
    const html = this.layout(
      brandName,
      'Reset your password',
      `<p>Use this code to reset your password:</p><p style="font-size:26px;font-weight:bold;letter-spacing:6px;">${e(params.code)}</p><p>The code expires in 15 minutes and can be used once. If you did not ask to reset your password, ignore this email; your password stays the same.</p>`,
    );
    return this.deliverWithRetry({
      to: params.to,
      brandName,
      subject: `Password reset code – ${brandName}`,
      html,
      text: `Your password reset code is ${params.code}. It expires in 15 minutes. If you did not ask for this, ignore this email.`,
    });
  }

  async sendDistributorApprovalEmail(params: {
    to: string;
    contactName: string;
    companyName: string;
    referenceNumber: string;
    distributorId: string;
    token: string;
  }): Promise<{ sent: boolean; error?: string }> {
    const fromAddr = process.env.MAIL_FROM_ADDRESS || 'no-reply@localhost';
    const fromName = process.env.MAIL_FROM_NAME || 'SAARK BMS';
    const activationUrl = `${this.getFrontendUrl()}/#/activate-account?token=${params.token}`;

    const html = `
<!DOCTYPE html>
<html>
<body style="margin:0;padding:0;background:#F1F5F9;font-family:Arial,Helvetica,sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="padding:32px 16px;">
    <tr>
      <td align="center">
        <table width="600" cellpadding="0" cellspacing="0" style="background:#FFFFFF;border-radius:12px;overflow:hidden;border:1px solid #E2E8F0;">
          <tr>
            <td style="background:#0B202D;padding:24px 32px;color:#FFFFFF;">
              <h1 style="margin:0;font-size:20px;color:#5EEAD4;">SAARK BMS</h1>
              <p style="margin:4px 0 0;font-size:13px;color:#CBD5E1;">Intelligent Buildings. Connected Communities.</p>
            </td>
          </tr>
          <tr>
            <td style="padding:32px;color:#1E293B;font-size:14px;line-height:1.6;">
              <h2 style="margin-top:0;color:#0B202D;">Your SAARK Distributor Application Has Been Approved</h2>
              <p>Dear ${params.contactName},</p>
              <p>We are pleased to inform you that your application to become an authorised SAARK BMS distributor has been approved.</p>
              <table width="100%" cellpadding="8" cellspacing="0" style="background:#F8FAFC;border:1px solid #E2E8F0;border-radius:8px;margin:16px 0;font-size:13px;">
                <tr><td><strong>Company:</strong></td><td>${params.companyName}</td></tr>
                <tr><td><strong>Application Reference:</strong></td><td>${params.referenceNumber}</td></tr>
                <tr><td><strong>Distributor ID:</strong></td><td>${params.distributorId}</td></tr>
                <tr><td><strong>Registered Email:</strong></td><td>${params.to}</td></tr>
                <tr><td><strong>Account Status:</strong></td><td>Approved — Awaiting Activation</td></tr>
              </table>
              <p>Please activate your account using the secure button below and create your password to access your distributor workspace.</p>
              <p style="text-align:center;margin:28px 0;">
                <a href="${activationUrl}" style="background:#0D9488;color:#FFFFFF;text-decoration:none;padding:12px 28px;border-radius:8px;font-weight:bold;display:inline-block;">Activate Your Account</a>
              </p>
              <p style="font-size:12px;color:#64748B;">This activation link expires in 7 days and can only be used once.</p>
            </td>
          </tr>
          <tr>
            <td style="background:#F8FAFC;padding:16px 32px;font-size:12px;color:#64748B;border-top:1px solid #E2E8F0;">
              SAARK Exploration Pvt. Ltd. • Need help? Contact support@saark.local
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

    try {
      await this.transporter.sendMail({
        from: `"${fromName}" <${fromAddr}>`,
        to: params.to,
        subject: 'Your SAARK Distributor Application Has Been Approved',
        html,
      });
      return { sent: true };
    } catch (err: any) {
      this.logger.error(`Failed to send approval email to ${params.to}: ${err?.message}`);
      return { sent: false, error: err?.message || 'SMTP delivery failed' };
    }
  }

  async sendSocietyHeadInvitationEmail(params: {
    to: string;
    fullName: string;
    societyName: string;
    societyCode: string;
    token: string;
  }): Promise<{ sent: boolean; error?: string }> {
    const fromAddr = process.env.MAIL_FROM_ADDRESS || 'no-reply@localhost';
    const fromName = process.env.MAIL_FROM_NAME || 'SAARK BMS';
    const activationUrl = `${this.getFrontendUrl()}/#/activate-account?token=${params.token}`;

    const html = `
<!DOCTYPE html>
<html>
<body style="margin:0;padding:0;background:#F1F5F9;font-family:Arial,Helvetica,sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="padding:32px 16px;">
    <tr>
      <td align="center">
        <table width="600" cellpadding="0" cellspacing="0" style="background:#FFFFFF;border-radius:12px;overflow:hidden;border:1px solid #E2E8F0;">
          <tr>
            <td style="background:#0B202D;padding:24px 32px;color:#FFFFFF;">
              <h1 style="margin:0;font-size:20px;color:#5EEAD4;">SAARK BMS</h1>
              <p style="margin:4px 0 0;font-size:13px;color:#CBD5E1;">Society Head Account Invitation</p>
            </td>
          </tr>
          <tr>
            <td style="padding:32px;color:#1E293B;font-size:14px;line-height:1.6;">
              <h2 style="margin-top:0;color:#0B202D;">SAARK BMS — Society Head Account Invitation</h2>
              <p>Dear ${params.fullName},</p>
              <p>You have been appointed as <strong>Society Head</strong> for <strong>${params.societyName}</strong>.</p>
              <p><strong>Society Code:</strong> ${params.societyCode}</p>
              <p style="text-align:center;margin:28px 0;">
                <a href="${activationUrl}" style="background:#0D9488;color:#FFFFFF;text-decoration:none;padding:12px 28px;border-radius:8px;font-weight:bold;display:inline-block;">Activate Your Account</a>
              </p>
              <p style="font-size:12px;color:#64748B;">This activation link expires in 24 hours and can only be used once.</p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

    try {
      await this.transporter.sendMail({
        from: `"${fromName}" <${fromAddr}>`,
        to: params.to,
        subject: 'SAARK BMS — Society Head Account Invitation',
        html,
      });
      return { sent: true };
    } catch (err: any) {
      this.logger.error(`Failed to send Society Head invite to ${params.to}: ${err?.message}`);
      return { sent: false, error: err?.message || 'SMTP delivery failed' };
    }
  }

  async sendOrganisationInvitationEmail(params: {
    to: string;
    fullName: string;
    organisationName: string;
    token: string;
    role?: string;
    workspaceName?: string;
    brandName?: string;
  }): Promise<{ sent: boolean; error?: string }> {
    const fromAddr = process.env.MAIL_FROM_ADDRESS || 'no-reply@localhost';
    const fromName = process.env.MAIL_FROM_NAME || 'SAARK BMS';
    const activationUrl = `${this.getFrontendUrl()}/#/activate-account?token=${params.token}`;
    const roleLabel = ({
      organisation_admin: 'Organisation Administrator',
      builder_admin: 'Builder Administrator',
      subbuilder_admin: 'Sub-builder Administrator',
      society_admin: 'Society Head',
      staff: 'Staff member',
      technician: 'Technician',
    } as Record<string, string>)[params.role ?? 'organisation_admin'] ?? 'Administrator';
    const workspaceName = params.workspaceName ?? params.organisationName;
    const brandName = params.brandName ?? 'SAARK BMS';
    const html = `
<!DOCTYPE html><html><body style="margin:0;padding:0;background:#F1F5F9;font-family:Arial,Helvetica,sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="padding:32px 16px"><tr><td align="center">
    <table width="600" cellpadding="0" cellspacing="0" style="background:#FFF;border-radius:12px;border:1px solid #E2E8F0">
      <tr><td style="background:#0B202D;padding:24px 32px;color:#FFF"><h1 style="margin:0;color:#5EEAD4">${brandName}</h1><p>${roleLabel} invitation</p></td></tr>
      <tr><td style="padding:32px;color:#1E293B;font-size:14px;line-height:1.6"><h2>Activate your Organisation workspace</h2>
        <p>Dear ${params.fullName},</p><p>You have been invited as <strong>${roleLabel}</strong> to <strong>${workspaceName}</strong>.</p>
        <p style="text-align:center;margin:28px 0"><a href="${activationUrl}" style="background:#0D9488;color:#FFF;text-decoration:none;padding:12px 28px;border-radius:8px;font-weight:bold;display:inline-block">Activate Your Account</a></p>
        <p style="font-size:12px;color:#64748B">This activation link expires in 24 hours and can only be used once.</p>
      </td></tr>
    </table>
  </td></tr></table>
</body></html>`;
    try {
      await this.transporter.sendMail({
        from: `"${fromName}" <${fromAddr}>`,
        to: params.to,
        subject: `${brandName} — ${workspaceName} ${roleLabel} Invitation`,
        html,
      });
      return { sent: true };
    } catch (err: any) {
      this.logger.error(`Failed to send Organisation invite to ${params.to}: ${err?.message}`);
      return { sent: false, error: err?.message || 'SMTP delivery failed' };
    }
  }
}
