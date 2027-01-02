import test from 'node:test';
import assert from 'node:assert/strict';
import { ADMIN_SESSION_MS,validAdminSession,adminSessionRecord } from '../src/adminSession.js';

const origin='https://jaw-ai.example.test';
const now=Date.UTC(2027,0,2,0);
const account={username:'admin01',role:'admin',plant_id:null};
const token='s'.repeat(44);

test('Admin session is absolute 10 hours, not a rolling session',()=>{
  const session=adminSessionRecord(origin,token,account,now);
  assert.equal(ADMIN_SESSION_MS,36000000);
  assert.equal(session.expiresAt-session.issuedAt,ADMIN_SESSION_MS);
  assert.equal(validAdminSession(session,origin,now+ADMIN_SESSION_MS-1),true);
  assert.equal(validAdminSession(session,origin,now+ADMIN_SESSION_MS),false);
  assert.equal(validAdminSession(session,origin,now+ADMIN_SESSION_MS+1),false);
});
test('Admin sessions cannot be extended or reused on another server',()=>{
  const session=adminSessionRecord(origin,token,account,now);
  assert.equal(validAdminSession({...session,expiresAt:session.expiresAt+1000},origin,now),false);
  assert.equal(validAdminSession({...session,issuedAt:session.issuedAt-1000},origin,now),false);
  assert.equal(validAdminSession(session,'https://elsewhere.test',now),false);
  assert.equal(validAdminSession({...session,role:'invalid'},origin,now),false);
  assert.equal(validAdminSession({...session,token:''},origin,now),false);
  assert.equal(validAdminSession({...session,issuedAt:now+120000},origin,now),false);
});
test('Operator using the Admin App gets the same Admin-App-only 10h limit',()=>{
  const session=adminSessionRecord(origin,token,{username:'operator01',role:'operator',plant_id:'Plant1'},now);
  assert.equal(validAdminSession(session,origin,now+ADMIN_SESSION_MS-1),true);
});
