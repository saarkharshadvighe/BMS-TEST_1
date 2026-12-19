import { Injectable, Logger } from '@nestjs/common';
import * as nodemailer from 'nodemailer';
import { mailFromAddress } from '../common/config/required-env';

@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);
  private readonly transporter: nodemailer.Transporter;
  /** Messages captured by the in-memory test transport (tests only; never used with SMTP). */
  static readonly testOutbox: Array<{ to: string[]; subject?: string; text?: string; html?: string }> = [];

  private getFrontendUrl(): string {
    return (process.env.FRONTEND_URL || 'http://127.0.0.1:8080').replace(/\/+$/, '');
  }

  constructor() {
    // Automated tests set MAIL_TRANSPORT=test (test/helpers/test-env.cjs):
    // messages are accepted in memory and never reach an SMTP server or Mailpit.
    // Unset in development and production, which keep using SMTP below.
    if (process.env.MAIL_TRANSPORT === 'test') {
      this.transporter = nodemailer.createTransport({
        name: 'in-memory-test',
        version: '1',
        send: (mail: any, callback: (err: Error | null, info?: any) => void) => {
          const envelope = mail.message.getEnvelope();
          MailService.testOutbox.push({ to: envelope.to, subject: mail.data?.subject, text: mail.data?.text, html: mail.data?.html });
          callback(null, { envelope, messageId: `test-${Date.now()}`, accepted: envelope.to, rejected: [] });
        },
      } as any);
      return;
    }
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
      from: { name: 'Resident verification', address: mailFromAddress() },
      to: { name: '', address: email },
      subject: 'Verify your resident membership',
      text: 'Your verification code is ' + code + '. It expires in 30 minutes. If you did not request this, ignore this message.',
    });
    if (!delivery.accepted?.length) throw new Error('Verification mail not accepted');
  }

  async sendDistributorApprovalEmail(params: {
    to: string;
    contactName: string;
    companyName: string;
    referenceNumber: string;
    distributorId: string;
    token: string;
  }): Promise<{ sent: boolean; error?: string }> {
    const fromAddr = mailFromAddress();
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
              <p style="font-size:12px;color:#64748B;">This activation link expires in 24 hours and can only be used once.</p>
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

  /** Society Head sign-in page (hash route handled by the Flutter app). */
  societyHeadLoginUrl(): string {
    return `${this.getFrontendUrl()}/#/society-head`;
  }

  /**
   * Society Head appointed with credentials (or a password reset): login email,
   * temporary password, society name/code and the Society Head login URL.
   * The password appears only in the message body; errors log the recipient only.
   */
  async sendSocietyHeadCredentialsEmail(params: {
    to: string;
    fullName: string;
    societyName: string;
    societyCode: string;
    temporaryPassword: string;
    /** Distributor brand inside a network; SAARK BMS otherwise. */
    brandName?: string;
    reset?: boolean;
  }): Promise<{ sent: boolean; error?: string }> {
    const brand = params.brandName || 'SAARK BMS';
    const fromName = params.brandName ? `${params.brandName} via SAARK BMS` : process.env.MAIL_FROM_NAME || 'SAARK BMS';
    const loginUrl = this.societyHeadLoginUrl();
    const esc = (v: string) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
    const heading = params.reset ? 'Your Society Head password was reset' : 'Your Society Head account';
    const intro = params.reset
      ? `A new temporary password was issued for your Society Head account for ${params.societyName}.`
      : `You have been appointed Society Head for ${params.societyName}.`;
    const subject = `${brand} — ${heading}`;
    const text = [
      `Dear ${params.fullName},`,
      '',
      intro,
      '',
      `Society: ${params.societyName}`,
      `Society code: ${params.societyCode}`,
      `Login email: ${params.to}`,
      `Temporary password: ${params.temporaryPassword}`,
      `Sign in: ${loginUrl}`,
      '',
      'You will be asked to set your own password the first time you sign in.',
      'If you did not expect this message, contact your builder or organisation.',
    ].join('\n');
    const html = `
<!DOCTYPE html>
<html>
<body style="margin:0;padding:0;background:#F1F5F9;font-family:Arial,Helvetica,sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="padding:32px 16px;"><tr><td align="center">
    <table width="600" cellpadding="0" cellspacing="0" style="background:#FFFFFF;border-radius:12px;overflow:hidden;border:1px solid #E2E8F0;">
      <tr><td style="background:#0B202D;padding:24px 32px;color:#FFFFFF;">
        <h1 style="margin:0;font-size:20px;color:#5EEAD4;">${esc(brand)}</h1>
        <p style="margin:4px 0 0;font-size:13px;color:#CBD5E1;">${esc(heading)}</p>
      </td></tr>
      <tr><td style="padding:32px;color:#1E293B;font-size:14px;line-height:1.6;">
        <p>Dear ${esc(params.fullName)},</p>
        <p>${esc(intro)}</p>
        <table cellpadding="6" cellspacing="0" style="border:1px solid #E2E8F0;border-radius:8px;margin:16px 0;font-size:14px;">
          <tr><td style="color:#64748B;">Society</td><td><strong>${esc(params.societyName)}</strong></td></tr>
          <tr><td style="color:#64748B;">Society code</td><td><strong>${esc(params.societyCode)}</strong></td></tr>
          <tr><td style="color:#64748B;">Login email</td><td><strong>${esc(params.to)}</strong></td></tr>
          <tr><td style="color:#64748B;">Temporary password</td><td><strong style="font-family:monospace;">${esc(params.temporaryPassword)}</strong></td></tr>
        </table>
        <p style="text-align:center;margin:28px 0;">
          <a href="${loginUrl}" style="background:#0D9488;color:#FFFFFF;text-decoration:none;padding:12px 28px;border-radius:8px;font-weight:bold;display:inline-block;">Sign in as Society Head</a>
        </p>
        <p style="font-size:12px;color:#64748B;">You will be asked to set your own password the first time you sign in. Sign-in page: ${loginUrl}</p>
      </td></tr>
    </table>
  </td></tr></table>
</body>
</html>`;
    try {
      await this.transporter.sendMail({ from: `"${fromName}" <${mailFromAddress()}>`, to: params.to, subject, text, html });
      return { sent: true };
    } catch (err: any) {
      this.logger.error(`Failed to send Society Head credentials to ${params.to}: ${err?.message}`);
      return { sent: false, error: err?.message || 'SMTP delivery failed' };
    }
  }

  /** Resident added directly by a Society Head: login email, temporary password and sign-in link. */
  async sendResidentCredentialsEmail(params: {
    to: string;
    fullName: string;
    societyName: string;
    flatLabel: string;
    temporaryPassword: string;
    /** Distributor brand inside a network, otherwise "SAARK Living". */
    brandName: string;
  }): Promise<{ sent: boolean; error?: string }> {
    const loginUrl = `${this.getFrontendUrl()}/#/`;
    const text = [
      `Dear ${params.fullName},`,
      '',
      `Your Society Head added you as a resident of ${params.societyName} (${params.flatLabel}).`,
      '',
      `Login email: ${params.to}`,
      `Temporary password: ${params.temporaryPassword}`,
      `Sign in: ${loginUrl} (choose Resident)`,
      '',
      'You will be asked to set your own password the first time you sign in.',
    ].join('\n');
    try {
      await this.transporter.sendMail({
        from: `"${params.brandName}" <${mailFromAddress()}>`,
        to: params.to,
        subject: `${params.brandName} — Your resident account`,
        text,
      });
      return { sent: true };
    } catch (err: any) {
      this.logger.error(`Failed to send resident credentials to ${params.to}: ${err?.message}`);
      return { sent: false, error: err?.message || 'SMTP delivery failed' };
    }
  }

  async sendSocietyHeadInvitationEmail(params: {
    to: string;
    fullName: string;
    societyName: string;
    societyCode: string;
    token: string;
    /** Distributor brand for societies inside a Distributor network; omitted for independent networks. */
    brandName?: string;
  }): Promise<{ sent: boolean; error?: string }> {
    const fromAddr = mailFromAddress();
    const brand = params.brandName || 'SAARK BMS';
    const fromName = params.brandName ? `${params.brandName} via SAARK BMS` : process.env.MAIL_FROM_NAME || 'SAARK BMS';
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
              <h1 style="margin:0;font-size:20px;color:#5EEAD4;">${brand}</h1>
              <p style="margin:4px 0 0;font-size:13px;color:#CBD5E1;">Society Head Account Invitation</p>
            </td>
          </tr>
          <tr>
            <td style="padding:32px;color:#1E293B;font-size:14px;line-height:1.6;">
              <h2 style="margin-top:0;color:#0B202D;">${brand} — Society Head Account Invitation</h2>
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
        subject: `${brand} — Society Head Account Invitation`,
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
    const fromAddr = mailFromAddress();
    const brandName = params.brandName ?? 'SAARK BMS';
    const fromName = `${brandName} via SAARK BMS`;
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
    const html = `
<!DOCTYPE html><html><body style="margin:0;padding:0;background:#F1F5F9;font-family:Arial,Helvetica,sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="padding:32px 16px"><tr><td align="center">
    <table width="600" cellpadding="0" cellspacing="0" style="background:#FFF;border-radius:12px;border:1px solid #E2E8F0">
      <tr><td style="background:#0B202D;padding:24px 32px;color:#FFF"><h1 style="margin:0;color:#5EEAD4">${brandName}</h1><p>${roleLabel} invitation</p></td></tr>
      <tr><td style="padding:32px;color:#1E293B;font-size:14px;line-height:1.6"><h2>You've been invited to manage ${workspaceName}</h2>
        <p>Dear ${params.fullName},</p><p>${brandName} has invited you to join <strong>${workspaceName}</strong> as <strong>${roleLabel}</strong>.</p>
        <p style="text-align:center;margin:28px 0"><a href="${activationUrl}" style="background:#0D9488;color:#FFF;text-decoration:none;padding:12px 28px;border-radius:8px;font-weight:bold;display:inline-block">Set up your account</a></p>
        <p style="font-size:12px;color:#64748B">This link works on phone or computer and expires in 7 days.</p>
      </td></tr>
    </table>
  </td></tr></table>
</body></html>`;
    try {
      await this.transporter.sendMail({
        from: `"${fromName}" <${fromAddr}>`,
        to: params.to,
        subject: `You've been invited to manage ${workspaceName} on SAARK BMS`,
        html,
      });
      return { sent: true };
    } catch (err: any) {
      this.logger.error(`Failed to send Organisation invite to ${params.to}: ${err?.message}`);
      return { sent: false, error: err?.message || 'SMTP delivery failed' };
    }
  }

  async sendJoinRequestReceivedEmail(params: {
    to: string;
    distributorName: string;
    businessName: string;
  }) {
    const fromAddr = mailFromAddress();
    try {
      await this.transporter.sendMail({
        from: `"${params.distributorName} via SAARK BMS" <${fromAddr}>`,
        to: params.to,
        subject: `New join request from ${params.businessName}`,
        text: `${params.businessName} has requested to join ${params.distributorName} on SAARK BMS. Review the request in your Distributor dashboard.`,
      });
    } catch (err: any) {
      this.logger.error(`Failed to send join request alert: ${err?.message}`);
    }
  }

  async sendJoinRequestApprovedEmail(params: {
    to: string;
    distributorName: string;
    businessName: string;
  }) {
    const fromAddr = mailFromAddress();
    try {
      await this.transporter.sendMail({
        from: `"${params.distributorName} via SAARK BMS" <${fromAddr}>`,
        to: params.to,
        subject: `${params.distributorName} approved ${params.businessName}`,
        text: `${params.distributorName} approved ${params.businessName}. Sign in on the Distributor portal at ${this.getFrontendUrl()}.`,
      });
    } catch (err: any) {
      this.logger.error(`Failed to send join approval email: ${err?.message}`);
    }
  }

  async sendJoinRequestRejectedEmail(params: {
    to: string;
    distributorName: string;
    businessName: string;
    reason?: string | null;
  }) {
    const fromAddr = mailFromAddress();
    const reasonText = params.reason ? ` Reason: ${params.reason}` : '';
    try {
      await this.transporter.sendMail({
        from: `"${params.distributorName} via SAARK BMS" <${fromAddr}>`,
        to: params.to,
        subject: `Update on your request to join ${params.distributorName}`,
        text: `Your request for ${params.businessName} to join ${params.distributorName} was not approved.${reasonText}`,
      });
    } catch (err: any) {
      this.logger.error(`Failed to send join rejection email: ${err?.message}`);
    }
  }
}
