require('./helpers/test-env.cjs'); // in-memory mail transport; never reaches Mailpit
require('./helpers/isolated-db.cjs').useIsolatedDatabase('join-requests');
const test = require('node:test');
const assert = require('node:assert/strict');
const { NestFactory } = require('@nestjs/core');
const { AppModule } = require('../dist/app.module');
const { JoinRequestsService } = require('../dist/business-onboarding/join-requests.service');
const { DataSource } = require('typeorm');
const { RoleName } = require('../dist/common/enums/role.enum');
const crypto = require('crypto');

test('JoinRequestsService: search min-3 chars, submit, duplicate rules, approve, reject, email code', async () => {
  const app = await NestFactory.createApplicationContext(AppModule, { logger: false });
  try {
    const jr = app.get(JoinRequestsService);
    const ds = app.get(DataSource);

    // Search < 3 chars returns []
    const shortRes = await jr.searchDistributors('ab', '127.0.0.1');
    assert.deepEqual(shortRes, []);

    const dist = await ds.getRepository('Distributor').findOne({ where: { isEnabled: true } });
    assert.ok(dist);
    const unique = Date.now();
    const applicantEmail = `join-${unique}@test.local`;

    const created = await jr.submitJoinRequest({
      distributorId: dist.id,
      businessType: 'ORGANISATION',
      business: { name: `Join Org ${unique}`, email: `biz-${unique}@test.local`, phone: '9876543210', city: 'Pune', state: 'Maharashtra' },
      applicant: { fullName: 'Join Applicant', email: applicantEmail, mobile: '9876543210' },
      password: 'Str0ng!Passw0rd-2026',
    }, '127.0.0.1');
    assert.equal(created.status, 'PENDING');

    // Duplicate pending request rejected
    await assert.rejects(
      jr.submitJoinRequest({
        distributorId: dist.id,
        businessType: 'ORGANISATION',
        business: { name: `Join Org 2`, email: `biz2-${unique}@test.local`, phone: '9876543210', city: 'Pune', state: 'Maharashtra' },
        applicant: { fullName: 'Join Applicant', email: applicantEmail, mobile: '9876543210' },
        password: 'Str0ng!Passw0rd-2026',
      }, '127.0.0.1'),
      /already have a pending request/,
    );

    // Approve creates business + user with emailVerified=false
    const distUser = {
      userId: 'd-1',
      username: 'd-1',
      activeAssignment: { id: 'da-1', role: RoleName.DISTRIBUTOR_ADMIN, distributorId: dist.id },
    };
    // The Distributor's list shows the pending request but never the password hash.
    const listed = await jr.listForDistributor(distUser);
    const row = listed.find((r) => r.id === created.id);
    assert.equal(row?.status, 'PENDING');
    assert.ok(listed.every((r) => !('passwordHash' in r)), 'password hash must not be returned');

    // Approve sends the approval email under the Distributor's branding.
    // The module registers its own MailService instance; stub the one the service uses.
    const mail = jr.mailService;
    // Approval must never send the "Set up your account" invitation email.
    const onboardingMail = jr.onboardingService.mailService;
    const invitationEmails = [];
    for (const m of [mail, onboardingMail]) {
      m.sendOrganisationInvitationEmail = async (params) => { invitationEmails.push(params); return { sent: true }; };
    }
    const storedHash = (await ds.getRepository('JoinRequest').findOne({ where: { id: created.id } })).passwordHash;
    const sent = [];
    const original = mail.sendJoinRequestApprovedEmail;
    mail.sendJoinRequestApprovedEmail = async (params) => { sent.push(params); };
    const approved = await jr.approve(distUser, created.id);
    mail.sendJoinRequestApprovedEmail = original;
    assert.equal(approved.approved, true);
    assert.equal(sent.length, 1);
    assert.equal(sent[0].to, applicantEmail);
    assert.equal(sent[0].businessName, `Join Org ${unique}`);
    assert.equal(sent[0].distributorName, dist.bmsDisplayName || dist.name);
    assert.ok(await ds.getRepository('Organisation').findOne({ where: { id: approved.businessId } }), 'business created');
    const assignment = await ds.getRepository('UserRoleAssignment').findOne({ where: { organisationId: approved.businessId, role: 'organisation_admin' } });
    assert.ok(assignment, 'admin assignment created');
    const user = await ds.getRepository('User').findOne({ where: { email: applicantEmail } });
    assert.equal(user.emailVerified, false);
    // The user keeps the password chosen at request time (stored hash reused, never re-hashed or reset).
    assert.equal(user.passwordHash, storedHash);
    assert.equal(assignment.userId, user.id);
    assert.equal(assignment.distributorId, dist.id);
    // No invitation row and no invitation email for an approved join request.
    assert.equal(invitationEmails.length, 0, 'no "Set up your account" email');
    const invitations = await ds.getRepository('Invitation').find({ where: { email: applicantEmail } });
    assert.equal(invitations.length, 0, 'no invitation row for the approved applicant');
    const decided = await ds.getRepository('JoinRequest').findOne({ where: { id: created.id } });
    assert.equal(decided.status, 'APPROVED');
    assert.equal(decided.createdBusinessId, approved.businessId);
    const audit = await ds.getRepository('AuditLog').findOne({ where: { actionType: 'APPROVE_JOIN_REQUEST', entityId: approved.businessId } });
    assert.ok(audit, 'approval audited');
    await assert.rejects(jr.approve(distUser, created.id), /already decided/);

    // Email verification code: wrong code increments attempts, valid code verifies
    const codeRepo = ds.getRepository('EmailVerificationCode');
    await codeRepo.save(codeRepo.create({
      userId: user.id,
      codeHash: crypto.createHash('sha256').update('123456').digest('hex'),
      expiresAt: new Date(Date.now() + 60000),
      attempts: 0,
    }));
    await assert.rejects(jr.verifyEmailCode(user.id, '000000'), /Invalid verification code/);
    const ok = await jr.verifyEmailCode(user.id, '123456');
    assert.equal(ok.verified, true);
  } finally {
    await app.close();
  }
});

