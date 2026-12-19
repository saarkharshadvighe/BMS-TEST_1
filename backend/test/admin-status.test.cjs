require('./helpers/test-env.cjs'); // in-memory mail transport; never reaches Mailpit
const test = require('node:test');
const assert = require('node:assert/strict');
const { computeBusinessAdminStatus } = require('../dist/common/helpers/admin-status.helper');

test('computeBusinessAdminStatus returns disabled when isEnabled is false', () => {
  const res = computeBusinessAdminStatus({ isEnabled: false, activeAdmin: { fullName: 'A', email: 'a@test' } });
  assert.equal(res.adminStatus, 'disabled');
});

test('computeBusinessAdminStatus returns replacement_pending when activeAdmin and pending invitation exist', () => {
  const res = computeBusinessAdminStatus({
    isEnabled: true,
    activeAdmin: { fullName: 'Old Admin', email: 'old@test' },
    latestPendingInvitation: { email: 'new@test', expiresAt: new Date(Date.now() + 60000) },
  });
  assert.equal(res.adminStatus, 'replacement_pending');
  assert.equal(res.adminName, 'Old Admin');
  assert.equal(res.inviteeEmail, 'new@test');
});

test('computeBusinessAdminStatus returns active with adminName and adminEmail', () => {
  const res = computeBusinessAdminStatus({
    isEnabled: true,
    activeAdmin: { fullName: 'Active Admin', email: 'active@test' },
  });
  assert.equal(res.adminStatus, 'active');
  assert.equal(res.adminName, 'Active Admin');
  assert.equal(res.adminEmail, 'active@test');
});

test('computeBusinessAdminStatus returns not_sent when emailSendStatus is failed', () => {
  const res = computeBusinessAdminStatus({
    isEnabled: true,
    latestPendingInvitation: { email: 'fail@test', emailSendStatus: 'failed', expiresAt: new Date(Date.now() + 60000) },
  });
  assert.equal(res.adminStatus, 'not_sent');
  assert.equal(res.inviteeEmail, 'fail@test');
});

test('computeBusinessAdminStatus returns invited with sentAt when pending and not expired', () => {
  const sentAt = new Date('2026-12-18T10:00:00Z');
  const res = computeBusinessAdminStatus({
    isEnabled: true,
    latestPendingInvitation: { email: 'inv@test', emailSendStatus: 'sent', lastSentAt: sentAt, expiresAt: new Date(Date.now() + 60000) },
  });
  assert.equal(res.adminStatus, 'invited');
  assert.equal(res.sentAt.toISOString(), sentAt.toISOString());
  assert.equal(res.inviteeEmail, 'inv@test');
});

test('computeBusinessAdminStatus returns expired when pending and past expiresAt', () => {
  const res = computeBusinessAdminStatus({
    isEnabled: true,
    latestPendingInvitation: { email: 'exp@test', expiresAt: new Date(Date.now() - 60000) },
  });
  assert.equal(res.adminStatus, 'expired');
  assert.equal(res.inviteeEmail, 'exp@test');
});

test('computeBusinessAdminStatus returns none when no admin and no pending invitation', () => {
  const res = computeBusinessAdminStatus({ isEnabled: true });
  assert.equal(res.adminStatus, 'none');
});
