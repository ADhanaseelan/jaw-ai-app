import test from 'node:test';
import assert from 'node:assert/strict';
import {createSessionStore, validSession, sessionClaims, SESSION_MS} from '../src/sessionStore.js';
const origin='https://factory-test.invalid';
const issued=Math.floor(Date.now()/1000);
const token=(iat=issued,expiry=iat+SESSION_MS/1000)=>Buffer.from(JSON.stringify({u:'operator',iat,e:expiry,sid:'a'.repeat(43)})).toString('base64url')+'.signed';
const record=(iat=issued)=>({origin,token:token(iat),user:'operator',role:'operator',expiresAt:(iat+SESSION_MS/1000)*1000});
function device() {
  let value=null;
  const keys=new Map();
  return {
    adapter:{read:async()=>value,write:async v=>{value=v},clear:async()=>{value=null}},
    legacy:{getItem:k=>keys.get(k)??null,removeItem:k=>keys.delete(k),setItem:(k,v)=>keys.set(k,v)},
    raw:()=>value
  };
}
test('remembered login survives cold start; logout clears the device',async()=>{
  const d=device(),r=record();
  await createSessionStore(origin,d.adapter,d.legacy).save(r);
  assert.deepEqual(await createSessionStore(origin,d.adapter,d.legacy).restore(),r);
  assert.equal(d.raw().includes('password'),false);
  await createSessionStore(origin,d.adapter,d.legacy).clear();
  assert.equal(await createSessionStore(origin,d.adapter,d.legacy).restore(),null);
});
test('hard 20-day boundary, changed origin, malformed and legacy tokens are rejected',async()=>{
  const d=device(),r=record();
  assert.equal(SESSION_MS, 20*24*60*60*1000);
  assert.equal(validSession(r,origin,issued*1000+8*60*60*1000),true);
  assert.equal(validSession(r,origin,r.expiresAt-1),true);
  assert.equal(validSession(r,origin,r.expiresAt),false);
  assert.equal(validSession({...r,expiresAt:r.expiresAt+1000},origin),false);
  assert.equal(validSession({...r,user:null},origin),false);
  assert.equal(validSession(r,'https://other.invalid'),false);
  assert.equal(sessionClaims(token(issued,issued+28800)),null);
  assert.equal(sessionClaims(token(issued,issued+SESSION_MS/1000+1)),null);
  assert.equal(sessionClaims('opaque-token'),null);
  await d.adapter.write(JSON.stringify(record(issued-SESSION_MS/1000-1)));
  assert.equal(await createSessionStore(origin,d.adapter,d.legacy).restore(),null);
  assert.equal(d.raw(),null);
  await d.adapter.write('{bad');
  assert.equal(await createSessionStore(origin,d.adapter,d.legacy).restore(),null);
  assert.equal(d.raw(),null);
});
test('old insecure credentials are removed; one new sign-in is required',async()=>{
  const d=device(),r=record();
  for(const [k,v] of Object.entries({'token':r.token,'jawai-token-origin':origin,user:r.user,'factorylive-remembered-session-v1':'old'}))d.legacy.setItem(k,v);
  assert.equal(await createSessionStore(origin,d.adapter,d.legacy).restore(),null);
  assert.equal(d.legacy.getItem('token'),null);
  assert.equal(d.legacy.getItem('user'),null);
  assert.equal(d.legacy.getItem('factorylive-remembered-session-v1'),null);
});
test('storage failure is reported; clearing is serialized after an in-progress save',async()=>{
  const d=device(),r=record();
  const store=createSessionStore(origin,d.adapter,d.legacy);
  await Promise.all([store.save(r),store.clear()]);
  assert.equal(await store.restore(),null);
  const broken=createSessionStore(origin,{...d.adapter,write:async()=>{throw Error('device unavailable')}},d.legacy);
  await assert.rejects(broken.save(r),/device unavailable/);
});