test('JoinRequestsService: reject records the reason and emails the applicant under the Distributor brand', async () => {
  const app = await NestFactory.createApplicationContext(AppModule, { logger: false });
  try {
    const jr = app.get(JoinRequestsService);
    const ds = app.get(DataSource);
    const dist = await ds.getRepository('Distributor').findOne({ where: { isEnabled: true } });
    const unique = `${Date.now()}-r`;
    const applicantEmail = `reject-${unique}@test.local`;
    const created = await jr.submitJoinRequest({
      distributorId: dist.id,
      businessType: 'BUILDER',
      business: { name: `Reject Builder ${unique}`, email: `rb-${unique}@test.local`, phone: '9876543210', city: 'Pune', state: 'Maharashtra' },
      applicant: { fullName: 'Reject Applicant', email: applicantEmail, mobile: '9876543210' },
      password: crypto.randomBytes(12).toString('hex'),
    }, '127.0.0.2');
    const distUser = { userId: 'd-1', username: 'd-1', activeAssignment: { id: 'da-1', role: RoleName.DISTRIBUTOR_ADMIN, distributorId: dist.id } };

    // Capture the real message the transporter would send.
    const messages = [];
    jr.mailService.transporter.sendMail = async (msg) => { messages.push(msg); return { accepted: [msg.to] }; };
    const res = await jr.reject(distUser, created.id, '  Outside our service area  ');
    assert.equal(res.rejected, true);

    const brand = dist.bmsDisplayName || dist.name;
    assert.equal(messages.length, 1);
    assert.equal(messages[0].to, applicantEmail);
    assert.equal(messages[0].subject, `Update on your request to join ${brand}`);
    assert.equal(messages[0].from, `"${brand} via SAARK BMS" <${process.env.MAIL_FROM_ADDRESS}>`);
    assert.match(messages[0].text, new RegExp(`Reject Builder ${unique}`));
    assert.match(messages[0].text, /Reason: Outside our service area/);

    const decided = await ds.getRepository('JoinRequest').findOne({ where: { id: created.id } });
    assert.equal(decided.status, 'REJECTED');
    assert.equal(decided.rejectionReason, 'Outside our service area');
    assert.equal(await ds.getRepository('User').count({ where: { email: applicantEmail } }), 0, 'no account on rejection');
    await assert.rejects(jr.reject(distUser, created.id), /already decided/);

    // Without a reason the email simply omits it.
    const second = await jr.submitJoinRequest({
      distributorId: dist.id,
      businessType: 'ORGANISATION',
      business: { name: `No Reason Org ${unique}`, email: `nr-${unique}@test.local`, phone: '9876543210', city: 'Pune', state: 'Maharashtra' },
      applicant: { fullName: 'Reject Applicant', email: `reject2-${unique}@test.local`, mobile: '9876543210' },
      password: crypto.randomBytes(12).toString('hex'),
    }, '127.0.0.3');
    await jr.reject(distUser, second.id);
    assert.equal(messages.length, 2);
    assert.match(messages[1].text, new RegExp(`No Reason Org ${unique}`));
    assert.doesNotMatch(messages[1].text, /Reason:/);
  } finally {
    await app.close();
  }
});
