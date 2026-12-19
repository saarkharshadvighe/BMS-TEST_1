require('./helpers/test-env.cjs'); // in-memory mail transport; never reaches Mailpit
require('reflect-metadata');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { ForbiddenException, BadRequestException } = require('@nestjs/common');
const { DistributorsService } = require('../dist/distributors/distributors.service');
const { DataSource } = require('typeorm');
const fs = require('fs');

function fixture() {
  const rows = new Map([
    ['a', { id: 'a', name: 'First', bmsDisplayName: null, logoUrl: null, primaryColor: null }],
    ['b', { id: 'b', name: 'Second', bmsDisplayName: 'Second Console', logoUrl: 'https://example.test/logo.png', primaryColor: '#123456' }],
  ]);
  const repo = { findOne: async ({where}) => rows.get(where.id) || null, save: async row => { rows.set(row.id, {...row}); return row; } };
  const org = { findOne: async () => ({ id: 'o', distributorId: 'b' }) };
  const society = { findOne: async () => ({ id: 's', organisationId: 'o', distributorId: 'b' }) };
  const service = new DistributorsService(repo, org, {log: async () => {}}, society);
  const user = id => ({ userId:'u', username:'u', activeAssignment:{id:'x', role:'distributor_admin', distributorId:id}, workspace:{portal:'distributor', assignmentId:'x'}, assignments:[] });
  return {service, user, rows};
}
test('branding follows active distributor and society hierarchy with neutral fallbacks', async () => {
  const {service,user}=fixture();
  assert.deepEqual(await service.workspaceBranding(user('a')), {distributorId:'a', companyName:'First', bmsDisplayName:'First BMS', logoUrl:null, primaryColor:null});
  assert.equal((await service.workspaceBranding(user('b'))).bmsDisplayName, 'Second Console');
  const resident={activeAssignment:{role:'viewer',societyId:'s',distributorId:'a'}, workspace:{portal:'residential'}};
  assert.equal((await service.workspaceBranding(resident)).distributorId,'b');
  const admin={activeAssignment:{id:'x',role:'super_admin'},workspace:{portal:'platform_admin',assignmentId:'x'}};
  assert.equal((await service.workspaceBranding(admin)).bmsDisplayName,'SAARK BMS');
});
test('settings persist for own distributor, reject foreign IDs and invalid values', async () => {
  const {service,user,rows}=fixture();
  await assert.rejects(service.updateBranding(user('a'),'b',{bmsDisplayName:'Intrusion'}),ForbiddenException);
  await assert.rejects(service.updateBranding(user('a'),'a',{primaryColor:'red'}),BadRequestException);
  await assert.rejects(service.updateBranding(user('a'),'a',{logoUrl:'javascript:alert(1)'}),BadRequestException);
  await assert.rejects(service.updateBranding(user('a'),'a',{name:'Changed'}),BadRequestException);
  await service.updateBranding(user('a'),'a',{bmsDisplayName:'My BMS',primaryColor:'#abcdef',logoUrl:'https://example.test/a.png'});
  assert.equal((await service.workspaceBranding(user('a'))).bmsDisplayName,'My BMS');
  assert.equal(rows.get('b').bmsDisplayName,'Second Console');
  await service.updateBranding(user('a'),'a',{bmsDisplayName:'',logoUrl:'',primaryColor:''});
  assert.equal((await service.workspaceBranding(user('a'))).bmsDisplayName,'First BMS');
});

test('branding settings persist in an isolated SQLite fixture', async () => {
  const source=fs.readFileSync('src/app.module.ts','utf8');
  const entities=[...source.matchAll(/import \{ (\w+) \} from '(\.\/[^']*entities\/[^']+)'/g)].map(m=>require('../dist/'+m[2].slice(2))[m[1]]);
  const { Distributor }=require('../dist/distributors/entities/distributor.entity');
  const { Organisation }=require('../dist/organisations/entities/organisation.entity');
  const { Society }=require('../dist/societies/entities/society.entity');
  const db=new DataSource({type:'sqlite',database:':memory:',entities,synchronize:true});
  await db.initialize();
  try {
    const repo=db.getRepository(Distributor);
    const first=await repo.save(repo.create({name:'Fixture One',ownerName:'Owner'}));
    const second=await repo.save(repo.create({name:'Fixture Two',ownerName:'Owner'}));
    const service=new DistributorsService(repo,db.getRepository(Organisation),{log:async()=>{}},db.getRepository(Society));
    const user={username:'fixture',userId:'u',activeAssignment:{id:'a',role:'distributor_admin',distributorId:first.id},workspace:{portal:'distributor',assignmentId:'a'}};
    await service.updateBranding(user,first.id,{bmsDisplayName:'Saved Console',logoUrl:'https://example.test/logo.png',primaryColor:'#123456'});
    const reloaded=await repo.findOneByOrFail({id:first.id});
    assert.equal(reloaded.bmsDisplayName,'Saved Console');
    assert.equal(reloaded.primaryColor,'#123456');
    await assert.rejects(service.updateBranding(user,second.id,{bmsDisplayName:'Bad'}),ForbiddenException);
    assert.equal((await repo.findOneByOrFail({id:second.id})).bmsDisplayName,null);
  } finally { await db.destroy(); }
});
