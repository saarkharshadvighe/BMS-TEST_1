const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync, backup } = require('node:sqlite');
const { NestFactory } = require('@nestjs/core');
const { ValidationPipe } = require('@nestjs/common');
const inbox = [];
require('nodemailer').createTransport = () => ({
  sendMail: async message => {
    inbox.push(message);
    return { accepted: [message.to], messageId: 'local-test' };
  },
});
async function run() {
  const root = path.join(__dirname, '..');
  const source = new DatabaseSync(path.join(root, 'saark_bms.sqlite'), { readOnly: true });
  const folder = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'society-check-'));
  const db = path.join(folder, 'check.sqlite');
  try { await backup(source, db); } finally { source.close(); }
  process.env.SQLITE_DB_PATH = db;
  const { AppModule } = require('../dist/app.module');
  const app = await NestFactory.create(AppModule, { logger: ['error'] });
  try {
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.listen(0, '127.0.0.1');
    const base = await app.getUrl();
    async function call(url, token, data, expected) {
      const res = await fetch(base + url, {
        method: data ? 'POST' : 'GET',
        headers: { 'Content-Type':'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
        body: data ? JSON.stringify(data) : undefined,
      });
      const body = await res.json();
      assert.equal(res.status, expected ?? (data ? 201 : 200), url + ' returned ' + res.status + ' ' + (body.message ?? ''));
      return body;
    }
    const credentials = fs.readFileSync(path.join(root, '.demo-credentials-task0.md'), 'utf8');
    function login(name, portal, password, status) {
      return call('/auth/login', null, { usernameOrEmail:name, portal,
        password: password || credentials.split('username: ' + name + ' | password: ')[1].split(' ')[0] }, status);
    }
    const dist = (await login('distributor1','distributor')).accessToken;
    const projects = await call('/projects', dist);
    const orgs = await call('/organisations', dist);
    const builders = await call('/builders', dist);
    const project = projects.find(p => p.builderId || p.organisationId);
    for (const [field, group] of [['targetOrganisationId', orgs], ['targetBuilderId', builders]]) {
      const target = group.find(t => t.id !== project.organisationId && t.id !== project.builderId && t.isEnabled);
      const payload = { projectId: project.id, [field]:target.id, idempotencyKey:randomUUID(), reason:'Fixture transfer' };
      const request = await call('/project-handovers',dist,payload);
      const listed = await call('/project-handovers',dist);
      assert.ok(listed.some(row => row.id === request.id));
      const accepted = await call('/project-handovers/'+request.id+'/accept',dist,{});
      assert.equal(accepted.request.status,'Completed');
      assert.equal(accepted.project[field === 'targetBuilderId' ? 'builderId' : 'organisationId'],target.id);
    }
    console.log('Organisation and Builder handover requests and acceptance passed');
    const head = await login('head1','society_head');
    const token = head.accessToken;
    const societyId = head.user.workspace.societyId;
    const society = '/societies/' + societyId;
    await call(society,token);
    await call(society+'/head-status',token);
    await call(society+'/head-history',token);
    const towers = await call('/towers?societyId='+societyId, token);
    const towerId = towers[0].id;
    const flats = await call('/flats?towerId='+towerId,token);
    const flatId = flats[0].id;
    await call('/flats/'+flatId,token);
    console.log('Society Head context, appointment history, towers and flat passed');
    for (const decision of ['approve','reject']) {
      const email = randomUUID()+'@example.test', password = randomUUID()+'A1!';
      const reg = await call('/residential/register',null,{email,password,fullName:'Fixture Resident',mobile:'0000000000',societyId,towerId,flatId,residentType:'Tenant'});
      assert.equal(reg.devVerificationCode,undefined);
      const code = inbox.at(-1).text.match(/\b\d{6}\b/)[0];
      const id = reg.membershipId;
      await call('/residential/verify-email',null,{email,code,membershipId:id});
      assert.ok((await call('/residential/pending-approvals',token)).some(m=>m.id===id));
      await call('/residential/approvals/'+id+'/'+decision,token,{reason:'Fixture'});
      if (decision==='approve') {
        const viewer = await login(email,'residential',password);
        await call('/auth/me',viewer.accessToken);
        await call('/residential/memberships/'+id+'/revoke',token,{});
        await call('/auth/me',viewer.accessToken,null,401);
      }
      console.log('Resident verification and '+decision+' passed');
    }
    const email = randomUUID()+'@example.test', password = randomUUID()+'A1!';
    await call(society+'/replace-head',dist,{fullName:'Fixture Head',email});
    await call('/auth/me',token);
    const mail = inbox.at(-1);
    const link = (mail.text || mail.html).match(/token=([A-Za-z0-9._-]+)/);
    assert.ok(link,'Invitation URL missing');
    await call('/invitations/verify',null,{token:link[1]});
    await call('/invitations/activate',null,{token:link[1],password});
    const replacement = await login(email,'society_head',password);
    await call(society, replacement.accessToken);
    await call(society+'/head-history',replacement.accessToken);
    await call('/auth/me',token,null,401);
    await call(society+'/revoke-head',dist,{});
    await call('/auth/me',replacement.accessToken,null,401);
    console.log('Head replacement, activation and old access removal passed');
  } finally {
    await app.close();
    fs.unlinkSync(db);
    fs.rmdirSync(folder);
  }
}
run().catch(e=>{console.error(e.message);process.exitCode=1;});
