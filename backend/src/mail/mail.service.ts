import { Injectable, Logger } from '@nestjs/common';
import * as nodemailer from 'nodemailer';

@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);
  private readonly transporter: nodemailer.Transporter;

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

  async sendDistributorApprovalEmail(params: {
    to: string;
    contactName: string;
    companyName: string;
    referenceNumber: string;
    distributorId: string;
    token: string;
  }): Promise<{ sent: boolean; error?: string }> {
    const fromAddr = process.env.MAIL_FROM_ADDRESS || 'siddhi.saark@gmail.com';
    const fromName = process.env.MAIL_FROM_NAME || 'SAARK BMS';
    const frontendUrl = process.env.FRONTEND_URL || 'http://localhost:8080';
    const activationUrl = `${frontendUrl}/#/activate-account?token=${params.token}`;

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

  async sendSocietyHeadInvitationEmail(params: {
    to: string;
    fullName: string;
    societyName: string;
    societyCode: string;
    token: string;
  }): Promise<{ sent: boolean; error?: string }> {
    const fromAddr = process.env.MAIL_FROM_ADDRESS || 'siddhi.saark@gmail.com';
    const fromName = process.env.MAIL_FROM_NAME || 'SAARK BMS';
    const frontendUrl = process.env.FRONTEND_URL || 'http://localhost:8080';
    const activationUrl = `${frontendUrl}/#/activate-account?token=${params.token}`;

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
}
